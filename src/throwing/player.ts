import { Quaternion, Vector3, type Mesh, type Object3D } from 'three';
import type { GameContext, System } from '../core/context';
import { BRIDGE } from '../world/road';
import { CATALOG, type ItemDef } from './catalog';
import type { ItemSystem } from './items';
import { model } from './stock';

/** Eye height over the deck. The kerb he stands on takes 0.16 of it. */
const EYE = 2.1, FOV = 65, ZOOM = 27;
const ease = (x: number) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };

/** Seconds to wind up fully. A bottle is up in a moment, a washing machine takes a heave. */
export const windUp = (mass: number) => 0.5 + Math.min(0.6, mass / 90);

/**
 * How fast a throw leaves the hands, m/s. An arm delivers roughly fixed energy, so heavy things go
 * slower. Most of the speed comes early in the wind-up: half of it already gives 84%.
 */
export function throwSpeed(mass: number, charge: number): number {
  const top = Math.min(23, Math.sqrt(2000 / (mass + 1.2)) + 3), rest = 1 - Math.max(0, Math.min(1, charge));
  return top * (0.35 + 0.65 * (1 - rest * rest));
}

/** How far he leans out over the railing, 0..1: only when close to it, facing it and looking down. */
export function leanOut(pos: Vector3, yaw: number, pitch: number): number {
  const facing = -Math.cos(yaw) * Math.sign(pos.z), gap = BRIDGE.halfWidth - Math.abs(pos.z);
  return ease((-pitch - 0.22) / 0.55) * ease((facing - 0.2) / 0.5) * ease((1.3 - gap) / 0.6);
}

/**
 * Where a throw leaves the hands. Leaning over the edge, that is just past the railing, where the
 * thing is already seen being held; anywhere else it only has to clear the railing's height.
 */
export function launchPoint(eye: Vector3, dir: Vector3, def: ItemDef): Vector3 {
  const reach = Math.max(...def.spheres.map((s) => Math.hypot(s[0], s[1], s[2]) + s[3])), p = eye.clone().addScaledVector(dir, 0.55);
  p.y = Math.max(p.y - 0.12, BRIDGE.deck + BRIDGE.parapet + def.size + 0.14);
  const side = Math.sign(eye.z), flat = Math.hypot(dir.x, dir.z) || 1, out = (dir.z / flat) * side, far = BRIDGE.halfWidth + reach + 0.12;
  if (out > 0.3 && BRIDGE.halfWidth - Math.abs(eye.z) < 1.2) {
    const go = Math.max(0, (far - Math.abs(p.z)) / out);
    p.x += (dir.x / flat) * go; p.z += (dir.z / flat) * go;
    p.y = Math.max(eye.y - 0.35, BRIDGE.deck + 0.9);
  }
  return p;
}

/** First-person control: walk the bridge, aim, wind up, throw. */
export class Player implements System {
  yaw = 0;
  pitch = -0.32;
  selected = 0;
  /** 0..1 while the throw is being wound up. */
  charge = 0;
  readonly pos = new Vector3(-6.4, BRIDGE.deck + EYE, -BRIDGE.halfWidth + 0.55);
  /** False while a cinematic has the camera: no moving, looking or throwing. */
  enabled = true;
  /** False when there is nothing left to throw. Walking and looking still work. */
  armed = true;
  private vel = new Vector3();
  private keys = new Set<string>();
  private charging = false;
  private held: Object3D | null = null;
  private heldId = -1;
  private bob = 0;
  private kick = 0;
  private zooming = false;
  /** 0..1 while the next thing is lifted into view. */
  private lift = 1;
  private lean = 0;
  onSelect?: (i: number) => void;
  onSlow?: () => void;
  onReset?: () => void;

  constructor(private items: ItemSystem) {}

  init(ctx: GameContext): void {
    const el = ctx.renderer.domElement;
    ctx.scene.add(ctx.camera);
    let dragging = false;
    const lock = () => { try { void Promise.resolve(el.requestPointerLock?.()).catch(() => {}); } catch { /* drag to look still works */ } };
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    addEventListener('pointerup', (e) => { if (e.button === 2) this.zooming = false; });
    el.addEventListener('pointerdown', (e) => {
      if (e.button === 2) this.zooming = true;
      if (e.button !== 0) return;
      if (document.pointerLockElement !== el) lock();
      dragging = true; this.charging = this.ready;
    });
    addEventListener('pointerup', (e) => { if (e.button === 0) { dragging = false; this.release(ctx); } });
    addEventListener('pointermove', (e) => {
      if (!this.enabled || (document.pointerLockElement !== el && !dragging)) return;
      const s = 0.0021 * (ctx.camera.fov / FOV);
      this.yaw -= e.movementX * s;
      this.pitch = Math.max(-1.45, Math.min(1.2, this.pitch - e.movementY * s));
    });
    addEventListener('wheel', (e) => { if (this.enabled) this.select(this.selected + Math.sign(e.deltaY)); }, { passive: true });
    addEventListener('keydown', (e) => {
      if (e.repeat) return;
      this.keys.add(e.code);
      if (/^Digit[1-9]$/.test(e.code)) { const i = +e.code[5] - 1; if (i < CATALOG.length) this.select(i); }
      if (e.code === 'Space') { this.charging = this.ready; e.preventDefault(); }
      if (e.code === 'KeyQ') this.onSlow?.();
      if (e.code === 'KeyR') this.onReset?.();
    });
    addEventListener('keyup', (e) => { this.keys.delete(e.code); if (e.code === 'Space') this.release(ctx); });
    addEventListener('blur', () => this.letGo());
  }

