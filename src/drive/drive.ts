import { Matrix4, Vector3 } from 'three';
import type { GameContext, System } from '../core/context';
import type { DriveAct, Handover } from '../round/acts';
import type { Runner } from '../round/runner';
import { sit } from '../round/seat';
import { smooth, type View } from '../round/shots';
import { Stance } from '../round/stance';
import { EYE } from '../vehicles/spec';
import type { Vehicle } from '../vehicles/vehicle';
import { bending, curvature } from '../world/bend';
import { DriveHud } from './hud';
import { GRIPPY, Handling, type Wish } from './handling';
import { Reports } from './reports';

/** The police, once they are after him. Moved, drawn and removed here; who drives them is their own business. */
export interface Chase {
  readonly state: 'idle' | 'chase' | 'escaped' | 'caught';
  /** 0..1: how near they are to arresting him, and to losing him. */
  readonly hold: number;
  readonly lost: number;
  /** Metres to the nearest of them in front of him. */
  readonly ahead?: number | null;
  start(ctx: GameContext, car: Vehicle): void;
  preStep(ctx: GameContext, dt: number): void;
  /** Off the road, all of them. */
  clear(ctx: GameContext): void;
}

/** Throwing things out of the car. */
export interface CarWindow {
  /** 0 behind the wheel .. 1 out of the window. */
  readonly leaning: number;
  enter(ctx: GameContext, car: Vehicle): void;
  /** Each frame, once the camera is at the driver's eyes. May move it. */
  view(ctx: GameContext, dt: number): void;
  /** Then, with him posed at the wheel: his throwing arm. Updates the runner. */
  act(ctx: GameContext, stance: Stance, man: Runner, dt: number): void;
  leave(ctx: GameContext): void;
}

/** What the drive needs from the rest of the game. */
export interface DriveHost {
  environment: { endless: boolean };
  traffic: { follow(ctx: GameContext, car: Vehicle, spacing?: number): void };
}

/** Metres to go when nobody comes after him, and the most seconds that may take. */
const FAR_ENOUGH = 1700, LONG_ENOUGH = 100;
/** Metres driven before the police turn up, or the most seconds. */
const HEAD_START = 260, HESITATION = 22;
/** Seconds of the last look at him driving off, or at the wreck. */
const LAST_LOOK = 6;
/** How much of a bend the player has to steer against. The rest comes for free. */
const PULL = 0.3;
/** From the hips to the eyes, in the car's frame. */
const EYES = new Vector3(...EYE);
const FADE = 0.6;
/** Straight back through the rear window, over the right shoulder. */
const BACK = -2.95;

const P = new Vector3(), Q = new Vector3(), A = new Vector3(), M = new Matrix4();
const clamp = (x: number, a: number, b: number) => Math.max(a, Math.min(b, x));

/** The player at the wheel of the hijacked car: first person, on a highway that never ends, until he has got away or is caught. */
export class Drive implements DriveAct, System {
  outcome: 'away' | 'caught' | null = null;
  told = false; done = false; dark = 1; shake = 0;
  car: Vehicle | null = null;
  /** Set by game.ts when there are police and something to throw. */
  chase: Chase | null = null;
  window: CarWindow | null = null;
  /** Metres driven, and seconds at the wheel. */
  gone = 0; time = 0;

  /** What the GPS knows about police. */
  readonly reports = new Reports();

  private from: Handover | null = null;
  private keys = new Set<string>();
  private handling = new Handling();
  private stance = new Stance();
  private hud: DriveHud | null = null;
  /** Where the player looks, radians left and up from straight ahead, and seconds since the mouse moved. */
  private look = { yaw: 0, pitch: 0, idle: 9 };
  private lean = new Vector3();
  private at = 0;
  private chased = false;
  /** Seconds the car has been beyond help. */
  private stuck = 0;
  /** Seconds since the end began. */
  private ending = -1;
  private wrecked = false;
  private spot = new Vector3();
  private dt = 0;

