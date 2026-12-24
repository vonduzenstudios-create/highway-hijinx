import { ShaderChunk } from 'three';
import { BRIDGE } from '../world/road';
import { HAZE } from './sky';

let done = false;

/** Changes to three's own shader code that every material in the game should get. Call before any material compiles. */
export function patchChunks(): void {
  if (done) return;
  done = true;
  const C = ShaderChunk as Record<string, string>;
  const { under, halfWidth, reach } = BRIDGE;
  // Haze takes its colour from the direction looked in, and thins out for things close by.
  C.fog_pars_vertex = '#ifdef USE_FOG\n varying float vFogDepth; varying vec3 vFogDir;\n#endif';
  C.fog_vertex = '#ifdef USE_FOG\n vFogDepth = length(mvPosition.xyz); vFogDir = (vec4(mvPosition.xyz, 0.) * viewMatrix).xyz;\n#endif';
  C.fog_pars_fragment = `#ifdef USE_FOG\n uniform vec3 fogColor; varying float vFogDepth; varying vec3 vFogDir;\n uniform float fogDensity;\n${HAZE}\n#endif`;
  C.fog_fragment = `#ifdef USE_FOG
    vec3 hhFd = normalize(vFogDir);
    float fogFactor = 1. - exp(-fogDensity * max(0., vFogDepth - 8.));
    gl_FragColor.rgb = mix(gl_FragColor.rgb, hhHaze(normalize(vec3(hhFd.x, max(0., hhFd.y), hhFd.z))), fogFactor);
  #endif`;
  // Skylight does not reach under the bridge. The share of open sky lost to the deck above.
  C.lights_pars_begin += /* glsl */ `
    float hhBridgeShade(vec3 w) {
      float up = ${under.toFixed(2)} - w.y;
      if (up < 0. || abs(w.x) > ${(reach + 10).toFixed(1)}) return 1.;
      up += .35;
      float a = atan((${halfWidth.toFixed(2)} - w.z) / up), b = atan((-${halfWidth.toFixed(2)} - w.z) / up);
      return mix(1., .16, clamp((sin(a) - sin(b)) * .5, 0., 1.));
    }`;
  C.aomap_fragment += /* glsl */ `
    #ifdef STANDARD
    {
      float hhS = hhBridgeShade((vec4(-vViewPosition, 0.) * viewMatrix).xyz + cameraPosition);
      reflectedLight.indirectDiffuse *= hhS; reflectedLight.indirectSpecular *= hhS;
      #ifdef USE_CLEARCOAT
        clearcoatSpecularIndirect *= hhS;
      #endif
    }
    #endif`;
  // A mirror-like highlight can overflow the picture and turn black. Keep every pixel finite.
  C.opaque_fragment += '\n gl_FragColor.rgb = clamp(gl_FragColor.rgb, vec3(0.), vec3(90.)); if (gl_FragColor.r != gl_FragColor.r) gl_FragColor.rgb = vec3(90.);';
}
