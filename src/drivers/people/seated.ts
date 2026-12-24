import { Matrix4, Quaternion, Vector3 } from 'three';
import type { Vehicle } from '../../vehicles/vehicle';
import { bagFront, noseOf, type BagShape } from './airbag';
import { bone, HEAD, UPPER, type Pose, type Skeleton } from './rig';

export const WHEEL = { y: 0.36, z: 0.4, radius: 0.185, tilt: 0.42 };
const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0), Z = new Vector3(0, 0, 1);
const f = new Vector3(), t = new Vector3(), h = new Vector3(), d = new Vector3(), up = new Vector3(), q = new Quaternion(), q2 = new Quaternion(), m = new Matrix4();
const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const TRUNK = UPPER;

/** What the figure in the seat is being asked to do. */
export interface SeatedWish {
  /** Point to look at in the car's frame, or null for the road. */
  look: Vector3 | null;
  /** 0 limp .. 1 awake and holding on. */
  tone: number;
  /** Arms thrown up in front of the face. */
  guard: number;
  /** Pressed back into the seat, arms locked against the wheel. */
  stiff: number;
  /** Shrinking down and away behind the wheel, 0..1. */
  duck: number;
  /** One hand leaves the wheel: 'lap' is a phone held low, 'head' a hand to a sore head. */
  spare: 'wheel' | 'lap' | 'head' | 'horn';
  /** The airbag in front of them, once it has fired, and for how long. */
  bag: BagShape | null; fired: number;
}

/** A swinging part of the body: an angle on a damped spring. */
class Swing {
  a = 0; v = 0;
  step(push: number, rest: number, k: number, c: number, lo: number, hi: number, dt: number): void {
    this.v += (push - (this.a - rest) * k - this.v * c) * dt;
    this.a += this.v * dt;
    // Belt, seat back and joints stop hard but give a little.
    if (this.a > hi) { this.a = hi; this.v *= -0.2; } else if (this.a < lo) { this.a = lo; this.v *= -0.25; }
  }
}

/**
 * Someone held by a seat belt. Trunk and head swing on springs driven by the acceleration the car
 * really feels, so a rear-end hit whips the head back and a frontal one folds the body forward.
 */
export class SeatedBody {
  private trunkF = new Swing(); private trunkS = new Swing();
  private headF = new Swing(); private headS = new Swing();
  private yaw = 0; private pitch = 0; private turn = 0;
  private tone = 1; private guard = 0; private duck = 0; private side = 1; private lost = 0; private spare = 0;
  private hands = [new Vector3(), new Vector3()]; private handV = [new Vector3(), new Vector3()];
  private fresh = true;
  /** How deep the face and the chest are in the bag, metres, and how fast they go in. */
  private face = 0; private faceV = 0; private chest = 0; private chestV = 0;
  private flung = false; private recoil = 0;
  private nose = new Vector3(); private was = new Vector3(); private rate = new Vector3();
  /** How hard the bag presses on the face, 0..1. */
  press = 0;
  /** What the skull feels, in the car's frame, m/s². */
  readonly jolt = new Vector3();

