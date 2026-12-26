import { Quaternion, Scene, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { mulberry, type GameContext } from '../src/core/context';
import { EventBus, type GameEvents } from '../src/core/events';
import { DriverSystem } from '../src/drivers/drivers';
import { H, PhysicsWorld } from '../src/physics/world';
import { CATALOG } from '../src/throwing/catalog';
import { Item } from '../src/throwing/item';
import { FIELDS_OF_PELLET, MOST_PELLETS } from '../src/throwing/pellets';
import { Tricks } from '../src/throwing/tricks';
import { DamageSystem } from '../src/vehicles/damage';
import { covered } from '../src/vehicles/screen';
import { SPECS } from '../src/vehicles/spec';
import { Vehicle } from '../src/vehicles/vehicle';
import { addStatics, groundHeight, laneX } from '../src/world/road';

const DT = 16 * H, def = (id: string) => CATALOG.find((d) => d.id === id)!;

function road(seed: number, crew: boolean, ...at: [lane: number, z: number, speed: number][]) {
  const cars = at.map(([lane, z, speed], i) => { const v = new Vehicle(SPECS[0], 0x888888); v.lane = lane; v.slot = i; v.place(laneX(lane, 1), z, 0, speed); return v; });
  const ctx = { scene: new Scene(), events: new EventBus(), physics: new PhysicsWorld(), vehicles: cars, items: [], time: 0, timeScale: 1, random: mulberry(seed) } as unknown as GameContext;
  addStatics(ctx.physics);
  for (const v of cars) ctx.physics.add(v.body);
  const drivers = new DriverSystem(), damage = new DamageSystem(), tricks = new Tricks(), hits: GameEvents['pelletHit'][] = [];
  void drivers.init(ctx); tricks.init(ctx); damage.init(ctx); drivers.tricks = tricks; tricks.unruly.outside = () => drivers.outside();
  ctx.events.on('pelletHit', (e) => hits.push({ ...e, point: e.point.clone() }));
  const run = (seconds: number, until = () => false) => {
    for (const end = ctx.time + seconds; ctx.time < end && !until(); ctx.time += DT) {
      if (crew) drivers.preStep(ctx, DT);
      for (const v of cars) v.preStep(DT);
      ctx.physics.step(16);
      for (const v of cars) v.postStep(DT);
      damage.postStep(ctx, DT); for (const i of ctx.items) { i.age += DT; i.sync(); } tricks.postStep(ctx, DT);
    }
  };
  const put = (id: string, p: Vector3, v = new Vector3()) => { const i = new Item(def(id)); i.launch(p, new Quaternion(), v, new Vector3()); ctx.items.push(i); ctx.physics.add(i.body); return i; };
  return { ctx, cars, drivers, tricks, hits, run, put };
}
const X = laneX(1, 1);

describe('a bucket of golf balls', () => {
  it('opens in the air, bounces about, and lies still in the end', () => {
    const r = road(1, false), it = r.put('golf-balls', new Vector3(X, 7, 0), new Vector3(0, 0, -12)), P = r.tricks.pellets;
    r.run(0.2); expect(P.count).toBe(0); expect(it.full).toBe(true);
    r.run(0.3); expect(P.count).toBe(80); expect(it.full).toBe(false);
    r.run(4);
    expect(r.hits.length).toBeGreaterThan(80);
    r.run(12);
    const f = P.snapshot(); expect(P.count).toBe(80);
    // All of them rest on the road, and nothing is told or copied any more.
    for (let i = 0; i < f.n; i++) { expect(f.a[i * FIELDS_OF_PELLET + 2] - groundHeight(f.a[i * FIELDS_OF_PELLET + 1], f.a[i * FIELDS_OF_PELLET + 3])).toBeLessThan(0.3); expect(Number.isFinite(f.a[i * FIELDS_OF_PELLET + 1])).toBe(true); }
    const n = r.hits.length; r.run(1);
    expect(r.hits.length).toBe(n); expect(P.snapshot()).toBe(f);
  });
  it('rattles a car, cracks its glass or dents it, and makes the driver brake', () => {
    let cracked = 0, dents = 0, slower = 0;
    for (let seed = 1; seed <= 4; seed++) {
      const r = road(seed, true, [1, -20, 27]), v = r.cars[0];
      r.run(0.3);
      r.put('golf-balls', new Vector3(X, 7, v.position.z + 37), new Vector3(0, 0.5, -8));
      r.run(2.6);
      if (r.hits.some((h) => h.vehicle === v)) { cracked += v.crackedGlass & 1; dents += v.dents.length; }
      if (v.speed < 24) slower++;
      expect(v.crashed).toBe(false);
    }
    expect(cracked).toBeGreaterThan(0); expect(dents).toBeGreaterThan(3); expect(slower).toBeGreaterThan(1);
  });
  it('takes the grip off tyres that roll over the balls', () => {
    const r = road(2, false, [1, -30, 20]), v = r.cars[0];
    for (let i = 0; i < 60; i++) r.tricks.pellets.add('golf', X + (i % 6 - 2.5) * 0.35, 0.05, i * 0.2, 0, 0, 0, r.ctx.random);
    let least = 1; r.run(2.4, () => { least = Math.min(least, ...v.wheels.map((w) => w.hold)); return false; });
    expect(least).toBeLessThan(0.6);
  });
});

describe('a tray of eggs', () => {
  it('blinds a driver, and leaves nothing but the mess', () => {
    const r = road(5, false, [1, -20, 27]), v = r.cars[0];
    r.put('eggs', new Vector3(X, 6, v.position.z + 34), new Vector3(0, 0.5, -8));
    r.run(2.5);
    expect(r.tricks.pellets.count).toBe(0); expect(r.hits).toHaveLength(30);
    expect(r.hits.filter((h) => h.vehicle === v).length).toBeGreaterThan(3);
    expect(covered(v)).toBeGreaterThan(0.2); expect(v.splats.length).toBeLessThanOrEqual(6); expect(v.dents).toHaveLength(0);
  });
});

describe('a vending machine', () => {
  it('spits out its cans when it lands, some with every blow', () => {
    const r = road(3, false), m = r.put('vending-machine', new Vector3(X, 5, 0), new Vector3(0, 0, -6)), P = r.tricks.pellets;
    r.run(3);
    expect(P.count).toBeGreaterThan(10); expect(P.count).toBeLessThanOrEqual(48); expect(m.def.mass).toBeGreaterThan(300);
    expect(r.hits.some((h) => h.burst)).toBe(true);
  });
});

it('never holds more than it can draw, and the replay goes from one moment to the next', () => {
  const r = road(4, false), P = r.tricks.pellets;
  for (let i = 0; i < MOST_PELLETS + 50; i++) P.add('golf', X, 2 + i * 0.01, i * 0.05, 1, 0, 0, r.ctx.random);
  expect(P.count).toBe(MOST_PELLETS);
  const a = r.tricks.snapshot(); r.run(DT * 0.5); const b = r.tricks.snapshot();
  r.tricks.restore(a, b, 0.5);
  expect(P.frame.a[1]).toBeCloseTo((a.pellets.a[1] + b.pellets.a[1]) / 2, 5);
  r.tricks.restore(b, b, 0); r.run(DT * 0.5);
  expect(P.frame).not.toBe(b.pellets);
  r.tricks.clear(r.ctx); expect(P.count).toBe(0); expect(P.frame.n).toBe(0);
});
