import { BufferAttribute, type TypedArray } from 'three';
import { DevFlags } from '../core/devflags';
import type { ModelMeta } from './format';
import { HumanoidBone as B } from './rig';
import type { LoadedModel } from './model';

type Indices = Uint16Array | Uint32Array;
type Attributes = LoadedModel['attributes'];
const ENDS = ['handL', 'handR', 'footL', 'footR'] as const;

/** Older bakes already contain the skin of each hand and foot. Reuse the upstream joint's two caps at a smaller scale. */
export function addExtremityCaps(
  meta: ModelMeta, attributes: Attributes, lod0: Indices, caps: Indices | null, chains: Indices | null,
): { attributes: Attributes; caps: Indices | null; chains: Indices | null } {
  const skin = attributes.skinIndex?.array;
  if (!DevFlags.limbRules || !skin || !caps || !chains) return { attributes, caps, chains };
  const addedCaps: number[] = [];
  const addedChains: number[] = [];
  const vertices: { from: number; cap: number; scale: number; at: number; old: number }[] = [];
  const base = attributes.position.count;
  for (const name of ENDS) {
    const bone = B[name];
    const joint = meta.skeleton[bone];
    if (joint?.name !== name || meta.caps.some(c => c.bone === bone)) continue;
    const donor = meta.caps.find(c => c.bone === joint.parent);
    if (!donor) continue;
    const parentCap = meta.skeleton.length;
    const childCap = parentCap + 1;
    meta.skeleton.push(
      { name: `cap.${joint.name}.parent`, parent: joint.parent, pos: joint.pos },
      { name: `cap.${joint.name}.child`, parent: bone, pos: joint.pos },
    );
    const start = caps.length + addedCaps.length;
    const chainStart = chains.length + addedChains.length;
    // Use the same triangle ownership rule as the baker for a loose chain.
    for (let i = 0; i < lod0.length; i += 3) {
      const a = lod0[i]!, b = lod0[i + 1]!, c = lod0[i + 2]!;
      if (skin[a * 4] === bone || skin[b * 4] === bone || skin[c * 4] === bone) addedChains.push(a, b, c);
    }
    const scale = name.startsWith('hand') ? 0.72 : 0.67;
    const remap = new Map<number, number>();
    for (let i = donor.start; i < donor.start + donor.count; i++) {
      const oldVertex = caps[i]!;
      const cap = skin[oldVertex * 4] === donor.childCap ? childCap : parentCap;
      let index = remap.get(oldVertex);
      if (index === undefined) {
        index = base + vertices.length;
        remap.set(oldVertex, index);
        vertices.push({ from: oldVertex, cap, scale, at: bone, old: donor.bone });
      }
      addedCaps.push(index);
      if (cap === childCap) addedChains.push(index);
    }
    meta.caps.push({ bone, parentCap, childCap, start, count: caps.length + addedCaps.length - start,
      chainStart, chainCount: chains.length + addedChains.length - chainStart });
  }
  if (vertices.length === 0) return { attributes, caps, chains };

  const extended = { ...attributes };
  for (const key of Object.keys(attributes) as (keyof Attributes)[]) {
    const attr = attributes[key];
    if (!attr) continue;
    const size = attr.itemSize;
    const ArrayType = attr.array.constructor as new (length: number) => TypedArray;
    const data = new ArrayType((base + vertices.length) * size);
    data.set(attr.array);
    vertices.forEach(({ from, cap, scale, at, old }, i) => {
      const to = (base + i) * size;
      for (let j = 0; j < size; j++) data[to + j] = attr.array[from * size + j]!;
      if (key === 'position') {
        const joint = meta.skeleton[at]!.pos;
        const donor = meta.skeleton[old]!.pos;
        for (let j = 0; j < 3; j++) data[to + j] = joint[j]! + (data[to + j]! - donor[j]!) * scale;
      } else if (key === 'skinIndex') {
        data[to] = cap;
      }
    });
    extended[key] = new BufferAttribute(data, size, attr.normalized);
  }

  meta.vertexCount = base + vertices.length;
  const IndexType = meta.wideIndex || meta.vertexCount > 65535 ? Uint32Array : Uint16Array;
  const append = (original: Indices, more: number[]) => {
    const out = new IndexType(original.length + more.length);
    out.set(original);
    out.set(more, original.length);
    return out;
  };
  return { attributes: extended, caps: append(caps, addedCaps), chains: append(chains, addedChains) };
}
