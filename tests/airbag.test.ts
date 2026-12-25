import { Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import dan from '../src/drivers/people/assets/dan.bin?url&inline';
import { bagAt, type BagShape } from '../src/drivers/people/airbag';
import { Flight, pair } from '../src/drivers/people/glasses';
import { bone, Pose, Skeleton } from '../src/drivers/people/rig';
import { SeatedBody, WHEEL, type SeatedWish } from '../src/drivers/people/seated';
import { SPECS } from '../src/vehicles/spec';
import { Vehicle } from '../src/vehicles/vehicle';

const fresh = (): BagShape => ({ depth: 0, radius: 0, pressure: 0, slack: 0, sag: 0 });

async function skeleton(): Promise<Skeleton> {
  const b = await new Response((await fetch(dan)).body!.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  return new Skeleton(JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, new DataView(b).getUint32(0, true)))).joints);
}

describe('an airbag', () => {
  it('fills within 40 milliseconds and empties again', () => {
    const at = (s: number) => ({ ...bagAt(s, fresh()) });
    expect(at(0).depth).toBe(0);
    expect(at(0.04).pressure).toBeCloseTo(1, 2);
    expect(at(0.04).depth).toBeGreaterThan(0.24);
    expect(at(1.5).pressure).toBeLessThan(0.05);
    expect(at(1.5).depth).toBeLessThan(0.1);
  });

  it.each([60, 150, 300])('catches the face and throws it back when the car stops at %i m/s²', async (stop) => {
    const sk = await skeleton(), car = new Vehicle(SPECS[0], 0), body = new SeatedBody(), pose = new Pose(), seat = new Vector3(...car.spec.seat), bag = fresh();
    car.place(0, 0, 0, 0);
    const wish: SeatedWish = { look: null, tone: 1, guard: [0, 0], stiff: 0, duck: 0, spare: 'wheel', bag: null, fired: 0 };
    let press = 0, deepest = -1, back = 1, first = -1;
    for (let t = -0.02; t < 0.4; t += 0.0025) {
      car.accel.set(0, 0, t < 0.07 ? -stop : 0);
      wish.fired = Math.max(0, t); wish.bag = t > 0 ? bagAt(t, bag) : null; wish.tone = t > 0 ? 0.45 : 1;
      body.update(car, sk, seat, wish, 0.0025, pose);
      const face = pose.pos[bone.head].z + 0.1 - seat.z;
      if (body.press > 0.15 && first < 0) first = t;
      press = Math.max(press, body.press); deepest = Math.max(deepest, face);
      if (t > 0.1) back = Math.min(back, face);
      expect(Number.isFinite(face)).toBe(true);
    }
    expect(press).toBeGreaterThan(0.15);
    expect(first).toBeGreaterThan(0.01); expect(first).toBeLessThan(0.09);
    // Never as far as the wheel, and afterwards well clear of it.
    expect(deepest).toBeLessThan(WHEEL.z);
    expect(back).toBeLessThan(deepest - 0.12);
  });

  it('sends glasses flying round the cabin but not out of it', () => {
    const car = new Vehicle(SPECS[0], 0), up = new Vector3(0, 1, 0), felt = new Vector3(0, 0, -120);
    for (let k = 0; k < 40; k++) {
      const g = pair(), f = new Flight(), [x, y, z] = car.spec.seat;
      g.state = 2; g.at.set(x, y + 0.7, z + 0.1);
      f.v.set(Math.sin(k) * 4, Math.cos(k * 1.7) * 4, Math.sin(k * 2.3) * 4); f.spin.set(9, k % 7, -5);
      for (let t = 0; t < 3; t += 1 / 60) f.step(g, 1 / 60, t < 0.1 ? felt : new Vector3(), up, car, null);
      expect(Math.abs(g.at.x)).toBeLessThan(car.spec.width / 2);
      expect(g.at.y).toBeGreaterThan(car.spec.clearance); expect(g.at.y).toBeLessThan(car.spec.height);
      expect(g.at.z).toBeGreaterThan(z - 0.4); expect(g.at.z).toBeLessThan(car.spec.cowl + 0.1);
      expect(f.v.length()).toBeLessThan(0.4);
      expect(new Quaternion().copy(g.turn).length()).toBeCloseTo(1, 5);
    }
  });
});
