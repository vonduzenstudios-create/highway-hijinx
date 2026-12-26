import { SoftBody, untangle, type BeamDef } from '../physics/softbody';
import { shapeFor } from './shape';
import type { VehicleSpec } from './spec';

/** Nodes sit this far inside the visible surface, and their spheres reach out to it. */
export const INSET = 0.2;
export const NX = 4;
export const NY = 3;

/**
 * The frame of a car: a grid of nodes fitted to its shape. Index = i + NX * (j + NY * k), with
 * i from right to left, j from floor to roof, k from tail to nose.
 */
export interface Lattice {
  nz: number;
  stations: number[];
  rest: Float64Array;
  mass: Float64Array;
  radius: Float64Array;
  beams: BeamDef[];
  skin: number[];
  /** Per skin triangle: 1 for the plastic in front of and around the front wheels. */
  flimsy: number[];
  /** Eight strong floor nodes used to read the car's position and rotation. */
  frameNodes: number[];
}

export const nodeIndex = (i: number, j: number, k: number) => i + NX * (j + NY * k);

/** Strength of the first half metre at each end, relative to the structure behind it. */
const TIP = 0.4;
/**
 * Roof and bonnet against the frame below them. A roof holds about four times the weight of its car before it comes
 * down onto people, which a piano from a bridge goes far beyond. A bonnet is a lid of thin sheet: only the engine stops things.
 */
const ROOF = 0.5, LID = 0.6;
/** Most cross sections a frame may have. */
const MOST = 18;

const cache = new Map<string, Lattice>();

export function latticeFor(s: VehicleSpec): Lattice {
  let l = cache.get(s.id);
  if (!l) cache.set(s.id, (l = build(s)));
  return l;
}

function build(s: VehicleSpec): Lattice {
  const shape = shapeFor(s);
  const z0 = -s.length / 2 + INSET, z1 = s.length / 2 - INSET;
  // As many cross sections as a row of the node texture has room for, at most. Trailers are light: with too many nodes each of
  // them would weigh so little that a pull on the hitch shakes the frame to pieces.
  const nz = Math.min(MOST, Math.round((z1 - z0) / (s.crewless ? 0.8 : 0.48)) + 1);
  const stations = Array.from({ length: nz }, (_, k) => z0 + ((z1 - z0) * k) / (nz - 1));
  // Move the closest stations onto the corners of the silhouette so the roof keeps its shape.
  for (const c of [s.cowl, s.roofFront, s.roofRear, s.deck]) {
    let best = 1;
    for (let k = 1; k < nz - 1; k++) if (Math.abs(stations[k] - c) < Math.abs(stations[best] - c)) best = k;
    if (Math.abs(stations[best] - c) < 0.2) stations[best] = c;
  }
  const n = NX * NY * nz;
  const rest = new Float64Array(n * 3), mass = new Float64Array(n), radius = new Float64Array(n).fill(INSET);
  const cabin = (z: number) => z <= s.cowl + 0.05 && z >= Math.min(s.roofRear, s.sideGlassEnd) - 0.1;
  const levelShare = [0.46, 0.38, 0.16];
  let sum = 0;
  for (let k = 0; k < nz; k++) {
    const z = stations[k], yLo = shape.floor(z) + INSET, yHi = Math.max(shape.topY(z) - INSET, yLo + 0.2);
    const yMid = Math.min((yLo + yHi) / 2, s.beltY - 0.12);
    [yLo, yMid, yHi].forEach((y, j) => {
      const w = Math.max(0.3, shape.halfAt(y, z) - INSET);
      for (let i = 0; i < NX; i++) {
        const q = nodeIndex(i, j, k);
        rest[q * 3] = w * (-1 + (2 * i) / (NX - 1));
        rest[q * 3 + 1] = y;
        rest[q * 3 + 2] = z;
        let m = levelShare[j];
        // Engine block: heavy, low, between the front wheels.
        if (!s.crewless && Math.abs(z - (s.rearEngine ? s.rearAxle - 1.6 : s.frontAxle)) < 0.5 && j < 2 && (i === 1 || i === 2)) m += 0.75;
        mass[q] = m;
        sum += m;
      }
    });
  }
  for (let q = 0; q < n; q++) mass[q] *= s.mass / sum;

  const beams: BeamDef[] = [];
  const scale = (s.mass / 1480) * s.stiffness;
  const add = (a: [number, number, number], b: [number, number, number], base: number) => {
    const qa = nodeIndex(...a), qb = nodeIndex(...b);
    const z = (rest[qa * 3 + 2] + rest[qb * 3 + 2]) / 2;
    const inCabin = cabin(z), upper = a[1] + b[1] >= 3;
    let f = inCabin ? 3.4 : Math.abs(z - s.frontAxle) < 0.35 ? 1.5 : 1;
    // Above the belt a car is mostly glass and thin pillars.
    if (inCabin && upper) f = ROOF;
    // Bumper cover, grille and lamps give way first; the rails behind them take the real loads.
    const tip = Math.min(a[2], b[2]) >= nz - 2 || (Math.max(a[2], b[2]) <= 1 && !(s.truck && s.hitch));
    if (!inCabin) f *= tip ? TIP : 1.3;
    if (!inCabin && z > s.cowl && upper) f *= LID;
    const inner = (i: number) => i > 0 && i < NX - 1;
    if (inCabin && a[1] !== b[1] && upper && (inner(a[0]) || inner(b[0]))) f = 0.12;
    beams.push({ a: qa, b: qb, yield: base * f * scale });
  };
  for (let k = 0; k < nz; k++) for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
    const X = i + 1 < NX, Y = j + 1 < NY, Z = k + 1 < nz;
    if (X) add([i, j, k], [i + 1, j, k], 11000);
    if (Y) add([i, j, k], [i, j + 1, k], 9000);
    if (Z) add([i, j, k], [i, j, k + 1], 15000);
    if (X && Y) { add([i, j, k], [i + 1, j + 1, k], 4000); add([i + 1, j, k], [i, j + 1, k], 4000); }
    if (Y && Z) { add([i, j, k], [i, j + 1, k + 1], 5000); add([i, j + 1, k], [i, j, k + 1], 5000); }
    if (X && Z) { add([i, j, k], [i + 1, j, k + 1], 5000); add([i + 1, j, k], [i, j, k + 1], 5000); }
    if (X && Y && Z) {
      add([i, j, k], [i + 1, j + 1, k + 1], 2500); add([i + 1, j, k], [i, j + 1, k + 1], 2500);
      add([i, j + 1, k], [i + 1, j, k + 1], 2500); add([i + 1, j + 1, k], [i, j, k + 1], 2500);
    }
  }

  const skin: number[] = [];
  const quad = (a: number, b: number, c: number, d: number, nx: number, ny: number, nz_: number) => {
    const p = (q: number) => [rest[q * 3], rest[q * 3 + 1], rest[q * 3 + 2]];
    const [A, B, C] = [p(a), p(b), p(c)];
    const u = B.map((v, i) => v - A[i]), w = C.map((v, i) => v - A[i]);
    const dot = (u[1] * w[2] - u[2] * w[1]) * nx + (u[2] * w[0] - u[0] * w[2]) * ny + (u[0] * w[1] - u[1] * w[0]) * nz_;
    if (dot > 0) skin.push(a, b, c, a, c, d); else skin.push(a, c, b, a, d, c);
  };
  for (let k = 0; k + 1 < nz; k++) {
    for (let i = 0; i + 1 < NX; i++) for (const [j, ny] of [[0, -1], [NY - 1, 1]])
      quad(nodeIndex(i, j, k), nodeIndex(i + 1, j, k), nodeIndex(i + 1, j, k + 1), nodeIndex(i, j, k + 1), 0, ny, 0);
    for (let j = 0; j + 1 < NY; j++) for (const [i, nx] of [[0, -1], [NX - 1, 1]])
      quad(nodeIndex(i, j, k), nodeIndex(i, j + 1, k), nodeIndex(i, j + 1, k + 1), nodeIndex(i, j, k + 1), nx, 0, 0);
  }
  for (let j = 0; j + 1 < NY; j++) for (let i = 0; i + 1 < NX; i++) for (const [k, dir] of [[0, -1], [nz - 1, 1]])
    quad(nodeIndex(i, j, k), nodeIndex(i + 1, j, k), nodeIndex(i + 1, j + 1, k), nodeIndex(i, j + 1, k), 0, 0, dir);

  const near = (z: number) => stations.reduce((b, v, k) => (Math.abs(v - z) < Math.abs(stations[b] - z) ? k : b), 0);
  const kf = near(Math.min(s.cowl - 0.2, s.frontAxle - 0.7)), kr = near(s.rearAxle + 0.55);
  const frameNodes = [kf, kr].flatMap((k) => [0, 1].flatMap((j) => [nodeIndex(0, j, k), nodeIndex(NX - 1, j, k)]));
  const flimsy = Array.from({ length: skin.length / 3 }, (_, t) => +(!s.crewless && [0, 1, 2].every((c) => {
    const q = skin[t * 3 + c], i = q % NX;
    return rest[q * 3 + 2] > s.frontAxle - 0.75 && (Math.floor(q / NX) % NY < 2 || rest[q * 3 + 1] < 0.62) && (i < 2 ? skin[t * 3] % NX < 2 : skin[t * 3] % NX > 1);
  })));
  return { nz, stations, rest, mass, radius, beams: untangle(beams), skin, flimsy, frameNodes };
}

