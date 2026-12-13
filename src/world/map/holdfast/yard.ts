/**
 * The shipyard: the stacks with their crane aisle, the gantry crane and its cab, the quay apron and road, the quay crane, the Slip, the
 * destructible boat shed, the cannery, the harbour wall and the flak tower, plus lived-in dockside dressing. Training and sniper stacks keep their
 * measured climb faces. Bonded freight can be toppled from the aisle or brought down from above.
 */
import { PLACES } from '../../../campaign/missions/foreclosure.places';
import {
  buildBarracksCluster,
  buildBoatShedCluster,
  buildCanneryCluster,
  buildContainerCluster,
  buildMunitionsShedCluster,
  buildQuayCraneCluster,
  buildStaircaseCluster,
  buildWatchtowerCluster,
  type StructuralClusterSpec,
} from '../../destruction';
import { FACE } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import { container, pipe, truck } from '../../kit/props';
import { stencil } from '../../kit/stencil';
import { Site } from '../outpost/site';
import type { MapSpec } from '../spec';
import {
  bollard, brazier, bulbs, cableSpool, drumCluster, flag, hull, lobsterCages, palletStack,
  rustedSkiff, utilityPole, wireSpan,
} from './props';
import { freightStack, loadGantry } from './demolition';
import { dockworks } from './dockworks';
import { slipGarages } from './garage';
import { clearOf } from './town';
import {
  AISLE, APRON, BARRACKS, BOX, CANNERY, CHIMNEY, DYES, E1_STAIR, FLAK, GANTRY, HARBOUR, HARBOUR_STAIRS, LEVEL, QUAY_CRANE,
  QUAY_ROAD, type Rgb, SEA, SHED, SLIP, SLIP_RAMPS, type Stack, STACKS, stack, stackTop, WEST_X,
} from './plan';

/** Painted containers: the colours a port collects. */
const BOXES: readonly Rgb[] = [
  [0.62, 0.18, 0.12], [0.1, 0.3, 0.55], [0.7, 0.5, 0.08], [0.14, 0.42, 0.26], [0.7, 0.34, 0.08], [0.14, 0.44, 0.48], [0.46, 0.46, 0.48],
  [0.42, 0.2, 0.38], [0.6, 0.58, 0.52],
];

// -------------------------------------------------------------------------------------------------
// The stacks
// -------------------------------------------------------------------------------------------------

function block(k: Kit, site: Site, s: Stack): void {
  if (s.id === 'C1' || s.id === 'C2' || s.id === 'E2' || s.id === 'gap') {
    site.spec.cluster(freightStack(s, BOXES, k.rng));
    site.plan.blocks.push({ x0: s.x0, z0: s.z0, x1: s.x1, z1: s.z1 });
    return;
  }
  const top = stackTop(s);
  const build = () => k.collide((s.x0 + s.x1) / 2, top / 2, (s.z0 + s.z1) / 2, (s.x1 - s.x0) / 2, top / 2, (s.z1 - s.z0) / 2, 'metal');
  if (s.noClimb) k.noClimb(build);
  else build();
  site.plan.blocks.push({ x0: s.x0, z0: s.z0, x1: s.x1, z1: s.z1 });
  // The boxes: along their length, then across, then up. Only those on a face or on top are drawn.
  const len = s.along === 'x' ? s.x1 - s.x0 : s.z1 - s.z0, wide = s.along === 'x' ? s.z1 - s.z0 : s.x1 - s.x0;
  const nA = Math.max(1, Math.round(len / BOX.l)), nC = Math.max(1, Math.round(wide / BOX.w));
  const stepA = nA > 1 ? (len - BOX.l) / (nA - 1) : 0, stepC = wide / nC;
  for (let lv = 0; lv < s.levels; lv++) {
    for (let a = 0; a < nA; a++) {
      for (let c = 0; c < nC; c++) {
        const face = a === 0 || a === nA - 1 || c === 0 || c === nC - 1;
        if (!face && lv < s.levels - 1) continue;
        const u = BOX.l / 2 + a * stepA, v = (c + 0.5) * stepC;
        const tint = BOXES[Math.floor(k.rng() * BOXES.length)]!;
        if (s.along === 'x') container(k, s.x0 + u, lv * BOX.h, s.z0 + v, 0, tint, false);
        else container(k, s.x0 + v, lv * BOX.h, s.z0 + u, Math.PI / 2, tint, false);
      }
    }
  }
}

