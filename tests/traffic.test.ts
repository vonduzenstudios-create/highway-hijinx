import { Quaternion, Scene, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { mulberry, type GameContext } from '../src/core/context';
import { EventBus } from '../src/core/events';
import { DriverSystem } from '../src/drivers/drivers';
import { H, PhysicsWorld } from '../src/physics/world';
import { CATALOG } from '../src/throwing/catalog';
import { Item } from '../src/throwing/item';
import { DamageSystem } from '../src/vehicles/damage';
import { Traffic } from '../src/vehicles/traffic';
import { addStatics } from '../src/world/road';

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

describe('traffic', () => {
  it('has no crashes until something is thrown', () => {
    const { run, seen } = road(11);
    run(60);
    expect(seen.crashed).toBe(0);
  });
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
  }, 120000);
});
