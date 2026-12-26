import { Quaternion, Scene, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { mulberry, type GameContext } from '../src/core/context';
import { EventBus } from '../src/core/events';
import { DriverSystem } from '../src/drivers/drivers';
import type { Person } from '../src/drivers/person';
import { H, PhysicsWorld } from '../src/physics/world';
import { Witness } from '../src/round/incident';
import { CATALOG } from '../src/throwing/catalog';
import { Item } from '../src/throwing/item';
import { ItemSystem } from '../src/throwing/items';
import { ACROSS, GAP } from '../src/throwing/sheets';
import { Tricks } from '../src/throwing/tricks';
import { DamageSystem } from '../src/vehicles/damage';
import { BIG, SPECS } from '../src/vehicles/spec';
import { Vehicle } from '../src/vehicles/vehicle';
import { addStatics, laneX } from '../src/world/road';

const DT = 16 * H, X = laneX(1, 1), def = (id: string) => CATALOG.find((d) => d.id === id)!;

function road(crew: boolean, ...at: [spec: typeof SPECS[number], z: number, speed: number][]) {
  const cars = at.map(([spec, z, speed], i) => { const v = new Vehicle(spec, 0x888888); v.lane = 1; v.slot = i; v.place(X, z, 0, speed); return v; });
  const ctx = { scene: new Scene(), events: new EventBus(), physics: new PhysicsWorld(), vehicles: cars, items: [], time: 0, timeScale: 1, random: mulberry(4) } as unknown as GameContext;
  addStatics(ctx.physics);
  for (const v of cars) ctx.physics.add(v.body);
  const drivers = new DriverSystem(), damage = new DamageSystem(), items = new ItemSystem(), tricks = new Tricks(), witness = new Witness();
  void drivers.init(ctx); tricks.init(ctx); damage.init(ctx); items.init(ctx); witness.listen(ctx.events, () => ctx.time);
  drivers.tricks = tricks; tricks.unruly.outside = () => drivers.outside();
  const run = (seconds: number, until = () => false) => {
    for (const end = ctx.time + seconds; ctx.time < end && !until(); ctx.time += DT) {
      if (crew) drivers.preStep(ctx, DT);
      for (const v of cars) v.preStep(DT);
      ctx.physics.step(16);
      for (const v of cars) v.postStep(DT);
      damage.postStep(ctx, DT); items.postStep(ctx, DT); tricks.postStep(ctx, DT);
    }
    return until();
  };
  const put = (id: string, p: Vector3, v = new Vector3()) => { const i = new Item(def(id)); i.launch(p, new Quaternion(), v, new Vector3()); ctx.items.push(i); ctx.physics.add(i.body); ctx.events.emit('itemThrown', { item: i }); return i; };
  return { ctx, cars, drivers, tricks, witness, run, put };
}

describe('the bedsheet', () => {
  /** Hangs open in the air in front of a car. */
  const meet = (spec: typeof SPECS[number], speed: number) => { const r = road(false, [spec, -speed * 1.12, speed]); r.cars[0].controls.throttle = 0.2; const item = r.put('bedsheet', new Vector3(X + 0.15, 5.6, 0), new Vector3(0, -3, 2)); return { ...r, item }; };

  it('unfolds, wraps itself round the front of a car and hides the road from the driver', () => {
    const r = meet(SPECS[0], 26), v = r.cars[0], told: string[] = [];
    r.ctx.events.on('itemBoarded', ({ how, vehicle }) => { told.push(how); expect(vehicle).toBe(v); });
    expect(r.run(2, () => v.veil > 0.45)).toBe(true);
    r.run(2.5);
    expect(told).toEqual(['clings']); expect(r.item.aboard).toBe(v); expect(v.veil).toBeGreaterThan(0.45); expect(r.witness.strikes.length).toBe(1);
    // No thread is torn or stretched, and nothing is lost.
    const [p] = r.tricks.sheets.frame;
    for (let j = 0; j < ACROSS; j++) for (let i = 0; i < ACROSS - 1; i++) { const a = (j * ACROSS + i) * 3; expect(Math.hypot(p[a] - p[a + 3], p[a + 1] - p[a + 4], p[a + 2] - p[a + 5])).toBeLessThan(GAP * 1.6); }
    // It keeps no car waiting for ever: on a moving one the wind takes it.
    v.controls.throttle = 0.45;
    expect(r.run(16, () => v.veil === 0 && !r.item.aboard)).toBe(true);
  });

  it('lies down on an empty road, then costs nothing, and is gone with the round', () => {
    const r = road(false); r.put('bedsheet', new Vector3(X, 5, 0), new Vector3(0, 0, -6)); r.run(6);
    const [sheet] = r.tricks.sheets.list;
    expect(sheet.awake).toBe(false); expect(sheet.item.position.y).toBeLessThan(0.4);
    expect(r.tricks.sheets.snapshot()[0]).toBe(r.tricks.sheets.snapshot()[0]);
    r.tricks.clear(r.ctx); expect(r.tricks.sheets.frame.length).toBe(0);
  });
});

describe('the drum of glue', () => {
  const pour = (r: ReturnType<typeof road>) => { const item = new Item(def('glue-drum')); for (let z = 0; z < 5; z += 1.6) r.tricks.pool(r.ctx, new Vector3(X, 0, z), 18, item); r.run(1.2); };
  const rolls = (spec: typeof SPECS[number], glue: boolean) => {
    const r = road(false, [spec, -70, 26]), v = r.cars[0], told: Vehicle[] = [];
    r.ctx.events.on('carGlued', ({ vehicle }) => told.push(vehicle));
    if (glue) pour(r);
    r.run(9, () => v.speed < 0.3);
    return { v, told, far: v.position.z };
  };
  it('holds a car within a few lengths, and a semi with twenty times the weight not much later', () => {
    const car = rolls(SPECS[0], true), semi = rolls(BIG.semi, true);
    expect(car.v.speed).toBeLessThan(0.5); expect(car.far).toBeLessThan(45); expect(car.told).toEqual([car.v]);
    expect(semi.v.speed).toBeLessThan(6);
    expect(rolls(SPECS[0], false).far).toBeGreaterThan(110);
  });
  it('keeps the shoes of whoever gets out', () => {
    const r = road(true, [SPECS[0], 0, 0]), p = walker(r); pour(r);
    let stuck = 0; r.ctx.events.on('personGlued', () => stuck++);
    p.position.set(X, 0, 2); p.velocity.set(0, 0, 1.2);
    expect(r.run(4, () => p.act === 'mired')).toBe(true); expect(stuck).toBe(1);
    const at = p.position.clone(); r.run(3); expect(p.position.distanceTo(at)).toBeLessThan(0.4);
    // And in the end they get loose.
    expect(r.run(20, () => p.act !== 'mired')).toBe(true);
    expect(r.witness.antics[0]?.kind).toBe('glue');
  });
});

/** The driver of the first car, out on the road and unhurt. */
function walker(r: ReturnType<typeof road>): Person {
  const v = r.cars[0]; r.run(0.2); v.crashed = true; const p = r.drivers.driverOf(v)!;
  expect(r.run(30, () => p.state === 'foot')).toBe(true); return p;
}

describe('the bag of cash', () => {
  it('bursts into notes that flutter down, and people on foot go and pick them up', () => {
    const r = road(true, [SPECS[0], 0, 0]), p = walker(r); let notes = 0;
    r.ctx.events.on('cashGrabbed', ({ count, vehicle }) => { notes += count; expect(vehicle).toBe(r.cars[0]); });
    r.put('cash-bag', new Vector3(X, 6, 6), new Vector3(0, 0, 5));
    expect(r.run(3, () => !!r.tricks.pellets.hoard)).toBe(true);
    const before = r.tricks.pellets.hoard!.left;
    expect(before).toBeGreaterThan(100);
    expect(r.run(25, () => notes > 8)).toBe(true); expect(p.purse).toBe(notes);
    r.run(0.2); expect(r.tricks.pellets.hoard!.left).toBeLessThanOrEqual(before - notes + 1);
    // Nothing crashed, but the replay has something to show.
    const what = r.witness.pick(0, r.ctx.time)!;
    expect(what.antics?.[0].kind).toBe('money'); expect(what.quiet).toBe(true);
  });
  it('makes some drivers stop for it, but nobody before the notes are out', () => {
    const r = road(true, [SPECS[0], -60, 24], [SPECS[1], -90, 24], [SPECS[0], -125, 24], [SPECS[0], -160, 24]);
    r.run(0.5); expect(r.cars.every((v) => v.speed > 15)).toBe(true);
    r.put('cash-bag', new Vector3(X, 6, 30), new Vector3(0, 0, -5));
    expect(r.run(16, () => r.cars.some((v) => r.drivers.driverOf(v)?.state === 'foot'))).toBe(true);
  });
});

describe('what is in a thing', () => {
  it('ends up on whoever sits behind the glass it breaks', () => {
    const r = road(true, [SPECS[0], 0, 26]), v = r.cars[0]; r.run(0.1);
    const p = r.drivers.driverOf(v)!, s = v.spec, daubed: number[] = [];
    r.ctx.events.on('personDaubed', ({ color }) => daubed.push(color));
    r.put('paint-can', v.toWorld(0.3, (s.cowlY + s.height) / 2 + 0.5, (s.cowl + s.roofFront) / 2 + 26 * 0.12), new Vector3(0, -4, -4));
    r.run(0.6);
    expect(v.brokenGlass & 1).toBe(1); expect(p.daub.much).toBeGreaterThan(0.5); expect(daubed).toContain(def('paint-can').spill!.color);
  });
  it('and on people who stand near by, the closer the more, but water dries', () => {
    const r = road(true, [SPECS[0], 0, 0]), p = walker(r), burst = (id: string, far: number) => { const item = new Item(def(id)), point = p.position.clone(); point.x += far; r.ctx.events.emit('itemBroke', { item, point, velocity: new Vector3() }); };
    burst('toilet', 0.3); expect(p.daub.much).toBe(0);
    burst('flour', 9); expect(p.daub.much).toBe(0);
    burst('flour', 1.6); const some = p.daub.much; expect(some).toBeGreaterThan(0); expect(p.daub.wet).toBe(false);
    burst('slime', 0.4); expect(p.daub.much).toBeGreaterThan(some); expect(p.daub.color).toBe(def('slime').spill!.color); expect(p.daub.wet).toBe(true);
    // Nobody takes a melon for blood.
    const { r: red, g, b } = ((c) => ({ r: c >> 16, g: (c >> 8) & 255, b: c & 255 }))(def('watermelon').spill!.worn!); expect(Math.min(red, g, b)).toBeGreaterThan(120);
  });
});
