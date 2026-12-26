import {
  Bone, BufferAttribute, BufferGeometry, Color, Group, Matrix4, Mesh, MeshStandardMaterial, Quaternion, Skeleton, SkinnedMesh, Vector3, type IUniform,
} from 'three';
import type { Vehicle } from '../vehicles/vehicle';
import { BONES, REST, type BoneName, type Runner } from './runner';

export type { Field, P3 };

type Field = (x: number, y: number, z: number) => number;
type P3 = readonly [number, number, number];

const clamp = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t);
/** Smooth union. */
export const join = (a: number, b: number, k: number) => { const h = clamp(0.5 + (0.5 * (b - a)) / k); return b + (a - b) * h - k * h * (1 - h); };
/** a without b, and the part of a inside b. */
export const cut = (a: number, b: number, k: number) => -join(-a, b, k);
export const within = (a: number, b: number, k: number) => -join(-a, -b, k);
/** Capsule with a different radius at each end, optionally flattened front to back. */
export function limb(x: number, y: number, z: number, a: P3, b: P3, ra: number, rb: number, flat = 1): number {
  const bx = b[0] - a[0], by = b[1] - a[1], bz = (b[2] - a[2]) * flat, px = x - a[0], py = y - a[1], pz = (z - a[2]) * flat;
  const h = clamp((px * bx + py * by + pz * bz) / (bx * bx + by * by + bz * bz));
  return (Math.hypot(px - bx * h, py - by * h, pz - bz * h) - (ra + (rb - ra) * h)) / flat;
}
export function egg(x: number, y: number, z: number, c: P3, r: P3): number {
  const a = (x - c[0]) / r[0], b = (y - c[1]) / r[1], d = (z - c[2]) / r[2], k0 = Math.hypot(a, b, d);
  if (k0 < 1e-4) return -Math.min(r[0], r[1], r[2]);
  return (k0 * (k0 - 1)) / Math.hypot(a / r[0], b / r[1], d / r[2]);
}
export function box(x: number, y: number, z: number, c: P3, h: P3, r: number): number {
  const a = Math.abs(x - c[0]) - h[0] + r, b = Math.abs(y - c[1]) - h[1] + r, d = Math.abs(z - c[2]) - h[2] + r;
  return Math.hypot(Math.max(a, 0), Math.max(b, 0), Math.max(d, 0)) + Math.min(0, Math.max(a, b, d)) - r;
}
/** Irregular creases: bent sine ridges, sharp on top like folded cloth. */
const crease = (x: number, y: number, z: number, f: number) => {
  const w = Math.sin(y * f * 0.31 + x * f * 0.55 + 1.7) * 1.7 + Math.sin(z * f * 0.7 - y * f * 0.21 + x * 9) * 1.3;
  // Folds come and go instead of running all the way round.
  const here = clamp(0.55 + 0.75 * Math.sin(x * f * 0.36 + 2.1 * Math.sin(y * f * 0.17 + 1)) * Math.sin(z * f * 0.4 + y * f * 0.23 + 0.6));
  return (1 - 2 * Math.pow(Math.abs(Math.sin(y * f * 0.5 + w * 0.6)), 0.7)) * here;
};
const near = (d: number, r: number) => Math.exp(-(d * d) / (r * r));

const SH: P3 = [0.182, 1.43, -0.02], EL = REST.elbow, KN = REST.knee;

