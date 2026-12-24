import { Quaternion, Scene, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { mulberry, type GameContext } from '../src/core/context';
import { EventBus } from '../src/core/events';
import { DriverSystem } from '../src/drivers/drivers';
import { H, PhysicsWorld } from '../src/physics/world';
import { Witness } from '../src/round/incident';
import { planReplay, Replay } from '../src/round/replay';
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
    expect(names({ strike, smashes: [], bangs: [] })).not.toContain('Airbag');
    const at = new Vector3(-5, 0.5, 0), smashes = [t - 0.05, t + 1.5].map((s) => ({ t: s, car: strike.car, other: null, at, impulse: 9000 }));
    expect(names({ strike, smashes, bangs: [{ t, car: strike.car, glasses: true }] }).slice(3)).toEqual(['Into the barrier', 'Airbag', 'Into the barrier']);
    // The camera stays inside the car, level with the face.
    const shot = planReplay({ strike, smashes, bangs: [{ t, car: strike.car, glasses: true }] }, a.tape, {}, new Vector3(0, 1, 0)).find((p) => p.name === 'Airbag')!;
    a.tape.open(a.ctx); a.tape.seek(a.ctx, t);
    const view = { pos: new Vector3(), look: new Vector3(), fov: 0 }; shot.look(t, 0, view);
    const p = strike.car.toLocal(view.pos, new Vector3()), s = strike.car.spec;
    expect(Math.abs(p.x)).toBeLessThan(s.width / 2 - 0.15); expect(p.y).toBeLessThan(s.height); expect(p.y).toBeGreaterThan(s.beltY - 0.1);
    a.tape.close(a.ctx);
  }, 60000);

  it('finds nothing to show when nothing was hit', () => {
    expect(new Witness().pick(0, 30)).toBe(null);
  });
});
