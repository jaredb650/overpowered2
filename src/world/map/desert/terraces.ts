/**
 * Surplus — Section 5: The High Terraces ("The Perches", z = -80 .. -148).
 *
 * A dramatic 3-tier vertical desert shantytown amphitheater carved into red-sandstone ledges:
 *   - Tier 1 Courtyard (`y = 0`, `z = -80..-102`): Player emerges from the Dark Storm Sewer at
 *     `HIGH_TERRACES.sewerExitTop = [0, 0, -81]` facing uphill into elevated towers and tents.
 *   - Tier 2 Mid-Terrace (`y = 3.6`, `z = -102..-140`): Reached via twin broad sandstone switchback
 *     ramps (`x = -18.5, +19.5`) + a central stepped stairway (`x = 0`), with a broad central canyon
 *     ramp descending north from `(0, 3.6, -127.5)` straight down to the Salt Cave mouth `[0, 0, -148]`.
 *   - Tier 3 Upper Ridge Overlooks (`y = 7.2`, `z = -136..-147`): Twin commanding sandstone overlooks
 *     flanking the cave gorge, linked by stairs from Tier 2 and destructible timber catwalks to towers.
 *   - 6 Tall Timber-Stilt Guard Towers at `HIGH_TERRACES.towers` (`materialClass: 'wood'` legs, `hp: 140`)
 *     and 6 Elevated Canvas-and-Timber Stilted Tents at `HIGH_TERRACES.tents` (`materialClass: 'wood'`
 *     stilts `hp: 120`, colorful desert-cloth walls & roofs) — shoot out the wooden supports to make
 *     towers and tents twist, splinter, and collapse onto defenders inside and on top!
 *   - Keeps the far east shelf (`x = +43..+58`, `y = 0`) flat and unobstructed as the Eastern Convoy
 *     Bypass Road, separated from the combat terraces by a sculpted sandstone ridge at `x = +40.5`.
 */
import type { StructuralClusterSpec, StructuralNodeSpec } from '../../destruction';
import type { Kit } from '../../kit/kit';
import { cable, tyres } from '../../kit/props';
import { stone } from '../badlands/landmarks';
import type { MapSpec } from '../spec';
import { cloth, crate, decking, dye, type Dye, hanging, part, planks, pole, put, sandbags, tin } from './craft';
import { DESERT_PALETTE } from './dunes';
import { palm, snag, tuft } from './flora';
import { HIGH_TERRACES, type Pt3 } from './plan';
import { bank, boulder, cliff, wander } from './rock';

const T2 = HIGH_TERRACES.tier2Y; // 3.6
const T3 = HIGH_TERRACES.tier3Y; // 7.2
const P = DESERT_PALETTE;
const POLE: Dye = [0.62, 0.46, 0.32];
const BONE = P.dyes[3]!;

/**
 * Builds one of the 6 Tall Timber-Stilt Guard Towers at `HIGH_TERRACES.towers`.
 * Platform sits +3.6 m above `yBase` (exact `y = 3.6` for Tier 1 towers, exact `y = 7.2` for Tier 2 towers!).
 * Shooting/blasting 2 adjacent timber legs (`structuralMaterial: 'timber'`, `hp: 140`) causes the tower to
 * bend, splinter, tip, and collapse cleanly with zero floating pieces!
 */
