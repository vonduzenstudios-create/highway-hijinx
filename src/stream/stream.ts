import { mulberry, type GameContext, type System } from '../core/context';
import type { GameEvents } from '../core/events';
import type { ItemDef } from '../throwing/catalog';
import type { Vehicle } from '../vehicles/vehicle';
import { Channel } from './channel';
import { REGULARS, stranger, type Fan, type Regular } from './fans';
import { ASKS, CHAT, GIFTS, PARCEL, type Cause, type Topic } from './lines';

export interface ChatLine extends Fan { text: string; /** Came with this much money. */ amount?: number }
export interface Request {
  kind: 'item' | 'big' | 'pile'; from: string; text: string; bonus: number; item?: ItemDef;
  /** Seconds left for it. */ left: number;
  /** For 'pile': cars still to wreck. */ more: number;
}
/** What a stream came to. */
export interface Takings { peak: number; gained: number; donated: number }
type Words = Partial<Record<'item' | 'car' | 'n' | 'want', string>>;
type Phase = GameEvents['roundPhase']['phase'];

/** Seconds: how long a request stands, how long a throw may take to count, how long a donation stays up. */
const STANDS = 45, FLIES = 10, SHOWS = 5;
/** Most parcels promised in one stream. */
const PARCELS = 2;
/** Lines kept, and those that may wait at once. */
const KEPT = 12, WAITING = 14;
/** The same topic starts again only after so many seconds. */
const REST = 3.5;
const BIG: Record<string, string> = { semi: 'semi truck', box: 'semi trailer', coach: 'bus', motorhome: 'RV', camper: 'camper', boat: 'boat', cradle: 'boat trailer' };
const called = ({ spec }: Vehicle): string => (spec.look === 'police' ? 'cop car' : BIG[spec.id] ?? (spec.id === 'suv' ? 'SUV' : spec.id));
const plain = (d: ItemDef): string => (d.name === d.name.toUpperCase() ? d.name : d.name[0].toLowerCase() + d.name.slice(1));

/** How freely people give, by the size of the channel: 1 on the first day, about 4 at ten thousand followers, 7 at a million. */
export const generosity = (followers: number): number => 1 + 1.3 * Math.log10(1 + followers / 30);
/** Who watches when nothing happens, and how many more while it does. */
export const audience = (followers: number, hype: number): number => (4 + 0.35 * followers ** 0.8) * (0.35 + 1.6 * hype) + 260 * hype * hype;
/** Whole dollars as people give them: small sums exact, larger ones round. */
export const tidy = (n: number): number => Math.max(1, n < 10 ? Math.round(n) : n < 100 ? Math.round(n / 5) * 5 : Math.round(n / 25) * 25);

/**
 * His livestream: who watches, what they write, what they give and what they want to see for it. Hears the live events that
 * everyone else hears; the instant replay does not reach it, so nothing pays twice. Runs without a page.
 * A stream lasts from the first moment on the bridge until `finish()`.
 */
export class Stream implements System {
  /** Off for scripts. */
  enabled = false;
  /** Whether followers and money count. Off in free play: then chat only talks. */
  counts = true;
  live = false;
  /** Watching now. */
  viewers = 0;
  /** How thrilled they are, 0 to 1. Falls by half in 12 s. */
  hype = 0;
  /** How close the police are, 0 to 1. The hotter, the more people watch and give. */
  heat = 0;
  /** What his equipment does for him: factors. */
  gear = { viewers: 1, donations: 1 };
  /** The last lines, newest at the end. */
  readonly recent: ChatLine[] = [];
  request: Request | null = null;
  /** What became of the last request, for a moment. */
  verdict: { text: string; good: boolean } | null = null;
  /** The donation that is up now. */
  gift: GameEvents['donation'] | null = null;
  /** Counts up with everything that shows. */
  changes = 0;
  /** What he has to throw. */
  owns: () => readonly ItemDef[] = () => [];
  /** What he could buy and does not have, for a wish. */
  shelf: () => readonly ItemDef[] = () => [];
  /** What a fan could send him. */
  mails: () => readonly ItemDef[] = () => [];
  onDonation?: (dollars: number) => void;

