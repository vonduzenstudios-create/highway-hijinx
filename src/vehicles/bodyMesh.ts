import { BufferAttribute, BufferGeometry } from 'three';
import { latticeCoords, latticeFor } from './lattice';
import { planHalfWidth, topline, type VehicleSpec } from './spec';

/** What a triangle is made of. The shader reads this from the aPart attribute. */
export const Part = { shell: 0, interior: 1, underside: 2, seat: 3 } as const;

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;

/** Control points of the left half of a cross-section, sill to roof centre, as [x, y]. */
function section(s: VehicleSpec, z: number): number[][] {
  const w = planHalfWidth(s, z), top = topline(s, z), y0 = s.clearance;
  const belt = Math.min(s.beltY, top - 0.035);
  const k = Math.max(0, Math.min(1, (top - belt - 0.035) / (s.height - s.beltY)));
  const lean = s.id === 'van' ? 0.12 : 0.27;
  return [
    [w * 0.9, y0], [w * 0.975, y0 + 0.1], [w, lerp(y0, belt, 0.55)], [w * 0.985, belt - 0.07],
    [w * 0.955, belt], [w * lerp(0.84, 1 - lean * 0.75, k), lerp(belt, top, lerp(0.75, 0.72, k))],
    [w * lerp(0.6, 0.9 - lean, k), top - lerp(0.004, 0.035, k)], [w * lerp(0.3, 0.36, k), top + 0.014], [0, top + 0.022],
  ];
}

function spline(p: number[][], t: number): [number, number] {
  const n = p.length - 1, u = Math.min(t * n, n - 1e-6), i = Math.floor(u), f = u - i;
  const a = p[Math.max(0, i - 1)], b = p[i], c = p[i + 1], d = p[Math.min(n, i + 2)];
  const q = (k: number) => 0.5 * (2 * b[k] + (c[k] - a[k]) * f + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * f * f +
    (3 * b[k] - a[k] - 3 * c[k] + d[k]) * f * f * f);
  return [q(0), q(1)];
}

/**
 * Builds the car body from its proportions: a skin lofted along the length, plus seats, dash
 * and floor. Door gaps, lights and glass edges are drawn by the shader, so they stay crisp.
 */
