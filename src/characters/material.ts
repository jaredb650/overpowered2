/**
 * Character surface. One MeshStandardMaterial per model, shared by every instance: all per-instance state
 * (wounds, blood, burn, frost, hit flash) rides in spare texels at the end of the instance's bone texture,
 * which is already bound and uploaded per skeleton. That keeps a crowd on one program and one material with
 * no per-object uniform traffic.
 *
 * Wounded bodies swap to a second program, so a healthy crowd never pays for any of it.
 */
import * as THREE from 'three';
import type { Ctx } from '../core/contracts';
import { mulberry32 } from '../core/math';
import { DevFlags } from '../core/devflags';
import { Gore13 } from '../core/gore13';
import { Gore4 } from '../core/gore4';
import { Gore6 } from '../core/gore6';
import { RESPONSE_BEGIN, RESPONSE_FIND, RESPONSE_FRAGMENT, RESPONSE_SKIN, RESPONSE_VERTEX, ROAD_SKIN } from './anatomy/materialResponse';
import { HEAT_BUCKLE, HEAT_RIM, HEAT_SCALES, heatEnabled } from './anatomy/heat';
import { REOPEN_MASK, REOPEN_FINISH } from './anatomy/aging';
import { CUT_PROGRESS, IMPRINT_BEGIN, IMPRINT_FIND, IMPRINT_FINISH } from './anatomy/identitySurface';
import { CONTACT_FOLD, IMPACT_EDGE, IMPACT_FILM, IMPACT_LIGHT, IMPACT_SURFACE } from './anatomy/impact';
import { BURN_SHRINK_VERTEX, CAVITY_VERTEX, EXTRA_BLOOD_MAP, EXTRA_BURN, EXTRA_FIRE, EXTRA_INFO, EXTRA_PARAMS, FIRE_REACH, OPEN_COMMON, OPEN_PATCHES, OPEN_PINCH_VERTEX, WEAR_VERTEX, WOUND_COMMON, WOUND_REGION, WOUND_VERTEX_LOOP } from './anatomy/glsl';

export { FIRE_REACH };

/**
 * The charred look (`?burnlook=0` for the old one, DevFlags.burnLook): read once, as the page loads, so every program is
 * built one way.
 */
const CHAR_LOOK = DevFlags.burnLook;
/**
 * Skin that really opens on to what is under it (gore overhaul 2, stage 1; `?underskin=0` for a build without it,
 * DevFlags.underSkin): read once, as the page loads.
 */
const OPENS = DevFlags.underSkin;
/** Burnt away (gore overhaul 2, stage 3a; `?burnaway=0` for stage 3b's burn, DevFlags.burnAway): read once, as the page loads. */
const BURN_AWAY = DevFlags.burnAway;
/** Temporary cavitation (gore/cavitation.ts; `?cavitation=0` builds the skin without it): read once, as the page loads. */
const CAVITY = DevFlags.cavitation > 0;

const VERT_PARS = /* glsl */ `
attribute vec4 aColor;
attribute vec4 aMat;
attribute vec4 aSkinQuat;
varying vec4 vColorAO;
varying vec4 vMatV;
varying vec4 vDetailW;
varying vec3 vBind;
varying vec3 vBindN;
varying vec3 vSk0;
varying vec3 vSk1;
varying vec3 vSk2;
#ifdef OP2_ATLAS
varying vec2 vAtlasUv;
#endif
#ifdef OP2_WOUNDS
#ifdef OP2_CONTACT
varying vec4 vWoundTilt;
#else
varying vec3 vWoundTilt;
#endif
varying float vWoundNear;
#endif
// Wear (anatomy/glsl.ts WEAR_VERTEX): on a body with wounds or worn skin, and on any skinned body far off.
#if defined(OP2_WOUNDS) || (defined(OP2_FAR) && defined(USE_SKINNING))
#define OP2_WEARS
varying vec4 vWear;
flat varying int vRegion;
${Gore13.solid ? 'flat varying int vCutLayer;' : ''}
${OPENS ? 'varying float vOpenNear;' : ''}
#endif
`;

/** Goes after three's skinning declarations, which it reads. */
const VERT_WOUND_PARS = /* glsl */ `
#ifdef OP2_WEARS
uniform int uExtraBase;
${WOUND_COMMON}
${RESPONSE_VERTEX}
${WEAR_VERTEX}
${CHAR_LOOK ? BURN_SHRINK_VERTEX : ''}
${WOUND_REGION}
${OPENS ? `${OPEN_COMMON}\n${OPEN_PINCH_VERTEX}` : ''}
${CAVITY ? CAVITY_VERTEX : ''}
#endif
`;

