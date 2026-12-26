import { Matrix4, Quaternion, Vector3 } from 'three';
import type { GameContext } from '../core/context';
import { groundHeight } from '../world/road';
import type { Vehicle } from '../vehicles/vehicle';
import type { ItemDef } from './catalog';
import type { Item } from './item';

/** Slower than this a car only shoves a thing, m/s. */
const FAST = 8;
/** How often a thing that meets a bumper low down stays there. */
const CATCHES = 0.8;
/** Share of the car's weight that presses on what is wedged under its nose, and on what it pushes along in front. */
const UNDER = 0.2, BEFORE = 0.1;
/** A change of speed within a tenth of a second that throws the thing off, m/s. */
const JOLT = 5.5;
/** Seconds between two tellings of the same scrape. */
const TELLS = 0.06;

/** Something that a car drags along under its nose, or pushes along in front of it. */
export interface Drag {
  item: Item; car: Vehicle;
  /** It has gone under the bumper, instead of riding in front of it. */
  under: boolean;
  /** Seconds so far, and how worn the hold is, against how much it takes. */
  age: number; wear: number; stays: number;
  /** Where the bumper holds it: across, and how far ahead of the bumper its middle lies. */
  x: number; ahead: number;
  /** Where it was when it caught, and how it comes to lie, in the car's frame. */
  from: Vector3; was: Quaternion; turn: Quaternion;
  /** Speed of the car over the last tenth of a second. */
  past: number[];
  /** Presses on the road right now, 0 to 1. */
  weighs: number;
  /** Seconds since it was last told about, and whether it ever was. */
  owed: number; told: boolean;
  over: boolean;
}

const A = new Vector3(), B = new Vector3(), P = new Vector3(), Q = new Quaternion(), T = new Quaternion(), S = new Quaternion(), M = new Matrix4(), UP = new Vector3(0, 1, 0), FULL = new Vector3(1, 1, 1), C = new Float64Array(6);

/** Gets caught under a bumper: solid, lies still, and neither rolls, bursts, flies nor does something of its own. */
export const catches = (d: ItemDef): boolean => d.mass > 3 && d.mass <= 90 && d.size > 0.12 && d.id !== 'piece'
  && !(d.air || d.hull || d.round || d.spikes || d.tether || d.petrol || d.cloth || d.scatter || d.rollers || d.trick || d.alarm || d.oil || d.glue || d.spill);

/** How far a thing that is turned like this reaches down, up and back from its middle. */
function reach(d: ItemDef, q: Quaternion): { low: number; high: number; back: number } {
  const m = { low: 0, high: 0, back: 0 };
  for (const [x, y, z, r] of d.spheres) { A.set(x, y, z).applyQuaternion(q); m.low = Math.max(m.low, r - A.y); m.high = Math.max(m.high, r + A.y); m.back = Math.max(m.back, r - A.z); }
  return m;
}
/** How a thing lies in the frame of a car. */
const within = (car: Vehicle, item: Item, out: Quaternion): Quaternion => out.setFromRotationMatrix(car.matrix).invert().multiply(item.object.quaternion);

/**
 * Things that catch under the front of a car. It drags them over the road until they wear loose, are shaken off by swerving,
 * or the car stops. The road holds them back, and the car with them. While it lasts the car carries the thing, without
 * physics. Runs without a screen, as part of `Tricks`.
 */
export class Drags {
  readonly caught: Drag[] = [];
  /** What met a bumper in this step. */
  private met: { item: Item; car: Vehicle }[] = [];
  /** Each thing gets one chance with each car. */
  private tried = new WeakMap<Item, Vehicle>();
  /** What has come loose under a car, until it is clear of it. */
  private freed: { item: Item; car: Vehicle; left: number }[] = [];