const hoodie: Field = (sx, y, z) => {
  const x = Math.abs(sx);
  let d = limb(x, y, z, [0.03, 1.36, -0.012], [0.035, 0.98, 0], 0.142, 0.132, 1.32);
  d = join(d, limb(x, y, z, [0, 1.475, -0.02], SH, 0.07, 0.08), 0.07);
  const elbow = near(Math.hypot(x - EL[0], y - EL[1]), 0.1), pit = near(Math.hypot(x - 0.19, y - 1.31), 0.11), waist = near(y - 1.0, 0.11);
  let arm = join(limb(x, y, z, SH, EL, 0.077, 0.06), limb(x, y, z, EL, [0.487, 1.02, -0.008], 0.06, 0.05), 0.03);
  arm += crease(sx, y, z, 84) * (0.0042 + elbow * 0.0065);
  // Ribbed cuff gathers the sleeve.
  arm = join(arm, limb(x, y, z, [0.487, 1.02, -0.008], [0.512, 0.992, -0.005], 0.041, 0.038), 0.012);
  d += crease(sx * 1.2, y + sx * 0.55, z, 42) * (0.005 + waist * 0.01 + pit * 0.007);
  d = join(d, arm, 0.045);
  d = join(d, limb(x, y, z, [0.045, 0.945, 0], [0.045, 0.9, 0], 0.127, 0.124, 1.2), 0.014);
  // The hood: a shell round the head, open in front, bunched at the neck.
  let hood = egg(sx, y, z, [0, 1.665, -0.018], [0.122, 0.158, 0.146]);
  hood = join(hood, egg(sx, y, z, [0, 1.52, -0.075], [0.115, 0.075, 0.085]), 0.05);
  hood += crease(sx, y * 0.8 + z * 0.5, z, 40) * 0.0032;
  hood = cut(hood, egg(sx, y, z, [0, 1.655, 0.12], [0.083, 0.118, 0.155]), 0.022);
  return within(join(d, hood, 0.045), 0.89 - y, 0.012);
};

const jeans: Field = (sx, y, z) => {
  const x = Math.abs(sx), knee = near(y - KN[1], 0.12), hem = near(y - 0.14, 0.09), lap = near(y - 0.86, 0.07);
  let leg = join(limb(x, y, z, [0.092, 0.88, -0.005], KN, 0.098, 0.071), limb(x, y, z, KN, [0.121, 0.115, -0.015], 0.071, 0.063), 0.02);
  leg += crease(sx, y, z, 66) * (0.0016 + knee * (z < 0 ? 0.0065 : 0.003) + hem * 0.0075 + lap * 0.0045);
  let d = join(egg(sx, y, z, [0, 0.935, -0.012], [0.166, 0.13, 0.126]), leg, 0.035);
  d = within(d, y - 0.955, 0.01);
  // Open hem.
  return within(d, 0.085 - y, 0.006);
};

const shoeLine = (x: number, z: number) => {
  // Footprint from heel to toe, a little inward at the arch.
  const h = clamp((z + 0.055) / 0.195), cx = 0.123 + 0.012 * h - 0.006 * Math.sin(h * 3.1);
  return Math.hypot(x - cx, z + 0.055 - 0.195 * h) - (0.037 + 0.011 * Math.sin(Math.min(1, h * 1.15) * 1.7));
};
const upper: Field = (sx, y, z) => {
  const x = Math.abs(sx), h = clamp((z + 0.03) / 0.16);
  let d = Math.max(shoeLine(x, z), y - (0.112 - 0.062 * h * h * (3 - 2 * h)));
  d = join(d, limb(x, y, z, [0.122, 0.07, -0.03], [0.122, 0.125, -0.028], 0.042, 0.043), 0.02);
  // Laces.
  if (z > 0 && z < 0.09) d -= 0.0035 * near(Math.abs(x - 0.127), 0.02) * (0.5 + 0.5 * Math.sin(z * 380));
  return within(within(d, 0.026 - y, 0.004), y - 0.13, 0.01);
};
const sole: Field = (sx, y, z) => Math.max(shoeLine(Math.abs(sx), z) - 0.004, Math.abs(y - 0.016 - Math.max(0, z - 0.09) * 0.12) - 0.0155);

const hand: Field = (sx, y, z) => {
  const x = Math.abs(sx);
  let d = join(limb(x, y, z, [0.5, 1.0, -0.005], [0.527, 0.972, 0], 0.029, 0.03), egg(x, y, z, [0.553, 0.937, 0.006], [0.036, 0.046, 0.043]), 0.02);
  // Fingers curled into a loose fist, thumb across them.
  for (let i = 0; i < 4; i++) d = join(d, limb(x, y, z, [0.584 - i * 0.004, 0.93 - i * 0.002, 0.036 - i * 0.021], [0.556 - i * 0.004, 0.894 + i * 0.002, 0.038 - i * 0.02], 0.0125, 0.0118), 0.006);
  return join(d, limb(x, y, z, [0.54, 0.955, 0.042], [0.553, 0.905, 0.056], 0.0125, 0.0105), 0.008);
};

