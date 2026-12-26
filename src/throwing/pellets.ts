import { Vector3 } from 'three';
import type { GameContext } from '../core/context';
import { Surfaces } from '../fx/surfaces';
import { topline } from '../vehicles/shape';
import { paneAt } from '../vehicles/bend';
import { Glass, MAX_DENTS, MAX_SPLATS, type GlassPane, type Vehicle } from '../vehicles/vehicle';
import { RAIL_X } from '../world/road';
import type { Item } from './item';

export type PelletKind = 'golf' | 'egg' | 'can' | 'bill';
export const PELLETS: readonly PelletKind[] = ['golf', 'egg', 'can', 'bill'];

/** Something thrown that opens and lets go of many small things. */
export interface Scatter {
  kind: PelletKind; count: number;
  /** Opens by itself this many seconds after it was let go. */
  after?: number;
  /** Opens, or spits out some more, when it is hit this hard. N s */
  force: number;
  /** How fast they fly apart, m/s. */
  spread: number;
  /** They all come out of its front, its own +z, instead of flying every way. */
  front?: boolean;
}

interface Trait {
  /** Radius, metres, and what the air does to it: speed lost per metre. */ r: number; drag: number;
  bounce: number; grip: number;
  /** How hard it must hit to crack a windscreen or burst a side window, m/s, and how often it then does. */ cracks: number; odds: number;
  /** Speed from which it leaves a dent, and how deep a dent a blow of 20 m/s makes, metres. */ dents: number; depth: number;
  /** Grip left to a tyre that rolls over one. */ hold: number;
}
const TRAITS: Record<PelletKind, Trait> = {
  golf: { r: 0.0214, drag: 0.0055, bounce: 0.74, grip: 0.006, cracks: 9, odds: 0.2, dents: 8, depth: 0.014, hold: 0.42 },
  egg: { r: 0.024, drag: 0.011, bounce: 0, grip: 0.1, cracks: Infinity, odds: 0, dents: Infinity, depth: 0, hold: 1 },
  can: { r: 0.033, drag: 0.012, bounce: 0.3, grip: 0.014, cracks: 6, odds: 0.75, dents: 5, depth: 0.05, hold: 0.55 },
  bill: { r: 0.014, drag: 0, bounce: 0, grip: 0, cracks: Infinity, odds: 0, dents: Infinity, depth: 0, hold: 1 },
};
/** The longest step a pellet takes at once, seconds: at 60 m/s that is a third of a metre. */
const STEP = 1 / 180;
/** Most of them at once. The oldest go first. */
export const MOST_PELLETS = 320;
/** Numbers per pellet in a frame: kind (plus 8 when flattened), place, and turn about the upright, the side and its own long axis. */
export const FIELDS_OF_PELLET = 7;
/** An egg covers this much of a car, metres. */
const SPLASH = 0.13;
const YOLK = 0xe6b638;

/** Banknotes sink at this speed, m/s, and a car faster than this whirls them up again. */
const SINKS = 1.35, WHIRLS = 6;
/** Fewer notes than this lying about are nothing to stop for. */
const WORTH = 6;

/** Money on the road: roughly where, and how many notes. */
export interface Hoard { at: Vector3; left: number }

/** Where they all are at one moment. */
export interface PelletFrame { n: number; a: Float32Array }
const NONE: PelletFrame = { n: 0, a: new Float32Array(0) };

const BILL = PELLETS.indexOf('bill') + 1;
const P = new Vector3(), L = new Vector3(), V = new Vector3(), lo = new Vector3(), hi = new Vector3(), was = [0, 0, 0];

/**
 * Dozens of small things that bounce about among the cars: golf balls, eggs, cans. Far too many for the physics engine
 * and too light to move a car, but they crack glass, dent panels, roll under tyres and frighten people. Runs without a
 * screen, as part of `Tricks`; `Dozens` in `src/fx` draws them.
 */
