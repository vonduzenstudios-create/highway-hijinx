import { bump, curve, lerp, sat, smax, smin, step01 } from './curves';
import type { VehicleSpec } from './spec';

type Pts = readonly (readonly [number, number])[];

/**
 * Styling of one model. The body is two rounded solids: the lower body (sills to shoulder) and
 * the cabin above it. Curves run along z (metres from the middle) or along height.
 */
export interface Design {
  /** Half width as a share of the full half width, along z / half length. */
  plan: Pts;
  /** Lower edge, shoulder (side window base) and centre line of bonnet and boot lid, along z. */
  sill: Pts; belt: Pts; top: Pts;
  /** How far bonnet and boot fall from the centre to the edge. */
  crown: number;
  /** Side surface: [height share between sill and belt, metres inward]. */
  side: Pts;
  /** Sharp line along the side: height share, depth. */
  crease: [number, number];
  /** Metres the face leans back, by height. */
  nose: Pts; tail: Pts;
  /** How much the ends curve back toward the corners, and the corner radius. */
  noseBow: number; tailBow: number; noseR: number; tailR: number;
  /** Cabin: step in at the base, lean, barrel curve. */
  ledge: number; lean: number; barrel: number;
  roof: Pts; roofCrown: number;
  wsBow: number; bkBow: number;
  /** Radii: roof to side, screen to side, roof to windscreen, roof to rear screen. */
  rSide: number; rPillar: number; rFront: number; rBack: number;
  /** Raised panel along the bonnet. */
  bonnet: number;
  flare: number;
  /** Side doors end here, and the tail opens this way. */
  doorRear: number | null;
  tailgate: 'boot' | 'hatch' | 'drop' | 'barn' | 'none';
  /** Lamps: front [inner x share, bottom y, top y, sweep], rear the same. Heights at the inner end. */
  lampF: [number, number, number, number]; lampR: [number, number, number, number];
  /** Grille: half width share, bottom, top. Lower intake the same. */
  grille: [number, number, number]; intake: [number, number, number];
  /** Horizontal seam between bumper cover and body, front corners and rear. */
  bumperF: number; bumperR: number;
  /** Tall vehicles: where the front doors end, and how far side windows and windscreen stay below the roof. */
  doorTop?: number; glassTop?: number; screenTop?: number;
  /** Metres from one post between the side windows to the next. */
  posts?: number;
  /** Panels this one is built without. */
  lacks?: readonly string[];
}