/** The chimney between the halves of B: a climbable liner just proud of each face, the blocks themselves refusing the climb. */
function chimney(k: Kit): void {
  const top = stackTop(stack('Bw')), h = top / 2, zc = (CHIMNEY.z0 + CHIMNEY.z1) / 2, hz = (CHIMNEY.z1 - CHIMNEY.z0) / 2;
  k.collide(CHIMNEY.x0 + 0.015, h, zc, 0.015, h, hz, 'metal', false);
  k.collide(CHIMNEY.x1 - 0.015, h, zc, 0.015, h, hz, 'metal', false);
  // Hand marks: someone has painted rungs on the doors.
  const g = k.geo.use('paintWhite').tint(0.95, 0.84, 0.3);
  for (let y = 1.2; y < top; y += 1.3) {
    g.box(CHIMNEY.x0 + 0.04, y, zc, 0.01, 0.05, 0.5, FACE.px);
    g.box(CHIMNEY.x1 - 0.04, y + 0.65, zc, 0.01, 0.05, 0.5, FACE.nx);
  }
  g.tint(1);
}

/** The west chimney stays climbable through the mission, until the final pressure front. */
function gantry(k: Kit, site: Site): void {
  const { z0, z1, x0, x1, under, deck, leg, east, cab } = GANTRY, zc = (z0 + z1) / 2, hz = (z1 - z0) / 2;
  // Keep each liner one continuous climb face, including during nav sampling.
  const plates = [[leg.x0, leg.gap0], [leg.gap1, leg.x1]] as const;
  site.spec.cluster({
    kind: 'chimney', tag: 'gantry.chimney', label: 'GANTRY LIFT SHAFT',
    navProxies: plates.map(([a, b]) => k.collide((a + b) / 2, deck / 2, zc, (b - a) / 2, deck / 2, hz, 'metal')),
    nodes: plates.map(([a, b], i) => ({
      id: 'guide.' + i, kind: 'column', mat: 'steel', color: [0.62, 0.5, 0.2],
      pos: [(a + b) / 2, deck / 2, zc], half: [(b - a) / 2, deck / 2, hz],
      sweepOnly: true, tier: 2, hp: 420, anchored: true, breakup: 'sheet',
    })),
  });

  // Destructible Gantry Crane superstructure (Tier 2 — Frame ordnance / Howitzer / Nuke topples it across the aisle).
  const e1 = stackTop(stack('E1'));
  const eastX = (east.x0 + east.x1) / 2;
  const eastHalfX = (east.x1 - east.x0) / 2;
  const eastSpan = under - e1;
  const girderY = (under + deck) / 2;
  const girderHalfY = (deck - under) / 2;
  const cabX = (cab.x0 + cab.x1) / 2;
  const cabHalfX = (cab.x1 - cab.x0) / 2;
  const cabH = 3.0;
  const hx = (AISLE.x0 + AISLE.x1) / 2;

  const cluster: StructuralClusterSpec = {
    tag: 'gantryCrane',
    kind: 'gantryCrane',
    label: 'GANTRY CRANE',
    value: 520_000,
    collapseThreshold: 0.45,
    nodes: [
      // Anchored west collar on the west chimney leg & anchored east leg on stack E1.
      { id: 'west_collar', pos: [leg.x1 + 0.9, under - 1.5, zc], half: [0.9, 1.5, hz], mat: 'paintYellow', hp: 420, tier: 2, anchored: true, kind: 'column' },
      { id: 'east_leg_low', pos: [eastX, e1 + eastSpan * 0.25, zc], half: [eastHalfX, eastSpan * 0.25, hz], mat: 'paintYellow', hp: 420, tier: 2, anchored: true, kind: 'column' },
      { id: 'east_leg_high', pos: [eastX, e1 + eastSpan * 0.75, zc], half: [eastHalfX, eastSpan * 0.25, hz], mat: 'paintYellow', hp: 420, tier: 2, anchored: false, kind: 'column' },

      // West counterweight & tail girder over the west road.
      { id: 'girder_tail', pos: [(x0 + leg.x0) / 2, girderY, zc], half: [(leg.x0 - x0) / 2, girderHalfY, hz], mat: 'steelDark', hp: 380, tier: 2, anchored: false, kind: 'craneBoom', impactRadius: 11, impactDamage: 320 },
      { id: 'counterweight', pos: [x0 + 2.0, under - 1.4, zc], half: [1.8, 1.4, 1.6], mat: 'concreteDark', hp: 380, tier: 2, anchored: false, kind: 'slab', impactRadius: 10, impactDamage: 340 },

      // Walkable girder deck spans (top at y = GANTRY.deck = 22 m for the parkour climb into the cab).
      { id: 'girder_west', pos: [(leg.x1 + 29.9) / 2, girderY, zc], half: [(29.9 - leg.x1) / 2, girderHalfY, hz], mat: 'steelDark', hp: 450, tier: 2, anchored: false, kind: 'craneBoom', impactRadius: 12, impactDamage: 360 },
      { id: 'girder_mid', pos: [(29.9 + 45.9) / 2, girderY, zc], half: [(45.9 - 29.9) / 2, girderHalfY, hz], mat: 'steelDark', hp: 450, tier: 2, anchored: false, kind: 'craneBoom', impactRadius: 13, impactDamage: 400 },
      { id: 'girder_east', pos: [(45.9 + x1) / 2, girderY, zc], half: [(x1 - 45.9) / 2, girderHalfY, hz], mat: 'steelDark', hp: 450, tier: 2, anchored: false, kind: 'craneBoom', impactRadius: 14, impactDamage: 420, keyNode: true },

      // Operator cab over the stacks (open east/west doorways so the player runs straight in for the Sabot).
      { id: 'cab_north', pos: [cabX, deck + cabH / 2, cab.z0 + 0.14], half: [cabHalfX, cabH / 2, 0.14], mat: 'paintYellow', hp: 180, tier: 1, anchored: false, kind: 'wall' },
      { id: 'cab_south', pos: [cabX, deck + cabH / 2, cab.z1 - 0.14], half: [cabHalfX, cabH / 2, 0.14], mat: 'paintYellow', hp: 180, tier: 1, anchored: false, kind: 'wall' },
      { id: 'cab_roof', pos: [cabX, deck + cabH + 0.12, zc], half: [cabHalfX + 0.2, 0.12, (cab.z1 - cab.z0) / 2 + 0.2], mat: 'paintYellow', hp: 200, tier: 1, anchored: false, kind: 'roof', impactRadius: 7 },

      // Hanging crane hook block suspended over the Crane Aisle.
      { id: 'hook_block', pos: [hx, 14.0, zc], half: [0.65, 0.65, 0.55], mat: 'hazard', hp: 220, tier: 2, anchored: false, kind: 'craneBoom', impactRadius: 8, impactDamage: 280 },
    ],
    links: [
      ['west_collar', 'girder_tail'],
      ['girder_tail', 'counterweight'],
      ['west_collar', 'girder_west'],
      ['girder_west', 'girder_mid'],
      ['girder_mid', 'cab_north'],
      ['girder_mid', 'cab_south'],
      ['cab_north', 'cab_roof'],
      ['cab_south', 'cab_roof'],
      ['east_leg_low', 'east_leg_high'],
      ['east_leg_high', 'girder_east'],
      ['girder_east', 'hook_block'],
    ],
  };
  site.spec.cluster(loadGantry(cluster));
  k.light(hx, 14, zc + 8.5, 0xffbd69, 85, 14);
  k.light(cabX, deck + 2.4, zc, 'white', 10, 7);
  site.plan.decks.push({ x0, z0, x1, z1 });
}

