import { Quaternion, Vector3, type Object3D } from 'three';
import type { GameContext, System } from '../core/context';
import { BRIDGE } from '../world/road';
import { CATALOG } from './catalog';
import type { ItemSystem } from './items';

const EYE = 1.68;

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
  onSelect?: (i: number) => void;
  onSlow?: () => void;
  onReset?: () => void;

  constructor(private items: ItemSystem) {}

  init(ctx: GameContext): void {
    const el = ctx.renderer.domElement;
    ctx.scene.add(ctx.camera);
    let dragging = false;
    const lock = () => { try { void Promise.resolve(el.requestPointerLock?.()).catch(() => {}); } catch { /* drag to look still works */ } };
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      if (document.pointerLockElement !== el) lock();
      dragging = true; this.charging = this.ready;
    });
    addEventListener('pointerup', (e) => { if (e.button === 0) { dragging = false; this.release(ctx); } });
    addEventListener('pointermove', (e) => {
      if (!this.enabled || (document.pointerLockElement !== el && !dragging)) return;
      const s = 0.0021 * (ctx.camera.fov / 65);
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
    addEventListener('blur', () => { this.keys.clear(); this.charging = false; });
  }

  select(i: number): void {
    this.selected = (i + CATALOG.length) % CATALOG.length;
    this.onSelect?.(this.selected);
  }

  private get ready(): boolean { return this.enabled && this.armed; }

  release(ctx: GameContext): void {
    if (this.charging && this.ready) this.throw(ctx, Math.max(0.12, this.charge));
    this.charging = false; this.charge = 0;
  }

  /** Throws the selected item where the player looks. power 0..1. */
  throw(ctx: GameContext, power: number): void {
    const def = CATALOG[this.selected];
    // An arm delivers roughly fixed energy, so heavy things go slower.
    const top = Math.min(17, Math.sqrt((2 * 420) / (def.mass + 1.2)) + 2);
    const dir = new Vector3(0, 0, -1).applyQuaternion(ctx.camera.quaternion);
    dir.y += 0.08; dir.normalize();
    const p = this.pos.clone().addScaledVector(dir, 0.55);
    p.y = Math.max(p.y - 0.12, BRIDGE.deck + BRIDGE.parapet + def.size + 0.14);
    const right = new Vector3(1, 0, 0).applyQuaternion(ctx.camera.quaternion);
    const spin = right.multiplyScalar(-(1.5 + 5 * power)).add(new Vector3(ctx.random() - 0.5, ctx.random() - 0.5, ctx.random() - 0.5));
    const item = this.items.spawn(ctx, def, p, new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), this.yaw), dir.multiplyScalar(top * power), spin);
    this.kick = power;
    ctx.events.emit('itemThrown', { item });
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
    this.charge = this.charging ? Math.min(1, this.charge + dt / 0.9) : 0;
    this.kick *= Math.exp(-dt * 7);
    const c = ctx.camera;
    c.position.copy(this.pos);
    c.position.y += Math.sin(this.bob) * 0.022;
    c.rotation.set(this.pitch - this.kick * 0.035 + this.charge * 0.02, this.yaw, 0, 'YXZ');
    // The item in hand.
    if (this.heldId !== this.selected) {
      if (this.held) c.remove(this.held);
      this.held = CATALOG[this.selected].build();
      this.heldId = this.selected;
      c.add(this.held);
    }
    const h = this.held!, size = CATALOG[this.selected].size;
    const near = 0.62 + size * 2.4;
    h.visible = this.armed && this.kick < 0.12;
    h.position.set(0.27 + size * 0.9, -0.27 - size * 0.8 + this.charge * 0.05, -near + this.charge * 0.13);
    h.rotation.set(0.25 - this.charge * 0.5, 0.5, 0.1);
    h.scale.setScalar(CATALOG[this.selected].id === 'tyre' ? 0.33 : 1);
  }
}
