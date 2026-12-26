import { Vector3, type Quaternion } from 'three';
import { mulberry, type GameContext, type System } from '../core/context';
import type { Torch } from '../fx/burning';
import type { Vehicle } from '../vehicles/vehicle';
import { appraise, heft, Threat } from './appraise';
import { daub } from './daub';
import { DriverBrain } from './brain';
import { glimpse } from './conditions';
import { DriverFigures, type PeopleFrame } from './figures';
import { EjectLuck } from './eject';
import { MAX_PEOPLE } from './people/crowd';
import { CarBlock, CAST, OFFICER, Person, Wall, type Mischief, type Scene } from './person';
import { company, type Place } from './places';
import { Rider } from './rider';

const STILL = new Vector3();

/** Puts a driver in every car and passengers in some, and feeds them what they can see, hear and feel. */
export class DriverSystem implements System {
  readonly brains = new Map<Vehicle, DriverBrain>();
  /** The drivers. */
  readonly people = new Map<Vehicle, Person>();
  /** Who came along. Cars without passengers are missing. */
  readonly riders = new Map<Vehicle, Person[]>();
  private minds = new Map<Vehicle, Rider[]>();
  /** Drawing needs a browser; the people themselves do not. */
  readonly figures = typeof document === 'undefined' ? null : new DriverFigures();
  private scene: Scene = { culprit: null, falling: [], blocks: [], walls: [], standing: [], ejectOdds: 0, fires: [], tricks: { slicks: [], clouds: [], swarms: [] } };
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

  /** Oil to slip on, smoke to get lost in and bees to run from. The game hands it over once. */
  set tricks(t: Mischief) { this.scene.tricks = t; }
  /** Everybody who is on their feet. */
  *outside(): Generator<Person> { for (const p of this.everyone()) if (p.state === 'foot') yield p; }

