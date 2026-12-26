import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { EventBus, type GameEvents } from '../src/core/events';
import { mulberry, type GameContext } from '../src/core/context';
import { FORECASTS, weatherOf } from '../src/core/weather';
import { Channel, FIRST_FANS } from '../src/stream/channel';
import { publish } from '../src/stream/clip';
import { CHAT, type Topic } from '../src/stream/lines';
import { Dares, FAST, LATE, OPEN } from '../src/stream/dares';
import { Poll, VOTING } from '../src/stream/poll';
import { sceneOf } from '../src/stream/scenes';
import { morning, NIGHT, Sleep } from '../src/stream/sleep';
import { Stream } from '../src/stream/stream';
import { CATALOG } from '../src/throwing/catalog';
import type { Item } from '../src/throwing/item';
import type { Vehicle } from '../src/vehicles/vehicle';

type Phase = GameEvents['roundPhase']['phase'];
const def = (id: string) => CATALOG.find((d) => d.id === id)!;
const car = (police = false) => ({ pilot: 'traffic', police: police ? {} : null, spec: { id: 'sedan', look: police ? 'police' : 'sedan' } }) as unknown as Vehicle;

/** His life as others see it: a stream, and a way through his day. */
function life(seed = 4, followers = FIRST_FANS) {
  let text: string | null = null;
  const events = new EventBus(), channel = new Channel({ read: () => text, write: (s) => { text = s; } });
  if (followers !== FIRST_FANS) channel.put({ followers });
  const stream = new Stream(channel, seed), said: string[] = [], purse = { got: 0 };
  const ctx = { events, weather: weatherOf(...FORECASTS.clear) } as unknown as GameContext;
  stream.enabled = true; stream.owns = () => [def('watermelon'), def('bowling-ball'), def('brick')].filter(Boolean); stream.onDonation = (d) => { purse.got += d; };
  stream.init(ctx);
  const seen = new Set<object>();
  const wait = (s: number) => { for (let t = 0; t < s; t += 0.05) { stream.render(ctx, 0.05, 0.05); for (const l of stream.recent) if (!seen.has(l)) { seen.add(l); said.push(l.text); } } };
  wait(0.1); // on the air
  return {
    stream, events, said, purse, wait,
    go: (phase: Phase) => events.emit('roundPhase', { phase, round: 1, wave: 1 }),
    at: (part: string, first = false) => events.emit('home', { place: 'room', part, first }),
    until: (f: () => boolean, most = 400) => { for (let t = 0; t < most && !f(); t += 0.1) wait(0.1); expect(f()).toBe(true); },
    throw: (id: string) => events.emit('itemThrown', { item: { def: def(id) } as Item }),
  };
}

describe('a stream without an end', () => {
  it('is on the air from the shop to the arrest, and says what he is doing', () => {
    const s = life(), titles = new Set<string>();
    for (const [phase, part] of [['home', 'shop'], ['home', 'bed'], ['home', 'night'], ['home', 'step'], ['home', 'leave'], ['play'], ['aftermath'], ['getaway'], ['drive'], ['arrest']] as [Phase, string?][]) {
      if (!part || part === 'shop') s.go(phase);
      if (part) s.at(part);
      const lines = s.said.length;
      s.wait(9); titles.add(s.stream.title);
      expect(s.stream.live, phase).toBe(true); expect(s.stream.viewers).toBeGreaterThan(1);
      expect(s.said.length, `${phase} ${part}`).toBeGreaterThan(lines);
      if (phase === 'aftermath') s.stream.settle(false);
    }
    expect(titles.size).toBe(10);
    for (const l of s.said) expect(l).not.toMatch(/[{}|]/);
    expect(sceneOf('home', 'something new')).toBe('desk');
  });
  it('counts the days in a row, which make chat more generous, until he pulls the plug', () => {
    const s = life(); s.wait(1);
    expect([s.stream.days, s.stream.loyalty]).toEqual([1, 1]);
    s.stream.settle(false); s.stream.settle(false);
    expect(s.stream.days).toBe(3); expect(s.stream.loyalty).toBeCloseTo(1.1);
    s.go('drive'); expect(s.stream.canGoDark).toBe(false);
    s.events.emit('pursuit', { state: 'chase' } as GameEvents['pursuit']);
    expect(s.stream.canGoDark).toBe(true); s.wait(0.1); expect(s.stream.card!.key![0]).toBe('L');
    const had = s.stream.followers;
    s.stream.goDark(); s.wait(3);
    expect(s.stream.live).toBe(false); expect(s.stream.viewers).toBe(0); expect(s.stream.recent.length).toBe(0);
    expect(s.stream.followers).toBeLessThan(had); expect(s.stream.days).toBe(1);
    s.go('vanish'); s.wait(3);
    expect(s.stream.live).toBe(true); expect(s.stream.dark).toBe(false);
    s.stream.settle(false); expect(s.stream.days).toBe(1); // that day does not count
    s.stream.settle(false); expect(s.stream.days).toBe(2);
  });
  it('gives him away to the police when he has nearly lost them, twice at most, and not once he is dark', () => {
    const s = life(); let told = 0; s.stream.onLeak = () => told++;
    let lost = 0; s.stream.wheel = () => ({ mph: 70, back: false, lost });
    s.go('drive'); s.events.emit('pursuit', { state: 'chase' } as GameEvents['pursuit']);
    s.wait(5); expect(told).toBe(0);
    lost = 0.7; s.wait(1); expect(told).toBe(1); expect(s.stream.card!.tone).toBe('bad');
    s.wait(30); expect(told).toBe(2);
    const t = life(); t.stream.onLeak = () => told++; t.stream.wheel = s.stream.wheel;
    t.go('drive'); t.events.emit('pursuit', { state: 'chase' } as GameEvents['pursuit']); t.stream.goDark(); t.wait(30);
    expect(told).toBe(2);
  });
});

