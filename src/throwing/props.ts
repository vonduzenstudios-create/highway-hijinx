import {
  BoxGeometry, CapsuleGeometry, CylinderGeometry, DodecahedronGeometry, DoubleSide, Group, LatheGeometry, Matrix4, SphereGeometry, TorusGeometry, Vector2, Vector3, type BufferGeometry, type Object3D, type Texture,
} from 'three';
import { box, dark, gloss, group, label, lathe, mesh, once, paint, rod, std, steel, weld, zinc } from './models';

/** The look of the things that do more than fall: what they do is in tricks.ts, the numbers are in catalog.ts. */

/** Several meshes that stay together when the thing breaks up, and what they weigh. */
const piece = (kg: number, ...o: Object3D[]) => { const g = group(...o); g.userData.whole = true; g.userData.kg = kg; return g; };
const called = <T extends Object3D>(name: string, o: T): T => { o.name = name; return o; };
const at = <T extends Object3D>(o: T, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): T => { o.position.set(x, y, z); o.rotation.set(rx, ry, rz); return o; };
const place = (g: BufferGeometry, x: number, y: number, z: number) => g.translate(x, y, z);
/** A limb: a round bar whose thickness changes along the way, oval across. */
function limb(from: number[], to: number[], thick: number[], flat = 1): BufferGeometry {
  const a = new Vector3(...from), b = new Vector3(...to), l = a.distanceTo(b), n = thick.length - 1;
  const pts = [new Vector2(0.0001, -thick[0] * 0.7), new Vector2(thick[0] * 0.75, -thick[0] * 0.4), ...thick.map((r, i) => new Vector2(r, (i / n) * l)), new Vector2(thick[n] * 0.75, l + thick[n] * 0.4), new Vector2(0.0001, l + thick[n] * 0.7)];
  const g = new LatheGeometry(pts, 14).scale(1, 1, flat), y = b.sub(a).normalize(), x = new Vector3(1, 0, 0).addScaledVector(y, -y.x).normalize();
  return g.applyMatrix4(new Matrix4().makeBasis(x, y, x.clone().cross(y)).setPosition(a));
}
/** Dirt, scuffs and rust over a flat colour. */
const worn = (w: number, h: number, base: string, rust: number, draw?: (g: CanvasRenderingContext2D) => void) => paint(w, h, (g, r) => {
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  draw?.(g);
  for (let i = 0; i < 160; i++) { const v = r() < 0.6 ? 20 : 235; g.strokeStyle = `rgba(${v},${v},${v},${0.03 + r() * 0.14})`; g.lineWidth = 0.4 + r() * 2.2; const x = r() * w, y = r() * h; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 70, y + (r() - 0.5) * 34); g.stroke(); }
  for (let i = 0; i < rust; i++) { const x = r() * w, y = r() * h, s = 1 + r() * r() * 16; g.fillStyle = `rgba(${96 + r() * 45},${44 + r() * 22},18,${0.25 + r() * 0.5})`; g.beginPath(); g.ellipse(x, y, s, s * (0.5 + r()), 0, 0, 7); g.fill(); g.fillStyle = 'rgba(110,55,22,.10)'; g.fillRect(x - s * 0.4, y, s * 0.8, 10 + r() * 60); }
});

/** A 200 litre steel drum, three feet tall, with rolling hoops and two bungs. */
export const oilDrum = (): Object3D => drum(worn(1024, 512, '#1d4a86', 90, (g) => {
  g.fillStyle = '#e9e5d8'; g.fillRect(0, 196, 1024, 122);
  g.fillStyle = '#14181d'; g.font = '900 74px Arial, sans-serif'; for (const x of [36, 548]) { g.fillText('SLIPPO', x, 268); g.font = '28px Arial, sans-serif'; g.fillText('axle and hinge oil 200 L', x, 304); g.font = '900 74px Arial, sans-serif'; }
  g.fillStyle = 'rgba(8,7,5,.6)'; for (const x of [150, 410, 700]) { g.fillRect(x, 0, 7, 260); g.fillRect(x + 18, 0, 4, 150); }
}), 0x1d4a86, 0x1a4278, 0.35);

