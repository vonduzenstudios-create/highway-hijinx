import { Matrix4, Quaternion, Vector3 } from 'three';

/**
 * Skeleton maths without a screen. A pose stores one rotation per bone, measured in the person's
 * own frame (x left, y up, z forward) from the rest pose. Joint positions follow from the lengths
 * of each person's own bones, so the same pose fits everyone.
 */
export const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'] as const;
const side = (s: 'L' | 'R'): [string, string][] => [
  [`clav${s}`, 'chest'], [`arm${s}`, `clav${s}`], [`armTwist${s}`, `arm${s}`], [`fore${s}`, `arm${s}`], [`foreTwist${s}`, `fore${s}`], [`hand${s}`, `fore${s}`],
  ...FINGERS.flatMap((f): [string, string][] => [[`${f}1${s}`, `hand${s}`], [`${f}2${s}`, `${f}1${s}`], [`${f}3${s}`, `${f}2${s}`]]),
  [`thigh${s}`, 'hips'], [`shin${s}`, `thigh${s}`], [`foot${s}`, `shin${s}`], [`toe${s}`, `foot${s}`],
];
/** Bone names with their parents, parents first. The order matches the asset files. */
export const RIG: [string, string | null][] = [
  ['hips', null], ['spine', 'hips'], ['chest', 'spine'], ['neck', 'chest'], ['head', 'neck'], ['eyeL', 'head'], ['eyeR', 'head'], ...side('L'), ...side('R'),
];
export const BONES = RIG.length;
export const bone: Record<string, number> = Object.fromEntries(RIG.map(([n], i) => [n, i]));
const PARENT = RIG.map(([, p]) => (p ? bone[p] : -1));

/** The same bone on the other side of the body. */
const OTHER = RIG.map(([n]) => bone[/[LR]$/.test(n) ? n.slice(0, -1) + (n.endsWith('L') ? 'R' : 'L') : n]);

/** What a face can do, in asset order. */
export const FACE = ['blink', 'wide', 'browUp', 'browDown', 'open', 'stretch', 'snarl', 'press', 'round', 'squint'] as const;
export type FaceShape = (typeof FACE)[number];

const X = new Vector3(), Y = new Vector3(), Z = new Vector3(), M = new Matrix4();
/** Rotation whose x axis is `p` and whose y axis leans toward `s`. */
export function frame(p: Vector3, s: Vector3, out: Quaternion): Quaternion {
  X.copy(p).normalize(); Z.crossVectors(X, s).normalize(); Y.crossVectors(Z, X);
  return out.setFromRotationMatrix(M.makeBasis(X, Y, Z));
}

const LIMBS = { armL: ['armL', 'foreL', 'handL'], armR: ['armR', 'foreR', 'handR'], legL: ['thighL', 'shinL', 'footL'], legR: ['thighR', 'shinR', 'footR'] } as const;
export type Limb = keyof typeof LIMBS;
interface LimbRest { a: number; b: number; c: number; l1: number; l2: number; ra: Quaternion; rb: Quaternion }

/** One person's measurements. */
export class Skeleton {
  readonly rest: Vector3[] = [];
  /** Hip joint height, metres. */
  readonly leg: number;
  readonly limbs = {} as Record<Limb, LimbRest>;
  /** Undoes the rest direction of each hand: x along the fingers, y toward the thumb. */
  readonly palm = { L: new Quaternion(), R: new Quaternion() };
  /** Axis each finger bends about, in the rest frame. */
  readonly curl: Record<number, Vector3> = {};

