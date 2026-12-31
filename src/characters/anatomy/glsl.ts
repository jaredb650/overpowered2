/**
 * Wound maths shared by the skin and by what lies under it. The skin decides where it stops. The inside decides how
 * dark it is, and which layer shows.
 */
import { MAX_WOUNDS, STAIN_MARGIN, STAIN_RADII, TEAR_SHIFT, TEAR_STEP, WOUND_TEXELS, WoundKind, WoundRegion } from './wounds';
import { WEAR_REGIONS, WEAR_TEXELS, WearKind } from './wear';
import { CRANIAL_PROFILE } from './cranialProfile';
import { BAND_SIDE, MAX_OPENS, OPEN_HEAD_TEXELS, OPEN_TEXELS, OpenDepth, OpenShape } from './open';
import { ISLAND_COMMON } from './islandShape';
import { HISTORY_HEADER, HISTORY_TEXELS, historyGLSL } from './cutHistory';
import { HumanoidBone, humanoidRig } from '../rig';
import { DevFlags } from '../../core/devflags';
import { Gore4 } from '../../core/gore4';
import { Gore5 } from '../../core/gore5';
import { Gore6 } from '../../core/gore6';
import { Family } from '../../gore/damageFamily';
import { Gore13 } from '../../core/gore13';
import { FLESH_FIELD, FLESH_KIND } from './flesh/fieldGlsl';
import { VOLUME_TEXELS } from './volumeShape';
import { volumeVertex } from './volumeVertex';
import { RESPONSE_FRAME, RESPONSE_VERTEX_BEGIN, RESPONSE_VERTEX_FIND } from './materialResponse';
import { TISSUE_PATCHES, TISSUE_TEXELS } from './tissueField';
import { BALLOON_PEAK, CavitationTuning } from '../../gore/cavitation';

/** Extra texels after the bone matrices. */
export const EXTRA_PARAMS = 0;
export const EXTRA_INFO = 1;
/**
 * Fire, two texels (`Character.setEmber`, `setBurnOrigin`, `setBurnThrough`). The first: where on the body the fire
 * caught, in bind space, and in w how much that point matters (0: the whole body burns at once, as a blast's burn does).
 * The second: x how hot the char still is (1 alight, fading to 0 cold), y how far the skin has burnt through, 0..1, and
 * in z (not fire's, but the channel was spare and the texels are nearly spent) which organs have been thrown out of the
 * body, a bit each (`Organ` in build.ts, `Character.takeOrgan`): what is under the skin leaves those out; and in w how
 * dry the blood and the bared flesh on the body are, 0..1 (`Character.setDry`). The texel is full.
 */
export const EXTRA_FIRE = 2;
export const EXTRA_WOUNDS = 4;
/** Wear, three texels after the wounds: how far through its skin each region is (wear.ts). */
export const EXTRA_WEAR = EXTRA_WOUNDS + MAX_WOUNDS * WOUND_TEXELS;
/** Dynamic UV blood stain layer: x = 1-based DataArrayTexture layer (0 = clean), y = active bleed tier, z = floor soak, w = visible fitted organ replacements (near only). */
export const EXTRA_BLOOD_MAP = EXTRA_WEAR + WEAR_TEXELS;
/** Low 14 bits per float: xy missing upper/lower teeth, zw chipped upper/lower.
 * The upper 10 bits of xzw carry the seated jaw and eye rotations (teeth.ts). */
export const EXTRA_TEETH = EXTRA_BLOOD_MAP + 1;
/**
 * Where the skin is open (open.ts): one head texel (x how many openings, y how far fire has opened the skin), then the
 * openings, three texels each.
 */
export const EXTRA_OPEN = EXTRA_TEETH + 1;
/**
 * Where fire eats into the skin besides where it first caught (gore overhaul 2, stage 3a): one head texel (x how many
 * slots are in use, y the widest white phosphorus speck's hole, metres, so a body with none skips them), then
 * `BURN_POINTS` texels: a bind-space point in xyz and in w what it is (`BurnPointCode`). Plain points (more places the
 * fire caught) take the first `BURN_PLAIN` slots, specks (white phosphorus, stage 3c) the rest.
 */
export const EXTRA_BURN = EXTRA_OPEN + OPEN_HEAD_TEXELS + MAX_OPENS * OPEN_TEXELS;
export const BURN_POINTS = 6;
export const BURN_PLAIN = 3;
/** White phosphorus specks a body's skin holds holes for (`Character.setBurnSpeck`): its biggest few. */
export const BURN_SPECKS = BURN_POINTS - BURN_PLAIN;
/**
 * A plain burn point's own clock catches up with the place the fire first caught by this share of what was left to burn
 * open when it caught, and its holes spread over this share of the fire's reach: it eats in round itself, fast.
 */
export const BURN_POINT_CATCH = 0.7;
export const BURN_POINT_LOCAL = 0.5;
/** Metres a new plain burn point must be from where the fire caught and from the others, or it is the same place. */
export const BURN_POINT_GAP = 0.28;
export const EXTRA_TEXELS = EXTRA_BURN + 1 + BURN_POINTS;
/**
 * Temporary cavitation (gore/cavitation.ts): `CAV_PULSES` swells at once, three texels each. The first: the hit's bind-space
 * point in xyz, and in w the swell's height now in metres (0: the slot is empty). The second: the round's path into the
 * body in bind space, as long as the swell reaches along it, and in w the swell's width in metres. The third: in x its
 * girth, the 1/e radius round the path out to which the part struck balloons sideways (`cavityGirth`); in y the height
 * (bind space) of the base of the neck (-1 for torso weights only), and in z half a fade round it: over 0 the head keeps still above it (a body
 * shot; a helmet is rigid), under 0 the body keeps still below it (a head swelling to burst), 0 none. They lie after
 * `EXTRA_TEXELS` on purpose: a pulse lives half a second, so a severed limb's copy and a corpse's snapshot (which
 * copy `EXTRA_TEXELS`) never carry one along frozen.
 */
export const EXTRA_CAV = EXTRA_TEXELS;
export const CAV_PULSES = 3;
export const CAV_TEXELS = 3;
/** Every extra texel a body uses, the swells included. */
export const EXTRA_STRATA = EXTRA_CAV + CAV_PULSES * CAV_TEXELS;
// Derived at a surface edit or restore, using existing space after the transient swells.
/** Per-mark tangent, material family, repeat stage and world contact time. */
export const EXTRA_IDENTITY = EXTRA_STRATA + MAX_WOUNDS;
/** Reopened dry surface. Four contact times followed by a point/radius and inward normal/region per site. */
export const EXTRA_REOPEN = EXTRA_IDENTITY + MAX_WOUNDS;
export const REOPEN_SITES = 4;
export const EXTRA_ALL = EXTRA_REOPEN + 1 + REOPEN_SITES * 2;
/** Transient offsets follow all copied records. Never bake a moving frame. */
export const EXTRA_BEND = EXTRA_ALL + TISSUE_PATCHES * TISSUE_TEXELS;
export const EXTRA_VOLUME = EXTRA_BEND + MAX_WOUNDS / 4;
const bulk = Gore5.bulk && Gore5.tissue;
/** A loaded scrape after a vehicle hit. The final two texels are exactly
 * the room left on the largest skeleton, including caps. */
export const EXTRA_ROAD = EXTRA_VOLUME + (bulk ? VOLUME_TEXELS : 0);
export const EXTRA_DRAW = EXTRA_ROAD + (Gore6.identity ? 2 : 0);

/**
 * What a burn point's w says. 0: an empty slot. 1 to 2: a plain point, `1 + start`, where `start` is how far fire had
 * opened the body (`setBurnOpen`) when it caught there: from then on it opens as the place it first caught does, on a
 * clock of its own that catches up by the time the body is wholly open. 2 and over: a speck, `2 + radius`, the radius in
 * metres of the hole it has eaten round itself, whatever the rest of the body is doing.
 */
