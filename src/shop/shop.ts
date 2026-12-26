import './shop.css';
import type { GameContext } from '../core/context';
import type { Parcel } from '../core/events';
import { photograph } from '../throwing/photo';
import { most, starter, type Bank, type Lot } from './bank';
import { BRAND } from './brand';
import { film, shelves, type Pointer } from './film';
import { GOODS, shelved, TRAILER, type Goods, type Shelf } from './goods';

export { CLICKED, FILMED } from './film';
import type { Takings } from '../stream/stream';
import type { Wish } from '../stream/channel';
import type { Bill } from './ledger';
import { headline } from './news';
import { rating, reviews } from './reviews';

/** Size the page is laid out at. It is scaled as a whole. */
const W = 1024, H = 576;
/** Side of a product picture, pixels. */
const PX = 256;
/** Seconds that the thank-you stays up. */
const THANKS = 1.5;

export const dollars = (n: number): string => `$${Math.round(n).toLocaleString('en-US')}`;
export const weight = (kg: number): string => (kg < 1 ? `${Math.round(kg * 1000)} g` : `${Math.round(kg)} kg`);

/** Those who watch him shop. */
export interface Onlookers {
  /** Somebody pays part of the price of one thing if it goes in the cart now. */
  readonly deal: { id: string; from: string; pays: number } | null;
  /** He has taken the offer. */
  chip(): { id: string; from: string; pays: number } | null;
  /** What they have paid towards an order. */
  chipped(dollars: number): void;
  sees(what: 'look' | 'cart' | 'uncart' | 'order' | 'broke', name?: string): void;
}

type Kid = Node | string | null;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', ...kids: Kid[]): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids.filter((k): k is Node | string => k !== null)); return e;
};
const button = (cls: string, text: string, press: () => void): HTMLButtonElement => { const b = el('button', cls, text); b.type = 'button'; b.addEventListener('click', press); return b; };

function logo(): SVGSVGElement {
  const NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg');
  s.setAttribute('viewBox', '0 0 34 30'); s.setAttribute('aria-hidden', 'true');
  // A crate on its way over the edge.
  for (const [d, a] of [['M2 27C4 13 11 7 20 9', { fill: 'none', stroke: '#ff7aa5', 'stroke-width': '3', 'stroke-linecap': 'round' }], ['M20.5 4.2l10 3.4-3.4 10-10-3.4z', { fill: '#fff' }], ['M24 5.4l3.4 1.1-1.1 3.4-3.4-1.1z', { fill: '#e4336f' }]] as [string, Record<string, string>][]) {
    const p = document.createElementNS(NS, 'path'); p.setAttribute('d', d); for (const [k, v] of Object.entries(a)) p.setAttribute(k, v); s.append(p);
  }
  return s;
}

/** The online store on his computer, and the paper that comes before it. An ordinary page; whoever owns the monitor puts `root` on it. */
export class Shop {
  /** Give it any place and size: the page inside scales to fit, and stands in the middle. */
  readonly root = el('div', 'hh-root');
  /** He is done: what he bought, already paid and saved. Empty when nothing. */
  onDone?: (bought: Lot[]) => void;
  /** Every sale is final, except this one: progress was wiped, and the game should start from the beginning. */
  onForget?: () => void;
  private page = el('div', 'hh-page');
  private cart = new Map<string, number>();
  /** Who watches, and what they pay of the things in the cart, by item. */
  crowd: Onlookers | null = null;
  private pledges = new Map<string, { from: string; pays: number }>();
  private shelf: Shelf | null = null;
  private words = '';
  private item: Goods | null = null;
  private paper: { bill: Bill; busted: boolean; round: number; thing: string; photo: HTMLCanvasElement | null; stream?: Takings } | null = null;
  /** What the people who watch him want to see next. */
  wish: () => Wish | null = () => null;
  private pictures = new Map<string, HTMLCanvasElement>();
  private queue: Goods[];
  /** Where its products are photographed. */
  ctx: GameContext | null = null;
  private shutter: HTMLCanvasElement | null = null;
  private leaving = 0;

  constructor(readonly bank: Bank, private defs: readonly Goods[] = GOODS) {
    this.root.hidden = true;
    this.root.append(this.page);
    const first = new Set(starter(defs).map((l) => l.id));
    this.queue = this.sold.sort((a, b) => +first.has(b.id) - +first.has(a.id));
    new ResizeObserver(() => this.fit()).observe(this.root);
    // What is typed here is not meant for the game. Esc is: it pauses.
    for (const t of ['keydown', 'keyup', 'wheel', 'pointerdown'] as const) this.root.addEventListener(t, (e) => { if ((e as KeyboardEvent).code !== 'Escape') e.stopPropagation(); });
    // Nor is what is typed while nothing on the page has the keyboard.
    addEventListener('keydown', (e) => { if (this.isOpen && e.code !== 'Escape' && !this.root.contains(e.target as Node)) e.stopImmediatePropagation(); }, { capture: true });
    document.body.append(this.root);
  }

