/**
 * The clearing where his house stands, beside the road that crosses the highway, a minute by bike from the bridge.
 * Level with that road. The woods, the ground and the grass read it, and `src/home` builds on it.
 */
export const YARD = { x0: -102, x1: -74, z0: -29, z1: -3, y: 6.64 };
/** Outline of the house, and of the path from the road to its door. Nothing grows there. */
export const HOUSE = { x0: -94, x1: -82, z0: -23.5, z1: -15, door: -88, porch: 1.9 };
export const PATH = { x0: -88.7, x1: -87.3, z0: -13, z1: -3 };
/** Metres over which the clearing runs out into the woods around it. */
const EDGE = 4;

/** 1 inside the clearing, falling to 0 outside. */
export function inYard(x: number, z: number): number {
  const d = Math.max(YARD.x0 - x, x - YARD.x1, YARD.z0 - z, z - YARD.z1, 0);
  const t = Math.max(0, 1 - d / EDGE);
  return t * t * (3 - 2 * t);
}

const f = (n: number) => n.toFixed(2);
/** The same in a shader, and whether a spot is built over. */
export const YARD_GLSL = /* glsl */ `
float hhYard(vec2 q) { vec2 d = max(vec2(${f(YARD.x0)}, ${f(YARD.z0)}) - q, q - vec2(${f(YARD.x1)}, ${f(YARD.z1)})); float t = clamp(1. - max(0., max(d.x, d.y)) / ${f(EDGE)}, 0., 1.); return t * t * (3. - 2. * t); }
float hhBuilt(vec2 q) {
  vec4 h = vec4(${f(HOUSE.x0)}, ${f(HOUSE.z0)}, ${f(HOUSE.x1)}, ${f(HOUSE.z1)}), w = vec4(${f(PATH.x0)}, ${f(PATH.z0 - 2)}, ${f(PATH.x1)}, ${f(PATH.z1 + 1)});
  return max(step(h.x, q.x) * step(q.x, h.z) * step(h.y, q.y) * step(q.y, h.w), step(w.x, q.x) * step(q.x, w.z) * step(w.y, q.y) * step(q.y, w.w));
}`;