  init(ctx: GameContext): Promise<void> | void {
    ctx.events.on('petrolLit', (e) => {
      for (const b of this.brains.values()) if (b.car !== e.vehicle && b.car.position.distanceTo(e.point) < 60) { this.minds.get(b.car)?.forEach((r) => r.startle(ctx, e.point)); b.startle(ctx, e.point, false); }
    });
    ctx.events.on('itemThrown', (e) => { this.scene.culprit = (this.scene.culprit ?? new Vector3()).copy(e.item.position); });
    ctx.events.on('roundPhase', (e) => {
      this.calm = e.phase === 'drive';
      this.playing = e.phase === 'play';
      if (e.phase === 'aftermath') this.luck.roundOver();
      if (e.phase === 'play' || e.phase === 'drive') { this.scene.culprit = null; this.unrest = false; }
      if (e.phase === 'getaway') for (const p of this.everyone()) p.alarm(ctx, this.scene);
    });
    ctx.events.on('vehicleCrashed', (e) => {
      this.unrest = !this.calm;
      for (const b of this.brains.values()) {
        const d = b.car.position.distanceTo(e.point);
        // Heads turn on both sides of the road. Whether to brake is up to what each driver then sees.
        if (b.car === e.vehicle || d > Math.min(70, 1.3 * b.car.weather.sight)) continue;
        this.minds.get(b.car)?.forEach((r) => r.startle(ctx, e.point));
        b.startle(ctx, e.point, false);
        // A crash ahead that is in their way or coming into it is something to get away from. In the next lane it
        // is worth a dab on the brakes. Further off they only look.
        const ahead = (e.point.z - b.car.position.z) * b.car.dir;
        if (b.car.dir !== e.vehicle.dir || ahead < -3 || ahead > 32 || ctx.random() > 0.75 - 0.4 * b.traits.attention) continue;
        const seconds = Math.max(0.4, ahead / Math.max(5, b.car.speed)), x = e.point.x + e.vehicle.velocity.x * Math.min(1, seconds);
        const aside = Math.min(Math.abs(x - b.car.position.x), Math.abs(e.point.x - b.car.position.x));
        if (aside < 2.6) b.dodge(ctx, e.vehicle.position, x, e.vehicle.spec.width / 2, seconds, 0.9); else if (aside < 4.4) b.flinch(ctx, e.vehicle.position, Math.sign(b.car.position.x - x), 1);
      }
    });
    ctx.events.on('blast', (e) => {
      this.unrest = !this.calm;
      for (const p of this.everyone()) p.blown(ctx, e.point, e.power);
      for (const b of this.brains.values()) {
        const d = b.car.position.distanceTo(e.point), ahead = (e.point.z - b.car.position.z) * b.car.dir;
        if (d > 80) continue;
        this.minds.get(b.car)?.forEach((r) => r.startle(ctx, e.point)); b.startle(ctx, e.point, false);
        if (ahead > -4 && ahead < 45 && e.point.x * b.car.position.x > 0) b.dodge(ctx, e.point, e.point.x, 2.5, Math.max(0.4, ahead / Math.max(5, b.car.speed)), 1);
      }
    });
    ctx.events.on('rocketBurst', (e) => {
      for (const b of this.brains.values()) {
        const d = b.car.position.distanceTo(e.point);
        if (d > 45) continue;
        this.minds.get(b.car)?.forEach((r) => r.startle(ctx, e.point)); b.startle(ctx, e.point, false);
        const x = b.car.position.x - e.point.x;
        if (d < 14 && e.point.y < 6 && ctx.random() < 0.75) { if (d < 7) b.dodge(ctx, e.point.clone(), e.point.x, 1.2, 0.5, 0.8); else b.flinch(ctx, e.point.clone(), Math.sign(x), 0.8); }
      }
    });
    ctx.events.on('tyreBurst', () => { this.unrest = !this.calm; });
    ctx.events.on('driverEjected', () => { if (this.playing) this.luck.flew(); });
    const hit = (v: Vehicle, impulse: number, at: Vector3) => {
      // A blow to the trailer is felt in the cab, through the whole weight of both.
      let mass = v.spec.mass;
      while (v.tug) { v = v.tug; mass += v.spec.mass; }
      const dv = impulse / mass;
      if (dv <= 0.12) return;
      this.brains.get(v)?.onHit(ctx, dv, at);
      this.minds.get(v)?.forEach((r) => r.onHit(ctx, dv));
      for (const p of [this.people.get(v), ...(this.riders.get(v) ?? [])]) if (p?.state === 'seat') p.flinch.hit(ctx.time, dv, { nerve: p.brain.traits.nerve, driving: !p.place.index });
    };
    ctx.events.on('driverReacted', (e) => { if (e.kind === 'brake' || e.kind === 'swerve') this.minds.get(e.vehicle)?.forEach((r) => r.thrownAbout(ctx, this.brains.get(e.vehicle)?.gaze ?? null)); });
    // It landed on somebody. The heavier, the longer they need to come round.
    ctx.events.on('itemBoarded', ({ item, vehicle, how, seat }) => {
      const p = how === 'lap' && [this.people.get(vehicle), ...(this.riders.get(vehicle) ?? [])].find((q) => q?.state === 'seat' && q.place.index === seat);
      if (p) p.brain.injury = Math.max(p.brain.injury, Math.min(0.6, item.def.mass / 90));
    });
    ctx.events.on('vehicleHit', (e) => hit(e.vehicle, e.impulse, e.point));
    ctx.events.on('itemBroke', ({ item, point }) => daub(ctx, this.everyone(), item, point));
    ctx.events.on('itemHitVehicle', (e) => { if (e.speed > 3) hit(e.vehicle, e.impulse * 3, e.point); });
    ctx.events.on('pelletHit', ({ kind, vehicle, point, speed }) => {
      const loud = (kind === 'golf' ? 0.25 : kind === 'can' ? 0.5 : 0.2) * Math.min(1.4, speed / 12);
      if (vehicle) { this.minds.get(vehicle)?.forEach((r) => { if (r.mood === 'calm') r.startle(ctx, point); }); this.brains.get(vehicle)?.pelted(ctx, point, loud); }
      if (speed > 4) for (const p of this.outside()) if (p.position.distanceTo(point) < 2.4) p.ducks(ctx, this.scene);
    });
    ctx.events.on('glassCracked', ({ vehicle, point }) => this.brains.get(vehicle)?.pelted(ctx, point, 0.8));
    if (!this.figures) return;
    ctx.scene.add(this.figures.group);
    return this.figures.load();
  }

