import { Color, Matrix4, Vector3 } from 'three';
import { weatherOf, type Weather } from '../core/weather';
import { DRY, footing, type Footing } from '../physics/footing';
import type { SoftBody } from '../physics/softbody';
import { H } from '../physics/world';
import { buildVehicleBody, latticeFor, nodeIndex, NX, type Lattice } from './lattice';
import { makeParts, type Part } from './parts';
import { deform } from './bend';
import type { Axle, VehicleSpec } from './spec';

/** What a driver can do. The driver module writes this; the vehicle reads it. */
export interface VehicleControls {
  /** 0..1, below 0 backs up */ throttle: number;
  /** 0..1, 1 is a panic stop */ brake: number;
  /** Road-wheel angle in radians, positive turns left */ steer: number;
  hazards: boolean;
  horn: boolean;
  /** Locks the rear wheels. */
  handbrake?: boolean;
  /** Driver's door: 0 shut, 1 wide open. Does nothing while the door is jammed. */
  door: number;
  /** The same for the doors of the passengers: front right, rear left, rear right. */
  readonly doors: [number, number, number];
}

export interface Wheel {
  /** Rest position of the hub in the car's frame. */
  x: number; y: number; z: number;
  steered: boolean;
  attached: boolean;
  /** Rolling angle, radians. */
  spin: number;
  spinRate: number;
  /** Suspension squash relative to rest, metres. */
  comp: number;
  /** Sliding speed at the contact patch, m/s. 0 when gripping. */
  slip: number;
  /** Height of the tyre above the road, and how fast it is changing: something is under it, or the car is in the air. */
  rise: number;
  riseV: number;
  /** Grip left on what it rolls over, 1 on clean road. Set by `Tricks` where oil lies. */
  hold: number;
  /** 0 full of air .. 1 flat. */
  flat: number;
  /** How hard crumpled metal holds it, 0 free .. 1 stuck. */
  jam: number;
  /** Glue on the tread, 0 none .. 1 dripping with it. */
  tack: number;
  /** World position of the hub. */
  readonly pos: Vector3;
  nodes: number[];
  weights: number[];
  offset: [number, number, number];
  /** Weight it carries at rest, N. */
  load: number;
  /** How much stiffer its tyre and heavier its hub is than on a car. */
  heft: number;
  /** Two tyres side by side. */
  twin: boolean;
  /** What the road is like under it. */
  readonly road: Footing;
}

/** Panes that can crack and shatter. Values are bits in Vehicle.brokenGlass / crackedGlass. */
export const Glass = { windshield: 1, rear: 2, left: 4, right: 8 } as const;
export type GlassPane = keyof typeof Glass;

export interface Dent { x: number; y: number; z: number; radius: number; depth: number; dx: number; dy: number; dz: number }

export interface Splat { x: number; y: number; z: number; radius: number; color: number; wet: number }

export const MAX_DENTS = 12;
export const MAX_SPLATS = 6;
/** Matrix, velocity, acceleration, speed and pedals. Six numbers a wheel come after them. */
const FRAME = 26;
/** A car's looks at one moment. */
export interface VehicleFrame {
  f: Float32Array | Float64Array;
  /** Node places, or null while the body is still rigid and the matrix says it all. */
  nodes: Float32Array | Float64Array | null;
  dents: Dent[]; depth: number;
  cracked: number; broken: number; lamps: number; damage: number; flags: number; off: boolean[];
  splats: Splat[]; hit: Vector3; hole: number; fire: number; soot: number; door: number;
  /** Panels in the order of PARTS, or null while every one sits where it belongs. */
  parts: { state: Part['state']; angle: number; buckle: number; pivot: Vector3; axis: Vector3 }[] | null;
}
/** What a tyre meets on the road: half its width, its spring (N/m) until it bottoms out on the rim, grip on what it climbs, most force (N). */
const TREAD = 0.1, TYRE = 240000, RIM = 1100000, BITE = 1.1, BLOW = 75000;
/** A torn-off panel folds flat under a wheel instead of carrying the car, N. */
const SHEET = 6000;
/** Wheel, hub and brake, kg. */
const UNSPRUNG = 34;
/** Past this speed, m/s, a strong engine runs out of breath: it delivers the same power, not the same push. */
const FULL = 17;
/** What one wheel of a car carries, N. Bigger wheels are built for their share. */
const CAR_LOAD = 4000;
/** Room for what an object may do within a step that nobody saw coming, metres. */
const NEAR = 0.4;
const SAG = 0.075, DAMPER = 4200, GRIP = 0.95, GRAVITY = 9.81;
/** On a road with less hold than this, against the dry, wheels lock far from full braking and engines spin them. */
const SLICK = 0.9;
const FAIR = weatherOf('clear');

/** How far a car sinks onto a flat tyre, metres, and what dragging it along costs, as a share of its load. */
const SINK = 0.07, DRAG_FLAT = 0.11;
/** What it takes to pull a tyre full of glue along, as a share of its load, and how much better that tyre holds. */
const TACK = 1.25, TACK_HOLD = 0.7;

/** Steering the player's hands do not show, radians at the wheels. */
const SLACK = 0.002;

export class Vehicle {
  readonly spec: VehicleSpec;
  readonly lattice: Lattice;
  readonly body: SoftBody;
  readonly color: Color;
  /** Row in the shared node texture. */
  slot = -1;

  readonly controls: VehicleControls = { throttle: 0, brake: 0, steer: 0, hazards: false, horn: false, door: 0, doors: [0, 0, 0] };
  readonly wheels: Wheel[];

  /** Pose of the undamaged frame, refreshed every step in every mode. */
  readonly matrix = new Matrix4();
  readonly position = new Vector3();
  readonly velocity = new Vector3();
  readonly forward = new Vector3(0, 0, 1);
  readonly up = new Vector3(0, 1, 0);
  /** How far the steering wheel and the hands on it are seen turned: `controls.steer`, but calm in the player's car. */
  helm = 0;
  private grasp = 0;
  /** Felt acceleration (smoothed), world space. Drives how occupants are thrown about. */
  readonly accel = new Vector3();
  speed = 0;

