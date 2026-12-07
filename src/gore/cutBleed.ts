/**
 * Delayed cut-face bleed-in ("clean cut that suddenly bleeds"):
 *
 * When a katana slice or gut-and-rip peel splits open (t = 0):
 *   - t = 0 .. 0.15 s: the pale skin-and-fat rim shows clean and pale, as cut.
 *   - From 0.15 s: small red splotches (2..6 mm) appear at random spots across the pale band,
 *     more densely near the cut's inner edge.
 *   - From 0.15 .. 1.2 s: splotches grow and merge along an S-curve (speed up, then slow down)
 *     until at least 80% of the pale band is wet dark crimson blood.
 *   - Energy blade (`damage.vaporize`), machines, and charred bodies never bleed.
 *
 * The exact same noise, inner-edge bias, and S-curve live in both TypeScript (for deterministic
 * coverage tests) and GLSL (`cutBleedable`, hooked onto `SliceField.cutCap()`). Zero per-frame
 * allocation and zero cost when no cut is active (`tickCutBleed` is only called while halves exist).
 */
import type * as THREE from 'three';
import { BONE_TEXTURE_SIZE } from '../characters/anatomy/glsl';

/** Bone-texture texel holding `(splitAt, enabledFlag, burn, 0)` on ragdolled `SkinnedMesh` halves. */
export const SLICE_META_TEXEL = BONE_TEXTURE_SIZE * BONE_TEXTURE_SIZE - 1;
export const SLICE_META_X = SLICE_META_TEXEL & (BONE_TEXTURE_SIZE - 1);
export const SLICE_META_Y = SLICE_META_TEXEL >> Math.log2(BONE_TEXTURE_SIZE);

export const CutBleedTuning = {
  /** Seconds after split before the first red splotches appear (clean pale window). */
  delay: 0.15,
  /** Seconds from first splotch to >= 80% drenched wet dark crimson (0.15 -> 1.20 s). */
  duration: 1.05,
  /** Seconds after split when outside surface blood starts running from the cut edges. */
  edgeRunDelay: 0.4,
  /** Spatial frequencies (cycles per metre) for coarse pooling (~22 mm), splotches (2..6 mm), and capillary detail. */
  coarseFreq: 46.0,
  splotchFreq: 125.0,
  fineFreq: 240.0,
  /** Domain warp amplitude in metres (~4 mm) for organic irregular splotch edges. */
  warpAmp: 0.004,
  /** Normalization window for the 3-octave trilinear noise sum so peaks/valleys span [0, 1]. */
  noiseLo: 0.24,
  noiseSpan: 0.52,
  /** Extra score near the inner cut edge (innerness = 1) vs outer skin edge (innerness = 0). */
  innerBias: 0.22,
  /** Score threshold walked down from `threshStart` (first 2..6 mm spots) to `threshEnd` (>= 80% merged at 1.2 s). */
  threshStart: 0.88,
  threshEnd: 0.22,
  /** Post-1.2 s gentle soak tail so any last pale specks saturate by ~1.5 s. */
  tailDrop: 0.12,
  tailDuration: 0.35,
  /** Softness half-width of the wet splotch edge in score space. */
  edgeSoftLow: 0.024,
  edgeSoftHigh: 0.042,
} as const;

/** World time (seconds) read by `cutBleedable` cut-face materials; updated only while sliced halves exist. */
export const CutBleedClock = { value: -1 };

/** Updates the cut-bleed shader clock to current world time `now`. */
export function tickCutBleed(now: number): void {
  CutBleedClock.value = now;
}

function fract(x: number): number {
  return x - Math.floor(x);
}

function clamp01(x: number): number {
  return x <= 0 ? 0 : x >= 1 ? 1 : x;
}

function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/** 3D lattice hash matching GLSL `cutBleedHash` verbatim. */
function hash3(x: number, y: number, z: number): number {
  let px = fract(x * 0.3183099 + 0.11);
  let py = fract(y * 0.3183099 + 0.23);
  let pz = fract(z * 0.3183099 + 0.37);
  px *= 17.0;
  py *= 17.0;
  pz *= 17.0;
  return fract(px * py * pz * (px + py + pz));
}

