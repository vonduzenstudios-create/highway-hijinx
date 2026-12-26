import {
  BoxGeometry, Color, CylinderGeometry, DataTexture, DoubleSide, DynamicDrawUsage, Frustum, Group, InstancedBufferGeometry, InstancedInterleavedBuffer, InstancedMesh, InterleavedBufferAttribute,
  LatheGeometry, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, PerspectiveCamera, Quaternion, Sphere, Vector2, Vector3, type BufferGeometry, type Camera, type Scene,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildBody, buildShade, LODS, type BodyGeometry } from './bodyMesh';
import { quality } from '../graphics/quality';
import { canSimplify } from '../graphics/simple';
import { AIR, air } from '../weather/air';
import { DENTS, makeCarMaterials, makeNodeTexture, MAX_VEHICLES, PARTS_AT, ROW, SPLATS, STATE, type CarMaterials } from './carMaterial';
import { shiftX, shiftY } from '../world/bend';
import { fitted, fittedShade, strobe } from './policeCar';
import { buildBig } from './big';
import { topline } from './shape';
import { HEAVY, lookOf, POLICE, SPECS, type VehicleSpec } from './spec';
import { MAX_DENTS, MAX_SPLATS, type Vehicle } from './vehicle';

/** Cars drawn in full detail at once, at most. */
const CLOSE_UPS = 3;
/** Most wheels of one kind in one picture. */
const WHEELS = MAX_VEHICLES * 6;
/** Where the tyres of a wheel stand, in wheel radii from its middle: one, or two side by side. */
const ONLY = [0], TWIN = [0.33, -0.33];
/** Metres beyond which a car casts no shadow. */
const SHADE_REACH = 130;

/** Per-car numbers of one batch. Damaged cars look the rest up in the node texture by slot. */
const FIELDS = { aAt: 3, aSlot: 1, aTurn: 4, aLamps: 4, aRun: 4, aColor: 3 } as const;
const STRIDE = Object.values(FIELDS).reduce<number>((a, b) => a + b, 0);
interface Batch { geos: InstancedBufferGeometry[]; meshes: Mesh[]; /** All numbers of one car side by side, so that a batch goes to the card in one piece. */ data: InstancedInterleavedBuffer; count: number }
interface Look { bodies: Batch[]; shade: Batch }

/** Is there anything to see on this car that a new one would not have? */
function worn(v: Vehicle): boolean {
  if (!v.driven || v.dents.length || v.splats.length || v.crackedGlass || v.brokenGlass || v.brokenLamps || v.soot || v.fire) return true;
  for (const p of v.parts) if (p.state !== 'fixed' || p.angle) return true;
  return false;
}

/**
 * Draws every car. Cars nothing has happened to are moved as a whole; the others are bent on the GPU from the
 * physics nodes. Which mesh each car gets is decided when the picture is drawn, for the camera that draws it.
 */
export class FleetRenderer {
  readonly group = new Group();
  /** The car whose windscreen the camera looks through, while something falls on it. */
  within: Vehicle | null = null;
  /** While true every model is drawn both whole and damaged, to get all of that ready. */
  rehearsing = false;
  private worn(v: Vehicle): boolean { return v === this.within || worn(v); }
  private nodes: DataTexture = makeNodeTexture();
  private looks = new Map<string, { clean: Look; worn: Look }>();
  private all: Batch[] = [];
  private free = Array.from({ length: MAX_VEHICLES }, (_, i) => MAX_VEHICLES - 1 - i);
  /** Tyres and rims near by, the same far away, the shadow of a wheel, and near by again, for trucks. */
  private wheels: InstancedMesh[][] = [];
  private cars: Vehicle[] = [];
  private time = 0;
  /** Distances in metres past which the next plainer body is drawn, for a lens as wide as the player's. */
  steps = [12, 38, 80];

