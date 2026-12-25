import { BufferAttribute, BufferGeometry } from 'three';
import { sat, smax, smin } from './curves';
import { latticeCoords, latticeFor } from './lattice';
import { furnish } from './cabin';
import { cuts } from './cuts';
import { border, skin, solid, split, type Cut, type Pt, type Tris } from './mesher';
import { mirrorPlan } from './mirrorPlan';
import { Mat, PARTS, partId, shapeFor, type PartName, type Shape } from './shape';
import type { Axle, VehicleSpec } from './spec';
import { floorCut, under } from './under';

/**
 * Vertex layout: position, normal, aLatt (place in the crash grid) and
 * aInfo = part, material, metres to the nearest panel gap (glass: to the pane's rim), extra (pane bit or metres to a lamp's rim).
 */
/**
 * The indices of the shell come in three groups. The first `belly` are a flat floor, only for cars nothing has happened to.
 * After the first `covered` come the engine bay and the real underside, only for the others.
 */
export interface BodyGeometry { shell: BufferGeometry; glass: BufferGeometry; belly: number; covered: number }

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
  /** Carries everything made so far forward by `z`. */
  shift(z: number): void { for (let i = 2; i < this.pos.length; i += 3) this.pos[i] += z; }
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
export const moved = (t: Tris, by: number, flip: boolean): Tris => {
  const m = new Map<Pt, Pt>(), f = flip ? -1 : 1;
  const out = t.map((q) => { let r = m.get(q); if (!r) m.set(q, (r = { ...q, x: q.x - q.nx * by, y: q.y - q.ny * by, z: q.z - q.nz * by, nx: q.nx * f, ny: q.ny * f, nz: q.nz * f })); return r; });
  if (flip) for (let i = 0; i < out.length; i += 3) { const a = out[i]; out[i] = out[i + 1]; out[i + 1] = a; }
  return out;
};
/** The folded-in lip along the open edge of a patch. Faces away from the patch. */
export function lip(t: Tris, depth: number, inward = false): Tris {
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
/** What is built of a body that becomes part of a bigger one: everything where `keep` is negative. */
export interface Share { keep?: Cut; cell?: number; /** Without a cabin. */ plain?: boolean; /** With a floor of its own, which cars that show their underside leave out. */ floor?: boolean }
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
  const shell = new Builder(), glass = new Builder();
  const belly = fillBody(shell, glass, s, lod, { floor: true }), covered = shell.idx.length;
  if (lod.fine) mechanics(shell, shapeFor(s));
  if (lod.panels) under(shell, shapeFor(s), LODS.indexOf(lod));
  return { shell: shell.finish(s), glass: glass.finish(s), belly, covered };
}

