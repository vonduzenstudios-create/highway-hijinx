import { Vector3 } from 'three';
import { mulberry, type GameContext } from '../core/context';
import type { GameEvents } from '../core/events';
import type { Vehicle } from '../vehicles/vehicle';
import { RATE } from './synth';
import INFO from './voices/voices.json';

type Cry = GameEvents['voice'];
type Kind = Cry['kind'];
/** One recorded cry. `peak` is when the scream breaks out, or how long a laugh or a line lasts, seconds. */
export interface Take { name: string; who: string; kind: Kind; pitch: number; peak: number }

export const TAKES: Take[] = Object.entries(INFO).map(([name, t]) => {
  const [who, k] = name.split('-');
  return { name, who, kind: k.replace(/\d+$/, '') as Kind, ...t };
});

/** The same person always gets the same voice; the same seed gets the same words. A panic picks words that fit the time left, a laugh one of the right length. */
export function choose(kind: Kind, pitch: number, seconds: number, seed: number): Take | undefined {
  let of = TAKES.filter((t) => t.kind === kind);
  if (!of.length) return undefined;
  const { who } = of.reduce((a, b) => (Math.abs(Math.log(b.pitch / pitch)) < Math.abs(Math.log(a.pitch / pitch)) ? b : a));
  of = of.filter((t) => t.who === who);
  if (kind === 'panic' || kind === 'laugh') of = of.sort((a, b) => Math.abs(a.peak - seconds) - Math.abs(b.peak - seconds)).slice(0, 2);
  return of[kind === 'laugh' ? Math.abs(seed) % of.length : Math.floor(mulberry(seed)() * of.length)]; // laughs take turns
}

const GRAIN = 2048, HOP = GRAIN / 2, REACH = Math.round(0.011 * RATE);
const HANN = Float32Array.from({ length: GRAIN }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / GRAIN));

/**
 * Plays a voice slower or faster without turning it into a monster: short overlapping grains, each
 * slid to where it best continues the last one. `pitch` changes the note alone.
 */
export class Stretch {
  /** Where in the recording the next grain belongs, samples. */
  head: number;
  private last = -1;
  private tail = new Float32Array(HOP);
  constructor(private x: Float32Array, from = 0) { this.head = from; }
  get done(): boolean { return this.head >= this.x.length; }

  /** Next HOP samples. `speed` is how fast the recording passes. */
  next(speed: number, pitch: number): Float32Array {
    const { x, tail } = this, out = new Float32Array(HOP), go = this.last + HOP * pitch;
    let at = this.head;
    if (this.last >= 0) {
      if (Math.abs(go - at) < 0.012 * RATE && speed > 0.9) at = go; // near full speed: just carry on
      else {
        let best = -Infinity;
        for (let d = -REACH; d <= REACH; d += 4) {
          const c = Math.round(this.head) + d;
          if (c < 0) continue;
          let dot = 0, e = 1e-6;
          for (let i = 0; i < HOP; i += 5) { const a = x[c + i] || 0; dot += a * (x[Math.round(go) + i] || 0); e += a * a; }
          const s = dot / Math.sqrt(e);
          if (s > best) { best = s; at = c; }
        }
      }
    }
    for (let i = 0; i < GRAIN; i++) {
      const p = at + i * pitch, k = Math.floor(p), f = p - k, v = ((x[k] || 0) * (1 - f) + (x[k + 1] || 0) * f) * HANN[i];
      if (i < HOP) out[i] = tail[i] + v; else tail[i - HOP] = v;
    }
    this.last = at;
    this.head += HOP * speed;
    return out;
  }
}

/** How much slower or faster to play so that a scream or laugh fills its time. Small differences are left alone. */
function fit(kind: Kind, long: number, seconds: number): number {
  const k = long / Math.max(0.1, seconds);
  if (kind === 'scream') return Math.max(0.6, Math.min(1, k));
  return kind === 'laugh' && Math.abs(k - 1) > 0.15 ? Math.max(0.7, Math.min(1.4, k)) : 1;
}

interface Mouth {
  s: Stretch; x: Float32Array; key: object; car?: Vehicle; seat: number; at: Vector3; mine: boolean; bent: number; stretch: number; loud: number;
  /** Game seconds since the recording's start; negative while waiting to begin. */
  clock: number;
  /** Audio time of the next grain. */
  t: number;
  air: BiquadFilterNode; gain: GainNode; pan: PannerNode;
}

const MOUTHS = 7, AHEAD = 0.11, LOUD: Record<Kind, number> = { gasp: 0.5, groan: 0.55, shout: 1, line: 1.5, laugh: 1.35, scream: 1.25, panic: 1.25 };
const P = new Vector3();

/** Everyone currently crying out. One voice per person, following their car, in game time. */
export class Voices {
  private clips = new Map<string, Float32Array>();
  private mouths: Mouth[] = [];
  private count = 1;