  /** Makes the meshes. Not in the constructor, so tests can run traffic without a screen. */
  build(scene: Scene): void {
    for (const s of [...SPECS, POLICE, ...HEAVY]) {
      const m = makeCarMaterials(s, this.nodes), shade = s.look ? fittedShade(buildShade(s), s) : HEAVY.includes(s) ? buildShade(s, buildBig(s, 3).shell) : buildShade(s);
      const look = (k: 'clean' | 'worn'): Look => ({
        bodies: LODS.map((_, lod) => { const b = bodyFor(s, lod); return this.batch([b.shell, b.glass], m[k], k === 'clean' ? [0, b.covered] : [b.belly, Infinity]); }), shade: this.batch([shade], m[k]),
      });
      topline(s, 0); // makes the outline that flying splinters bounce off, or the first of them would wait for it
      this.looks.set(lookOf(s), { clean: look('clean'), worn: look('worn') });
    }
    const rubber = canSimplify(new MeshStandardMaterial({ color: 0x121213, roughness: 0.92 })), alloy = canSimplify(new MeshStandardMaterial({ color: 0xa9adb2, roughness: 0.32, metalness: 0.9 }));
    const wheel = (g: BufferGeometry, m: MeshStandardMaterial) => { const w = new InstancedMesh(g, m, WHEELS); w.frustumCulled = false; w.receiveShadow = true; w.count = 0; this.group.add(w); return w; };
    const plain = tyreGeometry(14, true);
    this.wheels = [[wheel(tyreGeometry(), rubber), wheel(rimGeometry(), alloy)], [wheel(plain, rubber), wheel(new CylinderGeometry(0.66, 0.66, 0.4, 12).rotateZ(-Math.PI / 2), alloy)], [wheel(new CylinderGeometry(0.98, 0.98, 0.6, 14).rotateZ(-Math.PI / 2), rubber)],
      [wheel(tyreGeometry(32, false, 5), rubber), wheel(truckRim(), alloy)]];
    const w = this.wheels[2][0];
    let n = 0;
    w.castShadow = true; w.onBeforeShadow = () => { w.count = n; }; w.onAfterShadow = () => { w.count = 0; };
    this.shadeWheels = (k) => { n = k; w.count = 0; };
    scene.add(this.group);
    const before = scene.onBeforeRender;
    scene.onBeforeRender = (r, sc, camera, ...rest) => { before.call(scene, r, sc, camera, ...rest); this.sort(camera as unknown as Camera); };
  }
  private shadeWheels: (n: number) => void = () => {};

  /** How many more there is room for. */
  get room(): number { return this.free.length; }
  get full(): boolean { return this.room === 0; }

  add(v: Vehicle): void { v.slot = this.free.pop() ?? -1; }
  remove(v: Vehicle): void { if (v.slot >= 0) this.free.push(v.slot); v.slot = -1; }

  /** Shell and glass, or a lone shape that is only drawn into the shadow map. */
  private batch(src: BufferGeometry[], m: CarMaterials, range = [0, Infinity]): Batch {
    const data = new InstancedInterleavedBuffer(new Float32Array(MAX_VEHICLES * STRIDE), STRIDE);
    data.setUsage(DynamicDrawUsage);
    const geos = src.map((b, i) => {
      const g = new InstancedBufferGeometry();
      g.setIndex(b.index);
      for (const k of Object.keys(b.attributes)) g.setAttribute(k, b.attributes[k]);
      let at = 0;
      for (const [k, n] of Object.entries(FIELDS)) { g.setAttribute(k, new InterleavedBufferAttribute(data, n, at)); at += n; }
      if (i === 0) g.setDrawRange(range[0], range[1] - range[0]);
      g.instanceCount = 0;
      return g;
    });
    const out: Batch = { geos, meshes: [], data, count: 0 };
    if (src.length > 1) {
      out.meshes = [new Mesh(geos[0], m.shell), new Mesh(geos[1], m.glass)];
      out.meshes[0].receiveShadow = true; out.meshes[1].renderOrder = 5;
    } else {
      const w = new Mesh(geos[0], NOTHING);
      w.castShadow = true; w.customDepthMaterial = m.depth;
      w.onBeforeShadow = () => { geos[0].instanceCount = out.count; }; w.onAfterShadow = () => { geos[0].instanceCount = 0; };
      out.meshes = [w];
    }
    for (const w of out.meshes) { w.frustumCulled = false; this.group.add(w); }
    this.all.push(out);
    return out;
  }

  private put(b: Batch, v: Vehicle): void {
    // In the order of FIELDS.
    const d = b.data.array as Float32Array, o = b.count++ * STRIDE;
    v.position.toArray(d, o); d[o + 3] = v.slot;
    q0.setFromRotationMatrix(v.matrix).toArray(d, o + 4);
    this.lamps(v, d, o + 8);
    d[o + 12] = v.dirt; d[o + 13] = v.plate; d[o + 14] = v.speed; d[o + 15] = v.engineAlive ? 1 : 0;
    v.color.toArray(d, o + 16);
  }

  private lamps(v: Vehicle, d: Float32Array, o: number): void {
    const c = v.controls, lit = v.damage > 0.75 || v.soot > 0.3 ? 0 : 1;
    d[o] = c.brake > 0.05 ? lit : 0;
    d[o + 1] = d[o + 2] = c.hazards && this.time % 0.7 < 0.38 ? lit : 0; d[o + 3] = (air[AIR.beams] ? 2 : 0.6) * lit;
    // Below zero they drive the light bar instead of the indicators.
    if (v.police?.lights && lit) { d[o + 1] = -strobe(this.time, v.slot, 0); d[o + 2] = -strobe(this.time, v.slot, 1); }
  }

