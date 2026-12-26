import { Vector3 } from 'three';
import type { GameContext } from '../core/context';
import { pressed } from '../vehicles/ruin';
import type { Vehicle } from '../vehicles/vehicle';
import { OUT, type DriverBrain, type Mood, type Personality } from './brain';
import type { Place } from './places';

/** What a body asks of the mind in it, whether that mind drives the car or only comes along. */
export interface Mind {
  readonly car: Vehicle;
  mood: Mood;
  /** World point they look at, or null for the road ahead. */
  gaze: Vector3 | null;
  readonly traits: Pick<Personality, 'reaction' | 'nerve' | 'attention'>;
  /** 0 unhurt .. 1 out cold. */
  injury: number;
  /** Out of the seat, or on the way. */
  absent: boolean;
  thrown: boolean;
  /** How much faster than the car a loose person would be going. */
  readonly rush: Vector3;
  /** Game time the airbag in front of them went off, or -1. */
  readonly airbagAt: number;
  /** The car has a flat tyre. */
  readonly lame?: boolean;
  /** Has stopped for the money on the road and wants out. */
  readonly tempted?: boolean;
  /** The car is glued to the road. */
  readonly mired?: boolean;
  /** Seconds stuck in a jam, long enough of which makes people get out. */
  readonly waiting: number;
  readonly distracted: boolean;
  readonly steering: 'none' | 'brake' | 'swerve';
  cry: DriverBrain['cry'];
  dazed(ctx: GameContext): boolean;
  /** Fear of being hit right now, 0..1. */
  dread(ctx: GameContext): number;
}

/** How somebody passes the time in a car they do not drive. */
export type Pastime = 'road' | 'window' | 'chat' | 'phone' | 'doze' | 'film';
/** What their hands do. */
export type Hands = 'lap' | 'phone' | 'film' | 'point' | 'handle' | 'dash' | 'both' | 'seat' | 'belt' | 'head';
/** What there is to hold on to, and how often it is chosen: the handle over the door, one hand or both against what is in front, the cushion, the belt. */
const HOLDS: [Hands, number][] = [['handle', 0.34], ['dash', 0.22], ['seat', 0.22], ['belt', 0.14], ['both', 0.08]];

/** Seconds each pastime lasts at least, and how much longer at most; then how often it is chosen. */
const LASTS: Record<Pastime, [number, number, number]> = { road: [3, 6, 0.24], window: [4, 9, 0.22], chat: [6, 14, 0.3], phone: [6, 20, 0.24], doze: [0, 0, 0], film: [4, 6, 0] };
/** Share of passengers who are asleep until something wakes them. */
const ASLEEP = 0.09;
const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const A = new Vector3();

/** Someone near them whom they can look at. */
export interface Companion { readonly out: boolean; readonly position: Vector3; readonly place: Place }

/** Where the eyes of someone in a seat are, in the world. */
export const headOf = (v: Vehicle, p: Place, out: Vector3) => v.toWorld(p.seat[0], p.seat[1] + 0.7, p.seat[2] + 0.06, out);

/**
 * A passenger. Chats, looks out of the window or at a phone; sees trouble in their own time, often before the
 * driver does, and then can do nothing but shout, point, hold on and stamp on a brake that is not there.
 */
export class Rider implements Mind {
  mood: Mood = 'calm';
  gaze: Vector3 | null = null;
  readonly traits: Pick<Personality, 'reaction' | 'nerve' | 'attention'>;
  injury = 0;
  absent = false;
  thrown = false;
  cry: DriverBrain['cry'] = null;
  pastime: Pastime;
  hands: Hands = 'lap';
  /** Foot on the brake that is not there, 0..1. */
  stamp = 0;
  /** Chatting right now: who has the word, and where the driver glances, if at all. */
  talks = false; heard = false;
  glance: Vector3 | null = null;
  private fright: { at: Vector3; hit: number; act: number; acted: boolean } | null = null;
  private stunUntil = 0;
  private lastHit = -9;
  private until = 0;
  private turn = 0; private glanceUntil = 0;
  /** Heads stay turned towards a crash until then. */
  private stareUntil = 0;
  private clingFrom = 0; private clingUntil = 0;
  private crashedAt = -1;
  private wander: number;
  /** How long a blow leaves them dazed, next to the driver. */
  private shaken: number;
  private stare = new Vector3(); private seen = new Vector3(); private mate = new Vector3();