const face: Field = (sx, y, z) => {
  const x = Math.abs(sx);
  let d = egg(sx, y, z, [0, 1.665, 0.004], [0.078, 0.112, 0.097]);
  d = join(d, limb(sx, y, z, [0, 1.672, 0.096], [0, 1.64, 0.112], 0.008, 0.013), 0.018);
  d = join(d, limb(x, y, z, [0.012, 1.692, 0.094], [0.045, 1.692, 0.08], 0.01, 0.008), 0.014);
  d = cut(d, egg(x, y, z, [0.031, 1.675, 0.104], [0.018, 0.011, 0.02]), 0.012);
  return join(d, limb(sx, y, z, [0, 1.58, -0.01], [0, 1.47, -0.02], 0.056, 0.06), 0.03);
};
const eyes: Field = (sx, y, z) => egg(Math.abs(sx), y, z, [0.031, 1.674, 0.078], [0.0125, 0.0125, 0.0125]);
/** A neckerchief pulled up over the nose. */
const mask: Field = (sx, y, z) => {
  let d = join(egg(sx, y, z, [0, 1.63, 0.008], [0.085, 0.105, 0.102]), limb(sx, y, z, [0, 1.655, 0.106], [0, 1.6, 0.098], 0.022, 0.022), 0.03);
  d = join(d, limb(sx, y, z, [0, 1.56, 0.06], [0, 1.47, 0.085], 0.062, 0.018, 1.2), 0.03);
  d += crease(sx, y + Math.abs(sx) * 0.8, z, 70) * 0.0022;
  return within(within(d, y - 1.657 + Math.abs(sx) * 0.12, 0.003), -z - 0.01, 0.01);
};
const cap: Field = (sx, y, z) => {
  const dome = within(egg(sx, y, z, [0, 1.7, -0.002], [0.09, 0.098, 0.108]), 1.708 - y, 0.004);
  const lift = 1.716 - Math.pow(sx, 2) * 3.4 - Math.max(0, z - 0.09) * 0.16;
  return join(dome, Math.max(Math.hypot(sx / 0.082, (z - 0.09) / 0.095) * 0.08 - 0.08, Math.abs(y - lift) - 0.0035, 0.05 - z), 0.006);
};

/** His head and shoulders in one piece, cut off at the chest, for whoever wants him in stone. */
export const statue: Field = (x, y, z) => within(join(join(hoodie(x, y, z), mask(x, y, z), 0.004), Math.min(cap(x, y, z), face(x, y, z)), 0.004), Math.max(1.36 - y, Math.abs(x) - 0.21), 0.02);

/** Flat webbing, 4 cm wide, lying on the cloth. */
const strap = (x: number, y: number, z: number, a: P3, b: P3) => limb(a[0] + (x - a[0]) * 0.45, y, z, [a[0], a[1], a[2]], [a[0] + (b[0] - a[0]) * 0.45, b[1], b[2]], 0.0075, 0.0075);

const pack: Field = (sx, y, z) => {
  const x = Math.abs(sx);
  let d = box(sx, y, z, [0, 1.235, -0.225 + (1.45 - y) * -0.05], [0.142 + (1.3 - y) * 0.06, 0.205, 0.082], 0.06);
  d = join(d, box(sx, y, z, [0, 1.14, -0.325], [0.108, 0.092, 0.03], 0.028), 0.008);
  d += crease(sx * 1.2, y, z, 24) * 0.0035;
  d = join(d, limb(sx, y, z, [-0.025, 1.445, -0.16], [0.025, 1.445, -0.16], 0.009, 0.009), 0.006);
  const s = [[0.075, 1.435, -0.15], [0.092, 1.512, -0.045], [0.104, 1.455, 0.088], [0.116, 1.3, 0.118], [0.15, 1.13, 0.05], [0.14, 1.08, -0.13]] as P3[];
  for (let i = 0; i + 1 < s.length; i++) d = join(d, strap(x, y, z, s[i], s[i + 1]), 0.004);
  return d;
};

