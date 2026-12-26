import { Vector3 } from 'three';
import type { GameContext } from '../core/context';
import { Surfaces } from '../fx/surfaces';
import { mirrorPlan } from '../vehicles/mirrorPlan';
import { topline } from '../vehicles/shape';
import type { VehicleSpec } from '../vehicles/spec';
import type { Vehicle } from '../vehicles/vehicle';
import type { Item } from './item';

/** Points along each side of a sheet, and metres from one to the next: 2.6 m, king size. */
export const ACROSS = 13, GAP = 0.215;
const COUNT = ACROSS * ACROSS;
/** Steps the cloth takes in one of the game, rounds of pulling its threads tight in each, and sheets at once. */
const STEPS = 4, ROUNDS = 5;
export const MOST_SHEETS = 3;
/** How hard air pushes on cloth it meets squarely: half the density of air by what a square metre weighs. How much of that it does along it. */
const PUSH = 2.6, RUB = 0.035;
/** Points over the glass in front of the driver, and what each of them hides, counted like splashes. */
const HIDES = 0.1;

/** Pairs of points that hold each other: first, second, how far apart, how hard. */
const THREADS: [number, number, number, number][] = [];
for (let j = 0; j < ACROSS; j++) for (let i = 0; i < ACROSS; i++) {
  const n = j * ACROSS + i, to = (x: number, y: number, hard: number) => { if (i + x >= 0 && i + x < ACROSS && j + y < ACROSS) THREADS.push([n, n + y * ACROSS + x, GAP * Math.hypot(x, y), hard]); };
  to(1, 0, 1); to(0, 1, 1); to(1, 1, 0.5); to(-1, 1, 0.5);
}
/** How near a point must pass to a wiper or a mirror to stay hanging there, for how long after it met the car, and the speed below which nothing pulls it off. */
const CATCH = 0.36, SNAGS = 0.7, CALM = 9;
const hooks = new Map<string, number[][]>();
/** What cloth gets caught on, in the frame of the car: wipers and mirrors. */
function hooksOf(s: VehicleSpec): number[][] {
  let h = hooks.get(s.id);
  if (!h) { h = s.crewless ? [] : [0.5, 0, -0.5].map((x) => [x * Math.min(1, s.width / 1.9), topline(s, s.cowl) + 0.05, s.cowl]); for (const m of mirrorPlan(s).slice(1)) h.push([m.at[0], m.at[1] + 0.04, m.at[2] + 0.14]); hooks.set(s.id, h); }
  return h;
}
const lo = new Vector3(), hi = new Vector3(), P = new Vector3(), V = new Vector3(), L = new Vector3(), N = new Vector3(), A = new Vector3();

interface Sheet {
  item: Item;
  p: Float32Array; v: Float32Array; was: Float32Array;
  /** The car it lies over, and since when, game time. */
  car: Vehicle | null; since: number;
  still: number; awake: boolean;
  /** Where it hangs on: point of the cloth, hook of the car, and when that lets go. */
  caught: { k: number; hook: number; until: number }[];
  /** A copy of `p` for the replay, for as long as nothing moves. */
  copy: Float32Array | null;
}

/** Bedsheets: cloth that unfolds in the air, wraps itself round whatever drives into it and blinds the driver. Runs without a screen, as part of `Tricks`; `Linen` in `src/fx` draws them. */
export class Sheets {
  readonly list: Sheet[] = [];
  private surfaces = new Surfaces();
  private veiled = new Set<Vehicle>();
  private shown: Float32Array[] | null = null;

  /** Before anybody else writes down what is in front of the drivers. */
  lift(): void { for (const v of this.veiled) v.veil = 0; this.veiled.clear(); }

