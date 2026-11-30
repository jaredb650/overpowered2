/**
 * Salt Fault (`map: 'faultline'`): a combined-arms canyon for ARBITRATION, the PVP mode. plan.ts has every number.
 *
 * A 340 m by 220 m gorge of sun-bleached salt between black basalt walls, at dawn. The Syndicate's concrete compound closes the
 * west end and the Directorate's the east, mirrored. A broken highway viaduct crosses on x = 0: its south spans still carry the
 * deck from the south wall to the Radar Relay's platform in the middle of the map, its north span lies fallen on the salt as a
 * ramp. A 16 m road runs under the viaduct along each wall, with two rock shelves stepping up the wall behind it.
 *
 * Under all of it, at y -8, a bunker tunnel joins both compounds, the relay and the north wall. 3.6 m of ground lies over it,
 * and every stair down has bollards across its mouth: a man on foot crosses the whole map where no tank or gunship can touch him.
 */
import * as THREE from 'three';
import type { SpawnPoint } from '../../../core/contracts';
import { FACE } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import { barrier, rebar, rubble, tyres } from '../../kit/props';
import type { MapSpec } from '../spec';
import {
  bayMarks, crag, deck, groundPatch, helipadMarks, latticeDish, LAYER, layGround, padDisc, paint, parapet, type Rect, type Rgb, road,
  rockColumns, sandbags, solid, solidRamp, subtractRects, wallFacing,
} from './parts';
import {
  FAULT_BASE, FAULT_CRAGS, FAULT_GROUND_THICK, FAULT_LEVEL, FAULT_PALETTE as P, FAULT_PUMP, FAULT_RIM, FAULT_ROAD, FAULT_ROADS,
  FAULT_SHAFTS, FAULT_VIADUCT, FAULTLINE_ATMOSPHERE, FAULTLINE_BOUNDS, FAULTLINE_HUB_PT, FAULTLINE_LEVELS, FAULTLINE_LIGHT_BOUNDS,
  FAULTLINE_LIGHT_CELL, FAULTLINE_NAV_BOUNDS,
} from './plan';
import { authorTunnels } from './tunnels';

export {
  FAULTLINE_ATMOSPHERE, FAULTLINE_BOUNDS, FAULTLINE_LEVELS, FAULTLINE_LIGHT_BOUNDS, FAULTLINE_LIGHT_CELL, FAULTLINE_NAV_BOUNDS,
};
export * from './plan';
export { tunnelFloors } from './tunnels';

export const FAULTLINE_HUB = new THREE.Vector3(FAULTLINE_HUB_PT[0], FAULTLINE_HUB_PT[1], FAULTLINE_HUB_PT[2]);

/** Stops `authorFaultline` building the geometry twice when the stages have already run. */
const STAGES_BUILT = new WeakSet<MapSpec>();

const B = FAULTLINE_BOUNDS;
const SIDES = [-1, 1] as const;

// -------------------------------------------------------------------------------------------------
// The salt
// -------------------------------------------------------------------------------------------------

function start(spec: MapSpec): void {
  spec.reactor = null;
  spec.killY = B.y0;
  const fill = (x0: number, z0: number, x1: number, z1: number, rgb: Rgb, label = '') => ({ x0, z0, x1, z1, rgb, label });
  const R = FAULT_RIM, C = FAULT_BASE;
  spec.plan = {
    fills: [
      fill(B.x0, B.z0, B.x1, B.z1, [0.34, 0.35, 0.37]),
      fill(B.x0, B.z0, B.x1, -R.lower.near, [0.16, 0.17, 0.2], 'NORTH RIM'),
      fill(B.x0, R.lower.near, B.x1, B.z1, [0.16, 0.17, 0.2], 'SOUTH RIM'),
      fill(-C.block.u1, -C.zHalf, -C.front.u0, C.zHalf, [0.14, 0.26, 0.32], 'SYNDICATE'),
      fill(C.front.u0, -C.zHalf, C.block.u1, C.zHalf, [0.33, 0.25, 0.12], 'DIRECTORATE'),
      fill(-FAULT_VIADUCT.platform.half, -FAULT_VIADUCT.platform.half, FAULT_VIADUCT.platform.half, FAULT_VIADUCT.platform.half, [0.3, 0.31, 0.34], 'RELAY'),
    ],
    walls: [], blocks: [], decks: [], gates: [], doors: [],
  };
  spec.roads = FAULT_ROADS.map(r => ({ id: r.id, points: r.points, width: r.width }));
}

function authorGround(k: Kit, spec: MapSpec): void {
  const whole: Rect = { x0: B.x0, z0: B.z0, x1: B.x1, z1: B.z1 };
  // One slab of salt, 3.6 m deep, with a hole over each stair. Its underside is the tunnels' ceiling.
  layGround(k, subtractRects(whole, FAULT_SHAFTS), 'dirt', P.salt, 0, FAULT_GROUND_THICK, 14, 'dirt');

  // Bright crust where the pan has dried hardest, and grey hardpan in the viaduct's shade. Clear of every stair's hole.
  for (const sx of SIDES) {
    groundPatch(k, 'paintWhite', P.saltCrust, Math.min(sx * 96, sx * 46), 10, Math.max(sx * 96, sx * 46), 46, LAYER.crust, 18);
    groundPatch(k, 'paintWhite', P.saltCrust, Math.min(sx * 100, sx * 34), -48, Math.max(sx * 100, sx * 34), -34, LAYER.crust, 18);
  }
  groundPatch(k, 'dirt', P.saltPan, -16, 14, 16, 48, LAYER.crust, 12);
  groundPatch(k, 'dirt', P.saltPan, -16, -48, 16, -8, LAYER.crust, 12);

  const paved = { mat: 'asphalt' as const, tint: P.asphalt, edge: P.roadEdge, dash: P.roadDash };
  road(k, FAULT_ROADS[0]!.points, FAULT_ROAD.width, LAYER.road, paved);
  road(k, FAULT_ROADS[1]!.points, FAULT_ROAD.width, LAYER.road, paved);
  road(k, FAULT_ROADS[2]!.points, 12, LAYER.apron, { mat: 'dirt', tint: P.saltPan, edge: [0.7, 0.71, 0.74], dash: null });

  // Boulders on the salt, mirrored.
  for (const [u, z, rx, rz, h, yaw] of FAULT_CRAGS) {
    for (const sx of SIDES) crag(k, sx * u, z, rx, rz, h, sx * yaw, P.basalt, P.basaltLight, { blocks: spec.plan!.blocks });
  }

  // The low sun down the valley from the east, cool fill from the west.
  for (const x of [-112, -56, 0, 56, 112]) {
    k.light(x, 30, -36, P.dawn, 78, 58);
    k.light(x, 30, 36, P.dawn, 78, 58);
  }
}

