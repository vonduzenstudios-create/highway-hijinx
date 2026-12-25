/**
 * Vehicle proportions. Local frame: x left, y up, z forward, origin on the road under the
 * middle of the car. All lengths in metres, z values measured from the middle. The styling that
 * goes with each model is in shape.ts.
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
  /** Dressed up as something special: same body and structure as the model `id`, with its own fittings and paint scheme. */
  look?: 'police';

  // What only big vehicles and trailers need. Everyday cars leave all of it out.
  /** Pairs of wheels, front to back. Without it there is one steered pair at `frontAxle` and one at `rearAxle`. */
  axles?: readonly Axle[];
  /** Lorry tyres and rims. */
  truck?: boolean;
  /** The front of this one is that of another model, moved forward by `z`: a cab with its bonnet, doors and dashboard. */
  front?: { of: VehicleSpec; z: number };
  /** Nobody inside and no engine: a trailer, or what it carries. */
  crewless?: boolean;
  /** Where it pulls a trailer, and where it is pulled itself. */
  hitch?: V3; coupling?: V3;
  /** Height of the floor under the driver's feet, if the cab stands high. */
  floorY?: number;
  /** Where the driver's door and the mirrors start, if not right behind the front wheel. */
  doorZ?: number;
  /** Height of the mirrors, against those of a sedan. */
  mirrors?: number;
  /** Grip of its tyres, against those of a car. */
  grip?: number;
  /** Cruising speed, m/s. */
  cruise?: number;
  /** Which panes (bits of `Glass`) and lamps (bits of `brokenLamps`) it has. All, if left out. */
  panes?: number; lamps?: number;
  /** The engine sits at the back. */
  rearEngine?: boolean;
}
type V3 = readonly [number, number, number];
export interface Axle { z: number; steered?: boolean; /** Two tyres side by side at each end. */ twin?: boolean }

/** From the driver's hips to the eyes: x, y, z. */
export const EYE = [0, 0.665, 0.09] as const;

const paint = [0xf2f2ef, 0x0c0d10, 0x8d9196, 0x4a4e54, 0x9c1218, 0x14315c, 0xc9ccd0, 0x1e3a2c, 0x5b1a1f, 0x6f6655];

export const SPECS: VehicleSpec[] = [
  {
    id: 'sedan', length: 4.75, width: 1.84, height: 1.45, mass: 1480, clearance: 0.17, wheelRadius: 0.335,
    frontAxle: 1.42, rearAxle: -1.38, cowl: 1.02, roofFront: 0.2, roofRear: -0.85, deck: -1.75,
    noseY: 0.8, cowlY: 0.99, beltY: 0.95, deckY: 1.085, tailY: 1.0, bPillar: -0.26, sideGlassEnd: -1.45,
    power: 3.2, stiffness: 1, share: 4, seat: [0.37, 0.42, -0.05], colors: paint,
  },
  {
    id: 'suv', length: 4.7, width: 1.9, height: 1.7, mass: 1850, clearance: 0.22, wheelRadius: 0.37,
    frontAxle: 1.42, rearAxle: -1.34, cowl: 1.02, roofFront: 0.3, roofRear: -1.75, deck: -2.18,
    noseY: 0.98, cowlY: 1.14, beltY: 1.08, deckY: 1.12, tailY: 1.05, bPillar: -0.25, sideGlassEnd: -1.85,
    power: 2.9, stiffness: 1.2, share: 3, seat: [0.38, 0.62, 0.0], hitch: [0, 0.5, -2.6], colors: paint,
  },
  {
    id: 'pickup', length: 5.6, width: 1.98, height: 1.86, mass: 2150, clearance: 0.28, wheelRadius: 0.4,
    frontAxle: 1.78, rearAxle: -1.75, cowl: 1.12, roofFront: 0.5, roofRear: -0.72, deck: -0.92,
    noseY: 1.12, cowlY: 1.25, beltY: 1.19, deckY: 1.24, tailY: 1.22, bPillar: -0.05, sideGlassEnd: -0.72,
    power: 2.8, stiffness: 1.35, share: 2, seat: [0.4, 0.74, 0.12], hitch: [0, 0.5, -3.05], colors: paint,
  },
  {
    id: 'van', length: 5.9, width: 2.02, height: 2.55, mass: 2600, clearance: 0.2, wheelRadius: 0.35,
    frontAxle: 1.95, rearAxle: -1.75, cowl: 2.1, roofFront: 1.25, roofRear: -2.8, deck: -2.92,
    noseY: 1.02, cowlY: 1.29, beltY: 1.24, deckY: 1.35, tailY: 1.3, bPillar: 0.55, sideGlassEnd: 0.5,
    power: 2.1, stiffness: 1.2, share: 1, seat: [0.45, 0.85, 0.95], colors: [0xf4f4f2, 0xf4f4f2, 0xd9dadb, 0x23364f],
  },
];

