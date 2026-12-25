import { CATALOG, type ItemDef } from '../throwing/catalog';
import { THROWS } from '../round/rules';

/** What he has: money, and how many of each thing, by item id. */
export interface Save { money: number; owned: Record<string, number>; rounds: number; damage: number; record: number }
/** Some of one item. */
export interface Lot { id: string; count: number }

const KEY = 'highway-hijinx-save';
/** Lies about beside every road, for free. */
const LITTER = 'bottle';
/** Most of one thing he can keep. */
export const MOST = 99;

const whole = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? Math.floor(x) : 0);

/** What was saved, with anything odd left out. Null when there is nothing to go on with. */
export function parse(text: string | null, defs: readonly ItemDef[] = CATALOG): Save | null {
  let raw: unknown;
  try { raw = JSON.parse(text ?? ''); } catch { return null; }
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>, had = (o.owned && typeof o.owned === 'object' ? o.owned : {}) as Record<string, unknown>, owned: Record<string, number> = {};
  for (const d of defs) { const n = Math.min(MOST, whole(Object.hasOwn(had, d.id) ? had[d.id] : 0)); if (n) owned[d.id] = n; }
  return { money: whole(o.money), owned, rounds: whole(o.rounds), damage: whole(o.damage), record: whole(o.record) };
}

/** What everybody starts with. */
export const starter = (defs: readonly ItemDef[] = CATALOG): Lot[] => defs.filter((d) => d.starter).map((d) => ({ id: d.id, count: d.starter! }));

/** Browsers can forbid storage; the game then simply forgets. */
const local = {
  read(): string | null { try { return localStorage.getItem(KEY); } catch { return null; } },
  write(s: string | null): void { try { if (s === null) localStorage.removeItem(KEY); else localStorage.setItem(KEY, s); } catch { /* see above */ } },
};

/** His money and his things. Every change is saved at once. Runs without a page. */
export class Bank {
  private s: Save;
  /** Nothing was ever saved: a new game. */
  fresh: boolean;
  /** Something changed. */
  onChange?: () => void;

  constructor(private store: { read(): string | null; write(s: string | null): void } = local, private defs: readonly ItemDef[] = CATALOG) {
    const kept = parse(store.read(), defs);
    this.fresh = !kept;
    this.s = kept ?? this.blank();
  }

  private blank(): Save { return { money: 0, owned: Object.fromEntries(starter(this.defs).map((l) => [l.id, l.count])), rounds: 0, damage: 0, record: 0 }; }
  private changed(): void { this.fresh = false; this.store.write(JSON.stringify(this.s)); this.onChange?.(); }

  get money(): number { return this.s.money; }
  /** Rounds played, damage done in all of them, and in the worst one. */
  get past(): Pick<Save, 'rounds' | 'damage' | 'record'> { return this.s; }
  count(id: string): number { return this.s.owned[id] ?? 0; }
  /** How many of each, in the order of the catalog. */
  get stock(): number[] { return this.defs.map((d) => this.count(d.id)); }
  get things(): number { return this.stock.reduce((a, b) => a + b, 0); }

  /** One thing leaves his hands. */
  use(id: string): void {
    const n = this.count(id) - 1;
    if (n > 0) this.s.owned[id] = n; else delete this.s.owned[id];
    this.changed();
  }

  price(order: readonly Lot[]): number { return order.reduce((s, l) => s + (this.defs.find((d) => d.id === l.id)?.price ?? Infinity) * l.count, 0); }

  /** Pays for all of it, or for nothing when the money does not reach. */
  buy(order: readonly Lot[]): boolean {
    const cost = this.price(order);
    if (!(cost <= this.s.money) || order.some((l) => !(l.count > 0) || !Number.isInteger(l.count) || this.count(l.id) + l.count > MOST)) return false;
    this.s.money -= cost;
    for (const l of order) this.s.owned[l.id] = this.count(l.id) + l.count;
    this.changed();
    return true;
  }

  /** The end of a round. Caught, he has to hand over what it earned, but not his savings. */
  settle(damage: number, pay: number, busted: boolean): void {
    this.s.rounds++; this.s.damage += damage; this.s.record = Math.max(this.s.record, damage);
    if (!busted) this.s.money += pay;
    this.changed();
  }

  /** Nobody stands on a bridge with empty hands: picks up bottles until there is enough for a round. Returns how many. */
  scrounge(): number {
    const n = Math.max(0, THROWS - this.things);
    if (n) { this.s.owned[LITTER] = this.count(LITTER) + n; this.changed(); }
    return n;
  }

  /** Back to the very beginning. */
  forget(): void { this.s = this.blank(); this.store.write(null); this.fresh = true; this.onChange?.(); }
}
