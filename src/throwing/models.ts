import {
  BoxGeometry, CanvasTexture, CapsuleGeometry, CatmullRomCurve3, Color, ConeGeometry, CylinderGeometry, DoubleSide, Group, LatheGeometry, Mesh, MeshPhysicalMaterial,
  MeshStandardMaterial, PlaneGeometry, RepeatWrapping, SphereGeometry, SRGBColorSpace, TorusGeometry, TubeGeometry, Vector2, Vector3, BufferGeometry, Float32BufferAttribute, type Material, type Object3D, type Texture,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry } from '../core/context';
import { wickMaterial } from '../fx/flames';

/** The look of everything you can throw. Shapes only; how they behave is in catalog.ts. */

export const mesh = (g: BufferGeometry, m: Material, x = 0, y = 0, z = 0, name = '') => {
  const o = new Mesh(g, m);
  o.castShadow = o.receiveShadow = true; o.position.set(x, y, z); o.name = name;
  return o;
};
/** Marks a mesh as hollow, so it breaks into shards of this thickness. */
export const shell = (o: Mesh, thickness: number, inside?: Material) => { o.userData.shell = thickness; if (inside) o.userData.inside = inside; return o; };
export const group = (...o: Object3D[]) => { const g = new Group(); g.add(...o); return g; };
export const std = (color: number, roughness: number, metalness = 0, extra = {}) => new MeshStandardMaterial({ color, roughness, metalness, ...extra });
export const gloss = (color: number, roughness: number, clearcoat = 1, extra = {}) => new MeshPhysicalMaterial({ color, roughness, clearcoat, clearcoatRoughness: 0.1, ...extra });
/** Moves the whole model so its weight sits on the origin. */
const shift = (g: Group, y: number, z = 0) => { for (const o of g.children) { o.position.y += y; o.position.z += z; } return g; };
export const once = <T>(f: () => T) => { let v: T | undefined; return () => (v ??= f()); };

/** Box with rounded edges and enough faces across it to bend. */
export function box(w: number, h: number, d: number, r = 0.01, n = 1): BufferGeometry {
  const R = 3, seg = R * 2 + n, g = new BoxGeometry(2, 2, 2, seg, seg, seg), p = g.attributes.position, q = new Vector3(), c = new Vector3();
  const at = (t: number, half: number) => {
    const i = Math.round(((t + 1) / 2) * seg), k = half - r;
    if (i <= R) return -k - r * Math.cos((i / R) * (Math.PI / 4)); // squeezed towards the edge, rounded below
    if (i >= seg - R) return k + r * Math.cos(((seg - i) / R) * (Math.PI / 4));
    return -k + ((i - R) / n) * 2 * k;
  };
  for (let i = 0; i < p.count; i++) {
    q.set(at(p.getX(i), w / 2), at(p.getY(i), h / 2), at(p.getZ(i), d / 2));
    // Face axis sits at full reach; pull corners onto a sphere of radius r.
    if (Math.abs(p.getX(i)) > 0.999) q.x = Math.sign(p.getX(i)) * (w / 2);
    if (Math.abs(p.getY(i)) > 0.999) q.y = Math.sign(p.getY(i)) * (h / 2);
    if (Math.abs(p.getZ(i)) > 0.999) q.z = Math.sign(p.getZ(i)) * (d / 2);
    c.set(Math.max(-w / 2 + r, Math.min(w / 2 - r, q.x)), Math.max(-h / 2 + r, Math.min(h / 2 - r, q.y)), Math.max(-d / 2 + r, Math.min(d / 2 - r, q.z)));
    q.sub(c); const l = q.length() || 1; q.multiplyScalar(r / l);
    p.setXYZ(i, c.x + q.x, c.y + q.y, c.z + q.z);
    g.attributes.normal.setXYZ(i, q.x / r, q.y / r, q.z / r);
    // Texture follows real distance across the face, not the squeezed rows.
    const face = Math.floor(i / (seg + 1) ** 2), a = face < 2 ? d : w, b = face > 1 && face < 4 ? d : h, uv = g.attributes.uv;
    uv.setXY(i, at(uv.getX(i) * 2 - 1, a / 2) / a + 0.5, at(uv.getY(i) * 2 - 1, b / 2) / b + 0.5);
  }
  return g;
}

export const lathe = (pts: [number, number][], n = 32) => new LatheGeometry(pts.map(([a, b]) => new Vector2(Math.max(a, 0.0001), b)), n);
export const tube = (pts: number[][], r: number, n = 24, closed = false) => new TubeGeometry(new CatmullRomCurve3(pts.map(([x, y, z]) => new Vector3(x, y, z)), closed, 'catmullrom', 0.2), n, r, 8, closed);
export const rod = (a: number[], b: number[], r: number) => new TubeGeometry(new CatmullRomCurve3([new Vector3(...a), new Vector3(...b)]), 1, r, 6);
export const weld = (g: BufferGeometry[]) => mergeGeometries(g.map((x) => (x.index ? x.toNonIndexed() : x)))!;

