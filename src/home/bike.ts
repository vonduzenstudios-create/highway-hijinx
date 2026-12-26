import {
  BufferGeometry, BoxGeometry, CatmullRomCurve3, CylinderGeometry, Group, LatheGeometry, Mesh, MeshStandardMaterial, Quaternion, TorusGeometry, TubeGeometry, Vector2, Vector3,
  type Material,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { phone, poleCamera } from './gear';

/** His old cruiser, in metres: x left, y up, z ahead, the ground under the pedals at 0. */
export const BIKE = {
  wheel: 0.33, back: -0.47, front: 0.62, crank: { y: 0.29, r: 0.165, out: 0.12 }, saddle: [0, 0.91, -0.23], rack: { y: 0.735, z0: -0.86, z1: -0.38 },
  /** The steering axis: a point on it, and how far it leans back. */
  head: [0, 0.86, 0.405], rake: 0.36, grip: [0.29, 1.05, 0.2],
} as const;
type P = readonly [number, number, number];
const V = (p: P) => new Vector3(...p);

const tube = (pts: P[], r: number, n = 20) => (pts.length === 2
  ? new TubeGeometry(new CatmullRomCurve3([V(pts[0]), V(pts[0]).lerp(V(pts[1]), 0.5), V(pts[1])]), 1, r, 10) : new TubeGeometry(new CatmullRomCurve3(pts.map(V)), n, r, 10));
const rod = (r: number, l: number, at: P, axis: 'x' | 'y' | 'z' = 'x', n = 14) => { const g = new CylinderGeometry(r, r, l, n); if (axis === 'x') g.rotateZ(Math.PI / 2); if (axis === 'z') g.rotateX(Math.PI / 2); return g.translate(...at); };
const join = (parts: BufferGeometry[]) => mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)))!;
/** The same part on both sides. */
const both = (f: (s: number) => BufferGeometry) => [f(1), f(-1)];

/** An old bicycle with a rack for the shopping. Wheels, pedals and handlebar turn. */
export class Bike {
  readonly group = new Group();
  /** What is strapped to the rack goes in here; its floor is at y 0. */
  readonly load = new Group();
  private wheels: Group[] = [];
  private steering = new Group();
  private crank = new Group();
  private pedals: Group[] = [];
  /** Metres rolled, how far the handlebar is turned to the left, how far it leans to the left, and the pedals' own turn. */
  rolled = 0; steer = 0; lean = 0; turned = 0;