  /** No game was ever saved: he has just ordered his `starter` things. */
  get fresh(): boolean { return this.bank.fresh; }
  get starter(): Lot[] { return starter(this.defs); }
  /** For his home: whether the trailer hangs on the bike, and what goes on it. */
  get trailer(): boolean { return this.bank.trailer; }
  get bulky(): string[] { return this.bank.bulky; }
  owns(id: string): boolean { return this.bank.count(id) > 0; }
  /** What viewers have sent him has arrived. */
  collect(): Parcel[] { return this.bank.collect(); }
  get isOpen(): boolean { return !this.root.hidden; }

  /** The round is over. Pays him, and prints the paper that `open()` starts with. */
  settle(bill: Bill, busted: boolean, round: number, thing: string, stream?: Takings): void {
    this.bank.settle(bill.total, bill.pay, busted);
    this.paper = { bill, busted, round, thing, photo: this.shutter, stream };
    this.shutter = null;
  }

  /** Keeps a small copy of what is on this canvas for the front page. Call right after it was drawn. */
  snap(view: HTMLCanvasElement): void {
    const c = document.createElement('canvas'), k = Math.min(view.width / 4, view.height / 3);
    c.width = 560; c.height = 420;
    c.getContext('2d')!.drawImage(view, (view.width - 4 * k) / 2, (view.height - 3 * k) / 2, 4 * k, 3 * k, 0, 0, 560, 420);
    this.shutter = c;
  }
  get snapped(): boolean { return !!this.shutter; }

  /** Photographs one more product. Call once a frame until it returns false; an open page sees to it itself. */
  paint(): boolean {
    const d = this.ctx && this.queue.shift();
    if (!d) return false;
    this.pictures.set(d.id, photograph(this.ctx!, d, PX));
    if (this.isOpen) for (const p of this.page.querySelectorAll<HTMLElement>(`[data-pic="${d.id}"]`)) this.hang(p, d.id);
    return true;
  }

  open(): void {
    clearTimeout(this.leaving);
    this.root.hidden = false; this.item = null; this.shelf = null; this.words = ''; this.cart.clear(); this.pledges.clear();
    if (this.paper) this.front(); else this.store();
    this.fit();
    const more = () => { if (this.isOpen && this.paint()) requestAnimationFrame(more); };
    requestAnimationFrame(more);
  }

  close(): void { clearTimeout(this.leaving); this.root.hidden = true; }

  /** What the monitor shows while he shops by himself, second `t` of the opening. See film.ts. */
  film(g: CanvasRenderingContext2D, t: number): Pointer { return film(g, t, this.sold, (d) => this.locked(d), this.starter, (id) => this.pictures.get(id)); }

  private get sold(): Goods[] { return shelved(this.defs, (id) => this.bank.count(id) > 0); }
  /** Too big for his bike, unless the trailer is his or about to be. */
  private locked(d: Goods): boolean { return !!d.bulky && !this.bank.trailer && !this.cart.has(TRAILER.id); }
  /** How many more of it he can put in the cart. */
  private room(d: Goods): number { return most(d) - this.bank.count(d.id) - (this.cart.get(d.id) ?? 0); }
  private show(d: Goods | null): void { this.item = d; this.fill(); if (d) this.crowd?.sees('look', d.name); }
  /** Something about the offers of his viewers has changed, or money has come in. */
  refresh(): void {
    if (!this.isOpen || this.paper || !this.money) return;
    for (const e of this.main.querySelectorAll('.hh-chip')) e.remove();
    const d = this.crowd?.deal;
    if (d) for (const p of this.main.querySelectorAll<HTMLElement>(`[data-pic="${CSS.escape(d.id)}"]`)) p.append(el('em', 'hh-chip', `${d.from} pays ${dollars(d.pays)}`));
    this.tally();
  }
  /** What viewers pay of what is in the cart. */
  private get pledged(): number { return [...this.pledges.values()].reduce((s, p) => s + p.pays, 0); }

