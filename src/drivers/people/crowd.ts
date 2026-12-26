import {
  BufferAttribute, BufferGeometry, Color, DataTexture, FloatType, Frustum, Group, InstancedBufferAttribute, InstancedBufferGeometry, LinearMipmapLinearFilter,
  Matrix4, Mesh, MeshDepthMaterial, MeshStandardMaterial, NearestFilter, Quaternion, RGBADepthPacking, RGBAFormat, Sphere, SRGBColorSpace, Texture, Vector2, Vector3,
  type IUniform, type PerspectiveCamera, type WebGLProgramParametersWithUniforms,
} from 'three';
import { canSimplify } from '../../graphics/simple';
import { quality } from '../../graphics/quality';
import { bone, BONES, FACE, HEAD, Motion, Skeleton, type Clip, type Pose } from './rig';

const urls = import.meta.glob('./assets/*', { query: '?url', import: 'default', eager: true }) as Record<string, string>;

/** Most people drawn at once. */
export const MAX_PEOPLE = 96;
const FACE_AT = BONES * 3, TINT_AT = FACE_AT + 3, FLESH_AT = TINT_AT + 1, ROW = FLESH_AT + 3;

/** One of the people the game can put in a car. */
export interface PersonModel { id: string; sex: 'male' | 'female'; age: number; skeleton: Skeleton; /** Where glasses sit in the rest pose: the bridge of the nose, half the width at the ears, and how far back those are. */ glasses: { bridge: Vector3; half: number; ears: number } }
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
attribute vec4 aRoom;   // position again: w is how far hair can move in before it meets the head or clothes
attribute vec4 aLoose;  // normal again: w is how loosely it hangs, 0 at the roots
uniform highp sampler2D uBones;
uniform highp sampler2D uFace;
uniform vec3 uEyes;     // between the eyes, rest pose
varying float vStuff;
varying vec4 vTint;
varying float vFaceY;
varying float vFlush;
varying vec4 vChar;
varying vec4 vDaub;
mat4 hhBone(float b) {
  int x = int(b) * 3, y = int(aWho);
  vec4 r0 = texelFetch(uBones, ivec2(x, y), 0), r1 = texelFetch(uBones, ivec2(x + 1, y), 0), r2 = texelFetch(uBones, ivec2(x + 2, y), 0);
  return transpose(mat4(r0, r1, r2, vec4(0., 0., 0., 1.)));
}
mat4 hhSkin() { return hhBone(aJoint.x) * aWeight.x + hhBone(aJoint.y) * aWeight.y + hhBone(aJoint.z) * aWeight.z + hhBone(aJoint.w) * aWeight.w; }
// A face that has been hit: flattened against the bag, cheeks and lips lagging behind the skull, waves running back over the skin.
vec3 hhLean;
// Away from the middle of the skull and the axis of the neck. outward() in scripts/people/hair.py is the same.
vec3 hhOut(vec3 q) { return normalize(q - vec3(0., clamp(q.y, -.35, .03), -.09)); }
vec3 hhFlesh(vec3 p) {
  hhLean = vec3(0.);
  vec3 q = p - uEyes;
  int stuff = int(aInfo.x + .5), y = int(aWho);
  if (q.y < -.2 && stuff != 2 || stuff == 1 || stuff == 4) return p;
  vec4 f = texelFetch(uBones, ivec2(${FLESH_AT}, y), 0);
  if (f.x + f.y < .004 && f.w < .004) return p;
  vec3 lag = texelFetch(uBones, ivec2(${FLESH_AT + 1}, y), 0).xyz;
  float front = smoothstep(-.105, -.045, q.z), low = smoothstep(-.012, -.045, q.y) * smoothstep(-.165, -.12, q.y);
  float soft = stuff == 0 || stuff == 2 ? front * low * (1. - .55 * exp(-pow(length(q.xy - vec2(0., -.03)) / .022, 2.))) : 0.;
  // Lips give way only as far as the teeth.
  vec3 skin = vec3(lag.xy, max(lag.z, -.005)) * soft;
  p += skin;
  if (stuff == 2) {
    // Hair swings where it hangs free, stays put at the roots, and lies on the head instead of going into it.
    vec3 swing = (lag * 1.5 * smoothstep(.09, -.12, q.y) - skin) * aLoose.w, away = hhOut(q);
    p += swing + away * max(0., -dot(swing, away) - max(0., aRoom.w * 2.2 - .004));
    soft = 0.;
  }
  // Pressed flat: whatever stands out furthest gives way first, and what is squeezed goes sideways.
  float wall = mix(.07, .026, f.x), over = q.y < -.2 ? 0. : max(0., q.z - wall);
  p.z -= over * .8; hhLean.z += over * 40. * f.x;
  p.xy += normalize(q.xy + vec2(1e-4, .03)) * f.x * (.0075 * soft + over * .35);
  p.z -= f.x * .006 * soft;
  if (f.y > .004 && stuff == 0) {
    vec2 c = q.xy - vec2(0., -.045); float d = length(vec3(c, q.z * .8)) , a = d * 175. - f.z, m = f.y * .0065 * soft * exp(-d * 4.);
    vec3 out_ = normalize(vec3(q.x, q.y * .3 + .01, max(q.z + .09, .01)));
    p += out_ * m * sin(a);
    hhLean -= vec3(c / max(d, .01), 0.) * m * 175. * cos(a);
  }
  return p;
}
vec3 hhShape(vec3 p) {
  p *= 2.2;
  if (aInfo.y > .5) {
    int i = int(aInfo.y) - 1, y = int(aWho);
    for (int k = 0; k < ${FACE.length}; k++) {
      float w = texelFetch(uBones, ivec2(${FACE_AT} + k / 4, y), 0)[k % 4];
      if (w > .004) p += texelFetch(uFace, ivec2(i, k), 0).xyz * w;
    }
  }
  return hhFlesh(p);
}
`;
const vertexMain = /* glsl */ `
mat4 hhM = hhSkin();
vec3 hhAt = hhShape(position);
vec3 hhN = normal;
if (int(aInfo.x + .5) == 2) {
  // Hair is flat strips. Lit as one rounded mass it stops looking like tiles; brows and lashes keep their own slope.
  vec3 q = position * 2.2 - uEyes;
  hhN = normalize(mix(normal, hhOut(q), .8 * smoothstep(.01, -.02, q.z)));
}
vec3 objectNormal = normalize(mat3(hhM) * (hhN + hhLean));
vFlush = texelFetch(uBones, ivec2(${FLESH_AT}, int(aWho)), 0).w * exp(-pow(length((position * 2.2 - uEyes - vec3(0., -.035, .03)) * vec3(1., .8, 1.)) / .062, 4.));
vChar = vec4(position * 2.2, texelFetch(uBones, ivec2(${FLESH_AT + 1}, int(aWho)), 0).w);
vDaub = texelFetch(uBones, ivec2(${FLESH_AT + 2}, int(aWho)), 0);
vStuff = aInfo.x; vTint = texelFetch(uBones, ivec2(${TINT_AT}, int(aWho)), 0); vFaceY = position.y * 2.2;
`;
const fragmentHead = /* glsl */ `
varying float vStuff;
varying vec4 vTint;
varying float vFaceY;
varying float vFlush;
varying vec4 vChar; // place in the rest pose, soot
varying vec4 vDaub; // paint, flour or juice all over them, and how much: below zero it is dry
float hhSpeck(vec3 p) { p = fract(p * .3183 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float hhSmudge(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
  return mix(mix(mix(hhSpeck(i), hhSpeck(i + vec3(1, 0, 0)), f.x), mix(hhSpeck(i + vec3(0, 1, 0)), hhSpeck(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(hhSpeck(i + vec3(0, 0, 1)), hhSpeck(i + vec3(1, 0, 1)), f.x), mix(hhSpeck(i + vec3(0, 1, 1)), hhSpeck(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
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
  // Airbag cloth rubs the skin red and leaves its powder on it.
  if (hhStuff == 0 && vFlush > .01) { diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.12, .62, .58), vFlush * .55) + vFlush * .025; hhRough = mix(hhRough, .75, vFlush); }
  if (hhStuff == 3) { hhRough = .16; diffuseColor.rgb *= .8; }
  if (hhStuff == 4) hhRough = .55;
  if (hhStuff == 5) { hhRough = .45; diffuseColor.rgb *= vec3(.4, .37, .32); }
}
if (vChar.w > .01 && hhStuff != 3 && hhStuff != 5) {
  // Soot in smudges: thick on cloth, singed hair, and a grimy face that has been wiped here and there. Nobody is hurt.
  float s = hhSmudge(vChar.xyz * 9.) * .6 + hhSmudge(vChar.xyz * 31.) * .4, on = smoothstep(.95 - vChar.w * .75, 1.2 - vChar.w * .75, s + (hhStuff == 0 ? -.02 : .1));
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.013, .011, .01) + diffuseColor.rgb * .03, on * (hhStuff == 0 ? .78 : hhStuff == 2 ? .7 : .97));
  hhRough = mix(hhRough, .95, on);
}
if (abs(vDaub.a) > .01 && hhStuff != 5) {
  // It comes from above and in front: thick on head, chest and arms, in runs and splashes further down. Powder has soft edges, and eyes stay open.
  float k = abs(vDaub.a), dry = step(vDaub.a, 0.), fine = hhSmudge(vChar.xyz * vec3(34., 15., 34.));
  float s = hhSmudge(vChar.xyz * vec3(11., 5., 11.)) * .62 + fine * .38 + smoothstep(.1, 1.5, vChar.y) * .32 - (hhStuff == 3 ? .5 : 0.), edge = mix(.05, .34, dry), at = 1.34 - .8 * k;
  float on = smoothstep(at - edge, at + edge, s) * mix(1., .93, dry);
  diffuseColor.rgb = mix(diffuseColor.rgb, vDaub.rgb * (.86 + .22 * fine), on);
  hhRough = mix(hhRough, mix(.2, .97, dry), on);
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
    .replace('#include <begin_vertex>', 'vec3 transformed = (hhM * vec4(hhAt, 1.)).xyz;');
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
    attrs.aRoom = attrs.position; attrs.aLoose = attrs.normal;
    const idx = at('idx', Uint16Array), mo = at('morph', Int16Array), face = new Float32Array((mo.length / 3) * 4);
    for (let i = 0; i < mo.length / 3; i++) for (let k = 0; k < 3; k++) face[i * 4 + k] = mo[i * 3 + k] * 1e-5;
    const ft = new DataTexture(face, h.moved, FACE.length, RGBAFormat, FloatType);
    ft.minFilter = ft.magFilter = NearestFilter; ft.needsUpdate = true;
    const sk = new Skeleton(h.joints), eyes = sk.rest[bone.eyeL].clone().add(sk.rest[bone.eyeR]).multiplyScalar(0.5);
    const u: Record<string, IUniform> = { uBones: { value: this.bones }, uFace: { value: ft }, uEyes: { value: eyes } };
    const mat = canSimplify(new MeshStandardMaterial({ map, normalMap, normalScale: new Vector2(1.2, -1.2) }));
    mat.onBeforeCompile = (sh) => patch(sh, u);
    mat.customProgramCacheKey = () => 'hh-person';
    const depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, map, alphaTest: 0.45 });
    depth.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + vertexHead)
        .replace('#include <begin_vertex>', `vec3 transformed = texelFetch(uBones, ivec2(${TINT_AT}, int(aWho)), 0).a > .5 ? vec3(0.) : (hhSkin() * vec4(hhShape(position), 1.)).xyz;`);
    };
    const model: PersonModel = { id: h.id, sex: h.sex, age: h.age, skeleton: sk, glasses: { bridge: new Vector3(0, eyes.y, h.glasses.bridge), half: h.glasses.half, ears: h.glasses.ears } };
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
    const d = this.bones.image.data as unknown as Float32Array, zoom = Math.tan((camera.fov * Math.PI) / 360) / 0.64, { counts, outside } = this, low = quality.level === 'low';
    VIEW.setFromProjectionMatrix(M.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const f of people) {
      const row = this.rows++;
      if (row >= MAX_PEOPLE) return;
      const { pose } = f, sk = this.models[f.model].skeleton, e = f.matrix.elements;
      const dist = Math.hypot(e[12] - camera.position.x, e[13] - camera.position.y, e[14] - camera.position.z) * zoom;
      // Behind the camera, or a couple of pixels behind a windscreen: not worth the triangles.
      if (dist > (f.indoors > 0.5 ? (low ? 90 : 130) : 260) || !VIEW.intersectsSphere(BALL.set(P.set(e[12], e[13] + 1, e[14]), 4))) continue;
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
      for (let i = 0; i < 8; i++) d[o + 4 + i] = pose.flesh[i];
      if (pose.flesh[8]) DAUB.setHex(pose.flesh[9]);
      d[o + 12] = DAUB.r; d[o + 13] = DAUB.g; d[o + 14] = DAUB.b; d[o + 15] = pose.flesh[8];
      const lod = dist * quality.cars < 5.5 ? 0 : dist * quality.cars < 20 ? 1 : 2, c = counts[f.model];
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

const DAUB = new Color();
const VIEW = new Frustum(), BALL = new Sphere(), M = new Matrix4();
const Q = new Quaternion(), QA = new Quaternion(), P = new Vector3(), R = new Vector3();
