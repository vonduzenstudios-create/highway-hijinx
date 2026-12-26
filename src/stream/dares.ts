import type { ItemDef } from '../throwing/catalog';

export type DareId = 'blind' | 'hurry' | 'one' | 'far' | 'light' | 'late' | 'fast' | 'cop' | 'back';
interface Kind {
  at: 'bridge' | 'drive';
  text: string;
  /** What it is worth in a small channel, dollars. */
  base: number;
  /** How often, and the seconds he has once he has said yes. */
  goal: number; limit: number;
}
/** How far is far, metres; what is light, kilograms; miles an hour; and seconds before the police arrive. */
export const FAR = 35, LIGHT = 2, FAST = 100, LATE = 3;
/** Seconds a throw has to show what it does, and the pile-up to grow. */
const LANDS = 5, GROWS = 12;

export const DARES: Record<DareId, Kind> = {
  blind: { at: 'bridge', text: 'Next throw with your eyes shut. Hit a car', base: 32, goal: 1, limit: 25 },
  hurry: { at: 'bridge', text: 'Three throws in ten seconds', base: 22, goal: 3, limit: 10 },
  one: { at: 'bridge', text: 'Wreck three cars with your next throw', base: 42, goal: 3, limit: 25 },
  far: { at: 'bridge', text: `Hit a car more than ${FAR} m away`, base: 30, goal: 1, limit: 35 },
  light: { at: 'bridge', text: `Wreck a car with something under ${LIGHT} kg`, base: 30, goal: 1, limit: 35 },
  late: { at: 'bridge', text: `Don't get on the bike until the police are ${LATE} s away`, base: 65, goal: 1, limit: Infinity },
  fast: { at: 'drive', text: `Do ${FAST} mph`, base: 28, goal: FAST, limit: 25 },
  cop: { at: 'drive', text: 'Hit a patrol car with something', base: 34, goal: 1, limit: 35 },
  back: { at: 'drive', text: 'Look back at the police for three seconds, at speed', base: 26, goal: 3, limit: 25 },
};
/** Seconds that a dare waits for a yes. */
export const OPEN = 14;

export interface Dare extends Kind {
  id: DareId; from: string; pays: number;
  /** He has said yes: from now on it can be won and lost. */
  taken: boolean;
  /** Seconds left to say yes, then to do it. */
  left: number;
  /** How far he has got. */
  done: number;
}
/** What the car he drives is doing: miles an hour, and whether he looks over his shoulder. */
export interface Wheel { mph: number; back: boolean }

/** One dare at a time, and whether he pulls it off. Runs without a page. */
export class Dares {
  now: Dare | null = null;
  /** Seconds since the throw that it is about, or -1. */
  private flying = -1;
  private light = Infinity;

  /** `over` hears how it ended: won or lost, or `null` when he never said yes. */
  constructor(private over: (d: Dare, won: boolean | null) => void) {}

  offer(id: DareId, from: string, pays: number): void { this.now = { ...DARES[id], id, from, pays, taken: false, left: OPEN, done: 0 }; this.flying = -1; this.light = Infinity; }
  /** He says yes. */
  take(): boolean {
    const d = this.now;
    if (!d || d.taken) return false;
    d.taken = true; d.left = d.limit;
    return true;
  }
  /** The moment for it has passed. A dare he has taken is lost. */
  drop(): void { if (this.now) this.end(this.now.taken ? false : null); }
  private end(won: boolean | null): void { const d = this.now!; this.now = null; this.over(d, won); }
  private get at(): DareId | null { return this.now?.taken ? this.now.id : null; }

  /** He has to throw without seeing anything. */
  get blind(): boolean { return this.at === 'blind' && this.flying < 0; }

  thrown(item: ItemDef): void {
    const { at } = this;
    if (at === 'hurry') this.count();
    else if ((at === 'blind' || at === 'one') && this.flying < 0) this.flying = 0;
    else if (at === 'light') this.light = item.mass < LIGHT ? 0 : Infinity;
  }
  /** Something he threw has hit a car, so many metres away. */
  hit(metres: number, patrol: boolean): void {
    const { at } = this;
    if ((at === 'blind' && this.flying >= 0) || (at === 'far' && metres > FAR) || (at === 'cop' && patrol)) this.count();
  }
  wrecked(): void {
    const { at } = this;
    if ((at === 'one' && this.flying >= 0) || (at === 'light' && this.light < LANDS)) this.count();
  }
  /** He makes for the bike, with so many seconds to spare, or `null` when nobody has set off after him. */
  bolts(seconds: number | null): void { if (this.at === 'late') this.end(seconds !== null && seconds <= LATE); else this.drop(); }

  private count(by = 1): void { const d = this.now!; d.done += by; if (d.done >= d.goal) this.end(true); }

  step(dt: number, wheel?: Wheel): void {
    const d = this.now;
    if (!d) return;
    d.left -= dt;
    if (!d.taken) { if (d.left <= 0) this.end(null); return; }
    this.light += dt;
    if (this.flying >= 0) { this.flying += dt; if (this.flying > (d.id === 'one' ? GROWS : LANDS)) { this.end(false); return; } }
    if (wheel && d.id === 'fast') { d.done = Math.max(d.done, wheel.mph); if (wheel.mph >= FAST) { this.end(true); return; } }
    if (wheel && d.id === 'back') { d.done = wheel.back && wheel.mph > 30 ? d.done + dt : 0; if (d.done >= d.goal) { this.end(true); return; } }
    if (d.left <= 0 && this.flying < 0) this.end(false);
  }

  /** How far he has got, in words. */
  get progress(): string {
    const d = this.now;
    if (!d?.taken) return '';
    if (this.flying >= 0 && d.id === 'one') return `${d.done} of ${d.goal}`;
    if (d.id === 'hurry') return `${d.done} of ${d.goal}`;
    if (d.id === 'fast') return `${Math.round(d.done)} mph so far`;
    if (d.id === 'back') return d.done > 0 ? `${Math.ceil(d.goal - d.done)} more` : 'Hold C';
    return '';
  }
}
