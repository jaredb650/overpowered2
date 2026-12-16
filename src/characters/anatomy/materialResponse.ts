/** A scald, a discharge, a blast and a skid can all leave the same
 * non-cutting mark type. Keep the wound coordinates, including region
 * and side. The clocks and tangents belong to that particular contact.
 * The same local coordinates drive skin, loose edges and exposed layers. */
import { Family } from '../../gore/damageFamily';

/** Used in both stages. Tangent frame matches imprint.ts. */
export const RESPONSE_FRAME = /* glsl */ `
#ifdef OP2_RESPONSE
vec3 op2Tangent(vec3 axis, vec2 turn) {
  vec3 b = normalize(cross(axis, abs(axis.y) < 0.9 ? vec3(0.,1.,0.) : vec3(1.,0.,0.)));
  return b * turn.x + cross(axis, b) * turn.y;
}
float op2WearStage(float mark) {
  return floor(fract(mark) * 8.0) / 3.0;
}
bool op2Responsive(float stamp) {
  #ifndef OP2_RESPONSE_HEAT
  if (int(stamp) == ${Family.heat}) return false;
  #endif
  return stamp >= ${Family.blast}.0;
}
// Fine surface discharges branch well beyond their initial footprint.
// Leave the actual entry, exit and fitted opening radii alone.
float op2FinishSize(float stamp, float radius, int kind) {
  return kind == OP2_BURN && int(stamp) == ${Family.energy} ? radius * 1.31 : radius;
}
#endif
`;

/** The largest local displacement wins. Adding every impression together
 * would pull a heated hem through the body under sustained exposure. */
export const RESPONSE_VERTEX = /* glsl */ `
#ifdef OP2_RESPONSE
uniform float uImprintTime;
vec3 op2Crumple(vec4 mark, vec3 delta, vec3 axis, float radius, float rigid) {
  vec3 t = op2Tangent(axis, mark.xy);
  vec2 uv = vec2(dot(delta, t), dot(delta, cross(axis, t))) / radius;
  float age = max(0.0, uImprintTime - mark.w);
  float r = length(uv);
  float wear = op2WearStage(mark.z);
  vec3 radial = delta / max(r * radius, 0.002);
  float move = 0.0, curl = 0.0;
  vec3 slide = radial;
  int f = int(mark.z);
  if (f == ${Family.vehicle}) {
    float drag = smoothstep(0.0, 0.15, age);
    float lane = 1.0 - smoothstep(0.46, 0.84, abs(uv.y));
    float front = uv.x + 0.65 - drag * 1.73;
    float ridge = 1.0 - smoothstep(0.0, 0.51, abs(front));
    float load = 1.0 - smoothstep(0.10, 0.38, age);
    float pushed = lane * (1.0 - smoothstep(0.0, 0.47, front));
    slide = t;
    move = pushed * (0.004 + 0.004 * wear + load * 0.014);
    curl = lane * ridge * 0.017 * load - pushed * (0.006 + 0.006 * load);
  } else if (f == ${Family.blast}) {
    float time = age - r * 0.084;
    float trough = 1.0 - smoothstep(0.0, 0.057, abs(time + 0.019));
    float crest = 1.0 - smoothstep(0.0, 0.10, abs(time - 0.044));
    float flap = 0.5 + 0.5 * sin(dot(radial, vec3(14., 18., 11.)));
    float zone = 1.0 - smoothstep(0.65, 1.32, r);
    move = zone * (0.014 * crest + 0.004 * flap * smoothstep(0.0, 0.06, time));
    curl = zone * (-0.013 * trough + (0.004 + 0.014 * flap) * crest);
  } else if (f == ${Family.energy}) {
    float on = smoothstep(0.0, 0.058, age - r * 0.067);
    float skin = 1.0 - smoothstep(0.67, 1.16 + wear * 0.23, r);
    float swell = on * (1.0 - smoothstep(0.13, 0.34, age));
    move = -0.004 * skin * on;
    curl = (0.004 + wear * 0.004) * on * skin * (1.0 - 2.0 * skin) + 0.008 * swell;
  }
  #ifdef OP2_RESPONSE_HEAT
  else if (f == ${Family.heat}) {
    float wave = 0.70 + 0.61 * smoothstep(0.08, 0.92, age) + 0.21 * wear - r;
    float cooked = smoothstep(-0.24, 0.56, wave);
    float blister = 1.0 - smoothstep(0.0, 0.41, abs(wave - 0.08));
    float uneven = sin(uv.x * 6.2 + uv.y * 2.7 + mark.x) * sin(uv.y * 7.7 - uv.x * 2.4);
    move = -0.010 * cooked * min(1.0, r);
    curl = (0.008 + 0.006 * uneven) * blister - cooked * (0.005 + wear * 0.005);
  }
  #endif
  float weight = (1.0 - 0.82 * rigid) * (1.0 - smoothstep(1.37, 1.9, r));
  return (slide * move - axis * curl) * weight * min(1.0, radius * 20.0);
}
#endif
`;

