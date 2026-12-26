import { CylinderGeometry, DoubleSide, PlaneGeometry, SphereGeometry, TorusGeometry, type BufferGeometry, type Material, type Object3D } from 'three';
import { box, dark, gloss, group, label, lathe, mesh, once, std, tube, weld, zinc } from './models';
import type { PelletKind } from './pellets';

/** The look of what holds dozens of small things, and of those things once they are loose. */

/** Shape and skin of one loose thing, its long side up. */
export interface Loose { shape: BufferGeometry; skin: Material }

const ball = once(() => new SphereGeometry(0.0214, 10, 7));
const cover = once(() => gloss(0xf4f3ec, 0.32, 0.6));
/** Pointed above, blunt below. */
const egg = once(() => { const g = new SphereGeometry(0.0225, 10, 8), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i); p.setY(i, y * (y > 0 ? 1.45 : 1.12)); } g.computeVertexNormals(); return g; });
const shellSkin = once(() => std(0xc98f63, 0.5));

/** The drink nobody asked for. */
const DRINK = 'ZLURP';
const tin = once(() => lathe([[0, -0.0585], [0.024, -0.0585], [0.027, -0.0605], [0.033, -0.052], [0.033, 0.05], [0.0275, 0.0595], [0.0265, 0.061], [0.025, 0.0575], [0, 0.0575]], 14));
const wrap = once(() => {
  const map = label(256, 128, '#c9ced2', (c) => {
    // Only the wall is printed. The ends stay bare metal: the picture runs up the outline from the middle of the base.
    c.fillStyle = '#e0187d'; c.fillRect(0, 34, 256, 62); c.fillStyle = '#ffe14a'; c.fillRect(0, 82, 256, 7);
    c.fillStyle = '#fff'; c.font = 'italic 900 33px Arial, sans-serif'; c.textAlign = 'center'; for (const x of [64, 192]) c.fillText(DRINK, x, 72);
  });
  return std(map ? 0xffffff : 0xe0187d, 0.3, 0.55, { map });
});
const sleeve = once(() => {
  const g = tin(), p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) { const wall = Math.hypot(p.getX(i), p.getZ(i)) > 0.0325; uv.setY(i, wall ? (p.getY(i) + 0.052) / 0.102 * 0.46 + 0.25 : 0.05); }
  return g;
});

/** Funny money: nothing on it is real except the greed. A little larger than life, so that it can be seen from the bridge. */
const note = once(() => {
  const g = new PlaneGeometry(0.1, 0.23, 1, 4).rotateY(Math.PI / 2), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setX(i, 0.016 * (p.getY(i) / 0.115) ** 2 - 0.004);
  g.computeVertexNormals(); return g;
});
const print = once(() => {
  const map = label(64, 128, '#b9cfa6', (c) => {
    c.translate(0, 128); c.rotate(-Math.PI / 2);
    c.strokeStyle = '#3f6b43'; c.lineWidth = 3; c.strokeRect(5, 5, 118, 54); c.lineWidth = 1; c.strokeRect(10, 10, 108, 44);
    c.fillStyle = '#7fa678'; c.beginPath(); c.ellipse(64, 32, 17, 20, 0, 0, 7); c.fill();
    // A goose in a wig looks out of the oval.
    c.fillStyle = '#f2f3e2'; c.fillRect(61, 26, 6, 22); c.beginPath(); c.ellipse(64, 24, 7, 6, 0, 0, 7); c.ellipse(64, 50, 12, 6, 0, 0, 7); c.fill(); c.fillStyle = '#d98a2b'; c.fillRect(70, 23, 7, 3); c.fillStyle = '#2f5234'; c.fillRect(65, 21, 2, 2);
    c.fillStyle = '#2f5234'; c.font = '900 17px Arial, sans-serif'; c.fillText('100', 13, 29); c.fillText('100', 85, 51);
  });
  return std(map ? 0xffffff : 0xb9cfa6, 0.85, 0, { map, side: DoubleSide });
});

export const LOOSE: Record<PelletKind, () => Loose> = {
  golf: () => ({ shape: ball(), skin: cover() }), egg: () => ({ shape: egg(), skin: shellSkin() }), can: () => ({ shape: sleeve(), skin: wrap() }),
  bill: () => ({ shape: note(), skin: print() }),
};

