import { Vector3 } from 'three';
import type { GameContext } from '../core/context';
import { Glass, type Vehicle } from '../vehicles/vehicle';
import { slippery } from '../physics/footing';
import { groundHeight, RAIL_X } from '../world/road';
import { Cabin, thrownFrom, wayOut } from './eject';
import type { Look } from './people/face';
import { Ragdoll, type Block } from './people/ragdoll';
import { doorOf, doorStuck, openDoor, placesIn, type Place } from './places';
import { Flinch } from './flinch';
import { OUT } from './brain';
import type { Mind } from './rider';

/** Everyone who can turn up in a car, in the order the asset files load, and how likely they are to wear glasses. */
export const CAST = [
  ['andre', 'm', 0.25], ['carol', 'f', 0.9], ['dan', 'm', 0.35], ['denise', 'f', 0.55], ['emma', 'f', 0.4], ['kenji', 'm', 0.7],
  ['luis', 'm', 0.3], ['marcus', 'm', 0.5], ['mei', 'f', 0.5], ['ray', 'm', 0.5], ['sofia', 'f', 0.4], ['walt', 'm', 0.85],
] as const;

/** The policeman of the arrest (`src/round/cop`), who loads right after the drivers, at the wheel of a patrol car. */
export const OFFICER = CAST.length;
const UNIFORM = ['cop', 'm', 0] as const;
const castOf = (row: number) => CAST[row] ?? UNIFORM;

/** Gaits: leg lengths per second come from the motion capture, so feet do not slide. */
export type Gait = 'stand' | 'walk' | 'limp' | 'jog' | 'run' | 'sprint';
/** What someone on foot is busy with. */
export type Act =
  | 'gather' // stand, breathe, look at their hands
  | 'inspect' // walk to the damage and stare at it
  | 'rant' // shout and wave at whoever is on the bridge
  | 'film' // hold up a phone
  | 'call' // phone to the ear
  | 'refuge' // get to the edge of the road
  | 'tend' // go to the one they came with and see how they are
  | 'grab' // run after banknotes and pick them up
  | 'cheer' // both arms in the air, at whoever is on the bridge
  | 'mired' // both shoes stuck in glue
  | 'cower' // crouch with arms over the head
  | 'blaze'; // on fire: run anywhere, arms flailing

/** From here on somebody is a sight. */
const SMEARED = 0.3;
/** Colours of what lies on the road. */
const OIL = 0x0d0a06, GLUE = 0xe6dbb4;
const clamp = (x: number, a: number, b: number) => (x < a ? a : x > b ? b : x);
const angle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const near: Block[] = [];
const d = new Vector3(), l = new Vector3(), e = new Vector3(), hit = new Vector3();

/** What everyone can know about the world this step, gathered once by the driver system. */
export interface Scene {
  /** Where things are being thrown from, once anyone has thrown. */
  culprit: Vector3 | null;
  /** Things in the air and where they will land. */
  falling: { at: Vector3; land: Vector3; seconds: number }[];
  blocks: CarBlock[];
  /** Everyone on their feet, so that they do not stand in one another. */
  standing: Person[];
  /** Barriers, rails and bridge piers, for people who are thrown at them. */
  walls: Block[];
  /** Share of people whom a crash that is just hard enough throws out of the car. */
  ejectOdds: number;
  /** Burning petrol, on the road and on cars. */
  fires: readonly Blaze[];
  /** Oil on the road, thick smoke and bees. */
  tricks: Mischief;
}

/** Burning petrol: where, how wide, and how hot, 0..1. `car` is the one it burns on, if any. */
export interface Mischief {
  /** Banknotes blowing about: where most of them are, the next one for somebody, and picking up what lies round a spot. */
  readonly pellets?: { readonly hoard: { readonly at: Vector3; readonly left: number } | null; note(p: Vector3, own: number, out: Vector3): boolean; take(at: Vector3, reach: number, most: number): number };
  readonly slicks: readonly { at: Vector3; radius: number; readonly hold: number; scare?: number; glue?: boolean }[];
  readonly clouds: readonly { at: Vector3; radius: number; long: number }[];
  readonly swarms: readonly { at: Vector3; amount: number; car: Vehicle | null }[];
  /** What cars carry about that came in through the glass. */
  readonly boarding?: { readonly guests: readonly { how: string; car: Vehicle; item: { position: Vector3 } }[] };
}

export interface Blaze { at: Vector3; radius: number; heat: number; car: Vehicle | null }

/** Someone on fire stops, drops and rolls: seconds from the stop until they are down flat, and until they lie still. */
export const DOWN = 1.05, ROLLED = 5.3;
/** Turns about the long way of the body since going down, as `[seconds, turns]`: one way over, then back past where they began. */
const ROLL = [[DOWN + 0.1, 0], [2.35, 1.15], [4.3, -0.85], [ROLLED, 0]] as const;
/** Metres along the ground for one turn. */
const GIRTH = 0.98;
/** How far they have rolled at a time, in turns, and how fast. */
export function rolled(t: number): number {
  for (let i = 1; i < ROLL.length; i++) if (t < ROLL[i][0]) {
    const [a, x] = ROLL[i - 1], [b, y] = ROLL[i], u = Math.max(0, (t - a) / (b - a));
    // Shoved off, carried round, and braked: even in the middle.
    return x + (y - x) * (u + (u * u * (3 - 2 * u) - u) * 0.75);
  }
  return 0;
}

/** Something solid that stands still. */
export class Wall implements Block {
  readonly velocity = new Vector3();
  constructor(readonly min: readonly number[], readonly max: readonly number[]) {}
  inside(p: Vector3, r: number, push: Vector3): boolean {
    const { min, max } = this;
    if (p.x < min[0] - r || p.x > max[0] + r || p.y < min[1] - r || p.y > max[1] + r || p.z < min[2] - r || p.z > max[2] + r) return false;
    const x = p.x * 2 > min[0] + max[0] ? max[0] + r - p.x : min[0] - r - p.x, z = p.z * 2 > min[2] + max[2] ? max[2] + r - p.z : min[2] - r - p.z;
    const y = p.y * 2 > min[1] + max[1] ? max[1] + r - p.y : min[1] - r - p.y, X = Math.abs(x), Y = Math.abs(y), Z = Math.abs(z);
    if (Y < X && Y < Z) push.set(0, y, 0); else if (X < Z) push.set(x, 0, 0); else push.set(0, 0, z);
    return true;
  }
}

