import {
  BatchedMesh, BoxGeometry, ClampToEdgeWrapping, Color, DoubleSide, FogExp2, FrontSide, Group, InstancedMesh, LinearFilter, Mesh, MeshBasicMaterial,
  NoToneMapping, PCFShadowMap, PMREMGenerator, PerspectiveCamera, Scene, Texture, Vector3, WebGLRenderer, type InstancedBufferGeometry, type Light, type Object3D,
  type ShaderMaterial, type WebGLRenderTarget,
} from 'three';
import { SunLight } from 'three/addons/lights/SunLight.js';
import { patchChunks } from './chunks';
import { Post } from './post';
import { CardClock } from './cardClock';
import { AIR, air } from '../weather/air';
import { Lamps } from '../weather/lamps';
import { CLEAR, lookOf, type Look } from '../weather/looks';
import type { Weather } from '../core/weather';
import type { Vehicle } from '../vehicles/vehicle';
import { levelFor, LEVELS, quality, type Level } from './quality';
import { simplify } from './simple';
import { makeSky, SUN } from './sky';
import { heading, lookFrom, lookStraight } from '../world/bend';
import { loadTexture, setSlant } from './surfaces';

export { SUN };

export interface GraphicsOptions {
  pixelRatio?: number;
  shadowSize?: number;
  /** Lowers the drawing resolution when frames come too slowly. Off for scripts that step the clock. */
  adaptive?: boolean;
  /** How beautiful and how costly. Left out, the graphics card decides. */
  level?: Level;
}

/** Pixels along one side of the picture that lights things from all round. */
const SURROUNDINGS = 512;

/** Most things share one material for their shadows, and it needs another shader for each of these kinds. */
function shades(): Group {
  const out = new Group(), box = new BoxGeometry(), n = box.attributes.position.count;
  for (const map of [null, new Texture()]) for (const side of [FrontSide, DoubleSide]) {
    const m = new MeshBasicMaterial({ side, map }), tinted = new InstancedMesh(box, m, 1), pile = new BatchedMesh(1, n, box.index!.count, m);
    tinted.setColorAt(0, new Color()); pile.addInstance(pile.addGeometry(box));
    out.add(new Mesh(box, m), new InstancedMesh(box, m, 1), tinted, pile);
  }
  out.traverse((o) => { o.castShadow = true; });
  return out;
}

/** Owns the renderer, sky, sun and the final image. Post effects live in Post. */
export class Graphics {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(65, 1, 0.08, 3000);
  /** Strength and colour measured from the sky photograph, a little warmer for the lower sun. */
  readonly sun = new SunLight(0xffffff, 1);
  /** Finishing effects. Set `post.focus` to a distance in metres for a shallow depth of field. */
  readonly post: Post;
  private sky?: Mesh<never, ShaderMaterial>;
  /** Tells the shaders about street lamps, headlights and tail lights. */
  readonly lamps = new Lamps();
  private skies = new Map<Look['sky'], Texture>();
  private envDone = false;
  private env?: WebGLRenderTarget; private dayEnv?: WebGLRenderTarget;
  private css = { w: 1, h: 1 };
  private scale = 1;
  private last = 0; private times: number[] = []; private warm = 12;
  private readonly clock: CardClock;
  /** What the graphics card calls itself. Empty when the browser keeps it secret. */
  readonly card: string;
  /** Shortest time in milliseconds between two frames, when someone holds them back. Waiting is not slowness. */
  period = 0;
  /** Another scene to draw in place of the highway: a room indoors, with lights of its own. */
  stage: Scene | null = null;
  /** Small extra pictures, like those in a car's mirrors: put in place before the main one, taken after it. */
  mirrors: { car: Vehicle | null; place(camera: PerspectiveCamera): void; render(r: WebGLRenderer, camera: PerspectiveCamera, height: number): void } | null = null;

