import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { EventBus } from '../src/core/events';
import { mulberry, type GameContext } from '../src/core/context';
import { H, PhysicsWorld } from '../src/physics/world';
import { splitParts } from '../src/throwing/fracture';
import { Item } from '../src/throwing/item';
import { LOOT } from '../src/throwing/loot';
import { wholeModel } from '../src/throwing/stock';
import { lob, stash, WindowThrower } from '../src/throwing/window';
import { SPECS } from '../src/vehicles/spec';
import { Vehicle } from '../src/vehicles/vehicle';

/** The getaway car with a police car `behind` metres back, both at speed. Only what throwing needs. */
function chase(spec: number, behind: number, seed = 1) {
  const physics = new PhysicsWorld(), car = new Vehicle(SPECS[spec], 0), cop = new Vehicle(SPECS[0], 1), items: Item[] = [];
  car.place(-6, 0, 0, 30); cop.place(-6, -behind, 0, 31);
  Object.assign(cop, { police: { lights: true, siren: 2 } });
  for (const v of [car, cop]) physics.add(v.body);
  const ctx = { vehicles: [car, cop], items, events: new EventBus(), random: mulberry(seed), time: 0, physics } as unknown as GameContext;
  const store = {
    spawn(_c: GameContext, def: Item['def'], p: Vector3, q: Quaternion, v: Vector3, s: Vector3) { const i = new Item(def); i.launch(p, q, v, s); items.push(i); physics.add(i.body); return i; },
    remove(_c: GameContext, i: Item) { items.splice(items.indexOf(i), 1); physics.remove(i.body); },
  };
  const hand = new WindowThrower(store as never);
  hand.enter(ctx, car);
  /** Runs until the thing touches something, and says what. */
  const follow = (i: Item): Vehicle | 'road' | null => {
    for (let t = 0; t < 2.5; t += 8 * H) {
      for (const v of [car, cop]) v.preStep(8 * H);
      physics.step(8); (ctx as { time: number }).time += 8 * H;
      for (const v of [car, cop]) v.postStep(8 * H);
      i.sync(); hand.postStep(ctx, 8 * H);
      const c = physics.contacts.find((k) => k.a === i.body || k.b === i.body);
      if (c) { const o = (c.a === i.body ? c.b : c.a)?.owner; return o instanceof Vehicle ? o : 'road'; }
    }
    return null;
  };
  return { ctx, car, cop, hand, follow };
}

describe('things in the getaway car', () => {
  it('can be cut into the pieces they fall apart into', () => {
    for (const d of LOOT) {
      expect(d.mass, d.id).toBeGreaterThan(0);
      if (d.breaks?.how !== 'parts') continue;
      const p = splitParts(wholeModel(d));
      expect(p.length, d.id).toBeGreaterThan(2);
      expect(p.reduce((s, q) => s + q.share, 0), d.id).toBeCloseTo(1);
      for (const q of p) expect(q.share, d.id).toBeGreaterThan(0);
    }
    // The pans in the heavy gift are the heavy part, not the paper.
    expect(splitParts(wholeModel(LOOT.find((d) => d.id === 'heavy-gift')!))[0].share * 8.5).toBeGreaterThan(3);
  });
  it('are always enough to put up a fight', () => {
    for (let s = 0; s < 50; s++) {
      const n = stash(mulberry(s));
      expect(n.reduce((a, b) => a + b)).toBeGreaterThanOrEqual(4);
      expect(n.some((k, i) => k > 0 && LOOT[i].mass >= 3)).toBe(true);
    }
  });
});

describe('throwing out of the window', () => {
  it('works out where to aim at something that moves', () => {
    const gap = new Vector3(-1, 0, -18), drift = new Vector3(0, 0, 3), dir = lob(gap, drift, 18)!;
    let best = Infinity;
    for (let t = 0; t < 2; t += 0.002) best = Math.min(best, dir.clone().multiplyScalar(18 * t).add(new Vector3(0, -4.905 * t * t, 0)).distanceTo(gap.clone().addScaledVector(drift, t)));
    expect(best).toBeLessThan(0.15);
    expect(lob(new Vector3(0, 0, -200), new Vector3(), 10)).toBeNull();
  });
  it('never hits the car it comes from, and mostly hits the one behind without looking', () => {
    let hits = 0, all = 0;
    for (let spec = 0; spec < SPECS.length; spec++) for (const behind of [11, 16, 22]) for (let i = 0; i < LOOT.length; i += 3) {
      const { ctx, car, cop, hand, follow } = chase(spec, behind, spec * 31 + behind + i);
      hand.left[i] = 1; hand.selected = i;
      const what = follow(hand.throw(ctx, 0.7)!);
      expect(what === car, `${SPECS[spec].id} ${LOOT[i].id} ${behind}`).toBe(false);
      all++; if (what === cop) hits++;
    }
    console.log('hits', hits, 'of', all);
    expect(hits / all).toBeGreaterThan(0.5);
  });
  it('leaves the car once the arm has swung, not at the click', () => {
    const { ctx, hand } = chase(0, 15), press = (on: boolean) => { (hand as unknown as { charging: boolean }).charging = on; };
    const n = hand.left.reduce((a, b) => a + b);
    press(true); hand.release();
    let at = -1;
    for (let t = 0; t < 1.5; t += 1 / 60) { hand.postStep(ctx, 1 / 60); if (at < 0 && ctx.items.length) at = t; }
    expect(at).toBeGreaterThan(0.3);
    expect(at).toBeLessThan(0.6);
    expect(ctx.items.length).toBe(1);
    expect(hand.left.reduce((a, b) => a + b)).toBe(n - 1);
  });
  it('runs out, and then finds more under the seat', () => {
    const { ctx, hand } = chase(0, 15);
    hand.left.fill(0); hand.left[2] = 1; hand.selected = 2;
    expect(hand.throw(ctx, 0.5)).not.toBeNull();
    expect(hand.throw(ctx, 0.5)).toBeNull();
    for (let t = 0; t < 5.2; t += 0.1) hand.postStep(ctx, 0.1);
    expect(hand.left.reduce((a, b) => a + b)).toBe(1);
    expect(hand.throw(ctx, 0.5)).not.toBeNull();
  });
});
