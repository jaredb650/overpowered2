/**
 * Broken plaster, stone and board: irregular plates with chipped, sloping edges and one jagged side, never a box. Three shapes a
 * material, thrown by the props' debris pool (world/debris.ts) wherever a map brings no shapes of its own.
 */
import * as THREE from 'three';
import type { DebrisMat, ShardProfile } from './debris';

/** Outlines round the middle, -0.5 to 0.5, counter-clockwise and convex enough for one hull. */
const OUTLINES: readonly (readonly number[])[] = [
  [-0.5, -0.22, -0.18, -0.5, 0.31, -0.42, 0.5, -0.05, 0.27, 0.24, 0.12, 0.5, -0.2, 0.33, -0.43, 0.3],
  [-0.41, -0.5, 0.12, -0.36, 0.5, -0.44, 0.4, 0.06, 0.45, 0.38, 0.02, 0.5, -0.5, 0.16],
  [-0.5, -0.4, -0.05, -0.28, 0.42, -0.5, 0.5, 0.21, 0.08, 0.5, -0.12, 0.27, -0.39, 0.42],
];
const SPLINTERS: readonly (readonly number[])[] = [
  [-0.5, -0.16, -0.34, -0.4, 0.3, -0.5, 0.5, -0.36, 0.36, -0.1, 0.48, 0.22, 0.2, 0.5, -0.38, 0.4, -0.24, 0.08],
  [-0.5, -0.5, 0.18, -0.42, 0.5, -0.14, 0.24, 0.02, 0.44, 0.34, -0.1, 0.5, -0.5, 0.36, -0.3, -0.06],
];

function plate(outline: readonly number[], slope: number): ShardProfile {
  const n = outline.length / 2, p: number[] = [], c: number[] = [], hull: number[] = [];
  const at = (i: number, z: number): [number, number, number] => {
    const k = z > 0 ? 1 - slope * (0.6 + 0.8 * ((i * 7) % 5) / 5) : 1;
    return [outline[(i % n) * 2]! * k, outline[(i % n) * 2 + 1]! * k, z + (((i * 3) % 4) / 4 - 0.4) * 0.16 * Math.sign(z)];
  };
  const tri = (a: readonly number[], b: readonly number[], d: readonly number[], shade: number) => { p.push(...a, ...b, ...d); for (let i = 0; i < 3; i++) c.push(shade, shade, shade, 1); };
  for (let i = 0; i < n; i++) {
    const a = at(i, 0.4), b = at(i + 1, 0.4), d = at(i, -0.4), e = at(i + 1, -0.4);
    tri([0, 0, 0.5], a, b, 1);
    tri([0, 0, -0.44], e, d, 0.72);
    tri(d, e, b, 0.84); tri(d, b, a, 0.84);
    hull.push(...a, ...d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(p.flatMap((v, i) => (i % 3 === 2 ? [] : [v * 0.4])), 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(c, 4));
  g.computeVertexNormals();
  return { geometry: g, hull: new Float32Array(hull) };
}

export function flakes(mat: DebrisMat): ShardProfile[] | undefined {
  if (mat === 'plaster' || mat === 'concrete') return OUTLINES.map(o => plate(o, 0.16));
  if (mat === 'plywood') return SPLINTERS.map(o => plate(o, 0.05));
  return undefined;
}
