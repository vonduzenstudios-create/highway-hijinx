import { describe, expect, it } from 'vitest';
import { loops } from '../src/physics/kernel';
import { H, PhysicsWorld } from '../src/physics/world';
import { SPECS } from '../src/vehicles/spec';
import { Vehicle } from '../src/vehicles/vehicle';

/** Two cars meet head on, one of them a little to the side. */
function crash(plain: boolean) {
  const w = new PhysicsWorld(), cars = [new Vehicle(SPECS[0], 0), new Vehicle(SPECS[1], 0)];
  cars[0].place(0, 0, 0, 24); cars[1].place(0.5, 9, Math.PI, 17);
  for (const c of cars) { for (const q of c.wheels) q.spin = 0; w.add(c.body); if (plain) c.body.plain(); }
  for (let t = 0; t < 0.6; t += 16 * H) {
    for (const c of cars) c.preStep(16 * H);
    w.step(16);
    for (const c of cars) c.postStep(16 * H);
  }
  return cars.map(({ body: b }) => ({ x: [...b.x], len: [...b.beamLen], work: [...b.beamWork], joules: b.crushEnergy }));
}

describe('the solver in WebAssembly', () => {
  it('loads', () => { expect(loops).not.toBeNull(); });
  it('does exactly what the one in JavaScript does', () => {
    const fast = crash(false), slow = crash(true);
    expect(fast[0].joules).toBeGreaterThan(50000);
    fast.forEach((f, i) => expect(f.joules).toBeCloseTo(slow[i].joules, 3)); // added up in another order
    for (const r of [...fast, ...slow]) r.joules = 0;
    expect(fast).toEqual(slow);
  });
});
