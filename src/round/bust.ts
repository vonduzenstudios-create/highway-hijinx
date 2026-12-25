import { Euler, Quaternion, Vector3 } from 'three';
import VOICES from '../fx/voices/voices.json';
import type { Cop } from './cop';
import type { Runner, Trunk } from './runner';
import { ease, Stance } from './stance';

/** The scene, in seconds from the moment he is hit. Both hit the ground at LAND, to match the sound of it. */
export const LAND = 0.35;
/** Sitting on him, he looks the player in the eye and says "Crime doesn't pay." */
export const LINE = { at: 4.3, seconds: VOICES['m1-line1'].peak } as const;
/** From looking into the lens until he gets down to business. */
const STARE = 3.6, BUSINESS = LINE.at + LINE.seconds + 0.35;
/** All that follows was timed from 3.7 s on, before he had anything to say. */
const LATE = BUSINESS - 3.7;
/** The long one, the encore, and what comes after them. `seconds` is how long each lasts. */
export const FARTS = [{ at: 4.0 + LATE, seconds: 1.8 }, { at: 6.45 + LATE, seconds: 0.5 }] as const;
export const CHUCKLE = { at: 7.25 + LATE, seconds: 1.2 } as const;
export const BUST = 8.9 + LATE;
/** How long he can be seen running up, and how fast. */
export const CHARGE = 1.9;
const SPRINT = 7.4;
/** Metres from where he is hit to where his hips come to rest, and from his hips to the middle of his head. */
const THROWN = 1.7, SLID = 2.25, CROWN = 0.72;

type Keys = readonly (readonly number[])[];
/** Reads rows of [time, values...], easing from one to the next. */
function key(t: number, ks: Keys, n = 1): number {
  if (t <= ks[0][0]) return ks[0][n];
  for (let i = 1; i < ks.length; i++) if (t < ks[i][0]) return ks[i - 1][n] + (ks[i][n] - ks[i - 1][n]) * ease((t - ks[i - 1][0]) / (ks[i][0] - ks[i - 1][0]));
  return ks[ks.length - 1][n];
}

/** The policeman's hips: metres ahead of the hips of the man under him, height; then lean of pelvis, spine, chest and head. */
const HIPS: Keys = [
  [-0.25, -1.0, 0.86, 0.35, 0.5, 0.6, 0.1], [0, -0.62, 0.8, 0.95, 1.1, 1.2, 0.75], [0.35, -0.74, 0.33, 1.42, 1.42, 1.35, 0.85], [1.0, -0.74, 0.32, 1.4, 1.35, 1.2, 0.6],
  [1.55, -0.5, 0.6, 1.0, 0.95, 0.8, 0.3], [2.15, 0.12, 0.88, 0.5, 0.55, 0.5, 0.45], [2.75, 0.66, 0.93, 0.12, 0.16, 0.18, 0.55], [3.05, 0.68, 0.93, 0.08, 0.05, 0.0, 0.0],
  [3.55, 0.68, 0.43, 0.3, 0.45, 0.5, 0.15], [4.05, 0.68, 0.43, 0.24, 0.3, 0.3, 0.0], [BUSINESS - 0.1, 0.68, 0.43, 0.24, 0.32, 0.33, 0.0],
  ...[[3.95, 0.68, 0.42, 0.4, 0.6, 0.68, 0.3], [4.25, 0.68, 0.43, 0.25, 0.28, 0.26, -0.2], [5.7, 0.68, 0.42, 0.28, 0.36, 0.34, -0.1],
    [6.4, 0.68, 0.44, 0.3, 0.4, 0.42, 0.1], [7.2, 0.68, 0.43, 0.22, 0.24, 0.2, 0.0]].map(([t, ...k]) => [t + LATE, ...k]),
];
/** Where he plants each foot: [from, until down, ahead of the hips under him, out to the side]. */
const STEPS = [
  [[1.05, 1.4, -0.32, 0.34], [1.8, 2.15, 0.7, 0.36]], [[1.4, 1.8, 0.12, 0.34], [2.15, 2.55, 0.7, 0.36]],
] as const;

