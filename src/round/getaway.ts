import { InstancedMesh, Mesh, Raycaster, Vector3, type Object3D } from 'three';
import type { GameContext } from '../core/context';
import type { Vehicle } from '../vehicles/vehicle';
import { BRIDGE } from '../world/road';
import type { Act } from './acts';
import { Boast } from './boast';
import type { Figure } from './figure';
import { findSpot, Hijack, type Street } from './hijack';
import { footing, planRoute, sideDir, type Runner, type Trunk } from './runner';
import type { Patrol } from './patrol';
import { sit } from './seat';
import { frame, smooth, SUN, type Shot, type View } from './shots';
import { Stance } from './stance';

/** Seconds on the bridge before the cut to the hill. */
const FIRST = 3.4;
/** Where he turns cartwheels: metres along the bridge, and metres before the guard rail. */
const ON_BRIDGE = 3.4, WHEELS = [19, 9.5];
/** The cut to the hill finds him this far from the rail, going down it this much quicker than he skips. */
const HILL = 25, PACE = 1.35;
/** Without a player to drive, the car is watched leaving for so long. */
const LEAVING = 4.2, FADE = 0.7;
/** The patrol car on the bridge: where it stops behind him, metres, how far off it comes into the picture and how fast. */
const BEHIND = 9.5, COMES_FROM = 44, COMES_AT = 19;
/** Seconds after that cut until he hears it, and until he runs. */
const GASP = 0.45, RUNS = 1.15;
const P = new Vector3(), Q = new Vector3();

interface Ground { trunks?: Trunk[]; group: Object3D }

/**
 * He dabs and laughs, skips off along the bridge, comes round and down the hill in cartwheels, jumps the guard rail
 * and takes somebody's car.
 */
export class Getaway implements Act {
  told = false; done = false; dark = 0; shake = 1;
  /** The car he took, once he sits in it. */
  get car(): Vehicle | null { return this.hijack?.car ?? null; }
  /** Drive off by himself at the end, when nobody else is going to. */
  alone = true;
  private t = 0;
  private part: 'gloat' | 'spotted' | 'bridge' | 'hill' | 'hijack' | 'leave' = 'gloat';
  private wheels: number[] = [];
  private hill: Shot | null = null;
  private hijack: Hijack | null = null;
  private floor: (x: number, z: number) => number = footing;
  private seat = new Stance();
  private rear: { pos: Vector3; look: Vector3 } | null = null;

  private readonly boast = new Boast();
  /** The end of the bridge he runs for: 1 toward +x. */
  private side: 1 | -1 = 1;
  private police: Patrol | null = null;

  constructor(private runner: Runner, private figure: Figure, private environment: Ground, private street: Street) {}

  /**
   * `parked` is how far along the bridge his bike and trailer reach, if he has one. `police` is the patrol car that comes
   * for him, from the side where the bike stands (`bike`, its x) unless he is beyond it: then the bike is out of reach.
   * With `gloated` he has had his laughs already.
   */
  start(ctx: GameContext, alone: boolean, { parked = null, police = null, bike = null, gloated = false }: { parked?: number | null; police?: Patrol | null; bike?: number | null; gloated?: boolean } = {}): void {
    this.clear(); this.parked = parked; this.police = police;
    this.alone = alone;
    const { x } = this.runner.pos;
    this.side = police && bike !== null ? (x > bike ? 1 : -1) : x >= 0 ? 1 : -1;
    this.away = findSpot(ctx, sideDir(this.side), this.street.drivers.everyone());
    if (gloated) this.next(police ? 'spotted' : 'bridge'); else this.boast.start(this.runner);
    if (gloated && !police) this.go();
  }
  private away = 34;
  private parked: number | null = null;

  clear(): void {
    this.t = this.dark = 0; this.shake = 1; this.told = this.done = false; this.part = 'gloat'; this.wheels = []; this.hill = this.rear = null;
    this.hijack?.clear(); this.hijack = null;
  }

  /** He is at the wheel, however much of the story has been seen. */
  settle(ctx: GameContext): Vehicle {
    this.hijack ??= new Hijack(this.runner, this.figure, this.street, this.side, this.away);
    return this.hijack.settle(ctx);
  }

