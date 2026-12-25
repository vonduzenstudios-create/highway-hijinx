import { Builder, faceZ, fillBody, LODS, mechanics, rbox, tube, type BodyGeometry } from './bodyMesh';
import { block } from './cabin';
import { sat } from './curves';
import { HOUSE, type HouseWindow } from './house';
import { solid, type Pt, type Tris } from './mesher';
import { HULL, Mat, partId, shapeFor, type PartName } from './shape';
import { BIG, type VehicleSpec } from './spec';
import { clip, disc, endWall, pieces, rod, sheet, sideWall, slab } from './walls';

/**
 * The looks of semi trucks, trailers, coaches, motorhomes, campers and boats. Cabs and the coach come out of the same
 * distance fields as cars. Everything with flat walls is put together from sheets, bars and boxes, all in the frame of
 * the finished vehicle, so it bends with its crash structure like any car body. Lines, rivets and lettering are drawn
 * by the shader (`livery.ts`).
 */
const both = [1, -1] as const;
/** Size of the pieces of large flat walls, and how round round things are, per level of detail. */
const CELL = [0.16, 0.34, 0.65, 1.3], ROUND = [18, 12, 8, 6];

/** One model under construction. */
class Kit {
  readonly shell = new Builder(); readonly glass = new Builder();
  readonly cell: number; readonly round: number;
  constructor(readonly s: VehicleSpec, readonly lod: number) { this.cell = CELL[lod]; this.round = ROUND[lod]; }
  add(t: Tris, mat: number, part: PartName = 'shell'): void { this.shell.add(t, partId(part), mat); }
  /** The same on the left and on the right. */
  pair(f: (k: 1 | -1) => Tris, mat: number, part: PartName = 'shell'): void { for (const k of both) this.add(f(k), mat, part); }
  box(c: number[], size: number[], mat: number, r = 0.008, tilt = 0, part: PartName = 'shell'): void { this.add(block(c, size, this.lod ? Math.min(r, 0.01) : r, tilt), mat, part); }
  /** One in the middle of each side. */
  boxes(c: number[], size: number[], mat: number, r = 0.008, tilt = 0): void { for (const k of both) this.box([c[0] * k, c[1], c[2]], size, mat, r, tilt); }
  rod(a: readonly number[], b: readonly number[], r: number, mat: number, part: PartName = 'shell'): void { this.add(rod(a as never, b as never, r, r < 0.03 ? Math.min(8, this.round) : this.round), mat, part); }
  /** A round rear lamp, or a square one. Lights up with the brakes. */
  lamp(x: number, y: number, z: number, r: number): void {
    this.shell.add(disc([x, y, z], [0, 0, -1], r, Math.max(8, this.round)), 0, Mat.tail, undefined, (q) => q.u);
  }
  /** Small position lights: a row of them at (x, y, z). Red at the back, amber elsewhere. */
  markers(at: readonly (readonly [number, number, number])[], size: readonly number[]): void { if (this.lod < 3) for (const c of at) this.box([...c], [...size], Mat.marker, 0.006); }
  plate(x: number, y: number, z: number): void {
    const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => ({ ...PLAIN, x: x - a * 0.153, y: y + b * 0.077, z, nz: -1, u: (a + 1) / 2, side: (b + 1) / 2 }));
    this.shell.add([c[0], c[1], c[2], c[0], c[2], c[3]], 0, Mat.plate, (q) => q.side, (q) => q.u);
  }
  finish(covered: number): BodyGeometry { return { shell: this.shell.finish(this.s), glass: this.glass.finish(this.s), belly: 0, covered }; }
}
const PLAIN: Pt = { x: 0, y: 0, z: 0, nx: 0, ny: 0, nz: 0, side: 0, top: 0, nose: 0, tail: 0, low: 0, gs: 0, roof: 0, ws: 0, bk: 0, cab: 0, u: 0, gen: 0, val: 0 };

export function buildBig(s: VehicleSpec, lod: number): BodyGeometry {
  const k = new Kit(s, lod), at = MODELS[s.id](k);
  return k.finish(at ?? k.shell.idx.length);
}

/** The front of another model, up to its back wall or as far as `keep` says. Returns where the engine begins. */
function front(k: Kit, keep?: (q: Pt) => number): void {
  const { of, z } = k.s.front!, d = LODS[k.lod];
  fillBody(k.shell, k.glass, of, d, { keep, cell: d.cell * (of.id === 'semiCab' ? 1.5 : 1.25) });
  k.shell.shift(z); k.glass.shift(z);
}
/** What lies under the bonnet. Comes last, because it is only drawn once something is open. */
function engine(k: Kit): number {
  const at = k.shell.idx.length;
  if (k.lod) return at;
  const b = new Builder(), { of, z } = k.s.front!, n = k.shell.pos.length / 3;
  mechanics(b, shapeFor(of), true); b.shift(z);
  k.shell.pos.push(...b.pos); k.shell.nor.push(...b.nor); k.shell.info.push(...b.info);
  for (const i of b.idx) k.shell.idx.push(i + n);
  return at;
}

/** Beams, axles and springs under a truck or trailer. */
function axle(k: Kit, z: number, half: number, y: number, top: number): void {
  if (k.lod > 2) return;
  k.rod([half, y, z], [-half, y, z], 0.065, Mat.steel);
  if (k.lod) return;
  k.boxes([0.45, y + 0.12, z], [0.1, 0.09, 0.95], Mat.steel, 0.02);
  for (const e of both) k.rod([e * 0.45, y + 0.1, z - 0.32], [e * 0.45, top, z - 0.32], 0.09, Mat.rubber);
  k.boxes([half - 0.12, y, z], [0.06, 0.34, 0.34], Mat.steel, 0.06);
}

