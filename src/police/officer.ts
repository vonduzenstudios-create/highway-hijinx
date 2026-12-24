import { Vector3 } from 'three';
import type { GameContext } from '../core/context';
import type { Vehicle } from '../vehicles/vehicle';
import { INNER_EDGE, RAIL_X } from '../world/road';

/** What an officer is trying to do to the car they are after. */
export type Move =
  | 'close' // catch up and sit behind it
  | 'ram' // shove it from behind
  | 'pit' // come up beside its tail and turn in, to spin it round
  | 'block' // get past, then slow down in front of it
  | 'stop'; // it has stopped: park round it

/** What the officer knows about the other car, a fraction of a second late, or longer with no view. */
interface Sight { x: number; along: number; speed: number; sideways: number; age: number }
/** Hands and feet out of control for a moment. */
interface Shock { until: number; steer: number; brake: number }

const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
/** The person drawn at the wheel, as far as an officer decides what they show. */
export interface Face { mood: 'calm' | 'alert' | 'panic' | 'brace' | 'stunned'; gaze: Vector3 | null; cry: ((kind: 'gasp' | 'scream' | 'groan', seconds: number) => void) | null }

/** Seconds between two decisions about where to drive, and how late the eyes are. */
const THINK = 0.1, LATE = 0.22;
/** Fright after which an officer has had it, about three good hits. */
const ENOUGH = 2.6;
/** Metres from the middle of the road to the innermost and outermost place a car fits. */
const IN = INNER_EDGE + 0.2, OUT = RAIL_X - 1.5;
/** Where cars stop round one that has given up: metres to its right and ahead. The driver's side stays free for what follows. */
const PLACES = [[0.4, -7.4], [3.4, 3.6], [3.8, -4.2]] as const;

/** A trained driver, but a human one: sees late, misjudges, flinches, and needs a clean windscreen. */
export class Officer {
  move: Move = 'close';
  /** Cannot go on: wrecked, on its roof, or knocked out. */
  out = false;
  /** 0 clear view .. 1 nothing but milkshake. */
  blind = 0;
  /** 0 calm .. 1 shaken. Braver again after a few seconds. */
  nerves = 0;
  /** Everything thrown at them so far. It never quite wears off: they drive slower, and past `ENOUGH` they pull over. */
  fed = 0;
  /** Metres behind the other car, nose to tail. Below zero in front of it. */
  gap = Infinity;
  /** Place among those chasing, nearest first. */
  rank = 0;
  private sight: Sight;
  private aim: number;
  private limit = Infinity;
  private nextLook = 0;
  private moveUntil = 0;
  private side = 1;
  private turning = 0;
  private shock: Shock | null = null;
  private upset = 0;
  private stillFor = 0;
  private wrecked = 0;
  private hurt = 0;
  private wipe = 0;
  private last = new Vector3();
  private readonly bias: number;

  constructor(readonly car: Vehicle, readonly quarry: Vehicle, readonly way: 1 | -1, ctx: GameContext) {
    this.bias = ctx.random();
    this.aim = car.position.x;
    this.last.copy(car.velocity);
    this.sight = { x: quarry.position.x, along: quarry.position.z * way, speed: quarry.speed, sideways: 0, age: 0 };
  }

  get along(): number { return this.car.position.z * this.way; }

  /** Who sits at the wheel, once they are there. */
  face: Face | null = null;

  /** Something hit the car. `force` is the speed it would have taken from it, m/s; `screen` is a blow to the windscreen. */
  struck(ctx: GameContext, force: number, screen: boolean): void {
    const scare = clamp(force * 4 + (screen ? 0.45 : 0) + 0.1, 0, 1.4) * (0.7 + 0.6 * ctx.random());
    this.nerves = Math.min(1, this.nerves + scare * 0.7);
    if (scare > 0.3) this.fed += scare;
    if (this.fed > ENOUGH) this.out = true;
    if (scare < 0.22 || (this.shock && this.shock.until > ctx.time + 0.4)) return;
    // Small things make them blink, big ones make them wrench the wheel, and at this speed that is often enough.
    const way = ctx.random() < 0.5 ? -1 : 1, lost = scare > 0.85 && ctx.random() < 0.5 ? 1.8 : 1;
    this.shock = { until: ctx.time + (0.25 + 0.75 * scare) * lost, steer: way * lost * scare * (0.012 + 1.5 / (12 + this.car.speed)), brake: screen || scare > 0.7 ? 0.4 + 0.6 * ctx.random() : 0.15 };
    this.turning = 0; this.move = 'close'; this.moveUntil = ctx.time + 1.5 + 2 * scare;
    this.face?.cry?.(scare > 0.6 ? 'scream' : 'gasp', 0.6);
    ctx.events.emit('driverReacted', { vehicle: this.car, kind: scare > 0.6 ? 'swerve' : 'startle' });
  }

