import { Group, Mesh, MeshStandardMaterial, type Material, type Object3D } from 'three';
import { rimGeometry, tyreGeometry } from '../vehicles/fleet';
import { frustum, type Hull } from '../physics/hull';
import * as M from './models';
import * as G from './gifts';
import * as P from './props';
import * as D from './dozens';
import type { Scatter } from './pellets';
import type { Tether } from './tethers';
import * as T from './tied';

type Sphere = [number, number, number, number];

/** What leaks out when it bursts. Paint and juice stick to whatever they land on. */
export interface Spill {
  kind: 'paint' | 'juice' | 'powder' | 'foam' | 'water' | 'oil'; color: number; litres: number;
  /** Its colour on people, if that is another one: pulp of a melon is pink, and nobody should take it for blood. */
  worn?: number;
  /** Splashes over every car within this many metres, not only the one it hits. */
  reach?: number;
}

/** What a thing is good for: hits hard, covers windscreens, takes away grip, frightens drivers, burns, or sends cars into the air. */
export type ItemKind = 'heavy' | 'messy' | 'slippery' | 'scary' | 'fiery' | 'flying';

/** Something the player can throw. Add an entry here and it shows up in the game. */
export interface ItemDef {
  id: string;
  name: string;
  /** What one costs in the store, whole dollars. Ordinary shop prices; payouts are scaled to them. Things not for sale have none. */
  price?: number;
  /** Never sold: only viewers send it, once his channel has this many followers. */
  fan?: number;
  /** Shelf in the store. */
  kind?: ItemKind;
  /** Its product page, in a sentence or two. */
  pitch?: string;
  /** How many the player owns on the first day. Default none. */
  starter?: number;
  /** Too big for the rack of his bike: he needs the trailer for it, and it travels unboxed. A 'box' has a flat top that something else can stand on. */
  bulky?: 'box' | 'odd';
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
  sound?: 'stone' | 'steel' | 'tin' | 'ceramic' | 'glass' | 'wet' | 'rubber' | 'wood' | 'soft' | 'piano' | 'balloon' | 'bell';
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
  /** Impulse (N·s) that breaks it apart: in one step, from 30 kg on of a quarter of a second. Omit for unbreakable. */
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
  /** Frontal area times drag, m². For things so light that the air stops them. */
  air?: number;
  /** Litres of oil that run out where it breaks and along the way it rolls. Tyres lose their hold on it. */
  oil?: number;
  /** Litres of glue that run out like oil. Tyres and shoes stay in it. */
  glue?: number;
  /** Metres of road around the spot that its small contents cover when it breaks. They roll away under tyres and feet. */
  rollers?: number;
  /** Opens and lets go of dozens of small things. The part of the model called 'load' vanishes once it is empty. */
  scatter?: Scatter;
  /** Tied to the bridge: see tethers.ts. */
  tether?: Tether;
  /** Unfolds this many seconds after it was let go, and wraps itself round cars: see sheets.ts. */
  cloth?: number;
  /** Bursts the tyres that roll over it. */
  spikes?: boolean;
  /** Light and flat: the wind presses it across a windscreen for a few seconds. Its long side is y, its thin one z. */
  clings?: boolean;
  /** What it sets off when it breaks: gas that drives it along, gas that may blow up, rockets, thick smoke, a swarm. See tricks.ts. */
  trick?: 'jet' | 'gas' | 'fireworks' | 'smoke' | 'bees';
  /** How much worse it looks to drivers than its size and weight say, 0 to 1. They also take fright at it when it lies or rolls on the road. */
  alarm?: number;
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

/** The same spheres, moved so that they balance around the middle. */
function balanced(spheres: Sphere[]): Sphere[] {
  const c = [0, 1, 2].map((a) => spheres.reduce((s, q) => s + q[a], 0) / spheres.length);
  return spheres.map(([x, y, z, r]) => [x - c[0], y - c[1], z - c[2], r]);
}
/** A barrel standing up: rings of spheres, `n` to a ring. */
const barrel = (radius: number, high: number, r: number, n: number, rings: number): Sphere[] => Array.from({ length: rings }, (_, k) => Array.from({ length: n }, (_, i) => {
  const a = ((i + (k % 2) * 0.5) / n) * Math.PI * 2;
  return [Math.cos(a) * (radius - r), (k / (rings - 1) - 0.5) * 2 * (high - r), Math.sin(a) * (radius - r), r] as Sphere;
})).flat();
/** One ring of `n` spheres lying at height `y`. */
const ringOf = (radius: number, y: number, r: number, n: number): Sphere[] => Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2; return [Math.cos(a) * (radius - r), y, Math.sin(a) * (radius - r), r]; });

