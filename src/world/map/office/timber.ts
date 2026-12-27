import * as THREE from 'three';
import { updatePackedNormals } from '../../../render/geometryNormals';
import { Cells, noise } from './cells';

export const THICKNESS = 0.081;

/** Quartered veneer with cathedral figure, pores and darker latewood. UVs stay fixed when a piece breaks off. */
export function veneer(): THREE.DataTexture {
  const w = 512, h = 1024, data = new Uint8Array(w * h * 4);
  const lerp = THREE.MathUtils.lerp;
  const grain = (u: number, v: number) => {
    const x = Math.floor(u), y = Math.floor(v), i = x + 1024 * y;
    const t = u - x, s = v - y;
    return lerp(lerp(noise(i), noise(i + 1), t), lerp(noise(i + 1024), noise(i + 1025), t), s);
  };
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const u = i / w, v = j / h;
    const board = Math.floor(u * 4), phase = 43 * board;
    const x = u * 4 - board - 0.5;
    const bend = 0.045 * Math.sin(10 * v + phase) + 0.025 * Math.cos(20 * v + phase);
    const r = x + bend + 0.036 * grain(u * 16, 8 * v);
    const arch = Math.sqrt(4 * r * r + 0.22 + 0.21 * Math.cos(7 * v + phase) + 0.11 * v);
    const knot = Math.hypot((x + 0.24 * Math.sin(phase + 2)) * 8, (v - (0.21 + 0.56 * noise(board + 95))) * 38);
    const whirl = Math.max(0, 1 - knot / 2.6) ** 2;
    const fibre = u * 512 + 94 * bend + 27 * arch + 2 * grain(25 * u, v * 9) + 21 * whirl;
    const ring = 0.5 + 0.5 * Math.sin(45 * arch + phase + 4 * grain(fibre / 15, 5 * v));
    const pore = grain(fibre, v * 112);
    let tone = 0.49 + 0.32 * grain(fibre / 11, v * 3) + 0.19 * grain(fibre, v * 8)
      + 0.16 * pore + 0.06 * noise(i + j * w) - 0.13 * ring ** 5 - 0.125 * pore ** 4;
    tone *= 0.89 + 0.15 * noise(14 + board);
    tone *= 1 - 0.65 * whirl * (0.71 + 0.29 * Math.cos(17 * knot));
    // Routed double line and a dark eased edge frame the veneer. Both remain on loose pieces.
    const edge = Math.min(u, 1 - u, v * 2.4, (1 - v) * 2.4);
    const inset = Math.min(u - 0.17, 0.83 - u, (v - 0.14) * 2.4, (0.93 - v) * 2.4);
    if (edge < 0.01) tone *= 0.22 + 65 * edge;
    if (inset < 0) tone *= 0.91;
    if (Math.abs(inset) < 0.006 || Math.abs(inset - 0.018) < 0.003) tone *= 0.51;
    else if (inset > 0.006 && inset < 0.01) tone *= 1.24;
    const k = (j * w + i) * 4;
    data[k] = Math.min(255, 249 * tone);
    data[k + 1] = Math.min(255, 207 * tone ** 1.45);
    data[k + 2] = Math.min(255, 173 * tone ** 1.75);
    data[k + 3] = 255;
  }
  const map = new THREE.DataTexture(data, w, h);
  map.colorSpace = THREE.SRGBColorSpace;
  map.generateMipmaps = true;
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.anisotropy = 4;
  map.needsUpdate = true;
  return map;
}

/** Grain runs vertically, so a split travels much further up and down than across. */
export class Timber extends Cells {
  constructor(w: number, h: number, seed: number) {
    super(w, h, seed, Math.min(56, 2 * Math.round(w * 11)), 16);
  }

  /** A solid volume with continuous grain, pale torn end grain, sharp raised lips and tapered splits. */
  geometry(live: Uint8Array, stain: THREE.Color): THREE.BufferGeometry {
    const positions: number[] = [], colors: number[] = [], uv: number[] = [], indices: number[] = [], detail: number[] = [];
    const z = THICKNESS / 2;
    const vertex = (x: number, y: number, depth: number, color: THREE.Color, light = 1) => {
      positions.push(x, y, depth);
      colors.push(color.r * light, color.g * light, color.b * light);
      uv.push(depth >= 0 ? x / this.w : 1 - x / this.w, y / this.h);
      return positions.length / 3 - 1;
    };
    const raw = new THREE.Color(1.44, 1.35, 1.07), dark = new THREE.Color(0.06, 0.033, 0.018);
    for (let i = 0; i < live.length; i++) {
      if (!live[i]) continue;
      const { corners, x, y } = this.fibres[i]!;
      const base = positions.length / 3;
      for (let j = 0; j < corners.length; j++) {
        const b = corners[j]!;
        vertex(b.x, b.y, z, stain);
        vertex(b.x, b.y, -z, stain);
        const k = base + j * 2;
        if (j >= 2) indices.push(base, k - 2, k, base + 1, k + 1, k - 1);
      }
      for (let j = 0; j < corners.length; j++) {
        const b = corners[j]!, a = corners[(j + corners.length - 1) % corners.length]!;
        if (live[b.across]) continue;
        const cut = b.across !== -1, tint = cut ? raw : stain;
        const seed = i * 157 + j * 7;
        const value = cut ? 0.75 + noise(seed) * 0.57 : 0.78;
        const k = vertex(a.x, a.y, z, tint, value);
        vertex(a.x, a.y, -z, tint, value);
        vertex(b.x, b.y, -z, tint, value);
        vertex(b.x, b.y, z, tint, value);
        indices.push(k, k + 1, k + 2, k, k + 2, k + 3);
        if (!cut) continue;
        // Chip the varnish back towards the intact grain. The two faces tear by different amounts.
        for (const face of [-1, 1]) {
          const lip = face * (z + 0.001);
          const t = 0.25 + 0.69 * noise(seed + face);
          const cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
          const n = vertex(a.x, a.y, lip, raw, value);
          vertex(b.x, b.y, lip, raw, value);
          vertex(cx + (x - cx) * t, cy + (y - cy) * t, lip + face * 0.006, raw, 0.55);
          if (face > 0) detail.push(n, n + 1, n + 2);
          else detail.push(n, n + 2, n + 1);
          const dir = Math.sign(b.x - a.x);
          if (Math.abs(b.x - a.x) < 0.008) continue;
          // Fine longitudinal cracks running into the finish and slivers sticking out of the torn edge.
          const length = 0.04 + noise(seed + 8 * face) * 0.15;
          const m = vertex(cx - 0.003, cy, lip, dark);
          vertex(cx + 0.003, cy, lip, dark);
          vertex(cx + (x - cx) * 0.27, cy + dir * length, lip, dark);
          vertex(cx - 0.006, cy, lip, raw, value);
          vertex(cx + 0.006, cy, lip, raw, value);
          vertex(cx + (noise(seed + 9) - 0.5) * 0.025, cy - dir * length * 0.62, lip + face * 0.023, raw);
          if (dir === face) detail.push(m, m + 1, m + 2, m + 3, m + 5, m + 4);
          else detail.push(m, m + 2, m + 1, m + 3, m + 4, m + 5);
        }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.userData.solidIndices = indices.length;
    g.setIndex(indices.concat(detail));
    updatePackedNormals(g);
    return g;
  }
}
