import { BufferAttribute, BufferGeometry, Vector3, type SkinnedMesh, type TypedArrayConstructor } from 'three';
import { HumanoidBone as B } from '../../characters/rig';
import { smoothstep } from '../../core/math';

export type HelmetDamage = 'struck' | 'crushed' | 'torn';
type Impact = HelmetDamage | 'slammed';
const variants = new WeakMap<BufferGeometry, {
  refined: BufferGeometry;
  left: Partial<Record<Impact, BufferGeometry>>;
  right: Partial<Record<Impact, BufferGeometry>>;
}>();

/** The Juggernaut's brow is just a few long triangles. Split those triangles
 * in bind space so the impact can push in the steel without moving the corners
 * of the visor with it. Retain the original atlas coordinates and slit. */
function refine(shell: BufferGeometry, origin: Vector3): BufferGeometry {
  const pos = shell.getAttribute('position'), bones = shell.getAttribute('skinIndex');
  const points: Vector3[] = [];
  const parents: [number, number][] = [];
  const indices: number[] = [];
  const midpoints = new Map<number, number>();
  const point = (i: number) => points[i] ??= new Vector3().fromBufferAttribute(pos, i).sub(origin);
  const divide = (a: number, b: number, c: number): void => {
    const u = point(a), v = point(b), w = point(c);
    const ab = u.distanceToSquared(v), bc = v.distanceToSquared(w), ca = w.distanceToSquared(u);
    const length = Math.max(ab, bc, ca);
    const rigid = Math.max(u.z, v.z, w.z) < 0.06 && Math.max(u.y, v.y, w.y) < 0.235;
    if (length < 0.015 ** 2 || rigid) {
      indices.push(a, b, c);
      return;
    }
    if (length === bc) [a, b, c] = [b, c, a];
    else if (length === ca) [a, b, c] = [c, a, b];
    const key = Math.min(a, b) * 0x100000000 + Math.max(a, b);
    let m = midpoints.get(key);
    if (m === undefined) {
      m = pos.count + parents.length;
      midpoints.set(key, m);
      parents.push([a, b]);
      points[m] = new Vector3().lerpVectors(point(a), point(b), 0.5);
    }
    divide(a, m, c);
    divide(m, b, c);
  };
  const src = shell.index!.array;
  for (let i = 0; i < src.length; i += 3) {
    const a = src[i]!, b = src[i + 1]!, c = src[i + 2]!;
    if (bones.getX(a) === B.head) divide(a, b, c);
    else indices.push(a, b, c);
  }
  const out = new BufferGeometry();
  out.setIndex(indices);
  for (const [name, attr] of Object.entries(shell.attributes)) {
    const n = attr.itemSize;
    const array = new (attr.array.constructor as TypedArrayConstructor)((pos.count + parents.length) * n);
    array.set(attr.array);
    for (let j = 0; j < parents.length; j++) {
      const [a, b] = parents[j]!;
      for (let k = 0; k < n; k++) {
        const x = array[a * n + k]!, y = array[b * n + k]!;
        const discrete = name === 'skinIndex' || name === 'skinWeight' || (name === 'aMat' && k === 3);
        array[(pos.count + j) * n + k] = discrete ? x : (x + y) * 0.5;
      }
    }
    out.setAttribute(name, new BufferAttribute(array, n, attr.normalized));
  }
  out.boundingBox = shell.boundingBox;
  out.boundingSphere = shell.boundingSphere;
  return out;
}

/** Geometry variants are immutable and shared with repeats of the same blow.
 * The loose head follows the same dent profile as the attached one. */
