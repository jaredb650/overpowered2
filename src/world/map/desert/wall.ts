/**
 * Surplus — The Wall (z = 62, x = -76 .. +76).
 *
 * The Section 2 broadside shooting-gallery centerpiece (Desert Raid 2.0):
 *   - 32 sturdy Tier-0 corrugated sheet-metal wall panel clusters (`hp: 265..290`, `materialClass: 'metal'`,
 *     `fractureGrid: [2, 2]`) so 40mm Mk 19 grenades visibly dent, warp, and chew jagged holes through
 *     the wall in 2-3 direct hits while stray small arms never pop panels instantly.
 *   - Alternating waist-high firing embrasures (`y = 4.55`, 0.95 m above the `y = 3.6` battlements) and
 *     widened 4.4 m elevated walkways (`z = 56.6..61.0`, `y = 3.6`) with forward firing balconies so
 *     human Saltblood defenders stand prominently visible to the player riding past on the Mk 19.
 *   - ZERO fuel drums on wall panels, side gates, or watchtowers! Only 3 isolated fuel drums sit far
 *     south of the wall on distant outer sandbag nests (`>= 32 m` apart) so barrels can NEVER chain-nuke the wall.
 *   - 6 Tier-0 timber-legged watchtowers at WALL_TOWERS (`materialClass: 'wood'`, `hp: 185`) whose legs
 *     splinter and bend under sustained fire before dramatically toppling the tower.
 *   - Solid Main Gate frame leaving x = -7..+7 wide open for runtime bulldozer gate setpiece.
 */
import type { StructuralClusterSpec, StructuralNodeSpec } from '../../destruction';
import { FACE, type Geo } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import { cable, tyres } from '../../kit/props';
import type { MapSpec } from '../spec';
import { decking, dye, type Dye, fuelDrum, hanging, part, planks, pole, put, sandbags, tin } from './craft';
import { DESERT_PALETTE } from './dunes';
import { DESERT_Z, MAIN_GATE, SIDE_GATES, WALL_TOWERS } from './plan';
import { bank } from './rock';

const WALL_Z = DESERT_Z.wallLine; // 62
const WALK_Y = 3.6; // Exact match with DESERT_LEVELS[4] = 3.6 so NavGraph samples every battlement cleanly!
const WALK_CENTER_Z = 59.0; // Widened 4.6 m walkway spans z = 56.7 .. 61.3 flush against brace posts (covers DESERT_Z.wallWalkway = 57.5!)
const WALK_WIDTH = 4.6;
const P = DESERT_PALETTE;
const LEG = { anchored: true, loadCapacity: 26_000 } as const;
const POLE: Dye = [0.62, 0.46, 0.32];

/** Lorry tyres stacked two deep and staked: what a wall is when the tin runs out. */
function tyreWall(g: Geo, w: number, h: number, t: number): void {
  const n = Math.max(2, Math.round(w / 0.55)), rows = Math.round(h / 0.17);
  for (let i = 0; i < n; i++) for (let j = 0; j < rows; j++) {
    const x = ((i + 0.5) / n) * 2 * w - w + (j % 2) * 0.06, y = ((j + 0.5) / rows) * 2 * h - h, r = Math.min(w / n, 0.56);
    const v = 0.16 + 0.07 * ((i * 7 + j * 3) % 4);
    g.tint(v, v * 0.9, v * 0.78).lathe([r * 0.55, -0.15, r * 0.95, -0.16, r, -0.06, r, 0.06, r * 0.95, 0.16, r * 0.55, 0.15], x, y, 0, 12, true);
  }
  for (const x of [-0.6, 0.55]) g.tint(...POLE).cyl(x * w, -h, t, x * w, h + 0.3, t, 0.06, 0.05, 6);
}

