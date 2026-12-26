import { describe, expect, it } from 'vitest';
import { EventBus } from '../src/core/events';
import { THROWS } from '../src/round/rules';
import { Bank, MOST, parse, starter } from '../src/shop/bank';
import { flying, Ledger, RATE, worth } from '../src/shop/ledger';
import { headline } from '../src/shop/news';
import { reviews } from '../src/shop/reviews';
import { CATALOG } from '../src/throwing/catalog';
import { Player } from '../src/throwing/player';
import type { ItemSystem } from '../src/throwing/items';
import { BIG, SPECS } from '../src/vehicles/spec';
import { Vehicle } from '../src/vehicles/vehicle';
import { Vector3 } from 'three';

const drawer = (text: string | null = null) => ({ text, read() { return this.text; }, write(s: string | null) { this.text = s; } });
const at = new Vector3();

describe('his money and his things', () => {
  it('starts with a few things and no money, and is new until something changes', () => {
    const kept = drawer(), bank = new Bank(kept);
    expect(bank.fresh).toBe(true);
    expect(bank.money).toBe(0);
    expect(bank.things).toBe(starter().reduce((n, l) => n + l.count, 0));
    bank.use('bottle');
    expect(bank.fresh).toBe(false);
    expect(new Bank(kept).fresh).toBe(false);
  });

  it('keeps money and things between visits', () => {
    const kept = drawer(), bank = new Bank(kept);
    bank.settle(100000, 300, false);
    expect(bank.buy([{ id: 'toilet', count: 2 }])).toBe(true);
    const later = new Bank(kept);
    expect(later.money).toBe(300 - 2 * CATALOG.find((d) => d.id === 'toilet')!.price!);
    expect(later.count('toilet')).toBe(2);
    expect(later.past.record).toBe(100000);
  });

  it('sells all of an order or nothing, and only for the money there is', () => {
    const bank = new Bank(drawer());
    bank.settle(0, 100, false);
    for (const bad of [[{ id: 'gnome', count: 1 }, { id: 'safe', count: 1 }], [{ id: 'gnome', count: -3 }], [{ id: 'gnome', count: 0.5 }], [{ id: 'nonsense', count: 1 }], [{ id: 'bottle', count: MOST }]]) expect(bank.buy(bad), JSON.stringify(bad)).toBe(false);
    expect(bank.money).toBe(100);
    expect(bank.count('gnome')).toBe(0);
  });

  it('a bust costs the pay of the round, not the savings', () => {
    const bank = new Bank(drawer());
    bank.settle(1, 250, false); bank.settle(1, 900, true);
    expect(bank.money).toBe(250);
    expect(bank.past.rounds).toBe(2);
  });

  it('always leaves enough for a round, for free', () => {
    const bank = new Bank(drawer());
    expect(bank.scrounge()).toBe(0);
    for (const l of starter()) for (let i = 0; i < l.count; i++) bank.use(l.id);
    expect(bank.things).toBe(0);
    expect(bank.scrounge()).toBe(THROWS);
    expect(bank.things).toBe(THROWS);
  });

  it('keeps fan mail until the morning, and big things until he has the trailer', () => {
    const kept = drawer(), bank = new Bank(kept), card = { from: 'someone', note: 'for you' };
    bank.post({ id: 'gnome', count: 2, ...card }); bank.post({ id: 'sofa', count: 1, ...card }); bank.post({ id: 'nonsense', count: 1, ...card }); bank.post({ id: 'trailer', count: 1, ...card });
    expect(bank.count('gnome')).toBe(0);
    const next = new Bank(kept);
    expect(next.collect()).toEqual([{ id: 'gnome', count: 2, ...card }]);
    expect(next.count('gnome')).toBe(2); expect(next.count('sofa')).toBe(0);
    expect(next.collect()).toEqual([]);
    next.settle(0, 1000, false); next.buy([{ id: 'trailer', count: 1 }]);
    expect(next.collect().map((p) => p.id)).toEqual(['sofa']);
    expect(new Bank(kept).collect()).toEqual([]);
  });

  it('starts over when told to', () => {
    const kept = drawer(), bank = new Bank(kept);
    bank.settle(1, 250, false); bank.forget();
    expect(bank.money).toBe(0); expect(bank.fresh).toBe(true); expect(kept.text).toBeNull();
  });

  it('survives a save that someone has fiddled with', () => {
    for (const s of ['', 'no', '3', 'null', '[]x']) expect(parse(s), s).toBeNull();
    expect(parse('{"money":-5,"owned":{"bottle":1e9,"safe":"x","toString":3,"gone":2}}')).toEqual({ money: 0, owned: { bottle: MOST }, rounds: 0, damage: 0, record: 0 });
    expect(parse('{"money":"1","owned":null}')!.owned).toEqual({});
  });
});