function stacks(k: Kit, site: Site): void {
  for (const s of STACKS) block(k, site, s);
  chimney(k);
  // The first climb, lit from Crane Street, a ladder of painted rungs up A's face where people go up.
  const a = stack('A'), lx = (CHIMNEY.x0 + CHIMNEY.x1) / 2 - 5;
  k.light(lx, 4, a.z1 + 3, 'orange', 26, 12);
  const rg = k.geo.use('paintWhite').tint(0.95, 0.84, 0.3);
  for (let y = 0.8; y < stackTop(a); y += 0.9) rg.box(lx, y, a.z1 + 0.04, 0.5, 0.05, 0.01, FACE.pz);
  rg.tint(1);
  gantry(k, site);
  const g = k.geo;
  // Destructible Tier-1 steel stairs up E1's east face in the lane, with landing onto E1's top (navProxy keeps sniper nests reachable).
  const top = stackTop(stack('E1')), sx = (E1_STAIR.x0 + E1_STAIR.x1) / 2;
  site.spec.cluster(buildStaircaseCluster(
    { ax: sx, y0: 0, az: E1_STAIR.foot, bx: sx, y1: top, bz: E1_STAIR.top, width: E1_STAIR.x1 - E1_STAIR.x0 },
    {
      tag: 'stairs.stackE1',
      mat: 'steel',
      landing: {
        pos: [sx - 0.05, top - 0.12, E1_STAIR.top - 1.25],
        half: [(E1_STAIR.x1 - E1_STAIR.x0) / 2 + 0.05, 0.12, 1.25],
        mat: 'grate',
      },
      navPhysics: k.physics,
      tier: 1,
      label: 'STACK E1 STAIRWAY',
    },
  ));
  // The snipers' nests on E1's edge over the aisle.
  for (const id of ['stacksSniperA', 'stacksSniperB'] as const) {
    const m = PLACES[id]!.at;
    site.sandbags(AISLE.x1 + 0.1, m[2] - 2, AISLE.x1 + 0.7, m[2] + 2, 0.75, top);
  }
  flag(k, AISLE.x1 + 1, top, -2, 3.5, 0.3, DYES[0]!);
  flag(k, AISLE.x1 + 1, top, -40, 3.5, 0.3, DYES[2]!);
  // The aisle: crane rails, a destructible loose shipping container, a burnt truck, light from lamps on the stacks.
  g.use('steel').tint(0.5);
  for (const x of [AISLE.x0 + 1.2, AISLE.x1 - 1.2]) g.box(x, 0.06, (AISLE.z0 + AISLE.z1) / 2, 0.08, 0.06, (AISLE.z1 - AISLE.z0) / 2, FACE.py | FACE.px | FACE.nx);
  g.tint(1);
  site.spec.cluster(buildContainerCluster([AISLE.x0 + 1.5, 0, -18], {
    tag: 'aisle.container',
    yaw: Math.PI / 2,
    color: BOXES[1],
    tier: 1,
    label: 'AISLE CONTAINER',
  }));
  truck(k, AISLE.x1 - 1.3, 0, -32, Math.PI / 2);
  for (const z of [0, -16, -30]) k.light((AISLE.x0 + AISLE.x1) / 2, 8, z, 'white', 24, 16);
  // Sandbag cover on either side of the aisle's north mouth on the apron.
  const q = PLACES.quayRoad!.at;
  site.sandbags(q[0] - 6.5, -45.4, q[0] - 3.6, -44.1, 1.3);
  site.sandbags(q[0] + 3.6, -45.4, q[0] + 6.5, -44.1, 1.3);
}

