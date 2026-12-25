import { AdditiveBlending, DynamicDrawUsage, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, PlaneGeometry, ShaderMaterial, type Scene, type Vector3 } from 'three';
import { quality } from '../graphics/quality';
import { strobe } from '../vehicles/policeCar';
import type { Vehicle } from '../vehicles/vehicle';
import { BEND, ROAD_BEND } from '../world/bend';
import { AIR, air, AIR_GLSL, AIR_UNIFORM } from './air';
import { APART, BRIDGE_POST, POST } from './lampGlsl';
import { headAt, lit, tailAt, type Bulb } from './lamps';

const CAP = 420;
/** Metres along the road within which lamps are given a glow. */
const FAR = 420;

/** The glare round every lamp one looks into. A lamp far off is smaller than a pixel, and without this it would flicker. All in one batch. */
export class Halos {
  private g = new InstancedBufferGeometry();
  private a = this.list(4); private b = this.list(4); private c = this.list(4);
  readonly mesh: Mesh;
  private thick = { value: 0 };
  private n = 0;

  private list(n: number): InstancedBufferAttribute { const a = new InstancedBufferAttribute(new Float32Array(CAP * n), n); a.setUsage(DynamicDrawUsage); return a; }

  constructor(scene: Scene) {
    const { g } = this, q = new PlaneGeometry(2, 2);
    g.setIndex(q.index); g.setAttribute('position', q.attributes.position);
    g.setAttribute('iA', this.a); g.setAttribute('iB', this.b); g.setAttribute('iC', this.c); g.instanceCount = 0;
    this.mesh = new Mesh(g, new ShaderMaterial({
      uniforms: { hhRoad: ROAD_BEND, hhAir: AIR_UNIFORM, uThick: this.thick }, transparent: true, depthWrite: false, blending: AdditiveBlending, toneMapped: false,
      vertexShader: /* glsl */ `${BEND} ${AIR_GLSL} attribute vec4 iA, iB, iC; uniform float uThick; varying vec2 vQ; varying vec3 vC; varying float vWide;
        void main() {
          vec3 at = iA.xyz + hhBend(iA.z), d = cameraPosition - at; float far = length(d); d /= max(far, .01);
          // Brightest for whoever looks straight into it.
          float k = iC.w > 0. ? .05 * step(0., dot(d, iC.xyz)) + pow(max(0., dot(d, iC.xyz)), iC.w) : 1.;
          vec4 c = viewMatrix * vec4(at, 1.);
          c.xyz *= 1. - min(.3, .35 * -c.z) / max(.4, -c.z);
          // Rain, snow and haze carry the light out to the sides, and dim what comes straight through.
          float murk = 1. - exp(-uThick * far);
          vWide = murk; vC = iB.rgb * k * exp(-uThick * far * .55);
          float size = max(iA.w * (1. + 2.2 * murk), far * .0065);
          vC *= mix(.25, 1., smoothstep(4., 30., far)); // next to a car one looks past the glare
          vQ = position.xy; c.xy += position.xy * size;
          gl_Position = k * iB.a < .004 ? vec4(2., 2., 2., 1.) : projectionMatrix * c;
        }`,
      fragmentShader: /* glsl */ `varying vec2 vQ; varying vec3 vC; varying float vWide;
        void main() {
          float r2 = dot(vQ, vQ); if (r2 > 1.) discard;
          float edge = (1. - r2) * (1. - r2);
          gl_FragColor = vec4(vC * (exp(-r2 * 60.) + edge * mix(.018, .05, vWide) / (.03 + r2)), 1.);
        }`,
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 14; this.mesh.visible = false; this.mesh.name = 'halos';
    this.mesh.userData.weather = true; scene.add(this.mesh);
  }

  /** `dir` is where it shines, `narrow` how much it keeps to that: 0 shines all round. */
  private add(x: number, y: number, z: number, size: number, r: number, g: number, b: number, dx = 0, dy = 0, dz = 0, narrow = 0): void {
    if (this.n >= CAP) return;
    const i = this.n++;
    this.a.setXYZW(i, x, y, z, size); this.b.setXYZW(i, r, g, b, r + g + b); this.c.setXYZW(i, dx, dy, dz, narrow);
  }

  update(cars: readonly Vehicle[], eye: Vector3, time: number, thick: number, bulbs: readonly Bulb[] = []): void {
    const on = air[AIR.beams], street = air[AIR.street];
    this.n = 0; this.thick.value = thick;
    this.mesh.visible = on > 0;
    if (!on) return;
    if (street) for (const { at, color: [r, g, b], power } of bulbs) { const k = Math.min(3, power * 0.4); this.add(at.x, at.y, at.z, 0.28, r * k, g * k, b * k); }
    if (street) {
      const from = Math.ceil((eye.z - FAR - POST.at) / POST.every), to = Math.floor((eye.z + FAR - POST.at) / POST.every);
      for (let i = from; i <= to; i++) for (const s of [-1, 1]) this.add(s * POST.x, POST.y - 0.1, i * POST.every + POST.at, 0.95, 7, 4.5, 2.2, 0, -1, 0, 0.35);
      for (const s of [-1, 1]) this.add(s * BRIDGE_POST.x, BRIDGE_POST.y - 0.1, BRIDGE_POST.z - 1.6, 0.7, 4, 2.6, 1.3, 0, -1, 0, 0.35);
    }
    const reach = quality.level === 'low' ? 220 : FAR, day = street ? 1 : 0.45;
    for (const v of cars) {
      if (v.slot < 0 || !lit(v) || Math.abs(v.position.z - eye.z) > reach) continue;
      const s = v.spec, e = v.matrix.elements, bits = (s.lamps ?? 15) & ~v.brokenLamps, [hy, hz] = headAt(s), [ty, tz] = tailAt(s), stop = v.controls.brake > 0.05 ? 1 : 0;
      for (const k of [0, 1]) {
        const x = (k ? -1 : 1) * Math.min(APART + 0.08, s.width * 0.42);
        // Local to world by hand: this runs for every lamp of every car.
        const put = (y: number, z: number) => [v.position.x + e[0] * x + e[4] * y + e[8] * z, v.position.y + e[1] * x + e[5] * y + e[9] * z, v.position.z + e[2] * x + e[6] * y + e[10] * z] as const;
        if (bits & (1 << k)) { const [X, Y, Z] = put(hy, hz + 0.05); this.add(X, Y, Z, 0.5, 9 * day, 8.4 * day, 7.3 * day, e[8], e[9], e[10], 3); }
        if (bits & (4 << k)) { const [X, Y, Z] = put(ty, tz - 0.05), w = (0.55 + 2.6 * stop) * day; this.add(X, Y, Z, 0.26 + 0.16 * stop, 1.6 * w, 0.045 * w, 0.03 * w, -e[8], -e[9], -e[10], 1.2); }
      }
      if (v.police?.lights) for (const k of [0, 1] as const) {
        const b = strobe(time, v.slot, k), x = (k ? -1 : 1) * 0.4;
        this.add(v.position.x + e[0] * x + e[4] * (s.height + 0.1), v.position.y + e[1] * x + e[5] * (s.height + 0.1), v.position.z + e[2] * x + e[6] * (s.height + 0.1), 0.8, (k ? 0.2 : 8) * b, (k ? 1.1 : 0.1) * b, (k ? 9 : 0.2) * b);
      }
    }
    this.g.instanceCount = this.n;
    this.a.needsUpdate = this.b.needsUpdate = this.c.needsUpdate = true;
  }
}
