import type { Lot } from './bank';
import { BRAND } from './brand';
import type { Goods, Shelf } from './goods';
import { rating } from './reviews';

/** Second at which he presses "Check out". */
export const CLICKED = 6.9;
/** Second at which the film has said everything. */
export const FILMED = 8.6;
/** Seconds of all his clicks, the last one included. */
const ADDS = [2.2, 3.7, 5.2];
export const CLICKS: readonly number[] = [...ADDS, CLICKED];

const SHELVES: [Shelf, string][] = [['heavy', 'Heavy'], ['messy', 'Messy'], ['slippery', 'Slippery'], ['scary', 'Scary'], ['fiery', 'Fiery'], ['flying', 'Flying'], ['gear', 'Gear']];
/** The shelves that have something on them, and their names. */
export const shelves = (sold: readonly Goods[]): [Shelf, string][] => SHELVES.filter(([k]) => sold.some((d) => d.kind === k));

const FONT = '"Trebuchet MS", "Segoe UI", "Helvetica Neue", sans-serif';
const ease = (x: number) => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };
/** Same places as in shop.css: columns, rows and the cart. */
const LEFT = 18, STEP = 184, WIDE = 172, TALL = 226, TOP = 106, CART = 772;

/** Where the pointer rests between clicks. */
function pointer(t: number, spots: [number, number][]): [number, number] {
  let [x, y] = [610, 420];
  spots.forEach(([a, b], i) => { const k = ease((t - (CLICKS[i] - 0.95)) / 0.75); x += (a - x) * k; y += (b - y) * k; });
  return [x, y];
}

/** Where the pointer is on the page, 0 to 1, and whether the button is down: his hand follows it. */
export interface Pointer { x: number; y: number; press: boolean }