  constructor(joints: ArrayLike<number>) {
    for (let i = 0; i < BONES; i++) this.rest.push(new Vector3(joints[i * 3], joints[i * 3 + 1], joints[i * 3 + 2]));
    this.leg = this.rest[0].y;
    for (const [k, [a, b, c]] of Object.entries(LIMBS)) {
      const A = this.rest[bone[a]], B = this.rest[bone[b]], C = this.rest[bone[c]];
      const u = B.clone().sub(A), v = C.clone().sub(B), ax = u.clone().cross(new Vector3(0, 0, k.startsWith('arm') ? 1 : -1));
      this.limbs[k as Limb] = {
        a: bone[a], b: bone[b], c: bone[c], l1: u.length(), l2: v.length(),
        ra: frame(u, ax, new Quaternion()).invert(), rb: frame(v, ax, new Quaternion()).invert(),
      };
    }
    for (const s of ['L', 'R'] as const) {
      const at = (n: string) => this.rest[bone[n + s]], bend = new Vector3();
      for (const f of ['index', 'middle', 'ring', 'pinky'])
        bend.add(at(`${f}2`).clone().sub(at(`${f}1`)).cross(at(`${f}3`).clone().sub(at(`${f}2`))));
      frame(at('middle1').clone().sub(at('hand')), at('thumb2').clone().sub(at('hand')), this.palm[s]).invert();
      // Fingers curl about the line of the knuckles, toward the palm.
      const line = at('index1').clone().sub(at('pinky1')).normalize();
      if (line.dot(bend) < 0) line.negate();
      for (const f of ['index', 'middle', 'ring', 'pinky']) for (const k of [1, 2, 3]) this.curl[bone[`${f}${k}${s}`]] = line;
      const th = at('thumb2').clone().sub(at('thumb1')).cross(at('thumb3').clone().sub(at('thumb2'))).normalize();
      for (const k of [1, 2, 3]) this.curl[bone[`thumb${k}${s}`]] = th;
    }
  }
}

export interface Clip { name: string; frames: number; dt: number; /** Leg lengths per second. */ speed: number; loop: boolean; at: number }
/** Motion capture: rotations of the main bones, plus where the hips are, in leg lengths. */
export class Motion {
  readonly clips = new Map<string, Clip>();
  readonly map: number[];
  constructor(readonly data: Int16Array, bones: string[], clips: Clip[]) {
    this.map = bones.map((b) => bone[b]);
    for (const c of clips) this.clips.set(c.name, c);
  }
}

const q = new Quaternion(), q2 = new Quaternion(), v = new Vector3(), v2 = new Vector3(), pole = new Vector3(), ax = new Vector3();

/** Bones of each arm and the first of each finger, whose three lie next to each other. How far they bend in a fist, radians. */
const HANDS = (['L', 'R'] as const).map((s) => ({
  arm: bone[`arm${s}`], armTwist: bone[`armTwist${s}`], fore: bone[`fore${s}`], foreTwist: bone[`foreTwist${s}`], hand: bone[`hand${s}`], fingers: FINGERS.map((f) => bone[`${f}1${s}`]),
}));
const THUMB = [0.25, 0.55, 0.7], CURL = [1.35, 1.65, 1.1];

export class Pose {
  /** Rotation of every bone in the person's frame. */
  readonly rot: Quaternion[] = Array.from({ length: BONES }, () => new Quaternion());
  /** Joint positions in the person's frame, filled by solve(). */
  readonly pos: Vector3[] = Array.from({ length: BONES }, () => new Vector3());
  readonly hips = new Vector3();
  readonly face = new Float32Array(FACE.length);
  /** A struck face, see Flesh: pressed flat, height and phase of the waves in the skin, redness, then how far the soft parts lag behind the skull, then soot from a fire, and last what somebody is covered in: how much of it, 0 to 1, below zero if it is a powder, and its colour as one number. */
  readonly flesh = new Float32Array(10);
  /** 0 open hand .. 1 fist, left and right. */
  readonly fist = [0.25, 0.25];
  /** Index fingers held out straight, for pointing. */
  readonly point = [0, 0];
  /** Eye direction relative to the head: left, up, radians. */
  eyeX = 0; eyeY = 0;

  /** Everyone facing forward, arms at the rest angle. */
  rest(sk: Skeleton): this { for (const r of this.rot) r.identity(); this.hips.copy(sk.rest[0]); return this; }

