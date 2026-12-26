import { Vector3 } from 'three';
import type { GameContext, System } from '../core/context';
import { heft } from '../drivers/appraise';
import { MAX_SPLATS, type Vehicle } from '../vehicles/vehicle';
import type { Spill } from './catalog';
import type { Item } from './item';
import { Boarding } from './boarding';
import { Drags } from './drags';
import { Pellets, type PelletFrame } from './pellets';
import { Sheets } from './sheets';
import { Tethers, type LineFrame } from './tethers';
import { STRIP } from './props';
import { Unruly, type Cloud, type Swarm } from './unruly';

/** Oil or things that roll on the road: where, how wide, and the grip left there. */
export interface Slick { at: Vector3; radius: number; age: number; hold: number; /** How bad it looks to a driver, 0 to 1. Oil is seen too late to matter. */ scare?: number; /** It holds fast instead of letting go. */ glue?: boolean; /** The drum it came out of. */ from?: Item; /** As wide as it was last shown. */ told?: number }

export interface TricksFrame { swarms: Swarm[]; pellets: PelletFrame; lines: LineFrame[]; sheets: Float32Array[] }

/** Puddles at most. The oldest goes first. */
const MOST = 40;
/** Grip left on oil, as a share of that on dry road: about what tyres have been measured to hold. */
const OILY = 0.17;
/** How fast glue wears off a rolling tyre, share a second. A car at 28 m/s stands long before that. */
const WEARS = 0.13;
/** And on a road full of small things that roll away under the tread. */
const ROLLING = 0.22;
/** How fast an oily tyre wipes itself clean on dry road, share of its grip each second. */
const DRIES = 0.75;
/** A pool is this wide for a litre, metres, and grows with the root of the volume. */
const SPREAD = 0.42;
const P = new Vector3(), L = new Vector3();

/**
 * What some thrown things do beyond hitting hard: oil takes the grip off tyres, spikes burst them, and a big spill
 * covers the windscreens of every car around. What goes on by itself is in `Unruly`. Runs without a screen; what it looks like is up to `Effects`.
 */
export class Tricks implements System {
  readonly slicks: Slick[] = [];
  /** What keeps going by itself: gas, rockets, smoke, bees. */
  readonly unruly = new Unruly();
  /** What goes through the glass of cars. */
  readonly boarding = new Boarding();
  /** Golf balls, eggs and cans, by the dozen. */
  readonly pellets = new Pellets();
  /** Chains and cords between the bridge and what was thrown. */
  readonly tethers = new Tethers();
  /** Bedsheets in the air and over cars. */
  readonly sheets = new Sheets();
  /** What cars drag along under their noses. */
  readonly drags = new Drags();
  readonly clouds: readonly Cloud[] = this.unruly.clouds;
  readonly swarms: Swarm[] = this.unruly.swarms;
  /** Cars that have been told about because glue holds them. */
  private glued = new Set<Vehicle>();
  private leaks: { item: Item; left: number; owed: number }[] = [];

  init(ctx: GameContext): void {
    this.boarding.init(ctx); this.pellets.init(ctx); this.tethers.init(ctx); this.drags.init(ctx);
    this.pellets.onSpread = (kind, at) => {
      // They take the grip off tyres one by one, but people see all of them at once.
      if (kind === 'egg' || kind === 'bill') return;
      if (this.slicks.length >= MOST) this.slicks.shift();
      this.slicks.push({ at: new Vector3(at.x, 0, at.z), radius: 2.4, age: 0, hold: 1, scare: 0.5 });
    };
    ctx.events.on('itemBroke', ({ item, point, velocity }) => {
      const { oil, glue, spill, rollers } = item.def;
      if (oil || glue) this.gush(ctx, item, velocity, oil ?? glue!, !!glue);
      if (rollers) this.scatter(point, velocity, rollers, heft(item.def));
      if (item.def.trick) this.unruly.start(ctx, item);
      if (spill?.reach) this.shower(ctx, point, spill, spill.reach);
    });
  }

  /** The drum gives way: most comes out at once, thrown forward, and the rest while it rolls on. */
  private gush(ctx: GameContext, item: Item, velocity: Vector3, litres: number, glue: boolean): void {
    const p = item.position, s = Math.hypot(velocity.x, velocity.z) || 1, x = velocity.x / s, z = velocity.z / s, far = Math.min(4, 0.6 + s * 0.16);
    for (const [along, share] of [[0, 0.28], [far * 0.5, 0.18], [far, 0.12]]) this.pool(ctx, P.set(p.x + x * along + (ctx.random() - 0.5) * 0.8, 0, p.z + z * along), litres * share, glue ? item : undefined);
    this.leaks.push({ item, left: litres * 0.42, owed: 0 });
  }

