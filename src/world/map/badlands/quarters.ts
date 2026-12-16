import type { Kit } from '../../kit/kit';
import type { MapSpec } from '../spec';
import { Assembly, GOLD, INK, IVORY, OXIDE, SIDES, siding, TEAL, type Vec } from './construction';
import { BADLANDS_HALLS, BADLANDS_LANDMARKS, type Site } from './plan';

/** Two entrances at grade. Cross the upper room to find the second flight and roof.
 * Front and rear walls have separate footings so a lost corner can peel away locally. */
function quarters(k: Kit, spec: MapSpec, site: Site, dye: Vec): void {
  const a = new Assembly(site);
  for (const s of SIDES) {
    const footings: string[] = [];
    for (const t of SIDES) {
      const id = 'base.' + s + '.' + t;
      footings.push(id);
      a.part(id, 'wall', [s * 3.92, 1.66, t * 5.8], [2.46, 1.66, 0.21], 'masonry', 105,
        { color: 0xe2bc8e, materialClass: 'stone' });
      a.part('post.' + s + '.' + t, 'column', [s * 6.12, 5.26, t * 5.72], [0.25, 1.66, 0.25],
        'masonry', 102, { color: 0xbc7242, supports: ['deck.' + s], navBlock: true });
      // Open firing windows along both long sides.
      a.part('sill.' + s + '.' + t, 'wall', [s * 6.1, 4.1, t * 2.8], [0.18, 0.5, 2.66],
        'masonry', 75, { color: 0xffe1b5, supports: ['deck.' + s], navBlock: true, supportRole: 'infill' });
      a.part('shutter.' + s + '.' + t, 'wall', [s * 6.1, 5.35, t * 4.37], [1.12, 0.75, 0.18],
        'drywall', 31, { supports: ['post.' + s + '.' + t], yaw: s * Math.PI / 2, breakup: 'sheet' },
        g => siding(g, 1.12, 0.75, dye));
    }
    a.part('end.' + s, 'wall', [s * 6.15, 1.66, -s * 1.19], [0.2, 1.66, 4.39], 'masonry', 106,
      { mat: 'plaster', color: 0xc68d61 });
    a.part('deck.' + s, 'slab', [s * 3.25, 3.46, 0], [3.25, 0.14, 6.15], 'concrete', 161, {
      supports: [...footings, 'end.' + s], color: 0xe2c399, navWalkable: true, impactRadius: 5.5,
    });
    a.part('roof.' + s, 'roof', [s * 3.25, 7.06, 0], [3.25, 0.14, 6.15], 'concrete', 147, {
      supports: SIDES.map(t => 'post.' + s + '.' + t), color: 0xe5c197, navWalkable: true, impactRadius: 6.5,
    });
    a.part('cornice.' + s, 'wall', [s * 6.1, 6.51, 0], [5.62, 0.41, 0.18], 'drywall', 70,
      { supports: ['roof.' + s], yaw: s * Math.PI / 2, breakup: 'sheet' }, g => siding(g, 5.62, 0.41, dye));
    a.part('parapet.' + s, 'wall', [s * 6.16, 7.68, 0], [0.19, 0.48, 5.9], 'masonry', 80,
      { color: 0xd8aa76, supports: ['roof.' + s], supportRole: 'infill', navBlock: true });
    // The upper exit is at the opposite corner to the entrance.
    a.part('upper.' + s, 'wall', [-s * 1.61, 5.26, s * 5.8], [4.15, 1.66, 0.17],
      'masonry', 94, { mat: 'plaster', color: 0xe0c49e, supports: ['deck.' + -s], navBlock: true });
    a.part('lintel.' + s, 'wall', [0, 6.57, s * 6.1], [6.53, 0.35, 0.19], 'timber', 68, {
      mat: 'paintWhite', supports: ['roof.-1', 'roof.1'], supportRole: 'infill', breakup: 'sheet',
    }, g => siding(g, 6.53, 0.35, dye));
    a.part('porch.' + s, 'catwalk', [s * 4.56, 3.46, s * 7.43], [1.94, 0.14, 1.35], 'masonry', 86,
      { supports: ['deck.' + s, 'base.' + s + '.' + s], navWalkable: true, color: 0xb5865d });
    a.part('lip.' + s, 'wall', [s * 4.56, 3.98, s * 8.73], [1.91, 0.38, 0.13], 'drywall', 38,
      { supports: ['porch.' + s], breakup: 'sheet', navBlock: true }, g => siding(g, 1.91, 0.38, dye));
  }
  a.stairs('entry', [-5.98, 0, 7.42], [2.62, 3.6, 7.42], 2.68);
  a.stairs('roofAccess', [-2.62, 3.6, -7.42], [4.06, 7.2, -7.42], 2.68, ['porch.-1', 'landing']);
  a.part('landing', 'catwalk', [5.26, 7.06, -7.42], [1.2, 0.14, 1.35], 'masonry', 90,
    { navWalkable: true, supports: ['roof.1'], color: 0xd19157 });
  a.part('divider', 'wall', [-1.72, 1.6, -0.64], [2.9, 1.6, 0.095], 'drywall', 43,
    { mat: 'plaster', color: 0xd7bea0 });
  a.part('counter', 'wall', [1.93, 4.2, 1.5], [0.45, 0.6, 2.15], 'timber', 64,
    { supports: ['deck.1'], navBlock: true, color: 0xbf7d4a, supportRole: 'infill' });
  a.cargo('crate', 3.6, 3.02);
  a.drum(-5.27, -4.8);
  a.finish(spec, 'bunkhouse', 'WORKERS’ QUARTERS', 93000);
  k.light(site.x, 2.6, site.z, 0xffcf83, 12, 9);
}