/** A car as something solid to walk around, land on or be hit by. */
export class CarBlock implements Block {
  /** The last thing touched was the open door, not the body. */
  byDoor = false;
  constructor(readonly car: Vehicle) {}
  get velocity(): Vector3 { return this.car.velocity; }
  inside(p: Vector3, r: number, push: Vector3): boolean {
    const v = this.car, s = v.spec; this.byDoor = false;
    const far = s.length / 2 + 1.6;
    if (Math.abs(p.x - v.position.x) > far || Math.abs(p.z - v.position.z) > far) return false;
    v.toLocal(p, l);
    const x = s.width / 2 + r - Math.abs(l.x), z = s.length / 2 + r - Math.abs(l.z);
    const top = l.z > s.cowl || l.z < s.deck ? (l.z > 0 ? s.cowlY : s.deckY) : s.height, y = top + r - l.y;
    if (x <= 0 || z <= 0 || y <= 0 || l.y < -0.5) return this.door(r, push);
    // Landing on the underside of a car on its roof.
    const under = v.up.y < 0.3 ? l.y + r - 0.2 : Infinity;
    if (under <= 0) return false;
    if (under < x && under < y && under < z) { push.set(0, -under, 0).transformDirection(v.matrix).multiplyScalar(under); return true; }
    if (y < x && y < z) push.set(0, y, 0); else if (x < z) push.set(Math.sign(l.x) * x, 0, 0); else push.set(0, 0, Math.sign(l.z) * z);
    push.transformDirection(v.matrix).multiplyScalar(Math.min(x, y, z));
    return true;
  }
  /** A door that stands open. */
  private door(r: number, push: Vector3): boolean {
    if (l.y > 1.2) return false;
    for (const p of placesIn(this.car.spec)) if (Math.sign(l.x) === p.side && this.leaf(p, r, push)) return true;
    return false;
  }
  private leaf(p: Place, r: number, push: Vector3): boolean {
    const v = this.car, a = doorOf(v, p) * 1.19;
    if (a < 0.3 || doorStuck(v, p)) return false;
    const dx = p.side * Math.sin(a), dz = -Math.cos(a), x = l.x - (p.side * v.spec.width) / 2, z = l.z - p.hinge - 0.05;
    const u = clamp(x * dx + z * dz, 0, 1.05), nx = x - dx * u, nz = z - dz * u, n = Math.hypot(nx, nz);
    if (n > r + 0.05 || n < 1e-4) return false;
    push.set(nx, 0, nz).transformDirection(v.matrix).multiplyScalar(r + 0.05 - n);
    return (this.byDoor = true);
  }
}

/**
 * Someone in a car, driver or passenger: sits in it, and may get out. Decides where to go and what to
 * do; the figure renderer decides what that looks like.
 */
export class Person {
  state: 'seat' | 'exit' | 'foot' | 'fallen' | 'rise' | 'douse' = 'seat';
  /** Flames on their clothes, 0..1. */
  fire = 0;
  /** Soot on clothes, hair and skin, 0..1. It stays. */
  char = 0;
  /** What they are covered in, how much of it (0 to 1) and whether it is wet. */
  readonly daub = { much: 0, color: 0, wet: true };
  /** Smoke still rising from them once the fire is out, 0..1. */
  fume = 0;
  /** Alight and not yet out. */
  burning = false;
  /** Which way they roll first, 1 is to their left. */
  rollWay: 1 | -1 = 1;
  /** Whether climbing out through the flames sets them alight. Drawn once. */
  private singed: boolean | null = null;
  /** Seconds in the current state. */
  time = 0;
  /** On the ground, when out of the car. */
  readonly position = new Vector3();
  readonly velocity = new Vector3();
  yaw = 0;
  gait: Gait = 'stand';
  act: Act = 'gather';
  look: Look = 'worried';
  voice = 0;
  gaze: Vector3 | null = null;
  ragdoll: Ragdoll | null = null;
  /** The car around someone who is being thrown out of it, until they are clear. */
  private cabin: Cabin | null = null;
  /** Game time they went through the glass of their car, or -1. */
  ejectedAt = -1;
  /** Thrown out and not yet down. */
  get flying(): boolean { return this.state === 'fallen' && this.ragdoll!.landed < 0; }
  /** Still within the car, on the seat or on the way to the glass. */
  get inCar(): boolean { return this.state === 'seat' || (this.cabin !== null && !this.cabin.outside); }
  private wasForward = new Vector3(); private wasUp = new Vector3();
  /** How long climbing out takes. */
  exitTime = 2.3;
  /** How long getting up takes. */
  riseTime = 5;
  /** Getting up from the back, and how far forward that carries them (from the motion capture). */
  riseUp = false;
  get riseShift(): number { return this.riseUp ? 0.55 : -0.46; }
  /** Kept from being chosen twice in a row, and used for small differences between people. */
  readonly quirk: number;
  readonly pitch: number;
  /** Mouth wide open until then, game time. */
  screamUntil = -1;
  private actUntil = 0;
  private goal: Vector3 | null = null;
  private facing: Vector3 | null = null;
  private leaveAt = Infinity;
  private dodge = 0; private dodgeX = 0; private dodgeZ = 0;
  private shoutAt = 0;
  private done = 0;
  private gazeStore = new Vector3();
  private blocked = 0;

  /** Which glasses they wear, 0 for none (see people/glasses.ts), and in which colour. */
  readonly glasses: number;
  readonly tint: number;

  /** What fright does to their body while they sit in the car. */
  readonly flinch: Flinch;
  /** What the driver does with a passenger to talk to: the glance to the side, and whether they are speaking. */
  aside: Vector3 | null = null; talking = false;

  /** `cast` is a row of CAST, or OFFICER. `mate` is the driver, for someone who comes along. */
  constructor(readonly brain: Mind, readonly cast: number, random: () => number, readonly place: Place = placesIn(brain.car.spec)[0], readonly mate: Person | null = null) {
    this.quirk = random(); this.flinch = new Flinch(this.quirk); this.pitch = castOf(cast)[1] === 'f' ? 180 + 60 * random() : 95 + 45 * random();
    // Older people more often, and people in cars with airbags, where they make the better picture.
    const [, sex, odds] = castOf(cast), r = (this.quirk * 7919) % 1, bags = (brain.car as { airbags?: boolean }).airbags !== false, k = (this.quirk * 104729) % 1;
    this.tint = Math.floor(this.quirk * 1e6) % 97;
    this.glasses = r > odds + (bags ? (1 - odds) * 0.2 : 0) ? 0 : odds < 0.45 && k < 0.45 ? 4 : sex === 'f' && k > 0.55 ? 3 : k * 7 % 1 < 0.6 ? 1 : 2;
  }

  get car(): Vehicle { return this.brain.car; }
  get out(): boolean { return this.state !== 'seat'; }
  get conscious(): boolean { return this.brain.injury < OUT; }

  private enter(s: Person['state']): void { this.state = s; this.time = 0; }
  private say(ctx: GameContext, kind: 'gasp' | 'scream' | 'shout' | 'groan' | 'panic', seconds: number): void {
    ctx.events.emit('voice', { kind, position: this.position, pitch: this.pitch, seconds, vehicle: this.state === 'seat' ? this.car : undefined, seat: this.place.index });
  }