export class Pellets {
  private readonly kind = new Uint8Array(MOST_PELLETS);
  private readonly p = new Float32Array(MOST_PELLETS * 3);
  private readonly v = new Float32Array(MOST_PELLETS * 3);
  private readonly turn = new Float32Array(MOST_PELLETS * 3);
  private readonly flat = new Uint8Array(MOST_PELLETS);
  private readonly awake = new Uint8Array(MOST_PELLETS);
  private readonly still = new Float32Array(MOST_PELLETS);
  /** Loud touches so far. Later ones are not worth telling anybody. */
  private readonly loud = new Uint8Array(MOST_PELLETS);
  private n = 0;
  private head = 0;
  private stirring = false;
  private surfaces = new Surfaces();
  private loads = new Map<Item, { left: number; next: number; landed: boolean }>();
  /** Called when the first of a load lands on the road. */
  onSpread?: (kind: PelletKind, at: Vector3) => void;
  private lands = new Set<PelletKind>();

  init(ctx: GameContext): void {
    const hit = ({ item, impulse }: { item: Item; impulse: number }) => { const s = item.def.scatter; if (s && impulse > s.force) this.open(ctx, item, s, impulse); };
    ctx.events.on('itemHitVehicle', hit); ctx.events.on('itemHitWorld', hit);
  }

  get count(): number { return this.n; }
  /** How many of one kind there still are. */
  number(kind: PelletKind): number { const k = PELLETS.indexOf(kind) + 1; let n = 0; for (let i = 0; i < this.n; i++) if (this.kind[i] === k) n++; return n; }

  /** The thing gives way and some or all of what is in it flies out. */
  private open(ctx: GameContext, item: Item, s: Scatter, impulse = 0): void {
    let l = this.loads.get(item);
    if (!l) this.loads.set(item, (l = { left: s.count, next: 0, landed: false }));
    if (!l.left || ctx.time < l.next) return;
    // What opens by itself empties in one go. The rest spits out some with every blow.
    const some = s.after !== undefined ? l.left : Math.min(l.left, Math.ceil(s.count * Math.min(0.6, 0.25 + 0.1 * (impulse / s.force))));
    l.left -= some; l.next = ctx.time + 0.18;
    if (!l.left) item.full = false;
    this.lands.add(s.kind);
    const r = ctx.random, u = item.velocity, d = item.def.size;
    if (s.front) item.toWorld(V.set(0, 0, 1)).sub(item.position); else V.set(0, 0, 0);
    for (let i = 0; i < some; i++) {
      // A ball of directions, thinner towards the rim, and stretched along the way it flies.
      const a = r() * 6.283, c = 2 * r() - 1, q = Math.sqrt(1 - c * c), k = s.spread * Math.sqrt(r()), far = 0.86 + 0.26 * r(), out = s.front ? 2 + 5 * r() : 0;
      this.add(s.kind, item.position.x + V.x * d + Math.cos(a) * q * d * 0.6, Math.max(0.05, item.position.y + V.y * d + c * d * 0.6), item.position.z + V.z * d + Math.sin(a) * q * d * 0.6,
        u.x * far + V.x * out + Math.cos(a) * q * k, u.y * far + V.y * out + c * k + (s.front ? 1.5 * r() : 0), u.z * far + V.z * out + Math.sin(a) * q * k, r);
    }
  }

  add(kind: PelletKind, x: number, y: number, z: number, vx: number, vy: number, vz: number, r: () => number): void {
    let i = this.n;
    if (i < MOST_PELLETS) this.n++; else { i = this.head; this.head = (this.head + 1) % MOST_PELLETS; }
    const k = i * 3;
    this.kind[i] = PELLETS.indexOf(kind) + 1; this.flat[i] = this.loud[i] = 0; this.awake[i] = 1; this.still[i] = 0;
    this.p[k] = x; this.p[k + 1] = y; this.p[k + 2] = z; this.v[k] = vx; this.v[k + 1] = vy; this.v[k + 2] = vz;
    this.turn[k] = r() * 6.283; this.turn[k + 1] = r() * 6.283; this.turn[k + 2] = r() * 6.283;
    this.stirring = true;
  }

  /** The last one takes the place of one that is gone. */
  private drop(i: number): void {
    const j = --this.n;
    if (i !== j) {
      for (const a of [this.kind, this.flat, this.awake, this.still, this.loud]) a[i] = a[j];
      for (const a of [this.p, this.v, this.turn]) for (let c = 0; c < 3; c++) a[i * 3 + c] = a[j * 3 + c];
    }
    this.head = 0; this.renamed++;
  }
  /** Goes up whenever one took another's place, so that the replay does not slide between the two. */
  private renamed = 0;