/** Draws a texture, or gives nothing when there is no page to draw on (tests). */
export function paint(w: number, h: number, draw: (g: CanvasRenderingContext2D, r: () => number) => void, color = true): Texture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d')!, mulberry(w * 31 + h));
  const t = new CanvasTexture(c); t.wrapS = t.wrapT = RepeatWrapping; t.anisotropy = 8;
  if (color) t.colorSpace = SRGBColorSpace;
  return t;
}
/** Speckled, pitted surface: concrete, foam, cloth. */
export const speckle = (size: number, base: number, spread: number, pits: number) => paint(size, size, (g, r) => {
  const im = g.createImageData(size, size), rough = Float32Array.from({ length: size * size }, r);
  for (let i = 0; i < size * size; i++) {
    const v = base + (rough[i] * 0.5 + rough[(i + 1) % (size * size)] * 0.25 + rough[(i + size) % (size * size)] * 0.25 - 0.5) * spread;
    im.data.set([v, v, v, 255], i * 4);
  }
  g.putImageData(im, 0, 0);
  for (let i = 0; i < pits; i++) { g.fillStyle = `rgba(0,0,0,${0.15 + r() * 0.4})`; g.beginPath(); g.ellipse(r() * size, r() * size, 0.5 + r() * 2.2, 0.5 + r() * 1.6, r() * 3, 0, 7); g.fill(); }
}, false);
export const label = (w: number, h: number, bg: string, draw: (g: CanvasRenderingContext2D) => void) => paint(w, h, (g) => { g.fillStyle = bg; g.fillRect(0, 0, w, h); draw(g); });

export const steel = once(() => std(0xb9bdc2, 0.28, 0.95));
export const zinc = once(() => std(0x9a9ea2, 0.42, 0.9));
export const dark = once(() => std(0x16171a, 0.55));
const blackGlass = once(() => gloss(0x050608, 0.05));

export const concrete = once(() => {
  const t = speckle(256, 190, 110, 260);
  return std(0x9b9892, 0.96, 0, { map: t, bumpMap: t, bumpScale: 1.6 });
});
export const pulp = once(() => gloss(0x9e1a22, 0.3, 0.5));
export const china = once(() => std(0xe9e5dc, 0.75));
export const clay = once(() => std(0xb98a6a, 0.9));
export const plasticInside = once(() => std(0x2b2926, 0.85, 0, { side: DoubleSide }));
export const greenGlass = once(() => gloss(0x1c4a22, 0.04, 1, { transparent: true, opacity: 0.72, side: DoubleSide }));

export function bowlingBall(): Object3D {
  const map = paint(512, 256, (g, r) => {
    g.fillStyle = '#1d0b45'; g.fillRect(0, 0, 512, 256);
    for (let i = 0; i < 420; i++) {
      const x = r() * 512, y = r() * 256, s = 10 + r() * 46, f = g.createRadialGradient(x, y, 0, x, y, s);
      f.addColorStop(0, `hsla(${255 + r() * 60},75%,${12 + r() * 34}%,.32)`); f.addColorStop(1, 'transparent'); g.fillStyle = f; g.fillRect(x - s, y - s, s * 2, s * 2);
    }
  });
  const g = group(mesh(new SphereGeometry(0.109, 56, 40), gloss(map ? 0xffffff : 0x1a0a3a, 0.14, 1, { map })));
  for (const [x, z, r] of [[-0.013, 0.005, 0.0125], [0.013, 0.005, 0.0125], [0, -0.048, 0.0145]]) {
    const o = mesh(new CylinderGeometry(r, r, 0.012, 20), std(0x020204, 0.9), x, 0, z);
    const v = new Vector3(x, Math.sqrt(0.109 ** 2 - x * x - z * z), z); o.position.copy(v).multiplyScalar(0.948); o.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), v.normalize()); g.add(o);
  }
  return g;
}

export function cinderBlock(): Object3D {
  const g = new Group(), m = concrete();
  for (const x of [-0.081, 0.081]) g.add(mesh(box(0.038, 0.194, 0.396, 0.004, 3), m, x));
  for (const z of [-0.179, 0, 0.179]) g.add(mesh(box(0.128, 0.194, 0.036, 0.003, 2), m, 0, 0, z));
  return g;
}

export function watermelon(): Object3D {
  const map = paint(1024, 256, (g, r) => {
    g.fillStyle = '#5d7f35'; g.fillRect(0, 0, 1024, 256);
    for (let i = 0; i < 11; i++) for (let y = 0; y < 256; y += 2) {
      const x = (i + 0.5) * (1024 / 11) + Math.sin(y * 0.11 + i * 2) * 9 + (r() - 0.5) * 12, w = (22 + r() * 16) * (0.6 + 0.4 * Math.sin((y / 256) * Math.PI));
      g.fillStyle = `rgba(19,48,17,${0.4 + r() * 0.35})`; g.fillRect(x - w / 2, y, w, 3);
    }
  });
  const rind = gloss(map ? 0xffffff : 0x2c5a24, 0.38, 0.5, { map });
  return group(mesh(new SphereGeometry(0.15, 40, 28).scale(1, 1.22, 1).rotateX(Math.PI / 2), rind), mesh(new CylinderGeometry(0.004, 0.007, 0.03, 8).rotateX(Math.PI / 2), std(0x5b4a2a, 0.9), 0, 0, 0.19));
}

export function paintCan(color: number): Object3D {
  const wrap = label(1024, 256, '#f4f2ea', (g) => {
    g.fillStyle = `#${new Color(color).getHexString()}`; g.fillRect(0, 150, 1024, 106);
    g.fillStyle = '#22272e'; g.font = '700 76px Arial, sans-serif';
    for (const x of [40, 552]) { g.fillText('EXTERIOR', x, 88); g.font = '400 34px Arial, sans-serif'; g.fillText('gloss, 5 litres', x, 132); g.font = '700 76px Arial, sans-serif'; }
  });
  const g = group(
    mesh(lathe([[0, -0.095], [0.083, -0.095], [0.0875, -0.092], [0.085, -0.088], [0.085, 0.088], [0.0878, 0.092], [0.085, 0.096], [0.08, 0.09]], 40), steel(), 0, 0, 0, 'can'),
    mesh(new CylinderGeometry(0.0856, 0.0856, 0.158, 40, 6, true), std(wrap ? 0xffffff : color, 0.5, 0, { map: wrap }), 0, 0, 0, 'wrap'),
    mesh(lathe([[0, 0.088], [0.06, 0.088], [0.066, 0.093], [0.078, 0.093], [0.08, 0.096]], 36), zinc(), 0, 0, 0, 'lid'),
    mesh(tube([[-0.087, 0.05, 0], [-0.075, 0.12, 0.012], [0, 0.155, 0.02], [0.075, 0.12, 0.012], [0.087, 0.05, 0]], 0.0022, 28), zinc(), 0, 0, 0, 'handle'),
  );
  return g;
}

