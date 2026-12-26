/** Something chat wants to see that he does not have yet, and what it pays on top when he throws it. */
export interface Wish { id: string; from: string; bonus: number }
/** What is kept of his channel. */
export interface ChannelSave {
  followers: number; streams: number; peak: number; donated: number; wish: Wish | null;
  /** Days on end that he has been live without a second off the air, counted from 1. */
  days: number;
}

const KEY = 'highway-hijinx-channel';
/** His mother has two accounts. */
export const FIRST_FANS = 14;

const whole = (x: unknown): number => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? Math.floor(x) : 0);

/** What was saved, with anything odd replaced. Null when there is nothing to go on with. */
export function parseChannel(text: string | null): ChannelSave | null {
  let raw: unknown;
  try { raw = JSON.parse(text ?? ''); } catch { return null; }
  if (!raw || typeof raw !== 'object') return null;
  const o = raw as Record<string, unknown>, w = o.wish as Partial<Wish> | null | undefined;
  return {
    followers: Math.max(FIRST_FANS, whole(o.followers)), streams: whole(o.streams), peak: whole(o.peak), donated: whole(o.donated), days: Math.max(1, whole(o.days)),
    wish: w && typeof w.id === 'string' && typeof w.from === 'string' && whole(w.bonus) ? { id: w.id, from: w.from, bonus: whole(w.bonus) } : null,
  };
}

/** Browsers can forbid storage; the game then simply forgets. */
const local = {
  read(): string | null { try { return localStorage.getItem(KEY); } catch { return null; } },
  write(s: string | null): void { try { if (s === null) localStorage.removeItem(KEY); else localStorage.setItem(KEY, s); } catch { /* see above */ } },
};
const blank = (): ChannelSave => ({ followers: FIRST_FANS, streams: 0, peak: 0, donated: 0, wish: null, days: 1 });

/** His channel: what stays when an evening is over. Runs without a page. */
export class Channel {
  readonly name = 'BridgeTooFar';
  private s: ChannelSave;
  constructor(private store: { read(): string | null; write(s: string | null): void } = local) { this.s = parseChannel(store.read()) ?? blank(); }

  get followers(): number { return this.s.followers; }
  get wish(): Wish | null { return this.s.wish; }
  get days(): number { return this.s.days; }
  /** Streams so far, the most viewers at once, and all donations together. */
  get past(): Pick<ChannelSave, 'streams' | 'peak' | 'donated'> { return this.s; }

  /** Changes something and saves it. */
  put(change: Partial<ChannelSave>): void { this.s = { ...this.s, ...change }; this.store.write(JSON.stringify(this.s)); }
  forget(): void { this.s = blank(); this.store.write(null); }
}
