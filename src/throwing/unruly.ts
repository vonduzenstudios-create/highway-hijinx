import { Vector3 } from 'three';
import type { GameContext } from '../core/context';
import type { Vehicle } from '../vehicles/vehicle';
import { groundHeight, RAIL_X } from '../world/road';
import type { Item } from './item';

/** Thick smoke on the road. */
export interface Cloud { at: Vector3; radius: number; /** Half its length along the road: passing cars drag it out. */ long: number; left: number }
/** Bees: where the middle of them is, how many are left (0..1) and the car they are in, if any. */
export interface Swarm { at: Vector3; amount: number; car: Vehicle | null; left: number }

interface Jet { item: Item; age: number; swerve: Vector3 }
interface Tank { item: Item; age: number; heat: number; fuse: number }
interface Crate { item: Item; left: number; next: number; shot: number }
interface Rocket { at: Vector3; v: Vector3; left: number; color: number }

/** Push of a snapped valve on a full cylinder, N, and the time after which a third of it is left. */
const THRUST = 640, EMPTIES = 1.5;
/** Speed a tank that blows up gives a car right beside it, m/s, and how far off it still pushes. */
const POWER = 6.5, REACH = 9;
/** Gas that leaks beside live engines catches light this often. */
const CATCHES = 0.7;
const SMOKES = 15, WIDE = 8.5, LONG = 17;
const COLORS = [0xff4a2a, 0x3f9bff, 0xffd84a, 0x58ff7a, 0xff5ad0, 0xffffff];
const P = new Vector3(), D = new Vector3(), Q = new Vector3();

/** Things that keep going once they are down: gas, rockets, smoke and bees. `Tricks` runs it. */
export class Unruly {
  readonly clouds: Cloud[] = [];
  readonly swarms: Swarm[] = [];
  private jets: Jet[] = [];
  private tanks: Tank[] = [];
  private crates: Crate[] = [];
  private rockets: Rocket[] = [];
  private cans: { item: Item; cloud: Cloud }[] = [];
  /** Burning petrol, and people outside their cars. The game hands both over once. */
  hearths: readonly { at: Vector3; radius: number; heat: number }[] = [];
  outside: () => Iterable<{ position: Vector3 }> = () => [];

  start(ctx: GameContext, item: Item): void {
    const r = ctx.random, vents = (seconds: number, what: 'gas' | 'smoke') => ctx.events.emit('itemVents', { item, seconds, what });
    switch (item.def.trick) {
      case 'jet': this.jets.push({ item, age: 0, swerve: new Vector3(r() - 0.5, r() - 0.5, r() - 0.5).multiplyScalar(3) }); vents(EMPTIES * 2.2, 'gas'); break;
      case 'gas': this.tanks.push({ item, age: 0, heat: 0, fuse: r() < CATCHES ? 0.35 + r() * 1.3 : Infinity }); vents(4, 'gas'); break;
      case 'fireworks': this.crates.push({ item, left: 26, next: 0.35, shot: 0 }); break;
      case 'smoke': { const cloud = { at: item.position.clone(), radius: 0.5, long: 0.5, left: SMOKES + 5 }; this.clouds.push(cloud); this.cans.push({ item, cloud }); vents(SMOKES, 'smoke'); break; }
      case 'bees': this.swarms.push({ at: item.position.clone().setY(Math.max(1, item.position.y)), amount: 1, car: null, left: 24 }); break;
    }
  }

  step(ctx: GameContext, dt: number): void {
    const here = (i: Item) => ctx.items.includes(i);
    this.jets = this.jets.filter((j) => here(j.item) && (j.age += dt) < EMPTIES * 3);
    for (const j of this.jets) this.push(j, dt);
    this.tanks = this.tanks.filter((t) => here(t.item) && !this.cook(ctx, t, dt));
    // A whole tank in the flames goes up as well, only later.
    for (const i of ctx.items) if (i.def.trick === 'gas' && !i.spent && this.near(ctx, i.position)) { i.spent = true; this.tanks.push({ item: i, age: 0, heat: 0, fuse: Infinity }); }
    this.crates = this.crates.filter((c) => here(c.item) && c.left > 0);
    for (const c of this.crates) this.shoot(ctx, c, dt);
    this.rockets = this.rockets.filter((q) => this.fly(ctx, q, dt));
    for (const c of this.cans) if (here(c.item)) {
      // A tin that a car takes along leaves its cloud behind.
      D.subVectors(c.item.position, c.cloud.at); c.cloud.at.addScaledVector(D, Math.min(1, (6 * dt) / (D.length() || 1)));
    }
    for (const c of this.clouds) {
      c.left -= dt;
      if (c.left > 5) { const k = Math.min(1, dt * 0.45); c.radius += (WIDE - c.radius) * k; c.long += (LONG - c.long) * k; }
    }
    drop(this.clouds, (c) => c.left > 0); this.cans = this.cans.filter((c) => c.cloud.left > 0);
    for (const s of this.swarms) this.hunt(ctx, s, dt);
    drop(this.swarms, (s) => s.left > 0);
  }

