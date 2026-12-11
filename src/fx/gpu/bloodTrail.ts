/**
 * Premultiplied blood for both the world crescent and the first-person ribbons.
 * x follows the stroke in seconds, y runs inward from the blade tip. All waves
 * repeat after one second so ribbons can subtract a common whole-second offset.
 */
export const BLOOD_TRAIL_FRAG = /* glsl */ `
vec4 bloodTrail(vec3 clean, float blood, float fade, float x, float y) {
  float aa = clamp(fwidth(y) * 0.65, 0.004, 0.09);
  if (blood <= 0.0) return vec4(clean, 0.0);

  // A pooled lip, thin translucent wash and a strand pulling away from it.
  float phase = x * 6.2831853;
  float swell = sin(phase * 9.0);
  float ripple = sin(phase * 21.0 + 1.2);
  float fine = sin(phase * 47.0 + 0.6);
  float lip = 0.035 + 0.018 * ripple + 0.009 * fine;
  float depth = y - lip;
  float width = 0.27 + 0.085 * swell + 0.045 * ripple + 0.015 * fine;
  float pool = smoothstep(-aa, aa, depth) * (1.0 - smoothstep(width - aa, width + aa, depth));
  float strand = abs(depth - 0.37 - 0.09 * swell - 0.025 * ripple);
  float radius = 0.022 + 0.025 * ripple;
  float thread = 1.0 - smoothstep(radius - aa, radius + aa, strand);

  // Small, tapered beads left in the gaps behind the strand.
  float row = floor(x * 40.0) * (6.2831853 / 40.0);
  float cell = fract(x * 40.0) - 0.5 + 0.18 * sin(row * 9.0);
  float size = 0.041 + 0.023 * sin(row * 17.0);
  vec2 drop = vec2(cell * 0.38, y - 0.60 - 0.12 * sin(row * 12.0) + cell * 0.06);
  float bead = 1.0 - smoothstep(size - aa, size + aa, length(drop) - cell * size);
  float coverage = max(pool, max(thread * 0.85, bead));

  // Dark contour and a cel-shaded red shoulder, with short reflected slivers.
  float shoulder = smoothstep(0.012, 0.045, depth) * (1.0 - smoothstep(0.07, 0.16, depth));
  float wash = smoothstep(0.58, 0.68, depth / width);
  vec3 pigment = mix(vec3(0.12, 0.001, 0.005), vec3(0.58, 0.008, 0.018),
                     max(shoulder, max(wash * 0.48, bead * 0.72)));
  float shine = 0.014 * ripple + 0.009 * fine + 0.004;
  float gloss = 1.0 - smoothstep(shine - aa, shine + aa, abs(depth - 0.051 - 0.014 * swell));
  float spot = 1.0 - smoothstep(0.0, size * 0.40 + aa, length(drop + vec2(0.0, size * 0.42)));
  pigment = mix(pigment, vec3(1.0, 0.76, 0.69), max(gloss * pool, spot * bead));

  float alpha = coverage * smoothstep(0.0, 0.42, fade) * 0.96;
  return mix(vec4(clean, 0.0), vec4(pigment * alpha, alpha), blood);
}
`;