export function washingMachine(): Object3D {
  const white = gloss(0xeceded, 0.32, 0.6), g = new Group();
  g.add(mesh(box(0.596, 0.82, 0.58, 0.012, 15), white, 0, -0.012, 0, 'case'));
  g.add(mesh(box(0.6, 0.03, 0.6, 0.01, 10), white, 0, 0.412, 0, 'lid'));
  const panel = label(1024, 160, '#dfe1e3', (c) => {
    c.fillStyle = '#c9ccd0'; c.fillRect(0, 0, 300, 160); c.fillStyle = '#0d1116'; c.fillRect(620, 40, 230, 80);
    c.fillStyle = '#58d0ff'; c.font = '700 62px monospace'; c.fillText('0:47', 660, 102);
    c.fillStyle = '#7b8086'; c.font = '26px Arial, sans-serif'; ['Cotton', 'Synthetic', 'Wool'].forEach((t, i) => c.fillText(t, 480, 56 + i * 32));
  });
  g.add(mesh(box(0.57, 0.1, 0.012, 0.004, 6), std(panel ? 0xffffff : 0xdfe1e3, 0.4, 0, { map: panel }), 0, 0.335, 0.291, 'panel'));
  g.add(mesh(new CylinderGeometry(0.03, 0.033, 0.024, 32).rotateX(Math.PI / 2), steel(), 0.0, 0.335, 0.305, 'knob'));
  // Door: chrome ring, bowl of dark glass, and the drum mouth behind it.
  const door = group(
    mesh(lathe([[0.135, 0.012], [0.15, 0.034], [0.172, 0.036], [0.196, 0.026], [0.2, 0], [0.135, 0]], 48).rotateX(Math.PI / 2), steel()),
    mesh(new SphereGeometry(0.16, 36, 12, 0, Math.PI * 2, 0, 1).rotateX(Math.PI / 2).scale(1, 1, 0.42).translate(0, 0, -0.03), blackGlass()),
    mesh(box(0.022, 0.07, 0.018, 0.006, 1), steel(), -0.186, 0, 0.035),
  );
  door.name = 'door'; door.position.set(0, -0.03, 0.29); g.add(door);
  g.add(mesh(new CylinderGeometry(0.17, 0.17, 0.006, 36).rotateX(Math.PI / 2), std(0x0a0b0c, 0.7), 0, -0.03, 0.2895, 'mouth'));
  g.add(mesh(box(0.5, 0.05, 0.008, 0.003, 4), white, 0, -0.37, 0.292, 'kick'));
  for (const x of [-0.25, 0.25]) for (const z of [-0.23, 0.23]) g.add(mesh(new CylinderGeometry(0.02, 0.024, 0.024, 12), dark(), x, -0.43, z));
  g.add(mesh(box(0.44, 0.56, 0.01, 0.003, 6), zinc(), 0, 0, -0.293, 'back'));
  return g;
}

export function toilet(): Object3D {
  const c = gloss(0xf3f1ea, 0.09, 1), g = new Group();
  const bowl = lathe([[0.09, -0.36], [0.125, -0.36], [0.12, -0.3], [0.1, -0.2], [0.12, -0.1], [0.175, -0.01], [0.192, 0.03], [0.185, 0.045], [0.15, 0.045], [0.14, 0.02], [0.09, -0.08], [0, -0.12]], 40).scale(1, 1, 1.25);
  g.add(shell(mesh(bowl, c, 0, 0, 0.07), 0.014));
  g.add(mesh(box(0.2, 0.3, 0.2, 0.04, 3), c, 0, -0.2, -0.12));
  g.add(shell(mesh(box(0.4, 0.34, 0.17, 0.03, 4), c, 0, 0.19, -0.23), 0.014));
  g.add(mesh(box(0.42, 0.035, 0.19, 0.014, 4), c, 0, 0.378, -0.23));
  g.add(mesh(new TorusGeometry(0.155, 0.024, 12, 44).rotateX(Math.PI / 2).scale(1, 0.55, 1.24), gloss(0xf7f6f2, 0.2, 0.6), 0, 0.058, 0.07));
  g.add(mesh(rod([-0.17, 0.27, -0.14], [-0.1, 0.262, -0.13], 0.008), steel()));
  return g;
}

export function television(): Object3D {
  const wood = paint(512, 128, (g, r) => {
    g.fillStyle = '#5a3a22'; g.fillRect(0, 0, 512, 128);
    for (let i = 0; i < 260; i++) { g.strokeStyle = `rgba(${25 + r() * 60},${14 + r() * 30},8,.28)`; g.lineWidth = 0.5 + r() * 2; const y = r() * 128; g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(170, y + (r() - 0.5) * 14, 340, y + (r() - 0.5) * 14, 512, y); g.stroke(); }
  });
  const body = std(wood ? 0xffffff : 0x5a3a22, 0.5, 0, { map: wood }), g = new Group();
  g.add(shell(mesh(box(0.62, 0.46, 0.34, 0.02, 4), body, 0, 0, 0.03), 0.012));
  g.add(shell(mesh(box(0.42, 0.32, 0.16, 0.05, 3), std(0x1a1918, 0.8), 0, 0, -0.18), 0.006));
  g.add(mesh(box(0.58, 0.42, 0.012, 0.005, 3), std(0x1c1c1e, 0.5), 0, 0, 0.197));
  const tubeGlass = box(0.4, 0.33, 0.03, 0.014, 8), p = tubeGlass.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getZ(i) > 0) p.setZ(i, p.getZ(i) + 0.03 * (1 - (p.getX(i) / 0.2) ** 2) * (1 - (p.getY(i) / 0.165) ** 2));
  tubeGlass.computeVertexNormals();
  g.add(shell(mesh(tubeGlass, gloss(0x1b2420, 0.04), -0.07, 0, 0.2), 0.01, greenGlass()));
  for (const y of [0.11, 0.03]) g.add(mesh(new CylinderGeometry(0.026, 0.03, 0.028, 24).rotateX(Math.PI / 2), steel(), 0.215, y, 0.215));
  g.add(mesh(box(0.09, 0.13, 0.006, 0.002, 2), std(0x3b3a36, 0.9), 0.215, -0.11, 0.206));
  for (const s of [-1, 1]) g.add(mesh(rod([s * 0.02, 0.23, -0.02], [s * 0.2, 0.5, -0.05], 0.003), steel()));
  return g;
}

