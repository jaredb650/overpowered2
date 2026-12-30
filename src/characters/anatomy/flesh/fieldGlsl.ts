/**
 * Where each layer of a body stops round what has been shot out of it (gore 13): one signed distance, read the same way by
 * the skin, by everything under it and by the code that builds the solid cross-sections. The shader discards on it a
 * pixel at a time, and `FleshField` traces the same line across the mesh on the CPU, so the wall built there meets the
 * edge the shader cut. Everything in it is a sine of the place in the bind pose: no hash, no texture, nothing the two
 * could disagree about.
 *
 * Round wounds that take material (holes, exits, craters) and the openings that are torn (patches, stripped bands,
 * bores) are in it. Blade cuts, the head's own fractures and stab channels have fitted surfaces of their own and are not.
 */
import { BAND_SIDE, OPEN_HEAD_TEXELS, OPEN_TEXELS, OpenDepth, OpenShape } from '../open';
import { WoundKind, WoundRegion } from '../wounds';

/** From the outside in. Cloth tears farther than the skin under it, skin farther than the muscle, and so on down. */
export const Layer = { cloth: 0, skin: 1, muscle: 2, web: 3, bone: 4 } as const;
/** `aTint` subcode of the meat between the ribs, on `Part.muscle` (anatomy/build.ts). */
export const WEB_SUB = 12;
export type LayerId = (typeof Layer)[keyof typeof Layer];

/** Wounds narrower than this keep the old puncture: a pinhole has no layers to show. */
export const FLESH_MIN = 0.0085;
/** How far openings that nearly touch pull their edges together, metres. */
export const JOIN = 0.012;
/** The front of a wound is where the skin is, which stands this far proud of the point struck at most (gear). */
export const ABOVE = 0.14;

/** Each layer's share of a wound's radius, and what it adds, metres. A layer only opens past its depth. */
export const SHARE = [1.13, 1, 0.74, 0.62, 0.45];
export const EXTRA = [0.0045, 0, -0.001, -0.004, -0.004];
export const DEEP = [0, 0, 0.022, 0.05, 0.072];

const g = (v: number) => (Number.isInteger(v) ? `${v}.0` : `${v}`);

/** Goes with `WOUND_COMMON`: which wounds have solid edges. */
export const FLESH_KIND = /* glsl */ `
#define OP2_SOLID
#define OP2_FLESH_MIN ${g(FLESH_MIN)}
bool op2IsFlesh(int code, float r) {
  int kind = code & 7;
  return (kind == ${WoundKind.hole} || kind == ${WoundKind.exit} || kind == ${WoundKind.crater})
    && ((code >> 3) & ${WoundRegion.channel | WoundRegion.cranial}) == 0 && r >= OP2_FLESH_MIN;
}
`;