export const CATALOG: ItemDef[] = [
  { id: 'bowling-ball', name: 'Bowling ball', price: 45, kind: 'heavy', starter: 1, pitch: 'Sixteen pounds, three holes, no mercy. Lane not included.', mass: 7.2, size: 0.11, spheres: ball(0.11), sharpness: 1.35, friction: 0.25, restitution: 0.3, build: M.bowlingBall },
  {
    id: 'cinder-block', name: 'Cinder block', price: 4, kind: 'heavy', starter: 2, pitch: 'The building block of civilization. Also works the other way round.', mass: 16, size: 0.19, spheres: corners(0.1, 0.1, 0.2, 0.06).concat([[0, 0, 0, 0.09]]), sharpness: 1.7,
    friction: 0.8, restitution: 0.05, breakAt: 110, breaks: { how: 'shatter', count: 16, inside: M.concrete }, pieces: { color: 0x8b8984, count: 60, size: 0.02 }, build: M.cinderBlock,
  },
  {
    id: 'watermelon', name: 'Watermelon', price: 7, kind: 'messy', starter: 2, pitch: 'Vine-ripened, seedless, and only ever one drop away from being a smoothie.', mass: 8, size: 0.16, spheres: ball(0.16), sharpness: 0.7, friction: 0.5, restitution: 0.02, sound: 'wet',
    breakAt: 45, breaks: { how: 'shatter', count: 13, inside: M.pulp }, pieces: { color: 0x9c1a22, count: 60, size: 0.03, wet: true },
    spill: { kind: 'juice', color: 0x74101a, litres: 3, worn: 0xf58a96 }, build: M.watermelon,
  },
  { ...wheelDef(0.33), id: 'tyre', name: 'Spare tyre', price: 80, kind: 'flying', pitch: 'All-season grip. Rolls a surprisingly long way when nobody is holding it. No returns once airborne.' },
  {
    id: 'washing-machine', name: 'Washing machine', price: 420, kind: 'heavy', bulky: 'box', pitch: 'Eight programs, including Spin. Delivery to the curb, or past it.', mass: 84, size: 0.36, spheres: corners(0.3, 0.43, 0.3, 0.07).concat([[0, 0, 0, 0.225]]), crush: 26000, sharpness: 1.3,
    friction: 0.6, restitution: 0.03, sound: 'tin', sheds: [{ part: 'lid', mass: 3 }, { part: 'door', mass: 3.5 }, { part: 'back', mass: 1.5 }, { part: 'knob', mass: 0.1 }], build: M.washingMachine,
  },
  {
    id: 'toilet', name: 'Toilet', price: 140, kind: 'heavy', pitch: 'Genuine vitreous china with a soft-close lid. The landing is up to you.', mass: 40, size: 0.28, spheres: corners(0.19, 0.38, 0.29, 0.1).concat([[0, 0, 0, 0.16]]), sharpness: 1.5, friction: 0.45, restitution: 0.04, sound: 'ceramic',
    breakAt: 170, breaks: { how: 'shatter', count: 22, inside: M.china }, pieces: { color: 0xf0ede4, count: 90, size: 0.018 }, spill: { kind: 'water', color: 0x2a2f33, litres: 2 }, build: M.toilet,
  },
  {
    id: 'paint-can', name: 'Paint can', price: 32, kind: 'messy', pitch: 'One coat covers everything. We do mean everything.', mass: 6.8, size: 0.1, spheres: corners(0.085, 0.096, 0.085, 0.032).concat([[0, 0, 0, 0.064]]), crush: 6500, sharpness: 1.4, friction: 0.4, restitution: 0.05, sound: 'tin',
    sheds: [{ part: 'lid', mass: 0.15 }, { part: 'handle', mass: 0.1 }], breakAt: 38, spill: { kind: 'paint', color: 0x0f5fc4, litres: 5 }, build: () => M.paintCan(0x0f5fc4),
  },
  {
    id: 'television', name: 'Old TV', price: 35, kind: 'heavy', pitch: 'Vintage tube set, 40 channels, slight implosion risk.', mass: 38, size: 0.26, spheres: corners(0.31, 0.23, 0.22, 0.09).concat([[0, 0, 0, 0.18]]), sharpness: 1.3, friction: 0.55, restitution: 0.03, sound: 'glass',
    breakAt: 165, bursts: true, breaks: { how: 'shatter', count: 18, inside: M.plasticInside }, pieces: { color: 0x24302b, count: 80, size: 0.016 }, build: M.television,
  },
  {
    id: 'flour', name: 'Bag of flour', price: 12, kind: 'messy', starter: 1, pitch: 'Ten kilos of plain flour. Bakes 14 loaves or one very sudden snowstorm.', mass: 10, size: 0.18, spheres: corners(0.14, 0.21, 0.08, 0.05).concat([[0, 0, 0, 0.06]]), crush: 1500, sharpness: 0.4, friction: 0.7, restitution: 0.01, sound: 'soft',
    breakAt: 45, spill: { kind: 'powder', color: 0xf4efe2, litres: 14 }, build: M.flourBag,
  },
  {
    id: 'trolley', name: 'Shopping trolley', price: 110, kind: 'heavy', bulky: 'odd', pitch: 'One wheel sticks and pulls to the left. We have never seen one that does not.', mass: 28, size: 0.36, spheres: corners(0.27, 0.45, 0.48, 0.05).concat([[0, 0, 0, 0.203]]), crush: 5200, sharpness: 1.2, friction: 0.4, restitution: 0.05, sound: 'tin', build: M.trolley,
  },
  {
    id: 'anvil', name: 'Anvil', price: 260, kind: 'heavy', pitch: 'Hand-forged, as seen in cartoons. Falls exactly the way you remember.', mass: 75, size: 0.14, spheres: corners(0.09, 0.145, 0.2, 0.05).concat([[0, 0, 0, 0.07]]), sharpness: 2.2, friction: 0.5, restitution: 0.06, sound: 'steel', build: M.anvil,
  },
  {
    id: 'safe', name: 'Safe', price: 480, kind: 'heavy', bulky: 'box', pitch: 'Fireproof, burglar-proof, and now being tested against hatchbacks.', mass: 300, size: 0.3, spheres: corners(0.25, 0.29, 0.24, 0.06).concat([[0, 0, 0, 0.2]]), crush: 500000, sharpness: 1.8, friction: 0.9, restitution: 0.04, sound: 'steel',
    sheds: [{ part: 'door', mass: 48 }], build: M.safe,
  },
  {
    id: 'ramp', name: 'Skate ramp', price: 350, kind: 'flying', bulky: 'odd', pitch: 'Aluminum funbox for skateboards up to two tons. Clears a sedan by several car lengths.', mass: 120, size: 0.5, held: 1.9, ...slopes(RAMP), level: true, seenFrom: 10, sharpness: 0.35, friction: 1.4, restitution: 0.04, sound: 'steel', build: () => M.skateRamp(RAMP),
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
    id: 'sofa', name: 'Sofa', price: 290, kind: 'heavy', bulky: 'odd', pitch: 'Seats three, or briefly one windshield. Stain-resistant.', mass: 60, size: 0.5, spheres: corners(0.77, 0.37, 0.38, 0.12).concat([[0, 0, 0, 0.277]]), crush: 3800, sharpness: 0.5, friction: 0.85, restitution: 0.02, sound: 'wood',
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
  // The ones below do something of their own once they land: see tricks.ts.
  {
    id: 'oil-drum', name: 'Oil drum', price: 160, kind: 'slippery', bulky: 'box', pitch: 'Fifty-five gallons of Slippo, for axles, hinges and all four lanes. Slightly dented, very slightly leaking.', mass: 190, size: 0.32,
    spheres: barrel(0.295, 0.43, 0.075, 8, 3), crush: 40000, sharpness: 1.1, friction: 0.5, restitution: 0.06, sound: 'tin', breakAt: 690, oil: 45, spill: { kind: 'oil', color: 0x0d0a06, litres: 9 },
    sheds: [{ part: 'lid', mass: 2 }], build: P.oilDrum,
  },
  {
    id: 'glue-drum', name: 'Drum of glue', price: 590, kind: 'slippery', bulky: 'box', pitch: 'Fifty-five gallons of Gripzilla. Bonds wood, tile, rubber, shoes and strangers. Not slippery at all, but where else would we put it.', mass: 210, size: 0.32,
    spheres: barrel(0.295, 0.43, 0.075, 8, 3), crush: 40000, sharpness: 1.1, friction: 0.5, restitution: 0.06, sound: 'tin', breakAt: 690, glue: 70, spill: { kind: 'paint', color: 0xe6dbb4, litres: 9 },
    sheds: [{ part: 'lid', mass: 2 }], build: P.glueDrum,
  },
  {
    id: 'porta-potty', name: 'Porta-potty', price: 380, kind: 'messy', bulky: 'odd', pitch: 'The Throne Zone deluxe, ex-festival, never emptied. We are not allowed to ship it by air.', mass: 230, size: 0.55, held: 1.5,
    spheres: corners(0.56, 1.1, 0.56, 0.13).concat([-0.55, 0, 0.55].flatMap((y) => [[0.43, y, 0, 0.12], [-0.43, y, 0, 0.12], [0, y, 0.43, 0.12], [0, y, -0.43, 0.12]] as Sphere[])), sharpness: 0.7, friction: 0.5, restitution: 0.04, sound: 'tin',
    breakAt: 2600, breaks: { how: 'parts', count: 10, inside: M.clay }, pieces: { color: 0x1f6f9c, count: 70, size: 0.03 }, spill: { kind: 'juice', color: 0x0b4a78, litres: 45, reach: 5.5 }, build: P.portaPotty,
  },
  {
    id: 'spike-strip', name: 'Spike strip', price: 130, kind: 'slippery', pitch: 'Unrolls in a second, deflates in half of one. Police surplus, which is how we know they are missing it.', mass: 11, size: 0.3, held: 1.35,
    spheres: Array.from({ length: 24 }, (_, i) => [-1.7 + ((i >> 1) / 11) * 3.4, (i + (i >> 1)) % 2 ? 0.008 : -0.008, i % 2 ? 0.13 : -0.13, 0.02] as Sphere), sharpness: 1.4, friction: 1.1, restitution: 0.02, sound: 'steel',
    level: true, seenFrom: 9, spikes: true, build: P.spikeStrip,
  },
  {
    id: 'mannequin', name: 'Mannequin', price: 180, kind: 'scary', pitch: 'Lifelike, fully dressed and a very good listener. Drivers will swear they saw him wave.', mass: 15, size: 0.3, held: 0.8,
    spheres: balanced([[0.13, 0.05, 0.03, 0.05], [-0.13, 0.05, 0.03, 0.05], [0.12, 0.48, 0, 0.08], [-0.12, 0.48, 0, 0.08], [0.09, 0.92, 0, 0.1], [-0.09, 0.92, 0, 0.1], [0.12, 1.36, 0, 0.09], [-0.12, 1.36, 0, 0.09], [0, 1.68, 0.02, 0.1], [0, 1.2, 0.03, 0.11], [0.36, 1.4, 0.05, 0.05], [-0.33, 1.02, 0.08, 0.05]]),
    sharpness: 0.8, friction: 0.7, restitution: 0.08, sound: 'wood', breakAt: 105, breaks: { how: 'parts', count: 6, inside: M.clay }, alarm: 0.5, build: P.mannequin,
  },
  {
    id: 'beach-ball', name: 'Giant beach ball', price: 60, kind: 'scary', pitch: 'Six feet of summer. Hurts nobody, and yet watch what happens.', mass: 2.4, size: 0.85, held: 1.0,
    spheres: ball(0.9).concat([[0.5, 0, 0, 0.4], [-0.5, 0, 0, 0.4], [0, 0.5, 0, 0.4], [0, -0.5, 0, 0.4], [0, 0, 0.5, 0.4], [0, 0, -0.5, 0.4]]), sharpness: 0.05, friction: 0.7, restitution: 0.72, sound: 'balloon', air: 1.2, alarm: 0.2, build: P.beachBall,
  },
  {
    id: 'piano', name: 'Upright piano', price: 640, kind: 'heavy', bulky: 'box', pitch: 'Plays all 88 notes. From this height, at once. Buyer arranges transport, gravity does the rest.', mass: 340, size: 0.6, held: 1.05,
    spheres: corners(0.74, 0.61, 0.29, 0.11).concat([[0.37, 0.5, -0.18, 0.11], [-0.37, 0.5, -0.18, 0.11], [0.37, -0.5, 0.18, 0.11], [-0.37, -0.5, 0.18, 0.11], [0, 0, 0, 0.27]]), sharpness: 1.2, friction: 0.5, restitution: 0.03, sound: 'piano',
    breakAt: 5300, sheds: [{ part: 'lid', mass: 10 }, { part: 'front', mass: 9 }], breaks: { how: 'parts', count: 24, inside: M.clay }, pieces: { color: 0x6d4a2a, count: 90, size: 0.03 }, build: P.piano,
  },
  {
    id: 'gas-cylinder', name: 'Gas cylinder', price: 210, kind: 'flying', pitch: 'Holds 200 bar until the valve snaps off. After that it holds nothing and goes everywhere.', mass: 38, size: 0.3,
    spheres: Array.from({ length: 20 }, (_, i) => { const a = (i % 4) * Math.PI / 2 + (i >> 2) * 0.8; return [Math.cos(a) * 0.035, -0.47 + (i >> 2) * 0.235, Math.sin(a) * 0.035, 0.066] as Sphere; }), sharpness: 1.8, friction: 0.35, restitution: 0.22, sound: 'steel', breakAt: 90, trick: 'jet', build: P.gasCylinder,
  },
  {
    id: 'propane-tank', name: 'Propane tank', price: 260, kind: 'fiery', pitch: 'For the barbecue. Keep away from open flames, unless you brought some.', mass: 17, size: 0.2,
    spheres: ball(0.13).concat([[0.06, 0, 0, 0.095], [-0.06, 0, 0, 0.095], [0, 0, 0.06, 0.095], [0, 0, -0.06, 0.095], [0, 0.13, 0, 0.09], [0, -0.13, 0, 0.09]]), sharpness: 1.4, friction: 0.5, restitution: 0.16, sound: 'steel', breakAt: 55, trick: 'gas', build: P.propaneTank,
  },
  {
    id: 'fireworks', name: 'Crate of fireworks', price: 120, kind: 'fiery', pitch: 'Big Derek, 48 shots. Points in every direction except the one on the label.', mass: 11, size: 0.25,
    spheres: corners(0.27, 0.17, 0.18, 0.05), sharpness: 0.5, friction: 0.7, restitution: 0.05, sound: 'soft', breakAt: 30, trick: 'fireworks', build: P.fireworks,
  },
  {
    id: 'smoke-canister', name: 'Smoke canister', price: 160, kind: 'scary', pitch: 'Fifteen seconds of thick orange fog. Lovely for weddings, better for rush hour.', mass: 1.6, size: 0.12,
    spheres: [-0.09, 0, 0.09].flatMap((y) => [[0.018, y, 0, 0.036], [-0.018, y, 0, 0.036], [0, y, 0.018, 0.036], [0, y, -0.018, 0.036]] as Sphere[]), sharpness: 1, friction: 0.9, restitution: 0.12, sound: 'tin', breakAt: 3, trick: 'smoke', build: P.smokeCanister,
  },
  {
    id: 'beehive', name: 'Beehive', price: 170, kind: 'scary', pitch: 'About four thousand bees, all of them in a mood. Sold as seen. Gloves not included.', mass: 5, size: 0.2,
    spheres: ball(0.17).concat([[0.05, 0, 0, 0.12], [-0.05, 0, 0, 0.12], [0, 0, 0.05, 0.12], [0, 0, -0.05, 0.12]]), sharpness: 0.3, friction: 0.7, restitution: 0.05, sound: 'soft', breakAt: 16, breaks: { how: 'shatter', count: 12, inside: M.clay }, pieces: { color: 0x9c8560, count: 60, size: 0.02 }, trick: 'bees', build: P.beehive,
  },
  // Not for sale anywhere: these come in the mail from viewers.
  {
    id: 'cutout', name: 'Cardboard you', fan: 0, kind: 'scary', mass: 3.2, size: 0.45, held: 0.95, spheres: corners(0.27, 0.88, 0.045, 0.035).concat([-0.45, 0, 0.45].flatMap((y) => [[0.2, y, y / 45, 0.035], [-0.2, y, -y / 45, 0.035]] as Sphere[])),
    sharpness: 0.1, friction: 0.55, restitution: 0.08, sound: 'soft', air: 0.55, clings: true, alarm: 0.6, build: G.cutout,
  },
  {
    id: 'ducks', name: 'Box of rubber ducks', fan: 0, kind: 'scary', mass: 9, size: 0.26, spheres: corners(0.28, 0.19, 0.2, 0.06).concat([[0, 0, 0, 0.13]]), sharpness: 0.3, friction: 0.7, restitution: 0.2, sound: 'rubber', alarm: 0.4,
    breakAt: 22, breaks: { how: 'parts', count: 48, inside: M.clay }, rollers: 3.2, build: G.ducks,
  },
  {
    id: 'slime', name: 'Bucket of slime', fan: 500, kind: 'messy', mass: 19, size: 0.17, spheres: barrel(0.15, 0.17, 0.05, 6, 3), sharpness: 0.8, friction: 0.5, restitution: 0.04, sound: 'wet', crush: 7000,
    sheds: [{ part: 'handle', mass: 0.1 }], breakAt: 45, spill: { kind: 'paint', color: 0x5fd010, litres: 18, reach: 4 }, build: G.slime,
  },
  {
    id: 'bust', name: 'Concrete bust of you', fan: 2000, kind: 'heavy', mass: 44, size: 0.2, spheres: corners(0.17, 0.32, 0.13, 0.08).concat([[0, 0, 0, 0.13]]), sharpness: 1.6, friction: 0.7, restitution: 0.05,
    breakAt: 190, breaks: { how: 'shatter', count: 14, inside: M.concrete }, pieces: { color: 0x8b8984, count: 70, size: 0.022 }, build: G.bust,
  },
  // Dozens of small things at once: see pellets.ts.
  {
    id: 'golf-balls', name: 'Bucket of golf balls', price: 38, kind: 'scary', pitch: 'Eighty genuine range balls. Fore! Also five, six, seven and all lanes after that.', mass: 4.4, size: 0.16, spheres: barrel(0.14, 0.15, 0.05, 6, 3), sharpness: 0.6, friction: 0.5, restitution: 0.15, sound: 'soft', alarm: 0.45,
    scatter: { kind: 'golf', count: 80, after: 0.28, force: 12, spread: 3.4 }, build: D.golfBucket,
  },
  {
    id: 'eggs', name: 'Tray of eggs', price: 9, kind: 'messy', pitch: 'Thirty large brown eggs from very relaxed hens. Handle with care, or do not handle at all.', mass: 2, size: 0.13, spheres: corners(0.15, 0.035, 0.125, 0.02), sharpness: 0.2, friction: 0.7, restitution: 0.03, sound: 'soft', alarm: 0.25,
    scatter: { kind: 'egg', count: 30, after: 0.32, force: 6, spread: 2.1 }, build: D.eggTray,
  },
  {
    id: 'vending-machine', name: 'Vending machine', price: 690, kind: 'heavy', bulky: 'box', pitch: 'Stocked with 48 cans of Zlurp. Takes coins, bills and hatchbacks. Dispenses when struck.', mass: 330, size: 0.6, held: 1.25,
    spheres: corners(D.VENDING[0], D.VENDING[1], D.VENDING[2], 0.12).concat([-0.28, 0.28].flatMap((y) => ringOf(0.5, y, 0.14, 4).map(([x, , z, r]) => [x * 0.9, y, z * 0.72, r] as Sphere)), [[0, 0, 0, 0.27]]),
    crush: 70000, sharpness: 1.2, friction: 0.55, restitution: 0.03, sound: 'tin', sheds: [{ part: 'door', mass: 26 }], scatter: { kind: 'can', count: 48, force: 700, spread: 3.2, front: true }, build: D.vendingMachine,
  },
  {
    id: 'church-bell', name: 'Church bell', price: 560, kind: 'heavy', bulky: 'odd', pitch: 'Solid bronze, cast in 1789, D sharp. Everyone within a mile will know exactly when it lands.', mass: 240, size: 0.32, held: 0.8,
    spheres: balanced([...ringOf(P.BELL.lip, -P.BELL.half + 0.07, 0.07, 8), ...ringOf(0.27, -0.02, 0.07, 6), ...ringOf(0.215, P.BELL.half - 0.08, 0.075, 6)]), sharpness: 1.7, friction: 0.45, restitution: 0.08, sound: 'bell', build: P.churchBell,
  },
  {
    id: 'bedsheet', name: 'Bedsheet', price: 28, kind: 'messy', pitch: 'King size, 100% cotton. Unfolds by itself. Turns any sedan into a ghost, and any driver into a believer.', mass: 1.4, size: 0.18,
    spheres: corners(0.17, 0.08, 0.13, 0.05), sharpness: 0.1, friction: 0.8, restitution: 0.02, sound: 'soft', cloth: 0.3, alarm: 0.5, build: P.bedsheet,
  },
  {
    id: 'cash-bag', name: 'Bag of cash', price: 680, kind: 'scary', pitch: 'One holdall of prop money from a film that was never finished. Nobody down there needs to know that.', mass: 6, size: 0.24,
    spheres: balanced([[0.2, 0, 0.06, 0.11], [-0.2, 0, 0.06, 0.11], [0.2, 0, -0.06, 0.11], [-0.2, 0, -0.06, 0.11], [0, 0.03, 0, 0.12]]), sharpness: 0.1, friction: 0.8, restitution: 0.02, sound: 'soft',
    scatter: { kind: 'bill', count: 150, after: 0.42, force: 25, spread: 3.4 }, build: D.cashBag,
  },
  // Tied to the bridge: see tethers.ts.
  {
    id: 'wrecking-ball', name: 'Wrecking ball', price: 980, kind: 'heavy', bulky: 'odd', pitch: 'Two tons of steel, with chain and padlock. Swings back for anyone it missed. One careful previous owner, several less careful hotels.', mass: 2100, size: 0.4, held: 1, seenFrom: 34,
    spheres: ball(T.BALL.r).concat([[0.33, 0, 0, 0.06], [-0.33, 0, 0, 0.06], [0, 0.33, 0, 0.06], [0, -0.33, 0, 0.06], [0, 0, 0.33, 0.06], [0, 0, -0.33, 0.06]]), sharpness: 1.3, friction: 0.35, restitution: 0.14, sound: 'steel', alarm: 0.6,
    tether: { kind: 'chain', length: 4.6, eye: [0, T.BALL.eye, 0], most: 1.2e6 }, build: T.wreckingBall,
  },
  {
    id: 'bungee-hook', name: 'Bungee hook', price: 220, kind: 'flying', pitch: 'Jumping cord with a ship\'s grapnel on the end. Hook one car, and get it back at no extra charge.', mass: 6, size: 0.16,
    spheres: balanced([[0.15, -0.1, 0, 0.035], [-0.15, -0.1, 0, 0.035], [0, -0.1, 0.15, 0.035], [0, -0.1, -0.15, 0.035], [0.02, 0.1, 0, 0.03], [-0.02, 0.1, 0, 0.03]]), sharpness: 1.2, friction: 0.7, restitution: 0.05, sound: 'steel',
    tether: { kind: 'bungee', length: 11, eye: [0, T.HOOK + 0.033, 0], stiff: 4600, most: 95000 }, build: T.bungeeHook,
  },
];
