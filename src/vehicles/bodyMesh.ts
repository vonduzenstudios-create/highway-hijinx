import { BufferAttribute, BufferGeometry } from 'three';
import { sat, smax, smin } from './curves';
import { latticeCoords, latticeFor } from './lattice';
import { cuts } from './cuts';
import { border, skin, solid, split, type Cut, type Pt, type Tris } from './mesher';
import { Mat, PARTS, partId, shapeFor, type PartName, type Shape } from './shape';
import type { VehicleSpec } from './spec';

/**
 * Vertex layout: position, normal, aLatt (place in the crash grid) and
 * aInfo = part, material, metres to the nearest panel gap (glass: to the pane's rim), extra (pane bit or metres to a lamp's rim).
 */
/** `covered` is how many indices of the shell to draw while nothing is open: the engine bay comes after them. */
export interface BodyGeometry { shell: BufferGeometry; glass: BufferGeometry; covered: number }

export class Builder {
  pos: number[] = []; nor: number[] = []; info: number[] = []; idx: number[] = [];
  private known = new Map<Pt, Map<number, number>>();
  add(t: Tris, part: number, mat: number, edge: (q: Pt) => number = far, aux: (q: Pt) => number = zero): void {
    const key = part * 64 + mat;
    for (const q of t) {
      let m = this.known.get(q);
      if (!m) this.known.set(q, (m = new Map()));
      let i = m.get(key);
      if (i === undefined) {
        m.set(key, (i = this.pos.length / 3));
        this.pos.push(q.x, q.y, q.z); this.nor.push(q.nx, q.ny, q.nz); this.info.push(part, mat, edge(q), aux(q));
      }
      this.idx.push(i);
    }
  }
  finish(s: VehicleSpec): BufferGeometry {
    const g = new BufferGeometry(), P = this.pos, L = new Float32Array(P.length), lat = latticeFor(s), o = [0, 0, 0];
    for (let i = 0; i < P.length; i += 3) { latticeCoords(lat, P[i], P[i + 1], P[i + 2], o); L.set(o, i); }
    g.setAttribute('position', new BufferAttribute(new Float32Array(P), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute('aLatt', new BufferAttribute(L, 3));
    g.setAttribute('aInfo', new BufferAttribute(new Float32Array(this.info), 4));
    g.setIndex(P.length / 3 > 65535 ? new BufferAttribute(new Uint32Array(this.idx), 1) : new BufferAttribute(new Uint16Array(this.idx), 1));
    return g;
  }
}
const far = () => 1, zero = () => 0;

/** Rounded box as a smooth function. */
export const rbox = (cx: number, cy: number, cz: number, w: number, h: number, l: number, r: number, tilt = 0) => (x: number, y: number, z: number) => {
  const Y = y - cy, Z = z - cz + Y * tilt;
  const a = Math.abs(x - cx) - w / 2 + r, b = Math.abs(Y) - h / 2 + r, c = Math.abs(Z) - l / 2 + r;
  return Math.hypot(Math.max(a, 0), Math.max(b, 0), Math.max(c, 0)) + Math.min(Math.max(a, b, c), 0) - r;
};
export const pt = (p: number[], n: number[]): Pt => ({ x: p[0], y: p[1], z: p[2], nx: n[0], ny: n[1], nz: n[2], side: 0, top: 0, nose: 0, tail: 0, low: 0, gs: 0, roof: 0, ws: 0, bk: 0, cab: 0, u: 0, gen: 0, val: 0 });

/** Tube through points. */
export function tube(path: number[][], r: number, seg = 8): Tris {
  const rings = path.map((p, i) => {
    const a = path[Math.max(0, i - 1)], b = path[Math.min(path.length - 1, i + 1)], t = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const l = Math.hypot(t[0], t[1], t[2]); t.forEach((_, k) => (t[k] /= l));
    const up = Math.abs(t[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
    const u = [t[1] * up[2] - t[2] * up[1], t[2] * up[0] - t[0] * up[2], t[0] * up[1] - t[1] * up[0]], m = Math.hypot(u[0], u[1], u[2]);
    u.forEach((_, k) => (u[k] /= m));
    const v = [t[1] * u[2] - t[2] * u[1], t[2] * u[0] - t[0] * u[2], t[0] * u[1] - t[1] * u[0]];
    return Array.from({ length: seg }, (_, k) => {
      const c = Math.cos((k / seg) * 6.2832), q = Math.sin((k / seg) * 6.2832), n = [0, 1, 2].map((e) => u[e] * c + v[e] * q);
      return pt([0, 1, 2].map((e) => p[e] + n[e] * r), n);
    });
  });
  const out: Tris = [];
  for (let i = 0; i + 1 < rings.length; i++) for (let k = 0; k < seg; k++) {
    const a = rings[i][k], b = rings[i][(k + 1) % seg], c = rings[i + 1][k], e = rings[i + 1][(k + 1) % seg];
    out.push(a, b, e, a, e, c);
  }
  return out;
}
const moved = (t: Tris, by: number, flip: boolean): Tris => {
  const m = new Map<Pt, Pt>(), f = flip ? -1 : 1;
  const out = t.map((q) => { let r = m.get(q); if (!r) m.set(q, (r = { ...q, x: q.x - q.nx * by, y: q.y - q.ny * by, z: q.z - q.nz * by, nx: q.nx * f, ny: q.ny * f, nz: q.nz * f })); return r; });
  if (flip) for (let i = 0; i < out.length; i += 3) { const a = out[i]; out[i] = out[i + 1]; out[i + 1] = a; }
  return out;
};
/** The folded-in lip along the open edge of a patch. Faces away from the patch. */
function lip(t: Tris, depth: number, inward = false): Tris {
  const out: Tris = [];
  for (const [a, b] of border(t)) {
    const e = [b.x - a.x, b.y - a.y, b.z - a.z], l = Math.hypot(e[0], e[1], e[2]);
    if (l < 1e-5) continue;
    const n = [(e[1] * a.nz - e[2] * a.ny) / l, (e[2] * a.nx - e[0] * a.nz) / l, (e[0] * a.ny - e[1] * a.nx) / l], k = inward ? -1 : 1;
    const N = n.map((v) => v * k), P = (q: Pt, d: number) => pt([q.x - q.nx * d, q.y - q.ny * d, q.z - q.nz * d], N);
    const A = P(a, 0), B = P(b, 0), C = P(a, depth), D = P(b, depth);
    if (inward) out.push(A, B, D, A, D, C); else out.push(B, A, C, B, C, D);
  }
  return out;
}

/** How much of a car a mesh holds. `fine` adds thickness, trim and engine; without `panels` it is one shell that cannot come apart. */
export interface Detail { cell: number; fine: boolean; panels: boolean; cabin: boolean }
export const LODS: Detail[] = [
  { cell: 0.064, fine: true, panels: true, cabin: true },
  { cell: 0.115, fine: false, panels: true, cabin: true },
  { cell: 0.2, fine: false, panels: true, cabin: false },
  { cell: 0.3, fine: false, panels: false, cabin: false },
];
/** Stands in for the car when shadows are drawn. Sits just under the skin, so it never shades the car it belongs to by mistake. */
export const SHADE: Detail = { cell: 0.24, fine: false, panels: false, cabin: false };

/** Builds a car body from its shape: separate panels with real gaps, glass, lamps, cabin and engine. */
export function buildBody(s: VehicleSpec, lod: Detail): BodyGeometry {
  const sh = shapeFor(s), d = sh.d, C = cuts(sh), hw = s.width / 2, van = s.id === 'van';
  const shell = new Builder(), glass = new Builder();
  let rest = skin(sh, lod.cell);
  const take = (g: Cut) => { const [a, b] = split(sh, rest, g); rest = b; return a; };

  // Wheel openings.
  take((q) => Math.max(C.arch(q), hw - 0.36 - Math.abs(q.x)));

  // Materials first, so a panel cut later runs through whatever is on it.
  interface Piece { t: Tris; mat: number; aux?: (q: Pt) => number; recess?: number; rim?: Cut }
  const pieces: Piece[] = [];
  const cutOut = (g: Cut, mat: number, aux?: (q: Pt) => number, recess?: number) => { const t = take(g); if (t.length) pieces.push({ t, mat, aux, recess, rim: g }); };
  const pane = (bit: number) => () => bit;
  const paneOf = (q: Pt) => (q.x > 0 ? 4 : 8);
  cutOut(C.sideGlass, Mat.glass, paneOf);
  cutOut((q) => C.windowArea(q) - 0.014, Mat.rubber);
  cutOut(C.screen('ws'), Mat.glass, pane(1));
  cutOut((q) => C.screen('ws')(q) - 0.008, Mat.rubber);
  cutOut(C.screen('bk'), Mat.glass, pane(2));
  cutOut((q) => C.screen('bk')(q) - 0.01, Mat.rubber);
  cutOut(C.cowl, Mat.plastic);
  cutOut(C.lampF, Mat.lampHouse, C.lampF, 0.05);
  cutOut(C.lampR, Mat.tail, C.lampR);
  cutOut(C.grille, Mat.grille, C.grille, 0.035);
  cutOut((q) => C.grille(q) - 0.012, s.id === 'pickup' || s.id === 'suv' ? Mat.chrome : Mat.rubber);
  cutOut(C.intake, Mat.grille, C.intake, 0.045);
  if (s.id === 'sedan' || s.id === 'suv') cutOut(C.vent, Mat.plastic, C.vent, 0.02);
  if (s.id === 'pickup') cutOut((q) => Math.max(q.y - d.bumperF, s.frontAxle + 0.3 - q.z), Mat.chrome);
  if (s.id === 'pickup') cutOut((q) => Math.max(q.y - d.bumperR, q.z - s.rearAxle + 0.45), Mat.chrome);
  if (s.id === 'pickup') cutOut((q) => Math.max(smax(q.side + 0.075, q.tail + 0.05, 0.05), -q.top - 0.04, q.z - s.deck + 0.03), Mat.cover);
  if (s.id === 'pickup') cutOut((q) => Math.max(Math.abs(q.z - s.deck + 0.015) - 0.012, q.y - 1.3), Mat.rubber);
  if (s.id === 'suv') cutOut(C.clad, Mat.plastic);
  if (s.id === 'suv') cutOut((q) => q.y - sh.sill(q.z) - 0.12, Mat.plastic);
  if (van) cutOut((q) => Math.max(q.y - d.bumperR, q.z + 2.2), Mat.plastic);
  if (van) cutOut((q) => Math.max(q.y - 0.6, 2.4 - q.z), Mat.plastic);
  cutOut(C.sill, Mat.plastic);
  pieces.push({ t: rest, mat: Mat.paint });

  // Then panels.
  const plan: [Cut, (x: number) => PartName][] = [
    [C.hood, () => 'hood'],
    [C.trunk, (x) => (d.tailgate === 'barn' && x < 0 ? 'barnR' : 'trunk')],
    [C.doorF, (x) => (x > 0 ? 'doorFL' : 'doorFR')],
    ...(C.doorR ? [[C.doorR, (x: number) => (x > 0 ? 'doorRL' : 'doorRR')] as [Cut, (x: number) => PartName]] : []),
    [C.bumperF, () => 'bumperF'], [C.bumperR, () => 'bumperR'],
    [C.fender, (x) => (x > 0 ? 'fenderL' : 'fenderR')],
  ];
  const barn: Cut = (q) => (C.trunk(q) < 0 ? Math.abs(q.x) : 1);
  const edge = (q: Pt) => {
    let e = 1;
    for (const [g] of plan) { const f = g(q); e = Math.min(e, Math.abs(f)); if (f < 0) break; }
    return d.tailgate === 'barn' ? Math.min(e, barn(q)) : e;
  };
  if (!lod.panels) plan.length = 0;
  const whole = new Map<PartName, Tris>(); // each part's full outline, whatever it is made of
  const place = (p: Piece, part: PartName, t: Tris) => {
    if (!t.length) return;
    const id = partId(part), all = whole.get(part);
    if (all) for (const q of t) all.push(q); else whole.set(part, t.slice());
    if (p.mat === Mat.glass) { glass.add(t, id, Mat.glass, (q) => -p.rim!(q), p.aux); return; }
    if (p.recess && lod.fine) {
      if (p.mat === Mat.lampHouse) glass.add(t, id, Mat.lens, edge, p.aux);
      const back = moved(t, p.recess, false);
      shell.add(back, id, p.mat, far, p.aux);
      shell.add(lip(t, p.recess, true), id, p.mat === Mat.grille || p.mat === Mat.plastic ? Mat.rubber : Mat.lampHouse, far, () => -1);
      return;
    }
    shell.add(t, id, p.mat, edge, p.aux);
  };
  for (const p of pieces) {
    let t = p.t;
    for (const [g, name] of plan) {
      const [a, b] = split(sh, t, g); t = b;
      // Left and right by the side each triangle is on. Lids that open in two halves are cut at the middle.
      const halves = g === C.trunk && d.tailgate === 'barn' ? split(sh, a, C.split2) : null;
      if (halves) { place(p, 'trunk', halves[0]); place(p, 'barnR', halves[1]); continue; }
      const by = new Map<PartName, Tris>();
      for (let i = 0; i < a.length; i += 3) {
        const n = name(a[i].x + a[i + 1].x + a[i + 2].x), l = by.get(n);
        if (l) l.push(a[i], a[i + 1], a[i + 2]); else by.set(n, [a[i], a[i + 1], a[i + 2]]);
      }
      for (const [n, l] of by) place(p, n, l);
    }
    place(p, 'shell', t);
  }

  if (lod.fine) {
    // Folded edges and inner faces give panels thickness once they open or come off.
    for (const [part, t] of whole) shell.add(lip(t, part === 'shell' ? 0.06 : 0.022), partId(part), Mat.inner);
    for (const p of ['hood', 'trunk', 'doorFL', 'doorFR', 'doorRL', 'doorRR', 'barnR'] as PartName[]) {
      const t = whole.get(p);
      if (!t) continue;
      const door = p.startsWith('door'), keep: Tris = [];
      for (let i = 0; i < t.length; i += 3) {
        const y = Math.max(t[i].y, t[i + 1].y, t[i + 2].y), q = t[i];
        if ((door || p === 'barnR' || (p === 'trunk' && d.tailgate !== 'boot')) && y > sh.belt(q.z) + 0.02) continue;
        keep.push(t[i], t[i + 1], t[i + 2]);
      }
      const back = moved(keep, door ? 0.055 : 0.024, true);
      shell.add(back, partId(p), door ? Mat.cabin : Mat.inner);
    }
  }
  if (lod.panels) trim(shell, glass, sh, C, lod);
  if (lod.cabin) cabin(shell, s, lod);
  if (lod.panels) wells(shell, sh, lod);
  const covered = shell.idx.length;
  if (lod.fine) mechanics(shell, sh);
  return { shell: shell.finish(s), glass: glass.finish(s), covered };
}

/** Finds the skin along a ray in z from outside. dir +1 looks for the nose, -1 the tail. */
export function faceZ(sh: Shape, x: number, y: number, dir: number): number {
  let a = 0, b = sh.s.length / 2 + 0.1;
  for (let i = 0; i < 22; i++) { const m = (a + b) / 2; if (sh.at(x, y, m * dir) < 0) a = m; else b = m; }
  return a * dir;
}

/** Mirrors, handles, number plates, wipers, exhaust: the small things that make a car read as real. */
function trim(shell: Builder, glass: Builder, sh: Shape, C: ReturnType<typeof cuts>, lod: Detail): void {
  const s = sh.s, d = sh.d, hw = s.width / 2, fine = lod.fine;
  void glass;
  const tall = s.id === 'pickup' || s.id === 'van' ? 1.45 : 1;
  for (const k of [1, -1]) {
    const part = partId(k > 0 ? 'mirrorL' : 'mirrorR');
    const z = C.doorZ - (s.id === 'van' ? -0.12 : 0.1), y = sh.belt(z) + 0.075 * tall, x0 = sh.halfAt(y - 0.02, z), cx = k * (x0 + 0.115);
    const body = rbox(cx, y, z, 0.2, 0.125 * tall, 0.11, 0.05, 0.05), arm = rbox(k * (x0 + 0.01), y - 0.05 * tall, z, 0.1, 0.03, 0.06, 0.014);
    const f = (a: number, b: number, c: number) => {
      const m = smin(body(a, b, c), arm(a, b, c), 0.03);
      return smax(m, -(c - z + 0.045 + (a - cx) * k * 0.12), 0.008);
    };
    const t = solid(f, [Math.min(cx - k * 0.2, cx + k * 0.16), y - 0.16 * tall, z - 0.1], [Math.max(cx - k * 0.2, cx + k * 0.16), y + 0.12 * tall, z + 0.1], fine ? 0.02 : 0.05);
    const back: Tris = [], front: Tris = [];
    for (let i = 0; i < t.length; i += 3) (t[i].nz + t[i + 1].nz + t[i + 2].nz < -2.6 && Math.abs(t[i].x - cx) < 0.088 ? back : front).push(t[i], t[i + 1], t[i + 2]);
    shell.add(front, part, s.id === 'van' ? Mat.plastic : Mat.paint); shell.add(back, part, Mat.mirror);
    if (!fine) continue;
    const doors: [PartName, number][] = [[k > 0 ? 'doorFL' : 'doorFR', s.bPillar + 0.13]];
    if (d.doorRear !== null) doors.push([k > 0 ? 'doorRL' : 'doorRR', (d.doorRear ?? 0) + (s.id === 'pickup' ? 0.13 : 0.08)]);
    for (const [p, hz] of doors) {
      const hy = sh.belt(hz) - 0.085, hx = sh.halfAt(hy, hz);
      shell.add(solid((a, b, c) => smin(rbox(k * (hx + 0.026), hy, hz, 0.02, 0.026, 0.19, 0.01)(a, b, c),
        Math.min(rbox(k * (hx + 0.008), hy, hz + 0.075, 0.05, 0.02, 0.025, 0.008)(a, b, c), rbox(k * (hx + 0.008), hy, hz - 0.075, 0.05, 0.02, 0.025, 0.008)(a, b, c)), 0.01),
        [k * (hx + 0.012) - 0.04, hy - 0.03, hz - 0.12], [k * (hx + 0.012) + 0.04, hy + 0.03, hz + 0.12], 0.0125), partId(p), s.id === 'pickup' ? Mat.chrome : Mat.paint);
    }
  }
  const plate = (y: number, dir: 1 | -1, part: PartName) => {
    const z = Math.max(...[-0.15, 0, 0.15].flatMap((x) => [-0.07, 0, 0.07].map((q) => faceZ(sh, x, y + q, dir) * dir))) + 0.006;
    const c: Pt[] = [];
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) c.push({ ...pt([a * 0.153 * dir, y + b * 0.077, z * dir], [0, 0, dir]), u: (a + 1) / 2, side: (b + 1) / 2 });
    shell.add([c[0], c[1], c[2], c[0], c[2], c[3]], partId(part), Mat.plate, (q) => q.side, (q) => q.u);
  };
  plate(d.tailgate === 'boot' ? (d.lampR[1] + d.lampR[2]) / 2 - 0.01 : d.tailgate === 'hatch' ? 0.86 : 0.56, -1, d.tailgate === 'boot' || d.tailgate === 'hatch' ? 'trunk' : 'bumperR');
  plate(s.id === 'sedan' ? 0.43 : s.id === 'suv' ? 0.545 : s.id === 'pickup' ? 0.67 : 0.58, 1, 'bumperF');
  if (!fine) return;
  // Lamp units behind the lenses.
  const [fu, y0, y1, fs] = d.lampF;
  for (const k of [1, -1]) for (const [e, r] of [[0.1, 0.034], [0.24, 0.034]]) {
    const x = fu * hw + e * (s.id === 'pickup' ? 0.6 : 1), z = faceZ(sh, x, (y0 + y1) / 2 + fs * 0.1, 1), y = (y0 + y1) / 2 + fs * sat((s.length / 2 - z) / 0.55);
    if (x > hw * 0.93) continue;
    shell.add(solid((a, b, c) => Math.hypot(a - k * x, b - y, (c - z + 0.055) * 0.8) - r, [k * x - 0.05, y - 0.05, z - 0.11], [k * x + 0.05, y + 0.05, z + 0.0], 0.0125), partId('bumperF'), Mat.projector);
  }
  // Wipers rest on the bottom of the windscreen.
  const onGlass = (x: number, y: number) => { let a = s.roofFront - 0.1, b = s.cowl + 0.3; for (let i = 0; i < 18; i++) { const m = (a + b) / 2; if (sh.at(x, y, m) < 0) a = m; else b = m; } return [x, y + 0.012, a + 0.012]; };
  for (const [x0, x1] of [[0.62, 0.05], [0, -0.55]]) {
    const p = Array.from({ length: 6 }, (_, i) => onGlass((x0 + (x1 - x0) * (i / 5)) * hw / 0.92, s.cowlY + 0.045 + 0.05 * Math.sin((i / 5) * 2.6)));
    shell.add(tube(p, 0.007, 5), 0, Mat.rubber);
  }
  if (s.id !== 'van') for (const k of s.id === 'sedan' ? [1, -1] : [-1]) {
    const x = k * hw * 0.62, y = sh.sill(-s.length / 2 + 0.1) + 0.045, z = faceZ(sh, x, y + 0.05, -1);
    shell.add(tube([[x, y, z + 0.4], [x, y, z + 0.12], [x, y, z - 0.012]], 0.036, 14), 0, Mat.chrome);
    shell.add(tube([[x, y, z - 0.012], [x, y, z + 0.12]], 0.031, 14), 0, Mat.rubber);
  }
  if (s.id === 'sedan' || s.id === 'suv') {
    const z = s.roofRear + 0.12, y = sh.topY(z);
    shell.add(solid((a, b, c) => { const h = sat((b - y) / 0.06); return smax(Math.hypot(a / (0.018 * (1.15 - h)), (c - z - h * 0.05 * -1) / (0.075 * (1.1 - h * 0.8))) * 0.018 - 0.018, b - y - 0.055, 0.01); },
      [-0.035, y - 0.01, z - 0.13], [0.035, y + 0.07, z + 0.1], 0.0125), 0, Mat.paint);
  }
  if (s.id === 'suv') for (const k of [1, -1]) {
    const p = Array.from({ length: 9 }, (_, i) => { const z = s.roofFront - 0.12 + (s.roofRear - s.roofFront + 0.35) * (i / 8), x = 0.56; const e = i === 0 || i === 8 ? 0.004 : 0.045; let y = sh.topY(z); for (let q = 0; q < 12; q++) y -= sh.at(x, y, z); return [k * x, y + e, z]; });
    shell.add(tube(p, 0.014, 7), 0, Mat.chrome);
  }
}

/** Seats, dashboard, door posts. The driver's figure, steering wheel and airbags belong to src/drivers. */
function cabin(shell: Builder, s: VehicleSpec, lod: Detail): void {
  const sh = shapeFor(s), [sx, sy, sz] = s.seat, cell = lod.fine ? 0.05 : 0.16;
  const seat = (cx: number, cz: number, w: number) => {
    const base = rbox(cx, sy - 0.03, cz + 0.02, w, 0.17, 0.54, 0.06, 0.1), back = rbox(cx, sy + 0.35, cz - 0.34, w * 0.94, 0.66, 0.14, 0.06, 0.26);
    const bolster = (x: number, y: number, z: number) => Math.min(rbox(cx - w * 0.42, sy + 0.28, cz - 0.27, 0.08, 0.44, 0.17, 0.035, 0.26)(x, y, z), rbox(cx + w * 0.42, sy + 0.28, cz - 0.27, 0.08, 0.44, 0.17, 0.035, 0.26)(x, y, z));
    const f = (x: number, y: number, z: number) => smin(smin(base(x, y, z), back(x, y, z), 0.06), bolster(x, y, z), 0.05);
    shell.add(solid(f, [cx - w / 2 - 0.08, sy - 0.2, cz - 0.62], [cx + w / 2 + 0.08, sy + 0.74, cz + 0.36], cell), 0, Mat.seat);
    const heads = w > 0.7 ? [-0.42, 0.42] : [0];
    for (const h of heads) shell.add(solid(rbox(cx + h, sy + 0.78, cz - 0.45, 0.25, 0.17, 0.1, 0.045, 0.2), [cx + h - 0.17, sy + 0.66, cz - 0.55], [cx + h + 0.17, sy + 0.9, cz - 0.34], cell * 0.8), 0, Mat.seat);
  };
  seat(sx, sz, 0.5); seat(-sx, sz, 0.5);
  if (s.id === 'sedan' || s.id === 'suv') seat(0, sz - 0.86, 1.28);
  if (s.id === 'pickup') { /* cab ends behind the front seats */ }
  const w = sh.halfAt(s.beltY - 0.1, s.cowl - 0.3) * 2 - 0.1, dz = Math.max(s.cowl - 0.2, sz + 0.72);
  const dash = rbox(0, s.beltY - 0.13, dz, w, 0.24, 0.34, 0.07, 0.25), hump = rbox(sx, s.beltY - 0.03, dz - 0.06, 0.36, 0.12, 0.26, 0.05, 0.2);
  const console_ = rbox(0, sy - 0.02, (dz + sz) / 2 - 0.05, 0.22, 0.24, dz - sz + 0.3, 0.05);
  shell.add(solid((x, y, z) => smin(smin(dash(x, y, z), hump(x, y, z), 0.05), console_(x, y, z), 0.06), [-w / 2 - 0.1, sy - 0.25, sz - 0.4], [w / 2 + 0.1, s.beltY + 0.1, dz + 0.3], cell), 0, Mat.cabin);
  if (!lod.fine) return;
  const post = (z: number, y1: number) => {
    for (const k of [1, -1]) {
      const p = Array.from({ length: 7 }, (_, i) => { const y = sh.sill(z) + 0.12 + (y1 - sh.sill(z) - 0.12) * (i / 6); return [k * (sh.halfAt(y, z) - 0.07), y, z]; });
      shell.add(tube(p, 0.045, 7), 0, Mat.cabin);
    }
  };
  post(s.bPillar, s.height - 0.1);
  // From the dash to the foot of the windscreen, and the wall in front of everyone's feet.
  const foot = sh.topY(s.cowl - 0.02), z9 = s.cowl + 0.18, yd = s.beltY - 0.03;
  const under = (gap: number, f: (x: number, y: number, z: number) => number) => (x: number, y: number, z: number) => Math.max(f(x, y, z), sh.at(x, y, z) + gap);
  shell.add(solid(under(0.02, (x, y, z) => Math.max(Math.abs(x) - w / 2 - 0.03, dz - z, z - z9, y - yd - (foot + 0.03 - yd) * Math.max(0, (z - dz) / (s.cowl - dz)), yd - 0.12 - y)),
    [-w / 2 - 0.08, yd - 0.16, dz - 0.04], [w / 2 + 0.08, foot + 0.14, z9 + 0.04], 0.045), 0, Mat.cabin);
  shell.add(solid(under(0.05, rbox(0, (s.beltY + s.clearance) / 2, s.cowl - 0.04, s.width - 0.12, s.beltY - s.clearance, 0.1, 0.01)), [-s.width / 2, s.clearance, s.cowl - 0.14], [s.width / 2, s.beltY + 0.04, s.cowl + 0.06], 0.06), 0, Mat.cabin);
  /** A flat picture facing the seats, leaning back by `lean`. */
  const face = (cx: number, cy: number, cz: number, fw: number, fh: number, lean: number, mat: number, turn = 0) => {
    const n = [Math.sin(turn), Math.sin(lean), -Math.cos(lean)];
    const c = [[1, -1], [-1, -1], [-1, 1], [1, 1]].map(([a, b]): Pt => ({ ...pt([cx + (a * fw) / 2 * Math.cos(turn), cy + (b * fh) / 2 * Math.cos(lean), cz + (b * fh) / 2 * Math.sin(lean) + (a * fw) / 2 * Math.sin(turn)], n), u: (a + 1) / 2, side: (b + 1) / 2 }));
    shell.add([c[0], c[1], c[2], c[0], c[2], c[3]], 0, mat, (q) => q.side, (q) => q.u);
  };
  face(sx, s.beltY - 0.028, dz - 0.2, 0.31, 0.1, 0.2, Mat.dials);
  shell.add(solid(rbox(0, s.beltY + 0.005, dz - 0.19, 0.25, 0.15, 0.022, 0.008, -0.12), [-0.15, s.beltY - 0.09, dz - 0.24], [0.15, s.beltY + 0.1, dz - 0.14], 0.03), 0, Mat.cabin);
  face(0, s.beltY + 0.005, dz - 0.205, 0.235, 0.135, 0.12, Mat.screen);
  for (const x of [sx + 0.27, -sx - 0.27, 0.19, -0.19]) if (Math.abs(x) < w / 2 - 0.06) shell.add(solid(rbox(x, s.beltY - 0.1, dz - 0.17, 0.11, 0.065, 0.03, 0.008, 0.25), [x - 0.08, s.beltY - 0.15, dz - 0.22], [x + 0.08, s.beltY - 0.05, dz - 0.12], 0.025), 0, Mat.grille);
  // Rear-view mirror, hung from the top of the windscreen.
  const my = s.height - 0.17; let mz = s.cowl;
  while (mz > s.roofFront - 0.2 && sh.at(0, my, mz) > -0.09) mz -= 0.01;
  const turn = Math.sign(sx) * 0.24, ct = Math.cos(turn), st = Math.sin(turn), glass = rbox(0, 0, 0, 0.25, 0.07, 0.035, 0.014);
  shell.add(solid((x, y, z) => glass(x * ct + (z - mz) * st, y - my, (z - mz) * ct - x * st), [-0.15, my - 0.06, mz - 0.07], [0.15, my + 0.06, mz + 0.07], 0.02), 0, Mat.cabin);
  face(st * 0.022, my, mz - ct * 0.022, 0.232, 0.054, 0.06, Mat.mirror, turn);
  shell.add(tube([[0, my, mz], [0, my + 0.05, mz + 0.015], [0, my + 0.1, mz + 0.005]], 0.012, 6), 0, Mat.rubber);
  // Sun visors against the roof, and something to pull the door shut by.
  for (const k of [1, -1]) {
    const vz = s.roofFront - 0.09, vy = sh.topY(vz) - 0.055;
    shell.add(solid(rbox(k * Math.abs(sx), vy, vz, 0.36, 0.022, 0.15, 0.01), [k * Math.abs(sx) - 0.22, vy - 0.04, vz - 0.11], [k * Math.abs(sx) + 0.22, vy + 0.04, vz + 0.11], 0.035), 0, Mat.cover);
    const az = sz + 0.3, ay = s.beltY - 0.27, ax = k * (sh.halfAt(ay, az) - 0.11);
    shell.add(solid(rbox(ax, ay, az, 0.09, 0.06, 0.44, 0.025), [Math.min(ax - 0.07, ax + 0.07), ay - 0.06, az - 0.26], [ax + 0.07, ay + 0.06, az + 0.26], 0.035), partId(k > 0 ? 'doorFL' : 'doorFR'), Mat.cabin);
  }
  const y = s.clearance + 0.13, z0 = s.id === 'van' ? -2.6 : Math.max(s.deck - 0.1, -s.length / 2 + 0.4), z1 = s.cowl - 0.05, X = s.width / 2 - 0.1;
  const floor: Tris = [], n = 10;
  for (let i = 0; i < n; i++) for (let j = 0; j < 4; j++) {
    const a = z0 + ((z1 - z0) * i) / n, b = z0 + ((z1 - z0) * (i + 1)) / n, l = -X + (2 * X * j) / 4, r = -X + (2 * X * (j + 1)) / 4;
    if (a < s.rearAxle + 0.5 && (j === 0 || j === 3)) continue;
    const q = [[l, a], [r, a], [r, b], [l, b]].map(([x, z]) => pt([x, y, z], [0, 1, 0]));
    floor.push(q[0], q[2], q[1], q[0], q[3], q[2]);
  }
  shell.add(floor, 0, Mat.cabin);
}

function wells(shell: Builder, sh: Shape, lod: Detail): void {
  const s = sh.s, hw = s.width / 2, c = s.clearance, R = sh.archR + 0.012;
  // Wheel wells: a drum around each wheel, closed on the inside.
  const seg = lod.fine ? 18 : 8;
  for (const z0 of [s.frontAxle, s.rearAxle]) for (const k of [1, -1]) {
    const well: Tris = [], y0 = s.wheelRadius + 0.01, xi = k * (hw - 0.37);
    for (let i = 0; i < seg; i++) {
      const P = (j: number, inner: boolean) => {
        const a = -0.5 + ((Math.PI + 1) * j) / seg, y = y0 + Math.sin(a) * R, z = z0 + Math.cos(a) * R, xo = Math.max(0.3, sh.halfAt(Math.max(y, c + 0.12), z) - 0.02);
        return pt([inner ? xi : k * xo, y, z], [0, -Math.sin(a), -Math.cos(a)]);
      };
      const a = P(i, false), b = P(i + 1, false), e = P(i, true), f = P(i + 1, true), m = pt([xi, y0, z0], [k, 0, 0]);
      if (k > 0) well.push(a, e, b, b, e, f, m, { ...e, nx: k, ny: 0, nz: 0 }, { ...f, nx: k, ny: 0, nz: 0 });
      else well.push(a, b, e, b, f, e, m, { ...f, nx: k, ny: 0, nz: 0 }, { ...e, nx: k, ny: 0, nz: 0 });
    }
    shell.add(well, 0, Mat.hidden);
  }
}

/** What shows once panels are gone: engine, radiator, crash beams, axles. */
function mechanics(shell: Builder, sh: Shape): void {
  const s = sh.s, hw = s.width / 2, c = s.clearance, hl = s.length / 2;
  const top = Math.min(sh.topY(s.frontAxle), sh.topY(s.frontAxle + 0.35)) - 0.1, ez = s.id === 'van' ? s.frontAxle + 0.25 : s.frontAxle - 0.02;
  const block = rbox(0, (c + 0.1 + top) / 2 - 0.02, ez, 0.62, top - c - 0.16, 0.6, 0.05);
  const cover = rbox(0, top - 0.06, ez, 0.56, 0.08, 0.5, 0.03);
  const ribs = (x: number, y: number, z: number) => rbox(0, top - 0.02, ez, 0.4, 0.05, 0.44, 0.015)(x, y, z) + 0.008 * Math.sin(z * 70);
  shell.add(solid((x, y, z) => Math.min(smin(block(x, y, z), cover(x, y, z), 0.02), ribs(x, y, z)), [-0.36, c, ez - 0.36], [0.36, top + 0.05, ez + 0.36], 0.036), 0, Mat.alloy);
  shell.add(solid(rbox(0.52, top - 0.12, ez - 0.1, 0.2, 0.2, 0.28, 0.02), [0.4, top - 0.26, ez - 0.28], [0.66, top + 0.02, ez + 0.08], 0.05), 0, Mat.rubber);
  shell.add(solid(rbox(-0.52, top - 0.12, ez + 0.06, 0.22, 0.18, 0.34, 0.04), [-0.68, top - 0.26, ez - 0.15], [-0.36, top + 0.02, ez + 0.28], 0.05), 0, Mat.plastic);
  shell.add(tube([[-0.5, top - 0.06, ez + 0.15], [-0.36, top - 0.02, ez + 0.3], [-0.1, top - 0.03, ez + 0.32], [0.05, top - 0.06, ez + 0.2]], 0.035), 0, Mat.rubber);
  shell.add(tube([[0.3, top - 0.1, ez + 0.2], [0.34, top - 0.08, ez + 0.34], [0.25, top - 0.12, hl - 0.44]], 0.022), 0, Mat.rubber);
  const fy = s.id === 'pickup' ? 0.66 : s.id === 'suv' ? 0.58 : 0.5;
  shell.add(solid(rbox(0, fy + 0.03, hl - 0.44, 1.14, 0.42, 0.06, 0.012), [-0.62, fy - 0.22, hl - 0.52], [0.62, fy + 0.28, hl - 0.36], 0.06), 0, Mat.grille);
  shell.add(solid((x, y, z) => rbox(0, fy, hl - 0.31, 1.24, 0.12, 0.08, 0.02)(x, y, z + x * x * 0.22), [-0.7, fy - 0.1, hl - 0.6], [0.7, fy + 0.1, hl - 0.22], 0.045), 0, Mat.steel);
  shell.add(solid((x, y, z) => rbox(0, fy + 0.03, -hl + 0.2, 1.24, 0.12, 0.08, 0.02)(x, y, z - x * x * 0.1), [-0.7, fy - 0.08, -hl + 0.12], [0.7, fy + 0.14, -hl + 0.42], 0.045), 0, Mat.steel);
  for (const k of [1, -1]) {
    shell.add(tube([[k * 0.47, fy, hl - 0.4], [k * 0.47, fy, s.frontAxle], [k * 0.44, c + 0.13, s.frontAxle - 0.5]], 0.045, 6), 0, Mat.steel);
    shell.add(tube([[k * (hw - 0.16), s.wheelRadius, s.frontAxle], [k * 0.3, s.wheelRadius - 0.03, s.frontAxle]], 0.024), 0, Mat.steel);
    shell.add(tube([[k * (hw - 0.3), s.wheelRadius, s.frontAxle - 0.02], [k * (hw - 0.44), Math.min(top, s.wheelRadius + 0.5), s.frontAxle - 0.04]], 0.05, 9), 0, Mat.steel);
  }
  shell.add(tube([[hw - 0.16, s.wheelRadius, s.rearAxle], [0, s.wheelRadius + 0.01, s.rearAxle], [-hw + 0.16, s.wheelRadius, s.rearAxle]], 0.04), 0, Mat.steel);
  shell.add(tube([[0.12, c + 0.01, s.frontAxle - 0.4], [0.16, c - 0.005, 0], [-0.1, c + 0.02, s.rearAxle + 0.3], [-hw * 0.6, sh.sill(-hl + 0.2) + 0.04, -hl + 0.5]], 0.032), 0, Mat.steel);
}

export const PART_COUNT = PARTS.length;

/** Outline used to cast the car's shadow. */
export function buildShade(s: VehicleSpec): BufferGeometry {
  const g = buildBody(s, SHADE).shell, P = g.attributes.position, N = g.attributes.normal;
  for (let i = 0; i < P.count; i++) P.setXYZ(i, P.getX(i) - N.getX(i) * 0.025, P.getY(i) - N.getY(i) * 0.025, P.getZ(i) - N.getZ(i) * 0.025);
  return g;
}
