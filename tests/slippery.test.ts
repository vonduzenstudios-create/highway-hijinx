import { Quaternion, Scene, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { mulberry, type GameContext } from '../src/core/context';
import { EventBus } from '../src/core/events';
import { weatherOf, type WeatherKind } from '../src/core/weather';
import { Handling } from '../src/drive/handling';
import { DriverSystem } from '../src/drivers/drivers';
import { glimpse, pace, visible } from '../src/drivers/conditions';
import { Burning } from '../src/fx/burning';
import { H, PhysicsWorld } from '../src/physics/world';
import { CATALOG } from '../src/throwing/catalog';
import { Item } from '../src/throwing/item';
import { ItemSystem } from '../src/throwing/items';
import { DamageSystem } from '../src/vehicles/damage';
import { SPECS } from '../src/vehicles/spec';
import { Traffic } from '../src/vehicles/traffic';
import { Vehicle } from '../src/vehicles/vehicle';
import { addStatics, laneX } from '../src/world/road';

const D = 16 * H;
/** An empty road without a screen. */
function outside(kind: WeatherKind, seed = 1) {
  const weather = weatherOf(kind), ctx = {
    scene: new Scene(), events: new EventBus(), physics: new PhysicsWorld(), vehicles: [], items: [], weather, time: 0, timeScale: 1, random: mulberry(seed),
  } as unknown as GameContext;
  addStatics(ctx.physics, weather);
  return ctx;
}
function car(kind: WeatherKind, speed: number, modern = true) {
  const v = new Vehicle(SPECS[0], 0);
  v.weather = weatherOf(kind); v.airbags = modern; v.dir = 1; v.place(laneX(1, 1), 0, 0, speed);
  return v;
}
const step = (v: Vehicle) => { v.preStep(D); v.postStep(D); };
/** Metres to stand still with the pedal on the floor. */
function stop(kind: WeatherKind, modern: boolean): number {
  const v = car(kind, 28, modern);
  v.controls.brake = 1;
  for (let i = 0; i < 1200 && v.speed > 0.2; i++) step(v);
  return v.position.z;
}

describe('a slippery road', () => {
  it('takes longer to stop on, the worse it gets, and longest in an old car', () => {
    const all = (['clear', 'rain', 'snow', 'hail', 'blizzard'] as const).map((k) => stop(k, false));
    for (let i = 1; i < all.length; i++) expect(all[i]).toBeGreaterThan(all[i - 1] * (i === 2 ? 0.95 : 1.1));
    expect(stop('rain', true)).toBeLessThan(stop('rain', false) * 0.8);
    expect(stop('blizzard', true)).toBeGreaterThan(105); expect(stop('blizzard', true)).toBeLessThan(140);
  });
  it('still lets the player change lanes without swinging back', () => {
    for (const kind of ['rain', 'hail', 'blizzard'] as const) for (const speed of [15, 35]) {
      const v = car(kind, speed), h = new Handling(), w = { left: false, right: false, gas: speed > 30, brake: false, handbrake: false };
      v.pilot = 'player'; v.grip = 1.3; v.tune = 1.9;
      const x = v.position.x, run = (sec: number, each?: () => void) => { for (let t = 0; t < sec; t += D) { h.step(v, w, D); step(v); each?.(); } };
      run(0.5); w.left = true; run(0.8); w.left = false;
      let back = 0;
      run(5, () => { back = Math.min(back, v.forward.x); });
      expect(v.position.x - x).toBeGreaterThan(1.2);
      expect(back).toBeGreaterThan(-0.02);
      expect(Math.abs(v.velocity.x)).toBeLessThan(0.3);
    }
  });
});

describe('people in bad weather', () => {
  it('slow down, and see lamps before they see what is dark', () => {
    expect(pace(weatherOf())).toBe(1); expect(visible(weatherOf(), false)).toBe(Infinity); expect(glimpse(weatherOf())).toBe(90);
    expect(pace(weatherOf('rain'))).toBeLessThan(0.97); expect(pace(weatherOf('blizzard'))).toBeLessThan(0.7);
    const night = weatherOf('clear', true);
    expect(visible(night, false)).toBeLessThan(100); expect(visible(night, true)).toBe(Infinity); expect(glimpse(night)).toBeLessThan(60);
  });
  for (const kind of ['hail', 'blizzard'] as const) it(`have no crashes until something is thrown: ${kind}`, () => {
    const ctx = outside(kind, 8), drivers = new DriverSystem(), traffic = new Traffic(), damage = new DamageSystem();
    traffic.init(ctx); drivers.init(ctx);
    let crashed = 0;
    ctx.events.on('vehicleCrashed', () => crashed++);
    for (; ctx.time < 45; ctx.time += D) { drivers.preStep(ctx, D); traffic.preStep(ctx, D); ctx.physics.step(16); traffic.postStep(ctx, D); damage.postStep(ctx, D); }
    expect(ctx.vehicles.length).toBeGreaterThan(25);
    expect(crashed).toBe(0);
  }, 40000);
});

describe('things in bad weather', () => {
  it('drift with the wind and slide further', () => {
    const fall = (kind: WeatherKind) => {
      const ctx = outside(kind), items = new ItemSystem(), i = new Item(CATALOG.find((d) => d.id === 'watermelon')!);
      i.launch(new Vector3(-7, 8, -6), new Quaternion(), new Vector3(0, 1, -12), new Vector3());
      ctx.items.push(i); ctx.physics.add(i.body);
      let x = NaN;
      for (let k = 0; k < 500; k++) { ctx.physics.step(16); items.postStep(ctx, D); if (i.airborne && i.position.y < 0.5) { x = i.position.x; i.airborne = false; } }
      return { x, z: i.position.z };
    };
    const calm = fall('clear'), storm = fall('blizzard');
    expect(storm.x - calm.x).toBeGreaterThan(0.4); expect(storm.x - calm.x).toBeLessThan(1.5);
    expect(calm.z - storm.z).toBeGreaterThan(2);
  });
  it('burn for a shorter time', () => {
    const burn = (kind: WeatherKind) => {
      const ctx = outside(kind), b = new Burning();
      b.pour(ctx, new Vector3(-5, 0, 0), new Vector3(), 0.75);
      let t = 0;
      for (; b.patches.length; t += 0.1) b.postStep(ctx, 0.1);
      return t;
    };
    expect(burn('rain')).toBeLessThan(burn('clear') * 0.85); expect(burn('blizzard')).toBeGreaterThan(5);
  });
});
