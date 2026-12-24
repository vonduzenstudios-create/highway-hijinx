import { Vector3 } from 'three';
import type { GameContext, System } from '../core/context';
import type { Vehicle } from '../vehicles/vehicle';
import { DriverBrain } from './brain';
import { DriverFigures } from './figures';

const p = new Vector3();

/** Puts a person in every car and feeds them what they can see, hear and feel. */
export class DriverSystem implements System {
  readonly brains = new Map<Vehicle, DriverBrain>();
  readonly figures = new DriverFigures();

  init(ctx: GameContext): void {
    ctx.scene.add(this.figures.group);
    ctx.events.on('vehicleCrashed', (e) => {
      for (const b of this.brains.values()) {
        const d = b.car.position.distanceTo(e.point);
        const ahead = (e.point.z - b.car.position.z) * b.car.dir;
        // Heads turn on both sides of the road; only those driving into it brake.
        if (b.car !== e.vehicle && d < 70) b.startle(ctx, e.point, ahead > 0 && ahead < 60 && b.car.dir === e.vehicle.dir && Math.abs(e.point.x - b.car.position.x) < 4.5);
      }
    });
    const hit = (v: Vehicle, impulse: number) => {
      const dv = impulse / v.spec.mass;
      if (dv > 0.12) this.brains.get(v)?.onHit(ctx, dv);
    };
    ctx.events.on('vehicleHit', (e) => hit(e.vehicle, e.impulse));
    ctx.events.on('itemHitVehicle', (e) => { if (e.speed > 3) hit(e.vehicle, e.impulse * 3); });
  }

  preStep(ctx: GameContext, dt: number): void {
    for (const v of this.brains.keys()) if (v.slot < 0) this.brains.delete(v);
    for (const v of ctx.vehicles) if (!this.brains.has(v)) this.brains.set(v, new DriverBrain(v, ctx));
    // Things in the air that will come down in a driver's path.
    for (const it of ctx.items) {
      if (!it.airborne) continue;
      const c = it.position, vel = it.velocity;
      const t = (vel.y + Math.sqrt(vel.y * vel.y + 19.6 * Math.max(0, c.y - 0.8))) / 9.81;
      p.set(c.x + vel.x * t, 0.8, c.z + vel.z * t);
      for (const b of this.brains.values()) {
        const v = b.car, ahead = (p.z - v.position.z) * v.dir;
        if (ahead < 0 || ahead > 75 || Math.abs(p.x - v.position.x) > 2.4) continue;
        if (ctx.random() < b.traits.attention * dt * 5) b.startle(ctx, c, true);
      }
    }
    for (const b of this.brains.values()) b.think(ctx, dt);
  }

  render(_ctx: GameContext, dt: number): void { this.figures.update(this.brains.values(), dt); }
}
