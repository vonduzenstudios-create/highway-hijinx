import { BoxGeometry, CanvasTexture, Mesh, MeshStandardMaterial, SRGBColorSpace, Group, type BufferAttribute } from 'three';
import { mulberry } from '../core/context';
import { CATALOG } from '../throwing/catalog';

/** Something he ordered, and how many of it. */
export interface Bought {
  id: string; count: number;
  /** The viewer who sent it, if he did not order it himself. */
  from?: string;
}
/** How the shop prints its boxes. */
export interface Brand { name: string; slogan: string; dark: string; accent: string }
export interface Box {
  w: number; h: number; d: number;
  /** Wrapped by a viewer, and which way. */
  fan?: number;
}

/** Most boxes on the doorstep. What does not fit came in the same box as something else. */
const MOST = 9;

/** What came as it is, without a box: his trailer and what goes on it. */
export const unboxed = (id: string): boolean => id === 'trailer' || !!CATALOG.find((d) => d.id === id)?.bulky;

/** A box for each thing small enough for one, the biggest first. */
export function boxesFor(list: readonly Bought[], most = MOST): Box[] {
  const out: Box[] = [];
  for (const { id, count, from } of list) {
    if (unboxed(id)) continue;
    const def = CATALOG.find((d) => d.id === id), reach = [0, 1, 2].map((k) => Math.max(0.08, ...(def?.spheres ?? []).map((s) => Math.abs(s[k]) + s[3])));
    const [a, b, c] = reach.map((r) => Math.min(0.78, Math.max(0.2, r * 2 + 0.07))), flat = [a, b, c].sort((p, q) => q - p);
    // Lying on its biggest side.
    for (let i = 0; i < Math.min(count, 4); i++) out.push({ w: flat[0], h: flat[2], d: flat[1], ...(from !== undefined && { fan: (from.length + i) % WRAPS }) });
  }
  return out.sort((p, q) => q.w * q.d * q.h - p.w * p.d * p.h).slice(0, most);
}

/** Stacks boxes into columns side by side, low enough to look over. Returns where the middle of each belongs, floor at 0. */
export function pile(boxes: readonly Box[], columns: readonly { x: number; z: number }[], seed = 5): { x: number; y: number; z: number; turn: number }[] {
  const r = mulberry(seed), high = columns.map(() => 0);
  return boxes.map((b) => {
    const i = high.indexOf(Math.min(...high)), c = columns[i], y = high[i] + b.h / 2;
    high[i] += b.h + 0.001;
    return { x: c.x + (r() - 0.5) * 0.06, y, z: c.z + (r() - 0.5) * 0.06, turn: (r() - 0.5) * 0.5 };
  });
}

