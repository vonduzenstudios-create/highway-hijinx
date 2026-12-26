import { Matrix4, Mesh, Vector3, type BufferAttribute, type Object3D, type Quaternion } from 'three';
import { SoftBody, type BeamDef } from '../physics/softbody';
import type { Vehicle } from '../vehicles/vehicle';
import type { ItemDef } from './catalog';
import { model } from './stock';

/** A place where the object has been knocked in, in its own frame. */
interface Crush { p: Vector3; n: Vector3; depth: number; r: number }
/** An object's looks at one moment. */
export interface ItemFrame { p: Vector3; v: Vector3; q: Quaternion; crushes: number; airborne: boolean; full: boolean }
interface Skin { mesh: Mesh; rest: Float32Array; toLocal: Matrix4 }

const X = new Vector3(), Y = new Vector3(), Z = new Vector3(), V = new Vector3(), D = new Vector3(), M = new Matrix4();
const MAX_CRUSHES = 9;

/** A loose object in the world: thrown junk, a shard, or a wheel that came off. */
export class Item {
  readonly body: SoftBody;
  readonly object: Object3D;
  readonly position = new Vector3();
  readonly velocity = new Vector3();
  /** True until it first touches anything. */
  airborne = true;
  /** The car it has gone into through the glass. See `Boarding`. */
  aboard: Vehicle | null = null;
  /** Already burst, so it will not again. */
  spent = false;
  /** What it holds (`scatter`) is still in it. The part of the model called 'load' shows it. */
  get full(): boolean { return this.holds; }
  set full(on: boolean) { if (on === this.holds) return; this.holds = on; const load = this.object.getObjectByName('load'); if (load) load.visible = on; }
  private holds = true;
  /** How many of `def.sheds` have come off. */
  shed = 0;
  age = 0;
  private c = new Float64Array(6);
  private r = new Matrix4();
  /** What a metre at each sphere says about the three axes of the object. */
  private lean: Float64Array;
  /** Sphere places as made. */
  private first: number[];
  private skins: Skin[] | null = null;
  private crushes: Crush[] = [];
  private stale = false;
  /** How far each sphere has been pushed from where it was made, own frame. */
  private off: Float64Array;

