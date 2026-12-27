/**
 * Surplus — The Pump Yard (z = -14 .. -56) & Extended 50 m Multi-Chamber Dark Storm Sewer (y = -5.5).
 *
 * Surface Industrial Pump Yard (y = 0):
 *   - 4 colossal solid steel water cistern tanks flanking the yard (iconic solid landmarks).
 *   - Elevated industrial steel pipelines linking tanks overhead.
 *   - Clean flush concrete foundation pad at PUMP_YARD.towerBase ([0, 0, -40]) for collapsing Water Tower.
 *   - Solid North Dividing Wall at z = -56 with an open 16 m central street arch (x = -8..+8, h = 6.2 m).
 *   - Tier-0 destructible Pump Control Shack (`materialClass: 'metal'` / `'wood'`), 3 checkpoints, 2 isolated drums.
 *
 * Extended Vaulted Dark Storm Sewer (y = -5.5, ceiling y = -1.2, z = -28 .. -81):
 *   - South Entry Sump Chamber (`z = -25.5..-38.0`) with broken iron drop grate, wall ladder & sloping ramp
 *     descending east from PUMP_YARD.sewerDropPos ([-14, 0, -28]) down to (-2.5, -5.5, -28).
 *   - Central Cistern Ambush Gallery (`z = -38.0..-64.0`, width 14 m!) with 6 concrete support pillars,
 *     twin drainage sluice alcoves, iron catwalk grates, and waist-high cover baffles for a 10-man dark
 *     Thermal-Vision firefight!
 *   - North Conduit & Exit Shaft (`z = -64.0..-83.0`) containing PUMP_YARD.sewerExitBottom ([0, -5.5, -78])
 *     with a wide steel-grate exit ramp + vertical wall ladder climbing cleanly up to
 *     HIGH_TERRACES.sewerExitTop ([0, 0, -81]).
 *   - Genuinely dark & moody (only 4 dim red/amber safety bulbs + red guide strips) so Thermal Vision (`T`) shines!
 */
import type { StructuralClusterSpec } from '../../destruction';
import { FACE } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import { machine, pipe } from '../../kit/props';
import type { MapSpec } from '../spec';
import { crate, type Dye, dye, fuelDrum, hanging, levellable, part, put, sandbags, tin } from './craft';
import { DESERT_PALETTE, SEWER_DROP_PIT, SEWER_EXIT_PIT } from './dunes';
import { palm, tuft } from './flora';
import { DESERT_Z, PUMP_YARD } from './plan';
import { bank, boulder, wander } from './rock';

const SEWER_Y = PUMP_YARD.sewerFloorY; // -5.5
const SEWER_CEIL = -1.2; // vaulted dark ceiling underside (ground slab underside is -0.8)
const WALL_NORTH_Z = DESERT_Z.pumpNorthGate; // -56

/**
 * Builds the enterable poured-concrete Pump Control Station at (20, 0, -36) using the new
 * multi-material destruction system:
 *   - Reinforced Tier-2 concrete columns, walls & walkable roof deck (`y = 3.6`, `navWalkable: true`)
 *     with `lazyFracture: true` rebar/aggregate cracking on explosive breach.
 *   - Wide open west yard doorway (`z = -37.2 .. -34.8`), shatterable south observation glass,
 *     interior drywall partition, volatile fuel drum inside, and an exterior concrete access stair
 *     climbing onto the `y = 3.6` rooftop lookout!
 */
