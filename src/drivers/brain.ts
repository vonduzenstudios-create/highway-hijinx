import { Vector3 } from 'three';
import type { GameContext } from '../core/context';
import { pace, visible } from './conditions';
import { pulledBy, tailOf, wholeRig } from '../vehicles/rig';
import type { ItemDef } from '../throwing/catalog';
import { pressed } from '../vehicles/ruin';
import { covered, wipe } from '../vehicles/screen';
import type { Vehicle } from '../vehicles/vehicle';
import { appraise, heft, Threat } from './appraise';
import { INNER_EDGE, LANE_WIDTH, LANES, laneX, RAIL_X, SHOULDER, SHOULDER_X } from '../world/road';

/** What the driver's face and body should show. Read by the figure renderer. */
export type Mood = 'calm' | 'alert' | 'panic' | 'brace' | 'stunned';

/** Traits that make two drivers react differently to the same thing. */
export interface Personality {
  /** Seconds between seeing trouble and moving a foot. */
  reaction: number;
  /** Seconds of gap they like to keep. Many people tailgate. */
  headway: number;
  /** 0 freezes and stamps on the brake, 1 steers out of trouble. */
  nerve: number;
  /** Chance to notice something falling before it lands, and how far ahead they look. */
  attention: number;
  /** 0 waits politely in a jam, 1 is on the shoulder within seconds. */
  impatience: number;
  topSpeed: number;
}

/** What lies along one possible line down the road. */
interface Path { gap: number; speed: number; clear: boolean; heft: number }

/** Everywhere a car can aim for: lane centres, the lines between them, and the shoulder. */
const LINES = [0, 1, 2, 0.5, 1.5, 2.5, 3] as const;
/** How fast people cross lanes when nothing is wrong and when they are in a hurry to, m/s. */
const UNHURRIED = 2, HURRIED = 4;
/** Seconds before someone who has just changed lane at speed thinks of changing again. */
const SETTLE = 2.5;
/** Finer steps, tried by drivers who are stuck and hunting for a gap between wrecks. */
const THREAD = [...LINES, -0.2, 0.25, 0.75, 1.25, 1.75, 2.25, 2.75];
const lineX = (line: number, dir: 1 | -1) => (line === 3 ? -dir * SHOULDER_X : -dir * (INNER_EDGE + (line + 0.5) * LANE_WIDTH));

const NOTHING = { clouds: [], swarms: [] };
/** How far one sees within thick smoke, metres. */
const MURKY = 5;

/** Share of the windscreen that has to be covered before they cannot see where they are going. */
const BLIND = 0.45;
/** How often the horn sticks once the airbag has torn it from the wheel. */
const STICKS = 0.16;

/** Hurt this badly, somebody is unconscious. */
export const OUT = 0.85;
/** A car bent more than this has seen about 9 m/s of crash. Its driver stops, whatever still turns. */
const BEATEN = 0.18;

/** Seconds a car takes to answer the wheel, for each m/s it is going. */
const LAG = 0.016;

const here: Path = { gap: 0, speed: 0, clear: true, heft: 1 }, there: Path = { gap: 0, speed: 0, clear: true, heft: 1 };
const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);

/** Something about to hit them, and what they are doing about it. */
interface Fright {
  /** Where it is now. A live position for things in the air. */
  at: Vector3;
  /** When it arrives, game time. */
  hit: number;
  /** When hands and feet get the message, and whether they have. */
  act: number; acted: boolean;
  /** Where across the road they steer to get past it, or null to stay in line and only brake. */
  aim: number | null;
  /** How hard they brake, m/s². */
  brake: number;
  /** When it is over. */
  end: number;
}

/** Something came close, but not at them: a dab on the brake and a little room, without leaving the lane. */
interface Flinch { from: number; until: number; brake: number; shift: number }

/** Metres of air people want between the car and what they steer around. */
const ROOM = 0.35;
/** Share of drivers who stop for money on the road. */
const GREEDY = 0.55;

/**
 * One driver. Sees what is ahead, decides after a human delay, and writes VehicleControls.
 * It never moves the car directly, so tyres and damage keep the last word.
 *
 * Crashes spread because of how people fail: they look away, follow too closely, judge closing
 * speed late, brake softer than the car could, and swerve without checking the mirror.
 */
export class DriverBrain {
  mood: Mood = 'calm';
  /** World point the driver is looking at, or null for the road ahead. */
  gaze: Vector3 | null = null;
  readonly traits: Personality;
  /** 0 unhurt .. 1 out cold. */
  injury = 0;
  /** Which line they aim for: 0..2 are lanes, halves straddle two, 3 is the shoulder. */
  line: number;
  private targetX: number;
  private seenTrouble = -1;
  private actAt = Infinity;
  private plan: 'none' | 'brake' | 'swerve' = 'none';
  private perceivedClosing = 0;
  private pedal = 0;
  private stunUntil = 0;
  private hornUntil = 0;
  private lapseUntil = 0;
  private nextLapse: number;
  private nextLook: number;
  private stuck = 0;
  /** People walking about, whom a driver should not run over. Set by the driver system. */
  onFoot: readonly { position: Vector3; velocity: Vector3 }[] = [];
  /** Burning petrol, which nobody drives into if they can help it. Set by the driver system. */
  fires: readonly { at: Vector3; radius: number; heat: number; car: Vehicle | null }[] = [];
  /** Smoke that nobody sees through, and bees. Set by the driver system. */
  tricks: { readonly clouds: readonly { at: Vector3; radius: number; long: number }[]; readonly swarms: readonly { car: Vehicle | null }[]; readonly pellets?: { readonly hoard: { readonly at: Vector3 } | null };
    readonly drags?: { readonly caught: readonly { car: Vehicle; item: { position: Vector3 } }[] } } = NOTHING;
  /** Something has been thrown or has crashed. Until then people drive well and nothing goes wrong. */
  unrest = false;
  /** Nobody in the driver's seat any more. */
  absent = false;
  /** Thrown out: no foot on the brake, no hand on the switch. */
  thrown = false;
  /** How much faster than the car a loose person would be going: what it has lost in the last tenth of a second. */
  readonly rush = new Vector3();
  /** Game time the airbag went off, or -1. */
  airbagAt = -1;
  private past: number[] = [];
  /** Where the car pointed a step ago, and how fast it turns left, radians a second. */
  private facing = new Vector3();
  private turning = 0;
  private fright: Fright | null = null;
  private lastHit = -9;
  /** Cries out. The person in the seat gives it a voice. */
  cry: ((kind: 'gasp' | 'scream' | 'groan' | 'panic', seconds: number) => void) | null = null;
  /** How much hold they believe the road has, against a dry one: right on an ordinary day, too much once things go wrong. */
  private trust = 1;
  /** Seconds of driving carefully left after something scary. */
  private wary = 0;
  private wobble: number;
  /** What they do with a damaged car that still runs. */
  private readonly after: 'pull over' | 'drive on' | 'stay';