export function microwave(): Object3D {
  const g = new Group(), c = std(0xc3c6ca, 0.36, 0.7);
  g.add(mesh(box(0.5, 0.29, 0.36, 0.01, 7), c, 0, 0, -0.01, 'case'));
  g.add(mesh(box(0.115, 0.27, 0.02, 0.004, 3), dark(), 0.185, 0, 0.175, 'keys'));
  const pad = label(256, 512, '#15171b', (k) => { k.fillStyle = '#0c2a1a'; k.fillRect(24, 26, 208, 78); k.fillStyle = '#61ff9b'; k.font = '700 62px monospace'; k.fillText('0:30', 48, 88); k.fillStyle = '#d5d8dc'; k.font = '40px Arial'; for (let i = 0; i < 12; i++) k.fillText('123456789*0#'[i], 40 + (i % 3) * 72, 178 + Math.floor(i / 3) * 78); });
  if (pad) g.add(mesh(box(0.1, 0.25, 0.004, 0.0015, 3), std(0xffffff, 0.4, 0, { map: pad }), 0.185, 0, 0.187, 'pad'));
  const door = group(mesh(box(0.36, 0.27, 0.024, 0.006, 6), c), mesh(box(0.27, 0.185, 0.006, 0.002, 5), blackGlass(), -0.01, 0, 0.0125), mesh(box(0.014, 0.2, 0.02, 0.006, 3), steel(), 0.155, 0, 0.024));
  door.name = 'door'; door.position.set(-0.062, 0, 0.18); g.add(door);
  return g;
}

export function flourBag(): Object3D {
  const map = label(512, 512, '#efe9da', (g) => {
    g.fillStyle = '#a5231f'; g.fillRect(0, 120, 512, 150); g.fillStyle = '#efe9da'; g.font = '700 92px Georgia, serif'; g.textAlign = 'center'; g.fillText('FLOUR', 256, 228);
    g.fillStyle = '#4c3a24'; g.font = '32px Georgia, serif'; g.fillText('plain, 10 kg', 256, 330);
  });
  const b = box(0.28, 0.42, 0.15, 0.05, 9), p = b.attributes.position;
  for (let i = 0; i < p.count; i++) { // slumped, with creases
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = 1 + 0.12 * Math.cos(y * 7) - 0.35 * Math.max(0, y - 0.13) / 0.08 * (Math.abs(z) > 0.01 ? 1 : 0.3);
    p.setXYZ(i, x * (1 + 0.05 * Math.cos(y * 9)) + Math.sin(y * 31 + z * 20) * 0.004, y, z * k + Math.sin(x * 26 + y * 17) * 0.005);
  }
  b.computeVertexNormals();
  return mesh(b, std(map ? 0xffffff : 0xefe9da, 0.9, 0, { map }));
}

export function gnome(): Object3D {
  const g = new Group(), r = gloss(0xb3161b, 0.35, 0.5), b = gloss(0x23508f, 0.4, 0.5), skin = gloss(0xe3a988, 0.45, 0.4), w = gloss(0xf2efe6, 0.5, 0.3), boot = gloss(0x2a1c12, 0.4, 0.5);
  const s = (o: Mesh) => { g.add(shell(o, 0.007)); };
  s(mesh(lathe([[0, -0.2], [0.075, -0.2], [0.088, -0.14], [0.085, -0.06], [0.062, 0.01], [0, 0.02]], 28), b));
  s(mesh(new TorusGeometry(0.084, 0.009, 10, 32).rotateX(Math.PI / 2), boot, 0, -0.1));
  s(mesh(new SphereGeometry(0.058, 28, 20), skin, 0, 0.048));
  s(mesh(new SphereGeometry(0.056, 24, 18).scale(1, 1.35, 0.7), w, 0, 0.005, 0.034));
  s(mesh(lathe([[0.066, 0.07], [0.068, 0.082], [0.05, 0.13], [0.024, 0.19], [0.004, 0.235]], 28), r));
  g.add(mesh(new SphereGeometry(0.013, 14, 10), skin, 0, 0.05, 0.063));
  for (const x of [-1, 1]) {
    s(mesh(new CapsuleGeometry(0.022, 0.07, 6, 14).rotateZ(x * 0.5), b, x * 0.08, -0.045, 0.012));
    g.add(mesh(new SphereGeometry(0.02, 14, 10), skin, x * 0.1, -0.095, 0.03));
    g.add(mesh(new SphereGeometry(0.036, 18, 12).scale(1, 0.65, 1.5), boot, x * 0.038, -0.198, 0.035));
    g.add(mesh(new SphereGeometry(0.0055, 10, 8), std(0x050505, 0.2), x * 0.021, 0.062, 0.053));
  }
  return g;
}

