import * as THREE from 'three';
import { CONTACT_FRAGMENT, CONTACT_UNIFORMS } from '../contactVisibility';
import type { MaterialLibrary } from '../../core/contracts';
import { DevFlags } from '../../core/devflags';
import { Gore5 } from '../../core/gore5';
import { Gore6 } from '../../core/gore6';
import { COMMON_VERT } from '../gpu/glsl';
import { InstanceRing } from '../gpu/ring';
import { BLOOD } from '../palette';
import { ORDER, type FxUniforms } from './shared';

/**
 * Blood in the air. The first game's opaque chips are right for explosions and wrong for liquid, so this
 * is the one particle class that is lit: a patched standard material, the same light volume, moon shadow,
 * dynamic lights and fog as the wall behind it. Blood goes black in a dark tunnel and catches a muzzle
 * flash, and it cannot glow.
 *
 * One record is a whole strand, not a droplet. The vertex shader walks the strand down its own path,
 * head at `age` and tail `trail` seconds behind it, so a single instance is a curved arc that bends under
 * gravity. The fragment shader rounds the head, tapers the tail and pinches it into beads, the way a real
 * stream breaks up. That is why a jet needs thirteen of these where it used to need thirty-five chips and puffs.
 *
 * Motion is linear drag, so fine strands stall and drop while heavy drops carry. `stop` is the landing
 * time worked out at emission: the head sticks there and the rest of the strand runs into it.
 *
 *   aP  origin xyz, birth          aV  velocity xyz, life
 *   aC  tone 0 venous 1 arterial, half width, trail seconds (negative: an impact puff), opacity (negative is mist or a puff)
 *   aF  gravity, drag, stop time, seed
 *
 * The impact puff (`puff`) is the third kind of record: the cloud a round knocks out of flesh, facing the camera. It is
 * there whole on its first frame and leaves by being eaten from its outline inward, never by fading (DESIGN.md, pillar 2).
 */
const ATTRS = ['aP', 'aV', 'aC', 'aF'] as const;

const SEGMENTS = 7;
/** An impact puff grows with distance from the eye past this many metres, by this much a metre, to this much more at most. */
const PUFF_FAR_FROM = 5;
const PUFF_FAR_GAIN = 0.06;
const PUFF_FAR_MOST = 1.3;
/** Never smaller than this many pixels, half across. */
const PUFF_MIN_PX = 9;
/** Room around the strand for the antialiased edge. */
const PAD = 1.4;
/** World half-width (m) at or below which a strand uses the cheap fine-speck path (no wobble, no wet glint). */
export const FINE_HALF_MAX = 0.0045;
/** World half-width (m) at which fat-drop wobble and wet glint reach full strength. */
export const FAT_HALF_FULL = 0.02;

export type StrandShape = 'round' | 'teardrop' | 'beaded' | 'satellite';

/** Picks one of four droplet/strand shapes deterministically from a strand's seed (`aF.w` in 0..1). */
export function strandShape(seed: number): StrandShape {
  const s = seed - Math.floor(seed);
  if (s < 0.25) return 'round';
  if (s < 0.5) return 'teardrop';
  if (s < 0.75) return 'beaded';
  return 'satellite';
}

const VERT_PARS = /* glsl */ `
attribute vec4 aP;
attribute vec4 aV;
attribute vec4 aC;
attribute vec4 aF;
uniform float uMinPx;
uniform vec4 uReplayEntry;
uniform vec4 uReplayExit;
varying vec4 vStrand;
varying vec4 vLook;
varying vec3 vSide;
${COMMON_VERT}
${CONTACT_UNIFORMS}
`;