/** The side of a freight box, cut out and stood on end: deep ribs, a rail top and bottom, a door bar. */
function boxSide(g: Geo, w: number, h: number, t: number, c: Dye, seed: number): void {
  const n = Math.max(5, Math.round(w / 0.17)), step = (2 * w) / n;
  g.tint(c[0] * 0.55, c[1] * 0.5, c[2] * 0.48).box(0, 0, 0, w, h, t * 0.5);
  for (const s of [-1, 1]) {
    for (let i = 0; i < n; i += 2) {
      const v = 0.82 + 0.05 * ((i * 5 + seed) % 5);
      g.tint(c[0] * v, c[1] * v, c[2] * v).bevel(-w + (i + 1) * step, 0, s * t * 0.62, step * 0.62, h - 0.16, t * 0.34, 0.03);
    }
    for (const y of [-1, 1]) g.tint(c[0] * 0.62, c[1] * 0.55, c[2] * 0.5).bevel(0, y * (h - 0.09), s * t * 0.7, w, 0.09, t * 0.42, 0.02);
    g.tint(0.7, 0.62, 0.48).box(((seed % 5) - 2) * 0.18 * w, h * 0.24, s * t * 0.99, w * 0.26, 0.11, 0.004, s > 0 ? FACE.pz : FACE.nz);
  }
}

/**
 * Builds a single sturdy Tier-0 corrugated sheet-metal wall panel cluster (3.5–4 m wide, hp 265–290).
 * Alternating panels form waist-high firing embrasures (`top y = 4.55`, 0.95 m above the y = 3.6 walkway)
 * so human defenders on the battlements are clearly visible from the convoy road.
 */
function buildWallPanelCluster(
  idx: number,
  cx: number,
  width: number,
  withSandbags: boolean,
): StructuralClusterSpec {
  const hw = width / 2 - 0.05;
  const isEmbrasure = idx % 2 === 1;
  const lowerH = 2.6;
  const upperH = isEmbrasure ? 1.95 : 2.55; // Embrasure top = 4.55 (waist-high above 3.6); Merlon top = 5.15
  const colLower = dye(P.tins[(idx * 5 + 1) % 6]!), colUpper = dye(P.tins[(idx * 3 + 4) % 6]!);
  // Mostly tin. Every fifth is the side of a freight box, every seventh lorry tyres.
  const kind = idx % 7 === 3 ? 'tyres' : idx % 5 === 2 ? 'box' : 'tin';
  const nodes: StructuralNodeSpec[] = [
    part('panel_lower', 'wall', [cx, lowerH / 2, WALL_Z], [hw, lowerH / 2, 0.24], kind === 'tyres' ? 'bags' : 'tin', kind === 'tyres' ? [0.2, 0.18, 0.16] : colLower,
      { hp: 290, anchored: true, materialClass: 'metal', loadCapacity: 28_000, navBlock: true }, g =>
        kind === 'tyres' ? tyreWall(g, hw, lowerH / 2, 0.3) : kind === 'box' ? boxSide(g, hw, lowerH / 2, 0.2, colLower, idx) : tin(g, hw, lowerH / 2, 0.24, colLower, idx)),
    part('panel_upper', 'wall', [cx, lowerH + upperH / 2, WALL_Z], [hw - 0.04, upperH / 2, 0.16], idx % 4 === 1 ? 'timber' : 'tin', idx % 4 === 1 ? P.wood : colUpper,
      { hp: 265, materialClass: 'metal', supportRole: 'infill' }, g => idx % 4 === 1 ? planks(g, hw - 0.04, upperH / 2, 0.14, P.wood, idx) : tin(g, hw - 0.04, upperH / 2, 0.16, colUpper, idx + 50)),
    part('brace_post', 'column', [cx + (idx % 2 === 0 ? -hw * 0.65 : hw * 0.65), 1.9, WALL_Z - 0.48], [0.17, 1.9, 0.17], 'timber', P.woodDark,
      { ...LEG, hp: 175 }, g => pole(g, 0.15, 1.9, POLE, idx)),
  ];
  const links: [string, string][] = [['panel_lower', 'panel_upper'], ['brace_post', 'panel_upper']];
  if (idx % 3 !== 1) {
    // Sharpened stakes leaning out over the road.
    nodes.push(part('stakes', 'wall', [cx, lowerH + upperH + 0.22, WALL_Z + 0.16], [hw * 0.9, 0.42, 0.12], 'timber', P.woodDark, { hp: 45, supportRole: 'infill' }, g => {
      for (let i = 0; i < 5; i++) {
        const x = (i / 4 - 0.5) * 1.7 * hw, l = 0.7 + 0.2 * ((i * 3 + idx) % 3);
        g.tint(...POLE).cyl(x, -0.5, -0.1, x + 0.05 * (i % 3), l - 0.35, 0.34, 0.055, 0.012, 6);
      }
    }));
    links.push(['panel_upper', 'stakes']);
  }
  if (withSandbags) {
    nodes.push(part('base_sandbags', 'wall', [cx, 0.55, WALL_Z + 0.85], [hw * 0.72, 0.55, 0.42], 'bags', [0.6, 0.47, 0.3],
      { hp: 160, anchored: true, supportRole: 'infill', navBlock: true }, g => sandbags(g, hw * 0.72, 0.55, 0.42)));
  }

  return {
    id: `wall.panel.${idx}`,
    tag: `wall.panel.${idx}`,
    kind: 'scrapWall',
    fracture: 'irregular',
    label: 'SCRAP PERIMETER PANEL',
    value: 28_000,
    nodes,
    links,
    collapseThreshold: 0.45,
  };
}