  engineAlive = true;
  /** 0 pristine .. 1 wreck. */
  damage = 0;
  /** True from the first real impact on. */
  crashed = false;
  crackedGlass = 0;
  brokenGlass = 0;
  /** Bits: 1 front left, 2 front right, 4 rear left, 8 rear right. */
  brokenLamps = 0;
  dents: Dent[] = [];
  /** Where the windscreen was struck (rest frame) and the size of the hole, metres. */
  readonly glassHit = new Vector3();
  glassHole = 0;
  /** Paint, juice or flour on the body: rest-frame metres, hex colour, wet 1 .. dry 0. At most MAX_SPLATS. */
  splats: Splat[] = [];
  /** How much something stuck in the windscreen or lying across it hides from the driver, counted like splashes. Written by `Boarding`. */
  veil = 0;
  /** Doors, lids, bumpers and so on, in the order of PARTS. */
  readonly parts: Part[];
  /** Seconds until a holed radiator stops the engine. Infinity while it is whole. */
  leak = Infinity;
  /** Size of the engine fire, 0..1. */
  fire = 0;
  /** Burning petrol on the body, 0..1. Set by `Burning` each step. */
  alight = 0;
  /** 0 clean .. 1 burnt out. */
  soot = 0;
  /** Road film, 0..1. Looks only. */
  dirt = 0;
  plate = 0;
  /** Newer cars have airbags; older ones, which also look it, do not. */
  airbags = true;
  /** The driver's door cannot be opened from inside. */
  doorJammed = false;
  /** Who has the wheel. DriverBrain writes `controls` only for 'traffic'. */
  pilot: 'traffic' | 'player' | 'police' = 'traffic';
  /** Only police cars have this. `siren`: 0 off, 1 slow wail, 2 fast yelp for when they are close. */
  police?: { lights: boolean; siren: 0 | 1 | 2 };
  /** How much stronger the engine is than the everyday one of `spec.power`. */
  tune = 1;
  /** How well its tyres hold, against everyday ones. */
  grip = 1;
  /** The weather it drives in. The same object for every car in the game. */
  weather: Readonly<Weather> = FAIR;
  /** How well the road holds its tyres right now, against a dry one. */
  footing = 1;
  /** What pulls this trailer, and the trailer or load that hangs on this one. Written by `rig.ts`. */
  tug: Vehicle | null = null;
  tows: Vehicle | null = null;
  /** Lane bookkeeping, owned by traffic. */
  lane = 0;
  dir: 1 | -1 = 1;

  private yaw = 0;
  /** How many times its own weight the engine has to move. */
  private push = 1;
  private yawRate = 0;
  private pitch = 0;
  private pitchV = 0;
  private roll = 0;
  private rollV = 0;
  private r = new Float64Array(9);
  private prevVel = new Vector3();
  private sub = 0;
  private restBasis: number[][];
  private yLow: number;
  private lift: number;
  /** Mass one wheel has to move, kg. */
  private share: number;

  constructor(spec: VehicleSpec, color: number) {
    this.spec = spec;
    this.lattice = latticeFor(spec);
    this.body = buildVehicleBody(spec, this);
    this.body.applyForces = (h) => this.softForces(h);
    this.color = new Color(color);
    this.parts = makeParts(spec);
    this.grip = spec.grip ?? 1;
    // Without a door beside the driver, the only way out is through the glass.
    this.doorJammed = !this.parts.some((p) => p.name === 'doorFL' && p.mount);
    const axles: readonly Axle[] = spec.axles ?? [{ z: spec.frontAxle, steered: true }, { z: spec.rearAxle }];
    this.share = spec.mass / Math.max(4, axles.length * 2);
    this.mix = new Float64Array(FRAME + axles.length * 12);
    const rest = this.lattice.rest;
    this.yLow = rest[1];
    // Tyre forces act at the road, below the floor nodes. Pulling back on the row above fakes the lever arm.
    this.lift = Math.min(1.5, this.yLow / (rest[nodeIndex(0, 1, 2) * 3 + 1] - this.yLow));
    this.restBasis = this.basis(rest);
    // Share the weight between the axles by where the mass sits, so the car stands level.
    let mz = 0;
    for (let q = 0; q < this.body.n; q++) mz += (rest[q * 3 + 2] * this.lattice.mass[q]) / spec.mass;
    // A trailer leans on its hitch instead of a front axle.
    const front = (mz - spec.rearAxle) / (spec.frontAxle - spec.rearAxle), behind = axles.filter((a) => !a.steered).length;
    this.wheels = axles.flatMap((a) => [1, -1].map((side) => ({ a, side }))).map(({ a, side }) => {
      const { z } = a, track = (a.steered && spec.front ? spec.front.of : spec).width / 2 - (a.twin ? 0.31 : spec.truck ? 0.19 : 0.13);
      const S = this.lattice.stations;
      let k = 0;
      while (k < S.length - 2 && z > S[k + 1]) k++;
      const f = (z - S[k]) / (S[k + 1] - S[k]);
      const edge = side > 0 ? NX - 1 : 0, next = side > 0 ? NX - 2 : 1;
      const nodes = [nodeIndex(edge, 0, k), nodeIndex(edge, 0, k + 1), nodeIndex(next, 0, k), nodeIndex(next, 0, k + 1)];
      const weights = [0.8 * (1 - f), 0.8 * f, 0.2 * (1 - f), 0.2 * f];
      const c = [0, 0, 0];
      nodes.forEach((q, i) => { for (let a = 0; a < 3; a++) c[a] += rest[q * 3 + a] * weights[i]; });
      const x = side * track, y = spec.wheelRadius, load = (spec.mass * GRAVITY * (a.steered ? front : (1 - front) / behind)) / 2;
      return {
        x, y, z, steered: !!a.steered, attached: true, spin: Math.random() * 6, spinRate: 0, comp: 0, slip: 0, rise: 0, riseV: 0, hold: 1, flat: 0, jam: 0, tack: 0,
        load, heft: spec.axles ? Math.max(1, load / CAR_LOAD) : 1, twin: !!a.twin, road: { ...DRY },
        pos: new Vector3(), nodes, weights, offset: [x - c[0], y - c[1], z - c[2]] as [number, number, number],
      };
    });
    this.leans = spec.mass * GRAVITY - this.wheels.reduce((a, w) => a + w.load, 0);
  }

