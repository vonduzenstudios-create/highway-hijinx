import './stream.css';
import type { Card, ChatLine, Stream } from './stream';

/** Milliseconds between two changes of what is seen. */
const PACE = 350;
const LINES = 9;
/** Pixels that chat takes beside the page of the store, and the narrowest window with room for both. */
const BESIDE = 316, ROOMY = 1190;

const el = (tag: string, cls = '', text = ''): HTMLElement => { const e = document.createElement(tag); if (cls) e.className = cls; e.textContent = text; return e; };
/** 950, 1,204, 12.4K, 1.3M. */
export const count = (n: number): string => (n < 1e4 ? Math.round(n).toLocaleString('en-US') : n < 1e6 ? `${(n / 1e3).toFixed(1)}K` : `${(n / 1e6).toFixed(1)}M`);
const put = (e: HTMLElement, text: string): void => { if (e.textContent !== text) e.textContent = text; };
/** What the card shows of numbers that never stand still: whole seconds and whole percent. */
const rounded = (c: Card): Card => ({ ...c, left: c.left === undefined ? undefined : Math.max(0, Math.ceil(c.left)), bars: c.bars?.map((b) => ({ ...b, share: Math.round(b.share * 100) })) });

/**
 * What a viewer sees around the picture: who watches and what they say on a plate at the side, and on a card in the middle the one
 * thing that chat wants from him right now. Plain text on flat plates that change at most three times a second and never move in
 * between, because the browser lays them over every single frame of the game.
 */
export class Overlay {
  private root = el('aside');
  private card = el('div');
  private badge = el('b', '', 'LIVE');
  private day = el('span', 'st-day');
  private viewers = el('span', 'st-seen');
  private title = el('span', 'st-title');
  private fans = el('span', 'st-fans');
  private chat = el('div', 'st-chat');
  private seen = -1;
  private last = 0;
  private watching = -1;
  /** The newest line on the plate, and what the card says. */
  private newest: ChatLine | undefined;
  private said = '';
  /** The player wants to see it. */
  shown = true;

  constructor(private stream: Stream) {
    this.root.id = 'stream'; this.root.setAttribute('aria-label', 'Livestream chat');
    this.card.id = 'wants'; this.card.setAttribute('role', 'status');
    this.root.hidden = this.card.hidden = true;
    const top = el('div', 'st-top'), what = el('div', 'st-what');
    top.append(this.badge, this.day, this.viewers); what.append(this.title, this.fans);
    this.root.append(top, what, this.chat);
    document.body.append(this.root, this.card);
  }

  /** Room that chat needs beside the page of the store, pixels. In a narrow window it makes way for the page. */
  beside(): number { return this.shown && this.stream.enabled && innerWidth >= ROOMY ? BESIDE : 0; }

  /** Once per frame. Touches the page only when something is new. */
  update(now: number): void {
    const s = this.stream, off = !(s.live || s.dark) || !this.shown;
    if (this.root.hidden !== off) { this.root.hidden = off; if (off) this.ask(null); }
    if (off || now - this.last < PACE) return;
    const watching = Math.round(s.watching), news = s.changes !== this.seen;
    // Alone, the number of viewers may lag a second behind.
    if (!news && (watching === this.watching || now - this.last < 1000)) return;
    this.last = now;
    if (watching !== this.watching) put(this.viewers, `${count((this.watching = watching))} watching`);
    if (!news) return;
    this.seen = s.changes;
    this.root.classList.toggle('dark', s.dark);
    put(this.badge, s.dark ? 'OFF AIR' : 'LIVE'); put(this.day, `Day ${s.days}`);
    put(this.title, s.title); put(this.fans, `${count(s.followers)} followers`);
    this.ask(s.card);
    if (s.recent.at(-1) === this.newest) return;
    this.newest = s.recent.at(-1);
    this.chat.replaceChildren(...s.recent.slice(-LINES).map((l) => this.line(l)));
    // A line that does not fit as a whole goes.
    while (this.chat.childElementCount > 1 && (this.chat.firstElementChild as HTMLElement).offsetTop < this.chat.offsetTop) this.chat.firstElementChild!.remove();
  }

  /** What chat wants or pays for, or what became of it. */
  private ask(wants: Card | null): void {
    const c = wants && rounded(wants), said = c ? JSON.stringify(c) : '';
    if (said === this.said) return;
    this.said = said; this.card.hidden = !c;
    document.body.classList.toggle('wanted', !!c);
    if (!c) return;
    this.card.className = `wa-${c.tone}${this.stream.sleep ? ' low' : ''}`;
    const words = el('div', 'wa-words'), side = el('div', 'wa-side');
    if (c.over) words.append(el('span', 'wa-over', c.over));
    words.append(el('strong', '', c.title));
    for (const b of c.bars ?? []) {
      const row = el('div', b.held ? 'wa-bar held' : 'wa-bar'), fill = el('i');
      fill.style.width = `${b.share}%`; row.append(fill, el('span', '', b.name), el('b', '', `${b.share}%`)); words.append(row);
    }
    if (c.note) words.append(el('span', 'wa-note', c.note));
    if (c.key) { const k = el('span', 'wa-key'); k.append(el('kbd', '', c.key[0]), ` ${c.key[1]}`); words.append(k); }
    if (c.pays !== undefined) side.append(el('b', '', `$${c.pays.toLocaleString('en-US')}`));
    if (c.left !== undefined) side.append(el('i', '', `${c.left} s`));
    this.card.replaceChildren(words, ...(side.childElementCount ? [side] : []));
  }

  private line(l: ChatLine): HTMLElement {
    const p = el('p', l.amount ? 'st-gift' : ''), who = el('b', '', l.amount ? `${l.name} gave $${l.amount}` : l.name);
    if (!l.amount) who.style.color = l.color;
    p.append(who, ` ${l.text}`);
    return p;
  }
}
