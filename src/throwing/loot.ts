import { BoxGeometry, CapsuleGeometry, CylinderGeometry, Group, Mesh, SphereGeometry, TorusGeometry, type BufferGeometry, type Material, type Object3D } from 'three';
import { corners, type ItemDef } from './catalog';
import { box, dark, gloss, group, label, lathe, mesh, once, paint, rod, std, steel, tube, weld, zinc } from './models';

/** What people leave lying about in their cars. Thrown out of the window during the getaway, see window.ts. */

/** Several meshes that fly on as one thing when the wrapping goes. */
const whole = (kg: number, ...o: Object3D[]) => { const g = group(...o); g.userData.whole = true; g.userData.kg = kg; return g; };
const put = <T extends Object3D>(o: T, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0): T => { o.position.set(x, y, z); o.rotation.set(rx, ry, rz); return o; };

const bun = once(() => gloss(0xb8702c, 0.42, 0.35)), patty = once(() => std(0x35190e, 0.85)), cheese = once(() => gloss(0xf0a11c, 0.4, 0.3)), salad = once(() => std(0x5c9a2b, 0.7));
const sponge = once(() => std(0xd9a95c, 0.95)), cream = once(() => gloss(0xf6efe4, 0.5, 0.35)), icing = once(() => gloss(0xe76f98, 0.4, 0.5));
const kraft = () => std(0xffffff, 0.92);

/** A paper bag: creased sides, and a top that is rolled over (`open` 0) or gapes. */
function bag(w: number, h: number, d: number, map: ReturnType<typeof label>, color: number, open: number): Mesh {
  const g = box(w, h, d, 0.006, 11), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), t = y / h + 0.5, pinch = open ? 1 : 1 - 0.72 * Math.max(0, (t - 0.72) / 0.28);
    p.setXYZ(i, x * (1 + 0.03 * Math.sin(y * 40)) + Math.sin(y * 57 + z * 44) * 0.003, y + (t > 0.95 ? Math.sin(x * 38) * 0.004 : 0), z * pinch + Math.sin(x * 47 + y * 31) * 0.004 * (0.4 + t));
  }
  g.computeVertexNormals();
  const m = kraft(); if (map) m.map = map; else m.color.set(color);
  return mesh(g, m);
}

function burger(x: number, y: number, z: number, tilt: number): Object3D {
  const leaf = new CylinderGeometry(0.056, 0.058, 0.006, 26), p = leaf.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + Math.sin(Math.atan2(p.getZ(i), p.getX(i)) * 9) * 0.005);
  leaf.computeVertexNormals();
  return put(group(
    mesh(lathe([[0, -0.034], [0.045, -0.034], [0.052, -0.026], [0.05, -0.014], [0, -0.014]], 26), bun()),
    mesh(new CylinderGeometry(0.052, 0.052, 0.015, 26), patty(), 0, -0.006),
    mesh(box(0.092, 0.004, 0.092, 0.0018, 2), cheese(), 0, 0.004),
    mesh(leaf, salad(), 0, 0.009),
    mesh(lathe([[0, 0.013], [0.05, 0.013], [0.054, 0.022], [0.045, 0.04], [0.022, 0.05], [0, 0.052]], 26), bun()),
  ), x, y, z, tilt, 0, tilt * 0.6);
}

function burgers(): Object3D {
  const map = label(512, 640, '#c99a62', (g) => {
    g.fillStyle = '#b3201b'; g.beginPath(); g.arc(256, 300, 165, 0, 7); g.fill();
    g.fillStyle = '#ffd34d'; g.textAlign = 'center'; g.font = '900 104px Arial, sans-serif'; g.fillText('HONK', 256, 300);
    g.font = '700 58px Arial, sans-serif'; g.fillText('BURGER', 256, 366);
    g.fillStyle = 'rgba(80,45,15,.35)'; for (const [x, y, r] of [[120, 560, 46], [170, 590, 28], [400, 520, 34]]) { g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); } // grease
  });
  return group(bag(0.25, 0.32, 0.15, map, 0xc99a62, 0), burger(-0.045, -0.09, 0, 0.1), burger(0.05, -0.02, 0.01, -0.3));
}

