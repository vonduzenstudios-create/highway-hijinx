import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { BRIDGE, groundHeight, RAIL_X } from '../world/road';
import { Gloat } from './gloat';
import { Cartwheel, ease, FORE, REST, SHIN, THIGH, UPPER, type Stance } from './stance';

export { REST };

export const BONES = ['pelvis', 'spine', 'chest', 'head', 'pack', 'thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR',
  'armL', 'armR', 'foreL', 'foreR', 'handL', 'handR'] as const;
export type BoneName = (typeof BONES)[number];
export interface Joint { p: Vector3; q: Quaternion }

const v = (a: readonly number[], s = 1) => new Vector3(a[0] * s, a[1], a[2]);

/** Where he goes: a line of points about a metre apart, plus how far along it leaves the bridge. */
export interface Route { points: Vector3[]; offBridge: number }
export interface Trunk { x: number; z: number; r: number }

/** Height of the surface he goes on: footpath, road deck or grass. */
export function footing(x: number, z: number): number {
  const deck = Math.abs(z) > 3.02 && Math.abs(z) < BRIDGE.halfWidth ? BRIDGE.deck + 0.16 : BRIDGE.deck + 0.012;
  if (Math.abs(x) < BRIDGE.reach && Math.abs(z) < BRIDGE.halfWidth + 0.2) return deck;
  const g = Math.abs(x) > RAIL_X + 0.4 ? groundHeight(x, z) : 0;
  return Math.abs(z) < 3 ? Math.max(g, BRIDGE.deck + 0.012) : g;
}

/** Which way the traffic goes on the side of the road he comes down on. */
export const sideDir = (x: number): 1 | -1 => (x >= 0 ? -1 : 1);

/**
 * Off the nearest end of the bridge, or the one that `sx` says, round the shoulder of the hill and down to the guard rail at `z`, on the side
 * of the bridge where the traffic drives away from it. Ends an arm's length short of the rail. Something of his may be
 * parked on the road beside the footpath as far as `parked` along the bridge: he crosses behind it.
 */
export function planRoute(start: Vector3, trunks: readonly Trunk[], z: number, height = footing, parked: number | null = null, sx: 1 | -1 = start.x >= 0 ? 1 : -1): Route {
  const sz = sideDir(sx), lane = 3.75, end = new Vector3(sx * (RAIL_X + VAULT), 0, sz * Math.abs(z));
  const points: Vector3[] = [], p = start.clone(), edge = BRIDGE.reach + 1.6;
  const push = () => points.push(new Vector3(p.x, height(p.x, p.z), p.z));
  // Along the footpath, crossing the road first when the way down is on the other side.
  push();
  while (Math.abs(p.x) < edge || p.x * sx < 0) {
    p.x += sx * 0.9;
    const wait = parked !== null && p.z < -3.2 && p.x * sx < parked * sx + 1;
    if (!wait) p.z += Math.max(-0.45, Math.min(0.45, sz * lane - p.z)); push();
  }
  const offBridge = points.length - 1;
  let heading = Math.atan2(p.x - points[points.length - 2].x, p.z - points[points.length - 2].z);
  // Round the end of the parapet, along the brow of the hill, then slanting down to the road.
  const goals = [new Vector3(sx * (edge + 2.5), 0, sz * 10), new Vector3(sx * 30, 0, sz * Math.max(17, Math.abs(z) - 19)), new Vector3(sx * (RAIL_X + 4.5), 0, end.z - sz * 3), end];
  for (let i = 0; i < 260; i++) {
    const last = goals.length === 1, goal = goals[0];
    let dx = goal.x - p.x, dz = goal.z - p.z;
    const l = Math.hypot(dx, dz);
    if (last && l < 1.4) break;
    if (!last && l < 4) { goals.shift(); continue; }
    dx /= l; dz /= l;
    for (const t of trunks) {
      const ax = p.x - t.x, az = p.z - t.z, d = Math.hypot(ax, az), clear = t.r + 1.1;
      if (d > 7) continue;
      // Slide round the side he is already closer to.
      const side = Math.sign(ax * dz - az * dx) || 1, f = 1.6 * Math.exp(-(d - clear) / 1.3);
      dx += dz * side * f + (ax / d) * f * 0.5; dz += -dx * side * f * 0.6 + (az / d) * f * 0.5;
    }
    let turn = Math.atan2(dx, dz) - heading;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    const bend = last ? 0.45 : 0.24;
    heading += Math.max(-bend, Math.min(bend, turn));
    p.x += Math.sin(heading); p.z += Math.cos(heading);
    // Only the vault takes him over the rail.
    if (p.z * sz > BRIDGE.halfWidth + 2) p.x = sx * Math.max(p.x * sx, RAIL_X + VAULT);
    push();
  }
  points.push(end.setY(height(end.x, end.z)));
  return { points, offBridge };
}
/** How far short of the guard rail his way down ends. */
export const VAULT = 0.75;