  step(ctx: GameContext, scene: Scene, dt: number): void {
    this.time += dt;
    this.smoulder(ctx, scene, dt);
    this.brain.cry ??= (kind, seconds) => {
      if (!this.conscious) return;
      this.say(ctx, kind, seconds);
      if (kind === 'scream' || kind === 'panic') this.screamUntil = ctx.time + seconds + 0.3;
    };
    switch (this.state) {
      case 'seat':
        this.flinch.step(ctx.time, { nerve: this.brain.traits.nerve, driving: !this.place.index, dread: this.brain.dread(ctx), busy: this.brain.steering === 'swerve', limp: !this.conscious, dazed: this.brain.dazed(ctx) });
        if (!this.hurled(ctx, scene, dt)) this.seated(ctx, scene); break;
      case 'exit': this.exiting(ctx, scene); break;
      case 'foot': this.onFoot(ctx, scene, dt); break;
      case 'fallen': this.lying(ctx, scene, dt); break;
      case 'douse': this.rolling(ctx, scene, dt); break;
      case 'rise': if (this.time > this.riseTime) { this.position.x += Math.sin(this.yaw) * this.riseShift; this.position.z += Math.cos(this.yaw) * this.riseShift; this.enter('foot'); this.begin(ctx, scene, 'gather'); } break;
    }
  }

  // ---- on fire

  /** Catches fire. Nobody comes to lasting harm: clothes burn, they put it out, and get up sooty. */
  ignite(ctx: GameContext): void {
    if (this.burning || this.fume > 0 || !this.out) return;
    this.burning = true; this.look = 'fear';
    ctx.events.emit('personBurns', { vehicle: this.car, seat: this.place.index, stage: 'alight', position: this.position });
    if (this.conscious) { this.say(ctx, 'panic', 0.8); this.shoutAt = ctx.time + 1.1; }
  }

  private smoulder(ctx: GameContext, scene: Scene, dt: number): void {
    if (!this.burning) {
      this.fume = Math.max(0, this.fume - dt / 16);
      if (this.state === 'foot' || this.state === 'fallen' && !this.flying) for (const f of scene.fires)
        if (!f.car && f.heat > 0.35 && Math.hypot(f.at.x - this.position.x, f.at.z - this.position.z) < f.radius * 0.8) this.ignite(ctx);
      return;
    }
    this.char = Math.min(0.9, this.char + this.fire * dt * 0.17);
    // Rolling smothers it bit by bit, and so does lying on the ground, more slowly.
    const down = this.state === 'fallen' ? 0.24 : this.state === 'douse' && this.time > DOWN ? 0.3 : 0;
    this.fire = down ? this.fire - down * dt : Math.min(1, this.fire + dt * 1.5);
    if (this.fire > 0) return;
    this.fire = 0; this.burning = false; this.fume = 1;
    ctx.events.emit('personBurns', { vehicle: this.car, seat: this.place.index, stage: 'out', position: this.position });
  }

  /** Room to lie down and roll: no car, no fire and nothing coming. */
  private space(ctx: GameContext, scene: Scene): boolean {
    const p = this.position, sx = Math.cos(this.yaw), sz = -Math.sin(this.yaw), free = (way: number) => {
      for (const a of [0, 0.7, 1.4]) for (const f of [-0.6, 0.5, 1.3]) {
        e.set(p.x + sx * a * way + Math.sin(this.yaw) * f, 0.4, p.z + sz * a * way + Math.cos(this.yaw) * f);
        if (Math.abs(e.x) < 0.7 || Math.abs(e.x) > RAIL_X - 0.35 || scene.blocks.some((b) => b.inside(e, 0.2, hit)) || scene.fires.some((q) => !q.car && Math.hypot(q.at.x - e.x, q.at.z - e.z) < q.radius)) return false;
      }
      return true;
    };
    if (this.threat(ctx, p, 1.6, 3)) return false;
    const first = this.quirk > 0.5 ? 1 : -1;
    for (const w of [first, -first] as (1 | -1)[]) if (free(w) && free(-w * 0.75)) { this.rollWay = w; return true; }
    // Nowhere is good enough? Then here, before long.
    return ctx.time > this.actUntil + 1.5;
  }

  /** Stop, drop and roll. */
  private rolling(ctx: GameContext, scene: Scene, dt: number): void {
    if (this.struck(ctx, scene)) return;
    const p = this.position, t = this.time, was = t - dt;
    this.look = t < ROLLED - 0.6 ? 'brace' : 'pain';
    // Falls forward with what is left of the run, then goes round sideways.
    const ahead = t < DOWN ? 1.9 * Math.max(0, 1 - t / DOWN) * dt : 0, side = (rolled(t) - rolled(was)) * GIRTH * this.rollWay, s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    p.x += s * ahead + c * side; p.z += c * ahead - s * side;
    if (t < DOWN && (Math.abs(p.x) < 2.3 || Math.abs(p.x) > RAIL_X - 2)) {
      // Beside a wall they go down along it, not head first into it, and roll away from it.
      this.yaw += clamp(angle((c < 0 ? Math.PI : 0) - this.yaw), -3 * dt, 3 * dt);
      this.rollWay = (Math.abs(p.x) < 2.3 ? 1 : -1) * Math.sign(p.x * c) > 0 ? 1 : -1;
    }
    for (const b of scene.blocks) if (b.inside(e.copy(p).setY(0.3), 0.3, hit)) { p.x += hit.x; p.z += hit.z; }
    p.x = (Math.sign(p.x) || 1) * clamp(Math.abs(p.x), 0.6, RAIL_X - 0.42); p.y = groundHeight(p.x, p.z);
    this.velocity.set(0, 0, 0); this.gait = 'stand';
    if (was < DOWN && t >= DOWN) ctx.events.emit('personBurns', { vehicle: this.car, seat: this.place.index, stage: 'drop', position: p });
    this.voice = t < 1.4 ? 1 : 0;
    if (t > this.groanAt && t < ROLLED - 1) { this.groanAt = t + 1.5; this.say(ctx, t < 2 ? 'scream' : 'groan', 0.8); }
    if (t < ROLLED + 0.5 + this.quirk) return;
    this.done = Math.max(this.done, 1); this.riseUp = false; this.riseTime = 4.4 + 0.8 * this.quirk; this.groanAt = 0;
    this.enter('rise'); this.say(ctx, 'groan', 1);
  }
  private groanAt = 0;

  // ---- in the car

  /** A crash so hard that someone who sits loosely leaves the car. */
  private hurled(ctx: GameContext, scene: Scene, dt: number): boolean {
    const v = this.car, rush = this.brain.rush;
    // How the car turns, from how its axes have moved.
    d.crossVectors(this.wasForward, v.forward).add(e.crossVectors(this.wasUp, v.up)).multiplyScalar(1 / dt);
    // Turning about one of the two axes moves only the other, about anything else both.
    const spin = d.addScaledVector(l.crossVectors(v.up, v.forward), -0.5 * d.dot(l));
    this.wasForward.copy(v.forward); this.wasUp.copy(v.up);
    if (!v.crashed || v.pilot !== 'traffic' || this.brain.absent) return false;
    const push = wayOut(v, rush, spin, this.place.seat);
    // Everyone sits a little differently: how hard a push it takes is theirs from the start.
    if (!push || (this.quirk * 6547) % 1 >= scene.ejectOdds * push.force ** 2) return false;
    const { way } = push;
    this.cabin = new Cabin(v, way, this.place.seat);
    this.ragdoll = thrownFrom(v, way, rush, spin, ctx.random, this.place.seat);
    this.yaw = Math.atan2(v.forward.x, v.forward.z);
    this.brain.absent = this.brain.thrown = true;
    this.voice = 1; this.look = 'fear'; this.velocity.set(0, 0, 0); this.gait = 'stand';
    this.enter('fallen');
    this.settle();
    return true;
  }