  private fit(): void {
    const { clientWidth: w, clientHeight: h } = this.root, k = Math.min(w / W, h / H);
    if (k) this.page.style.transform = `translate(${(w - W * k) / 2}px, ${(h - H * k) / 2}px) scale(${k})`;
  }

  private hang(place: HTMLElement, id: string): void {
    const from = this.pictures.get(id);
    if (!from) return;
    const c = document.createElement('canvas'); c.width = c.height = PX; c.getContext('2d')!.drawImage(from, 0, 0);
    place.prepend(c);
  }

  /** The front page: what the round cost everyone, and what it paid. */
  private front(): void {
    const { bill, busted, round, thing, photo, stream } = this.paper!, { head, sub } = headline(bill, busted, thing), body = el('tbody');
    for (const l of bill.lines) body.append(el('tr', '', el('td', '', l.name), el('td', '', l.measure ?? String(l.count)), el('td', '', dollars(l.amount))));
    const table = el('table', '', el('caption', '', bill.lines.length ? 'The damage' : 'No damage reported'), body);
    if (bill.lines.length) { const all = el('td', '', 'Total'); all.colSpan = 2; table.append(el('tfoot', '', el('tr', '', all, el('td', '', dollars(bill.total))))); }
    const story = el('div', photo ? 'hh-story' : 'hh-story plain', photo, table), views = bill.views >= 1e6 ? `${(bill.views / 1e6).toFixed(1)} million` : bill.views.toLocaleString('en-US');
    const pay = busted
      ? el('p', '', `The police kept the ${dollars(bill.pay)} your video made. You still have `, el('strong', '', dollars(this.bank.money)), '.')
      : el('p', '', `Your video got ${views} views and made you `, el('strong', '', dollars(bill.pay)), '.');
    if (stream) pay.append(el('br'), `Up to ${stream.peak.toLocaleString('en-US')} watched live, ${Math.max(0, stream.gained).toLocaleString('en-US')} started following you${stream.donated ? `, and chat gave ${dollars(stream.donated)}` : ''}.`);
    const go = button('', 'Go shopping', () => { this.paper = null; this.store(); });
    this.page.className = 'hh-news';
    this.page.replaceChildren(el('header', '', el('b', '', 'The Overpass Observer'), el('span', '', `Round ${round}`), el('span', '', bill.total > 0 && bill.total >= this.bank.past.record ? 'Your worst yet' : `Worst so far: ${dollars(this.bank.past.record)}`)),
      el('div', '', el('h1', '', head), el('p', '', sub)), story, el('div', 'hh-pay', pay, go));
    go.focus({ preventScroll: true });
  }

  private store(): void {
    const search = el('input'); search.type = 'search'; search.placeholder = 'Search for something to drop'; search.setAttribute('aria-label', 'Search the store');
    search.addEventListener('input', () => { this.words = search.value.trim().toLowerCase(); this.item = null; this.fill(); });
    const home = button('hh-logo', BRAND.name, () => { this.item = null; this.shelf = null; this.words = search.value = ''; this.fill(); });
    home.prepend(logo());
    this.money = el('span', 'hh-money'); this.tabs = el('nav', 'hh-tabs'); this.main = el('main', 'hh-main'); this.side = el('aside', 'hh-cart');
    this.page.className = 'hh-page';
    this.page.replaceChildren(el('header', 'hh-top', home, search, this.money), this.tabs, el('div', 'hh-body', this.main, this.side));
    this.fill(); this.tally();
    search.focus({ preventScroll: true });
  }
  private money!: HTMLElement;
  private tabs!: HTMLElement;
  private main!: HTMLElement;
  private side!: HTMLElement;

  /** Shelves and products, or one product. */
  private fill(): void {
    const { sold } = this;
    this.tabs.replaceChildren(...([[null, 'Everything'], ...shelves(sold)] as [Shelf | null, string][]).map(([k, name]) => {
      const b = button('', name, () => { this.shelf = k; this.item = null; this.fill(); });
      b.setAttribute('aria-pressed', String(this.shelf === k));
      return b;
    }));
    this.main.scrollTop = 0;
    if (this.item) { this.main.replaceChildren(button('hh-link', 'Back to the shelves', () => { this.item = null; this.fill(); }), this.product(this.item)); this.reach(); return; }
    const list = sold.filter((d) => (!this.shelf || d.kind === this.shelf) && (!this.words || `${d.name} ${d.kind} ${d.pitch}`.toLowerCase().includes(this.words)));
    const grid = el('div', 'hh-grid', ...list.map((d) => this.card(d)));
    this.main.replaceChildren(list.length ? grid : el('p', 'hh-none', 'Nothing like that in stock. Try something heavier.'), this.foot());
    this.reach();
  }

