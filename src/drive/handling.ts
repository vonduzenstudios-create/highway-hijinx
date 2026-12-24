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
const ACROSS = 8;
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
  /** Extra wheel against whatever pulls the car aside: a bent axle, a wall it rubs along. */
  private against = 0;

  reset(): void { this.turn = this.foot = this.was = this.against = 0; }

  step(car: Vehicle, w: Wish, dt: number): void {
    const c = car.controls, f = car.forward, v = car.velocity.dot(f), fast = Math.abs(v), base = car.spec.frontAxle - car.spec.rearAxle;
    // Angle between car and road, positive to the left, and how fast it changes.
    const off = Math.atan2(f.x * car.dir, f.z * car.dir), turning = Math.abs(off - this.was) < 0.5 ? (off - this.was) / dt : 0;
    this.was = off;
    const want = (w.left ? 1 : 0) - (w.right ? 1 : 0), rate = (want ? 5 : 7) * dt;
    this.turn += clamp(want - this.turn, -rate, rate);
    const lock = Math.min(0.55, Math.atan((base * CORNER) / Math.max(9, fast * fast)));
    let steer = this.turn * lock;
    const spun = Math.abs(off) > 0.9 || v < 3 || w.handbrake, guide = spun ? 0 : clamp((v - SLOW) / (QUICK - SLOW), want ? 0 : 0.6, 1);
    if (guide > 0) {
      const aim = this.turn * Math.min(SLANT, ACROSS / v), swing = clamp((aim - off) * 3.6, -CORNER / v, CORNER / v);
      // A little more wheel than a steady bend needs, until the car has answered.
      // Only ever to straighten up: leaning on a wall with the key held must not wind it up.
      this.against = (aim - off) * off < 0 ? clamp(this.against + (swing - turning) * dt * 0.35, -0.09, 0.09) : this.against * Math.exp(-dt * 6);
      steer += (clamp(((swing + (swing - turning) * 0.35) * base) / v, -1.25 * lock, 1.25 * lock) + this.against - steer) * guide;
    } else this.against = 0;
    c.steer = clamp(steer, -0.55, 0.55);

    const back = v < 0.8 && w.brake && !w.gas, push = w.gas && v > -1 ? 1 : back ? -0.55 : 0;
    this.foot += clamp(push - this.foot, -8 * dt, 4 * dt);
    if (push === 0 || push * this.foot < 0) this.foot = push * Math.min(1, dt * 8);
    c.throttle = this.foot > 0 ? this.foot * clamp((TOP - v) / 3, 0, 1) : v > -9 ? this.foot : 0;
    // Firm, but short of locking the wheels, so the car still steers.
    c.brake = w.brake && !back ? 0.8 : w.gas && v < -1 ? 0.7 : !w.gas && fast < 0.4 && !back ? 0.3 : 0;
    c.handbrake = w.handbrake;
  }
}
