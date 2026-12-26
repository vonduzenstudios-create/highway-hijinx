/**
 * Builds the game's sounds as plain sample arrays: short recordings are scattered, pitched and
 * layered with modelled resonances, so no two crashes are the same take. No browser needed.
 */
export const RATE = 44100;

type Rnd = () => number;
/** Recordings by name, 44.1 kHz mono. See sounds/CREDITS.md. */
export type Bank = Record<string, Float32Array>;

const TAU = Math.PI * 2;
const secs = (s: number) => new Float32Array(Math.ceil(s * RATE));
const between = (r: Rnd, a: number, b: number) => a + (b - a) * r();
const pick = <T>(r: Rnd, a: T[]) => a[Math.floor(r() * a.length)];

/** Adds `src` into `out` at a time, volume and speed. */
export function lay(out: Float32Array, src: Float32Array | undefined, at: number, gain: number, speed = 1): void {
  if (!src) return;
  const o = Math.round(at * RATE), n = Math.min(out.length - o, Math.floor((src.length - 1) / speed));
  for (let i = 0; i < n; i++) {
    const p = i * speed, k = p | 0, f = p - k;
    out[o + i] += (src[k] + (src[k + 1] - src[k]) * f) * gain;
  }
}

/** One struck resonance: a sine that rings down. `decay` is the time to fall to a third. */
export function ring(out: Float32Array, at: number, freq: number, decay: number, gain: number, phase = 0): void {
  const o = Math.round(at * RATE), n = Math.min(out.length - o, Math.ceil(decay * 7 * RATE));
  if (n <= 0 || freq > RATE * 0.45) return;
  const w = (TAU * freq) / RATE, d = Math.exp(-1 / (decay * RATE)), c = 2 * d * Math.cos(w), d2 = d * d;
  let a = Math.sin(phase - w) / d * gain, b = Math.sin(phase - 2 * w) / d2 * gain;
  for (let i = 0; i < n; i++) { const s = c * a - d2 * b; out[o + i] += s; b = a; a = s; }
}

/** Filtered noise with a fast attack and exponential fade. */
export function hush(out: Float32Array, r: Rnd, at: number, lo: number, hi: number, attack: number, decay: number, gain: number): void {
  const o = Math.round(at * RATE), n = Math.min(out.length - o, Math.ceil((attack + decay * 7) * RATE));
  const kl = 1 - Math.exp((-TAU * hi) / RATE), kh = 1 - Math.exp((-TAU * lo) / RATE);
  let a = 0, a2 = 0, b = 0;
  for (let i = 0; i < n; i++) {
    a += (r() * 2 - 1 - a) * kl; a2 += (a - a2) * kl; b += (a2 - b) * kh;
    const t = i / RATE;
    out[o + i] += (a2 - b) * gain * (t < attack ? t / attack : Math.exp(-(t - attack) / decay));
  }
}

/** A blow you feel more than hear: a low note that sags as it fades. */
function thump(out: Float32Array, at: number, from: number, to: number, decay: number, gain: number): void {
  const o = Math.round(at * RATE), n = Math.min(out.length - o, Math.ceil(decay * 6 * RATE));
  let p = 0;
  for (let i = 0; i < n; i++) {
    const t = i / RATE;
    p += (TAU * (to + (from - to) * Math.exp(-t / (decay * 0.35)))) / RATE;
    out[o + i] += Math.sin(p) * gain * Math.min(1, t / 0.0015) * Math.exp(-t / decay);
  }
}

/** Rounds off peaks, sets the loudest point to 0.9, and fades the end so it never clicks. Loops skip the fade. */
export function finish(x: Float32Array, drive = 1, loop = false): Float32Array {
  let m = 0;
  for (let i = 0; i < x.length; i++) m = Math.max(m, Math.abs(x[i]));
  if (!m) return x;
  const k = drive / m, g = 0.9 / Math.tanh(drive), tail = Math.min(x.length, 0.02 * RATE);
  for (let i = 0; i < x.length; i++) x[i] = Math.tanh(x[i] * k) * g * (loop ? 1 : Math.min(1, (x.length - 1 - i) / tail));
  return x;
}

/** Blends the end into the start so the sound can repeat without a seam. */
export function seamless(x: Float32Array, blend = 0.25): Float32Array {
  const n = Math.min(Math.floor(blend * RATE), x.length >> 1), out = x.slice(0, x.length - n);
  for (let i = 0; i < n; i++) {
    const f = i / n;
    out[i] = x[i] * Math.sqrt(f) + x[x.length - n + i] * Math.sqrt(1 - f);
  }
  return out;
}

/** Sheet steel popping as it folds: a cluster of low, short, out-of-tune modes. */
function buckle(out: Float32Array, r: Rnd, at: number, size: number, gain: number): void {
  const base = between(r, 95, 210) / size;
  for (let i = 0; i < 7; i++) {
    const f = base * (1 + i * 0.83 + r() * 0.7) * (1 + 0.04 * i * i);
    ring(out, at, f, (0.055 * size) / (1 + i * 0.55), (gain * between(r, 0.5, 1)) / (1 + i * 0.5), r() * 6);
  }
}

const SHEET = ['sheet1', 'sheet2', 'sheet3', 'steel1', 'steel2', 'steel3', 'steel4'];
const GLASS = ['glass1', 'glass2', 'glass3'];
const STONE = ['stone1', 'stone2', 'stone3'];
const GRAVEL = ['gravel1', 'gravel2', 'gravel3'];
const SNAP = ['snap1', 'snap2', 'snap3'];
const WOOD = ['wood1', 'wood2', 'wood3'];

/** A car hitting something solid. weight 0 is a scuffed bumper, 1 is a write-off. */
export function crash(b: Bank, r: Rnd, weight: number): Float32Array {
  const w = weight, x = secs(0.55 + w * 1.25);
  thump(x, 0, 120, 44 - w * 8, 0.07 + 0.11 * w, 0.75 + w * 0.5);
  hush(x, r, 0, 60, 900, 0.002, 0.05 + 0.07 * w, 1.6);
  if (w > 0.5) lay(x, b.boom, 0, (w - 0.4) * 0.6, between(r, 1.15, 1.45));
  // The body gives way in a rush of small failures that thins out.
  const span = 0.16 + 0.5 * w, n = Math.round(9 + 42 * w);
  for (let i = 0; i < n; i++) {
    const u = r(), t = span * u * u, g = (1 - u * 0.75) * between(r, 0.2, 0.7);
    lay(x, b[pick(r, SHEET)], t, g, between(r, 0.42, 1.25));
    if (i % 2) buckle(x, r, t, between(r, 0.7, 1.5), g * 0.5);
    if (i % 4 === 0) lay(x, b[pick(r, SNAP)], t, g * 0.55, between(r, 0.6, 1.3));
  }
  // Bits landing.
  for (let i = 0; i < 6 * w + 1; i++) lay(x, b[pick(r, ['tin1', 'steel1', 'steel3', 'snap2'])], between(r, 0.3, 0.7 + w * 0.8), between(r, 0.04, 0.16), between(r, 0.9, 1.8));
  return finish(x, 2.4);
}

