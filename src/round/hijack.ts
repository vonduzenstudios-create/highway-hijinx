import { Matrix4, Vector3 } from 'three';
import type { GameContext } from '../core/context';
import type { DriverSystem } from '../drivers/drivers';
import type { Traffic } from '../vehicles/traffic';
import { SPECS } from '../vehicles/spec';
import type { Vehicle } from '../vehicles/vehicle';
import { RAIL_X, SHOULDER_X } from '../world/road';
import type { Figure } from './figure';
import { mixStance, Move, type Body, type P3 } from './keys';
import { sideDir, VAULT, type Runner } from './runner';
import { sit } from './seat';
import { smooth, type View } from './shots';
import { ease, Stance } from './stance';

/** What a hijack needs from the rest of the game. */
export interface Street { traffic: Pick<Traffic, 'deliver' | 'remove' | 'closed' | 'follow'>; drivers: Pick<DriverSystem, 'oust' | 'bystanders' | 'driverOf' | 'brains' | 'everyone'> }

/** What comes along: a van's seat is too high to be thrown out of like this. */
const CARS = SPECS.filter((s) => s.id === 'sedan' || s.id === 'suv' || s.id === 'pickup');
/** How fast the car comes along the shoulder, how hard it brakes, and how far from him it stops. */
const ROLL = 9, BRAKING = 7, GAP = 1.5;
/** Seconds the driver takes to see him, and the car's distance from its stop when he jumps the rail. */
const SEE = 0.35, FROM = ROLL * SEE + (ROLL * ROLL) / (2 * BRAKING);
/** Where the vault lets go of him: metres past the rail, and seconds. */
const LANDS = 1.2, HALT = 2.0;
/** Pulling the driver out: when it starts, how long it takes. When he is done with it, and when he is in. */
const PULL = 0.78, HAUL = 0.95, TURNED = 2.3, IN = 1.15;
/** From the cut to the car until the door is shut, and until he is ready to go. */
const SLAM = 0.82, READY = 2.0;
const A = new Vector3(), B = new Vector3(), SPARE = new Stance();

/**
 * A stretch of hard shoulder with room for a car to pull up: metres from the bridge, the way the traffic goes.
 * Keeps clear of everything lying or standing there, as near to the bridge as it can.
 */
export function findSpot(ctx: Pick<GameContext, 'vehicles' | 'items' | 'physics'>, dir: 1 | -1, people: Iterable<{ out: boolean; position: Vector3 }> = []): number {
  const x = -dir * SHOULDER_X, lying = [...people].filter((p) => p.out && Math.abs(p.position.x - x) < 2.2);
  let best = 34, least = Infinity;
  for (let z = 34; z <= 130; z += 4) {
    let bad = 0;
    for (const p of lying) { const along = p.position.z * dir - z; if (along > -FROM - 2 && along < 20) bad++; }
    for (const b of ctx.physics.bodies) {
      const along = b.x[2] * dir - z, across = Math.abs(b.x[0] - x), v = ctx.vehicles.find((c) => c.body === b), wide = v ? 3.4 : 1.7;
      if (across > wide || along < (v ? -FROM - 5 : -FROM - 2) || along > (v ? 9 : 26)) continue;
      // What is on the move will be gone by then.
      bad += v && !v.crashed && v.speed > 6 ? 0.2 : 1;
    }
    if (bad < least - 0.5) { least = bad; best = z; }
    if (bad < 0.5) break;
  }
  return best;
}

/** He jumps the guard rail in front of a car, throws the driver out and takes the wheel. */
export class Hijack {
  car: Vehicle | null = null;
  /** Seconds in the current part. */
  t = 0;
  part: 'vault' | 'round' | 'door' | 'seat' = 'vault';
  get ready(): boolean { return this.part === 'seat' && this.t >= READY; }
  /** Where he goes over the rail, and the frame he does it in: ahead is the road. */
  private over = new Matrix4();
  private stance = new Stance(); private wheel = new Stance();
  private vault = VAULTING;
  private door!: Move; private entry!: Move;
  private ousted = false;
  private lens = { position: new Vector3(), velocity: new Vector3() };