function buildTerraceTowerCluster(
  idx: number,
  pos: Pt3,
  withNavWalkable: boolean,
): StructuralClusterSpec {
  const [x, yBase, z] = pos;
  const W = 1.8;
  const D = 1.75;
  const deckHalfY = 0.14;
  const legH = 3.6 - deckHalfY * 2; // 3.32 m -> deck top sits at exact yBase + 3.6!
  const deckY = yBase + 3.6 - deckHalfY;
  const deckTop = yBase + 3.6;

  const paint = dye(P.tins[(idx * 2 + 1) % 6]!), leg = { hp: 140, anchored: true, loadCapacity: 24_000 };
  const nodes: StructuralNodeSpec[] = [
    ...([['sw', -1, 1], ['se', 1, 1], ['nw', -1, -1], ['ne', 1, -1]] as const).map(([n, sx, sz]) =>
      part('leg_' + n, 'column', [x + sx * W, yBase + legH / 2, z + sz * D], [0.19, legH / 2, 0.19], 'timber', P.woodDark, leg, g => pole(g, 0.17, legH / 2, POLE, idx + sx + sz * 2))),
    part('deck', 'slab', [x, deckY, z], [W + 0.45, deckHalfY, D + 0.45], 'timber', P.wood, { hp: 155, impactRadius: 8.5, navWalkable: withNavWalkable || undefined }, g => decking(g, W + 0.45, deckHalfY, D + 0.45, P.wood, idx)),
    // Chest-high tin toward the climb and on the flanks, except where a catwalk comes in.
    part('parapet_s', 'wall', [x, deckTop + 0.48, z + D + 0.24], [W + 0.35, 0.48, 0.14], 'tin', paint, { hp: 150, supportRole: 'infill' }, g => tin(g, W + 0.35, 0.48, 0.12, paint, idx)),
    ...([[-1, 'parapet_w', 4], [1, 'parapet_e', 5]] as const).flatMap(([s, id, skip]) => idx === skip ? [] : [
      part(id, 'wall', [x + s * (W + 0.24), deckTop + 0.45, z], [0.14, 0.45, D + 0.1], 'timber', P.wood, { hp: 140, supportRole: 'infill' }, g => { g.push(0, 0, 0, Math.PI / 2); planks(g, D + 0.1, 0.45, 0.12, P.wood, idx + s); g.pop(); }),
    ]),
    ...([[-1, 1], [1, 1], [-1, -1], [1, -1]] as const).map(([sx, sz], i) =>
      part('mast_' + i, 'column', [x + sx * W, deckTop + 1.22, z + sz * D], [0.08, 1.22, 0.08], 'timber', P.woodDark, { hp: 60, loadCapacity: 8000 }, g => pole(g, 0.07, 1.22, POLE, i + idx))),
    part('canopy_roof', 'roof', [x, deckTop + 2.55, z], [W + 0.6, 0.11, D + 0.6], idx % 2 ? 'cloth' : 'tin', idx % 2 ? P.dyes[0]! : paint, { hp: 100, supportRole: 'infill', impactRadius: 7.5 }, g => {
      if (idx % 2) return cloth(g, W + 0.6, D + 0.6, 0.3, P.dyes[0]!, BONE, idx);
      g.push(0, 0, 0, 0, 0, -Math.PI / 2);
      tin(g, W + 0.6, D + 0.6, 0.1, paint, idx + 5);
      g.pop();
    }),
  ];
  const links: [string, string][] = [
    ['leg_sw', 'deck'], ['leg_se', 'deck'], ['leg_nw', 'deck'], ['leg_ne', 'deck'], ['deck', 'parapet_s'],
    ...(idx !== 4 ? [['deck', 'parapet_w'] as [string, string]] : []), ...(idx !== 5 ? [['deck', 'parapet_e'] as [string, string]] : []),
    ...[0, 1, 2, 3].flatMap(i => [['deck', 'mast_' + i], ['mast_' + i, 'canopy_roof']] as [string, string][]),
  ];

  return {
    id: `terraces.tower.${idx}`,
    tag: `terraces.tower.${idx}`,
    kind: 'terraceTower',
    fracture: 'irregular',
    label: 'TERRACE GUARD TOWER',
    value: 82_000,
    batched: true,
    nodes,
    links,
    collapseThreshold: 0.35,
  };
}

/**
 * Builds one of the 6 Elevated Canvas-and-Timber Stilted Tents at `HIGH_TERRACES.tents`.
 * Raised on 4 visible timber stilts (`stiltH = 1.45 m`, `hp: 120`, `structuralMaterial: 'timber'`) with open
 * south firing bays so enemies stand INSIDE and ON TOP of the tent — shooting out the stilts collapses
 * the entire deck and canopy onto everyone inside!
 */