/** Something thrown landing on a roof or bonnet. */
export function panelHit(b: Bank, r: Rnd, heavy: number): Float32Array {
  const x = secs(0.45 + heavy * 0.35);
  thump(x, 0, 170, 70 - heavy * 22, 0.045 + heavy * 0.05, 0.7 + heavy * 0.5);
  buckle(x, r, 0, 1 + heavy * 0.6, 0.9); buckle(x, r, 0.012, 0.8, 0.5);
  lay(x, b[pick(r, SHEET)], 0, 0.9, between(r, 0.5, 0.85));
  lay(x, b[pick(r, ['steel1', 'steel2', 'steel3', 'steel4'])], 0.004, 0.55, between(r, 0.6, 1));
  for (let i = 0; i < 3 + heavy * 9; i++) lay(x, b[pick(r, SHEET)], 0.02 + r() * r() * 0.22, between(r, 0.1, 0.35), between(r, 0.6, 1.4));
  return finish(x, 1.9);
}

/** Safety glass letting go: one crack, then thousands of crumbs. */
export function carGlass(b: Bank, r: Rnd): Float32Array {
  const x = secs(1.9);
  lay(x, b[pick(r, GLASS)], 0, 0.9, between(r, 0.8, 1.05)); lay(x, b[pick(r, GLASS)], 0.03, 0.6, between(r, 1.05, 1.4));
  lay(x, b.crack1, 0, 0.8, between(r, 1.1, 1.4));
  hush(x, r, 0.004, 3200, 12000, 0.004, 0.09, 1.3);
  tinkle(x, r, 0.02, 1.1, 170, 0.1);
  return finish(x, 1.6);
}

/** Hard little pieces raining on tarmac. */
function tinkle(x: Float32Array, r: Rnd, at: number, span: number, count: number, gain: number): void {
  for (let i = 0; i < count; i++) {
    const u = r(), t = at + span * u * u, f = between(r, 2600, 9800), g = gain * (1 - u * 0.7) * between(r, 0.2, 1);
    ring(x, t, f, between(r, 0.004, 0.022), g); ring(x, t, f * between(r, 1.4, 1.9), between(r, 0.003, 0.012), g * 0.6);
  }
}

export function bottle(b: Bank, r: Rnd): Float32Array {
  const x = secs(1.1);
  lay(x, b[pick(r, GLASS)], 0, 1, between(r, 1.05, 1.35)); lay(x, b.glass2, 0.015, 0.5, between(r, 1.3, 1.6));
  for (const f of [1870, 3120, 4630, 6900]) ring(x, 0, f * between(r, 0.95, 1.05), 0.03, 0.2);
  tinkle(x, r, 0.02, 0.6, 45, 0.12);
  return finish(x, 1.5);
}

/** Toilets, sinks, gnomes: a dull crack, then heavy shards knocking together. */
export function ceramic(b: Bank, r: Rnd): Float32Array {
  const x = secs(1.4);
  thump(x, 0, 240, 95, 0.04, 0.7);
  lay(x, b.crack1, 0, 0.9, between(r, 0.6, 0.8)); lay(x, b[pick(r, GLASS)], 0, 0.8, between(r, 0.5, 0.66));
  lay(x, b[pick(r, STONE)], 0, 1, 0.8);
  for (let i = 0; i < 26; i++) {
    const u = r(), t = 0.03 + 0.85 * u * u, f = between(r, 900, 3400), g = 0.28 * (1 - u * 0.7) * r();
    for (const k of [1, 1.73, 2.61]) ring(x, t, f * k, 0.022 / k, g / k);
    if (i % 4 === 0) lay(x, b[pick(r, STONE)], t, g * 1.4, between(r, 1, 1.7));
  }
  return finish(x, 1.7);
}

export function masonry(b: Bank, r: Rnd, broke: boolean): Float32Array {
  const x = secs(broke ? 1.1 : 0.4);
  thump(x, 0, 150, 62, 0.05, 0.8);
  lay(x, b[pick(r, STONE)], 0, 1.1, between(r, 0.55, 0.8)); lay(x, b[pick(r, STONE)], 0.008, 0.7, between(r, 0.8, 1.1));
  hush(x, r, 0, 300, 3500, 0.001, 0.035, 0.9);
  if (broke) for (let i = 0; i < 16; i++) {
    const u = r();
    lay(x, b[pick(r, i % 3 ? STONE : GRAVEL)], 0.02 + 0.6 * u * u, (1 - u) * between(r, 0.2, 0.7), between(r, 0.7, 1.7));
  }
  return finish(x, 1.8);
}

/** Heavy steel: rings, unlike a car panel. */
export function clang(b: Bank, r: Rnd, size: number): Float32Array {
  const x = secs(1.5), f = 480 / size;
  thump(x, 0, 200, 80, 0.035, 0.5);
  for (const [k, d] of [[1, 0.4], [1.59, 0.3], [2.76, 0.22], [3.9, 0.16], [5.4, 0.12], [7.1, 0.07], [8.93, 0.05]])
    ring(x, 0, f * k * between(r, 0.98, 1.02), d * size, 0.3 / Math.sqrt(k), r() * 6);
  lay(x, b[pick(r, ['steel1', 'steel2', 'steel3', 'steel4'])], 0, 1, between(r, 0.8, 1.1));
  return finish(x, 1.5);
}

