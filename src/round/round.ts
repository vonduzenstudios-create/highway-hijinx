import { Vector3, type Object3D } from 'three';
import type { GameContext, System } from '../core/context';
import type { Crowd } from '../drivers/people/crowd';
import type { Player } from '../throwing/player';
import type { Vehicle } from '../vehicles/vehicle';
import { BRIDGE, SHOULDER_X } from '../world/road';
import type { Act, DriveAct } from './acts';
import { Figure } from './figure';
import { RoundHud } from './hud';
import { Getaway, SUN } from './getaway';
import { bustChance, RoundRules } from './rules';
import { Runner, type Trunk } from './runner';
import { Witness } from './incident';
import { planReplay, Replay, type Eyes } from './replay';
import { revealShot, smooth, type Shot, type View } from './shots';
import { sit } from './seat';
import { Stance } from './stance';
import { Tape, type Stage } from './tape';

/** `aftermath` is the instant replay and the flight back to the bridge. */
export type Phase = 'play' | 'aftermath' | 'getaway' | 'drive' | 'arrest';

/** What the round needs from the rest of the game. */
export interface RoundHost extends Stage {
  player: Player;
  /** Tree trunks, and the solid ground to run on. */
  environment: { trunks?: Trunk[]; group: Object3D };
  /** The renderer's owner. Its depth of field is used when it has one. */
  gfx: object;
  /** Puts a clean car where a scene needs one. */
  traffic: { deliver(ctx: GameContext, x: number, z: number, dir: 1 | -1): Vehicle };
  /** Empties the road and fills it with fresh traffic. */
  restart(): void;
  /** Clears smoke, debris and sound, for a jump in time. */
  wipe(): void;
  /** Moves smoke and debris on without drawing them. */
  settle(dt: number): void;
}

/** What the hijack needs from the drivers. */
interface Drivers { oust?(ctx: GameContext, car: Vehicle, throwAt?: Vector3 | null): void }

