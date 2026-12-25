import { lerp, sat, step01 } from './curves';
import type { Builder } from './bodyMesh';
import type { Cut, Pt, Tris } from './mesher';
import { Mat, type Shape } from './shape';

/**
 * What shows when a car lies on its side or roof: floor, exhaust, tank, axles, springs and frame.
 * Everything follows from the numbers of the model, so it fits any body made by `Shape`.
 */

/** A cross-section along a `loft`: centre, half width and half height. */
export type Station = [x: number, y: number, z: number, w: number, h: number];

const point = (p: number[], n: number[]): Pt => ({ x: p[0], y: p[1], z: p[2], nx: n[0], ny: n[1], nz: n[2], side: 0, top: 0, nose: 0, tail: 0, low: 0, gs: 0, roof: 0, ws: 0, bk: 0, cab: 0, u: 0, gen: 0, val: 0 });

/**
 * A closed solid through cross-sections. `square` 2 is an ellipse, 8 a box with soft edges.
 * One shape for pipes, silencers, tanks, beams and springs, and cheap: twice `seg` triangles per section.
 */
export function loft(at: Station[], seg: number, square = 2): Tris {
  const rings = at.map((s, i) => {
    let a = at[Math.max(0, i - 1)], b = at[Math.min(at.length - 1, i + 1)];
    if (Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) < 1e-6) { a = at[0]; b = at[at.length - 1]; } // a flat face: look along the whole
    const t = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(t[0], t[1], t[2]);
    for (let k = 0; k < 3; k++) t[k] /= l;
    const u = Math.abs(t[1]) > 0.9 ? [0, t[2], -t[1]] : [t[2], 0, -t[0]], m = Math.hypot(u[0], u[1], u[2]);
    for (let k = 0; k < 3; k++) u[k] /= m;
    const v = [t[1] * u[2] - t[2] * u[1], t[2] * u[0] - t[0] * u[2], t[0] * u[1] - t[1] * u[0]], [, , , w, h] = s;
    // Where it gets thinner, the skin faces along it a little.
    const thin = Math.max(-3, Math.min(3, (a[3] + a[4] - b[3] - b[4]) / 2 / l));
    return Array.from({ length: seg }, (_, k) => {
      const q = ((k + 0.5) / seg) * Math.PI * 2, c = Math.cos(q), e = Math.sin(q), X = Math.sign(c) * Math.abs(c) ** (2 / square), Y = Math.sign(e) * Math.abs(e) ** (2 / square);
      let nu = (Math.sign(X) * Math.abs(X) ** (square - 1)) / w, nv = (Math.sign(Y) * Math.abs(Y) ** (square - 1)) / h;
      const f = Math.hypot(nu, nv); nu /= f; nv /= f;
      const n = [0, 1, 2].map((j) => u[j] * nu + v[j] * nv + t[j] * thin), g = Math.hypot(n[0], n[1], n[2]);
      return point([0, 1, 2].map((j) => s[j] + u[j] * X * w + v[j] * Y * h), n.map((j) => j / g));
    });
  });
  const out: Tris = [], cap = (r: Pt[], s: Station, o: Station, flip: boolean) => {
    const n = [s[0] - o[0], s[1] - o[1], s[2] - o[2]], l = Math.hypot(n[0], n[1], n[2]) || 1, m = point(s, n.map((k) => k / l));
    for (let k = 0; k < seg; k++) { const a = r[k], b = r[(k + 1) % seg]; if (flip) out.push(m, a, b); else out.push(m, b, a); }
  };
  for (let i = 0; i + 1 < rings.length; i++) for (let k = 0; k < seg; k++) {
    const a = rings[i][k], b = rings[i][(k + 1) % seg], c = rings[i + 1][k], e = rings[i + 1][(k + 1) % seg];
    out.push(a, b, e, a, e, c);
  }
  const n = at.length - 1;
  cap(rings[0], at[0], at[1], false); cap(rings[n], at[n], at[n - 1], true);
  return out;
}
/** Pipe of one thickness. */
export const pipe = (path: number[][], r: number, seg: number): Tris => loft(path.map(([x, y, z]): Station => [x, y, z, r, r]), seg);
/** Straight beam with a box section. */
export const beam = (a: number[], b: number[], w: number, h: number, seg: number): Tris => loft([[a[0], a[1], a[2], w, h], [b[0], b[1], b[2], w, h]], seg, 8);
/** Can with rounded ends, from a to b: silencers, catalysts, tanks. */
export function can(a: number[], b: number[], w: number, h: number, seg: number, square = 2.4, round = 0.03): Tris {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), at = (t: number, k: number): Station => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t), w * k, h * k], e = round / l;
  return loft(seg > 6 ? [at(0, 0.74), at(e * 0.4, 0.93), at(e, 1), at(1 - e, 1), at(1 - e * 0.4, 0.93), at(1, 0.74)] : [at(0, 1), at(1, 1)], seg, square);
}