/** The sedan in black and white, with a bigger engine, a light bar and a push bumper (`policeCar.ts`). Never part of normal traffic. */
export const POLICE: VehicleSpec = { ...SPECS[0], look: 'police', power: 5.4, share: 0, colors: [0x08090b] };

const white = [0xf2f2ef, 0xf4f4f2, 0xe9e7e0, 0xd9dadb];

/** Cab of the semi truck, in a frame of its own: from the bumper to the back of the sleeper. */
export const SEMI_CAB: VehicleSpec = {
  id: 'semiCab', length: 4.85, width: 2.44, height: 3.9, mass: 5000, clearance: 0.36, wheelRadius: 0.5,
  frontAxle: 1.2, rearAxle: -9, cowl: 0.5, roofFront: 0.02, roofRear: -2.3, deck: -2.4,
  noseY: 1.3, cowlY: 1.93, beltY: 1.86, deckY: 2.0, tailY: 1, bPillar: -0.82, sideGlassEnd: -0.8,
  power: 0.8, stiffness: 1, share: 0, seat: [0.58, 1.4, -0.42], floorY: 1.08, mirrors: 3.6, colors: [],
};

/** What is too big for the everyday list. Built in `big.ts`; which of them pulls what is in `rig.ts`. */
export const BIG = {
  /** Tractor of a semi truck. */
  semi: {
    id: 'semi', length: 8, width: 2.5, height: 3.9, mass: 8200, clearance: 0.36, wheelRadius: 0.5, truck: true,
    axles: [{ z: 2.775, steered: true }, { z: -2.0, twin: true }, { z: -3.3, twin: true }], frontAxle: 2.775, rearAxle: -2.65,
    cowl: 2.075, roofFront: 1.595, roofRear: -0.725, deck: -0.85, noseY: 1.3, cowlY: 1.93, beltY: 1.86, deckY: 1.1, tailY: 0.95, bPillar: 0.755, sideGlassEnd: 0.775,
    power: 0.9, stiffness: 1, share: 0, seat: [0.58, 1.4, 1.155], floorY: 1.08, mirrors: 3.6, front: { of: SEMI_CAB, z: 1.575 }, hitch: [0, 1.14, -2.6], grip: 0.74, cruise: 26.5, panes: 13,
    colors: [0x9c1218, 0x14315c, 0xf2f2ef, 0x0c0d10, 0x1e3a2c, 0x8a3d12, 0x5a5f66],
  },
  /** Box trailer behind it. */
  box: {
    id: 'box', length: 14.6, width: 2.57, height: 4.05, mass: 11500, clearance: 1.16, wheelRadius: 0.5, truck: true, crewless: true,
    axles: [{ z: -4.35, twin: true }, { z: -5.6, twin: true }], frontAxle: 6.4, rearAxle: -4.975,
    cowl: 7.2, roofFront: 7.2, roofRear: -7.2, deck: -7.2, noseY: 1.6, cowlY: 4.05, beltY: 2.8, deckY: 4.05, tailY: 1.2, bPillar: 0, sideGlassEnd: 7,
    power: 0, stiffness: 0.3, share: 0, seat: [0, 2, 0], coupling: [0, 1.14, 6.4], grip: 0.74, panes: 0, lamps: 12, colors: [0xf2f2ef, 0xf4f4f2, 0xd9dadb, 0xb9bdc2],
  },
  /** Long-distance coach. */
  coach: {
    id: 'coach', length: 12.4, width: 2.55, height: 3.6, mass: 14500, clearance: 0.3, wheelRadius: 0.5, truck: true,
    axles: [{ z: 3.6, steered: true }, { z: -2.7, twin: true }, { z: -4.0 }], frontAxle: 3.6, rearAxle: -3.35,
    cowl: 6.02, roofFront: 5.66, roofRear: -5.95, deck: -6.1, noseY: 1.0, cowlY: 1.5, beltY: 1.62, deckY: 1.95, tailY: 1.2, bPillar: 4.5, sideGlassEnd: -5.45,
    power: 1.1, stiffness: 0.22, share: 0, seat: [0.68, 1.03, 5.0], floorY: 0.78, doorZ: 5.78, mirrors: 3.2, grip: 0.78, cruise: 28.5, rearEngine: true,
    colors: [0xf2f2ef, 0xc9ccd0, 0x14315c, 0x8f1f1c, 0x1f4a3b],
  },
  /** Motorhome: the front of the van with a house on it. */
  motorhome: {
    id: 'motorhome', length: 8.4, width: 2.42, height: 3.35, mass: 5400, clearance: 0.3, wheelRadius: 0.39, truck: true,
    axles: [{ z: 3.2, steered: true }, { z: -1.6, twin: true }], frontAxle: 3.2, rearAxle: -1.6,
    cowl: 3.35, roofFront: 2.5, roofRear: -4.1, deck: -4.15, noseY: 1.02, cowlY: 1.29, beltY: 1.24, deckY: 3.3, tailY: 1.05, bPillar: 1.8, sideGlassEnd: 1.75,
    power: 1.6, stiffness: 0.4, share: 0, seat: [0.45, 0.85, 2.2], front: { of: SPECS[3], z: 1.25 }, grip: 0.85, cruise: 27, colors: white,
  },
  /** Travel trailer. */
  camper: {
    id: 'camper', length: 7.5, width: 2.35, height: 2.95, mass: 2500, clearance: 0.42, wheelRadius: 0.35, crewless: true,
    axles: [{ z: -0.75 }, { z: -1.6 }], frontAxle: 3.65, rearAxle: -1.175,
    cowl: 2.6, roofFront: 2.3, roofRear: -3.65, deck: -3.7, noseY: 0.9, cowlY: 0.7, beltY: 1.3, deckY: 2.9, tailY: 1.0, bPillar: 0, sideGlassEnd: 2,
    power: 0, stiffness: 0.5, share: 0, seat: [0, 1, 0], coupling: [0, 0.5, 3.7], grip: 0.85, panes: 14, lamps: 12, colors: white,
  },
  /** Trailer under the boat. */
  cradle: {
    id: 'cradle', length: 7.0, width: 2.3, height: 1.2, mass: 800, clearance: 0.3, wheelRadius: 0.34, crewless: true,
    axles: [{ z: -1.0 }, { z: -1.8 }], frontAxle: 3.4, rearAxle: -1.4,
    cowl: 3.4, roofFront: 3.4, roofRear: -3.4, deck: -3.4, noseY: 0.6, cowlY: 0.7, beltY: 1.2, deckY: 0.7, tailY: 0.72, bPillar: 0, sideGlassEnd: 3,
    power: 0, stiffness: 5, share: 0, seat: [0, 0.6, 0], coupling: [0, 0.5, 3.45], hitch: [0, 0.7, -0.45], grip: 0.85, panes: 0, lamps: 12, colors: [0x2b2e33, 0x8d9196, 0x14315c],
  },
  /** Motorboat, strapped onto it. Its heights are those it has up there. */
  boat: {
    id: 'boat', length: 6.3, width: 2.36, height: 2.4, mass: 1250, clearance: 0.76, wheelRadius: 0.3, crewless: true, axles: [],
    frontAxle: 2, rearAxle: -2, cowl: 0.75, roofFront: 0.3, roofRear: -3.1, deck: -3.1, noseY: 1.8, cowlY: 1.82, beltY: 1.8, deckY: 1.8, tailY: 1.5, bPillar: -1, sideGlassEnd: 2,
    power: 0, stiffness: 1, share: 0, seat: [0.4, 1.3, -0.4], coupling: [0, 0.7, 0], panes: 1, lamps: 0, colors: [0x8f1f1c, 0x14315c, 0x101215, 0x0f5e63, 0xc05a12],
  },
} satisfies Record<string, VehicleSpec>;
export const HEAVY: readonly VehicleSpec[] = Object.values(BIG);

/** Tells apart cars that share a model but not their looks. */
export const lookOf = (s: VehicleSpec): string => s.look ?? s.id;
