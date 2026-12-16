import { Box3, BufferGeometry, Matrix4, Mesh, Object3D, Quaternion, Ray, Vector3 } from 'three';
import { clamp, smoothstep } from '../../core/math';

const a = new Vector3(), b = new Vector3(), c = new Vector3();
const edge = new Vector3(), inward = new Vector3(), delta = new Vector3();
const direction = new Vector3(), face = new Vector3(), nextFace = new Vector3(), down = new Vector3();
const turn = new Quaternion();
const pivot = new Vector3(), end = new Vector3(), intercept = new Vector3();
const inverse = new Matrix4(), ray = new Ray();
const BLOCK = 32 * 3;
export const MAX_STEPS = 10;
const links = new WeakMap<BufferGeometry, Uint16Array | Uint32Array>();
const bounds = new WeakMap<BufferGeometry, { blocks: Float32Array; box: Box3 }>();

export interface GearSweep {
  padding: Vector3;
  fraction: number;
  budget: number;
  test(a: Vector3, b: Vector3, c: Vector3): boolean;
}

export function coverBox(g: BufferGeometry): Box3 | undefined {
  return bounds.get(g)?.box;
}

/** The second corner of a directed edge in the index buffer. */
function next(i: number): number { return i % 3 === 2 ? i - 2 : i + 1; }

/** Small groups of consecutive triangles from the procedural mesher. Test the
 * assembled surface at the actual pose, including pieces that cannot take a mark. */
export function bakeCover(g: BufferGeometry, hand: boolean): void {
  const ix = g.index?.array;
  if (!ix) return;
  const { position, skinIndex, skinWeight } = g.attributes;
  const boxes = new Float32Array(Math.ceil(ix.length / BLOCK) * 6);
  const box = new Box3();
  for (let i = 0, k = 0; i < ix.length; i += BLOCK, k += 6) {
    let x = Infinity, y = Infinity, z = Infinity, h = -Infinity, j = -Infinity, l = -Infinity;
    for (let n = i; n < Math.min(ix.length, i + BLOCK); ++n) {
      const v = ix[n]!;
      if (hand && (skinIndex!.getX(v) !== 3 || skinWeight!.getX(v) < 0.999)) continue;
      a.fromBufferAttribute(position!, v);
      x = Math.min(x, a.x); y = Math.min(y, a.y); z = Math.min(z, a.z);
      h = Math.max(h, a.x); j = Math.max(j, a.y); l = Math.max(l, a.z);
    }
    if (x !== Infinity) {
      box.expandByPoint(a.set(x, y, z));
      box.expandByPoint(a.set(h, j, l));
    }
    boxes[k] = x; boxes[k + 1] = y; boxes[k + 2] = z;
    boxes[k + 3] = h; boxes[k + 4] = j; boxes[k + 5] = l;
  }
  bounds.set(g, { blocks: boxes, box });
}

/** Welding by vertex index breaks at the hard normals on a bevel. Hash the
 * endpoints, verify both positions and winding, and reject ambiguous joins.
 * Zero means a border. One means a blocked or non-manifold edge. */
export function bakeEdges(g: BufferGeometry, eligible: Uint8Array): void {
  const ix = g.index?.array;
  if (!ix) return;
  const p = g.attributes.position!;
  const keys = new Int32Array(p.count);
  const join = ix.length < 65534 ? new Uint16Array(ix.length) : new Uint32Array(ix.length);
  const mask = (1 << Math.ceil(Math.log2(Math.max(1, ix.length)))) - 1;
  const heads = new Int32Array(mask + 1).fill(-1), chain = new Int32Array(ix.length);
  for (let i = 0; i < p.count; ++i) {
    keys[i] = Math.imul(Math.round(p.getX(i) * 1e5), 73856093) ^
      Math.imul(Math.round(p.getY(i) * 1e5), 19349663) ^ Math.imul(Math.round(p.getZ(i) * 1e5), 83492791);
  }
  for (let i = 0; i < ix.length; ++i) {
    const ia: number = ix[i]!, ib: number = ix[next(i)]!;
    const bucket: number = (keys[ia]! ^ keys[ib]!) & mask;
    let duplicate = false;
    for (let j: number = heads[bucket]!; j >= 0; j = chain[j]!) {
      const ja = ix[j]!, jb = ix[next(j)]!;
      const flipped = keys[ia] === keys[jb] && keys[ib] === keys[ja];
      if (!flipped && (keys[ia] !== keys[ja] || keys[ib] !== keys[jb])) continue;
      if (a.fromBufferAttribute(p, ia).distanceToSquared(b.fromBufferAttribute(p, flipped ? jb : ja)) > 1e-10 ||
          a.fromBufferAttribute(p, ib).distanceToSquared(b.fromBufferAttribute(p, flipped ? ja : jb)) > 1e-10) continue;
      const old = join[j]!;
      if (!old && flipped && eligible[ia] && eligible[ib] && eligible[ix[next(next(i))]!] &&
          eligible[ja] && eligible[jb] && eligible[ix[next(next(j))]!]) {
        join[j] = i + 2;
        join[i] = j + 2;
      } else {
        if (old > 1) join[old - 2] = 1;
        join[i] = join[j] = 1;
      }
      duplicate = true;
      break;
    }
    if (!duplicate) {
      chain[i] = heads[bucket]!;
      heads[bucket] = i;
    }
  }
  links.set(g, join);
}

