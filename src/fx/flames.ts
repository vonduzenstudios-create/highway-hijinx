import {
  CustomBlending, DataTexture, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, LinearFilter, LinearMipmapLinearFilter, Mesh, NoColorSpace, OneFactor,
  OneMinusSrcAlphaFactor, PlaneGeometry, ShaderMaterial, TextureLoader, type IUniform, type Scene, type Texture,
} from 'three';
import { quality } from '../graphics/quality';
import { BEND, ROAD_BEND } from '../world/bend';
import picture from './fire.webp?url';
import { send } from './upload';

/** The picture `scripts/bake-fire.py` makes: moments across and down, how wide one is for its height, moments a second. */
const COLS = 8, ROWS = 6, SHAPE = 128 / 224, RATE = 26;
/** How much taller the picture is than the flame in it. */
const TALL = 1.5;

const dark = new DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1); dark.needsUpdate = true;
/** Shared by everything that burns. */
const U: Record<'hhRoad' | 'uFire' | 'uTime', IUniform> = { hhRoad: ROAD_BEND, uFire: { value: dark }, uTime: { value: 0 } };

/** Fetches the picture. Until it is there, nothing glows. */
export async function kindle(): Promise<void> {
  if (U.uFire.value !== dark) return;
  const t: Texture = await new TextureLoader().loadAsync(picture);
  t.colorSpace = NoColorSpace; t.flipY = false; t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter; t.needsUpdate = true;
  U.uFire.value = t;
}
/** Game time, so that fire slows down with everything else and burns the same again in a replay. */
export const fireClock = (time: number): void => { U.uTime.value = time % 600; };

const vertex = /* glsl */ `
#ifdef SINGLE
#define iA vec4(position, .3)
#define iB vec4(0., 0., .37, 1.)
#define iC vec2(1., 0.)
#else
attribute vec4 iA, iB; attribute vec2 iC;
#endif
uniform float uTime; varying vec2 vQ; varying vec3 vCell; varying float vGlow;
void main() {
  #ifdef SINGLE
  vec3 at = (modelMatrix * vec4(iA.xyz, 1.)).xyz;
  #else
  vec3 at = iA.xyz;
  #endif
  float h = iA.w, side = uv.x - .5, y = uv.y;
  // Upright, bent over by the wind: more so the higher up.
  vec3 foot = (viewMatrix * vec4(at + hhBend(at.z), 1.)).xyz;
  vec3 up = (viewMatrix * vec4(iB.x, h, iB.y, 0.)).xyz, top = (viewMatrix * vec4(0., h, 0., 0.)).xyz;
  vec3 rise = mix(top, up, y) * y;
  vec2 way = mix(top, up, .6).xy; float l = length(way); way = l > .02 * h ? way / l : vec2(0., 1.);
  // From above a flame is as wide as ever but looks shorter. Never quite flat, for it has depth.
  vec3 p = foot + rise + vec3(way * y * max(0., .5 * h - l), 0.);
  p.xy += vec2(way.y, -way.x) * side * h * ${SHAPE.toFixed(4)} * iC.x;
  // Nearer to the eye without looking any different, so that it licks round what it burns on.
  float far = max(.01, -foot.z); p *= max(.2, 1. - iC.y / far);
  float t = fract(uTime * ${(RATE / (COLS * ROWS)).toFixed(5)} + iB.z * 7.31) * ${COLS * ROWS}.;
  vQ = vec2(fract(iB.z * 57.7) > .5 ? uv.x : 1. - uv.x, 1. - y); vCell = vec3(floor(t), mod(floor(t) + 1., ${COLS * ROWS}.), fract(t));
  vGlow = iB.w * smoothstep(.25, .9, far);
  gl_Position = projectionMatrix * vec4(p, 1.);
}`;
const fragment = /* glsl */ `
uniform sampler2D uFire; varying vec2 vQ; varying vec3 vCell; varying float vGlow;
vec3 hhMoment(float n) { return texture2D(uFire, (vec2(mod(n, ${COLS}.), floor(n / ${COLS}.)) + clamp(vQ, .004, .996)) / vec2(${COLS}., ${ROWS}.)).rgb; }
void main() {
  // The flat cell numbers come in rounded, or a pixel on the seam would read a neighbour.
  vec3 c = mix(hhMoment(floor(vCell.x + .5)), hhMoment(floor(vCell.y + .5)), vCell.z);
  c *= c;
  float foot = smoothstep(0., .13, 1. - vQ.y), hot = max(c.r, max(c.g, c.b));
  // Soot shines orange where it is thin and hides what is behind it where it is thick.
  vec3 glow = c * vec3(1., .8, .62) * mix(vec3(1.15, .55, .3), vec3(1.05), smoothstep(.12, .75, hot));
  float a = min(1., hot * 1.5) * foot * min(1., vGlow);
  gl_FragColor = vec4(glow * 5.2 * foot * vGlow, a * .6);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;
const material = (defines: Record<string, string> = {}) => new ShaderMaterial({
  uniforms: U, vertexShader: BEND + vertex, fragmentShader: fragment, defines, transparent: true, depthWrite: false,
  blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, premultipliedAlpha: true,
});

let wick: ShaderMaterial | null = null;
/** One small flame that belongs to a model: every corner of the shape sits where it burns, the shader spreads them out. */
export const wickMaterial = (): ShaderMaterial => (wick ??= material({ SINGLE: '' }));

/** How many of the flames to draw at this graphics level. Those that are left grow a little. */
export const share = (): number => (quality.level === 'low' ? 0.45 : quality.level === 'medium' ? 0.75 : 1);

/** Any number of flames, all drawn at once. Fill it anew each frame: `begin`, `add`, `end`. */
export class Flames {
  readonly mesh: Mesh;
  count = 0;
  private a: InstancedBufferAttribute; private b: InstancedBufferAttribute; private c: InstancedBufferAttribute;

  constructor(scene: Scene, readonly cap: number) {
    const g = new InstancedBufferGeometry(), q = new PlaneGeometry(1, 1), attr = (n: number) => { const a = new InstancedBufferAttribute(new Float32Array(cap * n), n); a.setUsage(DynamicDrawUsage); return a; };
    g.setIndex(q.index); g.setAttribute('position', q.attributes.position); g.setAttribute('uv', q.attributes.uv);
    g.setAttribute('iA', (this.a = attr(4))); g.setAttribute('iB', (this.b = attr(4))); g.setAttribute('iC', (this.c = attr(2)));
    g.instanceCount = 0;
    this.mesh = new Mesh(g, material());
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 13; this.mesh.visible = false;
    scene.add(this.mesh);
  }

  begin(): void { this.count = 0; }

  /**
   * A flame that stands at a point and is about `height` tall. `seed` 0..1 sets which moment it shows. `leanX`, `leanZ`
   * are how far the wind carries its tip, metres. `wide` 1 is as filmed. `near` brings it toward the eye, metres.
   */
  add(x: number, y: number, z: number, height: number, seed: number, glow: number, leanX = 0, leanZ = 0, wide = 1, near = 0): void {
    if (this.count >= this.cap || glow <= 0.01 || height <= 0.01) return;
    const i = this.count++;
    this.a.setXYZW(i, x, y, z, height * TALL); this.b.setXYZW(i, leanX, leanZ, seed, glow); this.c.setXY(i, wide, near);
  }

  end(): void {
    (this.mesh.geometry as InstancedBufferGeometry).instanceCount = this.count;
    this.mesh.visible = this.count > 0;
    for (const a of [this.a, this.b, this.c]) send(a, 0, this.count);
  }
}
