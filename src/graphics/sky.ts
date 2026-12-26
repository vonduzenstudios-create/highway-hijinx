import { BackSide, ClampToEdgeWrapping, LinearFilter, Mesh, ShaderMaterial, SphereGeometry, Vector3, type Texture } from 'three';
import { AIR_GLSL, AIR_UNIFORM, inAir } from '../weather/air';

/** Direction to the sun: afternoon, behind the player and to the right. Its height must match SUN_ELEVATION in bake-assets.py. */
export const SUN = new Vector3(0.78, 0, 0.5).normalize().multiplyScalar(Math.cos(Math.PI / 5)).setY(Math.sin(Math.PI / 5));

const vec = (v: Vector3) => `vec3(${v.toArray().map((n) => n.toFixed(5)).join(',')})`;

/** Colour of the haze in a direction, from the weather. Fog, the foot of the sky and the far hills share it, so they melt together. Needs `AIR_UNIFORM` as `hhAir`. */
export const HAZE = /* glsl */ `
${AIR_GLSL}
#define HH_SUN ${vec(SUN)}
vec3 hhHaze(vec3 d) {
  float s = max(0., dot(d, HH_SUN)), s8 = s * s; s8 *= s8; s8 *= s8;
  return vec3(${inAir('haze')}, hhAir[1], hhAir[2]) * (.82 + .25 * s) + vec3(${inAir('glare')}, hhAir[4], hhAir[5]) * (.12 * s * s * s + .5 * s8 * s8 * s8);
}`;

/** The photographed sky: `tint` and `power` make a night or a storm of it, `glow` is the light of its sun or moon, whose disc that can be left out when the sky is used as a light source. */
export function makeSky(map: Texture): Mesh<SphereGeometry, ShaderMaterial> {
  map.generateMipmaps = false; map.minFilter = LinearFilter; map.wrapT = ClampToEdgeWrapping;
  const mat = new ShaderMaterial({
    side: BackSide, depthWrite: false, fog: false, toneMapped: false,
    uniforms: { map: { value: map }, uDisc: { value: 1 }, uTint: { value: new Vector3(1, 1, 1) }, uPower: { value: 1 }, uGlow: { value: new Vector3(1, 0.93, 0.8) }, uMoon: { value: 0 }, hhAir: AIR_UNIFORM },
    vertexShader: 'varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.); gl_Position.z = gl_Position.w * .999999; }',
    fragmentShader: /* glsl */ `
      uniform sampler2D map; uniform float uDisc, uPower, uMoon; uniform vec3 uTint, uGlow; varying vec3 vD;
      ${HAZE}
      float hhStar(vec3 p) { p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
      /** Points of light about a pixel wide, whatever the lens. */
      vec3 hhStars(vec3 d) {
        vec3 a = abs(d); vec2 q = a.y > a.x && a.y > a.z ? d.xz / a.y : a.x > a.z ? d.yz / a.x + 5. : d.xy / a.z + 11.;
        vec3 sum = vec3(0.); float px = clamp(length(fwidth(d)) * .55, .0005, .003);
        for (int k = 0; k < 2; k++) {
          float n = k == 0 ? 34. : 71.; vec2 c = floor(q * n), f = fract(q * n);
          float r = hhStar(vec3(c, float(k))), size = px * n;
          vec2 at = vec2(hhStar(vec3(c, 3.)), hhStar(vec3(c, 7.))) * .7 + .15, o = f - at;
          float bright = r < (k == 0 ? .75 : .82) ? 0. : pow((r - .7) / .3, k == 0 ? 9. : 6.) * (k == 0 ? 1. : .45);
          sum += mix(vec3(1., .82, .62), vec3(.72, .85, 1.), hhStar(vec3(c, 9.))) * bright * exp(-dot(o, o) / (size * size));
        }
        return sum;
      }
      void main() {
        vec3 d = normalize(vD), s = normalize(vec3(HH_SUN.x, 0., HH_SUN.z));
        float u = .5 + atan(dot(d.xz, vec2(-s.z, s.x)), dot(d.xz, s.xz)) / 6.2831853;
        float v = (degrees(asin(clamp(d.y, -1., 1.))) + 4.) / 94.;
        vec3 c = texture2D(map, vec2(u, clamp(v, .001, .999))).rgb;
        c = min(c / max(1. - c, .02), 30.);
        if (uPower != 1.) c = pow(max(c, vec3(1e-4)), vec3(uPower));
        c *= uTint;
        if (uMoon > .5 && uPower != 1.) c += uDisc * hhStars(d) * .5 * smoothstep(.03, .4, d.y);
        c = mix(c, hhHaze(normalize(vec3(d.x, 0., d.z))), smoothstep(.085, .0, d.y) * .9);
        float a = dot(d, HH_SUN);
        if (uMoon > .5) {
          // A full moon, a little larger than life, with its seas.
          vec3 r = normalize(cross(HH_SUN, vec3(0., 1., 0.))); vec2 q = vec2(dot(d, r), dot(d, cross(r, HH_SUN))) / .0085;
          float sea = sin(q.x * 3.1 + 1.) * sin(q.y * 2.7 + q.x) * .5 + sin(q.x * 7. + 2.) * sin(q.y * 6.) * .25;
          c += uDisc * uGlow * (step(0., a) * smoothstep(1.03, .97, length(q)) * (130. - 45. * sea) + 5. * pow(max(a, 0.), 900.) + .5 * pow(max(a, 0.), 60.));
        } else c += uDisc * uGlow * (smoothstep(.99996, .99999, a) * 900. + 3. * pow(max(a, 0.), 900.) + .6 * pow(max(a, 0.), 60.));
        gl_FragColor = vec4(c, 1.);
      }`,
  });
  const m = new Mesh(new SphereGeometry(1, 48, 24), mat);
  m.frustumCulled = false; m.renderOrder = 10; m.name = 'sky'; // last, so only the open sky is shaded
  return m;
}