const VERT_NORMAL = /* glsl */ `
float bAge = uTime - aP.w;
float bRelease = 1.0;
if (uReplayEntry.w >= 0.0) {
  // Replay the first impulse from its origin. A far-side jet cannot lead the round.
  vec3 delta = aP.xyz - uReplayEntry.xyz;
  // Beyond the usual 80 cm burst, include only spray close to the measured
  // path. A raised arm can be more than that far from the back of the torso.
  float along = clamp(dot(delta, uReplayExit.xyz) / max(dot(uReplayExit.xyz, uReplayExit.xyz), 1e-8), 0.0, 1.0);
  vec3 offset = delta - along * uReplayExit.xyz;
  if (dot(delta, delta) < 0.64 || dot(offset, offset) < 0.04) {
    // Invert the same travel as impactAge for each intermediate jet.
    float depth = along * length(uReplayExit.xyz);
    float delay = depth > 1.196 ? (depth + 0.8) / 4.99 : (sqrt(0.99 * 0.99 + 20.0 * depth) - 0.99) / 10.0;
    bRelease = smoothstep(0.0, 0.19, uReplayEntry.w - delay);
    bAge *= bRelease;
  }
}
bool bDead = bAge < 0.0 || bAge >= aV.w;
bool bMist = aC.w < 0.0;
bool bSplash = bMist && aC.z <= -1.5;
bool bPuff = bMist && aC.z < -0.5 && aC.z > -1.5;
bool bCloud = bPuff || bSplash;
vec3 bGravity = vec3(0.0, aF.x, 0.0);
float bU = position.y;
float bFatness = bMist ? 0.0 : clamp((aC.y - ${FINE_HALF_MAX.toFixed(4)}) / ${(FAT_HALF_FULL - FINE_HALF_MAX).toFixed(4)}, 0.0, 1.0);
bool bFine = !bMist && aC.y <= ${FINE_HALF_MAX.toFixed(4)};
float bSeedFrac = fract(aF.w);
float bShape = floor(bSeedFrac * 4.0);
float bSub = fract(bSeedFrac * 4.0);
float bTrail = aC.z;
if (!bMist) {
  if (bFine) bTrail = min(aC.z, 0.015);
  else if (bShape < 0.5) bTrail = 0.0;
  else if (bShape < 1.5) bTrail = clamp(aC.z * (0.30 + 0.14 * bSub), 0.012, 0.034);
  else if (bShape < 2.5) bTrail = clamp(aC.z * (0.50 + 0.22 * bSub), 0.022, 0.062);
  else bTrail = clamp(aC.z * (0.44 + 0.18 * bSub), 0.018, 0.052);
  #ifdef OP2_FLUID_DROPS
    // A long ribbon at high speed, pulled into a short train as the head slows.
    // Keep the leading vertex and the booked landing on the original path.
    float speed0 = length(aV.xyz);
    bTrail = min(bTrail, (bFine ? 0.074 : 0.19) / max(speed0, 0.5));
    bTrail *= 1.0 - 0.54 * smoothstep(0.045, 0.31, bAge);
  #endif
}
float bTime = bMist ? min(bAge, aF.z) : clamp(bAge - bU * bTrail, 0.0, aF.z);
vec3 bVel;
vec3 bPos = dragged(aP.xyz, aV.xyz, bGravity, aF.y, bTime, bVel);

float bSpeed = length(bVel);
vec3 bAlong = bSpeed > 0.01 ? bVel / bSpeed : vec3(0.0, -1.0, 0.0);
vec3 bToEye = normalize(cameraPosition - bPos);
vec3 bSide = cross(bAlong, bToEye);
float bSideLen = length(bSide);
bSide = bSideLen > 0.001 ? bSide / bSideLen : normalize(cross(vec3(0.0, 1.0, 0.0), bToEye));

float bDepth = max(-(viewMatrix * vec4(bPos, 1.0)).z, 0.05);
float bFloor = uPixelWorld * bDepth * uMinPx;
float bHalf = aC.y * (bMist ? bRelease : 1.0);
float bK = clamp(bAge / max(aV.w, 0.001), 0.0, 1.0);
float bOpacity = abs(aC.w) * bRelease;
float bLenStretch = 1.0;
if (!bMist) {
  // Fat drops squash and stretch ±11-15% in flight on a short sine by age and seed; fine specks stay static.
  float bWobble = bFatness > 0.01 ? sin(bAge * (26.0 + bSub * 14.0) + aF.w * 6.283185) * (0.11 + 0.04 * bSub) * bFatness * (1.0 - bK * 0.4) : 0.0;
  bHalf *= 1.0 + bWobble;
  bLenStretch = 1.0 / (1.0 + bWobble);
  #ifdef OP2_FLUID_DROPS
    // A heavy leading mass sheds fine satellites. At very close range keep
    // its silhouette below a small fraction of the view, even in a macro.
    float sweep = smoothstep(0.6, 8.0, bSpeed * bSideLen);
    float neck = mix(1.0, 0.71, sweep);
    float mass = max(0.0, bHalf - 0.0035);
    bHalf = min(bHalf, 0.0035) + mass / (1.0 + 84.0 * mass);
    bHalf *= (1.0 - smoothstep(0.014, 0.044, aC.y) * 0.28) * neck;
    bHalf *= mix(0.68, 1.0, fract(aF.w * 21.31));
    bHalf = min(bHalf, bDepth * 0.0054);
    bLenStretch *= 1.14 + sweep * (1.25 + bSub * 0.95);
    // A stopped ribbon used to collect into a disc until its trail expired.
    bOpacity *= smoothstep(0.11, 0.5, bDepth) * (1.0 - smoothstep(aF.z, aF.z + max(aC.z * 0.48, 0.008), bAge));
  #endif
  if (!bFine && bShape < 0.5 && bAge > aF.z) {
    bHalf *= max(1.0 - (bAge - aF.z) / max(aC.z, 0.018), 0.0);
  }
}
// Small bullet hits get a distance boost so they read at range; already-huge gib clouds keep true world scale.
float bFarScale = 1.0 + clamp((bDepth - ${PUFF_FAR_FROM.toFixed(1)}) * ${PUFF_FAR_GAIN.toFixed(3)}, 0.0, ${PUFF_FAR_MOST.toFixed(2)}) * clamp(0.55 / max(aC.y, 0.2), 0.18, 1.0);
if (bSplash) {
  // Fast violent snap-open on frame 1 (0.50 -> 1.24), then coasting outward as tendrils tear into droplets.
  float bS = 1.0 - min(bK * 3.6, 1.0);
  float bSnap = 1.0 - bS * bS * bS;
  bHalf *= (0.50 + 0.74 * bSnap + 0.30 * bK) * bFarScale;
  ${Gore6.contact && DevFlags.compression ? `// Near a heavy release, show the compression, then the opening web.
  // The fast needles and the trailing fluid retain their actual paths.
  if (aC.z < -3.5) {
    float hold = (1.0 - smoothstep(4.0, 9.0, bDepth)) * (1.0 - smoothstep(0.004, 0.041, bAge));
    bHalf *= 1.0 - 0.57 * hold;
  }` : ''}
  bOpacity *= clamp((bDepth - 0.42) / 0.65, 0.0, 1.0);
} else if (bPuff) {
  // Billowing crimson aerosol: blooms rapidly then swells broadly as turbulent folds curl and dissolve.
  float bS = 1.0 - min(bK * 4.5, 1.0);
  float bSnap = 1.0 - bS * bS * bS;
  bHalf *= (0.46 + 0.62 * bSnap + 1.05 * bK) * bFarScale;
  bOpacity *= clamp((bDepth - 0.35) / 0.75, 0.0, 1.0);
} else if (bMist) {
  // Velocity-stretched directional splatter cone of discrete droplets + fine mist wake.
  bHalf *= (0.78 + 0.95 * bK) * bFarScale;
  bOpacity *= (1.0 - bK * 0.78) * clamp((bDepth - 0.45) / 0.85, 0.0, 1.0);
}
#ifdef OP2_FLUID_DROPS
  // Large overlapping plumes keep their first impulse. Let light through
  // the interior as the curtain lifts, and spend fewer pixels on its haze.
  if (bMist) {
    float broad = smoothstep(0.14, 0.56, aC.y);
    if (bPuff) {
      bOpacity *= mix(1.0, 0.34, broad) * (1.0 - 0.71 * smoothstep(0.03, 0.21, bAge));
      bHalf *= 1.0 - 0.18 * broad;
    } else {
      bHalf *= 1.0 - 0.13 * broad;
      bOpacity *= 1.0 - broad * smoothstep(0.035, 0.25, bAge) * 0.64;
    }
  }
#endif
// Thinner than the pixel floor it gets paler, not fatter: a far spurt stays fine instead of turning to confetti.
float bWidth = max(bHalf, bCloud ? uPixelWorld * bDepth * ${PUFF_MIN_PX.toFixed(1)} : bFloor);
if (!bCloud) bOpacity *= sqrt(bHalf / max(bWidth, 1e-6));

vec3 objectNormal = bToEye;
`;

