import { Euler, Quaternion, Vector3 } from 'three';
import { handTurn, WHEEL, wheelPoint } from '../drivers/people/seated';
import type { Vehicle } from '../vehicles/vehicle';
import type { Stance } from './stance';

const SEAT = new Vector3(), P = new Vector3(), Q = new Quaternion(), T = new Quaternion(), E = new Euler();
/** Past this the wheel slides through his hands. */
const REACH = 1.15;

/** Puts him behind the wheel of a car, in world space: hands on the wheel and turning with it, feet on the pedals. `look` turns his head left. */
export function sit(car: Vehicle, out: Stance, look = 0, steer = car.controls.steer): Stance {
  const [x, y, z] = car.spec.seat, c = car.controls;
  SEAT.set(x, y, z);
  Q.setFromRotationMatrix(car.matrix);
  const point = (a: Vector3) => a.applyMatrix4(car.matrix), way = (a: Vector3) => a.applyQuaternion(Q);
  const turn = (q: Quaternion, pitch: number, yaw = 0) => q.copy(Q).multiply(T.setFromEuler(E.set(pitch, yaw, 0, 'YXZ')));
  point(out.hips.set(x, y + 0.03, z));
  turn(out.pelvis, -0.34); turn(out.spine, -0.24); turn(out.chest, -0.1); turn(out.head, 0, look);
  const wheel = Math.max(-REACH, Math.min(REACH, handTurn(steer)));
  for (const i of [0, 1]) {
    const s = i ? -1 : 1;
    // Hands at ten to two. The wrist sits a little behind the rim.
    point(wheelPoint(SEAT, s * 1.05 + wheel, out.ends[i], WHEEL.radius + 0.01).add(P.set(s * 0.015, 0.01, -0.075)));
    way(out.poles[i].set(s * 0.75, -1, -0.1));
    const press = i ? Math.max(c.throttle, c.brake) : 0;
    point(out.ends[2 + i].set(x + s * 0.13 + (i && c.brake > 0 ? 0.08 : 0), y - 0.2, z + 0.66 + 0.03 * press));
    way(out.poles[2 + i].set(s * 0.16, 1, 0.3));
    turn(out.soles[i], -0.42 + 0.25 * press);
  }
  return out;
}