const E = new Euler(), Y = new Quaternion(), G = new Quaternion(), D = new Vector3(), P = new Vector3(), UP = new Vector3(0, 1, 0), OUT = new Vector3();
/** Turned to `yaw`, bent forward by `pitch`, twisted left by `twist` about the body's own length, tilted to his left by `roll`. */
const bent = (q: Quaternion, yaw: number, pitch: number, twist = 0, roll = 0) => q.setFromAxisAngle(UP, yaw).multiply(Y.setFromEuler(E.set(pitch, 0, -roll))).multiply(Y.setFromAxisAngle(UP, twist));

/** Which way to come from, and where: open ground for the run-up and for the two of them to land on. */
export function ambush(sample: (metres: number) => Vector3, from: number, to: number, trunks: readonly Trunk[], height: (x: number, z: number) => number, lens: Vector3): { along: number; yaw: number } {
  let best = { along: from, yaw: 0 }, top = -Infinity;
  for (let along = from; along <= to; along += 1) {
    const at = sample(along).clone(), next = sample(along + 1), heading = Math.atan2(next.x - at.x, next.z - at.z);
    for (const turn of [-1, -0.8, -0.6, -0.45, 0.45, 0.6, 0.8, 1]) {
      const yaw = heading + turn, x = Math.sin(yaw), z = Math.cos(yaw);
      let score = -0.15 * (along - from) - Math.abs(Math.abs(turn) - 0.6);
      for (let d = -13; d <= 4; d += 0.5) {
        const px = at.x + x * d, pz = at.z + z * d;
        for (const t of trunks) { const gap = Math.hypot(px - t.x, pz - t.z) - t.r; if (gap < 0.9) score -= (0.9 - gap) * (d > -2 ? 6 : 3); }
        const lx = px - lens.x, lz = pz - lens.z, l = Math.hypot(lx, lz);
        if (l < 0.8) score -= 2;
        // Out of nowhere: the camera should not see him coming.
        if (d < -3 && (lx * (at.x - lens.x) + lz * (at.z - lens.z)) / (l * Math.hypot(at.x - lens.x, at.z - lens.z) || 1) > 0.75) score -= 0.4;
      }
      score -= 3 * Math.abs(height(at.x + x * 3.2, at.z + z * 3.2) - height(at.x + x * 1.2, at.z + z * 1.2));
      if (score > top) { top = score; best = { along, yaw }; }
    }
  }
  return best;
}

/** A policeman comes out of nowhere, brings him down, sits on his head and breaks wind. */
export class Bust {
  /** Seconds from the hit, negative while the policeman is still running. */
  t = -CHARGE;
  readonly at = new Vector3();
  yaw = 0;
  private from = 0;
  private victim = new Stance();
  /** Where the policeman's feet were when he fell. */
  private planted = [new Vector3(), new Vector3()];

  constructor(private runner: Runner, private cop: Cop, private height: (x: number, z: number) => number) {}

  start(at: Vector3, yaw: number): void { this.at.copy(at); this.yaw = yaw; this.t = -CHARGE; }

  /** How far past the place he was hit his hips are. */
  private slide(t: number): number {
    if (t < LAND) return (THROWN * Math.max(0, t)) / LAND;
    const u = Math.min(1, (t - LAND) / 0.5);
    return THROWN + (SLID - THROWN) * (1 - (1 - u) * (1 - u));
  }

  /** A point beside the line he falls along: metres ahead of where he was hit, to its left, and above the ground there. */
  place(ahead: number, left: number, up: number, out: Vector3): Vector3 {
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    out.set(this.at.x + s * ahead + c * left, 0, this.at.z + c * ahead - s * left);
    out.y = this.height(out.x, out.z) + up;
    return out;
  }

  /** Middle of the head of the man on the ground, once he has stopped. */
  head(out: Vector3): Vector3 { return this.place(SLID + CROWN, 0, 0.15, out); }
  /** The policeman's mouth. */
  speaker(out: Vector3): Vector3 { return this.cop.mouth(out); }
  /** Where it all comes out. */
  vent(out: Vector3): Vector3 { return this.place(SLID + 0.42, 0, 0.36, out); }