  readonly dir: 1 | -1;
  /** Where the car will stand, z. */
  readonly z: number;
  constructor(private runner: Runner, private figure: Figure, private street: Street, side: number, away: number) {
    this.dir = sideDir(side); this.z = this.dir * away;
    // Room for the longest bonnet between where he lands and the middle of the car.
    this.over.makeRotationY((this.dir * Math.PI) / 2).setPosition(-this.dir * RAIL_X, 0, this.railZ);
  }

  /** Where along the road he crosses the rail. */
  get railZ(): number { return this.z + this.dir * 4.4; }

  /** The car comes along just as he gets to the rail. */
  start(ctx: GameContext): void {
    const { dir } = this, { traffic, drivers } = this.street;
    // Behind a cut: the two lanes beside the camera stay empty, and wrecks leave room to stop and to drive off.
    traffic.closed.add(2 * dir).add(3 * dir);
    for (const v of [...ctx.vehicles]) {
      const x = -v.position.x * dir, along = (v.position.z - this.z) * dir;
      if (x > 5.3 && (v.crashed ? along > -FROM - 6 && along < 70 && x > (along < 14 ? 8 : 5.3) : along < 14)) traffic.remove(ctx, v);
    }
    const car = this.deliver(ctx);
    const stop = this.railZ - dir * (GAP + car.spec.length / 2);
    car.place(-dir * SHOULDER_X, stop - dir * FROM, dir > 0 ? 0 : Math.PI, ROLL);
    this.stop = stop;
    this.part = 'vault'; this.t = 0;
    const [x, y, z] = [car.spec.width / 2, car.spec.beltY, car.spec.seat[2]];
    this.door = robbery(car, x, y, z); this.entry = climbing(car, x, y, z);
    drivers.bystanders.push({ position: this.runner.pos, velocity: STILL }, this.lens);
  }
  private stop = 0;

  private deliver(ctx: GameContext): Vehicle {
    const car = this.car = this.street.traffic.deliver(ctx, -this.dir * SHOULDER_X, this.z, this.dir, CARS[Math.floor(ctx.random() * CARS.length)]);
    car.pilot = 'player'; this.ousted = false;
    return car;
  }

  clear(): void { this.street.drivers.bystanders.length = 0; this.street.traffic.closed.clear(); }

  /** Cuts the story short: he is at the wheel and the driver is not. */
  settle(ctx: GameContext): Vehicle {
    if (!this.car) this.deliver(ctx);
    const car = this.car!, c = car.controls;
    if (!this.ousted) this.street.drivers.oust(ctx, car);
    this.ousted = true;
    if (car.speed > 0.3 && car.driven) car.place(-this.dir * SHOULDER_X, this.z, this.dir > 0 ? 0 : Math.PI, 0);
    c.throttle = c.steer = c.door = 0; c.brake = 0.6; c.horn = c.hazards = false;
    this.part = 'seat'; this.t = READY;
    this.figure.stow(car);
    this.hold(sit(car, this.stance));
    return car;
  }

  private hold(s: Stance): void { this.runner.downed = true; this.runner.hold = s; this.runner.held = 1; }