/** Draws the page as he sees it `t` seconds into the opening. `sold` is what is on the shelves, in order, `locked` what he could not carry home. Fills whatever canvas it is given; laid out at 1024 x 576 like the real one. */
export function film(g: CanvasRenderingContext2D, t: number, sold: readonly Goods[], locked: (d: Goods) => boolean, order: readonly Lot[], picture: (id: string) => HTMLCanvasElement | undefined): Pointer {
  const { width, height } = g.canvas, B = BRAND;
  const text = (s: string, x: number, y: number, size: number, color: string, bold = false, align: CanvasTextAlign = 'left') => { g.font = `${bold ? 700 : 400} ${size}px ${FONT}`; g.fillStyle = color; g.textAlign = align; g.fillText(s, x, y); };
  const box = (x: number, y: number, w: number, h: number, r: number, color: string) => { g.fillStyle = color; g.beginPath(); g.roundRect(x, y, w, h, r); g.fill(); };
  const lots = order.map((l) => ({ ...l, def: sold.find((d) => d.id === l.id)! })).sort((a, b) => a.def.price! - b.def.price!);
  // The dearest three go in on camera. The rest has been in the cart for a while.
  const late = lots.slice(-3), early = lots.slice(0, -3);
  const into = (d: Goods): [number, number] => { const i = sold.indexOf(d); return [LEFT + (i % 4) * STEP + 122, TOP + Math.floor(i / 4) * TALL + 204]; };
  // The page slides so that the next button is in view.
  const low = late.map((l) => Math.max(0, into(l.def)[1] - 470));
  let scroll = 0; low.forEach((y, i) => { scroll += (y - scroll) * ease((t - (ADDS[i] - 1.35)) / 0.6); });
  const spots: [number, number][] = [...late.map((l, i): [number, number] => [into(l.def)[0], into(l.def)[1] - low[i]]), [CART + 126, 536]];

  g.save(); g.setTransform(width / 1024, 0, 0, height / 576, 0, 0); g.textBaseline = 'alphabetic';
  g.fillStyle = B.paper; g.fillRect(0, 0, 1024, 576);
  const placed = t > CLICKED + 0.35;
  if (!placed) {
    sold.forEach((d, i) => {
      const x = LEFT + (i % 4) * STEP, y = TOP + Math.floor(i / 4) * TALL - scroll, pic = picture(d.id), n = late.findIndex((l) => l.def === d), press = n >= 0 && Math.abs(t - ADDS[n] - 0.06) < 0.09;
      if (y > 576 || y < -TALL) return;
      box(x, y, WIDE, 122, 6, B.mint);
      if (pic) g.drawImage(pic, x + WIDE / 2 - 55, y + 6, 110, 110);
      text(d.name, x, y + 144, 15, B.ink, true);
      const { stars, votes } = rating(d.id);
      for (let s = 0; s < 5; s++) { g.fillStyle = s + 0.5 < stars ? '#d9940b' : '#c9d3d1'; g.beginPath(); for (let k = 0; k < 10; k++) { const a = (k * Math.PI) / 5 - Math.PI / 2, r = k % 2 ? 2.7 : 6.2; g.lineTo(x + 7 + s * 14 + Math.cos(a) * r, y + 157 + Math.sin(a) * r); } g.fill(); }
      text(votes.toLocaleString('en-US'), x + 76, y + 162, 13, B.quiet);
      text(`$${d.price}`, x, y + 211, 19, B.ink, true);
      const no = locked(d);
      box(x + (no ? 60 : 71), y + 189, no ? 112 : 101, 30, 4, no ? B.teal : press ? '#a51c4c' : B.pink); text(no ? 'Needs trailer' : 'Add to cart', x + (no ? 116 : 121), y + 209, 15, '#fff', true, 'center');
    });
    g.fillStyle = '#fff'; g.fillRect(CART, 92, 252, 484); g.fillStyle = '#cfdad8'; g.fillRect(CART, 92, 1, 484);
    text('Your cart', CART + 16, 123, 18, B.ink, true);
    const cart = [...early, ...late.filter((_, i) => t > ADDS[i] + 0.1)];
    cart.forEach((l, i) => { const y = 154 + i * 56; text(l.def.name, CART + 16, y, 15, B.ink); text(`$${l.def.price! * l.count}`, 1008, y, 15, B.ink, true, 'right'); text(`${l.count} in cart`, CART + 16, y + 21, 14, B.quiet); g.fillStyle = '#cfdad8'; g.fillRect(CART + 16, y + 33, 220, 1); });
    text('Total', CART + 16, 502, 19, B.ink, true); text(`$${cart.reduce((s, l) => s + l.def.price! * l.count, 0)}`, 1008, 502, 19, B.ink, true, 'right');
    box(CART + 16, 516, 220, 42, 5, Math.abs(t - CLICKED - 0.06) < 0.12 ? '#a51c4c' : B.pink); text('Check out', CART + 126, 543, 17, '#fff', true, 'center');
  } else {
    text('Order placed', 512, 318, 34, B.ink, true, 'center'); text('It will be on your doorstep when you wake up.', 512, 350, 18, B.quiet, false, 'center');
  }
  g.fillStyle = B.teal; g.fillRect(0, 0, 1024, 54);
  g.lineCap = 'round'; g.lineWidth = 3; g.strokeStyle = '#ff7aa5'; g.beginPath(); g.moveTo(20, 39); g.bezierCurveTo(22, 25, 29, 19, 38, 21); g.stroke();
  g.save(); g.translate(44, 23); g.rotate(0.33); g.fillStyle = '#fff'; g.fillRect(-5.3, -5.3, 10.6, 10.6); g.fillStyle = B.pink; g.fillRect(-1.8, -5.3, 3.6, 3.6); g.restore();
  text(B.name, 61, 36, 25, '#fff', true);
  box(198, 10, 690, 34, 4, '#fff'); text('Search for something to drop', 210, 32, 15, B.quiet);
  text('Overnight', 1006, 33, 15, '#fff', false, 'right');
  if (!placed) {
    g.fillStyle = B.deep; g.fillRect(0, 54, 1024, 38); g.fillStyle = B.paper; g.fillRect(12, 54, 98, 38); text('Everything', 61, 78, 15, B.ink, true, 'center');
    let x = 124; for (const [, s] of shelves(sold)) { text(s, x, 78, 15, '#fff'); x += g.measureText(s).width + 27; }
  }
  const [px, py] = pointer(t, spots);
  g.translate(px, py); g.beginPath(); for (const [a, b] of [[0, 0], [0, 19], [4.5, 15], [7.5, 22], [10.5, 20.7], [7.6, 14], [13.5, 14]]) g.lineTo(a, b); g.closePath();
  g.fillStyle = '#fff'; g.fill(); g.lineWidth = 1.3; g.strokeStyle = '#111'; g.stroke();
  g.restore();
  return { x: px / 1024, y: py / 576, press: CLICKS.some((c) => Math.abs(t - c) < 0.09) };
}
