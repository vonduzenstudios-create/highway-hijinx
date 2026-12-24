/**
 * Vehicle proportions. Local frame: x left, y up, z forward, origin on the road under the
 * middle of the car. All lengths in metres, z values measured from the middle.
 */
export interface VehicleSpec {
  id: string;
  length: number; width: number; height: number;
  mass: number;
  clearance: number;
  wheelRadius: number;
  frontAxle: number; rearAxle: number;
  /** Silhouette break points, front to back. */
  cowl: number; roofFront: number; roofRear: number; deck: number;
  noseY: number; cowlY: number; beltY: number; deckY: number; tailY: number;
  /** Pillar between front and rear doors. */
  bPillar: number;
  /** Side glass stops here; behind it is solid panel (vans, trucks). */
  sideGlassEnd: number;
  /** Best acceleration, m/s². */
  power: number;
  /** Relative strength of the structure. */
  stiffness: number;
  /** Share of traffic. */
  share: number;
  /** Where the driver's hips are (driver sits on the left, +x). */
  seat: [number, number, number];
  colors: number[];
}

const paint = [0xf2f2ef, 0x0c0d10, 0x8d9196, 0x4a4e54, 0x9c1218, 0x14315c, 0xc9ccd0, 0x1e3a2c, 0x5b1a1f, 0x6f6655];

export const SPECS: VehicleSpec[] = [
  {
    id: 'sedan', length: 4.75, width: 1.84, height: 1.45, mass: 1480, clearance: 0.17, wheelRadius: 0.335,
    frontAxle: 1.42, rearAxle: -1.38, cowl: 0.98, roofFront: 0.22, roofRear: -0.95, deck: -1.68,
    noseY: 0.74, cowlY: 0.98, beltY: 0.95, deckY: 1.06, tailY: 1.0, bPillar: -0.28, sideGlassEnd: -1.32,
    power: 3.2, stiffness: 1, share: 4, seat: [0.37, 0.42, -0.05], colors: paint,
  },
  {
    id: 'suv', length: 4.7, width: 1.9, height: 1.7, mass: 1850, clearance: 0.22, wheelRadius: 0.37,
    frontAxle: 1.42, rearAxle: -1.34, cowl: 0.98, roofFront: 0.32, roofRear: -1.75, deck: -2.18,
    noseY: 0.92, cowlY: 1.14, beltY: 1.08, deckY: 1.12, tailY: 1.05, bPillar: -0.25, sideGlassEnd: -1.85,
    power: 2.9, stiffness: 1.2, share: 3, seat: [0.38, 0.62, 0.0], colors: paint,
  },
  {
    id: 'pickup', length: 5.6, width: 1.98, height: 1.86, mass: 2150, clearance: 0.28, wheelRadius: 0.4,
    frontAxle: 1.78, rearAxle: -1.75, cowl: 1.12, roofFront: 0.55, roofRear: -0.72, deck: -0.95,
    noseY: 1.06, cowlY: 1.24, beltY: 1.2, deckY: 1.22, tailY: 1.22, bPillar: -0.05, sideGlassEnd: -0.72,
    power: 2.8, stiffness: 1.35, share: 2, seat: [0.4, 0.74, 0.12], colors: paint,
  },
  {
    id: 'van', length: 5.9, width: 2.02, height: 2.55, mass: 2600, clearance: 0.2, wheelRadius: 0.35,
    frontAxle: 1.95, rearAxle: -1.75, cowl: 2.1, roofFront: 1.25, roofRear: -2.75, deck: -2.9,
    noseY: 1.02, cowlY: 1.28, beltY: 1.2, deckY: 1.3, tailY: 1.2, bPillar: 0.55, sideGlassEnd: 0.5,
    power: 2.1, stiffness: 1.2, share: 1, seat: [0.45, 0.85, 0.95], colors: [0xf4f4f2, 0xf4f4f2, 0xd9dadb, 0x23364f],
  },
];

const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const sat = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t);

/** Height of the silhouette along the centre line. The shader has the same function. */
export function topline(s: VehicleSpec, z: number): number {
  const hl = s.length / 2;
  if (z >= s.cowl) return lerp(s.cowlY, s.noseY, Math.pow(sat((z - s.cowl) / (hl - s.cowl)), 1.6));
  if (z >= s.roofFront) return lerp(s.height, s.cowlY, sat((z - s.roofFront) / (s.cowl - s.roofFront)));
  if (z >= s.roofRear) return s.height;
  if (z >= s.deck) return lerp(s.deckY, s.height, sat((z - s.deck) / (s.roofRear - s.deck)));
  return lerp(s.tailY, s.deckY, sat((z + hl) / (s.deck + hl)));
}

/** Half width at a point along the car, before the sides lean in. */
export function planHalfWidth(s: VehicleSpec, z: number): number {
  const u = z / (s.length / 2);
  const f = sat((u - 0.5) / 0.5), r = sat((-u - 0.55) / 0.45);
  return (s.width / 2) * (1 - 0.1 * f * f - 0.07 * r * r);
}

/** Half width at height y: sides lean in above the belt line. */
export function halfWidthAt(s: VehicleSpec, z: number, y: number): number {
  const lean = sat((y - s.beltY) / (s.height - s.beltY));
  return planHalfWidth(s, z) * (1 - (s.id === 'van' ? 0.14 : 0.3) * lean);
}
