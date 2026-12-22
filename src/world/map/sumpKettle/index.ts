/**
 * The Kettle (`sump_kettle`): Part 4 of The Sump (Form 7743-R). The Bulkhead Landing, the Throat, the round cavern with
 * its Terrace Ring, and the Bore straight up to the night. plan.ts has every number and every named place; the other
 * files here raise it. The door, the Lid's leaves, the Brake Housings and The Remainder are the mission's.
 *
 * For the row in maps.ts: `nav: { levels: [...SUMP_KETTLE_LEVELS] }` without `mutual`. Nothing on the route graph can
 * climb to the Terrace Ring, by design, so `mutual` would take the ring and the gantries off the graph, and what comes
 * out of the chutes would have no way to walk to the edge and drop.
 */
import * as THREE from 'three';
import type { SpawnPoint } from '../../../core/contracts';
import { SUMP_RACKS } from '../../../campaign/sump/ids';
import type { Kit } from '../../kit/kit';
import type { MapSpec } from '../spec';
import { authorBore } from './bore';
import { authorCavern } from './cavern';
import { authorDressing } from './dressing';
import {
  BORE, BRAKE_ROUTES, GATES, HANG, KETTLE, LID, LV, onBearing, PLAYER_SPAWNS, POTS, REMAINDER, RIB_BEARINGS, SPACES, SPAWN_ZONES,
  SUMP_KETTLE_ANCHORS, SUMP_KETTLE_BOUNDS, SUMP_KETTLE_FELL_OUT_Y, SUMP_KETTLE_LIGHT_BOUNDS, SUMP_KETTLE_RACKS, TERRACE, throatAt, TRIGGERS,
} from './plan';
import { fillRock, isAir } from './shared';
import { authorTerrace } from './terrace';
import { authorThroat } from './throat';

function start(k: Kit, spec: MapSpec): void {
  spec.reactor = null;
  spec.killY = SUMP_KETTLE_FELL_OUT_Y;
  // Rock all round the light volume and two metres past it, or the bake lights the cavern from an open sky.
  const B = SUMP_KETTLE_LIGHT_BOUNDS;
  fillRock(k, B.x0 - 2, SUMP_KETTLE_FELL_OUT_Y, B.z0 - 2, B.x1 + 2, B.y1 + 2, B.z1 + 2, isAir);
}

export const SUMP_KETTLE_STAGES = [
  {
    label: 'Descending the Throat',
    run: (k: Kit, spec: MapSpec) => {
      start(k, spec);
      authorThroat(k);
    },
  },
  { label: 'Rendering the Kettle', run: (k: Kit) => authorCavern(k) },
  { label: 'Bracing the Terrace Ring', run: (k: Kit) => authorTerrace(k) },
  { label: 'Seating the Lid', run: (k: Kit) => authorBore(k) },
  { label: 'Letting it grow', run: authorDressing },
] as const;

/** Smallest first: a point takes the first zone it is in. Ids of the four rooms are the ones in plan.ts `SPACES`. */
function zones(spec: MapSpec): void {
  const R = KETTLE.radius, B = SUMP_KETTLE_BOUNDS;
  const space = (id: string) => SPACES.find(s => s.id === id)!;
  const door = space('threshold'), landing = space('landing'), throat = space('throat'), kettle = space('kettle');
  spec.zone(door.id, door.name, door.x0 - 2, -1, door.z0, door.x1 + 2, 7, door.z1);
  spec.zone(landing.id, landing.name, landing.x0, LV.throatTop - 1, landing.z0 - 1, landing.x1 + 1, LV.throatTop + 7, landing.z1 + 1);
  spec.zone(throat.id, throat.name, throat.x0 - 6, -1, throat.z0, throat.x1, LV.throatTop + 7, throat.z1 + 4);
  spec.zone('bore', 'THE BORE', -BORE.radius, BORE.y0, -BORE.radius, BORE.radius, B.y1, BORE.radius);
  for (const [id, t] of [['gantry-east', TRIGGERS.brakeEast], ['gantry-west', TRIGGERS.brakeWest]] as const) {
    spec.zone(id, 'BRAKE GANTRY', t.min[0], t.min[1], t.min[2] - 2, t.max[0], t.max[1], t.max[2] + 2);
  }
  spec.zone('terrace', 'TERRACE RING', -R, TERRACE.y - 0.5, -R, R, HANG.lid, R);
  spec.zone(kettle.id, kettle.name, -R - 2, -1, -R - 2, R + 2, HANG.lid, R + 2);
  spec.zone('rim', 'THE RIM', B.x0, BORE.y1 - 1, B.z0, B.x1, B.y1, B.z1);
}

