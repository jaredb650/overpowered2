/** The freight halls have an open central vehicle lane, two side entrances, cover
 * under each gallery, accessible firing positions and a separately supported roof per bay. */
import { FACE, type Geo } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import { floorStencil } from '../../kit/stencil';
import type { MapSpec } from '../spec';
import { Assembly, GOLD, INK, IVORY, local, OXIDE, SIDES, siding, TEAL, type Vec } from './construction';
import { BADLANDS_HALLS, BADLANDS_LOOKOUT_POSTS, type Site } from './plan';

const PAINT = [OXIDE, TEAL, GOLD, [0.25, 0.35, 0.52]] as const;

/** Riveted box girder with a deep web and exposed diagonal bracing. */
function truss(g: Geo, w: number, h: number, rise: number, dye: Vec): void {
  for (const s of SIDES) g.tint(...dye).box(0, s * (h - 0.085), 0, w, 0.085, 0.23);
  // The ties and king post meet the underside of the gable and detach with this frame.
  for (const s of SIDES) {
    g.tint(...INK).cyl(0, h + rise - 0.17, 0, s * w, h, 0, 0.14, 0.14, 6);
    for (let j = 0; j < 4; j++) {
      const x = s * w * j / 4;
      g.tint(...dye).cyl(x, h - 0.05, 0, x + s * (j ? 1.36 : 0.07), h + rise * (1 - j / 4) - 0.29, 0, 0.087, 0.087, 6);
    }
  }
  const n = Math.round(w * 1.4);
  for (let j = 0; j < n; j++) {
    const x = (j + 0.5) * 2 * w / n - w;
    g.push(x, 0, 0, 0, Math.atan2(h - 0.1, w / n) * (j % 2 ? 1 : -1));
    g.tint(...INK).box(0, 0, 0, Math.hypot(h - 0.1, w / n), 0.065, 0.073);
    g.pop();
  }
}

/** Raised numerals on the two gable ends. */
function lintel(g: Geo, dye: Vec, number: number): void {
  siding(g, 5.8, 1.04, dye);
  for (const s of SIDES) {
    g.push(0, 0, 0.21 * s, s < 0 ? Math.PI : 0);
    g.tint(...INK).box(0, 0, 0, 1.59, 0.91, 0.04);
    for (const [digit, x] of [[0, -0.64], [number, 0.64]] as const) {
      const code = ['abcdef', 'bc', 'abdeg', 'abcdg', 'bcfg'][digit]!;
      g.tint(...IVORY);
      for (const [j, seg] of ['a', 'g', 'd'].entries()) if (code.includes(seg)) {
        g.box(x, (1 - j) * 0.7, 0.055, 0.42, 0.085, 0.021);
      }
      for (const [j, seg] of ['f', 'b', 'e', 'c'].entries()) if (code.includes(seg)) {
        g.box(x + (j % 2 ? 0.373 : -0.373), j < 2 ? 0.35 : -0.35, 0.055, 0.084, 0.323, 0.02);
      }
    }
    g.pop();
  }
}

