import { pt, tube } from './bodyMesh';
import type { Cut, Pt, Tris } from './mesher';

/** Building with sheets instead of a distance field: for bodies with flat walls and sharp edges, where few triangles go a long way. */

type P3 = readonly [number, number, number];
const steps = (n: number) => Array.from({ length: n + 1 }, (_, i) => i / n);
/** How many pieces of about `cell` metres a length needs. */
export const pieces = (length: number, cell: number) => Math.max(1, Math.round(length / cell));

/**
 * A curved sheet: `f` maps u and v (both 0..1) to a place. `out` points roughly away from its front.
 * Give numbers of pieces, or the exact values where the sheet should have an edge.
 */
export function sheet(u: number | number[], v: number | number[], f: (u: number, v: number) => P3, out: P3): Tris {
  const U = typeof u === 'number' ? steps(u) : u, V = typeof v === 'number' ? steps(v) : v, e = 1e-3;
  const slope = (a: P3, b: P3): P3 => [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const grid = U.map((a) => V.map((b) => {
    const p = slope(f(Math.max(0, a - e), b), f(Math.min(1, a + e), b)), q = slope(f(a, Math.max(0, b - e)), f(a, Math.min(1, b + e)));
    const n = cross(p, q), l = Math.hypot(n[0], n[1], n[2]) || 1, k = dot(n, out) < 0 ? -1 / l : 1 / l;
    return pt([...f(a, b)], n.map((c) => c * k));
  }));
  const t: Tris = [];
  for (let i = 0; i + 1 < U.length; i++) for (let j = 0; j + 1 < V.length; j++) {
    const a = grid[i][j], b = grid[i + 1][j], c = grid[i + 1][j + 1], d = grid[i][j + 1];
    face(t, a, b, c); face(t, a, c, d);
  }
  return t;
}
const cross = (a: P3, b: P3): [number, number, number] => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: P3, b: P3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** Adds a triangle wound the way its normals point. */
function face(t: Tris, a: Pt, b: Pt, c: Pt): void {
  const n = cross([b.x - a.x, b.y - a.y, b.z - a.z], [c.x - a.x, c.y - a.y, c.z - a.z]), l = Math.hypot(n[0], n[1], n[2]);
  if (l < 1e-9) return;
  if (dot(n, [a.nx + b.nx + c.nx, a.ny + b.ny + c.ny, a.nz + b.nz + c.nz]) > 0) t.push(a, b, c); else t.push(a, c, b);
}

/** A flat wall across x (`side` 1 left, -1 right), from y0 to y1 and z0 to z1. */
export const sideWall = (side: number, x: number, y0: number, y1: number, z0: number, z1: number, cell: number): Tris =>
  sheet(pieces(z1 - z0, cell), pieces(y1 - y0, cell), (u, v) => [side * x, y0 + (y1 - y0) * v, z0 + (z1 - z0) * u], [side, 0, 0]);
/** A flat wall across the car, seen from ahead (`dir` 1) or behind (-1). */
export const endWall = (dir: number, z: number, x0: number, x1: number, y0: number, y1: number, cell: number): Tris =>
  sheet(pieces(x1 - x0, cell), pieces(y1 - y0, cell), (u, v) => [x0 + (x1 - x0) * u, y0 + (y1 - y0) * v, z], [0, 0, dir]);
/** Level ground, seen from above (`dir` 1) or below (-1). */
export const slab = (dir: number, y: number, x0: number, x1: number, z0: number, z1: number, cell: number): Tris =>
  sheet(pieces(x1 - x0, cell), pieces(z1 - z0, cell), (u, v) => [x0 + (x1 - x0) * u, y, z0 + (z1 - z0) * v], [0, dir, 0]);

/** Cuts a sheet along g = 0 into what is inside (negative) and what is outside. */
export function clip(t: Tris, g: Cut): [Tris, Tris] {
  const inside: Tris = [], outside: Tris = [], val = new Map<Pt, number>(), made = new Map<Pt, Map<Pt, Pt>>();
  const v = (q: Pt) => { let a = val.get(q); if (a === undefined) val.set(q, (a = Math.abs((a = g(q))) < 1e-6 ? 0 : a)); return a; };
  const mid = (a: Pt, b: Pt): Pt => {
    const known = made.get(a)?.get(b) ?? made.get(b)?.get(a);
    if (known) return known;
    let lo = 0, hi = 1, r = a;
    const neg = v(a) < 0;
    for (let i = 0; i < 12; i++) {
      const k = (lo + hi) / 2, m = (p: keyof Pt) => a[p] + (b[p] - a[p]) * k;
      r = pt([m('x'), m('y'), m('z')], [m('nx'), m('ny'), m('nz')]);
      if (g(r) < 0 === neg) lo = k; else hi = k;
    }
    val.set(r, 0);
    let to = made.get(a);
    if (!to) made.set(a, (to = new Map()));
    to.set(b, r);
    return r;
  };
  for (let i = 0; i < t.length; i += 3) {
    const T = [t[i], t[i + 1], t[i + 2]], A: Pt[] = [], B: Pt[] = [];
    for (let e = 0; e < 3; e++) {
      const a = T[e], b = T[(e + 1) % 3], fa = v(a), fb = v(b);
      if (fa <= 0) A.push(a);
      if (fa >= 0) B.push(a);
      if (fa * fb < 0) { const q = mid(a, b); A.push(q); B.push(q); }
    }
    // A triangle that only touches the line belongs to one side.
    const s = T.map(v);
    if (s.every((q) => q <= 0)) inside.push(...T); else if (s.every((q) => q >= 0)) outside.push(...T);
    else for (const [poly, to] of [[A, inside], [B, outside]] as const) for (let k = 1; k + 1 < poly.length; k++) to.push(poly[0], poly[k], poly[k + 1]);
  }
  return [inside, outside];
}

/** A flat round face. `u` of each point is minus its distance to the rim. */
export function disc(c: P3, n: P3, r: number, seg: number): Tris {
  const up: P3 = Math.abs(n[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], a = cross(up, n), la = Math.hypot(...a), A = a.map((k) => k / la) as unknown as P3, B = cross(n, A), t: Tris = [];
  const mid = { ...pt([...c], [...n]), u: -r };
  const rim = Array.from({ length: seg }, (_, i) => { const q = (i / seg) * Math.PI * 2, s = Math.cos(q) * r, w = Math.sin(q) * r; return pt([0, 1, 2].map((k) => c[k] + A[k] * s + B[k] * w), [...n]); });
  rim.forEach((q, i) => face(t, mid, q, rim[(i + 1) % seg]));
  return t;
}
/** A round bar with closed ends. */
export function rod(a: P3, b: P3, r: number, seg: number): Tris {
  const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), n: P3 = [(b[0] - a[0]) / l, (b[1] - a[1]) / l, (b[2] - a[2]) / l];
  return [...tube([[...a], [...b]], r, seg), ...disc(a, [-n[0], -n[1], -n[2]], r, seg), ...disc(b, n, r, seg)];
}