/** A quarter of a ton of bronze. It is played back at about 0.6 of its speed, like everything that heavy, which makes it a D sharp and doubles how long it rings. */
export function bell(b: Bank, r: Rnd): Float32Array {
  const x = secs(4.2), f = 1010;
  // The parts of a bell's sound: the hum an octave below, the strike, the minor third that makes it sad, the fifth, the octave, and what is above.
  for (const [k, d, g] of [[0.5, 1.7, 0.5], [1, 0.85, 0.75], [1.2, 0.8, 0.6], [1.5, 0.4, 0.3], [2, 0.65, 0.7], [2.51, 0.28, 0.3], [3.01, 0.26, 0.28], [4.17, 0.16, 0.22], [5.43, 0.09, 0.16], [6.8, 0.05, 0.12]])
    // Two of each, a hair apart: that is why bells waver.
    for (const q of [1, 1 + between(r, 0.0012, 0.003)]) ring(x, 0, f * k * q, d, g * 0.5, r() * 6);
  thump(x, 0, 330, 120, 0.02, 0.5); lay(x, b[pick(r, ['steel1', 'steel2', 'steel3'])], 0, 0.5, between(r, 0.7, 0.9));
  for (let i = 0; i < 400; i++) x[x.length - 1 - i] *= i / 400;
  return finish(x, 1.2);
}

/** Forty links of heavy chain run out and go tight. */
export function chain(b: Bank, r: Rnd): Float32Array {
  const x = secs(1.1);
  // Link after link takes up the load, faster and faster, and then all of them at once.
  for (let t = 0, i = 0; i < 13; i++, t += 0.026 * (1 - i / 16)) { lay(x, b[pick(r, ['steel1', 'steel2', 'steel4'])], t, 0.1 + 0.03 * i, between(r, 1.7, 2.6)); ring(x, t, between(r, 1900, 3600), 0.012, 0.12); }
  thump(x, 0.2, 140, 48, 0.09, 1); lay(x, b.steel3, 0.2, 0.9, 0.7);
  for (const [f, d, g] of [[312, 0.2, 0.3], [547, 0.14, 0.24], [1130, 0.09, 0.2], [2280, 0.05, 0.14]]) ring(x, 0.2, f * between(r, 0.96, 1.04), d, g, r() * 6);
  for (let i = 0; i < 9; i++) lay(x, b[pick(r, ['steel1', 'steel4'])], 0.26 + r() * 0.5, between(r, 0.03, 0.12), between(r, 1.8, 2.8));
  return finish(x, 1.5);
}

/** Forty strands of rubber under a car's weight: a groan that climbs as they stretch, and lets go again. */
export function stretch(r: Rnd): Float32Array {
  const x = secs(2.1); let p = 0, q = 0, n = 0;
  for (let i = 0; i < x.length; i++) {
    const u = i / x.length, pull = Math.sin(Math.PI * Math.min(1, u * 1.02)), f = 52 + 170 * pull * pull;
    n += (r() - 0.5 - n) * 0.004; p += (f * (1 + n * 1.3)) / RATE; q += (f * 2.7 * (1 + n)) / RATE;
    // It sticks and slips, so it creaks rather than hums.
    const saw = 1 - 2 * (p % 1), creak = Math.max(0, saw) ** 6;
    x[i] = (creak * 1.1 + 0.28 * Math.sin(TAU * p) + 0.16 * Math.sin(TAU * q) * creak) * pull ** 0.7 * (0.75 + 0.25 * Math.sin(u * 47 + n * 40));
  }
  hush(x, r, 0.2, 300, 1800, 0.5, 0.3, 0.25);
  return finish(x, 1.6);
}

/** The cord lets go: a crack like a whip, and the loose end sings through the air. */
export function twang(b: Bank, r: Rnd): Float32Array {
  const x = secs(1.2); let p = 0;
  hush(x, r, 0, 900, 11000, 0.0004, 0.014, 1.5); lay(x, b.snap2, 0, 0.7, 1.4);
  for (let i = Math.floor(0.01 * RATE); i < x.length; i++) { const t = i / RATE - 0.01; p += (96 + 260 * Math.exp(-t * 9) + 22 * Math.sin(t * 58)) / RATE; const s = 1 - 4 * Math.abs((p % 1) - 0.5); x[i] += (s + 0.4 * s ** 3) * 0.6 * Math.exp(-t * 4.2); }
  return finish(x, 1.3);
}

/** A golf ball on something hard: one short, hollow knock. */
export function golf(r: Rnd): Float32Array {
  const x = secs(0.12), f = between(r, 1750, 2300);
  ring(x, 0, f, 0.009, 1); ring(x, 0, f * 2.32, 0.004, 0.5); ring(x, 0, f * 0.41, 0.012, 0.5);
  hush(x, r, 0, 2500, 9000, 0.0003, 0.002, 0.5);
  return finish(x);
}

/** Shell, then what was in it. */
export function egg(b: Bank, r: Rnd): Float32Array {
  const x = secs(0.4);
  for (let i = 0; i < 5; i++) hush(x, r, i * i * 0.0022, 2600, 9500, 0.0004, 0.003, 0.5 / (1 + i * 0.4));
  thump(x, 0, 240, 110, 0.02, 0.5); lay(x, b.squish, 0.008, 0.8, between(r, 1.7, 2.3));
  return finish(x);
}

/** Paper money, snatched up: three quick crackles. */
export function rustle(r: Rnd): Float32Array {
  const x = secs(0.4);
  for (let i = 0; i < 14; i++) hush(x, r, r() * 0.24, between(r, 2200, 4200), between(r, 7000, 12000), 0.002, between(r, 0.004, 0.02), 0.2 + 0.5 * r());
  return finish(x);
}

/** A big cloth catches the wind and wraps itself round something: a clap of air, then its hems. */
export function flap(r: Rnd): Float32Array {
  const x = secs(1.3);
  thump(x, 0, 120, 55, 0.05, 0.7); hush(x, r, 0, 180, 1800, 0.006, 0.07, 1);
  for (let i = 0, t = 0.11; t < 1.1; i++, t += between(r, 0.045, 0.085)) hush(x, r, t, 260, 2600, 0.004, between(r, 0.012, 0.03), 0.65 * Math.exp(-t * 2.1) * between(r, 0.6, 1.2));
  return finish(x);
}

/** Tyres in glue: strings that pull and snap. */
export function squelch(b: Bank, r: Rnd): Float32Array {
  const x = secs(1);
  lay(x, b.squish, 0, 1, between(r, 0.55, 0.75));
  for (let i = 0; i < 16; i++) { const t = r() * r() * 0.8; lay(x, b.squish, t, between(r, 0.15, 0.4), between(r, 1.2, 2.6)); thump(x, t, between(r, 180, 420), 90, 0.012, 0.18); }
  return finish(x);
}

