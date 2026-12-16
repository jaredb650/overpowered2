/** Salvaged freight containers. The two lower boxes form a drivable 7 m passage.
 * The transverse load falls into the lane when the sides are knocked out. */
import type { Geo } from '../../kit/geo';
import type { MapSpec } from '../spec';
import { Assembly, GOLD, INK, IVORY, OXIDE, SIDES, TEAL, type Vec } from './construction';

function container(g: Geo, dye: Vec): void {
  g.tint(...dye).box(0, 0, 0, 5.21, 1.51, 1.35);
  for (const s of SIDES) {
    // Sides, rolled rails, ribs, and identification plates
    g.push(0, 0, 0, s > 0 ? 0 : Math.PI);
    for (let i = -10; i <= 10; i++) {
      g.tint(...dye).box(i * 0.48, 0, 1.364, 0.13, 1.47, 0.035);
    }
    for (const t of SIDES) {
      g.tint(...INK).box(0, t * 1.539, 1.32, 5.33, 0.061, 0.11);
      g.tint(...dye).box(5.225, 0, t * 1.33, 0.1, 1.56, 0.09);
      g.tint(...GOLD).box(5.24, t * 1.46, 1.34, 0.12, 0.14, 0.12);
      // Twin rear doors with cam bars
      g.tint(...INK).box(5.22, 0, t * 0.635, 0.04, 1.46, 0.629);
      g.tint(...dye).box(5.27, 0, t * 0.635, 0.03, 1.42, 0.6);
      for (const d of [0.22, 1.03]) g.tint(...IVORY).box(5.32, 0, t * d, 0.029, 1.45, 0.034);
      g.tint(...INK).box(5.33, -0.5, t * 0.68, 0.036, 0.061, 0.5);
    }
    g.tint(...IVORY).box(-3.4, 0.74, 1.41, 1.12, 0.4, 0.016);
    for (let i = 0; i < 4; i++) {
      g.push(-4.09 + i * 0.46, 0.74, 1.44, 0, -0.47);
      g.tint(...INK).box(0, 0, 0, 0.1, 0.32, 0.012);
      g.pop();
    }
    g.pop();
  }
}

function cargoGates(spec: MapSpec): void {
  const gates = [
    [-33, 14, -1.17], [33, -14, 1.97], // radial shortcuts through the apron stores
    [-111, -19, 0.17], [111, 19, 0.17], // between the arch / derrick and the east-west road
    [26, -118, 0.04], [-26, 118, 0.04],
  ] as const;
  for (const [i, [x, z, yaw]] of gates.entries()) {
    const a = new Assembly({ id: 'badlands.gate.' + i, x, z, yaw });
    for (const s of SIDES) {
      const dye = s > 0 ? TEAL : i % 2 ? OXIDE : [0.24, 0.34, 0.42] as const;
      a.part('side.' + s, 'wall', [s * 4.89, 1.6, 0.37 * s], [5.33, 1.6, 1.42], 'masonry', 116,
        { yaw: Math.PI / 2, materialClass: 'metal', breakup: 'sheet', loadCapacity: 82000 },
        g => container(g, dye));
    }
    a.part('bridge', 'slab', [0, 4.8, i % 2 ? -1.7 : 1.7], [5.33, 1.6, 1.42], 'masonry', 114,
      { supports: ['side.-1', 'side.1'], materialClass: 'metal', impactRadius: 6, impactDamage: 410 },
      g => container(g, i % 2 ? IVORY : GOLD));
    a.drum(5.12, -5.57);
    a.finish(spec, 'freightGate', 'STACKED FREIGHT', 24500);
  }
}

/** The dry water tower above the arcade. Each pair of stilts carries one of the two beams. */
function waterTower(spec: MapSpec): void {
  const a = new Assembly({ id: 'badlands.waterTower', x: -21, z: 94, yaw: -0.24 });
  for (const s of SIDES) {
    for (const t of SIDES) {
      a.part('leg.' + s + '.' + t, 'column', [s * 2.38, 5.4, t * 2.38], [0.33, 5.4, 0.33], 'masonry', 118,
        { materialClass: 'metal', loadCapacity: 98000 }, g => {
          g.tint(...INK).cyl(0, -5.4, 0, 0, 5.4, 0, 0.27, 0.21, 8);
          g.tint(...IVORY).box(0, -4.95, 0, 0.39, 0.45, 0.39);
          for (let i = 0; i < 3; i++) g.tint(...GOLD).cyl(0, -4 + i * 0.52, 0, 0, -3.74 + i * 0.52, 0, 0.28, 0.28, 8);
        });
    }
    a.part('beam.' + s, 'catwalk', [0, 11.06, s * 2.38], [3.87, 0.26, 0.37], 'masonry', 92,
      { supports: ['leg.-1.' + s, 'leg.1.' + s], mat: 'rust', materialClass: 'metal' });
    a.part('brace.' + s, 'wall', [0, 8.4, s * 2.38], [2.4, 2.4, 0.13], 'timber', 44,
      { supports: ['beam.' + s], materialClass: 'metal', supportRole: 'infill' }, g => {
        for (const t of SIDES) g.tint(...INK).cyl(t * 2.4, -2.4, 0, -t * 2.4, 2.4, 0, 0.115, 0.115, 6);
      });
  }
  a.part('cistern', 'tower', [0, 14.66, 0], [3.82, 3.34, 3.82], 'masonry', 145,
    { supports: ['beam.-1', 'beam.1'], materialClass: 'metal', impactDamage: 520, impactRadius: 8 }, g => {
      g.tint(...TEAL).cyl(0, -3.32, 0, 0, 3.32, 0, 3.75, 3.75, 32);
      g.tint(...IVORY).cyl(0, -0.91, 0, 0, 0.91, 0, 3.79, 3.79, 32, false, false);
      for (let i = -3; i <= 3; i++) g.tint(...INK).cyl(0, i * 1.09 - 0.056, 0, 0, i * 1.09 + 0.056, 0, 3.84, 3.84, 32, false, false);
      for (let i = 0; i < 32; i++) {
        g.push(0, 0, 0, i * Math.PI / 16);
        g.tint(...TEAL).box(0, 0, 3.79, 0.054, 3.25, 0.035);
        g.pop();
      }
    });
  a.part('cap', 'roof', [0, 18.93, 0], [4.03, 0.93, 4.03], 'timber', 86,
    { supports: ['cistern'], materialClass: 'metal', breakup: 'sheet' }, g => {
      g.tint(...OXIDE).cyl(0, -0.93, 0, 0, 0.74, 0, 4.07, 0.51, 32);
      g.tint(...INK).cyl(0, 0.74, 0, 0, 0.93, 0, 0.59, 0.59, 12);
    });
  a.finish(spec, 'waterTower', 'OASIS WATER TOWER', 79200);
}

export function yard(spec: MapSpec): void {
  cargoGates(spec);
  waterTower(spec);
}