  /** On the way through the glass and through the air. */
  private fly(ctx: GameContext, dt: number): void {
    const r = this.ragdoll!, cabin = this.cabin;
    if (cabin) {
      if (!cabin.follow(r, dt)) { cabin.outside = true; this.cabin = null; }
      if (cabin.outside && this.ejectedAt < 0) {
        const v = this.car, at = r.p[1].clone();
        this.ejectedAt = ctx.time;
        // What is left of the windscreen has a hole the size of a person.
        if (cabin.pane === 'windshield') { v.glassHit.set(cabin.at.x, (v.spec.cowlY + v.spec.height) / 2, (v.spec.cowl + v.spec.roofFront) / 2); v.glassHole = 0.42; }
        if (!cabin.broken) { v.brokenGlass |= Glass[cabin.pane]; ctx.events.emit('glassBroke', { vehicle: v, pane: cabin.pane, point: at.clone() }); }
        ctx.events.emit('driverEjected', { vehicle: v, position: at, velocity: r.velocity(new Vector3()), seat: this.place.index });
        this.position.copy(at); this.say(ctx, 'scream', 1.1);
      }
    }
    if (r.landed < 0 || this.ejectedAt < 0 || this.down) return;
    this.down = true; this.voice = 0;
    // Shaken but whole, most of the time.
    this.brain.injury = Math.max(this.brain.injury > 0.84 ? 0 : this.brain.injury, 0.55 + 0.4 * ctx.random());
    ctx.events.emit('bodyLanded', { vehicle: this.car, position: r.p[1].clone(), speed: r.landed, seat: this.place.index });
  }
  private down = false;

  private settle(): void { const h = this.ragdoll!.hips; this.position.set(h.x, groundHeight(h.x, h.z), h.z); }

  private seated(ctx: GameContext, scene: Scene): void {
    const v = this.car, t = ctx.time, [x, y, z] = this.place.seat;
    v.toWorld(x, y + 0.7, z, this.position);
    const bees = scene.tricks.swarms.some((s) => s.car === v), hot = v.alight > 0.2 || bees, stuck = hot ? v.speed < (this.leaveAt < Infinity ? 2.2 : 0.8) : v.crashed || (this.mate?.brain ?? this.brain).lame ? v.speed < 0.4 : this.fedUp || this.brain.waiting > 14 + 20 * this.quirk && this.quirk < 0.45;
    // Officers stay in as long as the car can still chase somebody.
    if (!stuck || (v.pilot === 'police' && v.engineAlive) || !this.conscious || this.brain.dazed(ctx)) { this.leaveAt = Infinity; return; }
    if (this.leaveAt === Infinity) { this.leaveAt = t + 0.9 + 3.2 * this.quirk + this.brain.injury * 5; return; }
    if (v.fire > 0 || hot) this.leaveAt = Math.min(this.leaveAt, t + 0.6 * (hot ? this.quirk : 1));
    if (this.fedUp) this.leaveAt = Math.min(this.leaveAt, t + 0.2 + 0.7 * this.quirk);
    if (t < this.leaveAt) return;
    this.leaveAt = t + (hot ? 0.3 : 0.8);
    if (!hot) this.hotAt = Infinity; else if (this.hotAt === Infinity) this.hotAt = t;
    // In a burning car nobody waits long for a gap in the traffic.
    if (v.up.y < 0.8 || doorStuck(v, this.place) || !this.doorway(ctx, scene, hot ? (t - this.hotAt > 1.2 ? 0 : 1.1) : 2.6)) return;
    this.exitTime = (2.1 + 0.8 * this.quirk) * (hot ? 0.62 : 1) + 1.6 * this.brain.injury;
    this.brain.absent = true;
    this.enter('exit');
  }

  private hotAt = Infinity;
  /** The car is whole, but there is money outside, or it is glued to the road. */
  private get fedUp(): boolean { const a = this.brain, b = this.mate?.brain; return !!(a.tempted || a.mired || b?.tempted || b?.mired); }

  /** Is there room beside the door, and nothing about to drive through it in the next `seconds`? */
  private doorway(ctx: GameContext, scene: Scene, seconds: number): boolean {
    const v = this.car, p = this.place;
    v.toWorld(p.side * (v.spec.width / 2 + 0.6), 0, p.out, d);
    if (Math.abs(d.x) < 0.65 || Math.abs(d.x) > RAIL_X - 0.3) return false;
    for (const b of scene.blocks) if (b.car !== v && b.inside(e.copy(d).setY(0.9), seconds > 2 ? 0.3 : 0.12, hit)) return false;
    return !seconds || !this.threat(ctx, d, 1.3, seconds);
  }

  private hauled: Vector3 | null = null;

  private exiting(ctx: GameContext, scene: Scene): void {
    const v = this.car, p = this.place, u = this.time / this.exitTime, by = this.hauled;
    if (!by) openDoor(v, p, clamp(u / 0.28, 0, 1));
    v.toWorld(p.side * (v.spec.width / 2 + 0.62), 0, p.out, this.position);
    this.position.y = groundHeight(this.position.x, this.position.z);
    // Facing away from the car.
    this.yaw = Math.atan2(v.forward.x, v.forward.z) + (p.side * Math.PI) / 2;
    this.look = this.brain.injury > 0.35 ? 'pain' : 'worried';
    if (v.speed > 2.5 && u > 0.5) { this.knock(ctx, e.copy(v.velocity).multiplyScalar(0.8), 0.9); return; }
    if (u > 0.45) this.throughFire(ctx, scene);
    if (by) { this.look = 'fear'; if (u >= 0.86) { this.hauled = null; this.knock(ctx, by, 1.2); } return; }
    if (u >= 1) { this.enter('foot'); this.begin(ctx, scene, scene.tricks.pellets?.hoard && !v.crashed ? 'grab' : 'gather'); }
  }

  /** Climbing out past burning petrol: the closer it is to the door, the likelier it catches them. */
  private throughFire(ctx: GameContext, scene: Scene): void {
    if (this.singed !== null) return;
    let near = Infinity;
    for (const f of scene.fires) if (f.heat > 0.3) near = Math.min(near, Math.hypot(f.at.x - this.position.x, f.at.z - this.position.z) - f.radius * 0.5);
    if (near > 3.2) return;
    this.singed = ctx.random() < clamp(1.15 - 0.3 * near, 0.3, 0.92);
    if (this.singed) this.ignite(ctx);
  }