/** Solid of revolution around an upright axis: [radius, height] from the outside in, seen from below. */
function turned(x: number, z: number, profile: number[][], seg: number): Tris {
  const rings = profile.map(([r, y], i) => {
    const a = profile[Math.max(0, i - 1)], b = profile[Math.min(profile.length - 1, i + 1)], dr = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dr, dy);
    return Array.from({ length: seg }, (_, k) => { const q = (k / seg) * Math.PI * 2, c = Math.cos(q), e = Math.sin(q); return point([x + c * r, y, z + e * r], [(-dy / l) * c, dr / l, (-dy / l) * e]); });
  });
  const out: Tris = [];
  for (let i = 0; i + 1 < rings.length; i++) for (let k = 0; k < seg; k++) { const a = rings[i][k], b = rings[i][(k + 1) % seg], c = rings[i + 1][k], e = rings[i + 1][(k + 1) % seg]; out.push(a, b, e, a, e, c); }
  return out;
}

/** The part of the skin that is the floor. Untouched cars keep it, because nobody sees what is above it. */
export function floorCut(sh: Shape): Cut {
  const { s } = sh, hw = s.width / 2, hl = s.length / 2;
  return (q) => {
    const w = floorHalf(sh, q.z);
    return Math.max(Math.abs(q.x) - w, q.z - floorEnds(sh)[1], floorEnds(sh)[0] - q.z, q.y - sh.sill(q.z) - 0.2 * (hw / hl));
  };
}
const floorEnds = (sh: Shape): [number, number] => [-sh.s.length / 2 + (framed(sh) ? 0.15 : 0.34), sh.s.length / 2 - 0.62];
/** Pickups and vans stand on a ladder frame. */
const framed = (sh: Shape) => sh.s.id === 'pickup' || sh.s.id === 'van';
/** Half its width: narrow between the wheels, wide between the axles. */
function floorHalf(sh: Shape, z: number): number {
  const { s } = sh, hw = s.width / 2, near = Math.min(Math.abs(z - s.frontAxle), Math.abs(z - s.rearAxle));
  return lerp(hw - 0.385, Math.max(hw - 0.2, hw - 0.385), step01(sh.archR + 0.02, sh.archR + 0.14, near) * step01(s.rearAxle, s.rearAxle + 0.01, z) * step01(s.frontAxle, s.frontAxle - 0.01, z));
}

/** Lowest point of the skin above a spot on the road. */
function skinAt(sh: Shape, x: number, z: number): number {
  let lo = sh.s.clearance - 0.05, hi = sh.s.wheelRadius + 0.35;
  for (let i = 0; i < 14; i++) { const m = (lo + hi) / 2; if (sh.at(x, m, z) < 0) hi = m; else lo = m; }
  return hi;
}

