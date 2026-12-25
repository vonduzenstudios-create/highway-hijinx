import { coverAt, type Weather } from '../core/weather';

/** How the road holds a tyre. Everything but `drag` is measured against dry asphalt, which is 1. */
export interface Footing {
  /** The most it holds. */
  hold: number;
  /** What a locked wheel still has of that. */
  slide: number;
  /** How soon the tyre answers when it is turned: less on snow, which gives way under the tread. */
  bite: number;
  /** Part of the weight that ploughing through snow or water takes from the speed. */
  drag: number;
}

export const DRY: Readonly<Footing> = { hold: 1, slide: 0.72 / 0.95, bite: 1, drag: 0 };
/** Loose hailstones roll under a tyre like ball bearings. */
const SNOW = 0.33, STONES = 0.3;

const mix = (a: number, b: number, k: number) => a + (b - a) * k;

/**
 * What a tyre finds `x` metres across the road at a speed in m/s. In friction coefficients: dry 0.95, wet 0.77 at walking
 * pace and 0.6 at 32 m/s, where the tread no longer clears the water, packed snow 0.31, hailstones on a wet road 0.28.
 */
export function footing(w: Weather, x: number, speed: number, out: Footing): Footing {
  const { wet, cover } = w;
  if (!wet && !cover) return Object.assign(out, DRY);
  // Half-melted snow and hail make a film of slush where the wheels run, and a little of it is enough to matter.
  const lies = coverAt(w, x), over = 1 - (1 - lies) ** 3, film = Math.min(1, wet * 1.2 + lies * 4), swim = Math.max(0, speed - 26) * 0.012;
  const hold = mix(1, 0.81 - 0.0045 * speed - swim, film), white = w.snow >= w.hail ? SNOW : STONES;
  out.hold = Math.max(0.2, mix(hold, white, over));
  out.slide = mix(mix(DRY.slide, 0.68, film), 0.82, over);
  out.bite = mix(1, 0.6, over);
  out.drag = 0.006 * wet + 0.035 * lies * (white === SNOW ? 1 : 0.5);
  return out;
}

const under = { ...DRY } as Footing;
/** Friction of the ground for whatever slides over it that is not a tyre, against the dry. */
export function slippery(w: Weather, x: number): number { return Math.sqrt(footing(w, x, 0, under).hold); }