// -------------------------------------------------------------------------------------------------
// The canyon walls
// -------------------------------------------------------------------------------------------------

/** A rock shelf: a flat top at exactly `y` and one collider under it. Its faces are dressed by the caller. */
function shelf(k: Kit, x0: number, z0: number, x1: number, z1: number, y: number): void {
  groundPatch(k, 'concrete', P.basaltTop, x0, z0, x1, z1, y, 6);
  k.collide((x0 + x1) / 2, y / 2, (z0 + z1) / 2, (x1 - x0) / 2, y / 2, (z1 - z0) / 2, 'concrete');
}

/** A face from (ax, az) to (bx, bz) that must look toward (nx, nz). */
function rockFace(k: Kit, ax: number, az: number, bx: number, bz: number, nx: number, nz: number, y0: number, y1: number, pitch = 3): void {
  const dx = bx - ax, dz = bz - az;
  if ((-dz) * nx + dx * nz >= 0) rockColumns(k, ax, az, bx, bz, y0, y1, P.basalt, P.basaltLight, pitch);
  else rockColumns(k, bx, bz, ax, az, y0, y1, P.basalt, P.basaltLight, pitch);
}

function authorRims(k: Kit, spec: MapSpec): void {
  const R = FAULT_RIM;
  const g = k.geo;
  const heights = [27, 22, 29, 24, 21, 28, 25, 22, 27, 23];

  for (const sz of SIDES) {
    const Z = (d: number) => sz * d;
    const zr = (d0: number, d1: number): [number, number] => [Math.min(Z(d0), Z(d1)), Math.max(Z(d0), Z(d1))];

    // The cliff, in ten masses of uneven height, out to the edge of the map.
    for (let i = 0; i < 10; i++) {
      const x0 = B.x0 + i * 34, x1 = x0 + 34;
      const h = heights[sz > 0 ? 9 - i : i]!;
      const [z0, z1] = zr(R.wall.near, R.wall.far + 6);
      solid(k, 'concreteDark', P.basalt, x0, 0, z0, x1, h, z1, { bev: 0.7, noClimb: true });
      const base = x0 >= -R.upper.half && x1 <= R.upper.half ? R.upper.y : x0 >= -R.lower.half && x1 <= R.lower.half ? R.lower.y : 0;
      rockFace(k, x0, Z(R.wall.near), x1, Z(R.wall.near), 0, -sz, base, h - 0.4, 4.25);
    }

    // Lower shelf with its two back wings, then the upper shelf.
    {
      const [z0, z1] = zr(R.lower.near, R.lower.far);
      shelf(k, -R.lower.half, z0, R.lower.half, z1, R.lower.y);
      const [w0, w1] = zr(R.pad.near, R.pad.far);
      for (const sx of SIDES) shelf(k, Math.min(sx * R.pad.x0, sx * R.pad.x1), w0, Math.max(sx * R.pad.x0, sx * R.pad.x1), w1, R.lower.y);
      const [u0, u1] = zr(R.upper.near, R.upper.far);
      shelf(k, -R.upper.half, u0, R.upper.half, u1, R.upper.y);
      spec.plan!.decks.push({ x0: -R.lower.half, z0, x1: R.lower.half, z1 }, { x0: -R.upper.half, z0: u0, x1: R.upper.half, z1: u1 });
    }

    // Faces. The lower shelf's front is broken where the stairs land on it.
    const st = R.stair;
    const front = Z(R.lower.near);
    for (const [a, b] of [[-R.lower.half, -st.x - st.width / 2], [-st.x + st.width / 2, st.x - st.width / 2], [st.x + st.width / 2, R.lower.half]] as const) {
      rockFace(k, a, front, b, front, 0, -sz, 0, R.lower.y);
    }
    for (const sx of SIDES) {
      // Behind each stair the face is plain, so no prism pokes through the treads.
      g.use('concreteDark').tint(P.basalt[0] * 0.8, P.basalt[1] * 0.8, P.basalt[2] * 0.82);
      const ax = sx * st.x - st.width / 2, bx = sx * st.x + st.width / 2;
      if (sz < 0) g.quad(ax, 0, front, bx, 0, front, bx, R.lower.y, front, ax, R.lower.y, front);
      else g.quad(bx, 0, front, ax, 0, front, ax, R.lower.y, front, bx, R.lower.y, front);
      g.tint(1);
      // The shelf's ends, beside the end ramp, and the upper shelf's ends above the wings.
      rockFace(k, sx * R.lower.half, Z(R.lower.near), sx * R.lower.half, Z(R.pad.far), sx, 0, 0, R.lower.y);
      rockFace(k, sx * R.upper.half, Z(R.upper.near), sx * R.upper.half, Z(R.upper.far), sx, 0, R.lower.y, R.upper.y);
    }
    rockFace(k, -R.upper.half, Z(R.upper.near), R.upper.half, Z(R.upper.near), 0, -sz, R.lower.y, R.upper.y);

    for (const sx of SIDES) {
      // Ground to lower shelf: the driveable ramp at the end, and a stair up the face.
      const er = R.endRamp;
      solidRamp(k, sx * er.foot, Z((R.lower.near + R.lower.far) / 2), 0, sx * er.top, Z((R.lower.near + R.lower.far) / 2), R.lower.y, er.width, 'concrete', P.basaltTop, 'concreteDark');
      k.stairs(sx * st.x, Z(st.foot), 0, sx * st.x, Z(st.top), R.lower.y, st.width, 'steel', true);
      for (const off of [-1, 1]) {
        g.use('steelDark').cyl(sx * st.x + off * (st.width / 2 - 0.2), 0, Z((st.foot + st.top) / 2), sx * st.x + off * (st.width / 2 - 0.2), R.lower.y / 2 - 0.3, Z((st.foot + st.top) / 2), 0.09, 0.09, 6, false, false);
      }
      // Lower shelf to upper.
      const ur = R.upRamp;
      solidRamp(k, sx * ur.foot, Z(ur.z), R.lower.y, sx * ur.top, Z(ur.z), R.upper.y, ur.width, 'concrete', P.basaltTop, 'concreteDark');

      // Stacked stone along the lip of each shelf: cover for a man with a launcher, with gaps to fire through.
      const lip = Z(R.lower.near + 0.45);
      parapet(k, sx * (st.x + st.width / 2 + 2), lip, sx * (R.lower.half - 2), lip, R.lower.y, P.basaltLight, { h: 1.15, merlon: 2.4, gap: 1.8, thick: 0.6 });
      parapet(k, sx * 9, lip, sx * (st.x - st.width / 2 - 2), lip, R.lower.y, P.basaltLight, { h: 1.15, merlon: 2.4, gap: 1.8, thick: 0.6 });
      const top = Z(R.upper.near + 0.45);
      parapet(k, sx * 10, top, sx * (R.upper.half - 2), top, R.upper.y, P.basaltLight, { h: 1.2, merlon: 3.2, gap: 5.2, thick: 0.7 });
      k.light(sx * 60, R.upper.y + 6, Z(R.upper.near + 4), P.dawnLow, 44, 32);
    }
    k.light(0, R.upper.y + 6, Z(R.upper.near + 4), P.dawnLow, 44, 32);
  }

  // The canyon closes behind each compound.
  for (const sx of SIDES) {
    for (let i = 0; i < 5; i++) {
      const z0 = -100 + i * 40, z1 = z0 + 40;
      const h = heights[(i * 3 + (sx > 0 ? 1 : 4)) % 10]!;
      solid(k, 'concreteDark', P.basalt, Math.min(sx * 164, sx * 176), 0, z0, Math.max(sx * 164, sx * 176), h, z1, { bev: 0.7, noClimb: true });
      rockFace(k, sx * 164, z0, sx * 164, z1, -sx, 0, 0, h - 0.4, 4);
    }
  }

  // The plateau the gorge is cut into, out to the horizon, and a few far mesas on it. Seen from the air only.
  const top = 20.5, far = 760;
  // Bare rock, not the salt's wet-looking ground: under a low sun that reads as a sea.
  const plateau: Rgb = [P.basaltTop[0] * 1.15, P.basaltTop[1] * 1.12, P.basaltTop[2] * 1.08];
  // In two rings. The inner one, finely cut, lies inside the bake's reach, so the shading the cliffs throw on it stays a
  // narrow rim; the outer one is wholly beyond it and comes out even. One coarse sheet across both bakes in bands.
  const rim = 184, ex = B.x1 + 6, ez = B.z1 + 6;
  groundPatch(k, 'concrete', plateau, -rim, -rim, rim, -ez, top, 12);
  groundPatch(k, 'concrete', plateau, -rim, ez, rim, rim, top, 12);
  groundPatch(k, 'concrete', plateau, -rim, -ez, -ex, ez, top, 12);
  groundPatch(k, 'concrete', plateau, ex, -ez, rim, ez, top, 12);
  groundPatch(k, 'concrete', plateau, -far, -far, far, -rim, top, 190);
  groundPatch(k, 'concrete', plateau, -far, rim, far, far, top, 190);
  groundPatch(k, 'concrete', plateau, -far, -rim, -rim, rim, top, 190);
  groundPatch(k, 'concrete', plateau, rim, -rim, far, rim, top, 190);
  const mesas: readonly (readonly [number, number, number, number, number, number])[] = [
    [-40, -330, 90, 44, 58, 0.1], [250, -260, 70, 46, 46, -0.4], [380, 30, 60, 84, 52, 0.2], [230, 300, 78, 44, 60, 0.4],
    [-60, 350, 96, 42, 44, -0.1], [-290, 250, 70, 50, 56, -0.3], [-400, -40, 60, 86, 62, 0.15], [-250, -280, 80, 46, 50, 0.3],
  ];
  for (const [x, z, rx, rz, h, yaw] of mesas) crag(k, x, z, rx, rz, h, yaw, P.basaltLight, P.basaltTop, { y: top, collide: false });

  // The box that keeps a body in the gorge. Fire from an aircraft passes it.
  const hy = B.y1 / 2, hx = (B.x1 - B.x0) / 2 + 1, hz = (B.z1 - B.z0) / 2 + 1;
  k.containment(0, hy, B.z0 - 0.5, hx, hy, 0.5);
  k.containment(0, hy, B.z1 + 0.5, hx, hy, 0.5);
  k.containment(B.x0 - 0.5, hy, 0, 0.5, hy, hz);
  k.containment(B.x1 + 0.5, hy, 0, 0.5, hy, hz);
}

