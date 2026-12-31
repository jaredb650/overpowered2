/**
 * What solid flesh looks like (gore 13): one palette for the cross-sections, for what hangs off them and for the layers
 * under the skin. All of it is soaked: dark blood red first, and what it is made of second. Depth is drawn by the form, by the light and by layers of different colours
 * lying over each other: a pale skin edge, cream and yellow fat in lobes, muscle in strands from deep red to pink, bone.
 * Blood is a wet glaze over that, thin on the ridges and pooled in the grooves.
 */
/** Needs `tDetail`. Colours are linear. */
export const FLESH_LOOK = /* glsl */ `
struct Op2Flesh { vec3 alb; float rough; float h; float wet; };
// Blood lying on it: \`lie\` 0 on a ridge to 1 in a groove, \`cover\` how bloody it is.
void op2Glaze(inout Op2Flesh f, float lie, float cover) {
  float k = clamp(smoothstep(0.2, 0.95, lie * 0.75 + cover * 0.45) * cover, 0.0, 0.92);
  // A film: it stains what is under it and does not paint it out.
  f.alb = mix(f.alb, f.alb * vec3(0.66, 0.20, 0.18) + vec3(0.026, 0.0007, 0.0010), k);
  f.rough = mix(f.rough, 0.20, k);
  f.wet = max(f.wet, k);
}
// Muscle: \`along\` metres along its fibres, \`across\` metres across them. Four sizes of thing at once, or it is a soft red
// band: bundles 6 mm across, strands of 1.5 mm in them, hair-fine fibres on those, and the pale threads that tie them.
Op2Flesh op2Muscle(float along, float across, vec4 micro, vec4 macro) {
  // Bundles wander and split, and are never the same width twice.
  float slip = 0.0034 * sin(along * 47.0 + across * 23.0) + 0.0019 * sin(along * 121.0 - across * 71.0 + 1.3);
  vec4 a = texture2D(tDetail, vec2((across + slip) * 7.3 + 0.13, along * 0.62));
  vec4 b = texture2D(tDetail, vec2((across + slip) * 31.0 + 0.37, along * 2.3 + 0.11));
  vec4 c = texture2D(tDetail, vec2((across + slip * 0.8) * 83.0 + 0.71, along * 6.4 + 0.33));
  vec4 d = texture2D(tDetail, vec2(across * 23.0 + along * 14.0, along * 19.0 - across * 6.0 + 0.59));
  float strand = smoothstep(0.26, 0.74, a.a * 0.5 + b.r * 0.5), fine = smoothstep(0.30, 0.68, c.a * 0.62 + b.a * 0.38);
  Op2Flesh f;
  f.alb = mix(vec3(0.050, 0.0022, 0.0028), vec3(0.250, 0.021, 0.017), strand * 0.45 + fine * 0.55);
  // Dark where one strand parts from the next.
  float gap = (1.0 - smoothstep(0.20, 0.40, b.a * 0.6 + a.a * 0.4)) * 0.8 + (1.0 - smoothstep(0.24, 0.42, c.r)) * 0.45;
  f.alb *= 1.0 - 0.72 * min(gap, 1.0);
  // The thin silver sheath on the crowns, in broken pale threads along the fibre and a few that cross it, and fat run in between.
  float thread = smoothstep(0.57, 0.72, c.a * 0.5 + b.r * 0.5) * smoothstep(0.35, 0.6, a.r * 0.5 + d.r * 0.5), tie = smoothstep(0.66, 0.78, d.a);
  f.alb = mix(f.alb, vec3(0.48, 0.170, 0.130), thread * 0.78);
  f.alb = mix(f.alb, vec3(0.32, 0.085, 0.065), tie * 0.30);
  f.alb = mix(f.alb, vec3(0.42, 0.235, 0.100), smoothstep(0.64, 0.78, macro.a * 0.6 + micro.a * 0.22 + b.g * 0.18) * 0.42);
  f.rough = mix(0.24, 0.44, fine);
  f.h = (a.a - 0.5) * 0.0024 + (b.a - 0.5) * 0.0010;
  f.wet = 0.35;
  op2Glaze(f, 1.0 - fine * 0.7, 0.50);
  return f;
}
// Fat: lobes from a grain to a pea across, in clumps, with wet red between them and a thin veined skin over some of it.
Op2Flesh op2Fat(vec2 uv, vec4 micro, vec4 macro) {
  vec2 q = uv + 0.004 * vec2(sin(uv.y * 190.0), sin(uv.x * 170.0 + 1.0));
  vec4 a = texture2D(tDetail, q * 6.5 + 0.21), b = texture2D(tDetail, q * 15.0 + 0.63), c = texture2D(tDetail, q * 1.7 + 0.37);
  float lobe = smoothstep(0.30, 0.66, a.a * 0.55 + b.a * 0.45), clump = smoothstep(0.40, 0.60, c.a);
  Op2Flesh f;
  f.alb = mix(vec3(0.20, 0.030, 0.018), mix(vec3(0.58, 0.35, 0.165), vec3(0.70, 0.54, 0.33), b.r), lobe);
  f.alb = mix(f.alb, vec3(0.16, 0.012, 0.010), (1.0 - clump) * 0.62 * (1.0 - lobe * 0.45));
  // Vessels run over it.
  float vein = 1.0 - smoothstep(0.010, 0.034, abs(texture2D(tDetail, q * vec2(3.1, 2.3) + 0.52).a - 0.5));
  f.alb = mix(f.alb, vec3(0.11, 0.004, 0.008), vein * 0.75);
  f.rough = mix(0.34, 0.24, lobe);
  vec4 e = texture2D(tDetail, q * 41.0 + 0.17);
  f.alb *= 0.72 + 0.56 * smoothstep(0.3, 0.7, e.a);
  f.h = (a.a - 0.5) * 0.0052 + (b.a - 0.5) * 0.0018 + vein * 0.0005;
  f.wet = 0.6;
  op2Glaze(f, 1.0 - lobe * 0.8, 0.52 + 0.38 * smoothstep(0.40, 0.60, macro.r * 0.6 + c.r * 0.4));
  return f;
}
// Skin cut through: the skin itself, pale, then its fat, then the dark sheath it lay on. \`v\` 0 outside to 1 underneath.
Op2Flesh op2Section(vec2 at, float u, float v, vec3 own, vec4 micro, vec4 macro) {
  float w = v + (macro.a - 0.5) * 0.20 + (micro.a - 0.5) * 0.07;
  Op2Flesh fat = op2Fat(at, micro, macro), f;
  vec3 derm = mix(vec3(0.15, 0.022, 0.018), vec3(0.36, 0.165, 0.120), smoothstep(0.3, 0.7, micro.r * 0.5 + macro.a * 0.5));
  f.alb = mix(own, derm, smoothstep(0.04, 0.17, w));
  f.rough = mix(0.5, 0.3, smoothstep(0.04, 0.2, w));
  // Pores and creases, with blood lying in them.
  vec4 pore = texture2D(tDetail, at * 23.0 + 0.31), crease = texture2D(tDetail, vec2(at.x * 9.0 + at.y * 5.0, at.y * 13.0) + 0.77);
  f.alb *= 0.62 + 0.76 * smoothstep(0.28, 0.70, pore.a * 0.6 + crease.r * 0.4);
  f.h = (micro.a - 0.5) * 0.0005 + (crease.a - 0.5) * 0.0004;
  f.wet = 0.3;
  op2Glaze(f, 0.2 + macro.r * 0.6 + (1.0 - pore.a) * 0.4, 0.8);
  float into = smoothstep(0.25, 0.37, w);
  f.alb = mix(f.alb, fat.alb, into); f.rough = mix(f.rough, fat.rough, into); f.h = mix(f.h, fat.h, into); f.wet = mix(f.wet, fat.wet, into);
  Op2Flesh red = op2Muscle(v * 0.024, u, micro, macro);
  float out_ = smoothstep(0.68, 0.86, w);
  f.alb = mix(f.alb, red.alb, out_); f.rough = mix(f.rough, red.rough, out_); f.h = mix(f.h, red.h, out_);
  return f;
}
Op2Flesh op2Bone(float v, vec4 micro, vec4 macro) {
  Op2Flesh f;
  float pores = smoothstep(0.36, 0.66, micro.a * 0.7 + macro.r * 0.3);
  vec3 hard = mix(vec3(0.32, 0.27, 0.205), vec3(0.45, 0.43, 0.37), micro.r), marrow = mix(vec3(0.13, 0.010, 0.008), vec3(0.30, 0.080, 0.045), pores);
  float core = smoothstep(0.5, 0.72, v + (micro.g - 0.5) * 0.12);
  f.alb = mix(hard, marrow, core);
  f.rough = mix(0.5, 0.3, core);
  f.h = (pores - 0.5) * 0.0013 * core;
  f.wet = 0.2 + 0.4 * core;
  op2Glaze(f, macro.a, 0.62);
  return f;
}
`;

