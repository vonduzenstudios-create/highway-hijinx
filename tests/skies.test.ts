import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { mulberry } from '../src/core/context';
import { FORECASTS, weatherOf, type Forecast } from '../src/core/weather';
import { AIR, air } from '../src/weather/air';
import { LAMP_ROW } from '../src/weather/lampGlsl';
import { Lamps } from '../src/weather/lamps';
import { lookOf } from '../src/weather/looks';
import * as noise from '../src/weather/noise';
import { loudness } from '../src/weather/sound';
import { SPECS } from '../src/vehicles/spec';
import { Vehicle } from '../src/vehicles/vehicle';

const all = Object.keys(FORECASTS) as Forecast[];

describe('what weather looks and sounds like', () => {
  it('lights every weather, with lamps at night only', () => {
    for (const f of all) for (const low of [false, true]) {
      const w = weatherOf(...FORECASTS[f]), l = lookOf(w, low);
      expect(l.street > 0).toBe(w.night); expect(l.day).toBeLessThanOrEqual(1);
      for (const n of [...l.tint, ...l.sun, ...l.haze, l.thick, l.exposure]) expect(Number.isFinite(n) && n >= 0).toBe(true);
      // The haze is as thick as drivers are told that they can see.
      if (w.kind !== 'clear' && !w.night) expect(l.thick * w.sight).toBeCloseTo(3);
    }
    expect(lookOf(weatherOf('clear', true), true).sun[0]).toBe(0);
  });
  it('lists the lamps of a car in the slices in front of it', () => {
    const lamps = new Lamps(), v = new Vehicle(SPECS[0], 0), eye = new Vector3(0, 7, 0), d = lamps.texture.image.data as unknown as Float32Array;
    v.slot = 0; v.place(-7, 0, 0, 0); air[AIR.beams] = 1;
    lamps.update([v], eye, 0);
    const lit = (z: number, side: number) => { const row = Math.floor((z - air[AIR.from]) / 6) * 2 + side; return d[row * LAMP_ROW * 4 + 3] !== 0; };
    expect(lit(20, 0)).toBe(true); expect(lit(-40, 0)).toBe(false);
    lamps.update([], eye, 0); expect(lit(20, 0)).toBe(false);
    air[AIR.beams] = 0;
  });
  it('is silent on a clear day, drums on a roof only in rain, and stops drumming under the bridge', () => {
    expect(Math.max(...Object.values(loudness(weatherOf(), false, false)))).toBe(0);
    const w = weatherOf('rain');
    expect(loudness(w, false, false).roof).toBe(0); expect(loudness(w, true, false).roof).toBeGreaterThan(0); expect(loudness(w, true, true).roof).toBe(0);
    expect(loudness(weatherOf('blizzard'), false, false).wind).toBeGreaterThan(loudness(weatherOf('blizzard'), true, false).wind);
  });
  it('makes loops that hold no broken samples', () => {
    for (const make of Object.values(noise)) { const x = make(mulberry(2)); let top = 0; for (const s of x) top = Math.max(top, Number.isFinite(s) ? Math.abs(s) : 99); expect(top).toBeGreaterThan(0.5); expect(top).toBeLessThanOrEqual(1); }
  });
});