const DESIGNS: Record<string, Design> = {
  sedan: {
    plan: [[-1, 0.87], [-0.72, 0.96], [-0.3, 1], [0.2, 1], [0.6, 0.985], [0.82, 0.955], [1, 0.87]],
    sill: [[-2.37, 0.3], [-1.9, 0.21], [-1, 0.17], [1, 0.17], [1.95, 0.18], [2.37, 0.21]],
    belt: [[-2.37, 0.99], [-1.7, 0.99], [-0.9, 0.965], [0.9, 0.915], [1.5, 0.86], [2.1, 0.75], [2.37, 0.68]],
    top: [[-2.37, 1.06], [-2.2, 1.075], [-1.75, 1.085], [-0.8, 1.05], [0.6, 1.02], [1.02, 0.99], [1.5, 0.92], [2.0, 0.82], [2.37, 0.71]],
    crown: 0.075,
    side: [[0, 0.085], [0.1, 0.04], [0.24, 0.022], [0.45, 0.02], [0.62, 0.008], [0.74, 0], [0.88, 0.012], [1, 0.04]],
    crease: [0.74, 0.012],
    nose: [[0.18, 0.1], [0.3, 0.025], [0.48, 0], [0.62, 0.035], [0.72, 0.1], [0.85, 0.24]],
    tail: [[0.2, 0.14], [0.36, 0.03], [0.55, 0], [0.75, 0.045], [0.95, 0.085], [1.07, 0.06], [1.2, 0.05]],
    noseBow: 0.27, tailBow: 0.17, noseR: 0.34, tailR: 0.26,
    ledge: 0.055, lean: 0.36, barrel: 0.28,
    roof: [[-2, 1.18], [-1.4, 1.335], [-0.85, 1.412], [-0.2, 1.45], [0.2, 1.43], [0.6, 1.36]], roofCrown: 0.035,
    wsBow: 0.17, bkBow: 0.14, rSide: 0.12, rPillar: 0.075, rFront: 0.16, rBack: 0.24,
    bonnet: 0.014, flare: 0.016, doorRear: -1.13, tailgate: 'boot',
    lampF: [0.5, 0.6, 0.69, 0.1], lampR: [0.44, 0.83, 0.94, 0.03],
    grille: [0.4, 0.5, 0.655], intake: [0.62, 0.25, 0.37], bumperF: 0.6, bumperR: 0.72,
  },
  suv: {
    plan: [[-1, 0.9], [-0.75, 0.97], [-0.3, 1], [0.2, 1], [0.62, 0.99], [0.84, 0.965], [1, 0.89]],
    sill: [[-2.35, 0.38], [-1.9, 0.28], [-1, 0.22], [1, 0.22], [1.95, 0.25], [2.35, 0.32]],
    belt: [[-2.35, 1.1], [-1.6, 1.11], [-0.8, 1.09], [0.9, 1.05], [1.5, 1.01], [2.1, 0.92], [2.35, 0.86]],
    top: [[-2.35, 1.2], [-1.8, 1.2], [-0.8, 1.18], [0.6, 1.17], [1.02, 1.14], [1.5, 1.09], [2.0, 1.01], [2.35, 0.91]],
    crown: 0.07,
    side: [[0, 0.09], [0.1, 0.045], [0.24, 0.025], [0.45, 0.024], [0.62, 0.01], [0.76, 0], [0.88, 0.01], [1, 0.035]],
    crease: [0.76, 0.013],
    nose: [[0.25, 0.12], [0.38, 0.03], [0.58, 0], [0.76, 0.02], [0.88, 0.07], [1.02, 0.19]],
    tail: [[0.3, 0.12], [0.45, 0.02], [0.62, 0], [0.8, 0.07], [1.1, 0.1], [1.3, 0.12]],
    noseBow: 0.24, tailBow: 0.15, noseR: 0.3, tailR: 0.24,
    ledge: 0.045, lean: 0.24, barrel: 0.2,
    roof: [[-2.2, 1.585], [-1.75, 1.63], [-0.9, 1.685], [-0.1, 1.7], [0.3, 1.675], [0.7, 1.6]], roofCrown: 0.035,
    wsBow: 0.16, bkBow: 0.13, rSide: 0.11, rPillar: 0.075, rFront: 0.16, rBack: 0.1,
    bonnet: 0.02, flare: 0.02, doorRear: -1.08, tailgate: 'hatch',
    lampF: [0.56, 0.78, 0.875, 0.07], lampR: [0.56, 0.93, 1.06, 0.04],
    grille: [0.48, 0.6, 0.85], intake: [0.6, 0.36, 0.49], bumperF: 0.78, bumperR: 0.74,
  },
  pickup: {
    plan: [[-1, 0.965], [-0.8, 0.985], [-0.3, 1], [0.2, 1], [0.65, 1], [0.86, 0.985], [1, 0.93]],
    sill: [[-2.8, 0.52], [-2.3, 0.4], [-1.2, 0.3], [1.2, 0.3], [2.3, 0.34], [2.8, 0.42]],
    belt: [[-2.8, 1.2], [-1, 1.2], [0, 1.18], [1.1, 1.17], [1.8, 1.15], [2.5, 1.1], [2.8, 1.05]],
    top: [[-2.8, 1.24], [-1, 1.24], [0, 1.24], [1.12, 1.25], [1.8, 1.225], [2.4, 1.17], [2.8, 1.09]],
    crown: 0.045,
    side: [[0, 0.07], [0.1, 0.03], [0.25, 0.015], [0.5, 0.015], [0.68, 0.004], [0.8, 0], [0.9, 0.012], [1, 0.035]],
    crease: [0.8, 0.012],
    nose: [[0.36, 0.1], [0.5, 0.01], [0.68, 0], [0.75, 0.035], [1.0, 0.05], [1.14, 0.1], [1.25, 0.2]],
    tail: [[0.4, 0.08], [0.52, 0], [0.7, 0], [0.76, 0.06], [1.0, 0.065], [1.25, 0.07]],
    noseBow: 0.16, tailBow: 0.05, noseR: 0.24, tailR: 0.09,
    ledge: 0.05, lean: 0.23, barrel: 0.2,
    roof: [[-0.95, 1.8], [-0.7, 1.825], [-0.1, 1.86], [0.4, 1.85], [0.8, 1.79]], roofCrown: 0.04,
    wsBow: 0.13, bkBow: 0.04, rSide: 0.12, rPillar: 0.08, rFront: 0.16, rBack: 0.13,
    bonnet: 0.035, flare: 0.028, doorRear: -0.8, tailgate: 'drop',
    lampF: [0.66, 0.86, 1.06, 0.0], lampR: [0.8, 0.86, 1.15, 0.0],
    grille: [0.62, 0.78, 1.07], intake: [0.52, 0.48, 0.6], bumperF: 0.74, bumperR: 0.74,
  },
  van: {
    plan: [[-1, 0.965], [-0.8, 0.985], [-0.3, 1], [0.2, 1], [0.55, 0.985], [0.8, 0.94], [1, 0.84]],
    sill: [[-2.95, 0.36], [-2.4, 0.28], [-1, 0.22], [1.4, 0.22], [2.4, 0.22], [2.95, 0.27]],
    belt: [[-2.95, 1.25], [0, 1.25], [1.2, 1.2], [2, 1.14], [2.5, 1.02], [2.95, 0.88]],
    top: [[-2.95, 1.35], [0, 1.35], [1.6, 1.35], [2.1, 1.29], [2.5, 1.17], [2.95, 0.95]],
    crown: 0.075,
    side: [[0, 0.06], [0.1, 0.025], [0.25, 0.012], [0.5, 0.012], [0.7, 0.002], [0.8, 0], [1, 0.012]],
    crease: [0.42, 0.008],
    nose: [[0.22, 0.09], [0.36, 0.015], [0.55, 0], [0.72, 0.045], [0.95, 0.16], [1.1, 0.3]],
    tail: [[0.3, 0.05], [0.42, 0], [0.55, 0], [0.62, 0.05], [1.2, 0.055], [2.4, 0.09]],
    noseBow: 0.24, tailBow: 0.045, noseR: 0.32, tailR: 0.1,
    ledge: 0.012, lean: 0.075, barrel: 0.055,
    roof: [[-2.95, 2.49], [-1.5, 2.54], [0, 2.55], [0.9, 2.52], [1.3, 2.46], [1.7, 2.36]], roofCrown: 0.05,
    wsBow: 0.16, bkBow: 0.04, rSide: 0.14, rPillar: 0.1, rFront: 0.24, rBack: 0.12,
    bonnet: 0.018, flare: 0.018, doorRear: null, tailgate: 'barn',
    lampF: [0.56, 0.82, 0.97, 0.12], lampR: [0.86, 0.95, 1.4, 0.0],
    grille: [0.44, 0.66, 0.83], intake: [0.6, 0.36, 0.5], bumperF: 0.72, bumperR: 0.58,
  },
  semiCab: {
    plan: [[-1, 0.985], [-0.5, 1], [0.1, 1], [0.3, 0.99], [0.6, 0.975], [0.85, 0.93], [1, 0.84]],
    sill: [[-2.43, 1.0], [0.2, 1.0], [0.5, 0.9], [0.8, 0.52], [1.8, 0.37], [2.43, 0.38]],
    belt: [[-2.43, 1.86], [0, 1.86], [0.5, 1.83], [1.2, 1.64], [1.9, 1.42], [2.43, 1.12]],
    top: [[-2.43, 1.95], [0, 1.97], [0.5, 1.94], [1.2, 1.83], [1.9, 1.67], [2.2, 1.53], [2.43, 1.33]],
    crown: 0.12,
    side: [[0, 0.05], [0.1, 0.02], [0.3, 0.012], [0.6, 0.006], [0.8, 0], [1, 0.02]],
    crease: [0.8, 0.006],
    nose: [[0.36, 0.07], [0.5, 0.01], [0.62, 0], [0.8, 0.03], [1.1, 0.08], [1.35, 0.2], [1.6, 0.4]],
    tail: [[0.4, 0], [2, 0], [3.9, 0.02]],
    noseBow: 0.34, tailBow: 0.02, noseR: 0.3, tailR: 0.06,
    ledge: 0.012, lean: 0.03, barrel: 0.02,
    roof: [[-2.43, 3.87], [-1.9, 3.9], [-1.3, 3.8], [-0.7, 3.46], [-0.1, 2.98], [0.02, 2.9], [0.3, 2.74]], roofCrown: 0.07,
    wsBow: 0.2, bkBow: 0.02, rSide: 0.18, rPillar: 0.12, rFront: 0.12, rBack: 0.1,
    bonnet: 0.05, flare: 0.03, doorRear: null, tailgate: 'none',
    lampF: [0.62, 0.8, 1.02, 0.12], lampR: [2, 0, 0.1, 0],
    grille: [0.5, 0.66, 1.34], intake: [0.5, 0.42, 0.54], bumperF: 0.62, bumperR: 0,
    doorTop: 2.76, lacks: ['trunk', 'barnR', 'doorRL', 'doorRR', 'bumperR'],
  },
  // Curves swing out between points that lie far apart, so long straight stretches have extra ones at their ends.
  coach: {
    plan: [[-1, 0.965], [-0.95, 0.99], [-0.9, 1], [-0.85, 1], [0.8, 1], [0.86, 1], [0.95, 0.985], [1, 0.95]],
    sill: [[-6.2, 0.42], [-5, 0.32], [-3.6, 0.3], [-3, 0.3], [4.6, 0.3], [5.2, 0.3], [6.2, 0.32]],
    belt: [[-6.2, 1.62], [-5.6, 1.62], [3.8, 1.62], [4.4, 1.62], [5.4, 1.5], [6.2, 1.44]],
    top: [[-6.2, 1.95], [-5.6, 1.94], [3.4, 1.81], [4, 1.8], [5.7, 1.56], [6.02, 1.5], [6.2, 1.42]],
    crown: 0.02,
    side: [[0, 0.045], [0.08, 0.012], [0.2, 0], [1, 0]],
    crease: [0.5, 0],
    nose: [[0.3, 0.09], [0.45, 0.01], [0.8, 0], [1.2, 0.04], [1.5, 0.1]],
    tail: [[0.3, 0.09], [0.5, 0], [1.5, 0], [2.2, 0.04], [3.6, 0.15]],
    noseBow: 0.38, tailBow: 0.16, noseR: 0.14, tailR: 0.12,
    ledge: 0.0, lean: 0.018, barrel: 0.012,
    roof: [[-6.2, 3.5], [-5.6, 3.56], [-4.4, 3.6], [-3.8, 3.6], [3.4, 3.6], [4, 3.6], [5.2, 3.55], [5.66, 3.46], [6.2, 3.2]], roofCrown: 0.05,
    wsBow: 0.32, bkBow: 0.16, rSide: 0.2, rPillar: 0.15, rFront: 0.22, rBack: 0.2,
    bonnet: 0, flare: 0.006, doorRear: null, tailgate: 'none',
    lampF: [0.66, 0.74, 0.94, 0.02], lampR: [0.85, 0.95, 1.5, 0],
    grille: [0.3, 0.44, 0.6], intake: [0.55, 0.34, 0.4], bumperF: 0.62, bumperR: 0.66,
    doorTop: 3.0, glassTop: 0.62, screenTop: 0.34, posts: 1.42, lacks: ['hood', 'trunk', 'barnR', 'doorFL', 'doorRL', 'doorRR', 'fenderL', 'fenderR'],
  },
};