type Track = readonly (readonly [number, number, number, number])[];
/** Paths of an ankle under the hips while skipping: [phase, forward, height, foot pitch]. First the free leg, knee driven up high. */
const SWING: Track = [
  [0, -0.36, 0.17, 0.9], [0.2, -0.34, 0.36, 1.2], [0.42, 0.02, 0.56, 0.75], [0.6, 0.2, 0.58, 0.35], [0.8, 0.32, 0.32, 0.05], [1, 0.26, 0.09, -0.1],
];
/** Then the hop on the leg he stands on. */
const HOP: Track = [[0, -0.22, 0.15, 0.8], [0.45, -0.05, 0.26, 0.75], [0.8, 0.12, 0.16, 0.35], [1, 0.14, 0.09, 0.05]];
/** Parts of a stride for one foot: step, hop, land again, then swing through while the other foot does the same. */
const STEP = 0.14, LAND = 0.35, SWAP = 0.5;
function trace(path: Track, u: number, k: number): number {
  let i = 0;
  while (i < path.length - 2 && u > path[i + 1][0]) i++;
  const a = path[Math.max(0, i - 1)], b = path[i], c = path[i + 1], d = path[Math.min(path.length - 1, i + 2)];
  const w = c[0] - b[0], t = Math.max(0, Math.min(1, (u - b[0]) / w)), t2 = t * t, t3 = t2 * t;
  const m0 = i ? ((c[k] - a[k]) / (c[0] - a[0])) * w : c[k] - b[k], m1 = i + 2 < path.length ? ((d[k] - b[k]) / (d[0] - b[0])) * w : c[k] - b[k];
  return (2 * t3 - 3 * t2 + 1) * b[k] + (t3 - 2 * t2 + t) * m0 + (3 * t2 - 2 * t3) * c[k] + (t3 - t2) * m1;
}
/** Height of the hips over their usual place: down into each step, then up with the hop. `u` is the way through one side. */
const bounce = (u: number) => (u > 0.24 && u < 0.76 ? 0.13 * Math.sin((Math.PI * (u - 0.24)) / 0.52) : -0.045 * Math.sin((Math.PI * ((u + 0.24) % 1)) / 0.48));

interface Foot { down: boolean; plant: Vector3; off: Vector3; yaw: number; ankle: Vector3; pitch: number }

const X = new Vector3(), Y = new Vector3(), Z = new Vector3(), T = new Vector3(), M = new Matrix4(), B = new Matrix4(), E = new Euler(), Q = new Quaternion();
const UP = new Vector3(0, 1, 0);

/**
 * The player's character from outside: he skips, turns cartwheels, and can be held in any stance. Feet are planted
 * on the ground and stay there while the body passes over them, legs and arms are solved from that, so he never skates.
 */
