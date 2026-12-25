import { describe, expect, it } from 'vitest';
import { Quaternion, Vector3 } from 'three';
import { SoftBody } from '../src/physics/softbody';
import { frustum } from '../src/physics/hull';
import { H, PhysicsWorld } from '../src/physics/world';
import { CATALOG, wheelDef } from '../src/throwing/catalog';
import { Item } from '../src/throwing/item';
import { SPECS } from '../src/vehicles/spec';
import { Vehicle } from '../src/vehicles/vehicle';

const sedan = SPECS[0];
function world(...cars: Vehicle[]) {
  const w = new PhysicsWorld();
  for (const c of cars) w.add(c.body);
  const run = (sec: number, each?: () => void) => {
    for (let t = 0; t < sec; t += 16 * H) {
      for (const c of cars) c.preStep(16 * H);
      w.step(16);
      for (const c of cars) c.postStep(16 * H);
      each?.();
    }
  };
  return { w, run };
}
const finite = (c: Vehicle) => c.body.x.every(Number.isFinite);

describe('vehicle', () => {
  it('has weight on its wheels and does not sag or creep when simulated', () => {
    for (const s of SPECS) {
      const c = new Vehicle(s, 0);
      c.place(0, 0, 0, 0);
      c.body.mode = 'soft';
      const { run } = world(c);
      run(3);
      expect(Math.abs(c.position.y), s.id).toBeLessThan(0.05);
      expect(Math.hypot(c.position.x, c.position.z), s.id).toBeLessThan(0.05);
      expect(c.up.y, s.id).toBeGreaterThan(0.999);
      expect(c.body.crushEnergy, s.id).toBeLessThan(200);
    }
  });

  it('stops from 30 m/s in a believable distance, driven and simulated alike', () => {
    for (const mode of ['driven', 'soft'] as const) {
      const c = new Vehicle(sedan, 0);
      c.place(0, 0, 0, 30);
      c.body.mode = mode;
      c.controls.brake = 0.8;
      const { run } = world(c);
      run(6);
      expect(c.speed, mode).toBeLessThan(0.3);
      expect(c.position.z, mode).toBeGreaterThan(42);
      expect(c.position.z, mode).toBeLessThan(75);
      expect(c.body.crushEnergy, mode).toBeLessThan(500);
    }
  });

  it('steers left with positive steer in both modes', () => {
    for (const mode of ['driven', 'soft'] as const) {
      const c = new Vehicle(sedan, 0);
      c.place(0, 0, 0, 20);
      c.body.mode = mode;
      c.controls.steer = 0.03;
      const { run } = world(c);
      run(1.5);
      expect(c.position.x, mode).toBeGreaterThan(1);
      expect(c.up.y, mode).toBeGreaterThan(0.98);
    }
  });
});

