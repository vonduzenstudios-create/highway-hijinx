import { Vector3 } from 'three';
import type { GameContext } from '../core/context';
import type { EventBus, GameEvents } from '../core/events';
import type { FleetRenderer } from '../vehicles/fleet';
import type { Item, ItemFrame } from '../throwing/item';
import type { Shard } from '../throwing/items';
import type { Vehicle, VehicleFrame } from '../vehicles/vehicle';
import type { Box } from './chase';

/** Everything that has to be put back to draw one moment again. */
interface Moment { t: number; cars: Map<Vehicle, VehicleFrame>; items: Map<Item, ItemFrame>; people: unknown; wreckage: unknown }
/** Something that was heard or seen to happen. */
type Cue = { t: number; kind: keyof GameEvents; data: GameEvents[keyof GameEvents] } | { t: number; kind: 'shard'; data: Shard };

/** What the tape records from and plays back into. */
export interface Stage {
  fleet: Pick<FleetRenderer, 'add' | 'remove'>;
  items: { onShard?: (s: Shard) => void };
  drivers: object;
  /** Torn-off panels, fires and the like: whatever lies about that is neither a car nor an item. */
  wreckage: object;
  stage: { effects: EventBus; audio: EventBus };
}
/** What the wreckage may offer to be part of the replay. `k` is the way from `a` to `b`. */
interface Wreckage { snapshot?(ctx: GameContext): unknown; restore?(ctx: GameContext, a: unknown, b: unknown, k: number): void }
/** The drivers' own recording, once they have one. */
interface People { capture?(): unknown; replay?: { a: unknown; b: unknown; t: number } | null }

/** Events that make a sight or a sound. */
const CUES: (keyof GameEvents)[] = ['itemThrown', 'itemHitVehicle', 'itemHitWorld', 'itemBroke', 'pelletHit', 'itemBoarded', 'cashGrabbed', 'carGlued', 'itemDragged', 'itemHooked', 'tetherPulled', 'tetherSnapped', 'vehicleHit', 'vehicleCrashed', 'glassCracked', 'glassBroke',
  'lampBroke', 'wheelDetached', 'engineDied', 'partLoosened', 'partDetached', 'fireStarted', 'airbagFired', 'airbagHitFace', 'voice', 'driverReacted', 'driverEjected', 'bodyLanded', 'petrolLit', 'personBurns', 'oilSpilt', 'tyreBurst', 'itemVents', 'blast', 'rocketFired', 'rocketBurst'];
/** Seconds of play kept, and the shortest time between two moments. */
const KEEP = 32, GAP = 1 / 65;

const keep = <T extends object>(e: T): T => Object.fromEntries(Object.entries(e).map(([k, v]) => [k, v instanceof Vector3 ? v.clone() : v])) as T;

/**
 * Records what the player just did and shows it again. Playback never runs the simulation: it puts
 * saved places back into the same cars and things, and the usual renderers draw them.
 */
export class Tape {
  readonly moments: Moment[] = [];
  readonly cues: Cue[] = [];
  private live: Moment | null = null;
  private at = 0;
  private recording = false;

  constructor(private host: Stage) {}

  listen(events: EventBus): void {
    for (const kind of CUES) events.on(kind, (e) => { if (this.recording) this.cues.push({ t: this.now, kind, data: keep(e) } as Cue); });
  }
  private now = 0;
  private hooked = false;

  /** Spans that stay on the tape however old they get. They come before `start`, with gaps between. */
  private pins: { from: number; to: number }[] = [];
  private pinned = 0;

  /** The oldest moment from which the recording runs on without a gap up to `t`. */
  first(t: number): number {
    let i = this.index(t);
    while (i > 0 && this.moments[i].t - this.moments[i - 1].t < 0.5) i--;
    return this.moments[i]?.t ?? 0;
  }

  /** The start of the unbroken recording that leads up to the end. */
  get start(): number { return this.moments[this.pinned]?.t ?? 0; }
  get end(): number { return this.moments[this.moments.length - 1]?.t ?? 0; }

  clear(): void { this.moments.length = this.cues.length = this.pins.length = this.pinned = 0; this.recording = false; }

  /** Never forget what happened between these two times. Call before it gets old. */
  pin(from: number, to: number): void {
    const p = this.pins.find((q) => from <= q.to && to >= q.from);
    if (p) { p.from = Math.min(p.from, from); p.to = Math.max(p.to, to); } else this.pins.push({ from, to });
  }
  /** Seconds that are kept for good. */
  get held(): number { return this.pins.reduce((s, p) => s + p.to - p.from, 0); }
  /** Was all of this kept? */
  has(from: number, to: number): boolean { const m = this.moments[this.index(to)]; return !!m && to - m.t < 0.5 && this.first(to) <= from && to <= this.end; }
  private kept(t: number): boolean { return this.pins.some((p) => t >= p.from && t <= p.to); }

  /** Call once a frame while playing, after the simulation. */
  record(ctx: GameContext): void {
    if (!this.hooked && this.host.items.onShard) {
      // Light debris goes straight from the item to the effects, so listen in on the way.
      const pass = this.host.items.onShard;
      this.host.items.onShard = (s) => {
        if (this.recording) this.cues.push({ t: this.now, kind: 'shard', data: { ...s, position: s.position.clone(), velocity: s.velocity.clone(), quaternion: s.quaternion.clone() } });
        pass(s);
      };
      this.shard = pass; this.hooked = true;
    }
    this.recording = true; this.now = ctx.time;
    const last = this.moments[this.moments.length - 1];
    if (last && ctx.time - last.t < GAP) return;
    this.moments.push(this.capture(ctx, last));
    while (this.pinned < this.moments.length && this.start < ctx.time - KEEP) { if (this.kept(this.start)) this.pinned++; else this.moments.splice(this.pinned, 1); }
    let old = 0;
    while (old < this.cues.length && this.cues[old].t < this.start) old++;
    if (old > 200) this.cues.splice(0, old, ...this.cues.slice(0, old).filter((c) => this.kept(c.t)));
  }
  private shard: ((s: Shard) => void) | null = null;

