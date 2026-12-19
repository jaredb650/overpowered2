/**
 * What the decal material adds to the patched PBR shader: where a cell sits on the sheet, and how blood is drawn from
 * the fields a blood cell stores (`materials/decalAtlas.glsl.ts` says what they are). `Decals.ts` owns the instances.
 *
 *   aDecal.x  cell, plus (fraction / 0.9) how full the stain is: 0.5 is the outline as drawn
 *   aDecal.y  world time it was laid
 *   aDecal.z  kind (0 mark, 1 blood, 2 run, 3 growing blood, 4 a floor tile of old blood, 5 a char tile, 6 a blast's mark) + 8 if
 *             mirrored in X + 16 if mirrored in Y, plus (fraction) its own seed, or depth / width for a blast
 *   aDecal.w  blood: the wet lip's width in field units. A run: its length over its width. A blast's mark: the world time it
 *             started fading, -1 while it stays.
 *
 * A blast's mark (kind 6) is a picture on the crater atlas (`craterAtlas.ts`): `aDecal.x` is its place there, and the
 * fraction (/ 0.9) how strongly its embers glow while it is fresh.
 */
import { BED_ARCHIVE, BED_COUNT, BED_SIZE, BED_STEP } from './poolField';
import { MapTuning } from './BloodMap';
import { CRATER_ATLAS } from './craterAtlas';
import { CRATER_FADE, CRATER_GLOW } from './craters';
import { ArmourMark, CELL, SHEET, SMALL_CELLS } from './decalSheet';
import { POOL_DIRECTIONS, POOL_JOIN } from './poolFlow.glsl';
import { POOL_WET_SECONDS, WAKE_COUNT, WAKE_SECONDS } from './poolFlow';

const rows = SHEET.smallRows + SHEET.bigRows * 2;
const f = (n: number): string => (Number.isInteger(n) ? n.toFixed(1) : String(n));

export const DECAL_VERT_PARS = /* glsl */ `
attribute vec4 aDecal;
#ifdef OP2_POOL_FLOW
uniform float opWorldTime;
uniform float opWakeUntil;
uniform vec4 opPoolWake[${WAKE_COUNT}];
uniform vec2 opPoolDir[${WAKE_COUNT}];
flat varying vec4 vOpWake;
${POOL_DIRECTIONS}
#endif
uniform vec4 opCraterRect[${CRATER_ATLAS.rects.length}];
varying vec2 vOpUv;
flat varying vec4 vOpDecal;
flat varying vec4 vOpRect;
flat varying vec2 vOpSize;
varying vec3 vOpT;
varying vec3 vOpB;
`;

export const DECAL_VERT_MAIN = /* glsl */ `
// A single mark can follow thousands of unused stain slots. Skip all transforms and
// lighting varyings for those slots, including the normal transform of a zero matrix.
if (instanceMatrix[3].w == 0.0) {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  return;
}
vOpDecal = aDecal;
float opCell = floor(aDecal.x);
vOpRect = opCell < ${f(SMALL_CELLS)}
  ? vec4(mod(opCell, ${f(SHEET.smallCols)}) / ${f(SHEET.smallCols)}, floor(opCell / ${f(SHEET.smallCols)}) / ${f(rows)}, 1.0 / ${f(SHEET.smallCols)}, 1.0 / ${f(rows)})
  : vec4(
      mod(opCell - ${f(SMALL_CELLS)}, ${f(SHEET.bigCols)}) / ${f(SHEET.bigCols)},
      (${f(SHEET.smallRows)} + floor((opCell - ${f(SMALL_CELLS)}) / ${f(SHEET.bigCols)}) * 2.0) / ${f(rows)},
      1.0 / ${f(SHEET.bigCols)}, 2.0 / ${f(rows)});
// A stain may be laid mirrored, so the few shapes on the sheet go further. The tangents turn with it.
float opBits = floor(aDecal.z / 8.0);
vec2 opFlip = vec2(mod(opBits, 2.0) > 0.5 ? -1.0 : 1.0, opBits > 1.5 ? -1.0 : 1.0);
vOpUv = (uv - 0.5) * opFlip + 0.5;
float opKindV = mod(floor(aDecal.z), 8.0);
if (opKindV > 5.5) {
  // A blast's mark: its "cell" is its picture on the crater atlas.
  vOpRect = opCraterRect[int(opCell)];
} else if (opKindV > 3.5) {
  // A floor tile: its "cell" is its place in the blood map, inside the guard band.
  vOpRect = vec4(
    (mod(opCell, ${f(MapTuning.side)}) * ${f(MapTuning.tilePx)} + ${f(MapTuning.guard)}) / ${f(MapTuning.side * MapTuning.tilePx)},
    (floor(opCell / ${f(MapTuning.side)}) * ${f(MapTuning.tilePx)} + ${f(MapTuning.guard)}) / ${f(MapTuning.side * MapTuning.tilePx)},
    vec2(${f(MapTuning.tilePx - 2 * MapTuning.guard)} / ${f(MapTuning.side * MapTuning.tilePx)}));
}
vOpSize = vec2(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz));
vOpT = mat3(viewMatrix) * instanceMatrix[0].xyz * opFlip.x;
vOpB = mat3(viewMatrix) * instanceMatrix[1].xyz * opFlip.y;
#ifdef OP2_POOL_FLOW
if (opKindV == 1.0 && opCell >= ${f(CELL.pool)} && opCell < ${f(CELL.pool + 3)}) {
  // The procedural pools have no atlas rectangle. Reuse it for two necks.
  // Plane vertices have z=0, so the normal column's w cannot move a vertex.
  vOpRect = opNecks(instanceMatrix[2].w);
  #ifdef OP2_POOL_FIELD
  if (aDecal.w < 0.0) {
    // Top faces use local X and -Z. The unmirrored quad bounds just
    // the wet cells. Rect holds its first corner and signed tile scale.
    float corner = -instanceMatrix[2].w;
    vec2 atlas = vec2(${f(BED_SIZE)}, ${f(BED_SIZE * (BED_COUNT + BED_ARCHIVE))});
    vec2 start = vec2(mod(corner, 64.0), floor(corner / 64.0) + 1.0 - (1.0 + aDecal.w) * ${f(BED_SIZE)});
    vOpRect = vec4(start / atlas, vec2(1.0, -1.0) * vOpSize / (${f(BED_STEP)} * atlas));
  }
  #endif
  vOpWake = vec4(0.0);
  if (opWorldTime < opWakeUntil && opWorldTime - aDecal.y < ${f(POOL_WET_SECONDS)}) {
    float newest = ${f(WAKE_SECONDS)};
    for (int i = 0; i < ${WAKE_COUNT}; i++) {
      vec4 contact = opPoolWake[i];
      float age = opWorldTime + 1.0 - abs(contact.w);
      if (age < 0.0 || age >= newest) continue;
      vec3 dp = contact.xyz - instanceMatrix[3].xyz;
      if (abs(dot(dp, instanceMatrix[2].xyz)) > 0.08) continue;
      vec2 offset = vec2(dot(dp, instanceMatrix[0].xyz), dot(dp, instanceMatrix[1].xyz)) / vOpSize;
      if (length(offset / vOpSize) >= 0.49) continue;
      newest = age;
      vec2 fwd = opFlip * vec2(dot(opPoolDir[i], instanceMatrix[0].xz), dot(opPoolDir[i], instanceMatrix[1].xz)) / vOpSize;
      // Length carries the contact's age and kind, zero means still.
      vOpWake = vec4(opFlip * offset, normalize(fwd) * (age + (contact.w < 0.0 ? 2.0 : 1.0)));
    }
  }
}
#endif
`;

