import type { GameContext, System } from '../core/context';
import { LANES, laneX, ROAD_END, ROAD_START } from '../world/road';
import { FleetRenderer } from './fleet';
import { SPECS } from './spec';
import { Vehicle } from './vehicle';

const MAX_CARS = 54;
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

  private fill(ctx: GameContext): void {
    for (const dir of [1, -1] as const) for (let lane = 0; lane < LANES; lane++)
      for (let z = ROAD_START + ctx.random() * 40; z < ROAD_END; z += this.gap(ctx)) this.spawn(ctx, lane, dir, z);
  }

  private gap(ctx: GameContext): number {
    return Math.max(16, this.spacing * (0.35 + 1.3 * ctx.random()));
  }

  private spawn(ctx: GameContext, lane: number, dir: 1 | -1, z: number): Vehicle | null {
    if (ctx.vehicles.length >= MAX_CARS || this.fleet.full) return null;
    let r = ctx.random() * SPECS.reduce((s, c) => s + c.share, 0), spec = SPECS[0];
    for (const s of SPECS) { r -= s.share; if (r <= 0) { spec = s; break; } }
    const v = new Vehicle(spec, spec.colors[Math.floor(ctx.random() * spec.colors.length)]);
    v.lane = lane; v.dir = dir;
    v.dirt = ctx.random() ** 2 * 0.9; v.plate = Math.floor(ctx.random() * 32);
    v.airbags = v.dirt < 0.45;
    v.place(laneX(lane, dir), z, dir > 0 ? 0 : Math.PI, pace(lane) + ctx.random() * 2);
    this.add(ctx, v);
    return v;
  }

  /** Puts a car on the road that did not come with the traffic. False if there is no room for one more. */
  add(ctx: GameContext, v: Vehicle): boolean {
    if (this.fleet.full) return false;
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

  remove(ctx: GameContext, v: Vehicle): void {
    const i = ctx.vehicles.indexOf(v);
    if (i >= 0) ctx.vehicles.splice(i, 1);
    ctx.physics.remove(v.body);
    this.fleet.remove(v);
  }

  /** Swaps everything on the road for fresh, moving traffic. */
  restart(ctx: GameContext): void {
    for (const v of [...ctx.vehicles]) this.remove(ctx, v);
    this.nextGap.clear(); this.closed.clear();
    this.lead = null; this.spacing = EVERYDAY;
    this.fill(ctx);
  }

  /** The stretch of road that has cars on it: around the bridge, or around the car that is being followed. */
  private stretch(): [from: number, to: number] {
    const c = this.lead;
    if (!c) return [ROAD_START, ROAD_END];
    return c.dir > 0 ? [c.position.z - BEHIND, c.position.z + AHEAD] : [c.position.z - AHEAD, c.position.z + BEHIND];
  }

  /** From now on there is traffic wherever this car goes, until `restart`. Also fills the road in front of it. */
  follow(ctx: GameContext, car: Vehicle, spacing = 92): void {
    this.lead = car; this.spacing = spacing;
    this.nextGap.clear();
    this.tidy(ctx);
    const [from, to] = this.stretch(), end = car.dir > 0 ? to : from;
    for (const dir of [1, -1] as const) for (let lane = 0; lane < LANES; lane++) {
      let last = car.position.z * car.dir + 50;
      for (const v of ctx.vehicles) if (v.dir === dir && Math.abs(v.position.x - laneX(lane, dir)) < 2.6) last = Math.max(last, v.position.z * car.dir);
      for (let z = last + this.gap(ctx); z < end * car.dir; z += this.gap(ctx)) this.spawn(ctx, lane, dir, z * car.dir);
    }
  }

  /** Takes away whoever has left the stretch. */
  private tidy(ctx: GameContext): void {
    const [from, to] = this.stretch();
    for (const v of [...ctx.vehicles]) {
      const p = v.position;
      if (v === this.lead || v.pilot === 'police') continue;
      if ((v.dir > 0 ? p.z > to : p.z < from) || p.z > to + 60 || p.z < from - 60 || p.y < -20) this.remove(ctx, v);
    }
  }

  preStep(ctx: GameContext, dt: number): void {
    this.tidy(ctx);
    const ends = this.stretch(), along = this.lead?.velocity.z ?? 0;
    // Cars come in wherever they are carried into the stretch, which itself may be moving faster than they are.
    for (const dir of [1, -1] as const) for (let lane = 0; lane < LANES; lane++) for (const inward of [1, -1] as const) {
      if (this.closed.has((lane + 1) * dir)) continue;
      if ((dir * pace(lane) - along) * inward < 1.5) continue;
      const start = ends[inward > 0 ? 0 : 1], key = lane + (dir > 0 ? 0 : 10) + (inward > 0 ? 0 : 100);
      let clear = Infinity, speed = 0;
      for (const v of ctx.vehicles) {
        if (v.dir !== dir || Math.abs(v.position.x - laneX(lane, dir)) > 2.6) continue;
        const d = (v.position.z - start) * inward;
        if (d < clear) { clear = d; speed = v.speed; }
      }
      const need = this.nextGap.get(key) ?? 30;
      if (clear > need && (speed > 8 || clear > 60)) {
        const v = this.spawn(ctx, lane, dir, start);
        if (v && clear < 90 && dir === inward) v.place(v.position.x, start, dir > 0 ? 0 : Math.PI, Math.min(v.speed, speed + 4));
        this.nextGap.set(key, this.gap(ctx));
      }
    }
    for (const v of ctx.vehicles) v.preStep(dt);
  }

  postStep(ctx: GameContext, dt: number): void {
    for (const v of ctx.vehicles) v.postStep(dt);
  }

  render(ctx: GameContext, dt: number): void { this.fleet.update(ctx.vehicles, dt); }
}
