/**
 * Load paths of a framed building: storeys of floor bays on walls and columns. structuralSolver.ts judges one-piece ruins and
 * outbuildings by their centre of mass; a building of many rooms fails room by room instead.
 *
 * Working up from the ground, a wall or column stands on what is standing under it, or hangs a short way off its neighbour (a
 * lintel, a jagged piece over a hole). A floor bay is held where a load-bearing part is under it. Everywhere else it spans to
 * held bays: in line across the room to both sides, or a short way out from one. How far a bay may span is never less than it
 * spanned when it was built, so an untouched room never falls and a cut one does.
 */
import * as THREE from 'three';
import type { DetachedNodeDecision, StructuralSolveResult } from './structuralSolver';
import type { StructuralCluster, StructuralNode } from './destruction';

/** Metres a floor spans between two held bays the way it was not built to, and juts out from one. */
export const SPAN = 9.6;
export const CANTILEVER = 5.2;
/** How much further than its original span a floor still holds. */
const SLACK = 1.12;
/** Metres a wall piece hangs off the one beside it: over a door, or round a hole. */
export const LINTEL = 3.4;
/** The same for a parapet: a longer one would point into the air where its floor has gone. */
const KERB = 1.4;
/** Metres of ramp that hang on from the deck at its top end, once the length below them has gone. What only its foot holds falls. */
export const RAMP = 9.5;
/** Two parts bear on each other within this. */
const TOUCH = 0.14;
/**
 * A wall or column buckles when less than SHARE of what carried the storey within HOOD metres of it is left, each member counted
 * by the floor it carries: an inner column is worth many outer bays. It also falls when less than TIED of the floor over it
 * within TIES metres is left, because a wall with no floors behind it is only a sheet standing on edge.
 */
const SHARE = 0.46;
const HOOD = 25;
const TIED = 0.5;
const TIES = 14;
/** Below this share of its supports a tall block over a roof comes down. */
const FOOTING = 0.5;

const flat = (n: StructuralNode) => n.kind === 'slab' || n.kind === 'roof' || n.kind === 'catwalk';

/** True when two parts meet over more than an edge. Fracture pieces are taken by their extent. */
export function touching(a: StructuralNode, b: StructuralNode): boolean {
  if (tilted(a) || tilted(b)) return overlap(a, b, 0.35) > -1;
  return overlap(a, b, TOUCH) > 0.12;
}
/** Masonry neither stands on nor hangs off a steel fitting beside it. */
const flimsy = (by: StructuralNode, n: StructuralNode) => n.materialClass === 'concrete' && by.materialClass === 'metal';
const tilted = (n: StructuralNode) => Math.abs(n.baseQuat.x) + Math.abs(n.baseQuat.z) > 1e-3;

/** A length of ramp. It stands by its own two ends, not by the decks it passes. */
const isRamp = (n: StructuralNode) => n.kind === 'catwalk' && tilted(n) && n.half.y < 0.3;

/** Second-largest overlap of the two boxes when they are within `gap` on every axis, else -1. */
function overlap(a: StructuralNode, b: StructuralNode, gap: number): number {
  const ra = tilted(a) ? a.half.length() : 0, rb = tilted(b) ? b.half.length() : 0;
  const x = (ra || a.half.x) + (rb || b.half.x) - Math.abs(a.basePos.x - b.basePos.x);
  if (x < -gap) return -1;
  const y = (ra || a.half.y) + (rb || b.half.y) - Math.abs(a.basePos.y - b.basePos.y);
  if (y < -gap) return -1;
  const z = (ra || a.half.z) + (rb || b.half.z) - Math.abs(a.basePos.z - b.basePos.z);
  if (z < -gap) return -1;
  // The middle one of the three: a meeting along a face has two real overlaps.
  return Math.max(Math.min(x, y), Math.min(Math.max(x, y), z));
}

/** Links every pair of touching parts of a new cluster. */
export function linkFrame(cluster: StructuralCluster): void {
  const order = [...cluster.nodes].sort((a, b) => a.basePos.x - b.basePos.x);
  let widest = 0;
  for (const n of order) widest = Math.max(widest, tilted(n) ? n.half.length() : n.half.x);
  for (let i = 0; i < order.length; i++) {
    const a = order[i]!, reach = a.basePos.x + (tilted(a) ? a.half.length() : a.half.x) + widest + 0.4;
    for (let j = i + 1; j < order.length && order[j]!.basePos.x < reach; j++) {
      const b = order[j]!;
      if (!touching(a, b)) continue;
      cluster.adjacency.get(a.id)!.add(b.id);
      cluster.adjacency.get(b.id)!.add(a.id);
    }
  }
}