const VERT_POSITION = /* glsl */ `
vec3 transformed = bPos + bSide * (position.x * bWidth * ${PAD.toFixed(2)});
float bShear = 0.0;
if (bSplash) {
  // Orient liquid splash crown along its screen-projected flight vector when moving fast so tendrils whip forward.
  vec3 pFlat = aV.xyz - bToEye * dot(aV.xyz, bToEye);
  float pFlatLen = length(pFlat);
  vec3 pRight;
  if (pFlatLen > 0.25) {
    pRight = pFlat / pFlatLen;
    bShear = clamp((pFlatLen - 0.25) * 0.14, 0.0, 0.80);
  } else {
    pRight = cross(vec3(0.0, 1.0, 0.0), bToEye);
    float pLen = length(pRight);
    pRight = pLen > 0.001 ? pRight / pLen : vec3(1.0, 0.0, 0.0);
  }
  vec3 pUp = cross(bToEye, pRight);
  float stretch = 1.0 + bShear * 0.32;
  transformed = bPos + (pRight * (position.x * stretch) + pUp * (bU * 2.0 - 1.0)) * bWidth;
  #ifdef OP2_FRESH_CONTACT
    if (uContactBurst) {
      // Lead only the fast side lobes. Even a very large sheet stays within
      // 15 ms of transverse travel, so the lip keeps moving as it unrolls.
      float fan = fract(-aC.z) * 4.0 * smoothstep(0.46, 0.70, bShear);
      float lead = min(0.16 * bWidth, 0.015 * pFlatLen) * fan;
      transformed += pRight * lead * smoothstep(0.0, 0.025, bAge) * (1.0 - smoothstep(0.048, 0.16, bAge));
    }
  #endif
} else if (bPuff) {
  // Camera-facing billowing mist plane, gently stretched along its drift so plumes look wind-sheared, never round.
  vec3 pFlat = aV.xyz - bToEye * dot(aV.xyz, bToEye);
  float pFlatLen = length(pFlat);
  vec3 pRight = cross(vec3(0.0, 1.0, 0.0), bToEye);
  float pLen = length(pRight);
  pRight = pLen > 0.001 ? pRight / pLen : vec3(1.0, 0.0, 0.0);
  if (pFlatLen > 0.35) {
    pRight = pFlat / pFlatLen;
    bShear = clamp((pFlatLen - 0.35) * 0.10, 0.0, 0.48);
  }
  vec3 pUp = cross(bToEye, pRight);
  transformed = bPos + (pRight * (position.x * (1.0 + bShear * 0.30)) + pUp * (bU * 2.0 - 1.0)) * bWidth;
} else if (bMist) {
  // Moderate elongation (max ~2.1x) so splatter droplets read as teardrops, never flat paint stripes.
  transformed += bAlong * (bU * 2.0 - 1.0) * bWidth * (1.05 + min(bSpeed * 0.09, 1.05));
} else if (!bFine) {
  // Screen-aligned flight axis keeps round drops plump head-on and gives teardrops/satellites clean separation.
  vec3 bScreenAlong = cross(bToEye, bSide);
  if (bShape < 0.5) {
    transformed = bPos + bSide * (position.x * bWidth * ${PAD.toFixed(2)}) + bScreenAlong * ((1.0 - bU * 2.0) * bWidth * (1.06 + 0.24 * bSub) * bLenStretch * ${PAD.toFixed(2)});
  } else if (bShape < 1.5) {
    transformed += bScreenAlong * ((0.5 - bU) * bWidth * 1.45 * bLenStretch);
  } else if (bShape < 2.5) {
    transformed += bScreenAlong * ((0.5 - bU) * bWidth * 1.05 * bLenStretch);
  } else {
    transformed += bScreenAlong * ((0.5 - bU) * bWidth * 2.30 * bLenStretch);
  }
  #ifdef OP2_FLUID_DROPS
    // Keep the beaded and double drops long enough to separate when viewed
    // along their travel. Let the trailing beads twist off the centre line.
    if (bShape > 1.5) {
      float kink = sin(bU * (5.3 + bSub * 3.7) + aF.w * 31.0);
      transformed += bSide * bWidth * (bU * kink * 1.45);
      transformed += bScreenAlong * bWidth * (0.5 - bU) * (3.6 + 2.0 * bSub);
    }
  #endif
}
vStrand = vec4(bCloud ? position.x : position.x * ${PAD.toFixed(2)}, bU, bSplash ? (aC.z < -2.5 ? -4.0 : -3.0) : bPuff ? -2.0 : bMist ? -1.0 : aC.z * length(aV.xyz) / max(aC.y * 7.0, 0.01), aF.w);
${Gore5.contact && DevFlags.compression ? `// Carry the opening of a nearby sheet in the fractional part of the shape code.
if (bSplash && aC.z < -2.5) {
  float reveal = (1.0 - smoothstep(4.0, 9.0, bDepth)) * (1.0 - smoothstep(0.072, 0.155, bAge));
  vStrand.z -= reveal * (aC.z < -3.5 ? 1.0 : 0.58 + 0.42 * smoothstep(0.0, 0.032, bAge));
}` : ''}
vLook = vec4(aC.x, bOpacity, bK, bMist ? bShear : bFatness);
vSide = mat3(viewMatrix) * bSide;
${Gore6.contact && DevFlags.compression ? `// Splash quads don't use a strand normal. Their fractional shape
// code gives how strongly they are being drawn to one side of a hit.
if (bSplash) vSide.x = fract(-aC.z) * 4.0 * smoothstep(0.05, 0.42, bShear);` : ''}
`;

const VERT_PROJECT = /* glsl */ `
#include <project_vertex>
if (bDead || bOpacity < 0.002) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
`;

const FRAG_PARS = /* glsl */ `
varying vec4 vStrand;
varying vec4 vLook;
varying vec3 vSide;

${CONTACT_FRAGMENT}
uniform vec3 uVenous;
uniform vec3 uArterial;
uniform float uLift;
uniform float uPuffRim;
uniform float uPuffEdge;
uniform float uPuffCore;
uniform float uPuffFloor;
uniform sampler2D opNoise;

float bloodSpeck(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
vec2 bloodHash2(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}
/** Smooth value noise, 0..1 via hardware-filtered opNoise.g (base freq 9 -> 1/9 UV per lattice unit). */
float bloodCloud(vec2 p) {
  return texture2D(opNoise, p * 0.1111).g;
}
/** Multi-octave fluid turbulence, 0..1 via pre-baked 6-octave opNoise.r (base freq 4 -> 0.25 UV per unit). */
float bloodFbm(vec2 p) {
  return texture2D(opNoise, p * 0.25).r;
}
/** Jittered cellular droplet field: returns crisp oval/teardrop splatter mask (0..1) with open air between drops. */
float bloodDrops(vec2 p, float density, float stretchY, float radiusScale) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 rnd = bloodHash2(i);
  float live = step(1.0 - density, bloodSpeck(i + vec2(31.7, 17.3)));
  vec2 center = 0.22 + 0.56 * rnd;
  vec2 d = f - center;
  d.y *= stretchY;
  float rad = (0.14 + 0.19 * rnd.x) * radiusScale;
  return live * (1.0 - smoothstep(rad * 0.72, rad, length(d)));
}
`;