  /** Small things roll out over the road, further the faster they came. */
  private scatter(at: Vector3, velocity: Vector3, radius: number, scare: number): void {
    const s = Math.hypot(velocity.x, velocity.z) || 1, far = Math.min(16, s * 0.9);
    for (const along of [0, 0.33, 0.66, 1]) {
      if (this.slicks.length >= MOST) this.slicks.shift();
      const x = at.x + velocity.x / s * far * along;
      this.slicks.push({ at: new Vector3((Math.sign(at.x) || 1) * Math.max(0.5, x * (Math.sign(at.x) || 1)), 0, at.z + velocity.z / s * far * along), radius: radius * (1 - 0.15 * along), age: 0, hold: ROLLING, scare: along === 0.33 ? scare : 0 });
    }
  }

  /** Oil or glue on the road at a point. Running into a pool that is there makes that one bigger. */
  pool(ctx: GameContext, at: Vector3, litres: number, from?: Item): void {
    const glue = !!from;
    // The median barrier stops it.
    const x = (Math.sign(at.x) || 1) * Math.max(0.5, Math.abs(at.x)), near = this.slicks.find((q) => (glue ? q.glue : q.hold === OILY) && Math.hypot(q.at.x - x, q.at.z - at.z) < q.radius * 0.35);
    if (near) {
      near.radius = Math.min(3.4, Math.hypot(near.radius, SPREAD * Math.sqrt(litres)));
      if (near.radius > near.told! * 1.2) { near.told = near.radius; ctx.events.emit('oilSpilt', { point: near.at, radius: near.radius, glue }); }
      return;
    }
    if (this.slicks.length >= MOST) this.slicks.shift();
    const q: Slick = glue ? { at: new Vector3(x, 0, at.z), radius: 1.15 * SPREAD * Math.sqrt(litres), age: 0, hold: 1, glue, from } : { at: new Vector3(x, 0, at.z), radius: SPREAD * Math.sqrt(litres), age: 0, hold: OILY };
    q.told = q.radius; this.slicks.push(q);
    ctx.events.emit('oilSpilt', { point: q.at, radius: q.radius, glue });
  }

  /** What was in it comes down over everything near by, most of all over the windscreens in front of it. */
  private shower(ctx: GameContext, at: Vector3, spill: Spill, reach: number): void {
    const r = ctx.random;
    for (const v of ctx.vehicles) {
      v.toLocal(at, L);
      const s = v.spec, gap = Math.hypot(Math.max(0, Math.abs(L.x) - s.width / 2), Math.max(0, Math.abs(L.z) - s.length / 2));
      if (gap > reach || Math.abs(L.y) > 4) continue;
      const k = 1 - 0.75 * (gap / reach);
      // From ahead or above it lands on the glass, from the side on the doors, from behind on the boot.
      const glass = L.z > s.roofFront - 0.6, x = Math.max(-s.width / 2, Math.min(s.width / 2, L.x));
      if (v.splats.length >= MAX_SPLATS) v.splats.shift();
      v.splats.push(glass ? { x: x * 0.5, y: (s.cowlY + s.height) / 2, z: (s.cowl + s.roofFront) / 2, radius: (0.55 + 0.4 * r()) * k + 0.15, color: spill.color, wet: 0.8 }
        : { x, y: s.beltY, z: Math.max(-s.length / 2, Math.min(s.length / 2, L.z)), radius: (0.5 + 0.4 * r()) * k + 0.15, color: spill.color, wet: 0.8 });
    }
  }

  postStep(ctx: GameContext, dt: number): void {
    for (const l of this.leaks) {
      l.owed += dt;
      if (l.owed < 0.09 || l.item.position.y > 1.3) continue;
      const out = Math.min(l.left, 14 * l.owed + 0.02 * l.left); l.owed = 0; l.left -= out;
      this.pool(ctx, l.item.position, out, l.item.def.glue ? l.item : undefined);
    }
    this.leaks = this.leaks.filter((l) => l.left > 0.4 && ctx.items.includes(l.item));
    for (const s of this.slicks) s.age += dt;
    // Whatever lies in glue stays there.
    for (const s of this.slicks) if (s.glue) for (const { position: p, body, aboard } of ctx.items) if (!aboard && body.mode === 'soft' && p.y < 0.7 && Math.hypot(p.x - s.at.x, p.z - s.at.z) < s.radius) { const k = Math.exp(-dt * 9); for (let i = 0; i < body.v.length; i++) body.v[i] *= k; }
    for (const v of ctx.vehicles) this.tyres(ctx, v, dt);
    this.sheets.lift();
    this.boarding.postStep(ctx, dt);
    this.drags.postStep(ctx, dt);
    this.sheets.step(ctx, dt);
    this.pellets.step(ctx, dt);
    this.tethers.postStep(ctx, dt);
    this.unruly.step(ctx, dt);
  }