  /** `random` is their own, so that taking passengers along does not change the traffic a seed gives. */
  constructor(readonly driver: DriverBrain, readonly place: Place, private random: () => number) {
    const r = random;
    this.traits = { reaction: 0.4 + 0.9 * r() * r(), nerve: r(), attention: 0.2 + 0.8 * r() };
    this.wander = r() * 100; this.shaken = 0.6 + 0.9 * r();
    this.pastime = r() < ASLEEP ? 'doze' : 'road';
    this.until = r() * 5;
  }

  get car(): Vehicle { return this.driver.car; }
  get rush(): Vector3 { return this.driver.rush; }
  /** One sensor fires both bags. There are none behind. */
  get airbagAt(): number { return this.place.index === 1 ? this.driver.airbagAt : -1; }
  /** They get out in a jam once the driver has. */
  get waiting(): number { return this.driver.absent ? this.driver.waiting : 0; }
  get distracted(): boolean { return this.hands === 'phone'; }
  get steering(): 'none' { return 'none'; }
  get asleep(): boolean { return this.pastime === 'doze'; }
  dazed(ctx: GameContext): boolean { return ctx.time < this.stunUntil; }
  dread(ctx: GameContext): number {
    const f = this.fright;
    return f && f.acted && ctx.time < f.hit + 0.4 ? clamp(1.25 - (f.hit - ctx.time) * 1.6, 0, 1) : 0;
  }

  /** The car was hit. */
  onHit(ctx: GameContext, severity: number): void {
    if (this.absent) return;
    if (ctx.time > this.lastHit + 0.8 && this.random() < 0.8) this.cry?.(severity > 2.5 ? 'groan' : 'scream', 0.7);
    this.lastHit = ctx.time;
    this.wake(); this.mood = 'brace'; this.fright = null;
    this.stunUntil = Math.max(this.stunUntil, ctx.time + Math.min(5, (0.35 + severity * 0.3) * this.shaken));
  }

  private wake(): void { if (this.pastime === 'doze' || this.pastime === 'phone') { this.pastime = 'road'; this.until = 0; } }

  /** Whether they catch sight of something in the air during this step. Someone on a phone has to look up first. */
  sees(dt: number): boolean { return !this.fright && !this.asleep && this.random() < (0.35 + this.traits.attention) * dt * (this.pastime === 'phone' ? 3 : 9); }

  /**
   * Sees something that will hit the car, `seconds` from now. True when they cry out, which a driver who was
   * looking elsewhere hears.
   */
  notice(ctx: GameContext, at: Vector3, seconds: number): boolean {
    if (this.fright || this.absent || this.car.crashed || this.asleep) return false;
    const r = this.random;
    this.fright = { at, hit: ctx.time + seconds, act: ctx.time + 0.3 + 0.35 * this.traits.reaction * r() + 0.1 * r(), acted: false };
    this.wake();
    if (this.mood === 'calm') this.mood = 'alert';
    if (r() > 0.25 + 0.6 * this.traits.nerve) { this.cry?.('panic', Math.max(0.3, seconds)); return true; }
    if (r() < 0.6) { this.cry?.('gasp', 0.4); return true; }
    return false;
  }

  /** The driver stamps on the brake or wrenches the wheel. Even sleepers notice that. */
  thrownAbout(ctx: GameContext, at: Vector3 | null): void {
    if (this.absent || this.car.crashed) return;
    if (this.asleep) this.cry?.('gasp', 0.4);
    this.wake();
    // It takes everyone their own moment to grab something.
    if (ctx.time > this.clingUntil) this.clingFrom = ctx.time + 0.08 + 0.5 * this.traits.reaction * this.random();
    this.clingUntil = ctx.time + 1.6 + 1.5 * (1 - this.traits.nerve) + 0.8 * this.random();
    if (this.mood === 'calm') this.mood = 'alert';
    if (at && !this.fright) { this.stare.copy(at); this.stareUntil = Math.max(this.stareUntil, ctx.time + 1.2); }
  }

