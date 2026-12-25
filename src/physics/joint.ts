import type { SoftBody } from './softbody';

/** A spot that moves with a body: a mix of a few of its nodes. The weights add up to 1. */
export interface Anchor { body: SoftBody; nodes: number[]; weights: number[] }

/** Holds two spots together: a trailer hitch, or a strap over a load. */
export interface Joint {
  a: Anchor; b: Anchor;
  /** Most it can hold, N. Past that it gives, and once the spots are `slack` metres apart it is broken. */
  most: number; slack: number;
  /** Two nodes of `a`. If given, only movement along the line between them is held. */
  along?: [number, number];
  /** The two bodies are one piece while it holds, and never collide. */
  fixed: boolean;
  onBreak?: () => void;
}

/** How fast old error is eased out, m/s. Taken out at once it would turn into speed. */
const RECOVERY = 0.6;

/** The spot that lies at (x, y, z) of the rest pose, held by these nodes. Exact for any way of moving, turning or stretching. */
export function anchor(body: SoftBody, nodes: number[], x: number, y: number, z: number): Anchor {
  const { rest } = body, n = nodes.length, c = [0, 0, 0], S = [0, 0, 0, 0, 0, 0];
  for (const q of nodes) for (let a = 0; a < 3; a++) c[a] += rest[q * 3 + a] / n;
  for (const q of nodes) {
    const X = rest[q * 3] - c[0], Y = rest[q * 3 + 1] - c[1], Z = rest[q * 3 + 2] - c[2];
    S[0] += X * X; S[1] += Y * Y; S[2] += Z * Z; S[3] += X * Y; S[4] += X * Z; S[5] += Y * Z;
  }
  const [xx, yy, zz, xy, xz, yz] = S, A = yy * zz - yz * yz, B = xz * yz - xy * zz, C = xy * yz - xz * yy, det = xx * A + xy * B + xz * C;
  const X = x - c[0], Y = y - c[1], Z = z - c[2];
  const u = (A * X + B * Y + C * Z) / det, v = (B * X + (xx * zz - xz * xz) * Y + (xy * xz - xx * yz) * Z) / det, w = (C * X + (xy * xz - xx * yz) * Y + (xx * yy - xy * xy) * Z) / det;
  return { body, nodes, weights: nodes.map((q) => 1 / n + u * (rest[q * 3] - c[0]) + v * (rest[q * 3 + 1] - c[1]) + w * (rest[q * 3 + 2] - c[2])) };
}

const D = [0, 0, 0], E = [0, 0, 0];

/** How far apart the two spots are, into E, and how much of that is new in this substep, into D. */
function read(j: Joint): void {
  D[0] = D[1] = D[2] = E[0] = E[1] = E[2] = 0;
  for (const [{ body, nodes, weights }, s] of [[j.a, 1], [j.b, -1]] as const) {
    const { x, xp } = body;
    for (let i = 0; i < nodes.length; i++) for (let k = nodes[i] * 3, a = 0, w = weights[i] * s; a < 3; a++) { E[a] += x[k + a] * w; D[a] += (x[k + a] - xp[k + a]) * w; }
  }
}

const within = (v: number[], most: number) => { const l = Math.hypot(v[0], v[1], v[2]); return l > most ? most / l : 1; };

/** Keeps the two spots moving as one for a substep of `h` seconds. `ease` also closes the gap between them a little. */
export function holdJoint(j: Joint, h: number, ease: boolean): void {
  let W = 0;
  for (const { body, nodes, weights } of [j.a, j.b]) for (let i = 0; i < nodes.length; i++) W += weights[i] * weights[i] * body.invMass[nodes[i]];
  read(j);
  if (j.along) {
    const { x } = j.a.body, [p, q] = [j.along[0] * 3, j.along[1] * 3], n = [x[q] - x[p], x[q + 1] - x[p + 1], x[q + 2] - x[p + 2]], l2 = n[0] * n[0] + n[1] * n[1] + n[2] * n[2];
    for (const v of [D, E]) { const f = (v[0] * n[0] + v[1] * n[1] + v[2] * n[2]) / l2; v[0] = n[0] * f; v[1] = n[1] * f; v[2] = n[2] * f; }
  }
  // While it gives way there is no pulling it back together: that would only tear at the bodies.
  const held = within(D, j.most * h * h * W), f = held / W, g = ease && held === 1 ? within(E, RECOVERY * h) / W : 0;
  for (const [{ body, nodes, weights }, s] of [[j.a, -1], [j.b, 1]] as const) {
    const { x, xp, invMass } = body;
    for (let i = 0; i < nodes.length; i++) for (let k = nodes[i] * 3, a = 0, w = weights[i] * invMass[nodes[i]] * s; a < 3; a++) {
      const old = E[a] * g * w;
      x[k + a] += D[a] * f * w + old; xp[k + a] += old;
    }
  }
}

/** Metres between the two spots. For a joint that holds one direction only, always 0: it never breaks by itself. */
export function apart(j: Joint): number { if (j.along) return 0; read(j); return Math.hypot(E[0], E[1], E[2]); }
