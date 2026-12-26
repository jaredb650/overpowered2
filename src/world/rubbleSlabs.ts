/**
 * Broken slabs that stand up out of a big rubble pile. A pile picks its own by its seed, so the same pile has the same slabs on
 * every machine. The stock is one floor panel, broken once.
 */
import * as THREE from 'three';
import type { StructuralNodeSpec } from './destruction';
import { noise, stressFracture, stressPlan } from './structuralFracture';
import type { SkinPart, StructuralSkin } from './structuralSkin';

export interface Slab { parts: SkinPart[]; half: THREE.Vector3 }

const PANEL = new THREE.Vector3(4.6, 0.15, 3.9);
const _tilt = new THREE.Quaternion();
const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0);

export function slabStock(skin: StructuralSkin): Slab[] {
  const spec: StructuralNodeSpec = {
    id: 'rubble-slab', pos: [0, 0, 0], half: PANEL, kind: 'slab', mat: 'concrete', color: [0.6, 0.6, 0.62], hp: 1, tier: 1,
    structuralMaterial: 'reinforced_concrete', supportRole: 'infill', materialClass: 'concrete', anchored: false,
  };
  const cells = stressFracture(spec, PANEL, { ...stressPlan(spec, PANEL)!, cols: 9 }, new THREE.Vector3(1.1, 0, -0.6), 'concrete');
  const parts = skin.deal([plate(PANEL, 1, 1, 'concrete', 150), plate(PANEL, 1, -1, 'concrete', 112)], cells, PANEL.y, 'concrete', true);
  return cells.map((c, i) => ({ parts: parts[i]!, half: c.half })).filter(s => Math.min(s.half.x, s.half.z) > 0.7);
}

/** Where slab `i` of a pile stands: leaning on the heap, one end buried in it. */
export function slabAt(slab: Slab, seed: number, i: number, r: number, h: number, at: THREE.Vector3, turn: THREE.Quaternion): void {
  const a = (i * 0.44 + noise(seed, 41 + i) * 0.3) * 6.283, lean = 0.7 + noise(seed, 51 + i) * 0.6, out = r * (0.2 + 0.25 * noise(seed, 61 + i));
  turn.setFromAxisAngle(Y, a).multiply(_tilt.setFromAxisAngle(X, lean));
  at.set(Math.sin(a) * out, Math.max(h * 0.35, Math.sin(lean) * slab.half.z * 0.62), Math.cos(a) * out);
}

/** One face of a flat box, in its frame: `axis` it faces along, `side` of it, grey level. */
export function plate(half: THREE.Vector3, axis: 0 | 1 | 2, side: number, mat: SkinPart['mat'], grey: number): SkinPart {
  const u = (axis + 1) % 3, v = (axis + 2) % 3, p = new Float32Array(12), n = new Float32Array(12), uv = new Float32Array(8), c = new Uint8Array(16).fill(255);
  [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([a, b], i) => {
    p[i * 3 + axis] = half.getComponent(axis) * side;
    p[i * 3 + u] = half.getComponent(u) * a!;
    p[i * 3 + v] = half.getComponent(v) * b!;
    n[i * 3 + axis] = side;
    uv[i * 2] = p[i * 3 + u]!; uv[i * 2 + 1] = p[i * 3 + v]!;
    c[i * 4] = c[i * 4 + 1] = c[i * 4 + 2] = grey;
  });
  return { mat, p, n, uv, c, idx: new Uint32Array(side > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2]) };
}
