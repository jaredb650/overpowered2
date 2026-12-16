import { Vector3 } from 'three';
import type { OrganCut } from './organCut';
import { Organ, SECTION_INDICES, SECTION_VERTICES, type CutMaterial, type OrganSection } from './organId';

/** Original material coordinate of a retained crossing, before collapse,
 * skinning, inertia or contact with a support. */
export function materialPoint(m: CutMaterial, i: number, out: Vector3, p = m.shape.points): Vector3 {
  const key = m.keys[i]!, n = m.field.length;
  const a = Math.floor(key / n), b = key % n;
  const t = a === b ? 0 : m.field[a]! / (m.field[a]! - m.field[b]!);
  // Tints repeat down a radial column. Positions include every level.
  const x = 3 * a % p.length, y = 3 * b % p.length;
  return out.set(p[x] * (1 - t) + p[y] * t, p[x+1] * (1 - t) + p[y+1] * t, p[x+2] * (1 - t) + p[y+2] * t);
}

/** Apply the same resting shape to exposed walls and their remaining
 * internal anchors. Positions are offsets from the original centre. */
export function collapseAt(m: CutMaterial, out: Vector3): Vector3 {
  const { id, bounds: r } = m.shape;
  const { x, y, z } = out;
  const amount = Math.min(0.26, m.loss * 1.9) * (id <= Organ.lungR ? 1 : id === Organ.heart ? 0.29 : 0.61);
  const near = Math.max(0, Math.min(1, 0.46 + 0.64 * (m.x*x/r.x + m.y*y/r.y + m.z*z/r.z)));
  const shrink = amount * (0.32 + 0.68 * near);
  return out.set(x * (1-shrink), y * (1-shrink*0.57) - shrink*r.y*0.37, z * (1-shrink));
}

/** Convert another polygonization of this same field to the retained
 * representation. Never substitute a pristine blob on a failed refit. */
export function sectionFromCut(cut: OrganCut): OrganSection | undefined {
  const { material, lining, vertices, triangles } = cut;
  if (!material || !lining.length || !triangles.length ||
      lining.length > SECTION_VERTICES || triangles.length > SECTION_INDICES) return;
  const points = new Float32Array(vertices.length), depth = new Uint8Array(lining.length);
  const v = new Vector3();
  for (let i = 0; i < lining.length; i++) {
    collapseAt(material, v.fromArray(vertices, 3*i)).divide(material.shape.bounds).toArray(points, 3*i);
    depth[i] = Math.round(127 * lining[i]);
  }
  return { points, faces: new Uint16Array(triangles), lining: depth, material, cells: cut.cells };
}

/** Keep all surface edges but spread the solver's cell budget over the
 * whole wall. Negative entries encode interior anchors until the final
 * surface vertex count is known. */
export function solverCells(cells: Uint16Array | number[], vertices: number): Uint16Array {
  const count = Math.min(2400, cells.length / 4);
  if (cells instanceof Uint16Array && cells.length === count * 4) return cells;
  const out = new Uint16Array(count * 4);
  for (let i = 0; i < count; i++) {
    const k = 4 * Math.floor(i * cells.length / out.length);
    for (let j = 0; j < 4; j++) {
      const id = cells[k+j]!;
      out[4*i+j] = id < 0 ? vertices + ~id : id;
    }
  }
  return out;
}

const plus = new Uint16Array(4), minus = new Uint16Array(4);

/** Clip only the solid cells meeting a cut wall. Fully intact cells are
 * fixed to the moving organ. Missing cells provide no ties. Split a
 * truncated cell into either a tetrahedron or a three-tetrahedron prism.
 * Use the same diagonal on the 2/2 cut as the rendered lining. */
export function liningCells(s: OrganSection): Uint16Array {
  const m = s.material;
  if (!m) return new Uint16Array(0);
  const { field, keys, shape } = m;
  const count = field.length, original = keys.length;
  const map = new Map<number, number>();
  for (let i = 0; i < keys.length; ++i) map.set(keys[i], i);
  const whole = (i: number) => map.get(i*count+i) ?? original + i;
  const at = (a: number, b: number) => map.get(Math.min(a,b)*count + Math.max(a,b))!;
  const out: number[] = [];
  const prism = (a: number, b: number, c: number, d: number, e: number, f: number) => {
    out.push(a,b,c,f, a,b,e,f, a,d,e,f);
  };
  const tets = shape.tets;
  for (let i = 0; i < tets.length; i += 4) {
    let keep = 0, removed = 0;
    for (let j = i; j < i + 4; j++) {
      const k = tets[j]!;
      if (field[k]! < 0) minus[removed++] = k;
      else plus[keep++] = k;
    }
    if (!keep || !removed) continue;
    const a = plus[0]!, b = plus[1]!, c = plus[2]!, x = minus[0]!, y = minus[1]!, z = minus[2]!;
    if (keep === 1) out.push(whole(a), at(a,x), at(a,y), at(a,z));
    if (keep === 2) prism(whole(a), at(a,x), at(a,y), whole(b), at(b,x), at(b,y));
    if (keep === 3) prism(whole(a), whole(b), whole(c), at(a,x), at(b,x), at(c,x));
  }
  return new Uint16Array(out);
}
