/**
 * The Rendering Works (`sump_works`): Part 2 of The Sump (Form 7743-R). Indoors from the first step to the last.
 *
 * `plan.ts` holds every room, height, gate, anchor, spawn zone and route. The four files here build them:
 *   `yard.ts`       the Decon Airlock, the Sorting Yard and its cull room;
 *   `receiving.ts`  the Receiving Hall, where The Misprint hangs: crane rails, the three winch stations, floor lanes;
 *   `vats.ts`       the Vat Gallery behind its glass, and the Cracked Vat Wing with its catwalks;
 *   `dropShaft.ts`  the shaft lock and the Drop: ramp, break, wall-run panel, stair tower, perches, freight lift.
 * `shell.ts` has what they share. This file sets the stages, and declares zones, spawns, pickups and views.
 *
 * Gates: every opening in plan.GATES is cut and framed here. The leaves that shut them are the mission's
 * (src/campaign/doors.ts makes them from the same plan), so with no mission running every gate stands open.
 */
import * as THREE from 'three';
import type { SpawnPoint } from '../../../core/contracts';
import type { Kit } from '../../kit/kit';
import type { MapSpec } from '../spec';
import { authorDrop } from './dropShaft';
import {
  BREACH_VATS, CEIL, LANDINGS, LV, PLAYER_SPAWNS, RAMP_BREAK, SHAFT, SPACES, SPAWN_ZONES, SUMP_WORKS_BOUNDS, SUMP_WORKS_FELL_OUT_Y,
  SUMP_WORKS_PLACES, SUMP_WORKS_RACKS, WING,
} from './plan';
import { authorReceiving } from './receiving';
import { authorVats } from './vats';
import { authorYard } from './yard';

/**
 * The zone of every space in plan.SPACES, by the space's id. A zone's id carries the name of the room it sounds like
 * (src/audio/reverb.ts picks the reverb by it): the halls ring like the foundry, the steel rooms like the refinery, the
 * gallery like a tunnel, and the Drop like the reactor's drum.
 */
export const SUMP_WORKS_ZONES = {
  airlock: 'refinery-works-airlock',
  cull: 'refinery-works-cull',
  shaftlock: 'refinery-works-shaftlock',
  link: 'transit-works-link',
  cross: 'transit-works-cross',
  gallery: 'transit-works-gallery',
  yard: 'foundry-works-yard',
  hall: 'foundry-works-hall',
  wing: 'foundry-works-wing',
  shaft: 'core-works-shaft',
} as const satisfies Record<string, string>;
const zoneOf = (id: string): string => (SUMP_WORKS_ZONES as Record<string, string>)[id] ?? SUMP_WORKS_ZONES.shaft;

/** The chart's colour for each space. */
const TINTS: Record<string, readonly [number, number, number]> = {
  airlock: [0.36, 0.44, 0.5], yard: [0.5, 0.4, 0.26], cull: [0.5, 0.22, 0.2], hall: [0.46, 0.42, 0.36], link: [0.2, 0.34, 0.4],
  gallery: [0.2, 0.42, 0.48], cross: [0.2, 0.34, 0.4], wing: [0.3, 0.42, 0.44], shaftlock: [0.36, 0.44, 0.5], shaft: [0.16, 0.18, 0.22],
};

function start(spec: MapSpec): void {
  spec.reactor = null;
  spec.killY = SUMP_WORKS_FELL_OUT_Y;
  // Indoors and underground: the air hardly moves, and everything is damp.
  spec.wind = { dirX: -0.4, dirZ: -0.92, speed: 0.4, gust: 0.2, dryness: 0.5, wetness: 0.3 };
  spec.plan = {
    fills: SPACES.map(s => ({ x0: s.x0, z0: s.z0, x1: s.x1, z1: s.z1, rgb: TINTS[s.id] ?? [0.3, 0.34, 0.4], label: s.name })),
    walls: [], blocks: [], decks: [], gates: [], doors: [],
  };
}

