import { Quaternion, Scene, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { mulberry, type GameContext } from '../src/core/context';
import { EventBus } from '../src/core/events';
import { DriverSystem } from '../src/drivers/drivers';
import { EJECT_ODDS, EjectLuck, wayOut } from '../src/drivers/eject';
import { Ragdoll } from '../src/drivers/people/ragdoll';
import { Wall } from '../src/drivers/person';
import { H, PhysicsWorld } from '../src/physics/world';
import { CATALOG } from '../src/throwing/catalog';
import { Item } from '../src/throwing/item';
import { DamageSystem } from '../src/vehicles/damage';
import { SPECS } from '../src/vehicles/spec';
import { Vehicle } from '../src/vehicles/vehicle';
import { addStatics, laneX } from '../src/world/road';

const DT = 16 * H;

/** A road with only the cars it is given. */
function road(...at: [lane: number, z: number, speed: number][]) {
  const cars = at.map(([lane, z, speed], i) => {
    const v = new Vehicle(SPECS[0], 0x888888); v.lane = lane; v.slot = i; v.place(laneX(lane, 1), z, 0, speed); return v;
  });
  const ctx = {
    scene: new Scene(), events: new EventBus(), physics: new PhysicsWorld(), vehicles: cars, items: [], time: 0, timeScale: 1, random: mulberry(5),
  } as unknown as GameContext;
  addStatics(ctx.physics);
  for (const v of cars) ctx.physics.add(v.body);
  const drivers = new DriverSystem(), damage = new DamageSystem();
  drivers.init(ctx);
  const step = () => {
    drivers.preStep(ctx, DT); for (const v of cars) v.preStep(DT);
    ctx.physics.step(16);
    for (const v of cars) v.postStep(DT);
    damage.postStep(ctx, DT); for (const i of ctx.items) i.sync();
    ctx.time += DT;
  };
  const run = (until: () => boolean, max: number) => { for (const end = ctx.time + max; ctx.time < end && !until();) step(); return until(); };
  return { ctx, cars, drivers, run };
}

describe('a driver with something falling at them', () => {
  it('sees it, cries out, brakes or steers, and is mostly hit anyway', () => {
    let struck = 0, saw = 0;
    const drivers = 12;
    for (let k = 1; k <= drivers; k++) {
      const { ctx, cars: [v], run } = road([1, -45, 28]);
      (ctx as { random: GameContext['random'] }).random = mulberry(k);
      const seen: [string, number][] = [], cries: string[] = [];
      ctx.events.on('driverReacted', (e) => seen.push([e.kind, ctx.time]));
      ctx.events.on('voice', (e) => cries.push(e.kind));
      const t = 1.15, i = new Item(CATALOG.find((d) => d.id === 'washing-machine')!), from = new Vector3(v.position.x, 8.8, -6), to = v.toWorld(0, 0, 0.4).addScaledVector(v.velocity, t);
      i.launch(from, new Quaternion(), new Vector3((to.x - from.x) / t, (1.2 - from.y + 4.905 * t * t) / t, (to.z - from.z) / t), new Vector3());
      ctx.items.push(i); ctx.physics.add(i.body); ctx.events.emit('itemThrown', { item: i });
      const at = (k: string) => seen.find((s) => s[0] === k)?.[1] ?? NaN;
      if (run(() => at('hit') > 0, 3)) struck++;
      // A few never look up in time.
      if (!at('notice')) continue;
      saw++;
      expect(at('notice')).toBeLessThan(0.8);
      // Or are hit before their foot has moved.
      if (at('panic')) expect(at('panic')).toBeGreaterThan(at('notice') + 0.3);
      expect(cries).toContain('panic');
    }
    expect(saw).toBeGreaterThan(drivers * 0.7);
    expect(struck).toBeGreaterThan(drivers * 0.6);
  });
});

describe('a driver after a crash', () => {
  const wreck = () => {
    const r = road([1, -60, 0]); const [v] = r.cars;
    v.crashed = true; v.engineAlive = false;
    r.ctx.events.emit('itemThrown', { item: { position: new Vector3(-5, 9, 0) } as Item });
    r.run(() => false, 0.1);
    return { ...r, v, p: r.drivers.people.get(v)! };
  };
  it('opens the door, gets out and stands beside the car', () => {
    const { v, p, run } = wreck();
    expect(run(() => p.state === 'foot', 15)).toBe(true);
    expect(v.controls.door).toBe(1);
    expect(v.toLocal(p.position).x).toBeGreaterThan(v.spec.width / 2);
    let inside = false, front = false;
    run(() => { const l = v.toLocal(p.position); inside ||= Math.abs(l.x) < v.spec.width / 2 && Math.abs(l.z) < v.spec.length / 2; front ||= p.act === 'inspect' && l.z > v.spec.cowl + 0.3; return false; }, 40);
    expect(inside).toBe(false);
    // Round the open door to look at the bonnet.
    expect(front).toBe(true);
  });
  it('stays in when the door is jammed or they are out cold', () => {
    for (const f of [(w: ReturnType<typeof wreck>) => { w.v.doorJammed = true; }, (w: ReturnType<typeof wreck>) => { w.p.brain.injury = 1; }]) {
      const w = wreck(); f(w);
      expect(w.run(() => w.p.out, 12)).toBe(false);
    }
  });
  it('leaves with the car when it is removed', () => {
    const { v, p, drivers, run } = wreck();
    run(() => p.state === 'foot', 15); v.slot = -1; drivers.preStep({ vehicles: [], items: [] } as unknown as GameContext, DT);
    expect(drivers.people.size).toBe(0);
  });
});

describe('someone knocked down', () => {
  it('comes to rest on the ground in one piece', () => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
      const r = new Ragdoll(new Vector3(-9, 0, 0), seed, new Vector3(3, 2, 9 - seed), 0.55, mulberry(seed));
      for (let t = 0; t < 8 && r.still < 1; t += 1 / 60) r.step(1 / 60, []);
      expect(r.still).toBeGreaterThanOrEqual(1);
      for (const p of r.p) { expect(p.y).toBeGreaterThan(0); expect(p.y).toBeLessThan(0.75); }
      expect(r.p[1].distanceTo(r.p[0])).toBeCloseTo(0.49, 1);
    }
  });
});