  constructor(readonly car: Vehicle, ctx: GameContext) {
    const r = ctx.random;
    this.traits = {
      reaction: 0.45 + 1.1 * r() * r() + 0.15, headway: 0.35 + 1.0 * Math.pow(r(), 1.3), nerve: r(), attention: 0.3 + 0.7 * r(),
      impatience: r(), topSpeed: 33 - car.lane * 2.8 + (r() - 0.5) * 4,
    };
    // Those who drive something long and heavy for a living, or pull a trailer, leave more room and take their time.
    if (this.big) { const T = this.traits; T.headway = Math.max(T.headway, 1.05); T.topSpeed = Math.min(T.topSpeed, car.spec.cruise ?? 28); T.nerve *= 0.75; T.impatience *= 0.4; T.attention = Math.max(T.attention, 0.4); }
    const f = r();
    this.after = f < 0.62 ? 'pull over' : f < 0.82 ? 'drive on' : 'stay';
    this.line = car.lane;
    this.targetX = laneX(car.lane, car.dir);
    this.wobble = r() * 100;
    this.facing.copy(car.forward);
    this.nextLapse = ctx.time + 2 + r() * 25;
    this.nextLook = ctx.time + r() * 0.3;
  }

  /** The car was hit. `severity` is roughly the speed change, m/s. */
  onHit(ctx: GameContext, severity: number, at?: Vector3): void {
    if (ctx.time > this.lastHit + 0.8) {
      ctx.events.emit('driverReacted', { vehicle: this.car, kind: 'hit', source: at });
      this.cry?.(severity > 2.5 ? 'groan' : 'scream', 0.8);
    }
    this.lastHit = ctx.time;
    this.mood = 'brace'; this.fright = null;
    this.lapseUntil = 0;
    this.stunUntil = Math.max(this.stunUntil, ctx.time + Math.min(5, 0.35 + severity * 0.3));
    ctx.events.emit('driverReacted', { vehicle: this.car, kind: 'brace' });
  }

  private get big(): boolean { return !!this.car.spec.truck || !!this.car.tows; }
  /** How far it reaches back from its middle, with what it pulls. */
  private get tail(): number {
    if (this.towed !== this.car.tows) { this.towed = this.car.tows; this.reach = this.towed ? tailOf(wholeRig(this.car).map((v) => v.spec)) : this.car.spec.length / 2; }
    return this.reach;
  }
  private towed: Vehicle | null = null;
  private reach = 0;

  /** Seconds stopped in a jam. */
  get waiting(): number { return this.stuck; }
  get distracted(): boolean { return this.plan === 'none' && this.eyesOff && !this.car.crashed; }
  private eyesOff = false;
  get steering(): 'none' | 'brake' | 'swerve' { return this.plan; }
  dazed(ctx: GameContext): boolean { return ctx.time < this.stunUntil; }

  /** What the body goes through: speed lost in a tenth of a second is what hurts and fires airbags. */
  private feel(ctx: GameContext, dt: number): void {
    const v = this.car.velocity, h = this.past, n = Math.max(1, Math.round(0.1 / dt)), f = this.car.forward;
    this.turning = (this.facing.z * f.x - this.facing.x * f.z) / dt;
    this.facing.copy(f);
    h.push(v.x, v.y, v.z);
    while (h.length > (n + 1) * 3) h.splice(0, 3);
    this.rush.set(h[0] - v.x, h[1] - v.y, h[2] - v.z);
    if (!this.car.crashed) return;
    const x = v.x - h[0], y = v.y - h[1], z = v.z - h[2], dv = Math.hypot(x, y, z), F = this.car.forward;
    this.squeeze(ctx);
    if (dv < 3) return;
    // The sensor also knows a bad one early, from how steeply it starts: 10 g for a thirtieth of a second.
    const o = Math.max(0, h.length - 3 * (1 + Math.max(1, Math.round(0.033 / dt)))), steep = -((v.x - h[o]) * F.x + (v.y - h[o + 1]) * F.y + (v.z - h[o + 2]) * F.z);
    if (this.airbagAt < 0 && (this.car as { airbags?: boolean }).airbags !== false && (steep > 3.3 || -(x * F.x + y * F.y + z * F.z) > 4.6)) {
      this.airbagAt = ctx.time;
      ctx.events.emit('airbagFired', { vehicle: this.car, position: this.car.toWorld(this.car.spec.seat[0], 1, this.car.spec.seat[2] + 0.4) });
    }
    // The belt and bag take the edge off; past that, people get hurt.
    const hurt = Math.min(1, Math.max(0, dv - 3.5) / 16);
    if (hurt > this.injury) this.injury = hurt;
    this.stun(ctx, Math.min(5, dv * 0.22));
  }

  /** Whoever has the roof or the dashboard on top of them is out cold, however softly it came. */
  private squeeze(ctx: GameContext): void {
    const { body, spec } = this.car;
    if (this.bent === body.deformVersion) return;
    this.bent = body.deformVersion;
    const press = pressed(this.car, spec.seat);
    if (press <= this.injury) return;
    this.injury = press; this.stun(ctx, 4 * press);
  }
  private stun(ctx: GameContext, seconds: number): void {
    if (!this.dazed(ctx)) this.struckAt = ctx.time;
    this.stunUntil = Math.max(this.stunUntil, ctx.time + seconds);
  }
  /** When the blow came that they are still dazed from. */
  private struckAt = 0;
  private bent = 0;

  /** Something frightening at a point: a thing falling, a crash alongside. */
  startle(ctx: GameContext, at: Vector3, danger: boolean): void {
    if (this.mood === 'brace' || this.mood === 'stunned') return;
    if (!this.gaze) this.gaze = new Vector3();
    this.gaze.copy(at);
    // A bang makes people look up from their phone, after a moment.
    this.lapseUntil = Math.min(this.lapseUntil, ctx.time + 0.3);
    this.wary = Math.max(this.wary, 2 + 5 * (1 - this.traits.nerve));
    if (this.mood === 'calm') { this.mood = 'alert'; ctx.events.emit('driverReacted', { vehicle: this.car, kind: 'startle' }); }
    if (danger) this.notice(ctx);
  }

  private notice(ctx: GameContext): void {
    if (this.seenTrouble >= 0) return;
    this.seenTrouble = ctx.time;
    this.actAt = ctx.time + this.traits.reaction * (this.mood === 'alert' ? 0.7 : 1);
  }

  /** Fear of being hit right now. 0 calm, 1 when it is a few tenths of a second away. */
  dread(ctx: GameContext): number {
    const f = this.fright;
    return f?.acted && ctx.time < f.hit + 0.4 ? clamp(1.25 - (f.hit - ctx.time) * 1.6, 0, 1) : 0;
  }