// -------------------------------------------------------------------------------------------------
// The viaduct and the relay
// -------------------------------------------------------------------------------------------------

/** A broken run of kerb along a deck edge at x, from z0 to z1: 5 m blocks, some gone. */
function deckKerb(k: Kit, x: number, z0: number, z1: number, y: number, missing: readonly number[] = []): void {
  const n = Math.max(1, Math.round((z1 - z0) / 5));
  const len = (z1 - z0) / n;
  for (let i = 0; i < n; i++) {
    if (missing.includes(i)) continue;
    const a = z0 + i * len + 0.08, b = z0 + (i + 1) * len - 0.08;
    solid(k, 'concrete', [P.concrete[0] * 0.9, P.concrete[1] * 0.9, P.concrete[2] * 0.92], x - 0.28, y, a, x + 0.28, y + 0.9, b, { bev: 0.1 });
  }
}

function pier(k: Kit, z: number): void {
  const V = FAULT_VIADUCT;
  const under = V.y - V.thick;
  for (const sx of SIDES) k.column(sx * V.columnX, z, 0, under - 0.9, V.column, 'concrete');
  solid(k, 'concrete', P.concrete, -V.half, under - 0.9, z - 1.3, V.half, under, z + 1.3, { bev: 0.16 });
}

function deckSpan(k: Kit, z0: number, z1: number, missingW: readonly number[], missingE: readonly number[]): void {
  const V = FAULT_VIADUCT;
  const g = k.geo;
  deck(k, 'concrete', P.concrete, -V.half, z0, V.half, z1, V.y, V.thick, { step: 4 });
  paint(k, 'asphalt', P.asphalt, -5.4, z0, 5.4, z1, V.y + LAYER.apron);
  g.use('paintYellow').tint(P.roadDash[0], P.roadDash[1], P.roadDash[2]);
  for (let z = z0 + 4; z < z1 - 3; z += 10) g.box(0, V.y + LAYER.paint, z, 0.12, 0.004, 2, FACE.py);
  g.tint(1);
  deckKerb(k, -V.half + 0.3, z0, z1, V.y, missingW);
  deckKerb(k, V.half - 0.3, z0, z1, V.y, missingE);
}