/** A bucket of balls from the driving range, heaped. */
export function golfBucket(): Object3D {
  const map = label(1024, 256, '#1d7a3c', (c) => {
    c.textAlign = 'center'; c.fillStyle = '#f6f4ea';
    for (const x of [171, 512, 853]) { c.font = '900 72px Arial, sans-serif'; c.fillText('RANGE', x, 96); c.fillText('BALLS', x, 160); c.font = '600 24px Arial, sans-serif'; c.fillText('property of the club', x, 198); }
  });
  const heap: BufferGeometry[] = [];
  // Rings of balls, fewer towards the top.
  for (const [n, r, y] of [[17, 0.122, 0.112], [12, 0.085, 0.13], [7, 0.047, 0.146], [1, 0, 0.158], [9, 0.066, 0.165], [3, 0.026, 0.186]]) for (let i = 0; i < n; i++) {
    const a = (i / n) * 6.283 + y * 40; heap.push(ball().clone().translate(Math.cos(a) * r, y + 0.004 * Math.sin(i * 7.3), Math.sin(a) * r));
  }
  return group(
    mesh(lathe([[0.112, -0.15], [0.146, 0.13]], 36), std(map ? 0xffffff : 0x1d7a3c, 0.5, 0, { map })),
    mesh(weld([lathe([[0, -0.15], [0.112, -0.15]], 36), lathe([[0.146, 0.12], [0.156, 0.122], [0.156, 0.134], [0.142, 0.134], [0.139, 0.12], [0.108, -0.142], [0, -0.142]], 36)]), std(0x17602f, 0.55)),
    mesh(weld(heap), cover(), 0, 0, 0, 'load'),
    mesh(weld([tube([[-0.156, 0.11, 0], [-0.135, 0.24, 0.03], [0, 0.295, 0.045], [0.135, 0.24, 0.03], [0.156, 0.11, 0]], 0.003, 28)]), zinc()),
  );
}

/** A holdall that does not quite close over what is in it. */
export function cashBag(): Object3D {
  const cloth = std(0x1b1d22, 0.92), strap = std(0x3a2d20, 0.8), body = new CylinderGeometry(0.15, 0.15, 0.6, 22, 12, false).rotateZ(Math.PI / 2), p = body.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), sag = 0.012 * Math.sin(x * 31 + z * 9) * Math.sin(y * 23 + 1);
    // Flat below, open along the top.
    p.setXYZ(i, x, Math.max(-0.12, y > 0.1 ? 0.1 + sag : y * 1.05 + sag), z * (1.05 + sag * 3));
  }
  body.computeVertexNormals();
  const wads: BufferGeometry[] = [], loose: BufferGeometry[] = [];
  for (let i = 0; i < 14; i++) wads.push(box(0.13, 0.03, 0.062, 0.004, 1).rotateY(Math.sin(i * 4.1) * 0.7).rotateZ(Math.sin(i * 2.3) * 0.3).translate(-0.22 + (i % 7) * 0.073, 0.115 + (i > 6 ? 0.026 : 0) + 0.008 * Math.sin(i * 3.7), 0.05 * Math.sin(i * 1.9)));
  for (let i = 0; i < 9; i++) loose.push(note().clone().rotateZ(1.1 + Math.sin(i * 2.7) * 0.6).rotateY(i * 2.1).translate(-0.22 + i * 0.055, 0.17 + 0.012 * Math.sin(i * 5), 0.06 * Math.cos(i * 2.2)));
  const handle = (z: number) => tube([[-0.13, -0.02, z * 1.02], [-0.12, 0.12, z], [-0.06, 0.25, z * 0.55], [0.06, 0.25, z * 0.55], [0.12, 0.12, z], [0.13, -0.02, z * 1.02]], 0.009, 26);
  const heap = group(mesh(weld(wads), std(0x9db88d, 0.85)), mesh(weld(loose), print())); heap.name = 'load';
  return group(mesh(body, cloth), mesh(weld([handle(0.155), handle(-0.155), ...[-0.13, 0.13].map((x) => new TorusGeometry(0.157, 0.012, 6, 28).scale(1, 0.8, 1).rotateY(Math.PI / 2).translate(x, 0, 0))]), strap), heap);
}

/** Two and a half dozen eggs on a tray of grey pulp. */
export function eggTray(): Object3D {
  const pulp = std(0x8f887c, 0.95), cups: BufferGeometry[] = [box(0.3, 0.012, 0.25, 0.005, 2).translate(0, 0.008, 0)], eggs: BufferGeometry[] = [];
  for (let a = 0; a < 6; a++) for (let b = 0; b < 5; b++) {
    const x = (a - 2.5) * 0.048, z = (b - 2) * 0.048, i = a * 5 + b;
    cups.push(new CylinderGeometry(0.0235, 0.015, 0.034, 8, 1, true).translate(x, -0.014, z), new CylinderGeometry(0.004, 0.011, 0.03, 5).translate(x + 0.024, 0.024, z + 0.024));
    eggs.push(egg().clone().rotateX(Math.sin(i * 5.1) * 0.12).rotateZ(Math.cos(i * 3.7) * 0.12).translate(x, 0.018, z));
  }
  return group(mesh(weld(cups), pulp), mesh(weld(eggs), shellSkin(), 0, 0, 0, 'load'));
}

