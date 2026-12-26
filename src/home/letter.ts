import './letter.css';
import type { Parcel } from '../core/events';
import { CATALOG } from '../throwing/catalog';

/** Most cards shown at once. */
const CARDS = 3;
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = ''): HTMLElementTagNameMap[K] => { const e = document.createElement(tag); e.textContent = text; return e; };

/** What came, in words: "Garden gnome", or "2 x Garden gnome". */
export const named = (p: Parcel): string => { const name = CATALOG.find((d) => d.id === p.id)?.name ?? p.id; return p.count > 1 ? `${p.count} x ${name}` : name; };

/** The cards that lay in the parcels: who sent what, and why. */
export class Letter {
  private readonly root = el('section');
  constructor() { this.root.className = 'fm-cards'; this.root.hidden = true; this.root.setAttribute('aria-label', 'Fan mail'); document.body.append(this.root); }

  show(mail: readonly Parcel[]): void {
    if (!mail.length) { this.hide(); return; }
    // Somebody with a long note is not worth hiding somebody else for: the last ones are only counted.
    const cards = mail.slice(0, CARDS).map((p) => { const a = el('article'), who = el('strong', p.from || 'Somebody'); a.append(who, ` sent you: ${named(p)}`); if (p.note) a.append(el('q', p.note)); return a; });
    this.root.replaceChildren(el('h2', 'Fan mail'), ...cards, ...(mail.length > CARDS ? [el('p', `and ${mail.length - CARDS} more`)] : []));
    this.root.hidden = false;
  }
  hide(): void { this.root.hidden = true; }
}
