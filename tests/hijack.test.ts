import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { mulberry, type GameContext } from '../src/core/context';
import { EventBus } from '../src/core/events';
import { DriverSystem } from '../src/drivers/drivers';
import { PhysicsWorld } from '../src/physics/world';
import { bolt, posts } from '../src/round/arrest';
import type { Figure } from '../src/round/figure';
import { findSpot, Hijack } from '../src/round/hijack';
import { planRoute, Runner } from '../src/round/runner';
import type { View } from '../src/round/shots';
import { Traffic } from '../src/vehicles/traffic';
import type { Vehicle } from '../src/vehicles/vehicle';
import { addStatics, RAIL_X, SHOULDER_X } from '../src/world/road';

function world(seed: number) {
  const ctx = {
    events: new EventBus(), physics: new PhysicsWorld(), vehicles: [], items: [], time: 0, timeScale: 1, random: mulberry(seed), renderer: null,
  } as unknown as GameContext;
  addStatics(ctx.physics);
  const drivers = new DriverSystem(), traffic = new Traffic();
  void drivers.init(ctx); traffic.init(ctx);
  const step = (dt = 1 / 60) => {
    drivers.preStep(ctx, dt); traffic.preStep(ctx, dt); ctx.physics.step(16); traffic.postStep(ctx, dt); ctx.time += dt;
  };
  return { ctx, drivers, traffic, step };
}
const view = (): View => ({ pos: new Vector3(), look: new Vector3(), fov: 40 });
let stowed: Vehicle | null = null;
const figure = { stow: (v: Vehicle | null) => { stowed = v; } } as unknown as Figure;

function scene(seed: number, side: number) {
  const w = world(seed), r = new Runner();
  for (let i = 0; i < 60; i++) w.step();
  r.stand(side * 8, side * 4.4, side > 0 ? 0 : Math.PI);
  const h = new Hijack(r, figure, w, side, findSpot(w.ctx, side > 0 ? -1 : 1));
  r.skip(planRoute(r.pos, [], h.railZ));
  r.skipTo(r.length - 1);
  return { ...w, r, h };
}

describe('the hijack', () => {
  it('stops a car short of him, throws the driver out and leaves him at the wheel of an unhurt car', () => {
    for (const [seed, side] of [[1, 1], [2, -1], [3, 1], [5, -1]]) {
      const { ctx, drivers, r, h, step } = scene(seed, side), v = view(), local = new Vector3();
      stowed = null;
      h.start(ctx);
      const car = h.car!, driver = () => drivers.driverOf(car)!;
      let t = 0;
      for (; !h.ready && t < 12; t += 1 / 60) {
        step(); h.update(ctx, 1 / 60, v);
        for (const j of Object.values(r.joints)) expect(Number.isFinite(j.p.x + j.p.y + j.p.z + j.q.w)).toBe(true);
        if (h.part === 'vault' || h.part === 'round') {
          // Never under the car, however hard it had to brake.
          car.toLocal(r.joints.pelvis.p, local);
          expect(Math.abs(local.x) < car.spec.width / 2 && Math.abs(local.z) < car.spec.length / 2).toBe(false);
          expect(driver().state).toBe('seat');
        }
      }
      expect(t).toBeGreaterThan(6); expect(t).toBeLessThan(9.5);
      expect(car.driven).toBe(true); expect(car.crashed).toBe(false); expect(car.speed).toBeLessThan(0.05);
      expect(Math.abs(car.position.x)).toBeCloseTo(SHOULDER_X, 1);
      expect(car.controls.door).toBe(0); expect(car.pilot).toBe('player'); expect(stowed).toBe(car);
      expect(driver().out).toBe(true);
      expect(car.toLocal(r.joints.pelvis.p, local).distanceTo(new Vector3(...car.spec.seat))).toBeLessThan(0.1);
      h.settle(ctx); h.clear();
      expect(drivers.bystanders.length).toBe(0);
    }
  });
  it('can be skipped at any moment', () => {
    for (const [when, side] of [[-1, 1], [0.5, 1], [1.5, -1], [3, 1], [5, -1], [6.4, 1]]) {
      const { ctx, drivers, r, h, step } = scene(4, side), v = view();
      if (when >= 0) h.start(ctx);
      for (let t = 0; t < when; t += 1 / 60) { step(); h.update(ctx, 1 / 60, v); }
      const car = h.settle(ctx);
      r.update(1 / 60); step(); step();
      expect(ctx.vehicles).toContain(car);
      expect(car.speed).toBeLessThan(0.1); expect(car.controls.door).toBe(0); expect(car.dir).toBe(side > 0 ? -1 : 1);
      expect(drivers.driverOf(car)!.out).toBe(true);
      expect(r.joints.pelvis.p.distanceTo(car.toWorld(...car.spec.seat))).toBeLessThan(0.15);
    }
  });
  it('looks for a clear stretch of shoulder', () => {
    const { ctx, traffic } = world(6);
    expect(findSpot(ctx, 1)).toBe(34);
    for (const z of [30, 38, 46]) traffic.deliver(ctx, -SHOULDER_X, z, 1);
    expect(findSpot(ctx, 1)).toBeGreaterThan(55);
    expect(findSpot(ctx, -1)).toBe(34);
  });
});

describe('the arrest', () => {
  it('finds him open road beside the car, wherever that is and whoever stands around it', () => {
    const { ctx, traffic } = world(8);
    for (const v of [...ctx.vehicles]) traffic.remove(ctx, v);
    for (const [x, z, dir] of [[-SHOULDER_X, 60, 1], [-3.45, 4000, 1], [7.1, -2500, -1], [SHOULDER_X, -90, -1]] as const) {
      const car = traffic.deliver(ctx, x, z, dir);
      // One police car behind, one across the front.
      const others = [traffic.deliver(ctx, x, z - dir * 7, dir), traffic.deliver(ctx, x, z + dir * 6.5, dir)], around = posts(car, ctx.vehicles), { points } = bolt(car, around);
      expect(points[0].distanceTo(car.position)).toBeLessThan(2.5);
      for (const [i, p] of points.slice(0, 11).entries()) {
        expect(p.x * Math.sign(x)).toBeGreaterThan(0.6); expect(p.x * Math.sign(x)).toBeLessThan(RAIL_X);
        if (i > 1) for (const t of around) expect(Math.hypot(p.x - t.x, p.z - t.z)).toBeGreaterThan(t.r + 0.2);
      }
      for (const v of [car, ...others]) traffic.remove(ctx, v);
    }
  });
});