/** Builds a sturdy Tier-0 destructible scrap barricade spanning an 8 m side gate (no explosive barrels!). */
function buildSideGateBarricadeCluster(side: 'west' | 'east', gx: number): StructuralClusterSpec {
  const leaf = (id: string, x: number, c: Dye, seed: number) => part(id, 'wall', [x, 1.95, WALL_Z], [1.8, 1.95, 0.24], 'tin', c, { hp: 260, anchored: true, navBlock: true }, g => {
    tin(g, 1.8, 1.95, 0.12, c, seed);
    for (const s of [-1, 1]) {
      g.tint(0.32, 0.25, 0.2);
      for (const y of [-1.7, 0, 1.7]) g.bevel(0, y, s * 0.15, 1.8, 0.09, 0.06, 0.02);
      for (const x of [-1.7, 1.7]) g.bevel(x, 0, s * 0.15, 0.1, 1.95, 0.06, 0.02);
      g.push(0, 0, s * 0.17, 0, 0.8);
      g.bevel(0, 0, 0, 2.3, 0.07, 0.04, 0.02);
      g.pop();
    }
  });
  const nodes: StructuralNodeSpec[] = [
    leaf('gate_leaf_l', gx - 1.9, dye(P.tins[4]!), 3), leaf('gate_leaf_r', gx + 1.9, dye(P.tins[2]!), 4),
    part('gate_crossbar', 'wall', [gx, 4.05, WALL_Z], [3.7, 0.28, 0.24], 'rust', [0.5, 0.4, 0.34], { hp: 210, supportRole: 'infill' }),
    part('banner', 'wall', [gx, 2.9, WALL_Z + 0.42], [1.3, 0.9, 0.05], 'cloth', P.dyes[0]!, { supportRole: 'infill' }, g => hanging(g, 1.3, 0.9, P.dyes[0]!, P.dyes[3]!, side === 'west' ? 5 : 6)),
  ];

  return {
    id: `wall.sidegate.${side}`,
    tag: `wall.sidegate.${side}`,
    kind: 'sideGateBarricade',
    label: side === 'west' ? 'WEST SIDE GATE BARRICADE' : 'EAST SIDE GATE BARRICADE',
    value: 45_000,
    nodes,
    links: [
      ['gate_leaf_l', 'gate_crossbar'],
      ['gate_leaf_r', 'gate_crossbar'],
      ['gate_crossbar', 'banner'],
    ],
    fracture: 'irregular',
    collapseThreshold: 0.45,
  };
}