  update(ctx: GameContext, dt: number, v: View): void {
    const car = this.car!, r = this.runner, was = this.t, t = (this.t += dt), now = (at: number) => was < at && t >= at;
    const shout = (kind: 'gasp' | 'shout' | 'laugh', at: Vector3, pitch: number, seconds: number, seed: number, vehicle?: Vehicle) =>
      ctx.events.emit('voice', { kind, position: at.clone(), pitch, seconds, seed, vehicle });
    this.brake();
    if (this.part === 'vault') {
      this.hold(this.vault.at(t, this.over, this.stance)); r.held = Math.min(1, t / 0.1);
      if (now(0.95)) shout('shout', r.joints.head.p, 125, 0.7, 3);
      if (now(SEE)) { car.controls.horn = true; shout('gasp', car.toWorld(0.3, 1.1, 0.3, A), this.street.drivers.driverOf(car)?.pitch ?? 150, 0.5, 2, car); }
      if (t > HALT && car.speed < 0.4) { this.part = 'round'; this.t = 0; this.walk(car); }
    } else if (this.part === 'round') {
      // Out of the halt and into a skip round the front of the car.
      r.held = Math.max(0, 1 - t / 0.25);
      if (r.held === 0) r.hold = null;
      if (r.along >= r.length - 0.6 || t > 5) { this.part = 'door'; this.t = 0; }
    } else if (this.part === 'door') {
      this.hold(this.door.at(t, car.matrix, this.stance)); r.held = Math.min(1, t / 0.2);
      car.controls.door = ease((t - 0.24) / 0.5);
      if (now(PULL)) {
        this.ousted = true;
        this.street.drivers.oust(ctx, car, A.set(2.9, 0.85, -0.7).transformDirection(car.matrix).multiplyScalar(4.3).clone(), HAUL);
      }
      if (now(PULL + HAUL)) shout('shout', r.joints.head.p, 125, 0.4, 9);
      if (now(PULL + HAUL + 0.35)) {
        const p = this.street.drivers.driverOf(car);
        if (p) ctx.events.emit('bodyLanded', { vehicle: car, position: p.position.clone(), speed: 3.5 });
      }
      if (t >= TURNED) { this.part = 'seat'; this.t = 0; this.figure.stow(car); }
    } else {
      // Down into the seat, the door shut behind him, both hands on the wheel.
      this.entry.at(t, car.matrix, this.stance);
      const look = ease((t - 0.95) / 0.25) * (1 - ease((t - 1.6) / 0.25));
      sit(car, this.wheel, 1.05 * look);
      this.hold(t < IN ? mixStance(this.stance, this.wheel, ease((t - 0.5) / (IN - 0.5)), this.stance) : this.wheel);
      car.controls.door = 1 - ease((t - 0.45) / (SLAM - 0.45)) ** 1.6;
      if (now(SLAM)) ctx.events.emit('doorSlammed', { vehicle: car, position: car.toWorld(car.spec.width / 2, 0.8, 0.2, A).clone() });
      if (now(1.0)) shout('laugh', car.toWorld(car.spec.seat[0], 1.1, 0.1, A), 125, 0.9, 5);
    }
    r.update(dt);
    this.film(car, v);
  }

  /** The driver stamps on it and stops an arm's length short. */
  private brake(): void {
    const car = this.car!, c = car.controls, left = (this.stop - car.position.z) * this.dir, brain = this.street.drivers.brains.get(car);
    c.throttle = 0; c.steer = 0;
    c.horn = this.part === 'vault' && c.horn && this.t < 1.7;
    c.hazards = false;
    if (brain && !this.ousted) { brain.mood = this.t > SEE || this.part !== 'vault' ? 'panic' : 'calm'; brain.gaze = this.runner.joints.chest.p; }
    if (car.speed < 0.15 || left < 0.02) { c.brake = 1; return; }
    if (this.part === 'vault' && this.t < SEE) { c.brake = 0; return; }
    // Asks for exactly what is needed; the tyres turn that into about 9.
    c.brake = Math.min(1, Math.max(0, (car.speed * car.speed) / (2 * Math.max(0.05, left)) / 9.3));
  }

