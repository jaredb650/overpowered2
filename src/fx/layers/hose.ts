import * as THREE from 'three';
import { CONTACT_FRAGMENT } from '../contactVisibility';
import type { MaterialLibrary } from '../../core/contracts';
import { DevFlags } from '../../core/devflags';
import { Gore6 } from '../../core/gore6';
import { COMMON_VERT, OUTPUT_FRAG } from '../gpu/glsl';
import { FIRE } from '../palette';
import { ORDER, type FxUniforms } from './shared';

/**
 * The Kiln's stream: one camera-facing ribbon through the chain of napalm globs, rebuilt on the CPU each frame it is
 * fired. Unlike the particle rings this is the shape of the whole hose at once, so it bends as the aim swings and the
 * liquid in it is one rope, not a row of puffs. One draw call, and none while nothing is in the air.
 *
 * The texture rides on the glob serial, so the burning liquid is seen to move with the stream. A fresh stretch is a
 * narrow white-hot rope; an old one is wide, torn and red, the fire that wraps it having taken over.
 *
 *   position  world xyz        aS  across (-1..1), glob serial, age seconds, unused / half-width (blood)
 */
const SUB = 3;
/** Chain points the ribbon can take: every glob and the nozzle of the player's own stream, and of the friends' drawn here in co-op. */
const MAX_IN = 176;
const STRIDE = 6;
/** Blood chain stride: x, y, z, age, serial, breakFlag, push. Keeps Kiln's 6-float format untouched. */
export const BLOOD_STRIDE = 7;
/** Distance from the wound over which the arterial jet tapers out from `WOUND_TAPER_MIN` to full width (m). */
export const WOUND_TAPER_LEN = 0.03;
/** Width fraction right at the wound opening before swelling to full jet width over `WOUND_TAPER_LEN`. */
export const WOUND_TAPER_MIN = 0.4;
/** `Flames` packs a glob's stream look (`0..5`, weapons/kilnMods.ts `STREAMS`) above this in the serial slot. */
const LOOK_STEP = 4096;

const VERT = /* glsl */ `
attribute vec4 aS;
varying vec4 vS;
varying float vFog;
${COMMON_VERT}

void main() {
  vec4 view = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * view;
  float d = -view.z;
  vFog = (1.0 - exp(-uFogDensity * uFogDensity * d * d)) * uFogAmount;
  vS = aS;
}
`;

const FRAG = /* glsl */ `
uniform float uTime;
uniform vec3 uFogColor;
uniform vec3 uRed;
uniform vec3 uOrange;
uniform vec3 uAmber;
uniform vec3 uYellow;
varying vec4 vS;
varying float vFog;

float hash21(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453123); }
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash21(i), b = hash21(i + vec2(1.0, 0.0)), c = hash21(i + vec2(0.0, 1.0)), d = hash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

void main() {
  float look = floor(vS.w + 0.5);
  float fuel = mod(look, 3.0);
  float k = clamp(vS.z / 1.15, 0.0, 1.0);
  // Rides with the liquid (one glob is a thirtieth of a second of hose), and boils in place on top of that.
  float n = vnoise(vec2(vS.y * 0.7, vS.x * 1.6)) * 0.55
    + vnoise(vec2(vS.y * 1.9 - uTime * 6.0, vS.x * 3.1 + uTime * 2.3)) * 0.3
    + vnoise(vec2(vS.y * 4.3, vS.x * 6.0 - uTime * 9.0)) * 0.15;

  // Keep the liquid continuous at the source. The hot thread wanders and frays downstream.
  float x = abs(vS.x + (n - 0.5) * (0.12 + 0.54 * k));
  if (fuel > 0.5 && fuel < 1.5) {
    // Gel thickener: heavier, lumpier dark-crimson and burnt-amber viscous rope that stays opaque and cohesive.
    float lump = vnoise(vec2(vS.y * 0.52, 2.3)) * 0.65 + vnoise(vec2(vS.y * 1.4 - uTime * 3.0, 5.1)) * 0.35;
    float edge = mix(0.95, 0.72, k) + (lump - 0.5) * mix(0.32, 0.58, k);
    float a = 1.0 - smoothstep(edge - mix(0.12, 0.2, k), edge, x);
    if (a <= 0.004) discard;
    float core = 1.0 - smoothstep(0.0, mix(0.62, 0.24, k), x + (0.5 - n) * 0.18);
    vec3 tar = uRed * 0.42;
    vec3 col = mix(tar, uOrange * 0.9, smoothstep(0.25, 0.72, n));
    col = mix(col, uAmber, core * 0.85);
    col += vec3(2.2, 1.1, 0.35) * core * core * (1.0 - k * 0.7);
    col *= mix(1.0, 0.7, k * k);
    a *= 1.0 - smoothstep(1.9, 2.6, vS.z);
    col = mix(col, uFogColor, vFog);
    gl_FragColor = vec4(col * a, a * 0.76);
  } else if (fuel > 1.5) {
    // Thermite additive: searing white-gold magnesium core crackling with hot spark filaments along its edges.
    float crackle = vnoise(vec2(vS.y * 5.2 - uTime * 16.0, vS.x * 7.5 + uTime * 4.0));
    float edge = mix(0.92, 0.62, k) + (n - 0.5) * mix(0.38, 1.0, k) + (crackle - 0.5) * 0.22;
    float a = 1.0 - smoothstep(edge - mix(0.16, 0.28, k), edge, x);
    if (a <= 0.004) discard;
    float core = 1.0 - smoothstep(0.0, mix(0.7, 0.28, k), x + (0.5 - n) * 0.2);
    vec3 gold = vec3(2.6, 2.2, 1.1);
    vec3 col = mix(uYellow, gold, smoothstep(0.25, 0.75, n));
    col = mix(col, vec3(3.8, 3.6, 3.1), core);
    col += vec3(6.2, 5.8, 4.9) * core * core * (1.0 - k * 0.55);
    col += vec3(4.5, 4.0, 2.6) * smoothstep(0.76, 0.96, crackle) * (1.0 - core);
    col *= mix(1.0, 0.72, k * k);
    a *= 1.0 - smoothstep(2.0, 2.75, vS.z);
    col = mix(col, uFogColor, vFog);
    gl_FragColor = vec4(col * a, a * 0.52);
  } else {
    // Plain napalm: a smooth rope at the nozzle that tears at the edges as it ages and breaks up.
    float edge = mix(0.9, 0.50, k) + (n - 0.5) * mix(0.48, 1.35, k);
    float a = 1.0 - smoothstep(edge - mix(0.18, 0.3, k), edge, x);
    if (a <= 0.004) discard;

    float core = 1.0 - smoothstep(0.0, mix(0.55, 0.12, k), x + (0.5 - n) * 0.39);
    vec3 col = mix(uOrange, uAmber, smoothstep(0.35, 0.7, n));
    col = mix(col, uRed, smoothstep(0.12, 0.68, k) * (1.0 - n));
    col = mix(col, uYellow, core);
    // The liquid itself, white hot down the middle of the fresh stretch.
    col += vec3(4.0, 3.2, 2.0) * core * core * (1.0 - k) * (1.0 - k);
    col *= mix(1.0, 0.6, k * k);
    a *= 1.0 - smoothstep(1.9, 2.7, vS.z);
    col = mix(col, uFogColor, vFog);
    // Mostly light: it covers a little of what is behind it, so a stream crossing a bright sky still reads.
    gl_FragColor = vec4(col * a, a * 0.45);
  }
  ${OUTPUT_FRAG}
}
`;

