import {
  BufferAttribute, BufferGeometry, CanvasTexture, Color, DynamicDrawUsage, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, MeshPhysicalMaterial, MeshStandardMaterial,
  PlaneGeometry, Quaternion, RepeatWrapping, Vector3, type Scene,
} from 'three';
import type { Vehicle, Wheel } from '../vehicles/vehicle';
import { groundHeight } from '../world/road';
import { send } from './upload';

const M = new Matrix4(), Q = new Quaternion(), P = new Vector3(), S = new Vector3(), UP = new Vector3(0, 1, 0), n = new Vector3(), spin = new Quaternion(), col = new Color();

/** Four splash shapes in one picture: a fat middle, fingers and flung drops. */
function splashes(r: () => number): CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = 1024;
  const g = c.getContext('2d')!; g.fillStyle = '#fff';
  const blob = (x: number, y: number, s: number) => {
    g.beginPath();
    for (let i = 0; i <= 40; i++) { const a = (i / 40) * Math.PI * 2, k = s * (0.82 + 0.16 * Math.sin(a * 3 + s) + 0.1 * Math.sin(a * 7 + x)); g.lineTo(x + Math.cos(a) * k, y + Math.sin(a) * k); }
    g.fill();
  };
  for (let q = 0; q < 4; q++) {
    const X = 256 + (q % 2) * 512, Y = 256 + (q >> 1) * 512;
    blob(X, Y, 105 + r() * 25);
    for (let i = 0; i < 26; i++) {
      const a = r() * 6.28, d = 100 + r() * r() * 120, w = 4 + r() * 12;
      g.beginPath(); g.moveTo(X + Math.cos(a - 0.12) * 80, Y + Math.sin(a - 0.12) * 80); g.quadraticCurveTo(X + Math.cos(a) * d * 0.7, Y + Math.sin(a) * d * 0.7, X + Math.cos(a) * d, Y + Math.sin(a) * d);
      g.quadraticCurveTo(X + Math.cos(a) * d * 0.7, Y + Math.sin(a) * d * 0.7, X + Math.cos(a + 0.12) * 80, Y + Math.sin(a + 0.12) * 80); g.fill();
      blob(X + Math.cos(a) * d, Y + Math.sin(a) * d, w * 0.7);
    }
    for (let i = 0; i < 60; i++) { const a = r() * 6.28, d = 120 + r() * 118; blob(X + Math.cos(a) * d, Y + Math.sin(a) * d, 1 + r() * r() * 7); }
  }
  const t = new CanvasTexture(c); t.anisotropy = 8; return t;
}

/** Soft-edged dusting for powder. */
function dusting(r: () => number): CanvasTexture {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d')!;
  for (let q = 0; q < 4; q++) for (let i = 0; i < 700; i++) {
    const a = r() * 6.28, d = 118 * Math.pow(r(), 0.8), x = 128 + (q % 2) * 256 + Math.cos(a) * d * 0.95, y = 128 + (q >> 1) * 256 + Math.sin(a) * d * 0.95, s = 2 + r() * 20 * (1 - d / 135);
    const f = g.createRadialGradient(x, y, 0, x, y, s); f.addColorStop(0, `rgba(255,255,255,${0.25 + r() * 0.3})`); f.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = f; g.fillRect(x - s, y - s, s * 2, s * 2);
  }
  return new CanvasTexture(c);
}