/** `lod` 0 is for close-ups, 1 for the bridge, 2 for far away. */
export function under(shell: Builder, sh: Shape, lod: number): void {
  const { s } = sh, hw = s.width / 2, hl = s.length / 2, c = s.clearance, fA = s.frontAxle, rA = s.rearAxle, R = s.wheelRadius;
  const ladder = framed(sh), fine = lod === 0, seg = [10, 6, 4][lod], box = lod < 2 ? 8 : 4, wall = s.cowl - 0.12 - (s.id === 'van' ? 0.3 : 0);
  const low = (z: number) => sh.sill(z), one = () => 1;
  const put = (t: Tris, mat: number) => shell.add(t, 0, mat, one, one);

  // The floor itself: a sheet that rises from the edge, with a tunnel along the middle and an open bay in front.
  const [z0, z1] = floorEnds(sh), rows = [58, 22, 9][lod], cols = [28, 14, 6][lod];
  const depth = (x: number, z: number) => {
    const ax = Math.abs(x), rim = Math.min(floorHalf(sh, z) - ax, z - z0, z1 - z);
    let h = lerp(0.06, 0.09, step01(rA + 0.75, rA + 0.6, z));
    h += (ladder ? 0.03 : 0.06) * step01(0.14, 0.08, ax) * step01(rA + 0.5, rA + 0.65, z);
    h = lerp(h, 0.2, step01(wall - 0.06, wall + 0.12, z) * step01(hw - 0.4, hw - 0.5, ax));
    // The cabin's own floor lies 13 cm above the lowest point of the car.
    if (z < wall) h = Math.min(h, c + (Math.abs(x) < 0.12 && z > rA + 0.6 ? 0.2 : 0.112) - low(z));
    return Math.max(0.004, h * step01(0, 0.035, rim));
  };
  const tunnel = (x: number, z: number) => !ladder && Math.abs(x) < 0.15 && z > rA + 0.6 && z < wall;
  const grid = Array.from({ length: rows + 1 }, (_, i) => {
    const t = i / rows, z = i === 0 ? z0 : i === rows ? z1 : lerp(z0 + 0.03, z1 - 0.03, (t * rows - 1) / (rows - 2)), w = floorHalf(sh, z);
    return Array.from({ length: cols + 1 }, (_, k) => {
      const e = (k / cols) * 2 - 1, x = Math.sign(e) * w * (Math.abs(e) > 0.999 ? 1 : (Math.abs(e) / (1 - 2 / cols)) * (1 - 0.035 / w)), y = skinAt(sh, x, z), d = 0.02;
      const n = [(depth(x + d, z) - depth(x - d, z)) / (2 * d), -1, (depth(x, z + d) - depth(x, z - d)) / (2 * d)], l = Math.hypot(n[0], 1, n[2]);
      return point([x, y + depth(x, z), z], n.map((v) => v / l));
    });
  });
  const plain: Tris = [], shield: Tris = [];
  for (let i = 0; i < rows; i++) for (let k = 0; k < cols; k++) {
    const a = grid[i][k], b = grid[i][k + 1], e = grid[i + 1][k], f = grid[i + 1][k + 1];
    (tunnel((a.x + b.x) / 2, (a.z + e.z) / 2) ? shield : plain).push(a, b, f, a, f, e);
  }
  // Deep places are darker: little of the sky reaches them.
  const open = (q: Pt) => lerp(1, 0.3, sat((depth(q.x, q.z) - 0.05) / 0.15)) * lerp(0.55, 1, sat(Math.min(floorHalf(sh, q.z) - Math.abs(q.x), q.z - z0, z1 - q.z) / 0.1));
  shell.add(plain, 0, Mat.under, one, open); shell.add(shield, 0, Mat.shield, one, (q) => 0.6 + 0.4 * open(q));

  // Engine and gearbox from below, and the frame that carries them.
  const sump = ladder ? fA - 0.12 : fA + 0.08, box0 = ladder ? 0 : 0.26;
  put(can([-0.02, c + 0.07, sump + 0.2], [-0.02, c + 0.05, sump - 0.2], 0.17, 0.075, box, 5), Mat.alloy);
  if (ladder) put(loft([[0, c + 0.12, sump - 0.2, 0.18, 0.1], [0, c + 0.11, sump - 0.42, 0.13, 0.09], [0, c + 0.1, wall - 0.35, 0.08, 0.07], [0, c + 0.1, wall - 0.5, 0.06, 0.055]], seg + 2, 2.6), Mat.alloy);
  else put(loft([[box0 - 0.1, c + 0.1, sump, 0.17, 0.09], [box0 + 0.02, c + 0.1, sump - 0.02, 0.16, 0.1], [box0 + 0.14, c + 0.12, sump - 0.03, 0.09, 0.07]], seg + 2, 2.6), Mat.alloy);
  const X = hw - 0.44;
  // Arms from the frame to the wheels, two to a side, with a ball joint where they meet.
  const arms = (z: number, y: number, xi: number, spread: number, mat: number) => {
    if (lod > 1) return;
    for (const k of [1, -1]) for (const e of [1, -1]) put(loft([[k * xi, y + 0.02, z + e * spread, 0.035, 0.018], [k * (hw - 0.2), y - 0.01, z, 0.03, 0.02]], box, 5), mat);
  };
  arms(fA, R - 0.1, X - 0.16, 0.2, Mat.steel);
  put(beam([-X + 0.04, c + 0.05, fA - 0.24], [X - 0.04, c + 0.05, fA - 0.24], 0.06, 0.03, box), Mat.frame);
  if (lod < 2) {
    put(beam([-X + 0.04, c + 0.07, fA + 0.27], [X - 0.04, c + 0.07, fA + 0.27], 0.035, 0.025, box), Mat.frame);
    for (const k of [1, -1]) put(beam([k * (X - 0.05), c + 0.07, fA + 0.3], [k * (X - 0.05), c + 0.05, fA - 0.3], 0.035, 0.03, box), Mat.frame);
  }
  if (fine) {
    // Steering rack with its rubber boots, and the bar that keeps the car level in bends.
    put(pipe([[-X + 0.12, c + 0.14, fA - 0.13], [X - 0.12, c + 0.14, fA - 0.13]], 0.024, 8), Mat.alloy);
    for (const k of [1, -1]) {
      put(loft(Array.from({ length: 9 }, (_, i): Station => { const r = 0.032 - i * 0.0015 + (i % 2 ? 0.006 : 0); return [k * (X - 0.14 + i * 0.016), c + 0.14, fA - 0.13, r, r]; }), 8), Mat.rubber);
      put(pipe([[k * X, c + 0.14, fA - 0.13], [k * (hw - 0.2), R - 0.05, fA - 0.1]], 0.009, 6), Mat.steel);
    }
    put(pipe([[-X - 0.05, R - 0.08, fA + 0.1], [-X + 0.03, c + 0.045, fA + 0.2], [X - 0.03, c + 0.045, fA + 0.2], [X + 0.05, R - 0.08, fA + 0.1]], 0.012, 6), Mat.frame);
  }

  // Rails along the floor. Trucks stand on them, cars have them pressed into the sheet.
  const rail = ladder ? Math.min(0.46, X) : Math.min(0.42, X - 0.02), rw = ladder ? 0.036 : 0.045, rh = ladder ? 0.06 : 0.026, ry = (z: number) => low(z) + (ladder ? 0.035 : 0.036), over = R + (ladder ? 0.16 : 0.06);
  for (const k of [1, -1]) {
    const st = (z: number, y = ry(z)): Station => [k * rail, y, z, rw, rh], hump = Math.min(low(rA) + 0.12, over);
    put(loft([st(z0 + 0.05), st(rA - 0.42), st(rA - 0.2, hump), st(rA + 0.2, hump), st(rA + 0.45), st(wall - 0.05), st(ladder ? fA + 0.35 : wall + 0.12, ry(wall) + (ladder ? 0.01 : 0.06))], box, 8), Mat.frame);
  }
  const ties = ladder ? [z0 + 0.06, rA + 0.62, (rA + wall) / 2 + 0.1, wall - 0.4] : lod < 2 ? [0.42 * wall + 0.58 * (rA + 0.7), wall - 0.28] : [];
  for (const z of ties) {
    const y = ladder ? ry(z) : low(z) + 0.05;
    if (ladder) put(beam([-rail, y, z], [rail, y, z], 0.045, 0.03, box), Mat.frame);
    else for (const k of [1, -1]) put(beam([k * rail, y, z], [k * (hw - 0.24), y, z], 0.045, 0.014, box), Mat.frame);
  }

  // Rear axle.
  const driven = ladder || s.id === 'suv', ay = R;
  if (ladder) {
    put(pipe([[-hw + 0.2, ay, rA], [hw - 0.2, ay, rA]], 0.045, seg), Mat.frame);
    // Leaf springs under the rails, tied to the axle.
    for (const k of [1, -1]) {
      const x = k * Math.min(rail + 0.1, hw - 0.4), leaf = (l: number, dy: number, h: number) => loft([-1, -0.5, 0, 0.5, 1].map((t): Station => [x, ay - 0.055 - dy + t * t * l * l * 0.24, rA + t * l, 0.03, h]), box, 8);
      put(leaf(0.6, 0, 0.007), Mat.steel);
      if (lod < 2) { put(leaf(0.44, 0.016, 0.007), Mat.steel); put(leaf(0.28, 0.032, 0.008), Mat.steel); }
      if (fine) for (const e of [1, -1]) { put(pipe([[x - 0.045, ay + 0.04, rA + e * 0.045], [x - 0.045, ay - 0.115, rA + e * 0.045], [x + 0.045, ay - 0.115, rA + e * 0.045], [x + 0.045, ay + 0.04, rA + e * 0.045]], 0.007, 5), Mat.steel); }
    }
  } else {
    put(beam([-X + 0.02, ay - 0.06, rA + 0.12], [X - 0.02, ay - 0.06, rA + 0.12], 0.05, 0.035, box), Mat.frame);
    if (lod < 2) put(beam([-X + 0.02, ay - 0.04, rA - 0.16], [X - 0.02, ay - 0.04, rA - 0.16], 0.035, 0.03, box), Mat.frame);
    arms(rA, ay - 0.08, X - 0.12, 0.15, Mat.steel);
  }
  if (driven) {
    // Differential, and the shaft that turns it.
    const y = ay - (ladder ? 0 : 0.02), end = ladder ? wall - 0.5 : wall - 0.05, bow = low(0) + 0.07;
    put(loft([[0, y, rA + 0.24, 0.045, 0.045], [0, y, rA + 0.13, 0.1, 0.09], [0, y, rA, 0.145, 0.125], [0, y, rA - 0.1, 0.12, 0.105], [0, y, rA - 0.15, 0.07, 0.06]], seg + 2), Mat.frame);
    put(loft([[0, y, rA + 0.24, 0.03, 0.03], [0, y - 0.005, rA + 0.3, 0.036, 0.036], [0, bow, end, 0.036, 0.036]], seg), Mat.steel);
  }
  if (fine) for (const k of [1, -1]) {
    // Springs and dampers.
    const x = k * (ladder ? rail - 0.09 : hw - 0.43), top = Math.max(low(rA) + 0.14, ay + 0.08);
    put(pipe([[x, ay - 0.07, rA - 0.13], [x - k * 0.02, top, rA - 0.24]], 0.024, 8), Mat.rubber);
    put(pipe([[x, ay - 0.1, rA - 0.125], [x, ay - 0.06, rA - 0.135]], 0.031, 8), Mat.frame);
    if (!ladder) put(pipe(Array.from({ length: 34 }, (_, i) => { const a = (i / 33) * 4 * Math.PI * 2; return [k * (X - 0.03) + Math.cos(a) * 0.05, ay - 0.05 + i * 0.0042, rA + 0.02 + Math.sin(a) * 0.05]; }), 0.0075, 5), Mat.rubber);
  }

  // Fuel tank with its straps.
  const tz0 = rA + (ladder ? 0.75 : 0.24), tz1 = ladder ? tz0 + 0.85 : rA + 0.66, tx: [number, number] = ladder ? [0.1, rail - 0.05] : [-Math.min(0.54, X + 0.05), Math.min(0.54, X + 0.05)];
  const ty = low((tz0 + tz1) / 2) + 0.045, tw = (tx[1] - tx[0]) / 2, tm = (tx[0] + tx[1]) / 2, zm = (tz0 + tz1) / 2;
  if (ladder) put(can([tm, ty, tz0], [tm, ty, tz1], tw, 0.065, lod < 2 ? 12 : 4, 5, 0.05), Mat.plastic);
  else for (const k of [1, -1]) put(can([k * 0.12, ty, zm], [k * tx[1], ty, zm], (tz1 - tz0) / 2, 0.055, lod < 2 ? 12 : 4, 5, 0.05), Mat.plastic);
  if (lod < 2) for (const e of [0.25, 0.75]) {
    if (ladder) { const z = lerp(tz0, tz1, e); put(beam([tx[0] - 0.02, ty - 0.066, z], [tx[1] + 0.02, ty - 0.066, z], 0.018, 0.0025, 4), Mat.shield); }
    else for (const k of [1, -1]) { const x = k * lerp(0.12, tx[1], e); put(beam([x, ty - 0.056, tz0 - 0.03], [x, ty - 0.056, tz1 + 0.03], 0.016, 0.0025, 4), Mat.shield); }
  }

  // Exhaust: catalyst, silencers and pipes, ending where the tailpipes come out.
  const lane = ladder ? -0.22 : driven ? -0.13 : 0, gy = (z: number) => low(z) + (ladder ? 0.03 : 0.045), r = ladder ? 0.032 : 0.028;
  const cat = wall - 0.3, mid = lerp(cat, rA + 0.7, 0.55), side = s.id === 'sedan' ? 0 : -1, mz = -hl + (ladder ? 0 : 0.56);
  const run: number[][] = [[lane * 0.6 - 0.05, c + 0.13, fA - 0.2], [lane, gy(wall), wall], [lane, gy(cat), cat], [lane, gy(0), mid]];
  put(can([lane, gy(cat), cat + 0.13], [lane, gy(cat), cat - 0.13], 0.075, 0.048, seg + 2), Mat.shield);
  if (ladder) {
    // One long silencer beside the shaft, then over the axle.
    const m0 = rA + 1.35, m1 = rA + 0.72, x = -rail + 0.13, out = s.id === 'van' ? [-hw + 0.24, low(rA - 0.55) + 0.02, rA - 0.62] : [-hw * 0.62, low(-hl + 0.1) + 0.045, -hl + 0.42];
    put(can([x, gy(m0), m0], [x, gy(m1), m1], 0.115, 0.07, seg + 4, 2.4, 0.04), Mat.shield);
    run.push([x, gy(m0), m0 + 0.05], [x, gy(m1), m1], [x + 0.02, ay + 0.1, rA + 0.25], [x + 0.02, ay + 0.1, rA - 0.15], [lerp(x, out[0], 0.6), lerp(ay + 0.04, out[1], 0.7), rA - 0.45], out);
  } else {
    put(can([lane, gy(mid), mid + 0.2], [lane, gy(mid), mid - 0.2], 0.065, 0.045, seg + 2), Mat.steel);
    const half = side ? 0.24 : 0.36, mx = side * 0.2, my = low(mz) + 0.05;
    put(can([mx - half, my, mz], [mx + half, my, mz], 0.115, 0.072, seg + 4, 2.4, 0.04), Mat.shield);
    run.push([lane, gy(rA + 0.7), rA + 0.72], [lane, low(rA) + 0.03, rA + 0.2], [lane, low(rA) + 0.03, rA - 0.15], [lane + side * 0.03, my, mz + 0.1]);
    if (lod < 2) for (const k of side ? [-1] : [1, -1]) {
      const tx = k * hw * 0.62, y = low(-hl + 0.1) + 0.045;
      put(pipe([[mx + k * half * 0.96, my, mz], [lerp(mx + k * half, tx, 0.7), lerp(my, y, 0.4), mz - 0.01], [tx, y, mz - 0.1], [tx, y, -hl + 0.3]], r * 0.9, seg), Mat.steel);
    }
  }
  put(pipe(run, r, seg), Mat.steel);

  // A truck carries its spare wheel here, behind the axle.
  if (ladder) {
    const q = Math.min(R, 0.36), z = rA - 0.2 - q, y = low(z) + 0.05, n = [24, 14, 8][lod], at = (p: number[][]) => p.map(([r, h]) => [r * q, y + h]);
    put(turned(0.06, z, at([[0.92, 0.07], [0.99, 0.04], [0.99, -0.05], [0.92, -0.085], [0.7, -0.09], [0.64, -0.07], [0.62, -0.02]]), n), Mat.rubber);
    put(turned(0.06, z, at([[0.66, -0.07], [0.62, -0.075], [0.56, -0.03], [0.4, -0.02], [0.3, -0.05], [0.14, -0.05], [0.12, -0.02], [0.001, -0.02]]), n), Mat.steel);
  }

  if (fine) {
    // Brake and fuel lines, held down by clips.
    for (let i = 0; i < 3; i++) {
      const x = rail - 0.07 - i * 0.017, line = [wall, wall - 0.4, 0, rA + 0.8, rA + 0.7].map((z, k) => [x - (k > 3 ? 0.05 : 0), low(z) + 0.045 + (k > 3 ? 0.04 : 0), z]);
      put(pipe(line, i ? 0.0045 : 0.006, 5), i === 1 ? Mat.shield : Mat.rubber);
    }
    for (let z = rA + 0.95; z < wall - 0.1; z += 0.42) put(beam([rail - 0.12, low(z) + 0.041, z], [rail - 0.05, low(z) + 0.041, z], 0.011, 0.007, 4), Mat.plastic);
  }
}
