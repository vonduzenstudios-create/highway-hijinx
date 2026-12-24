import type { Shape } from './shape';

/** A point on the skin, with every surface distance of Shape kept, so cuts can use them cheaply. */
export interface Pt {
  x: number; y: number; z: number; nx: number; ny: number; nz: number;
  side: number; top: number; nose: number; tail: number; low: number;
  gs: number; roof: number; ws: number; bk: number; cab: number; u: number;
  /** Which cut last looked at this point, and what it said. */
  gen: number; val: number;
}
export type Cut = (q: Pt) => number;
/** Triangles as triples of points. */
export type Tris = Pt[];

const N = [0, 0, 0];

function sample(s: Shape, x: number, y: number, z: number): Pt {
  s.normal(x, y, z, N);
  const [nx, ny, nz] = N;
  s.at(x, y, z);
  return { x, y, z, nx, ny, nz, side: s.side, top: s.top, nose: s.nose, tail: s.tail, low: s.low, gs: s.gSide, roof: s.roof, ws: s.ws, bk: s.bk, cab: s.cabin, u: s.u, gen: 0, val: 0 };
}

type Field = (x: number, y: number, z: number) => number;

/** Surface nets: a quad mesh of f = 0 with one vertex per grid cell. Returns raw positions and triangles. */
function nets(f: Field, min: number[], max: number[], cell: number, even: boolean): { v: number[][]; tris: number[] } {
  const n = min.map((m, i) => Math.max(2, Math.ceil((max[i] - m) / cell) + 1)), c = min.map((m, i) => (max[i] - m) / (n[i] - 1));
  const [nx, ny, nz] = n, F = new Float32Array(nx * ny * nz), id = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  // Look at blocks first: most of space is nowhere near the surface.
  const B = 4, reach = (Math.hypot(c[0], c[1], c[2]) * B * 1.6) / 2, X = even ? Math.ceil(nx / 2) : nx;
  for (let k0 = 0; k0 < nz; k0 += B) for (let j0 = 0; j0 < ny; j0 += B) for (let i0 = 0; i0 < X; i0 += B) {
    const mid = f(min[0] + (i0 + 1.5) * c[0], min[1] + (j0 + 1.5) * c[1], min[2] + (k0 + 1.5) * c[2]), away = Math.abs(mid) > reach;
    for (let k = k0; k < Math.min(nz, k0 + B); k++) for (let j = j0; j < Math.min(ny, j0 + B); j++) for (let i = i0; i < Math.min(X, i0 + B); i++) {
      const q = away ? mid : f(min[0] + i * c[0], min[1] + j * c[1], min[2] + k * c[2]);
      F[id(i, j, k)] = q;
      if (even) F[id(nx - 1 - i, j, k)] = q;
    }
  }
  const at = new Int32Array(nx * ny * nz).fill(-1), v: number[][] = [], tris: number[] = [];
  for (let k = 0; k + 1 < nz; k++) for (let j = 0; j + 1 < ny; j++) for (let i = 0; i + 1 < nx; i++) {
    let sx = 0, sy = 0, sz = 0, cnt = 0;
    const edge = (a: number[], b: number[]) => {
      const fa = F[id(i + a[0], j + a[1], k + a[2])], fb = F[id(i + b[0], j + b[1], k + b[2])];
      if (fa < 0 === fb < 0) return;
      const t = fa / (fa - fb);
      sx += a[0] + (b[0] - a[0]) * t; sy += a[1] + (b[1] - a[1]) * t; sz += a[2] + (b[2] - a[2]) * t; cnt++;
    };
    const o = id(i, j, k), neg = F[o] < 0;
    if (neg === F[o + 1] < 0 && neg === F[o + nx] < 0 && neg === F[o + nx + 1] < 0 && neg === F[o + nx * ny] < 0 &&
      neg === F[o + nx * ny + 1] < 0 && neg === F[o + nx * ny + nx] < 0 && neg === F[o + nx * ny + nx + 1] < 0) continue;
    for (const [a, b] of EDGES) edge(a, b);
    at[o] = v.length;
    v.push([min[0] + (i + sx / cnt) * c[0], min[1] + (j + sy / cnt) * c[1], min[2] + (k + sz / cnt) * c[2]]);
  }
  const d2 = (a: number, b: number) => (v[a][0] - v[b][0]) ** 2 + (v[a][1] - v[b][1]) ** 2 + (v[a][2] - v[b][2]) ** 2;
  const quad = (a: number, b: number, q: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || q < 0 || d < 0) return;
    if (flip) { const t = b; b = d; d = t; }
    if (d2(a, q) <= d2(b, d)) tris.push(a, b, q, a, q, d); else tris.push(a, b, d, b, q, d);
  };
  const Y = nx, Z = nx * ny;
  for (let k = 1; k + 1 < nz; k++) for (let j = 1; j + 1 < ny; j++) for (let i = 1; i + 1 < nx; i++) {
    const o = id(i, j, k), neg = F[o] < 0;
    if (neg !== F[o + 1] < 0) quad(at[o - Y - Z], at[o - Z], at[o], at[o - Y], !neg);
    if (neg !== F[o + Y] < 0) quad(at[o - 1 - Z], at[o - 1], at[o], at[o - Z], !neg);
    if (neg !== F[o + Z] < 0) quad(at[o - 1 - Y], at[o - Y], at[o], at[o - 1], !neg);
  }
  return { v, tris };
}
const EDGES = [
  [[0, 0, 0], [1, 0, 0]], [[0, 1, 0], [1, 1, 0]], [[0, 0, 1], [1, 0, 1]], [[0, 1, 1], [1, 1, 1]],
  [[0, 0, 0], [0, 1, 0]], [[1, 0, 0], [1, 1, 0]], [[0, 0, 1], [0, 1, 1]], [[1, 0, 1], [1, 1, 1]],
  [[0, 0, 0], [0, 0, 1]], [[1, 0, 0], [1, 0, 1]], [[0, 1, 0], [0, 1, 1]], [[1, 1, 0], [1, 1, 1]],
];

