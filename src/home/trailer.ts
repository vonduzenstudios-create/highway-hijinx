import {
  Box3, BoxGeometry, BufferAttribute, BufferGeometry, CylinderGeometry, Euler, Group, Matrix4, Mesh, TorusGeometry, Vector3, type Object3D,
} from 'three';
import { CATALOG, type ItemDef } from '../throwing/catalog';
import { box, dark, gloss, mesh, once, rod, std, steel, timber, tube, weld } from '../throwing/models';
import { model } from '../throwing/stock';
import { BIKE, type Bike } from './bike';

/**
 * The little trailer behind his bike, in metres: x left, y up, z ahead, the ground under its axle at 0. `deck` is its
 * floor. The arm ends at `hitch`, which hangs on the left end of the bike's rear axle.
 */
export const TRAILER = { wheel: 0.25, deck: { y: 0.54, w: 0.72, z0: -0.66, z1: 0.66 }, hitch: [0.1, BIKE.wheel, 1.2] } as const;
/** How far a load may hang over behind, how far forward it may reach, and how high a pile may get above the floor. */
const OVER = 0.45, FRONT = TRAILER.deck.z1 - 0.05, HIGH = 2.5;

/** One thing to load: its outline once it is turned the way it travels. `flat` ones carry something else on top. */
export interface Freight { w: number; h: number; d: number; kg: number; flat: boolean }
/** Where the middle of its underside goes, above the floor. `i` is its place in the list. */
export interface Spot { i: number; x: number; y: number; z: number }

/**
 * Loads what fits: the heaviest first, one behind the other, then on top of what is flat, broad enough and heavier.
 * Something always fits, however far it sticks out. The rest is left out. The `first` few of the list go on before all others.
 */
export function stow(list: readonly Freight[], first = 0): Spot[] {
  const order = list.map((f, i) => ({ f, i })).sort((a, b) => +(b.i < first) - +(a.i < first) || b.f.kg - a.f.kg), room = FRONT - TRAILER.deck.z0 + OVER, out: Spot[] = [];
  const piles: { d: number; top: number; last: Freight; put: Spot[] }[] = [];
  let long = 0;
  for (const { f, i } of order) {
    const s: Spot = { i, x: 0, y: 0, z: 0 }, under = piles.find((p) => p.last.flat && f.d <= p.d * 1.35 && f.w <= p.last.w * 1.5 && p.top + f.h <= HIGH);
    if (!piles.length || long + f.d + 0.03 <= room) { piles.push({ d: f.d, top: f.h, last: f, put: [s] }); long += f.d + (long ? 0.03 : 0); }
    else if (under) { s.y = under.top; under.top += f.h; under.last = f; under.put.push(s); }
    else continue;
    out.push(s);
  }
  // Over the axle as far as he can still pedal in front of it.
  let z = Math.min(FRONT, long / 2);
  for (const p of piles) { for (const s of p.put) s.z = z - p.d / 2; z -= p.d + 0.03; }
  return out;
}

const BOX = new Box3(), SIZE = new Vector3(), MID = new Vector3();
/** The thing itself, turned the way it travels, its underside in the middle of the group. The long way ahead, and what is broad and flat on its edge. */
export function crate(def: ItemDef): { object: Group; freight: Freight } {
  const o = model(def), g = new Group(), s = BOX.setFromObject(o).getSize(SIZE), edge = Math.min(s.x, s.z) > 1.4 && s.y < 0.8;
  if (edge) o.rotation.z = Math.PI / 2; else if (s.x > s.z * 1.05) o.rotation.y = Math.PI / 2; // its front to the left, where the camera is
  o.updateMatrixWorld(true); BOX.setFromObject(o).getSize(SIZE); BOX.getCenter(MID);
  o.position.set(-MID.x, -BOX.min.y, -MID.z); g.add(o);
  return { object: g, freight: { w: SIZE.x, h: SIZE.y, d: SIZE.z, kg: def.mass, flat: def.bulky === 'box' } };
}

