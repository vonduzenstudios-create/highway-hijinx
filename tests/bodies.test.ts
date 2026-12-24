import { describe, expect, it } from 'vitest';
import { LODS, SHADE } from '../src/vehicles/bodyMesh';
import { border, skin } from '../src/vehicles/mesher';
import { shapeFor } from '../src/vehicles/shape';
import { SPECS } from '../src/vehicles/spec';

describe('car bodies', () => {
  it('have no holes at any level of detail', () => {
    for (const s of SPECS) for (const { cell } of [...LODS, SHADE]) expect(border(skin(shapeFor(s), cell)).length, `${s.id} at ${cell} m`).toBe(0);
  }, 30000);
});
