import { nearest, type Hull } from './hull';
import { Arena, roomFor } from './kernel';

/**
 * A body is a cloud of heavy spheres (nodes) joined by beams. A beam holds its length until
 * the force in it passes its yield force; past that it bends for good. Crumpling, folding and
 * wrap-around all come out of that one rule.
 */
export type BodyMode =
  /** Pose is driven from outside (a car that has not been hit). Costs nothing to solve. */
  | 'driven'
  /** Fully simulated. */
  | 'soft'
  /** Simulated body that came to rest. Wakes when touched. */
  | 'asleep';

export type BodyKind = 'vehicle' | 'item' | 'debris';

export interface BeamDef {
  a: number;
  b: number;
  /** Force in newtons at which the beam starts to deform permanently. */
  yield: number;
  /** Tension strain at which it snaps. Omit for never. */
  breakStrain?: number;
}

export interface SoftBodyDef {
  kind: BodyKind;
  /** Rest positions in the body's local frame, xyz triples, metres. */
  rest: ArrayLike<number>;
  /** Mass per node, kg. */
  mass: ArrayLike<number>;
  /** Collision radius per node, metres. */
  radius: ArrayLike<number>;
  beams: BeamDef[];
  /** Outer skin as node-index triples, wound outward. Small things collide with this. */
  skin?: ArrayLike<number>;
  /** One flag per skin triangle: 1 is only plastic, and lets round things through to the wheel behind it. */
  flimsy?: ArrayLike<number>;
  /** How far the visible surface sits outside the skin triangles. */
  skinThickness?: number;
  /** Never bends: internal motion is removed every substep. For thrown objects. */
  rigid?: boolean;
  /** Rolls: a car's front end gives way to it until a wheel meets it. */
  round?: boolean;
  /** Rigid bodies only: true flat faces, which cars and their wheels meet instead of the spheres when they drive onto it. */
  /** The nodes lie so far apart that others could slip through between them: cars meet its skin as well. */
  broad?: boolean;
  hull?: Hull;
  friction?: number;
  restitution?: number;
  /** Back-reference to the Vehicle or Item that owns the body. */
  owner?: unknown;
}

/** Yield force gained per unit of strain a beam has been through. */
const HARDEN = 2;

/** Metres a node may wander while its body counts as lying still. */
const STIR = 0.008;
/** Whole numbers in the list that tells the kernel where a body's arrays are. */
const LIST = 18;

let nextId = 1;
const scratch = new Float64Array(6);

/**
 * Puts beams in an order in which neighbours in the list share no node, as far as that goes. The solver then takes two at
 * a time, and the processor works ahead on the next ones.
 */
export function untangle(beams: readonly BeamDef[]): BeamDef[] {
  const left = [...beams], out: BeamDef[] = [], recent: number[] = [];
  while (left.length) {
    // Only the partner in a pair must be free. What came before that is a wish.
    let i = left.findIndex((b) => !recent.includes(b.a) && !recent.includes(b.b));
    if (i < 0 && out.length % 2) { const { a, b } = out[out.length - 1]; i = left.findIndex((q) => q.a !== a && q.a !== b && q.b !== a && q.b !== b); }
    const [b] = left.splice(Math.max(0, i), 1);
    out.push(b); recent.push(b.a, b.b);
    if (recent.length > 14) recent.splice(0, 2);
  }
  return out;
}

/** How many beams at the start of the list can be solved in pairs. */
function paired(beams: readonly BeamDef[]): number {
  let i = 0;
  for (; i + 1 < beams.length; i += 2) { const p = beams[i], q = beams[i + 1]; if (p.a === q.a || p.a === q.b || p.b === q.a || p.b === q.b) break; }
  return i;
}

