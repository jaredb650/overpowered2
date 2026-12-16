import { Vector3 as V } from 'three';
import type { DamageCell } from './damageMemory';
import { LINED_CUTS } from './incision';
import type { Island } from './islandShape';
import { WOUND_TEXELS, WoundKind, WoundRegion, TEAR_STEP } from './wounds';

/** A loop on a single sheet can leave a small piece of intact surface
 * surrounded by lost material. Look only for a loop closed by this hit.
 * A return on an old edge may have destroyed the last of its backing. */
interface Site { centre: V; half: V; size: number; cell: DamageCell }
const sites: Site[] = [];
const stride = 4 * WOUND_TEXELS;
const n = new V(), v = new V(), w = new V(), h = new V();
const offsets = [new V(), new V(), new V()];
const damp = (x: number) => Math.min(1, Math.max(0, x));

/** Signed projected area of the parallelogram. */
function turn(a: V, b: V): number { return n.dot(h.crossVectors(a, b)); }

/** Intersection lies on both finite sweeps, not on the continuation
 * of either. Each half-tangent already contains its length. */
function cross(a: Site, b: Site, k: number): boolean {
  const divisor = turn(a.half, b.half);
  if (divisor * divisor < 0.085 * a.half.lengthSq() * b.half.lengthSq() || !divisor) return false;
  v.subVectors(b.centre, a.centre);
  const x = turn(v, b.half) / divisor, y = turn(v, a.half) / divisor;
  if (Math.abs(x) >= 0.98 || Math.abs(y) >= 0.98) return false;
  const p = offsets[k].copy(a.centre).addScaledVector(a.half, x);
  w.copy(b.centre).addScaledVector(b.half, y);
  if (w.distanceToSquared(p) > 0.034 ** 2) return false;
  p.lerp(w, 0.5);
  return true;
}

/** Two neighboring mouths need a thin enough, sufficiently worn web.
 * The piece's corner reaches the narrowest point between the rims. */
function web(a: Site, b: Site, k: number): boolean {
  const d = v.subVectors(b.centre, a.centre).length();
  const gap = d - a.size - b.size;
  const skin = 2 - a.cell.skin - b.cell.skin, muscle = 2 - a.cell.muscle - b.cell.muscle;
  if (gap < -0.003 || gap > 0.009 + 0.006 * skin + 0.012 * muscle ||
      Math.abs(v.dot(n)) > 0.018 || d < 0.024) return false;
  offsets[k].copy(a.centre).addScaledVector(v, (a.size + 0.5 * gap) / d);
  return true;
}

function lip(s: Site, start: V, end: V): number {
  const t = v.lerpVectors(start, end, 0.5).sub(s.centre).dot(s.half) / s.half.lengthSq();
  // Match op2Slot's width near the midpoint, with a narrow overlap at
  // the rim. Measuring at a tapered end would duplicate missing skin.
  return s.size * Math.sqrt(Math.max(0, 1 - t * t));
}

function closed(a: Site, b: Site, c: Site, cut: boolean): Island | undefined {
  if (cut) {
    if (!cross(a, b, 0) || !cross(b, c, 1) || !cross(c, a, 2)) return;
  } else if (!web(a, b, 0) || !web(b, c, 1) || !web(c, a, 2)) return;
  const [p, q, r] = offsets;
  for (const x of offsets) x.addScaledVector(n, v.subVectors(a.centre, x).dot(n));
  const area2 = turn(v.subVectors(q, p), w.subVectors(r, p));
  if (Math.abs(area2) < (cut ? 0.00064 : 0.00032)) return;
  const l = [q.distanceTo(r), r.distanceTo(p), p.distanceTo(q)];
  if (Math.max(...l) > 0.244 || Math.min(...l) < 0.018) return;
  const inv = 1 / Math.abs(area2);
  // Translate each edge toward the surviving patch. The offset is
  // slightly *inside* the cut so the skin and lifted material overlap
  // the torn rim. The barycentric transform preserves each edge angle.
  const f = cut ? [lip(c, q, r) * l[0] * inv, lip(a, r, p) * l[1] * inv, lip(b, p, q) * l[2] * inv] : [0, 0, 0];
  const scale = 1 - f[0] - f[1] - f[2];
  const radius = scale / (inv * (l[0] + l[1] + l[2]));
  if (radius < (cut ? 0.0075 : 0.0056) || radius > 0.053 || scale * Math.max(...l) > 0.185) return;
  const origin = new V().addScaledVector(p, f[0]).addScaledVector(q, f[1]).addScaledVector(r, f[2]);
  const corners = offsets.map(t => origin.clone().addScaledVector(t, scale)) as Island['corners'];
  if (area2 < 0) [corners[0], corners[1]] = [corners[1], corners[0]];
  const centre = new V().addVectors(corners[0], corners[1]).add(corners[2]).multiplyScalar(1 / 3);
  // A line or hole that already consumes the centre leaves no loose core.
  for (const s of [a, b, c]) {
    v.subVectors(centre, s.centre);
    const u = cut ? v.dot(s.half) / s.half.lengthSq() : 0;
    if (cut) v.addScaledVector(s.half, -u);
    const width = s.size * Math.sqrt(Math.max(0, 1 - u * u));
    if (v.projectOnPlane(n).length() < width + 0.0038) return;
  }
  const load = damp((3 - a.cell.muscle - b.cell.muscle - c.cell.muscle) * 0.34 +
    (Math.min(a.cell.depth, b.cell.depth, c.cell.depth) - 0.047) * 7.5);
  return { corners, centre, radius, bone: a.cell.bone, region: a.cell.regions, outward: n.clone(), load,
    perimeter: cut ? 'cut' : 'web', thickness: Math.min(0.031, 0.004 + 0.52 * radius + load * 0.01) };
}

