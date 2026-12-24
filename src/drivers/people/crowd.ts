import {
  BufferAttribute, BufferGeometry, Color, DataTexture, FloatType, Frustum, Group, InstancedBufferAttribute, InstancedBufferGeometry, LinearMipmapLinearFilter,
  Matrix4, Mesh, MeshDepthMaterial, MeshStandardMaterial, NearestFilter, Quaternion, RGBADepthPacking, RGBAFormat, Sphere, SRGBColorSpace, Texture, Vector2, Vector3,
  type IUniform, type PerspectiveCamera, type WebGLProgramParametersWithUniforms,
} from 'three';
import { bone, BONES, FACE, HEAD, Motion, Skeleton, type Clip, type Pose } from './rig';

const urls = import.meta.glob('./assets/*', { query: '?url', import: 'default', eager: true }) as Record<string, string>;

/** Most people drawn at once. */
export const MAX_PEOPLE = 96;
const FACE_AT = BONES * 3, TINT_AT = FACE_AT + 3, ROW = TINT_AT + 1;

/** One of the people the game can put in a car. */
export interface PersonModel { id: string; sex: 'male' | 'female'; age: number; skeleton: Skeleton }
interface Batch { model: PersonModel; meshes: Mesh[]; who: InstancedBufferAttribute[] }
/** Someone to draw this frame. */
export interface Figure { model: number; pose: Pose; /** Where the person's frame is in the world. */ matrix: Matrix4; tint: Color; /** 1 under a roof, where the sky does not reflect in eyes and teeth. */ indoors: number; /** Seen from inside: leave the head out. */ headless: boolean }

async function unpack(url: string): Promise<{ head: any; data: ArrayBuffer }> {
  const r = await fetch(url);
  if (!r.ok || !r.body) throw new Error(`could not load ${url}`);
  // Some servers unzip on the way; the first two bytes tell.
  let b = await r.arrayBuffer();
  const s = new Uint8Array(b, 0, 2);
  if (s[0] === 0x1f && s[1] === 0x8b) b = await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const n = new DataView(b).getUint32(0, true);
  return { head: JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))), data: b.slice(4 + n) };
}

async function image(url: string, colour: boolean): Promise<Texture> {
  const b = await (await fetch(url)).blob();
  const t = new Texture(await createImageBitmap(b, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }));
  t.flipY = false; t.anisotropy = 4; t.minFilter = LinearMipmapLinearFilter; t.needsUpdate = true;
  if (colour) t.colorSpace = SRGBColorSpace;
  return t;
}

const vertexHead = /* glsl */ `
attribute vec4 aJoint;
attribute vec4 aWeight;
attribute vec2 aInfo;   // what it is made of, row in the face table
attribute float aWho;
uniform highp sampler2D uBones;
uniform highp sampler2D uFace;
varying float vStuff;
varying vec4 vTint;
varying float vFaceY;
mat4 hhBone(float b) {
  int x = int(b) * 3, y = int(aWho);
  vec4 r0 = texelFetch(uBones, ivec2(x, y), 0), r1 = texelFetch(uBones, ivec2(x + 1, y), 0), r2 = texelFetch(uBones, ivec2(x + 2, y), 0);
  return transpose(mat4(r0, r1, r2, vec4(0., 0., 0., 1.)));
}
mat4 hhSkin() { return hhBone(aJoint.x) * aWeight.x + hhBone(aJoint.y) * aWeight.y + hhBone(aJoint.z) * aWeight.z + hhBone(aJoint.w) * aWeight.w; }
vec3 hhShape(vec3 p) {
  p *= 2.2;
  if (aInfo.y > .5) {
    int i = int(aInfo.y) - 1, y = int(aWho);
    for (int k = 0; k < ${FACE.length}; k++) {
      float w = texelFetch(uBones, ivec2(${FACE_AT} + k / 4, y), 0)[k % 4];
      if (w > .004) p += texelFetch(uFace, ivec2(i, k), 0).xyz * w;
    }
  }
  return p;
}
`;
const vertexMain = /* glsl */ `
mat4 hhM = hhSkin();
vec3 objectNormal = normalize(mat3(hhM) * normal);
vStuff = aInfo.x; vTint = texelFetch(uBones, ivec2(${TINT_AT}, int(aWho)), 0); vFaceY = position.y * 2.2;
`;
const fragmentHead = /* glsl */ `
varying float vStuff;
varying vec4 vTint;
varying float vFaceY;
`;
/** Skin, cloth, hair, eyes, leather and teeth share one sheet; the vertex says which it is. */
const fragmentColour = /* glsl */ `
#include <map_fragment>
int hhStuff = int(vStuff + .5);
float hhRough = .85;
if (hhStuff == 2) { if (diffuseColor.a < .45) discard; hhRough = .55; }
else {
  if (hhStuff == 1) diffuseColor.rgb *= diffuseColor.a < .82 ? vTint.rgb : vec3(.72);
  if (hhStuff == 0) { hhRough = .5; diffuseColor.rgb = mix(vec3(dot(diffuseColor.rgb, vec3(.3, .5, .2))), diffuseColor.rgb, .94) * .86; }
  if (hhStuff == 3) { hhRough = .16; diffuseColor.rgb *= .8; }
  if (hhStuff == 4) hhRough = .55;
  if (hhStuff == 5) { hhRough = .45; diffuseColor.rgb *= vec3(.4, .37, .32); }
}
diffuseColor.a = 1.;
`;
/** Light that has been through skin comes out red where the surface turns away from the sun. */
const fragmentSkin = /* glsl */ `
#include <lights_fragment_end>
// Under a roof the sky does not mirror in eyes, and seats and dash throw light back at the driver.
reflectedLight.indirectSpecular *= mix(1., .1, vTint.a);
reflectedLight.indirectDiffuse *= 1. + .8 * vTint.a;
#if NUM_DIR_LIGHTS > 0
if (hhStuff == 0) {
  float hhNL = dot(normal, directionalLights[0].direction);
  reflectedLight.directDiffuse *= mix(vec3(1.35, .98, .86), vec3(1.), smoothstep(.0, .55, hhNL));
  reflectedLight.indirectDiffuse *= vec3(1.08, .98, .94);
}
#endif
`;

