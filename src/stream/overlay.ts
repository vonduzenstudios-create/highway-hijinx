import './stream.css';
import type { ChatLine, Stream } from './stream';

/** Milliseconds between two changes of what is seen. */
const PACE = 350;
const LINES = 9;

const el = (tag: string, cls = '', text = ''): HTMLElement => { const e = document.createElement(tag); if (cls) e.className = cls; e.textContent = text; return e; };
/** 950, 1,204, 12.4K, 1.3M. */
export const count = (n: number): string => (n < 1e4 ? Math.round(n).toLocaleString('en-US') : n < 1e6 ? `${(n / 1e3).toFixed(1)}K` : `${(n / 1e6).toFixed(1)}M`);

/**
 * What a viewer sees around the picture: who watches, what chat wants, what it says. Plain text on one plate that changes at
 * most three times a second and never moves in between, because the browser lays it over every single frame of the game.
 */
export class Overlay {
  private root = el('aside');
  private viewers = el('span', 'st-seen');
  private fans = el('span', 'st-fans');
  private want = el('div', 'st-want');
  private chat = el('div', 'st-chat');
  private seen = -1;
  private last = 0;
  private watching = -1;
  /** The player wants to see it. */
  shown = true;

  constructor(private stream: Stream) {
    this.root.id = 'stream'; this.root.setAttribute('aria-label', 'Livestream chat');
    this.root.hidden = true;
    const top = el('div', 'st-top');
    top.append(el('b', '', 'LIVE'), this.viewers, this.fans);
    this.root.append(top, this.want, this.chat);
    document.body.append(this.root);
  }

  /** Once per frame. Touches the page only when something is new. */
  update(now: number): void {
    const s = this.stream, off = !s.live || !this.shown;
    if (this.root.hidden !== off) this.root.hidden = off;
    if (off || now - this.last < PACE) return;
    const watching = Math.round(s.viewers), news = s.changes !== this.seen;
    // Alone, the number of viewers may lag a second behind.
    if (!news && (watching === this.watching || now - this.last < 1000)) return;
    this.last = now;
    if (watching !== this.watching) this.viewers.textContent = `${count(this.watching = watching)} watching`;
    if (!news) return;
    this.seen = s.changes;
    const fans = `${count(s.followers)} followers`;
    if (this.fans.textContent !== fans) this.fans.textContent = fans;
    this.ask();
    this.chat.replaceChildren(...s.recent.slice(-LINES).map((l) => this.line(l)));
    // A line that does not fit as a whole goes.
    while (this.chat.childElementCount > 1 && (this.chat.firstElementChild as HTMLElement).offsetTop < this.chat.offsetTop) this.chat.firstElementChild!.remove();
  }

  /** What chat pays for, or what became of it. */
  private ask(): void {
    const { request: r, verdict: v } = this.stream;
    this.want.className = `st-want${r ? ' on' : v ? (v.good ? ' on good' : ' on bad') : ''}`;
    if (r) {
      const goal = r.kind === 'item' ? `Throw: ${r.item!.name}` : r.kind === 'big' ? 'Hit something big' : `Wreck ${r.more} more`;
      this.want.replaceChildren(el('b', '', `$${r.bonus}`), el('strong', '', goal), el('span', '', `${r.from}: ${r.text}`), el('i', '', `${Math.ceil(r.left)} s`));
    } else this.want.replaceChildren(...(v ? [el('strong', '', v.text)] : []));
  }

  private line(l: ChatLine): HTMLElement {
    const p = el('p', l.amount ? 'st-gift' : ''), who = el('b', '', l.amount ? `${l.name} gave $${l.amount}` : l.name);
    if (!l.amount) who.style.color = l.color;
    p.append(who, ` ${l.text}`);
    return p;
  }
}
