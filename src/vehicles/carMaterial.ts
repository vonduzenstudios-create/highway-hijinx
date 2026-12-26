import {
  CanvasTexture, Color, DataTexture, DoubleSide, FloatType, FrontSide, MeshDepthMaterial, MeshPhysicalMaterial, NearestFilter, RGBADepthPacking,
  RGBAFormat, SRGBColorSpace, Vector3, Vector4, type IUniform, type WebGLProgramParametersWithUniforms,
} from 'three';
import { canSimplify } from '../graphics/simple';
import { latticeFor, NX, NY } from './lattice';
import { Mat, PARTS } from './shape';
import type { VehicleSpec } from './spec';
import { bigGlsl, letterBig, liveryOf, SHEET_ROWS } from './livery';
import { letter, liveryGlsl } from './policeCar';
import { inAir } from '../weather/air';
import { FALLS, WET_GLASS, WET_HEAD, WET_SHELL } from '../weather/wetGlsl';
import { Gps } from './gps';
import { dashSheet, DIAL, SHEET, type Rect } from './sheet';
import { MAX_DENTS, MAX_SPLATS, type Splat } from './vehicle';

/**
 * Texture layout, one row per car: node positions, then STATE, then dents, parts and splats
 * (2 texels each).
 *   STATE+0  brake, left blinker, right blinker, headlights
 *   STATE+1  cracked panes, broken panes, dent count, smashed lamps
 *   STATE+2  position, 1 when the body is bent (0 takes the cheap rigid path)
 *   STATE+3  rotation quaternion
 *   STATE+4  soot 0..1, road dirt 0..1, plate number, splat count
 *   STATE+5  where the windscreen was hit, size of the hole
 *   STATE+6  speed in m/s, 1 while the engine runs
 *   splat+0  place, radius;  splat+1  colour, wetness
 *   part+0   hinge point (world), opening angle; part+1  hinge axis (world), buckle in metres or -1 when gone
 */
export const NODE_TEXELS = 216;
export const ROW = 288;
export const MAX_VEHICLES = 72;
export const STATE = NODE_TEXELS;
export const DENTS = STATE + 7;
export const PARTS_AT = DENTS + MAX_DENTS * 2;
export const SPLATS = PARTS_AT + PARTS.length * 2;
if (SPLATS + MAX_SPLATS * 2 > ROW) throw new Error('vehicle texture row is too short');

export function makeNodeTexture(): DataTexture {
  const t = new DataTexture(new Float32Array(ROW * MAX_VEHICLES * 4), ROW, MAX_VEHICLES, RGBAFormat, FloatType);
  t.minFilter = t.magFilter = NearestFilter;
  t.needsUpdate = true;
  return t;
}

function restTexture(s: VehicleSpec): DataTexture {
  const l = latticeFor(s), n = NX * NY * l.nz, d = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) for (let a = 0; a < 3; a++) d[i * 4 + a] = l.rest[i * 3 + a];
  const t = new DataTexture(d, n, 1, RGBAFormat, FloatType);
  t.minFilter = t.magFilter = NearestFilter;
  t.needsUpdate = true;
  return t;
}

/** Shared by every shader here. fold() must match fold() in bend.ts. */
const noise = /* glsl */ `
float hhHash(vec3 p) { p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float hhNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
  return mix(mix(mix(hhHash(i), hhHash(i + vec3(1,0,0)), f.x), mix(hhHash(i + vec3(0,1,0)), hhHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hhHash(i + vec3(0,0,1)), hhHash(i + vec3(1,0,1)), f.x), mix(hhHash(i + vec3(0,1,1)), hhHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
/** Ridged: metal creases along lines and stays smooth between them. */
float hhFold(vec3 p) { return (1. - abs(2. * hhNoise(p * vec3(3.2, 3.6, 5.5)) - 1.)) * 1.3 - .75 + .35 * (1. - abs(2. * hhNoise(p * vec3(9., 8., 13.) + 5.) - 1.)); }
`;

/** The wipers at rest. While they work, the glass shows them instead. */
const WIPER = `#define HH_WIPER (aInfo.w > 8.5 && aInfo.w < 9.5 && abs(aInfo.y - ${Mat.rubber}.) < .5 && ${FALLS})\n`;

