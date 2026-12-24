import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { RoundRules, THROWS } from '../src/round/rules';
import { footing, planRoute, REST, Runner, TOP } from '../src/round/runner';
import { BRIDGE } from '../src/world/road';

describe('round pacing', () => {
  const play = (f: (r: RoundRules) => void) => { const r = new RoundRules(); r.start(); f(r); return r; };
  it('never ends before anything was hit', () => {
    const r = play((q) => { q.thrown(1); q.thrown(2); });
    expect(r.verdict(200)).toBe(null);
  });
  it('hands the throws back when they all missed', () => {
    const r = play((q) => { for (let i = 0; i < THROWS; i++) q.thrown(i); });
    expect(r.verdict(THROWS + 1)).toBe(null);
    expect(r.verdict(THROWS + 5)).toBe('missed');
    r.refill();
    expect(r.left).toBe(THROWS);
    expect(r.verdict(THROWS + 6)).toBe(null);
  });
  it('lets a pile-up finish before leaving', () => {
    const r = play((q) => { q.thrown(0); q.thrown(1); for (let i = 0; i < 4; i++) q.crashed(2 + i, 20); });
    for (let t = 5; t < 12; t++) { r.bang(t, 10); expect(r.verdict(t + 0.5)).toBe(null); }
    expect(r.verdict(16)).toBe('aftermath');
  });
  it('does not wait forever once the throws are gone', () => {
    const r = play((q) => { q.crashed(0, 9); for (let i = 0; i < THROWS; i++) q.thrown(i); });
    for (let t = 5; t < 25; t += 0.5) r.bang(t, 10);
    expect(r.verdict(25)).toBe('aftermath');
  });
  it('gives a player with throws left time to use them', () => {
    const r = play((q) => { q.thrown(0); q.crashed(1, 20); });
    expect(r.verdict(10)).toBe(null);
    expect(r.verdict(21)).toBe('aftermath');
  });
});

describe('the getaway', () => {
  const trunks = Array.from({ length: 160 }, (_, i) => ({ x: (i % 2 ? -1 : 1) * (32 + ((i * 37) % 70)), z: ((i * 53) % 170) - 85, r: 0.25 })).filter((t) => Math.abs(t.z) > 14);
  it('leaves by the nearest end, misses every tree and ends in the woods', () => {
    for (const x of [-22, -6, 3, 20]) for (const z of [-4.4, 4.4]) {
      const { points, offBridge } = planRoute(new Vector3(x, 0, z), trunks), end = points[points.length - 1];
      expect(Math.sign(end.x)).toBe(x >= 0 ? 1 : -1);
      expect(Math.abs(end.x)).toBeGreaterThan(55);
      for (const p of points.slice(0, offBridge)) expect(Math.abs(p.z)).toBeLessThan(BRIDGE.halfWidth - 0.2);
      for (const p of points) for (const t of trunks) expect(Math.hypot(p.x - t.x, p.z - t.z)).toBeGreaterThan(0.6);
    }
  });
  it('plants its feet, keeps its bones and never sinks into the ground', () => {
    const r = new Runner(), thigh = new Vector3(...REST.hip).distanceTo(new Vector3(...REST.knee));
    r.stand(-6.4, -4.45, Math.PI);
    r.skip(planRoute(r.pos, trunks));
    const last = [r.joints.footL.p.clone(), r.joints.footR.p.clone()];
    let slid = 0, planted = 0;
    for (let i = 0; i < 60 * 12; i++) {
      r.update(1 / 60);
      const j = r.joints;
      for (const b of Object.values(j)) expect(Number.isFinite(b.p.x + b.p.y + b.p.z + b.q.x + b.q.w)).toBe(true);
      expect(j.thighL.p.distanceTo(j.shinL.p)).toBeCloseTo(thigh, 2);
      expect(j.pelvis.p.y - r.pos.y).toBeGreaterThan(0.7);
      [j.footL, j.footR].forEach((f, k) => {
        const g = footing(f.p.x, f.p.z);
        expect(f.p.y - g).toBeGreaterThan(0.02);
        // Flat on the ground: it must not move until the heel lifts.
        if (f.p.y - g < 0.094 && last[k].y - footing(last[k].x, last[k].z) < 0.094) { planted++; slid = Math.max(slid, Math.hypot(f.p.x - last[k].x, f.p.z - last[k].z)); }
        last[k].copy(f.p);
      });
    }
    expect(r.speed).toBeGreaterThan(TOP * 0.8);
    expect(planted).toBeGreaterThan(20);
    expect(slid).toBeLessThan(0.05);
  });
});
