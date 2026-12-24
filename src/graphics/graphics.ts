import {
  ACESFilmicToneMapping, DirectionalLight, FogExp2, PCFShadowMap, PMREMGenerator, PerspectiveCamera, Scene, Vector3, WebGLRenderer,
} from 'three';
import { Sky } from 'three/addons/objects/Sky.js';

/** Late-afternoon sun from behind the player, so oncoming cars are lit and the bridge throws a shadow. */
export const SUN = new Vector3(0.62, 0.56, 0.62).normalize();

/** Owns the renderer, sky, sun and the final image. Post effects belong in draw(). */
export class Graphics {
  readonly renderer: WebGLRenderer;
  readonly scene = new Scene();
  readonly camera = new PerspectiveCamera(65, 1, 0.08, 3000);
  readonly sun = new DirectionalLight(0xffdcb4, 5);

  constructor(canvas: HTMLCanvasElement, opts: { pixelRatio?: number; shadowSize?: number } = {}) {
    const r = (this.renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }));
    r.setPixelRatio(opts.pixelRatio ?? Math.min(devicePixelRatio, 1.75));
    r.toneMapping = ACESFilmicToneMapping;
    r.toneMappingExposure = 0.6;
    r.shadowMap.enabled = true;
    r.shadowMap.type = PCFShadowMap;

    const sky = new Sky();
    sky.scale.setScalar(2800);
    const u = sky.material.uniforms;
    u.rayleigh.value = 1.1; u.mieCoefficient.value = 0.0064; u.mieDirectionalG.value = 0.8;
    u.sunPosition.value.copy(SUN);
    const env = new Scene(); env.add(sky);
    const pm = new PMREMGenerator(r);
    this.scene.environment = pm.fromScene(env, 0, 1, 4000).texture;
    this.scene.environmentIntensity = 0.34;
    pm.dispose();
    this.scene.add(sky);
    this.scene.fog = new FogExp2(0xb9c9d6, 0.0011);

    const s = this.sun, size = opts.shadowSize ?? 4096;
    s.castShadow = true;
    s.shadow.mapSize.set(size, size);
    const c = s.shadow.camera; c.left = -48; c.right = 48; c.top = 62; c.bottom = -62; c.near = 1; c.far = 260;
    s.shadow.bias = -0.0002; s.shadow.normalBias = 0.035;
    this.scene.add(s, s.target);
  }

  resize(w: number, h: number): void {
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  draw(): void {
    // Shadows follow the stretch of road the player is looking at.
    const f = new Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const z = Math.round((this.camera.position.z + Math.sign(f.z || -1) * 34) / 4) * 4;
    this.sun.target.position.set(0, 0, z);
    this.sun.position.set(0, 0, z).addScaledVector(SUN, 130);
    this.renderer.render(this.scene, this.camera);
  }
}