/**
 * Builds one of the 6 Tier-0 timber-legged Watchtowers at WALL_TOWERS.
 * Connected to the 4-pass zero-floating structural solver: breaking 2 adjacent legs or 3 legs
 * immediately tips and collapses the entire lookout deck and canopy!
 */
function buildWallWatchtowerCluster(id: string, x: number, z: number, height: number, yaw: number): StructuralClusterSpec {
  const W = 1.95, D = 1.8, legH = height, seed = Math.round(Math.abs(x)), roofC = dye(P.tins[seed % 6]!), sideC = dye(P.tins[(seed + 3) % 6]!);
  const nodes: StructuralNodeSpec[] = [
    ...([['sw', -1, 1], ['se', 1, 1], ['nw', -1, -1], ['ne', 1, -1]] as const).map(([n, sx, sz]) =>
      part('leg_' + n, 'column', [x + sx * W, legH / 2, z + sz * D], [0.22, legH / 2, 0.22], 'timber', P.woodDark, { ...LEG, hp: 185, yaw }, g => pole(g, 0.2, legH / 2, POLE, seed + sx + sz * 2))),
    part('deck', 'slab', [x, legH + 0.16, z], [W + 0.55, 0.16, D + 0.5], 'timber', P.wood, { hp: 210, yaw, impactRadius: 8.5 }, g => decking(g, W + 0.55, 0.16, D + 0.5, P.wood, seed)),
    part('parapet_front', 'wall', [x, legH + 0.75, z + D + 0.22], [W + 0.45, 0.43, 0.2], 'tin', sideC, { hp: 180, yaw, supportRole: 'infill' }, g => tin(g, W + 0.45, 0.43, 0.14, sideC, seed)),
    ...([['w', -1], ['e', 1]] as const).map(([n, s]) =>
      part('parapet_' + n, 'wall', [x + s * (W + 0.22), legH + 0.72, z], [0.16, 0.4, D + 0.1], 'timber', P.wood, { hp: 165, yaw, supportRole: 'infill' }, g => {
        g.push(0, 0, 0, Math.PI / 2);
        planks(g, D + 0.1, 0.4, 0.13, P.wood, seed + s);
        g.pop();
      })),
    ...([[-1, 1], [1, 1], [-1, -1], [1, -1]] as const).map(([sx, sz], i) =>
      part('mast_' + i, 'column', [x + sx * W, legH + 1.5, z + sz * D], [0.09, 1.18, 0.09], 'timber', P.woodDark, { hp: 70, yaw, loadCapacity: 9000 }, g => pole(g, 0.08, 1.18, POLE, i))),
    part('canopy', 'roof', [x, legH + 2.78, z], [W + 0.65, 0.1, D + 0.6], 'tin', roofC, { hp: 185, yaw, impactRadius: 7.5 }, g => {
      g.push(0, 0, 0, 0, 0, -Math.PI / 2);
      tin(g, W + 0.65, D + 0.6, 0.1, roofC, seed + 7);
      g.pop();
    }),
    part('banner', 'wall', [x, legH - 1.0, z + D + 0.34], [0.75, 1.15, 0.05], 'cloth', P.dyes[0]!, { supportRole: 'infill', yaw }, g => hanging(g, 0.75, 1.15, P.dyes[seed % 2 ? 0 : 1]!, P.dyes[3]!, seed)),
  ];
  const links: [string, string][] = [
    ['leg_sw', 'deck'], ['leg_se', 'deck'], ['leg_nw', 'deck'], ['leg_ne', 'deck'], ['deck', 'parapet_front'], ['deck', 'parapet_w'], ['deck', 'parapet_e'], ['deck', 'banner'],
    ...[0, 1, 2, 3].flatMap(i => [['deck', 'mast_' + i], ['mast_' + i, 'canopy']] as [string, string][]),
  ];

  return {
    id,
    tag: id,
    kind: 'watchtower',
    fracture: 'irregular',
    label: 'SALTBLOOD WATCHTOWER',
    value: 90_000,
    nodes,
    links,
    collapseThreshold: 0.4,
  };
}

