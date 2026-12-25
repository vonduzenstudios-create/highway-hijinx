import { inAir } from './air';

/** Seconds a wiper takes for one sweep up and down: rain, snow, hail. */
const SWEEP = `(${inAir('snow')} > 0. ? 1.7 : ${inAir('hail')} > 0. ? .95 : 1.3)`;
/** Does something fall that calls for wipers? */
export const FALLS = `(${inAir('rain')} + ${inAir('snow')} + ${inAir('hail')} > 0.)`;

/** What weather leaves on cars. Goes after the noise of `carMaterial.ts`. */
export const WET_HEAD = /* glsl */ `
uniform vec4 uWipe;    // height of the wipers' pivots, metres they are spread out by, slope of the screen, metres to the bow
/** A bump along a surface, from the two directions of hhFlat() back into the car's frame. */
vec3 hhLift(vec2 g, vec3 n) { n = abs(n); return n.y > max(n.x, n.z) ? vec3(g.x, 0., g.y) : n.x > n.z ? vec3(0., g.y, g.x) : vec3(g, 0.); }
/** Round drops, one in a cell at most. Where in the drop a place lies (x, y), and how thick it is there (z). 'born' is 1 for those that are there. */
vec3 hhBeads(vec2 q, float share, float seed) {
  vec2 c = floor(q); float r = hhH(c + seed); if (r > share) return vec3(0.);
  float s = hhH(c + seed + 5.7), R = .16 + .30 * s * s; vec2 o = fract(q) - .5 - (vec2(hhH(c + seed + 2.1), hhH(c + seed + 8.3)) - .5) * (1. - 2. * R);
  o.y *= .86; float d = dot(o, o) / (R * R); return d > 1. ? vec3(0.) : vec3(o / R, sqrt(1. - d));
}
/** Wipers. x: seconds since one passed, 99 where none does. y: is this the blade itself? */
vec2 hhWipe(vec3 p) {
  float age = 99., blade = 0., T = ${SWEEP}, t = fract(${inAir('time')} / T + vState.w * .137), now = (.5 - .5 * cos(6.2832 * t)) * 1.62;
  for (int i = 0; i < 2; i++) {
    vec2 d = vec2((i == 0 ? .62 : 0.) * uWipe.y - p.x, (p.y - uWipe.x) * uWipe.z); float r = length(d), a = atan(d.y, d.x), L = .6 * uWipe.y;
    if (r > L || a < -.02 || a > 1.66) { if (r < L + .02) blade = max(blade, 0.); continue; }
    float up = acos(clamp(1. - 2. * a / 1.62, -1., 1.)) / 6.2832; age = min(age, min(fract(t - up), fract(t + up)) * T);
    blade = max(blade, smoothstep(.0058, .0036, abs(a - now) * r) * smoothstep(L, L - .004, r));
  }
  return vec2(age, blade);
}
`;

/** Water and snow on the body. */
export const WET_SHELL = /* glsl */ `
  if (${inAir('wet')} + ${inAir('white')} > 0. && !(ax < uSize.y - .12 && p.y < uCab.x + .3 && p.z > uCab.y && p.z < uCab.z - .25) && !inside && !back && kind != ${'KIND_LAMP'}) {
    float top = normalize(vRestN).y;
    if (${inAir('wet')} > 0.) {
      float w = ${inAir('wet')}; hhRough = mix(hhRough, min(hhRough, .3), w * .7); col *= mix(1., .82, w * (1. - hhCoat));
      #ifndef HH_SIMPLE
        // Beads stand on wax and glitter; most of them only from close by.
        float seen = hhSeen(95.);
        if (skin && seen > 0. && ${inAir('snow')} <= 0.) { vec2 q = hhFlat(p, vRestN); vec3 b = hhBeads(q * 95., .55 * w, 1.) ; if (b.z <= 0.) b = hhBeads(q * 46., .3 * w, 4.); hhBump -= hhLift(b.xy, vRestN) * .5 * seen * step(.01, b.z); hhCoat *= 1. - .8 * step(.01, b.z) * seen; hhRough = mix(hhRough, .07, step(.01, b.z) * seen); }
      #endif
    }
    if (${inAir('white')} > 0.) {
      // It stays on roof and boot, melts off the warm bonnet, and cakes the lower sides and the tail with slush.
      float n = hhNoise(p * vec3(3.1, 2., 2.3)) * .6 + hhNoise(p * vec3(12., 6., 10.)) * .4, lies = smoothstep(.5, .86, top) * (abs(vKind.x - 1.) < .5 ? .42 : .8) * smoothstep(0., .12, vEdge.x + .03 * n) * ${inAir('white')};
      float a = smoothstep(n - .1, n + .1, lies * 1.05 - .04) * step(.01, lies);
      float low = ${inAir('white')} * smoothstep(uSize.w + .75, uSize.w, p.y + .5 * n) * (top < .4 ? .75 : 0.) + ${inAir('white')} * step(vRestN.z, -.6) * smoothstep(.45, .7, n) * .5;
      col = mix(col, vec3(.40, .395, .39), low); hhCoat *= 1. - low; hhRough = mix(hhRough, .8, low); hhMetal *= 1. - low; hhFlake *= 1. - low; hhGlow *= 1. - low * .6;
      col = mix(col, vec3(.80, .82, .86), a); hhCoat *= 1. - a; hhRough = mix(hhRough, .8, a); hhMetal *= 1. - a; hhFlake *= 1. - a; hhGlow *= 1. - a;
      hhBump -= vec3(hhNoise(p * 14.) - .5, 0., hhNoise(p * 14. + 9.) - .5) * .5 * a;
    }
  }
`;