  /** The windscreen burst. Wind in the face for the rest of the chase. */
  windscreen(ctx: GameContext): void { this.hurt = Math.max(this.hurt, 0.35); this.struck(ctx, 0.5, true); }

  /** Start one of the manoeuvres, if there is nothing more urgent. */
  attempt(ctx: GameContext, move: Move, seconds: number): boolean {
    if (this.shock || this.blind > 0.4 || this.nerves > 0.6 || this.out) return false;
    this.move = move; this.moveUntil = ctx.time + seconds; this.turning = 0;
    // Pass where there is more room.
    const s = Math.sign(this.sight.x) || 1, room = Math.abs(this.sight.x);
    this.side = room - IN > OUT - room ? -s : s;
    return true;
  }
  get busy(): boolean { return this.move !== 'close' || this.moveUntil > this.now; }
  private now = 0;

  think(ctx: GameContext, others: readonly Officer[], dt: number, top: number): void {
    const v = this.car, c = v.controls, t = (this.now = ctx.time), q = this.quarry;
    this.condition(dt);
    c.hazards = false; c.horn = false;
    if (this.out) { c.throttle = 0; c.brake = v.speed > 3 ? 0.5 : 1; c.steer *= 1 - Math.min(1, dt * 2); return; }
    this.see(ctx, dt);
    const f = this.face;
    if (f) { f.mood = this.shock ? 'panic' : 'alert'; f.gaze = (f.gaze ?? new Vector3()).copy(q.position); }
    this.nerves = Math.max(0, this.nerves - dt * 0.2);
    const reach = (v.spec.length + q.spec.length) / 2;
    this.gap = q.position.z * this.way - this.along - reach;

    if (this.shock) {
      const s = this.shock;
      if (t < s.until) {
        c.steer += clamp(s.steer - c.steer, -1.8 * dt, 1.8 * dt); c.brake = s.brake; c.throttle = 0;
        return;
      }
      this.shock = null;
    }
    if (this.move !== 'stop' && t > this.moveUntil && this.move !== 'close') { this.move = 'close'; this.moveUntil = t + 1.2 + 2 * this.bias; }
    const want = this.plan(ctx, dt, top);
    if (t > this.nextLook) { this.nextLook = t + THINK; this.look(ctx, others, want.x); }
    this.steer(want.line ?? this.aim, want.hands, dt);
    this.pedals(Math.min(want.speed, this.limit), want.hard || this.limit < want.speed, dt);
  }

  /** How the car and the person in it are holding up. */
  private condition(dt: number): void {
    const v = this.car, d = v.velocity, dv = Math.hypot(d.x - this.last.x, d.y - this.last.y, d.z - this.last.z);
    this.last.copy(d);
    this.upset += dv > 0.5 ? dv : 0; this.upset *= Math.exp(-dt * 8);
    if (this.upset > 6) this.hurt = Math.max(this.hurt, clamp((this.upset - 6) / 12, 0, 1));
    const lost = v.wheels.reduce((n, w) => n + +!w.attached, 0), wreck = !v.engineAlive || lost > 0 || v.up.y < 0.6 || v.fire > 0.15 || this.hurt > 0.9;
    this.wrecked = wreck ? this.wrecked + dt : 0;
    if (this.wrecked > 0.6) this.out = true;
    // Wipers: food smears, then goes. What they clear is gone from the paint too.
    let cover = 0;
    for (const s of v.splats) if (onScreen(v, s)) cover += s.radius * s.radius * 9;
    this.blind = clamp(cover, 0, 1);
    if (cover > 0.02) {
      this.wipe += dt;
      if (this.wipe > 0.5) for (const s of v.splats) if (onScreen(v, s)) { s.radius *= Math.exp(-dt * 0.42); s.wet = Math.max(0, s.wet - dt * 0.1); }
      if (v.splats.some((s) => onScreen(v, s) && s.radius < 0.09)) v.splats = v.splats.filter((s) => !(onScreen(v, s) && s.radius < 0.09));
    } else this.wipe = 0;
  }