/** An action camera on his chest, on a harness that lies over the hoodie. */
const LENS: P3 = [0, 1.327, 0.168];
const harness: Field = (sx, y, z) => {
  const belt = Math.max(hoodie(sx, y, z) - 0.0055, Math.abs(y - 1.285 - 0.06 * clamp((z + 0.02) / 0.1)) - 0.015, Math.abs(sx) - 0.168);
  let d = join(belt, box(sx, y, z, [0, 1.332, 0.142], [0.038, 0.031, 0.016], 0.007), 0.005);
  d = join(d, limb(sx, y, z, [LENS[0] + 0.012, LENS[1] + 0.008, 0.15], [LENS[0] + 0.012, LENS[1] + 0.008, 0.164], 0.0155, 0.0155), 0.002);
  return d;
};
const lamp: Field = (sx, y, z) => egg(sx, y, z, [-0.024, 1.35, 0.158], [0.0048, 0.0048, 0.0048]);

/** Surface of a field as a closed mesh (naive surface nets), skipping empty blocks. */
export function skinOf(f: Field, min: P3, max: P3, h: number): { pos: Float32Array; nor: Float32Array; idx: Uint32Array } {
  const nx = Math.ceil((max[0] - min[0]) / h) + 1, ny = Math.ceil((max[1] - min[1]) / h) + 1, nz = Math.ceil((max[2] - min[2]) / h) + 1;
  const g = new Float32Array(nx * ny * nz).fill(1), B = 6, slack = B * h * 0.9 + 0.022, at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  for (let k0 = 0; k0 < nz; k0 += B) for (let j0 = 0; j0 < ny; j0 += B) for (let i0 = 0; i0 < nx; i0 += B) {
    const c = f(min[0] + (i0 + B / 2) * h, min[1] + (j0 + B / 2) * h, min[2] + (k0 + B / 2) * h), far = Math.abs(c) > slack;
    for (let k = k0; k < Math.min(nz, k0 + B); k++) for (let j = j0; j < Math.min(ny, j0 + B); j++) for (let i = i0; i < Math.min(nx, i0 + B); i++)
      g[at(i, j, k)] = far ? c : f(min[0] + i * h, min[1] + j * h, min[2] + k * h);
  }
  const pos: number[] = [], idx: number[] = [], id = new Int32Array(g.length).fill(-1), step = [1, nx, nx * ny];
  for (let k = 0; k + 1 < nz; k++) for (let j = 0; j + 1 < ny; j++) for (let i = 0; i + 1 < nx; i++) {
    const o = at(i, j, k);
    let n = 0, sx = 0, sy = 0, sz = 0;
    for (let a = 0; a < 3; a++) for (let e = 0; e < 4; e++) {
      const b = (a + 1) % 3, c = (a + 2) % 3, u = e & 1, w = e >> 1, p = o + step[b] * u + step[c] * w, v0 = g[p], v1 = g[p + step[a]];
      if (v0 < 0 === v1 < 0) continue;
      const q = [0, 0, 0]; q[a] = v0 / (v0 - v1); q[b] = u; q[c] = w;
      sx += q[0]; sy += q[1]; sz += q[2]; n++;
    }
    if (!n) continue;
    id[o] = pos.length / 3;
    pos.push(min[0] + (i + sx / n) * h, min[1] + (j + sy / n) * h, min[2] + (k + sz / n) * h);
  }
  for (let k = 1; k + 1 < nz; k++) for (let j = 1; j + 1 < ny; j++) for (let i = 1; i + 1 < nx; i++) {
    const o = at(i, j, k);
    for (let a = 0; a < 3; a++) {
      const inside = g[o] < 0;
      if (inside === g[o + step[a]] < 0) continue;
      const b = step[(a + 1) % 3], c = step[(a + 2) % 3], q = [id[o - b - c], id[o - c], id[o], id[o - b]];
      if (q.some((m) => m < 0)) continue;
      if (inside) idx.push(q[0], q[1], q[2], q[0], q[2], q[3]); else idx.push(q[0], q[2], q[1], q[0], q[3], q[2]);
    }
  }
  const nor = new Float32Array(pos.length), e = h * 0.6;
  for (let i = 0; i < pos.length; i += 3) {
    const [x, y, z] = [pos[i], pos[i + 1], pos[i + 2]];
    const a = f(x + e, y, z) - f(x - e, y, z), b = f(x, y + e, z) - f(x, y - e, z), c = f(x, y, z + e) - f(x, y, z - e), l = Math.hypot(a, b, c) || 1;
    nor.set([a / l, b / l, c / l], i);
  }
  return { pos: new Float32Array(pos), nor, idx: new Uint32Array(idx) };
}

