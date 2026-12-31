import './drive.css';

/** Speed, which keys do what for the first few seconds, and how the chase stands. */
export class DriveHud {
  private box = document.createElement('div');
  private number = document.createElement('strong');
  private help = document.createElement('div');
  private chase = document.createElement('div');
  private level = document.createElement('i');
  private words = document.createElement('span');
  private shown = -1;
  private timer = 0;

  constructor() {
    this.box.className = 'dr-speed'; this.help.className = 'dr-help'; this.chase.className = 'dr-chase';
    this.box.append(this.number, 'mph');
    this.chase.append(this.words, this.level);
    for (const [keys, what] of [['W A S D', 'drive'], ['Space', 'handbrake'], ['C', 'look back'], ['H', 'horn'], ['Click', 'throw'], ['E', 'hold to lean out']]) {
      const k = document.createElement('kbd'), p = document.createElement('span');
      k.textContent = keys; p.append(k, what); this.help.append(p);
    }
    document.body.append(this.box, this.help, this.chase);
  }

  show(on: boolean): void {
    this.box.classList.toggle('on', on); this.help.classList.toggle('on', on);
    if (!on) this.police(0, 0);
    clearTimeout(this.timer);
    if (on) this.timer = window.setTimeout(() => this.help.classList.remove('on'), 9000);
  }

  speed(v: number): void {
    const n = Math.round(Math.abs(v) * 2.237);
    if (n !== this.shown) this.number.textContent = String(this.shown = n);
  }

  /** Both 0..1: how near the police are to arresting him, and to losing him. A dead engine is said at once, or it looks like a fault of the game. */
  police(hold: number, lost: number, dead = false): void {
    const caught = hold > lost || dead, much = Math.max(hold, lost);
    this.chase.classList.toggle('on', much > 0.05 || dead);
    if (much <= 0.05 && !dead) return;
    const words = dead ? 'Engine wrecked!' : caught ? 'Get moving!' : 'Losing them';
    if (this.words.textContent !== words) { this.words.textContent = words; this.chase.classList.toggle('bad', caught); }
    this.level.style.transform = `scaleX(${much.toFixed(3)})`;
  }
}