// -------------------------------------------------------------------------------------------------
// The quay
// -------------------------------------------------------------------------------------------------

function quay(k: Kit, site: Site): void {
  const g = k.geo;
  // The quay crane: walkable checkpoint deck at y = LEVEL.quayDeck (6 m) stays intact for PLACES.quay & pickups,
  // while its towering crane mast, cab, and cantilevered boom over the Slip are a destructible Tier-2/3 cluster.
  const c = QUAY_CRANE, d = c.deck, cx = (c.x0 + c.x1) / 2, cz = (c.z0 + c.z1) / 2;
  g.use('paintYellow').tint(0.7, 0.42, 0.12);
  for (const x of [c.x0 + 0.4, c.x1 - 0.4]) for (const z of [c.z0 + 0.4, c.z1 - 0.4]) {
    g.box(x, d / 2, z, 0.35, d / 2, 0.35, FACE.sides);
    k.collide(x, d / 2, z, 0.35, d / 2, 0.35, 'metal');
    g.box(x, d + 1.6, z, 0.12, 1.6, 0.12, FACE.sides);
  }
  g.box(cx, d + 3.25, cz, (c.x1 - c.x0) / 2 + 0.4, 0.08, (c.z1 - c.z0) / 2 + 0.4, FACE.all);
  g.tint(1);
  g.use('grate').box(cx, d - 0.1, cz, (c.x1 - c.x0) / 2, 0.1, (c.z1 - c.z0) / 2, FACE.py | FACE.ny);
  k.collide(cx, d - 0.2, cz, (c.x1 - c.x0) / 2, 0.2, (c.z1 - c.z0) / 2, 'grate', false);
  k.rail([c.x0, d, c.z0 + 0.1, c.x1, d, c.z0 + 0.1, c.x1, d, c.z1 - 0.1]);
  k.stairs(c.stair.foot, c.stair.z, 0, c.stair.top, c.stair.z, d, c.stair.w, 'steel');
  k.light(cx, d + 2.6, cz, 'white', 18, 10);
  site.plan.decks.push({ x0: c.x0, z0: c.z0, x1: c.x1, z1: c.z1 });
  g.use('paintWhite').tint(0.1, 0.22, 0.25).box(cx, d + 2.73, c.z1 - 0.21, 2.82, 0.392, 0.053);
  stencil(k, 'TIDE WORKS', cx, d + 2.73, c.z1 - 0.14, 0.72, [0.99, 0.87, 0.62]);

  // Destructible Quay Crane tower & cantilevered boom cantilevered east over the Slip dockside (Frame/Howitzer ONLY).
  site.spec.cluster(buildQuayCraneCluster([cx, 0, -68.5], {
    tag: 'quayCrane', yaw: 0, tier: 3, label: 'QUAY CRANE',
  }));
  site.plan.blocks.push({ x0: cx - 3.6, z0: -72.1, x1: cx + 3.6, z1: -64.9 });

  // The apron: floods, bollards on the Slip's lip, a rail along it but for the ramp.
  for (const x of [20, 90, 140]) k.mast(x, APRON.z1 - 0.8, 0, 9, Math.PI, 'white', 70, 30);
  k.rail([SLIP.x0, 0, SLIP.z1 + 0.25, 110.5, 0, SLIP.z1 + 0.25]);
  k.rail([125.5, 0, SLIP.z1 + 0.25, SLIP.x1, 0, SLIP.z1 + 0.25]);
  // The quay road: a barricade the militia hold, oil drums, a burnt technical on the verge.
  truck(k, QUAY_ROAD.x0 - 2.4, 0, -8, Math.PI / 2 + 0.2, 0.05);
  for (const z of [-40, -14, 6]) brazier(k, QUAY_ROAD.x1 + 1.6, z, 0, 14);

  // The cannery: Tier-2 physics-destructible hall with interior chain-reaction brine boilers facing Quay Road.
  const n = CANNERY;
  site.spec.cluster(buildCanneryCluster([144, 0, -18], {
    tag: 'cannery', yaw: -Math.PI / 2, tier: 2, label: 'BRINE CANNERY',
  }));
  site.spec.barrels(137, 0, -14, 3);
  site.spec.tank(137, 0, -24);
  site.plan.blocks.push({ x0: n.x0, z0: n.z0, x1: n.x1, z1: n.z1 });
  k.light(n.x0 - 3, 6, -20, 'orange', 26, 16);
}