/** The same drum, for glue, with what has run down it over the years. */
export const glueDrum = (): Object3D => drum(worn(1024, 512, '#d9d4c4', 14, (g) => {
  g.fillStyle = '#c8321f'; g.fillRect(0, 186, 1024, 142);
  for (const x of [30, 542]) { g.fillStyle = '#fff6dc'; g.font = '900 86px Arial, sans-serif'; g.fillText('GRIPZILLA', x, 262, 440); g.font = '700 27px Arial, sans-serif'; g.fillText('industrial glue 200 L   bonds everything', x, 304, 440); }
  g.fillStyle = '#efe6c4'; for (const [x, w, h] of [[120, 26, 210], [170, 12, 330], [470, 34, 270], [530, 14, 150], [800, 22, 380], [838, 40, 190]]) { g.fillRect(x, 0, w, h); g.beginPath(); g.arc(x + w / 2, h, w * 0.72, 0, 7); g.fill(); }
}), 0xd9d4c4, 0xc9c3b0, 0.1);

function drum(map: Texture | null, wallColor: number, endColor: number, metal: number): Object3D {
  const R = 0.286, H = 0.43, wall: [number, number][] = [[R - 0.012, -H + 0.004], [R + 0.004, -H], [R + 0.004, -H + 0.02], [R, -H + 0.026]];
  for (const y of [-0.145, 0.145]) wall.push([R, y - 0.03], [R + 0.011, y - 0.012], [R + 0.013, y], [R + 0.011, y + 0.012], [R, y + 0.03]);
  wall.push([R, H - 0.026], [R + 0.004, H - 0.02], [R + 0.004, H], [R - 0.012, H - 0.004]);
  // Enough rows between the hoops to crumple.
  const rows = wall.flatMap((p, i) => { const q = wall[i + 1]; return q && q[1] - p[1] > 0.1 ? [0, 0.25, 0.5, 0.75].map((t) => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t] as [number, number]) : [p]; });
  const skin = std(map ? 0xffffff : wallColor, 0.46, metal, { map, side: DoubleSide }), end = std(endColor, 0.5, metal);
  // Going round the outline takes the picture up the wall by height, not by corner.
  const g = lathe(rows, 40), p = g.attributes.position; for (let i = 0; i < p.count; i++) g.attributes.uv.setY(i, (p.getY(i) + H) / (2 * H));
  return group(
    mesh(g, skin, 0, 0, 0, 'wall'),
    mesh(lathe([[0, H - 0.016], [R - 0.03, H - 0.016], [R - 0.012, H - 0.004]], 40), end, 0, 0, 0, 'lid'),
    mesh(new CylinderGeometry(R - 0.004, R - 0.004, 0.006, 40), end, 0, -H + 0.014),
    mesh(weld([place(new CylinderGeometry(0.032, 0.032, 0.018, 8), 0.19, H - 0.01, 0), place(new CylinderGeometry(0.02, 0.02, 0.018, 8), -0.19, H - 0.01, 0.02)]), zinc()),
  );
}