/**
 * Lit arterial blood rope shaders (injected into a patched MeshStandardMaterial via MaterialLibrary.patch so the rope
 * receives the exact same LightVolume, moon shadow, dynamic lights and transparent fog as the blood particle layer).
 */
const BLOOD_VERT_PARS = /* glsl */ `
attribute vec4 aS;
attribute vec2 aEnd;
attribute vec3 aSide;
varying vec4 vS;
varying vec2 vEnd;
varying vec3 vSide;
`;

const BLOOD_VERT_NORMAL = /* glsl */ `
vec3 objectNormal = normalize(cameraPosition - position);
`;

const BLOOD_VERT_POS = /* glsl */ `
vec3 transformed = vec3(position);
vS = aS;
vEnd = aEnd;
vSide = mat3(viewMatrix) * aSide;
`;

const BLOOD_FRAG_PARS = /* glsl */ `
uniform float uTime;
${CONTACT_FRAGMENT}
uniform vec3 uThin;
uniform vec3 uCore;
uniform vec3 uBacklit;
uniform float uLift;
varying vec4 vS;
varying vec2 vEnd;
varying vec3 vSide;

float bhHash21(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453123); }
float bhNoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = bhHash21(i), b = bhHash21(i + vec2(1.0, 0.0)), c = bhHash21(i + vec2(0.0, 1.0)), d = bhHash21(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}
`;

