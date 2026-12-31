/**
 * Numbers keyed over time, joined by one smooth curve: a cubic through the keys, its speed at a key the mean of the two sides,
 * held back where it would overshoot (Fritsch and Butland), so nothing stops at a key unless the key says so. Built once; a
 * sample allocates nothing.
 */
export interface Track {
  readonly n: number;
  /** Numbers a key. */
  readonly width: number;
  readonly t: Float64Array;
  readonly v: Float64Array;
  readonly m: Float64Array;
}

/** `rows[i]` at `times[i]` seconds. `stops[i]`: at rest there. The first and last keys are at rest. */
export function makeTrack(times: readonly number[], rows: readonly (readonly number[])[], stops: readonly boolean[] = []): Track {
  const n = times.length;
  const width = rows[0]!.length;
  const t = Float64Array.from(times);
  const v = new Float64Array(n * width);
  const m = new Float64Array(n * width);
  rows.forEach((row, i) => v.set(row, i * width));
  for (let i = 1; i < n - 1; i++) {
    if (stops[i]) continue;
    const h0 = t[i]! - t[i - 1]!;
    const h1 = t[i + 1]! - t[i]!;
    for (let c = 0; c < width; c++) {
      const a = (v[i * width + c]! - v[(i - 1) * width + c]!) / h0;
      const b = (v[(i + 1) * width + c]! - v[i * width + c]!) / h1;
      m[i * width + c] = a * b <= 0 ? 0 : (3 * (h0 + h1)) / ((2 * h1 + h0) / a + (h1 + 2 * h0) / b);
    }
  }
  return { n, width, t, v, m };
}

export const trackEnd = (T: Track): number => T.t[T.n - 1]!;

/** The numbers at `time` (held at both ends), into `out`. */
export function sampleTrack(T: Track, time: number, out: Float64Array): void {
  let i = 0;
  while (i < T.n - 2 && time > T.t[i + 1]!) i++;
  const h = T.t[i + 1]! - T.t[i]!;
  const u = Math.min(1, Math.max(0, (time - T.t[i]!) / h));
  const u2 = u * u;
  const u3 = u2 * u;
  const a = 2 * u3 - 3 * u2 + 1;
  const b = (u3 - 2 * u2 + u) * h;
  const c = 3 * u2 - 2 * u3;
  const d = (u3 - u2) * h;
  const p = i * T.width;
  const q = p + T.width;
  for (let k = 0; k < T.width; k++) out[k] = a * T.v[p + k]! + b * T.m[p + k]! + c * T.v[q + k]! + d * T.m[q + k]!;
}