/** Flat stains on the ground, one instanced quad each. */
class Stains {
  readonly mesh: InstancedMesh;
  private cell: InstancedBufferAttribute;
  private head = 0;
  private grown = new Map<number, { size: number; to: number; rate: number; m: Vector3; turn: number }>();
  constructor(private cap: number, map: CanvasTexture, wet: boolean, lift: number, private r: () => number) {
    const g = new PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.cell = new InstancedBufferAttribute(new Float32Array(cap * 2), 2); g.setAttribute('aCell', this.cell);
    const o = { map, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -3 - lift, polygonOffsetUnits: -3 - lift };
    const m = wet ? new MeshPhysicalMaterial({ ...o, roughness: 0.16, clearcoat: 0.6, clearcoatRoughness: 0.08 }) : new MeshStandardMaterial({ ...o, roughness: 0.95 });
    m.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aCell;')
        .replace('#include <uv_vertex>', '#include <uv_vertex>\nvMapUv = (uv + aCell) * .5;');
    };
    m.customProgramCacheKey = () => `stain${wet}`;
    this.mesh = new InstancedMesh(g, m, cap); this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.setColorAt(0, col.set(0)); this.mesh.receiveShadow = true; this.mesh.frustumCulled = false; this.mesh.count = 0; this.mesh.renderOrder = 1 + lift;
  }
  add(x: number, z: number, size: number, color: number, spreadTo = size, seconds = 1): void {
    const i = this.head; this.head = (i + 1) % this.cap; this.mesh.count = Math.max(this.mesh.count, i + 1);
    const at = new Vector3(x, groundHeight(x, z) + 0.009, z), turn = this.r() * 6.28;
    this.cell.setXY(i, Math.floor(this.r() * 2), Math.floor(this.r() * 2)); send(this.cell, i, i + 1);
    this.mesh.setColorAt(i, col.set(color)); send(this.mesh.instanceColor!, i, i + 1);
    this.place(i, at, size, turn);
    if (spreadTo > size) this.grown.set(i, { size, to: spreadTo, rate: 2.5 / seconds, m: at, turn }); else this.grown.delete(i);
  }
  private place(i: number, p: Vector3, size: number, turn: number): void {
    const h = 0.4; n.set(groundHeight(p.x - h, p.z) - groundHeight(p.x + h, p.z), 2 * h, groundHeight(p.x, p.z - h) - groundHeight(p.x, p.z + h)).normalize();
    M.compose(P.copy(p), Q.setFromUnitVectors(UP, n).multiply(spin.setFromAxisAngle(UP, turn)), S.set(size, 1, size));
    this.mesh.setMatrixAt(i, M); send(this.mesh.instanceMatrix, i, i + 1);
  }
  update(dt: number): void {
    for (const [i, g] of this.grown) { g.size += (g.to - g.size) * Math.min(1, dt * g.rate); this.place(i, g.m, g.size, g.turn); if (g.to - g.size < 0.01) this.grown.delete(i); }
  }
  clear(): void { this.mesh.count = this.head = 0; this.grown.clear(); }
}

const SEGMENTS = 2600;

/** Everything left on the tarmac: rubber, paint, juice, flour, oil. */
export class Marks {
  readonly wet: Stains; readonly dry: Stains;
  private skid: Mesh;
  private pos = new BufferAttribute(new Float32Array(SEGMENTS * 12), 3); private uv = new BufferAttribute(new Float32Array(SEGMENTS * 8), 2);
  private tone = new BufferAttribute(new Float32Array(SEGMENTS * 16), 4);
  private head = 0; private live = 0;
  private trails = new Map<Wheel, { x: number; z: number; lx: number; lz: number; rx: number; rz: number; dark: number; v: number }>();