  /**
   * Sees something in the air that will come down `off` metres to one side of them (car minus thing, world x),
   * `seconds` from now. What they do depends on how close they think it will land and what it is. A second look
   * at the same thing only matters if it has got worse. Returns what they take it for.
   */
  see(ctx: GameContext, thing: object, what: Pick<ItemDef, 'mass' | 'size' | 'petrol' | 'alarm'>, at: Vector3, off: number, seconds: number): Threat {
    if (this.fright || this.car.crashed || this.absent) return Threat.none;
    const T = this.traits, bad = heft(what);
    // Nobody can tell to the inch where it will land, least of all while it is still far away.
    if (this.eyed.thing !== thing) this.eyed = { thing, error: (ctx.random() - 0.5) * 0.9 * (1.4 - T.attention), as: Threat.none };
    const beside = Math.abs(off) - this.car.spec.width / 2 - what.size + this.eyed.error * Math.min(1.5, seconds), as = appraise(beside, bad);
    if (as <= this.eyed.as) return as;
    this.eyed.as = as;
    if (as === Threat.coming) this.dodge(ctx, at, this.car.position.x - off, what.size, seconds, bad);
    else if (as === Threat.close) this.flinch(ctx, at, Math.sign(off), bad);
    else if (bad > 0.3) this.startle(ctx, at, false);
    else (this.gaze ??= new Vector3()).copy(at);
    return as;
  }
  private eyed: { thing: object | null; error: number; as: Threat } = { thing: null, error: 0, as: Threat.none };

  /** That was close. `way` is the side with more room, in world x. */
  flinch(ctx: GameContext, at: Vector3, way: number, bad: number): void {
    if (this.fright || this.car.crashed || this.absent) return;
    const r = ctx.random, T = this.traits, from = ctx.time + 0.3 + 0.3 * T.reaction * r();
    this.startle(ctx, at, false);
    this.lapseUntil = 0;
    this.flinched = { from, until: from + 0.3 + 0.5 * r(), brake: (1.5 + 3.5 * bad) * (1.3 - 0.6 * T.nerve), shift: way * (0.15 + 0.4 * bad * r()) };
    if (r() < 0.6 * bad) this.cry?.('gasp', 0.4);
  }
  private flinched: Flinch | null = null;

  /** Something small rattles against the car: `loud` 0 to 1. The first makes them look up, a hail of it makes them brake. */
  pelted(ctx: GameContext, at: Vector3, loud: number): void {
    if (this.car.crashed || this.absent) return;
    const t = ctx.time, was = this.din.level * Math.exp((this.din.t - t) / 0.7);
    this.din.level = was + loud; this.din.t = t;
    if (this.din.level > 1.1 && this.traits.nerve < 0.85) this.dodge(ctx, at.clone(), this.car.position.x, 0.3, 0.25, 0.35 + 0.3 * loud);
    else if (this.din.level > 0.4 && was <= 0.4) this.flinch(ctx, at, Math.sign(this.car.position.x - at.x) || 1, 0.6);
    else this.startle(ctx, at, false);
  }
  private din = { level: 0, t: 0 };

  /**
   * Sees something that will hit the car, `seconds` from now, at `landX` across the road and `wide` metres to each
   * side of that. Eyes lock on it, then the foot goes, usually too late. Most people only brake. The bold also steer
   * around it, as far as it takes and no further, if there is room beside them; a few forget to look.
   */
  dodge(ctx: GameContext, at: Vector3, landX: number, wide: number, seconds: number, bad: number): void {
    if (this.fright || this.car.crashed || this.absent) return;
    const v = this.car, T = this.traits, r = ctx.random, t = ctx.time, x = v.position.x, off = x - landX;
    const act = t + 0.35 + 0.34 * T.reaction * r() + 0.12 * r();
    let aim: number | null = null;
    // Nobody leaves their lane for a bottle, or at the wheel of a truck.
    if (bad > 0.3 && T.nerve > 0.95 - 0.55 * bad && !this.big && seconds > 0.6) {
      const way = Math.abs(off) > 0.35 ? Math.sign(off) : r() < 0.5 ? 1 : -1, to = landX + way * (v.spec.width / 2 + wide + ROOM);
      const wall = Math.abs(to) + v.spec.width / 2 > RAIL_X - 0.3 || Math.abs(to) - v.spec.width / 2 < 0.6;
      if (!wall && (this.probe(ctx, to, there).clear || r() < 0.25 * (1.3 - T.attention))) aim = to;
    }
    this.fright = {
      at, hit: t + seconds, act, acted: false, aim, brake: aim === null ? clamp(4.5 + 5 * bad + (T.nerve < 0.35 ? 2 : 0), 5, 10) : 2.5 + 2.5 * T.attention,
      end: clamp(t + seconds + 0.2, act + 0.35, act + 1.5),
    };
    this.lapseUntil = 0; this.flinched = null;
    (this.gaze ??= new Vector3()).copy(at);
    if (this.mood === 'calm') this.mood = 'alert';
    ctx.events.emit('driverReacted', { vehicle: v, kind: 'notice', source: at });
    this.cry?.(bad > 0.3 ? 'panic' : 'gasp', Math.max(0.3, seconds));
  }

  private instinct(ctx: GameContext, f: Fright, dt: number): void {
    const v = this.car, c = v.controls, t = ctx.time;
    if (!f.acted) {
      f.acted = true; this.mood = 'panic'; this.plan = f.aim === null ? 'brake' : 'swerve';
      ctx.events.emit('driverReacted', { vehicle: v, kind: 'panic', source: f.at });
      ctx.events.emit('driverReacted', { vehicle: v, kind: this.plan });
      this.hornUntil = this.traits.impatience > 0.6 ? t + 1.2 : 0;
    }
    this.pedal = -f.brake;
    c.throttle = 0; c.brake = clamp(c.brake + 9 * dt, 0, f.brake / 10); c.horn = t < this.hornUntil; c.hazards = false;
    this.steerTo(f.aim ?? this.targetX, f.aim === null ? 1.1 : 0.7, dt);
    if (t > f.end) {
      this.fright = null; this.plan = 'none'; this.mood = 'alert'; this.wary = 4; this.seenTrouble = -1; this.actAt = Infinity;
      // Find a lane again from wherever this ended.
      if (f.aim !== null) {
        let best = 0;
        for (const l of [1, 2]) if (Math.abs(lineX(l, v.dir) - v.position.x) < Math.abs(lineX(best, v.dir) - v.position.x)) best = l;
        this.take(best);
      }
    }
  }