/** Low shelters just outside the ring with a rear exit and softer break-through sides. */
function shelter(spec: MapSpec, site: Site, dye: Vec): void {
  const a = new Assembly(site);
  for (const s of SIDES) {
    for (const t of SIDES) a.part('leg.' + s + '.' + t, 'column', [4.3 * s, 1.83, t * 3],
      [0.17, 1.83, 0.17], 'timber', 65, { loadCapacity: 22000, color: 0x956445 });
    a.part('side.' + s, 'wall', [4.3 * s, 1.73, 0], [0.11, 1.73, 2.84],
      'timber', 65, { mat: 'plywood', color: 0xdc9d59, supportRole: 'infill' });
    a.part('awning.' + s, 'roof', [s * 2.46, 3.76, 0], [2.46, 0.105, 3.7], 'timber', 74, {
      supports: ['leg.' + s + '.1', 'leg.' + s + '.-1', 'awning.' + -s],
      mat: 'paintWhite', breakup: 'sheet', materialClass: 'metal',
    }, g => {
      g.tint(...dye).box(0, 0, 0, 2.46, 0.1, 3.7);
      for (let j = -2; j <= 2; j++) g.tint(...IVORY).box(j, 0.11, 0, 0.137, 0.018, 3.7);
      g.tint(...INK).box(0, -0.15, 3.58, 2.46, 0.081, 0.12);
    });
  }
  a.cargo('counter', -2.42, 2.79, 1.09);
  a.cargo('stock', 2.27, -2.25, 1.78);
  a.drum(-3.05, -2.31);
  a.finish(spec, 'shelter', 'TRADE STALL', 16500);
}

export function quartersAndCover(k: Kit, spec: MapSpec): void {
  const dyes = [TEAL, OXIDE, GOLD, [0.25, 0.46, 0.51]] as const;
  for (const [i, site] of [...BADLANDS_HALLS, ...Object.values(BADLANDS_LANDMARKS)].entries()) {
    const x = Math.sign(site.x) * (Math.abs(site.x) > 80 ? 103 : 65);
    const z = Math.sign(site.z) * (Math.abs(site.z) > 80 ? 103 : 65);
    quarters(k, spec, { id: site.id + '.quarters', x, z, yaw: site.yaw }, dyes[i % 4]!);
    if (i < 4) continue;
    const sx = Math.sign(x) * (Math.abs(x) > 80 ? 72 : 39), sz = Math.sign(z) * (Math.abs(z) > 80 ? 72 : 50);
    shelter(spec, { id: site.id + '.stall', x: sx, z: sz, yaw: site.yaw }, dyes[(i + 1) % 4]!);
  }
  // Short, staggered cover runs between the apron and the ring. The middle stays open.
  for (const [i, [x, z, yaw]] of [
    [13, 32, -1.18], [-19, -33, -1.18],
    [-31, -10, -0.38], [31, 10, -0.38], [-10, 31, 1.18], [20, -11, 1.18],
  ].entries()) {
    const a = new Assembly({ x, z, yaw, id: 'badlands.store.' + i });
    a.cargo('load', -1.66, 0, i % 2 ? 1.15 : 1.86);
    a.cargo('box', 1.58, 0, i % 2 ? 1.86 : 1.15);
    if (i % 2) a.drum(0, 1.24);
    a.finish(spec, 'cargo', 'APRON SUPPLIES', 4300);
  }
}