function authorViaduct(k: Kit, spec: MapSpec): void {
  const V = FAULT_VIADUCT;
  const g = k.geo;
  const plat = V.platform.half;

  // North stub: from the upper shelf out over the lower shelf and the road to its last pier.
  for (const z of V.north.piers) pier(k, z);
  deckSpan(k, V.north.z0, V.north.z1, [3], [6]);

  // The fallen span: one slab, hinged on that pier at deck height, its far end on the salt. A ramp 14 m wide.
  k.along(0, 0, V.fallen.toe, 0, V.y, V.fallen.top, len => {
    g.use('concrete').tint(P.concrete[0] * 0.94, P.concrete[1] * 0.94, P.concrete[2] * 0.95);
    g.slab(len / 2, -V.thick / 2, 0, len / 2, V.thick / 2, V.half, 4, FACE.all);
    g.use('asphalt').tint(P.asphalt[0], P.asphalt[1], P.asphalt[2]);
    g.quad(0.6, LAYER.apron, 5.4, len, LAYER.apron, 5.4, len, LAYER.apron, -5.4, 0.6, LAYER.apron, -5.4);
    g.tint(1);
    k.collide(len / 2, -V.thick / 2, 0, len / 2, V.thick / 2, V.half, 'concrete');
    for (const s of SIDES) {
      for (const [u0, u1] of [[1.5, 7], [7.3, 12.6], [18.4, 25.4]] as const) {
        g.use('concrete').tint(P.concrete[0] * 0.88, P.concrete[1] * 0.88, P.concrete[2] * 0.9);
        g.bevel((u0 + u1) / 2, 0.45, s * (V.half - 0.3), (u1 - u0) / 2, 0.45, 0.28, 0.1);
        k.collide((u0 + u1) / 2, 0.45, s * (V.half - 0.3), (u1 - u0) / 2, 0.45, 0.28, 'concrete', false);
      }
    }
    g.tint(1);
  });
  // Where it broke: rubble round the toe and bar hanging out of the slab's end.
  rubble(k, -4.5, 0, V.fallen.toe + 1.8, 3.2, 12, 'concrete', true);
  rubble(k, 5, 0, V.fallen.toe + 1.6, 2.8, 10, 'concrete', true);
  rebar(k, 0, 0.5, V.fallen.toe + 0.3, 0, 12, 9);
  for (const sx of SIDES) {
    solid(k, 'concrete', [P.concrete[0] * 0.86, P.concrete[1] * 0.86, P.concrete[2] * 0.88], Math.min(sx * 8.5, sx * 11.5), 0, V.fallen.toe + 4.4, Math.max(sx * 8.5, sx * 11.5), 1.1, V.fallen.toe + 6.6, { bev: 0.2 });
  }
  spec.plan!.decks.push({ x0: -V.half, z0: V.north.z0, x1: V.half, z1: V.fallen.toe });

  // South spans, whole: the south wall's upper shelf to the relay's platform.
  for (const z of V.south.piers) pier(k, z);
  deckSpan(k, V.south.z0, V.south.z1, [5, 11], [2, 9]);
  spec.plan!.decks.push({ x0: -V.half, z0: V.south.z0, x1: V.half, z1: V.south.z1 });

  // The relay's platform on four piers, and a solid ramp down toward each compound.
  for (const sx of SIDES) for (const sz of SIDES) k.column(sx * V.platform.pier, sz * V.platform.pier, 0, V.y - V.thick, 2.6, 'concrete');
  deck(k, 'concrete', P.concrete, -plat, -plat, plat, plat, V.y, V.thick, { step: 4 });
  spec.plan!.decks.push({ x0: -plat, z0: -plat, x1: plat, z1: plat });
  for (const sx of SIDES) {
    solidRamp(k, sx * V.ramp.foot, 0, 0, sx * V.ramp.top, 0, V.y, V.ramp.width, 'concrete', P.concrete);
    spec.plan!.decks.push({ x0: Math.min(sx * V.ramp.top, sx * V.ramp.foot), z0: -V.ramp.width / 2, x1: Math.max(sx * V.ramp.top, sx * V.ramp.foot), z1: V.ramp.width / 2 });
    // Kerbs: open at the ramp heads and where the south deck joins.
    deckKerb(k, sx * (plat - 0.3), -plat, -V.ramp.width / 2 - 0.4, V.y);
    deckKerb(k, sx * (plat - 0.3), V.ramp.width / 2 + 0.4, plat, V.y);
    solid(k, 'concrete', P.concrete, Math.min(sx * V.half, sx * plat), V.y, plat - 0.58, Math.max(sx * V.half, sx * plat), V.y + 0.9, plat - 0.02, { bev: 0.1 });
  }
  solid(k, 'concrete', P.concrete, -plat + 0.6, V.y, -plat + 0.02, plat - 0.6, V.y + 0.9, -plat + 0.58, { bev: 0.1 });
  // A hazard band round the platform's edge face, and the hill's ring painted on its floor.
  g.use('hazard').tint(0.82, 0.78, 0.7);
  for (const s of SIDES) {
    g.box(0, V.y - 0.32, s * (plat + 0.012), plat, 0.2, 0.012, s > 0 ? FACE.pz : FACE.nz);
    g.box(s * (plat + 0.012), V.y - 0.32, 0, 0.012, 0.2, plat, s > 0 ? FACE.px : FACE.nx);
  }
  g.tint(1);
  helipadMarks(k, 0, V.y, 0, 10.4, [0.82, 0.84, 0.86], 'emissiveWhite', false);

  // The relay: a blockhouse, a lattice mast and its dish. Low walls round it to fight from.
  solid(k, 'concreteDark', P.bunker, -2.4, V.y, -2.4, 2.4, V.y + 3.4, 2.4, { bev: 0.22, noClimb: true });
  solid(k, 'steelDark', P.steel, -2.7, V.y + 3.4, -2.7, 2.7, V.y + 3.65, 2.7, { bev: 0.08, collide: false });
  g.use('steelDark').tint(0.7, 0.74, 0.8);
  g.bevel(0, V.y + 1.15, 2.42, 0.62, 1.1, 0.06, 0.04);
  g.use('emissiveWhite').tint(1);
  g.box(0, V.y + 2.42, 2.5, 0.5, 0.025, 0.02, FACE.pz | FACE.ny);
  g.tint(1);
  k.truss(0, V.y + 3.65, 0, 0, V.y + 22, 0, 1.5, 1.5, 'steelDark', 0.09);
  latticeDish(k, 0.9, V.y + 15.5, 0, Math.PI / 2, 0.5, 3.4);
  latticeDish(k, -0.9, V.y + 19, 0, -Math.PI / 2, 0.3, 2.0);
  g.use('emissiveRed').box(0, V.y + 22.3, 0, 0.22, 0.22, 0.22);
  barrier(k, -6.4, V.y, 5.6, 0.5, 4.4);
  barrier(k, 6.4, V.y, 5.6, -0.5, 4.4);
  barrier(k, -6.4, V.y, -6.2, -0.5, 4.4);
  barrier(k, 6.4, V.y, -6.2, 0.5, 4.4);
  k.light(0, V.y + 5.5, 0, P.flood, 46, 26);
  k.light(0, 6.5, 0, P.tunnelLamp, 30, 20);

  // Under the standing spans: a burnt-out convoy for cover on the mid track's flanks.
  tyres(k, -9.5, 0, 26.4, 4);
  tyres(k, 9.5, 0, 43.4, 3);
  barrier(k, -12, 0, 22, Math.PI / 2, 5);
  barrier(k, 12, 0, 22, Math.PI / 2, 5);
}

