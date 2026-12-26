import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { EventBus } from '../src/core/events';
import type { GameContext } from '../src/core/context';
import { FORECASTS, weatherOf } from '../src/core/weather';
import { Bank } from '../src/shop/bank';
import { Channel, FIRST_FANS, parseChannel } from '../src/stream/channel';
import { REGULARS } from '../src/stream/fans';
import { ASKS, CHAT, CHIPS, CLIPS, GIFTS } from '../src/stream/lines';
import { audience, generosity, Stream, tidy } from '../src/stream/stream';
import { CATALOG } from '../src/throwing/catalog';
import type { Item } from '../src/throwing/item';
import type { Vehicle } from '../src/vehicles/vehicle';

const memory = (text: string | null = null) => ({ text, read() { return this.text; }, write(s: string | null) { this.text = s; } });
const thing = (id: string) => ({ def: CATALOG.find((d) => d.id === id)! }) as Item;
const car = (id = 'sedan', pilot = 'traffic') => ({ pilot, spec: { id } }) as unknown as Vehicle;
const P = new Vector3();

/** A stream with the bridge in view, and a way to let time pass. */
function studio(seed = 5, kept: string | null = null) {
  const events = new EventBus(), store = memory(kept), stream = new Stream(new Channel(store), seed);
  const ctx = { events, weather: weatherOf(...FORECASTS.clear) } as unknown as GameContext;
  let money = 0;
  stream.enabled = true; stream.onDonation = (d) => { money += d; };
  stream.owns = () => [thing('watermelon').def];
  stream.init(ctx);
  return {
    stream, events, store, money: () => money,
    wait(s: number) { for (let t = 0; t < s; t += 0.05) stream.render(ctx, 0.05, 0.05); },
    throw(id: string) { events.emit('itemThrown', { item: thing(id) }); },
    hit(id: string, v = car()) { events.emit('itemHitVehicle', { item: thing(id), vehicle: v, point: P, normal: P, impulse: 900, speed: 20 }); },
    crash(v = car()) { events.emit('vehicleCrashed', { vehicle: v, point: P, speed: 12 }); },
    /** Waits until chat asks for something of this kind. */
    asked(kind: string) { for (let i = 0; i < 4000 && stream.request?.kind !== kind; i++) this.wait(0.5); expect(stream.request?.kind).toBe(kind); return stream.request!; },
  };
}

describe('his channel', () => {
  it('starts small, is kept, and survives nonsense in the save', () => {
    const store = memory(), c = new Channel(store);
    expect(c.followers).toBe(FIRST_FANS);
    c.put({ followers: 900, wish: { id: 'piano', from: 'a', bonus: 40 } });
    expect(new Channel(store).followers).toBe(900);
    expect(new Channel(store).wish!.id).toBe('piano');
    expect(parseChannel('{"followers":-3,"wish":{"id":4}}')).toEqual({ followers: FIRST_FANS, streams: 0, peak: 0, donated: 0, days: 1, wish: null });
    expect(parseChannel('oops')).toBeNull();
    c.forget();
    expect(store.text).toBeNull();
  });
  it('is watched by more people the bigger it is and the more goes on', () => {
    expect(audience(14, 0)).toBeLessThan(10);
    expect(audience(14, 1)).toBeGreaterThan(100);
    expect(audience(1e5, 0.5)).toBeGreaterThan(audience(1e3, 0.5) * 5);
    expect(generosity(1e6)).toBeGreaterThan(generosity(14) * 3);
    expect([tidy(0.2), tidy(7.4), tidy(33), tidy(240)]).toEqual([1, 7, 35, 250]);
  });
});

describe('chat', () => {
  it('knows who says what, and fills in every blank', () => {
    const blanks = new Set<string>();
    for (const [topic, list] of Object.entries({ ...CHAT, ...GIFTS, ...ASKS, ...CLIPS, chips: CHIPS })) for (const l of list as readonly string[]) {
      const bar = l.indexOf('|');
      if (bar >= 0) expect(Object.keys(REGULARS), l).toContain(l.slice(0, bar));
      for (const m of l.matchAll(/\{(\w+)\}/g)) blanks.add(`${topic} ${m[1]}`);
    }
    const given = ['idle n', 'throw item', 'miss item', 'hit item', 'hit car', 'semi car', 'pileup n', 'asked want', 'item want', 'desk n', 'look want', 'cart want', 'uncart want', 'voting want', 'voted want', 'strike item', 'strike car', 'smash car', 'flight car', 'fire car',
      'camFall item', 'camFall car', 'camSeat car', 'camVerge car', 'camSmash car', 'camWall car', 'camBag car',
      'stuck item', 'stuck car', 'inside item', 'lap item', 'clings item', 'clings car', 'through car', 'golf car', 'dozens n', 'swing car', 'hooked car', 'wad n', 'glued car', 'ghost car', 'dragged item', 'dragged car', 'camDrag item'];
    for (const b of blanks) expect(given).toContain(b);
  });
  it('talks about what happens, soon after it does', () => {
    const s = studio(); s.wait(20);
    s.throw('watermelon'); s.wait(1); s.hit('watermelon'); s.crash();
    s.events.emit('driverEjected', { vehicle: car(), position: P, velocity: P });
    const before = s.stream.viewers, seen: string[] = [];
    for (let i = 0; i < 16; i++) { s.wait(0.5); seen.push(...s.stream.recent.map((l) => l.text)); }
    expect(seen.some((t) => (CHAT.eject as readonly string[]).some((l) => l.endsWith(t)))).toBe(true);
    expect(s.stream.viewers).toBeGreaterThan(before * 1.5);
    expect(s.stream.recent.length).toBeLessThanOrEqual(12);
    expect(seen.join()).not.toMatch(/[{}|]/);
  });
  it('drops everything to tell him whether to stay', () => {
    const s = studio(); s.wait(20); s.throw('watermelon'); s.hit('watermelon'); for (let i = 0; i < 6; i++) s.crash();
    s.events.emit('roundPhase', { phase: 'aftermath', round: 1 }); s.events.emit('streamChoice', { open: true });
    s.stream.recent.length = 0; s.wait(2.5);
    const said = s.stream.recent.filter((l) => !l.amount).map((l) => l.text);
    expect(said.length).toBeGreaterThan(0);
    for (const t of said) expect((CHAT.choice as readonly string[]).some((l) => l.endsWith(t)), t).toBe(true);
  });
  it('is loudest where the police are close', () => {
    const quiet = studio(), hot = studio();
    hot.events.emit('heat', { level: 1, stage: 'here' });
    for (const s of [quiet, hot]) { s.wait(30); }
    expect(hot.stream.viewers).toBeGreaterThan(quiet.stream.viewers * 1.6);
  });
});

