/**
 * Iron Front (`map: 'frontline'`): a seven-facility war front for ARBITRATION's lattice conquest. plan.ts has every number.
 *
 * 480 m by 340 m of wet gravel and concrete under storm cloud. A canal five metres deep crosses the middle; the highway bridge
 * over it is the Bridgehead. North and south of it, each team's Warpgate. Four works stand at the corners of the road grid, each
 * a different shape on the skyline so a pilot knows where he is: the Fuel Depot's four tanks and flare stack, the Radar Array's
 * dish on its mound, the Airfield's two arched hangars and runway, the Mech Foundry's tall plant and gantry bays.
 *
 * Every capture point has a roof or a wall round it and a way in on foot, and lanes of barrier baskets run beside the roads, so
 * infantry can take a point that armour is shelling from outside.
 */
import * as THREE from 'three';
import type { SpawnPoint } from '../../../core/contracts';
import { FACE } from '../../kit/geo';
import type { Kit } from '../../kit/kit';
import { barrier, machine, pipe, tank, tower, truck, tyres } from '../../kit/props';
import type { MapSpec } from '../spec';
import {
  bayMarks, blockhouse, deck, groundPatch, helipadMarks, hescoRow, latticeDish, LAYER, layGround, padDisc, paint, parapet, pitFaces,
  type Rect, type Rgb, road, sandbags, solid, solidRamp, subtractRects, wallFacing,
} from '../faultline/parts';
import {
  FRONT_BRIDGE, FRONT_CANAL, FRONT_CANAL_NOTCHES, FRONT_CANAL_REACHES, FRONT_FOUNDRY, FRONT_FUEL, FRONT_GATE, FRONT_GROUND_THICK,
  FRONT_HANGAR, FRONT_LANES, FRONT_LEVEL, FRONT_PALETTE as P, FRONT_RADAR, FRONT_ROADS, FRONTLINE_ATMOSPHERE, FRONTLINE_BOUNDS,
  FRONTLINE_FACILITIES, FRONTLINE_HUB_PT, FRONTLINE_LEVELS, FRONTLINE_LIGHT_BOUNDS, FRONTLINE_LIGHT_CELL, FRONTLINE_NAV_BOUNDS,
} from './plan';

export {
  FRONTLINE_ATMOSPHERE, FRONTLINE_BOUNDS, FRONTLINE_LEVELS, FRONTLINE_LIGHT_BOUNDS, FRONTLINE_LIGHT_CELL, FRONTLINE_NAV_BOUNDS,
};
export * from './plan';

export const FRONTLINE_HUB = new THREE.Vector3(FRONTLINE_HUB_PT[0], FRONTLINE_HUB_PT[1], FRONTLINE_HUB_PT[2]);

/** Stops `authorFrontline` building the geometry twice when the stages have already run. */
const STAGES_BUILT = new WeakSet<MapSpec>();

const B = FRONTLINE_BOUNDS;
const SIDES = [-1, 1] as const;
const CANAL = FRONT_LEVEL.canal;
const door = (u0: number, u1: number, v1 = 2.8) => ({ u0, u1, v0: 0, v1 });
const slit = (u0: number, u1: number) => ({ u0, u1, v0: 1.15, v1: 1.8 });

// -------------------------------------------------------------------------------------------------
// Ground, canal, roads
// -------------------------------------------------------------------------------------------------

function start(spec: MapSpec): void {
  spec.reactor = null;
  spec.killY = B.y0;
  const fill = (x0: number, z0: number, x1: number, z1: number, rgb: Rgb, label = '') => ({ x0, z0, x1, z1, rgb, label });
  spec.plan = {
    fills: [
      fill(B.x0, B.z0, B.x1, B.z1, [0.2, 0.21, 0.22]),
      fill(B.x0, -FRONT_CANAL.half, B.x1, FRONT_CANAL.half, [0.1, 0.14, 0.17], 'CANAL'),
      ...FRONTLINE_FACILITIES.map(f => fill(
        f.yard.x0, f.yard.z0, f.yard.x1, f.yard.z1,
        f.id === 'north_warpgate' ? [0.14, 0.26, 0.32] as Rgb : f.id === 'south_warpgate' ? [0.33, 0.25, 0.12] as Rgb : [0.27, 0.28, 0.31] as Rgb,
        f.name,
      )),
    ],
    walls: [], blocks: [], decks: [], gates: [], doors: [],
  };
  spec.roads = FRONT_ROADS.map(r => ({ id: r.id, points: r.points, width: r.width }));
}

function authorGround(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const whole: Rect = { x0: B.x0, z0: B.z0, x1: B.x1, z1: B.z1 };
  const holes: Rect[] = [...FRONT_CANAL_REACHES, ...FRONT_CANAL_NOTCHES];
  layGround(k, subtractRects(whole, holes), 'dirt', P.mud, 0, FRONT_GROUND_THICK, 16, 'dirt');
  pitFaces(k, holes, CANAL, 0, 'concrete', P.concreteDark);

  // The canal's bed, a strip of standing water down its middle, and a painted lip along each bank.
  for (const r of FRONT_CANAL_REACHES) {
    groundPatch(k, 'concrete', P.concreteDark, r.x0, r.z0, r.x1, r.z1, CANAL, 8);
    k.collide((r.x0 + r.x1) / 2, CANAL - 0.3, 0, (r.x1 - r.x0) / 2, 0.3, FRONT_CANAL.half, 'concrete');
    paint(k, 'asphalt', P.water, r.x0, -3.5, r.x1, 3.5, CANAL + 0.03);
  }
  for (const n of FRONT_CANAL_NOTCHES) {
    const xm = (n.x0 + n.x1) / 2;
    const top = n.down > 0 ? n.z0 : n.z1, bottom = n.down > 0 ? n.z1 : n.z0;
    g.tint(P.concrete[0], P.concrete[1], P.concrete[2]);
    k.ramp(xm, top, 0, xm, bottom, CANAL, n.x1 - n.x0, 'concrete', 0.6, false);
    g.tint(1);
  }
  // The lip: a low kerb between the ramps, so a wheel meets something before the drop.
  for (const sz of SIDES) {
    const z = sz * (FRONT_CANAL.half + 0.35);
    const cuts = [B.x0, ...FRONT_CANAL_NOTCHES.filter(n => (n.down > 0) === (sz < 0)).flatMap(n => [n.x0 - 0.2, n.x1 + 0.2]), B.x1].sort((a, b) => a - b);
    for (let i = 0; i + 1 < cuts.length; i += 2) {
      // Open across the bridge and the causeways, where the road runs.
      for (const [a, b] of splitAt(cuts[i]!, cuts[i + 1]!, [[-FRONT_CANAL.causeway.x1, -FRONT_CANAL.causeway.x0], [-FRONT_CANAL.bridge.half, FRONT_CANAL.bridge.half], [FRONT_CANAL.causeway.x0, FRONT_CANAL.causeway.x1]])) {
        solid(k, 'concrete', P.concrete, a, 0, z - 0.3, b, 0.4, z + 0.3, { bev: 0.1 });
      }
    }
  }

  // Worn gravel where traffic turns, darker mud in the low ground by the canal.
  for (const f of FRONTLINE_FACILITIES) {
    if (f.id === 'bridgehead') continue;
    groundPatch(k, 'dirt', P.gravel, f.yard.x0, f.yard.z0, f.yard.x1, f.yard.z1, LAYER.crust, 14);
  }
  for (const sz of SIDES) {
    groundPatch(k, 'dirt', P.mudDark, -126, sz > 0 ? 14 : -36, -36, sz > 0 ? 36 : -14, LAYER.crust, 14);
    groundPatch(k, 'dirt', P.mudDark, 36, sz > 0 ? 14 : -36, 126, sz > 0 ? 36 : -14, LAYER.crust, 14);
  }

  const paved = { mat: 'asphalt' as const, tint: P.asphalt, edge: P.roadEdge, dash: P.roadDash };
  for (const r of FRONT_ROADS) road(k, r.points, r.width, LAYER.road, paved);

  // Infantry lanes: two rows of barrier baskets with 3 m between.
  for (const [ax, az, bx, bz] of FRONT_LANES) {
    const alongX = Math.abs(bx - ax) > Math.abs(bz - az);
    for (const off of [-2.05, 2.05]) {
      if (alongX) hescoRow(k, ax, az + off, bx, bz + off, 0, P.hesco);
      else hescoRow(k, ax + off, az, bx + off, bz, 0, P.hesco);
    }
  }

  // Storm light: a flat cold wash over the whole front.
  for (const x of [-180, -90, 0, 90, 180]) for (const z of [-110, -40, 40, 110]) k.light(x, 36, z, P.storm, 92, 74);

  // The box that keeps a body on the map, and the plain beyond it.
  const far = 900;
  groundPatch(k, 'dirt', P.mudDark, -far, -far, far, B.z0, -0.06, 200);
  groundPatch(k, 'dirt', P.mudDark, -far, B.z1, far, far, -0.06, 200);
  groundPatch(k, 'dirt', P.mudDark, -far, B.z0, B.x0, B.z1, -0.06, 200);
  groundPatch(k, 'dirt', P.mudDark, B.x1, B.z0, far, B.z1, -0.06, 200);
  const hy = B.y1 / 2, hx = (B.x1 - B.x0) / 2 + 1, hz = (B.z1 - B.z0) / 2 + 1;
  k.containment(0, hy, B.z0 - 0.5, hx, hy, 0.5);
  k.containment(0, hy, B.z1 + 0.5, hx, hy, 0.5);
  k.containment(B.x0 - 0.5, hy, 0, 0.5, hy, hz);
  k.containment(B.x1 + 0.5, hy, 0, 0.5, hy, hz);
  void spec;
}