function hall(k: Kit, spec: MapSpec, site: typeof BADLANDS_HALLS[number]): void {
  const a = new Assembly(site), dye = PAINT[site.number - 1]!;
  const eave = site.number % 2 ? 10.8 : 12.2, rise = site.number % 2 ? 3.25 : 1.8;
  const post = (s: number, i: number) => 'pier.' + s + '.' + i;
  const leg = (s: number, i: number) => 'leg.' + s + '.' + i;
  const deck = (s: number, i: number) => 'gallery.' + s + '.' + i;
  for (let i = 0; i < 4; i++) {
    const z = i * 10 - 15;
    for (const s of SIDES) {
      a.part(post(s, i), 'column', [s * 11.6, eave / 2, z], [0.38, eave / 2, 0.4],
        'concrete', 185, { color: 0xdfc196, loadCapacity: 180000 });
      a.part(leg(s, i), 'column', [s * 5.8, 1.66, z], [0.24, 1.66, 0.24],
        'masonry', 94, { mat: 'steel', color: 0xc69959, materialClass: 'metal', loadCapacity: 63000 });
    }
    a.part('truss.' + i, 'catwalk', [0, eave - 0.61, z], [11.55, 0.61, 0.23], 'masonry', 132,
      { supports: SIDES.map(s => post(s, i)), materialClass: 'metal', breakup: 'sheet' },
      g => truss(g, 11.55, 0.61, rise, dye));
    if (i === 0 || i === 3) {
      a.part('header.' + i, 'wall', [0, eave - 2.26, z], [5.8, 1.04, 0.27], 'timber', 72,
        { mat: 'paintWhite', supports: ['truss.' + i], supportRole: 'infill', breakup: 'sheet' },
        g => lintel(g, dye, site.number));
      for (const s of SIDES) {
        const bearing = [post(s, i), 'truss.' + i];
        a.part('jamb.' + i + s, 'wall', [s * 8.75, 1.65, z], [2.86, 1.65, 0.19],
          'masonry', 105, { color: 0xd2ab85, supportRole: 'infill' });
        a.part('sill.' + i + s, 'wall', [s * 8.75, 4.11, z], [2.86, 0.51, 0.19],
          'masonry', 92, { color: 0xe3bb8a, supports: [deck(s, i ? 2 : 0)], supportRole: 'infill', navBlock: true });
        a.part('glass.' + i + s, 'wall', [s * 8.75, 5.61, z], [2.84, 0.99, 0.045],
          'glass', 9, { supports: [post(s, i)] });
        const half = (eave - 7.82) / 2;
        a.part('fascia.' + i + s, 'wall', [s * 8.75, 6.6 + half, z], [2.86, half, 0.18], 'drywall', 69,
          { supports: bearing, breakup: 'sheet', materialClass: 'metal' }, g => siding(g, 2.86, half, dye));
      }
    }
  }

  for (const s of SIDES) {
    for (let i = 0; i < 3; i++) {
      const z = i * 10 - 10, supports = [post(s, i), post(s, i + 1)];
      const access = i === (s > 0 ? 0 : 2);
      if (!access) {
        a.part(deck(s, i), 'slab', [s * 8.72, 3.46, z], [2.95, 0.14, 5], 'concrete', 148,
          { navWalkable: true, color: 0xbaafa0, supports: [...supports, leg(s, i), leg(s, i + 1)], impactRadius: 6 });
        a.part('rail.' + s + '.' + i, 'wall', [s * 5.85, 4.06, z], [0.11, 0.46, 4.86],
          'drywall', 46, { supports: [deck(s, i)], supportRole: 'infill', materialClass: 'metal', navBlock: true }, g => {
            for (const y of [-0.32, 0.41]) g.tint(...GOLD).box(0, y, 0, 0.087, 0.054, 4.86);
            for (let j = -2; j <= 2; j++) g.tint(...INK).box(0, 0, j * 2.39, 0.074, 0.46, 0.074);
          });
      } else {
        // Landings bridge the stair and the firing window at the end wall.
        a.part(deck(s, i), 'slab', [s * 8.72, 3.46, -s * 14.25], [2.95, 0.14, 0.75], 'concrete', 124,
          { navWalkable: true, supports: [post(s, i ? 3 : 0), leg(s, i ? 3 : 0)], color: 0xdbc8b7 });
        a.stairs('stair.' + s, [s * 9.72, 0, -s * 5.05], [s * 9.72, 3.6, -s * 13.5], 2.6);
        a.part('walk.' + s, 'catwalk', [s * 7.08, 3.46, -s * 9.25], [1.28, 0.14, 4.25], 'masonry', 108,
          { navWalkable: true, supports: [leg(s, i), leg(s, i + 1)], mat: 'steel', breakup: 'sheet' });
      }
      if (i !== 1) {
        a.part('panel.' + s + '.' + i, 'wall', [s * 11.6, 1.66, z], [0.18, 1.66, 4.61],
          'masonry', 104, { color: 0xe2bb94, supportRole: 'infill' });
      }
      const sill = i === 1 ? 3.6 : 3.32;
      a.part('belt.' + i + s, 'wall', [s * 11.6, (sill + 4.8) / 2, z], [0.18, (4.8 - sill) / 2, 4.62],
        'masonry', 84, { color: 0xd9ac78, supports, supportRole: 'infill', navBlock: true });
      for (const j of SIDES) {
        a.part('pane.' + s + '.' + i + '.' + j, 'wall', [s * 11.6, 5.8, z + 2.31 * j],
          [0.042, 1, 2.31], 'glass', 9, { supports });
      }
      const h = (eave - 6.8) / 2;
      a.part('cladding.' + i + s, 'wall', [s * 11.6, 6.8 + h, z], [4.64, h, 0.18], 'drywall', 76,
        { supports, yaw: s * Math.PI / 2, breakup: 'sheet', materialClass: 'metal' },
        g => siding(g, 4.64, h, i === 1 ? dye : IVORY));
      const width = Math.hypot(6.2, rise / 2);
      a.part('roof.' + s + '.' + i, 'roof', [s * 6.2, eave + rise / 2, z], [width, 0.12, 5.02], 'masonry', 123,
        { supports: [...supports, 'truss.' + i, 'truss.' + (i + 1)], roll: -s * Math.atan2(rise, 12.4),
          materialClass: 'metal', breakup: 'sheet', impactRadius: 7 }, g => {
          g.tint(0.4, 0.43, 0.41).box(0, 0, 0, width, 0.115, 5.02);
          for (let j = -5; j <= 5; j++) g.tint(...INK).box(0, 0.13, j, width, 0.037, 0.054);
          g.tint(...dye).box(s * width, -0.04, 0, 0.105, 0.24, 5.02);
        });
    }
    a.cargo('freight.' + s, s * 7.7, s * 8.1, 1.52, 0.12 * s);
    a.cargo('partition.' + s, s * 8.5, -1.8 * s, 1.03, Math.PI / 2);
    a.drum(s * 6.7, s * 13.5, 'fuel.' + s);
    // Service cabinets break the sightline along each upper gallery.
    a.part('lockers.' + s, 'wall', [s * 9.88, 4.61, s * 5.94], [1.49, 1.01, 0.48], 'timber', 58,
      { supports: [deck(s, s > 0 ? 2 : 0)], navBlock: true, materialClass: 'metal', supportRole: 'infill' }, g => {
        g.tint(...INK).box(0, 0, 0, 1.49, 1.01, 0.42);
        for (let j = -2; j <= 2; j++) {
          g.tint(...dye).box(j * 0.58, 0.02, 0, 0.277, 0.91, 0.45);
          for (let i = 0; i < 4; i++) g.tint(...INK).box(j * 0.58, 0.55 + i * 0.069, 0, 0.161, 0.019, 0.46);
          g.tint(...IVORY).box(j * 0.58 - 0.19, 0.12, 0, 0.039, 0.099, 0.48);
        }
      });
    for (const j of [1, 2]) {
      a.part('strip.' + s + '.' + j, 'wall', [s * 7.83, eave - 1.29, j * 10 - 15], [1.71, 0.068, 0.13],
        'glass', 9, { mat: 'emissiveDim', supports: ['truss.' + j] });
    }
  }
  // A visible release at the ridge holds a suspended billet over the middle traffic lane.
  a.part('hoist', 'column', [0, eave - 1.1, 5], [0.28, 0.56, 0.3], 'timber', 24, {
    mat: 'paintWhite', color: 0xe44d22, supports: ['truss.2'], breakaway: true, materialClass: 'metal',
  });
  a.part('billet', 'slab', [0, eave - 2.23, 5], [3.8, 0.57, 0.89], 'heavy_steel', 152,
    { supports: ['hoist'], dropDamage: 850, impactRadius: 5, breakup: 'slab' }, g => {
      g.tint(...INK).bevel(0, 0, 0, 3.8, 0.54, 0.86, 0.07);
      for (let j = -3; j <= 3; j++) {
        g.push(j, 0, 0, 0, 0.52);
        g.tint(...GOLD).box(0, 0, 0, 0.21, 0.51, 0.88);
        g.pop();
      }
    });
  a.finish(spec, 'freightHall', site.label, 225000);
  k.push(site.x, 0, site.z, site.yaw);
  const g = k.geo;
  g.use('dryConcrete').tint(0.76, 0.72, 0.65).gridStep(-12.3, 0.014, 16, 24.6, 0, 0, 0, 0, -32, 4);
  for (const s of SIDES) {
    g.use('paintWhite').tint(...GOLD).box(4.72 * s, 0.021, 0, 0.1, 0.001, 15.8, FACE.py);
    floorStencil(k, 'KEEP CLEAR', 0, 13.4 * s, s < 0 ? Math.PI : 0, 1, IVORY, 0.022);
  }
  k.pop();
  for (const s of SIDES) k.light(...local(site, s * 6, 6.45, s * 8), site.number % 2 ? 0xffb252 : 0x97ecff, 34, 19);
}