  private readonly dice: () => number;
  private ctx: GameContext | null = null;
  private stage: GameEvents['heat']['stage'] = 'cold';
  private phase: Phase = 'play';
  private now = 0;
  private queue: { at: number; line: ChatLine }[] = [];
  private spoke = 0;
  private gifts: GameEvents['donation'][] = [];
  private giftAt = -Infinity;
  private verdictAt = 0;
  private rested = new Map<Topic, number>();
  private left = new Map<readonly string[], string[]>();
  private crowd: Fan[] = [];
  /** Followers won, with the fraction that is not a whole one yet. */
  private won = 0;
  private takings: Takings = { peak: 0, gained: 0, donated: 0 };
  private quiet = 0;
  private nextAsk = 0;
  /** Parcels promised in this stream. */
  private sent = 0;
  private wrecked = new Set<Vehicle>();
  private flown: { item: ItemDef; at: number; hit: boolean } | null = null;
  /** The thing asked for, once it has left his hands. */
  private tried = -Infinity;

  constructor(readonly channel = new Channel(), seed = (Math.random() * 1e9) | 0) {
    this.dice = mulberry(seed);
    for (let i = 0; i < 40; i++) this.crowd.push(stranger(this.dice));
  }

  get name(): string { return this.channel.name; }
  get followers(): number { return this.channel.followers + Math.floor(this.won); }

  init(ctx: GameContext): void {
    this.ctx = ctx;
    const e = ctx.events, on = <K extends keyof GameEvents>(k: K, f: (x: GameEvents[K]) => void) => { e.on(k, (x) => { if (this.live) f(x); }); };
    e.on('roundPhase', ({ phase }) => this.turn(phase));
    on('itemThrown', ({ item }) => {
      if (this.phase !== 'play') return;
      this.flown = { item: item.def, at: this.now, hit: false }; this.quiet = 0;
      this.react('throw', 1, { item: plain(item.def) });
      if (this.request?.item?.id === item.def.id) this.tried = this.now;
    });
    on('itemHitVehicle', ({ item, vehicle }) => {
      if (vehicle.pilot === 'player') return;
      const { flown } = this;
      if (flown && item.def.id === flown.item.id && !flown.hit) { flown.hit = true; this.thrill(0.04, 'crash'); this.react('hit', 3, { item: plain(item.def), car: called(vehicle) }); }
      if (item.def.id === this.request?.item?.id) this.fill();
      else if (this.request?.kind === 'big' && BIG[vehicle.spec.id]) this.fill();
    });
    on('vehicleCrashed', ({ vehicle }) => this.wreck(vehicle));
    on('petrolLit', ({ vehicle }) => { if (vehicle) this.wreck(vehicle); });
    on('fireStarted', () => { this.thrill(0.08, 'fire'); this.react('fire', 2); });
    on('blast', () => { this.thrill(0.15, 'fire'); this.react('blast', 3); });
    on('driverEjected', () => { this.thrill(0.22, 'big'); this.react('eject', 4); });
    on('personBurns', ({ stage }) => { if (stage === 'alight') { this.thrill(0.15, 'fire'); this.react('burn', 3); } });
    on('wheelDetached', ({ vehicle }) => { if (vehicle.pilot !== 'player') { this.thrill(0.02, 'crash'); this.react('wheel', 1); } });
    on('tyreBurst', () => { this.thrill(0.02, 'crash'); this.react('tyre', 1); this.landed(); });
    on('itemBroke', ({ item }) => { if (item.def.trick === 'bees') this.react('bees', 3); });
    on('airbagHitFace', ({ glasses }) => { if (glasses) this.react('glasses', 2); });
    on('pursuit', ({ state }) => {
      if (state === 'chase') { this.thrill(0.12, 'chase'); this.react('chase', 4); }
      else if (state === 'escaped') { this.thrill(0.35, 'chase'); this.react('escaped', 4); }
    });
    e.on('heat', ({ level, stage }) => {
      this.heat = level;
      if (!this.live || stage === this.stage) return;
      this.stage = stage;
      if (stage === 'noticed' || stage === 'wanted') this.react('warm', 2); else if (stage !== 'cold') this.react('hot', stage === 'hot' ? 3 : 5);
    });
    on('streamChoice', ({ open, stay }) => { this.quiet = 0; this.hush('choice'); this.react(open ? 'choice' : stay ? 'stays' : 'leaves', open ? 7 : 4); });
    on('streamOver', ({ how }) => { if (how === 'bike') { this.thrill(0.08, 'idle'); this.react('leaves', 2); } });
    on('tackle', () => { this.thrill(0.4, 'caught'); this.react('caught', 5); });
    on('fart', () => { this.thrill(0.1, 'caught'); this.react('fart', 3); });
  }

  /** A line in chat, by `from` or by anybody. */
  say(text: string, from?: string): void { this.write({ ...(from ? { name: from, color: '#b7e07a' } : this.fan()), text }); }
  /** Somebody who watches. */
  fan(): Fan { return this.crowd[Math.floor(this.dice() * this.crowd.length)]; }

