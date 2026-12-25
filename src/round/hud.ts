import './round.css';
import { THROWS, type Tally } from './rules';

const el = (cls: string) => { const d = document.createElement('div'); d.className = cls; return d; };
const many = (n: number, one: string, more = `${one}s`) => `${n} ${n === 1 ? one : more}`;

/** What the round shows on screen: throws left, a short line of help, the replay tag, the tally and the fade. */
export class RoundHud {
  private top = el('rd-top');
  private name = el('rd-name');
  private pips = el('rd-pips');
  private hint = el('rd-hint');
  private tally = el('rd-tally');
  private skip = el('rd-skip');
  private tag = el('rd-tag');
  private veil = el('rd-veil');

  constructor() {
    for (let i = 0; i < THROWS; i++) this.pips.append(document.createElement('i'));
    this.top.append(this.name, this.pips);
    this.pips.setAttribute('role', 'img');
    this.keys(false);
    document.body.append(this.top, this.hint, this.tally, this.skip, this.veil, this.tag);
  }

  /** What the odds are odds of: a chase, when the player gets to drive away from it. */
  risk: 'getting busted' | 'a police chase' = 'getting busted';

  /** Which round it is, and the odds of the police turning up at the end of it. */
  round(n: number, chance: number): void {
    const odds = document.createElement('span'); odds.textContent = `${Math.round(chance * 100)}% chance of ${this.risk}`;
    this.name.replaceChildren(`Round ${n}`, odds);
  }

  /** How the getaway ended. */
  verdict(busted: boolean, round: number, chance: number, next: number): void {
    const pc = (x: number) => `${Math.round(x * 100)}%`, big = document.createElement('strong'), small = document.createElement('span');
    big.textContent = busted ? 'Busted!' : 'Got away';
    small.textContent = busted ? `Caught on round ${round}, at a ${pc(chance)} chance of ${this.risk}` : `Chance of ${this.risk} next round: ${pc(next)}`;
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

  private keys(replay: boolean): void { this.skip.textContent = replay ? 'Space: next shot, Enter: skip replay' : 'Space to skip'; }

  /** The film at home: what the keys do, or nothing while the store is open. */
  home(on: boolean, shopping = false): void { if (on) this.skip.textContent = 'Space: next scene, Enter: straight to the bridge'; else this.keys(false); this.skip.style.display = shopping ? 'none' : ''; }

  /** Names the replay angle on screen, and which one of how many it is. Empty when there is no replay. */
  angle(name: string, n = 1, of = 1): void {
    this.tag.classList.toggle('on', !!name);
    this.keys(!!name);
    if (!name) return;
    const b = document.createElement('strong'); b.textContent = 'Replay';
    this.tag.replaceChildren(b, of > 1 ? `${name}, ${n} of ${of}` : name);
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