/** Builds a low Tier-0 outer sandbag machine-gun nest well forward of the wall (isolated optional drum). */
function buildOuterSandbagNestCluster(idx: number, x: number, z: number, withDrum: boolean): StructuralClusterSpec {
  const row = (id: string, px: number, py: number, pz: number, w: number, h: number, d: number) =>
    part(id, 'wall', [px, py, pz], [w, h, d], 'bags', [0.6, 0.47, 0.3], { hp: 145, anchored: true, supportRole: 'infill', navBlock: true }, g => sandbags(g, w, h, d));
  const nodes: StructuralNodeSpec[] = [
    row('bags_front', x, 0.62, z + 0.9, 2.1, 0.62, 0.42), row('bags_w', x - 2, 0.55, z, 0.38, 0.55, 1), row('bags_e', x + 2, 0.55, z, 0.38, 0.55, 1),
  ];
  if (withDrum) {
    nodes.push(part('nest_drum', 'hazard', [x + 1.1, 0.55, z + 0.15], [0.4, 0.55, 0.4], 'tin', [0.6, 0.06, 0.03],
      { hp: 40, anchored: true, hazardRadius: 6, hazardDamage: 180, fuelSpill: 2, supportRole: 'infill' }, g => fuelDrum(g, 0.38, 1.1)));
  }

  return {
    id: `wall.sandbag.${idx}`,
    tag: `wall.sandbag.${idx}`,
    kind: 'sandbagNest',
    fracture: 'irregular',
    label: 'WALL SANDBAG NEST',
    value: 32_000,
    nodes,
    collapseThreshold: 0.5,
  };
}

/** A long crimson banner off a crooked pole. */
function wallBanner(k: Kit, x: number, z: number, i: number): void {
  put(k.geo, 'sand', x, 3.1, z, i, g => pole(g, 0.09, 3.1, [0.5, 0.37, 0.26], i));
  k.beam(x - 0.95, 5.7, z + 0.12, x + 0.95, 5.55, z + 0.12, 0.045, 0.045, 'sand');
  put(k.geo, 'plaster', x, 4.15, z + 0.2, 0, g => hanging(g, 0.78, 1.45, P.dyes[i % 3 === 2 ? 1 : 0]!, P.dyes[3]!, i));
}