export function trolley(): Object3D {
  const m = std(0xb4b8bc, 0.25, 0.95), wires: BufferGeometry[] = [], frame: BufferGeometry[] = [], W = 0.27, L = 0.4;
  // A basket that narrows to the front and floor. Corner of the wall at height t, end e.
  const P = (x: number, t: number, e: number) => [x * (W - 0.05 * (1 - t) - 0.05 * e), -0.08 + 0.42 * t, -L + 0.1 * (1 - t) + e * (2 * L - 0.2 * (1 - t))];
  for (let i = 0; i <= 8; i++) { const t = i / 8, k = i % 8 ? 0.0022 : 0.005; wires.push(tube([P(-1, t, 0), P(-1, t, 1), P(1, t, 1), P(1, t, 0)], k, 26, true)); }
  for (let i = 0; i <= 14; i++) for (const x of [-1, 1]) wires.push(rod(P(x, 0, i / 14), P(x, 1, i / 14), 0.0019));
  for (let i = -4; i <= 4; i++) { wires.push(rod(P(i / 4, 0, 0), P(i / 4, 0, 1), 0.0022)); for (const e of [0, 1]) wires.push(rod(P(i / 4, 0, e), P(i / 4, 1, e), 0.0019)); }
  for (const x of [-1, 1]) frame.push(tube([[x * 0.25, 0.42, -0.5], [x * 0.25, 0.3, -0.42], [x * 0.22, -0.28, -0.3], [x * 0.21, -0.36, -0.2], [x * 0.19, -0.36, 0.34], [x * 0.19, -0.1, 0.36]], 0.012, 40));
  frame.push(rod([-0.2, -0.36, 0.3], [0.2, -0.36, 0.3], 0.01), rod([-0.21, -0.36, -0.2], [0.21, -0.36, -0.2], 0.01));
  const g = group(mesh(weld(wires), m, 0, 0, 0, 'basket'), mesh(weld(frame), m, 0, 0, 0, 'frame'), mesh(rod([-0.26, 0.42, -0.5], [0.26, 0.42, -0.5], 0.017), gloss(0xc22026, 0.35, 0.4), 0, 0, 0, 'grip'));
  for (const x of [-1, 1]) for (const z of [-0.2, 0.32]) g.add(mesh(new CylinderGeometry(0.05, 0.05, 0.026, 22).rotateZ(Math.PI / 2), dark(), x * 0.2, -0.42, z, 'wheel'));
  return g;
}

export function anvil(): Object3D {
  const m = std(0x55585c, 0.58, 0.7), g = new Group();
  g.add(mesh(box(0.13, 0.09, 0.34, 0.008, 2), m, 0, 0.095, -0.03));
  g.add(mesh(new ConeGeometry(0.052, 0.2, 28).rotateX(Math.PI / 2).scale(1, 0.85, 1), m, 0, 0.098, 0.23));
  g.add(mesh(box(0.085, 0.12, 0.15, 0.02, 2), m, 0, 0, -0.03));
  g.add(mesh(box(0.2, 0.07, 0.28, 0.018, 2), m, 0, -0.09, -0.03));
  g.add(mesh(box(0.122, 0.006, 0.33, 0.002, 2), std(0x8d9196, 0.22, 0.95), 0, 0.141, -0.03));
  return shift(g, 0, -0.06);
}

/** An old floor safe: thick walls round a real space, so it is worth a look once the door is off. */
export function safe(): Object3D {
  const g = new Group(), W = 0.5, H = 0.56, D = 0.46, T = 0.05;
  const enamel = gloss(0x16352b, 0.34, 0.7, { metalness: 0.2 }), bare = std(0x4a4d50, 0.5, 0.8), brass = std(0xb98f3f, 0.27, 0.95);
  const slab = (w: number, h: number, d: number, x: number, y: number, z: number) => box(w, h, d, 0.012, 3).translate(x, y, z);
  g.add(mesh(weld([
    slab(W, T, D, 0, H / 2 - T / 2, 0), slab(W, T, D, 0, T / 2 - H / 2, 0),
    slab(T, H, D, T / 2 - W / 2, 0, 0), slab(T, H, D, W / 2 - T / 2, 0, 0), slab(W, H, T, 0, 0, T / 2 - D / 2),
  ]), enamel, 0, 0, 0, 'case'));
  // Inside: a bare steel lining and one shelf.
  const w = W - 2 * T, h = H - 2 * T, d = D - T;
  g.add(mesh(weld([
    slab(w, 0.006, d - 0.05, 0, 0.003 - h / 2, 0), slab(w, 0.006, d - 0.05, 0, h / 2 - 0.003, 0), slab(w, h, 0.006, 0, 0, T - D / 2 + 0.003),
    slab(0.006, h, d - 0.05, 0.003 - w / 2, 0, 0), slab(0.006, h, d - 0.05, w / 2 - 0.003, 0, 0), slab(w, 0.012, d - 0.12, 0, 0.03, -0.03),
  ]), bare, 0, 0, 0, 'lining'));
  const face = label(840, 1000, '#16352b', (c) => {
    c.strokeStyle = '#c39a48'; c.lineWidth = 7; c.strokeRect(44, 44, 752, 912); c.lineWidth = 2.5; c.strokeRect(62, 62, 716, 876);
    c.fillStyle = '#c39a48'; c.textAlign = 'center'; c.font = '700 62px Georgia, serif'; c.fillText('HIJINX & SONS', 420, 176);
    c.font = '34px Georgia, serif'; c.fillText('FIRE AND THIEF PROOF', 420, 232);
  });
  const door = group(
    mesh(box(0.43, 0.5, 0.034, 0.008, 4), gloss(face ? 0xffffff : 0x16352b, 0.34, 0.7, { map: face })),
    mesh(box(w - 0.012, h - 0.012, 0.045, 0.006, 3), bare, 0, 0, -0.036),
    // Combination dial with its ring, then the three-armed handle.
    mesh(lathe([[0.05, 0], [0.05, 0.008], [0.043, 0.012], [0.036, 0.012], [0.034, 0.03], [0.03, 0.034], [0, 0.034]], 40).rotateX(Math.PI / 2), steel(), 0, 0.045, 0.016),
    mesh(lathe([[0.034, 0], [0.034, 0.014], [0.022, 0.022], [0.02, 0.05], [0.014, 0.056], [0, 0.056]], 28).rotateX(Math.PI / 2), brass, 0, -0.105, 0.016),
    mesh(weld([0, 1, 2].flatMap((i) => {
      const a = Math.PI / 2 + (i * Math.PI * 2) / 3, x = Math.cos(a), y = Math.sin(a);
      return [rod([x * 0.01, y * 0.01, 0], [x * 0.092, y * 0.092, 0.006], 0.0075), new SphereGeometry(0.014, 14, 10).translate(x * 0.096, y * 0.096, 0.006)];
    })), brass, 0, -0.105, 0.056),
    mesh(weld([-0.16, 0.16].map((y) => new CylinderGeometry(0.014, 0.014, 0.075, 16).translate(-0.222, y, 0.012))), brass),
  );
  door.name = 'door'; door.position.z = D / 2 + 0.018; g.add(door);
  for (const x of [-0.2, 0.2]) for (const z of [-0.17, 0.17]) g.add(mesh(new CylinderGeometry(0.03, 0.034, 0.03, 16), dark(), x, -H / 2 - 0.014, z));
  return g;
}