  /** A crash somewhere near. They have nothing better to do than look, for as long as there is something to see. */
  startle(ctx: GameContext, at: Vector3): void {
    if (this.absent || this.mood === 'brace' || (this.asleep && this.random() < 0.4)) return;
    this.wake();
    this.stare.copy(at); this.stareUntil = ctx.time + 3 + 5 * this.random();
    if (this.mood === 'calm') this.mood = 'alert';
    // Some hold up a phone to it once they are sure that it is not coming their way.
    if (this.random() < 0.22) { this.pastime = 'film'; this.until = this.stareUntil + 3; }
  }

  /** `mate` is the driver, `calm` that nothing is wrong on this road. */
  think(ctx: GameContext, mate: Companion | undefined, dt: number): void {
    const v = this.car, t = ctx.time;
    this.feel(ctx);
    this.talks = this.heard = false; this.glance = null;
    if (!this.holding) this.held = null;
    if (this.absent) return;
    const near = mate ? (mate.out ? this.mate.copy(mate.position).setY(mate.position.y + 1.3) : headOf(v, mate.place, this.mate)) : null;
    if (v.alight > 0.05 && this.injury < OUT && !this.dazed(ctx)) { this.scorch(ctx, near); return; }
    if (v.crashed) { this.after(ctx, near, dt); return; }
    const f = this.fright;
    if (f) {
      if (t >= f.act) { if (!f.acted) { f.acted = true; this.mood = 'panic'; } this.stamp = Math.min(1, this.stamp + dt * 7); }
      if (t > f.hit + 1) { this.fright = null; this.mood = 'alert'; this.stareUntil = t + 2; this.stare.copy(f.at); }
      this.gaze = f.at;
      // Point at it while there is time, hold on when there is not.
      this.hands = !f.acted ? 'lap' : this.traits.nerve > 0.5 && f.hit - t > 0.45 ? 'point' : this.cling;
      return;
    }
    const { steering } = this.driver, held = t > this.clingFrom && (t < this.clingUntil || (steering !== 'none' && this.holding));
    this.stamp += ((steering === 'brake' ? 1 : 0) - this.stamp) * Math.min(1, dt * 6);
    this.hands = held ? this.cling : 'lap';
    if (t < this.stareUntil) {
      this.gaze = this.stare;
      if (this.pastime === 'film' && !held) this.hands = 'film';
      return;
    }
    if (held) { this.gaze = null; return; }
    if (this.mood !== 'calm' && this.random() < dt * 0.5) this.mood = 'calm';
    this.idle(ctx, near);
  }

  /** The car is burning: they stare at the flames, scream at the driver to stop, and get out as soon as it does. */
  private scorch(ctx: GameContext, near: Vector3 | null): void {
    const v = this.car, t = ctx.time;
    this.fright = null; this.wake(); this.pastime = 'road'; this.mood = 'panic'; this.hands = this.cling;
    this.gaze = near && Math.sin((t + this.wander) * 2.3) > 0.5 ? near : v.toWorld(0, v.spec.cowlY, v.spec.cowl + 0.5, this.seen);
    if (t > this.screamAt) { if (this.screamAt) this.cry?.('scream', 0.9); this.screamAt = t + (this.screamAt ? 1.3 : 0.3) + this.random(); }
  }
  private screamAt = 0;

  /** Whatever they have got hold of. They choose anew each time, and rather something else than whoever sits beside them. */
  private get cling(): Hands {
    if (!this.held) {
      const taken = this.mates.map((m) => m.held);
      let k = this.random() * HOLDS.reduce((s, [h, odds]) => s + (taken.includes(h) ? 0.15 : 1) * odds, 0);
      this.held = 'handle';
      for (const [h, odds] of HOLDS) if ((k -= (taken.includes(h) ? 0.15 : 1) * odds) < 0) { this.held = h; break; }
    }
    return this.held;
  }
  private held: Hands | null = null;
  /** The other passengers. */
  mates: readonly Rider[] = [];
  /** Holding on to something. */
  get holding(): boolean { return this.held !== null && this.hands === this.held; }

