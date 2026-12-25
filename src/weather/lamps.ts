import { DataTexture, FloatType, NearestFilter, RGBAFormat, Vector3 } from 'three';
import { strobe } from '../vehicles/policeCar';
import type { VehicleSpec } from '../vehicles/spec';
import type { Vehicle } from '../vehicles/vehicle';
import { AIR, air } from './air';
import { LAMP_ROW, MOST, NEAR_CARS, SLICE, SLICES } from './lampGlsl';

const ROWS = SLICES * 2;
/** Metres a low beam, and a tail lamp, is followed. */
const REACH = 72, GLOW = 11;
/** Strength of one head lamp, a pair of tail lamps, the brakes, and the light bar. */
export const HEAD = 170, TAIL = 0.28, BRAKES = 1.3, BAR = 9;

/** Where a model's lamps are: height and distance from the middle, front and rear. */
export const headAt = (s: VehicleSpec): [number, number] => [s.noseY - 0.13, s.length / 2 - 0.02];
export const tailAt = (s: VehicleSpec): [number, number] => [s.tailY - 0.12, -s.length / 2];
/** Do its lamps still burn? A wreck goes dark. */
export const lit = (v: Vehicle): boolean => v.damage <= 0.75 && v.soot <= 0.3;
const works = (v: Vehicle, i: number): number => (!((v.spec.lamps ?? 15) & (1 << i)) || v.brokenLamps & (1 << i) ? 0 : 1);

/** A lamp that shines all round and hangs on nothing the traffic knows. `power` is about that of a tail lamp at 1. */
export interface Bulb { at: Vector3; color: [number, number, number]; power: number }

const P = new Vector3(), F = new Vector3(), L = new Vector3();

/**
 * Tells the shaders which lamps shine where. Each slice of road keeps the few that matter most there and the cars that
 * stand on it, in one small texture, so a pixel looks at three to six lamps however many cars there are.
 */
export class Lamps {
  private data = new Float32Array(ROWS * LAMP_ROW * 4);
  readonly texture = new DataTexture(this.data, LAMP_ROW, ROWS, RGBAFormat, FloatType);
  private used = new Uint8Array(ROWS); private cars = new Uint8Array(ROWS);
  private worth = new Float32Array(ROWS * MOST);
  private from = 0;
  /** Whatever else burns, dark by day. */
  bulbs: readonly Bulb[] = [];
  private one = new Float32Array(16);

  constructor() {
    this.texture.minFilter = this.texture.magFilter = NearestFilter; this.texture.needsUpdate = true;
    // Three hands every material a copy of its textures. This one has to stay the same one for all.
    this.texture.clone = () => this.texture;
  }

  /** Call once a frame, when everything is where it will be drawn. */
  update(cars: readonly Vehicle[], eye: Vector3, time: number): void {
    if (!air[AIR.beams] && !air[AIR.street] && !air[AIR.under]) return;
    this.from = air[AIR.from] = Math.round(eye.z / SLICE - SLICES / 2) * SLICE;
    this.data.fill(0); this.used.fill(0); this.cars.fill(0);
    for (const v of cars) {
      if (v.slot < 0 || Math.abs(v.position.z - eye.z) > (SLICE * SLICES) / 2 + REACH) continue;
      this.stands(v);
      if (air[AIR.beams] && lit(v)) this.shines(v, cars, time);
    }
    if (air[AIR.beams]) for (const { at, color, power } of this.bulbs) {
      this.one.set([at.x, at.y, at.z, -2, 0, 1, 0, power * air[AIR.beams], ...color, 0, 0, 0, 0, 0]);
      this.spread(at, 0, 26, (d) => power / (4 + d * d));
    }
    this.texture.needsUpdate = true;
  }

