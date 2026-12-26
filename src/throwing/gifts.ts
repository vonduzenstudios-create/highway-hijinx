import { BufferAttribute, BufferGeometry, ConeGeometry, CylinderGeometry, ExtrudeGeometry, Group, Shape, ShapeGeometry, SphereGeometry, Vector2 as Vec2, type Object3D } from 'three';
import { skinOf, statue } from '../round/figure';
import { box, concrete, gloss, group, label, lathe, mesh, once, paint, std, steel, tube, weld } from './models';

/** The look of what only his viewers send him. No shop has these. */

const piece = (kg: number, ...o: Object3D[]) => { const g = group(...o); g.userData.whole = true; g.userData.kg = kg; return g; };
const brown = once(() => std(0xa07748, 0.9));

/** Height of the cardboard man, and half his width with the paper left round him. */
const TALL = 1.8, HALF = 0.42;
/** One side of his outline, from the ground up: metres out from the middle, and up. */
const EDGE: [number, number][] = [[0.27, 0], [0.27, 0.1], [0.235, 0.16], [0.22, 0.55], [0.235, 0.84], [0.3, 0.92], [0.355, 1.1], [0.33, 1.34], [0.27, 1.46], [0.16, 1.52], [0.165, 1.66], [0.12, 1.77], [0.04, TALL]];
/** Him, life size, the way somebody who draws a lot of comics sees him. */
const standee = () => paint(420, 900, (g) => {
  const k = 500, X = (x: number) => 210 + x * k, Y = (y: number) => 900 - y * k;
  const blob = (color: string, pts: [number, number][], line = 7) => { g.beginPath(); pts.forEach(([x, y], i) => (i ? g.lineTo(X(x), Y(y)) : g.moveTo(X(x), Y(y)))); g.closePath(); g.fillStyle = color; g.fill(); if (line) { g.lineWidth = line; g.strokeStyle = '#16120f'; g.lineJoin = 'round'; g.stroke(); } };
  const oval = (color: string, x: number, y: number, a: number, b: number, line = 7, turn = 0) => { g.beginPath(); g.ellipse(X(x), Y(y), a * k, b * k, turn, 0, 7); g.fillStyle = color; g.fill(); if (line) { g.lineWidth = line; g.strokeStyle = '#16120f'; g.stroke(); } };
  g.fillStyle = '#f6f2e8'; g.fillRect(0, 0, 420, 900);
  // Shoes and jeans.
  for (const s of [-1, 1]) { oval('#1b1c20', s * 0.115, 0.075, 0.09, 0.045); blob('#2f4a78', [[s * 0.02, 0.8], [s * 0.19, 0.84], [s * 0.17, 0.42], [s * 0.165, 0.1], [s * 0.05, 0.1], [s * 0.035, 0.45]]); }
  // Hoodie, one arm at his side, the other with a thumb up.
  blob('#a51d1a', [[-0.2, 0.82], [0.2, 0.82], [0.2, 1.38], [0.1, 1.48], [-0.1, 1.48], [-0.2, 1.38]]);
  blob('#a51d1a', [[-0.17, 1.42], [-0.28, 1.3], [-0.31, 1.08], [-0.27, 0.92], [-0.2, 0.94], [-0.205, 1.12]]); oval('#b77a55', -0.245, 0.895, 0.045, 0.05);
  blob('#a51d1a', [[0.17, 1.42], [0.275, 1.27], [0.3, 1.12], [0.16, 1.12], [0.14, 1.2], [0.18, 1.24]]); oval('#b77a55', 0.16, 1.16, 0.055, 0.05); blob('#b77a55', [[0.135, 1.18], [0.13, 1.28], [0.165, 1.285], [0.18, 1.19]]);
  g.strokeStyle = '#6d100f'; g.lineWidth = 6; g.beginPath(); g.moveTo(X(-0.13), Y(0.95)); g.lineTo(X(-0.09), Y(1.07)); g.lineTo(X(0.09), Y(1.07)); g.lineTo(X(0.13), Y(0.95)); g.stroke();
  // Hood, cap, eyes and mask.
  oval('#8a1715', 0, 1.6, 0.13, 0.155); oval('#b77a55', 0, 1.595, 0.09, 0.115, 5); blob('#17191e', [[-0.09, 1.62], [0.09, 1.62], [0.075, 1.52], [0, 1.455], [-0.075, 1.52]], 5); blob('#17191e', [[-0.09, 1.66], [-0.07, 1.71], [0.07, 1.71], [0.09, 1.66], [0.1, 1.645], [-0.1, 1.645]], 5);
  for (const s of [-1, 1]) { oval('#fff', s * 0.037, 1.633, 0.02, 0.012, 3); oval('#111', s * 0.034, 1.633, 0.007, 0.009, 0); }
  // Shine on the paper, and what it says at his feet.
  g.save(); g.translate(210, 852); g.rotate(-0.02); g.fillStyle = '#ffd23c'; g.fillRect(-140, -26, 280, 46); g.fillStyle = '#16120f'; g.textAlign = 'center'; g.font = '900 32px "Arial Black", Arial, sans-serif'; g.fillText('BIGGEST FAN', 0, 9, 260); g.restore();
});

