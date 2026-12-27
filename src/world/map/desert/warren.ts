/**
 * Surplus — The Warren (z = +50 -> -12, x = -58 .. +58).
 *
 * Cut-your-own-way destructible shantytown (Desert Raid 2.0):
 *   - 20 distinct Tier-0 destructible shacks (14 single-storey h = 3.6 m + 6 two-storey h = 7.2 m,
 *     aligned exactly with DESERT_LEVELS!). Timber posts/beams/roofs carry `materialClass: 'wood'`
 *     (`hp: 125..155`) and corrugated sheet siding carries `materialClass: 'metal'` + `fractureGrid: [2, 2]`
 *     (`hp: 155..185`) so shooting/blasting shacks bends wood, punches jagged holes in walls, and collapses roofs!
 *   - 4 Tier-0 elevated rooftop catwalks bridging alleys at y = 3.6, overhead sagging washing lines,
 *     power cables, dyed bunting, Tier-0 street sandbag/crate barricades & only 5 well-spaced tactical
 *     fuel drums across the whole shantytown so stray blasts never pre-clear the Warren.
 *   - 3 solid weathered concrete cistern / sandstone rock landmarks so navigation never gets lost.
 *   - Elevated Optional Minigun Nest at exact WARREN_MINIGUN.pos ([-14, 3.6, 22]) with wide street
 *     stairs, Tier-0 destructible front sandbag cover + sunshade, and mounted M134 emplacement.
 */
import type { StructuralClusterSpec, StructuralNodeSpec } from '../../destruction';
import { FACE, type Geo } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import { cable, tank, tyres } from '../../kit/props';
import { buildWarHouseCluster } from '../endlessWar/buildings';
import type { MapSpec } from '../spec';
import { cloth, crate, decking, dye, type Dye, fuelDrum, hanging, mud, part, planks, pole, put, sandbags, tin } from './craft';
import { DESERT_PALETTE } from './dunes';
import { palm, tuft } from './flora';
import { WARREN_MINIGUN } from './plan';
import { bank, boulder, wander } from './rock';

const P = DESERT_PALETTE;
const POLE: Dye = [0.62, 0.46, 0.32];
const BONE = P.dyes[3]!;
const SINGLE_H = 3.6; // Exact match with DESERT_LEVELS[4] = 3.6
const DOUBLE_H = 7.2; // Exact match with DESERT_LEVELS[5] = 7.2

interface ShackSpec {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly w: number;
  readonly d: number;
  readonly stories: 1 | 2;
  readonly yaw: number;
  readonly color: number;
  readonly hasHazard: boolean;
  readonly hasAwning: boolean;
  readonly walkableRoof?: boolean;
}

/**
 * 20 distinct Tier-0 shacks across West, Center-Flank, and East avenues.
 * Only 2 widely spaced shacks carry an internal fuel drum (plus 3 isolated street drums = 5 total in Warren!).
 */
const WARREN_SHACKS: readonly ShackSpec[] = [
  // West Avenue (x = -52 .. -22)
  { id: 'warren.shack.0', x: -46, z: 44, w: 6.4, d: 5.0, stories: 1, yaw: 0, color: 0xc97b4b, hasHazard: false, hasAwning: true },
  { id: 'warren.shack.1', x: -30, z: 44, w: 6.2, d: 4.8, stories: 2, yaw: 0.08, color: 0xb58d52, hasHazard: false, hasAwning: true },
  { id: 'warren.shack.2', x: -48, z: 30, w: 6.0, d: 5.2, stories: 1, yaw: Math.PI / 2, color: 0x6e8c82, hasHazard: true, hasAwning: false },
  { id: 'warren.shack.3', x: -46, z: 16, w: 6.6, d: 5.0, stories: 2, yaw: 0, color: 0x9b5a3c, hasHazard: false, hasAwning: true },
  { id: 'warren.shack.4', x: -30, z: 14, w: 5.8, d: 4.8, stories: 1, yaw: -0.06, color: 0xc4a472, hasHazard: false, hasAwning: true, walkableRoof: true },
  { id: 'warren.shack.5', x: -44, z: 2, w: 6.4, d: 5.0, stories: 1, yaw: 0.05, color: 0xa84836, hasHazard: false, hasAwning: false },
  { id: 'warren.shack.6', x: -42, z: -8, w: 6.2, d: 4.6, stories: 2, yaw: Math.PI, color: 0x7c7668, hasHazard: false, hasAwning: true },

  // Center-West Flank (x = -18 .. -8)
  { id: 'warren.shack.7', x: -16, z: 42, w: 5.8, d: 4.6, stories: 1, yaw: Math.PI / 2, color: 0xb58d52, hasHazard: false, hasAwning: true, walkableRoof: true },
  { id: 'warren.shack.8', x: -14, z: 8, w: 5.8, d: 4.8, stories: 1, yaw: Math.PI / 2, color: 0xc97b4b, hasHazard: false, hasAwning: true, walkableRoof: true },
  { id: 'warren.shack.9', x: -4, z: -4, w: 5.6, d: 4.6, stories: 1, yaw: 0, color: 0x8e6b46, hasHazard: false, hasAwning: false },

  // Center-East Flank (x = +12 .. +26)
  { id: 'warren.shack.10', x: 16, z: 42, w: 6.2, d: 4.8, stories: 1, yaw: -Math.PI / 2, color: 0x6e8c82, hasHazard: false, hasAwning: true },
  { id: 'warren.shack.11', x: 16, z: 28, w: 6.0, d: 5.0, stories: 2, yaw: -Math.PI / 2, color: 0xc97b4b, hasHazard: false, hasAwning: true },
  { id: 'warren.shack.12', x: 22, z: 4, w: 5.8, d: 4.6, stories: 1, yaw: 0, color: 0xa84836, hasHazard: false, hasAwning: true },
  { id: 'warren.shack.13', x: 24, z: -7, w: 6.0, d: 4.6, stories: 1, yaw: Math.PI, color: 0xc4a472, hasHazard: false, hasAwning: false },

  // East Avenue (x = +30 .. +52)
  { id: 'warren.shack.14', x: 32, z: 44, w: 6.4, d: 4.8, stories: 1, yaw: 0, color: 0x9b5a3c, hasHazard: false, hasAwning: true },
  { id: 'warren.shack.15', x: 48, z: 42, w: 6.2, d: 5.0, stories: 2, yaw: -0.08, color: 0x7c7668, hasHazard: false, hasAwning: true },
  { id: 'warren.shack.16', x: 34, z: 32, w: 6.0, d: 4.8, stories: 1, yaw: 0.04, color: 0xb58d52, hasHazard: false, hasAwning: false, walkableRoof: true },
  { id: 'warren.shack.17', x: 48, z: 26, w: 6.4, d: 5.0, stories: 1, yaw: -Math.PI / 2, color: 0x6e8c82, hasHazard: false, hasAwning: true },
  { id: 'warren.shack.18', x: 48, z: 10, w: 6.2, d: 5.2, stories: 2, yaw: 0, color: 0xc97b4b, hasHazard: true, hasAwning: true },
  { id: 'warren.shack.19', x: 44, z: -5, w: 6.4, d: 4.8, stories: 1, yaw: Math.PI, color: 0x8e6b46, hasHazard: false, hasAwning: true },

  // The rest of the town, filling the blocks between the streets.
  { id: 'warren.shack.20', x: -60.5, z: 46, w: 6.6, d: 5.2, stories: 2, yaw: 0.1, color: 0, hasHazard: false, hasAwning: true },
  { id: 'warren.shack.21', x: -38, z: 22.6, w: 5.8, d: 4.8, stories: 1, yaw: 0, color: 0, hasHazard: false, hasAwning: true },
  { id: 'warren.shack.22', x: -59, z: 6, w: 6.2, d: 5.0, stories: 1, yaw: Math.PI / 2, color: 0, hasHazard: false, hasAwning: true },
  { id: 'warren.shack.23', x: -57, z: -7.5, w: 6.6, d: 5.0, stories: 2, yaw: Math.PI, color: 0, hasHazard: false, hasAwning: false },
  { id: 'warren.shack.24', x: -34, z: -10.6, w: 5.4, d: 4.2, stories: 1, yaw: Math.PI, color: 0, hasHazard: false, hasAwning: false },
  { id: 'warren.shack.25', x: -16.5, z: -10, w: 5.4, d: 4.4, stories: 2, yaw: 0, color: 0, hasHazard: false, hasAwning: true },
  { id: 'warren.shack.26', x: 12.6, z: -8.6, w: 5.4, d: 4.4, stories: 2, yaw: 0, color: 0, hasHazard: false, hasAwning: true },
  { id: 'warren.shack.27', x: 34.5, z: -9, w: 5.8, d: 4.6, stories: 1, yaw: Math.PI, color: 0, hasHazard: false, hasAwning: true },
  { id: 'warren.shack.28', x: 60, z: 14, w: 6.0, d: 5.0, stories: 2, yaw: -Math.PI / 2, color: 0, hasHazard: false, hasAwning: true },
  { id: 'warren.shack.29', x: 60, z: -2, w: 6.2, d: 5.0, stories: 1, yaw: -Math.PI / 2, color: 0, hasHazard: false, hasAwning: true },
  { id: 'warren.shack.30', x: 61.5, z: 48.5, w: 6.2, d: 4.8, stories: 1, yaw: 0, color: 0, hasHazard: false, hasAwning: false },
  { id: 'warren.shack.31', x: 26, z: 14, w: 5.2, d: 4.6, stories: 1, yaw: 0.06, color: 0, hasHazard: false, hasAwning: false },
];

