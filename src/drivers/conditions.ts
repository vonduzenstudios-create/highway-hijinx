import { TRACK, type Weather } from '../core/weather';
import { DRY, footing } from '../physics/footing';
import { laneX } from '../world/road';

/** How far headlamps show something that has no light of its own, metres. */
const BEAM = 70;
/** What people allow themselves: braking for something that comes out of the haze at this many m/s² on a dry road. */
const TRUST = 6;
const track = { ...DRY };

/** How fast people drive in this weather, against a clear day. They slow down for the road, and for what they cannot see, though seldom enough. */
export function pace(w: Readonly<Weather>): number {
  const { hold } = footing(w, laneX(1, 1) + TRACK, 25, track);
  return Math.min(0.78 + 0.22 * hold, Math.sqrt(2 * TRUST * hold * w.sight) / 30) * (w.night ? 0.95 : 1);
}

/** How far off people make something out, metres. Lamps show through snow and dark from further away than what is dark itself. */
export function visible(w: Readonly<Weather>, lit: boolean): number { return lit ? w.sight * 1.3 : w.night ? Math.min(BEAM, w.sight) : w.sight; }

/** The same for something small in the air that nobody expects there. */
export function glimpse(w: Readonly<Weather>): number { return Math.min(90, w.sight * 0.7, w.night ? 45 : Infinity); }
