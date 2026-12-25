import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { mulberry, type GameContext } from '../src/core/context';
import { EventBus } from '../src/core/events';
import { PhysicsWorld } from '../src/physics/world';
import type { Figure } from '../src/round/figure';
import { Runner } from '../src/round/runner';
import type { View } from '../src/round/shots';
import { exit, leaveAt, Vanish, VANISH } from '../src/round/vanish';
import { SPECS } from '../src/vehicles/spec';
import { Traffic } from '../src/vehicles/traffic';
import { Vehicle } from '../src/vehicles/vehicle';
import { addStatics, PERIOD, RAIL_X, SHOULDER_X } from '../src/world/road';

const trunks = Array.from({ length: 260 }, (_, i) => ({ x: (i % 2 ? -1 : 1) * (34 + ((i * 37) % 60)), z: ((i * 53) % 250) - 125, r: 0.3 }));

describe('moving a car behind a cut', () => {
  it('keeps a bent one bent, and tilted as it was', () => {
    const car = new Vehicle(SPECS[0], 0xffffff), { x } = car.body;
    car.place(-9, 40, 0.7, 20);
    car.body.mode = 'soft';
    for (let i = 0; i < x.length; i += 3) { x[i + 1] += 0.2 * Math.sin(i); x[i] += 0.1 * Math.cos(i); }
    const gap = (a: number, b: number) => Math.hypot(x[a] - x[b], x[a + 1] - x[b + 1], x[a + 2] - x[b + 2]), far = x.length - 3, before = [gap(0, far), gap(3, 90), gap(60, 150)], y = x[31];
    car.shift(12, -900, Math.PI);
    expect([gap(0, far), gap(3, 90), gap(60, 150)].every((g, i) => Math.abs(g - before[i]) < 1e-6)).toBe(true);
    expect(x[31]).toBe(y);
    expect(Math.hypot(car.position.x - 12, car.position.z + 900)).toBeLessThan(0.6);
    expect(car.forward.z).toBeLessThan(-0.95);
    expect(car.driven).toBe(false);
    expect(car.speed).toBe(0);
  });
});

describe('getting away', () => {
  it('always leaves the car past a bridge, but never past the first one', () => {
    for (const dir of [1, -1] as const) for (const z of [100, 900, 1734, 2700, 5000]) {
      const at = leaveAt(z * dir, dir, 40) * dir;
      expect((at - 40) % PERIOD).toBeCloseTo(0, 6);
      expect(at).toBeGreaterThan(PERIOD);
      if (z > PERIOD) expect(Math.abs(at - z)).toBeLessThanOrEqual(PERIOD / 2);
    }
  });

  for (const dir of [1, -1] as const) it(`has him skip up the bank and into the woods, dir ${dir}`, () => {
    const ctx = { events: new EventBus(), physics: new PhysicsWorld(), vehicles: [], items: [], time: 0, timeScale: 1, random: mulberry(4) } as unknown as GameContext;
    addStatics(ctx.physics);
    const traffic = new Traffic(), r = new Runner(), stowed: (Vehicle | null)[] = [], group = { visible: false };
    const figure = { stow: (v: Vehicle | null) => stowed.push(v), follow: () => {}, group, headless: true, bareheaded: false } as unknown as Figure;
    traffic.init(ctx);
    const car = traffic.deliver(ctx, -dir * 6, dir * 2000, dir), cop = traffic.deliver(ctx, -dir * 6, dir * 1990, dir), v: View = { pos: new Vector3(), look: new Vector3(), fov: 40 };
    cop.pilot = 'police'; car.place(-dir * 6, dir * 2000, dir > 0 ? 0 : Math.PI, 45);
    const act = new Vanish(r, figure, traffic, { trunks });
    act.start(ctx, car);
    expect(Math.abs(car.position.x + dir * SHOULDER_X)).toBeLessThan(0.01);
    expect(car.speed).toBe(0);
    expect(ctx.vehicles).not.toContain(cop);
    expect(stowed).toEqual([null]);
    let t = 0, wheel = false, told = 0;
    for (; !act.done && t < 20; t += 1 / 60) {
      traffic.preStep(ctx, 1 / 60); ctx.physics.step(16); traffic.postStep(ctx, 1 / 60);
      act.update(ctx, 1 / 60, v);
      wheel ||= r.upsideDown; if (act.told) told ||= t;
      const { z } = r.pos, by = Math.round(z / PERIOD) * PERIOD;
      for (const q of trunks) {
        expect(Math.hypot(r.pos.x - q.x, z - q.z - by)).toBeGreaterThan(0.7);
        expect(Math.hypot(v.pos.x - q.x, v.pos.z - q.z - by)).toBeGreaterThan(0.5);
      }
      expect(r.pos.x * -dir).toBeGreaterThan(RAIL_X);
      // Nobody drives through the picture.
      for (const o of ctx.vehicles) if (o !== car && o.position.x * -dir > 0) expect((o.position.z - car.position.z) * dir).toBeGreaterThan(30);
    }
    expect(t).toBeCloseTo(VANISH, 1);
    expect(told).toBeLessThan(1.2);
    expect(wheel).toBe(true);
    expect(group.visible).toBe(true);
    expect(Math.abs(r.pos.x)).toBeGreaterThan(40);
    act.clear();
    expect(traffic.closed.size).toBe(0);
  }, 30000);

  it('picks a way the camera fits through', () => {
    for (const dir of [1, -1] as const) { const e = exit(dir, trunks); expect(e.past).toBeGreaterThan(30); expect(e.past).toBeLessThan(62); }
  });
});
