import type { BufferAttribute } from 'three';

/**
 * Marks elements `from` up to (not including) `to` of a buffer as changed, so that only those go to the graphics card.
 * Every change of such a buffer must come through here: a bare `needsUpdate` would send only what is marked.
 */
export function send(a: BufferAttribute, from: number, to: number): void {
  if (to <= from) return;
  const n = a.itemSize;
  let lo = from * n, hi = to * n;
  // Whatever is not drawn for a while keeps collecting. One stretch around all of it will do then.
  if (a.updateRanges.length > 7) {
    for (const r of a.updateRanges) { lo = Math.min(lo, r.start); hi = Math.max(hi, r.start + r.count); }
    a.clearUpdateRanges();
  }
  a.addUpdateRange(lo, hi - lo);
  a.needsUpdate = true;
}
