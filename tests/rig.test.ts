import { describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../src/physics/world';
import { buildBig } from '../src/vehicles/big';
import { HEAVY_SHARE, HAULS, couple } from '../src/vehicles/rig';
import { BIG, HEAVY, SPECS } from '../src/vehicles/spec';
import { Vehicle } from '../src/vehicles/vehicle';

/** Vehicles coupled into one train, and anything else that is on the road. */
function road(units: readonly (typeof SPECS)[number][], speed: number, ...others: Vehicle[]) {
  const world = new PhysicsWorld(), rig = units.map((s) => new Vehicle(s, 0)), all = [...rig, ...others];
  for (const v of all) world.add(v.body);
  for (let i = 1; i < rig.length; i++) couple(world, rig[i - 1], rig[i]);
  rig[0].place(0, 0, 0, speed);
  const run = (seconds: number) => {
    for (let i = 0; i < seconds * 60; i++) { for (const v of all) v.preStep(1 / 60); world.step(16); for (const v of all) v.postStep(1 / 60); }
    for (const v of all) expect(Number.isFinite(v.position.x + v.position.y + v.position.z), v.spec.id).toBe(true);
  };
  return { world, rig, run };
}
const parked = (spec: (typeof SPECS)[number], x: number, z: number) => { const v = new Vehicle(spec, 0); v.place(x, z, 0, 0); return v; };
/** How much shorter the tail is than when it was new, metres. */
const tail = (v: Vehicle) => v.toLocal(v.deform(0, 1.2, -v.spec.length / 2, v.position.clone())).z + v.spec.length / 2;

describe('big vehicles', () => {
  it.each(HAULS.map((h) => [h.units.map((s) => s.id).join(' + '), h.units] as const))('%s stands firm, even as a soft body', (_, units) => {
    const { world, rig, run } = road(units, 0), joints = world.joints.length;
    for (const v of rig) v.body.mode = 'soft';
    run(2);
    expect(world.joints.length).toBe(joints);
    for (const v of rig) {
      expect(Math.abs(v.position.y), v.spec.id).toBeLessThan(0.12);
      expect(v.up.y, v.spec.id).toBeGreaterThan(0.998);
      expect(v.damage, v.spec.id).toBeLessThan(0.03);
    }
  });

  it.each(HAULS.map((h) => [h.units.map((s) => s.id).join(' + '), h.units] as const))('%s brakes hard in a straight line', (_, units) => {
    const { world, rig, run } = road(units, 26), joints = world.joints.length;
    rig[0].controls.brake = 0.8;
    run(6);
    expect(world.joints.length).toBe(joints);
    for (const v of rig) { expect(v.speed, v.spec.id).toBeLessThan(0.5); expect(Math.abs(v.position.x), v.spec.id).toBeLessThan(0.4); expect(v.forward.z, v.spec.id).toBeGreaterThan(0.99); }
  });

  it('a semi goes through a car with its trailer still on, and slows down far less than the car speeds up', () => {
    const car = parked(SPECS[0], 0.4, 30), { rig, run } = road([BIG.semi, BIG.box], 26, car);
    run(2);
    expect(car.speed).toBeGreaterThan(15);
    expect(rig[0].speed).toBeGreaterThan(18);
    expect(rig[1].tug).toBe(rig[0]);
    expect(car.damage).toBeGreaterThan(rig[0].damage);
  });

  it('a hard enough blow from the side tears a trailer off', () => {
    const units = HAULS.find((h) => h.units.includes(BIG.boat))!.units, truck = new Vehicle(BIG.semi, 0), { world, rig, run } = road(units, 0, truck), joints = world.joints.length;
    truck.place(-16, rig[1].position.z, Math.PI / 2, 28);
    run(1.5);
    expect(world.joints.length).toBeLessThan(joints);
  });

  it('a coach hit from behind by a semi crumples, but keeps most of its length', () => {
    const coach = parked(BIG.coach, 0.3, 25), { run } = road([BIG.semi, BIG.box], 27, coach);
    run(2);
    expect(tail(coach)).toBeGreaterThan(0.3);
    expect(tail(coach)).toBeLessThan(2.5);
  });
});

describe('meshes of big vehicles', () => {
  it.each(HEAVY.map((s) => [s.id, s] as const))('%s is whole and stays inside its measures', (_, s) => {
    let last = Infinity;
    for (let lod = 0; lod < 4; lod++) {
      const { shell, glass, belly, covered } = buildBig(s, lod), P = shell.attributes.position, tris = shell.index!.count / 3, name = `${s.id}, level ${lod}`;
      expect(belly).toBe(0);
      expect(covered).toBeLessThanOrEqual(shell.index!.count);
      for (const g of [shell, glass]) for (const k of ['position', 'normal', 'aInfo', 'aLatt']) expect((g.attributes[k]?.array as Float32Array | undefined)?.every(Number.isFinite) ?? true, `${name} ${k}`).toBe(true);
      expect(tris, name).toBeLessThan(last * 1.02);
      last = tris;
      shell.computeBoundingBox();
      const { min, max } = shell.boundingBox!;
      expect(max.x, name).toBeLessThan(s.width / 2 + 0.45); // mirrors
      expect(-min.x, name).toBeLessThan(s.width / 2 + 0.45);
      expect(max.y, name).toBeLessThan(s.height + 0.4); // posts, mast
      expect(max.z - min.z, name).toBeLessThan(s.length + 1.6); // drawbar, outboard engine
      expect(max.z - min.z, name).toBeGreaterThan(s.length * 0.9);
      expect(P.count, name).toBeGreaterThan(50);
    }
    // At the distance most of them are seen from, they cost no more than a few cars.
    expect(last, s.id).toBeLessThan(4000);
  });

  it('the fast lane is left to cars', () => { expect(HEAVY_SHARE[0]).toBe(0); expect(HEAVY_SHARE[2]).toBeGreaterThan(HEAVY_SHARE[1]); });
});