  /** Nothing is wrong. */
  private idle(ctx: GameContext, near: Vector3 | null): void {
    const t = ctx.time, r = this.random, v = this.car;
    if (this.pastime === 'doze') { this.gaze = null; return; }
    if (t > this.until) {
      let k = r();
      for (const [p, [least, more, odds]] of Object.entries(LASTS) as [Pastime, [number, number, number]][]) {
        k -= odds;
        if (k < 0) { this.pastime = p; this.until = t + least + more * r(); break; }
      }
      if (k >= 0) { this.pastime = 'road'; this.until = t + 3; }
    }
    this.gaze = null;
    const w = this.wander + t * 0.23;
    if (this.pastime === 'window') this.gaze = v.toWorld(this.place.side * 14, 1 + Math.sin(w * 1.7), 5 + 9 * Math.sin(w), this.seen);
    else if (this.pastime === 'phone') this.hands = 'phone';
    else if (this.pastime === 'chat' && near) {
      // Turns of a few seconds. They look at each other now and then, the driver only for a moment and with a clear road.
      const beat = Math.floor(w * 1.6), mine = Math.sin(beat * 12.9898 + this.wander) > -0.15;
      if (beat !== this.turn) { this.turn = beat; if (this.driver.mood === 'calm' && this.driver.steering === 'none' && r() < 0.35) this.glanceUntil = t + 0.5 + 0.4 * r(); }
      this.talks = mine; this.heard = !mine;
      if (Math.sin(w * 4.1) > -0.35) this.gaze = near;
      if (t < this.glanceUntil && this.place.index === 1 && this.driver.mood === 'calm') this.glance = headOf(v, this.place, this.seen);
    }
  }

  /** In a wreck: come to, see to the driver, then look at what is going on out there. */
  private after(ctx: GameContext, near: Vector3 | null, dt: number): void {
    const t = ctx.time;
    if (this.crashedAt < 0) this.crashedAt = t;
    this.fright = null; this.stamp = Math.max(0, this.stamp - dt * 3); this.pastime = 'road';
    if (this.injury >= OUT) { this.mood = 'stunned'; this.gaze = null; this.hands = 'lap'; return; }
    if (this.dazed(ctx)) { this.gaze = null; return; }
    const moving = this.car.speed > 4;
    this.mood = moving ? 'panic' : this.injury > 0.45 ? 'stunned' : 'alert';
    this.hands = moving ? this.cling : this.injury > 0.12 && this.wander % 2 < 1 ? 'head' : 'lap';
    const s = (t - this.stunUntil + this.wander) % 7;
    // Is the driver all right?
    if (moving) this.gaze = null; else if (near && (t - this.stunUntil < 2.2 || s < 2)) { this.gaze = near; this.talks = this.injury < 0.4 && s % 1.6 < 1; } else this.gaze = s < 4.5 ? null : this.car.toWorld(this.place.side * 9, 1.2, 4 * Math.sin(this.wander), this.seen);
  }

  private bent = 0;
  /** What the crash does to them: like the driver, worse when it comes through their own door. */
  private feel(ctx: GameContext): void {
    const v = this.car, dv = this.rush.length();
    if (!v.crashed || this.absent) return;
    if (this.bent !== v.body.deformVersion) {
      this.bent = v.body.deformVersion;
      const press = pressed(v, this.place.seat);
      if (press > this.injury) { this.injury = press; this.stunUntil = Math.max(this.stunUntil, ctx.time + 4 * press); }
    }
    if (dv < 3) return;
    const beside = Math.max(0, this.rush.dot(A.set(this.place.side, 0, 0).transformDirection(v.matrix))) / dv;
    this.injury = Math.max(this.injury, clamp(((dv - 3.5) / 16) * (0.9 + 0.4 * beside), 0, 1));
    this.stunUntil = Math.max(this.stunUntil, ctx.time + Math.min(5, dv * 0.22 * this.shaken));
  }
}
