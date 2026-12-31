import { Scene } from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { mulberry, type GameContext } from '../src/core/context';
import { EventBus } from '../src/core/events';
import { Drive, type Chase } from '../src/drive/drive';
import type { Wish } from '../src/drive/handling';
import { DriverSystem } from '../src/drivers/drivers';
import { H, PhysicsWorld } from '../src/physics/world';
import type { Handover } from '../src/round/acts';
import { DamageSystem } from '../src/vehicles/damage';
import { Traffic } from '../src/vehicles/traffic';
import { bending, lookFrom, lookStraight, shiftX } from '../src/world/bend';
import { addStatics, groundHeight, laneX, PERIOD, SHOULDER_X } from '../src/world/road';

/** The drive without a screen. `empty` keeps other cars off the road. */
function wheel(seed: number, dir: 1 | -1 = 1, empty = false) {
  const ctx = {
    scene: new Scene(), events: new EventBus(), physics: new PhysicsWorld(), vehicles: [], items: [], time: 0, timeScale: 1, random: mulberry(seed),
  } as unknown as GameContext;
  addStatics(ctx.physics);
  const drivers = new DriverSystem(), traffic = new Traffic(), damage = new DamageSystem(), host = { environment: { endless: false }, traffic };
  const drive = new Drive(host);
  if (empty) (traffic as unknown as { spawn: () => null }).spawn = () => null; else traffic.init(ctx);
  drivers.init(ctx);
  const car = traffic.deliver(ctx, -dir * SHOULDER_X, dir * 34, dir);
  car.pilot = 'player'; car.dirt = 0;
  drivers.oust(ctx, car);
  ctx.events.emit('roundPhase', { phase: 'drive', round: 1 });
  const from = { car, dir, pursued: false, round: 1, figure: {}, runner: {} };
  drive.start(ctx, from as unknown as Handover);
  const wish: Wish = { left: false, right: false, gas: false, brake: false, handbrake: false };
  (drive as unknown as { wish: () => Wish }).wish = () => wish;
  /** One frame of so many physics steps. */
  const frame = (n: number) => {
    for (const s of [drivers, drive, traffic]) s.preStep(ctx, n * H);
    ctx.physics.step(n);
    for (const s of [drive, traffic, damage]) s.postStep(ctx, n * H);
    ctx.time += n * H;
  };
  const run = (sec: number, each?: () => void) => { for (const end = ctx.time + sec; ctx.time < end - 1e-9;) { each?.(); frame(16); } };
  /** Metres to the left of the middle of a lane. */
  const beside = (lane: number) => (car.position.x - laneX(lane, dir)) * dir;
  /** Angle between car and road. */
  const yaw = () => Math.atan2(car.forward.x * dir, car.forward.z * dir);
  return { ctx, car, drive, wish, run, frame, beside, yaw, host, pursue: () => { from.pursued = true; } };
}

/** Someone who can drive: goes for the lane with the most room. */
function weave(w: ReturnType<typeof wheel>) {
  const { car, ctx, wish } = w;
  let lane = 1;
  return () => {
    const room = [0, 1, 2].map((l) => {
      let r = 140;
      for (const o of ctx.vehicles) {
        const ahead = (o.position.z - car.position.z) * car.dir;
        if (o !== car && ahead > -6 && Math.abs(o.position.x - laneX(l, car.dir)) < 2.4) r = Math.min(r, ahead - 5 - (car.speed - o.velocity.z * car.dir) * 0.8);
      }
      return r;
    });
    const at = [0, 1, 2].reduce((a, b) => (Math.abs(w.beside(b)) < Math.abs(w.beside(a)) ? b : a));
    lane = [0, 1, 2].filter((l) => Math.abs(l - at) < 2 && (l === at || room[l] > 6)).reduce((a, b) => (room[b] > room[a] + (a === lane ? 15 : 0) ? b : a), at);
    const aim = w.beside(lane) + car.velocity.x * car.dir * 0.5;
    wish.right = aim > 0.5; wish.left = aim < -0.5; wish.gas = car.speed < 8 || (room[at] > 4 && (car.speed < 45 || room[at] > 60)); wish.brake = room[at] < -6 && car.speed > 10;
  };
}

afterEach(() => { bending.amount = 0; });

