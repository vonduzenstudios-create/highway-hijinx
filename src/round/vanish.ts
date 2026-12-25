import { Vector3 } from 'three';
import type { GameContext } from '../core/context';
import type { Vehicle } from '../vehicles/vehicle';
import { PERIOD, RAIL_X, SHOULDER_X } from '../world/road';
import type { Act } from './acts';
import type { Figure } from './figure';
import type { Street } from './hijack';
import { footing, type Route, type Runner, type Trunk } from './runner';
import { frame, smooth, type View } from './shots';

/** Seconds from the cut to black. */
export const VANISH = 8.6;
const FADE = 0.8;
/** How far past a bridge the car may be left, metres. No bushes grow within 85 m of one. */
const PAST = [34, 60] as const;
/** How deep into the woods he goes, metres from the middle of the road. */
const DEEP = 54, START = RAIL_X + 0.9;
/** He is already past the rail and on his way when the picture opens, and quicker than on the bridge. */
const UNDER_WAY = 2.2, PACE = 1.2;
/** Metres along his way where he turns a cartwheel. */
const WHEEL = 8;
/** The camera walks after him, this many metres behind and above the ground. */
const BEHIND = 7.5, HIGH = 1.45, STOP = 16;
const P = new Vector3();

/** Where the car is left, metres past a bridge, and which way he goes from there: 0 is straight away from the road, more is on along it. */
export interface Exit { past: number; turn: number }

/** The clearest way from the guard rail up the bank and in between the trees, wide enough for the camera behind him. */
export function exit(dir: 1 | -1, trunks: readonly Trunk[]): Exit {
  const side = -dir, near = trunks.filter((t) => t.x * side > 0 && t.z * dir > 0);
  let best: Exit = { past: PAST[0], turn: 0.6 }, top = -Infinity;
  for (let past = PAST[0]; past <= PAST[1]; past += 1) for (let turn = 0.3; turn <= 0.85; turn += 0.05) {
    const x = Math.cos(turn), z = Math.sin(turn);
    let room = 3, deep = 1.5;
    for (let d = 0; START + x * d < DEEP; d += 0.5) for (const t of near) {
      const gap = Math.hypot(START + x * d - t.x * side, past + z * d - t.z * dir) - t.r;
      if (d < STOP + 3) room = Math.min(room, gap); else deep = Math.min(deep, gap);
    }
    const score = room + deep - 0.4 * Math.abs(turn - 0.6);
    if (score > top) { top = score; best = { past, turn }; }
  }
  return best;
}

/** The nearest spot `past` a bridge to where the car is, but always beyond the bridge it all began at. */
export const leaveAt = (z: number, dir: 1 | -1, past: number): number => dir * (PERIOD * Math.max(1, Math.round((z * dir - past) / PERIOD)) + past);

/** From just behind the guard rail at `z` into the woods. */
export function intoWoods(z: number, dir: 1 | -1, turn: number, height = footing): Route {
  const points: Vector3[] = [];
  for (let d = 0; START + Math.cos(turn) * d < DEEP; d++) {
    const x = -dir * (START + Math.cos(turn) * d), at = z + dir * Math.sin(turn) * d;
    points.push(new Vector3(x, height(x, at), at));
  }
  return { points, offBridge: 0 };
}

/** He got away: the car stands on the hard shoulder with its door open, and he skips up the bank and off into the woods. */
export class Vanish implements Act {
  told = false; done = false; dark = 0; shake = 0.8;
  private t = 0;
  private wheel = false;
  private looked = false;
  private from = new Vector3();
  private aim = new Vector3();
  /** The car he leaves behind. */
  private left = new Vector3();

  constructor(private runner: Runner, private figure: Figure, private traffic: Street['traffic'], private environment: { trunks?: Trunk[] }) {}

  /** Starts in the dark, from wherever the car is and whatever state it is in. */
  start(ctx: GameContext, car: Vehicle): void {
    this.clear();
    const { dir } = car, side = -dir, way = exit(dir, this.environment.trunks ?? []), z = leaveAt(car.position.z, dir, way.past), c = car.controls, r = this.runner;
    car.pilot = 'player';
    car.shift(side * SHOULDER_X, z, dir > 0 ? 0 : Math.PI);
    c.throttle = c.steer = 0; c.brake = 1; c.door = car.doorJammed ? 0 : 1; c.horn = c.hazards = c.handbrake = false;
    // Life goes on around him, but nobody comes through the camera, and the police have lost him.
    this.traffic.follow(ctx, car);
    for (const n of [1, 2, 3]) this.traffic.closed.add(n * dir);
    for (const v of [...ctx.vehicles]) {
      const ahead = (v.position.z - z) * dir;
      if (v !== car && (v.pilot === 'police' || (v.position.x * side > 0 && ahead < 60))) this.traffic.remove(ctx, v);
    }
    const route = intoWoods(z, dir, way.turn), [a, b] = route.points;
    this.figure.headless = this.figure.bareheaded = false; this.figure.stow(null);
    r.place(a.x, a.z, Math.atan2(b.x - a.x, b.z - a.z));
    r.skip(route); r.skipTo(UNDER_WAY, PACE);
    this.from.set(side * (RAIL_X - 0.7), 1.6, z - dir * 9.2);
    car.toWorld(0, 0.9, 0, this.left);
    this.aim.copy(r.joints.chest.p);
  }

  clear(): void {
    this.t = this.dark = 0; this.told = this.done = this.wheel = this.looked = false;
    this.traffic.closed.clear();
  }

  update(ctx: GameContext, dt: number, v: View): void {
    const r = this.runner, t = (this.t += dt), go = smooth((t - 0.7) / 3.2);
    if (!this.wheel && r.along > WHEEL) { this.wheel = true; r.cartwheel(); }
    // One last look back, just before the trees.
    if (!this.looked && t > 4.3) { this.looked = true; r.glance = 1.2; }
    r.update(dt);
    this.figure.follow(r); this.figure.group.visible = true;
    const chest = r.joints.chest.p;
    this.aim.lerp(P.set(chest.x, Math.max(chest.y, r.pos.y + 1), chest.z), Math.min(1, dt * 5));
    v.up = undefined; v.focus = undefined;
    // At first he and the car, then after him over the grass, and left behind when he is in among the trees.
    r.sample(Math.min(Math.max(0, r.along - BEHIND), STOP), P); P.y += HIGH;
    v.pos.lerpVectors(this.from, P, go);
    v.pos.y = Math.max(v.pos.y, footing(v.pos.x, v.pos.z) + 1);
    const both = 1 - smooth((t - 0.5) / 1.8);
    v.look.copy(this.aim).lerp(this.left, 0.5 * both); v.look.y += 0.45;
    v.fov = frame(v.pos.distanceTo(chest), 6.2 - 1.6 * go); v.fov += (44 - v.fov) * both;
    this.told = t > 0.9;
    this.dark = smooth((t - (VANISH - FADE)) / FADE);
    this.done = t >= VANISH;
  }
}
