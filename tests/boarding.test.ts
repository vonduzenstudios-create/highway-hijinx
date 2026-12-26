import { Quaternion, Scene, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { mulberry, type GameContext } from '../src/core/context';
import { EventBus } from '../src/core/events';
import { H, PhysicsWorld } from '../src/physics/world';
import { boards } from '../src/throwing/boarding';
import { CATALOG } from '../src/throwing/catalog';
import { Item } from '../src/throwing/item';
import { Tricks } from '../src/throwing/tricks';
import { DamageSystem } from '../src/vehicles/damage';
import { covered } from '../src/vehicles/screen';
import { BIG, SPECS, type VehicleSpec } from '../src/vehicles/spec';
import { Vehicle } from '../src/vehicles/vehicle';
import { addStatics, laneX } from '../src/world/road';

const DT = 16 * H, def = (id: string) => CATALOG.find((d) => d.id === id)!;

/** One car that drives on by itself, and things thrown at it. `x` is where across the windscreen, the driver sits at 0.37. */
function hit(id: string, speed: number, x: number, seats = [0], spec = SPECS[0]) {
  const v = new Vehicle(spec, 0x888888); v.lane = 1; v.slot = 0; v.place(laneX(1, 1), 0, 0, speed);
  const ctx = { scene: new Scene(), events: new EventBus(), physics: new PhysicsWorld(), vehicles: [v], items: [], time: 0, timeScale: 1, random: mulberry(4) } as unknown as GameContext;
  addStatics(ctx.physics); ctx.physics.add(v.body);
  const damage = new DamageSystem(), tricks = new Tricks(), said: string[] = [];
  tricks.init(ctx); damage.init(ctx);
  tricks.boarding.seated = () => seats.map((index) => ({ index, seat: [index ? -spec.seat[0] : spec.seat[0], spec.seat[1], spec.seat[2]] as const }));
  ctx.events.on('itemBoarded', (e) => said.push(e.how));
  const item = new Item(def(id)), t = 0.25, fall = 8;
  const y = (spec.cowlY + spec.height) / 2, z = (spec.cowl + spec.roofFront) / 2;
  item.launch(new Vector3(v.position.x + x, y + fall * t, z + speed * t + 4 * t), new Quaternion(), new Vector3(0, -fall + 9.81 * t / 2, -4), new Vector3(1, 0.5, 0));
  ctx.items.push(item); ctx.physics.add(item.body);
  const run = (seconds: number, until = () => false) => {
    for (const end = ctx.time + seconds; ctx.time < end && !until(); ctx.time += DT) {
      v.preStep(DT); ctx.physics.step(16); v.postStep(DT);
      damage.postStep(ctx, DT); for (const i of ctx.items) i.sync(); tricks.postStep(ctx, DT);
    }
    return until();
  };
  const place = () => v.toLocal(item.position);
  return { ctx, v, item, tricks, said, run, place };
}

describe('things that go through the glass', () => {
  it('are the solid ones that fit', () => {
    for (const id of ['bowling-ball', 'cinder-block', 'anvil', 'microwave', 'toilet', 'gnome', 'smoke-canister', 'trolley']) expect(boards(def(id)), id).toBe(true);
    for (const id of ['piano', 'safe', 'sofa', 'washing-machine', 'watermelon', 'paint-can', 'molotov', 'beach-ball', 'ramp', 'spike-strip', 'tyre']) expect(boards(def(id)), id).toBe(false);
  });
  it('stay stuck in front of whoever sits there, and hide the road from the driver', () => {
    for (const id of ['toilet', 'bowling-ball', 'anvil', 'gnome']) {
      const r = hit(id, 28, 0.35);
      expect(r.run(1, () => r.said.includes('stuck')), id).toBe(true);
      expect(r.v.brokenGlass & 1).toBe(1);
      const p = r.place();
      expect(p.z, id).toBeGreaterThan(0.35); expect(covered(r.v), id).toBeGreaterThan(0.2);
      r.run(1);
      // An anvil bends the frame under it on its way to rest.
      expect(r.place().distanceTo(p), id).toBeLessThan(0.25);
      // The car carries it by itself.
      expect(r.ctx.physics.bodies.includes(r.item.body)).toBe(false);
    }
  });
  it('land in the cabin where nobody sits', () => {
    for (const id of ['bowling-ball', 'microwave', 'cinder-block', 'propane-tank']) {
      const r = hit(id, 28, -0.35), s = r.v.spec;
      expect(r.run(6, () => r.said.includes('inside')), id).toBe(true);
      const p = r.place();
      expect(Math.abs(p.x), id).toBeLessThan(s.width / 2); expect(p.y, id).toBeGreaterThan(0.2); expect(p.y, id).toBeLessThan(s.beltY + 0.1); expect(p.z, id).toBeLessThan(s.cowl);
      expect(covered(r.v), id).toBe(0);
    }
  });
  it('give the car all of their push', () => {
    // Against the same car left alone, which slows down as well.
    const r = hit('anvil', 28, -0.35), alone = hit('anvil', 28, 9);
    r.run(0.6); alone.run(0.6);
    const lost = alone.v.velocity.z - r.v.velocity.z, due = (75 * 32) / (r.v.spec.mass + 75);
    expect(lost).toBeGreaterThan(due * 0.6); expect(lost).toBeLessThan(due * 2.2);
  });
  it('fly on when the car stops dead', () => {
    const r = hit('toilet', 28, 0.35);
    r.run(1, () => r.said.includes('stuck')); r.run(0.8);
    const wall = new Vehicle(SPECS[0], 0); wall.slot = 1; wall.place(r.v.position.x, r.v.position.z + 7, Math.PI / 2, 0);
    r.ctx.vehicles.push(wall); r.ctx.physics.add(wall.body);
    expect(r.run(2, () => !r.item.aboard)).toBe(true);
    expect(r.item.velocity.z).toBeGreaterThan(r.v.velocity.z + 3);
    expect(r.ctx.physics.bodies.includes(r.item.body)).toBe(true);
  });
  it('leave with the car, and go with a fresh road', () => {
    const r = hit('microwave', 28, -0.35);
    r.run(6, () => r.said.includes('inside'));
    r.ctx.vehicles.length = 0; r.ctx.physics.remove(r.v.body); r.run(0.05);
    expect(r.ctx.items.length).toBe(0); expect(r.tricks.boarding.guests.length).toBe(0);
    const q = hit('toilet', 28, 0.35);
    q.run(1, () => q.said.includes('stuck')); q.tricks.clear(q.ctx);
    expect(q.v.veil).toBe(0); expect(q.item.aboard).toBe(null);
  });
  it('fit every car with glass in front', () => {
    for (const spec of [...SPECS, BIG.semi, BIG.coach] as VehicleSpec[]) for (const x of [-spec.seat[0], spec.seat[0]]) {
      const r = hit('microwave', 25, x, [0], spec);
      expect(r.run(6, () => r.said.includes('inside') || r.said.includes('stuck')), `${spec.id} ${x}`).toBe(true);
      expect(Number.isFinite(r.item.position.x + r.v.position.x)).toBe(true);
    }
  });
});

describe('cardboard', () => {
  it('lies flat across the windscreen while the wind holds it, then flies off', () => {
    const r = hit('cutout', 27, 0);
    expect(r.run(1.5, () => r.said.includes('clings'))).toBe(true);
    r.run(0.5);
    const s = r.v.spec, way = new Vector3(0, 0, 1).applyQuaternion(r.item.object.quaternion).transformDirection(r.v.matrix.clone().invert());
    expect(way.dot(new Vector3(0, s.cowl - s.roofFront, s.height - s.cowlY).normalize())).toBeGreaterThan(0.95);
    expect(covered(r.v)).toBeGreaterThan(0.45);
    expect(r.run(9, () => !r.item.aboard)).toBe(true);
    expect(covered(r.v)).toBe(0);
  });
});

it('every item turns with its collision spheres', () => {
  for (const d of CATALOG) {
    const i = new Item(d), q = new Quaternion(0.3, -0.5, 0.2, 0.7).normalize();
    i.launch(new Vector3(1, 2, 3), q, new Vector3(), new Vector3());
    expect(i.object.quaternion.angleTo(q), d.id).toBeLessThan(0.06);
  }
});