const BLOOD_FRAG_COVER = /* glsl */ `
bool bhPour = vS.z < 0.0;
float bhK = bhPour ? 0.0 : clamp(vS.z / 1.15, 0.0, 1.0);
float bhX;
float bhCapS = 1.0 - clamp(vEnd.x, 0.0, 1.0);
float bhCapE = 1.0 - clamp(vEnd.y, 0.0, 1.0);
float bhCap = max(bhCapS, bhCapE);
float bhR2;
float bhShape;
float bhThick;
vec3 bhTint;
float bhAlpha;
if (vS.w < -0.5) {
  // A membrane joins two moving fingers. Holes grow in material coordinates
  // so they follow a deflection. The thicker lip lasts longer than the centre.
  vec2 uv = vec2(vS.x, vS.y) + vS.w * vec2(8.2, 13.6);
  float coarse = bhNoise(uv * vec2(1.8, 4.6));
  float fine = bhNoise(uv * vec2(4.7, 10.3));
  float d = vS.y - 0.97 + (1.0 - vS.x * vS.x) * (0.32 - 0.22 * coarse - 0.06 * fine);
  float lip = 1.0 - smoothstep(0.0, 0.11, abs(d + 0.04));
  float density = 0.58 * coarse + 0.42 * fine + 0.19 * lip;
  float ridge = sin(uv.y * 23.0 + fine * 5.0 + uv.x * 2.1);
  density += 0.105 * ridge * coarse;
  float field = min(min(0.01 - d, vS.y - 0.18 * fine), density - vS.z * (0.80 + 0.52 * vS.z));
  ${Gore6.liquid ? `// A stretched interior opens first. The sheet's two strands
  // and the rolling lip gather the freed material. Keep perforations
  // fixed in the strip's coordinates while it shears past the camera.
  float draw = (1.0 - vEnd.y) * (1.0 - 0.70 * lip);
  float web = smoothstep(0.02, 0.64, 1.0 - abs(vS.x));
  float neck = density - draw * (0.35 + 0.39 * web - 0.13 * coarse);
  field = min(field, neck);
  float roll = (1.0 - smoothstep(0.0, 0.105, abs(neck - 0.045))) * draw;
  lip = max(lip, roll);
  density *= 1.0 - 0.31 * draw * web;` : ''}
  #ifdef OP2_FRESH_CONTACT
    field -= op2Parting() * (0.75 + 0.37 * fine);
  #endif
  // In the close-up, thin out broad films first. Retain the rolled edges and strands.
  field -= (1.0 - opacity) * (0.69 - 0.37 * lip);
  float aa = clamp(fwidth(field), 0.016, 0.14);
  bhShape = smoothstep(-aa, aa, field);
  bhThick = clamp(0.08 + 0.52 * density + 0.43 * lip, 0.0, 1.0);
  // Preserve saturation over a bright surface. Thin film opens holes
  // instead of turning an entire curtain pale as it stretches.
  bhTint = mix(uThin, uCore * 0.38, smoothstep(0.14, 0.76, bhThick));
  bhAlpha = bhShape * vEnd.x * (0.74 + 0.25 * smoothstep(0.19, 0.68, bhThick));
  if (bhAlpha <= 0.01) discard;
  bhCapS = 0.0;
  bhCapE = lip * 0.78;
  bhX = 0.38 * vS.x + 0.86 * (coarse - 0.5) + 0.21 * ridge;
  ${Gore6.liquid ? `bhX += (fine - 0.5) * (0.38 * draw + 1.39 * roll);` : ''}
} else if (vS.w < 0.0) {
  // Ligaments pinch from the middle. The rounded mass at either end
  // stays attached until the two parcels are handed to the particle layer.
  float seed = -vS.w;
  float t = vS.y;
  float inner = smoothstep(0.0, 0.13, t) * (1.0 - smoothstep(0.78, 0.96, t));
  float lump = bhNoise(vec2(t * 13.0, seed * 74.0));
  float bead = 0.5 + 0.5 * sin(t * (24.0 + 40.0 * seed) + seed * 141.0 + 2.6 * lump);
  float neck = 0.73 * bead + 0.27 * lump;
  float split = smoothstep(0.04, 0.74, vS.z) * inner;
  float r = mix(0.84 + 0.15 * lump, 0.12 + 0.88 * smoothstep(0.15, 0.85, neck), split);
  bhX = vS.x / r;
  bhR2 = bhX * bhX + bhCap * bhCap;
  float edge = clamp(fwidth(bhR2), 0.05, 0.8);
  bhShape = (1.0 - smoothstep(1.0 - edge, 1.0 + edge, bhR2))
    * smoothstep(-0.1, 0.06, neck + 0.42 - 1.10 * split);
  if (bhShape <= 0.01) discard;
  bhThick = sqrt(max(0.0, 1.0 - bhR2)) * (0.42 + 0.58 * r);
  bhTint = mix(uThin, uCore * 0.32, smoothstep(0.1, 0.81, bhThick));
  bhAlpha = bhShape * (0.86 + 0.14 * bhThick);
  #ifdef OP2_FRESH_CONTACT
    bhAlpha *= 1.0 - 0.78 * op2Parting();
  #endif
} else if (bhPour) {
  // Pour stream / hanging bead / falling drop: smooth dark venous liquid cylinder or teardrop with subtle surface ripple.
  float bhMicro = (bhNoise(vec2(vS.y * 2.2 - uTime * 3.0, 2.7)) - 0.5) * 0.07;
  bhX = vS.x / (0.94 + bhMicro);
  bhR2 = bhX * bhX + bhCap * bhCap;
  float bhR = sqrt(bhR2);
  float bhEdge = max(fwidth(bhR) * 1.15, 0.038);
  bhShape = 1.0 - smoothstep(1.0 - bhEdge, 1.0 + bhEdge, bhR);
  if (bhShape <= 0.01) discard;
  float bhCylZ = sqrt(max(0.0, 1.0 - min(bhR2, 1.0)));
  bhThick = clamp(bhCylZ * 1.15, 0.0, 1.0);
  bhTint = mix(vec3(0.24, 0.005, 0.007), vec3(0.06, 0.001, 0.002), smoothstep(0.10, 0.70, bhThick));
  bhAlpha = bhShape * mix(0.84, 0.99, smoothstep(0.05, 0.45, bhThick));
} else {
  // Organic liquid lumps & surface swell riding along the glob serial so the rope reads as pulsing thick blood, not a tube.
  float bhSwell = bhNoise(vec2(vS.y * 0.90, 1.7)) * 0.55 + bhNoise(vec2(vS.y * 2.5 - uTime * 2.4, 5.3)) * 0.45;
  float bhWobble = (bhNoise(vec2(vS.y * 2.8 - uTime * 3.4, vS.x * 2.8)) - 0.5) * mix(0.22, 0.34, bhK);
  // Surface tension pulls the thinning tail into irregular beads. The pattern is
  // attached to material samples, so the gaps travel with the jet even in slow motion.
  float bhBreak = smoothstep(0.085, 0.31, vS.z) * (1.0 - smoothstep(0.024, 0.036, vS.w));
  float bhBead = 0.5 + 0.5 * sin(vS.y * 26.0 + bhSwell * 4.6);
  float bhNeck = smoothstep(0.075, 0.86, bhBead);
  float bhRad = mix(0.62 + bhSwell * 0.38, 0.10 + 0.90 * bhNeck, bhBreak);
  bhX = vS.x / bhRad;
  // Semicircular rounded caps at both ends (no square cuts anywhere).
  bhR2 = bhX * bhX + bhCap * bhCap;
  float bhR = sqrt(bhR2) + bhWobble * (1.0 - bhCap * 0.65);
  float bhEdge = max(fwidth(bhR) * 1.25, 0.032);
  bhShape = 1.0 - smoothstep(1.0 - bhEdge, 1.0 + bhEdge, bhR);
  bhShape *= smoothstep(-0.10, 0.12, bhBead + 0.60 - 0.96 * bhBreak);
  if (bhShape <= 0.01) discard;
  // Beer-Lambert optical thickness: thick slugs are deep opaque arterial core; thin edges/necks/tips are bright & slightly see-through.
  float bhCylZ = sqrt(max(0.0, 1.0 - min(bhR2, 1.0)));
  float bhWidthNorm = clamp(vS.w * bhRad / 0.014, 0.24, 1.45);
  bhThick = clamp(bhCylZ * bhWidthNorm * (1.0 - bhK * 0.16), 0.0, 1.35);
  bhTint = mix(uThin, uCore, smoothstep(0.14, 0.76, bhThick));
  bhAlpha = bhShape * mix(0.62, 0.99, smoothstep(0.06, 0.52, bhThick));
  bhAlpha *= 1.0 - smoothstep(1.05, 1.70, vS.z);
  if (bhAlpha <= 0.01) discard;
}
diffuseColor = vec4(vec3(1.0), bhAlpha * opacity);
`;

