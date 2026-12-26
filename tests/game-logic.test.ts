import { Euler, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { mulberry, type GameContext } from '../src/core/context';
import { EventBus } from '../src/core/events';
import { DriverBrain } from '../src/drivers/brain';
import { H, PhysicsWorld } from '../src/physics/world';
import { CATALOG } from '../src/throwing/catalog';
import { Item } from '../src/throwing/item';
import { launchPoint, leanOut, throwSpeed, windUp } from '../src/throwing/player';
import { DamageSystem } from '../src/vehicles/damage';
import { SPECS } from '../src/vehicles/spec';
import { Vehicle } from '../src/vehicles/vehicle';
import { addStatics, BRIDGE, laneX } from '../src/world/road';

/** The simulation without a screen: cars, drivers, items and damage. */
function rig(cars: Vehicle[], items: Item[] = [], seed = 1) {
  const ctx = {
    events: new EventBus(), physics: new PhysicsWorld(), vehicles: cars, items, time: 0, timeScale: 1, random: mulberry(seed),
  } as unknown as GameContext;
  const damage = new DamageSystem(), brains = cars.map((c) => new DriverBrain(c, ctx));
  for (const o of [...cars, ...items]) ctx.physics.add(o.body);
  const run = (sec: number, drive = true) => {
    for (let t = 0; t < sec; t += 16 * H) {
      if (drive) for (const b of brains) b.think(ctx, 16 * H);
      for (const c of cars) c.preStep(16 * H);
      ctx.physics.step(16);
      for (const c of cars) c.postStep(16 * H);
      damage.postStep(ctx, 16 * H);
      for (const i of items) i.sync();
      ctx.time += 16 * H;
    }
  };
  return { ctx, brains, run };
}
const car = (z: number, speed: number, lane = 1) => {
  const v = new Vehicle(SPECS[0], 0);
  v.lane = lane; v.place(laneX(lane, 1), z, 0, speed);
  return v;
};
const at = (id: string, p: Vector3, v = new Vector3()) => {
  const i = new Item(CATALOG.find((d) => d.id === id)!);
  i.launch(p, new Quaternion(), v, new Vector3());
  return i;
};

describe('drivers', () => {
  it('hold their lane and speed on an open road', () => {
    const c = car(-300, 30), { run } = rig([c]);
    run(8);
    expect(Math.abs(c.position.x - laneX(1, 1))).toBeLessThan(0.5);
    expect(c.speed).toBeGreaterThan(24);
    expect(c.driven).toBe(true);
  });
  it('queue behind a slower car without hitting it', () => {
    const a = car(0, 30), b = car(-60, 32), { run } = rig([a, b]);
    a.controls.brake = 0;
    run(15);
    expect(a.driven && b.driven).toBe(true);
  });
  it('take a human moment before reacting to a wall of stopped cars', () => {
    const stopped = [0, 1, 2].map((l) => { const s = car(0, 0, l); s.crashed = true; s.engineAlive = false; return s; });
    const c = car(-75, 31), { run, brains, ctx } = rig([c, ...stopped]);
    let reacted = -1;
    ctx.events.on('driverReacted', (e) => { if (e.vehicle === c && (e.kind === 'brake' || e.kind === 'swerve') && reacted < 0) reacted = ctx.time; });
    run(5);
    expect(reacted).toBeGreaterThan(0.3);
    expect(brains[0].traits.reaction).toBeGreaterThan(0.4);
    expect(c.speed).toBeLessThan(3);
  });
});

describe('items', () => {
  it('rest on the road without sinking or jittering', () => {
    for (const d of CATALOG) {
      const i = at(d.id, new Vector3(0, 1.2, 0)), { run } = rig([], [i]);
      run(6);
      expect(i.position.y, d.id).toBeGreaterThan(0.02);
      expect(i.position.y, d.id).toBeLessThan(Math.max(0.6, ...d.spheres.map(([, y, , r]) => y + r + 0.05)));
      expect(i.velocity.length(), d.id).toBeLessThan(0.5);
    }
  });
  it('never pass through a moving car roof', () => {
    // The air holds up the light ones: they come down too late for this aim.
    for (const d of CATALOG.filter((q) => !q.air)) for (const dx of [-0.3, 0, 0.25]) {
      const c = car(0, 28), t = 0.3;
      const i = at(d.id, c.toWorld(dx, 1.4 + d.size + 6 * t + 4.9 * t * t, 28 * t), new Vector3(0, -6, 0));
      let hits = 0;
      const { run, ctx } = rig([c], [i]);
      ctx.events.on('itemHitVehicle', () => hits++);
      run(0.6, false);
      expect(hits, `${d.id} at ${dx}`).toBeGreaterThan(0);
      const l = c.toLocal(i.position);
      expect(Math.abs(l.x) < 0.7 && Math.abs(l.z) < 2 && l.y < 1 && l.y > 0.2, `${d.id} inside car`).toBe(false);
    }
  });
  it('breaks a windshield with a cinder block', () => {
    const c = car(0, 30), t = 0.3;
    const i = at('cinder-block', c.toWorld(0.2, 1.35 + 6 * t + 4.9 * t * t, 0.7 + 30 * t), new Vector3(0, -6, 0));
    const { run } = rig([c], [i]);
    run(0.6, false);
    expect(c.brokenGlass & 1).toBe(1);
    expect(c.crashed).toBe(true);
  });
  it('leave the road no faster than their restitution allows', () => {
    for (const id of ['washing-machine', 'cinder-block', 'watermelon']) {
      const i = at(id, new Vector3(0, 7, 0), new Vector3(0, 0, 12)), { run } = rig([], [i]);
      let down = 0, up = 0;
      for (let t = 0; t < 3; t += 1 / 60) { run(1 / 61); down = Math.min(down, i.velocity.y); up = Math.max(up, i.velocity.y); }
      expect(down, id).toBeLessThan(-10);
      expect(up / -down, id).toBeLessThan(0.15);
    }
  });
  it('land heavily whichever way they fall, and keep their speed sane', () => {
    for (const id of ['washing-machine', 'cinder-block', 'anvil', 'safe', 'microwave', 'pallet', 'bottle']) for (let k = 0; k < 6; k++) {
      const d = CATALOG.find((c) => c.id === id)!, i = new Item(d), w = new PhysicsWorld(), p = new Vector3(), n = new Vector3();
      const q = new Quaternion().setFromAxisAngle(p.set(Math.sin(k), Math.cos(k * 2), Math.sin(k * 3 + 1)).normalize(), k * 1.3);
      i.launch(new Vector3(0, 7.8, 0), q, new Vector3(0, 1, -6), new Vector3(-3, (k % 3) - 1, 1));
      w.add(i.body);
      let top = 0;
      for (let t = 0; t < 4; t += 8 * H) {
        w.step(8); i.sync();
        const c = w.contacts[0];
        if (c && c.impulse / d.mass > 1.2) i.crumple(p.set(c.x, c.y, c.z), n.set(c.nx, c.ny, c.nz), c.impulse);
        if (t > 1.5) top = Math.max(top, i.position.y);
      }
      expect(top, `${id} ${k}`).toBeLessThan(1);
      expect(Math.abs(i.position.z), `${id} ${k}`).toBeLessThan(16);
    }
  });
  it('clear the railing when thrown over it, however weakly', () => {
    // Upright, and leaning over the rail.
    const eyes = [new Vector3(-6.4, BRIDGE.deck + 2.1, -BRIDGE.halfWidth + 0.55), new Vector3(-6.4, BRIDGE.deck + 1.98, -BRIDGE.halfWidth - 0.2)];
    for (const eye of eyes) for (const d of CATALOG) for (const yaw of [-0.8, 0, 0.8]) for (const pitch of [-1.2, -0.5, 0.2]) {
      const w = new PhysicsWorld(), i = new Item(d), dir = new Vector3(0, 0, -1).applyEuler(new Euler(pitch, yaw, 0, 'YXZ'));
      addStatics(w);
      i.launch(launchPoint(eye, dir, d), new Quaternion(), dir.multiplyScalar(1.5), new Vector3(2, 0, 0)); w.add(i.body);
      for (let t = 0; t < 0.3; t += 16 * H) { w.step(16); expect(w.contacts.length, `${d.id} ${yaw} ${pitch}`).toBe(0); }
    }
  });
  it('fly fast without a full wind-up, and heavy ones slower', () => {
    for (const { id, mass } of CATALOG) {
      expect(throwSpeed(mass, 0.5) / throwSpeed(mass, 1), id).toBeGreaterThan(0.8);
      expect(throwSpeed(mass, 0.12), id).toBeGreaterThan(mass > 1000 ? 1.9 : mass > 150 ? 2.5 : 3.5); // a piano is tipped over the railing, and two tons on a chain only need to clear it
      expect(windUp(mass) / 2, id).toBeLessThan(0.6);
    }
    expect(throwSpeed(64, 1)).toBeLessThan(throwSpeed(7, 1) / 2);
  });
  it('are thrown from further out when the player looks down over the railing', () => {
    const at = new Vector3(0, BRIDGE.deck + 2.1, -BRIDGE.halfWidth + 0.55);
    expect(leanOut(at, 0, -0.9)).toBeCloseTo(1);
    expect(leanOut(at, 0, 0)).toBe(0);                    // looking ahead
    expect(leanOut(at, Math.PI, -0.9)).toBe(0);           // looking back at the bridge
    expect(leanOut(at.setZ(0), 0, -0.9)).toBe(0);         // in the middle of the bridge
  });
  it('fall asleep in a heap, and wake when something lands on it', () => {
    const w = new PhysicsWorld(), drop = (id: string, y: number) => { const i = new Item(CATALOG.find((c) => c.id === id)!); i.launch(new Vector3(0, y, 0), new Quaternion(), new Vector3(), new Vector3()); w.add(i.body); return i; };
    const heap = [drop('cinder-block', 0.3), drop('cinder-block', 0.7), drop('microwave', 1.1)];
    for (let t = 0; t < 12; t += 16 * H) w.step(16);
    expect(heap.map((i) => i.body.mode)).toEqual(['asleep', 'asleep', 'asleep']);
    drop('anvil', 3);
    let woke = false;
    for (let t = 0; t < 1.5; t += 16 * H) { w.step(16); woke ||= heap.some((i) => i.body.mode === 'soft'); }
    expect(woke).toBe(true);
  });
  it('wreck the front of a car that meets a washing machine at 60 mph, without making energy', () => {
    for (const x of [0, 0.6]) {
      const c = car(0, 26.8, 1), i = at('washing-machine', c.toWorld(x, 0.45, 6)), { run } = rig([c], [i]);
      run(1.5, false);
      const x0 = c.body.x, l = c.lattice, p = new Vector3();
      let crush = 0;
      for (let n = c.body.n - 12; n < c.body.n; n++) crush = Math.max(crush, l.rest[n * 3 + 2] - c.toLocal(p.set(x0[n * 3], x0[n * 3 + 1], x0[n * 3 + 2])).z);
      expect(crush + Math.max(...c.dents.map((d) => d.depth)), `offset ${x}`).toBeGreaterThan(0.35);
      if (x) expect(c.brokenLamps & 1).toBe(1);
      expect(c.body.crushEnergy, `offset ${x}`).toBeLessThan(26000);
      expect(c.speed, `offset ${x}`).toBeGreaterThan(24);
    }
  });
});