describe('his nights', () => {
  it('cost him sleep, for more money each time, and end', () => {
    const paid: number[] = [], s = new Sleep(mulberry(3), 1, (d) => paid.push(d));
    expect(s.hours).toBe(NIGHT);
    let t = 0; for (; t < 60 && !s.over; t += 1 / 60) s.step(1 / 60);
    expect(t).toBeLessThan(18); expect(paid.length).toBe(5); expect(s.tired).toBe(1); expect(s.hours).toBeLessThan(2);
    expect([...paid].sort((a, b) => a - b)).toEqual(paid); expect(paid[4]).toBeGreaterThan(paid[0] * 4);
    expect(s.paid).toBe(paid.reduce((a, b) => a + b)); expect(morning(1)).toMatch(/slept/); expect(morning(0)).toBe('');
  });
  it('are quiet once he has muted chat, and in the very first one nobody disturbs him', () => {
    const s = life(); s.go('home'); s.at('night'); s.until(() => s.stream.sleep!.alarms === 1);
    s.stream.mute(); s.wait(10);
    expect(s.stream.sleep!.alarms).toBe(1); expect(s.stream.sleep!.over).toBe(true);
    s.at('step'); expect(s.stream.sleep).toBeNull(); expect(s.stream.tired).toBeCloseTo(0.2);
    expect(s.purse.got).toBeGreaterThanOrEqual(5);
    const n = life(); n.go('home'); n.at('night', true); n.wait(9);
    expect(n.stream.sleep).toBeNull(); expect(n.stream.tired).toBe(0);
  });
});

