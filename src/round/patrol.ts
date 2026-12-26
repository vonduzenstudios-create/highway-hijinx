import type { GameContext } from '../core/context';
import type { Traffic } from '../vehicles/traffic';
import { POLICE } from '../vehicles/spec';
import { Vehicle } from '../vehicles/vehicle';
import { BRIDGE } from '../world/road';

/** The right-hand lane of the road over the bridge, metres from its middle, and how high the wheels stand. */
const LANE = 1.6, HIGH = BRIDGE.deck + 0.012;
/** Where the siren is first heard and where it is when they are nearly there, metres. */
const FAR = 380, CLOSE = 75;
/** How hard they brake, m/s². */
const BRAKING = 8;

/**
 * The patrol car on the bridge. Physics only knows the highway below, so this one is only seen and heard (`ctx.extras`)
 * and runs along the bridge as if on rails.
 */
export class Patrol {
  car: Vehicle | null = null;
  /** The way it drives, along x. */
  private way: 1 | -1 = 1;
  private x = 0;
  private speed = 0;
  /** Where it stops, or null when it only drives past. */
  private stop: number | null = null;
  private drawn = false;

  constructor(private traffic: Pick<Traffic, 'show' | 'hide'>) {}

  private get(ctx: GameContext): Vehicle {
    if (this.car) return this.car;
    const v = this.car = new Vehicle(POLICE, POLICE.colors[0]);
    v.pilot = 'police'; v.police = { lights: true, siren: 1 }; v.dirt = 0.1; v.plate = 7;
    (ctx.extras ??= []).push(v);
    return v;
  }

  /** Only a siren for now, that gets nearer: `near` runs from 0 to 1. */
  approach(ctx: GameContext, way: 1 | -1, near: number): void { this.get(ctx); this.way = way; this.x = -way * (FAR + (CLOSE - FAR) * near); this.speed = 0; this.put(); }

  /** Comes along the bridge from `metres` away and pulls up at `x`, or drives on past it. */
  drive(ctx: GameContext, way: 1 | -1, x: number, metres: number, speed: number, stops: boolean): void {
    this.get(ctx); this.way = way; this.x = x - way * metres; this.speed = speed; this.stop = stops ? x : null;
    if (!this.drawn) { this.drawn = true; this.traffic.show(this.car!); }
    this.put();
  }

  update(dt: number): void {
    if (!this.car || !this.drawn) return;
    const { car } = this, left = this.stop === null ? Infinity : (this.stop - this.x) * this.way, c = car.controls;
    const most = Math.sqrt(2 * BRAKING * Math.max(0, left));
    c.brake = most < this.speed || left < 0.05 ? 1 : 0;
    this.speed = Math.min(this.speed, most);
    this.x += this.way * this.speed * dt;
    for (const w of car.wheels) w.spin += (this.speed * dt) / car.spec.wheelRadius;
    this.put();
  }

  private put(): void {
    const v = this.car!;
    v.place(this.x, this.way * LANE, (this.way * Math.PI) / 2, this.speed);
    v.raise(HIGH);
  }

  clear(ctx: GameContext): void {
    if (!this.car) return;
    if (this.drawn) this.traffic.hide(this.car);
    ctx.extras = ctx.extras?.filter((v) => v !== this.car);
    this.car = null; this.drawn = false; this.stop = null;
  }
}