/** A can splits: a dent, a crack, and a second of spray. */
export function fizz(b: Bank, r: Rnd): Float32Array {
  const x = secs(1);
  lay(x, b.tin1, 0, 0.9, between(r, 1.4, 1.8)); hush(x, r, 0.004, 3000, 11000, 0.002, 0.22, 0.8); hush(x, r, 0.01, 1200, 5000, 0.004, 0.08, 0.6);
  return finish(x, 1.2);
}

/** Thin metal and wire: cans, trolleys, hubcaps. */
export function rattle(b: Bank, r: Rnd): Float32Array {
  const x = secs(1);
  lay(x, b.tin1, 0, 0.8, between(r, 0.8, 1.1)); lay(x, b.clatter, 0, 0.8, between(r, 0.9, 1.2));
  for (let i = 0; i < 9; i++) lay(x, b[pick(r, ['tin1', 'steel1', 'steel3', 'sheet2'])], r() * r() * 0.6, between(r, 0.15, 0.5), between(r, 1, 1.9));
  for (let i = 0; i < 8; i++) ring(x, r() * 0.15, between(r, 900, 5200), between(r, 0.03, 0.14), 0.1);
  return finish(x, 1.4);
}

export function splat(b: Bank, r: Rnd): Float32Array {
  const x = secs(0.9);
  thump(x, 0, 190, 68, 0.05, 0.9);
  hush(x, r, 0, 200, 2600, 0.002, 0.045, 1.2);
  lay(x, b.squish, 0.005, 1.1, between(r, 1, 1.35)); lay(x, b.squish, 0.05, 0.6, between(r, 1.4, 1.9));
  for (let i = 0; i < 22; i++) { const t = 0.06 + r() * 0.6; hush(x, r, t, 700, 5000, 0.001, 0.006, 0.3 * (1 - t)); }
  return finish(x, 1.6);
}

export function woodHit(b: Bank, r: Rnd, broke: boolean): Float32Array {
  const x = secs(broke ? 1 : 0.4);
  thump(x, 0, 180, 85, 0.05, 0.8);
  for (const k of [1, 2.2, 3.6, 5.1]) ring(x, 0, between(r, 170, 230) * k, 0.03, 0.35 / k);
  lay(x, b[pick(r, WOOD)], 0, 1, between(r, 0.65, 0.95));
  if (broke) for (let i = 0; i < 11; i++) lay(x, b[pick(r, i % 2 ? SNAP : WOOD)], r() * r() * 0.5, between(r, 0.2, 0.7), between(r, 0.6, 1.2));
  return finish(x, 1.6);
}

export function rubber(r: Rnd): Float32Array {
  const x = secs(0.5);
  thump(x, 0, 145, 78, 0.06, 1); ring(x, 0, 118, 0.09, 0.4); ring(x, 0, 243, 0.045, 0.25); ring(x, 0, 415, 0.02, 0.2);
  hush(x, r, 0, 400, 2500, 0.001, 0.012, 1);
  return finish(x, 1.4);
}

/** Every string of a piano, struck by whatever hit the case. When it breaks, whole octaves let go one after the other. */
export function piano(b: Bank, r: Rnd, broke: boolean): Float32Array {
  const x = secs(broke ? 4.2 : 2.4);
  const note = (at: number, key: number, gain: number) => {
    // Two strings to a note that are never quite in tune, and overtones a little sharp, as stiff wire has them.
    const f = 27.5 * 2 ** (key / 12), d = 1.5 * 2 ** (-key / 26);
    for (let h = 1; h < (key < 40 ? 8 : 4); h++) for (const off of [0, between(r, 0.4, 1.6)]) ring(x, at, f * h * Math.sqrt(1 + 0.0004 * h * h) + off, d / (1 + 0.35 * h), gain / (h * 2), r() * 6);
  };
  for (let i = 0; i < (broke ? 26 : 11); i++) note(broke ? r() * r() * 1.1 : r() * 0.03, Math.floor(between(r, 3, 60) * (i % 3 ? 1 : 0.4)), between(r, 0.3, 1));
  thump(x, 0, 110, 48, 0.12, 1.6);
  lay(x, b[pick(r, WOOD)], 0, 1.4, between(r, 0.5, 0.7));
  if (broke) for (let i = 0; i < 16; i++) lay(x, b[pick(r, i % 2 ? SNAP : WOOD)], r() * r() * 0.8, between(r, 0.3, 0.9), between(r, 0.5, 1));
  return finish(x, 1.7);
}

/** A big thin skin full of air: a hollow boing. */
export function balloon(r: Rnd): Float32Array {
  const x = secs(0.9), f = between(r, 68, 82);
  thump(x, 0, 190, f, 0.09, 0.8);
  for (const [k, g] of [[1, 0.9], [1.59, 0.5], [2.14, 0.35], [2.65, 0.25], [3.6, 0.15]]) ring(x, 0.002, f * k, 0.16 / k, g);
  hush(x, r, 0, 500, 3500, 0.001, 0.01, 0.6);
  return finish(x, 1.2);
}

/** A tank going up: the crack, a chest full of low end, and the roll of it coming back off the hills. */
export function explosion(b: Bank, r: Rnd): Float32Array {
  const x = secs(4);
  thump(x, 0, 120, 27, 0.42, 1.7); thump(x, 0.02, 75, 34, 0.7, 0.9);
  hush(x, r, 0, 60, 8000, 0.0005, 0.05, 3); hush(x, r, 0.01, 40, 700, 0.01, 0.5, 2.4); hush(x, r, 0.25, 60, 420, 0.4, 0.8, 1.1);
  lay(x, b.boom, 0, 1.2, 0.6); lay(x, b.boom, 0.35, 0.35, 0.45);
  return finish(x, 2.6);
}

/** A rocket on its way: a rush of air with a whistle in it that climbs. */
export function rocket(r: Rnd): Float32Array {
  const x = secs(0.9), top = between(r, 2100, 3300);
  hush(x, r, 0, 700, 7000, 0.02, 0.22, 1.6);
  let p = 0;
  for (let i = 0; i < x.length; i++) { const u = i / x.length; p += (TAU * (top * (0.55 + 0.45 * u) + 40 * Math.sin(u * 190))) / RATE; x[i] += 0.16 * Math.sin(p) * Math.sin(Math.PI * u); }
  return finish(x, 1.2);
}

