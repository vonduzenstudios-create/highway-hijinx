import { Box3, Mesh, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { award, AWARDS, Kit } from '../src/home/gear';
import { boxesFor, WRAPS } from '../src/home/parcels';
import { boost, GOODS, STUDIO } from '../src/shop/goods';
import { fame, fanMail } from '../src/shop/mail';
import { CATALOG } from '../src/throwing/catalog';

const def = (id: string) => CATALOG.find((d) => d.id === id)!;
/** The mail of 300 evenings. */
const year = (followers: number, trailer = false, wish: string | null = null) => Array.from({ length: 300 }, (_, evening) => fanMail({ followers, evening, trailer, wish }));
const worth = (mail: ReturnType<typeof year>) => mail.flat().reduce((s, p) => s + (def(p.id).price ?? 0) * p.count, 0) / mail.length;

describe('fan mail', () => {
  it('always brings something, and the same on the same evening', () => {
    for (const n of [0, 14, 5000, 3e6]) for (const m of year(n)) { expect(m.length).toBeGreaterThan(0); expect(m.length).toBeLessThan(5); expect(new Set(m.map((p) => p.id)).size).toBe(m.length); }
    expect(fanMail({ followers: 900, evening: 4, trailer: false })).toEqual(fanMail({ followers: 900, evening: 4, trailer: false }));
  });
  it('gets bigger with the channel, but never pays for more than a round does', () => {
    expect(fame(14)).toBe(0); expect(fame(1e6)).toBe(4);
    const [small, middle, big] = [14, 3000, 100000].map((n) => worth(year(n)));
    expect(small).toBeLessThan(20); expect(middle).toBeGreaterThan(small * 2); expect(big).toBeGreaterThan(middle * 1.5); expect(big).toBeLessThan(400);
  });
  it('knows what he can carry, and what is not made for small channels', () => {
    expect(year(1e6).flat().some((p) => def(p.id).bulky)).toBe(false);
    expect(year(1e6, true).flat().some((p) => def(p.id).bulky)).toBe(true);
    const early = year(14).flat(), late = year(1e5).flat();
    expect(early.some((p) => def(p.id).fan === 0)).toBe(true); expect(early.some((p) => (def(p.id).fan ?? 0) > 14)).toBe(false);
    for (const d of CATALOG) if (d.fan !== undefined) expect(late.some((p) => p.id === d.id), d.id).toBe(true);
  });
  it('sends what chat is waiting for now and then', () => {
    const n = year(3000, false, 'toilet').flat().filter((p) => p.id === 'toilet').length;
    expect(n).toBeGreaterThan(25); expect(n).toBeLessThan(150);
  });
  it('comes with a name and a note, wrapped by hand', () => {
    for (const p of year(1e5).flat()) { expect(p.from.length).toBeGreaterThan(2); expect(p.note.length).toBeGreaterThan(4); }
    for (const b of boxesFor([{ id: 'gnome', count: 3, from: 'someone' }])) { expect(b.fan).toBeGreaterThanOrEqual(0); expect(b.fan).toBeLessThan(WRAPS); }
    expect(boxesFor([{ id: 'gnome', count: 1 }])[0].fan).toBeUndefined();
  });
});

describe('his studio', () => {
  it('does nothing for the stream until he buys it, and never makes it worse', () => {
    expect(boost(() => false)).toEqual({ viewers: 1, donations: 1 });
    const all = boost(() => true); expect(all.viewers).toBeCloseTo(1.32); expect(all.donations).toBeCloseTo(1.265);
    for (const g of STUDIO) { expect(GOODS).toContain(g); expect(g.keeps && g.price! > 0 && !!g.where && !g.bulky, g.id).toBe(true); }
  });
  it('is made of real shapes that stand on the ground', () => {
    const size = new Vector3();
    for (const g of STUDIO) { const b = new Box3().setFromObject(g.build()); b.getSize(size); expect(Math.max(size.x, size.y, size.z), g.id).toBeLessThan(2); expect(Math.min(...b.min.toArray(), ...b.max.toArray()), g.id).toBeGreaterThan(-1); }
    AWARDS.forEach((_, i) => expect(new Box3().setFromObject(award(i)).isEmpty()).toBe(false));
  });
  it('keeps his cameras out of his way on the bridge', () => {
    const kit = new Kit(), p = new Vector3(); kit.better = true; kit.group.updateMatrixWorld(true);
    // He runs away to -x, and the bike stands there: everything of his is on the other side.
    kit.group.traverse((o) => { if (o instanceof Mesh) { const a = o.geometry.attributes.position; for (let i = 0; i < a.count; i++) { p.fromBufferAttribute(a, i).applyMatrix4(o.matrixWorld); expect(p.x).toBeGreaterThan(0.6); } } });
  });
});