export class Runner {
  readonly joints = Object.fromEntries(BONES.map((b) => [b, { p: new Vector3(), q: new Quaternion() }])) as Record<BoneName, Joint>;
  /** Point between the feet. */
  readonly pos = new Vector3();
  yaw = 0;
  speed = 0;
  /** Metres along the route. */
  along = 0;
  /** Seconds left of a glance back over the shoulder. */
  glance = 0;
  route: Route | null = null;
  private stride = 0;
  private breath = 0;
  private hipY = 0;
  private look = 0;
  /** 1 leaning on the parapet, 0 upright. */
  private lean = 1;
  private feet: [Foot, Foot];
  /** Seconds into the dab and the laughs, or -1. */
  private gloating = -1;
  private readonly act = new Gloat();
  /** How much of the pose is the gloating, 0..1. */
  private proud = 0;
  /** A stance somebody else puts him in, and how much of the pose it is, 0..1. */
  hold: Stance | null = null;
  held = 0;
  /** Quicker than usual, as down a hill: 1 is TOP. */
  pace = 1;
  /** Off his feet: he goes no further along the route. */
  downed = false;
  private wheel = new Cartwheel();
  /** Seconds into a cartwheel, or -1. */
  private turning = -1;
  private wheelWanted = false;

  constructor(private height: (x: number, z: number) => number = footing) {
    const foot = (): Foot => ({ down: true, plant: new Vector3(), off: new Vector3(), yaw: 0, ankle: new Vector3(), pitch: 0 });
    this.feet = [foot(), foot()];
  }

  /** Stands him at a spot, looking over the parapet. */
  stand(x: number, z: number, yaw: number): void {
    this.pos.set(x, this.height(x, z), z);
    this.yaw = yaw; this.speed = 0; this.along = 0; this.glance = 0; this.look = 0; this.lean = 1; this.stride = 0; this.route = null; this.gloating = -1; this.proud = 0;
    this.release();
    this.settle();
  }

  /** Stands him upright somewhere else, for a cut or after a move that carried him there. */
  place(x: number, z: number, yaw: number): void {
    this.stand(x, z, yaw); this.lean = 0; this.pose(0);
  }

  /** Lets go of the rail, dabs, and laughs three times. */
  gloat(): void { this.gloating = 0; }

  skip(route: Route): void { this.route = route; this.along = 0; this.gloating = -1; }

  /** Turns a cartwheel as soon as his feet are right for it. */
  cartwheel(): void { this.wheelWanted = true; }
  get upsideDown(): boolean { return this.turning >= 0; }

  private release(): void { this.hold = null; this.held = 0; this.turning = -1; this.wheelWanted = this.downed = false; this.pace = 1; }

  /** Jumps along the route at full speed, for a cut. */
  skipTo(metres: number, pace = 1): void {
    // Start a second early so the legs are in rhythm by the time he gets there.
    this.along = Math.max(0, metres - TOP * pace); this.speed = TOP * pace; this.lean = this.proud = 0;
    this.release(); this.follow(); this.pace = pace;
    this.yaw = this.heading();
    this.settle();
    for (let i = 0; i < 90; i++) this.update(1 / 90);
  }

  get length(): number { return this.route ? this.route.points.length - 1 : 0; }

  private settle(): void {
    this.hipY = this.pos.y;
    this.feet.forEach((f, i) => {
      const s = i ? -1 : 1, sn = Math.sin(this.yaw), cs = Math.cos(this.yaw);
      f.down = true; f.pitch = 0; f.yaw = this.yaw + s * 0.12;
      f.plant.set(this.pos.x + cs * s * 0.13 + sn * s * 0.05, 0, this.pos.z - sn * s * 0.13 + cs * s * 0.05);
      f.plant.y = this.height(f.plant.x, f.plant.z);
    });
    this.pose(0);
  }

  /** Point on the route, smooth between its corners. */
  sample(m: number, out = new Vector3()): Vector3 {
    const p = this.route!.points, i = Math.max(0, Math.min(p.length - 2, Math.floor(m))), t = Math.max(0, Math.min(1, m - i));
    const a = p[Math.max(0, i - 1)], b = p[i], c = p[i + 1], d = p[Math.min(p.length - 1, i + 2)];
    const f = (q: number, r: number, s: number, w: number) => r + 0.5 * t * (s - q + t * (2 * q - 5 * r + 4 * s - w + t * (3 * (r - s) + w - q)));
    out.set(f(a.x, b.x, c.x, d.x), 0, f(a.z, b.z, c.z, d.z));
    out.y = this.height(out.x, out.z);
    return out;
  }

