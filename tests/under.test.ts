import { describe, expect, it } from 'vitest';
import { Builder, buildBody, LODS } from '../src/vehicles/bodyMesh';
import { shapeFor } from '../src/vehicles/shape';
import { SPECS } from '../src/vehicles/spec';
import { loft, under } from '../src/vehicles/under';
import type { Tris } from '../src/vehicles/mesher';

/** How far each triangle's winding agrees with the normals at its corners, at worst. */
function facing(t: Tris): number {
  let worst = 1;
  for (let i = 0; i < t.length; i += 3) {
    const [a, b, c] = [t[i], t[i + 1], t[i + 2]], u = [b.x - a.x, b.y - a.y, b.z - a.z], v = [c.x - a.x, c.y - a.y, c.z - a.z];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(n[0], n[1], n[2]);
    if (l < 1e-9) continue;
    worst = Math.min(worst, ((a.nx + b.nx + c.nx) * n[0] + (a.ny + b.ny + c.ny) * n[1] + (a.nz + b.nz + c.nz) * n[2]) / 3 / l);
  }
  return worst;
}

describe('undersides', () => {
  it('are made of solids that face outward, whichever way they run', () => {
    for (const to of [[0, 0, 1], [0, 0, -1], [1, 0, 0], [-1, 0.1, 0], [0, 1, 0], [0, -1, 0]]) for (const square of [2, 8])
      expect(facing(loft([[0, 0, 0, 0.1, 0.05], [to[0], to[1], to[2], 0.1, 0.05]], 8, square)), `${to}`).toBeGreaterThan(0.2);
  });

  it('are whole, light, and hang neither on the road nor beside the car', () => {
    for (const s of SPECS) for (const [lod, most] of [[0, 14000], [1, 3500], [2, 1000]]) {
      const b = new Builder(), name = `${s.id}, level ${lod}`;
      under(b, shapeFor(s), lod);
      expect([...b.pos, ...b.nor, ...b.info].every(Number.isFinite), name).toBe(true);
      expect(b.idx.length / 3, name).toBeLessThan(most);
      let low = 1, wide = 0;
      for (let i = 0; i < b.pos.length; i += 3) { low = Math.min(low, b.pos[i + 1]); wide = Math.max(wide, Math.abs(b.pos[i])); }
      expect(low, `${name}: height above the road`).toBeGreaterThan(s.clearance - 0.06);
      expect(wide, name).toBeLessThan(s.width / 2 - 0.1);
    }
  });

  it('cost cars that nothing has happened to nothing', () => {
    const s = SPECS[0], { shell, belly, covered } = buildBody(s, LODS[1]), b = new Builder();
    under(b, shapeFor(s), 1);
    expect(belly).toBeGreaterThan(0);
    expect(shell.index!.count - covered).toBe(b.idx.length);
  });
});