const slopTank = once(() => std(0x1c2024, 0.7));
/** A portable toilet: ribbed plastic walls, a translucent roof, and what is under the seat. */
export function portaPotty(): Object3D {
  const W = 1.08, H = 2.2, D = 1.08, T = 0.03, blue = std(0x1f6f9c, 0.52), white = gloss(0xe8ecee, 0.35, 0.4, { transparent: true, opacity: 0.93, side: DoubleSide }), inner = std(0xb9c4c8, 0.7), g = new Group();
  /** Wall with upright ribs, standing in x and y. */
  const wall = (w: number, h: number, n: number) => weld([box(w, h, T, 0.008, 3), ...Array.from({ length: n }, (_, i) => place(box((w / n) * 0.45, h * 0.86, 0.022, 0.008, 1), ((i + 0.5) / n - 0.5) * w * 0.94, 0, T / 2 + 0.006))]);
  const y = 0.02, back = at(piece(11, mesh(wall(W, H - 0.2, 6), blue)), 0, y, -D / 2, 0, Math.PI, 0);
  const left = at(piece(11, mesh(wall(D, H - 0.2, 6), blue)), W / 2, y, 0, 0, Math.PI / 2, 0), right = at(piece(11, mesh(wall(D, H - 0.2, 6), blue)), -W / 2, y, 0, 0, -Math.PI / 2, 0);
  const sign = label(512, 512, '#f2f4f5', (c) => {
    c.textAlign = 'center'; c.fillStyle = '#1f6f9c'; c.font = '900 92px Arial, sans-serif'; c.fillText('THRONE', 256, 130); c.fillText('ZONE', 256, 218);
    c.font = '34px Arial, sans-serif'; c.fillText('Your comfort. Our business.', 256, 280);
    c.beginPath(); c.arc(256, 350, 30, 0, 7); c.fill(); c.fillRect(214, 388, 84, 90);
  });
  const door = piece(13, mesh(box(0.78, H - 0.34, 0.034, 0.01, 3), std(0x2a86b8, 0.5)), mesh(box(0.42, 0.42, 0.008, 0.003, 2), std(sign ? 0xffffff : 0xf2f4f5, 0.5, 0, { map: sign }), 0, 0.4, 0.02), mesh(box(0.05, 0.16, 0.03, 0.01, 1), dark(), -0.32, 0.02, 0.026), mesh(new CylinderGeometry(0.022, 0.022, 0.012, 16).rotateX(Math.PI / 2), std(0xc22026, 0.4), -0.32, 0.16, 0.024));
  const frame = piece(9, mesh(weld([place(box(0.13, H - 0.2, 0.06, 0.012, 2), -0.475, 0, 0), place(box(0.13, H - 0.2, 0.06, 0.012, 2), 0.475, 0, 0), place(box(W, 0.12, 0.06, 0.012, 2), 0, H / 2 - 0.16, 0)]), blue));
  const lid = box(W + 0.08, 0.16, D + 0.08, 0.05, 5), p = lid.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) p.setY(i, p.getY(i) + 0.1 * Math.cos(Math.min(1, Math.abs(p.getX(i)) / 0.58) * 1.5));
  lid.computeVertexNormals();
  g.add(back, left, right, at(door, 0, -0.02, D / 2 + 0.01), at(frame, 0, y, D / 2));
  g.add(at(piece(7, mesh(lid, white)), 0, H / 2 - 0.05, 0), at(piece(16, mesh(box(W + 0.06, 0.1, D + 0.06, 0.02, 2), slopTank()), mesh(weld([place(box(0.12, 0.08, D + 0.1, 0.01, 1), -0.4, -0.07, 0), place(box(0.12, 0.08, D + 0.1, 0.01, 1), 0.4, -0.07, 0)]), dark())), 0, -H / 2 + 0.1, 0));
  const tank = piece(110, mesh(box(1, 0.42, 0.5, 0.03, 3), inner), mesh(new TorusGeometry(0.17, 0.028, 8, 28).rotateX(Math.PI / 2).scale(1, 0.6, 1.15), dark(), 0, 0.225), mesh(new CylinderGeometry(0.15, 0.15, 0.004, 24), std(0x0c3f63, 0.15), 0, 0.213));
  g.add(at(tank, 0, -H / 2 + 0.36, -0.26), at(piece(0.6, mesh(new CylinderGeometry(0.06, 0.06, 0.1, 18).rotateZ(Math.PI / 2), std(0xf4f3ee, 0.95))), 0.44, -0.2, -0.05));
  return g;
}

/** Offsets of the mannequin's model so that its weight sits where its spheres balance. */
const DUMMY_DOWN = 0.93;
/** A shop dummy, dressed. From above and at speed it is somebody. */
export function mannequin(): Object3D {
  const skin = gloss(0xc99a7c, 0.4, 0.35), shirt = std(0xc4291f, 0.9), jeans = std(0x2b3d5c, 0.92), shoe = std(0xe9e6df, 0.7), hair = std(0x23170f, 0.8), g = new Group();
  const torso = lathe([[0, 0.93], [0.15, 0.94], [0.165, 1.0], [0.145, 1.1], [0.15, 1.22], [0.18, 1.34], [0.175, 1.43], [0.11, 1.49], [0.06, 1.51], [0, 1.51]], 26).scale(1, 1, 0.66);
  g.add(piece(5, mesh(torso, shirt), mesh(lathe([[0, 0.84], [0.1, 0.85], [0.168, 0.9], [0.166, 1.0], [0, 1.0]], 24).scale(1.02, 1, 0.7), jeans), mesh(new CylinderGeometry(0.168, 0.168, 0.035, 24).scale(1, 1, 0.7), dark(), 0, 0.995), mesh(new CylinderGeometry(0.05, 0.058, 0.1, 16), skin, 0, 1.53)));
  g.add(piece(1.6, mesh(new SphereGeometry(0.1, 24, 18).scale(0.8, 1.15, 0.95), skin, 0, 1.68, 0.008), mesh(new SphereGeometry(0.104, 22, 14, 0, Math.PI * 2, 0, 1.55).scale(0.84, 1.14, 1).rotateX(-0.42), hair, 0, 1.69, -0.004), mesh(new CapsuleGeometry(0.011, 0.026, 4, 8), skin, 0, 1.67, 0.1)));
  for (const s of [-1, 1]) {
    // One arm raised as if to wave, the other a little out from the hip.
    const elbow = s > 0 ? [0.36, 1.4, 0.05] : [-0.3, 1.16, 0.02], hand = s > 0 ? [0.42, 1.65, 0.12] : [-0.36, 0.93, 0.14], tip = s > 0 ? [0.43, 1.79, 0.14] : [-0.38, 0.8, 0.18];
    g.add(piece(1.4, mesh(limb([s * 0.19, 1.4, 0], elbow, [0.068, 0.07, 0.062]), shirt), mesh(limb(elbow, hand, [0.04, 0.043, 0.028]), skin), mesh(limb(hand, tip, [0.026, 0.04, 0.022], 0.45), skin)));
    g.add(piece(2.4, mesh(limb([s * 0.095, 0.87, 0], [s * 0.115, 0.48, 0.015], [0.09, 0.088, 0.066]), jeans), mesh(limb([s * 0.115, 0.48, 0.015], [s * 0.125, 0.08, -0.01], [0.063, 0.066, 0.05]), jeans), mesh(new CapsuleGeometry(0.042, 0.16, 4, 12).rotateX(Math.PI / 2).scale(1, 0.85, 1), shoe, s * 0.125, 0.04, 0.045)));
  }
  for (const o of g.children) o.position.y -= DUMMY_DOWN;
  return g;
}