  preStep(ctx: GameContext, dt: number): void {
    // Everyone leaves with their car, wherever they have walked to.
    for (const v of this.brains.keys()) if (v.slot < 0) { this.brains.delete(v); this.people.delete(v); this.riders.delete(v); this.minds.delete(v); }
    for (const v of this.blocks.keys()) if (v.slot < 0) this.blocks.delete(v);
    for (const v of ctx.vehicles) this.meet(ctx, v);
    // Things in the air that will come down in a driver's path.
    const S = this.scene;
    if (!S.walls.length) S.walls = ctx.physics?.statics.map((s) => new Wall(s.min, s.max)) ?? [];
    S.ejectOdds = this.luck.odds;
    S.falling.length = 0; S.blocks.length = 0; this.walkers.length = 0;
    for (const it of ctx.items) {
      const c = it.position, vel = it.velocity;
      if (!it.airborne) { if (it.def.alarm && !it.aboard) this.shock(ctx, it, c, vel, it.def.size, heft(it.def), dt); continue; }
      const t = (vel.y + Math.sqrt(vel.y * vel.y + 19.6 * Math.max(0, c.y - 0.8))) / 9.81;
      const p = new Vector3(c.x + vel.x * t, 0.8, c.z + vel.z * t);
      S.falling.push({ at: c, land: p, seconds: t });
      for (const b of this.brains.values()) {
        const v = b.car, ahead = (c.z - v.position.z) * v.dir;
        if (ahead < 1 || ahead > glimpse(v.weather) || v.crashed) continue;
        // Where the car will be when it comes down, or gets there just after.
        const miss = (p.z - v.position.z - v.velocity.z * t) * v.dir, off = v.position.x + v.velocity.x * Math.min(t, 1) - p.x;
        if (Math.abs(off) > 8 || miss < -v.spec.length / 2 - 1.5 || miss > 34) continue;
        // The top of the windscreen hides what is still high up and close.
        if (c.y - 1.2 > 0.75 * ahead) continue;
        const left = t + Math.max(0, miss) / Math.max(5, v.speed);
        if (ctx.random() < (0.35 + b.traits.attention) * dt * (v.weather.night ? 5 : 9)) b.see(ctx, it, it.def, c, off, left);
        const minds = this.minds.get(v);
        if (!minds) continue;
        const as = appraise(Math.abs(off) - v.spec.width / 2 - it.def.size, heft(it.def));
        for (const r of minds) {
          if (as < Threat.glance || !r.sees(dt)) continue;
          // Whoever sits beside a driver with their eyes elsewhere makes them look up.
          if (as === Threat.coming) { if (r.notice(ctx, c, left)) b.startle(ctx, c, false); } else if (r.mood === 'calm') r.startle(ctx, c);
        }
      }
    }
    for (const q of S.tricks.slicks) if (q.scare) this.shock(ctx, q, q.at, STILL, q.radius * 0.6, q.scare, dt);
    for (const v of ctx.vehicles) S.blocks.push(this.blocks.get(v)!);
    S.standing.length = 0;
    for (const p of this.everyone()) if (p.out) { this.walkers.push(p); if (p.state === 'foot') S.standing.push(p); }
    this.walkers.push(...this.bystanders);
    for (const b of this.brains.values()) { b.onFoot = this.walkers; b.fires = S.fires; b.tricks = S.tricks; b.unrest = this.unrest; b.think(ctx, dt); }
    for (const [v, minds] of this.minds) {
      const driver = this.people.get(v)!;
      driver.aside = null; driver.talking = false;
      for (const r of minds) { r.think(ctx, driver, dt); driver.aside ??= r.glance; driver.talking ||= r.heard; }
    }
    // Whoever has a toilet beside them keeps looking at it.
    for (const { how, car, item } of S.tricks.boarding?.guests ?? []) if (how === 'held' || how === 'cling')
      for (const p of [this.people.get(car), ...(this.riders.get(car) ?? [])]) if (p?.state === 'seat' && p.conscious && (ctx.time * 0.31 + p.quirk * 5) % 1 < 0.45) p.brain.gaze = item.position.clone();
    for (const p of this.everyone()) p.step(ctx, S, dt);
  }

  /** Something that looks like a person, rolls about as big as a car or bounces about in dozens: whoever comes up to it gets as much of a fright as if it fell on them. */
  private shock(ctx: GameContext, it: object, c: Vector3, moves: Vector3, size: number, bad: number, dt: number): void {
    let known = this.shocked.get(it);
    if (!known) this.shocked.set(it, (known = new Set()));
    for (const b of this.brains.values()) {
      const v = b.car, ahead = (c.z - v.position.z) * v.dir, closing = v.speed - moves.z * v.dir;
      if (v.crashed || ahead < 6 || ahead > 75 || closing < 8 || c.x * v.position.x < 0 || known.has(b)) continue;
      const seconds = ahead / closing, x = c.x + moves.x * Math.min(1, seconds), aside = Math.abs(x - v.position.x);
      if (seconds > 2.4 || aside > 4.6 || ctx.random() > (0.35 + b.traits.attention) * dt * 9) continue;
      known.add(b);
      if (aside < v.spec.width / 2 + size + 0.4) b.dodge(ctx, c, x, size, seconds, bad); else b.flinch(ctx, c, Math.sign(v.position.x - x), bad);
    }
  }
  private shocked = new WeakMap<object, Set<DriverBrain>>();

