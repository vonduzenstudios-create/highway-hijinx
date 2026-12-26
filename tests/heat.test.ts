import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { EventBus, type GameEvents } from '../src/core/events';
import type { GameContext } from '../src/core/context';
import { ARRIVE, Heat, REMEMBERED } from '../src/round/heat';
import { Patrol } from '../src/round/patrol';
import type { Item } from '../src/throwing/item';
import type { Vehicle } from '../src/vehicles/vehicle';
import { BRIDGE } from '../src/world/road';

const at = new Vector3(), car = {} as Vehicle, cop = { police: { lights: true, siren: 1 } } as Vehicle;
function setup() {
  const events = new EventBus(), heat = new Heat(), told: GameEvents['heat'][] = [], on = { counts: true };
  events.on('heat', (e) => told.push({ ...e }));
  heat.listen(events, () => on.counts);
  const crash = (n: number, vehicle = car) => { for (let i = 0; i < n; i++) events.emit('vehicleCrashed', { vehicle, point: at, speed: 20 }); };
  return { events, heat, told, on, crash };
}

describe('the heat', () => {
  it('rises with every throw and every wreck, and most of all with a patrol car', () => {
    const { events, heat, crash, on } = setup();
    events.emit('itemThrown', { item: {} as Item });
    const thrown = heat.level; expect(thrown).toBeGreaterThan(0);
    crash(1); const wreck = heat.level - thrown; expect(wreck).toBeGreaterThan(thrown);
    crash(1, cop); expect(heat.level - thrown - wreck).toBeGreaterThan(3 * wreck);
    on.counts = false; const was = heat.level; crash(5); expect(heat.level).toBe(was);
  });

  it('rises with time only while there are wrecks to phone about', () => {
    const { heat, crash } = setup();
    heat.step(600); expect(heat.level).toBe(0);
    crash(6); const was = heat.level; heat.step(60); const more = heat.level - was;
    expect(more).toBeGreaterThan(0.03); expect(more).toBeLessThan(0.3);
    heat.sweep(); heat.step(600); expect(heat.level).toBeCloseTo(was + more);
  });

  it('counts the first wrecks of a wave for more than the last', () => {
    const { heat, crash } = setup();
    crash(1); const first = heat.level; crash(20); const was = heat.level; crash(1);
    expect(heat.level - was).toBeLessThan(first / 2); expect(heat.level - was).toBeGreaterThan(0.01);
    const before = heat.level; heat.sweep(); crash(1); expect(heat.level - before).toBeCloseTo(first);
  });

  it('gives him a few seconds once it is full, and only then are they there', () => {
    const { heat, told } = setup();
    heat.fill(); expect([heat.stage, heat.seconds, heat.here]).toEqual(['coming', ARRIVE, false]);
    heat.step(ARRIVE - 0.5); expect([heat.stage, heat.seconds]).toEqual(['coming', 1]);
    heat.fill(); heat.step(0.6); expect([heat.stage, heat.here, heat.near]).toEqual(['here', true, 1]);
    expect(told.map((t) => t.stage)).toEqual(['coming', 'here']);
  });

  it('is partly remembered the next evening, unless they had him', () => {
    const { heat } = setup();
    heat.fill(); heat.step(ARRIVE + 1); heat.rest(false);
    expect(heat.level).toBeCloseTo(REMEMBERED); expect(heat.called).toBe(false); expect(heat.seconds).toBe(Infinity);
    heat.fill(); heat.rest(true); expect([heat.level, heat.stage]).toEqual([0, 'cold']);
  });

  it('tells everybody about each step of a percent and each stage, and not more often', () => {
    const { heat, told } = setup();
    for (let i = 0; i < 1000; i++) heat.add(0.001);
    expect(told.length).toBeLessThan(110); expect(told.length).toBeGreaterThan(85);
    expect([...new Set(told.map((t) => t.stage))]).toEqual(['cold', 'noticed', 'wanted', 'hot', 'coming']);
  });
});

describe('the patrol car on the bridge', () => {
  const setup = () => { const drawn = new Set<Vehicle>(), p = new Patrol({ show: (v) => { drawn.add(v); }, hide: (v) => { drawn.delete(v); } }); return { p, drawn, ctx: { vehicles: [] } as unknown as GameContext }; };
  it('is heard first, then comes along the deck on its own wheels and stops where it should', () => {
    for (const way of [1, -1] as const) {
      const { p, drawn, ctx } = setup();
      p.approach(ctx, way, 0); const far = Math.abs(p.car!.position.x); p.approach(ctx, way, 1);
      expect(Math.abs(p.car!.position.x)).toBeLessThan(far / 3);
      expect([ctx.extras!.length, ctx.vehicles.length, drawn.size]).toEqual([1, 0, 0]);
      p.drive(ctx, way, 4, 44, 19, true); expect(drawn.size).toBe(1);
      for (let i = 0; i < 60 * 5; i++) p.update(1 / 60);
      const v = p.car!;
      expect(v.position.x).toBeCloseTo(4, 1); expect(v.speed).toBeLessThan(0.3); expect(v.forward.x * way).toBeCloseTo(1);
      expect(v.position.y).toBeCloseTo(BRIDGE.deck, 1);
      for (const w of v.wheels) expect(w.pos.y - v.spec.wheelRadius).toBeCloseTo(BRIDGE.deck, 1);
      p.clear(ctx); expect([ctx.extras!.length, drawn.size]).toEqual([0, 0]);
    }
  });
});