  /** The bundle comes undone. */
  private open(ctx: GameContext, item: Item): void {
    item.full = false; ctx.physics.remove(item.body);
    if (this.list.length >= MOST_SHEETS) this.forget(ctx, this.list[0]);
    const p = new Float32Array(COUNT * 3), v = new Float32Array(COUNT * 3), u = item.velocity, r = ctx.random, m = (ACROSS - 1) / 2;
    // It opens across the way it flies, a little askew.
    const way = A.copy(u).setY(u.y * 0.6).normalize(), side = V.set(way.z, 0.25 * (r() - 0.5), -way.x).normalize(), up = N.crossVectors(way, side);
    for (let k = 0; k < COUNT; k++) {
      const a = (k % ACROSS) - m, b = Math.floor(k / ACROSS) - m;
      for (let c = 0; c < 3; c++) {
        const out = (a * side.getComponent(c) + b * up.getComponent(c)) * GAP;
        p[k * 3 + c] = item.position.getComponent(c) + out * 0.22 + (r() - 0.5) * 0.05; v[k * 3 + c] = u.getComponent(c) * 0.95 + out * 6.5;
      }
      p[k * 3 + 1] = Math.max(0.05, p[k * 3 + 1]);
    }
    this.list.push({ item, p, v, was: new Float32Array(COUNT * 3), car: null, since: 0, caught: [], still: 0, awake: true, copy: null });
  }

  step(ctx: GameContext, dt: number): void {
    this.shown = null;
    for (const it of ctx.items) { const c = it.def.cloth; if (c !== undefined && it.full && it.age >= c) this.open(ctx, it); }
    for (const s of [...this.list]) {
      if (!ctx.items.includes(s.item)) { this.list.splice(this.list.indexOf(s), 1); continue; }
      if (s.car && !ctx.vehicles.includes(s.car)) { this.forget(ctx, s); continue; }
      this.stir(ctx, s, dt);
      if (s.awake) this.move(ctx, s, dt);
      this.cover(ctx, s);
    }
  }

  private forget(ctx: GameContext, s: Sheet): void {
    this.list.splice(this.list.indexOf(s), 1); const i = ctx.items.indexOf(s.item); if (i >= 0) ctx.items.splice(i, 1); ctx.scene.remove(s.item.object);
  }

  /** What drives past or over it stirs it up again. */
  private stir(ctx: GameContext, s: Sheet, dt: number): void {
    const at = s.item.position;
    for (const c of ctx.vehicles) {
      const x = at.x - c.position.x, z = at.z - c.position.z, far = c.spec.length / 2 + 2.2;
      if (c.speed < 1.5 || Math.abs(x) > far || Math.abs(z) > far) continue;
      if (!s.awake) { s.awake = true; s.still = 0; }
      if (c === s.car || c.speed < 8) continue;
      // The draught under and behind a fast car takes the edge of what lies on the road along.
      for (let k = 0; k < COUNT; k++) {
        const i = k * 3, a = s.p[i] - c.position.x, b = (s.p[i + 2] - c.position.z) * Math.sign(c.velocity.z || 1);
        if (s.p[i + 1] > 0.25 || Math.abs(a) > c.spec.width / 2 + 0.4 || b > c.spec.length / 2 || b < -c.spec.length / 2 - 2) continue;
        s.v[i + 1] += dt * 34 * ctx.random(); s.v[i] += (c.velocity.x * 0.5 - s.v[i]) * dt * 5; s.v[i + 2] += (c.velocity.z * 0.5 - s.v[i + 2]) * dt * 5;
      }
    }
  }