/** Nearly two metres of vinyl and air. */
export function beachBall(): Object3D {
  const colors = ['#e8332a', '#f7f4ec', '#f5c518', '#f7f4ec', '#1c75bc', '#f7f4ec'];
  const map = paint(768, 384, (g, r) => {
    colors.forEach((c, i) => { g.fillStyle = c; g.fillRect(i * 128, 0, 128, 384); });
    // Welded seams, with the puckers that run away from them.
    for (let i = 0; i < 6; i++) { g.fillStyle = 'rgba(0,0,0,.28)'; g.fillRect(i * 128 - 1.5, 0, 3, 384); for (let y = 6; y < 384; y += 5) { g.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,255,255'},${0.05 + r() * 0.09})`; g.fillRect(i * 128 - 10 - r() * 10, y, 20 + r() * 20, 1.4); } }
    g.fillStyle = '#f7f4ec'; g.fillRect(0, 0, 768, 16); g.fillRect(0, 368, 768, 16);
  });
  return group(mesh(new SphereGeometry(0.9, 40, 26), gloss(map ? 0xffffff : 0xe8332a, 0.22, 0.7, { map })), mesh(new CylinderGeometry(0.03, 0.035, 0.03, 12), std(0xf7f4ec, 0.4), 0, 0.905));
}

/** An upright piano, with everything in it that rings when it comes apart. */
export function piano(): Object3D {
  const W = 1.48, H = 1.2, black = gloss(0x0b0a0a, 0.12, 1), iron = std(0x9c7a35, 0.42, 0.8), wood = std(0x8a5c33, 0.75), felt = std(0x7c1c20, 0.95), ivory = gloss(0xf3efe2, 0.25, 0.7), g = new Group();
  const slab = (kg: number, w: number, h: number, d: number, x: number, y: number, z: number) => at(piece(kg, mesh(box(w, h, d, 0.008, 2), black)), x, y, z);
  for (const s of [-1, 1]) g.add(slab(14, 0.04, H, 0.36, s * (W / 2 - 0.02), 0, -0.1), slab(6, 0.06, 0.12, 0.26, s * (W / 2 - 0.03), 0.02, 0.15), slab(3, 0.05, 0.56, 0.05, s * (W / 2 - 0.05), -0.32, 0.25));
  g.add(called('lid', slab(9, W, 0.03, 0.4, 0, H / 2 + 0.01, -0.09)), called('front', slab(8, W - 0.09, 0.42, 0.022, 0, 0.34, 0.06)), slab(9, W - 0.09, 0.5, 0.022, 0, -0.31, 0.06), slab(12, W - 0.08, 0.08, 0.36, 0, -H / 2 + 0.04, -0.09), slab(13, W - 0.04, 0.05, 0.28, 0, -0.045, 0.15));
  // The iron frame with its strings, on the soundboard.
  const bars: BufferGeometry[] = [place(box(W - 0.12, 0.07, 0.03, 0.006, 1), 0, 0.5, 0), place(box(W - 0.12, 0.09, 0.03, 0.006, 1), 0, -0.48, 0)], wires: BufferGeometry[] = [];
  for (const x of [-0.66, -0.3, 0.12, 0.45, 0.66]) bars.push(place(box(0.045, 1, 0.035, 0.006, 1), x, 0, 0));
  for (let i = 0; i < 44; i++) { const x = -0.63 + (i / 43) * 1.26, bass = i < 14; wires.push(rod([x, 0.48, 0.022 + (bass ? 0.014 : 0)], [x + (bass ? 0.3 : -0.06), -0.45 + (bass ? 0 : 0.3 * (i / 43)), 0.022 + (bass ? 0.014 : 0)], bass ? 0.0028 : 0.0014)); }
  const pins = Array.from({ length: 44 }, (_, i) => place(new CylinderGeometry(0.0035, 0.0035, 0.03, 5).rotateX(Math.PI / 2), -0.63 + (i / 43) * 1.26, 0.5 + 0.018 * ((i % 3) - 1), 0.022));
  g.add(at(piece(200, mesh(weld(bars), iron), mesh(weld([...wires, ...pins]), steel()), mesh(box(W - 0.1, H - 0.12, 0.014, 0.004, 1), wood, 0, 0, -0.03)), 0, 0, -0.2));
  // Hammers on their rail.
  const heads = Array.from({ length: 40 }, (_, i) => [rod([-0.62 + i * 0.0318, 0, 0.02], [-0.62 + i * 0.0318, 0.12, -0.02], 0.0035), place(box(0.014, 0.022, 0.05, 0.004, 1), -0.62 + i * 0.0318, 0.13, -0.03)]);
  g.add(at(piece(5, mesh(weld([...heads.map((q) => q[0]), place(box(1.3, 0.03, 0.03, 0.004, 1), 0, 0, 0.02)]), wood), mesh(weld(heads.map((q) => q[1])), felt)), 0, 0.12, -0.07));
  // Keys, an octave to a piece: they scatter like teeth.
  const w = 0.0236, oct = w * 7;
  for (let o = 0; o < 8; o++) {
    const white: BufferGeometry[] = [], sharp: BufferGeometry[] = [];
    for (let k = 0; k < 7; k++) { white.push(place(new BoxGeometry(w - 0.0016, 0.02, 0.15), (k - 3) * w, 0, 0)); if (k !== 2 && k !== 6) sharp.push(place(new BoxGeometry(0.0125, 0.022, 0.095), (k - 2.5) * w, 0.014, -0.027)); }
    g.add(at(piece(0.7, mesh(weld(white), ivory), mesh(weld(sharp), dark())), (o - 3.5) * oct, 0.0, 0.2));
  }
  g.add(at(piece(0.8, mesh(weld([-0.1, 0, 0.1].map((x) => place(box(0.045, 0.014, 0.12, 0.005, 1), x, 0, 0))), std(0xc79a3c, 0.25, 0.95))), 0, -0.5, 0.12));
  return g;
}

/** Half length and half width of a spike strip, metres. */
export const STRIP = { long: 1.75, wide: 0.17 };
/** A police-style mat of hollow spikes on a rubber lattice. */
export function spikeStrip(): Object3D {
  const { long: L, wide: W } = STRIP, bars: BufferGeometry[] = [], spikes: BufferGeometry[] = [], n = 15, step = (2 * L) / n;
  for (let i = 0; i < n; i++) for (const s of [-1, 1]) {
    // Scissor links, folded out.
    const x = -L + (i + 0.5) * step, g = box(Math.hypot(step, 2 * W) * 0.98, 0.014, 0.032, 0.004, 1);
    bars.push(g.rotateY(s * Math.atan2(2 * W, step)).translate(x, s * 0.007, 0));
  }
  for (let i = 0; i <= n * 2; i++) for (const z of [-W * 0.86, 0, W * 0.86]) if (i % 2 || z) spikes.push(new CylinderGeometry(0.0005, 0.0055, 0.045, 7).translate(-L + 0.03 + (i / (n * 2)) * (2 * L - 0.06), 0.036, z));
  const bolts = Array.from({ length: n }, (_, i) => new CylinderGeometry(0.011, 0.011, 0.034, 8).translate(-L + (i + 0.5) * step, 0, 0));
  return group(mesh(weld(bars), std(0x18191b, 0.75)), mesh(weld([...spikes, ...bolts]), steel()), mesh(weld([-1, 1].map((s) => place(box(0.03, 0.03, 0.36, 0.008, 1), s * L, 0, 0))), gloss(0xe0a010, 0.4, 0.4)));
}

/** A tall steel cylinder of welding gas. The valve on top is what snaps. */
export function gasCylinder(): Object3D {
  const R = 0.1, map = worn(512, 768, '#7a2a24', 60, (g) => {
    g.fillStyle = '#d9d4c6'; g.fillRect(0, 60, 512, 150);
    g.fillStyle = '#17191c'; g.font = '900 46px Arial, sans-serif'; for (const x of [18, 274]) { g.fillText('PRESSURE', x, 380); g.fillText('200 BAR', x, 430); g.font = '24px Arial, sans-serif'; g.fillText('do not drop', x, 466); g.font = '900 46px Arial, sans-serif'; }
  });
  const g = lathe([[0, -0.56], [0.07, -0.56], [R, -0.53], ...[-0.3, -0.05, 0.2, 0.4].map((y) => [R, y] as [number, number]), [R * 0.94, 0.47], [R * 0.7, 0.53], [0.036, 0.56], [0.034, 0.6], [0, 0.6]], 28), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) g.attributes.uv.setY(i, (p.getY(i) + 0.56) / 1.16);
  return group(mesh(g, std(map ? 0xffffff : 0x7a2a24, 0.5, 0.3, { map })),
    mesh(weld([place(new CylinderGeometry(0.02, 0.024, 0.08, 12), 0, 0.63, 0), place(new CylinderGeometry(0.036, 0.036, 0.018, 10), 0, 0.68, 0), place(new CylinderGeometry(0.012, 0.012, 0.05, 8).rotateZ(Math.PI / 2), 0.03, 0.635, 0)]), std(0xb08a3c, 0.3, 0.9), 0, 0, 0, 'valve'));
}

/** A barbecue's propane tank. */
export function propaneTank(): Object3D {
  const R = 0.155, map = worn(512, 384, '#dcdcd6', 26, (g) => {
    g.fillStyle = '#c4231c'; g.fillRect(0, 150, 512, 74); g.fillStyle = '#fff'; g.font = '900 50px Arial, sans-serif'; for (const x of [14, 270]) g.fillText('PROPANE', x, 205);
  });
  const g = lathe([[0, -0.19], [0.08, -0.185], [0.135, -0.14], [R, -0.08], [R, -0.02], [R + 0.004, 0], [R, 0.02], [R, 0.07], [0.135, 0.13], [0.07, 0.165], [0, 0.17]], 30), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) g.attributes.uv.setY(i, (p.getY(i) + 0.19) / 0.36);
  const white = std(0xdcdcd6, 0.45, 0.25, { side: DoubleSide }), ring = new CylinderGeometry(0.105, 0.105, 0.09, 26, 1, true, 0.5, 5.2);
  return group(mesh(g, std(map ? 0xffffff : 0xdcdcd6, 0.42, 0.25, { map })), mesh(weld([place(ring, 0, 0.19, 0), place(new CylinderGeometry(0.1, 0.105, 0.05, 26, 1, true), 0, -0.2, 0), place(new TorusGeometry(0.105, 0.006, 6, 28, 5.2).rotateX(Math.PI / 2), 0, 0.235, 0)]), white),
    mesh(weld([place(new CylinderGeometry(0.018, 0.022, 0.05, 10), 0, 0.19, 0), place(new CylinderGeometry(0.03, 0.03, 0.014, 10), 0, 0.225, 0)]), std(0xb08a3c, 0.3, 0.9), 0, 0, 0, 'valve'));
}

