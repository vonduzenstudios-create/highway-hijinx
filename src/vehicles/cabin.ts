import { rbox, tube, type Builder } from './bodyMesh';
import { sat, smin, smax, step01 } from './curves';
import { cuts } from './cuts';
import { solid, type Pt, type Tris } from './mesher';
import { mirrorPlan } from './mirrorPlan';
import { Mat, partId, shapeFor, type PartName, type Shape } from './shape';
import { SHEET, type Rect } from './sheet';
import type { VehicleSpec } from './spec';

/**
 * The inside of a car as its driver sees it. Most of it is lofted: outlines swept along the car or across it,
 * which stay smooth close to the eye for few triangles. The driver's figure and the steering wheel belong to src/drivers.
 *
 * On the soft materials `aInfo` holds, instead of panel gaps, metres along the nearest seam and metres to it.
 */

/** x, y, z and a running number that says which stretch of the outline a point is on. */
type Knot = [number, number, number, number];
type Pick = (at: number, i: number, j: number) => number;

const point = (p: number[]): Pt => ({ x: p[0], y: p[1], z: p[2], nx: 0, ny: 0, nz: 0, side: 1, top: 0, nose: 0, tail: 0, low: 0, gs: 0, roof: 0, ws: 0, bk: 0, cab: 0, u: 1, gen: 0, val: 0 });
const ALONG = (q: Pt) => q.side, ACROSS = (q: Pt) => q.u;

/** Rounds the corners of an outline. */
function rounded(k: Knot[], times = 2): Knot[] {
  for (let n = 0; n < times; n++) {
    const out: Knot[] = [k[0]];
    for (let i = 0; i + 1 < k.length; i++) {
      const a = k[i], b = k[i + 1], at = (t: number) => a.map((v, c) => v + (b[c] - v) * t) as Knot;
      if (i) out.push(at(0.25));
      if (i + 2 < k.length) out.push(at(0.75));
    }
    out.push(k[k.length - 1]);
    k = out;
  }
  return k;
}

/** Skins a net of points, all rows the same length. The side facing `eye` is the outside. `seams` says where threads run. */
function skin(shell: Builder, rows: Knot[][], part: number, mat: Pick, eye: number[], seams?: (p: Pt, at: number) => [number, number]): void {
  const P = rows.map((r) => r.map((k) => { const q = point(k); if (seams) [q.side, q.u] = seams(q, k[3]); return q; }));
  const faces: [Pt, Pt, Pt, number][] = [];
  let facing = 0;
  for (let i = 0; i + 1 < P.length; i++) for (let j = 0; j + 1 < P[i].length; j++) {
    const a = P[i][j], b = P[i][j + 1], c = P[i + 1][j], d = P[i + 1][j + 1], m = mat((rows[i][j][3] + rows[i][j + 1][3]) / 2, i, j);
    if (m >= 0) faces.push([a, b, d, m], [a, d, c, m]);
    for (const [p, q, r] of [[a, b, d], [a, d, c]]) {
      const ux = q.x - p.x, uy = q.y - p.y, uz = q.z - p.z, vx = r.x - p.x, vy = r.y - p.y, vz = r.z - p.z;
      const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
      for (const e of [p, q, r]) { e.nx += n[0]; e.ny += n[1]; e.nz += n[2]; }
      facing += n[0] * (eye[0] - p.x) + n[1] * (eye[1] - p.y) + n[2] * (eye[2] - p.z);
    }
  }
  const k = facing < 0 ? -1 : 1;
  for (const r of P) for (const q of r) { const l = (Math.hypot(q.nx, q.ny, q.nz) || 1) * k; q.nx /= l; q.ny /= l; q.nz /= l; }
  const by = new Map<number, Tris>();
  for (const [a, b, c, m] of faces) { let t = by.get(m); if (!t) by.set(m, (t = [])); if (k > 0) t.push(a, b, c); else t.push(a, c, b); }
  for (const [m, t] of by) shell.add(t, part, m, ALONG, ACROSS);
}

const range = (n: number, a: number, b: number) => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
/** 1 between a and b, easing in and out over `e`. */
const band = (x: number, a: number, b: number, e: number) => step01(a - e, a + e, x) * step01(b + e, b - e, x);

/** Height of the floor, and of the lining over the front seats. */
const floorOf = (s: VehicleSpec) => s.floorY ?? s.clearance + 0.13;
const lidOf = (s: VehicleSpec) => Math.min(s.height, s.seat[1] + 1.5);

/** `alone` leaves out what lies behind the seats: another body begins there. */
export function furnish(shell: Builder, s: VehicleSpec, alone = false): void {
  const sh = shapeFor(s), [, sy, sz] = s.seat, van = s.id === 'van', eye = [0, sy + 0.6, sz + 0.05];
  /** Edge of the dashboard toward the seats: how far forward and how high. */
  const D = sz + 0.6, T = Math.min(s.beltY - 0.02, sy + 0.47);
  const box: Box = (part, mat, c, size, r = 0.006, tilt = 0) => shell.add(block(c, size, r, tilt), part, mat, one, one);
  /** A flat picture out of the sheet, or with coordinates from 0 to 1. Faces the seats, leaning back by `lean`. */
  const face = (c: number[], fw: number, fh: number, lean: number, mat: number, from: Rect = [0, 0, 1, 1], flat = false) => {
    const n = flat ? [0, 1, 0] : [0, Math.sin(lean), -Math.cos(lean)], up = flat ? [0, 0, 1] : [0, Math.cos(lean), Math.sin(lean)];
    // As seen by the driver, +x is left.
    const q = [[1, 0], [0, 0], [0, 1], [1, 1]].map(([a, b]) => Object.assign(point([c[0] + (a - 0.5) * fw, c[1] + (b - 0.5) * fh * up[1], c[2] + (b - 0.5) * fh * up[2]]),
      { nx: n[0], ny: n[1], nz: n[2], u: from[0] + (from[2] - from[0]) * (mat === Mat.print ? 1 - a : a), side: from[1] + (from[3] - from[1]) * b }));
    shell.add([q[0], q[1], q[2], q[0], q[2], q[3]], 0, mat, ALONG, ACROSS);
  };
  dashboard(shell, sh, D, T, eye);
  gauges(shell, s, D, T, eye, box, face);
  console_(shell, s, D, T, eye, box, face);
  seats(shell, s);
  doors(shell, sh, eye, face);
  overhead(shell, sh, eye, box);
  floor(shell, sh, D, T, eye, box);
  if (alone) return;
  if (van) hold(shell, sh, eye); else rear(shell, sh, eye);
}
const one = () => 1;
type Box = (part: number, mat: number, c: number[], size: number[], r?: number, tilt?: number) => void;
type Face = (c: number[], fw: number, fh: number, lean: number, mat: number, from?: Rect, flat?: boolean) => void;

