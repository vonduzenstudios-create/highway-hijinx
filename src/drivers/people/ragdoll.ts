import { Quaternion, Vector3 } from 'three';
import { groundHeight } from '../../world/road';
import { bone, frame, HEAD, UPPER, type Pose, type Skeleton } from './rig';

/** Points of a falling body: a person of 1.75 m standing at the origin, facing +z. */
const REST: [number, number, number][] = [
  [0, 0.95, 0], [0, 1.44, -0.03], [0, 1.66, 0.02], [0.18, 1.42, -0.03], [-0.18, 1.42, -0.03], [0.25, 1.13, -0.04], [-0.25, 1.13, -0.04],
  [0.27, 0.87, 0.06], [-0.27, 0.87, 0.06], [0.09, 0.92, 0], [-0.09, 0.92, 0], [0.11, 0.5, 0.03], [-0.11, 0.5, 0.03], [0.12, 0.08, -0.02], [-0.12, 0.08, -0.02],
];
/** The same points of someone at the wheel, from the middle of the hips. */
const SEATED: [number, number, number][] = [
  [0, 0, 0], [0, 0.48, -0.09], [0, 0.7, -0.03], [0.18, 0.46, -0.09], [-0.18, 0.46, -0.09], [0.25, 0.21, 0.05], [-0.25, 0.21, 0.05],
  [0.18, 0.32, 0.28], [-0.18, 0.32, 0.28], [0.09, -0.02, 0.02], [-0.09, -0.02, 0.02], [0.11, 0.09, 0.42], [-0.11, 0.09, 0.42], [0.11, -0.3, 0.55], [-0.11, -0.3, 0.55],
];
const RADIUS = [0.13, 0.13, 0.11, 0.08, 0.08, 0.05, 0.05, 0.05, 0.05, 0.1, 0.1, 0.07, 0.07, 0.07, 0.07];
const WEIGHT = [15, 14, 5, 5, 5, 2.5, 2.5, 1.6, 1.6, 6, 6, 5, 5, 3, 3];
const N = REST.length;
/** Pairs that keep their distance: bones, and braces that keep the trunk from folding flat. */
const STICKS: [number, number][] = [[0, 1], [1, 2], [1, 3], [1, 4], [3, 4], [3, 5], [5, 7], [4, 6], [6, 8], [0, 9], [0, 10], [9, 10], [9, 11], [11, 13], [10, 12], [12, 14], [3, 9], [4, 10], [3, 10], [4, 9]];
/** Pairs that may not come closer than a share of their standing distance: joints only bend so far. */
const APART: [number, number, number][] = [[2, 0, 0.8], [2, 3, 0.85], [2, 4, 0.85], [7, 3, 0.4], [8, 4, 0.4], [13, 9, 0.42], [14, 10, 0.42], [11, 1, 0.55], [12, 1, 0.55], [11, 12, 0.6], [13, 14, 0.5], [5, 9, 0.5], [6, 10, 0.5]];
const dist = (a: number, b: number) => Math.hypot(REST[a][0] - REST[b][0], REST[a][1] - REST[b][1], REST[a][2] - REST[b][2]);
const LEN = STICKS.map(([a, b]) => dist(a, b)), MIN = APART.map(([a, b, k]) => dist(a, b) * k);
const H = 1 / 240;

/** Boxes a body can land on or slide into. */
export interface Block { inside(p: Vector3, radius: number, push: Vector3): boolean; velocity: Vector3; /** Friction, 0.5 if not given. */ grip?: number }

const push = new Vector3(), a = new Vector3(), b = new Vector3(), c = new Vector3(), d = new Vector3(), q = new Quaternion(), q0 = new Quaternion();

/** A person who has been knocked off their feet: weights joined by sticks. */
export class Ragdoll {
  readonly p: Vector3[]; private o: Vector3[];
  still = 0; age = 0; private owed = 0;
  /** Down, and all but still. */
  private calm = false;
  /** How hard the body first touched something, m/s, or -1 while it is still in the air. */
  landed = -1;

  /** Someone thrown out of a seat: `place` puts seated points into the world, `spin` turns the body about its hips, rad/s. */
  static seated(place: (p: Vector3) => Vector3, velocity: Vector3, spin: Vector3): Ragdoll {
    const r = new Ragdoll(a.set(0, 0, 0), 0, b.set(0, 0, 0), 0, () => 0.5);
    r.p.forEach((p, i) => place(p.fromArray(SEATED[i])));
    // Settle the lengths first, or they would snap into place as speed.
    for (let i = 0; i < 40; i++) r.hold();
    const hips = r.p[0].clone();
    r.o = r.p.map((p) => p.clone().addScaledVector(new Vector3().subVectors(p, hips).cross(spin).negate().add(velocity), -H));
    return r;
  }

