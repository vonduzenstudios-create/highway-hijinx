import { describe, expect, it } from 'vitest';
import { groundHeight, RAIL_X } from '../src/world/road';
import { growTree, KINDS } from '../src/world/treeGen';
import { terrainHeight } from '../src/world/woods';

describe('scenery', () => {
  it('draws the ground where physics has it', () => {
    for (let x = RAIL_X; x < 110; x += 1.7) for (let z = -300; z < 220; z += 7.3)
      for (const s of [-1, 1]) expect(Math.abs(terrainHeight(s * x, z) - groundHeight(s * x, z))).toBeLessThan(0.3);
  });

  it('grows the same finite tree every time', () => {
    for (const k of KINDS) {
      const a = growTree(k), b = growTree(k), p = a.leaves.attributes.position.array;
      expect(p).toEqual(b.leaves.attributes.position.array);
      expect(p.every(Number.isFinite)).toBe(true);
      expect(a.height).toBeGreaterThan(9); expect(a.height).toBeLessThan(20);
      expect((a.leaves.index!.count + a.wood.index!.count) / 3).toBeLessThan(9500);
    }
  });
});
