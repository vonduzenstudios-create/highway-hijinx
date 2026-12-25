import { sat, smax, step01 } from './curves';
import type { Cut, Pt } from './mesher';
import type { PartName, Shape } from './shape';

/** The lines a stylist would draw on one model: windows, lamps, doors, lids. Negative inside. */
export function cuts(sh: Shape) {
  const s = sh.s, d = sh.d, hl = s.length / 2, hw = s.width / 2, van = s.id === 'van';
  const arch = (q: Pt) => sh.wheel(q.y, q.z) - sh.archR;
  const onSide = (q: Pt) => -Math.max(q.gs, q.side) - 0.045;
  const pillar = (q: Pt) => s.bPillar + (q.y - s.beltY) * -0.06;
  const doorZ = s.doorZ ?? Math.min(s.cowl - 0.08, s.frontAxle - sh.archR - 0.035), built = (p: PartName) => !d.lacks?.includes(p), under = d.doorTop ?? Infinity;
  const zA = (q: Pt) => doorZ - 0.03 * Math.pow((q.y - 0.6) / 0.4, 2);

  const windowArea: Cut = (q) => {
    let g = smax(sh.belt(q.z) + 0.022 - q.y, d.doorTop ? Math.max(q.y - d.doorTop + 0.12, q.roof + (d.glassTop ?? 0.085)) : q.roof + 0.085, 0.05);
    g = smax(g, q.ws + 0.075, 0.03);
    g = smax(g, q.bk + (s.id === 'sedan' ? 0.075 : 0.13), 0.09);
    if (s.sideGlassEnd > -1 || s.id === 'pickup') g = smax(g, s.sideGlassEnd + 0.05 - q.z, 0.05);
    return Math.max(g, -q.gs - 0.035);
  };
  const posts: Cut = (q) => d.posts && q.z < s.bPillar - 0.03 ? 0.03 - Math.abs(((q.z - s.bPillar) / d.posts - Math.round((q.z - s.bPillar) / d.posts)) * d.posts) : Math.max(0.03 - Math.abs(q.z - pillar(q)), d.doorRear !== null && s.id !== 'pickup' ? 0.022 - Math.abs(q.z - d.doorRear - (q.y - s.beltY) * 0.25) : -1);
  const sideGlass: Cut = (q) => Math.max(windowArea(q), posts(q));
  const screen = (f: 'ws' | 'bk'): Cut => (q) => {
    let g = smax(q.gs + 0.07, q.roof + (f === 'ws' ? d.screenTop ?? (van ? 0.3 : 0.05) : van ? 0.42 : d.glassTop ?? 0.06), 0.06);
    g = smax(g, (f === 'ws' ? 0.03 : van ? 0.25 : 0.035) - q.low, 0.05);
    if (van && f === 'bk') g = Math.max(g, 0.05 - Math.abs(q.x));
    return Math.max(g, -q[f] - 0.05, f === 'ws' ? -q.z + s.bPillar : q.z - s.bPillar);
  };
  const cowl: Cut = (q) => Math.max(q.ws - 0.05, -q.cab + 0.004, -q.top - 0.06, q.side + 0.1, q.gs + 0.03, s.bPillar - q.z);

  const [fu, fy0, fy1, fs] = d.lampF, fh = (fy1 - fy0) / 2;
  const lampF: Cut = (q) => {
    const b = sat((hl - q.z) / 0.55), h = fh * (1 - 0.4 * b * b);
    return Math.max(smax(smax(Math.abs(q.y - (fy0 + fy1) / 2 - fs * b) - h, fu * hw - Math.abs(q.x) + (q.y - fy0) * 0.3, 0.035), hl - (s.id === 'pickup' ? 0.36 : 0.56) + (q.y - fy1) * 0.8 - q.z, 0.04), -q.z);
  };
  const [ru, ry0, ry1, rs] = d.lampR, rh = (ry1 - ry0) / 2;
  const lampR: Cut = (q) => {
    const b = sat((hl + q.z) / 0.4);
    return Math.max(smax(smax(Math.abs(q.y - (ry0 + ry1) / 2 - rs * b) - rh * (1 - 0.25 * b), ru * hw - Math.abs(q.x), 0.03), q.z + hl - (s.id === 'sedan' || s.id === 'suv' ? 0.4 : 0.2), 0.04), q.z);
  };
  const face = (h: readonly [number, number, number], r: number, flare = 0): Cut => (q) => Math.max(
    smax(Math.abs(q.x) - h[0] * hw - (q.y - h[1]) * flare, Math.abs(q.y - (h[1] + h[2]) / 2) - (h[2] - h[1]) / 2, r), -q.nose - 0.16, -q.z);
  const grille = face(d.grille, 0.05, s.id === 'sedan' ? 0.5 : 0.1), intake = face(d.intake, 0.05, -0.4);
  const vent: Cut = (q) => Math.max(smax(Math.abs(Math.abs(q.x) - 0.79 * hw) - 0.055, Math.abs(q.y - (d.intake[1] + d.intake[2]) / 2 - 0.015) - 0.06, 0.04), -q.z, hl - 0.5 - q.z);

  const hood: Cut = (q) => Math.max(smax(q.side + 0.055, q.nose + 0.075, 0.09), -q.ws + 0.05, -q.top - 0.055, s.cowl - 0.35 - q.z);
  const lid = d.bumperR;
  const trunk: Cut = (q) => {
    if (d.tailgate === 'boot') return Math.max(smax(q.side + 0.11, lid + 0.015 - q.y, 0.05), -q.bk + 0.03, q.z + hl * 0.5, -Math.max(q.top, q.tail) - 0.07);
    if (d.tailgate === 'hatch') {
      const g = q.side + 0.1 + (q.gs + 0.045 - q.side - 0.1) * step01(-0.06, 0.1, q.y - s.beltY);
      return Math.max(smax(g, lid + 0.015 - q.y, 0.06), -Math.max(q.bk, q.tail) - 0.1, q.z + hl * 0.5);
    }
    if (d.tailgate === 'drop') return Math.max(smax(q.side + 0.17, lid + 0.03 - q.y, 0.04), -q.tail - 0.05, q.z + hl * 0.5);
    const g = q.y > s.beltY ? q.gs : q.side;
    return Math.max(smax(smax(g + 0.075, lid + 0.02 - q.y, 0.05), q.roof + 0.1, 0.05), -Math.max(q.bk, q.tail) - 0.06, q.z + hl * 0.5);
  };
  const doorF: Cut = (q) => {
    let g = smax(q.z - zA(q), pillar(q) - q.z, 0.03);
    g = smax(g, sh.sill(q.z) + 0.1 - q.y, 0.05);
    g = smax(g, Math.max(q.roof + 0.05, q.y - under), 0.04);
    return Math.max(smax(g, q.ws + 0.028, 0.03), onSide(q), built('doorFL') ? -1 : q.x);
  };
  const slide = van ? -0.72 : null;
  const doorR: Cut | null = d.doorRear === null && slide === null ? null : (q) => {
    const end = d.doorRear ?? slide!;
    let g = smax(q.z - pillar(q), end - (van || s.id === 'pickup' ? 0 : 0.12) + (q.y > s.beltY ? (q.y - s.beltY) * 0.55 : 0) - q.z, 0.03);
    g = smax(g, sh.archR + 0.04 - sh.wheel(q.y, q.z), 0.08);
    g = smax(g, sh.sill(q.z) + 0.1 - q.y, 0.05);
    g = smax(g, q.roof + 0.05, 0.04);
    return Math.max(smax(g, q.bk + 0.03, 0.05), onSide(q), van ? q.x : -1);
  };
  const bumperF: Cut = (q) => Math.max(s.frontAxle + sh.archR * 0.5 - q.z, Math.min(q.y - d.bumperF - (hl - q.z) * 0.06, -q.nose - (s.id === 'pickup' ? 0.02 : 0.13)));
  const bumperR: Cut = (q) => Math.max(q.z - s.rearAxle + sh.archR * 0.5, q.y - lid);
  const fender: Cut = (q) => Math.max(zA(q) - q.z, -q.cab + 0.004, sh.sill(q.z) + 0.085 - q.y, q.z > s.frontAxle ? -1 : -1);
  const sill: Cut = (q) => q.y - sh.sill(q.z) - 0.075;
  const clad: Cut = (q) => Math.max(arch(q) - 0.045, -q.side - 0.05);
  const split2: Cut = (q) => -q.x; // left half
  /** Long vehicles: lids of the luggage bays and the hatch of the engine, drawn as gaps. Metres to the nearest. */
  const lids: Cut | null = d.posts ? (q) => {
    const w = d.posts!, on = q.z < s.bPillar - 0.4 && q.z > -hl + 0.5 ? 0 : 1, y0 = sh.sill(q.z) + 0.1, y1 = s.beltY - 0.28;
    const up = Math.abs((q.z - s.bPillar) / w - Math.round((q.z - s.bPillar) / w)) * w, inside = Math.max(y0 - q.y, q.y - y1);
    return on ? 1 : Math.max(-inside < 0 ? inside : 0, Math.min(up, Math.abs(q.y - y0), Math.abs(q.y - y1)));
  } : null;
  return { built, lids, arch, windowArea, sideGlass, screen, cowl, lampF, lampR, grille, intake, vent, hood, trunk, doorF, doorR, bumperF, bumperR, fender, sill, clad, split2, doorZ };
}