/** A mid-field pillbox: thick walls with a door toward the relay and one to the south, firing slits the other ways. */
function buildPump(k: Kit, spec: MapSpec, sx: number): void {
  const U = FAULT_PUMP;
  const cx = sx * U.u, cz = U.z;
  const x0 = cx - U.halfU, x1 = cx + U.halfU, z0 = cz - U.halfZ, z1 = cz + U.halfZ;
  const wallTop = U.h - 0.8, t = 0.7;
  const inner = sx > 0 ? x0 : x1, outer = sx > 0 ? x1 : x0;
  const base = { thick: t, back: true, bay: 4, lift: 3.4, cap: false, pilasters: false };
  const slit = (u0: number, u1: number) => ({ u0, u1, v0: 1.15, v1: 1.8 });
  groundPatch(k, 'concrete', P.concreteDark, x0, z0, x1, z1, LAYER.apron, 5);
  // The two long walls run corner to corner; the short ones fit between them.
  wallFacing(k, x0, z0 + t / 2, x1, z0 + t / 2, 0, -1, 0, wallTop, { ...base, openings: [slit(2.4, 5), slit(9, 11.6)] });
  wallFacing(k, x0, z1 - t / 2, x1, z1 - t / 2, 0, 1, 0, wallTop, { ...base, openings: [{ u0: 5.5, u1: 8.5, v0: 0, v1: 2.6 }] });
  const dir = sx > 0 ? -1 : 1;
  wallFacing(k, inner - dir * t / 2, z0 + t, inner - dir * t / 2, z1 - t, dir, 0, 0, wallTop, { ...base, openings: [{ u0: 2.8, u1: 5.8, v0: 0, v1: 2.6 }] });
  wallFacing(k, outer + dir * t / 2, z0 + t, outer + dir * t / 2, z1 - t, -dir, 0, 0, wallTop, { ...base, openings: [slit(1.2, 3.6), slit(5, 7.4)] });
  solid(k, 'concrete', P.bunker, x0 - 0.5, wallTop, z0 - 0.5, x1 + 0.5, U.h, z1 + 0.5, { bev: 0.18 });
  k.lampBar(cx, wallTop - 0.19, cz, 0, 2.4, 'white', 22, 12);
  padDisc(k, cx, LAYER.apron, cz, 1.5, 'emissiveWhite', [0.5, 0.54, 0.6]);
  // Sandbags off each door, so a man leaving is not in the open at once.
  sandbags(k, inner + dir * 3.2, cz - 2.6, inner + dir * 3.2, cz + 2.6, 0, P.sandbag);
  sandbags(k, cx - 2.6, z1 + 3.2, cx + 2.6, z1 + 3.2, 0, P.sandbag);
  spec.plan!.blocks.push({ x0, z0, x1, z1 });
  k.light(cx, 6, cz + 9, P.flood, 26, 18);
}

// -------------------------------------------------------------------------------------------------
// The compounds
// -------------------------------------------------------------------------------------------------

