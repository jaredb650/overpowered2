/**
 * The Rim (`map: 'sump_rim'`): Part 1 of The Sump (Form 7743-R). The surface war on the lip of Tallow Rendering Works.
 *
 * A lane 78 m wide running south to north: the Pad, the Marshalling Yard, Line One, the Spoil, the Lip, and the Haul Ramp
 * down the pit's south wall to the Blast Gate. The Slurry Trench runs down its whole east side, with TIAMAT's East Rim 6 m
 * up on the far bank. North of it all is the Sump: an open pit 28 m deep with the Bore Lid on its floor.
 *
 * Every place and number comes from `plan.ts`. The builders:
 *   `ground.ts`   the lane with its cuts, the land outside the wall, the perimeter, the west stacks.
 *   `yard.ts`     the Pad, the yard, Line One with its glacis, wire and sally frames.
 *   `spoil.ts`    the heaps, the berm and its cut, the drain, the burnt Docket.
 *   `eastRim.ts`  the trench, its banks and outfalls, the East Rim deck and the breach.
 *   `scenery.ts`  what has no collider: the skyline tips, the pour, crust, ruts, stains, ash and the wear on every surface.
 *   `pit.ts`      the Lip, the adit, the ramp, the gate and its lock, the pit and the Lid.
 * The moving leaf of every gate in `GATES` is the mission's (`campaign/doors.ts`); the map builds what it runs in.
 */
import * as THREE from 'three';
import type { SpawnPoint } from '../../../core/contracts';
import type { Kit } from '../../kit/kit';
import type { MapSpec } from '../spec';
import { authorRimEast } from './eastRim';
import { authorRimGround } from './ground';
import { authorRimLip, authorRimRamp, authorRimSump } from './pit';
import {
  COVER_LINES, GATES, PIT, PLAYER_SPAWNS, rampY, ROADS, SPACES, SUMP_RIM_ANCHORS, SUMP_RIM_BOUNDS, SUMP_RIM_FELL_OUT_Y, SUMP_RIM_PLACES, TIAMAT_LEAP,
} from './plan';
import { authorRimScenery, rimScenery } from './scenery';
import { authorRimSpoil } from './spoil';
import { authorRimLine, authorRimYard } from './yard';

export * from './plan';

const B = SUMP_RIM_BOUNDS;
/** Specs whose geometry has been built, so `authorSumpRim` after `SUMP_RIM_STAGES` builds nothing twice. */
const STAGES_BUILT = new WeakSet<MapSpec>();

const TINT: Readonly<Record<string, readonly [number, number, number]>> = {
  pad: [0.3, 0.36, 0.44], yard: [0.2, 0.23, 0.28], line: [0.26, 0.26, 0.24], spoil: [0.18, 0.18, 0.2], lip: [0.26, 0.28, 0.32],
  ramp: [0.3, 0.32, 0.36], apron: [0.3, 0.32, 0.36], lock: [0.34, 0.24, 0.22], trench: [0.24, 0.22, 0.1], eastrim: [0.2, 0.22, 0.26], pit: [0.08, 0.08, 0.1],
};

function start(k: Kit, spec: MapSpec): void {
  spec.reactor = null;
  rimScenery(k, spec);
  spec.killY = SUMP_RIM_FELL_OUT_Y;
  spec.plan = {
    fills: SPACES.map(s => ({ x0: s.x0, z0: s.z0, x1: s.x1, z1: s.z1, rgb: TINT[s.id] ?? [0.2, 0.2, 0.22], label: s.name })),
    walls: [], blocks: [], decks: [], gates: [], doors: [],
  };
  spec.roads = Object.entries(ROADS).map(([id, r]) => ({ id, points: r.stops.map(s => [s.at[0], s.at[2]] as const), width: 6 }));
}

export const SUMP_RIM_STAGES = [
  {
    label: 'Grading the Rim & raising the wall',
    run: (k: Kit, spec: MapSpec) => {
      start(k, spec);
      authorRimGround(k, spec);
      STAGES_BUILT.add(spec);
    },
  },
  { label: 'Pouring the Pad & the Marshalling Yard', run: authorRimYard },
  { label: 'Digging Line One', run: authorRimLine },
  { label: 'Tipping the Spoil', run: authorRimSpoil },
  { label: 'Flooding the Slurry Trench', run: authorRimEast },
  {
    label: 'Cutting the Lip & the Haul Ramp',
    run: (k: Kit, spec: MapSpec) => {
      authorRimLip(k, spec);
      authorRimRamp(k, spec);
    },
  },
  {
    label: 'Opening the Sump',
    run: (k: Kit) => {
      authorRimSump(k);
      // Last: it wears and weathers everything the other stages built.
      authorRimScenery(k);
    },
  },
] as const;

/** Tightest first, so `zoneAt` names the smallest place a point is in. */
function zones(spec: MapSpec): void {
  const order = ['lock', 'apron', 'ramp', 'pad', 'line', 'lip', 'spoil', 'yard', 'trench', 'eastrim', 'pit'];
  for (const id of order) {
    const s = SPACES.find(p => p.id === id)!;
    const y0 = id === 'ramp' ? -17 : s.floor - 2;
    spec.zone(`rim-${s.id}`, s.name, s.x0, y0, s.z0, s.x1, s.ceil ?? B.y1, s.z1);
  }
  spec.zone('rim-works', 'TALLOW RENDERING WORKS', B.x0, B.y0, B.z0, B.x1, B.y1, B.z1);
}

