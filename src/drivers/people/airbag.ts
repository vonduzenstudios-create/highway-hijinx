import {
  DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Matrix4, MeshStandardMaterial, SphereGeometry, Vector3, type Group, type Quaternion,
} from 'three';
import type { Skeleton } from './rig';

/** The driver's airbag at one instant, in the frame of the steering wheel: its front bulges along -z, toward the face. */
export interface BagShape {
  /** How far the front stands out from the wheel and how wide the cushion is, metres. */
  depth: number; radius: number;
  /** 0 slack .. 1 hard. */
  pressure: number;
  /** 0 smooth and round .. 1 loose folds. */
  slack: number;
  /** How far the empty bag has slid down, metres. */
  sag: number;
}
export const LIFT = 0.09;
const RADIUS = 0.35, DEPTH = 0.32;
const smooth = (x: number) => { const t = x < 0 ? 0 : x > 1 ? 1 : x; return t * t * (3 - 2 * t); };

/**
 * What the bag looks like `s` seconds after firing. A narrow fist of folded cloth shoots out first,
 * then it spreads sideways, rings like a drum, and leaks from the moment someone lands in it.
 * It depends on time alone, so a replay can ask for any instant.
 */
export function bagAt(s: number, out: BagShape): BagShape {
  if (s <= 0) { out.depth = out.radius = out.pressure = out.sag = 0; out.slack = 1; return out; }
  const burst = smooth(s / 0.013), fill = smooth((s - 0.008) / 0.026), vent = s < 0.075 ? 1 : Math.exp(-(s - 0.075) * 3.1);
  const ring = s < 0.03 ? 0 : Math.exp(-(s - 0.03) / 0.04) * Math.sin((s - 0.03) * 175);
  out.radius = 0.055 * burst + (RADIUS - 0.055) * fill * (0.93 + 0.07 * vent);
  out.depth = burst * (1 - fill) * 0.33 + fill * (0.045 + (DEPTH - 0.045) * vent ** 0.7) * (1 + 0.13 * ring);
  out.pressure = fill * vent; out.slack = 1 - fill * vent ** 0.6;
  out.sag = 0.07 * smooth((1 - vent) * 1.2);
  return out;
}

/** The one beside the driver comes out of the dashboard: bigger, as it has further to go, and a little later. */
export function bigBagAt(s: number, out: BagShape): BagShape {
  bagAt(s * 0.82, out);
  out.depth *= 1.42; out.radius *= 1.12;
  return out;
}

/** How far the front of an untouched bag stands out at a place on it. */
export function bagFront(b: BagShape, x: number, y: number): number {
  const u = (x * x + (y - LIFT + b.sag) ** 2) / Math.max(1e-6, b.radius * b.radius);
  return u >= 1 ? 0 : b.depth * (1 - u) ** 0.4;
}

/** The front of a head as an egg: half its width, height and depth, and where its middle is from between the eyes. */
const EGG = new Vector3(0.078, 0.122, 0.115), EGG_AT = new Vector3(0, -0.022, -0.088);
const C = new Vector3(), M = new Matrix4();
/** Maps a point of the bag's frame to a frame where the head is a ball of radius 1. `inv` takes the car's frame to the bag's. */
export function headBall(eyes: Vector3, turn: Quaternion, inv: Matrix4, out: Matrix4): Matrix4 {
  C.copy(EGG_AT).applyQuaternion(turn).add(eyes);
  M.compose(C, turn, EGG).premultiply(inv);
  return out.copy(M).invert();
}

