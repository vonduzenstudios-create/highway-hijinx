import {
  BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CylinderGeometry, Group, Mesh, MeshStandardMaterial, PlaneGeometry, SRGBColorSpace, type Material, type Object3D,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Surface } from '../graphics/surfaces';
import { worldMaterial } from '../world/materials';
import { HOUSE, PATH, YARD } from '../world/yard';
import type { Things } from './things';

/** Height of the porch, and so of the doorstep. */
export const PORCH = YARD.y + 0.42;
/** The doorstep: the middle of the threshold. He comes out of it toward +z. */
export const DOOR = { x: HOUSE.door, y: PORCH, z: HOUSE.z1, w: 0.94, h: 2.08 };
const EAVES = PORCH + 2.75, RISE = 2.9, OVER = 0.45;

const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new BoxGeometry(w, h, d).translate(x, y, z);
const merged = (parts: BufferGeometry[]) => mergeGeometries(parts.map((g) => { const n = g.index ? g.toNonIndexed() : g; n.deleteAttribute('uv'); return n; }))!;
/** A flat piece through corners given in order, facing the way they turn. */
const flat = (...p: [number, number, number][]) => {
  const g = new BufferGeometry(), t = p.slice(2).flatMap((c, i) => [p[0], p[i + 1], c]);
  g.setAttribute('position', new BufferAttribute(new Float32Array(t.flat()), 3)); g.computeVertexNormals();
  return g;
};

/** His house, run down and dark, in the clearing by the road. Stands in the real world but is only drawn when he is home. */
export class House {
  readonly group = new Group();
  private readonly leaf = new Group();
  /** What the delivery left on the porch. */
  readonly step = new Group();

