import { afterEach, describe, expect, it } from 'vitest';
import { Reports } from '../src/drive/reports';
import { chart, distance } from '../src/vehicles/gps';
import { bending, curvature } from '../src/world/bend';
import { laneX } from '../src/world/road';

describe('the map in the dashboard', () => {
  afterEach(() => { bending.amount = 0; });

  it('has the road ahead pointing up, whichever way one drives', () => {
    for (const dir of [1, -1] as const) {
      const x = laneX(1, dir), on = chart({ x, z: 40, dir }), [x0, y0] = on(x, 40), [x1, y1] = on(x, 40 + dir * 300);
      expect(x0).toBeCloseTo(256); expect(x1).toBeCloseTo(256);
      expect(y1).toBeLessThan(y0 - 60);
      // The lane beside the middle of the highway is on the left.
      expect(on(laneX(0, dir), 40)[0]).toBeLessThan(x0);
    }
  });

  it('shows the bends the driver sees', () => {
    bending.amount = 1;
    for (const dir of [1, -1] as const) for (let z = -900; z < 900; z += 90) {
      const c = curvature(z + dir * 60);
      if (Math.abs(c) < 6e-4) continue;
      // Toward +x is left for whoever drives toward +z.
      const across = chart({ x: 0, z, dir })(0, z + dir * 120)[0] - 256;
      expect(Math.sign(across), `at ${z}, ${dir}`).toBe(-Math.sign(c) * dir);
    }
  });

  it('tells distances like a GPS', () => {
    expect([19000, 8000, 250, 97, 3].map(distance)).toEqual(['11.8 mi', '5.0 mi', '800 ft', '300 ft', '50 ft']);
  });
});

describe('police reports', () => {
  it('count down to where the police wait, once', () => {
    const r = new Reports(); let news = 0; const seen: number[] = [];
    r.begin(260);
    for (let gone = 0; gone < 400; gone += 5) { if (r.step(0.2, gone, false, null)) news++; if (r.ahead !== null) seen.push(r.ahead); }
    expect(news).toBe(1);
    expect(seen[0]).toBeGreaterThan(200); expect(seen.at(-1)).toBeLessThan(10);
    expect(seen.every((m, i) => !i || m < seen[i - 1])).toBe(true);
    expect(r.ahead).toBeNull();
  });

  it('say nothing without a report', () => {
    const r = new Reports();
    r.begin(null);
    for (let gone = 0; gone < 900; gone += 5) expect(r.step(0.2, gone, false, null)).toBe(false);
  });

  it('warn of a patrol car that got in front, but do not nag', () => {
    const r = new Reports(); let news = 0, up = 0;
    r.begin(260);
    for (let t = 0; t < 60; t += 0.1) { if (r.step(0.1, 300 + t * 30, true, 60)) news++; if (r.ahead !== null) up += 0.1; }
    expect(news).toBeGreaterThan(1); expect(news).toBeLessThan(4);
    expect(up).toBeLessThan(30);
  });
});
