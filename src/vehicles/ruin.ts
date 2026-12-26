import { Vector3 } from 'three';
import { deform } from './bend';
import { nodeIndex, NX } from './lattice';
import type { Vehicle, Wheel } from './vehicle';

/**
 * Reads from the bent frame what a wreck can no longer do: whether the engine has been squashed, whether crumpled metal
 * holds a wheel, and how much room is left for people. All of it measures the frame as it is, and nothing here changes it.
 */

const sat = (x: number) => Math.max(0, Math.min(1, x));
const a = new Vector3(), b = new Vector3();

/** How much nearer the top of the body has come to its floor in one column of nodes, metres. */
function sunk(v: Vehicle, i: number, k: number): number {
  const x = v.body.x, { rest } = v.lattice, t = nodeIndex(i, 2, k) * 3, f = nodeIndex(i, 0, k) * 3, u = v.up;
  return rest[t + 1] - rest[f + 1] - ((x[t] - x[f]) * u.x + (x[t + 1] - x[f + 1]) * u.y + (x[t + 2] - x[f + 2]) * u.z);
}

/** How far the lid over the engine has been driven down onto it, metres. Between bonnet and block there is a hand's width of air. */
export function engineSunk(v: Vehicle): number {
  const s = v.spec, z = s.rearEngine ? s.rearAxle - 1.6 : s.frontAxle, S = v.lattice.stations;
  let most = 0;
  for (let k = 0; k < S.length; k++) if (Math.abs(S[k] - z) < 0.5) most = Math.max(most, (sunk(v, 1, k) + sunk(v, 2, k)) / 2);
  return most;
}

/** How far the wing comes down, and the front end back, before it touches the tyre, metres; and how much further until it holds it fast. */
const ARCH = 0.13, GAP = 0.34, BITE = 0.16;
/** How hard crumpled metal holds a wheel, 0 free .. 1 stuck. */
export function jammed(v: Vehicle, w: Wheel): number {
  const { stations: S, nz, rest } = v.lattice, edge = w.x > 0 ? NX - 1 : 0, last = nz - 1;
  let near = 0;
  for (let k = 1; k < nz; k++) if (Math.abs(S[k] - w.z) < Math.abs(S[near] - w.z)) near = k;
  let hold = Math.max((sunk(v, edge, near) - ARCH) / BITE, (v.wheelBend(w) - 0.1) / 0.12);
  if (w.steered && !v.spec.truck) {
    // The corner of the nose, pushed back against the front of the tyre.
    const q = nodeIndex(edge, 0, last) * 3, f = nodeIndex(edge, 0, near) * 3, { x } = v.body, d = v.forward;
    const back = rest[q + 2] - rest[f + 2] - ((x[q] - x[f]) * d.x + (x[q + 1] - x[f + 1]) * d.y + (x[q + 2] - x[f + 2]) * d.z);
    hold = Math.max(hold, (back - GAP) / BITE);
  }
  return sat(hold);
}

/** From somebody's hips to the top of their head, metres, and how far the roof may come down onto them before it is more than a bump. */
const TALL = 0.8, DUCK = 0.25;

/** How far the roof has come down onto whoever sits at `seat`, below the top of their head, metres. */
export function lowered(v: Vehicle, [x, y, z]: Seat): number {
  const top = v.spec.height - 0.07, floor = deform(v, x, y, z, a);
  return Math.max(0, top - y - deform(v, x, top, z, b).sub(floor).dot(v.up) - Math.max(0, top - y - TALL));
}
type Seat = readonly [number, number, number];

/**
 * How badly the bent body presses on whoever sits at `seat`: 0 leaves them room, 1 leaves none. The roof comes down
 * on them, its front edge comes back, or the dashboard does.
 */
export function pressed(v: Vehicle, seat: Seat): number {
  const s = v.spec, [x, y, z] = seat;
  let press = lowered(v, seat) / DUCK;
  if (z > s.seat[2] - 0.3) {
    const floor = deform(v, x, y, z, a), ahead = (py: number, pz: number) => pz - z - deform(v, x, py, pz, b).sub(floor).dot(v.forward);
    press = Math.max(press, (ahead(s.height - 0.1, s.roofFront) - 0.12) / 0.35, (ahead(s.cowlY - 0.1, s.cowl) - 0.35) / 0.35);
  }
  return sat(press);
}
