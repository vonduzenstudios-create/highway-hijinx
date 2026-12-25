import { Group, Mesh, MeshStandardMaterial, type Material, type Object3D } from 'three';
import { rimGeometry, tyreGeometry } from '../vehicles/fleet';
import { frustum, type Hull } from '../physics/hull';
import * as M from './models';

type Sphere = [number, number, number, number];

/** What leaks out when it bursts. Paint and juice stick to whatever they land on. */
export interface Spill { kind: 'paint' | 'juice' | 'powder' | 'foam' | 'water'; color: number; litres: number }

/** What a thing is good for: hits hard, covers windscreens, takes away grip, frightens drivers, burns, or sends cars into the air. */
export type ItemKind = 'heavy' | 'messy' | 'slippery' | 'scary' | 'fiery' | 'flying';

/** Something the player can throw. Add an entry here and it shows up in the game. */
export interface ItemDef {
  id: string;
  name: string;
  /** What one costs in the store, whole dollars. Ordinary shop prices; payouts are scaled to them. Things not for sale have none. */
  price?: number;
  /** Shelf in the store. */
  kind?: ItemKind;
  /** Its product page, in a sentence or two. */
  pitch?: string;
  /** How many the player owns on the first day. Default none. */
  starter?: number;
  /** kg */ mass: number;
  /** Bounding radius-ish, metres. Sets dent width. */ size: number;
  /** How big it is in the hands, metres, when `size` would put it in the way of the view. */ held?: number;
  /** Collision spheres: [x, y, z, radius]. At least four, not all in one plane. */
  spheres: Sphere[];
  /** 1 is blunt. Higher cuts glass and dents deeper. */
  sharpness: number;
  friction: number;
  restitution: number;
  /** What it is made of, for the ear. Default stone. */
  sound?: 'stone' | 'steel' | 'tin' | 'ceramic' | 'glass' | 'wet' | 'rubber' | 'wood' | 'soft';
  /** Crumples: the force it takes to push it in, newtons. Omit for things that only break or bounce. */
  crush?: number;
  /** Named parts of the model that come off when it is hit hard, in order, with their mass. */
  sheds?: { part: string; mass: number }[];
  /** Rolls under a bumper and up against a wheel, instead of being batted away. */
  round?: boolean;
  /** Flat faces that cars drive up, matching the model. The spheres then only carry it on the road. */
  hull?: Hull;
  /** Thrown flat, with hardly any tumble, and the long way ahead. */
  level?: boolean;
  /** Low and as grey as the road: drivers make it out only from this close, metres. */
  seenFrom?: number;
  /** Impulse (N·s) in one step that breaks it apart. Omit for unbreakable. */
  breakAt?: number;
  /** Real pieces: cut the model into `count` shards, or let its `parts` fly. */
  breaks?: { how: 'shatter' | 'parts'; count: number; inside: () => Material };
  /** Crumbs that go with the break. */
  pieces?: { color: number; count: number; size: number; wet?: boolean };
  spill?: Spill;
  /** Under pressure: goes off with a bang. */
  bursts?: boolean;
  /** Litres of burning petrol that spread wherever it breaks. */
  petrol?: number;
  build(): Object3D;
}

const mesh = (g: ConstructorParameters<typeof Mesh>[0], m: ConstructorParameters<typeof Mesh>[1]) => {
  const o = new Mesh(g, m);
  o.castShadow = o.receiveShadow = true;
  return o;
};

/** Eight spheres in the corners of a box of these half sizes. */
export const corners = (x: number, y: number, z: number, r: number): Sphere[] =>
  [-1, 1].flatMap((a) => [-1, 1].flatMap((b) => [-1, 1].map((c) => [a * (x - r), b * (y - r), c * (z - r), r] as Sphere)));

/** Overlapping spheres that read as one ball. */
const ball = (r: number) => corners(r * 0.88, r * 0.88, r * 0.88, r * 0.6);

/** A tyre: spheres round the tread, left and right in turn, so it stands and rolls on its full width. */
const ring = (r: number, tube: number, side: number, n: number): Sphere[] =>
  Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return [i % 2 ? side : -side, Math.sin(a) * (r - tube), Math.cos(a) * (r - tube), tube];
  });

