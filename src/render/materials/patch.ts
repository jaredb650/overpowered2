import * as THREE from 'three';
import { Gore6 } from '../../core/gore6';
import { Gore12 } from '../../core/gore12';
import type { EngineUniforms } from '../engine';

/**
 * Injects the engine's lighting into MeshStandardMaterial programs: baked light volume, moon shadow,
 * reflection occlusion and baked specular. Everything is derived in the fragment shader from
 * vViewPosition and opCamToWorld, which is why the same patch works in the viewmodel scene, on skinned
 * meshes and on instanced meshes without any vertex-shader changes.
 */

const PARS_COMMON = /* glsl */ `
uniform mat4 opCamToWorld;
uniform vec4 opWetFocus;
#ifndef OPAQUE
uniform highp sampler2D opFogTex;
uniform vec2 opTargetSize;
uniform float opViewPass;
#endif
`;

const PARS_LIGHTING = /* glsl */ `
uniform highp sampler3D opVol0;
uniform highp sampler3D opVol1;
uniform highp sampler3D opVol2;
uniform highp sampler3D opVol3;
uniform vec3 opVolOrigin;
uniform vec3 opVolInvSize;
uniform vec2 opVolInfo;
uniform highp sampler2DShadow opShadowS;
uniform highp sampler2DShadow opShadowD;
uniform mat4 opShadowMatS;
uniform mat4 opShadowMatD;
uniform vec4 opShadowInfo;
uniform float opShadowAmount;
uniform vec3 opAmbientFloor;
uniform vec3 opSurfaceFloor;
uniform float opBakedLightScale;
uniform vec3 opMoonDir;
uniform int opActiveLights;
uniform int opPoolLights;
uniform int opShadowTaps;

// Ordered with the 4 widest compass-spread taps first so 8-tap PCF can early-out when all 4 agree.
const vec2 OP_PCF[8] = vec2[8](
  vec2(-0.840, 0.074), vec2(0.962, 0.195), vec2(-0.521, -0.857), vec2(0.385, 0.757),
  vec2(-0.326, -0.406), vec2(0.422, -0.312), vec2(-0.203, 0.621), vec2(0.185, -0.893)
);

float opPcf(highp sampler2DShadow map, vec3 c, float radius) {
  if (opShadowTaps <= 1) return texture(map, c);
  if (opShadowTaps == 2) {
    return 0.5 * (
      texture(map, vec3(c.xy + OP_PCF[0] * radius, c.z)) +
      texture(map, vec3(c.xy + OP_PCF[1] * radius, c.z))
    );
  }
  float sum =
    texture(map, vec3(c.xy + OP_PCF[0] * radius, c.z)) +
    texture(map, vec3(c.xy + OP_PCF[1] * radius, c.z)) +
    texture(map, vec3(c.xy + OP_PCF[2] * radius, c.z)) +
    texture(map, vec3(c.xy + OP_PCF[3] * radius, c.z));
  if (opShadowTaps <= 4) return sum * 0.25;
  if (sum <= 0.001) return 0.0;
  if (sum >= 3.999) return 1.0;
  sum +=
    texture(map, vec3(c.xy + OP_PCF[4] * radius, c.z)) +
    texture(map, vec3(c.xy + OP_PCF[5] * radius, c.z)) +
    texture(map, vec3(c.xy + OP_PCF[6] * radius, c.z)) +
    texture(map, vec3(c.xy + OP_PCF[7] * radius, c.z));
  return sum * 0.125;
}

float opMoonVisibility(vec3 wp, vec3 wn) {
  float vis = 1.0;
  vec3 s = (opShadowMatS * vec4(wp + wn * (opShadowInfo.z * 1.6), 1.0)).xyz;
  if (s.x > 0.0 && s.x < 1.0 && s.y > 0.0 && s.y < 1.0 && s.z < 1.0) vis = opPcf(opShadowS, s, opShadowInfo.x * 1.6);
  // Already in full shadow, or dynamic shadow map disabled, so skip the dynamic lookup.
  if (vis > 0.0 && opShadowInfo.y > 0.0) {
    vec3 d = (opShadowMatD * vec4(wp + wn * (opShadowInfo.w * 1.6), 1.0)).xyz;
    if (d.x > 0.0 && d.x < 1.0 && d.y > 0.0 && d.y < 1.0 && d.z < 1.0) vis = min(vis, opPcf(opShadowD, d, opShadowInfo.y * 1.6));
  }
  return mix(1.0, vis, opShadowAmount);
}
`;

