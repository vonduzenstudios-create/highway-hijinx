import { Quaternion, Scene, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { mulberry, type GameContext } from '../src/core/context';
import { EventBus } from '../src/core/events';
import { DriverSystem } from '../src/drivers/drivers';
import { H, PhysicsWorld } from '../src/physics/world';
import { CATALOG } from '../src/throwing/catalog';
import { Item } from '../src/throwing/item';
import { Tricks } from '../src/throwing/tricks';
import { DamageSystem } from '../src/vehicles/damage';
import { covered } from '../src/vehicles/screen';
import { SPECS } from '../src/vehicles/spec';
import { Vehicle } from '../src/vehicles/vehicle';
import { addStatics, laneX } from '../src/world/road';

const DT = 16 * H, def = (id: string) => CATALOG.find((d) => d.id === id)!;

/** A road with only the cars it is given. Without `crew` the wheel and pedals stay as they are. */
function road(seed: number, crew: boolean, ...at: [lane: number, z: number, speed: number][]) {
  const cars = at.map(([lane, z, speed], i) => { const v = new Vehicle(SPECS[0], 0x888888); v.lane = lane; v.slot = i; v.place(laneX(lane, 1), z, 0, speed); return v; });
  const ctx = {
    scene: new Scene(), events: new EventBus(), physics: new PhysicsWorld(), vehicles: cars, items: [], time: 0, timeScale: 1, random: mulberry(seed),
  } as unknown as GameContext;
  addStatics(ctx.physics);
  for (const v of cars) ctx.physics.add(v.body);
  const drivers = new DriverSystem(), damage = new DamageSystem(), tricks = new Tricks();
  void drivers.init(ctx); tricks.init(ctx); damage.init(ctx); drivers.tricks = tricks; tricks.unruly.outside = () => drivers.outside();
  const run = (seconds: number, until = () => false) => {
    for (const end = ctx.time + seconds; ctx.time < end && !until(); ctx.time += DT) {
      if (crew) drivers.preStep(ctx, DT);
      for (const v of cars) v.preStep(DT);
      ctx.physics.step(16);
      for (const v of cars) v.postStep(DT);
      damage.postStep(ctx, DT); for (const i of ctx.items) i.sync(); tricks.postStep(ctx, DT);
    }
    return until();
  };
  const put = (id: string, p: Vector3, v = new Vector3()) => { const i = new Item(def(id)); i.launch(p, new Quaternion(), v, new Vector3()); ctx.items.push(i); ctx.physics.add(i.body); return i; };
  return { ctx, cars, drivers, tricks, run, put };
}

/** Metres a car needs to stop from 25 m/s with the brake to the floor. */
function stops(prepare: (r: ReturnType<typeof road>) => void): number {
  const r = road(1, false, [1, -100, 25]), v = r.cars[0];
  prepare(r);
  v.controls.throttle = 0; v.controls.brake = 1;
  r.run(20, () => v.speed < 0.3);
  return v.position.z + 100;
}

describe('oil', () => {
  it('makes a car slide much further', () => {
    const dry = stops(() => {}), wet = stops(({ ctx, tricks }) => { for (let z = -98; z < -30; z += 2.5) tricks.pool(ctx, new Vector3(laneX(1, 1), 0, z), 12); });
    expect(dry).toBeGreaterThan(30); expect(dry).toBeLessThan(55);
    expect(wet).toBeGreaterThan(dry * 1.5);
  });
  it('is not the only thing that slips: a box of rubber ducks does it for a few metres, without a drop of oil', () => {
    const r = road(3, false), item = r.put('ducks', new Vector3(laneX(1, 1), 0.3, 0), new Vector3(0, -3, 9));
    let oil = 0; r.ctx.events.on('oilSpilt', () => oil++);
    r.ctx.events.emit('itemBroke', { item, point: item.position, velocity: item.velocity });
    expect(oil).toBe(0); expect(r.tricks.slicks.length).toBeGreaterThan(1);
    const over = road(4, false, [1, -20, 25]), box = over.put('ducks', new Vector3(laneX(1, 1), 0.3, 0), new Vector3(0, -3, 9));
    over.ctx.events.emit('itemBroke', { item: box, point: box.position, velocity: box.velocity });
    over.ctx.physics.remove(box.body); over.ctx.items.length = 0;
    expect(over.run(3, () => over.cars[0].wheels.some((w) => w.hold < 0.5))).toBe(true);
  });
  it('runs out of a drum that bursts, and goes with a fresh road', () => {
    const { ctx, tricks, run, put } = road(2, false), item = put('oil-drum', new Vector3(-7, 0.6, -40), new Vector3(0, -3, -9));
    ctx.events.emit('itemBroke', { item, point: item.position, velocity: item.velocity });
    const first = tricks.slicks.length;
    run(2);
    expect(first).toBeGreaterThan(1); expect(tricks.slicks.length).toBeGreaterThan(first);
    tricks.clear(ctx);
    expect(tricks.slicks.length).toBe(0);
  });
});

describe('a spike strip', () => {
  it.each([12, 25, 38])('takes the tyres of a car at %i m/s, and only of the car that crosses it', (speed) => {
    const { cars, run, put } = road(3, false, [1, -60, speed], [2, -60, speed]);
    put('spike-strip', new Vector3(laneX(1, 1), 0.04, -35));
    run(45 / speed);
    expect(cars[0].wheels.map((w) => w.flat > 0)).toEqual([true, true, true, true]);
    expect(cars[1].wheels.some((w) => w.flat > 0)).toBe(false);
    expect(cars[0].crashed).toBe(false);
  });
  it('ends the trip', () => {
    const { cars, drivers, run, put } = road(5, true, [1, -90, 27]);
    put('spike-strip', new Vector3(laneX(1, 1), 0.04, -60));
    expect(run(40, () => drivers.driverOf(cars[0])?.out === true || cars[0].position.z > 400)).toBe(true);
    expect(cars[0].wheels.some((w) => w.flat > 0)).toBe(true);
  });
});

describe('a load over the windscreen', () => {
  it('blinds the drivers near by, who brake or stray until the wipers have cleared it', () => {
    let slowed = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const { ctx, cars, run, put } = road(seed, true, [1, -90, 27]), v = cars[0], item = put('porta-potty', v.toWorld(0.3, 1.2, 4));
      run(DT * 2);
      ctx.items.length = 0; ctx.physics.remove(item.body);
      ctx.events.emit('itemBroke', { item, point: v.toWorld(0.3, 1.2, 3.2), velocity: new Vector3() });
      expect(covered(v)).toBeGreaterThan(0.45);
      run(2.5);
      if (v.speed < 20) slowed++;
      expect(run(12, () => covered(v) < 0.05)).toBe(true);
    }
    expect(slowed).toBeGreaterThanOrEqual(3);
  });
});