  private capture(ctx: GameContext, last?: Moment, exact = false): Moment {
    return {
      t: ctx.time, cars: new Map(ctx.vehicles.map((v) => [v, v.snapshot(last?.cars.get(v), exact)])), items: new Map(ctx.items.map((i) => [i, i.snapshot()])),
      people: (this.host.drivers as People).capture?.(), wreckage: (this.host.wreckage as Wreckage).snapshot?.(ctx),
    };
  }

  /** Sets the present aside. */
  open(ctx: GameContext): void { this.recording = false; this.live = this.capture(ctx, undefined, true); this.at = ctx.time; }

  /** Brings the present back exactly as it was. */
  close(ctx: GameContext): void {
    if (!this.live) return;
    this.show(ctx, this.live, this.live, 0);
    (this.host.drivers as People).replay = null;
    ctx.time = this.live.t; this.live = null;
  }

  private index(t: number): number {
    let lo = 0, hi = this.moments.length - 1;
    while (lo < hi) { const m = (lo + hi + 1) >> 1; if (this.moments[m].t <= t) lo = m; else hi = m - 1; }
    return lo;
  }

  /** Jumps to a moment without playing what happened on the way. */
  seek(ctx: GameContext, t: number): void { this.at = t; this.draw(ctx, t); }

  /** Plays on to `t`, sending what happened on the way to the effects and, unless `quiet`, the speakers. */
  play(ctx: GameContext, t: number, quiet = false, silent?: (c: Cue) => boolean): void {
    this.draw(ctx, t);
    const { effects, audio } = this.host.stage;
    for (const c of this.cues) {
      if (c.t <= this.at || c.t > t) continue;
      if (c.kind === 'shard') { this.shard?.({ ...c.data, position: c.data.position.clone(), velocity: c.data.velocity.clone(), quaternion: c.data.quaternion.clone() }); continue; }
      effects.emit(c.kind, c.data as never);
      if (!quiet && !silent?.(c)) audio.emit(c.kind, c.data as never);
    }
    this.at = t;
  }

  private draw(ctx: GameContext, t: number): void {
    const i = this.index(t), a = this.moments[i], b = this.moments[Math.min(this.moments.length - 1, i + 1)];
    if (!a) return;
    ctx.time = t;
    this.show(ctx, a, b, b.t > a.t ? Math.max(0, Math.min(1, (t - a.t) / (b.t - a.t))) : 0);
  }

  private show(ctx: GameContext, a: Moment, b: Moment, k: number): void {
    const { fleet } = this.host;
    // Give back the places of cars that were not there yet before handing out new ones.
    for (const v of ctx.vehicles) if (!a.cars.has(v)) fleet.remove(v);
    ctx.vehicles.length = 0;
    for (const [v, f] of a.cars) { if (v.slot < 0) fleet.add(v); v.restore(f, b.cars.get(v) ?? f, b.cars.has(v) ? k : 0); ctx.vehicles.push(v); }
    for (const it of ctx.items) if (!a.items.has(it)) ctx.scene.remove(it.object);
    ctx.items.length = 0;
    for (const [it, f] of a.items) { if (!it.object.parent) ctx.scene.add(it.object); it.restore(f, b.items.get(it) ?? f, b.items.has(it) ? k : 0); ctx.items.push(it); }
    if (a.wreckage !== undefined) (this.host.wreckage as Wreckage).restore?.(ctx, a.wreckage, b.wreckage, k);
    if (a.people !== undefined) (this.host.drivers as People).replay = { a: a.people, b: b.people ?? a.people, t: k };
  }

  /** Speaks a line that was not on the tape. */
  say(e: GameEvents['voice']): void { this.host.stage.audio.emit('voice', e); }
  /** The speaking voice of a car's driver, if they made a sound. */
  pitchOf(v: Vehicle): number | undefined {
    for (const c of this.cues) if (c.kind === 'voice' && (c.data as GameEvents['voice']).vehicle === v && !(c.data as GameEvents['voice']).seat) return (c.data as GameEvents['voice']).pitch;
    return undefined;
  }

  /** When something of this kind first happened between two moments. */
  when<K extends keyof GameEvents>(kind: K, from: number, to: number, which: (e: GameEvents[K]) => boolean): number | undefined {
    return this.cues.find((c) => c.kind === kind && c.t >= from && c.t <= to && which(c.data as GameEvents[K]))?.t;
  }

  /** Where a car was, without drawing it. */
  place(v: Vehicle, t: number, out = new Vector3()): Vector3 | null {
    const f = this.moments[this.index(t)]?.cars.get(v)?.f;
    return f ? out.set(f[12], f[13], f[14]) : null;
  }
  /** Every car's place and size at a moment, for looking past them. */
  boxes(t: number): Box[] { return [...(this.moments[this.index(t)]?.cars ?? [])].map(([v, { f }]) => ({ car: v, m: f, w: v.spec.width / 2, h: v.spec.height, l: v.spec.length / 2 })); }
  /** Where a thrown thing was. */
  spot(it: Item, t: number): ItemFrame | null { return this.moments[this.index(t)]?.items.get(it) ?? null; }
  /** Every car's place at a moment. */
  cars(t: number): Map<Vehicle, Vector3> {
    return new Map([...(this.moments[this.index(t)]?.cars ?? [])].map(([v, { f }]) => [v, new Vector3(f[12], f[13], f[14])]));
  }
}
