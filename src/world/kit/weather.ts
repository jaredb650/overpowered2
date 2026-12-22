/**
 * Ages a finished map: darkens and mottles the vertex colours of what has already been written, so a big wall or floor
 * stops being one flat tone. It adds no triangle and no draw call. Call it last, before the geometry is merged.
 */
import type { Mat } from './geo';
import type { Kit } from './kit';

const hash = (x: number, y: number, z: number): number => {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
};
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Smooth value noise at a point in space, 0 to 1. The same place always gives the same number. */
export function noise(x: number, y: number, z: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const s = (t: number) => t * t * (3 - 2 * t);
  const u = s(x - xi), v = s(y - yi), w = s(z - zi);
  const edge = (dy: number, dz: number) => lerp(hash(xi, yi + dy, zi + dz), hash(xi + 1, yi + dy, zi + dz), u);
  return lerp(lerp(edge(0, 0), edge(1, 0), v), lerp(edge(0, 1), edge(1, 1), v), w);
}

/** What a vertex's colour is multiplied by. `up` is the y of its normal. `out` starts as white. */
export type Shade = (x: number, y: number, z: number, up: number, out: [number, number, number]) => void;

export function weather(k: Kit, shades: Partial<Record<Mat, Shade>>): void {
  const out: [number, number, number] = [1, 1, 1];
  for (const b of k.geo.buckets.values()) {
    const shade = shades[b.mat];
    if (!shade) continue;
    for (let i = 0; i < b.nv; i++) {
      out[0] = out[1] = out[2] = 1;
      shade(b.p[i * 3]!, b.p[i * 3 + 1]!, b.p[i * 3 + 2]!, b.n[i * 3 + 1]!, out);
      for (let c = 0; c < 3; c++) b.c[i * 4 + c] = Math.min(255, b.c[i * 4 + c]! * out[c]!);
    }
  }
}