  /** Reads a clip at a time in seconds. */
  sample(m: Motion, name: string, t: number, sk: Skeleton): this {
    const c = m.clips.get(name)!, u = t / c.dt, n = c.frames, d = m.data, w = (m.map.length + 1) * 4;
    let i = Math.floor(u), f = u - i, k: number;
    if (c.loop) { i = ((i % n) + n) % n; k = (i + 1) % n; } else { if (i >= n - 1) { i = n - 1; f = 0; } if (i < 0) { i = 0; f = 0; } k = Math.min(n - 1, i + 1); }
    const a = c.at + i * w, b = c.at + k * w, g = 1 - f, s = sk.leg / 16384;
    this.hips.set((d[a] * g + d[b] * f) * s, (d[a + 1] * g + d[b + 1] * f) * s, (d[a + 2] * g + d[b + 2] * f) * s);
    for (let j = 0; j < m.map.length; j++) {
      const p = a + 4 + j * 4, r = b + 4 + j * 4;
      const e = d[p] * d[r] + d[p + 1] * d[r + 1] + d[p + 2] * d[r + 2] + d[p + 3] * d[r + 3] < 0 ? -f : f;
      this.rot[m.map[j]].set(d[p] * g + d[r] * e, d[p + 1] * g + d[r + 1] * e, d[p + 2] * g + d[r + 2] * e, d[p + 3] * g + d[r + 3] * e).normalize();
    }
    return this;
  }

  /** Moves toward another pose. */
  blend(o: Pose, t: number, from = 0, to = BONES): this {
    if (from === 0) { this.hips.lerp(o.hips, t); for (let i = 0; i < this.face.length; i++) this.face[i] += (o.face[i] - this.face[i]) * t; }
    for (let i = from; i < to; i++) this.rot[i].slerp(o.rot[i], t);
    for (const s of [0, 1]) { this.fist[s] += (o.fist[s] - this.fist[s]) * t; this.point[s] += (o.point[s] - this.point[s]) * t; }
    return this;
  }

  /** Swaps left and right. Call solve() or finish() after. */
  mirror(): this {
    for (let i = 0; i < BONES; i++) {
      const k = OTHER[i];
      if (k > i) { q.copy(this.rot[i]); this.rot[i].copy(this.rot[k]); this.rot[k].copy(q); }
    }
    for (const r of this.rot) r.set(r.x, -r.y, -r.z, r.w);
    this.hips.x *= -1; this.eyeX *= -1; this.fist.reverse(); this.point.reverse();
    return this;
  }

  copy(o: Pose): this {
    for (let i = 0; i < BONES; i++) this.rot[i].copy(o.rot[i]);
    this.hips.copy(o.hips); this.face.set(o.face); this.flesh.set(o.flesh); this.eyeX = o.eyeX; this.eyeY = o.eyeY;
    for (const s of [0, 1]) { this.fist[s] = o.fist[s]; this.point[s] = o.point[s]; }
    return this;
  }

  /** Turns a bone and everything above it on the body (for the spine: chest, neck, head, arms). */
  turn(bones: readonly number[], by: Quaternion): void { for (const b of bones) this.rot[b].premultiply(by); }

  /** Works out joint positions. Call after changing rotations and before reaching. */
  solve(sk: Skeleton): this {
    const { pos, rot } = this;
    pos[0].copy(this.hips);
    for (let i = 1; i < BONES; i++) {
      const p = PARENT[i];
      pos[i].subVectors(sk.rest[i], sk.rest[p]).applyQuaternion(rot[p]).add(pos[p]);
    }
    return this;
  }

