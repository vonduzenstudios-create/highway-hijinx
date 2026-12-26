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

/** Someone thrown out of their car: the way the middle of the body went, from the glass until it lay still. */
export interface Flight { t: number; car: Vehicle; /** 0 is the driver, 1 beside them, 2 and 3 behind. */ seat: number; path: { t: number; p: Vector3 }[]; landed: number | null; rest: number | null }

/** Someone whose clothes caught fire: the way they ran from then on, when they were down on the road, and when it was out. */
export interface Burn { t: number; car: Vehicle; /** As in `Flight`. */ seat: number; path: { t: number; p: Vector3 }[]; down: number | null; out: number | null }

/** Something odd worth a look: people after the money or stuck in glue, or a car that drags a thing along. From when to when, around where, and how much of it. */
export interface Antic { kind: 'money' | 'glue' | 'drag'; t: number; to: number; car: Vehicle; at: Vector3; much: number; item?: Item }

/** What the replay is about: who was hit first, the worst of what followed, the airbags, who was thrown out, who caught fire, and what else people did. `quiet` if nothing crashed. */
export interface Incident { strike: Strike; smashes: Smash[]; bangs: Bang[]; flights: Flight[]; burns: Burn[]; antics?: Antic[]; quiet?: boolean }

/** Most collisions in one replay, and how hard they must be to follow the first two (see `weight`), N s. */
const SHOWN = 8;
export const WORTH = 3500;
/** Longest a body is followed, seconds. */
const LONGEST = 8;
/** Longest someone on fire is followed, seconds, and how many of them one replay shows. */
export const BURNS_FOR = 15;
const TORCHES = 2;
/** Seconds of one antic that are shown. */
const ANTIC = 5.5;