const vertexHead = /* glsl */ `${WIPER}
attribute vec3 aLatt;
attribute vec4 aInfo;    // part, material, metres to a panel gap, extra
attribute float aSlot;
attribute vec3 aColor;
uniform highp sampler2D uNodes;
uniform highp sampler2D uRest;
uniform vec4 uShape;     // lattice stations, cowl z, half length
out vec3 vRest;
out vec3 vRestN;
flat out vec3 vPaint;
flat out vec4 vLamps;
flat out vec4 vState;    // cracked, broken, smashed lamps, plate
flat out vec4 vImpact;
flat out vec2 vKind;     // part, material
out vec4 vHurt;          // crumple, dent, soot, dirt
out vec2 vEdge;
flat out ivec2 vRow;     // row in uNodes, splat count
${noise}
vec4 hhTexel(int i) { return texelFetch(uNodes, ivec2(i, int(aSlot + .5)), 0); }
vec3 hhNode(float i, float j, float k) { return hhTexel(int(i + ${NX}.0 * (j + ${NY}.0 * k))).xyz; }
vec3 hhRest(float i, float j, float k) { return texelFetch(uRest, ivec2(int(i + ${NX}.0 * (j + ${NY}.0 * k)), 0), 0).xyz; }
vec3 hhTurn(vec3 v, vec3 a, float t) { float c = cos(t), s = sin(t); return v * c + cross(a, v) * s + a * dot(a, v) * (1. - c); }

/** Moves a point of the pristine car to where the bent frame has carried it. */
void hhDeform(in vec3 p, in vec3 n, out vec3 P, out vec3 N) {
  int part = int(aInfo.x + .5);
  if (HH_WIPER) { P = hhTexel(${STATE + 2}).xyz; N = n; vHurt = vec4(0.); return; }
  vec4 pose = hhTexel(${STATE + 2}), hinge = hhTexel(${PARTS_AT} + part * 2), axis = hhTexel(${PARTS_AT + 1} + part * 2);
  vHurt = vec4(0.);
  if (axis.w < -.5) { P = pose.xyz; N = n; return; }  // torn off: fold every triangle into a point
  if (pose.w < .5) {
    vec4 q = hhTexel(${STATE + 3});
    P = pose.xyz + p + 2. * cross(q.xyz, cross(q.xyz, p) + q.w * p);
    N = n + 2. * cross(q.xyz, cross(q.xyz, n) + q.w * n);
  } else {
    vec3 c = clamp(floor(aLatt), vec3(0.), vec3(${NX - 2}.0, ${NY - 2}.0, uShape.x - 2.)), f = aLatt - c;
    float i = c.x, j = c.y, k = c.z;
    vec3 a0 = hhNode(i,j,k), a1 = hhNode(i+1.,j,k), a2 = hhNode(i,j+1.,k), a3 = hhNode(i+1.,j+1.,k);
    vec3 a4 = hhNode(i,j,k+1.), a5 = hhNode(i+1.,j,k+1.), a6 = hhNode(i,j+1.,k+1.), a7 = hhNode(i+1.,j+1.,k+1.);
    vec3 b0 = hhRest(i,j,k), b1 = hhRest(i+1.,j,k), b2 = hhRest(i,j+1.,k), b3 = hhRest(i+1.,j+1.,k);
    vec3 b4 = hhRest(i,j,k+1.), b5 = hhRest(i+1.,j,k+1.), b6 = hhRest(i,j+1.,k+1.), b7 = hhRest(i+1.,j+1.,k+1.);
    vec3 g = clamp(f, 0., 1.);
    // Pristine and bent edge directions at this spot.
    vec3 du = mix(mix(a1-a0, a3-a2, g.y), mix(a5-a4, a7-a6, g.y), g.z), eu = mix(mix(b1-b0, b3-b2, g.y), mix(b5-b4, b7-b6, g.y), g.z);
    vec3 dv = mix(mix(a2-a0, a3-a1, g.x), mix(a6-a4, a7-a5, g.x), g.z), ev = mix(mix(b2-b0, b3-b1, g.x), mix(b6-b4, b7-b5, g.x), g.z);
    vec3 dw = mix(mix(a4-a0, a5-a1, g.x), mix(a6-a2, a7-a3, g.x), g.y), ew = mix(mix(b4-b0, b5-b1, g.x), mix(b6-b2, b7-b3, g.x), g.y);
    mat3 E = mat3(eu, ev, ew);
    mat3 F = mat3(du, dv, dw) * inverse(E);
    vec3 A = mix(mix(mix(a0,a1,g.x), mix(a2,a3,g.x), g.y), mix(mix(a4,a5,g.x), mix(a6,a7,g.x), g.y), g.z);
    vec3 B = mix(mix(mix(b0,b1,g.x), mix(b2,b3,g.x), g.y), mix(mix(b4,b5,g.x), mix(b6,b7,g.x), g.y), g.z);
    // Sheet metal cannot be crushed in its own plane; it buckles. Turn lost length into folds.
    vec3 s = vec3(length(F[0]), length(F[1]), length(F[2]));
    float squash = clamp(.985 - min(min(s.x, s.y), s.z), 0., .8), hard = aInfo.y > 8.5 && aInfo.y < 9.5 || aInfo.y > 16.5 && aInfo.y < 17.5 ? .15 : 1.;
    vec3 T = normalize(abs(n.z) < .8 ? cross(n, vec3(0., 0., 1.)) : cross(n, vec3(1., 0., 0.))), U = cross(n, T);
    // Trim and padding inside follow the frame but do not crease, or the pieces would poke through one another.
    bool padded = part == 0 && (aInfo.y > 2.5 && aInfo.y < 4.5 || aInfo.y > 21.5 && aInfo.y < 33.5) || aInfo.y > 24.5 && aInfo.y < 33.5;
    float amp = padded ? 0. : squash * .19 * hard, h0 = 0.;
    vec3 q = p, nr = n;
    if (squash > 0.) {
      h0 = hhFold(p);
      nr = normalize(n - (T * (hhFold(p + T * .03) - h0) + U * (hhFold(p + U * .03) - h0)) * amp / .03);
      q += n * h0 * amp;
    }
    float dent = 0.;
    int count = int(hhTexel(${STATE + 1}).z);
    for (int d = 0; d < ${MAX_DENTS}; d++) {
      if (d >= count) break;
      vec4 e0 = hhTexel(${DENTS} + d * 2); vec3 way = hhTexel(${DENTS} + 1 + d * 2).xyz;
      vec3 off = p - e0.xyz; float depth = length(way);
      // The rim is ragged, and the bottom follows whatever made it.
      float r = length(off) / e0.w * (1. + .3 * (hhNoise(p * 7. + e0.xyz) - .5));
      if (r < 1.) {
        float h = 1. - r * r; h *= h;
        q += way * h * hard; dent += depth * h;
        vec3 slope = -4. * (1. - r * r) * off / (e0.w * e0.w);
        nr -= (slope - n * dot(slope, n)) * dot(way, n) * hard;
      }
    }
    if (axis.w > .001 && part == 1) {
      // A bonnet pushed from the front folds up in the middle like a tent.
      float t = clamp((p.z - uShape.y) / (uShape.z - .25 - uShape.y), 0., 1.), ridge = .52 + .12 * (hhNoise(vec3(p.x * 2.5, 1., 1.)) - .5);
      float up = t < ridge ? t / ridge : (1. - t) / (1. - ridge);
      q.y += axis.w * up * (1. - .2 * p.x * p.x);
      nr = normalize(nr + vec3(0., 0., t < ridge ? -1. : 1.) * axis.w * smoothstep(0., .06, abs(t - ridge)) * 1.6);
      squash += axis.w * .5;
    }
    P = A + F * (q - B);
    N = normalize(transpose(inverse(F)) * normalize(nr));
    vHurt.xy = vec2(squash, dent);
  }
  if (hinge.w != 0.) { P = hinge.xyz + hhTurn(P - hinge.xyz, axis.xyz, hinge.w); N = hhTurn(N, axis.xyz, hinge.w); }
}
`;

const vertexNormal = /* glsl */ `
vec3 hhP, hhN;
hhDeform(position, normal, hhP, hhN);
vec3 objectNormal = hhN;
vRest = position; vRestN = normal; vPaint = aColor; vKind = aInfo.xy; vEdge = aInfo.zw;
vLamps = hhTexel(${STATE});
vec4 hhS1 = hhTexel(${STATE + 1}), hhS4 = hhTexel(${STATE + 4});
vState = vec4(hhS1.x, hhS1.y, hhS1.w, hhS4.z);
vImpact = hhTexel(${STATE + 5});
vHurt.zw = hhS4.xy;
vRow = ivec2(int(aSlot + .5), int(hhS4.w + .5));
`;

/**
 * Undamaged cars, which is nearly all of them, take this short road: one turn and one move per vertex, and
 * a pixel shader with everything about damage compiled out.
 */
const cleanHead = /* glsl */ `${WIPER}
attribute vec4 aInfo;
attribute vec3 aAt;
attribute vec4 aTurn;
attribute vec3 aColor;
attribute vec4 aLamps;
attribute vec4 aRun;     // dirt, plate, speed, engine
out vec3 vRest;
out vec3 vRestN;
flat out vec3 vPaint;
flat out vec4 vLamps;
flat out vec4 vRun;
flat out vec2 vKind;
out vec2 vEdge;
vec3 hhSpin(vec3 v) { return v + 2. * cross(aTurn.xyz, cross(aTurn.xyz, v) + aTurn.w * v); }
`;
const cleanNormal = /* glsl */ `
vec3 objectNormal = hhSpin(normal);
vRest = position; vRestN = normal; vPaint = aColor; vKind = aInfo.xy; vEdge = aInfo.zw; vLamps = aLamps; vRun = aRun;
`;

/** A torn-off panel carries its shape and wear with it instead of looking them up. */
const looseHead = /* glsl */ `
attribute vec3 aRest;
attribute vec3 aRestN;
attribute vec4 aInfo;
attribute vec2 aHurt;
uniform vec3 uPaint;
uniform vec4 uWear;      // soot, dirt, cracked, broken
out vec3 vRest;
out vec3 vRestN;
flat out vec3 vPaint;
flat out vec4 vLamps;
flat out vec4 vState;
flat out vec4 vImpact;
flat out vec2 vKind;
out vec4 vHurt;
out vec2 vEdge;
`;
const looseMain = /* glsl */ `#include <beginnormal_vertex>
vRest = aRest; vRestN = aRestN; vPaint = uPaint; vKind = aInfo.xy; vEdge = aInfo.zw;
vLamps = vec4(0.); vState = vec4(uWear.z, uWear.w, 15., 0.); vImpact = vec4(0.); vHurt = vec4(aHurt, uWear.xy);
`;

