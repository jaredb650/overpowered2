/** A second surface event can part a lifted patch along two of its
 * existing spokes. Work in the moving sheet, never the saved opening. */
import { Box3, Triangle, Vector3 as V } from 'three';
import { islandPoint } from '../characters/anatomy/islandShape';
import { WoundKind } from '../characters/anatomy/wounds';
import type { WoundHit } from '../core/contracts';
import { Family } from './damageFamily';
import { ALL_SECTORS, IslandMotion } from './islandMotion';
import { HUB, LAYER, type IslandCut } from './islandSurface';

const axis = new V(), side = new V(), along = new V(), d = new V(), a = new V(), b = new V();
const box = new Box3(), tri = new Triangle();
const local = Array.from({ length: LAYER }, () => new V());
const alignment = new Float64Array(HUB);

/** Undefined misses, zero only pushes, a sector mask divides the sheet.
 * The short interval in front of the surface is the same allowance as
 * direct heat. A gash has to reach two actual edges within that interval. */
export function recutContact(m: IslandMotion, hit: WoundHit, load: number): number | undefined {
  const stroke = hit.kind === WoundKind.gash && hit.family === Family.edge && hit.along;
  const length = stroke ? hit.length ?? 0 : 0;
  axis.copy(stroke ? hit.dir : hit.travel ?? hit.dir).normalize();
  if (axis.lengthSq() < 0.9) return;
  if (stroke) along.copy(stroke);
  else if (Math.abs(axis.x) < 0.8) along.set(1, 0, 0);
  else along.set(0, 1, 0);
  along.projectOnPlane(axis);
  if (along.lengthSq() < 1e-6) return;
  along.normalize();
  side.crossVectors(axis, along);
  const width = hit.radius * (stroke ? 0.6 : 0.5);
  const reach = Math.min(0.042, hit.depth);
  box.min.set(-length - width, -width, -0.094);
  box.max.set(length + width, width, reach);
  for (let i = 0; i < LAYER; i++) if (m.samples & (1 << i)) {
    d.subVectors(m.p[i]!, hit.point);
    local[i]!.set(d.dot(along), d.dot(side), d.dot(axis));
  }
  const hub = local[HUB]!;
  let touch = false;
  for (let i = 0; i < HUB; i++) if (m.sectors & (1 << i)) {
    if (box.intersectsTriangle(tri.set(hub, local[i]!, local[(i + 1) % HUB]!))) { touch = true; break; }
  }
  if (!touch) return;
  if (m.sectors !== ALL_SECTORS || m.leaf.contact || !box.containsPoint(hub) || m.patch.radius < 0.009) return 0;
  const incidence = Math.abs(m.normal.dot(axis));
  const weakened = m.heat?.dose[HUB] ?? 0;
  const resistance = (m.rigid ? 0.84 : 0.63) * (1 - weakened * 0.33);
  if (incidence < 0.4 || hit.depth * incidence < m.patch.thickness ||
      load * incidence < resistance) return 0;
  if (stroke) {
    // Cross both sides of the hub on the finite stroke. A line ending
    // inside the sheet still moves the material in one piece.
    let low = Infinity, high = -Infinity;
    for (let i = 0; i < HUB; i++) {
      const p = local[i]!, q = local[(i + 1) % HUB]!;
      if ((p.y > 0) === (q.y > 0)) continue;
      const t = p.y / (p.y - q.y);
      const z = p.z + t * (q.z - p.z);
      if (z < box.min.z || z > reach) continue;
      const x = p.x + t * (q.x - p.x);
      if (Math.abs(x) > length + width) continue;
      low = Math.min(low, x);
      high = Math.max(high, x);
    }
    if (low > hub.x - 0.005 || high < hub.x + 0.005) return 0;
    along.projectOnPlane(m.normal).normalize();
  } else {
    // A wide shock pushes the patch as a whole. A concentrated hit
    // opens it along the local shear, or the fold if struck squarely.
    if (hit.radius > m.patch.radius * 1.18 || (hit.family !== Family.heavy && hit.family !== Family.rapid &&
        hit.family !== Family.spread && hit.family !== Family.energy)) return 0;
    along.copy(axis).projectOnPlane(m.normal);
    if (along.lengthSq() < 0.025) along.copy(m.velocity[HUB]!).projectOnPlane(m.normal);
    if (along.lengthSq() < 0.01) along.copy(m.side);
    along.normalize();
  }
  // Choose the best opposed pair. At least two wedges must remain on
  // each side. Reversing a stroke must find the same two spokes.
  for (let i = 0; i < HUB; i++)
    alignment[i] = d.subVectors(m.p[i]!, m.p[HUB]!).projectOnPlane(m.normal).normalize().dot(along);
  let best = 1.48, mask = 0;
  for (let i = 0; i < HUB; i++) for (let j = i + 2; j < Math.min(HUB, i + HUB - 1); j++) {
    const score = Math.abs(alignment[i]! - alignment[j]!);
    if (score <= best) continue;
    best = score;
    mask = (1 << j) - (1 << i);
  }
  return mask;
}