/** It bursts, and the stars crackle. */
export function rocketBurst(b: Bank, r: Rnd): Float32Array {
  const x = secs(1.6);
  thump(x, 0, 170, 50, 0.09, 1.1); hush(x, r, 0, 200, 9000, 0.0005, 0.03, 2.2); lay(x, b.boom, 0, 0.5, 1.4);
  for (let i = 0; i < 46; i++) hush(x, r, 0.12 + r() * 0.9, 2200, 11000, 0.0003, 0.004, 1.1 * r());
  return finish(x, 1.9);
}

/** Bees, a good many: wing beats a little apart, each coming and going. A loop. */
export function buzz(r: Rnd): Float32Array {
  const x = secs(2.4);
  for (let k = 0; k < 11; k++) {
    const f = between(r, 205, 265), w = between(r, 2, 7), a = r() * 6, g = between(r, 0.4, 1); let p = r();
    for (let i = 0; i < x.length; i++) { const t = i / RATE; p = (p + (f * (1 + 0.03 * Math.sin(t * w + a))) / RATE) % 1; x[i] += g * (p * 2 - 1) * (0.55 + 0.45 * Math.sin(t * w * 1.7 + a)); }
  }
  let a = 0, b = 0; const k = 1 - Math.exp((-TAU * 1500) / RATE);
  for (let i = 0; i < x.length; i++) { a += (x[i] - a) * k; b += (a - b) * 0.012; x[i] = a - b; }
  return finish(seamless(x, 0.3), 1, true);
}

/** A tyre letting go: the bang, the air behind it, and the rubber flapping round. */
export function blowout(b: Bank, r: Rnd): Float32Array {
  const x = secs(1.3), beat = between(r, 0.055, 0.07);
  thump(x, 0, 210, 55, 0.06, 1); hush(x, r, 0, 300, 9000, 0.0005, 0.022, 2.6); hush(x, r, 0.01, 1500, 9000, 0.03, 0.2, 0.8);
  lay(x, b.boom, 0, 0.3, 2);
  for (let t = 0.12; t < 1.1; t += beat * between(r, 0.94, 1.06)) { thump(x, t, 150, 80, 0.012, 0.35); hush(x, r, t, 300, 3000, 0.001, 0.008, 0.6); }
  return finish(x, 2);
}

/** Flour bags, cushions, cardboard. */
export function soft(r: Rnd, puff: boolean): Float32Array {
  const x = secs(puff ? 0.8 : 0.4);
  thump(x, 0, 120, 60, 0.05, 0.8); hush(x, r, 0, 120, 1100, 0.004, 0.04, 1.3);
  if (puff) hush(x, r, 0.01, 500, 5200, 0.03, 0.13, 0.8);
  return finish(x, 1.3);
}

/** Seconds from the bodies meeting to both of them landing. The getaway's animation keeps to it. */
export const TACKLE_LANDS = 0.35;

/** One body into another at a run: the blow and the breath it knocks out, then both on the ground, sliding through grass. */
export function tackle(b: Bank, r: Rnd): Float32Array {
  const x = secs(1.5), down = TACKLE_LANDS;
  thump(x, 0, 135, 62, 0.055, 1.1); hush(x, r, 0, 140, 1500, 0.002, 0.035, 1.6);
  hush(x, r, 0.012, 500, 2300, 0.03, 0.055, 0.55); // breath
  for (let i = 0; i < 5; i++) hush(x, r, 0.03 + i * between(r, 0.035, 0.06), 900, 5200, 0.012, 0.018, 0.4); // cloth
  // Hips and shoulders first, then the other man on top, then arms and heels.
  for (const [t, g] of [[0, 1.3], [0.05, 1], [0.13, 0.45], [0.19, 0.3]]) {
    thump(x, down + t, 105, 44, 0.075, g); hush(x, r, down + t, 70, 900, 0.003, 0.05, g * 1.5);
  }
  for (let i = 0; i < 9; i++) lay(x, b[pick(r, GRAVEL)], down + 0.02 + r() * 0.4, between(r, 0.06, 0.2), between(r, 0.6, 1));
  hush(x, r, down + 0.04, 1200, 6500, 0.05, 0.16, 0.5); // grass
  return finish(x, 1.9);
}

/** Someone landing on tarmac: weight and clothing, a second softer knock as the limbs follow, a short slide. */
export function bodyFall(r: Rnd): Float32Array {
  const x = secs(0.9);
  for (const [t, g] of [[0, 1.2], [between(r, 0.06, 0.1), 0.65], [between(r, 0.17, 0.26), 0.35]]) {
    thump(x, t, 112, 47, 0.07, g); hush(x, r, t, 80, 850, 0.003, 0.045, g * 1.6); hush(x, r, t, 900, 3000, 0.002, 0.014, g * 0.5);
  }
  hush(x, r, 0.05, 700, 3600, 0.05, 0.14, 0.38);
  return finish(x, 1.7);
}

/**
 * Lips of flesh flapping in a stream of air: a train of uneven puffs, pitched by the pressure behind
 * them, heard through a soft resonant body. Opens strongly, swells once more, and sputters out.
 */
export function fart(r: Rnd, seconds: number): Float32Array {
  const len = Math.max(0.5, Math.min(3, seconds)), x = secs(len), low = between(r, 58, 72), swell = between(r, 0.42, 0.6), sputter = between(r, 0.72, 0.8);
  let hiss = 0, wander = 0, at = 0;
  while (at < len - 0.02) {
    const u = at / len;
    wander += (r() - 0.5 - wander) * 0.25;
    const press = Math.min(1, at / 0.03) * (0.5 + 0.5 * Math.exp(-u * 7) + 0.42 * Math.exp(-(((u - swell) / 0.13) ** 2))) * (1 - 0.55 * u);
    const hz = low * (0.55 + 1.55 * press) * (1 + wander * 0.5 + (r() - 0.5) * 0.1), n = Math.floor(RATE / hz), o = Math.floor(at * RATE);
    // Every puff: shut, burst open, flutter shut.
    const open = Math.floor(n * between(r, 0.5, 0.7)), g = press * between(r, 0.75, 1.1);
    for (let i = 0; i < open && o + i < x.length; i++) {
      const p = i / open, flow = Math.sin(Math.PI * Math.pow(p, 0.55)) ** 2;
      hiss += (r() * 2 - 1 - hiss) * 0.35;
      x[o + i] += g * flow * (1 + hiss * 1.5);
    }
    at += n / RATE;
    // Near the end the pressure no longer holds the flow: puffs come in ones and twos.
    if (u > sputter && r() < 0.35 + 0.4 * u) at += between(r, 0.012, 0.05);
  }
  // The body it comes out of: three soft resonances, and no steady push of air.
  const y = secs(len);
  for (const [f, q, g] of [[190, 3, 1], [430, 3.5, 0.85], [980, 3, 0.4], [2100, 2, 0.14]]) {
    const w = (TAU * f * between(r, 0.92, 1.08)) / RATE, k = Math.sin(w) / (2 * q), c = Math.cos(w), a0 = 1 + k;
    let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (let i = 0; i < x.length; i++) {
      const v = (k * (x[i] - x2) + 2 * c * y1 - (1 - k) * y2) / a0;
      x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] += v * g;
    }
  }
  return finish(y, 1.7);
}