describe('someone who sits loosely in a hard crash', () => {
  /** Runs into a standing car. */
  const smash = (odds: number, airbags: boolean, speed = 27) => {
    const r = road([1, -60, speed], [1, -45, 0]), [v, other] = r.cars, log: { out: Vector3 | null; at: number; down: number; glass: number } = { out: null, at: 0, down: 0, glass: 0 };
    v.airbags = airbags; other.airbags = true; r.drivers.ejectOdds = odds;
    r.ctx.events.on('driverEjected', (e) => { if (e.vehicle === v) { log.out = e.velocity.clone(); log.at = r.ctx.time; } });
    r.ctx.events.on('bodyLanded', (e) => { if (e.vehicle === v) log.down = r.ctx.time; });
    r.ctx.events.on('glassBroke', (e) => { if (e.vehicle === v && e.pane === 'windshield') log.glass++; });
    r.run(() => v.crashed, 2); r.run(() => false, 0.5);
    return { ...r, v, log, p: r.drivers.people.get(v)! };
  };
  it('goes through the windscreen, flies, and comes to rest on the ground in one piece', () => {
    const { v, p, log, run } = smash(1, false);
    expect(log.out).not.toBeNull();
    // Keeps most of the speed the car had, and goes up and over.
    expect(log.out!.z).toBeGreaterThan(14); expect(log.out!.y).toBeGreaterThan(0.5);
    expect(log.glass).toBe(1); expect(v.brokenGlass & 1).toBe(1);
    const r = p.ragdoll!; let whole = true;
    expect(run(() => { whole &&= Math.abs(r.p[0].distanceTo(r.p[1]) - 0.49) < 0.12 && r.p.every((q) => Number.isFinite(q.x) && q.y > 0 && q.y < 6); return r.still > 1; }, 12)).toBe(true);
    expect(whole).toBe(true);
    expect(log.down).toBeGreaterThan(log.at);
    expect(r.hips.y).toBeLessThan(1.6);
    expect(v.controls.brake).toBe(0);
  });
  it('happens now and then: likelier after rounds without it, rarer once it has', () => {
    const luck = new EjectLuck(); expect(luck.odds).toBe(EJECT_ODDS);
    luck.roundOver(); luck.roundOver(); expect(luck.odds).toBeCloseTo(3 * EJECT_ODDS);
    luck.flew(); expect(luck.odds).toBeLessThan(EJECT_ODDS);
    luck.roundOver(); expect(luck.odds).toBe(EJECT_ODDS);
  });
  it('is held back by an airbag, unless the crash is a terrible one, and a belt holds everyone else', () => {
    expect(smash(1, true, 19).log.out).toBeNull();
    const { p, log } = smash(0, false);
    expect(log.out).toBeNull(); expect(p.state).toBe('seat');
  });
  it('leaves by the window beside them when the car rolls, unless it lies on that side', () => {
    const v = new Vehicle(SPECS[0], 0), none = new Vector3(), roll = (angle: number) => { v.matrix.makeRotationZ(angle).setPosition(0, 1, 0); v.up.set(-Math.sin(angle), Math.cos(angle), 0); };
    v.place(0, 0, 0, 20); expect(wayOut(v, none, new Vector3(0, 0, 5))).toBeNull();
    roll(1.2); expect(wayOut(v, none, new Vector3(0, 0, 5))).toMatchObject({ way: 'left' });
    expect(wayOut(v, none, none)).toBeNull();
    roll(-1.4); expect(wayOut(v, none, new Vector3(0, 0, -5))).toBeNull();
  });
  it('does not fly through the barrier', () => {
    const wall = new Wall([-0.3, 0, -50], [0.3, 0.95, 50]), r = new Ragdoll(new Vector3(-3, 0, 0), 0, new Vector3(9, 0, 4), 0.9, mulberry(3));
    let through = false;
    for (let t = 0; t < 5; t += 1 / 60) { r.step(1 / 60, [wall]); through ||= r.p.some((q) => Math.abs(q.x) < 0.2 && q.y < 0.8); }
    expect(through).toBe(false); expect(r.landed).toBeGreaterThanOrEqual(0);
  });
});