  /** Leaves the finished pose in the car's frame. */
  update(v: Vehicle, sk: Skeleton, seat: Vector3, wish: SeatedWish, dt: number, pose: Pose): void {
    const n = Math.max(1, Math.ceil(dt / 0.006)), hs = dt / n;
    const len = Math.min(320, v.accel.length());
    f.copy(v.accel);
    if (len > 0) f.setLength(len);
    f.transformDirection(m.copy(v.matrix).transpose()).multiplyScalar(len);
    // Gravity counts once the car is on its side or roof.
    up.set(v.matrix.elements[1], v.matrix.elements[5], v.matrix.elements[9]).multiplyScalar(9.81);
    this.tone += (wish.tone - this.tone) * Math.min(1, dt * 5);
    const s = 0.12 + 0.88 * this.tone, hard = 1 + wish.stiff * 1.6, limp = 1 - this.tone, bag = wish.bag;
    if (bag && !this.flung) this.fling(seat);
    // They shrink away from the side it comes from.
    if (wish.duck < 0.05 && wish.look) this.side = wish.look.x > seat.x ? -1 : 1;
    this.duck += (wish.duck - this.duck) * Math.min(1, dt * 14);
    const D = this.duck;
    // The cushion pushes back harder the deeper they sink in, and its cloth arrives at 60 km/h.
    const hard1 = bag ? bag.pressure : 0;
    // Cloth has no give at first, then the gas throws the head back out.
    const punch = this.face > 0 ? Math.min(4600, hard1 * (this.face * 13000 + Math.max(0, this.faceV) * 90 + (this.faceV < 0.4 ? 2300 : 0))) : 0;
    const shove = this.chest > 0 ? Math.min(900, hard1 * (this.chest * 700 + Math.max(0, this.chestV) * 14 + (this.chestV < 0 ? 60 : 0))) : 0;
    // Thrown off the bag, the head whips back until the neck stops it.
    this.recoil = this.face > 0 ? 0.2 : Math.max(0, this.recoil - dt);
    const loose = 1 - 0.75 * Math.min(1, this.recoil / 0.1);
    for (let i = 0; i < n; i++) {
      this.trunkF.step(-f.z * 1.7 - up.z * limp - shove - punch * 0.05, limp * 0.34 + D * 0.12, 95 * s * hard + 1500 * Math.max(0, this.trunkF.a - 0.18), 13 * (0.5 + s), -0.1, 0.72, hs);
      this.trunkS.step(-f.x * 1.5 - up.x * limp, limp * 0.22 * Math.sign(this.trunkS.a || 1) + D * 0.16 * this.side, 90 * s * hard, 12 * (0.5 + s), -0.6, 0.6, hs);
      this.headF.step(-f.z * 2.2 * loose - up.z * 2 * limp - punch, (limp * 0.6 + D * 0.3) * loose, 170 * s * hard * loose, 17 * (0.5 + s) * (0.4 + 0.6 * loose), -0.85, 0.8, hs);
      this.headS.step(-f.x * 2.6 - up.x * 2 * limp, limp * 0.35 * Math.sign(this.headS.a || 1) + D * 0.25 * this.side, 160 * s * hard, 16 * (0.5 + s), -0.8, 0.8, hs);
    }
    if (bag && wish.fired < 0.45) this.lost = 1; else if (len > 70) this.lost = Math.min(1, this.lost + dt * 25); else this.lost = Math.max(0, this.lost - dt * 1.4);

    // Eyes go first, the head follows, the shoulders help for a long way round.
    let wy = 0, wp = -0.05;
    if (wish.look && this.tone > 0.5) {
      d.copy(wish.look).sub(t.set(seat.x, seat.y + 0.72, seat.z));
      wy = clamp(Math.atan2(d.x, d.z), -1.9, 1.9); wp = clamp(Math.atan2(d.y, Math.hypot(d.x, d.z)), -1.1, 1);
    }
    if (wish.spare === 'lap') { wy = -0.35; wp = -0.62; }
    // A fright snaps the head round; otherwise it drifts there.
    const k = Math.min(1, dt * (wish.stiff || wish.duck > 0.05 ? 13 : 7));
    this.yaw += (clamp(wy, -1.25, 1.25) * 0.85 - this.yaw) * k; this.pitch += (clamp(wp, -0.75, 0.6) * 0.8 - this.pitch) * k;
    this.turn += ((Math.abs(wy) > 0.9 ? Math.sign(wy) * 0.35 : 0) - this.turn) * k * 0.5;

    pose.rest(sk);
    const lean = -0.36 + this.trunkF.a - wish.stiff * 0.05;
    q.setFromAxisAngle(X, -0.3); pose.rot[bone.hips].copy(q);
    q.setFromAxisAngle(Z, -this.trunkS.a * 0.9).multiply(q2.setFromAxisAngle(Y, this.turn)).multiply(q2.setFromAxisAngle(X, lean));
    for (const b of TRUNK) pose.rot[b].copy(q);
    // The upper back rounds as the body folds over the belt.
    q2.setFromAxisAngle(X, Math.max(0, this.trunkF.a) * 0.45 + 0.1);
    for (const b of TRUNK) if (b !== bone.spine) pose.rot[b].multiply(q2);
    const roll = this.trunkS.a * 0.35 + this.headS.a;
    q.setFromAxisAngle(Z, -roll * 0.6).multiply(q2.setFromAxisAngle(Y, this.yaw * 0.45 + this.turn)).multiply(q2.setFromAxisAngle(X, this.headF.a * 0.55 - this.pitch * 0.4 + Math.max(0, this.trunkF.a) * 0.4 - 0.02));
    pose.rot[bone.neck].copy(q);
    q.setFromAxisAngle(Z, -roll).multiply(q2.setFromAxisAngle(Y, this.yaw + this.turn)).multiply(q2.setFromAxisAngle(X, this.headF.a - this.pitch + Math.max(0, this.trunkF.a) * 0.6));
    for (const b of HEAD) pose.rot[b].copy(q);
    pose.eyeX = clamp(wy - this.yaw - this.turn, -0.5, 0.5) * this.tone; pose.eyeY = clamp(wp - this.pitch, -0.35, 0.35) * this.tone;
    // Hip joint sits a hand's width above the cushion.
    pose.hips.set(seat.x, seat.y + 0.1, seat.z - 0.02 + Math.max(0, this.trunkF.a) * 0.08);
    pose.solve(sk);
    this.meet(sk, seat, pose, bag, dt);

    // Feet: right on the pedals, left on the rest.
    const c = v.controls, brake = Math.max(c.brake, wish.stiff);
    const floor = Math.max(v.spec.clearance + 0.1, seat.y - 0.27);
    for (const [limb, s1] of [['legL', 1], ['legR', -1]] as const) {
      const press = s1 < 0 ? 0.05 * brake + 0.02 * c.throttle : 0.03 * wish.stiff;
      t.set(seat.x + s1 * 0.12 + (s1 < 0 && brake < 0.05 ? -0.05 : 0), floor + 0.11, seat.z + 0.74 + press);
      pose.reach(sk, limb, t, h.set(s1 * 0.22 + this.trunkS.a * 0.3, 1, 0.3));
      q.setFromAxisAngle(Y, s1 * 0.12).multiply(q2.setFromAxisAngle(X, -0.5 + (s1 < 0 ? 0.25 * brake : 0)));
      const side = s1 > 0 ? 'L' : 'R';
      pose.rot[bone[`foot${side}`]].copy(q); pose.rot[bone[`toe${side}`]].copy(q);
    }

    // Hands.
    this.guard += ((bag ? 0 : wish.guard) - this.guard) * Math.min(1, dt * 13);
    this.spare += ((wish.spare === 'wheel' ? 0 : 1) - this.spare) * Math.min(1, dt * 5);
    const grip = clamp(this.tone * 1.4 - 0.4, 0, 1) * (1 - this.lost), steer = clamp(handTurn(c.steer), -1.5, 1.5);
    const head = pose.pos[bone.head];
    for (const [i, s1] of [[0, 1], [1, -1]] as const) {
      const side = i ? 'R' : 'L', a = s1 * 1.12 + steer;
      // The rim runs through the fist: thumb along it, fingers over the far side.
      const thumb = up.set(-Math.cos(a) * s1, Math.abs(Math.sin(a)) * Math.cos(WHEEL.tilt), Math.sin(WHEEL.tilt));
      f.set(-s1 * 0.22, -0.3, 0.93).addScaledVector(thumb, -f.dot(thumb)).normalize();
      wheelPoint(seat, a, t).addScaledVector(f, -0.083).addScaledVector(d.crossVectors(f, thumb).normalize(), -s1 * 0.03);
      let fist = 0.7;
      if (i === 1 && this.spare > 0.01) {
        if (wish.spare === 'head') { h.copy(head).add(d.set(-0.09, 0.1, 0.05)); f.lerp(d.set(0.55, 0.8, 0.1), this.spare); thumb.lerp(d.set(0, 0.2, -1), this.spare); fist = 0.25; }
        else if (wish.spare === 'horn') { wheelPoint(seat, 0, h, 0.03); h.add(d.set(-0.02, 0, -0.1)); f.lerp(d.set(0.1, 0.35, 0.95), this.spare); fist = 0.1; }
        else { h.set(seat.x - 0.1, seat.y + 0.24, seat.z + 0.24); f.lerp(d.set(0.3, 0.35, 0.9), this.spare); thumb.lerp(d.set(-0.3, 0.9, 0), this.spare); fist = 0.5; }
        t.lerp(h, this.spare);
      }
      if (this.guard > 0.01) {
        h.copy(head).add(d.set(s1 * 0.1, 0.12 + i * 0.03, 0.2 + i * 0.05));
        t.lerp(h, this.guard); f.lerp(d.set(-s1 * 0.6, 0.75, 0.1), this.guard); thumb.lerp(d.set(-s1 * 0.2, 0.1, -1), this.guard); fist += (0.12 - fist) * this.guard;
      }
      const H = this.hands[i], V = this.handV[i];
      if (this.fresh) { H.copy(t); V.set(0, 0, 0); }
      if (grip < 0.99) {
        // Let go: the arm is a weight on the end of a string.
        h.set(seat.x + s1 * 0.13, seat.y + 0.17, seat.z + 0.2);
        for (let j = 0; j < n; j++) {
          d.copy(H).sub(h).multiplyScalar(-45); d.x -= v.accel.lengthSq() ? this.felt(v, 0) : 0; d.z -= this.felt(v, 2); d.y -= this.felt(v, 1);
          V.addScaledVector(d, hs).multiplyScalar(1 - 5 * hs); H.addScaledVector(V, hs);
        }
        H.x = clamp(H.x, seat.x - 0.75, seat.x + 0.42); H.y = clamp(H.y, seat.y + 0.12, seat.y + 0.95); H.z = clamp(H.z, seat.z + 0.06, seat.z + 0.68);
        fist += (0.3 - fist) * (1 - grip);
        f.lerp(d.set(-s1 * 0.2, -0.25, 0.95), 1 - grip);
      }
      H.lerp(t, this.guard > 0.3 ? Math.min(1, dt * 30) : grip > 0.99 ? Math.min(1, dt * 22) : grip * Math.min(1, dt * 9));
      if (bag) {
        // Hands go round the bag, not through it.
        const side1 = H.x - seat.x, room = bag.radius + 0.05, in_ = seat.z + WHEEL.z - bag.depth - 0.03;
        if (H.z > in_ && Math.abs(side1) < room) { const out = room - Math.abs(side1), back = H.z - in_; if (out < back) H.x += s1 * out; else H.z = in_; }
        else H.z = Math.min(H.z, seat.z + 0.5);
      }
      pose.reach(sk, i ? 'armR' : 'armL', H, h.set(s1 * (1.3 - 0.55 * grip), -0.3 - 0.5 * grip, -0.25));
      pose.aim(sk, side, f, thumb);
      pose.fist[i] = fist; pose.point[i] = 0;
    }
    this.fresh = false;
    pose.finish(sk);
  }

