import { Mesh, InstancedMesh, Raycaster, Vector3, type Object3D } from 'three';
import type { GameContext, System } from '../core/context';
import type { GameEvents } from '../core/events';
import type { Player } from '../throwing/player';
import { BRIDGE } from '../world/road';
import { Figure } from './figure';
import { RoundHud } from './hud';
import { RoundRules } from './rules';
import { footing, planRoute, Runner, type Trunk } from './runner';
import { Witness } from './incident';
import { GLOAT, LAUGHS } from './gloat';
import { planReplay, Replay, type Eyes } from './replay';
import { revealShot, smooth, type Shot, type View } from './shots';
import { Tape, type Stage } from './tape';

/** `aftermath` is the instant replay and the flight back to the bridge. */
export type Phase = 'play' | 'aftermath' | 'getaway';

/** What the round needs from the rest of the game. */
export interface RoundHost extends Stage {
  player: Player;
  /** Tree trunks, and the solid ground to run on. */
  environment: { trunks?: Trunk[]; group: Object3D };
  /** The renderer's owner. Its depth of field is used when it has one. */
  gfx: object;
  /** Empties the road and fills it with fresh traffic. */
  restart(): void;
  /** Clears smoke, debris and sound, for a jump in time. */
  wipe(): void;
  /** Moves smoke and debris on without drawing them. */
  settle(dt: number): void;
}

const SUN = new Vector3(0.62, 0.56, 0.62).normalize();
const FADE = 0.7, DIP = 0.22;
interface Lens { post?: { focus: number | null } }
const P = new Vector3(), Q = new Vector3();

/**
 * The shape of a game: a handful of throws, the pile-up, an instant replay from several angles, the
 * character running for the trees, and a fresh road. Runs after Player so it can take the camera.
 */
export class RoundSystem implements System {
  phase: Phase = 'play';
  number = 1;
  /** Off for scripts that only want the sandbox. */
  enabled = true;
  readonly rules = new RoundRules();
  readonly runner = new Runner();
  private figure: Figure | null = null;
  private hud: RoundHud | null = null;
  readonly tape: Tape;
  readonly witness = new Witness();
  /** The replay while it runs. */
  private show: Replay | null = null;
  /** The flight back to the bridge after it. */
  private reveal: Shot | null = null;
  private clock = 0;
  /** Seconds since the getaway began. */
  private away = 0;
  private veil = 0;
  private skipAsked = false;
  private nextAsked = false;
  private hintUntil = 0;
  private lift = 0;
  private view: View = { pos: new Vector3(), look: new Vector3(), fov: 65 };
  private playFov = 65;
  private passing: Shot | null = null;

  constructor(private host: RoundHost) { this.tape = new Tape(host); }

  /** While true the simulation stands still and `replay` supplies the picture. */
  get replaying(): boolean { return !!this.show; }

  get cinematic(): boolean { return this.phase !== 'play'; }

  init(ctx: GameContext): void {
    const e = ctx.events, r = this.rules, playing = () => this.enabled && this.phase === 'play';
    this.hud = new RoundHud();
    this.figure = new Figure();
    this.figure.group.visible = false;
    ctx.scene.add(this.figure.group);
    this.hud.round(1); this.hud.throws(r.left);
    this.tape.listen(e); this.witness.listen(e, () => ctx.time);
    e.on('itemThrown', () => { if (playing()) { r.thrown(ctx.time); this.hud!.throws(r.left); } });
    // Counted through the aftermath too: the pile-up may still be growing.
    e.on('vehicleCrashed', ({ speed }) => { if (this.enabled) r.crashed(ctx.time, speed); });
    e.on('vehicleHit', ({ impulse, speed }) => { if (impulse > 2500 && speed > 3) r.bang(ctx.time, speed); });
    e.on('glassBroke', () => { r.tally.windows++; });
    e.on('wheelDetached', () => { r.tally.wheels++; });
    addEventListener('keydown', (k) => {
      if (k.repeat) return;
      if (this.cinematic && (k.code === 'Space' || k.code === 'Enter')) this.skipAsked = true;
      if (!this.cinematic && k.code === 'KeyE') this.nextAsked = true;
    });
  }