function widest(skin: Int32Array, x: Float64Array): number {
  let most = 0;
  for (let t = 0; t < skin.length; t += 3) {
    const [a, b, c] = [skin[t] * 3, skin[t + 1] * 3, skin[t + 2] * 3], m = [0, 1, 2].map((i) => (x[a + i] + x[b + i] + x[c + i]) / 3);
    for (const p of [a, b, c]) most = Math.max(most, Math.hypot(x[p] - m[0], x[p + 1] - m[1], x[p + 2] - m[2]));
  }
  return most;
}

export class SoftBody {
  readonly id = nextId++;
  readonly kind: BodyKind;
  readonly n: number;
  readonly rest: Float64Array;
  /** Node positions, world space. */
  readonly x: Float64Array;
  /** Positions at the start of the current substep. */
  readonly xp: Float64Array;
  /** Node velocities, m/s. */
  readonly v: Float64Array;
  readonly invMass: Float64Array;
  readonly radius: Float64Array;
  readonly mass: number;
  readonly maxRadius: number;

  readonly beamA: Int32Array;
  readonly beamB: Int32Array;
  /** Current unloaded length. Shrinks or grows as the beam yields. Negative means snapped. */
  readonly beamLen: Float64Array;
  /** Length when new. */
  readonly beamLen0: Float64Array;
  readonly beamYield: Float64Array;
  readonly beamBreak: Float64Array;
  /** Metres each beam has been bent in total, back and forth. Worked metal hardens. */
  readonly beamWork: Float64Array;
  /** What each beam holds by now: its yield, hardened by that work. */
  readonly beamHold: Float64Array;

  readonly rigid: boolean;
  readonly round: boolean;
  readonly hull: Hull | null;
  /** Hard objects within reach during this step. Only kept for bodies with a skin. */
  readonly near: SoftBody[] = [];
  readonly skin: Int32Array;
  readonly flimsy: Uint8Array;
  readonly skinThickness: number;
  readonly broad: boolean;
  /** Farthest a corner of a skin triangle lies from its middle, metres. */
  readonly skinReach: number = 0;
  friction: number;
  restitution: number;
  owner: unknown;
  /** Passes through this one, such as the car it is being thrown out of. */
  spares: SoftBody | null = null;

  mode: BodyMode = 'soft';
  removed = false;
  /** World bounds, padded by node radius and by this step's travel. */
  readonly min = new Float64Array(3);
  readonly max = new Float64Array(3);
  /** Joules lost to bending metal since the body was made. */
  crushEnergy = 0;
  /** Bumped whenever a beam yields, so visuals know to refresh. */
  deformVersion = 0;
  /** A thing on a car: when they last touched, and the speed they met with, m/s. */
  metAt = -9; metWith = 0;
  /** Seconds spent almost still. */
  stillTime = 0;

  /** Where the nodes were when it last went anywhere. */
  private spot: Float64Array | null = null;
  /**
   * Whether it stays where it is. Parked wrecks keep trembling: single nodes reach half a metre a second and go nowhere,
   * so what counts is how far they get.
   */
  lies(): boolean {
    const { x, v, spot } = this;
    let slow = true;
    for (let k = 0; k < v.length && slow; k++) slow = v[k] < 0.12 && v[k] > -0.12;
    if (slow) return true;
    if (spot) {
      let k = 0;
      while (k < x.length && x[k] - spot[k] < STIR && spot[k] - x[k] < STIR) k++;
      if (k === x.length) return true;
      spot.set(x);
    } else this.spot = x.slice();
    return false;
  }

  /** Called once per substep before integration. Add forces by changing `v`. */
  applyForces?: (h: number) => void;