  /** Eyes on the other car, or a guess at where it must be by now. */
  private see(ctx: GameContext, dt: number): void {
    const s = this.sight, q = this.quarry, k = this.blind > 0.45 ? 0 : 1 - Math.exp(-dt / (LATE * (1 + this.nerves)));
    s.along += s.speed * dt; s.x += s.sideways * dt;
    s.age = k ? 0 : s.age + dt;
    s.along += (q.position.z * this.way - s.along) * k; s.x += (q.position.x - s.x) * k;
    s.speed += (q.velocity.z * this.way - s.speed) * k; s.sideways += (q.velocity.x - s.sideways) * k;
    if (!k) { s.sideways *= 1 - Math.min(1, dt * 2); s.x += (ctx.random() - 0.5) * dt * 6; }
  }

  /** Where to be and how fast, before traffic has its say. `line` overrules it. */
  private plan(ctx: GameContext, dt: number, top: number): { x: number; speed: number; hands: number; hard: boolean; line?: number } {
    const s = this.sight, v = this.car, q = this.quarry, reach = (v.spec.length + q.spec.length) / 2, gap = s.along - this.along - reach;
    const wide = (v.spec.width + q.spec.width) / 2;
    if (this.move === 'stop') return this.park(ctx);
    // Caution grows with bad experiences and a bad view.
    const keep = 5 + 5 * this.bias + 16 * this.nerves + 14 * this.blind, pace = top * (1 - 0.06 * this.fed) * (1 - 0.25 * this.hurt) * (1 - 0.35 * this.blind);
    const follow = Math.min(pace, s.speed + (gap > keep ? Math.min(15, (gap - keep) * 0.4, Math.sqrt(5 * (gap - keep))) : Math.max(-9, (gap - keep) * 0.8)));
    // Overtook it by accident: let it come past again.
    if (gap < -reach - 3 && this.move !== 'block') return { x: s.x + this.side * (wide + 1), speed: Math.max(0, s.speed - 7), hands: 1, hard: true };
    switch (this.move) {
      case 'ram': return { x: s.x, speed: Math.min(pace + 4, s.speed + (gap < 1 ? 3.5 : 6.5)), hands: 0.7, hard: false, line: gap < 7 ? s.x : undefined };
      case 'pit': {
        // Front wheels level with its back ones.
        const beside = s.along - 3.5 - this.along, off = s.x + this.side * (wide + 0.45) - v.position.x;
        if (!this.turning && Math.abs(beside) < 0.9 && Math.abs(off) < 0.55) this.turning = 1.1;
        if (this.turning > 0) {
          this.turning -= dt;
          if (this.turning <= 0) { this.move = 'close'; this.moveUntil = ctx.time + 3; }
          return { x: s.x, speed: s.speed + 2.5, hands: 0.5, hard: false, line: s.x - this.side * 1.2 };
        }
        const near = gap < 8;
        return { x: s.x + this.side * (wide + 0.45), speed: Math.min(pace + 5, s.speed + clamp(beside * 0.9, -5, 9)), hands: 0.8, hard: false, line: near ? s.x + this.side * (wide + 0.45) : undefined };
      }
      case 'block': {
        const ahead = this.along - s.along - reach;
        if (ahead < 7) return { x: s.x + this.side * (wide + 1.1), speed: Math.min(pace + 7, s.speed + 9), hands: 1, hard: false };
        // In front: stay in its way and take the speed off it, but not so fast that it is a crash.
        return { x: s.x + s.sideways * 0.4, speed: Math.max(0, s.speed - clamp(ahead * 0.35, 2.5, 6)), hands: 0.8, hard: false };
      }
      default: return { x: s.x, speed: follow, hands: 1, hard: gap < 2 };
    }
  }