const BLOOD_FRAG_NORMAL = /* glsl */ `
{
  vec3 bhSideN = normalize(vSide);
  vec3 bhAlongN = normalize(cross(normal, bhSideN));
  float bhRollX = clamp(bhX, -0.96, 0.96);
  float bhRollY = clamp(bhCapE - bhCapS, -0.92, 0.92);
  float bhRipScale = bhPour ? 0.08 : 1.0;
  float bhRip1 = (bhNoise(vec2(vS.y * 4.2 - uTime * 3.8, vS.x * 2.2)) - 0.5) * bhRipScale;
  float bhRip2 = (bhNoise(vec2(vS.y * 8.6 - uTime * 6.0, vS.x * 4.0 + 3.1)) - 0.5) * bhRipScale;
  float bhTiltX = clamp(bhRollX * 0.92 + bhRip1 * 0.34, -0.96, 0.96);
  float bhTiltY = clamp(bhRollY * 0.85 + bhRip2 * 0.28, -0.94, 0.94);
  float bhZ = sqrt(max(0.04, 1.0 - min(bhTiltX * bhTiltX + bhTiltY * bhTiltY, 0.96)));
  normal = normalize(bhSideN * bhTiltX + bhAlongN * bhTiltY + normal * bhZ);
}
`;

const BLOOD_FRAG_LIGHT = /* glsl */ `
#include <lights_fragment_end>
{
  float bhLight = dot(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, vec3(0.2126, 0.7152, 0.0722));
  vec3 bhBack = vec3(0.0);
  float bhSpecGlint = 0.0;
  #ifdef OP_SHADOW_TAPS
  {
    vec3 bhToEyeW = normalize(cameraPosition - opWP);
    float bhRim = (1.0 - smoothstep(0.08, 0.74, bhThick)) * bhShape;
    float bhBackLum = 0.0;
    vec3 bhUvw = (opWP - opVolOrigin) * opVolInvSize;
    vec3 bhC0 = texture(opVol0, bhUvw).rgb;
    vec3 bhL1S = bhC0 * (2.0 / 127.0);
    vec3 bhCr = (texture(opVol1, bhUvw).xyz * 255.0 - 127.0) * bhL1S.r;
    vec3 bhCg = (texture(opVol2, bhUvw).xyz * 255.0 - 127.0) * bhL1S.g;
    vec3 bhCb = (texture(opVol3, bhUvw).xyz * 255.0 - 127.0) * bhL1S.b;
    vec3 bhC1 = bhCr * 0.2126 + bhCg * 0.7152 + bhCb * 0.0722;
    float bhLen = length(bhC1);
    if (bhLen > 1e-4) {
      vec3 bhDom = bhC1 / bhLen;
      float bhBackDot = pow(clamp(dot(bhDom, -bhToEyeW), 0.0, 1.0), 1.9);
      float bhDomLum = max(dot(bhC1, bhDom), 0.0);
      bhBackLum += bhBackDot * min(bhDomLum * 1.55, 1.75);
      // Thin wet specular highlight driven by the real dominant room light direction.
      vec3 bhDomV = normalize((viewMatrix * vec4(bhDom, 0.0)).xyz);
      vec3 bhHalfV = normalize(bhDomV + geometryViewDir);
      float bhExp = bhPour ? 72.0 : 42.0;
      bhSpecGlint += pow(max(dot(normal, bhHalfV), 0.0), bhExp) * min(bhDomLum * (bhPour ? 1.85 : 1.4), bhPour ? 1.55 : 1.2);
    }
    #if NUM_DIR_LIGHTS > 0
    {
      float bhMoonBack = pow(clamp(dot(opMoonDir, -bhToEyeW), 0.0, 1.0), 2.0);
      float bhMoonL = dot(directionalLights[0].color, vec3(0.2126, 0.7152, 0.0722)) * opMoonVis;
      bhBackLum += bhMoonBack * bhMoonL;
      if (bhPour) {
        vec3 bhMoonV = normalize((viewMatrix * vec4(opMoonDir, 0.0)).xyz);
        vec3 bhMoonHalf = normalize(bhMoonV + geometryViewDir);
        bhSpecGlint += pow(max(dot(normal, bhMoonHalf), 0.0), 80.0) * min(bhMoonL * 2.2, 1.4);
      }
    }
    #endif
    bhBack = uBacklit * bhRim * bhBackLum * (bhPour ? 0.55 : 1.05);
  }
  #endif
  reflectedLight.directDiffuse = vec3(0.0);
  float bhLit = max(bhLight, 0.34);
  reflectedLight.indirectDiffuse = bhTint * bhLit * (bhPour ? 1.9 : uLift) + bhBack;
  reflectedLight.directSpecular *= vec3(1.45, 1.12, 1.08) * (bhPour ? 1.65 : (1.35 - bhK * 0.35));
  reflectedLight.directSpecular += (bhPour ? vec3(0.55, 0.38, 0.38) : vec3(0.32, 0.16, 0.16)) * bhSpecGlint * (1.0 - bhK * 0.35);
  reflectedLight.indirectSpecular *= bhPour ? 0.85 : 0.45;
  if (vS.w < 0.0) {
    // Roll off the torch and broad room reflection on sheets and ropes.
    // A small moving specular highlight survives at the curved edges.
    float shine = smoothstep(0.32, 0.95, bhSpecGlint + 0.31 * abs(bhX));
    float damp = 1.0 / (1.0 + 1.58 * bhLit);
    reflectedLight.indirectDiffuse *= damp;
    reflectedLight.indirectSpecular *= 0.19;
    reflectedLight.directSpecular *= damp * (0.29 + 1.57 * shine);
  }
  #ifdef OP2_RIVULETS
    if (bhPour) {
      float damp = 1.0 / (1.0 + 0.84 * bhLit);
      reflectedLight.indirectDiffuse *= damp;
      reflectedLight.directSpecular *= damp * 0.75;
      reflectedLight.indirectSpecular *= 0.46;
    }
  #endif
}
`;