  constructor(readonly def: ItemDef) {
    const rest = def.spheres.flatMap((s) => [s[0], s[1], s[2]]), n = def.spheres.length;
    const c = [0, 0, 0];
    rest.forEach((v, i) => { c[i % 3] += v / n; });
    if (Math.hypot(...c) > 0.01) throw new Error(`${def.id}: collision spheres must balance around the origin`);
    const beams: BeamDef[] = [];
    for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) beams.push({ a, b, yield: 1e9 });
    this.off = new Float64Array(n * 3);
    this.body = new SoftBody({
      kind: 'item', rest, mass: new Array(n).fill(def.mass / n), radius: def.spheres.map((s) => s[3]), beams,
      rigid: true, round: def.round, hull: def.hull, friction: def.friction, restitution: def.restitution, owner: this,
    });
    if (def.air) this.body.applyForces = (h) => this.drag(def.air!, h);
    this.first = rest;
    this.lean = leaning(rest);
    this.object = def.id === 'piece' ? def.build() : model(def);
  }

  launch(p: Vector3, q: Quaternion, v: Vector3, spin: Vector3): void {
    const e = this.r.makeRotationFromQuaternion(q).elements;
    this.body.setPose([e[0], e[1], e[2], e[4], e[5], e[6], e[8], e[9], e[10]], p.x, p.y, p.z, v.x, v.y, v.z, spin.x, spin.y, spin.z);
    this.sync();
  }

  /** What the air does to something big and light. `area` is its frontal area times how badly it cuts the wind, m². */
  private drag(area: number, h: number): void {
    const { body, c } = this, { v } = body;
    body.centre(c);
    const k = Math.min(1, (0.6 * area * Math.hypot(c[3], c[4], c[5]) * h) / this.def.mass);
    for (let i = 0; i < v.length; i++) v[i] -= c[3 + (i % 3)] * k;
  }

  /** Reads position and rotation back from the spheres. */
  sync(): void {
    const { x, n } = this.body, c = this.c;
    this.body.centre(c);
    this.position.set(c[0], c[1], c[2]);
    this.velocity.set(c[3], c[4], c[5]);
    // Crushed spheres sit off their old places, so take that shift out with the last known turn first.
    const e = this.r.elements, { off } = this;
    X.set(0, 0, 0); Y.set(0, 0, 0); Z.set(0, 0, 0);
    for (let i = 0; i < n; i++) {
      const k = i * 3, p = off[k], q = off[k + 1], s = off[k + 2];
      const dx = x[k] - c[0] - (e[0] * p + e[4] * q + e[8] * s), dy = x[k + 1] - c[1] - (e[1] * p + e[5] * q + e[9] * s), dz = x[k + 2] - c[2] - (e[2] * p + e[6] * q + e[10] * s);
      const a = this.lean[k], b = this.lean[k + 1], g = this.lean[k + 2];
      X.x += dx * a; X.y += dy * a; X.z += dz * a;
      Y.x += dx * b; Y.y += dy * b; Y.z += dz * b;
      Z.x += dx * g; Z.y += dy * g; Z.z += dz * g;
    }
    Y.normalize(); Z.addScaledVector(Y, -Y.dot(Z)).normalize(); X.crossVectors(Y, Z);
    this.r.makeBasis(X, Y, Z);
    this.object.position.copy(this.position);
    this.object.quaternion.setFromRotationMatrix(this.r);
  }

  /** Everything about the object that shows, for the instant replay. */
  snapshot(): ItemFrame { return { p: this.position.clone(), v: this.velocity.clone(), q: this.object.quaternion.clone(), crushes: this.crushes.length, airborne: this.airborne, full: this.holds }; }

  /** Shows the object as it was between two copies, `k` 0..1. For drawing only. */
  restore(a: ItemFrame, b: ItemFrame, k: number): void {
    this.position.lerpVectors(a.p, b.p, k); this.velocity.lerpVectors(a.v, b.v, k);
    this.object.position.copy(this.position);
    this.object.quaternion.slerpQuaternions(a.q, b.q, k);
    this.airborne = a.airborne; this.full = a.full;
    const shown = a.crushes < this.crushes.length ? a.crushes : Infinity;
    if (this.shown !== shown) { this.shown = shown; this.stale = true; }
  }
  /** How many of the crushes are drawn. Only the replay hides any. */
  private shown = Infinity;

  /** World place of a point given in the object's own frame. */
  toWorld(p: Vector3, out = new Vector3()): Vector3 { return out.copy(p).applyMatrix4(this.r).add(this.position); }

  /**
   * Crumples the object where it was struck. Depth comes from the energy of the blow against how
   * stiff the thing is. Both the model and the collision spheres move. World space in.
   */
  crumple(at: Vector3, normal: Vector3, impulse: number): void {
    const { def, body, off } = this;
    if (!def.crush || this.crushes.length >= MAX_CRUSHES) return;
    const r = def.size * 1.25, depth = Math.min(r * 0.42, (impulse * impulse) / (2 * def.mass * def.crush));
    if (depth < 0.004) return;
    const inv = this.r.clone().transpose(), c: Crush = { p: at.clone().sub(this.position).applyMatrix4(inv), n: normal.clone().applyMatrix4(inv).normalize(), depth, r: Math.max(depth * 2.4, r * (0.45 + 0.55 * Math.min(1, depth / (r * 0.3)))) };
    this.crushes.push(c); this.stale = true;
    // The same dent moves the spheres. Their middle must stay put, or the object would jump.
    const n = body.n, mean = [0, 0, 0], move = new Float64Array(n * 3);
    for (let i = 0; i < n; i++) {
      press(c, this.first[i * 3] + off[i * 3], this.first[i * 3 + 1] + off[i * 3 + 1], this.first[i * 3 + 2] + off[i * 3 + 2], D.set(0, 0, 0), 0);
      D.toArray(move, i * 3); mean[0] += D.x / n; mean[1] += D.y / n; mean[2] += D.z / n;
    }
    for (let i = 0; i < n; i++) {
      const k = i * 3;
      V.set(move[k] - mean[0], move[k + 1] - mean[1], move[k + 2] - mean[2]);
      off[k] += V.x; off[k + 1] += V.y; off[k + 2] += V.z; body.rest[k] += V.x; body.rest[k + 1] += V.y; body.rest[k + 2] += V.z;
      V.applyMatrix4(this.r); body.x[k] += V.x; body.x[k + 1] += V.y; body.x[k + 2] += V.z;
    }
    // Crushing eats the tumble too: a dented box flops, it does not cartwheel.
    const keep = 1 - 0.85 * Math.min(1, depth / (0.18 * def.size)), v = body.v, m = [0, 0, 0];
    for (let i = 0; i < n * 3; i++) m[i % 3] += v[i] / n;
    for (let i = 0; i < n * 3; i++) v[i] = m[i % 3] + (v[i] - m[i % 3]) * keep;
    this.slip.x += mean[0]; this.slip.y += mean[1]; this.slip.z += mean[2];
    for (let i = 0; i < body.beamA.length; i++) {
      const a = body.beamA[i] * 3, b = body.beamB[i] * 3, l = Math.hypot(body.rest[a] - body.rest[b], body.rest[a + 1] - body.rest[b + 1], body.rest[a + 2] - body.rest[b + 2]);
      body.beamLen[i] = body.beamLen0[i] = l;
    }
  }
  /** How far crumpling has moved the middle of the spheres within the model. */
  private slip = new Vector3();

  /** Redraws the model with its crumpled places. Does nothing until there is a new one. */
  bend(): void {
    if (!this.stale) return;
    this.stale = false;
    this.skins ??= this.peel();
    for (const s of this.skins) {
      const p = s.mesh.geometry.attributes.position as BufferAttribute;
      for (let i = 0; i < p.count; i++) {
        V.fromArray(s.rest, i * 3);
        for (const c of this.crushes.slice(0, this.shown)) press(c, V.x, V.y, V.z, V, 1);
        V.sub(this.slip).applyMatrix4(s.toLocal);
        p.setXYZ(i, V.x, V.y, V.z);
      }
      p.needsUpdate = true;
      s.mesh.geometry.computeVertexNormals();
    }
  }

  /** Copies the model's shapes so this one can bend on its own. */
  private peel(): Skin[] {
    const out: Skin[] = [], root = this.object, pos = root.position.clone(), rot = root.quaternion.clone();
    root.position.set(0, 0, 0); root.quaternion.identity(); root.updateMatrixWorld(true);
    root.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry = mesh.geometry.clone();
      const p = mesh.geometry.attributes.position, rest = new Float32Array(p.count * 3);
      for (let i = 0; i < p.count; i++) V.fromBufferAttribute(p, i).applyMatrix4(mesh.matrixWorld).toArray(rest, i * 3);
      out.push({ mesh, rest, toLocal: mesh.matrixWorld.clone().invert() });
    });
    root.position.copy(pos); root.quaternion.copy(rot); root.updateMatrixWorld(true);
    return out;
  }

  /** Takes a named part off the model, still in its bent shape. Returns it and its middle in the object's frame. */
  detach(name: string): { object: Object3D; centre: Vector3; half: Vector3 } | null {
    this.bend();
    const part = this.object.getObjectByName(name);
    if (!part) return null;
    const lo = new Vector3(Infinity, Infinity, Infinity), hi = lo.clone().negate();
    this.object.updateMatrixWorld(true);
    const inv = this.object.matrixWorld.clone().invert();
    part.traverse((o) => {
      const p = (o as Mesh).geometry?.attributes.position;
      for (let i = 0; p && i < p.count; i++) { V.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld).applyMatrix4(inv); lo.min(V); hi.max(V); }
    });
    this.skins = this.skins?.filter((b) => { for (let o: Object3D | null = b.mesh; o; o = o.parent) if (o === part) return false; return true; }) ?? null;
    part.removeFromParent();
    return { object: part, centre: lo.clone().add(hi).multiplyScalar(0.5), half: hi.sub(lo).multiplyScalar(0.5) };
  }
}

