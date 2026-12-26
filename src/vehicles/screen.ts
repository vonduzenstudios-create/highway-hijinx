import type { Splat, Vehicle } from './vehicle';

/** Is this splash in front of the driver's eyes? */
export const onScreen = (v: Vehicle, s: Pick<Splat, 'y' | 'z'>): boolean => s.y > v.spec.beltY - 0.12 && s.z > v.spec.roofFront - 0.15 && s.z < v.spec.cowl + 0.25;

/** How much of the windscreen is covered: past about half, the driver sees next to nothing. */
export const covered = (v: Vehicle): number => { let k = v.veil; for (const s of v.splats) if (onScreen(v, s)) k += s.radius * s.radius * 9; return k; };

/** Wipers going for `dt` seconds: it smears, then goes. What they clear is gone from the paint too. */
export function wipe(v: Vehicle, dt: number): void {
  for (const s of v.splats) if (onScreen(v, s)) { s.radius *= Math.exp(-dt * 0.42); s.wet = Math.max(0, s.wet - dt * 0.1); }
  if (v.splats.some((s) => onScreen(v, s) && s.radius < 0.09)) v.splats = v.splats.filter((s) => !(onScreen(v, s) && s.radius < 0.09));
}