function semi(k: Kit): number {
  const { lod, round } = k;
  front(k);
  // Frame, with the plate the trailer rests on.
  k.boxes([0.42, 0.9, -0.85], [0.09, 0.28, 6.2], Mat.plastic, 0.012);
  for (const z of lod ? [-3.9] : [-3.9, -2.65, -1.4]) k.box([0, 0.9, z], [0.76, 0.2, 0.1], Mat.plastic, 0.01);
  const plate = solid((x, y, z) => {
    const a = z + 2.6, slot = Math.max(Math.abs(x) - 0.05 - 0.12 * sat(-a / 0.4), a - 0.05);
    return Math.max(Math.hypot(Math.max(Math.abs(x) - 0.28, 0), Math.max(Math.abs(a) - 0.22, 0)) - 0.2, Math.abs(y - 1.13 - Math.min(0, a + 0.1) * 0.28) - 0.03, -slot);
  }, [-0.56, 0.95, -3.1], [0.56, 1.24, -2.1], [0.045, 0.09, 0.16, 0.3][lod]);
  k.add(plate, Mat.steel);
  k.box([0, 1.06, -2.6], [0.8, 0.1, 0.5], Mat.steel, 0.02);
  axle(k, -2.0, 0.95, 0.5, 0.8); axle(k, -3.3, 0.95, 0.5, 0.8); axle(k, 2.775, 0.95, 0.5, 0.8);
  if (lod < 3) k.pair((e) => sheet(8, 1, (u, v) => { const a = -0.25 + u * (Math.PI + 0.5) * 0.5; return [e * (0.62 + 0.62 * v), 0.52 + Math.sin(a) * 0.6, -3.3 - Math.cos(a) * 0.6]; }, [0, 1, -1]), Mat.plastic);
  // Tanks under the cab, with steps in front of them.
  for (const e of both) {
    k.rod([e * 0.93, 0.7, -0.68], [e * 0.93, 0.7, 0.98], 0.3, Mat.chrome);
    if (lod < 2) for (const z of [-0.3, 0.6]) k.add(tube([[e * 0.93, 0.7, z - 0.03], [e * 0.93, 0.7, z + 0.03]], 0.306, round), Mat.rubber);
    k.box([e * 0.98, 0.62, 1.36], [0.42, 0.42, 0.62], Mat.plastic, 0.03);
    if (lod < 2) for (const y of [0.52, 0.84]) k.box([e * 1.12, y, 1.36], [0.2, 0.03, 0.56], Mat.chrome, 0.008);
    // Stacks behind the sleeper: guard below, bright pipe above, its end cut at a slant.
    k.rod([e * 1.04, 1.0, -1.02], [e * 1.04, 2.5, -1.02], 0.105, Mat.chrome);
    k.add(tube([[e * 1.04, 2.45, -1.02], [e * 1.04, 3.75, -1.02], [e * 1.04, 3.95, -1.1]], 0.065, round), Mat.chrome);
    k.add(tube([[e * 1.04, 3.95, -1.1], [e * 1.04, 3.6, -1.02]], 0.055, round), Mat.rubber);
    // Rear lamps and mud flaps.
    k.box([e * 0.62, 0.86, -3.98], [0.5, 0.16, 0.06], Mat.plastic, 0.01);
    for (const x of [0.5, 0.72]) k.lamp(e * x, 0.86, -4.012, 0.06);
    if (lod < 3) k.box([e * 0.92, 0.42, -3.95], [0.6, 0.62, 0.012], Mat.rubber, 0.002);
    if (lod < 2) k.add(tube([[e * 0.35, 1.45, -0.9], [e * 0.25, 1.28, -1.4], [e * 0.12, 1.42, -1.9]], 0.018, 6), e > 0 ? Mat.beacon : Mat.rubber);
  }
  k.box([0, 0.9, -1.15], [0.8, 0.03, 0.55], Mat.chrome, 0.006);
  // Bright bars across the grille.
  if (lod < 2) {
    const { of, z: at } = k.s.front!, cab = shapeFor(of), [gw, g0, g1] = cab.d.grille;
    for (let i = 0, n = lod ? 4 : 8; i < n; i++) {
      const y = g0 + 0.06 + ((g1 - g0 - 0.12) * i) / (n - 1), w = gw * of.width * 0.5 - 0.05;
      k.add(tube(Array.from({ length: 9 }, (_, j) => { const x = w * (j / 4 - 1); return [x, y, faceZ(cab, x, y, 1) + at - 0.004]; }), lod ? 0.018 : 0.012, 6), Mat.chrome, 'hood');
    }
  }
  // Air horns and lamps on the roof, a visor over the windscreen.
  const sh = shapeFor(k.s.front!.of), dz = k.s.front!.z, top = (z: number) => sh.topY(z - dz);
  k.markers([-0.62, -0.31, 0, 0.31, 0.62].map((x) => [x, top(1.42) + 0.005 - 0.09 * x * x, 1.44]), [0.09, 0.035, 0.05]);
  if (lod < 2) for (const e of both) { const z = 1.12, y = top(z) + 0.05; k.rod([e * 0.86, y - 0.03, z + 0.18], [e * 0.86, y + 0.02, z - 0.3], 0.03, Mat.chrome); k.add(disc([e * 0.86, y - 0.03, z + 0.182], [0, 0, 1], 0.06, round), Mat.chrome); }
  const cowl = (u: number, back: number, y: number) => 1.72 + back - 0.2 * u * u * 1.0 + y;
  if (lod < 3) k.add(sheet(8, 2, (u, v) => { const x = (u * 2 - 1) * 0.98; return [x, 2.86 - 0.12 * v - 0.05 * x * x, cowl(x, 0.02, 0.17 * v)]; }, [0, 0.6, 1]), Mat.paint);
  if (lod < 2) k.add(sheet(8, 2, (u, v) => { const x = (u * 2 - 1) * 0.98; return [x, 2.855 - 0.12 * v - 0.05 * x * x, cowl(x, 0.0, 0.17 * v)]; }, [0, -0.6, -1]), Mat.plastic);
  // Behind the seats hangs the curtain of the bunk.
  if (lod < 2) {
    k.add(sheet(lod ? 12 : 48, 1, (u, v) => [(u * 2 - 1) * 1.1, 1.12 + 1.75 * v, 0.62 + (lod ? 0 : 0.03 * Math.sin(u * 75))], [0, 0, 1]), Mat.lining);
    k.add(endWall(1, 0.6, -1.1, 1.1, 2.8, 3.4, 0.6), Mat.lining);
  }
  return engine(k);
}

/** Two halves of a pair of doors at the back, with rods and handles. */
function barnDoors(k: Kit, z: number, half: number, y0: number, y1: number): void {
  for (const e of both) {
    const part: PartName = e > 0 ? 'trunk' : 'barnR', x0 = e > 0 ? 0.008 : -half, x1 = e > 0 ? half : -0.008;
    k.add(endWall(-1, z, x0, x1, y0, y1, k.cell), Mat.sheet, part);
    if (k.lod > 2) continue;
    k.add(endWall(1, z + 0.045, x0, x1, y0, y1, k.cell * 2), Mat.lining, part);
    for (const x of [x0, x1]) k.add(sheet(1, pieces(y1 - y0, k.cell * 2), (u, v) => [x, y0 + (y1 - y0) * v, z + 0.045 * u], [Math.sign(x - (x0 + x1) / 2), 0, 0]), Mat.rubber, part);
    for (const y of [y0, y1]) k.add(sheet(1, 1, (u, v) => [x0 + (x1 - x0) * u, y, z + 0.045 * v], [0, y > y0 ? 1 : -1, 0]), Mat.rubber, part);
    for (const x of [0.3, 0.82]) {
      k.rod([e * x, y0 + 0.02, z - 0.035], [e * x, y1 - 0.02, z - 0.035], 0.017, Mat.chrome, part);
      if (k.lod > 1) continue;
      for (const y of [y0 + 0.1, y0 + 0.9, y1 - 0.9, y1 - 0.1]) k.box([e * x, y, z - 0.02], [0.09, 0.06, 0.04], Mat.steel, 0.006, 0, part);
      k.box([e * (x + (x < 0.5 ? 0.16 : -0.16)), y0 + 0.55, z - 0.045], [0.36, 0.035, 0.02], Mat.chrome, 0.006, 0, part);
    }
    if (k.lod < 2) for (let i = 0; i < 4; i++) k.box([e * (half - 0.06), y0 + 0.25 + ((y1 - y0 - 0.5) * i) / 3, z - 0.012], [0.16, 0.07, 0.03], Mat.steel, 0.006, 0, part);
  }
}