  private heading(): number {
    this.sample(this.along + 0.6, X).sub(this.sample(this.along - 0.6, Y));
    return Math.atan2(X.x, X.z);
  }

  private follow(): void { this.sample(this.along, this.pos); }

  update(dt: number): void {
    if (dt <= 0) return;
    this.breath += dt;
    this.glance = Math.max(0, this.glance - dt);
    if (this.gloating >= 0) { this.gloating += dt; this.lean = Math.max(0, this.lean - dt / 0.3); this.act.at(this.gloating); }
    this.proud = Math.max(0, Math.min(1, this.proud + dt / (this.gloating >= 0 ? 0.3 : -0.3)));
    if (this.downed) this.speed = 0;
    else if (this.route) {
      this.lean = Math.max(0, this.lean - dt / 0.45);
      const turn = Math.atan2(Math.sin(this.heading() - this.yaw), Math.cos(this.heading() - this.yaw));
      this.yaw += turn * Math.min(1, dt * (Math.abs(turn) > 0.5 ? 6 : 9));
      // He turns first and only then gets going.
      const want = this.along >= this.length - 1 ? 0 : TOP * this.pace * Math.max(0, Math.cos(turn)) * (this.lean > 0.5 ? 0 : 1);
      this.speed += Math.max(-9 * dt, Math.min(5.2 * dt, want - this.speed));
      if (this.turning < 0) this.along = Math.min(this.length, this.along + this.speed * dt);
      this.follow();
    }
    this.flip(dt);
    this.pose(dt);
  }

  private flip(dt: number): void {
    // His right foot leads, so wait until it comes down.
    if (this.wheelWanted && this.turning < 0 && this.speed > TOP * 0.8 && this.stride > SWAP - 0.08 && this.stride < SWAP + 0.06) { this.turning = 0; this.wheelWanted = false; this.wheel.start(); }
    if (this.turning < 0) return;
    const T = Cartwheel.SECONDS, was = this.turning / T, now = Math.min(1, (this.turning += dt) / T);
    this.along = Math.min(this.length, this.along + Cartwheel.travel(now) - Cartwheel.travel(was));
    this.follow();
    this.hold = this.wheel.pose(now, this.pos, this.yaw, this.height);
    // He comes out of it backwards, and turns round into the next skip.
    this.held = Math.min(1, this.turning / 0.16, (T - this.turning) / 0.24);
    if (now >= 1) { this.turning = -1; this.hold = null; this.held = 0; }
  }