/** [a, b] with each of the spans cut out of it. */
function splitAt(a: number, b: number, spans: readonly (readonly [number, number])[]): [number, number][] {
  const out: [number, number][] = [];
  let at = a;
  for (const [s0, s1] of spans) {
    if (s1 <= at || s0 >= b) continue;
    if (s0 > at) out.push([at, s0]);
    at = Math.max(at, s1);
  }
  if (at < b) out.push([at, b]);
  return out.filter(([p, q]) => q - p > 0.5);
}

// -------------------------------------------------------------------------------------------------
// The Bridgehead
// -------------------------------------------------------------------------------------------------

function authorBridgehead(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const C = FRONT_CANAL, half = C.bridge.half;
  // The deck, flush with the banks, on six columns standing in the canal.
  deck(k, 'concrete', P.concrete, -half, -C.half, half, C.half, 0, C.bridge.thick, { step: 4 });
  for (const x of [-9, 0, 9]) for (const z of [-5.5, 5.5]) k.column(x, z, CANAL, -C.bridge.thick, 1.5, 'concrete');
  spec.plan!.decks.push({ x0: -half, z0: -C.half, x1: half, z1: C.half });

  // A steel through-truss down each side: the bridge's shape against the sky, and no bar across the road below 7 m.
  for (const sx of SIDES) {
    const x = sx * (half + 0.5);
    k.truss(x, 3.9, -C.half - 3, x, 3.9, C.half + 3, 7, 0, 'steelDark', 0.2);
    for (const z of [-C.half - 3, C.half + 3]) {
      solid(k, 'concrete', P.concreteDark, x - 0.9, 0, z - 0.9, x + 0.9, 0.6, z + 0.9, { bev: 0.1, noClimb: true });
    }
    // A kerb inside the truss, broken at the middle so a man can step out onto its ledge.
    for (const [z0, z1] of [[-C.half - 2, -1.4], [1.4, C.half + 2]] as const) {
      solid(k, 'concrete', P.concrete, sx * (half - 0.6) - 0.28, 0, z0, sx * (half - 0.6) + 0.28, 0.9, z1, { bev: 0.1 });
    }
  }
  for (const z of [-C.half - 3, 0, C.half + 3]) k.ibeam(-half - 0.5, 7.5, z, half + 0.5, 7.5, z, 0.7, 0.5, 'steelDark');
  g.use('emissiveRed').tint(1);
  for (const sx of SIDES) for (const z of [-C.half - 3, C.half + 3]) g.box(sx * (half + 0.5), 7.75, z, 0.16, 0.16, 0.16);
  g.tint(1);

  // The drop plaza in the middle of the deck: where the heavy pod comes down.
  helipadMarks(k, 0, LAYER.road, 0, 6, [0.84, 0.85, 0.86], 'emissiveWhite', false);
  padDisc(k, 0, LAYER.road, 0, 2.2, 'emissiveOrange', [0.5, 0.54, 0.6]);
  g.use('hazard').tint(0.82, 0.78, 0.7);
  for (const sz of SIDES) g.box(0, LAYER.road + LAYER.paint, sz * (C.half - 0.6), half - 1.2, 0.004, 0.3, FACE.py);
  g.tint(1);

  // Under the deck: a catwalk along each wall, a stair from the bed at each end.
  for (const sz of SIDES) {
    const z = sz * (C.half - C.catwalk.width / 2);
    k.catwalk(-C.catwalk.half, z, C.catwalk.half, z, FRONT_LEVEL.catwalk, C.catwalk.width, sz > 0 ? 'left' : 'right');
    for (const sx of SIDES) {
      k.stairs(sx * (C.catwalk.half + C.catwalk.stair), z, CANAL, sx * C.catwalk.half, z, FRONT_LEVEL.catwalk, C.catwalk.width, 'steel', false);
    }
    // Brackets off the canal wall carry it.
    g.use('steelDark');
    for (let x = -C.catwalk.half + 2; x <= C.catwalk.half - 2; x += 7) {
      k.beam(x, FRONT_LEVEL.catwalk - 1.6, sz * C.half, x, FRONT_LEVEL.catwalk - 0.2, sz * (C.half - C.catwalk.width), 0.07, 0.07, 'steelDark');
    }
    k.lampBar(0, -C.bridge.thick - 0.19, sz * 7, 0, 3, 'white', 22, 14);
  }
  // Wreckage in the bed for cover, clear of the stairs.
  solid(k, 'concrete', P.concrete, -3, CANAL, -1.2, 3, CANAL + 1.2, 1.2, { bev: 0.2 });
  tyres(k, 44, CANAL, 6, 4);
  tyres(k, -44, CANAL, -6, 4);
  barrier(k, 60, CANAL, -4, 0.3, 5);
  barrier(k, -60, CANAL, 4, 0.3, 5);
  barrier(k, 100, CANAL, 3, -0.2, 5);
  barrier(k, -100, CANAL, -3, -0.2, 5);

  // Four pillboxes off the corners of the bridge: slits toward the road and the canal, a door away from the canal.
  const U = FRONT_BRIDGE.pillbox;
  for (const [x, z] of FRONT_BRIDGE.pillboxes) {
    const r: Rect = { x0: x - U.halfX, z0: z - U.halfZ, x1: x + U.halfX, z1: z + U.halfZ };
    const away = door(3, 6, 2.6), toward = [slit(1.2, 3.6), slit(5.4, 7.8)];
    blockhouse(k, r, {
      wallH: U.h - 0.8, tint: P.bunker,
      n: z < 0 ? [away] : toward, s: z < 0 ? toward : [away],
      e: x < 0 ? [slit(1.4, 5.6)] : [], w: x < 0 ? [] : [slit(1.4, 5.6)],
    });
    spec.plan!.blocks.push(r);
    sandbags(k, x - Math.sign(x) * 7.5, z - 3, x - Math.sign(x) * 7.5, z + 3, 0, P.hesco);
  }
  // Low walls on the approaches, each side of the highway.
  for (const sz of SIDES) for (const sx of SIDES) {
    barrier(k, sx * 12, 0, sz * 22, 0, 5);
    barrier(k, sx * 12.5, 0, sz * 40, Math.PI / 2, 5);
  }
  k.light(0, 9, 0, P.flood, 60, 34);
  k.light(0, CANAL + 3.4, 0, P.flood, 26, 18);
}

// -------------------------------------------------------------------------------------------------
// The Warpgates
// -------------------------------------------------------------------------------------------------