function boxTrailer(k: Kit): void {
  const { lod, cell, round } = k, X = 1.285, y0 = 1.2, y1 = 4.05, z0 = -7.3, z1 = 7.3, r = 0.16;
  // Walls, the front with rounded corners, the roof with a slight arch.
  k.pair((e) => sideWall(e, X, y0 + 0.12, y1 - 0.1, z0 + 0.12, z1 - r, cell), Mat.sheet);
  k.add(endWall(1, z1, -X + r, X - r, y0 + 0.12, y1 - 0.1, cell), Mat.sheet);
  k.pair((e) => sheet(lod ? 3 : 6, pieces(y1 - y0, cell), (u, v) => [e * (X - r + Math.sin(u * 1.5708) * r), y0 + 0.12 + (y1 - y0 - 0.22) * v, z1 - r + Math.cos(u * 1.5708) * r], [e, 0, 1]), Mat.chrome);
  k.add(sheet(pieces(2 * X, cell), pieces(z1 - z0, cell), (u, v) => { const x = (u * 2 - 1) * (X - 0.015); return [x, y1 - 0.02 * (x / X) ** 2, z0 + 0.05 + (z1 - z0 - 0.1) * v]; }, [0, 1, 0]), Mat.sheet);
  // Rails along the edges and a frame round the doors.
  for (const e of both) {
    k.add(sideWall(e, X + 0.006, y1 - 0.12, y1 - 0.005, z0 + 0.06, z1 - 0.12, cell), Mat.chrome);
    k.add(sideWall(e, X + 0.008, y0 - 0.06, y0 + 0.13, z0 + 0.06, z1 - 0.12, cell), Mat.chrome);
    k.add(sideWall(e, X + 0.0125, y0 - 0.02, y0 + 0.035, z0 + 0.2, z1 - 0.4, cell), Mat.tape);
    k.box([e * (X - 0.035), (y0 + y1) / 2 - 0.03, z0 + 0.06], [0.09, y1 - y0 + 0.02, 0.12], Mat.sheet, 0.01);
    k.box([e * 0.62, y1 - 0.05, z0 + 0.06], [1.24, 0.1, 0.12], Mat.sheet, 0.01);
  }
  k.box([0, y0 - 0.03, z0 + 0.05], [2 * X, 0.2, 0.14], Mat.plastic, 0.01);
  k.add(endWall(-1, z0 - 0.022, -X + 0.04, X - 0.04, y0 + 0.015, y0 + 0.065, cell), Mat.tape);
  barnDoors(k, z0 + 0.012, X - 0.085, y0 + 0.09, y1 - 0.11);
  for (const e of both) { for (const x of [1.14, 0.98]) k.lamp(e * x, y0 - 0.055, z0 - 0.0215, 0.052); }
  k.plate(0.62, y0 - 0.045, z0 - 0.023);
  k.markers([-0.16, 0, 0.16].map((x) => [x, y1 - 0.05, z0 - 0.004]), [0.07, 0.035, 0.02]);
  k.markers(both.map((e) => [e * (X - 0.06), y1 - 0.05, z0 - 0.004] as const), [0.06, 0.04, 0.02]);
  for (const e of both) k.markers([[e * (X + 0.014), y0 + 0.08, z0 + 0.35], [e * (X + 0.014), y0 + 0.08, 0.2], [e * (X + 0.014), y0 + 0.08, z1 - 0.5], [e * (X + 0.012), y1 - 0.06, z1 - 0.5], [e * (X + 0.012), y1 - 0.06, z0 + 0.35]], [0.02, 0.045, 0.1]);
  // Floor, seen from below, and what is in there: only its last few pallets, which is all anybody gets to see.
  k.add(slab(-1, y0 - 0.02, -X, X, z0 + 0.1, z1 - 0.05, cell * 2), Mat.plastic);
  if (lod < 2) {
    k.add(slab(1, y0 + 0.02, -X + 0.03, X - 0.03, z0 + 0.1, z0 + 5, cell * 2), Mat.board);
    const pile = (x: number, z: number, h: number) => { k.box([x, y0 + 0.09, z], [1.0, 0.12, 1.1], Mat.board, 0.01); const n = Math.round(h / 0.42); for (let i = 0; i < n; i++) for (const a of [-0.25, 0.25]) for (const c of [-0.28, 0.28]) k.shell.add(block([x + a, y0 + 0.37 + i * 0.43, z + c], [0.48, 0.42, 0.54], 0.01), 0, Mat.board, (q) => q.x - x - a, () => 4); };
    pile(0.6, z0 + 1.0, 1.7); pile(-0.6, z0 + 1.1, 2.1); pile(0.6, z0 + 2.3, 2.1); pile(-0.58, z0 + 2.4, 1.3);
    k.add(endWall(-1, z0 + 3.1, -X, X, y0, y1 - 0.05, 0.8), Mat.board);
  }
  // Underneath: beams, the sliding frame of the axles, legs to stand on, a bar that keeps cars from going under.
  if (lod < 2) for (let z = z0 + 0.5; z < z1 - 0.3; z += lod ? 0.9 : 0.45) k.box([0, y0 - 0.07, z], [2 * X - 0.06, 0.09, 0.05], Mat.plastic, 0.005);
  k.boxes([0.5, y0 - 0.17, -4.9], [0.1, 0.16, 3.6], Mat.plastic, 0.01);
  axle(k, -4.35, 0.95, 0.5, 1.05); axle(k, -5.6, 0.95, 0.5, 1.05);
  for (const e of both) {
    if (lod < 3) k.box([e * 0.93, 0.62, -6.42], [0.6, 0.85, 0.012], Mat.rubber, 0.002);
    k.box([e * 0.72, 0.86, 3.5], [0.13, 0.62, 0.13], Mat.plastic, 0.01);
    k.box([e * 0.72, 0.56, 3.5], [0.1, 0.2, 0.1], Mat.steel, 0.01);
    k.box([e * 0.72, 0.45, 3.5], [0.28, 0.025, 0.28], Mat.steel, 0.008);
    k.box([e * 0.55, 0.86, z0 + 0.16], [0.1, 0.6, 0.1], Mat.plastic, 0.01);
    if (lod < 2) k.add(tube([[e * 0.72, 0.7, 3.5], [e * 0.4, y0 - 0.08, 4.1]], 0.025, 6), Mat.plastic);
  }
  if (lod < 3) k.add(tube([[-0.72, 0.8, 3.5], [0.72, 0.8, 3.5], [1.1, 0.8, 3.5]], 0.025, 6), Mat.steel);
  k.box([0, 0.56, z0 + 0.12], [2.3, 0.11, 0.1], Mat.plastic, 0.01);
  k.add(endWall(-1, z0 + 0.064, -1.12, 1.12, 0.535, 0.585, cell), Mat.tape);
  if (lod < 2) k.add(rod([0.3, 0.75, -2.2], [0.3, 0.75, -1.2], 0.14, round), Mat.steel);
}

