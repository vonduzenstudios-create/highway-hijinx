import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { mulberry, type GameContext } from '../src/core/context';
import { EventBus } from '../src/core/events';
import { H, PhysicsWorld } from '../src/physics/world';
import { DamageSystem } from '../src/vehicles/damage';
import { shapeFor } from '../src/vehicles/shape';
import { SPECS } from '../src/vehicles/spec';
import { Vehicle } from '../src/vehicles/vehicle';

/** One car, no driver, and the damage system. */
function crash(id: string, speed: number, wallAt = Infinity) {
  const v = new Vehicle(SPECS.find((s) => s.id === id)!, 0);
  v.place(0, 0, 0, speed);
  const ctx = { events: new EventBus(), physics: new PhysicsWorld(), vehicles: [v], items: [], time: 0, timeScale: 1, random: mulberry(3) } as unknown as GameContext;
  ctx.physics.add(v.body);
  if (wallAt < Infinity) ctx.physics.statics.push({ min: [-8, 0, wallAt], max: [8, 3, wallAt + 1], friction: 0.5, material: 'concrete' });
  const damage = new DamageSystem(), torn: string[] = [];
  ctx.events.on('partDetached', (e) => torn.push(e.part));
  const run = (sec: number) => {
    for (let t = 0; t < sec; t += 16 * H) { v.preStep(16 * H); ctx.physics.step(16); v.postStep(16 * H); damage.postStep(ctx, 16 * H); ctx.time += 16 * H; }
  };
  return { ctx, v, damage, torn, run };
}

describe('parts', () => {
  it('come off the front in a 60 mph wall hit, and the back stays on', () => {
    for (const { id } of SPECS) {
      const { v, damage, torn, run } = crash(id, 26.8, 6);
      run(6);
      expect(torn, id).toContain('bumperF');
      expect(torn, id).not.toContain('bumperR');
      expect(v.parts.find((p) => p.name === 'hood')!.state, id).not.toBe('fixed');
      for (const p of damage.panels.list) {
        expect(p.body.x.every(Number.isFinite), id).toBe(true);
        expect(p.position.length(), `${id} ${p.part.name}`).toBeLessThan(60);
        expect(Math.hypot(p.body.v[0], p.body.v[1], p.body.v[2]), `${id} ${p.part.name}`).toBeLessThan(1);
      }
    }
  }, 30000); // half a minute of crashes: slow on a busy machine
  it('stay on in a parking bump', () => {
    const { v, run } = crash('sedan', 2, 3.2);
    run(3);
    expect(v.parts.filter((p) => p.state !== 'fixed').map((p) => p.name)).toEqual([]);
  });
  it('let the driver out, unless the frame is bent', () => {
    const { v, run } = crash('suv', 0);
    const door = v.parts.find((p) => p.name === 'doorFL')!;
    v.controls.door = 1; run(1.5);
    expect(door.angle).toBeGreaterThan(1);
    v.controls.door = 0; run(1.5);
    expect(door.angle).toBeLessThan(0.02);
    v.doorJammed = true; v.controls.door = 1; run(1.5);
    expect(door.angle).toBeLessThan(0.1);
  });
  it('are swept up for a fresh road', () => {
    const { ctx, damage, v, run } = crash('pickup', 26.8, 6);
    run(1); damage.fires.ignite(v, 0); run(1);
    expect(v.fire).toBeGreaterThan(0);
    expect(damage.panels.list.length).toBeGreaterThan(0);
    const before = ctx.physics.bodies.length, n = damage.panels.list.length;
    damage.clear(ctx);
    expect(ctx.physics.bodies.length).toBe(before - n);
    expect(v.fire).toBe(0);
  });
});

describe('a car on its roof', () => {
  it('lies on the ground, not above it', () => {
    for (const { id } of SPECS) {
      const { v, run } = crash(id, 0);
      // Turned over and let fall from just above the road.
      const b = v.body, h = v.spec.height + 0.3;
      if (b.mode === 'driven') b.mode = 'soft';
      for (let i = 0; i < b.n; i++) { b.x[i * 3] *= -1; b.x[i * 3 + 1] = h - b.x[i * 3 + 1]; b.v.fill(0); }
      run(5);
      let low = Infinity; const p = new Vector3(), s = v.spec;
      for (let z = -s.length / 2; z <= s.length / 2; z += 0.1) for (const x of [0, 0.4, -0.4]) low = Math.min(low, v.deform(x, shapeFor(s).topY(z), z, p).y);
      expect(v.up.y, id).toBeLessThan(-0.8);
      expect(Math.abs(low), id).toBeLessThan(0.06);
    }
  });
});