function buildWarpgate(k: Kit, spec: MapSpec, sz: -1 | 1): void {
  const g = k.geo;
  const W = FRONT_GATE;
  const team = sz < 0 ? P.teamA : P.teamB;
  const ring = sz < 0 ? 'emissiveCyan' as const : 'emissiveOrange' as const;
  /** Along z, toward the canal. */
  const inw = -sz;
  const Z = (d: number) => sz * d;
  const zlo = (d0: number, d1: number) => Math.min(Z(d0), Z(d1));
  const zhi = (d0: number, d1: number) => Math.max(Z(d0), Z(d1));
  const zface = (dir: number) => (dir > 0 ? FACE.pz : FACE.nz);
  const t = W.wall.thick, h = W.wall.h;
  const wall = { thick: t, back: true, bay: 8, lift: 3, mat: 'concrete' as const };

  groundPatch(k, 'concrete', P.concrete, -W.half, zlo(W.d0, W.d1), W.half, zhi(W.d0, W.d1), LAYER.apron, 8);

  // Blast walls: the main gate toward the front, a gate each side, the back shut.
  wallFacing(k, -W.half, Z(W.d0 + t / 2), W.half, Z(W.d0 + t / 2), 0, inw, 0, h, {
    ...wall, openings: [{ u0: W.half - W.mainGate.half, u1: W.half + W.mainGate.half, v0: 0, v1: h }],
  });
  wallFacing(k, -W.half, Z(W.d1 - t / 2), W.half, Z(W.d1 - t / 2), 0, -inw, 0, h, wall);
  for (const sx of SIDES) {
    wallFacing(k, sx * (W.half - t / 2), Z(W.d0 + t), sx * (W.half - t / 2), Z(W.d1 - t), sx, 0, 0, h, {
      ...wall, openings: [{ u0: W.sideGate.d0 - W.d0 - t, u1: W.sideGate.d1 - W.d0 - t, v0: 0, v1: h }],
    });
    spec.plan!.gates.push({ x: sx * W.half, z: Z((W.sideGate.d0 + W.sideGate.d1) / 2), yaw: Math.PI / 2, w: W.sideGate.d1 - W.sideGate.d0, bay: true });
    // The team's band on the front wall, each side of the gate.
    g.use('paintWhite').tint(team[0], team[1], team[2]);
    g.box(sx * (W.half + W.mainGate.half) / 2, h - 1.1, Z(W.d0) + inw * 0.2, (W.half - W.mainGate.half) / 2 - 1, 0.3, 0.015, zface(inw));
    g.tint(1);
    // Gate posts.
    solid(k, 'concreteDark', P.concreteDark, sx * W.mainGate.half - 0.9, 0, zlo(W.d0 - 0.4, W.d0 + t + 0.4), sx * W.mainGate.half + 0.9, h + 1.2, zhi(W.d0 - 0.4, W.d0 + t + 0.4), { bev: 0.14, noClimb: true });
    g.use(ring).tint(1).box(sx * W.mainGate.half, h + 0.9, Z(W.d0 - 0.42), 0.5, 0.04, 0.02, zface(inw));
    g.tint(1);
  }
  spec.plan!.gates.push({ x: 0, z: Z(W.d0), yaw: 0, w: W.mainGate.half * 2, bay: true });
  spec.plan!.walls.push(
    { ax: -W.half, az: Z(W.d0), bx: -W.mainGate.half, bz: Z(W.d0), half: t / 2 }, { ax: W.mainGate.half, az: Z(W.d0), bx: W.half, bz: Z(W.d0), half: t / 2 },
    { ax: -W.half, az: Z(W.d1), bx: W.half, bz: Z(W.d1), half: t / 2 },
  );

  // Corner gun decks at y 8 over the front corners, a stair up to each along the inside of the front wall.
  for (const sx of SIDES) {
    const T = W.tower;
    const x0 = Math.min(sx * T.x0, sx * T.x1), x1 = Math.max(sx * T.x0, sx * T.x1);
    deck(k, 'concrete', P.concrete, x0, zlo(T.d0, T.d1), x1, zhi(T.d0, T.d1), FRONT_LEVEL.high, 0.8, { step: 4 });
    for (const [cx, cd] of [[T.x0 + 1.2, T.d1 - 1.2], [T.x0 + 1.2, T.d0 + t + 0.9], [T.x1 - t - 0.9, T.d1 - 1.2]] as const) {
      k.column(sx * cx, Z(cd), 0, FRONT_LEVEL.high - 0.8, 1.0, 'concrete');
    }
    k.stairs(sx * (T.x0 - 16), Z(W.d0 + t + 2), 0, sx * T.x0, Z(W.d0 + t + 2), FRONT_LEVEL.high, 3, 'steel', true);
    parapet(k, x0, Z(T.d0 + 0.3), x1, Z(T.d0 + 0.3), FRONT_LEVEL.high, P.concrete, { merlon: 2.2, gap: 0.9 });
    parapet(k, sx * (T.x1 - 0.3), Z(T.d0 + 0.6), sx * (T.x1 - 0.3), Z(T.d1), FRONT_LEVEL.high, P.concrete, { merlon: 2.2, gap: 0.9 });
    parapet(k, x0, Z(T.d1 - 0.3), x1 - (sx > 0 ? 0.6 : 0) + (sx < 0 ? 0.6 : 0), Z(T.d1 - 0.3), FRONT_LEVEL.high, P.concrete, { merlon: 2.2, gap: 0.9 });
    spec.plan!.decks.push({ x0, z0: zlo(T.d0, T.d1), x1, z1: zhi(T.d0, T.d1) });
    k.light(sx * 40, FRONT_LEVEL.high + 3, Z(117), P.flood, 30, 22);
  }

  // The command bastion: one tall hall with three doors, the team's spawn. Its roof is the helipad.
  const Bn = W.bastion;
  const r: Rect = { x0: -Bn.half, z0: zlo(Bn.d0, Bn.d1), x1: Bn.half, z1: zhi(Bn.d0, Bn.d1) };
  const front = [door(Bn.half - Bn.door, Bn.half + Bn.door, 3.4), { u0: 5, u1: 12, v0: 4.4, v1: 5.6 }, { u0: 28, u1: 35, v0: 4.4, v1: 5.6 }];
  const sideDoor = [door(sz < 0 ? 9 : 6, sz < 0 ? 12 : 9, 3)];
  blockhouse(k, r, {
    wallH: FRONT_LEVEL.high - 0.8, tint: P.concrete, walkRoof: true, thick: 1, overhang: 0,
    n: sz > 0 ? front : [], s: sz < 0 ? front : [], e: sideDoor, w: sideDoor,
  });
  spec.plan!.blocks.push(r);
  helipadMarks(k, W.helipad.x, FRONT_LEVEL.high, Z(W.helipad.d), W.helipad.r, [0.86, 0.87, 0.88], ring);
  // Roof parapets, open at the balcony.
  parapet(k, -Bn.half, Z(Bn.d1 - 0.3), Bn.half, Z(Bn.d1 - 0.3), FRONT_LEVEL.high, P.concrete);
  for (const sx of SIDES) {
    parapet(k, sx * (Bn.half - 0.3), Z(Bn.d0 + 0.6), sx * (Bn.half - 0.3), Z(Bn.d1 - 0.6), FRONT_LEVEL.high, P.concrete);
    parapet(k, sx * 5.4, Z(Bn.d0 + 0.3), sx * (Bn.half - 0.6), Z(Bn.d0 + 0.3), FRONT_LEVEL.high, P.concrete);
  }
  // A balcony over the front door, with a stair up to it from each side along the front wall.
  deck(k, 'concrete', P.concrete, -5, zlo(Bn.d0 - 3, Bn.d0), 5, zhi(Bn.d0 - 3, Bn.d0), FRONT_LEVEL.high, 0.5, { step: 4 });
  for (const sx of SIDES) {
    k.column(sx * 4.4, Z(Bn.d0 - 2.5), 0, FRONT_LEVEL.high - 0.5, 0.8, 'concrete');
    k.stairs(sx * 19, Z(Bn.d0 - 1.5), 0, sx * 5, Z(Bn.d0 - 1.5), FRONT_LEVEL.high, 2.6, 'steel', true);
  }
  k.rail([-5, FRONT_LEVEL.high, Z(Bn.d0 - 3), 5, FRONT_LEVEL.high, Z(Bn.d0 - 3)]);
  g.use('paintWhite').tint(team[0], team[1], team[2]);
  g.box(0, 3.9, Z(Bn.d0) + inw * 0.18, 4.6, 0.22, 0.015, zface(inw));
  g.tint(1);
  // Inside: lamps, and a low wall off each side door so nobody shoots the length of the hall from outside.
  for (const sx of SIDES) {
    k.lampBar(sx * 10, FRONT_LEVEL.high - 0.99, Z((Bn.d0 + Bn.d1) / 2), 0, 3, 'white', 26, 16);
    solid(k, 'concrete', P.bunker, sx * 14.5 - 0.4, 0, zlo(Bn.d0 + 5, Bn.d0 + 12), sx * 14.5 + 0.4, 2.2, zhi(Bn.d0 + 5, Bn.d0 + 12), { bev: 0.1 });
  }
  solid(k, 'concrete', P.bunker, -4, 0, zlo(Bn.d0 + 5, Bn.d0 + 5.8), 4, 1.3, zhi(Bn.d0 + 5, Bn.d0 + 5.8), { bev: 0.1 });

  // Motor pools under steel canopies, bays facing the yard.
  for (const sx of SIDES) {
    const Pl = W.pool;
    const x0 = Math.min(sx * Pl.x0, sx * Pl.x1), x1 = Math.max(sx * Pl.x0, sx * Pl.x1);
    solid(k, 'steelDark', P.steel, x0, 6.1, zlo(Pl.d0, Pl.d1 - t), x1 - (sx > 0 ? t : 0) + (sx < 0 ? t : 0), 6.4, zhi(Pl.d0, Pl.d1 - t), { bev: 0.06 });
    for (const cd of [Pl.d0 + 0.5, (Pl.d0 + Pl.d1) / 2 - 0.4, Pl.d1 - t - 1.2]) {
      g.use('steelDark').cyl(sx * (Pl.x0 + 0.5), 0, Z(cd), sx * (Pl.x0 + 0.5), 6.1, Z(cd), 0.18, 0.18, 8, false, false);
      k.collide(sx * (Pl.x0 + 0.5), 3.05, Z(cd), 0.2, 3.05, 0.2, 'metal', false);
    }
    for (const cd of [Pl.d0 + 4, Pl.d0 + 10.6, Pl.d0 + 17]) {
      bayMarks(k, sx * (Pl.x0 + Pl.x1) / 2, LAYER.apron, Z(cd), sx > 0 ? Math.PI : 0, 2.7, 5.6, [0.8, 0.66, 0.24]);
    }
    k.lampBar(sx * (Pl.x0 + Pl.x1) / 2, 5.9, Z((Pl.d0 + Pl.d1) / 2), Math.PI / 2, 4, 'white', 28, 18);
  }
  k.light(0, 9, Z(128), P.flood, 56, 34);
}