function milkshake(): Object3D {
  const wrap = label(512, 256, '#f7f1ea', (g) => {
    for (let i = 0; i < 16; i += 2) { g.fillStyle = '#e8628c'; g.fillRect(i * 32, 0, 32, 256); }
    g.fillStyle = '#f7f1ea'; g.fillRect(0, 84, 512, 92); g.fillStyle = '#b8325f'; g.font = '900 62px Arial, sans-serif'; g.textAlign = 'center'; for (const x of [128, 384]) g.fillText('SHAKE', x, 152);
  });
  const lid = gloss(0xf4f7fa, 0.08, 1, { transparent: true, opacity: 0.45 });
  return group(
    mesh(new CylinderGeometry(0.05, 0.036, 0.17, 32).rotateY(Math.PI / 2), std(wrap ? 0xffffff : 0xe8628c, 0.55, 0, { map: wrap }), 0, -0.03),
    mesh(lathe([[0, 0.1], [0.016, 0.098], [0.034, 0.08], [0.046, 0.056], [0.046, 0.05], [0, 0.05]], 28), icing()),
    mesh(lathe([[0.012, 0.113], [0.034, 0.1], [0.05, 0.066], [0.053, 0.06], [0.053, 0.052], [0.049, 0.052]], 32), lid),
    mesh(rod([0.004, 0.04, 0], [0.022, 0.2, 0.006], 0.0045), gloss(0xd92b2b, 0.35, 0.5)),
  );
}

function pizza(): Object3D {
  const print = label(512, 512, '#e9dfcb', (g) => {
    g.strokeStyle = '#a8231d'; g.lineWidth = 12; g.strokeRect(28, 28, 456, 456);
    g.fillStyle = '#a8231d'; g.textAlign = 'center'; g.font = '900 74px Georgia, serif'; g.fillText('OVERPASS', 256, 226); g.font = '700 92px Georgia, serif'; g.fillText('PIZZA', 256, 318);
    g.font = '30px Georgia, serif'; g.fillText('hot, fast and falling', 256, 382);
  });
  const top = paint(512, 512, (g, r) => {
    g.fillStyle = '#d98a2b'; g.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 320; i++) { g.fillStyle = `rgba(${225 + r() * 30},${150 + r() * 70},${50 + r() * 60},.45)`; g.beginPath(); g.arc(r() * 512, r() * 512, 6 + r() * 24, 0, 7); g.fill(); }
    for (let i = 0; i < 60; i++) { g.fillStyle = 'rgba(160,40,15,.5)'; g.beginPath(); g.arc(r() * 512, r() * 512, 5 + r() * 14, 0, 7); g.fill(); }
    for (let i = 0; i < 17; i++) { const a = i * 2.4, d = 56 + (i / 17) * 135; g.fillStyle = '#8e1f16'; g.beginPath(); g.arc(256 + Math.cos(a) * d, 256 + Math.sin(a) * d, 25, 0, 7); g.fill(); g.fillStyle = 'rgba(210,80,50,.6)'; g.beginPath(); g.arc(252 + Math.cos(a) * d, 252 + Math.sin(a) * d, 15, 0, 7); g.fill(); }
  });
  const face = std(top ? 0xffffff : 0xd98a2b, 0.45, 0, { map: top }), card = std(0xcdb48c, 0.9), g = group(
    mesh(box(0.4, 0.004, 0.4, 0.0015, 3), card, 0, -0.022), mesh(box(0.4, 0.042, 0.004, 0.0015, 3), card, 0, 0, -0.198), mesh(box(0.4, 0.042, 0.004, 0.0015, 3), card, 0, 0, 0.198),
    mesh(box(0.004, 0.042, 0.392, 0.0015, 3), card, -0.198), mesh(box(0.004, 0.042, 0.392, 0.0015, 3), card, 0.198),
    mesh(box(0.404, 0.005, 0.404, 0.002, 4), std(print ? 0xffffff : 0xe9dfcb, 0.85, 0, { map: print }), 0, 0.022),
  );
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2, wedge = new CylinderGeometry(0.17, 0.17, 0.012, 8, 1, false, a, Math.PI / 3 - 0.03);
    g.add(whole(0.12, mesh(wedge, face, 0, -0.012), mesh(new TorusGeometry(0.168, 0.012, 8, 8, Math.PI / 3 - 0.03).rotateX(Math.PI / 2).rotateY(a - Math.PI / 6 - 0.03), bun(), 0, -0.008)));
  }
  return g;
}

