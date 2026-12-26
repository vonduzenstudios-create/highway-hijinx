import { mulberry, type GameContext, type System } from '../core/context';
import type { Footage, GameEvents } from '../core/events';
import { plain } from '../core/words';
import type { ItemDef } from '../throwing/catalog';
import type { Vehicle } from '../vehicles/vehicle';
import { Channel } from './channel';
import { grade, publish, type Clip, type Fame } from './clip';
import { Dares, DARES, type DareId, type Wheel } from './dares';
import { REGULARS, stranger, type Fan, type Regular } from './fans';
import { ASKS, CHAT, CHIPS, CLIPS, GIFTS, PARCEL, type Cause, type Topic } from './lines';
import { Poll } from './poll';
import { SCENES, sceneOf, type SceneName } from './scenes';
import { hands, Sleep } from './sleep';

export interface ChatLine extends Fan { text: string; /** Came with this much money. */ amount?: number }
export interface Request {
  kind: 'item' | 'big' | 'pile'; from: string; text: string; bonus: number; item?: ItemDef;
  /** Seconds left for it. */ left: number;
  /** For 'pile': cars still to wreck. */ more: number;
}
/** Somebody pays part of the price of a thing in the store, if it is in his cart in time. */
export interface Deal { id: string; name: string; from: string; pays: number; left: number }
/** What the chat puts on the table when he asks whether to stay: the share that wants him to, 0..1, and what they pay if he does. */
export interface Bid { stay: number; pays: number }
/** The one thing that chat wants from the player right now, for the screen. */
export interface Card {
  /** 'ask' waits for him, 'on' runs, the others tell how it ended or just tell. */
  tone: 'ask' | 'on' | 'good' | 'bad' | 'tell';
  over: string; title: string; note?: string;
  /** What it pays, dollars. */ pays?: number;
  /** Seconds left. */ left?: number;
  /** A key, and what it does. */ key?: [string, string];
  bars?: { name: string; share: number; held: boolean }[];
}
/** What an evening came to. */
export interface Takings { peak: number; gained: number; donated: number }
type Words = Partial<Record<'item' | 'car' | 'n' | 'want', string>>;
type Phase = GameEvents['roundPhase']['phase'];
interface Ware { id: string; name: string; price?: number }

/** Seconds: how long a request stands, how long a throw may take to count, how long a donation stays up. */
const STANDS = 45, FLIES = 10, SHOWS = 5;
/** Seconds after which a throw that did nothing is a miss. What hangs on a chain swings back, and what lies in wait on the road needs somebody to come along. */
const MISSED = 4.5, WAITS = 20;
const patience = (d: ItemDef): number => (d.tether?.kind === 'chain' || d.oil || d.glue || d.rollers || d.spikes || d.hull || d.scatter?.kind === 'bill' ? WAITS : MISSED);
/** So many small things on cars, golf balls or eggs, are worth another word. */
const DOZENS = 15;
/** So many bank notes picked up, too. */
const WAD = 25;
/** Most parcels promised in one evening, and most offers while he shops. */
const PARCELS = 2, DEALS = 3;
/** Seconds that an offer in the store stands, and that news of a clip stays up. */
const DEAL = 28, NEWS = 9;
/** What it costs him to go off the air: the share of his followers that leaves. */
const LEAVE = 0.08;
/** Chat gives so much more for each day on end that he is live, up to so many days. */
const LOYAL = 0.05, FAITH = 10;
/** Seconds between two times that somebody in chat gives him away to the police, how nearly he has to have lost them, and how often at most. */
const LEAKS = 9, NEARLY = 0.4, TRAITOR = 2;
/** How many more people tune in while he shows what his cameras have filmed, as a share, and in how many seconds. */
const TELLS = 0.4, SPREADS = 20;
/** Seconds of one camera in the replay that count as watched, and what that is worth, see `thrill()`. */
const SEEN = 3, TREAT = 0.015;
/** How thrilled those are who wait for him on the bridge. */
const EAGER = 0.12;
/** Lines kept, and those that may wait at once. */
const KEPT = 12, WAITING = 14;
/** The same topic starts again only after so many seconds. */
const REST = 3.5;
const BIG: Record<string, string> = { semi: 'semi truck', box: 'semi trailer', coach: 'bus', motorhome: 'RV', camper: 'camper', boat: 'boat', cradle: 'boat trailer' };
const called = ({ spec }: Vehicle): string => (spec.look === 'police' ? 'cop car' : BIG[spec.id] ?? (spec.id === 'suv' ? 'SUV' : spec.id));

/** How freely people give, by the size of the channel: 1 on the first day, about 4 at ten thousand followers, 7 at a million. */
export const generosity = (followers: number): number => 1 + 1.3 * Math.log10(1 + followers / 30);
/** Who watches when nothing happens, and how many more while it does. */
export const audience = (followers: number, hype: number): number => (4 + 0.35 * followers ** 0.8) * (0.35 + 1.6 * hype) + 260 * hype * hype;
/** How the number of viewers wobbles in a scene that one can only watch, `t` seconds into it: up and back, never below what it was. */
const flutter = (t: number): number => 0.045 * (1 - Math.cos(t * 0.83)) * (0.75 + 0.25 * Math.sin(t * 2.1));
/** What it is worth when a thing goes through the glass, by what becomes of it. */
const GUEST: Record<GameEvents['itemBoarded']['how'], number> = { stuck: 0.04, clings: 0.05, inside: 0.06, through: 0.07, lap: 0.1 };
/** What nobody wants to miss: all other talk stops for it, or it drowns in what they say about the pile-up. */
const RARE: ReadonlySet<Topic> = new Set<Topic>(['scramble', 'shoes', 'lap', 'slimed', 'ghost', 'yanked']);
/** The bright green of slime, which deserves words of its own. */
const slimy = (color: number): boolean => { const r = color >> 16, g = (color >> 8) & 255, b = color & 255; return g > 150 && g > 1.6 * r && g > 1.6 * b; };
/** The topic for each of his cameras. */
const CAMERAS: Record<Footage, Topic> = { fall: 'camFall', seat: 'camSeat', verge: 'camVerge', smash: 'camSmash', wall: 'camWall', bag: 'camBag', flight: 'camFlight', fire: 'camFire', money: 'camMoney', shoes: 'camShoes', drag: 'camDrag' };
/** Whole dollars as people give them: small sums exact, larger ones round. */
export const tidy = (n: number): number => Math.max(1, n < 10 ? Math.round(n) : n < 100 ? Math.round(n / 5) * 5 : Math.round(n / 25) * 25);