/** Runs before three's light loop, where geometryPosition is not yet declared. */
const WORLD_POSITION = /* glsl */ `
#ifdef OP_WORLD_SURF
vec3 opWP = opPos;
vec3 opWN = opViewPass > 0.5 ? (opCamRot * normal) : opNrm;
#else
mat3 opCamRot = mat3(opCamToWorld);
vec3 opWP = (opCamToWorld * vec4(-vViewPosition, 1.0)).xyz;
vec3 opWN = opCamRot * normal;
#endif
// A surface turned away from the moon gets none of its light, so the answer cannot matter. That is a third of
// the pixels on most views, and shadow lookups are the dearest thing here.
float opMoonVis = receiveShadow && opShadowAmount > 0.0 && dot(opWN, opMoonDir) > 0.0 ? opMoonVisibility(opWP, opWN) : 1.0;
`;

const VOLUME_LIGHTING = /* glsl */ `
{
  vec3 opUvw = (opWP + opWN * opVolInfo.y - opVolOrigin) * opVolInvSize;
  vec4 opV0 = texture(opVol0, opUvw);
  vec3 opC0 = opV0.rgb * opBakedLightScale;
  // L1 volumes are stored normalized to [-1, 1] over 2 * c0 as RGBA8 (127 = exact zero).
  // Keep them normalized here so Geomerics R = length(L1)/(2*c0) needs no scale+divide round-trip.
  const float opDecScale = 255.0 / 127.0;
  vec3 opNr = texture(opVol1, opUvw).xyz * opDecScale - 1.0;
  vec3 opNg = texture(opVol2, opUvw).xyz * opDecScale - 1.0;
  vec3 opNb = texture(opVol3, opUvw).xyz * opDecScale - 1.0;

  // Non-linear L1 reconstruction (Geomerics), shared across both normal (diffuse) and reflection lookups.
  vec3 opShLen = vec3(length(opNr), length(opNg), length(opNb));
  vec3 opShInvLen = 1.0 / max(opShLen, vec3(1e-5));
  vec3 opShR = min(opShLen, vec3(0.98));
  vec3 opShP = 1.0 + 2.0 * opShR;
  vec3 opShA = (1.0 - opShR) / (1.0 + opShR);
  // Exact algebraic identity: (1 - (1-R)/(1+R)) * (2 + 2R) == 4R.
  vec3 opShScale = 4.0 * opShR;
  vec3 opShValid = step(vec3(1e-5), opShLen) * step(vec3(1e-6), opC0);
  vec3 opShFallback = max(opC0, vec3(0.0));

  vec3 opQn = max(0.5 + 0.5 * vec3(dot(opWN, opNr), dot(opWN, opNg), dot(opWN, opNb)) * opShInvLen, vec3(0.0));
  vec3 opDiffIrr = mix(opShFallback, opC0 * (opShA + opShScale * pow(opQn, opShP)), opShValid);

  // iblIrradiance rather than irradiance: it passes through three's multi-scatter split, so diffuse
  // gives up exactly the energy the specular lobe took.
  #ifdef OP_WORLD
  iblIrradiance = max(opDiffIrr, opSurfaceFloor * opBakedLightScale);
  #else
  iblIrradiance = max(opDiffIrr, opAmbientFloor * opBakedLightScale);
  #endif

  vec3 opR = opCamRot * reflect(-geometryViewDir, geometryNormal);
  vec3 opQr = max(0.5 + 0.5 * vec3(dot(opR, opNr), dot(opR, opNg), dot(opR, opNb)) * opShInvLen, vec3(0.0));
  vec3 opReflIrr = mix(opShFallback, opC0 * (opShA + opShScale * pow(opQr, opShP)), opShValid);

  float opSkyVis = opV0.a;
  // The sky is only reflected where the sky is visible. The rest of the reflection comes from the
  // volume itself, so metal indoors picks up the colour of the nearby lights instead of going black.
  // A smooth surface at a grazing angle would mirror the whole bright horizon, which turns wet
  // ground into pale sheets. Screen-space reflections fill in what is actually there.
  radiance *= smoothstep(0.02, 0.7, opSkyVis) * mix(0.42, 1.0, smoothstep(0.05, 0.3, material.roughness));
  #if defined(OP_SHEEN) && !defined(OP_RAIN)
  // At full strength the room's own light lies over polished stone like a veil and hides the chips in it.
  opReflIrr *= 0.3;
  #endif
  radiance += opReflIrr * RECIPROCAL_PI;
  #ifdef OP_RAIN
  // Wet ground seen at a low angle would lie under the same veil. Screen-space reflections draw the real lamps.
  radiance *= 0.25;
  #endif

  // Treats the volume's dominant direction as one soft light, which gives wet floors a real sheen
  // toward whatever lights the room.
  vec3 opW = opC0 * vec3(0.4252, 1.4304, 0.1444);
  vec3 opC1 = opNr * opW.r + opNg * opW.g + opNb * opW.b;
  float opLen = length(opC1);
  if (opLen > 1e-4) {
    vec3 opDom = opC1 / opLen;
    float opNdL = saturate(dot(opWN, opDom));
    if (opNdL > 0.0) {
      vec3 opDomView = opDom * opCamRot;
      // Capped, because the volume peaks right next to a lamp and glossy tile turns that into a hot spot.
      vec3 opDomCol = min(max(vec3(dot(opNr, opDom), dot(opNg, opDom), dot(opNb, opDom)) * (opC0 * 2.6), vec3(0.0)), vec3(3.0));
      #ifdef OP_SHEEN
      opDomCol *= OP_SHEEN;
      #endif
      PhysicalMaterial opSoft = material;
      #ifdef OP_RAIN
      // Sharper, a puddle draws the seams between the volume's cells as bright arcs.
      opSoft.roughness = max(material.roughness, 0.42);
      #else
      opSoft.roughness = max(material.roughness, 0.22);
      #endif
      reflectedLight.directSpecular += opDomCol * opNdL * BRDF_GGX(opDomView, geometryViewDir, geometryNormal, opSoft);
    }
  }
}
`;