// -------------------------------------------------------------------------------------------------
// The Slip
// -------------------------------------------------------------------------------------------------

/** A ramp down into the dock: a solid wedge to run on, the slope drawn and its sides closed. */
function ramp(k: Kit, ax: number, az: number, bx: number, bz: number, w: number): void {
  const g = k.geo, y0 = 0, y1 = LEVEL.slip, rise = y1 - y0;
  k.along(ax, y0, az, bx, y1, bz, len => {
    g.use('concrete').tint(0.72, 0.7, 0.66).gridStep(0, 0, w / 2, len, 0, 0, 0, 0, -w, 3);
    g.tint(1);
    const deep = Math.abs(rise) + 1;
    k.collide(len / 2, -deep / 2, 0, len / 2, deep / 2, w / 2, 'concrete');
    g.use('hazard').box(len / 2, 0.01, w / 2 - 0.12, len / 2, 0.01, 0.1, FACE.py);
    g.box(len / 2, 0.01, -w / 2 + 0.12, len / 2, 0.01, 0.1, FACE.py);
  });
  const run = Math.hypot(bx - ax, bz - az), nx = -(bz - az) / run, nz = (bx - ax) / run;
  for (const s of [1, -1]) {
    const ox = (nx * w * s) / 2, oz = (nz * w * s) / 2;
    const p0 = [ax + ox, az + oz] as const, p1 = [bx + ox, bz + oz] as const;
    g.use('concreteDark').tint(0.7);
    if (s > 0) g.tri(p0[0], y1, p0[1], p1[0], y1, p1[1], p0[0], y0, p0[1]);
    else g.tri(p1[0], y1, p1[1], p0[0], y1, p0[1], p0[0], y0, p0[1]);
    g.tint(1);
  }
}