/** A crate of display rockets: cardboard tubes in a painted box. */
export function fireworks(): Object3D {
  const map = paint(768, 256, (g, r) => {
    g.fillStyle = '#b3141c'; g.fillRect(0, 0, 768, 256);
    for (let i = 0; i < 26; i++) { const x = r() * 768, y = r() * 256, s = 10 + r() * 34; g.strokeStyle = ['#ffd23c', '#ffffff', '#3fb6ff'][Math.floor(r() * 3)]; g.lineWidth = 2; for (let k = 0; k < 11; k++) { const a = (k / 11) * 6.283; g.beginPath(); g.moveTo(x + Math.cos(a) * s * 0.3, y + Math.sin(a) * s * 0.3); g.lineTo(x + Math.cos(a) * s, y + Math.sin(a) * s); g.stroke(); } }
    g.textAlign = 'center'; g.font = '900 78px Arial, sans-serif'; g.lineWidth = 10; g.strokeStyle = '#3a0508'; g.fillStyle = '#ffd23c'; g.strokeText('BIG DEREK', 384, 120); g.fillText('BIG DEREK', 384, 120);
    g.font = '900 40px Arial, sans-serif'; g.strokeText('48 SHOTS. STAND WAY BACK', 384, 190); g.fillStyle = '#fff'; g.fillText('48 SHOTS. STAND WAY BACK', 384, 190);
  });
  const side = std(map ? 0xffffff : 0xb3141c, 0.6, 0, { map }), tubes: BufferGeometry[] = [], caps: BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) for (let k = 0; k < 4; k++) { const x = (i - 2.5) * 0.082, z = (k - 1.5) * 0.078; tubes.push(new CylinderGeometry(0.034, 0.034, 0.07, 12).translate(x, 0.17, z)); caps.push(new CylinderGeometry(0.029, 0.029, 0.004, 10).translate(x, 0.206, z)); }
  return group(mesh(box(0.54, 0.32, 0.36, 0.008, 1), side), mesh(weld(tubes), std(0xd8b04a, 0.7)), mesh(weld(caps), std(0x2f5fae, 0.7)), mesh(weld([rod([0.2, 0.19, 0.17], [0.3, 0.27, 0.22], 0.004)]), std(0x4d7a3a, 0.8)));
}