/** Open ground a body can stand on, by zone: for the modes that ask the map where to put things. The mission uses the plan's own zones. */
const GROUND_SPAWNS: readonly (readonly [number, number, number, string])[] = [
  [-8, 0, 80, 'rim-yard'], [-30, 0, 86, 'rim-yard'], [8, 0, 76, 'rim-yard'],
  [-36, 0, 47, 'rim-spoil'], [10, 0, 46, 'rim-spoil'], [-12, 0, 40, 'rim-spoil'], [11, 0, 36, 'rim-spoil'], [-36, 0, 31, 'rim-spoil'],
  [-48, 0, 39.5, 'rim-spoil'], [19.5, 0, 36, 'rim-spoil'], [-20, 0, 29.5, 'rim-spoil'], [0, 0, 25.5, 'rim-spoil'],
  [-10, 0, 8, 'rim-lip'], [6, 0, 12, 'rim-lip'], [12, 0, 3, 'rim-lip'],
  [0, rampY(0), -8, 'rim-ramp'], [-21, rampY(-21), -8, 'rim-ramp'], [-40, rampY(-40), -8, 'rim-ramp'], [-64, rampY(-64), -9, 'rim-apron'],
];

const AIR_SPAWNS: readonly (readonly [number, number, number])[] = [
  [-40, 6, -44], [-6, 8, -36], [14, 6, -52], [-44, 22, 30], [-52, 24, 24], [-34, 20, 36], [70, 24, 78], [-70, 30, 90],
];

const PICKUPS: readonly (readonly [number, number, number])[] = [
  [-6, 0, 96], [18.5, 0, 71], [-45, 0, 38.8], [-21, 0, 40], [14.6, 0, 50.5], [-28, 0, 16.5], [-58.5, rampY(-58.5), -3.6],
];

function spawns(spec: MapSpec): void {
  const ground: SpawnPoint[] = GROUND_SPAWNS.map(([x, y, z, zone]) => ({ position: new THREE.Vector3(x, y + 0.1, z), zone, kind: 'ground' }));
  const air: SpawnPoint[] = AIR_SPAWNS.map(([x, y, z]) => ({ position: new THREE.Vector3(x, y, z), zone: 'rim-works', kind: 'air' }));
  spec.spawns = [...ground, ...air];
  for (const [x, y, z, zone] of GROUND_SPAWNS) spec.gate(zone, x, y + 0.1, z);
  for (const [x, y, z] of PICKUPS) spec.pickup(x, y, z);
  for (const s of PLAYER_SPAWNS) spec.playerSpawns.push({ position: new THREE.Vector3(s.x, s.y + 0.1, s.z), yaw: s.yaw });
}

function views(spec: MapSpec): void {
  const eye = 1.62;
  const look = (name: string, x: number, y: number, z: number, lx: number, ly: number, lz: number) => spec.view(name, x, y + eye, z, lx, ly, lz);
  const pad = SUMP_RIM_ANCHORS.pad_lz.at, gate = GATES.blastGate.at, leap = TIAMAT_LEAP, slot = COVER_LINES.lineParapet.slots[3]!;
  spec.view('overview', -96, 86, 150, -10, -4, 20);
  spec.view('flyin', 20, 33, 80, -20, 0, 30);
  spec.view('northRim', -52, 36, -86, -10, -20, -30);
  spec.view('eastRimAir', 92, 31, 50, 20, 2, 40);
  look('pad', pad[0], pad[1], pad[2] + 6, -8, 2, 66);
  look('yard', -8, 0, 90, -10, 2, 60);
  look('trench', slot[0], slot[1], slot[2] + 1, slot[0], 0.6, 40);
  look('rack', -8, -1.6, 61.4, -12, -0.8, 62.4);
  look('sally', 10, 0, 68, 10, 1.5, 56);
  look('spoil', 10, 0, 50, 4, 2.5, 22);
  look('spoilWest', -36, 0, 50, -34, 2, 24);
  look('heapTop', -22, 3.4, 45.4, 30, 5, 34);
  look('eastRim', -10, 0, 40, leap.from[0], leap.from[1] + 2, leap.from[2]);
  look('burntDocket', -3, 0, 31, -11, 1.2, 27);
  look('cut', 12, 0, 30, 12, 1.5, 12);
  look('lip', 12, 0, 18, -4, 2, -4);
  look('leap', leap.to[0] - 10, 0, leap.to[2] + 8, leap.from[0], leap.apexY - 4, leap.from[2]);
  look('rampHead', 19, 0, -3, -30, -12, -9);
  look('rampDown', 6, rampY(6), -8, -40, -13, -8);
  look('landing', -18, -8, -9, -21, -5.5, -2);
  look('pitFromLanding', -21, -8, -12, PIT.lid[0], PIT.lid[1], PIT.lid[2]);
  look('gate', gate[0] + 14, gate[1], gate[2], gate[0], gate[1] + 3.5, gate[2]);
  look('lock', -74, -16, -8, -88, -13, -8);
  look('overlook', SUMP_RIM_PLACES.tiamatRampOverlook.at[0], SUMP_RIM_PLACES.tiamatRampOverlook.at[1], SUMP_RIM_PLACES.tiamatRampOverlook.at[2], -10, -8, -8);
  spec.view('pit', 30, 4, -66, PIT.lid[0], PIT.lid[1], PIT.lid[2]);
  spec.view('lid', PIT.lid[0], 6, PIT.z0, PIT.lid[0], PIT.lid[1], PIT.lid[2]);
}

/**
 * Names the zones, spawns, pickups and views. Builds the geometry too if `SUMP_RIM_STAGES` has not already run on this spec.
 */
export function authorSumpRim(k: Kit, spec: MapSpec): void {
  if (!STAGES_BUILT.has(spec)) for (const stage of SUMP_RIM_STAGES) stage.run(k, spec);
  zones(spec);
  spawns(spec);
  views(spec);
}