export const BurnPointCode = { plain: 1, speck: 2 } as const;

/** Metres above the neck's line from which a skull-faced body's face gear (plate in its skin) burns away with the face. */
export const HEAD_GEAR_ABOVE_NECK = 0.04;

/** The most a speck opens the skin: down to the bone, never through it. */
export const SPECK_DEEPEST = 0.86;

/**
 * How open fire has burnt the skin at bind-space point p (x, y, z), 0..1: the CPU twin of `op2FireOpen` (below), for a
 * baked far body and for the burnt face's headgear. `d` is the bone texture's array, `extras` the float offset of its
 * extra texels, `patches` the noise (0..1; 0.5 where none is read). `mask` false reads the head as the skull face would
 * have it even on a body with the mask face (its helmet melts all the same).
 */
export function fireOpenAt(d: Float32Array, extras: number, x: number, y: number, z: number, patches = 0.5, mask = true): number {
  const head = extras + EXTRA_OPEN * 4;
  const f = d[head + 1]!;
  const bh = extras + EXTRA_BURN * 4;
  if ((f <= 0.004 && d[bh + 1]! <= 0) || d[extras + EXTRA_PARAMS * 4 + 2]! > 1) return 0;
  const at = extras + EXTRA_FIRE * 4;
  const reach = (o: number): number => Math.min(1, Math.max(0, Math.hypot(x - d[o]!, y - d[o + 1]!, z - d[o + 2]!) / FIRE_REACH));
  const one = (k: number, from: number): number => Math.min(1, Math.max(0, (k * 1.5 - from * 0.5 - patches * 0.55) * 1.6));
  let open = f > 0.004 ? one(f, d[at + 3]! > 0.5 ? reach(at) : 0.45) : 0;
  const n = Math.min(BURN_POINTS, Math.round(d[bh]!));
  for (let i = 0; i < n; i++) {
    const o = bh + (1 + i) * 4;
    const w = d[o + 3]!;
    if (w < 0.5) continue;
    if (w < BurnPointCode.speck) {
      const start = w - 1;
      if (f > start) open = Math.max(open, one(Math.min(1, (f - start) / Math.max((1 - start) * BURN_POINT_CATCH, 0.05)), Math.min(1, reach(o) / BURN_POINT_LOCAL)));
    } else {
      const r = w - 2;
      const dist = Math.hypot(x - d[o]!, y - d[o + 1]!, z - d[o + 2]!);
      open = Math.max(open, Math.min(SPECK_DEEPEST, Math.max(0, (r - dist) / Math.max(r * 0.5, 0.008) * 0.5 + 0.5 - (patches - 0.5) * 0.6)));
    }
  }
  const dx = d[bh + 2]!, dz = d[bh + 3]!;
  if (dx || dz) open *= Math.min(1, Math.max(0, 0.5 - 12 * (x * dx + z * dz + (patches - 0.5) * 0.09)));
  // The burnt face that keeps its mask does not open above the neck.
  if (mask && d[head + 2]! > 0.5) {
    const neck = d[head + 3]!;
    const t = Math.min(1, Math.max(0, (y - (neck - 0.03)) / 0.06));
    open *= 1 - t * t * (3 - 2 * t);
  }
  return open;
}
/**
 * One size for every rig. With caps the largest has 54 bones. All 1024
 * texels are used when both volume displacement and road contact are on.
 */
export const BONE_TEXTURE_SIZE = 32;
export const HISTORY_FIRST = BONE_TEXTURE_SIZE ** 2 - HISTORY_TEXELS;
export const HISTORY_HEAD = BONE_TEXTURE_SIZE ** 2 - HISTORY_HEADER;

/** Metres, in the bind pose, over which a fire walks out from where it caught: a hand to the far foot. */
export const FIRE_REACH = 1.9;

const K = WoundKind;

/** Needs `boneTexture` and `uExtraBase`, so it goes after both in either stage. */
export const WOUND_COMMON = /* glsl */ `
#define OP2_MAX_WOUNDS ${MAX_WOUNDS}
#define OP2_WOUND_BASE ${EXTRA_WOUNDS}
#define OP2_WOUND_TEXELS ${WOUND_TEXELS}
#define OP2_INFO ${EXTRA_INFO}
#define OP2_STAMP ${EXTRA_IDENTITY}
#define OP2_ROAD ${EXTRA_ROAD}
#define OP2_FIRE_HEAT ${EXTRA_FIRE + 1}
#define OP2_HOLE ${K.hole}
#define OP2_CHANNEL ${WoundRegion.channel * 8}
#define OP2_CRANIAL ${WoundRegion.cranial * 8}
#define OP2_IMPACT ${WoundRegion.impact * 8}
#define OP2_TEAR_SHIFT ${TEAR_SHIFT}
#define OP2_TEAR_STEP ${TEAR_STEP.toFixed(4)}
${Gore4.tissue ? '#define OP2_TISSUE' : ''}
#ifdef OP2_TISSUE
#define OP2_STRATA_BASE ${EXTRA_STRATA}
${Gore6.cutting ? '#if defined(OP2_TORN_SURFACES) && !defined(OP2_FAR)\n#define OP2_CUT_BANKS\n#endif' : ''}
${Gore6.wicking ? '#ifdef OP2_CUT_BANKS\n#define OP2_WICKING\n#endif' : ''}
#ifdef OP2_TORN_SURFACES
varying float vLimbBlend;
#endif
// Same fixed winding as tissueField.frame. At the centre atan(0,0) is undefined.
float op2Sector(vec3 off, vec3 axis) {
  vec3 x = normalize(cross(abs(axis.y) < 0.9 ? vec3(0, 1, 0) : vec3(1, 0, 0), axis));
  vec2 d = vec2(dot(off, x), dot(off, cross(x, axis)));
  return dot(d, d) > 1e-12 ? mod(atan(d.y, d.x) * 1.273239545 + 8.0, 8.0) : 0.0;
}
float op2SplitAt(int bits, float f) {
  int i = int(f);
  return mix(float((bits >> i) & 1), float((bits >> ((i + 1) & 7)) & 1), smoothstep(0.0, 1.0, fract(f)));
}
float op2Split(int bits, vec3 off, vec3 axis) {
  return op2SplitAt(bits, op2Sector(off, axis));
}
#endif
#define OP2_EXIT ${K.exit}
#define OP2_CRATER ${K.crater}
#define OP2_GASH ${K.gash}
#define OP2_BURN ${K.burn}
#define OP2_GRAZE ${K.graze}
#define OP2_DENT ${K.dent}
#define OP2_SEAR ${K.sear}
${RESPONSE_FRAME}
#define OP2_STAIN_RADII ${STAIN_RADII.toFixed(3)}
#define OP2_STAIN_MARGIN ${STAIN_MARGIN.toFixed(3)}
#ifdef OP2_PUNCTURE_LINING
// Narrow punctures in a limb can look past the interior mesh and
// straight onto another layer of cloth. Leave stump caps open.
float op2LimbLining(int region, float radius) {
  if (region == ${WoundRegion.trunk} || region == ${WoundRegion.all}) return 0.0;
  return 1.0 - smoothstep(0.023, 0.035, radius);
}
#endif
// Every model's bone texture is the same size, which spares each fetch an integer divide.
vec4 op2Extra(int i) {
  int t = uExtraBase + i;
  return texelFetch(boneTexture, ivec2(t & ${BONE_TEXTURE_SIZE - 1}, t >> ${Math.log2(BONE_TEXTURE_SIZE)}), 0);
}
// Blood runs down the body, so it reaches further below a wound than above it. Bind space keeps that on a corpse too,
// as a stain it had while it stood.
float op2Run(vec3 d) {
  return length(vec3(d.x, d.y < 0.0 ? d.y * 0.42 : d.y, d.z));
}
// A wetter body runs further: at full bloodiness the stain reaches three times as far below a wound.
float op2RunWet(vec3 d, float wet) {
  return length(vec3(d.x, d.y < 0.0 ? d.y * mix(0.42, 0.14, wet) : d.y, d.z));
}
// Distance from the wound's line, in metres and measured square to its axis, so that a gash follows a curved body
// when its two ends are only a chord across it. Writes how far below the entry point p lies, and the offset from
// the line. The radius narrows to nothing at the ends of a gash.
#if defined(OP2_TISSUE) && defined(OP2_TORN_SURFACES)
// A small patch near a bent joint can span both independently rotating
// segments. Measure distance along the binding as well as in the rest pose.
float op2BoundRadius(int mark, float dist) {
  float pin = op2Extra(${EXTRA_BEND} + (mark >> 2))[mark & 3];
  if (pin <= 0.0) return dist;
  float slip = max(0.0, abs(pin - vLimbBlend) - 0.03) * 0.125;
  return sqrt(dist * dist + slip * slip);
}
#endif
float op2Slot(vec3 p, vec4 t0, vec4 t1, vec3 axis, out float along, out vec3 off, out float radius) {
  vec3 d = p - t0.xyz;
  along = dot(d, axis);
  vec3 flatD = d - axis * along;
  float h2 = dot(t1.xyz, t1.xyz);
  float t = h2 > 1e-8 ? clamp(dot(flatD, t1.xyz) / h2, -1.0, 1.0) : 0.0;
  off = flatD - t1.xyz * t;
  radius = h2 > 1e-8 ? t1.w * sqrt(max(1.0 - t * t, 0.0)) + 0.0015 : t1.w;
  return length(off);
}
// The surface follows its own normal. Inside, trace the line between both surface samples.
// The cross-section contracts from the exit towards the entry. Keep the two ends local.
float op2Channel(vec3 p, vec4 t0, vec4 t1, out float along, out float radius, out float past) {
  float span = max(length(t1.xyz), 0.001);
  vec3 axis = t1.xyz / span;
  vec3 delta = p - t0.xyz;
  along = dot(delta, axis);
  radius = t1.w * mix(1.0, 0.38, clamp(along / span, 0.0, 1.0));
  past = max(max(-along, along - span) - 0.008, 0.0);
  return length(delta - along * axis);
}
// How far a point lies past either end of a slot. The ends of a slot are what keep a wound on the near side of a body.
float op2SlotEnds(float along, float front, float back) {
  return max(max(-along - front, along - back), 0.0);
}
// Where the skin can be, measured from a hit point on a capsule: gear stands well proud of the capsule, and thin parts
// lie a little inside it. It has nothing to do with how deep the wound goes, or a big exit would cut the skin on the far
// side, where the round went in.
#define OP2_SKIN_ABOVE 0.14
float op2SkinBelow(float radius) {
  return max(0.07, radius * 0.6);
}
${Gore13.solid ? FLESH_KIND : ''}
`;

