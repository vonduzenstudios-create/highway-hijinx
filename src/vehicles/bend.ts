import { Vector3 } from 'three';
import { cuts } from './cuts';
import { sat } from './curves';
import { latticeCoords, nodeIndex } from './lattice';
import type { Pt } from './mesher';
import { shapeFor } from './shape';
import { housePane } from './house';
import type { GlassPane, Vehicle } from './vehicle';

const at = [0, 0, 0];
const A = new Float64Array(24), B = new Float64Array(24);

/** What the vertex shader does, on the CPU. Used for hinges, occupants and panels that tear off. */
const F = new Float64Array(9), O = new Float64Array(6);
function frame(v: Vehicle, x: number, y: number, z: number): void {
  const l = v.lattice, X = v.body.x;
  latticeCoords(l, x, y, z, at);
  const i = Math.min(2, Math.max(0, Math.floor(at[0]))), j = Math.min(1, Math.max(0, Math.floor(at[1]))), k = Math.min(l.nz - 2, Math.max(0, Math.floor(at[2])));
  const gx = sat(at[0] - i), gy = sat(at[1] - j), gz = sat(at[2] - k);
  for (let c = 0; c < 8; c++) {
    const q = nodeIndex(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2)) * 3;
    for (let a = 0; a < 3; a++) { A[c * 3 + a] = X[q + a]; B[c * 3 + a] = l.rest[q + a]; }
  }
  const mix = (P: Float64Array, a: number, d: number) => { // slope along grid axis d, or the value itself for d = 3
    let s = 0;
    for (let c = 0; c < 8; c++) {
      const u = c & 1, w = (c >> 1) & 1, t = c >> 2;
      const f = (d === 0 ? (u ? 1 : -1) : u ? gx : 1 - gx) * (d === 1 ? (w ? 1 : -1) : w ? gy : 1 - gy) * (d === 2 ? (t ? 1 : -1) : t ? gz : 1 - gz);
      s += P[c * 3 + a] * f;
    }
    return s;
  };
  const D = [0, 1, 2].map((d) => [0, 1, 2].map((a) => mix(A, a, d))), E = [0, 1, 2].map((d) => [0, 1, 2].map((a) => mix(B, a, d)));
  const [p, q, r] = E, det = p[0] * (q[1] * r[2] - q[2] * r[1]) - q[0] * (p[1] * r[2] - p[2] * r[1]) + r[0] * (p[1] * q[2] - p[2] * q[1]);
  const inv = [ // rows: grid axis; columns: metres in the rest frame
    [(q[1] * r[2] - r[1] * q[2]) / det, (r[0] * q[2] - q[0] * r[2]) / det, (q[0] * r[1] - r[0] * q[1]) / det],
    [(r[1] * p[2] - p[1] * r[2]) / det, (p[0] * r[2] - r[0] * p[2]) / det, (r[0] * p[1] - p[0] * r[1]) / det],
    [(p[1] * q[2] - q[1] * p[2]) / det, (q[0] * p[2] - p[0] * q[2]) / det, (p[0] * q[1] - q[0] * p[1]) / det],
  ];
  for (let a = 0; a < 3; a++) for (let c = 0; c < 3; c++) F[a * 3 + c] = D[0][a] * inv[0][c] + D[1][a] * inv[1][c] + D[2][a] * inv[2][c];
  for (let a = 0; a < 3; a++) { O[a] = mix(A, a, 3); O[a + 3] = mix(B, a, 3); }
}

/** World position of a point of the undamaged car after the body has bent. */
export function deform(v: Vehicle, x: number, y: number, z: number, out = new Vector3()): Vector3 {
  if (v.driven) return v.toWorld(x, y, z, out);
  frame(v, x, y, z);
  const a = x - O[3], b = y - O[4], c = z - O[5];
  return out.set(O[0] + F[0] * a + F[1] * b + F[2] * c, O[1] + F[3] * a + F[4] * b + F[5] * c, O[2] + F[6] * a + F[7] * b + F[8] * c);
}