  /** Call once a frame with everything on the road. */
  update(vehicles: readonly Vehicle[], dt: number): void {
    this.time += dt;
    this.cars = vehicles.filter((v) => v.slot >= 0);
    let any = false;
    for (const v of this.cars) if (this.worn(v)) { this.record(v); any = true; }
    if (any) this.nodes.needsUpdate = true;
  }

  /** Writes a damaged car's row of the node texture. */
  private record(v: Vehicle): void {
    const d = this.nodes.image.data as unknown as Float32Array, row = v.slot * ROW * 4, x = v.body.x, soft = !v.driven;
    if (soft) for (let i = 0, k = 0; i < v.body.n; i++) { const o = row + i * 4; d[o] = x[k++]; d[o + 1] = x[k++]; d[o + 2] = x[k++]; }
    const o = row + STATE * 4;
    this.lamps(v, d, o);
    d[o + 4] = v.crackedGlass; d[o + 5] = v.brokenGlass; d[o + 6] = Math.min(MAX_DENTS, v.dents.length); d[o + 7] = v.brokenLamps;
    v.position.toArray(d, o + 8); d[o + 11] = soft ? 1 : 0;
    q0.setFromRotationMatrix(v.matrix).toArray(d, o + 12);
    d[o + 16] = v.soot; d[o + 17] = v.dirt; d[o + 18] = v.plate; d[o + 19] = Math.min(MAX_SPLATS, v.splats.length);
    v.glassHit.toArray(d, o + 20); d[o + 23] = v.glassHole;
    d[o + 24] = v.speed; d[o + 25] = v.engineAlive ? 1 : 0;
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
  }

