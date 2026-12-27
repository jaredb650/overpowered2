/**
 * Surplus — Section 6: The Salt Cave ("The Cistern Tunnels", z = -148 .. -204).
 *
 * Atmospheric carved red-sandstone desert cavern & subterranean salt-mine tunnel:
 *   - South Cave Mouth (`SALT_CAVE.southMouth = [0, 0, -148]`): Towering sculpted sandstone arch
 *     descending via a smooth 12.6 m wide walkable ramp (`z = -148.5..-156.5`) down to `y = -2.5`.
 *   - Main Salt Cavern (`z = -156.5..-193.5`, 24 m wide, floor `y = -2.5`, rock vault ceiling `y = +5.4`):
 *     - Sculpted stepped red-sandstone walls, natural rock ceiling ribs, hanging stalactites,
 *       2 floor-to-ceiling sandstone columns, and 6 crystalline pale salt-vein boulders (cover!).
 *     - 4 Destructible Timber Mine-Shoring Arch & Overhead Ammo Gantry Clusters (`materialClass: 'wood'`)
 *       whose splintering beams drop overhead crates onto Saltblood defenders!
 *     - 8 warm amber hanging miner work-lamps + 2 pale crystalline salt-vein glows (great with or
 *       without Thermal Vision!).
 *   - North Cave Exit Ramp (`z = -193.5..-201.5`): Smooth climb from `y = -2.5` up to `y = 0`,
 *     emerging through a sculpted sandstone exit arch at `SALT_CAVE.northExit = [0, 0, -203]`
 *     for the dramatic reveal of the colossal crashed Cargo Plane straight ahead!
 */
import { mulberry32 } from '../../../core/math';
import type { StructuralClusterSpec, StructuralNodeSpec } from '../../destruction';
import type { Kit } from '../../kit/kit';
import { cable } from '../../kit/props';
import { Landform } from '../badlands/terrain';
import { stone } from '../badlands/landmarks';
import type { MapSpec } from '../spec';
import { crate, decking, type Dye, hanging, part, pole, put } from './craft';
import { DESERT_PALETTE, SALT_CAVE_PIT } from './dunes';
import { SALT_CAVE } from './plan';
import { boulder, cliff, wander } from './rock';