  constructor(def: SoftBodyDef) {
    this.kind = def.kind;
    this.n = def.mass.length;
    this.rest = Float64Array.from(def.rest);
    const nb = def.beams.length, n3 = this.n * 3;
    const arena = new Arena(this, roomFor([n3, n3, n3, this.n, nb, nb, nb, nb, nb, nb, LIST / 2], [nb, nb]));
    this.x = arena.floats(n3); this.x.set(def.rest);
    this.xp = arena.floats(n3); this.xp.set(def.rest);
    this.v = arena.floats(n3);
    this.invMass = arena.floats(this.n);
    this.radius = Float64Array.from(def.radius);
    let m = 0, mr = 0;
    for (let i = 0; i < this.n; i++) {
      this.invMass[i] = 1 / def.mass[i];
      m += def.mass[i];
      mr = Math.max(mr, def.radius[i]);
    }
    this.mass = m;
    this.maxRadius = mr;
    this.beamA = arena.ints(nb);
    this.beamB = arena.ints(nb);
    this.beamLen = arena.floats(nb);
    this.beamLen0 = arena.floats(nb);
    this.beamYield = arena.floats(nb);
    this.beamBreak = arena.floats(nb);
    this.beamWork = arena.floats(nb);
    this.beamHold = arena.floats(nb);
    this.list = arena.at ? arena.floats(LIST / 2) : null;
    if (this.list) this.describe(paired(def.beams));
    def.beams.forEach((b, i) => {
      this.beamA[i] = b.a;
      this.beamB[i] = b.b;
      const a3 = b.a * 3, b3 = b.b * 3;
      const l = Math.hypot(
        this.rest[a3] - this.rest[b3],
        this.rest[a3 + 1] - this.rest[b3 + 1],
        this.rest[a3 + 2] - this.rest[b3 + 2],
      );
      this.beamLen[i] = this.beamLen0[i] = l;
      this.beamYield[i] = this.beamHold[i] = b.yield;
      this.beamBreak[i] = b.breakStrain ?? Infinity;
    });
    this.skin = Int32Array.from(def.skin ?? []);
    this.flimsy = new Uint8Array(this.skin.length / 3);
    if (def.flimsy) this.flimsy.set(def.flimsy);
    this.skinThickness = def.skinThickness ?? 0;
    this.broad = def.broad ?? false;
    if (this.broad) this.skinReach = widest(this.skin, this.rest);
    this.rigid = def.rigid ?? false;
    this.arm = new Float64Array(this.rigid ? this.n * 3 : 0);
    this.round = def.round ?? false;
    this.hull = def.hull ?? null;
    if (this.hull) for (let i = 0; i < this.n * 3; i++) this.spread[i % 3] += this.rest[i] * this.rest[i];
    this.friction = def.friction ?? 0.5;
    this.restitution = def.restitution ?? 0.05;
    this.owner = def.owner;
  }

  /** Tells the kernel where this body's numbers are, or null while plain JavaScript solves it. */
  private list: Float64Array | null;
  private describe(pairs: number): void {
    const w = this.words;
    [this.x, this.xp, this.v, this.invMass, this.beamA, this.beamB, this.beamLen, this.beamLen0, this.beamYield, this.beamBreak, this.beamWork, this.beamHold].forEach((a, i) => { w[i] = a.byteOffset; });
    w[12] = this.x.length; w[13] = pairs; w[14] = this.beamA.length;
  }
  private get words(): Int32Array { const l = this.list!; return new Int32Array(l.buffer, l.byteOffset, LIST); }
  /** Address for the kernel, 0 without one. */
  get address(): number { return this.list?.byteOffset ?? 0; }
  /** Takes over what the kernel has counted since the last call. */
  collect(): void {
    const w = this.words, l = this.list!;
    this.deformVersion += w[15]; this.crushEnergy += l[8];
    w[15] = 0; l[8] = 0;
  }
  /** Solves this body in plain JavaScript from now on. For tests. */
  plain(): void { this.list = null; }

