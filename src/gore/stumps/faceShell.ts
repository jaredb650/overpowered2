import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HumanoidBone as B } from '../../characters/rig';
import type { CharacterInstance } from '../../core/contracts';
import { noise, Soup, sstep, thickShell, tissue } from './kit';

// Keep the soldier's own hood, jaw and respirator. Cut a window into the
// baked surface around the impact, turning its broken edges into the dent.
// Cache by source geometry, never the pooled character or its current pose.
const cache = new WeakMap<THREE.BufferGeometry, WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>>();

/** Another blow than a punch from the front: the metres `p` is outside its window, and how the surface round it is bent. */
export interface ShellCut { edge(p: THREE.Vector3): number; bend(p: THREE.Vector3): void }

export function fitFaceShell(face: THREE.BufferGeometry, char: CharacterInstance | undefined, scale: number, shattered: boolean, blow?: ShellCut) {
  const source = char?.mesh?.geometry;
  if (!source?.index || !char) return face;
  let fitted = cache.get(source);
  if (!fitted) cache.set(source, fitted = new WeakMap());
  const cached = fitted.get(face);
  if (cached) return cached;
  const bones = source.getAttribute('skinIndex'), color = source.getAttribute('aColor');
  if (!bones || !color) return face;
  const origin = new THREE.Vector3();
  for (let i: number = B.head; i >= 0; i = char.rig.bones[i]!.parent) {
    const [x, y, z] = char.rig.bones[i]!.offset;
    origin.x += x; origin.y += y; origin.z += z;
  }
  const position = source.getAttribute('position'), normal = source.getAttribute('normal');
  const outer: THREE.Vector3[] = [], inner: THREE.Vector3[] = [], keep: number[] = [];
  const ids = new Map<number, number>(), vertices: number[] = [], tris: number[] = [];
  const idx = source.index.array;
  const vertex = (index: number) => {
    let id = ids.get(index);
    if (id === undefined) {
      id = outer.length;
      ids.set(index, id);
      vertices.push(index);
      const p = new THREE.Vector3().fromBufferAttribute(position, index).sub(origin).divideScalar(scale);
      if (bones.getX(index) !== B.head) {
        // Tuck the last ring into the neck so there is no gap under the mask
        // and no shoulder armour following the head when it detaches.
        p.set(p.x * 0.38, -0.048, p.z * 0.38);
      }
      const r = shattered
        ? Math.hypot(p.x / 0.073, (p.y - 0.066) / 0.078)
        : Math.hypot((p.x - 0.009) / 0.066, (p.y - 0.094) / 0.037);
      const edge = blow ? blow.edge(p) : Math.max(0.033 - p.z, (r - 1) * 0.066 + 0.004 * noise(p.x * 80, p.y * 120, 1));
      keep.push(Math.min(edge, p.y + 0.045));
      const crush = sstep(0.04, -0.005, edge);
      p.z -= Math.max(0, p.z - 0.084) * crush;
      blow?.bend(p);
      if (shattered && p.z > 0.09) {
        // Crush the centre of the filter. Keep its outer ends on the jaw.
        p.z -= (p.z - 0.09) * 0.94 * sstep(0.079, 0.034, Math.abs(p.x));
      }
      outer.push(p);
      const q = p.clone().multiplyScalar(0.94);
      if (p.z > 0.033) q.z = Math.min(q.z, 0.05);
      inner.push(q);
    }
    return id;
  };
  // Include the border shared with the neck. Taking only rigid vertices
  // loses a strip across the back of the skull and under the respirator.
  for (let i = 0; i < idx.length; i += 3) {
    const a = idx[i]!, b = idx[i + 1]!, c = idx[i + 2]!;
    if (bones.getX(a) !== B.head && bones.getX(b) !== B.head && bones.getX(c) !== B.head) continue;
    tris.push(vertex(a), vertex(b), vertex(c));
  }
  if (!tris.length) return face;
  const cover = new Soup();
  const tint = new THREE.Color(), torn = new THREE.Color(0x21161c);
  const smooth = new Map<number, number>();
  thickShell(cover, {
    tris, outer, inner, keep, bands: 2,
    paintOuter(p, out, i, cut) {
      const v = vertices[i]!;
      if (!cut && keep[i]! > 0.017 && p.z < 0.09) smooth.set(cover.vertices, v);
      tint.setRGB(color.getX(v), color.getY(v), color.getZ(v), THREE.SRGBColorSpace);
      const stain = (cut ? 1 : sstep(blow ? 0.03 : 0.019, 0, keep[i]!)) * (blow ? 1 : sstep(0.025, 0.07, p.z)) * sstep(-0.02, 0.01, p.y);
      return out.set(tint, 0.1).stain(stain * (0.74 + 0.28 * noise(150 * p.x, 170 * p.y, 0)));
    },
    paintRim: (p, out, _, band) => {
      if ((!blow && p.z < 0.04) || p.y < -0.02) return tissue.neck(out);
      const wet = blow ? 1 : sstep(0.153, 0.104, p.y);
      return out.set(torn, 0.24).blood((band ? 0.9 : 0.38) * wet, 0.5).stain(0.64 * wet);
    },
  });
  const skin = cover.geometry();
  const n = skin.getAttribute('normal');
  if (normal) smooth.forEach((v, i) => n.setXYZ(i, normal.getX(v), normal.getY(v), normal.getZ(v)));
  const g = mergeGeometries([face, skin]);
  g.name = face.name;
  g.computeBoundingBox();
  g.computeBoundingSphere();
  fitted.set(face, g);
  return g;
}