/** Yard walls: [x, z, yaw, half length, height]. Mud, chest to head high, one blast wide. They turn the gaps between homes into alleys. */
const YARD_WALLS: readonly (readonly [number, number, number, number, number])[] = [
  [-38.2, 47.2, 0, 3.6, 2.2], [-53.6, 42.4, 1.62, 2.8, 2.0], [-23.4, 47.4, 0.05, 2.5, 2.1], [-41.6, 38.4, 0.08, 2.2, 1.5], [-53, 24.4, 0, 1.9, 2.1], [-41.4, 27.4, 1.57, 1.7, 2.0],
  [-52.4, 11.4, 0.04, 2.6, 2.1], [-37.6, 13.2, 1.57, 2.4, 2.2], [-37.8, 4.4, 1.5, 2.2, 1.4], [-50.4, -3.4, 1.57, 2.6, 2.1], [-34.4, -5.2, 0.02, 2.8, 2.0], [-21.4, -7.4, 1.57, 2.2, 1.5],
  [-10.2, 47.6, 1.57, 2.4, 1.4], [23.8, 47, 0, 3.0, 2.1], [40.2, 46.4, 0.04, 2.8, 2.2], [54.6, 46.6, 0, 2.2, 1.5], [41.4, 38.6, 1.57, 2.6, 2.0], [41.2, 23.4, 0.05, 2.0, 2.1], [54.2, 19.4, 0, 2.2, 2.0],
  [24.4, 33.4, 0.1, 1.7, 1.4], [54, 4.6, 0, 2.4, 2.1], [52.8, -9.6, 1.57, 2.4, 1.5], [18.4, -4, 1.57, 1.9, 2.0], [29.2, -4.6, 1.57, 2.2, 1.4], [40, 9.2, 0.03, 2.4, 1.5],
];

/** These stand clear of the way out, so they can be mud brick: a bullet chips it, a blast or a big gun opens it. The rest are tin and timber. */
const MUD_HOUSES = new Set([0, 1, 3, 6, 7, 10, 11, 14, 15, 17, 20, 21, 23, 25, 26, 28, 30, 31]);

/** A flat of the same mud with a doorway or a window cut in it is three parts: two cheeks and a head. */
type Draw = (g: Geo) => void;

/**
 * One home of the Warren, a storey (3.6 m) or two (7.2 m). Tin and timber, or mud brick on a stone foot. Four corner posts and the walls
 * carry the roof; every wall breaks round the hit, and a home that has lost its corners comes down on whoever is in it.
 */
