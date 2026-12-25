import { Vector3 } from 'three';
import type { Vehicle } from '../vehicles/vehicle';
import { BRIDGE, groundHeight, RAIL_X } from '../world/road';
import { lamp, smooth, type View } from './shots';

/** A car as a box: its matrix, half width, height and half length. */
export interface Box { car: Vehicle; m: ArrayLike<number>; w: number; h: number; l: number }
type Path = readonly { t: number; p: Vector3 }[];

const STEPS = 16, KNOT = 0.35;
/** Height above the ground and distance from the body to choose from. */
const RINGS: [number, number][] = [[0.75, 3.4], [1.5, 4.2], [3.2, 5]];
const C = new Vector3(), T = new Vector3();
const a = [0, 0, 0], b = [0, 0, 0];

function local(m: ArrayLike<number>, p: Vector3, out: number[]): void {
  const x = p.x - m[12], y = p.y - m[13], z = p.z - m[14];
  for (let i = 0; i < 3; i++) out[i] = x * m[i * 4] + y * m[i * 4 + 1] + z * m[i * 4 + 2];
}

/** Share of the way from `from` to `to` at which a box grown by `room` is entered, or 1 when it is not in the way. */
export function entered(box: Box, from: Vector3, to: Vector3, room: number): number {
  local(box.m, from, a); local(box.m, to, b);
  const lo = [-box.w - room, -room, -box.l - room], hi = [box.w + room, box.h + room, box.l + room];
  let near = 0, far = 1;
  for (let i = 0; i < 3; i++) {
    const d = b[i] - a[i];
    if (Math.abs(d) < 1e-9) { if (a[i] < lo[i] || a[i] > hi[i]) return 1; continue; }
    const p = (lo[i] - a[i]) / d, q = (hi[i] - a[i]) / d;
    near = Math.max(near, Math.min(p, q)); far = Math.min(far, Math.max(p, q));
  }
  return near < far ? near : 1;
}

/** The last moment at which the camera still sees the body, looking back from `to`. */
export function lastSeen(path: Path, move: (t: number, out: View) => void, landed: number, to: number, boxes: (t: number) => Box[]): number {
  const v: View = { pos: new Vector3(), look: new Vector3(), fov: 0 };
  for (let t = to; t > landed; t -= 0.05) {
    move(t, v);
    along(path, t, 0.02, T);
    if (!boxes(t).some((o) => entered(o, v.pos, T, 0) < 1)) return t;
  }
  return landed;
}

/** Where the body is at `t`, with its jerks averaged out over `span` seconds. */
function along(path: Path, t: number, span: number, out: Vector3): Vector3 {
  out.set(0, 0, 0);
  let i = 0;
  for (let k = -3; k <= 3; k++) {
    const u = t + (k / 3) * span;
    while (i < path.length - 2 && path[i + 1].t < u) i++;
    const p = path[i], q = path[Math.min(path.length - 1, i + 1)], f = q.t > p.t ? Math.max(0, Math.min(1, (u - p.t) / (q.t - p.t))) : 0;
    out.addScaledVector(p.p, (1 - f) / 7).addScaledVector(q.p, f / 7);
  }
  return out;
}

/**
 * A camera that goes with someone through the air and along the ground. The whole way is known, so
 * it is planned: at every third of a second each place round the body is judged for what stands
 * between, and the cheapest run of places is taken, like a cameraman who has seen it before.
 */
