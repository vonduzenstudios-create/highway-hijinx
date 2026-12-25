import { CanvasTexture, SRGBColorSpace } from 'three';

/** Left, bottom, right, top in the sheet, 0..1. */
export type Rect = readonly [number, number, number, number];
const SIZE = 1024;
const rect = (x: number, y: number, w: number, h: number): Rect => [x / SIZE, 1 - (y + h) / SIZE, (x + w) / SIZE, 1 - y / SIZE];

/** Everything written or drawn on the dashboard, on one picture. */
export const SHEET = { dials: rect(0, 0, 1024, 384), screen: rect(0, 384, 512, 296), climate: rect(512, 384, 512, 128), windows: rect(520, 520, 100, 260) } as const;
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

  // The screen: a map with the highway up the middle.
  g.save(); g.beginPath(); g.rect(0, 384, 512, 296); g.clip(); g.translate(0, 384);
  g.fillStyle = '#1b2530'; g.fillRect(0, 0, 512, 296);
  g.fillStyle = '#1d3227'; for (const [x, y, w, h] of [[-20, 30, 170, 90], [330, -10, 200, 110], [360, 180, 170, 130], [-10, 190, 120, 80]]) { g.beginPath(); g.roundRect(x, y, w, h, 26); g.fill(); }
  g.fillStyle = '#17324a'; g.beginPath(); g.moveTo(150, 0); g.bezierCurveTo(110, 90, 210, 150, 130, 296); g.lineTo(178, 296); g.bezierCurveTo(240, 150, 150, 90, 196, 0); g.fill();
  g.strokeStyle = '#3c4b5a'; g.lineWidth = 5;
  for (const [x0, y0, x1, y1] of [[0, 150, 512, 96], [0, 20, 300, 60], [60, 296, 110, 0], [420, 296, 380, 0], [230, 250, 512, 214]]) { g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); }
  const road = () => { g.beginPath(); g.moveTo(262, 296); g.bezierCurveTo(262, 210, 300, 160, 282, 96); g.bezierCurveTo(270, 50, 300, 20, 304, -10); g.stroke(); };
  g.lineCap = 'round'; g.strokeStyle = '#0e4fa8'; g.lineWidth = 25; road(); g.strokeStyle = '#3f9bff'; g.lineWidth = 17; road();
  g.fillStyle = '#fff'; g.beginPath(); g.moveTo(272, 172); g.lineTo(289, 212); g.lineTo(272, 203); g.lineTo(255, 212); g.fill();
  g.fillStyle = '#0c1218ee'; g.beginPath(); g.roundRect(14, 14, 168, 62, 10); g.fill(); g.fillRect(0, 254, 512, 42);
  g.fillStyle = '#fff'; g.font = `600 25px ${FONT}`; g.textAlign = 'left'; g.fillText('12 mi', 66, 36); g.font = `400 15px ${FONT}`; g.fillStyle = '#a9bacb'; g.fillText('Stay on 41 North', 66, 59);
  g.strokeStyle = '#fff'; g.lineWidth = 6; g.beginPath(); g.moveTo(40, 62); g.lineTo(40, 28); g.moveTo(29, 40); g.lineTo(40, 28); g.lineTo(51, 40); g.stroke();
  g.fillStyle = '#dbe6f1'; g.font = `500 18px ${FONT}`; g.fillText('3:42', 18, 276); g.textAlign = 'center'; g.fillText('Lake State Radio  98.5', 268, 276); g.textAlign = 'right'; g.fillText('72\u00b0', 494, 276);
  g.restore(); g.textAlign = 'center';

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