/** A tin that pours out coloured smoke. */
export function smokeCanister(): Object3D {
  const R = 0.055, band = std(0xd86a1c, 0.5);
  return group(mesh(lathe([[0, -0.14], [R - 0.004, -0.14], [R, -0.135], [R, 0.125], [R - 0.006, 0.135], [0, 0.135]], 22), std(0x5b6151, 0.55, 0.3)), mesh(new CylinderGeometry(R + 0.001, R + 0.001, 0.05, 22, 1, true), band, 0, 0.05),
    mesh(weld([place(new CylinderGeometry(0.014, 0.018, 0.045, 10), 0, 0.155, 0), place(box(0.016, 0.1, 0.02, 0.004, 1), 0.03, 0.14, 0), place(new TorusGeometry(0.02, 0.0025, 5, 14), -0.03, 0.165, 0)]), zinc()));
}

/** A paper nest the size of a beach bucket, still on its branch, with the tenants at home. */
export function beehive(): Object3D {
  const map = paint(512, 512, (g, r) => {
    g.fillStyle = '#a58d66'; g.fillRect(0, 0, 512, 512);
    // Paper laid on in scallops, each a mouthful of a different tree.
    for (let y = 0; y < 34; y++) for (let x = 0; x < 15; x++) { const v = 0.75 + r() * 0.5; g.fillStyle = `rgb(${150 * v},${126 * v},${90 * v})`; g.strokeStyle = 'rgba(60,44,26,.5)'; g.lineWidth = 1.2; g.beginPath(); g.ellipse(x * 36 + (y % 2) * 18 + r() * 8, y * 16, 23, 13 + r() * 5, 0, 0, 3.3); g.fill(); g.stroke(); }
  });
  const g = lathe([[0, -0.24], [0.04, -0.235], [0.1, -0.2], [0.16, -0.12], [0.185, -0.02], [0.18, 0.08], [0.14, 0.17], [0.07, 0.23], [0, 0.245]], 26), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) { const a = Math.atan2(p.getZ(i), p.getX(i)), k = 1 + 0.035 * Math.sin(p.getY(i) * 60) + 0.03 * Math.sin(a * 3 + p.getY(i) * 9); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); }
  g.computeVertexNormals();
  const bees = Array.from({ length: 16 }, (_, i) => { const a = i * 2.4, y = -0.14 + (i % 7) * 0.045, q = 0.187 - Math.abs(y + 0.02) * 0.32; return new DodecahedronGeometry(0.0095).scale(1.5, 0.8, 0.8).rotateY(a * 3).translate(Math.cos(a) * q, y, Math.sin(a) * q); });
  return group(mesh(g, std(map ? 0xffffff : 0x9c8560, 0.95, 0, { map })), mesh(weld([rod([-0.24, 0.23, 0.02], [0.26, 0.265, -0.03], 0.016), rod([0.05, 0.25, 0], [0.16, 0.36, 0.05], 0.009)]), std(0x4a3826, 0.95)), mesh(new CylinderGeometry(0.03, 0.026, 0.01, 14), dark(), 0, -0.236), mesh(weld(bees), std(0xc98a12, 0.6)));
}