  private turn(phase: Phase): void {
    const was = this.phase;
    this.phase = phase;
    if (phase === 'home') { if (this.live) this.finish(false); return; }
    if (!this.live || phase === was) return;
    if (phase === 'play') { this.wrecked.clear(); this.flown = null; this.nextAsk = Math.max(this.nextAsk, this.now + 5); } else this.drop();
    if (phase === 'aftermath') this.react('replay', 3);
    else if (phase === 'getaway') this.react('getaway', 3);
    else if (phase === 'drive') this.react('drive', 3);
    else if (phase === 'ride') this.react('leaves', 3);
    this.quiet = 0;
  }

  /** On air. */
  private begin(): void {
    this.live = true; this.queue.length = this.recent.length = this.gifts.length = 0;
    this.takings = { peak: 0, gained: 0, donated: 0 }; this.sent = 0;
    this.hype = 0.12; this.viewers = audience(this.followers, 0) * 0.6; this.gift = null; this.verdict = null;
    this.wrecked.clear(); this.rested.clear(); this.flown = null; this.request = null; this.quiet = 0; this.stage = 'cold';
    this.nextAsk = this.now + 7; this.changes++;
    this.react('hello', 5);
    const w = this.ctx?.weather;
    if (w && w.kind !== 'clear') this.react(w.kind === 'blizzard' ? 'snow' : w.kind, 1); else if (w?.night) this.react('night', 1);
  }

  /** Off air. Saves the channel, hands over what was still on its way, and says what it came to. */
  finish(busted: boolean): Takings {
    if (!this.live) return this.takings;
    if (busted) this.thrill(0.2, 'caught');
    for (const g of this.gifts.splice(0)) this.take(g);
    this.request = null; this.gift = null; this.verdict = null; this.live = false; this.heat = 0;
    const t = this.takings, { channel } = this, { past } = channel;
    t.peak = Math.round(t.peak);
    if (this.counts) channel.put({
      followers: this.followers, streams: past.streams + 1, peak: Math.max(past.peak, t.peak), donated: past.donated + t.donated, wish: this.wishes(),
    });
    this.won = 0; this.queue.length = 0;
    for (const r of this.lines('bye', 2)) this.write(r);
    return t;
  }

  /** The old wish stands until he has done it. Otherwise something new that he can pay for. */
  private wishes(): Channel['wish'] {
    const { wish } = this.channel, list = this.shelf();
    if (wish && (this.owns().some((d) => d.id === wish.id) || list.some((d) => d.id === wish.id))) return wish;
    if (!list.length) return null;
    const d = list[Math.floor(this.dice() * list.length)];
    return { id: d.id, from: this.fan().name, bonus: this.bonus(d) };
  }

  /** What seeing this thing fly is worth to them. */
  private bonus(d: ItemDef): number { return tidy((8 + (d.price ?? 60) * 0.22) * (0.8 + 0.5 * this.dice()) * Math.sqrt(generosity(this.followers))); }

  private wreck(v: Vehicle): void {
    if (v.pilot === 'player' || this.wrecked.has(v)) return;
    this.wrecked.add(v);
    const n = this.wrecked.size, r = this.request, patrol = v.spec.look === 'police';
    this.thrill((patrol ? 0.12 : 0.07) / (1 + n / 12), n > 5 ? 'big' : 'crash');
    if (patrol) this.react('patrol', 3);
    else if (BIG[v.spec.id]) this.react('semi', 3, { car: called(v) });
    else if (n >= 5) this.react('pileup', 3, { n: String(n) });
    else this.react('crash', 2);
    if (r?.kind === 'pile') { this.changes++; if (--r.more <= 0) this.fill(); }
    if (r?.kind === 'big' && BIG[v.spec.id]) this.fill();
    this.landed();
  }

  /** Something came of the last throw, if only by way of fright or oil. */
  private landed(): void {
    if (this.flown) this.flown.hit = true;
    if (this.request?.item && this.now - this.tried < FLIES) this.fill();
  }

  /** Something worth watching happened. All that happens in one good round comes to about 1. */
  private thrill(much: number, cause: Cause): void {
    this.hype += (1 - this.hype) * Math.min(0.8, much * 3);
    this.quiet = 0;
    if (!this.counts) return;
    const before = Math.floor(this.won);
    this.won += much * (60 + 0.18 * this.channel.followers) * (0.7 + 0.6 * this.dice()) * (1 + 0.5 * this.heat) * this.gear.viewers;
    this.takings.gained += Math.floor(this.won) - before;
    if (this.dice() < Math.min(0.9, much * 3.2 * (1 + this.heat) * Math.sqrt(generosity(this.followers))) && this.gifts.length < 5) this.give(cause);
    if (cause === 'big' && this.dice() < 0.1) this.promise();
  }

