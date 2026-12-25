import { Vector3, type Quaternion } from 'three';
import type { GameContext, System } from '../core/context';
import type { Torch } from '../fx/burning';
import type { Vehicle } from '../vehicles/vehicle';
import { DriverBrain } from './brain';
import { DriverFigures, type PeopleFrame } from './figures';
import { EjectLuck } from './eject';
import { CarBlock, CAST, OFFICER, Person, Wall, type Scene } from './person';

/** Puts a person in every car and feeds them what they can see, hear and feel. */
export class DriverSystem implements System {
  readonly brains = new Map<Vehicle, DriverBrain>();
  readonly people = new Map<Vehicle, Person>();
  /** Drawing needs a browser; the people themselves do not. */
  readonly figures = typeof document === 'undefined' ? null : new DriverFigures();
  private scene: Scene = { culprit: null, falling: [], blocks: [], walls: [], ejectOdds: 0, fires: [] };
  private luck = new EjectLuck();
  /** The player is throwing, and what happens will be shown again. */
  private playing = true;
  private blocks = new Map<Vehicle, CarBlock>();
  private walkers: { position: Vector3; velocity: Vector3 }[] = [];
  private unrest = false;
  /** On a drive only those who are in trouble lose their heads, or the whole highway would pile up behind the player. */
  private calm = false;
  /** Whom the last few drivers looked like, so twins do not queue up together. */
  private recent: number[] = [];

  /** Share of people whom a hard crash can throw out of the car, 0 to 1. */
  get ejectOdds(): number { return this.luck.odds; }
  set ejectOdds(k: number) { this.luck = new EjectLuck(k); }

  /** Burning petrol to brake for, run from and catch fire in. The game hands over the list once. */
  set fires(f: Scene['fires']) { this.scene.fires = f; }

  init(ctx: GameContext): Promise<void> | void {
    ctx.events.on('petrolLit', (e) => { for (const b of this.brains.values()) if (b.car !== e.vehicle && b.car.position.distanceTo(e.point) < 60) b.startle(ctx, e.point, false); });
    ctx.events.on('itemThrown', (e) => { this.unrest = !this.calm; this.scene.culprit = (this.scene.culprit ?? new Vector3()).copy(e.item.position); });
    ctx.events.on('roundPhase', (e) => {
      this.calm = e.phase === 'drive';
      this.playing = e.phase === 'play';
      if (e.phase === 'aftermath') this.luck.roundOver();
      if (e.phase === 'play' || e.phase === 'drive') { this.scene.culprit = null; this.unrest = false; }
      if (e.phase === 'getaway') for (const p of this.people.values()) p.alarm(ctx, this.scene);
    });
    ctx.events.on('vehicleCrashed', (e) => {
      this.unrest = !this.calm;
      for (const b of this.brains.values()) {
        const d = b.car.position.distanceTo(e.point);
        // Heads turn on both sides of the road. Whether to brake is up to what each driver then sees.
        if (b.car === e.vehicle || d > 70) continue;
        b.startle(ctx, e.point, false);
        // A crash ahead makes some jerk the wheel without looking where to, if it is in their way or coming
        // into it. In the next lane it makes them hit the brakes. Further off there is nothing to get away from.
        const ahead = (e.point.z - b.car.position.z) * b.car.dir;
        if (b.car.dir !== e.vehicle.dir || ahead < -3 || ahead > 32 || ctx.random() > 0.75 - 0.4 * b.traits.attention) continue;
        const seconds = Math.max(0.4, ahead / Math.max(5, b.car.speed)), x = e.point.x + e.vehicle.velocity.x * Math.min(1, seconds);
        const aside = Math.min(Math.abs(x - b.car.position.x), Math.abs(e.point.x - b.car.position.x));
        if (aside < 4.4) b.dodge(ctx, e.vehicle.position, x, seconds, aside < 2.6 ? 0.8 : 0);
      }
    });
    ctx.events.on('driverEjected', () => { if (this.playing) this.luck.flew(); });
    const hit = (v: Vehicle, impulse: number, at: Vector3) => {
      const dv = impulse / v.spec.mass;
      if (dv > 0.12) this.brains.get(v)?.onHit(ctx, dv, at);
    };
    ctx.events.on('vehicleHit', (e) => hit(e.vehicle, e.impulse, e.point));
    ctx.events.on('itemHitVehicle', (e) => { if (e.speed > 3) hit(e.vehicle, e.impulse * 3, e.point); });
    if (!this.figures) return;
    ctx.scene.add(this.figures.group);
    return this.figures.load();
  }

