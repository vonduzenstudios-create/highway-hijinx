import {
  DataTexture, DoubleSide, FloatType, MeshDepthMaterial, MeshPhysicalMaterial, NearestFilter, RGBADepthPacking,
  RGBAFormat, Vector2, Vector4, type IUniform, type WebGLProgramParametersWithUniforms,
} from 'three';
import { latticeFor, NX, NY } from './lattice';
import type { VehicleSpec } from './spec';
import { MAX_DENTS } from './vehicle';

/** Texture layout: one row per car. First NODE_TEXELS hold node positions, then state, then dents. */
export const NODE_TEXELS = 216;
export const ROW = 256;
export const MAX_VEHICLES = 64;
export const STATE = NODE_TEXELS;
export const DENTS = NODE_TEXELS + 4;
if (DENTS + MAX_DENTS * 2 > ROW) throw new Error('vehicle texture row is too short');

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

const vertexHead = /* glsl */ `
attribute vec3 aLatt;
attribute float aPart;
attribute float aSlot;
attribute vec3 aColor;
uniform highp sampler2D uNodes;
uniform highp sampler2D uRest;
uniform float uNz;
varying vec3 vRest;
varying vec3 vRestN;
varying vec3 vPaint;
varying vec4 vLamps;   // brake, left blinker, right blinker, headlights
varying vec4 vHurt;    // cracked bits, broken bits, local crumple, dent
varying float vPart;
varying float vDead;    // smashed lamps, bits

vec3 hhNode(float i, float j, float k) { return texelFetch(uNodes, ivec2(int(i + ${NX}.0 * (j + ${NY}.0 * k)), int(aSlot)), 0).xyz; }
vec3 hhRest(float i, float j, float k) { return texelFetch(uRest, ivec2(int(i + ${NX}.0 * (j + ${NY}.0 * k)), 0), 0).xyz; }
float hhHash(vec3 p) { p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float hhNoise(vec3 x) {
  vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f);
  return mix(mix(mix(hhHash(i), hhHash(i + vec3(1,0,0)), f.x), mix(hhHash(i + vec3(0,1,0)), hhHash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hhHash(i + vec3(0,0,1)), hhHash(i + vec3(1,0,1)), f.x), mix(hhHash(i + vec3(0,1,1)), hhHash(i + vec3(1,1,1)), f.x), f.y), f.z);
}

/** Moves a point of the pristine car to where the bent frame has carried it. */
void hhDeform(in vec3 p, in vec3 n, out vec3 P, out vec3 N) {
  vec3 c = clamp(floor(aLatt), vec3(0.), vec3(${NX - 2}.0, ${NY - 2}.0, uNz - 2.)), f = aLatt - c;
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
  float squash = clamp(1.05 - min(min(s.x, s.y), s.z), 0., 1.);
  float fold = hhNoise(p * vec3(5., 6., 9.)) + .5 * hhNoise(p * vec3(13., 12., 19.)) - .75;
  vec3 q = p + n * fold * squash * .2;
  float dentDepth = 0.;
  vec4 st = texelFetch(uNodes, ivec2(${STATE + 1}, int(aSlot)), 0);
  int count = int(st.z);
  for (int d = 0; d < ${MAX_DENTS}; d++) {
    if (d >= count) break;
    vec4 e0 = texelFetch(uNodes, ivec2(${DENTS} + d * 2, int(aSlot)), 0), e1 = texelFetch(uNodes, ivec2(${DENTS} + 1 + d * 2, int(aSlot)), 0);
    float r = distance(p, e0.xyz) / e0.w;
    if (r < 1.) { float h = 1. - r * r; h *= h; q += e1.xyz * h * (1. + .35 * fold); dentDepth += length(e1.xyz) * h; }
  }
  P = A + F * (q - B);
  N = normalize(transpose(inverse(F)) * n);
  // Folds catch the light.
  N = normalize(N + (vec3(hhNoise(p * 21.), hhNoise(p * 21. + 7.), hhNoise(p * 21. + 13.)) - .5) * min(1., squash * 1.8 + dentDepth * 3.));
  vHurt = vec4(st.x, st.y, squash, dentDepth);
}
`;

const vertexNormal = /* glsl */ `
vec3 hhP, hhN;
hhDeform(position, normal, hhP, hhN);
vec3 objectNormal = hhN;
vRest = position; vRestN = normal; vPaint = aColor; vPart = aPart;
vLamps = texelFetch(uNodes, ivec2(${STATE}, int(aSlot)), 0);
vDead = texelFetch(uNodes, ivec2(${STATE + 1}, int(aSlot)), 0).w;
`;

