import { BRIDGE, PERIOD } from '../world/road';
import { AIR_GLSL, inAir } from './air';

/** Street lamps: metres between posts, where one of them stands, height and distance from the middle of the road of the heads. */
export const POST = { every: 58, at: 34, y: 11.42, x: 2.5 };
/** Two more stand on the bridge, on the side away from the traffic one throws at. */
export const BRIDGE_POST = { x: 11, y: BRIDGE.deck + 6.2, z: 4.4 };

/** The lists of `Lamps`: the road is cut into slices, `SLICES` of `SLICE` metres, each with its own two halves. */
export const SLICE = 6, SLICES = 64, MOST = 6, NEAR_CARS = 3;
/** Texels in a row: four for each lamp, two for each car. */
export const LAMP_ROW = MOST * 4 + NEAR_CARS * 2;
/** Metres to either side of a car's middle where its lamps sit. */
export const APART = 0.62;

const f = (n: number) => n.toFixed(3);

/**
 * Light from the lamps of the road and of cars, worked out per pixel from their shape, without shadow maps.
 * `hhStreet` and `hhCarLamp` give the light that arrives at a place in the straight world, and where it comes from.
 */
export const LAMP_GLSL = /* glsl */ `
#ifndef HH_LAMPS
#define HH_LAMPS
${AIR_GLSL}
uniform highp sampler2D hhLights;
/** The row of the lists that belongs to a place, or -1 beyond them. */
int hhSlice(vec3 w) { float i = floor((w.z - ${inAir('from')}) / ${f(SLICE)}); return i < 0. || i >= ${f(SLICES)} ? -1 : int(i) * 2 + (w.x > 0. ? 1 : 0); }
/** Does the bridge stand between a place below it and a lamp above? */
float hhDeck(vec3 w, vec3 l) {
  if (w.y > ${f(BRIDGE.under)}) return 1.;
  float z = w.z - ${f(PERIOD)} * floor(w.z / ${f(PERIOD)} + .5), at = z + (l.z - w.z) * (${f(BRIDGE.under)} - w.y) / max(.1, l.y - w.y);
  return smoothstep(${f(BRIDGE.halfWidth - 0.2)}, ${f(BRIDGE.halfWidth + 0.25)}, abs(at));
}
vec3 hhHead(vec3 w, vec3 l, out vec3 to) {
  vec3 d = l - w; float r2 = dot(d, d) + .05; to = d / sqrt(r2);
  // Made to spread its light evenly along the road, and to let none out sideways.
  return vec3(1., .74, .46) * (${inAir('street')} * 210. * smoothstep(.17, .5, to.y) * (1. + 1.3 * smoothstep(1., .55, to.y)) / r2);
}
/** Lamp 0 or 1 of the two posts next to a place, 2 the one on the bridge. */
vec3 hhStreet(vec3 w, int i, out vec3 to) {
  if (i == 2) {
    w.z -= ${f(PERIOD)} * floor(w.z / ${f(PERIOD)} + .5);
    return w.y < ${f(BRIDGE.under)} || abs(w.z) > 9. ? vec3(0.) : hhHead(w, vec3(w.x < 0. ? ${f(-BRIDGE_POST.x)} : ${f(BRIDGE_POST.x)}, ${f(BRIDGE_POST.y)}, ${f(BRIDGE_POST.z - 1.6)}), to) * .3;
  }
  vec3 l = vec3(w.x < 0. ? ${f(-POST.x)} : ${f(POST.x)}, ${f(POST.y)}, (floor((w.z - ${f(POST.at)}) / ${f(POST.every)}) + float(i)) * ${f(POST.every)} + ${f(POST.at)});
  return hhHead(w, l, to) * hhDeck(w, l);
}
/** Low beam of one lamp: bright up to a sharp edge just below level, which rises toward the roadside. s to the left, f ahead. */
float hhLow(float s, float f, float el) {
  float az = s / (f + 1.6), edge = -.012 + .02 * smoothstep(.0, -.12, az), a = az / .24, b = az / .8;
  float hot = 1. / ((1. + a * a) * (1. + a * a)), wide = .3 / ((1. + b * b) * (1. + b * b));
  return (hot + wide) * (.006 + smoothstep(edge + .012, edge - .012, el) * exp(el * 7.));
}
/** Lamp i of a slice. False when there are no more. */
bool hhCarLamp(vec3 w, int row, int i, out vec3 to, out vec3 light) {
  vec4 a = texelFetch(hhLights, ivec2(i * 4, row), 0);
  light = vec3(0.); to = vec3(0., 1., 0.);
  if (a.w == 0.) return false;
  vec4 b = texelFetch(hhLights, ivec2(i * 4 + 1, row), 0), c = texelFetch(hhLights, ivec2(i * 4 + 2, row), 0);
  vec3 d = w - a.xyz; float ahead = dot(d, b.xyz), r2 = dot(d, d) + .15;
  to = -d / sqrt(r2);
  if (a.w < 0.) { light = c.rgb * (b.w * (a.w < -1.5 ? 1. : max(0., ahead / sqrt(r2))) / r2); return true; }
  if (ahead < .05) return true;
  vec4 e = texelFetch(hhLights, ivec2(i * 4 + 3, row), 0);
  float s = dot(d, c.xyz), el = dot(d, cross(b.xyz, c.xyz)) / (ahead + .5);
  float k = hhLow(s - ${f(APART)}, ahead, el) * c.w + hhLow(s + ${f(APART)}, ahead, el) * b.w;
  // The car in front keeps the light off what is before it.
  k *= 1. - smoothstep(e.x + .3, e.x + 1.4, ahead) * smoothstep(e.z * 1.15 + .02, e.z * .85, abs(s / ahead - e.y));
  light = vec3(1., .94, .85) * (k / r2 * smoothstep(0., 3.5, ahead));
  return true;
}
/** Share of the sky, or of a lamp in direction 'to', that cars leave to a place on the road. */
float hhBeside(vec3 w, int row, vec3 to) {
  if (row < 0 || w.y > .6) return 1.;
  float k = 1.;
  for (int i = 0; i < ${NEAR_CARS}; i++) {
    vec4 a = texelFetch(hhLights, ivec2(${MOST * 4} + i * 2, row), 0);
    if (a.z == 0. && a.w == 0.) break;
    vec4 b = texelFetch(hhLights, ivec2(${MOST * 4 + 1} + i * 2, row), 0);
    // Seen from where the light has passed half the height of the car.
    vec2 q = w.xz + to.xz / max(.25, to.y) * b.z * .5 - a.xy; q = abs(vec2(dot(q, vec2(a.w, -a.z)), dot(q, a.zw))) - b.xy;
    float e = length(max(q, 0.)) + min(max(q.x, q.y), 0.);
    k *= 1. - (1. - smoothstep(-.55, .3, e)) * b.w * smoothstep(.6, .1, w.y);
  }
  return k;
}
#endif
`;

