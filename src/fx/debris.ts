import {
  BufferAttribute, DynamicDrawUsage, IcosahedronGeometry, InstancedMesh, Matrix4, Quaternion, Vector3, Color, type BufferGeometry, type Material, type Object3D, type Scene,
} from 'three';
import type { Shard } from '../throwing/items';
import type { Vehicle } from '../vehicles/vehicle';
import type { Surfaces } from './surfaces';
import { send } from './upload';

const v3 = new Vector3(), M = new Matrix4(), Q = new Quaternion(), S = new Vector3(), col = new Color(), axis = new Vector3(), UP = new Vector3(0, 1, 0);

/** A lumpy little stone with flat faces, so light flickers off it as it turns. */
export function crumb(seed: number, squash: number): BufferGeometry {
  const g = new IcosahedronGeometry(0.62, 0), p = g.attributes.position as BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 0.72 + 0.5 * Math.abs(Math.sin(x * 12.9 + y * 78.2 + z * 37.7 + seed) * 43.7 % 1);
    p.setXYZ(i, x * k, y * k * squash, z * k * 0.9);
  }
  g.computeVertexNormals();
  return g;
}

/** Thousands of tiny solids sharing one shape: glass crumbs, chips, drops. */
export class Chunks {
  readonly mesh: InstancedMesh;
  private p: Float32Array; private v: Float32Array; private life: Float32Array; private size: Float32Array; private spin: Float32Array;
  private asleep: Uint8Array;
  private head = 0;
  private live = 0;
  readonly lo = new Vector3(); readonly hi = new Vector3();
  /** The stretch of road with anything lying on it, so that cars elsewhere need not look: x and z from, then to. */
  private spread = [Infinity, Infinity, -Infinity, -Infinity];
  /** Drops: called where one lands. */
  onLand?: (x: number, y: number, z: number, size: number, color: number, on: Vehicle | null) => void;
  private tint: Uint32Array;

  constructor(readonly cap: number, geometry: BufferGeometry, mat: Material, private bounce: number, private grip: number, private wet = false) {
    this.mesh = new InstancedMesh(geometry, mat, cap);
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false; this.mesh.castShadow = !wet; this.mesh.receiveShadow = true;
    this.p = new Float32Array(cap * 3); this.v = new Float32Array(cap * 3); this.spin = new Float32Array(cap * 2);
    this.life = new Float32Array(cap); this.size = new Float32Array(cap); this.asleep = new Uint8Array(cap); this.tint = new Uint32Array(cap);
    this.mesh.setColorAt(0, col.set(0xffffff));
    this.clear();
  }

  clear(): void {
    M.makeScale(0, 0, 0); this.life.fill(0); this.head = 0; this.live = 0; this.mesh.count = 0; this.spread = [Infinity, Infinity, -Infinity, -Infinity];
    for (let i = 0; i < this.cap; i++) this.mesh.setMatrixAt(i, M);
    send(this.mesh.instanceMatrix, 0, this.cap);
  }

  add(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, life: number, color: number, r: () => number): void {
    const i = this.head, k = i * 3; this.head = (i + 1) % this.cap;
    this.live = Math.max(this.live, i + 1); this.mesh.count = this.live;
    this.p[k] = x; this.p[k + 1] = y; this.p[k + 2] = z; this.v[k] = vx; this.v[k + 1] = vy; this.v[k + 2] = vz;
    this.size[i] = size; this.life[i] = life; this.asleep[i] = 0; this.spin[i * 2] = r() * 6; this.spin[i * 2 + 1] = (5 + r() * 25) * (r() < 0.5 ? -1 : 1);
    this.tint[i] = color; this.mesh.setColorAt(i, col.set(color)); send(this.mesh.instanceColor!, i, i + 1);
  }

  /** The stretch of road that awake pieces cover. False when all are still. */
  bounds(): boolean {
    this.lo.set(Infinity, Infinity, Infinity); this.hi.set(-Infinity, -Infinity, -Infinity);
    let any = false;
    for (let i = 0; i < this.live; i++) if (this.life[i] > 0 && !this.asleep[i]) { v3.fromArray(this.p, i * 3); this.lo.min(v3); this.hi.max(v3); any = true; }
    return any;
  }