const fragmentHead = /* glsl */ `
in vec3 vRest;
in vec3 vRestN;
flat in vec3 vPaint;
flat in vec4 vLamps;
flat in vec2 vKind;
in vec2 vEdge;
#ifdef HH_CLEAN
flat in vec4 vRun;
#define vState vec4(0., 0., 0., vRun.y)
#define vImpact vec4(0.)
#define vHurt vec4(0., 0., 0., vRun.x)
#define hhRun vRun.zw
#else
flat in vec4 vState;
flat in vec4 vImpact;
in vec4 vHurt;
#endif
#ifdef HH_CLEAN
#define hhSplat(i) vec4(0.)
#define hhSplats 0
#elif defined(HH_LOOSE)
#define hhRun vec2(0.)
uniform vec4 uSplats[${MAX_SPLATS * 2}];
uniform int uSplatCount;
#define hhSplat(i) uSplats[i]
#define hhSplats uSplatCount
#else
uniform highp sampler2D uNodes;
flat in ivec2 vRow;
#define hhSplat(i) texelFetch(uNodes, ivec2(${SPLATS} + i, vRow.x), 0)
#define hhSplats vRow.y
#define hhRun texelFetch(uNodes, ivec2(${STATE + 6}, vRow.x), 0).xy
#endif
uniform sampler2D uPlates;
uniform sampler2D uGps;
uniform sampler2D uSheet; // what is written on the dashboard
uniform vec4 uSize;    // half length, half width, wheel radius, clearance
uniform vec3 uCab;     // height of the window sill, back and front end of the cabin
uniform float uLivery; // 0 on plain cars, 1 on police cars, the others are in livery.ts
${noise}
float hhH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
bool hhBit(float mask, float bit) { return mod(floor(mask / bit), 2.) > .5; }
/** Voronoi edges: how shattered safety glass breaks up. */
float hhCrack(vec2 p) {
  vec2 i = floor(p), f = fract(p); float a = 9., b = 9.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 g = vec2(x, y), o = vec2(hhH(i + g), hhH(i + g + 31.7)); float d = length(g + o - f);
    if (d < a) { b = a; a = d; } else if (d < b) b = d;
  }
  return b - a;
}
/**
 * How this pixel's neighbours differ, taken once before any choice of material, because inside a branch Direct3D's
 * compiler may run all of it for every pixel. There, use textureGrad() with these instead of texture2D().
 */
vec3 hhPx, hhPy, hhFw; vec2 hhEx, hhEy, hhEw; float hhWide;
void hhMeasure() {
  hhPx = dFdx(vRest); hhPy = dFdy(vRest); hhFw = abs(hhPx) + abs(hhPy); hhWide = length(hhFw);
  hhEx = dFdx(vEdge); hhEy = dFdy(vEdge); hhEw = abs(hhEx) + abs(hhEy);
}
/** A line of half width w where d is 0, on a surface where d changes by px from pixel to pixel. */
float hhLine(float d, float w, float px) { float e = min(px, .03) * .75; return 1. - smoothstep(w - e, w + e + .0005, abs(d)); }
/** 1 while a pattern of this many cells per metre is wider than a pixel, falling to 0 as it gets too fine to draw. */
float hhSeen(float perMetre) { return 1. - smoothstep(.25, .8, hhWide * perMetre); }
float hhHex(vec2 p) { p.x *= 1.1547; p.y += mod(floor(p.x), 2.) * .5; p = abs(mod(p, 1.) - .5); return abs(max(p.x * 1.5 + p.y, p.y * 2.) - 1.); }
float hhRough, hhMetal, hhCoat, hhFlake = 0., hhRoom = 1.; // hhRoom: share of the sky that reaches a place inside
vec3 hhGlow = vec3(0.), hhBump = vec3(0.);
/** Paint, juice, flour. Returns colour and cover; wet ones run down the side. */
vec4 hhSplatter(vec3 p, vec3 n, out float wet) {
  vec4 c = vec4(0.); wet = 0.;
  for (int i = 0; i < ${MAX_SPLATS}; i++) {
    if (i >= hhSplats) break;
    vec4 a = hhSplat(i * 2), b = hhSplat(i * 2 + 1); vec3 d = p - a.xyz;
    if (dot(d, d) > a.w * a.w * 9.) continue;
    float s = float(i) * 7.3, r = length(d) / a.w, ragged = hhNoise(p * 9. + s) * .7 + hhNoise(p * 26. + s) * .45;
    float k = smoothstep(1.02, .94, r + ragged * .62 - .12);
    k = max(k, step(.8, hhNoise(p * 38. + s)) * smoothstep(1.9, .7, r)); // droplets
    float side = clamp(1. - n.y * 1.4, 0., 1.), lane = p.x * step(abs(n.x), .7) + p.z * step(.7, abs(n.x)), gap = hhNoise(vec3(lane * 42., s, 1.));
    float run = step(.6, gap) * step(d.y, 0.) * step(-d.y, a.w * (gap - .35) * 5. * b.w) * smoothstep(.95, .7, length(d.xz) / a.w) * side;
    k = max(k, run * b.w);
    k *= mix(.55 + .45 * hhNoise(p * 60.), 1., b.w);
    c = mix(c, vec4(b.rgb, 1.), k); wet = mix(wet, b.w, k);
  }
  return c;
}
${liveryGlsl}
${bigGlsl}
/** Two directions along a surface, for patterns on the soft parts inside. */
vec2 hhFlat(vec3 p, vec3 n) { n = abs(n); return n.y > max(n.x, n.z) ? p.xz : n.x > n.z ? p.zy : p.xy; }
/** Threads along a seam: x metres along it, y metres to it. Returns thread, and the dip it lies in. */
vec2 hhStitch(vec2 e) {
  float seen = hhSeen(170.), d = abs(e.y), dip = 1. - smoothstep(.0, .0045, d);
  float thread = (1. - smoothstep(.0008, .0014, abs(d - .0032))) * smoothstep(.0, .12, abs(fract(e.x * 150.) - .5) - .12);
  return vec2(thread * seen, dip * hhSeen(60.));
}
/** The inside of a car comes in four schemes, by its number plate. */
int hhScheme() { return abs(uLivery - 1.) < .5 ? 0 : int(mod(vState.w + .5, 4.)); }
vec3 hhLeather() { int s = hhScheme(); return s == 0 ? vec3(.04, .041, .044) : s == 1 ? vec3(.145, .068, .034) : s == 2 ? vec3(.24, .235, .225) : vec3(.27, .2, .135); }
float hhGrain(vec2 q) {
  #ifdef HH_SIMPLE
    return .5;
  #else
    float s = hhSeen(420.); return s < .01 ? .5 : mix(.5, smoothstep(.0, .35, hhCrack(q * 420.)), s);
  #endif
}
${WET_HEAD}
float hhLampBit() { return (vRest.x > 0. ? 1. : 2.) * (vRest.z > 0. ? 1. : 4.); }
`;