describe('crashes', () => {
  it('crumples the nose and spares the cabin in a 56 km/h wall hit', () => {
    const c = new Vehicle(sedan, 0);
    c.place(0, 0, 0, 15.6);
    const { w, run } = world(c);
    w.statics.push({ min: [-5, 0, 6], max: [5, 3, 8], friction: 0.5, material: 'concrete' });
    let peak = 0;
    run(1.5, () => { peak = Math.max(peak, c.accel.length()); });
    const n = c.lattice.nz * 12, x = c.body.x;
    const len = (a: number, b: number) => Math.hypot(x[a * 3] - x[b * 3], x[a * 3 + 1] - x[b * 3 + 1], x[a * 3 + 2] - x[b * 3 + 2]);
    const f = c.lattice.frameNodes, rest = c.lattice.rest;
    const crush = sedan.length - 0.4 - len(0, n - 12);
    const cabin = 1 - len(f[0], f[4]) / Math.abs(rest[f[0] * 3 + 2] - rest[f[4] * 3 + 2]);
    console.log({ crush, cabin, peakG: peak / 9.81, kJ: c.body.crushEnergy / 1000, damage: c.damage });
    expect(finite(c)).toBe(true);
    expect(crush).toBeGreaterThan(0.3);
    expect(crush).toBeLessThan(0.95);
    expect(cabin).toBeLessThan(0.12);
  });

  it('conserves momentum when one car rear-ends another', () => {
    const a = new Vehicle(sedan, 0), b = new Vehicle(sedan, 0);
    a.place(0, 0, 0, 25); b.place(0.4, 7, 0, 0);
    const { run } = world(a, b);
    run(0.6);
    expect(finite(a) && finite(b)).toBe(true);
    expect(a.speed + b.speed).toBeGreaterThan(20);
    expect(a.speed + b.speed).toBeLessThan(25.5);
    expect(b.speed).toBeGreaterThan(8);
    expect(a.position.z).toBeLessThan(b.position.z - 3);
  });

  it('solves eight simulated cars well inside a frame', () => {
    const cars = Array.from({ length: 8 }, (_, i) => {
      const c = new Vehicle(sedan, 0); c.place((i % 2) * 2.2, i * 5.2, 0, 25 - i * 3); c.body.mode = 'soft'; return c;
    });
    const { run } = world(...cars);
    run(0.3);
    const t = performance.now();
    run(1);
    const ms = (performance.now() - t) / 60;
    console.log('8 crashing cars:', ms.toFixed(2), 'ms per 60 Hz frame');
    expect(cars.every(finite)).toBe(true);
    expect(ms).toBeLessThan(40);
  });
});

