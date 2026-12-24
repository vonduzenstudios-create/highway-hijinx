import type { Material } from 'three';

/**
 * Plainer shaders for weak graphics chips. A material that has one is registered here, and the plain version is
 * chosen with `HH_SIMPLE`, so nothing of the full one is left in the program that runs.
 * `HH_MATTE` goes further, for things without gloss: sunlight and skylight only, no reflections.
 */
const known: { m: Material; matte: boolean; also?: (on: boolean) => void }[] = [];
let simple = false;

function apply({ m, matte, also }: (typeof known)[number]): void {
  const d = { ...m.defines };
  delete d.HH_SIMPLE; delete d.HH_MATTE;
  if (simple) { d.HH_SIMPLE = ''; if (matte) d.HH_MATTE = ''; }
  m.defines = d;
  also?.(simple);
  m.needsUpdate = true;
}

/** Registers a material that lives as long as the game. `also` changes what a define cannot. */
export function canSimplify<T extends Material>(m: T, matte = false, also?: (on: boolean) => void): T {
  const k = { m, matte, also };
  known.push(k);
  if (simple) apply(k);
  return m;
}

/** Takes effect at the next picture, which waits for the new shaders. */
export function simplify(on: boolean): void {
  if (on === simple) return;
  simple = on;
  known.forEach(apply);
}
