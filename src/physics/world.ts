import { apart, holdJoint, type Joint } from './joint';
import { loops, MOST, queue, QUEUE } from './kernel';
import type { SoftBody } from './softbody';

/** Axis-aligned immovable box (barriers, piers). */
export interface StaticBox {
  min: [number, number, number];
  max: [number, number, number];
  friction: number;
  material: string;
}

export interface Contact {
  a: SoftBody;
  /** null when `a` hit the ground or a static box. */
  b: SoftBody | null;
  /** What `a` hit when b is null: 'asphalt', 'grass', 'concrete', 'steel'... */
  surface: string;
  x: number; y: number; z: number;
  /** Substep in which `speed` peaked. */
  at: number;
  /** Points from b (or the surface) toward a. */
  nx: number; ny: number; nz: number;
  /** Total normal impulse during this step, N·s. */
  impulse: number;
  /** Highest closing speed seen during this step, m/s. */
  speed: number;
  /** Highest sliding speed along the surface, m/s. */
  slide: number;
}

/** One touching point of a hard object in the current substep. b is a triangle of a car, or null for scenery. */
interface Touch {
  a: SoftBody; i: number; b: SoftBody | null; ia: number; ib: number; ic: number; ba: number; bb: number; bc: number;
  nx: number; ny: number; nz: number; pen: number; mu: number; surface: string; floor: number;
  /** Speed along the normal to leave with, per substep; accumulated push. */
  /** Set when b has a hull: where it is touched, as an arm from its middle. */
  arm: number[] | null;
  want: number; W: number; most: number; sum: number; close: number; slide: number; fx: number; fy: number; fz: number;
}

export interface GroundSample { height: number; friction: number; material: string }

const V = [0, 0, 0], U = [0, 0, 0], Q = [0, 0, 0, 0, 0, 0];
/** Solver substep. Game time always advances in whole multiples of this. */
export const H = 1 / 960;
const G = -9.81;
/** Overlap is pushed out at this speed (m/s) at most, so deep contacts never explode. */
const RECOVERY = 1.4;
/** What a bumper cover or wheel arch can hold back at one point, N. */
const FLIMSY = 800;
/** The same for floors and sides, against something round. */
const FLOOR = 4000;
/** Overlap left alone between hard objects and car bodies, so a wedged object does not saw at the metal. */
const SLOP = 0.01;

const MEAN = [0, 0, 0];
/** Mean velocity of a body's nodes, into MEAN, and how much any of them differs from it, m/s. */
function spread({ v, n }: SoftBody): number {
  MEAN[0] = MEAN[1] = MEAN[2] = 0;
  for (let k = 0; k < n * 3; k++) MEAN[k % 3] += v[k] / n;
  let most = 0;
  for (let k = 0; k < n * 3; k += 3) most = Math.max(most, (v[k] - MEAN[0]) ** 2 + (v[k + 1] - MEAN[1]) ** 2 + (v[k + 2] - MEAN[2]) ** 2);
  return Math.sqrt(most);
}

/** Share of its speed that a thing keeps when it comes back off a car, on top of its own `restitution`. */
const REBOUND = 0.03;
/** How far the middle of a body moves along a direction in this substep. */
function drift({ x, xp, invMass, mass, n }: SoftBody, nx: number, ny: number, nz: number): number {
  let sum = 0;
  for (let i = 0, k = 0; i < n; i++, k += 3) sum += ((x[k] - xp[k]) * nx + (x[k + 1] - xp[k + 1]) * ny + (x[k + 2] - xp[k + 2]) * nz) / invMass[i];
  return sum / mass;
}
/** Moves all of a body, so that it is faster along a direction from now on. */
function nudge({ x }: SoftBody, by: number, nx: number, ny: number, nz: number): void {
  for (let k = 0; k < x.length; k += 3) { x[k] += nx * by; x[k + 1] += ny * by; x[k + 2] += nz * by; }
}

export class PhysicsWorld {
  readonly bodies: SoftBody[] = [];
  readonly statics: StaticBox[] = [];
  /** Hitches and straps between bodies. One that gives way is taken off the list and says so through `onBreak`. */
  readonly joints: Joint[] = [];
  /** Terrain lookup. `out` is reused. */
  ground: (x: number, z: number, out: GroundSample) => void = (_x, _z, o) => {
    o.height = 0; o.friction = 0.7; o.material = 'asphalt';
  };
  /** This far to either side of x = 0 the ground is level at height 0, and nodes above it need not ask. */
  flat = 0;
  /** Contacts from the latest step, one per touching pair, strongest first. */
  readonly contacts: Contact[] = [];

