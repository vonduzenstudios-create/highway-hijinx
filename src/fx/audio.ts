import type { Vector3 } from 'three';
import type { GameContext, System } from '../core/context';

/** Synthesised sound: traffic rumble, thumps, crunches, glass, tyres, horns. Starts on first click. */
export class GameAudio implements System {
  private ac: AudioContext | null = null;
  private out!: DynamicsCompressorNode;
  private noise!: AudioBuffer;
  private road!: GainNode; private roadTone!: BiquadFilterNode;
  private skid!: GainNode;
  private lastHit = 0;
  private horns = new Map<object, { g: GainNode; o: OscillatorNode[]; end: number }>();

  start(): void {
    if (this.ac) { void this.ac.resume(); return; }
    const ac = (this.ac = new AudioContext());
    this.out = ac.createDynamicsCompressor(); this.out.connect(ac.destination);
    this.noise = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const loop = (type: BiquadFilterType, f: number, q: number) => {
      const s = ac.createBufferSource(), b = ac.createBiquadFilter(), g = ac.createGain();
      s.buffer = this.noise; s.loop = true; b.type = type; b.frequency.value = f; b.Q.value = q; g.gain.value = 0;
      s.connect(b).connect(g).connect(this.out); s.start();
      return { g, b };
    };
    const r = loop('lowpass', 420, 0.4); this.road = r.g; this.roadTone = r.b;
    this.skid = loop('bandpass', 1150, 7).g;
  }

  init(ctx: GameContext): void {
    addEventListener('pointerdown', () => this.start()); addEventListener('keydown', () => this.start());
    const e = ctx.events;
    e.on('vehicleHit', ({ impulse, speed, point }) => {
      if (speed < 2 || impulse < 900 || !this.ac || this.ac.currentTime - this.lastHit < 0.045) return;
      this.lastHit = this.ac.currentTime;
      const k = Math.min(1, impulse / 16000);
      this.burst(ctx, point, 'lowpass', 180 + 500 * k, 0.9 * k + 0.1, 0.35 + k * 0.6);
      this.burst(ctx, point, 'bandpass', 1500 + Math.random() * 1800, 0.35 * k + 0.05, 0.16 + k * 0.3);
    });
    e.on('itemHitVehicle', ({ impulse, speed, point }) => { if (speed > 2) this.burst(ctx, point, 'bandpass', 380 + Math.random() * 200, Math.min(1, impulse / 220), 0.22); });
    e.on('itemHitWorld', ({ impulse, speed, point }) => { if (speed > 2) this.burst(ctx, point, 'lowpass', 500, Math.min(0.5, impulse / 300), 0.12); });
    e.on('glassBroke', ({ point }) => { for (let i = 0; i < 5; i++) this.burst(ctx, point, 'highpass', 4500 + i * 900, 0.22, 0.1 + i * 0.09, i * 0.035); });
    e.on('itemBroke', ({ point }) => this.burst(ctx, point, 'lowpass', 900, 0.5, 0.2));
    e.on('driverReacted', ({ vehicle, kind }) => { if (kind === 'horn') this.horn(vehicle, 0.4 + Math.random()); });
  }

  private vol(ctx: GameContext, p: Vector3): number { return Math.min(1, 14 / (6 + ctx.camera.position.distanceTo(p))); }

  private burst(ctx: GameContext, p: Vector3, type: BiquadFilterType, freq: number, gain: number, len: number, delay = 0): void {
    const ac = this.ac;
    if (!ac) return;
    const t = ac.currentTime + delay, s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(), k = Math.max(0.35, ctx.timeScale);
    s.buffer = this.noise; s.playbackRate.value = (0.8 + Math.random() * 0.4) * k; f.type = type; f.frequency.value = freq * k; f.Q.value = 0.8;
    const v = gain * this.vol(ctx, p);
    g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.0006, t + len / k);
    s.connect(f).connect(g).connect(this.out); s.start(t, Math.random()); s.stop(t + len / k + 0.02);
  }

  private horn(key: object, len: number): void {
    const ac = this.ac;
    if (!ac || this.horns.size > 4) return;
    const g = ac.createGain(), f = ac.createBiquadFilter(), base = 330 + Math.random() * 110;
    f.type = 'lowpass'; f.frequency.value = 1900; g.gain.value = 0;
    const o = [base, base * 1.26].map((h) => { const q = ac.createOscillator(); q.type = 'sawtooth'; q.frequency.value = h; q.connect(f); q.start(); return q; });
    f.connect(g).connect(this.out);
    this.horns.set(key, { g, o, end: ac.currentTime + len });
  }

  render(ctx: GameContext): void {
    const ac = this.ac;
    if (!ac) return;
    let road = 0, skid = 0;
    for (const v of ctx.vehicles) {
      const near = 1 / (1 + ctx.camera.position.distanceToSquared(v.position) / 220);
      road += near * v.speed * 0.012;
      for (const w of v.wheels) if (w.slip > 3) skid += near * Math.min(1, w.slip / 15) * 0.16;
      const h = this.horns.get(v);
      if (h) h.g.gain.setTargetAtTime(ac.currentTime < h.end ? near * 0.22 + 0.01 : 0, ac.currentTime, 0.02);
    }
    for (const [k, h] of this.horns) if (ac.currentTime > h.end + 0.2) { h.o.forEach((o) => o.stop()); h.g.disconnect(); this.horns.delete(k); }
    const t = ac.currentTime;
    this.road.gain.setTargetAtTime(Math.min(0.5, 0.03 + road) * ctx.timeScale, t, 0.12);
    this.roadTone.frequency.setTargetAtTime(150 + 350 * ctx.timeScale, t, 0.1);
    this.skid.gain.setTargetAtTime(Math.min(0.3, skid), t, 0.05);
  }
}