const joint = (b: BoneName): P3 => {
  const side = b.endsWith('R') ? -1 : 1, k = ({ thigh: 'hip', shin: 'knee', foot: 'ankle', arm: 'shoulder', fore: 'elbow', hand: 'wrist' } as const)[b.slice(0, -1) as 'thigh'];
  if (!k) return REST[b as 'pelvis'];
  const [x, y, z] = REST[k]; return [x * side, y, z];
};
/** The line each bone runs along, for sharing out the cloth between bones. */
const SPAN: Partial<Record<string, P3>> = {
  pelvis: [0, 0.9, 0], spine: [0, 1.22, 0], chest: [0, 1.44, -0.01], head: [0, 1.75, 0], thigh: REST.knee, shin: REST.ankle, foot: [0.135, 0.03, 0.12], arm: REST.elbow, fore: REST.wrist, hand: [0.57, 0.9, 0.01],
};

interface Part { field: Field; min: P3; max: P3; h: number; bones: string[]; look: Look }
interface Look { glow?: number; color: number; roughness: number; cloth: number; metalness?: number }

const PARTS: Part[] = [
  { field: hoodie, min: [-0.6, 0.84, -0.24], max: [0.6, 1.86, 0.2], h: 0.0085, bones: ['pelvis', 'spine', 'chest', 'head', 'arm', 'fore'], look: { color: 0x5c1a14, roughness: 0.95, cloth: 1 } },
  { field: jeans, min: [-0.24, 0.05, -0.18], max: [0.24, 1.04, 0.16], h: 0.0085, bones: ['pelvis', 'thigh', 'shin'], look: { color: 0x1c283e, roughness: 0.92, cloth: 2 } },
  { field: upper, min: [-0.2, 0, -0.12], max: [0.2, 0.15, 0.22], h: 0.006, bones: ['foot'], look: { color: 0x17181b, roughness: 0.75, cloth: 0 } },
  { field: sole, min: [-0.2, -0.02, -0.12], max: [0.2, 0.06, 0.22], h: 0.006, bones: ['foot'], look: { color: 0x9b968a, roughness: 0.7, cloth: 0 } },
  { field: hand, min: [-0.63, 0.86, -0.07], max: [0.63, 1.05, 0.09], h: 0.005, bones: ['fore', 'hand'], look: { color: 0x8e5c42, roughness: 0.55, cloth: 0 } },
  { field: face, min: [-0.11, 1.42, -0.12], max: [0.11, 1.8, 0.15], h: 0.005, bones: ['head'], look: { color: 0x8e5c42, roughness: 0.5, cloth: 0 } },
  { field: eyes, min: [-0.06, 1.65, 0.05], max: [0.06, 1.7, 0.11], h: 0.0035, bones: ['head'], look: { color: 0x2a211c, roughness: 0.15, cloth: 0 } },
  { field: mask, min: [-0.12, 1.42, -0.04], max: [0.12, 1.7, 0.15], h: 0.005, bones: ['head'], look: { color: 0x14171c, roughness: 0.9, cloth: 1 } },
  { field: cap, min: [-0.11, 1.67, -0.13], max: [0.11, 1.82, 0.21], h: 0.004, bones: ['head'], look: { color: 0x15181d, roughness: 0.85, cloth: 1 } },
  { field: pack, min: [-0.23, 0.98, -0.41], max: [0.23, 1.56, 0.16], h: 0.0075, bones: ['pack', 'chest'], look: { color: 0x23261f, roughness: 0.8, cloth: 3 } },
  { field: harness, min: [-0.18, 1.24, -0.18], max: [0.18, 1.39, 0.2], h: 0.0055, bones: ['chest'], look: { color: 0x0e0f11, roughness: 0.5, cloth: 0 } },
  { field: lamp, min: [-0.034, 1.34, 0.148], max: [-0.014, 1.36, 0.168], h: 0.0025, bones: ['chest'], look: { color: 0x300000, roughness: 0.4, cloth: 0, glow: 0xff1408 } },
];

