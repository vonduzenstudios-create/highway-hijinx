import type { PartName } from '../vehicles/shape';
import type { VehicleSpec } from '../vehicles/spec';
import type { Vehicle } from '../vehicles/vehicle';

/** Somewhere to sit in a car. Lengths are in the car's frame, metres. */
export interface Place {
  /** 0 is the driver, 1 beside them, 2 and 3 behind on the left and right. */
  index: number;
  /** Where the hips are. */
  seat: readonly [number, number, number];
  /** The door they use: which one, on which side (1 is left), and where along the car it hangs. */
  door: PartName; side: 1 | -1; hinge: number;
  /** Where along the car they stand once they have climbed out, clear of the open door. */
  out: number;
  /** In front, with a dashboard and glass ahead. */
  front: boolean;
}

/** From the front seats back to the rear bench, and from its middle out to where people sit: see `seats()` in vehicles/cabin.ts. */
const BENCH = 0.86, APART = 0.4;
/** Models with room for more than the driver, and whether they have a rear bench. Any other model has a driver only. */
const ROOM: Record<string, { bench: boolean; odds: number }> = {
  sedan: { bench: true, odds: 0.44 }, suv: { bench: true, odds: 0.5 }, pickup: { bench: false, odds: 0.38 }, van: { bench: false, odds: 0.42 }, motorhome: { bench: false, odds: 0.7 },
};
/** Chance for each seat behind, once somebody sits in front. */
const BEHIND = 0.3;
const known = new Map<string, Place[]>();

/** Every place in a model, the driver's first. */
export function placesIn(s: VehicleSpec): readonly Place[] {
  let p = known.get(s.id);
  if (p) return p;
  const [x, y, z] = s.seat, side = (Math.sign(x) || 1) as 1 | -1, room = ROOM[s.id], front = s.cowl - 0.05, rear = s.bPillar - 0.03;
  p = [{ index: 0, seat: s.seat, door: 'doorFL', side, hinge: front, out: z + 0.05, front: true }];
  if (room) p.push({ index: 1, seat: [-x, y, z], door: 'doorFR', side: -side as 1 | -1, hinge: front, out: z + 0.05, front: true });
  if (room?.bench) for (const [index, k, door] of [[2, 1, 'doorRL'], [3, -1, 'doorRR']] as const) p.push({ index, seat: [k * APART, y, z - BENCH], door, side: k, hinge: rear, out: z - BENCH - 0.22, front: false });
  known.set(s.id, p);
  return p;
}

/** Who comes along in a car, besides the driver. */
export function company(s: VehicleSpec, random: () => number): Place[] {
  const room = ROOM[s.id], all = placesIn(s);
  // Officers patrol alone.
  if (!room || s.look === 'police' || random() >= room.odds) return [];
  return all.filter((p) => p.index === 1 || (p.index > 1 && random() < BEHIND));
}

/** How far a door is opened from inside, 0..1. */
export const doorOf = (v: Vehicle, p: Place): number => (p.index ? v.controls.doors[p.index - 1] : v.controls.door);
export function openDoor(v: Vehicle, p: Place, k: number): void { if (p.index) v.controls.doors[p.index - 1] = k; else v.controls.door = k; }
/** Bent so badly that nobody inside can open it. */
export const doorStuck = (v: Vehicle, p: Place): boolean => (p.index ? !!v.parts.find((q) => q.name === p.door)?.jammed : v.doorJammed);