/** Money from a stranger: three quick notes upwards, like a toy till. */
export function coins(): Float32Array {
  const x = secs(0.9);
  for (const [at, hz] of [[0, 1046.5], [0.075, 1318.5], [0.15, 2093]]) for (let i = Math.floor(at * RATE), n = 0; i < x.length; i++, n++) {
    const t = n / RATE;
    x[i] += Math.min(1, t / 0.002) * (Math.sin(TAU * hz * t) * Math.exp(-t * 9) + 0.35 * Math.sin(TAU * hz * 2.76 * t) * Math.exp(-t * 26));
  }
  return finish(x);
}

/** The two notes of a GPS with news. */
export function chime(): Float32Array {
  const x = secs(1.1);
  for (const [at, hz] of [[0, 880], [0.15, 1318.5]]) for (let i = Math.floor(at * RATE), n = 0; i < x.length; i++, n++) {
    const t = n / RATE;
    x[i] += Math.min(1, t / 0.004) * (Math.sin(TAU * hz * t) * Math.exp(-t * 6) + 0.3 * Math.sin(TAU * hz * 2 * t) * Math.exp(-t * 11) + 0.1 * Math.sin(TAU * hz * 3.01 * t) * Math.exp(-t * 22));
  }
  return finish(x);
}

/** A face going into an airbag: a flat, dull slap of taut cloth, and a grunt that the bag swallows. */
export function faceSlap(r: Rnd): Float32Array {
  const x = secs(0.55);
  thump(x, 0, 190, 78, 0.03, 0.9); hush(x, r, 0, 350, 3200, 0.0008, 0.016, 2.2); hush(x, r, 0.006, 150, 1100, 0.002, 0.04, 1.3);
  hush(x, r, 0.04, 700, 3800, 0.03, 0.05, 0.3); // skin and cloth sliding
  // The grunt: a voice falling from its first push, with only its lowest colours left.
  const from = 0.035, len = between(r, 0.15, 0.2), hz = between(r, 135, 165), n = Math.floor(len * RATE), k = 1 - Math.exp((-TAU * 520) / RATE), o = Math.floor(from * RATE);
  let p = 0, a = 0, b = 0;
  for (let i = 0; i < n; i++) {
    const u = i / n;
    p += (hz * (1.12 - 0.4 * u)) / RATE;
    const buzz = Math.pow(1 - (p % 1), 2) - 1 / 3 + (r() - 0.5) * 0.7;
    a += (buzz - a) * k; b += (a - b) * k;
    x[o + i] += b * 1.1 * Math.min(1, u / 0.12) * (1 - u) ** 0.8;
  }
  return finish(x, 1.6);
}

/** Spectacles skittering over a dashboard: light plastic, each bounce sooner and softer than the last. */
export function glassesFall(r: Rnd): Float32Array {
  const x = secs(0.9);
  for (let t = 0.13, gap = between(r, 0.13, 0.17), g = 1; gap > 0.012; t += gap, gap *= between(r, 0.6, 0.75), g *= 0.72)
    for (const [f, d] of [[1650, 0.007], [2900, 0.005], [4700, 0.004], [7300, 0.002]]) {
      ring(x, t, f * between(r, 0.88, 1.12), d, g * 0.5, r() * 6);
      ring(x, t + between(r, 0.006, 0.014), f * between(r, 0.95, 1.25), d, g * 0.3, r() * 6); // the other arm of the frame
    }
  return finish(x, 1.2);
}

/** A mouse button, down and up. */
export function click(r: Rnd): Float32Array {
  const x = secs(0.16);
  for (const [t, g] of [[0, 1], [0.085, 0.6]]) { ring(x, t, between(r, 2500, 2900), 0.003, g); ring(x, t, 4700, 0.002, g * 0.6); hush(x, r, t, 1500, 7000, 0.0005, 0.003, g * 1.5); }
  return finish(x);
}

/** A big fellow on an old mattress: the blow, the bedclothes, and springs that go on complaining. */
export function bedBounce(r: Rnd): Float32Array {
  const x = secs(1.5);
  thump(x, 0, 120, 48, 0.09, 1.3); hush(x, r, 0, 100, 1400, 0.004, 0.06, 1.5); hush(x, r, 0.02, 900, 5000, 0.03, 0.09, 0.4);
  // Steel springs sliding against each other, in time with the bounce.
  for (let k = 0; k < 4; k++) {
    const o = Math.floor((0.03 + k * 0.21 + r() * 0.02) * RATE), n = Math.floor(0.13 * RATE), f = between(r, 620, 860), up = k % 2 ? 0.75 : 1.3;
    let p = 0;
    for (let i = 0; i < n && o + i < x.length; i++) { const u = i / n; p += (f * (1 + (up - 1) * u) * (1 + 0.02 * Math.sin(i * 0.02))) / RATE; x[o + i] += (Math.sin(TAU * p) + 0.5 * Math.sin(TAU * p * 2.7) + 0.3 * Math.sin(TAU * p * 4.1)) * Math.sin(Math.PI * u) ** 1.5 * 0.16 * 0.72 ** k; }
  }
  return finish(x, 1.5);
}

/** In through the nose, rattling, and out through the lips with a whistle. */
export function snore(r: Rnd): Float32Array {
  const x = secs(2.1), k1 = 1 - Math.exp((-TAU * 420) / RATE), k2 = 1 - Math.exp((-TAU * 90) / RATE);
  let p = 0, a = 0, b = 0, c = 0, wob = 0, w = 0;
  for (let i = 0; i < x.length; i++) {
    const t = i / RATE, drawn = t < 1 ? Math.sin(Math.PI * t) ** 0.7 : 0, out = t > 1.15 ? Math.sin((Math.PI * (t - 1.15)) / 0.95) : 0;
    wob += (r() - 0.5 - wob) * 0.002;
    p += (34 + 14 * drawn + wob * 90) / RATE; if (p > 1) p -= 1;
    const flap = Math.exp(-p * 7) * (r() * 1.3 + 0.35);
    a += (flap * drawn * (r() * 2 - 0.4) - a) * k1; b += (a - b) * k1; c += (b - c) * k2;
    w += (TAU * (1080 + 60 * Math.sin(t * 9))) / RATE;
    x[i] = (b - c) * 2.2 + out * (0.035 * Math.sin(w) + (r() * 2 - 1) * 0.035);
  }
  return finish(x, 1.2);
}

