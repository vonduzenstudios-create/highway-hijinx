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

export interface GroundSample { height: number; friction: number; material: string }

/** Solver substep. Game time always advances in whole multiples of this. */
export const H = 1 / 960;
const G = -9.81;
/** Overlap is pushed out at this speed (m/s) at most, so deep contacts never explode. */
const RECOVERY = 1.4;

export class PhysicsWorld {
  readonly bodies: SoftBody[] = [];
  readonly statics: StaticBox[] = [];
  /** Terrain lookup. `out` is reused. */
  ground: (x: number, z: number, out: GroundSample) => void = (_x, _z, o) => {
    o.height = 0; o.friction = 0.7; o.material = 'asphalt';
  };
  /** Contacts from the latest step, one per touching pair, strongest first. */
  readonly contacts: Contact[] = [];

  private map = new Map<number, Contact>();
  private gs: GroundSample = { height: 0, friction: 0.7, material: 'asphalt' };
  private pairs: { a: SoftBody; b: SoftBody; list: Int32Array; count: number; skin: boolean }[] = [];
  private pool: Int32Array[] = [];
  private now = 0;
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
    const live = this.bodies.filter((b) => b.mode === 'soft');
    for (let s = 0; s < n; s++) {
      this.now = s;
      for (const b of live) {
        b.applyForces?.(H);
        const { x, xp, v } = b;
        for (let k = 0; k < x.length; k += 3) {
          v[k + 1] += G * H;
          xp[k] = x[k]; xp[k + 1] = x[k + 1]; xp[k + 2] = x[k + 2];
          x[k] += v[k] * H; x[k + 1] += v[k + 1] * H; x[k + 2] += v[k + 2] * H;
        }
        b.solveBeams(H);
      }
      for (const p of this.pairs) if (p.skin) this.solveSkinPair(p); else this.solveNodePair(p);
      for (const b of live) {
        this.solveStatic(b);
        const { x, xp, v } = b;
        for (let k = 0; k < x.length; k++) v[k] = (x[k] - xp[k]) / H;
        if (b.rigid) b.rigidify();
      }
    }
    for (const b of live) this.settle(b, dt);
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