  /** Forgets every key and button held down, without throwing. */
  letGo(): void { this.keys.clear(); this.charging = this.zooming = false; this.charge = 0; }

  select(i: number): void {
    this.selected = (i + CATALOG.length) % CATALOG.length;
    this.onSelect?.(this.selected);
  }

  private get ready(): boolean { return this.enabled && this.armed; }

  release(ctx: GameContext): void {
    if (this.charging && this.ready) this.throw(ctx, Math.max(0.12, this.charge));
    this.charging = false; this.charge = 0;
  }

  /** Throws the selected item where the player looks. power 0..1 is how far the throw was wound up. */
  throw(ctx: GameContext, power: number): void {
    const def = CATALOG[this.selected];
    const dir = new Vector3(0, 0, -1).applyQuaternion(ctx.camera.quaternion);
    dir.y += 0.08; dir.normalize();
    const p = launchPoint(this.eye(new Vector3()), dir, def);
    const right = new Vector3(1, 0, 0).applyQuaternion(ctx.camera.quaternion);
    const spin = right.multiplyScalar(-(1.5 + 5 * power)).add(new Vector3(ctx.random() - 0.5, ctx.random() - 0.5, ctx.random() - 0.5));
    const item = this.items.spawn(ctx, def, p, new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), this.yaw), dir.multiplyScalar(throwSpeed(def.mass, power)), spin);
    this.kick = power; this.lift = 0;
    ctx.events.emit('itemThrown', { item });
  }

  /** Where he looks from, leaning included. */
  private eye(out: Vector3): Vector3 {
    out.copy(this.pos);
    out.z += Math.sign(out.z) * this.lean * 0.75; out.y -= this.lean * 0.12;
    return out;
  }

  render(ctx: GameContext, _dt: number, dt: number): void {
    if (!this.ready) { this.charging = false; this.charge = 0; }
    if (!this.enabled) { if (this.held) this.held.visible = false; return; }
    const k = this.keys, f = (+k.has('KeyW') || +k.has('ArrowUp')) - (+k.has('KeyS') || +k.has('ArrowDown'));
    const s = (+k.has('KeyD') || +k.has('ArrowRight')) - (+k.has('KeyA') || +k.has('ArrowLeft'));
    const speed = k.has('ShiftLeft') ? 5 : 2.4, sy = Math.sin(this.yaw), cy = Math.cos(this.yaw), l = Math.hypot(f, s) || 1;
    const tx = ((-sy * f + cy * s) / l) * speed, tz = ((-cy * f - sy * s) / l) * speed, a = Math.min(1, dt * 10);
    this.vel.x += (tx - this.vel.x) * a; this.vel.z += (tz - this.vel.z) * a;
    this.pos.x = Math.max(-24, Math.min(24, this.pos.x + this.vel.x * dt));
    const lim = BRIDGE.halfWidth - 0.5;
    this.pos.z = Math.max(-lim, Math.min(lim, this.pos.z + this.vel.z * dt));
    this.bob += Math.hypot(this.vel.x, this.vel.z) * dt * 4.2;
    const { size, mass } = CATALOG[this.selected];
    this.charge = this.charging ? Math.min(1, this.charge + dt / windUp(mass)) : 0;
    this.kick *= Math.exp(-dt * 7);
    const c = ctx.camera;
    this.lean += (leanOut(this.pos, this.yaw, this.pitch) - this.lean) * Math.min(1, dt * 7);
    this.eye(c.position);
    c.position.y += Math.sin(this.bob) * 0.022;
    c.rotation.set(this.pitch - this.kick * 0.035 + this.charge * 0.02, this.yaw, 0, 'YXZ');
    const fov = c.fov + ((this.zooming ? ZOOM : FOV) - c.fov) * Math.min(1, dt * 11);
    if (Math.abs(fov - c.fov) > 0.01) { c.fov = fov; c.updateProjectionMatrix(); }
    // The item in hand.
    if (this.heldId !== this.selected) {
      if (this.held) c.remove(this.held);
      this.held = model(CATALOG[this.selected]);
      this.heldId = this.selected; this.lift = Math.min(this.lift, 0.35);
      this.held.traverse((o) => {
        // Always in front of the railing: it is in your arms, not beyond it.
        const m = o as Mesh; m.castShadow = false;
        m.onBeforeRender = (r) => r.getContext().depthRange(0, 0.02); m.onAfterRender = (r) => r.getContext().depthRange(0, 1);
      });
      c.add(this.held);
    }
    const h = this.held!, near = 0.62 + size * 2.4, k0 = this.charge, strain = k0 * Math.min(1, mass / 40);
    if (this.kick < 0.12) this.lift = Math.min(1, this.lift + dt / 0.38);
    const up = 1 - (1 - this.lift) ** 3, t = performance.now() / 1000, sway = Math.sin(this.bob * 0.5) * 0.012, breath = Math.sin(t * 1.7) * 0.004;
    h.visible = this.armed && this.kick < 0.12 && !(this.zooming && !this.charging);
    // Winding up draws it back over the shoulder; heavy things tremble at the top.
    h.position.set(0.27 + size * 0.9 + k0 * 0.05 + sway, -0.27 - size * 0.8 + k0 * (0.1 + size * 0.3) + breath - (1 - up) * (0.5 + size), -near + k0 * 0.17);
    h.position.x += Math.sin(t * 47) * 0.004 * strain * k0; h.position.y += Math.sin(t * 39) * 0.004 * strain * k0;
    h.rotation.set(0.25 - k0 * 0.75 + (1 - up) * 0.5, 0.5 + k0 * 0.12, 0.1 - k0 * 0.1);
  }
}