const FRAG_COVER = /* glsl */ `
float bAcross = vStrand.x;
float bU = vStrand.y;
float bSeed = vStrand.w;
float bHalf = 1.0;
float bAlpha;
float bCore = 0.0;
float bLiquid = 0.0;
float bDomeY = 0.0;
float bHeadGlintMask = 0.0;
vec3 bGlint = vec3(0.0);
if (vStrand.z < -2.5) {
  // Sharp liquid blood splash web & tendrils: sparse, razor-crisp gnarled branching filaments with wide open
  // air gaps between whips, pinching via surface tension into scattered crisp droplets and flecks.
  vec2 q = vec2(bAcross, bU * 2.0 - 1.0);
  float k = clamp(vLook.z, 0.0, 1.0);
  float rem = 1.0 - k;
  float shear = vLook.w;
  vec2 qc = vec2(q.x + shear * 0.18, q.y);
  float rot = mix(bSeed * 6.2831, (bSeed - 0.5) * 0.95, clamp(shear * 1.2, 0.0, 1.0)) + k * (bSeed > 0.5 ? 0.12 : -0.12);
  float cs = cos(rot), sn = sin(rot);
  vec2 qr = vec2(qc.x * cs - qc.y * sn, qc.x * sn + qc.y * cs);
  float r = length(qr);
  float rEll = length(vec2(qc.x * (1.0 - shear * 0.20), qc.y * (1.0 + shear * 0.16)));
  vec2 sOff = vec2(bSeed * 37.3, bSeed * 71.9);
  // Outward radial tear + fluid domain warp so liquid filaments bend, whip, and fork organically.
  vec2 qOut = qr * (1.16 - 0.34 * k);
  vec2 warp = vec2(
    bloodCloud(qOut * 2.6 + sOff),
    bloodCloud(qOut * 2.6 + sOff + vec2(19.3, 41.7))
  ) - 0.5;
  vec2 qw = qOut + warp * (0.48 + 0.24 * k);
  // Thin, high-contrast gnarled branching veins (power 8 via pure multiply -> open lacy blood webs, never a solid blob).
  float n1 = bloodFbm(qw * 3.3 + sOff * 0.5);
  float rg1 = 1.0 - abs(2.0 * n1 - 1.0);
  float r2 = rg1 * rg1;
  float r4 = r2 * r2;
  float veins = r4 * r4;
  float n2 = bloodCloud(qw * 6.8 + sOff + vec2(8.1, 3.7));
  float rg2 = 1.0 - abs(2.0 * n2 - 1.0);
  float f2 = rg2 * rg2;
  float f4 = f2 * f2;
  float fineVeins = f4 * f4;
  // Asymmetric whipping radial spokes reaching irregular torn tips.
  float th = atan(qr.y, qr.x + 1e-5);
  float spoke = bloodCloud(vec2(th * 4.2 + bSeed * 17.0, r * 1.6 - k * 1.0 + bSeed * 9.0));
  float reach = 0.54 + 0.44 * spoke;
  // Compact ragged torn liquid core on early frames ONLY, hollowing quickly into whipping crown filaments.
  float coreCut = bloodCloud(qw * 5.8 + sOff * 1.1);
  float coreMask = (1.0 - smoothstep(0.04, 0.22 + 0.14 * spoke, rEll)) * smoothstep(0.36 + 0.35 * k, 0.64 + 0.24 * k, coreCut) * (1.0 - smoothstep(0.06, 0.40, k));
  float crownEnv = 1.0 - smoothstep(0.14, reach, rEll);
  // Continuous tendrils tear apart and dissolve by mid-life so late frames are pure scattered droplets (never smooth lingering hooks).
  float tendrilLife = 1.0 - smoothstep(0.24, 0.66, k);
  float filaments = max(veins * 1.28, fineVeins * 1.08) * crownEnv * (0.30 + 0.98 * spoke) * tendrilLife;
  // Surface-tension pinch: two-scale breakup snaps bridges cleanly into jagged beads as k advances.
  float pinch = bloodCloud(qw * 11.5 + sOff * 1.3) * (0.45 + 0.55 * bloodCloud(qw * 6.4 + sOff * 2.1 + vec2(3.1, 7.4)));
  float breakup = mix(1.0, smoothstep(0.26, 0.68, pinch), smoothstep(0.08, 0.52, k));
  float webField = max(coreMask * 1.12, filaments) * breakup;
  // Fold the existing noise field into a lopsided membrane. The thin parts
  // perforate first, leaving a rolled edge that pinches into the same beads.
  // No additional noise lookups, layers, random draws or particle records.
  if (vStrand.z < -3.5) {
    float fan = clamp(0.52 + 0.56 * qr.x + 0.34 * qr.y + warp.x, 0.0, 1.0);
    float rim = (0.23 + 0.36 * fan + 0.19 * spoke) * (0.8 + 0.2 * bSeed);
    float radius = rEll + 0.29 * warp.y - 0.12 * warp.x;
    float edge = 1.0 - smoothstep(rim - 0.13, rim, radius);
    float strength = 0.54 * n2 + 0.34 * coreCut + 0.34 * pinch;
    float tear = 0.37 + 0.57 * smoothstep(0.03, 0.39, k);
    float film = smoothstep(tear, tear + 0.11, strength);
    float curl = 1.0 - smoothstep(0.012, 0.055, abs(radius - rim + 0.075));
    float clearCentre = smoothstep(0.04, 0.27, rEll + 0.16 - 0.77 * min(k, 0.35));
    webField = max(webField, edge * clearCentre * (film * 0.78 + curl * breakup)
      * (1.0 - smoothstep(0.24, 0.55, k)));
    #ifdef OP2_FLUID_DROPS
      // Stretch the rolling lip into strands. Angular lobes share direction
      // from the root to the free tip, then shear apart with the parent film.
      float angle = th + 0.25 * warp.x + k * (0.36 * bSeed - 0.18);
      float lobe = max(0.0, cos(7.0 * angle + 2.5 * bSeed + 1.67 * spoke));
      float thread = lobe * lobe;
      thread *= thread;
      thread *= thread;
      float tip = min(0.96, rim + 0.14 + 0.27 * (n1 + fan - 0.85));
      float finger = thread * (1.0 - smoothstep(tip - 0.18, tip, radius));
      float peel = smoothstep(0.006, 0.33, k);
      webField *= 1.0 - peel * (1.0 - smoothstep(0.10, 0.49, radius));
      webField = max(webField, finger * (1.4 - 0.6 * peel) * clearCentre * breakup * tendrilLife);
    #endif
  }
  ${Gore5.contact && DevFlags.compression ? `// Peel the front of the sheet along its own folds. Fine droplets
  // can still cross the thin centre. Pull a wet crest onto the seam.
  if (vStrand.z < -4.0) {
    float release = -4.0 - vStrand.z;
    float channel = rEll + 0.19 * warp.x + 0.095 * warp.y + 0.045 * spoke;
    float lip = smoothstep(0.105, 0.295, channel);
    webField = webField * (1.0 - release * (1.0 - lip)) +
      release * 1.65 * lip * (1.0 - lip) * breakup * tendrilLife;
  }` : ''}
  #ifdef OP2_FRESH_CONTACT
    // q.x follows the flight vector. Stretch each lobe from its trailing
    // edge to a torn leading lip. Sparse beads carry across the soft side.
    float neck = q.x + 0.59 * warp.x + 0.21 * (spoke - 0.5) + 0.17 * (pinch - 0.5);
    float tear = vSide.x * (1.0 - smoothstep(-0.07, 0.26, neck));
    float open = op2Parting(1.44 * warp);
    if (uContactBurst) {
      // Roll the folded edge up as the thinner film pulls away.
      open = smoothstep(0.0, 0.76, open);
      webField += open * (1.0 - open) * 1.25 * crownEnv * breakup * tendrilLife;
    }
    webField *= (1.0 - tear) * (1.0 - open * (0.64 + 0.23 * pinch));
    webField += tear * (1.0 - tear) * 1.69 * crownEnv * breakup * tendrilLife;
  #endif
  float webThresh = 0.26 + 0.36 * k;
  float webAlpha = smoothstep(webThresh, webThresh + 0.04, webField);
  // Crisp detached cellular splatter droplets flung outward and hanging after the tendrils snap (3 scales for organic spray).
  vec2 qDrop1 = (qr * (1.0 - 0.34 * k) + warp * 0.22) * 5.4 + sOff * 1.3;
  vec2 qDrop2 = (qr * (1.0 - 0.44 * k) + warp * 0.18) * 9.8 + sOff * 2.7;
  vec2 qDrop3 = (qr * (1.0 - 0.52 * k) + warp * 0.14) * 14.5 + sOff * 4.1;
  float dEnv = (1.0 - smoothstep(0.26, 0.96, rEll)) * smoothstep(0.04, 0.22, rEll + 0.16 * k);
  #ifdef OP2_FLUID_DROPS
    dEnv *= mix(1.0, smoothstep(0.05, 0.44, rEll), smoothstep(0.02, 0.33, k));
  #endif
  float dMed = bloodDrops(qDrop1, 0.42 - 0.18 * k, 0.84, 1.02 - 0.34 * k);
  float dFine = bloodDrops(qDrop2, 0.54 - 0.20 * k, 0.88, 0.94 - 0.28 * k);
  float dSpec = bloodDrops(qDrop3, 0.58 - 0.22 * k, 0.92, 0.88 - 0.24 * k);
  float dropAlpha = max(max(dMed, dFine), dSpec) * dEnv * smoothstep(0.0, 0.40, rem);
  #ifdef OP2_FRESH_CONTACT
    dropAlpha *= (1.0 - 0.81 * tear) * (1.0 - open * 0.55);
  #endif
  bAlpha = clamp(max(webAlpha, dropAlpha), 0.0, 1.0) * smoothstep(0.0, 0.22, rem);
  #ifdef OP2_FRESH_CONTACT
    bAlpha *= 1.0 - (uContactBurst ? 0.975 : 0.88) * open;
  #endif
  bLiquid = max(webField, dropAlpha * 0.82);
  bCore = clamp(bLiquid * 1.35, 0.0, 1.0);
} else if (vStrand.z < -1.5) {
  // Billowing volumetric blood aerosol mist: 2-stage domain-warped fBM with directional self-shadowing
  // relief so every turbulent fold has velvety lit crimson crests and deep dark-oxblood cavities.
  vec2 q = vec2(bAcross, bU * 2.0 - 1.0);
  float k = clamp(vLook.z, 0.0, 1.0);
  float rem = 1.0 - k;
  float shear = vLook.w;
  float rot = bSeed * 6.2831 + k * (bSeed > 0.5 ? 0.50 : -0.50);
  float cs = cos(rot), sn = sin(rot);
  vec2 qr = vec2(q.x * cs - q.y * sn, q.x * sn + q.y * cs);
  vec2 sOff = vec2(bSeed * 43.7, bSeed * 89.3);
  // 2-stage fluid domain warp creates authentic billowing smoke-like arms & deep hollow bays.
  vec2 adv = vec2(k * 0.40, -k * 0.24);
  vec2 w1 = vec2(
    bloodFbm(qr * 1.85 + sOff - adv),
    bloodFbm(qr * 1.85 + sOff + vec2(17.4, 31.2) + adv * 0.85)
  ) - 0.5;
  vec2 qw = qr + w1 * (0.76 + 0.48 * k);
  float fbmMain = bloodFbm(qw * 2.25 + sOff * 0.6 - adv * 0.60);
  // Directional sample offset toward upper-left light -> sculpted 3D billowing fold relief.
  float fbmLit = bloodFbm(qw * 2.25 + vec2(0.24, 0.30) + sOff * 0.6 - adv * 0.60);
  float fbmFine = bloodCloud(qw * 5.8 + sOff * 1.4 + w1 * 1.5);
  float billow = fbmMain * 0.68 + fbmFine * 0.32;
  // Asymmetric domain-warped silhouette with deep ragged inlets (never a round cotton ball).
  vec2 qEnv = vec2(q.x * (1.0 - shear * 0.14), q.y) + w1 * 0.66;
  float rWarp = length(qEnv);
  float env = 1.0 - smoothstep(0.04, 0.96, rWarp);
  // Velvety smoky aerosol folds: dense curling ridges feathering smoothly into wispy atmospheric vapor.
  float density = env * (billow * 1.50 - 0.18) - (0.10 + 0.40 * k);
  #ifdef OP2_FRESH_CONTACT
    float gap = op2Parting();
    if (uContactBurst) gap *= 2.0 - gap;
    density -= gap * (0.95 + 0.48 * fbmFine);
  #endif
  float mist = smoothstep(0.0, 0.50 + 0.22 * k, density);
  float softAlpha = mist * (0.34 + 0.66 * mist);
  float fade = smoothstep(0.0, 0.82, rem);
  bAlpha = clamp(softAlpha * fade, 0.0, 1.0);
  // Sculpted volumetric shading: velvety lit crimson crests (bCore low) vs deep dark-oxblood cavities (bCore high).
  float relief = clamp((fbmMain - fbmLit) * 2.2 + 0.5, 0.0, 1.0);
  float topCue = clamp(q.y * 0.32 + 0.56, 0.24, 1.0);
  bCore = clamp(density * 0.78 + (1.0 - relief) * 0.46 + (1.0 - topCue) * 0.16 - 0.08, 0.0, 1.0);
} else if (vStrand.z < 0.0) {
  // Velocity-stretched directional splatter cone: bold varied-size teardrop blood droplets flying along +bU
  // over a whisper-thin directional mist wake (zero flat brush-stripe artifacts).
  vec2 q = vec2(bAcross / ${PAD.toFixed(2)}, bU * 2.0 - 1.0);
  float k = clamp(vLook.z, 0.0, 1.0);
  float rem = 1.0 - k;
  float coneHalf = 0.20 + 0.78 * smoothstep(0.0, 0.82, bU);
  float ax = abs(q.x) / coneHalf;
  float coneMask = (1.0 - smoothstep(0.45, 1.02, ax)) * smoothstep(0.0, 0.10, bU) * (1.0 - smoothstep(0.76, 1.0, bU));
  vec2 sOff = vec2(bSeed * 41.3, bSeed * 91.7);
  // Two cellular droplet scales: larger oval splatters near the wound, fine flying mist drops further downstream.
  vec2 pBig = vec2(q.x * 4.8, (bU - k * 0.62) * 4.0) + sOff;
  vec2 pSmall = vec2(q.x * 8.8, (bU - k * 0.92) * 7.6) + sOff * 1.9;
  float dBig = bloodDrops(pBig, 0.50 - 0.20 * k, 0.54, (1.28 - 0.42 * bU) * (1.0 - 0.26 * k));
  float dSmall = bloodDrops(pSmall, 0.62 - 0.22 * k, 0.48, 1.04 - 0.24 * k);
  float drops = max(dBig, dSmall) * coneMask;
  // Subtle translucent aerosol wake only near the wound base (never solid bars).
  float wakeNoise = bloodFbm(vec2(q.x * 3.0, bU * 2.6 - k * 0.45) + sOff * 0.5);
  float wakeEnv = (1.0 - smoothstep(0.15, 0.88, ax)) * smoothstep(0.0, 0.14, bU) * (1.0 - smoothstep(0.28, 0.72, bU));
  float wake = smoothstep(0.30 + 0.34 * k, 0.78, wakeEnv * (0.35 + 0.95 * wakeNoise)) * 0.28;
  bAlpha = clamp(max(drops * 0.96, wake), 0.0, 1.0) * smoothstep(0.0, 0.45, rem);
  #ifdef OP2_FRESH_CONTACT
    bAlpha *= 1.0 - op2Parting() * 0.86;
  #endif
  bCore = clamp(drops * 0.78 + wake * 0.42, 0.0, 1.0);
} else {
  // Strand branch: cheap fine-speck path (vLook.w < 0.01) or 4 distinct shapes picked from seed.
  float bFat = vLook.w;
  float edge = max(fwidth(bAcross), 0.001);
  if (bFat < 0.01) {
    // Cheap fine-speck path: simple crisp oval/streak, no trig waves, no normal roll, no wet glint.
    float cap = sqrt(clamp(bU * 4.5, 0.0, 1.0));
    float taper = (1.0 - bU) * (1.0 + 0.25 * bU);
    bHalf = max(cap * taper, 0.001);
    bAlpha = clamp((bHalf - abs(bAcross)) / edge + 0.5, 0.0, 1.0);
  } else {
    float bSeedFrac = fract(bSeed);
    float bShape = floor(bSeedFrac * 4.0);
    float bSub = fract(bSeedFrac * 4.0);
    #ifdef OP2_FLUID_DROPS
      float drift = sin(6.283185 * (bU + bSeed)) * (0.04 + bU * 0.16);
      bAcross += drift;
    #endif
    if (bShape < 0.5) {
      // Shape 0: round / slightly-ovoid drop with no tail.
      float uy = (bU * 2.0 - 1.0) * ${PAD.toFixed(2)};
      #ifdef OP2_FLUID_DROPS
        bAcross *= 1.15 + clamp(uy, -1.0, 1.0) * (0.24 + bSub * 0.20);
      #endif
      float r = length(vec2(bAcross, uy));
      float rEdge = max(fwidth(r), 0.001);
      bAlpha = clamp((1.0 - r) / rEdge + 0.5, 0.0, 1.0);
      bHalf = sqrt(max(1.0 - uy * uy, 0.02));
      bDomeY = clamp(-uy, -1.0, 1.0);
      bHeadGlintMask = 1.0;
    } else if (bShape < 1.5) {
      // Shape 1: teardrop with plump rounded head and short tapering tail.
      float cap = sqrt(clamp(bU * 5.2, 0.0, 1.0));
      float t = 1.0 - bU;
      float taper = t * (0.45 + 0.55 * t);
      bHalf = max(cap * taper, 0.001);
      bAlpha = clamp((bHalf - abs(bAcross)) / edge + 0.5, 0.0, 1.0);
      bDomeY = clamp(1.0 - bU * 3.8, -0.75, 1.0);
      bHeadGlintMask = smoothstep(0.68, 0.14, bU);
    } else if (bShape < 2.5) {
      // Shape 2: beaded strand (2 to 4 organic surface-tension beads decaying from plump head to trailing droplets).
      float nBeads = 2.0 + floor(bSub * 3.0);
      #ifdef OP2_FLUID_DROPS
        nBeads = 2.0 + floor(bSub * 1.5);
      #endif
      float uWarp = clamp(bU + sin(bU * 6.283185 + bSub * 6.283185) * 0.045, 0.0, 0.999);
      float phase = uWarp * nBeads;
      float beadIdx = floor(phase);
      float cell = fract(phase);
      float beadCenter = 0.46 + 0.08 * sin(beadIdx * 2.7 + bSub * 6.28);
      float beadSpan = mix(0.46, 0.34, beadIdx / max(nBeads - 1.0, 1.0));
      float dCell = (cell - beadCenter) / beadSpan;
      float lobe = sqrt(max(0.0, 1.0 - dCell * dCell));
      float taper = 1.0 - bU * 0.62;
      float neck = mix(0.11, 0.0, smoothstep(0.08, 0.62, bU)) * (1.0 - smoothstep(0.12, 0.45, vLook.z));
      float rawH = max(lobe * taper, neck * taper);
      #ifdef OP2_FLUID_DROPS
        float pull = 1.0 - smoothstep(0.025, 0.27, vLook.z);
        rawH = max(lobe * taper * (0.72 - 0.10 * dCell) / (1.0 + 0.51 * beadIdx), pull * taper * 0.15);
      #endif
      bHalf = max(rawH, 0.001);
      bAlpha = rawH > 0.002 ? clamp((rawH - abs(bAcross)) / edge + 0.5, 0.0, 1.0) : 0.0;
      bDomeY = clamp(-dCell, -0.92, 0.92);
      bHeadGlintMask = smoothstep(0.18, 0.68, lobe) * (1.0 - bU * 0.35);
    } else {
      // Shape 3: plump leading drop with a smaller trailing satellite droplet behind an open gap.
      float mT = (bU - 0.24) / 0.24;
      float mIn = max(0.0, 1.0 - mT * mT);
      float mainH = sqrt(mIn) * (1.0 - 0.12 * clamp(bU / 0.48, 0.0, 1.0));
      float satR = 0.44 + 0.20 * bSub;
      float satPos = 0.78 + 0.06 * bSub;
      float sT = (bU - satPos) / 0.14;
      float sIn = max(0.0, 1.0 - sT * sT);
      float satH = satR * sqrt(sIn);
      float bridge = (bU > 0.45 && bU < satPos - 0.13) ? 0.055 * (1.0 - smoothstep(0.04, 0.20, vLook.z)) : 0.0;
      float rawH = max(max(mainH, satH), bridge);
      bAlpha = rawH > 0.002 ? clamp((rawH - abs(bAcross)) / edge + 0.5, 0.0, 1.0) : 0.0;
      bHalf = max(rawH, 0.001);
      bDomeY = bU < 0.55 ? clamp(-mT, -1.0, 1.0) : clamp(-sT, -1.0, 1.0);
      bHeadGlintMask = bU < 0.55 ? smoothstep(0.05, 0.4, mIn) : 0.78 * smoothstep(0.05, 0.4, sIn);
    }
  }
}
bAlpha *= vLook.y * opacity;
if (bAlpha < 0.008) discard;
float bTone = vLook.x;
if (vStrand.z >= 0.0) {
  bTone = clamp(bTone + (fract(bSeed * 17.31) - 0.5) * 0.08, 0.0, 1.0);
}
vec3 bTint = mix(uVenous, uArterial, bTone);
// Deep glossy dark crimson liquid tendrils vs velvety dark-oxblood billowing aerosol mist — never neon cherry red.
if (vStrand.z < -2.5) bTint *= mix(1.04, 0.42, smoothstep(0.16, 0.88, bCore));
else if (vStrand.z < -1.5) bTint = (bTint + vec3(0.012, 0.0042, 0.0046)) * mix(uPuffEdge, uPuffCore, smoothstep(0.10, 0.88, bCore)) * mix(uPuffRim, 1.0, smoothstep(0.0, 0.22, bAlpha));
else if (vStrand.z < 0.0) bTint *= mix(1.16, 0.50, smoothstep(0.15, 0.85, bCore));
else if (vLook.w > 0.01) {
  // Optical depth in liquid fat drops: thicker center is deeper black-red, thin curved edge transmits slightly richer red.
  float bEdgeFrac = clamp(abs(bAcross) / max(bHalf, 0.001), 0.0, 1.0);
  bTint *= mix(0.84, 1.16, bEdgeFrac * bEdgeFrac * vLook.w);
  #ifdef OP2_FLUID_DROPS
    // Thick centres absorb colour, the thin lip catches the warm transmission.
    bTint *= mix(vec3(0.48,0.31,0.34), vec3(1.1,0.74,0.68), bEdgeFrac * bEdgeFrac);
  #endif
}
diffuseColor = vec4(vec3(1.0), bAlpha);
`;

