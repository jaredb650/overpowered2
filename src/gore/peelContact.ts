import { Vector3 as V } from 'three';
import type { PeelMotion } from './peelMotion';
import { backing, NODES, ROWS, type SurfaceCut } from './peelSurface';
import { PosedContacts } from './stripContact';

// Only live between the first and last link passes of a single substep.
const planes = Array.from({ length: NODES }, () => ({ normal: new V(), slip: new V(), level: 0, depth: 0 }));
const n = new V(), slip = new V(), offset = new V();

/** Unilateral point constraints for a bending patch. Both halves share
 * the same four poses, even after they fall in different directions. */
export class PeelContact extends PosedContacts {
  private readonly pad = [0, 0];

  /** The lattice describes a tangent plane. A curved patch can have a
   * backing several millimetres behind it. Fit each half separately. */
  fit(cut: SurfaceCut): this {
    this.pad.fill(backing(cut.rigid, 0));
    for (const v of cut.vertices) {
      const b = v.first < 2 * ROWS ? 0 : 1;
      this.pad[b] = Math.min(0.010, Math.max(this.pad[b]!, backing(cut.rigid, v.u) - v.depth));
    }
    return this;
  }

  scan(m: PeelMotion, dt: number): boolean {
    // The original skin already has its own tangent guard at the hinge.
    const radius = m.width + m.length, reach = radius + 0.055 + dt * 5;
    return this.select(m.age + dt, dt, m.leaves[0].centre, reach, m.held ? Infinity : radius, m.leaves[1].centre);
  }

  sweep(m: PeelMotion, prior: V[], fraction: number): number {
    let mask = 0;
    // A straight cell over a curved surface cuts slightly into the arc.
    const span2 = m.width ** 2 + (m.length / (ROWS - 1)) ** 2;
    const lining = backing(m.rigid, 0);
    for (let i = 0; i < this.count; i++) {
      const surface = this.slots[i]!;
      surface.advance(fraction);
      const curve = surface.radius ? Math.min(0.003, span2 / (8 * surface.radius)) : 0;
      for (let b = 0; b < 2; b++) {
        const fixed = m.held & (1 << b);
        // The surrounding outfit takes up the inset at a pinned edge.
        const pad = fixed ? lining : (this.pad[b]! || lining) + curve;
        const first = b * 2 * ROWS + (fixed ? 2 : 0);
        for (let k = first; k < (b + 1) * 2 * ROWS; k++) {
          const point = m.p[k]!;
          const depth = surface.sweep(prior[k]!, point, pad, n, slip);
          if (!depth) continue;
          const plane = planes[k]!;
          if ((mask & (1 << k)) && depth <= plane.depth) continue;
          mask |= 1 << k;
          plane.depth = depth;
          plane.normal.copy(n);
          plane.level = point.dot(n) + Math.min(0.05, depth);
          // Friction can only take as much slide as the normal load
          // permits. Apply it once, not once per link iteration.
          plane.slip.copy(slip).clampLength(0, Math.min(0.018, depth * (m.rigid ? 0.26 : 0.47)));
        }
      }
    }
    return mask;
  }

  project(m: PeelMotion, mask: number, first: boolean): void {
    while (mask) {
      const k = 31 - Math.clz32(mask);
      mask ^= 1 << k;
      const { normal, level, slip } = planes[k]!, p = m.p[k]!;
      const depth = level - p.dot(normal);
      if (depth <= 0) continue;
      p.addScaledVector(normal, depth);
      if (first) p.sub(slip);
      const band = k < 2 * ROWS ? 0 : 1;
      if (!(m.held & (1 << band))) continue;
      // A squeezed fold can run out of free thread. Keep the fixed edge
      // intact even when two fitted volumes overlap the root itself.
      const root = m.p[band * 2 * ROWS + (k & 1)]!;
      const reach = m.length * ((k >> 1) % ROWS) / (ROWS - 1);
      p.copy(offset.subVectors(p, root).clampLength(0, reach * 1.08)).add(root);
    }
  }
}
