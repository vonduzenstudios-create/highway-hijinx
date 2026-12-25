import type { ItemDef } from '../throwing/catalog';

/** What a thing in the air means to someone in a car: nothing, worth a look, too close for comfort, or about to hit them. */
export const enum Threat { none, glance, close, coming }

/** How bad it looks, 0 a bottle .. 1 a safe: people go by size, by what it seems to weigh, by whether it burns, and by whether it is somebody. */
export function heft(d: Pick<ItemDef, 'mass' | 'size' | 'petrol' | 'alarm'>): number {
  return Math.min(1, 0.2 * Math.log(1 + d.mass) + 0.6 * d.size + (d.petrol ? 0.4 : 0) + (d.alarm ?? 0));
}

/** `beside` is how far it clears the car's side, metres; below 0 it lands on the car or right in front of it. */
export function appraise(beside: number, heft: number): Threat {
  return beside < 0.1 ? Threat.coming : beside < 0.35 + 0.65 * heft ? Threat.close : beside < 2 + 4 * heft ? Threat.glance : Threat.none;
}
