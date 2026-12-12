/** Shared by exposed anatomy and the execution/stump material. Sample in rest space. */
export const TISSUE_NOISE = /* glsl */ `
float stumpHash(vec3 p) {
  p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3));
  p *= 17.0;
  return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float stumpNoise(vec3 x) {
  vec3 i = floor(x);
  vec3 f = fract(x);
  f = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(stumpHash(i), stumpHash(i + vec3(1, 0, 0)), f.x), mix(stumpHash(i + vec3(0, 1, 0)), stumpHash(i + vec3(1, 1, 0)), f.x), f.y),
    mix(mix(stumpHash(i + vec3(0, 0, 1)), stumpHash(i + vec3(1, 0, 1)), f.x), mix(stumpHash(i + vec3(0, 1, 1)), stumpHash(i + vec3(1, 1, 1)), f.x), f.y),
    f.z) * 2.0 - 1.0;
}
float brainGroove(vec3 p, float warp) {
  float fold = 1.0 - abs(stumpNoise(p * vec3(78.0, 64.0, 78.0) + warp * 1.6));
  return smoothstep(0.74, 0.95, fold);
}
`;
