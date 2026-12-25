import type { Vehicle } from '../vehicles/vehicle';

/** What the player's hands and feet are asked for. */
export interface Wish { left: boolean; right: boolean; gas: boolean; brake: boolean; handbrake: boolean }

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
/** Fastest it goes, m/s. */
export const TOP = 56;
/** Grip of the player's tyres against everyone else's. */
export const GRIPPY = 1.3;
/** Sideways push the steering asks of the tyres, m/s². They slide at about 12. */
const CORNER = 10.8;
/** How fast a held key takes the car across the road, m/s. */
const ACROSS = 6.5;
/** Seconds without a key after which the car keeps to the line it is on, whatever the road does. */
const SETTLED = 1.3;
/** Between these speeds, m/s, the keys stop turning the wheel itself and set which way the car should point. */
const SLOW = 2.5, QUICK = 7;
/** Widest angle to the road a held key asks for, radians: pulling out must not end broadside across the lanes. */
const SLANT = 0.42;

/**
 * Turns keys into pedals and a steering angle. A key is all or nothing, so this has the feel for it that hands
 * have: at speed a held key points the car across the road by a safe angle, and letting go straightens it up.
 * At walking pace, or in a slide, it simply turns the wheel.
 */
export class Handling {
  /** -1 (right) .. 1 (left): how far the keys have been followed. */
  private turn = 0;
  private foot = 0;
  private was = 0;
  /** How long the step before this one was, seconds: the car has turned for that long since. */
  private since = 0;
  /** How fast the car turns, without the shaking of a bent body, rad/s. */
  private turning = 0;
  /** Extra wheel against whatever pulls the car aside: a bent axle, a wall it rubs along. */
  private against = 0;
  /** Where on the road the car belongs while no key is held, metres to the left of the middle. */
  private line = 0;
  /** Seconds since the last key was let go and the wheel came back to the middle. */
  private calm = 0;

  reset(): void { this.turn = this.foot = this.was = this.since = this.turning = this.against = this.calm = 0; }

  step(car: Vehicle, w: Wish, dt: number): void {
    // Everything a pair of hands knows about grip shrinks with it.
    const g = car.footing, corner = CORNER * g;
    const c = car.controls, f = car.forward, v = car.velocity.dot(f), fast = Math.abs(v), base = car.spec.frontAxle - car.spec.rearAxle;
    // Angle between car and road, positive to the left, and how fast it changes.
    const off = Math.atan2(f.x * car.dir, f.z * car.dir), spin = this.since > 0 && Math.abs(off - this.was) < 0.5 ? (off - this.was) / this.since : 0;
    this.turning += (spin - this.turning) * (car.driven ? 1 : 1 - Math.exp(-dt / 0.035));
    const turning = this.turning;
    this.was = off; this.since = dt;
    const want = (w.left ? 1 : 0) - (w.right ? 1 : 0), rate = (want ? 4 : 5) * dt;
    this.turn += clamp(want - this.turn, -rate, rate);
    const lock = Math.min(0.55, Math.atan((base * corner) / Math.max(9, fast * fast)));
    let steer = this.turn * lock;
    const spun = Math.abs(off) > 0.9 || v < 3 || w.handbrake, guide = spun ? 0 : clamp((v - SLOW) / (QUICK - SLOW), want ? 0 : 0.6, 1);
    if (guide > 0) {
      const place = car.position.x * car.dir, across = car.velocity.x * car.dir;
      // Hands off, it straightens up, and from then on stays on that line through bends and bumps.
      this.calm = want || Math.abs(place - this.line) > 1.6 ? 0 : this.calm + (Math.abs(this.turn) < 0.02 ? dt : 0);
      if (this.calm < SETTLED && !(this.calm > 0 && Math.abs(across) < 0.3)) this.line = place; else this.calm = Math.max(this.calm, SETTLED);
      const go = this.turn * Math.min(SLANT * v, ACROSS * Math.sqrt(g)) + (want ? 0 : clamp((this.line - place) * 0.8, -1.2, 1.2));
      const aim = clamp((go + (go - across) * 0.3) / v, -SLANT, SLANT), swing = clamp((aim - off) * 3, (-0.8 * corner) / v, (0.8 * corner) / v);
      // A bent car pulls to one side. Lean against that, but only a car that has been hit: it makes a sound one weave.
      // Only ever to straighten up: leaning on a wall with the key held must not wind it up.
      this.against = car.crashed && (aim - off) * off < 0 ? clamp(this.against + (swing - turning) * dt * 0.2, -0.09, 0.09) : this.against * Math.exp(-dt * 6);
      // More wheel than a steady bend needs, until the car has answered. Too little of it at speed, and the car swings to and fro.
      const most = 1.25 * lock + 0.05;
      steer += (clamp(((swing + (swing - turning) * (0.5 + v * 0.12)) * base) / v, -most, most) + this.against - steer) * guide;
    } else this.against = 0;
    const hands = (guide > 0 ? 1.4 : 6) * dt;
    c.steer = clamp(c.steer + clamp(steer - c.steer, -hands, hands), -0.55, 0.55);

    const back = v < 0.8 && w.brake && !w.gas, push = w.gas && v > -1 ? 1 : back ? -0.55 : 0;
    this.foot += clamp(push - this.foot, -8 * dt, 4 * dt);
    if (push === 0 || push * this.foot < 0) this.foot = push * Math.min(1, dt * 8);
    c.throttle = this.foot > 0 ? this.foot * clamp((TOP - v) / 3, 0, 1) : v > -9 ? this.foot : 0;
    // Firm, but short of locking the wheels, so the car still steers.
    c.brake = w.brake && !back ? 0.8 : w.gas && v < -1 ? 0.7 : !w.gas && fast < 0.4 && !back ? 0.3 : 0;
    if (car.slick) {
      // The car's own electronics: no more push or brake than leaves the tyres something to steer with.
      const spare = want || Math.abs(off) > 0.06 ? 0.6 : 0.9;
      c.throttle = Math.min(c.throttle, (spare * car.holds) / (car.spec.power * car.tune));
      c.brake = Math.min(c.brake, (spare * car.holds) / 11.3);
    }
    c.handbrake = w.handbrake;
  }
}
