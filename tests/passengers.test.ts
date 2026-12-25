import { Scene, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import dan from '../src/drivers/people/assets/dan.bin?url&inline';
import { mulberry, type GameContext } from '../src/core/context';
import { EventBus } from '../src/core/events';
import { DriverSystem } from '../src/drivers/drivers';
import { wayOut } from '../src/drivers/eject';
import { Pose, Skeleton } from '../src/drivers/people/rig';
import { company, doorOf, placesIn } from '../src/drivers/places';
import { Rider } from '../src/drivers/rider';
import { H, PhysicsWorld } from '../src/physics/world';
import { DamageSystem } from '../src/vehicles/damage';
import { shapeFor } from '../src/vehicles/shape';
import { POLICE, SPECS } from '../src/vehicles/spec';
import { Vehicle } from '../src/vehicles/vehicle';
import { addStatics, laneX } from '../src/world/road';

const DT = 16 * H;

/** A road with only the cars it is given. Seeds are tried until the first car has as many passengers as asked. */
function road(riders: number, ...at: [lane: number, z: number, speed: number][]) {
  for (let seed = 1; ; seed++) {
    const cars = at.map(([lane, z, speed], i) => { const v = new Vehicle(SPECS[0], 0x888888); v.lane = lane; v.slot = i; v.place(laneX(lane, 1), z, 0, speed); return v; });
    const ctx = { scene: new Scene(), events: new EventBus(), physics: new PhysicsWorld(), vehicles: cars, items: [], time: 0, timeScale: 1, random: mulberry(seed) } as unknown as GameContext;
    addStatics(ctx.physics);
    for (const v of cars) ctx.physics.add(v.body);
    const drivers = new DriverSystem(), damage = new DamageSystem();
    drivers.init(ctx);
    const step = () => {
      drivers.preStep(ctx, DT); for (const v of cars) v.preStep(DT);
      ctx.physics.step(16);
      for (const v of cars) v.postStep(DT);
      damage.postStep(ctx, DT); ctx.time += DT;
    };
    step();
    if ((drivers.riders.get(cars[0])?.length ?? 0) !== riders) continue;
    const run = (until: () => boolean, max: number) => { for (const end = ctx.time + max; ctx.time < end && !until();) step(); return until(); };
    return { ctx, cars, drivers, run, all: drivers.riders.get(cars[0]) ?? [] };
  }
}

describe('places in a car', () => {
  it('are inside it, each beside a door the model has', () => {
    for (const s of SPECS) for (const p of placesIn(s)) {
      expect(shapeFor(s).at(p.seat[0], p.seat[1] + 0.7, p.seat[2]), `${s.id} ${p.index}`).toBeLessThan(-0.08);
      expect(Math.sign(p.seat[0])).toBe(p.side);
      expect(new Vehicle(s, 0).parts.find((q) => q.name === p.door)!.mount, `${s.id} ${p.door}`).not.toBeNull();
    }
  });
  it('are taken in some cars, never in patrol cars or in models nobody has described', () => {
    const r = mulberry(3), n = 4000, some = Array.from({ length: n }, () => company(SPECS[0], r).length);
    const share = some.filter((k) => k > 0).length / n;
    expect(share).toBeGreaterThan(0.3); expect(share).toBeLessThan(0.6);
    expect(Math.max(...some)).toBe(3);
    for (let i = 0; i < 50; i++) { expect(company(POLICE, r)).toHaveLength(0); expect(company({ ...SPECS[0], id: 'tram' }, r)).toHaveLength(0); }
    expect(placesIn({ ...SPECS[0], id: 'tram' })).toHaveLength(1);
  });
  it('are free in a car that a scene has sent for, and once its driver is thrown out', () => {
    for (let seed = 0; seed < 12; seed++) {
      const v = new Vehicle(SPECS[0], 0), ctx = { events: new EventBus(), vehicles: [v], items: [], time: 0, random: mulberry(seed) } as unknown as GameContext, d = new DriverSystem();
      v.slot = 0; v.place(-9, 0, 0, 0);
      if (seed % 2) v.pilot = 'player'; else { d.preStep(ctx, DT); d.oust(ctx, v); }
      d.preStep(ctx, DT);
      expect(d.riders.size).toBe(0); expect(d.driverOf(v)!.out).toBe(!(seed % 2));
    }
  });
  it('leave the traffic of a seed as it was', () => {
    // Whoever comes along is dealt out from the driver's own number, not from the game's dice.
    const thrown = (id: string) => {
      const car = Object.assign(new Vehicle(SPECS[0], 0), { spec: { ...SPECS[0], id } }), r = mulberry(9);
      let n = 0;
      new DriverSystem().preStep({ events: new EventBus(), vehicles: [car], items: [], time: 0, random: () => { n++; return r(); } } as unknown as GameContext, 0.001);
      return n;
    };
    expect(thrown('sedan')).toBe(thrown('tram'));
  });
});

describe('a passenger', () => {
  it('sees something coming, and makes a driver look up', () => {
    const { ctx, cars: [v], drivers, all, run } = road(1, [1, -60, 25]), mind = all[0].brain as Rider, cries: (number | undefined)[] = [];
    mind.pastime = 'road'; ctx.events.on('voice', (e) => cries.push(e.seat));
    const at = v.toWorld(0, 4, 30);
    mind.traits.nerve = -1; // the kind who always screams
    expect(mind.notice(ctx, at, 1.2)).toBe(true); expect(cries).toContain(1);
    run(() => false, 0.75);
    expect(mind.gaze).toBe(at); expect(mind.stamp).toBeGreaterThan(0.3); expect(['point', 'handle', 'dash']).toContain(mind.hands);
    expect(drivers.people.get(v)!.state).toBe('seat');
  });

  const wreck = (riders: number) => {
    const r = road(riders, [1, -60, 0]), [v] = r.cars;
    r.run(() => false, 0.3); v.crashed = true; v.engineAlive = false;
    return { ...r, v };
  };
  it('gets out by their own door and goes to see how the driver is', () => {
    const { v, all, run, drivers } = wreck(3), driver = drivers.people.get(v)!;
    const tended = new Set<number>(); let inside = false;
    run(() => {
      for (const p of all) {
        const l = v.toLocal(p.position);
        if (p.state === 'exit') expect(Math.sign(l.x)).toBe(p.place.side);
        if (p.state === 'foot') { inside ||= Math.abs(l.x) < v.spec.width / 2 && Math.abs(l.z) < v.spec.length / 2; if (p.act === 'tend' && p.position.distanceTo(driver.position) < 1.8) tended.add(p.place.index); }
      }
      return false;
    }, 35);
    expect(all.every((p) => p.out)).toBe(true); expect(inside).toBe(false);
    for (const p of all) expect(doorOf(v, p.place)).toBe(1);
    expect(tended.size).toBeGreaterThan(0);
  });
  it('stays in when their door is jammed, though others get out', () => {
    const { v, all, run, drivers } = wreck(1);
    v.parts.find((p) => p.name === 'doorFR')!.jammed = true;
    run(() => false, 14);
    expect(all[0].out).toBe(false); expect(drivers.people.get(v)!.out).toBe(true);
  });
  it('is hurt and stunned by a crash, and has an airbag only in front', () => {
    const { v, all, drivers, run, cars } = (() => { const r = road(3, [1, -60, 24], [1, -45, 0]); return { ...r, v: r.cars[0] }; })();
    v.airbags = cars[1].airbags = true; drivers.ejectOdds = 0;
    run(() => v.crashed, 2); run(() => false, 0.5);
    const [front, ...back] = all;
    expect(drivers.brains.get(v)!.airbagAt).toBeGreaterThan(0);
    expect(front.brain.airbagAt).toBe(drivers.brains.get(v)!.airbagAt);
    for (const p of back) expect(p.brain.airbagAt).toBe(-1);
    for (const p of all) expect(p.brain.injury).toBeGreaterThan(0.05);
  });
  it('is thrown out through the glass beside their own seat, and from behind never through the windscreen', () => {
    const v = new Vehicle(SPECS[0], 0), none = new Vector3(), [, front, left, right] = placesIn(SPECS[0]);
    v.place(0, 0, 0, 20); v.airbags = false;
    const ahead = new Vector3(0, 0, 20);
    expect(wayOut(v, ahead, none, front.seat)).toBeTruthy(); expect(wayOut(v, ahead, none, left.seat)).toBeNull();
    expect(wayOut(v, new Vector3(12, 0, 0), none, left.seat)).toBeTruthy(); expect(wayOut(v, new Vector3(12, 0, 0), none, right.seat)).toBeNull();
  });
});

describe('a car full of people in a crash', () => {
  it('does not move like a chorus line: other moments, other holds, never two with their arms up', () => {
    let apart = 0, cars = 0;
    for (const speed of [7, 8, 9, 10, 11, 12, 14, 20]) {
      const { cars: [v], drivers, run, all } = road(2, [1, -60, speed], [1, -38, 0]), people = [drivers.people.get(v)!, ...all];
      const from = new Map<object, number>(); let clock = 0;
      run(() => {
        clock += DT;
        const up = people.filter((p) => p.state === 'seat' && (p.flinch.arms[0] || p.flinch.arms[1]));
        expect(up.length).toBeLessThan(2);
        for (const p of people) if (p.flinch.reflex && !from.has(p)) from.set(p, clock);
        const [a, b] = all.map((p) => p.brain as Rider);
        if (a.holding && b.holding && a.hands === b.hands) same++;
        steps++;
        return false;
      }, 5);
      const t = [...from.values()].sort((a, b) => a - b);
      if (t.length > 1) { cars++; if (t.every((x, i) => !i || x - t[i - 1] > 0.07)) apart++; }
    }
    expect(cars).toBeGreaterThan(2); expect(apart).toBeGreaterThanOrEqual(cars - 1);
    expect(same / steps).toBeLessThan(0.2);
  });
  let same = 0, steps = 0;
});

describe('a mirrored pose', () => {
  it('puts every hand and foot where the other one was', async () => {
    const b = await new Response((await fetch(dan)).body!.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    const sk = new Skeleton(JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, new DataView(b).getUint32(0, true)))).joints);
    const p = new Pose().rest(sk).solve(sk), t = new Vector3(0.4, 1.2, 0.35);
    p.reach(sk, 'armL', t, new Vector3(1, -1, 0)); const hand = p.solve(sk).pos.map((q) => q.clone());
    p.mirror().solve(sk);
    const near = Math.min(...p.pos.map((q) => Math.hypot(q.x + t.x, q.y - t.y, q.z - t.z)));
    expect(near).toBeLessThan(0.04); expect(p.mirror().solve(sk).pos[9].distanceTo(hand[9])).toBeLessThan(1e-6);
  });
});
