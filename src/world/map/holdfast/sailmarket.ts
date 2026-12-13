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

/** Carved fish hung on a timber bracket, a trade sign visible from the
 * gate and from the square. Rings and white fins are painted on both faces. */
function tradeSign(g: Geo, paint: Rgb): void {
  g.tint(...ROPE).cyl(-1.82, 0.96, 0, 1.52, 0.96, 0, 0.081, 0.074, 8);
  g.cyl(-1.82, 0.18, 0, -1.08, 0.96, 0, 0.071, 0.068, 6);
  for (const x of [-0.68, 0.62]) {
    g.tint(...IRON).cyl(x, 0.19, 0, x, 1.04, 0, 0.021, 0.021, 5);
    g.tint(...TRIM).cyl(x - 0.041, 0.96, 0, x + 0.041, 0.96, 0, 0.089, 0.089, 7);
  }
  g.push(0, 0, 0, 0, -Math.PI / 2);
  g.tint(...paint).lathe([0.12, -0.98, 0.27, -0.61, 0.46, -0.11, 0.49, 0.43, 0.36, 0.85, 0.045, 1.22],
    0, 0, 0, 12, true);
  for (const x of [-0.49, -0.23]) {
    const r = 0.27 + (x + 0.61) * 0.38;
    g.tint(...TRIM).lathe([r + 0.004, x, r + 0.044, x + 0.104], 0, 0, 0, 12);
  }
  g.pop();
  for (const s of [-1, 1]) {
    g.tint(...TRIM).cyl(0.77, 0.074, s * 0.32, 0.77, 0.074, s * 0.431, 0.143, 0.133, 10);
    g.tint(...IRON).cyl(0.785, 0.074, s * 0.43, 0.785, 0.074, s * 0.445, 0.079, 0.079, 10);
    // Reverse the winding for the back of both fins.
    const z = s * 0.012;
    g.tint(...paint).tri(-0.79, 0, z, -1.4, s * 0.55, z, -1.226, 0, z);
    g.tri(-0.79, 0, z, -1.226, 0, z, -1.4, -s * 0.55, z);
    g.tint(...TRIM).tri(-0.53 * s, 0.32, z, 0.53 * s, 0.32, z, -0.24, 0.72, z);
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
  if (south) nodes.push({
    id: 'tradeSign', pos: [x + dir * 1.82, 3.64, z], half: [1.45, 0.68, 0.42], yaw: west ? 0 : Math.PI,
    kind: 'wall', mat: 'paintWhite', materialClass: 'wood', structuralMaterial: 'timber', hp: 22, tier: 0,
    anchored: false, supports: ['mast'], supportRole: 'infill', geometry: () => skin(g => tradeSign(g, paint)),
  });
  return {
    kind: 'sail', tag: 'sail.' + (south ? 'south' : 'north') + (west ? 'West' : 'East'), label: 'MARKET SAIL',
    value: 4500, nodes,
  };
}