  /** How hard one of them is going right now, 0..1. */
  private blast(): number { let k = 0; for (const f of FARTS) { const u = this.t - f.at; k = Math.max(k, ease(u / 0.05) * ease((f.seconds - u) / 0.15)); } return k; }

  update(dt: number): void {
    const was = this.t, t = (this.t += dt);
    if (was < 0 && t >= 0) this.from = this.runner.yaw;
    if (t >= 0) {
      this.fall(t);
      const r = this.runner;
      r.downed = true; r.hold = this.victim; r.held = Math.min(1, t / 0.1);
    }
    this.officer(t, dt);
  }

  /** The player's character: thrown forward, face down, and not getting up again. */
  private fall(t: number): void {
    const s = this.victim, z = this.slide(t), f = ease(t / LAND), lies = t >= LAND, gas = this.blast(), pinned = ease((t - 3.5) / 0.3);
    const y = lies ? 0.15 + 0.05 * Math.max(0, Math.sin(((t - LAND) / 0.16) * Math.PI)) * (t < LAND + 0.16 ? 1 : 0) : 0.95 + 0.6 * t - 0.5 * 16.5 * t * t;
    this.place(z, 0, Math.max(0.15, y), s.hips);
    const turn = Math.atan2(Math.sin(this.yaw - this.from), Math.cos(this.yaw - this.from)), yaw = this.from + turn * f, wriggle = pinned * Math.sin(t * 9) * (0.05 + 0.05 * gas);
    const whip = Math.sin(Math.PI * Math.min(1, t / LAND)), flat = Math.PI / 2;
    bent(s.pelvis, yaw, flat * f + 0.25 * whip, wriggle * 1.5); bent(s.spine, yaw, flat * f, wriggle);
    // Hit low from behind: hips go first, chest and head are left behind, then thrown down.
    bent(s.chest, yaw, (flat - 0.06) * f - 0.45 * whip, wriggle * 0.6);
    // On the ground he lifts his face to see who that was, until somebody sits on it.
    const peer = ease((t - 0.9) / 0.4) * (1 - ease((t - 3.3) / 0.25)), side = this.lens;
    bent(s.head, yaw, (flat - 0.12) * f - 0.7 * whip - 0.55 * peer, side * (0.95 * f - 0.25 * peer));
    const slap = (i: number) => pinned * Math.max(0, Math.sin(t * (gas > 0.3 ? 21 : 11) + i * Math.PI));
    for (const i of [0, 1]) {
      const l = i ? -1 : 1, down = ease(t / LAND);
      this.place(z + 0.75 + 0.2 * down, l * (0.3 + 0.14 * down), 0.085 + 0.75 * (1 - down) * (1 - down) + 0.24 * slap(i), s.ends[i]);
      this.dir(0, l, -0.15, s.poles[i]);
      // His legs trail, then lie, then kick.
      const kick = Math.max(ease((t - 3.5) / 0.3) * (0.35 + 0.65 * gas), 0.25 * ease((t - 0.9) / 0.5)) * Math.max(0, Math.sin(t * (gas > 0.3 ? 17 : 8) + i * Math.PI)), knee = 1.75 * kick + 0.12;
      this.place(z - 0.42 - 0.4 * Math.cos(knee) - 0.02, l * 0.17, 0.1 + 0.4 * Math.sin(knee) * (kick > 0 ? 1 : 0.2) + 0.22 * Math.sin(Math.PI * Math.min(1, t / LAND)), s.ends[2 + i]);
      this.dir(0.15, l * 0.25, -1, s.poles[2 + i]);
      bent(s.soles[i], yaw, f * (flat + 1.15 + knee * 0.75));
    }
  }

  /** 1 when the camera is on the left of where he falls, -1 on the right. */
  lens = 1;
  /** Where the camera is, for him to look into. */
  readonly eye = new Vector3();

