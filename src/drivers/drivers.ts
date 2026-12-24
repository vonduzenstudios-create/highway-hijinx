import { Vector3 } from 'three';
import type { GameContext, System } from '../core/context';
import type { Vehicle } from '../vehicles/vehicle';
import { DriverBrain } from './brain';
import { DriverFigures } from './figures';
import { CarBlock, CAST, Person, type Scene } from './person';

/** Puts a person in every car and feeds them what they can see, hear and feel. */
export class DriverSystem implements System {
  readonly brains = new Map<Vehicle, DriverBrain>();
  readonly people = new Map<Vehicle, Person>();
  /** Drawing needs a browser; the people themselves do not. */
  readonly figures = typeof document === 'undefined' ? null : new DriverFigures();
  private scene: Scene = { culprit: null, falling: [], blocks: [] };
  private blocks = new Map<Vehicle, CarBlock>();
  private walkers: Person[] = [];
  /** Whom the last few drivers looked like, so twins do not queue up together. */
  private recent: number[] = [];

  init(ctx: GameContext): Promise<void> | void {
    ctx.events.on('itemThrown', (e) => { this.scene.culprit = (this.scene.culprit ?? new Vector3()).copy(e.item.position); });
    ctx.events.on('roundPhase', (e) => {
      if (e.phase === 'play') this.scene.culprit = null;
      if (e.phase === 'getaway') for (const p of this.people.values()) p.alarm(ctx, this.scene);
    });
    ctx.events.on('vehicleCrashed', (e) => {
      for (const b of this.brains.values()) {
        const d = b.car.position.distanceTo(e.point);
        // Heads turn on both sides of the road. Whether to brake is up to what each driver then sees.
        if (b.car !== e.vehicle && d < 70) b.startle(ctx, e.point, false);
      }
    });
    const hit = (v: Vehicle, impulse: number) => {
      const dv = impulse / v.spec.mass;
      if (dv > 0.12) this.brains.get(v)?.onHit(ctx, dv);
    };
    ctx.events.on('vehicleHit', (e) => hit(e.vehicle, e.impulse));
    ctx.events.on('itemHitVehicle', (e) => { if (e.speed > 3) hit(e.vehicle, e.impulse * 3); });
    if (!this.figures) return;
    ctx.scene.add(this.figures.group);
    return this.figures.load();
  }

  preStep(ctx: GameContext, dt: number): void {
    // Everyone leaves with their car, wherever they have walked to.
    for (const v of this.brains.keys()) if (v.slot < 0) { this.brains.delete(v); this.people.delete(v); this.blocks.delete(v); }
    for (const v of ctx.vehicles) if (!this.brains.has(v)) {
      const b = new DriverBrain(v, ctx);
      this.brains.set(v, b); this.people.set(v, new Person(b, this.pick(ctx), ctx.random)); this.blocks.set(v, new CarBlock(v));
    }
    // Things in the air that will come down in a driver's path.
    const S = this.scene;
    S.falling.length = 0; S.blocks.length = 0; this.walkers.length = 0;
    for (const it of ctx.items) {
      if (!it.airborne) continue;
      const c = it.position, vel = it.velocity;
      const t = (vel.y + Math.sqrt(vel.y * vel.y + 19.6 * Math.max(0, c.y - 0.8))) / 9.81;
      const p = new Vector3(c.x + vel.x * t, 0.8, c.z + vel.z * t);
      S.falling.push({ at: c, land: p, seconds: t });
      for (const b of this.brains.values()) {
        const v = b.car, ahead = (p.z - v.position.z) * v.dir;
        if (ahead < 0 || ahead > 75 || Math.abs(p.x - v.position.x) > 2.4) continue;
        if (ctx.random() < b.traits.attention * dt * 5) b.startle(ctx, c, true);
      }
    }
    for (const v of ctx.vehicles) S.blocks.push(this.blocks.get(v)!);
    for (const p of this.people.values()) if (p.out) this.walkers.push(p);
    for (const b of this.brains.values()) { b.onFoot = this.walkers; b.think(ctx, dt); }
    for (const p of this.people.values()) p.step(ctx, S, dt);
  }

  render(ctx: GameContext, dt: number): void { this.figures?.update(ctx, [...this.people.values()], dt); }

  private pick(ctx: GameContext): number {
    let c = Math.floor(ctx.random() * CAST.length);
    while (this.recent.includes(c)) c = (c + 1) % CAST.length;
    this.recent.push(c); if (this.recent.length > 5) this.recent.shift();
    return c;
  }
}