  init(ctx: GameContext): void {
    ctx.events.on('itemHitVehicle', ({ item, vehicle: v, point, speed }) => {
      const { spec: s } = v, l = v.toLocal(point, A);
      if (speed > 3 && l.z > s.length / 2 - 0.6 && l.y < 0.8 && catches(item.def)) this.chance(ctx, item, v);
    });
  }

  /** It has met the front of this car, low enough. Does it stay there? */
  private chance(ctx: GameContext, item: Item, car: Vehicle): void {
    if (item.aboard || item.spent || car.spec.crewless || car.pilot === 'player' || this.tried.get(item) === car || car.velocity.dot(car.forward) < FAST) return;
    if (Math.abs(car.toLocal(item.position, A).x) > car.spec.width / 2 - 0.1) return;
    this.tried.set(item, car);
    if (ctx.random() < CATCHES && !this.caught.some((d) => d.car === car)) this.met.push({ item, car });
  }

  /** What lies flat does not meet the bumper but goes under it, and may be too tall for that, or hop. */
  private slip(ctx: GameContext): void {
    for (const item of ctx.items) if (!item.aboard && item.position.y < 0.5 && catches(item.def)) for (const car of ctx.vehicles) {
      const s = car.spec, p = item.position;
      if (s.crewless || Math.abs(p.z - car.position.z) > s.length / 2 + 1 || Math.abs(p.x - car.position.x) > 1.4 || this.tried.get(item) === car) continue;
      const l = car.toLocal(p, B), { low, high } = reach(item.def, within(car, item, Q));
      if (l.z < s.length / 2 + 0.1 && l.z > s.length / 2 - 0.8 && low + high > s.clearance * 0.7 && car.velocity.distanceTo(item.velocity) > 5) this.chance(ctx, item, car);
    }
  }

  private grab(ctx: GameContext, item: Item, car: Vehicle): void {
    const s = car.spec, was = within(car, item, new Quaternion()), r = ctx.random;
    // It ends up on the side that is lowest already, a little askew. What rides in front leans back against the bonnet.
    const axes = [0, 1, 2].map((i) => new Vector3().setComponent(i, 1).applyQuaternion(was)), up = axes.reduce((m, a) => (Math.abs(a.y) > Math.abs(m.y) ? a : m));
    if (up.y < 0) up.negate();
    const flat = new Quaternion().setFromUnitVectors(up, UP).multiply(was), { low, high } = reach(item.def, flat), under = low + high < s.clearance + 0.14;
    const turn = new Quaternion().setFromUnitVectors(UP, A.set((r() - 0.5) * 0.16, 1, under ? 0.05 + 0.07 * r() : -0.14 - 0.16 * r()).normalize()).multiply(flat), { back } = reach(item.def, turn);
    const from = car.toLocal(item.position, new Vector3()), side = s.width / 2 - 0.4, v = car.velocity;
    this.caught.push({
      item, car, under, from, was, turn, age: 0, wear: 0, stays: 2.5 + 5.5 * r(), x: Math.max(-side, Math.min(side, from.x)), ahead: under ? -back * 0.4 : back - 0.1,
      past: [v.x, v.y, v.z], weighs: 1, owed: 0, told: false, over: false,
    });
    const d = this.caught[this.caught.length - 1], { body } = car, before = body.applyForces;
    if (item.def.breakAt) d.stays *= 0.45;
    item.aboard = car; item.airborne = false;
    ctx.physics.remove(item.body);
    // Something flat may be the first thing that ever touched this car.
    if (car.driven) body.mode = 'soft';
    // Never taken off again, as something else may have put its own on top of it.
    body.applyForces = (h) => { before?.(h); if (!d.over) this.hold(d, h); };
  }

