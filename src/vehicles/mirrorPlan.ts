import { shapeFor, type PartName } from './shape';
import { EYE, type VehicleSpec } from './spec';

type V3 = [number, number, number];

/** A mirror's glass in the car's rest frame. `n` points out of the glass, `right` is to the right of whoever looks into it. */
export interface MirrorPlan {
  part: PartName;
  at: V3; n: V3; right: V3; up: V3;
  /** Size of the glass and radius of its corners, metres. */
  w: number; h: number; r: number;
}

const unit = (v: V3): V3 => { const l = Math.hypot(...v); return [v[0] / l, v[1] / l, v[2] / l]; };
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const towards = (a: V3, b: V3): V3 => unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);

/** Glass at `at`, turned so that the driver sees along `way` in the middle of it. */
function aimed(part: PartName, at: V3, eye: V3, way: V3, w: number, h: number, r: number): MirrorPlan {
  const e = towards(at, eye), n = unit([e[0] + way[0], e[1] + way[1], e[2] + way[2]]);
  // The driver looks along -n, so right is up x n.
  const right = unit(cross([0, 1, 0], n));
  return { part, at, n, right, up: cross(n, right), w, h, r };
}

const plans = new Map<string, MirrorPlan[]>();
/** The three mirrors of a model, set for its driver: inside, left door, right door. The housings are built around them. */
export function mirrorPlan(s: VehicleSpec): MirrorPlan[] {
  let p = plans.get(s.id);
  if (p) return p;
  if (s.crewless) return [];
  if (s.front) {
    const { z } = s.front;
    plans.set(s.id, (p = mirrorPlan(s.front.of).map((m) => ({ ...m, at: [m.at[0], m.at[1], m.at[2] + z] }))));
    return p;
  }
  const sh = shapeFor(s), eye: V3 = [s.seat[0] + EYE[0], s.seat[1] + EYE[1], s.seat[2] + EYE[2]];
  // Inside: as far forward as the windscreen lets it, a little above the eyes.
  const y = eye[1] + (s.id === 'van' ? 0.19 : 0.135), inside: V3 = [0.05, y, eye[2] + 0.5];
  while (sh.at(0.05, y + 0.045, inside[2] + 0.02) > -0.022) inside[2] -= 0.01;
  // A little downward, or half the glass would be sky.
  const back: V3 = [0, Math.max(s.deckY + 0.11, y - 0.04), (s.deck + s.roofRear) / 2];
  p = [aimed('shell', inside, eye, towards(inside, back), 0.235, 0.062, 0.022)];
  const tall = s.mirrors ?? (s.id === 'pickup' || s.id === 'van' ? 1.45 : 1), front = s.doorZ ?? Math.min(s.cowl - 0.08, s.frontAxle - sh.archR - 0.035);
  for (const k of [1, -1]) {
    const z = front - (s.id === 'van' ? -0.12 : 0.1), h = sh.belt(z) + 0.075 * tall, x = k * (sh.halfAt(h - 0.02, z) + 0.115);
    // Outward by a hand's breadth at ten metres, so the car's own flank only fills the inner edge.
    p.push(aimed(k > 0 ? 'mirrorL' : 'mirrorR', [x, h, z - 0.05], eye, unit([k * (tall > 2 ? 0.17 : 0.1), -0.045, -1]), 0.158, 0.098 * tall, 0.026));
  }
  plans.set(s.id, p);
  return p;
}