export const RESPONSE_VERTEX_BEGIN = /* glsl */ `
#ifdef OP2_RESPONSE
  float forceRank = 1.9;
  vec3 forcePush = vec3(0.0);
#endif
`;

/** Reuse the wound loop's projection and broad phase. */
export const RESPONSE_VERTEX_FIND = /* glsl */ `
#ifdef OP2_RESPONSE
  if ((kind == OP2_BURN || kind == OP2_GRAZE || (kind <= OP2_CRATER && t1.w >= 0.023)) &&
      dist < t1.w * 2.49 && abs(along) < 0.073 + t1.w * 0.28 && dot(normal, axis) < -0.08) {
    vec4 stamp = op2Extra(OP2_STAMP + i);
    float size = op2FinishSize(stamp.z, t1.w, kind);
    if (op2Responsive(stamp.z) && dist <= forceRank * size) {
      forceRank = dist / size;
      forcePush = op2Crumple(stamp, off, axis, size, aMat.g);
    }
  }
#endif
`;

/** Fitted loose ends are not all aligned with their supporting surface.
 * They respond on both their front and back, but their roots stay fixed. */
export const RESPONSE_INNER_VERTEX = /* glsl */ `
#ifdef OP2_RESPONSE
  if (vPart == OP2_LOOSE && vSub != 12 && vSub != 0 && vSub != 7 && vSub != 10 &&
      !(vSub == 1 && aFibre.z > 1.5 && aFibre.z < 2.5) && distance(position, t0.xyz) < t0.w) {
    vec4 stamp = op2Extra(OP2_STAMP + i);
    if (op2Responsive(stamp.z)) {
      int base = OP2_WOUND_BASE + i * OP2_WOUND_TEXELS;
      vec4 t2 = op2Extra(base + 2);
      if (((int(t2.w) >> 3) & vRegion) != 0) {
        float radius = op2FinishSize(stamp.z, max(0.012, op2Extra(base + 1).w), int(t2.w) & 7);
        vec3 axis = t2.xyz / max(0.0001, length(t2.xyz));
        vec3 d = position - t0.xyz;
        float along = dot(d, axis);
        vec3 flatD = d - axis * along;
        float rank = length(flatD) / radius;
        if (rank < forceRank && abs(along) < 0.072 + radius * 0.2) {
          forceRank = rank;
          float free = vSub == 9 ? 4.0 * aFibre.x * (1.0 - aFibre.x) : aFibre.x;
          forcePush = op2Crumple(stamp, flatD, axis, radius, 0.0) * free;
        }
      }
    }
  }
#endif
`;

/** A second selector for the broad wash around an impact. It shares the
 * normal wound loop. A new puncture can interrupt the cooled material
 * without erasing that material for the whole area around the puncture. */