/** How many ways viewers have of wrapping things. */
export const WRAPS = 3;
/** Whatever was at hand: brown paper with felt pen, a used box covered in stickers, gift wrap from another occasion. */
function wrap(kind: number, face: 'front' | 'side' | 'top'): CanvasTexture {
  const S = 512, c = document.createElement('canvas'), r = mulberry(kind * 31 + face.length), g = c.getContext('2d')!; c.width = c.height = S;
  const pen = (text: string, x: number, y: number, size: number, color: string, turn = 0, most = S * 0.9) => { g.save(); g.translate(x, y); g.rotate(turn); g.fillStyle = color; g.font = `700 ${size}px "Comic Sans MS", "Marker Felt", "Segoe Print", cursive`; g.fillText(text, 0, 0, most); g.restore(); };
  const heart = (x: number, y: number, s: number, color: string) => { g.fillStyle = color; g.beginPath(); g.moveTo(x, y + s); g.bezierCurveTo(x - s * 1.6, y - s * 0.2, x - s * 0.7, y - s * 1.2, x, y - s * 0.35); g.bezierCurveTo(x + s * 0.7, y - s * 1.2, x + s * 1.6, y - s * 0.2, x, y + s); g.fill(); };
  const tape = (x: number, y: number, w: number, h: number, turn: number, color: string) => { g.save(); g.translate(x, y); g.rotate(turn); g.fillStyle = color; g.fillRect(-w / 2, -h / 2, w, h); g.fillStyle = 'rgba(255,255,255,.12)'; g.fillRect(-w / 2, -h * 0.35, w, h * 0.12); g.restore(); };
  g.fillStyle = ['#b9905f', '#e9e4d8', '#7436b5'][kind]; g.fillRect(0, 0, S, S); g.textAlign = 'center';
  if (kind === 2) for (let y = 0; y < 9; y++) for (let x = 0; x < 9; x++) { const px = x * 62 + (y % 2) * 31, py = y * 62; if ((x + y) % 3) { g.fillStyle = '#ffd23c'; g.beginPath(); for (let k = 0; k < 10; k++) { const a = (k * Math.PI) / 5 + x, q = k % 2 ? 6 : 14; g.lineTo(px + Math.cos(a) * q, py + Math.sin(a) * q); } g.fill(); } else heart(px, py, 13, '#ff7ab8'); }
  // Creases and grime from the journey.
  for (let i = 0; i < 260; i++) { g.strokeStyle = `rgba(${r() < 0.5 ? '40,24,10' : '255,250,235'},${0.03 + r() * 0.1})`; g.lineWidth = 0.6 + r() * 1.8; const x = r() * S, y = r() * S; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 150, y + (r() - 0.5) * 80); g.stroke(); }
  if (face === 'top') {
    tape(S / 2, S / 2, S * 1.2, 64, 0.03, kind === 1 ? '#c3a06a' : 'rgba(235,228,205,.75)'); tape(S * 0.4, S / 2, 70, S * 1.2, 0.05, kind === 1 ? '#b8b9bd' : 'rgba(235,228,205,.75)');
    g.fillStyle = '#fbfaf5'; g.fillRect(290, 40, 190, 118); pen('BRIDGETOOFAR', 385, 82, 25, '#1c2440', 0, 170); pen('27 Overpass Rd', 385, 116, 21, '#1c2440', 0, 170); pen('(red hoodie)', 385, 144, 18, '#1c2440', 0, 170);
    for (let i = 0; i < 5; i++) { g.fillStyle = ['#c94f4f', '#4f8ac9', '#5aa05a'][i % 3]; g.fillRect(36 + i * 40, 44 + (i % 2) * 6, 34, 42); g.strokeStyle = '#fff'; g.lineWidth = 3; g.strokeRect(36 + i * 40, 44 + (i % 2) * 6, 34, 42); }
  } else if (kind === 0) {
    if (face === 'front') { pen('OPEN ON STREAM', S / 2, 200, 58, '#1b1b1f', -0.05); pen('from your #1 fan', S / 2, 290, 42, '#b3211c', 0.03); heart(420, 380, 34, '#b3211c'); heart(120, 400, 22, '#b3211c'); }
    else { pen('NOT A BOMB', S / 2, 240, 66, '#1b1b1f', 0.06); pen('(ask me how I know)', S / 2, 320, 34, '#1b1b1f', 0.02); }
  } else if (kind === 1) {
    for (let i = 0; i < 11; i++) { const x = 60 + r() * 390, y = 60 + r() * 390, s = 34 + r() * 26; g.save(); g.translate(x, y); g.rotate((r() - 0.5) * 1.2); g.fillStyle = '#fff'; g.beginPath(); g.arc(0, 0, s + 5, 0, 7); g.fill(); g.fillStyle = ['#ff5a4a', '#22b8a8', '#ffc93c', '#8a3cff', '#1c75bc'][i % 5]; g.beginPath(); g.arc(0, 0, s, 0, 7); g.fill(); g.fillStyle = '#fff'; g.font = `900 ${s * 0.72}px Arial, sans-serif`; g.fillText(['LOL', 'YES', 'SEND', '27', 'GG'][i % 5], 0, s * 0.26, s * 1.8); g.restore(); }
    if (face === 'front') { g.fillStyle = '#d8261c'; g.fillRect(90, 200, 332, 96); pen('FRAGILE', S / 2, 270, 64, '#fff'); g.strokeStyle = '#111'; g.lineWidth = 10; g.beginPath(); g.moveTo(80, 262); g.lineTo(436, 236); g.stroke(); pen('not for long', S / 2, 350, 44, '#111', -0.05); }
  } else if (face === 'front') { g.fillStyle = '#fbfaf5'; g.fillRect(130, 170, 252, 150); pen('HAPPY', 256, 228, 44, '#7436b5'); pen('CRASHDAY', 256, 286, 44, '#7436b5', 0, 232); }
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 4;
  return t;
}