  /** Open, round, pressed and wide: his mouth at this moment of the line. */
  private mouth(t: number, k: 1 | 2 | 3 | 4): number {
    const m = VOICES['m1-line1'].mouth, u = t - LINE.at + 0.03; // lips are a little ahead of the sound
    if (u <= 0 || u >= LINE.seconds) return 0;
    let i = 1; while (i < m.length - 1 && u > m[i][0]) i++;
    return m[i - 1][k] + (m[i][k] - m[i - 1][k]) * ease((u - m[i - 1][0]) / (m[i][0] - m[i - 1][0]));
  }

  /** Turns his face to the camera by `k`, chest first; what the neck cannot do, the eyes do. */
  private stare(k: number): void {
    const { cop } = this, s = cop.stance;
    cop.gaze[0] = cop.gaze[1] = 0;
    if (k <= 0) return;
    this.dir(0, 0, 0.62, D).applyQuaternion(s.chest).add(s.hips); D.y = s.hips.y + 0.72;
    D.subVectors(this.eye, D);
    const flat = Math.hypot(D.x, D.z), to = Math.atan2(D.x, D.z) - this.yaw, turn = Math.atan2(Math.sin(to), Math.cos(to)), up = Math.atan2(D.y, flat);
    s.chest.premultiply(Y.setFromAxisAngle(UP, turn * 0.3 * k));
    s.spine.premultiply(Y.setFromAxisAngle(UP, turn * 0.12 * k));
    // Chin up, or the peak of his cap hides his eyes.
    s.head.slerp(G.setFromEuler(E.set(-0.2 - up * 0.8, this.yaw + Math.max(-1.35, Math.min(1.35, turn)), 0, 'YXZ')), k);
    E.order = 'XYZ';
    D.applyQuaternion(G.copy(s.head).invert());
    cop.gaze[0] = Math.max(-0.5, Math.min(0.5, Math.atan2(D.x, D.z))) * k;
    cop.gaze[1] = Math.max(-0.35, Math.min(0.35, Math.atan2(D.y, Math.hypot(D.x, D.z)))) * k;
  }

  private dir(ahead: number, left: number, up: number, out: Vector3): Vector3 {
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    return out.set(s * ahead + c * left, up, c * ahead - s * left);
  }