  step(ctx: GameContext, dt: number): void {
    this.shown = null;
    for (const it of ctx.items) { const s = it.def.scatter; if (s?.after !== undefined && it.full && it.age >= s.after) this.open(ctx, it, s); }
    for (const it of this.loads.keys()) if (!ctx.items.includes(it)) this.loads.delete(it);
    if (!this.n) { this.hoard = null; return; }
    this.tread(ctx, dt);
    if (this.kind.subarray(0, this.n).includes(BILL)) { this.whirl(ctx, dt); this.tally(dt); } else this.hoard = null;
    lo.set(Infinity, Infinity, Infinity); hi.set(-Infinity, -Infinity, -Infinity);
    let any = false;
    for (let i = 0; i < this.n; i++) if (this.awake[i]) { any = true; lo.min(P.fromArray(this.p, i * 3)); hi.max(P); }
    if (!any) return;
    this.stirring = true;
    lo.addScalar(-0.6); hi.addScalar(0.6);
    this.surfaces.use(ctx.vehicles, lo, hi);
    const steps = Math.max(1, Math.ceil(dt / STEP - 0.01));
    for (let i = this.n - 1; i >= 0; i--) if (this.awake[i]) { if (this.kind[i] === BILL) this.flutter(ctx, i, dt); else this.move(ctx, i, dt / steps, steps); }
  }

  /** A banknote: it goes where the air goes, sinks from side to side, and lies flat once it is down. */
  private flutter(ctx: GameContext, i: number, dt: number): void {
    const { p, v, turn } = this, k = i * 3, own = (i * 0.618) % 1, t = ctx.time * (3.4 + 2.2 * own) + own * 40, wind = ctx.weather?.wind, slow = Math.min(1, dt * 4.5);
    v[k] += ((wind ? wind.x * 0.7 : 0) + 1.1 * Math.sin(t) - v[k]) * slow; v[k + 2] += ((wind ? wind.z * 0.7 : 0) + 0.9 * Math.cos(t * 0.83) - v[k + 2]) * slow;
    v[k + 1] += (-SINKS * (0.8 + 0.5 * own) + 0.7 * Math.abs(Math.sin(t)) - v[k + 1]) * slow;
    for (let c = 0; c < 3; c++) p[k + c] += v[k + c] * dt;
    turn[k] += dt * (0.6 + 2.6 * own) * (i % 2 ? 1 : -1); turn[k + 1] = Math.PI / 2 + 0.95 * Math.sin(t); turn[k + 2] = 0.8 * Math.cos(t * 0.71);
    const on = this.surfaces.hit(p, v, k, TRAITS.bill.r, 0, 0.2);
    if (!on) return;
    if (on === 'ground') { this.awake[i] = 0; v[k] = v[k + 1] = v[k + 2] = 0; turn[k + 1] = Math.PI / 2 + 0.05 * (own - 0.5); turn[k + 2] = 0; }
  }

  /** What drives through a cloud of banknotes takes them along, and those on the road fly up behind it. */
  private whirl(ctx: GameContext, dt: number): void {
    const { p, v, kind } = this, r = ctx.random;
    for (const c of ctx.vehicles) {
      const fast = Math.hypot(c.velocity.x, c.velocity.z);
      if (fast < WHIRLS) continue;
      const fx = c.velocity.x / fast, fz = c.velocity.z / fast, half = c.spec.length / 2, wide = c.spec.width / 2 + 0.7, back = half + 1 + fast * 0.12;
      for (let i = 0; i < this.n; i++) {
        if (kind[i] !== BILL) continue;
        const k = i * 3, x = p[k] - c.position.x, z = p[k + 2] - c.position.z;
        if (Math.abs(x) > back + 1 || Math.abs(z) > back + 1 || p[k + 1] > c.spec.height + 1) continue;
        const along = x * fx + z * fz, aside = x * fz - z * fx;
        if (along > half + 0.8 || along < -back || Math.abs(aside) > wide || r() > dt * 9) continue;
        // Over the bonnet in front, tumbling after the car behind.
        const front = along > half * 0.5, on = fast * (front ? 0.55 : 0.2 + 0.35 * r()), out = Math.sign(aside || 1) * (0.6 + 2.2 * r());
        v[k] = fx * on + fz * out; v[k + 1] = fast * (front ? 0.2 : 0.05) + 1.6 + 1.8 * r(); v[k + 2] = fz * on - fx * out;
        this.awake[i] = 1; this.stirring = true;
      }
    }
  }