/** Adds what those lamps do to a surface. Runs where three adds up the lights; `hhAlbedo`, `hhF0` and `hhGloss` say what it is made of. */
export const LAMP_LIT = /* glsl */ `
  if (${inAir('street')} + ${inAir('beams')} > 0.) {
    vec3 hhW = (vec4(-vViewPosition, 0.) * viewMatrix).xyz + cameraPosition; hhW -= hhBend(hhW.z);
    vec3 hhWn = (vec4(normal, 0.) * viewMatrix).xyz, hhWv = (vec4(geometryViewDir, 0.) * viewMatrix).xyz, hhTo, hhLit;
    int hhRow2 = hhSlice(hhW);
    if (${inAir('within')} > 0. && hhShareOfStreet == 1.) { float hhOut = smoothstep(1., 1.5, length(vViewPosition)); hhShareOfStreet = mix(.22, 1., hhOut); hhShareOfBeams = mix(.1, 1., hhOut); }
    if (${inAir('street')} > 0.) for (int i = 0; i < 3; i++) {
      hhLit = hhStreet(hhW, i, hhTo);
      if (hhLit.r > .0004) { hhLit *= hhBeside(hhW, hhRow2, hhTo) * hhShareOfStreet; hhShine(hhWn, hhWv, hhTo, hhLit, hhAlbedo, hhF0, hhGloss, hhCoated, 0., reflectedLight.directDiffuse, reflectedLight.directSpecular); }
    }
    if (hhRow2 >= 0 && hhShareOfBeams > 0.) for (int i = 0; i < ${MOST}; i++) {
      if (float(i) >= ${inAir('most')} || !hhCarLamp(hhW, hhRow2, i, hhTo, hhLit)) break;
      if (hhLit.r > .0004) hhShine(hhWn, hhWv, hhTo, hhLit * hhShareOfBeams, hhAlbedo, hhF0, hhGloss, hhCoated, .1, reflectedLight.directDiffuse, reflectedLight.directSpecular);
    }
  }
`;

/** `rise` lets light that only grazes a rough surface catch its grains, as it does on a real road. */
export const SHINE_GLSL = /* glsl */ `
/** Shares of these lamps that reach a place. The inside of a car sets them. */
float hhShareOfStreet = 1., hhShareOfBeams = 1.;
void hhShine(vec3 n, vec3 v, vec3 l, vec3 light, vec3 albedo, vec3 f0, float gloss, float coat, float rise, inout vec3 dull, inout vec3 bright) {
  float nl = dot(n, l), lit = clamp(nl, 0., 1.);
  if (nl <= -.02) return;
  dull += albedo * light * ((lit + rise * smoothstep(-.02, .03, nl) * (1. - lit)) * .31831);
  #ifdef HH_SIMPLE
  if (gloss > .5 && coat <= 0.) return;
  #endif
  vec3 h = normalize(l + v); float nv = clamp(dot(n, v), .02, 1.), nh = clamp(dot(n, h), 0., 1.), fr = 1. - clamp(dot(v, h), 0., 1.); fr *= fr * fr * fr * fr;
  float a = max(.035, gloss * gloss), a2 = a * a, d = nh * nh * (a2 - 1.) + 1.;
  bright += light * (f0 + (1. - f0) * fr) * (lit * a2 / (3.1416 * d * d) * .5 / (mix(2. * lit * nv, lit + nv, a) + 1e-3));
  if (coat > 0.) { a2 = .0016; d = nh * nh * (a2 - 1.) + 1.; bright += light * (coat * (.04 + .96 * fr) * lit * a2 / (3.1416 * d * d) * .5 / (mix(2. * lit * nv, lit + nv, .04) + 1e-3)); }
}
`;