/** Everything but what lies under the bonnet and the floor. Returns how many indices the flat floor takes up, at the start. */
export function fillBody(shell: Builder, glass: Builder, s: VehicleSpec, lod: Detail, share: Share = {}): number {
  const sh = shapeFor(s), d = sh.d, C = cuts(sh), hw = s.width / 2, van = s.id === 'van';
  let rest = skin(sh, share.cell ?? lod.cell);
  const take = (g: Cut) => { const [a, b] = split(sh, rest, g); rest = b; return a; };
  if (share.keep) rest = take(share.keep);

  // Wheel openings.
  take((q) => Math.max(C.arch(q), hw - 0.36 - Math.abs(q.x)));

  // The flat floor comes first, so cars that show their real underside can leave it out.
  if (lod.panels && share.floor) shell.add(take(floorCut(sh)), 0, Mat.plastic);
  const belly = shell.idx.length;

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
  cutOut((q) => C.grille(q) - 0.012, s.id === 'pickup' || s.id === 'suv' || s.id === 'semiCab' ? Mat.chrome : Mat.rubber);
  cutOut(C.intake, Mat.grille, C.intake, 0.045);
  if (s.rearEngine) cutOut((q) => Math.max(smax(Math.abs(q.x) - 0.86, Math.abs(q.y - 1.12) - 0.24, 0.05), q.z + s.length / 2 - 0.3), Mat.grille, undefined, 0.03);
  if (s.id === 'sedan' || s.id === 'suv') cutOut(C.vent, Mat.plastic, C.vent, 0.02);
  if (s.id === 'pickup' || s.id === 'semiCab') cutOut((q) => Math.max(q.y - d.bumperF, s.frontAxle + (s.id === 'pickup' ? 0.3 : 0.55) - q.z), Mat.chrome);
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
  const lines: [Cut, (x: number) => PartName][] = [
    [C.hood, () => 'hood'],
    [C.trunk, (x) => (d.tailgate === 'barn' && x < 0 ? 'barnR' : 'trunk')],
    [C.doorF, (x) => (x > 0 ? 'doorFL' : 'doorFR')],
    ...(C.doorR ? [[C.doorR, (x: number) => (x > 0 ? 'doorRL' : 'doorRR')] as [Cut, (x: number) => PartName]] : []),
    [C.bumperF, () => 'bumperF'], [C.bumperR, () => 'bumperR'],
    [C.fender, (x) => (x > 0 ? 'fenderL' : 'fenderR')],
  ];
  const plan = lines.filter(([, name]) => C.built(name(1)) || C.built(name(-1)));
  const barn: Cut = (q) => (C.trunk(q) < 0 ? Math.abs(q.x) : 1);
  const edge = (q: Pt) => {
    let e = 1;
    for (const [g] of plan) { const f = g(q); e = Math.min(e, Math.abs(f)); if (f < 0) break; }
    if (C.lids) e = Math.min(e, C.lids(q));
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
  if (lod.cabin && !share.plain) cabin(shell, s, lod, !!share.keep || s.id === 'semiCab');
  if (lod.panels) wells(shell, sh, lod, share);
  return belly;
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
  const tall = s.mirrors ?? (s.id === 'pickup' || s.id === 'van' ? 1.45 : 1);
  for (const k of [1, -1]) {
    const part = partId(k > 0 ? 'mirrorL' : 'mirrorR');
    const z = C.doorZ - (s.id === 'van' ? -0.12 : 0.1), y = sh.belt(z) + 0.075 * tall, x0 = sh.halfAt(y - 0.02, z), cx = k * (x0 + 0.115);
    // A tall one reaches further back, so that its glass, which leans, still cuts all of it.
    const deep = tall > 2 ? 0.05 : 0;
    const body = rbox(cx, y, z, 0.2, 0.125 * tall, 0.11 + 2 * deep, 0.05, 0.05), arm = rbox(k * (x0 + 0.01), y - 0.05 * tall, z, 0.1, 0.03, 0.06, 0.014);
    const { at, n } = mirrorPlan(s)[k > 0 ? 1 : 2], glass = (a: number, b: number, c: number) => (a - at[0]) * n[0] + (b - at[1]) * n[1] + (c - at[2]) * n[2];
    const f = (a: number, b: number, c: number) => {
      const m = smin(body(a, b, c), arm(a, b, c), 0.03);
      return smax(m, glass(a, b, c), 0.008);
    };
    const t = solid(f, [Math.min(cx - k * 0.2, cx + k * 0.16), y - 0.16 * tall, z - 0.1 - deep], [Math.max(cx - k * 0.2, cx + k * 0.16), y + 0.12 * tall, z + 0.1 + deep], fine ? 0.02 : 0.05);
    const back: Tris = [], front: Tris = [];
    for (let i = 0; i < t.length; i += 3) ([0, 1, 2].every((q) => t[i + q].nx * n[0] + t[i + q].ny * n[1] + t[i + q].nz * n[2] > 0.98) && Math.abs(t[i].x - cx) < 0.088 ? back : front).push(t[i], t[i + 1], t[i + 2]);
    shell.add(front, part, s.id === 'van' ? Mat.plastic : Mat.paint); shell.add(back, part, Mat.mirror);
    if (!fine) continue;
    const doors = ([[k > 0 ? 'doorFL' : 'doorFR', s.bPillar + 0.13]] as [PartName, number][]).filter(([p]) => C.built(p));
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
  if (C.built('bumperR')) plate(d.tailgate === 'boot' ? (d.lampR[1] + d.lampR[2]) / 2 - 0.01 : d.tailgate === 'hatch' ? 0.86 : 0.56, -1, d.tailgate === 'boot' || d.tailgate === 'hatch' ? 'trunk' : 'bumperR');
  plate(s.id === 'sedan' ? 0.43 : s.id === 'suv' ? 0.545 : s.id === 'pickup' ? 0.67 : s.axles || s.id === 'semiCab' ? 0.5 : 0.58, 1, 'bumperF');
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
    shell.add(tube(p, 0.007, 5), 0, Mat.rubber, far, () => 9);
  }
  if (s.id !== 'van' && s.width < 2.1) for (const k of s.id === 'sedan' ? [1, -1] : [-1]) {
    const x = k * hw * 0.62, y = sh.sill(-s.length / 2 + 0.1) + 0.045, z = faceZ(sh, x, y + 0.05, -1);
    shell.add(tube([[x, y, z + 0.4], [x, y, z + 0.12], [x, y, z - 0.012]], 0.036, 14), 0, Mat.chrome);
    shell.add(tube([[x, y, z - 0.012], [x, y, z + 0.12]], 0.031, 14), 0, Mat.rubber);
  }
  if (s.id === 'sedan' || s.id === 'suv') {
    const z = s.roofRear + 0.12, y = sh.topY(z);
    shell.add(solid((a, b, c) => { const h = sat((b - y) / 0.06); return smax(Math.hypot(a / (0.018 * (1.15 - h)), (c - z - h * 0.05 * -1) / (0.075 * (1.1 - h * 0.8))) * 0.018 - 0.018, b - y - 0.055, 0.01); },
      [-0.035, y + 0.002, z - 0.13], [0.035, y + 0.07, z + 0.1], 0.0125), 0, Mat.paint);
  }
  if (s.id === 'suv') for (const k of [1, -1]) {
    const p = Array.from({ length: 9 }, (_, i) => { const z = s.roofFront - 0.12 + (s.roofRear - s.roofFront + 0.35) * (i / 8), x = 0.56; const e = i === 0 || i === 8 ? 0.004 : 0.045; let y = sh.topY(z); for (let q = 0; q < 12; q++) y -= sh.at(x, y, z); return [k * x, y + e, z]; });
    shell.add(tube(p, 0.014, 7), 0, Mat.chrome);
  }
}

/** Seats and dashboard of a car seen from some way off. From close by `furnish` builds the real thing. */
function cabin(shell: Builder, s: VehicleSpec, lod: Detail, alone: boolean): void {
  if (lod.fine) { furnish(shell, s, alone); return; }
  const sh = shapeFor(s), [sx, sy, sz] = s.seat, cell = 0.16;
  const seat = (cx: number, cz: number, w: number) => {
    const base = rbox(cx, sy - 0.03, cz + 0.02, w, 0.17, 0.54, 0.06, 0.1), back = rbox(cx, sy + 0.35, cz - 0.34, w * 0.94, 0.66, 0.14, 0.06, 0.26);
    shell.add(solid((x, y, z) => smin(base(x, y, z), back(x, y, z), 0.06), [cx - w / 2 - 0.08, sy - 0.2, cz - 0.62], [cx + w / 2 + 0.08, sy + 0.74, cz + 0.36], cell), 0, Mat.seat, far, far);
    const heads = w > 0.7 ? [-0.42, 0.42] : [0];
    for (const h of heads) shell.add(solid(rbox(cx + h, sy + 0.78, cz - 0.45, 0.25, 0.17, 0.1, 0.045, 0.2), [cx + h - 0.17, sy + 0.66, cz - 0.55], [cx + h + 0.17, sy + 0.9, cz - 0.34], cell * 0.8), 0, Mat.seat, far, far);
  };
  seat(sx, sz, 0.5); seat(-sx, sz, 0.5);
  if (s.id === 'sedan' || s.id === 'suv') seat(0, sz - 0.86, 1.28);
  const w = sh.halfAt(s.beltY - 0.1, s.cowl - 0.3) * 2 - 0.1, dz = Math.max(s.cowl - 0.2, sz + 0.72);
  const dash = rbox(0, s.beltY - 0.13, dz, w, 0.24, 0.34, 0.07, 0.25), hump = rbox(sx, s.beltY - 0.03, dz - 0.06, 0.36, 0.12, 0.26, 0.05, 0.2);
  const console_ = rbox(0, sy - 0.02, (dz + sz) / 2 - 0.05, 0.22, 0.24, dz - sz + 0.3, 0.05);
  shell.add(solid((x, y, z) => smin(smin(dash(x, y, z), hump(x, y, z), 0.05), console_(x, y, z), 0.06), [-w / 2 - 0.1, sy - 0.25, sz - 0.4], [w / 2 + 0.1, s.beltY + 0.1, dz + 0.3], cell), 0, Mat.cabin);
}

function wells(shell: Builder, sh: Shape, lod: Detail, share: Share): void {
  const s = sh.s, hw = s.width / 2, c = s.clearance, R = sh.archR + 0.012;
  // Wheel wells: a drum around each wheel, closed on the inside.
  const seg = lod.fine ? 18 : 8;
  for (const { z: z0, twin } of (s.axles ?? [{ z: s.frontAxle }, { z: s.rearAxle }]) as readonly Axle[]) for (const k of Math.abs(z0) < s.length / 2 && (z0 > (share.keep ? s.bPillar : -99)) ? [1, -1] : []) {
    const well: Tris = [], y0 = s.wheelRadius + 0.01, xi = k * (hw - (twin ? 0.68 : 0.37)), dip = Math.asin(Math.min(0.48, Math.max(0, (y0 - sh.sill(z0) - 0.01) / R))); // no lower than the floor
    for (let i = 0; i < seg; i++) {
      const P = (j: number, inner: boolean) => {
        const a = -dip + ((Math.PI + 2 * dip) * j) / seg, y = y0 + Math.sin(a) * R, z = z0 + Math.cos(a) * R, xo = Math.max(0.3, sh.halfAt(Math.max(y, c + 0.12), z) - 0.02);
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
export function mechanics(shell: Builder, sh: Shape, front = false): void {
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
  if (!front) shell.add(solid((x, y, z) => rbox(0, fy + 0.03, -hl + 0.2, 1.24, 0.12, 0.08, 0.02)(x, y, z - x * x * 0.1), [-0.7, fy - 0.08, -hl + 0.12], [0.7, fy + 0.14, -hl + 0.42], 0.045), 0, Mat.steel);
  for (const k of [1, -1]) {
    shell.add(tube([[k * 0.47, fy, hl - 0.4], [k * 0.47, fy, s.frontAxle], [k * 0.44, c + 0.13, s.frontAxle - 0.5]], 0.045, 6), 0, Mat.steel);
    shell.add(tube([[k * (hw - 0.16), s.wheelRadius, s.frontAxle], [k * 0.3, s.wheelRadius - 0.03, s.frontAxle]], 0.024), 0, Mat.steel);
    shell.add(tube([[k * (hw - 0.3), s.wheelRadius, s.frontAxle - 0.02], [k * (hw - 0.44), Math.min(top, s.wheelRadius + 0.5), s.frontAxle - 0.04]], 0.05, 9), 0, Mat.steel);
  }
  if (front) return;
  shell.add(tube([[hw - 0.16, s.wheelRadius, s.rearAxle], [0, s.wheelRadius + 0.01, s.rearAxle], [-hw + 0.16, s.wheelRadius, s.rearAxle]], 0.04), 0, Mat.steel);
}

export const PART_COUNT = PARTS.length;

/** Outline used to cast the car's shadow. */
export function buildShade(s: VehicleSpec, big?: BufferGeometry): BufferGeometry {
  const g = big ?? buildBody(s, SHADE).shell, P = g.attributes.position, N = g.attributes.normal, floor = big ? () => 1 : floorCut(shapeFor(s));
  // The floor is pushed in, or a car on its roof would shade everything there is to see underneath.
  const onFloor = (i: number) => N.getY(i) < -0.7 && floor(pt([P.getX(i), P.getY(i), P.getZ(i)], [0, 0, 0])) < 0;
  for (let i = 0; i < P.count; i++) P.setXYZ(i, P.getX(i) - N.getX(i) * 0.025, P.getY(i) - N.getY(i) * 0.025 + (onFloor(i) ? 0.15 : 0), P.getZ(i) - N.getZ(i) * 0.025);
  return g;
}