  /** Round the front corner to the driver's door. */
  private walk(car: Vehicle): void {
    const r = this.runner, w = car.spec.width / 2, front = car.spec.length / 2, at = this.vault.at(HALT, this.over, SPARE), from = car.toLocal(at.hips, B);
    const way: [number, number][] = [[from.x, from.z], [w * 0.4, front + 0.95], [w + 0.62, front + 0.1], [w + 1.0, front - 1.2], [w + 0.98, car.spec.bPillar + 0.75], [w + 0.72, car.spec.bPillar - 0.25]];
    const points: Vector3[] = [];
    way.forEach(([x, z], i) => {
      if (!i) { points.push(car.toWorld(x, 0, z)); return; }
      const [x0, z0] = way[i - 1], n = Math.max(1, Math.round(Math.hypot(x - x0, z - z0)));
      for (let k = 1; k <= n; k++) points.push(car.toWorld(x0 + ((x - x0) * k) / n, 0, z0 + ((z - z0) * k) / n));
    });
    const hold = r.hold;
    r.place(points[0].x, points[0].z, Math.atan2(car.position.x - points[0].x, car.position.z - points[0].z));
    r.skip({ points, offBridge: 0 }); r.pace = 0.9;
    r.hold = hold; r.held = 1;
  }

  /** Three cameras: from the road as the car stops, beside the bonnet, then close on the driver's window. */
  private film(car: Vehicle, v: View): void {
    const t = this.t, r = this.runner, chest = r.joints.chest.p;
    // Until it stands, the car is filmed from where it will.
    const spot = (x: number, y: number, z: number, out: Vector3) => (this.part === 'vault'
      ? out.set(-this.dir * SHOULDER_X + this.dir * x, y, this.stop + this.dir * z) : car.toWorld(x, y, z, out));
    if (this.part === 'vault') {
      spot(4.6, 1.15, 7.4, v.pos); spot(-0.6, 1.0, 3.2, v.look);
      v.look.lerp(A.copy(chest), 0.35); v.fov = 44 - 3 * smooth(t / 2);
    } else if (this.part === 'round' || this.part === 'door') {
      const k = this.part === 'round' ? smooth(t / 1.6) : 1, u = this.part === 'door' ? smooth(t / TURNED) : 0;
      spot(4.7 - 0.3 * u, 1.45, 3.7 - 1.1 * u, v.pos); spot(0.7, 1.0, 1.6 - 1.5 * k, v.look);
      v.fov = 46 - 6 * k;
    } else {
      const k = smooth(t / READY);
      spot(3.0 - 0.7 * k, 1.28, -0.35 + 0.75 * k, v.pos); spot(0.35, 0.98, 0.1, v.look);
      v.fov = 40;
    }
    this.lens.position.copy(v.pos);
  }
}

const STILL = new Vector3();