function buildTerraceTentCluster(idx: number, pos: Pt3): StructuralClusterSpec {
  const [x, yBase, z] = pos;
  const W = 2.4;
  const D = 2.0;
  const stiltH = 1.45;
  const deckHalfY = 0.12;
  const deckY = yBase + stiltH + deckHalfY;
  const floorTop = deckY + deckHalfY;
  const wallH = 2.25;
  const roofY = floorTop + wallH + 0.12;
  const tone = P.dyes[(idx * 2 + (idx > 2 ? 1 : 0)) % 3]!, stripe = idx % 2 ? BONE : P.dyes[(idx + 1) % 3]!;
  const wallSkin = (w: number, seed: number) => (g: Parameters<typeof hanging>[0]) => hanging(g, w, wallH / 2, tone, stripe, seed);
  const nodes: StructuralNodeSpec[] = [
    ...([['sw', -1, 1], ['se', 1, 1], ['nw', -1, -1], ['ne', 1, -1]] as const).map(([n, sx, sz]) =>
      part('stilt_' + n, 'column', [x + sx * (W - 0.25), yBase + stiltH / 2, z + sz * (D - 0.25)], [0.16, stiltH / 2, 0.16], 'timber', P.woodDark, { hp: 120, anchored: true, loadCapacity: 20_000 }, g => pole(g, 0.14, stiltH / 2, POLE, idx + sx + sz * 2))),
    part('tent_deck', 'slab', [x, deckY, z], [W + 0.2, deckHalfY, D + 0.2], 'timber', P.wood, { hp: 130, impactRadius: 7, navBlock: true }, g => decking(g, W + 0.2, deckHalfY, D + 0.2, P.wood, idx + 3)),
    part('cloth_w', 'wall', [x - W + 0.1, floorTop + wallH / 2, z], [0.08, wallH / 2, D - 0.15], 'cloth', tone, { supportRole: 'infill' }, g => { g.push(0, 0, 0, Math.PI / 2); wallSkin(D - 0.15, idx)(g); g.pop(); }),
    part('cloth_e', 'wall', [x + W - 0.1, floorTop + wallH / 2, z], [0.08, wallH / 2, D - 0.15], 'cloth', tone, { supportRole: 'infill' }, g => { g.push(0, 0, 0, Math.PI / 2); wallSkin(D - 0.15, idx + 9)(g); g.pop(); }),
    part('cloth_b', 'wall', [x, floorTop + wallH / 2, z - D + 0.1], [W - 0.2, wallH / 2, 0.08], 'cloth', tone, { supportRole: 'infill' }, wallSkin(W - 0.2, idx + 4)),
    part('front_lip', 'wall', [x, floorTop + 0.42, z + D - 0.1], [W - 0.25, 0.42, 0.13], 'timber', P.wood, { hp: 105, supportRole: 'infill' }, g => planks(g, W - 0.25, 0.42, 0.12, P.wood, idx)),
    ...([[-1, 1], [1, 1], [-1, -1], [1, -1]] as const).map(([sx, sz], i) =>
      part('mast_' + i, 'column', [x + sx * (W - 0.12), floorTop + wallH / 2, z + sz * (D - 0.1)], [0.08, wallH / 2, 0.08], 'timber', P.woodDark, { hp: 60, loadCapacity: 9000 }, g => pole(g, 0.065, wallH / 2, POLE, i + idx))),
    // A deck of poles under the cloth: men stand on it.
    part('tent_roof', 'roof', [x, roofY, z], [W + 0.45, 0.14, D + 0.45], 'timber', tone, { hp: 115, supportRole: 'infill', impactRadius: 7.5 }, g => {
      g.push(0, 0.1, 0);
      cloth(g, W + 0.5, D + 0.5, 0.05, tone, stripe, idx + 2);
      g.pop();
      for (let i = -3; i <= 3; i++) g.tint(...POLE).cyl((i / 3) * W, -0.04, -D - 0.4, (i / 3) * W, -0.04, D + 0.4, 0.06, 0.05, 6);
    }),
  ];
  const links: [string, string][] = [
    ['stilt_sw', 'tent_deck'], ['stilt_se', 'tent_deck'], ['stilt_nw', 'tent_deck'], ['stilt_ne', 'tent_deck'], ['tent_deck', 'front_lip'],
    ['mast_2', 'cloth_w'], ['mast_3', 'cloth_e'], ['mast_2', 'cloth_b'], ...[0, 1, 2, 3].flatMap(i => [['tent_deck', 'mast_' + i], ['mast_' + i, 'tent_roof']] as [string, string][]),
  ];

  return {
    id: `terraces.tent.${idx}`,
    tag: `terraces.tent.${idx}`,
    kind: 'terraceTent',
    fracture: 'irregular',
    label: 'STILTED SALTBLOOD TENT',
    value: 56_000,
    batched: true,
    nodes,
    links,
    collapseThreshold: 0.35,
  };
}

