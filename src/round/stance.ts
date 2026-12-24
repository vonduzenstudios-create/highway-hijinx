import { Quaternion, Vector3 } from 'three';
import moves from './moves.json';

/** Joints of the figure at rest: standing, arms held a little away. x left, y up, z forward, feet on y = 0. */
export const REST = {
  pelvis: [0, 0.95, 0], spine: [0, 1.08, 0], chest: [0, 1.27, -0.01], head: [0, 1.52, -0.01], pack: [0, 1.36, -0.13],
  hip: [0.092, 0.92, 0], knee: [0.112, 0.505, 0.008], ankle: [0.122, 0.09, -0.02],
  shoulder: [0.18, 1.42, -0.02], elbow: [0.352, 1.186, -0.03], wrist: [0.512, 0.99, -0.005],
} as const;

const v = (a: readonly number[]) => new Vector3(a[0], a[1], a[2]);
export const THIGH = v(REST.hip).distanceTo(v(REST.knee)), SHIN = v(REST.knee).distanceTo(v(REST.ankle));
export const UPPER = v(REST.shoulder).distanceTo(v(REST.elbow)), FORE = v(REST.elbow).distanceTo(v(REST.wrist));
/** Height of a wrist when the hand is flat on the ground, and of an ankle when the foot is. */
const PALM = 0.085, SOLE = 0.09;

export const ease = (t: number) => { const u = Math.max(0, Math.min(1, t)); return u * u * (3 - 2 * u); };

/** A whole body held in place, in world space: how the trunk is turned, and where hands and feet are. */
export class Stance {
  readonly hips = new Vector3();
  readonly pelvis = new Quaternion(); readonly spine = new Quaternion(); readonly chest = new Quaternion(); readonly head = new Quaternion();
  /** Left hand, right hand, left foot, right foot, and the way each elbow and knee points. */
  readonly ends = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  readonly poles = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  readonly soles = [new Quaternion(), new Quaternion()];

  /** Where a limb starts, from how the trunk is held. */
  root(limb: number, out: Vector3): Vector3 {
    const s = limb % 2 ? -1 : 1;
    if (limb > 1) return out.set(REST.hip[0] * s, REST.hip[1] - REST.pelvis[1], REST.hip[2]).applyQuaternion(this.pelvis).add(this.hips);
    const step = (a: readonly number[], b: readonly number[], q: Quaternion, k = 1) => out.add(A.set((a[0] - b[0]) * k, a[1] - b[1], a[2] - b[2]).applyQuaternion(q));
    out.copy(this.hips); step(REST.spine, REST.pelvis, this.pelvis); step(REST.chest, REST.spine, this.spine);
    return step(REST.shoulder, REST.chest, this.chest, s);
  }
}
const A = new Vector3(), R = new Quaternion(), UP = new Vector3(0, 1, 0);

/** One motion capture frame between two of its neighbours. */
function read(frames: readonly number[][], u: number, out: number[]): number[] {
  const i = Math.max(0, Math.min(frames.length - 2, Math.floor(u))), k = Math.max(0, Math.min(1, u - i)), a = frames[i], b = frames[i + 1];
  for (let n = 0; n < a.length; n++) out[n] = (a[n] + (b[n] - a[n]) * k) / 1000;
  return out;
}

/** A cartwheel, performed by a person and fitted to him. Hands and feet stay put on whatever ground is under them. */
export class Cartwheel {
  /** Real seconds: he is quicker than the gymnast was. */
  static readonly SECONDS = (moves.cartwheel.frames.length - 1) / moves.cartwheel.fps / 1.3;
  readonly stance = new Stance();
  private row: number[] = [];
  private pins = [0, 1, 2, 3].map(() => ({ on: false, at: new Vector3() }));

  /** Metres travelled by `t`, 0..1 through the move. */
  static travel(t: number): number { return (read(moves.cartwheel.frames, t * (moves.cartwheel.frames.length - 1), SPARE)[2]) * STRETCH; }

  start(): void { for (const p of this.pins) p.on = false; }

  /** Poses him at `t`, 0..1, over the point `at` on the ground, travelling toward `yaw`. */
  pose(t: number, at: Vector3, yaw: number, height: (x: number, z: number) => number): Stance {
    const r = read(moves.cartwheel.frames, t * (moves.cartwheel.frames.length - 1), this.row), s = this.stance;
    R.setFromAxisAngle(UP, yaw);
    s.hips.set(r[0], r[1], 0).applyQuaternion(R).add(at);
    let n = 3;
    for (const q of [s.pelvis, s.spine, s.chest, s.head]) { q.set(r[n], r[n + 1], r[n + 2], r[n + 3]).normalize().premultiply(R); n += 4; }
    for (let i = 0; i < 4; i++, n += 6) {
      const e = s.ends[i], len = i < 2 ? UPPER + FORE : THIGH + SHIN, flat = i < 2 ? PALM : SOLE, pin = this.pins[i];
      s.root(i, e).add(A.set(r[n], r[n + 1], r[n + 2]).applyQuaternion(R).multiplyScalar(len));
      s.poles[i].set(r[n + 3], r[n + 4], r[n + 5]).applyQuaternion(R);
      const low = height(e.x, e.z) + flat, near = 1 - ease((e.y - low - 0.03) / 0.16);
      // What touches the ground stays where it first touched it.
      if (near > 0.75 && !pin.on) { pin.on = true; pin.at.copy(e); } else if (near < 0.05) pin.on = false;
      if (pin.on) { e.x += (pin.at.x - e.x) * near; e.z += (pin.at.z - e.z) * near; e.y += (height(e.x, e.z) + flat - e.y) * near; }
      e.y = Math.max(e.y, height(e.x, e.z) + flat);
    }
    for (const q of s.soles) { q.set(r[n], r[n + 1], r[n + 2], r[n + 3]).normalize().premultiply(R); n += 4; }
    return s;
  }
}
/** He carries more speed into it than the gymnast, so he covers more ground. */
const STRETCH = 1.25;
const SPARE: number[] = [];