/** One hand on the rail and both legs over it. Ahead is the road, the rail is at 0, and the car comes from his left. */
const VAULTING = new Move([
  { t: 0, body: { hips: [0, 0.9, -VAULT], yaw: 0, bend: [0.12, 0.2, 0.2, 0], hands: [[0.32, 1.0, -0.5], [-0.32, 1.05, -0.35]], feet: [[0.12, 0.12, -1.0], [-0.12, 0.09, -0.6]], tip: [0.5, 0] } },
  { t: 0.2, body: { hips: [0, 0.94, -0.42], yaw: 0.1, bend: [0.4, 0.5, 0.45, -0.2], hands: [[0.55, 1.25, -0.1], [-0.3, 0.87, 0]], feet: [[0.3, 0.45, -0.7], [-0.08, 0.13, -0.55]], tip: [0.7, 0.7] } },
  { t: 0.42, body: { hips: [0.16, 1.3, -0.06], yaw: 0.25, bend: [0.25, 0.35, 0.4, -0.1], hands: [[0.8, 1.7, 0.15], [-0.28, 0.87, 0]], feet: [[0.62, 1.12, 0.3], [0.42, 1.0, 0.0]], tip: [0.5, 0.6] } },
  { t: 0.64, body: { hips: [0.1, 1.14, 0.55], yaw: 0.35, bend: [0.2, 0.3, 0.3, 0], hands: [[0.75, 1.55, 0.7], [-0.32, 0.98, 0.1]], feet: [[0.3, 0.55, 0.95], [0.02, 0.62, 0.65]], tip: [0.3, 0.4] } },
  { t: 0.86, body: { hips: [0.02, 0.68, LANDS - 0.05], yaw: 0.6, bend: [0.5, 0.5, 0.3, -0.5], hands: [[0.55, 0.85, LANDS + 0.35], [-0.35, 0.8, LANDS + 0.3]], feet: [[0.2, 0.09, LANDS + 0.12], [-0.12, 0.09, LANDS - 0.05]] } },
  { t: 1.2, body: { hips: [0, 0.84, LANDS], yaw: 1.5, bend: [0.05, 0.12, 0.08, 0], hands: [[0.6, 1.42, LANDS - 0.25], [0.6, 1.42, LANDS + 0.27]], feet: [[0.06, 0.09, LANDS - 0.26], [-0.06, 0.09, LANDS + 0.26]] } },
  { t: 1.65, body: { hips: [-0.12, 0.8, LANDS], yaw: 1.57, bend: [-0.08, 0.02, 0.1, 0.05], hands: [[0.5, 1.48, LANDS - 0.27], [0.5, 1.48, LANDS + 0.29]], feet: [[0.06, 0.09, LANDS - 0.26], [-0.06, 0.09, LANDS + 0.26]] } },
  { t: HALT, body: { hips: [0, 0.92, LANDS], yaw: 1.57, bend: [0.02, 0.06, 0.05, 0], hands: [[0.3, 1.1, LANDS - 0.36], [0.3, 1.1, LANDS + 0.38]], feet: [[0.02, 0.09, LANDS - 0.2], [-0.04, 0.09, LANDS + 0.2]] } },
]);

/** Where the edge of the driver's door is when it stands open by `k`, 0..1. */
function edge(car: Vehicle, k: number, y: number): P3 {
  const s = car.spec, z = s.cowl - 0.11, l = z - s.bPillar - 0.12, a = k * 1.18;
  return [s.width / 2 - 0.04 + Math.sin(a) * l, y, z - Math.cos(a) * l];
}

/** Facing the car beside the driver's door: `out` metres from its side, level with `z`. */
function robbery(car: Vehicle, w: number, belt: number, seat: number): Move {
  const s = car.spec, z = s.bPillar - 0.25, IN_CAR = -Math.PI / 2, sx = s.seat[0], sy = s.seat[1];
  const feet = (x: number, at: number, a = 0.14): [P3, P3] => [[x + 0.05, 0.09, at + a], [x - 0.03, 0.09, at - a]];
  const body = (o: Partial<Body> & Pick<Body, 'hips' | 'hands'>): Body => ({ yaw: IN_CAR, bend: [0.05, 0.08, 0.1, 0.05], feet: feet(o.hips[0], o.hips[2]), ...o });
  return new Move([
    { t: 0, body: body({ hips: [w + 0.7, 0.93, z], hands: [[w + 0.45, 1.0, z + 0.32], [w + 0.5, 0.95, z - 0.3]] }) },
    { t: 0.2, body: body({ hips: [w + 0.62, 0.9, z], bend: [0.12, 0.22, 0.25, 0.1], hands: [edge(car, 0, belt - 0.1), [w + 0.45, 1.0, z - 0.3]] }) },
    { t: 0.5, body: body({ hips: [w + 0.78, 0.9, z - 0.05], bend: [0, 0.02, 0.05, 0.1], hands: [edge(car, 0.45, belt - 0.05), [w + 0.35, 1.1, z - 0.2]] }) },
    // In by the collar.
    { t: PULL, body: body({ hips: [w + 0.3, 0.86, seat - 0.42], yaw: -1.25, bend: [0.4, 0.5, 0.45, 0.2], hands: [[sx + 0.2, sy + 0.52, seat + 0.13], [sx + 0.14, sy + 0.52, seat - 0.12]], feet: [[w + 0.42, 0.09, seat - 0.2], [w + 0.5, 0.09, seat - 0.62]] }) },
    { t: PULL + 0.45, body: body({ hips: [w + 0.72, 0.84, seat - 0.6], yaw: -1.1, bend: [-0.02, 0.1, 0.2, 0.3], hands: [[w + 0.12, 1.12, seat + 0.12], [w + 0.1, 1.12, seat - 0.14]], feet: [[w + 0.5, 0.09, seat - 0.3], [w + 0.95, 0.09, seat - 0.8]] }) },
    // Swings round and lets go.
    { t: PULL + HAUL * 0.86, body: body({ hips: [w + 0.85, 0.84, seat - 0.72], yaw: -0.1, bend: [0.15, 0.2, 0.25, 0.1], twist: 0.35, hands: [[w + 1.12, 1.18, seat - 0.12], [w + 0.82, 1.12, seat - 0.1]], feet: [[w + 0.95, 0.09, seat - 0.42], [w + 0.88, 0.09, seat - 0.98]] }) },
    { t: PULL + HAUL + 0.12, body: body({ hips: [w + 0.92, 0.86, seat - 0.7], yaw: 0.55, bend: [0.2, 0.28, 0.35, -0.1], twist: 0.4, hands: [[w + 1.5, 1.25, seat - 0.62], [w + 1.35, 1.2, seat - 0.25]], feet: [[w + 1.1, 0.09, seat - 0.5], [w + 0.82, 0.09, seat - 0.98]], tip: [0, 0.5] }) },
    { t: TURNED - 0.05, body: body({ hips: [w + 0.6, 0.92, seat - 0.45], yaw: -0.9, hands: [[w + 0.55, 1.05, seat - 0.05], [w + 0.3, 1.0, seat - 0.6]], feet: [[w + 0.62, 0.09, seat - 0.25], [w + 0.5, 0.09, seat - 0.65]] }) },
  ]);
}