/** A box with its edges broken by `r`. `tilt` leans its top toward the back of the car. */
export function block(c: number[], size: number[], r = 0.01, tilt = 0): Tris {
  const out: Tris = [], half = size.map((v) => v / 2), cs = Math.cos(tilt), sn = -Math.sin(tilt), known = new Map<number, Pt>();
  // Every corner has three points, one on each face that meets there, with the normal of that face.
  const at = (x: number, y: number, z: number, face: number): Pt => {
    const id = (x + 1) * 9 + (y + 1) * 3 + z + 1 + face * 27;
    let q = known.get(id);
    if (!q) {
      const p = [x, y, z].map((v, i) => v * (half[i] - (i === face ? 0 : r))), n = [0, 0, 0]; n[face] = [x, y, z][face];
      const turn = (v: number[]) => [v[0], v[1] * cs - v[2] * sn, v[1] * sn + v[2] * cs];
      const [a, b] = [turn(p), turn(n)];
      known.set(id, (q = Object.assign(point([c[0] + a[0], c[1] + a[1], c[2] + a[2]]), { nx: b[0], ny: b[1], nz: b[2] })));
    }
    return q;
  };
  /** Winds a flat piece to face away from the middle. */
  const put = (...q: Pt[]) => {
    const [a, b, d] = q, u = [b.x - a.x, b.y - a.y, b.z - a.z], v = [d.x - a.x, d.y - a.y, d.z - a.z];
    const w = (u[1] * v[2] - u[2] * v[1]) * (a.nx + b.nx + d.nx) + (u[2] * v[0] - u[0] * v[2]) * (a.ny + b.ny + d.ny) + (u[0] * v[1] - u[1] * v[0]) * (a.nz + b.nz + d.nz);
    for (let i = 1; i + 1 < q.length; i++) if (w > 0) out.push(q[0], q[i], q[i + 1]); else out.push(q[0], q[i + 1], q[i]);
  };
  const on = (axis: number, e: number, u: number, v: number, face: number) => { const s = [0, 0, 0]; s[axis] = e; s[(axis + 1) % 3] = u; s[(axis + 2) % 3] = v; return at(s[0], s[1], s[2], face); };
  for (let a = 0; a < 3; a++) {
    const b = (a + 1) % 3, d = (a + 2) % 3;
    for (const e of [-1, 1]) put(on(a, e, -1, -1, a), on(a, e, 1, -1, a), on(a, e, 1, 1, a), on(a, e, -1, 1, a));
    for (const u of [-1, 1]) for (const v of [-1, 1]) put(on(a, -1, u, v, b), on(a, 1, u, v, b), on(a, 1, u, v, d), on(a, -1, u, v, d));
  }
  for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) put(at(x, y, z, 0), at(x, y, z, 1), at(x, y, z, 2));
  return out;
}

/** Where the inside of the windscreen is, a little off the glass. */
function glassAt(sh: Shape, x: number, y: number, gap: number): number {
  let lo = sh.s.bPillar, hi = sh.s.cowl + 0.3;
  for (let i = 0; i < 16; i++) { const m = (lo + hi) / 2; sh.at(x, y, m); if (sh.ws + gap < 0) lo = m; else hi = m; }
  return lo;
}

/** Height of the outside of the roof. */
function roofAt(sh: Shape, x: number, z: number): number {
  let lo = sh.s.beltY, hi = sh.s.height + 0.1;
  for (let i = 0; i < 16; i++) { const m = (lo + hi) / 2; if (sh.at(x, m, z) < 0) lo = m; else hi = m; }
  return lo;
}

/** The outline of the dashboard at a place across the car, from the windscreen over the edge and down to the feet. */
function outline(sh: Shape, x: number, D: number, T: number): Knot[] {
  const s = sh.s, u = Math.abs(x) / (s.width / 2), y0 = s.cowlY + 0.025 - 0.06 * u * u, d = D + 0.025 - 0.05 * u * u, g = Math.max(glassAt(sh, x, y0, 0.004), d + 0.12);
  const side = Math.sign(x) * Math.min(Math.abs(x), sh.halfAt(y0, g) - 0.03);
  return rounded([
    [side, y0, g, 0], [x, (y0 + T) / 2 - 0.004, (g + d) / 2 + 0.03, 1], [x, T + 0.002, d + 0.05, 2], [x, T - 0.008, d + 0.004, 3], [x, T - 0.034, d - 0.004, 4], [x, T - 0.046, d + 0.012, 5],
    [x, T - 0.05, d + 0.034, 6], [x, T - 0.118, d + 0.03, 7], [x, T - 0.123, d + 0.004, 8], [x, T - 0.145, d - 0.012, 9], [x, T - 0.24, d - 0.002, 10], [x, T - 0.32, d + 0.05, 11], [x, T - 0.355, d + 0.13, 12],
    [x, T - 0.36, d + 0.3, 13],
  ]);
}