/**
 * Red under this map's cyan light reflects nothing, so the correct answer is black, and black blood reads
 * as oil. It takes its brightness from the light and keeps its own hue. It still goes dark where the
 * scene is dark, and it adds no light of its own.
 */
const FRAG_LIGHT = /* glsl */ `
#include <lights_fragment_end>
{
  float bLight = dot(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, vec3(0.2126, 0.7152, 0.0722));
  // Hit feedback and kinetic streaks stay legible in dark rooms while preserving deep crimson contrast in full sun.
  if (vStrand.z < -2.5) bLight = clamp(bLight, uPuffFloor * 0.90, 0.74);
  else if (vStrand.z < -1.5) bLight = clamp(bLight, uPuffFloor, 0.72);
  else if (vStrand.z < 0.0) bLight = clamp(bLight, uPuffFloor * 0.90, 0.74);
  else bLight = max(bLight, 0.34);
  if (vStrand.z >= 0.0) {
    #ifdef OP2_FLUID_DROPS
      bLight = min(0.87, bLight);
    #endif
    // Tight pale pinkish-white wet specular glint on lit medium/fat drops only; fine specks (vLook.w < 0.01) get none.
    if (vLook.w > 0.05 && bHeadGlintMask > 0.01) {
      vec3 bKeyDir = normalize(vec3(0.32, 0.68, 0.66));
      float bNdotH = max(dot(normal, bKeyDir), 0.0);
      float s2 = bNdotH * bNdotH;
      float s4 = s2 * s2;
      float s8 = s4 * s4;
      float s16 = s8 * s8;
      float s32 = s16 * s16;
      float s64 = s32 * s32;
      float s128 = s64 * s64;
      float sceneSpec = clamp(dot(reflectedLight.directSpecular, vec3(0.2126, 0.7152, 0.0722)), 0.0, 0.6);
      float glintAmt = (s128 * 0.85 + s64 * 0.48 + sceneSpec * s16 * 0.55) * clamp(bLight * 1.18, 0.0, 1.30) * smoothstep(0.05, 0.70, vLook.w) * bHeadGlintMask;
      bGlint = min(vec3(1.0, 0.78, 0.80) * glintAmt * 0.72, vec3(0.64, 0.48, 0.50));
    }
    reflectedLight.directSpecular = vec3(0.0);
    reflectedLight.indirectSpecular = vec3(0.0);
  }
  reflectedLight.directDiffuse = vec3(0.0);
  reflectedLight.indirectDiffuse = bTint * bLight * uLift;
}
`;