function patch(sh: WebGLProgramParametersWithUniforms, u: Record<string, IUniform>): void {
  Object.assign(sh.uniforms, u);
  sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + vertexHead)
    .replace('#include <beginnormal_vertex>', vertexMain)
    .replace('#include <begin_vertex>', 'vec3 transformed = (hhM * vec4(hhShape(position), 1.)).xyz;');
  sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\n' + fragmentHead)
    .replace('#include <map_fragment>', fragmentColour)
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = hhRough;')
    .replace('#include <lights_fragment_end>', fragmentSkin);
}

/**
 * Loads the people and draws any number of them. Bones live in one texture, a row per person, and
 * the GPU bends the bodies, the same way cars are drawn.
 */
export class Crowd {
  readonly group = new Group();
  readonly models: PersonModel[] = [];
  motion!: Motion;
  private batches: Batch[] = [];
  private bones = new DataTexture(new Float32Array(ROW * MAX_PEOPLE * 4), ROW, MAX_PEOPLE, RGBAFormat, FloatType);

  async load(): Promise<void> {
    this.bones.minFilter = this.bones.magFilter = NearestFilter;
    const file = (n: string) => urls[`./assets/${n}`];
    const ids = Object.keys(urls).filter((u) => u.endsWith('.bin') && !u.includes('motion')).map((u) => u.slice(9, -4)).sort();
    const [mo, ...people] = await Promise.all([unpack(file('motion.bin')), ...ids.map(async (id) =>
      Promise.all([unpack(file(`${id}.bin`)), image(file(`${id}.webp`), true), image(file(`${id}-n.webp`), false)]))]);
    this.motion = new Motion(new Int16Array(mo.data), mo.head.bones as string[], mo.head.clips as Clip[]);
    for (const [bin, map, normalMap] of people) this.add(bin.head, bin.data, map, normalMap);
  }

  /** Loads one more person, who is not a driver, from files of the same kind. Returns their model number. */
  async enlist(bin: string, map: string, normalMap: string): Promise<number> {
    const [b, m, n] = await Promise.all([unpack(bin), image(map, true), image(normalMap, false)]);
    this.add(b.head, b.data, m, n);
    return this.models.length - 1;
  }

