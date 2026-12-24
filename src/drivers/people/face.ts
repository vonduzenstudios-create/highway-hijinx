import { Quaternion, Vector3 } from 'three';
import { FACE, type FaceShape } from './rig';

export type Look = 'calm' | 'alert' | 'fear' | 'brace' | 'pain' | 'dazed' | 'out' | 'angry' | 'worried' | 'struck';
type Shapes = Partial<Record<FaceShape, number>>;

const LOOKS: Record<Look, Shapes> = {
  calm: {},
  alert: { wide: 0.55, browUp: 0.6, open: 0.18 },
  fear: { wide: 1, browUp: 1, open: 0.5, stretch: 0.3 },
  brace: { blink: 0.9, squint: 0.8, browDown: 0.8, snarl: 0.45, stretch: 0.6, open: 0.15 },
  pain: { squint: 0.9, blink: 0.35, browDown: 0.9, browUp: 0.3, snarl: 0.55, stretch: 0.5, open: 0.2 },
  dazed: { blink: 0.32, browUp: 0.35, open: 0.28 },
  out: { blink: 1, open: 0.32 },
  angry: { browDown: 1, snarl: 0.55, squint: 0.35, stretch: 0.35, open: 0.12 },
  struck: { blink: 1, squint: 1, browDown: 0.5, open: 0.42, round: 0.55, stretch: 0.5, snarl: 0.35 },
  worried: { browUp: 0.8, squint: 0.15, press: 0.25 },
};

/** Keeps a face alive: eases between looks, blinks, and moves the mouth while shouting. */
export class Face {
  look: Look = 'calm';
  /** 0 silent .. 1 yelling. */
  voice = 0;
  private now = new Float32Array(FACE.length);
  private blinkAt: number;
  private talk = 0;

  constructor(private seed: number) { this.blinkAt = 1 + (seed % 4); }

  update(dt: number, out: Float32Array): void {
    const want = LOOKS[this.look], k = Math.min(1, dt * (this.look === 'struck' ? 90 : this.look === 'brace' || this.look === 'fear' ? 16 : 6));
    this.blinkAt -= dt; this.talk += dt;
    if (this.blinkAt < -0.16) this.blinkAt = (this.look === 'alert' || this.look === 'fear' ? 3 : 1.4) + ((this.seed = (this.seed * 16807 + 11) % 2147483647) % 1000) / 300;
    for (let i = 0; i < FACE.length; i++) this.now[i] += ((want[FACE[i]] ?? 0) - this.now[i]) * k;
    out.set(this.now);
    if (this.voice > 0) {
      // Syllables: the jaw opens and shuts a few times a second, never quite evenly.
      const s = Math.max(0, Math.sin(this.talk * 17 + Math.sin(this.talk * 5.3 + this.seed) * 2)) * (0.65 + 0.35 * Math.sin(this.talk * 3.1));
      out[4] = Math.max(out[4], this.voice * (0.25 + 0.5 * s)); out[5] = Math.max(out[5], this.voice * 0.22 * s); out[8] = this.voice * 0.45 * Math.max(0, Math.sin(this.talk * 6.1));
    }
    if (this.blinkAt < 0) out[0] = Math.max(out[0], 1 - Math.abs(this.blinkAt + 0.08) / 0.08);
    out[1] *= 1 - out[0];
  }
}

const Q = new Quaternion(), A = new Vector3();
/**
 * Cheeks, lips and hair hang on the skull by springs, so they lag when the head is thrown about,
 * and a blow sends waves through the skin that die out in a tenth of a second.
 */
export class Flesh {
  private lag = new Vector3(); private lagV = new Vector3();
  private squash = 0; private wave = 0; private phase = 0; private flush = 0;

  /** `jolt` is the skull's acceleration in the person's frame, `press` how hard something lies on the face, 0..1. */
  step(dt: number, jolt: Vector3, head: Quaternion, press: number, out: Float32Array): void {
    if (dt > 0) {
      A.copy(jolt).clampLength(0, 900).applyQuaternion(Q.copy(head).invert());
      const n = Math.max(1, Math.ceil(dt / 0.003)), h = dt / n;
      for (let i = 0; i < n; i++) { this.lagV.addScaledVector(A, -h).addScaledVector(this.lag, -8400 * h).multiplyScalar(Math.max(0, 1 - 38 * h)); this.lag.addScaledVector(this.lagV, h); }
      this.lag.clampLength(0, 0.024);
      this.wave = Math.max(this.wave * Math.exp(-dt / 0.075), Math.min(1, press * 1.1), Math.min(0.55, A.length() / 1100));
      this.phase += dt * 420;
      this.squash += (press - this.squash) * Math.min(1, dt * (press > this.squash ? 160 : 55));
      this.flush = Math.max(this.flush - dt * 0.004, Math.min(1, press * 1.4));
    }
    out[0] = this.squash; out[1] = this.wave < 0.01 ? 0 : this.wave; out[2] = this.phase; out[3] = this.flush;
    out[4] = this.lag.x; out[5] = this.lag.y; out[6] = this.lag.z;
  }
}