  /** Picks a mesh for every car this camera can see. `userData.least` of the camera is the finest level it asks for. */
  private sort(camera: Camera): void {
    if (!this.group.visible) return;
    for (const b of this.all) b.count = 0;
    view.setFromProjectionMatrix(M.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    const eye = S.setFromMatrixPosition(camera.matrixWorld), zoom = camera instanceof PerspectiveCamera ? Math.tan((camera.fov * Math.PI) / 360) / 0.637 : 1;
    const seen = this.cars.map((v) => ({ v, away: v.position.distanceTo(eye) })).sort((a, b) => a.away - b.away), turned = [0, 0, 0, 0];
    let close = 0;
    for (const { v, away } of seen) {
      const reach = Math.hypot(v.spec.length / 2, v.spec.height / 2) + 0.4;
      const { x, y, z } = v.position;
      ball.center.set(x + shiftX(z), y + v.spec.height / 2 + shiftY(z), z);
      // A shadow reaches a little further than the car that casts it.
      ball.radius = reach + 2.3 * v.spec.height;
      if (!view.intersectsSphere(ball)) continue;
      const hurt = this.worn(v), look = this.looks.get(lookOf(v.spec))![hurt ? 'worn' : 'clean'], shade = away < SHADE_REACH;
      if (shade) this.put(look.shade, v);
      ball.radius = reach;
      const drawn = view.intersectsSphere(ball), d = away * zoom * (hurt ? 0.75 : 1) * quality.cars;
      if (drawn) {
        let lod = Math.max(camera.userData.least ?? 0, this.steps.filter((m) => d > m).length);
        if (lod === 0 && close++ >= (quality.cars > 1 ? 1 : CLOSE_UPS)) lod = 1;
        // Loose panels only exist in the first three.
        this.put(look.bodies[hurt ? Math.min(lod, 2) : lod], v);
      }
      const far = d > 22 ? 1 : 0;
      for (const wh of v.wheels) {
        if (!wh.attached) continue;
        wheelMatrix(v, wh.x > 0, wh.steered ? v.controls.steer : 0, wh.spin, wh.pos, M);
        const kind = far || !v.spec.truck ? far : 3;
        // Twin tyres stand either side of the middle.
        for (const by of wh.twin ? TWIN : ONLY) {
          if (by) { const e = v.matrix.elements, s = by * v.spec.wheelRadius; M.elements[12] = wh.pos.x + e[0] * s; M.elements[13] = wh.pos.y + e[1] * s; M.elements[14] = wh.pos.z + e[2] * s; }
          if (drawn && turned[kind] < WHEELS) { for (const m of this.wheels[kind]) m.setMatrixAt(turned[kind], M); turned[kind]++; }
          if (shade && turned[2] < WHEELS) this.wheels[2][0].setMatrixAt(turned[2]++, M);
        }
      }
    }
    this.wheels.forEach((l, i) => { for (const m of l) { m.count = turned[i]; m.instanceMatrix.needsUpdate = true; } });
    this.shadeWheels(turned[2]);
    if (this.rehearsing) for (const { clean, worn: hurt } of this.looks.values()) for (const l of [clean, hurt]) for (const b of [l.bodies[2], l.shade]) b.count ||= 1;
    for (const b of this.all) {
      const drawn = b.geos.length > 1;
      for (const g of b.geos) g.instanceCount = drawn ? b.count : 0;
      for (const m of b.meshes) m.visible = b.count > 0;
      if (b.count) { b.data.clearUpdateRanges(); b.data.addUpdateRange(0, b.count * STRIDE); b.data.needsUpdate = true; }
    }
  }
}

/** Shadow shapes need a material to exist, but are never drawn in the picture itself. */
const NOTHING = new MeshBasicMaterial({ side: DoubleSide });
const view = new Frustum(), ball = new Sphere();
const bodies = new Map<string, BodyGeometry>();
/** Body meshes, built once and shared with panels that tear off. */
export function bodyFor(s: VehicleSpec, lod: number): BodyGeometry {
  const k = lookOf(s) + lod;
  let b = bodies.get(k);
  if (!b) {
    // Shares the hard work with the model it is based on.
    const plain = s.look ? bodyFor({ ...s, look: undefined }, lod) : null;
    bodies.set(k, (b = plain ? { ...plain, ...fitted(plain, s, lod) } : HEAVY.includes(s) ? buildBig(s, lod) : buildBody(s, LODS[lod])));
  }
  return b;
}

const C = new Color(), M = new Matrix4(), q0 = new Quaternion(), q1 = new Quaternion(), Y = new Vector3(0, 1, 0), X = new Vector3(1, 0, 0), S = new Vector3(), ONE = new Vector3();

/** Wheel model has its axle along x, outer face toward +x, radius 1. */
export function wheelMatrix(v: Vehicle, left: boolean, steer: number, spin: number, pos: Vector3, out: Matrix4): Matrix4 {
  q0.setFromRotationMatrix(v.matrix).multiply(q1.setFromAxisAngle(Y, steer + (left ? 0 : Math.PI)));
  q0.multiply(q1.setFromAxisAngle(X, left ? spin : -spin));
  return out.compose(pos, q0, ONE.setScalar(v.spec.wheelRadius));
}

/** `ribs` gives a tyre that many plain ribs instead of a car's tread. */
export function tyreGeometry(sides = 36, plain = false, ribs = 0): BufferGeometry {
  const p = plain ? [[0.66, -0.3], [0.95, -0.33], [1, 0], [0.95, 0.33], [0.66, 0.3]]
    : ribs ? [[0.6, -0.27], [0.8, -0.32], [0.95, -0.3], ...Array.from({ length: ribs }, (_, i) => { const a = -0.27 + (i * 0.54) / ribs, w = 0.54 / ribs; return [[0.97, a], [1, a + 0.012], [1, a + w - 0.02], [0.97, a + w - 0.008]]; }).flat(), [0.95, 0.3], [0.8, 0.32], [0.6, 0.27]]
    : [[0.66, -0.3], [0.9, -0.33], [0.975, -0.29], [1, -0.22], [1, -0.1], [0.985, -0.09], [0.985, -0.07], [1, -0.06], [1, 0.06],
      [0.985, 0.07], [0.985, 0.09], [1, 0.1], [1, 0.22], [0.975, 0.29], [0.9, 0.33], [0.66, 0.3]];
  return new LatheGeometry(p.map(([r, y]) => new Vector2(r, y)), sides).rotateZ(-Math.PI / 2);
}

/** Pressed steel wheel of a truck: a deep dish with hand holes, ten nuts and a hub that stands out. */
function truckRim(): BufferGeometry {
  const turn = (p: number[][], n: number) => new LatheGeometry(p.map(([r, y]) => new Vector2(r, y)), n), parts: BufferGeometry[] = [
    turn([[0.55, -0.27], [0.55, 0.16], [0.61, 0.25], [0.64, 0.25], [0.62, 0.18], [0.6, -0.27]], 32),
    turn([[0, 0.3], [0.14, 0.29], [0.17, 0.25], [0.17, 0.11], [0.36, 0.1], [0.4, 0.06], [0.44, 0.03], [0.44, -0.02], [0, -0.02]], 28),
  ];
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI) / 5;
    parts.push(new CylinderGeometry(0.026, 0.03, 0.09, 6).translate(0.27, 0.14, 0).rotateY(a));
    parts.push(new BoxGeometry(0.16, 0.04, 0.24).translate(0.49, 0, 0).rotateY(a + 0.3));
  }
  return mergeGeometries(parts.map((g) => { const n = g.toNonIndexed(); n.deleteAttribute('uv'); return n; }))!.rotateZ(-Math.PI / 2);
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

