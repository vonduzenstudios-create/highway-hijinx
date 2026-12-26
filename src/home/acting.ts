import { Matrix4, Vector3 } from 'three';
import { flat, Move, write, type Body, type P3 } from '../round/keys';
import { ease, type Stance } from '../round/stance';
import { BIKE, type Bike } from './bike';
import type { Lump } from './blanket';
import { BED, FLOOR, MOUSE, SEAT } from './room';

/**
 * What he does at home, as bodies at certain seconds. In the room the frame looks along +x, toward the head of the
 * bed: `at` turns a place in the room (x, height, z) into it, and a yaw of 0 faces the bed, `DESK` the screen.
 */
export const ROOM_FRAME = new Matrix4().makeRotationY(Math.PI / 2).setPosition(0, FLOOR, 0);
const at = (x: number, y: number, z: number): P3 => [-z, y, x], DESK = Math.PI / 2, BACK = Math.PI;
const ANKLE = 0.09;

/** At the computer. `x` and `y` are where the pointer is, -1 to 1; `lean` is how close he gets to the screen. */
export function atDesk(x: number, y: number, press: number, lean: number, breath: number, out: Stance): Stance {
  const s = Math.sin(breath * 1.7) * 0.012, b: Body = {
    hips: at(SEAT.x, 0.575, SEAT.z), yaw: DESK, bend: [-0.06 + 0.1 * lean, 0.1 + 0.18 * lean + s, 0.18 + 0.2 * lean, 0.12 + 0.05 * lean - 0.04 * y], twist: -0.06, look: -0.1 * x + 0.05,
    hands: [at(SEAT.x - 0.2, 0.845, -1.03), at(MOUSE.x + x * 0.045 - 0.01, 0.865 - 0.004 * press, MOUSE.z + y * 0.03 + 0.115)],
    feet: [at(SEAT.x - 0.14, ANKLE, -0.93), at(SEAT.x + 0.13, ANKLE + 0.03, -0.84)], tip: [0, 0.25],
  };
  return write(flat(b), ROOM_FRAME, out);
}

const sitting: Body = { hips: at(SEAT.x, 0.575, SEAT.z), yaw: DESK, bend: [-0.04, 0.1, 0.18, 0.1], hands: [at(-1.1, 0.845, -1.03), at(-0.55, 0.86, -0.95)], feet: [at(-1.04, ANKLE, -0.93), at(-0.77, ANKLE, -0.84)] };
/** Ordered: both fists in the air, then a rub of the hands. */
export const CHEER = new Move([
  { t: 0, body: sitting },
  { t: 0.22, body: { ...sitting, bend: [0.02, 0.25, 0.32, 0.25], hands: [at(-1.16, 0.95, -0.82), at(-0.62, 0.95, -0.82)] } },
  { t: 0.5, body: { ...sitting, bend: [-0.16, -0.12, -0.12, -0.28], hands: [at(-1.24, 1.62, -0.6), at(-0.52, 1.66, -0.62)] } },
  { t: 0.72, body: { ...sitting, bend: [-0.1, 0, 0, -0.1], hands: [at(-1.2, 1.42, -0.72), at(-0.6, 1.4, -0.72)] } },
  { t: 0.95, body: { ...sitting, bend: [-0.16, -0.12, -0.12, -0.3], hands: [at(-1.24, 1.63, -0.6), at(-0.52, 1.67, -0.62)] } },
  { t: 1.5, body: { ...sitting, bend: [-0.02, 0.1, 0.12, 0.05], hands: [at(-1.0, 1.1, -0.86), at(-0.8, 1.1, -0.86)] } },
], true);