/** Half the height of the church bell without its crown, the radius of its lip, and how far its weight lies below the middle. */
export const BELL = { half: 0.29, lip: 0.37, low: 0.031 };
/** A bronze church bell with its crown, the lettering round its shoulder and the clapper. */
export function churchBell(): Object3D {
  const { half: H, lip: R } = BELL, bronze = std(0x5c4f33, 0.5, 0.8, { side: DoubleSide });
  // Outside from the crown down to the lip, then the inside back up: thick where the clapper strikes.
  const wall: [number, number][] = [[0, H], [0.12, H - 0.002], [0.175, H - 0.02], [0.196, H - 0.055], [0.203, H - 0.1], [0.208, H - 0.106], [0.208, H - 0.118], [0.205, H - 0.124], [0.21, H - 0.2], [0.215, H - 0.206], [0.215, H - 0.216], [0.213, H - 0.222],
    [0.226, H - 0.32], [0.25, H - 0.42], [0.283, H - 0.49], [0.29, H - 0.494], [0.293, H - 0.505], [0.325, H - 0.545], [R - 0.004, H - 0.572], [R, -H + 0.004], [R - 0.012, -H], [R - 0.045, -H + 0.022], [0.27, H - 0.49], [0.215, H - 0.38], [0.185, H - 0.2], [0.17, H - 0.07], [0.11, H - 0.045], [0, H - 0.045]];
  const loop = (x: number, z: number) => new TorusGeometry(0.045, 0.014, 7, 12, Math.PI).translate(0, 0, 0).rotateY(Math.atan2(x, z)).translate(x, H - 0.01, z);
  const band = label(1024, 64, '#6b5c3c', (c) => { c.fillStyle = '#2e2412'; c.font = '700 40px Georgia, serif'; c.textAlign = 'center'; c.fillText('VOCO  VIVOS  ·  EXCITO  AURIGAS  ·  MDCCLXXXIX', 512, 46, 980); });
  const g = group(
    mesh(lathe(wall, 40), bronze),
    mesh(lathe([[0.2095, H - 0.196], [0.2065, H - 0.13]], 40), std(band ? 0xffffff : 0x8a6635, 0.45, 0.8, { map: band })),
    mesh(weld([loop(0.045, 0), loop(-0.045, 0), loop(0, 0.045), loop(0, -0.045), new CylinderGeometry(0.03, 0.035, 0.07, 12).translate(0, H + 0.03, 0)]), bronze),
    mesh(weld([new CylinderGeometry(0.014, 0.018, 0.4, 8).translate(0, H - 0.25, 0), new SphereGeometry(0.052, 14, 10).translate(0, -H + 0.09, 0), new CylinderGeometry(0.02, 0.012, 0.08, 8).translate(0, -H + 0.02, 0)]), std(0x3a3632, 0.5, 0.8)),
  );
  g.position.y = BELL.low;
  return group(g);
}

