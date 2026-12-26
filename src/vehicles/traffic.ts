import { seen, type GameContext, type System } from '../core/context';
import { LANES, laneX, ROAD_END, ROAD_START } from '../world/road';
import { pace as slower } from '../drivers/conditions';
import { FleetRenderer } from './fleet';
import { couple, HAULS, HEAVY_SHARE, tailOf, wholeRig, type Units } from './rig';
import { SPECS } from './spec';
import { Vehicle } from './vehicle';

/** Bodies on the road, trailers included. */
const MAX_CARS = 60;
/** Half the length of an everyday car: what gaps between lanes of traffic are measured with. */
const HALF = 2.5;
/** On a drive, cars exist this far ahead of the player and this far behind, metres. */
const AHEAD = 420, BEHIND = 170;
const EVERYDAY = 58;
/** What a lane usually does, m/s. */
const pace = (lane: number) => 32 - lane * 2.6;

/** Creates, moves, draws and removes cars. Knows nothing about how they are driven. */
export class Traffic implements System {
  readonly fleet = new FleetRenderer();
  /** Average gap between cars in a lane, metres. */
  spacing = EVERYDAY;
  /** Lanes nobody new comes down, as `lane * dir + dir`: 1 to 3 toward +z, -1 to -3 the other way. */
  readonly closed = new Set<number>();
  /** The car that the traffic keeps company on a drive. */
  private lead: Vehicle | null = null;
  private nextGap = new Map<number, number>();

  init(ctx: GameContext): void {
    if (ctx.renderer) this.fleet.build(ctx.scene);
    this.fill(ctx);
  }

  /** How fast everyone goes in this weather, against a clear day. */
  private haste(ctx: GameContext): number { return ctx.weather ? slower(ctx.weather) : 1; }

  private fill(ctx: GameContext): void {
    for (const dir of [1, -1] as const) for (let lane = 0; lane < LANES; lane++)
      this.line(ctx, lane, dir, this.stretch(ctx)[0] + ctx.random() * 40, this.stretch(ctx)[1]);
  }

  /** Cars one behind the other from one place to another, looking toward +z. */
  private line(ctx: GameContext, lane: number, dir: 1 | -1, from: number, to: number): void {
    for (let z = from; z < to; z += this.gap(ctx)) {
      const units = this.next(ctx, lane), nose = units[0].length / 2 - HALF, tail = tailOf(units) - HALF;
      z += dir > 0 ? tail : nose;
      this.spawn(ctx, units, lane, dir, z);
      z += dir > 0 ? nose : tail;
    }
  }

  /** Something out of a list, by its share. */
  private draw<T extends { share: number }>(ctx: GameContext, from: readonly T[]): T {
    let r = ctx.random() * from.reduce((s, c) => s + c.share, 0);
    return from.find((c) => (r -= c.share) <= 0) ?? from[0];
  }

  /** What comes down a lane next: a car, or now and then something big. */
  private next(ctx: GameContext, lane: number): Units {
    return ctx.random() < HEAVY_SHARE[lane] ? this.draw(ctx, HAULS).units : [this.draw(ctx, SPECS)];
  }

  /**
   * Where nobody can see far, the same cars stand closer together on a shorter stretch: people slow down in a blizzard,
   * but no fewer of them come. 1 on a clear day.
   */
  private murk(ctx: GameContext): number { return ctx.weather ? Math.min(1, ctx.weather.sight / 120) : 1; }

  private gap(ctx: GameContext): number {
    return Math.max(16, this.spacing * this.murk(ctx) * (0.35 + 1.3 * ctx.random()));
  }

  private spawn(ctx: GameContext, units: Units, lane: number, dir: 1 | -1, z: number): Vehicle | null {
    if (ctx.vehicles.length + units.length > MAX_CARS || this.fleet.room < units.length) return null;
    return this.haul(ctx, units, laneX(lane, dir), z, dir, Math.min(pace(lane) + ctx.random() * 2, units[0].cruise ?? 99, units.length > 1 ? 28 : 99) * this.haste(ctx), lane);
  }

  /** Puts a vehicle on the road with everything it pulls. Returns the one in front. */
  haul(ctx: GameContext, units: Units, x: number, z: number, dir: 1 | -1, speed: number, lane = LANES - 1): Vehicle {
    const all = units.map((spec) => {
      const v = new Vehicle(spec, spec.colors[Math.floor(ctx.random() * spec.colors.length)]);
      v.lane = lane; v.dir = dir;
      v.dirt = ctx.random() ** 2 * 0.9; v.plate = Math.floor(ctx.random() * 32);
      v.airbags = v.dirt < 0.45 && !spec.truck;
      return v;
    });
    all.forEach((v, i) => { this.add(ctx, v); if (i) couple(ctx.physics, all[i - 1], v); });
    all[0].place(x, z, dir > 0 ? 0 : Math.PI, speed);
    return all[0];
  }

  /** Puts a car on the road that did not come with the traffic. False if there is no room for one more. */
  add(ctx: GameContext, v: Vehicle): boolean {
    if (this.fleet.full) return false;
    v.weather = ctx.weather ?? v.weather;
    ctx.vehicles.push(v);
    ctx.physics.add(v.body);
    this.fleet.add(v);
    return true;
  }