function buildWarrenShackCluster(s: ShackSpec): StructuralClusterSpec {
  const n = Number(s.id.slice(s.id.lastIndexOf('.') + 1)), brick = MUD_HOUSES.has(n);
  const c = Math.cos(s.yaw), sn = Math.sin(s.yaw);
  const pt = (lx: number, ly: number, lz: number): [number, number, number] => [s.x + lx * c + lz * sn, ly, s.z - lx * sn + lz * c];
  const hw = s.w / 2, hd = s.d / 2, roofHalfY = 0.14, wallH = SINGLE_H - roofHalfY * 2; // roof top at exactly 3.6 m
  const wash = dye(P.washes[(n * 5 + 2) % 6]!), paint = dye(P.tins[(n * 3 + 1) % 6]!), paint2 = dye(P.tins[(n * 3 + 3) % 6]!);
  const t = brick ? 0.2 : 0.12, stuff = brick ? 'mud' as const : 'tin' as const, yaw = s.yaw;
  const wallHp = brick ? 210 : 165;
  // Mud runs round the corners and hides its posts. Tin stops at them.
  const lap = brick ? -0.18 : 0.26, cheek = brick ? 0.63 : 0.595, cheekW = brick ? 0.39 : 0.355;
  const skinOf = (w: number, h: number, seed: number, dyeing = paint): Draw => brick ? g => mud(g, w, h, t, wash, seed) : g => tin(g, w, h, t, dyeing, seed);
  // A side wall is drawn along its own length and turned.
  const turned = (draw: Draw): Draw => g => { g.push(0, 0, 0, Math.PI / 2); draw(g); g.pop(); };
  const wall = (id: string, x: number, y: number, z: number, w: number, h: number, seed: number, opts: Partial<StructuralNodeSpec> = {}, dyeing = paint) =>
    part(id, 'wall', pt(x, y, z), [w, h, t], stuff, brick ? wash : dyeing, { hp: wallHp, anchored: true, yaw, navBlock: true, ...opts }, skinOf(w, h, seed, dyeing));
  const side = (id: string, x: number, y: number, h: number, d: number, seed: number, opts: Partial<StructuralNodeSpec> = {}, dyeing = paint2) =>
    part(id, 'wall', pt(x, y, 0), [t, h, d], stuff, brick ? wash : dyeing, { hp: wallHp, anchored: true, yaw, navBlock: true, ...opts }, turned(skinOf(d, h, seed, dyeing)));

  const nodes: StructuralNodeSpec[] = [
    ...([['fl', -1, 1], ['fr', 1, 1], ['bl', -1, -1], ['br', 1, -1]] as const).map(([k, sx, sz]) =>
      part('post_' + k, 'column', pt(sx * (hw - 0.15), wallH / 2, sz * (hd - 0.15)), [0.16, wallH / 2, 0.16], 'timber', P.woodDark,
        { hp: 135, anchored: true, yaw, loadCapacity: 24_000 }, g => pole(g, 0.14, wallH / 2, POLE, n + sx + sz * 2))),
    side('wall_w', -hw, wallH / 2, wallH / 2, hd - lap, n * 11 + 1),
    side('wall_e', hw, wallH / 2, wallH / 2, hd - lap, n * 11 + 2),
    wall('wall_b', 0, wallH / 2, -hd, hw - Math.max(lap, -0.16), wallH / 2, n * 11 + 3),
    // Front cheeks either side of a 1.8 m doorway, and the head over it.
    wall('wall_fl', -hw * cheek, wallH / 2, hd, hw * cheekW, wallH / 2, n * 11 + 4),
    wall('wall_fr', hw * cheek, wallH / 2, hd, hw * cheekW, wallH / 2, n * 11 + 5),
    part('lintel', 'slab', pt(0, wallH - 0.42, hd), [hw * 0.26, 0.4, t * 0.9], 'timber', P.wood, { hp: 90, yaw, supportRole: 'infill' }, g => planks(g, hw * 0.26, 0.4, t * 0.9, P.wood, n)),
    // Roof 1: beams run out through the wall, and boards or packed mud lie on them. Its top is the street above.
    part('roof_1', 'roof', pt(0, SINGLE_H - roofHalfY, 0), [hw + 0.25, roofHalfY, hd + 0.25], 'timber', brick ? wash : P.wood, { hp: 155, yaw, impactRadius: 7.5, navWalkable: !!s.walkableRoof }, g => {
      if (brick) {
        g.tint(wash[0] * 0.95, wash[1] * 0.92, wash[2] * 0.86).bevel(0, 0.03, 0, hw + 0.24, roofHalfY - 0.03, hd + 0.24, 0.05);
        for (let x = -hw + 0.4; x < hw; x += 0.72) g.tint(0.42, 0.29, 0.19).cyl(x, -0.06, -hd - 0.55, x, -0.06, hd + 0.55, 0.085, 0.085, 6);
      } else decking(g, hw + 0.25, roofHalfY, hd + 0.25, P.wood, n);
    }),
    part('curtain', 'wall', pt(-0.42, wallH / 2 - 0.42, hd + 0.02), [0.42, wallH / 2 - 0.45, 0.05], 'cloth', P.dyes[n % 4]!, { yaw, hp: 25, supportRole: 'infill' },
      g => hanging(g, 0.42, wallH / 2 - 0.45, P.dyes[n % 4]!, n % 2 ? BONE : null, n)),
  ];
  const links: [string, string][] = [
    ['post_fl', 'roof_1'], ['post_fr', 'roof_1'], ['post_bl', 'roof_1'], ['post_br', 'roof_1'], ['wall_w', 'roof_1'], ['wall_e', 'roof_1'], ['wall_b', 'roof_1'],
    ['wall_fl', 'lintel'], ['wall_fr', 'lintel'], ['lintel', 'curtain'],
  ];
  if (brick) for (const id of ['wall_fl', 'wall_fr']) links.push([id, 'roof_1']);

  if (s.stories === 2) {
    const uh = DOUBLE_H - SINGLE_H - roofHalfY * 2, yMid = SINGLE_H + uh / 2, up = { anchored: false, navBlock: false, hp: wallHp - 15 } as const;
    nodes.push(
      part('int_drywall', 'wall', pt(0, wallH / 2, -hd * 0.15), [0.09, wallH / 2 - 0.04, hd * 0.45], 'cloth', [0.74, 0.62, 0.47],
        { hp: 55, anchored: true, yaw, supportRole: 'infill', navBlock: true }),
      side('up_wall_w', -hw + 0.12, yMid, uh / 2, brick ? hd : hd - 0.25, n * 11 + 6, up, paint),
      side('up_wall_e', hw - 0.12, yMid, uh / 2, brick ? hd : hd - 0.25, n * 11 + 7, up, paint),
      wall('up_wall_b', 0, yMid, -hd + 0.12, brick ? hw : hw - 0.25, uh / 2, n * 11 + 8, up, paint2),
      part('up_parapet_f', 'wall', pt(0, SINGLE_H + 0.62, hd - 0.12), [hw - 0.25, 0.62, 0.12], brick ? 'mud' : 'timber', brick ? wash : P.wood, { hp: 130, yaw, supportRole: 'infill' },
        g => brick ? mud(g, hw - 0.25, 0.62, 0.12, wash, n + 70) : planks(g, hw - 0.25, 0.62, 0.12, P.wood, n + 70)),
      ...[-1, 1].map(k => part('up_post' + k, 'column', pt(k * (hw - 0.35), SINGLE_H + 2.28, hd - 0.12), [0.1, uh / 2 - 0.62, 0.1], 'timber', P.woodDark, { hp: 95, yaw, loadCapacity: 14_000 }, g => pole(g, 0.09, uh / 2 - 0.62, POLE, n + k))),
      ...[-1, 1].map(k => part('up_shutter' + k, 'wall', pt(k * hw * 0.52, SINGLE_H + 2.05, hd - 0.02), [hw * 0.2, 0.62, 0.05], 'timber', dye(P.tins[(n + 2) % 6]!), { hp: 45, yaw: yaw + k * 0.5, supportRole: 'infill' },
        g => planks(g, hw * 0.2, 0.62, 0.05, dye(P.tins[(n + 1) % 6]!), n + k + 9))),
      part('roof_2', 'roof', pt(0, DOUBLE_H - roofHalfY, 0), [hw + 0.35, roofHalfY, hd + 0.35], brick ? 'timber' : 'tin', brick ? wash : paint2, { hp: 160, yaw, impactRadius: 9 }, g => {
        if (brick) {
          g.tint(wash[0] * 0.95, wash[1] * 0.92, wash[2] * 0.86).bevel(0, 0.03, 0, hw + 0.3, roofHalfY - 0.03, hd + 0.3, 0.05);
          for (let x = -hw + 0.4; x < hw; x += 0.72) g.tint(0.42, 0.29, 0.19).cyl(x, -0.06, -hd - 0.6, x, -0.06, hd + 0.6, 0.085, 0.085, 6);
        } else {
          g.push(0, 0, 0, 0, 0, -Math.PI / 2);
          tin(g, hw + 0.35, hd + 0.35, 0.12, paint2, n + 31);
          g.pop();
          for (const [x, z] of [[-1.4, 0.6], [1.2, -0.7], [0.3, 1.1]] as const) g.tint(0.34, 0.27, 0.22).bevel(x, 0.16, z, 0.3, 0.11, 0.24, 0.05);
        }
      }),
    );
    links.push(['int_drywall', 'roof_1'], ['roof_1', 'up_wall_w'], ['roof_1', 'up_wall_e'], ['roof_1', 'up_wall_b'], ['roof_1', 'up_parapet_f'], ['up_wall_w', 'roof_2'], ['up_wall_e', 'roof_2'], ['up_wall_b', 'roof_2']);
    for (const k of [-1, 1]) links.push(['roof_1', 'up_post' + k], ['up_post' + k, 'roof_2'], ['up_post' + k, 'up_shutter' + k]);
  } else if (brick && !s.walkableRoof) {
    // A low mud rim round a roof nobody has to walk.
    nodes.push(wall('rim_b', 0, SINGLE_H + 0.24, -hd + 0.05, hw, 0.24, n + 40, { anchored: false, navBlock: false, supportRole: 'infill', hp: 90 }),
      wall('rim_f', 0, SINGLE_H + 0.24, hd - 0.05, hw, 0.24, n + 41, { anchored: false, navBlock: false, supportRole: 'infill', hp: 90 }));
    links.push(['roof_1', 'rim_b'], ['roof_1', 'rim_f']);
    if (n % 7 === 0) {
      nodes.push(part('dome', 'roof', pt(0, SINGLE_H + 0.95, 0), [1.7, 0.95, 1.7], 'mud', wash, { hp: 150, yaw, supportRole: 'infill', impactRadius: 5 }, g => {
        g.tint(wash[0], wash[1], wash[2]).lathe([1.72, -0.95, 1.72, -0.62, 1.6, -0.2, 1.3, 0.3, 0.85, 0.66, 0.3, 0.86, 0.001, 0.9], 0, 0, 0, 18, true);
        g.tint(...BONE).lathe([1.74, -0.7, 1.77, -0.62, 1.74, -0.54], 0, 0, 0, 18);
        g.tint(0.5, 0.36, 0.2).cyl(0, 0.85, 0, 0, 1.35, 0, 0.05, 0.02, 6);
      }));
      links.push(['roof_1', 'dome']);
    }
  }

  // Something on the roof of every home that is not a path: a water butt, a dish, jars drying, a bed.
  if (!s.walkableRoof && !(brick && n % 7 === 0 && s.stories === 1)) {
    const top = s.stories === 2 ? DOUBLE_H : SINGLE_H, base = s.stories === 2 ? 'roof_2' : 'roof_1', side2 = n % 2 ? 1 : -1;
    nodes.push(part('butt', 'wall', pt(side2 * hw * 0.5, top + 0.62, -hd * 0.35), [0.55, 0.62, 0.55], 'tin', [0.24, 0.42, 0.43], { hp: 45, yaw, supportRole: 'infill' }, g => {
      const b: Dye = n % 3 ? [0.16, 0.34, 0.36] : [0.12, 0.12, 0.13];
      g.tint(...b).lathe([0.001, -0.6, 0.5, -0.6, 0.54, -0.5, 0.54, 0.34, 0.4, 0.5, 0.2, 0.54, 0.2, 0.62, 0.001, 0.62], 0, 0, 0, 16);
      for (const y of [-0.3, 0, 0.24]) g.tint(b[0] * 0.7, b[1] * 0.7, b[2] * 0.7).lathe([0.54, y - 0.04, 0.565, y, 0.54, y + 0.04], 0, 0, 0, 16);
    }));
    links.push([base, 'butt']);
    if (n % 3 === 0) {
      nodes.push(part('dish', 'wall', pt(-side2 * hw * 0.5, top + 0.7, hd * 0.3), [0.55, 0.7, 0.4], 'tin', [0.7, 0.68, 0.6], { hp: 30, yaw: yaw + n, supportRole: 'infill' }, g => {
        g.tint(0.3, 0.28, 0.26).cyl(0, -0.7, 0, 0, 0.05, 0, 0.045, 0.04, 6);
        g.push(0, 0.2, 0, 0, 0, 0.9);
        g.tint(0.74, 0.7, 0.6).lathe([0.02, 0, 0.26, 0.05, 0.46, 0.16, 0.55, 0.26, 0.53, 0.27, 0.44, 0.19, 0.25, 0.09, 0.02, 0.05], 0, 0, 0, 14, true);
        g.tint(0.3, 0.28, 0.26).cyl(0, 0.04, 0, 0, 0.42, 0, 0.02, 0.03, 5);
        g.pop();
      }));
      links.push([base, 'dish']);
    }
  }

  if (s.hasAwning) {
    nodes.push(
      ...[-1, 1].map(k => part('awn_post' + k, 'column', pt(k * hw * 0.7, 1.22, hd + 1.72), [0.07, 1.22, 0.07], 'timber', P.woodDark, { hp: 40, anchored: true, yaw, loadCapacity: 4000 }, g => pole(g, 0.055, 1.22, POLE, n + k))),
      part('awning', 'roof', pt(0, 2.62, hd + 0.92), [hw * 0.78, 0.1, 0.95], 'cloth', P.dyes[(n + 1) % 4]!, { hp: 45, yaw, pitch: 0.2, supportRole: 'infill' },
        g => cloth(g, hw * 0.78, 0.95, 0.2, P.dyes[(n + 1) % 4]!, n % 4 === 2 ? P.dyes[0]! : BONE, n)),
    );
    links.push(['post_fl', 'awning'], ['post_fr', 'awning'], ['awn_post-1', 'awning'], ['awn_post1', 'awning']);
  }

  if (s.hasHazard) {
    nodes.push(part('fuel_drum', 'hazard', pt(-hw * 0.45, 0.56, -hd * 0.35), [0.42, 0.56, 0.42], 'tin', [0.6, 0.06, 0.03],
      { hp: 38, anchored: true, yaw, hazardRadius: 7.5, hazardDamage: 200, fuelSpill: 2.6, supportRole: 'infill' }, g => fuelDrum(g, 0.4, 1.12)));
  }

  return {
    id: s.id, tag: s.id, kind: 'warrenShack', label: brick ? (s.stories === 2 ? 'TWO-STOREY MUD HOUSE' : 'MUD HOUSE') : s.stories === 2 ? 'TWO-STOREY SHANTY' : 'WARREN SHANTY',
    value: s.stories === 2 ? 78_000 : 48_000, fracture: 'irregular', nodes, links, collapseThreshold: 0.5,
  };
}