export const wheelDef = (radius: number): ItemDef => ({
  id: 'wheel', name: 'Wheel', mass: 21, size: radius * 0.7, spheres: ring(radius, 0.065, 0.045, 14), sharpness: 0.8, friction: 0.8, restitution: 0.45, sound: 'rubber', round: true,
  build() {
    const g = new Group(), w = new Group();
    w.add(mesh(tyreGeometry(), new MeshStandardMaterial({ color: 0x121213, roughness: 0.92 })),
      mesh(rimGeometry(), new MeshStandardMaterial({ color: 0xa9adb2, roughness: 0.32, metalness: 0.9 })));
    w.scale.setScalar(radius); g.add(w);
    return g;
  },
});

/** The ramp: half width and half length of its floor and of its flat top, and its height. Metres. */
export interface RampSize { floor: [number, number]; top: [number, number]; high: number }
export const RAMP: RampSize = { floor: [1.6, 1.8], top: [0.9, 0.1], high: 0.5 };
/** Collision of a ramp with slopes all round. Its spheres carry it on the road, its faces carry the cars. */
function slopes({ floor, top, high }: RampSize): Pick<ItemDef, 'spheres' | 'hull'> {
  const r = 0.03, rise = high - 2 * r, low = -rise / 3, up = low + rise;
  const ring = ([x, z]: [number, number], y: number, inset: number) => [-1, 1].flatMap((p) => [-1, 1].map((q) => [p * (x - inset), y, q * (z - inset), r] as Sphere));
  // Twice as many below as on top, so the weight sits a third of the way up. The inner four only bring it in from the corners.
  return { spheres: [...ring(floor, low, 0.1), ...ring([floor[0] * 0.45, floor[1] * 0.45], low, 0), ...ring(top, up, 0.02)], hull: frustum(0.4, floor, top, low - r, up + r) };
}