  private pose(dt: number): void {
    const amp = Math.min(1, this.speed / TOP), sn = Math.sin(this.yaw), cs = Math.cos(this.yaw), j = this.joints;
    // One stride is a step and a hop on each foot.
    const rate = 0.98 * (0.5 + 0.5 * this.pace), reach = Math.pow(amp, 0.7);
    if (this.speed > 0.15) this.stride = (this.stride + dt * rate) % 1;
    // Coming out of a cartwheel his right foot is down and the left one free.
    if (this.turning >= 0) this.stride = SWAP + 0.06;
    this.feet.forEach((f, i) => {
      const s = i ? -1 : 1, ph = (this.stride + (i ? 0.5 : 0)) % 1, wide = 0.075 + 0.055 * (1 - amp);
      const place = (fwd: number, out: Vector3) => out.set(this.pos.x + sn * fwd + cs * s * wide, 0, this.pos.z + cs * fwd - sn * s * wide);
      if (this.speed <= 0.15) { if (!f.down) { f.down = true; f.plant.y = this.height(f.plant.x, f.plant.z); } this.rest(f, 0); return; }
      const step = ph < STEP, land = ph >= LAND && ph < SWAP;
      if (step || land) {
        if (!f.down) { f.down = true; f.plant.copy(f.ankle); f.plant.y = this.height(f.plant.x, f.plant.z); f.yaw = this.yaw + s * 0.06; }
        this.rest(f, ease(((step ? ph / STEP : (ph - LAND) / (SWAP - LAND)) - 0.4) / 0.6) * amp);
      } else {
        const hop = ph < LAND, path = hop ? HOP : SWING, u = hop ? (ph - STEP) / (LAND - STEP) : (ph - SWAP) / (1 - SWAP);
        const y0 = this.height(this.pos.x, this.pos.z);
        place(trace(path, u, 1) * reach, T);
        const lift = trace(path, u, 2);
        T.y = y0 + 0.09 + (lift - 0.09) * (0.35 + 0.65 * amp);
        // Come down on the real ground under the foot, not the ground under the hips.
        const g = this.height(T.x, T.z);
        T.y += (g - y0) * ease((u - 0.5) / 0.5); T.y = Math.max(T.y, g + 0.09);
        if (f.down) { f.down = false; f.off.copy(f.ankle).sub(T); }
        const k = 1 - ease(u / 0.6);
        f.ankle.copy(T).addScaledVector(f.off, k);
        f.pitch += (trace(path, u, 3) * amp - f.pitch) * Math.min(1, dt * 40);
        f.yaw = this.yaw;
      }
    });

    const beat = bounce((this.stride * 2) % 1), slopeY = (this.feet[0].plant.y + this.feet[1].plant.y) / 2;
    const ground = amp > 0.3 ? this.pos.y : slopeY;
    this.hipY += (ground - this.hipY) * Math.min(1, dt * 14);
    const breathe = Math.sin(this.breath * 2.1) * (1 - amp);
    // +1 with the left knee up.
    const swingTurn = Math.cos((this.stride - 0.78) * Math.PI * 2) * amp;
    const drop = 0.03 * amp + 0.05 * this.lean - beat * amp;
    const w = ease(this.proud), { body: g, hips: h } = this.act, set = 0.12 * this.lean + h[1] * w;
    j.pelvis.p.set(this.pos.x - sn * set + cs * h[2] * w, this.hipY + REST.pelvis[1] - drop - h[0] * w, this.pos.z - cs * set - sn * h[2] * w);
    j.pelvis.q.setFromEuler(E.set(0.07 * amp + 0.2 * this.lean + g[0] * w, this.yaw - swingTurn * 0.2, 0.05 * swingTurn, 'YXZ'));
    this.hang('spine', 'pelvis', 0.08 * amp + 0.42 * this.lean + g[1] * w, this.yaw + swingTurn * 0.03 + g[4] * 0.5 * w, g[6] * 0.5 * w);
    const back = ease(Math.min(this.glance, 1.2 - this.glance) / 0.35);
    this.look += (back - this.look) * Math.min(1, dt * 12);
    this.hang('chest', 'spine', (0.07 - beat * 0.7) * amp + 0.52 * this.lean + breathe * 0.012 + g[2] * w, this.yaw + swingTurn * 0.24 + this.look * 0.4 + g[4] * w, -0.05 * swingTurn + g[6] * w);
    this.hang('head', 'chest', (beat * 0.5 - 0.06) * amp + 0.62 * this.lean - this.look * 0.05 + g[3] * w, this.yaw + this.look * 1.5 + g[5] * w, 0.11 * swingTurn + g[7] * w);
    this.hang('pack', 'chest', (0.07 + beat * 0.9) * amp + 0.52 * this.lean + g[2] * w, this.yaw + swingTurn * 0.16 + this.look * 0.35 + g[4] * w, 0.05 * swingTurn + g[6] * w);

    const hold = this.hold, k = hold ? ease(this.held) : 0;
    if (hold && k > 0) {
      j.pelvis.p.lerp(hold.hips, k); j.pelvis.q.slerp(hold.pelvis, k);
      for (const [b, from, q] of [['spine', 'pelvis', hold.spine], ['chest', 'spine', hold.chest], ['head', 'chest', hold.head], ['pack', 'chest', hold.chest]] as const) {
        this.join(b, from); j[b].q.slerp(q, k);
      }
    }
    this.feet.forEach((f, i) => this.leg(f, i, k));
    for (const s of [1, -1]) this.arm(s, amp, swingTurn * s, k);
  }