/** Builds a Tier-0 destructible rooftop catwalk bridge at y = 3.6 between alley shacks. */
function buildRooftopCatwalkCluster(
  idx: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  withNavWalkable: boolean,
): StructuralClusterSpec {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz);
  const yaw = Math.atan2(-dz, dx);
  const mx = (ax + bx) / 2;
  const mz = (az + bz) / 2;
  const deckHalfY = 0.1;
  const legH = SINGLE_H - deckHalfY * 2;

  const nodes: StructuralNodeSpec[] = [
    ...([['leg_a', ax, az], ['leg_b', bx, bz]] as const).map(([id, x, z]) =>
      part(id, 'column', [x, legH / 2, z], [0.16, legH / 2, 0.85], 'timber', P.woodDark, { hp: 130, anchored: true, yaw, loadCapacity: 22_000 }, g => {
        for (const k of [-0.78, 0.78]) { g.push(0, 0, k); pole(g, 0.1, legH / 2, POLE, idx + k); g.pop(); }
        g.tint(0.5, 0.37, 0.26);
        for (const k of [-1, 1]) { g.push(0, 0.2, 0, Math.PI / 2, k * 0.95); g.box(0, 0, 0, 0.95, 0.045, 0.03); g.pop(); }
      })),
    part('catwalk_deck', 'catwalk', [mx, SINGLE_H - deckHalfY, mz], [len / 2, deckHalfY, 1.1], 'timber', P.wood, { hp: 140, yaw, impactRadius: 6, navWalkable: withNavWalkable }, g => {
      decking(g, len / 2, deckHalfY, 1.1, P.wood, idx);
      for (const k of [-1.06, 1.06]) {
        for (let x = -len / 2 + 0.2; x < len / 2; x += 1.5) g.tint(0.5, 0.37, 0.26).cyl(x, 0, k, x, 1, k, 0.035, 0.03, 5);
        for (const y of [0.52, 0.94]) g.tint(0.72, 0.6, 0.42).cyl(-len / 2, y, k, len / 2, y, k, 0.022, 0.022, 5);
      }
    }),
  ];

  return {
    id: `warren.catwalk.${idx}`,
    tag: `warren.catwalk.${idx}`,
    kind: 'rooftopCatwalk',
    fracture: 'irregular',
    label: 'ROOFTOP CATWALK',
    value: 36_000,
    nodes,
    links: [
      ['leg_a', 'catwalk_deck'],
      ['leg_b', 'catwalk_deck'],
    ],
    collapseThreshold: 0.45,
  };
}

