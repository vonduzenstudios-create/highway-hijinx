import { DataTexture, LinearFilter, LinearSRGBColorSpace, MeshStandardMaterial, RedFormat, RepeatWrapping, type IUniform, type Texture } from 'three';
import { mulberry } from '../core/context';
import { canSimplify } from '../graphics/simple';
import { loadSurface, loadTexture, type Surface } from '../graphics/surfaces';
import { inAir } from '../weather/air';
import { ground, GROUND_HEAD } from '../weather/groundGlsl';
import { POST } from '../weather/lampGlsl';
import { YARD_GLSL } from './yard';
import { INNER_EDGE, LANE_WIDTH, LANES, OUTER_EDGE, PERIOD, RAIL_X, BRIDGE, wave } from './road';

const f = (n: number) => n.toFixed(4);

const pattern = (data: Uint8Array, size: number) => {
  const t = new DataTexture(data, size, size, RedFormat);
  t.wrapS = t.wrapT = RepeatWrapping; t.minFilter = t.magFilter = LinearFilter; t.needsUpdate = true;
  return t;
};
/** Random numbers for hhN: one fetch, which the card blends for us, costs far less than hashing four corners. */
export const NOISE_MAP: IUniform<Texture> = { value: (() => { const r = mulberry(5); return pattern(new Uint8Array(65536).map(() => r() * 256), 256); })() };
/** hhF ready made for weak chips: 64 cells of noise with a finer one on top, so that one fetch does. */
const CLOUD_MAP: IUniform<Texture> = { value: (() => {
  const r = mulberry(6), size = 512, data = new Uint8Array(size * size);
  // Sums whole layers at once: first along x, then along y.
  const layer = (cells: number) => {
    const g = new Float32Array(cells * cells).map(() => r()), rows = new Float32Array(cells * size), out = new Float32Array(size * size);
    const steps = Array.from({ length: size }, (_, i) => { const p = ((i + 0.5) * cells) / size, k = Math.floor(p), u = p - k; return { k, next: (k + 1) % cells, w: u * u * (3 - 2 * u) }; });
    for (let y = 0; y < cells; y++) steps.forEach(({ k, next, w }, x) => { rows[y * size + x] = g[y * cells + k] * (1 - w) + g[y * cells + next] * w; });
    steps.forEach(({ k, next, w }, y) => { for (let x = 0; x < size; x++) out[y * size + x] = rows[k * size + x] * (1 - w) + rows[next * size + x] * w; });
    return out;
  };
  const wide = layer(64), fine = layer(160);
  for (let i = 0; i < data.length; i++) data[i] = 255 * (wide[i] * 0.56 + fine[i] * 0.44) + 0.5;
  return pattern(data, size);
})() };
/** What a shader with `NOISE` in it needs as uniforms. */
export const NOISE_MAPS: Record<string, IUniform<Texture>> = { hhNoiseMap: NOISE_MAP, hhCloudMap: CLOUD_MAP };

/** Noise shared by the scenery shaders; they need `NOISE_MAPS`. `hhPx` is how many metres one pixel covers: use it to fade detail too fine to draw. */
export const NOISE = /* glsl */ `
float hhH1(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
uniform sampler2D hhNoiseMap;
float hhN(vec2 p) { vec2 i = floor(p), u = fract(p); return textureLod(hhNoiseMap, (i + u * u * (3. - 2. * u) + .5) / 256., 0.).r; }
#ifdef HH_SIMPLE
uniform sampler2D hhCloudMap;
float hhF(vec2 p) { return textureLod(hhCloudMap, p / 64., 0.).r; }
#else
float hhF(vec2 p) { return hhN(p) * .5 + hhN(p * 2.03 + 7.1) * .28 + hhN(p * 4.1 + 3.7) * .22; }
#endif
`;