  /** Foot on the ground, rolling up onto the toes by `roll`. */
  private rest(f: Foot, roll: number): void {
    f.pitch = roll * 0.95;
    // Turn about the ball of the foot, 13 cm ahead of the ankle.
    const c = Math.cos(f.pitch), s = Math.sin(f.pitch), fwd = 0.13 - (0.13 * c - 0.075 * s) , up = 0.015 + 0.13 * s + 0.075 * c;
    f.ankle.set(f.plant.x + Math.sin(f.yaw) * fwd, f.plant.y + up, f.plant.z + Math.cos(f.yaw) * fwd);
  }

  /** Places a torso bone at its rest offset from its parent, with its own absolute lean and turn. */
  private hang(b: BoneName, parent: BoneName, pitch: number, yaw: number, roll: number): void {
    this.join(b, parent);
    this.joints[b].q.setFromEuler(E.set(pitch, yaw, roll, 'YXZ'));
  }

  private join(b: BoneName, parent: BoneName): void {
    const a = REST[b as 'spine'], o = REST[parent as 'spine'], q = this.joints[parent];
    this.joints[b].p.set(a[0] - o[0], a[1] - o[1], a[2] - o[2]).applyQuaternion(q.q).add(q.p);
  }

  /** `held` is how much of the pose is the stance he is held in. */
  private leg(f: Foot, i: number, held: number): void {
    const side = i ? 'R' : 'L', s = i ? -1 : 1, h = this.hold;
    const j = this.joints, hip = j[`thigh${side}`].p, knee = j[`shin${side}`].p;
    hip.set((REST.hip[0]) * s, REST.hip[1] - REST.pelvis[1], REST.hip[2]).applyQuaternion(j.pelvis.q).add(j.pelvis.p);
    const pole = X.set(Math.sin(this.yaw + s * 0.08), 0.1, Math.cos(this.yaw + s * 0.08));
    const foot = j[`foot${side}`];
    foot.p.copy(f.ankle);
    if (h && held > 0) { foot.p.lerp(h.ends[2 + i], held); pole.lerp(h.poles[2 + i], held); }
    bend(hip, foot.p, THIGH, SHIN, pole, knee);
    aim(j[`thigh${side}`].q, v(REST.hip, s), v(REST.knee, s), hip, knee, foot.p, -1);
    aim(j[`shin${side}`].q, v(REST.knee, s), v(REST.ankle, s), knee, foot.p, hip, -1);
    foot.q.setFromEuler(E.set(f.pitch, f.yaw, 0, 'YXZ'));
    if (h && held > 0) foot.q.slerp(h.soles[i], held);
  }