/** Into the webcam: a hand up, a wave, and both hands at his viewers. */
export const HELLO = new Move([
  { t: 0, body: { ...sitting, bend: [0.02, 0.2, 0.26, 0.12] } },
  { t: 0.35, body: { ...sitting, bend: [0, 0.12, 0.16, 0.02], hands: [at(-1.1, 0.86, -1.0), at(-0.58, 1.3, -0.78)] } },
  { t: 0.6, body: { ...sitting, bend: [0, 0.1, 0.14, -0.02], look: 0.12, hands: [at(-1.1, 0.86, -1.0), at(-0.48, 1.4, -0.8)] } },
  { t: 0.82, body: { ...sitting, bend: [0, 0.1, 0.14, 0], look: -0.06, hands: [at(-1.1, 0.86, -1.0), at(-0.64, 1.4, -0.8)] } },
  { t: 1.04, body: { ...sitting, bend: [0, 0.1, 0.14, -0.02], look: 0.12, hands: [at(-1.1, 0.86, -1.0), at(-0.48, 1.4, -0.8)] } },
  { t: 1.35, body: { ...sitting, bend: [0.04, 0.2, 0.28, 0.06], hands: [at(-1.16, 1.12, -0.96), at(-0.64, 1.12, -0.96)] } },
  { t: 1.6, body: { ...sitting, bend: [0.06, 0.26, 0.32, 0], hands: [at(-1.14, 1.2, -1.06), at(-0.66, 1.2, -1.06)] } },
  { t: 2.4, body: { ...sitting, bend: [0.04, 0.22, 0.28, 0.12] } },
], true);

const hipsDown = BED.y + 0.115, lying = BED.x + 0.02;
const flop: Body = {
  hips: at(lying, hipsDown, BED.z + 0.06), yaw: 0.02, bend: [1.56, 1.6, 1.58, 1.35], look: 0.75,
  hands: [at(lying + 0.72, BED.y + 0.09, BED.z - 0.42), at(lying + 0.5, BED.y + 0.09, BED.z + 0.6)], feet: [at(lying - 0.8, BED.y + 0.1, BED.z - 0.08), at(lying - 0.78, BED.y + 0.13, BED.z + 0.25)], tip: [2.6, 2.5],
};
const lifted = (b: Body, by: number, legs: number): Body => ({
  ...b, hips: [b.hips[0], b.hips[1] + by, b.hips[2]], hands: b.hands.map(([x, y, z]) => [x, y + by * 0.7, z]) as unknown as Body['hands'], feet: b.feet.map(([x, y, z]) => [x, y + legs, z]) as unknown as Body['feet'],
});
/** Out of the chair, three steps, and a dive onto the bed. */
export const DIVE = new Move([
  { t: 0, body: sitting },
  { t: 0.28, body: { hips: at(-0.86, 0.66, -0.42), yaw: 1.2, bend: [0.5, 0.6, 0.6, 0.25], look: -0.4, hands: [at(-1.0, 0.86, -0.85), at(-0.42, 0.88, -0.72)], feet: [at(-0.92, ANKLE, -0.7), at(-0.62, ANKLE, -0.34)], tip: [0.3, 0] } },
  { t: 0.55, body: { hips: at(-0.55, 0.9, -0.1), yaw: 0.35, bend: [0.22, 0.28, 0.28, 0.05], look: 0.1, hands: [at(-0.6, 1.0, -0.42), at(-0.3, 1.1, 0.16)], feet: [at(-0.7, 0.2, -0.28), at(-0.4, ANKLE, 0.02)], tip: [0.8, 0] } },
  { t: 0.78, body: { hips: at(-0.14, 0.93, 0.02), yaw: 0.05, bend: [0.18, 0.22, 0.2, 0], hands: [at(-0.38, 1.02, -0.26), at(0.14, 1.16, 0.16)], feet: [at(0.1, 0.12, -0.05), at(-0.44, 0.2, 0.1)], tip: [0, 0.9] } },
  { t: 1.0, body: { hips: at(0.26, 0.9, 0.0), yaw: 0.1, bend: [0.26, 0.3, 0.3, 0], hands: [at(0.5, 1.02, -0.3), at(0.02, 0.95, 0.26)], feet: [at(-0.02, 0.17, -0.08), at(0.44, ANKLE, 0.06)], tip: [0.8, 0] } },
  // Down on the left leg, arms back, and up.
  { t: 1.18, body: { hips: at(0.62, 0.8, -0.06), yaw: 0.3, bend: [0.52, 0.55, 0.5, -0.1], hands: [at(0.28, 0.78, -0.3), at(0.3, 0.8, 0.26)], feet: [at(0.68, ANKLE, -0.1), at(0.38, 0.2, 0.08)], tip: [0.1, 0.9] } },
  { t: 1.38, body: { hips: at(1.0, 1.13, -0.34), yaw: 0.5, bend: [0.85, 0.75, 0.6, -0.25], hands: [at(1.5, 1.62, -0.78), at(1.62, 1.55, -0.28)], feet: [at(0.62, 0.42, -0.06), at(0.42, 0.62, 0.12)], tip: [1.5, 1.7] } },
  { t: 1.62, body: { hips: at(1.5, 1.24, -0.75), yaw: 0.35, bend: [1.42, 1.25, 1.1, 0.4], hands: [at(2.16, 1.36, -1.3), at(2.22, 1.32, -0.75)], feet: [at(0.76, 1.24, -0.36), at(0.78, 1.42, -0.2)], tip: [2.6, 2.7] } },
  { t: 1.88, body: { ...lifted(flop, 0.0, 0.34), yaw: 0.1 } },
  { t: 1.98, body: { ...lifted(flop, -0.055, 0.2) } },
  { t: 2.18, body: { ...lifted(flop, 0.17, 0.1) } },
  { t: 2.4, body: { ...lifted(flop, -0.02, 0.12) } },
  { t: 2.56, body: { ...lifted(flop, 0.03, 0.02) } },
  { t: 2.75, body: flop },
  { t: 3.4, body: flop },
], true);
/** Seconds into the dive at which he lands, and lands again. */
export const LANDS = [1.88, 2.38] as const;