/** A life-size cardboard cutout of himself. */
export function cutout(): Object3D {
  const s = new Shape(); EDGE.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y))); [...EDGE].reverse().forEach(([x, y]) => s.lineTo(-x, y)); s.closePath();
  const front = new ShapeGeometry(s), p = front.attributes.position, uv = front.attributes.uv, map = standee();
  for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / (HALF * 2) + 0.5, p.getY(i) / TALL);
  const card = new ExtrudeGeometry(s, { depth: 0.008, bevelEnabled: false }).translate(0, 0, -0.008), foot = new ShapeGeometry(new Shape().moveTo(0, 0).lineTo(0, 0.7).lineTo(-0.3, 0).closePath()), fold = foot.clone().rotateY(Math.PI);
  const print = std(map ? 0xffffff : 0xa51d1a, 0.55, 0, { map, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 });
  // The strut that holds him up behind.
  const g = group(mesh(card, brown()), mesh(front, print, 0, 0, 0.0025), mesh(weld([foot.rotateY(-Math.PI / 2).translate(0.002, 0, -0.008), fold.rotateY(-Math.PI / 2).scale(1, 1, 1).translate(-0.002, 0, -0.308)]), brown()));
  for (const o of g.children) o.position.y -= TALL / 2;
  return g;
}

const duck = (() => {
  const make = once(() => {
    const body = new SphereGeometry(0.055, 11, 7), a = body.attributes.position;
    // Flat below, with the tail turned up.
    for (let i = 0; i < a.count; i++) { const y = a.getY(i), z = a.getZ(i); a.setXYZ(i, a.getX(i) * 0.86, Math.max(-0.032, y * 0.8) + Math.max(0, -z - 0.02) * 0.75, z * 1.15); }
    body.computeVertexNormals();
    return { yellow: weld([body, new SphereGeometry(0.036, 9, 7).translate(0, 0.062, 0.028)]), beak: new ConeGeometry(0.017, 0.032, 8).rotateX(Math.PI / 2).scale(1.25, 0.6, 1).translate(0, 0.056, 0.074), eyes: weld([-1, 1].map((s) => new SphereGeometry(0.0055, 6, 4).translate(s * 0.02, 0.073, 0.055))) };
  });
  const skin = once(() => gloss(0xffc60a, 0.3, 0.5)), orange = once(() => gloss(0xf0560c, 0.35, 0.4)), black = once(() => std(0x0a0a0a, 0.2));
  return () => { const { yellow, beak, eyes } = make(); return piece(0.09, mesh(yellow, skin()), mesh(beak, orange()), mesh(eyes, black())); };
})();

/** More rubber ducks than anybody asked for, in an open box. */
export function ducks(): Object3D {
  const g = new Group(), W = 0.56, H = 0.3, D = 0.4, side = (kg: number, w: number, h: number, d: number, x: number, y: number, z: number) => { const o = piece(kg, mesh(box(w, h, d, 0.002), card)); o.position.set(x, y, z); g.add(o); return o; };
  const map = label(512, 274, '#b58452', (c) => { c.fillStyle = 'rgba(60,30,8,.8)'; c.textAlign = 'center'; c.font = '700 74px "Comic Sans MS", "Marker Felt", cursive'; c.fillText('200 DUCKS', 256, 120); c.font = '700 44px "Comic Sans MS", "Marker Felt", cursive'; c.fillText('you know what to do', 256, 196); });
  const card = std(map ? 0xffffff : 0xb58452, 0.9, 0, { map });
  side(0.3, W, 0.006, D, 0, -H / 2, 0);
  for (const s of [-1, 1]) {
    side(0.25, W, H, 0.006, 0, 0, (s * D) / 2); side(0.2, 0.006, H, D, (s * W) / 2, 0, 0);
    const flap = side(0.1, W - 0.02, 0.005, 0.17, 0, H / 2 - 0.03, s * (D / 2 + 0.07)); flap.rotation.x = s * 0.8;
  }
  // Only those on top can be seen, and a layer under them that shows between them.
  let i = 0;
  for (const [y, nx, nz] of [[-0.06, 3, 3], [0.05, 5, 4], [0.15, 4, 3]] as const) for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) {
    const o = duck(), r = Math.sin(++i * 12.9) * 0.5; o.position.set(((a + 0.5) / nx - 0.5) * (W - 0.05) + r * 0.03, y + Math.sin(i * 7.7) * 0.012, ((b + 0.5) / nz - 0.5) * (D - 0.05) + Math.cos(i * 5.1) * 0.012);
    o.rotation.set(Math.sin(i * 3.1) * 0.4, i * 2.4, Math.cos(i * 4.3) * 0.4); g.add(o);
  }
  return g;
}