  private arm(s: number, amp: number, drive: number, held: number): void {
    const j = this.joints, side = s > 0 ? 'L' : 'R', sh = j[`arm${side}`].p, el = j[`fore${side}`].p, hand = j[`hand${side}`];
    sh.set(REST.shoulder[0] * s, REST.shoulder[1] - REST.chest[1], REST.shoulder[2] - REST.chest[2]).applyQuaternion(j.chest.q).add(j.chest.p);
    sh.y += 0.034 * this.act.shake * this.proud;
    // Skipping: the arms swing high and wide against the legs. `drive` is +1 with the knee on this side up.
    const a = 0.2 - drive * 1.2, flex = 1.05 - drive * 0.35;
    const up = X.set(s * (0.34 + 0.1 * drive), -Math.cos(a), Math.sin(a)).normalize().applyQuaternion(Q.setFromEuler(E.set(0, this.yaw - drive * s * 0.1, 0, 'YXZ')));
    const across = Y.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw)).applyAxisAngle(UP, -s * 0.35);
    const skipEl = Z.copy(sh).addScaledVector(up, UPPER);
    const fore = up.applyAxisAngle(across, -flex);
    const skipHand = skipEl.clone().addScaledVector(fore, FORE);
    // Watching: both hands on the parapet rail.
    const sn = Math.sin(this.yaw), cs = Math.cos(this.yaw);
    T.set(this.pos.x + sn * 0.5 + cs * s * 0.27, this.pos.y + 0.9, this.pos.z + cs * 0.5 - sn * s * 0.27);
    const rail = new Vector3();
    const pole = new Vector3(cs * s * 0.8 - sn * 0.5, -0.5, -sn * s * 0.8 - cs * 0.5);
    const far = T.distanceTo(sh), max = (UPPER + FORE) * 0.985;
    if (far > max) T.sub(sh).multiplyScalar(max / far).add(sh);
    bend(sh, T, UPPER, FORE, pole, rail);
    // Hanging loose, for the moments in between.
    const loose = new Vector3(s * 0.22, -1, 0.02 - drive * 0.3).normalize().applyAxisAngle(UP, this.yaw);
    const hangEl = sh.clone().addScaledVector(loose, UPPER), hangHand = hangEl.clone().addScaledVector(loose.add(new Vector3(sn * 0.35, 0, cs * 0.35)).normalize(), FORE);
    const go = ease(amp * 1.6), hold = ease(this.lean);
    el.copy(hangEl).lerp(skipEl, go).lerp(rail, hold);
    hand.p.copy(hangHand).lerp(skipHand, go).lerp(T, hold);
    if (this.proud > 0) {
      const to = new Vector3(), out = new Vector3(), mid = new Vector3(), w = ease(this.proud);
      this.act.hand(s, sh, j.pelvis.p, this.yaw, to, out);
      bend(sh, to, UPPER, FORE, out, mid);
      el.lerp(mid, w); hand.p.lerp(to, w);
    }
    if (this.hold && held > 0) {
      const i = s > 0 ? 0 : 1, to = this.hold.ends[i].clone(), mid = new Vector3();
      bend(sh, to, UPPER, FORE, this.hold.poles[i], mid);
      el.lerp(mid, held); hand.p.lerp(to, held);
    }
    // Blending shortens limbs a little; put the lengths back.
    el.sub(sh).setLength(UPPER).add(sh);
    hand.p.sub(el).setLength(FORE).add(el);
    aim(j[`arm${side}`].q, v(REST.shoulder, s), v(REST.elbow, s), sh, el, hand.p, 1);
    aim(j[`fore${side}`].q, v(REST.elbow, s), v(REST.wrist, s), el, hand.p, sh, 1);
    hand.q.copy(j[`fore${side}`].q);
  }
}

/** How fast he skips, m/s. */
export const TOP = 3.4;

/** Middle joint of a two-bone limb. Pulls the end in when it is out of reach. */
function bend(a: Vector3, c: Vector3, l1: number, l2: number, pole: Vector3, out: Vector3): void {
  const d = new Vector3().subVectors(c, a);
  let l = d.length();
  const max = (l1 + l2) * 0.998;
  if (l > max) { c.copy(a).addScaledVector(d, max / l); l = max; }
  d.normalize();
  const k = (l1 * l1 - l2 * l2 + l * l) / (2 * l), h = Math.sqrt(Math.max(0, l1 * l1 - k * k));
  const p = new Vector3().copy(pole).addScaledVector(d, -pole.dot(d)).normalize();
  out.copy(a).addScaledVector(d, k).addScaledVector(p, h);
}

/**
 * Rotation that takes a limb bone from rest to `from`→`to`, keeping the joint's hinge where the third
 * joint says it is. `flex` is +1 when the third joint lies on the side the limb folds toward.
 */
function aim(out: Quaternion, r0: Vector3, r1: Vector3, from: Vector3, to: Vector3, third: Vector3, flex: number): void {
  const frame = (dir: Vector3, ref: Vector3, m: Matrix4) => {
    const h = new Vector3().crossVectors(dir, ref);
    if (h.lengthSq() < 1e-8) h.crossVectors(dir, Math.abs(dir.y) < 0.9 ? UP : Z.set(0, 0, 1));
    h.normalize();
    return m.makeBasis(h, dir, new Vector3().crossVectors(h, dir));
  };
  // Knees and elbows both hinge about the line across the body, so z is the reference at rest.
  frame(new Vector3().subVectors(r1, r0).normalize(), new Vector3(0, 0, 1), B);
  const dir = new Vector3().subVectors(to, from).normalize();
  const ref = new Vector3().subVectors(third, from).multiplyScalar(flex);
  ref.addScaledVector(dir, -ref.dot(dir)).normalize();
  frame(dir, ref, M);
  out.setFromRotationMatrix(M.multiply(B.transpose()));
}
