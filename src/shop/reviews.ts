/** What other customers say. Written for any item, since they all end the same way. */
export interface Review { stars: number; text: string; who: string }

const SAID: Review[] = [
  { stars: 5, text: 'Arrived fast. Left even faster.', who: 'Gary, overpass owner' },
  { stars: 4, text: 'Lands exactly where I let go of it. One star off for the sirens.', who: 'M. Haste' },
  { stars: 1, text: 'This hit my car. I do not remember ordering it.', who: 'Verified recipient' },
  { stars: 5, text: 'Bought one for my mother in law. She lives by the highway.', who: 'Dale' },
  { stars: 3, text: 'Does not bounce back. I checked twice.', who: 'Physics teacher, retired' },
  { stars: 5, text: 'Much better from a height.', who: 'Anonymous for legal reasons' },
  { stars: 2, text: 'Box said "handle with care". Did not.', who: 'Trish' },
  { stars: 1, text: 'My windshield gives this zero stars but the site makes me pick one.', who: 'Commuter, northbound' },
  { stars: 5, text: 'Exactly as heavy as pictured.', who: 'Bo' },
  { stars: 4, text: 'Great quality. Was only in my hands for a second though.', who: 'Kevin from accounts' },
  { stars: 5, text: 'We tow cars for a living. Please keep selling these.', who: 'Tony, Tony\'s Towing' },
  { stars: 2, text: 'Returned it by air mail.', who: 'P. Lunge' },
];

/** For what stays with him instead of going over the edge. */
const OWN: Record<string, Review[]> = {
  trailer: [
    { stars: 5, text: 'Moved a piano with this. The piano is no longer with us.', who: 'Overpass hobbyist' },
    { stars: 4, text: 'Goes uphill slowly. Goes downhill first.', who: 'Marge, sore knees' },
    { stars: 5, text: 'Finally, a sofa and a bike lane.', who: 'Dale' },
  ],
  'ring-light': [
    { stars: 5, text: 'My eyes are two little circles now. So is my soul.', who: 'Aspiring anything' },
    { stars: 4, text: 'Chat says I look less wanted.', who: 'Name withheld' },
    { stars: 2, text: 'You can still see the kitchen behind me.', who: 'Trish' },
  ],
  'bike-camera': [
    { stars: 5, text: 'Caught all four crashes at once.', who: 'Overpass hobbyist' },
    { stars: 3, text: 'Also films what is behind you. I did not want to know.', who: 'Bo' },
    { stars: 1, text: 'Low bridge.', who: 'Kevin from accounts' },
  ],
  'neon-sign': [
    { stars: 5, text: 'I sent it.', who: 'Dale' },
    { stars: 4, text: 'Hums a little. So do I now.', who: 'Marge, does not sleep' },
    { stars: 1, text: 'My neighbor has one of these.', who: 'Verified neighbor' },
  ],
  'bridge-camera': [
    { stars: 5, text: 'The footage was described in court as "stunning".', who: 'Anonymous for legal reasons' },
    { stars: 5, text: 'You can see the exact moment I regret it.', who: 'P. Lunge' },
    { stars: 4, text: 'Heavy to run with.', who: 'M. Haste' },
  ],
};

const hash = (s: string): number => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return h >>> 0; };

/** Stars out of five and how many people voted, always the same for the same item. */
export const rating = (id: string): { stars: number; votes: number } => { const h = hash(id); return { stars: 3.4 + (h % 16) / 10, votes: 12 + ((h >>> 6) % 4800) }; };
export function reviews(id: string, n = 3): Review[] {
  if (OWN[id]) return OWN[id].slice(0, n);
  const from = hash(id) % SAID.length;
  // 5 and 12 have no common factor, so nobody says the same thing twice.
  return Array.from({ length: n }, (_, i) => SAID[(from + i * 5) % SAID.length]);
}