  private map = new Map<number, Contact>();
  private gs: GroundSample = { height: 0, friction: 0.7, material: 'asphalt' };
  private pairs: { a: SoftBody; b: SoftBody; list: Int32Array; count: number; skin: boolean; ramp: boolean }[] = [];
  private pool: Int32Array[] = [];
  /** Which substep of the step this is, and seconds simulated before the step. */
  private now = 0;
  private past = 0;
  private touches: Touch[] = [];
  private boxHits = new Map<SoftBody, StaticBox[]>();

  add(b: SoftBody): SoftBody { this.bodies.push(b); return b; }

  remove(b: SoftBody): void {
    b.removed = true;
    const i = this.bodies.indexOf(b);
    if (i >= 0) this.bodies.splice(i, 1);
  }

  /** Advances the simulation by `n` substeps. */
  step(n: number): void {
    const dt = n * H;
    this.map.clear();
    for (const b of this.bodies) b.updateBounds(dt);
    this.buildPairs(dt);
    for (let i = this.joints.length - 1; i >= 0; i--) if (this.joints[i].a.body.removed || this.joints[i].b.body.removed) this.joints.splice(i, 1);
    // What hangs together wakes together.
    for (const { a: { body: a }, b: { body: b } } of this.joints) if ((a.mode === 'asleep') !== (b.mode === 'asleep')) { a.wake(); b.wake(); }
    const held = this.joints.filter((j) => j.a.body.mode === 'soft' && j.b.body.mode === 'soft');
    const live = this.bodies.filter((b) => b.mode === 'soft');
    // The kernel takes them all at once. Whatever it has no numbers of is done here.
    const swift = live.filter((b) => b.address).slice(0, MOST), rest = live.filter((b) => !swift.includes(b)), hard = live.filter((b) => b.rigid);
    swift.forEach((b, i) => { queue[i] = b.address; });
    for (let s = 0; s < n; s++) {
      this.now = s;
      for (const b of live) b.applyForces?.(H);
      if (swift.length) loops!.first(QUEUE, swift.length, H, G * H);
      for (const b of rest) { b.advance(H, G * H); b.solveBeams(H); }
      for (const b of hard) b.readPose();
      // Several straps over one load share it only after a few rounds.
      for (let i = 0; i < 4; i++) for (const j of held) if (!i || j.fixed) holdJoint(j, H, !i);
      for (const p of this.pairs) if (p.ramp) this.solveRamp(p.b, p.a); else if (p.skin) this.solveSkinPair(p); else this.solveNodePair(p);
      for (const b of live) this.solveStatic(b);
      if (swift.length) loops!.last(QUEUE, swift.length, H);
      for (const b of rest) b.settle(H);
      for (const b of hard) b.rigidify();
    }
    this.past += dt;
    for (const b of swift) b.collect();
    for (const j of held) if (apart(j) > j.slack) { this.joints.splice(this.joints.indexOf(j), 1); j.onBreak?.(); }
    this.settle(live, dt);
    this.contacts.length = 0;
    const c6 = [0, 0, 0, 0, 0, 0];
    for (const c of this.map.values()) {
      // Carry the point along with whatever was hit, so it matches poses at the end of the step.
      if (c.b) {
        c.b.centre(c6);
        const left = (n - 1 - c.at) * H;
        c.x += c6[3] * left; c.y += c6[4] * left; c.z += c6[5] * left;
      }
      this.contacts.push(c);
    }
    this.contacts.sort((p, q) => q.impulse - p.impulse);
  }

  /** Puts still bodies to sleep. A pile goes together, or the ones left awake would push against sleepers. */
  private settle(live: SoftBody[], dt: number): void {
    const ready = new Set<SoftBody>();
    for (const b of live) {
      if (b.lies()) b.stillTime += dt; else b.stillTime = 0;
      if (b.stillTime > 1) ready.add(b);
    }
    for (let again = ready.size > 0; again;) {
      again = false;
      for (const { a, b } of this.pairs) if (ready.has(a) !== ready.has(b)) { ready.delete(a); ready.delete(b); again = true; }
      for (const { a: { body: a }, b: { body: b } } of this.joints) if (ready.has(a) !== ready.has(b)) { ready.delete(a); ready.delete(b); again = true; }
    }
    for (const b of ready) { b.mode = 'asleep'; b.v.fill(0); }
  }

  /**
   * Hands a driven body to the solver. Its owner already moved it through this step, so step it
   * back first or it would travel twice as far.
   */
  private release(b: SoftBody, dt: number): void {
    b.mode = 'soft';
    for (let k = 0; k < b.x.length; k++) b.x[k] -= b.v[k] * dt;
  }

  private static overlap(a: SoftBody, b: { min: ArrayLike<number>; max: ArrayLike<number> }): boolean {
    return a.min[0] < b.max[0] && a.max[0] > b.min[0] && a.min[1] < b.max[1] &&
      a.max[1] > b.min[1] && a.min[2] < b.max[2] && a.max[2] > b.min[2];
  }