export const RESPONSE_BEGIN = /* glsl */ `
#ifdef OP2_RESPONSE
  float washRank = 2.38;
  vec4 wash = vec4(0.0);
  vec2 washUv = vec2(0.0);
  float washSize = 0.0;
#endif
`;
export const RESPONSE_FIND = /* glsl */ `
#ifdef OP2_RESPONSE
  if ((kind == OP2_BURN || kind == OP2_GRAZE || (kind <= OP2_CRATER && t1.w >= 0.023)) &&
      t1.w >= 0.011 && abs(along) < 0.079 + 0.3 * t1.w && dist < 3.4 * t1.w && dot(sN, axis) < -0.1) {
    vec4 stamp = op2Extra(OP2_STAMP + i);
    if (op2Responsive(stamp.z))
      op2SelectFinish(stamp,off,axis,op2FinishSize(stamp.z,t1.w,kind),0.,wash,washRank,washUv,washSize);
  }
#endif
`;

/** Only skin-facing, already visible inner material receives this treatment.
 * Depth attenuates the signal instead of burning through to the far wall. */
export const RESPONSE_INNER_FIND = /* glsl */ `
#ifdef OP2_RESPONSE
  if (((code >> 3) & vRegion) != 0 && (kind == OP2_BURN || kind == OP2_GRAZE || (kind <= OP2_CRATER && t1.w >= 0.023))
      && t1.w >= 0.011 && distance(vBind, t0.xyz) < 3.5 * t1.w) {
    vec4 stamp = op2Extra(OP2_STAMP + i);
    if (op2Responsive(stamp.z)) {
      vec3 d = vBind - t0.xyz;
      vec3 z = t2.xyz / max(0.0001, length(t2.xyz));
      float h = dot(d, z);
      if (h < 0.089 + t1.w * 0.23 && h > -0.074)
        op2SelectFinish(stamp,d,z,op2FinishSize(stamp.z,t1.w,kind),max(0.,h)*5.,wash,washRank,washUv,washSize);
    }
  }
#endif
`;