  /** The gas goes out at the valve end, the cylinder goes the other way. */
  private push(j: Jet, dt: number): void {
    const { body, def } = j.item, { v, n } = body, a = (THRUST * Math.exp(-j.age / EMPTIES) * dt) / def.mass;
    j.item.toWorld(D.set(0, -1, 0), P).sub(j.item.position);
    // Never quite straight, so it corkscrews.
    j.item.toWorld(Q.copy(j.swerve).multiplyScalar(0.1 * a), D).sub(j.item.position);
    if (body.mode === 'asleep') body.wake();
    for (let i = 0; i < n; i++) {
      const k = i * 3, side = Math.sign(i - n / 2 + 0.5);
      v[k] += P.x * a + D.x * side; v[k + 1] += P.y * a + D.y * side; v[k + 2] += P.z * a + D.z * side;
    }
  }

  /** Is there anything here that would light gas? */
  private near(ctx: GameContext, p: Vector3): boolean {
    return this.hearths.some((h) => h.heat > 0.3 && Math.hypot(h.at.x - p.x, h.at.z - p.z) < h.radius + 0.4) || ctx.vehicles.some((v) => (v.fire > 0.2 || v.alight > 0.2) && v.position.distanceTo(p) < 3.2);
  }

  private cook(ctx: GameContext, t: Tank, dt: number): boolean {
    t.age += dt; if (this.near(ctx, t.item.position)) t.heat += dt;
    if (t.age < t.fuse && t.heat < 0.9) return false;
    this.blast(ctx, t.item.position.clone(), POWER);
    const i = ctx.items.indexOf(t.item);
    if (i >= 0) { ctx.items.splice(i, 1); ctx.physics.remove(t.item.body); ctx.scene.remove(t.item.object); }
    return true;
  }

  /** Throws about whatever stands near by. What it does to glass, people and drivers is up to those who own them. */
  blast(ctx: GameContext, at: Vector3, power: number): void {
    const shove = (x: Float64Array, v: Float64Array, n: number, speed: number, reach: number) => {
      for (let i = 0; i < n; i++) {
        // From below the middle, so that it lifts as well as pushes. The near side gets most of it, which is what turns cars over.
        const k = i * 3, dx = x[k] - at.x, dy = x[k + 1] - at.y + 0.9, dz = x[k + 2] - at.z, d = Math.hypot(dx, dy, dz) || 1, a = speed * Math.max(0, 1 - Math.max(0, d - 1) / reach) ** 1.4;
        v[k] += (dx / d) * a * 0.75; v[k + 1] += (0.45 + 0.55 * (dy / d)) * a; v[k + 2] += (dz / d) * a * 0.75;
      }
    };
    for (const v of ctx.vehicles) {
      if (v.position.distanceTo(at) > REACH + v.spec.length / 2) continue;
      if (v.driven || v.body.mode === 'asleep') { v.body.mode = 'soft'; v.body.wake?.(); }
      shove(v.body.x as never, v.body.v as never, v.body.n, power * Math.min(1.3, (1500 / v.spec.mass) ** 0.7), REACH);
    }
    for (const i of ctx.items) if (i.position.distanceTo(at) < REACH && i.position.distanceTo(at) > 0.1) { if (i.body.mode === 'asleep') i.body.wake(); shove(i.body.x as never, i.body.v as never, i.body.n, Math.min(16, power * (60 / (i.def.mass + 5)) ** 0.5), REACH); }
    ctx.events.emit('blast', { point: at, power });
  }

