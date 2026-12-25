import { Vector3 } from 'three';
import { deform } from './bend';
import { shapeFor, PARTS, type PartName } from './shape';
import type { VehicleSpec } from './spec';
import type { Vehicle } from './vehicle';

/** How one panel is held on. Points are in the car's rest frame. */
interface Mount {
  /** Hinge ends. The panel opens by turning right-handed about a -> b. */
  a: Vector3; b: Vector3;
  /** Where it locks, and its centre of mass. */
  latch: Vector3; centre: Vector3;
  mass: number;
  /** Farthest it swings, radians. */
  limit: number;
  /** Square metres the wind can push on. */
  area: number;
  /** Change in distance between hinge and lock, as a share, at which the lock and then the hinges let go. */
  lockAt: number; tearAt: number;
  /** Impulse close to it that springs the lock, N·s. */
  shock: number;
}

/** A panel that can bend, swing open or come off. */
export interface Part {
  readonly name: PartName;
  /** Null when this model has no such panel. */
  readonly mount: Mount | null;
  state: 'fixed' | 'loose' | 'gone';
  /** Hinge in world space and how far the panel has swung, radians. Written every step while open. */
  readonly pivot: Vector3; readonly axis: Vector3; angle: number; rate: number;
  /** How far the middle of a squeezed bonnet stands up, metres. */
  buckle: number;
  /** Luck of the build: scales every strength of this panel. */
  grit: number;
  /** Seconds a bumper has been dragging. */
  drag: number;
  /** A door squeezed in its frame: shut, and not to be opened from inside. */
  jammed: boolean;
}

const V = (x: number, y: number, z: number) => new Vector3(x, y, z);