  /**
   * Bends an arm or leg so its end lands on `target`. `hint` is the way the elbow or knee points.
   * `amount` blends from the current pose. Positions of the limb are updated.
   */
  reach(sk: Skeleton, limb: Limb, target: Vector3, hint: Vector3, amount = 1): void {
    if (amount <= 0) return;
    const L = sk.limbs[limb], A = this.pos[L.a];
    v.subVectors(target, A);
    const max = (L.l1 + L.l2) * 0.998, d = Math.max(Math.abs(L.l1 - L.l2) + 0.02, Math.min(max, v.length()));
    v.normalize();
    const along = (d * d + L.l1 * L.l1 - L.l2 * L.l2) / (2 * d), up = Math.sqrt(Math.max(0, L.l1 * L.l1 - along * along));
    pole.copy(hint).addScaledVector(v, -hint.dot(v));
    if (pole.lengthSq() < 1e-6) pole.set(0, 0, 1).addScaledVector(v, -v.z);
    pole.normalize();
    // Upper bone goes out toward the hint, lower bone comes back to the target.
    const upper = v2.copy(v).multiplyScalar(along).addScaledVector(pole, up);
    ax.crossVectors(pole, v).normalize();
    frame(upper, ax, q).multiply(L.ra);
    const lower = pole.copy(v).multiplyScalar(d).sub(upper);
    if (amount < 1) this.rot[L.a].slerp(q, amount); else this.rot[L.a].copy(q);
    frame(lower, ax, q2).multiply(L.rb);
    if (amount < 1) this.rot[L.b].slerp(q2, amount); else this.rot[L.b].copy(q2);
    this.pos[L.b].subVectors(sk.rest[L.b], sk.rest[L.a]).applyQuaternion(this.rot[L.a]).add(A);
    this.pos[L.c].subVectors(sk.rest[L.c], sk.rest[L.b]).applyQuaternion(this.rot[L.b]).add(this.pos[L.b]);
  }

  /** Points a hand's fingers along `dir` with the thumb toward `thumb`. */
  aim(sk: Skeleton, s: 'L' | 'R', dir: Vector3, thumb: Vector3, amount = 1): void {
    frame(dir, thumb, q).multiply(sk.palm[s]);
    const r = this.rot[bone[`hand${s}`]];
    if (amount < 1) r.slerp(q, amount); else r.copy(q);
  }

  /** Fills in the bones that only follow: forearm twist, fingers and eyes. */
  finish(sk: Skeleton): this {
    const R = this.rot;
    for (let si = 0; si < 2; si++) {
      const H = HANDS[si], fore = R[H.fore], hand = R[H.hand];
      R[H.armTwist].copy(R[H.arm]);
      // Half of the hand's roll about the forearm.
      q.copy(fore).invert().multiply(hand);
      v.subVectors(sk.rest[H.hand], sk.rest[H.fore]).normalize();
      const roll = v.x * q.x + v.y * q.y + v.z * q.z;
      q2.set(v.x * roll, v.y * roll, v.z * roll, q.w);
      if (q2.lengthSq() < 1e-9) q2.identity(); else q2.normalize();
      R[H.foreTwist].copy(fore).multiply(q.identity().slerp(q2, 0.55));
      for (let f = 0; f < H.fingers.length; f++) {
        const c = this.fist[si] * (f === 1 ? 1 - this.point[si] : 1), bends = f ? CURL : THUMB;
        for (let k = 0; k < 3; k++) {
          const b = H.fingers[f] + k;
          R[b].copy(k ? R[b - 1] : hand).multiply(q.setFromAxisAngle(sk.curl[b], bends[k] * c));
        }
      }
    }
    q.setFromAxisAngle(v.set(0, 1, 0), this.eyeX).multiply(q2.setFromAxisAngle(v.set(1, 0, 0), -this.eyeY));
    R[bone.eyeL].copy(R[bone.head]).multiply(q); R[bone.eyeR].copy(R[bone.eyeL]);
    return this.solve(sk);
  }
}

/** Every bone from the waist up. */
export const UPPER = RIG.map((_, i) => i).filter((i) => i >= bone.spine && !/^(thigh|shin|foot|toe)/.test(RIG[i][0]));
export const ARM = { L: ['armL', 'foreL', 'handL'].map((b) => bone[b]), R: ['armR', 'foreR', 'handR'].map((b) => bone[b]) };
export const HEAD = [bone.head, bone.eyeL, bone.eyeR];