  /** Every substep: the road pulls at the thing, and the car's nose rides up on it. */
  private hold({ item: { def }, car, under, weighs, x }: Drag, h: number): void {
    const { body } = car, s = car.spec;
    body.centre(C);
    const speed = Math.hypot(C[3], C[5]);
    if (speed < 0.3) return;
    const lift = Math.min(4000, (under ? UNDER : BEFORE) * s.mass * 9.81) * weighs, pull = Math.min(0.3 * speed * s.mass, Math.max(0.45, Math.min(0.85, def.friction)) * (lift + def.mass * 9.81) * h);
    car.toWorld(x, s.clearance + 0.15, s.length / 2 - 0.35, P);
    body.applyImpulseAt(P.x, P.y, P.z, (-C[3] / speed) * pull, lift * h, (-C[5] / speed) * pull, 0.9);
  }

  postStep(ctx: GameContext, dt: number): void {
    this.slip(ctx);
    for (const { item, car } of this.met) if (!item.aboard && !item.spent && ctx.items.includes(item) && ctx.vehicles.includes(car)) this.grab(ctx, item, car);
    this.met.length = 0;
    for (const f of [...this.freed]) {
      f.left -= dt;
      const l = f.car.toLocal(f.item.position, A), { spec: s } = f.car;
      if (f.left < 0 || Math.abs(l.z) > s.length / 2 + f.item.def.size * 2 || Math.abs(l.x) > s.width / 2 + f.item.def.size * 2) { if (f.item.body.spares === f.car.body) f.item.body.spares = null; this.freed.splice(this.freed.indexOf(f), 1); }
    }
    for (const d of [...this.caught]) {
      const { item, car } = d, v = car.velocity, p = d.past;
      if (!ctx.items.includes(item) || !ctx.vehicles.includes(car)) {
        this.drop(d);
        if (ctx.items.includes(item)) { ctx.items.splice(ctx.items.indexOf(item), 1); ctx.scene.remove(item.object); }
        continue;
      }
      d.age += dt; item.age = Math.min(item.age, 40);
      this.carry(ctx, d);
      // Swerving shakes it, and so does every bend in the metal.
      d.wear += dt * (1 + 0.45 * Math.abs(car.accel.x * car.forward.z - car.accel.z * car.forward.x));
      if (Math.hypot(p[0] - v.x, p[2] - v.z) > JOLT) { this.free(ctx, d, A.set(p[0], 0.6, p[2]).multiplyScalar(0.95)); continue; }
      p.push(v.x, v.y, v.z); while (p.length > 3 * (1 + Math.max(1, Math.round(0.1 / dt)))) p.splice(0, 3);
      const nose = car.toWorld(0, 0, car.spec.length / 2, B).y - groundHeight(B.x, B.z);
      if (car.speed < 1.2 || car.up.y < 0.75 || nose > 0.45 || this.blocked(ctx, d)) { this.free(ctx, d, A.copy(v)); continue; }
      if (d.wear > d.stays) { this.lose(ctx, d); continue; }
      d.owed += dt;
      if (d.owed >= TELLS) { d.owed %= TELLS; ctx.events.emit('itemDragged', { item, vehicle: car, point: this.scraped, speed: car.speed, force: d.weighs, first: !d.told }); d.told = true; }
    }
  }
  /** Where the thing touched the road last. */
  private scraped = new Vector3();

