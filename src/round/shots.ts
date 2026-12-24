import { Vector3 } from 'three';
import type { Vehicle } from '../vehicles/vehicle';
import { BRIDGE, RAIL_X } from '../world/road';

/** Where the camera is and what it looks at. */
export interface View { pos: Vector3; look: Vector3; fov: number; /** Which way is up, when the camera tilts. */ up?: Vector3; /** Metres to what is sharp, when that is not what the camera points at. */ focus?: number }

/** One camera move. `at` fills `out` for a time in seconds, 0..seconds. */
export interface Shot { seconds: number; at(t: number, out: View): void }

export const smooth = (t: number) => { const u = Math.max(0, Math.min(1, t)); return u * u * u * (u * (u * 6 - 15) + 10); };
/** Where the light comes from, for picking a side to film from. */
export const SUN = new Vector3(0.62, 0.56, 0.62).normalize();
/** The lens that shows `tall` metres at a distance, within reason. */
export const frame = (distance: number, tall: number) => Math.min(46, Math.max(20, (Math.atan(tall / 2 / distance) * 360) / Math.PI));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const P = new Vector3(), D = new Vector3();

/** Distance from a point to the line between two others, on the road plane. Only what lies between counts. */
function offLine(c: Vector3, a: Vector3, b: Vector3): number {
  const dx = b.x - a.x, dz = b.z - a.z, t = ((c.x - a.x) * dx + (c.z - a.z) * dz) / (dx * dx + dz * dz || 1);
  return t < 0 || t > 0.95 ? Infinity : Math.hypot(a.x + dx * t - c.x, a.z + dz * t - c.z);
}

/** The nearest lamp post on the median, as `Environment.lamps()` puts them. */
export const lamp = (z: number) => Math.round((z + 1010) / 58) * 58 - 1010;

/** How well a camera at `p` sees `target`: 0 is a clear view, less is worse. `times` holds every car at a few moments. */
function clearness(p: Vector3, target: Vector3, subjects: readonly Vehicle[], times: readonly Map<Vehicle, Vector3>[]): number {
  let score = 0;
  for (const cars of times) for (const [v, at] of cars) {
    const near = Math.hypot(at.x - p.x, at.z - p.z);
    if (near < 3.4) score -= subjects.includes(v) ? 2 : 3;
    else if (!subjects.includes(v) && p.y < 4 && offLine(at, p, target) < 1.7) score -= 1.2;
  }
  // On the median, lamp posts stand every 58 m and the bridge's middle columns are in the way.
  if (Math.abs(p.x) < 1.5 && (Math.abs(p.z - lamp(p.z)) < 7 || Math.abs(p.z) < BRIDGE.halfWidth + 9)) score -= 3;
  if (p.x * target.x < 0 && p.y < 3) score -= 1.5; // the median barrier is in the way
  if (Math.abs(p.z) < BRIDGE.halfWidth + 2 && p.y > 3.5) score -= 20; // inside the bridge
  if (p.y < 4 && (p.z > 0) !== (target.z > 0) && Math.abs(target.z) > BRIDGE.halfWidth) score -= 0.6;
  return score;
}

/** Compass angle round `at` from which the cars there are best seen: lit, unhidden, a little ahead of where they are going. */
export function bestAngle(at: Vector3, reach: number, subjects: readonly Vehicle[], times: readonly Map<Vehicle, Vector3>[], sun: Vector3, going: Vector3): number {
  let best = 0, top = -Infinity;
  D.copy(going).setY(0);
  if (D.lengthSq() > 1) D.normalize(); else D.set(0, 0, 0);
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2, x = Math.sin(a), z = Math.cos(a), ahead = x * D.x + z * D.z;
    P.set(at.x + x * reach, reach > 10 ? 7.5 : 1.4, at.z + z * reach);
    let score = clearness(P, at, subjects, times) + (x * sun.x + z * sun.z) * 0.8;
    score -= Math.max(0, Math.abs(P.x) - RAIL_X + 0.4) * 0.5 + Math.abs(ahead) * 0.7 - ahead * 0.35; // side on, rather ahead than behind
    if (score > top) { top = score; best = a; }
  }
  return best;
}

/** A place at the edge of the road, or on the median, that a car passes just after `t`. */
export function roadside(v: Vehicle, tape: { place(v: Vehicle, t: number): Vector3 | null; cars(t: number): Map<Vehicle, Vector3> }, t: number): Vector3 {
  const hit = tape.place(v, t) ?? v.position.clone(), later = tape.place(v, t + 0.55) ?? hit, times = [t - 0.4, t, t + 0.5, t + 1].map((q) => tape.cars(q));
  const s = Math.sign(hit.x) || 1;
  let best = new Vector3(s * (RAIL_X - 0.7), 1.25, later.z), top = -Infinity;
  for (const [x, y] of [[s * (RAIL_X - 0.7), 1.25], [s * (RAIL_X + 1.2), 2.4], [0, 1.75], [s * (RAIL_X - 0.7), 3.2]]) for (const dz of [0, 5, -5]) {
    const p = new Vector3(x, y, later.z + dz * v.dir);
    const score = clearness(p, hit, [v], times) - (y > 2 ? 0.7 : 0) - Math.abs(dz) * 0.04 - (Math.abs(p.z) < BRIDGE.halfWidth ? 0.8 : 0);
    if (score > top) { top = score; best = p; }
  }
  return best;
}

/** From the far end of the wreckage, over the top of it and up to the figure watching from the bridge. */
export function revealShot(wrecks: readonly Vector3[], who: Vector3, seconds = 5.2): Shot {
  const mid = wrecks.reduce((s, w) => s.add(w), new Vector3()).divideScalar(Math.max(1, wrecks.length));
  const side = Math.sign(who.z) || -1, onSide = wrecks.filter((w) => w.z * side > 0).map((w) => Math.abs(w.z));
  const depth = Math.min(95, Math.max(34, ...onSide) + 16);
  const from = new Vector3(mid.x * 0.8, 10.5, side * depth);
  const end = new Vector3(who.x + (who.x > 0 ? -2.2 : 2.2), who.y + 0.5, side * (BRIDGE.halfWidth + 5.2));
  const look0 = new Vector3(mid.x, 1, side * Math.min(depth - 14, Math.max(8, Math.abs(mid.z))));
  const mark = who.clone();
  return {
    seconds,
    at(t, out) {
      const u = smooth(t / seconds);
      out.pos.lerpVectors(from, end, u);
      out.pos.y += Math.sin(Math.PI * u) * 1.2;
      out.look.copy(look0).lerp(mark, smooth(t / (seconds * 0.75)));
      out.fov = lerp(50, 38, u);
    },
  };
}
