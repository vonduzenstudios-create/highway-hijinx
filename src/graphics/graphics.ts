import {
  ClampToEdgeWrapping, FogExp2, NoToneMapping, PCFShadowMap, PMREMGenerator, PerspectiveCamera, Scene, Vector3, WebGLRenderer, type Mesh, type Object3D,
  type ShaderMaterial, type WebGLRenderTarget,
} from 'three';
import { SunLight } from 'three/addons/lights/SunLight.js';
import { patchChunks } from './chunks';
import { Post } from './post';
import { makeSky, SUN } from './sky';
import { loadTexture } from './surfaces';

export { SUN };

export interface GraphicsOptions {
  pixelRatio?: number;
  shadowSize?: number;
  /** Lowers the drawing resolution when frames come too slowly. Off for scripts that step the clock. */
  adaptive?: boolean;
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
  private envDone = false;
  private env?: WebGLRenderTarget;
  private css = { w: 1, h: 1 };
  private scale = 1;
  private slow = 0; private last = 0;

  constructor(canvas: HTMLCanvasElement, private opts: GraphicsOptions = {}) {
    patchChunks();
    // Edges are smoothed in Post, so the canvas itself needs neither that nor depth.
    const r = (this.renderer = new WebGLRenderer({ canvas, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' }));
    r.setPixelRatio(opts.pixelRatio ?? Math.min(devicePixelRatio, 1.5));
    r.toneMapping = NoToneMapping;
    r.shadowMap.enabled = true;
    r.shadowMap.type = PCFShadowMap;
    this.post = new Post(r);
    this.scene.fog = new FogExp2(0xffffff, 0.0007); // the colour comes from hhHaze

    const s = this.sun, size = opts.shadowSize ?? 4096;
    s.color.setRGB(5.7, 5.05, 4.05);
    s.position.copy(SUN);
    s.castShadow = true;
    s.shadow.mapSize.set(size, size);
    s.shadow.camera.near = 1; s.shadow.camera.far = 250;
    s.shadow.bias = -0.0001; s.shadow.normalBias = 0; /* see hhShadowLift */ s.shadow.radius = 1.6;
    this.scene.add(s);
  }

  /** Loads the sky. Runs before the other modules start. */
  async init(): Promise<void> {
    const t = await loadTexture('sky.jpg');
    t.wrapT = ClampToEdgeWrapping;
    this.sky = makeSky(t) as unknown as Mesh<never, ShaderMaterial>;
    this.scene.add(this.sky);
    // First light from the sky alone, so the scenery is lit when captureSurroundings photographs it.
    const only = new Scene(), pm = new PMREMGenerator(this.renderer);
    this.sky.material.uniforms.uDisc.value = 0;
    only.add(this.sky);
    this.env = pm.fromScene(only, 0, 0.1, 100);
    this.scene.environment = this.env.texture;
    this.scene.add(this.sky);
    this.sky.material.uniforms.uDisc.value = 1;
    pm.dispose();
  }

  /**
   * Photographs the finished scenery from the middle of the oncoming lanes and lights everything with it,
   * so paint and glass reflect the real trees, road and bridge. Moving things are left out.
   */
  captureSurroundings(): void {
    const hidden: Object3D[] = [];
    for (const o of this.scene.children) if (o.visible && o !== this.sky && o !== (this.sun as Object3D) && !o.userData.scenery) { o.visible = false; hidden.push(o); }
    const disc = this.sky?.material.uniforms.uDisc;
    if (disc) disc.value = 0;
    const pm = new PMREMGenerator(this.renderer);
    const next = pm.fromScene(this.scene, 0, 0.1, 3000, { size: 512, position: new Vector3(-7.15, 1.1, -30) });
    pm.dispose();
    this.env?.dispose();
    this.env = next;
    this.scene.environment = next.texture;
    if (disc) disc.value = 1;
    for (const o of hidden) o.visible = true;
  }

  resize(w: number, h: number): void {
    this.css = { w, h };
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    const p = this.renderer.getPixelRatio() * this.scale;
    this.post.resize(w * p, h * p);
  }

  /** Keeps the game moving on weaker graphics cards: fewer pixels first, then no corner shading, then coarser shadows. */
  private adapt(): void {
    const now = performance.now(), dt = now - this.last;
    this.last = now;
    if (dt > 250) return; // a hidden tab or a hitch
    this.slow = Math.max(0, this.slow + (dt > 24 ? 1 : -0.6));
    if (this.slow < 60) return;
    this.slow = 0;
    if (this.scale > 0.55) { this.scale *= 0.84; this.resize(this.css.w, this.css.h); }
    else if (this.post.ambientOcclusion) this.post.ambientOcclusion = false;
    else if (this.sun.shadow.mapSize.x > 2048) { this.sun.shadow.mapSize.set(2048, 2048); this.sun.shadow.map?.dispose(); this.sun.shadow.map = null; }
  }

  draw(): void {
    if (!this.envDone) { this.envDone = true; this.captureSurroundings(); }
    if (this.opts.adaptive) this.adapt();
    this.post.render(this.scene, this.camera);
  }
}
