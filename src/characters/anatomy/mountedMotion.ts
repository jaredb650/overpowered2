/**
 * A second, softer displacement at each node of the active torso. The frame
 * carries it on a damped spring. A sudden change in direction moves the
 * frame first. A follow-up contact changes its target, never its velocity.
 * Positions are relative to the rest shape, velocities in metres per 120 Hz
 * step. These masses do not drive the skeleton or the damage calculation.
 */
export function followFrame(motion: Float32Array, frame: Float32Array, scale: number): void {
  const limit = 0.012 * scale;
  for (let i = 0, j = 0; i < frame.length; i += 4, j += 6) {
    const support = frame[i + 3];
    if (!support) {
      motion.fill(0, j, j + 6);
      continue;
    }
    // Reduced support makes the tether more compliant. Keep speed and
    // stretch bounded under repeated abrupt reversals of the outer grid.
    const spring = 0.065 + 0.05 * support;
    for (let d = 0; d < 3; d++) {
      const k = j + d;
      const v = 0.83 * motion[k + 3] + (frame[i + d] - motion[k]) * spring;
      motion[k + 3] = v;
      motion[k] += v;
    }
    const x = motion[j] - frame[i], y = motion[j + 1] - frame[i + 1], z = motion[j + 2] - frame[i + 2];
    const r2 = x*x + y*y + z*z;
    if (r2 <= limit * limit) continue;
    const f = limit / Math.sqrt(r2);
    // An extended tether removes only outward speed. Preserve sliding.
    const out = Math.max(0, x*motion[j + 3] + y*motion[j + 4] + z*motion[j + 5]) / r2;
    motion[j] = frame[i] + x*f;
    motion[j + 1] = frame[i + 1] + y*f;
    motion[j + 2] = frame[i + 2] + z*f;
    motion[j + 3] -= x*out;
    motion[j + 4] -= y*out;
    motion[j + 5] -= z*out;
  }
}

// Only the draw copy is packed. The solver retains support in w. Negative
// words are reserved for cut planes. Keep such corners pinned to the bank,
// including those carrying a junction of more than one cut. A positive
// 24-bit integer fits exactly in the existing float texture.
const UNITS = 8192;
const quantize = (x: number) => Math.max(1, Math.min(255, 128 + Math.round(x)));

export function packMounted(data: Float32Array, base: number, motion: Float32Array, frame: Float32Array, fade: number): void {
  const gain = UNITS * fade;
  for (let i = 0, j = 0; i < frame.length; i += 4, j += 6) {
    const at = base + i + 3;
    if (data[at] <= 0) continue;
    const x = quantize((motion[j] - frame[i]) * gain);
    const y = quantize((motion[j + 1] - frame[i + 1]) * gain);
    const z = quantize((motion[j + 2] - frame[i + 2]) * gain);
    if (x !== 128 || y !== 128 || z !== 128) data[at] = x | (y << 8) | (z << 16);
  }
}

/** Apply the relative travel before the ordinary cut-aware interpolation.
 * The interior already samples all eight vec4s. No second field lookup. */
export const MOUNTED_VERTEX = /* glsl */ `
vec3 op2Node(vec4 point) {
  #ifdef OP2_MOUNTED
  if (op2Follow > 0.0 && point.w > 1.0) {
    int q = int(point.w);
    vec3 lag = vec3(float(q & 255), float((q >> 8) & 255), float(q >> 16)) - 128.0;
    return point.xyz + lag * (op2Follow / ${UNITS.toFixed(1)});
  }
  #endif
  return point.xyz;
}
`;
