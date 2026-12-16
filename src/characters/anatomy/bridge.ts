/** Material spanning the narrow waist of two overlapping openings. The
 * exposed skin and a narrower cord below it follow different broken spokes. */
import { Vector3 as V } from 'three';
import type { DamageCell } from './damageMemory';
import type { MaterialCuts } from './cutField';
import type { FibreSpan } from './fibreMotion';
import { Gore5 } from '../../core/gore5';
import { adjacentSite, stripCost } from './tissueCoupling';
import { splitAt } from './tissueField';

interface Opening {
  centre: V;
  outward: V;
  radius: number;
  cell?: DamageCell;
}

type Strip = (a: number, b: number, width: number) => void;
type Vertex<T> = (root: T, at: V, material: number, t: number, tone: number) => number;

/** Give each seam to the older cell, even when a new impact changes
 * the order of shader slots. Keep a bounded set of short, non-skipping
 * connections so one opening can retain a separate bridge on each side. */
export function matchBridges<T extends Opening>(visible: readonly T[], cells: readonly DamageCell[], cuts?: MaterialCuts): Map<T, T[]> {
  const pairs = new Map<T, T[]>();
  const candidates: { left: T; right: T; cost: number; from: number; to: number }[] = [];
  for (const m of visible) {
    const a = m.cell;
    if (!a || a.bone < 0 || !a.visible) continue;
    if (!Gore5.tissue) {
      const b = adjacentSite(a, cells);
      if (!b || !b.tear || cells.indexOf(a) >= cells.indexOf(b) || adjacentSite(b, cells) !== a) continue;
      const n = visible.find(v => v.cell === b);
      if (n && n.outward.dot(m.outward) > 0.75) pairs.set(m, [n]);
      continue;
    }
    const from = cells.indexOf(a);
    for (const n of visible) {
      const b = n.cell;
      if (!b || !b.tear || n.outward.dot(m.outward) <= 0.75 || Math.min(a.muscle, b.muscle) < 0.04) continue;
      const to = cells.indexOf(b);
      if (from >= to || cuts?.crosses(a, b.cx, b.cy, b.cz)) continue;
      const cost = stripCost(a, b, visible);
      if (Number.isFinite(cost)) candidates.push({ left: m, right: n, cost, from, to });
    }
  }
  candidates.sort((a, b) => a.cost - b.cost || a.from - b.from || a.to - b.to);
  // At most five fitted connections for six visible mouths.
  for (let i = 0; i < Math.min(5, candidates.length); i++) {
    const { left, right } = candidates[i]!;
    const group = pairs.get(left);
    if (group) group.push(right);
    else pairs.set(left, [right]);
  }
  return pairs;
}

/** The roots lie beyond both lips. A failed root fit at a silhouette or
 * under a third opening leaves the gap clear. Reuse the fitted wall draw. */
export function spanBridge<T extends { bind: V }>(m: Opening, n: Opening, rootAt: (p: V) => T | null,
    add: Vertex<T>, join: Strip, spans: FibreSpan[]): void {
  const a = m.cell!, b = n.cell!;
  const support = Math.min(a.muscle, b.muscle);
  if (support < 0.04 || Math.min(m.radius, n.radius) < 0.012) return;
  const axis = new V().addVectors(m.outward, n.outward).normalize();
  const along = new V().subVectors(n.centre, m.centre).projectOnPlane(axis);
  const d = along.length();
  if (d < Math.max(m.radius, n.radius) * 0.70 || d >= m.radius + n.radius) return;
  // Intersect the tangent circles. Keep the chord away from either centre.
  const u = 0.5 + (m.radius * m.radius - n.radius * n.radius) / (2 * d * d);
  if (u < 0.18 || u > 0.82) return;
  const half = Math.sqrt(Math.max(0, m.radius ** 2 - (d * u) ** 2));
  if (half < 0.005 || half > 0.041) return;
  const centre = new V().lerpVectors(m.centre, n.centre, u);
  along.normalize();
  const cross = new V().crossVectors(axis, along);
  const at = new V();
  const reach = half + 0.005;
  const low = rootAt(at.copy(centre).addScaledVector(cross, -reach));
  const high = rootAt(at.copy(centre).addScaledVector(cross, reach));
  if (!low || !high || low.bind.distanceTo(high.bind) > 2.45 * reach) return;
  const toward = new V(b.cx - a.cx, b.cy - a.cy, b.cz - a.cz);
  const back = toward.clone().negate();
  const seed = a.cy * 61.4 + b.cx * 107.3 + b.cz * 49.3;
  const key = 'bridge/' + b.cx + '/' + b.cy + '/' + b.cz;
  const width = Math.min(0.009, 0.37 * half, 0.21 * d);
  for (const deep of [false, true]) {
    const parted = Math.max(splitAt(a, toward, deep), splitAt(b, back, deep)) >= 0.5;
    const worn = 1 - (deep ? support : Math.min(a.skin, b.skin));
    if (!deep && worn >= 1 && support < 0.62) continue;
    const count = deep ? 3 : 5, steps = parted ? 5 : 10;
    const band = width * (deep ? 0.32 : 1) * (1 - 0.23 * worn);
    const name = key + (deep ? '/inner' : '/lip');
    for (let side = -1; side <= (parted ? 1 : -1); side += 2) {
      const root = side < 0 ? low : high, far = side < 0 ? high : low;
      const tip = parted ? 0.38 - worn * 0.13 + Math.sin(seed + side) * 0.05 : 1;
      let prev = -1;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps, flex = parted ? t : 4 * t * (1 - t);
        // Sample the same grain on both sides of a split. A surviving
        // tapered bridge narrows unevenly and rolls along its length.
        const s = side < 0 ? t * tip : 1 - t * tip;
        const wobble = Math.sin(seed + s * 6.6 + (deep ? 1.9 : 0));
        const ripple = Math.sin(s * 21.2 - seed);
        const extent = band * (1 + flex * (0.15 * wobble - (parted ? 0.76 : 0.50)));
        const drift = width * (deep ? 0.48 : -0.09) + flex *
          (width * ((deep ? 0.32 : 0.51) * wobble + 0.12 * ripple) + (parted ? side * band * 0.58 : 0));
        const lift = (deep ? -0.008 : -0.003) + flex *
          ((deep ? 0.001 : 0.003) + wobble * 0.0023 + (parted ? 0.006 * t : 0));
        let first = -1;
        for (let k = 0; k < count; k++) {
          const edge = 2 * k / (count - 1) - 1, ridge = 1 - Math.abs(edge);
          const run = t * tip + (parted ? t * t * 0.035 * Math.sin(seed + k * 3.8) : 0);
          const notch = Math.abs(edge) * flex * (0.15 * ripple + 0.08 * Math.sin(14 * s + edge * 4.1));
          at.lerpVectors(root.bind, far.bind, run).addScaledVector(along, drift + extent * edge * (1 + notch))
            .addScaledVector(axis, lift + extent * (ridge * 0.41 + edge * wobble * 0.65 * flex));
          const id = add(run < 0.5 ? root : far, at, deep ? 6 : 9,
            deep ? flex : s, deep ? 0.14 + 0.78 * ridge : k / (count - 1));
          if (k === 0) first = id;
        }
        if (i) join(prev, first, count);
        else spans.push({ key: name, seam: parted ? 'bridge' : undefined,
          grain: seed - Math.floor(seed), first, rows: steps + 1, width: count, side: parted ? side : 0,
          outer: !deep, neighbour: b });
        prev = first;
      }
    }
  }
}
