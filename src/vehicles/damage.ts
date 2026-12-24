import { Vector3 } from 'three';
import type { GameContext, System } from '../core/context';
import type { Contact } from '../physics/world';
import { Item } from '../throwing/item';
import { topline } from './spec';
import { Glass, Vehicle, type GlassPane } from './vehicle';

const P = new Vector3(), N = new Vector3(), L = new Vector3(), D = new Vector3();

/** Which pane covers a point in the car's rest frame, if any. Mirrors hhPane in the shader. */
export function paneAt(v: Vehicle, p: Vector3): GlassPane | null {
  const s = v.spec;
  if (p.y < s.beltY - 0.05) return null;
  if (p.z < s.cowl && p.z > s.roofFront + 0.05) return 'windshield';
  if (p.z < s.roofRear - 0.05 && p.z > s.deck) return 'rear';
  if (p.y < topline(s, p.z) - 0.1 && p.z > s.sideGlassEnd && p.z < s.cowl) return p.x > 0 ? 'left' : 'right';
  return null;
}

/**
 * Turns raw contacts into car damage: dents, glass, lost wheels, dead engines. Also the one
 * place that translates physics contacts into game events.
 */
export class DamageSystem implements System {
  private glassHealth = new WeakMap<Vehicle, Record<GlassPane, number>>();

  postStep(ctx: GameContext): void {
    for (const c of ctx.physics.contacts) {
      const a = c.a.owner, b = c.b?.owner ?? null;
      P.set(c.x, c.y, c.z); N.set(c.nx, c.ny, c.nz);
      if (a instanceof Item && b instanceof Vehicle) {
        ctx.events.emit('itemHitVehicle', { item: a, vehicle: b, point: P, normal: N, impulse: c.impulse, speed: c.speed });
        if (c.speed > 2) this.itemStrike(ctx, a, b, c);
      } else if (a instanceof Vehicle) {
        const other = b instanceof Vehicle ? b : null;
        if (b instanceof Item) continue;
        this.crash(ctx, a, other, c);
        if (other) this.crash(ctx, other, a, c);
      } else if (a instanceof Item && !b) {
        ctx.events.emit('itemHitWorld', { item: a, surface: c.surface, point: P, normal: N, impulse: c.impulse, speed: c.speed });
      }
    }
    for (const v of ctx.vehicles) {
      if (v.driven) continue;
      for (const w of v.wheels) if (w.attached && v.wheelBend(w) > 0.24) {
        w.attached = false;
        ctx.events.emit('wheelDetached', { vehicle: v, wheel: w });
      }
      if (v.engineAlive && this.engineCrush(v) > 0.3) {
        v.engineAlive = false;
        ctx.events.emit('engineDied', { vehicle: v });
      }
    }
  }

  private itemStrike(ctx: GameContext, item: Item, v: Vehicle, c: Contact): void {
    this.markCrashed(ctx, v, c.speed, c.impulse > 60);
    v.toLocal(P, L);
    const pane = paneAt(v, L);
    if (pane) { this.hurtGlass(ctx, v, pane, c.impulse * item.def.sharpness); return; }
    // Panels fold until they have eaten the energy of the blow.
    const depth = Math.min(0.42, 0.0028 * Math.sqrt(0.5 * c.impulse * c.speed) * item.def.sharpness);
    if (depth < 0.012) return;
    this.breakLamps(ctx, v, item.def.size + 0.12);
    D.copy(N).negate().transformDirection(new4(v));
    v.addDent({ x: L.x, y: L.y, z: L.z, radius: item.def.size * 0.9 + 0.16, depth, dx: D.x, dy: D.y, dz: D.z });
  }

  private crash(ctx: GameContext, v: Vehicle, other: Vehicle | null, c: Contact): void {
    if (c.surface === 'asphalt' || c.surface === 'grass') { if (c.impulse < 400) return; }
    ctx.events.emit('vehicleHit', {
      vehicle: v, other, surface: c.surface, point: P, normal: N, impulse: c.impulse, speed: c.speed, slide: c.slide,
    });
    this.markCrashed(ctx, v, c.speed, c.impulse > 900);
    if (c.impulse < 1500) return;
    v.toLocal(P, L);
    if (c.speed > 4) this.breakLamps(ctx, v, 0.35 + Math.min(0.5, c.impulse / 20000));
    // The shock runs through the body: panes near the hit go first.
    for (const pane of Object.keys(Glass) as GlassPane[]) {
      const s = v.spec;
      const z = pane === 'windshield' ? s.cowl : pane === 'rear' ? s.deck : 0;
      const x = pane === 'left' ? s.width / 2 : pane === 'right' ? -s.width / 2 : 0;
      const d = Math.hypot(L.x - x, L.z - z);
      this.hurtGlass(ctx, v, pane, (c.impulse / 42) / (1 + d * d));
    }
  }

  private hurtGlass(ctx: GameContext, v: Vehicle, pane: GlassPane, force: number): void {
    let h = this.glassHealth.get(v);
    if (!h) this.glassHealth.set(v, (h = { windshield: 260, rear: 90, left: 70, right: 70 }));
    const before = h[pane], bit = Glass[pane];
    if (before <= 0) return;
    h[pane] -= force;
    const point = P.clone();
    if (h[pane] <= 0) {
      v.brokenGlass |= bit;
      ctx.events.emit('glassBroke', { vehicle: v, pane, point });
    } else if (pane === 'windshield' && !(v.crackedGlass & bit) && h[pane] < 230) {
      // Laminated glass holds together; side and rear glass just goes.
      v.crackedGlass |= bit;
      ctx.events.emit('glassCracked', { vehicle: v, pane, point });
    }
  }

  /** Smashes the lamps within reach of the point in L. */
  private breakLamps(ctx: GameContext, v: Vehicle, reach: number): void {
    const s = v.spec;
    for (let i = 0; i < 4; i++) {
      if (v.brokenLamps & (1 << i)) continue;
      const front = i < 2, x = (i % 2 ? -1 : 1) * s.width * 0.37, y = (front ? s.noseY : s.tailY) - 0.15, z = (front ? 1 : -1) * (s.length / 2 - 0.12);
      if (Math.hypot(L.x - x, (L.y - y) * 0.7, L.z - z) > reach) continue;
      v.brokenLamps |= 1 << i;
      ctx.events.emit('lampBroke', { vehicle: v, front, point: v.toWorld(x, y, z) });
    }
  }

  private markCrashed(ctx: GameContext, v: Vehicle, speed: number, serious: boolean): void {
    if (v.crashed || !serious) return;
    v.crashed = true;
    ctx.events.emit('vehicleCrashed', { vehicle: v, point: P.clone(), speed });
  }

  /** How far the engine bay has shortened, as a fraction. */
  private engineCrush(v: Vehicle): number {
    const l = v.lattice, x = v.body.x, a = 1 + 12 * (l.nz - 1), b = 1 + 12 * (l.nz - 4);
    const d = Math.hypot(x[a * 3] - x[b * 3], x[a * 3 + 1] - x[b * 3 + 1], x[a * 3 + 2] - x[b * 3 + 2]);
    return 1 - d / (l.stations[l.nz - 1] - l.stations[l.nz - 4]);
  }
}

const new4 = (v: Vehicle) => v.matrix.clone().transpose();