/**
 * Burnt flesh shrinks (the burn look, `docs/notes/gore.md` "Fire on bodies"): as the fire burns through the skin
 * (`Character.setBurnThrough`, 0..1) the surface is pulled in along its own normal, before skinning, so the outline of a
 * burnt body changes and its limbs come out about a fifth thinner. Metres at full, by humanoid bone (`HumanoidBone`
 * order): the trunk most, the limbs by their thickness, hands, feet and head hardly (the skull and boots keep their
 * shape). Only flesh humanoids burn through, so the bone order is always the humanoid's. Plate shrinks a fifth as much.
 */
export const BURN_SHRINK: readonly number[] = [
  0.02, 0.022, 0.022, 0.012, 0.005, // hips, spine, chest, neck, head
  0.013, 0.011, 0.004, // left upper arm, forearm, hand
  0.013, 0.011, 0.004, // right
  0.018, 0.013, 0.004, // left thigh, shin, foot
  0.018, 0.013, 0.004, // right
];
/** The shrink is full by this much burn-through (the corpse's limit, `FireTuning.eatMax`). */
export const BURN_SHRINK_FULL = 0.75;

/** How far a bind-space point is pulled in, as a share of its bone's full shrink: lumpy, so the crust is not a smooth shell. */
export function burnShrinkLump(x: number, y: number, z: number): number {
  return 0.7 + 0.6 * (0.5 + 0.5 * Math.sin(x * 37 + y * 11) * Math.sin(y * 29 - z * 41 + x * 7));
}

/** How much of the shrink a burn-through gives: none to `BURN_SHRINK_FULL`. */
export function burnShrinkAmount(eaten: number): number {
  const t = Math.min(1, Math.max(0, (eaten - 0.1) / (BURN_SHRINK_FULL - 0.1)));
  return t * t * (3 - 2 * t);
}

/**
 * The same in the vertex stage of the skin and its backing. Needs `WOUND_COMMON` and three's skinning attributes. Takes
 * the vertex's metalness (plate shrinks less) and gives the offset to add to `transformed`, in bind space.
 */
export const BURN_SHRINK_VERTEX = /* glsl */ `
const float OP2_SHRINK[${BURN_SHRINK.length}] = float[${BURN_SHRINK.length}](${BURN_SHRINK.map(v => v.toFixed(4)).join(', ')});
vec3 op2BurnShrink(vec3 p, vec3 n, float plate) {
  float eaten = op2Extra(${EXTRA_FIRE + 1}).y;
  // Not while the Lance is dissolving the body (burn past 1).
  if (eaten < 0.1 || op2Extra(${EXTRA_PARAMS}).z > 1.0) return vec3(0.0);
  float d = 0.0;
  for (int k = 0; k < 4; k++) {
    int b = int(skinIndex[k] + 0.5);
    if (b < ${BURN_SHRINK.length}) d += OP2_SHRINK[b] * skinWeight[k];
  }
  float lump = 0.7 + 0.6 * (0.5 + 0.5 * sin(p.x * 37.0 + p.y * 11.0) * sin(p.y * 29.0 - p.z * 41.0 + p.x * 7.0));
  return -n * (d * lump * smoothstep(0.1, ${BURN_SHRINK_FULL.toFixed(2)}, eaten) * (1.0 - step(0.5, plate) * 0.8));
}
`;

/** Which part of the body a vertex belongs to, as a WoundRegion bit, from its heaviest bone. */
export const WOUND_REGION = /* glsl */ `
attribute float aEdge;
float op2DominantBone() {
  float bone = skinIndex.x, weight = skinWeight.x;
  if (skinWeight.y > weight) { bone = skinIndex.y; weight = skinWeight.y; }
  if (skinWeight.z > weight) { bone = skinIndex.z; weight = skinWeight.z; }
  if (skinWeight.w > weight) { bone = skinIndex.w; }
  return bone;
}
int op2Region() {
  #if defined(OP2_TISSUE) && defined(OP2_TORN_SURFACES)
  vLimbBlend = dot(skinIndex, skinWeight);
  #endif
  float bone = op2DominantBone();
  // The rig's order: trunk and head, left arm, right arm, left leg, right leg, then stump caps, which go anywhere.
  return bone < 4.5 ? 1 : bone < 7.5 ? 2 : bone < 10.5 ? 4 : bone < 13.5 ? 8 : bone < 16.5 ? 16 : 31;
}
`;

/**
 * Sinks the surface round heavy wounds and bends the normal to match, before skinning. Also works out whether a wound
 * is anywhere near this vertex, which saves almost all of the skin from looking at the wound list per pixel.
 * Expects `vec3 op2Push`, `vec3 op2Tilt` and `float op2Near`, and fills them.
 */
