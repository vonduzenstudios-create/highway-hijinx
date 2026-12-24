import { BufferAttribute, BufferGeometry } from 'three';
import { Builder, rbox, tube, type BodyGeometry } from './bodyMesh';
import { smin } from './curves';
import { solid } from './mesher';
import { Mat, partId, shapeFor } from './shape';
import type { VehicleSpec } from './spec';

/**
 * What turns the sedan into a patrol car: a light bar on the roof, a push bumper at the front and black and white
 * paint. Made up, so it belongs to no real force. The fittings are added to the finished body, so they cost no building time.
 */

/** Rows of the sheet of number plates. The last one, at the bottom, holds the lettering. */
export const SHEET_ROWS = 9;

/** How bright one side of the light bar is at a moment, 0..1: three quick blinks on one side, then on the other. */
export function strobe(time: number, slot: number, side: 0 | 1): number {
  const t = (time * 2.1 + slot * 0.37) % 1, mine = side ? t >= 0.5 : t < 0.5;
  // Between blinks a little stays lit, so the bar never looks switched off.
  return mine && ((t % 0.5) * 6) % 1 < 0.6 ? 1 : 0.06;
}

/** Paint scheme and lettering of the shell, by place on the pristine car. */
export const liveryGlsl = /* glsl */ `
/** White doors and roof on a black car, with the word along both sides. */
vec3 hhLivery(vec3 p, vec3 n) {
  vec3 black = vPaint, white = vec3(.8);
  // Doors: from the front wheel to the rear one, below the windows. Roof: everything above them.
  float side = step(.45, abs(n.x)), px = max(length(fwidth(p)), .002);
  float door = smoothstep(px, -px, abs(p.z + .22) - .905) * step(.5, abs(p.x)), roof = smoothstep(-px, px, p.y - uCab.x - .02) * step(p.z, uCab.z + .1) * smoothstep(-px, px, p.z - uCab.y + .1);
  vec3 c = mix(black, white, max(door, roof));
  // The word reads forwards from either side.
  vec2 uv = vec2(.5 - (p.z + .22) * sign(p.x) / 1.2, (p.y - .6) / .25);
  if (side > .5 && uv.x > 0. && uv.x < 1. && uv.y > 0. && uv.y < 1.) c = mix(c, vec3(.012, .02, .05), texture2D(uPlates, vec2(uv.x, uv.y / ${SHEET_ROWS}.)).r);
  // A blue line under it.
  c = mix(c, vec3(.01, .05, .3), door * side * smoothstep(px, 0., abs(p.y - .545) - .018));
  return c;
}
`;

/** Draws the word into its row of the plate sheet, white on black. */
export function letter(g: CanvasRenderingContext2D, y: number, width: number, height: number): void {
  g.fillStyle = '#000'; g.fillRect(0, y, width, height);
  g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = '900 150px "Arial Black", Arial, "Liberation Sans", sans-serif';
  // Stretched to fill the row whatever font the computer has.
  g.save(); g.translate(width / 2, y + height * 0.55); g.scale((width * 0.94) / g.measureText('POLICE').width, 1);
  g.fillText('POLICE', 0, 0); g.restore();
  g.textBaseline = 'alphabetic';
}

