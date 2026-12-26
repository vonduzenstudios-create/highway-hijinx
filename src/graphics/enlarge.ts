/**
 * Enlarges the finished picture to the size of the canvas. Browsers do that by mixing neighbours, which blurs everything
 * and leaves steps along slanted edges. This finds out how the picture runs at each pixel and stretches its filter along
 * edges and lines, never across. Where there is no edge, which is most of a road and a sky, neighbours are mixed after all,
 * as that costs a sixth. The method is the first pass of AMD's FidelityFX Super Resolution 1.0 (MIT, see CREDITS.md).
 */
export const ENLARGE = /* glsl */ `
#define EDGE .08 // twice a brightness from 0 to 1, on the screen
varying vec2 vUv; uniform sampler2D tMap; uniform vec2 uSize; uniform float uSeed;
float bright(vec3 c) { return dot(c, vec3(.5, 1., .5)); }
// One of the four crosses around the place: up, left, middle, right, down.
void cross5(inout vec2 dir, inout float len, float w, float a, float b, float c, float d, float e) {
  vec2 g = vec2(d - b, e - a), most = max(max(abs(vec2(d, e) - c), abs(c - vec2(b, a))), 1e-4), k = clamp(abs(g) / most, 0., 1.);
  dir += g * w; len += dot(k, k) * w;
}
void tap(inout vec4 sum, vec2 at, vec2 dir, vec2 len, float lob, float end, vec3 c) {
  vec2 v = vec2(dot(at, dir), dot(at, vec2(-dir.y, dir.x))) * len;
  float d = min(dot(v, v), end), b = .4 * d - 1., a = lob * d - 1.;
  float w = (1.5625 * b * b - .5625) * a * a;
  sum += vec4(c, 1.) * w;
}
void main() {
  vec2 p = vUv * uSize - .5, f = floor(p), t = p - f; ivec2 o = ivec2(f), most = ivec2(uSize) - 1;
  #define AT(x, y) texelFetch(tMap, clamp(o + ivec2(x, y), ivec2(0), most), 0).rgb
  vec3 g = AT(0, 0), h = AT(1, 0), k = AT(0, 1), l = AT(1, 1), low = min(min(g, h), min(k, l)), high = max(max(g, h), max(k, l)), z = mix(mix(g, h, t.x), mix(k, l, t.x), t.y);
  if (bright(high - low) > EDGE) {
  vec3 b = AT(0, -1), c = AT(1, -1), e = AT(-1, 0), i = AT(2, 0), j = AT(-1, 1), m = AT(2, 1), n = AT(0, 2), q = AT(1, 2);
  float B = bright(b), C = bright(c), E = bright(e), G = bright(g), H = bright(h), I = bright(i), J = bright(j), K = bright(k), L = bright(l), M = bright(m), N = bright(n), Q = bright(q);
  vec2 dir = vec2(0.); float len = 0.;
  cross5(dir, len, (1. - t.x) * (1. - t.y), B, E, G, H, K);
  cross5(dir, len, t.x * (1. - t.y), C, G, H, I, L);
  cross5(dir, len, (1. - t.x) * t.y, G, J, K, L, N);
  cross5(dir, len, t.x * t.y, H, K, L, M, Q);
  float r = dot(dir, dir);
  dir = r < 3e-5 ? vec2(1., 0.) : dir * inversesqrt(max(r, 3e-5));
  len *= .5; len *= len;
  float stretch = 1. / max(abs(dir.x), abs(dir.y));
  vec2 size = vec2(1. + (stretch - 1.) * len, 1. - .5 * len);
  float lob = .5 - .29 * len, end = 1. / lob;
  vec4 sum = vec4(0.);
  #define TAP(x, y, z) tap(sum, vec2(x, y) - t, dir, size, lob, end, z);
  TAP(0., -1., b) TAP(1., -1., c) TAP(-1., 0., e) TAP(0., 0., g) TAP(1., 0., h) TAP(2., 0., i)
  TAP(-1., 1., j) TAP(0., 1., k) TAP(1., 1., l) TAP(2., 1., m) TAP(0., 2., n) TAP(1., 2., q)
  // The filter overshoots a little beside edges, which looks sharp. It must not leave the range of the four pixels around.
  z = clamp(sum.rgb / sum.w, low, high);
  }
  float grain = fract(52.9829189 * fract(dot(gl_FragCoord.xy + uSeed * 5.588, vec2(.06711056, .00583715)))) - .5;
  gl_FragColor = vec4(z + grain * (.012 + .008 * (1. - z)), 1.);
}`;