  constructor() {
    const g = this.group, B = BIKE, paint = new MeshStandardMaterial({ color: 0x14202b, roughness: 0.32, metalness: 0.25 }), chrome = new MeshStandardMaterial({ color: 0xb4b8bb, roughness: 0.24, metalness: 0.95 });
    const rubber = new MeshStandardMaterial({ color: 0x101010, roughness: 0.9 }), leather = new MeshStandardMaterial({ color: 0x3b2114, roughness: 0.6 }), red = new MeshStandardMaterial({ color: 0x9c1512, roughness: 0.35 });
    const put = (to: Group, parts: BufferGeometry[], m: Material) => { const o = new Mesh(join(parts), m); o.castShadow = o.receiveShadow = true; to.add(o); return o; };
    const c: P = [0, B.crank.y, 0], top: P = [0, 0.74, -0.165], [, hy, hz] = B.head, low: P = [0, 0.62, hz + (hy - 0.62) * Math.tan(B.rake)], axle: P = [0, B.wheel, B.back];
    // Frame with the two swept tubes of a cruiser.
    put(g, [
      tube([c, top], 0.017), tube([c, [0, 0.42, 0.28], low], 0.019), tube([top, [0, 0.79, 0.12], [0, hy - 0.05, hz + 0.01]], 0.017), tube([[0, 0.56, -0.1], [0, 0.66, 0.15], [0, hy - 0.13, hz + 0.045]], 0.013),
      tube([[0, hy + 0.02, hz - 0.01], low], 0.024), rod(0.03, 0.08, c),
      ...both((s) => tube([[s * 0.02, c[1], -0.03], [s * 0.05, 0.3, -0.2], [s * 0.062, axle[1], axle[2]]], 0.01)), ...both((s) => tube([[s * 0.014, 0.71, -0.17], [s * 0.05, 0.55, -0.31], [s * 0.062, axle[1], axle[2]]], 0.008)),
    ], paint);
    put(g, [rod(0.013, 0.17, [0, 0.81, -0.19], 'y'), ...both((s) => rod(0.02, 0.012, [s * 0.07, axle[1], axle[2]]))], chrome);
    // Rack, with its stays.
    const r = B.rack;
    put(g, [
      ...both((s) => tube([[s * 0.085, r.y - 0.02, r.z0], [s * 0.085, r.y - 0.02, r.z1 + 0.06], [s * 0.02, r.y - 0.03, r.z1 + 0.16]], 0.006)), ...[0, 0.33, 0.66, 1].map((k) => rod(0.005, 0.17, [0, r.y - 0.02, r.z0 + k * (r.z1 - r.z0)])),
      ...both((s) => tube([[s * 0.085, r.y - 0.02, -0.52], [s * 0.066, axle[1], axle[2]]], 0.005)), ...both((s) => tube([[s * 0.085, r.y - 0.02, -0.75], [s * 0.066, axle[1], axle[2]]], 0.005)),
    ], chrome);
    // A broad saddle on two springs.
    const seat = new BoxGeometry(0.2, 0.06, 0.27, 10, 3, 14), a = seat.attributes.position;
    for (let i = 0; i < a.count; i++) {
      const x = a.getX(i), y = a.getY(i), z = a.getZ(i), u = z / 0.27 + 0.5, w = 0.24 + 0.76 * (1 - Math.min(1, Math.max(0, (u - 0.1) / 0.75))) ** 0.9 * Math.min(1, 0.55 + u * 4);
      a.setXYZ(i, x * w, y * (1 - 0.55 * (Math.abs(x) / 0.1) ** 2 * (y > 0 ? 1 : 0)) + 0.018 * (u - 0.5) ** 2 * 4, z);
    }
    seat.computeVertexNormals(); put(g, [seat.translate(B.saddle[0], B.saddle[1] - 0.03, B.saddle[2])], leather);
    put(g, both((s) => rod(0.018, 0.05, [s * 0.055, 0.845, -0.31], 'y')), chrome);
    // Mudguard behind, a lamp on it, and the kickstand.
    const guard = (z: number, from: number, to: number) => { const t = new TorusGeometry(B.wheel + 0.022, 0.03, 6, 26, to - from); t.scale(1, 1, 0.9).rotateZ(from).rotateY(-Math.PI / 2); return t.translate(0, B.wheel, z); };
    put(g, [guard(B.back, 0.35, 2.7)], paint);
    put(g, [rod(0.022, 0.02, [0, 0.62, -0.79], 'z')], red);
    this.stand = put(new Group(), [tube([[0.03, 0.27, -0.12], [0.16, 0.02, -0.16]], 0.007)], chrome); g.add(this.stand);

    // Everything that turns with the handlebar hangs in a group on the steering axis.
    const f = this.steering, axis = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), -B.rake); f.position.set(0, hy, hz); f.quaternion.copy(axis); g.add(f);
    const inv = axis.clone().invert(), fork = new Group(); fork.position.copy(V(B.head).negate().applyQuaternion(inv)); fork.quaternion.copy(inv); f.add(fork);
    const hub: P = [0, B.wheel, B.front];
    put(fork, [...both((s) => tube([[s * 0.03, 0.64, 0.5], [s * 0.052, 0.5, 0.555], [s * 0.056, hub[1], hub[2]]], 0.012)), rod(0.03, 0.1, [0, 0.66, 0.488]), guard(B.front, 0.75, 2.5)], paint);
    const bar: P[] = [[0.31, 1.045, 0.13], [0.29, 1.06, 0.24], [0.2, 1.065, 0.36], [0.08, 1.01, 0.375], [0, 1.0, 0.36]];
    put(fork, [tube([...bar, ...bar.slice(0, 4).reverse().map(([x, y, z]) => [-x, y, z] as P)], 0.011, 48), rod(0.014, 0.17, [0, 0.93, 0.383], 'y'), rod(0.028, 0.03, [0.13, 1.055, 0.36], 'y')], chrome);
    put(fork, both((s) => tube([[s * 0.316, 1.043, 0.1], [s * 0.291, 1.06, 0.235]], 0.017)), leather);
    const lampGlass = new MeshStandardMaterial({ color: 0xdfe6ea, roughness: 0.1, metalness: 0.4 }); put(fork, [new LatheGeometry([new Vector2(0, 0), new Vector2(0.03, 0.012), new Vector2(0.043, 0.06)], 18).rotateX(Math.PI / 2).translate(0, 0.9, 0.44)], chrome); put(fork, [rod(0.041, 0.006, [0, 0.9, 0.499], 'z', 20)], lampGlass);
    // His phone on the handlebar, its screen to him, and room for a better camera on a pole at the back.
    const p = phone(), clamp = new Group(); clamp.position.set(0, 1.055, 0.375); clamp.rotation.set(0.75, Math.PI, 0, 'YXZ'); p.position.set(0, 0.075, 0.012); clamp.add(p); fork.add(clamp);
    put(fork, [rod(0.017, 0.045, [0, 1.005, 0.362]), tube([[0, 1.0, 0.362], [0, 1.09, 0.4]], 0.007)], rubber);
    // Beside the rack, clear of what is stacked on it.
    this.pole.position.set(-0.25, r.y - 0.02, r.z0 + 0.03); this.pole.rotation.set(-0.12, Math.PI, 0.05, 'YXZ'); this.pole.visible = false; this.pole.add(new Mesh(rod(0.007, 0.17, [-0.085, 0, 0]), chrome)); g.add(this.pole);
    // Wheels: tyre, rim and spokes.
    for (const [to, at] of [[g, axle], [fork, hub]] as const) {
      const w = new Group(); w.position.set(...at); to.add(w); this.wheels.push(w);
      put(w, [new TorusGeometry(B.wheel - 0.024, 0.024, 10, 48).rotateY(Math.PI / 2)], rubber);
      const spokes: BufferGeometry[] = [new TorusGeometry(B.wheel - 0.052, 0.009, 6, 48).rotateY(Math.PI / 2), rod(0.018, 0.09, [0, 0, 0])];
      for (let i = 0; i < 28; i++) { const t = (i / 28) * Math.PI * 2, l = B.wheel - 0.055, s = new CylinderGeometry(0.0011, 0.0011, l, 3).translate(0, l / 2, 0); s.rotateZ((i % 2 ? 1 : -1) * 0.09).rotateX(t).translate((i % 2 ? 1 : -1) * 0.026, 0, 0); spokes.push(s); }
      put(w, spokes, chrome);
    }
    const k = this.crank; k.position.set(...c); g.add(k);
    const ring = new TorusGeometry(0.085, 0.007, 5, 30).rotateY(Math.PI / 2).translate(-0.045, 0, 0);
    put(k, [ring, ...[0, 1, 2].map((i) => { const b = new BoxGeometry(0.004, 0.17, 0.018); return b.rotateX((i * Math.PI) / 3).translate(-0.045, 0, 0); }), ...both((s) => rod(0.009, B.crank.r, [s * 0.062, (s * B.crank.r) / 2, 0], 'y'))], chrome);
    put(g, [-1, 1].map((s) => rod(0.004, 0.47, [-0.045, 0.3 + s * 0.065, -0.235], 'z', 5)), chrome);
    for (const s of [1, -1]) { const p = new Group(); p.position.set(s * B.crank.out, s * B.crank.r, 0); put(p, [new BoxGeometry(0.09, 0.02, 0.075)], rubber); k.add(p); this.pedals.push(p); }
    this.load.position.set(0, r.y, (r.z0 + r.z1) / 2 - 0.02); g.add(this.load);
    this.pose();
  }
  private readonly stand: Mesh;
  /** The camera that sees all round, once he has one. */
  readonly pole = poleCamera();

  /** Stands on its kickstand, leaning a little to the left. */
  set parked(on: boolean) { this.stand.visible = on; if (on) { this.lean = 0.11; this.steer = 0.35; } }

  /** Puts every part where the numbers say. */
  pose(): void {
    const spin = this.rolled / BIKE.wheel;
    for (const w of this.wheels) w.rotation.x = spin;
    this.crank.rotation.x = this.turned;
    for (const p of this.pedals) p.rotation.x = -this.turned;
    this.steering.quaternion.setFromAxisAngle(X, -BIKE.rake).multiply(Q.setFromAxisAngle(Y, this.steer));
    this.group.updateMatrixWorld(true);
  }

  /** Stands it on the ground at a point, pointing along `yaw`. */
  place(at: Vector3, yaw: number): void {
    this.group.position.copy(at); this.group.rotation.set(0, yaw, -this.lean, 'YXZ');
    this.pose();
  }

  /** Where a hand holds the bar, and where a foot stands, in the bike's own frame. `s` is 1 for the left. */
  grip(s: number, out: Vector3): Vector3 {
    const [x, y, z] = BIKE.grip;
    return out.set(s * x, y, z).sub(H).applyQuaternion(Q.setFromAxisAngle(AXIS, this.steer)).add(H);
  }
  pedal(s: number, out: Vector3): Vector3 {
    const { y, r, out: x } = BIKE.crank;
    return out.set(s * x, y + s * r * Math.cos(this.turned), s * r * Math.sin(this.turned));
  }
}
const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Q = new Quaternion(), H = V(BIKE.head), AXIS = new Vector3(0, Math.cos(BIKE.rake), -Math.sin(BIKE.rake));