export const CATALOG: ItemDef[] = [
  { id: 'bowling-ball', name: 'Bowling ball', price: 45, kind: 'heavy', starter: 1, pitch: 'Sixteen pounds, three holes, no mercy. Lane not included.', mass: 7.2, size: 0.11, spheres: ball(0.11), sharpness: 1.35, friction: 0.25, restitution: 0.3, build: M.bowlingBall },
  {
    id: 'cinder-block', name: 'Cinder block', price: 4, kind: 'heavy', starter: 2, pitch: 'The building block of civilization. Also works the other way round.', mass: 16, size: 0.19, spheres: corners(0.1, 0.1, 0.2, 0.06).concat([[0, 0, 0, 0.09]]), sharpness: 1.7,
    friction: 0.8, restitution: 0.05, breakAt: 110, breaks: { how: 'shatter', count: 16, inside: M.concrete }, pieces: { color: 0x8b8984, count: 60, size: 0.02 }, build: M.cinderBlock,
  },
  {
    id: 'watermelon', name: 'Watermelon', price: 7, kind: 'messy', starter: 2, pitch: 'Vine-ripened, seedless, and only ever one drop away from being a smoothie.', mass: 8, size: 0.16, spheres: ball(0.16), sharpness: 0.7, friction: 0.5, restitution: 0.02, sound: 'wet',
    breakAt: 45, breaks: { how: 'shatter', count: 13, inside: M.pulp }, pieces: { color: 0x9c1a22, count: 60, size: 0.03, wet: true },
    spill: { kind: 'juice', color: 0x74101a, litres: 3 }, build: M.watermelon,
  },
  { ...wheelDef(0.33), id: 'tyre', name: 'Spare tyre', price: 80, kind: 'flying', pitch: 'All-season grip. Rolls a surprisingly long way when nobody is holding it. No returns once airborne.' },
  {
    id: 'washing-machine', name: 'Washing machine', price: 420, kind: 'heavy', pitch: 'Eight programs, including Spin. Delivery to the curb, or past it.', mass: 64, size: 0.36, spheres: corners(0.3, 0.43, 0.3, 0.07).concat([[0, 0, 0, 0.225]]), crush: 26000, sharpness: 1.3,
    friction: 0.6, restitution: 0.03, sound: 'tin', sheds: [{ part: 'lid', mass: 3 }, { part: 'door', mass: 3.5 }, { part: 'back', mass: 1.5 }, { part: 'knob', mass: 0.1 }], build: M.washingMachine,
  },
  {
    id: 'toilet', name: 'Toilet', price: 140, kind: 'heavy', pitch: 'Genuine vitreous china with a soft-close lid. The landing is up to you.', mass: 26, size: 0.28, spheres: corners(0.19, 0.38, 0.29, 0.1).concat([[0, 0, 0, 0.16]]), sharpness: 1.5, friction: 0.45, restitution: 0.04, sound: 'ceramic',
    breakAt: 110, breaks: { how: 'shatter', count: 22, inside: M.china }, pieces: { color: 0xf0ede4, count: 90, size: 0.018 }, spill: { kind: 'water', color: 0x2a2f33, litres: 2 }, build: M.toilet,
  },
  {
    id: 'paint-can', name: 'Paint can', price: 32, kind: 'messy', pitch: 'One coat covers everything. We do mean everything.', mass: 6.8, size: 0.1, spheres: corners(0.085, 0.096, 0.085, 0.032).concat([[0, 0, 0, 0.064]]), crush: 6500, sharpness: 1.4, friction: 0.4, restitution: 0.05, sound: 'tin',
    sheds: [{ part: 'lid', mass: 0.15 }, { part: 'handle', mass: 0.1 }], breakAt: 38, spill: { kind: 'paint', color: 0x0f5fc4, litres: 5 }, build: () => M.paintCan(0x0f5fc4),
  },
  {
    id: 'television', name: 'Old TV', price: 35, kind: 'heavy', pitch: 'Vintage tube set, 40 channels, slight implosion risk.', mass: 24, size: 0.26, spheres: corners(0.31, 0.23, 0.22, 0.09).concat([[0, 0, 0, 0.18]]), sharpness: 1.3, friction: 0.55, restitution: 0.03, sound: 'glass',
    breakAt: 105, bursts: true, breaks: { how: 'shatter', count: 18, inside: M.plasticInside }, pieces: { color: 0x24302b, count: 80, size: 0.016 }, build: M.television,
  },
  {
    id: 'flour', name: 'Bag of flour', price: 12, kind: 'messy', starter: 1, pitch: 'Ten kilos of plain flour. Bakes 14 loaves or one very sudden snowstorm.', mass: 10, size: 0.18, spheres: corners(0.14, 0.21, 0.08, 0.05).concat([[0, 0, 0, 0.06]]), crush: 1500, sharpness: 0.4, friction: 0.7, restitution: 0.01, sound: 'soft',
    breakAt: 45, spill: { kind: 'powder', color: 0xf4efe2, litres: 14 }, build: M.flourBag,
  },
  {
    id: 'trolley', name: 'Shopping trolley', price: 110, kind: 'heavy', pitch: 'One wheel sticks and pulls to the left. We have never seen one that does not.', mass: 28, size: 0.36, spheres: corners(0.27, 0.45, 0.48, 0.05).concat([[0, 0, 0, 0.203]]), crush: 5200, sharpness: 1.2, friction: 0.4, restitution: 0.05, sound: 'tin', build: M.trolley,
  },
  {
    id: 'anvil', name: 'Anvil', price: 260, kind: 'heavy', pitch: 'Hand-forged, as seen in cartoons. Falls exactly the way you remember.', mass: 75, size: 0.14, spheres: corners(0.09, 0.145, 0.2, 0.05).concat([[0, 0, 0, 0.07]]), sharpness: 2.2, friction: 0.5, restitution: 0.06, sound: 'steel', build: M.anvil,
  },
  {
    id: 'safe', name: 'Safe', price: 480, kind: 'heavy', pitch: 'Fireproof, burglar-proof, and now being tested against hatchbacks.', mass: 95, size: 0.3, spheres: corners(0.25, 0.29, 0.24, 0.06).concat([[0, 0, 0, 0.2]]), crush: 160000, sharpness: 1.8, friction: 0.5, restitution: 0.04, sound: 'steel',
    sheds: [{ part: 'door', mass: 16 }], build: M.safe,
  },
  {
    id: 'ramp', name: 'Skate ramp', price: 350, kind: 'flying', pitch: 'Aluminum funbox for skateboards up to two tons. Clears a sedan by several car lengths.', mass: 120, size: 0.5, held: 1.9, ...slopes(RAMP), level: true, seenFrom: 10, sharpness: 0.35, friction: 1.4, restitution: 0.04, sound: 'steel', build: () => M.skateRamp(RAMP),
  },
  {
    id: 'microwave', name: 'Microwave', price: 60, kind: 'heavy', pitch: 'Reheats soup in 90 seconds. Reaches the road in one.', mass: 14, size: 0.2, spheres: corners(0.25, 0.145, 0.19, 0.045).concat([[0, 0, 0, 0.109]]), crush: 11000, sharpness: 1.3, friction: 0.55, restitution: 0.03, sound: 'tin',
    sheds: [{ part: 'door', mass: 2.2 }, { part: 'keys', mass: 0.5 }], build: M.microwave,
  },
  {
    id: 'extinguisher', name: 'Fire extinguisher', price: 48, kind: 'messy', pitch: 'Safety first. Contents under pressure, much like the drivers below.', mass: 9.5, size: 0.13, spheres: [-0.16, 0, 0.16].flatMap((y) => [[0.03, y, 0, 0.06], [-0.03, y, 0, 0.06], [0, y, 0.03, 0.06], [0, y, -0.03, 0.06]] as Sphere[]),
    sharpness: 1.6, friction: 0.35, restitution: 0.18, sound: 'steel', breakAt: 85, bursts: true, spill: { kind: 'foam', color: 0xf3f4f2, litres: 40 }, build: M.extinguisher,
  },
  {
    id: 'pallet', name: 'Pallet', price: 9, kind: 'heavy', pitch: 'Reclaimed rustic wood. Assembly not required, disassembly guaranteed.', mass: 17, size: 0.34, spheres: corners(0.4, 0.07, 0.4, 0.05).concat([[0, 0, 0, 0.06]]), sharpness: 1.1, friction: 0.65, restitution: 0.12, sound: 'wood',
    breakAt: 95, breaks: { how: 'parts', count: 12, inside: M.clay }, pieces: { color: 0xa9824f, count: 40, size: 0.025 }, build: M.pallet,
  },
  {
    id: 'sofa', name: 'Sofa', price: 290, kind: 'heavy', pitch: 'Seats three, or briefly one windshield. Stain-resistant.', mass: 42, size: 0.5, spheres: corners(0.77, 0.37, 0.38, 0.12).concat([[0, 0, 0, 0.277]]), crush: 3800, sharpness: 0.5, friction: 0.85, restitution: 0.02, sound: 'wood',
    sheds: [{ part: 'cushionL', mass: 2 }, { part: 'cushionR', mass: 2 }], build: M.sofa,
  },
  {
    id: 'gnome', name: 'Garden gnome', price: 15, kind: 'heavy', pitch: 'Hand-painted, weatherproof, has seen things. His name is Gerald.', mass: 3.2, size: 0.12, spheres: corners(0.08, 0.2, 0.08, 0.05), sharpness: 1.4, friction: 0.5, restitution: 0.05, sound: 'ceramic',
    breakAt: 14, breaks: { how: 'shatter', count: 14, inside: M.clay }, pieces: { color: 0xc9a58c, count: 40, size: 0.012 }, build: M.gnome,
  },
  {
    id: 'bottle', name: 'Beer bottle', price: 2, kind: 'heavy', starter: 2, pitch: 'Old Bridge lager, best served at terminal velocity.', mass: 0.9, size: 0.06, spheres: corners(0.034, 0.12, 0.034, 0.026), sharpness: 2, friction: 0.35, restitution: 0.1, sound: 'glass',
    breakAt: 3, breaks: { how: 'shatter', count: 12, inside: M.greenGlass }, pieces: { color: 0x3b7a45, count: 50, size: 0.009 }, spill: { kind: 'juice', color: 0x8a6a2e, litres: 0.4 }, build: M.bottle,
  },
  {
    id: 'molotov', name: 'Molotov cocktail', price: 25, kind: 'fiery', pitch: 'Artisanal cocktail with a long, smoky finish. Do not drink. Do not smoke. Do not anything.', mass: 1.1, size: 0.08, spheres: corners(0.041, 0.15, 0.041, 0.03), sharpness: 1.2, friction: 0.35, restitution: 0.05, sound: 'glass', petrol: 0.7,
    breakAt: 2.5, breaks: { how: 'shatter', count: 14, inside: M.petrolGlass }, pieces: { color: 0xb9cfc2, count: 50, size: 0.008 }, build: M.molotov,
  },
  { id: 'cone', name: 'Traffic cone', price: 18, kind: 'scary', pitch: 'Makes any stretch of road look official.', mass: 3.4, size: 0.2, spheres: [...corners(0.19, 0.04, 0.19, 0.035).map(([x, y, z, r]) => [x, y - 0.13, z, r] as Sphere), [0, 0.5, 0, 0.03], [0.02, 0.54, 0, 0.03]], sharpness: 0.4, friction: 0.8, restitution: 0.3, sound: 'rubber', build: M.cone },
];