  /**
   * Somebody pulls them out by the collar, which takes `seconds`, and then throws them. Whoever does it opens the door.
   * Without `throwAt` they are left standing beside the car.
   */
  oust(ctx: GameContext, scene: Scene, throwAt: Vector3 | null, seconds: number): void {
    const v = this.car;
    this.brain.absent = true; this.leaveAt = Infinity;
    if (throwAt && seconds > 0 && this.state === 'seat') { this.hauled = throwAt; this.exitTime = seconds; this.enter('exit'); this.say(ctx, 'panic', seconds); return; }
    this.hauled = null;
    v.toWorld(v.spec.width / 2 + 1, 0, v.spec.seat[2] - 0.7, this.position);
    this.yaw = Math.atan2(v.forward.x, v.forward.z) + Math.PI / 2;
    this.done = 1; // what happened to the car is no longer their first thought
    if (throwAt) this.knock(ctx, throwAt, 1.2);
    else { this.enter('foot'); this.begin(ctx, scene, 'rant'); }
  }

  // ---- on foot

  private begin(ctx: GameContext, scene: Scene, act: Act): void {
    const r = ctx.random, v = this.car, t = ctx.time;
    this.act = act; this.goal = null; this.facing = null; this.voice = 0; this.blocked = 0;
    const hurt = this.brain.injury > 0.35;
    switch (act) {
      case 'gather':
        this.actUntil = t + 1.2 + r() * 2; this.look = hurt ? 'pain' : 'worried';
        if (hurt) this.say(ctx, 'groan', 0.8);
        break;
      case 'inspect': {
        // Whichever end was hit, from the side they are on.
        const end = this.damagedEnd(), side = v.toLocal(this.position, l).x > 0 ? 1 : -1;
        this.goal = v.toWorld(side * (v.spec.width / 2 + 0.55), 0, end * (v.spec.length / 2 - 0.25)).setY(0);
        this.facing = v.toWorld(0, 0.7, end * (v.spec.length / 2 - 0.5));
        this.actUntil = t + 7 + r() * 5; this.look = 'worried';
        break;
      }
      case 'rant': this.facing = scene.culprit; this.actUntil = t + 6 + r() * 8; this.look = 'angry'; this.shoutAt = t + 0.4; break;
      case 'film': this.facing = scene.culprit ?? v.position; this.actUntil = t + 8 + r() * 8; this.look = 'calm'; break;
      case 'call': this.facing = null; this.actUntil = t + 9 + r() * 9; this.look = 'worried'; break;
      case 'refuge': this.goal = new Vector3(Math.sign(this.position.x || 1) * (RAIL_X - 0.7), 0, this.position.z + (r() - 0.5) * 10); this.actUntil = t + 14; this.look = 'worried'; break;
      case 'tend': this.facing = new Vector3(); this.actUntil = t + 8 + r() * 7; this.look = 'worried'; this.shoutAt = t + 1; break;
      case 'grab': this.actUntil = t + 16 + r() * 14; this.look = 'alert'; this.shoutAt = t + r() * 2; this.stoop = this.bendFor = 0; this.seeks = false; break;
      case 'cheer': this.facing = scene.culprit; this.actUntil = t + 3.5 + r() * 3; this.look = 'alert'; this.shoutAt = t + 0.2; break;
      case 'mired': this.actUntil = t + 6 + r() * 7; this.look = 'worried'; this.shoutAt = t + 0.5 + r(); break;
      case 'cower': this.actUntil = t + 2.5 + r() * 3; this.look = 'brace'; break;
      case 'blaze': this.actUntil = t + 2.2 + 2 * r(); this.look = 'fear'; this.voice = 1; break;
    }
  }

  private damagedEnd(): 1 | -1 {
    const v = this.car, B = v.body, L = v.lattice, len = (a: number, b: number) => Math.hypot(B.x[a * 3] - B.x[b * 3], B.x[a * 3 + 1] - B.x[b * 3 + 1], B.x[a * 3 + 2] - B.x[b * 3 + 2]);
    // How much shorter each half has become.
    const node = (k: number) => 1 + 12 * k, mid = L.nz >> 1, r = L.rest;
    const lost = (a: number, b: number) => Math.abs(r[node(a) * 3 + 2] - r[node(b) * 3 + 2]) - len(node(a), node(b));
    return lost(L.nz - 1, mid) > lost(mid, 0) - 0.03 ? 1 : -1;
  }

  /** What to do next, given temper and what has already been done. */
  private next(ctx: GameContext, scene: Scene): void {
    const n = this.done++, T = this.brain.traits, r = ctx.random();
    // Money comes before anything that can wait.
    const M = scene.tricks.pellets?.hoard;
    if (this.act !== 'grab' && M && this.brain.injury < 0.5 && r < 0.8 && M.at.x * this.position.x > 0 && Math.abs(M.at.z - this.position.z) < 45) { this.begin(ctx, scene, 'grab'); return; }
    if (this.act === 'grab' && this.purse > 0 && scene.culprit) { this.begin(ctx, scene, 'cheer'); return; }
    // Someone who came along goes to the driver first, or once both have got away from the flames.
    const safe = !this.car.fire && !this.car.alight, scorched = !!this.mate && this.mate.char > 0 && !this.char;
    if (this.mate && T.nerve > 0.2 && ((n === 0 && safe) || (n === 1 && scorched))) this.begin(ctx, scene, 'tend');
    else if (n === 0) this.begin(ctx, scene, T.nerve < 0.2 || !safe ? 'refuge' : 'inspect');
    // Nobody who has just been on fire is short of something to say about it.
    else if ((this.char > 0 || this.daub.much > SMEARED) && scene.culprit && n === 1) this.begin(ctx, scene, 'rant');
    else if (scene.culprit && (n === 1 || r < 0.35) && T.nerve > 0.25) this.begin(ctx, scene, 'rant');
    else if (r < 0.45) this.begin(ctx, scene, 'call');
    else if (r < 0.7) this.begin(ctx, scene, 'film');
    else this.begin(ctx, scene, 'refuge');
  }

  /** Feet on oil, or running on snow or hailstones: the faster they go, the sooner they are flat on their back. Wet asphalt is safe. */
  private slips(ctx: GameContext, scene: Scene): boolean {
    const v = this.velocity, s = Math.hypot(v.x, v.z), p = this.position;
    if (s < 0.5 || ctx.time < this.surefooted) return false;
    const on = scene.tricks.slicks.find((q) => !q.glue && Math.hypot(q.at.x - p.x, q.at.z - p.z) < q.radius), oil = !!on, hold = slippery(this.car.weather, p.x);
    if (!oil && (s < 2.2 || hold > 0.75)) return false;
    this.surefooted = ctx.time + 0.4;
    if (ctx.random() > (oil ? 0.12 + 0.2 * s : 0.14 * (0.8 - hold) * s)) return false;
    this.surefooted = ctx.time + 9;
    if (on && on.hold < 0.2) this.smear(ctx, OIL, 0.5, true);
    this.knock(ctx, e.copy(v).multiplyScalar(1.15).setY(0.9), 0.25);
    return true;
  }
  private surefooted = 0;