/** Builds a destructible overhead timber/rope catwalk connecting towers and terrace ledges. */
function buildTerraceCatwalkCluster(
  idx: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  y: number,
  yBase: number,
): StructuralClusterSpec {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz);
  const yaw = Math.atan2(-dz, dx);
  const mx = (ax + bx) / 2;
  const mz = (az + bz) / 2;
  const deckHalfY = 0.1;
  const postH = y - deckHalfY * 2 - yBase;

  const nodes: StructuralNodeSpec[] = [
    ...([['post_a', ax, az], ['post_b', bx, bz]] as const).map(([id, px, pz]) =>
      part(id, 'column', [px, yBase + postH / 2, pz], [0.15, postH / 2, 0.75], 'timber', P.woodDark, { hp: 110, anchored: true, yaw, loadCapacity: 20_000 }, g => {
        for (const k of [-0.68, 0.68]) { g.push(0, 0, k); pole(g, 0.09, postH / 2, POLE, idx + k); g.pop(); }
        g.tint(0.5, 0.37, 0.26).box(0, 0.3, 0, 0.04, 0.05, 0.72);
      })),
    part('catwalk_planks', 'catwalk', [mx, y - deckHalfY, mz], [len / 2 + 0.2, deckHalfY, 1.05], 'timber', P.wood, { hp: 115, yaw, impactRadius: 6, navWalkable: true }, g => decking(g, len / 2 + 0.2, deckHalfY, 1.05, P.wood, idx)),
  ];

  return {
    id: `terraces.catwalk.${idx}`,
    tag: `terraces.catwalk.${idx}`,
    kind: 'terraceCatwalk',
    fracture: 'irregular',
    label: 'TIMBER OVERHEAD CATWALK',
    value: 32_000,
    batched: true,
    nodes,
    links: [
      ['post_a', 'catwalk_planks'],
      ['post_b', 'catwalk_planks'],
    ],
    collapseThreshold: 0.45,
  };
}

/** A terrace's floor: packed earth on rock, solid down to the tier below. */
function shelf(k: Kit, x0: number, z0: number, x1: number, z1: number, y: number, thick: number): void {
  const g = k.geo, n = wander(Math.round(x0 * 3 + z0)), nx = Math.ceil((x1 - x0) / 3), nz = Math.ceil((z1 - z0) / 3);
  const p: number[] = [], nr: number[] = [], c: number[] = [], idx: number[] = [];
  for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) {
    const x = x0 + ((x1 - x0) * i) / nx, z = z0 + ((z1 - z0) * j) / nz, v = 0.84 + 0.13 * n(x * 0.13 + z * 0.21), way = Math.min(1, Math.abs(x) / 6);
    p.push(x, y, z); nr.push(0, 1, 0);
    c.push(v * 1.02, v * (0.7 + 0.05 * way), v * (0.46 + 0.07 * way));
    if (i && j) { const a = j * (nx + 1) + i; idx.push(a - nx - 2, a - 1, a, a - nx - 2, a, a - nx - 1); }
  }
  g.use('sand').patch((x0 + x1) / 2, (z0 + z1) / 2, p, nr, c, idx);
  g.tint(0.74, 0.36, 0.22).box((x0 + x1) / 2, y - thick / 2 - 0.01, (z0 + z1) / 2, (x1 - x0) / 2, thick / 2, (z1 - z0) / 2, 51);
  g.tint(1);
  k.collide((x0 + x1) / 2, y - thick / 2, (z0 + z1) / 2, (x1 - x0) / 2, thick / 2, (z1 - z0) / 2, 'dirt');
}