// -------------------------------------------------------------------------------------------------
// The Fuel Depot
// -------------------------------------------------------------------------------------------------

function authorFuelDepot(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const F = FRONT_FUEL;
  // Four tanks in a bunded pen.
  groundPatch(k, 'concrete', P.concreteDark, -224, -104, -186, -66, LAYER.apron, 8);
  for (const [x, z] of F.tanks) {
    g.tint(P.tank[0], P.tank[1], P.tank[2]);
    tank(k, x, z, 0, F.tank.r, F.tank.h, 'panel', { bands: 2, seg: 24 });
    spec.plan!.blocks.push({ x0: x - F.tank.r, z0: z - F.tank.r, x1: x + F.tank.r, z1: z + F.tank.r });
  }
  g.tint(1);
  for (const [x0, z0, x1, z1] of [[-224.6, -104.6, -185.4, -104], [-224.6, -66, -185.4, -65.4], [-224.6, -104, -224, -66], [-186, -104, -185.4, -88], [-186, -82, -185.4, -66]] as const) {
    solid(k, 'concrete', P.concrete, x0, 0, z0, x1, 1.0, z1, { bev: 0.08 });
  }
  // A walkway over the tanks' tops at y 12, for the look of it, and a flare stack to steer by.
  k.truss(-214, 11.6, -85, -196, 11.6, -85, 1.2, 1.2, 'steelDark', 0.08);
  tower(k, -222, -52, 0, 1.3, 24, []);
  spec.plan!.blocks.push({ x0: -223.5, z0: -53.5, x1: -220.5, z1: -50.5 });

  // The pipe bridge from the pen to the tanker bays, 5.6 m over the yard on two trestles.
  for (const x of [-183, -168]) {
    for (const z of [-87, -83]) {
      g.use('steelDark').cyl(x, 0, z, x, 5.4, z, 0.16, 0.16, 6, false, false);
      k.collide(x, 2.7, z, 0.18, 2.7, 0.18, 'metal', false);
    }
    k.beam(x, 5.4, -87.6, x, 5.4, -82.4, 0.14, 0.16, 'steelDark');
  }
  pipe(k, [-196, 8.5, -85.6, -190, 5.9, -85.6, -160, 5.9, -85.6, -160, 5.9, -91], 0.3, 'steel', 8, 8);
  pipe(k, [-196, 7.2, -84.2, -190, 5.8, -84.2, -164, 5.8, -84.2, -164, 5.8, -91], 0.2, 'rust', 8, 6);
  pipe(k, [-189, 0.4, -72, -186, 0.4, -62, -186, 0.4, -58.2], 0.22, 'steel', 6, 6);

  // Tanker bays: an armoured shed open to the south, 19 m of mouth.
  blockhouse(k, F.bays, { wallH: F.bays.h - 0.8, tint: P.bunker, thick: 1, s: [{ u0: 1.5, u1: 20.5, v0: 0, v1: 5 }] });
  spec.plan!.blocks.push(F.bays);
  for (const x of [-170, -160]) bayMarks(k, x, LAYER.crust, -98, -Math.PI / 2, 2.7, 5.4, [0.8, 0.66, 0.24]);
  k.lampBar(-165, F.bays.h - 0.99, -98, 0, 4, 'white', 28, 18);

  // The pump house: the point is its floor. A door east and south, slits north and west.
  blockhouse(k, F.house, { wallH: F.house.h - 0.8, tint: P.bunker, e: [door(4.5, 7.5, 2.6)], s: [door(6.5, 9.5, 2.6)], n: [slit(3, 6), slit(10, 13)], w: [slit(3.5, 8.5)] });
  spec.plan!.blocks.push(F.house);
  groundPatch(k, 'concrete', P.concreteDark, F.house.x0, F.house.z0, F.house.x1, F.house.z1, LAYER.apron, 5);
  padDisc(k, -186, LAYER.apron, -52, 1.5, 'emissiveWhite', [0.5, 0.54, 0.6]);
  machine(k, -191.5, 0, -55.6, 0, 3, 2, 1.4);
  k.lampBar(-186, F.house.h - 0.99, -52, 0, 2.4, 'white', 22, 12);
  // Baskets off both doors.
  hescoRow(k, -174, -56, -174, -48, 0, P.hesco);
  hescoRow(k, -190, -42, -182, -42, 0, P.hesco);
  hescoRow(k, -168, -60, -160, -60, 0, P.hesco);
  truck(k, -164, 0, -50, 0.4);
  spec.barrels(-181, 0, -88, 3);
  k.light(-186, 8, -70, P.flood, 50, 32);
  k.light(-165, 8, -84, P.flood, 40, 26);
  k.light(-205, 16, -85, P.flood, 40, 30);
}

// -------------------------------------------------------------------------------------------------
// The Radar Array
// -------------------------------------------------------------------------------------------------