  constructor(private host: DriveHost) {}

  init(ctx: GameContext): void {
    this.hud = new DriveHud();
    const view = ctx.renderer.domElement;
    let held = false;
    addEventListener('keydown', (e) => {
      if (!this.steering) return;
      if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
      this.keys.add(e.code);
    });
    addEventListener('keyup', (e) => this.keys.delete(e.code));
    addEventListener('blur', () => this.letGo());
    view.addEventListener('pointerdown', () => { held = true; });
    addEventListener('pointerup', () => { held = false; });
    addEventListener('pointermove', (e) => {
      if (!this.steering || (document.pointerLockElement !== view && !held) || (this.window?.leaning ?? 0) > 0.05) return;
      const l = this.look;
      l.yaw = clamp(l.yaw - e.movementX * 0.0024, -3.05, 2.2); l.pitch = clamp(l.pitch - e.movementY * 0.0021, -0.7, 0.6); l.idle = 0;
    });
  }

  /** Forgets every key held down. */
  letGo(): void { this.keys.clear(); }

  /** The player has the wheel. */
  get steering(): boolean { return !!this.car && this.ending < 0; }

  start(ctx: GameContext, from: Handover): void {
    this.from = from; this.car = from.car;
    this.outcome = null; this.told = this.done = this.chased = this.wrecked = false; this.dark = 1; this.shake = 0;
    this.gone = this.time = this.stuck = 0; this.ending = -1; this.at = from.car.position.z;
    this.look.yaw = this.look.pitch = 0; this.lean.set(0, 0, 0);
    this.letGo(); this.handling.reset();
    from.car.tune = 1.9; from.car.grip = GRIPPY; from.car.controls.hazards = false;
    from.figure.headless = true; this.shade(false);
    this.host.environment.endless = true; bending.amount = 1;
    this.host.traffic.follow(ctx, from.car);
    // Where they will turn up. Reports are not always right: some drives have one and no police.
    this.reports.begin(from.pursued || from.car.plate % 3 === 0 ? HEAD_START : null);
    this.window?.enter(ctx, from.car);
    this.hud?.show(true);
  }

  preStep(ctx: GameContext, dt: number): void {
    const v = this.car;
    // Also when the wheel is out of his hands: the police still have to pull up around him.
    if (this.chased) this.chase!.preStep(ctx, dt);
    if (!v) return;
    this.handling.step(v, this.ending < 0 ? this.wish() : this.alone(ctx, v), dt);
    v.controls.horn = this.ending < 0 && this.keys.has('KeyH');
    v.swing(-curvature(v.position.z) * v.velocity.z * dt * bending.amount * PULL);
  }

  postStep(ctx: GameContext, dt: number): void {
    const v = this.car;
    if (!v || this.ending >= 0) return;
    this.time += dt; this.gone += Math.max(0, (v.position.z - this.at) * v.dir); this.at = v.position.z;
    // A dead engine, or a car on its roof. Rolling on is still driving.
    const finished = !v.engineAlive || v.up.y < 0.35 || v.wheels.filter((w) => w.attached).length < 3;
    this.stuck = finished && v.speed < (v.engineAlive ? 2 : 9) ? this.stuck + dt : 0;
    if (this.from!.pursued && this.chase && !this.chased && (this.gone > HEAD_START || this.time > HESITATION || this.stuck > 0)) { this.chased = true; this.chase.start(ctx, v); }
    if (this.reports.step(dt, this.gone, this.chased, this.chase?.ahead ?? null)) { const [x, y, z] = v.spec.seat; ctx.events.emit('policeReported', { position: v.toWorld(x - 0.4, y + 0.4, z + 0.6) }); }
    if (this.chased) {
      const s = this.chase!.state;
      if (s === 'escaped' || s === 'caught') this.end(ctx, s === 'caught' ? 'caught' : 'away');
    } else if (this.stuck > 2) { this.wrecked = true; this.end(ctx, 'away'); }
    else if (this.gone > FAR_ENOUGH || this.time > LONG_ENOUGH) this.end(ctx, 'away');
  }

