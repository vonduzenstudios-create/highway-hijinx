import { finish, hum, hush, RATE, ring, seamless } from '../fx/synth';

/** What weather sounds like, as loops. Built like the other sounds, without a browser. */
type Rnd = () => number;
const secs = (s: number) => new Float32Array(Math.ceil(s * RATE));
const between = (r: Rnd, a: number, b: number) => a + (b - a) * r();
/** Adds `y` to `x`. */
const mix = (x: Float32Array, y: Float32Array, k: number) => { for (let i = 0; i < x.length; i++) x[i] += y[i] * k; };
const loud = (x: Float32Array) => { let s = 0; for (const v of x) s += v * v; return Math.sqrt(s / x.length); };

/** Steady rain on road and leaves: a soft rush, and single drops close by. */
export function rain(r: Rnd): Float32Array {
  const x = secs(5.5), low = secs(5.5); hum(x, r, 800, 5200); hum(low, r, 220, 900); mix(x, low, 0.7);
  const k = loud(x);
  for (let i = 0; i < 1500; i++) hush(x, r, r() * 5.4, between(r, 900, 2600), between(r, 3500, 9500), 0.0004, between(r, 0.0012, 0.005), k * 22 * r() ** 3);
  return finish(seamless(x, 0.4), 1.2, true);
}

/** The same from under a sheet steel roof: a dull drumming. */
export function roof(r: Rnd): Float32Array {
  const x = secs(4.5); hum(x, r, 130, 620);
  const k = loud(x);
  for (let i = 0; i < 1300; i++) {
    const t = r() * 4.4, g = k * (0.6 + 6 * r() ** 4);
    ring(x, t, between(r, 170, 430), between(r, 0.006, 0.016), g); hush(x, r, t, 500, between(r, 1200, 3600), 0.0005, 0.003, g * 3);
  }
  return finish(seamless(x, 0.4), 1.4, true);
}

/** A tyre pressing water out of its way. */
export function swish(r: Rnd): Float32Array {
  const x = secs(3.25), low = secs(3.25); hum(x, r, 1300, 4200); hum(low, r, 400, 1400); mix(x, low, 0.6);
  for (let i = 0; i < x.length; i++) x[i] *= 1 + 0.14 * Math.sin((i / RATE) * 2 * Math.PI * 5.4) + 0.1 * Math.sin((i / RATE) * 2 * Math.PI * 11.7 + 1);
  return finish(seamless(x), 1, true);
}

/** Wind that howls round railings and posts: noise through two narrow filters whose pitch wanders with the gusts. */
export function wind(r: Rnd): Float32Array {
  const T = 13, x = secs(T), body = secs(T); hum(body, r, 60, 420);
  const swell = [0.31, 0.47, 0.83].map((f) => [f, r() * 6.3]);
  const gust = (t: number) => 0.5 + 0.5 * Math.tanh(1.1 * swell.reduce((s, [f, p]) => s + Math.sin(t * f * 2.1 + p), 0));
  for (const [f0, f1, q, g] of [[330, 720, 0.035, 1], [760, 1500, 0.03, 0.35]]) {
    let a = 0, b = 0;
    for (let i = 0; i < x.length; i++) {
      const u = gust(i / RATE), w = 2 * Math.sin((Math.PI * (f0 + (f1 - f0) * u)) / RATE), n = r() * 2 - 1;
      a += w * b; b += w * (n - a - q * 4 * b); x[i] += b * g * (0.12 + 0.88 * u * u) * 0.12;
    }
  }
  const k = loud(x) / loud(body);
  for (let i = 0; i < x.length; i++) x[i] += body[i] * k * 1.5 * (0.35 + 0.65 * gust(i / RATE + 0.3));
  return finish(seamless(x, 1.5), 1.1, true);
}

/** Hailstones on tarmac: thousands of small hard clicks. */
export function hail(r: Rnd): Float32Array {
  const x = secs(4.5); hum(x, r, 1500, 7000);
  const k = loud(x);
  for (let i = 0; i < 2600; i++) { const t = r() * 4.4, g = k * (1.5 + 26 * r() ** 4); hush(x, r, t, between(r, 1800, 3500), 11000, 0.0002, between(r, 0.0008, 0.0024), g * 2); ring(x, t, between(r, 2200, 5200), 0.0016, g * 0.4); }
  return finish(seamless(x, 0.4), 1.7, true);
}

/** Hailstones on a car roof: a clatter of short tinny knocks. */
export function clatter(r: Rnd): Float32Array {
  const x = secs(4.5);
  for (let i = 0; i < 780; i++) {
    const t = r() * 4.4, g = 0.15 + r() ** 3, f = between(r, 260, 520);
    ring(x, t, f, between(r, 0.012, 0.03), g); ring(x, t, f * between(r, 2.6, 3.4), 0.009, g * 0.5); ring(x, t, f * between(r, 5, 7.5), 0.005, g * 0.3);
    hush(x, r, t, 1500, 8000, 0.0002, 0.0018, g * 1.6);
  }
  return finish(seamless(x, 0.4), 1.9, true);
}

/** Crickets in the woods on a clear night: a few of them, each with its own pitch and beat. */
export function crickets(r: Rnd): Float32Array {
  const T = 6, x = secs(T);
  for (let c = 0; c < 7; c++) {
    const f = between(r, 3900, 4900), beats = Math.round(T * between(r, 1.6, 2.7)), g = between(r, 0.12, 1) ** 1.6, from = r();
    for (let b = 0; b < beats; b++) for (let s = 0; s < 3; s++) {
      const at = Math.round((((b + from) * T) / beats + s * 0.021) * RATE), n = Math.round(0.015 * RATE);
      for (let i = 0; i < n; i++) x[(at + i) % x.length] += Math.sin((2 * Math.PI * f * i) / RATE) * Math.sin((Math.PI * i) / n) ** 2 * g;
    }
  }
  return finish(x, 1, true);
}