  /** Puts the car on the road, moving forward. */
  place(x: number, z: number, yaw: number, speed: number): void {
    this.position.set(x, 0, z);
    this.yaw = yaw;
    this.velocity.set(Math.sin(yaw) * speed, 0, Math.cos(yaw) * speed);
    this.prevVel.copy(this.velocity);
    this.speed = speed;
    this.body.mode = 'driven';
    this.writePose();
    for (let t = this.tows; t; t = t.tows) {
      t.yaw = yaw; t.velocity.copy(this.velocity); t.prevVel.copy(this.velocity); t.body.mode = 'driven';
      t.trail(0);
    }
  }

  /** Lifts a car just placed to a height, such as that of the bridge. Only for `ctx.extras`: physics knows nothing up there. */
  raise(y: number): void {
    const { x } = this.body;
    for (let i = 1; i < this.body.n * 3; i += 3) x[i] += y;
    this.position.y = y; this.writeMatrix();
    for (const w of this.wheels) this.hub(w, w.pos);
  }

  /** Weight that this trailer or load rests on the hitch in front of it, N. */
  leans: number;
  /** Puts weight on this one's hitch, N. A trailer passes part of it on. Negative takes it off again. */
  carry(load: number): void {
    const s = this.spec, front = (load * (s.hitch![2] - s.rearAxle)) / (s.frontAxle - s.rearAxle), behind = this.wheels.filter((w) => !w.steered).length;
    for (const w of this.wheels) w.load += w.steered ? front / 2 : (load - front) / behind;
    if (s.crewless) { this.leans += front; this.tug?.carry(front); }
  }

