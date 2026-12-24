import { FACE, type FaceShape } from './rig';

export type Look = 'calm' | 'alert' | 'fear' | 'brace' | 'pain' | 'dazed' | 'out' | 'angry' | 'worried';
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
    const want = LOOKS[this.look], k = Math.min(1, dt * (this.look === 'brace' || this.look === 'fear' ? 16 : 6));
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
