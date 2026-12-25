import { describe, expect, it } from 'vitest';
import { mulberry } from '../src/core/context';
import { Flinch, type Reflex } from '../src/drivers/flinch';

const DT = 1 / 60;

/** A driver and `n - 1` passengers. */
function car(seed: number, n: number) {
  const r = mulberry(seed), all = Array.from({ length: n }, () => new Flinch(r())), nerve = all.map(() => r());
  for (const f of all) f.mates = all.filter((o) => o !== f);
  /** Runs `seconds` with everyone feeling the same, and notes who does what when. */
  const run = (from: number, seconds: number, dread: (t: number) => number, limp = false) => {
    const log = all.map(() => ({ arms: [null, null] as (number | null)[], reflex: null as Reflex | null, from: null as number | null, down: from }));
    let both = 0;
    for (let t = from; t < from + seconds; t += DT) {
      all.forEach((f, i) => {
        f.step(t, { nerve: nerve[i], driving: i === 0, dread: dread(t), busy: false, limp, dazed: false });
        if (f.reflex) { log[i].reflex ??= f.reflex; log[i].from ??= t; log[i].down = t; }
        f.arms.forEach((a, k) => { if (a) log[i].arms[k] ??= t; });
      });
      if (all.filter((f) => f.arms[0] || f.arms[1]).length > 1) both++;
    }
    return { log, both };
  };
  return { all, nerve, run };
}
/** Something lands at `hit`: the same fear for everybody. */
const falling = (hit: number) => (t: number) => (t > hit + 0.4 ? 0 : Math.min(1, Math.max(0, 1.25 - (hit - t) * 1.6)));

describe('people in one car who are frightened by the same thing', () => {
  it('each do it at their own moment, and hardly ever two with their arms up', () => {
    const kinds = new Map<Reflex, number>(); let apart = 0, pairs = 0, together = 0, people = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const { log, both } = car(seed, 3).run(0, 4, falling(1.5));
      if (both) together++;
      for (const p of log) { people++; expect(p.reflex).not.toBeNull(); expect(p.down).toBeLessThan(3.2); kinds.set(p.reflex!, (kinds.get(p.reflex!) ?? 0) + 1); }
      log.forEach((a, i) => log.slice(i + 1).forEach((b) => { pairs++; if (Math.abs(a.from! - b.from!) > 0.07) apart++; }));
      // Even both arms of one person are not a pair of wipers.
      for (const { arms: [l, r] } of log) if (l !== null && r !== null) expect(Math.abs(l - r)).toBeGreaterThan(0.03);
    }
    expect(together).toBe(0); expect(apart / pairs).toBeGreaterThan(0.9);
    expect(kinds.size).toBe(5);
    expect(kinds.get('cover')! / people).toBeLessThan(0.15);
    expect((kinds.get('cover')! + kinds.get('shield')!) / people).toBeLessThan(0.35);
  });

  it('are startled one after the other by a crash nobody saw coming', () => {
    let late = 0, spread = 0;
    for (let seed = 1; seed <= 100; seed++) {
      const { all, nerve, run } = car(seed, 3);
      all.forEach((f, i) => f.hit(0, 5, { nerve: nerve[i], driving: i === 0 }));
      const from = run(0, 4, () => 0).log.map((p) => p.from!).sort((a, b) => a - b);
      if (from[0] >= 0.1) late++;
      if (from[2] - from[0] > 0.15) spread++;
    }
    expect(late).toBe(100); expect(spread).toBeGreaterThan(90);
  });

  it('keep their hands down for a knock, when they are out cold, and in the tenth bump of a pile-up', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const { all, nerve, run } = car(seed, 2), hit = (t: number, dv: number) => all.forEach((f, i) => f.hit(t, dv, { nerve: nerve[i], driving: i === 0 }));
      hit(0, 0.6); expect(run(0, 2, () => 0).log.every((p) => p.reflex === null)).toBe(true);
      hit(2, 9); expect(run(2, 3, () => 0, true).log.every((p) => p.reflex === null)).toBe(true);
      // Bumped every half second for eight seconds: up at most a few times, never all the while.
      const up = all.map(() => 0);
      for (let t = 10; t < 18; t += 0.5) { hit(t, 3); run(t, 0.5, () => 0); all.forEach((f, i) => { if (f.reflex) up[i]++; }); }
      for (const n of up) expect(n).toBeLessThan(14);
    }
  });
});
