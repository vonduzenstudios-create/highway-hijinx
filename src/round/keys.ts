import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { ease, type Stance } from './stance';

export type P3 = readonly [number, number, number];

/** A whole body in some frame (a car's, or a spot on the ground): x left, y up, z ahead. */
export interface Body {
  hips: P3;
  /** Way he faces, 0 is ahead, positive to the left. */
  yaw: number;
  /** How far pelvis, spine, chest and head bend forward. */
  bend: readonly [number, number, number, number];
  /** Chest and head turned left of the hips. */
  twist?: number; look?: number;
  /** Wrists, left and right, then ankles. */
  hands: readonly [P3, P3];
  feet: readonly [P3, P3];
  /** Heels lifted: how far each foot tips onto its toes. */
  tip?: readonly [number, number];
}

const E = new Euler(), T = new Quaternion(), R = new Quaternion(), M = new Matrix4();
export const flat = (b: Body): number[] => [...b.hips, b.yaw, ...b.bend, b.twist ?? 0, b.look ?? 0, ...b.hands.flat(), ...b.feet.flat(), ...(b.tip ?? [0, 0])];

/** Puts a body, as `flat` numbers, into the world. */
export function write(n: readonly number[], frame: Matrix4, out: Stance): Stance {
  const yaw = n[3], s = Math.sin(yaw), c = Math.cos(yaw);
  R.setFromRotationMatrix(M.extractRotation(frame));
  const turn = (q: Quaternion, pitch: number, way: number) => q.copy(R).multiply(T.setFromEuler(E.set(pitch, way, 0, 'YXZ')));
  const way = (o: Vector3, left: number, up: number, ahead: number) => o.set(c * left + s * ahead, up, -s * left + c * ahead).applyQuaternion(R);
  out.hips.set(n[0], n[1], n[2]).applyMatrix4(frame);
  turn(out.pelvis, n[4], yaw); turn(out.spine, n[5], yaw + n[8] * 0.5); turn(out.chest, n[6], yaw + n[8]); turn(out.head, n[7], yaw + n[8] + n[9]);
  for (let i = 0; i < 4; i++) out.ends[i].set(n[10 + i * 3], n[11 + i * 3], n[12 + i * 3]).applyMatrix4(frame);
  for (const i of [0, 1]) {
    const l = i ? -1 : 1;
    way(out.poles[i], l * 0.7, -0.75, -0.45); way(out.poles[2 + i], l * 0.22, 0.25, 1);
    turn(out.soles[i], n[22 + i], yaw + l * 0.12);
  }
  return out;
}

/** A move told in bodies at certain seconds, easing from one to the next. */
export class Move {
  private rows: { t: number; n: number[] }[];
  private mix: number[] = [];
  /** `flowing` moves through the bodies in one swing instead of coming to rest in each: for a run or a jump. */
  constructor(keys: readonly { t: number; body: Body }[], private flowing = false) { this.rows = keys.map((k) => ({ t: k.t, n: flat(k.body) })); }
  get seconds(): number { return this.rows[this.rows.length - 1].t; }
  at(t: number, frame: Matrix4, out: Stance): Stance {
    const r = this.rows;
    let i = 0;
    while (i < r.length - 2 && t > r[i + 1].t) i++;
    const a = r[i], b = r[Math.min(i + 1, r.length - 1)], w = Math.max(1e-6, b.t - a.t), k = ease((t - a.t) / w);
    if (this.flowing) {
      const p = r[Math.max(0, i - 1)], q = r[Math.min(i + 2, r.length - 1)], u = Math.max(0, Math.min(1, (t - a.t) / w)), u2 = u * u, u3 = u2 * u;
      for (let j = 0; j < a.n.length; j++) {
        const m0 = p === a ? 0 : ((b.n[j] - p.n[j]) / (b.t - p.t)) * w, m1 = q === b ? 0 : ((q.n[j] - a.n[j]) / (q.t - a.t)) * w;
        this.mix[j] = (2 * u3 - 3 * u2 + 1) * a.n[j] + (u3 - 2 * u2 + u) * m0 + (3 * u2 - 2 * u3) * b.n[j] + (u3 - u2) * m1;
      }
    } else for (let j = 0; j < a.n.length; j++) this.mix[j] = a.n[j] + (b.n[j] - a.n[j]) * k;
    return write(this.mix, frame, out);
  }
}

/** `out` becomes part `a`, part `b`. */
export function mixStance(a: Stance, b: Stance, k: number, out: Stance): Stance {
  out.hips.lerpVectors(a.hips, b.hips, k);
  for (const q of ['pelvis', 'spine', 'chest', 'head'] as const) out[q].slerpQuaternions(a[q], b[q], k);
  for (let i = 0; i < 4; i++) { out.ends[i].lerpVectors(a.ends[i], b.ends[i], k); out.poles[i].lerpVectors(a.poles[i], b.poles[i], k); }
  for (const i of [0, 1]) out.soles[i].slerpQuaternions(a.soles[i], b.soles[i], k);
  return out;
}