/** Medium/fat drops curve their normal across both axes as a 3D liquid dome; fine specks skip it. */
const FRAG_NORMAL = /* glsl */ `
if (vStrand.z >= 0.0 && vLook.w >= 0.01) {
  vec3 bSideN = normalize(vSide);
  vec3 bUpN = normalize(cross(normal, bSideN));
  float bRoll = clamp(bAcross / max(bHalf, 0.001), -0.96, 0.96);
  float bPitch = clamp(bDomeY * 0.72, -0.85, 0.85);
  float bZ = sqrt(max(0.04, 1.0 - min(bRoll * bRoll + bPitch * bPitch, 0.96)));
  normal = normalize(bSideN * bRoll + bUpN * bPitch + normal * bZ);
} else if (vStrand.z < -2.5) {
  vec2 bGrad = vec2(dFdx(bLiquid), dFdy(bLiquid));
  normal = normalize(normal + vec3(bGrad * 2.0, 0.0));
  if (vStrand.z < -3.5) {
    float lip = smoothstep(0.09, 0.43, dot(bGrad, vec2(0.48, 0.88)));
    bGlint = vec3(0.14, 0.055, 0.045) * lip * (1.0 - smoothstep(0.08, 0.38, vLook.z));
  }
}
`;

/** Body colour stays well under the bloom knee so blood reads as realistic deep oxblood/crimson; tiny wet glint is added after the cap. */
const FRAG_LIMIT = /* glsl */ `
gl_FragColor.rgb = min(gl_FragColor.rgb, vStrand.z < -2.5 ? vec3(0.28, 0.045, 0.048) : vStrand.z < 0.0 ? vec3(0.27, 0.075, 0.080) : vec3(0.45, 0.08, 0.08));
gl_FragColor.rgb += bGlint;
#include <tonemapping_fragment>
`;