const detail = [(CELL.detail % SHEET.smallCols) / SHEET.smallCols, Math.floor(CELL.detail / SHEET.smallCols) / rows, 1 / SHEET.smallCols, 1 / rows];

export const DECAL_FRAG_PARS = /* glsl */ `
uniform sampler2D opDecalA;
uniform sampler2D opDecalS;
#ifdef OP2_POOL_FIELD
uniform sampler2D opPoolField;
#endif
uniform sampler2D opBloodMap;
uniform sampler2D opScorchMap;
uniform sampler2D opCraterA;
uniform highp sampler2D opDepth;
uniform vec2 opProj;
uniform float opWorldTime;
#ifdef OP2_POOL_FLOW
flat varying vec4 vOpWake;
${POOL_JOIN}

// Where the neighbour covers the tip, the meniscus flattens into the
// interior. Retain both exposed sides of the neck.
float opInterior(vec2 p, vec2 neck) {
  float reach = length(neck);
  vec2 axis = neck / max(reach, 0.001);
  float along = dot(p, axis);
  float side = abs(dot(p, vec2(-axis.y, axis.x)));
  return smoothstep(0.32, 0.75, reach) * smoothstep(0.2, 0.51, along) * (1.0 - smoothstep(0.20, 0.36, side));
}
#endif
varying vec2 vOpUv;
flat varying vec4 vOpDecal;
flat varying vec4 vOpRect;
flat varying vec2 vOpSize;
varying vec3 vOpT;
varying vec3 vOpB;

// Blood as the light sees it. The hue is its own; the brightness comes from the light (see LIGHT below).
const vec3 OP_THIN = vec3(0.22, 0.002, 0.006);
const vec3 OP_THICK = vec3(0.125, 0.0, 0.004);
const vec3 OP_DRY_RIM = vec3(0.05, 0.002, 0.002);
const vec3 OP_DRY_MID = vec3(0.115, 0.01, 0.007);
const vec4 OP_DETAIL = vec4(${detail.map(f).join(', ')});

/** The detail tile, repeated: m in tiles. r cracks, g blotches, b specks. */
vec3 opDetailGrad(vec2 m, vec2 dmx, vec2 dmy) {
  vec2 t = fract(m) * (1.0 - 2.0 / 256.0) + 1.0 / 256.0;
  return textureGrad(opDecalA, OP_DETAIL.xy + t * OP_DETAIL.zw, dmx * OP_DETAIL.zw, dmy * OP_DETAIL.zw).rgb;
}

// Bullet cells keep depth in surface alpha. Intersect the first visible wall of the
// cavity, interpolating the last step so the bore slides smoothly behind the lip.
// Explicit gradients keep occlusion edges from pulling in coarse mips.
vec2 opBulletHit(vec2 p, vec2 ray, vec2 dx, vec2 dy) {
  float gap = textureGrad(opDecalS, vOpRect.xy + p * vOpRect.zw, dx, dy).a;
  if (gap <= 0.0) return p;
  const float stepZ = 0.1;
  for (int i = 1; i <= 10; i++) {
    float z = float(i) * stepZ;
    vec2 uv = vOpRect.xy + (p + ray * z) * vOpRect.zw;
    float nextGap = textureGrad(opDecalS, uv, dx, dy).a - z;
    if (nextGap <= 0.0) return p + ray * (z + stepZ * nextGap / (gap - nextGap));
    gap = nextGap;
  }
  return p + ray;
}

// A 64-texel mip per picture keeps stones and torn edges in the height field without making grains occluders.
// Depth is positive into the ground. The outer soot and cracks are at zero.
const float OP_BOWL = 0.275;
const vec3 OP_CRATER_LUMA = vec3(0.2126, 0.7152, 0.0722);
float opCraterDepth(vec2 p, float lod) {
  vec4 rock = textureLod(opCraterA, vOpRect.xy + p * vOpRect.zw, lod);
  float r = length(p - 0.5) / OP_BOWL;
  return (1.0 - smoothstep(0.1, 1.0, r)) * rock.a * (1.0 - 0.38 * sqrt(dot(rock.rgb, OP_CRATER_LUMA)));
}

// Follow the eye ray below the decal plane to its first crossing of the height field.
// Interpolate between layers so the floor moves smoothly when strafing.
float opCraterHit(vec2 p, vec2 ray) {
  float lod = log2(float(textureSize(opCraterA, 0).x) * vOpRect.z / 64.0);
  float gap = opCraterDepth(p, lod);
  if (gap <= 0.0) return 0.0;
  const float stepZ = 1.0 / 8.0;
  for (int i = 1; i <= 8; i++) {
    float z = float(i) * stepZ;
    float nextGap = opCraterDepth(p + ray * z, lod) - z;
    if (nextGap <= 0.0) return z + stepZ * nextGap / (gap - nextGap);
    gap = nextGap;
  }
  return 1.0;
}
`;

/**
 * Decals test depth themselves against this frame's depth texture instead of using the hardware
 * test. A fragment survives only if the surface there lies within a few millimetres of the decal
 * plane, so nothing can z-fight, nothing hangs off a ledge, and anything in front hides it.
 */