const HEAD = /* glsl */ `
varying vec3 vHhP; varying vec3 vHhN;
${NOISE}
/** Colour, normal x and y, roughness of a photographed surface. */
struct Surf { vec3 c; vec2 n; float r; };
Surf hhTake(sampler2D c, sampler2D n, vec2 uv) { vec3 k = texture2D(n, uv).rgb; return Surf(texture2D(c, uv).rgb, k.rg * 2. - 1., k.b); }
/** The same inside a branch, with how uv changes to the right and up. */
Surf hhTake(sampler2D c, sampler2D n, vec2 uv, vec2 x, vec2 y) { vec3 k = textureGrad(n, uv, x, y).rgb; return Surf(textureGrad(c, uv, x, y).rgb, k.rg * 2. - 1., k.b); }
Surf hhMix(Surf a, Surf b, float t) { return Surf(mix(a.c, b.c, t), mix(a.n, b.n, t), mix(a.r, b.r, t)); }
/** Two copies turned and shifted against each other, so the repeat does not show. */
Surf hhVary(sampler2D c, sampler2D n, vec2 uv, float t) {
  #ifdef HH_SIMPLE
  return hhTake(c, n, uv);
  #endif
  Surf a = hhTake(c, n, uv), b = hhTake(c, n, vec2(uv.y, -uv.x) * .83 + .37);
  b.n = vec2(-b.n.y, b.n.x);
  return hhMix(a, b, smoothstep(.35, .65, t));
}
/** Texture directions for a world-aligned surface: floors, walls along x and walls along z. */
void hhAxes(vec3 n, vec3 p, out vec2 uv, out vec3 T, out vec3 B) {
  vec3 a = abs(n);
  if (a.y > .75) { uv = vec2(p.x, -p.z); T = vec3(1., 0., 0.); B = vec3(0., 0., -1.); }
  else if (a.x > a.z) { uv = vec2(-p.z * sign(n.x), p.y); T = vec3(0., 0., -sign(n.x)); B = vec3(0., 1., 0.); }
  else { uv = vec2(p.x * sign(n.z), p.y); T = vec3(sign(n.z), 0., 0.); B = vec3(0., 1., 0.); }
}
/** A line of half width w centred on 0, never thinner than a pixel but fainter instead. */
float hhBand(float d, float w) { float e = max(fwidth(d), 1e-4); return clamp((w - abs(d)) / e + .5, 0., 1.) * min(1., 2. * w / e); }
/** The same where the caller knows by how much d changes from pixel to pixel. Fit for branches: there, fwidth() would make Direct3D run them for every pixel. */
float hhBand(float d, float w, float e) { e = max(e, 1e-4); return clamp((w - abs(d)) / e + .5, 0., 1.) * min(1., 2. * w / e); }
`;

/** Bumps of snow. */
const SNOW: IUniform<Texture | null> = { value: null };

/**
 * A standard material whose look is decided per pixel from world position. `body` sees `p` (world position), `N` (world normal),
 * `hhPx`, `hhW` (how much p changes from pixel to pixel), and must fill the surface `s`; it may tilt the normal further through `s.n`.
 */
