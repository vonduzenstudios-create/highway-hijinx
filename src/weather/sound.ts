import { mulberry } from '../core/context';
import type { Weather } from '../core/weather';
import { RATE } from '../fx/synth';
import * as N from './noise';

const MAKE = { rain: N.rain, roof: N.roof, wind: N.wind, hail: N.hail, clatter: N.clatter, crickets: N.crickets } as const;
type Name = keyof typeof MAKE;

/** How loud each loop is for somebody on the road, or in a car on it, and under the bridge. `house` is behind the walls of his room. */
export function loudness(w: Weather, cabin: boolean, under: boolean, house = false): Record<Name, number> {
  if (house) { const l = loudness(w, false, false); for (const k in l) l[k as Name] *= 0.3; return l; }
  const open = under ? 0.45 : 1, bare = under ? 0 : 1, gale = Math.min(1, Math.hypot(w.wind.x, w.wind.z) / 16);
  return {
    rain: w.rain * 0.2 * (cabin ? 0.35 : 1) * open, roof: cabin ? w.rain * 0.26 * bare : 0,
    hail: w.hail * 0.24 * (cabin ? 0.3 : 1) * open, clatter: cabin ? w.hail * 0.34 * bare : 0,
    wind: (gale > 0.3 ? gale : 0) * (cabin ? 0.16 : 0.34), crickets: w.night && w.kind === 'clear' && !cabin ? 0.028 : 0,
  };
}

/** Plays them all around the listener: every loop twice, half its length apart, one for each ear. Each is made when it is first needed. */
export class WeatherSound {
  private on = new Map<Name, { gain: GainNode; s: AudioBufferSourceNode[] }>();

  constructor(private ac: AudioContext, private out: AudioNode) {}

  private loop(name: Name): { gain: GainNode; s: AudioBufferSourceNode[] } {
    let l = this.on.get(name);
    if (l) return l;
    const { ac } = this, x = MAKE[name](mulberry(name.length * 31 + 7)), buffer = ac.createBuffer(1, x.length, RATE), gain = ac.createGain();
    buffer.getChannelData(0).set(x); gain.gain.value = 0; gain.connect(this.out);
    const s = [-0.75, 0.75].map((side, i) => {
      const q = ac.createBufferSource(), p = ac.createStereoPanner();
      q.buffer = buffer; q.loop = true; p.pan.value = side; q.connect(p).connect(gain); q.start(0, (i * buffer.duration) / 2);
      return q;
    });
    this.on.set(name, (l = { gain, s }));
    return l;
  }

  /** `pace` below 1 is slow motion, which lowers everything. */
  render(w: Weather, cabin: boolean, under: boolean, house: boolean, pace: number): void {
    const t = this.ac.currentTime;
    let made = false;
    for (const [name, g] of Object.entries(loudness(w, cabin, under, house)) as [Name, number][]) {
      if (!this.on.has(name) && (g <= 0 || made)) continue; // making one takes a moment: one a frame
      made ||= !this.on.has(name);
      const l = this.loop(name);
      l.gain.gain.setTargetAtTime(g * pace, t, 0.18);
      for (const s of l.s) s.playbackRate.setTargetAtTime(pace, t, 0.05);
    }
  }
}