const FADE = 0.7, DIP = 0.22;
/** Seconds of old collisions kept for the replay beyond what the tape holds anyway. */
const HELD = 20;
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
  private veil = 0;
  private skipAsked = false;
  private stepAsked = false;
  private nextAsked = false;
  private hintUntil = 0;
  private lift = 0;
  private view: View = { pos: new Vector3(), look: new Vector3(), fov: 65 };
  private playFov = 65;
  private getaway: Getaway | null = null;
  /** The player at the wheel. Until there is one, the round ends with the getaway. */
  drive: DriveAct | null = null;
  /** What is on stage once the replay is over. */
  private act: Act | null = null;
  /** The police are after him this round. */
  private pursued = false;
  /** Set to decide the next getaways instead of leaving it to luck: true for the police. */
  fate: boolean | null = null;

  constructor(private host: RoundHost) { this.tape = new Tape(host); }

  /** While true the simulation stands still and `replay` supplies the picture. */
  get replaying(): boolean { return !!this.show; }

  get cinematic(): boolean { return this.phase !== 'play'; }

  init(ctx: GameContext): Promise<void> {
    const e = ctx.events, r = this.rules, playing = () => this.enabled && this.phase === 'play';
    this.hud = new RoundHud();
    this.figure = new Figure();
    this.figure.group.visible = false;
    ctx.scene.add(this.figure.group);
    const people = (this.host.drivers as { figures?: { crowd: Crowd } | null }).figures?.crowd;
    this.getaway = new Getaway(this.runner, this.figure, this.host.environment, people ?? null);
    ctx.scene.add(this.getaway.group);
    this.hud.round(1, bustChance(1)); this.hud.throws(r.left);
    this.tape.listen(e); this.witness.listen(e, () => ctx.time);
    e.on('driverEjected', () => this.tape.pin(ctx.time - 1.2, ctx.time + 11));
    e.on('itemThrown', () => { if (playing()) { r.thrown(ctx.time); this.hud!.throws(r.left); } });
    // Counted through the aftermath too: the pile-up may still be growing.
    e.on('vehicleCrashed', ({ speed }) => { if (this.enabled) r.crashed(ctx.time, speed); });
    e.on('vehicleHit', ({ impulse, speed }) => { if (impulse > 2500 && speed > 3) r.bang(ctx.time, speed); });
    e.on('glassBroke', () => { r.tally.windows++; });
    e.on('wheelDetached', () => { r.tally.wheels++; });
    addEventListener('keydown', (k) => {
      if (k.repeat) return;
      // In the replay Space goes to the next shot and Enter past all of them.
      if (this.cinematic && k.code === 'Space' && this.show) this.stepAsked = true;
      else if (this.cinematic && (k.code === 'Space' || k.code === 'Enter')) this.skipAsked = true;
      if (!this.cinematic && k.code === 'KeyE') this.nextAsked = true;
    });
    return this.getaway.load();
  }

  /** Straight to a fresh road. */
  next(ctx: GameContext): void {
    this.act?.clear(); this.act = null; this.figure!.headless = this.figure!.unburdened = false;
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
    this.hud!.cinematic(false); this.hud!.driving(false); this.hud!.report(null); this.hud!.say('');
    this.hud!.round(this.number, bustChance(this.number)); this.hud!.throws(this.rules.left);
    this.skipAsked = this.stepAsked = this.nextAsked = false;
  }

  /** Stops the world and shows what the player did, from several angles. */
  aftermath(ctx: GameContext): void {
    const player = this.host.player;
    this.playFov = ctx.camera.fov;
    player.enabled = false;
    this.set(ctx, 'aftermath');
    this.clock = this.lift = 0; this.reveal = null; this.stepAsked = false;
    // The character stays at the rail, watching, where the player stood.
    this.runner.stand(player.pos.x, player.pos.z, player.pos.z > 0 ? 0 : Math.PI);
    this.figure!.follow(this.runner);
    this.hud!.cinematic(true); this.hud!.say('');
    const what = this.witness.pick(this.tape.start, this.tape.end, undefined, (a, b) => this.tape.has(a, b));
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
    if (this.stepAsked) { this.stepAsked = false; show.skip(); }
    const step = show.step(ctx, dt);
    if (show.done) { this.endReplay(ctx); return 0; }
    if (show.angle !== before) this.hud!.angle(show.angle!.name, show.number, show.angles.length);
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

  private flee(ctx: GameContext): void {
    this.set(ctx, 'getaway');
    this.hud!.report(null);
    this.pursued = this.fate ?? ctx.random() < bustChance(this.number);
    this.act = this.getaway!;
    this.getaway!.start(this.pursued && !this.drive);
  }

  /** Straight into the hijacked car, without a pile-up and a run first. */
  takeWheel(ctx: GameContext): void {
    if (this.phase !== 'play' || !this.drive) return;
    const { pos } = this.host.player;
    this.playFov = ctx.camera.fov;
    this.host.player.enabled = false;
    this.runner.stand(pos.x, pos.z, 0);
    this.hud!.cinematic(true); this.hud!.say('');
    this.flee(ctx); this.follow(ctx);
  }

  /** How this act ended for him, once it says so: true for busted. Null while the story goes on. */
  private get verdict(): boolean | null {
    if (!this.act?.told) return null;
    if (this.phase !== 'drive') return this.drive ? null : this.getaway!.busted;
    return this.drive!.outcome && this.drive!.outcome === 'caught';
  }

  /** The next act, or a fresh round after the last one. */
  private follow(ctx: GameContext): void {
    if (this.phase === 'getaway' && this.drive) {
      this.act!.clear();
      const dir = this.runner.pos.x > 0 ? -1 : 1, { runner } = this;
      const car = this.host.traffic.deliver(ctx, -dir * SHOULDER_X, dir * 34, dir);
      car.pilot = 'player';
      (this.host.drivers as Drivers).oust?.(ctx, car);
      runner.hold = sit(car, new Stance()); runner.held = 1; runner.downed = true;
      this.figure!.unburdened = true;
      this.set(ctx, 'drive');
      this.hud!.driving(true);
      this.act = this.drive;
      this.drive.start(ctx, { car, dir, pursued: this.pursued, round: this.number, runner, figure: this.figure! });
      return;
    }
    this.finish(ctx, this.phase === 'drive' ? this.drive!.outcome === 'caught' : this.getaway!.busted);
  }

  /** The end of the story, seen or skipped. A bust starts the count again. */
  private finish(ctx: GameContext, busted: boolean): void {
    this.veil = 1;
    const unseen = busted && !this.act!.told;
    if (busted) this.number = 0;
    this.act!.clear(); this.act = null;
    this.next(ctx);
    if (unseen) { this.hud!.say('Busted! Back to round 1.'); this.hintUntil = ctx.time + 3.5; }
  }

  private set(ctx: GameContext, phase: Phase): void {
    this.phase = phase;
    ctx.events.emit('roundPhase', { phase, round: this.number });
  }

  render(ctx: GameContext, _dt: number, realDt: number): void {
    if (!this.enabled) return;
    const dt = Math.min(0.1, realDt), skip = this.skipAsked, ask = this.nextAsked;
    this.skipAsked = this.nextAsked = false;
    if (this.phase === 'play') this.play(ctx, dt, ask);
    else if (this.phase === 'aftermath') this.tour(ctx, dt, skip);
    else this.escape(ctx, dt, skip);
    if (this.phase === 'play') {
      this.tape.record(ctx);
      this.witness.watch(ctx.time, (v, p) => (this.host.drivers as Eyes).body?.(v, p) ?? false);
      this.witness.worth(ctx.time, (from, to) => { if (this.tape.held < HELD) this.tape.pin(from, to); });
    }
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
    } else if ((verdict === 'aftermath' && p.charge === 0) || (ask && seen)) {
      // Someone is still flying: see it out first.
      if (this.witness.waiting(t)) { this.nextAsked = ask; return; }
      this.aftermath(ctx); return; }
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
      if (!a.rides) this.dodge(ctx, v, dt);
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
    if (skip || this.clock >= this.reveal.seconds) { this.flee(ctx); this.escape(ctx, 0, false); return; }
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

  private escape(ctx: GameContext, dt: number, skip: boolean): void {
    // At the wheel, Space belongs to the player.
    if (skip && this.phase !== 'drive') { this.follow(ctx); return; }
    const a = this.act!, was = this.verdict;
    a.update(ctx, dt, this.view);
    const now = this.verdict;
    if (now !== null && was === null) this.hud!.verdict(now, this.number, bustChance(this.number), bustChance(now ? 1 : this.number + 1));
    if (a.done) { this.follow(ctx); return; }
    this.apply(ctx, this.view, a.shake);
    a.draw?.(ctx);
    this.veil = this.phase === 'drive' ? a.dark : Math.max(this.veil, a.dark);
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
    this.focus(this.show?.angle?.seat || this.phase === 'drive' ? null : v.focus ?? d);
  }

  private focus(metres: number | null): void {
    const post = (this.host.gfx as Lens).post;
    if (post) post.focus = metres;
  }
}
