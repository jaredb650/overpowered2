import { Family } from '../../gore/damageFamily';
import { Gore6 } from '../../core/gore6';
import { EXTRA_IDENTITY } from './glsl';
import { SWEEP_LIMIT, SWEEP_RATE } from './traverse';

const OPENING = /* glsl */ `
    float h2 = max(dot(t1.xyz, t1.xyz), 0.0001);
    float t = clamp(0.5 + 0.5 * dot(vBind - t0.xyz, t1.xyz) / h2, 0.0, 1.0);
    float elapsed = age - t * min(${SWEEP_LIMIT}, sqrt(h2) * ${SWEEP_RATE});
    float aperture = 0.14 + 0.86 * smoothstep(-0.007, 0.028, elapsed);`;

/** The first frame scores the entire measured contact. The fitted lining
 * and the exterior follow the same moving front as the loaded grid.
 * Older adjacent openings keep their original, independent coverage. */
export const CUT_PROGRESS = !Gore6.traverse ? '' : /* glsl */ `
#if defined(OP2_CUT_BANKS) && defined(OP2_RESPONSE)
  if (kind == OP2_GASH && dist < t1.w + 0.04) {
    vec4 pass = op2Extra(${EXTRA_IDENTITY} + i);
    float age = uImprintTime - pass.w;
    if (age >= 0.0 && age < ${Gore6.wicking ? '0.52' : '0.075'} && int(pass.z) == ${Family.edge} && (int(pass.z * 2048.0) & 128) != 0) {
      ${OPENING}
      if (age < 0.075) radius *= aperture;
      #ifdef OP2_WICKING
      // The lining darkens after each station opens, in the same order.
      // A return has no sweep flag and keeps the previous film.
      wick = 0.15 + 0.85 * smoothstep(0.016, 0.46, elapsed);
      #endif
    }
  }
#endif
`;

/** The fitted cross section would otherwise sit at its final width
 * outside the moving edges. Pinch its two banks together in bind space.
 * Only lining vertices are tagged, never the exposed hard interior. */
export const CUT_LINING = !Gore6.traverse ? '' : /* glsl */ `
  if (vPart == OP2_LOOSE && fract(aFibre.z) > 0.0) {
    vFibre.z = floor(aFibre.z);
    #if defined(OP2_CUT_BANKS) && defined(OP2_RESPONSE)
    int site = int(fract(aFibre.z) * 128.0) - 1;
    if (site >= 0 && site < op2Count) {
      vec4 pass = op2Extra(${EXTRA_IDENTITY} + site);
      float age = uImprintTime - pass.w;
      if (age >= 0.0 && age < 0.075 && int(pass.z) == ${Family.edge} && (int(pass.z * 2048.0) & 128) != 0) {
        int base = OP2_WOUND_BASE + site * OP2_WOUND_TEXELS;
        vec4 t0 = op2Extra(base), t1 = op2Extra(base + 1);
        vec3 axis = op2Extra(base + 2).xyz;
        axis /= max(length(axis), 0.0001);
        ${OPENING}
        vec3 delta = position - t0.xyz;
        vec3 lateral = delta - axis * dot(delta, axis) - t1.xyz * (dot(delta, t1.xyz) / h2);
        transformed += (axis * 0.006 - lateral) * (1.0 - aperture);
      }
    }
    #endif
  }
`;

/** The existing wound loop selects the nearest surface patch. Read its one
 * extra texel after the loop so a pellet volley does not run a shader per
 * pellet. Silhouette, cut depth, inner wall and the far program stay intact. */
export const IMPRINT_BEGIN = /* glsl */ `
#ifdef OP2_IMPRINT
  float imprintDistance = 2.32;
  int imprintSlot = -1;
  vec3 imprintAxis = vec3(0.0), imprintOffset = vec3(0.0);
  float imprintRadius = 0.0;
#endif
`;

export const IMPRINT_FIND = /* glsl */ `
#ifdef OP2_IMPRINT
  if (dot(sN, axis) < -0.12 && abs(along) < 0.065 + t1.w * 0.32 && past < 0.01) {
    float width = kind == OP2_GASH ? max(radius, 0.004) : max(t1.w, 0.016);
    float proximity = (dist + past * 3.0) / width;
    if (proximity <= imprintDistance) {
      imprintSlot = i;
      imprintAxis = axis;
      imprintRadius = max(t1.w, 0.012);
      imprintDistance = proximity;
      imprintOffset = vBind - t0.xyz;
    }
  }
  // A road impact uses a non-cutting slot solely to anchor the scrape.
  // Suppress the ordinary graze's much larger fallback blood projection.
  if (kind == OP2_GRAZE && int(op2Extra(${EXTRA_IDENTITY} + i).z) == ${Family.vehicle}) continue;
#endif
`;

