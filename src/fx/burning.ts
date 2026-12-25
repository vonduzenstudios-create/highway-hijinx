import { Vector3, type PointLight } from 'three';
import type { GameContext, System } from '../core/context';
import type { Item } from '../throwing/item';
import { WICK } from '../throwing/models';
import { halfWidthAt, topline } from '../vehicles/shape';
import { MAX_SPLATS, type Vehicle } from '../vehicles/vehicle';
import { groundHeight, RAIL_X } from '../world/road';
import { fireClock, Flames, kindle, share } from './flames';

/** Petrol alight on the road (`car` null, places in the world) or on a car (places in its undamaged frame). */
interface Patch {
  car: Vehicle | null; at: Vector3; radius: number;
  /** Where single flames stand, x y z and a number of their own 0..1 for each. Never changes, so copies share it. */
  spots: Float32Array;
  age: number; life: number; tall: number;
  /** A tyre or sill that only caught a little on the way through. */
  lick: boolean;
}
export type BurningFrame = Patch[];

/** A fire as others see it: what to keep away from, hear and light the smoke of. Places are in the world. */
export interface Hearth { key: object; at: Vector3; radius: number; /** 0..1 */ heat: number; car: Vehicle | null }

/** Someone with flames on them, in the frame they are posed in. */
export interface Torch { key: object; /** Joints in the world, three numbers each. */ joints: Float32Array; count: number; /** 0..1 */ fire: number; /** Smoking after it is out, 0..1. */ fume: number }

/** Fires on the road at most, and flames drawn at most. */
const MOST = 14, CAP = 420;
/** Below this speed a car standing in burning petrol catches it. m/s */
const LINGER = 3;
const P = new Vector3(), Q = new Vector3(), V = new Vector3();
/** How long petrol burns against a dry day. Water does not put it out, but cools it, and snow does so more. */
const damp = ({ weather: w }: GameContext) => (w ? 1 - 0.25 * w.rain - 0.35 * w.snow - 0.1 * w.cover : 1);
const grow = (p: Patch) => Math.min(1, p.age / 0.3) * Math.min(1, Math.max(0, p.life - p.age) / 3.5);
/** A number 0..1 that belongs to two others. */
const hash = (a: number, b: number) => { const x = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return x - Math.floor(x); };

/**
 * Burning petrol: spreads where a bottle breaks, sticks to cars, sets alight whoever stays in it, and burns out. Runs
 * without a screen; only `init` with a page and `render` draw. What engines do when they burn is `Fires` in src/vehicles.
 */
export class Burning implements System {
  patches: Patch[] = [];
  /** All burning petrol right now. People keep away from it (`game.drivers.fires`). */
  readonly hearths: Hearth[] = [];
  /** The same and burning people, as last drawn. For smoke and sound. */
  readonly shown: Hearth[] = [];
  /** Lamps to shine with, and how many of them the engine fires have taken. Set by the game. */
  lamps: { lights: PointLight[]; count: number } = { lights: [], count: 0 };
  /** People on fire, live or in the replay. Set by the game. */
  torches: () => readonly Torch[] = () => [];
  private flames: Flames | null = null;
  /** Bottles that broke on a car a moment ago, still dripping behind it. */
  private drips: { car: Vehicle; at: Vector3; left: number; owed: number }[] = [];
  /** The car each bottle last touched, where, and when. */
  private struck = new WeakMap<Item, { car: Vehicle; at: Vector3; time: number }>();
  private seen = new WeakMap<object, { p: Vector3; v: Vector3; t: number }>();

  init(ctx: GameContext): Promise<void> | void {
    ctx.events.on('itemHitVehicle', ({ item, vehicle, point }) => { if (item.def.petrol) this.struck.set(item, { car: vehicle, at: point.clone(), time: ctx.time }); });
    ctx.events.on('itemBroke', ({ item, point, velocity }) => {
      if (!item.def.petrol) return;
      const hit = this.struck.get(item);
      if (hit && ctx.time - hit.time < 0.05) this.douse(ctx, hit.car, hit.at, item.def.petrol);
      else this.pour(ctx, point, velocity, item.def.petrol);
    });
    // What is left of the gas burns where the tank stood.
    ctx.events.on('blast', ({ point }) => this.pour(ctx, point, V.set(0, 0, 0), 2.8));
    if (typeof document === 'undefined') return;
    this.flames = new Flames(ctx.scene, CAP);
    return kindle();
  }