  /**
   * Places every node at rest pose moved by a rotation (column-major 3x3) and translation,
   * and gives it the matching rigid velocity.
   */
  setPose(
    r: ArrayLike<number>, px: number, py: number, pz: number,
    vx: number, vy: number, vz: number, wx = 0, wy = 0, wz = 0,
  ): void {
    const { rest, x, xp, v } = this;
    for (let i = 0; i < this.n; i++) {
      const k = i * 3;
      const a = rest[k], b = rest[k + 1], c = rest[k + 2];
      const dx = r[0] * a + r[3] * b + r[6] * c;
      const dy = r[1] * a + r[4] * b + r[7] * c;
      const dz = r[2] * a + r[5] * b + r[8] * c;
      x[k] = xp[k] = px + dx;
      x[k + 1] = xp[k + 1] = py + dy;
      x[k + 2] = xp[k + 2] = pz + dz;
      v[k] = vx + wy * dz - wz * dy;
      v[k + 1] = vy + wz * dx - wx * dz;
      v[k + 2] = vz + wx * dy - wy * dx;
    }
    if (this.hull) this.readPose();
  }

  wake(): void {
    if (this.mode === 'asleep') this.mode = 'soft';
    this.stillTime = 0;
  }

  /** Adds an impulse (N·s) at a point, spread over the nodes near it. */
  applyImpulseAt(px: number, py: number, pz: number, jx: number, jy: number, jz: number, reach = 0.6): void {
    this.wake();
    let total = 0;
    const w: number[] = [], idx: number[] = [];
    for (let i = 0; i < this.n; i++) {
      const k = i * 3;
      const d = Math.hypot(this.x[k] - px, this.x[k + 1] - py, this.x[k + 2] - pz);
      if (d < reach) { const f = 1 - d / reach; idx.push(i); w.push(f); total += f; }
    }
    for (let q = 0; q < idx.length; q++) {
      const k = idx[q] * 3, f = (w[q] / total) * this.invMass[idx[q]];
      this.v[k] += jx * f; this.v[k + 1] += jy * f; this.v[k + 2] += jz * f;
    }
  }

  /** Mass-weighted centre and velocity, written into out as [x,y,z,vx,vy,vz]. */
  centre(out: number[] | Float64Array): void {
    let m = 0;
    for (let i = 0; i < 6; i++) out[i] = 0;
    for (let i = 0; i < this.n; i++) {
      const k = i * 3, mi = 1 / this.invMass[i];
      m += mi;
      for (let a = 0; a < 3; a++) { out[a] += this.x[k + a] * mi; out[a + 3] += this.v[k + a] * mi; }
    }
    for (let i = 0; i < 6; i++) out[i] /= m;
  }

  /**
   * Replaces node velocities with the rigid motion that has the same linear and angular
   * momentum, so a hard object can lose energy in a hit but never gain any.
   */
  rigidify(): void {
    const { x, v, invMass, n } = this, c = scratch;
    this.centre(c);
    let xx = 0, yy = 0, zz = 0, xy = 0, xz = 0, yz = 0, lx = 0, ly = 0, lz = 0;
    for (let i = 0; i < n; i++) {
      const k = i * 3, m = 1 / invMass[i], X = x[k] - c[0], Y = x[k + 1] - c[1], Z = x[k + 2] - c[2];
      const a = v[k] - c[3], b = v[k + 1] - c[4], d = v[k + 2] - c[5];
      xx += m * (Y * Y + Z * Z); yy += m * (X * X + Z * Z); zz += m * (X * X + Y * Y);
      xy -= m * X * Y; xz -= m * X * Z; yz -= m * Y * Z;
      lx += m * (Y * d - Z * b); ly += m * (Z * a - X * d); lz += m * (X * b - Y * a);
    }
    const A = yy * zz - yz * yz, B = xz * yz - xy * zz, C = xy * yz - xz * yy, det = xx * A + xy * B + xz * C;
    const wx = (A * lx + B * ly + C * lz) / det;
    const wy = (B * lx + (xx * zz - xz * xz) * ly + (xy * xz - xx * yz) * lz) / det;
    const wz = (C * lx + (xy * xz - xx * yz) * ly + (xx * yy - xy * xy) * lz) / det;
    for (let i = 0; i < n; i++) {
      const k = i * 3, X = x[k] - c[0], Y = x[k + 1] - c[1], Z = x[k + 2] - c[2];
      v[k] = c[3] + wy * Z - wz * Y; v[k + 1] = c[4] + wz * X - wx * Z; v[k + 2] = c[5] + wx * Y - wy * X;
    }
  }

