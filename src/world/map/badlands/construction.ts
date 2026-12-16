/** All above-ground construction lives in the structural graph, including trim.
 * Boxes fracture at the strike point. Detailed skins move with their owning member. */
import { makeStairNode, type StructuralNodeSpec as Part, type StructuralMaterial, STRUCTURAL_MATERIAL_PROPS } from '../../destruction';
import type { Geo } from '../../kit/geo';
import type { MapSpec } from '../spec';
import { fitHardware, skin } from '../holdfast/fittings';
import type { Site } from './plan';

export type Vec = readonly [number, number, number];
export const IVORY: Vec = [0.95, 0.81, 0.59], INK: Vec = [0.072, 0.085, 0.095];
export const TEAL: Vec = [0.045, 0.36, 0.38], OXIDE: Vec = [0.9, 0.13, 0.042], GOLD: Vec = [1, 0.54, 0.04];
export const SIDES = [-1, 1] as const;

export function local({ x, z, yaw }: Site, dx: number, y: number, dz: number): Vec {
  return [x + dx * Math.cos(yaw) + dz * Math.sin(yaw), y, z + dz * Math.cos(yaw) - dx * Math.sin(yaw)];
}

export class Assembly {
  readonly parts: Part[] = [];
  constructor(readonly site: Site) {}

  part(id: string, kind: Part['kind'], p: Vec, half: Vec, material: StructuralMaterial,
    hp: number, opts: Partial<Part> = {}, draw?: (g: Geo) => void): Part {
    const anchored = opts.anchored ?? p[1] - half[1] < 0.02;
    const n: Part = {
      id, kind, pos: local(this.site, ...p), half, hp, anchored,
      tier: STRUCTURAL_MATERIAL_PROPS[material].legacyTier, structuralMaterial: material,
      mat: material === 'glass' ? 'glass' : material === 'timber' ? 'plywood' : 'paintWhite',
      navBlock: anchored && kind !== 'catwalk',
      ...opts,
      yaw: this.site.yaw + (opts.yaw ?? 0),
    };
    if (draw) n.geometry = () => skin(draw);
    this.parts.push(n);
    return n;
  }

  stairs(id: string, start: Vec, end: Vec, width: number, supports: string[] = []): Part {
    const [ax, y0, az] = local(this.site, ...start), [bx, y1, bz] = local(this.site, ...end);
    const n = makeStairNode(id, { ax, y0, az, bx, y1, bz, width },
      { anchored: y0 === 0, mat: 'paintWhite', thickness: 0.14, hp: 125, tier: 1 });
    n.supports = supports;
    n.navWalkable = true;
    n.materialClass = 'metal';
    n.breakup = 'sheet';
    const len = Math.hypot(bx - ax, bz - az, y1 - y0);
    n.geometry = () => skin(g => {
      g.tint(...INK).box(0, 0, 0, len / 2, 0.14, width / 2);
      const steps = Math.ceil(len / 0.39);
      for (let j = 0; j < steps; j++) {
        g.tint(...(j % 6 ? IVORY : GOLD)).box(((j + 0.5) / steps - 0.5) * len, 0.14, 0, 0.055, 0.018, width * 0.48);
      }
      for (const s of SIDES) g.tint(...OXIDE).box(0, 0.08, s * width / 2, len / 2, 0.13, 0.07);
    });
    this.parts.push(n);
    return n;
  }

  drum(x: number, z: number, id = 'fuel_drum'): void {
    this.part(id, 'hazard', [x, 0.62, z], [0.44, 0.62, 0.44], 'drywall', 34, {
      hazardDelay: 0.48, hazardRadius: 8.6, hazardDamage: 230, fuelSpill: 3.1, color: 0xd44021,
    });
  }

  cargo(id: string, x: number, z: number, h = 1.25, yaw = 0): void {
    this.part(id, 'wall', [x, h / 2, z], [1.52, h / 2, 0.77], 'timber', 65,
      { mat: 'paintWhite', color: 0xb08046, yaw, breakup: 'sheet', materialClass: 'wood' }, g => {
        g.tint(0.55, 0.33, 0.16).box(0, 0, 0, 1.46, h / 2 - 0.05, 0.72);
        for (const s of SIDES) {
          for (const x of [-1.38, -0.85, 0.85, 1.38]) g.tint(...INK).box(x, 0, 0, 0.045, h / 2, 0.755);
          g.tint(0.79, 0.56, 0.29).box(0, s * (h / 2 - 0.12), 0, 1.51, 0.075, 0.77);
          g.tint(...IVORY).box(0, 0, s * 0.74, 0.32, 0.15, 0.02);
          g.tint(...OXIDE).box(-0.19, 0, s * 0.77, 0.05, 0.14, 0.01);
        }
      });
  }

  finish(spec: MapSpec, kind: string, label: string, value: number): void {
    const id = this.site.id;
    const cluster = { id, tag: id, kind, label, value, nodes: this.parts,
      fracture: 'irregular' as const, collapseThreshold: 0.6 };
    fitHardware(cluster);
    spec.cluster(cluster);
    // Orient footprints with their colliders. Leave the through roads and door openings visible.
    for (const n of this.parts) {
      if (!spec.plan || !n.navBlock) continue;
      const [x, , z] = n.pos as Vec, [hx, , hz] = n.half as Vec;
      const c = Math.abs(Math.cos(n.yaw!)), s = Math.abs(Math.sin(n.yaw!));
      const w = c * hx + s * hz, d = s * hx + c * hz;
      spec.plan.blocks.push({ x0: x - w, z0: z - d, x1: x + w, z1: z + d });
    }
  }
}

/** Folded sheet cladding with a contrasting drip rail and standing seams. */
export function siding(g: Geo, w: number, h: number, dye: Vec): void {
  g.tint(...dye).box(0, 0, 0, w, h, 0.12);
  for (const s of SIDES) {
    g.tint(...INK).box(0, s * (h - 0.05), 0, w, 0.05, 0.18);
    for (let x = -w + 0.35; x < w; x += 0.74) {
      g.tint(dye[0] * 0.62, dye[1] * 0.62, dye[2] * 0.62).box(x, 0, s * 0.13, 0.042, h - 0.1, 0.036);
    }
    g.tint(...IVORY).box(0, -h + 0.31, s * 0.174, w, 0.064, 0.012);
  }
}