/**
 * His livestream: who watches, what they write, what they give and what they want to see for it. Hears the live events that
 * everyone else hears; the instant replay does not reach it, so nothing pays twice. Runs without a page.
 * It never ends: he shops, sleeps, rides, throws, flees and is arrested on it. `settle()` adds up an evening and he stays on
 * the air. Only `goDark()` takes him off, in a chase, until that is over.
 */
export class Stream implements System {
  /** Off for scripts. */
  enabled = false;
  /** Whether followers and money count. Off in free play: then chat only talks. */
  counts = true;
  live = false;
  /** He has pulled the plug, so that the police cannot watch any more. */
  dark = false;
  /** What he is doing. */
  scene: SceneName = 'bridge';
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
  readonly dares = new Dares((d, won) => this.judged(d, won));
  /** Chat votes on the next throw. */
  poll: Poll | null = null;
  /** An offer in the store. */
  deal: Deal | null = null;
  /** The night in progress. */
  sleep: Sleep | null = null;
  /** What the last night has left of him, 0 rested to 1. */
  tired = 0;
  /** What he has cut from the replay today, and what became of the last one. */
  clip: Clip | null = null;
  fame: Fame | null = null;
  bid: Bid | null = null;
  /** What he has to throw. */
  owns: () => readonly ItemDef[] = () => [];
  /** What he holds in his hands, by its id. */
  holds: () => string | null = () => null;
  /** Throws he has left in this wave. */
  throws: () => number = () => 5;
  /** Whether he could leave on his bike. */
  bike: () => boolean = () => false;
  /** The car he drives, and how nearly he has lost the police, 0..1. */
  wheel: (() => Wheel & { lost: number }) | null = null;
  /** What the store would sell him if somebody chipped in. */
  wares: () => readonly Ware[] = () => [];
  /** An offer in the store has come or gone. */
  onDeal?: () => void;
  /** Somebody in chat has told the police where he is. */
  onLeak?: () => void;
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
  /** Seconds of play: they pass slower in slow motion or on a slow computer, and not at all while he only watches. What he has to do in time goes by them. */
  private clock = 0;
  /** Seconds in a scene that the player can only watch, and seconds that the same camera has been on in the replay, or -1. */
  private aired = 0; private shot = -1;
  private queue: { at: number; line: ChatLine }[] = [];
  private spoke = 0;
  private gifts: GameEvents['donation'][] = [];
  private giftAt = -Infinity;
  private verdictAt = 0;
  private rested = new Map<Topic, number>();
  private left = new Map<readonly string[], string[]>();
  private crowd: Fan[] = [];
  /** Followers won or lost, with the fraction that is not a whole one yet. */
  private won = 0;
  private wave = 1;
  /** There is an evening to add up. */
  private open = false;
  /** For the store: offers so far, and when the next one comes. */
  private dealt = 0; private nextDeal = 0;
  private lateAsked = false;
  /** When the chase began, or -1, how often he has been given away in it, and when last. */
  private hunted = -1; private leaks = 0; private leakAt = -Infinity;
  /** When he let go of the handlebar, or -1, and whether he may. */
  private hands = -1; private may = false;
  private fameAt = -Infinity; private darkAt = -Infinity;
  private takings: Takings = { peak: 0, gained: 0, donated: 0 };
  private quiet = 0;
  private nextAsk = 0;
  /** Parcels promised in this stream. */
  private sent = 0;
  private wrecked = new Set<Vehicle>();
  private flown: { item: ItemDef; at: number; hit: boolean } | null = null;
  /** Small things on cars since the last throw. */
  private pelted = 0;
  /** Bank notes picked up since then. */
  private grabbed = 0;
  /** The thing asked for, once it has left his hands. */
  private tried = -Infinity;

  constructor(readonly channel = new Channel(), seed = (Math.random() * 1e9) | 0) {
    this.dice = mulberry(seed);
    for (let i = 0; i < 40; i++) this.crowd.push(stranger(this.dice));
  }

  /** The number of viewers for the screen. */
  get watching(): number { return this.viewers * (1 + flutter(this.aired)); }
  get name(): string { return this.channel.name; }
  get followers(): number { return Math.max(1, this.channel.followers + Math.floor(this.won)); }
  /** Days on end without a second off the air, and how much more people give for it. */
  get days(): number { return this.channel.days; }
  get loyalty(): number { return 1 + LOYAL * Math.min(FAITH, this.days - 1); }
  get title(): string { return this.dark ? 'Black screen' : SCENES[this.scene].title; }
  /** How freely they give at the moment. */
  private get rich(): number { return generosity(this.followers); }