function dashboard(shell: Builder, sh: Shape, D: number, T: number, eye: number[]): void {
  const s = sh.s, [sx] = s.seat, wide = sh.halfAt(T - 0.08, D + 0.1) - 0.05, hole = 0.162;
  const rows = [...range(30, -wide, wide).filter((x) => Math.abs(Math.abs(x - sx) - hole) > 0.018), sx - hole, sx + hole].sort((a, b) => a - b).map((x) => outline(sh, x, D, T));
  // Room for the dials behind the wheel.
  const open = (i: number, j: number) => { const x = (rows[i][j][0] + rows[i + 1][j][0]) / 2; return Math.abs(x - sx) < hole && rows[i][j][3] > 2 && rows[i][j + 1][1] > dialsAt(s, T) - 0.074; };
  // The seam runs along the edge, a finger's width behind it.
  skin(shell, rows, 0, (at, i, j) => (open(i, j) ? -1 : at > 5.6 && at < 7.5 ? Mat.trim : at > 8 && at < 11.5 ? Mat.hide : Mat.soft), eye, (p, at) => [p.x, at < 4 ? (at - 2.35) * 0.045 : at > 8 && at < 11 ? (at - 8.7) * 0.03 : 1]);
  // Glove box: a lid standing just proud of the dashboard, and its catch.
  const gx = -s.seat[0], lid = range(8, gx - 0.2, gx + 0.2).map((x) => outline(sh, x, D, T).filter((k) => k[3] > 8.9 && k[3] < 11.2).map(([a, b, c, k]): Knot => [a, b, c - 0.007, k]));
  skin(shell, lid, 0, () => Mat.hide, eye, () => [0, 1]);
  const rim: number[][] = [...lid.map((r) => r[0]), ...lid[lid.length - 1], ...lid.map((r) => r[r.length - 1]).reverse(), ...lid[0].slice().reverse()].map((k) => [k[0], k[1], k[2] + 0.004]);
  shell.add(tube(rim, 0.0035, 5), 0, Mat.rubber, one, one);
}

/** Height of the middle of the dials: seen through the upper half of the wheel. */
const dialsAt = (s: VehicleSpec, T: number) => Math.min(s.seat[1] + 0.385, T + 0.02);

function gauges(shell: Builder, s: VehicleSpec, D: number, T: number, eye: number[], box: Box, face: Face): void {
  const [sx, sy] = s.seat, cy = dialsAt(s, T), top = Math.max(cy + 0.078, T + 0.026), zf = D + 0.03;
  // The cowl: an arch that starts over the wheel and melts into the top of the dashboard.
  const half = 0.183, arch = (t: number, grow: number, drop: number): Knot[] => range(26, -1, 1).map((t0): Knot => {
    const a = Math.sign(t0) * (1 - (1 - Math.abs(t0)) ** 1.8), e = Math.pow(Math.abs(a), 24), low = cy - 0.075;
    return [sx + a * (half + grow), low + (top + grow - low) * (1 - e) - drop, D - 0.012 + t + 0.022 * a * a, a];
  });
  const rows = [arch(0.115, -0.012, 0.0), arch(0.05, -0.012, 0), arch(0.006, -0.011, 0), arch(-0.004, -0.005, 0), arch(0.002, 0.001, 0), arch(0.04, 0.003, 0.001), arch(0.13, 0, 0.006), arch(0.24, -0.02, 0.035)];
  skin(shell, rows.slice(2), 0, () => Mat.soft, [sx, top + 0.6, D], (p) => [p.x, p.z - D - 0.004]);
  skin(shell, rows.slice(0, 3), 0, () => Mat.plastic, [sx, cy, D]);
  face([sx, cy - 0.004, zf], 0.342, 0.128, 0.16, Mat.dials);
  box(0, Mat.plastic, [sx, cy - 0.072, D + 0.036], [0.36, 0.01, 0.075], 0.004);
  // Dark all round the dials, up to the cowl.
  box(0, Mat.plastic, [sx, (cy - 0.07 + top) / 2, zf + 0.009], [0.33, top - cy + 0.062, 0.008], 0.002);
  void eye;
  // Column and its two stalks. The wheel stands in front of them.
  const wy = sy + 0.36, wz = s.seat[2] + 0.4;
  shell.add(solid(rbox(sx, wy - 0.085, wz + 0.155, 0.12, 0.1, 0.24, 0.035, 0.42), [sx - 0.09, wy - 0.22, wz - 0.03], [sx + 0.09, wy + 0.04, wz + 0.34], 0.024), 0, Mat.plastic, one, one);
  for (const k of [1, -1]) {
    shell.add(tube([[sx + k * 0.05, wy - 0.035, wz + 0.09], [sx + k * 0.12, wy - 0.025, wz + 0.082], [sx + k * 0.165, wy - 0.012, wz + 0.066]], 0.0075, 8), 0, Mat.plastic, one, one);
    shell.add(tube([[sx + k * 0.162, wy - 0.013, wz + 0.067], [sx + k * 0.192, wy - 0.004, wz + 0.057]], 0.0105, 8), 0, Mat.gloss, one, one);
  }
  // The screen stands on the edge of the dashboard, turned to nobody in particular.
  const my = T + 0.012, mz = D - 0.012;
  box(0, Mat.gloss, [0, my, mz + 0.011], [0.262, 0.158, 0.016], 0.007, -0.12);
  face([0, my, mz], 0.246, 0.142, 0.12, Mat.screen);
  // Air vents in the band below.
  const w = s.width / 2 - 0.16;
  for (const [x, vw] of [[sx + 0.262, 0.1], [0.068, 0.118], [-0.068, 0.118], [-Math.min(sx + 0.262, w), 0.1]]) if (Math.abs(x) < w + 0.03) {
    const u = Math.abs(x) / (s.width / 2), z = D + 0.05 - 0.05 * u * u, y = T - 0.0845, h = 0.05;
    face([x, y, z - 0.003], vw, h, 0, Mat.hidden);
    for (const e of [-0.3, 0, 0.3]) box(0, Mat.plastic, [x, y + e * h, z - 0.008], [vw - 0.006, 0.0035, 0.016], 0.0015, 0.35);
    box(0, Mat.plastic, [x + 0.01, y, z - 0.018], [0.007, 0.013, 0.012], 0.002);
    const a = vw / 2, b = h / 2, c = 0.008, ring = [[-a + c, -b], [a - c, -b], [a, -b + c], [a, b - c], [a - c, b], [-a + c, b], [-a, b - c], [-a, -b + c], [-a + c, -b], [-a + 2 * c, -b]];
    shell.add(tube(ring.map(([p, q]) => [x + p, y + q, z - 0.014]), 0.0032, 6), 0, Mat.chrome, one, one);
  }
}