function geometry(p: Part): BufferGeometry {
  const { pos, nor, idx } = skinOf(p.field, p.min, p.max, p.h), n = pos.length / 3;
  const ids = new Uint8Array(n * 4), ws = new Float32Array(n * 4);
  const list = p.bones.flatMap((b) => (SPAN[b] && REST[b as 'pelvis'] ? [b] : b === 'pack' ? [b] : [`${b}L`, `${b}R`])) as BoneName[];
  for (let i = 0; i < n; i++) {
    const [x, y, z] = [pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]];
    const w = list.map((b) => {
      const s = b.endsWith('L') ? 1 : b.endsWith('R') ? -1 : 0;
      if (b === 'pack') return clamp((-0.06 - z) / 0.08);
      if (p.bones[0] === 'pack') return 1 - clamp((-0.06 - z) / 0.08);
      if (s && x * s < (b.startsWith('thigh') ? -0.03 : 0)) return 0;
      const e = SPAN[s ? b.slice(0, -1) : b]!, d = Math.max(0.02, limb(x, y, z, joint(b), s ? [e[0] * s, e[1], e[2]] : e, 0, 0) - (b === 'chest' || b === 'spine' || b === 'pelvis' ? 0.06 : 0));
      return Math.pow(d, -6);
    });
    const top = w.map((q, k) => [q, k]).sort((a, b) => b[0] - a[0]).slice(0, 4), sum = top.reduce((s, t) => s + t[0], 0) || 1;
    top.forEach(([q, k], e) => { ids[i * 4 + e] = BONES.indexOf(list[k]); ws[i * 4 + e] = q / sum; });
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3)); g.setAttribute('normal', new BufferAttribute(nor, 3));
  g.setAttribute('skinIndex', new BufferAttribute(ids, 4)); g.setAttribute('skinWeight', new BufferAttribute(ws, 4));
  g.setIndex(new BufferAttribute(idx, 1));
  return g;
}