/** Keeps notes while the player throws, and picks out what is worth seeing again. */
export class Witness {
  readonly strikes: Strike[] = [];
  readonly smashes: Smash[] = [];
  readonly bangs: Bang[] = [];
  readonly flights: Flight[] = [];
  readonly burns: Burn[] = [];
  readonly antics: Antic[] = [];
  /** Cars set alight by a petrol bomb. */
  private lit: { t: number; car: Vehicle; at: Vector3 }[] = [];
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
    events.on('driverEjected', ({ vehicle, position, seat = 0 }) => { this.flights.push({ t: now(), car: vehicle, seat, path: [{ t: now(), p: position.clone() }], landed: null, rest: null }); });
    events.on('bodyLanded', ({ vehicle, seat = 0 }) => { const f = this.flights.find((q) => q.car === vehicle && q.seat === seat); if (f) f.landed ??= now(); });
    events.on('carGlued', ({ vehicle, item, point }) => {
      const thrown = item && this.throws.get(item);
      if (thrown != null && !this.strikes.some((s) => s.item === item && s.car === vehicle)) this.strikes.push({ t: now(), item, car: vehicle, at: point.clone(), impulse: 0, thrown });
    });
    const antic = (kind: Antic['kind'], car: Vehicle, at: Vector3, much: number) => {
      const a = this.antics.find((q) => q.kind === kind && now() - q.t < ANTIC - 0.8 && q.at.distanceTo(at) < 9);
      if (a) { a.much += much; a.at.lerp(at, much / a.much); } else this.antics.push({ kind, t: now(), to: now() + ANTIC, car, at: at.clone(), much });
    };
    events.on('cashGrabbed', ({ vehicle, position, count }) => antic('money', vehicle, position, count));
    events.on('personGlued', ({ vehicle, position }) => antic('glue', vehicle, position, 1));
    events.on('itemDragged', ({ item, vehicle, point }) => {
      const a = this.antics.find((q) => q.item === item && q.car === vehicle);
      if (a) { a.much++; a.to = Math.min(a.t + 5, now() + 0.9); } else this.antics.push({ kind: 'drag', t: now(), to: now() + 1, car: vehicle, at: point.clone(), much: 1, item });
    });
    events.on('petrolLit', ({ vehicle, point }) => { if (vehicle) this.lit.push({ t: now(), car: vehicle, at: point.clone() }); });
    events.on('personBurns', ({ vehicle, seat = 0, stage, position }) => {
      if (stage === 'alight') { this.burns.push({ t: now(), car: vehicle, seat, path: [{ t: now(), p: position.clone().setY(position.y + 1) }], down: null, out: null }); return; }
      const b = this.burns.find((q) => q.car === vehicle && q.seat === seat && q.out === null);
      if (b) if (stage === 'drop') b.down ??= now(); else b.out = now();
    });
    events.on('vehicleHit', ({ vehicle, other, point, impulse, speed, surface }) => {
      if (impulse < 1200 || speed < 2.5 || surface === 'asphalt' || surface === 'grass') return;
      const same = this.smashes.find((s) => now() - s.t < 1.2 && ((s.car === vehicle && s.other === other) || (s.car === other && s.other === vehicle)));
      // Remember when they met, and how hard it got.
      if (same) { same.impulse = Math.max(same.impulse, impulse); return; }
      this.smashes.push({ t: now(), car: vehicle, other, at: point.clone(), impulse });
    });
  }

  /** Notes where everyone is who has been thrown out. Call once a frame, after the simulation. */
  watch(t: number, body: (v: Vehicle, out: Vector3, seat: number) => boolean): void {
    this.follow(t, body);
    for (const f of this.flights) {
      // Watched a moment longer once at rest: a car may still shove them on, or roll over them.
      if (f.rest !== null && t > f.rest + 1.2) continue;
      const last = f.path[f.path.length - 1], p = new Vector3();
      if (t <= last.t) continue;
      if (t - f.t > LONGEST || !body(f.car, p, f.seat)) { f.rest ??= last.t; continue; }
      f.path.push({ t, p });
      // Still for half a second is at rest, and it has been so since then.
      const was = f.path.filter((q) => q.t <= t - 0.5).pop();
      if (!was) continue;
      const moved = was.p.distanceTo(p);
      if (f.rest !== null) { if (moved > 0.5) f.rest = null; } else if (t - f.t > 0.8 && moved < 0.1) f.rest = was.t;
    }
  }

  /** The same for everyone on fire, until a little after they have put it out. */
  private follow(t: number, body: (v: Vehicle, out: Vector3, seat: number) => boolean): void {
    for (const b of this.burns) {
      const last = b.path[b.path.length - 1], p = new Vector3();
      if (t <= last.t || (b.out !== null && t > b.out + 1)) continue;
      if (t - b.t > BURNS_FOR) b.out ??= last.t;
      else if (body(b.car, p, b.seat)) b.path.push({ t, p });
      else if (t - last.t > 0.5) b.out ??= last.t; // gone with their car
    }
  }

  /** Hands over the seconds around whatever proved worth keeping, a little after it happened. */
  worth(t: number, keep: (from: number, to: number) => void): void {
    for (; this.sure.strikes < this.strikes.length; this.sure.strikes++) {
      const s = this.strikes[this.sure.strikes];
      if (t < s.t + 3) break;
      if ([...this.crashes, ...this.lit].some((c) => c.t >= s.t - 0.05 && c.t < s.t + 3)) keep(s.t - 1.6, s.t + 3);
    }
    for (; this.sure.smashes < this.smashes.length; this.sure.smashes++) {
      const s = this.smashes[this.sure.smashes];
      if (t < s.t + 2.2) break;
      if (weight(s) >= WORTH) keep(s.t - 1.1, s.t + 2.2);
    }
    for (; this.sure.antics < this.antics.length; this.sure.antics++) {
      const a = this.antics[this.sure.antics];
      if (t < a.to) break;
      // Only what beats the best so far: the tape does not hold everything.
      if (this.antics.slice(0, this.sure.antics).every((o) => o.kind !== a.kind || o.much < a.much)) keep(a.t - 1, a.to);
    }
  }
  private sure = { strikes: 0, smashes: 0, antics: 0 };

  /**
   * What there is to see right around second `t`, for a clip: how good a moment it is, from 0 to 1, and what happens in it.
   * Two things at once are better than one. People who press late still get it, those who guess do not.
   */
  moment(t: number): { worth: number; what: 'flight' | 'fire' | 'smash' | 'strike' | null; car: Vehicle | null; item: Item | null } {
    const near = (at: number) => { const d = t - at; return Math.max(0, 1 - Math.max(0, d > 0 ? d - 0.25 : -d - 0.1) / 0.5); }, seen: { much: number; what: 'flight' | 'fire' | 'smash' | 'strike'; car: Vehicle; item: Item | null }[] = [];
    for (const s of this.strikes) seen.push({ much: near(s.t) * (1.1 + Math.min(0.7, s.impulse / 1500)), what: 'strike', car: s.car, item: s.item });
    for (const s of this.smashes) seen.push({ much: near(s.t) * Math.min(1.9, weight(s) / 11000), what: 'smash', car: s.car, item: null });
    for (const f of this.flights) seen.push({ much: Math.max(near(f.t), f.landed === null ? 0 : near(f.landed) * 0.9, t > f.t && t < (f.landed ?? f.t) ? 0.8 : 0) * 2.7, what: 'flight', car: f.car, item: null });
    for (const b of this.burns) seen.push({ much: Math.max(near(b.t), b.down === null ? 0 : near(b.down), t > b.t && t < (b.out ?? b.t + 3) ? 0.6 : 0) * 1.9, what: 'fire', car: b.car, item: null });
    for (const b of this.bangs) seen.push({ much: near(b.t) * (b.glasses ? 1.2 : 0.7), what: 'smash', car: b.car, item: null });
    for (const a of this.antics) seen.push({ much: t > a.t && t < a.to ? 0.7 : 0, what: 'strike', car: a.car, item: null });
    seen.sort((a, b) => b.much - a.much);
    const best = seen[0];
    if (!best || best.much < 0.05) return { worth: 0, what: null, car: null, item: null };
    return { worth: 1 - Math.exp(-(best.much + 0.3 * seen.slice(1).reduce((n, s) => n + s.much, 0)) / 1.35), what: best.what, car: best.car, item: best.item };
  }

  /** True while a thrown body is still on its way or someone is on fire, and for a moment after. */
  waiting(t: number): boolean { return this.flights.some((f) => f.rest === null || t < f.rest + 1) || this.burns.some((b) => b.out === null || t < b.out + 1); }

  clear(): void { this.sure.strikes = this.sure.smashes = this.sure.antics = 0; this.antics.length = 0; this.strikes.length = this.smashes.length = this.bangs.length = this.flights.length = this.burns.length = this.lit.length = this.crashes.length = 0; this.throws.clear(); }

  /**
   * The throw that did the most, and up to `max` of the hardest smashes, in the order they happened. The throw lies
   * between `from` and `to`; the rest may be older when `kept` says the tape still has it.
   */
  pick(from: number, to: number, max = SHOWN, kept = (a: number, _b: number) => a >= from): Incident | null {
    const inside = (t: number) => t >= from + 0.5 && t <= to;
    const smashes = this.smashes.filter((s) => s.t <= to - 0.3 && kept(s.t - 0.5, s.t + 0.3)), strikes = this.strikes.filter((s) => s.t <= to && kept(s.t - 0.5, s.t + 0.3));
    const antics = (['money', 'glue', 'drag'] as const).flatMap((k) => this.antics.filter((a) => a.kind === k && (k !== 'drag' || a.much > 12) && a.t < to - 1 && kept(a.t - 0.5, Math.min(to, a.t + 2))).sort((a, b) => b.much - a.much).slice(0, 1));
    let best: Strike | null = null, top = -Infinity;
    for (const s of strikes) {
      // What came of it: everything that crashed in the next seconds, most of all the car itself.
      let score = Math.min(3, s.impulse / 150);
      for (const c of this.crashes) if (c.t >= s.t - 0.05 && c.t < s.t + 7) score += c.car === s.car ? 2 : 1;
      for (const m of smashes) if (m.t >= s.t && m.t < s.t + 7) score += (m.other ? 1.5 : 0.7) * Math.min(1.5, m.impulse / 8000) * (m.car === s.car || m.other === s.car ? 2 : 1);
      // A car in flames is a sight, and its driver on fire even more so.
      if (this.lit.some((c) => c.car === s.car && Math.abs(c.t - s.t) < 0.2)) score += 1.5 + (this.burns.some((b) => b.car === s.car && b.t > s.t) ? 3 : 0);
      // Through the windscreen makes the better picture.
      const l = s.car.toLocal(s.at, new Vector3());
      if (l.z > s.car.spec.roofRear) score += 1;
      if (score > top) { top = score; best = s; }
    }
    if (!best) {
      // Nothing touched a car directly: it bounced, burst or was dodged. Start from the first crash, or the first car that
      // drove into burning petrol.
      const c = [...this.crashes, ...this.lit].filter((q) => q.t <= to && kept(q.t - 0.5, q.t + 0.3)).sort((a, b) => a.t - b.t)[0];
      if (!c) {
        const a = antics[0];
        return a ? { antics, quiet: true, strike: { t: a.t, item: null, car: a.car, at: a.at, impulse: 0, thrown: a.t }, smashes: [], bangs: [], flights: [], burns: [] } : null;
      }
      const item = [...this.throws].filter(([, t]) => t < c.t).pop();
      best = { t: c.t, item: item?.[0] ?? null, car: c.car, at: c.at, impulse: 0, thrown: item?.[1] ?? c.t - 1.5 };
    }
    const strike = best, worst: Smash[] = [];
    for (const s of [...smashes].sort((a, b) => weight(b) - weight(a))) {
      // The two hardest always, more of them while they are worth a look.
      if (worst.length >= max || (worst.length >= 2 && weight(s) < WORTH)) break;
      if (worst.every((o) => Math.abs(o.t - s.t) > 0.9 || o.at.distanceTo(s.at) > 14)) worst.push(s);
    }
    // Those seen to put it out first, and the one the bottle was meant for before anyone else.
    const fame = (b: Burn) => (b.down === null ? 0 : 2) + (b.car === strike.car ? 1 : 0);
    const burns = this.burns.filter((b) => b.path.length > 20 && kept(b.t - 0.1, b.t + 1)).sort((a, b) => fame(b) - fame(a)).slice(0, TORCHES).sort((a, b) => a.t - b.t);
    return { burns, strike, antics, smashes: worst.sort((a, b) => a.t - b.t), bangs: this.bangs.filter((b) => inside(b.t) && b.t > strike.t - 0.2), flights: this.flights.filter((f) => f.path.length > 2 && kept(f.t - 0.1, f.t + 0.5)) };
  }
}

/** Cars into cars come first. */
export const weight = (s: Smash) => s.impulse * (s.other ? 2.5 : 1);
