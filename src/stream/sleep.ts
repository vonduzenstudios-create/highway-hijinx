/** Alarms in one night, seconds from one to the next, and what the first pays before anybody is famous. */
const MOST = 5, GAP = [1.5, 1.1] as const, FIRST = 6;
/** How much more each further alarm pays, and the hours of sleep it costs. */
const DEARER = 1.5, COSTS = 1.4;
/** A night without anybody's help, hours, and the seconds that it lasts at most before he falls asleep for good. */
export const NIGHT = 8.5;
const SETTLES = 1.6;
/** How long he has slept after so many alarms, hours. */
const slept = (alarms: number): number => Math.max(1, NIGHT - COSTS * alarms);

/**
 * A night in front of the camera. People pay to set off an alarm beside his bed, more each time. The player may let them, or
 * mute them until morning: what he has not slept, his hands show on the bridge. Runs without a page.
 */
export class Sleep {
  alarms = 0;
  /** What they have paid so far. */
  paid = 0;
  /** Chat is off until morning. */
  muted = false;
  /** Seconds in bed, and since the last alarm. */
  time = 0; since = Infinity;
  private next: number;

  /** `rich` is how freely people give, see `generosity`. `ring` takes what an alarm pays. */
  constructor(private dice: () => number, private rich: number, private ring: (pays: number) => void) { this.next = 1.4 + this.dice() * 0.6; }

  /** What the next one pays. */
  get offer(): number { return Math.round(FIRST * DEARER ** this.alarms * this.rich); }
  /** Nobody disturbs him any more tonight. */
  get over(): boolean { return this.muted ? this.since > 0.5 : this.alarms >= MOST && this.since > SETTLES; }
  /** Hours he sleeps tonight if they leave it at that. */
  get hours(): number { return slept(this.alarms); }
  /** 0 is rested, 1 is what is left of him after a night of alarms. */
  get tired(): number { return this.alarms / MOST; }
  /** How much of the night has passed, 0..1. */
  get gone(): number { return Math.min(1, this.time / (MOST * (GAP[0] + GAP[1] / 2) + 2)); }

  mute(): void { this.muted = true; }

  step(dt: number): void {
    this.time += dt; this.since += dt;
    if (this.muted || this.alarms >= MOST || this.time < this.next) return;
    const pays = this.offer;
    this.alarms++; this.paid += pays; this.since = 0;
    this.next = this.time + GAP[0] + GAP[1] * this.dice();
    this.ring(pays);
  }
}
/** What a night does to his hands, in words. */
export const hands = (tired: number): string => (tired <= 0 ? 'steady hands' : tired < 0.3 ? 'nearly steady hands' : tired < 0.55 ? 'unsteady hands' : tired < 0.85 ? 'shaky hands' : 'hands like a paint mixer');
/** What he notices of it on the bridge. */
export const morning = (tired: number): string => (tired <= 0 ? '' : `You slept ${Math.round(slept(tired * MOST))} hours and have ${hands(tired)}.`);
