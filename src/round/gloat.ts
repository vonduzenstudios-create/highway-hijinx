import { Vector3 } from 'three';

/** The three laughs, in seconds from the moment he lets go of the rail. `beats` is how many "ha"s a second. */
export const LAUGHS = [{ at: 2.05, seconds: 0.9 }, { at: 3.2, seconds: 0.9 }, { at: 4.35, seconds: 1.4 }] as const;
export const BEATS = 5;
/** When he has had his fun and runs for it. */
export const GLOAT = 5.85;

/** A hand's place, x left, y up, z forward: measured from its shoulder, or from the hips when `hips` is set. */
interface Hand { at: readonly [number, number, number]; pole: readonly [number, number, number]; hips?: boolean }
interface Key {
  t: number;
  /** Forward lean of pelvis, spine, chest and head; turn to the left of chest and head; tilt of chest and head to his right. */
  body: readonly [number, number, number, number, number, number, number, number];
  /** Hips down, back and to the left, in metres. */
  hips: readonly [number, number, number];
  left: Hand; right: Hand;
}

const belly = (s: number): Hand => ({ at: [s * 0.07, 0.17, 0.2], pole: [s, -0.35, -0.5], hips: true });
const knee = (s: number): Hand => ({ at: [s * 0.13, -0.2, 0.2], pole: [s, 0.2, -0.35], hips: true });
const loose = (s: number): Hand => ({ at: [s * 0.14, -0.48, 0.1], pole: [s * 0.4, 0, -1] });
// One arm straight up to his left, the other folded across the face pointing the same way.
const straight: Hand = { at: [0.44, 0.32, 0.05], pole: [0, -0.4, -1] };
const folded: Hand = { at: [0.12, 0.2, 0.27], pole: [-1, 0.25, 0.55] };

const DAB = { body: [0.06, 0.12, 0.16, 0.62, -0.22, -0.5, 0.2, 0.3], hips: [0.07, 0.02, -0.05], left: straight, right: folded } as const;
const KEYS: readonly Key[] = [
  { t: 0, body: [0, 0.02, 0.02, 0, 0, 0, 0, 0], hips: [0, 0, 0], left: loose(1), right: loose(-1) },
  // Winds up the other way, then snaps into it.
  { t: 0.42, body: [0.08, 0.14, 0.14, -0.02, 0.32, 0.12, -0.1, -0.06], hips: [0.06, 0.02, 0.03], left: { at: [0.02, -0.25, 0.28], pole: [1, -0.4, -0.3] }, right: { at: [-0.14, -0.3, 0.2], pole: [-1, -0.3, -0.5] } },
  { t: 0.62, ...DAB, body: [0.07, 0.15, 0.2, 0.74, -0.3, -0.56, 0.27, 0.38], hips: [0.095, 0.03, -0.07] },
  { t: 0.76, ...DAB },
  { t: 1.62, ...DAB, hips: [0.06, 0.02, -0.05] },
  // Holding his belly.
  { t: 2.0, body: [-0.03, -0.06, -0.12, -0.3, 0, 0.1, 0, -0.05], hips: [0.02, -0.03, 0], left: belly(1), right: belly(-1) },
  { t: 2.85, body: [-0.04, -0.09, -0.17, -0.38, 0, 0.14, 0, -0.08], hips: [0.03, -0.04, 0], left: belly(1), right: belly(-1) },
  // Pointing at the mess.
  { t: 3.2, body: [0.06, 0.12, 0.14, 0.12, 0.16, -0.05, -0.05, 0.1], hips: [0.03, 0.03, 0.02], left: belly(1), right: { at: [-0.3, -0.06, 0.4], pole: [-0.6, -1, 0] } },
  { t: 4.0, body: [0.09, 0.17, 0.2, 0.05, 0.12, 0.05, -0.05, 0.08], hips: [0.04, 0.04, 0.02], left: belly(1), right: { at: [-0.34, -0.02, 0.38], pole: [-0.6, -1, 0] } },
  // Bent double, then head thrown back.
  { t: 4.42, body: [0.42, 0.68, 0.82, 0.95, 0, 0, 0, 0], hips: [0.13, 0.17, 0], left: knee(1), right: knee(-1) },
  { t: 4.98, body: [0.4, 0.62, 0.76, 0.82, 0.03, 0.05, 0, 0.04], hips: [0.12, 0.16, 0], left: knee(1), right: knee(-1) },
  { t: 5.35, body: [-0.03, -0.1, -0.2, -0.5, 0, -0.1, 0, 0.06], hips: [0.03, -0.03, 0], left: belly(1), right: { at: [-0.2, -0.42, 0.16], pole: [-0.6, 0, -1] } },
  { t: 5.8, body: [0, 0, 0, -0.1, 0, 0, 0, 0], hips: [0, 0, 0], left: loose(1), right: loose(-1) },
];

const ease = (t: number) => { const u = Math.max(0, Math.min(1, t)); return u * u * (3 - 2 * u); };

/** The dab and the three laughs after it, as a pose for any moment. */
export class Gloat {
  readonly body = new Array<number>(8).fill(0);
  readonly hips = new Array<number>(3).fill(0);
  /** How far the shoulders are thrown up by the laugh, 0..1. */
  shake = 0;
  private a = KEYS[0]; private b = KEYS[0]; private k = 0;

  at(t: number): this {
    let i = 0;
    while (i < KEYS.length - 2 && t >= KEYS[i + 1].t) i++;
    this.a = KEYS[i]; this.b = KEYS[i + 1]; this.k = ease((t - this.a.t) / (this.b.t - this.a.t));
    for (let n = 0; n < 8; n++) this.body[n] = this.a.body[n] + (this.b.body[n] - this.a.body[n]) * this.k;
    for (let n = 0; n < 3; n++) this.hips[n] = this.a.hips[n] + (this.b.hips[n] - this.a.hips[n]) * this.k;
    this.shake = 0;
    for (const l of LAUGHS) {
      const u = t - l.at;
      if (u <= 0 || u >= l.seconds) continue;
      // Each "ha" throws the body up and forward, and the air runs out toward the end.
      const beat = Math.pow(0.5 + 0.5 * Math.cos((u * BEATS - 0.45) * Math.PI * 2), 1.5);
      this.shake = beat * ease(u / 0.06) * ease((l.seconds - u) / 0.3);
    }
    this.body[1] += 0.05 * this.shake; this.body[2] += 0.11 * this.shake; this.body[3] -= 0.1 * this.shake;
    this.hips[0] += 0.022 * this.shake;
    return this;
  }

  /** Where the hand on side `s` belongs, given its shoulder and the hips. `yaw` is where he faces. */
  hand(s: number, shoulder: Vector3, hips: Vector3, yaw: number, out: Vector3, pole: Vector3): void {
    const side = s > 0 ? 'left' : 'right', sn = Math.sin(yaw), cs = Math.cos(yaw);
    const place = (h: Hand, o: Vector3) => {
      const [x, y, z] = h.at, from = h.hips ? hips : shoulder;
      return o.set(from.x + cs * x + sn * z, from.y + y, from.z - sn * x + cs * z);
    };
    place(this.a[side], out).lerp(place(this.b[side], H), this.k);
    const p = this.a[side].pole, q = this.b[side].pole, m = (n: 0 | 1 | 2) => p[n] + (q[n] - p[n]) * this.k;
    pole.set(cs * m(0) + sn * m(2), m(1), -sn * m(0) + cs * m(2));
  }
}
const H = new Vector3();
