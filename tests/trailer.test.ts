import { Box3, Object3D, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { Bike } from '../src/home/bike';
import { boxesFor, unboxed } from '../src/home/parcels';
import { crate, delivered, stow, strap, Trailer, TRAILER as T } from '../src/home/trailer';
import { planRoute } from '../src/round/runner';
import { Bank, parse } from '../src/shop/bank';
import { GOODS, shelved, TRAILER } from '../src/shop/goods';
import { CATALOG } from '../src/throwing/catalog';

const drawer = (text: string | null = null) => ({ text, read() { return this.text; }, write(s: string | null) { this.text = s; } });
const rich = () => { const b = new Bank(drawer()); b.settle(0, 5000, false); return b; };
const one = (...ids: string[]) => ids.map((id) => ({ id, count: 1 }));
const big = CATALOG.filter((d) => d.bulky), ids = big.map((d) => d.id);

describe('buying the trailer', () => {
  it('sells big things only to those who can carry them', () => {
    const b = rich();
    expect(b.trailer).toBe(false);
    for (const id of ids) expect(b.buy(one(id)), id).toBe(false);
    expect(b.buy(one('anvil', 'television'))).toBe(true);
    expect(b.buy(one('sofa', 'trailer'))).toBe(true);
    expect(b.trailer).toBe(true);
    expect(b.buy(one('piano'))).toBe(true);
    expect(b.bulky.sort()).toEqual(['piano', 'sofa']);
  });
  it('is bought once and kept, and is nothing to throw', () => {
    const b = rich(), things = b.things;
    expect(b.buy([{ id: 'trailer', count: 2 }])).toBe(false);
    expect(b.buy(one('trailer'))).toBe(true); expect(b.buy(one('trailer'))).toBe(false);
    expect(b.things).toBe(things); expect(b.stock.length).toBe(CATALOG.length);
    expect(b.money).toBe(5000 - TRAILER.price!);
  });
  it('comes for free with big things from before there was one', () => {
    expect(parse('{"money":5,"owned":{"safe":2}}')!.owned).toEqual({ safe: 2, trailer: 1 });
    expect(parse('{"money":5,"owned":{"bottle":2}}')!.owned).toEqual({ bottle: 2 });
  });
  it('can be had after one round, together with something to put on it', () => {
    const cheapest = Math.min(...big.map((d) => d.price!));
    expect(TRAILER.price! + cheapest).toBeLessThan(510); // what an average round pays
    expect(CATALOG.filter((d) => d.starter && d.bulky)).toEqual([]);
  });
  it('stands first on the shelves until he has it, then last', () => {
    const all = shelved(GOODS, () => false), after = shelved(GOODS, () => true);
    expect(all[0].id).toBe('trailer'); expect(after[after.length - 1].id).toBe('trailer');
    const thrown = (list: typeof all) => list.filter((d) => !d.keeps).map((d) => d.id);
    expect(thrown(all)).toEqual(thrown(after)); expect(after.slice(-GOODS.filter((d) => d.keeps).length).every((d) => d.keeps)).toBe(true);
  });
});

describe('loading it', () => {
  const freight = Object.fromEntries(big.map((d) => [d.id, crate(d).freight]));
  it('takes any two big things without one inside the other, nothing in his back or in the air', () => {
    for (const a of ids) for (const b of ids) {
      const list = [freight[a], freight[b]], at = stow(list), name = `${a} and ${b}`;
      expect(at.length, name).toBeGreaterThan(0);
      for (const s of at) {
        const f = list[s.i];
        expect(s.z + f.d / 2, name).toBeLessThan(T.deck.z1);
        if (s.y) expect(at.some((q) => q !== s && Math.abs(q.y + list[q.i].h - s.y) < 1e-6 && list[q.i].flat && list[q.i].kg >= f.kg), name).toBe(true);
      }
      if (at.length === 2) { const [p, q] = at, over = Math.min(p.y + list[p.i].h, q.y + list[q.i].h) - Math.max(p.y, q.y), along = Math.min(p.z + list[p.i].d / 2, q.z + list[q.i].d / 2) - Math.max(p.z - list[p.i].d / 2, q.z - list[q.i].d / 2); expect(over > 1e-6 && along > 1e-6, name).toBe(false); }
    }
  });
  it('puts a sofa on a piano, and what is new before what is old', () => {
    expect(stow([freight.sofa, freight.piano]).find((s) => s.i === 0)!.y).toBeCloseTo(freight.piano.h);
    expect(stow([freight['porta-potty'], freight.piano]).some((s) => s.i === 0)).toBe(false);
    expect(stow([freight['porta-potty'], freight.piano], 1).some((s) => s.i === 0)).toBe(true);
    const t = new Trailer(); t.fill(['porta-potty', 'piano'], 1); expect(t.load.children.length).toBe(1);
    t.fill([]); expect(t.load.children.length).toBe(0);
  });
  it('ties straps around the outside of the load', () => {
    for (const id of ids) {
      const load = new Object3D(), c = crate(big.find((d) => d.id === id)!); load.add(c.object);
      const s = new Box3().setFromObject(strap(load, 0.05, T.deck.w / 2, 0));
      expect(Number.isFinite(s.max.y), id).toBe(true);
      expect(s.max.y, id).toBeLessThan(c.freight.h + 0.02); expect(s.max.y, id).toBeGreaterThan(c.freight.h * 0.4);
    }
  });
  it('never puts a sofa in a box', () => {
    expect(boxesFor([...one('trailer'), ...ids.map((id) => ({ id, count: 3 }))])).toEqual([]);
    expect(boxesFor(one('gnome', 'sofa')).length).toBe(1);
    expect(unboxed('trailer') && unboxed('sofa') && !unboxed('gnome')).toBe(true);
    const door = delivered(['trailer', 'sofa', 'piano']); expect(door.length).toBe(2);
    for (const o of door) expect(new Box3().setFromObject(o).min.y).toBeCloseTo(0);
  });
});

describe('towing it', () => {
  it('stays on the hitch and falls in line behind the bike after a sharp turn', () => {
    const bike = new Bike(), t = new Trailer(), at = new Vector3(), flat = () => 0, ends = () => bike.group.localToWorld(new Vector3(T.hitch[0], 0, -0.47)).distanceTo(t.group.localToWorld(new Vector3(T.hitch[0], 0, T.hitch[2])));
    bike.place(at, 0); t.follow(bike, flat, true);
    let yaw = 0, sharpest = 0;
    for (let i = 0; i < 600; i++) {
      if (i > 60 && yaw < Math.PI / 2) yaw += 0.03;
      at.x += Math.sin(yaw) * 0.05; at.z += Math.cos(yaw) * 0.05; bike.place(at, yaw); t.follow(bike, flat);
      const back = new Vector3(0, 0, 1).applyQuaternion(t.group.quaternion); sharpest = Math.max(sharpest, yaw - Math.atan2(back.x, back.z));
      expect(ends()).toBeLessThan(0.03);
    }
    expect(sharpest).toBeLessThan(1.35);
    expect(new Vector3(0, 0, 1).applyQuaternion(t.group.quaternion).x).toBeGreaterThan(0.995);
  });
  it('is not run through when he flees', () => {
    const tail = -13.5, near = (p: Vector3) => p.x < -7 && p.x > tail && Math.abs(p.z + 2.3) < 0.75;
    for (const x of [-6.4, -3, -12]) {
      const { points } = planRoute(new Vector3(x, 0, -4.45), [], 60, undefined, tail);
      expect(points.some(near), `from ${x}`).toBe(false);
      expect(points[points.length - 1].z).toBeGreaterThan(50);
    }
  });
});