/** Which part a triangle belongs to. Everything but `shell` can come loose. */
export const PARTS = [
  'shell', 'hood', 'trunk', 'doorFL', 'doorFR', 'doorRL', 'doorRR', 'bumperF', 'bumperR', 'fenderL', 'fenderR', 'mirrorL', 'mirrorR', 'barnR',
] as const;
export type PartName = (typeof PARTS)[number];
export const partId = (p: PartName) => PARTS.indexOf(p);

/** What a triangle is made of. The shader has a table with the same numbers. */
export const Mat = {
  paint: 0, rubber: 1, plastic: 2, cabin: 3, seat: 4, lampHouse: 5, tail: 6, grille: 7, chrome: 8, steel: 9, plate: 10,
  inner: 11, cover: 12, drl: 13, projector: 14, amber: 15, mirror: 16, alloy: 17, hidden: 18, glass: 19, lens: 20, reflector: 21, dials: 22, screen: 23, beacon: 24,
  soft: 25, hide: 26, trim: 27, gloss: 28, carpet: 29, lining: 30, print: 31, slats: 32, board: 33,
  marker: 34, tape: 35, gel: 36, sheet: 37,
  under: 40, shield: 41, frame: 42,
} as const;

/** Panes, as bits, matching Glass in vehicle.ts. */
export type Region = { name: string; g: (x: number, y: number, z: number) => number };