  /** Petrol splashes over the road and burns. */
  pour(ctx: GameContext, at: Vector3, way: Vector3, litres: number, quiet = false): void {
    if (this.patches.length >= MOST) this.patches.shift();
    const r = ctx.random, radius = 1.95 * Math.sqrt(litres), n = Math.round(9 + 34 * litres), spots = new Float32Array(n * 4);
    const speed = Math.hypot(way.x, way.z), fx = speed > 1 ? way.x / speed : 0, fz = speed > 1 ? way.z / speed : 1, long = 1 + Math.min(0.8, speed * 0.05);
    const side = Math.sign(at.x) || 1, c = new Vector3(at.x + fx * radius * (long - 1), 0, at.z + fz * radius * (long - 1));
    for (let i = 0; i < n; i++) {
      // Thick in the middle, thrown further the way the bottle flew.
      const a = r() * Math.PI * 2, d = radius * Math.pow(r(), 0.62), u = Math.cos(a) * d * long, w = Math.sin(a) * d;
      let x = c.x + fx * u + fz * w; const z = c.z + fz * u - fx * w;
      // The median barrier stops it.
      if (Math.abs(at.x) < RAIL_X && Math.abs(x) < 0.4 + 0.1 * r() || x * side < 0) x = side * (0.4 + 0.3 * r());
      spots.set([x, groundHeight(x, z), z, r()], i * 4);
    }
    c.y = groundHeight(c.x, c.z);
    this.patches.push({ car: null, at: c, radius: radius * (1 + long) * 0.5, spots, age: 0, life: ((quiet ? 5 : 13) + r() * 4) * damp(ctx), tall: (quiet ? 0.75 : 1.5 + 0.7 * litres) * Math.sqrt(damp(ctx)), lick: false });
    if (!quiet) ctx.events.emit('petrolLit', { point: c, radius, vehicle: null });
  }

  /** Petrol splashes over a car and runs down it. `at` in the world. */
  private douse(ctx: GameContext, car: Vehicle, at: Vector3, litres: number): void {
    this.stick(ctx, car, at, 1.15 * Math.sqrt(litres), Math.round(10 + 34 * litres), 11 + ctx.random() * 4, 1.7, false);
    this.drips.push({ car, at: car.toLocal(at, new Vector3()), left: 0.45, owed: 0 });
    // What it leaves on the paint stays when the fire is out.
    if (car.splats.length >= MAX_SPLATS) car.splats.shift();
    const l = car.toLocal(at, P);
    car.splats.push({ x: l.x, y: l.y, z: l.z, radius: 0.6 * Math.sqrt(litres) + 0.12, color: 0x0a0806, wet: 0.15 });
    ctx.events.emit('petrolLit', { point: at, radius: 1.2, vehicle: car });
  }

  private stick(ctx: GameContext, car: Vehicle, at: Vector3, radius: number, n: number, life: number, tall: number, lick: boolean): void {
    if (this.patches.length >= MOST) this.patches.shift();
    const r = ctx.random, s = car.spec, half = s.length / 2 - 0.06, c = car.toLocal(at, new Vector3()), spots = new Float32Array(n * 4);
    c.x = Math.max(-s.width / 2, Math.min(s.width / 2, c.x)); c.z = Math.max(-half, Math.min(half, c.z)); c.y = Math.max(s.clearance, Math.min(topline(s, c.z), c.y));
    for (let i = 0; i < n; i++) {
      const a = r() * Math.PI * 2, d = radius * Math.sqrt(r()), z = Math.max(-half, Math.min(half, c.z + Math.sin(a) * d)), top = topline(s, z);
      let x = c.x + Math.cos(a) * d, y = lick ? s.clearance + r() * 0.25 : c.y > top - 0.25 ? top : Math.min(top, c.y + (r() - 0.6) * d);
      // Past the edge it runs down the side.
      const over = Math.abs(x) - (halfWidthAt(s, z, y - 0.03) - 0.04);
      if (over > 0 || lick) { if (!lick) y = Math.max(s.clearance + 0.1, y - over * 0.9 - 0.05); x = (Math.sign(x) || 1) * halfWidthAt(s, z, y); }
      spots.set([x, y, z, r()], i * 4);
    }
    this.patches.push({ car, at: c, radius, spots, age: 0, life: life * damp(ctx), tall, lick });
  }