const asleep: Body = {
  hips: at(lying - 0.02, hipsDown, BED.z + 0.02), yaw: BACK, bend: [-1.55, -1.5, -1.42, -1.2], look: 0.35,
  hands: [at(lying + 0.05, BED.y + 0.1, BED.z - 0.36), at(lying + 0.05, BED.y + 0.1, BED.z + 0.36)], feet: [at(1.14, BED.y + 0.12, BED.z - 0.12), at(1.18, BED.y + 0.12, BED.z + 0.16)], tip: [-1.2, -1.2],
};
const upright: Body = { ...asleep, bend: [-0.62, -0.12, 0.02, 0.02], look: 0, hands: [at(lying - 0.05, BED.y + 0.16, BED.z - 0.36), at(lying - 0.05, BED.y + 0.16, BED.z + 0.36)] };
/** Bolt upright at the bell, a look around, and he knows what day it is. */
export const WAKE = new Move([
  { t: 0, body: asleep }, { t: 0.12, body: { ...asleep, bend: [-1.52, -1.4, -1.2, -0.75], look: 0 } }, { t: 0.36, body: { ...upright, bend: [-0.5, 0.06, 0.2, 0.02] } }, { t: 0.55, body: upright },
  { t: 0.8, body: { ...upright, twist: 0.12, look: 0.6 } }, { t: 1.05, body: { ...upright, twist: 0.1, look: 0.55 } }, { t: 1.25, body: { ...upright, look: -0.1 } },
  { t: 1.5, body: { ...upright, bend: [-0.7, -0.3, -0.25, -0.35], hands: [at(lying + 0.05, 1.62, BED.z - 0.42), at(lying + 0.05, 1.64, BED.z + 0.42)] } },
  { t: 1.72, body: { ...upright, bend: [-0.6, -0.1, 0, -0.1], hands: [at(lying - 0.05, 1.4, BED.z - 0.36), at(lying - 0.05, 1.42, BED.z + 0.36)] } },
  { t: 1.95, body: { ...upright, bend: [-0.7, -0.3, -0.25, -0.35], hands: [at(lying + 0.05, 1.63, BED.z - 0.42), at(lying + 0.05, 1.65, BED.z + 0.42)] } },
  { t: 2.6, body: { ...upright, bend: [-0.7, -0.3, -0.25, -0.3], hands: [at(lying + 0.05, 1.6, BED.z - 0.44), at(lying + 0.05, 1.62, BED.z + 0.44)] } },
], true);

