import { Quaternion, Vector3 } from 'three';
import type { GameContext } from '../core/context';
import type { Crowd } from '../drivers/people/crowd';
import type { Vehicle } from '../vehicles/vehicle';
import { groundHeight, RAIL_X } from '../world/road';
import type { Act } from './acts';
import { ambush, Bust, BUST, CHARGE, CHUCKLE, FARTS, LINE } from './bust';
import { Cop } from './cop';
import type { Figure } from './figure';
import type { Street } from './hijack';
import { footing, TOP, type Route, type Runner, type Trunk } from './runner';
import { frame, smooth, SUN, type View } from './shots';

const FADE = 0.7;
/** Seconds after the hit at which the camera cuts in close. */
const CLOSE = 1.15;
/** How far he gets from the car, at least and at most, and how much further he would have gone. */
const NEAR = 6, FAR = 10, ON = 9;
const P = new Vector3(), Q = new Vector3(), TURN = new Quaternion();
/** The road is flat however far along it they are; the bridge only stands at the start. */
const ground = (x: number, z: number) => (Math.abs(x) < RAIL_X + 0.4 ? 0 : Math.abs(z) < 60 ? footing(x, z) : groundHeight(x, z));

/** Everything near a car that nobody can run or fall through, as posts: cars are three in a row. */
export function posts(car: Vehicle, vehicles: readonly Vehicle[]): Trunk[] {
  const out: Trunk[] = [];
  for (const v of vehicles) {
    if (v.position.distanceTo(car.position) > 40) continue;
    const r = v.spec.width / 2 + 0.1, reach = v.spec.length / 2 - r;
    for (const k of [-1, 0, 1]) { v.toWorld(0, 0, k * reach, P); out.push({ x: P.x, z: P.z, r }); }
  }
  return out;
}

/** The emptiest way to run from the driver's door: a straight line that stays on this side of the road. */
export function bolt(car: Vehicle, obstacles: readonly Trunk[]): Route {
  const s = car.spec, from = car.toWorld(s.width / 2 + 0.75, 0, s.seat[2], new Vector3()).setY(0), side = Math.sign(car.position.x) || 1;
  const out = Math.atan2(from.x - car.position.x, from.z - car.position.z);
  let best = out, top = -Infinity;
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2, x = Math.sin(a), z = Math.cos(a);
    // Away from the car, and rather along the road than across it.
    let score = 0.7 * Math.cos(a - out) + 1.1 * Math.abs(z);
    for (let d = 0; d <= FAR + 3; d += 0.5) {
      const px = from.x + x * d, pz = from.z + z * d, across = px * side;
      if (across < 1.1 || across > RAIL_X - 0.7) score -= 1.5;
      if (d > 0.5) for (const t of obstacles) { const gap = Math.hypot(px - t.x, pz - t.z) - t.r; if (gap < 0.8) score -= (0.8 - gap) * 2; }
    }
    if (score > top) { top = score; best = a; }
  }
  const points = Array.from({ length: FAR + ON }, (_, d) => new Vector3(from.x + Math.sin(best) * d, 0, from.z + Math.cos(best) * d));
  return { points, offBridge: 0 };
}

/** The police have him: he jumps out of the car and gets a few skips away before one of them brings him down. */
export class Arrest implements Act {
  readonly group;
  told = false; done = false; dark = 0; shake = 1;
  private cop: Cop;
  private bust: Bust | null = null;
  private t = 0;
  private trap = { along: 0, yaw: 0 };
  private posts: Trunk[] = [];
  private lens = new Vector3();
  private close: { pos: Vector3; look: Vector3 } | null = null;
  private hat = { v: new Vector3(), spin: new Vector3(), p: new Vector3(), q: new Quaternion(), flying: false };

  constructor(private runner: Runner, private figure: Figure, private traffic: Street['traffic'], crowd: Crowd | null) {
    this.cop = new Cop(crowd);
    this.group = this.cop.group;
  }

  load(): Promise<void> { return this.cop.load(); }
  /** Without his files the policeman cannot come. */
  get ready(): boolean { return this.cop.ready; }

  /** Starts beside a car that stands still. Everything is worked out from where that is. */
  start(ctx: GameContext, car: Vehicle): void {
    this.clear();
    const r = this.runner, c = car.controls;
    car.pilot = 'player';
    // Unseen, behind the cut: whatever is left of its speed goes.
    if (car.speed > 0.3 && car.driven) car.place(car.position.x, car.position.z, Math.atan2(car.forward.x, car.forward.z), 0);
    c.throttle = c.steer = 0; c.brake = 1; c.door = 1; c.horn = false;
    this.figure.headless = false; this.figure.stow(car); this.figure.bareheaded = false;
    // The police have closed the road. Whoever was still coming is gone with the cut, whoever is past drives on.
    for (const n of [1, 2, 3]) this.traffic.closed.add(n * car.dir);
    for (const v of [...ctx.vehicles]) {
      const along = (v.position.z - car.position.z) * car.dir;
      if (v !== car && v.pilot === 'traffic' && !v.crashed && v.position.x * car.position.x > 0 && along < 22 && (along > -25 || v.speed > 1)) this.traffic.remove(ctx, v);
    }
    // Patrol cars that were still rolling up have arrived, so that none of them stops in front of the camera.
    for (const v of ctx.vehicles) if (v.pilot === 'police' && v.driven && v.speed < 7 && v.position.distanceTo(car.position) < 40) v.place(v.position.x, v.position.z, Math.atan2(v.forward.x, v.forward.z), 0);
    this.posts = posts(car, ctx.vehicles);
    const route = bolt(car, this.posts), [a, b] = route.points;
    r.place(a.x, a.z, Math.atan2(b.x - a.x, b.z - a.z));
    r.skip(route); r.skipTo(0.4);
    this.stand(car);
    this.trap = ambush((m) => r.sample(m, new Vector3()), NEAR, FAR, this.posts, ground, this.lens);
  }

