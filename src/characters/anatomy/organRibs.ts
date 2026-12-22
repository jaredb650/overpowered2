import { Box3, Vector3 as V, Vector4, type BufferGeometry } from 'three';
import { TRACK_STRIDE, type OrganTracks } from './organTracks';

export interface RibSource {
  first: number;
  sides: number;
  rings: number;
  bit: number;
  reverse: boolean;
}
interface Gap { lo: number; hi: number }
interface Rib extends RibSource { p: V[]; boxes: Box3[] }

const cages = new WeakMap<BufferGeometry, Rib[]>();
function cage(g: BufferGeometry): Rib[] {
  let ribs = cages.get(g);
  if (ribs) return ribs;
  const sources: RibSource[] = g.userData.cage ?? [];
  ribs = sources.map(source => {
    const { first, sides, rings } = source;
    const p = Array.from({ length: sides*rings }, (_, i) => new V().fromBufferAttribute(g.attributes.position!, first+i));
    const boxes = Array.from({ length: rings-1 }, (_, i) => new Box3().setFromPoints(p.slice(i*sides, (i+2)*sides)));
    return { ...source, p, boxes };
  });
  cages.set(g, ribs);
  return ribs;
}

const near = new V(), far = new V(), axis = new V(), side = new V(), up = new V();
const box = new Box3(), normals = Array.from({ length: 10 }, () => new V());
const limits = new Float64Array(10);
const polygon = () => Array.from({ length: 14 }, () => new Vector4());
const left = polygon(), right = polygon();
const gap: Gap = { lo: 1, hi: 0 };

// Clip the actual triangle against the eight sides and both ends of
// the channel. Its fourth coordinate follows the cut along the shaft.
function clip(a: V, b: V, c: V, middle: number): void {
  let input = left, output = right, count = 3;
  input[0].set(a.x, a.y, a.z, 0);
  input[1].set(b.x, b.y, b.z, middle);
  input[2].set(c.x, c.y, c.z, 1);
  for (let k = 0; k < normals.length; k++) {
    const n = normals[k], limit = limits[k];
    let from = input[count-1], d = n.x*from.x + n.y*from.y + n.z*from.z - limit;
    let next = 0;
    for (let j = 0; j < count; j++) {
      const to = input[j], h = n.x*to.x + n.y*to.y + n.z*to.z - limit;
      if ((d > 0) !== (h > 0)) output[next++].lerpVectors(from, to, d/(d-h));
      if (h <= 0) output[next++].copy(to);
      d = h;
      from = to;
    }
    if (next < 3) return;
    count = next;
    const swap = input;
    input = output;
    output = swap;
  }
  for (let i = 0; i < count; i++) {
    gap.lo = Math.min(gap.lo, input[i].w);
    gap.hi = Math.max(gap.hi, input[i].w);
  }
}

function scan(rib: Rib, cuts: Gap[]): void {
  const { p, sides, boxes } = rib;
  for (let i = 0; i < boxes.length; i++) {
    if (!box.intersectsBox(boxes[i])) continue;
    gap.lo = 1;
    gap.hi = 0;
    for (let k = 0; k < sides; k++) {
      const a = i*sides+k, b = i*sides+(k+1)%sides;
      clip(p[a], p[b], p[a+sides], 0);
      clip(p[b], p[b+sides], p[a+sides], 1);
    }
    if (gap.hi > gap.lo) cuts.push({ lo: i + gap.lo, hi: i + gap.hi });
  }
}

type Point = (p: V, marrow: boolean) => number;
type Face = (a: number, b: number, c: number) => void;
const at = new V(), centre = new V();

/** Reuse unbroken rings. Interpolate the two new rims directly between
 * the enclosing rings and close each end with a recessed marrow centre. */
function shaft(rib: Rib, lo: number, hi: number, point: Point, triangle: Face): void {
  if (hi-lo < 0.001) return;
  const { p, sides, rings } = rib;
  const face = (a: number, b: number, c: number) => rib.reverse ? triangle(a,c,b) : triangle(a,b,c);
  let prev = -1;
  for (let t = lo;; t = Math.min(hi, Math.floor(t)+1)) {
    const i = Math.min(Math.floor(t), rings-2);
    centre.setScalar(0);
    let start = -1;
    for (let k = 0; k < sides; k++) {
      const a = i*sides+k;
      at.lerpVectors(p[a], p[a+sides], t-i);
      centre.add(at);
      const id = point(at, false);
      if (!k) start = id;
    }
    if (prev >= 0) for (let k = 0; k < sides; k++) {
      const j = (k+1)%sides;
      face(prev+k, prev+j, start+k);
      face(prev+j, start+j, start+k);
    }
    if (t === lo || (t === hi && hi < rings-1)) {
      centre.multiplyScalar(1/sides);
      const sign = t === lo ? 1 : -1;
      const raw = t > 0;
      if (raw) centre.addScaledVector(at.subVectors(p[(i+1)*sides], p[i*sides]).normalize(), sign * 0.0015);
      const core = point(centre, raw);
      for (let k = 0; k < sides; k++) {
        const a = start+k, b = start+(k+1)%sides;
        if (sign > 0) face(core,b,a);
        else face(core,a,b);
      }
    }
    if (t === hi) break;
    prev = start;
  }
}

/** The old shaft is hidden only for pairs with at least one actual
 * intersection. Merge all intervals before generating any replacement. */
export function fitRibs(g: BufferGeometry, tracks: OrganTracks, point: Point, triangle: Face): number {
  const ribs = cage(g), d = tracks.data;
  const cuts: Gap[][] = ribs.map(() => []);
  let mask = 0;
  for (let i = 0; i < tracks.used; i += TRACK_STRIDE) {
    near.fromArray(d,i);
    far.fromArray(d,i+3);
    axis.subVectors(far,near).normalize();
    if (axis.lengthSq() < 0.9) continue;
    const radius = d[i+12] * 0.78;
    box.min.copy(near).min(far);
    box.max.copy(near).max(far);
    box.expandByScalar(radius * 1.083);
    side.set(0,1,0);
    if (Math.abs(axis.y) > 0.9) side.set(1,0,0);
    side.cross(axis).normalize();
    up.crossVectors(axis,side);
    for (let k = 0; k < 8; k++) {
      const a = k*Math.PI/4;
      normals[k].copy(side).multiplyScalar(Math.cos(a)).addScaledVector(up, Math.sin(a));
      limits[k] = normals[k].dot(near) + radius;
    }
    limits[8] = normals[8].copy(axis).negate().dot(near);
    limits[9] = normals[9].copy(axis).dot(far);
    for (let r = 0; r < ribs.length; r++) {
      scan(ribs[r], cuts[r]);
      if (cuts[r].length) mask |= 1 << ribs[r].bit;
    }
  }
  for (let r = 0; r < ribs.length; r++) {
    const rib = ribs[r];
    if (!(mask & (1 << rib.bit))) continue;
    let start = 0;
    for (const hole of cuts[r].sort((a,b) => a.lo-b.lo)) {
      shaft(rib, start, hole.lo, point, triangle);
      start = Math.max(start, hole.hi);
    }
    shaft(rib, start, rib.rings-1, point, triangle);
  }
  return mask;
}