function mounts(s: VehicleSpec): Partial<Record<PartName, Mount>> {
  const sh = shapeFor(s), d = sh.d, hl = s.length / 2, hw = s.width / 2, m: Partial<Record<PartName, Mount>> = {};
  if (s.front) {
    // The panels of the cab, moved to where the cab sits. What the plain model has behind it is not there.
    for (const [n, q] of Object.entries(mounts(s.front.of)) as [PartName, Mount][]) if (q.centre.z > s.front.of.bPillar && !/trunk|barn|doorR|bumperR/.test(n)) {
      const by = (v: Vector3) => v.clone().setZ(v.z + s.front!.z);
      m[n] = { ...q, a: by(q.a), b: by(q.b), latch: by(q.latch), centre: by(q.centre) };
    }
    return m;
  }
  if (s.id === 'box') for (const k of [1, -1]) {
    const x = k * 1.2, z = -hl, top = V(x, 3.85, z), low = V(x, 1.3, z);
    m[k > 0 ? 'trunk' : 'barnR'] = {
      a: k > 0 ? top : low, b: k > 0 ? low : top, latch: V(k * 0.05, 2.0, z), centre: V(k * 0.6, 2.6, z), mass: 85, limit: 3.6, area: 3.2, lockAt: 0.06, tearAt: 0.3, shock: 5200,
    };
  }
  if (s.crewless) return m;
  const bars = sh.s.id === 'pickup' ? 0.62 : s.id === 'suv' ? 0.58 : 0.5, noseZ = hl - 0.2;
  m.hood = {
    a: V(0.55, s.cowlY - 0.02, s.cowl + 0.06), b: V(-0.55, s.cowlY - 0.02, s.cowl + 0.06), latch: V(0, sh.topY(noseZ) - 0.03, noseZ),
    centre: V(0, sh.topY((s.cowl + noseZ) / 2), (s.cowl + noseZ) / 2), mass: 17, limit: 2.0, area: 1.1, lockAt: 0.15, tearAt: 0.46, shock: 1500,
  };
  const lid = d.bumperR;
  if (d.tailgate === 'none') { /* nothing opens at the back */ } else if (d.tailgate === 'boot') m.trunk = {
    a: V(-0.5, s.deckY, s.deck - 0.08), b: V(0.5, s.deckY, s.deck - 0.08), latch: V(0, lid + 0.06, -hl + 0.12), centre: V(0, s.deckY - 0.08, -hl + 0.24),
    mass: 14, limit: 1.45, area: 0.7, lockAt: 0.14, tearAt: 0.5, shock: 6000,
  };
  else if (d.tailgate === 'hatch') m.trunk = {
    a: V(-0.5, s.height - 0.09, s.roofRear - 0.05), b: V(0.5, s.height - 0.09, s.roofRear - 0.05), latch: V(0, lid + 0.06, -hl + 0.12), centre: V(0, s.beltY, -hl + 0.2),
    mass: 28, limit: 1.4, area: 1.0, lockAt: 0.14, tearAt: 0.42, shock: 7000,
  };
  else if (d.tailgate === 'drop') m.trunk = {
    a: V(0.6, lid + 0.05, -hl + 0.08), b: V(-0.6, lid + 0.05, -hl + 0.08), latch: V(0, s.deckY - 0.05, -hl + 0.08), centre: V(0, (lid + s.deckY) / 2, -hl + 0.09),
    mass: 22, limit: 1.6, area: 0.5, lockAt: 0.16, tearAt: 0.5, shock: 5000,
  };
  else for (const k of [1, -1]) {
    const x = k * (hw - 0.12), z = -hl + 0.09, top = V(x, 2.1, z - 0.02), low = V(x, 0.8, z);
    m[k > 0 ? 'trunk' : 'barnR'] = {
      a: k > 0 ? top : low, b: k > 0 ? low : top, latch: V(k * 0.05, 1.3, z), centre: V(k * 0.45, 1.4, z), mass: 26, limit: 2.6, area: 1.4,
      lockAt: 0.16, tearAt: 0.42, shock: 6000,
    };
  }
  const front = (s.doorZ ?? Math.min(s.cowl - 0.08, s.frontAxle - sh.archR - 0.035)) - 0.03;
  const door = (left: boolean, z0: number, z1: number): Mount => {
    const k = left ? 1 : -1, x = k * (hw - 0.08), y0 = (s.floorY ?? s.clearance + 0.13) + 0.09, top = V(x, s.beltY - 0.08, z0), low = V(x, y0, z0);
    return { a: left ? top : low, b: left ? low : top, latch: V(x, s.beltY - 0.15, z1), centre: V(k * (hw - 0.05), (y0 + s.beltY) / 2 + 0.08, (z0 + z1) / 2), mass: 27, limit: 1.18, area: 0.9, lockAt: 0.11, tearAt: 0.3, shock: 5000 };
  };
  m.doorFL = door(true, front, s.bPillar + 0.04); m.doorFR = door(false, front, s.bPillar + 0.04);
  if (d.doorRear !== null) { m.doorRL = door(true, s.bPillar - 0.03, d.doorRear + 0.04); m.doorRR = door(false, s.bPillar - 0.03, d.doorRear + 0.04); }
  if (s.id === 'van') m.doorRR = { ...door(false, s.bPillar - 0.03, -0.7), mass: 38, limit: 0.35 };
  for (const [n, z, y] of [['bumperF', hl - 0.3, bars], ['bumperR', -hl + 0.26, Math.min(bars, lid - 0.1)]] as const)
    m[n] = { a: V(hw - 0.22, y, z), b: V(-hw + 0.22, y, z), latch: V(-hw + 0.22, y, z), centre: V(0, y, z + Math.sign(z) * 0.18), mass: s.id === 'pickup' ? 24 : 9, limit: 0.42, area: 0.25, lockAt: 0.1, tearAt: 0.2, shock: 620 };
  for (const [n, k] of [['fenderL', 1], ['fenderR', -1]] as const) {
    const x = k * (hw - 0.06), y = s.cowlY - 0.12;
    m[n] = { a: V(x, y, front + 0.1), b: V(x, y - 0.1, s.frontAxle + 0.45), latch: V(x, y - 0.1, s.frontAxle + 0.45), centre: V(x, y - 0.05, s.frontAxle), mass: 7, limit: 0, area: 0.3, lockAt: 9, tearAt: 0.34, shock: 1e9 };
  }
  for (const [n, k] of [['mirrorL', 1], ['mirrorR', -1]] as const) {
    const y = sh.belt(front) + 0.07, z = front - 0.08, x = k * (sh.halfAt(y - 0.02, z) + 0.02);
    m[n] = { a: V(x, y, z), b: V(x, y, z + k), latch: V(x + k * 0.1, y, z), centre: V(x + k * 0.1, y, z), mass: 1.3, limit: 1.5, area: 0.03, lockAt: 9, tearAt: 9, shock: 160 };
  }
  for (const n of d.lacks ?? []) delete m[n as PartName];
  return m;
}
const cache = new Map<string, Partial<Record<PartName, Mount>>>();