  private settle(b: SoftBody, dt: number): void {
    let m = 0;
    for (let k = 0; k < b.v.length; k++) { const s = Math.abs(b.v[k]); if (s > m) m = s; }
    if (m < 0.12) b.stillTime += dt; else b.stillTime = 0;
    if (b.stillTime > 1) { b.mode = 'asleep'; b.v.fill(0); }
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
        if (!PhysicsWorld.overlap(a, b)) continue;
        this.addPair(a, b, dt);
      }
    }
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
    let list = this.pool.pop() ?? new Int32Array(1024);
    let count = 0;
    const push = (i: number, j: number) => {
      if (count * 2 + 2 > list.length) { const g = new Int32Array(list.length * 2); g.set(list); list = g; }
      list[count * 2] = i; list[count * 2 + 1] = j; count++;
    };
    const x = a.x, y = b.x;
    for (let i = 0; i < a.n; i++) {
      const k = i * 3, ra = a.radius[i];
      const x0 = x[k], x1 = x[k + 1], x2 = x[k + 2];
      const reach = ra + b.maxRadius + b.skinThickness + 0.5;
      if (x0 < b.min[0] - reach || x0 > b.max[0] + reach || x1 < b.min[1] - reach ||
        x1 > b.max[1] + reach || x2 < b.min[2] - reach || x2 > b.max[2] + reach) continue;
      if (skin) {
        const t = b.skin;
        for (let q = 0; q < t.length; q += 3) {
          const p = t[q] * 3, p2 = t[q + 1] * 3, p3 = t[q + 2] * 3;
          const cx = (y[p] + y[p2] + y[p3]) / 3 - x0, cy = (y[p + 1] + y[p2 + 1] + y[p3 + 1]) / 3 - x1,
            cz = (y[p + 2] + y[p2 + 2] + y[p3 + 2]) / 3 - x2;
          const rv = Math.hypot(a.v[k] - b.v[p], a.v[k + 1] - b.v[p + 1], a.v[k + 2] - b.v[p + 2]);
          const lim = ra + b.skinThickness + 0.75 + rv * dt;
          if (cx * cx + cy * cy + cz * cz < lim * lim) push(i, q);
        }
      } else {
        for (let j = 0; j < b.n; j++) {
          const m = j * 3;
          const dx = y[m] - x0, dy = y[m + 1] - x1, dz = y[m + 2] - x2;
          const rv = Math.hypot(a.v[k] - b.v[m], a.v[k + 1] - b.v[m + 1], a.v[k + 2] - b.v[m + 2]);
          const lim = ra + b.radius[j] + 0.02 + rv * dt;
          if (dx * dx + dy * dy + dz * dz < lim * lim) push(i, j);
        }
      }
    }
    if (!count) { this.pool.push(list); return; }
    if (a.mode === 'driven') this.release(a, dt); else a.wake();
    if (b.mode === 'driven') this.release(b, dt); else b.wake();
    this.pairs.push({ a, b, list, count, skin });
  }

  private record(
    a: SoftBody, b: SoftBody | null, surface: string, x: number, y: number, z: number,
    nx: number, ny: number, nz: number, impulse: number, speed: number, slide: number,
  ): void {
    const key = a.id * 100003 + (b ? b.id : surface.length + 90000);
    const c = this.map.get(key);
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
      const push = Math.min(r - d, close + RECOVERY * H) + (close / H > 1 ? close * e : 0);
      const wa = a.invMass[i], wb = b.invMass[j], lam = push / (wa + wb);
      const tx = rx - vn * nx, ty = ry - vn * ny, tz = rz - vn * nz, tl = Math.sqrt(tx * tx + ty * ty + tz * tz);
      const f = tl > 1e-9 ? Math.min(mu * push, tl) / tl / (wa + wb) : 0;
      const cx = nx * lam - tx * f, cy = ny * lam - ty * f, cz = nz * lam - tz * f;
      xa[i3] += cx * wa; xa[i3 + 1] += cy * wa; xa[i3 + 2] += cz * wa;
      xb[j3] -= cx * wb; xb[j3 + 1] -= cy * wb; xb[j3 + 2] -= cz * wb;
      this.record(a, b, '', xb[j3] + nx * b.radius[j], xb[j3 + 1] + ny * b.radius[j], xb[j3 + 2] + nz * b.radius[j],
        nx, ny, nz, lam / H, close / H, tl / H);
    }
  }

  /** Nodes of `a` against the triangles of `b`. */
  private solveSkinPair(p: { a: SoftBody; b: SoftBody; list: Int32Array; count: number }): void {
    const { a, b, list, count } = p;
    const xa = a.x, y = b.x, pa = a.xp, yp = b.xp, skin = b.skin;
    const mu = Math.sqrt(a.friction * b.friction), e = Math.max(a.restitution, b.restitution);
    for (let q = 0; q < count; q++) {
      const i = list[q * 2], t = list[q * 2 + 1], k = i * 3;
      const ia = skin[t], ib = skin[t + 1], ic = skin[t + 2], A = ia * 3, B = ib * 3, C = ic * 3;
      const ux = y[B] - y[A], uy = y[B + 1] - y[A + 1], uz = y[B + 2] - y[A + 2];
      const wx = y[C] - y[A], wy = y[C + 1] - y[A + 1], wz = y[C + 2] - y[A + 2];
      let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
      const nl = Math.sqrt(nx * nx + ny * ny + nz * nz);
      if (nl < 1e-9) continue;
      nx /= nl; ny /= nl; nz /= nl;
      const px = xa[k] - y[A], py = xa[k + 1] - y[A + 1], pz = xa[k + 2] - y[A + 2];
      const dist = px * nx + py * ny + pz * nz, r = a.radius[i] + b.skinThickness;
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
      const vx = ba * (y[A] - yp[A]) + bb * (y[B] - yp[B]) + bc * (y[C] - yp[C]);
      const vy = ba * (y[A + 1] - yp[A + 1]) + bb * (y[B + 1] - yp[B + 1]) + bc * (y[C + 1] - yp[C + 1]);
      const vz = ba * (y[A + 2] - yp[A + 2]) + bb * (y[B + 2] - yp[B + 2]) + bc * (y[C + 2] - yp[C + 2]);
      const rx = xa[k] - pa[k] - vx, ry = xa[k + 1] - pa[k + 1] - vy, rz = xa[k + 2] - pa[k + 2] - vz;
      const vn = rx * nx + ry * ny + rz * nz, close = vn < 0 ? -vn : 0;
      const push = Math.min(r - dist, close + RECOVERY * H) + (close / H > 1 ? close * e : 0);
      const w0 = a.invMass[i], wA = b.invMass[ia], wB = b.invMass[ib], wC = b.invMass[ic];
      const W = w0 + ba * ba * wA + bb * bb * wB + bc * bc * wC, lam = push / W;
      const tx = rx - vn * nx, ty = ry - vn * ny, tz = rz - vn * nz, tl = Math.sqrt(tx * tx + ty * ty + tz * tz);
      const f = tl > 1e-9 ? Math.min(mu * push, tl) / tl / W : 0;
      const cx = nx * lam - tx * f, cy = ny * lam - ty * f, cz = nz * lam - tz * f;
      xa[k] += cx * w0; xa[k + 1] += cy * w0; xa[k + 2] += cz * w0;
      y[A] -= cx * wA * ba; y[A + 1] -= cy * wA * ba; y[A + 2] -= cz * wA * ba;
      y[B] -= cx * wB * bb; y[B + 1] -= cy * wB * bb; y[B + 2] -= cz * wB * bb;
      y[C] -= cx * wC * bc; y[C + 1] -= cy * wC * bc; y[C + 2] -= cz * wC * bc;
      const ra = a.radius[i];
      this.record(a, b, '', xa[k] - nx * ra, xa[k + 1] - ny * ra, xa[k + 2] - nz * ra, nx, ny, nz,
        lam / H, close / H, tl / H);
    }
  }

  private solveStatic(b: SoftBody): void {
    const { x, xp, radius } = b, gs = this.gs;
    const boxes = this.boxHits.get(b);
    for (let i = 0; i < b.n; i++) {
      const k = i * 3, r = radius[i];
      if (x[k + 1] - r < 9) { // terrain never rises above 9 m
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
  }

  private pushStatic(
    b: SoftBody, i: number, nx: number, ny: number, nz: number, pen: number,
    friction: number, material: string, floor: number,
  ): void {
    const { x, xp } = b, k = i * 3;
    const rx = x[k] - xp[k], ry = x[k + 1] - xp[k + 1], rz = x[k + 2] - xp[k + 2];
    const vn = rx * nx + ry * ny + rz * nz, close = vn < 0 ? -vn : 0;
    const push = Math.min(pen, close + RECOVERY * H) + (close / H > 1 ? close * b.restitution : 0);
    const tx = rx - vn * nx, ty = ry - vn * ny, tz = rz - vn * nz, tl = Math.sqrt(tx * tx + ty * ty + tz * tz);
    const f = tl > 1e-9 ? Math.min(Math.sqrt(b.friction * friction) * push, tl) / tl : 0;
    x[k] += nx * push - tx * f; x[k + 1] += ny * push - ty * f; x[k + 2] += nz * push - tz * f;
    const r = b.radius[i];
    this.record(b, null, material, x[k] - nx * r, floor > -1e8 ? floor : x[k + 1] - ny * r, x[k + 2] - nz * r,
      nx, ny, nz, push / b.invMass[i] / H, close / H, tl / H);
  }
}
