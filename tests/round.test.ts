import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { ambush, Bust, BUST, CHARGE, FARTS, LAND, LINE } from '../src/round/bust';
import { Cop } from '../src/round/cop';
import { isCaught, RoundRules, THROWS } from '../src/round/rules';
import { sit } from '../src/round/seat';
import { Stance } from '../src/round/stance';
import { footing, planRoute, REST, Runner, TOP, VAULT } from '../src/round/runner';
import { SPECS } from '../src/vehicles/spec';
import { Vehicle } from '../src/vehicles/vehicle';
import { BRIDGE, RAIL_X, SHOULDER_X } from '../src/world/road';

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

describe('whether they got him', () => {
  it('is up to the drive, also after a chase', () => {
    expect(isCaught('away', true)).toBe(false);
    expect(isCaught('caught', true)).toBe(true);
    expect([isCaught(undefined, true), isCaught(undefined, false)]).toEqual([true, false]);
  });
});

describe('the getaway', () => {
  const trunks = Array.from({ length: 160 }, (_, i) => ({ x: (i % 2 ? -1 : 1) * (32 + ((i * 37) % 70)), z: ((i * 53) % 170) - 85, r: 0.25 })).filter((t) => Math.abs(t.z) > 14);
  it('leaves by the nearest end, misses every tree and comes down to the guard rail where the traffic drives away', () => {
    for (const x of [-22, -6, 3, 20]) for (const z of [-4.4, 4.4]) for (const away of [38, 74, 130]) {
      const { points, offBridge } = planRoute(new Vector3(x, 0, z), trunks, away), end = points[points.length - 1], side = x >= 0 ? 1 : -1;
      expect(end.x * side).toBeCloseTo(RAIL_X + VAULT, 1);
      expect(end.z).toBeCloseTo(-side * away, 1);
      expect(end.y).toBeLessThan(0.1);
      for (const p of points.slice(0, offBridge)) expect(Math.abs(p.z)).toBeLessThan(BRIDGE.halfWidth - 0.2);
      for (const [i, p] of points.entries()) {
        if (i) expect(Math.hypot(p.x - points[i - 1].x, p.z - points[i - 1].z)).toBeLessThan(1.5);
        if (i > offBridge) expect(p.x * side).toBeGreaterThan(RAIL_X + 0.5);
        for (const t of trunks) expect(Math.hypot(p.x - t.x, p.z - t.z)).toBeGreaterThan(0.6);
      }
    }
  });
  it('can be told which end to run for, away from a patrol car', () => {
    for (const x of [-6.4, -20, 12]) for (const side of [1, -1] as const) {
      const { points, offBridge } = planRoute(new Vector3(x, 0, -4.45), trunks, 60, footing, null, side), end = points[points.length - 1];
      expect(end.x * side).toBeCloseTo(RAIL_X + VAULT, 1);
      expect(end.z).toBeCloseTo(-side * 60, 1);
      expect(points[offBridge].x * side).toBeGreaterThan(BRIDGE.reach);
    }
  });
  it('plants its feet, keeps its bones and never sinks into the ground', () => {
    const r = new Runner(), thigh = new Vector3(...REST.hip).distanceTo(new Vector3(...REST.knee));
    r.stand(-6.4, -4.45, Math.PI);
    r.skip(planRoute(r.pos, trunks, 38));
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
  it('turns a cartwheel on its hands and skips on', () => {
    const r = new Runner(), up = new Vector3();
    r.stand(-6.4, -4.45, Math.PI);
    r.skip(planRoute(r.pos, trunks, 38));
    for (let i = 0; i < 120; i++) r.update(1 / 60);
    r.cartwheel();
    let lowest = 1, hands = 0, slid = 0, from = 0;
    const last = [new Vector3(), new Vector3()], down = [false, false], arm = new Vector3(...REST.elbow).distanceTo(new Vector3(...REST.wrist));
    for (let i = 0; i < 60 * 3; i++) {
      const was = r.upsideDown;
      r.update(1 / 60);
      if (r.upsideDown && !was) from = r.along;
      const j = r.joints;
      lowest = Math.min(lowest, up.set(0, 1, 0).applyQuaternion(j.chest.q).y);
      expect(j.foreL.p.distanceTo(j.handL.p)).toBeCloseTo(arm, 2);
      [j.handL, j.handR].forEach((h, k) => {
        const low = h.p.y - footing(h.p.x, h.p.z) < 0.1;
        expect(h.p.y - footing(h.p.x, h.p.z)).toBeGreaterThan(0.03);
        if (low && down[k]) { hands++; slid = Math.max(slid, Math.hypot(h.p.x - last[k].x, h.p.z - last[k].z)); }
        down[k] = low; last[k].copy(h.p);
      });
    }
    expect(lowest).toBeLessThan(-0.8);
    expect(hands).toBeGreaterThan(15);
    expect(slid).toBeLessThan(0.05);
    expect(r.along - from).toBeGreaterThan(3);
    expect(r.upsideDown).toBe(false);
    expect(up.set(0, 1, 0).applyQuaternion(r.joints.chest.q).y).toBeGreaterThan(0.9);
  });
});

describe('the policeman', () => {
  const trunks = Array.from({ length: 60 }, (_, i) => ({ x: -40 - ((i * 37) % 40), z: ((i * 53) % 120) - 85, r: 0.25 }));
  it('brings him down in time with the sound, and sits on his head', () => {
    const r = new Runner(), cop = new Cop(null);
    r.stand(-6.4, -4.45, Math.PI);
    r.skip(planRoute(r.pos, trunks, 38));
    r.skipTo(r.route!.offBridge + 8);
    const trap = ambush((m) => r.sample(m, new Vector3()), r.along, r.along + 8, trunks, footing, new Vector3(0, 0, 0)), b = new Bust(r, cop, footing), s = cop.stance;
    b.start(r.sample(trap.along), trap.yaw);
    for (let t = -13; t <= 4; t++) { const p = b.place(t, 0, 0, new Vector3()); for (const q of trunks) expect(Math.hypot(p.x - q.x, p.z - q.z)).toBeGreaterThan(0.6); }
    const head = b.head(new Vector3()), above = (p: Vector3) => p.y - footing(p.x, p.z);
    const step = 1 / 60;
    for (let t = -CHARGE; t < BUST; t += step) {
      b.update(step); r.update(step);
      for (const j of Object.values(r.joints)) expect(Number.isFinite(j.p.x + j.p.y + j.p.z + j.q.w)).toBe(true);
      for (const e of [...s.ends, s.hips]) { expect(Number.isFinite(e.x + e.y + e.z)).toBe(true); expect(above(e)).toBeGreaterThan(0.03); }
      if (b.t > LAND && b.t < LAND + 0.03) expect(above(r.joints.pelvis.p)).toBeLessThan(0.25);
      if (b.t > 4 && b.t < 5.8) {
        expect(Math.hypot(s.hips.x - head.x, s.hips.z - head.z)).toBeLessThan(0.15);
        expect(s.hips.y - head.y).toBeLessThan(0.4);
        expect(Math.hypot(r.joints.head.p.x - head.x, r.joints.head.p.z - head.z)).toBeLessThan(0.3);
      }
    }
  });
});

describe('his one line', () => {
  it('comes before the fart, to the camera, wherever that stands', () => {
    expect(LINE.at + LINE.seconds).toBeLessThan(FARTS[0].at);
    for (const side of [1, -1]) {
      const r = new Runner(), cop = new Cop(null), b = new Bust(r, cop, () => 0), face = new Vector3(), to = new Vector3();
      r.place(5, 60, 0.4); b.start(new Vector3(5, 0, 60), 0.4); b.lens = side;
      b.place(3.75, side * 2.9, 1, b.eye);
      while (b.t < LINE.at + LINE.seconds) {
        b.update(1 / 60); r.update(1 / 60);
        if (b.t < LINE.at) continue;
        const [left, up] = cop.gaze;
        face.set(Math.sin(left) * Math.cos(up), Math.sin(up), Math.cos(left) * Math.cos(up)).applyQuaternion(cop.stance.head);
        to.copy(b.eye).sub(cop.stance.hips); to.y -= 0.72;
        expect(face.angleTo(to)).toBeLessThan(0.12);
      }
      b.update(FARTS[0].at + 0.3 - b.t);
      expect(cop.gaze).toEqual([0, 0]);
    }
  });
});

describe('at the wheel', () => {
  it('sits in every kind of car, on both sides of the road, with both hands on the wheel however it is turned', () => {
    const r = new Runner(), p = new Vector3();
    for (const spec of SPECS) for (const dir of [1, -1] as const) for (const steer of [-0.4, 0, 0.4]) {
      const car = new Vehicle(spec, 0xffffff);
      car.place(-dir * SHOULDER_X, dir * 34, dir > 0 ? 0 : Math.PI, 0);
      r.stand(0, 4, 0);
      r.downed = true; r.held = 1; r.hold = sit(car, new Stance(), 0, steer);
      r.update(1 / 60);
      const { handL, handR, head, pelvis } = r.joints, [x, y, z] = spec.seat;
      expect(car.toLocal(pelvis.p, p).distanceTo(new Vector3(x, y, z))).toBeLessThan(0.1);
      for (const [i, h] of [handL, handR].entries()) expect(h.p.distanceTo(r.hold.ends[i])).toBeLessThan(0.03);
      expect(car.toLocal(head.p, p).y).toBeLessThan(spec.height - 0.2);
      expect(p.y).toBeGreaterThan(y + 0.45);
    }
  });
});