  /** A fan is so taken with it that they put something in the mail. The bigger the channel, the dearer it may be. */
  private promise(): void {
    const most = 40 * generosity(this.followers) ** 2, list = this.mails().filter((d) => d.price! <= most);
    if (!list.length || this.sent >= PARCELS) return;
    const d = list[Math.floor(this.dice() * list.length)], who = this.fan(), item = plain(d);
    this.sent++;
    this.queue.unshift({ at: this.now + 1, line: { ...who, text: this.pick(PARCEL.chat).replace('{item}', item) } });
    this.ctx?.events.emit('shipped', { id: d.id, count: 1, from: who.name, note: this.pick(PARCEL.note).replace('{item}', item) });
  }

  private give(cause: Cause): void {
    const mom = this.dice() < 0.05, r = this.dice(), amount = mom ? 5 : tidy((2 + 22 * r * r * r + 6 * r) * generosity(this.followers) * this.gear.donations * (1 + this.heat));
    this.gifts.push({ from: mom ? REGULARS.mom.name : this.fan().name, amount, text: this.pick(GIFTS[mom ? 'mom' : cause]) });
  }

  private take(g: GameEvents['donation']): void {
    this.takings.donated += g.amount;
    this.onDonation?.(g.amount);
  }

  private ask(): void {
    const wish = this.channel.wish, owned = this.owns(), r = this.dice(), { name: from } = this.fan();
    const wished = wish && owned.find((d) => d.id === wish.id);
    if (wish && wished) this.put({ kind: 'item', from: wish.from, item: wished, bonus: wish.bonus, text: this.pick(ASKS.item), left: STANDS, more: 0 });
    else if (owned.length && r < 0.65) { const item = owned[Math.floor(this.dice() * owned.length)]; this.put({ kind: 'item', from, item, bonus: this.bonus(item), text: this.pick(ASKS.item), left: STANDS, more: 0 }); }
    else if (r < 0.8) this.put({ kind: 'big', from, bonus: tidy(30 * Math.sqrt(generosity(this.followers))), text: this.pick(ASKS.big), left: STANDS, more: 0 });
    else { const more = 3 + Math.floor(this.dice() * 4); this.put({ kind: 'pile', from, bonus: tidy(more * 7 * Math.sqrt(generosity(this.followers))), text: this.pick(ASKS.pile), left: STANDS, more }); }
  }

  private put(r: Request): void {
    const want = r.item ? plain(r.item) : 'MORE';
    r.text = r.text.replace(/\{want\}/g, want);
    this.request = r; this.verdict = null; this.tried = -Infinity; this.changes++;
    this.tell('asked', r);
    this.react('asked', 2, { want });
  }

  private tell(state: 'asked' | 'filled' | 'gone', r: Request): void { this.ctx?.events.emit('chatRequest', { state, from: r.from, text: r.text, bonus: r.bonus, item: r.item?.id }); }

  private fill(): void {
    const r = this.request!;
    this.request = null; this.nextAsk = this.now + 9 + 7 * this.dice();
    this.verdict = { text: `Request done: $${r.bonus} from ${r.from}`, good: true }; this.verdictAt = this.now; this.changes++;
    this.gifts.unshift({ from: r.from, amount: r.bonus, text: r.item ? `As promised, for the ${plain(r.item)}.` : 'As promised. You earned it.' });
    if (r.item && this.channel.wish?.id === r.item.id) this.channel.put({ wish: null });
    this.hype += (1 - this.hype) * 0.3;
    this.tell('filled', r);
    this.react('filled', 3);
  }

  /** Nobody waits for it any longer. `why` is left out when the moment has simply passed. */
  private drop(why?: string): void {
    const r = this.request;
    if (!r) return;
    this.request = null; this.nextAsk = this.now + 10; this.changes++;
    this.tell('gone', r);
    if (why) { this.verdict = { text: why, good: false }; this.verdictAt = this.now; this.react('gone', 2); }
  }

  /** Up to `most` people have something to say about this, the more the better the mood. */
  react(topic: Topic, most: number, words: Words = {}): void {
    if (!this.live || this.now < (this.rested.get(topic) ?? 0)) return;
    this.rested.set(topic, this.now + REST);
    const n = Math.max(1, Math.round(most * (0.4 + 0.6 * Math.max(this.hype, Math.min(1, this.viewers / 400)))));
    let at = this.now + 0.4;
    for (const line of this.lines(topic, n, words)) { at += 0.15 + 1.1 * this.dice(); this.queue.push({ at, line }); }
    this.queue.sort((a, b) => a.at - b.at);
    if (this.queue.length > WAITING) this.queue.splice(0, this.queue.length - WAITING);
  }