function fittings(s: VehicleSpec, shell: Builder, lod: number): void {
  const sh = shapeFor(s), fine = lod === 0, z = (s.roofFront + s.roofRear) / 2 + 0.08, y = sh.topY(z), cell = lod === 0 ? 0.03 : 0.05;
  // Light bar: swept back a little toward its ends, on a black base with two feet.
  const bar = (cy: number, w: number, h: number, l: number, r: number) => { const b = rbox(0, cy, z, w, h, l, r); return (a: number, q: number, c: number) => b(a, q, c + 0.09 * a * a); };
  const base = bar(y + 0.05, 1.16, 0.035, 0.29, 0.015), dome = bar(y + 0.107, 1.14, 0.095, 0.26, 0.035);
  const box = (h0: number, h1: number): [number[], number[]] => [[-0.66, h0, z - 0.28], [0.66, h1, z + 0.22]];
  // A gap in the middle keeps red and blue apart.
  const lens = solid((a, b, c) => Math.max(dome(a, b, c), 0.09 - Math.abs(a)), ...box(y + 0.03, y + 0.19), cell);
  shell.add(lens, 0, Mat.beacon);
  shell.add(solid((a, b, c) => Math.max(dome(a, b, c) + 0.012, Math.abs(a) - 0.1), [-0.2, y + 0.03, z - 0.2], [0.2, y + 0.19, z + 0.2], Math.max(cell, 0.05)), 0, Mat.plastic);
  shell.add(solid((a, b, c) => Math.min(base(a, b, c), rbox(0.46, y + 0.01, z, 0.07, 0.09, 0.16, 0.01)(Math.abs(a), b, c)), ...box(y - 0.05, y + 0.09), Math.max(cell, 0.045)), 0, Mat.plastic);
  if (lod > 1) return;
  // Push bumper: two uprights and three bars in front of the grille, with a blinker in each corner.
  const hl = s.length / 2, front = partId('bumperF'), f = hl + 0.1, seg = fine ? 10 : 6;
  for (const k of [1, -1]) {
    shell.add(solid(rbox(k * 0.3, 0.5, f, 0.045, 0.46, 0.09, 0.018), [k * 0.3 - 0.05, 0.24, f - 0.08], [k * 0.3 + 0.05, 0.76, f + 0.08], Math.max(cell * 0.7, 0.03)), front, Mat.plastic);
    if (fine) shell.add(tube([[k * 0.3, 0.38, f], [k * 0.3, 0.38, hl - 0.12]], 0.02, 6), front, Mat.plastic);
    shell.add(solid(rbox(k * 0.2, 0.665, f + 0.02, 0.13, 0.04, 0.03, 0.01), [k * 0.2 - 0.08, 0.63, f - 0.01], [k * 0.2 + 0.08, 0.7, f + 0.05], 0.03), front, Mat.beacon);
  }
  for (const [h, w] of [[0.7, 0.3], [0.5, 0.52], [0.33, 0.3]]) {
    const path = w > 0.4 ? [[-w, h, f - 0.13], [-0.34, h, f], [0.34, h, f], [w, h, f - 0.13]] : [[-w, h, f], [w, h, f]];
    shell.add(tube(path, 0.024, seg), front, Mat.plastic);
  }
  if (!fine) return;
  // Spotlight by the driver's mirror, and two aerials on the boot.
  const mz = s.cowl - 0.12, mx = sh.halfAt(s.beltY + 0.12, mz) + 0.03, my = s.beltY + 0.13;
  shell.add(solid((a, b, c) => smin(Math.max(Math.hypot(a - mx, b - my) - 0.065, Math.abs(c - mz - 0.06) - 0.05), Math.hypot(a - mx, b - my, c - mz) - 0.05, 0.03), [mx - 0.09, my - 0.09, mz - 0.07], [mx + 0.09, my + 0.09, mz + 0.13], 0.022), 0, Mat.chrome);
  for (const k of [0.32, -0.32]) { const tz = s.deck - 0.12, ty = sh.topY(tz) - 0.02; shell.add(tube([[k, ty, tz], [k, ty + 0.3, tz - 0.05], [k, ty + 0.58, tz - 0.15]], 0.005, 5), partId('trunk'), Mat.rubber); }
}

/** Two bodies in one. `extra` goes in after the first `at` indices of `g`, because what follows them may be hidden. */
function join(g: BufferGeometry, extra: BufferGeometry, at: number): BufferGeometry {
  const out = new BufferGeometry(), n = g.attributes.position.count, a = g.index!.array, b = extra.index!.array;
  for (const k of Object.keys(g.attributes)) {
    const p = g.attributes[k], q = extra.attributes[k], d = new Float32Array(p.array.length + q.array.length);
    d.set(p.array as Float32Array); d.set(q.array as Float32Array, p.array.length);
    out.setAttribute(k, new BufferAttribute(d, p.itemSize));
  }
  const many = n + extra.attributes.position.count > 65535, idx = many ? new Uint32Array(a.length + b.length) : new Uint16Array(a.length + b.length);
  idx.set(a.subarray(0, at)); idx.set(a.subarray(at), at + b.length);
  for (let i = 0; i < b.length; i++) idx[at + i] = b[i] + n;
  out.setIndex(new BufferAttribute(idx, 1));
  return out;
}

/** The plain body with the fittings on. */
export function fitted(plain: BodyGeometry, s: VehicleSpec, lod: number): Pick<BodyGeometry, 'shell' | 'covered'> {
  const b = new Builder();
  fittings(s, b, lod);
  const extra = b.finish(s);
  return { shell: join(plain.shell, extra, plain.covered), covered: plain.covered + extra.index!.count };
}

/** The shape that throws the shadow, light bar included. */
export function fittedShade(plain: BufferGeometry, s: VehicleSpec): BufferGeometry {
  const b = new Builder();
  fittings(s, b, 3);
  return join(plain, b.finish(s), plain.index!.count);
}