  think(ctx: GameContext, dt: number): void {
    const v = this.car, c = v.controls, t = ctx.time;
    this.feel(ctx, dt);
    if (v.pilot !== 'traffic') return;
    const slip = 1 - v.footing, g = (this.trust = 1 - slip * (this.unrest ? 0.5 * this.traits.attention : 1));
    if (this.thrown) { c.throttle = 0; c.brake = 0; c.horn = false; return; }
    if (this.absent) { c.throttle = 0; c.brake = 0.9; c.horn = false; c.hazards = true; return; }
    if (this.ablaze(ctx, dt)) return;
    if (!this.dazed(ctx) && this.stung(ctx, dt)) return;
    if (v.crashed) { this.afterCrash(ctx, dt); return; }
    if (this.groping(ctx, dt) || this.blownTyre(ctx, dt) || this.fogged(ctx, dt) || this.glued(ctx, dt) || this.lured(ctx, dt) || this.dragging(ctx, dt)) return;
    const f = this.fright;
    if (f) {
      if (t < f.hit + 0.15) (this.gaze ??= new Vector3()).copy(f.at);
      if (t >= f.act) { this.instinct(ctx, f, dt); return; }
    }
    // Nobody looks at their phone while right behind someone, or not for long.
    if (t > this.nextLapse && (this.unrest || (this.pedal > -0.5 && here.gap > v.speed * 1.2 && here.speed > v.speed - 2))) {
      this.lapseUntil = t + 0.7 + (this.unrest ? 2.8 : 0.9) * ctx.random() * (1.3 - this.traits.attention);
      this.nextLapse = this.lapseUntil + (4 + ctx.random() * 16) / g; // bad roads keep people's minds on them
    }
    // Eyes off the road: feet and hands keep doing what they were doing.
    this.eyesOff = t < this.lapseUntil;
    if (this.eyesOff && this.plan === 'none') { this.steerTo(this.targetX + this.drift(t) * 2, 1.1, dt); return; }

    const path = this.probe(ctx, this.targetX, here), gap = path.gap;
    // On an ordinary day traffic ahead is easy to read. A stopped car is not: it looks like any other
    // until it starts to grow, so far off people take it for moving traffic.
    const looms = (8 + 27 * this.traits.attention) * (this.wary > 0 ? 1.2 : 1) * (v.weather.night ? 0.75 : 1), far = this.unrest ? clamp((gap - looms) / 30, 0, 1) : 0;
    const leadSpeed = path.speed + Math.max(0, v.speed * 0.8 - path.speed) * far;
    const sight = 35 + 120 * this.traits.attention, seen = gap < sight;
    // People judge closing speed late and smoothly, which is what makes pile-ups.
    this.perceivedClosing += ((seen ? v.speed - leadSpeed : 0) - this.perceivedClosing) * Math.min(1, dt / (this.traits.reaction * 0.75));
    const closing = this.perceivedClosing;
    this.wary = Math.max(0, this.wary - dt);
    const top = Math.min(this.traits.topSpeed * this.haste, this.cautiousSpeed(ctx), this.heed(ctx));
    const wanted = (this.stuck > 3 ? 1.1 : 2.5) + Math.max(0, v.speed * (this.traits.headway + (this.unrest ? 0 : 0.25 + slip)) + (v.speed * closing) / (2 * Math.sqrt(2.2 * 3 * g)));
    let a = 2 * (1 - Math.pow(v.speed / top, 4) - (seen ? Math.pow(wanted / Math.max(0.5, gap), 2) : 0));
    if (v.speed > top) a = Math.max(a, -2.6 * g);
    const needed = seen && closing > 0.5 ? (closing * closing) / (2 * Math.max(0.5, gap - 1.5)) : 0;
    if (seen && needed > 2.6 * g) a = Math.min(a, -needed * 1.1);

    if (needed > 4.5 * g) this.notice(ctx);
    if (this.seenTrouble >= 0 && t >= this.actAt) {
      if (this.plan === 'none') this.react(ctx, needed);
      if (this.plan === 'brake') {
        // The timid lock the wheels. Most people brake hard but well short of what the car can do.
        a = Math.min(a, this.traits.nerve < 0.35 ? -10 : -clamp(needed * 1.15, 4.5, 6 + 2.4 * this.traits.attention));
      } else a = Math.min(a, needed > 1.5 ? -4.5 : 0);
      if (((needed < 1.5 && (gap > 14 || v.speed < 1)) || (!this.unrest && closing < 0)) && t - this.actAt > 0.7) {
        this.seenTrouble = -1; this.actAt = Infinity; this.plan = 'none'; this.mood = 'alert'; this.wary = Math.max(this.wary, 3);
      }
    } else {
      if (this.mood === 'alert' && this.wary <= 0 && ctx.random() < dt * 0.4) { this.mood = 'calm'; this.gaze = null; }
      if (t > this.nextLook) { this.nextLook = t + 0.25 + ctx.random() * 0.2; if (this.chooseLine(ctx, gap, leadSpeed) && v.speed > 12) this.nextLook = t + SETTLE; }
    }

    this.stuck = v.speed < 2.5 ? this.stuck + dt : Math.max(0, this.stuck - dt * 2);
    if (this.stuck > 4 && gap < 15 && t > this.hornUntil + 3 && ctx.random() < dt * 0.12 * this.traits.impatience) {
      this.hornUntil = t + 0.4 + ctx.random() * 1.5; ctx.events.emit('driverReacted', { vehicle: v, kind: 'horn' });
    }
    const n = this.flinched, dab = n && t > n.from ? n : null;
    if (dab) { a = Math.min(a, -dab.brake); if (t > dab.until) this.flinched = null; }
    this.drive(a, dt);
    if (v.speed < 0.6 && gap < 1.2) { c.throttle = 0; c.brake = 0.4; }
    c.horn = t < this.hornUntil;
    c.hazards = v.speed < 5 && this.mood !== 'calm';
    this.steerTo(this.targetX + this.drift(t) + (dab?.shift ?? 0), this.plan === 'swerve' ? 0.55 : 1.1, dt);
  }

  /** Their own car is burning: a moment of disbelief, then hard on the brakes, seeing little. They get out once it stands. */
  private ablaze(ctx: GameContext, dt: number): boolean {
    const v = this.car, c = v.controls, t = ctx.time;
    if (v.alight < 0.05) { this.fireAt = -1; return false; }
    if (this.fireAt < 0) {
      this.fireAt = t + 0.25 + 0.45 * this.traits.reaction; this.fright = null; this.lapseUntil = 0;
      (this.gaze ??= new Vector3()).copy(v.toWorld(0, v.spec.cowlY, v.spec.cowl + 0.5));
      this.cry?.('scream', 1.4); this.screamAt = t + 1.8;
      ctx.events.emit('driverReacted', { vehicle: v, kind: 'panic', source: this.gaze });
    }
    if (t < this.stunUntil || this.injury >= OUT || t < this.fireAt) return false;
    if (t > this.screamAt) { this.screamAt = t + 1.4 + ctx.random(); this.cry?.('scream', 0.9); }
    this.mood = 'panic'; this.plan = 'brake';
    this.drive(v.speed > 0.4 ? -6.5 - 2.5 * this.traits.attention : -4, dt);
    c.throttle = 0; c.horn = false; c.hazards = true;
    if (v.speed > 3) this.steerTo(this.targetX + this.drift(t) * 5, 0.9, dt);
    return true;
  }
  private fireAt = -1; private screamAt = 0;