describe('money from chat', () => {
  it('pays for a thing that was asked for only once it does something', () => {
    const s = studio(); const r = s.asked('item'), told: string[] = [];
    s.events.on('chatRequest', (e) => told.push(e.state));
    s.throw('bowling-ball'); s.hit('bowling-ball');
    expect(s.stream.request).toBe(r);
    s.throw('watermelon');
    expect(s.stream.request).toBe(r);
    const had = s.money(); s.hit('watermelon');
    expect(s.stream.request).toBeNull(); expect(told).toEqual(['filled']);
    s.stream.settle(false);
    expect(s.money()).toBeGreaterThanOrEqual(had + r.bonus);
  });
  it('counts wrecked cars for a pile-up, but not the car he drives', () => {
    const s = studio(3), r = s.asked('pile'), n = r.more;
    s.crash(car('sedan', 'player'));
    expect(r.more).toBe(n);
    for (let i = 0; i < n; i++) s.crash();
    expect(s.stream.request).toBeNull();
  });
  it('gives up on a request after a while, and when the last one has missed', () => {
    const s = studio(); s.asked('item'); s.wait(50);
    expect(s.stream.verdict?.good ?? false).toBe(false);
    const q = studio(8); q.asked('item'); q.throw('watermelon'); q.stream.owns = () => []; q.wait(5);
    expect(q.stream.request).not.toBeNull(); q.wait(6);
    expect(q.stream.request).toBeNull(); expect(q.money()).toBe(0);
  });
  it('keeps a wish until it comes true', () => {
    const s = studio(); s.stream.shelf = () => [thing('gnome').def]; s.wait(1); s.stream.settle(false);
    const wish = s.stream.channel.wish!;
    expect(wish.id).toBe('gnome');
    const again = studio(9, s.store.text); again.stream.owns = () => [thing('watermelon').def, thing('gnome').def];
    expect(again.asked('item').bonus).toBe(wish.bonus);
    again.throw('gnome'); again.hit('gnome');
    expect(again.stream.channel.wish).toBeNull();
  });
  it('hands everything over at the end, saves followers, and pays nothing in free play', () => {
    const s = studio(); s.wait(5); for (let i = 0; i < 12; i++) { s.crash(); s.events.emit('driverEjected', { vehicle: car(), position: P, velocity: P }); }
    const t = s.stream.settle(true);
    expect(t.donated).toBe(s.money()); expect(t.donated).toBeGreaterThan(0); expect(t.gained).toBeGreaterThan(20);
    expect(new Channel(s.store).followers).toBe(FIRST_FANS + t.gained);
    expect(s.stream.live).toBe(true); // he never turns it off
    const f = studio(); f.stream.counts = false; f.wait(60); for (let i = 0; i < 12; i++) f.crash();
    f.stream.settle(false);
    expect(f.money()).toBe(0); expect(f.store.text).toBeNull();
  });
  it('has fans who mail him things, two a stream at most, and nothing dear while he is small', () => {
    const s = studio(), sent: string[] = []; s.stream.mails = () => CATALOG;
    s.events.on('shipped', (p) => { sent.push(p.id); expect(p.from + p.note).not.toMatch(/[{}]/); });
    s.wait(1); for (let i = 0; i < 80; i++) s.events.emit('driverEjected', { vehicle: car(), position: P, velocity: P });
    expect(sent.length).toBe(2);
    // All those people in the air have won him followers, and with them come dearer things, but never past what so many can afford.
    for (const id of sent) expect(thing(id).def.price).toBeLessThanOrEqual(40 * generosity(s.stream.followers) ** 2);
  });
  it('is in the bank at once, and stays there when he is caught', () => {
    const store = memory(), b = new Bank(store); b.earn(40); b.settle(1000, 500, true);
    expect(b.money).toBe(40); expect(new Bank(store).money).toBe(40);
  });
});
