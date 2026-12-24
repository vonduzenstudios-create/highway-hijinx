import { Vector3 } from 'three';
import type { GameContext } from '../core/context';
import type { Vehicle } from '../vehicles/vehicle';
import { LANES, laneX } from '../world/road';

/** What the driver's face and body should show. Read by the figure renderer. */
export type Mood = 'calm' | 'alert' | 'panic' | 'brace' | 'stunned';

/** Traits that make two drivers react differently to the same thing. */
export interface Personality {
  /** Seconds between seeing trouble and moving a foot. */
  reaction: number;
  /** Seconds of gap they like to keep. */
  headway: number;
  /** 0 freezes and stamps on the brake, 1 steers out of trouble. */
  nerve: number;
  /** Chance to notice something falling before it lands. */
  attention: number;
  topSpeed: number;
}

/**
 * One driver. Sees what is ahead, decides after a human delay, and writes VehicleControls.
 * It never moves the car directly, so tyres and damage keep the last word.
 */
export class DriverBrain {
  mood: Mood = 'calm';
  /** World point the driver is looking at, or null for the road ahead. */
  gaze: Vector3 | null = null;
  readonly traits: Personality;
  private targetX: number;
  private seenTrouble = -1;
  private actAt = Infinity;
  private plan: 'none' | 'brake' | 'swerve' = 'none';
  private perceivedClosing = 0;
  private stunUntil = 0;
  private hornUntil = 0;
  private wobble: number;

  constructor(readonly car: Vehicle, ctx: GameContext) {
    const r = ctx.random;
    this.traits = {
      reaction: 0.45 + 1.1 * r() * r() + 0.15, headway: 0.6 + r() * 1.3, nerve: r(), attention: 0.3 + 0.7 * r(),
      topSpeed: 33 - car.lane * 2.8 + (r() - 0.5) * 4,
    };
    this.targetX = laneX(car.lane, car.dir);
    this.wobble = r() * 100;
  }

  /** The car was hit. `severity` is roughly the speed change, m/s. */
  onHit(ctx: GameContext, severity: number): void {
    this.mood = 'brace';
    this.stunUntil = Math.max(this.stunUntil, ctx.time + Math.min(5, 0.35 + severity * 0.3));
    ctx.events.emit('driverReacted', { vehicle: this.car, kind: 'brace' });
  }

  /** Something frightening at a point: a thing falling, a crash alongside. */
  startle(ctx: GameContext, at: Vector3, danger: boolean): void {
    if (this.mood === 'brace' || this.mood === 'stunned') return;
    if (!this.gaze) this.gaze = new Vector3();
    this.gaze.copy(at);
    if (this.mood === 'calm') { this.mood = 'alert'; ctx.events.emit('driverReacted', { vehicle: this.car, kind: 'startle' }); }
    if (danger) this.notice(ctx);
  }

  private notice(ctx: GameContext): void {
    if (this.seenTrouble >= 0) return;
    this.seenTrouble = ctx.time;
    this.actAt = ctx.time + this.traits.reaction * (this.mood === 'alert' ? 0.7 : 1);
  }