describe('dares', () => {
  const dares = () => { const ends: (boolean | null)[] = [], d = new Dares((_, won) => ends.push(won)), wait = (s: number, w?: { mph: number; back: boolean }) => { for (let t = 0; t < s; t += 0.05) d.step(0.05, w); }; return { d, ends, wait }; };
  it('wait for a yes, and cost nothing without it', () => {
    const { d, ends, wait } = dares(); d.offer('hurry', 'a', 20); for (let i = 0; i < 3; i++) d.thrown(def('watermelon'));
    expect(ends).toEqual([]); wait(OPEN + 0.1); expect(ends).toEqual([null]); expect(d.take()).toBe(false);
  });
  it('are won and lost by what he does', () => {
    const { d, ends, wait } = dares(), melon = def('watermelon'), won = (b: boolean) => { expect(ends.pop()).toBe(b); expect(d.now).toBeNull(); };
    const take = (id: Parameters<Dares['offer']>[0]) => { d.offer(id, 'a', 20); expect(d.take()).toBe(true); };
    take('hurry'); for (let i = 0; i < 3; i++) { d.thrown(melon); wait(2); } won(true);
    take('hurry'); d.thrown(melon); wait(11); won(false);
    take('blind'); expect(d.blind).toBe(true); d.thrown(melon); expect(d.blind).toBe(false); d.hit(12, false); won(true);
    take('blind'); d.thrown(melon); wait(6); won(false);
    take('one'); d.wrecked(); d.thrown(melon); d.wrecked(); d.wrecked(); expect(ends).toEqual([]); d.wrecked(); won(true);
    take('far'); d.hit(20, false); expect(ends).toEqual([]); d.hit(40, false); won(true);
    take('light'); d.thrown(def('washing-machine')); d.wrecked(); expect(ends).toEqual([]); d.thrown(CATALOG.find((i) => i.mass < 2)!); d.wrecked(); won(true);
    take('late'); wait(200); expect(ends).toEqual([]); d.bolts(LATE - 1); won(true);
    take('late'); d.bolts(8); won(false); take('late'); d.bolts(null); won(false);
    take('fast'); wait(1, { mph: 60, back: false }); expect(ends).toEqual([]); wait(0.1, { mph: FAST, back: false }); won(true);
    take('cop'); d.hit(9, false); expect(ends).toEqual([]); d.hit(9, true); won(true);
    take('back'); wait(2, { mph: 60, back: true }); wait(0.1, { mph: 60, back: false }); wait(2, { mph: 60, back: true }); expect(ends).toEqual([]); wait(1.2, { mph: 60, back: true }); won(true);
  });
  it('pay in full on the bridge, and cost followers when he fails', () => {
    const s = life(4, 5000); s.go('play'); s.until(() => !!s.stream.dares.now, 4000);
    s.stream.accept(); const { pays } = s.stream.dares.now!, had = s.purse.got;
    s.stream.dares.now!.id = 'hurry'; s.stream.dares.now!.goal = 1; s.throw('watermelon'); s.wait(8);
    expect(s.purse.got).toBeGreaterThanOrEqual(had + pays); expect(s.stream.dares.now?.taken ?? false).toBe(false);
    s.until(() => !!s.stream.dares.now, 4000); s.stream.accept(); const fans = s.stream.followers;
    s.stream.dares.drop(); expect(s.stream.followers).toBeLessThan(fans); expect(s.stream.verdict!.good).toBe(false);
  });
});

describe('what chat decides', () => {
  it('is what he holds up, most of the time', () => {
    const three = ['watermelon', 'bowling-ball', 'gnome'].map(def); let mine = 0;
    for (let i = 0; i < 40; i++) {
      const p = new Poll(three, mulberry(i)); for (let t = 0; t < VOTING + 0.1; t += 0.1) p.step(0.1, 'gnome', 30);
      expect(p.over).toBe(true); expect(p.choices.reduce((n, c) => n + c.share, 0)).toBeCloseTo(1);
      mine += +(p.winner.item.id === 'gnome');
    }
    expect(mine).toBeGreaterThan(30);
  });
  it('turns a vote into a request that pays', () => {
    const s = life(); s.go('play'); s.until(() => !!s.stream.poll, 4000);
    expect(s.stream.card!.bars!.length).toBeGreaterThan(1);
    s.wait(VOTING + 0.5); const r = s.stream.request!;
    expect(r.item).toBeDefined(); expect(r.from).toBe('chat'); expect(r.text).toMatch(/^\d+% voted/);
  });
  it('is worth staying for, and pays only if he does', () => {
    for (const stay of [true, false]) {
      const s = life(); s.go('play'); s.wait(3); s.go('aftermath'); s.events.emit('streamChoice', { open: true });
      const bid = s.stream.bid!; expect(bid.pays).toBeGreaterThan(5); expect(bid.stay).toBeGreaterThan(0.5); expect(bid.stay).toBeLessThan(1);
      s.events.emit('streamChoice', { open: false, stay }); s.wait(1);
      expect(s.purse.got).toBe(stay ? bid.pays : 0); expect(s.stream.bid).toBeNull();
    }
  });
  it('pays for riding without hands, unless he falls', () => {
    for (const end of ['safe', 'fell'] as const) {
      const s = life(); s.go('ride'); s.events.emit('stunt', { state: 'may' }); s.wait(0.2); expect(s.stream.card!.key).toBeDefined();
      s.events.emit('stunt', { state: 'go' }); s.wait(2); expect(s.stream.card!.pays).toBeGreaterThan(5);
      s.events.emit('stunt', { state: end }); s.wait(0.2);
      if (end === 'safe') expect(s.purse.got).toBeGreaterThan(5); else expect(s.purse.got).toBe(0);
    }
  });
  it('is part of the price of something in the store, if he takes it in time', () => {
    const s = life(); let told = 0; s.stream.wares = () => [{ id: 'gnome', name: 'Gnome', price: 40 }]; s.stream.onDeal = () => told++;
    s.go('home'); s.at('shop'); s.until(() => !!s.stream.deal);
    const { pays } = s.stream.deal!; expect(pays).toBeGreaterThan(5); expect(pays).toBeLessThan(40);
    expect(s.stream.chip()!.pays).toBe(pays); expect(s.stream.deal).toBeNull();
    s.until(() => !!s.stream.deal); s.wait(30); expect(s.stream.deal).toBeNull(); // too slow
    s.until(() => !!s.stream.deal); s.at('back'); expect(s.stream.deal).toBeNull(); expect(told).toBe(6);
    s.at('shop'); s.wait(60); expect(s.stream.deal).toBeNull(); // three an evening
  });
});