/** Right leg first, then ducking under the roof. The last bit is `sit()`. */
function climbing(car: Vehicle, w: number, _belt: number, seat: number): Move {
  const s = car.spec, [sx, sy] = s.seat, floor = sy - 0.2;
  return new Move([
    { t: 0, body: { hips: [w + 0.22, Math.max(0.78, sy + 0.2), seat - 0.12], yaw: -0.35, bend: [0.45, 0.55, 0.55, 0.3], hands: [edge(car, 0.95, s.beltY + 0.05), [sx - 0.05, sy + 0.5, seat + 0.34]], feet: [[w + 0.35, 0.09, seat + 0.05], [sx - 0.02, floor + 0.05, seat + 0.42]] } },
    { t: 0.38, body: { hips: [sx + 0.12, sy + 0.08, seat - 0.02], yaw: 0.05, bend: [0.05, 0.25, 0.4, 0.3], hands: [edge(car, 0.9, s.beltY - 0.1), [sx - 0.15, sy + 0.5, seat + 0.32]], feet: [[w + 0.12, Math.max(0.3, floor + 0.1), seat + 0.42], [sx - 0.12, floor, seat + 0.62]] } },
    { t: 0.6, body: { hips: [sx, sy + 0.04, seat], yaw: 0.1, bend: [-0.25, -0.1, 0.05, 0.1], look: 0.3, hands: [edge(car, 0.45, s.beltY - 0.15), [sx - 0.16, sy + 0.5, seat + 0.32]], feet: [[sx + 0.13, floor, seat + 0.62], [sx - 0.13, floor, seat + 0.66]] } },
    { t: SLAM, body: { hips: [sx, sy + 0.03, seat], yaw: 0, bend: [-0.32, -0.22, -0.08, 0.05], look: 0.3, hands: [[w - 0.1, s.beltY - 0.1, seat + 0.25], [sx - 0.16, sy + 0.5, seat + 0.32]], feet: [[sx + 0.13, floor, seat + 0.66], [sx - 0.13, floor, seat + 0.66]] } },
  ]);
}