  /** Drivers, then passengers. */
  *everyone(): Generator<Person> { yield* this.people.values(); for (const r of this.riders.values()) yield* r; }

  /** Gives a car its driver and whoever comes along, if it has none yet. */
  private meet(ctx: GameContext, v: Vehicle): void {
    if (!this.blocks.has(v)) this.blocks.set(v, new CarBlock(v));
    if (v.spec.crewless || this.brains.has(v)) return;
    const b = new DriverBrain(v, ctx);
    const driver = new Person(b, v.police && (this.figures?.crowd.models.length ?? 0) > OFFICER ? OFFICER : this.pick(ctx.random), ctx.random);
    this.brains.set(v, b); this.people.set(v, driver);
    // A car that a scene has sent for comes with its driver only: the seat beside them is needed for other things.
    if (v.pilot !== 'traffic') return;
    const random = mulberry(driver.quirk * 2 ** 32), seats = company(v.spec, random);
    if (!seats.length || this.people.size + this.passengers + seats.length > MAX_PEOPLE - 6) return;
    const minds = seats.map((p) => new Rider(b, p, random));
    for (const m of minds) m.mates = minds.filter((o) => o !== m);
    this.minds.set(v, minds); this.riders.set(v, minds.map((m) => new Person(m, this.pick(random), random, m.place, driver)));
    const all = [driver, ...this.riders.get(v)!].map((p) => p.flinch);
    for (const f of all) f.mates = all.filter((o) => o !== f);
  }
  private get passengers(): number { let n = 0; for (const r of this.riders.values()) n += r.length; return n; }

  /** Takes the driver out of a car that somebody else wants: pulled out over `seconds` and thrown with that speed, or already standing beside it. */
  oust(ctx: GameContext, car: Vehicle, throwAt: Vector3 | null = null, seconds = 0): void {
    this.meet(ctx, car);
    this.riders.delete(car); this.minds.delete(car);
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
    if (r) this.figures?.playback(r.a, r.b, r.t, ctx.time, ctx.camera); else this.figures?.update(ctx, [...this.everyone()], dt);
  }

  /** The places in a car where somebody sits right now. */
  seated(v: Vehicle): Place[] { return [this.people.get(v), ...(this.riders.get(v) ?? [])].filter((p) => p?.state === 'seat').map((p) => p!.place); }

  /** What everyone looks like right now, to put in `replay` later. Call after render. */
  capture(): PeopleFrame | null { return this.figures?.capture(this.now) ?? null; }
  private now = 0;

  /** Did this driver set out with glasses on? They may have lost them since. */
  hasGlasses(car: Vehicle): boolean { return !!this.people.get(car)?.glasses; }

  /** The driver's eyes in world space, camera style, live or in a replay. False if nobody is there. */
  eyes(car: Vehicle, position: Vector3, rotation: Quaternion): boolean { return this.figures?.eyes(car, !!this.replay, position, rotation) ?? false; }

  /** The chest of someone who is outside their car, in world space, live or in a replay. False while they are in it. `seat` 0 is the driver. */
  body(car: Vehicle, position: Vector3, seat = 0): boolean { return this.figures?.body(car, !!this.replay, position, seat) ?? false; }

  /** Everyone who is on fire or still smoking, live or in a replay. */
  torches(): Torch[] { return this.figures?.torches(!!this.replay) ?? []; }

  /** Hides this driver's head, for a camera that sits in it. */
  set pointOfView(car: Vehicle | null) { if (this.figures) this.figures.pointOfView = car; }
  get pointOfView(): Vehicle | null { return this.figures?.pointOfView ?? null; }

  /** Leaves out whoever sits beside this car's driver, for a camera that has taken their place. */
  set vacant(car: Vehicle | null) { if (this.figures) this.figures.vacant = car; }
  get vacant(): Vehicle | null { return this.figures?.vacant ?? null; }

  private pick(random: () => number): number {
    let c = Math.floor(random() * CAST.length);
    while (this.recent.includes(c)) c = (c + 1) % CAST.length;
    this.recent.push(c); if (this.recent.length > 5) this.recent.shift();
    return c;
  }
}