describe('a clip of the replay', () => {
  it('brings more people the better the moment', () => {
    const sum = (worth: number) => { let n = 0; for (let i = 0; i < 60; i++) n += publish({ title: '', what: 'smash', worth }, 1000, mulberry(i)).gained; return n / 60; };
    expect(sum(0)).toBeLessThan(2); expect(sum(0.9)).toBeGreaterThan(sum(0.4) * 2.5); expect(sum(0.9)).toBeGreaterThan(30); expect(sum(0.9)).toBeLessThan(400);
  });
  it('is out by the time he wakes up', () => {
    const s = life(); s.go('aftermath'); s.events.emit('clipped', { worth: 0.8, what: 'strike', vehicle: car(), item: { def: def('gnome') } as Item }); s.wait(1);
    expect(s.stream.clip!.title).not.toMatch(/[{}]/);
    s.stream.settle(false); const had = s.stream.followers;
    s.go('home'); s.at('night'); s.wait(1); s.at('step');
    expect(s.stream.fame!.views).toBeGreaterThan(100); expect(s.stream.followers).toBe(had + s.stream.fame!.gained);
    s.at('bridge'); s.go('play'); s.wait(12); expect(s.stream.fame).toBeNull();
  });
  it('counts for nothing in free play, and nobody asks him for anything', () => {
    const s = life(); s.stream.counts = false; s.go('play'); s.wait(200); s.events.emit('clipped', { worth: 1, what: 'flight', vehicle: car(), item: null }); s.go('home'); s.at('step'); s.wait(9);
    expect(s.stream.request ?? s.stream.poll ?? s.stream.dares.now ?? s.stream.fame).toBeNull(); expect(s.purse.got).toBe(0); expect(s.stream.followers).toBe(FIRST_FANS);

  });
});

