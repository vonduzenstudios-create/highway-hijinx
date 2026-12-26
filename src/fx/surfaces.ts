import { Vector3 } from 'three';
import { halfWidthAt, topline } from '../vehicles/shape';
import type { Vehicle } from '../vehicles/vehicle';
import { groundHeight, RAIL_X } from '../world/road';

const L = new Vector3();

/**
 * Cheap collisions for things too small for the physics engine: the ground, the median and the
 * rough outline of cars. Edits position and velocity in place.
 */
export class Surfaces {
  private cars: Vehicle[] = [];
  /** Where each of them is, x and z, and how far it reaches. */
  private spots = new Float64Array(3 * 64);
  /** Call once per frame with the cars worth testing. */
  use(cars: readonly Vehicle[], lo: Vector3, hi: Vector3): void {
    this.cars.length = 0;
    for (const v of cars) {
      const p = v.position, r = v.spec.length * 0.6;
      if (p.x + r > lo.x && p.x - r < hi.x && p.z + r > lo.z && p.z - r < hi.z && lo.y < v.spec.height + 1 + p.y && this.cars.length * 3 < this.spots.length) { this.spots.set([p.x, p.z, r], this.cars.length * 3); this.cars.push(v); }
    }
  }

  /** Returns 'ground', the car it touched, or null. `r` is the object's radius. */
  hit(p: Float32Array | number[], v: Float32Array | number[], k: number, r: number, bounce: number, grip: number): 'ground' | Vehicle | null {
    const x = p[k], y = p[k + 1], z = p[k + 2];
    const { spots, cars } = this;
    for (let i = 0; i < cars.length; i++) {
      const dx = x - spots[i * 3], dz = z - spots[i * 3 + 1], far = spots[i * 3 + 2] + r;
      if (dx > far || dx < -far || dz > far || dz < -far) continue;
      const c = cars[i], e = c.matrix.elements, dy = y - e[13], s = c.spec;
      const lz = dx * e[8] + dy * e[9] + dz * e[10];
      if (Math.abs(lz) > s.length / 2 + r) continue;
      const ly = dx * e[4] + dy * e[5] + dz * e[6];
      if (ly < s.clearance * 0.6 || ly > s.height + r) continue;
      const lx = dx * e[0] + dy * e[1] + dz * e[2], cz = Math.max(-s.length / 2, Math.min(s.length / 2, lz));
      const top = topline(s, cz) + 0.015, wide = halfWidthAt(s, cz, Math.min(ly, top));
      if (ly > top + r || Math.abs(lx) > wide + r) continue;
      // Leave by the nearest face.
      const up = top + r - ly, side = wide + r - Math.abs(lx), end = s.length / 2 + r - Math.abs(lz);
      if (up <= side && up <= end) { const h = topline(s, Math.min(s.length / 2, cz + 0.1)) - topline(s, Math.max(-s.length / 2, cz - 0.1)); L.set(0, 1, -h / 0.2).normalize(); }
      else if (side < end) L.set(Math.sign(lx) || 1, 0, 0); else L.set(0, 0, Math.sign(lz) || 1);
      const d = Math.min(up, side, end);
      const nx = L.x * e[0] + L.y * e[4] + L.z * e[8], ny = L.x * e[1] + L.y * e[5] + L.z * e[9], nz = L.x * e[2] + L.y * e[6] + L.z * e[10];
      p[k] += nx * d; p[k + 1] += ny * d; p[k + 2] += nz * d;
      let rx = v[k] - c.velocity.x, ry = v[k + 1] - c.velocity.y, rz = v[k + 2] - c.velocity.z;
      const vn = rx * nx + ry * ny + rz * nz;
      if (vn < 0) {
        const j = vn * (1 + (vn < -0.8 ? bounce : 0));
        rx -= nx * j; ry -= ny * j; rz -= nz * j;
        // Wind keeps loose bits moving on a fast car; they only cling to a slow one.
        const f = 1 - grip * (c.speed > 12 ? 0.35 : 1);
        v[k] = c.velocity.x + rx * f; v[k + 1] = c.velocity.y + ry * f; v[k + 2] = c.velocity.z + rz * f;
      }
      return c;
    }
    const g = groundHeight(x, z) + r;
    if (y < g) {
      p[k + 1] = g;
      const fall = v[k + 1];
      v[k + 1] = fall < -0.7 ? -fall * bounce : 0;
      const f = 1 - grip; v[k] *= f; v[k + 2] *= f;
      return 'ground';
    }
    // The concrete median, and the guard rails for anything low enough.
    if (y < 0.95 + r && Math.abs(x) < 0.14 + r + 0.16 * Math.max(0, 1 - y / 0.35)) { p[k] = Math.sign(x - v[k] * 0.02 || 1) * (0.14 + r + 0.16 * Math.max(0, 1 - y / 0.35)); v[k] *= -bounce; }
    else if (y > 0.4 && y < 0.78 && Math.abs(Math.abs(x) - RAIL_X) < 0.05 + r) v[k] *= -bounce;
    return null;
  }
}