/**
 * The scene target's alpha is unused by opaque geometry, so it carries 1 - reflectivity to the
 * screen-space reflection pass. Unpatched materials write 1 and stay out of it.
 */
const REFLECTIVITY = /* glsl */ `
#ifdef OPAQUE
if (material.roughness < 0.4) {
  float opNV = saturate(dot(geometryNormal, geometryViewDir));
  float opF0 = max(material.specularColorBlended.r, max(material.specularColorBlended.g, material.specularColorBlended.b));
  float op1m = 1.0 - opNV;
  float op1m2 = op1m * op1m;
  float opFres = opF0 + (1.0 - opF0) * (op1m2 * op1m2 * op1m);
  #if defined(OP_SHEEN) && !defined(OP_RAIN)
  // SceneLook.wet turns reflections up for rain. At full strength they would paint over the pattern of a polished floor.
  opFres *= 0.3;
  #endif
  gl_FragColor.a = 1.0 - opFres * (1.0 - smoothstep(0.06, 0.4, material.roughness));
} else {
  gl_FragColor.a = 1.0;
}
#endif
`;

/**
 * Post fog runs before transparent surfaces are drawn, so glass would otherwise stay crisp at any
 * distance. It takes the veil from the fog result behind it.
 */
const TRANSPARENT_FOG = /* glsl */ `
#ifndef OPAQUE
if (opViewPass < 0.5) {
  vec4 opFog = texture(opFogTex, gl_FragCoord.xy / opTargetSize);
  gl_FragColor.rgb *= opFog.a;
}
#endif
`;

function replaceRequired(source: string, anchor: string, replacement: string, label: string): string {
  if (!source.includes(anchor)) {
    console.warn(`[render] patch: anchor ${anchor} missing in ${label}; an earlier onBeforeCompile removed it`);
    return source;
  }
  return source.replace(anchor, replacement);
}

/**
 * The pool keeps a constant light count so shaders never recompile, and most slots are idle at zero colour.
 * three unrolls this loop, which puts eight copies of the BRDF in every lit shader. Kept as a real loop, a uniform
 * test skips idle slots before any per-pixel work and the program stays small enough to run with useful occupancy.
 */
