/** Linear light. Only small pockets of the hottest gas should reach white in the bloom pass. */
export const INCANDESCENCE = /* glsl */ `
vec3 incandescence(float heat) {
  vec3 c = mix(vec3(0.08, 0.005, 0.001), vec3(0.98, 0.088, 0.002), smoothstep(0.0, 0.35, heat));
  c += vec3(0.60, 0.47, 0.018) * smoothstep(0.26, 0.68, heat);
  c += vec3(1.46, 1.52, 0.26) * smoothstep(0.57, 0.91, heat);
  return c + vec3(2.1, 2.3, 1.48) * smoothstep(0.86, 1.2, heat);
}
`;

/** Continuous object-space noise for large plumes viewed from any direction. */
export const FIRE_NOISE = /* glsl */ `
float fireHash(vec3 p) { return fract(sin(dot(p, vec3(17.1, 113.7, 53.3))) * 43758.5453); }
float fireNoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(fireHash(i), fireHash(i + vec3(1.0, 0.0, 0.0)), f.x),
        mix(fireHash(i + vec3(0.0, 1.0, 0.0)), fireHash(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
    mix(mix(fireHash(i + vec3(0.0, 0.0, 1.0)), fireHash(i + vec3(1.0, 0.0, 1.0)), f.x),
        mix(fireHash(i + vec3(0.0, 1.0, 1.0)), fireHash(i + vec3(1.0, 1.0, 1.0)), f.x), f.y),
    f.z
  );
}
float fireFbm(vec3 p) {
  return fireNoise(p) * 0.55 + fireNoise(p * 2.07) * 0.30 + fireNoise(p * 4.21) * 0.15;
}
`;