/** Trilinear value noise in [0, 1] matching GLSL `cutBleedNoise` verbatim. */
function noise3(x: number, y: number, z: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  let fx = x - ix, fy = y - iy, fz = z - iz;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  fz = fz * fz * (3 - 2 * fz);
  const c000 = hash3(ix, iy, iz);
  const c100 = hash3(ix + 1, iy, iz);
  const c010 = hash3(ix, iy + 1, iz);
  const c110 = hash3(ix + 1, iy + 1, iz);
  const c001 = hash3(ix, iy, iz + 1);
  const c101 = hash3(ix + 1, iy, iz + 1);
  const c011 = hash3(ix, iy + 1, iz + 1);
  const c111 = hash3(ix + 1, iy + 1, iz + 1);
  return mix(
    mix(mix(c000, c100, fx), mix(c010, c110, fx), fy),
    mix(mix(c001, c101, fx), mix(c011, c111, fx), fy),
    fz,
  );
}

/**
 * Progressive S-curve bleed progress in [0, 1] from split age `age` (seconds since split opened).
 * Zero through `delay` (0.15 s), speeds up through mid-bleed, then slows down approaching `delay + duration` (1.2 s).
 */
export function cutBleedProgress(age: number): number {
  if (age <= CutBleedTuning.delay) return 0;
  const u = clamp01((age - CutBleedTuning.delay) / CutBleedTuning.duration);
  return u * u * (3 - 2 * u);
}

/**
 * Evaluates cut-face blood wetness in [0, 1] at object-space point `(x, y, z)` (metres),
 * rim innerness (`0` = outer skin edge, `1` = inner cut edge), and time `age` since split.
 * Pass `enabled = false` for cauterized energy-blade cuts or machines.
 */
export function cutBleedWetness(
  x: number,
  y: number,
  z: number,
  innerness: number,
  age: number,
  enabled = true,
): number {
  if (!enabled || age <= CutBleedTuning.delay) return 0;
  const T = CutBleedTuning;
  const u = clamp01((age - T.delay) / T.duration);
  const p = u * u * (3 - 2 * u);
  const fade = smoothstep(0.0, 0.04, u);
  const tail = clamp01((age - (T.delay + T.duration)) / T.tailDuration);
  const thresh = mix(T.threshStart, T.threshEnd, p) - T.tailDrop * tail;

  const n0 = noise3(x * T.coarseFreq + 1.7, y * T.coarseFreq + 3.1, z * T.coarseFreq + 5.3);
  const wx = (n0 - 0.5) * T.warpAmp;
  const wy = (noise3(x * 52.0 + 9.2, y * 52.0 + 2.4, z * 52.0 + 7.1) - 0.5) * T.warpAmp;
  const wz = (noise3(x * 52.0 + 4.8, y * 52.0 + 8.3, z * 52.0 + 1.9) - 0.5) * T.warpAmp;

  const n1 = noise3((x + wx) * T.splotchFreq + 13.1, (y + wy) * T.splotchFreq + 7.7, (z + wz) * T.splotchFreq + 23.4);
  const n2 = noise3((x - wx * 0.6) * T.fineFreq + 31.7, (y - wy * 0.6) * T.fineFreq + 19.3, (z - wz * 0.6) * T.fineFreq + 11.2);

  const raw = n1 * 0.52 + n0 * 0.28 + n2 * 0.20;
  const norm = clamp01((raw - T.noiseLo) / T.noiseSpan);
  const score = norm + (clamp01(innerness) - 0.5) * T.innerBias;
  return fade * smoothstep(thresh - T.edgeSoftLow, thresh + T.edgeSoftHigh, score);
}

export interface CutFaceCoverageSample {
  /** Fraction (0..1) of the pale band covered by red blood (wetness >= 0.5). */
  coverage: number;
  /** Mean wetness (0..1) across the pale band. */
  meanWetness: number;
  /** Coverage on the inner half of the pale rim (`innerness >= 0.5`). */
  innerCoverage: number;
  /** Coverage on the outer half of the pale rim (`innerness < 0.5`). */
  outerCoverage: number;
}

/**
 * Samples a representative pale cut rim (e.g., an opened belly/chest perimeter of radius 0.14 m and
 * width 0.024 m) at `age` seconds after split and returns exact red coverage metrics.
 */
