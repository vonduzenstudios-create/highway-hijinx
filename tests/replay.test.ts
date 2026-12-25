import { Quaternion, Scene, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { mulberry, type GameContext } from '../src/core/context';
import { EventBus } from '../src/core/events';
import { DriverSystem } from '../src/drivers/drivers';
import { H, PhysicsWorld } from '../src/physics/world';
import { Witness } from '../src/round/incident';
import { entered } from '../src/round/chase';
import { planReplay, Replay } from '../src/round/replay';
import type { View } from '../src/round/shots';
import { Tape } from '../src/round/tape';
import { CATALOG } from '../src/throwing/catalog';
import { Item } from '../src/throwing/item';
import { DamageSystem } from '../src/vehicles/damage';
import { Traffic } from '../src/vehicles/traffic';
import type { Vehicle } from '../src/vehicles/vehicle';
import { addStatics } from '../src/world/road';

/** A round without a screen: a washing machine lands on a car, and the tape runs. */
function round() {
  const ctx = {
    scene: new Scene(), events: new EventBus(), physics: new PhysicsWorld(), vehicles: [], items: [], time: 0, timeScale: 1, random: mulberry(5),
  } as unknown as GameContext;
  addStatics(ctx.physics);
  const drivers = new DriverSystem(), traffic = new Traffic(), damage = new DamageSystem();
  traffic.init(ctx); drivers.init(ctx);
  const heard: { kind: string; t: number }[] = [], stage = { effects: new EventBus(), audio: new EventBus() };
  stage.audio.on('itemHitVehicle', () => heard.push({ kind: 'hit', t: ctx.time }));
  const fleet = { add: (v: Vehicle) => { v.slot = 1; }, remove: (v: Vehicle) => { v.slot = -1; } };
  const tape = new Tape({ fleet, items: {}, drivers: {}, wreckage: damage, stage } as never), witness = new Witness();
  tape.listen(ctx.events); witness.listen(ctx.events, () => ctx.time);
  const run = (sec: number) => {
    for (const end = ctx.time + sec; ctx.time < end; ctx.time += 16 * H) {
      drivers.preStep(ctx, 16 * H); traffic.preStep(ctx, 16 * H);
      ctx.physics.step(16);
      traffic.postStep(ctx, 16 * H); damage.postStep(ctx, 16 * H);
      for (const i of ctx.items) { i.sync(); i.age += 16 * H; if (i.age > 0.6) i.airborne = false; }
      tape.record(ctx);
    }
  };
  const near = () => ctx.vehicles.find((c) => c.dir > 0 && c.lane === 1 && c.position.z > -60 && c.position.z < -30);
  while (!near()) run(0.1);
  const v = near()!, i = new Item(CATALOG.find((d) => d.id === 'washing-machine')!), p = v.toWorld(0.2, 0, 0.9).addScaledVector(v.velocity, 0.6);
  p.y = 1.3 + 4 * 0.6 + 4.9 * 0.36;
  i.launch(p, new Quaternion(), new Vector3(0, -4, 0), new Vector3(1, 2, 0));
  ctx.items.push(i); ctx.physics.add(i.body);
  ctx.events.emit('itemThrown', { item: i } as never);
  run(1.5);
  damage.panels.detach(ctx, v, v.parts.find((q) => q.name === 'hood')!, new Vector3(1, 3, 0));
  run(2.5);
  const lying = () => damage.panels.list.map((p) => [...p.matrix.elements, ...p.body.x]);
  return { ctx, run, tape, witness, car: v, item: i, heard, damage, lying };
}
const state = (ctx: GameContext) => ctx.vehicles.map((v) => [...v.matrix.elements, ...v.body.x, v.speed, v.damage, v.dents.length, v.brokenGlass, v.fire, v.soot, v.parts.map((p) => [p.state, p.angle, p.buckle, p.rate])]);

describe('the instant replay', () => {
  it('shows what happened, then hands back a world that carries on as if nothing had', () => {
    const a = round(), b = round(), { ctx, tape, witness } = a;
    const what = witness.pick(tape.start, tape.end)!;
    expect(what.strike.item).toBe(a.item);
    expect(what.strike.car).toBe(a.car);
    const lay = a.lying(), before = state(ctx), wrecked = a.car.damage;
    expect(before).toEqual(state(b.ctx));

    tape.open(ctx);
    const plan = planReplay(what, tape, {}, new Vector3(0, 1, 0)), show = new Replay(plan, tape, {}, () => {});
    expect(plan.map((p) => p.name).slice(0, 3)).toEqual(['Going down', 'The driver', 'Roadside']);
    let intact = false, moved = false, seconds = 0;
    const seen = new Set<string>();
    while (!show.done && seconds < 60) {
      show.step(ctx, 1 / 30); seconds += 1 / 30;
      if (show.done) break;
      const view = show.aim(1 / 30);
      expect(Number.isFinite(view.pos.lengthSq() + view.look.lengthSq() + view.fov)).toBe(true);
      expect(view.pos.y).toBeGreaterThan(0.3);
      if (ctx.time < what.strike.t - 0.1) intact ||= a.car.damage < wrecked;
      seen.add(show.angle!.name);
      if (a.lying().some((l, i) => l[12] !== lay[i][12])) moved = true;
    }
    expect(intact).toBe(true);
    expect(lay.length).toBeGreaterThan(0);
    expect(moved).toBe(true);
    expect(seconds).toBeLessThan(40);
    // Every one of the first three angles covers the blow, and it is heard each time.
    expect(a.heard.length).toBeGreaterThanOrEqual(3);

    tape.close(ctx);
    expect(state(ctx)).toEqual(before);
    expect(a.lying()).toEqual(lay);
    a.run(2); b.run(2);
    expect(state(ctx)).toEqual(state(b.ctx));
  }, 60000);

  it('shows an airbag from beside the driver, right after the crash that fired it', () => {
    const a = round(), what = a.witness.pick(a.tape.start, a.tape.end)!, { strike } = what, t = strike.t + 1;
    const names = (i: typeof what) => planReplay(i, a.tape, {}, new Vector3(0, 1, 0)).map((p) => p.name);
    expect(names({ strike, smashes: [], bangs: [], flights: [], burns: [] })).not.toContain('Airbag');
    const at = new Vector3(-5, 0.5, 0), smashes = [t - 0.05, t + 1.5].map((s) => ({ t: s, car: strike.car, other: null, at, impulse: 9000 }));
    expect(names({ strike, smashes, bangs: [{ t, car: strike.car, glasses: true }], flights: [], burns: [] }).slice(3)).toEqual(['Into the barrier', 'Airbag', 'Into the barrier']);
    // The camera stays inside the car, level with the face.
    const shot = planReplay({ strike, smashes, bangs: [{ t, car: strike.car, glasses: true }], flights: [], burns: [] }, a.tape, {}, new Vector3(0, 1, 0)).find((p) => p.name === 'Airbag')!;
    a.tape.open(a.ctx); a.tape.seek(a.ctx, t);
    const view = { pos: new Vector3(), look: new Vector3(), fov: 0 }; shot.look(t, 0, view);
    const p = strike.car.toLocal(view.pos, new Vector3()), s = strike.car.spec;
    expect(Math.abs(p.x)).toBeLessThan(s.width / 2 - 0.15); expect(p.y).toBeLessThan(s.height); expect(p.y).toBeGreaterThan(s.beltY - 0.1);
    a.tape.close(a.ctx);
  }, 60000);

  it('goes on to every other hard collision, and Space moves to the next', () => {
    const a = round(), { strike } = a.witness.pick(a.tape.start, a.tape.end)!, sun = new Vector3(0, 1, 0), at = new Vector3(-5, 0.5, 0);
    const w = new Witness(), bang = (t: number, impulse: number) => w.smashes.push({ t, car: strike.car, other: a.ctx.vehicles.find((v) => v !== strike.car)!, at, impulse });
    w.strikes.push(strike);
    const t = strike.t + 0.1;
    bang(t, 5000); bang(t + 1, 2000); bang(t + 2, 9000); bang(t + 2.95, 3000); bang(t + 3, 200);
    const what = w.pick(a.tape.start, a.tape.end)!;
    expect(what.smashes.map((s) => s.impulse)).toEqual([5000, 2000, 9000, 3000]);
    a.tape.open(a.ctx);
    const show = new Replay(planReplay(what, a.tape, {}, sun), a.tape, {}, () => {}), names: string[] = [];
    while (!show.done && names.length < 20) { show.step(a.ctx, 1 / 60); if (show.angle) names.push(show.angle.name); show.skip(); }
    expect(names).toEqual(['Going down', 'The driver', 'Roadside', 'Impact', 'Impact', 'Impact', 'Impact']);
    a.tape.close(a.ctx);
  }, 60000);

  it('follows someone who is thrown out until they lie still, past everything in the way', () => {
    const a = round(), what = a.witness.pick(a.tape.start, a.tape.end)!, { strike } = what, w = a.witness, t0 = strike.t + 0.6;
    // Over the bonnet at 16 m/s, a bounce, and a slide.
    const start = a.tape.place(strike.car, t0)!.clone().add(new Vector3(0, 1.4, 2)), u = (t: number) => t - t0;
    const body = (_: unknown, out: Vector3, t = a.ctx.time) => { const s = Math.min(1.9, u(t)); out.copy(start); out.z += 16 * s - 4 * s * s; out.y = Math.max(0.2, start.y + 3 * s - 4.9 * s * s); return true; };
    const at = new Vector3();
    a.ctx.time = t0; body(null, at); w.flights.push({ t: t0, car: strike.car, seat: 0, path: [{ t: t0, p: at.clone() }], landed: t0 + 0.95, rest: null });
    for (let t = t0; t < a.tape.end; t += 1 / 60) { expect(w.waiting(t) || t > t0 + 2.5).toBe(true); w.watch(t, (_, out) => body(null, out, t)); }
    const f = w.flights[0], end = a.tape.end;
    if (end > t0 + 2.6) { expect(f.rest).toBeGreaterThan(t0 + 1.5); expect(f.rest).toBeLessThan(t0 + 2.1); }
    const plan = planReplay({ ...what, flights: [f] }, a.tape, { body }, new Vector3(0, 1, 0)), shot = plan.find((p) => p.name === 'Thrown out')!;
    a.tape.open(a.ctx);
    const view: View = { pos: new Vector3(), look: new Vector3(), fov: 0 }, was = new Vector3();
    let hidden = 0, n = 0;
    for (let t = shot.from; t < shot.to; t += 1 / 60) {
      a.tape.seek(a.ctx, t); shot.look(t, n ? 1 / 60 : 0, view);
      if (t > t0) body(null, at); else at.copy(start);
      expect(view.pos.distanceTo(at)).toBeLessThan(8); expect(view.pos.y).toBeGreaterThan(0.4); expect(view.look.distanceTo(at)).toBeLessThan(1.2);
      // Never jumps, and is hardly ever inside a car or behind one.
      if (n++) expect(view.pos.distanceTo(was)).toBeLessThan(1);
      was.copy(view.pos);
      for (const b of a.tape.boxes(t)) { expect(entered(b, view.pos, at, 0)).not.toBe(0); if (t > t0 + 0.3 && entered(b, view.pos, at, -0.05) < 0.9) { hidden++; break; } }
    }
    expect(hidden / n).toBeLessThan(0.2);
    a.tape.close(a.ctx);
  }, 60000);

  it('keeps what was pinned however long the round lasts', () => {
    const a = round(), t = a.ctx.time;
    a.tape.pin(t - 2, t - 1);
    a.run(33);
    expect(a.tape.has(t - 1.9, t - 1.1)).toBe(true);
    expect(a.tape.has(t - 0.8, t - 0.2)).toBe(false);
    expect(a.tape.start).toBeGreaterThan(t - 1);
  }, 90000);

  it('finds nothing to show when nothing was hit', () => {
    expect(new Witness().pick(0, 30)).toBe(null);
  });
});