describe('driving into junk', () => {
  const drive = (id: string, x: number, y: number, vz: number, spec = sedan) => {
    const c = new Vehicle(spec, 0), { w, run } = world(c), it = new Item(id === 'wheel' ? wheelDef(0.33) : CATALOG.find((d) => d.id === id)!);
    c.place(0, 0, 0, 28);
    it.launch(new Vector3(x, y, 5), new Quaternion(), new Vector3(0, 0, vz), new Vector3(vz / 0.33, 0, 0));
    w.add(it.body);
    let up = 0, fast = 0;
    run(3, () => { up = Math.max(up, ...c.wheels.map((k) => k.pos.y - spec.wheelRadius)); it.sync(); fast = Math.max(fast, it.velocity.length()); });
    return { c, up, fast };
  };

  it('throws a wheel into the air when it runs over something, and lands again', () => {
    for (const [id, y] of [['cinder-block', 0.11], ['wheel', 0.33]] as const) {
      const { c, up, fast } = drive(id, 0.78, y, 0);
      expect(up, id).toBeGreaterThan(0.1);
      expect(fast, id).toBeLessThan(60);
      expect(finite(c)).toBe(true);
    }
  });

  it('is launched by some loose wheels, and only shaken by others', () => {
    const ups = [0.6, 0.68, 0.76, 0.84, -0.6, -0.68, -0.76, -0.84].map((x) => drive('wheel', x, 0.33, x > 0 ? 14 : 0, SPECS[1]).up);
    expect(Math.max(...ups)).toBeGreaterThan(0.8);
    expect(Math.min(...ups)).toBeLessThan(0.45);
  });

  it('takes off from a ramp instead of shoving it along, whatever the car and however the ramp is turned', () => {
    for (const spec of SPECS) for (const [x, turn] of [[0, 0], [0.5, 0.35], [0, 0.7]]) {
      const c = new Vehicle(spec, 0), { w, run } = world(c), it = new Item(CATALOG.find((d) => d.id === 'ramp')!), at = [0, 0, 0, 0, 0, 0], where = `${spec.id} ${x} ${turn}`;
      c.place(0, 0, 0, 26);
      it.launch(new Vector3(x, 0.18, 6), new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), turn), new Vector3(), new Vector3());
      w.add(it.body);
      let air = 0, most = 0, shoved = 0;
      run(2, () => {
        if (Math.min(...c.wheels.map((k) => k.pos.y - spec.wheelRadius)) > 0.1) air += 16 * H;
        it.sync(); shoved = Math.max(shoved, it.velocity.length());
        c.body.centre(at); most = Math.max(most, 0.5 * Math.hypot(at[3], at[4], at[5]) ** 2 + 9.81 * at[1]);
      });
      expect(finite(c), where).toBe(true);
      expect(air, where).toBeGreaterThan(0.3);
      // A pickup that hits it dead straight kicks it away, but only on its way up.
      if (spec.id !== 'pickup') expect(shoved, where).toBeLessThan(8);
      expect(most, where).toBeLessThan(0.5 * 26 * 26 * 1.03 + 9.81);
    }
  });

  it('flies as far off the bed of a tow truck as a real car did', () => {
    // The slope of a lowered tow truck, 14 degrees. At 29 m/s a real car flew about 36 m off one.
    const high = 1.25, long = 5, half = 1.2, y = [-(high - 0.06) / 3, ((high - 0.06) * 2) / 3], rest: number[] = [];
    for (const a of [-1, 1]) { for (const z of [-1, 1]) rest.push(a * (half - 0.03), y[0], z * (long - 0.1)); rest.push(a * (half - 0.03), y[1], 0); }
    const o = new SoftBody({
      kind: 'item', rest, mass: Array(6).fill(1500), radius: Array(6).fill(0.03), beams: [], rigid: true, friction: 1, restitution: 0,
      hull: frustum(0.4, [half, long], [half, 0.01], y[0] - 0.03, y[1] + 0.03),
    });
    o.setPose([1, 0, 0, 0, 1, 0, 0, 0, 1], 0, 0.03 - y[0], 9, 0, 0, 0);
    const c = new Vehicle(sedan, 0), { w, run } = world(c);
    w.add(o); c.place(0, 0, 0, 29);
    let off = 0, down = 0;
    run(3.5, () => { const low = Math.min(...c.wheels.map((k) => k.pos.y - sedan.wheelRadius)); if (low > high * 0.8) off ||= c.position.z; else if (off && !down && low < 0.05) down = c.position.z; });
    expect(finite(c)).toBe(true);
    expect(down - off).toBeGreaterThan(22);
    expect(down - off).toBeLessThan(50);
  });

  it('does not gain energy when junk is crushed between a car and a wall', () => {
    for (const x of [-0.6, 0.1, 0.7]) {
      const c = new Vehicle(SPECS[1], 0), { w, run } = world(c), it = new Item(CATALOG.find((d) => d.id === 'washing-machine')!);
      w.statics.push({ min: [-5, 0, 6], max: [5, 3, 7], friction: 0.6, material: 'concrete' });
      c.place(0, 0, 0, 28);
      it.launch(new Vector3(x, 0.45, 5.4), new Quaternion(), new Vector3(), new Vector3());
      w.add(it.body);
      run(2);
      expect(finite(c)).toBe(true);
      expect(c.body.crushEnergy).toBeLessThan(0.5 * SPECS[1].mass * 28 * 28 * 1.1);
    }
  });
});

describe('small broken pieces', () => {
  it('survive being slammed into the road while spinning fast', () => {
    // A 2.3 kg lump whose spheres are far bigger than the distance between them, as `Item` makes them.
    const rest: number[] = [];
    for (const x of [-1, 1]) for (const y of [-1, 1]) for (const z of [-1, 1]) rest.push(x * 0.018, y * 0.011, z * 0.015);
    for (const spin of [0, 200, 600, 1000]) for (const tilt of [0.2, 0.9]) {
      const b = new SoftBody({ kind: 'item', rest, mass: Array(8).fill(0.29), radius: Array(8).fill(0.071), beams: [], rigid: true, friction: 0.8, restitution: 0.06 });
      const c = Math.cos(tilt), s = Math.sin(tilt);
      b.setPose([c, s, 0, -s, c, 0, 0, 0, 1], 0, 0.1, 0, 3, -28, 20, spin, 0, spin / 2);
      const w = new PhysicsWorld();
      w.add(b);
      w.step(16);
      const at = `spin ${spin}, tilt ${tilt}`;
      expect(b.x.every(Number.isFinite), at).toBe(true);
      const v = [0, 0, 0, 0, 0, 0];
      b.centre(v);
      expect(Math.hypot(v[3], v[4], v[5]), at).toBeLessThan(45);
    }
  });
});