/** What the building was built with: `solveFrame` fills it on its first call and measures damage against it. */
export interface AsBuilt {
  /** The way each floor bay spans, by id: metres between its holds along x or z, the other one 0. */
  spans: Map<string, { x: number; z: number }>;
  /** The bearing members that share a storey's load with each one, itself included, and the floor each carries; the floors round it. */
  hoods: Map<string, { bearing: { id: string; weight: number }[]; floors: { id: string; weight: number }[] }>;
  /** What each hanging part hangs from: a member, and the point on it. */
  holds: Map<string, { id: string; at: THREE.Vector3 }[]>;
}
export const asBuilt = (): AsBuilt => ({ spans: new Map(), hoods: new Map(), holds: new Map() });

/** Finds the member behind each authored `holds` point of a new cluster: the nearest, itself left out. The ground holds for good. */
export function findHolds(cluster: StructuralCluster, built: AsBuilt, near: Near): void {
  for (const n of cluster.nodes) if (n.spec.holds) built.holds.set(n.origId, n.spec.holds.map(p => {
    if (p.y <= 0) return { id: GROUND, at: p };
    let best = n, d = Infinity;
    for (const m of cluster.nodes) {
      if (m === n) continue;
      const e = near.distanceTo(m, p);
      if (e < d) { d = e; best = m; }
    }
    return { id: best.origId, at: near.surface(best, p, new THREE.Vector3()) };
  }));
}

/** Where a part is, as the DestructionManager knows it. */
export interface Near {
  distanceTo(node: StructuralNode, at: THREE.Vector3): number;
  surface(node: StructuralNode, from: THREE.Vector3, out: THREE.Vector3): THREE.Vector3;
}

const GROUND = '';
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;