  clear(): void {
    this.t = this.dark = 0; this.shake = 1; this.told = this.done = false; this.bust = this.close = null;
    this.traffic.closed.clear();
    this.cop.group.visible = false; this.figure.bareheaded = false; this.hat.flying = false;
  }

  /** Where the camera waits: to the side of where he will fall, with the car behind him and nothing in between. */
  private stand(car: Vehicle): void {
    const r = this.runner, mid = r.sample(NEAR + 1, new Vector3()), from = r.sample(0, new Vector3()), go = mid.clone().sub(from).setY(0).normalize();
    // Everywhere he is seen from here, from the first skip to the fall.
    const seen = [1, 4, NEAR + 1].map((m) => r.sample(m, new Vector3()));
    let top = -Infinity;
    for (const l of [1, -1]) for (const ahead of [-1, 1, 3, 5]) for (const out of [3.4, 4.2, 5.2]) {
      P.copy(mid).addScaledVector(go, ahead); P.x += go.z * l * out; P.z -= go.x * l * out;
      let score = P.dot(SUN) * 0.05 - (Math.abs(P.x) > RAIL_X - 0.4 ? 0.5 : 0) - (P.x * car.position.x < 0 ? 3 : 0) - Math.abs(ahead - 3) * 0.15;
      for (const t of this.posts) {
        if (Math.hypot(P.x - t.x, P.z - t.z) < t.r + 0.8) score -= 5;
        for (const s of seen) for (let k = 0.1; k < 0.95; k += 0.1) if (Math.hypot(P.x + (s.x - P.x) * k - t.x, P.z + (s.z - P.z) * k - t.z) < t.r + 0.2) score -= 0.5;
      }
      if (score > top) { top = score; this.lens.copy(P); }
    }
    this.lens.y = ground(this.lens.x, this.lens.z) + 1.15;
  }

  update(ctx: GameContext, dt: number, v: View): void {
    const r = this.runner, b0 = this.bust;
    this.t += dt;
    if (!b0) {
      r.update(dt);
      const chest = r.joints.chest.p;
      v.pos.copy(this.lens); v.look.copy(Q.copy(chest).setY(1.05)); v.fov = frame(v.pos.distanceTo(chest), 2.7); v.up = undefined; v.focus = undefined;
      if (this.t > 0.25 && this.t - dt <= 0.25) ctx.events.emit('voice', { kind: 'gasp', position: r.joints.head.p.clone(), pitch: 125, seconds: 0.4, seed: 7 });
      // The policeman sets off so that both get there at the same time.
      if (r.along >= this.trap.along - TOP * CHARGE) {
        this.bust = new Bust(r, this.cop, ground);
        this.bust.start(r.sample(this.trap.along, P), this.trap.yaw);
      }
    } else { r.update(dt); this.caught(ctx, dt, v, b0); }
    this.figure.follow(r);
    this.figure.group.visible = true;
    this.fly(dt);
  }

  draw(ctx: GameContext): void { if (this.bust) this.cop.draw(ctx.camera); }