  update(ctx: GameContext, dt: number, v: View): void {
    this.t += dt;
    if (this.part === 'gloat') this.gloat(ctx, dt, v);
    else if (this.part === 'spotted') this.spotted(ctx, dt, v);
    else if (this.part === 'bridge') this.bridge(dt, v);
    else if (this.part === 'hill') this.descend(ctx, dt, v);
    else if (this.part === 'hijack') this.rob(ctx, dt, v);
    else this.leave(dt, v);
    this.figure.follow(this.runner);
    this.figure.group.visible = true;
  }

  private next(part: Getaway['part']): void { this.part = part; this.t = 0; }

  /** He dabs, laughs three times at what he did, and only then thinks of leaving. */
  private gloat(ctx: GameContext, dt: number, v: View): void {
    this.runner.update(dt);
    this.boast.update(ctx, this.runner, dt, v);
    if (!this.boast.over) return;
    if (this.police) this.next('spotted'); else this.go();
  }

  /** A patrol car comes along the bridge behind him. The camera has jumped to where he will run. */
  private spotted(ctx: GameContext, dt: number, v: View): void {
    const r = this.runner, t = this.t;
    if (t - dt <= 0) this.police!.drive(ctx, this.side, r.pos.x - this.side * BEHIND, COMES_FROM, COMES_AT, true);
    if (t >= GASP && t - dt < GASP) {
      r.glance = 1.2;
      ctx.events.emit('voice', { kind: 'gasp', position: r.joints.head.p.clone(), pitch: 125, seconds: 0.5, seed: 4 });
    }
    r.update(dt);
    this.ahead(v);
    if (t >= RUNS) this.go();
  }

  /** In front of him and a little out on the road, looking back at him and whoever comes after him. */
  private ahead(v: View): void {
    const { side } = this, c = this.runner.joints.chest.p;
    v.pos.set(c.x + side * 4.6, BRIDGE.deck + 1.45, c.z - Math.sign(c.z) * 1.5);
    v.look.set(c.x - side * 3, BRIDGE.deck + 1.15, c.z - Math.sign(c.z) * 1.1); v.fov = 50; v.focus = 5.2;
  }

  private go(): void {
    const r = this.runner;
    this.floor = this.ground();
    this.hijack = new Hijack(r, this.figure, this.street, this.side, this.away);
    r.skip(planRoute(r.pos, this.environment.trunks ?? [], this.hijack.railZ, this.floor, this.parked, this.side));
    if (r.route!.offBridge > ON_BRIDGE + 5) this.wheels = [ON_BRIDGE];
    this.next('bridge');
  }

  private skip(dt: number): void {
    const r = this.runner;
    if (this.wheels.length && r.along >= this.wheels[0]) { this.wheels.shift(); r.cartwheel(); }
    r.update(dt);
  }

  /** He turns and skips off along the bridge. */
  private bridge(dt: number, v: View): void {
    const r = this.runner, t = this.t;
    this.skip(dt);
    const chest = r.joints.chest.p, e = smooth(t / FIRST);
    if (this.police) this.ahead(v);
    else {
      v.look.lerp(Q.copy(chest).setY(Math.max(chest.y, r.pos.y + 1) + 0.02), Math.min(1, dt * 7));
      v.pos.x += (chest.x - v.pos.x) * dt * 0.35 * e;
      v.fov += (frame(v.pos.distanceTo(chest), 2.6) - v.fov) * Math.min(1, dt * 3);
    }
    if (t < FIRST) return;
    v.focus = undefined;
    // Cut to the foot of the hill, with him on his way down.
    r.skipTo(Math.max(r.route!.offBridge + 2, r.length - HILL), PACE);
    this.wheels = WHEELS.map((w) => r.length - w).filter((w) => w > r.along + 1);
    this.hill = this.fromBelow();
    this.next('hill');
  }

  private descend(ctx: GameContext, dt: number, v: View): void {
    const r = this.runner;
    this.skip(dt);
    this.shake = 1.4;
    this.hill!.at(this.t, v);
    if ((r.along < r.length - 0.8 || r.upsideDown) && this.t < 14) return;
    this.hijack!.start(ctx);
    this.next('hijack');
  }

  private rob(ctx: GameContext, dt: number, v: View): void {
    const h = this.hijack!;
    this.shake = 1.2;
    h.update(ctx, dt, v);
    if (h.part === 'seat' && !this.alone) this.dark = smooth((h.t - 1.65) / 0.35);
    if (!h.ready) return;
    h.settle(ctx); h.clear();
    if (this.alone) this.next('leave'); else this.done = true;
  }