/** Work in the surface tangent plane. Each response changes both colour and
 * relief. The clock controls the movement of the leading edge, never the
 * presence of the hole or the instant the actor was hit. */
export const IMPRINT_FINISH = /* glsl */ `
#ifdef OP2_IMPRINT
if (imprintSlot >= 0) {
  vec4 mark = op2Extra(${EXTRA_IDENTITY} + imprintSlot);
  int family = int(mark.z);
  #ifdef OP2_RESPONSE
  // Broad residues have their own selector so a later conventional
  // contact can chip them locally and still keep its familiar profile.
  #ifdef OP2_RESPONSE_HEAT
  if (family >= ${Family.blast}) family = 0;
  #else
  if (family >= ${Family.blast} && family != ${Family.heat}) family = 0;
  #endif
  #endif
  if (family != 0) {
    float age = max(0.0, uImprintTime - mark.w);
    float repeatHit = floor(fract(mark.z) * 8.0) / 3.0;
    vec3 a = imprintAxis;
    vec3 b = normalize(cross(a, abs(a.y) < 0.9 ? vec3(0.,1.,0.) : vec3(1.,0.,0.)));
    vec3 t = b * mark.x + cross(a, b) * mark.y;
    vec2 uv = vec2(dot(imprintOffset, t), dot(imprintOffset, cross(a, t))) / imprintRadius;
    float r = length(uv);
    float grainEdge = tear * 0.24 + tearBig * 0.13;
    float rag = r + grainEdge;
    float mask = 0.0, rise = 0.0, polish = 0.7;
    vec3 tint = vec3(0.0);
    float fading = 1.0 - smoothstep(1.85, 2.3, imprintDistance);
    float thread = smoothstep(0.45, 0.76, micro.g + tear * 0.15);
    if (family == ${Family.rapid}) {
      // A wiped crescent with a pinched tail. A tight burst pulls the
      // broken threads into a wider, progressively wet comb.
      float drag = 0.28 + repeatHit * 0.52;
      float d = length(vec2(uv.x - drag * 0.61, uv.y * 1.09)) + grainEdge * 0.6;
      float tip = 1.06 + drag * smoothstep(0.016, 0.099, age);
      float lip = 1.0 - smoothstep(0.035, 0.19, abs(d - tip));
      lip *= smoothstep(-0.67, 0.61, uv.x + grainEdge + 0.35 * thread);
      float wipe = (1.0 - smoothstep(1.0, tip + 0.11, d)) * smoothstep(0.62, 1.05, r);
      tint = mix(vec3(0.036,0.008,0.009), vec3(0.45,0.25,0.14), lip * (0.4 + 0.6 * thread));
      mask = max(lip * 0.84, wipe * 0.75);
      rise = lip * 0.0015 - wipe * 0.00085;
      polish = mix(0.58, 0.18, repeatHit);
    } else if (family == ${Family.heavy}) {
      // Thick folded tongues around a deep strike. A few broad shears
      // advance between them, then the pale ridges slump.
      float turn = atan(uv.y, uv.x + 0.00001);
      float tongue = sin(turn * 5.0 + grainEdge * 3.1 + mark.x) + 0.54 * sin(turn * 9.0 + mark.y + 0.28 * r);
      float progress = smoothstep(0.012, 0.149, age);
      float crest = 1.16 + (tongue * 0.28 + 0.22 + repeatHit * 0.22) * progress;
      float fold = 1.0 - smoothstep(0.025, 0.23, abs(rag - crest));
      float split = smoothstep(0.68, 1.08, tongue) * (1.0 - smoothstep(crest, crest + 0.49, rag));
      tint = mix(vec3(0.38,0.138,0.08) * (0.43 + thread * 0.57), vec3(0.026,0.004,0.006), split);
      mask = max(split, fold * 0.86) * smoothstep(0.62, 0.97, r);
      rise = fold * (0.003 + 0.004 * (1.0 - smoothstep(0.1,0.46,age))) - split * 0.005;
      polish = 0.34;
    } else if (family == ${Family.spread}) {
      // Frayed, pitted collar at each distinct landing. Soak through
      // the intervening pattern as neighbouring contacts accumulate.
      vec2 p = uv * 2.1 + mark.xy + vec2(tear, tearBig) * 0.27;
      vec2 cell = floor(p);
      vec2 jitter = fract(sin(vec2(dot(cell, vec2(17.1,43.1)),dot(cell,vec2(71.3,27.72)))) * 1891.2) - 0.5;
      float pits = length(fract(p) - 0.5 - jitter * 0.64);
      float soak = smoothstep(0.016, 0.26, age) * (0.16 + repeatHit * 0.57);
      float cup = 1.0 - smoothstep(0.12, 0.31 + 0.10 * repeatHit, pits);
      float mat = smoothstep(0.74,1.03,rag) * (1.0 - smoothstep(1.4,1.74 + soak,rag));
      mask = mat * max(cup, soak);
      tint = mix(vec3(0.34,0.084,0.04), vec3(0.035,0.004,0.003), cup);
      rise = mat * (0.001 - cup * 0.003);
      polish = 0.65 - soak * 0.57;
    } else if (family == ${Family.blunt}) {
      // Broad compression blanches, recoils and darkens from its rim.
      float d = length(uv * vec2(0.91, 1.24)) + grainEdge;
      float bloom = smoothstep(0.05, 0.72, age);
      float bruiseRim = 1.0 - smoothstep(0.05, 0.44, abs(d - (0.58 + 0.37 * bloom)));
      float soft = 1.0 - smoothstep(0.36,1.2 + repeatHit * 0.21,d);
      mask = max(soft, bruiseRim * (0.95 + tear * 0.15));
      tint = mix(vec3(0.22,0.125,0.105), mix(vec3(0.07,0.012,0.023), vec3(0.016,0.004,0.019), bruiseRim), bloom);
      rise = 0.0016 * bruiseRim - soft * mix(0.009,0.001,smoothstep(0.018,0.2,age));
      polish = 0.47;
    } else if (family == ${Family.edge}) {
      // Score beside the slot, rising on its leading lip and tapering
      // toward both ends. A wet reflection follows the line of the cut.
      float lane = imprintDistance + tear * 0.063;
      float peak = 1.0 - smoothstep(0.038,0.19,abs(lane - 1.14));
      float score = 1.0 - smoothstep(0.06,0.21,abs(lane - 1.38 - repeatHit * 0.12));
      float path = uv.x * 0.07;
      float sweep = 1.0 - smoothstep(0.025,0.29,abs(path + 1.23 - age * 12.0));
      float lead = step(0.0, uv.y);
      mask = max(peak * (0.33 + 0.56 * lead), score * (0.62 + 0.19 * thread));
      tint = mix(vec3(0.045,0.003,0.009), vec3(0.54,0.165,0.078) + vec3(0.34) * sweep, peak);
      rise = peak * (0.001 + 0.0018 * lead) - score * 0.0017;
      polish = 0.14;
    #ifndef OP2_RESPONSE
    } else if (family == ${Family.blast}) {
      // Radial fans: scorched heels and pale shredded ends settle back
      // behind a short wave of heat.
      float turn = atan(uv.y, uv.x + 0.00001);
      float spokes = sin(turn * 13.0 + mark.x + tear * 1.38) + 0.67 * sin(turn * 23.0 + mark.y + grainEdge * 2.0);
      float fan = smoothstep(-0.45,0.95,spokes);
      float front = 0.36 + (0.38 + 0.14 * sin(3.0 * turn + mark.y) + fan * 0.21) * smoothstep(0.008,0.19,age);
      float dust = 1.0 - smoothstep(front - 0.21, front + 0.11, rag + grainEdge * 1.7);
      float peeled = smoothstep(front - 0.36, front, rag) * (0.16 + thread * 0.84);
      mask = dust * mix(0.96, 0.55 + fan * 0.26 + thread * 0.16, smoothstep(0.22,0.86,r));
      tint = mix(vec3(0.013,0.008,0.006),vec3(0.46,0.25,0.105),peeled);
      rise = (peeled * 0.003 - fan * 0.002) * dust * smoothstep(0.16,0.55,r);
      sGlow += vec3(1.25,0.21,0.028) * peeled * dust * (1.0 - smoothstep(0.08,0.41,age));
      polish = 0.88;
    #endif
    #ifndef OP2_RESPONSE_HEAT
    } else if (family == ${Family.heat}) {
      // An advancing crust separates into islands. The ridges curl up,
      // lose their heat, then leave a permanent rough charcoal shell.
      float creep = smoothstep(0.008,0.8,age);
      float spread = 0.66 + creep * 0.64 + repeatHit * 0.22;
      float crust = 1.0 - smoothstep(spread - 0.23, spread + 0.13, rag + grainEdge * 1.2);
      float split = op2Crack(macro, micro);
      float rim = smoothstep(spread - 0.38, spread, rag);
      float hot = (1.0 - smoothstep(0.2,1.56,age)) * crust * max(rim * (0.36 + 0.62 * thread),split);
      tint = mix(vec3(0.018,0.012,0.009),vec3(0.18,0.075,0.027),max(split, rim * thread));
      mask = crust;
      rise = crust * (0.0025 * (1.0 - split * 2.0) + rim * 0.003);
      sGlow += vec3(2.2,0.4,0.035) * hot;
      polish = 0.95;
    #endif
    #ifndef OP2_RESPONSE
    } else if (family == ${Family.energy}) {
      // A bright fork runs away from an ionised glass core. The same
      // tracks go dark and reflective when the discharge dies.
      float turn = atan(uv.y, uv.x + 0.00001);
      float zig = abs(sin(turn * 3.0 + sin(r * 13.0 + mark.x) * 0.24 + grainEdge * 1.95));
      float bolts = 1.0 - smoothstep(0.035,0.19,zig * max(0.5,r));
      float glass = 1.0 - smoothstep(0.78,1.06,rag);
      float arc = bolts * (1.0 - smoothstep(1.45,2.18,rag)) * smoothstep(0.0,0.054 + 0.025 * r,age);
      float charge = 1.0 - smoothstep(0.058,0.42,age);
      mask = max(glass,arc);
      tint = mix(vec3(0.02,0.027,0.046),vec3(0.24,0.38,0.42),arc);
      rise = 0.0009 * glass - arc * 0.002;
      sGlow += vec3(0.32,1.9,2.7) * charge * max(arc,glass * 0.72);
      polish = 0.088;
    } else if (family == ${Family.vehicle}) {
      // The projected travel direction is the long axis of a pair of
      // scraped lanes, with staggered diagonal ridges crossing the grit.
      float drag = smoothstep(0.003,0.23,age);
      float side = abs(uv.y + grainEdge * 0.08);
      float lane = smoothstep(0.035,0.105,side) * (1.0 - smoothstep(0.51,0.74,side));
      float bars = abs(fract((uv.x + side * 0.57 + grainEdge * 0.13) * 3.9) - 0.5);
      float tread = smoothstep(0.069, 0.16, bars);
      float scuff = smoothstep(0.34,0.57,side) * thread;
      float span = smoothstep(-1.18,-0.63,uv.x + grainEdge) * (1.0 - smoothstep(0.17 + drag,0.56 + drag,uv.x + grainEdge));
      float track = lane * max(0.32, tread - 0.13 * thread);
      float rub = (1.0 - smoothstep(0.44,0.93,side + grainEdge)) * 0.58;
      mask = span * max(rub, track);
      tint = mix(vec3(0.11,0.023,0.018),vec3(0.018,0.013,0.012),track);
      tint = mix(tint,vec3(0.39,0.22,0.106), scuff * 0.63);
      rise = span * lane * (0.002 - tread * 0.005);
      polish = 0.84;
    #endif
    }
    float cover = clamp(mask * fading, 0.0, 1.0);
    if (family != ${Family.heat} && family != ${Family.energy} && family != ${Family.blast}) cover *= 1.0 - wCooked;
    // Keep dry marks from picking up the extra red light intended for wet
    // material. Use the existing ceiling for char under a bright lamp.
    if (family == ${Family.heat} || family == ${Family.blast} || family == ${Family.energy}) {
      float soot = family == ${Family.heat} ? 0.93 - 0.37 * op2Crack(macro, micro)
        : family == ${Family.blast} ? 0.78 : 0.84 - 0.38 * smoothstep(0.6,1.0,r);
      sCoal = max(sCoal, cover * soot);
    } else if (family == ${Family.blunt} || family == ${Family.vehicle}) {
      sCoal = max(sCoal, cover * 0.88);
    }
    sBare *= 1.0 - cover;
    sAlb = mix(sAlb, tint, cover);
    sRough = mix(sRough, polish, cover);
    sWoundH += rise * cover;
  }
}
#endif
`;
