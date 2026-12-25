import { Euler, Matrix4, Quaternion, Vector3, type Camera, type Mesh, type Object3D, type Scene } from 'three';
import type { Joint } from '../round/runner';
import type { Stance } from '../round/stance';
import type { Vehicle } from '../vehicles/vehicle';
import type { ItemDef } from './catalog';
import { model } from './stock';

/** Seconds from grabbing something on the passenger seat until it is ready to throw, and from there to letting go. */
const GRAB = 0.24, SWEEP = 0.19;
/** Seconds until the hand is back on the wheel. */
const BACK = 0.34;
const ease = (x: number) => { const t = x < 0 ? 0 : x > 1 ? 1 : x; return t * t * (3 - 2 * t); };

/** Where the wrist goes, from the seat in the car's frame: the passenger seat, up by the shoulder, past the chin, out of the window. */
const SEAT = new Vector3(-0.44, 0.2, 0.2), READY = new Vector3(-0.27, 0.42, 0.33), PAST = new Vector3(0.02, 0.6, 0.5), OUT = new Vector3(0.42, 0.52, 0.24);
/** The same leaning out and looking back, from the eyes in the camera's frame. */
const HELD = new Vector3(0.3, -0.3, -0.42), DRAWN = new Vector3(0.34, -0.12, -0.24), FLUNG = new Vector3(-0.02, -0.06, -0.62), SHOULDER = new Vector3(0.17, -0.24, 0.05);

const A = new Vector3(), B = new Vector3(), C = new Vector3(), W = new Vector3(), Q = new Quaternion(), T = new Quaternion(), M = new Matrix4(), E = new Euler();
const curve = (a: Vector3, b: Vector3, c: Vector3, t: number, out: Vector3) => out.set(0, 0, 0).addScaledVector(a, (1 - t) ** 2).addScaledVector(b, 2 * t * (1 - t)).addScaledVector(c, t * t);

/**
 * His right arm at the wheel: takes something off the passenger seat, winds up, and flings it across his body out of
 * the driver's window. Runs without a screen; `pose()` and `carry()` only draw.
 */
export class ThrowingArm {
  /** 0 on the wheel .. 1 ready to throw. */
  private ready = 0;
  /** 0 .. 1 through the fling, or -1. */
  private sweep = -1;
  private back = 1;
  private power = 0;
  private charge = 0;
  private held: Object3D | null = null;
  private def: ItemDef | null = null;
  /** Something is on its way out of the window. */
  get busy(): boolean { return this.power > 0; }

  reset(): void { this.ready = this.power = this.charge = 0; this.sweep = -1; this.back = 1; this.hide(); }

  /** Lets fly as soon as the hand has got hold of the thing. */
  fling(power: number): void { if (!this.busy) this.power = power; }

  /** `hold` while the player winds up or has it ready. Returns the power at the moment the thing leaves the hand, otherwise 0. */
  step(dt: number, hold: boolean, charge: number): number {
    if (this.sweep < 0) this.charge = this.busy ? this.charge : charge;
    if (this.sweep >= 0) {
      this.sweep += dt / SWEEP;
      if (this.sweep < 1) return 0;
      const p = this.power;
      this.sweep = -1; this.ready = this.power = this.back = this.charge = 0;
      return p;
    }
    this.back = Math.min(1, this.back + dt / BACK);
    if (this.back < 1) return 0;
    this.ready = Math.max(0, Math.min(1, this.ready + (hold || this.busy ? dt : -dt) / GRAB));
    if (this.busy && this.ready >= 1) this.sweep = 0;
    return 0;
  }