  private officer(t: number, dt: number): void {
    const { cop, yaw } = this, s = cop.stance, z = t < 0 ? t * SPRINT : this.slide(t), gas = this.blast(), sits = ease((t - 3.2) / 0.35), H = HIPS;
    const cheer = t > CHUCKLE.at && t < CHUCKLE.at + CHUCKLE.seconds ? 0.5 + 0.5 * Math.cos((t - CHUCKLE.at) * 5 * Math.PI * 2) : 0;
    const quake = gas * Math.sin(t * 95) * 0.006, late = t - LATE, encore = ease((late - 6.1) / 0.25) * (1 - ease((late - 7.0) / 0.25));
    const ahead = z + key(t, H, 1), hips = key(t, H, 2) + quake + 0.02 * gas + 0.03 * encore - 0.012 * cheer;
    // His head goes beside the backpack, not through it.
    this.place(ahead, 0.2 * ease((t + 0.15) / 0.2) * (1 - ease((t - 1) / 0.6)), hips, s.hips);
    const lens = this.lens, look = ease((late - 4.5) / 0.35) * (1 - ease((late - 5.9) / 0.3)) + ease((late - 6.75) / 0.3), back = ease((t - 2.4) / 0.3) * (1 - ease((t - 3.0) / 0.3));
    bent(s.pelvis, yaw, key(t, H, 3), quake * 4, -0.3 * encore * lens); bent(s.spine, yaw, key(t, H, 4) - 0.05 * cheer, 0, -0.1 * encore * lens);
    bent(s.chest, yaw, key(t, H, 5) - 0.1 * cheer, 0.18 * look * lens, 0.1 * encore * lens);
    bent(s.head, yaw, key(t, H, 6) + 0.1 * back - 0.12 * cheer - 0.3 * look, (1.05 * look - 0.7 * back) * lens, 0.12 * look * lens);
    const eye = ease((t - STARE) / 0.4) * (1 - ease((t - BUSINESS) / 0.25)), nod = eye * 0.05 * Math.sin(Math.PI * 2 * Math.max(0, Math.min(1, (t - LINE.at) / LINE.seconds)));
    this.stare(eye);
    if (nod) s.head.multiply(Y.setFromEuler(E.set(nod, 0, 0)));

    for (const i of [0, 1]) {
      const l = i ? -1 : 1, foot = s.ends[2 + i], sole = s.soles[i], [a, b] = STEPS[i], rest = SLID;
      // In the air and on his belly his legs trail behind him; from there he steps up over the man under him.
      const trail = this.planted[i];
      if (t < 1) this.place(ahead - 0.84 * Math.min(1, 0.4 + 0.6 * ease((t + 0.25) / 0.4)), l * 0.2, 0.1 + 0.28 * Math.sin(Math.PI * ease(t / LAND)), trail);
      foot.copy(trail);
      let tip = 1.0;
      for (const [t0, t1, along, out] of [a, b]) {
        if (t <= t0) break;
        const u = ease((t - t0) / (t1 - t0));
        foot.lerp(this.place(rest + along, l * out, 0.085, OUT), u); foot.y += 0.2 * Math.sin(Math.PI * u);
        tip *= 1 - u; tip += 0.5 * Math.sin(Math.PI * u);
      }
      bent(sole, yaw + l * 0.35 * ease((t - 1.8) / 0.6), t < 1 ? 1.15 + 0.5 * ease(t / LAND) : tip * 1.5);
      this.dir(1, l * (0.35 + 0.35 * sits), 0.25, s.poles[2 + i]);

      // Hands: round his waist, then pushing up off his back, swinging free, and resting on his own knees.
      const hand = s.ends[i], grab = this.place(z + 0.1, l * 0.2, t < LAND ? Math.max(0.2, 0.95 - 6.5 * t * t) : 0.2, hand);
      const push = ease((t - 0.95) / 0.3), free = ease((t - 1.75) / 0.35), knees = ease((t - 3.15) / 0.35);
      grab.lerp(this.place(rest + 0.2, l * 0.2, 0.36, OUT), push);
      grab.lerp(this.place(ahead + 0.12 + 0.12 * l * Math.sin(t * 6), l * 0.42, Math.max(0.5, hips - 0.12), OUT), free);
      grab.lerp(this.place(rest + 0.7 + 0.3, l * 0.4, 0.55, OUT), knees);
      this.dir(-0.6, l, -0.1 + 0.4 * sits, s.poles[i]);
      this.dir(t < 0.9 ? 0.3 : 0.5 * (1 - free) + 0.5 * knees, -l * (t < 0.9 ? 1 : 0.25), t < 0.9 ? 0 : -0.9, cop.fingers[i]).normalize();
      cop.fist[i] = t < 0.9 ? 0.7 : 0.3 + 0.15 * knees;
    }
    const strain = ease((late - 3.7) / 0.2) * (1 - ease((late - 4.15) / 0.2)), bliss = Math.max(gas, look);
    const talks = t > LINE.at - 0.1 && t < LINE.at + LINE.seconds + 0.1;
    this.cop.pose(this.place(ahead, 0, 0, P), yaw, SPRINT, 1 - ease((t + 0.24) / 0.24), dt,
      t < 1 ? { browDown: 1, snarl: 0.6, open: 0.45, squint: 0.3 }
        : { squint: 0.25 + 0.7 * strain + 0.45 * bliss, press: strain + this.mouth(t, 3), browDown: strain + 0.4 * eye, browUp: 0.9 * bliss, blink: 0.55 * gas,
          stretch: 0.75 * bliss * (1 - strain) + this.mouth(t, 4), open: 0.12 * bliss + 0.5 * cheer + 0.8 * this.mouth(t, 1), round: this.mouth(t, 2) }, talks ? 30 : 9);
  }
}