/** A material-side query only. No gameplay hits, body swaps or random
 * draws. Cost is capped at eight local sites, even on a saturated body. */
export function findIsland(cells: readonly DamageCell[], lines: readonly DamageCell[] | undefined, slot: number,
                           data: Float32Array, first: number): Island | undefined {
  if (slot < 0 || cells.length < 3) return;
  const fresh = cells.find(c => c.slot === slot);
  if (!fresh || fresh.bone < 0 || fresh.bone > 16 || fresh.bone === 3 || fresh.bone === 4 ||
      fresh.regions === WoundRegion.all || fresh.regions & WoundRegion.cranial) return;
  const cut = fresh.kind === WoundKind.gash;
  if (cut ? !lines || lines.length < 3 || !lines.includes(fresh) :
      !fresh.surface || fresh.kind > WoundKind.crater || (fresh.radius < 0.016 && fresh.hits === 1)) return;
  n.set(-fresh.nx, -fresh.ny, -fresh.nz).normalize();
  let used = 0;
  function add(c: DamageCell) {
    if (c.slot < 0 || c.depth < (cut ? 0.047 : 0.032) || c.bone !== fresh!.bone ||
        c.regions !== fresh!.regions || -(n.x * c.nx + n.y * c.ny + n.z * c.nz) < 0.77) return;
    const o = first + stride * c.slot;
    if (!cut && (!c.surface || c.kind !== WoundKind.hole && c.kind !== WoundKind.crater ||
        c.radius < 0.011 || c.radius > 0.049 || c.loss < 1.05 ||
        data[o + 4] || data[o + 5] || data[o + 6])) return;
    const s = sites[used] ??= { centre: new V(), half: new V(), cell: c, size: 0 };
    s.centre.fromArray(data, o);
    if (used && s.centre.distanceToSquared(sites[0].centre) > (cut ? 0.39 : 0.125) ** 2) return;
    s.half.fromArray(data, o + 4);
    if (cut && s.half.lengthSq() < 0.025 ** 2) return;
    s.cell = c;
    s.size = c.radius + (cut ? 0 : c.tear * TEAR_STEP);
    used++;
  }
  add(fresh);
  if (!used) return;
  const candidates = cut ? lines! : cells;
  for (let j = 0; j < candidates.length && used < LINED_CUTS; j++) {
    const s = candidates[cut ? j : candidates.length - 1 - j];
    if (s !== fresh) add(s);
  }
  for (let i = 1; i < used; i++) for (let j = i + 1; j < used; j++) {
    const island = closed(sites[0], sites[i], sites[j], cut);
    if (!island) continue;
    let blocked = false;
    for (const other of cells) {
      if (other === fresh || other === sites[i].cell || other === sites[j].cell || other.slot < 0 ||
          other.bone !== fresh.bone || other.kind > WoundKind.gash || other.nx * n.x + other.ny * n.y + other.nz * n.z > -0.55) continue;
      const o = first + stride * other.slot;
      v.fromArray(data, o).sub(island.centre);
      w.fromArray(data, o + 4);
      const t = Math.max(-1, Math.min(1, v.dot(w) / Math.max(1e-6, w.lengthSq())));
      if (v.addScaledVector(w, -t).lengthSq() < (other.radius + 0.57 * island.radius) ** 2) { blocked = true; break; }
    }
    if (!blocked) return island;
  }
}