/**
 * The exact outer surface of a model as a function: negative inside, zero on the skin, about
 * metres away from it. Meshes at every level of detail, panel gaps, glass and the crash
 * structure all come from this, so they always agree.
 */
export class Shape {
  readonly d: Design;
  /** Values at the last evaluated point: how far outside each face it is. */
  side = 0; top = 0; nose = 0; tail = 0; low = 0;
  gSide = 0; roof = 0; ws = 0; bk = 0; cabin = 0;
  /** |x| over the half width there. */
  u = 0;
  private plan: (z: number) => number;
  private sillF; private beltF; private topF; private sideF; private noseF; private tailF; private roofF;
  private wsN: [number, number]; private bkN: [number, number]; private bkBase: [number, number];
  readonly archR: number;
  private axles: number[];

  constructor(readonly s: VehicleSpec, design = DESIGNS[s.id]) {
    const d = (this.d = design), hl = s.length / 2, hw = s.width / 2;
    const plan = curve(d.plan);
    this.plan = (z) => hw * plan(z / hl);
    this.sillF = curve(d.sill); this.beltF = curve(d.belt); this.topF = curve(d.top); this.sideF = curve(d.side);
    this.noseF = curve(d.nose); this.tailF = curve(d.tail); this.roofF = curve(d.roof);
    const n = (z0: number, y0: number, z1: number, y1: number): [number, number] => {
      const l = Math.hypot(z1 - z0, y1 - y0), dir = z0 > z1 ? 1 : -1;
      return [Math.abs(z0 - z1) / l, (dir * (y1 - y0)) / l];
    };
    this.wsN = n(s.cowl, s.cowlY, s.roofFront, this.roofF(s.roofFront));
    this.bkBase = [s.deck, s.deckY];
    this.bkN = n(s.deck, s.deckY, s.roofRear, this.roofF(s.roofRear));
    this.archR = s.wheelRadius * 1.13;
    this.axles = s.axles?.map((a) => a.z) ?? [s.frontAxle, s.rearAxle];
  }

