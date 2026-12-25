import { Quaternion, Scene, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { mulberry, type GameContext } from '../src/core/context';
import { EventBus } from '../src/core/events';
import { DriverSystem } from '../src/drivers/drivers';
import { H, PhysicsWorld } from '../src/physics/world';
import { CATALOG } from '../src/throwing/catalog';
import { Item } from '../src/throwing/item';
import { DamageSystem } from '../src/vehicles/damage';
import { SPECS } from '../src/vehicles/spec';
import { Traffic } from '../src/vehicles/traffic';
import { Vehicle } from '../src/vehicles/vehicle';
import { addStatics, INNER_EDGE, LANES, laneX } from '../src/world/road';

/** The whole road without a screen. */
function road(seed: number) {
  const ctx = {
    scene: new Scene(), events: new EventBus(), physics: new PhysicsWorld(), vehicles: [], items: [], time: 0, timeScale: 1, random: mulberry(seed),
  } as unknown as GameContext;
  addStatics(ctx.physics);
  const drivers = new DriverSystem(), traffic = new Traffic(), damage = new DamageSystem();
  traffic.init(ctx); drivers.init(ctx);
  const seen = { crashed: 0, passed: new Set<object>() };
  ctx.events.on('vehicleCrashed', () => seen.crashed++);
  const run = (sec: number) => {
    for (const end = ctx.time + sec; ctx.time < end; ctx.time += 16 * H) {
      drivers.preStep(ctx, 16 * H); traffic.preStep(ctx, 16 * H);
      ctx.physics.step(16);
      traffic.postStep(ctx, 16 * H); damage.postStep(ctx, 16 * H);
      for (const i of ctx.items) { i.sync(); i.age += 16 * H; if (i.age > 0.6) i.airborne = false; }
      for (const v of ctx.vehicles) if (v.dir > 0 && v.position.z > 30) seen.passed.add(v);
    }
  };
  /** Lands a washing machine on the bonnet of a car in the middle lane. */
  const drop = () => {
    const near = () => ctx.vehicles.find((c) => c.dir > 0 && c.lane === 1 && c.position.z > -60 && c.position.z < -30);
    while (!near()) run(0.1);
    const v = near()!, t = 0.3, i = new Item(CATALOG.find((d) => d.id === 'washing-machine')!);
    const p = v.toWorld(0.2, 0, 0.9).addScaledVector(v.velocity, t);
    p.y = 1.3 + 4 * t + 4.9 * t * t;
    i.launch(p, new Quaternion(), new Vector3(0, -4, 0), new Vector3(1, 2, 0));
    ctx.items.push(i); ctx.physics.add(i.body);
    seen.crashed = 0; seen.passed.clear();
  };
  return { ctx, run, drop, seen };
}

/** Cars on an open road, each with a driver, and no walls to stop them. */
function lineup(at: { lane: number; z: number; speed: number; spec?: (typeof SPECS)[number] }[], seed = 3) {
  const ctx = {
    scene: new Scene(), events: new EventBus(), physics: new PhysicsWorld(), vehicles: [], items: [], time: 0, timeScale: 1, random: mulberry(seed),
  } as unknown as GameContext;
  const drivers = new DriverSystem();
  drivers.init(ctx);
  at.forEach((c, i) => {
    const v = new Vehicle(c.spec ?? SPECS[0], 0);
    v.lane = c.lane; v.dir = 1; v.slot = i; v.place(laneX(c.lane, 1), c.z, 0, c.speed);
    ctx.vehicles.push(v);
  });
  const run = (sec: number, each?: () => void) => {
    for (const end = ctx.time + sec; ctx.time < end; ctx.time += 16 * H) {
      drivers.preStep(ctx, 16 * H);
      for (const v of ctx.vehicles) { v.preStep(16 * H); v.postStep(16 * H); }
      each?.();
    }
  };
  return { ctx, drivers, run };
}

describe('steering', () => {
  it('changes lane at full speed without weaving afterwards', () => {
    for (const spec of SPECS) {
      const { ctx, drivers, run } = lineup([{ lane: 1, z: 0, speed: 34, spec }]), v = ctx.vehicles[0];
      run(0.1);
      const brain = drivers.brains.get(v)!;
      brain.traits.topSpeed = 36;
      (brain as unknown as { take(line: number): void }).take(0);
      const off = () => v.position.x - laneX(0, 1);
      let over = 0, late = 0;
      run(8, () => { over = Math.max(over, off()); });
      run(20, () => { late = Math.max(late, Math.abs(off())); });
      expect(v.speed).toBeGreaterThan(30);
      expect(over, spec.id).toBeLessThan(0.5);
      expect(late, spec.id).toBeLessThan(0.4);
    }
  });
  it('stays in its lane when a car crashes further off, and gets out of the way of one in front', () => {
    const frights = (lane: number) => {
      let n = 0;
      for (let k = 0; k < 40; k++) {
        const { ctx, run } = lineup([{ lane: 0, z: 0, speed: 30 }, { lane, z: 20, speed: 30 }]), [me, other] = ctx.vehicles;
        for (let q = 0; q < k; q++) ctx.random();
        run(0.1);
        ctx.events.on('driverReacted', (e) => { if (e.vehicle === me && (e.kind === 'swerve' || e.kind === 'brake')) n++; });
        other.crashed = true;
        ctx.events.emit('vehicleCrashed', { vehicle: other, point: other.position.clone(), speed: 10 });
        run(1.2, () => { if (lane === LANES - 1) expect(me.position.x).toBeLessThan(-INNER_EDGE - 1); });
      }
      return n;
    };
    expect(frights(LANES - 1)).toBe(0);
    expect(frights(0)).toBeGreaterThan(12);
  });
});

describe('something thrown', () => {
  /** Lets a thing come down `beside` metres from the middle of a car, 40 times with other drivers, and counts what they do. */
  const drop = (id: string, beside: number) => {
    const did = { notice: 0, brake: 0, swerve: 0, startle: 0 }, def = CATALOG.find((d) => d.id === id)!;
    let yaw = 0, moved = 0;
    for (let k = 0; k < 40; k++) {
      const { ctx, run } = lineup([{ lane: 1, z: -70, speed: 28 }], k + 1), me = ctx.vehicles[0], x0 = me.position.x;
      const item = { def, airborne: true, position: new Vector3(x0 + beside, 8.3, -6), velocity: new Vector3(0, 0, -20) };
      (ctx.items as unknown[]).push(item);
      ctx.events.on('driverReacted', (e) => { if (e.kind in did) did[e.kind as keyof typeof did]++; });
      run(3.5, () => {
        if (item.position.y > 0.3) { item.velocity.y -= 9.81 * 16 * H; item.position.addScaledVector(item.velocity, 16 * H); } else item.airborne = false;
        yaw = Math.max(yaw, Math.abs(me.forward.x));
      });
      moved = Math.max(moved, Math.abs(me.position.x - x0));
    }
    return { ...did, yaw, moved };
  };
  it('off to one side gets a look, not a swerve', () => {
    const d = drop('watermelon', 3);
    expect(d.startle).toBeGreaterThan(20);
    expect(d.swerve + d.brake).toBe(0);
    expect(d.moved).toBeLessThan(0.8);
    const near = drop('watermelon', 1.9);
    expect(near.swerve).toBeLessThan(3);
    expect(near.yaw).toBeLessThan(0.12);
  });
  it('that is about to hit them makes most brake and some steer around it, the more so the bigger it is', () => {
    const safe = drop('safe', 0.3), melon = drop('watermelon', 0.3), bottle = drop('bottle', 0.3);
    expect(safe.notice).toBeGreaterThan(25);
    expect(safe.swerve).toBeGreaterThan(melon.swerve);
    expect(melon.brake).toBeGreaterThan(melon.swerve);
    expect(bottle.swerve).toBe(0);
    // They steer; they do not throw the car about.
    expect(safe.yaw).toBeLessThan(0.25);
  });
});

describe('traffic', () => {
  it('has no crashes until something is thrown', () => {
    const { run, seen } = road(11);
    run(60);
    expect(seen.crashed).toBe(0);
  }, 30000);
  it('keeps coming after a crash: some pile in, others get past', () => {
    // One throw can wreck one car or ten, so it takes this many roads for the average to hold still.
    let crashed = 0, passed = 0;
    const seeds = [1, 2, 3, 4, 5, 6, 7, 8];
    for (const seed of seeds) {
      const { run, drop, seen } = road(seed);
      run(4); drop(); run(22);
      crashed += seen.crashed; passed += seen.passed.size;
    }
    expect(crashed / seeds.length).toBeGreaterThan(4);
    expect(passed / seeds.length).toBeGreaterThan(16);
  }, 240000);
});
