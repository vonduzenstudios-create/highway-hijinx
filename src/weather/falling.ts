import {
  BufferGeometry, CustomBlending, InstancedBufferAttribute, InstancedBufferGeometry, Matrix4, Mesh, OneFactor, OneMinusSrcAlphaFactor, PlaneGeometry, ShaderMaterial, Vector3, type PerspectiveCamera, type Scene, type Texture,
} from 'three';
import { mulberry } from '../core/context';
import type { Weather } from '../core/weather';
import { quality, type Level } from '../graphics/quality';
import type { Vehicle } from '../vehicles/vehicle';
import { BEND, ROAD_BEND } from '../world/bend';
import { BRIDGE, PERIOD, RAIL_X } from '../world/road';
import { AIR_UNIFORM, inAir } from './air';
import { LAMP_GLSL } from './lampGlsl';

/** Most things in the air at once, and most splashes or bouncing stones, for each graphics level. */
const COUNT: Record<Level, [number, number]> = { low: [2600, 500], medium: [8000, 1800], high: [15000, 3200] };
const CAP = COUNT.high[0] + COUNT.high[1];
const f = (n: number) => n.toFixed(3);

/** Light on something small in the air: the sky, and at night every lamp that reaches it. */
export const LIT_AIR = /* glsl */ `
vec3 hhLitAir(vec3 w) {
  vec3 c = vec3(${inAir('haze')}, hhAir[1], hhAir[2]) * 1.25;
  if (${inAir('street')} <= 0.) return c;
  vec3 to, l; int row = hhSlice(w);
  c += hhStreet(w, 0, to) * .16; c += hhStreet(w, 1, to) * .16;
  if (row >= 0) for (int i = 0; i < 3; i++) { if (!hhCarLamp(w, row, i, to, l)) break; c += min(l, vec3(9.)) * .13; }
  return c;
}
`;

/**
 * Rain, snow and hail. Nothing here is moved by the processor: every drop has a fixed random place in a box that
 * travels with the camera and repeats, and the graphics card works out where it has fallen to. The first instances
 * fall, the last ones splash or bounce on the road.
 */
export class Falling {
  readonly mesh: Mesh<BufferGeometry, ShaderMaterial>;
  private u;
  private eye = new Vector3();

