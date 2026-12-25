import { TRACK, TRACK_FADE } from '../core/weather';
import { BRIDGE, INNER_EDGE, LANE_WIDTH, LANES, PERIOD } from '../world/road';
import { inAir } from './air';

const f = (n: number) => n.toFixed(4);

/** `coverAt()` of core/weather.ts, and what the ground shader needs around it. */
export const GROUND_HEAD = /* glsl */ `
float hhCoverAt(float x) {
  float c = ${inAir('cover')}, l = (abs(x) - ${f(INNER_EDGE)}) / ${f(LANE_WIDTH)};
  if (l < 0. || l > ${f(LANES)}) return min(1., c * 1.6);
  float d = (abs(fract(l) - .5) * ${f(LANE_WIDTH)} - ${f(TRACK)}) / ${f(TRACK_FADE)}, rut = max(0., 1. - d * d);
  return c * (1. - rut * rut * (1. - .8 * c));
}
/** Rings that drops make in standing water. Tilts the surface. */
vec2 hhRings(vec2 q, float t) {
  vec2 sum = vec2(0.);
  for (int k = 0; k < 3; k++) {
    vec2 g = q * (3.4 + float(k)) + float(k) * 17.3, c = floor(g), f = fract(g) - .5; float r = hhH1(c + float(k) * 3.), age = fract(t * (1.1 + .5 * r) + r * 7.);
    // Every time it comes round, somewhere else.
    vec2 o = f - (vec2(hhH1(c + floor(t * (1.1 + .5 * r) + r * 7.)), hhH1(c.yx + 5. + floor(t * (1.1 + .5 * r) + r * 7.))) - .5) * .5; float d = length(o), w = d - age * .36;
    sum += o / max(d, .02) * sin(w * 62.) * exp(-w * w * 420.) * (1. - age) * (1. - age);
  }
  return sum;
}`;

/**
 * Turns the surface `s` of a scenery material wet or white, after its own look is known. `hhDip` is how much lower
 * than its surroundings a place lies: that is where water stands. `road` has wheel tracks, `soft` is grass and earth, `none` stands under a roof.
 */