/** The whole outer skin of a car at a given grain. */
export function skin(s: Shape, cell: number): Tris {
  // Faces need a whole empty cell outside them, or that side of the car is left open.
  const room = 0.08 + 1.2 * cell, hl = s.s.length / 2 + room, half = Math.ceil((s.s.width / 2 + room) / cell) * cell;
  const { v, tris } = nets((x, y, z) => s.at(x, y, z), [-half, s.s.clearance - room, -hl], [half, s.s.height + room, hl], cell, true);
  const pts = v.map(([x, y, z]) => {
    for (let i = 0; i < 3; i++) {
      const f = s.slope(x, y, z, N), g = Math.max(-0.05, Math.min(0.05, f));
      x -= N[0] * g; y -= N[1] * g; z -= N[2] * g;
    }
    return sample(s, x, y, z);
  });
  return tris.map((i) => pts[i]);
}

let generation = 0;

/** Splits triangles along g = 0. New points sit exactly on the skin and are shared by both sides. */
export function split(s: Shape, t: Tris, g: Cut): [Tris, Tris] {
  const inside: Tris = [], outside: Tris = [], gen = ++generation, made = new Map<Pt, Map<Pt, Pt>>();
  const v = (q: Pt) => { if (q.gen !== gen) { const a = g(q); q.gen = gen; q.val = Math.abs(a) < 1e-5 ? 0 : a; } return q.val; };
  const mid = (a: Pt, b: Pt): Pt => {
    const known = made.get(a)?.get(b) ?? made.get(b)?.get(a);
    if (known) return known;
    let p = a, q = b, fp = v(a), fq = v(b), r = a;
    for (let i = 0; i < 3; i++) {
      const k = Math.min(0.98, Math.max(0.02, fp / (fp - fq)));
      let x = p.x + (q.x - p.x) * k, y = p.y + (q.y - p.y) * k, z = p.z + (q.z - p.z) * k;
      const f = s.slope(x, y, z, N);
      if (Math.abs(f) < 0.03) { x -= N[0] * f; y -= N[1] * f; z -= N[2] * f; }
      r = sample(s, x, y, z);
      const fr = g(r);
      if (Math.abs(fr) < 4e-4) break;
      if (fr < 0 === fp < 0) { p = r; fp = fr; } else { q = r; fq = fr; }
    }
    r.gen = gen; r.val = 0;
    let m = made.get(a);
    if (!m) made.set(a, (m = new Map()));
    m.set(b, r);
    return r;
  };
  for (let i = 0; i < t.length; i += 3) {
    const p0 = t[i], p1 = t[i + 1], p2 = t[i + 2], f0 = v(p0), f1 = v(p1), f2 = v(p2);
    if (f0 <= 0 && f1 <= 0 && f2 <= 0) { inside.push(p0, p1, p2); continue; }
    if (f0 >= 0 && f1 >= 0 && f2 >= 0) { outside.push(p0, p1, p2); continue; }
    const T = [p0, p1, p2], f = [f0, f1, f2];
    const A: Pt[] = [], B: Pt[] = [];
    for (let e = 0; e < 3; e++) {
      const a = T[e], b = T[(e + 1) % 3], fa = f[e], fb = f[(e + 1) % 3];
      if (fa <= 0) A.push(a);
      if (fa >= 0) B.push(a);
      if (fa * fb < 0) { const m = mid(a, b); A.push(m); B.push(m); }
    }
    for (const [poly, out] of [[A, inside], [B, outside]] as const)
      for (let k = 1; k + 1 < poly.length; k++) out.push(poly[0], poly[k], poly[k + 1]);
  }
  return [inside, outside];
}

/** Open edges of a patch, as pairs of points, wound the way the triangles run. */
export function border(t: Tris): [Pt, Pt][] {
  const seen = new Map<Pt, Set<Pt>>();
  for (let i = 0; i < t.length; i += 3) for (let e = 0; e < 3; e++) {
    const a = t[i + e], b = t[i + ((e + 1) % 3)];
    if (seen.get(b)?.delete(a)) continue;
    let q = seen.get(a);
    if (!q) seen.set(a, (q = new Set()));
    q.add(b);
  }
  const out: [Pt, Pt][] = [];
  for (const [a, set] of seen) for (const b of set) out.push([a, b]);
  return out;
}

/** Meshes any smooth solid given as a function. For seats, dashboards, engines and mirrors. */
export function solid(f: Field, min: number[], max: number[], cell: number): Tris {
  const { v, tris } = nets(f, min, max, cell, false), e = 0.002;
  const pts = v.map(([x, y, z]) => {
    let a = 0, b = 1, c = 0;
    for (let i = 0; i < 4; i++) {
      a = f(x + e, y, z) - f(x - e, y, z); b = f(x, y + e, z) - f(x, y - e, z); c = f(x, y, z + e) - f(x, y, z - e);
      const l = Math.hypot(a, b, c) || 1; a /= l; b /= l; c /= l;
      if (i === 3) break;
      const d = Math.max(-cell, Math.min(cell, (f(x, y, z) * 2 * e) / l));
      x -= a * d; y -= b * d; z -= c * d;
    }
    return { x, y, z, nx: a, ny: b, nz: c, side: 0, top: 0, nose: 0, tail: 0, low: 0, gs: 0, roof: 0, ws: 0, bk: 0, cab: 0, u: 0, gen: 0, val: 0 };
  });
  return tris.map((i) => pts[i]);
}
