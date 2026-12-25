import type { Bill } from './ledger';

/** What the paper makes of a round. `thing` is what he threw most. */
export function headline(b: Bill, busted: boolean, thing: string): { head: string; sub: string } {
  const n = (start: string) => b.lines.find((l) => l.name.startsWith(start))?.count ?? 0, it = thing.toLowerCase();
  const wrecked = n('Vehicles'), patrol = n('Patrol'), sub = it ? `Witnesses describe a falling ${it}` : 'Witnesses still looking up';
  if (busted) return { head: 'Overpass villain sat on by police', sub: 'Officer: "Crime doesn\'t pay." Neither does the video' };
  if (patrol >= 2) return { head: 'Police fleet now mostly parts', sub: `${patrol} patrol cars retire early` };
  if (n('People')) return { head: 'Commuter arrives early, without car', sub };
  if (n('Outfits')) return { head: 'Driver stops, drops and rolls to work', sub };
  if (n('Time') >= 2) return { head: 'Cars seen flying south for winter', sub };
  if (wrecked >= 12) return { head: `${wrecked} vehicles merge into one lane, and each other`, sub };
  if (wrecked >= 5) return { head: 'Highway closed for sudden rearranging', sub };
  if (wrecked) return { head: 'Minor delays, major dents', sub };
  return { head: 'Nothing happened on highway', sub: 'Drivers report a pleasant trip' };
}