const m = (k: keyof typeof Mat) => `${Mat[k]}`;
/** Where a picture that fills `uv` lies in the sheet. */
const at = ([x0, y0, x1, y1]: Rect) => `vec2(${x0.toFixed(5)}, ${y0.toFixed(5)}) + uv * vec2(${(x1 - x0).toFixed(5)}, ${(y1 - y0).toFixed(5)})`;
const span = ([x0, y0, x1, y1]: Rect) => `vec2(${(x1 - x0).toFixed(5)}, ${(y1 - y0).toFixed(5)})`;
/** Decides, per pixel, what the shell is made of. */
const fragmentShell = /* glsl */ `
hhMeasure();
{
  vec3 p = vRest; int kind = int(vKind.y + .5);
  float ax = abs(p.x), flash = p.x > 0. ? vLamps.y : vLamps.z, blink = max(flash, 0.);
  bool back = !gl_FrontFacing, dead = hhBit(vState.z, hhLampBit());
  vec3 col = vec3(.02); hhRough = .8; hhMetal = 0.; hhCoat = 0.;
  bool skin = false;
  // Called in one place each: Direct3D's compiler copies a function to wherever it is called, and took twice as long over it.
  vec3 paint = vPaint; float marks = 0.;
  if (uLivery > .5 && (kind == ${m('paint')} || kind == ${m('gel')} || kind == ${m('sheet')})) {
    if (uLivery < 1.5) paint = hhLivery(p, vRestN); else paint = hhBig(p, vRestN);
    if (kind != ${m('paint')}) marks = hhMarks(p, vRestN);
  }
  switch (kind) {
    case ${m('paint')}: col = paint; hhMetal = .35 * (1. - hhMask); hhRough = .42; hhCoat = 1.; hhFlake = 1. - hhMask; skin = true; break;
    case ${m('rubber')}: col = vec3(.012); hhRough = .42; break;
    case ${m('plastic')}: col = vec3(.022) * (.9 + .2 * mix(.5, hhH(floor(p.zy * 700.)), hhSeen(700.))); hhRough = .72; break;
    case ${m('cabin')}: col = vec3(.035, .034, .034); hhRough = .82; break;
    case ${m('soft')}: {
      // Moulded skin, dark so that it does not shine in the windscreen.
      float g = hhGrain(hhFlat(p, vRestN)); vec2 t = hhStitch(vEdge);
      col = (hhScheme() == 2 ? vec3(.05, .051, .054) : vec3(.027, .026, .026)) * (.8 + .4 * g) * (1. - .45 * t.y); col = mix(col, hhScheme() == 0 ? vec3(.16) : hhLeather() * 1.5, t.x); hhRough = .74; break;
    }
    case ${m('hide')}: {
      float g = hhGrain(hhFlat(p, vRestN) * .8); vec2 t = hhStitch(vEdge);
      col = hhLeather() * (.82 + .36 * g) * (1. - .5 * t.y); col = mix(col, hhLeather() * 1.7 + .02, t.x); hhRough = .56; break;
    }
    case ${m('seat')}: {
      // A soft middle with stitched folds between two bolsters. vEdge.y is negative in the middle.
      float g = hhGrain(hhFlat(p, vRestN) * .8), mid = step(vEdge.y, 0.), fold = abs(fract(vEdge.x / .074) - .5) * .074; vec2 t = hhStitch(vEdge);
      col = hhLeather() * (.84 + .32 * g); hhRough = .58;
      float dip = (1. - smoothstep(0., .012, fold)) * mid, dots = 1. - smoothstep(.16, .3, length(fract(hhFlat(p, vRestN) * 120.) - .5));
      col *= 1. - .5 * mid * dots * hhSeen(120.); col *= (1. - .45 * dip * hhSeen(30.)) * (1. - .5 * t.y); col = mix(col, hhLeather() * 1.7 + .02, t.x);
      break;
    }
    case ${m('trim')}: {
      if (hhScheme() == 1 || hhScheme() == 3) {
        float w = hhNoise(vec3(p.x * 5., p.y * 90., p.z * 14.)) * .65 + hhNoise(vec3(p.x * 16., p.y * 330., p.z * 50.)) * .35 * hhSeen(200.) + .17 * (1. - hhSeen(200.));
        col = mix(vec3(.045, .018, .008), vec3(.19, .085, .035), smoothstep(.25, .75, w)); hhRough = .3; hhCoat = 1.;
      } else { float w = mix(.5, hhNoise(vec3(p.x * 9., p.y * 1100., p.z * 1100.)), hhSeen(700.)); col = vec3(.33, .34, .355) * (.85 + .3 * w); hhMetal = .9; hhRough = .36 + .1 * w; }
      break;
    }
    case ${m('gloss')}: col = vec3(.005); hhRough = .12; hhCoat = 1.; break;
    case ${m('carpet')}: col = (hhScheme() == 3 ? vec3(.1, .078, .055) : vec3(.04, .04, .043)) * (.6 + .8 * mix(.5, hhNoise(p * 420.), hhSeen(420.))); hhRough = .95; break;
    case ${m('lining')}: col = vec3(.3, .29, .275) * (.93 + .14 * mix(.5, hhNoise(p * 600.), hhSeen(600.))); hhRough = .92; break;
    case ${m('print')}: { vec3 c = textureGrad(uSheet, vEdge.yx, hhEx.yx, hhEy.yx).rgb; col = c * .35 + .004; hhGlow = c * c * hhRun.y * .5; hhRough = .32; break; }
    case ${m('slats')}: { vec2 q = hhFlat(p, vRestN); float h = mix(.4, smoothstep(.2, .34, length(fract(q * 260.) - .5)), hhSeen(260.)); col = vec3(.03) * (.25 + .9 * h); hhRough = .75; break; }
    case ${m('board')}: {
      bool card = vEdge.y > 3.5; float w = hhNoise(p * (card ? vec3(6., 160., 6.) : vec3(26., 9., 1.6)));
      col = card ? vec3(.3, .19, .1) * (.85 + .25 * w) : mix(vec3(.24, .15, .08), vec3(.36, .25, .15), w); if (card && abs(vEdge.x) < .026) col = vec3(.38, .29, .18); hhRough = .85; break;
    }
    case ${m('lampHouse')}: {
      col = vec3(.05); hhMetal = .3; hhRough = .28;
      float e = -vEdge.y;
      if (vEdge.y > -.5 && !dead) {
        float strip = smoothstep(.006, .009, e) - smoothstep(.019, .022, e);
        strip *= step(vRestN.y, .25);
        col = mix(col, vec3(.8), strip); hhGlow = vec3(1., .97, .92) * strip * 3.2 * step(.1, vLamps.w) * mix(1., .35, ${inAir('street')});
        if (blink > .5) hhGlow = vec3(1., .38, .02) * strip * 7.;
      }
      break;
    }
    case ${m('projector')}: { col = vec3(.5); hhMetal = 1.; hhRough = .05; float f = smoothstep(.75, .98, normalize(vRestN).z); col = mix(col, vec3(.03, .035, .05), f); if (!dead) hhGlow = vec3(1., .97, .9) * f * vLamps.w * 9.; break; }
    case ${m('tail')}: {
      float e = -vEdge.y; col = vec3(.24, .003, .006); hhRough = .06; hhCoat = 1.;
      float ring = smoothstep(.01, .014, e) - smoothstep(.024, .028, e), core = smoothstep(.034, .038, e);
      float cells = .6 + .4 * mix(.64, smoothstep(.14, .22, abs(fract(ax * 38.) - .5)), hhSeen(38.));
      hhGlow = vec3(1., .012, .012) * (ring * (.55 * step(.1, vLamps.w) + max(0., vLamps.w - .6) * .9 + vLamps.x * 5.) + core * vLamps.x * 4.5 * cells);
      if (core > .5 && ax > uSize.y * .72) { col = vec3(.5, .13, .01); hhGlow = vec3(1., .3, .01) * blink * 6. * cells; }
      col *= .75 + .25 * cells;
      if (dead) { hhGlow = vec3(0.); float c = hhH(floor(p.xy * 45. + p.zz * 30.)); col = c > .6 ? col : vec3(.015); hhRough = .6; hhCoat = 0.; }
      break;
    }
    case ${m('grille')}: { float h = hhHex(vec2(p.x, p.y) * 42.); float a = mix(.62, smoothstep(.12, .3, h), hhSeen(42.)); col = mix(vec3(.05), vec3(.002), a); hhRough = mix(.35, .9, a); hhMetal = .2; break; }
    case ${m('chrome')}: col = vec3(.62, .63, .65); hhMetal = 1.; hhRough = .14; skin = true; break;
    case ${m('steel')}: col = mix(vec3(.12, .115, .11), vec3(.16, .085, .045), smoothstep(.45, .8, hhNoise(p * 19.))); hhMetal = .7; hhRough = .62; break;
    case ${m('alloy')}: { col = mix(vec3(.3), vec3(.035), smoothstep(.05, .08, p.y - uSize.w - .36)); hhMetal = .75; hhRough = .5; col *= .6 + .5 * hhNoise(p * 26.); break; }
    case ${m('plate')}: {
      float row = floor(vState.w / 4.), cl = mod(vState.w, 4.);
      vec2 uv = vec2((cl + clamp(vEdge.y, .01, .99)) / 4., 1. - (row + 1. - clamp(vEdge.x, .01, .99)) / ${SHEET_ROWS}.);
      vec2 part = vec2(.25, ${(1 / SHEET_ROWS).toFixed(6)}); col = textureGrad(uPlates, uv, hhEx.yx * part, hhEy.yx * part).rgb; hhRough = .45; skin = true; break;
    }
    case ${m('inner')}: { col = vPaint * .42 + .012; hhMetal = .2; hhRough = .6; float g = max(abs(fract(p.x * 3.1) - .5), abs(fract((p.z + p.y) * 2.7) - .5)); hhBump += vec3(0., smoothstep(.36, .4, g) - smoothstep(.4, .44, g), 0.) * .3; break; }
    case ${m('cover')}: col = vec3(.018) * (.8 + .4 * hhNoise(p * vec3(2., 1., 9.))); hhRough = .78; skin = true; break;
    case ${m('mirror')}: col = vec3(.9); hhMetal = 1.; hhRough = .02; break;
    case ${m('dials')}: {
      // Speed on the left, revs on the right. In a dead car the lights are out and the needles at rest.
      col = vec3(.006); hhRough = .25; hhCoat = 1.;
      vec2 run = hhRun;
      vec2 uv = vec2(1. - vEdge.y, vEdge.x), q; bool rev = uv.x > .5; q = vec2((uv.x - (rev ? .75 : .25)) * ${(1024 / 384).toFixed(4)}, uv.y - .5);
      float rr = length(q), px = max(hhEw.y * 2.7, hhEw.x);
      float at = rev ? run.y * (.12 + .5 * fract(run.x / 13.)) : clamp(run.x / ${(DIAL.mph / 2.23694).toFixed(3)}, 0., 1.); at = at * 2. - 1.;
      vec2 nd = vec2(sin(at * ${DIAL.swing}), cos(at * ${DIAL.swing})); float along = dot(q, nd), off = abs(q.x * nd.y - q.y * nd.x);
      float needle = (1. - smoothstep(.007, .007 + px, off + max(along, 0.) * .012)) * step(-.05, along) * step(along, .37), hub = 1. - smoothstep(.045, .045 + px, rr);
      vec2 part = ${span(SHEET.dials)} * vec2(-1., 1.); vec3 pic = textureGrad(uSheet, ${at(SHEET.dials)}, hhEx.yx * part, hhEy.yx * part).rgb;
      col = mix(pic * .3, vec3(.02), hub); hhGlow = mix(pic * pic * .9, vec3(1.3, .16, .04), needle) * run.y * (1. - hub); if (run.y < .5 && needle > .5) col = vec3(.3, .03, .01); break;
    }
    case ${m('screen')}: {
      col = vec3(.004); hhRough = .12; hhCoat = 1.;
      #ifndef HH_LOOSE
        vec2 uv = vec2(1. - vEdge.y, vEdge.x); vec3 pic = textureGrad(uGps, uv, hhEx.yx * vec2(-1., 1.), hhEy.yx * vec2(-1., 1.)).rgb;
        hhGlow = pic * hhRun.y * .85 * step(.0, 1. - vHurt.y * 8.);
      #endif
      break;
    }
    case ${m('beacon')}: {
      // Red on the driver's side, blue on the other. Clear domes over rows of LEDs, bright only for a blink.
      bool red = p.x > 0.; float leds = mix(.6, smoothstep(.5, .15, length(fract(vec2(ax * 34., p.y * 34.)) - .5)), hhSeen(34.));
      col = red ? vec3(.3, .006, .008) : vec3(.006, .03, .32); hhRough = .08; hhCoat = 1.;
      hhGlow = (red ? vec3(1., .02, .03) : vec3(.03, .16, 1.)) * max(-flash, 0.) * (5. + 22. * leds);
      break;
    }
    case ${m('gel')}: col = paint * (1. - .85 * marks); hhRough = .3; hhCoat = .8 * (1. - marks); skin = true; break;
    case ${m('sheet')}: col = paint * (1. - marks); hhMetal = .1; hhRough = .4; hhCoat = .45 * (1. - marks); skin = true; break;
    case ${m('tape')}: { float at = abs(vRestN.x) > .5 ? p.z : p.x; col = mix(vec3(.72), vec3(.55, .012, .015), step(.38, fract(at / .46))); col *= .85 + .15 * mix(.5, step(.5, fract((at + p.y) * 90.)), hhSeen(90.)); hhRough = .3; hhCoat = .5; skin = true; break; }
    case ${m('marker')}: { bool red = vRestN.z < -.5 || p.z < -uSize.x + .15; col = red ? vec3(.3, .005, .008) : vec3(.55, .16, .01); hhRough = .1; hhCoat = 1.; if (!dead) hhGlow = (red ? vec3(1., .015, .015) : vec3(1., .32, .02)) * (vLamps.w * 1.3 + (red ? vLamps.x : blink) * 2.5); break; }
    case ${m('under')}: {
      // Sprayed underseal over pressed sheet: beads across it, drain plugs, and rust where stones have been at it.
      col = vec3(.075, .074, .072); hhRough = .85;
      #ifndef HH_SIMPLE
        float w = hhNoise(p * vec3(7., 1., 5.)), rust = smoothstep(.6, .8, w * .7 + hhNoise(p * 31.) * .3);
        col = mix(col * (.75 + .5 * hhNoise(p * 60.)), vec3(.11, .055, .028), rust * .6);
        float seen = hhSeen(11.), s = abs(fract(p.z * 5.5) - .5) * 2., across = smoothstep(.09, .13, ax) * smoothstep(.2, .3, vEdge.y);
        hhBump += vec3(0., 0., (smoothstep(.3, .5, s) - smoothstep(.5, .7, s)) * sign(fract(p.z * 5.5) - .5)) * .5 * across * seen;
        vec2 q = vec2(ax - .3, (fract(p.z * 1.1) - .5) / 1.1); float d = length(q), px = hhWide;
        col *= 1. - .8 * (1. - smoothstep(.024, .024 + px + .002, d)) * across;
      #endif
      col *= vEdge.y; break;
    }
    case ${m('shield')}: {
      // Thin aluminium with a pattern of dimples, dulled by heat and road.
      col = vec3(.42, .41, .39) * vEdge.y; hhMetal = .8; hhRough = .5;
      #ifndef HH_SIMPLE
        col *= mix(vec3(1.), vec3(.62, .5, .38), smoothstep(.45, .85, hhNoise(p * vec3(9., 9., 6.))));
        vec2 q = fract(p.xz * 55.) - .5; float r = length(q);
        hhBump += vec3(q.x, 0., q.y) * smoothstep(.45, .3, r) * .8 * hhSeen(55.) * step(abs(p.x), .15) * step(vRestN.y, -.1);
      #endif
      break;
    }
    case ${m('frame')}: {
      col = vec3(.032, .032, .034); hhMetal = .3; hhRough = .6;
      #ifndef HH_SIMPLE
        float rust = smoothstep(.55, .75, hhNoise(p * 9.) * .65 + hhNoise(p * 40.) * .35); col = mix(col, vec3(.13, .06, .028), rust * .75); hhRough = mix(.55, .9, rust); hhMetal *= 1. - rust;
      #endif
      break;
    }
    case ${m('hidden')}: col = vec3(.012); hhRough = .95; break;
  }
  // Both sheets of a pillar look alike from the seat, so it does not matter which of them wins.
  bool inside = kind == ${m('cabin')} || kind == ${m('seat')} || kind == ${m('dials')} || kind == ${m('screen')} || kind > ${m('beacon')} && kind < ${m('marker')};
  bool lining = (vKind.x < .5 || p.y > uCab.x + .1) && p.z > uCab.y && p.z < uCab.z && p.y > uCab.x - .12 && (kind == ${m('inner')} || back && kind == ${m('paint')});
  if (lining) { col = mix(vec3(.02), vec3(.3, .29, .275), smoothstep(uCab.x + .1, uCab.x + .14, p.y)); inside = true; hhBump = vec3(0.); hhRough = .88; hhMetal = 0.; hhCoat = 0.; hhGlow = vec3(0.); hhFlake = 0.; }
  if (inside) {
    // Light comes in through the windows: little of it gets down to the floor, more onto what lies under the glass.
    float h = smoothstep(uSize.w + .1, uCab.x + .12, p.y); vec3 n = normalize(vRestN) * (back ? -1. : 1.);
    hhRoom = mix(.2, .72, h) * (.8 + .2 * n.y) + .22 * smoothstep(uCab.z - .75, uCab.z - .3, p.z) * h * max(0., n.y);
  }
  if (lining) {}
  else if (back) { col = kind == ${m('paint')} || kind == ${m('inner')} ? vPaint * .25 + .01 : col * .5; hhRough = .88; hhMetal = 0.; hhCoat = 0.; hhGlow = vec3(0.); hhFlake = 0.; }
  else if (skin || kind == ${m('plastic')} || kind == ${m('rubber')}) {
    // Panel gaps. The real gap is a few millimetres; from afar it fades instead of crawling.
    float gap = hhLine(vEdge.x, .0022, hhEw.x);
    // The folded lip beside it is too thin to catch the light cleanly from afar.
    float px = max(hhEw.x, 1e-6), lip = smoothstep(1.6 * px, 0., vEdge.x) * smoothstep(.003, .009, px);
    hhCoat *= 1. - lip; hhRough = mix(hhRough, .8, lip); hhMetal *= 1. - lip;
    col *= 1. - .95 * gap; hhCoat *= 1. - gap; hhRough = mix(hhRough, .9, gap); hhMetal *= 1. - gap;
  }
  if (!back && (skin || kind == ${m('plastic')})) {
    float hurt = clamp(vHurt.x * 1.5 + vHurt.y * 1.9 - .06, 0., 1.);
    if (hurt > .01) {
      // Fine creases, then paint that has cracked along them down to primer and steel.
      float e = .006, a0 = hhFold(p * 2.6 + 9.);
      hhBump += vec3(hhFold((p + vec3(e, 0., 0.)) * 2.6 + 9.) - a0, hhFold((p + vec3(0., e, 0.)) * 2.6 + 9.) - a0, hhFold((p + vec3(0., 0., e)) * 2.6 + 9.) - a0) / e * .016 * hurt;
      if (kind == ${m('paint')} || kind == ${m('gel')} || kind == ${m('sheet')}) {
        // Scratches run along the car, chips follow the creases.
        float line = smoothstep(.1 * hurt, .0, abs(a0 - .32)) * smoothstep(.15, .5, hurt) * step(.4, hhNoise(p * 21.));
        float rub = smoothstep(.74, .8, hhNoise(vec3(p.x * 7. + p.z * 1.5, p.y * 95., p.z * 5.)) * .72 + hhNoise(vec3(p.x * 30., p.y * 210., p.z * 18.)) * .28 + hurt * .16) * smoothstep(.08, .4, hurt);
        rub = mix(.35 * smoothstep(.3, .9, hurt), rub, hhSeen(95.));
        float chip = smoothstep(.66, .69, hhNoise(p * 46.) * .55 + hhNoise(p * 130.) * .3 + hhNoise(p * 9.) * .15 + hurt * .13) * smoothstep(.3, .9, hurt);
        float primer = clamp(line + chip + rub, 0., 1.), steel = clamp(rub * .55 + chip * smoothstep(.6, 1., hurt) * .5, 0., 1.);
        col = mix(col, vec3(.1, .1, .105), primer * .9); col = mix(col, vec3(.2, .2, .205), steel);
        hhMetal = mix(hhMetal, 0., primer); hhMetal = mix(hhMetal, .9, steel); hhRough = mix(hhRough, mix(.75, .48, steel), primer);
        hhCoat *= 1. - primer; hhFlake *= 1. - primer; hhRough = max(hhRough, .3 * hurt);
      } else hhRough = mix(hhRough, .9, hurt * .6);
    }
  }
  if (hhSplats > 0 && !back && kind != ${m('lampHouse')} && kind != ${m('projector')} && !inside) {
    float wet; vec4 sp = hhSplatter(p, normalize(vRestN), wet);
    col = mix(col, sp.rgb, sp.a); hhRough = mix(hhRough, mix(.9, .16, wet), sp.a); hhMetal *= 1. - sp.a; hhCoat = mix(hhCoat, wet, sp.a); hhFlake *= 1. - sp.a; hhGlow *= 1. - sp.a * .85;
  }
  // Road film along the sills, and soot where it has burnt.
  float film = vHurt.w * smoothstep(uSize.w + .55, uSize.w, p.y + .12 * hhNoise(p * 5.));
  if (kind >= ${m('under')}) film *= .55;
  if (kind != ${m('lampHouse')} && kind != ${m('projector')} && !inside) { col = mix(col, vec3(.11, .1, .088), film * .55); hhRough = mix(hhRough, .92, film * .7); hhCoat *= 1. - film * .75; }
${WET_SHELL.replace('KIND_LAMP', m('lampHouse'))}
  if (vHurt.z > .001) {
    float s = clamp(vHurt.z * 2.2 - (1. - smoothstep(-.3, 1.2, p.z / uSize.x + .35 * hhNoise(p * 4.))) * 1.2, 0., 1.);
    col = mix(col, mix(vec3(.012), vec3(.13, .1, .08), hhNoise(p * 12.) * smoothstep(.6, 1., s)), s); hhRough = mix(hhRough, .96, s); hhMetal *= 1. - s; hhCoat *= 1. - s; hhGlow *= 1. - s;
  }
  diffuseColor.rgb = col;
}
`;

