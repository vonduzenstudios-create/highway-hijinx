import {
  BufferAttribute, BufferGeometry, CatmullRomCurve3, Color, CustomBlending, DoubleSide, DynamicDrawUsage, InstancedMesh, Matrix4, MeshStandardMaterial, OneFactor,
  OneMinusSrcAlphaFactor, Quaternion, TubeGeometry, Vector3, type Group,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Vehicle } from '../../vehicles/vehicle';
import { groundHeight } from '../../world/road';

/** Frame shapes, metres: half-size of a lens, how square it is, thickness of the rim. */
const STYLES = [
  { name: 'square', a: 0.0265, b: 0.0185, n: 3.6, rim: 0.0021, wire: false, dark: false, drop: 0, colors: [0x17130f, 0x2b1a10, 0x1c2433, 0x4a2a18] },
  { name: 'round', a: 0.0235, b: 0.0215, n: 2.1, rim: 0.0011, wire: true, dark: false, drop: 0, colors: [0x9a9890, 0xa98a4a, 0x3a3a3e] },
  { name: 'cat', a: 0.0275, b: 0.0185, n: 2.7, rim: 0.0023, wire: false, dark: false, drop: -0.35, colors: [0x5a1420, 0x120f10, 0x3b2a5a, 0x7a4a20] },
  { name: 'aviator', a: 0.0285, b: 0.0245, n: 2.4, rim: 0.0011, wire: true, dark: true, drop: 0.3, colors: [0xb09048, 0x8a8a8c] },
] as const;
/** Style numbers people can be given, 1 up. 0 is none. */
export const GLASSES = STYLES.length;
/** Drawn half width at the ears, and how far back the ears are; each pair is stretched to fit its owner. */
const HALF = 0.075, EARS = 0.09;

const pow = (x: number, e: number) => Math.sign(x) * Math.abs(x) ** e;
/** A point on the edge of a lens, on the wearer's left. The front curves back round the face. */
function edge(s: (typeof STYLES)[number], t: number, k = 1): Vector3 {
  const c = pow(Math.cos(t), 2 / s.n), n = pow(Math.sin(t), 2 / s.n);
  const x = 0.0335 + k * s.a * c * (1 - 0.07 * n), y = -0.004 + k * s.b * (n - s.drop * c * (n < 0 ? 0.6 : 0.45) - (s.drop < 0 ? 0 : 0.12 * s.drop * Math.min(0, c) * n));
  return new Vector3(x, y, 0.004 - 2.1 * x * x);
}

function build(s: (typeof STYLES)[number]): [frame: BufferGeometry, lens: BufferGeometry] {
  const V = (x: number, y: number, z: number) => new Vector3(x, y, z), flat = (g: BufferGeometry) => { g.deleteAttribute('uv'); return g; };
  const tube = (p: Vector3[], r: number, n: number, closed = false) => flat(new TubeGeometry(new CatmullRomCurve3(p, closed), n, r, 7, closed));
  const parts: BufferGeometry[] = [], lens: number[] = [];
  for (const k of [1, -1]) {
    const ring = Array.from({ length: 28 }, (_, i) => edge(s, (i / 28) * Math.PI * 2)).map((p) => p.setX(p.x * k));
    const rim = tube(ring, s.rim, 44, true);
    parts.push(rim);
    const hinge = edge(s, 0.35).setX(edge(s, 0.35).x * k), h = hinge.y;
    // Side arm: back to the ear, then down behind it.
    parts.push(tube([hinge, V(k * 0.0675, h + 0.001, -0.004), V(k * 0.0705, h, -0.012), V(k * 0.073, h - 0.001, -0.045), V(k * HALF, h - 0.003, -EARS + 0.004), V(k * HALF * 0.99, h - 0.012, -EARS - 0.012), V(k * HALF * 0.965, h - 0.03, -EARS - 0.022)], s.wire ? 0.0012 : 0.0022, 30));
    parts.push(flat(new TubeGeometry(new CatmullRomCurve3([V(k * 0.0085, -0.007, 0.0), V(k * 0.0095, -0.012, -0.004), V(k * 0.0115, -0.016, -0.005)]), 6, 0.0022, 6, false)));
    const mid = edge(s, 0, 0).setX(0.0335 * k), n = 32;
    for (let i = 0; i < n; i++) {
      const p = edge(s, (i / n) * Math.PI * 2), q = edge(s, ((i + 1) / n) * Math.PI * 2);
      mid.z = 0.004 - 2.1 * 0.0335 ** 2 + 0.0016;
      for (const c of k > 0 ? [mid, p, q] : [mid, q, p]) lens.push(c === mid ? mid.x : c.x * k, c.y, c.z);
    }
  }
  const inner = edge(s, Math.PI * 0.86);
  parts.push(tube([inner, V(0, inner.y + 0.0035, 0.0055), V(-inner.x, inner.y, inner.z)], s.wire ? 0.0011 : 0.0024, 10));
  if (s.dark) parts.push(tube([edge(s, 1.9), V(0, s.b * 0.72, 0.0045), edge(s, 1.9).multiply(V(-1, 1, 1))], 0.0009, 10));
  const g = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(lens), 3)) as BufferGeometry;
  const nrm = new Float32Array(lens.length);
  // Slightly domed.
  for (let i = 0; i < lens.length; i += 3) { const x = lens[i], c = Math.sign(x) * 0.0335; const v = V((x - c) * 7 + x * 4, (lens[i + 1] + 0.004) * 7, 1).normalize(); v.toArray(nrm, i); }
  g.setAttribute('normal', new BufferAttribute(nrm, 3));
  return [mergeGeometries(parts.map((p) => p.toNonIndexed()))!, g];
}