const vertexHead = /* glsl */ `
attribute vec4 aShape;  // depth, radius, slack, sag
attribute vec4 aHead0;  // rows of headBall(): the face lying in the cushion
attribute vec4 aHead1;
attribute vec4 aHead2;
attribute vec4 aChest;  // a ball: middle, radius
varying vec3 vUnit;
float hhMax(float a, float b, float k) { float h = clamp(.5 + .5 * (a - b) / k, 0., 1.); return mix(b, a, h) + k * h * (1. - h); }
vec3 hhBag(vec3 p) {
  float D = aShape.x, R = aShape.y, c = aShape.z, u = length(p.xy), a = atan(p.y, p.x), t = D * 40.;
  float edge = u * u * u * u;
  // Sewn at the rim, so the cloth gathers there; while it unrolls or empties it hangs in loose folds.
  float r = R * (1. + .012 * sin(a * 22.) * edge + c * u * (.10 * sin(a * 5. + t) + .06 * sin(a * 9. - t * 1.7)));
  vec3 q = vec3(p.xy * r, 0.);
  float z = pow(abs(p.z), .8);
  float crease = .0035 * sin(a * 34. + 3. * sin(u * 7. + a * 3.)) * smoothstep(.5, .92, u) * smoothstep(1., .94, u);
  float loose = c * (.018 * sin(q.x * 34. + t * .6) * sin(q.y * 27. - t * .4 + 1.) + .008 * sin(q.x * 71. + q.y * 55.)) * smoothstep(1., .6, u);
  q.z = p.z < 0. ? -z * D - crease - loose - .006 : z * .04;
  // The strap inside holds the middle back a little.
  if (p.z < 0.) q.z += .02 * (1. - c) * exp(-u * u * 40.);
  q.y += ${LIFT.toFixed(2)} - aShape.w * (1. + .5 * z);
  if (p.z < 0.) {
    // A face and a chest press in; the cloth drapes round them.
    vec3 o = vec3(dot(aHead0, vec4(q.xy, 0., 1.)), dot(aHead1, vec4(q.xy, 0., 1.)), dot(aHead2, vec4(q.xy, 0., 1.))), d = vec3(aHead0.z, aHead1.z, aHead2.z);
    float A = dot(d, d), b = dot(o, d), k = b * b - A * (dot(o, o) - 1.), s = sqrt(abs(k)) / A;
    if (aHead2.w < 90.) q.z = hhMax(q.z, -b / A + (k > 0. ? s : -1.1 * s), .022);
    vec2 e = q.xy - aChest.xy; k = aChest.w * aChest.w - dot(e, e); s = sqrt(abs(k));
    q.z = hhMax(q.z, aChest.z + (k > 0. ? s : -1.1 * s), .04);
    q.z = min(q.z, .02);
  }
  return q;
}
`;
/** Slopes come from neighbouring points, so dents and folds catch the light. */
const vertexNormal = /* glsl */ `
vec3 hhP = normalize(position), hhT = normalize(abs(hhP.z) < .9 ? cross(hhP, vec3(0., 0., 1.)) : cross(hhP, vec3(1., 0., 0.))), hhB = cross(hhP, hhT);
vec3 hhQ = hhBag(hhP);
vec3 objectNormal = cross(hhBag(normalize(hhP + hhT * .02)) - hhQ, hhBag(normalize(hhP + hhB * .02)) - hhQ);
if (dot(objectNormal, vec3(hhP.xy * .3, hhP.z)) < 0.) objectNormal = -objectNormal;
objectNormal = normalize(objectNormal + vec3(0., 0., -1e-5));
vUnit = hhP;
`;
const fragmentColour = /* glsl */ `
#include <map_fragment>
float hhU = length(vUnit.xy), hhA = atan(vUnit.y, vUnit.x), hhW = fwidth(hhU);
if (vUnit.z < 0.) {
  // Double stitching round the strap, and dust from the folds.
  float line = min(abs(hhU - .3), abs(hhU - .325)), dash = step(.35, fract(hhA * 24.));
  diffuseColor.rgb *= 1. - .35 * dash * (1. - smoothstep(.002, .004 + hhW, line));
}
diffuseColor.rgb *= 1. - .3 * (1. - smoothstep(.0, .012 + hhW, abs(hhU - .985)));
vec2 hhC = vUnit.xy * 420.; float hhF = clamp(1.5 - fwidth(hhC.x) * 1.2, 0., 1.);
diffuseColor.rgb *= 1. - .035 * hhF * (sin(hhC.x) * sin(hhC.y) + 1.);
`;

/** Draws every airbag that has gone off: a finely divided one near the camera, a coarse one further away. */
export class Bags {
  private near: InstancedMesh; private far: InstancedMesh;
  private n = [0, 0];
  constructor(group: Group, readonly max: number) {
    const mat = new MeshStandardMaterial({ color: 0xd4d1c8, roughness: 0.92 });
    mat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + vertexHead)
        .replace('#include <beginnormal_vertex>', vertexNormal).replace('#include <begin_vertex>', 'vec3 transformed = hhQ;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vUnit;').replace('#include <map_fragment>', fragmentColour)
        // Thin white cloth: light comes through from behind.
        .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.indirectDiffuse *= 1.5;');
    };
    mat.customProgramCacheKey = () => 'hh-airbag';
    const make = (w: number, h: number) => {
      const g = new SphereGeometry(1, w, h).rotateX(-Math.PI / 2);
      for (const k of ['aShape', 'aHead0', 'aHead1', 'aHead2', 'aChest']) g.setAttribute(k, new InstancedBufferAttribute(new Float32Array(max * 4), 4).setUsage(DynamicDrawUsage));
      const o = new InstancedMesh(g, mat, max); o.count = 0; o.visible = false; o.frustumCulled = false; o.receiveShadow = true; o.instanceMatrix.setUsage(DynamicDrawUsage);
      group.add(o); return o;
    };
    this.near = make(132, 72); this.far = make(30, 14);
  }

  begin(): void { this.n[0] = this.n[1] = 0; }
  /** `at` is the wheel's frame in the world; `head` comes from headBall(), or null when nobody is in it. */
  add(at: Matrix4, b: BagShape, head: Matrix4 | null, chest: Vector3 | null, close: boolean): void {
    const k = close ? 0 : 1, o = k ? this.far : this.near, i = this.n[k]++, A = (n: string) => o.geometry.getAttribute(n) as InstancedBufferAttribute;
    if (i >= this.max) return;
    o.setMatrixAt(i, at);
    A('aShape').setXYZW(i, b.depth, b.radius, b.slack, b.sag);
    const e = head?.elements;
    for (let r = 0; r < 3; r++) A(`aHead${r}`).setXYZW(i, e ? e[r] : 0, e ? e[r + 4] : 0, e ? e[r + 8] : 1, e ? e[r + 12] : 99);
    A('aChest').setXYZW(i, chest?.x ?? 0, chest?.y ?? 0, chest?.z ?? -9, 0.15);
  }
  end(): void {
    for (const [k, o] of [this.near, this.far].entries()) {
      o.count = Math.min(this.max, this.n[k]); o.visible = o.count > 0;
      if (!o.count) continue;
      o.instanceMatrix.needsUpdate = true;
      for (const n of ['aShape', 'aHead0', 'aHead1', 'aHead2', 'aChest']) o.geometry.getAttribute(n).needsUpdate = true;
    }
  }
}

/** The tip of the nose and the breastbone in the rest pose: what meets the bag first. */
export const noseOf = (sk: Skeleton, out: Vector3) => out.addVectors(sk.rest[5], sk.rest[6]).multiplyScalar(0.5).add(C.set(0, -0.04, 0.042));