/** Ding, dong. */
export function doorbell(): Float32Array {
  const x = secs(2);
  for (const [t, f] of [[0, 659.3], [0.42, 523.3]]) for (const [m, d, g] of [[1, 0.42, 1], [2.76, 0.16, 0.4], [5.4, 0.07, 0.22], [0.5, 0.3, 0.2]]) ring(x, t, f * m, d, g * 0.5);
  return finish(x);
}

/** Three short blasts of a can of compressed air, out of a small loudspeaker beside his bed. */
export function airhorn(r: Rnd): Float32Array {
  const x = secs(1.25), f = 440 * (0.97 + 0.06 * r());
  for (const [at, long] of [[0, 0.13], [0.2, 0.13], [0.4, 0.62]]) for (const m of [1, 1.26, 1.5]) for (let h = 1; h * m * f < 8000; h++) {
    const g = 0.5 / Math.pow(h, 0.8), w = (TAU * h * m * f) / RATE, from = Math.floor(at * RATE), n = Math.min(x.length - from, Math.floor((long + 0.12) * RATE));
    for (let i = 0; i < n; i++) { const t = i / RATE; x[from + i] += Math.sin(w * i) * g * Math.min(1, t / 0.012) * (t < long ? 1 : Math.exp(-(t - long) * 45)) * (1 - 0.25 * Math.exp(-t * 30)); }
  }
  return finish(x);
}

/** A latch, and hinges that want oil. */
export function doorOpens(b: Bank, r: Rnd): Float32Array {
  const x = secs(1.1);
  lay(x, b[pick(r, WOOD)], 0, 0.7, 1.5); ring(x, 0, 1900, 0.012, 0.4);
  let p = 0;
  for (let i = Math.floor(0.07 * RATE); i < 0.62 * RATE; i++) {
    const u = (i / RATE - 0.07) / 0.55; p += (38 + 60 * Math.sin(Math.PI * u) + 12 * Math.sin(u * 21)) / RATE;
    if (p > 1) { p -= 1; const g = 0.2 * Math.sin(Math.PI * u); ring(x, i / RATE, 740 + 260 * u, 0.006, g); ring(x, i / RATE, 1650 + 300 * u, 0.004, g * 0.7); }
  }
  lay(x, b[pick(r, WOOD)], 0.66, 0.5, 0.7);
  return finish(x, 1.3);
}

/** The bell on a handlebar: a thumb across it once and back. */
export function bikeBell(r: Rnd): Float32Array {
  const x = secs(1.3);
  for (const t0 of [0, 0.26]) for (let i = 0; i < 7; i++) { const t = t0 + i * 0.026 + r() * 0.004; ring(x, t, 2090, 0.2, 0.16); ring(x, t, 2140, 0.17, 0.12); ring(x, t, 5480, 0.05, 0.1); }
  return finish(x);
}

/** Rubber blocks on a chromed rim. */
export function bikeBrake(r: Rnd): Float32Array {
  const x = secs(1.3); let p = 0, n = 0;
  for (let i = 0; i < x.length; i++) {
    const u = i / x.length, e = Math.sin(Math.PI * Math.min(1, u * 1.05)) ** 0.8 * (0.75 + 0.25 * Math.sin(u * 60));
    n += (r() - 0.5 - n) * 0.02; p += (1480 - 330 * u + n * 260) / RATE;
    x[i] = e * (Math.sin(TAU * p) + 0.45 * Math.sin(TAU * p * 2) + 0.2 * Math.sin(TAU * p * 3) + (r() - 0.5) * 0.5);
  }
  return finish(x);
}

export function pop(b: Bank, r: Rnd): Float32Array {
  const x = secs(1.4);
  thump(x, 0, 260, 60, 0.07, 1); hush(x, r, 0, 200, 9000, 0.0005, 0.03, 2.4); hush(x, r, 0.02, 900, 9000, 0.02, 0.16, 0.7);
  lay(x, b.boom, 0, 0.35, 1.7);
  return finish(x, 2.2);
}

export function whoosh(r: Rnd): Float32Array {
  const x = secs(0.42);
  let a = 0, b = 0, c = 0;
  for (let i = 0; i < x.length; i++) {
    const u = i / x.length, env = Math.sin(Math.PI * Math.pow(u, 0.7)) ** 2, k = 1 - Math.exp((-TAU * (300 + 1300 * env)) / RATE);
    a += (r() * 2 - 1 - a) * k; b += (a - b) * k; c += (b - c) * 0.02;
    x[i] = (b - c) * env;
  }
  return finish(x);
}

/** Tyres on tarmac at speed: a broad hiss that peaks near 900 Hz, over a low rumble. */
export function tyreRoar(r: Rnd): Float32Array {
  const x = secs(3.25), y = secs(3.25);
  hum(x, r, 420, 1500); hum(y, r, 40, 170);
  for (let i = 0; i < x.length; i++) x[i] = x[i] * (1 + 0.12 * Math.sin((i / RATE) * TAU * 7.3)) + y[i] * 1.5;
  return finish(seamless(x), 1, true);
}

/** Noise between two pitches. */
export function hum(out: Float32Array, r: Rnd, lo: number, hi: number): void {
  const kl = 1 - Math.exp((-TAU * hi) / RATE), kh = 1 - Math.exp((-TAU * lo) / RATE);
  let a = 0, a2 = 0, b = 0, b2 = 0;
  for (let i = 0; i < out.length; i++) {
    a += (r() * 2 - 1 - a) * kl; a2 += (a - a2) * kl; b += (a2 - b) * kh; b2 += (a2 - b - b2) * kh;
    out[i] = a2 - b - b2;
  }
}