function buildPumpControlShackCluster(): StructuralClusterSpec {
  const x = 20;
  const z = -36;
  const hw = 3.2; // x: 16.8 .. 23.2
  const hd = 2.6; // z: -38.6 .. -33.4
  const H = 3.6; // exact match with DESERT_LEVELS[4] = 3.6
  const slabHalfY = 0.14;
  const clearH = H - slabHalfY * 2; // 3.32
  const roofCy = H - slabHalfY; // 3.46 -> top surface exact y = 3.6!
  const wt = 0.22;
  const concreteTint: [number, number, number] = [0.95, 0.8, 0.62];
  const concreteDarkTint: [number, number, number] = [0.74, 0.6, 0.46];

  // Exterior stair ascending south from (20, 0, -45.4) up to north roof edge (20, 3.6, -38.8)
  const stairRun = 6.6;
  const stairAngle = Math.atan2(H, stairRun);
  const stairLen = Math.hypot(stairRun, H);

  return {
    id: 'pumpyard.controlShack',
    tag: 'pumpyard.controlShack',
    kind: 'pumpControlShack',
    label: 'PUMP CONTROL STATION',
    value: 92_000,
    batched: true,
    fracture: 'irregular',
    nodes: [
      // 4 Reinforced poured-concrete load-bearing corner columns
      { id: 'col_sw', pos: [x - hw + 0.26, clearH / 2, z + hd - 0.26], half: [0.26, clearH / 2, 0.26], mat: 'dryConcrete', color: concreteDarkTint, hp: 460, tier: 2, anchored: true, kind: 'column', materialClass: 'concrete', structuralMaterial: 'concrete', supportRole: 'load_bearing', loadCapacity: 75_000, navBlock: true },
      { id: 'col_se', pos: [x + hw - 0.26, clearH / 2, z + hd - 0.26], half: [0.26, clearH / 2, 0.26], mat: 'dryConcrete', color: concreteDarkTint, hp: 460, tier: 2, anchored: true, kind: 'column', materialClass: 'concrete', structuralMaterial: 'concrete', supportRole: 'load_bearing', loadCapacity: 75_000, navBlock: true },
      { id: 'col_nw', pos: [x - hw + 0.26, clearH / 2, z - hd + 0.26], half: [0.26, clearH / 2, 0.26], mat: 'dryConcrete', color: concreteDarkTint, hp: 460, tier: 2, anchored: true, kind: 'column', materialClass: 'concrete', structuralMaterial: 'concrete', supportRole: 'load_bearing', loadCapacity: 75_000, navBlock: true },
      { id: 'col_ne', pos: [x + hw - 0.26, clearH / 2, z - hd + 0.26], half: [0.26, clearH / 2, 0.26], mat: 'dryConcrete', color: concreteDarkTint, hp: 460, tier: 2, anchored: true, kind: 'column', materialClass: 'concrete', structuralMaterial: 'concrete', supportRole: 'load_bearing', loadCapacity: 75_000, navBlock: true },
      // Solid poured-concrete north & east load-bearing walls
      { id: 'wall_n', pos: [x, clearH / 2, z - hd + wt], half: [hw - 0.52, clearH / 2, wt], mat: 'dryConcrete', color: concreteTint, hp: 380, tier: 2, anchored: true, kind: 'wall', materialClass: 'concrete', structuralMaterial: 'concrete', supportRole: 'load_bearing', lazyFracture: true, fractureGrid: [2, 2], navBlock: true },
      { id: 'wall_e', pos: [x + hw - wt, clearH / 2, z], half: [wt, clearH / 2, hd - 0.52], mat: 'dryConcrete', color: concreteTint, hp: 380, tier: 2, anchored: true, kind: 'wall', materialClass: 'concrete', structuralMaterial: 'concrete', supportRole: 'load_bearing', lazyFracture: true, fractureGrid: [2, 2], navBlock: true },
      // West yard entrance jambs flanking a wide open 2.4 m doorway (z = -37.2 .. -34.8 open!)
      { id: 'wall_w_n', pos: [x - hw + wt, clearH / 2, z - 1.75], half: [wt, clearH / 2, 0.55], mat: 'dryConcrete', color: concreteTint, hp: 340, tier: 2, anchored: true, kind: 'wall', materialClass: 'concrete', structuralMaterial: 'concrete', supportRole: 'load_bearing', navBlock: true },
      { id: 'wall_w_s', pos: [x - hw + wt, clearH / 2, z + 1.75], half: [wt, clearH / 2, 0.55], mat: 'dryConcrete', color: concreteTint, hp: 340, tier: 2, anchored: true, kind: 'wall', materialClass: 'concrete', structuralMaterial: 'concrete', supportRole: 'load_bearing', navBlock: true },
      // South observation window bay: concrete knee-wall sill + header + shatterable glass pane
      { id: 'wall_s_sill', pos: [x, 0.52, z + hd - wt], half: [hw - 0.52, 0.52, wt], mat: 'dryConcrete', color: concreteTint, hp: 280, tier: 2, anchored: true, kind: 'wall', materialClass: 'concrete', structuralMaterial: 'concrete', supportRole: 'infill', lazyFracture: true, fractureGrid: [2, 1], navBlock: true },
      { id: 'wall_s_head', pos: [x, clearH - 0.34, z + hd - wt], half: [hw - 0.52, 0.34, wt], mat: 'dryConcrete', color: concreteDarkTint, hp: 300, tier: 2, anchored: false, kind: 'wall', materialClass: 'concrete', structuralMaterial: 'concrete', supportRole: 'load_bearing' },
      { id: 'glass_s', pos: [x, 1.84, z + hd - wt], half: [hw - 0.6, 0.78, 0.05], mat: 'glass', color: [0.48, 0.58, 0.64], hp: 18, tier: 0, anchored: false, kind: 'wall', materialClass: 'concrete', structuralMaterial: 'glass', supportRole: 'infill' },
      // Interior drywall control-room partition (shreds cleanly with rifles/shotguns/breaches!)
      { id: 'drywall_mid', pos: [x + 0.5, clearH / 2, z + 1.1], half: [0.1, clearH / 2 - 0.04, 1.05], mat: 'plaster', color: [0.74, 0.70, 0.63], hp: 55, tier: 0, anchored: true, kind: 'wall', materialClass: 'wood', structuralMaterial: 'drywall', supportRole: 'infill', lazyFracture: true, fractureGrid: [2, 2], navBlock: true },
      // Walkable poured-concrete roof lookout deck (top exact y = 3.6, navWalkable: true)
      { id: 'roof', pos: [x, roofCy, z], half: [hw + 0.2, slabHalfY, hd + 0.2], mat: 'dryConcrete', color: [0.7, 0.6, 0.48], hp: 440, tier: 2, anchored: false, kind: 'slab', impactRadius: 8.5, materialClass: 'concrete', structuralMaterial: 'concrete', supportRole: 'load_bearing', lazyFracture: true, fractureGrid: [2, 2], navWalkable: true },
      // Low concrete rooftop firing parapets (north edge left open for stair landing!)
      { id: 'para_w', pos: [x - hw, H + 0.5, z], half: [0.18, 0.5, hd], mat: 'dryConcrete', color: concreteDarkTint, hp: 260, tier: 2, anchored: false, kind: 'wall', materialClass: 'concrete', structuralMaterial: 'concrete', supportRole: 'infill', lazyFracture: true, fractureGrid: [2, 1] },
      { id: 'para_s', pos: [x, H + 0.5, z + hd], half: [hw, 0.5, 0.18], mat: 'dryConcrete', color: concreteDarkTint, hp: 260, tier: 2, anchored: false, kind: 'wall', materialClass: 'concrete', structuralMaterial: 'concrete', supportRole: 'infill', lazyFracture: true, fractureGrid: [2, 1] },
      { id: 'para_e', pos: [x + hw, H + 0.5, z], half: [0.18, 0.5, hd], mat: 'dryConcrete', color: concreteDarkTint, hp: 260, tier: 2, anchored: false, kind: 'wall', materialClass: 'concrete', structuralMaterial: 'concrete', supportRole: 'infill', lazyFracture: true, fractureGrid: [2, 1] },
      // Exterior concrete access ramp climbing onto the y = 3.6 rooftop lookout from the north apron
      { id: 'roof_stair', pos: [x, H / 2 - slabHalfY, z - hd - 0.2 - stairRun / 2], half: [stairLen / 2 + 0.15, 0.14, 1.0], mat: 'dryConcrete', color: concreteDarkTint, hp: 380, tier: 2, anchored: true, kind: 'catwalk', yaw: Math.PI / 2, roll: -stairAngle, materialClass: 'concrete', structuralMaterial: 'concrete', supportRole: 'load_bearing', navWalkable: true },
      // Volatile red fuel drum tucked inside the east pump bay
      { id: 'pump_drum', pos: [x + 1.8, 0.56, z - 1.1], half: [0.42, 0.56, 0.42], mat: 'paintRed', color: 0xcc2820, hp: 38, tier: 0, anchored: true, kind: 'hazard', hazardRadius: 7.5, hazardDamage: 210, materialClass: 'metal', structuralMaterial: 'timber', supportRole: 'infill' },
    ],
    links: [
      ['col_sw', 'roof'],
      ['col_se', 'roof'],
      ['col_nw', 'roof'],
      ['col_ne', 'roof'],
      ['wall_n', 'roof'],
      ['wall_e', 'roof'],
      ['wall_w_n', 'roof'],
      ['wall_w_s', 'roof'],
      ['col_sw', 'wall_s_head'],
      ['col_se', 'wall_s_head'],
      ['wall_s_head', 'roof'],
      ['wall_s_sill', 'glass_s'],
      ['drywall_mid', 'roof'],
      ['roof', 'para_w'],
      ['roof', 'para_s'],
      ['roof', 'para_e'],
      ['roof_stair', 'roof'],
    ],
    collapseThreshold: 0.52,
  };
}