/** An aluminium funbox for a skate park: sheets sloping up on all four sides. Its faces must stay where `hull` in the catalog has them. */
export function skateRamp({ floor: [X, Z], top: [U, W], high }: { floor: [number, number]; top: [number, number]; high: number }): Object3D {
  const base = -(high - 0.06) / 3 - 0.03, peak = base + high, g = new Group();
  const worn = paint(512, 512, (c, r) => {
    c.fillStyle = '#84878a'; c.fillRect(0, 0, 512, 512);
    // Rain has run down it, wheels and boards have polished it along the slope.
    for (let i = 0; i < 240; i++) { const x = r() * 512, y = r() * 512, v = r() < 0.5 ? 40 : 190; c.fillStyle = `rgba(${v},${v},${v},${0.02 + r() * 0.05})`; c.beginPath(); c.ellipse(x, y, 4 + r() * 46, 6 + r() * 80, 0, 0, 7); c.fill(); }
    for (let i = 0; i < 260; i++) { const x = r() * 512, y = r() * 512, dark = r() < 0.45; c.strokeStyle = dark ? `rgba(18,18,20,${0.1 + r() * 0.3})` : `rgba(225,228,230,${0.1 + r() * 0.35})`; c.lineWidth = dark ? 2 + r() * 5 : 0.4 + r(); c.beginPath(); c.moveTo(x, y); c.lineTo(x + (r() - 0.5) * 26, y + 20 + r() * 130); c.stroke(); }
    for (let i = 0; i < 34; i++) { const e = r() < 0.5 ? r() * 26 : 512 - r() * 26; c.fillStyle = `rgba(${104 + r() * 40},${52 + r() * 22},24,${0.15 + r() * 0.4})`; c.beginPath(); c.ellipse(e, r() * 512, 2 + r() * 9, 3 + r() * 16, 0, 0, 7); c.fill(); }
    // Rivets along the edges.
    for (const x of [14, 498]) for (let y = 20; y < 512; y += 59) { c.fillStyle = 'rgba(20,20,22,.6)'; c.beginPath(); c.arc(x + 1, y + 1.5, 5, 0, 7); c.fill(); c.fillStyle = '#a4a7aa'; c.beginPath(); c.arc(x, y, 4, 0, 7); c.fill(); }
  });
  const sheet = std(worn ? 0xffffff : 0x84878a, 0.46, 0.75, { map: worn, side: DoubleSide }), frame = gloss(0xd2541a, 0.42, 0.35);
  const low = [[-X, base, -Z], [X, base, -Z], [X, base, Z], [-X, base, Z]], up = [[-U, peak, -W], [U, peak, -W], [U, peak, W], [-U, peak, W]];
  /** A flat sheet through four corners, the first two at its foot. The scratches run up the slope. */
  const plate = (a: number[], b: number[], c: number[], d: number[]) => {
    const geo = new BufferGeometry(), wide = Math.hypot(b[0] - a[0], b[2] - a[2]), tall = Math.hypot(...[0, 1, 2].map((q) => (d[q] + c[q] - a[q] - b[q]) / 2)), inset = (1 - Math.hypot(c[0] - d[0], c[2] - d[2]) / wide) / 2;
    geo.setAttribute('position', new Float32BufferAttribute([...a, ...b, ...c, ...d], 3));
    geo.setAttribute('uv', new Float32BufferAttribute([0, 0, wide / 1.6, 0, ((1 - inset) * wide) / 1.6, tall / 1.6, (inset * wide) / 1.6, tall / 1.6], 2));
    geo.setIndex([0, 1, 2, 0, 2, 3]); geo.computeVertexNormals();
    return geo;
  };
  const next = (q: number) => (q + 1) % 4;
  g.add(mesh(weld([...[0, 1, 2, 3].map((q) => plate(low[next(q)], low[q], up[q], up[next(q)])), plate(up[3], up[2], up[1], up[0])]), sheet, 0, 0, 0, 'deck'));
  // Orange tube along the foot and up the corners, a bare steel rail round the top, and the frame that shows when it lies on its back.
  const under = (p: number[], drop: number) => [p[0] * 0.985, p[1] - drop, p[2] * 0.985], bars: BufferGeometry[] = [];
  for (const q of [0, 1, 2, 3]) bars.push(rod(under(low[q], -0.018), under(low[next(q)], -0.018), 0.018), rod(under(low[q], -0.012), up[q], 0.017));
  for (const t of [-0.6, 0, 0.6]) {
    bars.push(rod([t * X, base + 0.02, -Z * 0.97], [t * X, base + 0.02, Z * 0.97], 0.018), rod([-X * 0.97, base + 0.02, t * Z], [X * 0.97, base + 0.02, t * Z], 0.018));
    bars.push(rod([t * U, base + 0.02, 0], [t * U, peak - 0.03, 0], 0.018));
  }
  g.add(mesh(weld(bars), frame, 0, 0, 0, 'frame'));
  g.add(mesh(weld([0, 1, 2, 3].map((q) => rod(up[q], up[next(q)], 0.02))), steel(), 0, 0, 0, 'coping'));
  return g;
}