/** A bucket of home-made slime, filled to the brim. */
export function slime(): Object3D {
  const map = label(1024, 256, '#f4f1ea', (c) => {
    c.fillStyle = '#7a2bd0'; c.fillRect(0, 60, 1024, 136); c.textAlign = 'center'; c.fillStyle = '#b6ff2e'; c.font = '900 96px "Arial Black", Arial, sans-serif';
    for (const x of [256, 768]) c.fillText('SLIME', x, 162); c.fillStyle = '#3a3a3a'; c.font = '600 26px Arial, sans-serif'; for (const x of [256, 768]) c.fillText('made in my bathtub, do not eat', x, 228);
  });
  const goo = gloss(0x74e01a, 0.12, 1), top = new SphereGeometry(0.136, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.28, 1).translate(0, 0.155, 0);
  const drip = (a: number, l: number) => { const x = Math.cos(a), z = Math.sin(a); return tube([[x * 0.12, 0.17, z * 0.12], [x * 0.151, 0.168, z * 0.151], [x * 0.149, 0.16 - l * 0.6, z * 0.149], [x * 0.143, 0.16 - l, z * 0.143]], 0.011, 10); };
  return group(
    mesh(lathe([[0.112, -0.17], [0.142, 0.16]], 36), std(map ? 0xffffff : 0xf4f1ea, 0.45, 0, { map })), mesh(weld([lathe([[0, -0.17], [0.112, -0.17]], 36), lathe([[0.142, 0.15], [0.15, 0.152], [0.15, 0.17], [0.14, 0.172], [0.136, 0.15]], 36)]), std(0xf1eee6, 0.45)),
    mesh(weld([top, drip(0.7, 0.12), drip(1.15, 0.07), drip(2.6, 0.16), drip(4.0, 0.09), drip(5.4, 0.13)]), goo, 0, 0, 0, 'goo'),
    mesh(weld([tube([[-0.152, 0.15, 0], [-0.13, 0.27, 0.03], [0, 0.325, 0.045], [0.13, 0.27, 0.03], [0.152, 0.15, 0]], 0.0028, 28), new CylinderGeometry(0.012, 0.012, 0.09, 12).rotateZ(Math.PI / 2).translate(0, 0.325, 0.045)]), steel(), 0, 0, 0, 'handle'),
  );
}

/** Middle of the bust above the ground he would stand on. */
const BUST = 1.55;
/** Himself from the chest up, cast in concrete by someone with a garage and too much time. */
export function bust(): Object3D {
  const { pos, nor, idx } = skinOf(statue, [-0.24, 1.3, -0.22], [0.24, 1.88, 0.24], 0.017), g = new BufferGeometry(), uv = new Float32Array((pos.length / 3) * 2);
  for (let i = 0; i < uv.length; i += 2) { const j = (i / 2) * 3; uv[i] = (pos[j] + pos[j + 2]) * 2.5; uv[i + 1] = pos[j + 1] * 2.5; }
  g.setAttribute('position', new BufferAttribute(pos, 3)); g.setAttribute('normal', new BufferAttribute(nor, 3)); g.setAttribute('uv', new BufferAttribute(uv, 2)); g.setIndex(new BufferAttribute(idx, 1));
  const plate = label(256, 64, '#a5813a', (c) => { c.fillStyle = '#2a1d08'; c.textAlign = 'center'; c.font = '700 36px Georgia, serif'; c.fillText('OUR HERO', 128, 45); });
  return group(mesh(g.translate(0, -BUST, 0), concrete()), mesh(box(0.27, 0.09, 0.25, 0.01, 2), concrete(), 0, -0.285), mesh(new ExtrudeGeometry(new Shape().moveTo(-0.08, -0.02).lineTo(0.08, -0.02).lineTo(0.08, 0.02).lineTo(-0.08, 0.02), { depth: 0.004, bevelEnabled: false, UVGenerator: {
    generateTopUV: (_g, v, a, b, c) => [a, b, c].map((i) => new Vec2(v[i * 3] / 0.16 + 0.5, v[i * 3 + 1] / 0.04 + 0.5)), generateSideWallUV: () => [0, 1, 2, 3].map(() => new Vec2(0, 0)),
  } }), std(plate ? 0xffffff : 0xa5813a, 0.35, 0.8, { map: plate }), 0, -0.285, 0.125));
}