function coach(k: Kit): void {
  const s = k.s, { lod, round } = k, d = LODS[lod], sh = shapeFor(s);
  fillBody(k.shell, k.glass, s, d, { plain: true, cell: d.cell * 1.8 });
  const roof = (z: number) => sh.topY(z);
  // Air conditioning on the roof.
  if (lod < 3) for (const [z, l] of [[-1.2, 2.6], [3.1, 1.2]]) {
    const y = roof(z), f = rbox(0, y, z, 1.7, 0.34, l, 0.1);
    k.add(solid((a, b, c) => Math.max(f(a, b, c), y - 0.09 - b), [-0.95, y - 0.12, z - l / 2 - 0.1], [0.95, y + 0.25, z + l / 2 + 0.1], [0.09, 0.16, 0.3, 1][lod]), Mat.gel);
  }
  k.markers([-0.9, -0.3, 0.3, 0.9].map((x) => [x, roof(5.5) - 0.045 - 0.05 * x * x, 5.52]), [0.1, 0.04, 0.05]);
  k.markers([-0.9, -0.3, 0.3, 0.9].map((x) => [x, 3.38 - 0.03 * x * x, -6.03 + 0.11 * x * x]), [0.1, 0.04, 0.05]);
  for (const e of both) k.markers([4.9, 1.4, -1.4, -5.6].map((z) => [e * (sh.halfAt(0.62, z) + 0.004), 0.62, z] as const), [0.02, 0.05, 0.11]);
  if (lod < 2) for (const e of both) for (const z of [2.55, 1.13]) k.box([e * (sh.halfAt(0.95, z) + 0.008), 0.95, z], [0.02, 0.04, 0.16], Mat.rubber, 0.006);
  if (lod < 2) { k.add(tube([[0.86, 0.36, -5.9], [0.86, 0.36, -6.18]], 0.06, round), Mat.chrome); k.add(tube([[0.86, 0.36, -6.17], [0.86, 0.36, -5.95]], 0.054, round), Mat.rubber); }
  if (!d.cabin) { k.add(slab(1, 1.35, -1.16, 1.16, -5.6, 5.2, 1), Mat.hidden); return; }
  // Inside: a low floor for the driver, a high one with the seats, and lockers under the ceiling.
  const [sx, sy, sz] = s.seat, Y = s.floorY!, H = 1.32, X = 1.17;
  k.add(slab(1, Y, -X, X, 4.35, 5.85, 0.8), Mat.carpet);
  k.add(slab(1, H, -X, X, -5.7, 4.35, 0.8), Mat.carpet);
  k.add(endWall(1, 4.35, -X, X, Y, H, 0.6), Mat.carpet);
  k.add(slab(-1, 3.4, -X + 0.1, X - 0.1, -5.7, 5.3, 0.8), Mat.lining);
  k.pair((e) => sheet(1, 12, (u, v) => [e * (X - 0.02 - 0.32 * u), 3.02 + 0.02 * u, -5.6 + 9.7 * v], [0, -1, 0]), Mat.lining);
  k.pair((e) => sheet(1, 12, (u, v) => [e * (X - 0.34 - 0.06 * u), 3.04 + 0.34 * u, -5.6 + 9.7 * v], [-e, 0, 0]), Mat.lining);
  const chair = (x: number, z: number, y: number, w: number) => {
    k.box([x, y + 0.02, z], [w, 0.14, 0.46], Mat.hide, 0.05); k.box([x, y + 0.42, z - 0.27], [w, 0.74, 0.12], Mat.hide, 0.05, 0.2);
    k.box([x, (y - 0.05 + (y > 1.5 ? H : Y)) / 2, z], [w * 0.5, Math.max(0.1, y - 0.05 - (y > 1.5 ? H : Y)), 0.3], Mat.plastic, 0.02);
  };
  chair(sx, sz, sy - 0.02, 0.5);
  for (let z = 3.75; z > -5.4; z -= 0.84) for (const e of both) chair(e * 0.72, z, H + 0.42, 0.86);
  const top = s.beltY - 0.2;
  const desk = rbox(0, top - 0.16, 5.8, 2.2, 0.36, 0.46, 0.09, 0.2);
  k.add(solid((x, y, z) => desk(x, y, z + 0.32 * x * x), [-1.2, top - 0.42, 5.0], [1.2, top + 0.1, 6.15], lod ? 0.2 : 0.08), Mat.soft);
  k.add(solid(rbox(sx, top + 0.02, 5.6, 0.52, 0.12, 0.24, 0.05, 0.25), [sx - 0.32, top - 0.08, 5.4], [sx + 0.32, top + 0.14, 5.8], lod ? 0.12 : 0.05), Mat.soft);
  if (!lod) {
    const n = 20, c = [sx, sy + 0.36, 5.42];
    k.add(tube(Array.from({ length: n + 1 }, (_, i) => { const a = (i / n) * 6.2832; return [c[0] + Math.cos(a) * 0.23, c[1] + Math.sin(a) * 0.13, c[2] + Math.sin(a) * 0.19]; }), 0.016, 7), Mat.soft);
    k.rod(c, [sx, top - 0.1, 5.6], 0.035, Mat.plastic);
    k.box([sx, c[1], c[2]], [0.4, 0.03, 0.07], Mat.plastic, 0.012, -0.5);
  }
}