  sill(z: number): number { return this.sillF(z); }
  belt(z: number): number { return this.beltF(z); }
  halfPlan(z: number): number { return this.plan(z); }

  /** Distance to the nearer wheel arch centre in side view. */
  wheel(y: number, z: number): number {
    let away = Infinity;
    for (const a of this.axles) away = Math.min(away, Math.abs(z - a));
    return Math.hypot(y - this.s.wheelRadius - 0.01, away);
  }

  at(x: number, y: number, z: number): number {
    const d = this.d, s = this.s, ax = Math.abs(x), w = this.plan(z), hl = s.length / 2;
    const u = (this.u = ax / w), u2 = u * u;
    const y0 = this.sillF(z), y1 = this.beltF(z), t = (y - y0) / (y1 - y0);
    let inset = t > 1.1 ? this.sideF(1.1) + (t - 1.1) * 0.35 : this.sideF(Math.max(-0.2, t));
    const tc = (t - d.crease[0]) * (y1 - y0);
    inset += d.crease[1] * (1 - Math.exp(-Math.sqrt(tc * tc + 1e-5) / 0.05));
    const r = this.wheel(y, z);
    inset -= d.flare * bump(r - this.archR, 0.075) * step01(-0.1, 0.12, y - y0 + 0.1);
    if (s.id === 'van') inset += 0.014 * step01(0.02, -0.02, Math.max(Math.abs(y - 1.02) - 0.26, z - 0.35, -z - 2.62, this.archR + 0.09 - r));
    this.side = ax - w + inset;
    const hood = z > s.cowl - 0.3 ? 1 : 0;
    const crown = d.crown * u2 * (0.55 + 0.45 * u2);
    const rise = hood * d.bonnet * step01(0.66, 0.5, u + (z - s.cowl) * 0.06) * step01(s.cowl - 0.2, s.cowl + 0.2, z);
    this.top = (y - this.topF(z) + crown - rise) * 0.97;
    const bow = Math.pow(u, 2.3);
    this.nose = z - (hl - d.noseBow * bow - this.noseF(Math.max(0.1, y)));
    this.tail = -z - (hl - d.tailBow * bow - this.tailF(Math.max(0.1, y)));
    let low = smax(this.side, this.top, 0.075);
    low = smax(low, this.nose, d.noseR);
    low = smax(low, this.tail, d.tailR);
    low = smax(low, y0 - y, 0.07);
    this.low = low;

    const h = y - y1, back = step01(-0.3, -1, z / hl);
    this.gSide = (ax - (w - d.ledge - 0.05 * back * (s.id === 'sedan' ? 1 : 0.3) - d.lean * h - d.barrel * h * h)) * 0.94;
    if (s.id === 'van') this.gSide += 0.014 * step01(0.02, -0.02, Math.max(Math.abs(y - 1.78) - 0.36, z - 0.35, -z - 2.62));
    this.roof = y - this.roofF(z) + d.roofCrown * u2 * (0.6 + 0.6 * u2);
    const wy = this.wsN[0], wz = this.wsN[1], q = sat((y - s.cowlY) / (s.height - s.cowlY));
    this.ws = (y - s.cowlY) * wy + (z - s.cowl) * wz + d.wsBow * u2 * wz - 0.1 * q * (1 - q);
    const by = this.bkN[0], bz = this.bkN[1], qb = sat((y - this.bkBase[1]) / (s.height - this.bkBase[1]));
    this.bk = (y - this.bkBase[1]) * by + (z - this.bkBase[0]) * bz + d.bkBow * u2 * Math.abs(bz) - 0.08 * qb * (1 - qb);
    let g = smax(this.roof, this.ws, d.rFront);
    g = smax(g, this.bk, d.rBack);
    g = smax(g, this.gSide, lerp(d.rPillar, d.rSide, step01(s.beltY, s.height, y)));
    g = smax(g, y1 - (s.id === 'van' ? 0.45 : 0.035) - y, 0.01);
    this.cabin = g;
    return smin(low, g, 0.035);
  }