  /**
   * Notes a rigid body's inverse inertia and every node's arm from the centre. Call before pushing it about.
   * Pushes within a substep all use these arms. Measured anew after each push, a small piece that is
   * flung hard would grow with every push, and its pushes with it, until positions become NaN.
   */
  private arm: Float64Array;
  private ri = new Float64Array(6);
  readPose(): void {
    const { x, invMass, n, arm, ri } = this;
    let cx = 0, cy = 0, cz = 0;
    for (let i = 0; i < n; i++) { const k = i * 3, m = 1 / invMass[i]; cx += x[k] * m; cy += x[k + 1] * m; cz += x[k + 2] * m; }
    cx /= this.mass; cy /= this.mass; cz /= this.mass;
    let xx = 0, yy = 0, zz = 0, xy = 0, xz = 0, yz = 0;
    for (let i = 0; i < n; i++) {
      const k = i * 3, m = 1 / invMass[i], X = arm[k] = x[k] - cx, Y = arm[k + 1] = x[k + 1] - cy, Z = arm[k + 2] = x[k + 2] - cz;
      xx += m * (Y * Y + Z * Z); yy += m * (X * X + Z * Z); zz += m * (X * X + Y * Y);
      xy -= m * X * Y; xz -= m * X * Z; yz -= m * Y * Z;
    }
    const A = yy * zz - yz * yz, B = xz * yz - xy * zz, C = xy * yz - xz * yy, det = xx * A + xy * B + xz * C;
    ri[0] = A / det; ri[1] = (xx * zz - xz * xz) / det; ri[2] = (xx * yy - xy * xy) / det;
    ri[3] = B / det; ri[4] = C / det; ri[5] = (xy * xz - xx * yz) / det;
    if (this.hull) this.readTurn(cx, cy, cz);
  }

  /** Middle of a body with a hull and its axes, x then y then z. Its spheres must lie evenly about both. */
  readonly mid = [0, 0, 0];
  private turn = new Float64Array(9);
  private spread = [0, 0, 0];
  private readTurn(cx: number, cy: number, cz: number): void {
    const { arm, rest, turn: t, spread, mid } = this;
    mid[0] = cx; mid[1] = cy; mid[2] = cz;
    t.fill(0);
    for (let k = 0; k < arm.length; k += 3) for (let a = 0; a < 3; a++) {
      const f = rest[k + a] / spread[a];
      t[a * 3] += arm[k] * f; t[a * 3 + 1] += arm[k + 1] * f; t[a * 3 + 2] += arm[k + 2] * f;
    }
    let l = Math.hypot(t[3], t[4], t[5]); t[3] /= l; t[4] /= l; t[5] /= l;
    const d = t[6] * t[3] + t[7] * t[4] + t[8] * t[5]; t[6] -= d * t[3]; t[7] -= d * t[4]; t[8] -= d * t[5];
    l = Math.hypot(t[6], t[7], t[8]); t[6] /= l; t[7] /= l; t[8] /= l;
    t[0] = t[4] * t[8] - t[5] * t[7]; t[1] = t[5] * t[6] - t[3] * t[8]; t[2] = t[3] * t[7] - t[4] * t[6];
  }

  /**
   * How far a world point is from the faces of the hull, below zero inside. Writes the nearest point,
   * as its arm from the middle, and the way out there into `out`: [ax, ay, az, nx, ny, nz].
   */
  clearance(x: number, y: number, z: number, out: number[]): number {
    const { mid, turn: t } = this, dx = x - mid[0], dy = y - mid[1], dz = z - mid[2];
    const d = nearest(this.hull!, dx * t[0] + dy * t[1] + dz * t[2], dx * t[3] + dy * t[4] + dz * t[5], dx * t[6] + dy * t[7] + dz * t[8], out);
    for (const o of [0, 3]) {
      const a = out[o], b = out[o + 1], c = out[o + 2];
      for (let i = 0; i < 3; i++) out[o + i] = a * t[i] + b * t[3 + i] + c * t[6 + i];
    }
    return d;
  }