  /** It has stopped. Drive up and stand round it. */
  private park(ctx: GameContext): { x: number; speed: number; hands: number; hard: boolean } {
    const v = this.car, q = this.quarry, [right, ahead] = PLACES[Math.min(PLACES.length - 1, this.rank)], side = Math.sign(q.position.x) || 1;
    // Its own right, whichever way it ended up facing.
    const x = clamp((q.position.x - (Math.sign(q.forward.z) || 1) * right) * side, IN, OUT) * side, left = q.position.z * this.way + ahead - this.along;
    // Went too far: back up, unless somebody stands there.
    if (left < -3 && v.forward.z * this.way > 0.8) {
      const free = !ctx.vehicles.some((o) => o !== v && Math.abs(o.position.x - v.position.x) < 2.2 && (v.position.z - o.position.z) * this.way > 0 && (v.position.z - o.position.z) * this.way < 9);
      return { x, speed: free ? Math.max(-9, -Math.sqrt(-left * 3)) : 0, hands: 0.8, hard: true };
    }
    return { x, speed: left > 0.3 ? Math.sqrt(2 * 3.6 * (left - 0.3)) : 0, hands: 0.8, hard: true };
  }

  /** Picks a line down the road: near where the plan wants to be, and not through anybody. */
  private look(ctx: GameContext, others: readonly Officer[], x: number): void {
    const v = this.car, px = v.position.x, side = Math.sign(this.quarry.position.x) || 1, me = this.along, speed = Math.max(1, v.velocity.z * this.way), hw = v.spec.width / 2, hl = v.spec.length / 2;
    const want = clamp(x * side, IN, OUT) * side;
    let best = Infinity;
    // What is in the way on a line down the road, counting the time it takes to get over there.
    const threat = (c: number): { cost: number; limit: number } => {
      let cost = 0, limit = Infinity;
      const over = 0.9 + Math.abs(c - px) * 0.25, across = (t: number) => { const u = Math.min(1, t / over); return px + (c - px) * u * u * (3 - 2 * u); };
      const see = (ox: number, oz: number, vx: number, vz: number, long: number, wide: number, weight: number) => {
        const front = (oz * this.way - me) - long - hl, own = vz * this.way, closing = speed - own, length = (long + hl) * 2;
        if (front > 25 + speed * 2.6 || front < -length - 4) return;
        const room = hw + wide + 0.35;
        if (front <= 0.3) {
          // Level with us, or just behind: do not move into it.
          const now = ox - px;
          if (Math.abs(now) > 0.3 && (c - px) * now > 0 && Math.abs(c - px) > Math.abs(now) - room) cost += 60 * weight;
          return;
        }
        const t = closing > 0.3 ? front / closing : 99;
        if (t > 4 && front > 10) return;
        // Is it in the way when we reach it, or by the time we have passed it?
        const there = (at: number) => ox + vx * Math.min(1.2, at), first = Math.min(t, 4), last = Math.min(4, t + length / Math.max(1, closing));
        const beside = Math.min(Math.abs(across(first) - there(first)), Math.abs(across(last) - there(last)));
        if (beside > room) { cost += Math.max(0, room + 0.6 - beside) * 2; return; }
        cost += (weight * 45) / (0.3 + first);
        // Room to stop behind it, and a little more, since its brake lights are seen late.
        const spare = front - 2.5 - 0.13 * speed;
        if (weight >= 1) limit = Math.min(limit, own + (spare > 0 ? Math.sqrt(2 * 4.5 * spare) : spare * 0.9));
      };
      for (const o of ctx.vehicles) {
        if (o === v || o.position.x * side < 0) continue;
        if (o === this.quarry) { if (this.move === 'block' && this.along < this.sight.along + 6 || this.move === 'close') see(o.position.x, o.position.z, o.velocity.x, o.velocity.z, 2.4, 0.95, 1); continue; }
        const fx = Math.abs(o.forward.x), fz = Math.abs(o.forward.z), L = o.spec.length / 2, W = o.spec.width / 2;
        // Colleagues hold their line, so a brush with one matters less.
        see(o.position.x, o.position.z, o.velocity.x, o.velocity.z, fz * L + fx * W, fx * L + fz * W, others.some((a) => a.car === o && !a.out) ? 0.7 : 1);
      }
      // Junk: worth a swerve if there is still time for one.
      for (const i of ctx.items) if (i.def.size > 0.16 && i.position.y < 1.6) see(i.position.x, i.position.z, i.velocity.x, i.velocity.z, i.def.size, i.def.size, i.def.mass > 5 ? 0.8 : 0.25);
      return { cost, limit };
    };
    const was = this.aim;
    const weigh = (c: number) => {
      const { cost, limit } = threat(c), move = Math.abs(c - was);
      // Changing one's mind costs something, or the car would only dither.
      const score = cost + Math.abs(c - want) * 1.3 + (move > 0.4 ? 5 + move * 0.4 : move) + (Math.abs(c) > OUT - 2.4 ? 3 : 0) + Math.max(0, speed + 4 - limit) * 0.35;
      if (score < best) { best = score; this.aim = c; this.limit = limit; }
    };
    weigh(clamp(was * side, IN, OUT) * side); weigh(want);
    // The line the other car takes, from wherever this one is now, moves with it.
    if (Math.abs(was - want) < 1.5) weigh(was + (want - was) * 0.5);
    for (let a = IN; a <= OUT; a += 0.8) weigh(a * side);
  }

