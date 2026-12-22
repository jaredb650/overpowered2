/** The old grab crane straddles the Skitter drain. Its service walks join
 * the heaps above the west road while the trucks pass underneath. */
import { FACE } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import type { MapSpec } from '../spec';
import { beacon } from './parts';
import { LV } from './plan';

function grab(k: Kit): void {
  const g = k.geo;
  k.push(-36, 11, 39.5, 0.35);
  for (const s of [-1, 1]) {
    g.use('rubber').tint(0.4).cyl(s * 0.8, 6, 0, s * 0.8, 0, 0, 0.075, 0.075, 8, false, false);
    g.use('steelDark').tint(0.6).cyl(s * 0.8, 0.8, 0, s * 0.8, 0, 0, 0.18, 0.29, 10);
  }
  g.use('rust').tint(0.8).lathe([0.02, -1.4, 1.3, -1.4, 1.85, -0.8, 1.85, -0.3, 1.4, 0.25, 0.01, 0.25], 0, 0, 0, 20);
  g.use('hazard').tint(0.8).lathe([1.87, -0.72, 1.87, -0.33], 0, 0, 0, 20);
  k.collide(0, -0.55, 0, 1.38, 0.84, 1.38, 'metal');
  for (let i = 0; i < 6; i++) {
    k.push(0, 0, 0, i * Math.PI / 3);
    g.use('steel').tint(0.55).cyl(1.35, -1, -0.54, 1.35, -1, 0.54, 0.35, 0.35, 10);
    // Three forged sections taper down to each worn, inward-curving tooth.
    k.beam(1.35, -1, 0, 2.72, -2.6, 0, 0.34, 0.42, 'rust', true);
    k.beam(2.72, -2.6, 0, 2.52, -4.1, 0, 0.28, 0.36, 'steelDark', true);
    k.beam(2.52, -4.1, 0, 1.38, -5, 0, 0.15, 0.25, 'steel', true);
    g.use('steelDark').cyl(1.55, -0.2, 0, 2.56, -1.35, 0, 0.21, 0.21, 10);
    g.use('steel').tint(0.75).cyl(2.56, -1.35, 0, 2.8, -2.4, 0, 0.12, 0.12, 8);
    g.use('emissiveOrange').tint(1).box(2.99, -2.65, 0, 0.03, 0.08, 0.32);
    k.pop();
  }
  k.light(0, -3, 0, 'orange', 65, 16);
  k.pop();
}

export function reclaimer(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const z = 39.5;
  for (const x of [-44, -27.6]) {
    for (const s of [-1, 1]) {
      const base = z + s * 1.6;
      k.ibeam(x, 0, base, x, 17, z + s * 0.9, 0.6, 0.52, 'steelDark', true);
      k.beam(x, 11, base, x + (x < -36 ? 4 : -4), 16, z + s, 0.23, 0.22, 'rust');
      k.block('concreteDark', x - 0.7, 0, base - 0.65, x + 0.7, 1.2, base + 0.65, 0.1);
    }
    for (let i = 0; i < 5; i++) {
      const side = i % 2 ? 1 : -1;
      k.beam(x, 1.2 + i * 3, z + side * (1.5 - i * 0.1), x, 4.2 + i * 3, z - side * (1.4 - i * 0.1), 0.1, 0.12);
    }
    beacon(k, x, 19.25, z, 'emissiveRed', 0.34);
    g.use('emissiveCyan').tint(1).box(x, 15.7, z, 0.26, 0.05, 0.96, FACE.all);
    k.light(x, 14.6, z, 0xd4e8ff, 62, 21);
  }
  k.truss(-51, 17.6, z, -18, 17.6, z, 2.6, 2, 'rust', 0.19);
  k.ibeam(-51, 16.1, z, -18, 16.1, z, 0.52, 0.65, 'steelDark', true);
  g.use('paintYellow').tint(0.72, 0.53, 0.14).bevel(-36, 15.66, z, 2.45, 0.55, 1.55, 0.18);
  g.use('hazard').tint(1).box(-36, 15.6, z, 2.2, 0.21, 1.56, FACE.pz | FACE.nz);
  grab(k);

  // Switch back from the dozer track to the high spitter nest. A second
  // approach runs up from the side of the drain. Leave the ground route open.
  const y = LV.crusher;
  k.ramp(-23.8, 45, LV.heap, -23.8, 35, y, 2.8, 'steel', 0.28);
  k.catwalk(-32.5, 34, -23, 34, y, 3, 'none');
  k.stairs(-31, 44, 0, -31, 35.5, y, 3);
  k.rail([-32.5, y, 35.5, -32.5, y, 32.5, -25, y, 32.5]);
  for (const offset of [-1.35, 1.35]) {
    const x = -23.8 + offset;
    k.rail([x, LV.heap, 45, x, y, 35.5]);
    k.beam(x, LV.heap, 45, x, y, 35.5, 0.028, 0.04, 'emissiveCyan');
  }
  // East firing step: up from the crater between the two roads.
  k.stairs(-15, 46.8, 0, -5.5, 46.8, LV.firingStep, 2.6);
  spec.plan?.decks.push(
    { x0: -25.2, x1: -22.4, z0: 35, z1: 45 },
    { x0: -32.5, x1: -23, z0: 32.5, z1: 35.5 },
    { x0: -32.5, x1: -29.5, z0: 35.5, z1: 44 },
    { x0: -15, x1: -5.5, z0: 45.5, z1: 48.1 },
  );
  for (const [x, az] of [[-31, 44], [-15, 46.8]] as const) {
    g.use('emissiveCyan').tint(1).box(x, 0.025, az, 0.42, 0.02, 0.065, FACE.py);
    k.light(x, 1.3, az, 'cyan', 17, 11);
  }
}
