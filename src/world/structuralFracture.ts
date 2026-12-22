/**
 * A panel breaks around the point which loaded it. Keep its unchipped fracture planes for
 * rigid-body contact and load transfer. Only the render mesh adds small-scale spalling.
 */
import * as THREE from 'three';
import { clamp } from '../core/math';
import type { StructuralNodeSpec } from './destruction';
import type { FractureGridPlan, MaterialClass } from './fracture';

interface Point { u: number; v: number }
export interface FractureVertex extends Point {
  /** Adjacent piece across the edge starting here. Negative along the original perimeter. */
  peer: number;
  /** Maximum roughness preserving winding on both sides of the break. */
  roughness: number;
  segments: number;
}

export interface FracturePiece {
  id: string;
  cellIndex: number;
  seed: number;
  plan: FractureGridPlan;
  localOffset: THREE.Vector3;
  half: THREE.Vector3;
  anchored: boolean;
  touchesFoot: boolean;
  /** The local, CCW outline. Its edges are the actual load-transfer graph. */
  edges: FractureVertex[];
  /** Extruded convex prism in body coordinates. */
  hull: Float32Array;
  area: number;
  fraction: number;
  /** Fraction of this upright's width still bonded to the ground. */
  footing: number;
  /** Point on this face nearest the original impact, for the compressed central wound. */
  strike: Point;
  strikeSide: number;
}

/** Long supports shear across their grain. A broad slab breaks in its own plane.
 * Skip hand-modelled skins, glazing and explicitly indivisible spans. */
export function stressPlan(spec: StructuralNodeSpec, half: THREE.Vector3): FractureGridPlan | null {
  if ((spec.geometry && !spec.skinBreaks) || spec.mat === 'glass' || spec.structuralMaterial === 'glass' ||
      spec.dropDamage || spec.breakaway || spec.pitch || spec.roll ||
      (spec.fractureGrid?.[0] === 1 && spec.fractureGrid[1] === 1)) return null;
  const column = spec.kind === 'column';
  if (!column && spec.kind !== 'wall' && spec.kind !== 'slab' && spec.kind !== 'roof') return null;
  const nAxis = !column && half.y <= Math.min(half.x, half.z) ? 1 : half.x < half.z ? 0 : 2;
  const uAxis = nAxis === 0 ? 2 : 0, vAxis = nAxis === 1 ? 2 : 1;
  const width = half.getComponent(uAxis) * 2, height = half.getComponent(vAxis) * 2;
  const thickness = half.getComponent(nAxis) * 2;
  if (column) {
    if (height < 1.85 || width < 0.32 || thickness < 0.2) return null;
  } else if (!spec.fractureGrid && (Math.min(width, height) < 0.65 || width * height < 1.5 || thickness > 1.5)) return null;
  const target = spec.fractureGrid ? spec.fractureGrid[0] * spec.fractureGrid[1] :
    column ? 3 + Math.floor(height / 3.5) : Math.round(3 + Math.sqrt(width * height) * 1.15);
  // This is a count budget only. There are no rows in the physical partition.
  return { cols: clamp(Math.round(target), 3, 14), rows: 1, nAxis, uAxis, vAxis, handedness: nAxis === 2 ? 1 : -1 };
}

function seedOf(id: string): number {
  let seed = 2166136261;
  for (let i = 0; i < id.length; i++) seed = Math.imul(seed ^ id.charCodeAt(i), 16777619);
  return seed >>> 0;
}