function slip(k: Kit, site: Site): void {
  const g = k.geo, y = LEVEL.slip;
  // The floor and the four faces down to it.
  g.use('concreteDark').tint(0.62, 0.62, 0.6).gridStep(SLIP.x0, y, SLIP.z1, SLIP.x1 - SLIP.x0, 0, 0, 0, 0, SLIP.z0 - SLIP.z1, 3);
  g.use('concrete').tint(0.55, 0.54, 0.5);
  const cx = (SLIP.x0 + SLIP.x1) / 2, cz = (SLIP.z0 + SLIP.z1) / 2, hx = (SLIP.x1 - SLIP.x0) / 2, hz = (SLIP.z1 - SLIP.z0) / 2;
  g.box(cx, y / 2, SLIP.z0 + 0.01, hx, -y / 2, 0.01, FACE.pz);
  g.box(cx, y / 2, SLIP.z1 - 0.01, hx, -y / 2, 0.01, FACE.nz);
  g.box(SLIP.x0 + 0.01, y / 2, cz, 0.01, -y / 2, hz, FACE.px);
  g.box(SLIP.x1 - 0.01, y / 2, cz, 0.01, -y / 2, hz, FACE.nx);
  // Tide marks on the faces, from when there was a sea in it.
  g.use('paintWhite').tint(0.86, 0.86, 0.82);
  for (const yy of [-2.2, -3.6]) {
    g.box(cx, yy, SLIP.z0 + 0.02, hx, 0.08, 0.01, FACE.pz);
    g.box(cx, yy, SLIP.z1 - 0.02, hx, 0.08, 0.01, FACE.nz);
  }
  g.tint(1);
  site.plan.fills.push({ ...SLIP, rgb: [0.12, 0.52, 0.66], label: 'THE SLIP' });
  const { south, west, east } = SLIP_RAMPS;
  const rampInk = { rgb: [1, 0.7, 0.2] as const, label: '' };
  site.plan.fills.push(
    { x0: south.x0, z0: south.foot, x1: south.x1, z1: south.top, ...rampInk },
    { x0: west.top, z0: west.z0, x1: west.foot, z1: west.z1, ...rampInk },
    { x0: east.foot, z0: east.z0, x1: east.top, z1: east.z1, ...rampInk },
  );
  ramp(k, (south.x0 + south.x1) / 2, south.top, (south.x0 + south.x1) / 2, south.foot, south.x1 - south.x0);
  ramp(k, west.top, (west.z0 + west.z1) / 2, west.foot, (west.z0 + west.z1) / 2, west.z1 - west.z0);
  ramp(k, east.top, (east.z0 + east.z1) / 2, east.foot, (east.z0 + east.z1) / 2, east.z1 - east.z0);
  // Keel blocks to hold the dock from: concrete, waist high, kept off the Frame's way out and off the marks.
  for (let x = SLIP.x0 + 5; x < SLIP.x1 - 4; x += 6) {
    for (const z of [-87, -70, -62]) {
      const px = x + k.rand(-1, 1);
      if (!clearOf(px, z, 1.2) || (z > -78 && ((px > 82 && px < 102 && z < -76) || (px > 109 && px < 127)))) continue;
      if ((px < 111 || px > 125) && z < -76) continue;
      g.use('concrete').tint(0.5, 0.48, 0.44);
      k.block('concrete', px - 0.8, y, z - 0.6, px + 0.8, y + 1.05, z + 0.6, 0.05);
      g.use('plywood').tint(0.5, 0.38, 0.26).box(px, y + 1.15, z, 0.85, 0.1, 0.65, FACE.noBottom);
      g.tint(1);
    }
  }
  // Floods on the rim, the sign, the caisson in the harbour wall.
  for (const [x, z, yaw] of [[SLIP.x0 + 6, SLIP.z0 - 2, -Math.PI * 0.75], [SLIP.x1 - 2, SLIP.z0 - 2, Math.PI * 0.75], [SLIP.x1 + 5, SLIP.z1 - 2, Math.PI * 0.25]] as const) {
    k.mast(x, z, 0, 10, yaw, 'white', 80, 34);
  }
  // Work lights strung over the basin, so the hold is fought in light.
  for (const x of [98, 118, 138]) k.light(x, y + 7, -74, 'white', 46, 22);
  // The cable runs along the far wall, clear of the courier and the Frame.
  bulbs(k, SLIP.x0 + 6, 6.5, SLIP.z0 - 2, SLIP.x1 - 2, 6.5, SLIP.z0 - 2, 'emissiveOrange', 0);

  g.use('rust').tint(0.55);
  g.bevel(118, HARBOUR.walk / 2 + 0.3, HARBOUR.z1 + 0.05, 9, HARBOUR.walk / 2 + 0.3, 0.12, 0.05);
  g.tint(1);
  // The 14th's way in: the south ramp. Keep the barrels beside the east ramp, clear of the trucks.
  site.spec.barrels(135, y, -73, 3);
}

// -------------------------------------------------------------------------------------------------
// The harbour
// -------------------------------------------------------------------------------------------------

function harbour(k: Kit, site: Site): void {
  const g = k.geo, h = HARBOUR, f = FLAK, x0 = WEST_X, x1 = SEA.eastX;
  const fx = (f.x0 + f.x1) / 2, fz = (f.z0 + f.z1) / 2;
  // The sea wall beside the Flak Tower: split cleanly around FLAK so the runtime physics FlakTower owns x: 12..28.
  g.use('concrete').tint(0.62, 0.6, 0.56);
  for (const [ax, bx] of [[x0, f.x0], [f.x1, x1]] as const) {
    k.mass('concrete', ax, 0, h.z0 + 0.8, bx, h.walk, h.z1, 4);
    k.mass('concrete', ax, 0, h.z0, bx, h.walk + h.parapet, h.z0 + 0.8, 4);
  }
  g.use('concreteDark').tint(0.5).box((x0 + x1) / 2, (SEA.y + 0) / 2, h.z0 - 0.01, (x1 - x0) / 2, -SEA.y / 2, 0.01, FACE.nz);
  g.tint(1);
  site.plan.walls.push({ ax: x0, az: (h.z0 + h.z1) / 2, bx: x1, bz: (h.z0 + h.z1) / 2, half: (h.z1 - h.z0) / 2 });
  // Destructible Tier-1 concrete stairs up the Harbour Wall (navProxy keeps the harbour walk reachable).
  for (let i = 0; i < HARBOUR_STAIRS.length; i++) {
    const sx = HARBOUR_STAIRS[i]!;
    site.spec.cluster(buildStaircaseCluster(
      { ax: sx, y0: 0, az: h.z1 + 1.3, bx: sx + 7, y1: h.walk, bz: h.z1 + 1.3, width: 2.6 },
      {
        tag: `stairs.harbour.${i}`,
        mat: 'concrete',
        navPhysics: k.physics,
        tier: 1,
        label: 'HARBOUR WALL STAIRWAY',
      },
    ));
  }
  for (let x = x0 + 8; x < x1; x += 22) {
    k.light(x, h.walk + 3, h.z1 + 1, 'white', 22, 14);
    if (x + 3 < f.x0 - 1 || x + 3 > f.x1 + 1) {
      flag(k, x + 3, h.walk + h.parapet, h.z0 + 0.4, 3.2, 0.5, DYES[Math.abs(Math.round(x)) % DYES.length]!);
    }
  }
  // Flak Tower concrete mass & 4 AA guns are built at runtime by FlakTower (src/enemies/vehicles/flakTower.ts).
  // Keep its lighting and minimap footprint here so the tower is dramatically lit until flattened.
  k.light(fx, f.top + 2, fz, 'red', 30, 16);
  k.light(fx, 8, f.z1 + 4, 'orange', 30, 16);
  for (const [lx, lz] of [[f.x1 + 3, f.z1 + 3], [f.x0 - 3, f.z1 + 3]] as const) k.light(lx, 2, lz, 'white', 40, 22);
  site.plan.blocks.push({ x0: f.x0, z0: f.z0, x1: f.x1, z1: f.z1 });
}