  update(dt: number, on: Surfaces): void {
    let first = this.live, last = 0;
    const { p, v } = this;
    for (let i = 0; i < this.live; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      if (this.asleep[i] && this.life[i] > 0.4) continue;
      const k = i * 3, s = this.size[i];
      v[k + 1] -= 9.81 * dt;
      const air = 1 - Math.min(0.5, (0.004 / s) * dt * Math.sqrt(v[k] * v[k] + v[k + 1] * v[k + 1] + v[k + 2] * v[k + 2]) * 0.35);
      for (let a = 0; a < 3; a++) { v[k + a] *= air; p[k + a] += v[k + a] * dt; }
      const h = on.hit(p, v, k, s * 0.4, this.bounce, this.grip);
      if (h) {
        if (this.wet) { this.onLand?.(p[k], p[k + 1], p[k + 2], s, this.tint[i], h === 'ground' ? null : h); this.life[i] = 0; }
        this.spin[i * 2 + 1] *= 0.7;
        if (h === 'ground' && v[k] * v[k] + v[k + 1] * v[k + 1] + v[k + 2] * v[k + 2] < 0.04) {
          const b = this.spread;
          this.asleep[i] = 1;
          b[0] = Math.min(b[0], p[k]); b[1] = Math.min(b[1], p[k + 2]); b[2] = Math.max(b[2], p[k]); b[3] = Math.max(b[3], p[k + 2]);
        }
      }
      this.spin[i * 2] += this.spin[i * 2 + 1] * dt;
      const z = this.life[i] <= 0 ? 0 : s * Math.min(1, this.life[i] * 2.5);
      Q.setFromAxisAngle(axis.set(Math.sin(i), Math.cos(i * 2.3), Math.sin(i * 1.7)).normalize(), this.spin[i * 2]);
      M.compose(v3.fromArray(p, k), Q, S.setScalar(z));
      this.mesh.setMatrixAt(i, M);
      if (i < first) first = i;
      last = i + 1;
    }
    send(this.mesh.instanceMatrix, first, last);
  }

  /** Shoves loose bits lying near a passing or sliding car. */
  stir(x: number, z: number, reach: number, vx: number, vz: number, r: () => number): void {
    const b = this.spread;
    if (x < b[0] - reach || x > b[2] + reach || z < b[1] - reach || z > b[3] + reach) return;
    for (let i = 0; i < this.live; i++) {
      if (!this.asleep[i] || this.life[i] <= 0) continue;
      const k = i * 3, dx = this.p[k] - x, dz = this.p[k + 2] - z;
      if (dx * dx + dz * dz > reach * reach || this.p[k + 1] > 0.3) continue;
      this.asleep[i] = 0;
      this.v[k] = vx * (0.1 + r() * 0.25) + dx * 2 * r(); this.v[k + 1] = 0.4 + r() * 1.6; this.v[k + 2] = vz * (0.1 + r() * 0.25) + dz * 2 * r();
      this.spin[i * 2 + 1] = 20 * (r() - 0.5);
    }
  }
}

interface Live { o: Object3D; v: Float32Array; p: Float32Array; w: Vector3; r: number; flat: number; thin: Vector3; still: boolean; age: number }

/** Broken pieces with their own shape, too light to matter to a car. */
export class Shards {
  private list: Live[] = [];
  constructor(private scene: Scene, private cap = 140) {}
  add(s: Shard, r: () => number): void {
    if (this.list.length >= this.cap) this.scene.remove(this.list.shift()!.o);
    s.object.position.copy(s.position); s.object.quaternion.copy(s.quaternion);
    this.scene.add(s.object);
    const h = s.half, small = Math.min(h.x, h.y, h.z);
    this.list.push({
      o: s.object, p: new Float32Array(s.position.toArray()), v: new Float32Array(s.velocity.toArray()), r: Math.max(0.006, (h.x + h.y + h.z) / 3 * 0.75), flat: Math.max(0.004, small),
      w: new Vector3(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(26), still: false, age: 0,
      thin: new Vector3(+(small === h.x), +(small === h.y && small !== h.x), +(small === h.z && small !== h.x && small !== h.y)),
    });
  }
  clear(): void { for (const l of this.list) this.scene.remove(l.o); this.list.length = 0; }
  bounds(lo: Vector3, hi: Vector3): void { for (const l of this.list) if (!l.still) { lo.min(l.o.position); hi.max(l.o.position); } }
  update(dt: number, on: Surfaces): void {
    for (const l of this.list) {
      if (l.still) continue;
      l.age += dt; l.v[1] -= 9.81 * dt;
      for (let a = 0; a < 3; a++) l.p[a] += l.v[a] * dt;
      const speed = Math.hypot(l.v[0], l.v[1], l.v[2]), resting = speed < 1.2 && l.age > 0.4;
      const h = on.hit(l.p, l.v, 0, resting ? l.flat : l.r, 0.18, Math.min(0.9, dt * 8));
      if (h) {
        // Tumble follows the slide, and dies quickly once it lies flat.
        l.w.multiplyScalar(Math.exp(-dt * (resting ? 14 : 5)));
        if (resting) { // fall over onto the broad side
          axis.copy(l.thin).applyQuaternion(l.o.quaternion);
          if (axis.y < 0) axis.negate();
          l.w.add(axis.cross(UP).multiplyScalar(dt * 160));
        }
        if (h === 'ground' && speed < 0.25 && l.w.length() < 0.6) l.still = true;
      }
      const s = l.w.length();
      if (s > 0.01) l.o.quaternion.premultiply(Q.setFromAxisAngle(axis.copy(l.w).divideScalar(s), s * dt));
      l.o.position.fromArray(l.p);
    }
  }
}
