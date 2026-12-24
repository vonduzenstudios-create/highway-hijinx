import { Group, InstancedMesh, Mesh, Quaternion, Raycaster, Vector3, type Object3D } from 'three';
import type { GameContext } from '../core/context';
import type { Crowd } from '../drivers/people/crowd';
import { BRIDGE } from '../world/road';
import type { Act } from './acts';
import { ambush, Bust, BUST, CHARGE, CHUCKLE, FARTS } from './bust';
import { Cop } from './cop';
import type { Figure } from './figure';
import { GLOAT, LAUGHS } from './gloat';
import { footing, planRoute, TOP, type Runner, type Trunk } from './runner';
import { smooth, type Shot, type View } from './shots';

export const SUN = new Vector3(0.62, 0.56, 0.62).normalize();
const FADE = 0.7;
/** Seconds on the bridge, and seconds among the trees when nobody stops him. */
const FIRST = 3.7, SECOND = 9.6;
/** Where he turns cartwheels: metres along the bridge, and metres after the cut. */
const ON_BRIDGE = 3.4, WHEELS = [6.5, 14, 23];
/** Seconds after the hit at which the camera cuts in close. */
const CLOSE = 1.15;
const P = new Vector3(), Q = new Vector3();
/** The lens that shows `tall` metres at a distance, within reason. */
const frame = (distance: number, tall: number) => Math.min(46, Math.max(20, (Math.atan(tall / 2 / distance) * 360) / Math.PI));

interface Ground { trunks?: Trunk[]; group: Object3D }

/**
 * The end of a round: he dabs and laughs, skips off along the bridge, turns cartwheels through the grass and
 * either vanishes among the trees or meets a policeman.
 */
export class Getaway implements Act {
  /** Things drawn only here. */
  readonly group = new Group();
  busted = false;
  /** Whether it is clear by now how it ended. */
  told = false;
  done = false;
  /** How dark the picture should be for the fade at the end, and how unsteady the camera. */
  dark = 0; shake = 1;
  private t = 0;
  private gloating = true;
  private passing: Shot | null = null;
  private wheels: number[] = [];
  private cop: Cop;
  private bust: Bust | null = null;
  private trap = { along: 0, yaw: 0 };
  private close: { pos: Vector3; look: Vector3 } | null = null;
  private floor: (x: number, z: number) => number = footing;
  private hat = { v: new Vector3(), spin: new Vector3(), p: new Vector3(), q: new Quaternion(), flying: false };

  constructor(private runner: Runner, private figure: Figure, private environment: Ground, crowd: Crowd | null) {
    this.cop = new Cop(crowd);
    this.group.add(this.cop.group);
  }

  load(): Promise<void> { return this.cop.load(); }

  start(busted: boolean): void {
    this.clear();
    // Without his files the policeman cannot come.
    this.busted = busted && this.cop.ready;
    this.runner.gloat();
  }

  /** Everybody off the stage. */
  clear(): void {
    this.t = this.dark = 0; this.shake = 1; this.gloating = true; this.told = this.done = this.busted = false;
    this.passing = this.bust = this.close = null; this.wheels = [];
    this.cop.group.visible = false; this.figure.bareheaded = false; this.hat.flying = false;
  }

  /** Moves everyone on and points the camera. */
  update(ctx: GameContext, dt: number, v: View): void {
    this.t += dt;
    if (this.gloating) this.gloat(ctx, dt, v); else this.flee(ctx, dt, v);
    this.figure.follow(this.runner);
    this.figure.group.visible = true;
    this.fly(dt);
  }

  draw(ctx: GameContext): void { if (this.bust) this.cop.draw(ctx.camera); }

  /** He dabs, laughs three times at what he did, and only then thinks of leaving. */
  private gloat(ctx: GameContext, dt: number, v: View): void {
    const r = this.runner, t = this.t;
    r.update(dt);
    LAUGHS.forEach((l, i) => {
      if (t < l.at || t - dt >= l.at) return;
      const mouth = r.joints.head.p.clone().add(Q.set(Math.sin(r.yaw) * 0.12, 0.1, Math.cos(r.yaw) * 0.12));
      ctx.events.emit('voice', { kind: 'laugh', position: mouth, pitch: 125, seconds: l.seconds, seed: i + 1 });
    });
    // The camera snaps in with the dab and creeps closer while he laughs.
    const chest = r.joints.chest.p;
    v.look.lerp(Q.copy(chest).setY(r.pos.y + 1.36), Math.min(1, dt * 5));
    v.fov = 38 - 17 * smooth((t - 0.34) / 0.36) - 4 * smooth((t - 1.7) / 3.5);
    if (t < GLOAT) return;
    this.gloating = false; this.t = 0;
    this.floor = this.ground();
    r.skip(planRoute(r.pos, this.environment.trunks ?? [], this.floor));
    if (r.route!.offBridge > ON_BRIDGE + 5) this.wheels = [ON_BRIDGE];
  }