  think(ctx: GameContext, dt: number): void {
    const v = this.car, c = v.controls, t = ctx.time;
    if (v.crashed) { this.afterCrash(ctx, dt); return; }

    // What is in front: nearest thing whose path overlaps ours.
    const px = v.position.x, pz = v.position.z;
    let gap = 160, lead: Vehicle | null = null;
    for (const o of ctx.vehicles) {
      if (o === v) continue;
      const ahead = (o.position.z - pz) * v.dir;
      if (ahead <= 0 || ahead > 160) continue;
      const eta = Math.min(2, ahead / Math.max(4, v.speed));
      const lateral = Math.abs(o.position.x + o.velocity.x * eta * 0.5 - (px + (this.targetX - px) * Math.min(1, eta)));
      const across = Math.abs(o.forward.x) * o.spec.length * 0.5;
      if (lateral > (o.spec.width + v.spec.width) / 2 + across + 0.15) continue;
      const g = ahead - (o.spec.length + v.spec.length) / 2;
      if (g < gap) { gap = g; lead = o; }
    }

    const leadSpeed = lead ? lead.velocity.z * v.dir : v.speed;
    // People judge closing speed late and smoothly, which is what makes pile-ups.
    this.perceivedClosing += (v.speed - leadSpeed - this.perceivedClosing) * Math.min(1, dt / (this.traits.reaction * 0.75));
    const closing = this.perceivedClosing;
    const wanted = 2.5 + Math.max(0, v.speed * this.traits.headway + (v.speed * closing) / (2 * Math.sqrt(2.2 * 3)));
    let a = 2 * (1 - Math.pow(v.speed / this.traits.topSpeed, 4) - (lead ? Math.pow(wanted / Math.max(0.5, gap), 2) : 0));

    const needed = lead && closing > 0.5 ? (closing * closing) / (2 * Math.max(0.5, gap - 1.5)) : 0;
    if (needed > 4.5) this.notice(ctx);
    if (this.seenTrouble >= 0 && t >= this.actAt) {
      if (this.plan === 'none') {
        const side = this.escapeLane(ctx);
        this.plan = side !== null && (this.traits.nerve > 0.55 || needed > 8) ? 'swerve' : 'brake';
        if (this.plan === 'swerve') { v.lane = side!; this.targetX = laneX(side!, v.dir); }
        this.mood = 'panic';
        if (this.traits.nerve > 0.35) { this.hornUntil = t + 0.5 + ctx.random() * 1.4; ctx.events.emit('driverReacted', { vehicle: v, kind: 'horn' }); }
        ctx.events.emit('driverReacted', { vehicle: v, kind: this.plan });
      }
      // A panicking driver stamps, and only eases off once the danger has clearly passed.
      a = Math.min(a, this.plan === 'brake' ? -10 : -4.5);
      if (needed < 1 && (gap > 25 || v.speed < 1) && t - this.actAt > 1.2) {
        this.seenTrouble = -1; this.actAt = Infinity; this.plan = 'none'; this.mood = 'alert';
      }
    } else if (this.mood === 'alert' && this.seenTrouble < 0 && ctx.random() < dt * 0.4) { this.mood = 'calm'; this.gaze = null; }

    c.throttle = a > 0 ? Math.min(1, a / v.spec.power) : 0;
    c.brake = a < -0.25 ? Math.min(1, -a / 10) : 0;
    if (v.speed < 0.6 && gap < 4) { c.throttle = 0; c.brake = 0.4; }
    c.horn = t < this.hornUntil;
    c.hazards = v.speed < 5 && this.mood !== 'calm';
    this.steerTo(this.targetX + Math.sin(t * 0.5 + this.wobble) * 0.14, this.plan === 'swerve' ? 0.55 : 1.1, dt);
  }

  private steerTo(x: number, lookSeconds: number, dt: number): void {
    const v = this.car, look = Math.max(6, v.speed * lookSeconds);
    const dx = x - v.position.x, dz = look * v.dir;
    const l = Math.hypot(dx, dz), base = v.spec.frontAxle - v.spec.rearAxle;
    // Component of the aim point to the car's left.
    const left = (dx * v.forward.z - dz * v.forward.x) / l;
    const want = Math.max(-0.55, Math.min(0.55, Math.atan((2 * base * left) / look)));
    const rate = (this.mood === 'panic' ? 1.6 : 0.6) * dt; // how fast hands can turn the wheel
    v.controls.steer += Math.max(-rate, Math.min(rate, want - v.controls.steer));
  }

  private escapeLane(ctx: GameContext): number | null {
    const v = this.car;
    for (const lane of ctx.random() < 0.5 ? [v.lane - 1, v.lane + 1] : [v.lane + 1, v.lane - 1]) {
      if (lane < 0 || lane >= LANES) continue;
      const x = laneX(lane, v.dir);
      if (ctx.vehicles.every((o) => o === v || Math.abs(o.position.x - x) > 2.4 ||
        (o.position.z - v.position.z) * v.dir > 20 + v.speed * 2 || (o.position.z - v.position.z) * v.dir < -9)) return lane;
    }
    return null;
  }

  private afterCrash(ctx: GameContext, dt: number): void {
    const v = this.car, c = v.controls;
    c.throttle = 0; c.horn = false; c.hazards = true;
    if (ctx.time < this.stunUntil) { c.brake = this.traits.nerve < 0.4 ? 0.9 : 0; return; }
    this.mood = v.speed > 3 ? 'panic' : 'stunned';
    c.brake = 0.85;
    if (v.speed > 4) this.steerTo(this.targetX, 0.8, dt); else c.steer *= 1 - Math.min(1, dt * 2);
  }
}