export const WOUND_VERTEX_LOOP = /* glsl */ `
{
  int op2Count = int(op2Extra(OP2_INFO).x);
  float op2Wet = op2Extra(${EXTRA_PARAMS}).x;
  int op2Bit = op2Region();
  ${RESPONSE_VERTEX_BEGIN}
  float tornSink = 0.0;
  ${Gore6.cutting ? 'float crease = 0.0; vec3 creasePush = vec3(0.0), creaseTilt = vec3(0.0);' : ''}
  for (int i = 0; i < OP2_MAX_WOUNDS; i++) {
    if (i >= op2Count) break;
    int base = OP2_WOUND_BASE + i * OP2_WOUND_TEXELS;
    vec4 t0 = op2Extra(base);
    float reach = t0.w + aEdge * 0.01 - op2RunWet(transformed - t0.xyz, op2Wet);
    if (reach <= 0.0) continue;
    op2Near = max(op2Near, reach);
    vec4 t2 = op2Extra(base + 2);
    int code = int(t2.w);
    if (((code >> 3) & op2Bit) == 0) continue;
    int kind = code & 7;
    float depth = length(t2.xyz);
    vec3 axis = t2.xyz / max(depth, 1e-4);
    vec4 t1 = op2Extra(base + 1);
    float along, radius;
    vec3 off;
    if ((code & OP2_CHANNEL) != 0) t1.xyz = vec3(0.0);
    float dist = op2Slot(transformed, t0, t1, axis, along, off, radius);
    float past = op2SlotEnds(along, OP2_SKIN_ABOVE, op2SkinBelow(t1.w));
    ${RESPONSE_VERTEX_FIND}
    ${Gore13.solid ? '// The solid lip stands on the surface as it is (gore 13): nothing sinks under it.\n    if (op2IsFlesh(code, t1.w + float(code >> OP2_TEAR_SHIFT) * OP2_TEAR_STEP)) continue;' : ''}
    if (kind == OP2_CRATER || kind == OP2_DENT || kind == OP2_EXIT) {
      // Wider than the hole, so the surface is already falling away where the tear begins.
      float span = t1.w * ((code & OP2_CRANIAL) != 0 ? 1.44 : 1.7);
      float k = clamp(1.0 - dist / span, 0.0, 1.0) * step(past, 0.001);
      float s = k * k * (3.0 - 2.0 * k);
      // An exit wound bursts outward.
      float sink = (kind == OP2_EXIT ? -0.28 : 1.0) * min(depth, t1.w * 1.4);
      if ((code >> OP2_TEAR_SHIFT) > 0) {
        // The fitted lining owns the recess. Repeated craters on the same patch cannot
        // add up to a displacement through the opposite side of a limb.
        if (dot(normal, axis) >= -0.1 || abs(along) > 0.035) continue;
        sink = min(sink, 0.009);
        float next = max(tornSink, sink * s);
        op2Push += axis * (next - tornSink);
        tornSink = next;
      } else if ((code & OP2_CRANIAL) != 0 && kind != OP2_DENT) {
        // A skewed lip fixed in bind space. Keep stacked hits from pulling the face through the skull.
        vec3 rim = off / max(dist, 0.001);
        float skew = dot(rim, vec3(0.66, -0.52, 0.54));
        sink *= (kind == OP2_EXIT ? 1.38 : 0.70) * (1.0 + 0.55 * skew);
        op2Push += (axis - 0.32 * rim) * (sink * s);
        op2Push *= min(1.0, 0.042 / max(length(op2Push), 0.001));
      } else {
        op2Push += axis * (sink * s);
      }
      op2Tilt += (off / max(dist, 1e-4)) * (6.0 * k * (1.0 - k) * sink / span);
    } else if (kind == OP2_GASH) {
      // A blade's slash creases inward along the tapered slot with a subtle parted ridge on the outer lips.
      float span = max(radius * 2.4, 0.032);
      float k = clamp(1.0 - dist / span, 0.0, 1.0) * step(past, 0.001);
      float s = k * k * (3.0 - 2.0 * k);
      float sink = min(depth * 0.42, radius * 1.15);
      ${Gore6.cutting ? `// Colocated strokes share the narrow lip. A stronger crease
      // supersedes the previous one instead of pulling the mesh through
      // the rigid interior. Preserve scripted and untagged deformations.
      if (s > 0.0 && int(op2Extra(${EXTRA_IDENTITY} + i).z) == ${Family.edge}) {
        float fold = min(0.009, 0.43 * sink);
        if (s * fold > crease && dot(normal, axis) < -0.04) {
          crease = s * fold;
          creasePush = axis * crease;
          creaseTilt = (off / max(dist, 1e-4)) * (6.0 * k * (1.0 - k) * fold / span);
        }
        continue;
      }` : ''}
      op2Push += axis * (sink * s);
      op2Tilt += (off / max(dist, 1e-4)) * (6.0 * k * (1.0 - k) * sink / span);
    }
  }
  ${Gore6.cutting ? 'op2Push += creasePush; op2Tilt += creaseTilt;' : ''}
  #ifdef OP2_RESPONSE
  op2Push += forcePush;
  #endif
}
`;

/** Each humanoid bone's region as an index into `WEAR_REGIONS`, in the rig's bone order. */
export const REGION_OF: number[] = (() => {
  const rig = humanoidRig('wear');
  const count = Object.keys(HumanoidBone).length;
  return rig.bones.slice(0, count).map(b => WEAR_REGIONS.indexOf(b.region));
})();

/**
 * Wear, for the vertex stage of a skinned humanoid: what the skin shader needs to tear a region's skin by how much of its
 * pool is spent. Needs `WOUND_COMMON` and three's skinning attributes. Fills `vWear`:
 *   x  how worn this vertex is, 0..1: the most worn region that has a real hold on it, so the wear reaches a little
 *      across a joint onto the body the limb will leave;
 *   y  how near it is to the joint that region comes off at (its parent's side), times how nearly spent the region is:
 *      the skin goes there last and all the way round, so a limb comes off where it was worn through;
 *   z  the share of that wear a blade did; w the share a blast did. The rest is rounds and blows.
 * Stump caps and everything on a rig that is not a humanoid's read no wear.
 */
export const WEAR_VERTEX = /* glsl */ `
#define OP2_WEAR ${EXTRA_WEAR}
const int OP2_REGION_OF[${REGION_OF.length}] = int[${REGION_OF.length}](${REGION_OF.join(', ')});
vec4 op2Wear() {
  if (op2Extra(OP2_INFO).w <= 0.0) return vec4(0.0);
  float amount = 0.0, kind = 0.0, own = -1.0;
  int region = -1;
  for (int k = 0; k < 4; k++) {
    int b = int(skinIndex[k] + 0.5);
    if (b >= ${REGION_OF.length} || skinWeight[k] <= 0.0) continue;
    int r = OP2_REGION_OF[b];
    float v = op2Extra(OP2_WEAR + (r >> 2))[r & 3];
    float kd = floor(v * 0.5);
    if (kd == ${WearKind.burn}.0) continue;
    float a = (v - kd * 2.0) * smoothstep(0.04, 0.3, skinWeight[k]);
    if (a > amount) { amount = a; kind = kd; own = skinIndex[k]; region = r; }
  }
  if (amount <= 0.0) return vec4(0.0);
  // The weight of bones nearer the trunk that belong to some other region: high only across the joint this one hangs by.
  float parent = 0.0;
  for (int k = 0; k < 4; k++) {
    int b = int(skinIndex[k] + 0.5);
    if (b < ${REGION_OF.length} && skinIndex[k] < own - 0.5 && OP2_REGION_OF[b] != region) parent += skinWeight[k];
  }
  float joint = smoothstep(0.08, 0.42, parent) * smoothstep(0.5, 1.0, amount);
  return vec4(amount, joint, float(kind == ${WearKind.cut}.0), float(kind == ${WearKind.strip}.0));
}
`;