  /** He turns, skips along the bridge, then past a camera waiting where the grass begins. */
  private flee(ctx: GameContext, dt: number, v: View): void {
    const r = this.runner, t = this.t;
    if (t >= FIRST && !this.passing) this.cutToWoods();
    if (this.wheels.length && r.along >= this.wheels[0]) { this.wheels.shift(); r.cartwheel(); }
    if (this.passing && !this.bust && t > FIRST + 7 && t - dt <= FIRST + 7) r.glance = 1.2;
    r.update(dt);
    const chest = r.joints.chest.p;
    if (!this.passing) {
      const e = smooth(t / FIRST);
      v.look.lerp(Q.copy(chest).setY(Math.max(chest.y, r.pos.y + 1) + 0.02), Math.min(1, dt * 7));
      v.pos.x += (chest.x - v.pos.x) * dt * 0.35 * e;
      v.fov += (frame(v.pos.distanceTo(chest), 2.6) - v.fov) * Math.min(1, dt * 3);
      return;
    }
    this.shake = 1.6;
    // The policeman sets off so that both get there at the same time.
    if (this.busted && !this.bust && r.along >= this.trap.along - TOP * CHARGE) {
      this.bust = new Bust(r, this.cop, this.floor);
      this.bust.start(r.sample(this.trap.along, P), this.trap.yaw);
    }
    if (this.bust) this.caught(ctx, dt, v, this.bust);
    else {
      this.passing.at(t - FIRST, v);
      if (this.busted) return;
      this.told = t > FIRST + SECOND - 3.4;
      this.dark = smooth((t - (FIRST + SECOND - FADE * 1.4)) / FADE);
      this.done = t >= FIRST + SECOND;
    }
  }

  private cutToWoods(): void {
    const r = this.runner;
    r.skipTo(Math.max(r.along, r.route!.offBridge - 4));
    const start = r.along;
    this.passing = this.passBy();
    this.wheels = WHEELS.map((w) => start + w);
    if (!this.busted) return;
    // One cartwheel, a few happy skips, and that is as far as he gets.
    this.wheels.length = 1;
    this.passing.at(0, SPOT);
    this.trap = ambush((m) => r.sample(m, new Vector3()), start + 15, start + 22, this.environment.trunks ?? [], this.floor, SPOT.pos);
  }

  private caught(ctx: GameContext, dt: number, v: View, b: Bust): void {
    const was = b.t, e = ctx.events, now = (at: number) => was < at && b.t >= at, r = this.runner;
    if (was < 0) {
      // He may be a hair early or late: the policeman aims for where he really is.
      r.sample(r.along + r.speed * Math.max(0, -was), P); b.at.lerp(P, Math.min(1, dt * 12));
    }
    b.update(dt);
    if (now(-CHARGE + 0.5)) e.emit('voice', { kind: 'shout', position: b.place(-8, 0, 1.6, new Vector3()), pitch: 104, seconds: 0.9, seed: 11 });
    if (now(0)) { e.emit('tackle', { position: r.joints.pelvis.p.clone() }); this.knockHat(b.yaw); }
    if (now(0.45)) e.emit('voice', { kind: 'groan', position: r.joints.head.p.clone(), pitch: 125, seconds: 0.8, seed: 5 });
    if (now(3.45)) e.emit('voice', { kind: 'gasp', position: b.head(new Vector3()), pitch: 125, seconds: 0.4, seed: 6 });
    for (const f of FARTS) if (now(f.at)) e.emit('fart', { position: b.vent(new Vector3()), seconds: f.seconds });
    if (now(FARTS[0].at + FARTS[0].seconds + 0.1)) e.emit('voice', { kind: 'groan', position: b.head(new Vector3()), pitch: 130, seconds: 0.7, seed: 8 });
    if (now(CHUCKLE.at)) e.emit('voice', { kind: 'laugh', position: b.head(new Vector3()).setY(P.y + 1.2), pitch: 98, seconds: CHUCKLE.seconds, seed: 4 });
    this.told = b.t > 0.6;
    if (b.t < CLOSE) {
      // Stay behind and let it happen.
      this.passing!.at(this.t - FIRST, v);
      if (b.t > -0.1) v.look.lerp(b.place(1.6, 0, 0.6, Q), smooth((b.t + 0.1) / 0.5));
      if (b.t > 0) this.shake = 1.6 + 5 * Math.exp(-b.t * 5);
    } else this.closeUp(b, v);
    this.dark = smooth((b.t - (BUST - FADE * 1.3)) / FADE);
    this.done = b.t >= BUST;
  }

