import {
  BoxGeometry, CylinderGeometry, DataTexture, Group, InstancedBufferAttribute, InstancedBufferGeometry,
  InstancedMesh, LatheGeometry, Matrix4, Mesh, MeshStandardMaterial, Quaternion, Vector2, Vector3, type BufferGeometry,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildBodyGeometry } from './bodyMesh';
import { DENTS, makeCarMaterials, makeNodeTexture, MAX_VEHICLES, ROW, STATE } from './carMaterial';
import { SPECS, type VehicleSpec } from './spec';
import { MAX_DENTS, type Vehicle } from './vehicle';

const PER_SPEC = 32;

interface Batch { geos: InstancedBufferGeometry; slot: InstancedBufferAttribute; color: InstancedBufferAttribute }

/** Draws every car. Bodies are bent on the GPU from the physics nodes; wheels are plain instances. */
export class FleetRenderer {
  readonly group = new Group();
  private nodes: DataTexture = makeNodeTexture();
  private batches = new Map<string, Batch>();
  private free = Array.from({ length: MAX_VEHICLES }, (_, i) => MAX_VEHICLES - 1 - i);
  private tyres: InstancedMesh;
  private rims: InstancedMesh;
  private time = 0;

  constructor() {
    for (const s of SPECS) this.batches.set(s.id, this.batch(s));
    const cap = MAX_VEHICLES * 4;
    this.tyres = new InstancedMesh(tyreGeometry(), new MeshStandardMaterial({ color: 0x121213, roughness: 0.92 }), cap);
    this.rims = new InstancedMesh(rimGeometry(), new MeshStandardMaterial({ color: 0xa9adb2, roughness: 0.32, metalness: 0.9 }), cap);
    for (const m of [this.tyres, this.rims]) { m.castShadow = m.receiveShadow = true; m.frustumCulled = false; this.group.add(m); }
  }

  get full(): boolean { return this.free.length === 0; }

  add(v: Vehicle): void { v.slot = this.free.pop() ?? -1; }
  remove(v: Vehicle): void { if (v.slot >= 0) this.free.push(v.slot); v.slot = -1; }

  private batch(s: VehicleSpec): Batch {
    const src = buildBodyGeometry(s), g = new InstancedBufferGeometry();
    g.setIndex(src.index);
    for (const k of Object.keys(src.attributes)) g.setAttribute(k, src.attributes[k]);
    const slot = new InstancedBufferAttribute(new Float32Array(PER_SPEC), 1);
    const color = new InstancedBufferAttribute(new Float32Array(PER_SPEC * 3), 3);
    g.setAttribute('aSlot', slot); g.setAttribute('aColor', color);
    g.instanceCount = 0;
    const m = makeCarMaterials(s, this.nodes);
    const shell = new Mesh(g, m.shell), glass = new Mesh(g, m.glass);
    shell.castShadow = shell.receiveShadow = true;
    shell.customDepthMaterial = m.depth;
    shell.frustumCulled = glass.frustumCulled = false;
    glass.renderOrder = 5;
    this.group.add(shell, glass);
    return { geos: g, slot, color };
  }