const fragmentHead = /* glsl */ `
varying vec3 vRest;
varying vec3 vRestN;
varying vec3 vPaint;
varying vec4 vLamps;
varying vec4 vHurt;
varying float vPart;
varying float vDead;    // smashed lamps, bits
uniform vec4 uCutA;   // cowl, roofFront, roofRear, deck
uniform vec4 uCutB;   // cowlY, height, deckY, beltY
uniform vec4 uCutC;   // noseY, tailY, half length, half width
uniform vec4 uAxle;   // front z, rear z, wheel radius, clearance
uniform vec2 uSide;   // b pillar z, side glass end z
float hhH(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float hhTop(float z) {
  if (z >= uCutA.x) return mix(uCutB.x, uCutC.x, pow(clamp((z - uCutA.x) / (uCutC.z - uCutA.x), 0., 1.), 1.6));
  if (z >= uCutA.y) return mix(uCutB.y, uCutB.x, (z - uCutA.y) / (uCutA.x - uCutA.y));
  if (z >= uCutA.z) return uCutB.y;
  if (z >= uCutA.w) return mix(uCutB.z, uCutB.y, (z - uCutA.w) / max(.01, uCutA.z - uCutA.w));
  return mix(uCutC.y, uCutB.z, (z + uCutC.z) / (uCutA.w + uCutC.z));
}
/** 0 none, 1 windshield, 2 rear, 4 left, 8 right. rim is the distance in metres to the pane's edge. */
float hhPane(vec3 p, vec3 n, out float rim) {
  rim = 0.;
  float w = uCutC.w * (1. - .27 * clamp((p.y - uCutB.w) / (uCutB.y - uCutB.w), 0., 1.));
  if (abs(n.x) > .72) {
    float r = min(min(p.y - uCutB.w - .035, hhTop(p.z) - .1 - p.y), min(uCutA.x - .1 - p.z, p.z - uSide.y));
    r = min(r, abs(p.z - uSide.x) - .045);
    rim = r;
    return r > 0. ? (p.x > 0. ? 4. : 8.) : 0.;
  }
  if (p.z < uCutA.x - .03 && p.z > uCutA.y + .02 && n.y > .1) {
    rim = min(min(uCutA.x - .05 - p.z, p.z - uCutA.y - .05), w - .085 - abs(p.x));
    return rim > 0. ? 1. : 0.;
  }
  if (p.z < uCutA.z - .02 && p.z > uCutA.w + .03) {
    rim = min(min(uCutA.z - .05 - p.z, p.z - uCutA.w - .05), w - .11 - abs(p.x));
    return rim > 0. ? 2. : 0.;
  }
  return 0.;
}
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
float hhLine(float d, float w) { float e = fwidth(d); return 1. - smoothstep(w, w + e + .001, abs(d)); }
`;