/** The boat shed: Tier-2 destructible open steel frame & roof bays over a rusting hull on its slipway. */
function shed(k: Kit, site: Site): void {
  const s = SHED, g = k.geo;
  site.spec.cluster(buildBoatShedCluster(s.x0, s.z0, s.x1, s.z1, s.h, {
    tag: 'boatShed',
    tier: 2,
    label: 'NORTH YARD BOAT SHED',
  }));
  hull(k, (s.x0 + s.x1) / 2, 0.4, (s.z0 + s.z1) / 2, Math.PI / 2, 24, 7.5, 0.05);
  for (const z of [-86, -78, -70]) g.use('plywood').tint(0.4, 0.32, 0.24).box((s.x0 + s.x1) / 2, 0.2, z, 1.2, 0.2, 0.8, FACE.noBottom);
  g.tint(1);
  k.light((s.x0 + s.x1) / 2, s.h - 2.5, s.z1 - 1, 'orange', 14, 10);
  site.plan.blocks.push({ x0: s.x0 + 6, z0: s.z0 + 2, x1: s.x1 - 6, z1: s.z1 - 2 });
}

/** Enterable Tier-1 masonry garrison barracks & destructible dockside outbuildings in the Stacks, Cannery yard, and Harbour apron. */
function yardClusters(site: Site): void {
  for (const b of BARRACKS) {
    if (b.z >= 20) continue;
    site.spec.cluster(buildBarracksCluster([b.x, 0, b.z], { tag: b.tag, yaw: b.yaw, tier: 1, label: b.label }));
    const swapped = Math.abs(Math.sin(b.yaw)) > 0.5;
    const hx = swapped ? 4 : 5.4, hz = swapped ? 5.4 : 4;
    site.plan.blocks.push({ x0: b.x - hx, z0: b.z - hz, x1: b.x + hx, z1: b.z + hz });
  }
  // Destructible Dockyard Tool/Munitions Shed south of the Boat Shed, with volatile barrels beside it.
  site.spec.cluster(buildMunitionsShedCluster([42, 0, -60], {
    tag: 'yard.dockShed', yaw: 0, color: 0x5c727a, tier: 1, label: 'BOATYARD PUMP SHED',
  }));
  site.spec.barrels(46, 0, -60, 3);
  site.plan.blocks.push({ x0: 39, z0: -62.5, x1: 45, z1: -57.5 });

  // Destructible Slip Control Shed north-west of the Slip rim.
  site.spec.cluster(buildMunitionsShedCluster([86, 0, -98], {
    tag: 'yard.slipBooth', yaw: 0, color: 0x86684c, tier: 1, label: 'DRY DOCK PUMP HOUSE',
  }));
  site.plan.blocks.push({ x0: 83, z0: -100.5, x1: 89, z1: -95.5 });

  // Destructible Harbour Wall Watchtower overlooking the east Slip basin.
  site.spec.cluster(buildWatchtowerCluster([132, 0, -98], {
    tag: 'yard.harbourWatchtower', yaw: Math.PI, tier: 1, label: 'HARBOUR WATCHTOWER',
  }));
  site.plan.blocks.push({ x0: 129.5, z0: -100.5, x1: 134.5, z1: -95.5 });
}

/**
 * Lived-in dockyard dressing: mooring bollards along the Slip and East Quay, overhead rusted brine pipes,
 * utility poles & wires, stacked lobster/salt cages, weathered skiffs, heavy cable spools, cargo pallets, and bay signs.
 */