  constructor(scene: Scene, lights: Texture) {
    const g = new InstancedBufferGeometry(), q = new PlaneGeometry(1, 1), r = mulberry(31), seed = new Float32Array(CAP * 4);
    for (let i = 0; i < seed.length; i++) seed[i] = r();
    g.setIndex(q.index); g.setAttribute('position', q.attributes.position); g.setAttribute('iS', new InstancedBufferAttribute(seed, 4)); g.instanceCount = 0;
    this.u = {
      hhRoad: ROAD_BEND, hhAir: AIR_UNIFORM, hhLights: { value: lights }, uRide: { value: new Vector3() }, uKind: { value: 0 }, uFalls: { value: 0 }, uThick: { value: 0 }, uPixel: { value: 0.001 },
      uCabin: { value: new Matrix4() }, uRoom: { value: new Vector3() }, uLot: { value: 1 },
    };
    this.mesh = new Mesh(g as BufferGeometry, new ShaderMaterial({
      uniforms: this.u, transparent: true, depthWrite: false, toneMapped: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor, premultipliedAlpha: true,
      vertexShader: /* glsl */ `${BEND} ${LAMP_GLSL} ${LIT_AIR}
        attribute vec4 iS; uniform vec3 uRide, uRoom; uniform mat4 uCabin; uniform float uKind, uFalls, uThick, uPixel, uLot; varying vec2 vQ; varying vec4 vC;
        float hash(float n) { return fract(sin(n * 91.3458) * 47453.5453); }
        void main() {
          // 0 rain, 1 snow, 2 hail
          float t = ${inAir('time')}, id = float(gl_InstanceID); bool lands = id >= uFalls;
          vec3 wind = vec3(${inAir('windX')}, 0., ${inAir('windZ')}), w, go; float size, trail, a = 1.;
          vQ = position.xy * 2.;
          if (!lands) {
            // Two boxes in one another: most of it close by, the rest further out and coarser.
            float wide = iS.w > .72 ? 2.6 : 1.; vec3 box = vec3(24., 15., 24.) * wide;
            go = uKind < .5 ? vec3(wind.x, -8.5 - 1.5 * iS.w, wind.z) : uKind < 1.5 ? vec3(wind.x * (.8 + .4 * iS.x), -1.1 - .9 * iS.w - .12 * abs(wind.x), wind.z * (.8 + .4 * iS.y)) : vec3(wind.x * .8, -17. - 4. * iS.x, wind.z * .8);
            // The box repeats, so where a drop is follows from the clock alone. The clock is wrapped: keep whole turns.
            vec3 p = iS.xyz * box + go * t;
            if (uKind > .5 && uKind < 1.5) p += vec3(sin(t * (1.1 + iS.y) + iS.x * 40.), sin(t * 1.7 + iS.z * 30.) * .3, cos(t * (.9 + iS.z) + iS.y * 40.)) * .35;
            vec3 mid = cameraPosition - vec3(viewMatrix[0][2], viewMatrix[1][2], viewMatrix[2][2]) * box * .32;
            w = mid + (fract((p - mid) / box + .5) - .5) * box;
            size = (uKind < .5 ? .0016 : uKind < 1.5 ? .0045 + .006 * iS.x * iS.x : .011) * mix(1., 1.5, step(1.5, wide)); trail = uKind < .5 ? .022 : uKind < 1.5 ? .006 : .007;
            a = uKind < .5 ? .5 : uKind < 1.5 ? .95 : .95;
          } else {
            float beat = uKind < .5 ? 6.5 : 1.15, k = t * beat * (.8 + .4 * iS.z) + iS.w * 9., n = floor(k), u = fract(k); vec2 s = fract(iS.xy + vec2(hash(n + iS.x * 50.), hash(n * 1.7 + iS.y * 50.)));
            vec2 box = uKind < .5 ? vec2(34., 44.) : vec2(26., 30.), mid = cameraPosition.xz - vec2(viewMatrix[0][2], viewMatrix[2][2]) * box * .42;
            vec2 at = mid + (fract((s * box - mid) / box + .5) - .5) * box; go = vec3(0.);
            if (uKind < .5) {
              // What a drop throws up again: a bead or two that hop a few centimetres.
              vec2 dir = vec2(cos(iS.x * 40.), sin(iS.x * 40.)) * .35; float up = .02 + .05 * iS.w * iS.w;
              w = vec3(at.x + dir.x * u * .2, .008 + up * 4. * u * (1. - u), at.y + dir.y * u * .2); go = vec3(dir.x, (1. - 2. * u) * (1. + 14. * up), dir.y); size = .004; trail = .012; a = .6;
            }
            else {
              // Falls in, then two hops, each lower than the last, and rolls out.
              float up = .25 + .35 * iS.w, h = u < .1 ? (.1 - u) * 22. : u < .55 ? up * 4. * (u - .1) * (.55 - u) / .2025 : u < .8 ? up * .3 * 4. * (u - .55) * (.8 - u) / .0625 : 0.;
              vec2 dir = vec2(cos(iS.x * 40.), sin(iS.x * 40.)) * (.3 + .7 * iS.y);
              w = vec3(at.x + dir.x * max(0., u - .1), h + .008, at.y + dir.y * max(0., u - .1)); go = vec3(dir.x, u < .1 ? -18. : (.325 - u) * 9., dir.y); size = .011; trail = .011; a = smoothstep(1., .9, u);
            }
            if (abs(w.x) > ${f(RAIL_X)} || abs(w.x) < .32) a = 0.;
          }
          if (w.y < 0.) a = 0.;
          // None under the bridge, slanted as the wind drives it in, and none in the car one sits in.
          float z = w.z - ${f(PERIOD)} * floor(w.z / ${f(PERIOD)} + .5), in1 = ${f(BRIDGE.under)} - w.y;
          if (in1 > 0. && abs(w.x) < ${f(BRIDGE.reach)} && abs(z + (lands ? 0. : go.z / max(1., -go.y) * in1)) < ${f(BRIDGE.halfWidth)}) a = 0.;
          vec3 c0 = abs((uCabin * vec4(w, 1.)).xyz - vec3(0., uRoom.y, 0.)); if (all(lessThan(c0, uRoom))) a = 0.;
          vec4 v = viewMatrix * vec4(w + hhBend(w.z), 1.); float far = -v.z;
          // Thinner than a pixel it gets fainter instead.
          float px = far * uPixel, wide = max(size, px * (uKind < .5 ? .9 : 1.15)); a *= clamp(size / wide * 1.6, .1, 1.) * smoothstep(uKind < .5 ? .25 : .8, uKind < .5 ? .9 : 2.2, far) * exp(-uThick * far * .6) * smoothstep(34., 24., far * .55);
          vec3 d = (viewMatrix * vec4((go - uRide) * trail, 0.)).xyz; float l = length(d.xy); vec2 x = l > 1e-4 ? d.xy / l : vec2(0., 1.);
          l = min(l, far * (uKind < .5 ? .28 : .1)); // right in front of the lens
          v.xy += x * position.y * (l + wide) + vec2(x.y, -x.x) * position.x * wide;
          vC = vec4(a < .01 ? vec3(0.) : hhLitAir(w) * (uKind < .5 ? 1.05 : uKind < 1.5 ? 1.7 : 1.5), a);
          gl_Position = a < .01 || far < .2 ? vec4(2., 2., 2., 1.) : projectionMatrix * v;
        }`,
      fragmentShader: /* glsl */ `varying vec2 vQ; varying vec4 vC;
        void main() {
          float r2 = vQ.x * vQ.x + max(0., abs(vQ.y) - .6) * max(0., abs(vQ.y) - .6) * 6.25;
          float a = vC.a * smoothstep(1., .2, r2);
          gl_FragColor = vec4(vC.rgb * a, a * .85);
        }`,
    }));
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 12; this.mesh.visible = false; this.mesh.name = 'falling';
    this.mesh.userData.weather = true; scene.add(this.mesh);
  }