/** Where the flag stands, left of the middle: clear of most loads. */
const FLAG = 0.43;
/** The sofa's legs, metres. */
const LEGS = 0.085;
/** The middle of its topmost few centimetres, to the left. */
function ridge(o: Object3D): number {
  o.updateWorldMatrix(true, true);
  const top = BOX.setFromObject(o).max.y - 0.03, inv = o.parent!.matrixWorld.clone().invert(), m = new Matrix4(), v = new Vector3();
  let a = Infinity, b = -Infinity;
  o.traverse((q) => {
    if (!(q instanceof Mesh)) return;
    const p = q.geometry.attributes.position; m.multiplyMatrices(inv, q.matrixWorld);
    for (let i = 0; i < p.count; i++) if (v.fromBufferAttribute(p, i).applyMatrix4(q.matrixWorld).y > top) { v.fromBufferAttribute(p, i).applyMatrix4(m); a = Math.min(a, v.x); b = Math.max(b, v.x); }
  });
  return a < b ? (a + b) / 2 : 0;
}

const webbing = once(() => std(0xd9560f, 0.8));
/** A strap pulled tight over whatever stands in `load` at `z`, from one edge of the floor (`half` out, height `y`) to the other. */
export function strap(load: Object3D, z: number, half: number, y: number): Group {
  load.updateMatrixWorld(true);
  const inv = load.matrixWorld.clone().invert(), m = new Matrix4(), pts: [number, number][] = [[-half, y], [half, y]], v = [new Vector3(), new Vector3(), new Vector3()];
  load.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const p = o.geometry.attributes.position, idx = o.geometry.index, n = idx ? idx.count : p.count;
    m.multiplyMatrices(inv, o.matrixWorld);
    for (let i = 0; i < n; i += 3) {
      for (let k = 0; k < 3; k++) v[k].fromBufferAttribute(p, idx ? idx.getX(i + k) : i + k).applyMatrix4(m);
      for (let k = 0; k < 3; k++) { const a = v[k], b = v[(k + 1) % 3], t = (z - a.z) / (b.z - a.z); if (t >= 0 && t <= 1) pts.push([a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t]); }
    }
  });
  // A tight strap touches only the outermost points: the upper hull, from left to right.
  const hull: [number, number][] = [], up = pts.filter((q) => q[1] >= y).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  // Loads wider than the floor bulge out over its edge: the strap still starts there.
  const start: [number, number] = [-half, y], end: [number, number] = [half, y], turn = (a: [number, number], b: [number, number], c: [number, number]) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  for (const q of up) { while (hull.length > 1 && turn(hull[hull.length - 2], hull[hull.length - 1], q) >= 0) hull.pop(); hull.push(q); }
  const line = [start, ...hull.filter((q) => q[1] > y + 0.02), end], parts: BufferGeometry[] = [], g = new Group();
  for (let i = 0; i + 1 < line.length; i++) {
    const [a, b] = [line[i], line[i + 1]], dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy);
    if (l > 1e-3) parts.push(new BoxGeometry(l + 0.004, 0.004, 0.036).rotateZ(Math.atan2(dy, dx)).translate((a[0] + b[0]) / 2 - (dy / l) * 0.003, (a[1] + b[1]) / 2 + (dx / l) * 0.003, z));
  }
  g.add(mesh(weld(parts), webbing()));
  // The ratchet sits near the floor on the side the camera sees.
  const [a, b] = [line[line.length - 1], line[line.length - 2]], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, k = Math.min(0.5, 0.16 / l), r = mesh(box(0.02, 0.09, 0.055, 0.005), steel());
  r.position.set(a[0] + (b[0] - a[0]) * k + 0.01, a[1] + (b[1] - a[1]) * k, z); r.rotation.z = Math.atan2(b[1] - a[1], b[0] - a[0]) - Math.PI / 2;
  g.add(r);
  return g;
}