/** Builds a Tier-0 street sandbag/crate barricade cluster (no chained fuel drums!). */
function buildStreetCoverCluster(idx: number, x: number, z: number, yaw: number): StructuralClusterSpec {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const pt = (lx: number, ly: number, lz: number): [number, number, number] => [
    x + lx * c + lz * s,
    ly,
    z - lx * s + lz * c,
  ];

  return {
    id: `warren.cover.${idx}`,
    tag: `warren.cover.${idx}`,
    kind: 'streetCover',
    label: 'STREET BARRICADE',
    value: 18_000,
    fracture: 'irregular',
    nodes: [
      part('sandbags', 'wall', pt(0, 0.56, 0), [1.9, 0.56, 0.42], 'bags', [0.6, 0.47, 0.3], { hp: 135, anchored: true, yaw, supportRole: 'infill', navBlock: true }, g => sandbags(g, 1.9, 0.56, 0.42)),
      part('crate_l', 'wall', pt(-1.6, 0.52, -0.8), [0.55, 0.52, 0.55], 'timber', P.wood, { hp: 90, anchored: true, yaw: yaw + 0.2, supportRole: 'infill', navBlock: true }, g => crate(g, 0.55, 0.52, 0.55, P.wood, idx)),
      part('crate_r', 'wall', pt(1.5, 0.42, -0.72), [0.6, 0.42, 0.42], 'timber', P.woodDark, { hp: 90, anchored: true, yaw: yaw - 0.3, supportRole: 'infill', navBlock: true }, g => crate(g, 0.6, 0.42, 0.42, [0.5, 0.42, 0.3], idx + 9)),
    ],
    collapseThreshold: 0.5,
  };
}

/**
 * The minigun's perch at WARREN_MINIGUN.pos, over the avenue. The gun stands at the deck's north-east corner with nothing in front of it
 * but a lip of sandbags lower than its cradle, so it looks down into the street: from its pivot, 1.1 m over the edge, it reaches the
 * ground about 5 m out. Everything tall (shade, posts, spare sandbags) is behind it or to the west, outside its arc.
 */
function buildMinigunNest(k: Kit, spec: MapSpec): void {
  const [mx, my, mz] = WARREN_MINIGUN.pos; // [-14, 3.6, 22]
  const g = k.geo, x0 = mx - 3.4, x1 = mx + 1.3, z0 = mz - 1.2, z1 = mz + 2.8;
  k.floor('steel', x0, z0, x1, z1, my, 0.3, 3, 'metal');
  put(g, 'plywood', (x0 + x1) / 2, my + 0.02, (z0 + z1) / 2, 0, q => decking(q, (x1 - x0) / 2 + 0.06, 0.035, (z1 - z0) / 2 + 0.06, P.wood, 8));
  for (const [x, z] of [[x0 + 0.4, z0 + 0.4], [x1 - 0.4, z0 + 0.4], [x0 + 0.4, z1 - 0.4], [x1 - 0.4, z1 - 0.4]] as const) {
    put(g, 'sand', x, (my - 0.3) / 2, z, 0, q => pole(q, 0.2, (my - 0.3) / 2, POLE, x + z));
    k.collide(x, (my - 0.3) / 2, z, 0.22, (my - 0.3) / 2, 0.22, 'dirt');
  }
  for (const z of [z0 + 0.4, z1 - 0.4]) for (const s of [1, -1]) k.beam(s > 0 ? x0 + 0.4 : x1 - 0.4, 0.5, z, s > 0 ? x1 - 0.4 : x0 + 0.4, my - 0.6, z, 0.07, 0.07, 'sand');
  k.rail([x0 + 0.05, my, z1, x0 + 0.05, my, z0], 1.05, 1.8);
  k.stairs(mx, mz + 9.2, 0, mx, mz + 2.8, my, 2.6, 'steel', true);

  const posts = [[x0 + 0.3, z0 + 1.1], [x0 + 0.3, z1 - 0.3], [x1 - 0.25, z1 - 0.3]] as const;
  spec.cluster({
    id: 'warren.minigun.cover', tag: 'warren.minigun.cover', kind: 'minigunCover', label: 'MINIGUN NEST PARAPET', value: 35_000, fracture: 'irregular',
    nodes: [
      // The lip: 0.34 m of bags. The gun's cradle is a metre up.
      part('bags_north', 'wall', [mx + 0.05, my + 0.17, z0 + 0.2], [1.2, 0.17, 0.2], 'bags', [0.6, 0.47, 0.3], { hp: 140, anchored: true, supportRole: 'infill' }, q => sandbags(q, 1.2, 0.17, 0.2)),
      part('bags_east', 'wall', [x1 - 0.2, my + 0.17, mz + 0.35], [0.2, 0.17, 1.1], 'bags', [0.6, 0.47, 0.3], { hp: 140, anchored: true, supportRole: 'infill' }, q => sandbags(q, 0.2, 0.17, 1.1)),
      part('bags_west', 'wall', [x0 + 0.95, my + 0.45, z0 + 0.3], [0.85, 0.45, 0.3], 'bags', [0.6, 0.47, 0.3], { hp: 140, anchored: true, supportRole: 'infill', navBlock: true }, q => sandbags(q, 0.85, 0.45, 0.3)),
      ...posts.map(([x, z], i) => part('post_' + i, 'column', [x, my + 1.4, z], [0.1, 1.4, 0.1], 'timber', P.woodDark, { hp: 130, anchored: true, loadCapacity: 24_000 }, q => pole(q, 0.09, 1.4, POLE, i))),
      part('sunshade', 'roof', [mx - 1.1, my + 2.88, mz + 0.95], [2.3, 0.1, 1.9], 'cloth', P.dyes[0]!, { hp: 60, supportRole: 'load_bearing' }, q => cloth(q, 2.3, 1.9, 0.3, P.dyes[0]!, BONE, 3)),
      part('ammo', 'wall', [x0 + 1, my + 0.28, z1 - 0.9], [0.5, 0.28, 0.32], 'timber', [0.36, 0.4, 0.26], { hp: 70, anchored: true, supportRole: 'infill' }, q => crate(q, 0.5, 0.28, 0.32, [0.36, 0.4, 0.26], 4)),
    ],
    links: posts.map((_, i) => ['post_' + i, 'sunshade'] as const),
    collapseThreshold: 0.6,
  });

  spec.emplacement(mx, my, mz, -0.32, 1.22, 3);
  g.use('steelDark').bevel(x0 + 0.3, my + 2.5, z1 - 0.3, 0.09, 0.14, 0.09, 0.02);
  g.use('emissiveDim').box(x0 + 0.3, my + 2.5, z1 - 0.3, 0.07, 0.09, 0.1, FACE.all);
  k.light(x0 + 0.6, my + 2.2, z1 - 0.6, P.lanternWarm, 14, 11);
  spec.plan?.decks.push({ x0, z0, x1, z1 });
}