/** Cloth grain drawn from the rest position, so it sticks to the figure however he moves. */
function material(l: Look): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ color: new Color(l.color), roughness: l.roughness, metalness: l.metalness ?? 0 });
  if (l.glow) { m.emissive.set(l.glow); m.emissiveIntensity = 5; }
  if (!l.cloth) return m;
  m.onBeforeCompile = (s: { vertexShader: string; fragmentShader: string; uniforms: Record<string, IUniform> }) => {
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vRest;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vRest;
      float rh(vec3 p) { p = fract(p * .3183 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      float rn(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
        return mix(mix(mix(rh(i), rh(i + vec3(1,0,0)), f.x), mix(rh(i + vec3(0,1,0)), rh(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(rh(i + vec3(0,0,1)), rh(i + vec3(1,0,1)), f.x), mix(rh(i + vec3(0,1,1)), rh(i + vec3(1,1,1)), f.x), f.y), f.z); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
      float px = length(fwidth(vRest)), blot = rn(vRest * 9.) * .6 + rn(vRest * 31.) * .4;
      float grain = mix(rn(vRest * vec3(900., 500., 900.)), .5, clamp(px * 700., 0., 1.));
      ${l.cloth === 2 ? `// Denim: worn pale on the thighs, knees and seat, dark along the seams.
      float knee = (vRest.y - .68) / .13, shin = (vRest.y - .5) / .05, worn = exp(-knee * knee) * smoothstep(-.02, .07, vRest.z) + .6 * exp(-shin * shin) * smoothstep(0., .06, vRest.z);
      float twill = mix(.5 + .5 * sin((vRest.x + vRest.y * 1.2 + vRest.z) * 2600.), .5, clamp(px * 1500., 0., 1.));
      diffuseColor.rgb *= .78 + .3 * blot + .22 * (twill - .5) + .2 * (grain - .5);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.12, .17, .25), clamp(worn, 0., 1.) * (.1 + .3 * blot));`
      : `diffuseColor.rgb *= .8 + .28 * blot + .3 * (grain - .5);`}
      ${l.cloth === 1 ? 'if (vRest.y < .952 && vRest.y > .88 && abs(vRest.x) < .22) diffuseColor.rgb *= .8 + .2 * mix(sin(atan(vRest.x, vRest.z) * 170.), 0., clamp(px * 300., 0., 1.));' : ''}`);
  };
  m.customProgramCacheKey = () => `runner-cloth-${l.cloth}`;
  return m;
}

/** The player's character: hooded, masked, with a bag for the junk. Follows a Runner's joints. */
export class Figure {
  readonly group = new Group();
  private bones = BONES.map(() => new Bone());
  /** The cap on his head, and the same cap once it has been knocked off. */
  private worn!: Mesh;
  private bag!: Mesh;
  /** The camera on his chest. */
  private readonly rig: Mesh[] = [];
  /** The bag once it is off his back. */
  private parcel = new Mesh();
  readonly hat = new Mesh();

  constructor() {
    const inverse = BONES.map((b) => { const [x, y, z] = joint(b); return new Matrix4().makeTranslation(-x, -y, -z); });
    const skeleton = new Skeleton(this.bones, inverse);
    this.group.add(...this.bones);
    for (const p of PARTS) {
      const m = new SkinnedMesh(geometry(p), material(p.look));
      m.castShadow = m.receiveShadow = true; m.frustumCulled = false;
      m.bind(skeleton, new Matrix4());
      m.bindMode = 'detached';
      m.bindMatrixInverse.identity();
      this.group.add(m);
      if (p.field === pack) { this.bag = m; this.parcel.geometry = m.geometry; this.parcel.material = m.material; }
      if (p.field === harness || p.field === lamp) this.rig.push(m);
      if (p.field === cap) { this.worn = m; this.hat.geometry = m.geometry; this.hat.material = m.material; }
    }
    this.hat.castShadow = true; this.hat.visible = false; this.hat.matrixAutoUpdate = false;
    this.parcel.castShadow = this.parcel.receiveShadow = true; this.parcel.visible = false; this.parcel.matrixAutoUpdate = false;
    this.group.add(this.hat, this.parcel);
  }

  /** Takes the cap off his head, to fly on its own, or puts it back. */
  set bareheaded(off: boolean) { this.worn.visible = !off; this.hat.visible = off; }

  /** Takes the bag off his back and puts it on the passenger seat of a car, or back on. */
  stow(car: Vehicle | null): void { this.ride = car; this.bag.visible = !car; this.parcel.visible = !!car; this.load(); }
  private ride: Vehicle | null = null;
  /** With or without the bag and the camera on his chest, for when he is at home. */
  set packed(on: boolean) { this.bag.visible = on; for (const m of this.rig) m.visible = on; }

  private load(): void {
    if (!this.ride) return;
    const [x, y, z] = this.ride.spec.seat;
    // The bag is modelled on his back: its middle is at 1.235, -0.24 and it is 41 cm tall.
    this.parcel.matrix.copy(this.ride.matrix).multiply(OFF.makeRotationX(-0.3).setPosition(-x, y + 0.15, z - 0.02)).multiply(OFF.makeTranslation(0, -1.235, 0.24));
  }

  /** Leaves out his head, for a camera that sits in it. */
  headless = false;

  /** Puts the loose cap where a head at `p`, turned by `q`, would wear it. It turns about its own middle, `rise` above that. */
  placeHat(p: Vector3, q: Quaternion, rise: number): void {
    const [x, y, z] = REST.head;
    this.hat.matrix.makeRotationFromQuaternion(q).setPosition(p.x, p.y + rise, p.z).multiply(OFF.makeTranslation(-x, -y - rise, -z));
  }

  follow(r: Runner): void {
    BONES.forEach((b, i) => { this.bones[i].position.copy(r.joints[b].p); this.bones[i].quaternion.copy(r.joints[b].q); });
    this.load();
    this.bones[HEAD].scale.setScalar(this.headless ? 1e-3 : 1);
  }

  /** Middle of the chest, for the camera. */
  chest(r: Runner, out: Vector3): Vector3 { return out.copy(r.joints.chest.p); }
}
const OFF = new Matrix4(), HEAD = BONES.indexOf('head');
