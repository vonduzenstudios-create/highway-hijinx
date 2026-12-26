import type { EventBus, HeatStage } from '../core/events';

/**
 * What everybody down there does about it, as shares of a full meter. The first wrecks of a wave are news, so they add
 * `NEWS` more, and less of it the more there are. Measured in the running game: see CLAUDE.md.
 */
const THROW = 0.01, WRECK = 0.014, NEWS = 0.035, NOVEL = 3, FLUNG = 0.04, FIRE = 0.035, BLAST = 0.05, PATROL = 0.15;
/** With wrecks on the road people are on the phone: a share each second, and more for each wreck up to so many. */
const CALLS = 0.0015, EACH = 0.0003, CALLERS = 12;
/** Where the next stage begins: people notice, police look for him, police are close. */
export const STAGES: readonly (readonly [number, HeatStage])[] = [[1, 'coming'], [0.75, 'hot'], [0.5, 'wanted'], [0.2, 'noticed'], [0, 'cold']];
/** Seconds from a full meter until the police stand on the bridge. */
export const ARRIVE = 9;
/** What is left of it the next evening when they did not get him. */
export const REMEMBERED = 0.3;

/**
 * How badly the police want him. Everything he causes adds to it, and so does standing about next to it. Full, they are on
 * their way, and he has a few seconds to be gone. Nothing here is left to luck. Runs without a page.
 */
export class Heat {
  /** 0..1. */
  level = 0;
  /** Seconds until they are there, once the meter is full. */
  private left = Infinity;
  private wrecks = 0;
  private told = -1;
  private said: HeatStage = 'cold';
  private events: EventBus | null = null;

  get stage(): HeatStage { return this.left <= 0 ? 'here' : STAGES.find(([from]) => this.level >= from)![1]; }
  /** They have been called and are on their way, or there. */
  get called(): boolean { return this.left < Infinity; }
  get here(): boolean { return this.left <= 0; }
  /** Whole seconds until they arrive, while they are on their way. */
  get seconds(): number { return this.called ? Math.max(0, Math.ceil(this.left)) : Infinity; }
  /** 0 when they set off, 1 when they are there. */
  get near(): number { return this.called ? 1 - Math.max(0, this.left) / ARRIVE : 0; }

  /** `counts` says whether what happens now is his doing. */
  listen(e: EventBus, counts: () => boolean): void {
    this.events = e;
    const add = (by: number) => () => { if (counts()) this.add(by); };
    e.on('itemThrown', add(THROW));
    e.on('vehicleCrashed', ({ vehicle }) => { if (!counts()) return; this.add(vehicle.police ? PATROL : WRECK + NEWS / (1 + this.wrecks / NOVEL)); this.wrecks++; });
    e.on('driverEjected', add(FLUNG));
    e.on('fireStarted', add(FIRE)); e.on('petrolLit', add(FIRE)); e.on('blast', add(BLAST));
  }

  add(by: number): void { this.level = Math.min(1, this.level + by); this.check(); }

  /** Time goes by, in game seconds. */
  step(dt: number): void {
    if (this.called) this.left -= dt;
    else if (this.wrecks) this.level = Math.min(1, this.level + dt * (CALLS + EACH * Math.min(CALLERS, this.wrecks)));
    this.check();
  }

  /** The meter is full, whatever he did. */
  fill(): void { this.add(1); }

  /** The wrecks are towed away, and nobody is on the phone about them any more. */
  sweep(): void { this.wrecks = 0; }

  /** Another evening. Whoever got away is still remembered a little; once they had him, that is settled. */
  rest(caught: boolean): void { this.level = caught ? 0 : Math.min(this.level, 1) * REMEMBERED; this.left = Infinity; this.wrecks = 0; this.check(); }

  private check(): void {
    if (this.level >= 1 && !this.called) this.left = ARRIVE;
    const { stage } = this;
    if (stage === this.said && Math.abs(this.level - this.told) < 0.01) return;
    this.said = stage; this.told = this.level;
    this.events?.emit('heat', { level: this.level, stage });
  }
}