  /** Puts a clean car where a scene needs one. When the road is full, the car furthest from there leaves it. */
  deliver(ctx: GameContext, x: number, z: number, dir: 1 | -1, spec = SPECS[0], color = spec.colors[Math.floor(ctx.random() * spec.colors.length)]): Vehicle {
    while (ctx.vehicles.length >= MAX_CARS || this.fleet.full)
      this.remove(ctx, ctx.vehicles.reduce((a, b) => (Math.abs(b.position.z - z) > Math.abs(a.position.z - z) ? b : a)));
    const v = new Vehicle(spec, color);
    v.lane = LANES - 1; v.dir = dir; v.dirt = 0.15; v.plate = Math.floor(ctx.random() * 32);
    v.place(x, z, dir > 0 ? 0 : Math.PI, 0);
    this.add(ctx, v);
    return v;
  }

  /** Takes a vehicle off the road, with whatever it pulls or is pulled by. */
  remove(ctx: GameContext, v: Vehicle): void { for (const u of wholeRig(v)) this.take(ctx, u); }

  private take(ctx: GameContext, v: Vehicle): void {
    v.tug = v.tows = null;
    const i = ctx.vehicles.indexOf(v);
    if (i >= 0) ctx.vehicles.splice(i, 1);
    ctx.physics.remove(v.body);
    this.fleet.remove(v);
  }

  /** Swaps everything on the road for fresh, moving traffic. */
  restart(ctx: GameContext): void {
    for (const v of [...ctx.vehicles]) this.take(ctx, v);
    this.nextGap.clear(); this.closed.clear();
    this.lead = null; this.spacing = EVERYDAY;
    this.fill(ctx);
  }

  /** The stretch of road that has cars on it: around the bridge, or around the car that is being followed. */
  private stretch(ctx: GameContext): [from: number, to: number] {
    const c = this.lead, k = this.murk(ctx), ahead = AHEAD * k;
    if (!c) return [ROAD_START * k, ROAD_END * k];
    return c.dir > 0 ? [c.position.z - BEHIND, c.position.z + ahead] : [c.position.z - ahead, c.position.z + BEHIND];
  }

  /** From now on there is traffic wherever this car goes, until `restart`. Also fills the road in front of it. */
  follow(ctx: GameContext, car: Vehicle, spacing = 92): void {
    this.lead = car; this.spacing = spacing;
    this.nextGap.clear();
    this.tidy(ctx);
    const [from, to] = this.stretch(ctx), end = car.dir > 0 ? to : from;
    for (const dir of [1, -1] as const) for (let lane = 0; lane < LANES; lane++) {
      let last = car.position.z * car.dir + 50;
      for (const v of ctx.vehicles) if (v.dir === dir && Math.abs(v.position.x - laneX(lane, dir)) < 2.6) last = Math.max(last, v.position.z * car.dir);
      const near = (last + this.gap(ctx)) * car.dir;
      this.line(ctx, lane, dir, Math.min(near, end), Math.max(near, end));
    }
  }

  /** Takes away whoever has left the stretch. */
  private tidy(ctx: GameContext): void {
    const [from, to] = this.stretch(ctx);
    for (const v of [...ctx.vehicles]) {
      const p = v.position;
      if (v === this.lead || v.pilot === 'police' || v.tug || v.slot < 0) continue;
      // A trailer is out of sight later than what pulls it.
      const last = v.tows ? wholeRig(v).pop()!.position : p;
      if ((v.dir > 0 ? last.z > to : last.z < from) || p.z > to + 60 || p.z < from - 60 || p.y < -20) this.remove(ctx, v);
    }
  }

  preStep(ctx: GameContext, dt: number): void {
    this.tidy(ctx);
    const ends = this.stretch(ctx), along = this.lead?.velocity.z ?? 0, haste = this.haste(ctx);
    // Cars come in wherever they are carried into the stretch, which itself may be moving faster than they are.
    for (const dir of [1, -1] as const) for (let lane = 0; lane < LANES; lane++) for (const inward of [1, -1] as const) {
      if (this.closed.has((lane + 1) * dir)) continue;
      if ((dir * pace(lane) * haste - along) * inward < 1.5) continue;
      const start = ends[inward > 0 ? 0 : 1], key = lane + (dir > 0 ? 0 : 10) + (inward > 0 ? 0 : 100);
      let clear = Infinity, speed = 0;
      for (const v of ctx.vehicles) {
        if (v.dir !== dir || Math.abs(v.position.x - laneX(lane, dir)) > 2.6) continue;
        const d = (v.position.z - start) * inward - v.spec.length / 2 + HALF;
        if (d < clear) { clear = d; speed = v.speed; }
      }
      const need = this.nextGap.get(key) ?? 30;
      if (clear > need && (speed > 8 || clear > 60)) {
        const units = this.next(ctx, lane), into = inward === dir ? units[0].length / 2 : tailOf(units), at = start - (into - HALF) * inward;
        const v = this.spawn(ctx, units, lane, dir, at);
        if (v && clear < 90 && dir === inward) v.place(v.position.x, at, dir > 0 ? 0 : Math.PI, Math.min(v.speed, speed + 4));
        this.nextGap.set(key, this.gap(ctx));
      }
    }
    for (const v of ctx.vehicles) v.preStep(dt);
  }

  postStep(ctx: GameContext, dt: number): void {
    for (const v of ctx.vehicles) v.postStep(dt);
  }

  render(ctx: GameContext, dt: number): void { this.fleet.update(seen(ctx), dt); }

  /** Draws a car of `ctx.extras`, or stops doing so. Without room for one more it stays out of sight. */
  show(v: Vehicle): void { this.fleet.add(v); }
  hide(v: Vehicle): void { this.fleet.remove(v); }
}
