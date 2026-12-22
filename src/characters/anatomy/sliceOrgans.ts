import { Matrix4, Vector3, type BufferGeometry } from 'three';
import { Part } from './build';
import { Gore11 } from '../../core/gore11';
import { SECTION_INDICES, SECTION_VERTICES, type OrganInjury, type OrganSection } from './organId';

/** Contiguous closed section in the live patch. Each fitted organ has a
 * single binding, including the mixed chest/spine binding in the abdomen. */
export interface OrganSpan {
  /** Zero for the fitted rigid cage span. */
  id: number;
  start: number;
  count: number;
  first: number;
  length: number;
  centre?: Vector3;
  bounds?: Vector3;
  material?: OrganSection['material'];
}

function detach(g: BufferGeometry, span: OrganSpan): OrganSection | undefined {
  const { start, count, first, length, centre, bounds } = span;
  const { position, aTint } = g.attributes;
  if (!position || !aTint || !centre || !bounds || !g.index || !count || !length ||
      count > SECTION_VERTICES || length > SECTION_INDICES || length % 3 ||
      Math.min(bounds.x, bounds.y, bounds.z) < 1e-5) return;
  const points = new Float32Array(count * 3), faces = new Uint16Array(length), lining = new Uint8Array(count);
  for (let i = 0; i < count; i++) {
    const p = i + start;
    points[i * 3] = (position.getX(p) - centre.x) / bounds.x;
    points[i * 3 + 1] = (position.getY(p) - centre.y) / bounds.y;
    points[i * 3 + 2] = (position.getZ(p) - centre.z) / bounds.z;
    const blue = aTint.getZ(p);
    lining[i] = blue > 128 ? blue - 128 : 0;
  }
  for (let i = 0; i < length; i++) {
    const a = g.index.getX(i + first) - start;
    if (!(a >= 0 && a < count)) return;
    faces[i] = a;
  }
  return { points, faces, lining, material: span.material };
}

/** Only copy on the first request for a separation. Refitting a living
 * torso can replace this patch many times without ever making a copy. */
export function detachedOrgans(g?: BufferGeometry): readonly OrganInjury[] | undefined {
  const injuries: OrganInjury[] | undefined = g?.userData.injuries;
  const shapes: OrganSpan[] | undefined = g?.userData.organSpans;
  if (!Gore11.shape || !g || !injuries || !shapes) return injuries;
  if (!g.userData.detachedOrgans) {
    g.userData.detachedOrgans = injuries.map(wound => {
      const span = shapes.find(s => s.id === wound.id);
      const surface = span && detach(g, span);
      return surface ? { ...wound, surface } : wound;
    });
  }
  return g.userData.detachedOrgans;
}

const skin = new Matrix4();
const v = new Vector3();

/** Append only accepted replacements to the ordinary interior buffers, before
 * slab clipping. The slice keeps its existing material, skin and draw count.
 * No temporary THREE geometry or random IDs are needed for the handoff. */
export function writeSliceOrgans(g: BufferGeometry, sections: readonly OrganSpan[], matrices: Float32Array,
    base: number, write: number, keep: Uint32Array, pos: Float32Array, nor: Float32Array, col: Float32Array,
    parts: Uint8Array, indices: Uint8Array | null, weights: Uint8Array | null): number {
  const { position, normal, aTint, skinIndex, skinWeight } = g.attributes;
  const faces = g.index!.array;
  const m = skin.elements;
  for (const { id, start, count, first, length } of sections) {
    m.fill(0);
    for (let j = 0; j < 4; j++) {
      const w = skinWeight!.getComponent(start, j);
      if (!w) continue;
      const b = skinIndex!.getComponent(start, j);
      for (let k = 0; k < 16; k++) m[k] += w * matrices[16*b+k];
      if (indices && weights) for (let i = base; i < base+count; i++) {
        indices[4*i+j] = b;
        weights[4*i+j] = Math.round(255*w);
      }
    }
    // Match the affine fast path of bakeInteriorPose, including blended bindings.
    m[15] = 1;
    for (let i = 0; i < count; i++) {
      const src = start+i, dst = 3*(base+i);
      parts[base+i] = id ? Part.organ : Part.bone;
      v.fromBufferAttribute(position!,src).applyMatrix4(skin).toArray(pos,dst);
      v.fromBufferAttribute(normal!,src).transformDirection(skin).toArray(nor,dst);
      // On exposed walls the blue byte stores depth, not colour.
      const blue = aTint!.getZ(src);
      const shade = !id ? 1 : blue < 128 ? 1.56 : 0.73 - (blue-128)*0.0035;
      col[dst] = Math.min(1, aTint!.getX(src)*shade/255);
      col[dst+1] = Math.min(1, aTint!.getY(src)*shade/255);
      col[dst+2] = blue < 128 ? Math.min(1,blue*shade/255) : 0.014*shade;
    }
    for (let i = first; i < first+length; i++) keep[write++] = base + faces[i] - start;
    base += count;
  }
  return write;
}