export const SUMP_WORKS_STAGES = [
  {
    label: 'Cycling the Decon Airlock',
    run: (k: Kit, spec: MapSpec) => {
      start(spec);
      authorYard(k, spec);
    },
  },
  { label: 'Hanging Batch 7712-O', run: authorReceiving },
  { label: 'Filling the vats', run: authorVats },
  { label: 'Sinking the Drop', run: authorDrop },
] as const;

/** Smallest first, so `zoneAt` finds the tightest. The shaft's zone runs from its floor to its roof. */
function zones(spec: MapSpec): void {
  const order = [...SPACES].sort((a, b) => (a.x1 - a.x0) * (a.z1 - a.z0) - (b.x1 - b.x0) * (b.z1 - b.z0));
  for (const s of order) {
    const top = LV.floor + (s.ceil ?? CEIL.hall) + 1;
    spec.zone(zoneOf(s.id), s.name, s.x0, s.floor - 1, s.z0, s.x1, top, s.z1);
  }
  const B = SUMP_WORKS_BOUNDS;
  spec.zone('core-works', 'THE RENDERING WORKS', B.x0, B.y0, B.z0, B.x1, B.y1, B.z1);
}

/** The zone a spot on the floor is in. */
function zoneAt(x: number, z: number): string {
  const s = SPACES.find(q => x >= q.x0 && x <= q.x1 && z >= q.z0 && z <= q.z1);
  return s ? zoneOf(s.id) : 'core-works';
}

/**
 * Where enemies come up when no mission is placing them: a few spots in each of the plan's spawn zones that stand on a
 * floor. The Drop's are in the mission's hands: its Leapers and Spitters start on walls and ledges.
 */
function spawns(spec: MapSpec): void {
  const Z = SPAWN_ZONES, P = SUMP_WORKS_PLACES, F = LV.floor;
  const mid = (WING.z0 + WING.z1) / 2;
  const at: [number, number, number][] = [
    [-14.5, F, (Z.yardNorth.min[2] + Z.yardNorth.max[2]) / 2 - 1], [0, F, (Z.yardNorth.min[2] + Z.yardNorth.max[2]) / 2 - 1],
    [14.5, F, (Z.yardNorth.min[2] + Z.yardNorth.max[2]) / 2 - 1],
    [(Z.yardWest.min[0] + Z.yardWest.max[0]) / 2, F, 35], [(Z.yardWest.min[0] + Z.yardWest.max[0]) / 2, F, 49],
    [(Z.yardCull.min[0] + Z.yardCull.max[0]) / 2, F, (Z.yardCull.min[2] + Z.yardCull.max[2]) / 2],
    [-16, F, (Z.hallHatches.min[2] + Z.hallHatches.max[2]) / 2], [0, F, (Z.hallHatches.min[2] + Z.hallHatches.max[2]) / 2],
    [16, F, (Z.hallHatches.min[2] + Z.hallHatches.max[2]) / 2],
    [...P.feedDropA.at], [...P.feedDropB.at], [...P.feedDropC.at],
    // In front of each cracked vat, on the side its crack is.
    ...BREACH_VATS.map(v => [v.at[0], v.at[1], v.at[2] + (v.at[2] < mid ? 1 : -1) * (v.radius + 2.2)] as [number, number, number]),
    [...P.howlerPerch.at],
  ];
  const ground: SpawnPoint[] = at.map(([x, y, z]) => ({ position: new THREE.Vector3(x, y + 0.1, z), zone: zoneAt(x, z), kind: 'ground' }));
  spec.spawns = ground;
  for (const s of ground) spec.gate(s.zone, s.position.x, s.position.y, s.position.z);

  for (const r of Object.values(SUMP_WORKS_RACKS)) spec.pickup(r.at[0], r.at[1], r.at[2]);
  for (const s of PLAYER_SPAWNS) spec.playerSpawns.push({ position: new THREE.Vector3(s.x, s.y + 0.1, s.z), yaw: s.yaw });
}