  /** Puts his arm, and the shoulders that follow it, into a stance that has him at the wheel. `lean` 0..1 is out of the window. */
  pose(car: Vehicle, camera: Camera, lean: number, s: Stance): void {
    const [x, y, z] = car.spec.seat, go = ease(this.sweep), out = 1 - ease(this.back);
    const place = (p: Vector3, to: Vector3) => to.set(p.x + x, p.y + y, p.z + z).applyMatrix4(car.matrix);
    const wheel = A.copy(s.ends[1]);
    const ready = place(W.copy(READY).add(B.set(-0.06, 0.05, -0.08).multiplyScalar(this.charge)), new Vector3());
    if (this.sweep >= 0) curve(ready, place(PAST, B), place(OUT, C), this.sweep ** 1.4, s.ends[1]);
    else if (out > 0) curve(wheel, place(PAST, B), place(OUT, C), out, s.ends[1]);
    else if (this.ready > 0) {
      const r = ease(this.ready), seat = place(SEAT, B);
      if (r < 0.5) s.ends[1].lerp(seat, ease(r * 2)); else s.ends[1].copy(seat).lerp(ready, ease(r * 2 - 1));
    }
    // Shoulders lead the arm: turned away to wind up, round to the window to throw.
    const turn = (this.sweep >= 0 ? -0.22 + 0.8 * go : out > 0 ? 0.58 * out : -0.22 * ease(this.ready));
    Q.setFromAxisAngle(B.setFromMatrixColumn(car.matrix, 1), turn); s.chest.premultiply(Q);
    Q.setFromAxisAngle(B, turn * 0.5); s.spine.premultiply(Q);
    if (this.sweep >= 0 || out > 0) s.poles[1].set(-0.35, -0.6, 0.6).applyQuaternion(T.setFromRotationMatrix(car.matrix));
    if (lean <= 0) return;

    // Out of the window: trunk tipped over the sill, facing back, the shoulder just below the eyes.
    const k = ease(lean), eye = camera.position, way = (p: Vector3, to: Vector3) => to.copy(p).applyQuaternion(camera.quaternion).add(eye);
    B.set(0, 0, -1).applyQuaternion(camera.quaternion);
    const round = Math.atan2(B.x, B.z);
    s.pelvis.slerp(T.setFromEuler(E.set(0, round, 0.75, 'YXZ')), k);
    s.spine.slerp(T.setFromEuler(E.set(0, round, 0.6, 'YXZ')), k);
    s.chest.slerp(T.setFromEuler(E.set(0.05, round - 0.25 + (this.sweep >= 0 ? 0.6 * go : 0.6 * out), 0.35, 'YXZ')), k);
    B.copy(s.hips); s.hips.set(0, 0, 0);
    const from = s.root(1, new Vector3());
    s.hips.copy(B).lerp(way(SHOULDER, C).sub(from), k);
    // The left hand holds on to the car.
    s.ends[0].lerp(C.set(car.spec.width / 2 + 0.02, car.spec.beltY + 0.05, z + 0.3).applyMatrix4(car.matrix), k);
    const hand = W.copy(HELD).lerp(DRAWN, this.charge);
    way(this.sweep >= 0 ? curve(W.clone(), B.set(0.24, 0.12, -0.36), FLUNG, this.sweep ** 1.4, hand) : out > 0 ? hand.copy(HELD).lerp(FLUNG, out) : hand, C);
    s.ends[1].lerp(C, k);
    s.poles[1].lerp(B.set(0.7, -0.7, 0.2).applyQuaternion(camera.quaternion), k);
  }

  /** Puts the thing in his hand, once the arm has been posed. */
  carry(scene: Scene, def: ItemDef | null, hand: Joint, elbow: Joint, car: Vehicle, lean: number): void {
    // Until it has been let go, what he holds stays what he took.
    if (def !== this.def && !this.busy) {
      this.held?.removeFromParent();
      this.held = def && model(def); this.def = def;
      this.held?.traverse((o) => { (o as Mesh).castShadow = false; });
      if (this.held) scene.add(this.held);
    }
    const h = this.held, d = this.def;
    if (!h || !d) return;
    // With his head out of the window he keeps one ready in his hand.
    h.visible = this.sweep >= 0 || (this.back >= 1 && (this.ready > 0.5 || lean > 0.5));
    if (!h.visible) return;
    const size = d.held ?? d.size, along = B.subVectors(hand.p, elbow.p).normalize();
    h.position.copy(hand.p).addScaledVector(along, 0.09 + size * 0.55);
    // Big things hang lower, out of the way of the road.
    C.setFromMatrixColumn(car.matrix, 1); h.position.addScaledVector(C, size * 0.35 - Math.max(0, size - 0.16) * 3);
    h.quaternion.setFromRotationMatrix(M.copy(car.matrix)).multiply(T.setFromEuler(E.set(-0.3 * this.charge, 0.4 + 1.2 * Math.max(0, this.sweep), 0.1 - 0.9 * Math.max(0, this.sweep))));
  }

  hide(): void { this.held?.removeFromParent(); this.held = this.def = null; }
}
