import { BatchedMesh, Mesh, Scene, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { mulberry } from '../src/core/context';
import { CATALOG } from '../src/throwing/catalog';
import { fracture } from '../src/throwing/fracture';
import { Rubble } from '../src/throwing/rubble';
import { ItemSystem } from '../src/throwing/items';
import { model, wholeModel } from '../src/throwing/stock';

const meshes = (o: { traverse(f: (c: object) => void): void }) => { let n = 0; o.traverse((c) => { if ((c as Mesh).isMesh) n++; }); return n; };

describe('drawing junk cheaply', () => {
  it('joins an item into few meshes and keeps the parts that come off', () => {
    for (const d of CATALOG) {
      const o = model(d);
      expect(meshes(o), d.id).toBeLessThanOrEqual(10);
      for (const s of d.sheds ?? []) expect(o.getObjectByName(s.part), `${d.id} ${s.part}`).toBeDefined();
    }
  });
  it('draws any number of pieces in a call per material, and lets go of removed ones', () => {
    const scene = new Scene(), rubble = new Rubble(scene), d = CATALOG.find((c) => c.id === 'toilet')!, cut = fracture(wholeModel(d), 10, d.breaks!.inside(), mulberry(3));
    const lots = Array.from({ length: 12 }, () => cut.map((p) => p.object.clone())).flat();
    for (const o of lots) { rubble.adopt(o); scene.add(o); }
    rubble.sync();
    expect(lots.length).toBeGreaterThan(60);
    expect(meshes(scene)).toBeLessThanOrEqual(4);
    for (const o of lots) scene.remove(o);
    rubble.sync();
    expect(scene.children.every((c) => !c.visible)).toBe(true);
    scene.add(lots[0]); rubble.sync(); // put back, as a replay does
    expect(scene.children.some((c) => (c as Mesh).isMesh && c.visible)).toBe(true);
  });
  it('cuts everything up before the game starts, so that nothing has to be cut when it breaks', () => {
    const items = new ItemSystem(), random = vi.fn(mulberry(4)), defs = CATALOG.filter((c) => c.breaks), all = items.samples(defs), looks = new Set<object>();
    // One batch for each material that can lie about in pieces, which is what its shader has to be made for.
    all.traverse((o) => { if (o instanceof BatchedMesh) { expect(looks.has(o.material)).toBe(false); looks.add(o.material); } });
    expect(looks.size).toBeGreaterThan(defs.length);
    const pieces = (items as unknown as { pieces(r: () => number, d: object): { centre: Vector3 }[] }).pieces.bind(items);
    for (const d of defs) { random.mockClear(); expect(pieces(random, d).length, d.id).toBeGreaterThan(1); expect(random, d.id).toHaveBeenCalledTimes(1); }
  });
});