const sag = (b: Body, k: number): Body => ({ ...b, bend: [b.bend[0], b.bend[1], b.bend[2] + 0.05 * k, b.bend[3] + 0.09 * k], hips: [b.hips[0], b.hips[1] + 0.006 * k, b.hips[2]] });
/** Asleep and snoring: `k` is how full his chest is, 0..1. */
export const sleep = (k: number, out: Stance): Stance => write(flat(sag(asleep, k)), ROOM_FRAME, out);

/** The shapes that hold the blanket up, from the joints of whoever lies under it. */
export function under(p: (name: 'pelvis' | 'chest' | 'shinL' | 'shinR' | 'footL' | 'footR' | 'thighL' | 'thighR') => Vector3, sitting: number): Lump[] {
  const v = (n: Parameters<typeof p>[0], up = 0): [number, number, number] => { const q = p(n); return [q.x, q.y - FLOOR + up, q.z]; };
  const out: Lump[] = [];
  for (const s of ['L', 'R'] as const) out.push({ a: v(`thigh${s}`), b: v(`shin${s}`), r: 0.085 }, { a: v(`shin${s}`), b: v(`foot${s}`), r: 0.065 }, { a: v(`foot${s}`), b: v(`foot${s}`, 0.1), r: 0.06 });
  if (sitting < 1) { const a = v('pelvis'), b = v('chest'), k = 1 - sitting; out.push({ a, b: [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k * 0.4, a[2] + (b[2] - a[2]) * k], r: 0.15 }); }
  return out;
}

// On the doorstep the frame stands on the threshold: x to his left, z out of the door.
const stand = (x: number, z: number, more: Partial<Body> = {}): Body => ({
  hips: [x, 0.945, z], yaw: 0, bend: [0, 0.03, 0.04, 0], hands: [[x + 0.3, 0.86, z + 0.08], [x - 0.3, 0.86, z + 0.08]], feet: [[x + 0.13, ANKLE, z], [x - 0.13, ANKLE, z + 0.03]], ...more,
});
/** Where the box he takes stands, its size, and when he has it: seconds, in the frame of the doorstep. */
export const TAKE = { at: 2.35, x: 0, y: 0.36, z: 0.86 };
/** Out of the door, arms up at the sight of it all, then the box at the top is his. `half` is half the width of that box. */
export const collect = (half: number, top: number): Move => new Move([
  { t: 0, body: stand(0, -0.95, { bend: [0.04, 0.06, 0.06, 0], hands: [[0.32, 0.9, -0.9], [-0.26, 1.02, -0.62]] }) },
  { t: 0.35, body: stand(0.02, -0.62, { bend: [0.06, 0.1, 0.1, 0.12], hands: [[0.3, 0.92, -0.5], [-0.3, 1.0, -0.36]], feet: [[0.13, ANKLE, -0.36], [-0.12, 0.13, -0.86]], tip: [0, 0.6] }) },
  { t: 0.65, body: stand(0, -0.18, { bend: [0.03, 0.06, 0.1, 0.32], hands: [[0.32, 0.9, -0.08], [-0.32, 0.9, -0.05]], feet: [[0.13, ANKLE, -0.3], [-0.13, ANKLE, 0.0]], tip: [0.3, 0] }) },
  { t: 1.0, body: stand(0, -0.02, { bend: [0.03, 0.1, 0.16, 0.42] }) },
  { t: 1.16, body: stand(0, -0.02, { hips: [0, 0.84, -0.03], bend: [0.16, 0.2, 0.2, 0.2], hands: [[0.32, 0.78, 0.05], [-0.32, 0.78, 0.05]] }) },
  { t: 1.36, body: stand(0, 0, { hips: [0, 1.07, 0], bend: [-0.08, -0.1, -0.12, -0.2], hands: [[0.38, 1.82, 0.02], [-0.38, 1.84, 0.02]], feet: [[0.17, 0.2, -0.02], [-0.17, 0.22, 0]], tip: [0.7, 0.7] }) },
  { t: 1.58, body: stand(0, 0.02, { hips: [0, 0.89, 0], bend: [0.06, 0.06, 0.04, 0.05], hands: [[0.42, 1.55, 0.06], [-0.42, 1.55, 0.06]] }) },
  { t: 2.1, body: stand(0, 0.12, { hips: [0, 0.8, 0.14], bend: [0.5, 0.62, 0.62, 0.45], hands: [[half + 0.12, top - 0.02, TAKE.z - 0.02], [-half - 0.12, top - 0.02, TAKE.z - 0.02]] }) },
  { t: TAKE.at, body: stand(0, 0.14, { hips: [0, 0.77, 0.14], bend: [0.52, 0.66, 0.68, 0.45], hands: [[half, top - 0.08, TAKE.z], [-half, top - 0.08, TAKE.z]] }) },
  { t: 2.75, body: stand(0, 0.06, { bend: [0.05, 0.1, 0.1, 0.02], hands: [[half, 1.28, 0.42], [-half, 1.28, 0.42]] }) },
  { t: 3.05, body: stand(0, 0.04, { hips: [0, 0.95, 0.02], bend: [-0.06, -0.08, -0.08, -0.3], hands: [[half, 1.98, 0.12], [-half, 1.98, 0.12]] }) },
  { t: 3.6, body: stand(0, 0.04, { hips: [0, 0.94, 0.02], bend: [-0.05, -0.08, -0.08, -0.28], look: 0.1, hands: [[half, 1.94, 0.12], [-half, 1.94, 0.12]] }) },
  { t: 4.4, body: stand(0, 0.04, { hips: [0, 0.94, 0.02], bend: [-0.05, -0.08, -0.08, -0.26], hands: [[half, 1.95, 0.12], [-half, 1.95, 0.12]] }) },
], true);