  clear(): void { this.patches = []; this.drips.length = this.hearths.length = this.shown.length = 0; }
  snapshot(): BurningFrame { return this.patches.map((p) => ({ ...p })); }
  restore(a: BurningFrame): void { this.patches = a.map((p) => ({ ...p })); }

  postStep(ctx: GameContext, dt: number): void {
    for (const d of this.drips) {
      d.left -= dt; d.owed += dt;
      if (d.owed < 0.11 || d.car.speed < 4) continue;
      d.owed = 0; d.car.toWorld(d.at.x, 0, d.at.z, P);
      if (Math.abs(P.x) > 0.5) this.pour(ctx, P, V.set(0, 0, 0), 0.05 + 0.04 * ctx.random(), true);
    }
    this.drips = this.drips.filter((d) => d.left > 0 && d.car.slot >= 0);
    for (const v of ctx.vehicles) v.alight = 0;
    for (const p of this.patches) {
      p.age += dt;
      const v = p.car, k = grow(p);
      if (!v) continue;
      if (v.body.removed) { p.age = p.life; continue; }
      if (!p.lick) { v.alight = Math.max(v.alight, k); v.soot = Math.min(0.42, Math.max(v.soot, v.soot + k * dt * 0.012)); }
    }
    this.patches = this.patches.filter((p) => p.age < p.life);
    for (const p of [...this.patches]) if (!p.car && grow(p) > 0.4 && p.radius > 0.7) for (const v of ctx.vehicles) this.drivenInto(ctx, p, v);
    this.gather();
  }

  /** A car in a burning puddle: driving through it takes a lick of flame along, stopping in it sets it alight. */
  private drivenInto(ctx: GameContext, p: Patch, v: Vehicle): void {
    if (Math.abs(v.position.x - p.at.x) + Math.abs(v.position.z - p.at.z) > p.radius + 4 || v.position.y > 1) return;
    v.toLocal(p.at, Q);
    const s = v.spec, x = Math.max(-s.width / 2, Math.min(s.width / 2, Q.x)), z = Math.max(-s.length / 2, Math.min(s.length / 2, Q.z));
    if (Math.hypot(Q.x - x, Q.z - z) > p.radius * 0.7 || this.patches.some((q) => q.car === v && (!q.lick || v.speed > LINGER))) return;
    if (v.speed > LINGER) this.stick(ctx, v, v.toWorld(x || 0.5, 0.3, z, P), 1.3, 5, 1 + ctx.random() * 1.2, 0.6, true);
    else if (p.life - p.age > 4) { v.toWorld(x, s.clearance + 0.3, z, P); this.stick(ctx, v, P, 0.95, 14, Math.min(12, p.life - p.age + 3), 1.05, false); ctx.events.emit('petrolLit', { point: P, radius: 0.9, vehicle: v }); }
  }

  /** Lists what burns where, for everybody else. */
  private gather(): void {
    this.hearths.length = 0;
    for (const p of this.patches) {
      const at = p.car ? p.car.deform(p.at.x, p.at.y, p.at.z, new Vector3()) : p.at;
      this.hearths.push({ key: p.spots, at, radius: p.radius, heat: grow(p) * (p.lick ? 0.3 : p.tall < 1 ? 0.4 : 1), car: p.car });
    }
  }