  private add(h: any, data: ArrayBuffer, map: Texture, normalMap: Texture): void {
    const at = <T>(k: string, C: new (b: ArrayBuffer, o: number, n: number) => T) => new C(data, h.views[k][0], h.views[k][1]);
    const attrs: Record<string, BufferAttribute> = {
      position: new BufferAttribute(at('pos', Int16Array), 4, true), normal: new BufferAttribute(at('nrm', Int8Array), 4, true),
      uv: new BufferAttribute(at('uv', Uint16Array), 2, true), aJoint: new BufferAttribute(at('ji', Uint8Array), 4), aWeight: new BufferAttribute(at('jw', Uint8Array), 4, true),
      aInfo: new BufferAttribute(at('info', Uint16Array), 2),
    };
    const idx = at('idx', Uint16Array), mo = at('morph', Int16Array), face = new Float32Array((mo.length / 3) * 4);
    for (let i = 0; i < mo.length / 3; i++) for (let k = 0; k < 3; k++) face[i * 4 + k] = mo[i * 3 + k] * 1e-5;
    const ft = new DataTexture(face, h.moved, FACE.length, RGBAFormat, FloatType);
    ft.minFilter = ft.magFilter = NearestFilter; ft.needsUpdate = true;
    const u: Record<string, IUniform> = { uBones: { value: this.bones }, uFace: { value: ft } };
    const mat = new MeshStandardMaterial({ map, normalMap, normalScale: new Vector2(1.2, -1.2) });
    mat.onBeforeCompile = (sh) => patch(sh, u);
    mat.customProgramCacheKey = () => 'hh-person';
    const depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, map, alphaTest: 0.45 });
    depth.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + vertexHead)
        .replace('#include <begin_vertex>', `vec3 transformed = texelFetch(uBones, ivec2(${TINT_AT}, int(aWho)), 0).a > .5 ? vec3(0.) : (hhSkin() * vec4(hhShape(position), 1.)).xyz;`);
    };
    const model: PersonModel = { id: h.id, sex: h.sex, age: h.age, skeleton: new Skeleton(h.joints) };
    const meshes: Mesh[] = [], who: InstancedBufferAttribute[] = [];
    let start = 0;
    for (const n of h.lods as number[]) {
      const g = new InstancedBufferGeometry() as InstancedBufferGeometry & BufferGeometry;
      for (const [k, a] of Object.entries(attrs)) g.setAttribute(k, a);
      g.setIndex(new BufferAttribute(idx.subarray(start, start + n), 1)); start += n;
      const w = new InstancedBufferAttribute(new Float32Array(MAX_PEOPLE), 1);
      g.setAttribute('aWho', w); g.instanceCount = 0; g.boundingSphere = new Sphere(new Vector3(), 1e5);
      const m = new Mesh(g, mat); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.visible = false; m.customDepthMaterial = depth;
      this.group.add(m); meshes.push(m); who.push(w);
    }
    this.models.push(model); this.batches.push({ model, meshes, who });
  }

  /** How many of each model at each level, and whether any of those is outdoors. */
  private counts: number[][] = []; private outside: boolean[][] = [];
  private rows = 0;

  /** Sends this frame's poses to the GPU. */
  draw(people: readonly Figure[], camera: PerspectiveCamera): void {
    this.counts = this.batches.map(() => [0, 0, 0]); this.outside = this.batches.map(() => [false, false, false]);
    this.rows = 0;
    this.append(people, camera);
  }

  /** Adds people to what `draw` was given this frame. */
  append(people: readonly Figure[], camera: PerspectiveCamera): void {
    const d = this.bones.image.data as unknown as Float32Array, zoom = Math.tan((camera.fov * Math.PI) / 360) / 0.64, { counts, outside } = this;
    VIEW.setFromProjectionMatrix(M.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const f of people) {
      const row = this.rows++;
      if (row >= MAX_PEOPLE) return;
      const { pose } = f, sk = this.models[f.model].skeleton, e = f.matrix.elements;
      const dist = Math.hypot(e[12] - camera.position.x, e[13] - camera.position.y, e[14] - camera.position.z) * zoom;
      // Behind the camera, or a couple of pixels behind a windscreen: not worth the triangles.
      if (dist > (f.indoors > 0.5 ? 130 : 260) || !VIEW.intersectsSphere(BALL.set(P.set(e[12], e[13] + 1, e[14]), 4))) continue;
      QA.setFromRotationMatrix(f.matrix);
      let o = row * ROW * 4;
      for (let b = 0; b < BONES; b++) {
        if (f.headless && HEAD.includes(b)) {
          // Everything on this bone shrinks to a point inside the neck.
          P.copy(pose.pos[bone.neck]).applyMatrix4(f.matrix);
          d.fill(0, o, o + 12); d[o + 3] = P.x; d[o + 7] = P.y; d[o + 11] = P.z; o += 12;
          continue;
        }
        Q.multiplyQuaternions(QA, pose.rot[b]);
        P.copy(pose.pos[b]).applyMatrix4(f.matrix).sub(R.copy(sk.rest[b]).applyQuaternion(Q));
        const { x, y, z, w } = Q, x2 = x + x, y2 = y + y, z2 = z + z;
        d[o++] = 1 - y * y2 - z * z2; d[o++] = x * y2 - w * z2; d[o++] = x * z2 + w * y2; d[o++] = P.x;
        d[o++] = x * y2 + w * z2; d[o++] = 1 - x * x2 - z * z2; d[o++] = y * z2 - w * x2; d[o++] = P.y;
        d[o++] = x * z2 - w * y2; d[o++] = y * z2 + w * x2; d[o++] = 1 - x * x2 - y * y2; d[o++] = P.z;
      }
      d.set(pose.face, o); o += 12;
      d[o] = f.tint.r; d[o + 1] = f.tint.g; d[o + 2] = f.tint.b; d[o + 3] = f.indoors;
      const lod = dist < 5.5 ? 0 : dist < 20 ? 1 : 2, c = counts[f.model];
      this.batches[f.model].who[lod].array[c[lod]++] = row;
      if (f.indoors < 0.5) outside[f.model][lod] = true;
    }
    this.batches.forEach((b, i) => b.meshes.forEach((m, l) => {
      const g = m.geometry as InstancedBufferGeometry;
      g.instanceCount = counts[i][l]; m.visible = counts[i][l] > 0;
      // Those in cars sit in the roof's shadow already.
      m.castShadow = outside[i][l];
      if (m.visible) b.who[l].needsUpdate = true;
    }));
    this.bones.needsUpdate = true;
  }
}

const VIEW = new Frustum(), BALL = new Sphere(), M = new Matrix4();
const Q = new Quaternion(), QA = new Quaternion(), P = new Vector3(), R = new Vector3();
