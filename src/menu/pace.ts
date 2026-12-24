/** Decides which of the screen's refreshes to draw, to hold the game to a steady number of frames a second. */
export class Pace {
  private due = 0;
  /** Frames a second at most. 0 draws at every refresh. */
  constructor(public fps = 0) {}

  /** Milliseconds between frames, 0 without a limit. */
  get period(): number { return this.fps ? 1000 / this.fps : 0; }

  /** Is it time for a frame? `now` in milliseconds. Call once per refresh. */
  ready(now: number): boolean {
    const step = this.period;
    // Refreshes come a little early or late, so one that is nearly due counts.
    if (now < this.due - step * 0.2) return false;
    // A frame a little late is made up for by the next. After a real gap the count starts afresh.
    this.due = (now - this.due > step ? now : this.due) + step;
    return true;
  }
}