  constructor(scene: Scene, r: () => number) {
    this.wet = new Stains(900, splashes(r), true, 1, r); this.dry = new Stains(160, dusting(r), false, 0, r);
    const g = new BufferGeometry(), ix = new Uint32Array(SEGMENTS * 6);
    for (let i = 0; i < SEGMENTS; i++) ix.set([0, 1, 2, 2, 1, 3].map((k) => i * 4 + k), i * 6);
    g.setIndex(new BufferAttribute(ix, 1));
    for (const a of [this.pos, this.uv, this.tone]) a.setUsage(DynamicDrawUsage);
    g.setAttribute('position', this.pos); g.setAttribute('uv', this.uv); g.setAttribute('color', this.tone);
    g.setAttribute('normal', new BufferAttribute(new Float32Array(SEGMENTS * 12).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
    g.setDrawRange(0, 0);
    // Tread leaves lengthwise stripes, denser at the shoulders.
    const c = document.createElement('canvas'); c.width = 64; c.height = 256;
    const x = c.getContext('2d')!, im = x.createImageData(64, 256), stripe = Float32Array.from({ length: 64 }, r);
    for (let j = 0; j < 256; j++) for (let i = 0; i < 64; i++) {
      const u = i / 63, rib = Math.abs(((u * 5) % 1) - 0.5) > 0.42 ? 0.35 : 1, edge = Math.min(1, Math.min(u, 1 - u) * 9), a = edge * rib * (0.62 + 0.25 * stripe[i] + 0.35 * (r() - 0.5));
      im.data.set([255, 255, 255, Math.max(0, Math.min(1, a)) * 255], (j * 64 + i) * 4);
    }
    x.putImageData(im, 0, 0);
    const map = new CanvasTexture(c); map.wrapT = RepeatWrapping; map.anisotropy = 8;
    this.skid = new Mesh(g, new MeshStandardMaterial({ map, vertexColors: true, transparent: true, depthWrite: false, roughness: 0.72, polygonOffset: true, polygonOffsetFactor: -2.5, polygonOffsetUnits: -2.5 }));
    this.skid.frustumCulled = false; this.skid.receiveShadow = true;
    scene.add(this.skid, this.dry.mesh, this.wet.mesh);
  }

  clear(): void { this.wet.clear(); this.dry.clear(); this.trails.clear(); this.head = this.live = 0; this.skid.geometry.setDrawRange(0, 0); }

  /** `grips` says where a sliding tyre leaves rubber: not on a wet or white road. */
  update(dt: number, cars: readonly Vehicle[], grips: (x: number, z: number) => boolean = () => true): void {
    this.wet.update(dt); this.dry.update(dt);
    let wrote = false;
    for (const v of cars) for (const w of v.wheels) {
      const rubbing = w.attached && w.slip > 2 && w.pos.y < v.spec.wheelRadius + 0.12 && grips(w.pos.x, w.pos.z);
      let t = this.trails.get(w);
      if (!rubbing) { if (t) this.trails.delete(w); continue; }
      const dark = Math.min(0.85, 0.12 + w.slip * 0.035) * Math.min(1, w.load / 3500);
      const half = 0.1, vx = v.velocity.x, vz = v.velocity.z, s = Math.hypot(vx, vz) || 1;
      // Sideways slides leave a wider smear.
      const wide = half * (1 + Math.abs((vx * v.forward.z - vz * v.forward.x) / s) * 1.3), px = (vz / s) * wide, pz = (-vx / s) * wide, X = w.pos.x, Z = w.pos.z;
      if (!t) { this.trails.set(w, { x: X, z: Z, lx: X + px, lz: Z + pz, rx: X - px, rz: Z - pz, dark: 0, v: 0 }); continue; }
      const d = Math.hypot(X - t.x, Z - t.z);
      if (d < 0.22) continue;
      if (d < 3) {
        const i = this.head * 4, nv = t.v + d * 0.8; this.head = (this.head + 1) % SEGMENTS; this.live = Math.max(this.live, this.head, this.live);
        if (this.head === 0) this.live = SEGMENTS;
        [[t.lx, t.lz, 0, t.v, t.dark], [t.rx, t.rz, 1, t.v, t.dark], [X + px, Z + pz, 0, nv, dark], [X - px, Z - pz, 1, nv, dark]].forEach(([x, z, a, b, k], q) => {
          this.pos.setXYZ(i + q, x, groundHeight(x, z) + 0.007, z); this.uv.setXY(i + q, a, b); this.tone.setXYZW(i + q, 0.012, 0.012, 0.013, k);
        });
        for (const a of [this.pos, this.uv, this.tone]) send(a, i, i + 4);
        t.v = nv; wrote = true;
      }
      Object.assign(t, { x: X, z: Z, lx: X + px, lz: Z + pz, rx: X - px, rz: Z - pz, dark });
    }
    if (wrote) this.skid.geometry.setDrawRange(0, this.live * 6);
    if (this.trails.size > 400) this.trails.clear();
  }
}