export const DECAL_FRAG_MAIN = /* glsl */ `
float opKind = mod(floor(vOpDecal.z), 8.0);
float opZ = opProj.y / (texelFetch(opDepth, ivec2(gl_FragCoord.xy), 0).r * 2.0 - 1.0 + opProj.x);
// Compare perpendicular distance from the decal plane to the opaque surface rather than raw view-ray Z delta:
// a floor decal offset by a few millimetres keeps a constant plane distance at every camera height and distance,
// so floor blood stays put at shallow angles, while crouching, and across medium-to-far range.
vec3 opN = normalize(vNormal);
float opDz = vViewPosition.z - opZ;
float opCos = max(dot(vViewPosition, opN) / max(vViewPosition.z, 1e-4), 0.02);
float opPlaneD = opDz * opCos;
// Large individual stains and blast marks span metres over slightly uneven ground/terrain;
// floor map tiles (kinds 4 and 5) are 15.9 m wide and keep zero size allowance so they still clip cleanly at steps/ledges.
float opSizeTol = opKind > 5.5
  ? vOpSize.x * 0.012
  : (opKind > 0.5 && opKind < 3.5 ? min(max(vOpSize.x, vOpSize.y), 3.0) * 0.012 : 0.0);
float opFrontTol = 0.03 + vViewPosition.z * 0.0005 + (opKind > 5.5 ? vOpSize.x * 0.006 : 0.0);
float opBackTol = 0.04 + vViewPosition.z * 0.0008 + opSizeTol;
#ifdef OP2_PLATE_WEAR
// A mark on the lip of a sleeve must not print onto the layer behind it.
// Leave clearance for local plate deformation and for distant depth error.
if (opKind < 0.5 && floor(vOpDecal.x) == ${f(CELL.armour + ArmourMark.lead)}) {
  opFrontTol = 0.008 + vViewPosition.z * 0.0005;
  opBackTol = 0.014 + vViewPosition.z * 0.0008;
}
#endif
if (opPlaneD > opFrontTol || -opPlaneD > opBackTol || opDz > 0.15 + vViewPosition.z * 0.04) discard;
vec2 opP = vOpUv;
float opAge = max(opWorldTime - vOpDecal.y, 0.0);
float opSeed = fract(vOpDecal.z);
bool opBlood = opKind > 0.5 && opKind < 4.5;
vec4 opA;
vec4 opS = vec4(0.5, 0.5, 1.0, 0.0);
vec3 opTint = vec3(0.0);
vec2 opTilt = vec2(0.0);
float opRough = 1.0;
float opThick = 0.0;
float opLip = 0.0;
float opRim = 0.0;
float opCrack = 0.0;
#ifdef OP2_POOL_FLOW
float opCrest = 0.0;
float opPoolDepth = 0.0;
#endif
#ifdef OP2_WET_LANDINGS
float opDrop = 0.0, opBody = 0.0;
#endif
vec3 opGlow = vec3(0.0);
if (opKind > 5.5) {
  // Keep the original gradients across occlusion edges. Fade out the trace for small, distant marks.
  vec2 dx = dFdx(opP), dy = dFdy(opP);
  float relief = 1.0 - smoothstep(0.01, 0.04, max(length(dx), length(dy)));
  float depth = fract(vOpDecal.z) * relief;
  float cavity = 0.0;
  if (depth > 0.0 && length(opP - 0.5) < OP_BOWL) {
    // The tangents already carry the mark's rotation and mirroring. Limit travel at grazing angles.
    vec3 eye = normalize(vViewPosition);
    vec2 ray = -vec2(dot(eye, vOpT), dot(eye, vOpB)) / vOpSize * depth / max(dot(eye, opN), 0.30);
    cavity = opCraterHit(opP, ray);
    opP += ray * cavity;
    // Tilt the sides inward with the slope of the smooth bowl, under the picture's fine relief.
    vec2 q = (opP - 0.5) / OP_BOWL;
    float t = clamp((length(q) - 0.1) / 0.9, 0.0, 1.0);
    float slope = 6.0 * t * (1.0 - t) * depth / (0.9 * OP_BOWL);
    opTilt = normalize(vec3(-q * slope, max(length(q), 0.1))).xy;
  }
  if (opP.x < 0.0 || opP.y < 0.0 || opP.x > 1.0 || opP.y > 1.0) discard;
  vec2 uvA = vOpRect.xy + opP * vOpRect.zw;
  vec2 uvADx = dx * vOpRect.zw;
  vec2 uvADy = dy * vOpRect.zw;
  vec4 c = textureGrad(opCraterA, uvA, uvADx, uvADy);
  float a = c.a;
  if (vOpDecal.w >= 0.0) a *= 1.0 - clamp((opWorldTime - vOpDecal.w) / ${f(CRATER_FADE)}, 0.0, 1.0);
  if (a < 0.004) discard;
  float l0 = dot(c.rgb, OP_CRATER_LUMA);
  vec2 e = vOpRect.zw * (1.0 / 192.0);
  float lx = dot(textureGrad(opCraterA, uvA + vec2(e.x, 0.0), uvADx, uvADy).rgb, OP_CRATER_LUMA);
  float ly = dot(textureGrad(opCraterA, uvA + vec2(0.0, e.y), uvADx, uvADy).rgb, OP_CRATER_LUMA);
  opTilt += clamp(vec2(l0 - lx, l0 - ly) * 3.0, -0.4, 0.4) * smoothstep(0.1, 0.6, a);
  opRough = 0.93;
  // The pictures are lit photographs, brighter and warmer than the world's own albedo: brought down to sit in it.
  opA = vec4(mix(vec3(l0), c.rgb, 0.8) * 0.7 * (1.0 - 0.55 * cavity * relief), a);
  float heat = fract(vOpDecal.x) / 0.9 * clamp(1.0 - opAge / ${f(CRATER_GLOW)}, 0.0, 1.0);
  if (heat > 0.0) {
    float r = length(opP - 0.5) * 2.0;
    float soot = 1.0 - smoothstep(0.04, 0.3, l0);
    // Scattered coals in the soot near the middle, fewer as it cools.
    float spot = fract(sin(dot(floor(opP * 128.0), vec2(12.9898, 78.233)) + fract(vOpDecal.y) * 91.0) * 43758.5453);
    float hot = soot * (1.0 - smoothstep(0.05, 0.55, r)) * smoothstep(0.8 - heat * 0.12, 1.0, spot);
    // Cools from yellow-orange to a dull red as it dies.
    opGlow = mix(vec3(0.9, 0.12, 0.02), vec3(1.0, 0.45, 0.1), heat) * hot * heat * heat * 3.0;
  }
} else if (opKind > 1.5 && opKind < 2.5) {
  // A run down a wall. +X is down: the top sits in the stain that feeds it. The front creeps down over a second or
  // two and slows, with a bead of blood at its head, and the run thins and wanders on the way.
  float seed = opSeed * 57.0;
  // Negative aspect is a measured trail. The live mesh already
  // reached its end, so leave only the film between both contacts.
  bool settled = vOpDecal.w < 0.0;
  float aspect = abs(vOpDecal.w);
  float reach = 0.55 + 0.45 * fract(seed * 0.37);
  float front = reach * (1.0 - exp(-opAge * (1.3 + fract(seed * 0.71) * 1.2)));
  float x = opP.x;
  float across = (opP.y - 0.5) * 2.0 + (sin(x * 9.0 + seed) * 0.5 + sin(x * 23.0 - seed * 1.7) * 0.25) * 0.3;
  float halfW = mix(0.78, 0.32, x) * (0.85 + 0.15 * sin(x * 31.0 + seed * 3.0));
  float bead = 0.9 - length(vec2((x - front) * aspect * 2.0, across * 0.85));
  float body = x < front ? halfW - abs(across) : -1.0;
  float f = settled ? halfW - abs(across) : max(body, bead * 0.75);
  float aa = max(fwidth(f), 0.002);
  float cover = clamp(f / aa + 0.5, 0.0, 1.0) * (settled ? 1.0 : smoothstep(0.0, 0.04, x));
  if (cover < 0.004) discard;
  float round_ = clamp(1.0 - abs(across) / max(halfW, 0.05), 0.0, 1.0);
  // The bead is the thick part; the track it leaves behind is a film.
  opThick = mix(0.3 + 0.3 * round_, 0.95, settled ? 0.0 : clamp(bead * 1.4, 0.0, 1.0));
  opLip = 1.0 - round_;
  opA = vec4(1.0, 1.0, 1.0, cover * mix(0.8, 0.98, opThick));
  // A rounded bead of liquid: the normal rolls across it.
  opTilt = vec2(0.0, clamp(across / max(halfW, 0.05), -1.0, 1.0) * 0.3 * round_);
} else if (opKind > 4.5) {
  // Persistent floor scorch & ash tile (ScorchMap): R = charcoal soot, G = pale ash crust.
  vec2 sc = texture2D(opScorchMap, vOpRect.xy + opP * vOpRect.zw).rg;
  float soot = sc.r;
  float ash = sc.g;
  float cover = max(soot, ash * 0.85);
  if (cover < 0.015) discard;
  vec2 m = opP * vOpSize * 3.5;
  vec2 dmx = dFdx(m);
  vec2 dmy = dFdy(m);
  vec2 mFw = abs(dmx) + abs(dmy);
  float near = 1.0 - smoothstep(0.08, 0.3, max(mFw.x, mFw.y));
  vec3 det = near > 0.0 ? opDetailGrad(m, dmx, dmy) : vec3(0.5);
  float grain = mix(0.88, 1.12, det.g);
  float ashMix = clamp(ash / max(cover, 0.05), 0.0, 1.0) * 0.85;
  vec3 charcoalCol = vec3(0.042, 0.039, 0.036) * grain;
  vec3 ashCol = vec3(0.24, 0.23, 0.22) * grain;
  vec3 col = mix(charcoalCol, ashCol, ashMix);
  opRough = 0.95;
  opA = vec4(col, clamp(cover * 0.92, 0.0, 0.94));
} else if (opKind > 3.5) {
  // A floor tile: every stain that dried on this floor, as one outline field. Drawn dry, under the fresh ones.
  vec2 uvB = vOpRect.xy + opP * vOpRect.zw;
  vec2 bTexSz = vec2(textureSize(opBloodMap, 0));
  vec2 bDx = dFdx(uvB) * bTexSz;
  vec2 bDy = dFdy(uvB) * bTexSz;
  float bLx = length(bDx);
  float bLy = length(bDy);
  float bMipPx = max(min(bLx, bLy), max(bLx, bLy) * 0.125);
  float bFar = smoothstep(0.8, 2.8, max(0.0, log2(max(bMipPx, 1.0))));
  float field = texture2D(opBloodMap, uvB).r;
  float aa = max(fwidth(field) * 0.75, 0.003);
  vec2 m = opP * vOpSize * 5.0;
  vec2 dmx = dFdx(m);
  vec2 dmy = dFdy(m);
  if (field + 0.5 * aa <= 0.45 && (bFar <= 0.0 || field <= 0.04)) discard;
  vec2 mFw = abs(dmx) + abs(dmy);
  float near = 1.0 - smoothstep(0.08, 0.3, max(mFw.x, mFw.y));
  vec3 det = near > 0.0 ? opDetailGrad(m, dmx, dmy) : vec3(0.0);
  float th = 0.5 + (det.g - 0.5) * 0.1 * near;
  float hardCover = clamp((field - th) / aa + 0.5, 0.0, 1.0);
  float softCover = smoothstep(0.04, 0.68, field);
  float cover = mix(hardCover, softCover, bFar);
  if (cover < 0.004) discard;
  opThick = mix(0.3 + 0.45 * smoothstep(0.55, 0.95, field), 0.45 + 0.3 * smoothstep(0.2, 0.85, field), bFar);
  opRim = mix(1.0 - smoothstep(0.0, 0.2, field - th), 0.35, bFar);
  opCrack = det.r * near;
  opA = vec4(1.0, 1.0, 1.0, cover * 0.94);
} else if (opBlood) {
  float opCell = floor(vOpDecal.x);
  bool opPourPool = opKind < 1.5 && opCell >= 26.5 && opCell < 29.5;
  float seed = opSeed * 57.0;
  vec2 m = vOpUv * vOpSize * 5.0 + seed;
  vec2 dmx = dFdx(m);
  vec2 dmy = dFdy(m);
  vec2 mFw = abs(dmx) + abs(dmy);
  float near = 1.0 - smoothstep(0.08, 0.3, max(mFw.x, mFw.y));
  #ifdef OP2_POOL_FIELD
  if (opPourPool && vOpDecal.w < 0.0) {
    vec2 uvField = vOpRect.xy + opP * vOpRect.zw;
    vec2 texel = vec2(0.72 / ${f(BED_SIZE)}, -0.72 / ${f(BED_SIZE * (BED_COUNT + BED_ARCHIVE))});
    vec2 profile = texture2D(opPoolField, uvField).rg;
    // A centred difference spans several screen pixels on close-ups.
    // This keeps the glint travelling across the crest at cell boundaries.
    vec2 a = texture2D(opPoolField, uvField - vec2(texel.x, 0.0)).rg;
    vec2 b = texture2D(opPoolField, uvField + vec2(texel.x, 0.0)).rg;
    vec2 c = texture2D(opPoolField, uvField - vec2(0.0, texel.y)).rg;
    vec2 d = texture2D(opPoolField, uvField + vec2(0.0, texel.y)).rg;
    profile = profile * 0.52 + (a + b + c + d) * 0.12;
    vec2 grain = opDetailGrad(m, dmx, dmy).rg;
    float field = profile.r - 0.36 + near * (grain.y - 0.5) * 0.15;
    float aa = max(fwidth(field), 0.01);
    float cover = clamp(field / aa + 0.5, 0.0, 1.0);
    // Use coverage for the meniscus, and actual local depth for the
    // interior normal. A wiped patch leaves a shallow, duller skin.
    float wet = smoothstep(0.03, 0.36, profile.g);
    vec2 head = vec2(0.68, 0.90);
    vec2 slope = vec2(dot(a - b, head), dot(c - d, head));
    if (cover < 0.004 || texelFetch(opPoolField, ivec2(uvField * vec2(textureSize(opPoolField, 0))), 0).r == 1.0) discard;
    opCrack = grain.r * near;
    opLip = wet * (1.0 - smoothstep(0.0, 0.32, field));
    opRim = 1.0 - smoothstep(0.0, 0.60, field);
    opThick = mix(0.14, 0.98, smoothstep(0.0, 0.67, profile.g)) * cover;
    opPoolDepth = wet * smoothstep(0.16, 0.74, profile.g);
    opTilt = slope * near * wet * (0.19 + 0.31 * opLip);
    opA = vec4(1.0, 1.0, 1.0, cover * mix(0.54, 0.995, wet));
  } else
  #endif
  if (opPourPool) {
    // Cohesive pour & death pools: deep dark-red thick center, mirror-like wet surface, raised meniscus rim (lipOf).
    // fract(vOpDecal.x) encodes pool mode: <0.35 pour (no ripple), 0.35..0.68 pour (active drop/stream ripple), >0.68 death pool (lobed, never ripples).
    float opPoolFrac = fract(vOpDecal.x);
    bool opDeathPool = opPoolFrac > 0.68;
    vec2 opFromC = (vOpUv - 0.5) * 2.0;
    float s0 = seed + opCell * 7.3;
    vec2 det = near > 0.0 ? opDetailGrad(m, dmx, dmy).rg : vec2(0.0, 0.5);
    vec2 opWarpC = opFromC;
    if (opDeathPool) {
      // Strong organic domain warp + asymmetric lobe shift so big death pools spread in natural tongues & bays, never an oval or circle.
      opWarpC += vec2(sin(s0) * 0.055, cos(s0 * 1.43) * 0.055);
      opWarpC += vec2(
        sin(opFromC.y * 2.8 + s0 * 1.1) + 0.50 * cos(opFromC.x * 4.2 - s0 * 0.7),
        cos(opFromC.x * 2.6 - s0 * 0.9) + 0.50 * sin(opFromC.y * 4.0 + s0 * 1.3)
      ) * 0.070;
    }
    float opR = length(opWarpC);
    #ifdef OP2_POOL_FLOW
    bool joined = dot(vOpRect.xy, vOpRect.xy) > 0.0;
    if (!joined && opR > (opDeathPool ? 0.94 : 0.84)) discard;
    #else
    if (opR > (opDeathPool ? 0.94 : 0.84)) discard;
    #endif
    float ang = atan(opWarpC.y, opWarpC.x);
    float wobble;
    float edgeR;
    if (opDeathPool) {
      wobble = 0.135 * sin(ang * 2.0 + s0)
             + 0.115 * cos(ang * 3.0 - s0 * 1.37)
             + 0.078 * sin(ang * 4.0 + s0 * 2.13)
             + 0.048 * cos(ang * 5.0 - s0 * 0.71)
             + 0.028 * sin(ang * 6.0 + s0 * 1.91)
             + 0.016 * cos(ang * 7.0 - s0 * 2.53);
      edgeR = clamp(0.62 + wobble + (det.y - 0.5) * 0.042 * near, 0.24, 0.90);
    } else {
      wobble = 0.042 * sin(ang * 2.0 + s0)
             + 0.030 * cos(ang * 3.0 - s0 * 1.37)
             + 0.018 * sin(ang * 4.0 + s0 * 2.13)
             + 0.009 * cos(ang * 5.0 - s0 * 0.71);
      edgeR = 0.70 + wobble + (det.y - 0.5) * 0.016 * near;
    }
    float field = edgeR - opR;
    #ifdef OP2_POOL_FLOW
    if (joined) field = opJoined(field, opFromC, vOpRect);
    // A foot presses the surface out, then the shallow wave runs ahead of
    // a weaker return. Project in metres so a broad ellipse doesn't distort it.
    float wake = length(vOpWake.zw);
    if (wake > 0.0 && near > 0.0) {
      float slide = step(1.9, wake);
      float wakeAge = max(0.0, wake - slide - 1.0);
      vec2 fwd = vOpWake.zw / wake;
      vec2 delta = opFromC * vOpSize * 0.5 - vOpWake.xy;
      float along = dot(delta, fwd);
      // Pressure rolls from heel to toe. The leading front carries forward.
      delta -= fwd * (clamp(along, -0.063, 0.097 + 0.07 * slide) + wakeAge * (0.19 + 0.17 * slide));
      float dist = length(delta);
      vec2 outDir = delta / max(dist, 0.001);
      float front = 0.034 + slide * 0.046 + wakeAge * (1.10 - wakeAge * 0.58);
      float phase = (dist - front + (det.y - 0.5) * 0.028) / (0.036 + slide * 0.018);
      float strength = near * smoothstep(0.0, 0.026, wakeAge) * (1.0 - smoothstep(0.035, ${f(WAKE_SECONDS)}, wakeAge));
      strength *= 0.80 + 0.32 * dot(outDir, fwd);
      float pressure = (1.0 - smoothstep(0.15, 2.6, abs(phase))) * strength;
      opCrest = sin(phase * 2.2) * pressure;
      opTilt += outDir * opCrest * 0.46;
      // Push at most 3 cm out past the margin before it settles back.
      field += pressure * min(0.064, 0.06 / min(vOpSize.x, vOpSize.y));
    }
    vec2 df = vec2(dFdx(field), dFdy(field));
    #endif
    float aa = max(fwidth(field) * 0.85, 0.003);
    float cover = clamp(field / aa + 0.5, 0.0, 1.0);
    if (cover < 0.004) discard;
    // Match lipOf(CELL.pool, size) field units (gain = 1.5, span = 2.16 -> 1.62 per unit quad radius) so lipW is ~3.5 mm.
    float inside = field * 1.62;
    #ifdef OP2_POOL_FLOW
    if (joined) {
      float inner = max(opInterior(opFromC, vOpRect.xy), opInterior(opFromC, vOpRect.zw));
      inside = max(inside, 0.68 * inner);
    }
    #endif
    float lipW = vOpDecal.w;
    float edgeDist = max(inside, 0.0);
    float depthNorm = clamp(edgeDist / max(edgeR * 1.62, 0.1), 0.0, 1.0);
    #ifdef OP2_POOL_FLOW
    opPoolDepth = smoothstep(0.035, 0.52, depthNorm) * (1.0 + (det.y - 0.5) * near * 0.32);
    #endif
    if (opDeathPool) {
      // Thick, rich, solid dark blood right up to the physical ~4-8 mm wet meniscus rim (no broad translucent pink border),
      // with subtle organic depth variation across the interior so wide pools read as real liquid rather than a flat fill.
      float innerVar = (det.y - 0.5) * 0.14 * near * smoothstep(0.06, 0.30, depthNorm);
      opThick = clamp(0.32 + 0.44 * smoothstep(0.0, max(lipW * 2.2, 0.014), edgeDist) + 0.24 * smoothstep(0.02, 0.42, depthNorm) + innerVar, 0.0, 1.0) * cover;
    } else {
      opThick = (0.12 + 0.54 * smoothstep(0.0, lipW * 2.4, edgeDist) + 0.34 * smoothstep(0.05, 0.62, depthNorm)) * cover;
    }
    opLip = cover * (1.0 - smoothstep(0.0, lipW, inside));
    opRim = cover * (1.0 - smoothstep(0.0, min(lipW * 4.5, 0.42), inside));
    opCrack = det.x * near;
    vec2 radDir = opR > 1e-4 ? opWarpC / opR : vec2(1.0, 0.0);
    float poolMinDim = min(vOpSize.x, vOpSize.y);
    if (opLip > 0.0) {
      #ifdef OP2_POOL_FLOW
      // Derive the wet lip normal from the new boundary. dmx and dmy
      // already measure the UV tangents in physical units.
      vec2 grad = dmx * df.y - dmy * df.x;
      vec2 outN = vec2(grad.y, -grad.x) * sign(dmx.x * dmy.y - dmx.y * dmy.x) * inversesqrt(max(dot(grad, grad), 1e-18));
      #else
      float dWobble = opDeathPool
        ? (0.270 * cos(ang * 2.0 + s0)
         - 0.345 * sin(ang * 3.0 - s0 * 1.37)
         + 0.312 * cos(ang * 4.0 + s0 * 2.13)
         - 0.240 * sin(ang * 5.0 - s0 * 0.71)
         + 0.168 * cos(ang * 6.0 + s0 * 1.91)
         - 0.112 * sin(ang * 7.0 - s0 * 2.53))
        : (0.084 * cos(ang * 2.0 + s0)
         - 0.090 * sin(ang * 3.0 - s0 * 1.37)
         + 0.072 * cos(ang * 4.0 + s0 * 2.13)
         - 0.045 * sin(ang * 5.0 - s0 * 0.71));
      vec2 tanDir = vec2(-radDir.y, radDir.x);
      vec2 outN = normalize(radDir - tanDir * (dWobble / max(opR, 0.18)));
      #endif
      float lipScale = clamp(poolMinDim * 4.5, 0.45, 1.0);
      opTilt += outN * pow(opLip, 1.45) * 0.46 * lipScale;
    }
    // Subtle convex surface-tension dome (flatter on wide death pools so concrete floor pools don't catch bright glare washes)
    // plus gentle organic wave across the liquid surface.
    float domeScale = clamp(poolMinDim * 2.8, 0.25, 1.0);
    float domeStrength = opDeathPool ? 0.022 : 0.078;
    float dome = smoothstep(0.06, 0.94, opR / max(edgeR, 0.1)) * (1.0 - opLip) * domeStrength * domeScale;
    vec2 gentleWave = vec2(
      sin(opFromC.x * 3.1 + opFromC.y * 2.2 + s0) * 0.016,
      cos(opFromC.x * 2.4 - opFromC.y * 3.3 + s0 * 1.3) * 0.016
    ) * (1.0 - opLip);
    opTilt += (radDir * dome + gentleWave) * cover;
    // Stream ripples only occur on existing pour pools of at least 10 cm.
    bool opAllowRipple = !opDeathPool && opPoolFrac > 0.35 && opPoolFrac < 0.68 && poolMinDim >= 0.14;
    if (opAllowRipple && opAge < 0.62) {
      float ringR = 0.04 + opAge * 1.15;
      float ringDist = (opR - ringR) / 0.055;
      float ringEnv = exp(-ringDist * ringDist) * (1.0 - smoothstep(0.0, 0.62, opAge)) * smoothstep(0.008, 0.04, opAge);
      float ringSlope = sin((opR - ringR) * 54.0) * ringEnv * 0.30;
      float streamEnv = (1.0 - smoothstep(0.04, 0.11, opAge)) * exp(-opR * opR * 15.0);
      float streamSlope = sin(opR * 44.0 - opWorldTime * 22.0) * streamEnv * 0.24;
      opTilt += radDir * (ringSlope + streamSlope) * cover;
    }
    // Crisp dark wet meniscus rim (~4-8 mm physical width via lipW), solid near-opaque glossy liquid inside.
    float opPourEdge = opDeathPool
      ? smoothstep(0.0, max(lipW * 2.2, 0.014), edgeDist)
      : smoothstep(0.0, 0.10, depthNorm);
    float alpha = cover * mix(opDeathPool ? 0.84 : 0.52, 0.996, opPourEdge);
    opA = vec4(1.0, 1.0, 1.0, alpha);
  } else {
    vec2 opCellDx = dFdx(vOpUv);
    vec2 opCellDy = dFdy(vOpUv);
    float opCLx = length(opCellDx);
    float opCLy = length(opCellDy);
    float opCellStep = max(min(opCLx, opCLy), max(opCLx, opCLy) * 0.125);
    // Growing pools (Flag.Grow) use a low-gain smooth field (gain = 1.5) that spreads from the centre; keep their exact threshold.
    float opFar = opKind > 2.5 ? 0.0 : smoothstep(0.025, 0.14, opCellStep);
    vec2 q = opP * 2.0 - 1.0;
    float wobble = 0.012;
    #ifdef OP2_WET_LANDINGS
    if (opKind < 1.5 && opCell >= ${f(CELL.drop)} && opCell < ${f(CELL.mist)}) {
      // A quick flattening at contact. The tail and loose satellites
      // settle after the body. Fade the live variation before BloodMap
      // takes over at 100 s. The stamp itself is in the shared sheet.
      opDrop = (1.0 - opFar) * (1.0 - smoothstep(20.0, 65.0, opAge));
      float moving = 1.0 - smoothstep(0.0, 0.095, opAge);
      q *= 1.0 + opDrop * moving * (0.29 + 0.68 * dot(q, q));
      wobble += opDrop * (opCell > ${f(CELL.oval)} ? 0.006 : 0.022 + 0.020 * opSeed);
      if (opCell == ${f(CELL.oval)}) {
        // Distort only the forward splash. Keep the heel on the contact
        // and let the seeds spread the trailing liquid to either side.
        float head = smoothstep(-0.2, 0.62, q.x) * opDrop;
        q.y += (opSeed - 0.5) * head * 0.42;
        q.x += head * (0.62 * fract(opSeed * 7.31) - 0.1);
      }
    }
    #endif
    // No two stains quite match: each is pulled a little out of shape its own way (tamed at distance to avoid shimmer).
    q += vec2(
      sin(q.y * 7.0 + seed) + 0.5 * sin(q.y * 17.0 - seed * 1.7),
      sin(q.x * 8.0 - seed * 0.7) + 0.5 * sin(q.x * 19.0 + seed * 1.3)
    ) * (wobble * (1.0 - opFar * 0.85));
    opP = q * 0.5 + 0.5;
    vec2 uvA = vOpRect.xy + opP * vOpRect.zw;
    // Cap max mip footprint within the cell so tiny distant drops never bleed from neighbouring atlas cells.
    vec2 uvADx = opCellDx * min(1.0, 0.22 / max(opCLx, 1e-5)) * vOpRect.zw;
    vec2 uvADy = opCellDy * min(1.0, 0.22 / max(opCLy, 1e-5)) * vOpRect.zw;
    if (opP.x < 0.0 || opP.y < 0.0 || opP.x > 1.0 || opP.y > 1.0) discard;
    vec4 a = textureGrad(opDecalA, uvA, uvADx, uvADy);
    float field = a.a;
    float aa = max(fwidth(field) * 0.75, 0.003);
    float th = 0.32 + 0.4 * fract(vOpDecal.x);
    // A pool spreads from where it started to its outline, fast and then slowly, and keeps creeping.
    if (opKind > 2.5) th = mix(0.97, th, 1.0 - exp(-opAge * 0.55)) - min(opAge * 0.0006, 0.03);
    float softLo = max(0.04, th - 0.46);
    float softHi = max(softLo + 0.14, min(th + 0.18, 0.98));
    if (near <= 0.0 && field + 0.5 * aa <= th && (opFar <= 0.0 || field <= softLo) && a.g * 0.42 < 0.004) discard;
    // Detail at real size, whatever the stain's: one tile is 20 cm.
    vec3 det = near > 0.0 ? opDetailGrad(m, dmx, dmy) : vec3(0.0);
    // The floor's grain breaks the outline.
    th += (det.g - 0.5) * 0.09 * near;
    #ifdef OP2_WET_LANDINGS
    th += opDrop * ((det.g - 0.5) * 0.36 + smoothstep(0.0, 0.65, q.x) * (0.50 * fract(opSeed * 4.17) - 0.16));
    #endif
    float hardCover = clamp((field - th) / aa + 0.5, 0.0, 1.0);
    float softCover = smoothstep(softLo, softHi, field);
    float cover = mix(hardCover, softCover, opFar);
    float inside = field - th;
    float lipW = vOpDecal.w;
    float nearThick = max(a.r * smoothstep(0.0, lipW * 1.6, inside), 0.04) * cover;
    // Recover true un-diluted thickness from mip-averaged (a.r / field) so distant blood keeps consistent hue and drying time.
    float farThick = clamp(a.r / max(field, 0.08), 0.08, 1.0) * smoothstep(0.0, 0.08, cover);
    opThick = mix(nearThick, farThick, opFar);
    // The mist round it: specks at real size, more of them where the haze is dense, a faint film far away.
    float haze = a.g * (1.0 - cover);
    float speck = near > 0.0 ? smoothstep(-0.05, 0.08, det.b - (1.0 - haze * 0.92)) : 0.0;
    float hazeA = mix(haze * 0.42, speck * 0.85 + haze * 0.12, near);
    float alpha = max(cover * mix(0.8, 0.985, smoothstep(0.0, 0.5, opThick)), hazeA);
    if (alpha < 0.004) discard;
    opThick = max(opThick, 0.1 * step(cover, 0.5));
    opLip = cover * (1.0 - smoothstep(0.0, lipW, inside)) * (1.0 - opFar);
    opRim = cover * mix(1.0 - smoothstep(0.0, min(lipW * 5.0, 0.45), inside), 0.35, opFar);
    opCrack = det.r * near;
    if (opLip > 0.0) {
      vec2 n2 = (textureGrad(opDecalS, uvA, uvADx, uvADy).xy * 2.0 - 1.0) / vOpSize;
      float nl = length(n2);
      // A small drop's lip is slight; a pool's stands up.
      opTilt = nl > 1e-4 ? n2 / nl * pow(opLip, 1.3) * 0.46 * clamp(min(vOpSize.x, vOpSize.y) * 2.2, 0.3, 1.0) : vec2(0.0);
    }
    #ifdef OP2_WET_LANDINGS
    if (opDrop > 0.0) {
      // Use the existing grain and thickness. Thin liquid shows more
      // of the pores while the centre forms a shallow reflective dome.
      float grain = det.g - 0.5;
      opDrop *= cover * near;
      opBody = smoothstep(0.16, 1.15, a.r + grain * 0.83 - opRim * 0.38);
      opTilt += opDrop * (q * (0.14 + 0.16 * opRim) + vec2(grain, det.r - 0.5) * 0.092);
    }
    #endif
    opA = vec4(1.0, 1.0, 1.0, alpha);
  }
} else {
  // Keep the mip footprint inside this cell at range. A fleck beside glass cannot sample its neighbour.
  vec2 dx = dFdx(opP), dy = dFdy(opP);
  vec2 uvADx = dx * min(1.0, 0.22 / max(length(dx), 1e-5)) * vOpRect.zw;
  vec2 uvADy = dy * min(1.0, 0.22 / max(length(dy), 1e-5)) * vOpRect.zw;
  float cell = floor(vOpDecal.x);
  #ifdef OP2_PLATE_WEAR
  bool squash = cell == ${f(CELL.armour + ArmourMark.lead)};
  if (squash) opP = 0.5 + (opP - 0.5) * 0.80;
  #endif
  bool bullet = cell < ${f(CELL.drop)} || cell == ${f(CELL.bulletDirt)};
  bool steel = cell >= ${f(CELL.bulletMetal)} && cell < ${f(CELL.bulletGlass)};
  // Keep the outer dust, splinters and cracks pinned. Skip the trace once the
  // opening is only a few pixels wide, or where a grazing ray could leave the cell.
  float relief = 1.0 - smoothstep(0.014, 0.055, max(length(dx), length(dy)));
  if (bullet && relief > 0.0 && length(opP - 0.5) < 0.30) {
    bool glass = cell >= ${f(CELL.bulletGlass)} && cell < ${f(CELL.exit)};
    float depth = glass ? 0.022 : steel ? 0.063 : cell == ${f(CELL.bulletDirt)} ? 0.083 : 0.11;
    vec3 eye = normalize(vViewPosition);
    vec2 slope = vec2(dot(eye, vOpT), dot(eye, vOpB)) / max(vOpSize, vec2(0.001));
    vec2 ray = -slope * (depth * relief / max(0.38, dot(eye, opN)));
    opP = opBulletHit(opP, ray, uvADx, uvADy);
  }
  vec2 uvA = vOpRect.xy + opP * vOpRect.zw;
  if (opP.x < 0.0 || opP.y < 0.0 || opP.x > 1.0 || opP.y > 1.0) discard;
  opA = textureGrad(opDecalA, uvA, uvADx, uvADy);
  if (opA.a < 0.004) discard;
  opS = textureGrad(opDecalS, uvA, uvADx, uvADy);
  opTilt = opS.xy * 2.0 - 1.0;
  opRough = opS.z;
  #ifdef OP2_PLATE_WEAR
  if (squash) {
    // Off-centre crushed metal with a raised crescent of displaced paint.
    // Follow the atlas flakes to avoid a repeating circle like a fastener.
    vec2 q = opP * 2.0 - 1.0;
    float split = opA.a * 0.113 + dot(opTilt, vec2(0.049, 0.084));
    float r = length(q * vec2(0.95, 1.16)) - split;
    float bowl = 1.0 - smoothstep(0.095, 0.19, r);
    float crush = length((q - vec2(0.030, -0.059)) * vec2(1.25, 0.84)) - split * 0.46;
    float bead = (1.0 - smoothstep(0.045, 0.094, crush)) * bowl;
    float lip = 1.0 - smoothstep(0.009, 0.055, abs(r - 0.173));
    float shine = clamp(0.35 - 2.7 * q.y + 2.1 * q.x, 0.0, 1.0);
    vec3 metal = opA.rgb;
    opA.rgb = mix(metal, vec3(0.010, 0.012, 0.016) + metal * 0.12, bowl);
    opA.rgb = mix(opA.rgb, vec3(0.48, 0.42, 0.33), lip * shine);
    opA.rgb = mix(opA.rgb, (vec3(0.066, 0.067, 0.071) + metal * 0.78) * shine, bead);
    opA.a = max(bowl, min(1.0, opA.a * 1.72)) * (1.0 - smoothstep(0.70, 0.80, length(q)));
    opRough = mix(opRough, 0.69 - lip * 0.31, bowl);
  }
  #endif
  // Freshly exposed faces catch scattered skylight, including the fine white glass edges.
  if (bullet) {
    // Recover the bare steel fraction from bulletMetal's roughness ramp.
    float cavity = opS.w;
    opS.w = steel ? 0.74 * clamp((0.8 - opRough) / 0.46, 0.0, 1.0) : 0.0;
    opA.rgb *= 1.0 - 0.42 * cavity;
    opGlow = opA.rgb * vec3(0.012, 0.018, 0.027) * (0.65 + 0.35 * abs(opTilt.y));
  }
}
float opDry = 0.0;
bool opIsPourPool = opBlood && opKind < 1.5 && floor(vOpDecal.x) >= 26.5 && floor(vOpDecal.x) < 29.5;
if (opBlood) {
  // Thin blood dries in seconds, a pool's middle stays wet for more than a minute. Wet: deep red where it is thick,
  // bright where it is thin, glossy, with a lip that stands up. Dry: flat and matt, dark at the rim, a paler middle
  // that cracks.
  opDry = smoothstep(0.3, 1.0, opAge / (5.0 + 85.0 * opThick * opThick));
  // Deep venous/arterial dark blood red: near-black crimson core (~0.068, 0.0004, 0.0022), rich dark crimson near edge
  // (~0.145, 0.0012, 0.0042), and crisp meniscus rim (~0.175, 0.0018, 0.0048) matching surrounding blood splatter hue.
  vec3 pourMid = mix(vec3(0.145, 0.0012, 0.0042), vec3(0.068, 0.0004, 0.0022), smoothstep(0.24, 0.80, opThick));
  vec3 pourRim = vec3(0.175, 0.0018, 0.0048);
  vec3 wetC = opIsPourPool
    ? mix(pourMid, pourRim, smoothstep(0.18, 0.88, opLip))
    : mix(OP_THIN, OP_THICK, smoothstep(0.08, 0.8, opThick));
  vec3 dryC = mix(OP_DRY_MID, OP_DRY_RIM, max(max(opLip, opRim * 0.85), 1.0 - smoothstep(0.12, 0.5, opThick)));
  dryC *= 1.0 - 0.6 * opCrack * smoothstep(0.45, 0.8, opThick);
  opTint = mix(wetC, dryC, opDry);
  #ifdef OP2_POOL_FLOW
  if (opIsPourPool) {
    float wet = 1.0 - opDry;
    opTint *= 1.0 + wet * (0.68 * opCrest + opRim * 0.30 - opPoolDepth * 0.32);
    opTint += vec3(0.072, 0.020, 0.018) * (max(opCrest, 0.0) * wet);
  }
  #endif
  #ifdef OP2_WET_LANDINGS
  opTint *= 1.0 - opDrop * (1.0 - opDry) * (0.10 + opBody * 0.60);
  #endif
  opTilt *= 1.0 - 0.85 * opDry;
  opRough = opIsPourPool
    ? mix(mix(0.14, 0.085, smoothstep(0.08, 0.50, opThick)), 0.82, opDry)
    : mix(mix(0.34, 0.1, smoothstep(0.1, 0.7, opThick)), 0.82, opDry);
}
diffuseColor = vec4(opBlood ? vec3(1.0) : opA.rgb, opA.a);
`;