  /** Low in the grass beside them, on the side with the light. */
  private closeUp(b: Bust, v: View): void {
    if (!this.close) {
      const head = b.head(new Vector3()), trunks = this.environment.trunks ?? [];
      const score = (l: number) => { b.place(2.4, l * 3.1, 0, P); return Math.sign(P.sub(head).setY(0).dot(SUN)) - trunks.reduce((s, t) => s + (Math.hypot(head.x + P.x / 2 - t.x, head.z + P.z / 2 - t.z) < 1.9 ? 3 : 0), 0); };
      const l = (b.lens = score(1) >= score(-1) ? 1 : -1), pos = b.place(3.75, l * 2.9, 0, new Vector3());
      pos.y = Math.max(pos.y, head.y - 0.1) + 1.3; // over the grass
      this.close = { pos, look: head.clone() };
    }
    const { pos, look } = this.close, near = smooth((b.t - 3.2) / 3.4);
    v.pos.copy(pos).lerp(look, 0.16 * near);
    v.look.copy(look); v.look.y += 0.52 + 0.1 * near;
    // Wide enough for him to stand up in, then in on the two of them.
    v.look.lerp(b.place(1.9, 0, 0.6, P), 1 - smooth((b.t - 1.4) / 1.8));
    v.fov = 46 - 12 * near;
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
    const rise = 0.2, low = this.floor(h.p.x, h.p.z) + 0.05 - rise;
    if (h.p.y > low || h.v.y > 0) {
      h.v.y -= 9.8 * dt; h.v.multiplyScalar(1 - 0.5 * dt); h.p.addScaledVector(h.v, dt);
      TURN.set(h.spin.x * dt / 2, h.spin.y * dt / 2, h.spin.z * dt / 2, 1).normalize(); h.q.premultiply(TURN).normalize();
    } else { h.p.y = low; h.v.set(0, 0, 0); TURN.set(0, h.q.y, 0, h.q.w); if (TURN.lengthSq() < 1e-4) TURN.set(0, 0, 0, 1); h.q.slerp(TURN.normalize(), Math.min(1, dt * 14)); }
    this.figure.placeHat(h.p, h.q, rise);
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
      if (Math.abs(x) < BRIDGE.reach + 2) return footing(x, z);
      const i = Math.floor(x), k = Math.floor(z), u = x - i, w = z - k;
      return (corner(i, k) * (1 - u) + corner(i + 1, k) * u) * (1 - w) + (corner(i, k + 1) * (1 - u) + corner(i + 1, k + 1) * u) * w;
    };
  }

  private passBy(): Shot {
    const r = this.runner, trunks = this.environment.trunks ?? [], start = r.along, spot = Math.min(r.length - 12, start + 13);
    const here = r.sample(spot, new Vector3()), ahead = r.sample(spot + 1.5, new Vector3()).sub(here).setY(0).normalize();
    // Stand on the sunny side of his path, unless a tree is there.
    const side = new Vector3(ahead.z, 0, -ahead.x);
    if (side.dot(SUN) < 0) side.negate();
    const free = (s: number) => trunks.every((t) => Math.hypot(here.x + side.x * s - t.x, here.z + side.z * s - t.z) > t.r + 1.2);
    const s = free(2.7) ? 2.7 : -2.7, { floor } = this;
    const base = here.clone().addScaledVector(side, s), look = r.pos.clone().setY(r.pos.y + 1.2);
    let push = 0, last = 0;
    return {
      seconds: 8.4,
      at: (t, out) => {
        const dt = Math.max(0, t - last); last = t;
        const c = r.joints.chest.p;
        // Once he is past, drift after him, slower than he goes.
        const past = Math.max(0, r.along - spot - 1);
        push += (Math.min(past * 0.66, 30) - push) * Math.min(1, dt * 1.6);
        const m = Math.min(r.length, spot + push), k = 1 - 0.65 * smooth(push / 9);
        r.sample(m, out.pos).addScaledVector(side, s * k).addScaledVector(Q.copy(base).sub(here).addScaledVector(side, -s), 1 - smooth(push / 5));
        for (const q of trunks) {
          const dx = out.pos.x - q.x, dz = out.pos.z - q.z, d = Math.hypot(dx, dz), w = q.r + 0.9;
          if (d < w && d > 1e-3) { out.pos.x = q.x + (dx / d) * w; out.pos.z = q.z + (dz / d) * w; }
        }
        out.pos.y = floor(out.pos.x, out.pos.z) + 1.25 + 0.9 * smooth(push / 12);
        look.lerp(Q.set(c.x, c.y - 0.12, c.z), Math.min(1, dt * 9));
        out.look.copy(look);
        out.fov = frame(out.pos.distanceTo(c), 2.3 + 1.2 * smooth(past / 20));
      },
    };
  }
}
const TURN = new Quaternion();
const SPOT: View = { pos: new Vector3(), look: new Vector3(), fov: 40 };
