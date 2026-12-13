import { Vector3 as V } from 'three';
import type { DamageCell } from './damageMemory';
import { WoundKind, WoundRegion } from './wounds';

/** Two material patches have only a small area in common. Restrict the
 * search to measured points on the same sheet in the original pose.
 * Retired cells still preserve their losses but have no moving rim. */
export function adjacentSite(c: DamageCell, cells: readonly DamageCell[]): DamageCell | undefined {
  let best: DamageCell | undefined, cost = Infinity;
  for (const b of cells) {
    if (b === c || !b.surface || !b.visible || b.bone !== c.bone || b.regions !== c.regions ||
        b.radius < 0.006 || b.kind === WoundKind.sear || b.regions & (WoundRegion.cranial | WoundRegion.channel)) continue;
    const dx = b.cx - c.cx, dy = b.cy - c.cy, dz = b.cz - c.cz;
    const d2 = dx * dx + dy * dy + dz * dz;
    const span = Math.min(0.098, c.radius + b.radius + 0.044);
    if (d2 > span * span || d2 < 1e-6 || c.nx * b.nx + c.ny * b.ny + c.nz * b.nz < 0.72) continue;
    const gap = dx * (c.nx + b.nx) + dy * (c.ny + b.ny) + dz * (c.nz + b.nz);
    const d = Math.sqrt(d2);
    if (Math.abs(gap) > 0.005 + d * 0.36) continue;
    // Prefer a short ligament, with a distance tie-break inside overlaps.
    const width = Math.max(0, d - c.radius - b.radius) + 0.25 * d;
    if (width < cost) { best = b; cost = width; }
  }
  return best;
}

export interface MaterialPatch {
  cell?: DamageCell;
  radius: number;
  /** Points and rest positions share the patch's material frame. */
  readonly p: readonly V[];
  readonly axes: readonly [V, V, V];
}

const left = new V(), right = new V(), diff = new V(), local = new V(), corr = new V();

function sector(p: MaterialPatch, dir: V): number {
  return (Math.round(Math.atan2(dir.dot(p.axes[1]), dir.dot(p.axes[0])) * (4 / Math.PI)) + 8) & 7;
}

/** Sample the inner edge of a torn sector. Above a failed spoke the
 * centre is no longer allowed to pull this section across the gap. */
function sample(p: MaterialPatch, rest: readonly V[], centre: number, i: number, t: number, out: V): void {
  const edge = centre + i + 1;
  local.subVectors(p.p[edge]!, rest[edge]!).multiplyScalar(t);
  local.addScaledVector(p.p[centre]!, 1 - t).addScaledVector(rest[centre]!, t - 1);
  const [x, y, z] = p.axes;
  out.copy(x).multiplyScalar(local.x).addScaledVector(y, local.y).addScaledVector(z, local.z).multiplyScalar(p.radius);
}

function pull(p: MaterialPatch, centre: number, i: number, t: number, amount: number): void {
  const [x, y, z] = p.axes;
  local.set(corr.dot(x), corr.dot(y), corr.dot(z)).multiplyScalar(amount / p.radius);
  p.p[centre]!.addScaledVector(local, 1 - t);
  p.p[centre + i + 1]!.addScaledVector(local, t);
}

/** A middle band and two shoulders in each layer share load. Distances
 * act in metres in bind space. Each patch may have a different radius,
 * winding and inclination. No angular average of the two frames. */
export class TissueCoupling {
  private readonly along = new V();
  private a?: MaterialPatch;
  private b?: MaterialPatch;
  private i = 0;
  private j = 0;
  private weightA = 0;
  private weightB = 0;
  private width = 0;
  private strength = 0;

  bind(a?: MaterialPatch, b?: MaterialPatch): void {
    this.a = a;
    this.b = b;
    const ca = a?.cell, cb = b?.cell;
    if (!a || !b || !ca || !cb) return;
    const d = this.along.set(cb.cx - ca.cx, cb.cy - ca.cy, cb.cz - ca.cz).length();
    this.along.multiplyScalar(1 / Math.max(d, 0.0001));
    this.i = sector(a, this.along);
    this.j = (sector(b, this.along) + 4) & 7;
    this.width = Math.max(0.009, d - 0.62 * (ca.radius + cb.radius));
    this.strength = Math.min(1, Math.max(0, 1.2 - this.width * 16));
    this.weightA = Math.min(0.85, Math.max(0.27, ca.radius / (a.radius * 0.54)));
    this.weightB = Math.min(0.85, Math.max(0.27, cb.radius / (b.radius * 0.54)));
  }

  /** Check for rupture only during the physical contact. During subsequent
   * steps the same constraints transmit motion but cannot change topology. */
  solve(rest: readonly V[], loaded: boolean): void {
    const a = this.a, b = this.b, ca = a?.cell, cb = b?.cell;
    if (!a || !b || !ca || !cb || !this.strength) return;
    for (let layer = 0; layer < 2; layer++) {
      const base = layer * 9;
      for (let k = 0; k < 3; k++) {
        const side = k === 0 ? 0 : k === 1 ? -1 : 1;
        const i = (this.i + side) & 7, j = (this.j - side) & 7;
        const bitA = 1 << (8 * layer + i), bitB = 1 << (8 * layer + j);
        if ((ca.breaks & bitA) || (cb.breaks & bitB)) continue;
        sample(a, rest, base, i, this.weightA, left);
        sample(b, rest, base, j, this.weightB, right);
        diff.subVectors(right, left);
        const len = this.width + (side ? 0.006 : 0);
        const strain = Math.sqrt(Math.max(0, 1 + (2 * len * diff.dot(this.along) + diff.lengthSq()) / (len * len))) - 1;
        if (loaded && strain > 0) {
          const support = layer ? Math.min(ca.muscle, cb.muscle) : Math.min(ca.skin, cb.skin);
          const threshold = (layer ? 0.18 : 0.105) + support * (layer ? 0.24 : 0.18) + (side ? 0.046 : 0);
          if (strain > threshold) {
            ca.breaks |= bitA;
            cb.breaks |= bitB;
            continue;
          }
        }
        // Share shear as well as axial tension. The equal, opposite
        // correction enters the next Verlet step as a transmitted impulse.
        corr.copy(diff).clampLength(0, 0.012);
        const k0 = this.strength * (side ? 0.18 : 0.34) * (layer ? 0.82 : 1);
        pull(a, base, i, this.weightA, k0);
        pull(b, base, j, this.weightB, -k0);
      }
    }
  }
}