export function extinguisher(): Object3D {
  const red = gloss(0xb80d12, 0.2, 1), g = new Group();
  const lab = label(1024, 256, '#f3f1ea', (k) => { k.fillStyle = '#b80d12'; k.font = '700 58px Arial'; for (const x of [40, 552]) { k.fillText('DRY POWDER', x, 90); k.fillStyle = '#20242a'; k.font = '30px Arial'; k.fillText('Pull pin. Aim at base of fire.', x, 146); k.fillText('Squeeze lever.', x, 188); k.fillStyle = '#b80d12'; k.font = '700 58px Arial'; } });
  g.add(mesh(lathe([[0, -0.24], [0.07, -0.24], [0.08, -0.225], [0.08, 0.12], [0.07, 0.165], [0.045, 0.195], [0.022, 0.205], [0.022, 0.225], [0, 0.225]], 40), red));
  g.add(mesh(new CylinderGeometry(0.0806, 0.0806, 0.14, 40, 1, true), std(lab ? 0xffffff : 0xf3f1ea, 0.45, 0, { map: lab }), 0, -0.02));
  g.add(mesh(box(0.03, 0.03, 0.05, 0.005, 1), steel(), 0, 0.235), mesh(box(0.016, 0.008, 0.13, 0.003, 1), dark(), 0, 0.262, 0.035), mesh(box(0.016, 0.008, 0.11, 0.003, 1), dark(), 0, 0.238, 0.05));
  g.add(mesh(tube([[0, 0.232, -0.025], [0.02, 0.22, -0.09], [0.03, 0.1, -0.1], [0.03, -0.08, -0.096]], 0.0085, 24), dark()), mesh(new CylinderGeometry(0.012, 0.018, 0.07, 14), dark(), 0.03, -0.1, -0.096));
  return g;
}

export function sofa(): Object3D {
  const weave = speckle(256, 205, 120, 0), cloth = std(0x6a5a3c, 0.95, 0, { map: weave, bumpMap: weave, bumpScale: 1.2 }), g = new Group();
  g.add(mesh(box(1.5, 0.24, 0.72, 0.05, 6), cloth, 0, -0.17, 0, 'base'));
  g.add(mesh(box(1.5, 0.56, 0.2, 0.08, 6), cloth, 0, 0.12, -0.29, 'back'));
  for (const x of [-1, 1]) { g.add(mesh(box(0.2, 0.42, 0.74, 0.08, 4), cloth, x * 0.68, -0.02, 0.01, 'arm')); g.add(mesh(box(0.56, 0.16, 0.52, 0.055, 4), cloth, x * 0.285, 0.015, 0.08, x < 0 ? 'cushionL' : 'cushionR')); }
  for (const x of [-0.66, 0.66]) for (const z of [-0.28, 0.28]) g.add(mesh(new CylinderGeometry(0.022, 0.016, 0.09, 10), std(0x2a190e, 0.5), x, -0.33, z));
  return g;
}

export function cone(): Object3D {
  const o = std(0xe8480c, 0.55), g = new Group();
  g.add(mesh(box(0.38, 0.03, 0.38, 0.008, 2), dark(), 0, -0.285));
  g.add(mesh(lathe([[0.142, -0.27], [0.135, -0.25], [0.026, 0.4], [0.018, 0.4], [0.12, -0.25]], 32), o));
  for (const [y, h] of [[-0.05, 0.13], [0.15, 0.09]]) {
    const r = (q: number) => 0.137 - ((q + 0.25) / 0.65) * 0.109 + 0.0015;
    g.add(mesh(new CylinderGeometry(r(y + h / 2), r(y - h / 2), h, 32, 1, true), std(0xe9eaea, 0.32), 0, y));
  }
  return shift(g, 0.13);
}

/** Rough sawn boards. */
export const timber = once(() => {
  const tex = paint(512, 64, (g, r) => {
    g.fillStyle = '#b08c5a'; g.fillRect(0, 0, 512, 64);
    for (let i = 0; i < 150; i++) { g.strokeStyle = `rgba(${70 + r() * 50},${45 + r() * 30},20,${0.1 + r() * 0.25})`; g.lineWidth = 0.4 + r() * 1.6; const y = r() * 64; g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(150, y + (r() - 0.5) * 9, 330, y + (r() - 0.5) * 9, 512, y); g.stroke(); }
    for (let i = 0; i < 3; i++) { g.fillStyle = 'rgba(55,30,12,.7)'; g.beginPath(); g.ellipse(r() * 512, r() * 64, 6, 4, 0, 0, 7); g.fill(); }
  });
  return std(tex ? 0xffffff : 0xb08c5a, 0.88, 0, { map: tex });
});

export function pallet(): Object3D {
  const m = timber(), g = new Group();
  for (let i = 0; i < 6; i++) g.add(mesh(box(0.8, 0.018, 0.095, 0.002, 2), m, 0, 0.055, -0.35 + i * 0.14));
  for (const x of [-0.36, 0, 0.36]) g.add(mesh(box(0.06, 0.085, 0.8, 0.003, 2), m, x, 0.003, 0));
  for (const z of [-0.35, 0, 0.35]) g.add(mesh(box(0.8, 0.018, 0.095, 0.002, 2), m, 0, -0.049, z));
  return g;
}