const BLOOD_FRAG_LIMIT = /* glsl */ `
gl_FragColor.rgb = min(gl_FragColor.rgb, bhPour ? vec3(0.68, 0.42, 0.42) : vec3(0.50, 0.28, 0.28));
#include <tonemapping_fragment>
`;

/** What a hose looks like. The Kiln's is the default; `BLOOD_HOSE` is gore's. */
export interface HoseStyle {
  name: string;
  fragment?: string;
  uniforms: Record<string, { value: unknown }>;
  width(age: number, param?: number): number;
  /** Chain points it can take, across every strand. */
  points: number;
  /** Floats per chain point (default 6 for Kiln; 7 for blood with pulse push). */
  stride?: number;
  /** When true, uses a patched MeshStandardMaterial lit by the real room light volume and rounded tapered ends. */
  lit?: boolean;
}

/**
 * Metres across, by age and pulse push: linear in push (no squaring) so a full-pressure neck slug starts <= 5 cm across
 * (<= 6.5 cm after age spread), a limb slug is ~3.5 cm, thin necks sit near 2 cm (>= 1.8x slug-to-neck ratio), and
 * width shrinks gradually as arterial pressure falls.
 */
export function bloodHoseWidth(age: number, push = 1): number {
  const p = Math.min(Math.max(push, 0), 1.4);
  const slug = Math.max(0.008, 0.038 * p - 0.0025);
  const spread = 1 + 0.28 * Math.min(1, age / 0.55);
  return slug * spread;
}

/**
 * Width multiplier along a blood strand's ends: tapers the wound opening to ~40% over the first ~3 cm and
 * softens both detached leading ends and far tips so no cut ever reads square.
 */
export function bloodEndTaper(distStart: number, distEnd: number, isWoundStart: boolean): number {
  let scale = 1;
  if (distStart < WOUND_TAPER_LEN) {
    const u = Math.max(0, distStart / WOUND_TAPER_LEN);
    const s = u * u * (3 - 2 * u);
    const minW = isWoundStart ? WOUND_TAPER_MIN : 0.48;
    scale *= minW + (1 - minW) * s;
  }
  if (distEnd < 0.05) {
    const u = Math.max(0, distEnd / 0.05);
    const s = u * u * (3 - 2 * u);
    scale *= 0.38 + 0.62 * s;
  }
  return scale;
}

export const BLOOD_HOSE: HoseStyle = {
  name: 'fx.bloodHose',
  lit: true,
  stride: BLOOD_STRIDE,
  uniforms: {
    uThin: { value: new THREE.Vector3(0.42, 0.012, 0.012) },
    uCore: { value: new THREE.Vector3(0.14, 0.003, 0.004) },
    uBacklit: { value: new THREE.Vector3(0.46, 0.018, 0.014) },
    uLift: { value: 2.0 },
  },
  width: bloodHoseWidth,
  // Spurts (12 * 31), gib trails (gore/trail.ts, including 40-glob fast ribbons), and pour streams/beads (gore/pour.ts).
  points: 12 * 31 + 24 * 41 + 224,
};

const _p = new THREE.Vector3();
const _q = new THREE.Vector3();
const _t = new THREE.Vector3();
const _e = new THREE.Vector3();
const _s = new THREE.Vector3();

/** Catmull-Rom on one axis. */
function cr(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const t2 = t * t;
  return 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (3 * p1 - p0 - 3 * p2 + p3) * t2 * t);
}