  init(ctx: GameContext): void {
    this.ctx = ctx;
    const e = ctx.events, on = <K extends keyof GameEvents>(k: K, f: (x: GameEvents[K]) => void) => { e.on(k, (x) => { if (this.live) f(x); }); };
    e.on('roundPhase', ({ phase, wave = 1 }) => { this.wave = wave; this.turn(phase); });
    e.on('home', ({ part, first }) => { if (this.phase === 'home' && part) this.part(part, !!first); });
    on('itemThrown', ({ item }) => {
      if (this.phase !== 'play') return;
      this.flown = { item: item.def, at: this.clock, hit: false }; this.quiet = 0; this.pelted = this.grabbed = 0;
      this.react('throw', 1, { item: plain(item.def) });
      if (this.request?.item?.id === item.def.id) this.tried = this.clock;
      this.dares.thrown(item.def);
    });
    on('itemHitVehicle', ({ item, vehicle, point }) => {
      if (vehicle.pilot === 'player') return;
      this.dares.hit(ctx.camera?.position.distanceTo(point) ?? 0, !!vehicle.police);
      const { flown } = this;
      if (flown && item.def.id === flown.item.id && !flown.hit) { flown.hit = true; this.thrill(0.04, 'crash'); this.react('hit', 3, { item: plain(item.def), car: called(vehicle) }); }
      else if (item.def.tether?.kind === 'chain') this.react('swing', 2, { car: called(vehicle) });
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
    on('itemBroke', ({ item }) => { if (item.def.trick === 'bees') { this.react('bees', 3); this.landed(); } });
    on('itemBoarded', ({ item, vehicle, how }) => {
      const topic = item.def.cloth && how === 'clings' ? 'ghost' : how;
      if (vehicle.pilot !== 'player') this.feat(GUEST[how], 'aboard', topic, how === 'lap' ? 4 : 3, { item: plain(item.def), car: called(vehicle) });
    });
    on('pelletHit', ({ kind, vehicle }) => {
      if (!vehicle || vehicle.pilot === 'player' || kind === 'bill') return;
      // Those of an earlier throw still lie about and get hit.
      const n = ++this.pelted, mine = this.flown?.item.scatter?.kind === kind;
      if (n === 1) this.feat(0.03, 'crash', kind, 3, { car: called(vehicle) }, mine);
      else if (n % DOZENS === 0) this.feat(0.015, 'crash', 'dozens', 2, { n: String(n) }, mine);
    });
    on('itemDragged', ({ item, vehicle, first }) => { if (first && vehicle.pilot !== 'player') this.feat(0.04, 'crash', 'dragged', 3, { item: plain(item.def), car: called(vehicle) }); });
    on('itemHooked', ({ vehicle }) => this.feat(0.08, 'big', 'hooked', 3, { car: called(vehicle) }));
    on('tetherPulled', ({ kind }) => { if (kind === 'bungee') this.feat(0.06, 'big', 'yanked', 4); });
    on('tetherSnapped', () => this.feat(0.03, 'crash', 'snapped', 3));
    on('cashGrabbed', ({ count }) => {
      const was = this.grabbed, n = (this.grabbed += count);
      if (!was) this.feat(0.08, 'scramble', 'scramble', 4);
      else if (Math.floor(n / WAD) > Math.floor(was / WAD)) this.feat(0.03, 'scramble', 'wad', 3, { n: String(n) });
    });
    on('carGlued', ({ vehicle }) => { if (vehicle.pilot !== 'player') this.feat(0.03, 'crash', 'glued', 2, { car: called(vehicle) }); });
    on('personGlued', () => this.feat(0.06, 'big', 'shoes', 3));
    on('personDaubed', ({ color }) => this.feat(0.04, 'big', slimy(color) ? 'slimed' : 'daubed', 3));
    on('rocketFired', () => this.feat(0.006, 'fire', 'rockets', 3));
    on('itemVents', ({ what }) => this.feat(0.03, 'crash', what, 3));
    on('airbagHitFace', ({ glasses }) => { if (glasses) this.react('glasses', 2); });
    on('pursuit', ({ state }) => {
      if (state === 'chase') { if (this.hunted < 0) { this.hunted = this.now; this.changes++; } this.thrill(0.12, 'chase'); this.react('chase', 4); }
      else if (state === 'escaped') { this.thrill(0.35, 'chase'); this.react('escaped', 4); }
    });
    e.on('heat', ({ level, stage }) => {
      this.heat = level;
      if (!this.live || stage === this.stage) return;
      this.stage = stage;
      if (stage === 'here') this.dares.bolts(null);
      if (this.phase === 'home') return;
      if (stage === 'noticed' || stage === 'wanted') this.react('warm', 2); else if (stage !== 'cold') this.react('hot', stage === 'hot' ? 3 : 5);
    });
    on('streamChoice', ({ open, stay }) => { this.quiet = 0; this.hush('choice'); this.offer(open, stay); this.react(open ? 'choice' : stay ? 'stays' : 'leaves', open ? 7 : 4); });
    on('streamOver', ({ how }) => { if (how === 'bike') this.thrill(0.08, 'idle'); });
    on('bolts', ({ seconds }) => this.dares.bolts(seconds));
    on('stunt', ({ state }) => this.stunt(state));
    on('clipped', (c) => this.cut(c));
    // To those who watch, every angle of the replay is another camera that he has put somewhere.
    on('footage', ({ shows, vehicle, item }) => { this.shot = shows ? 0 : -1; if (shows) this.react(CAMERAS[shows], 3, { car: vehicle && called(vehicle), item: item ? plain(item.def) : 'thing' }); });
    // Those who like him pay for his lawyer, all at once.
    on('tackle', () => { this.thrill(0.4, 'caught'); this.react('caught', 5); if (this.counts) for (let i = 0; i < 1 + Math.log10(1 + this.viewers); i++) this.give('caught'); });
    on('fart', () => { this.thrill(0.1, 'caught'); this.react('fart', 3); });
  }

  /** A line in chat, by `from` or by anybody. */
  say(text: string, from?: string): void { this.write({ ...(from ? { name: from, color: '#b7e07a' } : this.fan()), text }); }
  /** Somebody who watches. */
  fan(): Fan { return this.crowd[Math.floor(this.dice() * this.crowd.length)]; }

  private turn(phase: Phase): void {
    const was = this.phase;
    this.phase = phase;
    if (phase === was && phase !== 'home') return;
    if (this.dark && phase !== 'drive') this.light();
    if (phase === 'play') {
      this.open = true; this.wrecked.clear(); this.flown = null; this.nextAsk = Math.max(this.nextAsk, this.clock + 5);
      if (was === 'home') {
        this.morning();
        // However long he took at home, the same people wait for him here.
        this.hype = EAGER; this.viewers = this.draw;
        this.hail();
      }
    } else {
      this.drop(); this.poll = null;
      // To wait for the police is a dare that goes on through the replay. The others are off, and lost only if he has had all his throws: nobody pays for wanting to see the replay.
      const d = this.dares.now;
      if (d?.taken && was === 'play' && d.id !== 'late' && this.throws() <= 0) this.dares.drop();
      else if (!(phase === 'aftermath' && d?.taken && d.id === 'late')) this.dares.now = null;
    }
    if (phase !== 'drive') this.hunted = -1; else { this.leaks = 0; this.nextAsk = this.clock + 16; }
    if (phase !== 'ride') { this.hands = -1; this.may = false; }
    if (phase === 'home') { if (this.open) this.settle(false); this.react('still', 3); }
    this.enter(sceneOf(phase));
  }

  /** What he does at home. `first`: the opening, in which nobody disturbs him. */
  private part(part: string, first: boolean): void {
    this.bedtime(part === 'night' && !first);
    this.nextDeal = part === 'shop' ? this.now + 5 : Infinity;
    if (part !== 'shop' && this.deal) { this.deal = null; this.onDeal?.(); }
    if (part === 'step' || part === 'leave' || part === 'bridge') this.morning();
    this.enter(sceneOf('home', part));
  }

  private enter(scene: SceneName): void {
    this.quiet = 0;
    if (scene === this.scene) return;
    this.viewers = this.watching; this.aired = 0; this.shot = -1;
    this.scene = scene; this.changes++;
    if (scene === 'replay') this.queue.length = 0; // from here on they talk about the footage
    if (scene !== 'bridge') this.react(SCENES[scene].talk, 3);
  }

  /** On air, and from now on for good. */
  private begin(): void {
    this.live = true;
    this.hype = EAGER; this.viewers = audience(this.followers, 0) * 0.6;
    this.nextAsk = this.clock + 7; this.changes++;
    if (this.phase === 'play') this.hail();
  }

  /** He is at the rail, and everybody who was waiting for it is there. */
  private hail(): void {
    this.react('hello', 5);
    const w = this.ctx?.weather;
    if (w && w.kind !== 'clear') this.react(w.kind === 'blizzard' ? 'snow' : w.kind, 1); else if (w?.night) this.react('night', 1);
  }

  /**
   * The evening on the bridge is over. Saves the channel, hands over what was still on its way, and says what it came to.
   * He stays on the air. `busted`: the police had him.
   */
  settle(busted: boolean): Takings {
    if (this.dark) this.light();
    if (busted && this.live) this.thrill(0.2, 'caught');
    for (const g of this.gifts.splice(0)) this.take(g);
    this.drop(); this.poll = null; this.dares.drop(); this.gift = null; this.verdict = null; this.bid = null; this.changes++;
    const t = this.takings, { channel } = this, { past } = channel;
    t.peak = Math.round(t.peak);
    this.keep({ streams: past.streams + 1, peak: Math.max(past.peak, t.peak), donated: past.donated + t.donated, wish: this.wishes(), days: this.days + (this.faithful ? 1 : 0) });
    this.takings = { peak: 0, gained: 0, donated: 0 }; this.sent = this.tired = this.dealt = 0; this.lateAsked = this.open = false; this.faithful = true;
    return t;
  }
  /** Not a second off the air since the last evening. */
  private faithful = true;
  /** Writes down how many follow him, and whatever else has changed. */
  private keep(more: Parameters<Channel['put']>[0] = {}): void {
    if (this.counts) this.channel.put({ followers: this.followers, ...more });
    this.won = 0;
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
  private bonus(d: ItemDef): number { return tidy((8 + (d.price ?? 60) * 0.22) * (0.8 + 0.5 * this.dice()) * Math.sqrt(this.rich)); }

  private wreck(v: Vehicle): void {
    if (v.pilot === 'player' || this.wrecked.has(v)) return;
    this.wrecked.add(v);
    const n = this.wrecked.size, r = this.request, patrol = v.spec.look === 'police';
    this.thrill((patrol ? 0.12 : 0.07) / (1 + n / 12), n > 5 ? 'big' : 'crash');
    this.dares.wrecked();
    if (patrol) this.react('patrol', 3);
    else if (BIG[v.spec.id]) this.react('semi', 3, { car: called(v) });
    else if (n >= 5) this.react('pileup', 3, { n: String(n) });
    else this.react('crash', 2);
    if (r?.kind === 'pile') { this.changes++; if (--r.more <= 0) this.fill(); }
    if (r?.kind === 'big' && BIG[v.spec.id]) this.fill();
    this.landed();
  }

  /** What was asked for is on its way, or lies in wait. */
  private get flying(): boolean { const d = this.request?.item; return !!d && this.clock - this.tried < Math.max(FLIES, patience(d)); }

  /** A thing did what people hoped it would. `mine`: it was the one he threw last. */
  private feat(much: number, cause: Cause, topic: Topic, most: number, words?: Words, mine = true): void {
    if (this.phase !== 'play' && this.phase !== 'aftermath') return;
    if (RARE.has(topic)) this.hush(topic);
    this.thrill(much, cause); this.react(topic, most, words);
    if (mine) this.landed();
  }

  /** Something came of the last throw, if only by way of fright or oil. */
  private landed(): void {
    if (this.flown) this.flown.hit = true;
    if (this.request?.item && this.flying) this.fill();
  }

  /** Something worth watching happened. All that happens in one good round comes to about 1. */
  private thrill(much: number, cause: Cause): void {
    this.hype += (1 - this.hype) * Math.min(0.8, much * 3);
    this.quiet = 0;
    if (!this.counts) return;
    const before = Math.floor(this.won);
    this.won += much * (60 + 0.18 * this.channel.followers) * (0.7 + 0.6 * this.dice()) * (1 + 0.5 * this.heat) * this.gear.viewers;
    this.takings.gained += Math.floor(this.won) - before;
    if (this.dice() < Math.min(0.9, much * 3.2 * (1 + this.heat) * Math.sqrt(this.rich)) && this.gifts.length < 5) this.give(cause);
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
    const mom = this.dice() < 0.05, r = this.dice(), amount = mom ? 5 : tidy((2 + 22 * r * r * r + 6 * r) * this.rich * this.gear.donations * this.loyalty * (1 + this.heat));
    this.gifts.push({ from: mom ? REGULARS.mom.name : this.fan().name, amount, text: this.pick(GIFTS[mom ? 'mom' : cause]) });
  }

  private take(g: GameEvents['donation']): void {
    this.takings.donated += g.amount;
    this.onDonation?.(g.amount);
  }

  /** What a favour is worth to them that would be `base` dollars in a small channel. */
  private worth(base: number): number { return tidy(base * (0.85 + 0.35 * this.dice()) * Math.sqrt(this.rich) * this.loyalty); }

  /** Chat wants something from him on the bridge: to vote, to see a dare, or simply to have its way. */
  private ask(): void {
    const owned = this.owns(), wished = owned.find((d) => d.id === this.channel.wish?.id), plan = this.dice();
    if (this.stage === 'hot' || this.stage === 'coming') {
      if (!this.lateAsked && this.bike()) { this.lateAsked = true; this.dare('late'); } else this.nextAsk = this.clock + 6;
      return;
    }
    if (!wished && owned.length > 1 && plan < 0.4) { this.vote(owned); return; }
    const id = !wished && plan < 0.72 ? this.dareFor(owned) : null;
    if (id) this.dare(id); else this.want(owned, wished);
  }

  private want(owned: readonly ItemDef[], wished?: ItemDef): void {
    const { wish } = this.channel, { name: from } = this.fan(), r = this.dice();
    if (wish && wished) this.put({ kind: 'item', from: wish.from, item: wished, bonus: wish.bonus, text: this.pick(ASKS.item), left: STANDS, more: 0 });
    else if (owned.length && r < 0.65) { const item = owned[Math.floor(this.dice() * owned.length)]; this.put({ kind: 'item', from, item, bonus: this.bonus(item), text: this.pick(ASKS.item), left: STANDS, more: 0 }); }
    else if (r < 0.8) this.put({ kind: 'big', from, bonus: tidy(30 * Math.sqrt(this.rich)), text: this.pick(ASKS.big), left: STANDS, more: 0 });
    else { const more = 3 + Math.floor(this.dice() * 4); this.put({ kind: 'pile', from, bonus: tidy(more * 7 * Math.sqrt(this.rich)), text: this.pick(ASKS.pile), left: STANDS, more }); }
  }

  private put(r: Request, topic: 'asked' | 'voted' = 'asked'): void {
    const want = r.item ? plain(r.item) : 'MORE';
    r.text = r.text.replace(/\{want\}/g, want);
    this.request = r; this.verdict = null; this.tried = -Infinity; this.changes++;
    this.tell('asked', r);
    this.react(topic, 2, { want });
  }

  private tell(state: 'asked' | 'filled' | 'gone', r: Request): void { this.ctx?.events.emit('chatRequest', { state, from: r.from, text: r.text, bonus: r.bonus, item: r.item?.id }); }

  private fill(): void {
    const r = this.request!;
    this.request = null; this.nextAsk = this.clock + 9 + 7 * this.dice();
    this.tellHow(`Request done: $${r.bonus} from ${r.from}`, true);
    this.gifts.unshift({ from: r.from, amount: r.bonus, text: r.item ? `As promised, for the ${plain(r.item)}.` : 'As promised. You earned it.' });
    if (r.item && this.channel.wish?.id === r.item.id) this.channel.put({ wish: null });
    this.hype += (1 - this.hype) * 0.3;
    this.tell('filled', r);
    this.react('filled', 3);
  }

  /** Money that is his at once, with a word that is read aloud. */
  private pay(from: string, amount: number, text: string): void { this.show({ from, amount, text }); }

  /** Nobody waits for it any longer. `why` is left out when the moment has simply passed. */
  private drop(why?: string): void {
    const r = this.request;
    if (!r) return;
    this.request = null; this.nextAsk = this.clock + 10; this.changes++;
    this.tell('gone', r);
    if (why) { this.tellHow(why, false); this.react('gone', 2); }
  }

  /** How something ended, for a moment. */
  private tellHow(text: string, good: boolean): void { this.verdict = { text, good }; this.verdictAt = this.now; this.changes++; }

  // ---- votes and dares

  private vote(owned: readonly ItemDef[]): void {
    const bag = [...owned], three = Array.from({ length: Math.min(3, bag.length) }, () => bag.splice(Math.floor(this.dice() * bag.length), 1)[0]);
    this.poll = new Poll(three, this.dice); this.verdict = null; this.changes++;
  }

  private voting(dt: number): void {
    const p = this.poll!, was = Math.ceil(p.left * 2);
    p.step(dt, this.holds(), this.viewers);
    if (Math.ceil(p.left * 2) !== was) this.changes++;
    this.react('voting', 3, { want: plain(p.choices[Math.floor(this.dice() * p.choices.length)].item) });
    if (!p.over) return;
    const { item, share } = p.winner;
    this.poll = null;
    this.put({ kind: 'item', from: 'chat', item, bonus: tidy(this.bonus(item) * 1.4), text: `${Math.round(share * 100)}% voted for the {want}`, left: STANDS, more: 0 }, 'voted');
  }

  /** One that he can do with what he has. */
  private dareFor(owned: readonly ItemDef[]): DareId | null {
    const { phase } = this, light = owned.some((d) => d.mass < 2), left = this.throws();
    const can: DareId[] = phase === 'drive' ? ['fast', 'cop', 'back'] : [...(left > 0 ? ['blind', 'one'] as const : []), ...(left > 2 ? ['hurry'] as const : []), ...(left > 0 && light ? ['far', 'light'] as const : [])];
    const fresh = can.filter((id) => id !== this.lastDare);
    return fresh.length ? fresh[Math.floor(this.dice() * fresh.length)] : null;
  }
  private lastDare: DareId | null = null;

  private dare(id: DareId): void {
    this.lastDare = id; this.verdict = null; this.changes++;
    this.dares.offer(id, this.fan().name, this.worth(DARES[id].base));
    this.react('dared', 3);
  }

  /** The player says yes to whatever waits for it. */
  accept(): void {
    // Without anything left to throw it could only be lost.
    if (this.phase === 'play' && this.dares.now?.id !== 'late' && this.throws() <= 0) return;
    if (this.live && this.dares.take()) { this.changes++; this.thrill(0.03, 'idle'); this.react('took', 3); }
  }

  private judged(d: { pays: number; from: string }, won: boolean | null): void {
    this.nextAsk = this.clock + 8 + 6 * this.dice(); this.changes++;
    if (!this.live) return;
    if (won === null) { this.hype *= 0.8; this.react('chicken', 2); return; }
    if (won) {
      this.tellHow(`Dare done: $${d.pays} from ${d.from}`, true);
      this.gifts.unshift({ from: d.from, amount: d.pays, text: this.pick(GIFTS.dare) });
      this.thrill(0.15, 'big'); this.react('won', 4);
      return;
    }
    const gone = Math.max(1, Math.round(this.followers * 0.01));
    this.lose(gone); this.hype *= 0.7;
    this.tellHow(`Dare lost. ${gone === 1 ? 'Somebody' : `${gone} people`} stopped following you`, false);
    this.react('lost', 4);
  }
  private lose(n: number): void { if (!this.counts) return; this.won -= n; this.takings.gained -= n; }

  // ---- whether he stays, and the ride home

  /** After the replay chat bids for another wave. */
  private offer(open: boolean, stay?: boolean): void {
    const { bid } = this;
    this.bid = open && this.counts ? { stay: Math.min(0.97, 0.56 + 0.3 * this.heat + 0.14 * this.dice()), pays: this.worth((9 + 7 * this.wave) * (1 + this.heat)) } : null;
    this.changes++;
    if (open || !bid) return;
    if (stay) this.pay('chat', bid.pays, this.pick(GIFTS.stay)); else this.viewers *= 0.7;
  }

  /** What riding without hands has made so far. It grows faster the longer he dares. */
  private get pot(): number { const t = this.hands < 0 ? 0 : this.now - this.hands; return Math.round((3 * t + 2.4 * t * t) * Math.sqrt(this.rich)); }

  private stunt(state: GameEvents['stunt']['state']): void {
    const { pot } = this;
    this.may = state === 'may' || (this.may && state !== 'fell'); this.hands = state === 'go' ? this.now : -1; this.changes++;
    this.react(state, state === 'fell' ? 5 : 3);
    if (!this.counts) return;
    if (state === 'safe' && pot > 0) { this.pay(this.fan().name, pot, this.pick(GIFTS.stunt)); this.tellHow(`No hands: $${pot}`, true); }
    if (state === 'fell') this.tellHow(`Nearly fell off. $${pot} stay with chat`, false);
  }

  // ---- clips

  private cut({ worth, what, vehicle, item }: GameEvents['clipped']): void {
    const words = { car: vehicle ? called(vehicle) : 'car', item: item ? plain(item.def) : 'thing' };
    const title = this.pick(CLIPS[what && worth >= 0.15 ? what : 'none']).replace(/\{(\w+)\}/g, (_, k: 'car' | 'item') => words[k]);
    this.clip = { worth, what, title: title[0].toUpperCase() + title.slice(1) }; this.changes++;
    this.tellHow(`${this.clip.title}. ${grade(worth)}`, worth >= 0.45);
    this.react(worth < 0.15 ? 'dull' : 'clipped', 3);
  }

  /** While he slept, people have watched his clip. */
  private morning(): void {
    if (!this.clip || !this.counts) { this.clip = null; return; }
    const f = (this.fame = publish(this.clip, this.followers, this.dice));
    this.clip = null; this.fameAt = this.now; this.nextAsk = Math.max(this.nextAsk, this.clock + NEWS); this.changes++;
    this.won += f.gained; this.keep();
    if (f.paid) this.onDonation?.(f.paid);
    this.react(f.viral ? 'viral' : f.gained ? 'fresh' : 'dull', f.viral ? 5 : 2);
  }

  // ---- his nights

  private bedtime(on: boolean): void {
    if (!on) { if (this.sleep) this.tired = this.sleep.tired; this.sleep = null; return; }
    this.tired = 0;
    if (!this.counts) return;
    this.sleep = new Sleep(this.dice, Math.sqrt(this.rich) * this.loyalty, (pays) => {
      this.hype += (1 - this.hype) * 0.25; this.changes++;
      this.pay(this.fan().name, pays, this.pick(GIFTS.alarm)); this.rested.delete('alarm'); this.react('alarm', 4);
    });
  }

  /** Chat is switched off until morning. */
  mute(): void { if (!this.sleep || this.sleep.over || this.sleep.muted) return; this.sleep.mute(); this.changes++; this.hush('muted'); this.react('muted', 3); }

  // ---- the store

  /** Something happens to a thing in the store, and they all see it. */
  sees(what: 'look' | 'cart' | 'uncart' | 'order' | 'broke', name = ''): void {
    if (what === 'cart') this.hype += (1 - this.hype) * 0.12;
    this.quiet = 0; this.react(what, what === 'order' ? 5 : what === 'look' ? 1 : 2, { want: plain({ name: name || 'thing' }) });
  }
  /** The thing they pay part of is in his cart. */
  chip(): Deal | null { const d = this.deal; if (d) { this.deal = null; this.nextDeal = this.now + 7; this.changes++; this.onDeal?.(); } return d; }
  /** What they have paid for things in the store. The store has put it in the bank. */
  chipped(dollars: number): void { this.takings.donated += dollars; }

  private shopping(dt: number): void {
    const { deal } = this;
    if (deal) {
      const was = Math.ceil(deal.left); deal.left -= dt;
      if (Math.ceil(deal.left) !== was) this.changes++;
      if (deal.left <= 0) { this.deal = null; this.nextDeal = this.now + 9; this.onDeal?.(); }
      return;
    }
    if (this.now < this.nextDeal || !this.counts || this.dealt >= DEALS) return;
    const list = this.wares().filter((w) => w.price && w.price >= 8), w = list[Math.floor(this.dice() * list.length)];
    if (!w) { this.nextDeal = Infinity; return; }
    this.dealt++;
    const pays = Math.max(2, tidy(Math.min(w.price! * (0.3 + 0.3 * this.dice()), 45 * this.rich)));
    this.deal = { id: w.id, name: w.name, from: this.fan().name, pays, left: DEAL }; this.changes++;
    this.write({ ...this.fan(), name: this.deal.from, text: this.pick(CHIPS) }); this.onDeal?.();
  }

  // ---- at the wheel

  private driving(dt: number): void {
    const w = this.wheel?.();
    this.dares.step(dt, w);
    if (this.hunted >= 0 && this.counts && w && w.lost > NEARLY && this.leaks < TRAITOR && this.now - this.leakAt > LEAKS) {
      this.leaks++; this.leakAt = this.now; this.changes++;
      for (const l of this.lines('leak', 1)) this.write(l);
      this.onLeak?.();
    }
    if (!this.dares.now && this.hunted >= 0 && this.counts && this.clock > this.nextAsk) this.dare(this.dareFor([]) ?? 'fast');
  }

  /** He may pull the plug: only in a chase, when it helps. */
  get canGoDark(): boolean { return this.live && this.hunted >= 0 && this.scene === 'drive' && this.counts; }
  private get leavers(): number { return Math.ceil(this.followers * LEAVE); }

  /** Off the air. The police cannot follow him there any more, and nor can anybody else. */
  goDark(): void {
    if (!this.canGoDark) return;
    this.lose(this.leavers);
    this.dares.now = null; this.dark = true; this.darkAt = this.now; this.live = false; this.viewers = this.hype = 0; this.faithful = false;
    this.queue.length = this.recent.length = 0; this.verdict = null; this.keep({ days: 1 }); this.changes++;
  }

  /** Back on the air. */
  private light(): void {
    this.dark = false; this.live = true; this.viewers = audience(this.followers, 0) * 0.4; this.changes++;
    this.hush('back'); this.react('back', 5);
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

  /** Who would watch by now if this went on. */
  private get draw(): number { return audience(this.followers, this.hype) * (1 + this.heat) * this.gear.viewers * SCENES[this.scene].pull * (1 + TELLS * (1 - Math.exp(-this.aired / SPREADS))); }

  /** People write in real time, also in slow motion and during the replay. */
  render(_ctx: GameContext, step: number, realDt: number): void {
    if (!this.enabled) return;
    const dt = Math.min(0.1, realDt);
    this.now += dt;
    if (this.dark) { if (this.now - this.darkAt < NEWS + 1) this.changes++; return; }
    if (!this.live) this.begin();
    // Nobody loses anything by watching: there the mood holds, and people only come.
    const { stays } = SCENES[this.scene], plays = this.phase === 'play' || this.phase === 'drive', past = plays ? step : dt;
    if (stays === Infinity) this.aired += dt;
    if (plays) this.clock += step;
    this.hype *= 2 ** (-past / (0.86 * stays));
    const { draw } = this;
    this.viewers += (draw - this.viewers) * (draw > this.viewers ? 1 - Math.exp(-dt / 3) : 1 - Math.exp(-past / stays));
    this.takings.peak = Math.max(this.takings.peak, this.viewers);
    if (this.shot >= 0 && (this.shot += dt) > SEEN) { this.shot = -1; this.thrill(TREAT, 'footage'); }
    if (this.phase === 'play') this.playing(step); else if (this.phase === 'drive') this.driving(step);
    this.sleep?.step(dt);
    if (this.nextDeal < Infinity) this.shopping(dt);
    // What counts seconds has to be seen counting.
    if (this.dares.now || this.sleep || this.hands >= 0 || this.fame) this.changes++;
    if (this.fame && this.now - this.fameAt > NEWS) this.fame = null;
    if (this.gift && this.now - this.giftAt > SHOWS) { this.gift = null; this.changes++; }
    if (!this.gift && this.gifts.length) this.show(this.gifts.shift()!);
    if (this.verdict && this.now - this.verdictAt > SHOWS) { this.verdict = null; this.changes++; }
    this.talk();
  }

  private playing(dt: number): void {
    const { flown, request: r } = this;
    this.quiet += dt;
    if (flown && !flown.hit && this.clock - flown.at > patience(flown.item)) { this.flown = null; this.hype *= 0.7; this.react('miss', 3, { item: plain(flown.item) }); }
    if (r) {
      const { flying } = this, was = Math.ceil(r.left);
      if (!flying) r.left -= dt;
      if (Math.ceil(r.left) !== was) this.changes++;
      if (r.left <= 0) this.drop(`Too late. ${r.from} kept the $${r.bonus}`);
      else if (r.item && !flying && !this.owns().some((d) => d.id === r.item!.id)) this.drop(`Missed. ${r.from} kept the $${r.bonus}`);
    } else if (this.poll) this.voting(dt);
    else if (this.dares.now) this.dares.step(dt);
    else if (this.counts && this.clock > this.nextAsk) this.ask();
  }

  /** What chat wants from the player right now, or has to tell him. The most pressing thing only. */
  get card(): Card | null {
    const { request: r, verdict: v, poll: p, deal, sleep, fame: f } = this, d = this.dares.now;
    if (this.dark) return this.now - this.darkAt < NEWS ? { tone: 'tell', over: 'Off the air', title: 'The police cannot watch you now', note: 'You are back on once this is over' } : null;
    if (this.hands >= 0) return { tone: 'on', over: 'No hands', title: 'Let go of the mouse before you fall', pays: this.pot };
    if (v) return { tone: v.good ? 'good' : 'bad', over: '', title: v.text };
    if (this.may) return { tone: 'ask', over: 'Chat pays for every second', title: 'Ride without hands', key: ['Mouse', 'Hold'] };
    if (sleep) {
      if (sleep.muted) return { tone: 'tell', over: 'Chat is muted', title: `${Math.round(sleep.hours)} hours of sleep, ${hands(sleep.tired)}` };
      return {
        tone: 'ask', over: 'Chat pays to wake you up', title: sleep.alarms ? `${sleep.alarms} ${sleep.alarms === 1 ? 'alarm' : 'alarms'}, $${sleep.paid} so far` : 'They are putting money together',
        note: `${Math.round(sleep.hours)} hours of sleep: ${hands(sleep.tired)} tomorrow`, key: ['M', 'Mute chat and sleep'],
      };
    }
    if (p) return { tone: 'on', over: 'Chat votes', title: 'What flies next?', note: 'What you hold up gets more votes', left: p.left, bars: p.choices.map((c) => ({ name: c.item.name, share: c.share, held: c.item.id === this.holds() })) };
    if (d) {
      const { progress } = this.dares;
      return d.taken ? { tone: 'on', over: 'You took the dare', title: d.text, pays: d.pays, note: progress || undefined, left: Number.isFinite(d.left) ? d.left : undefined }
        : { tone: 'ask', over: `${d.from} dares you`, title: d.text, pays: d.pays, left: d.left, key: ['F', 'Take the dare'] };
    }
    if (r) return { tone: 'on', over: `${r.from}: ${r.text}`, title: r.kind === 'item' ? `Throw: ${r.item!.name}` : r.kind === 'big' ? 'Hit something big' : `Wreck ${r.more} more`, pays: r.bonus, left: r.left };
    if (deal) return { tone: 'ask', over: `${deal.from} chips in`, title: deal.name, note: 'If it is in your cart in time', pays: deal.pays, left: deal.left };
    if (this.canGoDark && (this.now - this.hunted < 14 || this.now - this.leakAt < 7)) {
      const told = this.now - this.leakAt < 7;
      return { tone: told ? 'bad' : 'ask', over: told ? 'Somebody in chat told them where you are' : 'The police watch your stream, too', title: 'Pull the plug, and they lose you sooner', note: `Costs you ${this.leavers.toLocaleString('en-US')} followers${this.days > 1 ? ` and ${this.days} days live in a row` : ''}`, key: ['L', 'Go dark'] };
    }
    if (f) return { tone: f.viral ? 'good' : 'tell', over: f.viral ? 'Your clip is everywhere' : 'Your clip, overnight', title: f.title, note: `${f.views.toLocaleString('en-US')} views, ${f.gained.toLocaleString('en-US')} new followers${f.paid ? `, $${f.paid}` : ''}` };
    return null;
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
    if (this.scene === 'bridge') {
      // They hold their breath while something is in the air.
      if ((this.flown && !this.flown.hit && this.clock - this.flown.at < MISSED) || this.hype > 0.3) { this.spoke = now; return; }
      this.write(this.lines(this.quiet > 25 && this.dice() < 0.5 ? 'boring' : 'idle', 1, { n: String(this.followers) })[0]);
    } else this.write(this.lines(SCENES[this.scene].talk, 1, { n: String(this.followers) })[0]);
  }
}
