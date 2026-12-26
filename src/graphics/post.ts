import {
  ClampToEdgeWrapping, DepthTexture, HalfFloatType, Matrix4, LinearFilter, Mesh, NearestFilter, OrthographicCamera, PlaneGeometry, RedFormat, RGBAFormat, RGBFormat, Scene, ShaderMaterial,
  UnsignedByteType, UnsignedInt101111Type, UnsignedIntType, Vector2, WebGL3DRenderTarget, WebGLRenderTarget, type Camera, type IUniform, type PerspectiveCamera, type WebGLRenderer,
} from 'three';

import { AIR_UNIFORM, AIR_GLSL, inAir } from '../weather/air';
import { BEND, ROAD_BEND } from '../world/bend';
import { BRIDGE, RAIL_X } from '../world/road';
import { ENLARGE } from './enlarge';

const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';
/**
 * Reads the picture. A pixel that holds no real number, or one brighter than anything here can be (the sun is 900),
 * comes back black with w 0. Left alone it would eat its neighbours and grow into a black square with a white rim.
 */
const CLEAN = /* glsl */ `
  vec4 clean(sampler2D t, vec2 uv) { vec3 c = texture2D(t, uv).rgb; return all(lessThan(floatBitsToUint(c) & 0x7fffffffu, uvec3(floatBitsToUint(4000.)))) ? vec4(c, 1.) : vec4(0.); }`;
const DEPTH = /* glsl */ `
  uniform sampler2D tDepth; uniform vec2 uNearFar; uniform vec2 uTan;
  float eye(vec2 uv) { float z = texture2D(tDepth, uv).r * 2. - 1.; return 2. * uNearFar.x * uNearFar.y / (uNearFar.y + uNearFar.x - z * (uNearFar.y - uNearFar.x)); }
  vec3 viewPos(vec2 uv) { vec2 s = vec2(textureSize(tDepth, 0)); uv = (floor(uv * s) + .5) / s; float d = eye(uv); return vec3((uv * 2. - 1.) * uTan * d, -d); }
  float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }`;

/** How much brighter a camera films in the dark. */
const INFRARED = 2.2;
/**
 * The film: what a brightness and colour of the scene becomes on the screen. It takes so many steps that a small chip
 * spends more time on them than on the road, so they are worked out once, for `FILM` shades each of red, green and blue,
 * and looked up. Shades lie as the eye sees them: close together in the dark. Off by a tenth of a screen step on average.
 */
const FILM = 48, FAINT = .002, BRIGHT = 400;
const SHADES = `const float hhL0 = ${Math.log2(FAINT).toFixed(5)}, hhL1 = ${(Math.log2(BRIGHT + FAINT) - Math.log2(FAINT)).toFixed(5)}, hhN = ${FILM}.;`;

/** Draws the scene to a high-range picture, then finishes it: contact shading, glow, focus, film response. */
export class Post {
  /** Metres to the sharp plane. null leaves everything sharp. */
  focus: number | null = null;
  /** How soft things away from the sharp plane get, as a share of the picture height. */
  blur = 0.012;
  exposure = 1.7;
  ambientOcclusion = true;
  /** 1 for a picture without colour, as cameras see in the dark by their own lamp. */
  infrared = 0;
  /** Sunlight against that of a clear day. Without any, corners are shaded in bright places too. */
  sunny = 1;
  /** How wet the road is. From 0 up, things on it are seen again in it, unless the chip is weak. */
  wet = 0;
  private msaa = 4; private plain = false;
  private main!: WebGLRenderTarget; private ao: WebGLRenderTarget[] = []; private pool: WebGLRenderTarget[] = []; private glow: WebGLRenderTarget[] = [];
  private size = new Vector2();
  private quad = new Mesh(new PlaneGeometry(2, 2));
  private scene = new Scene();
  private cam: Camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private near = { value: new Vector2() }; private tan = { value: new Vector2() }; private depth: IUniform = { value: null };
  private mirror: ShaderMaterial; private smear: ShaderMaterial; private world = { value: new Matrix4() };
  private aoMat: ShaderMaterial; private aoBlur: ShaderMaterial; private down: ShaderMaterial; private up: ShaderMaterial; private out: ShaderMaterial;
  private film = new WebGL3DRenderTarget(FILM, FILM, FILM, { type: HalfFloatType, format: RGBAFormat, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false });
  private develop: ShaderMaterial; private developed = false;
  /** The finished picture before it is enlarged. */
  private print?: WebGLRenderTarget; private enlarge: ShaderMaterial; private enlarged = false;
  private frame = 0;