  private wish(): Wish {
    const k = this.keys;
    return {
      left: k.has('KeyA') || k.has('ArrowLeft'), right: k.has('KeyD') || k.has('ArrowRight'), gas: k.has('KeyW') || k.has('ArrowUp'),
      brake: k.has('KeyS') || k.has('ArrowDown'), handbrake: k.has('Space'),
    };
  }

  /** Nobody presses anything any more: he drives on with the traffic, or stops for the police. */
  private alone(ctx: GameContext, v: Vehicle): Wish {
    const stop = this.outcome === 'caught' || this.wrecked;
    let room = 99;
    for (const o of ctx.vehicles) {
      const ahead = (o.position.z - v.position.z) * v.dir;
      if (o !== v && ahead > 0 && Math.abs(o.position.x - v.position.x) < 2.2) room = Math.min(room, ahead - 5 - Math.max(0, v.speed - o.speed) * 2);
    }
    // The brake pedal of a standing car would be reverse.
    const halt = stop || room < 9, rolling = v.velocity.dot(v.forward) > 1.2;
    return { left: false, right: false, gas: !stop && room > 20 && v.speed < 36, brake: halt && rolling, handbrake: halt && !rolling };
  }

  private end(ctx: GameContext, how: 'away' | 'caught'): void {
    this.outcome = how; this.ending = 0;
    this.letGo();
    this.window?.leave(ctx);
    this.hud?.show(false);
  }

  update(ctx: GameContext, dt: number, view: View): void {
    const v = this.car, from = this.from;
    if (!v || !from) return;
    this.dt = dt;
    if (this.ending >= 0) this.ending += dt;
    const outside = this.ending >= 0.3 && this.outcome === 'away', { look } = this;
    look.idle += dt;
    // Eyes go back to the road by themselves.
    const back = this.keys.has('KeyC'), ease = 1 - Math.exp(-dt * (back ? 11 : 5));
    if (back) { look.yaw += (BACK - look.yaw) * ease; look.pitch += (-0.04 - look.pitch) * ease; look.idle = 1; }
    else if (look.idle > 0.9) { look.yaw -= look.yaw * ease; look.pitch -= look.pitch * ease; }
    from.figure.headless = !outside;
    from.runner.hold = sit(v, this.stance, clamp(look.yaw, -1.1, 1.1)); from.runner.held = 1;
    if (!this.steering || !this.window) { from.runner.update(dt); from.figure.follow(from.runner); }
    from.figure.group.visible = true;
    if (outside) this.lastLook(v, view); else this.eyes(ctx, v, dt, view);
    this.hud?.speed(v.velocity.dot(v.forward));
    this.hud?.police(this.chased && this.ending < 0 ? this.chase!.hold : 0, this.chased && this.ending < 0 ? this.chase!.lost : 0);
    if (this.ending < 0) { this.dark = Math.max(0, this.dark - dt / FADE); return; }
    if (this.outcome === 'caught') {
      this.told = true;
      this.dark = smooth((this.ending - 1.6) / FADE);
      this.done = this.ending > 1.6 + FADE && v.speed < 0.5 || this.ending > 6;
      return;
    }
    // A blink joins the two places the camera is in.
    this.told = this.ending > 1;
    this.dark = Math.max(1 - Math.abs(this.ending - 0.3) / 0.28, smooth((this.ending - LAST_LOOK + FADE) / FADE));
    this.done = this.ending > LAST_LOOK;
  }

  draw(ctx: GameContext): void {
    if (!this.steering || !this.window) return;
    const { runner, figure } = this.from!;
    this.window.view(ctx, this.dt);
    this.window.act(ctx, this.stance, runner, this.dt);
    figure.follow(runner);
  }