/** Half sizes of the vending machine. */
export const VENDING = [0.47, 0.92, 0.4] as const;
/** A drinks machine off the wall of a rest stop, full. */
export function vendingMachine(): Object3D {
  const [W, H, D] = VENDING, body = std(0xb01766, 0.4, 0.15), front = label(512, 1024, '#e0187d', (c) => {
    const sky = c.createLinearGradient(0, 0, 0, 1024); sky.addColorStop(0, '#ff3d9a'); sky.addColorStop(1, '#8d0d52'); c.fillStyle = sky; c.fillRect(0, 0, 512, 1024);
    c.save(); c.translate(215, 480); c.rotate(-Math.PI / 2); c.textAlign = 'center'; c.fillStyle = '#ffe14a'; c.font = 'italic 900 205px Arial, sans-serif'; c.fillText(DRINK, 6, 66); c.fillStyle = '#fff'; c.fillText(DRINK, 0, 60);
    c.font = '600 42px Arial, sans-serif'; c.fillText('technically a beverage', 0, 126); c.restore();
    for (let i = 0; i < 26; i++) { c.fillStyle = 'rgba(255,255,255,.16)'; c.beginPath(); c.arc((i * 97) % 380, 1024 - ((i * 211) % 1000), 6 + (i * 13) % 26, 0, 7); c.fill(); }
    // Buttons, coin slot, and a note that has been there for years.
    c.fillStyle = '#26282c'; c.fillRect(402, 190, 84, 520);
    for (let i = 0; i < 6; i++) { c.fillStyle = i === 3 ? '#5a5d63' : '#f1eee4'; c.fillRect(412, 204 + i * 54, 64, 42); if (i !== 3) { c.fillStyle = '#e0187d'; c.fillRect(416, 216 + i * 54, 56, 18); } }
    c.fillStyle = '#c9ced2'; c.fillRect(420, 548, 48, 60); c.fillStyle = '#111'; c.fillRect(440, 560, 6, 34);
    c.save(); c.translate(444, 660); c.rotate(-0.07); c.fillStyle = '#fbf6c9'; c.fillRect(-40, -32, 80, 60); c.fillStyle = '#222'; c.textAlign = 'center'; c.font = '700 17px "Comic Sans MS", cursive'; c.fillText('KICK', 0, -8); c.fillText('HERE', 0, 14); c.restore();
  });
  // Behind the door: racks of cans, seen from the end.
  const racks = label(256, 512, '#15161a', (c) => {
    for (let y = 0; y < 13; y++) { c.fillStyle = '#3b3e45'; c.fillRect(0, y * 39 + 35, 256, 4); for (let x = 0; x < 7; x++) if ((x * 7 + y * 11) % 5) { const u = 19 + x * 36, w = y * 39 + 19; c.fillStyle = '#b8bdc2'; c.beginPath(); c.arc(u, w, 14, 0, 7); c.fill(); c.fillStyle = '#7f858b'; c.beginPath(); c.arc(u, w, 10, 0, 7); c.fill(); c.fillStyle = '#d5d9dc'; c.fillRect(u - 4, w - 2, 8, 4); } }
  });
  const glow = std(front ? 0xffffff : 0xe0187d, 0.22, 0, { map: front, emissive: 0xffffff, emissiveMap: front, emissiveIntensity: 0.25 });
  return group(
    mesh(box(W * 2, H * 2, D * 2 - 0.06, 0.02, 6), body, 0, 0, -0.03),
    mesh(weld([box(W * 2, 0.05, 0.05, 0.01, 1).translate(0, -H + 0.05, D - 0.03), ...[-1, 1].map((s) => box(0.09, 0.05, 0.6, 0.01, 1).translate(s * 0.36, -H - 0.01, 0)), box(0.6, 0.012, 0.012, 0.003, 1).translate(0, 0.3, -D - 0.005), box(0.6, 0.012, 0.012, 0.003, 1).translate(0, 0.2, -D - 0.005)]), dark()),
    mesh(box(W * 2 - 0.12, H * 2 - 0.24, 0.03, 0.005, 6), std(racks ? 0xffffff : 0x15161a, 0.6, 0.2, { map: racks }), 0, 0.03, D - 0.055),
    group2('door', mesh(box(W * 2 - 0.02, H * 2 - 0.12, 0.055, 0.012, 5), glow, 0, 0.03, D - 0.032), mesh(box(0.56, 0.17, 0.03, 0.012, 1), dark(), -0.08, -H + 0.23, D - 0.01), mesh(new TorusGeometry(0.018, 0.005, 6, 14), zinc(), W - 0.06, 0.02, D - 0.002)),
  );
}
const group2 = (name: string, ...o: Object3D[]) => { const g = group(...o); g.name = name; return g; };