/** Decides, per pixel, what the shell is made of. */
const fragmentShell = /* glsl */ `
float hhRough = roughness, hhMetal = metalness, hhCoat = 1.;
vec3 hhGlow = vec3(0.);
{
  vec3 p = vRest; vec3 n = normalize(vRestN);
  float ax = abs(p.x), hl = uCutC.z, hw = uCutC.w;
  if (vPart > .5) {
    diffuseColor.rgb = vPart > 2.5 ? vec3(.035, .034, .036) : vec3(.012); hhRough = .85; hhMetal = 0.; hhCoat = 0.;
  } else {
    float wheel = min(distance(p.yz, vec2(uAxle.z, uAxle.x)), distance(p.yz, vec2(uAxle.z, uAxle.y)));
    if (ax > hw * .6 && wheel < uAxle.z * 1.17 && p.y < uCutB.w - .06) discard;
    float rim; float pane = hhPane(p, n, rim);
    if (pane > 0.) discard;
    if (!gl_FrontFacing) { diffuseColor.rgb = vec3(.03); hhRough = .9; hhMetal = 0.; hhCoat = 0.; }
    else {
      diffuseColor.rgb = vPaint; hhMetal = .25; hhRough = .38;
      float trim = 0.;
      trim = max(trim, step(p.y, uAxle.w + .085));                                   // sills
      trim = max(trim, step(rim, 0.) * step(-.022, rim) * step(.0001, -rim));          // window rubber
      trim = max(trim, step(wheel, uAxle.z * 1.23) * step(hw * .6, ax) * step(p.y, uCutB.w - .06));
      if (ax > hw * .3 && abs(n.x) > .6) {
        float inDoor = step(uAxle.w + .1, p.y);
        float gap = hhLine(p.z - (uCutA.x - .14), .003) + hhLine(p.z - uSide.x, .003);
        if (uSide.y < uSide.x - .3) gap += hhLine(p.z - max(uSide.y + .06, uAxle.y + uAxle.z * 1.2), .003) * step(p.y, uCutB.w + .3);
        gap += hhLine(p.y - uAxle.w - .13, .003) * step(uAxle.y + .4, p.z) * step(p.z, uCutA.x - .14);
        trim = max(trim, clamp(gap, 0., 1.) * inDoor);
        // Door handles
        vec2 h1 = abs(vec2(p.z - uSide.x - .14, p.y - uCutB.w + .11));
        if (h1.x < .085 && h1.y < .013) { diffuseColor.rgb *= .55; }
      }
      if (n.y > .5) {
        float hood = step(uCutA.x, p.z), trunk = step(p.z, uCutA.w);
        trim = max(trim, clamp(hhLine(ax - hw * .8, .003) * (hood + trunk) + hhLine(p.z - uCutA.x - .03, .012), 0., 1.));
      }
      float face = p.z > 0. ? hl - p.z : hl + p.z;
      float yl = p.z > 0. ? uCutC.x : uCutC.y;
      if (p.z > 0. && face < .34) {
        float lamp = step(.5 * hw, ax) * step(abs(p.y - (yl - .15) - (ax - .5 * hw) * .06), .062);
        float grille = step(ax, .46 * hw) * step(abs(p.y - (yl - .17)), .075) + step(ax, .62 * hw) * step(abs(p.y - uAxle.w - .16), .06);
        if (lamp > .5) {
          float ring = length(vec2(fract((ax - .5 * hw) * 7.) - .5, (p.y - yl + .15) * 7.));
          diffuseColor.rgb = mix(vec3(.75), vec3(.08), smoothstep(.2, .5, ring)); hhRough = .08; hhMetal = .6;
          hhGlow = vec3(1., .96, .88) * vLamps.w * (1. - smoothstep(.1, .45, ring)) * 5.;
          float blink = p.x > 0. ? vLamps.y : vLamps.z;
          if (ax > .82 * hw) { diffuseColor.rgb = vec3(.5, .17, .015); hhGlow = vec3(1., .36, .02) * blink * 7.; }
          if (hhBit(vDead, p.x > 0. ? 1. : 2.)) { hhGlow = vec3(0.); diffuseColor.rgb = mix(vec3(.02), vec3(.35), step(.8, hhH(floor(p.xy * 60.)))); hhRough = .5; hhCoat = 0.; }
        } else if (grille > .5) {
          diffuseColor.rgb = vec3(.012 + .05 * step(.6, fract(p.y * 36.))); hhRough = .45; hhMetal = .4; hhCoat = 0.;
        }
      }
      if (p.z < 0. && face < .34) {
        float lamp = step(.55 * hw, ax) * step(abs(p.y - (yl - .17)), .075);
        if (lamp > .5) {
          float blink = p.x > 0. ? vLamps.y : vLamps.z;
          diffuseColor.rgb = vec3(.32, .006, .008); hhRough = .1; hhMetal = 0.;
          hhGlow = vec3(1., .02, .015) * (.25 * vLamps.w + vLamps.x * 6.);
          if (ax > .84 * hw) { diffuseColor.rgb = vec3(.55, .2, .02); hhGlow = vec3(1., .36, .02) * blink * 7.; }
          if (hhBit(vDead, p.x > 0. ? 4. : 8.)) { hhGlow = vec3(0.); diffuseColor.rgb = mix(vec3(.02), diffuseColor.rgb, step(.7, hhH(floor(p.xy * 50.)))); hhRough = .5; hhCoat = 0.; }
        }
        if (ax < .17 && abs(p.y - (yl - .3)) < .06) { diffuseColor.rgb = vec3(.75, .77, .8); hhRough = .5; hhCoat = 0.; }
      }
      if (trim > .5) { diffuseColor.rgb = vec3(.014); hhRough = .62; hhMetal = 0.; hhCoat = 0.; }
      // Bent paint flakes and scrapes down to primer and steel.
      float hurt = clamp(vHurt.z * 1.6 + vHurt.w * 2.5 - .12, 0., 1.);
      if (hurt > 0.) {
        float scr = hhH(floor(vec2(p.z * 160. + p.x * 40., p.y * 14.))) * .6 + hhH(floor(p.xz * 45. + p.y * 45.)) * .5;
        float bare = smoothstep(1.02 - hurt * .55, 1.06 - hurt * .5, scr);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.33, .33, .34), bare); hhMetal = mix(hhMetal, .85, bare);
        hhRough = mix(hhRough, .55, max(bare, hurt * .5)); hhCoat *= 1. - bare; hhGlow *= 1. - step(.45, hurt);
      }
    }
  }
}
`;

