import { Quaternion, Scene, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { mulberry, type GameContext } from '../src/core/context';
import { EventBus } from '../src/core/events';
import dan from '../src/drivers/people/assets/dan.bin?url&inline';
import { DriverSystem } from '../src/drivers/drivers';
import { DOWN, rolled, ROLLED, type Person } from '../src/drivers/person';
import { FootBody } from '../src/drivers/people/onfoot';
import { Pose, Skeleton } from '../src/drivers/people/rig';
import { Burning } from '../src/fx/burning';
import { H, PhysicsWorld } from '../src/physics/world';
import { BURNS_FOR, Witness } from '../src/round/incident';
import { CATALOG } from '../src/throwing/catalog';
import { Item } from '../src/throwing/item';
import { SPECS } from '../src/vehicles/spec';
import { DamageSystem } from '../src/vehicles/damage';
import { Vehicle } from '../src/vehicles/vehicle';
import { addStatics, laneX, RAIL_X } from '../src/world/road';

const DT = 16 * H, BOTTLE = CATALOG.find((d) => d.id === 'molotov')!;

/** A road with only the cars it is given, and things that burn. */
function road(seed: number, ...at: [lane: number, z: number, speed: number][]) {
  const cars = at.map(([lane, z, speed], i) => { const v = new Vehicle(SPECS[0], 0x888888); v.lane = lane; v.slot = i; v.place(laneX(lane, 1), z, 0, speed); return v; });
  const ctx = {
    scene: new Scene(), events: new EventBus(), physics: new PhysicsWorld(), vehicles: cars, items: [], time: 0, timeScale: 1, random: mulberry(seed),
  } as unknown as GameContext;
  addStatics(ctx.physics);
  for (const v of cars) ctx.physics.add(v.body);
  const drivers = new DriverSystem(), damage = new DamageSystem(), fire = new Burning();
  drivers.init(ctx); void fire.init(ctx); drivers.fires = fire.hearths;
  const step = () => {
    drivers.preStep(ctx, DT); for (const v of cars) v.preStep(DT);
    ctx.physics.step(16);
    for (const v of cars) v.postStep(DT);
    damage.postStep(ctx, DT); fire.postStep(ctx, DT); ctx.time += DT;
  };
  const run = (until: () => boolean, max: number) => { for (const end = ctx.time + max; ctx.time < end && !until();) step(); return until(); };
  /** A bottle breaks here, on this car if given. */
  const smash = (point: Vector3, car?: Vehicle) => {
    const item = new Item(BOTTLE), velocity = new Vector3(0, -8, -6);
    ctx.events.emit('itemThrown', { item });
    if (car) ctx.events.emit('itemHitVehicle', { item, vehicle: car, point, normal: new Vector3(0, 1, 0), impulse: 12, speed: 12 } as never);
    ctx.events.emit('itemBroke', { item, point, velocity } as never);
  };
  return { ctx, cars, drivers, fire, run, smash };
}

describe('a petrol bomb', () => {
  it('burns on the road for a while and goes out, and can be put on tape', () => {
    const { ctx, fire, run, smash } = road(3);
    smash(new Vector3(-7, 0, -20));
    run(() => false, 2);
    expect(fire.hearths[0].heat).toBe(1);
    const was = fire.snapshot(), age = was[0].age;
    run(() => false, 1);
    expect(was[0].age).toBe(age);
    const now = fire.snapshot(); fire.restore(was);
    expect(fire.patches[0].age).toBe(age);
    fire.restore(now);
    expect(run(() => !fire.hearths.length, 16)).toBe(true);
    expect(ctx.time).toBeGreaterThan(12);
  });

  it('never burns through the median barrier', () => {
    const { fire, smash } = road(4);
    smash(new Vector3(-0.8, 0, -20));
    const { spots } = fire.patches[0];
    for (let i = 0; i < spots.length; i += 4) expect(spots[i]).toBeLessThan(-0.35);
  });

  it('makes a driver steer or brake for the flames, not through them', () => {
    const { ctx, cars: [v], run, smash } = road(5, [1, -90, 28]);
    smash(new Vector3(v.position.x, 0, -20));
    run(() => v.position.z > -21 || v.speed < 1, 8);
    expect(Math.abs(v.position.x - laneX(1, 1)) > 1.2 || v.speed < 20).toBe(true);
    expect(ctx.time).toBeGreaterThan(1);
  });

  it('sets a car alight: the driver stops, gets out, and whoever catches fire drops, rolls and gets up again', () => {
    let burnt = 0, came = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const { ctx, cars: [v], drivers, run, smash } = road(seed, [1, -60, 27]), witness = new Witness(), stages: [string, number][] = [];
      witness.listen(ctx.events, () => ctx.time);
      // Passengers have their own test.
      ctx.events.on('personBurns', (e) => { if (!e.seat) stages.push([e.stage, ctx.time]); });
      run(() => false, 0.5);
      smash(v.toWorld(0.3, 1, 1.2), v);
      const p: Person = drivers.driverOf(v)!;
      const watch = () => { witness.watch(ctx.time, (c, out, seat) => c === v && !seat && p.state !== 'seat' && (out.copy(p.position), true)); return false; };
      expect(run(() => v.alight > 0.5, 1)).toBe(true);
      expect(run(() => p.out || watch(), 12), `seed ${seed} gets out`).toBe(true); came++;
      if (!run(() => p.burning || watch(), 2)) { expect(p.char).toBe(0); continue; }
      burnt++;
      const from = p.position.clone(); let far = 0;
      expect(run(() => { far = Math.max(far, p.position.distanceTo(from)); return p.state === 'douse' || watch(); }, 11), `seed ${seed} drops`).toBe(true);
      expect(far).toBeGreaterThan(2);
      expect(run(() => (p.state === 'foot' && !p.burning) || watch(), 14), `seed ${seed} is up again`).toBe(true);
      expect(stages.map((s) => s[0])).toEqual(['alight', 'drop', 'out']);
      expect(stages[2][1] - stages[0][1]).toBeLessThan(BURNS_FOR);
      expect(p.fire).toBe(0); expect(p.char).toBeGreaterThan(0.4); expect(p.conscious).toBe(true);
      expect(Math.abs(p.position.x)).toBeLessThan(RAIL_X);
      const what = witness.pick(0, ctx.time)!;
      expect(what.strike.car).toBe(v); const own = what.burns.filter((b) => !b.seat);
      expect(own).toHaveLength(1);
      expect(own[0].down).toBeCloseTo(stages[1][1], 5); expect(witness.waiting(ctx.time + 2)).toBe(false);
    }
    expect(came).toBe(6); expect(burnt).toBeGreaterThan(1);
  });

  it('drives passengers out too, each by their own door, and every one who burns puts it out', () => {
    let cars = 0, burnt = 0;
    for (let seed = 1; cars < 4; seed++) {
      const { ctx, cars: [v], drivers, run, smash } = road(seed, [1, -60, 27]), witness = new Witness(), stages = new Map<number, string[]>();
      run(() => false, 0.1);
      const riders = drivers.riders.get(v);
      if (!riders) continue;
      cars++;
      witness.listen(ctx.events, () => ctx.time);
      ctx.events.on('personBurns', (e) => stages.set(e.seat!, [...(stages.get(e.seat!) ?? []), e.stage]));
      smash(v.toWorld(0.3, 1, 1.2), v);
      const all = [...drivers.everyone()];
      expect(run(() => all.every((p) => p.out), 14), `seed ${seed} gets out`).toBe(true);
      for (const p of riders) expect(Math.sign(v.toLocal(p.position, new Vector3()).x), `seed ${seed}`).toBe(p.place.side);
      run(() => { witness.watch(ctx.time, (_, out, seat) => { const p = all.find((q) => q.place.index === seat)!; out.copy(p.position); return p.out; }); return false; }, 22);
      for (const p of all) {
        expect(p.burning).toBe(false);
        const s = stages.get(p.place.index) ?? [];
        expect(p.char > 0).toBe(s.length > 0);
        if (s.length) { expect(s[0]).toBe('alight'); expect(s[s.length - 1]).toBe('out'); if (p.place.index) burnt++; }
      }
      expect(new Set(witness.burns.map((b) => b.seat)).size).toBe(witness.burns.length); expect(witness.burns).toHaveLength(stages.size);
      expect(witness.waiting(ctx.time + 2)).toBe(false);
    }
    expect(burnt).toBeGreaterThan(0);
  });
});