function livedInYard(k: Kit): void {
  // 1. Cast-iron mooring bollards along the Slip rims, East Quay water edge, and Harbour Wall walk.
  for (const x of [86, 94, 102, 108, 128, 136, 144, 150]) {
    bollard(k, x, SLIP.z1 + 0.8);
    bollard(k, x, SLIP.z0 - 0.8);
  }
  for (const z of [-98, -72, -60, -40, -28, -16, -4, 6]) {
    bollard(k, SEA.eastX - 1.1, z);
  }
  for (const x of [0, 44, 68, 92, 116, 152]) {
    bollard(k, x, HARBOUR.z0 + 1.5, HARBOUR.walk);
  }

  // 2. Overhead rusted industrial brine pipe running along the Cannery's east side & Boat Shed apron.
  pipe(k, [130, 5.2, -38, 130, 5.2, -4, 126, 5.2, -4, 126, 0, -4], 0.24, 'rust', 6, 8, false);
  pipe(k, [62, 6.2, -66, 62, 6.2, -90, 58, 6.2, -90, 58, 0, -90], 0.22, 'steelDark', 6, 8, false);

  // 3. Dockyard utility poles along the north apron edge (clear of roads & Frame routes).
  const dockPoles: readonly (readonly [number, number, boolean])[] = [
    [6, -56.8, true], [32, -56.8, false], [52, -56.8, true], [130, -55.4, true], [156, -56.8, false],
  ];
  const placed: [number, number][] = [];
  for (const [px, pz, lamp] of dockPoles) {
    if (!clearOf(px, pz, 0.8)) continue;
    utilityPole(k, px, pz, 7.6, 0, lamp);
    placed.push([px, pz]);
  }
  for (let i = 0; i + 1 < placed.length; i++) {
    const [ax, az] = placed[i]!, [bx, bz] = placed[i + 1]!;
    if (Math.hypot(bx - ax, bz - az) < 40) wireSpan(k, ax, 7.0, az, bx, 7.0, bz, 0.8);
  }

  // 4. Dockside clutter: lobster cages, skiffs, heavy cable spools, pallets, and oil drums strictly clear of roads/Frame routes.
  const skiffs: readonly (readonly [number, number, number, number])[] = [
    [60, -96, 0.25, 1], [157, -96, -1.2, 0], [8, -74, 1.4, 3], [128, -42, 0.3, 6],
  ];
  for (const [sx, sz, yaw, dyeIdx] of skiffs) {
    if (clearOf(sx, sz, 2.2)) rustedSkiff(k, sx, sz, yaw, DYES[dyeIdx % DYES.length]!);
  }

  const cageSpots: readonly (readonly [number, number, number])[] = [
    [52, -96, 0.3], [64, -76, 1.1], [78, -75, 0.4], [158, -74, -0.5], [128, -4, 0.2], [86, -42, 0.8],
  ];
  for (const [cx, cz, yaw] of cageSpots) {
    if (clearOf(cx, cz, 1.3)) lobsterCages(k, cx, cz, yaw);
  }

  const spools: readonly (readonly [number, number])[] = [
    [28, -60], [60, -60], [79, -62], [128, -32], [108, -16], [108, -34], [6, -64], [156, -44],
  ];
  for (const [sx, sz] of spools) {
    if (clearOf(sx, sz, 1.2)) cableSpool(k, sx, sz, 0.85, k.rand(0, Math.PI));
  }

  const pallets: readonly (readonly [number, number])[] = [
    [28, -74], [28, -86], [67, -75], [108, -4], [128, -12], [128, -26], [158, -56], [6, -86],
  ];
  for (let i = 0; i < pallets.length; i++) {
    const [px, pz] = pallets[i]!;
    if (!clearOf(px, pz, 1.3)) continue;
    if (i % 2 === 0) palletStack(k, px, pz, k.rand(0, Math.PI), 2, DYES[i % DYES.length]!);
    else drumCluster(k, px, pz, 3);
  }

  // Reserve loading space on the apron without leaving signs in midair
  // if the neighbouring cannery comes down.
  k.push(127.2, 0, -10, -Math.PI / 2);
  for (const u of [-1.45, 1.45]) k.geo.use('steelDark').box(u, 1.1, -0.075, 0.057, 1.1, 0.061);
  k.geo.use('paintWhite').tint(0.1, 0.25, 0.31).bevel(0, 2.03, 0, 1.8, 0.453, 0.041, 0.04);
  stencil(k, 'COLD STORE', 0, 2.03, 0.061, 0.51, [0.95, 0.85, 0.66]);
  k.pop();
}

export function authorYard(k: Kit, spec: MapSpec): void {
  const site = new Site(k, spec);
  stacks(k, site);
  quay(k, site);
  slip(k, site);
  dockworks(site);
  slipGarages(k, site);
  harbour(k, site);
  shed(k, site);
  yardClusters(site);
  livedInYard(k);
}

