import type { Vehicle } from '../vehicles/vehicle';

/** What the player's hands and feet are asked for. */
export interface Wish { left: boolean; right: boolean; gas: boolean; brake: boolean; handbrake: boolean }

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
/** Fastest it goes, m/s. */
export const TOP = 56;
/** Sideways push the steering asks of the tyres, m/s². They slide at about 9. */
const CORNER = 7.8;
/** Fastest the car crosses the road, m/s, so a key held too long does not spin it. */
const ACROSS = 13;

/**
 * Turns keys into pedals and a steering angle. A key is all or nothing, so this has the feel for it that hands
 * have: the faster, the less wheel, and with no key held the car straightens up along the road by itself.
 */
export class Handling {
  /** -1 (right) .. 1 (left): how far the keys have been followed. */
  private turn = 0;
  private foot = 0;

  reset(): void { this.turn = this.foot = 0; }

  step(car: Vehicle, w: Wish, dt: number): void {
    const c = car.controls, f = car.forward, v = car.velocity.dot(f), fast = Math.abs(v), base = car.spec.frontAxle - car.spec.rearAxle;
    // Angle between car and road, positive to the left.
    const off = Math.atan2(f.x * car.dir, f.z * car.dir), want = (w.left ? 1 : 0) - (w.right ? 1 : 0);
    const rate = (want ? 5 : 7) * dt;
    this.turn += clamp(want - this.turn, -rate, rate);
    const lock = Math.min(0.55, Math.atan((base * CORNER) / Math.max(9, fast * fast)));
    let k = this.turn;
    if (fast > 14 && !w.handbrake) k *= clamp((Math.asin(Math.min(0.7, ACROSS / fast)) - off * Math.sign(k)) / 0.1, 0, 1);
    // Straightens up, but does not try to undo a spin.
    const settle = v > 3 && Math.abs(off) < 0.9 ? clamp((-2.2 * off * base) / fast, -lock, lock) * (1 - Math.abs(this.turn)) : 0;
    c.steer = clamp(k * lock + settle, -0.55, 0.55);

    const back = v < 0.8 && w.brake && !w.gas, push = w.gas && v > -1 ? 1 : back ? -0.55 : 0;
    this.foot += clamp(push - this.foot, -8 * dt, 4 * dt);
    if (push === 0 || push * this.foot < 0) this.foot = push * Math.min(1, dt * 8);
    c.throttle = this.foot > 0 ? this.foot * clamp((TOP - v) / 3, 0, 1) : v > -9 ? this.foot : 0;
    // Firm, but short of locking the wheels, so the car still steers.
    c.brake = w.brake && !back ? 0.8 : w.gas && v < -1 ? 0.7 : !w.gas && fast < 0.4 && !back ? 0.3 : 0;
    c.handbrake = w.handbrake;
  }
}