/** Frame, floor, arm and flag, and the two wheels apart from it. */
function build(): { body: Group; whip: Group; wheels: Group[] } {
  const { wheel: R, deck: D, hitch: H } = TRAILER, body = new Group(), y = D.y - 0.035, x = 0.29, X = 0.43, frame = gloss(0xd99a0c, 0.36, 0.5), red = std(0xb01612, 0.3);
  const planks: BufferGeometry[] = [], n = 6, w = D.w / n;
  for (let i = 0; i < n; i++) planks.push(box(D.z1 - D.z0, 0.018, w - 0.008, 0.003, 2).rotateY(Math.PI / 2).translate(-D.w / 2 + (i + 0.5) * w, D.y - 0.009, 0));
  body.add(mesh(weld(planks), timber()));
  const bars: BufferGeometry[] = [];
  for (const s of [-1, 1]) bars.push(rod([s * x, y, D.z0 + 0.03], [s * x, y, D.z1 - 0.03], 0.016), rod([s * x, y, 0], [s * (X - 0.045), R, 0], 0.013), rod([s * x, y, 0.2], [s * (X - 0.045), R, 0.0], 0.009), rod([s * x, y, -0.2], [s * (X - 0.045), R, 0], 0.009));
  for (const z of [D.z0 + 0.04, 0, D.z1 - 0.04]) bars.push(rod([-x, y, z], [x, y, z], 0.013));
  // A hoop at the front keeps the load off his back, and the arm goes round the wheel of the bike.
  bars.push(tube([[-x, y, D.z1 - 0.02], [-x, D.y + 0.26, D.z1], [-x + 0.08, D.y + 0.32, D.z1], [x - 0.08, D.y + 0.32, D.z1], [x, D.y + 0.26, D.z1], [x, y, D.z1 - 0.02]], 0.012, 40));
  bars.push(tube([[0, y - 0.02, 0.1], [0, y - 0.02, 0.6], [0.09, y - 0.03, 0.78], [0.14, y - 0.06, 0.92], [0.14, H[1] + 0.02, 1.1], [H[0] + 0.012, H[1], H[2]]], 0.015, 40));
  body.add(mesh(weld(bars), frame));
  body.add(mesh(weld([new CylinderGeometry(0.022, 0.022, 0.05, 14).rotateZ(Math.PI / 2).translate(H[0] + 0.012, H[1], H[2]), ...[-1, 1].map((s) => new CylinderGeometry(0.008, 0.008, 0.14, 8).rotateZ(Math.PI / 2).translate(s * X, R, 0))]), steel()));
  body.add(mesh(weld([-1, 1].map((s) => new CylinderGeometry(0.032, 0.032, 0.012, 20).rotateX(Math.PI / 2).translate(s * 0.27, y, D.z0 - 0.005))), red));
  // A pennant on a whip beside the left wheel, so that nobody runs him over.
  const flag = new BufferGeometry(), f: number[] = [], uv: number[] = [], N = 10, at = (u: number, s: number): [number, number, number] => [FLAG + 0.03 * Math.sin(u * 7) * u, 1.86 + s * 0.095 * (1 - u) - 0.035 * u * u, -0.2 - u * 0.36];
  for (let i = 0; i < N; i++) { const [a, b] = [i / N, (i + 1) / N], q = [at(a, 1), at(a, -1), at(b, 1), at(b, 1), at(a, -1), at(b, -1)]; f.push(...q.flat(), ...[...q].reverse().flat()); uv.push(...Array<number>(24).fill(0)); }
  flag.setAttribute('position', new BufferAttribute(new Float32Array(f), 3)); flag.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2)); flag.computeVertexNormals();
  const whip = new Group(); body.add(whip);
  whip.add(mesh(flag, std(0xf0500a, 0.75)), mesh(weld([rod([FLAG, y, -0.12], [FLAG, 1.97, -0.2], 0.004), rod([x, y, -0.12], [FLAG + 0.008, y, -0.12], 0.007)]), std(0xe8e6de, 0.4)));
  const wheels = [-1, 1].map((s) => {
    const g = new Group(), spokes: BufferGeometry[] = [new TorusGeometry(R - 0.04, 0.009, 6, 40).rotateY(Math.PI / 2), new CylinderGeometry(0.02, 0.02, 0.07, 14).rotateZ(Math.PI / 2)];
    for (let i = 0; i < 20; i++) { const l = R - 0.045, q = i % 2 ? 1 : -1; spokes.push(new CylinderGeometry(0.0012, 0.0012, l, 3).translate(0, l / 2, 0).rotateZ(q * 0.1).rotateX((i / 20) * Math.PI * 2).translate(q * 0.024, 0, 0)); }
    g.position.set(s * X, R, 0);
    g.add(mesh(new TorusGeometry(R - 0.02, 0.02, 10, 40).rotateY(Math.PI / 2), dark()), mesh(weld(spokes), steel()));
    return g;
  });
  return { body, whip, wheels };
}

/** The trailer standing still, without its flag: for its picture in the store, and as it is delivered. */
export function trailerModel(): Object3D { const { body, whip, wheels } = build(), g = new Group(); body.remove(whip); g.add(body, ...wheels); return g; }

/** Big things as the driver left them at the door: at most two, side by side, facing the road. What is too high for the porch is left out. */
export function delivered(ids: readonly string[]): Object3D[] {
  return ids.flatMap((id) => {
    const d = CATALOG.find((q) => q.id === id), o = d ? model(d) : trailerModel(), g = new Group();
    if (!d) o.rotation.y = -1.35;
    o.updateMatrixWorld(true); BOX.setFromObject(o).getSize(SIZE); BOX.getCenter(MID);
    if (SIZE.y > 2.4 || SIZE.x > 2.3) return [];
    o.position.sub(MID.setY(BOX.min.y)); g.add(o);
    return [g];
  }).slice(0, 2);
}

