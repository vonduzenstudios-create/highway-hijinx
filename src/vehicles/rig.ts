import { anchor } from '../physics/joint';
import type { PhysicsWorld } from '../physics/world';
import { nodeIndex, NX } from './lattice';
import { BIG, SPECS, type VehicleSpec } from './spec';
import { Vehicle } from './vehicle';

const [, suv, pickup] = SPECS;

/** Who pulls, what is pulled, what lies on it. */
export type Units = readonly VehicleSpec[];
/** Share of what comes down each lane that is one of these, fast lane first: heavy traffic keeps right. */
export const HEAVY_SHARE = [0, 0.13, 0.27];
/** What comes down the road besides everyday cars. `share` is out of all of these. */
export const HAULS: { units: Units; share: number }[] = [
  { units: [BIG.semi, BIG.box], share: 5 },
  { units: [BIG.coach], share: 2.5 },
  { units: [BIG.motorhome], share: 2.2 },
  { units: [pickup, BIG.cradle, BIG.boat], share: 2 },
  { units: [suv, BIG.cradle, BIG.boat], share: 1 },
  { units: [pickup, BIG.camper], share: 1.6 },
];
/** Most a hitch holds, N: the plate under a semi trailer, a tow ball, and one of the straps over a boat. */
const PLATE = 420000, BALL = 55000, STRAP = 14000;
/** Metres a hitch can be pulled apart before it lets go. */
const PLAY = 0.12;

/** The nodes around a height and place along a body, across its full width. */
function nodesAt(v: Vehicle, y: number, z: number): number[] {
  const { stations: S, rest } = v.lattice;
  let k = 0;
  while (k < S.length - 2 && z > S[k + 1]) k++;
  const j = y > rest[nodeIndex(0, 1, k) * 3 + 1] ? 1 : 0, out: number[] = [];
  for (const b of [j, j + 1]) for (const c of [k, k + 1]) for (const i of [0, NX - 1]) out.push(nodeIndex(i, b, c));
  return out;
}

/** Hangs a trailer on whatever pulls it, or straps a load onto its trailer. Both have to be placed first. */
export function couple(world: PhysicsWorld, tug: Vehicle, by: Vehicle): void {
  const [hx, hy, hz] = tug.spec.hitch!, [cx, cy, cz] = by.spec.coupling!, load = !by.wheels.length, plate = !!tug.spec.truck;
  const hold = (dx: number, dy: number, dz: number, most: number, along?: [number, number]) => world.joints.push({
    a: anchor(tug.body, nodesAt(tug, hy + dy, hz + dz), hx + dx, hy + dy, hz + dz), b: anchor(by.body, nodesAt(by, cy + dy, cz + dz), cx + dx, cy + dy, cz + dz),
    most, slack: PLAY, fixed: load || plate, along, onBreak: () => { if (by.tug === tug) release(world, tug, by); },
  });
  tug.tows = by; by.tug = tug;
  by.lane = tug.lane; by.dir = tug.dir;
  tug.carry(by.leans);
  if (load) { for (const [x, z] of [[0.7, 1.4], [-0.7, 1.4], [0.7, -1.6], [-0.7, -1.6]]) hold(x, 0, z, STRAP); return; }
  hold(0, 0, 0, plate ? PLATE : BALL);
  // The plate is as wide as the frame, so a truck and its trailer lean, and roll over, together. The cab is out of the
  // trailer's reach however far it swings round, so the two of them never touch.
  if (plate) { const n = nodesAt(tug, hy, hz); hold(0, 0.35, 0, PLATE * 0.6, [n[0], n[1]]); }
}

/** It has come off: from here on each goes its own way. */
function release(world: PhysicsWorld, tug: Vehicle, by: Vehicle): void {
  const j = world.joints;
  for (let i = j.length - 1; i >= 0; i--) if (j[i].a.body === tug.body && j[i].b.body === by.body) j.splice(i, 1);
  tug.carry(-by.leans);
  tug.tows = null; by.tug = null;
  // What lies on the other one drags across it as it goes.
  if (tug.spec.truck || !by.wheels.length) by.body.spares = tug.body;
  // Trailers have a wire that pulls their brakes on when they get away.
  by.controls.brake = 0.7;
}

/** Everything that hangs together with this one, from the one that pulls. */
export function wholeRig(v: Vehicle): Vehicle[] {
  let t = v;
  while (t.tug) t = t.tug;
  const all = [t];
  while (t.tows) all.push((t = t.tows));
  return all;
}

/** Is this one part of a trailer combination that `v` pulls? */
export const pulledBy = (o: Vehicle, v: Vehicle): boolean => { for (let t = o.tug; t; t = t.tug) if (t === v) return true; return false; };

/** Metres from the middle of the one that pulls to the back of the last one, while they stand in line. */
export function tailOf(units: readonly VehicleSpec[]): number {
  let z = 0, tail = 0;
  units.forEach((s, i) => { if (i) z += units[i - 1].hitch![2] - s.coupling![2]; tail = Math.max(tail, s.length / 2 - z); });
  return tail;
}