  /** Value at an arm from the middle of something every node of a body with a hull has: how far it moved (x, xp) or its speed (v). */
  sample(X: number, Y: number, Z: number, a: Float64Array, less: Float64Array | null, out: number[]): void {
    const { rest, turn: t, spread, n } = this;
    const p = (X * t[0] + Y * t[1] + Z * t[2]) / spread[0], q = (X * t[3] + Y * t[4] + Z * t[5]) / spread[1], s = (X * t[6] + Y * t[7] + Z * t[8]) / spread[2];
    out[0] = out[1] = out[2] = 0;
    for (let k = 0; k < rest.length; k += 3) {
      const w = 1 / n + rest[k] * p + rest[k + 1] * q + rest[k + 2] * s;
      for (let c = 0; c < 3; c++) out[c] += w * (less ? a[k + c] - less[k + c] : a[k + c]);
    }
  }

  /** How easily node i moves along a unit direction: 1/kg. A rigid body answers as a whole. */
  mobility(i: number, nx: number, ny: number, nz: number): number {
    if (!this.rigid) return this.invMass[i];
    const { arm } = this, k = i * 3;
    return this.mobilityAt(arm[k], arm[k + 1], arm[k + 2], nx, ny, nz);
  }

  /** The same for any point of a rigid body, given as its arm from the middle. */
  mobilityAt(X: number, Y: number, Z: number, nx: number, ny: number, nz: number): number {
    const { ri } = this;
    const a = Y * nz - Z * ny, b = Z * nx - X * nz, c = X * ny - Y * nx;
    return 1 / this.mass + a * a * ri[0] + b * b * ri[1] + c * c * ri[2] + 2 * (a * b * ri[3] + a * c * ri[4] + b * c * ri[5]);
  }

  /**
   * Pushes node i by j (kg·m). With `shift` the start of the substep moves along, so the push
   * changes where the body is but not how fast it goes.
   */
  push(i: number, jx: number, jy: number, jz: number, shift: boolean): void {
    const { x, xp } = this;
    if (!this.rigid) {
      const k = i * 3, w = this.invMass[i];
      x[k] += jx * w; x[k + 1] += jy * w; x[k + 2] += jz * w;
      if (shift) { xp[k] += jx * w; xp[k + 1] += jy * w; xp[k + 2] += jz * w; }
      return;
    }
    const { arm } = this, q = i * 3;
    this.pushAt(arm[q], arm[q + 1], arm[q + 2], jx, jy, jz, x, shift ? xp : null);
  }

  /** Pushes a rigid body at an arm from its middle. `x` is what moves: places, or `v` for an impulse in N·s. */
  pushAt(X: number, Y: number, Z: number, jx: number, jy: number, jz: number, x: Float64Array, xp: Float64Array | null): void {
    const { arm, ri } = this;
    const a = Y * jz - Z * jy, b = Z * jx - X * jz, c = X * jy - Y * jx;
    const wx = ri[0] * a + ri[3] * b + ri[4] * c, wy = ri[3] * a + ri[1] * b + ri[5] * c, wz = ri[4] * a + ri[5] * b + ri[2] * c, im = 1 / this.mass;
    for (let k = 0; k < x.length; k += 3) {
      const px = arm[k], py = arm[k + 1], pz = arm[k + 2];
      const dx = jx * im + wy * pz - wz * py, dy = jy * im + wz * px - wx * pz, dz = jz * im + wx * py - wy * px;
      x[k] += dx; x[k + 1] += dy; x[k + 2] += dz;
      if (xp) { xp[k] += dx; xp[k + 1] += dy; xp[k + 2] += dz; }
    }
  }