export function sampleCutFaceCoverage(
  age: number,
  opts?: { enabled?: boolean; around?: number; across?: number; radius?: number; rimWidth?: number },
): CutFaceCoverageSample {
  const enabled = opts?.enabled ?? true;
  const around = opts?.around ?? 96;
  const across = opts?.across ?? 16;
  const radius = opts?.radius ?? 0.14;
  const rimWidth = opts?.rimWidth ?? 0.024;
  let total = 0;
  let red = 0;
  let wetSum = 0;
  let innerTotal = 0;
  let innerRed = 0;
  let outerTotal = 0;
  let outerRed = 0;

  for (let i = 0; i < around; i++) {
    const a = (i / around) * Math.PI * 2;
    const ca = Math.cos(a);
    const sa = Math.sin(a);
    const yBase = 0.05 * Math.sin(a * 2);
    for (let j = 0; j < across; j++) {
      const innerness = (j + 0.5) / across;
      const r = radius - innerness * rimWidth;
      const x = ca * r;
      const z = sa * r;
      const y = yBase + (innerness - 0.5) * 0.012;
      const w = cutBleedWetness(x, y, z, innerness, age, enabled);
      total++;
      wetSum += w;
      const isRed = w >= 0.5 ? 1 : 0;
      red += isRed;
      if (innerness >= 0.5) {
        innerTotal++;
        innerRed += isRed;
      } else {
        outerTotal++;
        outerRed += isRed;
      }
    }
  }
  return {
    coverage: total > 0 ? red / total : 0,
    meanWetness: total > 0 ? wetSum / total : 0,
    innerCoverage: innerTotal > 0 ? innerRed / innerTotal : 0,
    outerCoverage: outerTotal > 0 ? outerRed / outerTotal : 0,
  };
}

const T = CutBleedTuning;

const CUT_BLEED_VERT_PARS = /* glsl */ `
varying vec3 vCutPos;
varying vec3 vCutCol;
varying float vSplitAt;
`;

const CUT_BLEED_VERT_MAIN = /* glsl */ `
vCutPos = position;
#ifdef USE_COLOR
vCutCol = color;
#else
vCutCol = vec3(0.0);
#endif
#ifdef USE_INSTANCING_COLOR
vSplitAt = fract(instanceColor.b) > 0.1 ? instanceColor.g : 1.0e9;
#elif defined(USE_SKINNING)
{
  vec4 cbMeta = texelFetch(boneTexture, ivec2(${SLICE_META_X}, ${SLICE_META_Y}), 0);
  vSplitAt = cbMeta.y > 0.5 ? cbMeta.x : 1.0e9;
  if (cbMeta.y > 0.5) {
    vCooked = clamp(cbMeta.z, 0.0, 1.0);
    vBorn = vSplitAt;
  }
}
#else
vSplitAt = 1.0e9;
#endif
`;

const CUT_BLEED_FRAG_PARS = /* glsl */ `
uniform float uCutBleedNow;
varying vec3 vCutPos;
varying vec3 vCutCol;
varying float vSplitAt;
float cutWet = 0.0;
float cutPale = 0.0;
float cutBleedHash(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.11, 0.23, 0.37));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float cutBleedNoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(cutBleedHash(i), cutBleedHash(i + vec3(1, 0, 0)), f.x), mix(cutBleedHash(i + vec3(0, 1, 0)), cutBleedHash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(cutBleedHash(i + vec3(0, 0, 1)), cutBleedHash(i + vec3(1, 0, 1)), f.x), mix(cutBleedHash(i + vec3(0, 1, 1)), cutBleedHash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z);
}
`;

