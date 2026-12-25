import type { GameContext } from '../core/context';
import type { ItemDef } from './catalog';
import { photograph } from './photo';

const PX = 160;

/** The row of things to throw: a small photograph of each, the chosen one in the middle. */
export class Tray {
  private cells: HTMLButtonElement[];
  private row = document.createElement('div');
  private name = document.createElement('p');
  private shot = 0;
  private at = -1;

  constructor(private host: HTMLElement, private defs: ItemDef[], pick: (i: number) => void) {
    this.cells = this.defs.map((d, i) => {
      const b = document.createElement('button');
      b.type = 'button'; b.title = d.name; b.setAttribute('aria-label', d.name);
      b.addEventListener('click', () => pick(i));
      return b;
    });
    this.row.className = 'row'; this.row.append(...this.cells);
    host.replaceChildren(this.name, this.row);
    addEventListener('resize', () => this.centre());
  }

  select(i: number): void {
    const d = this.defs[i];
    this.at = i;
    this.name.textContent = `${d.name}, ${d.mass < 1 ? `${Math.round(d.mass * 1000)} g` : `${Math.round(d.mass)} kg`}`;
    this.cells.forEach((c, k) => { c.classList.toggle('on', k === i); c.setAttribute('aria-pressed', String(k === i)); });
    this.centre();
  }

  /** How many there are of each. What has run out leaves the row. */
  stock(left: number[]): void {
    this.cells.forEach((c, i) => { c.hidden = !left[i]; c.dataset.n = left[i] > 1 ? String(left[i]) : ''; });
    this.centre();
  }

  private centre(): void {
    const c = this.cells[this.at];
    if (c) this.row.style.transform = `translateX(${this.host.clientWidth / 2 - c.offsetLeft - c.offsetWidth / 2}px)`;
  }

  /** Photographs one more item. Call once a frame until it returns false. */
  paint(ctx: GameContext): boolean {
    const i = this.shot;
    if (i >= this.defs.length) return false;
    this.shot++;
    this.cells[i].append(photograph(ctx, this.defs[i], PX));
    return true;
  }
}