  private foot(): HTMLElement {
    let sure = false;
    const wipe = button('hh-link', 'Close account and start the game over', () => {
      if (!sure) { sure = true; wipe.textContent = 'Really? Money and things will be gone. Click again to start over'; return; }
      this.bank.forget(); this.paper = null; this.onForget?.();
    });
    return el('p', 'hh-foot', wipe);
  }

  private stars(id: string): HTMLElement {
    const { stars, votes } = rating(id), i = el('i');
    i.style.setProperty('--full', `${stars * 20}%`);
    i.setAttribute('role', 'img'); i.setAttribute('aria-label', `${stars.toFixed(1)} out of 5 stars`);
    return el('span', 'hh-stars', i, votes.toLocaleString('en-US'));
  }

  /** Puts it in the cart, or shows the trailer that it needs. `reach()` keeps the words on it right. */
  private add(d: Goods): HTMLButtonElement {
    const b = button('hh-add', '', () => { if (this.locked(d)) this.show(this.defs.find((q) => q.id === TRAILER.id)!); else this.put(d.id, 1); });
    b.dataset.add = d.id;
    return b;
  }

  private wished(d: Goods): boolean { return this.wish()?.id === d.id; }

  private card(d: Goods): HTMLElement {
    const own = this.bank.count(d.id), pic = button('hh-pic', '', () => this.show(d));
    pic.dataset.pic = d.id; pic.setAttribute('aria-label', `${d.name}: details and reviews`);
    this.hang(pic, d.id);
    if (this.wished(d)) pic.append(el('em', '', `Chat pays ${dollars(this.wish()!.bonus)}`));
    if (own) pic.append(el('span', '', d.keeps ? d.where ?? 'Yours' : `${own} at home`));
    return el('article', 'hh-card', pic, el('h3', '', d.name), this.stars(d.id), el('div', 'hh-buy', el('b', '', dollars(d.price!)), this.add(d)));
  }

  private product(d: Goods): HTMLElement {
    const own = this.bank.count(d.id), pic = el('div', 'hh-pic');
    pic.dataset.pic = d.id; this.hang(pic, d.id);
    const said = el('section', '', el('h3', '', 'What customers say'), ...reviews(d.id).map((r) => el('blockquote', '', (() => { const i = el('i'); i.style.setProperty('--full', `${r.stars * 20}%`); i.setAttribute('role', 'img'); i.setAttribute('aria-label', `${r.stars} stars`); return el('span', 'hh-stars', i); })(), el('span', '', r.text), el('cite', '', r.who))));
    return el('div', 'hh-item', pic,
      el('div', '', el('h2', '', d.name), this.stars(d.id), el('p', '', d.pitch ?? ''), el('p', '', `Weighs ${weight(d.mass)}. ${d.keeps ? (own ? `It is yours. ${d.where}.` : 'You buy it once and keep it.') : own ? `You have ${own}.` : 'You have none.'}`), this.wished(d) ? el('p', '', `${this.wish()!.from} from your chat pays ${dollars(this.wish()!.bonus)} to see you throw it.`) : null, d.bulky && !this.bank.trailer ? el('p', '', 'Too big for your bike. You need the bike trailer to get it to the bridge.') : null),
      el('div', 'hh-buy', el('b', '', dollars(d.price!)), this.add(d)), said);
  }

  private get order(): Lot[] { return [...this.cart].map(([id, count]) => ({ id, count })); }
  private get left(): number { return this.bank.money + this.pledged - this.bank.price(this.order); }
  /** What he can still spend on this: more when somebody pays part of it. */
  private reachOf(d: Goods): number { return this.left + (this.crowd?.deal?.id === d.id ? this.crowd.deal.pays : 0); }

  private put(id: string, n: number): void {
    const d = this.defs.find((q) => q.id === id)!, now = (this.cart.get(id) ?? 0) + n;
    if (n > 0 && (d.price! > this.reachOf(d) || this.room(d) < n || this.locked(d))) return;
    if (n > 0 && this.crowd?.deal?.id === id) { const { from, pays } = this.crowd.chip()!; this.pledges.set(id, { from, pays: Math.min(d.price!, pays + (this.pledges.get(id)?.pays ?? 0)) }); }
    if (now > 0) this.cart.set(id, now); else this.cart.delete(id);
    this.crowd?.sees(n > 0 ? 'cart' : 'uncart', d.name);
    // Without the trailer, what was meant to go on it goes back on the shelf.
    for (const q of [...this.cart.keys()]) if (this.locked(this.defs.find((o) => o.id === q)!)) this.cart.delete(q);
    for (const q of [...this.pledges.keys()]) if (!this.cart.has(q)) this.pledges.delete(q);
    this.tally();
  }