function console_(shell: Builder, s: VehicleSpec, D: number, T: number, eye: number[], box: Box, face: Face): void {
  const [, sy, sz] = s.seat, h = sy + 0.075, end = sz - 0.32;
  // The stack: from under the vents down onto the tunnel, one sheet of black gloss with the controls in it.
  const run = rounded([[0, T - 0.128, D - 0.004, 0], [0, T - 0.15, D - 0.03, 1], [0, T - 0.25, D - 0.034, 2], [0, (T - 0.25 + h) / 2, D - 0.06, 3], [0, h + 0.035, D - 0.14, 4], [0, h + 0.012, D - 0.22, 5], [0, h, sz + 0.2, 6], [0, h, end, 7]]);
  const across = [[-1, -0.3], [-1, -0.012], [-0.965, -0.003], [-0.9, 0], [0.9, 0], [0.965, -0.003], [1, -0.012], [1, -0.3]], half = 0.128;
  const rows = run.map((k, i) => {
    const a = run[Math.max(0, i - 1)], b = run[Math.min(run.length - 1, i + 1)], l = Math.hypot(b[1] - a[1], b[2] - a[2]), n = [-(b[2] - a[2]) / l, (b[1] - a[1]) / l], w = half - 0.024 * sat(k[3] - 3);
    return across.map(([x, d]): Knot => [x * w, Math.max(s.clearance + 0.16, k[1] + d * n[0]), k[2] + d * n[1], k[3]]);
  });
  skin(shell, rows, 0, (at, _i, j) => (j < 2 || j > 4 ? Mat.soft : at < 5.6 ? Mat.gloss : Mat.trim), [0, eye[1], sz + 0.2]);
  face([0, T - 0.2, D - 0.0385], 0.232, 0.058, 0.03, Mat.print, SHEET.climate);
  for (const k of [1, -1]) {
    const c = [k * 0.094, T - 0.2, D - 0.035], knob = (r: number, z0: number, z1: number, mat: number) => shell.add(disc([c[0], c[1], c[2] + z0], [c[0], c[1], c[2] + z1], r, 20), 0, mat, one, one);
    knob(0.021, 0, -0.012, Mat.chrome); knob(0.0185, -0.01, -0.024, Mat.gloss);
  }
  // Gear lever in its boot.
  const gz = sz + 0.36;
  shell.add(solid((x, y, z) => { const t = sat((y - h) / 0.07); return Math.max(Math.hypot(x, z - gz - 0.01 * t) - 0.045 + 0.032 * t - 0.003 * Math.sin(y * 420), y - h - 0.07, h - 0.02 - y); }, [-0.07, h - 0.03, gz - 0.07], [0.07, h + 0.09, gz + 0.08], 0.012), 0, Mat.hide, one, one);
  shell.add(tube([[0, h + 0.05, gz + 0.01], [0, h + 0.115, gz + 0.004]], 0.0065, 8), 0, Mat.chrome, one, one);
  shell.add(solid(rbox(0, h + 0.135, gz, 0.046, 0.066, 0.052, 0.02, 0.12), [-0.04, h + 0.08, gz - 0.05], [0.04, h + 0.185, gz + 0.05], 0.01), 0, Mat.hide, (q) => q.y, (q) => q.x);
  // Two cup holders, and the padded box behind them.
  for (const z of [sz + 0.245, sz + 0.155]) {
    shell.add(ring([0, h + 0.002, z], 0.038, 0.0035), 0, Mat.chrome, one, one);
    shell.add(disc([0, h + 0.001, z], [0, h + 0.003, z], 0.037, 20), 0, Mat.hidden, one, one);
  }
  if (s.id !== 'van') shell.add(solid(rbox(0, h + 0.055, sz - 0.1, 0.196, 0.1, 0.36, 0.028), [-0.13, h - 0.02, sz - 0.31], [0.13, h + 0.13, sz + 0.11], 0.022), 0, Mat.hide, (q) => q.z, (q) => Math.abs(q.x) - 0.078);
  box(0, Mat.plastic, [-0.066, h + 0.025, sz + 0.2], [0.02, 0.03, 0.16], 0.008, -0.12);
}