/** Drops and snow on whole panes, and the wipers. Inside, a drop is a small lens that shows the world upside down. */
export const WET_GLASS = /* glsl */ `
  if (${FALLS} && vKind.y < KIND_LENS) {
    bool front = vEdge.y < 1.5, within = !gl_FrontFacing; vec2 wipe = front ? hhWipe(p) : vec2(99., 0.);
    vec2 q = front || vEdge.y < 2.5 ? p.xy * vec2(1., uWipe.z) : p.zy; float t = ${inAir('time')};
    if (${inAir('snow')} > 0.) {
      // Flakes that stick and melt until the next sweep, and snow pushed into a rim where no blade gets to.
      float bare = wipe.x > 90. ? 1. : 0., lot = mix(.35, 1., ${inAir('snow')}) * mix(clamp(wipe.x / 1.7, 0., 1.) * .55, front ? 1. : .6, bare), t2 = floor(t * .6);
      vec3 b = hhBeads(q * 42., .6 * lot, 3. + t2 * (1. - bare)); if (b.z <= 0.) b = hhBeads(q * 95. + 7., .75 * lot, 9.);
      #ifndef HH_SIMPLE
        if (b.z <= 0.) b = hhBeads(q * 210., .8 * lot, 17.);
      #endif
      float n = hhNoise(vec3(q * 26., 3.)) * .6 + hhNoise(vec3(q * 90., 7.)) * .4, rim = front ? bare * smoothstep(.085, .02, vEdge.x + (n - .5) * .11) * mix(.6, 1., ${inAir('snow')}) : 0.;
      float a = max(mix(.18 * lot, smoothstep(0., .8, b.z) * .72, hhSeen(42.)), rim * .97);
      if (within) hhGlow = mix(hhGlow, vec3(${inAir('haze')}, hhAir[1], hhAir[2]) * (.62 + .3 * n), a);
      diffuseColor = mix(diffuseColor, vec4(within ? vec3(0.) : vec3(.8, .82, .86), 1.), a); hhRough = mix(hhRough, .8, a); hhCoat *= 1. - a;
    } else if (hhSeen(40.) > 0.) {
      float lot = max(${inAir('rain')}, .5 * ${inAir('wet')}), age = wipe.x > 90. ? 1. : clamp(wipe.x / 1.1, 0., 1.);
      // Every drop has its moment to land after a blade has passed, and the big ones run.
      float slot = floor(t * .5 + hhH(floor(q * 31.)) * 1.); vec2 slide = vec2(0., wipe.x > 90. ? t * .02 * hhH(vec2(floor(q.x * 31.), 3.)) : 0.);
      vec3 b = hhBeads((q + slide) * 31., .5 * lot * age, slot * .37); 
      #ifndef HH_SIMPLE
        if (b.z <= 0.) b = hhBeads(q * 74., .62 * lot * age, 11. + floor(t * 1.3 + hhH(floor(q * 74.)) * 3.)); if (b.z <= 0.) b = hhBeads(q * 150., .5 * lot * age, 23.) * hhSeen(150.);
      #endif
      float is = smoothstep(0., .35, b.z) * hhSeen(40.);
      if (within) {
        vec3 sky = vec3(${inAir('haze')}, hhAir[1], hhAir[2]) * 1.2 + vec3(1., .7, .4) * ${inAir('street')} * .03; float down = smoothstep(.75, -.65, b.y);
        hhGlow = mix(hhGlow, sky * mix(.22, 1.12, down) * (.55 + .45 * b.z), is); diffuseColor = mix(diffuseColor, vec4(0., 0., 0., .62), is);
      } else { hhBump -= hhLift(b.xy, vRestN) * .7 * is; diffuseColor.a = mix(diffuseColor.a, .3, is); }
    }
    if (wipe.y > 0.) { diffuseColor = mix(diffuseColor, vec4(.012, .012, .012, 1.), wipe.y); hhGlow *= 1. - wipe.y; hhRough = mix(hhRough, .6, wipe.y); hhCoat *= 1. - wipe.y; }
  }
`;