  /** Money lying about, if there is enough of it to stop for. */
  hoard: Hoard | null = null;
  private counts = 0;
  private tally(dt: number): void {
    if ((this.counts -= dt) > 0) return;
    this.counts = 0.25;
    // Where most of it is, not the middle of what the wind has carried off.
    let n = 0, x = 0, z = 0;
    for (let round = 0; round < 2; round++) {
      const mx = n ? x / n : 0, mz = n ? z / n : 0, all = !round; n = x = z = 0;
      for (let i = 0; i < this.n; i++) if (this.kind[i] === BILL && (all || Math.hypot(this.p[i * 3] - mx, this.p[i * 3 + 2] - mz) < 14)) { n++; x += this.p[i * 3]; z += this.p[i * 3 + 2]; }
      if (!n) break;
    }
    if (n < WORTH) { this.hoard = null; return; }
    (this.hoard ??= { at: new Vector3(), left: 0 }).left = n; this.hoard.at.set(x / n, 0.8, z / n);
  }
  /** The next note for somebody at `p`: near them, in reach of a hand, and on their side of the road. `own` spreads people out. */
  note(p: Vector3, own: number, out: Vector3): boolean {
    let best = 26;
    for (let i = 0; i < this.n; i++) if (this.kind[i] === BILL && this.p[i * 3 + 1] < 1.7 && this.p[i * 3] * p.x > 0 && Math.abs(this.p[i * 3]) > 0.8 && Math.abs(this.p[i * 3]) < RAIL_X - 0.5) {
      const far = Math.hypot(this.p[i * 3] - p.x, this.p[i * 3 + 2] - p.z) * (1 + 0.9 * ((i * 0.37 + own * 7) % 1));
      if (far < best) { best = far; out.fromArray(this.p, i * 3); }
    }
    return best < 26;
  }
  /** Somebody grabs what lies round a point. Returns how many notes that was. */
  take(at: Vector3, reach: number, most: number): number {
    let got = 0;
    for (let i = this.n - 1; i >= 0 && got < most; i--) if (this.kind[i] === BILL && Math.abs(this.p[i * 3 + 1] - at.y) < 1.2 && Math.hypot(this.p[i * 3] - at.x, this.p[i * 3 + 2] - at.z) < reach) { this.drop(i); got++; }
    if (got) this.stirring = true;
    return got;
  }

  private move(ctx: GameContext, i: number, h: number, steps: number): void {
    const { p, v, turn } = this, k = i * 3, kind = PELLETS[this.kind[i] - 1], T = TRAITS[kind], r = this.flat[i] ? 0.013 : T.r;
    let low = false;
    for (let s = 0; s < steps; s++) {
      const fast = Math.hypot(v[k], v[k + 1], v[k + 2]), keep = 1 - Math.min(0.5, T.drag * fast * h);
      v[k] *= keep; v[k + 1] = v[k + 1] * keep - 9.81 * h; v[k + 2] *= keep;
      p[k] += v[k] * h; p[k + 1] += v[k + 1] * h; p[k + 2] += v[k + 2] * h;
      was[0] = v[k]; was[1] = v[k + 1]; was[2] = v[k + 2];
      const grass = Math.abs(p[k]) > RAIL_X, on = this.surfaces.hit(p, v, k, r, this.flat[i] ? 0.1 : grass ? T.bounce * 0.35 : T.bounce, this.flat[i] || grass ? 0.1 : T.grip);
      if (!on) { low = false; continue; }
      low = on === 'ground';
      const blow = Math.hypot(v[k] - was[0], v[k + 1] - was[1], v[k + 2] - was[2]) / (1 + T.bounce);
      if ((blow > 1.6 || kind === 'egg') && this.touch(ctx, i, kind, on === 'ground' ? null : on, blow)) return;
      // An uneven road and a ball that spins never send it back quite the way it came.
      if (blow > 2 && T.bounce > 0.2) { const a = (ctx.random() - 0.5) * 0.24 * blow, b = (ctx.random() - 0.5) * 0.24 * blow; v[k] += a; v[k + 2] += b; }
    }
    const dt = h * steps, across = Math.hypot(v[k], v[k + 2]);
    if (low) {
      // Lies down and rolls.
      turn[k + 1] += (Math.PI / 2 - turn[k + 1]) * Math.min(1, dt * 14);
      if (across > 0.3) turn[k] += wrapped(Math.atan2(v[k], v[k + 2]) + Math.PI / 2 - turn[k]) * Math.min(1, dt * 9);
      turn[k + 2] += (across / r) * dt;
      this.still[i] = across < 0.12 ? this.still[i] + dt : 0;
      if (this.still[i] > 0.3) { this.awake[i] = 0; v[k] = v[k + 1] = v[k + 2] = 0; }
    } else { turn[k + 1] += dt * (4 + (i % 5) * 2.3); turn[k + 2] += dt * 5; }
  }