/** A window: a hole in the wall with a rubber frame, the pane, and a curtain on each side in front of the dark. */
function windows(k: Kit, wall: Tris, list: readonly HouseWindow[], side: number): Tris {
  for (const w of list) {
    if (w.side !== side) continue;
    const r = 0.07, along = (q: Pt) => (side ? q.z : q.x);
    const rim = (q: Pt) => { const a = Math.abs(along(q) - w.at) - w.w / 2 + r, b = Math.abs(q.y - w.y) - w.h / 2 + r; return Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0) - r; };
    const [inner, rest] = clip(wall, rim), [pane, frame] = clip(inner, (q) => rim(q) + 0.035);
    wall = rest;
    k.add(frame, Mat.rubber);
    k.glass.add(pane, 0, Mat.glass, (q) => -rim(q) - 0.035, () => (side > 0 ? 4 : side < 0 ? 8 : 2));
    const n = pane[0] ?? PLAIN, back = (d: number) => (q: Pt): Pt => ({ ...q, x: q.x - n.nx * d, z: q.z - n.nz * d });
    const deep = new Map<Pt, Pt>(), put = (t: Tris, d: number) => t.map((q) => { let p = deep.get(q); if (!p) deep.set(q, (p = back(d)(q))); return p; });
    if (k.lod > 1) { k.add(put(pane, 0.02), Mat.hidden); continue; }
    const [open, drawn] = clip(pane, (q) => Math.abs(along(q) - w.at) - w.w * 0.3);
    k.add(put(open, 0.06), Mat.hidden); k.add(put(drawn, 0.03), Mat.lining);
  }
  return wall;
}

/** An awning rolled up along the right side, a cooler on the roof. */
function camping(k: Kit, x: number, y: number, z0: number, z1: number, roofY: number, coolZ: number): void {
  k.rod([-x - 0.06, y, z0], [-x - 0.06, y, z1], 0.055, Mat.gel);
  if (k.lod < 2) for (const z of [z0 + 0.05, z1 - 0.05]) { k.box([-x - 0.03, (y + 1.1) / 2, z], [0.035, y - 1.1, 0.05], Mat.chrome, 0.006); }
  if (k.lod < 3) k.add(solid(rbox(0, roofY + 0.12, coolZ, 0.66, 0.28, 0.95, 0.1), [-0.4, roofY - 0.05, coolZ - 0.55], [0.4, roofY + 0.32, coolZ + 0.55], [0.06, 0.13, 0.25, 1][k.lod]), Mat.gel);
  if (k.lod < 2) for (const z of [coolZ + 1.5, coolZ - 1.4]) k.box([0.25, roofY + 0.04, z], [0.4, 0.09, 0.4], Mat.gel, 0.03);
}

function motorhome(k: Kit): number {
  const { lod, cell, round } = k, X = 1.21, y0 = 0.46, y1 = 3.3, z0 = -4.18, z1 = 1.74, r = 0.09, R = 0.47;
  const { of } = k.s.front!;
  front(k, (q) => of.bPillar - 0.1 - q.z);
  // House: walls with a rounded edge to the roof.
  for (const e of both) {
    let wall = sideWall(e, X, y0, y1 - r, z0 + 0.05, z1, cell);
    [, wall] = clip(wall, (q) => Math.hypot(q.y - 0.4, q.z + 1.6) - R);
    k.add(windows(k, wall, HOUSE.motorhome, e), Mat.gel);
    // Over the cab.
    const nose = (y: number) => 2.95 - 0.35 * sat((y - 2.75) / 0.6) - 0.1 * sat((2.5 - y) / 0.25);
    k.add(windows(k, sheet(pieces(1.2, cell), pieces(1, cell), (u, v) => { const y = 2.28 + (y1 - r - 2.28) * v; return [e * X, y, z1 + (nose(y) - 0.12 - z1) * u]; }, [e, 0, 0]), HOUSE.motorhome, e), Mat.gel);
    k.add(sheet(lod ? 2 : 4, pieces(1, cell), (u, v) => { const y = 2.28 + (y1 - r - 2.28) * v, a = u * 1.5708; return [e * (X - 0.12 + 0.12 * Math.cos(a)), y, nose(y) - 0.12 + 0.12 * Math.sin(a)]; }, [e, 0, 1]), Mat.gel);
    k.add(sheet(lod ? 2 : 4, pieces(7, cell), (u, v) => { const a = u * 1.5708; return [e * (X - r + r * Math.cos(a)), y1 - r + r * Math.sin(a), z0 + 0.05 + (2.6 - 0.12 - z0 - 0.05) * v]; }, [e, 1, 0]), Mat.gel);
    if (e > 0) k.add(sheet(pieces(2 * X, cell), pieces(1.1, cell), (u, v) => { const y = 2.28 + (y1 - 2.28) * v; return [(u * 2 - 1) * (X - 0.11), y, nose(y)]; }, [0, 0.3, 1]), Mat.gel);
    // Wheel well.
    k.add(sheet(lod ? 6 : 14, 1, (u, v) => { const a = -0.2 + u * (Math.PI + 0.4); return [e * (X - 0.7 * v), 0.4 + Math.sin(a) * R, -1.6 + Math.cos(a) * R]; }, [0, -1, 0]).map((q) => q), Mat.hidden);
    k.add(sideWall(e, X - 0.7, 0.4, 0.9, -2.1, -1.1, 0.5), Mat.hidden);
    k.markers([[e * (X + 0.006), y1 - 0.2, 2.3], [e * (X + 0.006), y1 - 0.2, z0 + 0.3], [e * (X + 0.006), 0.62, 1.4], [e * (X + 0.006), 0.62, z0 + 0.4]], [0.02, 0.05, 0.1]);
    k.box([e * 1.03, 1.1, z0 - 0.012], [0.17, 0.4, 0.03], Mat.rubber, 0.008);
    for (const y of [1.2, 1.02]) k.lamp(e * 1.03, y, z0 - 0.029, 0.07);
  }
  k.add(sheet(pieces(2, cell), pieces(6.8, cell), (u, v) => [(u * 2 - 1) * (X - r), y1, z0 + 0.05 + (2.6 - z0 - 0.05) * v], [0, 1, 0]), Mat.gel);
  k.add(slab(-1, 2.28, -X + 0.02, X - 0.02, z1 - 0.1, 2.84, cell * 2), Mat.gel);
  k.add(windows(k, endWall(-1, z0, -X + 0.05, X - 0.05, y0, y1 - 0.05, cell), HOUSE.motorhome, 0), Mat.gel);
  k.pair((e) => sheet(1, pieces(2.8, cell), (u, v) => [e * (X - 0.05 + 0.05 * u), y0 + (y1 - r - y0) * v, z0 + 0.05 * u], [e, 0, -1]), Mat.gel);
  k.add(sheet(1, pieces(2, cell), (u, v) => [(v * 2 - 1) * (X - 0.05), y1 - 0.05 + 0.05 * u, z0 + 0.05 * u], [0, 1, -1]), Mat.gel);
  // Front wall of the house where it stands out beside the cab, and its floor.
  k.pair((e) => endWall(1, z1, Math.min(e * 0.9, e * X), Math.max(e * 0.9, e * X), y0, 2.3, cell), Mat.gel);
  if (lod < 2) { k.add(endWall(1, z1 - 0.55, -X, X, 0.5, 2.3, 0.6), Mat.lining); k.add(slab(1, 0.6, -X, X, z1 - 0.6, z1 + 0.1, 0.6), Mat.carpet); }
  k.add(slab(-1, y0 + 0.02, -X, X, z0, z1, cell * 2), Mat.plastic);
  k.markers([-0.75, -0.18, 0, 0.18, 0.75].map((x) => [x, y1 - 0.14, 2.665]), [0.09, 0.035, 0.05]);
  k.markers([-0.75, -0.18, 0, 0.18, 0.75].map((x) => [x, y1 - 0.13, z0 - 0.004]), [0.09, 0.035, 0.02]);
  camping(k, X, 2.98, -2.9, 1.3, y1, -0.9);
  // Bumper, plate, ladder, frame.
  k.box([0, 0.52, z0 - 0.09], [2.3, 0.2, 0.13], Mat.chrome, 0.03);
  k.plate(-0.55, 0.92, z0 - 0.008);
  k.boxes([0.42, 0.42, -1.2], [0.08, 0.16, 5.6], Mat.plastic, 0.01);
  if (lod < 3) k.rod([0.95, 0.4, -1.6], [-0.95, 0.4, -1.6], 0.06, Mat.steel);
  if (lod < 2) {
    for (const x of [-0.98, -0.66]) k.add(tube([[x, 0.95, z0 - 0.02], [x, 1.0, z0 - 0.1], [x, y1 - 0.02, z0 - 0.1], [x, y1 + 0.12, z0 + 0.05], [x, y1 + 0.02, z0 + 0.25]], 0.014, 6), Mat.chrome);
    for (let y = 1.15; y < y1; y += 0.32) k.rod([-0.98, y, z0 - 0.1], [-0.66, y, z0 - 0.1], 0.012, Mat.chrome);
    k.add(tube([[0.7, 0.36, -3.4], [0.7, 0.36, z0 - 0.02]], 0.035, round), Mat.steel);
    k.box([-X - 0.004, 0.5, 0.85], [0.1, 0.03, 0.5], Mat.steel, 0.006);
  }
  return engine(k);
}