/** The Main Gate's two piers: drums of old concrete cased in plate, chained, spiked and lit, with a gantry over the road (the gap stays open). */
function buildMainGateFrame(k: Kit, spec: MapSpec): void {
  const g = k.geo, halfGap = MAIN_GATE.width / 2; // 7.0 m
  for (const side of [-1, 1] as const) {
    const px = side * (halfGap + 1.35);
    k.block('dryConcrete', px - 1.25, 0, WALL_Z - 1.4, px + 1.25, 7.6, WALL_Z + 1.4, 0.16);
    // Plates of different sizes, bolted over each other.
    for (const [y, h, w, off] of [[1.1, 1.05, 1.32, 0.02], [3.0, 0.9, 1.2, 0.07], [4.7, 0.95, 1.35, 0.03], [6.5, 0.85, 1.22, 0.08]] as const) {
      for (const face of [1, -1]) {
        g.use('rust').tint(0.9 - off * 3, 0.78, 0.68).bevel(px + off * side * 2, y, WALL_Z + face * (1.46 + off), w, h, 0.05, 0.02);
        g.use('steelDark').tint(0.6);
        for (const bx of [-1, 1]) for (const by of [-1, 1]) g.cyl(px + bx * (w - 0.16), y + by * (h - 0.16), WALL_Z + face * (1.5 + off), px + bx * (w - 0.16), y + by * (h - 0.16), WALL_Z + face * (1.56 + off), 0.05, 0.05, 6);
      }
    }
    g.use('hazard').tint(0.85).box(px, 0.5, WALL_Z + 1.56, 1.2, 0.24, 0.02, FACE.pz);
    g.use('rust').tint(0.75, 0.62, 0.55).bevel(px, 7.9, WALL_Z, 1.5, 0.32, 1.65, 0.1);
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      g.cyl(px + Math.cos(a) * 1.1, 8.1, WALL_Z + Math.sin(a) * 1.2, px + Math.cos(a) * 1.9, 9.3 + 0.3 * (i % 2), WALL_Z + Math.sin(a) * 2.05, 0.09, 0.012, 6);
    }
    put(g, 'plaster', px, 4.5, WALL_Z + 1.72, 0, q => hanging(q, 0.95, 2.3, P.dyes[0]!, P.dyes[3]!, side + 9));
    g.use('steelDark').tint(1).bevel(px, 7.35, WALL_Z + 1.62, 0.7, 0.24, 0.12, 0.03);
    g.use('emissiveOrange').box(px, 7.35, WALL_Z + 1.75, 0.56, 0.15, 0.02, FACE.pz);
    k.light(px, 7.2, WALL_Z + 4.5, P.dawnAmber, 34, 20);
    bank(k, px, WALL_Z + 1.4, 0, 1, 2.6, 1.7, 0.7);
    spec.plan?.blocks.push({ x0: px - 1.3, z0: WALL_Z - 1.4, x1: px + 1.3, z1: WALL_Z + 1.4 });
  }
  k.truss(-halfGap - 1.2, 8.8, WALL_Z, halfGap + 1.2, 8.8, WALL_Z, 1.1, 1.4, 'rust', 0.12);
  // The Salt King's mark: a white crystal on crimson, cut from bonnets.
  g.use('paintRed').tint(0.9, 0.4, 0.3).bevel(0, 8.8, WALL_Z + 0.82, 4.6, 0.72, 0.07, 0.03);
  g.use('plaster').tint(0.92, 0.88, 0.78);
  for (const s of [1, -1]) { g.tri(-0.55, 8.8, WALL_Z + 0.9, 0.55 * s, 8.8, WALL_Z + 0.9, 0, 8.8 + 0.95 * s, WALL_Z + 0.9); }
  for (const x of [-3.2, -2, 2, 3.2]) g.bevel(x, 8.8, WALL_Z + 0.9, 0.36, 0.09, 0.02, 0.01);
  for (const x of [-5.4, 5.4]) k.beam(x, 8.2, WALL_Z + 0.5, x * 0.86, 6.7, WALL_Z + 0.5, 0.03, 0.03, 'steelDark');
  g.tint(1);
}

/**
 * Widened elevated battlements behind the wall (`y = 3.6`, exact match with DESERT_LEVELS) with
 * forward firing balconies hugging the waist-high wall embrasures (`z = 56.6 .. 61.0`) and wide stairs into the Warren.
 */
