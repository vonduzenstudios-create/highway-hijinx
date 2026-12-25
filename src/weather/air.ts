/**
 * What every shader knows about the weather: one short list of numbers, shared by all of them as the uniform `hhAir`.
 * Written by `Skies` (light and haze), `Lamps` (where its lists begin) and `WeatherSystem` (the rest). No DOM.
 */
export const AIR = {
  /** Colour of the haze, and what the sun or moon adds to it on their side. */
  haze: 0, glare: 3,
  /** How bright daylight is against a clear day: for everything whose light is a fixed number in a shader. */
  day: 6,
  /** Strength of the street lamps, and of what the lamps of cars throw on their surroundings. */
  street: 7, beams: 8,
  wet: 9, cover: 10, rain: 11, snow: 12, hail: 13,
  /** Seconds, wrapped every ten minutes. */
  time: 14,
  /** Where the lists in the lamp texture begin along the road, metres. */
  from: 15,
  /** How dark it is under cars, where the sun's shadow does not say it. */
  under: 16,
  /** Snow that sticks to things, 0 to 1. Not hail. */
  white: 17,
  windX: 18, windZ: 19,
  /** How many car lamps a pixel looks at, at most. */
  most: 20,
  /** Sunlight, against that of a clear day. */
  sun: 21,
  /** 1 while the camera sits in a car: its roof keeps the lamps off what is close by. */
  within: 22,
} as const;
export const AIR_SIZE = 23;

/** One array, never replaced. */
export const air = new Float32Array(AIR_SIZE);
air[AIR.day] = air[AIR.sun] = 1;
/** For the uniforms of a material of one's own. */
export const AIR_UNIFORM = { value: air };

/** Declares `hhAir` once, however many pieces of shader ask for it. */
export const AIR_GLSL = /* glsl */ `
#ifndef HH_AIR
#define HH_AIR
uniform float hhAir[${AIR_SIZE}];
#endif
`;
/** The name of a number in a shader. */
export const inAir = (k: keyof typeof AIR): string => `hhAir[${AIR[k]}]`;