export function solveFrame(cluster: StructuralCluster, built: AsBuilt, near: Near): StructuralSolveResult {
  const nodes = cluster.nodes.filter(n => n.state === 'intact');
  const at = new Map<string, number>();
  nodes.forEach((n, i) => at.set(n.id, i));
  const links = nodes.map(n => {
    const out: number[] = [];
    for (const id of cluster.adjacency.get(n.id) ?? []) { const j = at.get(id); if (j !== undefined) out.push(j); }
    return out;
  });
  const N = nodes.length;
  const stands = new Uint8Array(N), hang = new Float32Array(N).fill(Infinity), held = new Uint8Array(N);
  const reach = DIRS.map(() => new Float32Array(N).fill(Infinity));
  const slabs: number[] = [], uprights: number[] = [], blocks: number[] = [];
  /** Metres of ramp from each length down to what holds its foot, and up to what holds its top. */
  const foothold = new Float32Array(N).fill(Infinity), headhold = new Float32Array(N).fill(Infinity);
  const hanging: number[] = [];
  nodes.forEach((n, i) => (built.holds.has(n.origId) && !n.isFractureCell ? hanging : n.kind === 'tower' ? blocks : flat(n) ? slabs : uprights).push(i));
  // What hangs from a point stands with whatever piece of that member is still there.
  const holders = new Map<string, number[]>();
  for (const list of built.holds.values()) for (const h of list) holders.set(h.id, []);
  if (holders.size) nodes.forEach((n, i) => holders.get(n.origId)?.push(i));
  const alive = (h: { id: string; at: THREE.Vector3 }) => h.id === GROUND || holders.get(h.id)!.some(j => stands[j] === 1 && near.distanceTo(nodes[j]!, h.at) < 0.35);
  const byX = [...slabs].sort((a, b) => nodes[a]!.basePos.x - nodes[b]!.basePos.x), byZ = [...slabs].sort((a, b) => nodes[a]!.basePos.z - nodes[b]!.basePos.z);
  const sweeps = [[...byX].reverse(), byX, [...byZ].reverse(), byZ];
  const top = (n: StructuralNode) => n.basePos.y + n.half.y, foot = (n: StructuralNode) => n.basePos.y - n.half.y;
  const queue: number[] = [];
  // As built, whatever reaches a hold is held: that is where the spans come from.
  const learning = built.spans.size === 0;
  const limit = (n: StructuralNode, axis: 'x' | 'z') => (learning ? 1e6 : Math.max(SPAN, (built.spans.get(n.origId)?.[axis] ?? 0) * SLACK));

  // Each round can only add what the last round's parts carry, so it ends when nothing new stands.
  for (let round = 0, grew = true; grew && round < 16; round++) {
    grew = false;
    for (const i of hanging) {
      if (stands[i]) continue;
      const list = built.holds.get(nodes[i]!.origId)!;
      let up = 0;
      for (const h of list) if (alive(h)) up++;
      if (up * 2 > list.length) { stands[i] = held[i] = 1; hang[i] = 0; DIRS.forEach((_, d) => { reach[d]![i] = 0; }); grew = true; }
    }
    // Uprights, outward from whatever has something standing under it.
    queue.length = 0;
    for (const i of uprights) {
      const n = nodes[i]!;
      if (hang[i] === 0) { queue.push(i); continue; }
      const own = built.holds.get(n.origId);
      const based = own ? own.some(h => near.distanceTo(n, h.at) < 0.7 && alive(h)) : n.anchored || links[i]!.some(j => stands[j] === 1 && nodes[j]!.kind !== 'tower' && !flimsy(nodes[j]!, n) && nodes[j]!.basePos.y < n.basePos.y - 0.2 && top(nodes[j]!) < foot(n) + 0.45 && top(nodes[j]!) > foot(n) - 0.3);
      if (based) { hang[i] = 0; queue.push(i); }
    }
    for (let q = 0; q < queue.length; q++) {
      const i = queue[q]!, n = nodes[i]!;
      for (const j of links[i]!) {
        const m = nodes[j]!;
        if (flat(m) || m.kind === 'tower' || flimsy(n, m)) continue;
        const d = hang[i]! + (m.basePos.y <= n.basePos.y + 0.3 || m.isFractureCell || n.isFractureCell ? Math.hypot(m.basePos.x - n.basePos.x, m.basePos.z - n.basePos.z) + Math.max(0, n.basePos.y - m.basePos.y) : 0);
        if (d < hang[j]! - 1e-4 && d <= (m.supportRole === 'infill' && m.materialClass === 'concrete' && m.structuralMaterial !== 'drywall' ? KERB : LINTEL)) { hang[j] = d; queue.push(j); }
      }
    }
    for (const i of uprights) if (hang[i]! < Infinity && !stands[i]) { stands[i] = 1; grew = true; }

    // Floors: held over an upright, else spanning.
    let fresh = false;
    for (const i of slabs) {
      if (held[i]) continue;
      const n = nodes[i]!;
      if (n.anchored) hang[i] = foothold[i] = 0;
      const ramp = isRamp(n);
      if (ramp) {
        // A ramp in lengths spans from its foot to its top, and hangs a way down from the top alone. A deck it only passes under
        // holds neither.
        const rise = Math.abs(Math.sin(n.spec.roll ?? 0)) * n.half.x, below = foothold[i], above = headhold[i];
        for (const j of links[i]!) {
          const m = nodes[j]!, up = m.basePos.y > n.basePos.y;
          if (stands[j] === 1 && flat(m) && m.kind !== 'catwalk') {
            if (Math.abs(top(m) - n.basePos.y - rise) < 0.5) headhold[i] = 0;
            else if (Math.abs(top(m) - n.basePos.y + rise) < 0.5) foothold[i] = 0;
          }
          if (m.kind !== 'catwalk' || !tilted(m)) continue;
          const d = Math.hypot(m.basePos.x - n.basePos.x, m.basePos.z - n.basePos.z);
          if (up) headhold[i] = Math.min(headhold[i]!, headhold[j]! + d);
          else foothold[i] = Math.min(foothold[i]!, foothold[j]! + d);
        }
        // Word of an end passes from length to length, one a round.
        if (foothold[i] !== below || headhold[i] !== above) grew = true;
      }
      const ok = n.anchored || (ramp ? foothold[i]! + headhold[i]! < Infinity || headhold[i]! <= RAMP : links[i]!.some(j => {
        const m = nodes[j]!;
        if (stands[j] !== 1) return false;
        // A flight on its solid wedge carries the landing it meets. A ramp or a steel deck leans on the floor, not the floor on it.
        if (n.kind !== 'catwalk' && m.kind === 'catwalk' && (!tilted(m) || m.half.y < 0.3)) return false;
        if (n.kind === 'catwalk' || m.kind === 'catwalk') { if (m.basePos.y >= n.basePos.y + 0.6 || m.kind === 'tower') return false; hang[i] = 0; return true; }
        return !flat(m) && m.supportRole === 'load_bearing' && foot(m) < foot(n) - 0.5 && top(m) > foot(n) - 0.2;
      }));
      if (ok) { held[i] = 1; fresh = true; DIRS.forEach((_, d) => { reach[d]![i] = 0; }); }
    }
    if (fresh || round === 0) {
      DIRS.forEach(([dx, dz], d) => {
        const r = reach[d]!;
        for (const i of sweeps[d]!) {
          const n = nodes[i]!;
          if (held[i] || isRamp(n)) continue;
          for (const j of links[i]!) {
            const m = nodes[j]!;
            if (!flat(m) || m.kind === 'catwalk' || r[j] === Infinity) continue;
            const x = m.basePos.x - n.basePos.x, z = m.basePos.z - n.basePos.z, along = x * dx + z * dz, len = Math.hypot(x, z);
            if (along < len * 0.6) continue;
            // A worn or narrow piece carries less: it counts as a longer way to go.
            const weak = m.isFractureCell || n.isFractureCell ? 1.35 : 1;
            r[i] = Math.min(r[i]!, r[j]! + len * weak);
          }
        }
      });
      for (const i of slabs) {
        if (stands[i]) continue;
        const a = reach[0]![i]! + reach[1]![i]!, b = reach[2]![i]! + reach[3]![i]!;
        const near = Math.min(reach[0]![i]!, reach[1]![i]!, reach[2]![i]!, reach[3]![i]!);
        if (a <= limit(nodes[i]!, 'x') || b <= limit(nodes[i]!, 'z') || near <= CANTILEVER) { stands[i] = 1; grew = true; }
      }
    }
  }
  // The block over the roof: enough of what is under it, and its weight inside that. Nothing else stands on it.
  if (blocks.length && towerStands(cluster, nodes, stands)) for (const i of blocks) stands[i] = 1;

  const detached: DetachedNodeDecision[] = [];
  for (let i = 0; i < N; i++) {
    if (stands[i]) continue;
    const n = nodes[i]!;
    // It swings down away from the side that still holds.
    let x = 0, z = 0;
    const own = built.holds.get(n.origId);
    if (own) for (const h of own) { x += n.basePos.x - h.at.x; z += n.basePos.z - h.at.z; }
    else if (flat(n)) DIRS.forEach(([dx, dz], d) => { const w = 1 / (1 + reach[d]![i]!); x -= dx * w; z -= dz * w; });
    const l = Math.hypot(x, z);
    detached.push({ nodeId: n.id, reason: l > 0.02 ? 'cantilever' : 'disconnected', tipDirX: l > 0.02 ? x / l : 0, tipDirZ: l > 0.02 ? z / l : 0 });
  }
  if (learning) {
    for (const i of slabs) {
      // The middle of a wide bay reaches no support in a straight line: it lies on those round it that do.
      if (!stands[i]) {
        const n = nodes[i]!;
        built.holds.set(n.origId, links[i]!.filter(j => stands[j]).map(j => nodes[j]!).filter(m => m.kind === n.kind).map(m => ({ id: m.origId, at: near.surface(m, n.basePos, new THREE.Vector3()) })));
      }
      const x = reach[0]![i]! + reach[1]![i]!, z = reach[2]![i]! + reach[3]![i]!;
      // One that only juts out from its neighbours has no span of its own.
      built.spans.set(nodes[i]!.origId, Math.min(x, z) === Infinity ? { x: 0, z: 0 } : x <= z ? { x, z: 0 } : { x: 0, z });
    }
    const bearing = nodes.filter(n => n.supportRole === 'load_bearing'), carries = new Map<string, number>();
    const under = (m: StructuralNode, n: StructuralNode) => Math.abs(top(m) - foot(n)) < 0.6;
    const apart = (a: StructuralNode, b: StructuralNode) => Math.hypot(Math.max(0, Math.abs(a.basePos.x - b.basePos.x) - a.half.x - b.half.x), Math.max(0, Math.abs(a.basePos.z - b.basePos.z) - a.half.z - b.half.z));
    const weight = (n: StructuralNode) => n.half.x * n.half.z;
    const floors = slabs.map(i => nodes[i]!).filter(n => n.kind !== 'catwalk');
    for (const f of floors) {
      // Each bay's weight goes to the nearest member that reaches down to the storey's floor: a lintel carries nothing.
      let best: StructuralNode | null = null, d = Infinity;
      for (const m of bearing) if (m.half.y > 1 && under(m, f)) { const e = Math.hypot(apart(m, f), 0.01 * m.basePos.distanceTo(f.basePos)); if (e < d) { d = e; best = m; } }
      if (best) carries.set(best.id, (carries.get(best.id) ?? 0) + weight(f));
    }
    for (const n of bearing) {
      const near = (m: StructuralNode, far: number) => Math.hypot(m.basePos.x - n.basePos.x, m.basePos.z - n.basePos.z) < far;
      built.hoods.set(n.origId, {
        bearing: bearing.filter(m => carries.has(m.id) && Math.abs(top(m) - top(n)) < 1 && near(m, HOOD)).map(m => ({ id: m.origId, weight: carries.get(m.id)! })),
        floors: floors.filter(f => under(n, f) && near(f, TIES)).map(f => ({ id: f.origId, weight: weight(f) })),
      });
    }
    return { detached: detached.filter(d => !built.holds.has(d.nodeId)), overloaded: [] };
  }
  // What is left of each member, then of each neighbourhood.
  const left = new Map<string, number>();
  for (let i = 0; i < N; i++) if (stands[i]) left.set(nodes[i]!.origId, (left.get(nodes[i]!.origId) ?? 0) + (nodes[i]!.piece?.fraction ?? 1));
  const short = (list: readonly { id: string; weight: number }[], share: number): boolean => {
    let all = 0, now = 0;
    for (const m of list) { all += m.weight; now += m.weight * (left.get(m.id) ?? 0); }
    return now < all * share;
  };
  const crowded = new Set<string>();
  for (const [id, hood] of built.hoods) if (left.has(id) && (short(hood.bearing, SHARE) || short(hood.floors, TIED))) crowded.add(id);
  const overloaded: string[] = [];
  if (crowded.size) for (let i = 0; i < N; i++) if (stands[i] && crowded.has(nodes[i]!.origId)) overloaded.push(nodes[i]!.id);
  return { detached, overloaded };
}

