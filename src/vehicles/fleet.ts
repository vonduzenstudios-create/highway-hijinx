import {
  BoxGeometry, Color, CylinderGeometry, DataTexture, Group, InstancedBufferAttribute, InstancedBufferGeometry,
  InstancedMesh, LatheGeometry, Matrix4, Mesh, MeshStandardMaterial, Quaternion, Vector2, Vector3, type BufferGeometry,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildBody, LODS, type BodyGeometry } from './bodyMesh';
import { DENTS, makeCarMaterials, makeNodeTexture, MAX_VEHICLES, PARTS_AT, ROW, SPLATS, STATE, type CarMaterials } from './carMaterial';
import { SPECS, type VehicleSpec } from './spec';
import { MAX_DENTS, MAX_SPLATS, type Vehicle } from './vehicle';

const PER_SPEC = 32;

interface Batch { geos: InstancedBufferGeometry[]; slot: InstancedBufferAttribute; color: InstancedBufferAttribute; meshes: Mesh[]; count: number }

/** Draws every car. Bodies are bent on the GPU from the physics nodes; wheels are plain instances. */
export class FleetRenderer {
  readonly group = new Group();
  private nodes: DataTexture = makeNodeTexture();
  private batches = new Map<string, Batch[]>();
  private free = Array.from({ length: MAX_VEHICLES }, (_, i) => MAX_VEHICLES - 1 - i);
  /** Tyres and rims, near and far. */
  private wheels: InstancedMesh[][] = [];
  private time = 0;
  /** Distances in metres past which the next plainer body is drawn. */
  steps = [42, 120];

  /** Makes the meshes. Not in the constructor, so tests can run traffic without a screen. */
  build(): void {
    for (const s of SPECS) {
      const m = makeCarMaterials(s, this.nodes);
      this.batches.set(s.id, LODS.map((_, lod) => this.batch(bodyFor(s, lod), m)));
    }
    const cap = MAX_VEHICLES * 4;
    const rubber = new MeshStandardMaterial({ color: 0x121213, roughness: 0.92 }), alloy = new MeshStandardMaterial({ color: 0xa9adb2, roughness: 0.32, metalness: 0.9 });
    const far = new CylinderGeometry(0.66, 0.66, 0.4, 12).rotateZ(-Math.PI / 2);
    this.wheels = [[tyreGeometry(), rimGeometry()], [tyreGeometry(14, true), far]].map(([t, r]) => [new InstancedMesh(t, rubber, cap), new InstancedMesh(r, alloy, cap)]);
    for (const m of this.wheels.flat()) { m.castShadow = m.receiveShadow = true; m.frustumCulled = false; this.group.add(m); }
  }

  get full(): boolean { return this.free.length === 0; }

  add(v: Vehicle): void { v.slot = this.free.pop() ?? -1; }
  remove(v: Vehicle): void { if (v.slot >= 0) this.free.push(v.slot); v.slot = -1; }

  private batch(src: BodyGeometry, m: CarMaterials): Batch {
    const slot = new InstancedBufferAttribute(new Float32Array(PER_SPEC), 1);
    const color = new InstancedBufferAttribute(new Float32Array(PER_SPEC * 3), 3);
    const geos = [src.shell, src.glass].map((b) => {
      const g = new InstancedBufferGeometry();
      g.setIndex(b.index);
      for (const k of Object.keys(b.attributes)) g.setAttribute(k, b.attributes[k]);
      g.setAttribute('aSlot', slot); g.setAttribute('aColor', color);
      g.instanceCount = 0;
      return g;
    });
    const shell = new Mesh(geos[0], m.shell), glass = new Mesh(geos[1], m.glass);
    shell.castShadow = shell.receiveShadow = true;
    shell.customDepthMaterial = m.depth;
    shell.frustumCulled = glass.frustumCulled = false;
    glass.renderOrder = 5;
    this.group.add(shell, glass);
    return { geos, slot, color, meshes: [shell, glass], count: 0 };
  }