  /**
   * Something covers the windscreen. A moment of not believing it, then most stand on the brakes and some creep on,
   * all of them steering from memory, which goes wrong a little more every second. The wipers clear it in the end.
   */
  private groping(ctx: GameContext, dt: number): boolean {
    const v = this.car, t = ctx.time, cover = v.splats.length || v.veil ? covered(v) : 0, T = this.traits;
    if (cover < 0.02) { this.blindAt = -1; return false; }
    if (this.blindAt < 0) { if (cover < BLIND) { wipe(v, dt); return false; } this.blindAt = t; this.astray = (ctx.random() - 0.5) * 2; }
    const since = t - this.blindAt;
    if (since > 0.7 + 0.5 * T.reaction) wipe(v, dt);
    if (cover < BLIND) {
      if (this.blinded) { this.blinded = false; this.fright = null; this.plan = 'none'; this.mood = 'alert'; this.wary = 4; this.seenTrouble = -1; this.actAt = Infinity; }
      return false;
    }
    if (since < 0.25 + 0.3 * T.reaction) return true;
    if (!this.blinded) {
      this.blinded = true; this.fright = null; this.lapseUntil = 0; this.mood = 'panic'; this.plan = 'brake'; this.gaze = null;
      this.hornUntil = T.impatience > 0.5 ? t + 1.5 : 0;
      this.cry?.('panic', 1); ctx.events.emit('driverReacted', { vehicle: v, kind: 'brake' });
    }
    this.drive(v.speed < 0.4 ? -4 : T.nerve > 0.72 ? (v.speed > 14 ? -2 : -0.4) : -3.5 - 5.5 * T.attention, dt);
    v.controls.horn = t < this.hornUntil; v.controls.hazards = true;
    if (v.speed > 2) this.steerTo(this.targetX + this.astray * Math.min(4.5, 1.1 * since * since), 0.9, dt);
    return true;
  }
  private blindAt = -1; private blinded = false;
  /** Which way they go wrong when they cannot see, -1..1. */
  private astray = 0;

  /**
   * In thick smoke. The bold trust that the road goes on and keep their foot down. The others stamp on the brake once
   * it is all round them, where those behind cannot see it, and then feel their way out.
   */
  private fogged(ctx: GameContext, dt: number): boolean {
    const v = this.car, p = v.position, T = this.traits;
    if (T.nerve > 0.5 || (this.fogAt < 0 && !this.tricks.clouds.length)) return false;
    const within = this.tricks.clouds.some((c) => c.radius > 2 && Math.abs(c.at.x - p.x) < c.radius && Math.abs(c.at.z - p.z) < c.long * 0.9), crawl = 1.5 + 3 * T.nerve;
    // A foot that has gone down stays down for a while, whatever comes into view.
    if (!within && !(this.fogAt > 0 && ctx.time > this.fogAt && ctx.time < this.fogAt + 3.5 && v.speed > crawl + 1)) { this.fogAt = -1; return false; }
    if (this.fogAt < 0) { this.fogAt = ctx.time + 0.15 + 0.3 * T.reaction; this.lapseUntil = 0; this.wary = 4; }
    if (ctx.time < this.fogAt) return false;
    if (this.mood !== 'panic') { this.mood = 'panic'; this.cry?.('gasp', 0.5); ctx.events.emit('driverReacted', { vehicle: v, kind: 'brake' }); }
    this.gaze = null; this.plan = 'brake';
    const { gap } = this.probe(ctx, this.targetX, here);
    this.drive(gap < 2.5 ? -6 : v.speed > crawl + 1 ? -4.5 - 4.5 * T.attention : crawl - v.speed, dt);
    v.controls.hazards = v.speed < 6; v.controls.horn = false;
    this.steerTo(this.targetX + this.drift(ctx.time) * 3, 1, dt);
    if (v.speed < crawl + 1) this.plan = 'none';
    return true;
  }
  private fogAt = -1;

  /** It is raining money. Half of them pull up beside it, wherever that is, and get out. The others only stare, which is not much safer. */
  private lured(ctx: GameContext, dt: number): boolean {
    const v = this.car, t = ctx.time, M = this.tricks.pellets?.hoard;
    if (this.greed === 'none' || (!M && this.greed !== 'stop') || v.police || this.big) return false;
    if (this.greed === null) {
      const ahead = (M!.at.z - v.position.z) * v.dir, aside = Math.abs(M!.at.x - v.position.x);
      if (M!.at.x * v.position.x < 0 || ahead < 3 || ahead > 85 * (0.6 + 0.4 * this.traits.attention) || aside > 11) return false;
      this.greed = (this.wobble * 5.31) % 1 < GREEDY ? 'stop' : 'none'; this.greedAt = t + 0.3 + 0.7 * this.traits.reaction;
      (this.gaze ??= new Vector3()).copy(M!.at);
      ctx.events.emit('driverReacted', { vehicle: v, kind: 'notice', source: M!.at });
      if (this.greed === 'none') { this.lapseUntil = t + 0.9 + 1.7 * ctx.random(); return false; }
      this.pullUp = M!.at.z + v.dir * (4 - 11 * ctx.random());
    }
    if (t < this.greedAt) return false;
    if (!M) { this.greed = 'none'; this.mood = 'alert'; this.plan = 'none'; return false; }
    // By the time they stand, they are close enough. Whoever stands in their way is as good a reason to stop.
    const left = (this.pullUp - v.position.z) * v.dir, { gap, speed } = this.probe(ctx, this.targetX, here), closing = Math.max(0, v.speed - speed);
    const need = (v.speed * v.speed) / (2 * Math.max(1.5, left)), close = (closing * closing) / (2 * Math.max(0.5, gap - 2));
    this.mood = 'alert'; this.plan = 'brake'; this.gaze ??= new Vector3(); this.gaze.copy(M.at);
    this.drive(v.speed < 0.5 ? -5 : -Math.max(need < 2.4 && v.speed > 9 ? 0.8 : clamp(need * 1.1, 2.2, 8.5), close * 1.15, gap < 2.5 ? 6 : 0), dt);
    v.controls.horn = false; v.controls.hazards = v.speed < 7;
    if (v.speed > 2) this.steerTo(this.targetX + this.drift(t) * 3, 1, dt);
    if (left < -45 && v.speed > 8) this.greed = 'none';
    return true;
  }
  /** Glue on the tyres: the car is held back as if by a hand. Some step on the gas and some on the brake. Once it stands they try to rock it free, and give up. */
  private glued(ctx: GameContext, dt: number): boolean {
    const v = this.car, c = v.controls, t = ctx.time, T = this.traits;
    let tack = 0; for (const w of v.wheels) tack = Math.max(tack, w.tack);
    if (tack < (this.gluedAt < 0 ? 0.3 : 0.12)) { this.gluedAt = -1; this.mired = false; return false; }
    if (this.gluedAt < 0) {
      this.gluedAt = t; this.fright = null; this.lapseUntil = 0; this.gaze = null; this.mood = 'panic'; this.cry?.('gasp', 0.6);
      ctx.events.emit('driverReacted', { vehicle: v, kind: 'panic' });
    }
    if (t < this.gluedAt + 0.2 + 0.3 * T.reaction) return true;
    this.plan = 'none'; c.hazards = v.speed < 3; c.horn = v.speed < 1 && T.impatience > 0.45 && Math.sin(t * 2.3 + this.wobble) > 0.6;
    if (v.speed > 1.2) { this.standsAt = t; this.drive(T.nerve > 0.45 ? 2.5 : -5, dt); this.steerTo(this.targetX, 1, dt); return true; }
    this.mood = 'alert';
    this.mired = t > this.standsAt + 2.2;
    // Full throttle, nothing, full throttle.
    const on = Math.sin((t - this.standsAt) * 3.1 + this.wobble) > -0.2 && t < this.standsAt + 3 + 3 * T.nerve;
    c.throttle += ((on ? 1 : 0) - c.throttle) * Math.min(1, dt * 7); c.brake = 0; this.pedal = 0;
    return true;
  }
  private gluedAt = -1; private standsAt = 0;
  /** Has understood that this car stays where it is. */
  mired = false;