function authorRadar(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const R = FRONT_RADAR, T = R.terrace, U = R.bunker;
  const mid = FRONT_LEVEL.mid;
  // The mound: a concrete terrace at y 4, a 10 m ramp up its west face and a stair north and south.
  groundPatch(k, 'concrete', P.concrete, T.x0, T.z0, T.x1, T.z1, mid, 6);
  k.collide((T.x0 + T.x1) / 2, mid / 2, (T.z0 + T.z1) / 2, (T.x1 - T.x0) / 2, mid / 2, (T.z1 - T.z0) / 2, 'concrete');
  const face = { thick: 0.3, collide: false, bay: 6, lift: mid, cap: false } as const;
  wallFacing(k, T.x0, T.z0 + 0.15, T.x1, T.z0 + 0.15, 0, -1, 0, mid, face);
  wallFacing(k, T.x0, T.z1 - 0.15, T.x1, T.z1 - 0.15, 0, 1, 0, mid, face);
  wallFacing(k, T.x1 - 0.15, T.z0, T.x1 - 0.15, T.z1, 1, 0, 0, mid, face);
  wallFacing(k, T.x0 + 0.15, T.z0, T.x0 + 0.15, T.z1, -1, 0, 0, mid, face);
  solidRamp(k, R.ramp.x0, R.ramp.z, 0, R.ramp.x1, R.ramp.z, mid, R.ramp.width, 'concrete', P.concrete);
  const cx = (U.x0 + U.x1) / 2, cz = (U.z0 + U.z1) / 2;
  k.stairs(cx, T.z1 + 8, 0, cx, T.z1, mid, 3, 'steel', true);
  k.stairs(cx, T.z0 - 8, 0, cx, T.z0, mid, 3, 'steel', true);
  spec.plan!.decks.push({ x0: T.x0, z0: T.z0, x1: T.x1, z1: T.z1 });
  // A parapet round the terrace, open at the ramp head and the stair heads.
  for (const [a, b] of splitAt(T.z0, T.z1, [[R.ramp.z - R.ramp.width / 2 - 0.5, R.ramp.z + R.ramp.width / 2 + 0.5]])) {
    parapet(k, T.x0 + 0.35, a, T.x0 + 0.35, b, mid, P.concrete);
  }
  parapet(k, T.x1 - 0.35, T.z0, T.x1 - 0.35, T.z1, mid, P.concrete);
  for (const z of [T.z0 + 0.35, T.z1 - 0.35]) {
    for (const [a, b] of splitAt(T.x0 + 0.7, T.x1 - 0.7, [[cx - 2.2, cx + 2.2]])) parapet(k, a, z, b, z, mid, P.concrete);
  }

  // The bunker: floor at y 4 (the point), roof at y 8. A door west and south, slits the other ways.
  blockhouse(k, U, {
    y: mid, wallH: FRONT_LEVEL.high - mid - 0.8, tint: P.bunker, walkRoof: true, overhang: 0, thick: 0.8,
    w: [door(8.5, 11.5, 2.6)], s: [door(8.5, 11.5, 2.6)], n: [slit(3, 7), slit(13, 17)], e: [slit(4, 8), slit(12, 16)],
  });
  padDisc(k, cx, mid + 0.005, cz, 1.5, 'emissiveWhite', [0.5, 0.54, 0.6]);
  k.lampBar(cx - 5, FRONT_LEVEL.high - 0.99, cz, 0, 2.4, 'white', 22, 12);
  k.lampBar(cx + 5, FRONT_LEVEL.high - 0.99, cz, 0, 2.4, 'white', 22, 12);
  // Up to the roof: a stair along the east wall, a landing at its head.
  k.stairs(U.x1 + 1.6, U.z1 - 2, mid, U.x1 + 1.6, U.z1 - 10, FRONT_LEVEL.high, 2.6, 'steel', true);
  deck(k, 'concrete', P.concrete, U.x1, U.z1 - 14, U.x1 + 2.9, U.z1 - 10, FRONT_LEVEL.high, 0.4, { step: 4 });
  for (const [a, b] of splitAt(U.z0, U.z1, [[U.z1 - 14, U.z1 - 10]])) parapet(k, U.x1 - 0.3, a, U.x1 - 0.3, b, FRONT_LEVEL.high, P.concrete);
  parapet(k, U.x0 + 0.3, U.z0, U.x0 + 0.3, U.z1, FRONT_LEVEL.high, P.concrete);
  parapet(k, U.x0 + 0.6, U.z0 + 0.3, U.x1 - 0.6, U.z0 + 0.3, FRONT_LEVEL.high, P.concrete);
  parapet(k, U.x0 + 0.6, U.z1 - 0.3, U.x1 - 0.6, U.z1 - 0.3, FRONT_LEVEL.high, P.concrete);

  // The dish: a lattice tower on the roof and a 26 m skeletal dish looking south-west over the front.
  const hub = R.dish.y;
  solid(k, 'concreteDark', P.concreteDark, cx - 2.2, FRONT_LEVEL.high, cz - 2.2, cx + 2.2, FRONT_LEVEL.high + 1.4, cz + 2.2, { bev: 0.16, noClimb: true });
  k.truss(cx, FRONT_LEVEL.high + 1.4, cz, cx, hub, cz, 3, 3, 'steelDark', 0.16);
  k.noClimb(() => k.collide(cx, (FRONT_LEVEL.high + hub) / 2, cz, 1.2, (hub - FRONT_LEVEL.high) / 2, 1.2, 'metal', false));
  solid(k, 'steelDark', P.steel, cx - 1.9, hub - 0.6, cz - 1.9, cx + 1.9, hub + 0.5, cz + 1.9, { bev: 0.14, collide: false });
  latticeDish(k, cx - 1.6, hub + 0.4, cz + 1.6, -Math.PI / 4, 0.55, R.dish.r);
  g.use('emissiveRed').tint(1).box(cx, hub + 1.1, cz, 0.25, 0.25, 0.25);
  g.tint(1);

  // Gun pits on the terrace's corners.
  for (const [x, z] of [[T.x0 + 6, T.z0 + 6], [T.x1 - 6, T.z0 + 6], [T.x0 + 6, T.z1 - 6], [T.x1 - 6, T.z1 - 6]] as const) {
    sandbags(k, x - 2.4, z + Math.sign(z - cz) * 2.4, x + 2.4, z + Math.sign(z - cz) * 2.4, mid, P.hesco);
  }
  hescoRow(k, 152, -84, 160, -84, 0, P.hesco);
  hescoRow(k, 152, -56, 160, -56, 0, P.hesco);
  k.light(cx, FRONT_LEVEL.high + 7, cz, P.flood, 50, 32);
  k.light(T.x0 - 6, 7, R.ramp.z, P.flood, 36, 24);
  k.light(cx, hub + 4, cz, P.beacon, 26, 30);
}

// -------------------------------------------------------------------------------------------------
// The Airfield Hangar Bay
// -------------------------------------------------------------------------------------------------