const fragmentGlass = /* glsl */ `
hhRough = .02; hhMetal = 0.; hhCoat = 1.;
hhMeasure();
{
  vec3 p = vRest;
  if (vKind.y > ${Mat.glass}.5) { // lamp lens
    bool dead = hhBit(vState.z, hhLampBit());
    float e = -vEdge.y;
    if (dead && e > .012 + .03 * hhH(floor(p.xy * 30.))) discard;
    diffuseColor = vec4(vec3(.02), .08);
  } else {
    float pane = vEdge.y;
    vec2 q = pane < 3. ? p.xy * vec2(1., 1.6) : p.zy;
    bool cracked = hhBit(vState.x, pane), broken = hhBit(vState.y, pane);
    diffuseColor = pane < 1.5 ? vec4(.006, .012, .01, .16) : vec4(.004, .006, .006, uLivery > 3.5 && uLivery < 4.5 ? .84 : .55);
    if (pane < 1.5 && (cracked || broken)) {
      // Laminated glass: spokes and rings around the blow, white where it is crushed, a hole if something went through.
      vec2 c = (p.xy - vImpact.xy) * vec2(1., 1.6); float r = length(c), a = atan(c.y, c.x);
      float wob = hhNoise(vec3(c * 9., 3.)) - .5;
      float n = floor(r * 6.), sp = abs(fract((a + wob * .25) * (2.4 + n * .35) + hhH(vec2(n, 1.)) ) - .5) * r / (2.4 + n * .35) * 6.;
      float spokes = 1. - smoothstep(.001, .0034 + fwidth(r), sp), ph = r * 8. + wob * .8;
      // Measured in pixels, so a ring is as thin where it runs along the wobble as where it crosses it.
      float wide = max(.7, .0016 / max(fwidth(r), 1e-5)), rings = 1. - smoothstep(wide * .3, wide * .6 + .7, abs(fract(ph) - .5) / max(fwidth(ph), 1e-5));
      rings *= step(.45, hhH(floor(vec2(a * 5., r * 8.))));
      float reach = broken ? 2. : .45, crush = smoothstep(broken ? .5 : .1, .0, r + wob * .15), mesh = broken ? mix(.3, 1. - smoothstep(0., .06 + .5 * (pane < 3. ? hhFw.y * 1.6 : hhFw.y) * 34., hhCrack(q * 34.)), hhSeen(34.)) : 0.;
      float w = clamp(max(max(spokes, rings) * smoothstep(reach, reach * .3, r), max(crush * .85 * (.6 + .4 * mix(.4, hhCrack(q * 60.), hhSeen(60.))), mesh * .8 * smoothstep(1.1, .1, r))), 0., 1.);
      if (broken && r < vImpact.w * (1. + wob * 1.3)) discard;
      diffuseColor = mix(diffuseColor, vec4(.72, .78, .77, .93), w); hhRough = mix(hhRough, .55, w); hhCoat = 1. - w * .7;
      hhBump += vec3(hhH(floor(q * 34.)) - .5, hhH(floor(q * 34.) + 7.) - .5, 0.) * (broken ? .12 : 0.) * smoothstep(1., .2, r) * hhSeen(34.);
    } else if (broken) {
      // Tempered glass bursts into dice; a few teeth stay in the rubber.
      float tooth = .008 + .1 * max(0., hhNoise(vec3(q * 13., 2.)) - .55), left = 1. - smoothstep(tooth, tooth + max(.001, hhEw.x), vEdge.x);
      if (left < .02) discard;
      // Seen edge on they are pale green, seen from afar mostly what is behind them.
      diffuseColor = vec4(.34, .42, .4, .75 * left); hhRough = .25;
    }
  }
  if (hhSplats > 0) {
    float wet; vec4 sp = hhSplatter(p, normalize(vRestN), wet);
    diffuseColor = mix(diffuseColor, vec4(sp.rgb, .97), sp.a); hhRough = mix(hhRough, mix(.9, .16, wet), sp.a); hhCoat = mix(hhCoat, wet, sp.a);
  }
  if (vHurt.z > .3) diffuseColor = mix(diffuseColor, vec4(.01, .01, .01, .9), smoothstep(.3, .8, vHurt.z));
  if (!gl_FrontFacing) {
    // From the seats: whole glass is clear, and cracks shine with the daylight behind them.
    float white = smoothstep(.1, .6, diffuseColor.g) * (1. - smoothstep(.3, .8, vHurt.z)), clear = vEdge.y < 1.5 ? .17 : .56;
    diffuseColor.a *= smoothstep(clear, clear + .2, diffuseColor.a); hhCoat = 0.;
    hhGlow += diffuseColor.rgb * white * .9 * ${inAir('day')};
  }
${WET_GLASS.replace('KIND_LENS', `${Mat.glass}.5`)}
  if (!gl_FrontFacing && diffuseColor.a < .02) discard;
}
`;