  constructor(at: Vector3, yaw: number, velocity: Vector3, hitHeight: number, random: () => number) {
    const s = Math.sin(yaw), k = Math.cos(yaw);
    this.p = REST.map(([x, y, z]) => new Vector3(at.x + x * k + z * s, at.y + y, at.z - x * s + z * k));
    // The part that was hit goes first; the rest is dragged along, which sets the body spinning.
    this.o = this.p.map((p, i) => {
      const f = 0.35 + 0.85 * Math.exp(-(((REST[i][1] - hitHeight) / 0.45) ** 2)), j = () => (random() - 0.5) * 0.8;
      return p.clone().sub(new Vector3(velocity.x * f + j(), velocity.y + j(), velocity.z * f + j()).multiplyScalar(H));
    });
  }

  /** Friction of the road. */
  rub = 0.7;

  get hips(): Vector3 { return this.p[0]; }
  /** How fast the body goes as a whole. */
  velocity(out: Vector3): Vector3 {
    let m = 0; out.set(0, 0, 0);
    for (let i = 0; i < N; i++) { out.addScaledVector(this.p[i], WEIGHT[i]).addScaledVector(this.o[i], -WEIGHT[i]); m += WEIGHT[i]; }
    return out.multiplyScalar(1 / m / H);
  }
  /** True when the chest faces up. */
  get faceUp(): boolean { return a.subVectors(this.p[3], this.p[4]).cross(b.subVectors(this.p[1], this.p[0])).y > 0; }

  /** Speeds the whole body up along `way` until it goes `speed` faster than `base`, by at most `most`. */
  hurry(way: Vector3, base: Vector3, speed: number, most: number): void {
    a.set(0, 0, 0); let m = 0;
    for (let i = 0; i < N; i++) { a.addScaledVector(this.p[i], WEIGHT[i]).addScaledVector(this.o[i], -WEIGHT[i]); m += WEIGHT[i]; }
    const lack = speed - (a.dot(way) / m / H - base.dot(way));
    if (lack > 0) for (const o of this.o) o.addScaledVector(way, -Math.min(lack, most) * H);
  }

  /** Bones keep their length and joints bend only so far. */
  private hold(): void {
    STICKS.forEach(([i, j], k) => this.pull(i, j, LEN[k], false));
    APART.forEach(([i, j], k) => this.pull(i, j, MIN[k], true));
    // Knees do not bend backward.
    c.subVectors(this.p[9], this.p[10]).cross(b.subVectors(this.p[1], this.p[0])).normalize();
    for (const i of [9, 10]) {
      const hip = this.p[i], knee = this.p[i + 2], foot = this.p[i + 4], bent = d.addVectors(hip, foot).multiplyScalar(0.5).sub(knee).dot(c);
      if (bent > 0) { knee.addScaledVector(c, bent * 0.3); hip.addScaledVector(c, -bent * 0.12); foot.addScaledVector(c, -bent * 0.3); }
    }
  }

  /** `own` is the car they came out of: touching that is not landing. */
  step(dt: number, blocks: readonly Block[], own: Block | null = null): void {
    this.owed = Math.min(this.owed + dt, 0.05); this.age += dt;
    let moved = 0;
    for (; this.owed >= H; this.owed -= H) {
      this.stiffen();
      for (let i = 0; i < N; i++) {
        const p = this.p[i], o = this.o[i], vx = p.x - o.x, vy = p.y - o.y, vz = p.z - o.z;
        o.copy(p); p.x += vx * 0.9995; p.y += vy * 0.9995 - 9.81 * H * H; p.z += vz * 0.9995;
      }
      for (let it = 0; it < 5; it++) this.hold();
      for (let i = 0; i < N; i++) {
        const p = this.p[i], o = this.o[i], floor = groundHeight(p.x, p.z) + RADIUS[i];
        if (p.y < floor) {
          const drop = o.y - p.y; p.y = floor; o.y = floor - Math.max(0, drop) * 0.12;
          this.drag(i, this.rub, Math.max(drop, 0) + 9.81 * H * H * 3, 0, 0);
          if (this.landed < 0) this.landed = Math.max(0, drop / H);
        }
        for (const bl of blocks) if (bl.inside(p, RADIUS[i], push)) {
          const hard = this.meet(i, bl);
          // Brushing past something is not landing on it.
          if (this.landed < 0 && hard > 2) this.landed = hard;
        }
        if (own?.inside(p, RADIUS[i], push)) this.meet(i, own);
        moved = Math.max(moved, Math.abs(p.x - o.x) + Math.abs(p.y - o.y) + Math.abs(p.z - o.z));
      }
    }
    if (moved / H < 0.35) this.still += dt; else if (moved > 0) this.still = 0;
  }