/** One arched hangar: a barrel vault of steel plate in twelve flats on ribs, its north end walled, its south end open. */
function archHangar(k: Kit, spec: MapSpec, cx: number, z0: number, z1: number): void {
  const g = k.geo;
  const A = FRONT_HANGAR.arch;
  const zc = (z0 + z1) / 2, hd = (z1 - z0) / 2;
  const n = 12;
  for (let i = 0; i < n; i++) {
    const t0 = (i / n) * Math.PI, t1 = ((i + 1) / n) * Math.PI;
    const x0 = A.half * Math.cos(t0), y0 = A.h * Math.sin(t0), x1 = A.half * Math.cos(t1), y1 = A.h * Math.sin(t1);
    const len = Math.hypot(x1 - x0, y1 - y0);
    k.push(cx + (x0 + x1) / 2, (y0 + y1) / 2, zc, 0, Math.atan2(y1 - y0, x1 - x0));
    const shade = 0.9 + (i % 3) * 0.05;
    g.use('panel').tint(P.hangar[0] * shade, P.hangar[1] * shade, P.hangar[2] * shade);
    g.slab(0, 0, 0, len / 2 + 0.06, A.thick / 2, hd, 6, FACE.all);
    g.use('steelDark').tint(0.8, 0.84, 0.9);
    for (let rz = -hd + 0.3; rz <= hd - 0.2; rz += (hd * 2 - 0.5) / 6) g.bevel(0, A.thick / 2 + 0.14, rz, len / 2 + 0.07, 0.16, 0.2, 0.05);
    g.tint(1);
    k.noClimb(() => k.collide(0, 0, 0, len / 2 + 0.06, A.thick / 2, hd, 'metal'));
    k.pop();
  }
  // The north end wall: plate filling the arch exactly, chord by chord, with a door for a man in the middle.
  const plate: Rgb = [P.hangar[0] * 0.8, P.hangar[1] * 0.8, P.hangar[2] * 0.82];
  const doorHalf = 1.5, doorTop = 3;
  g.use('panel').tint(plate[0], plate[1], plate[2]);
  for (let i = 0; i < n; i++) {
    const t0 = (i / n) * Math.PI, t1 = ((i + 1) / n) * Math.PI;
    const xa = A.half * Math.cos(t1), ya = A.h * Math.sin(t1), xb = A.half * Math.cos(t0), yb = A.h * Math.sin(t0);
    const cuts = [xa, ...[-doorHalf, doorHalf].filter(c => c > xa && c < xb), xb];
    for (let j = 0; j + 1 < cuts.length; j++) {
      const xl = cuts[j]!, xr = cuts[j + 1]!;
      const tl = ya + ((yb - ya) * (xl - xa)) / (xb - xa), tr = ya + ((yb - ya) * (xr - xa)) / (xb - xa);
      const foot = (xl + xr) / 2 > -doorHalf && (xl + xr) / 2 < doorHalf ? doorTop : 0;
      if (Math.max(tl, tr) - foot < 0.05) continue;
      for (const [z, out] of [[z0 + 0.6, 1], [z0 + 0.1, -1]] as const) {
        // Wound to look into the hangar on one face and out of it on the other. A corner with no height is left out.
        const l = out > 0 ? xl : xr, r = out > 0 ? xr : xl, hl2 = out > 0 ? tl : tr, hr2 = out > 0 ? tr : tl;
        if (hl2 - foot < 1e-3) g.tri(cx + l, foot, z, cx + r, foot, z, cx + r, hr2, z);
        else if (hr2 - foot < 1e-3) g.tri(cx + l, foot, z, cx + r, foot, z, cx + l, hl2, z);
        else g.quad(cx + l, foot, z, cx + r, foot, z, cx + r, hr2, z, cx + l, hl2, z);
      }
      const low = Math.min(tl, tr);
      if (low - foot > 0.4) k.noClimb(() => k.collide(cx + (xl + xr) / 2, (foot + low) / 2, z0 + 0.35, (xr - xl) / 2, (low - foot) / 2, 0.25, 'metal'));
    }
  }
  g.tint(1);
  g.use('steelDark');
  for (const sx of SIDES) g.bevel(cx + sx * (doorHalf + 0.12), doorTop / 2, z0 + 0.35, 0.14, doorTop / 2 + 0.1, 0.34, 0.04);
  g.bevel(cx, doorTop + 0.12, z0 + 0.35, doorHalf + 0.26, 0.14, 0.34, 0.04);
  // A lit header over the mouth and lamps under the crown.
  g.use('steelDark').bevel(cx, A.h - 1.3, z1 - 0.3, 6, 0.35, 0.3, 0.06);
  g.use('emissiveWhite').box(cx, A.h - 1.72, z1 - 0.3, 5.4, 0.03, 0.05, FACE.ny | FACE.pz);
  for (const z of [zc - 11, zc, zc + 11]) {
    k.lampBar(cx, A.h - 0.9, z, 0, 5, 'white', 0, 0);
    k.light(cx, 6.5, z, P.flood, 62, 30);
  }
  groundPatch(k, 'concrete', P.concrete, cx - A.half, z0, cx + A.half, z1, LAYER.apron, 8);
  bayMarks(k, cx, LAYER.apron, zc + 2, -Math.PI / 2, 10, 14, [0.8, 0.66, 0.24]);
  spec.plan!.blocks.push({ x0: cx - A.half, z0, x1: cx - A.half + 1, z1 }, { x0: cx + A.half - 1, z0, x1: cx + A.half, z1 }, { x0: cx - A.half, z0, x1: cx + A.half, z1: z0 + 1 });
}

function authorHangarBay(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const H = FRONT_HANGAR;
  for (const h of H.hangars) archHangar(k, spec, h.x, h.z0, h.z1);

  // The apron in front of the hangars and the runway along the south edge of the field.
  groundPatch(k, 'concrete', P.concrete, H.apron.x0, H.apron.z0, H.apron.x1, H.apron.z1, LAYER.apron, 8);
  const R = H.runway;
  groundPatch(k, 'asphalt', P.asphalt, R.x0, R.z - R.width / 2, R.x1, R.z + R.width / 2, LAYER.road + 0.02, 14);
  g.use('paintWhite').tint(0.84, 0.85, 0.86);
  for (let x = R.x0 + 16; x < R.x1 - 12; x += 16) g.box(x, LAYER.road + LAYER.paint, R.z, 4, 0.004, 0.22, FACE.py);
  for (const end of [R.x0 + 4, R.x1 - 4]) for (let i = -3; i <= 3; i++) if (i !== 0) g.box(end, LAYER.road + LAYER.paint, R.z + i * 2.4, 2.4, 0.004, 0.5, FACE.py);
  for (const s of SIDES) g.box((R.x0 + R.x1) / 2, LAYER.road + LAYER.paint, R.z + s * (R.width / 2 - 0.5), (R.x1 - R.x0) / 2, 0.004, 0.1, FACE.py);
  g.use('emissiveWhite').tint(1);
  for (let x = R.x0 + 8; x <= R.x1 - 8; x += 24) for (const s of SIDES) g.box(x, 0.09, R.z + s * (R.width / 2 + 0.7), 0.12, 0.05, 0.12);
  g.tint(1);

  // A dispersal hardstand south of the runway for what lands and takes off upright.
  groundPatch(k, 'concrete', P.concrete, -196, 110, -144, 124, LAYER.apron, 8);
  helipadMarks(k, -184, LAYER.apron, 117, 5.4, [0.84, 0.85, 0.86]);
  bayMarks(k, -156, LAYER.apron, 117, Math.PI / 2, 5.3, 6.4, [0.8, 0.66, 0.24]);

  // The control tower: a concrete shaft, an open watch deck at y 8 under a steel roof, one long stair up from the east.
  const T = H.tower;
  solid(k, 'concreteDark', P.concreteDark, T.x - 3, 0, T.z - 3, T.x + 3, FRONT_LEVEL.high - 0.8, T.z + 3, { bev: 0.18, noClimb: true });
  deck(k, 'concrete', P.concrete, T.x - T.half, T.z - T.half, T.x + T.half, T.z + T.half, FRONT_LEVEL.high, 0.8, { step: 4 });
  k.stairs(T.stairFoot, T.z, 0, T.x + T.half, T.z, FRONT_LEVEL.high, 3, 'steel', true);
  for (const s of SIDES) {
    parapet(k, T.x - T.half, T.z + s * (T.half - 0.3), T.x + T.half, T.z + s * (T.half - 0.3), FRONT_LEVEL.high, P.concrete, { merlon: 2.2, gap: 0.9 });
    for (const sx of SIDES) g.use('steelDark').cyl(T.x + sx * (T.half - 0.7), FRONT_LEVEL.high, T.z + s * (T.half - 0.7), T.x + sx * (T.half - 0.7), FRONT_LEVEL.high + 3.1, T.z + s * (T.half - 0.7), 0.1, 0.1, 6, false, false);
  }
  parapet(k, T.x - T.half + 0.3, T.z - T.half + 0.6, T.x - T.half + 0.3, T.z + T.half - 0.6, FRONT_LEVEL.high, P.concrete, { merlon: 2.2, gap: 0.9 });
  for (const [a, b] of [[T.z - T.half + 0.6, T.z - 1.9], [T.z + 1.9, T.z + T.half - 0.6]] as const) {
    parapet(k, T.x + T.half - 0.3, a, T.x + T.half - 0.3, b, FRONT_LEVEL.high, P.concrete, { merlon: 1.2, gap: 0.6 });
  }
  solid(k, 'steelDark', P.steel, T.x - T.half - 0.5, FRONT_LEVEL.high + 3.1, T.z - T.half - 0.5, T.x + T.half + 0.5, FRONT_LEVEL.high + 3.4, T.z + T.half + 0.5, { bev: 0.08 });
  g.use('steelDark').cyl(T.x, FRONT_LEVEL.high + 3.4, T.z, T.x, FRONT_LEVEL.high + 9, T.z, 0.12, 0.05, 6, false, true);
  g.use('emissiveRed').tint(1).box(T.x, FRONT_LEVEL.high + 9.1, T.z, 0.18, 0.18, 0.18);
  g.tint(1);
  spec.plan!.blocks.push({ x0: T.x - 3, z0: T.z - 3, x1: T.x + 3, z1: T.z + 3 });

  // The fuel apron east of the hangars: bowsers and drums, and baskets to fight from between the hangar mouths.
  truck(k, -150, 0, 50, Math.PI / 2 + 0.1);
  truck(k, -146, 0, 84, 0.2);
  spec.barrels(-154, 0, 78, 3);
  hescoRow(k, -196, 84, -188, 84, 0, P.hesco);
  hescoRow(k, -154, 62, -154, 70, 0, P.hesco);
  // Crates along the hangar walls, clear of the wings.
  for (const h of H.hangars) for (const s of SIDES) {
    solid(k, 'panel', [0.42, 0.46, 0.52], h.x + s * 12.6 - 1, 0, 57, h.x + s * 12.6 + 1, 1.5, 60.4, { bev: 0.08 });
    solid(k, 'steelDark', P.steel, h.x + s * 12.4 - 0.8, 0, 70, h.x + s * 12.4 + 0.8, 1.2, 72.4, { bev: 0.08 });
  }
  k.light(-192, 13, 86, P.flood, 60, 40);
  k.light(-124, 13, 62, P.flood, 44, 30);
  k.light(-100, 12, 98, P.flood, 40, 34);
}