/** A flat-topped cylinder from a to b, along whichever axis they differ in. */
function disc(a: number[], b: number[], r: number, seg: number): Tris {
  const ax = [0, 1, 2].reduce((m, i) => (Math.abs(b[i] - a[i]) > Math.abs(b[m] - a[m]) ? i : m), 0), up = Math.sign(b[ax] - a[ax]), [p, q] = [(ax + 1) % 3, (ax + 2) % 3], out: Tris = [];
  const at = (c: number[], k: number, cap: boolean): Pt => {
    const t = (k / seg) * Math.PI * 2, v = [...c], n = [0, 0, 0];
    v[p] += Math.cos(t) * r; v[q] += Math.sin(t) * r;
    if (cap) n[ax] = up; else { n[p] = Math.cos(t); n[q] = Math.sin(t); }
    return Object.assign(point(v), { nx: n[0], ny: n[1], nz: n[2] });
  };
  const n = [0, 0, 0]; n[ax] = up;
  const mid = Object.assign(point(b), { nx: n[0], ny: n[1], nz: n[2] });
  const push = (x: Pt, y: Pt, z: Pt) => { if (up > 0) out.push(x, y, z); else out.push(x, z, y); };
  for (let k = 0; k < seg; k++) {
    push(mid, at(b, k, true), at(b, k + 1, true));
    const e = at(a, k, false), f = at(a, k + 1, false), g = at(b, k, false), h = at(b, k + 1, false);
    push(e, f, h); push(e, h, g);
  }
  return out;
}
/** A thin ring lying flat. */
const ring = (c: number[], r: number, thick: number) => tube(range(22, 0, Math.PI * 2 * (22.5 / 22)).map((t) => [c[0] + Math.cos(t) * r, c[1], c[2] + Math.sin(t) * r]), thick, 6);

function seats(shell: Builder, s: VehicleSpec): void {
  const [sx, sy, sz] = s.seat;
  /** `middles` are the places people sit, `reach` half the width of the soft part there. */
  const seat = (cx: number, cz: number, w: number, middles: number[], reach: number, cell: number) => {
    const bench = middles.length > 1;
    const base = rbox(cx, sy - 0.035, cz + 0.03, w, 0.16, 0.56, 0.062, 0.1), back = rbox(cx, sy + 0.35, cz - 0.34, w * 0.94, 0.66, 0.13, 0.055, 0.26);
    const f = (x: number, y: number, z: number) => {
      // Shoulders are narrower than hips.
      const nx = cx + (x - cx) * (1 + (bench ? 0.03 : 0.2) * sat((y - sy - 0.42) / 0.3) ** 2);
      let d = smin(base(x, y, z), back(nx, y, z), 0.05);
      for (const k of bench ? [] : [-1, 1]) {
        d = smin(d, rbox(cx + k * w * 0.43, sy + 0.27, cz - 0.265, 0.075, 0.42, 0.17, 0.034, 0.26)(nx, y, z), 0.045);
        d = smin(d, rbox(cx + k * w * 0.445, sy + 0.025, cz + 0.05, 0.07, 0.12, 0.46, 0.032, 0.1)(x, y, z), 0.04);
      }
      // The middle gives way a little, more so between the seams.
      const m = Math.min(...middles.map((c) => Math.abs(x - cx - c)));
      return d + 0.008 * step01(reach + 0.02, reach - 0.03, m);
    };
    const across = (q: Pt) => Math.min(...middles.map((c) => Math.abs(q.x - cx - c))) - reach, along = (q: Pt) => q.y * 0.97 - q.z * 0.97;
    shell.add(solid(f, [cx - w / 2 - 0.08, sy - 0.2, cz - 0.62], [cx + w / 2 + 0.08, sy + 0.76, cz + 0.38], cell), 0, Mat.seat, along, across);
    // Pushed down on the back seat of a sedan, whose rear window comes low.
    const low = bench && s.id === 'sedan' ? 0.115 : 0;
    for (const h of middles) {
      shell.add(solid((x, y, z) => rbox(cx + h, sy + 0.785 - low, cz - 0.45 + low * 0.3, 0.25, 0.165, 0.1, 0.045, 0.2)(x, y, z + (x - cx - h) ** 2 * 0.9), [cx + h - 0.17, sy + 0.67 - low, cz - 0.57 + low * 0.3], [cx + h + 0.17, sy + 0.9 - low, cz - 0.35 + low * 0.3], 0.03), 0, Mat.seat, one, (q) => Math.abs(q.x - cx - h) + 0.02);
      if (!low) for (const k of [-0.055, 0.055]) shell.add(tube([[cx + h + k, sy + 0.6, cz - 0.41], [cx + h + k, sy + 0.74, cz - 0.445]], 0.006, 6), 0, Mat.chrome, one, one);
    }
    if (bench) return;
    for (const k of [-1, 1]) shell.add(solid(rbox(cx + k * (w / 2 + 0.004), sy - 0.105, cz - 0.02, 0.03, 0.085, 0.46, 0.013), [cx + k * (w / 2 + 0.004) - 0.03, sy - 0.17, cz - 0.27], [cx + k * (w / 2 + 0.004) + 0.03, sy - 0.04, cz + 0.23], 0.022), 0, Mat.plastic, one, one);
    // Rails to the floor.
    for (const k of [-0.17, 0.17]) shell.add(solid(rbox(cx + k, (sy - 0.12 + floorOf(s)) / 2, cz, 0.035, Math.max(0.04, sy - 0.1 - floorOf(s)), 0.5, 0.008), [cx + k - 0.04, floorOf(s) - 0.05, cz - 0.3], [cx + k + 0.04, sy - 0.05, cz + 0.3], 0.03), 0, Mat.steel, one, one);
  };
  for (const k of [1, -1]) seat(k * sx, sz, 0.5, [0], 0.145, 0.032);
  if (s.id === 'sedan' || s.id === 'suv') seat(0, sz - 0.86, 1.28, [-0.4, 0, 0.4].filter((m) => m), 0.2, 0.05);
}

