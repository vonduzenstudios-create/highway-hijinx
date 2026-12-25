import { Quaternion, Vector3 } from 'three';
import type { GameContext, System } from '../core/context';
import type { Runner } from '../round/runner';
import type { Stance } from '../round/stance';
import type { Vehicle } from '../vehicles/vehicle';
import type { ItemDef } from './catalog';
import { ThrowingArm } from './arm';
import type { Item } from './item';
import type { ItemSystem } from './items';
import { LOOT } from './loot';
import { throwSpeed, windUp } from './player';

const G = 9.81, FOV = 62;
/** Seconds between finds, once the seats are nearly bare. */
const RUMMAGE = 5;
/** Further from the car than this, thrown things are forgotten. Metres. */
const FAR = 250;
const UP = new Vector3(0, 1, 0), A = new Vector3(), B = new Vector3(), Q = new Quaternion(), P = new Quaternion();
const ease = (x: number) => x * x * (3 - 2 * x);

/**
 * The direction in which something thrown at `speed` meets a target `gap` away that drifts at `drift`,
 * falling on the way. Null when it is out of reach.
 */
export function lob(gap: Vector3, drift: Vector3, speed: number, out = new Vector3()): Vector3 | null {
  for (let t = 0.08; t < 2.2; t += 0.005) {
    out.copy(gap).addScaledVector(drift, t).divideScalar(t); out.y += 0.5 * G * t;
    if (out.length() <= speed) return out.normalize();
  }
  return null;
}

/** What happens to lie in this car: how many of each thing in LOOT. Always enough to fight with. */
export function stash(random: () => number): number[] {
  const n = LOOT.map((d) => (d.mass < 2 ? 1 + Math.floor(random() * 3) : Math.floor(random() * 2.6)));
  if (n.reduce((s, k, i) => s + (LOOT[i].mass >= 3 ? k : 0), 0) === 0) n[LOOT.length - 1] = 1;
  return n;
}

/**
 * Throwing out of the getaway car. Hold the right mouse button or E to lean out of the driver's window
 * and look back; hold and let go of the left one to throw. Without leaning, a throw goes blindly over
 * the shoulder, helped towards the police car behind.
 */
export class WindowThrower implements System {
  selected = 0;
  /** 0..1 while the throw is being wound up. */
  charge = 0;
  /** 0 behind the wheel, 1 out of the window looking back. */
  leaning = 0;
  /** How many of each thing in LOOT are left in the car. */
  left: number[] = LOOT.map(() => 0);
  /** Something was picked, thrown or found. */
  onChange?: () => void;
  private car: Vehicle | null = null;
  private wants = false;
  private charging = false;
  private out = 0;
  /** Aim relative to straight back, radians. Positive yaw turns towards the car. */
  private yaw = 0;
  private pitch = -0.08;
  private search = 0;
  /** 1 just after a throw, dying away. Kicks the view. */
  private kick = 0;
  private readonly arm = new ThrowingArm();
  private readonly mine = new Map<Item, number>();

  constructor(private items: ItemSystem) {}

  get active(): boolean { return !!this.car; }
  private get def(): ItemDef | null { return this.left[this.selected] > 0 ? LOOT[this.selected] : null; }

  init(ctx: GameContext): void {
    addEventListener('pointerdown', (e) => { if (!this.car) return; if (e.button === 2) this.wants = true; if (e.button === 0) this.charging = !!this.def && !this.arm.busy; });
    addEventListener('pointerup', (e) => { if (e.button === 2) this.wants = false; if (e.button === 0) this.release(); });
    addEventListener('keydown', (e) => { if (this.car && e.code === 'KeyE') this.wants = true; });
    addEventListener('keyup', (e) => { if (e.code === 'KeyE') this.wants = false; });
    addEventListener('blur', () => this.letGo());
    addEventListener('wheel', (e) => { if (this.car && e.deltaY) this.step(Math.sign(e.deltaY)); }, { passive: true });
    addEventListener('pointermove', (e) => { if (this.car && this.leaning > 0.05 && (document.pointerLockElement || e.buttons)) this.look(e.movementX, e.movementY); });
  }

  /** The player has taken the wheel. */
  enter(ctx: GameContext, car: Vehicle): void {
    this.car = car; this.left = stash(ctx.random);
    this.yaw = 0; this.pitch = -0.08; this.leaning = this.out = this.search = 0;
    this.letGo();
    this.selected = this.left.findIndex((n) => n > 0);
    this.onChange?.();
  }

  leave(_ctx: GameContext): void {
    this.car = null; this.leaning = this.out = 0; this.letGo(); this.arm.reset(); this.onChange?.();
  }

  letGo(): void { this.wants = this.charging = false; this.charge = 0; }

  look(dx: number, dy: number): void {
    this.yaw = Math.max(-1.1, Math.min(0.75, this.yaw - dx * 0.0019)); this.pitch = Math.max(-0.7, Math.min(0.45, this.pitch - dy * 0.0019));
  }

  /** Picks something. Nothing happens when there is none of it. */
  select(i: number): void { if (this.left[i] > 0 && !this.arm.busy) { this.selected = i; this.onChange?.(); } }
  /** The next thing there is, one way or the other. */
  private step(way: number): void {
    for (let k = 1; k <= LOOT.length; k++) { const i = (this.selected + way * k + LOOT.length * k) % LOOT.length; if (this.left[i] > 0) { this.select(i); return; } }
  }

  /** The police car that is worth aiming at: the nearest one behind. */
  target(ctx: GameContext): Vehicle | null {
    let best: Vehicle | null = null, near = 45;
    for (const v of ctx.vehicles) {
      if (v === this.car || !v.police) continue;
      const l = this.car!.toLocal(v.position, A);
      if (l.z < 0 && l.length() < near) { near = l.length(); best = v; }
    }
    return best;
  }

