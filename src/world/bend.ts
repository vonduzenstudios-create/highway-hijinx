/**
 * Bends and hills for the drive. The road that physics and drivers know is straight and flat; the picture alone
 * is bent, in the vertex shaders, around wherever the camera is. So nothing but the picture and the pull on the
 * player's car has to know about it. Off (`amount` 0) on the bridge.
 */

/** Height of a wave in metres, its length along the road in metres, and where it starts. */
const SIDE = [[46, 1510, 0.4], [15, 640, 2.1]], UP = [[5.5, 830, 1.1], [2.2, 370, 0.2]];

const at = (waves: number[][], z: number) => waves.reduce((s, [a, l, p]) => s + a * Math.sin((z * 2 * Math.PI) / l + p), 0);
const slope = (waves: number[][], z: number) => waves.reduce((s, [a, l, p]) => s + ((a * 2 * Math.PI) / l) * Math.cos((z * 2 * Math.PI) / l + p), 0);

/** Where the camera is, how strongly the road bends, then place and slope of the road there: sideways and up. */
const road = new Float32Array(6);
/** The uniform every shader that draws something in the world needs. One array, shared by all of them. */
export const ROAD_BEND = { value: road };

/** How strongly the road is drawn bent: 0 is the straight road at the bridge, 1 a drive. */
export const bending = { amount: 0 };

/** Call before drawing, with the camera's place along the road. */
export function lookFrom(z: number): void {
  const { amount } = bending;
  road.set([z, amount, at(SIDE, z), slope(SIDE, z), at(UP, z), slope(UP, z)]);
}

/** For a picture of something that is not on the road, like a room: no bend, whatever the last drive left behind. */
export function lookStraight(): void { road.fill(0); }

/** How far the picture shows something at `z` from where it is: sideways and up, metres. */
export const shiftX = (z: number) => road[1] * (at(SIDE, z) - road[2] - road[3] * (z - road[0]));
export const shiftY = (z: number) => road[1] * (at(UP, z) - road[4] - road[5] * (z - road[0]));

/** Which way the road runs where the camera is, in radians from straight on. */
export const heading = () => Math.atan(road[1] * road[3]);

/** Seen from above: how far the road lies to the side of a straight one, metres, and how much further with each metre along it. */
export const wayX = (z: number) => bending.amount * at(SIDE, z);
export const wayTurn = (z: number) => bending.amount * slope(SIDE, z);

/** How sharply the road turns, 1/m. Positive turns toward +x when z grows. */
export const curvature = (z: number) => -SIDE.reduce((s, [a, l, p]) => s + a * ((2 * Math.PI) / l) ** 2 * Math.sin((z * 2 * Math.PI) / l + p), 0);

const glsl = (waves: number[][]) => waves.map(([a, l, p]) => `${a.toFixed(2)} * sin(z * ${((2 * Math.PI) / l).toFixed(8)} + ${p.toFixed(3)})`).join(' + ');
/** `hhBend(z)` is what to add to a world position before the camera looks at it. Needs `ROAD_BEND` as the uniform `hhRoad`; without it nothing bends. */
export const BEND = /* glsl */ `
#ifndef HH_BEND
#define HH_BEND
uniform float hhRoad[6];
vec3 hhBend(float z) {
  if (hhRoad[1] == 0.) return vec3(0.);
  float s = z - hhRoad[0];
  return hhRoad[1] * vec3(${glsl(SIDE)} - hhRoad[2] - hhRoad[3] * s, ${glsl(UP)} - hhRoad[4] - hhRoad[5] * s, 0.);
}
#endif
`;