/**
 * How flesh is lit: by what reaches it. This game's nights are blue, and red under blue light is black, so a third of the
 * brightness that reaches it is given back in its own colour; nothing glows that no light falls on. Needs `op2Lit` 0..1 (how
 * open to the air it is, `op2Sky`) and `op2Char`.
 */
/**
 * Written last: raw flesh marks its pixels in the scene's alpha (over 1; under 1 is a reflection). Light inside a body comes
 * off red tissue, so the screen-space shadow in a hole goes by way of a deep red there (Combine.ts).
 */
export const FLESH_MARK = '#include <dithering_fragment>\ngl_FragColor.a = 2.0;';

export const FLESH_LIGHT = /* glsl */ `
{
  float raw = 1.0 - op2Char;
  float facing = saturate(dot(normal, normalize(vViewPosition)));
  vec3 lit = (reflectedLight.directDiffuse + reflectedLight.indirectDiffuse) / max(material.diffuseColor, vec3(0.004));
  float lum = min(dot(lit, vec3(0.2126, 0.7152, 0.0722)), 0.62);
  float shade = op2Lit * 0.47;
  // Blood keeps its red under a blue sky.
  reflectedLight.directDiffuse *= mix(vec3(1.0), vec3(1.10, 0.80, 0.66), op2Wet > 0.0 ? 1.0 : 0.0); reflectedLight.indirectDiffuse *= mix(vec3(1.0), vec3(1.10, 0.80, 0.66), op2Wet > 0.0 ? 1.0 : 0.0);
  reflectedLight.indirectSpecular *= vec3(1.0, 0.70, 0.64) * op2Lit;
  reflectedLight.directDiffuse *= shade; reflectedLight.indirectDiffuse *= shade;
  // A hard lamp a metre away does not bleach it.
  float hot = dot(reflectedLight.directDiffuse / max(material.diffuseColor, vec3(0.02)), vec3(0.2126, 0.7152, 0.0722));
  reflectedLight.directDiffuse /= 1.0 + hot * 0.22;
  vec3 warm = material.diffuseColor * vec3(1.0, 0.84, 0.80);
  reflectedLight.indirectDiffuse += warm * (lum * 0.34 * (0.45 + 0.55 * facing) * shade + (0.006 + 0.014 * facing) * (0.3 + 0.7 * shade)) * raw;
  float spec = max(reflectedLight.directSpecular.r, max(reflectedLight.directSpecular.g, reflectedLight.directSpecular.b));
  reflectedLight.directSpecular *= vec3(1.0, 0.74, 0.70) * op2Lit / (1.0 + spec * 0.7);
  reflectedLight.directSpecular += vec3(1.0, 0.86, 0.8) * (pow(facing, 34.0) * op2Wet * (0.02 + lum * 0.30) * raw * shade);
  // Burnt: it gives next to nothing back.
  if (op2Char > 0.0) {
    vec3 all = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + reflectedLight.directSpecular + reflectedLight.indirectSpecular;
    float bright = dot(all, vec3(0.2126, 0.7152, 0.0722)), keep = mix(1.0, 0.035 * (1.0 - exp(-bright / 0.035)) / max(bright, 1e-5), op2Char);
    reflectedLight.directDiffuse *= keep; reflectedLight.indirectDiffuse *= keep; reflectedLight.directSpecular *= keep; reflectedLight.indirectSpecular *= keep;
  }
}
`;