export function dentedHelmet(shell: BufferGeometry, skin: SkinnedMesh, damage: Impact, side: number): BufferGeometry {
  const inverse = skin.skeleton?.boneInverses[B.head];
  if (!inverse || !shell.index) return shell;
  // The detached shell already has a subdivided face and crown. Start
  // the final compression from its existing dents, including a mirrored one.
  const crown = damage === 'slammed';
  let entry = variants.get(shell);
  const origin = new Vector3().setFromMatrixPosition(inverse).negate();
  if (!entry) {
    entry = { refined: crown ? shell : refine(shell, origin), left: {}, right: {} };
    variants.set(shell, entry);
  }
  const cache = side < 0 ? entry.left : entry.right;
  if (cache[damage]) return cache[damage];
  const out = new BufferGeometry();
  out.setIndex(entry.refined.index);
  out.boundingBox = shell.boundingBox;
  out.boundingSphere = shell.boundingSphere;
  for (const [name, attribute] of Object.entries(entry.refined.attributes)) {
    const edit = name === 'position' || name === 'normal' || name === 'aColor' || name === 'aMat';
    out.setAttribute(name, edit ? attribute.clone() : attribute);
  }
  const pos = out.getAttribute('position'), normal = out.getAttribute('normal');
  const color = out.getAttribute('aColor'), mat = out.getAttribute('aMat');
  const bones = out.getAttribute('skinIndex');
  const p = new Vector3(), n = new Vector3();
  const crushed = damage === 'crushed';
  const fold = (x: number, y: number) => {
    if (crown) {
      const r = Math.hypot(x * 7.3 + y * 1.8, (y + 0.009) * 6.4);
      return smoothstep(1, 0.06, r) * (0.092 - 0.027 * Math.abs(Math.sin(43 * x - 29 * y)));
    }
    x *= side;
    const dx = (x - 0.058) / 0.111, dy = (y - 0.211) / 0.129;
    const r = Math.max(Math.abs(dx - 0.25 * dy), Math.abs(dy + 0.26 * dx), Math.abs(0.81 * dx + 0.71 * dy),
      Math.abs(0.69 * dx - 0.94 * dy));
    const basin = smoothstep(1.03, 0.17, r);
    const crease = Math.abs(Math.sin(4.1 * dx + 2.7 * dy) + 0.38 * Math.sin(9.7 * dy - 1.2 * dx));
    const lip = smoothstep(0.47, 0.78, r) * smoothstep(1.11, 0.78, r);
    const crush = crushed ? smoothstep(1, 0, Math.hypot((x + 0.069) / 0.129, (y - 0.16) / 0.19)) : 0;
    return basin * (0.082 - 0.018 * crease) - lip * 0.012 * crease + 0.077 * crush;
  };
  for (let i = 0; i < pos.count; i++) {
    if (bones.getX(i) !== B.head) continue;
    p.fromBufferAttribute(pos, i).sub(origin);
    const { x, y, z } = p;
    const face = crown ? smoothstep(0.235, 0.307, y) : smoothstep(0.06, 0.16, z);
    if (!face) continue;
    const v = crown ? z : y;
    const depth = fold(x, v) * face;
    if (crown) {
      pos.setXYZ(i, pos.getX(i) + 0.46 * depth, pos.getY(i) - depth, pos.getZ(i) - 0.29 * depth);
    } else {
      const buckle = smoothstep(0.11, 0.31, y) * face;
      pos.setXYZ(i, pos.getX(i) - side * 0.17 * depth,
        pos.getY(i) - 0.43 * depth - buckle * (crushed ? 0.07 : 0.015), pos.getZ(i) - depth);
    }
    const slit = Math.abs(y - 0.138) < 0.023 && Math.abs(x) < 0.103;
    const extinguish = damage !== 'struck' && slit;
    if (Math.abs(depth) < 0.002 && !extinguish) continue;
    const dx = (fold(x + 0.003, v) - fold(x - 0.003, v)) / 0.006;
    const dv = (fold(x, v + 0.003) - fold(x, v - 0.003)) / 0.006;
    n.fromBufferAttribute(normal, i);
    const weight = (crown ? n.y : n.z) * face;
    n.x += dx * weight;
    if (crown) n.z += dv * weight;
    else n.y += dv * weight;
    n.normalize();
    normal.setXYZ(i, n.x, n.y, n.z);
    // The atlas carries its own normals and emission. Use the bent normals
    // on the damaged steel and black out only the failed part of the slit.
    const grain = Math.sin(x * 871 + z * 484 + y * 103);
    const metal = depth < 0.004 ? 0.29 + grain * 0.065 : 0.14 + 0.047 * grain;
    const gouge = depth > 0.049 || (depth > 0.018 && grain > 0.52);
    if (slit && (extinguish || depth > 0.01)) color.setXYZ(i, 0.054, 0.027, 0.026);
    else if (gouge) color.setXYZ(i, 0.21 + 0.09 * grain, 0.035, 0.025);
    else color.setXYZ(i, metal, 0.94 * metal, metal * 0.89);
    mat.setXYZW(i, gouge ? 0.26 : 0.46, slit || gouge ? 0.04 : 0.68, 0, 2 / 255);
  }
  cache[damage] = out;
  return out;
}
