/** Height of the broken surface along its local normal. The width, the two
 * shoulders and the wandering floor are shared by the shell and its lining.
 * Coordinates are relative to the cut centre, independent of the actor's pose. */
export function fractureHeight(dx: number, dy: number, dz: number, nx: number, ny: number, nz: number,
  radius: number, length: number, roll: number): number {
  const vertical = Math.abs(nz) < 0.94;
  const inv = 1 / (vertical ? Math.hypot(nx, ny) : Math.hypot(nz, ny));
  const ux = vertical ? ny * inv : 0, uy = vertical ? -nx * inv : nz * inv, uz = vertical ? 0 : -ny * inv;
  const u = (dx * ux + dy * uy + dz * uz) / radius;
  const v = (dx * (ny * uz - nz * uy) + dy * (nz * ux - nx * uz) + dz * (nx * uy - ny * ux)) / radius;
  const a = (roll - 0.5) * (2 * Math.PI), c = Math.cos(a), s = Math.sin(a);
  const pit = Math.min(1, Math.max(0, length / radius * 5 - 1));
  const phase = nx * 4.7 + nz * 3.1 + pit * 5;
  const y = c * v - s * u;
  const x = u * c + v * s + 0.033 * Math.sin(y * 10 + phase) + 0.017 * Math.sin(y * 23 - phase);
  const w = Math.hypot(x, y * pit * 0.78) / (0.335 + 0.045 * pit + 0.07 * y);
  const t = Math.min(1, Math.max(0, w));
  const wall = t * t * (3 - 2 * t);
  const chips = 0.021 * Math.sin(x * 33 + y * 21 + phase) + 0.016 * Math.sin(x * 59 - y * 39);
  return radius * (-0.081 - pit * 0.038 + (0.275 + 0.059 * Math.sin(phase + x * 6)) * wall
    + y * (0.07 - pit * 0.04) + chips * (0.53 + wall));
}

// Keep this in step with fractureHeight, including the fallback basis for front-facing craters.
export const CRANIAL_PROFILE = /* glsl */ `
float op2FractureHeight(vec3 d, vec3 n, float r, float hl, float roll) {
  vec3 across = normalize(abs(n.z) < 0.94 ? vec3(n.y, -n.x, 0.) : vec3(0., n.z, -n.y));
  vec2 uv = vec2(dot(d, across), dot(d, cross(n, across))) / r;
  float a = (roll - 0.5) * 6.2831853;
  float pit = clamp(hl / r * 5. - 1., 0., 1.);
  float phase = n.x * 4.7 + n.z * 3.1 + pit * 5.;
  float y = uv.y * cos(a) - uv.x * sin(a);
  float x = uv.x * cos(a) + uv.y * sin(a) + 0.033 * sin(y * 10. + phase) + 0.017 * sin(y * 23. - phase);
  float w = length(vec2(x, y * pit * 0.78)) / (0.335 + 0.045 * pit + 0.07 * y);
  float wall = smoothstep(0., 1., w);
  float chips = 0.021 * sin(x * 33. + y * 21. + phase) + 0.016 * sin(x * 59. - y * 39.);
  return r * (-0.081 - pit * 0.038 + (0.275 + 0.059 * sin(phase + x * 6.)) * wall
    + y * (0.07 - pit * 0.04) + chips * (0.53 + wall));
}
`;