/**
 * Red reflects nothing under cyan light, and this map is lit cyan, so blood would dry to black the moment
 * it landed. It takes its brightness from the light and keeps its own hue. It adds no light of its own.
 */
export const DECAL_LIGHT = /* glsl */ `
#include <lights_fragment_end>
totalEmissiveRadiance += opGlow;
#ifdef OP2_PLATE_WEAR
if (opKind < 0.5 && vOpDecal.x >= ${f(CELL.armour)} && vOpDecal.x < ${f(CELL.grease)}) {
  float intensity = dot(reflectedLight.directDiffuse, OP_CRATER_LUMA) / max(dot(material.diffuseColor, OP_CRATER_LUMA), 0.002);
  float retain = 1.0 / (1.0 + 0.78 * intensity);
  reflectedLight.directDiffuse *= retain;
  reflectedLight.directSpecular *= retain * 0.62;
  reflectedLight.indirectSpecular *= 0.48;
}
#endif
if (opKind > 5.5 && fract(vOpDecal.z) > 0.0) {
  // Under a close weapon light the dust would blow out to white. Roll off the beam, keeping the rock contrast.
  float beam = dot(reflectedLight.directDiffuse, OP_CRATER_LUMA) / max(dot(diffuseColor.rgb, OP_CRATER_LUMA), 0.01);
  float response = 1.0 / (1.0 + 0.8 * max(beam - 0.6, 0.0));
  reflectedLight.directDiffuse *= response;
  reflectedLight.directSpecular *= response;
}
if (opBlood) {
  float opLight = dot(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, vec3(0.2126, 0.7152, 0.0722));
  reflectedLight.directDiffuse = vec3(0.0);
  // Under a hard light blood goes a deeper red, not pink: its brightness levels off.
  reflectedLight.indirectDiffuse = opTint * (opLight * 2.0 / (1.0 + opLight * 0.9));
  // Under a weapon light the floor under a stain is many times white, and the fifth of it that thin blood lets through
  // was enough to wash the stain to pink, and a dried one nearly away (the fit pass's night check). Blood is a filter
  // over what it lies on, not a veil: the harder the light, the less of the floor comes through unreddened. Where there
  // is blood at all, that is; the mist round a stain stays mist.
  float opHard = opLight * 1.6 / (1.0 + opLight * 1.6);
  diffuseColor.a += (1.0 - diffuseColor.a) * smoothstep(0.5, 0.78, diffuseColor.a) * opHard;
  if (opIsPourPool) {
    // Wet cohesive pour pool: deep dark crimson body with a crisp glossy wet sheen at grazing angles and
    // clean specular highlights on the meniscus/lights, soft-capped below bloom, drying matte with opDry.
    float opPourWet = 1.0 - opDry;
    float opNV = saturate(dot(geometryNormal, geometryViewDir));
    float opPourSheen = pow(1.0 - opNV, 2.0);
    reflectedLight.indirectSpecular *= mix(0.22, mix(0.24, 1.75, smoothstep(0.08, 0.38, opPourSheen)), opPourWet);
    vec3 opPourSpec = reflectedLight.directSpecular * mix(1.0, mix(2.2, 3.2, max(opLip, opPourSheen * 0.8)), opPourWet);
    reflectedLight.directSpecular = opPourSpec / (1.0 + max(opPourSpec - vec3(0.45), vec3(0.0)) * 1.15 + opLight * 0.25);
    #ifdef OP2_POOL_FIELD
    if (vOpDecal.w < 0.0) {
      // A thin displaced skin is much less reflective than a loaded
      // crest. Keep the wet glint from bleaching the entire trough.
      float gloss = 0.13 + 0.87 * smoothstep(0.18, 0.83, opThick);
      reflectedLight.indirectSpecular *= gloss * 0.64;
      reflectedLight.directSpecular *= gloss / (1.0 + (5.5 - 3.0 * opLip) * reflectedLight.directSpecular);
    }
    #endif
  } else {
    // A wet floor mirrors the whole sky at a low angle and blood would go pale with it: ordinary stains keep glints, not the sheen.
    reflectedLight.indirectSpecular *= 0.4;
    // And every drop's raised lip faces a light held at the eye, so each was ringed in white: the glint levels off too.
    reflectedLight.directSpecular /= 1.0 + opLight * 0.7;
    #ifdef OP2_WET_LANDINGS
    float wet = opDrop * (1.0 - opDry);
    reflectedLight.indirectSpecular *= 1.0 + wet * (0.7 + opRim * 1.1);
    reflectedLight.directSpecular *= 1.0 + wet * (0.78 + opRim * 0.83);
    #endif
  }
}
`;

export const DECAL_NORMAL = /* glsl */ `
{
  vec3 T = normalize(vOpT);
  vec3 B = normalize(vOpB);
  normal = normalize(T * opTilt.x + B * opTilt.y + normal * sqrt(max(1.0 - dot(opTilt, opTilt), 0.0)));
}
`;

export const DECAL_ROUGHNESS = 'float roughnessFactor = opRough;';
export const DECAL_METALNESS = 'float metalnessFactor = opBlood ? 0.0 : opS.w;';
