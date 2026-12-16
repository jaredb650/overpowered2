/** Offscreen copy of one RG8 coverage/age layer. Sparse marks keep every
 * texel. A full layer keeps its exact footprint and shares a wet clock
 * across each 2×2. Both formats fit within 32 KiB at 256² and read only
 * the CPU-side array. */
export interface SettledPaint {
  at: number;
  pixels: Uint16Array | Uint8Array;
}

const runs = new Uint16Array(16384);
// Zero means untouched, even across UV seams. Spend the other seven
// codes on the thin edge, soaked cloth and saturated regions.
const ink = [0,10,43,83,125,169,212,255] as const;
const codes = Uint8Array.from({ length:256 }, (_,i) => {
  if (!i) return 0;
  let best = 1;
  for (let k = 2; k < ink.length; k++) if (Math.abs(i - ink[k]!) < Math.abs(i - ink[best]!)) best = k;
  return best;
});

export function packPaint(rg: Uint8Array, base: number, side: number, at: number): SettledPaint | undefined {
  const end = side * side;
  let n = 0, stop = 0;
  while (stop < end) {
    while (stop < end && !rg[base + 2 * stop]) stop++;
    if (stop >= end) break;
    const start = stop;
    if (n + 3 > runs.length) break;
    runs[n++] = start;
    const length = n++;
    while (stop < end && n < runs.length) {
      const p = base + 2 * stop;
      if (!rg[p]) break;
      runs[n++] = rg[p]! | rg[p + 1]! << 8;
      stop++;
    }
    runs[length] = stop - start;
    if (n === runs.length) break;
  }
  if (stop === end) return n ? { at, pixels: runs.slice(0, n) } : undefined;
  const pixels = new Uint8Array(end / 2);
  let out = 0;
  const row = 2 * side;
  for (let y = 0; y < side; y += 2) {
    for (let x = 0; x < side; x += 2) {
      const p = base + y * row + 2 * x;
      const a = rg[p]!, b = rg[p + 2]!, c = rg[p + row]!, d = rg[p + row + 2]!;
      const total = a + b + c + d;
      if (!total) { out += 2; continue; }
      const wet = a * rg[p + 1]! + b * rg[p + 3]! + c * rg[p + row + 1]! + d * rg[p + row + 3]!;
      const value = codes[a]! | codes[b]! << 3 | codes[c]! << 6 | codes[d]! << 9 | Math.round(wet / (17 * total)) << 12;
      pixels[out++] = value;
      pixels[out++] = value >>> 8;
    }
  }
  return { at, pixels };
}

/** Destination is a freshly acquired, cleared layer. Match the pool's
 * four brightness steps per second, even across a long absence. */
export function unpackPaint(saved: SettledPaint, rg: Uint8Array, base: number, side: number, now: number,
  bounds: { minFreshByte: number; maxFreshByte: number; hasFresh: boolean }): void {
  const { pixels } = saved;
  const fade = Math.max(0, Math.floor((now - saved.at) * 4));
  let lo = 2 * side * side, hi = -1;
  if (pixels instanceof Uint16Array) {
    for (let i = 0; i < pixels.length;) {
      let p = 2 * pixels[i++]!;
      for (let n = pixels[i++]!; n > 0; n--, p += 2) {
        const v = pixels[i++]!;
        rg[base + p] = v & 255;
        if ((v >>> 8) <= fade) continue;
        rg[base + p + 1] = (v >>> 8) - fade;
        lo = Math.min(lo, p + 1);
        hi = p + 1;
      }
    }
  } else {
    let i = 0;
    const row = 2 * side;
    for (let y = 0; y < side; y += 2) {
      for (let x = 0; x < side; x += 2) {
        const v = pixels[i++]! | pixels[i++]! << 8;
        if (!v) continue;
        const p = y * row + 2 * x, z = base + p;
        rg[z] = ink[v & 7]!;
        rg[z + 2] = ink[(v >>> 3) & 7]!;
        rg[z + row] = ink[(v >>> 6) & 7]!;
        rg[z + row + 2] = ink[(v >>> 9) & 7]!;
        const fresh = (v >>> 12) * 17 - fade;
        if (fresh <= 0) continue;
        if (rg[z]) rg[z + 1] = fresh;
        if (rg[z + 2]) rg[z + 3] = fresh;
        if (rg[z + row]) rg[z + row + 1] = fresh;
        if (rg[z + row + 2]) rg[z + row + 3] = fresh;
        lo = Math.min(lo, p + 1);
        hi = p + row + 3;
      }
    }
  }
  bounds.minFreshByte = lo;
  bounds.maxFreshByte = hi;
  bounds.hasFresh = hi >= lo;
}