  private buildPairs(dt: number): void {
    for (const p of this.pairs) this.pool.push(p.list);
    this.pairs.length = 0;
    this.boxHits.clear();
    for (const b of this.bodies) b.near.length = 0;
    const bs = this.bodies;
    // Sorting along the road keeps this near-linear in the number of cars.
    bs.sort((p, q) => p.min[2] - q.min[2]);
    for (let i = 0; i < bs.length; i++) {
      const a = bs[i];
      const boxes = this.statics.filter((s) => PhysicsWorld.overlap(a, s));
      if (boxes.length) {
        if (a.mode === 'driven') { if (this.touchesBox(a, boxes, dt)) this.release(a, dt); }
        this.boxHits.set(a, boxes);
      }
      for (let j = i + 1; j < bs.length && bs[j].min[2] < a.max[2]; j++) {
        const b = bs[j];
        if (a.mode === 'asleep' && b.mode === 'asleep') continue;
        if (!PhysicsWorld.overlap(a, b) || a.spares === b || b.spares === a || this.together(a, b)) continue;
        this.addPair(a, b, dt);
      }
    }
  }

  /** A trailer cannot run into the truck that pulls it as long as both just follow the road, nor a load into what it is strapped to. */
  private together(a: SoftBody, b: SoftBody): boolean {
    for (const j of this.joints) if ((j.a.body === a && j.b.body === b) || (j.a.body === b && j.b.body === a)) return j.fixed || (a.mode === 'driven' && b.mode === 'driven');
    return false;
  }

  private touchesBox(b: SoftBody, boxes: StaticBox[], dt: number): boolean {
    for (const s of boxes) for (let i = 0; i < b.n; i++) {
      const k = i * 3, r = b.radius[i];
      let inside = true;
      for (let a = 0; a < 3 && inside; a++) {
        const p = b.x[k + a], q = p + b.v[k + a] * dt;
        if (Math.max(p, q) + r < s.min[a] || Math.min(p, q) - r > s.max[a]) inside = false;
      }
      if (inside) return true;
    }
    return false;
  }

  private addPair(a: SoftBody, b: SoftBody, dt: number): void {
    // The one with a skin is always `b`.
    if (a.skin.length && !b.skin.length) { const t = a; a = b; b = t; }
    const skin = !a.skin.length && b.skin.length > 0;
    // What lies in a car's way is driven onto by its flat faces. What comes down on a car lands on its skin.
    const ramp = skin && !!a.hull && a.mid[1] < (b.min[1] + b.max[1]) / 2;
    let list = this.pool.pop() ?? new Int32Array(1024);
    let count = 0;
    const push = (i: number, j: number) => {
      if (count * 2 + 2 > list.length) { const g = new Int32Array(list.length * 2); g.set(list); list = g; }
      list[count * 2] = i; list[count * 2 + 1] = j; count++;
    };
    const x = a.x, y = b.x;
    if (ramp) {
      a.readPose();
      for (let i = 0; i < b.n; i++) {
        const k = i * 3, rv = Math.hypot(a.v[0] - b.v[k], a.v[1] - b.v[k + 1], a.v[2] - b.v[k + 2]);
        if (a.clearance(y[k], y[k + 1], y[k + 2], Q) < b.radius[i] + 0.1 + rv * dt) count++;
      }
    } else for (let i = 0, wild = spread(b); i < a.n; i++) {
      const k = i * 3, ra = a.radius[i];
      const x0 = x[k], x1 = x[k + 1], x2 = x[k + 2];
      const reach = ra + b.maxRadius + b.skinThickness + 0.5;
      if (x0 < b.min[0] - reach || x0 > b.max[0] + reach || x1 < b.min[1] - reach ||
        x1 > b.max[1] + reach || x2 < b.min[2] - reach || x2 > b.max[2] + reach) continue;
      // No node of `b` comes nearer than this fast, so what is further off needs no closer look.
      const fast = (Math.hypot(a.v[k] - MEAN[0], a.v[k + 1] - MEAN[1], a.v[k + 2] - MEAN[2]) + wild) * dt;
      if (skin) {
        const t = b.skin, most = (ra + b.skinThickness + Math.max(0.75, b.skinReach) + fast) ** 2;
        for (let q = 0; q < t.length; q += 3) {
          const p = t[q] * 3, p2 = t[q + 1] * 3, p3 = t[q + 2] * 3;
          const cx = (y[p] + y[p2] + y[p3]) / 3 - x0, cy = (y[p + 1] + y[p2 + 1] + y[p3 + 1]) / 3 - x1,
            cz = (y[p + 2] + y[p2 + 2] + y[p3 + 2]) / 3 - x2;
          if (cx * cx + cy * cy + cz * cz > most) continue;
          const rv = Math.hypot(a.v[k] - b.v[p], a.v[k + 1] - b.v[p + 1], a.v[k + 2] - b.v[p + 2]);
          const lim = ra + b.skinThickness + Math.max(0.75, b.skinReach) + rv * dt;
          if (cx * cx + cy * cy + cz * cz < lim * lim) push(i, q);
        }
      } else {
        const most = (ra + b.maxRadius + 0.02 + fast) ** 2;
        for (let j = 0; j < b.n; j++) {
          const m = j * 3;
          const dx = y[m] - x0, dy = y[m + 1] - x1, dz = y[m + 2] - x2;
          if (dx * dx + dy * dy + dz * dz > most) continue;
          const rv = Math.hypot(a.v[k] - b.v[m], a.v[k + 1] - b.v[m + 1], a.v[k + 2] - b.v[m + 2]);
          const lim = ra + b.radius[j] + 0.02 + rv * dt;
          if (dx * dx + dy * dy + dz * dz < lim * lim) push(i, j);
        }
      }
    }
    if (skin && a.rigid) b.near.push(a);
    const wide = !skin && (a.broad || b.broad) ? [...this.across(a, b, dt), ...this.across(b, a, dt)] : [];
    if (!count && !wide.some((w) => w.near) && (a.mode === 'driven' || b.mode === 'driven')) wide.length = 0;
    if (!count && !wide.length) { this.pool.push(list); return; }
    // Lying next to something still is no reason to stay awake.
    const stirA = a.mode === 'asleep' || !b.stillTime, stirB = b.mode === 'asleep' || !a.stillTime;
    if (a.mode === 'driven') this.release(a, dt); else if (stirA) a.wake();
    if (b.mode === 'driven') this.release(b, dt); else if (stirB) b.wake();
    if (count) this.pairs.push({ a, b, list, count, skin, ramp }); else this.pool.push(list);
    for (const w of wide) this.pairs.push({ a: w.a, b: w.b, list: w.list, count: w.count, skin: true, ramp: false });
  }

