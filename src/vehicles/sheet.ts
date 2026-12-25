import { CanvasTexture, SRGBColorSpace } from 'three';

/** Left, bottom, right, top in the sheet, 0..1. */
export type Rect = readonly [number, number, number, number];
const SIZE = 1024;
const rect = (x: number, y: number, w: number, h: number): Rect => [x / SIZE, 1 - (y + h) / SIZE, (x + w) / SIZE, 1 - y / SIZE];

/** Everything written or drawn on the dashboard, on one picture. The screen has its own: `gps.ts`. */
export const SHEET = { dials: rect(0, 0, 1024, 384), climate: rect(512, 384, 512, 128), windows: rect(520, 520, 100, 260) } as const;
/** Top speed on the dial, mph, and how far the needles swing from the middle, radians. `carMaterial.ts` turns them. */
export const DIAL = { mph: 140, swing: 2.2 };

const FONT = '"Helvetica Neue", Arial, "Liberation Sans", sans-serif';

function dial(g: CanvasRenderingContext2D, cx: number, cy: number, r: number, steps: number, each: number, label: (i: number) => string, red: number, words: string): void {
  const at = (t: number) => (t * 2 - 1) * DIAL.swing - Math.PI / 2, n = steps * each;
  const shade = g.createRadialGradient(cx, cy, r * 0.2, cx, cy, r * 1.1);
  shade.addColorStop(0, '#0b0d10'); shade.addColorStop(0.75, '#14181d'); shade.addColorStop(1, '#050607');
  g.fillStyle = shade; g.beginPath(); g.arc(cx, cy, r * 1.1, 0, 7); g.fill();
  g.strokeStyle = '#59636e'; g.lineWidth = 3; g.beginPath(); g.arc(cx, cy, r * 1.08, 0, 7); g.stroke();
  for (let i = 0; i <= n; i++) {
    const a = at(i / n), big = i % each === 0, r0 = r * (big ? 0.86 : 0.93);
    g.strokeStyle = i / n >= red ? '#ff3b28' : big ? '#f4f8ff' : '#9fb0c2'; g.lineWidth = big ? 5 : 2.5;
    g.beginPath(); g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); g.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r); g.stroke();
    if (!big) continue;
    g.fillStyle = i / n >= red ? '#ff5a48' : '#eef4ff'; g.font = `600 ${r * 0.17}px ${FONT}`;
    g.fillText(label(i / each), cx + Math.cos(a) * r * 0.69, cy + Math.sin(a) * r * 0.69);
  }
  g.fillStyle = '#93a4b6'; g.font = `500 ${r * 0.115}px ${FONT}`; g.fillText(words, cx, cy + r * 0.42);
}

/** A bar gauge with a letter at either end. */
function bar(g: CanvasRenderingContext2D, x: number, y: number, a: string, b: string, full: number): void {
  for (let i = 0; i < 8; i++) { g.fillStyle = i / 8 < full ? '#cfe2f5' : '#27303a'; g.fillRect(x - 60 + i * 15.5, y, 12, 9); }
  g.fillStyle = '#93a4b6'; g.font = `600 17px ${FONT}`; g.fillText(a, x - 76, y + 5); g.fillText(b, x + 78, y + 5);
}

let sheet: CanvasTexture | null = null;
export function dashSheet(): CanvasTexture {
  if (sheet) return sheet;
  const c = document.createElement('canvas'); c.width = c.height = SIZE;
  const g = c.getContext('2d')!;
  g.fillStyle = '#060708'; g.fillRect(0, 0, SIZE, SIZE);
  g.textAlign = 'center'; g.textBaseline = 'middle';
  dial(g, 256, 192, 158, 7, 4, (i) => String(i * 20), 2, 'mph');
  dial(g, 768, 192, 158, 7, 5, (i) => String(i), 0.86, 'x1000 rpm');
  // Between the dials: gear, distance, fuel and heat.
  g.fillStyle = '#eef4ff'; g.font = `700 64px ${FONT}`; g.fillText('D', 512, 132);
  g.fillStyle = '#93a4b6'; g.font = `500 21px ${FONT}`; g.fillText('48 217 mi', 512, 190);
  bar(g, 512, 236, 'E', 'F', 0.6); bar(g, 512, 272, 'C', 'H', 0.5);
  for (const [x, col] of [[482, '#2ecc5a'], [542, '#ffb020']] as const) { g.fillStyle = col; g.globalAlpha = 0.28; g.beginPath(); g.arc(x, 320, 8, 0, 7); g.fill(); g.globalAlpha = 1; }

  // Heating: buttons between two knobs, with the temperature over them.
  g.fillStyle = '#0a0b0d'; g.fillRect(512, 384, 512, 128);
  const words = ['A/C', 'AUTO', 'MAX', 'REAR', 'OFF'];
  words.forEach((w, i) => {
    const x = 620 + i * 60;
    g.fillStyle = '#1b1e22'; g.beginPath(); g.roundRect(x, 448, 54, 42, 6); g.fill();
    g.fillStyle = '#c4d0dc'; g.font = `600 15px ${FONT}`; g.fillText(w, x + 27, 466);
    g.fillStyle = i === 1 ? '#ffb347' : '#33383e'; g.fillRect(x + 17, 479, 20, 4);
  });
  g.fillStyle = '#ffce8a'; g.font = `600 27px ${FONT}`; g.fillText('70\u00b0', 660, 418); g.fillText('70\u00b0', 876, 418);
  g.fillStyle = '#c4d0dc'; for (let i = 0; i < 5; i++) { g.globalAlpha = i < 3 ? 1 : 0.25; g.fillRect(738 + i * 13, 426 - i * 4, 8, 6 + i * 4); } g.globalAlpha = 1;

  // Window switches, seen from above: two pairs and the lock.
  g.fillStyle = '#0c0d0f'; g.fillRect(516, 516, 108, 268);
  for (let i = 0; i < 2; i++) for (let k = 0; k < 2; k++) {
    const x = 528 + k * 46, y = 536 + i * 82, f = g.createLinearGradient(0, y, 0, y + 64);
    f.addColorStop(0, '#4a4f55'); f.addColorStop(0.3, '#24272b'); f.addColorStop(1, '#141618');
    g.fillStyle = f; g.beginPath(); g.roundRect(x, y, 38, 64, 7); g.fill();
    g.strokeStyle = '#d5dee7'; g.lineWidth = 2; g.strokeRect(x + 12, y + 34, 14, 10);
  }
  g.fillStyle = '#24272b'; g.beginPath(); g.roundRect(544, 706, 52, 46, 7); g.fill(); g.fillStyle = '#ffb347'; g.fillRect(560, 726, 20, 5);

  sheet = new CanvasTexture(c); sheet.colorSpace = SRGBColorSpace; sheet.anisotropy = 8;
  return sheet;
}