/** The panels inside the doors: a soft roll under the window, an insert, an armrest with switches, a pocket and a loudspeaker. */
function doors(shell: Builder, sh: Shape, eye: number[], face: Face): void {
  const s = sh.s, C = cuts(sh), [, sy, sz] = s.seat, van = s.id === 'van';
  const card = (part: PartName, k: number, z0: number, z1: number, seat: number) => {
    const rest = sy + 0.2, low = floorOf(s) + 0.07, a0 = seat - 0.06, a1 = Math.min(z1 - 0.12, seat + 0.42);
    const ys = [...range(7, low, rest - 0.07), rest - 0.05, rest - 0.032, rest - 0.015, rest, rest + 0.012, rest + 0.02, rest + 0.035, rest + 0.06], y1 = (z: number) => sh.belt(z) + 0.012;
    const inside = (y: number, z: number) => {
      const top = y1(z), h = top - y;
      let d = 0.062 + 0.026 * step01(z1, z1 - 0.14, z) * step01(0.1, 0.055, h) * (0.35 + 0.65 * step01(-0.004, 0.035, h)); // the roll
      d += 0.052 * band(z, a0, a1, 0.05) * step01(rest - 0.075, rest - 0.03, y) * step01(rest + 0.014, rest - 0.002, y); // armrest
      d += 0.028 * band(z, z0 + 0.06, z1 - 0.1, 0.04) * step01(low + 0.17, low + 0.13, y) * step01(low - 0.04, low + 0.02, y); // pocket
      return Math.max(0.1, sh.halfAt(Math.min(y, top - 0.02), z)) - d;
    };
    const zs = range(Math.max(8, Math.round((z1 - z0) / 0.032)), z0, z1);
    const rows = zs.map((z): Knot[] => {
      const top = y1(z), up = ys[ys.length - 1];
      return [...ys, ...[0.2, 0.4, 0.58, 0.7, 0.8, 0.88, 0.94, 0.98, 1].map((t) => up + (top - up) * t)].map((y): Knot => [k * inside(y, z), y, z, y < up - 0.001 ? y - rest : 1 + (top - y)]);
    });
    skin(shell, rows, partId(part), (at) => (at >= 1 ? (at < 1.085 ? Mat.soft : at < 1.105 ? Mat.trim : Mat.hide) : at > -0.06 ? Mat.hide : Mat.soft), [0, eye[1], (z0 + z1) / 2],
      (p, at) => [p.z, at >= 1 ? 0.07 - (at - 1) : at > -0.1 ? at + 0.045 : 1]);
    // Handle, in a dish at the front of the insert.
    const hz = Math.min(z1 - 0.16, seat + 0.4), hy = (rest + 0.06 + y1(hz) - 0.1) / 2, hx = inside(hy, hz);
    shell.add(solid(rbox(k * (hx - 0.008), hy, hz, 0.014, 0.026, 0.1, 0.006), [k * (hx - 0.008) - 0.02, hy - 0.028, hz - 0.07], [k * (hx - 0.008) + 0.02, hy + 0.028, hz + 0.07], 0.012), partId(part), Mat.chrome, one, one);
    // Loudspeaker, low down in front of the pocket.
    const lz = z1 - 0.13, ly = low + 0.12, lx = inside(ly, lz);
    shell.add(range(20, 0, 1).slice(0, -1).flatMap((t): Tris => {
      const q = (a: number, r: number) => Object.assign(point([k * (inside(ly + Math.sin(a) * r, lz + Math.cos(a) * r) - 0.006), ly + Math.sin(a) * r, lz + Math.cos(a) * r]), { nx: -k });
      const a = q(t * 6.2832, 0.068), b = q((t + 0.05) * 6.2832, 0.068), m = Object.assign(point([k * (lx - 0.008), ly, lz]), { nx: -k });
      return k > 0 ? [m, a, b] : [m, b, a];
    }), partId(part), Mat.slats, one, one);
    return { rest, x: k * (inside(rest - 0.002, seat + 0.3) + 0.026), z: seat + 0.3 };
  };
  const front = C.doorZ - 0.05;
  for (const k of [1, -1]) {
    const f = card(k > 0 ? 'doorFL' : 'doorFR', k, s.bPillar + 0.045, front, sz);
    // Window switches on the driver's armrest.
    if (k > 0) face([f.x, f.rest + 0.0065, f.z], 0.05, 0.13, 0, Mat.print, SHEET.windows, true);
    if (sh.d.doorRear !== null && s.id !== 'pickup') card(k > 0 ? 'doorRL' : 'doorRR', k, sh.d.doorRear + 0.12, s.bPillar - 0.045, sz - 0.86);
  }
  void van;
}

/** The place at a height that is so far inside the side of the glasshouse and so far behind the windscreen. */
function corner(sh: Shape, y: number, side: number, front: number): [number, number, number] {
  let x = sh.s.width / 2 - 0.2, z = sh.s.cowl - 0.2;
  const e = 0.01, near = (v: number) => Math.max(-0.12, Math.min(0.12, v));
  for (let i = 0; i < 16; i++) {
    sh.at(x, y, z); const a = sh.gSide + side, b = sh.ws + front;
    sh.at(x + e, y, z); const ax = (sh.gSide + side - a) / e; sh.at(x, y, z + e); const bz = (sh.ws + front - b) / e;
    x -= near(a / (ax || 1)); z -= near(b / (bz || 1));
  }
  return [x, y, z];
}