/** Weights that read the turn of a set of points back from where they are: the points times the inverse of their spread. */
function leaning(p: readonly number[]): Float64Array {
  const e = M.identity().elements, out = new Float64Array(p.length);
  for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) { let s = 0; for (let i = 0; i < p.length; i += 3) s += p[i + a] * p[i + b]; e[a * 4 + b] = s; }
  M.invert();
  for (let i = 0; i < p.length; i += 3) V.fromArray(p, i).applyMatrix4(M).toArray(out, i);
  return out;
}

/** Adds one dent's push at a point to `out`. `wrinkle` turns on the small folds only the eye needs. */
function press(c: Crush, x: number, y: number, z: number, out: Vector3, wrinkle: number): void {
  const dx = x - c.p.x, dy = y - c.p.y, dz = z - c.p.z, q = (dx * dx + dy * dy + dz * dz) / (c.r * c.r);
  if (q >= 1) return;
  const h = (1 - q) * (1 - q), along = dx * c.n.x + dy * c.n.y + dz * c.n.z;
  // Pushed in along the blow, and squeezed out sideways.
  const d = c.depth * h * (1 + wrinkle * 0.4 * Math.sin(x * 37 + y * 29 + z * 33) * (0.6 + 0.4 * Math.sin(x * 71 - y * 63 + z * 58))), side = (0.3 * c.depth * h) / c.r;
  out.x += c.n.x * d + (dx - c.n.x * along) * side; out.y += c.n.y * d + (dy - c.n.y * along) * side; out.z += c.n.z * d + (dz - c.n.z * along) * side;
}