  private caught(ctx: GameContext, dt: number, v: View, b: Bust): void {
    const was = b.t, e = ctx.events, now = (at: number) => was < at && b.t >= at, r = this.runner;
    if (was < 0) {
      // He may be a hair early or late: the policeman aims for where he really is.
      r.sample(r.along + r.speed * Math.max(0, -was), P); b.at.lerp(P, Math.min(1, dt * 12));
    }
    b.eye.copy(v.pos);
    b.update(dt);
    if (now(-CHARGE + 0.5)) e.emit('voice', { kind: 'shout', position: b.place(-8, 0, 1.6, new Vector3()), pitch: 104, seconds: 0.9, seed: 11 });
    if (now(0)) { e.emit('tackle', { position: r.joints.pelvis.p.clone() }); this.knockHat(b.yaw); }
    if (now(0.45)) e.emit('voice', { kind: 'groan', position: r.joints.head.p.clone(), pitch: 125, seconds: 0.8, seed: 5 });
    if (now(3.35)) e.emit('voice', { kind: 'gasp', position: b.head(new Vector3()), pitch: 125, seconds: 0.4, seed: 6 });
    if (now(LINE.at)) e.emit('voice', { kind: 'line', position: b.speaker(new Vector3()), pitch: 104, seconds: LINE.seconds });
    for (const f of FARTS) if (now(f.at)) e.emit('fart', { position: b.vent(new Vector3()), seconds: f.seconds });
    if (now(FARTS[0].at + FARTS[0].seconds + 0.1)) e.emit('voice', { kind: 'groan', position: b.head(new Vector3()), pitch: 130, seconds: 0.7, seed: 8 });
    if (now(CHUCKLE.at)) e.emit('voice', { kind: 'laugh', position: b.place(2.9, 0, 1.2, new Vector3()), pitch: 98, seconds: CHUCKLE.seconds, seed: 4 });
    this.told = b.t > 0.6;
    if (b.t < CLOSE) {
      // Stay where it is and let it happen.
      const chest = r.joints.chest.p;
      v.pos.copy(this.lens); v.look.lerp(Q.copy(chest).setY(1.05), Math.min(1, dt * 9)); v.fov = frame(v.pos.distanceTo(chest), 2.7);
      if (b.t > -0.1) v.look.lerp(b.place(1.6, 0, 0.5, Q), smooth((b.t + 0.1) / 0.5));
      if (b.t > 0) this.shake = 1 + 5 * Math.exp(-b.t * 5);
    } else this.closeUp(b, v);
    this.dark = smooth((b.t - (BUST - FADE * 1.3)) / FADE);
    this.done = b.t >= BUST;
  }

  /** Low beside them, on the side with the light. */
  private closeUp(b: Bust, v: View): void {
    if (!this.close) {
      const head = b.head(new Vector3());
      const score = (l: number) => {
        b.place(3.75, l * 2.9, 0, P);
        const inWay = this.posts.reduce((s, t) => s + (Math.hypot(P.x - t.x, P.z - t.z) < t.r + 0.7 || Math.hypot((head.x + P.x) / 2 - t.x, (head.z + P.z) / 2 - t.z) < t.r + 0.4 ? 3 : 0), 0);
        const beyond = Math.abs(P.x) < 0.9 || P.x * head.x < 0 || (Math.abs(P.x) > RAIL_X - 0.3 && Math.abs(head.x) < RAIL_X) ? 2 : 0;
        return Math.sign(P.sub(head).setY(0).dot(SUN)) - inWay - beyond;
      };
      const l = (b.lens = score(1) >= score(-1) ? 1 : -1), pos = b.place(3.75, l * 2.9, 0, new Vector3());
      // Over the grass, if that is where they are.
      pos.y = Math.max(pos.y, head.y - 0.1) + (Math.abs(pos.x) > RAIL_X ? 1.3 : 0.85);
      this.close = { pos, look: head.clone() };
    }
    const { pos, look } = this.close, near = smooth((b.t - 3.2) / 3.4);
    v.pos.copy(pos).lerp(look, 0.16 * near);
    v.look.copy(look); v.look.y += 0.52 + 0.1 * near;
    // Wide enough for him to stand up in, then in on the two of them.
    v.look.lerp(b.place(1.9, 0, 0.6, P), 1 - smooth((b.t - 1.4) / 1.8));
    v.fov = 46 - 12 * near;
    // In on his face while he speaks, and back out in time.
    const face = smooth((b.t - LINE.at + 0.65) / 0.7) * (1 - smooth((b.t - LINE.at - LINE.seconds) / 0.55));
    v.look.lerp(b.speaker(P), face); v.look.y += 0.03 * face; v.fov += (14.5 - v.fov) * face;
    this.shake = 0.8;
  }

  private knockHat(yaw: number): void {
    const h = this.hat, head = this.runner.joints.head;
    h.p.copy(head.p); h.q.copy(head.q); h.flying = true; this.figure.bareheaded = true;
    h.v.set(Math.sin(yaw + 0.5) * 2.6, 3.1, Math.cos(yaw + 0.5) * 2.6); h.spin.set(5, 7, -3);
  }

  private fly(dt: number): void {
    const h = this.hat;
    if (!h.flying) return;
    // The cap is modelled round the head joint's place at rest, some 20 cm above it.
    const rise = 0.2, low = ground(h.p.x, h.p.z) + 0.05 - rise;
    if (h.p.y > low || h.v.y > 0) {
      h.v.y -= 9.8 * dt; h.v.multiplyScalar(1 - 0.5 * dt); h.p.addScaledVector(h.v, dt);
      TURN.set(h.spin.x * dt / 2, h.spin.y * dt / 2, h.spin.z * dt / 2, 1).normalize(); h.q.premultiply(TURN).normalize();
    } else { h.p.y = low; h.v.set(0, 0, 0); TURN.set(0, h.q.y, 0, h.q.w); if (TURN.lengthSq() < 1e-4) TURN.set(0, 0, 0, 1); h.q.slerp(TURN.normalize(), Math.min(1, dt * 14)); }
    this.figure.placeHat(h.p, h.q, rise);
  }
}