function views(spec: MapSpec): void {
  const eye = 1.62, F = LV.floor;
  const look = (name: string, x: number, y: number, z: number, lx: number, ly: number, lz: number) => spec.view(name, x, y + eye, z, lx, ly, lz);
  look('airlock', 0, F, 76.4, 0, F + 1.6, 62);
  look('airlockBack', 0, F, 64, 0, F + 1.8, 78);
  look('yard', -3, F, 58.6, 4, F + 2.6, 24);
  look('yardLanes', 14.5, F, 57.5, 14.5, F + 1.4, 26);
  spec.view('yardHigh', -26, F + 6.6, 58, 18, F, 28);
  look('yardCrates', 3, F, 47, 14, F + 1.4, 52);
  look('cull', 25.4, F, 43.5, 34, F + 1.4, 39.5);
  look('hall', 0, F, 18.6, 0, F + 5, 0);
  look('hallFloor', -26, F, 16.5, 12, F + 1, -6);
  spec.view('hallHigh', -27, F + 8.2, 17.5, 10, F + 1, -6);
  look('winch', -17, F, 4.5, -29, F + 6.6, 10);
  look('hallExit', 14, F, 4, 30, F + 2, -6);
  look('gallery', 45, F, -4.5, 45, F + 1.8, -50);
  look('galleryGlass', 46.6, F, -27, 37, F + 2, -33);
  look('galleryEast', 43.4, F, -40, 53, F + 2, -34);
  look('galleryEnd', 45, F, -56.5, 30, F + 1.8, -58);
  look('wing', 25, F, -57, -10, F + 3, -42);
  look('wingVat', 7, F, -45, 16, F + 2.2, -52);
  look('wingCatwalk', 20, F + LV.catwalk, -45, -22, F + 3.6, -46);
  look('wingStair', 22, F, -34, 26, F + 3, -44);
  look('shaftLock', -35.5, F, -30, -52, F + 0.6, -31);
  const top = LANDINGS.top;
  look('dropTop', top.x1 - 1.4, top.y, top.z0 + 1.2, -70, -20, -56);
  spec.view('dropDown', top.x0 + 0.6, top.y + 2.4, top.z0 + 0.4, SHAFT.void.x0 + 14, SHAFT.floorY, SHAFT.void.z0 + 16);
  const near = RAMP_BREAK.nearLip;
  look('dropBreak', near[0] + 0.6, near[1] + 1.2, near[2] + 5, near[0] - 1, near[1] - 4, RAMP_BREAK.farZ);
  spec.view('dropPanel', -72, near[1] + 1, near[2] + 2, RAMP_BREAK.wallRun.x, near[1] - 1.5, (RAMP_BREAK.nearZ + RAMP_BREAK.farZ) / 2);
  spec.view('dropTower', -62, -3, -41.5, -55, -9, -34);
  spec.view('dropTowerFoot', -57, SHAFT.floorY + 1.6, -45, -55, SHAFT.floorY + 4, -34);
  look('dropLanding', -78, LANDINGS.southWest.y, -28, -81.5, LANDINGS.southWest.y - 1, -40);
  look('dropSouthLeg', -54, -0.6, -28.5, -76, -6, -28.5);
  look('galleryFloor', 45, F, -7, 45, F, -16);
  look('dropFloor', -50, SHAFT.floorY, -40, -64, SHAFT.floorY + 2, -48);
  spec.view('dropUp', -64, SHAFT.floorY + 2, -60, -62, 0, -40);
  spec.view('overview', 30, 72, 92, -12, 0, -8);
}

export function authorSumpWorks(_k: Kit, spec: MapSpec): void {
  zones(spec);
  spawns(spec);
  views(spec);
}

export {
  SUMP_WORKS_ATMOSPHERE, SUMP_WORKS_BOUNDS, SUMP_WORKS_HUB, SUMP_WORKS_LEVELS, SUMP_WORKS_LIGHT_BOUNDS, SUMP_WORKS_LIGHT_CELL,
} from './plan';
export * from './plan';
