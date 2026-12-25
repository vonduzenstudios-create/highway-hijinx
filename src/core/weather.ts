import { INNER_EDGE, LANE_WIDTH, LANES } from '../world/road';

export type WeatherKind = 'clear' | 'rain' | 'hail' | 'snow' | 'blizzard';

/**
 * What the sky is doing: one object for the whole game, `ctx.weather`. It holds still during a round. Only whoever
 * chooses the weather writes to it, through `Game.forecast`; picture, sound, tyres and drivers all read it.
 */
export interface Weather {
  /** 'snow' is the light one. */
  kind: WeatherKind;
  /** Goes with any kind. */
  night: boolean;
  /** How hard each of them falls, 0 to 1. */
  rain: number; hail: number; snow: number;
  /** Water on the road, 0 to 1. */
  wet: number;
  /** How white the road is between the wheel tracks, with snow or hailstones, 0 to 1. See `coverAt()`. */
  cover: number;
  /** Metres per second. */
  readonly wind: { x: number; z: number };
  /** Metres at which a dark car just disappears in the haze. Darkness is not in it: ask `night`. */
  sight: number;
}

type Numbers = Omit<Weather, 'kind' | 'night'>;

/** Typical values. The wind blows a little up the road and across it. */
const TYPICAL: Record<WeatherKind, Numbers> = {
  clear: { rain: 0, hail: 0, snow: 0, wet: 0, cover: 0, sight: Infinity, wind: { x: 0.5, z: -0.3 } },
  rain: { rain: 1, hail: 0, snow: 0, wet: 1, cover: 0, sight: 400, wind: { x: 3.4, z: -2.6 } },
  hail: { rain: 0.4, hail: 1, snow: 0, wet: 0.8, cover: 0.45, sight: 300, wind: { x: 2.6, z: -2 } },
  snow: { rain: 0, hail: 0, snow: 0.3, wet: 0.3, cover: 0.35, sight: 450, wind: { x: 1.2, z: -0.8 } },
  blizzard: { rain: 0, hail: 0, snow: 1, wet: 0, cover: 1, sight: 90, wind: { x: 13, z: -9 } },
};

/** Changes a weather in place to the typical values of a kind. */
/** Degrees Fahrenheit, by day and at night. */
export const WARMTH: Record<WeatherKind, readonly [number, number]> = { clear: [72, 61], rain: [56, 50], hail: [51, 46], snow: [31, 27], blizzard: [14, 6] };

export function setWeather(w: Weather, kind: WeatherKind, night = false): Weather {
  const { wind, ...rest } = TYPICAL[kind];
  Object.assign(w, rest, { kind, night });
  Object.assign(w.wind, wind);
  return w;
}

/** A new weather of its own, a clear day unless told. */
export const weatherOf = (kind: WeatherKind = 'clear', night = false): Weather => setWeather({ wind: { x: 0, z: 0 } } as Weather, kind, night);

/** Metres from the middle of a lane to its wheel tracks, and how wide one fades out. */
export const TRACK = 0.78, TRACK_FADE = 0.42;

/** Snow or hail lying at `x` across the road, 0 to 1: least in the two wheel tracks of each lane, most beside the lanes. The road's shader draws the same. */
export function coverAt(w: Weather, x: number): number {
  const l = (Math.abs(x) - INNER_EDGE) / LANE_WIDTH;
  if (l < 0 || l > LANES) return Math.min(1, w.cover * 1.6);
  const d = (Math.abs(l - Math.floor(l) - 0.5) * LANE_WIDTH - TRACK) / TRACK_FADE, rut = Math.max(0, 1 - d * d) ** 2;
  return w.cover * (1 - rut * (1 - 0.8 * w.cover));
}

/** What can be asked for by name: in the page address, and in the menu. */
export type Forecast = 'clear' | 'night' | 'rain' | 'night-rain' | 'hail' | 'night-hail' | 'snow' | 'night-snow' | 'blizzard' | 'night-blizzard';
export const FORECASTS: Record<Forecast, readonly [WeatherKind, boolean]> = {
  clear: ['clear', false], night: ['clear', true], rain: ['rain', false], 'night-rain': ['rain', true], hail: ['hail', false], 'night-hail': ['hail', true],
  snow: ['snow', false], 'night-snow': ['snow', true], blizzard: ['blizzard', false], 'night-blizzard': ['blizzard', true],
};
export const isForecast = (s: unknown): s is Forecast => typeof s === 'string' && Object.hasOwn(FORECASTS, s);

/** How often each comes up when nobody chooses, by the pound. */
const ODDS: [Forecast, number][] = [
  ['clear', 26], ['night', 16], ['rain', 13], ['night-rain', 13], ['hail', 9], ['snow', 9], ['night-snow', 5], ['blizzard', 9],
];

/** The weather of the next round. The first round is a clear day, and none comes twice in a row. */
export function nextForecast(random: () => number, last: Forecast | null): Forecast {
  if (last === null) return 'clear';
  const list = ODDS.filter(([f]) => f !== last);
  let at = random() * list.reduce((s, [, n]) => s + n, 0);
  for (const [f, n] of list) if ((at -= n) < 0) return f;
  return list[0][0];
}
