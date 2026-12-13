/** The fish market was built from the spars and patched sails of the first Brine trawlers.
 * Four mechanically independent rigs leave the crane aisle and the vehicle turn open. */
import type { StructuralClusterSpec, StructuralNodeSpec } from '../../destruction';
import { FACE, type Geo } from '../../kit/geo';
import { skin } from './demolition';
import type { Rgb } from './plan';

const TRIM: Rgb = [0.98, 0.82, 0.5];
const ROPE: Rgb = [0.48, 0.32, 0.21];
const IRON: Rgb = [0.2, 0.24, 0.28];

/** Cut the sheet into broad gores. Both skins follow the same catenary, with the
 * greatest deflection in the middle of the luff and a piped hem on the free edge. */
function canvas(g: Geo, length: number, depth: number, cloth: Rgb): void {
  function point(u: number, v: number): [number, number, number] {
    const tension = 4 * u * (1 - u), tuck = 4 * v * (1 - v);
    return [
      (u - 0.5) * (length - 0.37 * tuck),
      -0.32 * tension - 0.21 * tuck + 0.13 * Math.sin(v * Math.PI * 8) * tension,
      (v - 0.5) * (depth - tension * 0.56),
    ];
  }
  for (let i = 0; i < 6; i++) {
    for (let j = 0; j < 12; j++) {
      const a = point(i / 6, j / 12), b = point((i + 1) / 6, j / 12);
      const c = point((i + 1) / 6, (j + 1) / 12), d = point(i / 6, (j + 1) / 12);
      const color = j === 1 || j === 10 || j === 6 && i > 3 ? TRIM : cloth;
      const shade = 1 - 0.125 * (j % 3);
      g.tint(color[0] * shade, color[1] * shade, color[2] * shade);
      g.quad(...a, ...b, ...c, ...d);
      g.quad(...d, ...c, ...b, ...a);
      if (j === 0 || j === 11) {
        const l = j ? d : a, r = j ? c : b;
        g.tint(...TRIM).cyl(...l, ...r, 0.042, 0.042, 4);
        const midX = (l[0] + r[0]) / 2, midY = (l[1] + r[1]) / 2, midZ = (l[2] + r[2]) / 2;
        g.tint(...(i % 2 ? TRIM : cloth));
        g.tri(...l, ...r, midX, midY - 0.48, midZ - 0.12);
        g.tri(...r, ...l, midX, midY - 0.48, midZ - 0.12);
      }
    }
  }
  g.tint(...ROPE);
  for (const u of [-1, 1]) {
    g.cyl(u * length / 2, 0, -depth / 2 - 0.24, u * length / 2, 0, depth / 2 + 0.24, 0.071, 0.073, 7);
  }
}

export function fishMarketRig(west: boolean, south: boolean): StructuralClusterSpec {
  const dir = west ? 1 : -1, x = west ? 59.1 : 80.9, z = south ? 35.4 : 20.9;
  const warm = west === south;
  const paint: Rgb = warm ? [0.92, 0.23, 0.12] : [0.16, 0.66, 0.77];
  const foot = south ? 5.75 : 5.1, head = warm ? 9.75 : 8.66, height = head + 1.56;
  const reach = south ? 6.35 : 6.84, depth = south ? 6.91 : 7.75;
  const length = Math.hypot(head - foot, reach), cross = depth / 2;
  const nodes: StructuralNodeSpec[] = [
    {
      id: 'mast', pos: [x, height / 2, z], half: [0.185, height / 2, 0.185],
      kind: 'column', mat: 'panel', hp: 105, tier: 1, anchored: true, materialClass: 'wood', structuralMaterial: 'timber',
      loadCapacity: 18000, navBlock: true, geometry: () => skin(g => {
        g.push(0, -height / 2, 0);
        g.tint(...ROPE).cyl(0, 0, 0, 0, height, 0, 0.2, 0.137, 9);
        for (const y of [0.21, 0.66, 2.8, head - 0.3, head + 0.25, height - 0.1]) {
          g.tint(...IRON).cyl(0, y - 0.13, 0, 0, y + 0.13, 0, 0.23, 0.23, 9);
          g.tint(...TRIM).cyl(0, y - 0.035, 0, 0, y + 0.035, 0, 0.237, 0.237, 9);
        }
        // A tapered harbour pennant flies in the same offshore wind on every mast.
        for (let i = 0; i < 5; i++) {
          const end = (n: number, top: boolean): [number, number, number] => [
            n * 0.53, height - 0.12 + Math.sin(n * 1.63) * 0.1 - n * 0.068 - (top ? 0 : 0.83 - 0.156 * n),
            Math.sin(n * 1.2) * 0.185 - 0.17 * n,
          ];
          const a = end(i, false), b = end(i + 1, false), c = end(i + 1, true), d = end(i, true);
          g.tint(...(i === 1 ? TRIM : paint)).quad(...a, ...b, ...c, ...d);
          g.quad(...d, ...c, ...b, ...a);
        }
        g.pop();
      }),
    },
    {
      id: 'sail', pos: [x + dir * reach / 2, (head + foot) / 2, z], half: [length / 2, 0.052, cross],
      roll: -dir * Math.atan2(head - foot, reach), kind: 'roof', mat: 'paintWhite',
      structuralMaterial: 'timber', materialClass: 'wood', hp: 55, tier: 0, supportRole: 'infill',
      anchored: false, supports: ['mast'], breakup: 'sheet', fractureGrid: [1, 1],
      geometry: () => skin(g => {
        canvas(g, length, depth, paint);
        // Convert the top of the mast to the yard's frame. Stays therefore leave with the sail.
        const a = -dir * Math.atan2(head - foot, reach);
        for (const side of [-1, 1]) {
          g.tint(...ROPE).cyl(-dir * length / 2 + Math.sin(a) * 1.46, Math.cos(a) * 1.46, 0,
            dir * length / 2, 0, side * cross, 0.028, 0.028, 4);
          g.cyl(-dir * length / 2 + Math.sin(a) * 1.46, Math.cos(a) * 1.46, 0,
            -dir * length / 2, 0, side * cross, 0.027, 0.027, 4);
        }
        // Timber seam, lifting rings and a stitched edge along the yard.
        for (const side of [-1, 1]) {
          g.tint(...TRIM).box(side * (length / 2 - 0.015), 0.018, 0, 0.041, 0.047, cross, FACE.sides);
        }
      }),
    },
  ];
  return {
    kind: 'sail', tag: 'sail.' + (south ? 'south' : 'north') + (west ? 'West' : 'East'), label: 'MARKET SAIL',
    value: 4500, nodes,
  };
}