function groceries(): Object3D {
  const map = label(512, 640, '#b98d58', (g) => { g.fillStyle = '#2d6a35'; g.textAlign = 'center'; g.font = '900 78px Arial, sans-serif'; g.fillText('FRESH', 256, 270); g.fillText('MART', 256, 350); g.fillRect(96, 380, 320, 10); });
  const milk = label(256, 512, '#f5f7f8', (g) => { g.fillStyle = '#2567b5'; g.fillRect(0, 300, 256, 212); g.font = '900 86px Arial, sans-serif'; g.textAlign = 'center'; g.fillText('MILK', 128, 220); });
  const cereal = label(256, 384, '#f2a516', (g) => { g.fillStyle = '#7a1d5e'; g.textAlign = 'center'; g.font = '900 60px Arial, sans-serif'; g.fillText('CRASH', 128, 100); g.fillText('POPS', 128, 164); g.fillStyle = '#fff2c4'; for (let i = 0; i < 22; i++) { g.beginPath(); g.arc(30 + (i * 53) % 200, 220 + (i * 37) % 140, 13, 0, 7); g.fill(); } });
  const loaf = new CapsuleGeometry(0.032, 0.36, 8, 18), p = loaf.attributes.position;
  for (let i = 0; i < p.count; i++) { const k = 1 - 0.1 * Math.max(0, Math.sin(p.getY(i) * 70 + p.getX(i) * 30)); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k); }
  loaf.computeVertexNormals();
  const orange = gloss(0xe8780f, 0.5, 0.3), g = group(
    bag(0.28, 0.36, 0.18, map, 0xb98d58, 1),
    put(mesh(loaf, bun()), -0.08, 0.12, -0.02, 0.05, 0, 0.16),
    put(mesh(box(0.085, 0.24, 0.085, 0.006, 3), std(milk ? 0xffffff : 0xf5f7f8, 0.5, 0, { map: milk })), 0.06, 0.12, 0.03, 0, 0.3, -0.06),
    put(mesh(box(0.15, 0.24, 0.05, 0.003, 3), std(cereal ? 0xffffff : 0xf2a516, 0.6, 0, { map: cereal })), 0.03, 0.13, -0.05, -0.05, 0, 0.04),
    put(mesh(weld(Array.from({ length: 7 }, (_, i) => new CapsuleGeometry(0.006, 0.16, 4, 8).rotateZ((i - 3) * 0.1).translate((i - 3) * 0.012, 0.09, (i % 3) * 0.01))), salad()), -0.02, 0.14, 0.05),
  );
  for (const [x, y, z] of [[-0.06, -0.1, 0.02], [0.02, -0.11, -0.03], [0.07, -0.09, 0.03]]) g.add(mesh(new SphereGeometry(0.038, 20, 14), orange, x, y, z));
  return g;
}

function cake(): Object3D {
  const ball = (r: number, y: number, n: number, size: number) => weld(Array.from({ length: n }, (_, i) => new SphereGeometry(size, 10, 8).translate(Math.cos((i / n) * 6.283) * r, y, Math.sin((i / n) * 6.283) * r)));
  const g = group(
    mesh(new CylinderGeometry(0.165, 0.165, 0.008, 40), std(0xc9a24a, 0.35, 0.7), 0, -0.104),
    mesh(lathe([[0, -0.1], [0.138, -0.1], [0.145, -0.094], [0.145, -0.016], [0.137, -0.006], [0, -0.006]], 44), cream()),
    mesh(lathe([[0, -0.006], [0.088, -0.006], [0.092, 0], [0.092, 0.062], [0.085, 0.07], [0, 0.07]], 36), cream()),
    mesh(weld([ball(0.143, -0.092, 26, 0.013), ball(0.13, -0.004, 22, 0.012), ball(0.09, 0.002, 18, 0.01), ball(0.078, 0.072, 14, 0.011)]), icing()),
    mesh(ball(0.045, 0.083, 5, 0.014), gloss(0xb0101c, 0.12, 1)),
  );
  for (let i = 0; i < 4; i++) { const a = i * 1.57 + 0.5; g.add(mesh(new CylinderGeometry(0.004, 0.004, 0.07, 8).translate(Math.cos(a) * 0.02, 0.105, Math.sin(a) * 0.02), std([0x3f8fd6, 0xe6c02e, 0x54b35a, 0xe06a3b][i], 0.5))); }
  return g;
}

