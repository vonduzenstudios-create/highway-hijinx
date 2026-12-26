import type { Parcel } from '../core/events';
import { mulberry } from '../core/context';
import { CATALOG, type ItemDef } from '../throwing/catalog';

/** What his viewers know and have when they send something. */
export interface Audience {
  followers: number;
  /** Any whole number that is another one after each stream, so that the same evening always brings the same mail. */
  evening: number;
  trailer: boolean;
  /** What his chat is waiting to see. */
  wish?: string | null;
}

const NAMES = [
  'gravity_gary', 'xX_overpass_Xx', 'ducklord9000', 'mild_menace', 'tina_from_payroll', 'yeet_receipt', 'NotACop_47', 'soup_enjoyer', 'big_kev', 'lil_pothole', 'moms_minivan', 'uncle_brake', 'potato_witness', 'sidewalk_steve', 'raccoon_dad',
  'glovebox_goblin', 'certified_lurker', 'no_refunds_nina', 'dented_dan', 'honk_if_guilty', 'wheels_optional', 'parking_validation', 'crumplezone', 'exit27', 'definitely_your_aunt',
];
const NOTES = [
  'drop this or I unfollow', 'my wife wants it gone. so does the highway', 'first time sender, long time lurker', 'found this in my garage. it is your problem now', 'please say my name when you let go',
  'no return address, for reasons', 'shipping cost more than the thing', 'this was a wedding present. aim well', 'mods said I could', 'I believe in you. the drivers do not', 'do it for the clip',
  'if this hits a silver hatchback, that is my ex', 'I had to lie to the post office about this', 'my therapist said to let go of things', 'do NOT hand this back to me',
];
/** What people write with one thing and no other. */
const WITH: Record<string, string[]> = {
  cutout: ['now you can be in two places at once', 'my dad drew this. he does not know what you do', 'hugged it once. it is yours now'],
  ducks: ['they are all named Kevin', 'one of them is not a duck', 'I ordered two. there was a mistake'],
  slime: ['still warm', 'the recipe is a secret and also a crime', 'washes off with nothing'],
  bust: ['my back will never be the same. worth it', 'made this in one weekend and lost my job', 'please do not drop it. (drop it)'],
  watermelon: ['ripe on the outside, doomed on the inside'], gnome: ['his name is Gerald and he is ready'], toilet: ['lightly used'], piano: ['grandma stopped playing. you start'], beehive: ['they get angry in the dark, so ship it fast', 'the box is humming. that is normal'],
  bottle: ['drank these for you'], flour: ['homemade fog'], cone: ['stole this from a road you know'], anvil: ['the mailman hates us both'],
};

/** How big the channel is, 0 for a hundred followers or fewer, 4 for a million. */
export const fame = (followers: number): number => Math.min(4, Math.max(0, Math.log10(Math.max(1, followers) / 100)));
/** Chance of a second, third and fourth parcel, for each step of fame, on top of the first that always comes. */
const MORE: readonly [number, number][] = [[0.15, 0.2], [0, 0.12], [0, 0.08]];

/** What viewers put in the mail after a stream. The bigger the channel, the more there is and the more it is worth. */
export function fanMail({ followers, evening, trailer, wish }: Audience, defs: readonly ItemDef[] = CATALOG): Parcel[] {
  const r = mulberry(evening * 7919 + 13), t = fame(followers), out: Parcel[] = [], pick = <T>(a: readonly T[]): T => a[Math.floor(r() * a.length)];
  const names = new Set<string>(), said = new Set<string>(), fresh = (all: readonly string[], used: Set<string>) => { const s = pick(all.filter((q) => !used.has(q))) ?? pick(all); used.add(s); return s; };
  const parcels = 1 + MORE.filter(([base, each]) => r() < base + each * t).length;
  for (let i = 0; i < parcels; i++) {
    const worth = 14 * 2.6 ** t * (0.6 + r() * 0.9), can = defs.filter((d) => (trailer || !d.bulky) && !out.some((p) => p.id === d.id));
    const shop = can.filter((d) => d.price && d.price <= worth), near = shop.filter((d) => d.price! >= worth * 0.25), made = can.filter((d) => d.fan !== undefined && d.fan <= followers);
    const asked = can.find((d) => d.id === wish && d.price && d.price <= worth * 2);
    const d = asked && r() < 0.3 ? asked : made.length && r() < 0.45 ? pick(made) : pick(near.length ? near : shop.length ? shop : made);
    if (!d) break;
    const count = d.price && d.price < 25 ? Math.min(3, Math.max(1, Math.floor((worth / d.price) * r()))) : 1;
    out.push({ id: d.id, count, from: fresh(NAMES, names), note: d === asked ? 'chat is waiting. no excuses now' : WITH[d.id] && r() < 0.8 ? pick(WITH[d.id]) : fresh(NOTES, said) });
  }
  return out;
}