  private move(ctx: GameContext, s: Sheet, dt: number): void {
    const { p, v, was } = s, h = dt / STEPS, w = ctx.weather?.wind, t = ctx.time;
    s.copy = null;
    lo.set(Infinity, Infinity, Infinity); hi.set(-Infinity, -Infinity, -Infinity);
    for (let k = 0; k < COUNT; k++) { lo.min(P.fromArray(p, k * 3)); hi.max(P); }
    lo.addScalar(-0.8); hi.addScalar(0.8);
    this.surfaces.use(ctx.vehicles, lo, hi);
    // In the end the wind works it loose from a moving car, one corner after the other.
    if (s.car && s.car.speed > CALM) s.caught = s.caught.filter((c) => c.until > t);
    const wx = (w?.x ?? 0) + 0.8 * Math.sin(t * 5.1), wy = 0.9 * Math.sin(t * 7.3 + 1), wz = (w?.z ?? 0) + 0.8 * Math.cos(t * 6.2);
    let quick = 0, touch: Vehicle | null = null, ground = false;
    for (let step = 0; step < STEPS; step++) {
      for (let j = 0; j < ACROSS; j++) for (let i = 0; i < ACROSS; i++) {
        const k = (j * ACROSS + i) * 3, l = i ? k - 3 : k, r = i < ACROSS - 1 ? k + 3 : k, d = j ? k - ACROSS * 3 : k, u = j < ACROSS - 1 ? k + ACROSS * 3 : k;
        const ax = p[r] - p[l], ay = p[r + 1] - p[l + 1], az = p[r + 2] - p[l + 2], bx = p[u] - p[d], by = p[u + 1] - p[d + 1], bz = p[u + 2] - p[d + 2];
        let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
        const n = Math.hypot(nx, ny, nz) || 1; nx /= n; ny /= n; nz /= n;
        const x = wx - v[k], y = wy - v[k + 1], z = wz - v[k + 2], square = x * nx + y * ny + z * nz, fast = Math.hypot(x, y, z);
        // Slack cloth offers the air less.
        const open = Math.min(1, n / (GAP * GAP * 2.2)), a = square * (1 - 1 / (1 + PUSH * open * Math.abs(square) * h)), b = Math.min(0.3, RUB * fast * h);
        v[k] += nx * a + (x - nx * square) * b; v[k + 1] += ny * a + (y - ny * square) * b - 9.81 * h; v[k + 2] += nz * a + (z - nz * square) * b;
      }
      for (let k = 0; k < COUNT * 3; k++) { was[k] = p[k]; p[k] += v[k] * h; }
      for (let round = 0; round < ROUNDS; round++) for (const [m, n, rest, hard] of THREADS) {
        const a = m * 3, b = n * 3, x = p[b] - p[a], y = p[b + 1] - p[a + 1], z = p[b + 2] - p[a + 2], d2 = x * x + y * y + z * z;
        // Threads pull, they do not push. Only when it bunches up does cloth resist a little.
        if (d2 < rest * rest && d2 > rest * rest * 0.16) continue;
        const d = Math.sqrt(d2) || 1e-6, f = ((d - rest) / d) * 0.5 * (d > rest ? hard : 0.1);
        p[a] += x * f; p[a + 1] += y * f; p[a + 2] += z * f; p[b] -= x * f; p[b + 1] -= y * f; p[b + 2] -= z * f;
      }
      for (const c of s.caught) { const [x, y, z] = hooksOf(s.car!.spec)[c.hook]; s.car!.deform(x, y, z, P).toArray(p, c.k * 3); }
      for (let k = 0; k < COUNT; k++) {
        const i = k * 3;
        for (let c = i; c < i + 3; c++) v[c] = ((p[c] - was[c]) / h) * 0.9985;
        const on = this.surfaces.hit(p, v, i, 0.028, 0, 0.5);
        if (on === 'ground') { ground = true; const keep = 1 - 9 * h; v[i] *= keep; v[i + 2] *= keep; } else if (on) touch = on;
        if (step === STEPS - 1) quick = Math.max(quick, Math.abs(v[i]) + Math.abs(v[i + 1]) + Math.abs(v[i + 2]));
      }
    }
    if (touch || ground) s.item.airborne = false;
    if (touch && !s.car) this.drape(ctx, s, touch);
    if (s.car && t < s.since + SNAGS) this.snag(ctx, s, s.car);
    s.still = quick < 0.35 ? s.still + dt : 0;
    if (s.still > 0.6) { s.awake = false; v.fill(0); }
    // The thing itself is wherever the middle of the cloth is: that is where people and cameras look.
    P.set(0, 0, 0); V.set(0, 0, 0);
    for (let k = 0; k < COUNT * 3; k += 3) { P.x += p[k]; P.y += p[k + 1]; P.z += p[k + 2]; V.x += v[k]; V.y += v[k + 1]; V.z += v[k + 2]; }
    P.divideScalar(COUNT); V.divideScalar(COUNT);
    s.item.body.setPose([1, 0, 0, 0, 1, 0, 0, 0, 1], P.x, P.y, P.z, V.x, V.y, V.z, 0, 0, 0); s.item.sync();
  }