  /** It hits something. True when nothing is left of it. */
  private touch(ctx: GameContext, i: number, kind: PelletKind, car: Vehicle | null, blow: number): boolean {
    const k = i * 3;
    P.fromArray(this.p, k);
    if (!car && this.lands.delete(kind)) this.onSpread?.(kind, P);
    if (car) this.strike(ctx, kind, car, P, blow);
    if (kind === 'egg') { ctx.events.emit('pelletHit', { kind, vehicle: car, point: P, speed: blow, burst: true }); this.drop(i); return true; }
    // A can that lands hard splits, and what was in it sprays out.
    const burst = kind === 'can' && !this.flat[i] && blow > 7 && ctx.random() < 0.5;
    if (burst) this.flat[i] = 1;
    if (this.loud[i] < (car ? 6 : 3) && (blow > 2.5 || burst)) { this.loud[i]++; ctx.events.emit('pelletHit', { kind, vehicle: car, point: P, speed: blow, burst }); }
    return false;
  }

  /** What it does to a car. */
  private strike(ctx: GameContext, kind: PelletKind, car: Vehicle, at: Vector3, blow: number): void {
    const T = TRAITS[kind], s = car.spec, r = ctx.random;
    car.toLocal(at, L);
    if (kind === 'egg') {
      const half = s.length / 2, z = Math.max(-half, Math.min(half, L.z)), y = Math.max(s.clearance, Math.min(topline(s, z), L.y)), x = Math.max(-s.width / 2, Math.min(s.width / 2, L.x)), eggs = car.splats.filter((q) => q.color === YOLK);
      // One on top of another, or no room left for one more: it all runs together.
      const near = eggs.find((q) => Math.hypot(q.x - x, q.y - y, q.z - z) < q.radius) ?? (car.splats.length >= MAX_SPLATS ? eggs[Math.floor(r() * eggs.length)] : undefined);
      if (near) near.radius = Math.min(0.42, Math.hypot(near.radius, SPLASH * 0.8));
      else if (car.splats.length < MAX_SPLATS) car.splats.push({ x, y, z, radius: SPLASH * (0.9 + 0.4 * r()), color: YOLK, wet: 0.9 });
      return;
    }
    const pane: GlassPane | null = blow > Math.min(T.cracks, T.dents) ? paneAt(car, L) : null;
    if (pane) { if (blow > T.cracks && (s.panes ?? 15) & Glass[pane]) this.glass(ctx, car, pane, at, r() < T.odds * Math.min(1.5, blow / T.cracks)); return; }
    // The last places for dents are kept for heavier things.
    if (blow > T.dents && car.dents.length < MAX_DENTS - 4) car.addDent({ x: L.x, y: L.y, z: L.z, radius: T.r + 0.09, depth: T.depth * Math.min(1.5, blow / 20), dx: 0, dy: L.y > s.beltY - 0.25 ? -1 : 0, dz: L.y > s.beltY - 0.25 ? 0 : -Math.sign(L.z) });
  }

