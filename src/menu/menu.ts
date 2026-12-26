import './menu.css';
import { builtIn, cardName, type Level } from '../graphics/quality';
import { rateFor, type Settings } from './settings';

const LEVELS: [Level, string, string][] = [
  ['low', 'Low', 'Runs coolest. Best for laptops without a graphics card of their own.'],
  ['medium', 'Medium', 'Sharper, with softer shadows. Works a laptop harder.'],
  ['high', 'High', 'Everything on. Needs a real graphics card, and will heat up a weak laptop.'],
];
const WEATHER: [Settings['weather'], string][] = [
  ['any', 'Surprise me'], ['clear', 'Clear'], ['night', 'Night'], ['rain', 'Rain'], ['night-rain', 'Night rain'], ['hail', 'Hail'], ['snow', 'Light snow'], ['blizzard', 'Blizzard'],
];
const RATES: [number, string][] = [[30, '30 fps'], [60, '60 fps'], [0, 'No limit']];
const HELP: [string, string][] = [
  ['Left mouse', 'Hold to wind up, let go to throw. Five at a time'], ['Right mouse', 'Zoom'], ['Scroll', 'Pick what to throw'], ['W A S D', 'Walk the bridge'],
  ['F', 'Take a dare from chat'], ['Q', 'Slow motion'], ['E', 'Go to the replay'], ['B', 'Ride home before the police come'], ['L', 'In a chase: pull the plug on your livestream'], ['R', 'Start afresh'], ['Esc', 'Pause, and this menu'],
];

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', ...kids: (Node | string)[]): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag); if (cls) e.className = cls; e.append(...kids); return e;
};

/** The road sign the game opens with, and pauses to. */
export class Menu {
  /** False while the game runs. */
  open = true;
  onPlay?: () => void;
  onChange?: (s: Settings) => void;
  private readonly root = el('div');
  private readonly title = el('h1', '', 'Highway Hijinx');
  private readonly go = el('button', 'mn-go', 'Pouring the asphalt…');
  private readonly note = el('p', 'mn-note');
  private rates!: HTMLElement;
  /** What the big button says when it can be pressed. */
  private word = 'Play';

  /** `card` is what the graphics card calls itself. */
  constructor(public settings: Settings, card = '') {
    this.root.id = 'menu';
    this.go.type = 'button'; this.go.disabled = true;
    this.go.addEventListener('click', () => this.onPlay?.());
    this.note.setAttribute('aria-live', 'polite');
    this.rates = this.choice('Frame rate', 'fps', RATES, () => this.settings.fps, (fps) => this.change({ fps }));
    const levels = this.choice('Graphics', 'level', LEVELS, () => this.settings.level, (level) => this.change({ level, fps: rateFor(level) }));
    const weather = this.choice('Weather', 'weather', WEATHER, () => this.settings.weather, (w) => this.change({ weather: w }));
    const help = el('dl');
    for (const [k, v] of HELP) help.append(el('dt', '', k), el('dd', '', v));
    const sign = el('main', 'mn-sign', this.title, this.go, weather, levels, this.note, ...this.drawnBy(card), this.rates, this.tick('meter', 'Show frame rate while playing'), this.tick('chat', 'Show the livestream chat'), this.tick('aloud', 'Read donations aloud'), this.tick('free', 'Free play: throw anything, no shopping'), help);
    this.root.append(sign);
    document.body.append(this.root);
    document.body.classList.add('paused');
    this.show();

    // Nothing pressed in here may reach the game. The keys still work the buttons, which needs no listener.
    for (const t of ['keydown', 'pointerdown', 'pointermove', 'wheel'] as const) addEventListener(t, (e) => { if (this.open) e.stopImmediatePropagation(); }, { capture: true });
  }

  /** The game is loaded. */
  ready(): void { this.busy(false); this.go.focus({ preventScroll: true }); }

  /** Holds Play back while a new graphics level gets ready. */
  busy(on: boolean): void { this.go.disabled = on; this.go.textContent = on ? 'One moment…' : this.word; }

  fail(why: string): void { this.go.remove(); this.note.textContent = why; }

  pause(): void {
    this.open = true;
    this.title.textContent = 'Paused'; this.word = 'Resume'; this.busy(false);
    this.root.hidden = false; document.body.classList.add('paused');
    this.go.focus({ preventScroll: true });
  }

  close(): void { this.open = false; this.root.hidden = true; document.body.classList.remove('paused'); }

  private change(s: Partial<Settings>): void { this.settings = { ...this.settings, ...s }; this.show(); this.onChange?.(this.settings); }

  private show(): void {
    this.note.textContent = LEVELS.find(([l]) => l === this.settings.level)![2];
    for (const i of this.rates.querySelectorAll('input')) i.checked = i.value === String(this.settings.fps);
  }

  private tick(key: 'meter' | 'free' | 'chat' | 'aloud', text: string): HTMLElement {
    const i = el('input'); i.type = 'checkbox'; i.checked = this.settings[key];
    i.addEventListener('change', () => this.change({ [key]: i.checked }));
    return el('label', 'mn-tick', i, text);
  }

  /** Which chip draws the game. Only the player can hand it to another one. */
  private drawnBy(card: string): HTMLElement[] {
    const name = cardName(card);
    if (!name) return [];
    const line = el('p', '', `Graphics chip in use: ${name}`);
    if (!builtIn(card) || !/Windows/.test(navigator.userAgent)) return [el('div', 'mn-card', line)];
    return [el('div', 'mn-card', line, el('details', '',
      el('summary', '', 'This one is built into the processor. Got a faster card?'),
      el('p', '', 'Browsers on Windows often leave it idle, and a game cannot change that. You can: open Windows Settings, then System, Display, Graphics. Add your browser to the list, pick “High performance” in its options, and restart the browser.')))];
  }

  /** A row of choices, one of them picked. */
  private choice<T extends string | number>(name: string, key: string, list: [T, string, string?][], now: () => T, pick: (v: T) => void): HTMLElement {
    const row = el('div', list.length > 4 ? 'mn-row mn-many' : 'mn-row');
    for (const [v, text] of list) {
      const i = el('input'); i.type = 'radio'; i.name = key; i.value = String(v); i.checked = now() === v;
      i.addEventListener('change', () => pick(v));
      row.append(el('label', '', i, el('span', '', text)));
    }
    return el('fieldset', '', el('legend', '', name), row);
  }
}