function camper(k: Kit): void {
  const { lod, cell, round } = k, X = 1.175, y0 = 0.45, y1 = 2.93, z0 = -3.75, r = 0.07, R = 0.41, wheels = [-0.75, -1.6];
  const nose = (y: number) => 2.7 - 0.36 * Math.abs(y - 1.5) - 0.12 * Math.max(0, Math.abs(y - 1.5) - 1) ** 2;
  for (const e of both) {
    let wall = sheet(pieces(6.4, cell), pieces(2.4, cell), (u, v) => { const y = y0 + (y1 - r - y0) * v; return [e * X, y, z0 + (nose(y) - z0) * u]; }, [e, 0, 0]);
    // One opening for both wheels.
    [, wall] = clip(wall, (q) => Math.hypot(q.y - 0.36, Math.max(0, Math.abs(q.z + 1.175) - 0.425)) - R);
    k.add(windows(k, wall, HOUSE.camper, e), Mat.gel);
    k.add(sheet(lod ? 2 : 4, pieces(6, cell), (u, v) => { const a = u * 1.5708, y = y1 - r + r * Math.sin(a); return [e * (X - r + r * Math.cos(a)), y, z0 + (nose(y) - z0) * v]; }, [e, 1, 0]), Mat.chrome);
    k.add(sheet(lod ? 8 : 18, 1, (u, v) => { const a = -0.2 + u * (Math.PI + 0.4), c = Math.cos(a); return [e * (X - 0.36 * v), 0.36 + Math.sin(a) * R, -1.175 + c * R + 0.425 * Math.max(-1, Math.min(1, c * 3))]; }, [0, -1, 0]), Mat.hidden);
    k.add(sideWall(e, X - 0.36, 0.36, 0.8, -2.05, -0.3, 0.6), Mat.hidden);
    if (lod < 3) k.add(sheet(lod ? 8 : 18, 1, (u, v) => { const a = u * Math.PI, c = Math.cos(a); return [e * (X + 0.02 + 0.03 * v), 0.36 + Math.sin(a) * (R + 0.05 * (1 - v)), -1.175 + c * (R + 0.05 * (1 - v)) + 0.425 * Math.max(-1, Math.min(1, c * 3))]; }, [e, 0.5, 0]), Mat.plastic);
    k.markers([[e * (X + 0.006), y1 - 0.18, 1.9], [e * (X + 0.006), y1 - 0.18, z0 + 0.25], [e * (X + 0.006), 0.6, z0 + 0.3], [e * (X + 0.006), 0.6, 1.9]], [0.02, 0.05, 0.1]);
    k.box([e * 1.0, 1.02, z0 - 0.01], [0.16, 0.36, 0.03], Mat.rubber, 0.008);
    for (const y of [1.11, 0.94]) k.lamp(e * 1.0, y, z0 - 0.027, 0.064);
  }
  k.add(sheet(pieces(2.3, cell), pieces(2.5, cell), (u, v) => { const y = y0 + (y1 - r * 0.5 - y0) * v; return [(u * 2 - 1) * X, y, nose(y)]; }, [0, 0, 1]), Mat.gel);
  k.add(slab(1, y1, -X + r, X - r, z0 + 0.01, nose(y1) - 0.01, cell), Mat.gel);
  k.add(windows(k, endWall(-1, z0, -X, X, y0, y1 - 0.02, cell), HOUSE.camper, 0), Mat.gel);
  k.add(slab(-1, y0 + 0.01, -X, X, z0, nose(y0), cell * 2), Mat.plastic);
  k.markers([-0.75, -0.16, 0, 0.16, 0.75].map((x) => [x, y1 - 0.13, z0 - 0.004]), [0.09, 0.035, 0.02]);
  camping(k, X, 2.6, -2.7, 1.5, y1, 0.1);
  // Drawbar with two gas bottles, a jack and the ball it hangs on.
  for (const e of both) k.add(tube([[e * 0.62, 0.42, 1.6], [e * 0.04, 0.42, 3.55]], 0.045, Math.min(6, round)), Mat.plastic);
  k.box([0, 0.44, 3.58], [0.11, 0.12, 0.28], Mat.steel, 0.03);
  if (lod < 3) for (const e of both) k.add(solid(rbox(e * 0.16, 0.78, 2.72, 0.3, 0.52, 0.3, 0.13), [e * 0.16 - 0.17, 0.48, 2.55], [e * 0.16 + 0.17, 1.08, 2.89], [0.05, 0.1, 0.17, 1][lod]), Mat.gel);
  k.box([0, 0.47, 2.72], [0.7, 0.05, 0.36], Mat.plastic, 0.01);
  if (lod < 2) { k.rod([0, 0.32, 3.2], [0, 1.02, 3.2], 0.032, Mat.steel); k.box([0, 1.05, 3.2], [0.12, 0.1, 0.12], Mat.plastic, 0.02); }
  k.box([0, 0.48, z0 - 0.1], [2.2, 0.11, 0.11], Mat.plastic, 0.01);
  if (lod < 2) { k.add(solid(rbox(0.0, 0.82, z0 - 0.12, 0.62, 0.62, 0.2, 0.08), [-0.36, 0.46, z0 - 0.26], [0.36, 1.18, z0 + 0.02], lod ? 0.14 : 0.07), Mat.gel); k.box([-X - 0.05, 0.42, 1.0], [0.24, 0.03, 0.6], Mat.steel, 0.006); }
  k.plate(-0.62, 0.7, z0 - 0.008);
  if (lod < 3) for (const z of wheels) k.rod([0.95, 0.35, z], [-0.95, 0.35, z], 0.04, Mat.steel);
}