  /** Off down the road, with the car's owner left behind. */
  private leave(dt: number, v: View): void {
    const car = this.car!, c = car.controls, t = this.t, r = this.runner;
    c.brake = 0; c.throttle = Math.min(1, t * 2);
    const want = Math.max(-0.06, Math.min(0.06, ((car.position.x - SHOULDER_AIM * Math.sign(car.position.x)) * car.forward.z) * -0.02 - Math.sin(Math.atan2(car.forward.x, car.forward.z * car.dir)) * car.dir * 0.8));
    c.steer += (want - c.steer) * Math.min(1, dt * 3);
    r.hold = sit(car, this.seat); r.held = 1; r.update(dt);
    if (!this.rear) { this.rear = { pos: car.toWorld(1.9, 1.5, -7.2, new Vector3()), look: car.position.clone().setY(0.9) }; }
    v.pos.copy(this.rear.pos); v.look.copy(this.rear.look.lerp(P.copy(car.position).setY(0.9), Math.min(1, dt * 6))); v.fov = 44 - 12 * smooth(t / LEAVING);
    this.told = t > 1;
    this.dark = smooth((t - (LEAVING - FADE * 1.4)) / FADE);
    this.done = t >= LEAVING;
  }

  /** Ground height as drawn: the terrain mesh is coarser than the formula behind it. */
  private ground(): (x: number, z: number) => number {
    const solid = this.environment.group.children.filter((o) => (o as Mesh).isMesh && !(o as InstancedMesh).isInstancedMesh);
    const ray = new Raycaster(), memo = new Map<number, number>(), down = new Vector3(0, -1, 0);
    const corner = (i: number, k: number) => {
      const key = i * 4096 + k;
      let y = memo.get(key);
      if (y === undefined) {
        const guess = footing(i, k);
        ray.set(P.set(i, guess + 1.2, k), down); ray.far = 2.4;
        const hit = ray.intersectObjects(solid, false)[0];
        memo.set(key, (y = hit ? hit.point.y : guess));
      }
      return y;
    };
    return (x, z) => {
      if (Math.abs(x) < BRIDGE.reach + 2 && Math.abs(z) < BRIDGE.halfWidth + 0.2) return footing(x, z);
      const i = Math.floor(x), k = Math.floor(z), u = x - i, w = z - k;
      return (corner(i, k) * (1 - u) + corner(i + 1, k) * u) * (1 - w) + (corner(i, k + 1) * (1 - u) + corner(i + 1, k + 1) * u) * w;
    };
  }

  /** From beside the guard rail, looking back up the hill and the bridge he comes from. He passes close by. */
  private fromBelow(): Shot {
    const r = this.runner, trunks = this.environment.trunks ?? [], end = r.sample(r.length, new Vector3()), back = r.sample(r.length - 9, new Vector3()).sub(end).setY(0).normalize();
    const start = r.pos.clone(), pos = new Vector3(), side = new Vector3(back.z, 0, -back.x);
    let top = -Infinity;
    for (const l of [1, -1]) for (const out of [2.4, 3.2]) for (const up of [3, 5, 7]) {
      P.copy(end).addScaledVector(back, up).addScaledVector(side, l * out);
      let score = Math.sign(Q.copy(P).sub(end).dot(SUN)) * 0.4 - Math.abs(up - 5) * 0.1 - (Math.abs(P.x) < Math.abs(end.x) - 0.2 ? 2 : 0);
      for (const t of trunks) for (let k = 0; k < 1; k += 0.1) if (Math.hypot(P.x + (start.x - P.x) * k - t.x, P.z + (start.z - P.z) * k - t.z) < t.r + (k ? 0.4 : 1.2)) score -= 1;
      if (score > top) { top = score; pos.copy(P); }
    }
    pos.y = this.floor(pos.x, pos.z) + 1.2;
    const look = r.joints.chest.p.clone();
    let last = 0;
    return {
      seconds: 8,
      at: (t, v) => {
        const dt = Math.max(0, t - last); last = t;
        const c = r.joints.chest.p;
        look.lerp(Q.set(c.x, Math.max(c.y, r.pos.y + 0.9) + 0.1, c.z), Math.min(1, dt * 9));
        v.pos.copy(pos); v.look.copy(look); v.fov = Math.max(26, frame(pos.distanceTo(c), 3.4));
      },
    };
  }
}
/** Back into the nearest lane. */
const SHOULDER_AIM = 10.9;
