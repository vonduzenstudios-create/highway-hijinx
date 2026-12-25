/** Throws the player gets before the road goes quiet and the camera leaves. */
export const THROWS = 5;

/** Odds that a policeman ends the getaway: 10% for the first round, 10 points more for each one after it. */
export const bustChance = (round: number): number => Math.min(1, Math.max(0, round) / 10);

/** What the round has to show for itself. */
export interface Tally { wrecked: number; windows: number; wheels: number; /** People thrown out of their cars. */ flown: number; fastest: number }

/** Why a round should move on, or null to keep playing. */
export type Verdict = 'aftermath' | 'missed' | null;

/**
 * Watches a round and decides when the mayhem has played out. Times are game seconds.
 * Knows nothing about cars, cameras or the page, so the pacing can be tested on its own.
 */
export class RoundRules {
  throws = 0;
  tally: Tally = { wrecked: 0, windows: 0, wheels: 0, flown: 0, fastest: 0 };
  private lastThrow = -Infinity;
  private lastBang = -Infinity;

  start(): void {
    this.throws = 0;
    this.tally = { wrecked: 0, windows: 0, wheels: 0, flown: 0, fastest: 0 };
    this.lastThrow = this.lastBang = -Infinity;
  }

  /** Everything missed: hand the throws back without starting over. */
  refill(): void { this.throws = 0; this.lastThrow = -Infinity; }

  get left(): number { return Math.max(0, THROWS - this.throws); }

  thrown(t: number): void { this.throws++; this.lastThrow = t; }
  crashed(t: number, speed: number): void { this.tally.wrecked++; this.lastBang = t; this.tally.fastest = Math.max(this.tally.fastest, speed); }
  /** A hard hit between cars, or a car and a wall. */
  bang(t: number, speed: number): void { this.lastBang = t; this.tally.fastest = Math.max(this.tally.fastest, speed); }

  /** Something is still going on that takes until `t`, such as a burning car coming to a stop. */
  hold(t: number): void { this.lastBang = Math.max(this.lastBang, t); }

  verdict(t: number): Verdict {
    const idle = t - this.lastThrow, quiet = t - this.lastBang;
    if (this.tally.wrecked === 0) return this.left === 0 && idle > 5 ? 'missed' : null;
    // Out of things to throw: wait for the last crunch, but not forever.
    if (this.left === 0) return (idle > 7 && quiet > 3.5) || idle > 20 ? 'aftermath' : null;
    // A couple of throws and a proper pile-up is enough, once it stops growing.
    if (this.throws >= 2 && this.tally.wrecked >= 3 && idle > 6 && quiet > 4) return 'aftermath';
    // The player has stopped throwing and is only watching.
    return idle > 20 && (quiet > 3 || idle > 28) ? 'aftermath' : null;
  }
}

/** Whether the police got him. A drive that has ended decides, whoever came after him; without a drive (undefined), being pursued is enough. */
export const isCaught = (outcome: 'away' | 'caught' | null | undefined, pursued: boolean): boolean => (outcome === undefined ? pursued : outcome === 'caught');
