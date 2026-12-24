import './drive.css';

/** Speed, and which keys do what for the first few seconds. */
export class DriveHud {
  private box = document.createElement('div');
  private number = document.createElement('strong');
  private help = document.createElement('div');
  private shown = -1;
  private timer = 0;

  constructor() {
    this.box.className = 'dr-speed'; this.help.className = 'dr-help';
    this.box.append(this.number, 'km/h');
    for (const [keys, what] of [['W A S D', 'drive'], ['Space', 'handbrake'], ['C', 'look back'], ['H', 'horn']]) {
      const k = document.createElement('kbd'), p = document.createElement('span');
      k.textContent = keys; p.append(k, what); this.help.append(p);
    }
    document.body.append(this.box, this.help);
  }

  show(on: boolean): void {
    this.box.classList.toggle('on', on); this.help.classList.toggle('on', on);
    clearTimeout(this.timer);
    if (on) this.timer = window.setTimeout(() => this.help.classList.remove('on'), 9000);
  }

  speed(v: number): void {
    const n = Math.round(Math.abs(v) * 3.6);
    if (n !== this.shown) this.number.textContent = String(this.shown = n);
  }
}