  /** Unit outward normal, written into out. Returns the distance to the surface. */
  normal(x: number, y: number, z: number, out: number[] | Float64Array): number {
    const e = 0.002, f = this.at(x, y, z);
    let a = this.at(x + e, y, z) - this.at(x - e, y, z), b = this.at(x, y + e, z) - this.at(x, y - e, z), c = this.at(x, y, z + e) - this.at(x, y, z - e);
    const l = Math.hypot(a, b, c) || 1;
    a /= l; b /= l; c /= l;
    out[0] = a; out[1] = b; out[2] = c;
    return (f * 2 * e) / l;
  }

  /** Rougher and cheaper than normal(): good enough to walk onto the surface. */
  slope(x: number, y: number, z: number, out: number[] | Float64Array): number {
    const e = 0.002, f = this.at(x, y, z), a = this.at(x + e, y, z) - f, b = this.at(x, y + e, z) - f, c = this.at(x, y, z + e) - f, l = Math.hypot(a, b, c) || 1;
    out[0] = a / l; out[1] = b / l; out[2] = c / l;
    return (f * e) / l;
  }

  /** Height of the underside. */
  floor(z: number): number { void z; return this.s.clearance; }

  /** Height of the skin on the centre line. */
  topY(z: number): number {
    let lo = this.floor(z) + 0.01, hi = this.s.height + 0.1;
    for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (this.at(0, m, z) < 0) lo = m; else hi = m; }
    return lo;
  }

  /** Half width of the skin at a height. */
  halfAt(y: number, z: number): number {
    let lo = 0, hi = this.s.width / 2 + 0.1;
    for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (this.at(m, y, z) < 0) lo = m; else hi = m; }
    return lo;
  }
}

