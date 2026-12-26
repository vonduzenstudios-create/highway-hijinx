import { CanvasTexture, SRGBColorSpace } from 'three';

/** His channel, as far as his room needs to know it. */
export interface Channel {
  name: string; followers: number; live: boolean;
  /** The last lines of his chat, the newest at the end. */
  recent: readonly { name: string; text: string; color: string }[];
  /** The night, while people pay to wake him: alarms so far, seconds since the last, how much of the night has gone, 0..1, and whether they leave him alone now. */
  sleep?: { readonly alarms: number; readonly since: number; readonly gone: number; readonly over: boolean } | null;
}

/** Until the channel itself is there, and before anybody has written. */
export const QUIET: Channel = {
  name: 'BridgeTooFar', followers: 14, live: false,
  recent: [
    { name: 'stuck_in_lane_2', text: 'when next stream', color: '#5ad1ff' }, { name: 'uncle_brake', text: 'is he asleep', color: '#ffb84d' }, { name: 'his_actual_mom', text: 'go to bed honey', color: '#ff7ab8' },
    { name: 'goose_baron', text: 'get something HEAVY', color: '#b6ff6a' }, { name: 'soup_enjoyer', text: 'watermelon!!', color: '#c79bff' }, { name: 'crumple_zone_carl', text: 'not my car this time pls', color: '#ffe066' },
  ],
};

const W = 360, H = 640, FONT = '"Segoe UI", "Helvetica Neue", Arial, sans-serif';
const short = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e4 ? `${Math.round(n / 1e3)}K` : n.toLocaleString('en-US'));

/** The second monitor: his chat, and how many follow him. Drawn anew only when a line comes in. */
export class ChatScreen {
  private readonly canvas = document.createElement('canvas');
  readonly map: CanvasTexture;
  private shown = '';

  constructor() { this.canvas.width = W; this.canvas.height = H; this.map = new CanvasTexture(this.canvas); this.map.colorSpace = SRGBColorSpace; this.map.anisotropy = 4; this.draw(QUIET, 9); }

  /** `lines` is how many of the last lines have come in by now. */
  draw(c: Channel, lines: number): void {
    const from = c.recent.length ? c : QUIET, list = from.recent.slice(-8).slice(0, Math.max(3, lines)), key = `${c.name} ${c.followers} ${c.live} ${list.map((l) => l.name + l.text).join()}`;
    if (key === this.shown) return;
    this.shown = key;
    const g = this.canvas.getContext('2d')!;
    g.fillStyle = '#121019'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#231d36'; g.fillRect(0, 0, W, 128);
    g.textBaseline = 'alphabetic'; g.textAlign = 'left'; g.fillStyle = '#fff'; g.font = `800 32px ${FONT}`; g.fillText(c.name, 18, 46, 220);
    g.fillStyle = c.live ? '#e0231c' : '#4a4460'; g.fillRect(W - 104, 20, 86, 32); g.fillStyle = '#fff'; g.font = `800 17px ${FONT}`; g.textAlign = 'center'; g.fillText(c.live ? 'LIVE' : 'OFFLINE', W - 61, 42);
    g.textAlign = 'left'; g.font = `800 40px ${FONT}`; g.fillStyle = '#b6ff6a'; const n = short(c.followers); g.fillText(n, 18, 104); const w = g.measureText(n).width; g.font = `600 21px ${FONT}`; g.fillStyle = '#c9c3dc'; g.fillText('followers', 28 + w, 104);
    // From the bottom up, so that the newest is always there.
    let y = H - 24;
    for (const l of [...list].reverse()) {
      g.font = `600 24px ${FONT}`;
      const rows: string[] = []; let row = '';
      for (const word of l.text.split(' ')) { if (row && g.measureText(`${row} ${word}`).width > W - 36) { rows.push(row); row = word; } else row = row ? `${row} ${word}` : word; }
      rows.push(row);
      const top = y - rows.length * 29 - 26;
      if (top < 138) break;
      g.font = `800 20px ${FONT}`; g.fillStyle = l.color; g.fillText(l.name, 18, top + 24, W - 36);
      g.font = `600 24px ${FONT}`; g.fillStyle = '#f0eef6'; rows.forEach((r, i) => g.fillText(r, 18, top + 52 + i * 29, W - 36));
      y = top - 10;
    }
    this.map.needsUpdate = true;
  }
}
