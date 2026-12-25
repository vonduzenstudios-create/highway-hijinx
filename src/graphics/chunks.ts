import { ShaderChunk, ShaderLib } from 'three';
import { BEND, ROAD_BEND } from '../world/bend';
import { BRIDGE, PERIOD } from '../world/road';
import { HAZE } from './sky';

let done = false;

/**
 * True for not-a-number. Asks for the bits: `x != x` and `!(x < y)` say the same, but graphics drivers may assume
 * that numbers are numbers and drop such tests, and then broken pixels reach the screen as black squares.
 */
export const BROKEN = /* glsl */ `
bool hhBroken(vec4 c) { return any(greaterThan(floatBitsToUint(c) & 0x7fffffffu, uvec4(0x7f800000u))); }
`;

/** Replaces text that must be there, so a new version of three cannot quietly undo a change. */
function swap(chunk: string, from: string, to: string): string {
  const s = (ShaderChunk as Record<string, string>)[chunk];
  if (s.split(from).length !== 2) throw new Error(`three's ${chunk} changed: "${from}" not found once`);
  return s.replace(from, () => to);
}

/** Changes to three's own shader code that every material in the game should get. Call before any material compiles. */
export function patchChunks(): void {
  if (done) return;
  done = true;
  const C = ShaderChunk as Record<string, string>;
  const { under, halfWidth, reach } = BRIDGE;
  // The road bends on a drive. Shadow maps are drawn from the straight world, and looked up there, so their shaders go without.
  C.common += BEND + BROKEN;
  for (const [k, s] of Object.entries(ShaderLib)) if (!['depth', 'distance', 'shadow'].includes(k)) (s.uniforms as Record<string, object>).hhRoad = ROAD_BEND;
  C.project_vertex = swap('project_vertex', 'mvPosition = modelViewMatrix * mvPosition;', `float hhRoadZ = (modelMatrix * mvPosition).z;
    mvPosition = modelViewMatrix * mvPosition; mvPosition.xyz += mat3(viewMatrix) * hhBend(hhRoadZ);`);
  // Haze takes its colour from the direction looked in, and thins out for things close by.
  C.fog_pars_vertex = '#ifdef USE_FOG\n varying float vFogDepth; varying vec3 vFogDir;\n#endif';
  C.fog_vertex = '#ifdef USE_FOG\n vFogDepth = length(mvPosition.xyz); vFogDir = (vec4(mvPosition.xyz, 0.) * viewMatrix).xyz;\n#endif';
  C.fog_pars_fragment = `#ifdef USE_FOG\n uniform vec3 fogColor; varying float vFogDepth; varying vec3 vFogDir;\n uniform float fogDensity;\n${HAZE}\n#endif`;
  C.fog_fragment = `#ifdef USE_FOG
    vec3 hhFd = normalize(vFogDir);
    float fogFactor = 1. - exp(-fogDensity * max(0., vFogDepth - 8.));
    gl_FragColor.rgb = mix(gl_FragColor.rgb, hhHaze(normalize(vec3(hhFd.x + 1e-5, max(0., hhFd.y), hhFd.z))), fogFactor);
  #endif`;
  // Where a leaf fills the pixels around, its cover does not change and three divides by zero.
  C.alphatest_fragment = swap('alphatest_fragment', 'alphaTest + fwidth( diffuseColor.a )', 'alphaTest + max(1e-4, fwidth(diffuseColor.a))');
  // Skylight does not reach under the bridge. The share of open sky lost to the deck above.
  C.lights_pars_begin += /* glsl */ `
    float hhBridgeShade(vec3 w) {
      float up = ${under.toFixed(2)} - w.y;
      // A little slack, because the girders' own undersides sit at exactly 0.
      w.z -= ${PERIOD.toFixed(1)} * floor(w.z / ${PERIOD.toFixed(1)} + .5);
      if (up < .03 || abs(w.x) > ${(reach + 10).toFixed(1)}) return 1.;
      up += .35;
      float a = atan((${halfWidth.toFixed(2)} - w.z) / up), b = atan((-${halfWidth.toFixed(2)} - w.z) / up);
      return mix(1., .16, clamp((sin(a) - sin(b)) * .5, 0., 1.));
    }`;
  C.aomap_fragment += /* glsl */ `
    #ifdef STANDARD
    {
      vec3 hhWp = (vec4(-vViewPosition, 0.) * viewMatrix).xyz + cameraPosition;
      float hhS = hhBridgeShade(hhWp - hhBend(hhWp.z));
      reflectedLight.indirectDiffuse *= hhS; reflectedLight.indirectSpecular *= hhS;
      #ifdef USE_CLEARCOAT
        clearcoatSpecularIndirect *= hhS;
      #endif
    }
    #endif`;
  // A sunlit surface shades itself in a fine weave unless its lookup starts further out than one blurred shadow pixel.
  // Those pixels are about 3 cm near the camera and 11 cm far off, so measure them per cascade instead of using one offset.
  // Always step toward the sun: torn sheet metal is often lit on its inner side, where the normal points away.
  C.shadowmap_pars_fragment = swap('shadowmap_pars_fragment', 'sunShadowMatrix[ cascadeOffset + i ] * shadowWorldPosition',
    'sunShadowMatrix[ cascadeOffset + i ] * (shadowWorldPosition + vec4(hhShadowLift(sunShadowMatrix[ cascadeOffset + i ], vec2(textureSize(shadowMap, 0)), sunLightShadow.shadowRadius, vSunShadowWorldNormal), 0.))');
  C.shadowmap_pars_fragment = swap('shadowmap_pars_fragment', 'float getSunShadow(', /* glsl */ `
    vec3 hhShadowLift(mat4 m, vec2 size, float blur, vec3 n) {
      vec3 across = vec3(m[0][0], m[1][0], m[2][0]), along = normalize(vec3(m[0][2], m[1][2], m[2][2]));
      float pixel = 1. / (length(across) * size.x), c = dot(n, along);
      return n * (c > 0. ? -1. : 1.) * (.01 + pixel * (blur + 1.) * sqrt(max(0., 1. - c * c)));
    }
    float getSunShadow(`);
  // One look at the shadow map instead of five. The card still blends its four nearest pixels.
  const five = /shadow = \(\s*texture\([\s\S]*?\) \* 0\.2;/.exec(C.shadowmap_pars_fragment)?.[0];
  if (!five) throw new Error("three's shadowmap_pars_fragment changed: the five taps were not found");
  C.shadowmap_pars_fragment = swap('shadowmap_pars_fragment', five, `\n#ifdef HH_SIMPLE\n shadow = texture(shadowMap, shadowCoord.xyz);\n#else\n ${five}\n#endif\n`);
  // Matte things on weak chips: sunlight, skylight, and a trace of sky in place of real reflections.
  C.lights_physical_fragment = `#ifndef HH_MATTE\n${C.lights_physical_fragment}\n#endif`;
  C.lights_fragment_begin = /* glsl */ `#ifdef HH_MATTE
    vec3 geometryViewDir = normalize(vViewPosition);
    IncidentLight directLight;
    getSunLightInfo(sunLights[0], directLight);
    #ifdef USE_SHADOWMAP
      if (receiveShadow) directLight.color *= getSunShadow(sunShadowMap[0], sunLightShadows[0], 0);
    #endif
    vec3 hhSky = getIBLIrradiance(normal) * RECIPROCAL_PI;
    reflectedLight.directDiffuse = diffuseColor.rgb * directLight.color * (saturate(dot(normal, directLight.direction)) * RECIPROCAL_PI);
    reflectedLight.indirectDiffuse = diffuseColor.rgb * hhSky;
    reflectedLight.indirectSpecular = hhSky * .04;
  #else\n${C.lights_fragment_begin}\n#endif`;
  for (const k of ['lights_fragment_maps', 'lights_fragment_end']) C[k] = `#ifndef HH_MATTE\n${C[k]}\n#endif`;
  // A mirror-like highlight can overflow the picture, and a slip in the lighting can give no number at all. Keep every pixel finite.
  C.opaque_fragment += '\n if (hhBroken(gl_FragColor)) gl_FragColor = hhBroken(diffuseColor) ? vec4(vec3(.05), opacity) : vec4(diffuseColor.rgb * .4, diffuseColor.a);\n gl_FragColor.rgb = clamp(gl_FragColor.rgb, vec3(0.), vec3(90.));';
}