/** Cardboard with the shop's print, tape and a label. Two kinds of side and a top. */
function print(brand: Brand, kind: 'front' | 'side' | 'top', seed: number): CanvasTexture {
  const S = 512, c = document.createElement('canvas'), r = mulberry(seed); c.width = c.height = S;
  const g = c.getContext('2d')!;
  g.fillStyle = '#a87c4f'; g.fillRect(0, 0, S, S);
  // Flutes show through the paper, with the stains and scuffs of a van.
  for (let y = 0; y < S; y += 4) { g.fillStyle = `rgba(${r() < 0.5 ? '60,35,12' : '255,220,170'},${0.02 + r() * 0.05})`; g.fillRect(0, y, S, 2); }
  for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${r() < 0.6 ? '70,44,20' : '235,205,160'},${r() * 0.16})`; g.fillRect(r() * S, r() * S, 1 + r() * 7, 1 + r() * 2); }
  for (let i = 0; i < 7; i++) { const x = r() * S, y = r() * S, q = 20 + r() * 70, f = g.createRadialGradient(x, y, 0, x, y, q); f.addColorStop(0, 'rgba(60,38,18,.16)'); f.addColorStop(1, 'rgba(60,38,18,0)'); g.fillStyle = f; g.fillRect(x - q, y - q, 2 * q, 2 * q); }
  const edge = g.createLinearGradient(0, 0, 0, S); edge.addColorStop(0, 'rgba(255,225,180,.22)'); edge.addColorStop(0.03, 'rgba(0,0,0,0)'); edge.addColorStop(0.95, 'rgba(0,0,0,0)'); edge.addColorStop(1, 'rgba(40,24,8,.4)'); g.fillStyle = edge; g.fillRect(0, 0, S, S);
  const tape = (x: number, y: number, w: number, h: number, words: boolean) => {
    g.fillStyle = brand.dark; g.globalAlpha = 0.93; g.fillRect(x, y, w, h); g.globalAlpha = 1;
    g.fillStyle = 'rgba(255,255,255,.10)'; g.fillRect(x, y + h * 0.12, w, h * 0.1);
    if (words) { g.fillStyle = brand.accent; g.font = `800 ${h * 0.58}px "Barlow", Arial, sans-serif`; g.textBaseline = 'middle'; for (let q = x + 14; q < x + w; q += g.measureText(brand.name).width + 46) g.fillText(brand.name, q, y + h * 0.54); }
  };
  g.textAlign = 'left';
  if (kind === 'top') {
    g.fillStyle = 'rgba(45,26,8,.55)'; g.fillRect(0, S / 2 - 2, S, 4);
    tape(0, S / 2 - 34, S, 68, true);
    g.fillStyle = '#f2f0ea'; g.save(); g.translate(330, 60); g.rotate(0.05); g.fillRect(0, 0, 150, 104); g.fillStyle = '#1a1a1a';
    for (let x = 10; x < 138; x += 3 + r() * 5) g.fillRect(x, 54, 1 + r() * 3, 40); g.font = '700 15px Arial'; g.fillText('THE VILLAIN', 10, 22); g.font = '13px Arial'; g.fillText('27 Overpass Rd', 10, 40); g.restore();
  } else {
    if (kind === 'side') { g.save(); g.translate(S / 2 + 34, 0); g.rotate(Math.PI / 2); tape(0, 0, 110, 68, false); g.restore(); }
    g.fillStyle = brand.dark; g.textAlign = 'center'; g.textBaseline = 'alphabetic'; g.globalAlpha = 0.9;
    g.font = '900 96px "Barlow", Arial, sans-serif';
    if (kind === 'front') { g.fillText(brand.name, S / 2, 285, S * 0.84); g.fillStyle = brand.accent; g.fillRect(S * 0.12, 308, S * 0.76, 12); g.fillStyle = brand.dark; g.font = '600 32px "Barlow", Arial, sans-serif'; g.fillText(brand.slogan, S / 2, 362, S * 0.84); }
    else { g.font = '800 34px "Barlow", Arial, sans-serif'; for (const x of [130, 380]) { g.beginPath(); g.moveTo(x, 300); g.lineTo(x - 34, 344); g.lineTo(x - 13, 344); g.lineTo(x - 13, 400); g.lineTo(x + 13, 400); g.lineTo(x + 13, 344); g.lineTo(x + 34, 344); g.fill(); } g.fillText('THIS WAY UP', S / 2, 452); }
    g.globalAlpha = 1;
  }
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 4;
  return t;
}

/** Makes the boxes. */
export class Packing {
  private readonly mats: MeshStandardMaterial[];
  /** Those of viewers. */
  private readonly wraps: MeshStandardMaterial[][];
  constructor(brand: Brand) {
    const m = (kind: 'front' | 'side' | 'top', seed: number) => new MeshStandardMaterial({ map: print(brand, kind, seed), roughness: 0.86 });
    const front = m('front', 3), side = m('side', 8), top = m('top', 5);
    this.mats = [side, side, top, top, front, front]; // the order of a box's faces: x, y, z
    this.wraps = Array.from({ length: WRAPS }, (_, i) => { const [f, s, t] = (['front', 'side', 'top'] as const).map((k) => new MeshStandardMaterial({ map: wrap(i, k), roughness: i === 2 ? 0.45 : 0.85 })); return [s, s, t, t, f, f]; });
  }

  /** One box, its middle at 0, a little crushed by the journey. */
  box({ w, h, d, fan }: Box, seed: number): Mesh {
    const g = new BoxGeometry(w, h, d, 8, 6, 8), p = g.attributes.position as BufferAttribute, r = mulberry(seed * 77 + 3), k = [r() * 6, r() * 6, r() * 6];
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), u = (2 * x) / w, v = (2 * y) / h, t = (2 * z) / d;
      // Sides bulge a little, corners are knocked in.
      const out = 0.008 * Math.sin(u * 2 + k[0]) * Math.cos(v * 2 + k[1]) * Math.cos(t * 2 + k[2]), corner = Math.abs(u * v * t) > 0.98 ? 0.988 : 1;
      p.setXYZ(i, (x + u * out * (1 - v * v)) * corner, (y + v * out * (1 - u * u * 0.8)) * corner, (z + t * out * (1 - v * v)) * corner);
    }
    g.computeVertexNormals();
    const o = new Mesh(g, fan === undefined ? this.mats : this.wraps[fan]); o.castShadow = o.receiveShadow = true;
    return o;
  }

  /** Puts boxes into `into`, stacked on the given places. */
  stack(into: Group, boxes: readonly Box[], columns: readonly { x: number; z: number }[], seed = 5): Mesh[] {
    into.traverse((o) => { if (o instanceof Mesh) o.geometry.dispose(); }); into.clear();
    const at = pile(boxes, columns, seed);
    return boxes.map((b, i) => { const o = this.box(b, i + seed); o.position.set(at[i].x, at[i].y, at[i].z); o.rotation.y = at[i].turn; into.add(o); return o; });
  }
}