export const RESPONSE_FRAGMENT = /* glsl */ `
#ifdef OP2_RESPONSE
// Keep a connected seam all the way back to the last contact. Nearest
// centre alone would cut the newer line off halfway between them.
void op2SelectFinish(vec4 stamp, vec3 d, vec3 axis, float size, float depth,
                     inout vec4 wash, inout float rank, inout vec2 uv, inout float radius) {
  vec3 side = op2Tangent(axis, stamp.xy);
  vec2 p = vec2(dot(d,side), dot(d,cross(axis,side))) / size;
  float score = length(p);
  if (int(stamp.z) == ${Family.energy}) {
    float path = float((int(stamp.z * 2048.) & 255) >> 3) * 0.004 / size;
    if (path > 0.0 && p.x > 0.0 && p.x < path)
      score = min(score, max(0.0, abs(p.y) - 0.17) * 2.73 + 0.047);
  }
  float recent = 1.0 - smoothstep(0.09, 0.72, uImprintTime - stamp.w);
  score = (score + depth) * (1.0 - 0.14 * recent);
  if (score <= rank) {
    rank = score;
    wash = stamp;
    uv = p;
    radius = size;
  }
}
// Two closest sites of a jittered tiling give a connected crack line.
// Its centre, colour and exposure time stay on the same flake while
// the sleeve turns. Only hot or glassy pixels run this short search.
vec3 op2Flakes(vec2 p) {
  vec2 cell = floor(p), q = fract(p);
  vec2 best = vec2(10.);
  float tone = 0.0, depth = 0.0;
  for (int k = -1; k <= 1; k++) {
    for (int j = -1; j <= 1; j++) {
      vec2 side = vec2(float(k), float(j));
      vec3 hash = fract((cell + side).xyx * vec3(0.1031,0.11369,0.13787));
      hash += dot(hash, hash.yzx + 19.19);
      vec2 offset = fract((hash.xx + hash.yz) * hash.zy);
      vec2 d = side + 0.16 + 0.68 * offset - q;
      float l = dot(d, d);
      if (l < best.x) {
        best = vec2(l, best.x);
        tone = offset.y;
        depth = d.x * (offset.x - 0.5) + d.y * (offset.y - 0.5);
      } else best.y = min(l, best.y);
    }
  }
  return vec3(sqrt(best.y) - sqrt(best.x), tone, depth);
}

// Staggered blocks shove material ahead of them. The actual road burn
// is longer, finer and scored along the slip, with no tire pattern.
void op2Rub(vec2 uv, float grit, float grain, float wear, float age, float plate,
            float cloth, bool tire, out float cover, out vec3 tint, out float relief, out float soot) {
  float span = tire ? 1.4 : 1.0 + 0.88 * wear;
  float across = uv.y + grit * 0.10;
  float v = abs(across);
  float lead = mix(-0.18, span, smoothstep(0.0, tire ? 0.155 : 0.086, age));
  float furrow = 0.57 + wear * 0.19;
  float phase = uv.x + 0.41 * v + (across < 0.0 ? -0.12 : 0.0);
  float block = abs(fract(phase * 3.04 + grit * 0.21) - 0.5);
  float gap = smoothstep(0.017, 0.075, v) * smoothstep(0.067, 0.14, block);
  float bristle = sin(across * 89.0 + sin(across * 31.0) * 1.45 + uv.x * 0.87 + grit * 3.3);
  float scratch = smoothstep(0.33, 0.93, bristle + grain * 0.5);
  float profile = uv.x + grit * 0.71 + (grain - 0.5) * 0.22;
  float tip = lead + 0.2 * bristle - profile;
  float sides = furrow + grit * 0.33 + grain * 0.15 - v;
  float streak = smoothstep(-1.20, -0.63, profile) * smoothstep(-0.04, 0.35, tip);
  float rubber = tire ? gap * (0.94 - 0.38 * scratch - 0.26 * wear) : 0.0;
  float grooves = 0.16 + 0.65 * wear + 0.26 * scratch;
  float edge = 1.0 - smoothstep(0.005, 0.16, abs(sides));
  float roll = 1.0 - smoothstep(0.02, 0.23, abs(tip));
  float debris = smoothstep(0.27, 0.74, grain + grit * 1.5);
  float fray = max(edge * debris, scratch * (0.34 + 0.4 * wear) * (1.0 - rubber));
  float fold = max(roll, edge) * (0.4 + debris * 0.6);
  cover = streak * smoothstep(-0.15, 0.18, sides) *
    clamp(0.38 + 0.55 * max(rubber, grooves) + 0.2 * edge, 0.0, 1.0);
  vec3 threads = mix(vec3(0.27, 0.067, 0.034), vec3(0.34, 0.23, 0.14), cloth);
  vec3 bed = mix(vec3(0.069,0.011,0.01), vec3(0.062,0.045,0.034), cloth);
  bed = mix(bed, vec3(0.096,0.09,0.086), plate);
  tint = mix(bed, vec3(0.009,0.007,0.007), rubber);
  tint = mix(tint, mix(threads, vec3(0.59,0.61,0.58), plate), max(fray, fold * 0.72));
  relief = (0.0044 * fold - 0.0021 * scratch - 0.0034 * rubber) * (1.0 - 0.68 * plate);
  soot = mix(0.14, 0.95, rubber);
}

// Shared finish for the outside, its folded backing and the deeper wall.
float op2Finish(vec4 mark, vec2 uv, float radius, float rank, vec4 micro, vec4 macro,
                float plate, float cloth, float exposure, float heat, float damage,
                inout vec3 alb, inout float rough, inout float relief, inout vec3 glow, inout float coal) {
  float age = max(0.0, uImprintTime - mark.w);
  int family = int(mark.z);
  float repeats = op2WearStage(mark.z);
  int prior = int(mark.z * 2048.0) & 255;
  float brittle = float((prior & 2) != 0);
  float torn = max(damage, float((prior & 4) != 0));
  float mottled = 0.6 * micro.r + 0.4 * macro.a;
  float grit = (macro.a - 0.5) * 0.68 + (micro.a - 0.5) * 0.24;
  float r = length(uv);
  vec3 tint = vec3(0.0), lit = vec3(0.0);
  float cover = 0.0, height = 0.0, polish = 0.81, soot = 0.67;
  if (family == ${Family.vehicle}) {
    op2Rub(uv, grit, mottled, repeats, age, plate, cloth, true, cover, tint, height, soot);
    // Brittle glass is scoured back to a lighter edge along each run.
    tint += vec3(0.09, 0.14, 0.17) * brittle * smoothstep(0.42, 0.67, mottled);
    polish = mix(0.69, 0.24, plate);
  } else if (family == ${Family.blast}) {
    float turn = atan(uv.y, uv.x + 0.00001);
    float face = 0.65 + 0.19 * sin(3.0 * turn + mark.y) + 0.16 * cos(5.0 * turn + mark.x);
    float sheaf = sin(11.0 * turn + 2.2 * r + mark.y) + 0.53 * sin(21.0 * turn + mark.x);
    float finger = smoothstep(0.03, 1.23, sheaf + 1.6 * grit);
    float wave = smoothstep(0.0, 0.13, age);
    float limit = face + 0.24 * repeats + 0.23 * torn;
    float rim = limit + 0.24 * finger + 0.09 * uv.x + grit - r;
    float flash = 1.0 - smoothstep(0.02, 0.24, age);
    float kick = 1.0 - smoothstep(0.03, 0.26, abs(r - wave * 1.4 + grit));
    float valley = 1.0 - smoothstep(0.012,0.17,abs(rim - 0.073));
    float barbs = smoothstep(0.29,0.63,mottled + grit + 0.15 * finger);
    float frayed = valley * barbs;
    float scour = smoothstep(0.3,0.79,r) * finger * wave;
    cover = smoothstep(-0.20,0.12,rim + 0.18) * (1.0 - smoothstep(0.30 + wave, 0.54 + wave,r));
    cover *= 0.81 + 0.19 * barbs;
    tint = mix(vec3(0.011,0.006,0.006),vec3(0.089,0.03,0.012),scour + 0.1 * mottled);
    vec3 tip = mix(vec3(0.50,0.21,0.10),vec3(0.37,0.23,0.12),cloth);
    tint = mix(tint, mix(tip,vec3(0.51,0.50,0.45),max(plate,brittle)), frayed);
    lit = vec3(3.5,0.64,0.05) * flash * (kick * (0.21 + 0.79 * barbs) + 0.33 * frayed);
    height = (0.006 * frayed - 0.005 * scour + 0.006 * flash * kick) * (1.0 - 0.72 * plate);
    soot = 0.9 - 0.77 * frayed;
    polish = 0.91 - frayed * 0.54;
  } else if (family == ${Family.energy}) {
    // A flash first, a moving white-blue line second, then a dim
    // violet fringe. Each facet retains its ridge when the light dies.
    float path = float(prior >> 3) * 0.004 / radius;
    float draw = 1.0 - smoothstep(0.0, 0.13, age);
    float wave = 0.16 + 2.29 * smoothstep(0.0,0.32,age);
    vec2 p = uv * vec2(1.21,1.54) + mark.xy * 1.65 + vec2(grit, macro.r - 0.5) * 0.6;
    vec3 chips = op2Flakes(p);
    float edge = chips.x, bridge = 0.0;
    if (path > 0.0 && uv.x >= 0.0 && uv.x <= path) {
      float kink = (abs(fract(uv.x * 1.7 + 0.37) - 0.5) - 0.25) * 0.48;
      float strand = abs(uv.y + kink + grit * 0.27);
      edge = min(edge, strand * 0.75);
      bridge = 1.0 - smoothstep(0.07, 0.28, strand);
    }
    float rag = length(uv * vec2(0.88,1.07)) + grit + 0.25 * chips.y;
    float glass = 1.0 - smoothstep(0.76,1.26 + repeats * 0.28,rag);
    float fissure = 1.0 - smoothstep(0.025,0.13 + repeats * 0.071,edge);
    float bevel = 1.0 - smoothstep(0.0,0.105,abs(edge - (0.14 + repeats * 0.06)));
    float travel = mix(r,1.8 * uv.x / max(path,0.25),bridge) - wave + grit + chips.z * 0.38;
    float spread = 1.0 - smoothstep(0.0,0.46,travel);
    float spark = (1.0 - smoothstep(0.04,0.69,abs(travel))) * (1.0 - smoothstep(0.25,0.39,age));
    float charge = 1.0 - smoothstep(0.14,0.87,age - r * 0.066);
    float web = spread * max(bridge,1.0 - smoothstep(1.18,2.31,rag));
    float broken = clamp((repeats + torn + float((prior & 1) != 0)) * 0.6,0.0,1.0);
    float missing = smoothstep(0.52,0.89,chips.y) * broken;
    cover = max(glass,web * (0.35 + 0.65 * max(bevel,fissure)));
    vec3 facet = mix(vec3(0.006,0.012,0.03), vec3(0.046,0.083,0.122), chips.y);
    tint = mix(facet,vec3(0.009,0.003,0.004),missing);
    tint += vec3(0.19,0.31,0.41) * bevel * (0.34 + 0.63 * chips.y) * (1.0 - 0.71 * missing);
    tint = mix(tint,vec3(0.003,0.006,0.017),fissure);
    lit = vec3(0.055,0.49,1.4) * (0.52 * glass * draw + 0.42 * web * charge);
    lit += vec3(0.58,3.7,4.1) * (1.55 * spark + charge) * max(fissure,bridge) * web;
    lit += vec3(0.36,0.085,0.92) * bevel * web * charge;
    height = 0.0017 * chips.z + 0.002 * bevel - 0.0032 * fissure - 0.005 * missing;
    polish = 0.088 + 0.27 * chips.y + missing * 0.52;
    soot = 0.49 - 0.39 * bevel;
  }
  #ifdef OP2_RESPONSE_HEAT
  else if (family == ${Family.heat}) {
    float creep = smoothstep(0.02, 1.08, age);
    float dose = clamp(0.08 + 0.69 * creep + 0.51 * repeats + 0.24 * heat, 0.0,1.0);
    vec3 flakes = op2Flakes(uv * vec2(2.05,2.68) + mark.xy + vec2(grit, macro.r - 0.5));
    float front = 0.73 + 0.88 * dose - (r + grit + 0.12 * flakes.y);
    float bend = smoothstep(-0.24,0.08,front) * (1.0 - smoothstep(0.10,0.46,front));
    float lip = 1.0 - smoothstep(0.0,0.126,flakes.x);
    float lifted = smoothstep(0.04,0.48,front) * (1.0 - smoothstep(0.40,0.91,front));
    // Bare dark pits where a thin flake has let go. Plating only blisters.
    float lost = smoothstep(0.96,1.05,flakes.y * 0.62 + 0.54 * dose + 0.23 * front + 0.21 * torn) * (1.0 - plate) * (1.0 - lip);
    float ash = max(lip,0.49 * flakes.y) * smoothstep(0.23,0.79,mottled + flakes.z * 0.46);
    float glowAt = max(heat,1.0 - smoothstep(0.43,1.58,age));
    float ember = smoothstep(0.22,0.77,mottled + flakes.z + grit * 0.37);
    cover = smoothstep(-0.23,0.12,front);
    tint = mix(vec3(0.013,0.007,0.006),vec3(0.09,0.035,0.011),bend + flakes.y * 0.27);
    tint += mix(vec3(0.19,0.15,0.13),vec3(0.11,0.17,0.23),brittle) * ash * (1.0 - glowAt * 0.72);
    tint = mix(tint,vec3(0.009,0.002,0.002),lost);
    lit = vec3(2.54,0.38,0.026) * (0.29 + 0.71 * ember) * glowAt *
      (0.49 * bend + lip * (0.22 + lifted)) * (1.0 - 0.86 * lost);
    height = (0.002 * bend + lifted * (0.0036 + flakes.z * 0.008) - 0.002 * lip - lost * 0.004) * (1.0 - plate * 0.74);
    polish = 0.96 - plate * 0.3;
    soot = 0.89 - ash * 0.62;
  }
  #endif
  cover *= exposure * (1.0 - smoothstep(1.81, 2.32, rank));
  cover = clamp(cover, 0.0, 1.0);
  glow += lit * cover;
  alb = mix(alb, tint, cover);
  rough = mix(rough, polish, cover);
  relief += height * cover;
  coal = mix(coal, max(coal * 0.78,soot), cover);
  return cover;
}
#endif
`;

