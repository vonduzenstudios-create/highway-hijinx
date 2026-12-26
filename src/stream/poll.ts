import type { ItemDef } from '../throwing/catalog';

export interface Choice { item: ItemDef; votes: number; /** Share of the votes, 0..1. */ share: number }
/** Seconds that a vote is open. */
export const VOTING = 11;
/** What it does for a thing when he holds it up while they vote. */
const SHOWN = 1.5;

/** Chat votes on what he throws next. What he has in his hands wins more hearts than what lies in the bag. Runs without a page. */
export class Poll {
  readonly choices: Choice[];
  left = VOTING;
  private readonly liking: number[];

  constructor(items: readonly ItemDef[], private dice: () => number) {
    this.choices = items.map((item) => ({ item, votes: 0, share: 0 }));
    this.liking = items.map(() => 0.5 + dice());
  }

  /** `held` is the thing in his hands, `crowd` how many are watching. */
  step(dt: number, held: string | null, crowd: number): void {
    this.left -= dt;
    // About two in three of them vote, most of them early.
    const cast = (Math.max(6, crowd) * 0.66 * dt * (0.4 + 1.2 * Math.max(0, this.left / VOTING))) / VOTING;
    const pull = this.liking.map((l, i) => l * (this.choices[i].item.id === held ? 1 + SHOWN : 1) * (0.7 + 0.6 * this.dice())), all = pull.reduce((a, b) => a + b, 0);
    this.choices.forEach((c, i) => { c.votes += (cast * pull[i]) / all; });
    const sum = this.choices.reduce((s, c) => s + c.votes, 0) || 1;
    for (const c of this.choices) c.share = c.votes / sum;
  }
  get over(): boolean { return this.left <= 0; }
  get winner(): Choice { return this.choices.reduce((a, b) => (b.votes > a.votes ? b : a)); }
}