it('rolls over and back without a jump, and ends where it began', () => {
  let last = rolled(0);
  for (let t = 0; t < ROLLED + 1; t += 0.02) { const r = rolled(t); expect(Math.abs(r - last)).toBeLessThan(0.05); last = r; }
  expect(rolled(DOWN)).toBe(0); expect(rolled(ROLLED)).toBeCloseTo(0, 6);
});

it('rolls like a wheel: the body turns the way it travels, to either side and back', async () => {
  const b = await new Response((await fetch(dan)).body!.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const sk = new Skeleton(JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, new DataView(b).getUint32(0, true)))).joints);
  for (const way of [1, -1] as const) {
    const { ctx, cars: [v], drivers, run } = road(3, [1, -30, 0]), body = new FootBody(0.5), pose = new Pose();
    drivers.oust(ctx, v);
    const p = drivers.driverOf(v)!; p.ignite(ctx);
    expect(run(() => p.state === 'douse', 15)).toBe(true);
    // Somewhere with room to both sides, across the road, whatever way they face.
    p.position.set(-8, 0, 60); p.yaw = 0.4; p.rollWay = way;
    const was = p.position.clone(), back = new Vector3(), old = new Vector3(), q = new Quaternion(), go = new Vector3(), sides = new Set<number>();
    let good = 0, bad = 0;
    run(() => {
      if (p.state !== 'douse') return true;
      body.update(p, sk, null as never, DT, pose);
      back.set(0, 0, -1).applyQuaternion(pose.rot[0]).applyQuaternion(q.setFromRotationMatrix(body.matrix));
      go.subVectors(p.position, was);
      if (p.time > DOWN + 0.3 && p.time < ROLLED && go.length() > 0.004) {
        // What is on top moves by turn x up.
        if (old.cross(back).cross(new Vector3(0, 1, 0)).dot(go) > 0) good++; else bad++;
        sides.add(Math.sign(go.x));
      }
      was.copy(p.position); old.copy(back);
      return false;
    }, 8);
    expect(sides.size).toBe(2); expect(good).toBeGreaterThan(50); expect(bad).toBe(0);
  }
}, 30000);