/** 3 solid weathered concrete cistern / rock landmarks so navigation never gets lost when shacks are flattened. */
function buildWarrenLandmarks(k: Kit, spec: MapSpec): void {
  tank(k, -36, 32, 0, 3.2, 4.6, 'dryConcrete', { ladder: true, bands: 2, seg: 18 });
  spec.plan?.blocks.push({ x0: -39.4, z0: 28.6, x1: -32.6, z1: 35.4 });
  // The rock the town grew round.
  boulder(k, 34, 18, 3.5, 60, { tall: 1.35 }, spec);
  boulder(k, 36.4, 20.6, 1.7, 61, { tall: 0.8 });
  boulder(k, 31.6, 15.6, 1.2, 62, { tall: 0.7 });
  bank(k, 32.4, 20.4, -0.6, 0.8, 3, 2, 0.6);
  tank(k, -26, -2, 0, 3.0, 4.2, 'dryConcrete', { ladder: true, bands: 2, seg: 18 });
  spec.plan?.blocks.push({ x0: -29.2, z0: -5.2, x1: -22.8, z1: 1.2 });
}

/** Washing on a line across a street: sheets, rugs, a shirt or two. */
function washingLine(k: Kit, ax: number, ay: number, az: number, bx: number, by: number, bz: number): void {
  const g = k.geo, sag = 0.7, len = Math.hypot(bx - ax, bz - az), n = Math.max(4, Math.round(len / 1.7)), yaw = Math.atan2(-(bz - az), bx - ax);
  cable(k, ax, ay, az, bx, by, bz, sag, 0.012);
  for (let i = 1; i < n; i++) {
    const t = (i + 0.2 * Math.sin(i * 9.1 + ax)) / n, w = 0.28 + 0.34 * Math.abs(Math.sin(i * 3.7 + bz)), h = 0.3 + 0.3 * Math.abs(Math.sin(i * 5.3 + ax));
    if ((i * 7 + Math.round(ax)) % 5 === 0) continue;
    const c = P.dyes[Math.abs(i * 3 + Math.round(bx)) % 4]!;
    put(g, 'plaster', ax + (bx - ax) * t, ay + (by - ay) * t - sag * 4 * t * (1 - t) - h, az + (bz - az) * t, yaw, q => hanging(q, w, h, c, i % 3 ? null : BONE, i));
  }
}

/** A string of lamps with warm glass, some dead. */
function lamps(k: Kit, ax: number, ay: number, az: number, bx: number, by: number, bz: number, light = true): void {
  const g = k.geo, sag = 0.8, n = Math.max(4, Math.round(Math.hypot(bx - ax, bz - az) / 1.5));
  cable(k, ax, ay, az, bx, by, bz, sag, 0.014);
  for (let i = 1; i < n; i++) {
    const t = i / n, x = ax + (bx - ax) * t, y = ay + (by - ay) * t - sag * 4 * t * (1 - t), z = az + (bz - az) * t;
    g.use('steelDark').tint(0.5).cyl(x, y - 0.12, z, x, y, z, 0.05, 0.03, 6);
    g.tint(1).use(i % 4 === 2 ? 'plaster' : 'emissiveDim').cyl(x, y - 0.3, z, x, y - 0.12, z, 0.045, 0.07, 7);
  }
  if (light) k.light((ax + bx) / 2, (ay + by) / 2 - sag - 0.5, (az + bz) / 2, P.lanternWarm, 16, 12);
}

/** An oil drum with a fire in it. */
function streetBrazier(k: Kit, x: number, z: number, lit: boolean): void {
  const g = k.geo;
  g.use('rust').tint(0.7, 0.6, 0.52).lathe([0.29, 0, 0.31, 0.05, 0.3, 0.3, 0.32, 0.33, 0.3, 0.36, 0.3, 0.62, 0.32, 0.65, 0.3, 0.68, 0.31, 0.92, 0.27, 0.9, 0.26, 0.7], x, 0, z, 12);
  for (let i = 0; i < 5; i++) g.use('plaster').tint(0.13, 0.1, 0.09).cyl(x - 0.2 + i * 0.08, 0.6, z + 0.1 * Math.sin(i), x + 0.2 - i * 0.09, 1.02 + 0.06 * (i % 2), z - 0.1 * Math.sin(i * 2), 0.035, 0.03, 5);
  if (lit) g.tint(1).use('emissiveOrange').cyl(x, 0.7, z, x, 0.74, z, 0.2, 0.2, 9, false, true);
  g.tint(1);
  k.collide(x, 0.45, z, 0.32, 0.45, 0.32, 'metal', false);
  if (lit) k.light(x, 1.7, z, P.dawnAmber, 20, 12);
}

/** Jars, some broken, by a door. */
function jars(k: Kit, x: number, z: number, n: number, seed: number): void {
  const at = wander(seed), g = k.geo.use('sand');
  for (let i = 0; i < n; i++) {
    const h = 0.42 + 0.26 * Math.abs(at(i * 1.7)), r = h * 0.36, px = x + at(i * 3.1 + 4) * 0.9, pz = z + at(i * 2.3 + 9) * 0.9, v = 0.82 + 0.16 * at(i);
    g.tint(v, v * 0.6, v * 0.42).lathe([0.001, 0, r * 0.55, 0, r * 0.95, h * 0.3, r, h * 0.52, r * 0.72, h * 0.8, r * 0.36, h * 0.9, r * 0.48, h, r * 0.38, h, r * 0.28, h * 0.88], px, 0, pz, 11, true);
  }
  g.tint(1);
}

