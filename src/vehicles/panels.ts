import { BufferAttribute, BufferGeometry, Color, Matrix4, Mesh, Vector3, Vector4 } from 'three';
import type { GameContext } from '../core/context';
import { SoftBody, type BeamDef } from '../physics/softbody';
import { bendVertex, deform } from './bend';
import { makeLooseMaterial } from './carMaterial';
import { bodyFor } from './fleet';
import { partCentre, placeHinge, type Part } from './parts';
import { partId, type PartName } from './shape';
import { lookOf, type VehicleSpec } from './spec';
import type { Vehicle } from './vehicle';

const MAX_PANELS = 48, LIFE = 150;

/** Rest-frame points a loose panel collides with, picked from its own mesh. */
function probes(s: VehicleSpec, part: PartName): Vector3[] {
  const key = lookOf(s) + part, known = probeCache.get(key);
  if (known) return known;
  const g = bodyFor(s, 1).shell, p = g.attributes.position, info = g.attributes.aInfo, id = partId(part), all: Vector3[] = [];
  for (let i = 0; i < p.count; i++) if (info.getX(i) === id) all.push(new Vector3().fromBufferAttribute(p, i));
  if (all.length < 4) throw new Error(`${key} has no mesh`);
  // Farthest-point picking: corners first, then the middle.
  const c = all.reduce((a, q) => a.add(q), new Vector3()).divideScalar(all.length);
  const far = all.map((q) => q.distanceToSquared(c)), out: Vector3[] = [];
  for (let n = 0; n < (part.startsWith('mirror') ? 6 : 10); n++) {
    let b = 0;
    for (let i = 1; i < all.length; i++) if (far[i] > far[b]) b = i;
    out.push(all[b]);
    all.forEach((q, i) => { far[i] = Math.min(n ? far[i] : Infinity, q.distanceToSquared(all[b])); });
  }
  probeCache.set(key, out);
  return out;
}
const probeCache = new Map<string, Vector3[]>();

const O = new Vector3(), X = new Vector3(), Y = new Vector3(), Z = new Vector3();
/** Right-handed frame through three points of a rigid body. */
function basis(x: ArrayLike<number>, i: number[], out: Matrix4): Matrix4 {
  O.fromArray(x as number[], i[0] * 3); X.fromArray(x as number[], i[1] * 3).sub(O).normalize(); Y.fromArray(x as number[], i[2] * 3).sub(O);
  Z.crossVectors(X, Y).normalize(); Y.crossVectors(Z, X);
  return out.makeBasis(X, Y, Z).setPosition(O);
}

/** A torn-off door, lid or bumper: a rigid body wearing the shape it had when it let go. */
export class Panel {
  readonly body: SoftBody;
  mesh: Mesh | null = null;
  age = 0;
  /** Seconds it has leaned on the player's car. */
  wedged = 0;
  /** From where it was torn off to where it lies. */
  readonly matrix = new Matrix4();
  private home = new Matrix4();
  private pick = [0, 1, 2];

  constructor(readonly vehicle: Vehicle, readonly part: Part, kick: Vector3, r: () => number) {
    const m = part.mount!, v = vehicle, q = probes(v.spec, part.name), n = q.length, rad = part.name.startsWith('mirror') ? 0.035 : 0.045;
    const pts = q.map((p) => { const w = deform(v, p.x, p.y, p.z); if (part.angle) w.sub(part.pivot).applyAxisAngle(part.axis, part.angle).add(part.pivot); return w; });
    const c = partCentre(v, part, new Vector3());
    const beams: BeamDef[] = [];
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) beams.push({ a, b, yield: 1e9 });
    const rest = pts.flatMap((p) => [p.x, p.y, p.z]);
    this.body = new SoftBody({ kind: 'debris', rest, mass: new Array(n).fill(m.mass / n), radius: new Array(n).fill(rad), beams, rigid: true, friction: 0.45, restitution: 0.18, owner: this });
    // Leaves with the speed of the car at that spot, plus its swing and the blow.
    const spin = new Vector3(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(5).addScaledVector(part.axis, part.rate * 0.7);
    const vel = v.velocity.clone().add(kick), d = new Vector3();
    pts.forEach((p, i) => { d.subVectors(p, c); d.crossVectors(spin, d).add(vel); this.body.v.set([d.x, d.y, d.z], i * 3); });
    // Widest triangle of probes, so the pose reads cleanly.
    let best = 0;
    for (let i = 1; i < Math.min(n, 5); i++) for (let k = i + 1; k < n; k++) {
      const a = d.subVectors(pts[i], pts[0]).cross(O.subVectors(pts[k], pts[0])).length();
      if (a > best) { best = a; this.pick = [0, i, k]; }
    }
    basis(rest, this.pick, this.home).invert();
  }

  get position(): Vector3 { return O.fromArray(this.body.x as unknown as number[], 0); }

