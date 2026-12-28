/**
 * What solid flesh looks like (gore 13): one palette for the cross-sections, for what hangs off them and for the layers
 * under the skin. Nothing in it is black. Depth is drawn by the form, by the light and by layers of different colours
 * lying over each other: a pale skin edge, cream and yellow fat in lobes, muscle in strands from deep red to pink, bone.
 * Blood is a glaze over that, thin on the ridges and pooled in the grooves, never a coat that hides it.
 */
/** Needs `tDetail`. Colours are linear. */
export const FLESH_LOOK = /* glsl */ `
struct Op2Flesh { vec3 alb; float rough; float h; float wet; };
// Blood lying on it: \`lie\` 0 on a ridge to 1 in a groove, \`cover\` how bloody it is.
void op2Glaze(inout Op2Flesh f, float lie, float cover) {
  float k = clamp(smoothstep(0.2, 0.95, lie * 0.75 + cover * 0.45) * cover, 0.0, 0.86);
  f.alb = mix(f.alb, f.alb * vec3(0.86, 0.10, 0.09) + vec3(0.115, 0.0022, 0.003), k);
  f.rough = mix(f.rough, 0.17, k);
  f.wet = max(f.wet, k);
}
// Muscle: \`along\` metres along its fibres, \`across\` metres across them.
Op2Flesh op2Muscle(float along, float across, vec4 micro, vec4 macro) {
  // Bundles about 6 mm across that wander and split, with fibres in them, and never the same width twice.
  float slip = 0.0034 * sin(along * 47.0 + across * 23.0) + 0.0019 * sin(along * 121.0 - across * 71.0 + 1.3);
  vec4 a = texture2D(tDetail, vec2((across + slip) * 7.3 + 0.13, along * 0.62));
  vec4 b = texture2D(tDetail, vec2((across + slip) * 27.0 + 0.37, along * 1.9 + 0.11));
  float strand = smoothstep(0.26, 0.74, a.a * 0.66 + b.r * 0.34);
  float pale = smoothstep(0.60, 0.86, b.a * 0.55 + a.r * 0.45);
  Op2Flesh f;
  f.alb = mix(vec3(0.215, 0.013, 0.014), vec3(0.47, 0.066, 0.053), strand);
  // The thin silver sheath round each bundle, and fat run in between them.
  f.alb = mix(f.alb, vec3(0.63, 0.26, 0.20), pale * 0.46);
  f.alb = mix(f.alb, vec3(0.70, 0.47, 0.23), smoothstep(0.65, 0.78, macro.a * 0.72 + micro.a * 0.28) * 0.42);
  f.rough = mix(0.30, 0.40, strand);
  f.h = (a.a - 0.5) * 0.0030 + (b.r - 0.5) * 0.0007;
  f.wet = 0.35;
  op2Glaze(f, 1.0 - strand, 0.42);
  return f;
}
// Fat: lobes from a grain to a pea across, in clumps, with wet red between them and a thin veined skin over some of it.
Op2Flesh op2Fat(vec2 uv, vec4 micro, vec4 macro) {
  vec2 q = uv + 0.004 * vec2(sin(uv.y * 190.0), sin(uv.x * 170.0 + 1.0));
  vec4 a = texture2D(tDetail, q * 6.5 + 0.21), b = texture2D(tDetail, q * 15.0 + 0.63), c = texture2D(tDetail, q * 1.7 + 0.37);
  float lobe = smoothstep(0.30, 0.66, a.a * 0.55 + b.a * 0.45), clump = smoothstep(0.40, 0.60, c.a);
  Op2Flesh f;
  f.alb = mix(vec3(0.50, 0.115, 0.066), mix(vec3(0.76, 0.47, 0.20), vec3(0.86, 0.66, 0.38), b.r), lobe);
  f.alb = mix(f.alb, vec3(0.40, 0.045, 0.036), (1.0 - clump) * 0.62 * (1.0 - lobe * 0.45));
  // Vessels run over it.
  float vein = 1.0 - smoothstep(0.010, 0.034, abs(texture2D(tDetail, q * vec2(3.1, 2.3) + 0.52).a - 0.5));
  f.alb = mix(f.alb, vec3(0.30, 0.017, 0.030), vein * 0.75);
  f.rough = mix(0.34, 0.24, lobe);
  f.h = (a.a - 0.5) * 0.0052 + (b.a - 0.5) * 0.0018 + vein * 0.0005;
  f.wet = 0.6;
  op2Glaze(f, 1.0 - lobe * 0.8, 0.42 + 0.34 * smoothstep(0.42, 0.62, macro.r * 0.6 + c.r * 0.4));
  return f;
}
// Skin cut through: the skin itself, pale, then its fat, then the dark sheath it lay on. \`v\` 0 outside to 1 underneath.
Op2Flesh op2Section(vec2 at, float u, float v, vec3 own, vec4 micro, vec4 macro) {
  float w = v + (macro.a - 0.5) * 0.20 + (micro.a - 0.5) * 0.07;
  Op2Flesh fat = op2Fat(at, micro, macro), f;
  vec3 derm = mix(vec3(0.30, 0.058, 0.047), vec3(0.62, 0.35, 0.275), smoothstep(0.3, 0.7, micro.r * 0.5 + macro.a * 0.5));
  f.alb = mix(own, derm, smoothstep(0.04, 0.17, w));
  f.rough = mix(0.5, 0.3, smoothstep(0.04, 0.2, w));
  f.h = (micro.a - 0.5) * 0.0007;
  f.wet = 0.3;
  op2Glaze(f, 0.2 + macro.r, 0.8);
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
  vec3 hard = mix(vec3(0.66, 0.54, 0.38), vec3(0.86, 0.78, 0.62), micro.r), marrow = mix(vec3(0.33, 0.035, 0.022), vec3(0.62, 0.23, 0.12), pores);
  float core = smoothstep(0.5, 0.72, v + (micro.g - 0.5) * 0.12);
  f.alb = mix(hard, marrow, core);
  f.rough = mix(0.5, 0.3, core);
  f.h = (pores - 0.5) * 0.0013 * core;
  f.wet = 0.2 + 0.4 * core;
  op2Glaze(f, macro.a, 0.36);
  return f;
}
`;