function covered(g: BufferGeometry, pose: Matrix4, source: Vector3, target: Vector3): boolean {
  inverse.copy(pose).invert();
  return sweepCover(g, ray.origin.copy(source).applyMatrix4(inverse), end.copy(target).applyMatrix4(inverse));
}

/** Existing visibility queries stop on any cover. Moving fragments need
 * the nearest contact and can hit edges as well as faces. */
export function sweepCover(g: BufferGeometry, from: Vector3, to: Vector3, hit?: GearSweep): boolean {
  const boxes = bounds.get(g)?.blocks;
  if (!boxes) return false;
  const reach = from.distanceTo(to) - (hit ? 0 : 0.001);
  if (reach < (hit ? 0.0001 : 0.001)) return false;
  const px = hit?.padding.x ?? 0, py = hit?.padding.y ?? 0, pz = hit?.padding.z ?? 0;
  let found = false;
  ray.origin.copy(from);
  ray.direction.subVectors(to, from).normalize();
  const ix = g.index!.array, { position, skinIndex, skinWeight } = g.attributes;
  const x = 1 / (ray.direction.x || 1e-16), y = 1 / (ray.direction.y || 1e-16), z = 1 / (ray.direction.z || 1e-16);
  for (let k = 0, i = 0; k < boxes.length; k += 6, i += BLOCK) {
    if (boxes[k] === Infinity) continue;
    const x0 = (boxes[k]! - px - from.x) * x, x1 = (boxes[k + 3]! + px - from.x) * x;
    const y0 = (boxes[k + 1]! - py - from.y) * y, y1 = (boxes[k + 4]! + py - from.y) * y;
    const z0 = (boxes[k + 2]! - pz - from.z) * z, z1 = (boxes[k + 5]! + pz - from.z) * z;
    if (Math.max(0, Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1)) >
        Math.min(hit ? reach * hit.fraction : reach, Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1))) continue;
    for (let j = i; j < Math.min(ix.length, i + BLOCK); j += 3) {
      const ia = ix[j]!, ib = ix[j + 1]!, ic = ix[j + 2]!;
      if (skinIndex && (skinIndex.getX(ia) !== 3 || skinIndex.getX(ib) !== 3 || skinIndex.getX(ic) !== 3 ||
          skinWeight!.getX(ia) < 0.999 || skinWeight!.getX(ib) < 0.999 || skinWeight!.getX(ic) < 0.999)) continue;
      a.fromBufferAttribute(position!, ia);
      b.fromBufferAttribute(position!, ib);
      c.fromBufferAttribute(position!, ic);
      if (!hit) {
        if (ray.intersectTriangle(a, b, c, false, intercept) && intercept.distanceToSquared(from) < reach ** 2) return true;
        continue;
      }
      if (--hit.budget < 0) return false;
      if (hit.test(a, b, c)) found = true;
    }
  }
  return found;
}

function blocked(o: Object3D, source: Vector3, target: Vector3): boolean {
  if (!o.visible) return false;
  const geometry = (o as Mesh).geometry;
  if (geometry && covered(geometry, o.matrixWorld, source, target)) return true;
  for (const child of o.children) if (blocked(child, source, target)) return true;
  return false;
}

/** Eye and incoming visibility share the same rigid geometry. Flexible
 * fingers and cloth have no reliable rest-space depth. */
export class GearExposure {
  model?: Object3D;
  readonly hands: { mesh: Mesh; bones: Object3D[] }[] = [];
  readonly occupied: Vector3[] = [];
  readonly gravity = new Vector3(0, -1, 0);
  readonly eye = new Vector3();

  busy(p: Vector3): boolean {
    for (const q of this.occupied) if (q.distanceToSquared(p) < 0.014 ** 2) return true;
    return false;
  }

  clear(source: Vector3, target: Vector3): boolean {
    if (this.model && blocked(this.model, source, target)) return false;
    for (const hand of this.hands) {
      if (hand.mesh.visible && covered(hand.mesh.geometry, hand.bones[3]!.matrixWorld, source, target)) return false;
    }
    return true;
  }
}

function normal(g: BufferGeometry, i: number, out: Vector3): void {
  const ix = g.index!.array, p = g.attributes.position!;
  a.fromBufferAttribute(p, ix[i]!);
  b.fromBufferAttribute(p, ix[next(i)]!).sub(a);
  c.fromBufferAttribute(p, ix[next(next(i))]!).sub(a);
  out.crossVectors(b, c).normalize();
}

class Knot {
  readonly p = new Vector3();
  readonly n = new Vector3();
  readonly axis = new Vector3();
  /** At a fold the two sides of the streak meet on the actual common edge. */
  readonly rail = new Vector3();
  width = 0;
  distance = 0;
  face = 0;
}