  update(vehicles: readonly Vehicle[], dt: number, eye: Vector3): void {
    this.time += dt;
    const blink = this.time % 0.7 < 0.38 ? 1 : 0;
    const d = this.nodes.image.data as unknown as Float32Array;
    for (const l of this.batches.values()) for (const b of l) b.count = 0;
    const turned = [0, 0];
    for (const v of vehicles) {
      if (v.slot < 0) continue;
      const row = v.slot * ROW * 4, x = v.body.x, soft = !v.driven;
      if (soft) for (let i = 0, k = 0; i < v.body.n; i++) { const o = row + i * 4; d[o] = x[k++]; d[o + 1] = x[k++]; d[o + 2] = x[k++]; }
      const o = row + STATE * 4, c = v.controls, lit = v.damage > 0.75 || v.soot > 0.3 ? 0 : 1;
      d[o] = c.brake > 0.05 ? lit : 0;
      d[o + 1] = c.hazards ? blink * lit : 0; d[o + 2] = d[o + 1]; d[o + 3] = 0.6 * lit;
      d[o + 4] = v.crackedGlass; d[o + 5] = v.brokenGlass; d[o + 6] = Math.min(MAX_DENTS, v.dents.length); d[o + 7] = v.brokenLamps;
      v.position.toArray(d, o + 8); d[o + 11] = soft ? 1 : 0;
      q0.setFromRotationMatrix(v.matrix).toArray(d, o + 12);
      d[o + 16] = v.soot; d[o + 17] = v.dirt; d[o + 18] = v.plate; d[o + 19] = Math.min(MAX_SPLATS, v.splats.length);
      v.glassHit.toArray(d, o + 20); d[o + 23] = v.glassHole;
      v.dents.forEach((e, i) => {
        if (i >= MAX_DENTS) return;
        const q = row + (DENTS + i * 2) * 4;
        d[q] = e.x; d[q + 1] = e.y; d[q + 2] = e.z; d[q + 3] = e.radius;
        d[q + 4] = e.dx * e.depth; d[q + 5] = e.dy * e.depth; d[q + 6] = e.dz * e.depth;
      });
      v.splats.forEach((e, i) => {
        if (i >= MAX_SPLATS) return;
        const q = row + (SPLATS + i * 2) * 4;
        d[q] = e.x; d[q + 1] = e.y; d[q + 2] = e.z; d[q + 3] = e.radius;
        C.set(e.color).toArray(d, q + 4); d[q + 7] = e.wet;
      });
      v.parts.forEach((p, i) => {
        const q = row + (PARTS_AT + i * 2) * 4;
        p.pivot.toArray(d, q); d[q + 3] = p.angle; p.axis.toArray(d, q + 4); d[q + 7] = p.state === 'gone' ? -1 : p.buckle;
      });
      const away = v.position.distanceTo(eye), l = this.batches.get(v.spec.id)!;
      let lod = this.steps.filter((m) => away > m).length;
      while (lod > 0 && l[lod].count >= PER_SPEC) lod--;
      while (lod < l.length - 1 && l[lod].count >= PER_SPEC) lod++;
      const b = l[lod], far = away > this.steps[0] * 1.5 ? 1 : 0;
      if (b.count >= PER_SPEC) continue;
      b.slot.array[b.count] = v.slot;
      v.color.toArray(b.color.array, b.count++ * 3);
      for (const wh of v.wheels) {
        if (!wh.attached) continue;
        wheelMatrix(v, wh.x > 0, wh.steered ? v.controls.steer : 0, wh.spin, wh.pos, M);
        for (const m of this.wheels[far]) m.setMatrixAt(turned[far], M);
        turned[far]++;
      }
    }
    this.wheels.forEach((l, i) => { for (const m of l) { m.count = turned[i]; m.instanceMatrix.needsUpdate = true; } });
    for (const l of this.batches.values()) for (const b of l) {
      for (const g of b.geos) g.instanceCount = b.count;
      for (const m of b.meshes) m.visible = b.count > 0;
      b.slot.needsUpdate = b.color.needsUpdate = true;
    }
    this.nodes.needsUpdate = true;
  }
}

const bodies = new Map<string, BodyGeometry>();
/** Body meshes, built once and shared with panels that tear off. */
export function bodyFor(s: VehicleSpec, lod: number): BodyGeometry {
  const k = s.id + lod;
  let b = bodies.get(k);
  if (!b) bodies.set(k, (b = buildBody(s, LODS[lod])));
  return b;
}

const C = new Color(), M = new Matrix4(), q0 = new Quaternion(), q1 = new Quaternion(), Y = new Vector3(0, 1, 0), X = new Vector3(1, 0, 0), S = new Vector3();

/** Wheel model has its axle along x, outer face toward +x, radius 1. */
export function wheelMatrix(v: Vehicle, left: boolean, steer: number, spin: number, pos: Vector3, out: Matrix4): Matrix4 {
  q0.setFromRotationMatrix(v.matrix).multiply(q1.setFromAxisAngle(Y, steer + (left ? 0 : Math.PI)));
  q0.multiply(q1.setFromAxisAngle(X, left ? spin : -spin));
  return out.compose(pos, q0, S.setScalar(v.spec.wheelRadius));
}

export function tyreGeometry(sides = 36, plain = false): BufferGeometry {
  const p = plain ? [[0.66, -0.3], [0.95, -0.33], [1, 0], [0.95, 0.33], [0.66, 0.3]]
    : [[0.66, -0.3], [0.9, -0.33], [0.975, -0.29], [1, -0.22], [1, -0.1], [0.985, -0.09], [0.985, -0.07], [1, -0.06], [1, 0.06],
      [0.985, 0.07], [0.985, 0.09], [1, 0.1], [1, 0.22], [0.975, 0.29], [0.9, 0.33], [0.66, 0.3]];
  return new LatheGeometry(p.map(([r, y]) => new Vector2(r, y)), sides).rotateZ(-Math.PI / 2);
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

