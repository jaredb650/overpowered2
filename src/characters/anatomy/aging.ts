import { EXTRA_ALL, EXTRA_FIRE, EXTRA_PARAMS, EXTRA_REOPEN, REOPEN_SITES } from './glsl';
import { WoundKind, WoundRegion, type WoundSpec } from './wounds';

const lifetime = 34;

/** A clock for the thin film on a fresh cut through an already dry surface.
 * Positions live in bind space. The clock runs even on a frozen skeleton.
 * Opening the same spot refreshes it without evicting the other sites. */
export function reopen(data: Float32Array, extras: number, w: WoundSpec, now: number): void {
  if (w.kind > WoundKind.gash || !(w.radius > 0) || data[extras + EXTRA_FIRE * 4 + 7]! <= 0 ||
      data[extras + EXTRA_PARAMS * 4 + 2]! >= 0.5) return;
  const start = extras + EXTRA_REOPEN * 4;
  const mask = w.regions & WoundRegion.all;
  let slot = 0;
  for (let i = 0; i < REOPEN_SITES; i++) {
    const o = start + 4 + 8 * i;
    if ((data[o + 7]! & mask) && data[o + 4]! * w.nx + data[o + 5]! * w.ny + data[o + 6]! * w.nz > 0.75 &&
        (data[o]! - w.cx) ** 2 + (data[o + 1]! - w.cy) ** 2 + (data[o + 2]! - w.cz) ** 2 < 0.025 ** 2) {
      slot = i;
      break;
    }
    if (data[start + i]! < data[start + slot]!) slot = i;
  }
  const o = start + 4 + 8 * slot;
  // End time leaves zero free for an unused slot, including at world time zero.
  data[start + slot] = now + lifetime;
  data[o] = w.cx; data[o + 1] = w.cy; data[o + 2] = w.cz;
  data[o + 3] = Math.min(0.119, 0.036 + 1.85 * w.radius);
  data[o + 4] = w.nx; data[o + 5] = w.ny; data[o + 6] = w.nz;
  data[o + 7] = mask;
}

export function saveReopened(data: Float32Array, extras: number, now: number): Float32Array | undefined {
  const first = extras + EXTRA_REOPEN * 4;
  for (let i = 0; i < REOPEN_SITES; i++) {
    if (data[first + i]! > now) return data.slice(first, extras + EXTRA_ALL * 4);
  }
}

/** Physical response at one fitted root. Read the same four clocks as
 * the material. The result is independent of the camera and the frame rate.
 * Both the contact point and inward normal are in bind space. */
export function drynessAt(data: Float32Array, extras: number, now: number, regions: number,
    x: number, y: number, z: number, nx: number, ny: number, nz: number): number {
  const dry = data[extras + EXTRA_FIRE * 4 + 7] ?? 0;
  if (!(dry > 0) || data[extras + EXTRA_PARAMS * 4 + 2]! >= 0.5) return dry;
  const start = extras + EXTRA_REOPEN * 4;
  let fresh = 0;
  for (let i = 0; i < REOPEN_SITES; i++) {
    const left = data[start + i]! - now;
    if (!(left > 0)) continue;
    const a = start + 4 + 8 * i;
    if (!(data[a + 7]! & regions) || data[a + 4]! * nx + data[a + 5]! * ny + data[a + 6]! * nz < 0.45) continue;
    const dx = x - data[a]!, dy = y - data[a + 1]!, dz = z - data[a + 2]!;
    const depth = Math.abs(dx * nx + dy * ny + dz * nz);
    if (depth >= 0.039) continue;
    const k = Math.min(1, left / 26), wet = k * k * (3 - 2 * k);
    const radius = data[a + 3]! * (0.6 + 0.4 * wet);
    const r = Math.sqrt(dx * dx + dy * dy + dz * dz) / radius;
    if (r >= 1) continue;
    fresh = Math.max(fresh, wet * Math.min(1, (1 - r) / 0.65) * Math.min(1, (0.039 - depth) / 0.027));
  }
  return dry * (1 - fresh);
}

/** One header fetch on dry skin. Reject opposite faces, nearby limbs and
 * parallel layers. The edge spreads through the weave, then dries inward. */
export const REOPEN_MASK = /* glsl */ `
#ifdef OP2_REOPEN
  float liftedFilm = 0.0;
  if (sDry > 0.0 && burn < 0.5) {
    vec4 left = op2Extra(${EXTRA_REOPEN}) - vec4(uImprintTime);
    for (int i = 0; i < ${REOPEN_SITES}; i++) {
      if (left[i] <= 0.0) continue;
      vec4 spot = op2Extra(${EXTRA_REOPEN + 1} + i * 2);
      vec3 rel = vBind - spot.xyz;
      float r2 = dot(rel, rel);
      if (r2 >= spot.w * spot.w) continue;
      vec4 inward = op2Extra(${EXTRA_REOPEN + 2} + i * 2);
      if ((int(inward.w) & vRegion) == 0 || dot(normalize(vBindN), inward.xyz) >= -0.08) continue;
      float d = abs(dot(rel, inward.xyz));
      float lift = 1.0 - smoothstep(0.012, 0.039, d);
      float spread = 0.72 + 0.28 * smoothstep(0.0, 0.85, ${lifetime.toFixed(1)} - left[i]);
      float flood = smoothstep(0.0, 26.0, left[i]);
      float dist = sqrt(r2) / spot.w + 0.28 * (macro.a - 0.5) + 0.16 * (micro.r - 0.5);
      float film = 1.0 - smoothstep(0.35, 1.0, dist / (spread * (0.6 + 0.4 * flood)));
      liftedFilm = max(liftedFilm, film * flood * lift);
    }
    liftedFilm *= sDry;
    sDry -= liftedFilm;
  }
#endif
`;

/** Wet threads catch a narrow highlight even where a dry cut already
 * occupies the same opening. At the margin the weave wicks up a little. */
export const REOPEN_FINISH = /* glsl */ `
#ifdef OP2_REOPEN
  if (liftedFilm > 0.0) {
    float wick = smoothstep(0.33, 0.78, macro.a * 0.55 + micro.r * 0.45 + liftedFilm * 0.24);
    float damp = liftedFilm * max(max(stain, ring), wick * 0.75) * (1.0 - sCoal) * (1.0 - sMetal * 0.6);
    sAlb = mix(sAlb, vec3(0.22, 0.006, 0.008), damp * 0.78);
    sRough = mix(sRough, 0.11, damp);
    sMetal *= 1.0 - damp;
    sBare = max(sBare, damp * 0.52);
  }
#endif
`;