export const FLESH_FIELD = /* glsl */ `
// A wander by place alone, about -1 to 1, in units of the opening's own size.
float op2Wander(vec3 q, float ph) {
  return sin(q.x * 2.1 + q.y * 1.3 + ph) * 0.45 + sin(q.y * 3.7 - q.z * 2.9 + ph * 1.7) * 0.32 + sin(q.z * 6.1 + q.x * 5.3 - ph * 2.3) * 0.23;
}
// Strips and tongues: finer, and the same size on every wound.
float op2Fray(vec3 p, float ph) {
  return sin(p.x * 171.0 + p.y * 83.0 + ph) * sin(p.y * 137.0 - p.z * 191.0 + ph * 1.3);
}
float op2Smin(float a, float b, float k) {
  float h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}
// What a layer adds to its own line: muscle and the web between the ribs hold on differently from one bundle to the next.
float op2LayerWander(int layer, vec3 p) {
  if (layer == ${Layer.muscle}) return 0.011 * sin(p.y * 61.0 + p.x * 23.0) * sin(p.x * 37.0 + 0.6);
  if (layer == ${Layer.web}) return 0.021 * sin(p.y * 97.0 + abs(p.x) * 21.0 + sign(p.x) * 1.1) + 0.012 * sin(p.x * 31.0 + p.y * 9.0);
  if (layer == ${Layer.bone}) return 0.009 * sin(p.y * 113.0 + p.x * 53.0);
  return 0.0;
}
// Metres outside the nearest edge of that layer: under 0, it has gone.
float op2FleshEdge(vec3 p, int region, int layer) {
  float share = layer < 2 ? (layer == 0 ? ${g(SHARE[0]!)} : ${g(SHARE[1]!)}) : layer == 2 ? ${g(SHARE[2]!)} : layer == 3 ? ${g(SHARE[3]!)} : ${g(SHARE[4]!)};
  float add = layer == 0 ? ${g(EXTRA[0]!)} : layer < 2 ? 0.0 : layer == 2 ? ${g(EXTRA[2]!)} : ${g(EXTRA[3]!)};
  float deep = layer < 2 ? 0.0 : layer == 2 ? ${g(DEEP[2]!)} : layer == 3 ? ${g(DEEP[3]!)} : ${g(DEEP[4]!)};
  float best = 1.0;
  int n = int(op2Extra(OP2_INFO).x);
  for (int i = 0; i < OP2_MAX_WOUNDS; i++) {
    if (i >= n) break;
    int base = OP2_WOUND_BASE + i * OP2_WOUND_TEXELS;
    vec4 t0 = op2Extra(base), t1 = op2Extra(base + 1);
    vec3 d = p - t0.xyz;
    if (dot(d, d) > t1.w * t1.w * 4.0 + 0.05) continue;
    vec4 t2 = op2Extra(base + 2);
    int code = int(t2.w);
    float r = t1.w + float(code >> OP2_TEAR_SHIFT) * OP2_TEAR_STEP;
    if (((code >> 3) & region) == 0 || !op2IsFlesh(code, r)) continue;
    float depth = length(t2.xyz);
    if (depth < deep) continue;
    vec3 axis = t2.xyz / max(depth, 1e-4);
    float along = dot(d, axis);
    // Skin and cloth are cut on the near side only. Under them it narrows with depth: the front of the cage goes, not the back.
    float back = layer < 2 ? max(0.07, t1.w * 0.6) : region > 1 ? 0.012 + r * 0.75 : layer == 2 ? 0.05 + r * 0.35 : 0.035 + r * 0.3;
    float past = max(max(-along - ${g(ABOVE)}, along - back), 0.0);
    float ph = dot(t0.xyz, vec3(37.1, 91.7, 53.3));
    float rl = r * share + add;
    // Cloth splits along its threads in a star; what is under it is torn out in lobes.
    float rag = layer == 0 ? 0.30 * op2Wander(d * 2.2 / r, ph) + 0.16 * op2Wander(d * 4.1 / r, ph + 2.0) : 0.24 * fract(t2.w) * op2Wander(d / r, ph + float(layer) * 0.9);
    float f = length(d - axis * along) + past * 2.0 - rl * (1.0 + rag)
      + min(0.0032, r * 0.09) * op2Fray(p, ph + float(layer));
    best = op2Smin(best, f, min(${g(JOIN)}, r * 0.5));
  }
  n = int(op2Extra(OP2_OPEN).x);
  for (int i = 0; i < OP2_MAX_OPENS; i++) {
    if (i >= n) break;
    int base = OP2_OPEN + ${OPEN_HEAD_TEXELS} + i * ${OPEN_TEXELS};
    vec4 t0 = op2Extra(base);
    vec3 d = p - t0.xyz;
    if (dot(d, d) > t0.w * t0.w) continue;
    vec4 t2 = op2Extra(base + 2);
    int code = int(t2.w), shape = code >> 5;
    if ((code & region & 31) == 0 || shape > ${OpenShape.bore}) continue;
    float cut = layer < 2 ? ${g(OpenDepth.skin)} : layer == 2 ? ${g(OpenDepth.muscle)} : ${g(OpenDepth.bone)};
    if (t2.x <= cut + 0.001) continue;
    vec4 t1 = op2Extra(base + 1);
    float hl = length(t1.xyz);
    vec3 ax = hl > 1e-4 ? t1.xyz / hl : vec3(0.0, 1.0, 0.0);
    float along = dot(d, ax), ph = dot(t0.xyz, vec3(37.1, 91.7, 53.3)), inside;
    float ragged = fract(t2.w);
    if (shape == ${OpenShape.band}) {
      float end = hl + 0.012 * ragged * op2Wander(d / max(t1.w, 0.02), ph + sign(along) * 2.0 + float(layer));
      inside = min(end - abs(along), t1.w * ${g(BAND_SIDE)} - length(d - ax * along));
    } else {
      float t = clamp(along, -hl, hl);
      float r = t1.w * (1.0 + 0.2 * ragged * op2Wander(d / t1.w, ph + float(layer)));
      if (shape == ${OpenShape.bore}) r *= 1.0 + 0.3 * t / max(hl, 1e-4);
      inside = r - length(d - ax * t);
    }
    // The layers under the skin come off a step at a time inside its edge.
    float feather = shape == ${OpenShape.band} ? clamp(t1.w * 0.95, 0.035, 0.07) : clamp(t1.w * 0.45, 0.012, 0.04);
    if (layer > 1) inside -= feather * (cut - ${g(OpenDepth.skin)}) / max(t2.x - ${g(OpenDepth.skin)}, 0.01) * (shape == ${OpenShape.bore} ? 0.45 : 0.8);
    if (layer == 0) inside += 0.005;
    float fine = 0.0028 * op2Fray(p, ph + float(layer));
    best = op2Smin(best, fine - inside, ${g(JOIN)});
  }
  return layer > 1 && best < 0.2 ? best + op2LayerWander(layer, p) : best;
}
// How much of the outside a place in him looks out on: 1 at the skin, falling the way light does down a hole, faster down a
// narrow one, and away under the skin beside it. A hole in his arm does not light his chest. This is what makes a chest a dark place and not a red wall.
float op2Sky(vec3 p) {
  float sky = 0.0;
  int n = int(op2Extra(OP2_INFO).x);
  for (int i = 0; i < OP2_MAX_WOUNDS; i++) {
    if (i >= n) break;
    int base = OP2_WOUND_BASE + i * OP2_WOUND_TEXELS;
    vec4 t0 = op2Extra(base), t1 = op2Extra(base + 1), t2 = op2Extra(base + 2);
    int code = int(t2.w);
    float r = t1.w + float(code >> OP2_TEAR_SHIFT) * OP2_TEAR_STEP;
    if (!op2IsFlesh(code, r)) continue;
    vec3 axis = t2.xyz / max(length(t2.xyz), 1e-4), d = p - t0.xyz;
    float along = dot(d, axis), a = max(max(along - 0.010, -along - 0.07), 0.0), beside = max(length(d - axis * along) - r, 0.0) / (r * 0.35 + 0.008);
    sky = max(sky, r * r / (r * r + a * a * 1.7) / (1.0 + beside * beside));
  }
  n = int(op2Extra(OP2_OPEN).x);
  for (int i = 0; i < OP2_MAX_OPENS; i++) {
    if (i >= n) break;
    int base = OP2_OPEN + ${OPEN_HEAD_TEXELS} + i * ${OPEN_TEXELS};
    vec4 t0 = op2Extra(base), t1 = op2Extra(base + 1), t2 = op2Extra(base + 2);
    int shape = int(t2.w) >> 5;
    if (shape > ${OpenShape.bore} || t2.x <= ${g(OpenDepth.skin + 0.001)}) continue;
    vec3 d = p - t0.xyz;
    float hl = max(length(t1.xyz), 1e-4), r = t1.w;
    if (shape == ${OpenShape.band}) { sky = max(sky, 1.0 - smoothstep(-0.01, 0.05, length(d) - hl - r)); continue; }
    vec3 axis = t1.xyz / hl;
    float along = dot(d, axis), into = shape == ${OpenShape.bore} ? min(along, -along) + hl - 0.14 : along;
    float a = max(max(into - 0.010, -into - 0.07), 0.0), beside = max(length(d - axis * along) - r, 0.0) / (r * 0.35 + 0.008);
    sky = max(sky, r * r / (r * r + a * a * 1.7) / (1.0 + beside * beside));
  }
  return sky;
}
// Trunk and legs wear shells inside shells: a trouser top under a jacket, a belt under both. Down a hole such a one is in the
// way, facing the shot, where there should be meat. (An arm's hole points at the trunk beside it, so arms are out of this.)
bool op2Nested(vec3 p, vec3 nrm, int region) {
  if ((region & 25) == 0 || region > 25) return false;
  int n = int(op2Extra(OP2_INFO).x);
  for (int i = 0; i < OP2_MAX_WOUNDS; i++) {
    if (i >= n) break;
    int base = OP2_WOUND_BASE + i * OP2_WOUND_TEXELS;
    vec4 t0 = op2Extra(base), t1 = op2Extra(base + 1), t2 = op2Extra(base + 2);
    int code = int(t2.w);
    float r = t1.w + float(code >> OP2_TEAR_SHIFT) * OP2_TEAR_STEP;
    if (((code >> 3) & 25) == 0 || !op2IsFlesh(code, r)) continue;
    vec3 axis = t2.xyz / max(length(t2.xyz), 1e-4), d = p - t0.xyz;
    float along = dot(d, axis);
    if (along > 0.03 && along < 0.24 && dot(nrm, axis) < -0.1 && length(d - axis * along) < r) return true;
  }
  n = int(op2Extra(OP2_OPEN).x);
  for (int i = 0; i < OP2_MAX_OPENS; i++) {
    if (i >= n) break;
    int base = OP2_OPEN + ${OPEN_HEAD_TEXELS} + i * ${OPEN_TEXELS};
    vec4 t0 = op2Extra(base), t1 = op2Extra(base + 1), t2 = op2Extra(base + 2);
    int code = int(t2.w);
    if ((code & 25) == 0 || (code >> 5) != ${OpenShape.bore} || t2.x <= ${g(OpenDepth.skin + 0.001)}) continue;
    float hl = max(length(t1.xyz), 1e-4);
    vec3 axis = t1.xyz / hl, d = p - t0.xyz;
    float along = dot(d, axis);
    if (abs(along) < hl && dot(nrm, axis) < -0.1 && length(d - axis * along) < t1.w * 0.95) return true;
  }
  return false;
}
`;