  /** Greys out what he cannot afford any more. */
  private reach(): void {
    for (const b of this.main.querySelectorAll<HTMLButtonElement>('[data-add]')) {
      const d = this.defs.find((q) => q.id === b.dataset.add)!;
      const locked = this.locked(d), full = this.room(d) < 1;
      b.disabled = !locked && (d.price! > this.reachOf(d) || full);
      b.classList.toggle('needs', locked);
      b.textContent = locked ? 'Needs trailer' : d.keeps && full ? (this.bank.count(d.id) ? 'Yours' : 'In cart') : 'Add to cart';
      b.setAttribute('aria-label', locked ? `${d.name} needs the bike trailer. See the trailer` : d.keeps && full ? `${d.name}: ${b.textContent}` : `Add ${d.name} to cart`);
    }
  }

  /** What one of his viewers would pay part of, right in the cart, where nobody has to look for it. */
  private offer(): HTMLElement | null {
    const o = this.crowd?.deal, d = o && this.defs.find((q) => q.id === o.id);
    if (!d || this.room(d) < 1 || this.locked(d)) return null;
    const b = button('hh-add', `Add for ${dollars(d.price! - o.pays)}`, () => this.put(d.id, 1));
    b.disabled = d.price! > this.reachOf(d);
    return el('div', 'hh-offer', el('b', '', d.name), el('span', '', `${o.from} pays ${dollars(o.pays)} of it`), b);
  }

  /** The cart, and what is left to spend. */
  private tally(): void {
    // The list is built anew: the button that had the keyboard gets it back.
    const held = (document.activeElement as HTMLElement | null)?.dataset?.step, { order, left } = this;
    this.money.replaceChildren(el('small', '', 'Balance'), dollars(this.bank.money));
    this.reach();
    const list = el('ul', '', ...order.map(({ id, count }) => {
      const d = this.defs.find((q) => q.id === id)!, step = (n: number, sign: string, says: string) => { const b = button('', sign, () => this.put(id, n)); b.dataset.step = `${id}${n}`; b.setAttribute('aria-label', `${says} ${d.name}`); return b; };
      const more = step(1, '+', 'One more'); more.disabled = d.price! > left || this.room(d) < 1;
      const paid = this.pledges.get(id);
      return el('li', '', el('span', '', d.name), el('b', '', dollars(d.price! * count)), el('span', 'hh-count', step(-1, '\u2212', 'One less'), String(count), more),
        paid ? el('small', '', `${paid.from} pays ${dollars(paid.pays)} of it`) : null);
    }));
    const sum = el('dl', '', el('dt', '', 'Overnight delivery'), el('dd', '', 'Free'), el('dt', 'sum', 'Total'), el('dd', 'sum', dollars(this.bank.money - left)));
    const go = button('hh-go', 'Check out', () => this.checkout());
    go.disabled = !order.length;
    this.side.replaceChildren(el('h2', '', 'Your cart'), order.length ? list : el('ul', '', el('li', '', 'Empty. Gravity is waiting.')), ...[this.offer()].filter((e) => e !== null), sum, go,
      ...(order.length ? [] : [button('hh-link', 'Go to bed without buying', () => { this.crowd?.sees('broke'); this.leave([]); })]));
    if (held) (this.side.querySelector<HTMLElement>(`[data-step="${CSS.escape(held)}"]:not(:disabled)`) ?? this.side.querySelector<HTMLElement>('button:not(:disabled)'))?.focus({ preventScroll: true });
  }

  private checkout(): void {
    const { order, pledged } = this;
    if (this.left < 0) return;
    if (pledged) { this.bank.earn(pledged); this.crowd?.chipped(pledged); }
    if (!this.bank.buy(order)) return;
    this.cart.clear(); this.pledges.clear(); this.crowd?.sees('order');
    this.money.replaceChildren(el('small', '', 'Balance'), dollars(this.bank.money));
    const said = el('div', 'hh-done', el('h2', '', 'Order placed'), el('p', '', 'It will be on your doorstep when you wake up.'));
    said.setAttribute('role', 'status');
    this.tabs.remove(); this.page.querySelector('.hh-body')!.replaceWith(said);
    this.leaving = window.setTimeout(() => this.leave(order), THANKS * 1000);
  }

  private leave(bought: Lot[]): void { this.onDone?.(bought); }
}
