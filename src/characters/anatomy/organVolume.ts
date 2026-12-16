import { Vector3 as V, type BufferGeometry } from 'three';
import { Organ, Part } from './build';

/** The closed outer triangles of one actual fitted organ. Split each
 * triangle once and its inward prism into tetrahedra. Polar duplicates
 * of the source blob become a single point at each pole. */
export interface OrganVolume {
  id: number;
  source: number;
  centre: V;
  bounds: V;
  radius: number;
  points: Float32Array;
  faces: Uint16Array;
  tets: Uint16Array;
  /** Consecutive tetrahedron indices under one exterior triangle. */
  stride: number;
  width: number;
  grain: Float32Array;
  /** Original per-column tint on a piece first opened after release. */
  colors?: Float32Array;
}

const cache = new WeakMap<BufferGeometry, OrganVolume[]>();
const loose = new WeakMap<BufferGeometry, OrganVolume>();

/** A clean piece can leave the character before any fitted patch exists.
 * Use the welded instance surface, with its own origin and asymmetry.
 * Build the four radial levels only when the first opening is requested. */
export function looseVolume(g: BufferGeometry, id: number): OrganVolume {
  let volume = loose.get(g);
  if (!volume) {
    volume = fitOrgan(g, id, 0, g.attributes.position!.count, 0, true);
    loose.set(g, volume);
  }
  return volume;
}
const apex = new V(), pos = new V();
const levels = [1, 0.78, 0.53, 0.27];

function fitOrgan(g: BufferGeometry, id: number, source: number, end: number, offset: number, free = false): OrganVolume {
  const { position, aIn } = g.attributes;
  const colors: number[] | undefined = free ? [] : undefined;
  const centre = free ? new V() : new V().fromBufferAttribute(position!, source)
    .addScaledVector(apex.fromBufferAttribute(aIn!, source), 1/0.3);
  const bounds = new V(), ids = new Uint16Array(end - source);
  const verts: number[] = [], tris: number[] = [];
  let top = -1, base = -1, radius = 0;
  for (let n = source; n < end; n++) {
    pos.fromBufferAttribute(position!, n).sub(centre);
    const pole = !free && pos.x*pos.x + pos.z*pos.z < 1e-10;
    const previous = pos.y > 0 ? top : base;
    if (pole && previous >= 0) { ids[n - source] = previous; continue; }
    const index = verts.length / 3;
    ids[n - source] = index;
    if (pole) {
      if (pos.y > 0) top = index;
      else base = index;
    }
    bounds.set(Math.max(Math.abs(pos.x), bounds.x), Math.max(Math.abs(pos.y), bounds.y), Math.max(Math.abs(pos.z), bounds.z));
    radius = Math.max(radius, pos.length());
    verts.push(pos.x, pos.y, pos.z);
    if (colors) {
      const color = g.attributes.color!;
      colors.push(color.getX(n), color.getY(n), color.getZ(n));
    }
  }
  if (free) g.boundingBox!.getSize(bounds).multiplyScalar(0.5);

  const midpoints = new Map<number, number>();
  const half = (a: number, b: number) => {
    const key = Math.min(a,b) * ids.length + Math.max(a,b);
    let mid = midpoints.get(key);
    if (mid === undefined) {
      mid = verts.length / 3;
      midpoints.set(key, mid);
      for (let j = 0; j < 3; j++) {
        verts.push((verts[3*a+j] + verts[3*b+j]) * 0.5);
        if (colors) colors.push((colors[3*a+j] + colors[3*b+j]) * 0.5);
      }
    }
    return mid;
  };
  const index = g.index!.array;
  for (let i = offset; i < index.length && index[i] < end && index[i] >= source; i += 3) {
    const a = ids[index[i]-source], b = ids[index[i+1]-source], c = ids[index[i+2]-source];
    if (a === b || a === c || b === c) continue;
    const u = half(a,b), v = half(b,c), w = half(c,a);
    tris.push(a,u,w, u,b,v, w,v,c, u,v,w);
  }
  const width = verts.length/3, last = width * levels.length;
  const points = new Float32Array((last+1)*3);
  for (let layer = 0; layer < levels.length; layer++) {
    for (let i = 0; i < verts.length; i++) points[layer * verts.length + i] = verts[i] * levels[layer];
  }
  // Fitted, continuous variations in strength. Contacts on a second
  // frame or a different LOD sample the same creases in material space.
  const grain = new Float32Array(last + 1);
  for (let i = 0; i <= last; i++) {
    const x = points[i*3], y = points[i*3+1], z = points[i*3+2];
    grain[i] = 1 + 0.15*Math.sin(x*158 + y*61 - z*42 + id) + 0.08*Math.sin(83*x - 216*y + 126*z);
  }
  // Allocate once, including the last tetrahedron into the centre.
  const stride = 4 * (3 * (levels.length-1) + 1);
  const tets = new Uint16Array(tris.length/3 * stride);
  let j = 0;
  // Radial diagonals always run from lower to higher surface ID. The
  // neighbour then agrees regardless of the triangle's winding.
  for (let i = 0; i < tris.length; i += 3) {
    const x = tris[i], y = tris[i+1], z = tris[i+2];
    let a = Math.min(x,y,z), c = Math.max(x,y,z), b = x+y+z-a-c;
    for (let k = 1; k < levels.length; k++) {
      const u = a+width, v = b+width, w = c+width;
      tets[j++] = a; tets[j++] = b; tets[j++] = c; tets[j++] = w;
      tets[j++] = a; tets[j++] = b; tets[j++] = v; tets[j++] = w;
      tets[j++] = a; tets[j++] = u; tets[j++] = v; tets[j++] = w;
      a = u; b = v; c = w;
    }
    tets[j++] = a; tets[j++] = b; tets[j++] = c; tets[j++] = last;
  }
  return { id, source, centre, bounds, radius, points, width, grain, faces: Uint16Array.from(tris), tets, stride,
    colors: colors && Float32Array.from(colors) };
}

/** Called on demand. The immutable fit is shared by all instances of
 * this interior at this detail level. There are no timers or GPU buffers. */
export function organVolumes(g: BufferGeometry): readonly OrganVolume[] {
  let result = cache.get(g);
  if (result) return result;
  const { aTint, position, aIn, skinIndex, skinWeight } = g.attributes;
  if (!g.index || !aTint || !position || !aIn || !skinIndex || !skinWeight) return [];
  result = [];
  let offset = 0;
  for (let i = 0; i < aTint.count;) {
    const code = aTint.getW(i), id = code >> 3;
    if ((code & 7) !== Part.organ || id < Organ.lungL || id > Organ.stomach) { i++; continue; }
    let j = i+1;
    while (j < aTint.count && aTint.getW(j) === code) j++;
    while (offset < g.index.count && g.index.array[offset] < i) offset += 3;
    if (j-i >= 12 && offset < g.index.count && g.index.array[offset] < j) result.push(fitOrgan(g,id,i,j,offset));
    i = j;
  }
  cache.set(g, result);
  return result;
}