  /** Something is stuck under the nose and roars over the road. The bold try to shake it off by swerving, the others brake, and in the end everybody does. */
  private dragging(ctx: GameContext, dt: number): boolean {
    const v = this.car, t = ctx.time, T = this.traits, d = this.tricks.drags?.caught.find((q) => q.car === v);
    if (!d) { if (this.dragAt >= 0) { this.dragAt = -1; this.mood = 'alert'; this.plan = 'none'; this.gaze = null; } return false; }
    if (this.dragAt < 0) { this.dragAt = t; this.dragged = false; }
    const since = t - this.dragAt - 0.25 - 0.4 * T.reaction;
    if (since < 0) return false;
    if (!this.dragged) { this.dragged = true; this.fright = null; this.lapseUntil = 0; this.mood = 'panic'; this.cry?.('gasp', 0.6); ctx.events.emit('driverReacted', { vehicle: v, kind: 'notice', source: d.item.position }); }
    (this.gaze ??= new Vector3()).copy(d.item.position);
    const { gap, speed } = this.probe(ctx, this.targetX, here), closing = Math.max(0, v.speed - speed), close = (closing * closing) / (2 * Math.max(0.5, gap - 3)), shakes = T.nerve > 0.45 && since < 3.5 && close < 3;
    this.plan = shakes ? 'none' : 'brake';
    this.drive(shakes ? 0.4 : -Math.max(v.speed > 6 ? 2.6 + 2.6 * T.attention : 1.6, close * 1.1, gap < 2.5 ? 6 : 0), dt);
    v.controls.hazards = !shakes; v.controls.horn = false;
    if (v.speed > 2) this.steerTo(this.targetX + (shakes ? Math.sin(since * 4.4) * (0.5 + 0.6 * T.nerve) * Math.min(1, since * 1.5) : this.drift(t) * 2), shakes ? 0.75 : 1, dt);
    return true;
  }
  private dragAt = -1; private dragged = false;

  private greed: null | 'stop' | 'none' = null; private greedAt = 0; private pullUp = 0;
  /** Has stopped for the money and wants out. */
  get tempted(): boolean { return this.greed === 'stop' && this.car.speed < 0.5 && !!this.tricks.pellets?.hoard; }

  /** Bees in the car: nobody drives with both hands on the wheel then. They stop as soon as they can, wherever that is, and get out. */
  private stung(ctx: GameContext, dt: number): boolean {
    const v = this.car, t = ctx.time;
    if (this.injury >= OUT || !this.tricks.swarms.some((s) => s.car === v)) { this.beesAt = -1; return false; }
    if (this.beesAt < 0) { this.beesAt = t; this.screamAt = t + 0.5; this.fright = null; this.lapseUntil = 0; ctx.events.emit('driverReacted', { vehicle: v, kind: 'panic' }); }
    const since = t - this.beesAt;
    if (since < 0.4) return false;
    if (t > this.screamAt) { this.screamAt = t + 1.5 + ctx.random(); this.cry?.('scream', 1); }
    this.mood = 'panic'; this.plan = 'brake';
    // Looking for them everywhere but on the road.
    (this.gaze ??= new Vector3()).copy(v.toWorld(1.2 * Math.sin(t * 5.3), 1.1 + 0.3 * Math.sin(t * 7.7), v.spec.seat[2] + 0.9));
    this.drive(v.speed < 0.5 ? -4 : since < 1.2 ? -1.5 : -3 - 4 * this.traits.attention, dt);
    v.controls.horn = Math.sin(t * 9 + this.wobble) > 0.93; v.controls.hazards = true;
    if (v.speed > 2) this.steerTo(this.targetX + Math.sin(since * 2.6 + this.wobble) * (2.6 - 1.4 * this.traits.attention), 0.7, dt);
    return true;
  }
  private beesAt = -1;

  /** A tyre has gone, and it still is a moment ago that they were driving happily: the car pulls, they fight it. Then they limp to the side. */
  private blownTyre(ctx: GameContext, dt: number): boolean {
    if (!this.lame) return false;
    const v = this.car, c = v.controls, t = ctx.time, T = this.traits;
    if (this.burstAt < 0) {
      this.burstAt = t; this.fright = null; this.lapseUntil = 0; this.wary = 5;
      this.mood = 'panic'; this.gaze = null;
      this.cry?.(T.nerve < 0.5 ? 'scream' : 'gasp', 0.8); ctx.events.emit('driverReacted', { vehicle: v, kind: 'panic' });
    }
    const since = t - this.burstAt, act = 0.2 + 0.25 * T.reaction;
    if (since < act) return true;
    if (since < act + 1.1 + 0.8 * (1 - T.nerve)) {
      // Braking hard is the wrong thing to do on a flat tyre, and the first thing most people do.
      this.plan = 'brake'; this.drive(-9 * (1 - 0.75 * T.nerve), dt); c.hazards = false; c.horn = false;
      this.steerTo(this.targetX + Math.sin((since - act) * 4.5 + this.wobble) * (2.2 - 1.6 * T.attention), 0.6, dt);
      return true;
    }
    this.plan = 'none';
    this.afterCrash(ctx, dt);
    return true;
  }
  private burstAt = -1;
  /** On a flat tyre: no car to drive on with. */
  get lame(): boolean { return this.car.wheels.some((w) => w.flat > 0); }

  /** How fast they are willing to cross the road, m/s. */
  private get sideways(): number { return (this.big ? 0.7 : 1) * this.pace * this.trust; }
  private get pace(): number { return this.mood === 'calm' ? UNHURRIED : this.plan === 'none' ? HURRIED : 9; }

  /** How much of their usual speed they keep in this weather. The bold think that slowing down is for others. */
  private get haste(): number { const p = pace(this.car.weather); return p + 0.35 * (1 - p) * this.traits.nerve; }

  private drift(t: number): number { return Math.sin(t * 0.5 + this.wobble) * 0.14; }

  /** Turns a wanted acceleration into feet. A foot takes a moment to travel. */
  private drive(a: number, dt: number): void {
    const v = this.car, c = v.controls;
    this.pedal += clamp(a - this.pedal, -45 * dt, 25 * dt);
    a = this.pedal;
    // With a cool head nobody brakes harder than the road allows, or spins the wheels.
    if (v.slick) { if (this.mood !== 'panic') a = Math.max(a, -0.85 * v.holds); a = Math.min(a, 0.7 * v.holds); }
    c.throttle = a > 0 ? Math.min(1, a / v.spec.power) : 0;
    c.brake = a < -0.25 ? Math.min(1, -a / 10) : 0;
  }

