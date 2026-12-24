import { BackSide, ClampToEdgeWrapping, LinearFilter, Mesh, ShaderMaterial, SphereGeometry, Vector3, type Texture } from 'three';

/** Direction to the sun: afternoon, behind the player and to the right. Its height must match SUN_ELEVATION in bake-assets.py. */
export const SUN = new Vector3(0.78, 0, 0.5).normalize().multiplyScalar(Math.cos(Math.PI / 5)).setY(Math.sin(Math.PI / 5));

const vec = (v: Vector3) => `vec3(${v.toArray().map((n) => n.toFixed(5)).join(',')})`;

/** Colour of the haze in a direction. Fog, the foot of the sky and the far hills share it, so they melt together. */
export const HAZE = /* glsl */ `
#define HH_SUN ${vec(SUN)}
vec3 hhHaze(vec3 d) {
  float s = max(0., dot(d, HH_SUN));
  return vec3(.50, .56, .68) * (.82 + .25 * s) + vec3(1., .82, .58) * (.12 * s * s * s + .5 * pow(s, 24.));
}`;

/** The photographed sky, with a sun disc that can be left out when the sky is used as a light source. */
export function makeSky(map: Texture): Mesh<SphereGeometry, ShaderMaterial> {
  map.generateMipmaps = false; map.minFilter = LinearFilter; map.wrapT = ClampToEdgeWrapping;
  const mat = new ShaderMaterial({
    side: BackSide, depthWrite: false, fog: false, toneMapped: false,
    uniforms: { map: { value: map }, uDisc: { value: 1 } },
    vertexShader: 'varying vec3 vD; void main() { vD = position; gl_Position = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.); gl_Position.z = gl_Position.w * .999999; }',
    fragmentShader: /* glsl */ `
      uniform sampler2D map; uniform float uDisc; varying vec3 vD;
      ${HAZE}
      void main() {
        vec3 d = normalize(vD), s = normalize(vec3(HH_SUN.x, 0., HH_SUN.z));
        float u = .5 + atan(dot(d.xz, vec2(-s.z, s.x)), dot(d.xz, s.xz)) / 6.2831853;
        float v = (degrees(asin(clamp(d.y, -1., 1.))) + 4.) / 94.;
        vec3 c = texture2D(map, vec2(u, clamp(v, .001, .999))).rgb;
        c = min(c / max(1. - c, .02), 30.);
        c = mix(c, hhHaze(normalize(vec3(d.x, 0., d.z))), smoothstep(.085, .0, d.y) * .9);
        float a = dot(d, HH_SUN);
        c += uDisc * vec3(1., .93, .8) * (smoothstep(.99996, .99999, a) * 900. + 3. * pow(max(a, 0.), 900.) + .6 * pow(max(a, 0.), 60.));
        gl_FragColor = vec4(c, 1.);
      }`,
  });
  const m = new Mesh(new SphereGeometry(1, 48, 24), mat);
  m.frustumCulled = false; m.renderOrder = 10; m.name = 'sky'; // last, so only the open sky is shaded
  return m;
}