const POINT_LIGHT_LOOP = /* glsl */ `
#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )
for ( int i = 0; i < NUM_POINT_LIGHTS; i ++ ) {
  if ( i >= opActiveLights && i < opPoolLights ) {
    if ( NUM_POINT_LIGHTS <= opPoolLights ) break;
    continue;
  }
  if ( pointLights[ i ].color == vec3( 0.0 ) ) continue;
  getPointLightInfo( pointLights[ i ], geometryPosition, directLight );
  if ( directLight.visible ) RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
}
#endif
`;

// A co-op scene adds three friendTorches to the local torch and two headlamp
// spots. The teammate can stand close to a character even when our eye is far
// behind. Use the same response out to 3 m from the surface, fading by 5 m.
const TEAM_SPOT = Gore6.sync ? /* glsl */ `
      #if NUM_SPOT_LIGHTS >= 6
        vec3 toLamp = spotLight.position - geometryPosition;
        closeBeam = max(closeBeam, 1.0 - smoothstep(9.0, 25.0, dot(toLamp, toLamp)));
      #endif` : '';

// A bright reflection immediately behind a small wet piece bleeds
// across its silhouette in bloom. Shoulder only that nearby patch of
// world light. The lamp, scene exposure and other light passes stay put.
const WET_SPOT = Gore12.readable ? /* glsl */ `
  #elif defined(OP_WORLD_SURF)
    if (opWetFocus.w > 0.0 && directLight.visible && opViewPass < 0.5 &&
        spotLight.coneCos > 0.9 && spotLight.decay == 1.0) {
      vec3 offset = opWP - opWetFocus.xyz;
      float weight = opWetFocus.w * (1.0 - smoothstep(0.09, 0.49, dot(offset, offset)));
      weight *= 1.0 - smoothstep(2.25, 4.0, dot(spotLight.position, spotLight.position));
      float peak = max(directLight.color.r, max(directLight.color.g, directLight.color.b));
      float excess = max(0.0, peak - 7.0);
      directLight.color *= 1.0 - weight * excess * excess / (max(peak, 7.0) * (excess + 2.5));
    }` : '';

/** three's light loops with the moon shadow, and the point loop above in place of its own. */
function lightLoopChunk(): string {
  const chunk = THREE.ShaderChunk.lights_fragment_begin.replace(
    'getDirectionalLightInfo( directionalLight, directLight );',
    'getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= opMoonVis;',
  );
  const start = chunk.indexOf('#if ( NUM_POINT_LIGHTS > 0 ) && defined( RE_Direct )');
  const end = chunk.indexOf('#endif', chunk.indexOf('#pragma unroll_loop_end', start)) + '#endif'.length;
  // The weapon light is one spotlight, dark or out of its cone for most pixels: skip the BRDF there, as the point loop does.
  const call = chunk.indexOf('RE_Direct(', chunk.indexOf('#if ( NUM_SPOT_LIGHTS > 0 )'));
  const spot = `${chunk.slice(end, call)}
  #ifdef OP2_CLOSE_SPOT
    // Tight, linear-falloff beams only. Leave the wide headlamp and the Sump lamp alone.
    if ( directLight.visible && OP2_CLOSE_SPOT && spotLight.coneCos > 0.9 && spotLight.decay == 1.0 ) {
      float peak = max(directLight.color.r, max(directLight.color.g, directLight.color.b));
      float excess = max(0.0, peak - 10.0);
      // Preserve the beam's colour and slope up to 10, then approach 13 before the surface reflects it.
      float closeBeam = 1.0 - smoothstep(2.25, 4.0, dot(spotLight.position, spotLight.position));${TEAM_SPOT}
      directLight.color *= 1.0 - closeBeam * excess * excess / (max(peak, 10.0) * (excess + 3.0));
    }${WET_SPOT}
  #endif
  if ( directLight.visible ) ${chunk.slice(call)}`;
  return `${chunk.slice(0, start)}${POINT_LIGHT_LOOP}${spot}`;
}

