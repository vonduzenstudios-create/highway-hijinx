import {
  DepthTexture, HalfFloatType, LinearFilter, Mesh, NearestFilter, OrthographicCamera, PlaneGeometry, RedFormat, RGBAFormat, RGBFormat, Scene, ShaderMaterial,
  UnsignedByteType, UnsignedInt101111Type, UnsignedIntType, Vector2, WebGLRenderTarget, type Camera, type IUniform, type PerspectiveCamera, type WebGLRenderer,
} from 'three';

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

/** Draws the scene to a high-range picture, then finishes it: contact shading, glow, focus, film response. */
export class Post {
  /** Metres to the sharp plane. null leaves everything sharp. */
  focus: number | null = null;
  /** How soft things away from the sharp plane get, as a share of the picture height. */
  blur = 0.012;
  exposure = 1.7;
  ambientOcclusion = true;
  private msaa = 4; private plain = false;
  private main!: WebGLRenderTarget; private ao: WebGLRenderTarget[] = []; private glow: WebGLRenderTarget[] = [];
  private size = new Vector2();
  private quad = new Mesh(new PlaneGeometry(2, 2));
  private scene = new Scene();
  private cam: Camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private near = { value: new Vector2() }; private tan = { value: new Vector2() }; private depth: IUniform = { value: null };
  private aoMat: ShaderMaterial; private aoBlur: ShaderMaterial; private down: ShaderMaterial; private up: ShaderMaterial; private out: ShaderMaterial;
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
    this.out = mat(/* glsl */ `varying vec2 vUv; uniform sampler2D tMap, tAo, tGlow; uniform vec2 uPx, uFocus; uniform float uSeed, uAspect; ${CLEAN} ${DEPTH}
      #include <tonemapping_pars_fragment>
      vec3 lit(vec2 uv) {
        vec3 c = clean(tMap, uv).rgb;
        float l = dot(c, vec3(.2, .7, .1));
        // Shade in corners belongs to skylight; surfaces in full sun keep most of their light.
        return c * mix(1., texture2D(tAo, uv).r, 1. - .55 * smoothstep(.25, 1.1, l));
      }
      vec3 look(vec3 c) {
        c = AgXToneMapping(c);
        float l = dot(c, vec3(.2126, .7152, .0722));
        c = pow(max(c, 0.), vec3(1.34));                     // contrast
        return max(mix(vec3(l * .98), c * 1.10, 1.24), 0.);  // colour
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
          c = max(c * (1. + clamp(edge * .9, -.12, .12)), 0.);
        }
        c = mix(c, texture2D(tGlow, vUv).rgb, .055);
        vec2 q = (vUv - .5) * vec2(uAspect, 1.) / uAspect;
        c *= 1. / pow(1. + dot(q, q) * .9, 2.);               // lens falloff
        c = look(c);
        c = mix(c * 12.92, 1.055 * pow(max(c, vec3(1e-5)), vec3(1. / 2.4)) - .055, step(.0031308, c));
        float g = ign(gl_FragCoord.xy + uSeed * 5.588) - .5;
        gl_FragColor = vec4(c + g * (.012 + .008 * (1. - c)), 1.);
      }`, {
      ...shared, tMap: { value: null }, tAo: { value: null }, tGlow: { value: null }, uPx: { value: new Vector2() }, uFocus: { value: new Vector2() },
      uSeed: { value: 0 }, uAspect: { value: 1 }, toneMappingExposure: { value: 1 },
    }, { defines: { TAPS: 28 } });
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
  /** The size drawn at, in real pixels. */
  get drawn(): { w: number; h: number } { return { w: this.size.x, h: this.size.y }; }

  /** Size in real pixels. */
  resize(w: number, h: number): void {
    w = Math.max(16, Math.round(w)); h = Math.max(16, Math.round(h));
    if (this.size.x === w && this.size.y === h) return;
    this.size.set(w, h);
    this.allocate();
  }

  private allocate(): void {
    const { x: w, y: h } = this.size;
    if (!w) return;
    for (const t of [this.main, ...this.ao, ...this.glow]) { t?.depthTexture?.dispose(); t?.dispose(); }
    const light = this.plain ? { type: UnsignedInt101111Type, format: RGBFormat } as const : { type: HalfFloatType, format: RGBAFormat } as const;
    const depthTexture = new DepthTexture(w, h, UnsignedIntType);
    depthTexture.minFilter = depthTexture.magFilter = NearestFilter;
    this.main = new WebGLRenderTarget(w, h, { ...light, samples: this.msaa, depthTexture, minFilter: LinearFilter, magFilter: LinearFilter });
    const half = () => new WebGLRenderTarget(w >> 1, h >> 1, { type: UnsignedByteType, format: RedFormat, depthBuffer: false });
    this.ao = [half(), half()];
    this.glow = [];
    for (let i = this.plain ? 2 : 1; i <= (this.plain ? 5 : 6); i++) for (let k = 0; k < 2; k++) this.glow.push(new WebGLRenderTarget(Math.max(1, w >> i), Math.max(1, h >> i), { ...light, depthBuffer: false }));
  }

  private pass(m: ShaderMaterial, to: WebGLRenderTarget | null): void {
    this.quad.material = m;
    this.r.setRenderTarget(to);
    this.r.render(this.scene, this.cam);
  }

  render(scene: Scene, camera: PerspectiveCamera): void {
    const r = this.r, { x: w, y: h } = this.size, auto = r.info.autoReset;
    r.info.autoReset = false; r.info.reset();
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
    const o = this.out.uniforms;
    o.tMap.value = this.main.texture; o.tAo.value = this.ao[0].texture; o.tGlow.value = up(0).texture; o.uPx.value.set(1 / w, 1 / h);
    o.uFocus.value.set(this.focus ?? 0, this.focus === null ? 0 : this.blur);
    o.uSeed.value = this.frame++ % 64; o.uAspect.value = w / h; o.toneMappingExposure.value = this.exposure;
    this.pass(this.out, null);
    r.info.autoReset = auto;
  }
}