  update(vehicles: readonly Vehicle[], dt: number): void {
    this.time += dt;
    const blink = this.time % 0.7 < 0.38 ? 1 : 0;
    const d = this.nodes.image.data as unknown as Float32Array;
    const counts = new Map<string, number>();
    let w = 0;
    for (const v of vehicles) {
      if (v.slot < 0) continue;
      const row = v.slot * ROW * 4, x = v.body.x;
      for (let i = 0, k = 0; i < v.body.n; i++) { const o = row + i * 4; d[o] = x[k++]; d[o + 1] = x[k++]; d[o + 2] = x[k++]; }
      const o = row + STATE * 4, c = v.controls;
      d[o] = c.brake > 0.05 ? 1 : 0;
      d[o + 1] = c.hazards ? blink : 0; d[o + 2] = c.hazards ? blink : 0; d[o + 3] = v.damage > 0.75 ? 0 : 0.6;
      d[o + 4] = v.crackedGlass; d[o + 5] = v.brokenGlass; d[o + 6] = Math.min(MAX_DENTS, v.dents.length); d[o + 7] = v.brokenLamps;
      v.dents.forEach((e, i) => {
        if (i >= MAX_DENTS) return;
        const q = row + (DENTS + i * 2) * 4;
        d[q] = e.x; d[q + 1] = e.y; d[q + 2] = e.z; d[q + 3] = e.radius;
        d[q + 4] = e.dx * e.depth; d[q + 5] = e.dy * e.depth; d[q + 6] = e.dz * e.depth;
      });
      const b = this.batches.get(v.spec.id)!, n = counts.get(v.spec.id) ?? 0;
      if (n >= PER_SPEC) continue;
      b.slot.array[n] = v.slot;
      v.color.toArray(b.color.array, n * 3);
      counts.set(v.spec.id, n + 1);
      for (const wh of v.wheels) {
        if (!wh.attached) continue;
        wheelMatrix(v, wh.x > 0, wh.steered ? v.controls.steer : 0, wh.spin, wh.pos, M);
        this.tyres.setMatrixAt(w, M); this.rims.setMatrixAt(w, M); w++;
      }
    }
    this.tyres.count = this.rims.count = w;
    this.tyres.instanceMatrix.needsUpdate = this.rims.instanceMatrix.needsUpdate = true;
    for (const [id, b] of this.batches) {
      b.geos.instanceCount = counts.get(id) ?? 0;
      b.slot.needsUpdate = b.color.needsUpdate = true;
    }
    this.nodes.needsUpdate = true;
  }
}

const M = new Matrix4(), q0 = new Quaternion(), q1 = new Quaternion(), Y = new Vector3(0, 1, 0), X = new Vector3(1, 0, 0), S = new Vector3();

/** Wheel model has its axle along x, outer face toward +x, radius 1. */
export function wheelMatrix(v: Vehicle, left: boolean, steer: number, spin: number, pos: Vector3, out: Matrix4): Matrix4 {
  q0.setFromRotationMatrix(v.matrix).multiply(q1.setFromAxisAngle(Y, steer + (left ? 0 : Math.PI)));
  q0.multiply(q1.setFromAxisAngle(X, left ? spin : -spin));
  return out.compose(pos, q0, S.setScalar(v.spec.wheelRadius));
}

export function tyreGeometry(): BufferGeometry {
  const p = [[0.66, -0.3], [0.9, -0.33], [0.975, -0.29], [1, -0.22], [1, -0.1], [0.985, -0.09], [0.985, -0.07], [1, -0.06], [1, 0.06],
    [0.985, 0.07], [0.985, 0.09], [1, 0.1], [1, 0.22], [0.975, 0.29], [0.9, 0.33], [0.66, 0.3]];
  return new LatheGeometry(p.map(([r, y]) => new Vector2(r, y)), 36).rotateZ(-Math.PI / 2);
}

export function rimGeometry(): BufferGeometry {
  const parts: BufferGeometry[] = [
    new LatheGeometry([[0.6, -0.28], [0.6, 0.2], [0.68, 0.3], [0.7, 0.3], [0.67, 0.2], [0.67, -0.3]].map(([r, y]) => new Vector2(r, y)), 36),
    new CylinderGeometry(0.15, 0.19, 0.1, 20).translate(0, 0.2, 0),
    new CylinderGeometry(0.45, 0.45, 0.04, 28).translate(0, 0.02, 0),
  ];
  for (let i = 0; i < 5; i++) for (const off of [-0.16, 0.16])
    parts.push(new BoxGeometry(0.09, 0.07, 0.56).translate(0, 0.19, 0.37).rotateY((i * Math.PI * 2) / 5 + off));
  return mergeGeometries(parts.map((g) => { const n = g.toNonIndexed(); n.deleteAttribute('uv'); return n; }))!.rotateZ(-Math.PI / 2);
}

