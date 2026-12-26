import { Quaternion, Scene, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { mulberry, type GameContext } from '../src/core/context';
import { EventBus } from '../src/core/events';
import { DriverSystem } from '../src/drivers/drivers';
import { H, PhysicsWorld } from '../src/physics/world';
import { Witness } from '../src/round/incident';
import { CATALOG } from '../src/throwing/catalog';
import { catches } from '../src/throwing/drags';
import { Item } from '../src/throwing/item';
import { ItemSystem } from '../src/throwing/items';
import { Tricks } from '../src/throwing/tricks';
import { DamageSystem } from '../src/vehicles/damage';
import { SPECS } from '../src/vehicles/spec';
import { Vehicle } from '../src/vehicles/vehicle';
import { addStatics, laneX } from '../src/world/road';

const DT = 16 * H, X = laneX(1, 1), def = (id: string) => CATALOG.find((d) => d.id === id)!;

/** A car at `speed`, and a thing that lies on the road in front of it. */
function meet(id: string, speed: number, crew = false, slot = 0) {
  const car = new Vehicle(SPECS[0], 0x888888); car.lane = 1; car.slot = slot; car.place(X, 0, 0, speed);
  const ctx = { scene: new Scene(), events: new EventBus(), physics: new PhysicsWorld(), vehicles: [car], items: [], time: 0, timeScale: 1, random: mulberry(4 + slot) } as unknown as GameContext;
  addStatics(ctx.physics); ctx.physics.add(car.body);
  const drivers = new DriverSystem(), damage = new DamageSystem(), items = new ItemSystem(), tricks = new Tricks(), witness = new Witness();
  void drivers.init(ctx); tricks.init(ctx); damage.init(ctx); items.init(ctx); witness.listen(ctx.events, () => ctx.time); drivers.tricks = tricks;
  const item = new Item(def(id)); item.launch(new Vector3(X + 0.2, 0.5, SPECS[0].length / 2 + speed * 0.3), new Quaternion(), new Vector3(0, -1, 0), new Vector3());
  ctx.items.push(item); ctx.physics.add(item.body); ctx.events.emit('itemThrown', { item });
  const told = { first: 0, times: 0, broke: 0 };
  ctx.events.on('itemDragged', ({ first, vehicle, item: i }) => { expect(vehicle).toBe(car); expect(i).toBe(item); told.times++; if (first) told.first++; });
  ctx.events.on('itemBroke', () => { told.broke++; });
  const step = () => {
    if (crew) drivers.preStep(ctx, DT);
    car.preStep(DT); ctx.physics.step(16); car.postStep(DT);
    damage.postStep(ctx, DT); items.postStep(ctx, DT); tricks.postStep(ctx, DT); ctx.time += DT;
  };
  const run = (seconds: number, until = () => false) => { for (const end = ctx.time + seconds; ctx.time < end && !until(); ) step(); return until(); };
  /** How low its lowest corner is. */
  const lowest = () => { item.sync(); return Math.min(...Array.from({ length: item.body.n }, (_, i) => item.body.x[i * 3 + 1] - item.body.radius[i])); };
  return { ctx, car, item, tricks, witness, told, run, lowest };
}

describe('what catches under the front of a car', () => {
  it('is solid and does nothing of its own', () => {
    const yes = ['trolley', 'sofa', 'pallet', 'microwave', 'television', 'washing-machine', 'anvil', 'cone', 'cinder-block'], no = ['safe', 'piano', 'bowling-ball', 'tyre', 'ramp', 'mannequin', 'beach-ball', 'oil-drum', 'spike-strip', 'molotov', 'propane-tank', 'bedsheet', 'cash-bag', 'eggs', 'wrecking-ball', 'watermelon'];
    for (const id of yes) expect(catches(def(id)), id).toBe(true);
    for (const id of no) expect(catches(def(id)), id).toBe(false);
  });

  it('is pushed along in front, scrapes over the road, slows the car down and slips off', () => {
    const r = meet('trolley', 27, false, 1), { car, item, tricks } = r, d = tricks.drags;
    expect(r.run(1, () => d.caught.length > 0)).toBe(true);
    expect(d.caught[0].under).toBe(false); expect(item.aboard).toBe(car);
    r.run(0.3);
    const speed = car.speed;
    for (let i = 0; i < 40; i++) {
      r.run(DT);
      const l = car.toLocal(item.position);
      expect(l.z).toBeGreaterThan(car.spec.length / 2 - 0.9); expect(l.z).toBeLessThan(car.spec.length / 2 + 1); expect(Math.abs(l.x)).toBeLessThan(1);
      expect(r.lowest()).toBeGreaterThan(-0.02); expect(r.lowest()).toBeLessThan(0.08);
    }
    expect(speed - car.speed).toBeGreaterThan(0.3);
    expect(r.run(12, () => !d.caught.length)).toBe(true);
    expect(item.aboard).toBeNull(); expect(r.told.first).toBe(1); expect(r.told.times).toBeGreaterThan(20);
    // An ordinary thing again, that comes to lie on the road like any other.
    expect(r.run(0.8, () => Math.abs(car.toLocal(item.position).x) > car.spec.width / 2 + 0.3)).toBe(true);
    r.run(9); expect(item.position.y).toBeLessThan(1); expect(item.velocity.length()).toBeLessThan(2);
    expect(r.witness.pick(-1, r.ctx.time + 5)?.antics?.map((a) => a.kind)).toEqual(['drag']);
  });

  it('goes under the car when it is flat, and comes out behind without throwing the car about', () => {
    const r = meet('anvil', 25), { car, item, tricks } = r;
    expect(r.run(1, () => tricks.drags.caught.length > 0)).toBe(true);
    expect(tricks.drags.caught[0].under).toBe(true);
    car.controls.throttle = 0.6;
    let high = 0;
    expect(r.run(14, () => { high = Math.max(high, car.position.y); return !tricks.drags.caught.length; })).toBe(true);
    r.run(3, () => { high = Math.max(high, car.position.y); return false; });
    expect(high).toBeLessThan(0.35); expect(car.up.y).toBeGreaterThan(0.95);
    expect(car.toLocal(item.position).z).toBeLessThan(-car.spec.length / 2); expect(item.body.spares).toBeNull();
  });

  it('falls apart when it is made of planks', () => {
    const r = meet('pallet', 25); r.car.controls.throttle = 0.5;
    expect(r.run(1, () => r.tricks.drags.caught.length > 0)).toBe(true);
    expect(r.run(8, () => r.told.broke > 0)).toBe(true); expect(r.tricks.drags.caught.length).toBe(0);
  });

  it('flies on when the car stops dead, and stays behind when it is taken away', () => {
    const r = meet('trolley', 27), { car, item, tricks } = r;
    r.run(1, () => tricks.drags.caught.length > 0); r.run(0.4);
    for (let i = 0; i < car.body.v.length; i++) car.body.v[i] *= 0.2;
    r.run(0.12); expect(tricks.drags.caught.length).toBe(0); expect(item.velocity.z - car.velocity.z).toBeGreaterThan(8);
    const s = meet('trolley', 27); s.run(1, () => s.tricks.drags.caught.length > 0); s.ctx.vehicles.length = 0; s.tricks.postStep(s.ctx, DT);
    expect(s.tricks.drags.caught.length).toBe(0); expect(s.ctx.items.length).toBe(0);
  });

  it('makes most drivers slow down a lot, without losing their lane', () => {
    let caught = 0, lost = 0;
    for (let slot = 0; slot < 5; slot++) {
      const r = meet('microwave', 27, true, slot), told: string[] = []; let wander = 0;
      r.ctx.events.on('driverReacted', ({ kind }) => { told.push(kind); });
      if (!r.run(1.2, () => r.tricks.drags.caught.length > 0)) continue;
      const speed = r.car.speed;
      expect(r.run(15, () => { wander = Math.max(wander, Math.abs(r.car.position.x - X)); return !r.tricks.drags.caught.length; })).toBe(true);
      expect(told).toContain('notice'); expect(wander).toBeLessThan(2.2);
      caught++; lost += speed - r.car.speed;
    }
    expect(caught).toBeGreaterThan(2); expect(lost / caught).toBeGreaterThan(6);
  });
});