  constructor(things: Things, surf: Record<'siding' | 'slates' | 'concrete', Surface>) {
    const g = this.group, { x0, x1, z0, z1, door, porch } = HOUSE, put = (geo: BufferGeometry, m: Material, to: Object3D = g) => { const o = new Mesh(geo, m); o.castShadow = o.receiveShadow = true; to.add(o); return o; };
    const siding = worldMaterial('house-siding', { a: surf.siding }, /* glsl */ `
      s = hhTake(aC, aN, uv / 1.57); float big = hhF(uv * .5), low = p.y - ${PORCH.toFixed(2)};
      s.c = mix(s.c * 1.5, vec3(dot(s.c, vec3(.33))) * vec3(1.35, 1.5, 1.55), .45) * (.75 + .5 * big);
      // Paint that is left in patches, and green where the rain splashes.
      s.c = mix(s.c, vec3(.17, .21, .215) * (.7 + .6 * hhN(uv * vec2(3., 40.))), smoothstep(.42, .62, hhF(uv * vec2(.8, 2.6) + 3.)) * .75);
      s.c = mix(s.c, vec3(.06, .075, .035), smoothstep(.9, 0., low + big * .8 - .3) * .6); s.r = .85;`, 'stone', { bump: 1.2 });
    const slates = worldMaterial('house-slates', { a: surf.slates }, 's = hhTake(aC, aN, uv / vec2(3., 2.25)); s.c *= .55 + .4 * hhF(uv * .7); s.c = mix(s.c, vec3(.07, .085, .035), smoothstep(.6, .8, hhF(uv * 1.3 + 5.)) * .6); s.r = .75;', 'stone', { bump: 1.3 });
    const stone = worldMaterial('house-stone', { a: surf.concrete }, /* glsl */ `s = hhTake(aC, aN, uv / 1.7); s.c *= .62 + .35 * hhF(uv * 2.); s.r = .9;
      if (N.y > .8) { float j = hhBand(mod(p.z, 1.) - .5, .012); s.c *= 1. - .6 * j; s.c = mix(s.c, vec3(.07, .085, .04), smoothstep(.5, .75, hhF(uv * 3.)) * .5); }`, 'stone');
    const boards = worldMaterial('house-boards', { a: surf.siding }, 's = hhTake(aC, aN, uv.yx / 1.1); s.c *= vec3(1.35, 1.25, 1.1) * (.8 + .4 * hhF(uv * 2.)); s.r = .8;', 'none');
    const white = worldMaterial('house-trim', { a: surf.siding }, 's = hhTake(aC, aN, uv.yx / 1.3); float w = smoothstep(.30, .5, hhF(uv * vec2(7., 5.)) * .7 + hhN(uv * 60.) * .3 + .12); s.c = mix(s.c * 1.2, vec3(.50, .49, .44) * (.8 + .3 * hhF(uv)), w); s.n *= .4; s.r = .7;', 'none');
    const dark = new MeshStandardMaterial({ color: 0x050506, roughness: 1 });

    const mid = (z0 + z1) / 2, peak = EAVES + RISE, base = YARD.y - 0.6, dw = DOOR.w / 2 + 0.02, dh = DOOR.h + 0.02;
    // Walls. The front one leaves out the door and two windows.
    const windows = [-91.9, -84.1], ww = 0.62, wy0 = PORCH + 0.85, wy1 = PORCH + 2.05;
    const front: BufferGeometry[] = [], xs = [x0, windows[0] - ww, windows[0] + ww, door - dw, door + dw, windows[1] - ww, windows[1] + ww, x1];
    for (let i = 0; i + 1 < xs.length; i++) {
      const [a, b] = [xs[i], xs[i + 1]], w = b - a, x = (a + b) / 2, t = 0.16;
      if (i === 1 || i === 5) { front.push(box(w, wy0 - base, t, x, (wy0 + base) / 2, z1 - t / 2), box(w, EAVES - wy1, t, x, (wy1 + EAVES) / 2, z1 - t / 2)); continue; }
      if (i === 3) { front.push(box(w, EAVES - PORCH - dh, t, x, (EAVES + PORCH + dh) / 2, z1 - t / 2)); continue; }
      front.push(box(w, EAVES - base, t, x, (EAVES + base) / 2, z1 - t / 2));
    }
    for (const [x, s] of [[x0, -1], [x1, 1]] as const) {
      const c: [number, number, number][] = [[x, base, z1], [x, EAVES, z1], [x, peak, mid], [x, EAVES, z0], [x, base, z0]];
      front.push(flat(...(s > 0 ? c.reverse() : c).map((p) => p) as [number, number, number][]));
    }
    front.push(box(x1 - x0, EAVES - base, 0.1, (x0 + x1) / 2, (EAVES + base) / 2, z0));
    put(merged(front), siding);
    // Two slopes with a little thickness, a ridge, and a chimney.
    const roof: BufferGeometry[] = [], half = (z1 - z0) / 2 + OVER, drop = (OVER * RISE) / ((z1 - z0) / 2), a = x0 - OVER, b = x1 + OVER, lo = EAVES - drop;
    roof.push(flat([a, lo, mid + half], [b, lo, mid + half], [b, peak + 0.02, mid], [a, peak + 0.02, mid]), flat([b, lo, mid - half], [a, lo, mid - half], [a, peak + 0.02, mid], [b, peak + 0.02, mid]));
    const pz = z1 + porch + 0.3, px0 = door - 3.1, px1 = door + 3.1, py = PORCH + 2.42;
    roof.push(flat([px0, py, pz], [px1, py, pz], [px1, EAVES + 0.12, z1 - 0.1], [px0, EAVES + 0.12, z1 - 0.1]));
    put(merged(roof), slates);
    put(merged([flat([a, lo - 0.1, mid + half], [a, peak - 0.1, mid], [b, peak - 0.1, mid], [b, lo - 0.1, mid + half]), flat([px0, py - 0.07, pz], [px0, EAVES + 0.05, z1], [px1, EAVES + 0.05, z1], [px1, py - 0.07, pz])]), boards);
    put(merged([box(0.75, 2.2, 0.6, x0 + 2.4, peak + 0.1, mid - 0.8), box(0.9, 0.1, 0.75, x0 + 2.4, peak + 1.2, mid - 0.8)]), stone);

    // The porch: boards, steps, posts and rails.
    const deck: BufferGeometry[] = [], n = 12, dx0 = door - 2.9, dx1 = door + 2.9;
    for (let i = 0; i < n; i++) deck.push(box(dx1 - dx0, 0.04, porch / n - 0.008, door, PORCH - 0.02, z1 + ((i + 0.5) * porch) / n));
    deck.push(box(dx1 - dx0, 0.4, 0.04, door, PORCH - 0.25, z1 + porch - 0.03));
    for (const x of [dx0, dx1]) deck.push(box(0.04, 0.4, porch, x, PORCH - 0.25, z1 + porch / 2));
    put(merged(deck), boards);
    const high = PORCH - YARD.y, steps = 3;
    put(merged([...Array.from({ length: steps - 1 }, (_, i) => box(1.7, high * (1 - (i + 1) / steps) + 0.3, 0.3, door, YARD.y + (high * (1 - (i + 1) / steps) - 0.3) / 2, z1 + porch + 0.15 + i * 0.3)),
      box(PATH.x1 - PATH.x0, 0.3, PATH.z1 - (z1 + porch + 0.6), door, YARD.y - 0.115, (PATH.z1 + z1 + porch + 0.6) / 2)]), stone);
    const trim: BufferGeometry[] = [];
    for (const x of [dx0 + 0.08, door - 0.95, door + 0.95, dx1 - 0.08]) trim.push(box(0.1, py - PORCH, 0.1, x, (py + PORCH) / 2 - 0.05, z1 + porch - 0.1));
    trim.push(box(px1 - px0 - 0.2, 0.16, 0.08, door, py - 0.12, z1 + porch - 0.1));
    for (const s of [-1, 1]) {
      const from = s < 0 ? dx0 + 0.08 : door + 0.95, to = s < 0 ? door - 0.95 : dx1 - 0.08;
      for (const y of [0.12, 0.86]) trim.push(box(to - from, 0.05, 0.06, (from + to) / 2, PORCH + y, z1 + porch - 0.1));
      for (let x = from + 0.13; x < to - 0.05; x += 0.125) if (Math.abs(x - from - 1.13) > 0.05) trim.push(box(0.03, 0.72, 0.03, x, PORCH + 0.49, z1 + porch - 0.1));
    }
    // Corners, gutter boards, frames round door and windows.
    for (const x of [x0, x1]) trim.push(box(0.14, EAVES - YARD.y, 0.14, x, (EAVES + YARD.y) / 2, z1 - 0.05));
    trim.push(box(b - a, 0.16, 0.03, (a + b) / 2, lo - 0.05, mid + half + 0.005));
    for (const x of [a, b]) { const l = Math.hypot(half, peak - lo), r = Math.atan2(peak - lo, half); trim.push(new BoxGeometry(0.03, 0.18, l).rotateX(r).translate(x, (peak + lo) / 2 - 0.05, mid + half / 2)); }
    const frame = (x: number, y0: number, y1: number, w: number, sill: boolean) => { const h = y1 - y0; for (const s of [-1, 1]) trim.push(box(0.1, h + 0.1, 0.05, x + s * (w + 0.05), (y0 + y1) / 2, z1 + 0.02)); trim.push(box(2 * w + 0.24, 0.12, 0.06, x, y1 + 0.06, z1 + 0.025)); if (sill) trim.push(box(2 * w + 0.28, 0.06, 0.12, x, y0 - 0.03, z1 + 0.04)); };
    frame(door, PORCH, PORCH + dh, dw, false);
    for (const x of windows) { frame(x, wy0, wy1, ww, true); trim.push(box(0.035, wy1 - wy0, 0.03, x, (wy0 + wy1) / 2, z1 - 0.06), box(2 * ww, 0.05, 0.035, x, (wy0 + wy1) / 2, z1 - 0.055)); }
    put(merged(trim), white);
    const pane = new MeshStandardMaterial({ color: 0x0a0c0e, roughness: 0.06, metalness: 0.6 });
    put(merged(windows.map((x) => box(2 * ww, wy1 - wy0, 0.01, x, (wy0 + wy1) / 2, z1 - 0.08))), pane);

    // The door swings inward, into a dark hall.
    const hall = merged([box(1.6, 0.02, 2.4, door, PORCH - 0.01, z1 - 1.3), box(1.6, 2.6, 0.02, door, PORCH + 1.3, z1 - 2.5), box(0.02, 2.6, 2.4, door - 0.8, PORCH + 1.3, z1 - 1.3), box(0.02, 2.6, 2.4, door + 0.8, PORCH + 1.3, z1 - 1.3), box(1.6, 0.02, 2.4, door, PORCH + 2.6, z1 - 1.3)]);
    put(hall, dark);
    const l = this.leaf; l.position.set(door - DOOR.w / 2, PORCH, z1 - 0.07); g.add(l);
    const red = worldMaterial('house-door', { a: surf.siding }, 's = hhTake(aC, aN, p.yx / 1.9); s.c = vec3(.17, .018, .02) * (.6 + 6. * dot(s.c, vec3(.33))); s.n *= .5; s.r = .42;', 'none');
    const W = DOOR.w, H = DOOR.h, panels: BufferGeometry[] = [box(W, H, 0.035, W / 2, H / 2, 0)];
    for (const [y, h] of [[0.22, 0.62], [1.0, 0.92]] as const) for (const x of [0.12, 0.52]) { const w = 0.3; panels.push(box(w, 0.03, 0.02, x + w / 2, y, 0.02), box(w, 0.03, 0.02, x + w / 2, y + h, 0.02), box(0.03, h, 0.02, x, y + h / 2, 0.02), box(0.03, h, 0.02, x + w, y + h / 2, 0.02)); }
    put(merged(panels), red, l);
    const brass = new MeshStandardMaterial({ color: 0xa98540, roughness: 0.3, metalness: 1 });
    put(merged([new CylinderGeometry(0.028, 0.02, 0.05, 16).rotateX(Math.PI / 2).translate(W - 0.07, 1.0, 0.045), box(0.05, 0.16, 0.006, W - 0.07, 1.02, 0.02), box(0.22, 0.035, 0.006, W / 2, 0.93, 0.02)]), brass, l);
    put(merged([box(0.05, 0.09, 0.02, door + dw + 0.2, PORCH + 1.15, z1 + 0.01), new CylinderGeometry(0.012, 0.012, 0.012, 12).rotateX(Math.PI / 2).translate(door + dw + 0.2, PORCH + 1.15, z1 + 0.024)]), brass);

    const mat = new Mesh(new PlaneGeometry(0.8, 0.5).rotateX(-Math.PI / 2), new MeshStandardMaterial({ map: doormat(), roughness: 1 })); mat.position.set(door, PORCH + 0.012, z1 + 0.36); mat.receiveShadow = true; g.add(mat);
    things.put('sconce', g, door - dw - 0.28, PORCH + 1.62, z1);
    things.put('planter', g, door - 2.15, PORCH, z1 + 0.32); things.put('hose', g, x1 - 0.55, PORCH + 0.9, z1);
    things.put('bag', g, door + 2.35, PORCH, z1 + 0.45, 1); things.put('bag', g, door + 1.95, PORCH, z1 + 0.35, 2.6);
    // Letterbox at the road, with the number.
    const lx = PATH.x0 - 0.5, lz = -3.7;
    put(merged([box(0.09, 1.0, 0.09, lx, YARD.y + 0.5, lz)]), boards);
    const tin = new MeshStandardMaterial({ color: 0x2c3a36, roughness: 0.4, metalness: 0.6 }); put(merged([box(0.17, 0.12, 0.44, lx, YARD.y + 1.06, lz), new CylinderGeometry(0.085, 0.085, 0.44, 18, 1, false, 0, Math.PI).rotateX(-Math.PI / 2).rotateZ(Math.PI / 2).translate(lx, YARD.y + 1.12, lz)]), tin);

    this.step.position.set(door, PORCH, z1); g.add(this.step);
    this.open = 0;
  }

  /** How far the door stands open, 0..1. */
  set open(k: number) { this.leaf.rotation.y = k * 1.75; }
}

const doormat = (): CanvasTexture => {
  const c = document.createElement('canvas'); c.width = 512; c.height = 320;
  const g = c.getContext('2d')!; g.fillStyle = '#4b3a26'; g.fillRect(0, 0, 512, 320);
  for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(${i % 2 ? '20,14,8' : '150,120,80'},.22)`; g.fillRect((i * 97.3) % 512, (i * 53.7) % 320, 2, 5); }
  g.fillStyle = '#15100a'; g.font = '900 92px Arial, sans-serif'; g.textAlign = 'center'; g.fillText('GO', 256, 140); g.fillText('AWAY', 256, 242);
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 8;
  return t;
};