function spawns(spec: MapSpec): void {
  for (const s of PLAYER_SPAWNS) spec.playerSpawns.push({ position: new THREE.Vector3(s.x, s.y + 0.1, s.z), yaw: s.yaw });

  // What the map offers a mode that is not the mission: the four chutes, the dark under the north of the ledge, the air.
  const ground: SpawnPoint[] = [];
  for (const z of [SPAWN_ZONES.chuteNorthEast, SPAWN_ZONES.chuteSouthEast, SPAWN_ZONES.chuteSouthWest, SPAWN_ZONES.chuteNorthWest]) {
    const p = new THREE.Vector3((z.min[0] + z.max[0]) / 2, TERRACE.y + 0.1, (z.min[2] + z.max[2]) / 2);
    ground.push({ position: p, zone: 'terrace', kind: 'ground' });
    spec.gate('terrace', p.x, p.y, p.z);
  }
  for (const b of [0, 60, 300]) {
    const [x, , z] = onBearing(b, 32, LV.floor);
    ground.push({ position: new THREE.Vector3(x, 0.1, z), zone: 'kettle', kind: 'ground' });
  }
  const air: SpawnPoint[] = [45, 135, 225, 315].map(b => {
    const [x, , z] = onBearing(b, 19, 0);
    return { position: new THREE.Vector3(x, 19, z), zone: 'kettle', kind: 'air' as const };
  });
  spec.spawns = [...ground, ...air];

  const rack = SUMP_KETTLE_RACKS[SUMP_RACKS.throatCache].at;
  spec.pickup(rack[0], rack[1] + 0.1, rack[2]);
  for (const b of [60, 120, 240, 300]) {
    const [x, , z] = onBearing(b, 31, LV.floor);
    spec.pickup(x, 0.1, z);
  }
}

function views(spec: MapSpec): void {
  const eye = 1.62;
  const look = (name: string, at: readonly [number, number, number], to: readonly [number, number, number]) =>
    spec.view(name, at[0], at[1] + eye, at[2], to[0], to[1], to[2]);
  const core = REMAINDER.core;
  const east = BRAKE_ROUTES.east;
  look('landing', [40, LV.throatTop, 65.5], throatAt(0.12));
  look('throat', throatAt(0.2), throatAt(0.55));
  look('cache', throatAt(0.42), SUMP_KETTLE_RACKS[SUMP_RACKS.throatCache].at);
  look('throatFoot', throatAt(0.82), [0, 3, 30]);
  look('door', [0, 0, GATES.kettleDoor.at[2] + 1.5], [0, 10, 0]);
  look('hub', [0, 0, 26], [0, 12, 0]);
  look('floor', onBearing(215, 30, 0), [0, 9, 0]);
  look('pots', onBearing(60, 26, 0), [POTS[1]!.at[0], 1.5, POTS[1]!.at[2]]);
  look('trench', onBearing(8, 29, 0), [0, 6, 0]);
  look('underLedge', onBearing(140, 33, 0), onBearing(165, 30, 3));
  look('rib', onBearing(RIB_BEARINGS.southEast - 9, 22, 0), onBearing(RIB_BEARINGS.southEast, 30, 7));
  look('ribTop', onBearing(RIB_BEARINGS.southEast + 12, 31, TERRACE.y), onBearing(RIB_BEARINGS.southEast, 29.5, 8));
  look('terrace', onBearing(180, 31, TERRACE.y), core);
  look('chute', onBearing(28, 30, TERRACE.y), SUMP_KETTLE_ANCHORS.chute_1.at);
  look('chuteFront', onBearing(45, 28.6, TERRACE.y), onBearing(45, 37, HANG.chute + 1.4));
  look('panel', onBearing(east.panelFrom - 12, 31, TERRACE.y), onBearing(east.panelFrom + 16, 35, 17));
  look('panelWest', onBearing(322, 31, TERRACE.y), onBearing(294, 35, 17));
  look('gantry', onBearing(east.gantryFrom + 2, 32, east.gantryY), onBearing(96, 30, east.gantryY + 1.5));
  look('brake', onBearing(84, 33, east.gantryY), SUMP_KETTLE_ANCHORS.lid_brake_1.at);
  look('brakeFromFloor', onBearing(200, 12, 0), SUMP_KETTLE_ANCHORS.lid_brake_1.at);
  look('hologram', [0, 0, 20], onBearing(0, TERRACE.innerR, 18));
  look('lid', [6, 0, 16], [0, LID.y, 0]);
  look('boreUp', [3, TERRACE.y, 6], [0, BORE.y1, 0]);
  look('exfil', onBearing(180, TERRACE.innerR + 1, TERRACE.y), SUMP_KETTLE_ANCHORS.exfil_packmule_drop.at);
  spec.view('boreDown', 9, BORE.y1 - 6, 6, 0, 0, 0);
  spec.view('rim', 30, BORE.y1 + 9, 34, 0, BORE.y1, 0);
  spec.view('overview', 22, 26, 22, -6, 6, -6);
}

export function authorSumpKettle(_k: Kit, spec: MapSpec): void {
  zones(spec);
  spawns(spec);
  views(spec);
}

export {
  SUMP_KETTLE_ATMOSPHERE, SUMP_KETTLE_BOUNDS, SUMP_KETTLE_FELL_OUT_Y, SUMP_KETTLE_HUB, SUMP_KETTLE_LEVELS, SUMP_KETTLE_LIGHT_BOUNDS,
  SUMP_KETTLE_LIGHT_CELL, SUMP_KETTLE_MAP_ID,
} from './plan';