/** Three tiers cut into the rock, the ramps and stairs between them, and rock faces where the cuts were made. */
function buildTerraceLandform(k: Kit, spec: MapSpec): void {
  // Tier 2 (3.6 m) and its two wings either side of the pass down to the cave.
  shelf(k, -38, -127.5, 38, -102.0, T2, T2);
  shelf(k, -38, -140.0, -7.5, -127.5, T2, T2);
  shelf(k, 7.5, -140.0, 38, -127.5, T2, T2);
  spec.plan?.decks.push({ x0: -38, z0: -127.5, x1: 38, z1: -102.0 }, { x0: -38, z0: -140.0, x1: -7.5, z1: -127.5 }, { x0: 7.5, z0: -140.0, x1: 38, z1: -127.5 });
  // Rock faces in front of the cut, open where people climb.
  for (const [i, [x0, x1]] of ([[-39, -20.7], [-16.3, -2.8], [2.8, 17.3], [21.7, 39]] as const).entries()) cliff(k, spec, [[x0, -100.1], [x1, -100.1]], { h: 3.5, seed: 610 + i, open: true, ragged: 0.12, lean: 0.8 });

  k.stairs(0, -94.0, 0, 0, -102.0, T2, 4.8, 'dryConcrete', true);
  k.ramp(-18.5, -94.0, 0, -18.5, -102.0, T2, 3.8, 'sand', 0.65, false);
  k.ramp(19.5, -94.0, 0, 19.5, -102.0, T2, 3.8, 'sand', 0.65, false);
  for (const x of [-18.5, 19.5]) for (const s of [-1, 1]) for (let i = 0; i < 5; i++) boulder(k, x + s * 2.2, -95 - i * 1.6, 0.34 + 0.12 * (i % 3), 620 + i + x * s, { y: i * 0.7, collide: false });

  // The pass: from Tier 2 down between two rock cheeks to the cave.
  // Wall to wall, so nobody drops down beside it or gets under it.
  k.ramp(0, -127.5, T2, 0, -137.5, 0, 13.4, 'sand', 0.65, false);
  k.rail([-7.4, T2, -127.6, -7.4, T2, -139.8], 1.0, 2.6);
  k.rail([7.4, T2, -127.6, 7.4, T2, -139.8], 1.0, 2.6);
  k.noClimb(() => {
    for (const s of [-1, 1]) {
      k.collide(s * 22.75, T2 / 2, -144.25, 15.25, T2 / 2, 4.25, 'dirt');
      k.geo.use('sand').tint(0.72, 0.35, 0.21).slab(s * 22.75, T2 / 2, -144.25, 15.25, T2 / 2, 4.25, 3);
    }
  });
  k.geo.tint(1);
  cliff(k, spec, [[-6.6, -128.6], [-6.6, -147]], { h: 3.5, seed: 640, open: true, ragged: 0.1, lean: 0.3, drift: false });
  cliff(k, spec, [[6.6, -147], [6.6, -128.6]], { h: 3.5, seed: 641, open: true, ragged: 0.1, lean: 0.3, drift: false });

  // Tier 3 (7.2 m): the two overlooks either side of the gorge.
  shelf(k, -38, -147.0, -21, -136.0, T3, T3 - T2);
  shelf(k, 21, -147.0, 38, -136.0, T3, T3 - T2);
  spec.plan?.decks.push({ x0: -38, z0: -147.0, x1: -21, z1: -136.0 }, { x0: 21, z0: -147.0, x1: 38, z1: -136.0 });
  cliff(k, spec, [[-39, -134.9], [-24.2, -134.9]], { h: 3.5, seed: 650, y0: T2, open: true, ragged: 0.12, lean: 0.45, drift: false });
  cliff(k, spec, [[24.6, -134.9], [39, -134.9]], { h: 3.5, seed: 651, y0: T2, open: true, ragged: 0.12, lean: 0.45, drift: false });
  k.rail([-37.5, T3, -136.1, -24.2, T3, -136.1], 1.0, 2.6);
  k.rail([24.5, T3, -136.1, 37.5, T3, -136.1], 1.0, 2.6);
  k.stairs(-22.5, -128.5, T2, -22.5, -136.0, T3, 2.4, 'plywood', true);
  k.stairs(22.8, -128.5, T2, 22.8, -136.0, T3, 2.4, 'plywood', true);
}