const shapes = new Map<string, Shape>();
export function shapeFor(s: VehicleSpec): Shape {
  let q = shapes.get(s.id);
  if (!q) shapes.set(s.id, (q = DESIGNS[s.id] ? new Shape(s) : new Outline(s)));
  return q;
}

type Solid = (x: number, y: number, z: number) => number;
/** A box between two corners, the same left and right, with its edges rounded by `r`. */
const crate = (hw: number, y0: number, y1: number, z0: number, z1: number, r: number): Solid => (x, y, z) => {
  const a = Math.abs(x) - hw + r, b = Math.abs(y - (y0 + y1) / 2) - (y1 - y0) / 2 + r, c = Math.abs(z - (z0 + z1) / 2) - (z1 - z0) / 2 + r;
  return Math.hypot(Math.max(a, 0), Math.max(b, 0), Math.max(c, 0)) + Math.min(Math.max(a, b, c), 0) - r;
};
/** Sheer line, keel and half width at the deck of the boat, along z. The numbers are those of `BIG.boat`. */
export const HULL = {
  sheer: curve([[-3.15, 1.72], [-1.5, 1.74], [0.5, 1.8], [2, 1.9], [3.15, 2.03]]), keel: curve([[-3.15, 0.76], [0.6, 0.76], [1.8, 0.88], [2.6, 1.22], [3.15, 1.85]]),
  half: curve([[-3.15, 1.08], [-1.5, 1.16], [0.2, 1.16], [1.5, 0.96], [2.4, 0.6], [3.15, 0.06]]),
};
const hull: Solid = (x, y, z) => {
  const w = Math.max(0.04, HULL.half(z)), k = HULL.keel(z), t = sat((y - k) / 0.36);
  // A V below the chine, nearly upright sides above it.
  const side = (Math.abs(x) - w * (0.03 + 0.87 * t + 0.1 * sat((y - k) / 1))) * 0.8;
  return smax(smax(side, y - HULL.sheer(z), 0.04), Math.max(k - y, Math.abs(z) - 3.15), 0.05);
};

