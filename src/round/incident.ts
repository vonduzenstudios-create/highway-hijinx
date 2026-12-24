import { Vector3 } from 'three';
import type { EventBus } from '../core/events';
import type { Item } from '../throwing/item';
import type { Vehicle } from '../vehicles/vehicle';

/** The moment something the player threw struck a car. */
export interface Strike { t: number; item: Item | null; car: Vehicle; at: Vector3; impulse: number; thrown: number }
/** Two cars, or a car and something solid, meeting hard. */
export interface Smash { t: number; car: Vehicle; other: Vehicle | null; at: Vector3; impulse: number }

/** An airbag going off. */
export interface Bang { t: number; car: Vehicle; /** The driver lost their glasses to it. */ glasses: boolean }

/** What the replay is about: who was hit first, the worst of what followed, and the airbags. */
export interface Incident { strike: Strike; smashes: Smash[]; bangs: Bang[] }

/** Keeps notes while the player throws, and picks out what is worth seeing again. */
export class Witness {
  readonly strikes: Strike[] = [];
  readonly smashes: Smash[] = [];
  readonly bangs: Bang[] = [];
  private crashes: { t: number; car: Vehicle; at: Vector3 }[] = [];
  private throws = new Map<Item, number>();

  listen(events: EventBus, now: () => number): void {
    events.on('itemThrown', ({ item }) => { if (item) this.throws.set(item, now()); });
    events.on('itemHitVehicle', ({ item, vehicle, point, impulse, speed }) => {
      const thrown = this.throws.get(item);
      if (thrown === undefined || speed < 3) return;
      const s = this.strikes.find((q) => q.item === item && q.car === vehicle);
      if (s) { if (now() - s.t < 0.15) s.impulse = Math.max(s.impulse, impulse); return; }
      this.strikes.push({ t: now(), item, car: vehicle, at: point.clone(), impulse, thrown });
    });
    events.on('vehicleCrashed', ({ vehicle, point }) => { this.crashes.push({ t: now(), car: vehicle, at: point.clone() }); });
    events.on('airbagFired', ({ vehicle }) => { this.bangs.push({ t: now(), car: vehicle, glasses: false }); });
    events.on('airbagHitFace', ({ vehicle, glasses }) => { const b = this.bangs.find((q) => q.car === vehicle); if (b) b.glasses ||= glasses; });
    events.on('vehicleHit', ({ vehicle, other, point, impulse, speed, surface }) => {
      if (impulse < 1200 || speed < 2.5 || surface === 'asphalt' || surface === 'grass') return;
      const same = this.smashes.find((s) => now() - s.t < 1.2 && ((s.car === vehicle && s.other === other) || (s.car === other && s.other === vehicle)));
      // Remember when they met, and how hard it got.
      if (same) { same.impulse = Math.max(same.impulse, impulse); return; }
      this.smashes.push({ t: now(), car: vehicle, other, at: point.clone(), impulse });
    });
  }

  clear(): void { this.strikes.length = this.smashes.length = this.bangs.length = this.crashes.length = 0; this.throws.clear(); }

  /** The throw that did the most, and up to `max` of the hardest smashes. Only what lies between `from` and `to`. */
  pick(from: number, to: number, max = 2): Incident | null {
    const inside = (t: number) => t >= from + 0.5 && t <= to;
    const smashes = this.smashes.filter((s) => inside(s.t)), strikes = this.strikes.filter((s) => inside(s.t));
    let best: Strike | null = null, top = -Infinity;
    for (const s of strikes) {
      // What came of it: everything that crashed in the next seconds, most of all the car itself.
      let score = Math.min(3, s.impulse / 150);
      for (const c of this.crashes) if (c.t >= s.t - 0.05 && c.t < s.t + 7) score += c.car === s.car ? 2 : 1;
      for (const m of smashes) if (m.t >= s.t && m.t < s.t + 7) score += (m.other ? 1.5 : 0.7) * Math.min(1.5, m.impulse / 8000) * (m.car === s.car || m.other === s.car ? 2 : 1);
      // Through the windscreen makes the better picture.
      const l = s.car.toLocal(s.at, new Vector3());
      if (l.z > s.car.spec.roofRear) score += 1;
      if (score > top) { top = score; best = s; }
    }
    if (!best) {
      // Nothing touched a car directly: it bounced, burst or was dodged. Start from the first crash.
      const c = this.crashes.find((q) => inside(q.t));
      if (!c) return null;
      const item = [...this.throws].filter(([, t]) => t < c.t).pop();
      best = { t: c.t, item: item?.[0] ?? null, car: c.car, at: c.at, impulse: 0, thrown: item?.[1] ?? c.t - 1.5 };
    }
    const strike = best, worst: Smash[] = [];
    for (const s of [...smashes].sort((a, b) => weight(b) - weight(a))) {
      if (worst.length >= max) break;
      if (s.t < strike.t - 0.2) continue;
      if (worst.every((o) => Math.abs(o.t - s.t) > 0.9 || o.at.distanceTo(s.at) > 14)) worst.push(s);
    }
    return { strike, smashes: worst.sort((a, b) => a.t - b.t), bangs: this.bangs.filter((b) => inside(b.t) && b.t > strike.t - 0.2) };
  }
}

/** Cars into cars come first. */
const weight = (s: Smash) => s.impulse * (s.other ? 2.5 : 1);
