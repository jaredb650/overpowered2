// The live decal and its eventual dry floor tile must describe the same shore.
// Decoding in the vertex shader keeps the angles out of the live pixel loop.
export const POOL_DIRECTIONS = /* glsl */ `
vec2 opNeck(float code) {
  float angle = mod(code, 128.0) * (6.2831853 / 128.0);
  return vec2(cos(angle), sin(angle)) * (floor(code / 128.0) / 31.0);
}

vec4 opNecks(float packedNecks) {
  if (packedNecks <= 0.0) return vec4(0.0);
  return vec4(opNeck(mod(packedNecks, 4096.0)), opNeck(floor(packedNecks / 4096.0)));
}
`;

export const POOL_JOIN = /* glsl */ `
float opJoin(float field, vec2 p, vec2 neck) {
  float reach = length(neck);
  if (reach < 0.001) return field;
  vec2 axis = neck / reach;
  // A smooth union with a tongue of liquid moving towards the other pool.
  float advance = reach * (2.0 - reach);
  float along = clamp(dot(axis, p), 0.0, 0.05 + 0.61 * advance);
  float tongue = 0.08 + 0.15 * advance - length(p - axis * along);
  float h = max(0.14 - abs(tongue - field), 0.0);
  return max(tongue, field) + h * h / 0.56;
}

float opJoined(float field, vec2 p, vec4 necks) {
  return opJoin(opJoin(field, p, necks.xy), p, necks.zw);
}
`;