const wrapping = (base: string, spots: string) => label(256, 256, base, (g) => {
  g.fillStyle = spots;
  for (let i = 0; i < 32; i++) { const x = (i % 4) * 64 + ((i >> 2) % 2) * 32 + 16, y = (i >> 2) * 32 + 16; g.beginPath(); for (let k = 0; k < 10; k++) { const a = k * 0.6283, r = k % 2 ? 4 : 10; g.lineTo(x + Math.sin(a) * r, y - Math.cos(a) * r); } g.fill(); }
});

/** A box in wrapping paper: six sides that part, a ribbon, a bow and what is inside. */
function present(w: number, h: number, d: number, paper: ReturnType<typeof label>, color: number, band: Material, ...inside: Object3D[]): Object3D {
  const m = gloss(paper ? 0xffffff : color, 0.3, 0.5, { map: paper }), t = 0.006, g = group(...inside), r = 0.0025;
  const side = (a: number, b: number, c: number, x: number, y: number, z: number) => g.add(mesh(box(a, b, c, r, 4), m, x, y, z));
  side(w, t, d, 0, h / 2, 0); side(w, t, d, 0, -h / 2, 0); side(w, h, t, 0, 0, d / 2); side(w, h, t, 0, 0, -d / 2); side(t, h, d, w / 2, 0, 0); side(t, h, d, -w / 2, 0, 0);
  const e = 0.0045, s = 0.034, ring = (a: number, b: number) => [new BoxGeometry(s, 0.0015, b).translate(0, a, 0), new BoxGeometry(s, 0.0015, b).translate(0, -a, 0), new BoxGeometry(s, a * 2, 0.0015).translate(0, 0, b / 2), new BoxGeometry(s, a * 2, 0.0015).translate(0, 0, -b / 2)];
  g.add(mesh(weld(ring(h / 2 + e, d + 2 * e)), band), mesh(weld(ring(h / 2 + e + 0.001, w + 2 * e + 0.002).map((q) => q.rotateY(Math.PI / 2))), band));
  const loops: BufferGeometry[] = [];
  for (let i = 0; i < 6; i++) loops.push(new TorusGeometry(0.032, 0.0105, 6, 18).scale(1, 0.62, 1.5).translate(0.036, 0.019, 0).rotateZ(0.32).rotateY((i / 6) * Math.PI * 2));
  loops.push(new SphereGeometry(0.016, 12, 8).translate(0, 0.02, 0));
  g.add(mesh(weld(loops), band, 0, h / 2 + 0.004, 0));
  return g;
}

function teddy(): Object3D {
  const fur = std(0x9a6233, 1), pale = std(0xd3a874, 1), eye = gloss(0x070505, 0.1), s = (r: number, x: number, y: number, z: number, k = 1) => new SphereGeometry(r, 18, 14).scale(1, k, 1).translate(x, y, z);
  return whole(0.6,
    mesh(weld([s(0.072, 0, -0.045, 0, 1.12), s(0.058, 0, 0.066, 0), s(0.02, -0.044, 0.112, 0), s(0.02, 0.044, 0.112, 0), s(0.026, -0.076, -0.02, 0.022, 1.5), s(0.026, 0.076, -0.02, 0.022, 1.5), s(0.031, -0.045, -0.112, 0.045), s(0.031, 0.045, -0.112, 0.045)]), fur),
    mesh(weld([s(0.05, 0, -0.045, 0.032, 1.1), s(0.026, 0, 0.055, 0.046, 0.8), s(0.02, -0.045, -0.112, 0.062), s(0.02, 0.045, -0.112, 0.062)]), pale),
    mesh(weld([s(0.0075, -0.021, 0.079, 0.052), s(0.0075, 0.021, 0.079, 0.052), s(0.009, 0, 0.064, 0.07, 0.75)]), eye),
  );
}

