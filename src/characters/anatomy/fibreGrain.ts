import type { FibreSpan } from './fibreMotion';

/** These four materials shade their own colour. Use their spare tint bytes
 * for width, distance along the unbroken span, and a stable pattern offset.
 * Both broken tips meet at the old midpoint. Never touch the packed type,
 * the flex coordinates used by heat, or the fractional owner of a cut. */
export function fitGrain(tint: Uint8Array, span: FibreSpan): void {
  if (span.grain === undefined || span.side === undefined) return;
  const pattern = Math.round(255 * span.grain);
  let k = 4 * span.first;
  for (let row = 0; row < span.rows; row++) {
    const t = row / (span.rows - 1);
    const along = Math.round(255 * (span.side === 0 ? t : span.side < 0 ? 0.5 * t : 1 - 0.5 * t));
    for (let col = 0; col < span.width; col++, k += 4) {
      tint[k] = Math.round(255 * col / (span.width - 1));
      tint[k + 1] = along;
      tint[k + 2] = pattern;
    }
  }
}

// The old bind-position projection changed grain as the physical ends
// stretched and rotated. Sample the existing detail map in material space.
export const GRAIN_UV = /* glsl */ `
    bool op2Band = (vSub >= 4 && vSub <= 6) || vSub == 9;
    if (op2Band) {
      float curl = vTint.y * (1.0 - vTint.y) * (vTint.b - 0.5);
      op2Grain = vTint.xy * vec2(0.39, 0.087) + vec2(curl * 0.26 + vTint.b, 0.61 * vTint.b);
    }
`;

export const GRAIN_MATERIAL = /* glsl */ `
    if (op2Band) {
      float across = (vTint.x - 0.5) * 2.0;
      float crown = max(0.0, 1.0 - across * across);
      float grain = smoothstep(0.28, 0.75, fibre);
      float rail = 1.0 - smoothstep(0.067, 0.32, abs(across + (fibre - 0.47) * 0.43 + 0.21));
      float film = crown * (0.41 + 0.59 * grain);
      if (vSub == 4 || vSub == 5) {
        vec3 body = mix(vec3(0.056, 0.0015, 0.003), vec3(0.39, 0.019, 0.012), film);
        if (vSub == 5) body = mix(body, vec3(0.54, 0.19, 0.13), 0.36 * film);
        sAlb = body * (0.57 + 0.47 * vTint.b + 0.34 * grain);
        sLight = 0.30 + 0.23 * crown + 0.10 * t;
      }
      // A round wet crest and narrow longitudinal channels follow the same
      // moving rail. Existing drying and charring still own the final gloss.
      sAlb += vec3(0.15, 0.05, 0.035) * rail * (0.29 + 0.71 * grain) * (1.0 - sDry);
      sHeight = (crown - 0.5) * 0.00073 + (grain - 0.5) * 0.00024 + 0.00009 * rail;
      sRough = mix(0.41, 0.235, min(1.0, film + 0.27 * rail));
    }
`;