/** Builds a destructible industrial sandbag checkpoint in the Pump Yard. */
function buildPumpCheckpointCluster(idx: number, x: number, z: number, yaw: number, withDrum: boolean): StructuralClusterSpec {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const pt = (lx: number, ly: number, lz: number): [number, number, number] => [
    x + lx * c + lz * s,
    ly,
    z - lx * s + lz * c,
  ];
  const paint = dye(DESERT_PALETTE.tins[idx % 6]!);
  const nodes: StructuralClusterSpec['nodes'] = [
    part('bags_main', 'wall', pt(0, 0.62, 0), [2.2, 0.62, 0.42], 'bags', [0.6, 0.47, 0.3], { hp: 140, anchored: true, yaw, supportRole: 'infill', navBlock: true }, g => sandbags(g, 2.2, 0.62, 0.42)),
    part('shield_side', 'wall', pt(-2.1, 0.95, -0.7), [0.16, 0.95, 0.95], 'tin', paint, { hp: 145, anchored: true, yaw, supportRole: 'infill', navBlock: true }, g => { g.push(0, 0, 0, Math.PI / 2); tin(g, 0.95, 0.95, 0.12, paint, idx); g.pop(); }),
    withDrum
      ? part('drum', 'hazard', pt(1.9, 0.56, -0.45), [0.4, 0.56, 0.4], 'tin', [0.6, 0.06, 0.03], { hp: 38, anchored: true, yaw, hazardRadius: 7.5, hazardDamage: 200, fuelSpill: 2.4, supportRole: 'infill' }, g => fuelDrum(g, 0.38, 1.12))
      : part('crate_side', 'wall', pt(1.8, 0.54, -0.45), [0.55, 0.54, 0.55], 'timber', DESERT_PALETTE.wood, { hp: 115, anchored: true, yaw, supportRole: 'infill', navBlock: true }, g => crate(g, 0.55, 0.54, 0.55, DESERT_PALETTE.wood, idx)),
  ];
  return {
    id: `pumpyard.checkpoint.${idx}`,
    tag: `pumpyard.checkpoint.${idx}`,
    kind: 'pumpCheckpoint',
    fracture: 'irregular',
    label: 'PUMP YARD CHECKPOINT',
    value: 26_000,
    nodes,
    collapseThreshold: 0.5,
  };
}

/** Decorative vertical iron maintenance ladder bolted to a sewer shaft wall. */
function wallLadder(k: Kit, x: number, y0: number, y1: number, z: number, facing: 'px' | 'nx' | 'pz' | 'nz'): void {
  const g = k.geo.use('steelDark');
  const railOff = 0.24;
  const rungCount = Math.max(4, Math.floor((y1 - y0) / 0.42));
  if (facing === 'pz' || facing === 'nz') {
    g.cyl(x - railOff, y0, z, x - railOff, y1, z, 0.03, 0.03, 5, false, false);
    g.cyl(x + railOff, y0, z, x + railOff, y1, z, 0.03, 0.03, 5, false, false);
    for (let i = 1; i <= rungCount; i++) {
      const ry = y0 + ((y1 - y0) * i) / (rungCount + 1);
      g.box(x, ry, z, railOff, 0.02, 0.02, FACE.all);
    }
  } else {
    g.cyl(x, y0, z - railOff, x, y1, z - railOff, 0.03, 0.03, 5, false, false);
    g.cyl(x, y0, z + railOff, x, y1, z + railOff, 0.03, 0.03, 5, false, false);
    for (let i = 1; i <= rungCount; i++) {
      const ry = y0 + ((y1 - y0) * i) / (rungCount + 1);
      g.box(x, ry, z, 0.02, 0.02, railOff, FACE.all);
    }
  }
}