  /** Freezes the bent shape into a mesh in world space at the moment of tearing. */
  bake(wear: Vector4): Mesh {
    const v = this.vehicle, p = this.part, src = sliceOf(v.spec, p.name), n = src.rest.length / 3;
    const pos = new Float32Array(n * 3), hurt = new Float32Array(n * 2), out = [0, 0, 0], w = new Vector3();
    for (let i = 0; i < n; i++) {
      const k = i * 3;
      const [a, b] = bendVertex(v, src.rest.subarray(k, k + 3), src.nor.subarray(k, k + 3), p.buckle, out);
      if (p.angle) { w.fromArray(out).sub(p.pivot).applyAxisAngle(p.axis, p.angle).add(p.pivot).toArray(out); }
      pos.set(out, k); hurt[i * 2] = a; hurt[i * 2 + 1] = b;
    }
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(pos, 3));
    g.setAttribute('aRest', new BufferAttribute(src.rest, 3)); g.setAttribute('aRestN', new BufferAttribute(src.nor, 3));
    g.setAttribute('aInfo', new BufferAttribute(src.info, 4)); g.setAttribute('aHurt', new BufferAttribute(hurt, 2));
    g.setIndex(new BufferAttribute(src.idx, 1));
    g.computeVertexNormals();
    const m = new Mesh(g, makeLooseMaterial(v.spec, new Color().copy(v.color), wear, v.splats));
    m.castShadow = m.receiveShadow = true; m.matrixAutoUpdate = false; m.frustumCulled = false;
    this.mesh = m;
    return m;
  }

  sync(): void {
    basis(this.body.x, this.pick, this.matrix).multiply(this.home);
    this.place();
  }

  /** Moves the picture to where `matrix` says. */
  place(): void { if (this.mesh) { this.mesh.matrix.copy(this.matrix); this.mesh.matrixWorldNeedsUpdate = true; } }
}

/** Some panel of this car, as it looks once torn off, to get its shaders ready. */
export function samplePanel(v: Vehicle): Mesh | null {
  const part = v.parts.find((p) => p.mount);
  if (!part) return null;
  placeHinge(v, part);
  const panel = new Panel(v, part, new Vector3(), () => 0.5);
  panel.sync();
  return panel.bake(new Vector4());
}

/** Where every panel lay at one moment. */
export type PanelFrame = Map<Panel, Float64Array>;

interface Slice { rest: Float32Array; nor: Float32Array; info: Float32Array; idx: Uint16Array }
const slices = new Map<string, Slice>();
/** One part's share of the body mesh, renumbered. */
function sliceOf(s: VehicleSpec, part: PartName): Slice {
  const key = lookOf(s) + part, known = slices.get(key);
  if (known) return known;
  const g = bodyFor(s, 0).shell, I = g.index!, id = partId(part), P = g.attributes.position, N = g.attributes.normal, F = g.attributes.aInfo;
  const map = new Map<number, number>(), idx: number[] = [], rest: number[] = [], nor: number[] = [], info: number[] = [];
  for (let t = 0; t < I.count; t++) {
    const i = I.getX(t);
    if (F.getX(i) !== id) continue;
    let k = map.get(i);
    if (k === undefined) {
      map.set(i, (k = map.size));
      rest.push(P.getX(i), P.getY(i), P.getZ(i)); nor.push(N.getX(i), N.getY(i), N.getZ(i)); info.push(F.getX(i), F.getY(i), F.getZ(i), F.getW(i));
    }
    idx.push(k);
  }
  const out = { rest: new Float32Array(rest), nor: new Float32Array(nor), info: new Float32Array(info), idx: new Uint16Array(idx) };
  slices.set(key, out);
  return out;
}

/** Everything that has been torn off. */
export class Panels {
  readonly list: Panel[] = [];
  /** Panels since cleared away that the replay has brought back. */
  private guests = new Set<Panel>();

  detach(ctx: GameContext, v: Vehicle, p: Part, kick: Vector3): Panel {
    placeHinge(v, p);
    const panel = new Panel(v, p, kick, ctx.random);
    if (ctx.renderer) ctx.scene.add(panel.bake(new Vector4(v.soot, v.dirt, v.crackedGlass, v.brokenGlass)));
    p.state = 'gone';
    ctx.physics.add(panel.body);
    this.list.push(panel);
    if (this.list.length > MAX_PANELS) this.remove(ctx, this.list[0]);
    return panel;
  }

  remove(ctx: GameContext, p: Panel): void {
    this.list.splice(this.list.indexOf(p), 1);
    ctx.physics.remove(p.body);
    if (p.mesh) { ctx.scene.remove(p.mesh); p.mesh.geometry.dispose(); (p.mesh.material as { dispose(): void }).dispose(); }
  }

  clear(ctx: GameContext): void { while (this.list.length) this.remove(ctx, this.list[0]); }

  snapshot(): PanelFrame { return new Map(this.list.map((p) => [p, Float64Array.from(p.matrix.elements)])); }

  /** Shows the panels as they lay between two moments. Only the picture moves, never the bodies. */
  restore(ctx: GameContext, a: PanelFrame, b: PanelFrame, k: number): void {
    for (const p of this.list) if (p.mesh) p.mesh.visible = a.has(p);
    for (const p of this.guests) if (!a.has(p)) { ctx.scene.remove(p.mesh!); this.guests.delete(p); }
    for (const [p, m] of a) {
      const n = b.get(p) ?? m, e = p.matrix.elements;
      for (let i = 0; i < 16; i++) e[i] = m[i] + (n[i] - m[i]) * k;
      p.place();
      if (p.mesh && !p.mesh.parent) { ctx.scene.add(p.mesh); this.guests.add(p); }
    }
  }

  postStep(ctx: GameContext, dt: number): void {
    for (const p of [...this.list]) {
      p.age += dt;
      if (p.age > LIFE || p.body.x[1] < -10) this.remove(ctx, p);
      else p.sync();
    }
  }
}