  render(ctx: GameContext): void {
    const f = this.flames;
    if (!f) return;
    fireClock(ctx.time);
    this.gather();
    this.shown.splice(0, Infinity, ...this.hearths);
    f.begin();
    const part = share(), big = 1 + 0.35 * (1 - part);
    for (const p of this.patches) {
      const n = Math.max(3, Math.round((p.spots.length / 4) * part)), k = grow(p), v = p.car;
      // It goes up in one great ball, then settles down to burn.
      const flash = 1 + 1.1 * Math.exp(-p.age / 0.22) * (p.lick ? 0 : 1), slow = v ? 1 / (1 + v.speed * 0.02) : 1;
      const lx = (v ? -v.velocity.x * 0.045 : 0.12) + ctx.weather.wind.x * 0.045, lz = (v ? -v.velocity.z * 0.045 : 0.05) + ctx.weather.wind.z * 0.045;
      for (let i = 0; i < n; i++) {
        const s = p.spots, o = i * 4, own = s[o + 3];
        if (v) v.deform(s[o], s[o + 1], s[o + 2], P); else P.set(s[o], s[o + 1], s[o + 2]);
        // The middle burns highest and longest; the rim goes out first.
        const off = Math.min(1, Math.hypot(s[o] - p.at.x, s[o + 2] - p.at.z) / p.radius), left = Math.min(1, Math.max(0, (p.life - p.age) / (3.5 + 3 * off * own)));
        const h = p.tall * flash * slow * big * (1.05 - 0.55 * off) * (0.6 + 0.7 * own) * (0.35 + 0.65 * left) * (0.9 + 0.12 * Math.sin(ctx.time * (3 + own * 4) + own * 40));
        const l = h / Math.max(1, p.tall);
        f.add(P.x, P.y - 0.04 * h, P.z, h, own, k * (0.55 + 0.45 * left), lx * l, lz * l, 0.85 + 0.5 * hash(own, 3), v ? 0.25 : 0);
      }
    }
    // The rag of a bottle in the air streams out behind it.
    for (const it of ctx.items) {
      if (!it.def.petrol || it.spent) continue;
      it.toWorld(WICK, P); const u = it.velocity;
      for (let i = 0; i < 3; i++) f.add(P.x - u.x * 0.004 * i, P.y - u.y * 0.004 * i - 0.02, P.z - u.z * 0.004 * i, 0.28 - 0.05 * i, 0.2 + 0.31 * i, 0.9, -u.x * 0.035, -u.z * 0.035, 1);
    }
    for (const t of this.torches()) this.torch(ctx, f, t, part);
    f.end();
    // The two or three brightest fires light up what is round them.
    const { lights, count } = this.lamps, best = [...this.shown].sort((a, b) => b.heat * b.radius - a.heat * a.radius), t = ctx.time;
    for (let i = count, k = 0; i < lights.length && k < best.length; i++, k++) {
      const b = best[k]; lights[i].position.copy(b.at); lights[i].position.y += 0.7;
      lights[i].intensity = 15 * b.heat * Math.min(1.4, 0.5 + b.radius * 0.6) * (1 + 0.2 * Math.sin(t * 17 + k * 2) + 0.15 * Math.sin(t * 29.3 + k));
    }
  }

  /** Someone on fire: flames all over the clothes, streaming away from the way they run. */
  private torch(ctx: GameContext, f: Flames, t: Torch, part: number): void {
    const j = t.joints, was = this.seen.get(t.key) ?? { p: new Vector3(j[0], j[1], j[2]), v: new Vector3(), t: ctx.time }, dt = ctx.time - was.t;
    if (dt > 0 && dt < 0.2) was.v.lerp(V.set(j[0], j[1], j[2]).sub(was.p).divideScalar(dt).clampLength(0, 9), Math.min(1, dt * 9)); else if (dt) was.v.set(0, 0, 0);
    was.p.set(j[0], j[1], j[2]); was.t = ctx.time; this.seen.set(t.key, was);
    if (t.fire <= 0.02) return;
    this.shown.push({ key: t.key, at: was.p.clone(), radius: 0.35, heat: 0.55 * t.fire, car: null });
    const lx = -was.v.x * 0.075, lz = -was.v.z * 0.075;
    for (let i = 0; i < t.count; i++) {
      const own = hash(i, 1.7);
      // Dying flames leave the limbs first, one by one.
      if (own > part + 0.15 || t.fire < 0.75 * hash(i, 5.1)) continue;
      const trunk = i < 4, h = (trunk ? 1.05 : 0.66) * (0.45 + 0.55 * t.fire) * (0.8 + 0.45 * hash(i, 9)) * (0.88 + 0.16 * Math.sin(ctx.time * 7 + i * 2.4));
      f.add(j[i * 3], Math.max(groundHeight(j[i * 3], j[i * 3 + 2]) + 0.01, j[i * 3 + 1] - 0.12 * h), j[i * 3 + 2], h, own, 0.35 + 0.6 * t.fire, lx * h, lz * h, trunk ? 1.1 : 0.9, i % 3 ? 0.32 : -0.1);
    }
  }
}