/** Metres across, by age and stream look (`0..5`, weapons/kilnMods.ts `STREAMS`): a rope out of the nozzle that spreads as it flies. */
export function hoseWidth(age: number, look = 0): number {
  const spread = Math.min(1, age / 1.1) ** 0.8;
  const fuel = look % 3;
  const nozzle = look >= 3;
  if (fuel === 1) return (nozzle ? 0.1 : 0.135) + (nozzle ? 0.34 : 0.44) * spread;
  if (fuel === 2) return (nozzle ? 0.064 : 0.085) + (nozzle ? 0.36 : 0.46) * spread;
  return (nozzle ? 0.068 : 0.09) + (nozzle ? 0.38 : 0.55) * spread;
}

export class HoseLayer {
  readonly mesh: THREE.Mesh;
  private readonly geometry = new THREE.BufferGeometry();
  private readonly maxIn: number;
  private readonly maxOut: number;
  private readonly stride: number;
  private readonly lit: boolean;
  private readonly lineStride: number;
  private readonly pos: Float32Array;
  private readonly strip: Float32Array;
  private readonly endBuf: Float32Array | null;
  private readonly sideBuf: Float32Array | null;
  private readonly arcLen: Float32Array | null;
  private readonly index: Uint16Array;
  /** The resampled centre line: x y z age serial [push]. */
  private readonly line: Float32Array;
  private readonly width: (age: number, param?: number) => number;
  private count = 0;
  private baseVerts = 0;
  private baseTris = 0;
  private filmVerts = 0;
  private filmTris = 0;