  /** Joints and clothes take the swing out of limbs once the body has come down, or a head or legs over the edge of a roof would move for ever. */
  private stiffen(): void {
    this.calm = false;
    if (this.landed < 0 || this.velocity(c).lengthSq() > 1) return;
    let swing = 0, m = 0;
    for (let i = 0; i < N; i++) { swing += d.subVectors(this.p[i], this.o[i]).addScaledVector(c, -H).lengthSq() * WEIGHT[i]; m += WEIGHT[i]; }
    this.calm = Math.sqrt(swing / m) / H < 0.15;
    const firm = this.calm ? 0.25 : 0.03;
    for (let i = 0; i < N; i++) this.o[i].lerp(d.copy(this.p[i]).addScaledVector(c, -H), firm);
  }

  /** Moved out of a block along `push`, taking on its speed and hardly bouncing. Returns how hard they met, m/s. */
  private meet(i: number, bl: Block): number {
    const p = this.p[i], o = this.o[i], l = push.length();
    if (l < 1e-9) return 0;
    push.multiplyScalar(1 / l);
    const into = -(push.dot(p) - push.dot(o) - push.dot(bl.velocity) * H), stop = into > 0 ? into * 1.12 : 0;
    // Deep ones are eased out over a few steps, so nobody jumps, and least of all someone who lies still across an edge.
    const ease = Math.min(l, this.calm ? 0.001 : 0.05);
    p.addScaledVector(push, ease); o.addScaledVector(push, ease - stop);
    this.drag(i, bl.grip ?? 0.5, stop + 0.0003, bl.velocity.x * H, bl.velocity.z * H);
    return into / H;
  }

  /** Friction against something moving at (vx, vz) metres per step. */
  private drag(i: number, mu: number, press: number, vx: number, vz: number): void {
    const p = this.p[i], o = this.o[i], x = p.x - o.x - vx, z = p.z - o.z - vz, l = Math.hypot(x, z);
    if (l < 1e-9) return;
    const k = Math.min(1, (mu * press) / l); o.x += x * k; o.z += z * k;
  }

  private pull(i: number, j: number, len: number, min: boolean): void {
    const p = this.p[i], r = this.p[j]; a.subVectors(r, p);
    const l = a.length() || 1e-6;
    if (min && l >= len) return;
    const wi = 1 / WEIGHT[i], wj = 1 / WEIGHT[j], k = (l - len) / l / (wi + wj);
    p.addScaledVector(a, k * wi); r.addScaledVector(a, -k * wj);
  }

  /** Reads the fallen body into a pose whose frame sits at `origin`, unrotated. */
  pose(sk: Skeleton, origin: Vector3, out: Pose, fist = 0.3): void {
    const P = (i: number, v: Vector3) => v.subVectors(this.p[i], origin);
    const basis = (left: Vector3, up: Vector3, o: Quaternion) => frame(left, up, o);
    out.rest(sk);
    basis(a.subVectors(this.p[9], this.p[10]), b.subVectors(this.p[1], this.p[0]), q);
    out.rot[bone.hips].copy(q);
    basis(a.subVectors(this.p[3], this.p[4]), b, q0);
    for (const i of UPPER) out.rot[i].copy(q0);
    out.rot[bone.spine].copy(q).slerp(q0, 0.5);
    basis(a, b.subVectors(this.p[2], this.p[1]), q);
    for (const i of HEAD) out.rot[i].copy(q0).slerp(q, 0.85);
    out.rot[bone.neck].copy(q0).slerp(q, 0.5);
    P(0, out.hips); out.solve(sk);
    const back = c.set(0, 0, -1).applyQuaternion(q0).clone(), front = back.clone().negate();
    const limb = (l: 'armL' | 'armR' | 'legL' | 'legR', root: number, mid: number, end: number, hint: Vector3) => {
      P(end, d);
      a.subVectors(this.p[mid], this.p[root]); b.subVectors(this.p[end], this.p[root]);
      a.addScaledVector(b, -a.dot(b) / Math.max(1e-6, b.lengthSq())).multiplyScalar(6).addScaledVector(hint, 0.35);
      out.reach(sk, l, d, a);
    };
    limb('armL', 3, 5, 7, back); limb('armR', 4, 6, 8, back); limb('legL', 9, 11, 13, front); limb('legR', 10, 12, 14, front);
    for (const s of ['L', 'R']) {
      out.rot[bone[`hand${s}`]].copy(out.rot[bone[`fore${s}`]]);
      // Feet hang relaxed, toes a little down.
      q.setFromAxisAngle(a.set(1, 0, 0), 0.5); out.rot[bone[`foot${s}`]].copy(out.rot[bone[`shin${s}`]]).multiply(q); out.rot[bone[`toe${s}`]].copy(out.rot[bone[`foot${s}`]]);
    }
    out.fist[0] = out.fist[1] = fist; out.finish(sk);
  }
}
