/**
 * A toughened glass door leaf: a pane in a slim steel frame. The first hits only craze it, whiter with each, out from where they
 * landed. Then all of it goes at once, into dice. The frame stays on its hinges until something tears that off as well.
 */
import * as THREE from 'three';
import { noise } from './cells';

/** What one pane takes: two rounds craze it and the third takes it down. A kick is worth about two. */
export const PANE = 70;
export const GLASS = 0.014;
/** The frame's stiles, head and foot, metres. */
export const FRAME = { side: 0.075, top: 0.1, foot: 0.17, depth: 0.052 } as const;

/** A hit on the glass: where, and how much of the pane's health it took. */
export interface Craze { x: number; y: number; k: number }

const NX = 10, NY = 20;

/** The crazed layer over one pane, w by h from its lower corner: opacity by corner, thick round each hit and creeping out from it. */
export function crazing(w: number, h: number, hits: readonly Craze[]): THREE.BufferGeometry {
  const p: number[] = [], uv: number[] = [], c: number[] = [], idx: number[] = [];
  const all = hits.reduce((s, v) => s + v.k, 0);
  for (let j = 0; j <= NY; j++) for (let i = 0; i <= NX; i++) {
    const x = (i / NX) * w, y = (j / NY) * h;
    p.push(x, y, 0);
    uv.push(x / 0.62, y / 0.62);
    let a = 0;
    for (const v of hits) { const d = Math.hypot(x - v.x, y - v.y); a += v.k * (1.7 * Math.exp(-((d / (0.34 + v.k * 1.1)) ** 2)) + 1.5 * Math.exp(-((d / 0.17) ** 2))); }
    c.push(1, 1, 1, Math.min(1, a + all * all * 0.75 * (0.8 + 0.4 * noise(i * 31 + j * 7))));
  }
  for (let j = 0; j < NY; j++) for (let i = 0; i < NX; i++) {
    const k = j * (NX + 1) + i;
    idx.push(k, k + 1, k + NX + 2, k, k + NX + 2, k + NX + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 4));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * Keeps a pane from going solid white in the beam of the gun's lamp, which is thirty times the light of the room and fills a whole
 * door: what it gives back levels off at `most`, so the cracks in it still show. Call it before the engine's own patch.
 */
export function dimmed<T extends THREE.MeshStandardMaterial>(material: T, most: number): T {
  material.onBeforeCompile = shader => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <opaque_fragment>',
      `outgoingLight /= 1.0 + max(outgoingLight.r, max(outgoingLight.g, outgoingLight.b)) / ${most.toFixed(3)};\n#include <opaque_fragment>`);
  };
  material.customProgramCacheKey = () => `pane:${most}`;
  return material;
}

/** A square of toughened glass gone to dice: small blunt cells with bright edges, a little milk in each. It tiles. */
export function dice(): THREE.DataTexture {
  const n = 256, cells = 26, data = new Uint8Array(n * n * 4), size = n / cells;
  const seed = (i: number, j: number) => { const k = ((i + cells) % cells) + ((j + cells) % cells) * cells; return [i + 0.15 + 0.7 * noise(k * 2 + 11), j + 0.15 + 0.7 * noise(k * 2 + 12)] as const; };
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = i / size, y = j / size, cx = Math.floor(x), cy = Math.floor(y);
    let a = 9, b = 9, id = 0;
    for (let v = -1; v < 2; v++) for (let u = -1; u < 2; u++) {
      const [sx, sy] = seed(cx + u, cy + v), d = Math.hypot(sx - x, sy - y);
      if (d < a) { b = a; a = d; id = ((cx + u + cells) % cells) + ((cy + v + cells) % cells) * cells; } else if (d < b) b = d;
    }
    const edge = 1 - Math.min(1, (b - a) / 0.16), k = (j * n + i) * 4, milk = 0.16 + 0.2 * noise(id + 500);
    data[k] = 214; data[k + 1] = 236; data[k + 2] = 232;
    data[k + 3] = 255 * Math.min(1, milk + edge * 0.8);
  }
  const t = new THREE.DataTexture(data, n, n);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.generateMipmaps = true;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}
