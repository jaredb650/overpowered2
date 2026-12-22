/**
 * Surplus: the ground, the dunes, the rock on the horizon and the ride in.
 *
 * The town's floor is flat, with three cuts in it (the sewer's way in and way out, the salt cave) and paint for where people walk. The
 * rest is `land.ts`'s height field, drawn and solid from the same triangles. On it: the road, four lookout posts, the Needle's Eye, and
 * what the desert has kept.
 */
import type { StructuralClusterSpec } from '../../destruction';
import type { Mat } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import { cable, truck, tyres } from '../../kit/props';
import { stone } from '../badlands/landmarks';
import { mesa } from '../badlands/terrain';
import type { MapSpec } from '../spec';
import { skin } from '../holdfast/fittings';
import { cloth, crate, decking, dye, fuelDrum, hanging, part, planks, pole, put, sandbags, tin } from './craft';
import { bones, palm, snag, tuft } from './flora';
import { FIELD, groundY, inTown, laneX, LINES_X, LINES_Z, TOWN } from './land';
import { APPROACH_POSTS, CONVOY_PATHS, DESERT_BOUNDS, NEEDLE_ARCH } from './plan';
import { away, bank, boulder, cliff, wander } from './rock';

export type Rgb = readonly [number, number, number];

/** Shared cutout rectangles in the y = 0 ground slab for Sewer shafts and Salt Cave corridor. */
export const SEWER_DROP_PIT = { x0: -13.0, x1: -4.8, z0: -30.2, z1: -25.8 } as const;
export const SEWER_EXIT_PIT = { x0: 0.5, x1: 9.1, z0: -82.9, z1: -79.1 } as const;
export const SALT_CAVE_PIT = { x0: -13.0, x1: 13.0, z0: -201.5, z1: -148.5 } as const;

/** The colours of Surplus: pale salt sand, red rock, and four dyes. */
export const DESERT_PALETTE = {
  dawnWarm: 0xffc98a,
  dawnAmber: 0xff9a48,
  lanternWarm: 0xffa552,
  /** Limewash and mud, for walls. */
  washes: [0xc9a57c, 0xb98a62, 0xd2b892, 0xa97553, 0xc4966c, 0xbfae92] as readonly number[],
  /** Old paint on tin. */
  tins: [0x9a5a3c, 0x7fa39a, 0xb98f52, 0x6f8a92, 0xa8483a, 0x9c9584] as readonly number[],
  /** Crimson, saffron, indigo-teal, bone. */
  dyes: [[0.62, 0.1, 0.07], [0.85, 0.47, 0.1], [0.09, 0.3, 0.34], [0.84, 0.75, 0.56]] as readonly Rgb[],
  wood: dye(0x9a7650),
  woodDark: dye(0x6d4d33),
} as const;