  preStep(ctx: GameContext, dt: number): void {
    // Everyone leaves with their car, wherever they have walked to.
    for (const v of this.brains.keys()) if (v.slot < 0) { this.brains.delete(v); this.people.delete(v); this.blocks.delete(v); }
    for (const v of ctx.vehicles) this.meet(ctx, v);
    // Things in the air that will come down in a driver's path.
    const S = this.scene;
    if (!S.walls.length) S.walls = ctx.physics?.statics.map((s) => new Wall(s.min, s.max)) ?? [];
    S.ejectOdds = this.luck.odds;
    S.falling.length = 0; S.blocks.length = 0; this.walkers.length = 0;
    for (const it of ctx.items) {
      if (!it.airborne) continue;
      const c = it.position, vel = it.velocity;
      const t = (vel.y + Math.sqrt(vel.y * vel.y + 19.6 * Math.max(0, c.y - 0.8))) / 9.81;
      const p = new Vector3(c.x + vel.x * t, 0.8, c.z + vel.z * t);
      S.falling.push({ at: c, land: p, seconds: t });
      for (const b of this.brains.values()) {
        const v = b.car, ahead = (c.z - v.position.z) * v.dir;
        if (ahead < 1 || ahead > 90 || v.crashed) continue;
        // Would the car be under it when it comes down, or run into it just after?
        const miss = (p.z - v.position.z - v.velocity.z * t) * v.dir, side = Math.abs(p.x - v.position.x - v.velocity.x * t);
        if (side > 2.6 || miss < -4 || miss > 34) continue;
        // The top of the windscreen hides what is still high up and close.
        if (c.y - 1.2 > 0.75 * ahead) continue;
        if (ctx.random() < (0.35 + b.traits.attention) * dt * 9) b.dodge(ctx, c, p.x, t + Math.max(0, miss) / Math.max(5, v.speed));
      }
    }
    for (const v of ctx.vehicles) S.blocks.push(this.blocks.get(v)!);
    for (const p of this.people.values()) if (p.out) this.walkers.push(p);
    this.walkers.push(...this.bystanders);
    for (const b of this.brains.values()) { b.onFoot = this.walkers; b.fires = S.fires; b.unrest = this.unrest; b.think(ctx, dt); }
    for (const p of this.people.values()) p.step(ctx, S, dt);
  }

  /** Gives a car its driver, if it has none yet. */
  private meet(ctx: GameContext, v: Vehicle): void {
    if (this.brains.has(v)) return;
    const b = new DriverBrain(v, ctx);
    this.brains.set(v, b); this.people.set(v, new Person(b, v.police && (this.figures?.crowd.models.length ?? 0) > OFFICER ? OFFICER : this.pick(ctx), ctx.random)); this.blocks.set(v, new CarBlock(v));
  }

  /** Takes the driver out of a car that somebody else wants: pulled out over `seconds` and thrown with that speed, or already standing beside it. */
  oust(ctx: GameContext, car: Vehicle, throwAt: Vector3 | null = null, seconds = 0): void {
    this.meet(ctx, car);
    this.people.get(car)!.oust(ctx, this.scene, throwAt, seconds);
  }

  /** The person who belongs to a car, wherever they are now. */
  driverOf(car: Vehicle): Person | undefined { return this.people.get(car); }

  /** Others on the road whom drivers should not run over. */
  readonly bystanders: { position: Vector3; velocity: Vector3 }[] = [];

  /** Two recorded moments to show instead of the live road, and how far between them. */
  replay: { a: PeopleFrame; b: PeopleFrame; t: number } | null = null;

  render(ctx: GameContext, dt: number): void {
    const r = this.replay;
    if (!r) this.now = ctx.time;
    if (r) this.figures?.playback(r.a, r.b, r.t, ctx.time, ctx.camera); else this.figures?.update(ctx, [...this.people.values()], dt);
  }

  /** What everyone looks like right now, to put in `replay` later. Call after render. */
  capture(): PeopleFrame | null { return this.figures?.capture(this.now) ?? null; }
  private now = 0;

  /** Did this driver set out with glasses on? They may have lost them since. */
  hasGlasses(car: Vehicle): boolean { return !!this.people.get(car)?.glasses; }

  /** The driver's eyes in world space, camera style, live or in a replay. False if nobody is there. */
  eyes(car: Vehicle, position: Vector3, rotation: Quaternion): boolean { return this.figures?.eyes(car, !!this.replay, position, rotation) ?? false; }

  /** The chest of a driver who is outside their car, in world space, live or in a replay. False while they are in it. */
  body(car: Vehicle, position: Vector3): boolean { return this.figures?.body(car, !!this.replay, position) ?? false; }

  /** Everyone who is on fire or still smoking, live or in a replay. */
  torches(): Torch[] { return this.figures?.torches(!!this.replay) ?? []; }

  /** Hides this driver's head, for a camera that sits in it. */
  set pointOfView(car: Vehicle | null) { if (this.figures) this.figures.pointOfView = car; }
  get pointOfView(): Vehicle | null { return this.figures?.pointOfView ?? null; }

  private pick(ctx: GameContext): number {
    let c = Math.floor(ctx.random() * CAST.length);
    while (this.recent.includes(c)) c = (c + 1) % CAST.length;
    this.recent.push(c); if (this.recent.length > 5) this.recent.shift();
    return c;
  }
}