  constructor(canvas: HTMLCanvasElement, private opts: GraphicsOptions = {}) {
    patchChunks(this.lamps.texture);
    // Edges are smoothed in Post, so the canvas itself needs neither that nor depth.
    const r = (this.renderer = new WebGLRenderer({ canvas, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' }));
    r.toneMapping = NoToneMapping;
    r.shadowMap.enabled = true;
    r.shadowMap.type = PCFShadowMap;
    this.post = new Post(r);
    const gl = r.getContext() as WebGL2RenderingContext, ext = gl.getExtension('WEBGL_debug_renderer_info');
    // On Windows a "flat" varying otherwise sends every triangle through an extra stage that rewrites it, because Direct3D takes the
    // value from the first corner and WebGL from the last. The three corners of ours always agree, so either will do.
    const corner = gl.getExtension('WEBGL_provoking_vertex');
    corner?.provokingVertexWEBGL(corner.FIRST_VERTEX_CONVENTION_WEBGL);
    this.clock = new CardClock(gl);
    this.card = String((ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL)) ?? '');
    this.scene.fog = new FogExp2(0xffffff, 0.0007); // the colour comes from hhHaze

    const s = this.sun;
    s.color.setRGB(5.7, 5.05, 4.05);
    s.position.copy(SUN);
    s.castShadow = true;
    s.shadow.camera.near = 1; s.shadow.camera.far = 250;
    s.shadow.bias = -0.0001; s.shadow.normalBias = 0; /* see hhShadowLift */ s.shadow.radius = 1.6;
    this.scene.add(s);
    this.level = opts.level ?? levelFor(this.card);
  }

  /** Loads the sky. Runs before the other modules start. */
  async init(): Promise<void> {
    // All of them now, so that a change of weather never waits for the network. The card only gets those that are used.
    await Promise.all((['sky.jpg', 'sky_grey.jpg', 'sky_night.jpg'] as const).map(async (f) => {
      const t = await loadTexture(f);
      t.wrapT = ClampToEdgeWrapping; t.generateMipmaps = false; t.minFilter = LinearFilter;
      this.skies.set(f, t);
    }));
    this.sky = makeSky(this.skies.get('sky.jpg')!) as unknown as Mesh<never, ShaderMaterial>;
    this.scene.add(this.sky);
    // First light from the sky alone, so the scenery is lit when captureSurroundings photographs it.
    const only = new Scene(), pm = new PMREMGenerator(this.renderer);
    this.sky.material.uniforms.uDisc.value = 0;
    only.add(this.sky);
    // As large as the one of the surroundings: another size would mean another set of shaders.
    this.dayEnv = pm.fromScene(only, 0, 0.1, 100, { size: SURROUNDINGS });
    this.scene.environment = this.dayEnv.texture;
    this.scene.add(this.sky);
    this.sky.material.uniforms.uDisc.value = 1;
    pm.dispose();
  }

  /** Changes sky, light and haze. What reflects them is made anew with the next picture. */
  setWeather(w: Weather): void {
    const l = lookOf(w, quality.level === 'low');
    this.light(l);
    // Nothing to throw a shadow: no need to draw them.
    this.renderer.shadowMap.autoUpdate = l.sun[0] > 0;
    this.post.exposure = l.exposure; this.post.sunny = l.sun[0] / 5.7; this.post.wet = w.wet;
    if (!this.sky) return;
    const u = this.sky.material.uniforms;
    u.map.value = this.skies.get(l.sky); u.uTint.value.set(...l.tint); u.uPower.value = l.power; u.uGlow.value.set(...l.disc); u.uMoon.value = w.night ? 1 : 0;
    this.envDone = false;
  }

  private light(l: Look): void {
    this.sun.color.setRGB(...l.sun);
    (this.scene.fog as FogExp2).density = l.thick;
    air[AIR.sun] = l.sun[0] / 5.7; air.set(l.haze, AIR.haze); air.set(l.glare, AIR.glare);
    for (const k of ['day', 'street', 'beams', 'under'] as const) air[AIR[k]] = l[k];
  }

  /** A room has light and shadows of its own, whatever the weather outside. */
  private indoors(room: Scene): void {
    const { post, renderer: { shadowMap } } = this, { exposure, sunny, wet } = post, shadows = shadowMap.autoUpdate, was = air.slice();
    this.calm();
    post.exposure = CLEAR.exposure; post.sunny = 1; post.wet = 0; shadowMap.autoUpdate = true;
    try { post.render(room, this.camera); } finally { air.set(was); Object.assign(post, { exposure, sunny, wet }); shadowMap.autoUpdate = shadows; }
  }

  /** What every shader reads, as on a clear day and a straight road. The next picture of the highway bends it again. */
  private calm(): void {
    lookStraight();
    air[AIR.sun] = CLEAR.sun[0] / 5.7; air.set(CLEAR.haze, AIR.haze); air.set(CLEAR.glare, AIR.glare);
    for (const k of ['day', 'street', 'beams', 'under'] as const) air[AIR[k]] = CLEAR[k];
    for (const k of ['wet', 'cover', 'white', 'rain', 'snow', 'hail', 'within'] as const) air[AIR[k]] = 0;
  }

  /** For photographs of things: `take` draws in the light of a clear day, whatever the weather. */
  daylight<T>(take: () => T): T {
    const { scene } = this, was = air.slice(), sun = this.sun.color.clone(), fog = (scene.fog as FogExp2).density, env = scene.environment;
    this.light(CLEAR); this.calm();
    scene.environment = this.dayEnv?.texture ?? env;
    try { return take(); } finally { air.set(was); this.sun.color.copy(sun); (scene.fog as FogExp2).density = fog; scene.environment = env; }
  }

  /**
   * Photographs the finished scenery from the middle of the oncoming lanes and lights everything with it,
   * so paint and glass reflect the real trees, road and bridge. Moving things are left out.
   */
  captureSurroundings(): void {
    const hidden: Object3D[] = [], lamps: [Light, number][] = [];
    // Lamps only go dark: how many there are is built into every shader.
    for (const o of this.scene.children) if ((o as Light).isLight && o !== (this.sun as Object3D)) { const l = o as Light; lamps.push([l, l.intensity]); l.intensity = 0; }
    else if (o.visible && o !== this.sky && o !== (this.sun as Object3D) && !o.userData.scenery) { o.visible = false; hidden.push(o); }
    const disc = this.sky?.material.uniforms.uDisc;
    if (disc) disc.value = 0;
    const pm = new PMREMGenerator(this.renderer);
    const next = pm.fromScene(this.scene, 0, 0.1, 3000, { size: SURROUNDINGS, position: new Vector3(-7.15, 1.1, -30) });
    pm.dispose();
    this.env?.dispose();
    this.env = next;
    this.scene.environment = next.texture;
    if (disc) disc.value = 1;
    for (const o of hidden) o.visible = true;
    for (const [l, k] of lamps) l.intensity = k;
  }

  resize(w: number, h: number): void {
    this.css = { w, h };
    const { ratio, pixels, drawn } = LEVELS[quality.level];
    const base = this.opts.pixelRatio ?? Math.min(devicePixelRatio, ratio, Math.sqrt(pixels / Math.max(1, w * h)));
    this.renderer.setPixelRatio(base);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const p = base * this.scale * Math.min(1, Math.sqrt(drawn / Math.max(1, w * h)) / base);
    this.post.resize(w * p, h * p, w * base);
  }

  /** Pixels along one side of each shadow map. */
  get shadowSize(): number { return this.sun.shadow.mapSize.x; }
  set shadowSize(n: number) {
    const s = this.sun.shadow;
    if (s.mapSize.x === n) return;
    s.mapSize.set(n, n); s.map?.dispose(); s.map = null;
  }

  /** How beautiful and how costly the picture is. Can change at any moment. */
  get level(): Level { return quality.level; }
  set level(l: Level) {
    const q = LEVELS[l];
    quality.level = l;
    for (const k of ['trees', 'grass', 'shade', 'deep', 'cars'] as const) quality[k] = q[k];
    quality.mirrors = 1;
    simplify(q.simple); setSlant(q.slant); this.post.simple = q.simple;
    this.rescale(1);
    this.shadowSize = this.opts.shadowSize ?? q.shadows;
    this.post.samples = q.samples; this.post.ambientOcclusion = q.corners;
    this.savings = this.sacrifices(); this.warm = 12; this.times.length = 0; this.clock.forget();
  }

  /** Milliseconds the processor took to hand the last picture to the graphics card, waiting for it included. */
  sending = 0;
  /** Milliseconds the graphics card works on a frame. null while unknown. */
  get work(): number | null { return this.clock.ms; }

  /** Draws at this share of the full resolution. */
  private rescale(share: number): void { this.scale = share; this.resize(this.css.w, this.css.h); }

  private savings: [number, () => void][] = [];

  /**
   * What to give up on slower graphics cards, least missed first, and the frame time in milliseconds that calls for it.
   * Above 30 frames a second only the first few are used. The low level has already given up all but sharpness and fresh mirrors.
   */
  private sacrifices(): [number, () => void][] {
    if (quality.level === 'low') return [[22, () => { quality.mirrors = 2; }], ...[0.9, 0.8, 0.7, 0.6].map((share): [number, () => void] => [22, () => this.rescale(share)])];
    const shadows = (n: number) => { this.shadowSize = Math.min(this.shadowSize, n); };
    const scenery = (trees: number, grass: number) => { quality.trees = Math.min(quality.trees, trees); quality.grass = Math.min(quality.grass, grass); };
    return [
      [22, () => shadows(2048)],
      [22, () => this.rescale(0.87)],
      [31, () => { quality.mirrors = 2; scenery(32, 0.6); this.post.samples = Math.min(this.post.samples, 2); }],
      [31, () => this.rescale(0.77)],
      [31, () => { scenery(20, 0.3); this.post.ambientOcclusion = false; }],
      [31, () => this.rescale(0.67)],
      [31, () => { shadows(1024); this.rescale(0.58); }],
      [36, () => this.rescale(0.5)],
    ];
  }

  /**
   * Keeps the game moving on weaker graphics cards. Every half second it looks at the typical frame and gives up
   * several things at once when far too slow. When the card can say how long it worked, slowness elsewhere is not blamed on it.
   */
  private adapt(): void {
    const now = performance.now(), dt = now - this.last;
    this.last = now;
    if (dt > 1000 || this.warm-- > 0) { this.times.length = 0; return; } // a hidden tab, or shaders still being prepared
    this.times.push(dt);
    if (this.times.length < 6 || this.times.reduce((a, b) => a + b) < 500) return;
    // Held back to a steady pace, only frames that come later than asked say that something is slow.
    const middle = this.times.sort((a, b) => a - b)[this.times.length >> 1], { work } = LEVELS[quality.level];
    const slow = this.clock.ms !== null ? Math.min(middle, this.clock.ms) : middle > this.period * 1.2 ? middle : 0;
    this.times.length = 0;
    let steps = Math.max(1, Math.round(Math.log2(slow / Math.min(30, work)) * 2));
    while (steps-- > 0 && this.savings.length && slow > Math.min(work, this.savings[0][0])) { this.savings.shift()![1](); this.warm = 6; this.clock.forget(); }
  }

  /**
   * Draws everything the highway may ever show, once: also what is hidden until something breaks, burns or falls from the sky,
   * and `samples` of things that are not there yet. Graphics cards build a shader when it is first drawn, which takes
   * long enough to freeze the game. Follow it with an ordinary picture, because this one is a mess.
   */
  rehearse(samples: Object3D[]): void {
    const { scene, post, stage, renderer: { shadowMap } } = this, { wet } = post, shadows = shadowMap.autoUpdate, undo: (() => void)[] = [];
    samples = [...samples, shades()];
    for (const o of samples) scene.add(o);
    scene.traverse((o) => {
      const m = o as Mesh, { visible, frustumCulled, castShadow } = o;
      if (o !== scene && !(o as Light).isLight) { undo.push(() => { o.visible = visible; o.frustumCulled = frustumCulled; o.castShadow = castShadow; }); o.visible = true; o.frustumCulled = false; }
      if (!m.isMesh) return;
      // People only throw a shadow once they are out of their car.
      if (m.customDepthMaterial) o.castShadow = true;
      const many = o as InstancedMesh, g = m.geometry as InstancedBufferGeometry;
      if (many.isInstancedMesh && !many.count) { many.count = 1; undo.push(() => { many.count = 0; }); }
      if (g.isInstancedBufferGeometry && !g.instanceCount) { g.instanceCount = 1; undo.push(() => { g.instanceCount = 0; }); }
    });
    this.stage = null; shadowMap.autoUpdate = true; post.wet = 1;
    this.renderer.setRenderTarget(post.target); this.renderer.compile(scene, this.camera);
    try { this.draw(true); } finally {
      this.stage = stage; shadowMap.autoUpdate = shadows; post.wet = wet;
      undo.reverse().forEach((f) => f()); for (const o of samples) scene.remove(o);
    }
  }

  /** Draws the picture. `alone` is for a single one while the game stands still, which says nothing about speed. */
  draw(alone = false): void {
    if (this.stage && this.envDone) {
      const room = this.stage, all = () => this.indoors(room);
      if (alone || !this.opts.adaptive) { all(); return; }
      this.sending = 0; this.adapt(); this.clock.around(all);
      return;
    }
    lookFrom(this.camera.position.z);
    // The road stays put while it bends, so the sky turns instead.
    if (this.sky) this.sky.rotation.y = -heading();
    if (!this.envDone) { this.envDone = true; if (!this.env) { this.renderer.setRenderTarget(this.post.target); this.renderer.compile(this.scene, this.camera); } this.captureSurroundings(); }
    this.mirrors?.place(this.camera);
    const all = () => { this.post.render(this.scene, this.camera); this.mirrors?.render(this.renderer, this.camera, this.post.drawn.h); };
    if (alone || !this.opts.adaptive) { all(); return; }
    this.adapt();
    const began = performance.now();
    this.clock.around(all);
    this.sending = performance.now() - began;
  }
}
