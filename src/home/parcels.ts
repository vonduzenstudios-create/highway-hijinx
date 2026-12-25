import { BoxGeometry, CanvasTexture, Mesh, MeshStandardMaterial, SRGBColorSpace, Group, type BufferAttribute } from 'three';
import { mulberry } from '../core/context';
import { CATALOG } from '../throwing/catalog';

/** Something he ordered, and how many of it. */
export interface Bought { id: string; count: number }
/** How the shop prints its boxes. */
export interface Brand { name: string; slogan: string; dark: string; accent: string }
export interface Box { w: number; h: number; d: number }

/** Most boxes on the doorstep. What does not fit came in the same box as something else. */
const MOST = 9;

/** What came as it is, without a box: his trailer and what goes on it. */
export const unboxed = (id: string): boolean => id === 'trailer' || !!CATALOG.find((d) => d.id === id)?.bulky;

/** A box for each thing small enough for one, the biggest first. */
export function boxesFor(list: readonly Bought[], most = MOST): Box[] {
  const out: Box[] = [];
  for (const { id, count } of list) {
    if (unboxed(id)) continue;
    const def = CATALOG.find((d) => d.id === id), reach = [0, 1, 2].map((k) => Math.max(0.08, ...(def?.spheres ?? []).map((s) => Math.abs(s[k]) + s[3])));
    const [a, b, c] = reach.map((r) => Math.min(0.78, Math.max(0.2, r * 2 + 0.07))), flat = [a, b, c].sort((p, q) => q - p);
    // Lying on its biggest side.
    for (let i = 0; i < Math.min(count, 4); i++) out.push({ w: flat[0], h: flat[2], d: flat[1] });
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
  constructor(brand: Brand) {
    const m = (kind: 'front' | 'side' | 'top', seed: number) => new MeshStandardMaterial({ map: print(brand, kind, seed), roughness: 0.86 });
    const front = m('front', 3), side = m('side', 8), top = m('top', 5);
    this.mats = [side, side, top, top, front, front]; // the order of a box's faces: x, y, z
  }

  /** One box, its middle at 0, a little crushed by the journey. */
  box({ w, h, d }: Box, seed: number): Mesh {
    const g = new BoxGeometry(w, h, d, 8, 6, 8), p = g.attributes.position as BufferAttribute, r = mulberry(seed * 77 + 3), k = [r() * 6, r() * 6, r() * 6];
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i), u = (2 * x) / w, v = (2 * y) / h, t = (2 * z) / d;
      // Sides bulge a little, corners are knocked in.
      const out = 0.008 * Math.sin(u * 2 + k[0]) * Math.cos(v * 2 + k[1]) * Math.cos(t * 2 + k[2]), corner = Math.abs(u * v * t) > 0.98 ? 0.988 : 1;
      p.setXYZ(i, (x + u * out * (1 - v * v)) * corner, (y + v * out * (1 - u * u * 0.8)) * corner, (z + t * out * (1 - v * v)) * corner);
    }
    g.computeVertexNormals();
    const o = new Mesh(g, this.mats); o.castShadow = o.receiveShadow = true;
    return o;
  }

  /** Puts boxes into `into`, stacked on the given places. */
  stack(into: Group, boxes: readonly Box[], columns: readonly { x: number; z: number }[], seed = 5): Mesh[] {
    into.traverse((o) => { if (o instanceof Mesh) o.geometry.dispose(); }); into.clear();
    const at = pile(boxes, columns, seed);
    return boxes.map((b, i) => { const o = this.box(b, i + seed); o.position.set(at[i].x, at[i].y, at[i].z); o.rotation.y = at[i].turn; into.add(o); return o; });
  }
}
