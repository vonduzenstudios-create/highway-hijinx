import { describe, expect, it } from 'vitest';
import { Builder } from '../src/vehicles/bodyMesh';
import { furnish } from '../src/vehicles/cabin';
import { mirrorPlan } from '../src/vehicles/mirrorPlan';
import { shapeFor } from '../src/vehicles/shape';
import { EYE, POLICE, SPECS, type VehicleSpec } from '../src/vehicles/spec';

type V3 = number[];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const eyeOf = (s: VehicleSpec) => s.seat.map((v, i) => v + EYE[i]);
const all = [...SPECS, POLICE];

describe('mirrors', () => {
  it('show the driver the road behind', () => {
    for (const s of all) for (const m of mirrorPlan(s)) {
      const l = eyeOf(s).map((v, i) => v - m.at[i]), far = Math.hypot(...l), to = l.map((v) => v / far), k = 2 * dot(to, m.n);
      expect(dot(to, m.n), `${s.id} ${m.part} faces the driver`).toBeGreaterThan(0.5);
      // Where the light the driver sees comes from: nearly level and nearly straight back.
      const way = m.n.map((n, i) => k * n - to[i]);
      expect(way[2], `${s.id} ${m.part}`).toBeLessThan(-0.95);
      expect(Math.abs(way[1]), `${s.id} ${m.part}`).toBeLessThan(0.12);
      for (const [a, b] of [[m.right, m.up], [m.right, m.n], [m.up, m.n]]) expect(dot(a, b)).toBeCloseTo(0, 6);
    }
  });

  it('keep the inside mirror in the cabin and the others outside', () => {
    for (const s of all) {
      const sh = shapeFor(s), [inside, ...doors] = mirrorPlan(s);
      for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const q = [0, 1, 2].map((i) => inside.at[i] + (inside.right[i] * a * inside.w + inside.up[i] * b * inside.h) / 2);
        expect(sh.at(q[0], q[1], q[2]), s.id).toBeLessThan(0);
      }
      for (const m of doors) expect(sh.at(m.at[0], m.at[1], m.at[2]), `${s.id} ${m.part}`).toBeGreaterThan(0);
    }
  });
});

describe('interiors', () => {
  it('are whole, light enough, and stay inside the car', () => {
    for (const s of SPECS) {
      const b = new Builder(), sh = shapeFor(s);
      furnish(b, s);
      expect([...b.pos, ...b.nor, ...b.info].every(Number.isFinite), s.id).toBe(true);
      expect(Math.max(...b.idx.slice(0, 50000)), s.id).toBeLessThan(b.pos.length / 3);
      expect(b.idx.length / 3, s.id).toBeLessThan(45000);
      let out = -1;
      for (let i = 0; i < b.pos.length; i += 3) out = Math.max(out, sh.at(b.pos[i], b.pos[i + 1], b.pos[i + 2]));
      expect(out, `${s.id}: metres that something pokes through the body`).toBeLessThan(0);
    }
  });
});