  /** Everybody drops what they were about to say, for something that cannot wait. */
  private hush(topic: Topic): void { this.queue.length = 0; this.spoke = -Infinity; this.rested.delete(topic); }

  private lines(topic: Topic, n: number, words: Words = {}): ChatLine[] {
    return Array.from({ length: n }, () => {
      const said = this.pick(CHAT[topic]), i = said.indexOf('|'), who = i > 0 ? REGULARS[said.slice(0, i) as Regular] : this.fan();
      const text = said.slice(i + 1).replace(/\{(\w+)\}/g, (_, k: keyof Words) => words[k] ?? '');
      return { name: who.name, color: who.color, text };
    });
  }

  /** One of these, all others before the same one again. */
  private pick(list: readonly string[]): string {
    let l = this.left.get(list);
    if (!l?.length) this.left.set(list, (l = [...list]));
    return l.splice(Math.floor(this.dice() * l.length), 1)[0];
  }

  private write(line: ChatLine): void {
    this.recent.push(line);
    if (this.recent.length > KEPT) this.recent.shift();
    this.changes++; this.spoke = this.now;
  }

  /** People write in real time, also in slow motion and during the replay. */
  render(_ctx: GameContext, _dt: number, realDt: number): void {
    if (!this.enabled || this.phase === 'home') return;
    const dt = Math.min(0.1, realDt);
    this.now += dt;
    if (!this.live) this.begin();
    this.hype *= 2 ** (-dt / 12);
    const goal = audience(this.followers, this.hype) * (1 + this.heat) * this.gear.viewers;
    this.viewers += (goal - this.viewers) * (1 - Math.exp(-dt / (goal > this.viewers ? 3 : 14)));
    this.takings.peak = Math.max(this.takings.peak, this.viewers);
    if (this.phase === 'play') this.playing(dt);
    if (this.gift && this.now - this.giftAt > SHOWS) { this.gift = null; this.changes++; }
    if (!this.gift && this.gifts.length) this.show(this.gifts.shift()!);
    if (this.verdict && this.now - this.verdictAt > SHOWS) { this.verdict = null; this.changes++; }
    this.talk();
  }

  private playing(dt: number): void {
    const { flown, request: r } = this;
    this.quiet += dt;
    if (flown && !flown.hit && this.now - flown.at > 4.5) { this.flown = null; this.hype *= 0.7; this.react('miss', 3, { item: plain(flown.item) }); }
    if (r) {
      const flying = this.now - this.tried < FLIES, was = Math.ceil(r.left);
      if (!flying) r.left -= dt;
      if (Math.ceil(r.left) !== was) this.changes++;
      if (r.left <= 0) this.drop(`Too late. ${r.from} kept the $${r.bonus}`);
      else if (r.item && !flying && !this.owns().some((d) => d.id === r.item!.id)) this.drop(`Missed. ${r.from} kept the $${r.bonus}`);
    } else if (this.counts && this.now > this.nextAsk) this.ask();
  }

  private show(g: GameEvents['donation']): void {
    this.gift = g; this.giftAt = this.now;
    this.take(g);
    this.write({ name: g.from, color: '#fff', text: g.text, amount: g.amount });
    this.ctx?.events.emit('donation', g);
    if (g.amount >= 50) this.react('paid', 2);
  }

  /** Lets the lines out one after the other, no faster than they can be read, and fills silence. */
  private talk(): void {
    const { queue, now } = this, gap = Math.max(0.45, 1.5 - 0.35 * Math.log10(1 + this.viewers));
    if (now - this.spoke < gap) return;
    while (queue.length && now - queue[0].at > 6) queue.shift(); // the moment has passed
    if (queue.length && queue[0].at <= now) { this.write(queue.shift()!.line); return; }
    if (queue.length || now - this.spoke < gap * 2.2 + 3 * (1 - this.hype)) return;
    if (this.phase === 'play' && !(this.flown || this.hype > 0.3)) {
      const [l] = this.lines(this.quiet > 25 && this.dice() < 0.5 ? 'boring' : 'idle', 1, { n: String(this.followers) });
      this.write(l);
    } else if (this.phase === 'aftermath' || this.phase === 'getaway' || this.phase === 'drive') this.write(this.lines(this.phase === 'aftermath' ? 'replay' : this.phase, 1)[0]);
    else this.spoke = now;
  }
}
