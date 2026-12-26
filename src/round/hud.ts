import './round.css';
import type { HeatStage } from '../core/events';
import type { Ending } from './acts';
import { STAGES } from './heat';
import { THROWS, type Tally } from './rules';

const el = (cls: string) => { const d = document.createElement('div'); d.className = cls; return d; };
const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

/** What the heat meter says. */
const WORDS: Record<HeatStage, string> = {
  cold: 'Nobody has noticed you', noticed: 'People are calling the police', wanted: 'The police are looking for you', hot: 'The police are close', coming: 'The police are on their way', here: 'The police are here',
};

/** What the round shows on screen: heat meter, throws left, the choice to go on, a short line of help, the replay tag, the tally and the fade. */
export class RoundHud {
  private top = el('rd-top');
  private title = el('rd-name');
  private gauge = el('rd-heat');
  private fill = document.createElement('i');
  private words = el('rd-words');
  private card = el('rd-choice');
  private risk = el('rd-risk');
  private stake = el('rd-stake');
  private crowd = el('rd-crowd');
  private leave = document.createElement('button');
  private pips = el('rd-pips');
  private hint = el('rd-hint');
  private tally = el('rd-tally');
  private skip = el('rd-skip');
  private tag = el('rd-tag');
  private veil = el('rd-veil');

  constructor() {
    for (let i = 0; i < THROWS; i++) this.pips.append(document.createElement('i'));
    const first = el('rd-row'), marks = STAGES.filter(([at]) => at > 0 && at < 1).map(([at]) => { const m = document.createElement('b'); m.style.left = `${at * 100}%`; return m; });
    first.append(this.title, this.pips);
    this.gauge.append(this.fill, ...marks);
    for (const [k, v] of [['role', 'meter'], ['aria-label', 'Heat'], ['aria-valuemin', '0'], ['aria-valuemax', '100']]) this.gauge.setAttribute(k, v);
    this.title.textContent = 'Throws left';
    this.top.append(first, this.gauge, this.words);
    this.heat(0, 'cold');
    const ask = el('rd-ask'), stay = document.createElement('button'), both = el('rd-both'), key = (b: HTMLButtonElement, text: string, press: string) => { const k = document.createElement('kbd'); k.textContent = press; b.type = 'button'; b.append(text, k); };
    ask.textContent = 'Another wave?';
    key(stay, 'Stay and throw', 'Click'); key(this.leave, 'Ride home', 'B');
    both.append(stay, this.leave);
    this.card.append(ask, this.risk, this.stake, this.crowd, both); this.card.hidden = true; this.card.setAttribute('role', 'dialog'); this.card.setAttribute('aria-label', 'Stay for another wave or ride home');
    this.pips.setAttribute('role', 'img');
    this.keys(false);
    document.body.append(this.top, this.hint, this.tally, this.skip, this.veil, this.tag, this.card);
  }

  /** The heat meter, `level` 0..1. */
  heat(level: number, stage: HeatStage): void {
    this.fill.style.transform = `scaleX(${level.toFixed(3)})`;
    this.top.dataset.heat = stage;
    this.words.textContent = WORDS[stage];
    this.gauge.setAttribute('aria-valuenow', String(Math.round(level * 100)));
  }

  /** Asks whether to go on: `earned` is what the damage has made so far, null when nobody counts. Left out, the question goes away. `bid` is what chat says to it. */
  choice(earned?: number | null, bid?: { stay: number; pays: number } | null): void {
    const open = earned !== undefined;
    document.body.classList.toggle('choosing', open);
    this.card.hidden = !open;
    if (open) this.stake.textContent = earned === null ? '' : `The damage has made you $${earned.toLocaleString('en-US')} so far. You lose it if they catch you.`;
    this.crowd.hidden = !bid;
    if (open && bid) {
      const bar = document.createElement('i'), says = document.createElement('span'), stay = Math.round(bid.stay * 100);
      bar.style.setProperty('--stay', `${stay}%`); says.textContent = `${stay}% of chat want you to stay, and pay $${bid.pays} if you do.`;
      this.crowd.replaceChildren(bar, says);
    }
  }
  /** How hot it is while he makes up his mind. */
  warn(stage: HeatStage, seconds: number): void {
    const text = stage === 'coming' ? `Police in ${seconds} s!` : WORDS[stage];
    if (this.risk.textContent !== text) this.risk.textContent = text;
    this.card.dataset.heat = stage;
  }
  /** Whether a click there means the bike. */
  rides(at: EventTarget | null): boolean { return at instanceof Node && this.leave.contains(at); }

  /** How the stream ended. */
  verdict(how: Ending, waves: number): void {
    const big = document.createElement('strong'), small = document.createElement('span');
    [big.textContent, small.textContent] = how === 'busted' ? ['Busted!', 'The police keep what the damage made. Chat keeps watching']
      : how === 'car' ? ['Got away', 'In somebody else\u2019s car, with everything the damage made'] : ['Home safe', waves > 1 ? `${waves} waves, and nobody caught you` : 'Nobody caught you'];
    this.tally.replaceChildren(big, small);
    this.tally.classList.add('on');
  }

  throws(left: number): void {
    [...this.pips.children].forEach((c, i) => c.classList.toggle('used', i >= left));
    this.pips.setAttribute('aria-label', `${many(left, 'throw')} left`);
  }

  say(text: string): void {
    if (text) this.hint.textContent = text;
    this.hint.classList.toggle('on', !!text);
  }

  cinematic(on: boolean): void { document.body.classList.toggle('cinematic', on); }

  /** The player has the wheel: still none of the throwing display, but nothing to skip either. */
  driving(on: boolean): void { document.body.classList.toggle('driving', on); }

  private keys(replay: boolean): void { this.skip.textContent = replay ? 'Click: clip this moment, Space: next camera, Enter: skip replay' : 'Space to skip'; }

  /** The film at home: what the keys do, or nothing while the store is open. */
  home(on: boolean, shopping = false): void { if (on) this.skip.textContent = 'Space: next scene, Enter: straight to the bridge'; else this.keys(false); this.skip.style.display = shopping ? 'none' : ''; }

  /** Says which of his cameras has filmed what the replay shows, and where it was. Null when there is no replay. */
  camera(placed: string | null, n = 1, of = 1): void {
    this.tag.classList.toggle('on', !!placed);
    this.keys(!!placed);
    if (!placed) return;
    const b = document.createElement('strong'); b.textContent = 'Replay';
    this.tag.replaceChildren(b, of > 1 ? `Camera ${n} of ${of}, ${placed}` : `Camera ${placed}`);
  }

  report(t: Tally | null): void {
    this.tally.classList.toggle('on', !!t);
    if (!t) return;
    const small = [t.flown && many(t.flown, 'person', 'people') + ' thrown out', t.windows && many(t.windows, 'window') + ' smashed', t.wheels && many(t.wheels, 'wheel') + ' torn off',
      t.fastest > 3 && `Hardest hit ${Math.round(t.fastest * 3.6)} km/h`].filter(Boolean) as string[];
    const big = document.createElement('strong');
    big.textContent = `${many(t.wrecked, 'car')} crashed`;
    this.tally.replaceChildren(big, ...small.map((s) => { const p = document.createElement('span'); p.textContent = s; return p; }));
  }

  /** 0 clear, 1 black. */
  fade(k: number): void { this.veil.style.opacity = String(k); }
}
