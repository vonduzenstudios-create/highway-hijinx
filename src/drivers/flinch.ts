import { mulberry } from '../core/context';

/**
 * What somebody does without thinking when something is about to hit them, or just has.
 * 'cover' both arms in front of the face, 'shield' one arm, 'turn' head and shoulders away with the hands where
 * they are, 'grip' hold on tighter and press back into the seat, 'freeze' only stare.
 */
export type Reflex = 'cover' | 'shield' | 'turn' | 'grip' | 'freeze';

/** How often each is seen, in bold people and in timid ones. Hands on a wheel mostly stay there. */
const DRIVING: Record<Reflex, [bold: number, timid: number]> = { grip: [0.56, 0.3], turn: [0.14, 0.27], shield: [0.1, 0.2], cover: [0.02, 0.11], freeze: [0.18, 0.12] };
const RIDING: Record<Reflex, [bold: number, timid: number]> = { grip: [0.48, 0.25], turn: [0.17, 0.27], shield: [0.14, 0.23], cover: [0.03, 0.15], freeze: [0.18, 0.1] };
/** How far each makes them shrink away, and how stiff it makes them, 0..1. */
const SHRINK: Record<Reflex, number> = { cover: 0.75, shield: 0.55, turn: 1, grip: 0.3, freeze: 0.08 };
const TENSE: Record<Reflex, number> = { cover: 0.2, shield: 0.4, turn: 0.4, grip: 1, freeze: 0.7 };
/** Speed change, m/s, below which a knock only makes people wince. */
const KNOCK = 1.1;
/** Speed change, m/s, that leaves nobody the wits to flinch: until the daze has passed, arms and head go where the car throws them. */
const STUNS = 6;
/** People in one car start at least this far apart, seconds. */
const APART = 0.13;

/** What the flinch needs to know about the rest of the person. */
export interface Nerves {
  /** 0 timid .. 1 bold. */
  nerve: number;
  driving: boolean;
  /** Fear of being hit, 0 until shortly before, 1 when it is a few tenths of a second away. See `DriverBrain.dread()`. */
  dread: number;
  /** Hands are needed for something else, such as wrenching the wheel. */
  busy: boolean;
  /** Out cold. */
  limp: boolean;
  /** Shaken by a blow. Only a hard one keeps them from doing anything. */
  dazed: boolean;
}

/**
 * One person's fright. Everyone in a car is frightened by the same thing, but nobody by the clock: each has their own
 * moment, their own reflex, one hand ahead of the other, and nobody copies what somebody beside them is doing.
 */
export class Flinch {
  /** How far each arm is up in front of the face, left and right, 0 or 1. The body takes its own time to follow. */
  readonly arms: [number, number] = [0, 0];
  /** Shrinking away, and pressing back into the seat, 0..1. */
  duck = 0; stiff = 0;
  /** What they are doing right now, or null. */
  reflex: Reflex | null = null;
  /** Face screwed up. */
  wince = false;
  /** The others in the car. */
  mates: readonly Flinch[] = [];

  /** When this fright begins, when it is over, and which arm is late by how much. */
  private plan: { reflex: Reflex; from: number; until: number; late: 0 | 1; gap: number } | null = null;
  private winceFrom = 0; private winceUntil = 0;
  private shock = 0; private lastHit = -9;
  private restless = -Infinity;
  private warned = false;
  private readonly random: () => number;

  constructor(quirk: number) { this.random = mulberry(1 + Math.floor(quirk * 0x7fffffff)); }

  /** The car was hit; `severity` is roughly the speed change, m/s. */
  hit(t: number, severity: number, n: Pick<Nerves, 'nerve' | 'driving'>): void {
    const r = this.random, p = this.plan;
    this.shock = t > this.lastHit + 1 ? severity : Math.max(this.shock, severity); this.lastHit = t;
    this.winceFrom = Math.max(this.winceFrom, t + 0.05 + 0.2 * r());
    this.winceUntil = Math.max(this.winceUntil, this.winceFrom + 0.3 + 0.8 * r());
    // Already at it: they stay down a little longer.
    if (p && t < p.until) { p.until = Math.min(p.from + 2.6, Math.max(p.until, t + 0.2 + 0.7 * r())); return; }
    // Nobody saw it coming: a startle takes a tenth of a second or two. In a long pile-up not every knock sets it off.
    if (severity < KNOCK || t < this.restless) return;
    this.begin(t + 0.1 + 0.4 * r(), t, n);
  }

  private begin(from: number, impact: number, n: Pick<Nerves, 'nerve' | 'driving'>): void {
    const r = this.random, odds = n.driving ? DRIVING : RIDING, others = this.mates.filter((m) => m.plan && m.plan.until > from).map((m) => m.plan!);
    // Two people with their arms up side by side look rehearsed.
    const raised = others.some((o) => o.reflex === 'cover' || o.reflex === 'shield');
    const weigh = (k: Reflex) => (raised && (k === 'cover' || k === 'shield') ? 0 : others.some((o) => o.reflex === k) ? 0.4 : 1) * (odds[k][1] + (odds[k][0] - odds[k][1]) * n.nerve);
    const all = Object.keys(odds) as Reflex[];
    let k = r() * all.reduce((s, q) => s + weigh(q), 0), reflex: Reflex = 'grip';
    for (const q of all) if ((k -= weigh(q)) < 0) { reflex = q; break; }
    for (let i = 0; i < 4 && others.some((o) => Math.abs(o.from - from) < APART); i++) from += APART * (0.6 + 0.8 * r());
    const until = Math.max(from + 0.35, impact) + 0.2 + 0.7 * r() * (1.3 - 0.6 * n.nerve);
    this.plan = { reflex, from, until, late: r() < 0.5 ? 0 : 1, gap: 0.05 + 0.22 * r() };
    this.restless = until + 1.5 + 2.5 * r();
  }

  step(t: number, n: Nerves): void {
    const limp = n.limp || (n.dazed && this.shock > STUNS);
    if (n.dread <= 0) this.warned = false;
    else if (!this.warned && !limp) {
      this.warned = true;
      // How long until it lands follows from how frightened they are. Some start early, some hardly in time.
      const left = (1.25 - n.dread) / 1.6;
      if (!this.plan || t > this.plan.until) this.begin(Math.max(t + 0.04 * this.random(), t + left - 0.08 - 0.5 * this.random()), t + left, n);
    }
    const p = this.plan;
    if (p && t >= p.until) this.plan = null;
    const on = p !== null && t >= p.from && t < p.until && !limp;
    this.reflex = on ? p.reflex : null;
    this.duck = on ? SHRINK[p.reflex] : 0; this.stiff = on ? TENSE[p.reflex] : 0;
    this.wince = !limp && ((on && p.reflex !== 'freeze') || (t >= this.winceFrom && t < this.winceUntil));
    for (const i of [0, 1] as const) {
      const late = i === p?.late, up = on && !n.busy && (p.reflex === 'cover' || (p.reflex === 'shield' && !late));
      // One hand goes up first and the same one comes down last.
      this.arms[i] = up && t >= p.from + (late ? p.gap : 0) && t < p.until - (late ? p.gap * 0.7 : 0) ? 1 : 0;
    }
  }
}