export const RESPONSE_SKIN = /* glsl */ `
#ifdef OP2_RESPONSE
  if (wash.z > 0.0) {
    float plate = max(sPlate, vDetailW.z);
    float hot = 0.0;
    #ifdef OP2_RESPONSE_HEAT
    if (burn > 0.001 && ex.z <= 1.0) hot = op2Extra(OP2_FIRE_HEAT).x * smoothstep(0.055,0.36,burn);
    #endif
    // The edge of a later opening can chip glass without painting over
    // the opening. A vehicle scores dry char, never restores a wet shine.
    float lip = 1.0 - smoothstep(0.0,0.026,abs(edge));
    float exposure = (int(wash.z) == ${Family.vehicle} ? 1.0 - wCooked * 0.73 : 1.0) * (1.0 - 0.84 * lip);
    float cover = op2Finish(wash,washUv,washSize,washRank,micro,macro,plate,vDetailW.y,
      exposure,hot,lip,sAlb,sRough,sWoundH,sGlow,sCoal);
    sBare *= 1.0 - cover;
    sFilm *= 1.0 - cover;
    sMetal *= 1.0 - cover * 0.72;
  }
#endif
`;

export const RESPONSE_INNER = /* glsl */ `
#ifdef OP2_RESPONSE
  if (wash.z > 0.0 && ex.z <= 1.0) {
    float rigid = isBone ? 1.0 : float(vPart == OP2_LOOSE && (vSub == 1 || vSub == 10) && vFibre.z > 1.5 && vFibre.z < 2.5);
    float cloth = float(vPart == OP2_LOOSE && (vSub == 1 || vSub == 2 || vSub == 8));
    float exposure = vPart == OP2_LOOSE ? 0.93 : isBone ? 0.37 : 0.62;
    float cover = op2Finish(wash,washUv,washSize,washRank,micro,macro,rigid,cloth,
      exposure,sHeat,sRecess,sAlb,sRough,sHeight,sGlow,sChar);
    sAir *= 1.0 - cover * 0.65;
  }
#endif
`;