const P = new Vector3(), E = new Euler();

/** Follows the bike by its hitch, with his biggest things on it as they are: nobody makes a box for a sofa. */
export class Trailer {
  readonly group = new Group();
  /** What is strapped to it, and parcels when there is nothing big. Floor at y 0. */
  readonly load = new Group();
  readonly parcels = new Group();
  private readonly straps = new Group();
  private readonly wheels: Group[]; private readonly whip: Group;
  private rolled = 0;
  /** How far it all reaches behind the bike's rear axle, and how high, for the camera. */
  back = 0; high = 0;
  private yaw = 0;

  constructor() {
    const { body, whip, wheels } = build(); this.wheels = wheels; this.whip = whip;
    this.load.position.y = this.parcels.position.y = this.straps.position.y = TRAILER.deck.y;
    this.group.add(body, ...wheels, this.load, this.parcels, this.straps);
  }

  /** Puts on what fits of these things, by item id, and ties it down. The `fresh` first ones he wants to have with him most. */
  fill(ids: readonly string[], fresh = 0): void {
    this.load.clear(); this.straps.traverse((o) => { if (o instanceof Mesh) o.geometry.dispose(); }); this.straps.clear();
    const things = ids.flatMap((id) => { const d = CATALOG.find((q) => q.id === id); return d ? [crate(d)] : []; }), list = things.map((t) => t.freight);
    let at = stow(list);
    if (list.some((_, i) => i < fresh && !at.some((s) => s.i === i))) at = stow(list, fresh);
    this.whip.visible = at.every((s) => list[s.i].w / 2 < FLAG - 0.02);
    this.back = TRAILER.hitch[2] - at.reduce<number>((m, s) => Math.min(m, s.z - list[s.i].d / 2), TRAILER.deck.z0); this.high = TRAILER.deck.y + at.reduce((m, s) => Math.max(m, s.y + list[s.i].h), 0);
    let under: Object3D | null = null;
    for (const s of at.sort((a, b) => a.z - b.z || a.y - b.y)) {
      const o = things[s.i].object; this.load.add(o);
      // On top it lies over the middle of what carries it. Legs hang down beside that, they have nothing to stand on.
      if (s.y && under) o.position.set(ridge(under), s.y - (ids[s.i] === 'sofa' ? LEGS : 0), s.z); else o.position.set(s.x, s.y, s.z);
      under = o;
    }
    for (const s of at) {
      if (s.y) continue;
      const { d } = things[s.i].freight;
      // Between the ends of the floor, since that is what they are hooked to.
      for (const k of d > 0.9 ? [-0.27, 0.27] : [0]) this.straps.add(strap(this.load, Math.max(TRAILER.deck.z0 + 0.06, s.z + k * Math.min(d, 1.6)), TRAILER.deck.w / 2, -0.01));
    }
  }


  /** Rolls after the bike. `ground` is the height under it. `straight` lines it up behind the bike, at the start of a scene. */
  follow(bike: Bike, ground: (z: number) => number, straight = false): void {
    const g = this.group, [hx, , hz] = TRAILER.hitch, h = bike.group.localToWorld(P.set(hx, BIKE.wheel, BIKE.back));
    if (straight) this.yaw = bike.group.rotation.y;
    else {
      // The wheels do not slip sideways: the axle is dragged straight at the hitch.
      const dx = h.x - g.position.x, dz = h.z - g.position.z, l = Math.hypot(dx, dz);
      if (l > 0.1) this.yaw = Math.atan2(dx, dz) - Math.atan2(hx, hz);
    }
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw), x = h.x - (hx * c + hz * s), z = h.z - (hz * c - hx * s);
    if (!straight) this.rolled += (x - g.position.x) * s + (z - g.position.z) * c;
    g.position.set(x, ground(z), z);
    // A big load rocks a little.
    g.quaternion.setFromEuler(E.set(0, this.yaw, 0.012 * Math.sin(this.rolled * 1.9) * (this.load.children.length ? 1 : 0.3), 'YXZ'));
    for (const w of this.wheels) w.rotation.x = this.rolled / TRAILER.wheel;
    g.updateMatrixWorld(true);
  }
}