/**
 * The skin is open here (gore overhaul 2, stage 1): one value, read the same way by the skin (which stops there), by
 * what is under it (which shows there, less the layers the opening took) and by the far wall (which is cut there too).
 * Two drivers feed it. Bullets: the openings in the body's list (open.ts; `Character.stripLimb`, `boreThrough`,
 * `openPatch`). Fire: one number (`Character.setBurnOpen`) that opens the skin in holes spreading from where the fire
 * caught (`op2FireOpen`, below).
 *
 * The value is how open, 0 to 1: under `OP2_OPEN_SKIN` the skin is still there (and is painted bruised, then raw, as it
 * nears the edge); past it the skin is gone; past `OP2_OPEN_MUSCLE` the muscle too; past `OP2_OPEN_BONE` everything.
 * An opening ramps from its edge in to its own depth, so a deep one is a funnel.
 *
 * Needs `WOUND_COMMON`. Every edge here is ragged by the direction from the opening's own line, never by a noise read
 * at the pixel: skin, flesh and far wall are at different places, and must still agree where the edge is.
 */
export const OPEN_COMMON = /* glsl */ `
${Gore6.islands ? ISLAND_COMMON : ''}
${Gore6.history ? historyGLSL(HISTORY_HEAD, EXTRA_DRAW) : ''}
${CRANIAL_PROFILE}
#define OP2_OPEN ${EXTRA_OPEN}
#define OP2_MAX_OPENS ${MAX_OPENS}
#define OP2_OPEN_SKIN ${OpenDepth.skin.toFixed(2)}
#define OP2_OPEN_MUSCLE ${OpenDepth.muscle.toFixed(2)}
#define OP2_OPEN_BONE ${OpenDepth.bone.toFixed(2)}
// Metres outside an opening's edge that its bruise and raw rim reach.
#define OP2_OPEN_RIM 0.02
#ifndef OP2_FIRE_REACH
#define OP2_FIRE_REACH ${FIRE_REACH.toFixed(2)}
#endif
// A wobble by direction: what makes an edge ragged. About -1 to 1.
float op2Lobe(vec3 n, float ph) {
  return sin(n.x * 4.0 + ph) * 0.4 + sin(n.y * 5.0 + ph * 1.7) * 0.3 + sin(n.z * 7.0 + ph * 2.3) * 0.25 + sin((n.x - n.z) * 11.0 - ph) * 0.2;
}
// The angle round an axis, radians, of a direction square to it: where on a torn edge a point is.
float op2Round(vec3 rn, vec3 ax) {
  vec3 b1 = normalize(cross(ax, abs(ax.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  return atan(dot(rn, cross(ax, b1)), dot(rn, b1));
}
// One set of teeth round a torn edge, at x = the angle times how many there are: each tooth its own length (0 to 1, by
// a hash of which tooth it is, counted round so the last meets the first), sharp by \`sharp\`.
float op2Tooth(float x, float count, float sharp, float seed) {
  float cell = mod(floor((x + 1.5708) / 6.2832), count);
  float amp = fract(sin(cell * 12.9898 + seed * 78.233) * 43758.5453);
  return pow(0.5 + 0.5 * sin(x), sharp) * amp;
}
// A torn edge, by the angle round an opening: 0 on the line of the tear, up to about 1 at the tip of a tongue of torn
// skin, with thin strands, all of different lengths, on a jagged line (the owner's review of stage 1: the old wounds'
// flaps and strands, not a tidy outline). Whole numbers of each round, so it closes on itself.
float op2Tear(float a, float ph) {
  float tongue = op2Tooth(a * 5.0 + ph, 5.0, 4.0, ph);
  float flap = op2Tooth(a * 7.0 - ph * 1.3, 7.0, 8.0, ph + 1.0) * 0.85;
  float strand = op2Tooth(a * 12.0 + ph * 2.7, 12.0, 14.0, ph + 2.0);
  float jag = (sin(a * 29.0 + ph * 0.7) + sin(a * 47.0 - ph * 1.9)) * 0.06;
  return max(max(tongue, flap), strand * strand * 1.15) + jag;
}
// Metres inside one opening's ragged edge at bind-space p (negative outside it), from its three texels. \`flesh\` 1 for
// muscle: it tears on its own line, and in a stripped band hangs on in strands past where the skin stops. Writes the
// offset of p from the opening's line.
float op2OpenInside(vec3 p, vec4 t0, vec4 t1, vec4 t2, float flesh, out vec3 radial) {
  vec3 d = p - t0.xyz;
  float hl = length(t1.xyz);
  vec3 ax = hl > 1e-4 ? t1.xyz / hl : vec3(0.0, 1.0, 0.0);
  float along = hl > 1e-4 ? dot(d, ax) : 0.0;
  int shape = int(t2.w) >> 5;
${Gore6.islands ? `  if (shape == ${OpenShape.island}) return op2Island(d, t1, t2, radial);` : ''}
  float ragged = fract(t2.w);
  float ph = dot(t0.xyz, vec3(37.1, 91.7, 53.3));
  if (shape == ${OpenShape.band}) {
    radial = d - ax * along;
    float rl = length(radial);
    vec3 rn = radial / max(rl, 1e-4);
    float a = op2Round(rn, ax);
    // Each end has its own outline: a wander, then tongues of skin and strands of meat hanging into the band.
    float end = hl + op2Lobe(rn, ph + sign(along) * 2.0) * ragged * 0.02;
    end -= op2Tear(a, ph + sign(along) * 3.1 + flesh * 1.7) * ragged * mix(0.024, 0.04, flesh);
    // Sideways it takes the limb and what stands proud of it, and no more: the other leg is not in it.
    return min(end - abs(along), t1.w * ${BAND_SIDE.toFixed(1)} - rl);
  }
  if (shape == ${OpenShape.section}) {
    radial = d - ax * along;
    float depth = op2FractureHeight(d, ax, t1.w, hl, ragged / 0.99);
    return min(along - depth, t1.w - length(d));
  }
  float t = clamp(along, -hl, hl);
  radial = d - ax * t;
  if (shape == ${OpenShape.channel}) {
    float flare = 1.0 + 0.22 * t / max(hl, 1e-4);
    float rl = length(radial);
    float a = rl > 1e-5 ? op2Round(radial, ax) : 0.0;
    return t1.w * (flare + 0.07 * sin(a * 5.0 + ph) + 0.04 * sin(a * 11.0 + t * 51.0)) - rl;
  }
  float rl = length(radial);
  vec3 rn = radial / max(rl, 1e-4);
  // Torn in: tongues of skin reach in over the hole, a third of its radius and more.
  float r = t1.w * (1.0 + op2Lobe(rn, ph) * ragged * 0.3 - op2Tear(op2Round(rn, ax), ph + flesh * 1.7) * ragged * mix(0.3, 0.42, flesh));
  // A bore is a little wider where the round came out.
  if (shape == ${OpenShape.bore}) r *= 1.0 + 0.3 * t / max(hl, 1e-4);
  return r - rl;
}
// Metres over which an opening ramps from its edge to its own depth. A band's is longer: it is the length of the
// taper its flesh comes down to the bone in.
float op2OpenFeather(vec4 t1, vec4 t2) {
  if ((int(t2.w) >> 5) >= ${OpenShape.channel}) return 0.011;
  return (int(t2.w) >> 5) == ${OpenShape.band} ? clamp(t1.w * 0.95, 0.035, 0.07) : clamp(t1.w * 0.45, 0.012, 0.04);
}
// How open, 0 to 1, a point that far inside an opening is.
float op2OpenDepth(float inside, vec4 t1, vec4 t2) {
  float edge = min(t2.x, OP2_OPEN_SKIN);
  // A depth over 1 (a scripted tunnel's) only steepens the wall: what comes back is never over 1.
  return inside >= 0.0 ? min(1.0, edge + (t2.x - edge) * clamp(inside / op2OpenFeather(t1, t2), 0.0, 1.0)) : edge * clamp(1.0 + inside / OP2_OPEN_RIM, 0.0, 1.0);
}
// Distance to a section independent of any overlapping entry or exit.
// Only the outer skin uses this to carry a wider blood film.
float op2SectionEdge = -1.0;
// The deepest opening in the list at bind-space p: x how open, y how charred what it bares is, z metres inside the
// nearest edge, w 1 in a band or 2 in a cranial cut. \`region\` is the WoundRegion bit of whatever p belongs to. Writes \`under\`: metres inside
// the outline of the nearest opening as seen down its own line, however deep p lies along it. That is what says a
// lung is in view through a hole in the chest, when the hole itself stops at the ribs.
vec4 op2Opens(vec3 p, int region, float flesh, out float under) {
  vec4 best = vec4(0.0, 0.0, -1.0, 0.0);
  under = -1.0;
  int n = int(op2Extra(OP2_OPEN).x);
  for (int i = 0; i < OP2_MAX_OPENS; i++) {
    if (i >= n) break;
    int base = OP2_OPEN + ${OPEN_HEAD_TEXELS} + i * ${OPEN_TEXELS};
    vec4 t0 = op2Extra(base);
    vec3 d = p - t0.xyz;
    if (dot(d, d) > t0.w * t0.w) continue;
    vec4 t2 = op2Extra(base + 2);
    if ((int(t2.w) & region & 31) == 0) continue;
    ${Gore13.solid ? `// Patches, bands and bores have solid edges (op2FleshEdge), and are cut there.
    if ((int(t2.w) >> 5) <= ${OpenShape.bore}) continue;` : ''}
    vec4 t1 = op2Extra(base + 1);
    vec3 radial;
    float inside = op2OpenInside(p, t0, t1, t2, flesh, radial);
    float o = op2OpenDepth(inside, t1, t2);
${Gore6.loops ? '    t2.z = max(0.0, t2.z);' : ''}
    int shape = int(t2.w) >> 5;
    if (shape == ${OpenShape.section}) op2SectionEdge = max(op2SectionEdge, inside);
    // z is the nearest edge whichever opening is deepest, so what is drawn round an edge (a rim, a soak of blood)
    // reaches out past where the opening has any depth; y is the char of the deepest, or of the nearest short of one.
    // Beside a band (what bounds it there is how far it reaches sideways) there is no torn edge.
    float edge = shape == ${OpenShape.band} && ${BAND_SIDE.toFixed(1)} * t1.w - length(radial) <= inside + 1e-4 ? -1.0 : inside;
    if (o > best.x || (o == best.x && o > 0.84 && shape >= ${OpenShape.channel})) {
      best = vec4(o, t2.z, max(edge, best.z), ${Gore6.islands ? `shape == ${OpenShape.island} ? 3.0 : ` : ''}shape >= ${OpenShape.channel} ? 2.0 : float(shape == ${OpenShape.band}));
    } else {
      if (best.x <= 0.0 && edge > best.z) best.y = t2.z;
      best.z = max(best.z, edge);
    }
    if (shape == ${OpenShape.band} || shape >= ${OpenShape.channel}) under = max(under, inside + 0.018);
    else {
      float hl = length(t1.xyz);
      vec3 ax = t1.xyz / max(hl, 1e-4);
      float along = dot(d, ax);
      // A patch is open on its near side only; a bore at both ends.
      if (shape == ${OpenShape.bore} || along > -hl - t1.w) under = max(under, t1.w * 0.92 - length(d - ax * along));
    }
  }
${Gore6.history ? '  op2PastCuts(p, region, best, under);' : ''}
  return best;
}
// How near any opening's reach a vertex is, in metres (positive: within it), so most of a body skips the list per
// pixel. \`margin\` is the longest edge at the vertex. Fire's opening is everywhere at once.
float op2OpenNear(vec3 p, float margin) {
  vec4 head = op2Extra(OP2_OPEN);
  float near = head.y > 0.004 || op2Extra(${EXTRA_BURN}).y > 0.0 ? 1.0 : -1.0;
  int n = int(head.x);
  for (int i = 0; i < OP2_MAX_OPENS; i++) {
    if (i >= n) break;
    vec4 t0 = op2Extra(OP2_OPEN + ${OPEN_HEAD_TEXELS} + i * ${OPEN_TEXELS});
    near = max(near, t0.w + margin - length(p - t0.xyz));
  }
${Gore6.history ? '  near = max(near, op2PastNear(p, margin));' : ''}
  return near;
}
${Gore13.solid ? FLESH_FIELD : ''}
// Whether plate (metal in the skin: a Trooper's goggles and respirator) at p holds out against fire's opening, 1, or
// burns away with the face, 0 (stage 3a): above the neck, on a body with the skull face, the face's gear goes with the
// balaclava so the skull shows; everywhere else, and on the mask face, plate stays, sooted.
float op2FirePlate(vec3 p) {
  ${DevFlags.burnAway ? `vec4 head = op2Extra(OP2_OPEN);
  return head.z < 0.5 && p.y > head.w + ${HEAD_GEAR_ABOVE_NECK.toFixed(2)} ? 0.0 : 1.0;` : 'return 1.0;'}
}
// Fire's driver: how open the skin has burnt at p, 0 to 1, from how far the fire has opened the body
// (Character.setBurnOpen) and how far p is from where it caught (setBurnOrigin). \`patches\` is a noise, 0 to 1, that
// breaks it into holes. At 0.3 there are holes where it caught; at 0.6 most of the skin there has gone and half of it
// at the far end of the body; at 1 all of it.
// The burnt face that keeps its mask (open.ts, \`BurntFace\`, head texel z) does not open above the neck (head texel w).
// Stage 3a: the fire eats in from every place it caught (the burn points, \`EXTRA_BURN\`), each on its own clock, and
// round each white phosphorus speck a hole of the speck's own size. The CPU twin is \`fireOpenAt\`.
float op2FireOpen(vec3 p, float patches) {
  vec4 head = op2Extra(OP2_OPEN);
  vec4 bh = op2Extra(${EXTRA_BURN});
  float f = head.y;
  if ((f <= 0.004 && bh.y <= 0.0) || op2Extra(${EXTRA_PARAMS}).z > 1.0) return 0.0;
  vec4 at = op2Extra(${EXTRA_FIRE});
  float from = at.w > 0.5 ? clamp(distance(p, at.xyz) / OP2_FIRE_REACH, 0.0, 1.0) : 0.45;
  float open = f > 0.004 ? clamp((f * 1.5 - from * 0.5 - patches * 0.55) * 1.6, 0.0, 1.0) : 0.0;
  int n = int(bh.x + 0.5);
  for (int i = 0; i < ${BURN_POINTS}; i++) {
    if (i >= n) break;
    vec4 q = op2Extra(${EXTRA_BURN + 1} + i);
    if (q.w < 0.5) continue;
    float dist = distance(p, q.xyz);
    if (q.w < ${BurnPointCode.speck}.0) {
      float start = q.w - 1.0;
      if (f > start) open = max(open, clamp((min(1.0, (f - start) / max((1.0 - start) * ${BURN_POINT_CATCH.toFixed(2)}, 0.05)) * 1.5 - clamp(dist / (OP2_FIRE_REACH * ${BURN_POINT_LOCAL.toFixed(2)}), 0.0, 1.0) * 0.5 - patches * 0.55) * 1.6, 0.0, 1.0));
    } else {
      float r = q.w - 2.0;
      open = max(open, min(${SPECK_DEEPEST.toFixed(2)}, max(0.0, (r - dist) / max(r * 0.5, 0.008) * 0.5 + 0.5 - (patches - 0.5) * 0.6)));
    }
  }
  if (dot(bh.zw,bh.zw) > 0.25) open *= clamp(0.5 - 12.0 * (dot(p.xz,bh.zw) + (patches - 0.5) * 0.09),0.0,1.0);
  return head.z > 0.5 ? open * (1.0 - smoothstep(head.w - 0.03, head.w + 0.03, p.y)) : open;
}
`;