const { sin, abs, min, max, hypot } = Math;
const smooth = (a: number, b: number, v: number) => {
  const t = max(0, min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const drift = wander(71), grain = wander(72);

/** Streets worn into the town floor, as lines people take. */
const TRODDEN: readonly (readonly (readonly [number, number])[])[] = [
  [[0, 96], [0, 62], [1, 40], [3, 20], [2, 0], [0, -14], [0, -56]],
  [[-58, 62], [-40, 37], [-22, 34], [-6, 34], [9, 36], [26, 38], [58, 62]],
  [[-54, 9], [-37, 8], [-22, 15], [2, 14], [28, 13], [41, 17], [56, 20]],
  [[0, -81], [-1, -94], [0, -110], [0, -148]],
  [[0, -203], [0, -214]],
  CONVOY_PATHS.exfil.slice(0, 11).map(([x, , z]) => [x, z] as const),
];

/** What the ground looks like at a point: pale crust, trodden paths, damp round the pumps. */
function townTint(x: number, z: number): Rgb {
  const n = 0.5 + 0.28 * drift(x * 0.071 + z * 0.043) + 0.22 * grain(x * 0.19 - z * 0.23);
  let path = 1;
  for (const p of TRODDEN) path = min(path, smooth(1.6, 5.4, away(p, x, z) + 1.2 * grain(x * 0.31 + z * 0.17)));
  const salt = smooth(0.62, 0.86, 0.5 + 0.5 * drift(x * 0.032 - z * 0.051 + 40)) * path;
  const v = 0.8 + 0.18 * n - 0.17 * (1 - path);
  return [min(1, v * (1.04 + 0.05 * salt)), v * (0.79 + 0.14 * salt - 0.05 * (1 - path)), v * (0.57 + 0.27 * salt - 0.07 * (1 - path))];
}

function sheet(k: Kit, mat: Mat, x0: number, z0: number, x1: number, z1: number, y: number, step: number, tint: (x: number, z: number) => Rgb): void {
  // Pieces of about 40 m, so what is behind the player is not drawn.
  const px = Math.ceil((x1 - x0) / 42), pz = Math.ceil((z1 - z0) / 42);
  for (let a = 0; a < px; a++) for (let b = 0; b < pz; b++) {
    const ax = x0 + ((x1 - x0) * a) / px, bx = x0 + ((x1 - x0) * (a + 1)) / px, az = z0 + ((z1 - z0) * b) / pz, bz = z0 + ((z1 - z0) * (b + 1)) / pz;
    const nx = max(1, Math.ceil((bx - ax) / step)), nz = max(1, Math.ceil((bz - az) / step));
    const p: number[] = [], n: number[] = [], c: number[] = [], idx: number[] = [];
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
      const x = ax + ((bx - ax) * i) / nx, z = az + ((bz - az) * j) / nz;
      p.push(x, y, z); n.push(0, 1, 0); c.push(...tint(x, z));
      if (i && j) {
        const at = j * (nx + 1) + i;
        idx.push(at - nx - 2, at - 1, at, at - nx - 2, at, at - nx - 1);
      }
    }
    k.geo.use(mat).patch((ax + bx) / 2, (az + bz) / 2, p, n, c, idx);
  }
}

/** The town's floor: slabs round the three pits, each solid to 0.8 m down. */
function townFloor(k: Kit): void {
  const dp = SEWER_DROP_PIT, ep = SEWER_EXIT_PIT, cp = SALT_CAVE_PIT, X = TOWN.x;
  const bands: readonly (readonly [number, number, number, number])[] = [
    [-X, dp.z1, X, TOWN.z1],
    [-X, dp.z0, dp.x0, dp.z1], [dp.x1, dp.z0, X, dp.z1],
    [-X, ep.z1, X, dp.z0],
    [-X, ep.z0, ep.x0, ep.z1], [ep.x1, ep.z0, X, ep.z1],
    [-X, cp.z1, X, ep.z0],
    [-X, cp.z0, cp.x0, cp.z1], [cp.x1, cp.z0, X, cp.z1],
    [-X, TOWN.z0, X, cp.z0],
  ];
  for (const [x0, z0, x1, z1] of bands) {
    sheet(k, 'sand', x0, z0, x1, z1, 0, 3, townTint);
    k.collide((x0 + x1) / 2, -0.4, (z0 + z1) / 2, (x1 - x0) / 2, 0.4, (z1 - z0) / 2, 'dirt');
  }
  // The pump yard stands on poured slabs, broken at the edges and half under sand.
  const slab = (x: number, z: number): Rgb => {
    const v = 0.8 + 0.16 * grain(x * 0.2 + z * 0.31);
    return [v, v * 0.88, v * 0.72];
  };
  for (let x = -48; x < 48; x += 6) for (let z = -54; z < -14; z += 5) {
    const x1 = x + 5.9, z1 = z + 4.9;
    if (x < dp.x1 + 0.2 && x1 > dp.x0 - 1.4 && z < dp.z1 + 0.2 && z1 > dp.z0 - 0.2) continue;
    const edge = min(48 - abs(x + 3), z + 58, -10 - z);
    if (grain(x * 0.37 + z * 0.91) * 5 + edge < 2.5) continue;
    sheet(k, 'dryConcrete', x, z, x1, z1, 0.012 + 0.008 * abs(grain(x + z * 3)), 3, slab);
  }
}

/** Dunes and rolling ground out to the horizon, smooth-shaded, solid inside the play area. */
function openLand(k: Kit): void {
  const nx = LINES_X.length, nz = LINES_Z.length, B = DESERT_BOUNDS;
  const at = (i: number, j: number) => FIELD[max(0, min(nz - 1, j)) * nx + max(0, min(nx - 1, i))]!;
  const px = 12, pz = 14;
  const solidV: number[] = [], solidI: number[] = [];
  for (let b = 0; b * pz < nz - 1; b++) for (let a = 0; a * px < nx - 1; a++) {
    const p: number[] = [], n: number[] = [], c: number[] = [], idx: number[] = [], id = new Map<number, number>();
    const vertex = (i: number, j: number): number => {
      const key = j * nx + i, had = id.get(key);
      if (had !== undefined) return had;
      const x = LINES_X[i]!, z = LINES_Z[j]!, y = at(i, j);
      const sx = (at(i + 1, j) - at(i - 1, j)) / (LINES_X[min(nx - 1, i + 1)]! - LINES_X[max(0, i - 1)]!);
      const sz = (at(i, j + 1) - at(i, j - 1)) / (LINES_Z[min(nz - 1, j + 1)]! - LINES_Z[max(0, j - 1)]!);
      const l = hypot(sx, 1, sz);
      p.push(x, y, z);
      n.push(-sx / l, 1 / l, -sz / l);
      const town = townTint(x, z), road = z > 60 ? smooth(3, 8, abs(x - laneX(z))) : 1;
      const rise = smooth(0.5, 7, y), v = 0.9 + 0.1 * rise - 0.13 * (1 - road);
      const wild: Rgb = [v * 1.04, v * (0.74 + 0.08 * rise), v * (0.49 + 0.1 * rise)];
      const m = smooth(110, 170, max(abs(x), z > 0 ? z : -z - 180));
      c.push(town[0] * (1 - m) + wild[0] * m, town[1] * (1 - m) + wild[1] * m, town[2] * (1 - m) + wild[2] * m);
      id.set(key, p.length / 3 - 1);
      return p.length / 3 - 1;
    };
    const base = solidV.length / 3;
    let solid = false;
    for (let j = b * pz; j < min(nz - 1, (b + 1) * pz); j++) for (let i = a * px; i < min(nx - 1, (a + 1) * px); i++) {
      const mx = (LINES_X[i]! + LINES_X[i + 1]!) / 2, mz = (LINES_Z[j]! + LINES_Z[j + 1]!) / 2;
      if (inTown(mx, mz)) continue;
      const q = [vertex(i, j), vertex(i + 1, j), vertex(i + 1, j + 1), vertex(i, j + 1)] as const;
      // The diagonal `groundY` reads: from (x0, z0) to (x1, z1).
      const tris = [q[0], q[2], q[1], q[0], q[3], q[2]];
      idx.push(...tris);
      if (mx > B.x0 - 9 && mx < B.x1 + 9 && mz > B.z0 - 9 && mz < B.z1 + 9) {
        solid = true;
        solidI.push(...tris.map(t => base + t));
      }
    }
    if (!idx.length) continue;
    k.geo.use('sand').patch(p[0]!, p[2]!, p, n, c, idx);
    if (solid) for (const v of p) solidV.push(v);
  }
  k.collideMesh(new Float32Array(solidV), new Uint32Array(solidI), 'dirt', false);
}

/** Two worn wheel tracks along a road, laid on whatever the ground does. */
function ruts(k: Kit, path: readonly (readonly [number, number, number])[], gauge = 1.05): void {
  const g = k.geo.use('sand').tint(0.68, 0.45, 0.28);
  for (let i = 0; i + 1 < path.length; i++) {
    const [ax, , az] = path[i]!, [bx, , bz] = path[i + 1]!, len = hypot(bx - ax, bz - az), n = Math.ceil(len / 1.5);
    const dx = (bx - ax) / len, dz = (bz - az) / len;
    for (const s of [-1, 1]) for (let j = 0; j < n; j++) {
      const w = 0.24 + 0.05 * grain(i * 9 + j * 0.4 + s);
      const p = (t: number, side: number) => {
        const o = s * gauge + 0.2 * drift(i * 3 + t * 0.1 + s * 5) + side * w, x = ax + dx * t - dz * o, z = az + dz * t + dx * o;
        return [x, groundY(x, z) + 0.026, z] as const;
      };
      const t0 = (len * j) / n, t1 = (len * (j + 1)) / n;
      g.quad(...p(t0, 1), ...p(t0, -1), ...p(t1, -1), ...p(t1, 1));
    }
  }
  g.tint(1);
}

/** A pole with a dyed rag on it: Saltblood ground from here on. */
function marker(k: Kit, x: number, z: number, h: number, i: number): void {
  const g = k.geo, y = groundY(x, z), c = DESERT_PALETTE.dyes[i % 4]!;
  put(g, 'sand', x, y + h / 2, z, i, q => pole(q, 0.06, h / 2, [0.5, 0.38, 0.27], i));
  put(g, 'plaster', x + 0.55, y + h - 0.62, z, 0.3 * (i % 3) - 0.3, q => hanging(q, 0.5, 0.55, c, i % 2 ? DESERT_PALETTE.dyes[3]! : null, i));
}

/** A Saltblood lookout: a boarded deck on four poles under a tin roof, sandbags below and a drum of fuel too close to the legs. */
function lookout(id: string, x: number, z: number, yaw: number): StructuralClusterSpec {
  const c = Math.cos(yaw), s = Math.sin(yaw), H = 3.2, W = 1.9, D = 1.6, seed = Math.round(abs(x * 7 + z));
  const pt = (lx: number, ly: number, lz: number) => [x + lx * c + lz * s, ly, z - lx * s + lz * c] as const;
  const P = DESERT_PALETTE, leg = { anchored: true, yaw, loadCapacity: 24_000, hp: 90 };
  const nodes = [
    ...([['fl', -1, 1], ['fr', 1, 1], ['bl', -1, -1], ['br', 1, -1]] as const).map(([n, sx, sz]) =>
      part('stilt_' + n, 'column', pt(sx * W, H / 2, sz * D), [0.17, H / 2, 0.17], 'timber', P.woodDark, leg, g => pole(g, 0.16, H / 2, [0.62, 0.46, 0.32], seed + sx + sz * 3))),
    part('deck', 'slab', pt(0, H + 0.14, 0), [W + 0.4, 0.14, D + 0.4], 'timber', P.wood, { yaw, hp: 105, impactRadius: 6.5, navWalkable: true }, g => decking(g, W + 0.4, 0.14, D + 0.4, P.wood, seed)),
    part('wall_back', 'wall', pt(0, H + 1.25, -D), [W + 0.2, 1, 0.1], 'tin', dye(P.tins[seed % 6]!), { yaw, hp: 110, supportRole: 'infill' }, g => tin(g, W + 0.2, 1, 0.1, dye(P.tins[seed % 6]!), seed)),
    part('parapet_front', 'wall', pt(0, H + 0.7, D + 0.1), [W + 0.25, 0.46, 0.17], 'timber', P.wood, { yaw, hp: 95, supportRole: 'infill' }, g => planks(g, W + 0.25, 0.46, 0.17, P.wood, seed + 1)),
    ...([[-1, 1], [1, 1], [-1, -1], [1, -1]] as const).map(([sx, sz], i) =>
      part('mast_' + i, 'column', pt(sx * (W + 0.1), H + 1.35, sz * (D + 0.05)), [0.08, 1.1, 0.08], 'timber', P.woodDark, { yaw, hp: 60, loadCapacity: 9000 }, g => pole(g, 0.07, 1.1, [0.6, 0.45, 0.32], i + seed))),
    part('roof', 'roof', pt(0, H + 2.5, 0), [W + 0.6, 0.09, D + 0.6], 'tin', dye(P.tins[(seed + 2) % 6]!), { yaw, hp: 100, impactRadius: 6.5 }, g => {
      g.push(0, 0, 0, 0, 0, -Math.PI / 2);
      tin(g, W + 0.6, D + 0.6, 0.09, dye(P.tins[(seed + 2) % 6]!), seed + 4);
      g.pop();
    }),
    part('flag', 'wall', pt(W + 0.75, H + 1.5, D + 0.1), [0.5, 0.75, 0.04], 'cloth', P.dyes[0]!, { yaw, supportRole: 'infill' }, g => hanging(g, 0.5, 0.75, P.dyes[0]!, P.dyes[3]!, seed)),
    part('sandbags_base', 'wall', pt(0, 0.55, D + 1), [W + 0.6, 0.55, 0.4], 'bags', [0.6, 0.47, 0.3], { yaw, anchored: true, hp: 100, supportRole: 'infill', navBlock: true }, g => sandbags(g, W + 0.6, 0.55, 0.4)),
    part('crate', 'wall', pt(-W - 1.1, 0.46, -0.4), [0.5, 0.46, 0.5], 'timber', P.wood, { yaw: yaw + 0.3, anchored: true, hp: 60, supportRole: 'infill', navBlock: true }, g => crate(g, 0.5, 0.46, 0.5, P.wood, seed)),
    part('fuel_drum', 'hazard', pt(W + 0.85, 0.55, D + 0.2), [0.4, 0.55, 0.4], 'tin', [0.6, 0.06, 0.03], { yaw, anchored: true, hp: 35, hazardRadius: 8.5, hazardDamage: 220, fuelSpill: 2.4, supportRole: 'infill' }, g => fuelDrum(g, 0.38, 1.1)),
  ];
  return {
    id, tag: id, kind: 'lookoutPost', label: 'SALTBLOOD LOOKOUT POST', value: 55_000, fracture: 'irregular', nodes, collapseThreshold: 0.45,
    links: [
      ['stilt_fl', 'deck'], ['stilt_fr', 'deck'], ['stilt_bl', 'deck'], ['stilt_br', 'deck'], ['deck', 'wall_back'], ['deck', 'parapet_front'],
      ...[0, 1, 2, 3].flatMap(i => [['deck', 'mast_' + i], ['mast_' + i, 'roof']] as [string, string][]), ['mast_1', 'flag'],
    ],
  };
}

/**
 * The Needle's Eye: the road goes under a sandstone arch in a wall of rock, and the town is on the far side of it. The arch is one
 * structure (`needle.arch`): break a shoulder or the crown and what is over it comes down.
 */
function needlesEye(k: Kit, spec: MapSpec): void {
  const { x, z, span } = NEEDLE_ARCH, R = span / 2 + 1.6, y0 = 6.2;
  const nodes: StructuralClusterSpec['nodes'][number][] = [];
  const rock = (id: string, kind: 'column' | 'slab', px: number, py: number, w: number, h: number, d: number, hp: number, seed: number, more: object) => nodes.push({
    id, kind, pos: [px, py, z], half: [w, h, d], hp, anchored: false, tier: 1, structuralMaterial: 'masonry', mat: 'sand', materialClass: 'stone', supportRole: 'load_bearing',
    color: [0.82, 0.42, 0.26], breakup: 'slab', geometry: () => skin(g => stone(g, w, h, d, seed)), ...more,
  });
  for (const s of [-1, 1]) {
    rock('pier.' + s, 'column', x + s * (R + 1.6), 2.4, 3.3, 2.9, 4.9, 320, s + 18, { anchored: true, navBlock: true, loadCapacity: 9e6 });
    rock('shoulder.' + s, 'column', x + s * (R + 0.7), 6.3, 2.8, 1.5, 4.1, 240, s + 34, { supports: ['pier.' + s], loadCapacity: 9e6 });
  }
  const count = 11, step = Math.PI / count;
  for (let i = 0; i < count; i++) {
    const t = step * (i + 0.5);
    rock('span.' + i, 'slab', x + R * Math.cos(t), y0 + 1.3 + R * 0.92 * sin(t), 1.86, 2 + 0.36 * sin(i * 4.3), 3.6 + 0.3 * Math.cos(i * 6.9), 170, i * 421, {
      roll: t - Math.PI / 2, supports: [i === 0 ? 'shoulder.1' : 'span.' + (i - 1), i === count - 1 ? 'shoulder.-1' : 'span.' + (i + 1)], impactRadius: 9, impactDamage: 420,
    });
  }
  spec.cluster({ id: 'needle.arch', tag: 'needle.arch', kind: 'arch', label: "THE NEEDLE'S EYE", value: 180_000, fracture: 'irregular', nodes, collapseThreshold: 0.6 });
  // The wall of rock it stands in. Its faces are the edge of the road, from both sides.
  const gap = R + 4;
  cliff(k, spec, [[x - gap + 1.5, z + 11], [-40, z + 15], [-84, z + 11], [-128, z + 24], [-196, z + 14]].reverse() as [number, number][], { h: 21, seed: 401, both: true, ragged: 1 });
  cliff(k, spec, [[196, z + 8], [130, z + 22], [88, z + 10], [52, z + 18], [x + gap - 1.5, z + 11]].reverse() as [number, number][], { h: 24, seed: 402, both: true, ragged: 1 });
  for (const [bx, bz, r] of [[-22, z - 16, 1.9], [-17, z - 21, 1.1], [31, z - 15, 2.4], [36, z - 21, 1.3], [-27, z + 24, 1.6], [34, z + 25, 2.1]] as const) boulder(k, bx, bz, r, 77 + bx);
}

/** Rock that stands about: mesas on the flanks, buttes on the skyline. Same hand as the Badlands, other country. */
function skyline(k: Kit, spec: MapSpec): void {
  const near: readonly (readonly [number, number, number, number, number, number])[] = [
    [-142, 296, 27, 20, 38, 0.2], [146, 268, 30, 21, 45, -0.35], [-150, 206, 22, 17, 27, 0.5], [152, 178, 25, 19, 33, 0.25], [-148, 118, 26, 20, 41, -0.1], [150, 92, 25, 19, 30, 0.4],
    [-138, -6, 26, 21, 37, 0.1], [142, -16, 27, 21, 44, -0.18], [-140, -98, 27, 24, 34, 0.32], [146, -112, 27, 22, 40, -0.15], [-118, -190, 29, 24, 43, 0.22], [122, -196, 31, 24, 49, -0.2],
  ];
  for (const [i, [x, z, rx, rz, h, yaw]] of near.entries()) mesa(k.geo, 900 + i * 17, x, z, rx, rz, h, yaw, 40, 0.5 + 0.12 * sin(i * 2.3)).solid(k, spec);
  const rand = (i: number) => 0.5 + 0.5 * grain(i * 1.37 + 5);
  for (let i = 0; i < 30; i++) {
    const a = (i / 30) * Math.PI * 2 + rand(i) * 0.15, r = 330 + rand(i + 50) * 430, x = Math.cos(a) * r * 0.9, z = 60 + sin(a) * r * 1.12;
    if (z > 380 && abs(x) < 90) continue;
    mesa(k.geo, 3000 + i * 7, x, z, 48 + rand(i + 9) * 66, 40 + rand(i + 21) * 46, 46 + rand(i + 33) * 92, a, 20, 0.36 + rand(i + 71) * 0.4);
  }
}

function dressing(k: Kit): void {
  const g = k.geo;
  // The line that used to bring power to Surplus, and does not.
  let last: readonly [number, number, number] | null = null;
  for (const [i, z] of [318, 286, 254, 222, 190, 158, 126, 94].entries()) {
    const x = laneX(z) + 27 + (i % 2) * 2, y = groundY(x, z), broken = i === 3;
    const h = broken ? 3.4 : 8;
    put(g, 'sand', x, y + h / 2, z, i, q => pole(q, 0.17, h / 2, [0.52, 0.4, 0.29], i));
    k.collide(x, y + h / 2, z, 0.2, h / 2, 0.2, 'dirt', false);
    if (broken) {
      k.beam(x, y + 3.2, z, x + 4.6, y + 0.3, z - 2.2, 0.14, 0.14, 'sand');
      last = null;
      continue;
    }
    g.use('sand').tint(0.46, 0.34, 0.24).bevel(x, y + 7.4, z, 1.25, 0.08, 0.09, 0.02);
    g.use('plaster').tint(0.4, 0.55, 0.5);
    for (const s of [-1.1, -0.4, 0.4, 1.1]) g.cyl(x + s, y + 7.48, z, x + s, y + 7.68, z, 0.055, 0.04, 6);
    g.tint(1);
    if (last) for (const s of [-1.1, 1.1]) cable(k, last[0] + s, last[1] + 7.66, last[2], x + s, y + 7.66, z, 1.5, 0.022);
    last = [x, y, z];
  }
  // Those who tried the road before.
  for (const [x, z, yaw, roll] of [[-44, 300, 0.55, 0.16], [47, 176, -0.75, -0.1], [-52, 140, 1.9, 0.12], [-70, 82, 1.3, 0.05], [50, 246, 2.6, -0.2]] as const) {
    truck(k, x, groundY(x, z) - 0.35, z, yaw, roll);
    bank(k, x - 1, z - 1.3, 0.2, 1, 5, 2.6, 1.1, groundY(x, z) - 0.05);
    bank(k, x + 1, z + 1.3, -0.1, -1, 4, 2, 0.8, groundY(x, z) - 0.05);
  }
  bones(k, -17, 254, 0.8, 1.5, 3);
  bones(k, 24, 148, 2.2, 1.25, 4);
  bones(k, -23, 97, 1.2, 1, 6);
  for (const [i, [x, z]] of ([[-30, 316], [26, 296], [-33, 236], [33, 200], [-27, 190], [27, 158], [-24, 124], [22, 104], [-62, 80], [62, 80]] as const).entries()) marker(k, x, z, 3 + (i % 3) * 0.3, i);
  // Growth and scree, thicker away from the wheels.
  for (let i = 0; i < 420; i++) {
    const z = 74 + (i / 420) * 340, x = laneX(z) + (i % 2 ? 1 : -1) * (13 + (0.5 + 0.5 * grain(i * 2.7)) * 58);
    if (abs(z - NEEDLE_ARCH.z) < 26 && abs(x - NEEDLE_ARCH.x) > 9) continue;
    if (i % 3) tuft(k, x, z, 0.5 + 0.55 * abs(grain(i * 5.1)), i); else boulder(k, x, z, 0.12 + 0.5 * abs(grain(i * 3.3)) ** 2, i, { collide: false });
  }
  for (const [x, z, r] of [[-47, 282, 2.6], [-51, 277, 1.4], [55, 226, 3], [59, 220, 1.6], [-60, 190, 2.8], [62, 140, 3.2], [-66, 106, 2.9], [66, 108, 2.4], [-61, 101, 1.5]] as const) boulder(k, x, z, r, 300 + Math.round(x), { tall: 0.8 + (r % 1) * 0.5 });
  for (const [x, z, h] of [[-26, 292, 4.6], [37, 260, 5.4], [-40, 206, 4.2], [41, 156, 5], [-34, 110, 4.4], [70, 92, 5.2]] as const) snag(k, x, z, h, Math.round(z));
  // A dead oasis on the left of the last bend: two palms still standing in the salt.
  for (const [x, z, h, d] of [[-47, 226, 6.6, 0], [-51, 222, 5.2, 1], [-44, 220, 7.4, 0], [-54, 230, 4.4, 1]] as const) palm(k, x, z, h, Math.round(x * z), groundY(x, z), !!d);
}

/** Invisible perimeter containment walls on DESERT_BOUNDS so rocket jumps stay inside while gunship fire passes cleanly. */
function buildContainment(k: Kit): void {
  const { x0, x1, y1, z0, z1 } = DESERT_BOUNDS;
  const h = y1 / 2, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, hx = (x1 - x0) / 2 + 1, hz = (z1 - z0) / 2 + 1;
  k.containment(cx, h, z0 - 0.5, hx, h, 0.5);
  k.containment(cx, h, z1 + 0.5, hx, h, 0.5);
  k.containment(x0 - 0.5, h, cz, 0.5, h, hz);
  k.containment(x1 + 0.5, h, cz, 0.5, h, hz);
}

export function authorDesertDunes(k: Kit, spec: MapSpec): void {
  k.geo.setChunkBounds(-300, 740);
  townFloor(k);
  openLand(k);
  ruts(k, CONVOY_PATHS.approach);
  ruts(k, CONVOY_PATHS.approach.map(([x, y, z], i) => [x + 9 * sin(i * 1.7), y, z] as const), 1.1);
  needlesEye(k, spec);
  skyline(k, spec);
  dressing(k);
  for (const post of APPROACH_POSTS) {
    spec.cluster(lookout(post.id, post.x, post.z, post.yaw));
    spec.plan?.blocks.push({ x0: post.x - 2.6, z0: post.z - 2.6, x1: post.x + 2.6, z1: post.z + 2.6 });
    tyres(k, post.x - Math.sign(post.x) * 3.6, 0, post.z - 2.6, 3, false);
    put(k.geo, 'plaster', post.x - Math.sign(post.x) * 5.2, 2.1, post.z + 0.6, post.yaw, g => cloth(g, 1.7, 1.3, 0.3, DESERT_PALETTE.dyes[1]!, DESERT_PALETTE.dyes[3]!, Math.round(post.z)));
    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      const c = Math.cos(post.yaw), s = sin(post.yaw), lx = sx * 1.7, lz = sz * 1.3;
      put(k.geo, 'sand', post.x - Math.sign(post.x) * 5.2 + lx * c + lz * s, 1.05, post.z + 0.6 - lx * s + lz * c, 0, g => pole(g, 0.05, 1.08, [0.55, 0.42, 0.3], sx + sz * 3));
    }
  }
  buildContainment(k);
}
// TEMP-SHIM
Object.assign(DESERT_PALETTE, { sandLight: [1, 0.82, 0.6], sandMid: [1, 0.8, 0.56], sandSalt: [0.95, 0.88, 0.74], trackDirt: [0.78, 0.6, 0.4], townDust: [0.88, 0.72, 0.52], mesaLight: [0.88, 0.56, 0.36], mesaDark: [0.7, 0.42, 0.28], concreteDust: [0.82, 0.76, 0.66], bannerDyes: DESERT_PALETTE.dyes });
export function sandstoneMesa(k: Kit, _s: MapSpec, x: number, z: number, rx: number, _rz: number, h: number): void { boulder(k, x, z, rx, 5 + Math.round(x), { tall: h / rx }); }
