import { Quaternion, Scene, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { mulberry, type GameContext } from '../src/core/context';
import { EventBus } from '../src/core/events';
import { H, PhysicsWorld } from '../src/physics/world';
import { CATALOG } from '../src/throwing/catalog';
import { Item } from '../src/throwing/item';
import { Tricks } from '../src/throwing/tricks';
import { DamageSystem } from '../src/vehicles/damage';
import { BIG, SPECS } from '../src/vehicles/spec';
import { Vehicle } from '../src/vehicles/vehicle';
import { addStatics, laneX } from '../src/world/road';

const DT = 16 * H, X = laneX(1, 1), def = (id: string) => CATALOG.find((d) => d.id === id)!;

function road(...at: [spec: typeof SPECS[number], z: number, speed: number][]) {
  const cars = at.map(([spec, z, speed], i) => { const v = new Vehicle(spec, 0x888888); v.lane = 1; v.slot = i; v.place(X, z, 0, speed); return v; });
  const ctx = { scene: new Scene(), events: new EventBus(), physics: new PhysicsWorld(), vehicles: cars, items: [], time: 0, timeScale: 1, random: mulberry(3) } as unknown as GameContext;
  addStatics(ctx.physics);
  for (const v of cars) ctx.physics.add(v.body);
  const damage = new DamageSystem(), tricks = new Tricks(), told: string[] = [];
  tricks.init(ctx); damage.init(ctx);
  for (const e of ['itemHooked', 'tetherPulled', 'tetherSnapped', 'vehicleCrashed'] as const) ctx.events.on(e, () => told.push(e));
  const run = (seconds: number, each = () => {}) => {
    for (const end = ctx.time + seconds; ctx.time < end; ctx.time += DT) {
      for (const v of cars) v.preStep(DT);
      ctx.physics.step(16);
      for (const v of cars) v.postStep(DT);
      damage.postStep(ctx, DT); for (const i of ctx.items) { i.age += DT; i.sync(); } tricks.postStep(ctx, DT); each();
    }
  };
  const put = (id: string, p: Vector3, v = new Vector3()) => { const item = new Item(def(id)); item.launch(p, new Quaternion(), v, new Vector3()); ctx.items.push(item); ctx.physics.add(item.body); ctx.events.emit('itemThrown', { item }); return item; };
  return { ctx, cars, tricks, told, run, put, lines: tricks.tethers.lines };
}

describe('the wrecking ball', () => {
  it('swings on its chain for as long as the round lasts, just above the road', () => {
    const r = road(), ball = r.put('wrecking-ball', new Vector3(X, 8, -5.6), new Vector3(0, 0.5, -4.2)), [line] = r.lines;
    let far = 0, low = 9, front = 0, back = 0;
    r.run(100, () => { far = Math.max(far, line.pin.distanceTo(line.end)); low = Math.min(low, ball.position.y); if (r.ctx.time > 4 && r.ctx.time < 12) { front = Math.min(front, ball.position.z + 5.24); back = Math.max(back, ball.position.z + 5.24); } });
    expect(far).toBeLessThan(line.tie.length + 0.06);
    expect(low).toBeGreaterThan(0.38);
    expect(front).toBeLessThan(-2); expect(back).toBeGreaterThan(2);
    // Nothing tidies it away, and it keeps its numbers in order.
    expect(r.ctx.items).toContain(ball); expect(ball.age).toBeLessThan(90); expect(Number.isFinite(ball.position.x)).toBe(true);
    expect(r.told).toContain('tetherPulled'); expect(r.told).not.toContain('tetherSnapped');
  });

  it('stops a car that meets it, and swings on', () => {
    const r = road([SPECS[0], -36, 28]), ball = r.put('wrecking-ball', new Vector3(X, 0.76, -5.24));
    r.run(1.5);
    expect(r.cars[0].velocity.z).toBeLessThan(15); expect(r.cars[0].crashed).toBe(true);
    expect(ball.velocity.length()).toBeGreaterThan(4); expect(r.lines[0].snapped).toBe(false);
  });
});

describe('the bungee hook', () => {
  const caught = (spec: typeof SPECS[number], speed: number) => { const r = road([spec, -5 - speed * 0.75, speed]); r.put('bungee-hook', new Vector3(X, 6, -7), new Vector3(0, -6, 0)); return r; };

  it('catches a car, stops it and brings it back', () => {
    const r = caught(SPECS[0], 28), [car] = r.cars; let far = 0;
    r.run(7, () => { far = Math.max(far, car.position.z); });
    expect(r.told).toContain('itemHooked'); expect(r.told).toContain('tetherPulled'); expect(car.crashed).toBe(true);
    expect(far).toBeGreaterThan(10); expect(far).toBeLessThan(35);
    expect(car.position.z).toBeLessThan(far - 5);
    expect(car.speed).toBeLessThan(6);
    // The hook is still in it.
    expect(r.ctx.items[0].aboard).toBe(car); expect(r.lines[0].end.distanceTo(car.position)).toBeLessThan(3);
  });

  it('tears when there is a lorry on it', () => {
    const r = caught(BIG.semi, 26), [lorry] = r.cars;
    r.run(4);
    expect(r.told).toContain('itemHooked'); expect(r.told).toContain('tetherSnapped');
    expect(lorry.velocity.z).toBeGreaterThan(17);
  });

  it('lets go of everything when the road is swept', () => {
    const r = caught(SPECS[0], 28), [car] = r.cars, before = car.body.applyForces;
    r.run(1); expect(car.body.applyForces).not.toBe(before);
    r.tricks.clear(r.ctx);
    expect(r.lines).toHaveLength(0); expect(car.body.applyForces).toBe(before); expect(r.ctx.items[0].aboard).toBe(null);
  });
});