  constructor(scene: THREE.Scene, uniforms: FxUniforms, style?: HoseStyle, materials?: MaterialLibrary, extraPairs = 0) {
    const MAX_OUT = (this.maxOut = (this.maxIn = style?.points ?? MAX_IN) * SUB + extraPairs);
    this.stride = style?.stride ?? STRIDE;
    this.lit = style?.lit === true;
    this.lineStride = this.stride >= 7 ? 6 : 5;
    this.pos = new Float32Array(MAX_OUT * 2 * 3);
    this.strip = new Float32Array(MAX_OUT * 2 * 4);
    this.index = new Uint16Array(MAX_OUT * 6);
    this.line = new Float32Array(MAX_OUT * this.lineStride);
    this.width = style?.width ?? hoseWidth;
    const g = this.geometry;
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aS', new THREE.BufferAttribute(this.strip, 4).setUsage(THREE.DynamicDrawUsage));
    if (this.lit) {
      this.endBuf = new Float32Array(MAX_OUT * 2 * 2);
      this.sideBuf = new Float32Array(MAX_OUT * 2 * 3);
      this.arcLen = new Float32Array(MAX_OUT);
      g.setAttribute('aEnd', new THREE.BufferAttribute(this.endBuf, 2).setUsage(THREE.DynamicDrawUsage));
      g.setAttribute('aSide', new THREE.BufferAttribute(this.sideBuf, 3).setUsage(THREE.DynamicDrawUsage));
    } else {
      this.endBuf = null;
      this.sideBuf = null;
      this.arcLen = null;
    }
    g.setIndex(new THREE.BufferAttribute(this.index, 1).setUsage(THREE.DynamicDrawUsage));
    g.setDrawRange(0, 0);

    let material: THREE.Material;
    if (this.lit) {
      const std = new THREE.MeshStandardMaterial({
        name: style!.name,
        roughness: 0.14,
        metalness: 0,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      if (DevFlags.rivulets) std.defines = { ...std.defines, OP2_RIVULETS: 1 };
      const own = style!.uniforms;
      std.onBeforeCompile = shader => {
        Object.assign(shader.uniforms, uniforms, own);
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', `#include <common>\n${BLOOD_VERT_PARS}`)
          .replace('#include <beginnormal_vertex>', BLOOD_VERT_NORMAL)
          .replace('#include <begin_vertex>', BLOOD_VERT_POS);
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <map_pars_fragment>', `#include <map_pars_fragment>\n${BLOOD_FRAG_PARS}`)
          .replace('#include <map_fragment>', BLOOD_FRAG_COVER)
          .replace('#include <normal_fragment_maps>', BLOOD_FRAG_NORMAL)
          .replace('#include <lights_fragment_end>', BLOOD_FRAG_LIGHT)
          .replace('#include <tonemapping_fragment>', BLOOD_FRAG_LIMIT);
      };
      material = materials?.patch(std) ?? std;
    } else {
      material = new THREE.ShaderMaterial({
        vertexShader: VERT,
        fragmentShader: style?.fragment ?? FRAG,
        uniforms: style ? { ...uniforms, ...style.uniforms } : {
          ...uniforms,
          uRed: { value: new THREE.Vector3(FIRE.red.r, FIRE.red.g, FIRE.red.b) },
          uOrange: { value: new THREE.Vector3(FIRE.orange.r, FIRE.orange.g, FIRE.orange.b).multiplyScalar(1.3) },
          uAmber: { value: new THREE.Vector3(FIRE.amber.r, FIRE.amber.g, FIRE.amber.b).multiplyScalar(1.5) },
          uYellow: { value: new THREE.Vector3(FIRE.yellow.r, FIRE.yellow.g, FIRE.yellow.b) },
        },
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.CustomBlending,
        blendEquation: THREE.AddEquation,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneMinusSrcAlphaFactor,
      });
    }

    const mesh = (this.mesh = new THREE.Mesh(g, material));
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.receiveShadow = this.lit;
    mesh.renderOrder = ORDER.hose;
    mesh.name = style?.name ?? 'fx.hose';
    if (this.lit) {
      mesh.matrixAutoUpdate = false;
      mesh.updateMatrix();
    }
    scene.add(mesh);
  }

  /** Rebuilds the ribbon from `chain` (see FxSystem.hose / FxSystem.bloodHose), facing `eye`. */
  draw(chain: Float32Array, count: number, eye: THREE.Vector3): void {
    const n = Math.min(count, this.maxIn);
    const st = this.stride;
    let verts = 0;
    let tris = 0;
    let s = 0;
    while (s < n) {
      let e = s + 1;
      while (e < n && chain[e * st + 5]! === 0) e++;
      if (e - s >= 2) {
        const look = this.lit ? 0 : Math.floor(chain[s * st + 4]! / LOOK_STEP);
        const m = this.resample(chain, s, e);
        const r = this.ribbon(m, verts, tris, eye, look);
        verts = r[0];
        tris = r[1];
      }
      s = e;
    }
    this.baseVerts = verts;
    this.baseTris = tris;
    this.publish(verts, tris);
  }

  /** Append after the gore update. aS.w encodes film (< -0.5) or filament
   * (-0.5..0) and seed. Positive widths still belong to the original rope. */
  filmPair(
    a: THREE.Vector3, b: THREE.Vector3, side: THREE.Vector3, first: boolean,
    u: number, progress: number, seed: number, start: number, end: number,
  ): void {
    const v = this.baseVerts + this.filmVerts;
    if (!this.lit || v + 2 > this.maxOut * 2) return;
    for (let j = 0; j < 2; j++) {
      const i = v + j, p = j ? b : a;
      p.toArray(this.pos, 3 * i);
      this.strip[i * 4] = j ? 1 : -1;
      this.strip[i * 4 + 1] = u;
      this.strip[i * 4 + 2] = progress;
      this.strip[i * 4 + 3] = seed;
      this.endBuf![i * 2] = start;
      this.endBuf![i * 2 + 1] = end;
      side.toArray(this.sideBuf!, 3 * i);
    }
    this.filmVerts += 2;
    if (first) return;
    const o = (this.baseTris + this.filmTris) * 3;
    this.index[o] = v - 2;
    this.index[o + 1] = v - 1;
    this.index[o + 2] = v;
    this.index[o + 3] = v - 1;
    this.index[o + 4] = v + 1;
    this.index[o + 5] = v;
    this.filmTris += 2;
  }

  finishFilm(): void {
    if (this.filmVerts || this.count !== this.baseTris) {
      this.publish(this.baseVerts + this.filmVerts, this.baseTris + this.filmTris);
    }
    this.filmVerts = this.filmTris = 0;
  }

  private publish(verts: number, tris: number): void {
    this.count = tris;
    const g = this.geometry;
    g.setDrawRange(0, tris * 3);
    this.mesh.visible = tris > 0;
    if (tris === 0) return;
    const pa = g.getAttribute('position') as THREE.BufferAttribute;
    const sa = g.getAttribute('aS') as THREE.BufferAttribute;
    pa.clearUpdateRanges();
    pa.addUpdateRange(0, verts * 3);
    pa.needsUpdate = true;
    sa.clearUpdateRanges();
    sa.addUpdateRange(0, verts * 4);
    sa.needsUpdate = true;
    if (this.lit) {
      const ea = g.getAttribute('aEnd') as THREE.BufferAttribute;
      const xa = g.getAttribute('aSide') as THREE.BufferAttribute;
      ea.clearUpdateRanges();
      ea.addUpdateRange(0, verts * 2);
      ea.needsUpdate = true;
      xa.clearUpdateRanges();
      xa.addUpdateRange(0, verts * 3);
      xa.needsUpdate = true;
    }
    const ia = g.index!;
    ia.clearUpdateRanges();
    ia.addUpdateRange(0, tris * 3);
    ia.needsUpdate = true;
  }

  /** One strand, chain points s..e-1, through Catmull-Rom into `line`. Returns its point count. */
  private resample(chain: Float32Array, s: number, e: number): number {
    const L = this.line;
    const st = this.stride;
    const ls = this.lineStride;
    const hasPush = st >= 7;
    let m = 0;
    // Clamp the endpoint indices once per segment, outside the per-axis subdivision loop.
    for (let i = s; i < e - 1; i++) {
      const a = Math.max(s, i - 1) * st, b = i * st, c = b + st, d = Math.min(i + 2, e - 1) * st;
      const s0 = this.lit ? chain[b + 4]! : chain[b + 4]! % LOOK_STEP;
      const s1 = this.lit ? chain[c + 4]! : chain[c + 4]! % LOOK_STEP;
      for (let j = 0; j < SUB; j++) {
        const t = j / SUB;
        const o = m++ * ls;
        for (let k = 0; k < 3; k++) L[o + k] = cr(chain[a + k]!, chain[b + k]!, chain[c + k]!, chain[d + k]!, t);
        L[o + 3] = chain[b + 3]! + (chain[c + 3]! - chain[b + 3]!) * t;
        L[o + 4] = s0 + (s1 - s0) * t;
        if (hasPush) L[o + 5] = chain[b + 6]! + (chain[c + 6]! - chain[b + 6]!) * t;
      }
    }
    const o = m++ * ls;
    const last = (e - 1) * st;
    for (let k = 0; k < 4; k++) L[o + k] = chain[last + k]!;
    L[o + 4] = this.lit ? chain[last + 4]! : chain[last + 4]! % LOOK_STEP;
    if (hasPush) L[o + 5] = chain[last + 6]!;
    return m;
  }

  private readonly out: [number, number] = [0, 0];

  private ribbon(m: number, verts: number, tris: number, eye: THREE.Vector3, look: number): [number, number] {
    const L = this.line;
    const ls = this.lineStride;
    const P = this.pos;
    const S = this.strip;
    const E = this.endBuf;
    const X = this.sideBuf;
    const arc = this.arcLen;
    const I = this.index;
    const first = verts;
    const MAX_OUT = this.maxOut;
    let totalLen = 0;
    let isWoundStart = false;
    if (this.lit && arc) {
      arc[0] = 0;
      isWoundStart = L[3]! < 0.015;
      for (let i = 1; i < m; i++) {
        const a = (i - 1) * ls;
        const b = i * ls;
        const dx = L[b]! - L[a]!, dy = L[b + 1]! - L[a + 1]!, dz = L[b + 2]! - L[a + 2]!;
        totalLen += Math.sqrt(dx * dx + dy * dy + dz * dz);
        arc[i] = totalLen;
      }
    }
    for (let i = 0; i < m && verts + 2 <= MAX_OUT * 2; i++) {
      const o = i * ls;
      _p.set(L[o]!, L[o + 1]!, L[o + 2]!);
      const a = Math.max(0, i - 1) * ls;
      const b = Math.min(m - 1, i + 1) * ls;
      _t.set(L[b]! - L[a]!, L[b + 1]! - L[a + 1]!, L[b + 2]! - L[a + 2]!);
      _e.subVectors(eye, _p);
      _s.crossVectors(_t, _e);
      const len = _s.length();
      if (len < 1e-6) _s.set(0, 1, 0);
      else _s.multiplyScalar(1 / len);
      const age = L[o + 3]!;
      let w: number;
      let dStart = 1;
      let dEnd = 1;
      if (this.lit && arc) {
        const distStart = arc[i]!;
        const distEnd = totalLen - distStart;
        const push = ls >= 6 ? L[o + 5]! : 1;
        if (push < 0) {
          // Pour stream / hanging bead / falling drop: exact physical diameter in metres (`-push`), no arterial taper.
          w = -push * 0.5;
          const camDist = _e.length();
          // A contact thread (-3) must be able to neck down to a hair
          // before breaking. Keep normal streams legible at distance.
          w = Math.max(w, age < -2.5 ? Math.min(0.0013, camDist * 0.00021) : camDist * 0.00055);
          const capR = Math.max(Math.min(w * 1.15, totalLen * 0.49), 1e-4);
          dStart = distStart / capR;
          dEnd = distEnd / capR;
        } else {
          w = this.width(age, push) * 0.5 * bloodEndTaper(distStart, distEnd, isWoundStart);
          if (push > 1.45) {
            // Fast Knee Flurry blood ribbon: keep distant streaming crimson lanes readable (>= ~2-3 px)
            // down a 100+ m range/runway instead of dropping sub-pixel; tapers back off as push fades to 1.45.
            const camDist = _e.length();
            const fade = Math.min(1, (push - 1.45) / 0.55);
            const minW = Math.min(camDist * 0.0028, 0.24) * fade;
            if (w < minW) w = minW;
          }
          const capR = Math.max(Math.min(w, totalLen * 0.45), 1e-4);
          dStart = distStart / capR;
          dEnd = distEnd / capR;
        }
      } else {
        // The open end tapers off instead of stopping square.
        const tip = i === m - 1 ? 0.35 : 1;
        w = this.width(age, look) * 0.5 * tip;
      }
      for (let side = -1; side <= 1; side += 2) {
        _q.copy(_p).addScaledVector(_s, w * side);
        P[verts * 3] = _q.x;
        P[verts * 3 + 1] = _q.y;
        P[verts * 3 + 2] = _q.z;
        S[verts * 4] = side;
        S[verts * 4 + 1] = L[o + 4]!;
        S[verts * 4 + 2] = age;
        S[verts * 4 + 3] = this.lit ? w : look;
        if (this.lit && E && X) {
          E[verts * 2] = dStart;
          E[verts * 2 + 1] = dEnd;
          X[verts * 3] = _s.x;
          X[verts * 3 + 1] = _s.y;
          X[verts * 3 + 2] = _s.z;
        }
        verts++;
      }
    }
    for (let v = first; v + 3 < verts && tris + 2 <= MAX_OUT * 2; v += 2) {
      I[tris * 3] = v;
      I[tris * 3 + 1] = v + 1;
      I[tris * 3 + 2] = v + 2;
      I[tris * 3 + 3] = v + 1;
      I[tris * 3 + 4] = v + 3;
      I[tris * 3 + 5] = v + 2;
      tris += 2;
    }
    this.out[0] = verts;
    this.out[1] = tris;
    return this.out;
  }

  /** Shown with one empty triangle, so its program is asked about at load and not on the first squeeze. */
  warm(): void {
    if (this.count > 0) return;
    this.index.fill(0, 0, 3);
    this.geometry.setDrawRange(0, 3);
    this.mesh.visible = true;
  }

  /** Hides it again after a warm frame. A drawn hose stays up until the next draw, so pause and hit-stop hold it. */
  sync(): void {
    if (this.count === 0) this.mesh.visible = false;
  }

  clear(): void {
    this.count = 0;
    this.baseVerts = this.baseTris = this.filmVerts = this.filmTris = 0;
    this.geometry.setDrawRange(0, 0);
    this.mesh.visible = false;
  }
}