describe('what a round costs other people', () => {
  const start = () => { const events = new EventBus(), ledger = new Ledger(); let on = true; ledger.listen(events, () => on); return { events, ledger, off: () => { on = false; } }; };
  const car = (spec = SPECS[0]) => new Vehicle(spec, 0);

  it('charges more for harder crashes, once for each car', () => {
    const cost = (...speeds: number[]) => { const { events, ledger } = start(), v = car(); for (const speed of speeds) events.emit('vehicleCrashed', { vehicle: v, point: at, speed }); return ledger.bill(); };
    expect(cost(5).total).toBeLessThan(cost(15).total);
    expect(cost(30).total).toBeCloseTo(worth(SPECS[0]), -2);
    expect(cost(30, 30, 5)).toEqual(cost(30));
    expect(cost(30).lines[0].count).toBe(1);
  });

  it('pays for damage, by a fixed rate', () => {
    const { events, ledger } = start(), v = car();
    events.emit('fireStarted', { vehicle: v, point: at });
    events.emit('airbagFired', { vehicle: v, position: at });
    events.emit('driverEjected', { vehicle: v, position: at, velocity: at });
    events.emit('tyreBurst', { vehicle: v, point: at });
    const b = ledger.bill();
    expect(b.lines.map((l) => l.count)).toEqual([1, 1, 1, 1]);
    expect(b.lines.reduce((s, l) => s + l.amount, 0)).toBe(b.total);
    expect(b.pay).toBe(Math.round(b.total * RATE));
    ledger.clear();
    expect(ledger.bill()).toEqual({ lines: [], total: 0, views: 0, pay: 0 });
  });

  it('leaves out the car he drives himself, and everything while it does not count', () => {
    const { events, ledger, off } = start(), his = car();
    his.pilot = 'player';
    events.emit('vehicleCrashed', { vehicle: his, point: at, speed: 30 });
    events.emit('airbagFired', { vehicle: his, position: at });
    off();
    events.emit('vehicleCrashed', { vehicle: car(), point: at, speed: 30 });
    expect(ledger.bill().total).toBe(0);
  });

  it('values a semi above a car, but not by its weight', () => {
    expect(worth(BIG.semi)).toBeGreaterThan(2 * worth(SPECS[0]));
    expect(worth(BIG.semi)).toBeLessThan(4 * worth(SPECS[0]));
  });

  it('times jumps, and nothing that only lies on something', () => {
    const fly = (falls: boolean) => {
      const { ledger } = start(), v = car(), h = 1 / 60;
      v.place(-5, 0, 0, 20); v.body.mode = 'soft';
      for (let i = 1; i < v.body.x.length; i += 3) v.body.x[i] += 2;
      for (const w of v.wheels) w.pos.y += 2;
      expect(flying(v)).toBe(true);
      for (let i = 0; i < 60; i++) { ledger.watch([v], h); if (falls) v.velocity.y -= 9.81 * h; }
      return ledger.bill();
    };
    expect(fly(true).lines).toMatchObject([{ name: 'Time spent airborne', count: 1, measure: '1.0 s' }]);
    expect(fly(false).lines).toEqual([]);
  });
});

describe('the store and the paper', () => {
  it('has a headline for every kind of round', () => {
    const page = (busted: boolean, ...lines: [string, number][]) => headline({ lines: lines.map(([name, count]) => ({ name, count, amount: 1 })), total: 1, views: 1, pay: 1 }, busted, 'Anvil');
    const heads = [page(true), page(false), page(false, ['Vehicles wrecked', 2]), page(false, ['Vehicles wrecked', 7]), page(false, ['Vehicles wrecked', 15]), page(false, ['People thrown out, dry cleaning', 1])];
    expect(new Set(heads.map((h) => h.head)).size).toBe(heads.length);
    expect(heads[2].sub).toBe('Witnesses describe a falling anvil');
  });
  it('quotes three different customers for each product', () => {
    for (const d of CATALOG) expect(new Set(reviews(d.id).map((r) => r.text)).size, d.id).toBe(3);
  });
});

describe('what he has with him', () => {
  it('steps past everything he has not got, and lets go of what ran out', () => {
    const own: Record<string, number> = { watermelon: 1, bottle: 2 }, p = new Player({} as ItemSystem), id = () => CATALOG[p.selected].id;
    p.supplies = { count: (q) => own[q] ?? 0, use: (q) => { own[q]--; } };
    p.restock(); expect(id()).toBe('watermelon');
    p.step(1); expect(id()).toBe('bottle');
    p.step(1); expect(id()).toBe('watermelon');
    p.step(-1); expect(id()).toBe('bottle');
    own.bottle = 0; p.restock(); expect(id()).toBe('watermelon');
    own.watermelon = 0; p.restock(); expect(id()).toBe('watermelon');
  });
});