/** The canyon: its west wall, the ridge between the village and the bypass road, the road's outer wall, and the great face the cave is in. */
function buildTerraceCanyonWalls(k: Kit, spec: MapSpec): void {
  cliff(k, spec, [[-39.2, -57.4], [-39.2, -150]], { h: 15, seed: 660, back: 10, ragged: 0.8 });
  cliff(k, spec, [[39.1, -184], [39.1, -58]], { h: 7.4, seed: 661, both: true, ragged: 0.7, lean: 0.33 });
  cliff(k, spec, [[60.4, -212], [60.4, -57]], { h: 16, seed: 662, back: 10, ragged: 0.9 });
  // Either side of the cave mouth, and the brow over it.
  cliff(k, spec, [[-39.5, -147.1], [-15, -147.1], [-7.2, -148.2]], { h: 17, seed: 663, back: 26, ragged: 0.5 });
  cliff(k, spec, [[7.2, -148.2], [15, -147.1], [39.5, -147.1]], { h: 15.5, seed: 664, back: 26, ragged: 0.5 });
  for (const [x, y, z, w, h, d, s] of [[0, 7.7, -149.2, 9.6, 2.3, 2.6, 1], [-5.4, 10.8, -151.6, 6.4, 1.9, 3, 2], [5.6, 11.2, -152.2, 6.8, 2.1, 3.2, 3]] as const) put(k.geo, 'sand', x, y, z, 0.05 * (s - 2), g => stone(g, w, h, d, 700 + s));
}

/** A line of dyed flags between two poles. */
function villageBunting(k: Kit, ax: number, ay: number, az: number, bx: number, by: number, bz: number): void {
  const sag = 0.85, len = Math.hypot(bx - ax, bz - az), n = Math.max(4, Math.round(len / 1.5)), yaw = Math.atan2(-(bz - az), bx - ax);
  cable(k, ax, ay, az, bx, by, bz, sag, 0.014);
  for (let i = 1; i < n; i++) {
    const t = i / n, c = P.dyes[i % 4]!, g = k.geo.use('plaster');
    k.push(ax + (bx - ax) * t, ay + (by - ay) * t - sag * 4 * t * (1 - t), az + (bz - az) * t, yaw + 0.3 * Math.sin(i * 2.1));
    g.tint(c[0], c[1], c[2]);
    g.tri(-0.26, 0, 0, 0.06 * Math.sin(i), -0.62, 0.08, 0.26, 0, 0);
    g.tint(c[0] * 0.8, c[1] * 0.8, c[2] * 0.8).tri(0.26, 0, 0, 0.06 * Math.sin(i), -0.62, 0.08, -0.26, 0, 0);
    k.pop();
  }
  k.geo.tint(1);
}