  /** In glue. The first steps they still get out of it, then both shoes are stuck, and it takes them a while to tear themselves loose. */
  private sticks(ctx: GameContext, scene: Scene): boolean {
    const p = this.position, t = ctx.time;
    if (!scene.tricks.slicks.some((q) => q.glue && Math.hypot(q.at.x - p.x, q.at.z - p.z) < q.radius * 0.85)) return false;
    if (this.act === 'mired') {
      if (t > this.shoutAt) { const s = 0.5 + ctx.random() * 0.9; this.say(ctx, ctx.random() < 0.6 ? 'shout' : 'groan', s); this.voice = 1; this.quiet = t + s; this.shoutAt = this.quiet + 0.6 + ctx.random() * 1.6; this.look = this.quirk > 0.5 ? 'angry' : 'worried'; } else if (t > this.quiet) this.voice = 0;
      // One jerk too many, and down they go.
      if (t > this.actUntil - 0.1) { this.unstuck = t + 5 + 4 * ctx.random(); if (ctx.random() < 0.45) { this.knock(ctx, e.set(Math.sin(this.yaw) * 1.6, 0.5, Math.cos(this.yaw) * 1.6), 0.3); this.smear(ctx, GLUE, 0.6, true); } }
    } else if (t > this.unstuck && Math.hypot(this.velocity.x, this.velocity.z) > 0.3 && !this.burning) { this.unstuck = Infinity; this.begin(ctx, scene, 'mired'); this.velocity.set(0, 0, 0); ctx.events.emit('personGlued', { vehicle: this.car, position: this.position }); }
    return true;
  }
  private unstuck = 0;
  /** Bees are about their head until then: they run and beat the air like someone on fire. */
  private stungUntil = -1;

  /** Paint, juice or flour comes over them. Of two colours the thicker one shows. */
  smear(ctx: GameContext, color: number, much: number, wet: boolean): void {
    const d = this.daub, was = d.much;
    if (color !== d.color && much < was) return;
    d.much = Math.min(1, color === d.color ? was + much * 0.6 : much); d.color = color; d.wet = wet;
    if (was < SMEARED && d.much >= SMEARED) {
      ctx.events.emit('personDaubed', { vehicle: this.car, seat: this.place.index, position: this.position, color });
      if (this.conscious && !this.burning) this.shoutAt = Math.min(this.shoutAt, ctx.time + 0.35);
    }
  }

  /** Something blows up near by. */
  blown(ctx: GameContext, at: Vector3, power: number): void {
    if (this.state !== 'foot') return;
    const d = e.subVectors(this.position, at).setY(0).length();
    if (d < 7.5) this.knock(ctx, e.multiplyScalar((power * (1 - d / 9)) / (d || 1)).setY(2.2), 1);
  }

  /** It rains golf balls round their feet. */
  ducks(ctx: GameContext, scene: Scene): void {
    if (this.state !== 'foot' || this.act === 'cower' || this.act === 'blaze') return;
    this.begin(ctx, scene, 'cower'); this.say(ctx, this.brain.traits.nerve < 0.5 ? 'scream' : 'gasp', 0.6);
  }

  /** The player ran: people nearby shout and point. */
  alarm(ctx: GameContext, scene: Scene): void {
    if (this.state === 'foot' && this.act !== 'cower' && this.act !== 'blaze' && scene.culprit && this.brain.traits.nerve > 0.15) this.begin(ctx, scene, 'rant');
  }