function envChunk(): string {
  // The viewmodel camera sits at its own origin, so three's viewMatrix would freeze reflections on
  // the gun. opCamToWorld is the main camera in both passes.
  return THREE.ShaderChunk.envmap_physical_pars_fragment
    .replaceAll('transformDirectionByInverseViewMatrix( reflectVec, viewMatrix )', '( mat3( opCamToWorld ) * reflectVec )')
    .replaceAll('transformDirectionByInverseViewMatrix( retroVec, viewMatrix )', '( mat3( opCamToWorld ) * retroVec )')
    .replaceAll('transformNormalByInverseViewMatrix( normal, viewMatrix )', '( mat3( opCamToWorld ) * normal )');
}

export type ShaderHook = (shader: THREE.WebGLProgramParametersWithUniforms, renderer: THREE.WebGLRenderer) => void;

export type PatcherUniforms = EngineUniforms & {
  opActiveLights: { value: number };
  opPoolLights: { value: number };
};

export class MaterialPatcher {
  private readonly patched = new WeakSet<THREE.Material>();
  private readonly loopChunk = lightLoopChunk();
  private readonly envPars = envChunk();
  private readonly opShadowTaps: { value: number };

  constructor(private readonly uniforms: PatcherUniforms, shadowTaps = 4) {
    this.opShadowTaps = { value: Math.max(1, Math.min(8, Math.round(shadowTaps))) };
  }

  /** Updates the PCF tap count uniform in place without recompiling any shader. */
  setShadowTaps(taps: number): void {
    this.opShadowTaps.value = Math.max(1, Math.min(8, Math.round(taps)));
  }

  inject(shader: THREE.WebGLProgramParametersWithUniforms, label: string): void {
    Object.assign(shader.uniforms, this.uniforms);
    shader.uniforms.opShadowTaps = this.opShadowTaps;
    let f = shader.fragmentShader;
    f = replaceRequired(f, '#include <common>', `#include <common>\n${PARS_COMMON}`, label);
    f = replaceRequired(f, '#include <envmap_physical_pars_fragment>', this.envPars, label);
    f = replaceRequired(f, '#include <lights_physical_pars_fragment>', `#include <lights_physical_pars_fragment>\n${PARS_LIGHTING}`, label);
    f = replaceRequired(f, '#include <lights_fragment_begin>', `${WORLD_POSITION}\n${this.loopChunk}`, label);
    f = replaceRequired(f, '#include <lights_fragment_maps>', `#include <lights_fragment_maps>\n${VOLUME_LIGHTING}`, label);
    f = replaceRequired(f, '#include <opaque_fragment>', `#include <opaque_fragment>\n${REFLECTIVITY}\n${TRANSPARENT_FOG}`, label);
    shader.fragmentShader = f;
  }

  /**
   * Layers the engine on top of whatever onBeforeCompile the material has, or gets later. Assignments
   * after patch() go through an accessor, so the character agent can set its hook in either order.
   */
  apply<T extends THREE.MeshStandardMaterial>(material: T, surfaceHook?: ShaderHook, key = ''): T {
    if (this.patched.has(material)) return material;
    this.patched.add(material);
    let userHook = material.onBeforeCompile;
    let userKey = material.customProgramCacheKey;
    const self = this;
    const wrapped = function (this: unknown, shader: THREE.WebGLProgramParametersWithUniforms, renderer: THREE.WebGLRenderer) {
      userHook.call(material, shader, renderer);
      surfaceHook?.(shader, renderer);
      self.inject(shader, material.name || material.type);
    };
    // The default key is the hook's source text, and here that would read back `wrapped` for every
    // material. Two different hooks would then share one program, so it has to come from the user's hook.
    const wrappedKey = () => `op2:${key}:${userKey === defaultKey ? userHook.toString() : userKey.call(material)}`;
    Object.defineProperty(material, 'onBeforeCompile', {
      configurable: true,
      get: () => wrapped,
      set: (fn: typeof userHook) => {
        userHook = fn;
        material.needsUpdate = true;
      },
    });
    Object.defineProperty(material, 'customProgramCacheKey', {
      configurable: true,
      get: () => wrappedKey,
      set: (fn: typeof userKey) => {
        userKey = fn;
        material.needsUpdate = true;
      },
    });
    material.needsUpdate = true;
    return material;
  }
}

const defaultKey = THREE.Material.prototype.customProgramCacheKey;