export const ground = (kind: 'road' | 'deck' | 'stone' | 'steel' | 'soft' | 'none'): string => {
  if (kind === 'none') return '';
  const road = kind === 'road', flat = road || kind === 'deck';
  return /* glsl */ `
  if (${inAir('wet')} + ${inAir('cover')} > 0.) {
    float hhZ = p.z - ${f(PERIOD)} * floor(p.z / ${f(PERIOD)} + .5), hhUp = smoothstep(.5, .92, N.y), hhG = hhN(p.xz * 1.1);
    // Under the bridge it is dry, but for what the tyres carry in.
    float hhDry = smoothstep(${f(BRIDGE.halfWidth + 0.3)}, ${f(BRIDGE.halfWidth - 0.9)}, abs(hhZ) + (hhG - .5) * 1.4) * step(p.y, ${f(BRIDGE.under + 0.3)}) * step(abs(p.x), ${f(BRIDGE.reach + 0.5)});
    float hhWet = ${inAir('wet')} * (1. - hhDry * ${flat ? '.55' : '.9'});
    if (hhWet > 0.) {
      ${flat ? /* glsl */ `
      float hhLow = hhF(p.xz * vec2(.42, .06) + 7.) * .62 + hhF(p.xz * vec2(1.5, .3) + 3.) * .38 + hhDip, hhPool = smoothstep(.54, .68, hhLow) * smoothstep(.5, .9, hhWet) * hhUp;
      s.c *= mix(1., .46, hhWet); s.r = mix(s.r, mix(.27, .05, hhPool), hhWet); s.n *= 1. - hhWet * mix(.5, .98, hhPool); hhMirror = hhWet * hhUp * mix(.45, 1., hhPool);
      // Drops that strike: rings close by, a restless shimmer further off.
      if (${inAir('rain')} > 0. && hhPx < .05 && hhDry < .5) {
        #ifndef HH_SIMPLE
        float hhSee = clamp(1.3 - hhPx * 70., 0., 1.);
        if (hhSee > 0.) s.n += hhRings(p.xz, ${inAir('time')}) * hhSee * (.12 + .3 * hhPool) * ${inAir('rain')};
        #endif
        vec2 hhQ = p.xz * 16. + floor(${inAir('time')} * 14.) * 7.31;
        s.n += (vec2(hhN(hhQ), hhN(hhQ + 31.)) - .5) * .09 * ${inAir('rain')} * clamp(1.6 - hhPx * 32., 0., 1.);
      }` : kind === 'soft' ? 's.c *= mix(1., .72, hhWet); s.r = mix(s.r, .62, hhWet);'
      : kind === 'steel' ? 's.r = mix(s.r, .22, hhWet * .7);' : /* glsl */ `
      // Rain wets the tops and runs down the sides.
      float hhRun = max(hhUp, smoothstep(.3, .62, hhF(vec2(uv.x * 2.3, uv.y * .3)) + .12)); s.c *= mix(1., .55, hhWet * hhRun); s.r = mix(s.r, .34, hhWet * hhRun * .8); s.n *= 1. - .5 * hhWet * hhRun;`}
    }
    float hhLies = ${road ? 'hhCoverAt(p.x)' : `min(1., ${inAir('cover')} * ${kind === 'soft' ? '2.1' : '1.5'})`} * (1. - hhDry) * ${kind === 'steel' || kind === 'stone' ? 'smoothstep(.45, .8, N.y)' : 'smoothstep(.2, .6, N.y)'};
    if (hhLies > 0.) {
      if (${inAir('white')} > 0.) {
        float hhR = hhF(p.xz * ${road ? 'vec2(1.1, .35)' : 'vec2(.8)'}) * .5 + hhF(p.xz * ${road ? 'vec2(7., 1.6)' : 'vec2(4.5)'} + 5.) * .33 + hhN(p.xz * 27.) * .17;
        float hhA = smoothstep(hhR - .16, hhR + .16, hhLies * 1.34 - .16), hhThick = smoothstep(.35, 1., hhLies);
        ${road ? /* glsl */ `
        // Between fresh white and wet road lies grey slush, streaked by the tyres.
        vec3 hhTone = mix(vec3(.42, .415, .41), vec3(.80, .82, .86), smoothstep(.25, .95, hhLies + (hhF(vec2(p.x * 9., p.z * .22)) - .5) * .5));` : 'vec3 hhTone = vec3(.80, .82, .86);'}
        s.c = mix(s.c, hhTone * (.9 + .16 * hhR), hhA); s.r = mix(s.r, .78, hhA); hhMirror *= 1. - hhA; ${kind === 'steel' ? 'hhMetal *= 1. - hhA;' : ''}
        #ifdef HH_SIMPLE
        s.n = mix(s.n, vec2(0.), hhA * .8);
        #else
        s.n = mix(s.n, (texture2D(hhSnowN, uv / 1.7).rg + texture2D(hhSnowN, uv.yx / 2.9 + .4).rg - 1.) * (.55 + .6 * hhThick) * ${flat ? '.4' : '1.'}, hhA);
        #endif
        ${flat ? /* glsl */ `
        // Loose snow blown over the ground in low, quick veils.
        if (${inAir('snow')} > .5) {
          vec2 hhW = normalize(vec2(${inAir('windX')}, ${inAir('windZ')})), hhS = vec2(dot(p.xz, hhW), dot(p.xz, vec2(-hhW.y, hhW.x)));
          float hhV = hhF(vec2(hhS.x * .16 - ${inAir('time')} * 1.9, hhS.y * .75 + hhN(vec2(hhS.x * .1, 4.)) * 3.));
          s.c = mix(s.c, vec3(.82, .84, .87), .62 * smoothstep(.46, .72, hhV) * (1. - hhDry));
        }` : ''}
      } else {
        // Hailstones: single white grains close by, a pale bloom far away.
        float hhSee = clamp(1.25 - hhPx * 42., 0., 1.), hhFar = hhLies * (.45 + .5 * hhF(p.xz * vec2(1.7, .6))), hhDots = 0.;
        if (hhSee > 0.) for (int k = 0; k < 2; k++) {
          vec2 q = p.xz * (k == 0 ? 21. : 36.) + float(k) * 9.7, c = floor(q), o = fract(q) - .5 - (vec2(hhH1(c), hhH1(c + 3.7)) - .5) * .5; float d = length(o), is = step(hhH1(c + 8.1), hhLies * (.12 + .95 * hhF(p.xz * 1.3)));
          float dot1 = is * smoothstep(.34, .26, d); hhDots = max(hhDots, dot1); s.n += o * dot1 * 3. * hhSee;
        }
        float hhA = mix(hhFar, hhDots, hhSee);
        s.c = mix(s.c, vec3(.74, .77, .79), hhA); s.r = mix(s.r, .4, hhA); ${kind === 'steel' ? 'hhMetal *= 1. - hhA;' : ''}
      }
    }
  }`;
};
