import { describe, expect, it } from 'vitest';
import { latticeFor } from '../src/vehicles/lattice';
import { buildBody, LODS } from '../src/vehicles/bodyMesh';
import { fitted, strobe } from '../src/vehicles/policeCar';
import { Mat } from '../src/vehicles/shape';
import { POLICE, SPECS } from '../src/vehicles/spec';

describe('patrol car', () => {
  it('has the structure of the sedan and never turns up in normal traffic', () => {
    expect(latticeFor(POLICE)).toBe(latticeFor(SPECS[0]));
    expect(SPECS).not.toContain(POLICE);
  });

  it('gets its fittings in front of the hidden engine bay, with every index valid', () => {
    for (const lod of [1, 3]) {
      const plain = buildBody(SPECS[0], LODS[lod]), out = fitted(plain, POLICE, lod), I = out.shell.index!, info = out.shell.attributes.aInfo;
      expect(out.covered - plain.covered).toBe(I.count - plain.shell.index!.count);
      let beacon = 0;
      for (let i = 0; i < I.count; i++) {
        expect(I.getX(i)).toBeLessThan(info.count);
        if (i < out.covered && info.getY(I.getX(i)) === Mat.beacon) beacon++;
      }
      expect(beacon).toBeGreaterThan(30);
    }
  });

  it('flashes one side at a time', () => {
    let left = 0, right = 0;
    for (let t = 0; t < 3; t += 1 / 60) {
      const a = strobe(t, 3, 0), b = strobe(t, 3, 1);
      expect(a === 1 && b === 1).toBe(false);
      left += +(a === 1); right += +(b === 1);
    }
    expect(left).toBeGreaterThan(30); expect(right).toBeGreaterThan(30);
  });
});