function lookout(spec: MapSpec, site: Site): void {
  const a = new Assembly(site);
  const supports: string[] = [];
  for (const s of SIDES) for (const t of SIDES) {
    const id = 'stilt_' + (t === 1 ? 'f' : 'b') + (s === 1 ? 'r' : 'l');
    supports.push(id);
    a.part(id, 'column', [s * 2.18, 1.66, t * 1.82], [0.17, 1.66, 0.17], 'timber', 74,
      { color: 0xb88048, fractureGrid: [1, 1], loadCapacity: 18500 });
  }
  a.part('deck', 'slab', [0, 3.46, 0], [2.53, 0.14, 2.1], 'timber', 86, { supports, navWalkable: true });
  a.part('back', 'wall', [0, 4.88, -1.88], [2.36, 1.28, 0.15], 'timber', 79, { supports: ['deck'], color: 0xbf7544 });
  a.part('parapet', 'wall', [0, 4.04, 1.84], [2.4, 0.44, 0.19], 'timber', 67,
    { supports: ['deck'], navBlock: true, mat: 'paintWhite' }, g => siding(g, 2.4, 0.44, OXIDE));
  a.part('roof', 'roof', [0, 6.25, 0], [2.74, 0.12, 2.45], 'timber', 69,
    { supports: ['back'], mat: 'panel', color: 0xe09e4b, breakup: 'sheet' });
  a.stairs('access', [10.7, 0, 0], [2.53, 3.6, 0], 2.1).tier = 0;
  a.drum(-2.9, 1.02);
  a.finish(spec, 'lookoutPost', 'LOADING WATCH', 28000);
}

export function halls(k: Kit, spec: MapSpec): void {
  for (const site of BADLANDS_HALLS) hall(k, spec, site);
  for (const site of BADLANDS_LOOKOUT_POSTS) lookout(spec, site);
}
