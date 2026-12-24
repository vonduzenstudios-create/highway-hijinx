import { describe, expect, it } from 'vitest';
import { chase } from './chase';

describe('police chase', () => {
  it('arrests a driver who stops, and leaves room at the driver\'s door', () => {
    const c = chase(4, { speed: 32, weaves: false, stopsAt: 9 }, 10);
    c.run(2); c.start(); c.run(50);
    expect(c.pursuit.state).toBe('caught');
    expect(c.pursuit.hold).toBe(1);
    // Everyone comes to rest near him without running him over.
    const { me, pursuit, ctx } = c, step = 16 / 960;
    for (let t = 0; t < 5; t += step) { pursuit.preStep(ctx, step); for (const v of ctx.vehicles) if (v.pilot !== 'traffic') v.preStep(step); ctx.physics.step(16); for (const v of ctx.vehicles) v.postStep(step); }
    const near = pursuit.officers.filter((o) => !o.out && o.gap < 40);
    expect(near.length).toBeGreaterThan(0);
    for (const o of near) {
      expect(o.car.speed).toBeLessThan(1); expect(o.car.police!.siren).toBe(0);
      const l = me.toLocal(o.car.position);
      expect(l.x > 0.6 && l.x < 4 && Math.abs(l.z) < 3.4).toBe(false);
    }
  }, 60000);

  it('gives up on a car that is much faster, but not in the first seconds', () => {
    const c = chase(3, { speed: 85, weaves: false }, 2);
    c.run(2); c.start(); c.run(20);
    expect(c.pursuit.state).toBe('chase');
    c.run(60);
    expect(c.pursuit.state).toBe('escaped');
  }, 60000);

  it('sends no more than its share of cars and takes them all away again', () => {
    const c = chase(1, { speed: 36, weaves: false }, 3);
    c.run(1); c.start(); c.run(4);
    // Whoever is sent is wrecked at once.
    let most = 0;
    c.run(80, () => { for (const o of c.pursuit.officers) o.car.engineAlive = false; most = Math.max(most, c.log.sent); });
    expect(most).toBeLessThanOrEqual(5);
    expect(c.pursuit.state).toBe('escaped');
    c.pursuit.clear(c.ctx);
    expect(c.ctx.vehicles.some((v) => v.police)).toBe(false);
    expect(c.pursuit.state).toBe('idle');
  }, 60000);

  it('shakes officers whose car is hit, and blinds them with food until the wipers have cleared it', () => {
    const c = chase(1, { speed: 34, weaves: false }, 1);
    c.run(1); c.start(); c.run(12);
    const o = c.pursuit.officers[0], v = o.car, s = v.spec;
    expect(o.gap).toBeLessThan(40);
    v.splats.push({ x: 0.3, y: s.beltY + 0.2, z: s.cowl - 0.4, radius: 0.3, color: 0xffffff, wet: 0.7 }, { x: 0, y: 0.5, z: 2.3, radius: 0.3, color: 0xffffff, wet: 0.7 });
    c.run(0.2);
    expect(o.blind).toBeGreaterThan(0.5);
    c.run(5);
    expect(o.blind).toBeLessThan(0.1);
    expect(v.splats.length).toBe(1); // the one on the bumper stays
    o.struck(c.ctx, 0.3, true);
    expect(o.nerves).toBeGreaterThan(0.3);
    const x = v.position.x;
    c.run(1);
    expect(Math.abs(v.position.x - x)).toBeGreaterThan(0.3);
  }, 60000);

  it('loses an officer who has had three good hits', () => {
    const c = chase(1, { speed: 34, weaves: false }, 1);
    c.run(1); c.start(); c.run(10);
    const o = c.pursuit.officers[0];
    o.struck(c.ctx, 0.05, false);
    expect(o.fed).toBeLessThan(0.5);
    for (let i = 0; i < 4; i++) { o.struck(c.ctx, 0.3, true); c.run(4); }
    expect(o.out).toBe(true);
  }, 60000);

  it('sends one car first, and closes in on someone who only creeps along', () => {
    const c = chase(4, { speed: 6, weaves: false }, 1);
    c.run(1); c.start(); c.run(5);
    expect(c.log.sent).toBe(1);
    c.run(40);
    expect(c.pursuit.state).toBe('caught');
  }, 60000);

  it('backs up when it has gone too far', () => {
    const c = chase(4, { speed: 6, weaves: false, stopsAt: 0 }, 1);
    c.run(3); c.start(); c.run(1);
    const o = c.pursuit.officers[0], { me, ctx, pursuit } = c, step = 16 / 960;
    o.car.place(me.position.x + 0.3, me.position.z + 40, 0, 0);
    (o as unknown as { last: { set(x: number, y: number, z: number): void } }).last.set(0, 0, 0); // put there, not crashed to a stop
    for (let t = 0; t < 14; t += step) { pursuit.preStep(ctx, step); for (const v of ctx.vehicles) if (v.pilot !== 'traffic') v.preStep(step); ctx.physics.step(16); for (const v of ctx.vehicles) v.postStep(step); }
    expect(o.car.position.z - me.position.z).toBeLessThan(15);
    expect(o.car.speed).toBeLessThan(1);
  }, 60000);

  it('makes the traffic move over for the siren', () => {
    const c = chase(2, { speed: 30, weaves: false }, 14), inner = () => c.ctx.vehicles.filter((v) => v.pilot === 'traffic' && v.lane === 0 && Math.abs(v.position.z - c.me.position.z) < 80).length;
    c.run(1);
    const before = inner();
    c.start(); c.run(12);
    expect(before).toBeGreaterThan(0);
    expect(inner()).toBeLessThan(before);
  }, 60000);
});
