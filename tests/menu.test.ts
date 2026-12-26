import { describe, expect, it } from 'vitest';
import { builtIn, cardName, levelFor } from '../src/graphics/quality';
import { Gauge } from '../src/menu/gauge';
import { Pace } from '../src/menu/pace';
import { parse } from '../src/menu/settings';

describe('frame rate cap', () => {
  const drawn = (fps: number, hz: number, slip = 0) => {
    const p = new Pace(fps); let n = 0;
    for (let i = 0; i < hz * 10; i++) if (p.ready((i * 1000) / hz + (i % 2 ? slip : -slip))) n++;
    return n / 10;
  };
  it('holds 30 and 60 on any screen', () => {
    for (const hz of [60, 75, 120, 144, 165]) {
      expect(drawn(30, hz, 0.8)).toBeCloseTo(30, 0);
      expect(drawn(60, hz, 0.8)).toBeCloseTo(60, 0);
      expect(drawn(0, hz)).toBe(hz);
    }
  });
  it('draws at once after a long pause, and only one frame', () => {
    const p = new Pace(30);
    p.ready(0);
    expect([60000, 60010, 60033.4].map((t) => p.ready(t))).toEqual([true, false, true]);
  });
  it('rests between frames without missing one', () => {
    for (const hz of [60, 144, 300]) {
      const p = new Pace(30); let t = 0, n = 0, calls = 0;
      while (t < 10000) {
        t = Math.ceil((t + 1e-6) / (1000 / hz)) * (1000 / hz); calls++;
        if (p.ready(t)) { n++; t += 6; }
        t += p.rest(t) + 3; // timers are late
      }
      expect(n / 10, `${hz} Hz`).toBeCloseTo(30, 0);
      expect(calls / n, `${hz} Hz`).toBeLessThan(4.5);
    }
    expect(new Pace(0).rest(5)).toBe(0);
  });
});

describe('frame rate display', () => {
  it('tells when the chips are slower than they were', () => {
    let t = 0, took = 0.2, calls = 0;
    const g = new Gauge(() => (calls++ % 2 ? (t += took) : t)), r = { fps: 30, size: { w: 800, h: 500 }, level: 'low', card: 'ANGLE (AMD, AMD Radeon RX 6800M (0x000073DF) Direct3D11 vs_5_0 ps_5_0, D3D11)', game: 14, sending: 5, work: 4 };
    for (let i = 0; i < 6; i++) g.read(r);
    took = 0.8;
    for (let i = 0; i < 6; i++) g.read({ ...r, work: 20 });
    expect(g.read({ ...r, fps: 12, work: 20 })).toBe('12 fps, low, 800 x 500\ngame 9.0 ms, drawing 5.0 ms\ngraphics chip 20 ms (24% busy), at best 4.0 ms\nprocessor at 25% of its best speed\nAMD Radeon RX 6800M');
  });
});

describe('graphics level for a card', () => {
  const card = (name: string) => levelFor(`ANGLE (Vendor, ${name} (0x00001638) Direct3D11 vs_5_0 ps_5_0, D3D11)`);
  it('starts chips built into the processor, and unknown ones, on low', () => {
    for (const n of ['AMD Radeon(TM) Graphics', 'AMD Radeon Graphics', 'AMD Radeon RX Vega 11 Graphics', 'AMD Radeon 780M Graphics', 'Intel(R) Iris(R) Xe Graphics', 'Intel(R) Arc(TM) 140V GPU', 'SwiftShader', 'NVIDIA GeForce MX450'])
      expect(card(n), n).toBe('low');
    expect(levelFor('')).toBe('low');
  });
  it('gives real cards more', () => {
    for (const n of ['NVIDIA GeForce RTX 3060', 'AMD Radeon RX 6700 XT']) expect(card(n), n).toBe('high');
    for (const n of ['NVIDIA GeForce RTX 3060 Laptop GPU', 'AMD Radeon RX 6600M', 'NVIDIA GeForce GTX 1660', 'Intel(R) Arc(TM) A770 Graphics', 'Apple M2']) expect(card(n), n).toBe('medium');
  });
});

it('tells a chip in the processor from a card of its own', () => {
  const full = (n: string) => `ANGLE (Vendor, ${n} (0x00001638) Direct3D11 vs_5_0 ps_5_0, D3D11)`;
  for (const n of ['AMD Radeon(TM) Graphics', 'AMD Radeon(TM) Vega 8 Graphics', 'AMD Radeon RX Vega 11 Graphics', 'AMD Radeon 780M Graphics', 'AMD Radeon(TM) 610M', 'Intel(R) UHD Graphics 620', 'Intel(R) Arc(TM) 140V GPU'])
    expect(builtIn(full(n)), n).toBe(true);
  for (const n of ['NVIDIA GeForce RTX 3060 Laptop GPU', 'NVIDIA GeForce GTX 1650', 'AMD Radeon RX 6600M', 'AMD Radeon RX 580 Series', 'Intel(R) Arc(TM) A770 Graphics']) expect(builtIn(full(n)), n).toBe(false);
  expect(cardName(full('AMD Radeon(TM) Graphics'))).toBe('AMD Radeon Graphics');
  expect(cardName('ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)')).toContain('Apple M2');
  expect(cardName('')).toBe('');
});

it('keeps only sensible saved settings', () => {
  expect(parse('{"level":"low","fps":30,"meter":true,"free":false}')).toEqual({ level: 'low', fps: 30, meter: true, free: false });
  expect(parse('{"level":"ultra","fps":7}')).toEqual({});
  for (const t of [null, '', '5', 'null', '{']) expect(parse(t)).toEqual({});
});