  private onFoot(ctx: GameContext, scene: Scene, dt: number): void {
    const p = this.position, t = ctx.time, hurt = this.brain.injury > 0.35;
    if (this.struck(ctx, scene)) return;
    if (this.slips(ctx, scene)) return;
    const sticky = this.sticks(ctx, scene);
    if (scene.tricks.swarms.some((s) => s.amount > 0.2 && Math.hypot(s.at.x - p.x, s.at.z - p.z) < 2.2)) this.stungUntil = t + 1.4;
    const mad = this.burning || t < this.stungUntil;
    if (mad && this.act !== 'blaze') { this.begin(ctx, scene, 'blaze'); this.dodge = 0; }
    if (this.act === 'mired') this.dodge = 0;

    // Danger first: a car coming, or something falling.
    if (this.dodge <= 0) {
      const car = this.threat(ctx, p, 1.1, 1.5 + 0.8 * this.brain.traits.attention);
      if (car) {
        // Sideways out of its path, whichever way is shorter.
        const vx = car.velocity.x, vz = car.velocity.z, s = Math.hypot(vx, vz), side = Math.sign((p.x - car.position.x) * vz - (p.z - car.position.z) * vx) || 1;
        this.flee((side * vz) / s, (-side * vx) / s, 1.1);
        this.say(ctx, this.brain.traits.nerve < 0.5 ? 'scream' : 'gasp', 0.7);
      } else for (const f of scene.falling) {
        const x = p.x - f.land.x, z = p.z - f.land.z, s = Math.hypot(x, z);
        if (s > 4.5 || f.seconds > 1.6 || mad) continue;
        this.gazeStore.copy(f.at);
        if (this.brain.traits.nerve < 0.3 && s > 1.6) { if (this.act !== 'cower') { this.begin(ctx, scene, 'cower'); this.say(ctx, 'scream', 1); } } else { this.flee(x / (s || 1), z / (s || 1), 0.9); this.say(ctx, 'gasp', 0.4); }
        break;
      }
    } else this.dodge -= dt;
    if (this.burning && t > this.actUntil && this.dodge <= 0 && (t > this.lookAt)) {
      this.lookAt = t + 0.12;
      if (this.space(ctx, scene)) { this.goal = null; this.enter('douse'); return; }
    }

    let wantX = 0, wantZ = 0, face = this.yaw, top = hurt ? 0.62 : 1.35;
    this.gaze = null;
    if (this.dodge > 0) { wantX = this.dodgeX; wantZ = this.dodgeZ; top = hurt ? 2.4 : 4.4; this.look = 'fear'; this.voice = 0; } else if (mad) {
      top = hurt ? 3 : 4.1; this.look = 'fear';
      if (t > this.shoutAt) { const s = 0.7 + ctx.random() * 0.6; this.say(ctx, 'scream', s); this.shoutAt = t + s + 0.15 + ctx.random() * 0.4; this.quiet = t + s; }
      this.voice = t < this.quiet ? 1 : 0.4;
      if (!this.goal || this.blocked > 0.35 || Math.hypot(this.goal.x - p.x, this.goal.z - p.z) < 0.8) this.goal = this.anywhere(ctx, scene);
      const x = this.goal.x - p.x, z = this.goal.z - p.z, s = Math.hypot(x, z) || 1;
      wantX = x / s; wantZ = z / s;
    } else {
      if (t > this.actUntil) this.next(ctx, scene);
      if (this.act === 'refuge') top = hurt ? 0.62 : 2.7;
      if (this.act === 'tend') this.tend(ctx, hurt);
      if (this.act === 'grab') { top = hurt ? 1.1 : 2.6 + 1.1 * this.brain.traits.nerve; this.scoop(ctx, scene, dt); }
      if (this.goal) {
        const x = this.goal.x - p.x, z = this.goal.z - p.z, s = Math.hypot(x, z);
        if (s > 0.35 && this.blocked < 2.5) { wantX = x / s; wantZ = z / s; } else if (this.act === 'grab') this.goal = null; else { this.goal = null; if (this.act === 'refuge') this.actUntil = Math.min(this.actUntil, t + 1); else this.actUntil = Math.min(this.actUntil, t + 3 + 3 * this.quirk); }
      } else if (this.facing) { face = Math.atan2(this.facing.x - p.x, this.facing.z - p.z); this.gaze = this.facing; }
      if (this.act === 'rant' && t > this.shoutAt) {
        const s = 0.7 + ctx.random() * 1.3; this.voice = 1; this.say(ctx, 'shout', s); this.shoutAt = t + s + 0.3 + ctx.random() * 1.4; this.quiet = t + s;
      }
      if (this.act === 'rant' && t > this.quiet) this.voice = 0;
      if (this.act === 'call') { this.voice = Math.sin(t * 0.9 + this.quirk * 9) > 0 ? 0.35 : 0; face = this.yaw + Math.sin(t * 0.4 + this.quirk * 20) * 0.02; }
      if (this.act === 'cheer') { if (t > this.shoutAt) { const s = 0.6 + ctx.random() * 0.8; this.say(ctx, 'shout', s); this.voice = 1; this.quiet = t + s; this.shoutAt = this.quiet + 0.4 + ctx.random(); } else if (t > this.quiet) this.voice = 0; }
      // Do not walk out in front of a car. With money about, they look less far.
      if ((wantX || wantZ) && this.threat(ctx, e.set(p.x + wantX * 1.6, 0, p.z + wantZ * 1.6), 1.2, this.act === 'grab' ? 1.1 : 2.6)) { wantX = wantZ = 0; }
    }

    if (sticky) top *= 0.4;
    // Walk around cars: slide along whatever is in the way.
    if (wantX || wantZ) {
      // And keep clear of fire, unless already past caring.
      if (!mad) for (const f of scene.fires) {
        if (f.car === this.car) continue;
        const x = p.x + wantX * 0.8 - f.at.x, z = p.z + wantZ * 0.8 - f.at.z, s = Math.hypot(x, z) || 1, room = f.radius + 0.7;
        if (s > room || f.heat < 0.15 || wantX * x + wantZ * z > 0) continue;
        const way = Math.sign(-z * wantX + x * wantZ) || 1, k = 1.4 - s / room;
        wantX += (x / s) * k + (-z / s) * way * 0.8; wantZ += (z / s) * k + (x / s) * way * 0.8;
      }
      e.set(p.x + wantX * 0.75, 0.6, p.z + wantZ * 0.75);
      for (const b of scene.blocks) if (b.inside(e, 0.42, hit)) {
        const n = Math.hypot(hit.x, hit.z);
        if (n < 1e-4) continue;
        const nx = hit.x / n, nz = hit.z / n, into = wantX * nx + wantZ * nz;
        if (into >= 0) continue;
        let tx = wantX - nx * into, tz = wantZ - nz * into;
        const tl = Math.hypot(tx, tz);
        if (tl < 0.25 || b.byDoor) {
          // Head on, or up against an open door: take the way that leads out from the car.
          const s = Math.sign(-nz * (p.x - b.car.position.x) + nx * (p.z - b.car.position.z)) || 1; tx = -nz * s; tz = nx * s;
        } else { tx /= tl; tz /= tl; }
        wantX = tx + nx * 0.25; wantZ = tz + nz * 0.25;
      }
      const s = Math.hypot(wantX, wantZ); wantX /= s; wantZ /= s;
      face = Math.atan2(wantX, wantZ);
    }
    const speed = Math.hypot(this.velocity.x, this.velocity.z);
    const turn = angle(face - this.yaw), quick = this.dodge > 0 || mad, rate = quick ? 9 : 3.6;
    this.yaw += clamp(turn, -rate * dt, rate * dt);
    // People turn first, then set off.
    const go = wantX || wantZ ? top * clamp(1.25 - Math.abs(turn) * 0.8, quick ? 0.6 : 0.05, 1) : 0;
    const k = Math.min(1, dt * (quick ? 6 : 3.5)), now = speed + (go - speed) * k;
    this.velocity.set(Math.sin(this.yaw) * now, 0, Math.cos(this.yaw) * now);
    const bx = p.x, bz = p.z;
    p.addScaledVector(this.velocity, dt);
    for (const b of scene.blocks) if (b.inside(e.copy(p).setY(0.6), 0.27, hit)) { p.x += hit.x; p.z += hit.z; }
    for (const o of scene.standing) {
      const x = p.x - o.position.x, z = p.z - o.position.z, s = Math.hypot(x, z);
      if (o !== this && s < 0.55 && s > 1e-3) { p.x += (x / s) * (0.55 - s) * 0.5; p.z += (z / s) * (0.55 - s) * 0.5; }
    }
    const side = Math.sign(p.x) || 1; p.x = side * clamp(Math.abs(p.x), 0.6, RAIL_X - 0.42);
    p.y = groundHeight(p.x, p.z);
    if (go > 0.3 && Math.hypot(p.x - bx, p.z - bz) < go * dt * 0.25) this.blocked += dt; else this.blocked = Math.max(0, this.blocked - dt);
    this.gait = now < 0.18 ? 'stand' : hurt && now < 1 ? 'limp' : now < 1.9 ? 'walk' : now < 3.1 ? 'jog' : now < 4 ? 'run' : 'sprint';
  }
  private quiet = 0;
  private lookAt = 0;

  /** Somewhere to run to without a thought: a few metres off, rather away from cars, turning wildly. */
  private anywhere(ctx: GameContext, scene: Scene): Vector3 {
    const p = this.position, best = new Vector3(); let top = -Infinity;
    this.blocked = 0;
    for (let i = 0; i < 7; i++) {
      const a = this.yaw + (ctx.random() - 0.5) * 3.4, s = 3 + ctx.random() * 3.5, x = (Math.sign(p.x) || 1) * clamp(Math.abs(p.x + Math.sin(a) * s), 1.4, RAIL_X - 1), z = p.z + Math.cos(a) * s;
      let worth = ctx.random() + Math.min(1, Math.hypot(x - p.x, z - p.z) / 3);
      for (const b of scene.blocks) for (const k of [0.35, 0.7, 1]) if (b.inside(e.set(p.x + (x - p.x) * k, 0.6, p.z + (z - p.z) * k), 0.7, hit)) worth -= 1;
      for (const f of scene.fires) if (Math.hypot(f.at.x - x, f.at.z - z) < f.radius + 1) worth -= 1;
      if (worth > top) { top = worth; best.set(x, 0, z); }
    }
    return best;
  }

