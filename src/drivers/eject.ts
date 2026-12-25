import { Matrix4, Quaternion, Vector3 } from 'three';
import { Glass, type GlassPane, type Vehicle } from '../vehicles/vehicle';
import { Ragdoll, type Block } from './people/ragdoll';

/**
 * Share of people whom a crash that is only just hard enough throws out. Harder ones throw out more:
 * at 1.4 times that force twice as many, at twice the force four times as many.
 */
export const EJECT_ODDS = 0.2;

/**
 * What share of people a crash can throw out right now. A round without anybody in the air makes the
 * next one likelier, and once somebody has flown the rest of that round is quieter.
 */
export class EjectLuck {
  /** Rounds in a row in which nobody was thrown out. */
  private dry = 0;
  private flown = false;
  constructor(public base = EJECT_ODDS) {}
  get odds(): number { return Math.min(1, this.flown ? this.base * 0.4 : this.base * (1 + this.dry)); }
  /** Somebody was thrown out while the player was throwing. */
  flew(): void { this.flown = true; }
  /** The player's part of a round is over. */
  roundOver(): void { this.dry = this.flown ? 0 : this.dry + 1; this.flown = false; }
}

/** Speed over the car, m/s, at which someone leaves through the windscreen, does so in spite of an airbag, or leaves through the window beside them. */
const FRONT = 7, BAGGED = 10, SIDE = 6;
/** How fast the car must be rolling, rad/s, to throw them out of the window. */
const ROLL = 3.2;
/** The dashboard reaches this far in from the foot of the windscreen, metres. */
const DASH = 0.24;

const l = new Vector3(), a = new Vector3(), b = new Vector3(), turn = new Matrix4(), q = new Quaternion();

export type WayOut = 'windshield' | 'left' | 'right';
type Seat = readonly [number, number, number];

/**
 * Which way someone would leave a car right now, and how hard they are pushed that way: 1 is just
 * enough. Null if they stay in. `rush` is how much faster than the car they are still going, `spin`
 * how the car turns, both in the world. `seat` is where they sit.
 */
export function wayOut(v: Vehicle, rush: Vector3, spin: Vector3, seat: Seat = v.spec.seat): { way: WayOut; force: number } | null {
  const s = v.spec, side = Math.sign(seat[0]) || 1, along = rush.dot(v.forward);
  // An airbag fills the way to the windscreen, and holds back all but the fastest.
  const front = along / (v.airbags ? BAGGED : FRONT);
  // Whoever sits behind has the front seats in the way.
  if (front > 1 && v.up.y > 0.6 && seat[2] > s.seat[2] - 0.3) return { way: 'windshield', force: front };
  // Nobody leaves through a window that lies on the road.
  if (v.toWorld(side * s.width / 2, (s.beltY + s.height) / 2, seat[2], a).y < 0.8) return null;
  const out = l.set(side, 0, 0).transformDirection(v.matrix), over = Math.abs(spin.dot(v.forward));
  // A turning car throws them clear only while that side is on its way up or over.
  const force = Math.max(rush.dot(out) / SIDE, v.up.y < 0.75 && out.y > 0.1 ? over / ROLL : 0);
  return force > 1 ? { way: side > 0 ? 'left' : 'right', force } : null;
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
  constructor(readonly car: Vehicle, readonly way: WayOut, private seat: Seat = car.spec.seat) { this.measure(); }
  get velocity(): Vector3 { return this.car.velocity; }
  private get side(): number { return this.way === 'left' ? 1 : -1; }

  private measure(): void {
    const v = this.car, s = v.spec, w = s.width / 2 - 0.04;
    if (this.way === 'windshield') {
      v.toLocal(v.deform(this.seat[0], s.cowlY, s.cowl, a), this.sill); v.toLocal(v.deform(this.seat[0], s.height, s.roofFront, a), this.top);
    } else {
      v.toLocal(v.deform(this.side * w, s.beltY, this.seat[2], a), this.sill); v.toLocal(v.deform(this.side * (w - 0.12), s.height, this.seat[2], a), this.top);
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
    const floor = v.spec.floorY ?? 0.24;
    if (l.y < floor + r && l.y > floor - 0.54 && deep < 0.3) push.set(0, floor + r - l.y, 0);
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
    // Whoever has begun to leave does not get stuck half way, and slides up the raked glass and bonnet.
    const way = this.way === 'windshield' ? a.set(0, this.outside ? 0.75 : 0.25, 1) : a.set(this.side, 0.5, 0);
    way.normalize().transformDirection(v.matrix);
    body.hurry(way, v.velocity, this.way === 'windshield' ? (this.outside ? 6 : 4.5) : 6.5, 90 * dt);
    return this.time < 0.8 && body.p.some((p) => this.past(v.toLocal(p, l)) < 0.12);
  }

  get pane(): GlassPane { return this.way; }
  get broken(): boolean { return (this.car.brokenGlass & Glass[this.way]) !== 0; }
}

/** Someone who a moment ago sat in this car, as a body going `rush` faster than it. */
export function thrownFrom(v: Vehicle, way: WayOut, rush: Vector3, spin: Vector3, random: () => number, seat: Seat = v.spec.seat): Ragdoll {
  const [x, y, z] = seat, side = way === 'left' ? 1 : -1, front = way === 'windshield', r = () => random() - 0.5;
  // The glass takes a little of the speed and, being raked, sends them upward.
  const go = rush.clone().multiplyScalar(0.88);
  if (front) go.y = Math.max(go.y, 0) + 2.8 + 1.6 * random();
  else {
    // Flung off the rim of a turning car, fast enough not to be caught by it as it comes round.
    go.addScaledVector(a.set(side, 0.7, 0).transformDirection(v.matrix), Math.max(0, 6.5 + 2 * random() - go.dot(a)));
    go.y = Math.max(go.y, 0) + 2 + random();
  }
  go.add(v.velocity);
  // Head first, then over and over, never quite the same way.
  const tip = (front ? a.set(5 + 2 * random(), 2.4 * r(), 1.6 * r()) : a.set(2 * r(), 2.4 * r(), -side * (5 + 2 * random()))).applyQuaternion(q.setFromRotationMatrix(turn.extractRotation(v.matrix))).clone();
  if (!front) tip.addScaledVector(spin, 0.5);
  return Ragdoll.seated((p) => p.add(b.set(x, y + 0.1, z)).applyMatrix4(v.matrix), go, tip);
}
