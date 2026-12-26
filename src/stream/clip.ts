import type { GameEvents } from '../core/events';

/** A moment of the replay that he has kept, to put online overnight. */
export interface Clip { title: string; what: GameEvents['clipped']['what']; /** How good it is, 0..1. */ worth: number }
/** What became of it by the morning. */
export interface Fame extends Clip { views: number; gained: number; paid: number; /** It went all round the world. */ viral: boolean }

/** How often a clip gets out of hand, and how many times more people see it then. */
const LUCK = 0.07, WILD = 9;
/** New followers and dollars for each view. */
const STAY = 0.012, PAYS = 0.0015;

/** What he says about a clip in his own words. */
export const grade = (worth: number): string => (worth < 0.15 ? 'Nothing happens in it' : worth < 0.45 ? 'It will do' : worth < 0.7 ? 'Good clip' : worth < 0.88 ? 'Great clip' : 'This one will get around');

/** A night online. */
export function publish(c: Clip, followers: number, dice: () => number): Fame {
  const viral = c.worth > 0.45 && dice() < LUCK, views = Math.round(c.worth ** 1.7 * (2500 + 8 * followers) * (0.5 + 1.2 * dice()) * (viral ? WILD : 1)) + 3;
  return { ...c, viral, views, gained: Math.round(views * STAY), paid: Math.round(views * PAYS) };
}