export function bottle(): Object3D {
  const lab = label(512, 256, '#e8dcb5', (g) => { g.fillStyle = '#7a1713'; g.font = '700 70px Georgia, serif'; g.textAlign = 'center'; for (const x of [128, 384]) { g.fillText('Old', x, 90); g.fillText('Bridge', x, 160); } });
  return shift(group(
    shell(mesh(lathe([[0, -0.115], [0.028, -0.118], [0.0315, -0.11], [0.0315, 0.02], [0.029, 0.045], [0.0145, 0.085], [0.013, 0.125], [0.0155, 0.127], [0.0155, 0.135], [0.012, 0.137]], 28), greenGlass()), 0.003),
    mesh(new CylinderGeometry(0.0319, 0.0319, 0.075, 28, 1, true), std(lab ? 0xffffff : 0xe8dcb5, 0.7, 0, { map: lab, side: DoubleSide }), 0, -0.04),
    mesh(new CylinderGeometry(0.016, 0.017, 0.008, 21), std(0xc9a13a, 0.35, 0.8), 0, 0.14),
  ), -0.013);
}

const clearGlass = once(() => gloss(0xa9c2b4, 0.03, 1, { transparent: true, opacity: 0.3, side: DoubleSide, depthWrite: false }));
/** What a petrol bomb falls apart into. */
export const petrolGlass = once(() => gloss(0x9fb8a8, 0.05, 1, { transparent: true, opacity: 0.55, side: DoubleSide }));
/** Where the rag burns, from the middle of the bottle. */
export const WICK = new Vector3(0.034, 0.192, 0.006);

/** A spirits bottle with petrol in it and a burning rag in its neck. */
export function molotov(): Object3D {
  const outline: [number, number][] = [[0, -0.146], [0.036, -0.15], [0.041, -0.142], [0.0415, 0.012], [0.039, 0.035], [0.027, 0.062], [0.0165, 0.08], [0.0145, 0.09], [0.0142, 0.138], [0.0175, 0.14], [0.0175, 0.15], [0.0135, 0.152]];
  // The petrol stands two thirds up, a little inside the glass.
  const level = 0.004, petrol: [number, number][] = [[0, -0.143], [0.034, -0.145], [0.0385, -0.138], [0.039, level], [0, level]];
  const rag = tube([[0.001, 0.1, 0], [-0.001, 0.15, 0.001], [0.004, 0.172, 0.002], [0.02, 0.186, 0.005], [0.036, 0.18, 0.006], [0.046, 0.152, 0.008], [0.049, 0.118, 0.006]], 0.0125, 40), p = rag.attributes.position;
  for (let i = 0; i < p.count; i++) {
    // Squeezed in the neck, loose and full of folds outside it.
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), free = Math.max(0, Math.min(1, (y - 0.146 + (x > 0.03 ? 0.05 : 0)) / 0.02)), k = 0.0045 * free;
    p.setXYZ(i, x + k * Math.sin(y * 310 + z * 420), y + k * 0.6 * Math.sin(x * 390 + z * 350 + 1), z * (1 + 0.9 * free) + k * Math.sin(x * 330 + y * 270 + 2));
  }
  rag.computeVertexNormals();
  const cloth = paint(128, 256, (g, r) => {
    // Along the rag: soaked in the neck, burnt black in the middle where the flame sits, dirty at the end.
    const f = g.createLinearGradient(0, 256, 0, 0);
    f.addColorStop(0, '#b9a26c'); f.addColorStop(0.36, '#a8915f'); f.addColorStop(0.5, '#2b2119'); f.addColorStop(0.66, '#120d0a'); f.addColorStop(0.8, '#5d5140'); f.addColorStop(1, '#a79c84');
    g.fillStyle = f; g.fillRect(0, 0, 128, 256);
    for (let i = 0; i < 900; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '20,14,8' : '235,220,190'},${r() * 0.16})`; g.fillRect(r() * 128, r() * 256, 1 + r() * 9, 1); }
  });
  if (cloth) cloth.center.set(0.5, 0.5), (cloth.rotation = -Math.PI / 2);
  const lab = label(512, 256, '#d9cfae', (g) => {
    g.fillStyle = '#23313f'; g.fillRect(0, 18, 512, 12); g.fillRect(0, 226, 512, 12); g.font = '700 64px Georgia, serif'; g.textAlign = 'center';
    for (const x of [128, 384]) { g.fillText('Cutting', x, 104); g.font = '30px Georgia, serif'; g.fillText('dry gin', x, 150); g.fillText('70 cl', x, 196); g.font = '700 64px Georgia, serif'; }
  });
  const flame = new Mesh(new PlaneGeometry(1, 1), wickMaterial()), at = flame.geometry.attributes.position;
  for (let i = 0; i < at.count; i++) at.setXYZ(i, WICK.x, WICK.y, WICK.z);
  flame.name = 'flame'; flame.userData.flame = true;
  return group(
    mesh(lathe(petrol, 28), gloss(0xc07a1c, 0.05, 1, { transparent: true, opacity: 0.86 })),
    shell(mesh(lathe(outline, 32), clearGlass()), 0.003),
    mesh(new CylinderGeometry(0.0419, 0.0419, 0.07, 28, 1, true), std(lab ? 0xffffff : 0xd9cfae, 0.75, 0, { map: lab, side: DoubleSide }), 0, -0.07),
    mesh(rag, std(cloth ? 0xffffff : 0x8d7b55, 0.95, 0, { map: cloth, side: DoubleSide })),
    flame,
  );
}
