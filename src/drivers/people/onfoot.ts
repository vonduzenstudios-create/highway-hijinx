import { Matrix4, Quaternion, Vector3 } from 'three';
import type { Person } from '../person';
import { doorOf } from '../places';
import { bone, BONES, HEAD, Pose, UPPER, type Limb, type Motion, type Skeleton } from './rig';

const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0);
const q = new Quaternion(), q2 = new Quaternion(), t = new Vector3(), h = new Vector3(), f = new Vector3(), th = new Vector3(), g = new Vector3();
const M = new Matrix4(), ONE = new Vector3(1, 1, 1);
const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const ease = (a: number, b: number, x: number) => { const u = clamp((x - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); };

/** Turns a whole pose about the vertical, for when the person's frame turns under it. */
function spin(p: Pose, yaw: number): void {
  q.setFromAxisAngle(Y, yaw);
  for (const r of p.rot) r.premultiply(q);
  p.hips.applyQuaternion(q);
}

/** Reads keys `[time, value]` with smooth steps between them. */
function key(u: number, ks: readonly (readonly [number, number])[]): number {
  if (u <= ks[0][0]) return ks[0][1];
  for (let i = 1; i < ks.length; i++) if (u < ks[i][0]) return ks[i - 1][1] + (ks[i][1] - ks[i - 1][1]) * ease(ks[i - 1][0], ks[i][0], u);
  return ks[ks.length - 1][1];
}

/** Turns what a person outside their car is doing into a pose. Starts from the pose they sat in. */
export class FootBody {
  /** The frame the finished pose is in. */
  readonly matrix = new Matrix4();
  /** Whether the right hand has a phone in it. */
  phone = false;
  private from = new Pose(); private other = new Pose(); private seated = new Pose();
  private fade = 1; private fadeTime = 0.3;
  private was = ''; private yaw = 0;
  private phase = 0; private clock: number;
  private headYaw = 0; private headPitch = 0;
  private arms = 0; private squat = 0; private gesture = 0; private pointing = 0; private beat = 0;

  constructor(private quirk: number) { this.clock = quirk * 9; }

  /** `pose` holds last frame's pose on the way in and this frame's on the way out. */
  update(p: Person, sk: Skeleton, m: Motion, dt: number, pose: Pose): void {
    this.clock += dt;
    const kind = p.state === 'foot' ? `foot ${p.gait}` : p.state;
    if (p.state === 'exit') {
      if (this.was !== 'exit') { this.seated.copy(pose); if (p.place.side < 0) this.seated.mirror().solve(sk); }
      this.exit(p, sk, m, pose); this.was = 'exit'; this.yaw = p.yaw; this.phone = false;
      return;
    }
    if (kind !== this.was) {
      this.from.copy(pose);
      if (p.state === 'fallen' && !this.was) {
        // Thrown from the seat: that pose was in the car's frame.
        q2.setFromAxisAngle(Y, -p.yaw); q.setFromRotationMatrix(p.car.matrix).premultiply(q2);
        for (const r of this.from.rot) r.premultiply(q);
        this.from.hips.applyMatrix4(p.car.matrix).sub(p.position).applyQuaternion(q2);
      }
      this.fadeTime = p.state === 'fallen' ? (this.was ? 0.1 : 0.06) : p.state === 'rise' ? 0.9 : this.was === 'rise' ? 0.6 : 0.28;
      if (this.was === 'exit') {
        // Climbing out was posed in the car's frame.
        const { side, out } = p.place; this.from.hips.x -= side * (p.car.spec.width / 2 + 0.62); this.from.hips.z -= out; spin(this.from, (-side * Math.PI) / 2);
      }
      // Getting up moved the body off the spot where it lay.
      if (this.was === 'rise' && p.state === 'foot') this.from.hips.z -= p.riseShift;
      this.fade = 0; this.was = kind;
      if (p.yaw !== this.yaw && p.state === 'rise') spin(this.from, this.yaw - p.yaw);
    }
    this.yaw = p.yaw;
    this.phone = p.state === 'foot' && (p.act === 'film' || p.act === 'call') && p.gait === 'stand';
    q.setFromAxisAngle(Y, p.yaw); this.matrix.compose(p.position, q, ONE);

    if (p.state === 'fallen') {
      p.ragdoll!.pose(sk, p.position, pose);
      spin(pose, -p.yaw); pose.solve(sk);
    } else if (p.state === 'rise') {
      const c = p.riseUp ? 'upBack' : 'upFront', k = m.clips.get(c)!;
      pose.fist[0] = pose.fist[1] = 0.25; pose.point[0] = pose.point[1] = 0;
      // The clip starts lying down; slide it so the hips stay where the body came to rest.
      pose.sample(m, c, 0, sk); h.copy(pose.hips);
      const u = p.time / p.riseTime;
      pose.sample(m, c, u * (k.frames - 1) * k.dt, sk);
      pose.hips.x -= h.x * (1 - u); pose.hips.z -= h.z * (1 - u);
      pose.solve(sk);
    } else this.stand(p, sk, m, dt, pose);

    if (this.fade < 1) {
      this.fade = Math.min(1, this.fade + dt / this.fadeTime);
      const k = 1 - ease(0, 1, this.fade), keep = pose.face.slice();
      pose.blend(this.from, k); pose.face.set(keep);
      pose.finish(sk);
    }
  }

  private stand(p: Person, sk: Skeleton, m: Motion, dt: number, pose: Pose): void {
    const speed = Math.hypot(p.velocity.x, p.velocity.z), still = p.gait === 'stand';
    pose.point[0] = pose.point[1] = 0; pose.fist[0] = pose.fist[1] = p.gait === 'sprint' || p.gait === 'run' ? 0.6 : 0.3;
    if (still) {
      const shout = p.act === 'rant';
      const c = m.clips.get(shout ? (this.quirk > 0.5 ? 'rant' : 'rave') : 'idle')!;
      // There and back again, so the clip never jumps.
      const len = (c.frames - 1) * c.dt, u = this.clock % (2 * len);
      pose.sample(m, c.name, u < len ? u : 2 * len - u, sk);
      pose.hips.x *= 0.3; pose.hips.z *= 0.3;
      // Actors wander round as they talk. Take that out, so people face what they are shouting at.
      const r = pose.rot[0], y = Math.atan2(2 * (r.x * r.z + r.w * r.y), 1 - 2 * (r.x * r.x + r.y * r.y));
      spin(pose, clamp(y, -0.3, 0.3) - y);
    } else {
      const c = m.clips.get(p.gait)!;
      this.phase += (dt * speed) / (c.speed * sk.leg * c.frames * c.dt);
      pose.sample(m, p.gait, this.phase * c.frames * c.dt, sk);
    }
    pose.solve(sk);
    const k = Math.min(1, dt * 7), s = this.clock;

    // Crouch with both feet where they were.
    const down = still && p.act === 'cower' ? 1 : 0;
    this.squat += (down - this.squat) * Math.min(1, dt * 9);
    if (this.squat > 0.01) {
      const a = this.squat, L = pose.pos[bone.footL].clone(), R = pose.pos[bone.footR].clone();
      pose.hips.y -= sk.leg * 0.5 * a; pose.hips.z -= 0.16 * a;
      q.setFromAxisAngle(X, 0.55 * a); pose.turn([0], q); pose.turn(UPPER, q.setFromAxisAngle(X, 0.95 * a));
      pose.solve(sk);
      pose.reach(sk, 'legL', L, h.set(0.35, 0.1, 1)); pose.reach(sk, 'legR', R, h.set(-0.35, 0.1, 1));
    }

    // Head: toward whatever holds their attention.
    let yaw = 0, pitch = 0, hold = 0.35;
    if (p.gaze) {
      const x = p.gaze.x - p.position.x, z = p.gaze.z - p.position.z, sy = Math.sin(p.yaw), cy = Math.cos(p.yaw);
      yaw = Math.atan2(x * cy - z * sy, x * sy + z * cy); pitch = Math.atan2(p.gaze.y - p.position.y - 1.62, Math.hypot(x, z)); hold = 0.9;
    } else if (still && p.act === 'gather') { yaw = Math.sin(s * 0.9) * 0.6; pitch = -0.45 + 0.3 * Math.sin(s * 0.63); } else if (still && p.act === 'call') { yaw = Math.sin(s * 0.5) * 0.7; pitch = -0.15; hold = 0.7; }
    if (p.act === 'inspect' && still) yaw += Math.sin(s * 1.1) * 0.25;
    this.headYaw += (clamp(yaw, -1.2, 1.2) - this.headYaw) * k; this.headPitch += (clamp(pitch, -0.9, 0.75) - this.headPitch) * k;
    if (this.squat < 0.5) {
      const l = this.headPitch * 0.12;
      pose.turn(UPPER.filter((b) => b !== bone.spine), q.setFromAxisAngle(X, -l));
      q.setFromAxisAngle(Y, this.headYaw * 0.85).multiply(q2.setFromAxisAngle(X, -this.headPitch * 0.85));
      for (const b of HEAD) pose.rot[b].slerp(q, hold);
      q.setFromAxisAngle(Y, this.headYaw * 0.45).multiply(q2.setFromAxisAngle(X, -this.headPitch * 0.5));
      pose.rot[bone.neck].slerp(q, hold * 0.8);
      pose.eyeX = clamp(yaw - this.headYaw * 0.85, -0.45, 0.45) + 0.05 * Math.sin(s * 2.3) * Math.sin(s * 0.71); pose.eyeY = clamp(pitch - this.headPitch * 0.85, -0.3, 0.3);
    }
    pose.solve(sk);

    // Hands: to the head in disbelief, over the head for cover, holding a phone.
    const despair = p.act === 'inspect' && still && this.quirk < 0.55 && Math.sin(s * 0.55 + this.quirk * 7) > -0.2;
    const want = down || (still && despair) || this.phone ? 1 : 0;
    this.arms += (want - this.arms) * Math.min(1, dt * (down ? 11 : 4.5));
    if (this.arms > 0.01) {
      const both = down === 1 || !this.phone;
      for (const [i, s1] of [[0, 1], [1, -1]] as const) {
        if (i === 0 && !both) continue;
        const side = i ? 'R' : 'L', head = pose.rot[bone.head], at = pose.pos[bone.head];
        let fist = 0.2;
        if (this.phone && p.act === 'film') {
          const e = 0.62 * this.headPitch; t.set(-0.06, 1.42 + 0.35 * e, 0.42 - 0.08 * Math.abs(e)); f.set(0.25, 0.95, 0.1); th.set(0.8, 0.1, -0.5); h.set(-0.6, -1, -0.1); fist = 0.42;
        } else if (this.phone) {
          t.set(-0.13, -0.075, 0.075).applyQuaternion(head).add(at); f.set(0.22, 0.86, -0.42).applyQuaternion(head); th.set(0.1, 0.4, 0.9).applyQuaternion(head); h.set(-0.9, -0.7, 0.35); fist = 0.45;
        } else if (down) {
          t.set(s1 * 0.085, 0.13, -0.03).applyQuaternion(head).add(at); f.set(-s1 * 0.75, 0.3, -0.55).applyQuaternion(head); th.set(0, -0.3, 0.9).applyQuaternion(head); h.set(s1 * 0.8, -0.2, 0.9); fist = 0.15;
        } else {
          t.set(s1 * 0.125, 0.1, 0.02).applyQuaternion(head).add(at); f.set(-s1 * 0.62, 0.62, -0.45).applyQuaternion(head); th.set(-s1 * 0.2, -0.4, -0.85).applyQuaternion(head); h.set(s1, -0.15, 0.25);
        }
        const from = pose.pos[bone[`hand${side}`]]; t.lerp(g.copy(from), 1 - this.arms);
        pose.reach(sk, i ? 'armR' : 'armL', t, h, this.arms); pose.aim(sk, side, f, th, this.arms); pose.fist[i] += (fist - pose.fist[i]) * this.arms;
      }
    }

    // Between waves of the arms: jab a finger at the bridge, or shake a fist at it.
    this.beat -= dt;
    if (this.beat < 0) { this.beat = 1.6 + ((this.clock * 7.3) % 1) * 2.2; this.gesture = (this.gesture + 1) % 3; }
    const aimAt = still && p.act === 'rant' && this.gesture > 0 && p.gaze ? 1 : 0;
    this.pointing += (aimAt - this.pointing) * Math.min(1, dt * 7);
    if (this.pointing > 0.01) {
      const a = this.pointing, jab = Math.max(0, Math.sin(s * 9)) * 0.07, A = pose.pos[bone.armR], cp = Math.cos(this.headPitch), fist = this.gesture === 2;
      g.set(Math.sin(this.headYaw) * cp, Math.sin(this.headPitch), Math.cos(this.headYaw) * cp);
      if (fist) { t.copy(A).add(h.set(-0.1, 0.3 + jab * 1.6, 0.24)); f.set(0.15, 0.95, 0.2); th.set(0.9, 0, -0.3); } else { t.copy(A).addScaledVector(g, 0.44 + jab); f.copy(g); th.set(0.25, 1, 0); }
      t.lerp(h.copy(pose.pos[bone.handR]), 1 - a);
      pose.reach(sk, 'armR', t, h.set(-0.7, -0.8, -0.1), a); pose.aim(sk, 'R', f, th, a);
      pose.fist[1] += (1 - pose.fist[1]) * a; pose.point[1] = fist ? 0 : a;
    }
    // A hurt person holds their side.
    if (p.brain.injury > 0.35 && this.arms < 0.3 && p.act !== 'rant' && p.gait !== 'run' && p.gait !== 'sprint') {
      t.copy(pose.pos[bone.spine]).add(h.set(-0.1, 0.12, 0.17).applyQuaternion(pose.rot[bone.spine]));
      pose.reach(sk, 'armL', t, h.set(0.9, -0.5, 0.1), 0.95); pose.aim(sk, 'L', f.set(-0.95, 0.05, 0.1), th.set(0, 1, 0.2), 0.95);
    }
    pose.finish(sk);
  }

  /** From the seat to standing beside the open door. Worked out for the left side of the car and mirrored for the right. */
  private exit(p: Person, sk: Skeleton, m: Motion, pose: Pose): void {
    const v = p.car, s = v.spec, { side, front, out, seat: [x0, sy, sz] } = p.place, sx = Math.abs(x0), u = clamp(p.time / p.exitTime, 0, 1), edge = s.width / 2;
    // The frame starts as the car's and ends level with the ground, turned the way the car points.
    const yaw = p.yaw - (side * Math.PI) / 2;
    q.setFromAxisAngle(Y, yaw); t.set(side * (edge + 0.62), 0, out).applyQuaternion(q);
    M.compose(h.copy(p.position).sub(t), q, ONE);
    const lv = ease(0.4, 0.85, u), a = this.matrix.elements, b = v.matrix.elements, c = M.elements;
    for (let i = 0; i < 16; i++) a[i] = b[i] + (c[i] - b[i]) * lv;

    const o = this.other;
    // Standing pose at the end, turned to face away from the car.
    o.fist[0] = o.fist[1] = 0.25; o.sample(m, 'idle', this.clock % 10, sk); o.hips.x *= 0.3; o.hips.z *= 0.3;
    spin(o, Math.PI / 2); o.hips.x += edge + 0.62; o.hips.z += out; o.solve(sk);
    const footL = o.pos[bone.footL].clone(), footR = o.pos[bone.footR].clone(), hipsEnd = o.hips.clone();

    const S = this.seated;
    pose.copy(S);
    const turn = key(u, [[0.12, 0], [0.34, 0.35], [0.56, 1.05], [0.8, 1.5], [1, Math.PI / 2]]);
    const lean = key(u, [[0.1, -0.3], [0.4, 0.05], [0.62, 0.78], [0.74, 0.72], [0.95, 0]]);
    const w = ease(0.08, 0.3, u);
    q.setFromAxisAngle(Y, turn).multiply(q2.setFromAxisAngle(X, lean * 0.8)); pose.rot[0].slerp(q, w);
    q.setFromAxisAngle(Y, turn + 0.25 * ease(0.1, 0.25, u) * (1 - ease(0.5, 0.8, u))).multiply(q2.setFromAxisAngle(X, lean));
    for (const i of UPPER) pose.rot[i].slerp(q, w);
    // The head ducks under the roof and looks where the feet are going, then up.
    q.setFromAxisAngle(Y, turn + 0.4 * ease(0.05, 0.2, u) * (1 - ease(0.6, 0.9, u))).multiply(q2.setFromAxisAngle(X, key(u, [[0.1, 0.1], [0.4, 0.4], [0.65, 0.75], [1, 0]])));
    for (const i of HEAD) pose.rot[i].slerp(q, w);
    pose.hips.set(
      key(u, [[0.2, S.hips.x], [0.5, sx + 0.16], [0.7, edge + 0.08], [0.95, hipsEnd.x]]),
      key(u, [[0.3, S.hips.y], [0.52, sy + 0.13], [0.72, sy + 0.13 + (hipsEnd.y - sy) * 0.4], [0.96, hipsEnd.y]]),
      key(u, [[0.2, S.hips.z], [0.95, hipsEnd.z]]));
    pose.solve(sk);
    const step = (limb: Limb, foot: number, from: Vector3, to: Vector3, a0: number, a1: number, lift: number) => {
      const k = ease(a0, a1, u);
      t.copy(from).lerp(to, k); t.y += Math.sin(Math.PI * k) * lift;
      // Behind, the door hangs right in front of the knees: pull the feet back first, then out.
      if (!front) t.z = from.z + (to.z - from.z) * ease(a0 - 0.2, a0 + 0.08, u);
      // Hold the knee up and out over the sill.
      pose.reach(sk, limb, t, h.set(Math.sin(turn) * 0.9 + 0.1, 0.9 * (1 - ease(0.6, 0.95, u)), Math.cos(turn) * (front ? 0.9 : 0.25)));
      q.setFromAxisAngle(Y, turn).multiply(q2.setFromAxisAngle(X, -0.3 * (1 - k)));
      pose.rot[foot].copy(S.rot[foot]).slerp(q, w); pose.rot[foot + 1].copy(pose.rot[foot]);
    };
    step('legL', bone.footL, S.pos[bone.footL], footL, 0.26, 0.52, 0.16);
    step('legR', bone.footR, S.pos[bone.footR], footR, 0.56, 0.86, 0.2);

    // Left hand pushes the door open and holds on to it; the right one pushes up off the seat.
    const doorA = doorOf(v, p.place) * 1.13, hz = p.place.hinge, dl = 0.62;
    const reach = ease(0, 0.08, u) * (1 - ease(0.72, 0.9, u));
    t.set(edge - 0.1 + Math.sin(doorA) * dl, sy + 0.34 + 0.25 * ease(0.5, 0.7, u), hz - Math.cos(doorA) * dl);
    t.lerp(h.copy(pose.pos[bone.handL]), 1 - reach);
    pose.reach(sk, 'armL', t, h.set(0.3, -1, -0.4), reach); pose.aim(sk, 'L', f.set(0.5, 0.35, 0.7), th.set(-0.3, 0.9, 0.2), reach);
    const push = ease(0.25, 0.42, u) * (1 - ease(0.62, 0.8, u));
    t.set(sx - 0.24, sy + 0.12, sz + 0.02).lerp(h.copy(pose.pos[bone.handR]), 1 - push);
    pose.reach(sk, 'armR', t, h.set(-0.5, 0.2, -0.8), push);
    pose.fist[0] = pose.fist[1] = 0.3; pose.point[0] = pose.point[1] = 0;
    pose.blend(o, ease(0.8, 1, u), 1, BONES); pose.rot[0].slerp(o.rot[0], ease(0.8, 1, u)); pose.hips.lerp(o.hips, ease(0.8, 1, u));
    if (side < 0) pose.mirror();
    pose.finish(sk);
  }
}

