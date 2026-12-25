/** Something under the blanket: a rounded bar between two points, in metres on the floor plan of the room, at a height. */
export interface Lump { a: readonly [number, number, number]; b: readonly [number, number, number]; r: number }

/** The blanket: from the foot of the bed at `x0`, `wide` metres across, over a mattress whose edges are at `z0` and `z1`. */
export const SHEET = { x0: 1.06, z0: -1.83, z1: -0.375, y: 0.485, drop: 0.3 };
const NX = 46, NZ = 56;

const clamp = (t: number) => Math.max(0, Math.min(1, t));
let same: { idx: number[]; uv: Float32Array } | null = null;

/** Height of cloth lying over a mattress and whoever is in it. It hangs between high places instead of following every hollow. */
export function clothHeight(x: number, z: number, lumps: readonly Lump[], ruffle: number): number {
  let h = SHEET.y + 0.006 * Math.sin(x * 17 + z * 9) + 0.005 * Math.sin(z * 31 - x * 12) + (0.012 + ruffle) * Math.max(0, Math.sin(x * 7.3 + Math.sin(z * 5) * 1.7)) ** 3;
  for (const { a, b, r } of lumps) {
    const dx = b[0] - a[0], dz = b[2] - a[2], t = clamp(((x - a[0]) * dx + (z - a[2]) * dz) / (dx * dx + dz * dz || 1));
    const d = Math.hypot(x - a[0] - dx * t, z - a[2] - dz * t), top = a[1] + (b[1] - a[1]) * t + r + 0.02;
    // Round over the bar, then a straight fall that eases onto the mattress.
    const y = d < r * 0.75 ? top - r + Math.sqrt(Math.max(0, r * r - d * d)) : top - 0.34 * r - (d - r * 0.75) * 1.15;
    const k = 0.05, m = clamp(0.5 + (0.5 * (y - h)) / k);
    h = h + (y - h) * m + k * m * (1 - m);
  }
  return h;
}

/** The blanket as a grid of points. `top` is how far along x it reaches. */
export function drape(lumps: readonly Lump[], top: number, ruffle = 0): { pos: Float32Array; idx: number[]; uv: Float32Array } {
  const pos = new Float32Array((NX + 1) * (NZ + 1) * 3), { x0, z0, z1, drop } = SHEET, side = drop + 0.02, wide = z1 - z0 + 2 * side;
  let n = 0;
  for (let i = 0; i <= NX; i++) for (let j = 0; j <= NZ; j++) {
    const s = (j / NZ) * wide - side, x = x0 + (i / NX) * (top - x0) + 0.02 * Math.sin(j * 0.5) * (i / NX) ** 6;
    const over = Math.max(0, -s, s - (z1 - z0)), z = z0 + Math.max(-0.02, Math.min(z1 - z0 + 0.02, s));
    // Over the edge it hangs down in folds.
    const fold = over * (0.12 * Math.sin(x * 21 + Math.sin(x * 6) * 2) + 0.16);
    pos[n++] = x; pos[n++] = clothHeight(x, z, lumps, ruffle) - over * 0.98 + (i === NX ? 0.0 : 0); pos[n++] = z + (s < 0 ? -fold : over > 0 ? fold : 0);
  }
  if (!same) {
    const idx: number[] = [], uv = new Float32Array((NX + 1) * (NZ + 1) * 2);
    for (let i = 0; i < NX; i++) for (let j = 0; j < NZ; j++) { const a = i * (NZ + 1) + j, b = a + NZ + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
    for (let i = 0; i < uv.length; i += 2) { uv[i] = pos[(i / 2) * 3] / 0.3; uv[i + 1] = pos[(i / 2) * 3 + 2] / 0.3; }
    same = { idx, uv };
  }
  return { pos, idx: same.idx, uv: same.uv };
}