/** A four-cylinder heard from outside. Whole cycles, so it loops. */
export function engine(r: Rnd): Float32Array {
  const x = secs(2), base = 42, amp = Array.from({ length: 26 }, (_, h) => ((h % 2 ? 0.55 : 1) * between(r, 0.5, 1)) / Math.pow(h + 1, 0.95));
  for (let h = 0; h < amp.length; h++) {
    const f = base * (h + 1) * 0.5, p = r() * 6, w = (TAU * Math.round(f * 2)) / 2 / RATE, m = TAU * (1 + (h % 3)) / 2 / RATE;
    for (let i = 0; i < x.length; i++) x[i] += Math.sin(w * i + p + 0.25 * Math.sin(m * i)) * amp[h];
  }
  return finish(x, 1.8, true);
}

/** Two-tone car horn. Whole numbers of cycles, so it loops for as long as it is held. */
export function horn(low: number, high: number): Float32Array {
  const x = secs(1);
  for (const f of [Math.round(low), Math.round(high)]) for (let h = 1; h * f < 9000; h++) {
    // The trumpet favours the band from 1.5 to 3.5 kHz.
    const g = (0.35 + 1.5 * Math.exp(-(((h * f - 2400) / 1100) ** 2))) / Math.pow(h, 0.75), w = (TAU * h * f) / RATE;
    for (let i = 0; i < x.length; i++) x[i] += Math.sin(w * i + h * h * 0.7) * g;
  }
  return finish(x, 1.3, true);
}

/**
 * A police siren through its horn loudspeaker, one whole sweep, so it loops. `sweep` is its length in
 * seconds: 4.4 for the slow wail, 0.33 for the yelp of a car right behind you.
 */
export function siren(sweep: number): Float32Array {
  const n = Math.round(sweep * RATE), x = new Float32Array(n), lo = 620, hi = 1480, f = new Float32Array(n);
  let turns = 0;
  for (let i = 0; i < n; i++) {
    // Quick to climb, slow to sink.
    const u = i / n, up = u < 0.42 ? 0.5 - 0.5 * Math.cos((Math.PI * u) / 0.42) : 0.5 + 0.5 * Math.cos((Math.PI * (u - 0.42)) / 0.58);
    f[i] = lo * Math.pow(hi / lo, up); turns += f[i] / RATE;
  }
  const fit = Math.round(turns) / turns; // whole cycles, so the loop has no click
  let p = 0;
  for (let i = 0; i < n; i++) {
    p += (f[i] * fit) / RATE;
    for (let h = 1; h * f[i] < 9000; h++) {
      const at = h * f[i];
      x[i] += (Math.sin(TAU * p * h) / h) * (h % 2 ? 1 : 0.45) * (0.3 + 1.2 * Math.exp(-(((at - 1500) / 1100) ** 2)) + 0.35 * Math.exp(-(((at - 3300) / 700) ** 2)));
    }
  }
  return finish(x, 1.5, true);
}

/** Bare metal dragged along tarmac or concrete. */
export function scrape(b: Bank, r: Rnd): Float32Array {
  const x = secs(2.75);
  for (let t = 0; t < 2.7; t += between(r, 0.008, 0.035)) lay(x, b[pick(r, SHEET)], t, between(r, 0.08, 0.35), between(r, 0.8, 1.9));
  const h = secs(2.75); hum(h, r, 1300, 5200);
  for (let i = 0; i < x.length; i++) x[i] += h[i] * 0.55;
  for (const f of [1420, 2210, 3170]) { const w = (TAU * f) / RATE; let g = 0, p = 0; for (let i = 0; i < x.length; i++) { g += (r() - 0.5 - g) * 0.002; p += w * (1 + g * 0.6); x[i] += Math.sin(p) * Math.abs(g) * 1.4; } }
  return finish(seamless(x), 1.6, true);
}

/** Petrol catching: the air is sucked in, then a soft, deep push that rolls away. */
export function whoomp(r: Rnd): Float32Array {
  const x = secs(1.7);
  hush(x, r, 0, 200, 1500, 0.09, 0.05, 0.5);
  hush(x, r, 0.06, 28, 240, 0.07, 0.3, 3.4);
  hush(x, r, 0.08, 90, 900, 0.05, 0.22, 1.1);
  thump(x, 0.07, 78, 34, 0.2, 0.5);
  for (let i = 0; i < 26; i++) hush(x, r, 0.2 + r() * 1.1, 900, 6000, 0.0006, between(r, 0.002, 0.008), between(r, 0.1, 0.5));
  return finish(x, 1.5);
}

/** A fire burning: a fluttering rush of air under small snaps. */
export function flames(r: Rnd): Float32Array {
  const x = secs(4.25), y = secs(4.25);
  hum(x, r, 45, 330); hum(y, r, 350, 2100);
  let g = 0, q = 0;
  for (let i = 0; i < x.length; i++) {
    g += (r() * 2 - 1 - g) * 0.0011; q += (g - q) * 0.0022;
    const flutter = Math.max(0.15, 1 + q * 75);
    x[i] = x[i] * flutter * 2.2 + y[i] * 0.55 * flutter * flutter;
  }
  let m = 0; for (const v of x) m = Math.max(m, Math.abs(v));
  for (let i = 0; i < 60; i++) hush(x, r, r() * 4.1, 1200, 8000, 0.0005, between(r, 0.001, 0.006), m * between(r, 0.15, 0.95));
  return finish(seamless(x), 1.3, true);
}

/** Steam and leaking tyres. */
export function hiss(r: Rnd): Float32Array {
  const x = secs(2.25); hum(x, r, 2600, 9000);
  return finish(seamless(x), 1, true);
}

/** Traffic far away and a little wind, for the bed under everything. */
export function distance(r: Rnd): Float32Array {
  const x = secs(8.5), y = secs(8.5);
  hum(x, r, 60, 420); hum(y, r, 250, 900);
  for (let i = 0; i < x.length; i++) { const t = i / RATE; x[i] = x[i] * (1 + 0.25 * Math.sin(t * 0.9)) + y[i] * (0.4 + 0.25 * Math.sin(t * 1.7 + 1)); }
  return finish(seamless(x, 0.5), 1, true);
}

/** Echo of the open cutting and the bridge: a few hard reflections, then a thin tail. Left or right ear. */
export function echo(r: Rnd): Float32Array {
  const x = secs(1.6);
  for (let i = 0; i < 9; i++) x[Math.floor((0.012 + 0.11 * r()) * RATE)] += (r() - 0.5) * 0.9;
  let a = 0;
  for (let i = 0; i < x.length; i++) {
    const t = i / RATE; a += (r() * 2 - 1 - a) * (0.5 * Math.exp(-t * 2.2) + 0.05);
    x[i] += a * 0.16 * Math.min(1, t / 0.05) * Math.exp(-t / 0.3);
  }
  return x;
}