  private steer(x: number, hands: number, dt: number): void {
    const v = this.car, side = Math.sign(this.quarry.position.x) || 1, c = v.controls, X = clamp(x * side, IN - 0.4, OUT + 0.4) * side;
    if (this.move === 'stop' && v.speed < 1) { c.steer *= 1 - Math.min(1, dt * 3); return; }
    const backing = v.velocity.dot(v.forward) < -0.5, look = Math.max(7, v.speed * 0.65 * hands), dx = X + (this.blind > 0.4 ? Math.sin(this.now * 2.3 + this.bias * 9) * this.blind * 1.6 : 0) - v.position.x, dz = (backing ? -look : look) * this.way;
    const l = Math.hypot(dx, dz), left = (dx * v.forward.z - dz * v.forward.x) / l, base = v.spec.frontAxle - v.spec.rearAxle;
    // No more than the tyres can hold: past that the nose only slides.
    const most = Math.min(0.55, Math.atan((base * 7.5) / Math.max(20, v.speed * v.speed)) + 0.02);
    // Slide the other way as the tail comes round.
    const slip = v.speed > 6 && !backing ? Math.asin(clamp((v.velocity.x * v.forward.z - v.velocity.z * v.forward.x) / v.speed, -0.9, 0.9)) : 0;
    const want = clamp(Math.atan((2 * base * left) / look), -most, most) + clamp(slip * 0.9, -0.4, 0.4), rate = 1.5 * dt;
    c.steer += clamp(want - c.steer, -rate, rate);
  }

  private pedals(speed: number, hard: boolean, dt: number): void {
    const v = this.car, c = v.controls, now = v.velocity.z * this.way, a = (speed - now) * (hard ? 2.6 : 1.5);
    this.stillFor = v.speed < 1 ? this.stillFor + dt : 0;
    this.push += clamp(clamp(a, -9, 6) - this.push, -45 * dt, 28 * dt);
    if (speed < -0.1 && now < 0.6) { c.throttle = clamp(this.push / 5, -0.6, 0.6); c.brake = 0; return; }
    c.throttle = this.push > 0.1 ? Math.min(1, this.push / 5) : 0;
    c.brake = this.push < -0.4 ? Math.min(0.84, -this.push / 10) : speed < 0.2 ? 0.8 : 0;
  }
  private push = 0;

  /** Turned round, wedged or left standing: no longer part of the chase. */
  get stranded(): boolean { return this.stillFor > 4 && this.move !== 'stop'; }
}

/** Is this splash in front of the driver's eyes? */
const onScreen = (v: Vehicle, s: { y: number; z: number; radius: number }): boolean =>
  s.y > v.spec.beltY - 0.12 && s.z > v.spec.roofFront - 0.15 && s.z < v.spec.cowl + 0.25;