const fract = (v: number) => v - Math.floor(v), f32 = Math.fround;
function hash(x: number, y: number, z: number): number {
  const a = f32(fract(f32(x * 0.3183099 + 0.1)) * 17), b = f32(fract(f32(y * 0.3183099 + 0.1)) * 17), c = f32(fract(f32(z * 0.3183099 + 0.1)) * 17);
  return fract(f32(a * b * c * (a + b + c)));
}
function noise(x: number, y: number, z: number): number {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z), s = (f: number) => f * f * (3 - 2 * f), u = s(x - i), v = s(y - j), w = s(z - k);
  let t = 0;
  for (let c = 0; c < 8; c++) t += hash(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2)) * (c & 1 ? u : 1 - u) * (c & 2 ? v : 1 - v) * (c & 4 ? w : 1 - w);
  return t;
}
const fold = (x: number, y: number, z: number) =>
  (1 - Math.abs(2 * noise(x * 3.2, y * 3.6, z * 5.5) - 1)) * 1.3 - 0.75 + 0.35 * (1 - Math.abs(2 * noise(x * 9 + 5, y * 8 + 5, z * 13 + 5) - 1));

/** Full copy of the shader's bending for one vertex: world position into P, crumple and dent returned. */
export function bendVertex(v: Vehicle, p: ArrayLike<number>, n: ArrayLike<number>, buckle: number, P: number[]): [number, number] {
  frame(v, p[0], p[1], p[2]);
  const len = (c: number) => Math.hypot(F[c], F[c + 3], F[c + 6]);
  let squash = Math.min(0.8, Math.max(0, 0.985 - Math.min(len(0), len(1), len(2)))), dent = 0;
  const q = [p[0], p[1], p[2]], h = squash > 0 ? fold(p[0], p[1], p[2]) * squash * 0.19 : 0;
  for (let a = 0; a < 3; a++) q[a] += n[a] * h;
  for (const d of v.dents) {
    const r = (Math.hypot(p[0] - d.x, p[1] - d.y, p[2] - d.z) / d.radius) * (1 + 0.3 * (noise(p[0] * 7 + d.x, p[1] * 7 + d.y, p[2] * 7 + d.z) - 0.5));
    if (r >= 1) continue;
    const f = (1 - r * r) ** 2 * d.depth;
    q[0] += d.dx * f; q[1] += d.dy * f; q[2] += d.dz * f; dent += f;
  }
  if (buckle > 0) {
    const s = v.spec, t = sat((p[2] - s.cowl) / (s.length / 2 - 0.25 - s.cowl)), ridge = 0.52 + 0.12 * (noise(p[0] * 2.5, 1, 1) - 0.5);
    q[1] += buckle * (t < ridge ? t / ridge : (1 - t) / (1 - ridge)) * (1 - 0.2 * p[0] * p[0]);
    squash += buckle * 0.5;
  }
  const a = q[0] - O[3], b = q[1] - O[4], c = q[2] - O[5];
  for (let e = 0; e < 3; e++) P[e] = O[e] + F[e * 3] * a + F[e * 3 + 1] * b + F[e * 3 + 2] * c;
  return [squash, dent];
}

const lines = new Map<string, ReturnType<typeof cuts>>();
/** Which pane covers a point on the skin, in the car's rest frame. Uses the same lines the glass was cut along. */
export function paneAt(v: Vehicle, p: Vector3): GlassPane | null {
  const from = v.spec, ahead = from.front ? from.front.z : 0;
  if (p.y < from.beltY - 0.05) return null;
  if (from.crewless || (from.front && p.z < from.bPillar - 0.1)) return housePane(from.id, p);
  const s = from.front?.of ?? from, sh = shapeFor(s);
  let c = lines.get(s.id);
  if (!c) lines.set(s.id, (c = cuts(sh)));
  // Contacts sit a little off the skin. Slide onto it first.
  const n = [0, 0, 0], q = [p.x, p.y, p.z - ahead];
  for (let i = 0; i < 4; i++) { const f = sh.normal(q[0], q[1], q[2], n); for (let a = 0; a < 3; a++) q[a] -= n[a] * f; }
  sh.at(q[0], q[1], q[2]);
  const t = { x: q[0], y: q[1], z: q[2], nx: n[0], ny: n[1], nz: n[2], side: sh.side, top: sh.top, nose: sh.nose, tail: sh.tail, low: sh.low, gs: sh.gSide, roof: sh.roof, ws: sh.ws, bk: sh.bk, cab: sh.cabin, u: sh.u, gen: 0, val: 0 } satisfies Pt;
  if (c.screen('ws')(t) < 0.02) return 'windshield';
  if (c.screen('bk')(t) < 0.02) return 'rear';
  return c.windowArea(t) < 0.01 ? (t.x > 0 ? 'left' : 'right') : null;
}
