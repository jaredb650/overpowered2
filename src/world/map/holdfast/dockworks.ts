/** Desalination trains above the caisson. Each bank is clear of the landing
 * area and access stairs. The exposed red vessel vents before the canopy
 * drops. All the small fixtures move with their parent section. */
import type { StructuralClusterSpec, StructuralNodeSpec } from '../../destruction';
import type { Site } from '../outpost/site';
import { skin } from './demolition';

export const EVAPORATORS = [
  { tag: 'dock.evaporator.1', x: 96, z: -98, height: 6.5 },
  { tag: 'dock.evaporator.2', x: 102, z: -98, height: 9 },
  { tag: 'dock.evaporator.3', x: 108, z: -98, height: 7.5 },
  { tag: 'dock.evaporator.4', x: 149, z: -97, height: 10.5 },
  { tag: 'dock.evaporator.5', x: 155, z: -97, height: 7.5 },
] as const;

export function evaporator({ x, z, height, tag }: typeof EVAPORATORS[number], index: number): StructuralClusterSpec {
  const r = 2.1, neck = height - 1.9;
  const steel = { mat: 'panel', materialClass: 'metal', tier: 1, breakup: 'sheet' } as const;
  const nodes: StructuralNodeSpec[] = [{
    ...steel, id: 'shoe', kind: 'column', pos: [x, 0.95, z], half: [1.94, 0.95, 1.94],
    hp: 170, anchored: true, navBlock: true, supportRole: 'load_bearing',
    geometry: () => skin(g => {
      g.tint(0.23, 0.3, 0.33).lathe([0.001,-0.95,2.38,-0.95,2.38,-0.67,r,-0.5,r,0.89,0.001,0.95], 0, 0, 0, 24);
      for (let j = 0; j < 12; j++) {
        g.push(0, 0, 0, j * Math.PI / 6);
        g.tint(0.26).box(0, -0.03, r, 0.076, 0.72, 0.18);
        g.tint(0.96, 0.46, 0.13).box(0, 0.42, r + 0.18, 0.077, 0.21, 0.014);
        g.pop();
      }
    }),
  }, {
    ...steel, id: 'drum', kind: 'wall', pos: [x, 1.9 + neck / 2, z], half: [1.89, neck / 2, 1.89],
    hp: 155, anchored: false, supports: ['shoe'], supportRole: 'load_bearing', impactRadius: 3, impactDamage: 48,
    geometry: () => skin(g => {
      const y = neck / 2;
      if (index % 2) g.tint(0.27, 0.56, 0.6);
      else g.tint(0.88, 0.78, 0.61);
      g.lathe([0.001,-y,r,-y,r,y,0.001,y], 0, 0, 0, 28);
      for (const level of [-y + 0.065, y - 1.22, y - 0.17]) {
        g.tint(0.17, 0.19, 0.21).lathe([r,level-0.1,2.19,level-0.08,2.19,level+0.08,r,level+0.1], 0, 0, 0, 28);
      }
      g.tint(0.93, 0.39, 0.08).lathe([2.12,y-1.1,2.12,y-0.33], 0, 0, 0, 28);
      for (const dx of [-1, 1]) {
        // Lagged copper downpipes with compression fittings.
        g.tint(0.63, 0.32, 0.13).cyl(dx * 1.64, -y, 1.52, dx * 1.64, y, 1.52, 0.19, 0.19, 10);
        for (const h of [-y + 0.27, y - 0.64]) {
          g.tint(0.24).cyl(dx * 1.64, h, 1.52, dx * 1.64, h + 0.13, 1.52, 0.25, 0.25, 10);
        }
        g.tint(0.8, 0.63, 0.33).box(dx * 0.29, 0, -2.29, 0.046, y, 0.045);
      }
      for (let h = -y + 0.12; h < y; h += 0.36) g.box(0, h, -2.29, 0.29, 0.035, 0.04);
      g.tint(0.22).cyl(0, -y + 0.62, 1.86, 0, -y + 0.62, 2.24, 0.5, 0.49, 14);
    }),
  }, {
    ...steel, id: 'dome', kind: 'roof', pos: [x, height + 0.66, z], half: [1.98, 0.66, 1.98],
    hp: 90, anchored: false, supports: ['drum'], supportRole: 'load_bearing',
    geometry: () => skin(g => {
      g.tint(0.39, 0.47, 0.48).lathe([0.001,-0.66,r,-0.66,r,-0.52,1.95,-0.17,1.47,0.19,0.82,0.43,0.001,0.5], 0,0,0,24,true);
      g.tint(0.23).lathe([2.06,-0.77,2.52,-0.77,2.52,-0.6,2.06,-0.6], 0,0,0,28);
      g.tint(1, 0.57, 0.15);
      for (let j = 0; j < 14; j++) {
        const a = Math.PI / 7 * j, b = a + Math.PI / 7;
        const u = 2.4 * Math.cos(a), v = 2.4 * Math.sin(a);
        g.cyl(u, -0.6, v, u, 0.5, v, 0.045, 0.045, 5, false, false);
        if (j !== 10) g.cyl(u, 0.5, v, 2.4 * Math.cos(b), 0.5, 2.4 * Math.sin(b), 0.047, 0.047, 5, false, false);
      }
    }),
  }, {
    ...steel, id: 'vent', kind: 'tower', pos: [x, height + 2.46, z], half: [0.51, 1.4, 0.51],
    hp: 64, anchored: false, supports: ['dome'],
    geometry: () => skin(g => {
      g.tint(0.24).lathe([0.01,-1.49,0.73,-1.49,0.73,-1.28,0.41,-1.1,0.41,0.97,0.63,1.17,0.63,1.38,0.55,1.38,0.31,0.88,0.01,0.88], 0,0,0,14);
      g.tint(0.92,0.33,0.13).lathe([0.42,-0.32,0.42,0.64], 0,0,0,14);
    }),
  }, {
    ...steel, id: 'release', kind: 'hazard', pos: [x, 2.52, z + 2.44], half: [0.43, 0.43, 0.21],
    hp: 45, breakaway: true, anchored: false, supports: ['drum'], hazardDelay: 0.48 + index % 3 * 0.19,
    hazardDamage: 230, hazardRadius: 6.65, supportRole: 'infill',
    geometry: () => skin(g => {
      g.tint(1, 0.072, 0.036).cyl(0, 0, -0.22, 0, 0, 0.21, 0.42, 0.42, 14);
      g.tint(1, 0.8, 0.48).box(0, 0, 0.22, 0.3, 0.08, 0.02);
    }),
  }];
  return { tag, nodes, kind: 'fuelStore', value: 24500, label: 'BRINE EVAPORATOR ' + (index + 1) };
}

export function dockworks(site: Site): void {
  EVAPORATORS.forEach((train, i) => {
    site.spec.cluster(evaporator(train, i));
    const { x, z } = train;
    site.plan.blocks.push({ x0: x - 2, x1: x + 2, z0: z - 2, z1: z + 2 });
  });
}
