/** Head-local coordinates, in metres. A dark stain spreads in the cloth behind the
 * advancing bead. The narrower wet channel on top catches the light as the head turns. */
export const FACE_BLOOD_PARS = /* glsl */ `
uniform vec2 uFaceAge;
vec2 faceRun(vec2 p, vec2 source, float age, float speed, float reach, float width, float slant, float grain) {
  float down = source.y - p.y;
  float lead = min(reach, 0.012 + age * speed) - down;
  float x = p.x - source.x - down * slant;
  x += 0.0017 * sin(p.y * 142.0 + source.x * 240.0) + grain * 0.0031;
  float wet = smoothstep(-0.008, 0.003, down) * smoothstep(-0.004, 0.002, lead);
  float radius = width * (1.0 + 0.68 * grain + 0.85 * exp(-abs(lead) * 245.0));
  float wick = radius + 0.006 * smoothstep(0.0, 0.085, lead);
  float stain = 1.0 - smoothstep(wick * 0.6, wick + 0.003, abs(x));
  float stream = 1.0 - smoothstep(radius * 0.55, radius + 0.0007, abs(x));
  return wet * vec2(stain, stream);
}
`;

export const FACE_BLOOD_COLOR = /* glsl */ `
{
  vec3 p = vStumpAt;
  if (p.z > 0.026 && p.y < 0.13) {
    float grain = stumpNoise(vec3(p.x * 260.0, p.y * 95.0, p.z * 28.0));
    vec2 flow = faceRun(p.xy, vec2(0.028, 0.086), uFaceAge.x, 0.247, 0.112, 0.0033, 0.024, grain);
    flow = max(flow, faceRun(p.xy, vec2(0.049, 0.088), uFaceAge.x, 0.157, 0.058, 0.0017, 0.143, grain));
    flow = max(flow, faceRun(p.xy, vec2(-0.006, 0.074), uFaceAge.x, 0.149, 0.083, 0.0021, -0.096, grain));
    if (uFaceAge.y >= 0.0) {
      flow = max(flow, faceRun(p.xy, vec2(-0.033, 0.104), uFaceAge.y, 0.31, 0.127, 0.0036, -0.060, grain));
      flow = max(flow, faceRun(p.xy, vec2(-0.057, 0.078), uFaceAge.y, 0.20, 0.067, 0.0018, -0.09, grain));
      flow = max(flow, faceRun(p.xy, vec2(0.008, 0.061), uFaceAge.y, 0.196, 0.062, 0.0025, 0.19, grain));
    }
    // Spatter lands at impact. The cloth wicks outwards from the cut behind it.
    float fleck = stumpNoise(p * 346.0);
    float spread = length((p.xy - vec2(0.026, 0.070)) * vec2(0.89, 1.34)) - 0.021 * min(1.0, uFaceAge.x * 2.5);
    if (uFaceAge.y >= 0.0) {
      spread = min(spread, length(p.xy - vec2(-0.032, 0.062)) - 0.026 * min(1.0, uFaceAge.y * 2.8));
    }
    float soak = 1.0 - smoothstep(0.020, 0.042, spread - grain * 0.019 - fleck * 0.008);
    float spots = smoothstep(0.64, 0.84, fleck + 0.18 * grain) * (1.0 - smoothstep(0.042, 0.083, spread));
    // Keep the tiny spray flat so it doesn't sparkle as the head moves.
    float channel = flow.y;
    flow = max(flow, vec2(soak, spots));
    flow *= smoothstep(0.026, 0.058, p.z) * (1.0 - uStumpChar);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.105, 0.0015, 0.004) * (1.0 + 0.55 * grain), flow.x * 0.78);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36, 0.003, 0.007) * (0.88 + 0.38 * grain + 0.25 * fleck), flow.y);
    stumpWet = max(stumpWet, max(0.52 * flow.x, flow.y));
    stumpHeight += min(channel, flow.y) * 0.68;
  }
}
`;