function patchFragment(sh: WebGLProgramParametersWithUniforms, body: string): void {
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\n' + fragmentHead)
    .replace('#include <color_fragment>', body)
    .replace('#include <roughnessmap_fragment>', '#if defined(HH_SIMPLE) && !defined(USE_CLEARCOAT)\n // Lacquer without its own layer: a shiny surface in the colour of the paint.\n hhRough = mix(hhRough, .08, hhCoat); hhMetal *= 1. - hhCoat; hhFlake = 0.;\n#endif\nfloat roughnessFactor = hhRough;\n// Little of the lamps outside gets into a car, and of headlights only what comes through the glass.\nif (hhRoom < 1.) { hhShareOfStreet = hhRoom * .4; hhShareOfBeams = hhRoom * .12; }')
    .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = hhMetal;')
    .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += hhGlow;')
    .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      { // Bumps are measured in the car's own frame; carry them over by matching the smooth normal.
        vec3 b = hhBump; vec3 rn = normalize(vRestN) * (gl_FrontFacing ? 1. : -1.); b -= rn * dot(b, rn);
        vec3 v = cross(rn, normal); float c = dot(rn, normal);
        if (dot(b, b) > 1e-7 && c > -.99) { vec3 w = b + cross(v, b) + cross(v, cross(v, b)) / (1. + c); normal = normalize(normal - w); }
        if (hhFlake > 0.) { vec3 k = floor(vRest * 900.); float near = smoothstep(.0016, .0004, hhWide); normal = normalize(normal + (vec3(hhHash(k), hhHash(k + 7.), hhHash(k + 13.)) - .5) * .05 * near * hhFlake); }
      }`)
    .replace('#include <aomap_fragment>', `#include <aomap_fragment>
      if (hhRoom < 1.) {
        // Sunlight that has bounced about in the cabin is warm.
        reflectedLight.indirectDiffuse = reflectedLight.indirectDiffuse * hhRoom + diffuseColor.rgb * vec3(.62, .58, .52) * hhRoom * ${inAir('day')}; reflectedLight.indirectSpecular *= hhRoom * .8;
        #ifdef USE_CLEARCOAT
          clearcoatSpecularIndirect *= hhRoom * .8;
        #endif
      }`)
    .replace('#include <opaque_fragment>', '// A glint on something thinner than a pixel turns into a row of white dots. Far away, no glint outshines white paint.\nif (!hhBroken(vec4(outgoingLight, 1.))) outgoingLight = min(outgoingLight, hhGlow + mix(90., 1.6, smoothstep(6., 22., vViewPosition.z)));\n#include <opaque_fragment>')
    .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\n material.clearcoat *= hhCoat;\n#endif');
}

/** `depth` draws the shadow. */
export interface CarMaterials { shell: MeshPhysicalMaterial; glass: MeshPhysicalMaterial; depth: MeshDepthMaterial }

const shellLook = () => new MeshPhysicalMaterial({ side: DoubleSide, clearcoat: 1, clearcoatRoughness: 0.03 });
/** Reflections lie on top of the glass. Without this they would be as faint as the glass is clear. */
const SHINE = /* glsl */ `{
  vec3 body = totalDiffuse + totalEmissiveRadiance, shine = max(vec3(0.), outgoingLight - body);
  float a = diffuseColor.a, both = clamp(a + (1. - a) * dot(shine, vec3(.3, .5, .2)) * .6, .01, 1.);
  outgoingLight = (body * a + shine) / both; diffuseColor.a = both;
}
`;
/** Whole glass is not drawn from the seats. Cracks have to be. */
const glassLook = (inside: boolean) => new MeshPhysicalMaterial({ side: inside ? DoubleSide : FrontSide, forceSinglePass: true, transparent: true, depthWrite: false, clearcoat: 1, clearcoatRoughness: 0 });
let plates: CanvasTexture | null = null, screen: Gps | null = null;
/** The navigation all cars share. Made with the first car. */
export const gps = (): Gps => (screen ??= new Gps());

const sizes = (s: VehicleSpec): Record<string, IUniform> => ({
  uSize: { value: new Vector4(s.length / 2, s.width / 2, s.wheelRadius, s.clearance) }, uPlates: { value: (plates ??= plateTexture()) }, uSheet: { value: dashSheet() }, uGps: { value: gps().picture },
  uCab: { value: new Vector3(s.beltY, s.sideGlassEnd - 0.15, s.cowl + 0.25) }, uLivery: { value: liveryOf(s) },
  uWipe: { value: new Vector4(s.cowlY + 0.05, s.width / 1.84, Math.hypot(1, (s.cowl - s.roofFront) / Math.max(0.2, s.height - 0.06 - s.cowlY)), s.length / 2) },
});

/** One set for cars that may be bent, burnt or splashed, one for cars nothing has happened to. */
export function makeCarMaterials(s: VehicleSpec, nodes: DataTexture): { clean: CarMaterials; worn: CarMaterials } {
  const u: Record<string, IUniform> = {
    ...sizes(s), uNodes: { value: nodes }, uRest: { value: restTexture(s) },
    uShape: { value: new Vector4(latticeFor(s).nz, s.cowl, s.length / 2, 0) },
  };
  const set = (clean: boolean): CarMaterials => {
    const head = clean ? cleanHead : vertexHead, place = clean ? 'vec3 transformed = aAt + hhSpin(HH_WIPER ? vec3(0.) : position);' : 'vec3 transformed = hhP;';
    const vertex = (sh: WebGLProgramParametersWithUniforms) => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + head);
    };
    const make = (mat: MeshPhysicalMaterial, body: string, key: string) => {
      if (clean) mat.defines = { ...mat.defines, HH_CLEAN: '' };
      mat.onBeforeCompile = (sh) => {
        vertex(sh);
        sh.vertexShader = sh.vertexShader.replace('#include <beginnormal_vertex>', clean ? cleanNormal : vertexNormal).replace('#include <begin_vertex>', place);
        patchFragment(sh, body);
        if (body === fragmentGlass) sh.fragmentShader = sh.fragmentShader.replace('#include <opaque_fragment>', SHINE + '#include <opaque_fragment>');
      };
      mat.customProgramCacheKey = () => key + clean;
      return canSimplify(mat, false, (on) => { mat.clearcoat = on ? 0 : 1; });
    };
    const depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, side: DoubleSide });
    depth.onBeforeCompile = (sh) => {
      vertex(sh);
      sh.vertexShader = sh.vertexShader.replace('#include <begin_vertex>', clean ? place : 'vec3 hhP, hhN; hhDeform(position, normal, hhP, hhN); vec3 transformed = hhP;');
    };
    depth.customProgramCacheKey = () => 'hh-depth' + clean;
    return { shell: make(shellLook(), fragmentShell, 'hh-shell'), glass: make(glassLook(!clean), fragmentGlass, 'hh-glass'), depth };
  };
  return { clean: set(true), worn: set(false) };
}

/** Materials for a panel that has come off. `wear` is soot, dirt, cracked panes, broken panes. */
export function makeLooseMaterial(s: VehicleSpec, paint: IUniform['value'], wear: Vector4, splats: readonly Splat[]): MeshPhysicalMaterial {
  const mat = shellLook(), S = Array.from({ length: MAX_SPLATS * 2 }, () => new Vector4());
  splats.slice(0, MAX_SPLATS).forEach((q, i) => { S[i * 2].set(q.x, q.y, q.z, q.radius); const c = new Color(q.color); S[i * 2 + 1].set(c.r, c.g, c.b, q.wet); });
  mat.defines = { ...mat.defines, HH_LOOSE: '' };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, sizes(s), { uPaint: { value: paint }, uWear: { value: wear }, uSplats: { value: S }, uSplatCount: { value: Math.min(MAX_SPLATS, splats.length) } });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + looseHead).replace('#include <beginnormal_vertex>', looseMain);
    patchFragment(sh, fragmentShell);
  };
  mat.customProgramCacheKey = () => 'hh-loose';
  return mat;
}

/** 32 number plates on one sheet, and all lettering under them. */
function plateTexture(): CanvasTexture {
  const c = document.createElement('canvas'); c.width = 1024; c.height = 128 * SHEET_ROWS;
  const g = c.getContext('2d')!, L = 'ABCDEFGHJKLMNPRSTUVWXYZ';
  let seed = 11;
  const r = (n: number) => { seed = (seed * 16807) % 2147483647; return seed % n; };
  for (let i = 0; i < 32; i++) {
    const x = (i % 4) * 256, y = Math.floor(i / 4) * 128, warm = i % 3 === 0;
    const f = g.createLinearGradient(0, y, 0, y + 128);
    f.addColorStop(0, warm ? '#f7e9c8' : '#dfe9f3'); f.addColorStop(0.5, '#fbfbf8'); f.addColorStop(1, warm ? '#efd9a4' : '#e9eef2');
    g.fillStyle = f; g.fillRect(x, y, 256, 128);
    g.strokeStyle = 'rgba(30,40,70,.55)'; g.lineWidth = 3; g.strokeRect(x + 5, y + 5, 246, 118);
    g.fillStyle = warm ? '#7a2418' : '#1c3a6b'; g.font = '600 20px sans-serif'; g.textAlign = 'center'; g.fillText(['LAKE STATE', 'PRAIRIE', 'COASTAL'][i % 3], x + 128, y + 27);
    const t = L[r(23)] + L[r(23)] + L[r(23)] + ' ' + (1000 + r(8999));
    g.font = '700 58px "Arial Narrow", "Liberation Sans Narrow", sans-serif'; g.fillStyle = '#18243f'; g.fillText(t, x + 128, y + 92, 226);
  }
  letterBig(g, 128 * 8, 1024, 128);
  letter(g, 128 * (SHEET_ROWS - 1), 1024, 128);
  const t = new CanvasTexture(c); t.colorSpace = SRGBColorSpace; t.anisotropy = 8;
  return t;
}