/** A riveted water cistern: sun-faded paint, rust weeping from every seam, a hooped roof, a gauge, and green where it leaks. */
function cistern(k: Kit, x: number, z: number, r: number, h: number): void {
  const g = k.geo, seg = 28, at = wander(Math.round(x + z)), paint: Dye = z > -30 ? [0.5, 0.66, 0.6] : [0.78, 0.6, 0.38];
  g.use('dryConcrete').tint(0.84, 0.72, 0.56).lathe([r + 0.5, 0, r + 0.5, 0.5, r + 0.1, 0.62], x, 0, z, seg);
  // Courses of plate, each its own shade, with streaks run down from the seam above.
  const courses = 5;
  for (let j = 0; j < courses; j++) {
    const y0 = 0.5 + ((h - 0.5) * j) / courses, y1 = 0.5 + ((h - 0.5) * (j + 1)) / courses;
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2, v = 0.78 + 0.16 * at(i * 0.9 + j * 7), old = at(i * 1.3 + j * 3.1) > 0.35 || j === 0;
      g.use(old ? 'rust' : 'paintWhite');
      if (old) g.tint(v * 0.95, v * 0.78, v * 0.66); else g.tint(paint[0] * v, paint[1] * v, paint[2] * v);
      g.quad(x + Math.cos(a1) * r, y0, z + Math.sin(a1) * r, x + Math.cos(a0) * r, y0, z + Math.sin(a0) * r, x + Math.cos(a0) * r, y1, z + Math.sin(a0) * r, x + Math.cos(a1) * r, y1, z + Math.sin(a1) * r);
    }
    g.use('rust').tint(0.62, 0.5, 0.42).lathe([r, y1 - 0.1, r + 0.07, y1 - 0.07, r + 0.07, y1 + 0.07, r, y1 + 0.1], x, 0, z, seg);
  }
  g.use('rust').tint(0.72, 0.6, 0.5).lathe([r + 0.16, h - 0.05, r + 0.16, h + 0.1, r * 0.55, h + r * 0.2, 0.7, h + r * 0.27, 0.7, h + r * 0.27 + 0.4, 0.001, h + r * 0.27 + 0.42], x, 0, z, seg);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    k.beam(x + Math.cos(a) * (r + 0.1), h + 0.12, z + Math.sin(a) * (r + 0.1), x + Math.cos(a) * 0.8, h + r * 0.28, z + Math.sin(a) * 0.8, 0.05, 0.05, 'steelDark');
  }
  // Ladder and gauge on the side that faces the yard.
  const s = x < 0 ? 1 : -1, lx = x + s * (r + 0.14);
  g.use('steelDark').tint(0.8);
  for (const d of [-0.24, 0.24]) g.cyl(lx, 0.4, z + d, lx, h + 0.7, z + d, 0.03, 0.03, 5);
  for (let y = 0.7; y < h + 0.6; y += 0.36) g.box(lx, y, z, 0.02, 0.018, 0.24);
  g.use('plaster').tint(0.9, 0.86, 0.72).box(x + s * (r + 0.03), h * 0.52, z + 1.5, 0.05, h * 0.34, 0.16);
  g.tint(0.7, 0.1, 0.07).box(x + s * (r + 0.09), h * 0.3, z + 1.5, 0.02, h * 0.11, 0.07);
  g.tint(1);
  k.collidePrism(x, z, 0, h + 0.1, r + 0.08, 16, 'metal');
  for (let i = 0; i < 6; i++) { const a = at(i * 5.1) * 3.1; tuft(k, x + Math.cos(a) * (r + 0.7), z + Math.sin(a) * (r + 0.7), 0.5 + 0.3 * at(i), i + Math.round(h), 0, 0.9); }
}

/** A nodding pump, stopped at the top of its stroke. */
function pumpJack(k: Kit, x: number, z: number, yaw: number, tilt: number): void {
  const g = k.geo;
  k.push(x, 0, z, yaw);
  g.use('dryConcrete').tint(0.85, 0.72, 0.56).bevel(0, 0.14, 0, 3.1, 0.14, 0.95, 0.05);
  g.use('rust').tint(0.9, 0.72, 0.6);
  for (const s of [-1, 1]) { k.beam(-0.9, 0.25, s * 0.75, 0.1, 3.3, s * 0.12, 0.1, 0.1, 'rust'); k.beam(1.1, 0.25, s * 0.75, 0.1, 3.3, s * 0.12, 0.1, 0.1, 'rust'); }
  k.push(0.1, 3.4, 0, 0, tilt);
  g.use('paintYellow').tint(0.7, 0.56, 0.42).bevel(0.1, 0, 0, 2.7, 0.22, 0.17, 0.05);
  g.use('rust').tint(0.8).lathe([0.001, -0.2, 0.3, -0.2, 0.3, 0.2, 0.001, 0.2], 0, 0, 0, 10);
  g.use('paintYellow').tint(0.66, 0.5, 0.36);
  for (let i = -3; i <= 3; i++) g.bevel(2.75 + 0.16 * (9 - i * i) / 9, i * 0.22, 0, 0.16, 0.13, 0.2, 0.03);
  g.use('steelDark').tint(0.7).bevel(-2.3, -0.35, 0, 0.5, 0.42, 0.34, 0.08);
  k.pop();
  g.use('steelDark').tint(0.8).cyl(3.02, 0.2, 0, 3.02, 3.1 + tilt * 2.7, 0, 0.035, 0.035, 6);
  g.use('rust').tint(0.85).cyl(3.02, 0, 0, 3.02, 0.9, 0, 0.2, 0.17, 10);
  g.use('panel').tint(0.62, 0.56, 0.42).bevel(-2.2, 0.75, 0, 0.7, 0.5, 0.55, 0.06);
  g.use('steelDark').cyl(-1.3, 1, -0.5, -1.3, 1, -0.38, 0.62, 0.62, 14);
  g.tint(1);
  k.collide(0, 1.2, 0, 2.9, 1.2, 0.9, 'metal');
  k.pop();
}