function cradle(k: Kit): void {
  const { lod, round } = k, seg = Math.min(8, round), rail = lod < 2 ? Mat.paint : Mat.paint;
  // Two long beams that meet at the ball, crossbars, and carpeted boards the hull lies on.
  for (const e of both) {
    k.box([e * 0.62, 0.48, -0.95], [0.075, 0.13, 4.7], rail, 0.01);
    k.add(tube([[e * 0.62, 0.48, 1.35], [e * 0.05, 0.48, 3.15]], 0.06, seg), rail);
    k.box([e * 0.5, 0.875, -0.9], [0.13, 0.07, 4.1], Mat.carpet, 0.02);
    for (const z of [-2.7, -0.6, 0.95]) k.box([e * 0.5, 0.68, z], [0.06, 0.34, 0.06], Mat.steel, 0.008);
    // Mudguard over both wheels.
    if (lod < 3) {
      const arc = (u: number, d: number): [number, number] => { const a = u * Math.PI, c = Math.cos(a); return [0.35 + Math.sin(a) * (0.42 + d), -1.4 + c * (0.42 + d) + 0.4 * Math.max(-1, Math.min(1, c * 2.4))]; };
      k.add(sheet(lod ? 8 : 18, 1, (u, v) => { const [y, z] = arc(u, 0); return [e * (0.86 + 0.29 * v), y, z]; }, [0, 1, 0]), rail);
      k.add(sheet(lod ? 8 : 18, 1, (u, v) => { const [y, z] = arc(u, -0.05 * v); return [e * 1.15, y, z]; }, [e, 0, 0]), rail);
      k.box([e * 0.98, 0.52, -2.36], [0.34, 0.04, 0.2], Mat.steel, 0.008);
    }
    k.box([e * 1.0, 0.5, -3.32], [0.3, 0.13, 0.07], Mat.plastic, 0.01);
    k.lamp(e * 1.08, 0.5, -3.357, 0.05); k.lamp(e * 0.94, 0.5, -3.357, 0.05);
    k.markers([[e * 1.155, 0.62, -0.72]], [0.02, 0.05, 0.09]);
    if (lod < 2) { k.rod([e * 1.12, 0.5, -3.2], [e * 1.2, 1.55, -3.24], 0.028, Mat.gel); }
  }
  for (const z of lod < 3 ? [-3.25, -2.3, -0.4, 0.9] : [-3.25]) k.box([0, 0.46, z], [z < -3 ? 2.2 : 1.3, 0.09, 0.075], rail, 0.01);
  for (const z of [-1.0, -1.8]) k.rod([1.0, 0.34, z], [-1.0, 0.34, z], 0.035, Mat.steel);
  // Post with the winch and the roller for the bow, jack, coupling.
  k.add(tube([[0, 0.48, 2.75], [0, 1.12, 2.62], [0, 1.42, 2.62]], 0.04, seg), rail);
  k.box([0, 1.3, 2.72], [0.2, 0.16, 0.16], Mat.steel, 0.03);
  k.rod([-0.08, 1.4, 2.58], [0.08, 1.4, 2.58], 0.05, Mat.rubber);
  k.box([0, 0.48, 3.3], [0.11, 0.12, 0.34], Mat.steel, 0.03);
  if (lod < 2) { k.rod([0.12, 0.3, 2.95], [0.12, 0.95, 2.95], 0.03, Mat.steel); k.rod([-0.08, 0.36, 2.95], [0.02, 0.36, 2.95], 0.09, Mat.rubber); }
  k.plate(0.55, 0.62, -3.3);
}