/**
 * The holes fire burns in the skin, as a noise: 0 to 1, by place alone, so the skin and what is under it break up in
 * the same patches. Fragment stage; needs `tDetail`.
 */
export const OPEN_PATCHES = /* glsl */ `
float op2Patches(vec3 p) {
  return clamp((texture2D(tDetail, p.xy * 0.31 + p.z * 0.23 + 0.11).a * 0.75 + texture2D(tDetail, p.zy * 1.3 + p.x * 0.9 + 0.4).a * 0.25 - 0.5) * 3.0 + 0.5, 0.0, 1.0);
}
`;

/**
 * The skin at the ends of a stripped band is drawn in to the flesh under it, before skinning: torn skin lies on the
 * meat, it does not stand off it like a sleeve. Vertex stage; needs `OPEN_COMMON`. `plate` is the vertex's metalness
 * (plate moves a third as much). Far off (`far` 1) nothing is cut away, so the whole band is drawn in to the bone and
 * the limb is thin there at any distance.
 */
export const OPEN_PINCH_VERTEX = /* glsl */ `
// What is left of the skin round the holes a fire has burnt in it lies on the shrunken body under it (which has drawn
// in by about that much: interior.ts), and does not hang off it: up to this many metres in along the normal.
vec3 op2FireCling(vec3 p, vec3 n, float plate) {
  return -n * (0.014 * smoothstep(0.08, 0.5, op2FireOpen(p, 0.5)) * (1.0 - step(0.5, plate) * 0.7));
}
vec3 op2SkinPinch(vec3 p, int region, float plate, float far) {
  vec3 push = vec3(0.0);
  int n = int(op2Extra(OP2_OPEN).x);
  float give = 1.0 - step(0.5, plate) * 0.67;
  for (int i = 0; i < OP2_MAX_OPENS; i++) {
    if (i >= n) break;
    int base = OP2_OPEN + ${OPEN_HEAD_TEXELS} + i * ${OPEN_TEXELS};
    vec4 t0 = op2Extra(base);
    vec3 d = p - t0.xyz;
    if (dot(d, d) > t0.w * t0.w) continue;
    vec4 t2 = op2Extra(base + 2);
    int code = int(t2.w);
    if ((code & region & 31) == 0) continue;
    vec4 t1 = op2Extra(base + 1);
    if ((code >> 5) >= ${OpenShape.channel}) {
      // Far skin has no interior. Fold onto the same broken surface as bakeSkin.
      if (far > 0.5 && (code >> 5) == ${OpenShape.section} && dot(d, d) < t1.w * t1.w) {
        vec3 axis = normalize(t1.xyz);
        float floorAt = op2FractureHeight(d, axis, t1.w, length(t1.xyz), fract(t2.w) / 0.99);
        push -= axis * max(dot(d + push, axis) - floorAt, 0.0);
      }
      continue;
    }
    ${Gore13.solid ? 'if (far < 0.5) continue;' : ''}
    vec3 radial;
    float inside = op2OpenInside(p, t0, t1, t2, 0.0, radial);
    float rl = length(radial);
    if ((code >> 5) == ${OpenShape.band}) {
      float k = smoothstep(-0.07, 0.0, inside) * 0.85 * give;
      // Torn skin curls in on to the meat: what is left inside the edge (its tongues and strands) lies in further.
      float to = t1.w * mix(mix(1.04, 0.9, smoothstep(-0.01, 0.03, inside)), 0.42, far * smoothstep(0.0, op2OpenFeather(t1, t2) * 0.6, inside));
      push -= radial / max(rl, 1e-4) * (max(rl - to, 0.0) * k);
      // And hangs into the gap, pulled out over it: flaps.
      float flap = smoothstep(-0.006, 0.025, inside) * give * (1.0 - far);
      push -= t1.xyz / max(length(t1.xyz), 1e-4) * (sign(dot(d, t1.xyz)) * 0.014 * flap);
      push.y -= 0.014 * flap;
    } else if (t2.x > OP2_OPEN_SKIN) {
      // A patch or a bore: the skin round it is torn in and falls away into it, deepest at the edge, as the old crater
      // sank the skin (its flaps). In along the patch's line; at a bore's way in along the shot, and where it came out
      // a little outwards, the same way. Nothing where no hole is cut (far off).
      float hl = length(t1.xyz);
      vec3 ax = t1.xyz / max(hl, 1e-4);
      float flare = (code >> 5) == ${OpenShape.bore} && dot(d, ax) > 0.0 ? 0.35 : 1.0;
      float k = smoothstep(-0.04, 0.012, inside);
      push += ax * (min(t1.w * 0.55, 0.035) * k * k * flare * give * (1.0 - far));
      // What is left inside the edge (tongues, flaps) hangs.
      push.y -= 0.012 * smoothstep(-0.008, 0.02, inside) * give * (1.0 - far);
    }
  }
  return push;
}
`;

