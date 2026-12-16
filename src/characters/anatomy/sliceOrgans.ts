import { Matrix4, Vector3, type BufferGeometry } from 'three';
import { Part } from './build';

/** Contiguous closed section in the live patch. Each fitted organ has a
 * single binding, including the mixed chest/spine binding in the abdomen. */
export interface OrganSpan {
  id: number;
  start: number;
  count: number;
  first: number;
  length: number;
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
  for (const { start, count, first, length } of sections) {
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
      parts[base+i] = Part.organ;
      v.fromBufferAttribute(position!,src).applyMatrix4(skin).toArray(pos,dst);
      v.fromBufferAttribute(normal!,src).transformDirection(skin).toArray(nor,dst);
      // On exposed walls the blue byte stores depth, not colour.
      const blue = aTint!.getZ(src);
      const shade = blue < 128 ? 1.56 : 0.73 - (blue-128)*0.0035;
      col[dst] = Math.min(1, aTint!.getX(src)*shade/255);
      col[dst+1] = Math.min(1, aTint!.getY(src)*shade/255);
      col[dst+2] = blue < 128 ? Math.min(1,blue*shade/255) : 0.014*shade;
    }
    for (let i = first; i < first+length; i++) keep[write++] = base + faces[i] - start;
    base += count;
  }
  return write;
}