/** Builds the surface Industrial Pump Yard: 4 giant cistern tanks, overhead pipes, tower pad & north dividing arch wall. */
function buildSurfacePumpYard(k: Kit, spec: MapSpec): void {
  const g = k.geo;

  // 1. Four Huge Solid Steel Water Cistern Tanks (landmarks flanking the yard)
  const cisterns: readonly [number, number, number, number][] = [
    [-34, -22, 5.2, 9.5],
    [-34, -44, 5.2, 10.5],
    [32, -22, 5.0, 9.5],
    [32, -44, 5.0, 10.5],
  ];
  for (const [cx, cz, r, h] of cisterns) {
    cistern(k, cx, cz, r, h);
    spec.plan?.blocks.push({ x0: cx - r, z0: cz - r, x1: cx + r, z1: cz + r });
  }

  // Pump machinery lumps beside the west & east tank banks
  machine(k, -25, 0, -22, Math.PI / 2, 3.2, 2.4, 2.0);
  machine(k, -25, 0, -44, Math.PI / 2, 3.2, 2.4, 2.0);
  machine(k, 23, 0, -22, -Math.PI / 2, 3.2, 2.4, 2.0);

  // 2. Overhead Industrial Steel Pipelines connecting tanks & spanning high above the yard (y = 6.2..7.2)
  pipe(k, [-34, 6.4, -22, -34, 6.4, -44], 0.48, 'steel', 7, 8, false);
  pipe(k, [32, 6.4, -22, 32, 6.4, -44], 0.48, 'steel', 7, 8, false);
  pipe(k, [-34, 7.2, -40, -14, 7.2, -40, -6, 7.2, -40], 0.42, 'rust', 6, 8, false);
  pipe(k, [32, 7.2, -40, 14, 7.2, -40, 6, 7.2, -40], 0.42, 'rust', 6, 8, false);
  pipe(k, [-28, 5.8, -16, 26, 5.8, -16], 0.36, 'steelDark', 8, 8, false);
  for (const px of [-26, 26]) {
    g.use('steelDark').cyl(px, 0, -16, px, 5.8, -16, 0.22, 0.2, 6, false, false);
    k.collide(px, 2.9, -16, 0.25, 2.9, 0.25, 'metal', false);
  }

  // 3. Flush Concrete Foundation Pad at exact PUMP_YARD.towerBase ([0, 0, -40]) for collapsing 18.5 m Water Tower!
  const [tx, , tz] = PUMP_YARD.towerBase;
  g.use('concreteDark').tint(0.75, 0.72, 0.66).box(tx, 0.025, tz, 5.4, 0.025, 5.4, FACE.py | FACE.sides);
  g.use('hazard').box(tx, 0.052, tz + 5.1, 5.2, 0.008, 0.32, FACE.py);
  g.use('hazard').box(tx, 0.052, tz - 5.1, 5.2, 0.008, 0.32, FACE.py);
  g.use('hazard').box(tx - 5.1, 0.052, tz, 0.32, 0.008, 4.8, FACE.py);
  g.use('hazard').box(tx + 5.1, 0.052, tz, 0.32, 0.008, 4.8, FACE.py);
  g.use('steelDark');
  for (const sx of [-3.6, 3.6]) {
    for (const sz of [-3.6, 3.6]) {
      g.bevel(tx + sx, 0.06, tz + sz, 0.55, 0.06, 0.55, 0.02);
    }
  }
  g.tint(1);

  // 4. North Dividing Wall at z = -56 with Central Street Arch (x = -8..+8, h = 6.2 m — OPEN for nav, blocked by fallen tower!)
  //    and Eastern Convoy Bypass Road Gateway (x = +41..+62 — open canyon exit so exfil technicals never clip concrete).
  k.wall(-76, WALL_NORTH_Z, -8, WALL_NORTH_Z, 0, 7.6, {
    mat: 'dryConcrete',
    backing: 'dryConcrete',
    thick: 1.6,
    bay: 10,
    back: true,
    pilasters: true,
  });
  k.wall(8, WALL_NORTH_Z, 41, WALL_NORTH_Z, 0, 7.6, {
    mat: 'dryConcrete',
    backing: 'dryConcrete',
    thick: 1.6,
    bay: 10,
    back: true,
    pilasters: true,
  });
  k.wall(62, WALL_NORTH_Z, 76, WALL_NORTH_Z, 0, 7.6, {
    mat: 'dryConcrete',
    backing: 'dryConcrete',
    thick: 1.6,
    bay: 7,
    back: true,
    pilasters: true,
  });
  k.block('dryConcrete', -8.6, 6.2, WALL_NORTH_Z - 1.0, 8.6, 8.0, WALL_NORTH_Z + 1.0, 0.12);
  g.use('hazard').box(0, 6.42, WALL_NORTH_Z + 1.04, 7.8, 0.22, 0.02, FACE.pz);
  g.use('hazard').box(0, 6.42, WALL_NORTH_Z - 1.04, 7.8, 0.22, 0.02, FACE.nz);
  for (const side of [-1, 1] as const) {
    k.block('steelDark', side * 8.4 - 0.5, 0, WALL_NORTH_Z - 1.15, side * 8.4 + 0.5, 8.2, WALL_NORTH_Z + 1.15, 0.08);
  }
  // Flanking steel gateway piers framing the open Eastern Convoy Bypass Road (x = 41..62)
  for (const gx of [40.8, 62.2]) {
    k.block('steelDark', gx - 0.6, 0, WALL_NORTH_Z - 1.15, gx + 0.6, 7.8, WALL_NORTH_Z + 1.15, 0.08);
    g.use('hazard').box(gx, 4.2, WALL_NORTH_Z + 1.18, 0.52, 0.4, 0.02, FACE.pz);
    g.use('hazard').box(gx, 4.2, WALL_NORTH_Z - 1.18, 0.52, 0.4, 0.02, FACE.nz);
  }
  spec.plan?.walls.push(
    { ax: -76, az: WALL_NORTH_Z, bx: -8, bz: WALL_NORTH_Z, half: 0.8 },
    { ax: 8, az: WALL_NORTH_Z, bx: 41, bz: WALL_NORTH_Z, half: 0.8 },
    { ax: 62, az: WALL_NORTH_Z, bx: 76, bz: WALL_NORTH_Z, half: 0.8 },
  );
  spec.plan?.gates.push(
    { x: 0, z: WALL_NORTH_Z, yaw: 0, w: 16, bay: true },
    { x: 51.5, z: WALL_NORTH_Z, yaw: 0, w: 20, bay: false },
  );

  // 5. Enterable Poured-Concrete Pump Control Station & Sandbag Checkpoints
  spec.cluster(buildPumpControlShackCluster());
  spec.plan?.blocks.push({ x0: 16.8, z0: -38.6, x1: 23.2, z1: -33.4 });
  spec.plan?.decks.push({ x0: 16.6, z0: -38.8, x1: 23.4, z1: -33.2 });

  spec.cluster(buildPumpCheckpointCluster(0, -14, -18, 0.1, false));
  spec.cluster(buildPumpCheckpointCluster(1, -12, -48, 0.18, true));
  spec.cluster(buildPumpCheckpointCluster(2, 16, -48, -0.22, false));

  // Single isolated explosive drum near south-east yard flank
  spec.barrels(14, 0, -24, 1);

  // Pump jacks, and what the leaks grow.
  pumpJack(k, -21, -33.5, 1.35, 0.3);
  pumpJack(k, 25.4, -28.6, -1.75, -0.24);
  for (const [x, z, h] of [[-27.6, -28.6, 7.4], [-29, -36.6, 6], [25.6, -51.6, 6.8], [40.6, -33, 7.8], [-42.6, -33.4, 7], [-22.8, -52.6, 5.4]] as const) {
    palm(k, x, z, h, Math.round(x * 3 + z), 0);
    for (let i = 0; i < 4; i++) tuft(k, x + Math.cos(i * 1.7) * 1.1, z + Math.sin(i * 1.7) * 1.1, 0.6, i + Math.round(x), 0, 0.9);
  }
  for (const [x, z] of [[-28.4, -26], [27, -40.4]] as const) {
    k.geo.use('steelDark').tint(0.16, 0.2, 0.2).cyl(x, 0.02, z, x, 0.034, z, 1.9, 1.9, 20, false, true);
    k.geo.use('sand').tint(0.42, 0.3, 0.2).cyl(x, 0.012, z, x, 0.028, z, 2.6, 2.6, 20, false, true);
  }
  for (const [i, x] of [-66, -52, -38, -24, 16, 30].entries()) {
    put(k.geo, 'plaster', x, 4.6, WALL_NORTH_Z + 1.04, 0, g => hanging(g, 0.9, 1.7, DESERT_PALETTE.dyes[i % 3]!, DESERT_PALETTE.dyes[3]!, i));
    bank(k, x + 5, WALL_NORTH_Z + 0.8, 0, 1, 4.6, 2.2, 0.8);
  }
  for (const [x, z, r] of [[-46, -18, 1.4], [44, -52, 1.7], [-47.5, -26, 0.9], [45.5, -20, 1.2]] as const) boulder(k, x, z, r, 500 + Math.round(x), { y: 0 });

  // Industrial overhead floodlight masts illuminating the Pump Yard (3 baked lights)
  k.mast(-24, -16, 0, 9.5, -0.5, 'orange', 52, 28);
  k.mast(24, -48, 0, 9.5, 2.6, 'orange', 52, 28);
  k.light(0, 12, -36, DESERT_PALETTE.dawnWarm, 48, 32);
}