/** Dots and a hem, seen from both sides: the bedsheet, folded and flying. */
export const linen = once(() => {
  const map = label(256, 256, '#f3f1ea', (c) => {
    for (let j = 0; j < 9; j++) for (let i = 0; i < 9; i++) { c.fillStyle = (i + j) % 2 ? '#7fa9cf' : '#e58aa0'; c.beginPath(); c.arc(16 + i * 28, 16 + j * 28, 6.5, 0, 7); c.fill(); }
    c.strokeStyle = '#d9d3c2'; c.lineWidth = 5; c.strokeRect(3, 3, 250, 250);
  });
  return std(map ? 0xffffff : 0xf3f1ea, 0.92, 0, { map, side: DoubleSide });
});

/** King size, folded by somebody who does not care. */
export function bedsheet(): Object3D {
  const folds = [0, 1, 2, 3, 4].map((i) => {
    const g = box(0.36 - 0.02 * (i % 2), 0.034, 0.27 + 0.014 * (i % 3), 0.015, 8), p = g.attributes.position, uv = g.attributes.uv;
    for (let k = 0; k < p.count; k++) { const x = p.getX(k), z = p.getZ(k); p.setY(k, p.getY(k) + 0.008 * Math.sin(x * 17 + i * 2) + 0.007 * Math.cos(z * 21 + i * 3)); uv.setXY(k, 0.5 + x * 0.4 + i * 0.03, 0.5 + z * 0.4); }
    return g.rotateY(0.07 * Math.sin(i * 2.6)).translate(0.008 * Math.cos(i * 3), -0.066 + i * 0.033, 0);
  });
  const g = weld(folds); g.computeVertexNormals();
  return group(mesh(g, linen(), 0, 0, 0, 'load'));
}