  add(name: string, x: Float32Array): void { this.clips.set(name, x); }

  cry(ctx: GameContext, ac: AudioContext, out: AudioNode, wet: AudioNode, e: Cry): void {
    const take = choose(e.kind, e.pitch, e.seconds, e.seed ?? this.count++ * 7919), x = take && this.clips.get(take.name), d = e.position.distanceTo(ctx.camera.position);
    if (e.vehicle) for (const m of this.mouths.filter((q) => q.car === e.vehicle && q.seat === (e.seat ?? 0))) this.hush(ac, m);
    if (!take || !x || d > 90) return;
    const loud = LOUD[e.kind] / Math.max(9, d);
    if (this.mouths.length >= MOUTHS) {
      const q = this.mouths.reduce((a, b) => (a.loud < b.loud ? a : b));
      if (q.loud > loud) return;
      this.hush(ac, q);
    }
    const air = ac.createBiquadFilter(), gain = ac.createGain(), pan = ac.createPanner();
    pan.panningModel = d < 45 ? 'HRTF' : 'equalpower'; pan.distanceModel = 'inverse'; pan.refDistance = 9; pan.rolloffFactor = 0.9;
    air.type = 'lowpass'; air.Q.value = 0.3; gain.gain.value = LOUD[e.kind];
    air.connect(gain).connect(pan); pan.connect(out); pan.connect(wet);
    // The scream has to land when the washing machine does, so join late or wait.
    const clock = e.kind === 'panic' ? take.peak - e.seconds : 0;
    const m: Mouth = {
      s: new Stretch(x, Math.max(0, clock) * RATE), x, key: e, car: e.vehicle, seat: e.seat ?? 0, at: e.position.clone(), mine: d < 1.2 && !e.seat, clock, t: 0, loud, air, gain, pan,
      bent: Math.max(0.84, Math.min(1.19, e.pitch / take.pitch)), stretch: fit(e.kind, x.length / RATE, e.seconds),
    };
    if (m.car) m.at.copy(m.car.toLocal(m.at, new Vector3()));
    this.mouths.push(m);
    this.place(ctx, ac, m);
  }

  private place(ctx: GameContext, ac: AudioContext, m: Mouth): void {
    const t = ac.currentTime, cam = ctx.camera;
    if (m.mine) cam.getWorldDirection(P).multiplyScalar(0.4).add(cam.position); else if (m.car) m.car.toWorld(m.at.x, m.at.y, m.at.z, P); else P.copy(m.at);
    const d = P.distanceTo(cam.position);
    m.air.frequency.setTargetAtTime(m.mine ? 16000 : Math.max(1200, 11000 * Math.exp(-d / 60)), t, 0.03);
    m.pan.positionX.setTargetAtTime(P.x, t, 0.02); m.pan.positionY.setTargetAtTime(P.y, t, 0.02); m.pan.positionZ.setTargetAtTime(P.z, t, 0.02);
  }

  private hush(ac: AudioContext, m: Mouth): void {
    this.mouths.splice(this.mouths.indexOf(m), 1);
    m.gain.gain.setTargetAtTime(0, ac.currentTime, 0.012);
    setTimeout(() => m.pan.disconnect(), 300);
  }

  cut(ac: AudioContext): void { for (const m of [...this.mouths]) this.hush(ac, m); }

  /** dt is game time. */
  render(ctx: GameContext, ac: AudioContext, dt: number): void {
    const now = ac.currentTime, pace = Math.max(0.02, Math.min(1.5, ctx.timeScale)), deep = Math.pow(Math.min(1, Math.max(0.1, pace)), 0.14);
    for (const m of [...this.mouths]) {
      m.clock += dt * m.stretch;
      this.place(ctx, ac, m);
      if (m.clock < 0) continue;
      if (m.t < now) m.t = now + 0.012;
      while (m.t < now + AHEAD && !m.s.done) {
        // Hold to game time, gently, so the voice neither drifts nor flutters with the frame rate.
        const want = m.clock + (m.t - now) * pace * m.stretch, off = want - m.s.head / RATE;
        if (Math.abs(off) > 0.3) m.s.head = Math.max(0, want * RATE);
        const speed = pace * m.stretch * (1 + (Math.abs(off) < 0.04 ? 0 : Math.max(-0.2, Math.min(0.2, off * 1.5))));
        const x = m.s.next(speed, m.bent * deep), b = ac.createBuffer(1, x.length, RATE), src = ac.createBufferSource();
        b.getChannelData(0).set(x);
        src.buffer = b; src.connect(m.air); src.start(m.t);
        m.t += x.length / RATE;
      }
      if (m.s.done && now > m.t + 0.1) this.hush(ac, m);
    }
  }
}