function boat(k: Kit): void {
  const { lod, cell } = k, z0 = -3.15, z1 = 3.15, fine = lod < 2;
  const { keel, sheer, half } = HULL;
  /** Half width of the hull: a V below the chine, nearly upright above. The same numbers as in shape.ts. */
  const beam = (y: number, z: number) => { const h = y - keel(z); return Math.max(0.03, half(z)) * (0.03 + 0.87 * sat(h / 0.36) + 0.1 * sat(h)); };
  const n = pieces(z1 - z0, cell * 0.9), zs = Array.from({ length: n + 1 }, (_, i) => (i / n) ** 0.85), at = (u: number) => z0 + (z1 - z0) * u;
  const chine = (z: number) => Math.min(keel(z) + 0.36, sheer(z) - 0.02);
  for (const e of both) {
    k.add(sheet(zs, lod < 3 ? 3 : 1, (u, v) => { const z = at(u), y = keel(z) + (chine(z) - keel(z)) * v; return [e * (v === 0 ? 0 : beam(y, z)), y, z]; }, [e, -1.5, 0]), Mat.gel);
    k.add(sheet(zs, lod < 3 ? 4 : 1, (u, v) => { const z = at(u), y = chine(z) + (sheer(z) - chine(z)) * v; return [e * beam(y, z), y, z]; }, [e, 0, 0]), Mat.gel);
    if (lod < 3) k.add(tube(zs.map((u) => { const z = at(u); return [e * (beam(sheer(z), z) + 0.008), sheer(z) - 0.02, z]; }), 0.022, fine ? 6 : 4), Mat.rubber);
    // Side deck, inner wall.
    const in_ = (z: number) => beam(sheer(z), z) - 0.2;
    k.add(sheet(pieces(3.9, cell), 1, (u, v) => { const z = z0 + 0.45 + 3.5 * u; return [e * (beam(sheer(z), z) - 0.2 * v), sheer(z) + 0.012 * Math.sin(v * 3.14), z]; }, [0, 1, 0]), Mat.gel);
    k.add(sheet(pieces(3.9, cell), 1, (u, v) => { const z = z0 + 0.45 + 3.5 * u; return [e * in_(z), 1.24 + (sheer(z) - 1.24) * v, z]; }, [-e, 0, 0]), Mat.hide);
    if (fine) {
      // Rail round the bow.
      const rail = Array.from({ length: 11 }, (_, i) => { const z = 1.1 + 1.85 * (i / 10); return [e * Math.max(0.0, beam(sheer(z), z) - 0.07), sheer(z) + 0.2 * sat((z - 1.1) / 0.35) + 0.01, z]; });
      k.add(tube(rail, 0.013, 6), Mat.chrome);
      for (const z of [1.7, 2.4]) k.rod([e * (beam(sheer(z), z) - 0.07), sheer(z), z], [e * (beam(sheer(z), z) - 0.07), sheer(z) + 0.2, z], 0.011, Mat.chrome);
      k.box([e * 0.95, sheer(-2.7) + 0.03, -2.6], [0.03, 0.03, 0.2], Mat.chrome, 0.01);
    }
  }
  // Back, foredeck, floor of the open part.
  k.add(sheet(pieces(2.2, cell), 3, (u, v) => { const y = keel(z0) + (sheer(z0) - keel(z0)) * v; return [(u * 2 - 1) * beam(y, z0), y, z0]; }, [0, 0, -1]), Mat.gel);
  k.add(sheet(pieces(2.2, cell), 1, (u, v) => [(u * 2 - 1) * beam(sheer(z0), z0), sheer(z0), z0 + 0.46 * v], [0, 1, 0]), Mat.gel);
  k.add(sheet(pieces(2, cell), 1, (u, v) => [(u * 2 - 1) * 0.92, 1.24 + 0.48 * v, z0 + 0.46], [0, 0, 1]), Mat.hide);
  k.add(sheet(pieces(2.3, cell * 0.9), pieces(2.4, cell * 0.9), (u, v) => { const z = 0.75 + 2.4 * v, x = u * 2 - 1; return [x * beam(sheer(z), z), sheer(z) + 0.09 * (1 - x * x) * sat((3.15 - z) / 1.2), z]; }, [0, 1, 0]), Mat.gel);
  k.add(slab(1, 1.24, -1, 1, z0 + 0.44, 0.78, cell), Mat.carpet);
  k.add(endWall(-1, 0.76, -0.98, 0.98, 1.24, 1.88, cell), Mat.soft);
  if (lod < 3) {
    // Windscreen in three panes, bent back at the sides.
    const foot = (x: number): [number, number, number] => [x, sheer(0.75) + 0.07 - 0.05 * x * x, 0.92 - 0.55 * x * x], top = (x: number): [number, number, number] => { const [a, b, c] = foot(x); return [a * 0.93, b + 0.44, c - 0.3]; };
    const rows = (x0: number, x1: number, d: number) => sheet(fine ? 5 : 2, 1, (u, v) => { const x = x0 + (x1 - x0) * u, a = foot(x), b = top(x); return [a[0] + (b[0] - a[0]) * v, a[1] + (b[1] - a[1]) * v, a[2] + (b[2] - a[2]) * v - d]; }, [x0 + x1, 0.6, 1.2]);
    for (const [a, b] of [[-1.0, -0.42], [-0.42, 0.42], [0.42, 1.0]]) k.glass.add(rows(a, b, 0), 0, Mat.glass, () => 0.2, () => 1);
    if (fine) {
      const line = (f: (x: number) => number[], r: number) => k.add(tube(Array.from({ length: 13 }, (_, i) => f(-1 + i / 6)), r, 6), Mat.chrome);
      line(foot, 0.014); line(top, 0.016);
      for (const x of [-1, -0.42, 0.42, 1]) k.rod(foot(x), top(x), 0.013, Mat.chrome);
    }
    const seat = (x: number, z: number, w: number) => { k.box([x, 1.42, z], [w, 0.3, 0.46], Mat.hide, 0.05); k.box([x, 1.72, z - 0.24], [w, 0.46, 0.13], Mat.hide, 0.05, 0.12); };
    seat(0.55, -0.35, 0.5); seat(-0.55, -0.35, 0.5); seat(0, -2.35, 1.7);
    k.box([0.55, 1.68, 0.48], [0.7, 0.34, 0.34], Mat.soft, 0.06, 0.3);
    if (!lod) { const c = [0.55, 1.74, 0.22]; k.add(tube(Array.from({ length: 19 }, (_, i) => { const a = (i / 18) * 6.2832; return [c[0] + Math.cos(a) * 0.17, c[1] + Math.sin(a) * 0.15, c[2] + Math.sin(a) * 0.08]; }), 0.013, 6), Mat.soft); k.rod(c, [0.55, 1.68, 0.4], 0.02, Mat.chrome); k.box(c, [0.3, 0.02, 0.04], Mat.chrome, 0.008); }
  }
  // Outboard motor, tilted up for the road.
  const c = [0.045, 0.1, 0.2, 0.4][lod];
  k.add(solid((x, y, z) => rbox(0, 1.98, -3.42, 0.36, 0.52, 0.56, 0.12, 0.35)(x, y, z), [-0.25, 1.62, -3.95], [0.25, 2.32, -2.95], c), Mat.gloss);
  k.add(solid(rbox(0, 1.42, -3.62, 0.13, 0.86, 0.26, 0.05, 0.5), [-0.12, 0.9, -4.1], [0.12, 1.94, -3.1], c), Mat.gloss);
  if (fine) {
    k.add(solid((x, y, z) => Math.hypot(x, y - 1.12, (z + 3.8) * 0.35) - 0.07, [-0.12, 1.0, -4.12], [0.12, 1.24, -3.5], c), Mat.gloss);
    for (let i = 0; i < 3; i++) { const a = (i * 2 * Math.PI) / 3; k.box([Math.cos(a) * 0.1, 1.12 + Math.sin(a) * 0.1, -3.98], [0.1, 0.1, 0.02], Mat.steel, 0.01, 0.4); }
    k.box([0, 1.6, -3.2], [0.26, 0.34, 0.12], Mat.steel, 0.02);
  }
  // Straps over the back and down to the trailer.
  if (lod < 3) for (const z of [-2.3]) k.add(sheet(fine ? 14 : 8, 1, (u, v) => { const x = (u * 2 - 1) * 1.16, w = Math.abs(x); return [x * 0.985, sheer(z) + 0.03 - Math.max(0, w - 1.1) * 14, z - 0.025 + 0.05 * v]; }, [0, 1, 0]), Mat.rubber);
}

const MODELS: Record<string, (k: Kit) => number | void> = { semi, box: boxTrailer, coach, motorhome, camper, cradle, boat } satisfies Record<keyof typeof BIG, (k: Kit) => number | void>;