  /** Enough of it lies on a car to be that car's problem. */
  private drape(ctx: GameContext, s: Sheet, car: Vehicle): void {
    if (this.over(s, car) < 3) return;
    s.car = car; s.since = ctx.time; s.item.aboard = car;
    const speed = N.copy(s.item.velocity).sub(car.velocity).length();
    if (speed > 3) ctx.events.emit('itemHitVehicle', { item: s.item, vehicle: car, point: s.item.position, normal: A.copy(car.forward), impulse: 4, speed });
    ctx.events.emit('itemBoarded', { item: s.item, vehicle: car, how: 'clings', pane: 'windshield', point: s.item.position });
  }

  /** Wipers and mirrors catch what passes them. */
  private snag(ctx: GameContext, s: Sheet, car: Vehicle): void {
    hooksOf(car.spec).forEach((h, hook) => {
      if (s.caught.some((c) => c.hook === hook)) return;
      let best = CATCH * CATCH, k = -1;
      for (let i = 0; i < COUNT; i++) {
        car.toLocal(P.fromArray(s.p, i * 3), L); const d = (L.x - h[0]) ** 2 + (L.y - h[1]) ** 2 + (L.z - h[2]) ** 2;
        // What hangs together already cannot be stretched over two hooks further apart than its threads are long.
        if (d < best && s.caught.every((c) => { const o = hooksOf(car.spec)[c.hook]; return Math.hypot(...o.map((x, n) => x - h[n])) < GAP * 1.08 * Math.hypot((i % ACROSS) - (c.k % ACROSS), Math.floor(i / ACROSS) - Math.floor(c.k / ACROSS)); })) { best = d; k = i; }
      }
      if (k >= 0) s.caught.push({ k, hook, until: ctx.time + 5 + 7 * ctx.random() });
    });
  }

  /** How many of its points lie on the glass the driver looks through. */
  private over(s: Sheet, car: Vehicle): number {
    const q = car.spec, x = q.seat[0]; let n = 0;
    for (let k = 0; k < COUNT; k++) {
      car.toLocal(P.fromArray(s.p, k * 3), L);
      if (L.z > q.roofFront - 0.15 && L.z < q.cowl + 0.25 && L.y > q.cowlY - 0.12 && L.y < q.height + 0.15 && Math.abs(L.x - x) < 0.62) n++;
    }
    return n;
  }

  private cover(ctx: GameContext, s: Sheet): void {
    if (!s.car) return;
    const n = this.over(s, s.car);
    if (n) { s.car.veil = Math.max(s.car.veil, Math.min(1.3, n * HIDES)); this.veiled.add(s.car); }
    // Gone with the wind.
    else if (ctx.time > s.since + 0.5 && s.item.position.distanceTo(s.car.position) > s.car.spec.length / 2 + 1.5) { s.car = null; s.item.aboard = null; s.caught.length = 0; }
  }

  snapshot(): Float32Array[] { return this.list.map((s) => (s.copy ??= s.p.slice())); }
  /** Shows a moment between two copies. For drawing only. */
  restore(a: Float32Array[], b: Float32Array[], k: number): void {
    this.shown = a.map((p, i) => { const q = b[i]; if (!q || q === p || !k || a.length !== b.length) return p; const m = p.slice(); for (let c = 0; c < m.length; c++) m[c] += (q[c] - m[c]) * k; return m; });
  }
  get frame(): readonly Float32Array[] { return this.shown ?? this.list.map((s) => s.p); }

  clear(): void { this.lift(); for (const s of this.list) s.item.aboard = null; this.list.length = 0; this.shown = null; }
}