/** The share of a tall block's footprint still carried, and the way its weight lies off the middle of what carries it. */
export function towerFooting(cluster: StructuralCluster, stands?: (n: StructuralNode) => boolean): { share: number; lean: { x: number; z: number } } {
  const base = cluster.nodes.filter(n => n.kind === 'tower' && n.state === 'intact');
  const low = Math.min(...base.map(n => n.basePos.y - n.half.y));
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const n of base) {
    if (n.basePos.y - n.half.y > low + 0.1) continue;
    x0 = Math.min(x0, n.basePos.x - n.half.x); x1 = Math.max(x1, n.basePos.x + n.half.x);
    z0 = Math.min(z0, n.basePos.z - n.half.z); z1 = Math.max(z1, n.basePos.z + n.half.z);
  }
  // Bearing walls and columns of the storey under it, by the length that runs beneath the footprint, right down to the street.
  let whole = 0, left = 0, x = 0, z = 0;
  let roof = 0, sound = 0;
  for (const group of cluster.cellGroups.values()) {
    const s = group[0]!.spec, pos = s.pos as { x: number; y: number; z: number }, half = s.half as { x: number; y: number; z: number };
    if (s.kind === 'slab' && Math.abs(pos.y + half.y - low) < 0.1 && pos.x > x0 && pos.x < x1 && pos.z > z0 && pos.z < z1) {
      roof += half.x * half.z;
      for (const n of group) if (n.state === 'intact') sound += half.x * half.z * (n.piece?.fraction ?? 1);
    }
    if (s.supportRole !== 'load_bearing') continue;
    if (pos.y > low || pos.x + half.x < x0 - 1 || pos.x - half.x > x1 + 1 || pos.z + half.z < z0 - 2.4 || pos.z - half.z > z1 + 2.4) continue;
    const size = Math.max(half.x, half.z) * half.y;
    whole += size;
    for (const n of group) {
      if (n.state !== 'intact' || (stands && !stands(n))) continue;
      const part = size * (n.piece?.fraction ?? 1);
      left += part; x += n.basePos.x * part; z += n.basePos.z * part;
    }
  }
  if (whole === 0) return { share: 0, lean: { x: 0, z: 1 } };
  // It leans away from the middle of what is left under it.
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  return { share: Math.min(left / whole, roof ? sound / roof : 1), lean: left > 0 ? { x: (cx - x / left) / (x1 - x0), z: (cz - z / left) / (z1 - z0) } : { x: 0, z: 1 } };
}

function towerStands(cluster: StructuralCluster, nodes: StructuralNode[], stands: Uint8Array): boolean {
  const ok = new Set<StructuralNode>();
  nodes.forEach((n, i) => { if (stands[i]) ok.add(n); });
  const { share, lean } = towerFooting(cluster, n => ok.has(n));
  return share >= FOOTING && Math.hypot(lean.x, lean.z) < 0.4;
}