const fragmentGlass = /* glsl */ `
float hhRough = .03, hhMetal = 0., hhCoat = 1.;
vec3 hhGlow = vec3(0.);
{
  if (vPart > .5) discard;
  float rim; float pane = hhPane(vRest, normalize(vRestN), rim);
  if (pane < .5) discard;
  vec2 q = pane < 3. ? vRest.xz : vRest.zy;
  bool cracked = hhBit(vHurt.x, pane), broken = hhBit(vHurt.y, pane);
  if (broken && rim > .015 + .09 * hhH(floor(q * 22.)) * hhH(floor(q * 7.))) discard;
  diffuseColor = vec4(.012, .02, .018, pane < 1.5 ? .22 : .42);
  // Ceramic band around fixed glass.
  if (rim < .03) { diffuseColor = vec4(.006, .006, .006, .97); hhRough = .25; }
  if (cracked || broken) {
    float c = 1. - smoothstep(.0, .09, hhCrack(q * 26.)), big = 1. - smoothstep(.0, .035, hhCrack(q * 5.));
    float w = clamp(c * .55 + big, 0., 1.);
    diffuseColor = mix(diffuseColor, vec4(.8, .86, .85, .9), w * .75); hhRough = mix(hhRough, .5, w);
  }
}
`;

function patch(sh: WebGLProgramParametersWithUniforms, uniforms: Record<string, IUniform>, body: string): void {
  Object.assign(sh.uniforms, uniforms);
  sh.vertexShader = sh.vertexShader
    .replace('#include <common>', '#include <common>\n' + vertexHead)
    .replace('#include <beginnormal_vertex>', vertexNormal)
    .replace('#include <begin_vertex>', 'vec3 transformed = hhP;');
  sh.fragmentShader = sh.fragmentShader
    .replace('#include <common>', '#include <common>\n' + fragmentHead)
    .replace('#include <color_fragment>', body)
    .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = hhRough;')
    .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = hhMetal;')
    .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance += hhGlow;')
    .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\nmaterial.clearcoat *= hhCoat;');
}

export interface CarMaterials { shell: MeshPhysicalMaterial; glass: MeshPhysicalMaterial; depth: MeshDepthMaterial }

export function makeCarMaterials(s: VehicleSpec, nodes: DataTexture): CarMaterials {
  const u: Record<string, IUniform> = {
    uNodes: { value: nodes }, uRest: { value: restTexture(s) }, uNz: { value: latticeFor(s).nz },
    uCutA: { value: new Vector4(s.cowl, s.roofFront, s.roofRear, s.deck) },
    uCutB: { value: new Vector4(s.cowlY, s.height, s.deckY, s.beltY) },
    uCutC: { value: new Vector4(s.noseY, s.tailY, s.length / 2, s.width / 2) },
    uAxle: { value: new Vector4(s.frontAxle, s.rearAxle, s.wheelRadius, s.clearance) },
    uSide: { value: new Vector2(s.bPillar, s.sideGlassEnd) },
  };
  const shell = new MeshPhysicalMaterial({ side: DoubleSide, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1 });
  shell.onBeforeCompile = (sh) => patch(sh, u, fragmentShell);
  shell.customProgramCacheKey = () => 'hh-shell';
  const glass = new MeshPhysicalMaterial({
    transparent: true, depthWrite: false, side: DoubleSide, clearcoat: 1, clearcoatRoughness: 0, specularIntensity: 1,
  });
  glass.onBeforeCompile = (sh) => patch(sh, u, fragmentGlass);
  glass.customProgramCacheKey = () => 'hh-glass';
  const depth = new MeshDepthMaterial({ depthPacking: RGBADepthPacking, side: DoubleSide });
  depth.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, u);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\n' + vertexHead)
      .replace('#include <begin_vertex>', 'vec3 hhP, hhN; hhDeform(position, normal, hhP, hhN); vec3 transformed = hhP;');
  };
  return { shell, glass, depth };
}