  /** It lies on the road, whatever the car above it does, and hops along. */
  private carry(ctx: GameContext, d: Drag): void {
    const { item, car } = d, { spheres } = item.def, v = car.velocity, k = Math.min(1, d.age / 0.13), quick = Math.min(1, car.speed / 25), t = d.age;
    const bump = Math.sin(t * 31 + d.stays * 9) * Math.sin(t * 19.3 + d.x * 5), hop = Math.max(0, bump) * 0.055 * quick;
    d.weighs = bump > 0.35 ? 0 : 1;
    car.deform(d.x, 0.42, car.spec.length / 2 - 0.03, P);
    P.addScaledVector(car.forward, d.ahead);
    T.setFromAxisAngle(UP, 0.05 * quick * Math.sin(t * 7.1 + d.stays)).multiply(d.turn);
    Q.setFromRotationMatrix(car.matrix).multiply(T.set(T.x + 0.03 * quick * bump, T.y, T.z + 0.02 * quick * Math.sin(t * 23), T.w).normalize());
    if (k < 1) { Q.copy(T.setFromRotationMatrix(car.matrix).multiply(S.slerpQuaternions(d.was, d.turn, k))); P.lerp(car.toWorld(d.from.x, d.from.y, d.from.z, B), 1 - k); }
    // Down until its lowest corner is on the road.
    let low = Infinity;
    for (const [x, y, z, r] of spheres) { A.set(x, y, z).applyQuaternion(Q); if (A.y - r < low) { low = A.y - r; this.scraped.set(P.x + A.x, 0, P.z + A.z); } }
    const road = groundHeight(P.x, P.z) + hop - low;
    P.y = k < 1 ? Math.max(road, P.y) : road;
    this.scraped.y = groundHeight(this.scraped.x, this.scraped.z);
    this.pose(item, v.x, v.y, v.z, 0, 0, 0);
  }

  /** Puts the thing at P, turned as Q says. */
  private pose(item: Item, vx: number, vy: number, vz: number, wx: number, wy: number, wz: number): void {
    const e = M.compose(P, Q, FULL).elements;
    item.body.setPose([e[0], e[1], e[2], e[4], e[5], e[6], e[8], e[9], e[10]], P.x, P.y, P.z, vx, vy, vz, wx, wy, wz);
    item.sync();
  }

  /** Another car is where the thing is about to be. */
  private blocked(ctx: GameContext, { item, car }: Drag): boolean {
    const r = item.def.size * 1.2;
    return ctx.vehicles.some((o) => {
      if (o === car || Math.abs(o.position.z - item.position.z) > 12) return false;
      const l = o.toLocal(item.position, B), s = o.spec;
      return Math.abs(l.x) < s.width / 2 + r * 0.6 && Math.abs(l.z) < s.length / 2 + r && l.y < s.height;
    });
  }

  /** Worn loose. What lies under the car goes on under it and comes out behind, the rest slips off to one side. What is made of planks falls apart. */
  private lose(ctx: GameContext, d: Drag): void {
    const { item, car } = d, v = car.velocity, r = ctx.random, { breakAt, breaks } = item.def;
    if (d.under) this.free(ctx, d, A.copy(v).multiplyScalar(0.72), true);
    else {
      // Quick enough to be out of the way before the car has caught up with it, or it is pushed along for ever.
      const side = (Math.sign(d.x) || 1) * (4 + 2.5 * r());
      this.free(ctx, d, A.copy(v).multiplyScalar(1.03).add(B.set(car.forward.z * side, 1.4 + r(), -car.forward.x * side)));
    }
    if (breakAt && breaks) ctx.events.emit('itemHitWorld', { item, point: this.scraped, normal: A.set(0, 1, 0), impulse: breakAt * 1.3, speed: car.speed, surface: 'asphalt' });
  }

  /** An ordinary thing again, on its way with this speed. */
  private free(ctx: GameContext, d: Drag, way: Vector3, below = false): void {
    const { item, car } = d, { body } = item, r = ctx.random, w = below ? 1 : 5;
    P.copy(item.position); Q.copy(item.object.quaternion);
    body.removed = false; ctx.physics.add(body); body.mode = 'soft'; body.wake();
    this.pose(item, way.x, way.y, way.z, (r() - 0.5) * w, (r() - 0.5) * w * 1.5, (r() - 0.5) * w);
    // The bent nose of the car must not catch it at once again.
    if (d.under || d.wear > d.stays) { body.spares = car.body; this.freed.push({ item, car, left: d.under ? 2.5 : 0.5 }); }
    this.drop(d);
  }

  private drop(d: Drag): void { d.over = true; d.item.aboard = null; this.caught.splice(this.caught.indexOf(d), 1); }

  clear(): void { for (const d of [...this.caught]) this.drop(d); this.met.length = this.freed.length = 0; }
}