  /** The moment of decision: stamp on the brake, or go around. */
  private react(ctx: GameContext, needed: number): void {
    const v = this.car, t = ctx.time;
    let best = -1;
    if (needed > 2 && (this.traits.nerve > 0.5 || needed > 8)) {
      let room = here.gap + 12;
      for (const l of LINES) {
        const x = lineX(l, v.dir);
        if (l === this.line || Math.abs(x - v.position.x) > LANE_WIDTH * 1.3) continue;
        this.probe(ctx, x, there);
        // In a fright, some people do not look over their shoulder first. For a bit of junk nobody takes the risk.
        if (!there.clear && (here.heft < 0.8 || ctx.random() > 0.3)) continue;
        if (there.gap + there.speed > room) { room = there.gap + there.speed; best = l; }
      }
    }
    this.plan = best >= 0 ? 'swerve' : 'brake';
    if (best >= 0) this.take(best);
    this.mood = 'panic';
    if (this.traits.nerve > 0.35 && needed > 2) { this.hornUntil = t + 0.5 + ctx.random() * 1.4; ctx.events.emit('driverReacted', { vehicle: this.car, kind: 'horn' }); }
    ctx.events.emit('driverReacted', { vehicle: v, kind: this.plan });
    // They can see they will not stop in time.
    if (needed > 7) this.cry?.('panic', clamp((2 * here.gap) / Math.max(4, v.speed - here.speed), 0.3, 2));
  }

  private take(line: number): void {
    this.line = line;
    this.targetX = lineX(line, this.car.dir);
    this.car.lane = clamp(Math.round(line), 0, LANES - 1);
  }

  /** Unhurried choice: change lane around trouble, squeeze between wrecks, or use the shoulder. */
  private chooseLine(ctx: GameContext, gap: number, leadSpeed: number): boolean {
    const v = this.car, T = this.traits;
    const worth = (p: Path) => Math.min(110, p.gap + p.speed * 3.5);
    const now = worth({ gap, speed: leadSpeed, clear: true, heft: 1 });
    const held = now < 30 + v.speed * 1.6;
    const odd = this.line % 1 !== 0 || this.line === 3;
    if (!held && !odd) return false;
    let best = this.line, score = now - (this.line === 3 ? 25 : odd ? 12 : 0) + 14;
    for (const l of this.stuck > 1.5 ? THREAD : LINES) {
      const x = lineX(l, v.dir), move = Math.abs(x - v.position.x);
      if (l === this.line || move > LANE_WIDTH * (v.speed > 12 ? 1.3 : 2.1)) continue;
      // The fast lane is not for them.
      if (l < 1 && v.spec.truck && v.speed > 12) continue;
      let cost = move * 1.5;
      // Lines and shoulder are for getting past a blockage, once patience runs out.
      if (l === 3) { if (this.stuck < 1 + 9 * (1 - T.impatience) && !(leadSpeed < 3 && T.impatience > 0.6)) continue; cost += 25; }
      else if (l % 1) { if (leadSpeed > 4 || v.speed > 16) continue; cost += 12; }
      this.probe(ctx, x, there);
      if (!there.clear) continue;
      const s = worth(there) - cost;
      if (s > score) { score = s; best = l; }
    }
    if (best === this.line) return false;
    this.take(best);
    return true;
  }

  /** A siren coming up from behind: most people slow down and move to the right, one lane at a time, if they noticed. */
  private heed(ctx: GameContext): number {
    const v = this.car;
    let near = Infinity;
    for (const o of ctx.vehicles) {
      const behind = (v.position.z - o.position.z) * v.dir;
      if (o.police?.siren && o.position.x * v.position.x > 0 && behind > -12 && behind < 30 + 70 * this.traits.attention) near = Math.min(near, behind);
    }
    if (near === Infinity) return 99;
    if (this.mood === 'calm') this.mood = 'alert';
    this.wary = Math.max(this.wary, 1);
    if (this.plan === 'none' && ctx.time > this.nextHeed) {
      this.nextHeed = ctx.time + 0.8 + 1.4 * this.traits.reaction;
      const right = Math.floor(this.line) + 1;
      if (right < LANES) { this.probe(ctx, lineX(right, v.dir), there); if (there.clear && there.gap > 9) this.take(right); }
    }
    // Only at the edge of the road does slowing down help anyone.
    return (this.line >= LANES - 1 ? 21 : 27) + 6 * this.traits.nerve;
  }
  private nextHeed = 0;

  /** Slower past wrecks and debris, and slower still while staring at them from the other side. */
  private cautiousSpeed(ctx: GameContext): number {
    const v = this.car, px = v.position.x, pz = v.position.z;
    let top = this.wary > 0 && this.mood !== 'calm' ? 26 : 99;
    if (this.line === 3) top = 15; else if (this.line % 1) top = 11;
    for (const o of ctx.vehicles) {
      if (!o.crashed) continue;
      const d = (o.position.z - pz) * v.dir, side = Math.abs(o.position.x - px);
      if (d < -4 || d > 55) continue;
      if (o.position.x * px > 0) { if (side < 7) top = Math.min(top, 11 + 15 * this.traits.nerve + Math.max(0, d - 8) * 0.5); }
      else if (this.traits.attention < 0.75) {
        top = Math.min(top, this.traits.topSpeed * 0.72);
        if (this.plan === 'none' && d < 45) { if (!this.gaze) this.gaze = new Vector3(); this.gaze.copy(o.position); if (this.mood === 'calm') this.mood = 'alert'; }
      }
    }
    return Math.max(4, top);
  }