export const ROAD_SKIN = /* glsl */ `
#ifdef OP2_RESPONSE
  vec4 road = op2Extra(OP2_ROAD);
  if (road.w > 0.0 && distance(vBind, road.xyz) < 0.28 && vRegion < 31) {
    vec4 load = op2Extra(OP2_ROAD + 1);
    int part = int(load.w) - 1;
    int zone = part < 5 ? 1 : part < 8 ? 2 : part < 11 ? 4 : part < 14 ? 8 : 16;
    float rub = length(load.xyz);
    vec3 axis = load.xyz / max(0.001, rub);
    vec3 d = vBind - road.xyz;
    if (zone == vRegion && dot(axis, sN) < -0.06 && abs(dot(d,axis)) < 0.076) {
      float angle = fract(load.w) * 6.2831853;
      vec3 along = op2Tangent(axis, vec2(cos(angle),sin(angle)));
      vec2 uv = vec2(dot(d,along),dot(d,cross(axis,along))) / (part <= 2 ? 0.137 : 0.093);
      float grit = (macro.a - 0.5) * 0.4 + (micro.a - 0.5) * 0.34;
      float cover, height, soot;
      vec3 tint;
      op2Rub(uv,grit,micro.r,rub,uImprintTime-road.w,max(sPlate,vDetailW.z),vDetailW.y,
        false,cover,tint,height,soot);
      cover *= smoothstep(0.0,0.29,rub) * (1.0 - 0.43 * sCoal);
      sAlb = mix(sAlb, tint, cover);
      sRough = mix(sRough, 0.79, cover);
      sWoundH += height * cover;
      sBare *= 1.0 - cover;
      sFilm *= 1.0 - cover;
      sCoal = max(sCoal, soot * cover);
    }
  }
#endif
`;