  /**
   * Nodes of one car near the skin of a big vehicle, whose own nodes are too far apart to stop them.
   * `near` says that one of them could touch it during this step.
   */
  private across(a: SoftBody, b: SoftBody, dt: number): { a: SoftBody; b: SoftBody; list: Int32Array; count: number; near: boolean }[] {
    if (!b.broad) return [];
    const x = a.x, y = b.x, t = b.skin, out: number[] = [];
    const wild = spread(b);
    let near = false;
    for (let i = 0; i < a.n; i++) {
      const k = i * 3, r = a.radius[i] + b.skinThickness, far = r + 0.3;
      if (x[k] < b.min[0] - far || x[k] > b.max[0] + far || x[k + 1] < b.min[1] - far || x[k + 1] > b.max[1] + far || x[k + 2] < b.min[2] - far || x[k + 2] > b.max[2] + far) continue;
      const most = (r + b.skinReach + 0.05 + (Math.hypot(a.v[k] - MEAN[0], a.v[k + 1] - MEAN[1], a.v[k + 2] - MEAN[2]) + wild) * dt) ** 2;
      for (let q = 0; q < t.length; q += 3) {
        const p = t[q] * 3, p2 = t[q + 1] * 3, p3 = t[q + 2] * 3;
        const cx = (y[p] + y[p2] + y[p3]) / 3 - x[k], cy = (y[p + 1] + y[p2 + 1] + y[p3 + 1]) / 3 - x[k + 1], cz = (y[p + 2] + y[p2 + 2] + y[p3 + 2]) / 3 - x[k + 2];
        if (cx * cx + cy * cy + cz * cz > most) continue;
        const go = Math.hypot(a.v[k] - b.v[p], a.v[k + 1] - b.v[p + 1], a.v[k + 2] - b.v[p + 2]) * dt, lim = r + b.skinReach + 0.05 + go;
        if (cx * cx + cy * cy + cz * cz > lim * lim) continue;
        const ux = y[p2] - y[p], uy = y[p2 + 1] - y[p + 1], uz = y[p2 + 2] - y[p + 2], wx = y[p3] - y[p], wy = y[p3 + 1] - y[p + 1], wz = y[p3 + 2] - y[p + 2];
        const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx, d = -(cx * nx + cy * ny + cz * nz) / (Math.hypot(nx, ny, nz) || 1);
        if (d > r + 0.05 + go || d < -0.3 - go) continue;
        out.push(i, q);
        near ||= d < r + 0.02 + go && d > -0.05;
      }
    }
    return out.length ? [{ a, b, list: Int32Array.from(out), count: out.length / 2, near }] : [];
  }

