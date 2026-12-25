import { Matrix4, type Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { atDesk, CHEER, collect, dismount, DIVE, ride, ROOM_FRAME, sleep, under, WAKE } from '../src/home/acting';
import { Bike } from '../src/home/bike';
import { clothHeight, drape, SHEET } from '../src/home/blanket';
import { boxesFor, pile } from '../src/home/parcels';
import { BED, FLOOR } from '../src/home/room';
import { CATALOG } from '../src/throwing/catalog';
import { Runner } from '../src/round/runner';
import { Stance } from '../src/round/stance';
import { terrainHeight } from '../src/world/woods';
import { HOUSE, inYard, YARD } from '../src/world/yard';

/** Plays a pose through his body and hands over where every joint is, step by step. */
function act(seconds: number, pose: (t: number, s: Stance) => void, look: (joint: (n: string) => Vector3, t: number) => void): void {
  const r = new Runner(() => 0), s = new Stance(); r.hold = s; r.held = 1;
  for (let t = 0; t <= seconds; t += 1 / 30) { pose(t, s); r.update(1 / 30); look((n) => (r.joints as Record<string, { p: Vector3 }>)[n].p, t); }
}
const NAMES = ['pelvis', 'chest', 'head', 'footL', 'footR', 'handL', 'handR'];

describe('his evening', () => {
  const bike = new Bike(); bike.group.updateMatrixWorld(true);
  const moves: [string, number, number, (t: number, s: Stance) => void][] = [
    ['shopping', 2, FLOOR, (t, s) => { atDesk(Math.sin(t * 3), Math.cos(t * 2), t % 1 > 0.9 ? 1 : 0, t / 2, t, s); }],
    ['cheering', 1.5, FLOOR, (t, s) => { CHEER.at(t, ROOM_FRAME, s); }], ['diving', 3.4, FLOOR, (t, s) => { DIVE.at(t, ROOM_FRAME, s); }],
    ['sleeping', 1, FLOOR, (t, s) => { sleep(t, s); }], ['waking', 2.6, FLOOR, (t, s) => { WAKE.at(t, ROOM_FRAME, s); }],
    ['his parcels', 4.4, 0, (t, s) => { collect(0.18, 0.6).at(t, new Matrix4(), s); }], ['riding', 1, 0, (_t, s) => { ride(bike, s, 0, 1); }],
    ['getting off', 2, 0, (t, s) => { dismount(2.15, 1.9, 0.148).at(t, new Matrix4(), s); }],
  ];
  it.each(moves)('keeps him in one piece and above the floor: %s', (_name, seconds, floor, pose) => {
    act(seconds, pose, (j) => {
      for (const n of NAMES) { const p = j(n); expect(Number.isFinite(p.x + p.y + p.z)).toBe(true); expect(p.y).toBeGreaterThan(floor - 0.02); }
      expect(j('head').distanceTo(j('pelvis'))).toBeGreaterThan(0.35);
      expect(j('head').distanceTo(j('pelvis'))).toBeLessThan(0.95);
    });
  });
  it('ends the dive on the bed, and sleeps with his head on the pillow side', () => {
    act(3.4, (t, s) => { DIVE.at(t, ROOM_FRAME, s); }, (j, t) => {
      if (t < 2.8) return;
      expect(Math.abs(j('pelvis').x - BED.x)).toBeLessThan(0.3); expect(Math.abs(j('pelvis').z - BED.z)).toBeLessThan(0.3);
      expect(j('pelvis').y - FLOOR).toBeGreaterThan(BED.y);
    });
    act(0.5, (_t, s) => { sleep(0, s); }, (j) => { expect(j('head').x - j('pelvis').x).toBeGreaterThan(0.4); });
  });
  it('lays the blanket over him, not through him', () => {
    act(0.3, (_t, s) => { sleep(0.5, s); }, (j) => {
      const lumps = under((n) => j(n), 0);
      for (const n of ['pelvis', 'shinL', 'shinR']) { const p = j(n); expect(clothHeight(p.x, p.z, lumps, 0)).toBeGreaterThan(p.y - FLOOR + 0.03); }
      const { pos, idx } = drape(lumps, 2.3, 0.02);
      expect(pos.every(Number.isFinite)).toBe(true); expect(Math.max(...idx)).toBeLessThan(pos.length / 3);
    });
    expect(clothHeight(1.5, -1, [], 0)).toBeLessThan(SHEET.y + 0.05);
  });
});

describe('the parcels', () => {
  it('has a box for everything in the store, none too big for the door', () => {
    for (const d of CATALOG) for (const b of boxesFor([{ id: d.id, count: 1 }])) { expect(Math.min(b.w, b.h, b.d)).toBeGreaterThan(0.1); expect(Math.max(b.w, b.h, b.d)).toBeLessThan(0.9); }
  });
  it('stacks them without gaps, however much he bought', () => {
    const boxes = boxesFor(CATALOG.map((d) => ({ id: d.id, count: 9 }))), at = pile(boxes, [{ x: 0, z: 0 }, { x: 1, z: 0 }]);
    expect(boxes.length).toBeLessThan(12);
    const low = at.map((p, i) => p.y - boxes[i].h / 2);
    expect(Math.min(...low)).toBeCloseTo(0);
    for (const [i, y] of low.entries()) if (y > 1e-6) expect(at.some((p, k) => k !== i && Math.abs(p.x - at[i].x) < 0.3 && Math.abs(p.y + boxes[k].h / 2 - y) < 1e-6)).toBe(true);
  });
  it('copes with an empty cart and things that no longer exist', () => { expect(boxesFor([])).toEqual([]); expect(boxesFor([{ id: 'no-such-thing', count: 1 }]).length).toBeLessThan(2); });
});

describe('his house', () => {
  it('stands on level ground in a clearing that ends well before the highway', () => {
    for (const x of [HOUSE.x0, HOUSE.x1]) for (const z of [HOUSE.z0, HOUSE.z1]) expect(terrainHeight(x, z)).toBeCloseTo(YARD.y, 2);
    for (let z = -60; z < 60; z += 3) expect(inYard(-45, z)).toBe(0);
  });
});