describe('watching instead of skipping', () => {
  const kinds = ['fall', 'seat', 'verge', 'bag', 'smash', 'wall', 'flight', 'fire'] as const;
  /** A good wave, then `shots` cameras of the replay for `each` seconds. */
  const evening = (shots: number, each: number, followers?: number) => {
    const s = life(4, followers), views: number[] = [];
    s.wait(8); s.throw('watermelon'); for (let i = 0; i < 5; i++) s.events.emit('vehicleCrashed', { vehicle: car(), point: new Vector3(), speed: 20 });
    s.wait(4); s.go('aftermath');
    const before = { views: s.stream.watching, fans: s.stream.followers, money: s.purse.got };
    for (let i = 0; i < shots; i++) {
      s.events.emit('footage', { shows: kinds[i % kinds.length], vehicle: car(), item: { def: def('watermelon') } as Item });
      for (let t = 0; t < each; t += 0.25) { s.wait(0.25); views.push(s.stream.watching); }
    }
    s.events.emit('footage', { shows: null });
    return { ...s, views, before };
  };
  it('brings viewers during the replay, whose number moves but never falls below what it was', () => {
    for (const fans of [FIRST_FANS, 2600, 30000]) {
      const s = evening(8, 6, fans), { views, before } = s, steps = views.slice(1).map((v, i) => v - views[i]);
      expect(Math.min(...views), `${fans}`).toBeGreaterThanOrEqual(before.views * 0.999);
      expect(views.at(-1)!).toBeGreaterThan(before.views * 1.1);
      expect(steps.some((d) => d < 0)).toBe(true); // it wobbles
      for (let i = 0; i < views.length; i++) expect(views[i]).toBeGreaterThan(Math.max(...views.slice(0, i + 1)) * 0.88);
    }
  });
  it('leaves nobody worse off who sees all of it than who skips it', () => {
    const all = evening(8, 6), none = evening(0, 0);
    expect(all.stream.followers).toBeGreaterThanOrEqual(none.stream.followers); expect(all.purse.got).toBeGreaterThanOrEqual(none.purse.got);
    for (const s of [all, none]) { s.go('play'); s.wait(1); }
    expect(all.stream.watching).toBeGreaterThan(none.stream.watching);
    for (const phase of ['getaway', 'ride', 'arrest', 'vanish'] as Phase[]) {
      const s = evening(0, 0); s.go(phase); const was = s.stream.watching; s.wait(30);
      expect(s.stream.watching, phase).toBeGreaterThanOrEqual(was);
    }
  });
  it('finds the same people on the bridge however long he took at home', () => {
    const [quick, slow] = [1, 200].map((t) => { const s = evening(2, 3); s.stream.settle(false); s.go('home'); s.at('shop'); s.wait(t); s.go('play'); return s.stream; });
    expect(slow.viewers).toBeCloseTo(quick.viewers, 5);
  });
  it('talks about each angle as a camera of his', () => {
    for (const shows of kinds) {
      const s = life(); s.go('aftermath'); s.wait(5); s.said.length = 0;
      s.events.emit('footage', { shows, vehicle: car(), item: { def: def('watermelon') } as Item }); s.wait(5);
      const own = CHAT[`cam${shows[0].toUpperCase()}${shows.slice(1)}` as Topic].map((l) => l.split('|').pop()!.replace('{item}', 'watermelon').replace('{car}', 'sedan'));
      expect(s.said.some((t) => own.includes(t)), `${shows}: ${s.said}`).toBe(true);
    }
  });
  it('gives him the time that passes in the game, also in slow motion', () => {
    const s = life(4, 2600); s.until(() => !!s.stream.request || !!s.stream.poll);
    const left = () => s.stream.request?.left ?? s.stream.poll!.left, was = left(), ctx = {} as GameContext;
    for (let i = 0; i < 40; i++) s.stream.render(ctx, 0.005, 0.05); // 2 s, a tenth as fast
    expect(was - left()).toBeCloseTo(0.2, 2);
  });
  it('does not make him lose a dare because he wants to see the replay', () => {
    const s = life(4, 2600); let left = 3; s.stream.throws = () => left;
    const take = () => { s.go('play'); s.until(() => !!s.stream.dares.now, 4000); s.stream.accept(); expect(s.stream.dares.now!.taken).toBe(true); return s.stream.followers; };
    let fans = take(); s.go('aftermath');
    expect(s.stream.dares.now).toBeNull(); expect(s.stream.followers).toBe(fans);
    fans = take(); left = 0; s.go('aftermath'); // out of throws, and nothing came of it
    expect(s.stream.followers).toBeLessThan(fans);
  });
});