  private shines(v: Vehicle, cars: readonly Vehicle[], time: number): void {
    const s = v.spec, q = this.one, k = air[AIR.beams], e = v.matrix.elements;
    L.set(e[0], e[1], e[2]); F.set(e[8], e[9], e[10]);
    const left = works(v, 0), right = works(v, 1), rear = works(v, 2) + works(v, 3);
    if (left + right) {
      const [y, z] = headAt(s); v.toWorld(0, y, z, P);
      // The first car in the way, as the lamp sees it: how far, where, how wide.
      let far = 999, at = 0, wide = 0;
      for (const o of cars) {
        if (o === v || o.slot < 0) continue;
        const dx = o.position.x - P.x, dz = o.position.z - P.z, ahead = dx * F.x + dz * F.z - o.spec.length / 2;
        if (ahead < 0.2 || ahead > Math.min(far, REACH)) continue;
        const side = dx * L.x + dz * L.z;
        if (Math.abs(side) < o.spec.width / 2 + 0.7) { far = ahead; at = side / (ahead + 0.5); wide = o.spec.width / 2 / (ahead + 0.5); }
      }
      q.set([P.x, P.y, P.z, 1, F.x, F.y, F.z, right * HEAD * k, L.x, L.y, L.z, left * HEAD * k, far, at, wide, 0]);
      this.spread(P, F.z, REACH, (d) => (left + right) / (12 + d * d * 0.05));
    }
    if (rear) {
      const [y, z] = tailAt(s); v.toWorld(0, y, z, P);
      q.set([P.x, P.y, P.z, -1, -F.x, -F.y, -F.z, 1, 1, 0.03, 0.02, 0, 0, 0, 0, 0]);
      q[7] = rear * 0.5 * k * (TAIL + (v.controls.brake > 0.05 ? BRAKES : 0));
      this.spread(P, -F.z, GLOW, (d) => q[7] / (4 + d * d));
    }
    if (v.police?.lights) {
      const red = strobe(time, v.slot, 0), blue = strobe(time, v.slot, 1);
      v.toWorld(0, s.height + 0.12, -0.2, P);
      q.set([P.x, P.y, P.z, -2, 0, 1, 0, BAR * k, red + 0.03 * blue, 0.03 * red + 0.12 * blue, 0.03 * red + blue, 0, 0, 0, 0, 0]);
      this.spread(P, 0, 26, (d) => 1.5 / (4 + d * d));
    }
  }

  /** Enters the lamp in `one` into every slice it reaches: forward along `way`, or both ways when that is 0. */
  private spread(p: Vector3, way: number, reach: number, worth: (d: number) => number): void {
    const half = p.x > 0 ? 1 : 0, a = way > 0.35 ? p.z - 1 : p.z - reach, b = way < -0.35 ? p.z + 1 : p.z + reach;
    const i0 = Math.max(0, Math.floor((a - this.from) / SLICE)), i1 = Math.min(SLICES - 1, Math.floor((b - this.from) / SLICE));
    for (let i = i0; i <= i1; i++) {
      const row = i * 2 + half, w = worth(Math.abs(this.from + (i + 0.5) * SLICE - p.z));
      let at = this.used[row];
      if (at < MOST) this.used[row]++;
      else if (w <= this.worth[row * MOST + --at]) continue;
      // Kept in order, brightest first, so weak chips can stop early.
      for (; at > 0 && this.worth[row * MOST + at - 1] < w; at--) {
        this.worth[row * MOST + at] = this.worth[row * MOST + at - 1];
        const o = (row * LAMP_ROW + at * 4) * 4; this.data.copyWithin(o, o - 16, o);
      }
      this.worth[row * MOST + at] = w;
      this.data.set(this.one, (row * LAMP_ROW + at * 4) * 4);
    }
  }

  /** The dark place under a car. */
  private stands(v: Vehicle): void {
    const s = v.spec, reach = s.length / 2 + 0.6, half = v.position.x > 0 ? 1 : 0, e = v.matrix.elements, n = Math.hypot(e[8], e[10]) || 1;
    const i0 = Math.max(0, Math.floor((v.position.z - reach - this.from) / SLICE)), i1 = Math.min(SLICES - 1, Math.floor((v.position.z + reach - this.from) / SLICE));
    for (let i = i0; i <= i1; i++) {
      const row = i * 2 + half;
      if (this.cars[row] >= NEAR_CARS) continue;
      const o = (row * LAMP_ROW + MOST * 4 + this.cars[row]++ * 2) * 4;
      // On its side or in the air it covers less.
      const flat = Math.max(0, Math.abs(e[5])) * Math.max(0, 1 - Math.max(0, v.position.y - 0.1) / 1.5);
      this.data.set([v.position.x, v.position.z, e[8] / n, e[10] / n, s.width / 2, s.length / 2, s.height, flat], o);
    }
  }
}