/**
 * How billowing blood mist is shaded from velvety lit crimson crests (`edge`) to deep oxblood cavities (`core`),
 * with a soft `rim` feather and `floor` minimum lighting share in dark rooms.
 */
export const PUFF_LOOK = { rim: 0.94, edge: 1.14, core: 0.36, floor: 0.42 };

function strip(): THREE.BufferGeometry {
  const position: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= SEGMENTS; i++) {
    position.push(-1, i / SEGMENTS, 0, 1, i / SEGMENTS, 0);
    if (i < SEGMENTS) {
      const a = i * 2;
      index.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setIndex(index);
  return g;
}

/** Where a dragged path stands against a plane, at time t. Positive is in front of it. */
function height(h: number, hv: number, ha: number, k: number, t: number): number {
  const f = (1 - Math.exp(-k * t)) / k;
  return h + hv * f + (ha * (t - f)) / k;
}

const SCAN_STEP = 0.07;
/** Seconds. Anything still in the air by then is over a drop, and no stain is owed. */
const MAX_FLIGHT = 1.6;

/**
 * First time a dragged path crosses a plane, or `limit` if it never does. `h` is the start height above
 * the plane, `hv` and `ha` the velocity and acceleration along its normal. A coarse scan brackets the
 * crossing and a few bisections pin it down. There is no closed form once drag is in.
 */
export function crossing(h: number, hv: number, ha: number, k: number, limit: number): number {
  if (h <= 0) return limit;
  for (let t = SCAN_STEP; t < limit + SCAN_STEP; t += SCAN_STEP) {
    if (height(h, hv, ha, k, t) > 0) continue;
    let lo = t - SCAN_STEP;
    let hi = t;
    for (let i = 0; i < 6; i++) {
      const mid = (lo + hi) * 0.5;
      if (height(h, hv, ha, k, mid) > 0) lo = mid;
      else hi = mid;
    }
    return hi;
  }
  return limit;
}

/** Plane a burst can land on, in addition to its floor. */
export interface BloodWall {
  x: number; y: number; z: number;
  nx: number; ny: number; nz: number;
}

/** Everything `add` works out about where a strand ends. Reused, so emission makes no garbage. */
export interface Landing {
  /** Seconds in flight. */
  time: number;
  /** Retain the original floor underneath a wall hit. */
  floor?: number;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  /** Surface normal, or all zero when the strand ran out of life in the air. */
  nx: number; ny: number; nz: number;
}

export class BloodLayer {
  readonly ring: InstanceRing;
  readonly landing: Landing = { time: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, nx: 0, ny: 0, nz: 0 };

  private birth = 0;
  private gravity = -14;
  private floor = -1e6;
  private wall: BloodWall | null = null;
  private tone = 0;

  constructor(scene: THREE.Scene, uniforms: FxUniforms, materials: MaterialLibrary, cap = 2048) {
    this.ring = new InstanceRing(strip(), cap, ATTRS);
    const material = new THREE.MeshStandardMaterial({
      name: 'fx.blood', roughness: 0.16, metalness: 0, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    });
    if (DevFlags.fluidDrops) material.defines = { ...material.defines, OP2_FLUID_DROPS: 1 };
    const own = {
      uMinPx: { value: 1.3 },
      uReplayEntry: { value: new THREE.Vector4(0, 0, 0, -1) },
      uReplayExit: { value: new THREE.Vector4(0, 0, 0, 0) },
      uLift: { value: 3.2 },
      uPuffRim: { value: PUFF_LOOK.rim },
      uPuffEdge: { value: PUFF_LOOK.edge },
      uPuffCore: { value: PUFF_LOOK.core },
      uPuffFloor: { value: PUFF_LOOK.floor },
      uVenous: { value: new THREE.Vector3(BLOOD.venous.r, BLOOD.venous.g, BLOOD.venous.b) },
      uArterial: { value: new THREE.Vector3(BLOOD.arterial.r, BLOOD.arterial.g, BLOOD.arterial.b) },
    };
    material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, uniforms, own);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${VERT_PARS}`)
        .replace('#include <beginnormal_vertex>', VERT_NORMAL)
        .replace('#include <begin_vertex>', VERT_POSITION)
        .replace('#include <project_vertex>', VERT_PROJECT);
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <map_pars_fragment>', `#include <map_pars_fragment>\n${FRAG_PARS}`)
        .replace('#include <map_fragment>', FRAG_COVER)
        .replace('#include <normal_fragment_maps>', FRAG_NORMAL)
        .replace('#include <lights_fragment_end>', FRAG_LIGHT)
        .replace('#include <tonemapping_fragment>', FRAG_LIMIT);
    };
    const mesh = new THREE.Mesh(this.ring.geometry, materials.patch(material) ?? material);
    mesh.frustumCulled = false;
    mesh.visible = false;
    mesh.receiveShadow = true;
    mesh.renderOrder = ORDER.blood;
    mesh.name = 'fx.blood';
    mesh.userData.replayEntry = own.uReplayEntry.value;
    mesh.userData.replayExit = own.uReplayExit.value;
    mesh.matrixAutoUpdate = false;
    mesh.updateMatrix();
    this.ring.object = mesh;
    scene.add(mesh);
  }

  /** Starts a burst. `tone` runs from dark venous at 0 to brighter arterial at 1. */
  begin(birth: number, floor: number, wall: BloodWall | null, tone: number, gravity = -14): this {
    this.birth = birth;
    this.floor = floor;
    this.wall = wall;
    this.tone = tone;
    this.gravity = gravity;
    return this;
  }

  setTone(tone: number): void {
    this.tone = tone;
  }

  /**
   * One strand, `delay` seconds from now. `half` is its half width in meters, `trail` how many seconds of
   * its path it shows, `drag` how fast the air stops it. Returns where it ends, in `this.landing`.
   */
  add(
    x: number, y: number, z: number, vx: number, vy: number, vz: number,
    half: number, trail: number, drag: number, delay = 0, maxLife = MAX_FLIGHT, seed?: number,
  ): Landing {
    const l = this.landing;
    l.floor = this.floor;
    const g = this.gravity;
    const k = Math.max(drag, 0.001);
    let stop = crossing(y - this.floor, vy, g, k, maxLife);
    l.nx = 0;
    l.ny = stop < maxLife ? 1 : 0;
    l.nz = 0;
    const w = this.wall;
    if (w) {
      const h = (x - w.x) * w.nx + (y - w.y) * w.ny + (z - w.z) * w.nz;
      const t = crossing(h, vx * w.nx + vy * w.ny + vz * w.nz, g * w.ny, k, stop);
      if (t < stop) {
        stop = t;
        l.nx = w.nx;
        l.ny = w.ny;
        l.nz = w.nz;
      }
    }

    const ring = this.ring;
    const d = ring.data;
    const birth = this.birth + delay;
    const life = stop + trail;
    const o = ring.alloc(birth + life);
    d[o] = x;
    d[o + 1] = y;
    d[o + 2] = z;
    d[o + 3] = birth;
    d[o + 4] = vx;
    d[o + 5] = vy;
    d[o + 6] = vz;
    d[o + 7] = life;
    d[o + 8] = this.tone;
    d[o + 9] = half;
    d[o + 10] = trail;
    d[o + 11] = 1;
    d[o + 12] = g;
    d[o + 13] = k;
    d[o + 14] = stop;
    d[o + 15] = seed ?? Math.random();

    const e = Math.exp(-k * stop);
    const f = (1 - e) / k;
    l.time = stop;
    l.x = x + vx * f;
    l.y = y + vy * f + (g * (stop - f)) / k;
    l.z = z + vz * f;
    l.vx = vx * e;
    l.vy = vy * e + g * f;
    l.vz = vz * e;
    return l;
  }

  /** A soft puff of very fine drops. It moves with the strands but never lands, it only thins out. */
  mist(x: number, y: number, z: number, vx: number, vy: number, vz: number, half: number, life: number, drag: number, opacity: number, delay = 0, seed?: number): void {
    const ring = this.ring;
    const d = ring.data;
    const birth = this.birth + delay;
    const o = ring.alloc(birth + life);
    d[o] = x;
    d[o + 1] = y;
    d[o + 2] = z;
    d[o + 3] = birth;
    d[o + 4] = vx;
    d[o + 5] = vy;
    d[o + 6] = vz;
    d[o + 7] = life;
    d[o + 8] = this.tone;
    d[o + 9] = half;
    d[o + 10] = 0;
    d[o + 11] = -opacity;
    d[o + 12] = this.gravity * 0.1;
    d[o + 13] = drag;
    d[o + 14] = life;
    d[o + 15] = seed ?? Math.random();
  }

  /**
   * An impact puff: the cloud a round knocks out of flesh, `half` metres to its edge, whole on the frame it is added and
   * eaten away over `life` seconds. It drifts with the velocity given and stops within a hand's width. One record.
   */
  puff(x: number, y: number, z: number, vx: number, vy: number, vz: number, half: number, life: number, drag: number, opacity = 1, delay = 0): void {
    const ring = this.ring;
    const d = ring.data;
    const birth = this.birth + delay;
    const o = ring.alloc(birth + life);
    d[o] = x;
    d[o + 1] = y;
    d[o + 2] = z;
    d[o + 3] = birth;
    d[o + 4] = vx;
    d[o + 5] = vy;
    d[o + 6] = vz;
    d[o + 7] = life;
    d[o + 8] = this.tone;
    d[o + 9] = half;
    d[o + 10] = -1;
    d[o + 11] = -opacity;
    d[o + 12] = this.gravity * 0.07;
    d[o + 13] = drag;
    d[o + 14] = life;
    d[o + 15] = Math.random();
  }

  /**
   * A sharp liquid blood splash web & tendrils (`aC.z = -2`): jagged branching fluid filaments that tear
   * outward on frame 1 and pinch via surface tension into crisp scattered droplets. One record.
   */
  splash(x: number, y: number, z: number, vx: number, vy: number, vz: number, half: number, life: number, drag: number, opacity = 1, delay = 0, sheet: boolean | 'crown' = false, fan = 0): void {
    const ring = this.ring;
    const d = ring.data;
    const birth = this.birth + delay;
    const o = ring.alloc(birth + life);
    d[o] = x;
    d[o + 1] = y;
    d[o + 2] = z;
    d[o + 3] = birth;
    d[o + 4] = vx;
    d[o + 5] = vy;
    d[o + 6] = vz;
    d[o + 7] = life;
    d[o + 8] = this.tone;
    d[o + 9] = half;
    d[o + 10] = (sheet === 'crown' ? -4 : sheet ? -3 : -2) - fan * 0.25;
    d[o + 11] = -opacity;
    d[o + 12] = this.gravity * 0.22;
    d[o + 13] = drag;
    d[o + 14] = life;
    d[o + 15] = Math.random();
  }

  sync(now: number): void {
    this.ring.sync(now);
  }
}