export function chase(path: Path, from: number, to: number, landed: number, boxes: (t: number) => Box[], own: Vehicle, sun: Vector3): (t: number, out: View) => void {
  const knots = Math.max(2, Math.ceil((to - from) / KNOT) + 1), n = STEPS * RINGS.length, dt = (to - from) / (knots - 1);
  const go = new Vector3().subVectors(path[path.length - 1].p, path[0].p).setY(0);
  if (go.lengthSq() > 1) go.normalize(); else go.set(0, 0, 0);
  const place = (s: number, at: Vector3, out: Vector3) => {
    const w = ((s % STEPS) / STEPS) * Math.PI * 2, [y, r] = RINGS[Math.floor(s / STEPS)];
    out.set(at.x + Math.sin(w) * r, 0, at.z + Math.cos(w) * r);
    out.y = Math.max(groundHeight(out.x, out.z) + y, at.y - 0.5 + y * 0.6);
    return out;
  };
  const cost: number[][] = [], back: number[][] = [];
  for (let k = 0; k < knots; k++) {
    // Looked at three times per knot, so a car that shoots past is noticed.
    const t = from + k * dt, looks = [-0.11, 0, 0.11].map((d) => boxes(Math.max(from, Math.min(to, t + d)))), before = t < path[0].t + 0.1;
    along(path, t, 0.12, T);
    const row: number[] = [], prev: number[] = [];
    for (let s = 0; s < n; s++) {
      place(s, T, C);
      const w = ((s % STEPS) / STEPS) * Math.PI * 2, x = Math.sin(w), z = Math.cos(w), ahead = x * go.x + z * go.z;
      let c = Math.abs(ahead - 0.35) * 0.8 - (x * sun.x + z * sun.z) * 0.5 + (s >= 2 * STEPS ? 0.5 : 0);
      for (const cars of looks) for (const o of cars) {
        if (Math.abs(o.m[12] - T.x) + Math.abs(o.m[14] - T.z) > 16) continue;
        if (entered(o, C, T, 0.45) === 0) c += 3; // inside it, or nearly
        // Before the glass breaks, their own car is the thing to see.
        else if (!(before && o.car === own) && entered(o, C, T, 0.05) < 0.9) c += 1.4;
      }
      if (Math.abs(C.x) < 0.8 || C.x * T.x < 0) c += C.y < 1.6 ? 3 : 0.6; // the median barrier
      // A lamp post on the median, close by or in the line of sight.
      const cross = C.x * T.x < 0 ? C.z + ((T.z - C.z) * C.x) / (C.x - T.x) : C.z;
      if ((C.x * T.x < 0 || Math.abs(C.x) < 1) && Math.abs(cross - lamp(cross)) < 1) c += 3;
      if (Math.abs(C.x) > RAIL_X - 0.4 && Math.abs(C.x) < RAIL_X + 0.6 && C.y < 1.4) c += 4;
      if (Math.abs(C.x) > RAIL_X + 5) c += 1.5; // branches
      if (Math.abs(C.z) < BRIDGE.halfWidth + 1 && C.y > BRIDGE.under - 0.6) c += 9;
      let best = 0, from = 0;
      if (k) {
        best = Infinity;
        for (let q = 0; q < n; q++) {
          const turn = Math.abs(((s - q) % STEPS + STEPS + STEPS / 2) % STEPS - STEPS / 2), rise = Math.abs(Math.floor(s / STEPS) - Math.floor(q / STEPS));
          const v = cost[k - 1][q] + turn * turn * 0.28 + rise * rise * 0.8;
          if (v < best) { best = v; from = q; }
        }
      }
      row.push(c + best); prev.push(from);
    }
    cost.push(row); back.push(prev);
  }
  const track: number[] = [];
  let s = cost[knots - 1].indexOf(Math.min(...cost[knots - 1]));
  for (let k = knots - 1; k >= 0; k--) { track[k] = s; s = back[k][s]; }
  // As angle, height and distance, with the angle unwound so it never takes the long way round.
  const turns: number[] = [];
  track.forEach((q, k) => {
    let w = ((q % STEPS) / STEPS) * Math.PI * 2;
    if (k) w += Math.round((turns[k - 1] - w) / (Math.PI * 2)) * Math.PI * 2;
    turns.push(w);
  });
  const blend = (t: number, f: (k: number) => number) => {
    let v = 0, sum = 0;
    for (let k = 0; k < knots; k++) { const d = (from + k * dt - t) / (dt * 0.8), g = Math.exp(-d * d); v += f(k) * g; sum += g; }
    return v / sum;
  };
  const spot = new Vector3();
  return (t, out) => {
    const w = blend(t, (k) => turns[k]) + 0.12 * Math.max(-1.5, Math.min(3, t - landed)), y = blend(t, (k) => RINGS[Math.floor(track[k] / STEPS)][0]);
    let r = blend(t, (k) => RINGS[Math.floor(track[k] / STEPS)][1]);
    along(path, t, 0.22, spot);
    along(path, t, 0.05, out.look);
    // Closes in a little once they lie still.
    r -= 0.5 * smooth((t - landed - 0.6) / 1.5);
    out.pos.set(spot.x + Math.sin(w) * r, 0, spot.z + Math.cos(w) * r);
    out.pos.y = Math.max(groundHeight(out.pos.x, out.pos.z) + y, spot.y - 0.5 + y * 0.6);
    // Whatever still gets in the way is passed on the near side.
    for (const o of boxes(t)) {
      if (o.car === own && t < path[0].t + 0.25) continue;
      if (Math.abs(o.m[12] - spot.x) + Math.abs(o.m[14] - spot.z) > 16) continue;
      if (entered(o, out.pos, out.look, 0.25) === 0) out.pos.y = Math.max(out.pos.y, o.m[13] + o.h + 0.6);
    }
  };
}
