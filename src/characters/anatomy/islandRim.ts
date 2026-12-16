/** Closed local cells of four to six finite cuts. A face walks from
 * intersection to adjacent intersection along each stroke. Skipping one
 * would lift material across a cut which already divided the panel. */
import { Vector3 as V } from 'three';
import { Gore6 } from '../../core/gore6';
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
const clearance = new Float64Array(6);
const best = new V();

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

/** A fan can cover a concavity only from a point on the inside of
 * every directed edge (the kernel). Maximise its minimum clearance.
 * A largest circle touches three supporting lines, or slides between
 * two parallel ones. Average tied endpoints in that second case. */
function findHub(n: V, count: number): boolean {
  for (let i = 0; i < count; i++) clearance[i] = inward[i]!.dot(e.subVectors(centre, border[i]!));
  let radius = 0, ties = 0;
  for (let i = 0; i < count - 2; i++) for (let j = i + 1; j < count - 1; j++) {
    p.subVectors(inward[i]!, inward[j]!);
    for (let k = j + 1; k < count; k++) {
      q.subVectors(inward[i]!, inward[k]!);
      const det = n.dot(e.crossVectors(p, q));
      if (Math.abs(det) < 1e-7) continue;
      // Solve the two equal-distance equations in the sheet plane.
      v.crossVectors(q, n).multiplyScalar((clearance[j]! - clearance[i]!) / det)
        .addScaledVector(e.crossVectors(n, p), (clearance[k]! - clearance[i]!) / det);
      let gap = Infinity;
      for (let l = 0; l < count; l++) gap = Math.min(gap, clearance[l]! + inward[l]!.dot(v));
      if (gap < 0.008 || gap < radius - 1e-7) continue;
      if (gap > radius + 1e-7) { ties = 0; best.setScalar(0); }
      best.add(v);
      ties++;
      radius = Math.max(gap, radius);
    }
  }
  if (!ties) return false;
  centre.addScaledVector(best, 1 / ties);
  return true;
}

function inset(n: V, count: number, notch: number): Island | undefined {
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
  if (notch >= 0 && !findHub(n, count)) return;
  let radius = Infinity;
  let winding = 0;
  for (let i = 0; i < count; i++) {
    const a = border[i]!, b = border[(i + 1) % count]!;
    if (a.distanceToSquared(b) < 0.012 ** 2 || a.distanceToSquared(centre) > 0.122 ** 2) return;
    const u = inward[i]!;
    radius = Math.min(radius, u.dot(e.subVectors(centre, a)));
    if (notch < 0) {
      for (let j = 0; j < count; j++) if (u.dot(e.subVectors(border[j]!, a)) < -1e-5) return;
    } else {
      // Every inset edge must still run forward. All sectors then
      // sweep positive angles, and a second turn means a crossed fan.
      if (u.dot(e.crossVectors(n, v.subVectors(b, a))) <= 0) return;
      p.subVectors(a, centre); q.subVectors(b, centre);
      winding += Math.atan2(n.dot(e.crossVectors(p, q)), p.dot(q));
    }
  }
  if (radius < 0.008 || radius > 0.065 || winding > 3 * Math.PI) return;
  // Start at the re-entrant vertex regardless of which side closed it.
  const rim = Array.from({ length: count }, (_, i) => border[(i + Math.max(0, notch)) % count]!.clone());
  while (rim.length < 6) {
    let longest = -1, k = 0;
    for (let i = 0; i < rim.length; i++) {
      const length = rim[i]!.distanceToSquared(rim[(i + 1) % rim.length]!);
      if (length > longest) { longest = length; k = i; }
    }
    rim.splice(k + 1, 0, new V().lerpVectors(rim[k]!, rim[(k + 1) % rim.length]!, 0.5));
  }
  const load = Math.min(1, Math.max(0, loss * 1.02 / count + (depth - 0.047) * 7.5));
  return { rim, notched: notch >= 0, corners: [rim[0]!, rim[2]!, rim[4]!], centre: centre.clone(), outward: n.clone(),
    region: cuts[0]!.cell.regions, bone: cuts[0]!.cell.bone, perimeter: 'cut', radius, load,
    thickness: Math.min(0.031, 0.004 + 0.52 * radius + load * 0.01) };
}

function trace(sites: readonly Stroke[], n: V, from: number, to: number): Island | undefined {
  let i = 0, used = 0, prior = from, next = to, notch = -1, bends = 0;
  // Take the left turn at each crossing. Only turn right if there is
  // no intersection on the left branch of the finite stroke.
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
    const reflex = k < 0 || k >= size[next]!;
    if (reflex) {
      if (!Gore6.notch || ++bends > 3) return;
      k -= 2 * dir;
      if (k < 0 || k >= size[next]!) return;
      notch = step + 1;
    }
    const following = order[row + k]!;
    q.subVectors(at(next, following), b);
    if ((reflex ? -1 : 1) * n.dot(e.crossVectors(p, q)) < 0.00009) return;
    if (next === 0) {
      if (i !== from || following !== to || step < 3 || step + 1 - bends < 3) return;
      return inset(n, step + 1, notch);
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
  let candidate: Island | undefined;
  for (let j = 1; j < size[0]!; j++) {
    const a = order[j - 1]!, b = order[j]!;
    const forward = trace(sites, n, a, b);
    if (forward && !forward.notched) return forward;
    const reverse = trace(sites, n, b, a);
    if (reverse && !reverse.notched) return reverse;
    candidate ??= forward ?? reverse;
  }
  return candidate;
}