export function noise(seed: number, index: number): number {
  let h = seed ^ Math.imul(index + 41, 0x9e3779b9);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Clip to the half-plane closer to p than to q, with material-dependent grain direction. */
function clip(poly: Point[], p: Point, q: Point, su: number, sv: number): Point[] {
  const nx = (q.u - p.u) * su, ny = (q.v - p.v) * sv;
  const plane = ((p.u + q.u) * nx + (p.v + q.v) * ny) / 2;
  const out: Point[] = [];
  let a = poly[poly.length - 1]!, da = a.u * nx + a.v * ny - plane;
  for (const b of poly) {
    const db = b.u * nx + b.v * ny - plane;
    if ((da > 0) !== (db > 0)) {
      const t = da / (da - db);
      out.push({ u: a.u + (b.u - a.u) * t, v: a.v + (b.v - a.v) * t });
    }
    if (db <= 0) out.push(b);
    a = b;
    da = db;
  }
  return out;
}

function centre(poly: Point[]): Point & { area: number } {
  let u = 0, v = 0, sum = 0;
  let a = poly[poly.length - 1]!;
  for (const b of poly) {
    const cross = a.u * b.v - a.v * b.u;
    u += (a.u + b.u) * cross;
    v += (a.v + b.v) * cross;
    sum += cross;
    a = b;
  }
  return { u: u / (3 * sum), v: v / (3 * sum), area: sum * 0.5 };
}

export function stressFracture(
  spec: StructuralNodeSpec, half: THREE.Vector3, plan: FractureGridPlan, hit: THREE.Vector3, material: MaterialClass,
): FracturePiece[] {
  const { uAxis: u, vAxis: v, nAxis: n } = plan;
  const w = half.getComponent(u), h = half.getComponent(v), t = half.getComponent(n);
  const strike = {
    u: clamp(hit.getComponent(u), -w * 0.97, w * 0.97),
    v: clamp(hit.getComponent(v), -h * 0.97, h * 0.97),
  };
  const pos = spec.pos instanceof THREE.Vector3 ? spec.pos.toArray() : spec.pos;
  const seed = seedOf([spec.id, ...pos, Math.round(strike.u * 20), Math.round(strike.v * 20)].join('|'));
  let draw = 0;
  const random = () => noise(seed, draw++);
  const count = plan.cols * plan.rows;
  // Stretch the cells along fibres. Also limit aspect ratio on narrow piers so a
  // fracture crosses them obliquely, leaving a sloping stump and a load-bearing lip.
  const grain = material === 'wood' ? 0.23 : material === 'metal' ? 0.61 : 1;
  const su = Math.min(1, (h * 2.6 / w) ** 2) * (w > h ? grain : 1);
  const sv = Math.min(1, (w * 2.6 / h) ** 2) * (h >= w ? grain : 1);
  const distance = (a: Point, b: Point) => (a.u - b.u) ** 2 * su + (a.v - b.v) ** 2 * sv;
  const sites = [strike];
  const spacing = Math.sqrt(4 * w * h * Math.sqrt(su * sv) / count);
  // A broken ring close to the hit, then coarser, uneven pieces towards the perimeter.
  const phase = random() * Math.PI * 2;
  const spokes = Math.min(6, Math.floor(count * 0.57));
  for (let i = 0; i < spokes; i++) {
    const a = phase + (i + (random() - 0.5) * 0.33) * Math.PI * 2 / spokes;
    const radius = spacing * (0.59 + random() * 0.39);
    const p = { u: strike.u + radius * Math.cos(a) / Math.sqrt(su), v: strike.v + radius * Math.sin(a) / Math.sqrt(sv) };
    if (Math.abs(p.u) < w * 0.97 && Math.abs(p.v) < h * 0.97) sites.push(p);
  }
  while (sites.length < count) {
    let candidate = strike, best = -1;
    for (let i = 0; i < 16; i++) {
      const p = { u: (random() * 2 - 1) * w * 0.94, v: (random() * 2 - 1) * h * 0.94 };
      let d = Infinity;
      for (const site of sites) d = Math.min(d, distance(p, site));
      if (d > best) { candidate = p; best = d; }
    }
    sites.push(candidate);
  }

  const cells = sites.map(site => {
    let poly = [{ u: -w, v: -h }, { u: w, v: -h }, { u: w, v: h }, { u: -w, v: h }];
    for (const other of sites) if (site !== other) poly = clip(poly, site, other, su, sv);
    poly = poly.filter((a, i) => distance(a, poly[(i + 1) % poly.length]!) > 1e-14);
    return { site, poly, center: centre(poly) };
  });

  return cells.map(({ site, poly, center }, cellIndex) => {
    const localOffset = new THREE.Vector3().setComponent(u, center.u).setComponent(v, center.v);
    const extent = new THREE.Vector3().setComponent(n, t);
    const hull = new Float32Array(poly.length * 6);
    const edges: FractureVertex[] = [];
    let footing = 0;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]!, b = poly[(i + 1) % poly.length]!;
      const du = b.u - a.u, dv = b.v - a.v, length = Math.hypot(du, dv);
      const mid = { u: (a.u + b.u) / 2, v: (a.v + b.v) / 2 };
      const face = Math.abs(mid.u) >= w - 1e-7 || Math.abs(mid.v) >= h - 1e-7;
      let peer = -1;
      if (!face) {
        let best = Infinity;
        for (let j = 0; j < sites.length; j++) {
          if (j === cellIndex) continue;
          const d = distance(mid, sites[j]!);
          if (d < best) { best = d; peer = j; }
        }
      } else if (mid.v < -h + 1e-7) footing += length / (w * 2);
      // Keep both centroid fans positively wound, even on a very thin corner.
      const segments = face ? 1 : clamp(Math.ceil(length / 0.28), 2, 8);
      const limit = (p: Point) => {
        const proj = Math.abs((p.u - mid.u) * du + (p.v - mid.v) * dv) + length * length * 0.5;
        return Math.abs((p.u - mid.u) * dv - (p.v - mid.v) * du) * length / (proj * segments) * 0.38;
      };
      const roughness = peer < 0 ? 0 : Math.min(limit(center), limit(cells[peer]!.center), length / segments * 0.36, t * 0.74);
      const x = a.u - center.u, y = a.v - center.v;
      edges.push({ u: x, v: y, peer, roughness, segments });
      extent.setComponent(u, Math.max(extent.getComponent(u), Math.abs(x)));
      extent.setComponent(v, Math.max(extent.getComponent(v), Math.abs(y)));
      for (const off of [6 * i, 6 * i + 3]) {
        hull[off + u] = x;
        hull[off + v] = y;
        hull[off + n] = off % 6 === 0 ? -t : t;
      }
    }
    const touchesFoot = n === 1 || footing > 0;
    return {
      id: spec.id + '#' + cellIndex, cellIndex, seed, plan, localOffset, half: extent, edges, hull,
      touchesFoot, anchored: spec.anchored && touchesFoot, area: center.area, fraction: center.area / (4 * w * h), footing,
      strike: { u: site.u - center.u, v: site.v - center.v }, strikeSide: hit.getComponent(n) < 0 ? -1 : 1,
    };
  });
}

/** Distance to the actual nominal prism in local coordinates, including recessed corners. */
export function pieceDistance(piece: FracturePiece, local: THREE.Vector3): number {
  const { uAxis, vAxis, nAxis } = piece.plan;
  const u = local.getComponent(uAxis), v = local.getComponent(vAxis);
  let inside = true, d2 = Infinity;
  let a = piece.edges[piece.edges.length - 1]!;
  for (const b of piece.edges) {
    const x = u - a.u, y = v - a.v, du = b.u - a.u, dv = b.v - a.v;
    if (x * dv > y * du) inside = false;
    const f = clamp((x * du + y * dv) / (du * du + dv * dv), 0, 1);
    d2 = Math.min(d2, (x - du * f) ** 2 + (y - dv * f) ** 2);
    a = b;
  }
  const dn = Math.max(0, Math.abs(local.getComponent(nAxis)) - piece.half.getComponent(nAxis));
  return inside ? dn : Math.sqrt(d2 + dn * dn);
}
