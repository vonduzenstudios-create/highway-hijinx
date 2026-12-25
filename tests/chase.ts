import { Scene } from 'three';
import { weatherOf } from '../src/core/weather';
import { mulberry, type GameContext } from '../src/core/context';
import { EventBus } from '../src/core/events';
import { pace } from '../src/drivers/conditions';
import { DriverSystem } from '../src/drivers/drivers';
import { H, PhysicsWorld } from '../src/physics/world';
import { Officer } from '../src/police/officer';
import { Pursuit } from '../src/police/pursuit';
import { DamageSystem } from '../src/vehicles/damage';
import { SPECS } from '../src/vehicles/spec';
import { Vehicle } from '../src/vehicles/vehicle';
import { addStatics, LANES, laneX } from '../src/world/road';

/** How the player drives: metres per second they aim for, whether they weave through traffic, and when they give up. */
export interface Player { speed: number; weaves: boolean; stopsAt?: number }

/** A chase on an endless road without a screen, with someone at the wheel who is no better than a person. */
export function chase(seed: number, how: Player, cars = 26, weather = weatherOf('clear')) {
  const ctx = {
    scene: new Scene(), events: new EventBus(), physics: new PhysicsWorld(), vehicles: [], items: [], time: 0, timeScale: 1, weather, random: mulberry(seed),
  } as unknown as GameContext;
  addStatics(ctx.physics, weather);
  for (const s of ctx.physics.statics) if (s.max[2] > 600) { s.min[2] = -20000; s.max[2] = 20000; }
  // No bridge in the way of a long drive.
  ctx.physics.statics.splice(0, ctx.physics.statics.length, ...ctx.physics.statics.filter((s) => s.max[2] > 600));
  const drivers = new DriverSystem(), damage = new DamageSystem();
  drivers.init(ctx);
  let slot = 0;
  const garage = {
    add(c: GameContext, v: Vehicle) { v.slot = slot++; v.weather = weather; c.vehicles.push(v); c.physics.add(v.body); return true; },
    remove(c: GameContext, v: Vehicle) { v.slot = -1; c.vehicles.splice(c.vehicles.indexOf(v), 1); c.physics.remove(v.body); },
  };
  const me = new Vehicle(SPECS[0], 0);
  me.pilot = 'player'; me.dir = 1; me.lane = 1;
  me.place(laneX(1, 1), 0, 0, 30);
  garage.add(ctx, me);
  const spawn = (z: number) => {
    const lane = Math.floor(ctx.random() * LANES), x = laneX(lane, 1);
    if (ctx.vehicles.some((v) => Math.abs(v.position.x - x) < 2.5 && Math.abs(v.position.z - z) < 16)) return;
    const v = new Vehicle(SPECS[Math.floor(ctx.random() * 3)], 0);
    v.lane = lane; v.dir = 1; v.place(x, z, 0, (31 - lane * 2 + ctx.random() * 2) * pace(weather));
    garage.add(ctx, v);
  };
  for (let z = -120; z < 300; z += 420 / cars) spawn(z);
  const pursuit = new Pursuit(garage);
  // Whoever steers after something that is always 200 m ahead weaves through traffic like a decent driver.
  const carrot = new Vehicle(SPECS[0], 0), hands = new Officer(me, carrot, 1, ctx);
  const steer = (dt: number) => {
    const stop = how.stopsAt !== undefined && ctx.time > how.stopsAt, x = laneX(how.weaves ? Math.floor(ctx.time / 5) % LANES : 1, 1);
    carrot.place(x, me.position.z + 200, 0, how.speed);
    hands.think(ctx, [], dt, stop ? 0 : how.speed);
    if (stop) { me.controls.throttle = 0; me.controls.brake = 0.7; }
  };
  const log = { contacts: 0, sent: 0, wrecked: 0, gaps: [] as number[], crashed: 0, ms: 0, steps: 0 };
  let rubbed = -9;
  ctx.events.on('vehicleHit', (e) => {
    const both = [e.vehicle, e.other];
    if (e.impulse > 400 && both.includes(me) && both.some((v) => v?.police) && ctx.time > rubbed + 0.5) { log.contacts++; rubbed = ctx.time; }
  });
  ctx.events.on('vehicleCrashed', (e) => { if (e.vehicle.pilot === 'traffic') log.crashed++; });
  ctx.events.on('pursuit', (e) => { if (e.state === 'chase') log.sent++; });
  const step = 16 * H;
  const run = (sec: number, each?: () => void) => {
    for (const end = ctx.time + sec; ctx.time < end && pursuit.state !== 'escaped' && pursuit.state !== 'caught'; ctx.time += step) {
      const t0 = performance.now();
      drivers.preStep(ctx, step); steer(step); pursuit.preStep(ctx, step);
      for (const v of [...ctx.vehicles]) {
        const d = v.position.z - me.position.z;
        if (v.pilot === 'traffic' && (d < -160 || d > 330)) garage.remove(ctx, v); else v.preStep(step);
      }
      if (ctx.vehicles.length < cars) spawn(me.position.z + 300);
      ctx.physics.step(16);
      for (const v of ctx.vehicles) v.postStep(step);
      damage.postStep(ctx, step);
      log.ms += performance.now() - t0; log.steps++;
      if (log.steps % 60 === 0) log.gaps.push(Math.min(999, ...pursuit.officers.filter((o) => !o.out).map((o) => o.gap)));
      each?.();
    }
    log.wrecked = pursuit.officers.filter((o) => o.out).length;
  };
  return { ctx, me, pursuit, garage, run, log, start: () => pursuit.start(ctx, me) };
}