/** Bodies that are put together from pieces (`big.ts`). This is the space they fill, for the crash structure, debris and smoke. */
const FILLS: Record<string, { solids: Solid[]; /** Underside, where it is not the clearance: from z, up to z, height. */ low?: [number, number, number][] }> = {
  semi: { solids: [crate(1.12, 0.42, 1.35, -4, -0.7, 0.05)], low: [[-4, -0.9, 0.42]] },
  box: { solids: [crate(1.285, 1.14, 4.05, -7.3, 7.3, 0.04), crate(1.15, 0.45, 1.3, -7.3, -3.5, 0.05), crate(0.85, 0.55, 1.3, 3.1, 3.9, 0.05)], low: [[-7.3, -3.6, 0.45], [3.1, 3.9, 0.55]] },
  motorhome: { solids: [crate(1.21, 0.42, 3.3, -4.2, 1.75, 0.08), crate(1.18, 2.25, 3.25, 1.6, 2.95, 0.2)] },
  camper: { solids: [(x, y, z) => Math.max(crate(1.175, 0.42, 2.95, -3.75, 2.7, 0.1)(x, y, z), (z - 2.7 + 0.36 * Math.abs(y - 1.5)) * 0.94), crate(0.42, 0.42, 0.95, 2.4, 3.7, 0.05)] },
  // Higher than what can be seen of it: a flat frame of light nodes would not be stiff enough to carry the boat.
  cradle: { solids: [crate(1.1, 0.3, 1.2, -3.5, 1.6, 0.03), crate(0.6, 0.3, 1.1, 1.5, 3.5, 0.03)] },
  boat: { solids: [hull, crate(0.75, 1.6, 2.35, -0.1, 0.75, 0.1)] },
};

class Outline extends Shape {
  private readonly fill: (typeof FILLS)[string];
  private readonly front: { shape: Shape; z: number } | null;
  constructor(s: VehicleSpec) {
    super(s, DESIGNS.van);
    this.fill = FILLS[s.id];
    this.front = s.front ? { shape: shapeFor(s.front.of), z: s.front.z } : null;
  }
  override at(x: number, y: number, z: number): number {
    const f = this.front;
    let d = f && z > this.s.bPillar - 0.4 - (this.s.roofFront - this.s.roofRear > 2.5 ? 0 : 1.4) ? f.shape.at(x, y, z - f.z) : 9;
    for (const q of this.fill.solids) d = Math.min(d, q(x, y, z));
    return d;
  }
  override floor(z: number): number {
    for (const [a, b, y] of this.fill.low ?? []) if (z >= a && z <= b) return y;
    return this.s.id === 'boat' ? HULL.keel(z) : this.s.clearance;
  }
  override belt(z: number): number { return this.front ? this.front.shape.belt(z - this.front.z) : this.s.beltY; }
  override sill(z: number): number { return this.front ? this.front.shape.sill(z - this.front.z) : this.s.clearance; }
}

const CELL = 0.05;
const outlines = new Map<string, { nz: number; ny: number; top: Float32Array; wide: Float32Array }>();
/** Coarse table of the outline, for things that ask thousands of times a frame. */
function outlineOf(s: VehicleSpec) {
  let o = outlines.get(s.id);
  if (!o) {
    const sh = shapeFor(s), nz = Math.ceil(s.length / CELL) + 1, ny = Math.ceil(s.height / CELL) + 1;
    o = { nz, ny, top: new Float32Array(nz), wide: new Float32Array(nz * ny) };
    for (let k = 0; k < nz; k++) {
      const z = Math.min(s.length / 2 - 0.01, k * CELL - s.length / 2 + 0.01);
      o.top[k] = sh.topY(z);
      for (let j = 0; j < ny; j++) o.wide[k * ny + j] = Math.max(0, sh.halfAt(Math.max(s.clearance + 0.02, Math.min(j * CELL, o.top[k] - 0.02)), z));
    }
    outlines.set(s.id, o);
  }
  return o;
}
/** Height of the undamaged body along its middle, to a few centimetres. */
export function topline(s: VehicleSpec, z: number): number {
  const o = outlineOf(s);
  return o.top[Math.max(0, Math.min(o.nz - 1, Math.round((z + s.length / 2) / CELL)))];
}
/** Half the width of the undamaged body at a height, to a few centimetres. */
export function halfWidthAt(s: VehicleSpec, z: number, y: number): number {
  const o = outlineOf(s);
  return o.wide[Math.max(0, Math.min(o.nz - 1, Math.round((z + s.length / 2) / CELL))) * o.ny + Math.max(0, Math.min(o.ny - 1, Math.round(y / CELL)))];
}