/**
 * Whether a place inside him is seen through one of his openings: back along the line of sight to where that crosses the
 * hole. Under 0 it is. `toEye` is unit, bind space. Goes after `FLESH_FIELD`.
 */
export const FLESH_SIGHT = /* glsl */ `
float op2Through(vec3 p, vec3 toEye) {
  float best = 1.0;
  int n = int(op2Extra(OP2_INFO).x);
  for (int i = 0; i < OP2_MAX_WOUNDS; i++) {
    if (i >= n) break;
    int base = OP2_WOUND_BASE + i * OP2_WOUND_TEXELS;
    vec4 t0 = op2Extra(base), t1 = op2Extra(base + 1), t2 = op2Extra(base + 2);
    int code = int(t2.w);
    float r = t1.w + float(code >> OP2_TEAR_SHIFT) * OP2_TEAR_STEP;
    if (!op2IsFlesh(code, r)) continue;
    vec3 axis = t2.xyz / max(length(t2.xyz), 1e-4), d = p - t0.xyz;
    float out_ = -dot(toEye, axis), along = dot(d, axis);
    if (out_ < 0.06) continue;
    // His chest is round: a wide hole in it is met before its flat middle is.
    vec3 q = d + toEye * (max(along - r * 0.25, 0.0) / out_);
    best = min(best, length(q - axis * dot(q, axis)) - r * 1.12);
  }
  n = int(op2Extra(OP2_OPEN).x);
  for (int i = 0; i < OP2_MAX_OPENS; i++) {
    if (i >= n) break;
    int base = OP2_OPEN + ${OPEN_HEAD_TEXELS} + i * ${OPEN_TEXELS};
    vec4 t0 = op2Extra(base), t1 = op2Extra(base + 1), t2 = op2Extra(base + 2);
    int shape = int(t2.w) >> 5;
    if (shape == ${OpenShape.band} || shape > ${OpenShape.bore} || t2.x <= ${g(OpenDepth.skin + 0.001)}) continue;
    float hl = max(length(t1.xyz), 1e-4);
    vec3 axis = t1.xyz / hl, d = p - t0.xyz;
    float out_ = -dot(toEye, axis);
    if (shape == ${OpenShape.bore} && out_ < 0.0) { axis = -axis; out_ = -out_; }
    if (out_ < 0.06) continue;
    float rim = shape == ${OpenShape.bore} ? -hl + 0.14 : 0.0;
    vec3 q = d + toEye * (max(dot(d, axis) - rim - t1.w * 0.25, 0.0) / out_);
    best = min(best, length(q - axis * dot(q, axis)) - t1.w * 1.12);
  }
  return best;
}
`;