  /** The player lets go of the button: the arm swings, and the thing flies when the hand is out of the window. */
  release(): void {
    if (this.charging && this.car) this.arm.fling(Math.max(0.15, this.charge));
    this.charging = false; this.charge = 0;
  }

  /** Lets go of the chosen thing. power 0..1. */
  throw(ctx: GameContext, power: number): Item | null {
    const { car, def } = this;
    if (!car || !def) return null;
    // Out of the window at arm's length, past the mirror and the door.
    const reach = def.size * 1.2, from = car.toWorld(car.spec.width / 2 + 0.22 + reach, car.spec.beltY + 0.34, car.spec.seat[2] - 0.25, new Vector3());
    const speed = throwSpeed(def.mass, power), dir = new Vector3(), seen = this.leaning > 0.6, foe = this.target(ctx);
    if (seen) { dir.set(0, 0, -1).applyQuaternion(ctx.camera.quaternion); dir.y += 0.06; dir.normalize(); }
    else dir.copy(car.forward).negate().setY(0.12).normalize();
    if (foe) {
      // The windscreen, where it hurts.
      const at = foe.toWorld(0, foe.spec.cowlY + 0.06, foe.spec.cowl, new Vector3()), help = lob(at.sub(from), foe.velocity.clone().sub(car.velocity), speed);
      if (help) {
        const off = dir.angleTo(help), pull = seen ? 0.7 * Math.max(0, 1 - off / 0.16) : 1;
        dir.lerp(help, pull).normalize();
        // Nobody throws well without looking.
        if (!seen) dir.add(B.set(ctx.random() - 0.5, (ctx.random() - 0.5) * 0.35, ctx.random() - 0.5).multiplyScalar(0.13)).normalize();
      }
    }
    const side = B.setFromMatrixColumn(car.matrix, 0), spin = side.clone().multiplyScalar(2 + 4 * power).add(new Vector3(ctx.random() - 0.5, ctx.random() - 0.5, ctx.random() - 0.5));
    const item = this.items.spawn(ctx, def, from, new Quaternion().setFromAxisAngle(UP, Math.atan2(dir.x, dir.z)), dir.clone().multiplyScalar(speed).add(car.velocity), spin);
    // It crosses the corner of the player's own car. Let it pass until it is clear of the boot.
    item.body.spares = car.body;
    this.mine.set(item, ctx.time);
    this.left[this.selected]--; this.kick = power;
    if (!this.left[this.selected]) this.step(1);
    this.onChange?.();
    ctx.events.emit('itemThrown', { item });
    return item;
  }

  postStep(ctx: GameContext, dt: number): void {
    for (const [it, t] of this.mine) if (ctx.time - t > 0.7) { it.body.spares = null; this.mine.delete(it); }
    if (!this.car) return;
    const power = this.arm.step(dt, this.charging, this.charge);
    if (power) this.throw(ctx, power);
    for (const it of [...ctx.items]) if (Math.abs(it.position.z - this.car.position.z) > FAR) this.items.remove(ctx, it);
    // Running low: a hand under the seat finds something now and then.
    if (this.left.reduce((a, b) => a + b, 0) >= 3) { this.search = 0; return; }
    this.search += dt;
    if (this.search < RUMMAGE) return;
    this.search = 0; this.left[Math.floor(ctx.random() * LOOT.length)]++;
    if (!this.left[this.selected]) this.step(1);
    this.onChange?.();
  }

  /**
   * Moves the camera out of the window. Whoever drives calls this each frame, straight after putting the
   * camera at the driver's eyes; it is not in the game's list of systems to render.
   */
  view(ctx: GameContext, dt: number): void {
    const { car } = this, c = ctx.camera;
    if (!car) return;
    this.out = Math.max(0, Math.min(1, this.out + (this.wants ? dt : -dt) / 0.32));
    this.leaning = ease(this.out);
    this.charge = this.charging && this.def ? Math.min(1, this.charge + dt / windUp(this.def.mass)) : 0;
    this.kick *= Math.exp(-dt * 7);
    if (this.leaning > 0) {
      const s = car.spec, k = this.leaning, ahead = Math.atan2(-car.forward.x, -car.forward.z);
      car.toWorld(s.width / 2 + 0.26, Math.min(s.height + 0.1, s.beltY + 0.52), s.seat[2] - 0.05, B);
      // Sideways first, then back: the head goes through the window, not the roof pillar.
      c.position.lerp(B, k);
      // Turn over the left shoulder, whatever the head was doing before.
      A.set(0, 0, -1).applyQuaternion(c.quaternion);
      let from = Math.atan2(-A.x, -A.z) - ahead; from = Math.atan2(Math.sin(from), Math.cos(from));
      const tilt = Math.asin(Math.max(-1, Math.min(1, A.y)));
      Q.setFromAxisAngle(UP, ahead + from + (Math.PI + this.yaw - from) * k);
      P.setFromAxisAngle(A.set(1, 0, 0), tilt + (this.pitch - this.kick * 0.04 + this.charge * 0.02 - tilt) * k);
      c.quaternion.copy(Q).multiply(P);
      c.fov += (FOV - c.fov) * k; c.updateProjectionMatrix();
    }
  }

  /** His arm and what is in it. After view(), with the stance that has him at the wheel; moves him into it. */
  act(ctx: GameContext, stance: Stance, man: Runner, dt: number): void {
    const { car } = this;
    if (car) this.arm.pose(car, ctx.camera, this.leaning, stance);
    man.update(dt);
    if (car) this.arm.carry(ctx.scene, this.def, man.joints.handR, man.joints.foreR, car, this.leaning);
  }
}