  /** Straight to a fresh road. */
  next(ctx: GameContext): void {
    this.endReplay(ctx);
    this.host.restart();
    this.tape.clear(); this.witness.clear(); this.reveal = null;
    this.rules.start();
    if (this.cinematic) this.number++;
    this.set(ctx, 'play');
    const p = this.host.player;
    p.enabled = p.armed = true;
    this.figure!.group.visible = false;
    ctx.camera.fov = this.playFov; ctx.camera.updateProjectionMatrix();
    this.focus(null);
    this.hud!.cinematic(false); this.hud!.report(null); this.hud!.say('');
    this.hud!.round(this.number); this.hud!.throws(this.rules.left);
    this.skipAsked = this.nextAsked = false;
  }

  /** Stops the world and shows what the player did, from several angles. */
  aftermath(ctx: GameContext): void {
    const player = this.host.player;
    this.playFov = ctx.camera.fov;
    player.enabled = false;
    this.set(ctx, 'aftermath');
    this.clock = this.lift = 0; this.reveal = null;
    // The character stays at the rail, watching, where the player stood.
    this.runner.stand(player.pos.x, player.pos.z, player.pos.z > 0 ? 0 : Math.PI);
    this.figure!.follow(this.runner);
    this.hud!.cinematic(true); this.hud!.say('');
    const what = this.witness.pick(this.tape.start, this.tape.end);
    if (!what) return;
    const people = this.host.drivers as Eyes;
    this.tape.open(ctx);
    this.show = new Replay(planReplay(what, this.tape, people, SUN), this.tape, people, () => this.host.wipe());
    this.figure!.group.visible = true;
  }

  /** Puts the next recorded frame in place. Stands in for the simulation; returns the game seconds shown. */
  replay(ctx: GameContext, realDt: number): number {
    const show = this.show!, dt = Math.min(0.1, realDt), before = show.angle;
    if (this.skipAsked) { this.skipAsked = false; this.endReplay(ctx); return 0; }
    const step = show.step(ctx, dt);
    if (show.done) { this.endReplay(ctx); return 0; }
    if (show.angle !== before) this.hud!.angle(show.angle!.name);
    return step;
  }

  /** Back to the present, with the road as littered as it was. */
  private endReplay(ctx: GameContext): void {
    if (!this.show) return;
    const people = this.host.drivers as Eyes, tape = this.tape;
    people.pointOfView = null;
    this.show = null;
    this.host.wipe();
    tape.seek(ctx, tape.end - 9);
    for (let t = tape.end - 9; t < tape.end; t += 0.12) { tape.play(ctx, t, true); this.host.settle(0.12); }
    tape.close(ctx);
    ctx.timeScale = 1;
    this.hud!.angle('');
    this.clock = 0;
  }

  private getaway(ctx: GameContext): void {
    this.set(ctx, 'getaway');
    this.away = 0; this.passing = null;
    this.hud!.report(null);
    this.runner.gloat();
  }

  private set(ctx: GameContext, phase: Phase): void {
    this.phase = phase;
    ctx.events.emit('roundPhase', { phase, round: this.number });
  }

