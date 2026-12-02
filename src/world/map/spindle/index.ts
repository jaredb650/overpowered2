/**
 * The Spindle (`spindle`): a vertical wall-run and jump-pad arena for ARBITRATION, three decks and the rafters round a
 * reactor core. plan.ts has every number and the pads; build.ts raises it. PVP spawns and pickups are in ../pvpLayouts.ts.
 */
import * as THREE from 'three';
import type { SpawnPoint } from '../../../core/contracts';
import type { Kit } from '../../kit/kit';
import type { MapSpec } from '../spec';
import { authorAtrium, authorParkour } from './build';
import { at, CARDINALS, DIAGONALS, LV, SP, SPINDLE_BOUNDS, SPINDLE_KILL_Y } from './plan';

export const SPINDLE_STAGES = [
  {
    label: 'Sinking the core',
    run: (k: Kit, spec: MapSpec) => {
      spec.reactor = null;
      spec.killY = SPINDLE_KILL_Y;
      spec.plan = { fills: [], walls: [], blocks: [], decks: [], gates: [], doors: [] };
      authorAtrium(k, spec);
    },
  },
  { label: 'Hanging the run walls', run: authorParkour },
] as const;

export function authorSpindle(_k: Kit, spec: MapSpec): void {
  const B = SPINDLE_BOUNDS, P = SP.platform + 0.5;
  // Smallest first: a point takes the first zone it is in.
  spec.zone('core-platform', 'DROP PLATFORM', -P, LV.mid - 1, -P, P, LV.mid + 8, P);
  spec.zone('core-pit', 'REACTOR PIT', -SP.pit - 1, B.y0, -SP.pit - 1, SP.pit + 1, LV.lower - 0.5, SP.pit + 1);
  spec.zone('ring-rafters', 'RAFTERS', B.x0, LV.rafters - 1, B.z0, B.x1, B.y1, B.z1);
  spec.zone('ring-upper', 'UPPER DECK', B.x0, LV.upper - 1.5, B.z0, B.x1, LV.rafters - 1, B.z1);
  spec.zone('core-mid', 'MID DECK', B.x0, LV.mid - 1.5, B.z0, B.x1, LV.upper - 1.5, B.z1);
  spec.zone('core-lower', 'LOWER DECK', B.x0, B.y0, B.z0, B.x1, LV.mid - 1.5, B.z1);

  spec.playerSpawns.push({ position: new THREE.Vector3(-3, 0.1, 32), yaw: 0 });
  spec.playerSpawns.push({ position: new THREE.Vector3(3, 0.1, 32), yaw: 0 });

  // Enemy entrances for any mode that is not PVP: the lower deck at the foot of every wall, and the air over each deck.
  const ground: SpawnPoint[] = [...CARDINALS, ...DIAGONALS].map(i => {
    const [x, z] = at(i, 40, i % 2 === 0 ? -17 : 0);
    return { position: new THREE.Vector3(x, 0.1, z), zone: 'core-lower', kind: 'ground' as const };
  });
  const air: SpawnPoint[] = DIAGONALS.flatMap(i => {
    const [x, z] = at(i, 26, 9);
    return [18, 30].map(y => ({ position: new THREE.Vector3(x, y, z), zone: 'core-mid', kind: 'air' as const }));
  });
  spec.spawns = [...ground, ...air];
  for (const s of ground) spec.gate('core-lower', s.position.x, s.position.y, s.position.z);

  for (const i of DIAGONALS) {
    const [x0, z0] = at(i, 34, 6), [x1, z1] = at(i, 40, 6), [x2, z2] = at(i, 41, -6);
    spec.pickup(x0, LV.lower, z0);
    spec.pickup(x1, LV.mid, z1);
    spec.pickup(x2, LV.upper, z2);
  }
  spec.pickup(0, LV.mid, 5.6);
  spec.pickup(0, LV.mid, -5.6);

  const eye = 1.62;
  const look = (name: string, x: number, y: number, z: number, lx: number, ly: number, lz: number) => spec.view(name, x, y + eye, z, lx, ly, lz);
  look('lower', -6, LV.lower, 40, 4, 9, 0);
  look('pit', 12, LV.lower, 19, 0, -4, 0);
  look('pitRun', 15.5, LV.lower, 3, 11.4, 2, -12);
  look('mid', 36, LV.mid, 20, 0, LV.mid, 0);
  look('fin', 22.8, LV.mid, 20.4, 8, LV.mid + 1, 8);
  look('platform', 4, LV.mid, 6.5, -30, LV.mid + 4, -30);
  look('upper', -40, LV.upper, 16, 6, LV.mid, -6);
  look('spoke', 34, LV.upper, 0, 0, LV.upper + 2, 0);
  look('upperRun', 20, LV.upper, -1.5, 14, LV.upper + 2, -12);
  look('rafters', 16, LV.rafters, -30, 14, LV.mid, 20);
  look('down', 16, LV.rafters, 0, 2, 0, 2);
  look('ramp', -16, LV.lower, -43.5, 14, LV.mid, -43.5);
  look('pad', 21, LV.lower, -8, 30, LV.mid, -18);
  spec.view('overview', 30, 52, 38, 0, 8, 0);
}

export {
  SPINDLE_ATMOSPHERE, SPINDLE_BOUNDS, SPINDLE_HUB, SPINDLE_KILL_Y, SPINDLE_LEVELS, SPINDLE_LIGHT_BOUNDS, SPINDLE_LIGHT_CELL,
  SPINDLE_PADS,
} from './plan';