/** A market stall: poles, a striped cloth, a counter with something on it. One good burst and it is kindling. */
function stall(spec: MapSpec, k: Kit, i: number, x: number, z: number, yaw: number): void {
  const c = Math.cos(yaw), s = Math.sin(yaw), pt = (lx: number, ly: number, lz: number) => [x + lx * c + lz * s, ly, z - lx * s + lz * c] as const;
  const dyeA = P.dyes[i % 3]!, leg = { anchored: true, yaw, hp: 38, loadCapacity: 5000 };
  const nodes: StructuralNodeSpec[] = [
    ...([[-1, -1, 2.55], [1, -1, 2.55], [-1, 1, 2.2], [1, 1, 2.2]] as const).map(([sx, sz, h], j) =>
      part('pole_' + j, 'column', pt(sx * 1.55, h / 2, sz * 0.95), [0.06, h / 2, 0.06], 'timber', P.woodDark, leg, g => pole(g, 0.05, h / 2, POLE, i + j))),
    part('cloth', 'roof', pt(0, 2.42, 0.05), [1.75, 0.1, 1.2], 'cloth', dyeA, { hp: 30, yaw, pitch: 0.16, supportRole: 'infill' }, g => cloth(g, 1.75, 1.2, 0.26, dyeA, BONE, i)),
    part('counter', 'wall', pt(0, 0.46, 0.45), [1.5, 0.46, 0.4], 'timber', P.wood, { hp: 75, anchored: true, yaw, supportRole: 'infill', navBlock: true }, g => {
      planks(g, 1.5, 0.44, 0.36, P.wood, i + 3);
      g.tint(P.wood[0] * 0.8, P.wood[1] * 0.78, P.wood[2] * 0.74).box(0, 0.42, 0, 1.56, 0.04, 0.42);
    }),
    part('wares', 'wall', pt(0, 1.08, 0.45), [1.4, 0.16, 0.32], 'cloth', [0.7, 0.45, 0.2], { hp: 14, yaw, supportRole: 'infill' }, g => {
      for (let j = 0; j < 9; j++) {
        const u = -1.2 + j * 0.3, kind = (i + (j / 3 | 0)) % 4, w = 0.05 * Math.sin(j * 5 + i);
        if (kind === 0) for (let m = 0; m < 4; m++) g.tint(0.75, 0.36 + 0.06 * m, 0.08).lathe([0.001, -0.07, 0.06, -0.04, 0.075, 0, 0.055, 0.05, 0.001, 0.07], u + (m % 2) * 0.14, -0.09 + (m > 2 ? 0.1 : 0), w + (m >> 1) * 0.15, 7, true);
        else if (kind === 1) g.tint(0.62, 0.34, 0.22).lathe([0.001, -0.16, 0.08, -0.16, 0.12, -0.02, 0.06, 0.08, 0.08, 0.14, 0.05, 0.14], u, 0, w, 9, true);
        else if (kind === 2) g.tint(...P.dyes[j % 4]!).bevel(u, -0.08 + (j % 2) * 0.05, w, 0.14, 0.05 + (j % 2) * 0.05, 0.24, 0.03);
        else g.tint(0.2, 0.42, 0.44).cyl(u, -0.16, w, u, 0.1, w, 0.075, 0.07, 9);
      }
    }),
  ];
  spec.cluster({
    id: `warren.stall.${i}`, tag: `warren.stall.${i}`, kind: 'marketStall', label: 'MARKET STALL', value: 9_000, fracture: 'irregular', nodes, collapseThreshold: 0.6,
    links: [...[0, 1, 2, 3].map(j => ['pole_' + j, 'cloth'] as const), ['counter', 'wares'] as const],
  });
  jars(k, x - 2.1 * c, z + 2.1 * s, 3, i + 90);
}

/** The well in the square: what the town is for. */
function well(k: Kit, spec: MapSpec, x: number, z: number): void {
  const g = k.geo;
  g.use('dryConcrete').tint(0.9, 0.76, 0.6).lathe([1.5, 0, 1.45, 0.78, 1.38, 0.86, 1.08, 0.86, 1.02, 0.78, 1.02, -0.4], x, 0, z, 18);
  g.use('emissiveDim').tint(0.02, 0.05, 0.06);
  g.use('steelDark').tint(0.1, 0.14, 0.15).cyl(x, 0.2, z, x, 0.22, z, 1.03, 1.03, 18, false, true);
  k.collidePrism(x, z, 0, 0.86, 1.46, 10, 'concrete');
  for (const s of [-1, 1]) put(g, 'sand', x + s * 1.24, 1.35, z, 0, q => pole(q, 0.08, 1.35, POLE, s));
  k.beam(x - 1.4, 2.55, z, x + 1.4, 2.55, z, 0.07, 0.07, 'sand');
  g.use('plaster').tint(0.7, 0.58, 0.4).cyl(x, 1.2, z, x, 2.5, z, 0.02, 0.02, 5);
  g.use('rust').tint(0.8).lathe([0.14, 0, 0.2, 0.3, 0.19, 0.3, 0.13, 0.03], x, 0.95, z, 10);
  g.tint(1);
  spec.plan?.blocks.push({ x0: x - 1.4, z0: z - 1.4, x1: x + 1.4, z1: z + 1.4 });
}