/** A pair of glasses: on a nose, or flying. */
export interface Pair {
  /** 0 none, 1 worn, 2 loose in the car, 3 loose on the road. */
  state: 0 | 1 | 2 | 3;
  style: number; color: number;
  /** Bridge of the glasses, in the person's frame while worn, in the car's when loose in it, in the world on the road. */
  at: Vector3; turn: Quaternion;
  /** How wide and how long they are drawn. */
  wide: number; long: number;
}
export const pair = (): Pair => ({ state: 0, style: 0, color: 0, at: new Vector3(), turn: new Quaternion(), wide: 1, long: 1 });

const D = new Vector3(), F = new Vector3(), Q = new Quaternion(), M = new Matrix4(), S = new Vector3(), COL = new Color();
/** Moves a loose pair: a light thing that tumbles, bounces about the cabin and comes to rest. */
export class Flight {
  readonly v = new Vector3(); readonly spin = new Vector3();
  private still = 0;

  /** `felt` is the acceleration of the frame it moves in, `head` a ball to stay out of, `row` where along the car their seat is. */
  step(p: Pair, dt: number, felt: Vector3, up: Vector3, room: Vehicle | null, head: Vector3 | null, row = room?.spec.seat[2] ?? 0): void {
    if (this.still > 0.4 && felt.lengthSq() < 60) return;
    const n = Math.max(1, Math.ceil(dt / 0.004)), h = dt / n;
    for (let i = 0; i < n; i++) {
      this.v.addScaledVector(up, -9.81 * h).addScaledVector(felt, -h * 0.4).multiplyScalar(1 - 0.5 * h).clampLength(0, 9);
      p.at.addScaledVector(this.v, h);
      const w = this.spin.length();
      if (w > 1e-3) p.turn.premultiply(Q.setFromAxisAngle(D.copy(this.spin).divideScalar(w), w * h)).normalize();
      if (head && D.subVectors(p.at, head).lengthSq() < 0.0169) this.bounce(p, D.normalize(), Math.min(1.4 * h, 0.13 - p.at.distanceTo(head)), 0.15);
      if (room) this.cabin(p, room, row); else { const y = groundHeight(p.at.x, p.at.z) + 0.02; if (p.at.y < y) this.bounce(p, D.set(0, 1, 0), y - p.at.y, 0.3); }
    }
    this.still = this.v.lengthSq() < 0.01 ? this.still + dt : 0;
  }