  constructor(private r: WebGLRenderer) {
    this.scene.add(this.quad); this.quad.frustumCulled = false;
    const shared = { tDepth: this.depth, uNearFar: this.near, uTan: this.tan };
    const mat = (fragmentShader: string, uniforms: Record<string, IUniform>, extra = {}) =>
      new ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false, ...extra });
    this.aoMat = mat(/* glsl */ `varying vec2 vUv; uniform vec2 uPx; ${DEPTH}
      void main() {
        vec2 at = vUv + uPx * .25;
        vec3 p = viewPos(at);
        if (-p.z > 180.) { gl_FragColor = vec4(1.); return; }
        vec3 l = viewPos(at - vec2(uPx.x, 0.)), r = viewPos(at + vec2(uPx.x, 0.)), b = viewPos(at - vec2(0., uPx.y)), t = viewPos(at + vec2(0., uPx.y));
        vec3 dx = abs(l.z - p.z) < abs(r.z - p.z) ? p - l : r - p, dy = abs(b.z - p.z) < abs(t.z - p.z) ? p - b : t - p;
        vec3 n = normalize(cross(dx, dy));
        float R = 1.1, a = ign(gl_FragCoord.xy) * 6.2831853, j = ign(gl_FragCoord.yx + 17.), sum = 0.;
        vec2 rad = min(vec2(.16), R / (-p.z * uTan) * .5);
        for (int i = 0; i < 14; i++) {
          float k = (float(i) + j) / 14., th = a + float(i) * 2.39996;
          vec3 v = viewPos(at + vec2(cos(th), sin(th)) * rad * (.08 + k * .92)) - p;
          float d = dot(v, v), f = max(0., 1. - d / (R * R));
          sum += f * max(0., (dot(v, n) - .012 - .0012 * -p.z) / sqrt(d + 1e-4));
        }
        float ao = clamp(1. - sum / 14. * 2.6, 0., 1.);
        gl_FragColor = vec4(mix(ao, 1., smoothstep(120., 180., -p.z)));
      }`, { ...shared, uPx: { value: new Vector2() } });
    this.aoBlur = mat(/* glsl */ `varying vec2 vUv; uniform sampler2D tAo; uniform vec2 uDir; ${DEPTH}
      void main() {
        float z = eye(vUv), s = 0., w = 0.;
        for (int i = -3; i <= 3; i++) {
          vec2 q = vUv + uDir * float(i);
          float k = exp(-float(i * i) * .12) * max(0., 1. - abs(eye(q) - z) / (.04 * z + .1)) + 1e-4;
          s += texture2D(tAo, q).r * k; w += k;
        }
        gl_FragColor = vec4(s / w);
      }`, { ...shared, tAo: { value: null }, uDir: { value: new Vector2() } });
    // What stands on a wet road, mirrored in it. The road leaves how much it mirrors in the alpha of the picture (1 is nothing),
    // and has already mirrored plain sky; this is the difference.
    this.mirror = mat(/* glsl */ `varying vec2 vUv; uniform sampler2D tMap; uniform mat4 uToWorld; ${BEND} ${AIR_GLSL} ${CLEAN} ${DEPTH}
      void main() {
        gl_FragColor = vec4(0.);
        float shine = 1. - texture2D(tMap, vUv).a;
        if (!(shine > .03 && shine <= 1.)) return;
        vec3 p = viewPos(vUv); if (-p.z > 150.) return;
        vec3 w = (uToWorld * vec4(p, 1.)).xyz; float z = w.z; w -= hhBend(z);
        // Only roads: leaves, too, are half there at their edges.
        if (abs(w.x) > ${(RAIL_X + 1).toFixed(2)} || abs(w.y) > .1 && abs(w.y - ${BRIDGE.deck.toFixed(2)}) > .1) return;
        float rise = (hhBend(z + 1.).y - hhBend(z - 1.).y) * .5;
        vec3 n = normalize(vec3(0., 1., -rise) * mat3(uToWorld)), v = normalize(p); float c = clamp(-dot(v, n), 0., 1.), fr = 1. - c;
        fr = .02 + .98 * fr * fr * fr * fr * fr;
        float j = ign(gl_FragCoord.xy); vec3 r = normalize(reflect(v, n) + n * (j - .4) * .16 * (1. - shine));
        float t = .1 + .1 * j, was = 0.; vec2 uv; bool hit = false;
        for (int i = 0; i < 22; i++) {
          vec3 q = p + n * .02 + r * t; if (q.z > -.1) break;
          uv = q.xy / (-q.z * uTan) * .5 + .5; if (uv.x < 0. || uv.x > 1. || uv.y < 0. || uv.y > 1.) break;
          float in1 = -q.z - eye(uv);
          if (in1 > .02 && in1 < .35 + (t - was) * 1.3) { hit = true; break; }
          was = t; t *= 1.27;
        }
        if (!hit) return;
        for (int i = 0; i < 4; i++) { float m = (was + t) * .5; vec3 q = p + n * .02 + r * m; vec2 u = q.xy / (-q.z * uTan) * .5 + .5; if (-q.z > eye(u)) { t = m; uv = u; } else was = m; }
        vec2 e = min(uv, 1. - uv); float k = shine * fr * smoothstep(0., .06, min(e.x, e.y)) * smoothstep(34., 14., t) * smoothstep(150., 90., -p.z);
        gl_FragColor = vec4((min(clean(tMap, uv).rgb, 2.5) - vec3(${inAir('haze')}, hhAir[1], hhAir[2]) * 1.15) * k, 1.);
      }`, { ...shared, tMap: { value: null }, uToWorld: this.world, hhRoad: ROAD_BEND, hhAir: AIR_UNIFORM });
    // Ripples draw reflections out, up and down more than sideways.
    this.smear = mat(/* glsl */ `varying vec2 vUv; uniform sampler2D tMap; uniform vec2 uDir; ${DEPTH}
      void main() {
        float z = eye(vUv), w = 0.; vec3 s = vec3(0.);
        for (int i = -4; i <= 4; i++) { vec2 q = vUv + uDir * float(i); float k = exp(-float(i * i) * .11) * step(abs(eye(q) - z), .12 * z + .3) + 1e-4; s += texture2D(tMap, q).rgb * k; w += k; }
        gl_FragColor = vec4(s / w, 1.);
      }`, { ...shared, tMap: { value: null }, uDir: { value: new Vector2() } });
    this.down = mat(/* glsl */ `varying vec2 vUv; uniform sampler2D tMap; uniform vec2 uPx; uniform float uFirst; ${CLEAN}
      vec3 s(vec2 o) { vec3 c = clean(tMap, vUv + o * uPx).rgb; return uFirst > .5 ? c / (1. + max(c.r, max(c.g, c.b)) * .12) : c; }
      void main() {
        vec3 c = s(vec2(0.)) * .125 + (s(vec2(-1., -1.)) + s(vec2(1., -1.)) + s(vec2(-1., 1.)) + s(vec2(1., 1.))) * .125
          + (s(vec2(-2., 0.)) + s(vec2(2., 0.)) + s(vec2(0., -2.)) + s(vec2(0., 2.))) * .0625 + (s(vec2(-2., -2.)) + s(vec2(2., -2.)) + s(vec2(-2., 2.)) + s(vec2(2., 2.))) * .03125;
        gl_FragColor = vec4(max(c, 0.), 1.);
      }`, { tMap: { value: null }, uPx: { value: new Vector2() }, uFirst: { value: 0 } });
    this.up = mat(/* glsl */ `varying vec2 vUv; uniform sampler2D tMap, tBase; uniform vec2 uPx;
      vec3 s(float x, float y) { return texture2D(tMap, vUv + vec2(x, y) * uPx).rgb; }
      void main() {
        vec3 c = s(0., 0.) * 4. + (s(-1., 0.) + s(1., 0.) + s(0., -1.) + s(0., 1.)) * 2. + s(-1., -1.) + s(1., -1.) + s(-1., 1.) + s(1., 1.);
        gl_FragColor = vec4(mix(texture2D(tBase, vUv).rgb, c / 16., .55), 1.);
      }`, { tMap: { value: null }, tBase: { value: null }, uPx: { value: new Vector2() } });
    this.out = mat(/* glsl */ `varying vec2 vUv; uniform sampler2D tMap, tAo, tGlow, tPool; uniform vec2 uPx, uFocus; uniform float uSeed, uAspect, uSunny, uPool, uGrain, uInfra; ${CLEAN} ${DEPTH}
      uniform highp sampler3D tFilm; uniform float uExposure; ${SHADES}
      vec3 lit(vec2 uv) {
        vec3 c = clean(tMap, uv).rgb;
        float l = dot(c, vec3(.2, .7, .1));
        // Shade in corners belongs to skylight; surfaces in full sun keep most of their light.
        return c * mix(1., texture2D(tAo, uv).r, 1. - .55 * uSunny * smoothstep(.25, 1.1, l));
      }
      void main() {
        vec3 c = lit(vUv);
        if (uFocus.y > 0.) {
          float d = eye(vUv), coc = uFocus.y * clamp(abs(d - uFocus.x) / d, 0., 1.), a = ign(gl_FragCoord.xy) * 6.28, w = 1.;
          float reach = max(coc, uFocus.y * .5);
          for (int i = 0; i < TAPS; i++) {
            float k = sqrt((float(i) + .5) / float(TAPS)), th = a + float(i) * 2.39996;
            vec2 q = vUv + vec2(cos(th) / uAspect, sin(th)) * k * reach;
            float e = eye(q), ce = uFocus.y * clamp(abs(e - uFocus.x) / e, 0., 1.);
            float take = smoothstep(0., .0015, (e > d ? min(coc, ce) : ce) - k * reach + .0008);
            c += min(lit(q), 6.) * take; w += take;
          }
          c /= w;
        } else {
          // A touch of the sharpening every camera does.
          vec4 n = clean(tMap, vUv + vec2(uPx.x, 0.)) + clean(tMap, vUv - vec2(uPx.x, 0.)) + clean(tMap, vUv + vec2(0., uPx.y)) + clean(tMap, vUv - vec2(0., uPx.y)), raw = clean(tMap, vUv);
          n.rgb /= max(n.w, 1.);
          if (raw.w < .5) c = raw.rgb = n.rgb; // patched from the pixels around it
          if (n.w < .5) n = raw;
          vec3 edge = raw.rgb / (1. + raw.rgb) - n.rgb / (1. + n.rgb);
          // More of it before the picture is enlarged, which softens it again.
          float crisp = mix(1.8, 1., uGrain); c = max(c * (1. + clamp(edge * .9 * crisp, -.12 * crisp, .12 * crisp)), 0.);
        }
        if (uPool > 0.) c = max(c * .12, c + texture2D(tPool, vUv).rgb);
        c = mix(c, texture2D(tGlow, vUv).rgb, .055);
        vec2 q = (vUv - .5) * vec2(uAspect, 1.) / uAspect;
        float fall = 1. + dot(q, q) * .9; c *= uExposure / (fall * fall); // lens falloff
        c = texture(tFilm, ((log2(clamp(c, 0., ${BRIGHT}.) + ${FAINT}) - hhL0) / hhL1 * (hhN - 1.) + .5) / hhN).rgb;
        if (uInfra > 0.) { float l = dot(c, vec3(.35, .5, .15)); c = mix(c, vec3(.93, 1., .95) * l, uInfra); }
        // A picture that is enlarged gets its grain afterwards, as fine as the screen. Until then a trace of it hides the steps of 8 bits.
        float g = ign(gl_FragCoord.xy + uSeed * 5.588) - .5;
        gl_FragColor = vec4(c + g * mix(vec3(.004), .012 + .008 * (1. - c), uGrain), 1.);
      }`, {
      ...shared, tMap: { value: null }, tAo: { value: null }, tGlow: { value: null }, uPx: { value: new Vector2() }, uFocus: { value: new Vector2() },
      uSeed: { value: 0 }, uGrain: { value: 1 }, uSunny: { value: 1 }, uInfra: { value: 0 }, uPool: { value: 0 }, tPool: { value: null }, uAspect: { value: 1 }, uExposure: { value: 1 }, tFilm: { value: this.film.texture },
    }, { defines: { TAPS: 28 } });
    this.enlarge = mat(ENLARGE, { tMap: { value: null }, uSize: { value: new Vector2() }, uSeed: { value: 0 } });
    this.film.texture.wrapS = this.film.texture.wrapT = ClampToEdgeWrapping;
    this.develop = mat(/* glsl */ `varying vec2 vUv; uniform float uBlue; ${SHADES}
      #include <tonemapping_pars_fragment>
      vec3 look(vec3 c) {
        c = AgXToneMapping(c);
        float l = dot(c, vec3(.2126, .7152, .0722));
        c = pow(max(c, 0.), vec3(1.34));                     // contrast
        return max(mix(vec3(l * .98), c * 1.10, 1.24), 0.);  // colour
      }
      void main() {
        vec3 c = look(exp2(vec3(floor(gl_FragCoord.xy), uBlue) / (hhN - 1.) * hhL1 + hhL0) - ${FAINT});
        gl_FragColor = vec4(mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-5)), vec3(1. / 2.4)) - .055, step(.0031308, c)), 1.);
      }`, { uBlue: { value: 0 }, toneMappingExposure: { value: 1 } });
  }

  /** Edge smoothing: samples per pixel. */
  get samples(): number { return this.msaa; }
  set samples(n: number) { if (n === this.msaa) return; this.msaa = n; if (!this.size.x) return; this.main.samples = n; this.main.dispose(); }
  /** For weak chips: half the memory traffic per pixel, a coarser glow and fewer looks around for soft focus. */
  get simple(): boolean { return this.plain; }
  set simple(on: boolean) {
    if (on === this.plain) return;
    this.plain = on;
    this.out.defines.TAPS = on ? 12 : 28; this.out.needsUpdate = true;
    this.allocate();
  }
  /** What the scene is drawn to. */
  get target(): WebGLRenderTarget { return this.main; }
  /** The size drawn at, in real pixels. */
  get drawn(): { w: number; h: number } { return { w: this.size.x, h: this.size.y }; }

  /** Size to draw at, in real pixels, and that of the canvas. A smaller picture is enlarged along its edges, see `enlarge.ts`. */
  resize(w: number, h: number, canvas = w): void {
    w = Math.max(16, Math.round(w)); h = Math.max(16, Math.round(h));
    this.enlarged = canvas > w * 1.03;
    if (this.size.x === w && this.size.y === h) return;
    this.size.set(w, h);
    this.allocate();
  }

  private allocate(): void {
    const { x: w, y: h } = this.size;
    if (!w) return;
    for (const t of [this.main, ...this.ao, ...this.pool, ...this.glow, this.print]) { t?.depthTexture?.dispose(); t?.dispose(); }
    const light = this.plain ? { type: UnsignedInt101111Type, format: RGBFormat } as const : { type: HalfFloatType, format: RGBAFormat } as const;
    const depthTexture = new DepthTexture(w, h, UnsignedIntType);
    depthTexture.minFilter = depthTexture.magFilter = NearestFilter;
    this.main = new WebGLRenderTarget(w, h, { ...light, samples: this.msaa, depthTexture, minFilter: LinearFilter, magFilter: LinearFilter });
    this.print = new WebGLRenderTarget(w, h, { type: UnsignedByteType, format: RGBAFormat, depthBuffer: false, minFilter: NearestFilter, magFilter: NearestFilter });
    const half = () => new WebGLRenderTarget(w >> 1, h >> 1, { type: UnsignedByteType, format: RedFormat, depthBuffer: false });
    this.ao = [half(), half()];
    // The card gives these memory only once they are drawn to.
    const soft = () => new WebGLRenderTarget(w >> 1, h >> 1, { type: HalfFloatType, format: RGBAFormat, depthBuffer: false });
    this.pool = this.plain ? [] : [soft(), soft()];
    this.glow = [];
    for (let i = this.plain ? 2 : 1; i <= (this.plain ? 5 : 6); i++) for (let k = 0; k < 2; k++) this.glow.push(new WebGLRenderTarget(Math.max(1, w >> i), Math.max(1, h >> i), { ...light, depthBuffer: false }));
  }

  private pass(m: ShaderMaterial, to: WebGLRenderTarget | null, layer = 0): void {
    this.quad.material = m;
    this.r.setRenderTarget(to, layer);
    this.r.render(this.scene, this.cam);
  }

  render(scene: Scene, camera: PerspectiveCamera): void {
    const r = this.r, { x: w, y: h } = this.size, auto = r.info.autoReset;
    r.info.autoReset = false; r.info.reset();
    const pools = this.wet > 0 && !this.plain;
    // Merging the depths of all samples is slow on Windows, so only when one of the effects below reads them.
    this.main.resolveDepthBuffer = this.ambientOcclusion || pools || this.focus !== null;
    r.setRenderTarget(this.main);
    r.render(scene, camera);
    this.depth.value = this.main.depthTexture;
    this.near.value.set(camera.near, camera.far);
    const t = 1 / camera.projectionMatrix.elements[5];
    this.tan.value.set(1 / camera.projectionMatrix.elements[0], t);
    if (this.ambientOcclusion) {
      this.aoMat.uniforms.uPx.value.set(1 / w, 1 / h);
      this.pass(this.aoMat, this.ao[0]);
      const u = this.aoBlur.uniforms;
      u.tAo.value = this.ao[0].texture; u.uDir.value.set(2 / w, 0); this.pass(this.aoBlur, this.ao[1]);
      u.tAo.value = this.ao[1].texture; u.uDir.value.set(0, 2 / h); this.pass(this.aoBlur, this.ao[0]);
    } else { r.setRenderTarget(this.ao[0]); r.setClearColor(0xffffff, 1); r.clear(); }
    if (pools) {
      const m = this.smear.uniforms;
      this.world.value.copy(camera.matrixWorld); this.mirror.uniforms.tMap.value = this.main.texture; this.pass(this.mirror, this.pool[0]);
      m.tMap.value = this.pool[0].texture; m.uDir.value.set(0, 1.5 / h); this.pass(this.smear, this.pool[1]);
      m.tMap.value = this.pool[1].texture; m.uDir.value.set(0.7 / w, 2.4 / h); this.pass(this.smear, this.pool[0]);
    }
    const d = this.down.uniforms, levels = this.glow.length / 2, down = (i: number) => this.glow[i * 2], up = (i: number) => this.glow[i * 2 + 1];
    for (let i = 0; i < levels; i++) {
      const from = i ? down(i - 1) : this.main;
      const wide = !i && this.plain ? 2 : 1; // the first step skips a size
      d.tMap.value = from.texture; d.uPx.value.set(wide / from.width, wide / from.height); d.uFirst.value = i ? 0 : 1;
      this.pass(this.down, down(i));
    }
    const u = this.up.uniforms;
    for (let i = levels - 2; i >= 0; i--) {
      const from = i === levels - 2 ? down(i + 1) : up(i + 1);
      u.tMap.value = from.texture; u.tBase.value = down(i).texture; u.uPx.value.set(1 / from.width, 1 / from.height);
      this.pass(this.up, up(i));
    }
    if (!this.developed) {
      this.developed = true;
      for (let i = 0; i < FILM; i++) { this.develop.uniforms.uBlue.value = i; this.pass(this.develop, this.film, i); }
    }
    const o = this.out.uniforms;
    o.tMap.value = this.main.texture; o.tAo.value = this.ao[0].texture; o.tGlow.value = up(0).texture; o.uPx.value.set(1 / w, 1 / h);
    o.uSunny.value = this.sunny; o.uPool.value = pools ? 1 : 0; o.tPool.value = pools ? this.pool[0].texture : null;
    o.uFocus.value.set(this.focus ?? 0, this.focus === null ? 0 : this.blur);
    o.uSeed.value = this.frame++ % 64; o.uAspect.value = w / h; o.uInfra.value = this.infrared; o.uExposure.value = this.exposure * (1 + INFRARED * this.infrared);
    o.uGrain.value = this.enlarged ? 0 : 1;
    this.pass(this.out, this.enlarged ? this.print! : null);
    if (this.enlarged) {
      const e = this.enlarge.uniforms;
      e.tMap.value = this.print!.texture; e.uSize.value.set(w, h); e.uSeed.value = o.uSeed.value;
      this.pass(this.enlarge, null);
    }
    r.info.autoReset = auto;
  }
}