  /** The bag throws the arms off the wheel. */
  private fling(seat: Vector3): void {
    this.flung = true;
    for (const [i, s1] of [[0, 1], [1, -1]] as const) {
      this.handV[i].set(s1 * 4.5, 2.4, -5);
      this.hands[i].x = seat.x + s1 * Math.max(0.17, Math.abs(this.hands[i].x - seat.x));
    }
  }

  /** Where the face and the chest are against the bag, and what the skull goes through. */
  private meet(sk: Skeleton, seat: Vector3, pose: Pose, bag: BagShape | null, dt: number): void {
    const N = noseOf(sk, this.nose).sub(sk.rest[bone.head]).applyQuaternion(pose.rot[bone.head]).add(pose.pos[bone.head]);
    if (dt > 0) {
      d.subVectors(N, this.was).divideScalar(dt);
      if (this.was.lengthSq() > 0) this.jolt.subVectors(d, this.rate).divideScalar(Math.max(dt, 0.0025)); else d.set(0, 0, 0);
      this.rate.copy(d);
    }
    this.was.copy(N);
    if (!bag) { this.face = this.chest = this.press = 0; return; }
    // In the wheel's frame.
    const cs = Math.cos(WHEEL.tilt), sn = Math.sin(WHEEL.tilt);
    const deep = (p: Vector3) => {
      const y = p.y - seat.y - WHEEL.y, z = p.z - seat.z - WHEEL.z;
      return z * cs - y * sn + bagFront(bag, p.x - seat.x, y * cs + z * sn);
    };
    const a = deep(N), c = deep(d.set(0, 0.06, 0.13).applyQuaternion(pose.rot[bone.chest]).add(pose.pos[bone.chest]));
    if (dt > 0) { this.faceV = (a - this.face) / dt; this.chestV = (c - this.chest) / dt; }
    this.face = Math.max(0, a); this.chest = Math.max(0, c);
    // Nobody goes through it: a head that was already on its way when the bag came is carried back with the cloth.
    const past = Math.min(a - 0.075, 5 * dt);
    if (past > 0 && bag.pressure > 0.15) {
      this.trunkF.a -= past * 1.2; this.trunkF.v = Math.min(this.trunkF.v, -2.5);
      this.headF.a -= past * 1.2; this.headF.v = Math.min(this.headF.v, -4);
    }
    this.press = Math.min(1, bag.pressure * this.face * 20);
  }

  private felt(v: Vehicle, axis: 0 | 1 | 2): number {
    const e = v.matrix.elements, c = axis * 4, k = Math.min(1, 160 / Math.max(1, v.accel.length()));
    return (v.accel.x * e[c] + v.accel.y * e[c + 1] + v.accel.z * e[c + 2]) * k * 0.6;
  }
}

/** How far the steering wheel is turned for an angle at the road, radians. Quicker near the middle than a real rack, so it reads. */
export const handTurn = (steer: number) => 2.6 * Math.tanh(steer * 6);

/** A point on the steering wheel's rim. Angle 0 is the top, positive goes to the driver's left. */
export function wheelPoint(seat: Vector3, a: number, out: Vector3, r = WHEEL.radius): Vector3 {
  const y = Math.cos(a) * r;
  return out.set(seat.x + Math.sin(a) * r, seat.y + WHEEL.y + y * Math.cos(WHEEL.tilt), seat.z + WHEEL.z + y * Math.sin(WHEEL.tilt));
}
