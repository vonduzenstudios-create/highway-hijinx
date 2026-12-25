import type { Weather, WeatherKind } from '../core/weather';

type RGB = readonly [number, number, number];

/** How the light is. Strengths are on the scale of the photographed clear day. */
export interface Look {
  /** Picture in src/assets. */
  sky: 'sky.jpg' | 'sky_grey.jpg' | 'sky_night.jpg';
  /** Colour the sky is multiplied with, and the power it is raised to before: above 1 darkens all but the stars. */
  tint: RGB; power: number;
  /** Light of the sun or moon on the road, and of their disc in the sky. */
  sun: RGB; disc: RGB;
  haze: RGB; glare: RGB;
  /** How quickly things fade with distance, 1/m. */
  thick: number;
  exposure: number;
  /** See `AIR`. */
  day: number; street: number; beams: number; under: number;
}

const times = (c: RGB, k: number): RGB => [c[0] * k, c[1] * k, c[2] * k];
const NONE: RGB = [0, 0, 0];

export const CLEAR: Look = {
  sky: 'sky.jpg', tint: [1, 1, 1], power: 1, sun: [5.7, 5.05, 4.05], disc: [1, 0.93, 0.8], haze: [0.5, 0.56, 0.68], glare: [1, 0.82, 0.58],
  thick: 0.0007, exposure: 1.7, day: 1, street: 0, beams: 0, under: 0,
};
const NIGHT: Look = {
  sky: 'sky_night.jpg', tint: [0.19, 0.185, 0.19], power: 1.9, sun: [0.24, 0.3, 0.41], disc: [0.03, 0.032, 0.034], haze: [0.022, 0.0275, 0.042], glare: [0.006, 0.007, 0.009],
  thick: 0.0013, exposure: 2.3, day: 0.05, street: 1, beams: 1, under: 1,
};
/** Closed cloud: how bright, in which colour, and how the haze compares with it. */
const CLOUD: Record<Exclude<WeatherKind, 'clear'>, { tint: RGB; haze: RGB; exposure: number; day: number }> = {
  rain: { tint: [0.92, 0.97, 1.02], haze: [0.3, 0.32, 0.345], exposure: 1.95, day: 0.42 },
  hail: { tint: [0.6, 0.66, 0.68], haze: [0.2, 0.222, 0.23], exposure: 2.2, day: 0.3 },
  snow: { tint: [1.5, 1.55, 1.62], haze: [0.5, 0.52, 0.55], exposure: 1.6, day: 0.55 },
  blizzard: { tint: [1.55, 1.62, 1.7], haze: [0.56, 0.585, 0.62], exposure: 1.5, day: 0.55 },
};

/** The light for a weather. Weak graphics chips do without moonlight, which saves them its shadows. */
export function lookOf(w: Weather, simple: boolean): Look {
  if (w.kind === 'clear') {
    if (!w.night) return CLEAR;
    return simple ? { ...NIGHT, sun: NONE, tint: times(NIGHT.tint, 1.25) } : NIGHT;
  }
  const c = CLOUD[w.kind], thick = 3 / w.sight, white = w.snow > 0;
  const day: Look = { sky: 'sky_grey.jpg', tint: c.tint, power: 1, sun: NONE, disc: NONE, haze: c.haze, glare: NONE, thick, exposure: c.exposure, day: c.day, street: 0, beams: 0.22, under: 1 };
  if (!w.night) return day;
  // The lamps of the road light the clouds and whatever falls from below. Snow throws more of it back.
  const glow: RGB = white ? [0.036, 0.031, 0.028] : [0.019, 0.0178, 0.0182];
  return { ...day, tint: white ? [0.075, 0.069, 0.066] : [0.036, 0.036, 0.039], haze: glow, thick: thick * 0.8, exposure: NIGHT.exposure, day: white ? 0.035 : 0.022, street: 1, beams: 1 };
}