describe('the wheel', () => {
  for (const dir of [1, -1] as const) it(`pulls out, holds its lane through bends and changes lanes, dir ${dir}`, () => {
    const w = wheel(1, dir, true), { wish, car } = w;
    wish.gas = true;
    // Off the hard shoulder.
    w.run(6, () => { wish.left = w.beside(2) < -0.4; expect(Math.abs(w.yaw())).toBeLessThan(0.75); });
    wish.left = false;
    expect(car.speed).toBeGreaterThan(20);
    w.run(1.5);
    const x = car.position.x;
    let off = 0;
    w.run(6, () => { off = Math.max(off, Math.abs(car.position.x - x)); });
    // A bend tugs at it, but slowly.
    expect(off).toBeLessThan(3.5);
    expect(Math.abs(w.yaw())).toBeLessThan(0.05);
    // One lane over within two seconds.
    const from = car.position.x;
    wish.left = true;
    w.run(0.8);
    wish.left = false;
    w.run(0.8);
    expect((car.position.x - from) * dir).toBeGreaterThan(2.4);
    expect(car.crashed).toBe(false);
  }, 30000);

  for (const v of [20, 35, 50]) it(`changes lanes without swinging back, at ${v} m/s`, () => {
    const w = wheel(1, 1, true), { car, wish } = w;
    w.run(0.2);
    car.place(laneX(1, 1), car.position.z, 0, v); wish.gas = v > 45;
    w.run(1.5);
    const x = car.position.x;
    let back = 0;
    wish.left = true; w.run(0.5); wish.left = false;
    w.run(2.5, () => { back = Math.min(back, w.yaw()); });
    expect(car.position.x - x).toBeGreaterThan(1.8);
    expect(back).toBeGreaterThan(-0.02);
    expect(Math.abs(car.velocity.x)).toBeLessThan(0.35);
  });

  it('still runs straight once it is bent', () => {
    const w = wheel(1, 1, true), { car, wish } = w;
    w.run(0.2);
    car.place(-3.4, car.position.z, 0.14, 33); wish.gas = true;
    w.run(6);
    expect(car.crashed).toBe(true);
    let least = 9, most = -9;
    w.run(4, () => { least = Math.min(least, w.yaw()); most = Math.max(most, w.yaw()); });
    expect(most - least).toBeLessThan(0.06);
  });

  it('keeps the hands still on a straight road, however uneven the frames, also in a bent car', () => {
    for (const hurt of [false, true]) {
      const w = wheel(1, 1, true), { car, wish } = w;
      w.run(0.2);
      car.place(-3.4, car.position.z, hurt ? 0.14 : 0, 33); wish.gas = true;
      // Away from the wall it was bent on, and up to speed.
      w.run(2); wish.right = hurt; w.run(0.6); wish.right = false; w.run(7);
      expect(car.crashed).toBe(hurt);
      const seen: number[] = [], steer: number[] = [];
      for (let i = 0; i < 90; i++) { w.frame([16, 16, 32, 16, 20][i % 5]); seen.push(car.helm); steer.push(car.controls.steer); }
      const shake = (a: number[]) => Math.max(...a.slice(2).map((x, i) => Math.abs(x - 2 * a[i + 1] + a[i])));
      expect(shake(steer)).toBeLessThan(0.002);
      expect(shake(seen)).toBeLessThan(0.0003);
    }
  });

  it('leaves a wall it was driven into, and backs up', () => {
    const w = wheel(2, 1, true), { wish, car } = w;
    wish.gas = wish.left = true;
    w.run(9);
    expect(car.crashed).toBe(true);
    wish.left = false; wish.gas = false; wish.brake = true;
    w.run(6);
    expect(car.velocity.dot(car.forward)).toBeLessThan(-1);
    wish.brake = false; wish.gas = wish.right = true;
    w.run(3);
    expect(w.beside(0)).toBeLessThan(0.5);
  }, 30000);
});

describe('the way out', () => {
  it('has traffic all along, and ends when he is far enough away', () => {
    const w = wheel(5), go = weave(w), { car, ctx } = w;
    let thin = 99;
    w.run(16, () => { go(); if (w.drive.time > 5) thin = Math.min(thin, ctx.vehicles.filter((o) => o.dir === 1 && o.position.z > car.position.z).length); });
    expect(thin).toBeGreaterThan(2);
    expect(w.drive.outcome).toBeNull();
    // Skip most of the way.
    w.drive.gone = 1690;
    w.run(4, go);
    expect(w.drive.outcome).toBe('away');
    expect(w.host.environment.endless).toBe(true);
    w.drive.reset(ctx);
    expect(w.host.environment.endless).toBe(false);
    expect(bending.amount).toBe(0);
  }, 60000);

  it('keeps pulling after a bump that bends the front', () => {
    const w = wheel(1, 1, true), { car, ctx, wish } = w;
    w.run(0.2);
    car.place(laneX(1, 1), car.position.z, 0, 27);
    const other = w.host.traffic.deliver(ctx, laneX(1, 1), car.position.z + 14, 1);
    other.pilot = 'player'; other.controls.throttle = 0; other.controls.brake = 1;
    w.run(1.5);
    ctx.vehicles.splice(ctx.vehicles.indexOf(other), 1); ctx.physics.remove(other.body);
    wish.gas = true;
    let died = false;
    ctx.events.on('engineDied', ({ vehicle }) => { died ||= vehicle === car; });
    // Longer than a leak used to take to kill the engine.
    w.run(22);
    expect(died).toBe(false);
    expect(car.damage).toBeGreaterThan(0.1);
    expect(car.speed).toBeGreaterThan(45);
  }, 30000);

  it('stops the car when the police have him', () => {
    const w = wheel(3, 1, true);
    let state: Chase['state'] = 'idle', cleared = 0;
    w.drive.chase = { get state() { return state; }, start: () => { state = 'chase'; }, hold: 0, lost: 0, preStep: () => {}, clear: () => { cleared++; } };
    w.pursue();
    w.wish.gas = true;
    w.run(14);
    expect(state).toBe('chase');
    state = 'caught';
    w.run(8);
    expect(w.drive.outcome).toBe('caught');
    expect(w.car.speed).toBeLessThan(0.5);
    w.drive.reset(w.ctx);
    expect(cleared).toBe(1);
  }, 30000);
});

describe('the endless road', () => {
  it('repeats exactly, so scenery can be carried along', () => {
    for (const x of [-60, -22, 25, 90]) for (const z of [-700, 13, 420]) expect(groundHeight(x, z + PERIOD)).toBeCloseTo(groundHeight(x, z), 6);
  });
  it('is straight when nobody drives', () => {
    bending.amount = 0;
    lookFrom(0);
    expect(shiftX(500)).toBeCloseTo(0, 9);
    bending.amount = 1;
    lookFrom(0);
    expect(Math.abs(shiftX(500))).toBeGreaterThan(1);
  });
  it('leaves no bend behind for pictures of a room', () => {
    bending.amount = 1;
    lookFrom(1700);
    expect(Math.abs(shiftX(0))).toBeGreaterThan(10);
    lookStraight();
    expect(shiftX(0)).toBeCloseTo(0, 9);
  });
});