/** A short geodesic measured once in the receiver's rigid coordinates.
 * Each span lies on its own triangle. The view clock samples arc length
 * directly, so a hitch cannot skip a face or advance the tip twice. */
export class GearPath {
  readonly knots = Array.from({ length: MAX_STEPS + 1 }, () => new Knot());
  count = 0;
  length = 0;
  lip = false;
  gravity = 0;

  trace(g: BufferGeometry, start: Vector3, offset: number, axis: Vector3, distance: number, gravity: Vector3): void {
    this.count = this.length = this.gravity = 0;
    this.lip = false;
    const join = links.get(g);
    if (!join || !g.index || distance < 0.001) return;
    const ix = g.index.array, p = g.attributes.position!;
    let i = offset;
    pivot.copy(start);
    normal(g, i, face);
    direction.copy(axis).projectOnPlane(face).normalize();
    if (direction.lengthSq() < 0.99) return;
    let entering = -1;
    while (this.count < MAX_STEPS) {
      const node = this.knots[this.count]!;
      node.p.copy(pivot);
      node.n.copy(face);
      node.axis.copy(direction);
      node.distance = this.length;
      node.face = i - i % 3;
      if (!this.count) {
        node.rail.crossVectors(direction, face);
        node.width = 0.006;
      }
      let crossing = -1, step = distance - this.length;
      for (let k = node.face; k < node.face + 3; ++k) {
        if (k === entering) continue;
        a.fromBufferAttribute(p, ix[k]!);
        edge.fromBufferAttribute(p, ix[next(k)]!).sub(a);
        inward.crossVectors(face, edge);
        const rate = inward.dot(direction);
        if (rate >= -1e-9) continue;
        const d = inward.dot(delta.subVectors(a, pivot)) / rate;
        if (d < -1e-5 || d >= step) continue;
        crossing = k;
        step = Math.max(0, d);
      }
      pivot.addScaledVector(direction, step);
      this.length += step;
      this.gravity = gravity.dot(direction);
      const end = this.knots[++this.count]!;
      end.p.copy(pivot);
      end.n.copy(face);
      end.rail.crossVectors(direction, face);
      end.width = 0.006;
      end.distance = this.length;
      if (crossing < 0 || this.count === MAX_STEPS) break;
      const other = join[crossing]! - 2;
      if (other < 0) {
        this.lip = other === -2;
        break;
      }
      normal(g, other, nextFace);
      if (face.dot(nextFace) < 0.36) {
        this.lip = direction.dot(nextFace) > 0.1;
        break;
      }
      a.fromBufferAttribute(p, ix[crossing]!);
      b.fromBufferAttribute(p, ix[next(crossing)]!);
      edge.subVectors(b, a).normalize();
      const miter = edge.dot(end.rail);
      end.rail.copy(edge).multiplyScalar((miter < 0 ? -1 : 1) / Math.max(0.58, Math.abs(miter)));
      end.width = Math.min(pivot.distanceTo(a), pivot.distanceTo(b)) / end.rail.length();
      direction.applyQuaternion(turn.setFromUnitVectors(face, nextFace));
      // The last few millimetres start to turn downhill as the initial slip dies.
      down.copy(gravity).projectOnPlane(nextFace);
      direction.addScaledVector(down, 0.24 * smoothstep(0.18, 0.87, this.length / distance)).normalize();
      if (direction.dot(inward.crossVectors(nextFace, edge)) > 1e-6) break;
      face.copy(nextFace);
      entering = i = other;
    }
  }

  /** Fast impact, then a smaller viscous tail. Never extend the film after release. */
  travel(age: number, load: number): number {
    const rush = 1 - (1 - clamp(age / (0.079 + 0.066 * load))) ** 3;
    return this.length * (0.78 * rush + 0.22 * smoothstep(0.066, 0.275 + 0.13 * load, age));
  }

  sample(distance: number, p: Vector3, n: Vector3, axis: Vector3, radius = 0): void {
    let i = 0;
    while (i + 1 < this.count && distance > this.knots[i + 1]!.distance) ++i;
    const k = this.knots[i]!;
    p.copy(k.p).addScaledVector(k.axis, clamp(distance - k.distance, 0, this.knots[i + 1]!.distance - k.distance));
    axis.copy(k.axis);
    n.copy(k.n);
    if (radius <= 0 || this.count === 1) return;
    // The centre remains on the mesh. Roll the leading mass over a bevel
    // as the span covered by the drop moves from one face to the next.
    const lo = distance - radius, hi = distance + radius;
    n.setScalar(0);
    for (let j = 0; j < this.count; ++j) {
      const span = this.knots[j]!;
      const w = Math.min(hi, this.knots[j + 1]!.distance) - Math.max(lo, span.distance);
      if (w > 0) n.addScaledVector(span.n, w);
    }
    n.normalize();
    axis.applyQuaternion(turn.setFromUnitVectors(k.n, n));
  }
}