  private glass(ctx: GameContext, car: Vehicle, pane: GlassPane, at: Vector3, hard: boolean): void {
    if (!hard || car.brokenGlass & Glass[pane]) return;
    if (pane !== 'windshield') { car.brokenGlass |= Glass[pane]; ctx.events.emit('glassBroke', { vehicle: car, pane, point: at }); return; }
    if (car.crackedGlass & 1) return;
    car.glassHit.copy(L); car.glassHole = 0; car.crackedGlass |= 1;
    ctx.events.emit('glassCracked', { vehicle: car, pane, point: at });
  }

  /** Tyres roll over what lies on the road, and send it flying or squash it. */
  private tread(ctx: GameContext, dt: number): void {
    const { p, v } = this, r = ctx.random;
    for (const c of ctx.vehicles) {
      const fast = Math.hypot(c.velocity.x, c.velocity.z);
      if (fast < 1.5) continue;
      const far = c.spec.length / 2 + fast * dt, x0 = c.position.x, z0 = c.position.z, fx = c.velocity.x / fast, fz = c.velocity.z / fast;
      for (let i = 0; i < this.n; i++) {
        const k = i * 3;
        if (this.kind[i] === BILL || p[k + 1] > 0.12 || Math.abs(p[k] - x0) > far || Math.abs(p[k + 2] - z0) > far) continue;
        for (const w of c.wheels) {
          if (!w.attached || w.pos.y > c.spec.wheelRadius + 0.12) continue;
          const x = p[k] - w.pos.x, z = p[k + 2] - w.pos.z, along = x * fx + z * fz, aside = x * fz - z * fx;
          if (Math.abs(aside) > 0.14 || along > 0.1 || along < -0.1 - fast * dt) continue;
          const kind = PELLETS[this.kind[i] - 1], side = Math.sign(aside + (r() - 0.5) * 0.1) || 1;
          if (!this.flat[i]) w.hold = Math.min(w.hold, TRAITS[kind].hold);
          if (kind === 'can' && !this.flat[i]) { this.flat[i] = 1; P.fromArray(p, k); ctx.events.emit('pelletHit', { kind, vehicle: null, point: P, speed: fast * 0.5, burst: true }); }
          // Pinched out from under the tread, or thrown back by it.
          const out = side * (0.6 + 2.6 * r()), on = fast * (kind === 'can' ? 0.12 : 0.15 + 0.45 * r());
          v[k] = fx * on + fz * out; v[k + 1] = (kind === 'can' ? 0.5 : 0.8 + 2.6 * r()); v[k + 2] = fz * on - fx * out;
          this.awake[i] = 1; this.still[i] = 0;
          break;
        }
      }
    }
  }

  private last: PelletFrame = NONE;
  /** What the replay shows instead of the present. */
  private shown: PelletFrame | null = null;

  /** Where all of them are now. The same object comes back for as long as nothing moves. */
  snapshot(): PelletFrame {
    if (!this.stirring) return this.last;
    this.stirring = false;
    if (!this.n) return (this.last = NONE);
    const { n, kind, flat, p, turn } = this, a = new Float32Array(n * FIELDS_OF_PELLET + 1);
    for (let i = 0, o = 0; i < n; i++) { a[o++] = kind[i] + 8 * flat[i]; for (let c = 0; c < 3; c++) a[o++] = p[i * 3 + c]; for (let c = 0; c < 3; c++) a[o++] = turn[i * 3 + c]; }
    a[a.length - 1] = this.renamed;
    return (this.last = { n, a });
  }
  /** Shows a moment between two copies. For drawing only. */
  restore(a: PelletFrame, b: PelletFrame, k: number): void {
    if (a === b || !k || a.a[a.a.length - 1] !== b.a[b.a.length - 1]) { this.shown = a; return; }
    const m = new Float32Array(a.a);
    for (let i = 0; i < a.n; i++) for (let c = i * FIELDS_OF_PELLET + 1, e = c + 6; c < e; c++) m[c] += (b.a[c] - m[c]) * k;
    this.shown = { n: a.n, a: m };
  }
  /** What there is to draw. */
  get frame(): PelletFrame { return this.shown ?? this.snapshot(); }

  clear(): void { this.n = this.head = 0; this.loads.clear(); this.lands.clear(); this.last = NONE; this.shown = null; this.stirring = false; this.hoard = null; this.counts = 0; }
}

/** The short way round. */
const wrapped = (a: number): number => a - 2 * Math.PI * Math.round(a / (2 * Math.PI));