const pan = () => whole(4.6,
  mesh(lathe([[0, -0.02], [0.105, -0.02], [0.125, 0.022], [0.13, 0.024], [0.128, 0.018], [0.11, -0.012], [0, -0.012]], 40), std(0x17181a, 0.45, 0.6)),
  mesh(weld([rod([0.12, 0.015, 0], [0.3, 0.035, 0], 0.012), new SphereGeometry(0.014, 12, 8).translate(0.3, 0.035, 0)]), std(0x17181a, 0.45, 0.6)),
);

const gold = once(() => std(0xd8ac45, 0.26, 0.9)), silver = once(() => std(0xc9ced6, 0.24, 0.92));

function toolbox(): Object3D {
  const red = gloss(0xb3141a, 0.3, 0.8), hinge = zinc(), g = new Group(), grip = gloss(0xe0a512, 0.4, 0.4);
  const kg = (n: number, o: Mesh) => { o.userData.kg = n; return o; }, W = 0.46, D = 0.21;
  g.add(kg(1.9, mesh(weld([box(W, 0.005, D, 0.002, 3).translate(0, -0.095, 0), box(W, 0.12, 0.005, 0.002, 3).translate(0, -0.037, D / 2), box(W, 0.12, 0.005, 0.002, 3).translate(0, -0.037, -D / 2), box(0.005, 0.12, D, 0.002, 3).translate(W / 2, -0.037, 0), box(0.005, 0.12, D, 0.002, 3).translate(-W / 2, -0.037, 0)]), red)));
  const lid = box(W + 0.008, 0.07, D + 0.008, 0.018, 4), p = lid.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) p.setZ(i, p.getZ(i) * 0.62);
  lid.computeVertexNormals();
  g.add(whole(1.5, mesh(lid, red, 0, 0.058), mesh(weld([tube([[-0.08, 0.09, 0], [-0.07, 0.122, 0], [0.07, 0.122, 0], [0.08, 0.09, 0]], 0.008, 20)]), dark()), mesh(weld([-0.15, 0.15].map((x) => box(0.035, 0.05, 0.008, 0.002, 1).translate(x, 0.024, D / 2 + 0.006))), hinge)));
  const hammer = whole(1.4, mesh(box(0.11, 0.032, 0.032, 0.006, 1), steel(), 0.13, 0, 0), mesh(rod([0.12, 0, 0], [0.12, 0, -0.25], 0.012), std(0x9a6a38, 0.7)));
  g.add(put(hammer, -0.12, -0.055, -0.045, 0, -Math.PI / 2, 0));
  const wrench = (l: number, w: number) => kg(w, mesh(weld([box(l, 0.009, 0.02, 0.003, 1), new TorusGeometry(0.018, 0.007, 8, 18).rotateX(Math.PI / 2).translate(l / 2 + 0.012, 0, 0), new TorusGeometry(0.018, 0.007, 8, 14, 4.6).rotateX(Math.PI / 2).rotateY(2.4).translate(-l / 2 - 0.012, 0, 0)]), steel()));
  g.add(put(wrench(0.24, 1.2), 0, -0.075, 0.02, 0, 0.1, 0), put(wrench(0.2, 1.1), 0.02, -0.06, -0.04, 0, -0.12, 0), put(wrench(0.16, 0.4), -0.05, -0.04, -0.06, 0, 0.2, 0));
  for (const [z, l] of [[0.0, 0.2], [-0.02, 0.16], [0.04, 0.18]]) g.add(put(whole(0.18, mesh(new CylinderGeometry(0.014, 0.012, 0.09, 8).rotateZ(Math.PI / 2), grip, 0.06, 0, 0), mesh(rod([0.02, 0, 0], [-l * 0.6, 0, 0], 0.0035), steel())), 0.08, -0.03, z, 0, z * 8, 0));
  return g;
}