export function buildBodyGeometry(s: VehicleSpec): BufferGeometry {
  const pos: number[] = [], part: number[] = [], idx: number[] = [];
  const HALF = 24, RING = HALF * 2 + 1, hl = s.length / 2, round = 0.3;

  // Dense near the ends and at silhouette corners, where crumpling and curvature show most.
  const zs: number[] = [];
  const steps = Math.round(s.length / 0.075);
  for (let i = 0; i <= steps; i++) zs.push(lerp(-hl + round, hl - round, i / steps));
  for (const c of [s.cowl, s.roofFront, s.roofRear, s.deck]) {
    let b = 1;
    for (let i = 1; i < zs.length - 1; i++) if (Math.abs(zs[i] - c) < Math.abs(zs[b] - c)) b = i;
    zs[b] = c;
  }
  const END = 7, CAP = 6;
  const rings: { z: number; sx: number; sy: number }[] = [];
  const end = (dir: number) => {
    const out: { z: number; sx: number; sy: number }[] = [];
    for (let i = 1; i <= END; i++) {
      const a = (i / END) * (Math.PI / 2), q = 1 - Math.cos(a);
      out.push({ z: dir * (hl - round + Math.sin(a) * round), sx: 1 - q * 0.2, sy: 1 - q * 0.3 });
    }
    for (let i = 1; i <= CAP; i++) {
      const f = 1 - i / CAP;
      out.push({ z: dir * (hl + 0.012 * (1 - f * f)), sx: 0.8 * Math.max(f, 0.001), sy: 0.7 * Math.max(f, 0.001) });
    }
    return out;
  };
  rings.push(...end(-1).reverse(), ...zs.map((z) => ({ z, sx: 1, sy: 1 })), ...end(1));
  for (const r of rings) {
    const zc = Math.max(-hl + round * 0.4, Math.min(hl - round * 0.4, r.z));
    const sec = section(s, zc), mid = lerp(s.clearance, topline(s, zc), 0.45);
    for (let i = 0; i < RING; i++) {
      const side = i <= HALF ? 1 : -1, t = i <= HALF ? i / HALF : (2 * HALF - i) / HALF;
      const [x, y] = spline(sec, t);
      pos.push(side * x * r.sx, mid + (y - mid) * r.sy, r.z);
      part.push(Part.shell);
    }
  }
  for (let r = 0; r + 1 < rings.length; r++) for (let i = 0; i + 1 < RING; i++) {
    const a = r * RING + i, b = a + 1, c = a + RING, d = c + 1;
    idx.push(a, b, c, b, d, c);
  }
  // Close the bottom so the bumpers have an underside.
  for (let r = 0; r + 1 < rings.length; r++) {
    const a = r * RING, b = a + RING - 1, c = a + RING, d = c + RING - 1;
    idx.push(a, c, b, b, c, d);
  }

  const box = (cx: number, cy: number, cz: number, w: number, h: number, l: number, p: number, tilt = 0) => {
    const face = (o: number[], u: number[], v: number[], nu: number, nv: number) => {
      const base = pos.length / 3;
      for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
        const q = [0, 1, 2].map((k) => o[k] + (u[k] * i) / nu + (v[k] * j) / nv);
        pos.push(cx + q[0], cy + q[1], cz + q[2] - q[1] * tilt);
        part.push(p);
      }
      for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) {
        const a = base + j * (nu + 1) + i;
        idx.push(a, a + 1, a + nu + 2, a, a + nu + 2, a + nu + 1);
      }
    };
    const X = w / 2, Y = h / 2, Z = l / 2, nx = Math.ceil(w / 0.5), ny = Math.ceil(h / 0.5), nz = Math.ceil(l / 0.5);
    face([-X, -Y, Z], [w, 0, 0], [0, h, 0], nx, ny); face([X, -Y, -Z], [-w, 0, 0], [0, h, 0], nx, ny);
    face([X, -Y, Z], [0, 0, -l], [0, h, 0], nz, ny); face([-X, -Y, -Z], [0, 0, l], [0, h, 0], nz, ny);
    face([-X, Y, Z], [w, 0, 0], [0, 0, -l], nx, nz); face([-X, -Y, -Z], [w, 0, 0], [0, 0, l], nx, nz);
  };
  const [sx, sy, sz] = s.seat;
  // Pan under the car, narrow enough to leave the wheels room.
  box(0, s.clearance + 0.1, 0, s.width - 0.66, 0.14, s.length - 0.35, Part.underside);
  // Dark block that hides the empty engine bay and boot through the wheel arches.
  box(0, (s.clearance + s.noseY) / 2, s.frontAxle, s.width - 0.62, s.noseY - s.clearance - 0.16, 0.9, Part.underside);
  box(0, (s.clearance + s.tailY) / 2, s.rearAxle, s.width - 0.62, s.tailY - s.clearance - 0.2, 0.9, Part.underside);
  for (const side of [1, -1]) {
    box(side * sx, sy, sz, 0.5, 0.16, 0.52, Part.seat);
    box(side * sx, sy + 0.36, sz - 0.31, 0.48, 0.62, 0.13, Part.seat, 0.22);
    box(side * sx, sy + 0.76, sz - 0.42, 0.24, 0.16, 0.09, Part.seat, 0.22);
  }
  if (s.id !== 'van' && s.id !== 'pickup') {
    box(0, sy, sz - 0.92, 1.25, 0.18, 0.5, Part.seat);
    box(0, sy + 0.32, sz - 1.2, 1.25, 0.5, 0.13, Part.seat, 0.25);
  }
  box(0, s.beltY - 0.12, s.cowl - 0.2, s.width - 0.34, 0.24, 0.36, Part.interior);

  const g = new BufferGeometry();
  const P = new Float32Array(pos), L = new Float32Array(pos.length), lat = latticeFor(s), o = [0, 0, 0];
  for (let i = 0; i < pos.length; i += 3) {
    latticeCoords(lat, pos[i], pos[i + 1], pos[i + 2], o);
    L[i] = o[0]; L[i + 1] = o[1]; L[i + 2] = o[2];
  }
  g.setAttribute('position', new BufferAttribute(P, 3));
  g.setAttribute('aLatt', new BufferAttribute(L, 3));
  g.setAttribute('aPart', new BufferAttribute(new Float32Array(part), 1));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