const VERT_MAIN = /* glsl */ `
#ifdef OP2_WOUNDS
{
  vec3 op2Push = vec3(0.0), op2Tilt = vec3(0.0);
  float op2Near = -1.0;
  ${WOUND_VERTEX_LOOP}
  ${CAVITY ? `#ifndef OP2_FAR
  // A rifle round's swell (gore/cavitation.ts): near bodies only.
  op2Push += op2Cavity(position, normal, aMat.g, op2Tilt);
  #endif` : ''}
  vWoundNear = op2Near;
  #ifdef OP2_CONTACT
  vWoundTilt = vec4(op2Tilt, op2Strain);
  #else
  vWoundTilt = op2Tilt;
  #endif
  transformed += op2Push;
}
#endif
#ifdef OP2_WEARS
vWear = op2Wear();
vRegion = op2Region();
${Gore13.solid ? '// Cloth and plate are torn wider than the skin under them.\nvCutLayer = mod(floor(aMat.a * 255.0 + 0.5), 4.0) < 0.5 ? 1 : 0;' : ''}
${CHAR_LOOK ? 'transformed += op2BurnShrink(position, normal, aMat.g);' : ''}
#define OP2_RESPONSE_PARAMS ${EXTRA_PARAMS}
${HEAT_BUCKLE}
${OPENS ? `// Where the skin is open (anatomy/glsl.ts, OPEN_COMMON): is an opening near, and the skin drawn in at a stripped band.
vOpenNear = op2OpenNear(position, aEdge * 0.01 + 0.03);
#ifdef OP2_FAR
if (vOpenNear > 0.0) transformed += op2SkinPinch(position, vRegion, aMat.g, 1.0) + op2FireCling(position, normal, aMat.g);
#else
if (vOpenNear > 0.0) transformed += op2SkinPinch(position, vRegion, aMat.g, 0.0) + op2FireCling(position, normal, aMat.g);
#endif` : ''}
#endif
{
  vColorAO = vec4(pow(aColor.rgb, vec3(2.2)), aColor.a);
  float code = floor(aMat.a * 255.0 + 0.5);
  float kind = mod(code, 4.0);
  vMatV = vec4(aMat.rgb, step(3.5, code));
  #if defined(OP2_ATLAS) && !defined(USE_SKINNING) && !defined(USE_INSTANCING)
  // Extracted atlas corners keep the two material bits. On heated
  // strips (248..251), aMat.rgb carries char, ember and arc intensity.
  // Unheated strips (252..255) only use the original stain.
  vMatV.w += 2.0 * step(247.5, code) - step(251.5, code);
  #endif
  vDetailW = vec4(kind < 0.5, kind > 0.5 && kind < 1.5, kind > 1.5 && kind < 2.5, kind > 2.5);
  vBind = position;
  vBindN = normal;
  #ifdef OP2_ATLAS
  vAtlasUv = uv;
  #endif
  vec4 op2Q = dot(aSkinQuat, aSkinQuat) > 0.5 ? aSkinQuat : vec4(0.0, 0.0, 0.0, 1.0);
  mat3 op2QM = mat3(
    vec3(1.0 - 2.0 * (op2Q.y * op2Q.y + op2Q.z * op2Q.z), 2.0 * (op2Q.x * op2Q.y + op2Q.z * op2Q.w), 2.0 * (op2Q.x * op2Q.z - op2Q.y * op2Q.w)),
    vec3(2.0 * (op2Q.x * op2Q.y - op2Q.z * op2Q.w), 1.0 - 2.0 * (op2Q.x * op2Q.x + op2Q.z * op2Q.z), 2.0 * (op2Q.y * op2Q.z + op2Q.x * op2Q.w)),
    vec3(2.0 * (op2Q.x * op2Q.z + op2Q.y * op2Q.w), 2.0 * (op2Q.y * op2Q.z - op2Q.x * op2Q.w), 1.0 - 2.0 * (op2Q.x * op2Q.x + op2Q.y * op2Q.y))
  );
  #ifdef USE_SKINNING
  mat3 op2SM = mat3(skinMatrix[0].xyz, skinMatrix[1].xyz, skinMatrix[2].xyz) * op2QM;
  vSk0 = op2SM[0]; vSk1 = op2SM[1]; vSk2 = op2SM[2];
  #else
  vSk0 = op2QM[0]; vSk1 = op2QM[1]; vSk2 = op2QM[2];
  #endif
  #ifdef USE_INSTANCING
  mat3 op2Inst = mat3(instanceMatrix);
  vSk0 = op2Inst * vSk0;
  vSk1 = op2Inst * vSk1;
  vSk2 = op2Inst * vSk2;
  #endif
}
`;

/** How cooked the flesh a fire bares is drawn (`sChar`): dark and dry, but still meat against the black of the skin. */
const FIRE_COOKED = 0.95;

/**
 * Bared flesh (`sBare`) is lit a second time by the brightness of the light on it, so red reads under blue light: this
 * much of that brightness, and no more of it than `most` (a hard lamp does not turn a wound orange).
 */
const BARE = { gain: 0.8, most: 0.55 };
/**
 * The most light a burnt pixel gives back, as radiance before the tone map (lit concrete at night is about 0.05 to 0.1,
 * and under the weapon light several): char and soot, the meat a fire has bared and cooked, and its bone.
 */
const COAL = CHAR_LOOK ? { most: 0.022, cooked: 0.02, bone: 0.2 } : { most: 0.035, cooked: 0.095, bone: 0.48 };

const FRAG_PARS = /* glsl */ `
#define OP2_BARE_GAIN ${BARE.gain.toFixed(2)}
#define OP2_BARE_MOST ${BARE.most.toFixed(2)}
#define OP2_COAL_MOST ${COAL.most.toFixed(3)}
#define OP2_COOKED_MOST ${COAL.cooked.toFixed(3)}
#define OP2_BONE_MOST ${COAL.bone.toFixed(3)}
#ifndef OP2_FIRE_REACH
#define OP2_FIRE_REACH ${FIRE_REACH.toFixed(2)}
#endif
#define OP2_FIRE_COOKED ${FIRE_COOKED.toFixed(2)}
varying vec4 vColorAO;
varying vec4 vMatV;
varying vec4 vDetailW;
varying vec3 vBind;
varying vec3 vBindN;
varying vec3 vSk0;
varying vec3 vSk1;
varying vec3 vSk2;
uniform mat3 normalMatrix;
uniform sampler2D tDetail;
uniform float uEmissive;
uniform float uRim;
uniform float uFill;
uniform float uSpec;
uniform float uMost;
#if defined(OP2_IMPRINT) || defined(OP2_REOPEN)
uniform float uImprintTime;
#endif
#ifdef OP2_ATLAS
varying vec2 vAtlasUv;
uniform sampler2D tAtlasA;
uniform sampler2D tAtlasB;
#endif
#ifdef OP2_BLOOD_MAP
uniform highp sampler2DArray tBloodMap;
#endif
#ifdef OP2_SKINNED
#ifndef OP2_FAR
// The intact surface must respond exactly like its wounded twin. Elites already have a lamp ceiling.
${Gore6.readability && DevFlags.compression ? '#define OP2_CLOSE_SPOT (uMost <= 0.0)' : ''}
#endif
uniform highp sampler2D boneTexture;
uniform int uExtraBase;
${WOUND_COMMON}
${RESPONSE_FRAGMENT}
#endif
#if defined(OP2_WOUNDS) || (defined(OP2_FAR) && defined(OP2_SKINNED))
#define OP2_WEARS
varying vec4 vWear;
flat varying int vRegion;
${Gore13.solid ? 'flat varying int vCutLayer;' : ''}
${OPENS ? `varying float vOpenNear;
${Gore6.punctures ? `#ifdef OP2_WOUNDS
#define OP2_OLD_MOUTH
vec4 op2OldMouth = vec4(0.0);
vec3 op2OldAxis = vec3(0.0);
float op2OldDistance = 1.0;
#endif` : ''}
${OPEN_COMMON}
${OPEN_PATCHES}` : ''}
#endif
#ifdef OP2_WOUNDS
#ifdef OP2_CONTACT
varying vec4 vWoundTilt;
#else
varying vec3 vWoundTilt;
#endif
varying float vWoundNear;
// A crater as big as a partial head wound tears out in a few lobes round its line, so it is not a round hole. A share
// of its radius, from where it sits, so each wound keeps its own shape.
float op2Lobes(vec3 off, vec3 axis, vec3 at) {
  vec3 b1 = normalize(cross(axis, abs(axis.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  float a = atan(dot(off, cross(axis, b1)), dot(off, b1));
  float ph = dot(at, vec3(371.0, 917.0, 533.0));
  return sin(a * 3.0 + ph) * 0.22 + sin(a * 5.0 + ph * 1.7) * 0.14 + sin(a * 9.0 + ph * 2.3) * 0.07;
}
#endif
vec4 op2Tri(vec3 p, vec3 w) {
  vec4 acc = vec4(0.0);
  if (w.x > 0.01) acc += texture2D(tDetail, p.zy) * w.x;
  if (w.y > 0.01) acc += texture2D(tDetail, p.xz) * w.y;
  if (w.z > 0.01) acc += texture2D(tDetail, p.xy) * w.z;
  return acc;
}
// Thin connected lines, from where noise crosses its middle value: the shape of mud drying out. That noise sits close
// to its middle almost everywhere, so the band has to be narrow to come out as a line at all.
float op2Crack(vec4 macro, vec4 micro) {
  #ifdef OP2_FAR
  return 0.0;
  #else
  return 1.0 - smoothstep(0.006, 0.02, abs(macro.a - 0.5 + (micro.a - 0.5) * 0.05));
  #endif
}
// The same, wide: the warm skin either side of a split that is still hot.
float op2CrackWide(vec4 macro, vec4 micro) {
  #ifdef OP2_FAR
  return 0.0;
  #else
  return 1.0 - smoothstep(0.012, 0.075, abs(macro.a - 0.5 + (micro.a - 0.5) * 0.05));
  #endif
}
// Height in meters to a bent normal. Unnormalized screen derivatives keep the strength independent of distance.
vec3 op2Bump(vec3 pos, vec3 n, float h, float face) {
  vec3 sx = dFdx(pos), sy = dFdy(pos);
  vec3 r1 = cross(sy, n), r2 = cross(n, sx);
  float det = dot(sx, r1) * face;
  vec3 g = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
  return normalize(abs(det) * n - g);
}
`;

/**
 * Wear you can see: how far through its skin a pixel is, from how much of its region's health pool is spent (`vWear`,
 * anatomy/glsl.ts). The skin goes by a threshold walking through noise, so it tears in patches, and the noise is the kind
 * of damage: rounds and blows leave ragged patches with pits, a blade opens long cuts across the limb, a blast strips it in
 * sheets and scorches what it leaves. At the joint the region comes off at, the last of the pool takes the skin all the way
 * round. Far off there is no noise to read: the vertex's own wear is the depth.
 */
const WEAR_DRIVER = /* glsl */ `
    if (vWear.x > 0.01) {
      #ifdef OP2_FAR
      sThrough = vWear.x * 0.9 + vWear.y * 0.4 - 0.42;
      #else
      float wide = texture2D(tDetail, vBind.xy * 0.31 + vBind.z * 0.23 + 0.11).a;
      // Spread out to fill 0..1, so about the share of the skin that is torn is the share of the pool that is spent.
      float patches = clamp((wide * 0.7 + macro.a * 0.22 + micro.r * 0.08 - 0.5) * 3.0 + 0.5, 0.0, 1.0);
      // Long thin lines slanting across the body: noise read slowly one way and fast the other, taken where it crosses its middle.
      vec2 across = vec2(vBind.x * 0.8 + vBind.y * 0.6 + vBind.z * 0.55, vBind.y * 0.8 - vBind.x * 0.6 + vBind.z * 0.3);
      float cuts = clamp(abs(texture2D(tDetail, vec2(across.x * 0.16, across.y * 1.1)).a - 0.5) * 6.5 + (micro.r - 0.5) * 0.04, 0.0, 1.0);
      float sheets = clamp((wide * 0.8 + macro.a * 0.2 - 0.5) * 3.4 + 0.5, 0.0, 1.0);
      float field = mix(mix(patches, cuts, vWear.z), sheets, vWear.w);
      sThrough = pow(vWear.x, 1.15) * 0.97 + vWear.y * 0.8 - field;
      #endif
      sChar = vWear.w * 0.5;
    }
`;

/**
 * Fire's burn-through, the second driver of SKIN_GONE (the gore update's F2: "fire should eat skin down to muscle and
 * bone"). `eaten` 0..1 (Character.setBurnThrough) walks a threshold through big patches of noise and through the distance
 * from where the fire caught, so the skin goes first and deepest there: raw edge, charred muscle, then slivers of bone.
 * What it bares is cooked, not wet: `sChar`. Plate does not burn through. Not while the Lance is dissolving the body.
 */
const FIRE_DRIVER = /* glsl */ `
    float sEaten = op2Extra(${EXTRA_FIRE + 1}).y;
    float sFireDepth = -1.0;
    if (sEaten > 0.004 && ex.z <= 1.0) {
      vec4 fireAt = op2Extra(${EXTRA_FIRE});
      float from = fireAt.w > 0.5 ? clamp(distance(vBind, fireAt.xyz) / OP2_FIRE_REACH, 0.0, 1.0) : 0.45;
      #ifdef OP2_FAR
      float patches = 0.35;
      #else
      float wide = texture2D(tDetail, vBind.xy * 0.31 + vBind.z * 0.23 + 0.11).a;
      // Spread out to fill 0..1, so the share of the skin that has melted away climbs steeply with sEaten.
      float patches = clamp((wide * 0.7 + macro.a * 0.22 + micro.r * 0.08 - 0.5) * 3.0 + 0.5, 0.0, 1.0);
      #endif
      ${CHAR_LOOK ? `// Burnt right through (the corpse's 0.75), about 0.6 of the skin has gone where the fire caught and 0.2 at the far end
      // of the body: charred meat in the splits of the crust, deepest where it caught. The baked far body draws the same
      // (Character.ts, bakeSkin).
      sFireDepth = sPlate > 0.5 ? -1.0 : (sEaten * 0.8 - from * 0.4 - patches) * 1.3;` : `// Deep melt: skin sloughs off into blistered/charred muscle and exposed skeletal bone across the whole body.
      sFireDepth = sPlate > 0.5 ? -1.0 : (sEaten * 1.35 - from * 0.35 - patches * 0.65) * 1.35;`}
      if (sFireDepth > sThrough) {
        sThrough = sFireDepth;
        sChar = OP2_FIRE_COOKED;
      }
    }
`;

/**
 * The skin is open here: the third driver, and the only one that takes the skin away (gore overhaul 2, stage 1). It
 * reads how open the body is at this pixel (anatomy/glsl.ts, `OPEN_COMMON`: the openings bullets wrote, and fire's
 * `setBurnOpen`), the same value what is under the skin and the far wall read. Past `OP2_OPEN_SKIN` the pixel is thrown
 * away and the inner body shows. Short of it the skin is still there and is painted by the one skin-gone path: bruised,
 * then raw (cooked, if the opening is a burn), with the fat under the skin as a pale line at the very edge. Its edge
 * wanders a few millimetres on the skin's own grain, on top of the outline every layer shares. Plate does not burn open.
 * Where no hole can be cut (the far level of detail, which has no inner body) the opening is painted: muscle, then bone.
 */
const OPEN_DRIVER = /* glsl */ `
    if (vOpenNear > 0.0) {
      float under;
      vec4 opn = op2Opens(vBind, vRegion, 0.0, under);
      float fireOpen = sPlate * op2FirePlate(vBind) > 0.5 ? 0.0 : op2FireOpen(vBind, op2Patches(vBind));
      float open = max(opn.x, fireOpen);
      // A round's opening (not fire's, which seals what it burns, and not a charred one) is torn: the skin is soaked
      // with blood out round it, and its last centimetres before the edge are torn meat in strands, as the old crater's
      // wall was (the owner's review of stage 1). opn.z is metres inside the nearest edge, negative outside it.
      float torn = fireOpen > opn.x ? 0.0 : 1.0 - opn.y;
      float shredGone = -1.0;
      if (torn > 0.0 && opn.z > -0.1) {
        #ifdef OP2_FAR
        float soak = smoothstep(-0.06, -0.01, opn.z);
        #else
        float soak = smoothstep(-0.085 - macro.r * 0.05, -0.006, opn.z + (macro.a - 0.5) * 0.03 + (micro.r - 0.5) * 0.006);
        // Wider below: it runs.
        soak = max(soak, smoothstep(-0.13, -0.02, opn.z) * smoothstep(0.4, 0.58, texture2D(tDetail, vec2(vBind.x * 4.1 + vBind.z * 3.3, vBind.y * 0.25)).a));
        float shredW = mix(0.018, 0.045, macro.r) * mix(1.0, 0.46, smoothstep(0.04, 0.10, vBind.y - op2Extra(OP2_OPEN).w));
        sShred = torn * smoothstep(-shredW, -0.003, opn.z + (micro.a - 0.5) * 0.007);
        shredGone = sShred * 0.2 - 0.1 + sShred * sShred * 0.05;
        #endif
        // A hand-sized stain on the trunk would tint an entire face. Keep the lip
        // and the surviving hood separate. Flowing blood still uses its own UV map.
        float facial = smoothstep(0.04, 0.10, vBind.y - op2Extra(OP2_OPEN).w);
        soak *= torn * mix(1.0, smoothstep(-0.028, -0.003, opn.z), facial);
        // A major break throws an uneven film over the surviving hood.
        // Leave the narrow wound rim and ordinary punctures alone.
        float splash = op2SectionEdge + (macro.a - 0.5) * 0.051 + (micro.r - 0.5) * 0.009;
        soak = max(soak, torn * facial * smoothstep(-0.074, -0.027, splash));
${Gore6.history ? `        if (opn.w < 0.0) {
          // Keep the line thin after its live rim and fibres retire.
          soak *= 0.7 * smoothstep(-0.012, -0.001, opn.z);
          sShred = 0.0;
          shredGone = -1.0;
        }` : ''}
        // Darker than the shredded pass first drew it (the owner, 2 Dec 2026: the old wounds' blood was darker and spread wider).
        sAlb = mix(sAlb, mix(${Gore13.solid ? 'vec3(0.165, 0.0055, 0.0065), vec3(0.125, 0.0038, 0.0046)' : 'vec3(0.13, 0.005, 0.006), vec3(0.055, 0.002, 0.003)'}, soak * soak) * sDried, soak * 0.94);
        sRough = mix(sRough, mix(0.22, 0.62, sDry), soak);
        sMetal *= 1.0 - soak * 0.85;
        sH *= 1.0 - soak * 0.8;
      }
      if (open > 0.0 || shredGone > -0.1) {
        float openChar = fireOpen > opn.x ? 1.0 : opn.y;
        // Less of that where fire is the driver: its holes are broken up already, and a wobble on top leaves crumbs of
        // skin hanging in the air.
        open += ((macro.a - 0.5) * 0.09 + (micro.r - 0.5) * 0.03) * smoothstep(0.02, 0.12, open) * (fireOpen > opn.x ? 0.3 : 1.0);
        #if defined(OP2_WOUND_DISCARD) && !defined(OP2_FAR)
        if (open > OP2_OPEN_SKIN) discard;
        float gone = max(open / OP2_OPEN_SKIN * 0.21 - 0.1, shredGone);
        sFat = smoothstep(0.9, 0.98, open / OP2_OPEN_SKIN) * (1.0 - openChar) * (1.0 - sShred * 0.7);
        #else
        float gone = open < OP2_OPEN_SKIN ? max(open / OP2_OPEN_SKIN * 0.21 - 0.1, shredGone) : mix(0.11, 0.64, smoothstep(OP2_OPEN_SKIN, OP2_OPEN_MUSCLE + 0.12, open));
        #endif
        if (gone > sThrough) {
          sThrough = gone;
          sChar = max(openChar, sChar * step(0.9, sChar));
        }
      }
    }
`;

/**
 * The torn rim of a round's opening (\`sShred\`, OPEN_DRIVER): meat pulled into strands that hang down the body, wet and
 * catching the light along each one, with dark gaps between them, sunk by the bump. The old crater drew this by sinking
 * the skin's own triangles and stretching its grain; this draws it on the skin as it is.
 */
const SHRED = /* glsl */ `
    #ifndef OP2_FAR
    if (sShred > 0.0) {
      float fib = texture2D(tDetail, vec2(vBind.x * 37.0 + vBind.z * 29.0, vBind.y * 3.2 + vBind.x * 2.0)).a;
      float fine = texture2D(tDetail, vec2(vBind.x * 83.0 + vBind.z * 61.0 + 0.3, vBind.y * 7.0 + 0.17)).r;
      float strands = smoothstep(0.52, 0.78, fib * 0.65 + fine * 0.35);
      float gap = smoothstep(0.42, 0.22, fib * 0.65 + fine * 0.35);
      vec3 meat = mix(vec3(0.17, 0.012, 0.011), vec3(0.36, 0.11, 0.095), strands);
      sAlb = mix(sAlb, meat * sDried, sShred * 0.75);
      sAlb = mix(sAlb, ${Gore13.solid ? 'vec3(0.145, 0.008, 0.009)' : 'vec3(0.06, 0.004, 0.005)'}, sShred * gap * 0.6);
      sRough = mix(sRough, mix(mix(0.3, 0.14, strands), 0.6, sDry), sShred);
      sMetal *= 1.0 - sShred;
      sWoundH += ((strands - gap) * 0.0022 - 0.002) * sShred;
      sBare = max(sBare, sShred * mix(0.45, 0.7, strands) * (1.0 - sDry * 0.55));
    }
    #endif
`;

/**
 * While active flames lick the body, the sloughing melt rim has a faint cherry-red heat sear rather than a cartoon neon outline.
 */
const FIRE_GLOW = /* glsl */ `
    if (sFireDepth > -0.05) {
      float flames = clamp(op2Extra(${EXTRA_FIRE + 1}).x * 2.5 - 1.5, 0.0, 1.0);
      float rim = smoothstep(-0.05, 0.0, sFireDepth) * (1.0 - smoothstep(0.0, 0.045, sFireDepth));
      float fibres = smoothstep(0.62, 0.85, texture2D(tDetail, vec2(vBind.x * 13.0 + vBind.z * 9.0, vBind.y * 2.4)).a) * smoothstep(0.0, 0.1, sFireDepth);
      sGlow += vec3(0.9, 0.16, 0.02) * flames * (rim * 0.55 + fibres * 0.08);
    }
`;

/**
 * What a pixel looks like with its skin gone to `sThrough`, whatever took it (the comment where it is used has the scale):
 * bruised just outside the tear, a raw edge, then muscle with its fibres running the length of the body and fat near the
 * edge, then bone with blood standing on it. Painted on the skin and sunk by the bump, at every level of detail, with no
 * extra draw. `sChar` melts and carbonizes it: shrunken blackened-mahogany muscle revealing soot-stained charred ribs,
 * skull, and limb bones in 3D relief.
 */
const SKIN_GONE = /* glsl */ `
    if (sThrough > -0.1) {
      float bruise = smoothstep(-0.1, 0.0, sThrough);
      float raw = smoothstep(0.0, 0.028, sThrough);
      float meat = smoothstep(0.12, 0.24, sThrough);
      // Bone shows as long slivers down the length of the body, where the meat is thinnest over it, not as blots.
      float shaft = texture2D(tDetail, vec2(vBind.x * 2.6 + vBind.z * 2.1, vBind.y * 0.42)).a;
      float bone = smoothstep(0.5, 0.57, sThrough - abs(shaft - 0.5) * 1.5);
${CHAR_LOOK ? `      float skullHollow = 0.0;
      if (sChar > 0.5) {
        // Burnt: bone shows only where the flesh over it is thinnest, the face, the front of the shins and the hands, and
        // there only as the slivers above. Everywhere else the deepest burn is charred meat. Bind space, a 1.85 m man.
        float face = smoothstep(1.5, 1.56, vBind.y) * smoothstep(0.0, 0.04, vBind.z);
        float shins = smoothstep(0.1, 0.16, vBind.y) * (1.0 - smoothstep(0.42, 0.5, vBind.y)) * smoothstep(0.0, 0.03, vBind.z);
        float hands = smoothstep(0.3, 0.34, abs(vBind.x)) * (1.0 - smoothstep(1.0, 1.06, vBind.y));
        bone *= clamp(face + shins + hands, 0.0, 1.0);
        // The eyes and nose sink into dark hollows.
        float eyeSocket = smoothstep(0.05, 0.015, length(vec2(abs(vBind.x) - 0.036, vBind.y - 1.65))) * step(0.0, vBind.z);
        float nasal = smoothstep(0.032, 0.01, length(vec2(vBind.x, vBind.y - 1.60))) * step(0.0, vBind.z);
        skullHollow = clamp(eyeSocket + nasal, 0.0, 1.0) * face * smoothstep(0.3, 0.6, sThrough);
      }
` : `      // Fire-melted remains (sChar > 0.5): expose anatomical skeletal structure — ribcage bars, sternum/spine, skull, and limb shafts.
      float skullHollow = 0.0;
      if (sChar > 0.5) {
        float torsoBand = smoothstep(0.96, 1.06, vBind.y) * (1.0 - smoothstep(1.38, 1.48, vBind.y)) * (1.0 - smoothstep(0.16, 0.25, abs(vBind.x)));
        float ribWave = sin((vBind.y + abs(vBind.x) * 0.22) * 86.0) * 0.5 + 0.5;
        float ribRidge = smoothstep(0.42, 0.68, ribWave) * torsoBand;
        float centerCol = (1.0 - smoothstep(0.025, 0.06, abs(vBind.x))) * torsoBand;
        float skullZone = smoothstep(1.48, 1.56, vBind.y);
        // Sunken dark orbital sockets & nasal cavity on the front of the charred skull.
        float eyeSocket = smoothstep(0.05, 0.015, length(vec2(abs(vBind.x) - 0.036, vBind.y - 1.65))) * step(0.0, vBind.z);
        float nasal = smoothstep(0.032, 0.01, length(vec2(vBind.x, vBind.y - 1.60))) * step(0.0, vBind.z);
        skullHollow = clamp(eyeSocket + nasal, 0.0, 1.0) * skullZone * smoothstep(0.35, 0.65, sThrough);
        float limbShaft = smoothstep(0.35, 0.62, sThrough - abs(shaft - 0.5) * 1.15);
        float skeleton = max(limbShaft, max(max(ribRidge, centerCol) * smoothstep(0.32, 0.62, sThrough), skullZone * smoothstep(0.28, 0.56, sThrough) * (1.0 - skullHollow)));
        bone = max(bone, skeleton * sChar);
      }
`}      float streak = texture2D(tDetail, vec2(vBind.x * 13.0 + vBind.z * 9.0, vBind.y * 2.4)).a * 0.65 + micro.r * 0.35;
      vec3 under = mix(vec3(0.3, 0.032, 0.03), vec3(0.1, 0.007, 0.011), smoothstep(0.3, 0.7, streak));
      // Fat under the skin, in clumps, where the tear is shallow (blistered yellowish seared fat on burn edges).
      under = mix(under, vec3(0.42, 0.27, 0.13), smoothstep(0.66, 0.76, macro.a * 0.7 + micro.a * 0.3) * 0.22 * (1.0 - meat));
      under = mix(under, under * 0.55, meat * 0.5);
      // Bone is never clean: blood sits on it on ballistic wounds; fire leaves soot-stained ash-ivory bone with carbonized mottling.
      float film = smoothstep(0.36, 0.64, macro.a * 0.55 + micro.a * 0.45);
      vec3 rawBone = mix(vec3(0.66, 0.6, 0.48) * (0.72 + micro.r * 0.36), vec3(0.13, 0.012, 0.01), film * 0.6);
      float sootPatch = smoothstep(0.48, 0.78, macro.r * 0.6 + micro.a * 0.4);
      ${CHAR_LOOK ? `// Burnt bone is a sooty grey-brown, never cream.
      vec3 charredBone = mix(vec3(0.3, 0.27, 0.22) * (0.72 + micro.r * 0.3), vec3(0.06, 0.05, 0.045), sootPatch * 0.75);` : `vec3 charredBone = mix(vec3(0.6, 0.54, 0.43) * (0.72 + micro.r * 0.3), vec3(0.12, 0.1, 0.09), sootPatch * 0.68);`}
      under = mix(under, mix(rawBone, charredBone, sChar), bone);
      // Charred shrunken meat: tarry blackened-mahogany tendons with dark seared crimson deep in the fibres, never flat salmon.
      vec3 charredMeat = ${CHAR_LOOK ? 'mix(vec3(0.016, 0.01, 0.008), vec3(0.007, 0.0065, 0.006), smoothstep(0.3, 0.65, streak))' : 'mix(vec3(0.055, 0.015, 0.01), vec3(0.016, 0.011, 0.01), smoothstep(0.35, 0.72, streak))'} + vec3(0.005, 0.004, 0.004);
      under = mix(under, charredMeat, sChar * (1.0 - bone));
      // Deep blackened eye/nasal cavities on charred skull.
      under = mix(under, vec3(0.006, 0.005, 0.005), skullHollow);
      // Dried: not for bone, which only loses the wet on it.
      under *= mix(vec3(1.0), sDried, 1.0 - bone * 0.6);
      sAlb = mix(sAlb, ${Gore13.solid ? 'mix(vec3(0.150, 0.0075, 0.0085), vec3(0.04, 0.005, 0.009), sChar)' : 'vec3(0.04, 0.005, 0.009)'}, bruise * 0.72 * (1.0 - sMetal * 0.5));
      sAlb = mix(sAlb, under, raw);
      sRough = mix(sRough, mix(mix(mix(0.24, 0.4, streak), 0.52, bone), 0.62, sDry * 0.8), raw);
      sMetal *= 1.0 - raw;
      sEmis *= 1.0 - raw;
      sH *= 1.0 - raw * 0.8;
      // Sunk below the skin's torn/melted edge, deeper in shrunken meat and skull hollows, with skeletal bone standing proud.
      sWoundH -= raw * 0.003 + meat * 0.0048 + skullHollow * 0.006 - bone * (0.0025 + sChar * 0.0022) + (streak - 0.5) * 0.0012 * raw;
      // What a fire bared (sChar 0.95) counts as wholly burnt for the light (the charred look): at 0.95 a twentieth of a
      // weapon light got past the cap below and turned the bared patches tan.
      float sCooked = ${CHAR_LOOK ? 'max(sChar, step(0.5, sChar))' : 'sChar'};
      sBare = raw * (1.0 - sCooked);
      // Charred meat gives back dark tarry contrast; charred bone catches more light so ribs/skull/shafts clearly read.
      sCoal = mix(sCoal, sCooked, raw);
      sMost = mix(sMost, mix(OP2_COOKED_MOST, OP2_BONE_MOST, bone), raw);
      // Charred meat has crusty dry roughness with occasional glossy rendered/weeping spots; bone is dry chalky-matte.
      float blisterWet = smoothstep(0.7, 0.88, macro.a) * (1.0 - meat) * 0.35;
      sRough = mix(sRough, 0.86 - blisterWet, raw * sChar * (1.0 - bone));
      sRough = mix(sRough, 0.72, raw * sChar * bone);
    }
`;

/**
 * Round a solid opening (gore 13, anatomy/flesh): the surface stops on the shared edge, under the lip built there. Outside
 * it, it is wet with blood, thinning out unevenly and running down; it is never ringed with black. Where no hole can be cut
 * (far off) what lies in the hole is painted.
 */
const SOLID_EDGE = /* glsl */ `
  #ifdef OP2_WEARS
  float op2SolidNear = vOpenNear;
  #ifdef OP2_WOUNDS
  op2SolidNear = max(op2SolidNear, vWoundNear);
  #endif
  if (op2SolidNear > 0.0) {
    float fe = op2FleshEdge(vBind, vRegion, vCutLayer);
    // What his clothes hide of each other (the top of the trousers under a jacket) went with what lay over it.
    if (fe >= 0.0 && op2Nested(vBind, normalize(vBindN), vRegion)) fe = -0.03;
    if (fe < 0.0) {
      #if defined(OP2_WOUND_DISCARD) && !defined(OP2_FAR)
      discard;
      #else
      float deepIn = smoothstep(0.0, 0.035, -fe), strand = texture2D(tDetail, vec2(vBind.x * 13.0 + vBind.z * 9.0, vBind.y * 2.4)).a;
      vec3 meat = mix(vec3(0.21, 0.013, 0.014), vec3(0.47, 0.07, 0.055), smoothstep(0.3, 0.7, strand));
      float bar = smoothstep(0.35, 0.8, sin((vBind.y + abs(vBind.x) * 0.22) * 150.0)) * smoothstep(0.03, 0.05, -fe) * step(0.5, float(vRegion == 1));
      sAlb = mix(mix(vec3(0.72, 0.42, 0.26), meat, deepIn), vec3(0.68, 0.55, 0.40), bar * 0.8);
      sRough = 0.3; sMetal = 0.0; sH = 0.0; sBare = max(sBare, 0.9);
      sWoundH -= 0.004 * deepIn;
      #endif
    } else if (fe < 0.13) {
      float run = texture2D(tDetail, vec2(vBind.x * 4.1 + vBind.z * 3.3, vBind.y * 0.25)).a;
      float reach = 0.016 + 0.05 * macro.r + 0.055 * smoothstep(0.42, 0.7, run);
      float soak = (1.0 - smoothstep(reach * 0.25, reach, fe + (micro.a - 0.5) * 0.010)) * (1.0 - smoothstep(0.35, 0.55, min(burn, 1.0)));
      float thick = 1.0 - smoothstep(0.0, 0.017, fe + (macro.a - 0.5) * 0.012);
      vec3 red = sAlb * vec3(0.42, 0.055, 0.05) + mix(vec3(0.105, 0.0026, 0.0034), vec3(0.17, 0.0045, 0.005), thick);
      sAlb = mix(sAlb, red * sDried, soak * 0.94);
      sRough = mix(sRough, mix(mix(0.36, 0.16, thick), 0.62, sDry), soak);
      sMetal *= 1.0 - soak * 0.85;
      sH *= 1.0 - soak * 0.6;
      sBare = max(sBare, soak * mix(0.4, 0.75, thick) * (1.0 - sDry * 0.5));
    }
  }
  #endif
`;

/**
 * What fire does to a surface, for a body (per instance, from its texels) and for the kit it carries (`charred`, below).
 * Ahead of the burn front, skin blisters and scalds angry crimson with weeping gloss. Behind it: crusty carbonized black
 * skin and grey ash flaking, splitting open into dark seared fissures with only a subtle dull cherry-red coal while actively
 * burning — avoiding the glowing magma/ember-statue look so melted flesh and charred bone lead visually.
 */
const BURN_SURFACE = /* glsl */ `
    float edge = burn * 1.45 - 0.2;
    float behind = edge - n;
    float charred = smoothstep(-0.1, 0.08, behind);
    float flesh = 1.0 - sMetal;
    float ember = smoothstep(0.025, 0.0, abs(behind)) * step(burn, 0.995) * heat;
    float crack = op2Crack(macro, micro) * charred * flesh;
    float scald = smoothstep(-0.38, -0.08, behind) * (1.0 - charred) * flesh;
    float blister = smoothstep(0.58, 0.78, micro.a * 0.6 + macro.r * 0.4) * scald;
${BURN_AWAY ? `    // Seared, not pink (stage 3a: a burning man went salmon for a second or two before he charred). Cloth scorches
    // brown and stiff; skin sears dark red going brown, mottled, with pale blisters and dark lifting patches, and goes
    // darker the nearer the char's edge; only the blisters keep a wet shine.
    float weave = vDetailW.y;
    float sear = smoothstep(-0.38, -0.02, behind);
    float mottle = smoothstep(0.35, 0.7, macro.a * 0.6 + micro.r * 0.4);
    vec3 seared = mix(vec3(0.115, 0.022, 0.012), vec3(0.05, 0.016, 0.009), sear) * mix(1.0, 0.55, mottle);
    vec3 scorched = mix(vec3(0.085, 0.05, 0.026), vec3(0.03, 0.019, 0.012), sear) * mix(1.0, 0.6, mottle);
    sAlb = mix(sAlb, mix(seared, scorched, weave), scald * 0.9);
    sAlb = mix(sAlb, vec3(0.2, 0.13, 0.07), blister * 0.32 * (1.0 - weave));
    sRough = mix(sRough, mix(0.62, 0.85, weave), scald);
    sRough = mix(sRough, 0.3, blister * (1.0 - weave) * 0.8);
    sWoundH += (blister * (1.0 - weave) * 0.0012 - mottle * scald * 0.0006);` : `    sAlb = mix(sAlb, vec3(0.24, 0.022, 0.016) + sAlb * vec3(0.32, 0.06, 0.04), scald * 0.82);
    sAlb = mix(sAlb, vec3(0.36, 0.14, 0.08), blister * 0.45);
    sRough = mix(sRough, 0.22, scald * 0.65);`}
    // Char: brown where the edge has only just passed, then black (the charred look: a near-neutral black, so a hard light
    // shows matt black crust and not mahogany).
    vec3 coal = mix(${CHAR_LOOK ? 'vec3(0.03, 0.017, 0.012), vec3(0.0095, 0.009, 0.0085)' : 'vec3(0.036, 0.016, 0.01), vec3(0.01, 0.009, 0.009)'}, smoothstep(0.04, 0.36, behind));
    float ash = smoothstep(0.56, 0.74, micro.a * 0.55 + macro.r * 0.45) * smoothstep(0.22, 0.62, behind) * (1.0 - heat * 0.5);
    // Flecks of grey ash in the crust (the charred look: a dusting, not a coat of paint).
    coal = mix(coal, ${CHAR_LOOK ? 'vec3(0.085, 0.08, 0.075), ash * 0.5' : 'vec3(0.22, 0.21, 0.195), ash * 0.65'});
    // Soot on plate: black, but still plate under it.
    coal = mix(sAlb * 0.07 + vec3(0.008), coal, flesh);
    sAlb = mix(sAlb, coal, charred);
    sRough = mix(sRough, mix(0.72, 0.95, flesh), charred);
    sMetal *= 1.0 - charred * 0.6;
    sCoal = charred;
    sEmis *= 1.0 - charred;
    // Charred skin splits open into recessed dark seared meat fissures as it shrinks.
    float live = max(heat, 1.0 - step(0.995, burn));
    sAlb = mix(sAlb, mix(vec3(0.024, 0.006, 0.005), vec3(0.11, 0.009, 0.006), live), crack);
    sRough = mix(sRough, mix(0.76, 0.32, live), crack);
    sWoundH -= crack * 0.0022;
    ${CHAR_LOOK ? `// A dull orange glow in the splits while it is hot (heat: 1 alight, then the smoulder's cooling, gore/fire.ts), going
    // out patch by patch as it cools: a crust with coals in its cracks, not an ember statue.
    float lit = heat * smoothstep(1.0 - heat * 1.15, 1.25 - heat * 1.15, macro.r * 0.55 + micro.a * 0.45);
    sGlow += vec3(0.95, 0.3, 0.05) * (ember * 0.7 + crack * (burn * (1.0 - burn) * 0.3 + lit * 0.85) + op2CrackWide(macro, micro) * charred * flesh * lit * 0.07);` : `// Restrained dull cherry-red coal strictly inside active hot fissures — never a bright orange ember shell.
    float lit = heat * heat * smoothstep(1.05 - heat * 1.1, 1.3 - heat * 1.1, macro.r * 0.55 + micro.a * 0.45);
    sGlow += vec3(0.85, 0.13, 0.02) * (ember * 0.55 + crack * (burn * (1.0 - burn) * 0.25 + lit * 0.22) + op2CrackWide(macro, micro) * charred * flesh * lit * 0.04);`}
    #ifdef OP2_FAR
    sGlow += vec3(0.85, 0.13, 0.02) * (charred * flesh * heat * heat * 0.03);
    #endif
`;

const FRAG_SURFACE = /* glsl */ `
vec3 sAlb = vColorAO.rgb;
float sRough = vMatV.x;
float sMetal = vMatV.y;
float sEmis = vMatV.z;
vec3 sN = normalize(vBindN);
#ifdef OP2_ATLAS
if (vMatV.w > 0.5) {
  vec4 ta = texture2D(tAtlasA, vAtlasUv);
  vec4 tb = texture2D(tAtlasB, vAtlasUv);
  sAlb = ta.rgb;
  sMetal = clamp(ta.a * 2.0, 0.0, 1.0);
  sEmis = clamp(ta.a * 2.0 - 1.0, 0.0, 1.0);
  if (sEmis > 0.0) sMetal = 0.0;
  sN = normalize(tb.xyz * 2.0 - 1.0);
  sRough = tb.a;
  #if !defined(USE_SKINNING) && !defined(USE_INSTANCING)
  if (vMatV.w > 1.5) {
    float soak = 1.0 - vColorAO.g;
    sAlb = sAlb * vColorAO.rgb + vec3(0.027, 0.0006, 0.0006) * soak * vColorAO.r;
    sRough = mix(sRough, 0.39, soak);
    sMetal *= 1.0 - soak * 0.64;
    sEmis = 0.0;
    if (vMatV.w > 2.5) {
      sRough = mix(sRough, mix(0.91, 0.61, vDetailW.z), vMatV.x);
      sAlb += vec3(0.44, 0.056, 0.008) * vMatV.y + vec3(0.072, 0.23, 0.67) * vMatV.z;
      sEmis = max(vMatV.y, vMatV.z) * 0.47;
    }
  }
  #endif
}
#endif

// Authored albedo is true to the materials, which is too dark for a world this dim. This curve lifts the
// darks about 2.8x and leaves the brights alone, so gear keeps its detail in a shadowed underpass.
// It scales by peak channel, so hue survives and flesh stays saturated red. Bare metal keeps more of its true
// value, because albedo is its reflectance and a lift reads as chrome.
sAlb *= mix(3.0 / (1.0 + max(sAlb.r, max(sAlb.g, sAlb.b)) * 2.4), 1.0, sMetal * 0.6);

#ifdef OP2_FAR
vec4 micro = vec4(0.5);
vec4 macro = vec4(0.5);
float sH = 0.0;
#else
vec3 tw = pow(abs(sN), vec3(4.0));
tw /= tw.x + tw.y + tw.z;
vec4 micro = op2Tri(vBind * 7.0, tw);
vec4 macro = op2Tri(vBind * 0.9 + 0.37, tw);
float sH = dot(micro, vDetailW) - 0.5;
sAlb *= 1.0 + sH * 0.22;
sRough = clamp(sRough + sH * 0.26, 0.05, 1.0);
#endif
float sBumpScale = dot(vDetailW, vec4(0.00035, 0.0005, 0.00011, 0.0004));
vec3 sGlow = vec3(0.0);
float sWoundH = 0.0;
float sCut = 0.0, sFilm = 0.0;
// How much of this pixel is raw flesh laid bare (SKIN_GONE): it is lit warm from the eye, or red would be black here.
float sBare = 0.0;
// How much of this pixel is burnt (char, soot, cooked flesh), and the most light such a pixel gives back whatever is
// shone on it (FRAG_AO): char is black under a weapon light too.
float sCoal = 0.0, sMost = OP2_COAL_MOST;
${OPENS ? 'vec3 sFlat = vec3(0.0, 0.0, 1.0);' : ''}

#ifdef OP2_SKINNED
{
  vec4 ex = op2Extra(${EXTRA_PARAMS});
  vec4 info = op2Extra(${EXTRA_INFO});
  float blood = ex.x, flash = ex.y, burn = ex.z, frost = ex.w;
  // Drying (Character.setDry; gore dries the dead where they lie): the blood on the skin and the flesh a wound or wear
  // has bared go darker, browner and dull, as the blood on the floor round the body does.
  float sDry = op2Extra(${EXTRA_FIRE + 1}).w;
  ${REOPEN_MASK}
  vec3 sDried = mix(vec3(1.0), vec3(0.58, 0.44, 0.44), sDry);
  float seed = info.y;
  float grain = macro.r * 0.6 + macro.a * 0.4;
  // Plate, as it was before anything charred it: it soots, but it does not burn through.
  float sPlate = sMetal;
  #ifdef OP2_TEAR_HEAT
  float rimDose = 0.0, rimHeat = 0.0;
  #endif

  if (burn > 0.001) {
    float n = grain * 0.7 + micro.b * 0.3;
    // Past 1 the body is vaporizing (Gore.vaporize): fully charred, lit from inside, and eaten away from 1 to 2.
    float vapor = clamp(burn - 1.0, 0.0, 1.0);
    burn = min(burn, 1.0);
    if (vapor > 0.0) {
      float hole = vapor * 1.2 - 0.12;
      if (n < hole) discard;
      float rim = smoothstep(0.09, 0.0, n - hole);
      float hot = 1.0 - smoothstep(0.0, 0.5, vapor);
      sGlow += vec3(0.45, 0.8, 1.0) * hot * (1.4 + 1.2 * micro.g) + vec3(1.0, 0.42, 0.08) * rim * 9.0;
    }
    // How hot the char still is: 1 alight, fading to 0 cold (Character.setEmber, kept by gore/fire.ts).
    float heat = op2Extra(${EXTRA_FIRE + 1}).x;
    // Where the fire caught (Character.setBurnOrigin): with one, the threshold is mostly how far a pixel is from it, so
    // the burn walks out across the body from there with a ragged edge, and is whole by about 0.75. Without one (a
    // blast's burn, lava) it comes up through the noise everywhere at once, as it always did.
    vec4 fireAt = op2Extra(${EXTRA_FIRE});
    vec2 blastWind = op2Extra(${EXTRA_BURN}).zw;
    if (dot(blastWind,blastWind) > 0.25 && vapor == 0.0)
      burn *= clamp(0.5 - 12.0 * (dot(vBind.xz,blastWind) + (grain - 0.5) * 0.09),0.0,1.0);
    if (fireAt.w > 0.5) n = n * 0.42 + clamp(distance(vBind, fireAt.xyz) / OP2_FIRE_REACH, 0.0, 1.0) * 0.72;
    ${BURN_SURFACE}
    ${HEAT_SCALES}
    #ifdef OP2_TEAR_HEAT
    if (vapor == 0.0) {
      rimDose = smoothstep(-0.23, 0.46, behind);
      rimHeat = heat;
    }
    #endif
  }

  #ifdef OP2_WEARS
  {
    // Skin gone: one look for everything that takes the skin off a body without cutting a hole in it. Runs BEFORE
    // blood maps and 3D bullet holes so localized blood trails and punctures always read cleanly on top of torn flesh.
    float sThrough = -1.0, sChar = 0.0, sFat = 0.0, sShred = 0.0;
    ${WEAR_DRIVER}
    ${FIRE_DRIVER}
    ${OPENS ? OPEN_DRIVER : ''}
    ${SKIN_GONE}
    ${OPENS ? `// The fat under the skin, as a pale line where the skin stops at an opening.
    sAlb = mix(sAlb, vec3(0.4, 0.27, 0.14) * (0.8 + micro.a * 0.4), sFat * 0.6);
    sRough = mix(sRough, 0.3, sFat);
    ${SHRED}` : ''}
    ${FIRE_GLOW}
  }
  #endif

  bool hasBloodMap = false;
  #ifdef OP2_WICKING
  float bankCoverage = 0.0;
  #endif
  #ifdef OP2_BLOOD_MAP
  vec4 bmInfo = op2Extra(${EXTRA_BLOOD_MAP});
  hasBloodMap = bmInfo.x > 0.5;
  #endif

  #ifdef OP2_BLOOD_FLOW
  // Blood from the wounds (gore overhaul 2): a body with a blood map gets its blood only from what its wounds painted
  // there, never body-wide blotches; one without (far away, or past the pool's 32 layers) keeps them.
  float gBlood = hasBloodMap ? 0.0 : blood;
  #else
  float gBlood = hasBloodMap ? blood * 0.35 : blood;
  #endif
  if (gBlood > 0.001) {
    // Coverage grows out of the creases: the threshold walks down through the noise as blood rises.
    // When a character owns a live dynamic UV blood map, global blotches step back so localized wound bleeding leads.
    float t = mix(0.9, 0.7, gBlood);
    float m = smoothstep(t, t + 0.2, grain * 0.7 + macro.a * 0.14 + micro.r * 0.16 + (1.0 - vColorAO.a) * 0.3);
    // Even the deepest creases start dry, then darken as the stain spreads out of them.
    m *= smoothstep(0.0, 0.45, gBlood);
    sAlb = mix(sAlb, mix(vec3(0.15, 0.004, 0.005), vec3(0.07, 0.002, 0.004), macro.a) * sDried, m * 0.9);
    sRough = mix(sRough, mix(0.2, 0.62, sDry), m);
    sMetal *= 1.0 - m;
  }

  #ifdef OP2_BLOOD_MAP
  if (hasBloodMap) {
    vec2 bm = texture(tBloodMap, vec3(vAtlasUv, bmInfo.x - 1.0)).rg;
    float bCov = bm.r;
    #ifdef OP2_WICKING
    bankCoverage = smoothstep(0.025, 0.6, bCov);
    #endif
    if (bCov > 0.01) {
      float bFresh = bm.g * (1.0 - sDry);
      float edgeNoise = (grain - 0.5) * 0.22 + (micro.g - 0.5) * 0.14;
      float soak = smoothstep(0.02, 0.42, bCov + edgeNoise * (1.0 - bCov));
      float thick = smoothstep(0.32, 0.85, bCov + edgeNoise * 0.35);
      float damp = soak * (1.0 - sCoal * 0.75);
      // Pure stain: thin edges absorb into fabric/skin; thicker collars & rivulets pool dark glossy crimson,
      // with actively pumping arterial blood reading slightly brighter and wetter until bleeding stops.
      #ifdef OP2_BLOOD_FLOW
      // Vivid wet crimson for fresh running streaks so they clearly read against dark navy uniform cloth and armor plates,
      // while absorbed edges and aging/dried blood still deepen naturally through bFresh and sDried.
      float hard = vDetailW.z + vDetailW.w;
      vec3 absorbed = sAlb * vec3(0.32, 0.05, 0.05) + vec3(0.09, 0.0022, 0.0028);
      absorbed.r = max(absorbed.r, 0.14);
      absorbed = mix(absorbed, vec3(0.21, 0.005, 0.006), hard);
      vec3 pooled = mix(vec3(0.24, 0.006, 0.007), vec3(0.12, 0.0025, 0.0035), thick);
      vec3 arterial = vec3(0.36, 0.010, 0.012);
      vec3 stainCol = mix(absorbed, mix(pooled, arterial, bFresh * 0.85), thick) * sDried;
      damp = max(damp, hard * smoothstep(0.02, 0.2, bCov) * (1.0 - sCoal * 0.75));
      ${IMPACT_FILM}
      sAlb = mix(sAlb, stainCol, damp * mix(mix(0.88, 0.97, hard), 0.99, thick));
      #else
      vec3 absorbed = sAlb * vec3(0.45, 0.10, 0.10) + vec3(0.085, 0.004, 0.005);
      vec3 pooled = mix(vec3(0.20, 0.007, 0.008), vec3(0.105, 0.003, 0.004), thick);
      vec3 arterial = vec3(0.32, 0.012, 0.013);
      vec3 stainCol = mix(absorbed, mix(pooled, arterial, bFresh * 0.68), thick) * sDried;
      sAlb = mix(sAlb, stainCol, damp * mix(0.80, 0.97, thick));
      #endif
      #ifdef OP2_BLOOD_FLOW
      float wetRough = mix(mix(0.30, 0.18, hard), mix(0.13, 0.07, bFresh), thick);
      #else
      float wetRough = mix(0.32, mix(0.13, 0.08, bFresh), thick);
      #endif
      sRough = mix(sRough, mix(wetRough, 0.62, sDry), damp);
      sMetal *= 1.0 - damp * 0.88;
      sH *= 1.0 - thick * 0.82;
      #ifdef OP2_BLOOD_FLOW
      // Warm fill keeps fresh crimson streaks legible under cool moonlit/ambient lighting instead of crushing to navy shadow.
      sBare = max(sBare, damp * mix(mix(0.18, 0.28, hard), mix(0.28, 0.46, bFresh), thick) * (1.0 - sDry * 0.65) * (1.0 - sCoal));
      #else
      sBare = max(sBare, damp * mix(0.34, 0.78, thick) * (1.0 - sDry * 0.65) * (1.0 - sCoal));
      #endif
    }
  }
  #endif

  ${Gore13.solid ? SOLID_EDGE : ''}
  #ifdef OP2_WOUNDS
  ${CONTACT_FOLD}
  if (vWoundNear > 0.0${Gore6.punctures && OPENS ? ' || op2OldMouth.w > 0.0' : ''}) {
    int wounds = ${Gore6.punctures && OPENS ? 'vWoundNear > 0.0 ? int(info.x) : 0' : 'int(info.x)'};
    // When the dynamic UV blood walker is active, keep the wound shader's own stain tight to the puncture rim
    // instead of smearing a coarse vertical stripe over the gravity-accurate rivulets.
    float runBlood = hasBloodMap ? 0.0 : blood;
    float stainScale = hasBloodMap ? 0.55 : 1.0;
    // Metres outside the nearest cut, and how much of each kind of damage this pixel is in.
    float edge = 1.0, rimWidth = 0.01, funnel = 0.0, bruise = 0.0, stain = 0.0, scorch = 0.0, pit = 0.0, torn = 0.0, edgeGash = 0.0, edgeSear = 0.0, headRim = 0.0;
    vec3 edgeAt = vBind, edgeAxis = vec3(0.0, 0.0, 1.0);
    float impactSize = 0.0, impactWear = 0.0, tornLayer = 0.0;
    #ifdef OP2_WICKING
    float bankLoad = -1.0, bankWet = 1.0;
    #endif
    #ifdef OP2_PUNCTURE_LINING
    bool pinhole = false;
    #endif
    // Skin tears along a few long lines, not at every grain of it. Big wounds wander on a big noise, and only the finest
    // grain reaches the very edge, in millimetres, or the edge breaks up into islands. One tap, skewed so that no face of
    // the body lies flat to it, because this is only ever the wobble in an edge.
    float tearBig = (texture2D(tDetail, vBind.xy * 0.31 + vBind.z * 0.23 + 0.11).a - 0.5) * 2.6;
    float tear = (macro.a - 0.5) * 2.0;
    float tearFine = (micro.r - 0.5) * 0.0075;
    // Burnt away (stage 3a): a hole in a charred body is a hole in a crust: no blood round it, its wall and rim charred
    // meat, from the soot line (gore/fire.ts FireTuning.sootFrom, char 0.5) on, as gore makes its pieces dry.
    float wCooked = ${BURN_AWAY ? 'smoothstep(0.35, 0.55, min(burn, 1.0))' : '0.0'};
    ${IMPRINT_BEGIN}
    ${RESPONSE_BEGIN}
    #ifdef OP2_OLD_MOUTH
    if (op2OldMouth.w > 0.0) {
      // Older contacts share the same skin grain, layered rim, wear and
      // recessed lining. No recycled slot supplies a response or colour.
      float r = op2OldMouth.w;
      vec3 d = vBind - op2OldMouth.xyz;
      vec3 radial = d - dot(d, op2OldAxis) * op2OldAxis;
      float wander = mix(tear, tearBig, smoothstep(0.02, 0.06, r));
      edge = op2OldDistance - r * wander * 0.357 + tearFine * 0.7;
      edgeAt = op2OldMouth.xyz;
      edgeAxis = op2OldAxis;
      rimWidth = clamp(r * 0.45, 0.006, 0.03);
      funnel = min(r * 0.6, 0.022);
      impactSize = r;
      impactWear = 0.57;
      #ifdef OP2_PUNCTURE_LINING
      pinhole = true;
      #endif
      float reach = (r * OP2_STAIN_RADII + OP2_STAIN_MARGIN) * stainScale;
      stain = 1.0 - smoothstep(0.25, 1.0, op2RunWet(radial, runBlood) / reach + (tear + tearBig) * 0.2);
    }
    #endif
    for (int i = 0; i < OP2_MAX_WOUNDS; i++) {
      if (i >= wounds) break;
      int base = OP2_WOUND_BASE + i * OP2_WOUND_TEXELS;
      vec4 t0 = op2Extra(base);
      float run = op2RunWet(vBind - t0.xyz, runBlood);
      if (run > t0.w) continue;
      vec4 t2 = op2Extra(base + 2);
      float coded = t2.w;
      int code = int(coded);
      if (((code >> 3) & vRegion) == 0) continue;
      float ragged = fract(coded);
      int kind = code & 7;
      vec4 t1 = op2Extra(base + 1);
      float depth = length(t2.xyz);
      vec3 axis = t2.xyz / max(depth, 1e-4);
      float along, radius;
      vec3 off;
      bool cranial = (code & OP2_CRANIAL) != 0 && kind <= OP2_CRATER;
      if ((code & OP2_CHANNEL) != 0) t1.xyz = vec3(0.0);
      float dist = op2Slot(vBind, t0, t1, axis, along, off, radius);
      float wick = 1.0;
      ${CUT_PROGRESS}
      #if defined(OP2_TISSUE) && defined(OP2_TORN_SURFACES)
      if ((code >> OP2_TEAR_SHIFT) > 0 && vRegion > 1 && vRegion < 31) dist = op2BoundRadius(i, dist);
      #endif
      float past = op2SlotEnds(along, OP2_SKIN_ABOVE, op2SkinBelow(t1.w));
      if (past > t0.w) continue;
      ${RESPONSE_FIND}
      ${Gore13.solid ? '// The weapon\'s own print is for a mark on the surface. A solid edge has torn that surface away.\n      if (!op2IsFlesh(code, t1.w + float(code >> OP2_TEAR_SHIFT) * OP2_TEAR_STEP)) {' : ''}
      ${IMPRINT_FIND}
      ${Gore13.solid ? '}' : ''}
      // Fire and the energy blade seal what they burn: no blood stain round a sear or burn.
      if (kind != OP2_DENT && kind != OP2_BURN && kind != OP2_SEAR) {
        // Below the wound it runs in rivulets on fallback bodies without a dynamic UV blood map.
        float below = smoothstep(0.0, 0.05, -off.y) * runBlood;
        float rivulet = below > 0.001 ? texture2D(tDetail, vec2(vBind.x * 4.1 + vBind.z * 3.3, vBind.y * 0.11 + t0.x)).a - 0.5 : 0.0;
        float stainReach = (t1.w * OP2_STAIN_RADII + OP2_STAIN_MARGIN) * stainScale;
        if (cranial) stainReach = (t1.w * 1.32 + 0.009) * stainScale;
        stain = max(stain, smoothstep(1.0, 0.25, (op2RunWet(off, runBlood) + past * 2.0) / stainReach + (tear + tearBig) * 0.2 * (1.0 - below) - rivulet * 1.6 * below));
      }
      if (kind == OP2_BURN) {
        scorch = max(scorch, smoothstep(1.15, 0.55, (dist + past * 2.0) / t1.w + tear * 0.35));
      } else if (kind == OP2_GRAZE) {
        bruise = max(bruise, smoothstep(1.2, 0.3, (dist + past * 2.0) / t1.w + tear * 0.4));
      } else if (kind == OP2_DENT) {
        float m = dist + past * 2.0 - radius * (1.0 + tear * 0.3);
        pit = max(pit, smoothstep(0.003, -0.002, m));
        torn = max(torn, smoothstep(radius * 0.5, 0.0, abs(m)));
      } else {
        if (kind == OP2_SEAR) {
          scorch = max(scorch, smoothstep(1.8, 0.85, (dist + past * 2.0) / max(radius, 0.008) + tear * 0.25));
        }
        ${Gore13.solid ? '// Cut and drawn by its solid edge (SOLID_EDGE).\n        if (op2IsFlesh(code, t1.w + float(code >> OP2_TEAR_SHIFT) * OP2_TEAR_STEP)) continue;' : ''}
        float wander = mix(tear, tearBig, smoothstep(0.02, 0.06, t1.w));
        float m = dist + past * 2.0 - radius * (1.0 + wander * mix(0.1, 0.55, ragged)) + tearFine * mix(0.3, 1.0, ragged);
        if (kind == OP2_CRATER) m -= radius * op2Lobes(off, axis, t0.xyz) * smoothstep(0.035, 0.055, radius);
        if ((code & OP2_CHANNEL) != 0) {
          m -= radius * 0.62 * op2Lobes(off, axis, t0.xyz);
          m = max(m, length(vBind - t0.xyz) - radius * 1.28);
        }
        #ifdef OP2_TORN_SURFACES
        // Remove the unsupported material, retaining the lip on the far side of thin kit.
        // The underlying slot and its blood footprint are unchanged.
        float layer = float(code >> OP2_TEAR_SHIFT);
        bool fitted = wCooked < 0.01;
        #ifdef OP2_TEAR_HEAT
        // Keep the larger opening as the scorched layers recede.
        fitted = fitted || (layer > 0.0 && ex.z <= 1.0);
        #endif
        if ((layer > 0.0 || (code & OP2_IMPACT) != 0) && vRegion != 31 && dot(sN, axis) < -0.10 &&
            abs(along) < radius * 0.62 + 0.014 && fitted) {
          if (layer > 0.0) m = dist - radius - layer * OP2_TEAR_STEP - wander * 0.005 + tearFine;
          #ifdef OP2_TISSUE
          float seams = op2Extra(OP2_STRATA_BASE + i).w;
          if (seams > 1.0) m -= op2Split(int(seams - 1.0), off, axis) * min(0.009, (radius + layer * OP2_TEAR_STEP) * 0.31);
          #endif
        } else layer = 0.0;
        #endif
        // Repeat passes can be coincident. The surviving material record
        // belongs to the newest representative of this line.
        #ifdef OP2_CUT_BANKS
        vec4 bank = kind == OP2_GASH ? op2Extra(OP2_STRATA_BASE + i) : vec4(0.);
        bool turned = bank.w < 0.0;
        if (m < edge || (turned && m < edge + 0.001)) {
        #else
        if (m < edge) {
        #endif
          edge = m;
          edgeAt = t0.xyz;
          edgeAxis = axis;
          #ifdef OP2_LAYERED_WOUNDS
          impactSize = (code & OP2_IMPACT) != 0 ? t1.w : 0.0;
          impactWear = ragged;
          #ifdef OP2_TORN_SURFACES
          tornLayer = layer;
          #endif
          #ifdef OP2_PUNCTURE_LINING
          pinhole = kind == OP2_HOLE;
          #endif
          #endif
          rimWidth = kind == OP2_GASH ? clamp(radius * 0.65, 0.011, 0.022) : kind == OP2_SEAR ? clamp(radius * 0.55, 0.007, 0.022) : clamp(radius * 0.45, 0.006, 0.03);
          headRim = cranial ? 1.0 : 0.0;
          if (cranial) rimWidth = clamp(radius * 0.19, 0.003, 0.007);
          edgeGash = kind == OP2_GASH ? 1.0 : 0.0;
          edgeSear = kind == OP2_SEAR ? 1.0 : 0.0;
          funnel = kind == OP2_GASH ? min(radius * 0.85, 0.030) : min(radius * 0.6, 0.022);
          #ifdef OP2_CUT_BANKS
          #ifdef OP2_WICKING
          bankLoad = turned ? min(1.0, 0.21 + 0.72 * bank.x + 0.24 * bank.z) : -1.0;
          bankWet = wick;
          #endif
          if (turned) {
            // The actual turned edge supplies the wall for this slot.
            // Retain only the short overlap tucked beneath the outside.
            funnel = min(0.0026, radius * 0.15);
            rimWidth = clamp(radius * 0.21, 0.003, 0.006);
          }
          #endif
          if (cranial) funnel = min(radius * 0.35, 0.019);
          // Carry the cut wall further around the turning silhouette. Otherwise the camera
          // can look through the gap between a hood or mask and the smaller skull behind it.
          if ((code & OP2_CHANNEL) != 0) {
            float turn = 1.0 - smoothstep(0.40, 0.92, -dot(sN, axis));
            vec3 eye = normalize(vViewPosition);
            vec3 across = normalMatrix * (mat3(vSk0, vSk1, vSk2) * off);
            float farLip = max(0.0, -dot(across, eye));
            funnel += radius * 0.38 * turn + min(radius * 0.46, farLip * 0.85);
          }
        }
      }
    }
    #ifdef OP2_LAYERED_WOUNDS
    ${IMPACT_EDGE}
    #endif
    // Flesh lies a few centimetres behind gear and a hole is narrow, so from most angles a small hole would look past it
    // to the dark. The last of the skin inside the tear is drawn as the wall of the wound instead, falling away into it.
    #ifdef OP2_WOUND_DISCARD
    #ifdef OP2_PUNCTURE_LINING
    if (edge < -funnel - lining * impactSize * 1.25) discard;
    #else
    if (edge < -funnel) discard;
    #endif
    #endif

    if (scorch > 0.0) {
      // Only flesh and cloth split. Plate just blackens.
      float split = op2Crack(macro, micro) * scorch * (1.0 - sMetal);
      sAlb = mix(sAlb, vec3(0.012, 0.009, 0.008), scorch);
      sRough = mix(sRough, 0.9, scorch);
      sMetal *= 1.0 - scorch;
      sAlb = mix(sAlb, vec3(0.13, 0.01, 0.006), split);
      sRough = mix(sRough, 0.34, split);
    }
    float bare = 1.0 - sMetal;
    #ifdef OP2_KIT_HOLES
    // Cloth and baked plate (the detail kinds: vDetailW.y weave, .z painted plate) soak less than skin round a hole.
    float kit = clamp(vDetailW.y + vDetailW.z, 0.0, 1.0);
    stain *= 1.0 - kit * 0.45;
    #endif
    stain *= 1.0 - wCooked;
    if (stain > 0.0) {
      // Dark where it is thick. Bright paint is what made the old wounds look drawn on.
      float wet = stain * (0.8 + grain * 0.2) * (hasBloodMap ? 0.65 : 1.0);
      sAlb = mix(sAlb, mix(vec3(0.17, 0.006, 0.007), vec3(0.075, 0.002, 0.003), stain * stain) * sDried, wet * 0.94);
      sRough = mix(sRough, mix(0.2, 0.62, sDry), wet);
      sMetal *= 1.0 - wet;
      // Blood fills the weave. A glossy surface over fine bumps just sparkles.
      sH *= 1.0 - wet * 0.85;
    }
    if (bruise > 0.0) {
      sAlb = mix(sAlb, vec3(0.05, 0.012, 0.03), bruise * 0.8 * bare);
      sRough = mix(sRough, 0.3, bruise);
    }
    float ring = 1.0 - smoothstep(0.0, rimWidth * 3.0, edge);
    float rim = 1.0 - smoothstep(0.0, rimWidth, edge);
    #ifdef OP2_LAYERED_WOUNDS
    bool layeredLip = wCooked < 0.01;
    #ifdef OP2_TEAR_HEAT
    layeredLip = layeredLip || tornLayer > 0.0;
    #endif
    if (impactSize > 0.0 && ring > 0.0 && layeredLip) {
      ${IMPACT_SURFACE}
    } else {
    #endif
    #ifdef OP2_KIT_HOLES
    vec3 kitAlb = sAlb;
    float kitBare = sBare, kitWoundH = sWoundH, kitRough = sRough;
    #endif
    if (edge < 0.0) {
      float inner = clamp(-edge / max(funnel, 1e-4), 0.0, 1.0);
      float streak = macro.a * 0.5 + micro.a * 0.5;
      vec3 meat = mix(mix(vec3(0.3, 0.04, 0.035), vec3(0.12, 0.009, 0.012), smoothstep(0.38, 0.62, streak)), ${Gore13.solid ? 'vec3(0.105, 0.0062, 0.0070)' : 'vec3(0.02, 0.0015, 0.002)'}, pow(inner, 1.4));
      vec3 gashMeat = mix(mix(vec3(0.44, 0.032, 0.028), vec3(0.18, 0.009, 0.011), smoothstep(0.32, 0.66, streak)), ${Gore13.solid ? 'vec3(0.13, 0.0078, 0.0085)' : 'vec3(0.028, 0.0015, 0.002)'}, pow(inner, 1.15));
      sAlb = mix(meat, gashMeat, edgeGash);
      // Charred: the crust's wall, cooked meat in its splits, black deep in.
      sAlb = mix(sAlb, mix(mix(vec3(0.04, 0.022, 0.014), vec3(0.012, 0.009, 0.008), smoothstep(0.35, 0.65, streak)), vec3(0.004), pow(inner, 1.4)), max(wCooked, edgeSear));
      sRough = mix(mix(0.34, 0.18, edgeGash), 0.85, max(wCooked, edgeSear));
      sMetal = 0.0;
      sWoundH -= rimWidth * mix(0.5, 0.85, edgeGash) + inner * funnel * mix(0.45, 0.72, edgeGash);
      sBare = max(sBare, (1.0 - inner * 0.55) * mix(0.65, 0.9, edgeGash) * (1.0 - sDry * 0.55) * (1.0 - sCoal) * (1.0 - max(wCooked, edgeSear)));
      sCoal = max(sCoal, max(wCooked, edgeSear));
      if (edgeSear > 0.5) {
        sGlow += vec3(2.4, 0.65, 0.12) * (1.0 - inner * 0.65);
      }
    } else if (ring > 0.0) {
      // Bruised, then torn.
      float cookedRim = max(wCooked, edgeSear);
      vec3 ringTint = mix(mix(${Gore13.solid ? 'vec3(0.150, 0.0055, 0.0065)' : 'vec3(0.035, 0.004, 0.008)'}, vec3(0.014, 0.01, 0.009), edgeSear), vec3(0.14, 0.005, 0.006), edgeGash * (1.0 - cookedRim));
      sAlb = mix(sAlb, ringTint, ring * mix(0.8, 0.9, edgeGash));
      vec3 raw = mix(${Gore13.solid ? 'vec3(0.36, 0.060, 0.047), vec3(0.17, 0.011, 0.011)' : 'vec3(0.19, 0.02, 0.016), vec3(0.042, 0.003, 0.003)'}, smoothstep(0.35, 1.0, rim + (micro.g - 0.5) * 0.5));
      // Charred: the crust broken back to dark cooked meat, not raw.
      raw = mix(raw, mix(vec3(0.05, 0.026, 0.015), vec3(0.014, 0.01, 0.009), smoothstep(0.35, 1.0, rim + (micro.g - 0.5) * 0.5)), cookedRim);
      // A blade's cut (a gash): parted wet crimson-stained lips with a bright raised skin edge.
      raw = mix(raw, mix(vec3(0.42, 0.14, 0.11), vec3(0.26, 0.018, 0.018), smoothstep(0.42, 0.95, rim)), edgeGash * (1.0 - cookedRim));
      // Narrow raised lip catches light, with a dark wall just inside the silhouette.
      float lip = headRim * (1.0 - cookedRim) * smoothstep(0.54, 0.94, rim);
      raw = mix(raw, mix(vec3(0.24, 0.025, 0.022), vec3(0.48, 0.15, 0.085), micro.a), lip);
      sWoundH += lip * rimWidth;
      sAlb = mix(sAlb, raw, rim);
      sRough = mix(sRough, mix(mix(0.26, 0.19, edgeGash), 0.8, cookedRim), ring);
      sMetal *= 1.0 - rim;
      sWoundH -= rim * rim * rimWidth * mix(0.7, -0.75, edgeGash);
      sBare = max(sBare, rim * mix(0.45, 0.72, edgeGash) * (1.0 - sDry * 0.55) * (1.0 - sCoal) * (1.0 - cookedRim));
      sCoal = max(sCoal, ring * edgeSear);
      if (edgeSear > 0.5) {
        sGlow += vec3(2.2, 0.58, 0.1) * (rim * rim * 1.15 + ring * 0.18);
      }
    }
    #ifdef OP2_KIT_HOLES
    if (kit > 0.5 && ring > 0.0 && edgeSear < 0.5) {
      if (edgeGash > 0.5) {
        // A blade slash across kit follows the cut line itself (not radial bullet petals).
        if (vDetailW.y > 0.5) {
          // Sliced uniform/cloth: keep the deep wet crimson flesh exposed inside the slit, framed by frayed pale threads
          // right along the parted edge and dark wet blood soaking into the surrounding weave.
          float frayNoise = micro.g * 0.65 + macro.a * 0.35;
          float fray = step(0.42, frayNoise) * (1.0 - smoothstep(0.0, rimWidth * 0.72, abs(edge)));
          vec3 fibre = kitAlb * 1.55 + vec3(0.06, 0.06, 0.065);
          float bloodSoak = (1.0 - smoothstep(rimWidth * 0.12, rimWidth * 2.4, edge)) * step(0.0, edge) * (1.0 - wCooked);
          if (edge < 0.0) {
            // Expose the glossy sliced meat underneath, with occasional torn threads catching at the very edge.
            sAlb = mix(sAlb, fibre, fray * 0.45 * (1.0 - smoothstep(0.0, rimWidth * 0.35, -edge)));
          } else {
            vec3 soaked = mix(kitAlb, vec3(0.11, 0.004, 0.005) * sDried, bloodSoak * 0.88);
            sAlb = mix(soaked, fibre, fray * 0.8);
            sRough = mix(0.9, mix(0.24, 0.6, sDry), bloodSoak * 0.8);
            sMetal = 0.0;
            sBare = max(kitBare, bloodSoak * 0.35 * (1.0 - sDry * 0.55));
            sWoundH = kitWoundH + fray * 0.001 + bloodSoak * 0.0005;
          }
        } else {
          // Slashed baked armour plate: a bright metallic gouge carved into painted steel with raised burred steel bevels,
          // chipped primer along the slash, and parallel micro-scratches.
          float inner = clamp(-edge / max(funnel, 1e-4), 0.0, 1.0);
          float burr = (1.0 - smoothstep(0.0, rimWidth * 0.85, edge)) * step(0.0, edge);
          float chipMask = smoothstep(0.32, 0.75, micro.g * 0.7 + macro.a * 0.5);
          float chip = (1.0 - smoothstep(rimWidth * 0.5, rimWidth * 2.5, edge)) * step(0.0, edge) * chipMask;
          float scrape = (1.0 - smoothstep(rimWidth * 0.9, rimWidth * 3.0, edge)) * step(0.0, edge) * smoothstep(0.55, 0.82, micro.a);
          vec3 brightSteel = vec3(0.66, 0.7, 0.74) * (0.8 + 0.35 * micro.g);
          vec3 darkGroove = vec3(0.05, 0.055, 0.065);
          if (edge < 0.0) {
            // Deep steel crease with gleaming sheared bevel walls.
            sAlb = mix(brightSteel * 0.95, darkGroove, smoothstep(0.15, 0.85, inner));
            sMetal = mix(0.95, 0.55, inner);
            sRough = mix(0.22, 0.42, inner);
            sBare = kitBare;
            sWoundH = kitWoundH - rimWidth * 0.65 - inner * funnel * 0.55;
          } else {
            vec3 col = mix(kitAlb, vec3(0.065, 0.07, 0.078), chip * 0.9);
            col = mix(col, brightSteel * 0.85, scrape * 0.75);
            col = mix(col, brightSteel * 1.1, burr * (0.65 + 0.35 * micro.g));
            sAlb = col;
            sMetal = clamp(max(burr * 0.95, scrape * 0.75), 0.0, 1.0);
            sRough = mix(mix(kitRough, 0.78, chip), 0.22, max(burr, scrape * 0.7));
            sBare = kitBare;
            sWoundH = kitWoundH + burr * 0.0014 - chip * 0.0004;
          }
        }
        #ifdef OP2_WICKING
        // The cut rim sits over the original blood map. Let the same local
        // soak reach its broken fibres and chip recesses. Dry highlights
        // survive only on the raised parts of the exposed bevel.
        if (bankLoad >= 0.0 && wCooked < 0.99) {
          float cloth = step(0.5, vDetailW.y);
          float held = 0.54 * macro.a + 0.28 * micro.r + 0.18 * micro.g;
          float stainDepth = max(bankCoverage, bankLoad * bankWet);
          float rise = (0.36 + 1.75 * stainDepth + cloth * 0.76) * rimWidth;
          float wet = 1.0 - smoothstep(0.0, rise, max(0.0, edge + (0.48 - held) * 0.018));
          wet = max(wet * (0.57 * bankWet + 0.41 * stainDepth), bankCoverage * 0.96);
          wet *= (1.0 - wCooked) * (1.0 - smoothstep(2.0, 3.0, edge / rimWidth));
          float fleck = smoothstep(0.48, 0.66, micro.g * 0.56 + macro.r * 0.44);
          float exposed = (1.0 - bankCoverage) * (1.0 - cloth) * fleck * (1.0 - bankLoad * 0.7);
          vec3 base = mix(sAlb, kitAlb * 0.5, (1.0 - exposed) * rim * wet * 0.83);
          vec3 film = mix(vec3(0.177, 0.004, 0.008), vec3(0.044, 0.001, 0.002), wet * wet) * sDried;
          sAlb = mix(base, film, wet * (0.97 - exposed * 0.58));
          sMetal *= 1.0 - wet;
          sBare = max(kitBare, wet * (0.36 - sDry * 0.19));
          sRough = mix(sRough, mix(0.23, 0.69, sDry), wet);
          sWoundH += 0.00058 * wet * (0.38 + held);
        }
        #endif
      } else {
        // A round through kit is not raw meat at the edge (docs/notes/wounds.md, "Armour hit marks"). Spokes round the hole,
        // by the angle about the round's line, so they run outward whatever the hole's size: spoke picks each one's look.
        vec3 out_ = vBind - edgeAt;
        vec3 side = normalize(cross(edgeAxis, abs(edgeAxis.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
        float turn = atan(dot(out_, cross(edgeAxis, side)), dot(out_, side)) * 7.0;
        float spoke = fract(sin(floor(turn) * 127.1 + 31.7) * 43758.5);
        float spoke2 = fract(sin(floor(turn) * 311.7 + 7.3) * 24634.6);
        float across = abs(fract(turn) - 0.5 - (spoke2 - 0.5) * 0.4);
        vec3 hole = ${Gore13.solid ? 'vec3(0.105, 0.0065, 0.0072)' : 'vec3(0.012, 0.007, 0.007)'};
        if (vDetailW.y > 0.5) {
          // Cloth tears: threads frayed out over the cut and into the hole, pale where the dye is broken, and a ring of grey
          // where the round wiped through the weave.
          float thread = step(0.35, spoke) * (1.0 - smoothstep(0.1, 0.22, across));
          float reach = rimWidth * mix(0.4, 1.3, spoke2);
          float fringe = thread * step(-reach, edge) * (1.0 - smoothstep(0.0, rimWidth * 1.4 * thread, edge));
          vec3 fibre = kitAlb * 1.5 + vec3(0.05, 0.053, 0.06);
          float wipe = (1.0 - smoothstep(rimWidth * 0.3, rimWidth * 2.2, edge)) * step(0.0, edge);
          sAlb = edge < 0.0 ? hole : mix(kitAlb, kitAlb * 0.3 + vec3(0.012), wipe * 0.85);
          sAlb = mix(sAlb, fibre, fringe * 0.85);
          sRough = 0.92;
          sMetal = 0.0;
          sBare = kitBare;
          sWoundH = kitWoundH - (1.0 - fringe) * step(edge, 0.0) * rimWidth * 0.4 + fringe * 0.0006;
        } else {
          // Painted plate punched through: a lip of bare bright steel at the hole, the paint chipped off round it to the
          // dark primer in flakes, fewer further out.
          // Torn petals: each tapers to a point along its spoke.
          float petal = rimWidth * mix(0.25, 0.75, spoke2) * max(1.0 - across * 2.6 - micro.g * 0.3, 0.0);
          float lip = (1.0 - smoothstep(petal * 0.7, petal, edge)) * step(0.0, edge) * step(0.3, spoke);
          float chip = step(smoothstep(0.0, rimWidth * 2.8, edge), spoke2 * 0.8 + micro.g * 0.4) * step(0.0, edge) * ring;
          sAlb = edge < 0.0 ? hole : mix(kitAlb, vec3(0.06, 0.065, 0.07), chip);
          sAlb = mix(sAlb, vec3(0.42, 0.44, 0.47) * (0.75 + 0.4 * spoke), lip);
          sMetal = lip;
          sRough = mix(mix(sRough, 0.8, chip), 0.3, lip);
          sBare = kitBare;
          sWoundH = kitWoundH - step(edge, 0.0) * rimWidth * 0.5 + lip * 0.0008 - chip * 0.0003;
        }
      }
    }
    #endif
    #ifdef OP2_LAYERED_WOUNDS
    }
    #endif
    if (pit > 0.0 || torn > 0.0) {
      sAlb = mix(sAlb, vec3(0.3, 0.3, 0.32), torn);
      sMetal = mix(sMetal, 1.0, torn);
      sRough = mix(sRough, 0.3, torn);
      sAlb = mix(sAlb, vec3(0.006), pit);
      sMetal *= 1.0 - pit;
      sRough = mix(sRough, 0.8, pit);
      sWoundH -= pit * 0.012;
    }
    ${IMPRINT_FINISH}
    ${RESPONSE_SKIN}
    ${REOPEN_FINISH}
    ${HEAT_RIM}
  }
  ${ROAD_SKIN}
  #endif

  if (frost > 0.001) {
    float f = smoothstep(1.0 - frost * 1.1, 1.05 - frost * 0.9, grain + 0.25);
    sAlb = mix(sAlb, vec3(0.62, 0.8, 0.95), f * 0.85);
    sRough = mix(sRough, 0.14, f);
    sMetal *= 1.0 - f;
    sGlow += vec3(0.1, 0.3, 0.55) * f * 0.25;
  }

  // A dull red pulse: a bright full-body flash read as cartoonish. Hit markers carry the confirmation.
  sGlow += vec3(0.5, 0.05, 0.03) * flash * 0.45 * (1.0 - sCut);
}
#endif
#ifdef OP2_CHARRED
{
  // Kit on a burnt body (a helmet, a rifle, a pack): burnt black with it, cold.
  float grain = macro.r * 0.6 + macro.a * 0.4;
  float n = grain * 0.7 + micro.b * 0.3;
  float burn = 1.0, heat = 0.0;
  ${BURN_SURFACE}
}
#endif
#if defined(USE_COLOR) && !defined(OP2_SKINNED) && !defined(OP2_CHARRED)
{
  // A rigid piece of a body (a slab, a part of a limb, a blade's half, a piece of a burst trunk): it is drawn as
  // an instance, and its instance colour says how burnt it is (gore/fire.ts, burnTint: r = 1 - burn * 0.94, g = time,
  // b = 1-based tBloodMap layer or 0). It burns as the body did, and a sliced half renders the same Overgrowth UV blood
  // streaks and stains as a live or ragdolled body.
  float grain = macro.r * 0.6 + macro.a * 0.4;
  float burn = clamp((1.0 - vColor.r) / 0.94, 0.0, 1.0);
  if (burn > 0.02) {
    float n = grain * 0.7 + micro.b * 0.3;
    float heat = 0.0;
    ${BURN_SURFACE}
  }
  #ifdef OP2_BLOOD_MAP
  if (vColor.b > 0.5) {
    vec2 bm = texture(tBloodMap, vec3(vAtlasUv, floor(vColor.b) - 1.0)).rg;
    float bCov = bm.r;
    if (bCov > 0.01) {
      float bFresh = bm.g;
      float edgeNoise = (grain - 0.5) * 0.22 + (micro.g - 0.5) * 0.14;
      float soak = smoothstep(0.02, 0.42, bCov + edgeNoise * (1.0 - bCov));
      float thick = smoothstep(0.32, 0.85, bCov + edgeNoise * 0.35);
      float damp = soak * (1.0 - sCoal * 0.75);
      #ifdef OP2_BLOOD_FLOW
      float hard = vDetailW.z + vDetailW.w;
      vec3 absorbed = sAlb * vec3(0.32, 0.05, 0.05) + vec3(0.09, 0.0022, 0.0028);
      absorbed.r = max(absorbed.r, 0.14);
      absorbed = mix(absorbed, vec3(0.21, 0.005, 0.006), hard);
      vec3 pooled = mix(vec3(0.24, 0.006, 0.007), vec3(0.12, 0.0025, 0.0035), thick);
      vec3 arterial = vec3(0.36, 0.010, 0.012);
      vec3 stainCol = mix(absorbed, mix(pooled, arterial, bFresh * 0.85), thick);
      damp = max(damp, hard * smoothstep(0.02, 0.2, bCov) * (1.0 - sCoal * 0.75));
      ${IMPACT_FILM}
      sAlb = mix(sAlb, stainCol, damp * mix(mix(0.88, 0.97, hard), 0.99, thick));
      float wetRough = mix(mix(0.30, 0.18, hard), mix(0.13, 0.07, bFresh), thick);
      #else
      vec3 absorbed = sAlb * vec3(0.45, 0.10, 0.10) + vec3(0.085, 0.004, 0.005);
      vec3 pooled = mix(vec3(0.20, 0.007, 0.008), vec3(0.105, 0.003, 0.004), thick);
      vec3 arterial = vec3(0.32, 0.012, 0.013);
      vec3 stainCol = mix(absorbed, mix(pooled, arterial, bFresh * 0.68), thick);
      sAlb = mix(sAlb, stainCol, damp * mix(0.80, 0.97, thick));
      float wetRough = mix(0.32, mix(0.13, 0.08, bFresh), thick);
      #endif
      sRough = mix(sRough, wetRough, damp);
      sMetal *= 1.0 - damp * 0.88;
      sH *= 1.0 - thick * 0.82;
      #ifdef OP2_BLOOD_FLOW
      sBare = max(sBare, damp * mix(mix(0.18, 0.28, hard), mix(0.28, 0.46, bFresh), thick) * (1.0 - sCoal));
      #else
      sBare = max(sBare, damp * mix(0.34, 0.78, thick) * (1.0 - sCoal));
      #endif
    }
  }
  #endif
}
#endif
#ifdef OP2_WOUNDS
sN = normalize(sN + vWoundTilt.xyz);
#endif
diffuseColor.rgb = sAlb;
`;

const FRAG_NORMAL = /* glsl */ `
{
  vec3 op2Obj = mat3(vSk0, vSk1, vSk2) * sN;
  normal = normalize(normalMatrix * op2Obj);
  ${OPENS ? 'sFlat = normal;' : ''}
  #ifndef OP2_FAR
  normal = op2Bump(-vViewPosition, normal, sH * sBumpScale + sWoundH, faceDirection);
  #endif
}
`;

// The rim is a readability cheat: the world is dark on purpose, and a body has to separate from it at 40 m.
const FRAG_EMISSIVE = /* glsl */ `
{
  ${OPENS ? `// On char the rim is taken off the surface as built: off the bumped one it drew a pale blue line along every split
  // in the crust, so a burnt body looked chalked on (seen in stage 1's close-ups).
  float op2Rim = pow(1.0 - saturate(dot(normalize(mix(normal, sFlat, sCoal)), normalize(vViewPosition))), 3.0);` : 'float op2Rim = pow(1.0 - saturate(dot(normal, normalize(vViewPosition))), 3.0);'}
  totalEmissiveRadiance += sAlb * sEmis * uEmissive + sGlow + vec3(0.32, 0.48, 0.72) * (op2Rim * uRim * vColorAO.a * (1.0 - sCut));
}
`;

/**
 * A ceiling on the light a matte black body takes from lamps (the Elites; `most` 0, none, for everyone else): a weapon
 * light at a few metres otherwise lifts near-black plate to mid grey. It is a ceiling on the light, not on what comes
 * back, so dim light passes as it is and the pale bevels stay as far above the faces as they were.
 */
export const lampCeiling = (most: string): string => /* glsl */ `
  if (${most} > 0.0) {
    float op2Lamp = dot(reflectedLight.directDiffuse, vec3(0.2126, 0.7152, 0.0722)) / max(dot(material.diffuseColor, vec3(0.2126, 0.7152, 0.0722)), 0.002);
    float op2Hold = op2Lamp > 1e-4 ? ${most} * (1.0 - exp(-op2Lamp / ${most})) / op2Lamp : 1.0;
    reflectedLight.directDiffuse *= op2Hold;
    reflectedLight.directSpecular *= op2Hold;
  }
`;

const FRAG_AO = /* glsl */ `
{
  // 1 for every body but the matte black ones (the Elites): a weapon light beside the eye otherwise glazes them white.
  reflectedLight.directSpecular *= uSpec;
  float op2Ao = vColorAO.a;
  op2Ao = mix(1.0, op2Ao, 0.85);
  reflectedLight.indirectDiffuse *= op2Ao;
  reflectedLight.indirectSpecular *= op2Ao;
  // A floor under the baked light. Enemies must stay legible where the map itself goes black.
  reflectedLight.indirectDiffuse += material.diffuseColor * vec3(0.5, 0.62, 0.8) * (uFill * RECIPROCAL_PI * op2Ao);
  // Bare flesh keeps its red under this map's blue light, which would turn it black: it is lit again by the brightness of
  // what reaches it, whatever colour that is, as blood on the floor is (render/Decals.ts, opTint). By the light, and not
  // by a fixed amount: with a fixed fill a torn limb in a dark corner was the brightest thing on the screen at 20 m, a
  // glowing orange where the blood on the floor under it was nearly black (the fit pass's night check). The light is read
  // back out of what the surface reflected, its own colour divided out, floor and all, and levels off under a hard lamp.
  // Burnt things are dark whatever is shone on them. Char's albedo is a hundredth, but a weapon light at two metres is
  // bright enough to turn even that pale: a burnt-through corpse under it read as tan skin with wet red patches, raw and
  // not burnt (the fit pass's night check). So what a burnt pixel gives back levels off at \`sMost\`: char near black,
  // cooked meat a dark red-brown, bone a sooty grey. A glow of its own (embers) is not light given back, and is not held.
  if (sCoal > 0.0) {
    vec3 op2All = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + reflectedLight.directSpecular + reflectedLight.indirectSpecular;
    float op2Bright = dot(op2All, vec3(0.2126, 0.7152, 0.0722));
    float op2Keep = mix(1.0, sMost * (1.0 - exp(-op2Bright / sMost)) / max(op2Bright, 1e-5), sCoal);
    reflectedLight.directDiffuse *= op2Keep;
    reflectedLight.indirectDiffuse *= op2Keep;
    reflectedLight.directSpecular *= op2Keep;
    reflectedLight.indirectSpecular *= op2Keep;
  }
  if (sBare > 0.0) {
    vec3 op2Lit = (reflectedLight.directDiffuse + reflectedLight.indirectDiffuse) / max(material.diffuseColor, vec3(0.004));
    float op2Lum = min(dot(op2Lit, vec3(0.2126, 0.7152, 0.0722)), OP2_BARE_MOST);
    reflectedLight.indirectDiffuse += material.diffuseColor * vec3(1.0, 0.8, 0.78) * (op2Lum * sBare * OP2_BARE_GAIN);
  }
  #if defined(OP2_LAYERED_WOUNDS) || defined(OP2_RIVULETS)
  ${IMPACT_LIGHT}
  #endif
  ${lampCeiling('uMost')}
}
`;

let detail: THREE.DataTexture | undefined;

export function characterDetail(): THREE.DataTexture {
  return detail ??= createDetailTexture();
}

/** Tileable noise, one kind per channel: skin pores, cloth weave, metal scratches, rubber pebbling. */
export function createDetailTexture(): THREE.DataTexture {
  const N = 256;
  const data = new Uint8Array(N * N * 4);
  const rnd = mulberry32(0x0f2ce);
  const lattice = (size: number) => {
    const g = new Float32Array(size * size);
    for (let i = 0; i < g.length; i++) g[i] = rnd();
    return (x: number, y: number) => {
      const fx = x * size, fy = y * size;
      const ix = Math.floor(fx), iy = Math.floor(fy);
      const tx = fx - ix, ty = fy - iy;
      const u = tx * tx * (3 - 2 * tx), v = ty * ty * (3 - 2 * ty);
      const a = g[(ix % size) + (iy % size) * size]!, b = g[((ix + 1) % size) + (iy % size) * size]!;
      const c = g[(ix % size) + ((iy + 1) % size) * size]!, d = g[((ix + 1) % size) + ((iy + 1) % size) * size]!;
      return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
    };
  };
  const l8 = lattice(8), l16 = lattice(16), l32 = lattice(32), l64 = lattice(64), l128 = lattice(128);
  const scratches = new Float32Array(N * N);
  for (let i = 0; i < 900; i++) {
    let x = rnd() * N, y = rnd() * N;
    const a = rnd() * Math.PI * 2;
    const dx = Math.cos(a), dy = Math.sin(a);
    const len = 8 + rnd() * 70;
    const depth = 0.25 + rnd() * 0.75;
    for (let s = 0; s < len; s++) {
      const px = ((x | 0) + N) % N, py = ((y | 0) + N) % N;
      scratches[px + py * N] = Math.max(scratches[px + py * N]!, depth);
      x += dx; y += dy;
    }
  }
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const u = i / N, v = j / N;
      const o = (i + j * N) * 4;
      const pores = l32(u, v) * 0.4 + l64(u, v) * 0.34 + l128(u, v) * 0.26;
      const wrinkle = Math.abs(l16(u, v) - 0.5) * 2;
      data[o] = 255 * clampB(pores * 1.1 - (1 - wrinkle) * 0.16 + 0.05);
      const weave = (Math.sin(u * Math.PI * 2 * 64) * 0.5 + 0.5) * (Math.sin(v * Math.PI * 2 * 64) * 0.5 + 0.5);
      const warp = (Math.sin((u + v) * Math.PI * 2 * 32) * 0.5 + 0.5);
      data[o + 1] = 255 * clampB(weave * 0.6 + warp * 0.1 + l32(u, v) * 0.3);
      data[o + 2] = 255 * clampB(0.56 - scratches[i + j * N]! * 0.5 + (l64(u, v) - 0.5) * 0.2 + (l8(u, v) - 0.5) * 0.12);
      data[o + 3] = 255 * clampB(l64(u, v) * 0.7 + l16(u, v) * 0.3);
    }
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

const clampB = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

export interface SurfaceOptions {
  detail: THREE.Texture;
  atlasA: THREE.Texture | null;
  atlasB: THREE.Texture | null;
  /** Shared pooled UV blood-stain array texture (flesh humanoids). */
  bloodMap?: THREE.DataArrayTexture | null;
  /** First texel after the bone matrices. */
  extraBase: number;
  emissive?: number;
  /** How much of a direct light's shine comes back (default 1), and the strength of the blue edge light (default 0.3). */
  spec?: number;
  rim?: number;
  /** The most light a lamp can put on this surface (default 0, no ceiling). */
  most?: number;
  /** Distant variant: vertex colours only, no micro detail. */
  far?: boolean;
  /** For bodies with wounds: cut-outs, craters and torn edges. Skinned meshes only. */
  wounds?: boolean;
  /** Enables fragment `discard` for open cutout wounds; omitted for graze/wear-only bodies to preserve Early-Z/HSR. */
  woundDiscard?: boolean;
  /** Burnt black all over: the kit on a burnt body (`charredVariant`). Not for skinned meshes, which burn by instance. */
  charred?: boolean;
}

/** What each character material was made from, so its burnt twin can be made on the day it is first needed. */
const made = new WeakMap<THREE.Material, { ctx: Ctx; o: SurfaceOptions }>();
const burnt = new WeakMap<THREE.Material, THREE.Material>();
/** The other way: the material each burnt twin was made from. */
const unburnt = new WeakMap<THREE.Material, THREE.Material>();

/** Optional resolvers for procedural prop materials (e.g. gore stumps) that know how to build a charred twin on demand. */
const charredResolvers: ((material: THREE.Material) => THREE.Material | null)[] = [];

export function registerCharredResolver(fn: (material: THREE.Material) => THREE.Material | null): void {
  if (!charredResolvers.includes(fn)) charredResolvers.push(fn);
}

/**
 * The same material burnt black, for the kit a burnt body carries: its helmet, gun and pack are meshes of their own and
 * do not read the body's burn. One per material, made on first use. Anything not made here is returned as it is unless a
 * resolver registered one.
 */
export function charredVariant(material: THREE.Material): THREE.Material {
  let twin = burnt.get(material);
  if (!twin) {
    const from = made.get(material);
    if (from && !from.o.charred) {
      twin = createCharacterMaterial(from.ctx, { ...from.o, charred: true });
    } else {
      for (const fn of charredResolvers) {
        const res = fn(material);
        if (res) { twin = res; break; }
      }
      twin ??= material;
    }
    burnt.set(material, twin);
    if (twin !== material) unburnt.set(twin, material);
  }
  return twin;
}

/**
 * The material a burnt twin was made from, or the material itself if it is not one. The twin knows where it came from, so
 * nothing has to be kept on the mesh that wears it: a mesh's `userData` goes through JSON when three clones it, and a
 * material kept there came out as a plain object that could not be drawn (a baked burnt Gunner's minigun, 2026-11-19).
 */
export function unburntVariant(material: THREE.Material): THREE.Material {
  return unburnt.get(material) ?? material;
}

export function createCharacterMaterial(ctx: Ctx, o: SurfaceOptions): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 1 });
  const atlas = o.atlasA !== null && !o.far;
  const bloodMap = atlas && !!o.bloodMap && !o.charred;
  if (atlas) material.defines = { ...material.defines, OP2_ATLAS: 1 };
  if (bloodMap) material.defines = { ...material.defines, OP2_BLOOD_MAP: 1 };
  if (bloodMap && DevFlags.bloodFlow) material.defines = { ...material.defines, OP2_BLOOD_FLOW: 1 };
  if (bloodMap && DevFlags.rivulets) material.defines = { ...material.defines, OP2_RIVULETS: 1 };
  if (o.far) material.defines = { ...material.defines, OP2_FAR: 1 };
  if (o.wounds) material.defines = { ...material.defines, OP2_WOUNDS: 1 };
  if (o.wounds && !o.far && Gore4.identity) material.defines = { ...material.defines, OP2_IMPRINT: 1 };
  if (Gore6.identity && material.defines?.OP2_IMPRINT && ctx.render.qualityLevel !== 0) {
    material.defines.OP2_RESPONSE = 1;
    if (heatEnabled()) material.defines.OP2_RESPONSE_HEAT = 1;
  }
  if (o.wounds && !o.far && Gore4.aging) material.defines = { ...material.defines, OP2_REOPEN: 1 };
  if (o.wounds && !o.far && CAVITY && Gore4.contact && DevFlags.compression) material.defines = { ...material.defines, OP2_CONTACT: 1 };
  if (o.wounds && DevFlags.layeredWounds) material.defines = { ...material.defines, OP2_LAYERED_WOUNDS: 1 };
  if (o.wounds && DevFlags.layeredWounds && DevFlags.distanceMarks) material.defines = { ...material.defines, OP2_DISTANCE_MARKS: 1 };
  if (o.wounds && o.woundDiscard && !o.far && DevFlags.layeredWounds && DevFlags.punctureLining) {
    material.defines = { ...material.defines, OP2_PUNCTURE_LINING: 1 };
  }
  if (o.wounds && o.woundDiscard && !o.far && DevFlags.layeredWounds && DevFlags.tornSurfaces) {
    material.defines = { ...material.defines, OP2_TORN_SURFACES: 1 };
    if (heatEnabled()) material.defines.OP2_TEAR_HEAT = 1;
  }
  if (o.woundDiscard) material.defines = { ...material.defines, OP2_WOUND_DISCARD: 1 };
  // Holes through cloth and baked plate drawn as kit, not raw meat (`?armourMarks=0` for the old rim).
  if (o.wounds && DevFlags.armourMarks) material.defines = { ...material.defines, OP2_KIT_HOLES: 1 };
  if (o.charred) material.defines = { ...material.defines, OP2_CHARRED: 1 };
  material.onBeforeCompile = shader => {
    shader.uniforms.tDetail = { value: o.detail };
    shader.uniforms.uExtraBase = { value: o.extraBase };
    shader.uniforms.uEmissive = { value: o.emissive ?? 7 };
    shader.uniforms.uRim = { value: o.rim ?? 0.3 };
    shader.uniforms.uSpec = { value: o.spec ?? 1 };
    shader.uniforms.uMost = { value: o.most ?? 0 };
    if (o.wounds && !o.far && (Gore4.identity || Gore4.aging)) shader.uniforms.uImprintTime = { get value() { return ctx.time.elapsed; } };
    shader.uniforms.uFill = { value: 0.75 };
    if (atlas) {
      shader.uniforms.tAtlasA = { value: o.atlasA };
      shader.uniforms.tAtlasB = { value: o.atlasB };
    }
    if (bloodMap) {
      shader.uniforms.tBloodMap = { value: o.bloodMap };
    }
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${VERT_PARS}`)
      .replace('#include <skinning_pars_vertex>', `#include <skinning_pars_vertex>\n${VERT_WOUND_PARS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${VERT_MAIN}`);
    // three only defines USE_SKINNING for the vertex stage.
    const skinned = (shader as unknown as { skinning: boolean }).skinning;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${skinned ? '#define OP2_SKINNED\n' : ''}${FRAG_PARS}`)
      .replace('#include <color_fragment>', FRAG_SURFACE)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = sRough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = sMetal;')
      .replace('#include <normal_fragment_maps>', FRAG_NORMAL)
      .replace('#include <emissivemap_fragment>', FRAG_EMISSIVE)
      .replace('#include <aomap_fragment>', FRAG_AO);
  };
  // The bone count is a uniform, so every archetype shares these few programs.
  material.customProgramCacheKey = () => `op2char:${atlas ? 1 : 0}:${o.far ? 1 : 0}:${o.wounds ? 1 : 0}:${o.woundDiscard ? 1 : 0}:${o.charred ? 1 : 0}:${bloodMap ? 1 : 0}:${bloodMap && DevFlags.bloodFlow ? 1 : 0}`;
  // A stub render system returns undefined here, and the sandbox then lights the material itself.
  const patched = ctx.render.materials?.patch?.(material) ?? material;
  made.set(patched, { ctx, o });
  return patched;
}