  /** Ground height as drawn: the terrain mesh is coarser than the formula behind it. */
  private ground(): (x: number, z: number) => number {
    const solid = this.host.environment.group.children.filter((o) => (o as Mesh).isMesh && !(o as InstancedMesh).isInstancedMesh);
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

  render(ctx: GameContext, _dt: number, realDt: number): void {
    if (!this.enabled) return;
    const dt = Math.min(0.1, realDt), skip = this.skipAsked, ask = this.nextAsked;
    this.skipAsked = this.nextAsked = false;
    if (this.phase === 'play') this.play(ctx, dt, ask);
    else if (this.phase === 'aftermath') this.tour(ctx, dt, skip);
    else this.escape(ctx, dt, skip);
    if (this.phase === 'play') this.tape.record(ctx);
    this.hud!.fade(this.veil);
  }

  private play(ctx: GameContext, dt: number, ask: boolean): void {
    const r = this.rules, p = this.host.player, t = ctx.time;
    this.veil = Math.max(0, this.veil - dt / FADE);
    p.armed = r.left > 0;
    const verdict = r.verdict(t), seen = r.tally.wrecked > 0;
    if (verdict === 'missed') {
      r.refill(); this.hud!.throws(r.left);
      this.hud!.say('Clean miss. Grab some more.'); this.hintUntil = t + 3.5;
    } else if ((verdict === 'aftermath' && p.charge === 0) || (ask && seen)) { this.aftermath(ctx); return; }
    if (t > this.hintUntil) this.hud!.say(seen && r.throws >= 1 ? 'E for the replay' : '');
  }

  /** The replay, then the flight over the wreckage to the figure on the bridge. */
  private tour(ctx: GameContext, dt: number, skip: boolean): void {
    this.runner.update(dt);
    this.figure!.follow(this.runner);
    if (this.show) {
      const v = this.show.aim(dt), a = this.show.angle!;
      // A quick dip to black joins the angles.
      const left = (a.to - ctx.time) / Math.max(0.1, ctx.timeScale);
      this.veil = Math.max(1 - this.show.clock / DIP, 1 - left / DIP, 0);
      if (!a.seat && a.name !== 'Going down') this.dodge(ctx, v, dt);
      this.apply(ctx, v, a.seat ? 0.6 : 1);
      this.lift = this.show.clock < dt * 1.5 ? 0 : this.lift;
      return;
    }
    if (!this.reveal) {
      const p = this.host.player.pos, spots = ctx.vehicles.filter((v) => v.crashed && Math.abs(v.position.z) < 170).map((v) => v.position.clone());
      this.reveal = revealShot(spots.length ? spots : [new Vector3(p.x, 0, -40)], new Vector3(p.x, BRIDGE.deck + 1.35, p.z));
      this.clock = 0; this.lift = 0; this.view.up = undefined;
      this.hud!.report(this.rules.tally);
    }
    this.figure!.group.visible = true;
    this.clock += dt;
    this.veil = Math.max(0, 1 - this.clock / DIP);
    if (skip || this.clock >= this.reveal.seconds) { this.getaway(ctx); this.escape(ctx, 0, false); return; }
    this.reveal.at(this.clock, this.view);
    this.apply(ctx, this.view, 1);
  }

  /** Rises over cars that drive or slide at the camera. */
  private dodge(ctx: GameContext, v: View, dt: number): void {
    let need = 0;
    for (const c of ctx.vehicles) {
      const ahead = Math.min(0.8, c.speed * 0.05);
      const l = c.toLocal(P.copy(v.pos).addScaledVector(c.velocity, -ahead), Q), s = c.spec;
      const out = Math.max(Math.abs(l.x) - s.width / 2, Math.abs(l.z) - s.length / 2 - c.speed * 0.4);
      need = Math.max(need, (c.position.y + s.height + 0.7 - v.pos.y) * (1 - smooth((out - 0.4) / 1.6)));
    }
    this.lift += (need - this.lift) * Math.min(1, dt * (need > this.lift ? 7 : 1.5));
    v.pos.y += this.lift;
  }

  /** He dabs, laughs three times at what he did, and only then thinks of leaving. */
  private gloat(ctx: GameContext, dt: number): void {
    const r = this.runner, t = this.away, v = this.view;
    r.update(dt);
    this.figure!.follow(r);
    LAUGHS.forEach((l, i) => {
      if (t < l.at || t - dt >= l.at) return;
      const mouth = r.joints.head.p.clone().add(Q.set(Math.sin(r.yaw) * 0.12, 0.1, Math.cos(r.yaw) * 0.12));
      ctx.events.emit('voice', { kind: 'laugh', position: mouth, pitch: 125, seconds: l.seconds, seed: i + 1 } as unknown as GameEvents['voice']);
    });
    // The camera snaps in with the dab and creeps closer while he laughs.
    const chest = this.figure!.chest(r, P);
    v.look.lerp(Q.copy(chest).setY(r.pos.y + 1.36), Math.min(1, dt * 5));
    v.fov = 38 - 17 * smooth((t - 0.34) / 0.36) - 4 * smooth((t - 1.7) / 3.5);
    this.apply(ctx, v, 1);
    if (t >= GLOAT) { this.away = 0; r.run(planRoute(r.pos, this.host.environment.trunks ?? [], this.ground())); }
  }

  /** He turns, runs along the bridge, then past a camera waiting where the grass begins. */
  private escape(ctx: GameContext, dt: number, skip: boolean): void {
    this.away += dt;
    if (skip) { this.veil = 1; this.next(ctx); return; }
    if (!this.runner.route) { this.gloat(ctx, dt); return; }
    const r = this.runner, t = this.away, v = this.view, FIRST = 2.9, SECOND = 8.4;
    if (t >= FIRST && !this.passing) { r.skipTo(Math.max(r.along, r.route!.offBridge - 4)); this.passing = this.passBy(); }
    if (this.passing && t > FIRST + 5.1 && t - dt <= FIRST + 5.1) r.glance = 1.2;
    r.update(dt);
    this.figure!.follow(r);
    this.figure!.group.visible = true;
    const chest = this.figure!.chest(r, P);
    if (!this.passing) {
      const e = smooth(t / FIRST);
      v.look.lerp(Q.copy(chest).setY(chest.y + 0.02), Math.min(1, dt * 7));
      v.pos.x += (chest.x - v.pos.x) * dt * 0.35 * e;
      v.fov += (38 - v.fov) * Math.min(1, dt * 3);
    } else this.passing.at(t - FIRST, v);
    this.apply(ctx, v, this.passing ? 1.6 : 1);
    this.veil = Math.max(this.veil, smooth((t - (FIRST + SECOND - FADE * 1.4)) / FADE));
    if (t >= FIRST + SECOND) { this.veil = 1; this.next(ctx); }
  }

  private passBy(): Shot {
    const r = this.runner, trunks = this.host.environment.trunks ?? [], start = r.along, spot = Math.min(r.length - 12, start + 13);
    const here = r.sample(spot, new Vector3()), ahead = r.sample(spot + 1.5, new Vector3()).sub(here).setY(0).normalize();
    // Stand on the sunny side of his path, unless a tree is there.
    const side = new Vector3(ahead.z, 0, -ahead.x);
    if (side.dot(SUN) < 0) side.negate();
    const free = (s: number) => trunks.every((t) => Math.hypot(here.x + side.x * s - t.x, here.z + side.z * s - t.z) > t.r + 1.2);
    const s = free(2.7) ? 2.7 : -2.7, floor = this.ground();
    const base = here.clone().addScaledVector(side, s), look = r.pos.clone().setY(r.pos.y + 1.2);
    let push = 0, last = 0;
    return {
      seconds: 8.4,
      at: (t, out) => {
        const dt = Math.max(0, t - last); last = t;
        const c = r.joints.chest.p;
        // Once he is past, drift after him, slower than he runs.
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
        out.fov = 46 - 14 * smooth((past - 3) / 24);
      },
    };
  }

  /** Points the real camera, with the small unsteadiness of someone holding it. */
  private apply(ctx: GameContext, v: View, shake: number): void {
    const c = ctx.camera, t = performance.now() / 1000, d = v.pos.distanceTo(v.look), a = 0.0016 * shake * Math.min(d, 40);
    c.position.copy(v.pos);
    if (v.up) c.up.copy(v.up); else c.up.set(0, 1, 0);
    P.set(Math.sin(t * 1.3) + 0.6 * Math.sin(t * 2.9 + 1), Math.sin(t * 1.7 + 2) + 0.5 * Math.sin(t * 3.7), Math.sin(t * 1.1 + 4)).multiplyScalar(a).add(v.look);
    c.lookAt(P);
    c.up.set(0, 1, 0);
    if (c.fov !== v.fov) { c.fov = v.fov; c.updateProjectionMatrix(); }
    // Eyes refocus faster than any lens, so the driver's view stays sharp throughout.
    this.focus(this.show?.angle?.seat ? null : v.focus ?? d);
  }

  private focus(metres: number | null): void {
    const post = (this.host.gfx as Lens).post;
    if (post) post.focus = metres;
  }
}
