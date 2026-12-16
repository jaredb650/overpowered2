/** Badlands. Keep the convoys on the spokes and ring. Each sector between
 * them is an independent demolition site with a way in from either side. */
import * as THREE from 'three';
import type { SpawnPoint } from '../../../core/contracts';
import type { Kit } from '../../kit/kit';
import type { MapSpec } from '../spec';
import { halls } from './halls';
import { landmarks } from './landmarks';
import { jumps, roads } from './motorpool';
import { terrain } from './terrain';
import {
  BADLANDS_BOUNDS, BADLANDS_CONVOY_LANES, BADLANDS_FLIGHT_BOUNDS, BADLANDS_HALLS,
  BADLANDS_HUB_PT, BADLANDS_LANDMARKS, BADLANDS_PICKUP_SPOTS, BADLANDS_PLAYER_SPAWN,
  BADLANDS_RING_WAYPOINTS, BADLANDS_SKY_SPAWNS,
} from './plan';

export * from './plan';
export const BADLANDS_HUB = new THREE.Vector3(...BADLANDS_HUB_PT);

const STAGES_BUILT = new WeakSet<MapSpec>();

function basin(k: Kit, spec: MapSpec): void {
  spec.reactor = null;
  spec.killY = BADLANDS_BOUNDS.y0;
  const edge = BADLANDS_BOUNDS.x1;
  spec.plan = {
    fills: [
      { x0: -edge, z0: -edge, x1: edge, z1: edge, rgb: [0.46, 0.33, 0.21], label: '' },
      { x0: -13, z0: -175, x1: 13, z1: -19, rgb: [0.23, 0.22, 0.21], label: '36' },
      { x0: -17, z0: -17, x1: 17, z1: 17, rgb: [0.32, 0.31, 0.29], label: 'FRAME PAD' },
    ],
    walls: [], blocks: [], decks: [], gates: [], doors: [],
  };
  spec.roads = [
    ...BADLANDS_CONVOY_LANES.map(lane => ({ id: lane.id, points: [lane.spawn, ...lane.route], width: 12 })),
    { id: 'inner_ring', points: [...BADLANDS_RING_WAYPOINTS, BADLANDS_RING_WAYPOINTS[0]!], width: 12 },
  ];
  terrain(k, spec);
  roads(k, spec);
  STAGES_BUILT.add(spec);
}

export const BADLANDS_STAGES = [
  { label: 'Cutting the sandstone basin', run: basin },
  { label: 'Rigging the jump ramps', run: jumps },
  { label: 'Roofing the freight halls', run: halls },
  { label: 'Pressurising the salt works', run: landmarks },
] as const;

function zones(spec: MapSpec): void {
  const sky = BADLANDS_BOUNDS.y1;
  spec.zone('badlands-pad', 'FRAME STAGING PAD', -18, -1, -18, 18, 30, 18);
  for (const site of [...Object.values(BADLANDS_LANDMARKS), ...BADLANDS_HALLS]) {
    const { x, z, label } = site;
    const id = site.id === BADLANDS_LANDMARKS.fuelDepot.id ? 'badlands-fuel' : site.id.replace('.', '-');
    spec.zone(id, label, x - 19, -1, z - 19, x + 19, 40, z + 19);
    spec.plan!.fills.push({ x0: x - 15, z0: z - 15, x1: x + 15, z1: z + 15, label,
      rgb: 'number' in site ? [0.2, 0.34, 0.34] : [0.46, 0.26, 0.18] });
  }
  spec.zone('badlands-basin', 'CENTRAL SALT BASIN', -68, -1, -68, 68, sky, 68);
  const { x0, x1, y0, z0, z1 } = BADLANDS_FLIGHT_BOUNDS;
  spec.zone('badlands-outer', 'THE BADLANDS', x0, y0, z0, x1, sky, z1);
}

function spawns(spec: MapSpec): void {
  const groundSpawns: SpawnPoint[] = [
    // Inner ring road & basin perimeter
    ...BADLANDS_RING_WAYPOINTS.map(([x, z]): SpawnPoint => ({
      position: new THREE.Vector3(x, 0.1, z),
      zone: 'badlands-basin',
      kind: 'ground',
    })),
    // Outer radial avenue entry points
    ...BADLANDS_CONVOY_LANES.map((lane): SpawnPoint => ({
      position: new THREE.Vector3(lane.route[0]![0], 0.1, lane.route[0]![1]),
      zone: 'badlands-outer',
      kind: 'ground',
    })),
  ];

  const airSpawns: SpawnPoint[] = BADLANDS_SKY_SPAWNS.map(([x, y, z]) => ({
    position: new THREE.Vector3(x, y, z),
    zone: 'badlands-outer',
    kind: 'air',
  }));

  spec.spawns = [...groundSpawns, ...airSpawns];
  for (const s of groundSpawns) spec.gate(s.zone, s.position.x, s.position.y, s.position.z);
  for (const [x, y, z] of BADLANDS_PICKUP_SPOTS) spec.pickup(x, y, z);

  spec.playerSpawns.push(
    { position: new THREE.Vector3(BADLANDS_PLAYER_SPAWN[0], BADLANDS_PLAYER_SPAWN[1] + 0.1, BADLANDS_PLAYER_SPAWN[2]), yaw: 0 },
    { position: new THREE.Vector3(0, 0.1, -12), yaw: Math.PI },
    { position: new THREE.Vector3(-12, 0.1, 0), yaw: -Math.PI / 2 },
    { position: new THREE.Vector3(12, 0.1, 0), yaw: Math.PI / 2 },
  );
}

function views(spec: MapSpec): void {
  spec.view('overview', 128, 114, 146, 0, 4, 0);
  spec.view('pad', 0, 1.62, 12, 4, 3.2, -6);
  spec.view('basin', -48, 22, 62, 0, 4, -12);
  spec.view('fuelDepot', 18, 10, -76, 40, 3.5, -96);
  spec.view('arch', 66, 5, 40, 96, 6, 40);
  spec.view('gate', 17, 2.4, -7, 33, 3.2, -14);
  spec.view('oasis', -18, 10, 74, -40, 2.5, 96);
  spec.view('derrick', -70, 14, -20, -96, 8, -40);
  spec.view('sky', 88, 56, 98, 0, 6, 0);
  spec.view('freight', -54, 6, -68, -44, 5, -102);
  spec.view('gallery', -51, 5.2, -91, -40, 4, -106);
  spec.view('jump', 21, 2.1, -18, 21, 4.1, -42);
  spec.view('ridge', 106, 8, -8, 150, 18, -56);
  spec.view('airspace', -180, 189, 255, 0, 19, -102);
}

/**
 * Finalizes Badlands zones, spawns, pickups, and views.
 * Safely executes `BADLANDS_STAGES` when called standalone without running stages first.
 */
export function authorBadlands(k: Kit, spec: MapSpec): void {
  if (!STAGES_BUILT.has(spec)) {
    for (const stage of BADLANDS_STAGES) {
      stage.run(k, spec);
    }
  }
  zones(spec);
  spawns(spec);
  views(spec);
}
