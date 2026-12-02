/**
 * Docket 2 (`sandglass`): a tight three-lane court and archive plaza for ARBITRATION. No vehicles. plan.ts draws it;
 * grid.ts cuts it into boxes; shell.ts builds them; dress.ts furnishes it. PVP spawns and pickups are in ../pvpLayouts.ts.
 */
import * as THREE from 'three';
import type { SpawnPoint } from '../../../core/contracts';
import type { Kit } from '../../kit/kit';
import type { MapSpec } from '../spec';
import { authorDressing } from './dress';
import { BOMB_SITES, LV, SANDGLASS_BOUNDS, SPACES } from './plan';
import { authorShell } from './shell';

export const SANDGLASS_STAGES = [
  {
    label: 'Cutting the sandstone',
    run: (k: Kit, spec: MapSpec) => {
      spec.reactor = null;
      spec.plan = {
        fills: SPACES.map(s => ({ x0: s.x0, z0: s.z0, x1: s.x1, z1: s.z1, rgb: s.rgb, label: s.name })).reverse(),
        walls: [], blocks: [], decks: [], gates: [], doors: [],
      };
      authorShell(k, spec);
    },
  },
  { label: 'Stacking the crates', run: authorDressing },
] as const;

/** Enemy entrances for any mode that is not PVP: the four corners of the two courts, out of sight of each other. */
const GROUND: readonly (readonly [number, number, string])[] = [
  [-48, 40, 'ring-south'], [48, 40, 'ring-south'], [-18, 42, 'ring-south'], [18, 42, 'ring-south'],
  [-14, -40, 'ring-north'], [4, -40, 'ring-north'], [-48, -36, 'ring-site-b'], [48, -6, 'ring-long'],
];

export function authorSandglass(_k: Kit, spec: MapSpec): void {
  for (const s of SPACES) spec.zone(s.id, s.name, s.x0, s.y0, s.z0, s.x1, s.y1, s.z1);
  spec.zone('ring-site', 'DOCKET 2', SANDGLASS_BOUNDS.x0, SANDGLASS_BOUNDS.y0, SANDGLASS_BOUNDS.z0, SANDGLASS_BOUNDS.x1, SANDGLASS_BOUNDS.y1, SANDGLASS_BOUNDS.z1);

  // At the top of mid, looking down it at the doors.
  spec.playerSpawns.push({ position: new THREE.Vector3(-2.5, 0.1, 27), yaw: 0 });
  spec.playerSpawns.push({ position: new THREE.Vector3(2.5, 0.1, 27), yaw: 0 });
  const ground: SpawnPoint[] = GROUND.map(([x, z, zone]) => ({ position: new THREE.Vector3(x, 0.1, z), zone, kind: 'ground' }));
  const air: SpawnPoint[] = [[-40, 16, 0], [40, 18, 0], [0, 18, -36], [0, 18, 38], [26, 20, -20], [-30, 18, 20]].map(([x, y, z]) => ({
    position: new THREE.Vector3(x!, y!, z!), zone: 'ring-site', kind: 'air',
  }));
  spec.spawns = [...ground, ...air];
  for (const [x, z, zone] of GROUND) spec.gate(zone, x, 0.1, z);

  // Open sky over both sites, mid and the courts, so a pod can come down on each.
  spec.pickup(BOMB_SITES.a.x - 6, LV.high, BOMB_SITES.a.z + 4);
  spec.pickup(BOMB_SITES.b.x + 5, 0, BOMB_SITES.b.z - 5);
  spec.pickup(0, 0, 24);
  spec.pickup(46, 0, 4);
  spec.pickup(-2, 0, -34);
  spec.pickup(0, 0, 38);
  spec.pickup(-18, 0, -14);
  spec.pickup(11, 0, 6);

  const eye = 1.62;
  const look = (name: string, x: number, y: number, z: number, lx: number, ly: number, lz: number) => spec.view(name, x, y + eye, z, lx, ly, lz);
  spec.view('overview', 58, 62, 74, 0, 0, -4);
  spec.view('high', 0, 150, 6, 0, 0, 0);
  look('mid', 0, 0, 28, 0, -0.6, -2);
  look('midDoors', 0, LV.low, 5, 0, 0.4, -2);
  look('ctMid', 0, 0, -26, 0, -0.8, -2);
  look('catwalk', 10, 0, 14, 11, 1.6, -14);
  look('short', 11, LV.high, -18, 36, LV.high + 1, -33);
  look('longDoors', 46, 0, 40, 46, 1.4, 20);
  look('long', 44, 0, 16, 46, 2.4, -24);
  look('pit', 37, LV.low, 26, 46, 2.6, -20);
  look('siteA', 22, LV.high, -40, 44, LV.high + 1, -28);
  look('aRamp', 48, LV.high, -27, 46, 0.6, 10);
  look('tunnels', -44, 0, 28, -44, 1.4, 0);
  look('lower', -26, LV.low, 16, -26, LV.low + 1.2, 0);
  look('siteB', -45, 0, -6, -32, 1.2, -34);
  look('bWindow', -17, 0, -20, -36, 1.4, -22);
  look('bDoors', -20, 0, -32, -40, 1.4, -24);
  look('north', 0, 0, -40, -4, 1.4, -24);
  look('south', 0, 0, 42, 0, 1.6, 22);
}

export {
  SANDGLASS_ATMOSPHERE, SANDGLASS_BOUNDS, SANDGLASS_HUB, SANDGLASS_LEVELS, SANDGLASS_LIGHT_BOUNDS, SANDGLASS_LIGHT_CELL,
} from './plan';