  /** To the one they came with: beside them when they are out, at their door when they are not. */
  private tend(ctx: GameContext, hurt: boolean): void {
    const m = this.mate!, v = this.car, p = this.position, to = this.facing!;
    const inside = m.inCar || m.state === 'exit';
    if (inside) v.toWorld(m.place.side * (v.spec.width / 2 - 0.2), 1.1, m.place.seat[2], to); else to.copy(m.position).setY(m.position.y + (m.state === 'fallen' || m.state === 'rise' ? 0.3 : 1.45));
    const x = p.x - to.x, z = p.z - to.z, s = Math.hypot(x, z), room = inside ? 0.95 : m.burning ? 2.6 : 0.85;
    if (s < room + 0.35 || this.blocked > 2.4) this.goal = null;
    else if (inside) (this.goal ??= new Vector3()).copy(v.toWorld(m.place.side * (v.spec.width / 2 + 0.65), 0, m.place.seat[2] - 0.25, e)).setY(0);
    else (this.goal ??= new Vector3()).set(to.x + (x / s) * room, 0, to.z + (z / s) * room);
    if (ctx.time < this.shoutAt) { if (ctx.time > this.quiet) this.voice = 0; return; }
    // Talks to them, or calls out when no answer comes.
    const loud = !m.conscious || m.state === 'fallen';
    this.quiet = ctx.time + 0.6 + ctx.random(); this.shoutAt = this.quiet + 0.8 + 2 * ctx.random(); this.voice = loud ? 0.9 : 0.45;
    if (loud && !hurt) this.say(ctx, 'shout', this.quiet - ctx.time);
  }

  /** Notes they have got hold of so far. */
  purse = 0;
  /** How far down they are bent to pick something up, 0..1. */
  stoop = 0;
  private bendFor = 0; private seeks = false; private got = false;
  private readonly note = new Vector3();

  /** From one banknote to the next: run there, bend down, snatch what lies about, look for more. */
  private scoop(ctx: GameContext, scene: Scene, dt: number): void {
    const p = this.position, P = scene.tricks.pellets!, t = ctx.time;
    if (this.bendFor > 0) {
      this.bendFor -= dt; this.stoop = Math.min(1, this.stoop + dt * 5); this.gaze = this.note; this.goal = null;
      if (!this.got && this.bendFor < 0.35) {
        this.got = true;
        const n = P.take(this.note, 0.75, 5);
        if (n) { this.purse += n; ctx.events.emit('cashGrabbed', { vehicle: this.car, position: p, count: n }); }
      }
      return;
    }
    this.stoop = Math.max(0, this.stoop - dt * 6);
    if (t > this.lookAt) {
      this.lookAt = t + 0.35;
      this.seeks = P.note(p, this.quirk, this.note);
      if (!this.seeks) { this.actUntil = Math.min(this.actUntil, t + 0.6); this.goal = null; return; }
    }
    if (!this.seeks) return;
    this.gaze = this.note;
    const far = Math.hypot(this.note.x - p.x, this.note.z - p.z);
    if (far < 0.75) { this.bendFor = 0.75 + 0.35 * this.quirk; this.got = false; this.goal = null; return; }
    (this.goal ??= new Vector3()).set(this.note.x, 0, this.note.z);
    if (this.blocked > 1.2) { this.blocked = 0; this.seeks = false; this.lookAt = t + 0.5; this.goal = null; }
    if (t > this.shoutAt) { this.shoutAt = t + 3 + 5 * ctx.random(); this.say(ctx, this.quirk > 0.5 ? 'gasp' : 'shout', 0.7); }
  }

  private flee(x: number, z: number, seconds: number): void { this.dodge = seconds; this.dodgeX = x; this.dodgeZ = z; this.goal = null; }

  /** The car that will come within `room` metres of a point in the next `seconds`, if any. */
  private threat(ctx: GameContext, at: Vector3, room: number, seconds: number): Vehicle | null {
    for (const o of ctx.vehicles) {
      const s2 = o.velocity.x ** 2 + o.velocity.z ** 2;
      if (s2 < 9 || (o === this.car && this.state !== 'foot')) continue;
      const x = at.x - o.position.x, z = at.z - o.position.z, t = (x * o.velocity.x + z * o.velocity.z) / s2, s = Math.sqrt(s2);
      if (t < -0.05 || (t * s - o.spec.length / 2) / s > seconds) continue;
      if (Math.abs(x * o.velocity.z - z * o.velocity.x) / s < room + o.spec.width / 2 - 0.25) return o;
    }
    return null;
  }

  /** Being hit by a car or a thrown thing takes the legs away. */
  private struck(ctx: GameContext, scene: Scene): boolean {
    const p = this.position;
    for (const b of scene.blocks) {
      const v = b.velocity, rel = Math.hypot(v.x - this.velocity.x, v.z - this.velocity.z);
      if (rel < 2.4 || !b.inside(e.copy(p).setY(0.6), 0.2, hit)) continue;
      this.knock(ctx, d.set(v.x * 0.95, 1 + rel * 0.13, v.z * 0.95), 0.55); return true;
    }
    for (const i of ctx.items) if (!i.aboard) {
      const v = i.velocity, s = v.length();
      if (s < 3.5 || Math.hypot(i.position.x - p.x, i.position.z - p.z) > 0.24 + i.def.size || i.position.y > p.y + 1.8) continue;
      this.knock(ctx, d.copy(v).multiplyScalar((1.6 * i.def.mass) / (i.def.mass + 45)), clamp(i.position.y - p.y, 0.3, 1.6)); return true;
    }
    return false;
  }

  private knock(ctx: GameContext, velocity: Vector3, height: number): void {
    const s = velocity.length();
    this.brain.injury = Math.min(1, this.brain.injury + Math.max(0, s - 2.5) / 11);
    this.ragdoll = new Ragdoll(this.position, this.yaw, velocity, height, ctx.random);
    this.ragdoll.rub = 0.7 * slippery(this.car.weather, this.position.x);
    this.voice = 0; this.dodge = 0; this.velocity.set(0, 0, 0); this.gait = 'stand';
    this.say(ctx, 'scream', 0.6);
    this.enter('fallen');
  }

  private lying(ctx: GameContext, scene: Scene, dt: number): void {
    const r = this.ragdoll!;
    if (r.still < 1.2 || r.age < 1) {
      near.length = 0;
      let own: Block | null = this.cabin;
      for (const b of scene.blocks) if (b.car.position.distanceToSquared(r.hips) < 81) { if (b.car !== this.car) near.push(b); else own ??= b; }
      near.push(...scene.walls);
      r.step(dt, near, own);
      if (this.brain.thrown) this.fly(ctx, dt);
    }
    else if (scene.blocks.some((b) => b.velocity.lengthSq() > 4 && b.car.position.distanceToSquared(r.hips) < 25)) r.still = 0;
    else r.still += dt;
    this.look = this.brain.thrown && r.landed < 0 ? 'fear' : this.conscious ? 'pain' : 'out';
    this.settle();
    if (this.burning) return; // the road smothers it; they stay down until it has
    if (r.landed < 0 || !this.conscious || r.still < 1 + 3 * this.brain.injury || r.age > 200) return;
    // Head ahead when face down, behind when face up: that is how the captured people got up.
    d.subVectors(r.p[1], r.p[0]); this.riseUp = r.faceUp; if (r.faceUp) d.negate();
    this.yaw = Math.atan2(d.x, d.z);
    this.done = Math.max(this.done, 1); this.look = 'pain'; this.say(ctx, 'groan', 1);
    this.riseTime = (r.faceUp ? 5.6 : 4.4) + 2 * this.brain.injury;
    this.enter('rise');
  }
}
