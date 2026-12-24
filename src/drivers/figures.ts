import {
  CapsuleGeometry, Color, Group, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, SphereGeometry, TorusGeometry,
  Vector3, type BufferGeometry,
} from 'three';
import type { DriverBrain } from './brain';

const CAP = 64;
const SKIN = [0xe0ac8a, 0xc68863, 0x8d5a3b, 0x5b3823, 0xf0c5a5];
const HAIR = [0x17120f, 0x3b2618, 0x6d4a2a, 0x9a9590, 0xa8793f];
const SHIRT = [0x2b3a55, 0x7a2222, 0xd9d6cf, 0x1c1d20, 0x39593f, 0xc0a24a, 0x59748c];

const A = new Vector3(), B = new Vector3(), C = new Vector3(), T = new Vector3(), Q = new Quaternion(), S = new Vector3(), M = new Matrix4();
const UP = new Vector3(0, 1, 0), acc = new Vector3(), gaze = new Vector3();
const col = new Color();

interface Pose { lean: Vector3; vel: Vector3; arms: number; look: Vector3 }

/**
 * Stand-in people behind the wheel. They already sway with the g-forces, grip the wheel, look up
 * at what is coming and throw their arms over their face. The driver thread replaces the bodies.
 */
export class DriverFigures {
  readonly group = new Group();
  private parts: Record<string, InstancedMesh> = {};
  private poses = new WeakMap<DriverBrain, Pose>();

  constructor() {
    const add = (k: string, g: BufferGeometry, rough: number, per = 1) => {
      const m = new InstancedMesh(g, new MeshStandardMaterial({ roughness: rough }), CAP * per);
      m.frustumCulled = false; m.count = 0; this.parts[k] = m; this.group.add(m);
      m.setColorAt(0, col);
    };
    add('head', new SphereGeometry(0.105, 18, 14).scale(0.86, 1.15, 1), 0.6);
    add('hair', new SphereGeometry(0.112, 16, 10, 0, Math.PI * 2, 0, 1.75).scale(0.9, 1.12, 1).rotateX(-0.45), 0.9);
    add('torso', new CapsuleGeometry(0.17, 0.3, 6, 14).scale(1.1, 1, 0.72), 0.9);
    add('limb', new CapsuleGeometry(0.045, 0.2, 4, 10), 0.85, 4);
    add('hand', new SphereGeometry(0.048, 10, 8), 0.6, 2);
    add('wheel', new TorusGeometry(0.185, 0.015, 8, 28), 0.7);
  }