function buildBase(k: Kit, spec: MapSpec, s: -1 | 1): void {
  const g = k.geo;
  const C = FAULT_BASE;
  const team = s < 0 ? P.syndicate : P.directorate;
  const ring = s < 0 ? 'emissiveCyan' as const : 'emissiveOrange' as const;
  /** Toward the middle of the map, along x. */
  const inw = -s;
  const X = (u: number) => s * u;
  const lo = (u0: number, u1: number) => Math.min(X(u0), X(u1));
  const hi = (u0: number, u1: number) => Math.max(X(u0), X(u1));
  const face = (dir: number) => (dir > 0 ? FACE.px : FACE.nx);
  const roofY = C.roof, head = C.gateHead;
  const wall = { back: true, bay: 6, lift: 4.2, cap: false } as const;

  // Hard standing: the courtyard (round the stair's hole) and the block's floors.
  const shaft = FAULT_SHAFTS.find(f => f.id === (s < 0 ? 'west_base' : 'east_base'))!;
  for (const r of subtractRects({ x0: lo(C.front.u1, C.block.u0), z0: -C.side.z0, x1: hi(C.front.u1, C.block.u0), z1: C.side.z0 }, [shaft])) {
    groundPatch(k, 'concrete', P.concrete, r.x0, r.z0, r.x1, r.z1, LAYER.apron, 6);
  }
  groundPatch(k, 'concrete', P.concreteDark, lo(C.block.u0, C.block.u1), -C.block.zHalf, hi(C.block.u0, C.block.u1), C.block.zHalf, LAYER.apron, 6);

  // Front rampart: a 4 m wall with the main gate through it and a walk on top.
  const fu = (C.front.u0 + C.front.u1) / 2, ft = C.front.u1 - C.front.u0 - 0.16;
  wallFacing(k, X(fu), -C.zHalf, X(fu), C.zHalf, inw, 0, 0, head, {
    ...wall, thick: ft, openings: [{ u0: C.zHalf - C.mainGate.half, u1: C.zHalf + C.mainGate.half, v0: 0, v1: head }],
  });
  deck(k, 'concrete', P.concrete, lo(C.front.u0, C.front.u1), -C.zHalf, hi(C.front.u0, C.front.u1), C.zHalf, roofY, roofY - head, { step: 4 });
  parapet(k, X(C.front.u0 + 0.35), -C.zHalf, X(C.front.u0 + 0.35), C.zHalf, roofY, P.concrete);
  // The team's band over the gate, and a line of light under its lintel.
  g.use('paintWhite').tint(team[0], team[1], team[2]);
  g.box(X(C.front.u0) + inw * 0.015, roofY - 0.4, 0, 0.015, 0.17, C.mainGate.half + 1.5, face(inw));
  g.use('emissiveWhite').tint(1);
  g.box(X(C.front.u0 + 0.3), head - 0.03, 0, 0.03, 0.02, C.mainGate.half - 0.4, FACE.ny | FACE.px | FACE.nx);
  g.tint(1);
  spec.plan!.blocks.push(
    { x0: lo(C.front.u0, C.front.u1), z0: -C.zHalf, x1: hi(C.front.u0, C.front.u1), z1: -C.mainGate.half },
    { x0: lo(C.front.u0, C.front.u1), z0: C.mainGate.half, x1: hi(C.front.u0, C.front.u1), z1: C.zHalf },
  );
  spec.plan!.gates.push({ x: X(fu), z: 0, yaw: Math.PI / 2, w: C.mainGate.half * 2, bay: true });
  for (const sz of SIDES) barrier(k, X(C.front.u0 - 4), 0, sz * (C.mainGate.half + 3.5), Math.PI / 2, 5);
  // A rail over the gate on the courtyard side, between the two stair heads.
  k.rail([X(C.front.u1), roofY, -C.stair.z0, X(C.front.u1), roofY, C.stair.z0]);

  for (const sz of SIDES) {
    // Side rampart with its gate to the road.
    const zc = sz * (C.side.z0 + C.side.z1) / 2, st = C.side.z1 - C.side.z0 - 0.16;
    wallFacing(k, X(C.side.u0), zc, X(C.side.u1), zc, 0, sz, 0, head, {
      ...wall, thick: st, openings: [{ u0: C.sideGate.u0 - C.side.u0, u1: C.sideGate.u1 - C.side.u0, v0: 0, v1: head }],
    });
    const za = Math.min(sz * C.side.z0, sz * C.side.z1), zb = Math.max(sz * C.side.z0, sz * C.side.z1);
    deck(k, 'concrete', P.concrete, lo(C.side.u0, C.side.u1), za, hi(C.side.u0, C.side.u1), zb, roofY, roofY - head, { step: 4 });
    parapet(k, X(C.front.u0 + 0.7), sz * (C.side.z1 - 0.35), X(C.side.u1), sz * (C.side.z1 - 0.35), roofY, P.concrete);
    g.use('paintWhite').tint(team[0], team[1], team[2]);
    g.box(X((C.sideGate.u0 + C.sideGate.u1) / 2), roofY - 0.4, sz * (C.side.z1 + 0.015), (C.sideGate.u1 - C.sideGate.u0) / 2 + 1.5, 0.17, 0.015, sz > 0 ? FACE.pz : FACE.nz);
    g.tint(1);
    spec.plan!.blocks.push(
      { x0: lo(C.side.u0, C.sideGate.u0), z0: za, x1: hi(C.side.u0, C.sideGate.u0), z1: zb },
      { x0: lo(C.sideGate.u1, C.side.u1), z0: za, x1: hi(C.sideGate.u1, C.side.u1), z1: zb },
    );
    spec.plan!.gates.push({ x: X((C.sideGate.u0 + C.sideGate.u1) / 2), z: zc, yaw: 0, w: C.sideGate.u1 - C.sideGate.u0, bay: true });
    // A rail on the courtyard side of the walks, open where the stair comes up.
    k.rail([X(C.front.u1), roofY, sz * C.stair.z1, X(C.front.u1), roofY, sz * C.side.z0, X(C.block.u0), roofY, sz * C.side.z0]);

    // Courtyard stair up to the front rampart.
    const sc = sz * (C.stair.z0 + C.stair.z1) / 2;
    k.stairs(X(C.stair.u0), sc, 0, X(C.stair.u1), sc, roofY, C.stair.z1 - C.stair.z0, 'concrete', true);

    // The corner watchtower: a deck at y 10 on columns over the corner of the walks, reached by a stair off the side rampart.
    const T = C.tower;
    const tz0 = Math.min(sz * T.z0, sz * T.z1), tz1 = Math.max(sz * T.z0, sz * T.z1);
    deck(k, 'concrete', P.concrete, lo(T.u0, T.u1), tz0, hi(T.u0, T.u1), tz1, FAULT_LEVEL.deck, 0.8, { step: 4 });
    const under = FAULT_LEVEL.deck - 0.8;
    k.column(X(105.2), sz * 27.4, roofY, under, 1.0, 'concrete');
    k.column(X(105.2), sz * 33, roofY, under, 1.0, 'concrete');
    k.column(X(110.6), sz * 33.2, roofY, under, 1.0, 'concrete');
    k.column(X(110.9), sz * 27.3, 0, under, 1.2, 'concrete');
    const ts = C.towerStair;
    k.stairs(X(ts.u0), sz * (ts.z0 + ts.z1) / 2, roofY, X(ts.u1), sz * (ts.z0 + ts.z1) / 2, FAULT_LEVEL.deck, ts.z1 - ts.z0, 'steel', true);
    const ty = FAULT_LEVEL.deck;
    parapet(k, X(T.u0 + 0.3), tz0, X(T.u0 + 0.3), tz1, ty, P.concrete, { merlon: 2.2, gap: 0.9 });
    parapet(k, X(T.u0 + 0.6), sz * (T.z1 - 0.3), X(T.u1), sz * (T.z1 - 0.3), ty, P.concrete, { merlon: 2.2, gap: 0.9 });
    parapet(k, X(T.u0 + 0.6), sz * (T.z0 + 0.3), X(T.u1), sz * (T.z0 + 0.3), ty, P.concrete, { merlon: 2.2, gap: 0.9 });
    parapet(k, X(T.u1 - 0.3), sz * (T.z0 + 0.6), X(T.u1 - 0.3), sz * ts.z0, ty, P.concrete, { merlon: 2.2, gap: 0.9 });
    parapet(k, X(T.u1 - 0.3), sz * ts.z1, X(T.u1 - 0.3), sz * (T.z1 - 0.6), ty, P.concrete, { merlon: 1.4, gap: 0.9 });
    // A steel canopy on four posts, and the team's band round the deck's edge.
    for (const pu of [T.u0 + 0.9, T.u1 - 0.9]) for (const pz of [T.z0 + 0.9, T.z1 - 0.9]) {
      g.use('steelDark').cyl(X(pu), ty, sz * pz, X(pu), ty + 2.9, sz * pz, 0.1, 0.1, 6, false, false);
    }
    solid(k, 'steelDark', P.steel, lo(T.u0 + 0.3, T.u1 - 0.3), ty + 2.9, tz0 + 0.3, hi(T.u0 + 0.3, T.u1 - 0.3), ty + 3.12, tz1 - 0.3, { bev: 0.07 });
    g.use('paintWhite').tint(team[0], team[1], team[2]);
    g.box(X(T.u0) + inw * 0.015, ty - 0.4, sz * (T.z0 + T.z1) / 2, 0.015, 0.2, (T.z1 - T.z0) / 2, face(inw));
    g.box(X((T.u0 + T.u1) / 2), ty - 0.4, sz * (T.z1 + 0.015), (T.u1 - T.u0) / 2, 0.2, 0.015, sz > 0 ? FACE.pz : FACE.nz);
    g.tint(1);
    spec.plan!.decks.push({ x0: lo(T.u0, T.u1), z0: tz0, x1: hi(T.u0, T.u1), z1: tz1 });
    k.light(X((T.u0 + T.u1) / 2), ty + 2.4, sz * (T.z0 + T.z1) / 2, P.flood, 30, 20);
    k.light(X(124), 7.5, sz * 14, P.flood, 46, 30);
  }

  // The bastion block: a garage, the flag vault, a garage, under one roof terrace.
  const K = C.block;
  const bw = { ...wall, thick: 1.0 } as const;
  wallFacing(k, X(K.u1 - 0.5), -K.zHalf, X(K.u1 - 0.5), K.zHalf, inw, 0, 0, head, bw);
  for (const sz of SIDES) wallFacing(k, X(K.u0), sz * (K.zHalf - 0.5), X(K.u1 - 1), sz * (K.zHalf - 0.5), 0, -sz, 0, head, bw);
  const fz = K.zHalf - 1;
  wallFacing(k, X(K.u0 + 0.5), -fz, X(K.u0 + 0.5), fz, inw, 0, 0, head, {
    ...bw,
    openings: [
      { u0: fz - C.garageDoor.z1, u1: fz - C.garageDoor.z0, v0: 0, v1: 3.9 },
      { u0: fz - C.vault.door, u1: fz + C.vault.door, v0: 0, v1: 3.2 },
      { u0: fz + C.garageDoor.z0, u1: fz + C.garageDoor.z1, v0: 0, v1: 3.9 },
    ],
  });
  for (const sz of SIDES) {
    wallFacing(k, X(K.u0 + 1), sz * C.vault.zHalf, X(K.u1 - 1), sz * C.vault.zHalf, 0, sz, 0, head, { ...wall, thick: 0.8, openings: [{ u0: 8, u1: 11, v0: 0, v1: 3 }] });
  }
  deck(k, 'concrete', P.concrete, lo(K.u0, K.u1), -K.zHalf, hi(K.u0, K.u1), K.zHalf, roofY, roofY - head, { step: 4 });
  spec.plan!.blocks.push({ x0: lo(K.u0, K.u1), z0: -K.zHalf, x1: hi(K.u0, K.u1), z1: K.zHalf });

  // Roof terrace: parapets all round, open at each front corner where the side rampart's walk comes on.
  parapet(k, X(K.u1 - 0.35), -K.zHalf, X(K.u1 - 0.35), K.zHalf, roofY, P.concrete);
  parapet(k, X(K.u0 + 0.35), -C.side.z0 + 0.6, X(K.u0 + 0.35), C.side.z0 - 0.6, roofY, P.concrete);
  for (const sz of SIDES) parapet(k, X(K.u0 + 1.6), sz * (K.zHalf - 0.35), X(K.u1 - 0.7), sz * (K.zHalf - 0.35), roofY, P.concrete);
  helipadMarks(k, X(C.helipad.u), roofY, C.helipad.z, C.helipad.r, [0.86, 0.87, 0.88], ring);

  // Door trims in the team's colour, bays painted on the garage floors, lamps under the roof.
  const frontFace = X(K.u0) + inw * 0.16;
  g.use('paintWhite').tint(team[0], team[1], team[2]);
  for (const sz of SIDES) {
    g.box(frontFace + inw * 0.015, 4.05, sz * (C.garageDoor.z0 + C.garageDoor.z1) / 2, 0.015, 0.1, (C.garageDoor.z1 - C.garageDoor.z0) / 2, face(inw));
  }
  g.box(frontFace + inw * 0.015, 3.5, 0, 0.015, 0.22, C.vault.door + 0.8, face(inw));
  g.tint(1);
  const heading = inw > 0 ? 0 : Math.PI;
  for (const sz of SIDES) {
    bayMarks(k, X(150), LAYER.apron, sz * 26.5, heading, 2.6, 4.6, [0.8, 0.66, 0.24]);
    bayMarks(k, X(150), LAYER.apron, sz * 19, heading, 2.6, 4.6, [0.8, 0.66, 0.24]);
    k.lampBar(X(151), head - 0.19, sz * 22.5, 0, 3, 'white', 26, 14);
  }
  k.lampBar(X(151), head - 0.19, 0, Math.PI / 2, 3, 'white', 26, 14);
  // The flag's stand in the vault, with the team's band on the wall behind it.
  padDisc(k, X(C.flag.u), LAYER.apron, C.flag.z, 1.7, ring, [0.5, 0.54, 0.6]);
  g.use('paintWhite').tint(team[0], team[1], team[2]);
  g.box(X(K.u1 - 1) + inw * 0.17, 2.7, 0, 0.015, 0.3, 6, face(inw));
  g.tint(1);

  // Hardstands outside the side walls: the Frame's pad north, aircraft south.
  const fp = C.framePad, ap = C.airPad, hp = C.heloPad;
  groundPatch(k, 'concrete', P.concreteDark, lo(fp.u - 8, fp.u + 8), fp.z - 7, hi(fp.u - 8, fp.u + 8), fp.z + 6.5, LAYER.apron, 6);
  padDisc(k, X(fp.u), LAYER.apron, fp.z, 3.4, ring, [0.5, 0.54, 0.6]);
  g.use('hazard').tint(0.82, 0.78, 0.7);
  for (const dz of [-6.6, 6.1]) g.box(X(fp.u), LAYER.paint, fp.z + dz, 7.8, 0.004, 0.2, FACE.py);
  g.tint(1);
  groundPatch(k, 'concrete', P.concreteDark, lo(ap.u - 8, hp.u + 7), ap.z - 6.5, hi(ap.u - 8, hp.u + 7), ap.z + 7, LAYER.apron, 6);
  bayMarks(k, X(ap.u), LAYER.apron, ap.z, heading, 5.3, 6.6, [0.8, 0.66, 0.24]);
  helipadMarks(k, X(hp.u), LAYER.apron, hp.z, 5.4, [0.86, 0.87, 0.88], ring);
  k.light(X(fp.u), 7, fp.z, P.flood, 30, 20);
  k.light(X((ap.u + hp.u) / 2), 7, ap.z, P.flood, 30, 20);
}