  private shoot(ctx: GameContext, c: Crate, dt: number): void {
    c.next -= dt;
    if (c.next > 0) return;
    const r = ctx.random; c.next = 0.1 + 0.32 * r(); c.left--;
    // Out of the top of the crate, whichever way that now points.
    const p = c.item.toWorld(P.set((r() - 0.5) * 0.4, 0.25, (r() - 0.5) * 0.25), new Vector3());
    const way = c.item.toWorld(D.set((r() - 0.5) * 2.4, 1, (r() - 0.5) * 2.4), Q).sub(c.item.position).normalize();
    if (way.y < -0.2) way.y *= -0.3;
    const v = way.clone().multiplyScalar(19 + 9 * r()), seconds = 0.35 + 0.5 * r();
    p.y = Math.max(0.15, p.y);
    this.rockets.push({ at: p.clone(), v: v.clone(), left: seconds, color: COLORS[Math.floor(r() * COLORS.length)] });
    ctx.events.emit('rocketFired', { point: p, velocity: v, seconds });
    // Each shot kicks the crate about.
    const b = c.item.body; if (b.mode === 'asleep') b.wake();
    for (let i = 0; i < b.n; i++) for (let a = 0; a < 3; a++) b.v[i * 3 + a] -= way.getComponent(a) * 1.1 + (r() - 0.5) * 0.7;
  }

  /** Rockets skip off the road and burst on whatever they meet. */
  private fly(ctx: GameContext, q: Rocket, dt: number): boolean {
    q.left -= dt; q.v.y -= 2.5 * dt; q.at.addScaledVector(q.v, dt);
    const floor = groundHeight(q.at.x, q.at.z) + 0.1;
    if (q.at.y < floor) { q.at.y = floor; q.v.y = Math.abs(q.v.y) * 0.4; }
    if (Math.abs(q.at.x) < RAIL_X && Math.abs(q.at.x) < 0.35 && q.at.y < 1) q.left = 0;
    for (const v of ctx.vehicles) if (v.position.distanceToSquared(q.at) < 49) {
      v.toLocal(q.at, P); const s = v.spec;
      if (Math.abs(P.x) < s.width / 2 && Math.abs(P.z) < s.length / 2 && P.y > 0.1 && P.y < s.height) q.left = 0;
    }
    if (q.left > 0) return true;
    ctx.events.emit('rocketBurst', { point: q.at, color: q.color });
    return false;
  }

  /** Bees go for whoever is nearest: into a car through its vents, or after someone on foot. */
  private hunt(ctx: GameContext, s: Swarm, dt: number): void {
    s.left -= dt; s.amount = Math.min(1, s.left / 4);
    let near = 13, to: Vector3 | null = null, car: Vehicle | null = null;
    for (const p of this.outside()) { const d = p.position.distanceTo(s.at); if (d < near) { near = d; to = P.copy(p.position).setY(p.position.y + 1.5); } }
    if (!to) for (const v of ctx.vehicles) {
      if (v.spec.crewless || v.pilot !== 'traffic') continue;
      // Once inside they stay with the car they are in.
      const d = v === s.car ? 0 : v.toLocal(s.at, D).setY(0).length() - v.spec.length / 2 + v.speed * 0.12;
      if (d < near) { near = d; car = v; }
    }
    if (car) {
      const [x, y, z] = car.spec.seat; to = car.toWorld(x * 0.7, y + 0.72, z + 0.25, P);
      if (car !== s.car && s.at.distanceTo(to) < 1.6) s.car = car;
      if (s.car === car) { s.at.copy(to); return; }
    }
    s.car = null;
    if (!to) return;
    // A bee does about 7 m/s. A swarm that rides along on the wind of a car does better.
    D.subVectors(to, s.at); const d = D.length(), step = Math.min(d, (car ? 7 + car.speed : 7) * dt);
    if (d > 1e-3) s.at.addScaledVector(D, step / d);
  }

  clear(): void { this.clouds.length = this.swarms.length = 0; this.jets = []; this.tanks = []; this.crates = []; this.rockets = []; this.cans = []; }
}

function drop<T>(list: T[], keep: (t: T) => boolean): void { for (let i = list.length - 1; i >= 0; i--) if (!keep(list[i])) list.splice(i, 1); }
