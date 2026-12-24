import { Vector3 } from 'three';
import type { Vehicle } from '../vehicles/vehicle';
import { BRIDGE, RAIL_X } from '../world/road';

/** Where the camera is and what it looks at. */
export interface View { pos: Vector3; look: Vector3; fov: number }

/** One camera move. `at` fills `out` for a time in seconds, 0..seconds. */
export interface Shot { seconds: number; at(t: number, out: View): void }

export const smooth = (t: number) => { const u = Math.max(0, Math.min(1, t)); return u * u * u * (u * (u * 6 - 15) + 10); };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const D = new Vector3(), N = new Vector3();

/** How much there is to see on a car. */
export function spectacle(v: Vehicle): number {
  if (!v.crashed) return 0;
  let s = 0.15 + v.damage * 3 + Math.min(6, v.dents.length) * 0.08;
  for (let b = v.brokenGlass; b; b &= b - 1) s += 0.18;
  for (const w of v.wheels) if (!w.attached) s += 0.35;
  for (const p of v.parts) if (p.state !== 'fixed') s += p.state === 'gone' ? 0.3 : 0.2;
  if (v.fire > 0) s += 1.5;
  if (v.up.y < 0.5) s += 2;
  return s;
}

/** The worst wrecks, spread out so each close-up shows something new. */
export function pickWrecks(cars: readonly Vehicle[], max: number): Vehicle[] {
  const out: Vehicle[] = [];
  for (const v of cars.filter((c) => c.crashed && c.position.y > -2).sort((a, b) => spectacle(b) - spectacle(a))) {
    if (out.length >= max || (out.length && spectacle(v) < 0.3)) break; // a scuffed bumper is not worth a close-up
    if (out.every((o) => o.position.distanceTo(v.position) > 6.5)) out.push(v);
  }
  return out;
}

/** World direction from the middle of the car toward its most crushed side. */
export function crushedSide(v: Vehicle, out = new Vector3()): Vector3 {
  const { x, n } = v.body, rest = v.lattice.rest;
  out.set(0, 0, 0);
  for (let i = 0; i < n; i++) {
    const k = i * 3;
    v.toLocal(D.set(x[k], x[k + 1], x[k + 2]), N);
    // The first centimetres are only the body flexing.
    const d = Math.max(0, Math.hypot(N.x - rest[k], N.y - rest[k + 1], N.z - rest[k + 2]) - 0.03);
    out.x += rest[k] * d; out.z += rest[k + 2] * d * 0.5;
  }
  for (const e of v.dents) { out.x += e.x * e.depth * 4; out.z += e.z * e.depth * 2; }
  const g = v.brokenGlass | v.crackedGlass;
  out.z += (g & 1 ? 0.3 : 0) - (g & 2 ? 0.3 : 0); out.x += (g & 4 ? 0.2 : 0) - (g & 8 ? 0.2 : 0);
  if (out.lengthSq() < 1e-6) out.set(0, 0, 1);
  return out.setY(0).normalize().transformDirection(v.matrix).setY(0).normalize();
}

/** Distance from a car's middle to the line between two points, on the road plane. */
function offLine(c: Vector3, a: Vector3, b: Vector3): number {
  const dx = b.x - a.x, dz = b.z - a.z;
  const t = Math.max(0, Math.min(1, ((c.x - a.x) * dx + (c.z - a.z) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(a.x + dx * t - c.x, a.z + dz * t - c.z);
}

/** A slow arc round one wreck, on the side where the damage and the light are and nothing is in the way. */
export function wreckShot(v: Vehicle, cars: readonly Vehicle[], sun: Vector3, seconds = 3.8): Shot {
  // The middle of the cabin: the origin is on the road only while the car is on its wheels.
  const middle = (out: Vector3) => v.toWorld(0, v.spec.height * 0.42, 0, out);
  const c = middle(new Vector3()), reach = v.spec.length * 0.62 + 3, sweep = 0.55, hurt = crushedSide(v).clone();
  const place = (a: number, r: number, h: number, out: Vector3) => out.set(c.x + Math.sin(a) * r, h, c.z + Math.cos(a) * r);
  let best = 0, bestScore = -Infinity, turn = 1;
  const p = new Vector3();
  for (let i = 0; i < 24; i++) {
    const a = (i / 24) * Math.PI * 2;
    let score = 0;
    for (const off of [-sweep / 2, 0, sweep / 2]) {
      place(a + off, reach, 1.5, p);
      if (Math.abs(p.x) > RAIL_X - 0.5) score -= (Math.abs(p.x) - RAIL_X + 0.5) * 1.5;
      if (p.x * c.x < 0) score -= 2.5; // the median barrier would hide the car
      if (Math.abs(p.z) < BRIDGE.halfWidth + 1.5) score -= 1.5; // dark under the bridge
      for (const o of cars) {
        if (o === v) continue;
        const near = Math.hypot(o.position.x - p.x, o.position.z - p.z);
        if (near < 3.2) score -= 3; else if (offLine(o.position, p, c) < 1.9 && offLine(o.position, p, p) < reach) score -= 1.6;
      }
    }
    D.set(Math.sin(a), 0, Math.cos(a));
    score += D.dot(hurt) * 2.2 + (D.x * sun.x + D.z * sun.z) * 1.1;
    if (score > bestScore) { bestScore = score; best = a; turn = i % 2 ? 1 : -1; }
  }
  const at = c.clone();
  return {
    seconds,
    at(t, out) {
      const u = t / seconds;
      if (v.slot >= 0) at.lerp(middle(D), 0.1); // it may still be sliding
      const a = best + turn * sweep * (u - 0.5), r = lerp(reach + 0.7, reach - 0.5, smooth(u));
      out.pos.set(at.x + Math.sin(a) * r, Math.max(0, at.y - 1.2) + lerp(1.5, 2.25, u), at.z + Math.cos(a) * r);
      out.look.copy(at);
      out.fov = 42;
    },
  };
}

/** Leaves the player's eyes and climbs out over the road until the pile-up fills the frame. */
export function craneShot(eye: Vector3, gaze: Vector3, fov: number, middle: Vector3, spread: number, seconds = 4.2): Shot {
  const from = eye.clone(), side = Math.sign(middle.z) || -1;
  const far = middle.distanceTo(from), look0 = from.clone().addScaledVector(gaze, Math.max(12, far));
  const end = new Vector3(lerp(from.x, middle.x, 0.55), Math.min(24, 11.5 + spread * 0.22), middle.z - side * (17 + spread * 0.5));
  const over = from.clone().lerp(end, 0.35).setY(Math.max(from.y + 4, end.y));
  return {
    seconds,
    at(t, out) {
      const u = smooth(t / seconds), k = 1 - u;
      out.pos.set(0, 0, 0).addScaledVector(from, k * k).addScaledVector(over, 2 * k * u).addScaledVector(end, u * u);
      out.look.copy(look0).lerp(middle, smooth(t / (seconds * 0.7)));
      out.fov = lerp(fov, 52, u);
    },
  };
}

/** From the far end of the wreckage, over the top of it and up to the figure watching from the bridge. */
export function revealShot(wrecks: readonly Vector3[], who: Vector3, seconds = 6): Shot {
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
