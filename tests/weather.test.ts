import { describe, expect, it } from 'vitest';
import { mulberry } from '../src/core/context';
import { coverAt, FORECASTS, isForecast, nextForecast, setWeather, TRACK, weatherOf, type Forecast } from '../src/core/weather';
import { parse } from '../src/menu/settings';
import { INNER_EDGE, LANE_WIDTH, OUTER_EDGE } from '../src/world/road';

describe('weather', () => {
  it('starts with a clear day, then shows everything, and nothing twice in a row', () => {
    const r = mulberry(3), seen = new Set<Forecast>(); let last: Forecast | null = null;
    expect(nextForecast(r, null)).toBe('clear');
    for (let i = 0; i < 300; i++) { const f = nextForecast(r, last ?? 'clear'); expect(f).not.toBe(last ?? 'clear'); seen.add(f); last = f; }
    for (const f of ['clear', 'night', 'rain', 'hail', 'snow', 'blizzard'] as const) expect(seen).toContain(f);
  });
  it('changes in place and leaves nothing of the last one', () => {
    const w = weatherOf('blizzard', true), { wind } = w;
    setWeather(w, 'clear');
    expect(w).toEqual(weatherOf()); expect(w.wind).toBe(wind);
  });
  it('lies thinnest in the wheel tracks and thickest beside the lanes', () => {
    const w = weatherOf('snow'), middle = INNER_EDGE + LANE_WIDTH / 2;
    expect(coverAt(w, middle)).toBeCloseTo(w.cover); expect(coverAt(w, -middle)).toBeCloseTo(w.cover);
    expect(coverAt(w, middle + TRACK)).toBeCloseTo(0.8 * w.cover ** 2); expect(coverAt(w, OUTER_EDGE + 1)).toBeCloseTo(w.cover * 1.6);
    expect(coverAt(weatherOf('blizzard'), 0)).toBe(1);
  });
  it('knows its names', () => {
    for (const f of Object.keys(FORECASTS)) expect(parse(`{"weather":"${f}"}`)).toEqual({ weather: f });
    expect(isForecast('toString')).toBe(false); expect(parse('{"weather":"frogs"}')).toEqual({});
  });
});