  /** Rolls along behind what pulls it: the hitch leads, the wheels follow without sliding sideways. A load just goes where its trailer goes. */
  private trail(dt: number): void {
    const by = this.tug!, s = this.spec, c = s.coupling!, h = by.spec.hitch!, p = by.toWorld(h[0], h[1], h[2], tmp), before = tmp2.copy(this.position), was = this.yaw;
    if (this.wheels.length) {
      const back = s.rearAxle, ax = before.x + Math.sin(was) * back, az = before.z + Math.cos(was) * back;
      if (dt) this.yaw = Math.atan2(p.x - ax, p.z - az);
    } else this.yaw = by.yaw;
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw);
    this.position.set(p.x - sy * c[2], 0, p.z - cy * c[2]);
    if (dt) {
      let turn = this.yaw - was; turn -= 2 * Math.PI * Math.round(turn / (2 * Math.PI));
      this.yawRate = turn / dt;
      this.velocity.subVectors(this.position, before).divideScalar(dt);
    }
    this.speed = Math.hypot(this.velocity.x, this.velocity.z);
    const roll = by.roll * 0.5, sway = (this.velocity.x * sy + this.velocity.z * cy) / s.wheelRadius;
    this.pitch = 0; this.roll = this.wheels.length ? roll : by.roll;
    for (const w of this.wheels) w.spinRate = sway;
    this.writePose();
  }

  /** Stands the car somewhere else, bent as it is and tilted as it lies. For a cut while nobody is looking. */
  shift(x: number, z: number, yaw: number): void {
    if (this.driven) { this.place(x, z, yaw, 0); return; }
    const { body } = this, p = this.position.clone(), a = yaw - Math.atan2(this.forward.x, this.forward.z), s = Math.sin(a), c = Math.cos(a);
    for (let i = 0; i < body.n * 3; i += 3) {
      const dx = body.x[i] - p.x, dz = body.x[i + 2] - p.z;
      body.x[i] = body.xp[i] = x + dx * c + dz * s; body.x[i + 2] = body.xp[i + 2] = z - dx * s + dz * c; body.xp[i + 1] = body.x[i + 1];
    }
    body.v.fill(0); body.wake();
    this.velocity.set(0, 0, 0); this.prevVel.set(0, 0, 0); this.speed = 0;
    for (const w of this.wheels) w.spinRate = 0;
    this.readFrame();
  }

  /** The hardest its tyres could speed it up, slow it down or turn it right now, m/s². */
  get holds(): number { return GRAVITY * GRIP * this.grip * this.footing; }
  /** The road is wet, icy or white under it. */
  get slick(): boolean { return this.footing < SLICK; }

  get driven(): boolean { return this.body.mode === 'driven'; }

  /** World position of a point given in the car's rest frame (rigid part only). */
  toWorld(x: number, y: number, z: number, out = new Vector3()): Vector3 {
    return out.set(x, y, z).applyMatrix4(this.matrix);
  }

  toLocal(p: Vector3, out = new Vector3()): Vector3 {
    const e = this.matrix.elements;
    const x = p.x - e[12], y = p.y - e[13], z = p.z - e[14];
    return out.set(x * e[0] + y * e[1] + z * e[2], x * e[4] + y * e[5] + z * e[6], x * e[8] + y * e[9] + z * e[10]);
  }

  /** World position of a point of the undamaged car after the body has bent. */
  deform(x: number, y: number, z: number, out = new Vector3()): Vector3 { return deform(this, x, y, z, out); }

  addDent(d: Dent): void {
    // A second blow in the same place deepens the dent; it does not stack another one on top.
    for (const o of this.dents) {
      if (Math.hypot(o.x - d.x, o.y - d.y, o.z - d.z) > 0.5 * Math.max(o.radius, d.radius)) continue;
      o.depth = Math.max(o.depth, Math.min(0.42, Math.hypot(o.depth, d.depth * 0.7)), d.depth);
      o.radius = Math.max(o.radius, d.radius);
      return;
    }
    if (this.dents.length >= MAX_DENTS) {
      // Fold a new dent into the closest old one instead of dropping it.
      let best = 0, bd = Infinity;
      this.dents.forEach((o, i) => { const q = Math.hypot(o.x - d.x, o.y - d.y, o.z - d.z); if (q < bd) { bd = q; best = i; } });
      this.dents[best].depth = Math.min(0.3, this.dents[best].depth + d.depth * 0.5);
      return;
    }
    this.dents.push(d);
  }

  /**
   * Copies everything about the car that shows, for the instant replay. Anything new that is drawn
   * and changes over time belongs here and in `restore`. `before` is the last copy, to share what stood still.
   * `exact` keeps full precision, for handing the car back to the solver.
   */
  snapshot(before?: VehicleFrame, exact = false): VehicleFrame {
    const c = this.controls, size = this.mix.length, f = exact ? new Float64Array(size) : new Float32Array(size), m = this.matrix.elements, { x } = this.body;
    f.set(m); this.velocity.toArray(f, 16); this.accel.toArray(f, 19);
    f.set([this.speed, c.throttle, c.brake, c.steer], 22);
    this.wheels.forEach((w, i) => f.set([w.pos.x, w.pos.y, w.pos.z, w.spin, w.spinRate, w.slip], FRAME + i * 6));
    const depth = this.dents.reduce((s, d) => s + d.depth + d.radius, 0);
    const still = before && this.body.mode === 'asleep' && before.nodes && before.nodes[0] === Math.fround(x[0]) && before.nodes[1] === Math.fround(x[1]);
    return {
      f, nodes: this.driven ? null : still ? before.nodes : exact ? x.slice() : Float32Array.from(x),
      dents: before && before.dents.length === this.dents.length && before.depth === depth ? before.dents : this.dents.map((d) => ({ ...d })), depth,
      cracked: this.crackedGlass, broken: this.brokenGlass, lamps: this.brokenLamps, damage: this.damage,
      flags: +this.crashed | (+this.engineAlive << 1) | (+c.hazards << 2) | (+c.horn << 3), off: this.wheels.map((w) => !w.attached),
      splats: this.splats.map((q) => ({ ...q })), hit: this.glassHit.clone(), hole: this.glassHole, fire: this.fire, soot: this.soot, door: c.door,
      parts: !exact && this.parts.every((p) => p.state === 'fixed' && !p.angle && !p.buckle) ? null
        : this.parts.map((p) => ({ state: p.state, angle: p.angle, buckle: p.buckle, pivot: p.pivot.clone(), axis: p.axis.clone() })),
    };
  }

  /** Shows the car as it was between two copies, `k` 0..1. For drawing only: the solver's own state is not touched. */
  restore(a: VehicleFrame, b: VehicleFrame, k: number): void {
    const f = this.mix, c = this.controls, { x, rest, n } = this.body, near = k < 0.5 ? a : b;
    for (let i = 0; i < f.length; i++) f[i] = a.f[i] + (b.f[i] - a.f[i]) * k;
    this.matrix.fromArray(f); this.position.set(f[12], f[13], f[14]);
    this.up.set(f[4], f[5], f[6]); this.forward.set(f[8], f[9], f[10]);
    this.velocity.fromArray(f, 16); this.accel.fromArray(f, 19);
    [this.speed, c.throttle, c.brake, c.steer] = [f[22], f[23], f[24], f[25]];
    this.wheels.forEach((w, i) => { const o = FRAME + i * 6; w.pos.fromArray(f, o); w.spin = f[o + 3]; w.spinRate = f[o + 4]; w.slip = f[o + 5]; w.attached = !near.off[i]; });
    if (a.nodes && b.nodes) for (let i = 0; i < x.length; i++) x[i] = a.nodes[i] + (b.nodes[i] - a.nodes[i]) * k;
    else if (near.nodes) x.set(near.nodes);
    else for (let i = 0; i < n * 3; i += 3) for (let r = 0; r < 3; r++) x[i + r] = f[r] * rest[i] + f[4 + r] * rest[i + 1] + f[8 + r] * rest[i + 2] + f[12 + r];
    this.dents = near.dents; this.damage = near.damage;
    this.crackedGlass = near.cracked; this.brokenGlass = near.broken; this.brokenLamps = near.lamps;
    this.crashed = !!(near.flags & 1); this.engineAlive = !!(near.flags & 2); c.hazards = !!(near.flags & 4); c.horn = !!(near.flags & 8);
    this.splats = near.splats; this.glassHit.copy(near.hit); this.glassHole = near.hole; c.door = near.door;
    this.fire = a.fire + (b.fire - a.fire) * k; this.soot = a.soot + (b.soot - a.soot) * k;
    this.parts.forEach((p, i) => {
      const q = near.parts?.[i], u = a.parts?.[i], w = b.parts?.[i];
      p.state = q?.state ?? 'fixed'; p.angle = q?.angle ?? 0; p.buckle = q?.buckle ?? 0;
      if (q) { p.pivot.copy(q.pivot); p.axis.copy(q.axis); }
      if (u && w && u.state === w.state) { p.pivot.lerpVectors(u.pivot, w.pivot, k); p.angle = u.angle + (w.angle - u.angle) * k; }
    });
  }
  private mix: Float64Array;

  /**
   * Turns the car and the way it is going, all at once, by an angle to the left. The road is straight for physics;
   * where it is drawn in a bend, this is what it does to someone who does not steer along.
   */
  swing(angle: number): void {
    const s = Math.sin(angle), c = Math.cos(angle), v = this.velocity, p = this.position;
    const turn = (a: Float32Array | Float64Array | number[], i: number, x0: number, z0: number) => {
      const x = a[i] - x0, z = a[i + 2] - z0;
      a[i] = x0 + x * c + z * s; a[i + 2] = z0 - x * s + z * c;
    };
    for (const a of [v, this.prevVel]) a.set(a.x * c + a.z * s, a.y, -a.x * s + a.z * c);
    if (this.driven) { this.yaw += angle; return; }
    if (this.body.mode === 'asleep') return;
    for (let i = 0; i < this.body.n * 3; i += 3) { turn(this.body.x, i, p.x, p.z); turn(this.body.v, i, 0, 0); }
  }

  /** Runs before the physics step. Moves the car while nothing has touched it. */
  preStep(dt: number): void {
    this.tread();
    const by = this.tug;
    // Once one of them has been hit, all that hang together are left to the solver.
    if (this.driven && ((by && !by.driven) || (this.tows && !this.tows.driven))) this.body.mode = 'soft';
    if (by) {
      // One wire runs through: brakes and lamps do what those in front do.
      const c = this.controls, b = by.controls;
      c.brake = b.brake; c.hazards = b.hazards;
    }
    if (this.driven) { if (by) this.trail(dt); else this.drive(dt); }
    else if (this.body.mode === 'asleep' && this.engineAlive && Math.abs(this.controls.throttle) > 0.1) this.body.wake();
  }

  /** Looks at what the road is like under each wheel. */
  private tread(): void {
    const e = this.matrix.elements;
    let sum = 0;
    for (const w of this.wheels) sum += footing(this.weather, w.x * e[0] + w.z * e[8] + e[12], this.speed, w.road).hold;
    this.footing = this.wheels.length ? sum / this.wheels.length : 1;
  }

  /** Runs after the physics step. */
  postStep(dt: number): void {
    // Hands seen from the driver's seat make no twitchy little corrections: small ones are not shown, the rest smoothly.
    // At speed the wheels are moved harder than a person would, to keep the car from swinging. That is toned down too.
    if (this.pilot === 'player') {
      const s = this.controls.steer * (1 - 0.6 * Math.max(0, Math.min(1, (this.speed - 4) / 12))), d = s - this.grasp;
      if (Math.abs(d) > SLACK) this.grasp = s - Math.sign(d) * SLACK;
      this.helm += (this.grasp - this.helm) * (1 - Math.exp(-dt / 0.12));
    } else this.helm = this.grasp = this.controls.steer;
    if (!this.driven) {
      this.readFrame();
      this.velocity.set(0, 0, 0);
      for (const q of this.lattice.frameNodes) {
        this.velocity.x += this.body.v[q * 3] / 8;
        this.velocity.y += this.body.v[q * 3 + 1] / 8;
        this.velocity.z += this.body.v[q * 3 + 2] / 8;
      }
      this.speed = this.velocity.length();
      this.damage = Math.min(1, this.body.crushEnergy / (this.spec.mass * 220));
    }
    const k = Math.min(1, dt * 25);
    this.accel.x += ((this.velocity.x - this.prevVel.x) / dt - this.accel.x) * k;
    this.accel.y += ((this.velocity.y - this.prevVel.y) / dt - this.accel.y) * k;
    this.accel.z += ((this.velocity.z - this.prevVel.z) / dt - this.accel.z) * k;
    this.prevVel.copy(this.velocity);
    for (const w of this.wheels) {
      w.spin += w.spinRate * dt;
      if (!w.attached) continue;
      this.hub(w, w.pos);
      // Springs only droop so far once the body is lifted off the road.
      if (!this.driven) w.pos.y += Math.max(-0.11, Math.min(0.15, w.comp));
      // A flat tyre is flat where it meets the road: that part of it is hidden in the tarmac.
      w.pos.y -= SINK * w.flat;
    }
  }

  /** Where the frame currently holds a wheel, whether or not it is bent. */
  private hub(w: Wheel, out: Vector3): Vector3 {
    const { x } = this.body, r = this.r, o = w.offset;
    let px = 0, py = 0, pz = 0;
    for (let i = 0; i < 4; i++) {
      const k = w.nodes[i] * 3, f = w.weights[i];
      px += x[k] * f; py += x[k + 1] * f; pz += x[k + 2] * f;
    }
    return out.set(
      px + r[0] * o[0] + r[3] * o[1] + r[6] * o[2],
      py + r[1] * o[0] + r[4] * o[1] + r[7] * o[2],
      pz + r[2] * o[0] + r[5] * o[1] + r[8] * o[2],
    );
  }

  /** How far a wheel has been shoved from where it belongs, metres. */
  wheelBend(w: Wheel): number {
    const p = this.hub(w, tmp), l = this.toLocal(p, tmp);
    return Math.hypot(l.x - w.x, l.y - w.y, l.z - w.z);
  }

  /**
   * Tyre force on the road plane. Returns [fx, fz] in tyreOut. `toStop` is the mass this wheel
   * has to stop; it caps forces so a parked car stays parked.
   */
  private tyre(w: Wheel, vx: number, vz: number, fx: number, fz: number, load: number, toStop: number, h: number): void {
    const share = this.share, c = this.controls, { road } = w, hold = GRIP * this.grip * road.hold * w.hold * (1 - 0.4 * w.flat) * (1 + TACK_HOLD * w.tack);
    const vl = vx * fx + vz * fz, vt = vx * fz - vz * fx; // forward, leftward
    const v = Math.sqrt(vl * vl + vt * vt);
    const cap = toStop / h;
    const locked = (c.handbrake && !w.steered) || w.jam > 0.9;
    let brake = Math.max(locked ? 1 : c.brake, w.jam) * load * 1.15;
    if (!this.engineAlive) brake = Math.max(brake, load * 0.04);
    const drive = this.engineAlive ? c.throttle * this.spec.power * this.tune * this.push * share * (this.tune > 1 ? Math.min(1, FULL / Math.max(1, v)) : 1) : 0;
    let along = drive - Math.sign(vl) * Math.min(brake + load * (0.012 + road.drag + DRAG_FLAT * w.flat + TACK * w.tack), Math.abs(vl) * cap * 0.5);
    const slipAngle = Math.atan2(vt, Math.abs(vl) + 0.4);
    let across = -Math.sign(vt) * Math.min(load * hold * Math.min(1, (Math.abs(slipAngle) * 9 * road.bite) / road.hold), Math.abs(vt) * cap * 0.5);
    const limit = load * hold, f = Math.sqrt(along * along + across * across);
    w.slip = 0;
    // Newer cars keep their wheels turning on a slippery road. In older ones they lock as soon as the brake asks for more than there is.
    const lock = locked || (road.hold > SLICK ? c.brake > 0.85 : !this.airbags && brake > limit * 1.05);
    if (f > limit && v > 0.5) {
      if (lock && brake > limit) {
        // Locked wheel: friction points straight back along the slide.
        const s = -Math.min(load * hold * road.slide, v * cap * 0.5) / v;
        along = vl * s; across = vt * s; w.slip = v;
      } else { along *= limit / f; across *= limit / f; w.slip = Math.abs(vt); }
    } else if (Math.abs(slipAngle) > 0.14 && v > 2) w.slip = Math.abs(vt);
    w.spinRate = lock && w.slip > 0.5 ? 0 : vl / this.spec.wheelRadius;
    tyreOut[0] = along * fx + across * fz;
    tyreOut[1] = along * fz - across * fx;
  }

  private drive(dt: number): void {
    const s = this.spec, m = s.mass, inertia = m * (s.length * s.length + s.width * s.width) / 13;
    const n = Math.max(1, Math.round(dt * 240)), h = dt / n, share = this.share;
    // Flat tyres let their corner down.
    let nose = 0, side = 0;
    for (const w of this.wheels) if (w.flat) { const k = (2 * SINK * w.flat) / this.wheels.length; nose += (w.z > 0 ? k : -k) / s.length; side += (w.x > 0 ? k : -k) / s.width; }
    for (let q = 0; q < n; q++) {
      const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw), v = this.velocity;
      let fx = 0, fz = 0, tq = 0;
      const ax = this.accel.x * sy + this.accel.z * cy, al = this.accel.x * cy - this.accel.z * sy;
      for (const w of this.wheels) {
        const rx = w.x * cy + w.z * sy, rz = -w.x * sy + w.z * cy;
        const a = this.yaw + (w.steered ? this.controls.steer : 0);
        const load = w.load * Math.max(0.1, 1 - Math.sign(w.z) * ax * 0.035 - Math.sign(w.x) * al * 0.05);
        this.tyre(w, v.x + this.yawRate * rz, v.z - this.yawRate * rx, Math.sin(a), Math.cos(a), load, share, h);
        fx += tyreOut[0]; fz += tyreOut[1];
        tq += rz * tyreOut[0] - rx * tyreOut[1];
      }
      const drag = 0.42 * this.speed;
      v.x += ((fx - drag * v.x) / m) * h; v.z += ((fz - drag * v.z) / m) * h; v.y = 0;
      this.yawRate += (tq / inertia) * h;
      this.yaw += this.yawRate * h;
      this.position.x += v.x * h; this.position.z += v.z * h;
      this.speed = Math.hypot(v.x, v.z);
      // Body leans on its springs.
      this.pitchV += ((-ax * 0.0055 - nose - this.pitch) * 90 - this.pitchV * 9) * h;
      this.rollV += ((al * 0.0065 - side - this.roll) * 90 - this.rollV * 9) * h;
      this.pitch += this.pitchV * h; this.roll += this.rollV * h;
    }
    this.writePose();
  }

  private writePose(): void {
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw), p = this.pitch, ro = this.roll, r = this.r;
    // Small-angle pitch (nose up positive) and roll (left side up positive) on top of yaw.
    let f = 1 / Math.sqrt(sy * sy + p * p + cy * cy);
    const fx = sy * f, fy = p * f, fz = cy * f, d = cy * fx + ro * fy - sy * fz;
    let lx = cy - d * fx, ly = ro - d * fy, lz = -sy - d * fz;
    f = 1 / Math.sqrt(lx * lx + ly * ly + lz * lz); lx *= f; ly *= f; lz *= f;
    r[0] = lx; r[1] = ly; r[2] = lz;
    r[3] = fy * lz - fz * ly; r[4] = fz * lx - fx * lz; r[5] = fx * ly - fy * lx;
    r[6] = fx; r[7] = fy; r[8] = fz;
    this.position.y = 0;
    const v = this.velocity;
    this.body.setPose(r, this.position.x, 0, this.position.z, v.x, 0, v.z, 0, this.yawRate, 0);
    this.writeMatrix();
  }

  /** Left, up, forward axes read from the strong floor nodes. */
  private basis(x: ArrayLike<number>): number[][] {
    const F = [0, 0, 0], L = [0, 0, 0];
    this.lattice.frameNodes.forEach((q, i) => {
      for (let a = 0; a < 3; a++) {
        const p = x[q * 3 + a];
        F[a] += i < 4 ? p : -p; L[a] += i % 2 ? p : -p;
      }
    });
    norm(L); const d = F[0] * L[0] + F[1] * L[1] + F[2] * L[2];
    for (let i = 0; i < 3; i++) F[i] -= d * L[i];
    norm(F);
    return [L, [F[1] * L[2] - F[2] * L[1], F[2] * L[0] - F[0] * L[2], F[0] * L[1] - F[1] * L[0]], F];
  }

  /** Reads from the frame how the car is turned, into `r`. */
  private readTurn(): void {
    const { x } = this.body, { frameNodes } = this.lattice, r = this.r, [L0, U0, F0] = this.restBasis;
    let fx = 0, fy = 0, fz = 0, lx = 0, ly = 0, lz = 0;
    for (let i = 0; i < 8; i++) {
      const k = frameNodes[i] * 3, f = i < 4 ? 1 : -1, l = i % 2 ? 1 : -1;
      fx += f * x[k]; fy += f * x[k + 1]; fz += f * x[k + 2];
      lx += l * x[k]; ly += l * x[k + 1]; lz += l * x[k + 2];
    }
    let s = 1 / (Math.sqrt(lx * lx + ly * ly + lz * lz) || 1); lx *= s; ly *= s; lz *= s;
    const d = fx * lx + fy * ly + fz * lz; fx -= d * lx; fy -= d * ly; fz -= d * lz;
    s = 1 / (Math.sqrt(fx * fx + fy * fy + fz * fz) || 1); fx *= s; fy *= s; fz *= s;
    const ux = fy * lz - fz * ly, uy = fz * lx - fx * lz, uz = fx * ly - fy * lx;
    for (let c = 0; c < 3; c++) {
      const p = L0[c], q = U0[c], w = F0[c];
      r[c * 3] = lx * p + ux * q + fx * w; r[c * 3 + 1] = ly * p + uy * q + fy * w; r[c * 3 + 2] = lz * p + uz * q + fz * w;
    }
  }

  /** The same and where it is, for everybody else. */
  private readFrame(): void {
    this.readTurn();
    const x = this.body.x, rest = this.lattice.rest, r = this.r, c = [0, 0, 0], c0 = [0, 0, 0];
    for (const q of this.lattice.frameNodes) for (let a = 0; a < 3; a++) {
      c[a] += x[q * 3 + a] / 8; c0[a] += rest[q * 3 + a] / 8;
    }
    this.position.set(
      c[0] - r[0] * c0[0] - r[3] * c0[1] - r[6] * c0[2],
      c[1] - r[1] * c0[0] - r[4] * c0[1] - r[7] * c0[2],
      c[2] - r[2] * c0[0] - r[5] * c0[1] - r[8] * c0[2],
    );
    this.writeMatrix();
  }

  private writeMatrix(): void {
    const r = this.r, p = this.position;
    this.matrix.set(r[0], r[3], r[6], p.x, r[1], r[4], r[7], p.y, r[2], r[5], r[8], p.z, 0, 0, 0, 1);
    this.forward.set(r[6], r[7], r[8]);
    this.up.set(r[3], r[4], r[5]);
  }

  /**
   * A wheel against the spheres of a loose object: the tyre squashes, climbs on it with its tread
   * and presses it into the road. Adds the push on the wheel to `bump` and gives the object the opposite.
   */
  private runOver(w: Wheel, o: SoftBody, hub: Vector3, vx: number, vz: number, fx: number, fz: number, h: number): void {
    if (o.mass < 1) return;
    if (o.hull) { this.climb(w, o, hub, vx, vz, fx, fz, h); return; }
    const R = this.spec.wheelRadius, cy = R + w.rise, { x, v } = o, soft = Math.min(1, o.mass / 8), most = (o.kind === 'debris' ? SHEET : BLOW) * w.heft;
    let touched = false, jx = 0, jy = 0, jz = 0;
    // Tread meets tread across its full width, so a tyre that stands is squeezed, not tipped over.
    const stands = o.round && standing(o);
    for (let i = 0; i < o.n; i++) {
      const k = i * 3, s = o.radius[i], dx = x[k] - hub.x, dy = x[k + 1] - cy, dz = x[k + 2] - hub.z;
      if (Math.abs(dx) + Math.abs(dz) > 2 * (R + s)) continue;
      // Forward and up lie in the wheel's plane; the rest is how far beside it the sphere is.
      const f = dx * fx + dz * fz, beside = Math.max(0, Math.abs(dx * fz - dz * fx) - TREAD);
      if (beside >= s) continue;
      const d = Math.hypot(f, dy), pen = R + Math.sqrt(s * s - beside * beside) - d;
      if (pen <= 0 || d < 0.05) continue;
      const nf = -f / d, ny = -dy / d, tf = -ny, ty = nf;
      const of = v[k] * fx + v[k + 2] * fz, vf = vx * fx + vz * fz - of, vu = w.riseV - v[k + 1];
      const squeeze = Math.min(pen, 0.07) * TYRE + Math.max(0, pen - 0.07) * RIM;
      const N = Math.max(0, Math.min(most, (squeeze - (vf * nf + vu * ny) * 2600) * w.heft * soft));
      if (!N) continue;
      // The tread runs past the object at the speed the wheel turns, and drags the car up and over it.
      const slide = vf * tf + vu * ty + w.spinRate * R;
      const T = -Math.sign(slide) * Math.min(BITE * N, Math.abs(slide) * o.mass * 90);
      const Ff = N * nf + T * tf, Fy = N * ny + T * ty;
      bump[0] += Ff * fx; bump[1] += Fy; bump[2] += Ff * fz;
      if (w.rise > 0.02) w.spinRate -= Math.sign(w.spinRate) * Math.min(Math.abs(w.spinRate), (Math.abs(T) * R * h) / 1.6);
      touched = true;
      if (stands) { jx -= Ff * fx; jy -= Fy; jz -= Ff * fz; continue; }
      const g = h * o.invMass[i];
      v[k] -= Ff * fx * g; v[k + 1] -= Fy * g; v[k + 2] -= Ff * fz * g;
    }
    if (!touched) return;
    if (stands) for (let k = 0, g = h / o.mass; k < v.length; k += 3) { v[k] += jx * g; v[k + 1] += jy * g; v[k + 2] += jz * g; }
    else o.rigidify();
  }

  /** A wheel against the flat faces of a ramp. The same tyre as in `runOver`, on a surface instead of a point. */
  private climb(w: Wheel, o: SoftBody, hub: Vector3, vx: number, vz: number, fx: number, fz: number, h: number): void {
    const R = this.spec.wheelRadius, cy = R + w.rise;
    // The nearest place within the width of the tread. The axle points along (fz, -fx).
    let side = 0;
    o.clearance(hub.x, cy, hub.z, face);
    side = Math.max(-TREAD, Math.min(TREAD, (face[0] + o.mid[0] - hub.x) * fz - (face[2] + o.mid[2] - hub.z) * fx));
    const px = hub.x + fz * side, pz = hub.z - fx * side, inside = o.clearance(px, cy, pz, face) < 0;
    const dx = face[0] + o.mid[0] - px, dy = face[1] + o.mid[1] - cy, dz = face[2] + o.mid[2] - pz, f = dx * fx + dz * fz, d = Math.hypot(f, dy);
    if (Math.abs(dx * fz - dz * fx) > 0.05 || d < 1e-4) return;
    const pen = inside ? R + d : R - d, s = inside ? 1 : -1;
    if (pen <= 0) return;
    const nf = (s * f) / d, ny = (s * dy) / d, tf = -ny, ty = nf;
    o.sample(face[0], face[1], face[2], o.v, null, felt);
    const vf = (vx - felt[0]) * fx + (vz - felt[2]) * fz, vu = w.riseV - felt[1];
    const squeeze = Math.min(pen, 0.07) * TYRE + Math.max(0, pen - 0.07) * RIM, N = Math.max(0, Math.min(BLOW, squeeze - (vf * nf + vu * ny) * 2600) * w.heft);
    if (!N) return;
    const slide = vf * tf + vu * ty + w.spinRate * R, T = -Math.sign(slide) * Math.min(BITE * N, Math.abs(slide) * 5000);
    const Ff = N * nf + T * tf, Fy = N * ny + T * ty;
    bump[0] += Ff * fx; bump[1] += Fy; bump[2] += Ff * fz;
    if (w.rise > 0.02) w.spinRate -= Math.sign(w.spinRate) * Math.min(Math.abs(w.spinRate), (Math.abs(T) * R * h) / 1.6);
    o.pushAt(face[0], face[1], face[2], -Ff * fx * h, -Fy * h, -Ff * fz * h, o.v, null);
  }

  /** Suspension and tyres once the body is simulated. */
  private softForces(h: number): void {
    if (this.sub++ % 4 === 0) this.readTurn();
    const r = this.r, { v, invMass, near } = this.body, share = this.share;
    // The engine pulls whatever hangs on the hitch as well.
    this.push = 1; for (let t = this.tows; t; t = t.tows) this.push += t.spec.mass / this.spec.mass;
    if (r[4] < 0.35) { for (const w of this.wheels) { w.slip = 0; w.spinRate *= 0.9995; } return; }
    for (const w of this.wheels) {
      if (!w.attached) continue;
      const p = this.hub(w, tmp);
      let vx = 0, vy = 0, vz = 0;
      for (let i = 0; i < 4; i++) {
        const k = w.nodes[i] * 3, f = w.weights[i];
        vx += v[k] * f; vy += v[k + 1] * f; vz += v[k + 2] * f;
      }
      const st = w.steered ? this.controls.steer : 0, cs = Math.cos(st), sn = Math.sin(st);
      let fx = r[6] * cs + r[0] * sn, fz = r[8] * cs + r[2] * sn;
      const l = Math.sqrt(fx * fx + fz * fz) || 1; fx /= l; fz /= l;
      const R = this.spec.wheelRadius, hang = p.y - 0.11 - R;
      bump[0] = bump[1] = bump[2] = 0;
      for (const o of near) if (o.spares !== this.body && within(o, p, R + NEAR)) this.runOver(w, o, p, vx, vz, fx, fz, h);
      w.comp = R - SINK * w.flat + w.rise - p.y;
      const squash = w.comp + SAG, clear = w.rise > 0.004 || bump[1] > 0;
      let load = squash <= 0 ? 0 : (w.load / SAG) * squash - DAMPER * w.heft * (vy - Math.max(-1.5, Math.min(1.5, w.riseV)));
      if (w.comp > 0.14) load += (w.comp - 0.14) * 260000 * w.heft;
      load = Math.max(0, Math.min(load, w.load * (clear ? 7 : 6)));
      if (clear) {
        // Carried by what it runs over, or by nothing.
        w.riseV += ((bump[1] - load) / (UNSPRUNG * w.heft) - GRAVITY) * h;
        w.rise += w.riseV * h;
        if (w.rise <= 0) { w.rise = 0; w.riseV = 0; }
      } else { w.rise = 0; w.riseV = 0; }
      if (w.rise < hang) { w.rise = hang; w.riseV = vy; }
      if (load <= 0 && !bump[0] && !bump[2]) { w.slip = 0; continue; }
      tyreOut[0] = tyreOut[1] = w.slip = 0;
      if (w.rise < 0.02) this.tyre(w, vx, vz, fx, fz, load, share * 0.5, h);
      const Fx = tyreOut[0] + bump[0], Fz = tyreOut[1] + bump[2], up = this.grip > 1 ? 0 : this.lift; // pushed from higher up, so that tyres with more grip do not roll the car over
      for (let i = 0; i < 4; i++) {
        const q = w.nodes[i], k = q * 3, a = w.weights[i] * h, g = a * invMass[q];
        v[k] += Fx * (1 + up) * g; v[k + 1] += load * g; v[k + 2] += Fz * (1 + up) * g;
        const q2 = q + NX, g2 = a * invMass[q2] * up;
        v[q2 * 3] -= Fx * g2; v[q2 * 3 + 2] -= Fz * g2;
      }
    }
  }
}