export function authorDesertWarren(k: Kit, spec: MapSpec): void {
  // 1. 20 distinct destructible timber/sheet-metal shacks (14 single-storey + 6 two-storey)
  for (const s of WARREN_SHACKS) {
    spec.cluster(buildWarrenShackCluster(s));
    const hw = s.w / 2;
    const hd = s.d / 2;
    spec.plan?.blocks.push({ x0: s.x - hw, z0: s.z - hd, x1: s.x + hw, z1: s.z + hd });
  }

  for (const [i, [x, z, yaw, half, h]] of YARD_WALLS.entries()) {
    const wash = dye(P.washes[(i * 3 + 1) % 6]!), cap = 0.07;
    spec.cluster({
      id: `warren.yard.${i}`, tag: `warren.yard.${i}`, kind: 'yardWall', label: 'YARD WALL', value: 7_000, fracture: 'irregular', collapseThreshold: 0.7,
      nodes: [part('wall', 'wall', [x, h / 2, z], [half, h / 2, 0.2], 'mud', wash, { hp: 170, anchored: true, yaw, navBlock: true }, g => {
        mud(g, half, h / 2, 0.19, wash, i + 200, 0.8);
        g.tint(wash[0] * 0.8, wash[1] * 0.76, wash[2] * 0.68).bevel(0, h / 2 - cap, 0, half + 0.05, cap, 0.25, 0.04);
      })],
    });
  }

  // 1b. Two 2-story enterable Desert Masonry Compounds on the open west & east Warren flanks
  //     (reusing the Endless War structural house system: breachable adobe/brick masonry, drywall, glass, interior stairs!)
  spec.cluster(
    buildWarHouseCluster('warren.masonry.west', -63, 22, Math.PI / 2, {
      style: 'brick',
      tint: [0.76, 0.56, 0.39],
      spec,
      label: 'DESERT MASONRY COMPOUND',
    }),
  );
  spec.cluster(
    buildWarHouseCluster('warren.masonry.east', 63, 34, -Math.PI / 2, {
      style: 'brick',
      tint: [0.72, 0.50, 0.36],
      spec,
      label: 'DESERT MASONRY COMPOUND',
    }),
  );

  // 2. Stairs up to three roofs that are streets.
  k.stairs(-16, 51.0, 0, -16, 44.8, SINGLE_H, 1.8, 'steel', true);
  k.stairs(-30, 22.8, 0, -30, 16.4, SINGLE_H, 1.8, 'steel', true);
  k.stairs(34, 40.8, 0, 34, 34.4, SINGLE_H, 1.8, 'steel', true);

  // 3. Rope-railed catwalks from roof to roof.
  const catwalks: readonly [number, number, number, number, boolean][] = [
    [-27.0, 14.0, -17.0, 8.0, true],
    [-44.0, 44.0, -33.2, 44.0, false],
    [34.0, 34.5, 34.0, 41.6, true],
    [19.2, 28.0, 30.8, 31.0, false],
  ];
  for (let i = 0; i < catwalks.length; i++) {
    const [ax, az, bx, bz, navProxy] = catwalks[i]!;
    spec.cluster(buildRooftopCatwalkCluster(i, ax, az, bx, bz, navProxy));
    spec.plan?.decks.push({ x0: Math.min(ax, bx) - 1.1, z0: Math.min(az, bz) - 1.1, x1: Math.max(ax, bx) + 1.1, z1: Math.max(az, bz) + 1.1 });
  }

  buildMinigunNest(k, spec);
  buildWarrenLandmarks(k, spec);

  // 4. Cover in the streets, clear of the way the convoy leaves by.
  const covers: readonly [number, number, number][] = [[-7.5, 36, 0.25], [9.5, 34, -0.3], [-24, 24, 0.15], [12, 18, -0.2], [-22, 6, 0.3], [34, 8, -0.15]];
  for (let i = 0; i < covers.length; i++) spec.cluster(buildStreetCoverCluster(i, ...covers[i]!));
  spec.barrels(-24, 0, 22, 1);
  spec.barrels(14, 0, 32, 1);
  spec.barrels(12, 0, 2, 1);

  // 5. The market, the well, and palms where the pipe leaks.
  for (const [i, [x, z, yaw]] of ([[-7.2, 28.5, 1.57], [-7.4, 23.6, 1.62], [28.5, 24.5, 2.9], [40.5, 32, -1.4], [27, 39.6, 0.1], [-24.5, 38.8, 0.2], [-30.4, 25.6, 1.4], [-34.6, 8.6, -1.5], [6.8, 46.6, -1.6], [-8.6, 41.4, 1.6]] as const).entries()) stall(spec, k, i, x, z, yaw);
  well(k, spec, -19.5, 30.8);
  for (const [i, [x, z, h]] of ([[-22.6, 32.4, 6.6], [-18, 33.6, 5.2], [39, 14.6, 7], [29.8, 20.6, 5.6], [-31, -6.6, 6.2], [-50.5, 37, 6.4], [54.5, 34, 7.2], [40.4, -11.4, 5.6], [-54.8, 8.4, 5.8], [11.4, 48.8, 6.6]] as const).entries()) {
    palm(k, x, z, h, 40 + i, 0);
    tuft(k, x + 0.7, z + 0.3, 0.6, i, 0, 0.7);
  }

  // 6. Overhead: washing, lamps, wires.
  washingLine(k, -16, 4.9, 41, 16, 4.9, 41);
  washingLine(k, -30, 5.4, 44, -16, 4.7, 42);
  washingLine(k, 16, 5.6, 28, 34, 4.7, 32);
  washingLine(k, -46, 5.6, 16, -30, 4.7, 14);
  washingLine(k, -14, 4.9, 8, 22, 4.9, 4);
  lamps(k, -14, 5.4, 25, 15, 6.2, 28);
  lamps(k, -30, 6.2, 43, -36, 5, 33);
  lamps(k, 22, 4.6, 5, 48, 6.4, 10);
  lamps(k, -14, 4.6, 9, -26, 4.5, 0);
  lamps(k, 34, 4.8, 32, 48, 5.2, 27, false);
  cable(k, -30, 7.2, 44, 16, 7.2, 28, 1.5, 0.03);
  cable(k, 16, 7.2, 28, 48, 7.2, 10, 1.8, 0.03);
  cable(k, -46, 7.2, 16, -42, 7.2, -8, 1.6, 0.03);

  for (const [bx, bz, lit] of [[-8, 46, true], [9, 46, false], [-26, 34.5, false], [24.5, 36, true], [-22, 14, true], [24, 18, false], [-8, 2, true], [21, -2, false]] as const) streetBrazier(k, bx, bz, lit);
  for (const [tx, tz] of [[-38, 38], [21, 38.5], [-32.6, 20.4], [40, 17.5], [-16, -2]] as const) tyres(k, tx, 0, tz, 3, false);

  // 7. What lies about: jars by doors, rugs in the road, a cart, scrub in the corners.
  for (const [i, [x, z, n]] of ([[-49.6, 40.8, 5], [-33.6, 40.6, 4], [-12.6, 38.6, 4], [19.6, 45.8, 5], [35.8, 40.6, 4], [44.4, 38.6, 5], [51.8, 22.6, 4], [-42.4, 12.2, 5], [-10.4, 11, 4], [26.4, 7.6, 5], [46.6, 14, 4], [-1, -0.4, 4]] as const).entries()) jars(k, x, z, n, i + 20);
  for (const [i, [x, z, yaw]] of ([[-5.2, 28.5, 1.5], [28.2, 27.2, 0.2], [-16, 36.8, 0.4], [-31, 10.4, 0.1], [21, 8.4, 0.9]] as const).entries()) {
    const c = P.dyes[i % 3]!;
    put(k.geo, 'plaster', x, 0.03, z, yaw, g => {
      g.tint(c[0] * 0.8, c[1] * 0.8, c[2] * 0.8).box(0, 0, 0, 1.5, 0.012, 0.95, FACE.py);
      g.tint(BONE[0] * 0.8, BONE[1] * 0.8, BONE[2] * 0.8);
      for (const u of [-1.3, -1.05, 1.05, 1.3]) g.box(u, 0.004, 0, 0.05, 0.012, 0.95, FACE.py);
      for (let j = -2; j <= 2; j++) { g.push(j * 0.38, 0.006, 0, Math.PI / 4); g.box(0, 0, 0, 0.13, 0.012, 0.13, FACE.py); g.pop(); }
    });
  }
  const at = wander(5);
  for (let i = 0; i < 90; i++) {
    const x = -72 + (i / 90) * 144, z = 20 + at(i * 1.9) * 32;
    if (Math.abs(x) < 5) continue;
    if (i % 3 === 0) boulder(k, x, z, 0.1 + 0.2 * Math.abs(at(i * 4.7)), i, { y: 0, collide: false }); else tuft(k, x, z, 0.3 + 0.3 * Math.abs(at(i * 2.9)), i, 0, 0.3);
  }
}