  /** What the tyres of one car roll over. */
  private tyres(ctx: GameContext, v: Vehicle, dt: number): void {
    const oily = this.slicks.some((s) => Math.abs(s.at.x - v.position.x) < s.radius + 3 && Math.abs(s.at.z - v.position.z) < s.radius + 4 + v.speed * dt);
    for (const w of v.wheels) {
      if (!w.attached) continue;
      if (oily && w.pos.y < v.spec.wheelRadius + 0.12) for (const s of this.slicks) {
        // Between two steps a fast wheel travels half a metre, so look back along its way.
        const x = w.pos.x - s.at.x, z = w.pos.z - s.at.z, u = v.velocity.x * dt, q = v.velocity.z * dt, l = u * u + q * q, t = l ? Math.max(0, Math.min(1, (x * u + z * q) / l)) : 0;
        // It takes a moment to spread.
        if (Math.hypot(x - u * t, z - q * t) < s.radius * Math.min(1, 0.45 + s.age * 0.6)) { w.hold = Math.min(w.hold, s.hold); if (s.glue) { w.tack = 1; if (v.speed > 5 && !this.glued.has(v)) { this.glued.add(v); ctx.events.emit('carGlued', { vehicle: v, item: s.from ?? null, point: w.pos }); } } break; }
      }
      if (w.tack && v.speed > 0.8) w.tack = Math.max(0, w.tack - dt * WEARS);
      if (w.hold < 1) w.hold = Math.min(1, w.hold + dt * DRIES * Math.min(1, v.speed / 8));
      if (w.flat && w.flat < 1) w.flat = Math.min(1, w.flat + dt * 1.6);
    }
    for (const it of ctx.items) if (it.def.spikes && it.position.y < 0.6 && Math.abs(it.position.z - v.position.z) < 6 && Math.abs(it.position.x - v.position.x) < 5) this.puncture(ctx, it, v, dt);
  }

  private puncture(ctx: GameContext, it: Item, v: Vehicle, dt: number): void {
    const r = it.object.matrix.makeRotationFromQuaternion(it.object.quaternion).elements;
    for (const w of v.wheels) {
      if (!w.attached || w.flat || w.pos.y > v.spec.wheelRadius + 0.25) continue;
      const x = w.pos.x - it.position.x, y = w.pos.y - v.spec.wheelRadius - it.position.y, z = w.pos.z - it.position.z;
      const across = x * r[8] + y * r[9] + z * r[10], along = x * r[0] + y * r[1] + z * r[2];
      const ux = v.velocity.x - it.velocity.x, uz = v.velocity.z - it.velocity.z, moved = (ux * r[8] + uz * r[10]) * dt, far = (ux * r[0] + uz * r[2]) * dt;
      // Did the tread pass over the mat during this step?
      const from = across - moved, lo = Math.min(across, from), hi = Math.max(across, from);
      if (lo > STRIP.wide + 0.05 || hi < -STRIP.wide - 0.05 || Math.abs(along - far / 2) > STRIP.long + 0.08) continue;
      w.flat = 0.15;
      ctx.events.emit('tyreBurst', { vehicle: v, point: w.pos });
    }
  }

  /** The swarms and the small things, for the instant replay. Everything else shows through items and events. */
  snapshot(): TricksFrame { return { swarms: this.swarms.map((s) => ({ ...s, at: s.at.clone() })), pellets: this.pellets.snapshot(), lines: this.tethers.snapshot(), sheets: this.sheets.snapshot() }; }
  restore({ swarms: a, pellets, lines, sheets }: TricksFrame, { swarms: b, pellets: next, lines: after, sheets: then }: TricksFrame, k: number): void {
    this.pellets.restore(pellets, next, k); this.tethers.restore(lines, after, k); this.sheets.restore(sheets, then, k);
    this.swarms.splice(0, Infinity, ...a.map((s, i) => ({ ...s, at: s.at.clone().lerp((b[i] ?? s).at, b[i] && b[i].at.distanceTo(s.at) < 5 ? k : 0) })));
  }

  clear(ctx: GameContext): void {
    this.unruly.clear(); this.boarding.clear(); this.pellets.clear(); this.tethers.clear(); this.sheets.clear(); this.drags.clear(); this.glued.clear();
    this.slicks.length = this.leaks.length = 0;
    for (const v of ctx.vehicles) for (const w of v.wheels) { w.hold = 1; w.flat = 0; w.tack = 0; }
  }
}