/** Pillars, visors, handles, mirror and belts. */
function overhead(shell: Builder, sh: Shape, eye: number[], box: Box): void {
  const s = sh.s, [sx, sy, sz] = s.seat, van = s.id === 'van', high = van ? s.height - 0.4 : lidOf(s) - 0.13;
  const strip = (path: number[][], r: number, mat: number = Mat.lining) => shell.add(tube(path, r, 10), 0, mat, one, one);
  for (const k of [1, -1]) {
    // A pad over the corner post, from the rim of the side window to that of the windscreen.
    skin(shell, range(9, s.beltY - 0.1, high).map((y) => rounded([[0.02, 0.092], [0.042, 0.086], [0.064, 0.064], [0.086, 0.042], [0.092, 0.02]].map(([a, b], i): Knot => { const c = corner(sh, y, a, b); return [k * c[0], c[1], c[2], i]; }), 1)), 0, () => Mat.lining, eye);
    const pillar = range(6, sh.sill(s.bPillar) + 0.14, lidOf(s) - 0.1).map((y) => [k * (sh.halfAt(y, s.bPillar) - 0.065), y, s.bPillar - Math.max(0, y - s.beltY) * 0.06]);
    strip(pillar, 0.044);
    // Belt: from its loop high on the pillar down to the floor, and the buckle beside the seat.
    const bx = k * (sh.halfAt(lidOf(s) - 0.3, s.bPillar) - 0.12), top = Math.min(lidOf(s) - 0.28, sy + 0.68), foot = k * (sh.halfAt(sy, s.bPillar) - 0.13);
    const web = range(8, 0, 1).map((t): Knot[] => [-0.023, 0.023].map((w) => [bx + (foot - bx) * t, top + (sy - 0.12 - top) * t, s.bPillar + 0.035 + w + 0.05 * Math.sin(t * 3.1), 0]));
    skin(shell, web, 0, () => Mat.slats, [0, eye[1], s.bPillar], () => [1, 2]);
    box(0, Mat.plastic, [bx, top + 0.012, s.bPillar + 0.03], [0.03, 0.045, 0.085], 0.012);
    box(0, Mat.plastic, [k * (Math.abs(sx) - 0.285), sy + 0.06, sz - 0.18], [0.022, 0.1, 0.04], 0.008);
    // Visor, folded up against the roof.
    const vz = s.roofFront - 0.12, a = roofAt(sh, Math.abs(sx) + 0.17, vz + 0.075), b = roofAt(sh, Math.abs(sx) + 0.17, vz - 0.075);
    box(0, Mat.lining, [k * Math.abs(sx), (a + b) / 2 - 0.042, vz], [0.36, 0.018, 0.15], 0.008, Math.atan((a - b) / 0.15));
    // Handle above the door.
    const hz = [sz + 0.08, sz - 0.02, sz - 0.12], hy = lidOf(s) - 0.125, rail = (y: number, z: number) => sh.halfAt(y, z);
    if (!van && k < 0) strip([[k * (rail(hy, hz[0]) - 0.03), hy, hz[0] + 0.02], [k * (rail(hy, hz[0]) - 0.065), hy - 0.018, hz[0]], [k * (rail(hy, hz[1]) - 0.07), hy - 0.024, hz[1]], [k * (rail(hy, hz[2]) - 0.065), hy - 0.018, hz[2]], [k * (rail(hy, hz[2]) - 0.03), hy, hz[2] - 0.02]], 0.009);
  }
  // Reading lamps between the visors.
  const lz = s.roofFront - 0.12, ly = roofAt(sh, 0.07, lz + 0.08) - 0.042;
  box(0, Mat.lining, [0, ly, lz], [0.15, 0.03, 0.17], 0.012);
  for (const k of [1, -1]) box(0, Mat.cover, [k * 0.035, ly - 0.014, lz - 0.02], [0.045, 0.008, 0.05], 0.003);
  // The mirror's case, around the glass that `Mirrors` fills in, on a stalk from the windscreen.
  const m = mirrorPlan(s)[0], at = (x: number, y: number, z: number) => [0, 1, 2].map((i) => m.at[i] + m.right[i] * x + m.up[i] * y + m.n[i] * z);
  const local = (x: number, y: number, z: number) => [m.right, m.up, m.n].map((a) => (x - m.at[0]) * a[0] + (y - m.at[1]) * a[1] + (z - m.at[2]) * a[2]);
  const shape = rbox(0, 0, -0.012, m.w + 0.012, m.h + 0.012, 0.046, 0.021);
  const cut = (x: number, y: number, z: number) => { const [a, b, c] = local(x, y, z); return smax(shape(a, b, c), c + 0.0015, 0.003); }, t = solid(cut, m.at.map((v, i) => v - [0.15, 0.07, 0.11][i]), m.at.map((v, i) => v + [0.15, 0.07, 0.11][i]), 0.011);
  shell.add(t, 0, Mat.gloss, one, one);
  // Until somebody looks into it the glass only shines.
  const g = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => Object.assign(point(at((a * (m.w - 0.02)) / 2, (b * (m.h - 0.012)) / 2, 0.0008)), { nx: m.n[0], ny: m.n[1], nz: m.n[2] }));
  shell.add([g[0], g[1], g[2], g[0], g[2], g[3]], 0, Mat.mirror, one, one);
  const root = at(0, 0.012, -0.028), py = root[1] + 0.05;
  shell.add(tube([root, [root[0] * 0.6, root[1] + 0.02, root[2] + 0.02], [0, py, glassAt(sh, 0, py, 0.012)]], 0.0085, 7), 0, Mat.plastic, one, one);
}