/** Whether a wheel's hub is this close to where a loose object is during this step. */
function within({ min, max }: SoftBody, p: Vector3, reach: number): boolean {
  return p.x > min[0] - reach && p.x < max[0] + reach && p.z > min[2] - reach && p.z < max[2] + reach;
}

/** Whether a ring of spheres is upright, going by three of them. */
function standing({ x, n }: SoftBody): boolean {
  const a = 0, b = Math.floor(n / 3) * 3, c = Math.floor((2 * n) / 3) * 3;
  const ux = x[b] - x[a], uy = x[b + 1] - x[a + 1], uz = x[b + 2] - x[a + 2], wx = x[c] - x[a], wy = x[c + 1] - x[a + 1], wz = x[c + 2] - x[a + 2];
  const X = uy * wz - uz * wy, Y = uz * wx - ux * wz, Z = ux * wy - uy * wx;
  return Y * Y < 0.4 * (X * X + Z * Z);
}

const tyreOut = [0, 0];
/** Push of whatever lies in a wheel's way, N. */
const bump = [0, 0, 0];
const face = [0, 0, 0, 0, 0, 0], felt = [0, 0, 0];
const tmp = new Vector3(), tmp2 = new Vector3();
function norm(a: number[]): void {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  a[0] /= l; a[1] /= l; a[2] /= l;
}
export const SUBSTEP = H;