function buildWallWalkways(k: Kit, spec: MapSpec): void {
  const spans: readonly [number, number, readonly number[]][] = [
    [-74, -63, [-70]],
    [-53, -10, [-48, -24]],
    [10, 53, [24, 48]],
    [63, 74, [70]],
  ];

  for (const [x0, x1, stairXs] of spans) {
    // Widened 4.4 m battlement walkway at exact WALK_Y = 3.6 (spans z = 56.6 .. 61.0)
    k.catwalk(x0, WALK_CENTER_Z, x1, WALK_CENTER_Z, WALK_Y, WALK_WIDTH, 'right', false);
    for (let x = x0 + 2; x < x1; x += 4) put(k.geo, 'plywood', x, WALK_Y - 0.02, WALK_CENTER_Z, 0, g => decking(g, Math.min(2, x1 - x), 0.035, WALK_WIDTH / 2 - 0.1, P.wood, Math.round(x)));

    // Visual steel trestle legs down to ground (collider only at span ends to stay lean on collider budget)
    const count = Math.max(2, Math.round((x1 - x0) / 14));
    for (let i = 0; i <= count; i++) {
      const lx = x0 + ((x1 - x0) * i) / count;
      k.geo.use('rust').cyl(lx, 0, WALK_CENTER_Z - 1.9, lx, WALK_Y - 0.15, WALK_CENTER_Z - 1.9, 0.14, 0.12, 6, false, false);
      k.geo.use('rust').cyl(lx, 0, WALK_CENTER_Z + 1.9, lx, WALK_Y - 0.15, WALK_CENTER_Z + 1.9, 0.14, 0.12, 6, false, false);
      if (i === 0 || i === count) {
        k.collide(lx, WALK_Y / 2, WALK_CENTER_Z - 1.9, 0.18, WALK_Y / 2, 0.18, 'metal', false);
      }
    }
    spec.plan?.decks.push({
      x0,
      z0: WALK_CENTER_Z - WALK_WIDTH / 2,
      x1,
      z1: WALK_CENTER_Z + WALK_WIDTH / 2,
    });

    // Walkable steel stairs descending north into the Warren (z = 56.6 -> 50.0, run = 6.6 m, rise = 3.6 m, ny = 0.878)
    for (const sx of stairXs) {
      k.stairs(sx, WALK_CENTER_Z - WALK_WIDTH / 2 - 6.6, 0, sx, WALK_CENTER_Z - WALK_WIDTH / 2, WALK_Y, 2.2, 'steel', true);
    }
  }
}

/** Solid flank perimeter walls running north from the Wall ends (x = ±76, z = 62 -> -56) sealing the town edges. */
function buildTownFlankWalls(k: Kit, spec: MapSpec): void {
  for (const side of [-1, 1] as const) {
    const fx = side * 76;
    k.wall(fx, WALL_Z, fx, DESERT_Z.pumpNorthGate, 0, 6.5, { mat: 'rust', backing: 'dryConcrete', thick: 1.4, bay: 5.5, lift: 2.2, pilasters: true, back: true, plinth: false });
    for (let z = DESERT_Z.pumpNorthGate + 6; z < WALL_Z - 4; z += 11) {
      bank(k, fx - side * 0.8, z + (z % 3), -side, 0, 4.4, 2.2, 0.8);
      put(k.geo, 'plaster', fx - side * 0.98, 4.4, z + 5, side * -Math.PI / 2, g => hanging(g, 0.8, 1.2, P.dyes[Math.abs(Math.round(z)) % 3]!, P.dyes[3]!, Math.round(z)));
    }
    spec.plan?.walls.push({ ax: fx, az: WALL_Z, bx: fx, bz: DESERT_Z.pumpNorthGate, half: 0.7 });
  }
}