describe('what the things do that he throws', () => {
  const says = (s: ReturnType<typeof life>, topic: Topic) => { const own = CHAT[topic].map((l) => l.split('|').pop()!); return s.said.some((t) => own.some((l) => new RegExp(`^${l.replace(/[.*+?^$()|[\]\\]/g, '\\$&').replace(/\{\w+\}/g, '.+')}$`).test(t))); };
  const at = new Vector3(), thing = (id: string) => ({ def: def(id) }) as Item;
  const cases: [Topic, string, (e: EventBus) => void][] = [
    ...(['stuck', 'inside', 'lap', 'clings', 'through'] as const).map((how): [Topic, string, (e: EventBus) => void] => [how, 'bowling-ball', (e) => e.emit('itemBoarded', { item: thing('bowling-ball'), vehicle: car(), how, pane: 'windshield', point: at })]),
    ...(['golf', 'egg', 'can'] as const).map((kind): [Topic, string, (e: EventBus) => void] => [kind, { golf: 'golf-balls', egg: 'eggs', can: 'vending-machine' }[kind], (e) => e.emit('pelletHit', { kind, vehicle: car(), point: at, speed: 20, burst: false })]),
    ['hooked', 'gnome', (e) => e.emit('itemHooked', { item: thing('gnome'), vehicle: car(), point: at })],
    ['yanked', 'gnome', (e) => e.emit('tetherPulled', { item: thing('gnome'), kind: 'bungee', point: at, force: 5e4 })],
    ['snapped', 'gnome', (e) => e.emit('tetherSnapped', { item: thing('gnome'), kind: 'bungee', point: at })],
    ['ghost', 'bedsheet', (e) => e.emit('itemBoarded', { item: thing('bedsheet'), vehicle: car(), how: 'clings', pane: 'windshield', point: at })],
    ['scramble', 'cash-bag', (e) => e.emit('cashGrabbed', { vehicle: car(), position: at, count: 4 })],
    ['glued', 'glue-drum', (e) => e.emit('carGlued', { vehicle: car(), item: thing('glue-drum'), point: at })],
    ['shoes', 'glue-drum', (e) => e.emit('personGlued', { vehicle: car(), position: at })],
    ['daubed', 'paint-can', (e) => e.emit('personDaubed', { vehicle: car(), seat: 0, position: at, color: 0x0f5fc4 })],
    ['slimed', 'slime', (e) => e.emit('personDaubed', { vehicle: car(), seat: 0, position: at, color: 0x5fd010 })],
    ['rockets', 'gnome', (e) => e.emit('rocketFired', { point: at, velocity: at, seconds: 0.5 })],
    ['smoke', 'gnome', (e) => e.emit('itemVents', { item: thing('gnome'), seconds: 9, what: 'smoke' })],
    ['gas', 'gnome', (e) => e.emit('itemVents', { item: thing('gnome'), seconds: 9, what: 'gas' })],
  ];
  it('gets chat talking, and is no miss, though the thing itself touched no car', () => {
    for (const [topic, id, does] of cases) {
      const s = life(); s.wait(5); s.throw(id); s.wait(1); does(s.events); s.wait(9);
      expect(says(s, topic), `${topic}: ${s.said}`).toBe(true); expect(says(s, 'miss'), topic).toBe(false);
    }
    const s = life(); s.wait(5); s.throw('watermelon'); s.wait(9); expect(says(s, 'miss')).toBe(true);
  });
  it('does not fall silent after a hit', () => {
    const s = life(); s.wait(5); s.stream.counts = false; s.throw('gnome'); s.events.emit('itemHooked', { item: thing('gnome'), vehicle: car(), point: at }); s.wait(40);
    const n = s.said.length; s.wait(60); expect(s.said.length).toBeGreaterThan(n + 5);
  });
  it('gives what hangs on a chain the time to swing back', () => {
    const s = life(), ball = CATALOG.find((d) => d.tether?.kind === 'chain')!; s.wait(5); s.throw(ball.id); s.wait(16);
    expect(says(s, 'miss')).toBe(false); s.wait(9); expect(says(s, 'miss')).toBe(true);
  });
  it('lets a trap lie in wait, and pays for it when somebody comes along', () => {
    for (const id of ['oil-drum', 'glue-drum', 'spike-strip', 'ducks', 'ramp', 'cash-bag']) { const s = life(); s.wait(5); s.throw(id); s.wait(18); expect(says(s, 'miss'), id).toBe(false); }
    const s = life(4, 2600); s.stream.owns = () => [def('glue-drum')]; s.until(() => !!s.stream.request?.item, 4000);
    const { bonus } = s.stream.request!, had = s.purse.got; s.throw('glue-drum'); s.wait(17); expect(s.stream.request).not.toBeNull();
    s.events.emit('carGlued', { vehicle: car(), item: thing('glue-drum'), point: at }); s.wait(9); expect(s.purse.got).toBeGreaterThanOrEqual(had + bonus);
  });
  it('counts the money they pick up', () => {
    const s = life(); s.wait(5); s.throw('cash-bag'); for (let i = 0; i < 12; i++) { s.wait(1); s.events.emit('cashGrabbed', { vehicle: car(), position: at, count: 5 }); }
    s.wait(5); expect(says(s, 'scramble')).toBe(true); expect(says(s, 'wad')).toBe(true); expect(s.stream.followers - FIRST_FANS).toBeLessThan(40);
  });
  it('does not count a golf ball on the road, and a bucket of them is one good thing, not eighty', () => {
    const one = (n: number) => { const s = life(); s.wait(5); s.throw('watermelon'); for (let i = 0; i < n; i++) s.events.emit('pelletHit', { kind: 'golf', vehicle: car(), point: at, speed: 20, burst: false }); return s.stream.followers; };
    const s = life(); s.wait(5); s.throw('watermelon'); s.events.emit('pelletHit', { kind: 'golf', vehicle: null, point: at, speed: 20, burst: false }); s.wait(9);
    expect(says(s, 'golf')).toBe(false); expect(one(80) - FIRST_FANS).toBeLessThan(5 * Math.max(3, one(1) - FIRST_FANS));
  });
});
