/**
 * Tithe Towers (`skyline_pvp`): two towers over a fatal drop, for ARBITRATION. plan.ts has the north tower and the half
 * turn that makes the south one; build.ts raises both, the skybridge and the annexes. PVP spawns and pickups are in
 * ../pvpLayouts.ts.
 */
import * as THREE from 'three';
import type { SpawnPoint } from '../../../core/contracts';
import type { Kit } from '../../kit/kit';
import type { MapSpec } from '../spec';
import { authorFlanks, authorTowers } from './build';
import { ANNEX, BRIDGE, LV, SKYLINE_PVP_BOUNDS, SKYLINE_PVP_KILL_Y, TOWER, turn } from './plan';

export const SKYLINE_PVP_STAGES = [
  {
    label: 'Topping out the towers',
    run: (k: Kit, spec: MapSpec) => {
      spec.reactor = null;
      spec.killY = SKYLINE_PVP_KILL_Y;
      spec.plan = { fills: [], walls: [], blocks: [], decks: [], gates: [], doors: [] };
      authorTowers(k, spec);
    },
  },
  { label: 'Hanging the gondolas', run: authorFlanks },
] as const;

export function authorSkylinePvp(_k: Kit, spec: MapSpec): void {
  const B = SKYLINE_PVP_BOUNDS;
  // Smallest first: a point takes the first zone it is in.
  for (const f of [1, -1] as const) {
    const T = turn(f), side = f > 0 ? 'north' : 'south', NAME = f > 0 ? 'NORTH' : 'SOUTH';
    const nest = T.rect(TOWER.nest), heli = T.rect(TOWER.heli), up = T.rect(TOWER.uplink), ex = T.rect(TOWER.exec), roof = T.rect(TOWER.roof);
    spec.zone(`ring-${side}-nest`, `${NAME} CROW'S NEST`, nest.x0 - 1, LV.nest - 1, nest.z0 - 1, nest.x1 + 1, B.y1, nest.z1 + 1);
    spec.zone(`ring-${side}-helipad`, `${NAME} HELIPAD`, heli.x0, LV.heli - 1, heli.z0, heli.x1, B.y1, heli.z1);
    spec.zone(`ring-${side}-uplink`, `${NAME} UPLINK`, up.x0 - 3, LV.exec - 1, up.z0, up.x1, B.y1, up.z1 + 3);
    spec.zone(`refinery-${side}-exec`, `${NAME} EXECUTIVE FLOOR`, ex.x0, -1, ex.z0, ex.x1, LV.exec - 0.6, ex.z1);
    spec.zone(`ring-${side}-terrace`, `${NAME} TERRACE`, ex.x0, LV.exec - 0.6, ex.z0, ex.x1 + 3, B.y1, ex.z1);
    spec.zone(`ring-${side}-roof`, `${NAME} TOWER`, roof.x0 - 6, -2, roof.z0, roof.x1 + 6, B.y1, roof.z1);
  }
  spec.zone('ring-spine', 'SKYBRIDGE SPINE', BRIDGE.x0 - 2, LV.spine - 0.5, BRIDGE.z0 - 4, BRIDGE.x1 + 2, B.y1, BRIDGE.z1 + 4);
  spec.zone('transit-skybridge', 'SKYBRIDGE', BRIDGE.x0, -1, BRIDGE.z0, BRIDGE.x1, LV.spine - 0.5, BRIDGE.z1);
  spec.zone('ring-west-flank', 'WEST FACE', B.x0, B.y0, ANNEX.z0 - 1, -44, B.y1, ANNEX.z1 + 1);
  spec.zone('ring-east-flank', 'EAST FACE', 44, B.y0, ANNEX.z0 - 1, B.x1, B.y1, ANNEX.z1 + 1);
  spec.zone('ring-void', 'THE DROP', B.x0, B.y0, B.z0, B.x1, B.y1, B.z1);

  spec.playerSpawns.push({ position: new THREE.Vector3(-3, 0.1, -21), yaw: Math.PI });
  spec.playerSpawns.push({ position: new THREE.Vector3(3, 0.1, -21), yaw: Math.PI });

  // Enemy entrances for any mode that is not PVP: the back corners of both roofs, and the air over the gap.
  const ground: SpawnPoint[] = ([1, -1] as const).flatMap(f => [[-20, -21], [16, -37], [40, -21], [-40, -17]].map(([x, z]) => ({
    position: new THREE.Vector3(f * x!, 0.1, f * z!), zone: f > 0 ? 'ring-north-roof' : 'ring-south-roof', kind: 'ground' as const,
  })));
  const air: SpawnPoint[] = [[-30, 16, 0], [30, 16, 0], [0, 20, -30], [0, 20, 30], [-52, 22, -24], [52, 22, 24]].map(([x, y, z]) => ({
    position: new THREE.Vector3(x!, y!, z!), zone: 'ring-void', kind: 'air' as const,
  }));
  spec.spawns = [...ground, ...air];
  for (const s of ground) spec.gate(s.zone, s.position.x, s.position.y, s.position.z);

  for (const f of [1, -1]) {
    spec.pickup(f * -34, LV.heli, f * -30);
    spec.pickup(f * 20, LV.roof, f * -26);
    spec.pickup(f * -8, LV.exec, f * -30);
    spec.pickup(f * 36, LV.heli, f * -28.5);
    spec.pickup(f * -30, LV.roof, f * -16.5);
  }
  spec.pickup(0, LV.spine, 0);

  const eye = 1.62;
  const look = (name: string, x: number, y: number, z: number, lx: number, ly: number, lz: number) => spec.view(name, x, y + eye, z, lx, ly, lz);
  spec.view('overview', 66, 46, 58, 0, 2, 0);
  spec.view('high', 0, 120, 8, 0, 0, 0);
  look('roof', 26, LV.roof, -31, -12, 4, 14);
  look('bridge', 0, LV.roof, -20, 0, 1.6, 14);
  look('passage', 2.5, LV.roof, -12, -1, 1.4, 12);
  look('spine', 0, LV.spine, -17, 0, LV.spine, 16);
  look('exec', 6, LV.roof, -26, -18, 1.6, -36);
  look('terrace', 8, LV.exec, -26, -30, LV.heli, -32);
  look('helipad', -26, LV.heli, -22, -40, LV.heli, -36);
  look('uplink', 29, LV.heli, -27, 40, LV.nest, -36);
  look('nest', 36, LV.nest, -32, -20, 0, 26);
  look('westFace', -47, LV.roof, -15.5, -50, 2, 14);
  look('gondola', -48.5, LV.roof, 2, -46, 4, -20);
  look('across', -30, LV.roof, -15.5, 30, 6, 30);
  spec.view('drop', -40, 4, 0, 20, -20, 0);
}

export {
  SKYLINE_PVP_ATMOSPHERE, SKYLINE_PVP_BOUNDS, SKYLINE_PVP_HUB, SKYLINE_PVP_KILL_Y, SKYLINE_PVP_LEVELS, SKYLINE_PVP_LIGHT_BOUNDS,
  SKYLINE_PVP_LIGHT_CELL, SKYLINE_PVP_PADS,
} from './plan';