/** Hand every clipped source triangle to exactly one side. The two
 * walls follow the same atlas edges, including all their subdivisions.
 * Budget the landing by the actual projected material area in bind pose. */
export function divideIsland(m: IslandMotion, cut: IslandCut, mask: number, hit: WoundHit, load: number) {
  const { vertices, indices, boundary } = cut;
  const portions = [mask, ALL_SECTORS ^ mask].map(sectors => {
    const face: IslandCut = { ...cut, vertices: [], boundary: [], indices: [] };
    return { sectors, area: 0, cut: face };
  });
  const area = new Float64Array(HUB);
  for (let i = 0; i < HUB; i++) {
    islandPoint(m.patch, i, a).sub(m.patch.centre);
    islandPoint(m.patch, (i + 1) % HUB, b).sub(m.patch.centre);
    area[i] = a.cross(b).length();
  }
  const owner = (i: number) => portions[mask & (1 << vertices[i]!.sector) ? 0 : 1]!;
  const index = new Uint16Array(vertices.length);
  for (let i = 0; i < vertices.length; i++) index[i] = owner(i).cut.vertices.push(vertices[i]!) - 1;
  for (let i = 0; i < boundary.length; i += 2) {
    const k = boundary[i]!;
    owner(k).cut.boundary.push(index[k]!, index[boundary[i + 1]!]!);
  }
  for (const p of portions) p.cut.seam = p.cut.boundary.length;
  for (let i = 0; i < indices.length; i += 3) {
    const l = indices[i]!, j = indices[i + 1]!, k = indices[i + 2]!;
    const p = vertices[l]!, q = vertices[j]!, r = vertices[k]!, part = owner(l);
    part.cut.indices.push(index[l]!, index[j]!, index[k]!);
    part.area += area[p.sector]! * ((q.u - p.u) * (r.v - p.v) - (q.v - p.v) * (r.u - p.u));
    const start = !(part.sectors & (1 << ((p.sector + HUB - 1) % HUB)));
    const end = !(part.sectors & (1 << ((p.sector + 1) % HUB)));
    if (!start && !end) continue;
    for (let t = 0; t < 3; t++) {
      // The clipped source polygon is a triangle fan. A diagonal can
      // also lie on the spoke when clipping produced a collinear corner.
      if ((!t && indices[i - 3] === l) || (t === 2 && indices[i + 3] === l)) continue;
      const s = indices[i + t]!, e = indices[i + (t + 1) % 3]!, u = vertices[s]!, v = vertices[e]!;
      if ((start && Math.abs(u.v) < 1e-5 && Math.abs(v.v) < 1e-5 && v.u - u.u > 1e-5) ||
          (end && Math.abs(u.u) < 1e-5 && Math.abs(v.u) < 1e-5 && u.v - v.v > 1e-5))
        part.cut.boundary.push(index[s]!, index[e]!);
    }
  }
  const total = portions[0]!.area + portions[1]!.area;
  if (!(total > 0) || portions.some(p => p.area < 0.12 * total)) return;
  const parts = portions.map(p => ({ cut: p.cut, share: p.area / total, motion: new IslandMotion(m, p.sectors) }));
  // Opposed, area-weighted velocity changes. Keep the original impulse
  // on each material point and spend a little on opening the two lips.
  side.subVectors(parts[0]!.motion.centre, parts[1]!.motion.centre).projectOnPlane(m.normal).normalize();
  for (const p of parts) {
    p.cut.coverage *= p.share;
    const opening = load * 0.73 * (p === parts[0] ? 1 - p.share : p.share - 1);
    p.motion.part(hit.point, hit.travel ?? hit.dir, load * 0.78, side, opening);
  }
  return parts;
}