/**
 * How flesh is lit. This game's nights are blue, and red under blue light is black, so the brightness that reaches it is
 * given back in its own colour, warm; and a little light always gets into it and out again, more where it is thin or
 * turned to the eye. Needs `op2Lit` 0..1 (how open to the air it is) and `op2Char`.
 */
/**
 * Written last: raw flesh marks its pixels in the scene's alpha (over 1; under 1 is a reflection). Light inside a body comes
 * through and off red tissue, so the screen-space shadow in a hole goes to a deep red there (Combine.ts), never to black.
 */
export const FLESH_MARK = '#include <dithering_fragment>\ngl_FragColor.a = 2.0;';

export const FLESH_LIGHT = /* glsl */ `
{
  float raw = 1.0 - op2Char;
  float facing = saturate(dot(normal, normalize(vViewPosition)));
  vec3 lit = (reflectedLight.directDiffuse + reflectedLight.indirectDiffuse) / max(material.diffuseColor, vec3(0.004));
  float lum = min(dot(lit, vec3(0.2126, 0.7152, 0.0722)), 0.62);
  float shade = mix(0.62, 1.0, op2Lit);
  reflectedLight.directDiffuse *= shade; reflectedLight.indirectDiffuse *= shade;
  // A hard lamp a metre away does not bleach it.
  float hot = dot(reflectedLight.directDiffuse / max(material.diffuseColor, vec3(0.02)), vec3(0.2126, 0.7152, 0.0722));
  reflectedLight.directDiffuse /= 1.0 + hot * 0.22;
  vec3 warm = material.diffuseColor * vec3(1.0, 0.84, 0.80);
  reflectedLight.indirectDiffuse += warm * (lum * 0.78 * (0.45 + 0.55 * facing) * shade + (0.045 + 0.065 * facing) * shade) * raw;
  float spec = max(reflectedLight.directSpecular.r, max(reflectedLight.directSpecular.g, reflectedLight.directSpecular.b));
  reflectedLight.directSpecular *= (0.55 + 0.45 * op2Lit) / (1.0 + spec * 1.6);
  reflectedLight.directSpecular += vec3(1.0, 0.86, 0.8) * (pow(facing, 34.0) * op2Wet * (0.05 + lum * 0.24) * raw);
  // Burnt: it gives next to nothing back.
  if (op2Char > 0.0) {
    vec3 all = reflectedLight.directDiffuse + reflectedLight.indirectDiffuse + reflectedLight.directSpecular + reflectedLight.indirectSpecular;
    float bright = dot(all, vec3(0.2126, 0.7152, 0.0722)), keep = mix(1.0, 0.035 * (1.0 - exp(-bright / 0.035)) / max(bright, 1e-5), op2Char);
    reflectedLight.directDiffuse *= keep; reflectedLight.indirectDiffuse *= keep; reflectedLight.directSpecular *= keep; reflectedLight.indirectSpecular *= keep;
  }
}
`;