const HAND = new Vector3(), FOOT = new Vector3();
/** On his bike, hands on the bar and feet on the pedals. `down` puts the left foot on the ground, `push` is how hard he treads. */
export function ride(bike: Bike, out: Stance, down = 0, push = 0, look = 0): Stance {
  const [, sy, sz] = BIKE.saddle, sway = Math.sin(bike.turned) * 0.02 * push, k = ease(down), hands: P3[] = [], feet: P3[] = [], tip: number[] = [];
  for (const s of [1, -1]) {
    bike.grip(s, HAND); hands.push([HAND.x + s * 0.015, HAND.y + 0.045, HAND.z - 0.085]);
    bike.pedal(s, FOOT);
    const low = s > 0 ? k : 0, y = FOOT.y + 0.1, x = FOOT.x + s * 0.01, z = FOOT.z - 0.09;
    feet.push([x + (0.34 - x) * low, y + (0.13 - y) * low, z + (0.02 - z) * low]); tip.push(0.22 - 0.2 * Math.cos(bike.turned) * s);
  }
  return write(flat({
    hips: [sway + 0.05 * k, sy + 0.085 - 0.05 * k, sz + 0.02 + 0.1 * k], yaw: 0, bend: [0.24 + 0.08 * push, 0.34 + 0.06 * push, 0.34, -0.02], twist: sway * 2, look,
    hands: hands as [P3, P3], feet: feet as [P3, P3], tip: tip as [number, number],
  }), bike.group.matrixWorld, out);
}