  /** Free distance ahead if the car moves over to `x`, and whether anyone is alongside there. */
  private probe(ctx: GameContext, x: number, out: Path): Path {
    const v = this.car, px = v.position.x, pz = v.position.z, dir = v.dir, half = v.spec.length / 2, hw = v.spec.width / 2, tail = this.tail;
    const reach = Math.max(7, v.speed * Math.max(1.5, Math.abs(x - px) / this.sideways)), margin = v.speed < 12 ? 0.12 : 0.22;
    // What has lamps is seen from further off, at night and in snow. A wreck with its lights smashed is just a dark thing.
    const lit = visible(v.weather, true), dark = visible(v.weather, false);
    let eyes = dark;
    out.gap = 160; out.speed = v.speed; out.clear = true; out.heft = 1;
    // Into thick smoke nobody sees further than a few metres.
    let sight = Infinity;
    for (const c of this.tricks.clouds) {
      const mid = (c.at.z - pz) * dir, r = c.long * 0.8;
      if (Math.abs(c.at.x - px) < c.radius * 0.8 + 0.5 && mid > -r) sight = Math.min(sight, Math.max(0, mid - r - half) + MURKY);
    }
    const see = (ox: number, oz: number, vx: number, vz: number, along: number, across: number, bad = 1) => {
      const ahead = (oz - pz) * dir, near = ahead - along - half, far = ahead + along + tail;
      if (near > out.gap || near > Math.min(eyes, sight) || ahead < -45 - tail) return;
      const other = vz * dir, wide = hw + across + margin;
      const eta = Math.min(2, Math.max(0, near) / Math.max(4, v.speed));
      const at = ox + vx * eta * 0.5;
      if (near <= 0) {
        // Alongside or behind: only matters for moving over.
        if (Math.abs(ox - px) < wide && ahead > 0) { out.gap = 0; out.speed = other; return; }
        if (Math.abs(x - px) < 0.8 || Math.abs(at - x) > wide || (ox - px) * (x - px) < 0) return;
        if (far > -1.5 - (Math.max(0, other - v.speed) * 2.2) / this.trust) out.clear = false;
        return;
      }
      const x0 = px + (x - px) * Math.min(1, near / reach), x1 = px + (x - px) * Math.min(1, (near + along * 2) / reach);
      if (at > Math.max(x0, x1) + wide || at < Math.min(x0, x1) - wide) return;
      out.gap = near; out.speed = other; out.heft = bad;
    };
    for (const o of ctx.vehicles) {
      if (o === v) continue;
      // Most are too far off, ahead or behind, whichever way they are turned.
      const off = (o.position.z - pz) * dir;
      if (off < -45 - tail || off - (o.spec.length + o.spec.width) / 2 - half > out.gap || (o.tug && pulledBy(o, v))) continue;
      const fx = Math.abs(o.forward.x), fz = Math.abs(o.forward.z), L = o.spec.length / 2, W = o.spec.width / 2;
      eyes = (o.brokenLamps & 12) === 12 || o.up.y < 0.4 || (o.crashed && !o.engineAlive) ? dark : lit;
      see(o.position.x, o.position.z, o.velocity.x, o.velocity.z, fz * L + fx * W, fx * L + fz * W);
    }
    eyes = dark;
    for (const p of this.onFoot) see(p.position.x, p.position.z, p.velocity.x, p.velocity.z, 0.35, 0.45);
    for (const f of this.fires) if (!f.car && f.heat > 0.3 && f.radius > 0.7) { eyes = lit; see(f.at.x, f.at.z, 0, 0, f.radius * 0.85, f.radius * 0.8); }
    eyes = dark;
    // Junk on the road is worth steering around if it is big enough to see.
    for (const i of ctx.items) if ((i.def.tether?.kind === 'chain' ? i.position.y < 2.2 : !i.airborne && !i.aboard && i.def.size > 0.16 && i.position.y < 1.2) && !(Math.abs(i.position.z - pz) > (i.def.seenFrom ?? Infinity)))
      see(i.position.x, i.position.z, i.velocity.x, i.velocity.z, i.def.size, i.def.size, heft(i.def));
    return out;
  }

  /**
   * Aims the car at a line `lookSeconds` further on. A car answers the wheel with a delay that grows with
   * speed, so a driver steers by where it is about to be. Without that, fast cars weave more and more until
   * they hit the side.
   */
  private steerTo(x: number, lookSeconds: number, dt: number): void {
    const v = this.car, look = Math.max(6, v.speed * lookSeconds), lag = (v.speed * LAG) / Math.sqrt(v.footing);
    const turn = this.turning * lag, fx = v.forward.x + v.forward.z * turn, fz = v.forward.z - v.forward.x * turn;
    const most = this.sideways * lookSeconds, across = clamp(x - v.position.x - v.velocity.x * lag, -most, most), dz = look * v.dir;
    const l = Math.hypot(across, dz), base = v.spec.frontAxle - v.spec.rearAxle;
    // Component of the aim point to the car's left.
    const left = (across * fz - dz * fx) / l;
    const want = clamp(Math.atan((2 * base * left) / look), -0.55, 0.55);
    const rate = (this.mood === 'panic' ? 1.6 : 0.6) * dt; // how fast hands can turn the wheel
    v.controls.steer += clamp(want - v.controls.steer, -rate, rate);
  }

  private afterCrash(ctx: GameContext, dt: number): void {
    const v = this.car, c = v.controls;
    // Now and then the horn sticks, and nothing will stop it.
    c.throttle = 0; c.horn = this.airbagAt >= 0 && (this.wobble * 7.13) % 1 < STICKS && ctx.time < this.airbagAt + 4 + (this.wobble % 9); c.hazards = true;
    if (this.injury >= OUT) {
      // Out cold. A newer car brakes by itself once the airbags have fired. In others a leg lies on the brake or it does not.
      // The weight on the wheel pulls them to one side.
      const { nerve, impatience } = this.traits;
      this.mood = 'stunned'; c.brake = this.airbagAt >= 0 ? 0.6 : nerve < 0.55 ? 0.45 : 0.25;
      c.steer += ((impatience < 0.5 ? -1 : 1) * (0.006 + 0.03 * Math.abs(impatience - 0.5)) - c.steer) * Math.min(1, dt * 0.8);
      return;
    }
    if (ctx.time < this.stunUntil) {
      // Shaken, not gone: some have the foot down already, most find the brake while their head still rings.
      const { nerve } = this.traits, since = ctx.time - this.struckAt;
      c.brake = nerve < 0.4 ? 0.9 : since > 0.3 + 0.7 * nerve ? 0.7 : 0;
      this.pedal = 0;
      return;
    }
    this.mood = v.speed > 14 ? 'panic' : this.injury > 0.45 ? 'stunned' : 'alert';
    if (!this.drivable() || this.after === 'stay' || this.injury > 0.6) {
      c.brake = 0.85;
      if (v.speed > 4) this.steerTo(this.targetX, 0.8, dt); else c.steer *= 1 - Math.min(1, dt * 2);
      return;
    }
    // The car still runs: limp out of the way, or just keep going.
    const { gap, speed } = this.probe(ctx, this.targetX, here);
    if (ctx.time > this.nextLook) {
      this.nextLook = ctx.time + 0.4;
      if (this.after === 'pull over') {
        if (this.line !== 3) { this.probe(ctx, lineX(3, v.dir), there); if (there.clear && there.gap > 9) this.take(3); }
      } else this.chooseLine(ctx, gap, speed);
    }
    // Something sits where they should be looking out: they carry on by guesswork.
    const blind = covered(v) > BLIND, stray = blind ? 1.5 * Math.sin(ctx.time * 0.8 + this.wobble) : 0;
    const parked = this.line === 3 && Math.abs(v.position.x) > RAIL_X - SHOULDER + 0.35 && Math.abs(v.forward.z) > 0.96;
    const top = (this.after === 'drive on' ? 19 * this.haste : parked ? 0 : 8) * (blind ? 0.6 : 1);
    const closing = Math.max(0, v.speed - speed), needed = (closing * closing) / (2 * Math.max(0.5, gap - 2));
    this.drive(gap < 2.5 || parked ? -5 : needed > 2 * v.footing ? -needed * 1.2 : clamp((top - v.speed) * 0.7, -5, 1.6), dt);
    c.hazards = this.after !== 'drive on';
    this.steerTo(this.targetX + stray, 1, dt);
  }

  /** Upright, running, on its wheels, pointing roughly the right way, with no airbag hanging out, and not so crushed that nobody would think of driving on. */
  private drivable(): boolean {
    const v = this.car;
    return this.airbagAt < 0 && v.engineAlive && v.up.y > 0.85 && v.forward.z * v.dir > 0.3 && v.damage < BEATEN && v.wheels.every((w) => w.attached && w.jam < 0.4);
  }
}