// -------------------------------------------------------------------------------------------------
// The Mech Foundry
// -------------------------------------------------------------------------------------------------

function authorFoundry(k: Kit, spec: MapSpec): void {
  const g = k.geo;
  const F = FRONT_FOUNDRY, H = F.hall, K = F.block;
  // The plant block: a windowless mass with fins up its faces and two stacks on its roof.
  solid(k, 'concreteDark', P.concreteDark, K.x0, 0, K.z0, K.x1, K.h, K.z1, { bev: 0.4, noClimb: true });
  g.use('concrete').tint(P.concrete[0] * 0.9, P.concrete[1] * 0.9, P.concrete[2] * 0.92);
  for (let z = K.z0 + 4; z <= K.z1 - 4; z += 8) {
    g.bevel(K.x1 + 0.3, K.h / 2, z, 0.5, K.h / 2 - 0.3, 0.7, 0.12);
    g.bevel(K.x0 - 0.3, (H.h + K.h) / 2 + 0.4, z, 0.5, (K.h - H.h) / 2 - 0.5, 0.7, 0.12);
  }
  for (let x = K.x0 + 5; x <= K.x1 - 4; x += 8) for (const z of [K.z0 - 0.3, K.z1 + 0.3]) g.bevel(x, K.h / 2, z, 0.7, K.h / 2 - 0.3, 0.5, 0.12);
  g.tint(1);
  g.use('steelDark').bevel((K.x0 + K.x1) / 2, K.h + 0.25, (K.z0 + K.z1) / 2, (K.x1 - K.x0) / 2 + 0.3, 0.25, (K.z1 - K.z0) / 2 + 0.3, 0.1);
  tower(k, K.x0 + 9, K.z0 + 12, K.h, 1.5, 12, []);
  tower(k, K.x0 + 9, K.z1 - 12, K.h, 1.5, 12, []);
  spec.plan!.blocks.push({ x0: K.x0, z0: K.z0, x1: K.x1, z1: K.z1 });

  // The gantry hall: four portal frames, a pier at the mouth and a beam back to the block, a roof over the lot.
  groundPatch(k, 'concrete', P.concrete, H.x0 - 10, H.z0, H.x1, H.z1, LAYER.apron, 8);
  for (const z of F.frames) {
    solid(k, 'concrete', P.concrete, H.x0, 0, z - 1.2, H.x0 + 3, H.h - 1.4, z + 1.2, { bev: 0.18, noClimb: true });
    solid(k, 'concrete', P.concrete, H.x0, H.h - 1.4, z - 1.2, H.x1, H.h, z + 1.2, { bev: 0.16 });
    g.use('hazard').tint(0.82, 0.78, 0.7);
    g.box(H.x0 - 0.012, 1.6, z, 0.012, 1.4, 1.0, FACE.nx);
    g.tint(1);
    spec.plan!.blocks.push({ x0: H.x0, z0: z - 1.2, x1: H.x0 + 3, z1: z + 1.2 });
  }
  solid(k, 'steelDark', P.steel, H.x0 - 1, H.h, H.z0 - 0.4, H.x1, H.h + 0.5, H.z1 + 0.4, { bev: 0.1 });
  // End walls north and south, each with a door for a man.
  wallFacing(k, H.x0 + 3, H.z0 + 0.5, H.x1, H.z0 + 0.5, 0, -1, 0, H.h - 1.4, { thick: 1, back: true, bay: 8, lift: 4.9, cap: false, openings: [door(12, 15, 3)] });
  wallFacing(k, H.x0 + 3, H.z1 - 0.5, H.x1, H.z1 - 0.5, 0, 1, 0, H.h - 1.4, { thick: 1, back: true, bay: 8, lift: 4.9, cap: false, openings: [door(12, 15, 3)] });

  // In each bay: a launch pad, a travelling crane over it and two service arms off the back wall.
  for (let i = 0; i < F.pads.length; i++) {
    const [px, pz] = F.pads[i]!;
    const z0 = F.frames[i]! + 1.2, z1 = F.frames[i + 1]! - 1.2;
    padDisc(k, px, LAYER.apron, pz, 3.6, 'emissiveOrange', [0.5, 0.54, 0.6]);
    g.use('hazard').tint(0.82, 0.78, 0.7);
    for (const s of SIDES) g.box(px, LAYER.apron + LAYER.paint, pz + s * 5.4, 6, 0.004, 0.22, FACE.py);
    g.tint(1);
    k.ibeam(px + 2, 12.4, z0, px + 2, 12.4, z1, 1.3, 0.8, 'steelDark');
    solid(k, 'paintYellow', [0.5, 0.44, 0.24], px + 1, 11.2, pz - 1.1, px + 3, 12.0, pz + 1.1, { bev: 0.1, collide: false });
    g.use('steelDark').cyl(px + 2, 8.6, pz, px + 2, 11.2, pz, 0.05, 0.05, 5, false, false);
    g.bevel(px + 2, 8.4, pz, 0.3, 0.22, 0.3, 0.08);
    for (const s of SIDES) {
      k.truss(H.x1, 7, pz + s * 4.6, px + 5, 7, pz + s * 4.6, 0.9, 0.9, 'steelDark', 0.07);
      k.lampBar(px, H.h - 1.6, pz + s * 4, Math.PI / 2, 3, 'white', 30, 20);
    }
  }
  for (const z of [F.frames[0]! + 1.6, F.frames[3]! - 1.6]) k.beam(H.x0 + 3, 11.6, z, H.x1, 11.6, z, 0.2, 0.3, 'steelDark');

  // A gallery at y 4 along the block's face, a stair up to it at each end: the hall seen from above, from cover.
  k.catwalk(H.x1 - 3, H.z0 + 3, H.x1 - 3, H.z1 - 3, FRONT_LEVEL.mid, 6, 'right');
  for (const z of [H.z0 + 4.5, H.z1 - 4.5]) k.stairs(H.x1 - 14, z, 0, H.x1 - 6, z, FRONT_LEVEL.mid, 3, 'steel', true);
  for (let z = H.z0 + 6; z <= H.z1 - 6; z += 8.8) {
    g.use('steelDark').cyl(H.x1 - 5.6, 0, z, H.x1 - 5.6, FRONT_LEVEL.mid - 0.2, z, 0.1, 0.1, 6, false, false);
    k.collide(H.x1 - 5.6, 2, z, 0.12, 2, 0.12, 'metal', false);
  }
  spec.plan!.decks.push({ x0: H.x1 - 6, z0: H.z0 + 3, x1: H.x1, z1: H.z1 - 3 });

  // Blast shields off the two outer bays: a slab of concrete on buttresses.
  for (const [sx, sz] of F.shields) {
    solid(k, 'concrete', P.bunker, sx - 0.7, 0, sz - 6, sx + 0.7, 7, sz + 6, { bev: 0.2, noClimb: true });
    for (const off of [-4, 0, 4]) solid(k, 'concreteDark', P.concreteDark, sx + 0.7, 0, sz + off - 0.5, sx + 2.6, 2.6, sz + off + 0.5, { bev: 0.2 });
    g.use('hazard').tint(0.82, 0.78, 0.7);
    g.box(sx - 0.712, 1.4, sz, 0.012, 0.3, 5.6, FACE.nx);
    g.tint(1);
    spec.plan!.blocks.push({ x0: sx - 0.7, z0: sz - 6, x1: sx + 2.6, z1: sz + 6 });
  }
  // Crates and plant on the hall floor between the pads, for a man to fight round.
  machine(k, 190, 0, 55, -Math.PI / 2, 4, 2.6, 1.8);
  machine(k, 190, 0, 73, -Math.PI / 2, 4, 2.6, 1.8);
  solid(k, 'panel', [0.42, 0.46, 0.52], 166, 0, 53.4, 169, 1.6, 55.9, { bev: 0.08 });
  solid(k, 'panel', [0.46, 0.44, 0.4], 166, 0, 72.1, 169, 1.6, 74.6, { bev: 0.08 });
  solid(k, 'steelDark', P.steel, 184, 0, 62.6, 186.4, 1.4, 65.4, { bev: 0.08 });
  k.light(176, 10, 46, P.flood, 44, 28);
  k.light(176, 10, 64, P.flood, 44, 28);
  k.light(176, 10, 82, P.flood, 44, 28);
  k.light(150, 10, 64, P.flood, 46, 32);
  k.light(K.x0 + 9, K.h + 16, (K.z0 + K.z1) / 2, P.beacon, 26, 34);
}

