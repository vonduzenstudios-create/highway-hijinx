/** Somebody in his chat. */
export interface Fan { name: string; color: string }

const COLORS = ['#ff9e80', '#8fd3ff', '#b7e07a', '#ffd45e', '#e3a6ff', '#7fe3c4', '#ff9fc4', '#c9c4ff'];
/** Those who are always there. Lines in lines.ts that begin with a key belong to them. */
export const REGULARS = {
  mom: { name: 'his_actual_mom', color: '#ff9fc4' },
  cop: { name: 'definitely_not_a_cop', color: '#8fb8ff' },
  jam: { name: 'stuck_in_lane_2', color: '#ffd45e' },
  law: { name: 'not_your_lawyer', color: '#c9c4ff' },
  carl: { name: 'crumple_zone_carl', color: '#b7e07a' },
  mod: { name: 'mod_dennis', color: '#7fe3c4' },
} satisfies Record<string, Fan>;
export type Regular = keyof typeof REGULARS;

const FIRST = ['gravy', 'soup', 'lint', 'gutter', 'brake', 'toast', 'goose', 'napkin', 'pickle', 'diesel', 'couch', 'ferret', 'waffle', 'moth', 'spoon', 'cabbage', 'bucket', 'noodle', 'raccoon', 'gasket', 'pudding', 'lasagna', 'driveway', 'turnip'];
const LAST = ['goblin', 'dad', 'wizard', 'lord', 'enjoyer', 'bandit', 'uncle', 'inspector', 'baron', 'intern', 'dealer', 'menace', 'gremlin', 'duchess', 'pilot', 'nurse', 'witness', 'landlord'];

/** Makes up a chatter. */
export function stranger(random: () => number): Fan {
  const pick = <T>(l: readonly T[]) => l[Math.floor(random() * l.length)], r = random();
  const tail = r < 0.35 ? String(Math.floor(random() * 47 + 20)) : r < 0.45 ? '_xd' : '';
  return { name: `${pick(FIRST)}${random() < 0.6 ? '_' : ''}${pick(LAST)}${tail}`, color: pick(COLORS) };
}