describe('a giant beach ball', () => {
  it('comes down slowly and hurts no car', () => {
    const { ctx, cars, run, put } = road(4, false, [1, -60, 27]), v = cars[0];
    const ball = put('beach-ball', new Vector3(-30, 25, 40));
    run(2.2);
    expect(Math.abs(ball.velocity.y)).toBeLessThan(8);
    put('beach-ball', v.toWorld(0, 1, 6));
    let crashed = 0; ctx.events.on('vehicleCrashed', () => crashed++);
    run(1);
    expect(crashed).toBe(0); expect(v.brokenGlass).toBe(0);
  });
});

/** Breaks it where it lies. */
const crack = (r: ReturnType<typeof road>, item: Item) => { item.spent = true; r.ctx.events.emit('itemBroke', { item, point: item.position, velocity: item.velocity }); };

describe('gas under pressure', () => {
  it('drives a cylinder off once its valve snaps', () => {
    const r = road(6, false), item = r.put('gas-cylinder', new Vector3(-7, 0.2, 0));
    item.launch(new Vector3(-7, 0.15, 0), new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), Math.PI / 2), new Vector3(), new Vector3());
    crack(r, item);
    let top = 0;
    r.run(3, () => { top = Math.max(top, item.velocity.length()); return false; });
    expect(top).toBeGreaterThan(7); expect(top).toBeLessThan(45);
    expect(Number.isFinite(item.position.x)).toBe(true);
  });
  it('blows up beside a fire, and turns the glass out of the cars around it', () => {
    const r = road(7, false, [1, 0, 0], [2, 40, 0]), item = r.put('propane-tank', r.cars[0].toWorld(1.6, 0.25, 0));
    const mid = new Float64Array(6); let blasts = 0, up = 0; r.ctx.events.on('blast', () => blasts++);
    r.run(1.5);
    expect(blasts).toBe(0);
    r.tricks.unruly.hearths = [{ at: item.position.clone(), radius: 1.5, heat: 1 }];
    r.run(2.5, () => { r.cars[0].body.centre(mid); up = Math.max(up, mid[4]); return false; });
    expect(blasts).toBe(1); expect(r.ctx.items).not.toContain(item);
    expect(up).toBeGreaterThan(1.5);
    expect(r.cars[0].crashed).toBe(true); expect(r.cars[0].brokenGlass).not.toBe(0);
    expect(r.cars[1].crashed).toBe(false);
  });
});

describe('bees', () => {
  it('follow the driver out of the car', () => {
    const r = road(8, true, [1, -90, 27]), v = r.cars[0], item = r.put('beehive', v.toWorld(0, 1.4, 1));
    crack(r, item); r.ctx.items.length = 0; r.ctx.physics.remove(item.body);
    r.run(1);
    expect(r.tricks.swarms[0].car).toBe(v);
    const who = () => r.drivers.driverOf(v);
    expect(r.run(20, () => who()?.act === 'blaze' && who()?.state === 'foot')).toBe(true);
    expect(who()!.burning).toBe(false);
    expect(r.run(20, () => who()?.act !== 'blaze')).toBe(true);
    expect(who()!.state).toBe('foot');
  });
});

describe('a smoke canister', () => {
  it('hides a stopped car from those who drive into it', () => {
    let hit = 0;
    for (let seed = 1; seed <= 5; seed++) {
      const r = road(seed, true, [1, -75, 28], [1, 0, 0]), item = r.put('smoke-canister', new Vector3(laneX(1, 1), 0.1, -2));
      r.cars[1].pilot = 'player'; r.cars[1].controls.brake = 1;
      crack(r, item);
      r.tricks.unruly.clouds[0].radius = 7; r.tricks.unruly.clouds[0].long = 17;
      r.run(4);
      if (r.cars[1].crashed) hit++;
    }
    expect(hit).toBeGreaterThanOrEqual(3);
  });
});