// -------------------------------------------------------------------------------------------------
// Stages, zones, spawns, views
// -------------------------------------------------------------------------------------------------

export const FRONTLINE_STAGES = [
  {
    label: 'Grading the front and cutting the canal',
    run: (k: Kit, spec: MapSpec) => {
      start(spec);
      authorGround(k, spec);
      STAGES_BUILT.add(spec);
    },
  },
  { label: 'Spanning the Bridgehead', run: authorBridgehead },
  {
    label: 'Raising the Warpgates',
    run: (k: Kit, spec: MapSpec) => {
      buildWarpgate(k, spec, -1);
      buildWarpgate(k, spec, 1);
    },
  },
  {
    label: 'Filling the tanks and turning the dish',
    run: (k: Kit, spec: MapSpec) => {
      authorFuelDepot(k, spec);
      authorRadar(k, spec);
    },
  },
  {
    label: 'Rolling out the hangars and firing the foundry',
    run: (k: Kit, spec: MapSpec) => {
      authorHangarBay(k, spec);
      authorFoundry(k, spec);
    },
  },
] as const;

/** Smallest first: a point takes the first zone it is in. */
function zones(spec: MapSpec): void {
  spec.zone('frontline-canal', 'THE CANAL', B.x0, CANAL - 1, -FRONT_CANAL.half - FRONT_CANAL.notch.length, B.x1, -0.6, FRONT_CANAL.half + FRONT_CANAL.notch.length);
  for (const f of FRONTLINE_FACILITIES) {
    spec.zone(`frontline-${f.id}`, f.name, f.yard.x0, -1, f.yard.z0, f.yard.x1, 60, f.yard.z1);
  }
  spec.zone('frontline-north', 'NORTH SECTOR', B.x0, -1, B.z0, B.x1, 60, 0);
  spec.zone('frontline-south', 'SOUTH SECTOR', B.x0, -1, 0, B.x1, 60, B.z1);
  spec.zone('frontline-sky', 'IRON FRONT', B.x0, B.y0, B.z0, B.x1, B.y1, B.z1);
}

function spawns(spec: MapSpec): void {
  const ground = (x: number, z: number, zone: string): SpawnPoint => ({ position: new THREE.Vector3(x, 0.1, z), zone, kind: 'ground' });
  const groundSpawns: SpawnPoint[] = [];
  for (const sz of SIDES) {
    for (const x of [-120, -60, 60, 120]) groundSpawns.push(ground(x, sz * 66, sz < 0 ? 'frontline-north' : 'frontline-south'));
    for (const z of [30, 50, 90]) groundSpawns.push(ground(0, sz * z, sz < 0 ? 'frontline-north' : 'frontline-south'));
    for (const sx of SIDES) groundSpawns.push(ground(sx * 140, sz * 40, sz < 0 ? 'frontline-north' : 'frontline-south'));
  }
  const airSpawns: SpawnPoint[] = [];
  for (const [x, z] of [[-220, -150], [0, -160], [220, -150], [220, 150], [0, 160], [-220, 150], [-230, 0], [230, 0]] as const) {
    airSpawns.push({ position: new THREE.Vector3(x, 80, z), zone: 'frontline-sky', kind: 'air' });
  }
  spec.spawns = [...groundSpawns, ...airSpawns];
  for (const s of groundSpawns) spec.gate(s.zone, s.position.x, s.position.y, s.position.z);

  for (const sz of SIDES) {
    for (const sx of SIDES) {
      spec.pickup(sx * 60, 0, sz * 50);
      spec.pickup(sx * 110, 0, sz * 30);
      spec.pickup(sx * 50, CANAL, sz * 4);
    }
    spec.pickup(0, 0, sz * 60);
  }
  spec.pickup(0, CANAL, 0);

  // Outside ARBITRATION the contractor arrives in the North Warpgate's yard, looking south down the highway.
  const south = Math.PI;
  for (const x of [-6, -2, 2, 6]) spec.playerSpawns.push({ position: new THREE.Vector3(x, 0.1, -128), yaw: south });
}

function views(spec: MapSpec): void {
  const eye = 1.62;
  spec.view('overview', -120, 150, 250, 0, 0, 0);
  spec.view('front', 0, 60, -190, 0, 0, 0);
  spec.view('bridgehead', -46, 16, -40, 0, 3, 0);
  spec.view('bridgeDeck', 0, eye, -30, 0, 3, 10);
  spec.view('canal', -60, CANAL + eye, 0, 0, CANAL + 2, 0);
  spec.view('catwalk', -14, FRONT_LEVEL.catwalk + eye, 10.5, 12, FRONT_LEVEL.catwalk + 1, 10.5);
  spec.view('northGate', 0, 18, -80, 0, 5, -140);
  spec.view('northYard', 0, eye, -116, 0, 4, -146);
  spec.view('southGate', 0, 18, 80, 0, 5, 140);
  spec.view('fuel', -150, 16, -34, -196, 5, -80);
  spec.view('pumpHouse', -168, eye, -52, -186, 1.4, -52);
  spec.view('radar', 130, 22, -30, 186, 14, -70);
  spec.view('radarRoof', 178, FRONT_LEVEL.high + eye, -62, 190, 20, -74);
  spec.view('hangar', -150, 14, 112, -192, 5, 64);
  spec.view('hangarIn', -173, eye, 78, -173, 5, 46);
  spec.view('runway', -60, 5, 98, -230, 2, 98);
  spec.view('foundry', 128, 16, 30, 180, 8, 64);
  spec.view('foundryBay', 158, eye, 64, 190, 6, 64);
  spec.view('lane', -14, eye, -100, -14, 1, -70);
  spec.view('sky', 180, 150, 190, 0, 0, 0);
}

/** Zones, spawns and views. Builds the geometry first when the stages have not been run on this spec. */
export function authorFrontline(k: Kit, spec: MapSpec): void {
  if (!STAGES_BUILT.has(spec)) {
    for (const stage of FRONTLINE_STAGES) stage.run(k, spec);
  }
  zones(spec);
  spawns(spec);
  views(spec);
}