export function authorDesertTerraces(k: Kit, spec: MapSpec): void {
  const g = k.geo;

  // 1. Sculpted 3-tier sandstone amphitheater terraces (y = 0, 3.6, 7.2) + walkable ramps & stairs
  buildTerraceLandform(k, spec);

  // 2. Canyon walls & East Separating Ridge preserving the flat Eastern Convoy Bypass Road (x = 43..58)
  buildTerraceCanyonWalls(k, spec);

  // 3. All 6 Tall Timber-Stilt Guard Towers at exact HIGH_TERRACES.towers (4 connected via catwalks have navWalkable decks!)
  for (let i = 0; i < HIGH_TERRACES.towers.length; i++) {
    const pos = HIGH_TERRACES.towers[i]!;
    const hasCatwalk = i === 0 || i === 1 || i === 4 || i === 5;
    spec.cluster(buildTerraceTowerCluster(i, pos, hasCatwalk));
    spec.plan?.blocks.push({ x0: pos[0] - 2.2, z0: pos[2] - 2.2, x1: pos[0] + 2.2, z1: pos[2] + 2.2 });
    // Warm lantern under 4 of the 6 tower canopies (4 lights)
    if (i === 0 || i === 1 || i === 2 || i === 3) {
      k.light(pos[0], pos[1] + 5.6, pos[2] + 0.6, P.lanternWarm, 28, 17);
    }
  }

  // 4. All 6 Elevated Canvas-and-Timber Stilted Tents at exact HIGH_TERRACES.tents
  for (let i = 0; i < HIGH_TERRACES.tents.length; i++) {
    const pos = HIGH_TERRACES.tents[i]!;
    spec.cluster(buildTerraceTentCluster(i, pos));
    spec.plan?.blocks.push({ x0: pos[0] - 2.5, z0: pos[2] - 2.1, x1: pos[0] + 2.5, z1: pos[2] + 2.1 });
    // Warm hearth lantern inside 2 upper tents (2 lights)
    if (i === 4 || i === 5) {
      k.light(pos[0], pos[1] + 3.0, pos[2] + 0.8, P.dawnAmber, 24, 15);
    }
  }

  // 5. 4 Destructible Overhead Rope/Timber Catwalks bridging towers & upper ridges
  // Catwalks 0 & 1 connect Tier 1 Tower decks (y = 3.6) straight onto the Tier 2 terrace ledge!
  spec.cluster(buildTerraceCatwalkCluster(0, -26, -96.2, -26, -102.0, T2, 0));
  spec.cluster(buildTerraceCatwalkCluster(1, 26, -98.2, 26, -102.0, T2, 0));
  // Catwalks 2 & 3 connect Tier 3 Upper Ridges (y = 7.2) across to Tier 2 North Tower decks (y = 7.2)!
  spec.cluster(buildTerraceCatwalkCluster(2, -21.0, -136.0, -17.8, -134.5, T3, T2));
  spec.cluster(buildTerraceCatwalkCluster(3, 21.0, -136.0, 19.8, -134.5, T3, T2));

  // 6. Cover: boulders on the court, low walls of bags and boxes on the shelf.
  boulder(k, -7.0, -88.0, 2.0, 670, { y: 0, tall: 0.78 }, spec);
  boulder(k, 7.6, -89.5, 2.1, 671, { y: 0, tall: 0.8 }, spec);
  boulder(k, -30, -88.5, 1.8, 672, { y: 0 }, spec);
  boulder(k, 31, -101 + 9, 1.6, 673, { y: 0 }, spec);
  for (const [i, [bx, bz]] of ([[-10, -110], [10, -110], [-8, -121], [8, -121]] as const).entries()) {
    spec.cluster({
      id: `terraces.cover.${i}`, tag: `terraces.cover.${i}`, kind: 'terraceCover', label: 'TERRACE BREASTWORK', value: 12_000, fracture: 'irregular', collapseThreshold: 0.6,
      nodes: [
        part('bags', 'wall', [bx, T2 + 0.56, bz], [1.8, 0.56, 0.38], 'bags', [0.6, 0.47, 0.3], { hp: 170, anchored: true, supportRole: 'infill', navBlock: true }, g => sandbags(g, 1.8, 0.56, 0.38)),
        part('box', 'wall', [bx + (i % 2 ? -1.3 : 1.3), T2 + 0.5, bz - 0.85], [0.55, 0.5, 0.45], 'timber', P.wood, { hp: 80, anchored: true, supportRole: 'infill', navBlock: true }, g => crate(g, 0.55, 0.5, 0.45, P.wood, i)),
      ],
    });
  }

  // 2 isolated tactical fuel drums on the High Terraces (widely spaced!)
  spec.barrels(-14, T2, -118, 1);
  spec.barrels(15, T2, -112, 1);

  // Overhead desert village bunting & ropes tying the vertical towers together
  villageBunting(k, -26, 6.2, -94, -12, 5.2, -92);
  villageBunting(k, 14, 5.2, -92, 26, 6.2, -96);
  villageBunting(k, -22, 9.5, -114, 24, 9.5, -116);
  villageBunting(k, -16, 9.5, -134, 18, 9.5, -134);

  // Scattered tyre piles near Tier 1 & Tier 2 corners
  tyres(k, -33, 0, -86, 3, false);
  tyres(k, 34, 0, -88, 3, false);
  for (const [x, y, z, h] of [[-34, 0, -98, 6.4], [35, 0, -97.6, 5.6], [-35.4, T2, -120, 5.8], [35, T2, -119, 6.6], [12.4, 0, -84.6, 6]] as const) palm(k, x, z, h, Math.round(x + z), y);
  snag(k, -20, -142, 5, 81, T2);
  const at = wander(66);
  for (let i = 0; i < 70; i++) {
    const x = at(i * 1.7) * 37, up = i % 2 === 0, z = up ? -114 - at(i * 2.9 + 3) * 11 : -90 - at(i * 2.3) * 8;
    if (Math.abs(x) < 4) continue;
    if (i % 4) tuft(k, x, z, 0.35 + 0.3 * Math.abs(at(i)), i, up ? T2 : 0, 0.3); else boulder(k, x, z, 0.12 + 0.2 * Math.abs(at(i * 3)), i, { y: up ? T2 : 0, collide: false });
  }
  for (const [x, z, nx] of [[-38.4, -92, 1], [-38.4, -112, 1], [38.2, -90, -1], [38.2, -121, -1]] as const) bank(k, x, z, nx, 0, 5, 2.4, 0.9, z < -101 ? T2 : 0);

  // Two fires and two long banners at the cave mouth.
  for (const sx of [-5.2, 5.2]) {
    g.use('rust').tint(0.75).lathe([0.3, 0, 0.12, 0.2, 0.1, 0.9, 0.42, 1.2, 0.46, 1.36, 0.38, 1.34], sx, 0, -145.5, 12);
    g.tint(1).use('emissiveOrange').cyl(sx, 1.24, -145.5, sx, 1.3, -145.5, 0.34, 0.34, 9, false, true);
    k.collide(sx, 0.7, -145.5, 0.4, 0.7, 0.4, 'metal', false);
    k.light(sx, 2.2, -145.5, P.dawnAmber, 28, 16);
    put(g, 'plaster', sx * 1.5, 6.4, -146.7, 0, q => hanging(q, 0.9, 2.4, P.dyes[0]!, BONE, 7 + sx));
  }

  // Ramp work lamps at Tier 2 switchback heads (2 lights)
  k.light(-18.5, T2 + 2.2, -103, P.lanternWarm, 24, 15);
  k.light(19.5, T2 + 2.2, -103, P.lanternWarm, 24, 15);

  // Broad warm golden dawn skylight washes over the High Terraces amphitheater (2 lights -> total 12 in terraces.ts)
  k.light(0, 16, -96, P.dawnWarm, 56, 36);
  k.light(0, 18, -126, P.dawnWarm, 56, 38);
}