  updateBounds(dt: number): void {
    const { x, v, min, max } = this;
    min.fill(Infinity); max.fill(-Infinity);
    for (let i = 0; i < this.n; i++) {
      const k = i * 3;
      for (let a = 0; a < 3; a++) {
        const p = x[k + a], q = p + v[k + a] * dt;
        const lo = p < q ? p : q, hi = p < q ? q : p;
        if (lo < min[a]) min[a] = lo;
        if (hi > max[a]) max[a] = hi;
      }
    }
    const pad = this.maxRadius + this.skinThickness + 0.03;
    for (let a = 0; a < 3; a++) { min[a] -= pad; max[a] += pad; }
  }

  // The next three do in plain JavaScript what scripts/kernel/kernel.ts does. Change them together.

  /** Moves every node on by one substep. `fall` is what gravity adds to the speed. */
  advance(h: number, fall: number): void {
    const { x, xp, v } = this;
    for (let k = 0; k < x.length; k += 3) {
      v[k + 1] += fall;
      xp[k] = x[k]; xp[k + 1] = x[k + 1]; xp[k + 2] = x[k + 2];
      x[k] += v[k] * h; x[k + 1] += v[k + 1] * h; x[k + 2] += v[k + 2] * h;
    }
  }

  /** Reads the speeds from how far the nodes came in this substep. */
  settle(h: number): void {
    const { x, xp, v } = this;
    for (let k = 0; k < x.length; k++) v[k] = (x[k] - xp[k]) / h;
  }

  /** Lets every beam pull its two nodes back to its length, and bends those that cannot hold. */
  solveBeams(h: number): void {
    const { x, invMass, beamA, beamB, beamLen, beamLen0, beamYield, beamBreak, beamWork, beamHold } = this;
    const h2 = h * h;
    let yielded = false, spent = 0;
    for (let i = 0; i < beamA.length; i++) {
      const L = beamLen[i];
      if (L < 0) continue;
      const a = beamA[i], b = beamB[i], a3 = a * 3, b3 = b * 3;
      const dx = x[b3] - x[a3], dy = x[b3 + 1] - x[a3 + 1], dz = x[b3 + 2] - x[a3 + 2];
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      if (d < 1e-9) continue;
      const wa = invMass[a], wb = invMass[b];
      let lambda = (d - L) / (wa + wb);
      // Most beams hold and need no closer look.
      if (Math.abs(lambda) > beamHold[i] * h2) {
        const L0 = beamLen0[i], ratio = d / L0;
        let fy = beamHold[i];
        // Squashed metal bottoms out; stretched metal is stronger than buckling metal.
        if (d < L) { if (ratio < 0.55) { const q = (0.55 - ratio) * 6; fy *= 1 + q * q * 6; } }
        else fy *= 3 + (ratio > 1.15 ? (ratio - 1.15) * 60 : 0);
        const cap = fy * h2;
        if (lambda > cap || lambda < -cap) {
          const full = lambda;
          lambda = lambda > 0 ? cap : -cap;
          // The part of the stretch that the capped force could not hold becomes permanent.
          const slip = (full - lambda) * (wa + wb);
          beamLen[i] = Math.max(L + slip, L0 * 0.12);
          spent += Math.abs(slip) * fy;
          beamWork[i] += Math.abs(slip);
          beamHold[i] = beamYield[i] * (1 + (HARDEN * beamWork[i]) / L0);
          yielded = true;
          if (ratio - 1 > beamBreak[i]) { beamLen[i] = -1; continue; }
        }
      }
      const s = lambda / d;
      x[a3] += dx * s * wa; x[a3 + 1] += dy * s * wa; x[a3 + 2] += dz * s * wa;
      x[b3] -= dx * s * wb; x[b3 + 1] -= dy * s * wb; x[b3 + 2] -= dz * s * wb;
    }
    if (yielded) { this.crushEnergy += spent; this.deformVersion++; }
  }
}
