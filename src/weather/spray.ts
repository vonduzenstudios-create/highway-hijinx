import {
  BufferGeometry, CustomBlending, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, ShaderMaterial, type Scene, type Texture, type Vector3,
} from 'three';
import { coverAt, type Weather } from '../core/weather';
import { quality, type Level } from '../graphics/quality';
import type { Vehicle } from '../vehicles/vehicle';
import { BEND, ROAD_BEND } from '../world/bend';
import { NOISE_MAP } from '../world/materials';
import { BRIDGE, wrap } from '../world/road';
import { AIR_UNIFORM } from './air';
import { LIT_AIR } from './falling';
import { LAMP_GLSL } from './lampGlsl';

/** Cars that throw up spray, and clouds behind each. */
const LOTS: Record<Level, [number, number]> = { low: [10, 6], medium: [22, 12], high: [34, 18] };
const CAP = LOTS.high[0] * LOTS.high[1];
/** Seconds a cloud lasts. */
const LIFE = 0.8;

/** The mist that tyres tear off a wet road, or powder off a white one. Where each cloud is follows from the car and the clock, so nothing has to be remembered. */
export class Spray {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  private a = new InstancedBufferAttribute(new Float32Array(CAP * 4), 4); private b = new InstancedBufferAttribute(new Float32Array(CAP * 4), 4);
  private u;

  constructor(scene: Scene, lights: Texture) {
    const g = new InstancedBufferGeometry(), q = new PlaneGeometry(2, 2);
    g.setIndex(q.index); g.setAttribute('position', q.attributes.position); g.instanceCount = 0;
    for (const x of [this.a, this.b]) x.setUsage(DynamicDrawUsage);
    g.setAttribute('iA', this.a); g.setAttribute('iB', this.b);
    this.u = { hhRoad: ROAD_BEND, hhAir: AIR_UNIFORM, hhLights: { value: lights }, hhNoiseMap: NOISE_MAP, uThick: { value: 0 } };
    this.mesh = new Mesh(g as BufferGeometry, new ShaderMaterial({
      uniforms: this.u, transparent: true, depthWrite: false, toneMapped: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, premultipliedAlpha: true,
      vertexShader: /* glsl */ `${BEND} ${LAMP_GLSL} ${LIT_AIR}
        attribute vec4 iA, iB; uniform float uThick; varying vec2 vQ, vN; varying vec4 vC; varying float vY;
        void main() {
          vec4 c = viewMatrix * vec4(iA.xyz + hhBend(iA.z), 1.); vQ = position.xy; vN = iB.yz;
          // Drawn out along the road, so that one runs into the next. It never sinks into the road.
          vec2 up = (viewMatrix * vec4(0., 1., 0., 0.)).xy, on = (viewMatrix * vec4(0., 0., 1., 0.)).xy; float l = length(on); on = l > .02 ? on / l : vec2(1., 0.);
          vec2 o = (on * position.x * (1. + 1.9 * l) + vec2(-on.y, on.x) * position.y) * iA.w; c.xy += o;
          vY = (iA.y + dot(o, up)) / iA.w;
          float far = -c.z; vC = vec4(hhLitAir(iA.xyz + vec3(0., .2, 0.)) * 1.15, iB.x * smoothstep(.6, 3.5, far) * exp(-uThick * far * .7));
          gl_Position = vC.a < .004 ? vec4(2., 2., 2., 1.) : projectionMatrix * c;
        }`,
      fragmentShader: /* glsl */ `uniform sampler2D hhNoiseMap; varying vec2 vQ, vN; varying vec4 vC; varying float vY;
        void main() {
          float r = length(vQ); if (r > 1.) discard;
          vec2 p = vQ * 2.2 + vN * 37.; float n = texture2D(hhNoiseMap, p / 256. * 1.4).r * .55 + texture2D(hhNoiseMap, p / 256. * 3.7 + .3).r * .45;
          float a = vC.a * smoothstep(1., .1, r + (n - .5) * .75) * smoothstep(-.05, .3, vY);
          gl_FragColor = vec4(vC.rgb * a, a);
        }`,
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 11; this.mesh.visible = false; this.mesh.name = 'spray';
    scene.add(this.mesh);
  }

  update(w: Weather, cars: readonly Vehicle[], eye: Vector3, time: number, thick: number): void {
    const wet = w.wet * (w.snow ? 0.5 : 1), on = wet > 0 || (w.snow && w.cover > 0);
    this.mesh.visible = !!on;
    if (!on) return;
    this.u.uThick.value = thick;
    const [most, each] = LOTS[quality.level], near = cars.filter((v) => v.slot >= 0 && v.speed > 6 && v.position.y < 0.6 && v.up.y > 0.7).map((v) => ({ v, d: v.position.distanceToSquared(eye) })).sort((a, b) => a.d - b.d).slice(0, most);
    // The farthest first, so they cover one another the right way round.
    let n = 0;
    for (const { v } of near.reverse()) {
      if (Math.abs(wrap(v.position.z)) < BRIDGE.halfWidth) continue; // dry there
      const s = v.spec, u = v.velocity, e = v.matrix.elements, big = s.width > 2.2 ? 1.6 : 1, powder = coverAt(w, v.position.x) * (w.snow ? 1 : 0);
      const lot = Math.min(1, (v.speed / 29) ** 2) * Math.max(wet, powder * 0.9) * 0.2 * (big > 1 ? 1.35 : 1);
      for (let i = each - 1; i >= 0; i--) {
        const r = ((i * 0.618034 + v.slot * 0.37) % 1), k = (i / each + time / LIFE + r * 0.02) % 1, age = k * LIFE, side = i % 2 ? 1 : -1, x = side * s.width * 0.4, z = i % 3 ? -s.length / 2 + 0.35 : s.frontAxle - 0.4;
        // Left behind by the car, and dragged along after it for a moment.
        const back = age - 0.3 * (1 - Math.exp(-age * 3)), size = (0.25 + 0.95 * Math.sqrt(k)) * big, o = n++;
        this.a.setXYZW(o, v.position.x + e[0] * x + e[8] * z - u.x * back + w.wind.x * age * 0.35 + side * age * 0.25, 0.12 + size * 0.36 + age * 0.3, v.position.z + e[2] * x + e[10] * z - u.z * back + w.wind.z * age * 0.35, size);
        this.b.setXYZW(o, lot * Math.min(1, k * 9) * (1 - k) ** 1.4, r, (i * 0.37 + v.slot * 0.11) % 1, 0);
      }
    }
    (this.mesh.geometry as InstancedBufferGeometry).instanceCount = n;
    this.a.needsUpdate = this.b.needsUpdate = true;
  }
}
