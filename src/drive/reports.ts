/** Metres driven before the first warning can come up, and the least seconds between two while the police are after him. */
const SETTLED = 30, PAUSE = 25;
/** Seconds a warning about a car that has got in front stays up, at most. */
const STAYS = 8;

/** What other drivers tell the GPS: "police reported ahead". Runs without a screen. */
export class Reports {
  /** Metres to where police have been seen, while the screen warns of them. */
  ahead: number | null = null;
  private trap: number | null = null;
  private since = 0;

  /** A new drive. `trap`: how many metres from its start police are said to wait, if at all. */
  begin(trap: number | null): void { this.ahead = null; this.trap = trap; this.since = PAUSE; }

  /** `inFront`: metres to the nearest patrol car ahead that is after him. True when a new warning comes up. */
  step(dt: number, gone: number, chased: boolean, inFront: number | null): boolean {
    const before = this.ahead;
    this.since += dt;
    if (chased) {
      this.trap = null;
      if (inFront === null || (before === null ? this.since < PAUSE : this.since > STAYS)) this.ahead = null;
      else this.ahead = inFront;
    } else {
      if (this.trap !== null && gone >= this.trap) this.trap = null;
      this.ahead = this.trap !== null && gone > SETTLED ? this.trap - gone : null;
    }
    const news = before === null && this.ahead !== null;
    if (news) this.since = 0;
    return news;
  }
}