// -------------------------------------------------------------------------------------------------
// Stages, zones, spawns, views
// -------------------------------------------------------------------------------------------------

export const FAULTLINE_STAGES = [
  {
    label: 'Laying the salt',
    run: (k: Kit, spec: MapSpec) => {
      start(spec);
      authorGround(k, spec);
      STAGES_BUILT.add(spec);
    },
  },
  { label: 'Boring the bunker tunnels', run: (k: Kit) => authorTunnels(k) },
  { label: 'Raising the canyon walls', run: authorRims },
  {
    label: 'Breaking the viaduct',
    run: (k: Kit, spec: MapSpec) => {
      authorViaduct(k, spec);
      for (const sx of SIDES) buildPump(k, spec, sx);
    },
  },
  {
    label: 'Pouring the compounds',
    run: (k: Kit, spec: MapSpec) => {
      buildBase(k, spec, -1);
      buildBase(k, spec, 1);
    },
  },
] as const;

/** Smallest first: a point takes the first zone it is in. */
function zones(spec: MapSpec): void {
  const C = FAULT_BASE, R = FAULT_RIM, V = FAULT_VIADUCT;
  spec.zone('faultline-tunnels', 'BUNKER TUNNELS', B.x0, FAULT_LEVEL.tunnel - 1, B.z0, B.x1, -1.2, B.z1);
  spec.zone('faultline-relay', 'RADAR RELAY', -V.platform.half - 2, -1.2, -V.platform.half - 2, V.platform.half + 2, 40, V.platform.half + 2);
  spec.zone('faultline-viaduct', 'BROKEN VIADUCT', -V.half - 2, -1.2, -R.upper.near, V.half + 2, 40, R.upper.near);
  spec.zone('faultline-west-pump', 'WEST PUMP HOUSE', -FAULT_PUMP.u - 12, -1.2, FAULT_PUMP.z - 10, -FAULT_PUMP.u + 12, 12, FAULT_PUMP.z + 10);
  spec.zone('faultline-east-pump', 'EAST PUMP HOUSE', FAULT_PUMP.u - 12, -1.2, FAULT_PUMP.z - 10, FAULT_PUMP.u + 12, 12, FAULT_PUMP.z + 10);
  spec.zone('faultline-west', 'SYNDICATE COMPOUND', -C.block.u1 - 2, -1.2, -C.zHalf - 16, -C.front.u0 + 2, 40, C.zHalf + 16);
  spec.zone('faultline-east', 'DIRECTORATE COMPOUND', C.front.u0 - 2, -1.2, -C.zHalf - 16, C.block.u1 + 2, 40, C.zHalf + 16);
  spec.zone('faultline-north-rim', 'NORTH RIM', B.x0, -1.2, B.z0, B.x1, 60, -R.lower.near);
  spec.zone('faultline-south-rim', 'SOUTH RIM', B.x0, -1.2, R.lower.near, B.x1, 60, B.z1);
  spec.zone('faultline-valley', 'THE SALT FAULT', B.x0, B.y0, B.z0, B.x1, B.y1, B.z1);
}