/**
 * Temporary cavitation, for the vertex stage of the skin and its backing (gore/cavitation.ts). Needs `WOUND_COMMON`. Gives
 * the bind-space push for a vertex at `p` with normal `nrm`: a bump along the normal round the entry, and everything round
 * the round's path pushed away from it out to its girth (the balloon), the far side swelling less and nothing past the
 * path's reach. Adds the bump's slope to `tilt` (bind space, as the wound loop's tilt, held to `maxTilt`), so the light
 * shows it. Plate baked into the skin moves with it, so nothing tears (`plate` is kept in the signature, unused). A body
 * with no pulse pays one texel read per slot.
 */
export const CAVITY_VERTEX = /* glsl */ `
#define OP2_CAV ${EXTRA_CAV}
#ifdef OP2_TISSUE
vec3 op2Disk(int base, float ring, float f, int broken) {
  int i = int(f);
  vec3 a = op2Extra(base + 1 + i).xyz;
  vec3 b = op2Extra(base + 1 + ((i + 1) & 7)).xyz;
  // A parted edge follows the rim. The unsupported centre no longer
  // drags the remaining material back through the opening.
  if ((broken & 255) != 0) ring = mix(ring, 1.0, op2SplitAt(broken, f) * smoothstep(0.0, 0.30, ring));
  return mix(op2Extra(base).xyz, mix(a, b, fract(f)), ring);
}
${bulk ? volumeVertex(EXTRA_VOLUME) : ''}
vec3 op2Tissue(vec3 p, vec3 nrm, float plate, inout vec3 tilt) {
  ${bulk ? 'vec3 carried = vec3(0.0);' : ''}
  vec3 push = vec3(0.0), slope = vec3(0.0);
  float total = 0.0;
  for (int j = 0; j < ${TISSUE_PATCHES}; j++) {
    int base = ${EXTRA_ALL} + j * ${TISSUE_TEXELS};
    vec4 root = op2Extra(base);
    ${bulk ? 'if (j == 0 && root.w != 0.0) carried = op2Volume(p, nrm, plate, tilt);' : ''}
    if (root.w <= 0.0) ${Gore5.tissue ? 'break' : 'continue'};
    vec3 d = (p - root.xyz) / root.w;
    if (dot(d,d) >= 2.0) continue;
    vec4 normalAndLinks = op2Extra(base + 1);
    vec3 axis = normalAndLinks.xyz;
    float depth = dot(d, axis);
    vec3 off = d - axis * depth;
    float r = length(off);
    if (depth < -0.56 || depth >= 1.0 || r >= 1.0) continue;
    float f = op2Sector(off, axis);
    float ring = min(r / 0.54, 1.0);
    int broken = int(normalAndLinks.w);
    vec3 skin = op2Disk(base + 2, ring, f, broken);
    vec3 under = op2Disk(base + 11, ring, f, broken >> 8);
    float fall = (1.0 - smoothstep(0.54, 1.0, r)) * (1.0 - smoothstep(0.55, 1.0, depth))
      * smoothstep(-0.56, -0.12, depth) * (1.0 - 0.7 * plate);
    vec3 move = mix(skin, under, clamp(depth / 0.55, 0.0, 1.0)) * fall;
    // A sleeping neighbour must not dilute the leading compression.
    // Blend by motion amplitude when several patches cover this vertex.
    ${Gore5.tissue ? `float weight = length(move);
    push += move * weight;
    slope -= off * (dot(move, axis) * 3.6 * weight / root.w);
    total += weight;` : `push += move;
    slope -= off * (dot(move, axis) * 3.6 / root.w);
    total += fall;`}
  }
  // Each side samples its own moving layer at the shared seam. Blend
  // overlapping support so the common strip does not move twice as far.
  float share = 1.0 / max(${Gore5.tissue ? '1e-6' : '1.0'}, total);
  tilt += slope * share;
  push *= share;
  ${bulk ? `push += carried;
  return push * min(1.0, 0.030 / max(length(push), 1e-6));` :
  'return push * min(1.0, 0.027 / max(length(push), 1e-6));'}
}
#endif
${Gore4.contact && DevFlags.compression ? '#define OP2_PRESS' : ''}
#ifdef OP2_PRESS
float op2Strain = 0.0;
#endif
// Two parts. The bump: the skin round where the round went in stands out along its normal (toward the shooter), and its
// slope catches the light. The balloon: everything round the round's path is pushed straight away from the path, as the
// cavity pushes the flesh away on every side, so the part struck widens and its outline grows on both sides, seen from
// the shooter's own eye too. The balloon is one smooth field in space (no normals in it), so skin, cloth and baked plate
// move as one sheet and nothing tears; its peak is held under the girth so the skin never folds over itself. On a body
// shot it fades out round the base of the neck (third texel's y and z, a smooth fade in space so the shoulders do not
// stand up in fins beside it): the head keeps still, as a helmet on it does. Plate moves.
// Mirrored in TypeScript by cavityPush (gore/cavitation.ts), which the tests run.
vec3 op2Cavity(vec3 p, vec3 nrm, float plate, inout vec3 tilt) {
  vec3 push = vec3(0.0);
  #ifdef OP2_PRESS
  vec3 fold = vec3(0.0), foldSlope = vec3(0.0);
  float weight = 0.0;
  #endif
  for (int i = 0; i < ${CAV_PULSES}; i++) {
    vec4 t0 = op2Extra(OP2_CAV + i * ${CAV_TEXELS});
    #ifdef OP2_PRESS_INSIDE
    if (t0.w >= 0.0) continue;
    #else
    if (t0.w == 0.0) continue;
    #endif
    vec4 t1 = op2Extra(OP2_CAV + i * ${CAV_TEXELS} + 1);
    vec4 t2 = op2Extra(OP2_CAV + i * ${CAV_TEXELS} + 2);
    float girth = max(t2.x, t1.w);
    float reach = max(length(t1.xyz), 1e-4);
    vec3 axis = t1.xyz / reach;
    vec3 d = p - t0.xyz;
    float along = dot(d, axis);
    vec3 off = d - axis * along;
    float rr = dot(off, off);
    // Fade through the neck for either part of the movement.
    float moves = t2.z > 0.0 ? 1.0 - smoothstep(t2.y - t2.z, t2.y + t2.z, p.y)
      : t2.z < 0.0 ? smoothstep(t2.y + t2.z, t2.y - t2.z, p.y) : 1.0;
    // The Pasted wave follows the trunk through its pose. An arm crossing the
    // chest stays still, with a continuous transition at the shoulder seam.
    if (t2.y == -1.0 && t2.z == 0.0) moves = dot(skinWeight, 1.0 - step(vec4(${HumanoidBone.neck}.0), skinIndex));
    #ifdef OP2_PRESS
    if (t2.w < 0.0 && t0.w < 0.0) {
      // A shallow local cup, with material pulled inward and lifted at
      // the shoulder. Shared bind coordinates keep the back face attached.
      float radius = -t2.w;
      float u = rr / (radius * radius);
      float side = abs(along) / radius;
      if (u >= 4.0 || side >= 1.1) continue;
      float field = -t0.w * moves * exp(-1.25 * u) * (1.0 - smoothstep(3.0, 4.0, u)) * (1.0 - smoothstep(0.24, 1.1, side));
      float load = field / radius;
      // Overlapping cups share a displacement budget. Separate centres
      // retain their own depth and clock, even in a burst.
      float w = load * load;
      fold += (axis * ((1.0 - 1.6 * u) * field) - off * (1.17 * load)) * w;
      foldSlope -= off * (2.0 * load * (2.85 - 2.0 * u) / radius) * w;
      op2Strain += load * 2.7 * w;
      weight += w;
      continue;
    }
    #endif
    #ifndef OP2_PRESS_INSIDE
    float w2 = t1.w * t1.w;
    float g2 = girth * girth;
    float r2 = rr / w2;
    float s2 = rr / g2;
    if ((r2 > 9.0 && s2 > ${CavitationTuning.girthCut.toFixed(3)}) || along > reach) continue;
    float deep = (1.0 - smoothstep(reach * 0.75, reach, along)) * mix(1.0, ${CavitationTuning.exitShare.toFixed(3)}, clamp(along / reach, 0.0, 1.0));
    // The bump, along the normal, kept low enough for its width that it never makes a spike.
    float h = moves * clamp(t0.w * ${CavitationTuning.bump.toFixed(3)}, -${CavitationTuning.bumpCap.toFixed(3)} * t1.w, ${CavitationTuning.bumpCap.toFixed(3)} * t1.w)
      * smoothstep(-t1.w, 0.0, along) * deep * exp(-r2);
    push += nrm * h;
    vec3 slope = off * (2.0 * h / w2);
    tilt += slope * min(1.0, ${CavitationTuning.maxTilt.toFixed(3)} / max(length(slope), 1e-5));
    // The balloon: off * k * exp(-s2) peaks at girth / sqrt(2) from the path, where it moves the skin by amp.
    float amp = clamp(t0.w * ${CavitationTuning.balloon.toFixed(3)}, -${CavitationTuning.foldCap.toFixed(3)} * girth, ${CavitationTuning.foldCap.toFixed(3)} * girth)
      * smoothstep(-girth, 0.0, along) * deep;
    push += off * (amp / (${BALLOON_PEAK.toFixed(5)} * girth) * exp(-s2) * (1.0 - smoothstep(${(CavitationTuning.girthCut * 0.5).toFixed(3)}, ${CavitationTuning.girthCut.toFixed(3)}, s2)) * moves);
    #endif
  }
  #ifdef OP2_PRESS
  if (weight > 0.0) {
    float inv = 1.0 / max(weight, 1e-8);
    push += fold * inv;
    tilt += foldSlope * inv;
    op2Strain = min(1.0, op2Strain * inv);
  }
  #endif
  #ifdef OP2_TISSUE
  push += op2Tissue(p, nrm, plate, tilt);
  #endif
  return push;
}
`;