const flat = () => sponge();
export const LOOT: ItemDef[] = [
  {
    id: 'burgers', name: 'Bag of burgers', mass: 1.4, size: 0.15, spheres: corners(0.12, 0.15, 0.07, 0.045).concat([[0, 0, 0, 0.055]]), sharpness: 0.3, friction: 0.8, restitution: 0.02, sound: 'wet',
    breakAt: 6, breaks: { how: 'parts', count: 11, inside: flat }, pieces: { color: 0xe3a93c, count: 46, size: 0.016 }, spill: { kind: 'juice', color: 0xa8180f, litres: 0.35 }, build: burgers,
  },
  {
    id: 'milkshake', name: 'Milkshake', mass: 0.9, size: 0.09, spheres: corners(0.05, 0.105, 0.05, 0.036), sharpness: 0.3, friction: 0.6, restitution: 0.03, sound: 'wet',
    breakAt: 3, breaks: { how: 'parts', count: 4, inside: flat }, spill: { kind: 'juice', color: 0xf0a9bd, litres: 1.3 }, build: milkshake,
  },
  {
    id: 'pizza', name: 'Pizza', mass: 1.3, size: 0.18, spheres: corners(0.2, 0.026, 0.2, 0.024).concat([[0, 0, 0, 0.024]]), sharpness: 0.5, friction: 0.7, restitution: 0.03, sound: 'soft',
    breakAt: 5, breaks: { how: 'parts', count: 12, inside: flat }, pieces: { color: 0xc7541f, count: 40, size: 0.014, wet: true }, spill: { kind: 'juice', color: 0xb5380f, litres: 0.6 }, build: pizza,
  },
  {
    id: 'groceries', name: 'Bag of groceries', mass: 3.2, size: 0.18, spheres: corners(0.14, 0.18, 0.09, 0.05).concat([[0, 0, 0, 0.07]]), sharpness: 0.5, friction: 0.8, restitution: 0.03, sound: 'wet',
    breakAt: 13, breaks: { how: 'parts', count: 8, inside: flat }, pieces: { color: 0xf2c76a, count: 50, size: 0.012 }, spill: { kind: 'juice', color: 0xf3f3ee, litres: 1 }, build: groceries,
  },
  {
    id: 'cake', name: 'Birthday cake', mass: 2.6, size: 0.14, spheres: corners(0.13, 0.1, 0.13, 0.05).concat([[0, 0, 0, 0.08]]), sharpness: 0.3, friction: 0.8, restitution: 0.01, sound: 'wet',
    breakAt: 8, breaks: { how: 'shatter', count: 15, inside: sponge }, pieces: { color: 0xf3e6cf, count: 70, size: 0.02, wet: true }, spill: { kind: 'juice', color: 0xf6ead9, litres: 1.9 }, build: cake,
  },
  {
    id: 'gift', name: 'Wrapped gift', mass: 3, size: 0.2, spheres: corners(0.15, 0.17, 0.15, 0.05).concat([[0, 0, 0, 0.12]]), sharpness: 0.9, friction: 0.6, restitution: 0.08, sound: 'soft',
    breakAt: 17, breaks: { how: 'parts', count: 10, inside: flat }, pieces: { color: 0xeadfc6, count: 40, size: 0.02 }, build: () => present(0.3, 0.34, 0.3, wrapping('#b3131d', '#e8c25a'), 0xb3131d, gold(), teddy()),
  },
  {
    id: 'heavy-gift', name: 'Heavy gift', mass: 8.5, size: 0.2, spheres: corners(0.22, 0.13, 0.15, 0.05).concat([[0, 0, 0, 0.09]]), sharpness: 1.3, friction: 0.6, restitution: 0.05, sound: 'steel',
    breakAt: 45, breaks: { how: 'parts', count: 10, inside: flat }, pieces: { color: 0xeadfc6, count: 40, size: 0.02 },
    build: () => present(0.44, 0.26, 0.3, wrapping('#0f5a3c', '#dfe6ee'), 0x0f5a3c, silver(), put(pan(), -0.08, -0.05, 0, 0.1, 0.1, 0), put(pan(), -0.06, 0.03, 0.01, -0.08, -0.1, 0)),
  },
  {
    id: 'toolbox', name: 'Toolbox', mass: 9.5, size: 0.19, spheres: corners(0.23, 0.095, 0.105, 0.045).concat([[0, 0, 0, 0.07]]), sharpness: 1.7, friction: 0.5, restitution: 0.05, sound: 'steel',
    breakAt: 60, breaks: { how: 'parts', count: 9, inside: flat }, build: toolbox,
  },
];