function spawns(spec: MapSpec): void {
  const ground = (x: number, z: number, zone: string): SpawnPoint => ({ position: new THREE.Vector3(x, 0.1, z), zone, kind: 'ground' });
  const groundSpawns: SpawnPoint[] = [];
  for (const sz of SIDES) {
    for (const x of [-96, -64, -32, 32, 64, 96]) groundSpawns.push(ground(x, sz * FAULT_ROAD.z, 'faultline-valley'));
  }
  for (const x of [-84, -60, 60, 84]) groundSpawns.push(ground(x, 4, 'faultline-valley'));
  const airSpawns: SpawnPoint[] = [];
  for (const [x, z] of [[-150, -90], [0, -100], [150, -90], [150, 90], [0, 100], [-150, 90], [-160, 0], [160, 0]] as const) {
    airSpawns.push({ position: new THREE.Vector3(x, 64, z), zone: 'faultline-valley', kind: 'air' });
  }
  spec.spawns = [...groundSpawns, ...airSpawns];
  for (const s of groundSpawns) spec.gate(s.zone, s.position.x, s.position.y, s.position.z);

  // Supply spots on open salt and under cover, mirrored.
  for (const sx of SIDES) {
    spec.pickup(sx * 20, 0, 28);
    spec.pickup(sx * 44, 0, -22);
    spec.pickup(sx * 80, 0, 30);
    spec.pickup(sx * 120, 0, 0);
    spec.pickup(sx * 60, FAULT_LEVEL.tunnel, -4);
    spec.pickup(sx * 60, FAULT_LEVEL.shelf, -82);
    spec.pickup(sx * 60, FAULT_LEVEL.shelf, 82);
  }
  spec.pickup(0, FAULT_LEVEL.tunnel, -14);
  spec.pickup(0, FAULT_LEVEL.deck, 40);

  // Outside ARBITRATION the contractor arrives in the Syndicate's courtyard, looking east at the relay.
  const east = -Math.PI / 2;
  spec.playerSpawns.push(
    { position: new THREE.Vector3(-134, 0.1, 3), yaw: east },
    { position: new THREE.Vector3(-134, 0.1, -3), yaw: east },
    { position: new THREE.Vector3(-137, 0.1, 6), yaw: east },
    { position: new THREE.Vector3(-137, 0.1, -6), yaw: east },
  );
}

function views(spec: MapSpec): void {
  const eye = 1.62;
  spec.view('overview', -60, 96, 150, 0, 0, -6);
  spec.view('valley', -150, 34, 0, 0, 8, 0);
  spec.view('relay', 34, 16, 30, 0, 12, 0);
  spec.view('platform', -9, FAULT_LEVEL.deck + eye, 8, 3, FAULT_LEVEL.deck + 4, -2);
  spec.view('fallenSpan', -26, 5, -14, 0, 6, -40);
  spec.view('underpass', -60, 3, -58, 20, 6, -58);
  spec.view('westBase', -84, 14, 26, -140, 3, -4);
  spec.view('westCourt', -112, eye, 2, -150, 2.5, 0);
  spec.view('eastBase', 84, 14, 26, 140, 3, -4);
  spec.view('northRim', -40, 16, -70, 30, 6, -94);
  spec.view('southRim', 40, 16, 70, -30, 6, 94);
  spec.view('pump', -52, 5, -8, -72, 2, -26);
  spec.view('tunnel', -96, FAULT_LEVEL.tunnel + eye, -12, -20, FAULT_LEVEL.tunnel + 1.5, -12);
  spec.view('hub', 7, FAULT_LEVEL.tunnel + eye, -7, -4, FAULT_LEVEL.tunnel + 1.4, -16);
  spec.view('stair', -108, FAULT_LEVEL.tunnel + eye, -12, -128, 0.5, -12);
  spec.view('sky', 110, 110, 120, 0, 0, 0);
}

/** Zones, spawns and views. Builds the geometry first when the stages have not been run on this spec. */
export function authorFaultline(k: Kit, spec: MapSpec): void {
  if (!STAGES_BUILT.has(spec)) {
    for (const stage of FAULTLINE_STAGES) stage.run(k, spec);
  }
  zones(spec);
  spawns(spec);
  views(spec);
}