const CUT_BLEED_FRAG_COLOR = /* glsl */ `
{
  float isIvoryBone = step(0.76, vCutCol.b) * step(0.84, vCutCol.g);
  // Neutral/low-chroma bone marrow, intervertebral discs, cord, and cartilage stay readable; peachy skin/fat rims (r - max(g,b) >= 0.23) still saturate fully.
  float isNeutralTissue = step(0.14, vCutCol.b) * (1.0 - smoothstep(0.145, 0.205, vCutCol.r - max(vCutCol.g, vCutCol.b)));
  float boneMask = max(isIvoryBone, isNeutralTissue);
  cutPale = smoothstep(0.05, 0.16, vCutCol.g) * (1.0 - boneMask);
  float cbInner = clamp(1.0 - (vCutCol.g - 0.035) / 0.685, 0.0, 1.0);
  float cbAge = uCutBleedNow - vSplitAt;
  if (uCutBleedNow >= 0.0 && cbAge > ${T.delay.toFixed(4)} && vCooked < 0.75) {
    float cbU = clamp((cbAge - ${T.delay.toFixed(4)}) / ${T.duration.toFixed(4)}, 0.0, 1.0);
    float cbP = cbU * cbU * (3.0 - 2.0 * cbU);
    float cbFade = smoothstep(0.0, 0.04, cbU);
    float cbTail = clamp((cbAge - ${(T.delay + T.duration).toFixed(4)}) / ${T.tailDuration.toFixed(4)}, 0.0, 1.0);
    float cbThresh = mix(${T.threshStart.toFixed(4)}, ${T.threshEnd.toFixed(4)}, cbP) - ${T.tailDrop.toFixed(4)} * cbTail;

    vec3 cp = vCutPos;
    float cn0 = cutBleedNoise(cp * ${T.coarseFreq.toFixed(2)} + vec3(1.7, 3.1, 5.3));
    vec3 cw = vec3(
      cn0 - 0.5,
      cutBleedNoise(cp * 52.0 + vec3(9.2, 2.4, 7.1)) - 0.5,
      cutBleedNoise(cp * 52.0 + vec3(4.8, 8.3, 1.9)) - 0.5
    ) * ${T.warpAmp.toFixed(5)};
    float cn1 = cutBleedNoise((cp + cw) * ${T.splotchFreq.toFixed(2)} + vec3(13.1, 7.7, 23.4));
    float cn2 = cutBleedNoise((cp - cw * 0.6) * ${T.fineFreq.toFixed(2)} + vec3(31.7, 19.3, 11.2));

    float cbRawN = cn1 * 0.52 + cn0 * 0.28 + cn2 * 0.20;
    float cbNorm = clamp((cbRawN - ${T.noiseLo.toFixed(4)}) / ${T.noiseSpan.toFixed(4)}, 0.0, 1.0);
    float cbScore = cbNorm + (cbInner - 0.5) * ${T.innerBias.toFixed(4)};
    float cbRaw = cbFade * smoothstep(cbThresh - ${T.edgeSoftLow.toFixed(4)}, cbThresh + ${T.edgeSoftHigh.toFixed(4)}, cbScore);
    cutWet = cbRaw * clamp(1.0 - vCooked * 1.4, 0.0, 1.0);

    if (cutWet > 0.001 && (cutPale > 0.001 || boneMask > 0.001)) {
      float cbThick = smoothstep(0.24, 0.82, cutWet);
      vec3 cbEdge = diffuseColor.rgb * vec3(0.32, 0.025, 0.03) + vec3(0.11, 0.002, 0.003);
      vec3 cbPool = mix(vec3(0.125, 0.0025, 0.0032), vec3(0.048, 0.001, 0.0014), cbThick * (0.6 + 0.4 * cn2));
      vec3 cbBlood = mix(cbEdge, cbPool, cbThick);
      // Full wet dark red across the pale skin/fat band; subtle light blood splash on cut bone/vertebrae.
      float stainAmt = cutPale * cutWet * mix(0.90, 0.99, cbThick) + boneMask * cutWet * 0.24;
      diffuseColor.rgb = mix(diffuseColor.rgb, cbBlood, clamp(stainAmt, 0.0, 0.99));
    }
  }
}
`;

/**
 * Hooks delayed cut-face bleed-in onto `material` (call AFTER `cookable(material)` so cooking and
 * long-term drying naturally sit on top of the bled-in crimson).
 */
export function cutBleedable<TMat extends THREE.Material>(material: TMat): TMat {
  const prev = material.onBeforeCompile;
  const prevKey = material.customProgramCacheKey?.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    prev(shader, renderer);
    shader.uniforms.uCutBleedNow = CutBleedClock;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${CUT_BLEED_VERT_PARS}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${CUT_BLEED_VERT_MAIN}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${CUT_BLEED_FRAG_PARS}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${CUT_BLEED_FRAG_COLOR}`)
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, mix(0.42, 0.08, cutWet), cutPale);`,
      )
      .replace(
        '#include <lights_physical_fragment>',
        `#include <lights_physical_fragment>\n#ifdef USE_CLEARCOAT\nmaterial.clearcoat = mix(material.clearcoat, mix(0.24, 1.0, cutWet), cutPale);\nmaterial.clearcoatRoughness = mix(material.clearcoatRoughness, mix(0.34, 0.07, cutWet), cutPale);\n#endif`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>\ntotalEmissiveRadiance = mix(totalEmissiveRadiance, totalEmissiveRadiance * (0.18 + 0.82 * cutWet) + vec3(0.028, 0.0008, 0.0012) * cutWet, cutPale);`,
      );
  };
  material.customProgramCacheKey = () => `${prevKey ? prevKey() : ''}:cutbleed`;
  return material;
}