/** From the side of the rail to the saddle, in the frame of the bike: a hand on the bar, the right leg over behind, and the left foot stays down. */
export const MOUNT = new Move([
  { t: 0, body: { hips: [1.62, 0.95, 0.12], yaw: -1.45, bend: [0.06, 0.1, 0.1, 0.05], hands: [[1.4, 0.95, 0.42], [1.5, 0.92, -0.2]], feet: [[1.32, ANKLE, 0.24], [1.8, 0.14, 0.0]], tip: [0, 0.6] } },
  { t: 0.32, body: { hips: [1.08, 0.95, 0.06], yaw: -1.35, bend: [0.08, 0.14, 0.14, 0.1], hands: [[0.72, 1.05, 0.38], [0.86, 0.96, -0.1]], feet: [[1.24, 0.12, 0.2], [0.8, ANKLE, -0.06]], tip: [0.5, 0] } },
  { t: 0.66, body: { hips: [0.56, 0.93, 0.02], yaw: -0.75, bend: [0.16, 0.22, 0.2, 0.08], hands: [[0.34, 1.1, 0.14], [-0.12, 1.1, 0.16]], feet: [[0.42, ANKLE, 0.06], [0.74, 0.14, -0.2]], tip: [0, 0.7] } },
  { t: 1.0, body: { hips: [0.28, 0.98, -0.1], yaw: 0.2, bend: [0.36, 0.36, 0.3, 0], hands: [[0.32, 1.1, 0.12], [-0.25, 1.1, 0.13]], feet: [[0.36, ANKLE, 0.04], [0.1, 0.88, -0.66]], tip: [0, 1.2] } },
  { t: 1.3, body: { hips: [0.06, 0.98, -0.14], yaw: 0.02, bend: [0.24, 0.32, 0.32, 0], hands: [[0.3, 1.1, 0.12], [-0.3, 1.1, 0.12]], feet: [[0.34, 0.12, 0.02], [-0.16, 0.5, -0.12]], tip: [0, 0.4] } },
  { t: 1.6, body: { hips: [0.05, 0.96, -0.12], yaw: 0, bend: [0.24, 0.32, 0.32, 0], hands: [[0.3, 1.1, 0.12], [-0.3, 1.1, 0.12]], feet: [[0.34, 0.12, 0.02], [-0.13, 0.4, 0.02]] } },
], true);

/** From the saddle to his place at the rail, `x` metres ahead of the bike and `z` to its left. The kerb is `kerb` high. */
export const dismount = (z: number, x: number, kerb: number): Move => {
  const rail: Body = { hips: [z, 0.94 + kerb, x], yaw: Math.PI / 2, bend: [0.05, 0.1, 0.12, 0.35], hands: [[z + 0.3, 1.02 + kerb, x + 0.24], [z + 0.3, 1.02 + kerb, x - 0.24]], feet: [[z - 0.02, ANKLE + kerb, x + 0.13], [z, ANKLE + kerb, x - 0.13]] };
  return new Move([
    { t: 0, body: { hips: [0.05, 0.95, -0.1], yaw: 0, bend: [0.24, 0.3, 0.3, 0], hands: [[0.3, 1.1, 0.12], [-0.3, 1.1, 0.12]], feet: [[0.34, 0.12, 0.02], [-0.13, 0.4, 0.02]] } },
    { t: 0.4, body: { hips: [0.28, 0.98, -0.1], yaw: 0.25, bend: [0.36, 0.36, 0.3, 0], hands: [[0.34, 1.1, 0.14], [-0.2, 1.1, 0.14]], feet: [[0.36, ANKLE, 0.04], [-0.05, 0.86, -0.62]], tip: [0, 1.2] } },
    { t: 0.75, body: { hips: [0.52, 0.93, 0.06], yaw: 0.6, bend: [0.12, 0.16, 0.14, 0.05], hands: [[0.72, 1.0, 0.36], [0.16, 1.0, 0.1]], feet: [[0.42, ANKLE, 0.08], [0.6, 0.13, 0.26]], tip: [0.2, 0] } },
    { t: 1.1, body: { hips: [z * 0.55, 0.95 + kerb * 0.4, x * 0.55], yaw: 0.8, bend: [0.08, 0.1, 0.1, 0.05], hands: [[z * 0.55 + 0.34, 0.95, x * 0.55 + 0.12], [z * 0.55 - 0.05, 0.98, x * 0.55 - 0.1]], feet: [[z * 0.72, ANKLE + kerb, x * 0.72 + 0.1], [0.62, 0.2, 0.3]], tip: [0, 0.9] } },
    { t: 1.45, body: { hips: [z * 0.86, 0.95 + kerb, x * 0.86], yaw: 1.1, bend: [0.06, 0.1, 0.1, 0.1], hands: [[z * 0.86 + 0.22, 0.98 + kerb, x * 0.86 + 0.28], [z * 0.86 + 0.16, 1.0 + kerb, x * 0.86 - 0.26]], feet: [[z * 0.76, 0.16 + kerb, x * 0.74 + 0.1], [z * 0.96, ANKLE + kerb, x * 0.92 - 0.1]], tip: [0.7, 0] } },
    { t: 1.8, body: rail }, { t: 6, body: rail },
  ], true);
};
