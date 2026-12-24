import { Mesh, InstancedMesh, Raycaster, Vector3, type Object3D } from 'three';
import type { GameContext, System } from '../core/context';
import type { Player } from '../throwing/player';
import type { Vehicle } from '../vehicles/vehicle';
import { BRIDGE } from '../world/road';
import { Figure } from './figure';
import { RoundHud } from './hud';
import { RoundRules } from './rules';
import { footing, planRoute, Runner, type Trunk } from './runner';
import { craneShot, pickWrecks, revealShot, smooth, wreckShot, type Shot, type View } from './shots';

export type Phase = 'play' | 'aftermath' | 'getaway';

/** What the round needs from the rest of the game. */
export interface RoundHost {
  player: Player;
  /** Tree trunks, and the solid ground to run on. */
  environment: { trunks?: Trunk[]; group: Object3D };
  /** The renderer's owner. Its depth of field is used when it has one. */
  gfx: object;
  /** Empties the road and fills it with fresh traffic. */
  restart(): void;
}

const SUN = new Vector3(0.62, 0.56, 0.62).normalize();
const CLOSEUPS = 3, FADE = 0.7;
interface Lens { post?: { focus: number | null } }
const P = new Vector3(), Q = new Vector3();

/**
 * The shape of a game: a handful of throws, the pile-up, a camera tour of the damage, the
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
  private shots: Shot[] = [];
  private shot = 0;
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

  constructor(private host: RoundHost) {}

  get cinematic(): boolean { return this.phase !== 'play'; }

  init(ctx: GameContext): void {
    const e = ctx.events, r = this.rules, playing = () => this.enabled && this.phase === 'play';
    this.hud = new RoundHud();
    this.figure = new Figure();
    this.figure.group.visible = false;
    ctx.scene.add(this.figure.group);
    this.hud.round(1); this.hud.throws(r.left);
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
    this.host.restart();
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

  /** Leaves the player's eyes and goes to look at what they did. */
  aftermath(ctx: GameContext): void {
    const player = this.host.player, cam = ctx.camera;
    this.playFov = cam.fov;
    player.enabled = false;
    this.set(ctx, 'aftermath');
    const wrecks = pickWrecks(ctx.vehicles, CLOSEUPS), spots = wrecks.map((v) => v.position.clone());
    const all = ctx.vehicles.filter((v) => v.crashed && v.position.distanceTo(cam.position) < 170).map((v) => v.position.clone());
    if (!spots.length) spots.push(new Vector3(player.pos.x, 0, -40));
    if (!all.length) all.push(...spots);
    // Climb toward the worst of it. Wrecks on the other side of the bridge get their turn later.
    const main = all.filter((p) => Math.sign(p.z) === Math.sign(spots[0].z));
    const middle = main.reduce((s, p) => s.add(p), new Vector3()).divideScalar(main.length).setY(0.8);
    const spread = Math.max(...main.map((p) => p.distanceTo(middle)));
    cam.updateMatrixWorld();
    const who = new Vector3(player.pos.x, BRIDGE.deck + 1.35, player.pos.z);
    this.shots = [
      craneShot(cam.position, cam.getWorldDirection(P), cam.fov, middle, Math.min(60, spread)),
      ...wrecks.map((v) => this.lazy(() => wreckShot(v, ctx.vehicles, SUN))),
      revealShot(all, who),
    ];
    this.shot = this.clock = this.lift = 0;
    // The character stays at the rail, watching, where the player stood.
    this.runner.stand(player.pos.x, player.pos.z, player.pos.z > 0 ? 0 : Math.PI);
    this.hud!.cinematic(true); this.hud!.say('');
  }

  /** Plans a shot only when it starts, from where the cars are by then. */
  private lazy(make: () => Shot): Shot {
    let s: Shot | null = null;
    return { seconds: 3.8, at: (t, out) => (s ??= make()).at(t, out) };
  }

  private getaway(ctx: GameContext): void {
    this.set(ctx, 'getaway');
    this.away = 0; this.passing = null;
    this.hud!.report(null);
    const g = this.runner.pos;
    this.runner.run(planRoute(g, this.host.environment.trunks ?? [], this.ground()));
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
    if (t > this.hintUntil) this.hud!.say(seen && r.throws >= 1 ? 'E to see the damage' : '');
  }

  private tour(ctx: GameContext, dt: number, skip: boolean): void {
    this.clock += dt;
    const last = this.shots.length - 1;
    if (skip && this.shot < last) { this.shot = last; this.clock = 0; this.lift = 0; }
    else if (this.clock >= this.shots[this.shot].seconds) {
      if (this.shot === last) { this.getaway(ctx); this.escape(ctx, 0, false); return; }
      this.shot++; this.clock = 0; this.lift = 0;
    }
    const s = this.shots[this.shot], v = this.view;
    s.at(this.clock, v);
    this.runner.update(dt);
    this.figure!.follow(this.runner);
    // Not while the camera is still inside his head.
    this.figure!.group.visible = this.shot > 0 || this.clock > 0.8;
    if (this.shot > 0 && this.shot < last) this.dodge(ctx, v, dt);
    if (this.shot === 1 && this.clock < dt * 1.5) this.hud!.report(this.rules.tally);
    if (this.shot === last) this.hud!.report(null);
    this.apply(ctx, v, 1);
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

  /** He turns, runs along the bridge, then past a camera waiting where the grass begins. */
  private escape(ctx: GameContext, dt: number, skip: boolean): void {
    this.away += dt;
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
      v.fov = 38;
    } else this.passing.at(t - FIRST, v);
    this.apply(ctx, v, this.passing ? 1.6 : 1);
    this.veil = Math.max(this.veil, smooth((t - (FIRST + SECOND - FADE * 1.4)) / FADE));
    if (skip || t >= FIRST + SECOND) { this.veil = 1; this.next(ctx); }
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
        push += (Math.min(past * 0.42, 14) - push) * Math.min(1, dt * 1.6);
        const m = Math.min(r.length, spot + push), k = 1 - 0.65 * smooth(push / 9);
        r.sample(m, out.pos).addScaledVector(side, s * k).addScaledVector(Q.copy(base).sub(here).addScaledVector(side, -s), 1 - smooth(push / 5));
        for (const q of trunks) {
          const dx = out.pos.x - q.x, dz = out.pos.z - q.z, d = Math.hypot(dx, dz), w = q.r + 0.9;
          if (d < w && d > 1e-3) { out.pos.x = q.x + (dx / d) * w; out.pos.z = q.z + (dz / d) * w; }
        }
        out.pos.y = floor(out.pos.x, out.pos.z) + 1.25 + 0.9 * smooth(push / 12);
        look.lerp(Q.set(c.x, c.y - 0.12, c.z), Math.min(1, dt * 9));
        out.look.copy(look);
        out.fov = 46 - 12 * smooth((past - 3) / 26);
      },
    };
  }

  /** Points the real camera, with the small unsteadiness of someone holding it. */
  private apply(ctx: GameContext, v: View, shake: number): void {
    const c = ctx.camera, t = performance.now() / 1000, d = v.pos.distanceTo(v.look), a = 0.0016 * shake * Math.min(d, 40);
    c.position.copy(v.pos);
    c.up.set(0, 1, 0);
    P.set(Math.sin(t * 1.3) + 0.6 * Math.sin(t * 2.9 + 1), Math.sin(t * 1.7 + 2) + 0.5 * Math.sin(t * 3.7), Math.sin(t * 1.1 + 4)).multiplyScalar(a).add(v.look);
    c.lookAt(P);
    if (c.fov !== v.fov) { c.fov = v.fov; c.updateProjectionMatrix(); }
    this.focus(d);
  }

  private focus(metres: number | null): void {
    const post = (this.host.gfx as Lens).post;
    if (post) post.focus = metres;
  }

  /** For scripts: the cars the tour would visit. */
  highlights(ctx: GameContext): Vehicle[] { return pickWrecks(ctx.vehicles, CLOSEUPS); }
}