const FLOOR_Y = SALT_CAVE.floorY; // -2.5
const CEIL_Y = 5.4;
const HALF_W = 12.0;
const PORTAL_HALF_W = 6.3;
const POLE: Dye = [0.62, 0.46, 0.32];
const { sin, cos, max, min, abs, PI } = Math;
const smooth = (a: number, b: number, v: number) => { const t = max(0, min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/** One mine-shoring frame with a loaded gantry over it. Shoot a prop and the beam, the boards and the crates come down on the drift. */
function buildCaveShoringCluster(idx: number, z: number): StructuralClusterSpec {
  const postX = 4.9, postH = 3.8, beamY = FLOOR_Y + postH + 0.16, deckY = beamY + 0.22, P = DESERT_PALETTE;
  const load = (id: string, x: number, w: number, h: number, seed: number) =>
    part(id, 'wall', [x, deckY + 0.1 + h, z], [w, h, 0.54], 'timber', P.wood, { hp: 90, supportRole: 'infill', impactRadius: 3.2, impactDamage: 160 }, g => crate(g, w, h, 0.54, P.wood, seed));
  const nodes: StructuralNodeSpec[] = [
    ...([['post_w', -1], ['post_e', 1]] as const).map(([id, s]) =>
      part(id, 'column', [s * postX, FLOOR_Y + postH / 2, z], [0.22, postH / 2, 0.22], 'timber', P.woodDark, { hp: 130, anchored: true, loadCapacity: 24_000 }, g => pole(g, 0.2, postH / 2, POLE, idx + s))),
    part('crossbeam', 'slab', [0, beamY, z], [postX + 0.65, 0.18, 0.24], 'timber', P.woodDark, { hp: 125, impactRadius: 7 }, g => {
      g.tint(...POLE).cyl(-postX - 0.65, 0, 0, postX + 0.65, 0.03, 0, 0.19, 0.17, 8);
      for (const s of [-1, 1]) for (let i = 0; i < 3; i++) g.tint(0.72, 0.6, 0.4).cyl(s * postX - 0.1 + i * 0.07, 0, 0, s * postX - 0.05 + i * 0.07, 0, 0, 0.22, 0.22, 8, false, false);
    }),
    part('gantry_deck', 'catwalk', [0, deckY, z], [postX + 0.3, 0.1, 1.05], 'timber', P.wood, { hp: 115, impactRadius: 7.5 }, g => decking(g, postX + 0.3, 0.1, 1.05, P.wood, idx)),
    load('crate_w', -2.4, 0.62, 0.48, idx), load('crate_e', 2.2, 0.58, 0.44, idx + 7), load('crate_m', 0.1 + 0.4 * (idx % 2), 0.5, 0.34, idx + 13),
    // Sacks of salt lashed under the boards.
    part('sacks', 'wall', [idx % 2 ? 3.4 : -3.8, deckY + 0.36, z], [0.7, 0.26, 0.5], 'bags', [0.78, 0.7, 0.58], { hp: 60, supportRole: 'infill' }, g => {
      for (let i = 0; i < 5; i++) g.tint(0.8 - 0.05 * (i % 3), 0.72 - 0.05 * (i % 3), 0.58).bevel(-0.44 + (i % 3) * 0.44, -0.13 + (i > 2 ? 0.24 : 0), i > 2 ? 0.1 : -0.02, 0.24, 0.14, 0.4, 0.1);
    }),
  ];
  return {
    id: `cave.shoring.${idx}`, tag: `cave.shoring.${idx}`, kind: 'caveShoring', label: 'MINE SHORING GANTRY', value: 44_000, batched: true, fracture: 'irregular', nodes, collapseThreshold: 0.4,
    links: [['post_w', 'crossbeam'], ['post_e', 'crossbeam'], ['crossbeam', 'gantry_deck'], ['gantry_deck', 'crate_w'], ['gantry_deck', 'crate_e'], ['gantry_deck', 'crate_m'], ['gantry_deck', 'sacks']],
  };
}

/** A burst of rock salt: six-sided spires leaning out of one root, clouded at the foot and clear at the points. */
export function crystals(k: Kit, x: number, y: number, z: number, r: number, seed: number, solid = true, down = false): void {
  const g = k.geo, rand = mulberry32(seed), n = 6 + Math.floor(rand() * 5), up = down ? -1 : 1;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * PI * 2 + rand() * 0.7, lean = i === 0 ? 0.08 : 0.25 + rand() * 0.6, len = r * (i === 0 ? 1.7 : 0.7 + rand() * 0.85), w = r * (0.15 + rand() * 0.13);
    const bx = x + cos(a) * r * 0.22, bz = z + sin(a) * r * 0.22;
    const dx = cos(a) * sin(lean), dy = cos(lean) * up, dz = sin(a) * sin(lean), at = (t: number) => [bx + dx * len * t, y + dy * len * t - 0.12 * r * up, bz + dz * len * t] as const;
    g.use('plaster').tint(0.66, 0.68, 0.7).cyl(...at(0), ...at(0.45), w * 0.92, w, 6, false, false);
    g.tint(0.86, 0.93, 0.98).cyl(...at(0.45), ...at(0.84), w, w * 0.9, 6, false, false);
    g.tint(0.95, 1, 1).cyl(...at(0.84), ...at(1.04), w * 0.9, w * 0.08, 6, false, false);
  }
  g.tint(1);
  if (solid) k.collide(x, y + r * 0.5, z, r * 0.62, r * 0.55, r * 0.62, 'concrete');
}

/**
 * The cave itself: one skin of rock from floor to vault, swept along z. It opens from the mouth into the main chamber, breathes in and out
 * along the way, and closes to the way out. Beds of red rock and seams of white salt run through it. What is drawn is what is solid.
 */
function shell(k: Kit): void {
  const cp = SALT_CAVE_PIT, z0 = cp.z1 + 0.9, z1 = cp.z0 - 1.1, n = 44, m = 26, land = new Landform(k.geo), g = k.geo;
  const bulge = wander(31), pocket = wander(32), seam = wander(33), rand = mulberry32(9);
  const floorAt = (z: number) => z > -156.5 ? (FLOOR_Y * max(0, -148.5 - z)) / 8 : z < -193.5 ? FLOOR_Y * max(0, (z + 201.5) / 8) : FLOOR_Y;
  for (let i = 0; i <= n; i++) {
    const z = z0 + ((z1 - z0) * i) / n, open = smooth(-155.6, -159.4, z) * smooth(-194.4, -190.6, z);
    const w = PORTAL_HALF_W + (HALF_W - PORTAL_HALF_W) * open, base = floorAt(z) - 0.5, top = 5.7 + open * (0.7 + 0.7 * bulge(z * 0.13));
    for (let j = 0; j <= m; j++) {
      // From the west foot, up over the vault, to the east foot. A flat-sided arch.
      const a = PI * (1 - j / m), c = cos(a), q = sin(a), u = Math.sign(c) * abs(c) ** 0.42, v = q ** 0.62;
      const out = (1.05 * (0.5 + 0.5 * pocket(j * 0.55 + z * 0.21)) + 0.5 * (0.5 + 0.5 * bulge(z * 0.5 + j * 2.3)) + 0.3 * rand()) * (0.35 + 0.65 * open);
      land.vertex(u * (w + out * (0.3 + 0.7 * abs(u))), base + (top - base) * v + out * v * 0.55, z + (rand() - 0.5) * 0.5 * (i > 0 && i < n ? 1 : 0));
    }
  }
  g.use('sand');
  for (let i = 0; i < n; i++) for (let j = 0; j < m; j++) {
    const a = i * (m + 1) + j, b = a + m + 1, h = sin(PI * ((j + 0.5) / m)), z = z0 + ((z1 - z0) * i) / n;
    const salt = seam(h * 5.2 + z * 0.07) > 0.46 || (pocket(z * 0.31 + j * 0.4) > 0.72);
    const v = (0.72 + rand() * 0.2) * (h > 0.9 ? 0.8 : 1);
    if (salt) g.tint(v * 1.08, v * 0.84, v * 0.68); else g.tint(v, v * 0.46, v * 0.29);
    // Faces look inward.
    land.face(a, b, a + 1);
    land.face(a + 1, b, b + 1);
  }
  g.tint(1);
  k.noClimb(() => land.solid(k));
}

/** A lamp on a wire. */
function hangingMinerLamp(k: Kit, x: number, y: number, z: number, intensity = 24, radius = 16): void {
  const g = k.geo;
  g.use('steelDark').tint(0.7).cyl(x, y + 0.12, z, x, CEIL_Y + 0.6, z, 0.016, 0.016, 4, false, false);
  g.use('rust').tint(0.7).lathe([0.05, 0.2, 0.1, 0.16, 0.3, 0.02, 0.29, 0], x, y + 0.06, z, 12, true);
  g.tint(1).use('emissiveOrange').lathe([0.001, -0.12, 0.06, -0.1, 0.085, -0.02, 0.06, 0.06], x, y + 0.04, z, 8, true);
  k.light(x, y - 0.45, z, DESERT_PALETTE.dawnAmber, intensity, radius);
}

export function authorDesertCave(k: Kit, spec: MapSpec): void {
  const g = k.geo, cp = SALT_CAVE_PIT, rampS0 = cp.z1, rampS1 = -156.5, rampN0 = -193.5, rampN1 = cp.z0, at = wander(12);

  // The way in, the floor and the way out, one unbroken slope.
  k.ramp(0, rampS0, 0, 0, rampS1, FLOOR_Y, PORTAL_HALF_W * 2 + 1.6, 'sand', 0.7, false);
  k.ramp(0, rampN0, FLOOR_Y, 0, rampN1, 0, PORTAL_HALF_W * 2 + 1.6, 'sand', 0.7, false);
  g.use('sand').tint(0.84, 0.56, 0.38);
  k.floor('sand', -HALF_W - 0.8, rampN0 - 0.7, HALF_W + 0.8, rampS1 + 0.7, FLOOR_Y, 0.8, 3);
  g.tint(1);
  // Salt crust along the foot of the walls, thick where the brine stood.
  for (const s of [-1, 1]) for (let i = 0; i < 17; i++) {
    const z = -158.4 - i * 2.05, r = 1.5 + 0.9 * at(i * 1.7 + s * 9), x = s * (9.6 + 0.9 * at(i + s * 30));
    g.use('plaster').tint(0.84, 0.82, 0.78).cyl(x, FLOOR_Y - 0.01, z, x, FLOOR_Y + 0.012 + 0.004 * (i % 3), z, r, r * 0.92, 11, false, true);
  }

  shell(k);
  // Light and sound still need the rock behind the skin to be thick.
  k.vox.fillBox(g.m, 0, CEIL_Y + 2.6, -175, HALF_W + 3, 1, 27);

  // The rock over the cave, the massif to its west, and what closes the pocket on its east from the road.
  k.noClimb(() => k.collide(-29.5, 6, -172, 13.5, 6, 23, 'dirt'));
  for (const [x, y, z, w, h, d, s] of [[-1, 9.6, -160, 15, 3.4, 9, 1], [2, 9.9, -175, 16, 3.8, 10, 2], [-2, 9.4, -190, 15, 3.3, 10, 3], [-28, 11.5, -166, 13, 4.4, 14, 4], [-29, 10.6, -186, 13, 4, 12, 5], [-3, 14.4, -170, 10, 2.6, 12, 6]] as const)
    put(g, 'sand', x, y, z, 0.1 * (s - 3), q => stone(q, w, h, d, 720 + s));
  cliff(k, spec, [[-8, -203.4], [-15, -202.4], [-22, -198.8], [-46, -197.4]], { h: 13.5, seed: 730, back: 12, ragged: 0.6 });
  cliff(k, spec, [[41.2, -181], [35.5, -192], [25, -198], [15, -201.6], [8, -203.4]], { h: 12.5, seed: 731, back: 12, ragged: 0.6 });
  for (const [x, y, z, w, h, d, s] of [[0, 7.4, -201.6, 9.8, 2.2, 2.4, 7], [2, 10.4, -199.4, 7, 1.9, 3, 8]] as const) put(g, 'sand', x, y, z, 0.04, q => stone(q, w, h, d, 720 + s));

  // Two pillars left by the miners, waisted, crusted with salt.
  for (const [px, pz, seed] of [[-6.6, -167.5, 1], [6.6, -182.5, 2]] as const) {
    const rand = mulberry32(seed + 90), land = new Landform(g), rings = 9, sides = 12;
    for (let j = 0; j <= rings; j++) for (let i = 0; i < sides; i++) {
      const t = j / rings, a = (i / sides) * PI * 2, r = (1.18 + 0.95 * abs(t - 0.45) ** 1.6 * 2.6) * (0.88 + rand() * 0.24);
      land.vertex(px + cos(a) * r, FLOOR_Y - 0.2 + (CEIL_Y + 1.8 - FLOOR_Y) * t, pz + sin(a) * r);
    }
    for (let j = 0; j < rings; j++) for (let i = 0; i < sides; i++) {
      const a = j * sides + i, b = j * sides + ((i + 1) % sides), v = 0.74 + rand() * 0.2, salt = (j * 5 + i * 3 + seed) % 7 === 0;
      g.use('sand').tint(v * (salt ? 1.08 : 1), v * (salt ? 0.8 : 0.48), v * (salt ? 0.62 : 0.3));
      land.face(a, a + sides, b);
      land.face(b, a + sides, b + sides);
    }
    k.noClimb(() => land.solid(k));
    crystals(k, px + (px < 0 ? 1.7 : -1.7), FLOOR_Y, pz + 0.8, 0.8, seed + 60, false);
  }

  // Cover: six bursts of salt on rock, the middle of the drift left clear.
  for (const [i, [bx, bz, r]] of ([[-5.2, -160, 1.1], [5.6, -163, 1.2], [-8.2, -175, 1.45], [8.0, -174, 1.4], [-5.4, -187, 1.15], [5.6, -186, 1.1]] as const).entries()) {
    boulder(k, bx, bz, r * 1.12, 740 + i, { y: FLOOR_Y, tall: 0.95 }, spec);
    crystals(k, bx + 0.3, FLOOR_Y + r * 0.75, bz - 0.2, r * 0.75, 750 + i);
  }
  // Salt growing where nobody walks, on the walls' feet and out of the vault.
  for (let i = 0; i < 16; i++) crystals(k, (i % 2 ? 1 : -1) * (10.3 + 0.7 * at(i * 2.1)), FLOOR_Y, -159.5 - i * 2.05, 0.5 + 0.35 * abs(at(i * 3.7)), 770 + i, false);
  for (let i = 0; i < 12; i++) crystals(k, 8.6 * at(i * 1.9 + 4), CEIL_Y + 0.5, -160.5 - i * 2.7, 0.55 + 0.4 * abs(at(i * 2.9)), 790 + i, false, true);

  for (let i = 0; i < 4; i++) spec.cluster(buildCaveShoringCluster(i, -162 - i * 9));

  // Miners' things: a rail with a tipped cart, picks' worth of rubble, a rag of a banner at each end.
  g.use('rust').tint(0.7);
  for (const x of [-2.9, -2.1]) for (let z = -158.5; z > -191; z -= 4) g.box(x, FLOOR_Y + 0.05, z - 1.9, 0.035, 0.05, 1.98);
  for (let z = -158.5; z > -192; z -= 0.95) put(g, 'plywood', -2.5, FLOOR_Y + 0.02, z, 0.04 * at(z), q => q.tint(0.5, 0.38, 0.28).box(0, 0, 0, 0.72, 0.025, 0.1));
  put(g, 'rust', -3.7, FLOOR_Y + 0.55, -170.6, 0.5, q => {
    q.tint(0.75, 0.6, 0.5);
    for (const s of [-1, 1]) { q.push(0, 0, s * 0.42, 0, 0, s * 0.18); q.bevel(0, 0, 0, 0.8, 0.42, 0.04, 0.02); q.pop(); q.push(s * 0.78, 0, 0, Math.PI / 2, 0, s * 0.18); q.bevel(0, 0, 0, 0.46, 0.42, 0.04, 0.02); q.pop(); }
    q.bevel(0, -0.38, 0, 0.74, 0.04, 0.38, 0.02);
    for (const x of [-0.5, 0.5]) for (const s of [-1, 1]) q.cyl(x, -0.42, s * 0.34, x, -0.42, s * 0.42, 0.2, 0.2, 10);
  }, 0, 0.5);
  for (let i = 0; i < 26; i++) boulder(k, 9 * at(i * 1.3 + 60), -158 - i * 1.32, 0.12 + 0.2 * abs(at(i * 2.2)), 800 + i, { y: FLOOR_Y, collide: false, ...(i % 3 === 0 ? { tint: [0.9, 0.9, 0.88], mat: 'plaster' as const } : {}) });
  for (const [x, z] of [[-6, -157.6], [6, -192.6]] as const) put(g, 'plaster', x, 1.6, z, 0, q => hanging(q, 0.7, 1.5, DESERT_PALETTE.dyes[0]!, DESERT_PALETTE.dyes[3]!, 3));

  cable(k, 0, CEIL_Y - 0.4, -152, 0, CEIL_Y - 0.4, -176, 0.65, 0.02);
  cable(k, 0, CEIL_Y - 0.4, -176, 0, CEIL_Y - 0.4, -198, 0.65, 0.02);

  // Warm lamps down the drift, cold salt at its sides, daylight at the far end.
  hangingMinerLamp(k, 0, 3.6, -153, 20, 14);
  hangingMinerLamp(k, -2.5, 3.9, -160.5, 24, 15);
  hangingMinerLamp(k, 2.5, 3.9, -167.6, 24, 15);
  hangingMinerLamp(k, -1, 4, -176, 26, 17);
  hangingMinerLamp(k, -2.5, 3.9, -184.6, 24, 15);
  hangingMinerLamp(k, 2.5, 3.9, -191.6, 22, 14);
  k.light(0, 3.4, -200, DESERT_PALETTE.dawnWarm, 34, 17);
  k.light(-9.4, FLOOR_Y + 1.5, -175, 0x8fd6ee, 26, 12);
  k.light(9.2, FLOOR_Y + 1.5, -174, 0x8fd6ee, 26, 12);
  k.light(9.4, FLOOR_Y + 1.3, -163, 0x9fdcf0, 16, 9);
  k.light(-9.4, FLOOR_Y + 1.3, -187, 0x9fdcf0, 16, 9);

  // Minimap plan blocks framing the Salt Cave canyon walls
  spec.plan?.walls.push(
    { ax: -13, az: rampS0, bx: -13, bz: rampN1, half: 1.4 },
    { ax: 13, az: rampS0, bx: 13, bz: rampN1, half: 1.4 },
  );
}
