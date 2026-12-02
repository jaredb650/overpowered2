/**
 * Wound maths shared by the skin and by what lies under it. The skin decides where it stops. The inside decides how
 * dark it is, and which layer shows.
 */
import { MAX_WOUNDS, STAIN_MARGIN, STAIN_RADII, WOUND_TEXELS, WoundKind } from './wounds';
import { WEAR_REGIONS, WEAR_TEXELS, WearKind } from './wear';
import { HumanoidBone, humanoidRig } from '../rig';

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
/** Dynamic UV blood stain layer: x = 1-based DataArrayTexture layer (0 = clean), y = active bleed tier, z = floor soak, w = spare. */
export const EXTRA_BLOOD_MAP = EXTRA_WEAR + WEAR_TEXELS;
export const EXTRA_TEXELS = EXTRA_BLOOD_MAP + 1;
/**
 * One size for every rig (32×32 = 1024 texels). Fits humanoid (37 bones), quadruped hound (41 bones),
 * and 22-bone Misprint (46 bones) plus fire, wounds, wear and blood map with ample room to spare.
 */
export const BONE_TEXTURE_SIZE = 32;

const K = WoundKind;

/** Needs `boneTexture` and `uExtraBase`, so it goes after both in either stage. */
export const WOUND_COMMON = /* glsl */ `
#define OP2_MAX_WOUNDS ${MAX_WOUNDS}
#define OP2_WOUND_BASE ${EXTRA_WOUNDS}
#define OP2_WOUND_TEXELS ${WOUND_TEXELS}
#define OP2_INFO ${EXTRA_INFO}
#define OP2_HOLE ${K.hole}
#define OP2_EXIT ${K.exit}
#define OP2_CRATER ${K.crater}
#define OP2_GASH ${K.gash}
#define OP2_BURN ${K.burn}
#define OP2_GRAZE ${K.graze}
#define OP2_DENT ${K.dent}
#define OP2_STAIN_RADII ${STAIN_RADII.toFixed(3)}
#define OP2_STAIN_MARGIN ${STAIN_MARGIN.toFixed(3)}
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
int op2Region() {
  float bone = skinIndex.x, weight = skinWeight.x;
  if (skinWeight.y > weight) { bone = skinIndex.y; weight = skinWeight.y; }
  if (skinWeight.z > weight) { bone = skinIndex.z; weight = skinWeight.z; }
  if (skinWeight.w > weight) { bone = skinIndex.w; }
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
    float dist = op2Slot(transformed, t0, t1, axis, along, off, radius);
    float past = op2SlotEnds(along, OP2_SKIN_ABOVE, op2SkinBelow(t1.w));
    if (kind == OP2_CRATER || kind == OP2_DENT || kind == OP2_EXIT) {
      // Wider than the hole, so the surface is already falling away where the tear begins.
      float span = t1.w * 1.7;
      float k = clamp(1.0 - dist / span, 0.0, 1.0) * step(past, 0.001);
      float s = k * k * (3.0 - 2.0 * k);
      // An exit wound bursts outward.
      float sink = (kind == OP2_EXIT ? -0.28 : 1.0) * min(depth, t1.w * 1.4);
      op2Push += axis * (sink * s);
      op2Tilt += (off / max(dist, 1e-4)) * (6.0 * k * (1.0 - k) * sink / span);
    }
  }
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
