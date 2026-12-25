import { Vector3, type Object3D } from 'three';
import type { GameContext, System } from '../core/context';
import type { Crowd } from '../drivers/people/crowd';
import type { Player } from '../throwing/player';
import type { Vehicle } from '../vehicles/vehicle';
import { BRIDGE } from '../world/road';
import type { Act, DriveAct } from './acts';
import { Figure } from './figure';
import { RoundHud } from './hud';
import { Arrest } from './arrest';
import { Getaway } from './getaway';
import type { Street } from './hijack';
import { bustChance, isCaught, RoundRules } from './rules';
import { Runner, type Trunk } from './runner';
import { Vanish } from './vanish';
import { BURNS_FOR, Witness } from './incident';
import type { Home } from '../home/home';
import { planReplay, Replay, type Eyes } from './replay';
import { revealShot, smooth, SUN, type Shot, type View } from './shots';
import { Tape, type Stage } from './tape';

/** `home` is his evening at the computer and the way back to the bridge, `aftermath` the instant replay and the flight back to the bridge. */
export type Phase = 'home' | 'play' | 'aftermath' | 'getaway' | 'drive' | 'arrest' | 'vanish';

/** What the round needs from the rest of the game. */
export interface RoundHost extends Stage {
  player: Player;
  /** Tree trunks, and the solid ground to run on. */
  environment: { trunks?: Trunk[]; group: Object3D };
  /** The renderer's owner. Its depth of field is used when it has one. */
  gfx: object;
  /** Puts cars where a scene needs them, and takes them away. */
  traffic: Street['traffic'];
  /** Empties the road and fills it with fresh traffic. */
  restart(): void;
  /** Clears smoke, debris and sound, for a jump in time. */
  wipe(): void;
  /** The round is over, however it ended: time to add up the damage. */
  settle?(round: number, busted: boolean): void;
  /** He needs something to throw: at the start of a round, and when everything missed. Returns what to say about it. */
  supply?(): string | void;
  /** Moves smoke and debris on without drawing them. */
  drift(dt: number): void;
}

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
  /** Our man himself, once loaded. */
  figure: Figure | null = null;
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
  private arrest: Arrest | null = null;
  private vanish: Vanish | null = null;
  /** The player at the wheel. Until there is one, the round ends with the getaway. */
  drive: DriveAct | null = null;
  /** His place, where a game begins and every round ends. Without one the next round starts at once. */
  home: Home | null = null;
  private passAsked = false;
  /** What is on stage once the replay is over. */
  private act: Act | null = null;
  /** The police are after him this round. */
  private pursued = false;
  /** Set to decide the next getaways instead of leaving it to luck: true for the police. */
  fate: boolean | null = null;

  constructor(private host: RoundHost) { this.tape = new Tape(host); }

  /** A good moment for a picture of the pile-up: well into a shot from outside the cars. */
  get photogenic(): boolean {
    const a = this.show?.angle;
    return a ? !a.seat && !a.beside && a.name !== 'Going down' && this.clockIn(a) > 0.6 : !!this.reveal && this.clock > 0.5;
  }
  private now = 0;
  private clockIn(a: { from: number; to: number }): number { return (this.now - a.from) / (a.to - a.from); }

  /** While true the simulation stands still and `replay` supplies the picture. */
  get replaying(): boolean { return !!this.show; }

  /** He is at home: the highway stands still, out of sight and hearing. */
  get away(): boolean { return this.phase === 'home' && this.home!.place !== 'road'; }

  get cinematic(): boolean { return this.phase !== 'play'; }

  init(ctx: GameContext): Promise<void> {
    const e = ctx.events, r = this.rules, playing = () => this.enabled && this.phase === 'play';
    this.hud = new RoundHud();
    this.figure = new Figure();
    this.figure.group.visible = false;
    ctx.scene.add(this.figure.group);
    const people = (this.host.drivers as { figures?: { crowd: Crowd } | null }).figures?.crowd;
    this.getaway = new Getaway(this.runner, this.figure, this.host.environment, { traffic: this.host.traffic, drivers: this.host.drivers as Street['drivers'] });
    this.arrest = new Arrest(this.runner, this.figure, this.host.traffic, people ?? null);
    ctx.scene.add(this.arrest.group);
    this.vanish = new Vanish(this.runner, this.figure, this.host.traffic, this.host.environment);
    if (this.drive) this.hud.risk = 'a police chase';
    this.hud.round(1, bustChance(1)); this.hud.throws(r.left);
    this.tape.listen(e); this.witness.listen(e, () => ctx.time);
    e.on('driverEjected', () => { r.tally.flown++; });
    e.on('driverEjected', () => this.tape.pin(ctx.time - 1.2, ctx.time + 11));
    e.on('itemThrown', () => { if (playing()) { r.thrown(ctx.time); this.hud!.throws(r.left); } });
    // Counted through the aftermath too: the pile-up may still be growing.
    e.on('vehicleCrashed', ({ vehicle, speed }) => { if (!this.enabled) return; if (this.ruined.has(vehicle)) r.bang(ctx.time, speed); else { this.ruined.add(vehicle); r.crashed(ctx.time, speed); } });
    // A car in flames is a write-off too, and its driver needs time to stop and climb out.
    e.on('petrolLit', ({ vehicle }) => { if (!vehicle || !this.enabled) return; if (!this.ruined.has(vehicle)) { this.ruined.add(vehicle); r.crashed(ctx.time, 0); } r.hold(ctx.time + 4); });
    e.on('personBurns', ({ stage }) => { if (stage === 'alight') this.tape.pin(ctx.time - 1, ctx.time + BURNS_FOR); });
    e.on('vehicleHit', ({ impulse, speed }) => { if (impulse > 2500 && speed > 3) r.bang(ctx.time, speed); });
    e.on('glassBroke', () => { r.tally.windows++; });
    e.on('wheelDetached', () => { r.tally.wheels++; });
    addEventListener('keydown', (k) => {
      if (k.repeat) return;
      if (this.phase === 'home') { if (k.code === 'Space') this.skipAsked = true; else if (k.code === 'Enter') this.passAsked = true; return; }
      // In the replay Space goes to the next shot and Enter past all of them.
      if (this.cinematic && k.code === 'Space' && this.show) this.stepAsked = true;
      else if (this.cinematic && (k.code === 'Space' || k.code === 'Enter')) this.skipAsked = true;
      if (!this.cinematic && k.code === 'KeyE') this.nextAsked = true;
    });
    return this.arrest.load();
  }

  /** Straight to a fresh road. */
  next(ctx: GameContext): void {
    if (this.phase === 'home') return;
    if (this.cinematic) this.number++;
    this.renew(ctx);
    this.ready(ctx);
  }

  /** Everything swept away: new traffic, nothing remembered. */
  private renew(ctx: GameContext): void {
    this.act?.clear(); this.act = null; this.figure!.headless = false; this.figure!.stow(null);
    this.endReplay(ctx);
    this.host.restart();
    this.tape.clear(); this.witness.clear(); this.reveal = null;
    this.rules.start(); this.ruined.clear();
    this.home?.clear();
  }

  /** Home, to shop. `opening` is the very first evening, when he does it all by himself. */
  goHome(ctx: GameContext, opening: boolean): void {
    const c = ctx.camera;
    if (this.phase === 'play') this.playFov = c.fov;
    this.renew(ctx);
    this.host.player.enabled = false; c.fov = this.playFov; this.view.up = undefined;
    this.set(ctx, 'home');
    this.hud!.report(null); this.hud!.say(''); this.hud!.driving(false); this.hud!.cinematic(true); this.hud!.home(true);
    this.veil = 1; this.skipAsked = this.passAsked = this.stepAsked = this.nextAsked = false;
    this.home!.start(ctx, opening);
  }

  private night(ctx: GameContext, dt: number, skip: boolean): void {
    const h = this.home!;
    if (this.passAsked) h.skipAll(ctx); else if (skip) h.skip(ctx);
    this.passAsked = false;
    h.update(ctx, dt, this.view);
    this.hud!.home(true, h.shopping);
    if (h.done) { h.settle(); this.hud!.home(false); this.ready(ctx); return; }
    this.apply(ctx, this.view, h.shake);
    this.veil = Math.max(0, this.veil - dt / DIP, h.dark);
  }

  /** At the rail, with things to throw. */
  private ready(ctx: GameContext): void {
    this.set(ctx, 'play');
    const p = this.host.player;
    p.enabled = p.armed = true;
    const found = this.host.supply?.();
    this.figure!.group.visible = false;
    ctx.camera.fov = this.playFov; ctx.camera.updateProjectionMatrix();
    this.focus(null);
    this.hud!.cinematic(false); this.hud!.driving(false); this.hud!.report(null); this.hud!.say('');
    this.hud!.round(this.number, bustChance(this.number)); this.hud!.throws(this.rules.left);
    if (found) { this.hud!.say(found); this.hintUntil = ctx.time + 5; }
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
    const step = show.step(ctx, dt); this.now = ctx.time;
    if (show.done) { this.endReplay(ctx); return 0; }
    if (show.angle !== before) this.hud!.angle(show.angle!.name, show.number, show.angles.length);
    return step;
  }

  /** Back to the present, with the road as littered as it was. */
  private endReplay(ctx: GameContext): void {
    if (!this.show) return;
    const people = this.host.drivers as Eyes, tape = this.tape;
    people.pointOfView = people.vacant = null;
    this.show = null;
    this.host.wipe();
    tape.seek(ctx, tape.end - 9);
    for (let t = tape.end - 9; t < tape.end; t += 0.12) { tape.play(ctx, t, true); this.host.drift(0.12); }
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
    this.getaway!.start(ctx, !this.drive, this.home?.tail);
  }

  /** Straight into the hijacked car, without a pile-up and a run first. */
  takeWheel(ctx: GameContext): void {
    if (this.phase !== 'play' || !this.drive) return;
    const { pos } = this.host.player;
    this.playFov = ctx.camera.fov;
    this.host.player.enabled = false;
    this.runner.stand(pos.x, pos.z, 0);
    this.hud!.cinematic(true); this.hud!.say('');
    this.flee(ctx); this.follow(ctx, true);
  }

  /** How this act ended for him, once it says so: true for busted. Null while the story goes on. */
  private get verdict(): boolean | null {
    if (!this.act?.told) return null;
    if (this.phase === 'arrest') return true;
    if (this.phase === 'vanish') return false;
    if (this.phase === 'drive') return null; // told by what comes after it
    // Nobody to drive: he simply gets away, unless the police are waiting down the road.
    return this.drive || this.pursued ? null : false;
  }

  /** The next act, or a fresh round after the last one. */
  private follow(ctx: GameContext, skipped: boolean): void {
    const g = this.getaway!, { runner } = this, figure = this.figure!;
    if (this.phase === 'getaway' && this.drive) {
      const car = g.settle(ctx);
      g.clear();
      this.set(ctx, 'drive');
      this.hud!.driving(true);
      this.act = this.drive;
      this.driven = car;
      this.drive.start(ctx, { car, dir: car.dir, pursued: this.pursued, round: this.number, runner, figure });
      return;
    }
    const caught = isCaught(this.drive?.outcome, this.pursued);
    if (this.phase !== 'arrest' && caught && this.arrest!.ready && !(skipped && !this.drive)) {
      const car = this.phase === 'drive' ? this.driven! : g.car!;
      this.act!.clear();
      this.hud!.driving(false);
      this.set(ctx, 'arrest');
      this.act = this.arrest!;
      this.arrest!.start(ctx, car);
      this.veil = 1;
      return;
    }
    if (this.phase === 'drive' && !caught) {
      this.act!.clear();
      this.hud!.driving(false);
      this.set(ctx, 'vanish');
      this.act = this.vanish!;
      this.vanish!.start(ctx, this.driven!);
      this.veil = 1;
      return;
    }
    this.finish(ctx, caught);
  }
  private driven: Vehicle | null = null;
  /** Cars counted as wrecked this round. */
  private readonly ruined = new Set<Vehicle>();

  /** The end of the story, seen or skipped. A bust starts the count again. */
  private finish(ctx: GameContext, busted: boolean): void {
    this.host.settle?.(this.number, busted);
    this.veil = 1;
    const unseen = busted && !this.act!.told;
    this.number = busted ? 1 : this.number + 1;
    this.act!.clear(); this.act = null;
    if (this.home?.wanted()) { this.goHome(ctx, false); return; }
    this.renew(ctx); this.ready(ctx);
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
    else if (this.phase === 'home') this.night(ctx, dt, skip);
    else if (this.phase === 'aftermath') this.tour(ctx, dt, skip);
    else this.escape(ctx, dt, skip);
    if (this.phase === 'play') {
      this.tape.record(ctx);
      this.witness.watch(ctx.time, (v, p, seat) => (this.host.drivers as Eyes).body?.(v, p, seat) ?? false);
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
      this.hud!.say(`Clean miss. ${this.host.supply?.() || 'Grab some more.'}`); this.hintUntil = t + 3.5;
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
    if (skip || this.clock >= this.reveal.seconds) { this.reveal.at(this.reveal.seconds, this.view); this.flee(ctx); this.escape(ctx, 0, false); return; }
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
    if (skip && this.phase !== 'drive') { this.follow(ctx, true); return; }
    const a = this.act!, was = this.verdict;
    a.update(ctx, dt, this.view);
    const now = this.verdict;
    if (now !== null && was === null) this.hud!.verdict(now, this.number, bustChance(this.number), bustChance(now ? 1 : this.number + 1));
    if (a.done) { this.follow(ctx, false); return; }
    this.apply(ctx, this.view, a.shake);
    a.draw?.(ctx);
    this.veil = Math.max(0, this.veil - dt / DIP, a.dark);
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