function floor(shell: Builder, sh: Shape, D: number, T: number, eye: number[], box: Box): void {
  const s = sh.s, [sx, sy, sz] = s.seat, y = floorOf(s), van = s.id === 'van', z0 = van ? sz - 0.55 : Math.max(s.deck - 0.1, -s.length / 2 + 0.4), X = s.width / 2 - 0.1;
  // Carpet over the tunnel, up the wall in front of the feet and under the dashboard.
  const along = [...range(Math.max(3, Math.round((s.cowl - 0.35 - z0) / 0.2)), z0, s.cowl - 0.35).map((z) => [y, z]), [y + 0.03, s.cowl - 0.22], [y + 0.14, s.cowl - 0.13], [y + 0.3, s.cowl - 0.09], [T - 0.2, s.cowl - 0.08]];
  const xs = [-X, -X * 0.75, -X * 0.45, -0.17, -0.12, 0, 0.12, 0.17, X * 0.45, X * 0.75, X];
  skin(shell, along.map(([h, z]) => xs.map((x): Knot => [z < s.rearAxle + 0.5 ? Math.max(-X + 0.26, Math.min(X - 0.26, x)) : x, h + (z < s.cowl - 0.3 ? 0.1 * step01(0.18, 0.11, Math.abs(x)) : 0), z, 0])), 0, () => Mat.carpet, [0, s.height, sz]);
  // Mats, pedals.
  for (const k of [1, -1]) box(0, Mat.rubber, [k * sx, y + 0.008, sz + 0.52], [0.42, 0.014, 0.5], 0.006);
  const pedal = (x: number, at: number, pz: number, w: number, h: number) => {
    const py = Math.max(at, y + h / 2 + 0.015);
    box(0, Mat.rubber, [x, py, pz], [w, h, 0.018], 0.006, 0.45);
    shell.add(tube([[x, py + h * 0.2, pz + 0.012], [x, py + 0.16, pz + 0.1], [x, py + 0.3, pz + 0.12]], 0.008, 6), 0, Mat.steel, one, one);
  };
  const pz = Math.min(sz + 0.8, s.cowl - 0.16);
  pedal(sx - 0.05, sy - 0.15, pz - 0.02, 0.1, 0.06); pedal(sx - 0.18, sy - 0.17, pz, 0.05, 0.12);
  void D; void eye;
}

/** Behind the seats: the shelf under a sedan's rear window, or the back wall of a pickup's cab. */
function rear(shell: Builder, sh: Shape, eye: number[]): void {
  const s = sh.s, [, sy, sz] = s.seat;
  if (s.id === 'sedan') {
    const z0 = sz - 0.86 - 0.42, z1 = s.deck + 0.02, y = s.deckY - 0.045;
    skin(shell, range(5, 0, 1).map((t) => range(8, -1, 1).map((u): Knot => { const z = z0 + (z1 - z0) * t; return [u * (sh.halfAt(y, z) - 0.07), y - 0.03 * (1 - t), z, 0]; })), 0, () => Mat.carpet, [0, s.height, z0]);
    for (const k of [1, -1]) shell.add(disc([k * 0.42, y - 0.03, (z0 + z1) / 2], [k * 0.42, y + 0.002, (z0 + z1) / 2], 0.075, 22), 0, Mat.slats, one, one);
  }
  if (s.id === 'pickup') {
    const z = s.roofRear - 0.07, y0 = s.clearance + 0.13;
    skin(shell, range(6, y0, s.deckY - 0.01).map((y) => range(8, -1, 1).map((u): Knot => [u * (sh.halfAt(y, z) - 0.05), y, z - 0.09 * step01(y0 + 0.5, s.deckY, y) * 0.4, 0])), 0, () => Mat.carpet, [0, eye[1], sz]);
    for (const k of [1, -1]) shell.add(solid(rbox(k * 0.4, sy + 0.12, z + 0.06, 0.6, 0.5, 0.09, 0.035), [k * 0.4 - 0.33, sy - 0.17, z - 0.02], [k * 0.4 + 0.33, sy + 0.4, z + 0.14], 0.045), 0, Mat.seat, (q) => q.y, (q) => Math.abs(q.x - k * 0.4) - 0.22);
  }
}

/** The load space of a van: boarded floor and sides, and what somebody was delivering. */
function hold(shell: Builder, sh: Shape, eye: number[]): void {
  const s = sh.s, sz = s.seat[2], y0 = s.clearance + 0.15, z0 = -2.6, z1 = sz - 0.55, X = s.width / 2 - 0.1;
  const flat = (rows: Knot[][]) => skin(shell, rows, 0, () => Mat.board, [0, 1.2, -0.8], () => [1, 3]);
  // Room for the rear wheels.
  const wheel = (z: number) => Math.abs(z - s.rearAxle) < sh.archR + 0.12, over = s.wheelRadius + sh.archR + 0.04;
  flat(range(12, z0, z1).map((z) => range(4, -X, X).map((x): Knot => [wheel(z) ? Math.max(0.38 - s.width / 2, Math.min(s.width / 2 - 0.38, x)) : x, y0, z, 0])));
  for (const k of [1, -1]) flat(range(12, z0, z1 - 0.1).map((z) => range(5, wheel(z) ? over : y0, 1.75).map((y): Knot => [k * (sh.halfAt(y, z) - 0.075), y, z, 0])));
  for (const [x, z, w, h, l] of [[0.38, -1.9, 0.44, 0.4, 0.55], [0.4, -1.25, 0.4, 0.55, 0.5], [-0.4, -1.7, 0.42, 0.34, 0.6], [-0.6, -0.95, 0.46, 0.46, 0.46], [0.4, -1.9, 0.36, 0.24, 0.4]] as const) {
    const y = y0 + h / 2 + (w === 0.36 ? 0.4 : 0);
    // Flat sides, each with its own corners.
    for (const a of [0, 1, 2]) for (const e of [-1, 1]) {
      const p = (a + 1) % 3, q = (a + 2) % 3, half = [w / 2, h / 2, l / 2], n = [0, 0, 0]; n[a] = e;
      const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([u, v]) => { const o = [x, y, z]; o[a] += e * half[a]; o[p] += u * half[p]; o[q] += v * half[q]; return Object.assign(point(o), { nx: n[0], ny: n[1], nz: n[2], side: a === 1 ? (u * half[p]) : (u + v) * 0.1 }); });
      shell.add(e > 0 ? [c[0], c[1], c[2], c[0], c[2], c[3]] : [c[0], c[2], c[1], c[0], c[3], c[2]], 0, Mat.board, ALONG, () => 4);
    }
  }
  void eye;
}