/** Grid coordinates (i, j, k as fractions) of a point in the car's rest frame. May run past the edges. */
export function latticeCoords(l: Lattice, x: number, y: number, z: number, out: number[] = [0, 0, 0]): number[] {
  const S = l.stations;
  let k = 0;
  while (k < l.nz - 2 && z > S[k + 1]) k++;
  const fk = Math.max(-0.5, Math.min(1.5, (z - S[k]) / (S[k + 1] - S[k])));
  const at = (i: number, j: number, c: number) => {
    const a = l.rest[nodeIndex(i, j, k) * 3 + c], b = l.rest[nodeIndex(i, j, k + 1) * 3 + c];
    return a + (b - a) * fk;
  };
  const y0 = at(0, 0, 1), y1 = at(0, 1, 1), y2 = at(0, 2, 1);
  const j = y < y1 ? 0 : 1;
  const fj = Math.max(-0.8, Math.min(1.8, j ? (y - y1) / (y2 - y1) : (y - y0) / (y1 - y0)));
  const w = at(NX - 1, j, 0) + (at(NX - 1, j + 1, 0) - at(NX - 1, j, 0)) * Math.max(0, Math.min(1, fj));
  const fi = Math.max(-0.5, Math.min(NX - 0.5, ((x / w + 1) / 2) * (NX - 1)));
  out[0] = fi; out[1] = j + fj; out[2] = k + fk;
  return out;
}

export function buildVehicleBody(s: VehicleSpec, owner: unknown): SoftBody {
  const l = latticeFor(s);
  return new SoftBody({
    kind: 'vehicle', rest: l.rest, mass: l.mass, radius: l.radius, beams: l.beams,
    skin: l.skin, flimsy: l.flimsy, skinThickness: INSET, friction: 0.35, restitution: 0.03, owner, broad: !!s.axles,
  });
}