export function authorDesertWall(k: Kit, spec: MapSpec): void {
  // 1. Main Gate heavy frame & overhead gantry (2 baked lights)
  buildMainGateFrame(k, spec);

  // 2. 32 Sturdy Tier-0 Destructible Corrugated Wall Panel Clusters (ZERO barrels attached!)
  const sections: readonly [number, number, number][] = [
    [-76, -62, 4],
    [-54, -9.8, 12],
    [9.8, 54, 12],
    [62, 76, 4],
  ];

  let panelIdx = 0;
  for (const [x0, x1, count] of sections) {
    const step = (x1 - x0) / count;
    for (let i = 0; i < count; i++) {
      const cx = x0 + (i + 0.5) * step;
      const withSandbags = panelIdx % 4 === 2;
      spec.cluster(buildWallPanelCluster(panelIdx, cx, step, withSandbags));
      panelIdx++;
    }
    spec.plan?.walls.push({ ax: x0, az: WALL_Z, bx: x1, bz: WALL_Z, half: 0.45 });
  }

  // 3. 2 Tier-0 Side Gate Destructible Scrap Barricades (x = -58, +58)
  for (const sg of SIDE_GATES) {
    spec.cluster(buildSideGateBarricadeCluster(sg.id, sg.x));
    spec.plan?.gates.push({ x: sg.x, z: sg.z, yaw: 0, w: 8, bay: true });
    for (const s of [-4.2, 4.2]) {
      k.geo.use('steelDark').cyl(sg.x + s, 0, WALL_Z, sg.x + s, 5.2, WALL_Z, 0.24, 0.22, 6, false, true);
      k.collide(sg.x + s, 2.6, WALL_Z, 0.26, 2.6, 0.26, 'metal', false);
    }
  }
  spec.plan?.gates.push({ x: MAIN_GATE.x, z: MAIN_GATE.z, yaw: 0, w: MAIN_GATE.width, bay: true });

  // 4. All 6 Tier-0 Timber-Legged Watchtowers at WALL_TOWERS (4 amber silhouette lights on key towers -> total 6 lights in wall.ts)
  for (let i = 0; i < WALL_TOWERS.length; i++) {
    const tw = WALL_TOWERS[i]!;
    spec.cluster(buildWallWatchtowerCluster(tw.id, tw.x, tw.z, tw.height, tw.yaw));
    spec.plan?.blocks.push({ x0: tw.x - 2.2, z0: tw.z - 2.0, x1: tw.x + 2.2, z1: tw.z + 2.0 });
    if (i === 0 || i === 2 || i === 3 || i === 5) {
      k.light(tw.x, tw.height + 2.2, tw.z + 3.2, DESERT_PALETTE.dawnAmber, 40, 24);
    }
  }

  // 5. Widened elevated battlements behind the wall (y = 3.6) + Warren access stairs
  buildWallWalkways(k, spec);

  // 6. Outer wall Tier-0 sandbag nests (only 3 widely-spaced isolated drums >= 32 m apart, 4.6 m south of wall!)
  const nestSpecs: readonly [number, boolean][] = [
    [-50, true],
    [-26, false],
    [26, true],
    [66, true],
  ];
  for (let i = 0; i < nestSpecs.length; i++) {
    const [nx, withDrum] = nestSpecs[i]!;
    spec.cluster(buildOuterSandbagNestCluster(i, nx, WALL_Z + 4.4, withDrum));
  }

  for (const [i, bx] of [-72, -50, -31, -22, 22, 31, 50, 72].entries()) {
    wallBanner(k, bx, WALL_Z + 0.6, i);
    bank(k, bx + 3, WALL_Z + 0.3, 0, 1, 4 + (i % 3), 2.2, 0.75);
  }

  for (const [tx, tz, n] of [
    [-64, WALL_Z + 1.8, 3],
    [-38, WALL_Z + 1.9, 4],
    [-12, WALL_Z + 2.0, 3],
    [12, WALL_Z + 2.0, 3],
    [38, WALL_Z + 1.9, 4],
    [64, WALL_Z + 1.8, 3],
  ] as const) {
    tyres(k, tx, 0, tz, n, false);
  }

  // Overhead power cables linking watchtowers along the wall crest
  for (let i = 0; i + 1 < WALL_TOWERS.length; i++) {
    const a = WALL_TOWERS[i]!;
    const b = WALL_TOWERS[i + 1]!;
    if (a.x < 0 && b.x > 0) continue;
    cable(k, a.x, a.height + 2.0, a.z, b.x, b.height + 2.0, b.z, 1.4, 0.04);
  }

  // 7. Solid perimeter flank walls closing west & east sides of Surplus
  buildTownFlankWalls(k, spec);
}