export function worldMaterial(key: string, maps: Record<string, Surface>, body: string, kind: Parameters<typeof ground>[0], opts: { metalness?: number; bump?: number; extra?: string; gloss?: boolean } = {}): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ metalness: opts.metalness ?? 0 }), u: Record<string, IUniform<Texture>> = {};
  let decl = 'uniform sampler2D hhSnowN;\n';
  for (const [k, s] of Object.entries(maps)) { u[`${k}C`] = { value: s.c }; u[`${k}N`] = { value: s.n }; decl += `uniform sampler2D ${k}C; uniform sampler2D ${k}N;\n`; }
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u, NOISE_MAPS, { hhSnowN: SNOW });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vHhP; varying vec3 vHhN;')
      .replace('#include <project_vertex>', '#include <project_vertex>\n vHhP = (modelMatrix * vec4(transformed, 1.)).xyz; vHhN = normalize(mat3(modelMatrix) * objectNormal);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n${HEAD}\n${GROUND_HEAD}\n${decl}\n${opts.extra ?? ''}`)
      .replace('#include <map_fragment>', /* glsl */ `
        vec3 p = vHhP, N = normalize(vHhN), T, B; vec2 uv; hhAxes(N, p, uv, T, B);
        vec3 hhDx = dFdx(p), hhDy = dFdy(p), hhW = abs(hhDx) + abs(hhDy);
        float hhPx = max(length(hhDx), length(hhDy)), hhMetal = metalness, hhDip = 0., hhMirror = 0.; vec3 hhOwn = vec3(0.); Surf s;
        ${body}
        ${ground(kind)}
        diffuseColor.rgb = max(s.c, 0.);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(s.r, .04, 1.);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = hhMetal;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += hhOwn;')
      // Post reads there how much it mirrors.
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\n#ifndef HH_SIMPLE\n gl_FragColor.a = 1. - hhMirror;\n#endif')
      .replace('#include <normal_fragment_maps>', `normal = normalize((viewMatrix * vec4(normalize(N + (T * s.n.x + B * s.n.y) * ${f(opts.bump ?? 1)}), 0.)).xyz);`);
  };
  m.customProgramCacheKey = () => `world-${key}`;
  return canSimplify(m, !opts.gloss);
}

/** Cracks filled with tar: thin, dark, shiny, wandering lines. */
const TAR = /* glsl */ `
float hhTar(vec2 q, vec2 px, float cell, float seed) {
  float id = floor(q.y / cell), r = hhH1(vec2(id, seed)), y = (id + .3 + .4 * hhH1(vec2(seed, id))) * cell;
  if (r < .45 || abs(q.y - y) > .95 + px.y) return 0.;
  y += (hhF(vec2(q.x * .7, id * 9.1 + seed)) - .5) * 1.6 + (hhN(vec2(q.x * 6., id)) - .5) * .12;
  float gate = smoothstep(.35, .5, hhN(vec2(q.x * .35 + id * 3.3, seed * 5.)));
  return hhBand(q.y - y, .016 + .02 * hhN(vec2(q.x * 2., id)), px.y + px.x * .4) * gate;
}`;

const ROAD = /* glsl */ `
  float ax = abs(p.x), l = (ax - ${f(INNER_EDGE)}) / ${f(LANE_WIDTH)}, lane = clamp(floor(l), 0., ${LANES - 1}.), lf = l - lane - .5;
  float side = p.x < 0. ? 1. : 2., inLane = step(0., l) * step(l, ${f(LANES)});
  float big = hhF(vec2(p.x * .35, p.z * .035) + side * 31.), mid = hhF(p.xz * vec2(1.1, .28)), fine = hhN(p.xz * 5.);
  s = hhVary(asphaltC, asphaltN, uv / 2.6, hhF(p.xz * .23));
  s.n *= 1.5;
  #ifndef HH_SIMPLE
  Surf wide = hhTake(asphaltC, asphaltN, uv.yx / 11.);
  s.n += wide.n * .6;
  #endif
  // Years of sun and rubber turn black asphalt grey.
  float grey = (.118 + .050 * big + .030 * mid + .012 * fine) * (dot(s.c, vec3(.333)) / .068 * .75 + .25);
  s.c = grey * vec3(1., .985, .955); s.r = .80 + .10 * s.r;
  #ifndef HH_SIMPLE
  // Bright stones and pits of the open surface, while they are big enough to see.
  float grit = hhN(uv * 95.), near = clamp(1. - hhPx * 45., 0., 1.);
  s.c *= 1. + near * ((grit - .5) * .55 + .6 * smoothstep(.86, 1., hhN(uv * 61. + 9.)));
  s.n += near * (vec2(hhN(uv * 95. + 3.), hhN(uv * 95. + 11.)) - .5) * .9;
  #endif
  // Repaired stretches, one lane wide.
  float cell = floor(p.z / 47. + lane * .37 + side * 3.1), pr = hhH1(vec2(cell, lane + side * 7.));
  float pz = fract(p.z / 47. + lane * .37 + side * 3.1), pl = .25 + .6 * hhH1(vec2(cell, 3.));
  float patchy = step(.74, pr) * inLane * step(abs(lf), .495) * step(pz, pl);
  s.c *= mix(1., .62 + .25 * hhH1(vec2(cell, 9.)), patchy);
  float seam = step(.74, pr) * inLane * (hhBand(pz * 47., .03, hhW.z) + hhBand((pz - pl) * 47., .03, hhW.z) + step(pz, pl) * hhBand(abs(lf) * ${f(LANE_WIDTH)} - 1.83, .022, hhW.x));
  // Wheel tracks are polished; oil drips down the middle.
  float rut = (abs(lf) - .235) / .085, drip = lf / .07, track = exp(-rut * rut) * inLane, oil = exp(-drip * drip) * inLane;
  float streak = hhF(vec2(p.x * 2.6, p.z * .05));
  s.c *= 1. - track * (.10 + .16 * streak) - oil * (.16 + .24 * hhF(vec2(p.x * 5., p.z * .11)));
  s.r -= track * .10 + oil * .06; hhDip = track * .10 - .05 * inLane;
  #ifndef HH_SIMPLE
  // Drips where cars have stood in jams.
  float dq = hhF(p.xz * vec2(3.4, 1.1)) * (.45 + .9 * hhN(p.xz * .19 + 5.));
  s.c *= 1. - .30 * smoothstep(.42, .75, dq) * inLane * (.4 + .6 * fine);
  #endif
  // Old skid marks.
  float sk = floor(p.z / 83. + side * .5), sr = hhH1(vec2(sk, side)), sz = fract(p.z / 83. + side * .5);
  float sx = ${f(INNER_EDGE)} + (floor(sr * 3.) + .5) * ${f(LANE_WIDTH)} + (hhH1(vec2(sk, 5.)) - .5) * .9 + (hhH1(vec2(sk, 8.)) - .5) * 1.5 * sz * sz;
  float skid = (hhBand(ax - sx - .74, .1, hhW.x) + hhBand(ax - sx + .74, .1, hhW.x)) * smoothstep(.12, .2, sz) * smoothstep(.55, .3, sz) * step(.45, sr);
  if (skid > 0.) s.c *= 1. - .6 * skid * (.55 + .45 * hhN(p.xz * vec2(30., 1.5)));
  // Tar in the cracks, across and along.
  float tar = hhTar(p.xz, hhW.xz, 9., side), t1 = ax - ${f(INNER_EDGE + LANE_WIDTH)} - .22, t2 = ax - ${f(INNER_EDGE + 2 * LANE_WIDTH)} + .2;
  if (abs(t1) < .21 + hhW.x) tar += hhBand(t1 - (hhF(vec2(p.z * .21, 3.)) - .5) * .35, .02, hhW.x + hhW.z * .05) * smoothstep(.42, .55, hhN(vec2(p.z * .06, side)));
  if (abs(t2) < .21 + hhW.x) tar += hhBand(t2 - (hhF(vec2(p.z * .24, 8.)) - .5) * .35, .02, hhW.x + hhW.z * .05) * smoothstep(.4, .5, hhN(vec2(p.z * .05, side + 4.)));
  tar = clamp(tar + seam, 0., 1.);
  s.c = mix(s.c, vec3(.028, .027, .027), tar * .85); s.r = mix(s.r, .5, tar); s.n *= 1. - .7 * tar;
  // Hard shoulder: dust, grit washed to the edges, and a rumble strip.
  float sh = smoothstep(${f(OUTER_EDGE)}, ${f(OUTER_EDGE + 0.5)}, ax) + smoothstep(${f(INNER_EDGE - 0.1)}, ${f(INNER_EDGE - 0.7)}, ax);
  float dust = clamp(sh * (.25 + .5 * mid) + smoothstep(${f(RAIL_X - 1.3)}, ${f(RAIL_X + 0.3)}, ax + mid * .9 - .45) * .8 + smoothstep(.95, .4, ax + mid * .3) * .7, 0., 1.);
  if (dust > 0.) {
    Surf g = hhTake(gravelC, gravelN, uv / 1.9, vec2(hhDx.x, -hhDx.z) / 1.9, vec2(hhDy.x, -hhDy.z) / 1.9);
    g.c = mix(g.c, vec3(dot(g.c, vec3(.3, .6, .1))), .65); s.c = mix(s.c, g.c * vec3(.66, .64, .61), dust * (.35 + .65 * smoothstep(.45, .75, fine * .5 + dust * .6))); s.n = mix(s.n, g.n, dust * .6);
  }
  float rx = ax - ${f(OUTER_EDGE + 0.42)}, rz = fract(p.z / .3) - .5, rum = smoothstep(.21, .17, abs(rx)) * smoothstep(.27, .2, abs(rz)) * clamp(1.4 - hhPx * 12., 0., 1.);
  s.c *= 1. - .35 * rum - .16 * smoothstep(.21, .17, abs(rx)); s.n.y += rum * rz * 3.;
  // Paint, worn through on the stones and where tyres cross it.
  float dash = step(fract((p.z + 700.) / 12.) * 12., 3.6);
  float white = hhBand(ax - ${f(OUTER_EDGE)}, .075, hhW.x), yellow = hhBand(ax - ${f(INNER_EDGE - 0.02)}, .075, hhW.x);
  white += (hhBand(ax - ${f(INNER_EDGE + LANE_WIDTH)}, .065, hhW.x) + hhBand(ax - ${f(INNER_EDGE + 2 * LANE_WIDTH)}, .065, hhW.x)) * dash;
  if (white + yellow > 0.) {
    float chip = hhF(p.xz * vec2(9., 3.)) * .6 + hhN(p.xz * 38.) * .4, worn = smoothstep(.30, .46, chip + .10 * hhN(vec2(p.z * .11, ax)) + .05);
    s.c = mix(s.c, vec3(.50, .49, .46) * (.8 + .25 * mid), min(1., white) * worn * .93);
    s.c = mix(s.c, vec3(.52, .30, .045) * (.8 + .25 * mid), min(1., yellow) * worn * .93);
    s.r = mix(s.r, .62, max(white, yellow) * worn); s.n *= 1. - .5 * max(white, yellow) * worn;
  }
`;

const DECK = /* glsl */ `
  s = hhVary(asphaltC, asphaltN, uv / 2.3, hhF(p.xz * .23));
  float mid = hhF(p.xz * vec2(.3, 1.2)), az = abs(p.z), near = clamp(1. - hhPx * 45., 0., 1.);
  s.c = (.120 + .05 * mid) * (dot(s.c, vec3(.333)) / .068 * .75 + .25) * vec3(1., .985, .955); s.r = .84;
  s.c *= 1. + near * (hhN(uv * 95.) - .5) * .55; s.n = s.n * 1.4 + near * (vec2(hhN(uv * 95. + 3.), hhN(uv * 95. + 11.)) - .5) * .9;
  float tar = hhTar(p.zx, hhW.zx, 6., 3.); s.c = mix(s.c, vec3(.028), tar * .85); s.r = mix(s.r, .5, tar);
  float dust = smoothstep(2.2, 3., az + mid * .5 - .2); s.c = mix(s.c, vec3(.17, .155, .13), dust * .5);
  float y = hhBand(az - .13, .05, hhW.z), w = hhBand(az - 2.75, .05, hhW.z);
  if (y + w > 0.) { float worn = smoothstep(.3, .46, hhF(p.xz * vec2(3., 9.)) * .6 + hhN(p.xz * 38.) * .4 + .08); s.c = mix(s.c, vec3(.52, .30, .045), y * worn); s.c = mix(s.c, vec3(.5, .49, .46), w * worn); }
`;

/** kind 0 is the median barrier, 1 the bridge. */
const concrete = (bridge: boolean) => /* glsl */ `
  float big = hhF(uv * .31 + N.xz * 5.), mid = hhF(uv * 1.7), fine = hhN(uv * 34.);
  Surf a = hhVary(concreteC, concreteN, uv / 2.4, big), b = hhVary(weatheredC, weatheredN, uv / 3.1 + .3, mid);
  b.c = mix(b.c, vec3(dot(b.c, vec3(.33))), .6); s = hhMix(a, b, clamp(.15 + big * .9, 0., 1.));
  s.c *= mix(vec3(.60, .60, .585), vec3(.80, .795, .77), big); s.c *= .86 + .28 * mid; s.r = .82 + .1 * mid;
  // Air bubbles in the cast face.
  float pit = smoothstep(.80, .9, hhN(uv * 46.)) * step(.55, hhN(uv * 5.)) * clamp(1. - hhPx * 60., 0., 1.);
  s.c *= 1. - .5 * pit;
  float wall = 1. - smoothstep(.5, .8, abs(N.y)), top = smoothstep(.6, .9, N.y);
  ${bridge ? /* glsl */ `
  // Rain runs off the edges and leaves dark streaks; formwork joints every 3 m.
  float edge = p.y > ${f(BRIDGE.deck)} ? ${f(BRIDGE.deck + BRIDGE.parapet * 0.72)} : p.y > ${f(BRIDGE.under)} ? ${f(BRIDGE.deck)} : ${f(BRIDGE.under)}, below = edge - p.y;
  float run = hhF(vec2(uv.x * 3.1, uv.y * .22)) * .7 + hhN(vec2(uv.x * 11., uv.y * .5)) * .3;
  s.c *= 1. - wall * .62 * smoothstep(.45, .8, run) * exp(-below * .9) - wall * .25 * exp(-below * 9.);
  s.c = mix(s.c, vec3(.21, .12, .06) * (.6 + run), wall * .5 * smoothstep(.72, .86, run) * exp(-below * 1.6));
  float j = hhBand(mod(uv.x, 3.) - 1.5, .008) * wall; s.c *= 1. - .6 * j;
  s.c *= 1. - .45 * wall * smoothstep(1.1, 0., p.y + mid * .5);` : /* glsl */ `
  // Joints between the cast pieces, tyre scuffs, and road dirt thrown up from below.
  float j = hhBand(mod(p.z, 6.1) - 3., .012); s.c *= 1. - .75 * j; s.n *= 1. - j;
  float piece = hhH1(vec2(floor((p.z - 3.) / 6.1), 2.)); s.c *= .84 + .3 * piece;
  float scuff = smoothstep(.58, .74, hhF(vec2(p.z * .16, p.y * 7. + piece * 9.))) * smoothstep(.12, .25, p.y) * smoothstep(.72, .5, p.y);
  s.c *= 1. - .62 * scuff * (.5 + .5 * hhN(vec2(p.z * 2., p.y * 60.))); s.r -= .2 * scuff;
  float run = hhF(vec2(p.z * 3.3, p.y * .6)); s.c *= 1. - .4 * smoothstep(.5, .8, run) * smoothstep(.2, .95, p.y);
  s.c = mix(s.c, vec3(.115, .10, .08) * (.7 + .6 * mid), smoothstep(.42, .0, p.y + mid * .22 - .08) * .85);`}
  s.c = mix(s.c, s.c * vec3(.55, .56, .50), top * smoothstep(.4, .7, mid));
`;

const STEEL = /* glsl */ `
  s = hhTake(steelC, steelN, uv / .8);
  float big = hhF(uv * vec2(.5, 2.)), mid = hhF(uv * 6.), sp = hhN(uv * 40.);
  s.c = vec3(.50, .515, .53) * (.72 + .3 * big + .12 * sp); s.r = .40 + .22 * mid + .1 * sp; s.n *= .5;
  float rust = smoothstep(.62, .80, hhF(uv * vec2(.9, 5.) + 4.) * .55 + hhF(uv * 17.) * .5) * .8;
  s.c = mix(s.c, mix(vec3(.23, .085, .03), vec3(.10, .045, .025), sp), rust); hhMetal = .85 * (1. - rust); s.r = mix(s.r, .92, rust);
  float dirt = smoothstep(.5, .1, p.y) * step(p.y, 2.); s.c = mix(s.c, vec3(.13, .115, .09), dirt * .7); hhMetal *= 1. - dirt * .7; s.r = mix(s.r, .9, dirt);
  // The glass of the street lamps, on the underside of their heads.
  if (${inAir('street')} > 0. && N.y < -.8 && p.y > ${f(POST.y - 0.3)}) hhOwn = vec3(1., .66, .33) * 45. * smoothstep(${f(POST.x - 0.36)}, ${f(POST.x - 0.3)}, abs(p.x));
`;

/** `wrap()` of road.ts. */
export const WRAP = `float hhWrap(float z) { return z - ${f(PERIOD)} * floor(z / ${f(PERIOD)} + .5); }`;

/** Where the woods begin, in metres from the middle of the road. The JavaScript copy is in woods.ts. */
export const WOODS_EDGE = `${WRAP} ${YARD_GLSL}
float hhWoods(vec2 q) { q.y = hhWrap(q.y); float e = 36. + 6. * sin(q.y * ${wave(6).toFixed(7)} + sign(q.x) * 1.3) + 3.5 * sin(q.y * ${wave(20).toFixed(7)} + q.x * .02); return smoothstep(e - 5., e + 4., abs(q.x)) * smoothstep(9., 15., abs(q.y)) * (1. - hhYard(q)); }`;

const TURF = /* glsl */ `
  float d = abs(p.x) - ${f(RAIL_X)}, big = hhF(p.xz * .021), mid = hhF(p.xz * .13 + 9.), fine = hhF(p.xz * .9);
  T = vec3(1., 0., 0.); B = vec3(0., 0., -1.); uv = vec2(p.x, -p.z);
  #ifdef HH_SIMPLE
  Surf g = hhTake(grassC, grassN, uv / 2.7), v = g; v.c = texture2D(vergeC, uv / 3.1 + .2).rgb;
  #else
  float far = smoothstep(.02, .12, hhPx);
  Surf g = hhVary(grassC, grassN, uv / 2.7, fine), v = hhVary(vergeC, vergeN, uv / 3.1 + .2, mid);
  if (far > 0.) { g = hhMix(g, hhTake(grassC, grassN, uv.yx / 13.), far * .5); v = hhMix(v, hhTake(vergeC, vergeN, uv.yx / 14.), far * .5); }
  #endif
  float dry = clamp(big * 1.5 - .5 + (mid - .5) * .8, 0., 1.);
  // Push the photographs toward mown summer verge: green in the hollows, straw on the dry parts.
  g.c = mix(g.c, dot(g.c, vec3(.3, .6, .1)) * vec3(1.0, 1.06, .56), .75); v.c = mix(v.c, dot(v.c, vec3(.3, .6, .1)) * vec3(1.16, 1.02, .68), .65);
  s = hhMix(g, v, smoothstep(.3, .7, dry + (fine - .5) * .5));
  s.c *= mix(vec3(.46, .56, .38), vec3(.78, .72, .54), dry) * (.55 + .85 * fine) * (.75 + .5 * hhF(p.xz * 2.7)); s.r = .93;
  // Clumps of darker weeds.
  float weed = smoothstep(.55, .72, hhF(p.xz * .47 + 21.)) * smoothstep(1.5, 5., d); s.c *= mix(vec3(1.), vec3(.56, .70, .50), weed * .8); s.n *= 1.2;
  // Tall weeds are what he calls a lawn.
  s.c *= mix(vec3(1.), vec3(.80, .88, .62), hhYard(p.xz));
  // Gravel where the shoulder ends.
  #ifdef HH_SIMPLE
  Surf k = Surf(vec3(.19) * (.7 + .6 * fine), vec2(0.), .9);
  #else
  Surf k = hhTake(gravelC, gravelN, uv / 2.1);
  #endif
  float gr = smoothstep(1.5, .25, d + (fine - .5) * 1.6);
  k.c = mix(k.c, vec3(dot(k.c, vec3(.3, .6, .1))), .6) * vec3(.68, .65, .60); s = hhMix(s, k, gr);
  // Leaf litter and shade under the trees.
  float w = hhWoods(p.xz);
  s.c = mix(s.c, v.c * vec3(.42, .33, .24), w * .85); s.r = .95;
`;

export interface Materials { road: MeshStandardMaterial; deck: MeshStandardMaterial; barrier: MeshStandardMaterial; bridge: MeshStandardMaterial; steel: MeshStandardMaterial; turf: MeshStandardMaterial }

export async function loadMaterials(): Promise<Materials> {
  SNOW.value = await loadTexture('snow_n.jpg', LinearSRGBColorSpace);
  const [asphalt, gravel, concreteS, weathered, steel, grass, verge] = await Promise.all(['asphalt', 'gravel', 'concrete', 'weathered', 'steel', 'grass', 'verge'].map(loadSurface));
  const cast = { concrete: concreteS, weathered };
  return {
    road: worldMaterial('road', { asphalt, gravel }, ROAD, 'road', { bump: 0.8, extra: TAR }),
    deck: worldMaterial('deck', { asphalt }, DECK, 'deck', { bump: 0.8, extra: TAR }),
    barrier: worldMaterial('barrier', cast, concrete(false), 'stone'),
    bridge: worldMaterial('bridge', cast, concrete(true), 'stone'),
    steel: worldMaterial('steel', { steel }, STEEL, 'steel', { metalness: 0.85, gloss: true }),
    turf: worldMaterial('turf', { grass, verge, gravel }, TURF, 'soft', { extra: WOODS_EDGE }),
  };
}