  private cabin(p: Pair, car: Vehicle, sz: number): void {
    const s = car.spec, [sx, sy] = s.seat, a = p.at, w = s.width / 2 - 0.17;
    // Roof, then the slope of the windscreen.
    const roof = s.height - 0.09, slope = (a.z - s.roofFront) / Math.max(0.1, s.cowl - s.roofFront);
    if (slope > 0) {
      const y = roof - slope * (roof - s.beltY); F.set(0, -(s.cowl - s.roofFront), -(roof - s.beltY)).normalize();
      const deep = (a.y - y) * -F.y; if (deep > 0) this.bounce(p, F, deep, 0.25);
    } else if (a.y > roof) this.bounce(p, F.set(0, -1, 0), a.y - roof, 0.25);
    const side = w * (a.y > s.beltY ? 1 - 0.3 * (a.y - s.beltY) / Math.max(0.2, s.height - s.beltY) : 1);
    if (Math.abs(a.x) > side) this.bounce(p, F.set(-Math.sign(a.x), 0, 0), Math.abs(a.x) - side, 0.25);
    if (a.z < sz - 0.27) this.bounce(p, F.set(0, 0, 1), sz - 0.27 - a.z, 0.2);
    // The dashboard, or the backs of the seats in front.
    const dash = sz < s.seat[2] - 0.3 ? sz + 0.42 : Math.max(s.cowl - 0.4, sz + 0.52);
    if (a.z > dash && a.y < s.beltY) { if (s.beltY - a.y < a.z - dash) this.bounce(p, F.set(0, 1, 0), s.beltY - a.y, 0.2); else this.bounce(p, F.set(0, 0, -1), a.z - dash, 0.2); }
    // Seat cushions and laps, or the floor between and in front of them.
    const seat = a.z < sz + 0.3 && Math.min(Math.abs(a.x - sx), Math.abs(a.x + sx)) < 0.24, y = seat ? sy + (Math.abs(a.x - sx) < 0.24 ? 0.2 : 0.09) : s.clearance + 0.17;
    if (a.y < y) this.bounce(p, F.set(0, 1, 0), Math.min(0.03, y - a.y), 0.2);
  }

  private bounce(p: Pair, n: Vector3, deep: number, e: number): void {
    p.at.addScaledVector(n, deep);
    const out = this.v.dot(n);
    if (out >= 0) return;
    this.v.addScaledVector(n, -(1 + e) * out).multiplyScalar(0.8);
    if (out < -0.4) this.spin.multiplyScalar(0.8);
    if (n.y > 0.8 && out > -0.5) this.spin.multiplyScalar(0.6);
  }
}

/** Draws every pair of glasses near the camera. */
export class Opticians {
  private frames: InstancedMesh[] = []; private lenses: InstancedMesh[] = [];
  private n = STYLES.map(() => 0);
  constructor(group: Group, readonly max: number) {
    for (const s of STYLES) {
      const [f, l] = build(s);
      const frame = new InstancedMesh(f, new MeshStandardMaterial({ roughness: s.wire ? 0.28 : 0.3, metalness: s.wire ? 0.85 : 0, envMapIntensity: 0.55 }), max);
      // Clear glass is seen only by what it mirrors: the reflection is added, nothing is blurred over.
      const lens = new InstancedMesh(l, new MeshStandardMaterial({
        color: s.dark ? 0x0c0d0c : 0x000000, roughness: 0.04, transparent: true, opacity: s.dark ? 0.9 : 0.05, side: DoubleSide, depthWrite: false, envMapIntensity: s.dark ? 0.45 : 0.4,
        blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
      }), max);
      lens.renderOrder = 3;
      for (const m of [frame, lens]) { m.count = 0; m.visible = false; m.frustumCulled = false; m.instanceMatrix.setUsage(DynamicDrawUsage); group.add(m); }
      frame.setColorAt(0, COL.set(0));
      this.frames.push(frame); this.lenses.push(lens);
    }
  }
  begin(): void { this.n.fill(0); }
  /** `frame` is what the pair's place is measured in, null for the world. */
  add(p: Pair, frame: Matrix4 | null): void {
    const k = p.style - 1, i = this.n[k]++;
    if (i >= this.max) return;
    M.compose(p.at, p.turn, S.set(p.wide, 1, p.long));
    if (frame) M.premultiply(frame);
    this.frames[k].setMatrixAt(i, M); this.lenses[k].setMatrixAt(i, M);
    const c = STYLES[k].colors; this.frames[k].setColorAt(i, COL.set(c[p.color % c.length]));
  }
  end(): void {
    this.frames.forEach((f, k) => {
      for (const m of [f, this.lenses[k]]) { m.count = Math.min(this.max, this.n[k]); m.visible = m.count > 0; if (m.visible) { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; } }
    });
  }
}

/** Stretches a pair to fit a face. */
export function fit(p: Pair, g: { half: number; ears: number }): void { p.wide = Math.max(0.94, (g.half - 0.009) / HALF); p.long = (g.ears + 0.012) / EARS; }
