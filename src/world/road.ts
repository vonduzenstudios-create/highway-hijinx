import { inYard, YARD } from './yard';
import type { Weather } from '../core/weather';
import { slippery } from '../physics/footing';
import type { GroundSample, PhysicsWorld, StaticBox } from '../physics/world';

/**
 * The layout everyone agrees on. The highway runs along z through the origin; the bridge crosses
 * it along x. Cars with dir +1 drive toward +z on the x < 0 side, dir -1 the other way.
 */
export const LANE_WIDTH = 3.7;
export const LANES = 3;
export const INNER_EDGE = 1.6;
export const OUTER_EDGE = INNER_EDGE + LANES * LANE_WIDTH;
export const SHOULDER = 3;
/** Middle of the hard shoulder. */
export const SHOULDER_X = OUTER_EDGE + SHOULDER / 2 + 0.15;
export const RAIL_X = OUTER_EDGE + SHOULDER + 0.35;

export const BRIDGE = { under: 5.5, deck: 6.7, halfWidth: 5, parapet: 1.02, reach: 34 };

/**
 * The scenery repeats along the road after this many metres, thirty lamp posts, so a drive can go on for ever.
 * Anything that varies along z must fit: use `wave(n)` for a sine with n waves in it, and `wrap` for things near the bridge.
 */
export const PERIOD = 1740;
export const wave = (n: number) => (2 * Math.PI * n) / PERIOD;
/** Metres past the nearest bridge. The first one stands at 0. */
export const wrap = (z: number) => z - PERIOD * Math.round(z / PERIOD);

/** Cars exist between these z values, unless traffic follows a drive. */
export const ROAD_START = -330;
export const ROAD_END = 220;

/** Lane 0 is the fast lane by the median. */
export const laneX = (lane: number, dir: 1 | -1) => -dir * (INNER_EDGE + (lane + 0.5) * LANE_WIDTH);

/** Verge rises away from the road into a shallow cutting. */
export function groundHeight(x: number, z: number): number {
  const d = Math.abs(x) - (RAIL_X + 1);
  if (d <= 0) return 0;
  const bank = 5.6 * (1 - Math.exp(-(d * d) / 160));
  const hills = bank + (d > 12 ? Math.sin(x * 0.05 + 1) * Math.cos(z * wave(9)) * Math.min(1, (d - 12) / 30) * 1.2 : 0);
  // Embankment that carries the cross road up to the bridge.
  const up = Math.min(1, Math.max(0, (Math.abs(x) - 21) / 12)), off = Math.max(0, Math.abs(wrap(z)) - BRIDGE.halfWidth - 1);
  const y = Math.max(hills, (BRIDGE.deck - 0.06) * up * up * (3 - 2 * up) * Math.exp(-(off * off) / 60));
  return x < -68 ? y + (YARD.y - y) * inYard(x, wrap(z)) : y; // level where his house stands
}

export function sampleGround(x: number, z: number, out: GroundSample): void {
  const grass = Math.abs(x) > RAIL_X + 0.4;
  out.height = grass ? groundHeight(x, z) : 0;
  out.friction = grass ? 0.55 : 0.7;
  out.material = grass ? 'grass' : 'asphalt';
}

/** Barriers, piers and the bridge itself, as far as physics is concerned. Returns what belongs to the bridge, for `moveBridge`. Things slide further in bad `weather`. */
export function addStatics(w: PhysicsWorld, weather?: Readonly<Weather>): StaticBox[] {
  w.ground = weather ? (x, z, out) => { sampleGround(x, z, out); if (weather.wet || weather.cover) out.friction *= slippery(weather, x); } : sampleGround;
  w.flat = RAIL_X;
  const Z = 1e6;
  w.statics.push({ min: [-0.3, 0, -Z], max: [0.3, 0.95, Z], friction: 0.45, material: 'concrete' });
  for (const s of [-1, 1]) w.statics.push({ min: [s * RAIL_X - 0.12, 0.3, -Z], max: [s * RAIL_X + 0.12, 0.8, Z], friction: 0.25, material: 'steel' });
  const bridge: StaticBox[] = [];
  for (const s of [-1, 1]) {
    bridge.push({ min: [s * (RAIL_X + 2.6) - 0.6, 0, -4], max: [s * (RAIL_X + 2.6) + 0.6, BRIDGE.under, 4], friction: 0.6, material: 'concrete' });
    bridge.push({
      min: [-BRIDGE.reach, BRIDGE.deck, s * BRIDGE.halfWidth - 0.15], max: [BRIDGE.reach, BRIDGE.deck + BRIDGE.parapet, s * BRIDGE.halfWidth + 0.15],
      friction: 0.6, material: 'concrete',
    });
  }
  bridge.push({ min: [-0.38, 0, -3.5], max: [0.38, BRIDGE.under, 3.5], friction: 0.6, material: 'concrete' });
  bridge.push({
    min: [-BRIDGE.reach, BRIDGE.under, -BRIDGE.halfWidth - 0.15], max: [BRIDGE.reach, BRIDGE.deck, BRIDGE.halfWidth + 0.15],
    friction: 0.6, material: 'concrete',
  });
  w.statics.push(...bridge);
  return bridge;
}

/** Puts the solid parts of the bridge `by` metres further along. */
export function moveBridge(boxes: readonly StaticBox[], by: number): void {
  for (const b of boxes) for (const end of [b.min, b.max]) end[2] += by;
}