  /** From the driver's seat, with a head that sways against braking and turning. */
  private eyes(ctx: GameContext, v: Vehicle, dt: number, view: View): void {
    const [x, y, z] = v.spec.seat, { look, lean } = this, t = ctx.time;
    M.copy(v.matrix).setPosition(0, 0, 0).transpose();
    A.copy(v.accel).clampLength(0, 60).applyMatrix4(M);
    lean.lerp(Q.set(clamp(-A.x * 0.0045, -0.07, 0.07), clamp(-A.y * 0.003, -0.05, 0.05), clamp(-A.z * 0.005, -0.06, 0.14)), 1 - Math.exp(-dt * 7));
    // Looking over the right shoulder, one also leans in between the seats, to see past them.
    const over = smooth((-look.yaw - 1.2) / 1.3), side = -0.36 * over;
    // Slow enough for any frame rate: anything faster turns into shaking hands and dashboard.
    const float = 0.0012 * Math.min(1, v.speed / 45);
    P.set(x + EYES.x + side, y + EYES.y + 0.04 * over, z + EYES.z - 0.3 * over).add(lean);
    P.y += float * (Math.sin(t * 7) + 0.5 * Math.sin(t * 11.3 + 1)); P.x += float * 0.6 * Math.sin(t * 5.1 + 2);
    v.deform(P.x, P.y, P.z, view.pos);
    // Eyes stay on where the road goes while the car points across it to change lanes.
    const off = Math.atan2(v.forward.x * v.dir, v.forward.z * v.dir), steady = off * 0.45 * smooth((v.speed - 8) / 10) * (1 - smooth((Math.abs(off) - 0.35) / 0.4)) * (1 - smooth(Math.abs(look.yaw) / 1.2));
    const yaw = look.yaw - steady, cy = Math.cos(yaw), cp = Math.cos(look.pitch - 0.035);
    view.look.set(Math.sin(yaw) * cp, Math.sin(look.pitch - 0.035), cy * cp).transformDirection(v.matrix).multiplyScalar(20).add(view.pos);
    view.up = (view.up ?? new Vector3()).copy(v.up);
    view.fov = 66 + 8 * smooth((v.speed - 15) / 45);
  }

  /** The camera stays behind while the car goes, or looks down on what is left of it. */
  private lastLook(v: Vehicle, view: View): void {
    const t = this.ending - 0.3, k = smooth(t / LAST_LOOK), p = v.position;
    view.up = undefined;
    if (this.wrecked) {
      const a = 0.7 + t * 0.12;
      view.pos.set(p.x - Math.sign(p.x) * Math.cos(a) * 6.5, 2.4 + t * 0.45, p.z - v.dir * Math.sin(a) * 7);
    } else view.pos.set(p.x * (1 - 0.35 * k), 2.1 + 9 * k, p.z - v.dir * (7.5 + 34 * k));
    this.spot.set(p.x, p.y + 1, p.z);
    view.look.copy(this.spot); view.fov = 46;
  }

  /** The player lets go of the wheel for good. The road stays as it is for whatever follows; `reset` puts it back. */
  clear(): void {
    this.letGo();
    this.hud?.show(false);
    if (this.from) { this.from.figure.headless = false; this.shade(true); }
    if (this.car) { this.car.controls.throttle = 0; this.car.controls.brake = 1; this.car.controls.steer = 0; this.car.controls.handbrake = false; }
    this.car = this.from = null;
  }

  /** Inside the car his shadow is lost in that of the roof, and costs a quarter million triangles. */
  private shade(on: boolean): void { this.from!.figure.group?.traverse((o) => { o.castShadow = on; }); }

  /** Back to the road at the bridge, for a fresh round. */
  reset(ctx: GameContext): void {
    if (this.car) { this.window?.leave(ctx); this.clear(); }
    if (this.chased) { this.chase!.clear(ctx); this.chased = false; }
    this.host.environment.endless = false; bending.amount = 0;
  }
}
