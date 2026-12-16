/** Closed local cells of four to six finite cuts. A face walks from
 * intersection to adjacent intersection along each stroke. Skipping one
 * would lift material across a cut which already divided the panel. */
import { Vector3 as V } from 'three';
import type { DamageCell } from './damageMemory';
import { LINED_CUTS } from './incision';
import type { Island } from './islandShape';

export interface Stroke { centre: V; half: V; size: number; cell: DamageCell }
const stride = LINED_CUTS;
const order = new Uint8Array(stride * stride), size = new Uint8Array(stride);
const points = Array.from({ length: stride * stride }, () => new V());
const uv = new Float64Array(stride * stride);
const at = (a: number, b: number) => a < b ? points[a * stride + b]! : points[b * stride + a]!;
const p = new V(), q = new V(), e = new V(), v = new V(), t = new V();
const start: V[] = [], cuts: Stroke[] = [];
const inward = Array.from({ length: 6 }, () => new V());
const border = Array.from({ length: 6 }, () => new V());
const width = new Float64Array(6);
const centre = new V();

export function intersection(a: Stroke, b: Stroke, n: V, out: V): boolean {
  const div = n.dot(e.crossVectors(a.half, b.half));
  if (!div || div * div < 0.085 * a.half.lengthSq() * b.half.lengthSq()) return false;
  v.subVectors(b.centre, a.centre);
  const x = n.dot(e.crossVectors(v, b.half)) / div;
  const y = n.dot(e.crossVectors(v, a.half)) / div;
  if (Math.abs(x) >= 0.98 || Math.abs(y) >= 0.98) return false;
  out.copy(a.centre).addScaledVector(a.half, x);
  t.copy(b.centre).addScaledVector(b.half, y);
  if (t.distanceToSquared(out) > 0.034 ** 2) return false;
  out.lerp(t, 0.5);
  return true;
}

export function lip(s: Stroke, a: V, b: V): number {
  // Use the width in the middle of this segment. The tapered endpoints
  // can be very narrow, leaving a false bridge if used for the whole edge.
  const u = v.lerpVectors(a, b, 0.5).sub(s.centre).dot(s.half) / s.half.lengthSq();
  return s.size * Math.sqrt(Math.max(0, 1 - u * u));
}

function insert(i: number, j: number, h: V): void {
  const row = i * stride, u = at(i, j).dot(h);
  uv[row + j] = u;
  let k = size[i]!++;
  while (k && uv[row + order[row + k - 1]!]! > u) {
    order[row + k] = order[row + k - 1]!;
    k--;
  }
  order[row + k] = j;
}

function inset(n: V, count: number): Island | undefined {
  let loss = 0, depth = 1;
  for (let i = 0; i < count; i++) {
    const a = start[i]!, b = start[(i + 1) % count]!, s = cuts[i]!;
    const length = e.subVectors(b, a).length();
    if (length < 0.018 || length > 0.244) return;
    inward[i]!.crossVectors(n, e).normalize();
    width[i] = lip(s, a, b);
    loss += 1 - s.cell.muscle;
    depth = Math.min(depth, s.cell.depth);
  }
  // Intersect the two *inner* lines at each vertex. This removes the
  // width of each individual incision from the material left between.
  centre.set(0, 0, 0);
  for (let i = 0; i < count; i++) {
    const j = (i + count - 1) % count, a = inward[j]!, b = inward[i]!;
    const dot = a.dot(b), div = 1 - dot * dot;
    if (div < 0.075) return;
    const corner = border[i]!.copy(start[i]!).addScaledVector(a, (width[j]! - dot * width[i]!) / div)
      .addScaledVector(b, (width[i]! - dot * width[j]!) / div);
    centre.add(corner);
  }
  centre.divideScalar(count);
  let radius = Infinity;
  for (let i = 0; i < count; i++) {
    const a = border[i]!, b = border[(i + 1) % count]!;
    if (a.distanceToSquared(b) < 0.012 ** 2 || a.distanceToSquared(centre) > 0.122 ** 2) return;
    const u = inward[i]!;
    radius = Math.min(radius, u.dot(e.subVectors(centre, a)));
    // An overshot corner or a pinched side can reverse an edge. Reject
    // it before allocating a patch or hiding anything on the character.
    for (let j = 0; j < count; j++) if (u.dot(e.subVectors(border[j]!, a)) < -1e-5) return;
  }
  if (radius < 0.008 || radius > 0.065) return;
  const rim = border.slice(0, count).map(c => c.clone());
  while (rim.length < 6) {
    let longest = -1, k = 0;
    for (let i = 0; i < rim.length; i++) {
      const length = rim[i]!.distanceToSquared(rim[(i + 1) % rim.length]!);
      if (length > longest) { longest = length; k = i; }
    }
    rim.splice(k + 1, 0, new V().lerpVectors(rim[k]!, rim[(k + 1) % rim.length]!, 0.5));
  }
  const load = Math.min(1, Math.max(0, loss * 1.02 / count + (depth - 0.047) * 7.5));
  return { rim, corners: [rim[0]!, rim[2]!, rim[4]!], centre: centre.clone(), outward: n.clone(),
    region: cuts[0]!.cell.regions, bone: cuts[0]!.cell.bone, perimeter: 'cut', radius, load,
    thickness: Math.min(0.031, 0.004 + 0.52 * radius + load * 0.01) };
}

function trace(sites: readonly Stroke[], n: V, from: number, to: number): Island | undefined {
  let i = 0, used = 0, prior = from, next = to;
  // Take the left turn at each crossing. A closed convex path through
  // the newest segment is visited from exactly one of its two directions.
  for (let step = 0; step < 6; step++) {
    const a = start[step] = at(i, prior), b = at(i, next);
    cuts[step] = sites[i]!;
    used |= 1 << i;
    p.subVectors(b, a);
    if (p.lengthSq() < 0.018 ** 2) return;
    const row = next * stride;
    let k = 0;
    while (k < size[next]! && order[row + k] !== i) k++;
    const dir = n.dot(e.crossVectors(p, sites[next]!.half)) > 0 ? 1 : -1;
    k += dir;
    if (k < 0 || k >= size[next]!) return;
    const following = order[row + k]!;
    q.subVectors(at(next, following), b);
    if (n.dot(e.crossVectors(p, q)) < 0.00009) return;
    if (next === 0) {
      if (i !== from || following !== to || step < 3) return;
      return inset(n, step + 1);
    }
    if (used & (1 << next)) return;
    prior = i;
    i = next;
    next = following;
  }
}

/** At most 28 pair tests and 12 face walks for eight local lines.
 * All searches reuse storage until a supported face is actually found. */
export function findRim(sites: readonly Stroke[], used: number, n: V): Island | undefined {
  if (used < 4 || used > stride) return;
  size.fill(0);
  for (let i = 0; i < used; i++) {
    for (let j = i + 1; j < used; j++) {
      const a = sites[i]!, b = sites[j]!, point = at(i, j);
      if (!intersection(a, b, n, point)) continue;
      const z = n.dot(v.subVectors(sites[0]!.centre, point));
      if (Math.abs(z) > 0.025) continue;
      point.addScaledVector(n, z);
      insert(i, j, a.half);
      insert(j, i, b.half);
    }
    if (i === 0 && size[0]! < 2) return;
  }
  for (let j = 1; j < size[0]!; j++) {
    const a = order[j - 1]!, b = order[j]!;
    const patch = trace(sites, n, a, b) ?? trace(sites, n, b, a);
    if (patch) return patch;
  }
}