  /** `inside` is the car the camera sits in, if any. */
  update(w: Weather, camera: PerspectiveCamera, height: number, dt: number, inside: Vehicle | null): void {
    const { u } = this, lot = Math.max(w.rain, w.snow, w.hail);
    this.mesh.visible = lot > 0;
    if (!lot) return;
    // How fast the camera moves decides how long the streaks are. A cut is no movement.
    if (dt > 0) { u.uRide.value.copy(camera.position).sub(this.eye).divideScalar(dt); if (u.uRide.value.lengthSq() > 70 * 70) u.uRide.value.set(0, 0, 0); }
    this.eye.copy(camera.position);
    const [falls, lands] = COUNT[quality.level], n = Math.round(falls * (0.35 + 0.65 * lot));
    u.uKind.value = w.hail ? 2 : w.snow ? 1 : 0; u.uFalls.value = n; u.uPixel.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / Math.max(1, height);
    (this.mesh.geometry as InstancedBufferGeometry).instanceCount = n + (w.snow ? 0 : lands);
    if (inside) {
      const s = inside.spec;
      u.uCabin.value.copy(inside.matrix).invert(); u.uRoom.value.set(s.width / 2 + 0.05, s.height / 2 + 0.03, s.length / 2);
    } else u.uRoom.value.set(0, 0, 0);
  }

  set thick(n: number) { this.u.uThick.value = n; }
}