export function makeParts(s: VehicleSpec): Part[] {
  let m = cache.get(s.id);
  if (!m) cache.set(s.id, (m = mounts(s)));
  return PARTS.map((name) => ({ name, mount: m[name] ?? null, state: 'fixed', pivot: new Vector3(), axis: new Vector3(1, 0, 0), angle: 0, rate: 0, buckle: 0, grit: 1, drag: 0, jammed: false }));
}

const P = new Vector3(), Q = new Vector3(), R = new Vector3(), T = new Vector3(), W = new Vector3();

/** Finds where the bent frame has carried the hinge. */
export function placeHinge(v: Vehicle, p: Part): void {
  const m = p.mount!;
  deform(v, m.a.x, m.a.y, m.a.z, p.pivot);
  if (p.name === 'bumperF' || p.name === 'bumperR') {
    // Hangs from one end; `drag` counts from the moment the other let go, and grit picks the end.
    if (p.grit < 1) { deform(v, m.b.x, m.b.y, m.b.z, p.pivot); p.axis.setFromMatrixColumn(v.matrix, 2).negate(); } else p.axis.setFromMatrixColumn(v.matrix, 2);
    return;
  }
  deform(v, m.b.x, m.b.y, m.b.z, p.axis).sub(p.pivot).normalize();
}

/** Position of the panel's centre of mass now. */
export function partCentre(v: Vehicle, p: Part, out: Vector3): Vector3 {
  const c = p.mount!.centre;
  deform(v, c.x, c.y, c.z, out);
  return p.angle ? out.sub(p.pivot).applyAxisAngle(p.axis, p.angle).add(p.pivot) : out;
}

/** Swings an open panel by gravity, wind and the car's own lurching. Returns true when it hits its stop hard enough to tear. */
export function swing(v: Vehicle, p: Part, dt: number): boolean {
  const m = p.mount!, n = Math.max(1, Math.ceil(dt * 240)), h = dt / n;
  placeHinge(v, p);
  deform(v, m.centre.x, m.centre.y, m.centre.z, R).sub(p.pivot);
  const len = Math.max(0.15, R.length()), I = m.mass * len * len * 1.35;
  T.set(-v.accel.x, -9.81 - v.accel.y, -v.accel.z).clampLength(0, 300);
  let torn = false;
  for (let i = 0; i < n; i++) {
    Q.copy(R).applyAxisAngle(p.axis, p.angle);
    P.crossVectors(p.axis, Q).normalize(); // the way the panel moves when it opens
    W.copy(v.velocity).negate().addScaledVector(P, -p.rate * len);
    const push = 0.6 * 1.2 * m.area * W.dot(P) * Math.abs(W.dot(P));
    p.rate += ((T.dot(P) * m.mass + push) * len * h) / I;
    p.rate *= 1 - 1.4 * h;
    p.rate = Math.max(-30, Math.min(30, p.rate));
    p.angle += p.rate * h;
    if (p.angle < 0) { p.angle = 0; p.rate = Math.abs(p.rate) * 0.25; }
    if (p.angle > m.limit) { if (p.rate > 11 * p.grit) torn = true; p.angle = m.limit; p.rate = -Math.abs(p.rate) * 0.3; }
  }
  return torn;
}

/** How much the frame has pulled hinge and lock apart or together, as a share of their distance. Negative is squeezed. */
export function strain(v: Vehicle, m: Mount): number {
  let worst = 0;
  deform(v, m.latch.x, m.latch.y, m.latch.z, P);
  for (const e of [m.a, m.b]) {
    const l0 = e.distanceTo(m.latch);
    if (l0 < 0.05) continue;
    const s = deform(v, e.x, e.y, e.z, Q).distanceTo(P) / l0 - 1;
    if (Math.abs(s) > Math.abs(worst)) worst = s;
  }
  return worst;
}

/** How high a bonnet of this length stands when squeezed by a share of it. */
export function tent(v: Vehicle, m: Mount, squeeze: number): number {
  const c = Math.max(0, squeeze), l = v.spec.length / 2 - 0.25 - v.spec.cowl;
  void m;
  return Math.min(0.42, 0.42 * l * Math.sqrt(Math.max(0, 1 - (1 - c) ** 2)));
}