/**
 * Builds the Extended 50 m Multi-Chamber Vaulted Dark Storm Sewer at y = -5.5 (ceiling y = -1.2):
 *   1. South Entry Sump Chamber (`z = -25.5..-38.0`, x = -3.8..+3.8) with drop pit beside [-14, 0, -28] & wall ladder.
 *   2. Central Cistern Ambush Gallery (`z = -38.0..-64.0`, width 14 m: x = -7.0..+7.0) with 6 concrete pillars,
 *      twin drainage sluice alcoves, iron catwalk grate strips, and 4 low waist-high cover baffles!
 *   3. North Conduit & Exit Shaft (`z = -64.0..-83.0`) through PUMP_YARD.sewerExitBottom ([0, -5.5, -78])
 *      climbing west via wide steel grate exit ramp (+ wall ladder) cleanly up to HIGH_TERRACES.sewerExitTop ([0, 0, -81]).
 */
function buildDarkStormSewer(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const dp = SEWER_DROP_PIT; // x: -13.0..-4.8, z: -30.2..-25.8
  const ep = SEWER_EXIT_PIT; // x: 0.5..9.1, z: -82.9..-79.1
  const slabUnderY = -0.8; // underside of y = 0 ground slab
  const dropZ = PUMP_YARD.sewerDropPos[2]; // -28
  const exitZ = PUMP_YARD.sewerExitTop[2]; // -81

  // --- 1. Sewer Entry Drop Shaft & Sloping Ramp (beside PUMP_YARD.sewerDropPos = [-14, 0, -28]) ---
  g.use('hazard').box(dp.x0 - 0.8, 0.025, dropZ, 0.75, 0.01, 2.2, FACE.py);
  k.rail([dp.x0, 0, dp.z0, dp.x1, 0, dp.z0, dp.x1, 0, dp.z1, dp.x0, 0, dp.z1], 1.0, 2.2);
  // Broken tilted heavy iron grate propped up on south rim of drop pit
  k.push(-9.0, 0.9, dp.z1 + 0.35, 0.12, 0, 0.55);
  g.use('grate').tint(0.7).bevel(0, 0, 0, 1.8, 0.06, 1.4, 0.02);
  g.use('rust').bevel(0, 0, -1.4, 1.85, 0.1, 0.08, 0.02);
  g.use('rust').bevel(0, 0, 1.4, 1.85, 0.1, 0.08, 0.02);
  g.tint(1);
  k.pop();

  // Sloping concrete entry ramp from (-13.0, 0, -28) east down to (-2.5, -5.5, -28) (run = 10.5 m, ny = 0.886)
  k.ramp(dp.x0, dropZ, 0, -2.5, dropZ, SEWER_Y, 4.4, 'concreteDark', 0.55, false);
  // Wall maintenance ladder bolted beside drop shaft north cheek
  wallLadder(k, -12.1, SEWER_Y, 0.0, dp.z0 + 0.08, 'pz');

  // Enclosing shaft cheek walls & under-ramp backing
  k.block('concreteDark', -13.4, SEWER_Y, dp.z0 - 0.5, -3.8, 0.15, dp.z0, 0.04);
  k.block('concreteDark', -13.4, SEWER_Y, dp.z1, -3.8, 0.15, dp.z1 + 0.5, 0.04);
  k.block('concreteDark', -13.6, SEWER_Y - 0.4, dp.z0 - 0.2, -13.0, -0.35, dp.z1 + 0.2, 0.04);

  // --- 2. Continuous Walkable Floors across all 3 Chambers (exact y = -5.5) ---
  // Chamber 1 (South Entry Sump: z = -38 .. -25.5) + Chamber 3 (North Conduit: z = -83 .. -64)
  k.floor('concreteDark', -4.2, -38.2, 4.2, -25.5, SEWER_Y, 0.8, 4);
  // Chamber 2 (Wide 14 m Central Cistern Ambush Gallery: x = -7.2 .. +7.2, z = -64 .. -38)
  k.floor('concreteDark', -7.2, -64.2, 7.2, -37.8, SEWER_Y, 0.8, 5);
  // Chamber 3 (North Conduit + East Exit Chamber: x = -4.2..+4.2 for z = -83..-64, plus x = +4.0..+13.2 for z = -83..-74)
  k.floor('concreteDark', -4.2, -83.2, 4.2, -63.8, SEWER_Y, 0.8, 4);
  k.floor('concreteDark', 4.0, -83.2, 13.2, -74.0, SEWER_Y, 0.8, 4);

  // Shallow dark storm-water trough down the 55 m tunnel centerline (flush visual strip at y = -5.485)
  g.use('asphalt').tint(0.12, 0.16, 0.20).slab(0, SEWER_Y + 0.015, -54.0, 1.35, 0.01, 27.5, 6, FACE.py);
  // Wet iron catwalk grate strips running along the flanks of the wide Central Cistern Gallery (x = ±5.4)
  g.use('grate').tint(0.55);
  g.slab(-5.4, SEWER_Y + 0.02, -51.0, 1.1, 0.015, 12.2, 4, FACE.py);
  g.slab(5.4, SEWER_Y + 0.02, -51.0, 1.1, 0.015, 12.2, 4, FACE.py);
  g.tint(1);

  // --- 3. Enclosing Perimeter Walls Sealing all 3 Chambers up to slabUnderY (-0.8) ---
  // Chamber 1 South end wall & side walls
  k.block('concreteDark', -4.2, SEWER_Y, -25.8, 4.2, slabUnderY, -25.2, 0.04);
  k.block('concreteDark', -4.4, SEWER_Y, -38.2, -3.8, slabUnderY, dp.z0, 0.04);
  k.block('concreteDark', 3.8, SEWER_Y, -38.2, 4.4, slabUnderY, -25.5, 0.04);

  // Chamber 2 Wide Central Cistern Gallery shoulder & side walls (x = -7.0 .. +7.0, z = -64 .. -38)
  k.block('concreteDark', -7.6, SEWER_Y, -38.4, -3.8, slabUnderY, -37.8, 0.04);
  k.block('concreteDark', 3.8, SEWER_Y, -38.4, 7.6, slabUnderY, -37.8, 0.04);
  k.block('concreteDark', -7.6, SEWER_Y, -64.2, -7.0, slabUnderY, -38.0, 0.04);
  k.block('concreteDark', 7.0, SEWER_Y, -64.2, 7.6, slabUnderY, -38.0, 0.04);
  k.block('concreteDark', -7.6, SEWER_Y, -64.4, -3.8, slabUnderY, -63.8, 0.04);
  k.block('concreteDark', 3.8, SEWER_Y, -64.4, 7.6, slabUnderY, -63.8, 0.04);

  // Chamber 3 North Conduit & Exit Sump Room walls
  k.block('concreteDark', -4.4, SEWER_Y, -83.4, -3.8, slabUnderY, -64.0, 0.04);
  k.block('concreteDark', 3.8, SEWER_Y, -74.2, 4.4, slabUnderY, -64.0, 0.04);
  k.block('concreteDark', 3.8, SEWER_Y, -74.2, 13.4, slabUnderY, -73.6, 0.04);
  k.block('concreteDark', 13.0, SEWER_Y, -83.4, 13.6, slabUnderY, -73.8, 0.04);
  // North end wall sealing both north tunnel & exit ramp pit (z = -83.4 .. -82.9)
  k.block('concreteDark', -4.2, SEWER_Y, ep.z0 - 0.5, 13.5, 0.15, ep.z0, 0.04);

  // --- 4. Dark Vaulted Ceiling Liner (y = -1.2) + Concrete Arches + Twin Sluice Alcoves ---
  g.use('concreteDark').tint(0.42);
  g.slab(0, SEWER_CEIL, -31.8, 3.9, 0.06, 6.4, 4, FACE.ny);
  g.slab(0, SEWER_CEIL, -51.0, 7.1, 0.06, 13.2, 6, FACE.ny);
  g.slab(0, SEWER_CEIL, -73.5, 3.9, 0.06, 9.6, 5, FACE.ny);
  g.slab(8.5, SEWER_CEIL, -78.5, 4.6, 0.06, 4.5, 4, FACE.ny);
  // Twin decorative iron drainage sluice gates recessed on east & west Central Gallery walls
  for (const side of [-1, 1] as const) {
    for (const sz of [-45, -57]) {
      g.use('steelDark').bevel(side * 6.92, SEWER_Y + 1.55, sz, 0.14, 1.55, 2.2, 0.04);
      g.use('grate').tint(0.35).box(side * 6.84, SEWER_Y + 1.45, sz, 0.05, 1.25, 1.75, side > 0 ? FACE.nx : FACE.px);
    }
  }
  g.tint(1);

  // 6 Heavy Concrete Structural Pillars down the 14 m Central Cistern Gallery (x = ±3.8 at z = -44, -51, -58)
  for (const pz of [-44, -51, -58]) {
    for (const side of [-1, 1] as const) {
      k.block('concrete', side * 3.8 - 0.42, SEWER_Y, pz - 0.42, side * 3.8 + 0.42, SEWER_CEIL, pz + 0.42, 0.06);
    }
    // Overhead vaulted transverse rib beam spanning the 14 m gallery
    g.use('concreteDark').tint(0.55).bevel(0, SEWER_CEIL - 0.22, pz, 7.0, 0.24, 0.34, 0.05);
  }
  // Overhead rib arches in south & north conduits (visual only)
  for (const rz of [-33, -68, -75]) {
    g.use('concreteDark').tint(0.55).bevel(0, SEWER_CEIL - 0.22, rz, 3.8, 0.24, 0.32, 0.05);
  }
  g.tint(1);

  // 4 Waist-High Tactical Concrete Cover Baffles inside the Central Cistern Gallery (h = 1.15 m)
  // Staggered across the 7.6 m center aisle so a 10-man Thermal-Vision firefight has rich cover & flanking!
  for (const [bx, bz] of [
    [-1.6, -42],
    [1.8, -48],
    [-1.8, -54],
    [1.6, -60],
  ] as const) {
    k.block('concreteDark', bx - 1.15, SEWER_Y, bz - 0.26, bx + 1.15, SEWER_Y + 1.15, bz + 0.26, 0.04);
  }

  // 2 Destructible Wooden Barricades tucked in the gallery flank lanes
  for (const [idx, sx, sz] of [
    [0, -5.2, -46],
    [1, 5.2, -56],
  ] as const) {
    spec.cluster({
      id: `sewer.cover.${idx}`,
      tag: `sewer.cover.${idx}`,
      kind: 'sewerCover',
      label: 'SEWER BARRICADE',
      value: 14_000,
      nodes: [
        { id: 'plank_wall', pos: [sx, SEWER_Y + 0.62, sz], half: [1.25, 0.62, 0.24], mat: 'plywood', color: 0x7c6244, hp: 115, tier: 0, anchored: true, kind: 'wall', materialClass: 'wood', structuralMaterial: 'timber', supportRole: 'infill', navBlock: true },
        { id: 'crate', pos: [sx - Math.sign(sx) * 0.9, SEWER_Y + 0.48, sz - 0.55], half: [0.46, 0.48, 0.46], mat: 'plywood', color: 0x6f563a, hp: 105, tier: 0, anchored: true, kind: 'wall', materialClass: 'wood', structuralMaterial: 'timber', supportRole: 'infill', navBlock: true },
      ],
      collapseThreshold: 0.5,
    });
  }

  // Dripping overhead rusted drainage pipes along upper walls
  pipe(k, [-3.3, -1.9, -31.0, -3.3, -1.9, -38.0], 0.22, 'rust', 6, 6, false);
  pipe(k, [-6.5, -1.9, -38.5, -6.5, -1.9, -63.5], 0.26, 'rust', 8, 6, false);
  pipe(k, [6.5, -1.9, -38.5, 6.5, -1.9, -63.5], 0.26, 'rust', 8, 6, false);
  pipe(k, [-3.3, -1.9, -64.5, -3.3, -1.9, -82.0], 0.22, 'rust', 7, 6, false);

  // Sparse dim red/amber safety strips & only 4 dim underground bulbs (genuinely dark for Thermal Vision `T`!)
  for (const [lx, lz, col, inten] of [
    [0, -31, 0xff4c22, 6.5],
    [-4.2, -46, 0xff421e, 7.0],
    [4.2, -59, 0xff421e, 7.0],
    [10.8, -79, 0xff7a28, 9.5],
  ] as const) {
    g.use('steelDark').bevel(lx, SEWER_CEIL - 0.14, lz, 0.22, 0.1, 0.22, 0.02);
    g.use(col === 0xff7a28 ? 'emissiveOrange' : 'emissiveRed').box(lx, SEWER_CEIL - 0.26, lz, 0.14, 0.06, 0.14, FACE.all);
    k.light(lx, SEWER_CEIL - 0.85, lz, col, inten, 9.0);
  }
  // Faint red horizontal safety strips along Central Gallery walls (visual guide without flooding ambient light)
  g.use('emissiveRed');
  g.box(-6.94, SEWER_Y + 2.4, -51, 0.03, 0.05, 11.5, FACE.px);
  g.box(6.94, SEWER_Y + 2.4, -51, 0.03, 0.05, 11.5, FACE.nx);

  // --- 5. Wide Steel Grate Exit Ramp climbing WEST from (11.0, -5.5, -81) up to (0.5, 0, -81) beside sewerExitTop [0, 0, -81] ---
  // Run = 10.5 m, rise = 5.5 m -> ny = 0.886 >> 0.68! Width = 3.8 m (z = -82.9 .. -79.1).
  k.ramp(11.0, exitZ, SEWER_Y, ep.x0, exitZ, 0, 3.8, 'grate', 0.45, false);
  // Decorative maintenance escape ladder bolted on the north shaft wall beside the exit ramp
  wallLadder(k, 1.5, SEWER_Y, 0.0, ep.z0 + 0.08, 'pz');

  // Retaining wall separating exit ramp pit from deep exit room (z = -79.1 .. -78.65, x = 0.5 .. 9.1)
  k.block('concreteDark', ep.x0, SEWER_Y, ep.z1, ep.x1, 0.15, ep.z1 + 0.45, 0.04);
  // Retaining lip along east wall of exit pit at surface
  k.block('concreteDark', ep.x1, -0.8, ep.z0, ep.x1 + 0.4, 0.15, ep.z1 + 0.4, 0.03);
  // Surface guardrails on north, south & east rims (west rim at x = 0.5 stays wide open onto [0, 0, -81]!)
  k.rail([ep.x0, 0, ep.z0, ep.x1, 0, ep.z0, ep.x1, 0, ep.z1, ep.x0, 0, ep.z1], 1.0, 2.2);
  // Hazard stripe & amber exit beacon at HIGH_TERRACES.sewerExitTop [0, 0, -81] (5th sewer light; total 8 in pumpyard.ts)
  g.use('hazard').box(ep.x0 - 0.75, 0.025, exitZ, 0.65, 0.01, 2.0, FACE.py);
  g.use('emissiveOrange').box(ep.x0 + 0.2, 1.05, ep.z0 - 0.08, 0.18, 0.18, 0.12, FACE.all);
  k.light(0, 2.2, exitZ, DESERT_PALETTE.dawnAmber, 22, 12);
}

export function authorDesertPumpYard(k: Kit, spec: MapSpec): void {
  levellable(k, spec, () => buildSurfacePumpYard(k, spec));
  buildDarkStormSewer(k, spec);
}