  update(brains: Iterable<DriverBrain>, dt: number): void {
    let n = 0;
    const step = Math.min(dt, 0.03);
    for (const b of brains) {
      const v = b.car;
      if (n >= CAP || v.slot < 0) continue;
      let p = this.poses.get(b);
      if (!p) this.poses.set(b, (p = { lean: new Vector3(), vel: new Vector3(), arms: 0, look: new Vector3(0, 0, 1) }));
      // Felt acceleration in the car's frame pushes the body the other way, against the belt.
      acc.copy(v.accel).clampLength(0, 260).transformDirection(M.copy(v.matrix).transpose()).multiplyScalar(-Math.min(260, v.accel.length()));
      p.vel.x += (acc.x * 0.5 - p.lean.x * 170 - p.vel.x * 15) * step;
      p.vel.z += (acc.z * 0.5 - p.lean.z * 170 - p.vel.z * 15) * step;
      p.lean.addScaledVector(p.vel, step);
      p.lean.x = Math.max(-0.28, Math.min(0.28, p.lean.x)); p.lean.z = Math.max(-0.08, Math.min(0.36, p.lean.z));
      const slump = b.mood === 'stunned' ? 0.12 : 0;
      p.arms += ((b.mood === 'brace' ? 1 : 0) - p.arms) * Math.min(1, dt * 14);
      gaze.set(0, b.mood === 'stunned' ? -0.6 : -0.08, 1);
      if (b.gaze && b.mood !== 'stunned') { v.toLocal(b.gaze, gaze).sub(T.set(v.spec.seat[0], v.spec.seat[1] + 0.7, v.spec.seat[2])).normalize(); gaze.z = Math.max(0.15, gaze.z); }
      p.look.lerp(gaze.normalize(), Math.min(1, dt * 7)).normalize();

      const [sx, sy, sz] = v.spec.seat, id = v.body.id;
      const hx = sx + p.lean.x, hz = sz - 0.1 + p.lean.z + slump;
      this.seg('torso', n, v.matrix, A.set(sx, sy + 0.08, sz - 0.14), B.set(sx + p.lean.x * 0.7, sy + 0.5, sz - 0.2 + p.lean.z * 0.7 + slump * 0.7), 0.64, SHIRT[id % SHIRT.length]);
      const head = C.set(hx, sy + 0.72 - slump * 0.6 - p.lean.z * 0.2, hz - 0.08);
      Q.setFromUnitVectors(T.set(0, 0, 1), p.look);
      for (const k of ['head', 'hair']) {
        M.compose(head, Q, S.setScalar(1)).premultiply(v.matrix);
        this.parts[k].setMatrixAt(n, M);
        this.parts[k].setColorAt(n, col.set(k === 'head' ? SKIN[id % SKIN.length] : HAIR[(id * 7) % HAIR.length]));
      }
      const wy = sy + 0.38, wz = sz + 0.4;
      M.makeRotationX(-0.45).setPosition(sx, wy, wz).premultiply(v.matrix);
      M.multiply(new Matrix4().makeRotationZ(v.controls.steer * 6));
      this.parts.wheel.setMatrixAt(n, M); this.parts.wheel.setColorAt(n, col.set(0x0b0b0c));
      const turn = v.controls.steer * 3;
      for (const s of [1, -1]) {
        const i = s > 0 ? 0 : 1;
        const sh = new Vector3(sx + s * 0.2 + p.lean.x * 0.7, sy + 0.55, sz - 0.18 + p.lean.z * 0.7);
        const onWheel = new Vector3(sx + s * 0.18 * Math.cos(turn), wy + 0.05 + s * 0.18 * Math.sin(turn), wz - 0.03);
        const guard = new Vector3(hx + s * 0.07, head.y + 0.03, head.z + 0.22);
        const hand = onWheel.lerp(guard, p.arms);
        const elbow = sh.clone().add(hand).multiplyScalar(0.5).add(T.set(s * 0.1, -0.11 + p.arms * 0.04, -0.02));
        const shirt = SHIRT[id % SHIRT.length];
        this.seg('limb', n * 4 + i * 2, v.matrix, sh, elbow, 0.29, shirt);
        this.seg('limb', n * 4 + i * 2 + 1, v.matrix, elbow, hand, 0.29, id % 2 ? shirt : SKIN[id % SKIN.length]);
        M.makeTranslation(hand.x, hand.y, hand.z).premultiply(v.matrix);
        this.parts.hand.setMatrixAt(n * 2 + i, M); this.parts.hand.setColorAt(n * 2 + i, col.set(SKIN[id % SKIN.length]));
      }
      n++;
    }
    for (const [k, m] of Object.entries(this.parts)) {
      m.count = n * (k === 'limb' ? 4 : k === 'hand' ? 2 : 1);
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
  }

  /** Stretches a capsule of natural length `len` between two points in the car's frame. */
  private seg(part: string, i: number, frame: Matrix4, a: Vector3, b: Vector3, len: number, color: number): void {
    T.subVectors(b, a); const l = T.length();
    Q.setFromUnitVectors(UP, T.divideScalar(l || 1));
    M.compose(new Vector3().addVectors(a, b).multiplyScalar(0.5), Q, S.set(1, Math.max(0.5, (l + 0.09) / len), 1)).premultiply(frame);
    this.parts[part].setMatrixAt(i, M);
    this.parts[part].setColorAt(i, col.set(color));
  }
}
