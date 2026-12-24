import { Matrix4, Quaternion, Vector3 } from 'three';
import { Glass, type GlassPane, type Vehicle } from '../vehicles/vehicle';
import { Ragdoll, type Block } from './people/ragdoll';

/**
 * Share of people who sit so loosely that a hard enough crash throws them out. Measured: were it
 * everyone, each throw would send about one person flying. This makes it one round in three or so.
 */
export const EJECT_ODDS = 0.08;

/** Speed over the car, m/s, at which someone leaves through the windscreen or the window beside them. */
const FRONT = 7, SIDE = 6;
/** How fast the car must be rolling, rad/s, to throw them out of the window. */
const ROLL = 3.2;
/** The dashboard reaches this far in from the foot of the windscreen, metres. */
const DASH = 0.24;

const l = new Vector3(), a = new Vector3(), b = new Vector3(), turn = new Matrix4(), q = new Quaternion();

export type WayOut = 'windshield' | 'left' | 'right';

/**
 * Which way someone would leave a car right now, or null if they stay in. `rush` is how much faster
 * than the car they are still going, `spin` how the car turns, both in the world.
 */
export function wayOut(v: Vehicle, rush: Vector3, spin: Vector3): WayOut | null {
  const s = v.spec, side = Math.sign(s.seat[0]) || 1, along = rush.dot(v.forward);
  // An airbag fills the way to the windscreen.
  if (along > FRONT && !v.airbags && v.up.y > 0.6) return 'windshield';
  // Nobody leaves through a window that lies on the road.
  if (v.toWorld(side * s.width / 2, (s.beltY + s.height) / 2, s.seat[2], a).y < 0.8) return null;
  const out = l.set(side, 0, 0).transformDirection(v.matrix), over = Math.abs(spin.dot(v.forward));
  return rush.dot(out) > SIDE || (over > ROLL && v.up.y < 0.75) ? (side > 0 ? 'left' : 'right') : null;
}

/** The inside of a car around someone on their way out of it: dashboard, roof edge, door and one opening. */
export class Cabin implements Block {
  readonly grip = 0.12;
  /** The body has reached the glass. */
  outside = false;
  /** Where on the glass, in the car's frame. */
  readonly at = new Vector3();
  private time = 0;
  /** Lower and upper edge of the opening, in the car's frame, wherever they have been bent to. */
  private sill = new Vector3(); private top = new Vector3();
  constructor(readonly car: Vehicle, readonly way: WayOut) { this.measure(); }
  get velocity(): Vector3 { return this.car.velocity; }
  private get side(): number { return this.way === 'left' ? 1 : -1; }

  private measure(): void {
    const v = this.car, s = v.spec, w = s.width / 2 - 0.04;
    if (this.way === 'windshield') {
      v.toLocal(v.deform(s.seat[0], s.cowlY, s.cowl, a), this.sill); v.toLocal(v.deform(s.seat[0], s.height, s.roofFront, a), this.top);
    } else {
      v.toLocal(v.deform(this.side * w, s.beltY, s.seat[2], a), this.sill); v.toLocal(v.deform(this.side * (w - 0.12), s.height, s.seat[2], a), this.top);
    }
    // A flattened roof still lets them through: glass and pillars give way.
    this.top.y = Math.max(this.top.y, this.sill.y + 0.42);
  }

  /** Metres past the plane of the glass, negative inside. */
  private past(p: Vector3): number {
    const k = Math.max(0, Math.min(1, (p.y - this.sill.y) / (this.top.y - this.sill.y))), at = (i: 'x' | 'z') => this.sill[i] + (this.top[i] - this.sill[i]) * k;
    return this.way === 'windshield' ? p.z - at('z') : p.x * this.side - at('x') * this.side;
  }

  inside(p: Vector3, r: number, push: Vector3): boolean {
    const v = this.car; v.toLocal(p, l);
    const front = this.way === 'windshield', out = front ? l.z : l.x * this.side, edge = front ? this.sill.z - DASH : this.sill.x * this.side - 0.03, roof = front ? this.top.z : this.top.x * this.side;
    const deep = out + r - edge, up = this.sill.y + r * 0.7 - l.y, down = l.y + r - this.top.y;
    // The floor, for feet that lag behind.
    if (l.y < 0.24 + r && l.y > -0.3 && deep < 0.3) push.set(0, 0.24 + r - l.y, 0);
    else if (deep > 0 && up > 0) {
      // Below the edge: stopped by what is in front, or lifted over it, whichever is nearer.
      if (deep < up * (front ? 1 : 0.35)) push.set(front ? 0 : -this.side * deep, 0, front ? -deep : 0); else push.set(0, up, 0);
    } else if (down > 0 && down < 0.4 && out < roof) push.set(0, -down, 0);
    else return false;
    // Nothing in a car is so hard that it throws people about by itself.
    const n = Math.min(push.length(), 0.03);
    push.transformDirection(v.matrix).multiplyScalar(n);
    return true;
  }

  /** Follows the body for a step. False once it is clear of the car. */
  follow(body: Ragdoll, dt: number): boolean {
    this.measure(); this.time += dt;
    const v = this.car;
    // Head or chest reaches the glass.
    this.outside ||= [2, 1].some((i) => this.past(v.toLocal(body.p[i], this.at)) > -0.08);
    // Whoever has begun to leave does not get stuck half way.
    const way = this.way === 'windshield' ? a.set(0, 0.25, 1) : a.set(this.side, 0.5, 0);
    way.normalize().transformDirection(v.matrix);
    body.hurry(way, v.velocity, this.way === 'windshield' ? 4.5 : 6.5, 90 * dt);
    return this.time < 0.8 && body.p.some((p) => this.past(v.toLocal(p, l)) < 0.12);
  }

  get pane(): GlassPane { return this.way; }
  get broken(): boolean { return (this.car.brokenGlass & Glass[this.way]) !== 0; }
}

/** Someone who a moment ago sat in this car, as a body going `rush` faster than it. */
export function thrownFrom(v: Vehicle, way: WayOut, rush: Vector3, spin: Vector3, random: () => number): Ragdoll {
  const [x, y, z] = v.spec.seat, side = way === 'left' ? 1 : -1, front = way === 'windshield', r = () => random() - 0.5;
  // The glass takes a little of the speed and, being raked, sends them upward.
  const go = rush.clone().multiplyScalar(0.88);
  if (front) go.y = Math.max(go.y, 0) + 1.9 + 0.9 * random();
  else go.addScaledVector(a.set(side, 0.7, 0).transformDirection(v.matrix), Math.max(0, 6 + 2 * random() - go.dot(a)));
  go.add(v.velocity);
  // Head first, then over and over, never quite the same way.
  const tip = (front ? a.set(5 + 2 * random(), 2.4 * r(), 1.6 * r()) : a.set(2 * r(), 2.4 * r(), -side * (5 + 2 * random()))).applyQuaternion(q.setFromRotationMatrix(turn.extractRotation(v.matrix))).clone();
  if (!front) tip.addScaledVector(spin, 0.5);
  return Ragdoll.seated((p) => p.add(b.set(x, y + 0.1, z)).applyMatrix4(v.matrix), go, tip);
}