  private record(
    a: SoftBody, b: SoftBody | null, surface: string, x: number, y: number, z: number,
    nx: number, ny: number, nz: number, impulse: number, speed: number, slide: number,
  ): void {
    const key = a.id * 100003 + (b ? b.id : surface.length + 90000);
    let c = this.map.get(key);
    // Big vehicles are met by nodes and by skin, from either side. It is one contact all the same.
    if (!c && b && (a.broad || b.broad) && (c = this.map.get(b.id * 100003 + a.id))) { nx = -nx; ny = -ny; nz = -nz; }
    if (!c) { this.map.set(key, { a, b, surface, x, y, z, at: this.now, nx, ny, nz, impulse, speed, slide }); return; }
    c.impulse += impulse;
    if (slide > c.slide) c.slide = slide;
    if (speed > c.speed) { c.speed = speed; c.at = this.now; c.x = x; c.y = y; c.z = z; c.nx = nx; c.ny = ny; c.nz = nz; }
  }

  private solveNodePair(p: { a: SoftBody; b: SoftBody; list: Int32Array; count: number }): void {
    const { a, b, list, count } = p;
    const xa = a.x, xb = b.x, pa = a.xp, pb = b.xp;
    const mu = Math.sqrt(a.friction * b.friction), e = Math.max(a.restitution, b.restitution);
    for (let q = 0; q < count; q++) {
      const i = list[q * 2], j = list[q * 2 + 1], i3 = i * 3, j3 = j * 3;
      const dx = xa[i3] - xb[j3], dy = xa[i3 + 1] - xb[j3 + 1], dz = xa[i3 + 2] - xb[j3 + 2];
      const r = a.radius[i] + b.radius[j], d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= r * r || d2 < 1e-12) continue;
      const d = Math.sqrt(d2), nx = dx / d, ny = dy / d, nz = dz / d;
      const rx = xa[i3] - pa[i3] - xb[j3] + pb[j3], ry = xa[i3 + 1] - pa[i3 + 1] - xb[j3 + 1] + pb[j3 + 1],
        rz = xa[i3 + 2] - pa[i3 + 2] - xb[j3 + 2] + pb[j3 + 2];
      const vn = rx * nx + ry * ny + rz * nz, close = vn < 0 ? -vn : 0;
      // Stopping the approach takes an impulse; easing out old overlap only moves things. Rigid bodies
      // stop all at once, so the rebound comes from `restitution` and nothing else.
      const hard = (a.rigid || b.rigid) && close > H, stop = hard ? close : Math.min(r - d, close), ease = Math.min(r - d - stop, RECOVERY * H), push = stop + (close / H > 1 ? close * e : 0);
      const W = a.mobility(i, nx, ny, nz) + b.mobility(j, nx, ny, nz), lam = push / W;
      let tx = rx - vn * nx, ty = ry - vn * ny, tz = rz - vn * nz;
      const tl = Math.sqrt(tx * tx + ty * ty + tz * tz);
      let f = 0;
      if (tl > 1e-9) { tx /= tl; ty /= tl; tz /= tl; f = Math.min(mu * lam, tl / (a.mobility(i, tx, ty, tz) + b.mobility(j, tx, ty, tz))); }
      const cx = nx * lam - tx * f, cy = ny * lam - ty * f, cz = nz * lam - tz * f;
      a.push(i, cx, cy, cz, false); b.push(j, -cx, -cy, -cz, false);
      if (ease > 0) { const m = ease / W; a.push(i, nx * m, ny * m, nz * m, true); b.push(j, -nx * m, -ny * m, -nz * m, true); }
      this.record(a, b, '', xb[j3] + nx * b.radius[j], xb[j3 + 1] + ny * b.radius[j], xb[j3 + 2] + nz * b.radius[j],
        nx, ny, nz, lam / H, close / H, tl / H);
    }
  }

  /** Nodes of `a` against the triangles of `b`. */
  private solveSkinPair(p: { a: SoftBody; b: SoftBody; list: Int32Array; count: number }): void {
    const { a, b, list, count } = p;
    const xa = a.x, y = b.x, skin = b.skin;
    const mu = Math.sqrt(a.friction * b.friction), e = Math.max(a.restitution, b.restitution);
    for (let q = 0; q < count; q++) {
      const i = list[q * 2], t = list[q * 2 + 1], k = i * 3;
      const ia = skin[t], ib = skin[t + 1], ic = skin[t + 2], A = ia * 3, B = ib * 3, C = ic * 3;
      const ux = y[B] - y[A], uy = y[B + 1] - y[A + 1], uz = y[B + 2] - y[A + 2];
      const wx = y[C] - y[A], wy = y[C + 1] - y[A + 1], wz = y[C + 2] - y[A + 2];
      let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
      const px = xa[k] - y[A], py = xa[k + 1] - y[A + 1], pz = xa[k + 2] - y[A + 2], r = a.radius[i] + b.skinThickness;
      // Most candidates are too far off the plane. That shows without a root or a division.
      const n2 = nx * nx + ny * ny + nz * nz, off = px * nx + py * ny + pz * nz;
      if (off * off > (off > 0 ? r * r : 0.0626) * n2 || n2 < 1e-18) continue;
      const nl = Math.sqrt(n2);
      nx /= nl; ny /= nl; nz /= nl;
      const dist = px * nx + py * ny + pz * nz;
      if (dist >= r || dist < -0.25) continue;
      // Barycentric coordinates of the foot of the perpendicular, with a little slack at edges.
      const d00 = ux * ux + uy * uy + uz * uz, d01 = ux * wx + uy * wy + uz * wz, d11 = wx * wx + wy * wy + wz * wz;
      const d20 = px * ux + py * uy + pz * uz, d21 = px * wx + py * wy + pz * wz, den = d00 * d11 - d01 * d01;
      if (den < 1e-12) continue;
      let bb = (d11 * d20 - d01 * d21) / den, bc = (d00 * d21 - d01 * d20) / den, ba = 1 - bb - bc;
      const slack = -0.12;
      if (ba < slack || bb < slack || bc < slack) continue;
      ba = Math.max(0, ba); bb = Math.max(0, bb); bc = Math.max(0, bc);
      const sum = ba + bb + bc; ba /= sum; bb /= sum; bc /= sum;
      // A point already behind the skin leaves by the nearest face only. Pushing it out through
      // several at once would squeeze it between them and tear the car apart.
      const T = this.touches, last = T.length ? T[T.length - 1] : null;
      if (last && last.i === i) {
        if (dist < 0 && last.pen <= r - dist) continue;
        if (last.pen > r) T.pop();
      }
      this.touch(a, i, b, ia, ib, ic, ba, bb, bc, nx, ny, nz, r - dist, mu, e, '', -1e9, a.round ? (b.flimsy[t / 3] ? FLIMSY : FLOOR) * H * H : Infinity);
    }
    this.solveTouches();
  }

  /** The frame of a car against the flat faces of a ramp under it. */
  private solveRamp(car: SoftBody, o: SoftBody): void {
    const { x, radius } = car, mu = Math.sqrt(car.friction * o.hull!.grip);
    for (let i = 0; i < car.n; i++) {
      const k = i * 3, pen = radius[i] - o.clearance(x[k], x[k + 1], x[k + 2], Q);
      if (pen > 0) this.touch(car, i, o, 0, 0, 0, 0, 0, 0, Q[3], Q[4], Q[5], pen, mu, 0, '', -1e9, Infinity, Q.slice(0, 3));
    }
    this.solveTouches();
  }

  private touch(
    a: SoftBody, i: number, b: SoftBody | null, ia: number, ib: number, ic: number, ba: number, bb: number, bc: number,
    nx: number, ny: number, nz: number, pen: number, mu: number, e: number, surface: string, floor: number, most = Infinity, arm: number[] | null = null,
  ): void {
    const t: Touch = { a, i, b, ia, ib, ic, ba, bb, bc, nx, ny, nz, pen, mu, surface, floor, arm, want: 0, W: 0, most, sum: 0, close: 0, slide: 0, fx: 0, fy: 0, fz: 0 };
    this.travel(t);
    const vn = V[0] * nx + V[1] * ny + V[2] * nz;
    t.close = Math.max(0, -vn);
    t.slide = Math.sqrt(Math.max(0, V[0] * V[0] + V[1] * V[1] + V[2] * V[2] - vn * vn));
    // Sheet metal gives its own spring back. Adding bounce on top feeds a pinned object energy until the car explodes.
    t.want = !b && t.close > H ? t.close * e : 0;
    t.W = a.mobility(i, nx, ny, nz) + (arm ? b!.mobilityAt(arm[0], arm[1], arm[2], nx, ny, nz) : b ? ba * ba * b.invMass[ia] + bb * bb * b.invMass[ib] + bc * bc * b.invMass[ic] : 0);
    this.touches.push(t);
  }

  /** How far the touching points moved relative to each other this substep, into V. */
  private travel(t: Touch): void {
    const { a, b, arm } = t, k = t.i * 3;
    if (arm) {
      b!.sample(arm[0], arm[1], arm[2], b!.x, b!.xp, U);
      for (let c = 0; c < 3; c++) V[c] = a.x[k + c] - a.xp[k + c] - U[c];
      return;
    }
    const { x, xp } = a;
    V[0] = x[k] - xp[k]; V[1] = x[k + 1] - xp[k + 1]; V[2] = x[k + 2] - xp[k + 2];
    if (!b) return;
    const y = b.x, yp = b.xp, { ba, bb, bc } = t, A = t.ia * 3, B = t.ib * 3, C = t.ic * 3;
    V[0] -= ba * (y[A] - yp[A]) + bb * (y[B] - yp[B]) + bc * (y[C] - yp[C]);
    V[1] -= ba * (y[A + 1] - yp[A + 1]) + bb * (y[B + 1] - yp[B + 1]) + bc * (y[C + 1] - yp[C + 1]);
    V[2] -= ba * (y[A + 2] - yp[A + 2]) + bb * (y[B + 2] - yp[B + 2]) + bc * (y[C + 2] - yp[C + 2]);
  }

  private shove(t: Touch, x: number, y: number, z: number, shift: boolean): void {
    t.a.push(t.i, x, y, z, shift);
    if (!t.b) return;
    if (t.arm) { t.b.pushAt(t.arm[0], t.arm[1], t.arm[2], -x, -y, -z, t.b.x, shift ? t.b.xp : null); return; }
    t.b.push(t.ia, -x * t.ba, -y * t.ba, -z * t.ba, shift);
    t.b.push(t.ib, -x * t.bb, -y * t.bb, -z * t.bb, shift);
    t.b.push(t.ic, -x * t.bc, -y * t.bc, -z * t.bc, shift);
  }

  /**
   * Finds the pushes that stop every touching point together. Solving them one by one would
   * overshoot, and a hard object would leave the ground faster than its restitution allows.
   */
  private solveTouches(): void {
    const T = this.touches, rounds = T.length > 1 ? 8 : 1;
    if (!T.length) return;
    for (let r = 0; r < rounds; r++) for (const t of T) {
      this.travel(t);
      const vn = V[0] * t.nx + V[1] * t.ny + V[2] * t.nz, sum = Math.min(t.most, Math.max(0, t.sum + (t.want - vn) / t.W)), d = sum - t.sum;
      t.sum = sum;
      if (d) this.shove(t, t.nx * d, t.ny * d, t.nz * d, false);
      this.travel(t);
      const v2 = V[0] * t.nx + V[1] * t.ny + V[2] * t.nz;
      // A corner gives way sideways far more easily than along the normal. Dividing by the wrong one overshoots and adds energy.
      const sx = V[0] - v2 * t.nx, sy = V[1] - v2 * t.ny, sz = V[2] - v2 * t.nz, sl = Math.sqrt(sx * sx + sy * sy + sz * sz);
      if (sl < 1e-12) continue;
      const Wt = Math.max(t.W, t.a.mobility(t.i, sx / sl, sy / sl, sz / sl) + (t.arm ? t.b!.mobilityAt(t.arm[0], t.arm[1], t.arm[2], sx / sl, sy / sl, sz / sl) : 0));
      let fx = t.fx - sx / Wt, fy = t.fy - sy / Wt, fz = t.fz - sz / Wt;
      const l = Math.sqrt(fx * fx + fy * fy + fz * fz), cap = t.mu * t.sum;
      if (l > cap) { const q = l > 0 ? cap / l : 0; fx *= q; fy *= q; fz *= q; }
      this.shove(t, fx - t.fx, fy - t.fy, fz - t.fz, false);
      t.fx = fx; t.fy = fy; t.fz = fz;
    }
    if (T[0].a.rigid && T[0].b && !T[0].arm && !T[0].a.round) this.cling(T);
    for (const t of T) {
      const ease = Math.min(t.pen - t.close - (t.b ? SLOP : 0), (t.b ? 0.4 : RECOVERY) * H) / T.length;
      if (ease > 0 && t.most === Infinity) this.shove(t, (t.nx * ease) / t.W, (t.ny * ease) / t.W, (t.nz * ease) / t.W, true);
      const k = t.i * 3, x = t.a.x, r = t.a.radius[t.i];
      // The thing hits the car, not the other way round: that is how everyone else hears of it.
      if (t.arm) { this.record(t.b!, t.a, '', x[k] - t.nx * r, x[k + 1] - t.ny * r, x[k + 2] - t.nz * r, -t.nx, -t.ny, -t.nz, t.sum / H, t.close / H, t.slide / H); continue; }
      this.record(t.a, t.b, t.surface, x[k] - t.nx * r, t.floor > -1e8 ? t.floor : x[k + 1] - t.ny * r, x[k + 2] - t.nz * r, t.nx, t.ny, t.nz, t.sum / H, t.close / H, t.slide / H);
    }
    T.length = 0;
  }

  /**
   * The bent frame gives back what it still holds as a spring, and that threw a piano two metres up. Real sheet metal folds
   * round what lands in it and keeps it: a thing leaves a car no faster than a small part of the speed it came with.
   * What it loses goes to the whole car, so nothing is lost between the two.
   */
  private cling(T: Touch[]): void {
    const a = T[0].a, b = T[0].b!;
    let nx = 0, ny = 0, nz = 0;
    for (const t of T) { nx += t.nx * t.sum; ny += t.ny * t.sum; nz += t.nz * t.sum; }
    const l = Math.sqrt(nx * nx + ny * ny + nz * nz);
    if (l < 1e-9) return;
    nx /= l; ny /= l; nz /= l;
    const apart = (drift(a, nx, ny, nz) - drift(b, nx, ny, nz)) / H;
    const t = this.past + this.now * H;
    if (t - a.metAt > 0.4) a.metWith = 0;
    a.metAt = t;
    if (-apart > a.metWith) a.metWith = -apart;
    const over = apart - Math.max(0.6, (REBOUND + a.restitution) * a.metWith);
    if (over <= 0) return;
    const j = (over * H) / (1 / a.mass + 1 / b.mass);
    nudge(a, -j / a.mass, nx, ny, nz); nudge(b, j / b.mass, nx, ny, nz);
  }

  private solveStatic(b: SoftBody): void {
    const { x, xp, radius } = b, gs = this.gs;
    const boxes = this.boxHits.get(b), { flat } = this;
    for (let i = 0; i < b.n; i++) {
      const k = i * 3, r = radius[i], low = x[k + 1] - r;
      if (low < 9 && (low < 0 || x[k] > flat || x[k] < -flat)) { // terrain never rises above 9 m
        this.ground(x[k], x[k + 2], gs);
        const pen = gs.height + r - x[k + 1];
        if (pen > 0) this.pushStatic(b, i, 0, 1, 0, pen, gs.friction, gs.material, gs.height);
      }
      if (boxes) for (const s of boxes) {
        const cx = Math.min(Math.max(x[k], s.min[0]), s.max[0]);
        const cy = Math.min(Math.max(x[k + 1], s.min[1]), s.max[1]);
        const cz = Math.min(Math.max(x[k + 2], s.min[2]), s.max[2]);
        let nx = x[k] - cx, ny = x[k + 1] - cy, nz = x[k + 2] - cz;
        const d = Math.hypot(nx, ny, nz);
        if (d >= r) continue;
        let pen = r - d;
        if (d > 1e-6) { nx /= d; ny /= d; nz /= d; } else {
          // Centre is inside the box: leave by the face it came in through.
          let best = Infinity;
          nx = ny = nz = 0;
          for (let a = 0; a < 3; a++) for (const sgn of [-1, 1]) {
            const gap = sgn < 0 ? xp[k + a] - s.min[a] : s.max[a] - xp[k + a];
            if (gap < best) { best = gap; nx = a === 0 ? sgn : 0; ny = a === 1 ? sgn : 0; nz = a === 2 ? sgn : 0; }
          }
          pen = Math.max(best, 0) + r;
        }
        this.pushStatic(b, i, nx, ny, nz, pen, s.friction, s.material, -1e9);
      }
    }
    this.solveTouches();
  }

  private pushStatic(
    b: SoftBody, i: number, nx: number, ny: number, nz: number, pen: number,
    friction: number, material: string, floor: number,
  ): void {
    if (b.rigid) { this.touch(b, i, null, 0, 0, 0, 0, 0, 0, nx, ny, nz, pen, Math.sqrt(b.friction * friction), b.restitution, material, floor); return; }
    const { x, xp } = b, k = i * 3;
    const rx = x[k] - xp[k], ry = x[k + 1] - xp[k + 1], rz = x[k + 2] - xp[k + 2];
    const vn = rx * nx + ry * ny + rz * nz, close = vn < 0 ? -vn : 0;
    const stop = Math.min(pen, close), ease = Math.min(pen - stop, RECOVERY * H), push = stop + (close / H > 1 ? close * b.restitution : 0);
    const W = b.mobility(i, nx, ny, nz), lam = push / W;
    let tx = rx - vn * nx, ty = ry - vn * ny, tz = rz - vn * nz;
    const tl = Math.sqrt(tx * tx + ty * ty + tz * tz);
    let f = 0;
    if (tl > 1e-9) { tx /= tl; ty /= tl; tz /= tl; f = Math.min(Math.sqrt(b.friction * friction) * lam, tl / b.mobility(i, tx, ty, tz)); }
    b.push(i, nx * lam - tx * f, ny * lam - ty * f, nz * lam - tz * f, false);
    if (ease > 0) b.push(i, (nx * ease) / W, (ny * ease) / W, (nz * ease) / W, true);
    const r = b.radius[i];
    this.record(b, null, material, x[k] - nx * r, floor > -1e8 ? floor : x[k + 1] - ny * r, x[k + 2] - nz * r,
      nx, ny, nz, lam / H, close / H, tl / H);
  }
}
