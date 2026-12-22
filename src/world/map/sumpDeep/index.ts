/**
 * The Deep Lines (`sump_deep`): Part 3 of The Sump (Form 7743-R). Sub-levels 3 and 4, all indoors, one gated loop:
 * east along the Flare Line, north over the Abattoir Bridge, west down the Tallow Line, through the Cage, south into
 * the Press Hall and out by the bulkhead in its west wall.
 *
 * `plan.ts` is the map on paper: every room, gate, anchor, trigger and spawn zone. The four room files raise it:
 * `flareLine.ts` (lift landing, gallery, corner), `bridge.ts` (sump chamber, catwalk, shutter lock), `tallowLine.ts`
 * (cold store, conveyor, the Cage, press lock) and `pressHall.ts` (balcony, presses, crane, exit). `shell.ts` holds the
 * parts they share.
 *
 * Doors: the map leaves every gate as a framed hole and the mission hangs the leaf (`campaign/doors.ts`). A wall with a
 * gate in it is centred on the gate, so the leaf slides inside the wall.
 *
 * Light: dim amber in the Flare Line, the boil's glow under the bridge, nothing baked in the Tallow Line (its eight
 * lamps are `SUMP_DEEP_TALLOW_LAMPS`: mounts here, the lamps themselves hung and put out by the mission), the inspection ring and
 * red press lights in the hall, then the gold round the exit.
 */
import * as THREE from 'three';
import type { SpawnPoint } from '../../../core/contracts';
import type { Kit } from '../../kit/kit';
import type { MapSpec } from '../spec';
import { authorBridge } from './bridge';
import { authorFlareLine } from './flareLine';
import { authorDressing } from './dressing';
import {
  LV,
  PLAYER_SPAWNS,
  SPACES,
  SPAWN_ZONES,
  SUMP_DEEP_ATMOSPHERE,
  SUMP_DEEP_BOUNDS,
  SUMP_DEEP_FELL_OUT_Y,
  SUMP_DEEP_HUB,
  SUMP_DEEP_LEVELS,
  SUMP_DEEP_LIGHT_BOUNDS,
  SUMP_DEEP_LIGHT_CELL,
  type Space,
} from './plan';
import { authorPressHall } from './pressHall';
import { authorTallowLine } from './tallowLine';

const zoneId = (s: Space): string => `sump-deep-${s.id}`;
const FALLBACK_ZONE = 'sump-deep';

function start(spec: MapSpec): void {
  spec.reactor = null;
  spec.killY = SUMP_DEEP_FELL_OUT_Y;
  spec.plan = { fills: [], walls: [], blocks: [], decks: [], gates: [], doors: [] };
  // Underground: no wind to speak of, and everything is greased.
  spec.wind = { dirX: 1, dirZ: 0, speed: 0.3, gust: 0.2, dryness: 0.9, wetness: 0.05 };
}

export const SUMP_DEEP_STAGES = [
  {
    label: 'Pressurising the Flare Line',
    run: (k: Kit, spec: MapSpec) => {
      start(spec);
      authorFlareLine(k, spec);
    },
  },
  { label: 'Bringing the sumps to the boil', run: authorBridge },
  { label: 'Hanging the Tallow Line', run: authorTallowLine },
  { label: 'Racking the Press Hall', run: authorPressHall },
  { label: 'Lighting the pilots', run: authorDressing },
] as const;

/** One zone a room, smallest first, so `zoneAt` gives the tightest match; then the whole map as the fall-back. */
function zones(spec: MapSpec): void {
  const area = (s: Space) => (s.x1 - s.x0) * (s.z1 - s.z0);
  for (const s of [...SPACES].sort((a, b) => area(a) - area(b))) {
    spec.zone(zoneId(s), s.name, s.x0, s.floor - 1, s.z0, s.x1, (s.ceil ?? SUMP_DEEP_BOUNDS.y1) + 1, s.z1);
  }
  const B = SUMP_DEEP_BOUNDS;
  spec.zone(FALLBACK_ZONE, 'THE DEEP LINES', B.x0, B.y0, B.z0, B.x1, B.y1, B.z1);
}

/** The room a point is in, by the plan. */
function zoneAt(x: number, z: number): string {
  const s = SPACES.find(q => x >= q.x0 && x <= q.x1 && z >= q.z0 && z <= q.z1);
  return s ? zoneId(s) : FALLBACK_ZONE;
}

/**
 * Enemy spawn points: the middle of each of the plan's spawn zones. A zone that starts on a floor is a ground spawn and
 * an entrance; one that starts overhead (the pipes, the meat rails, the hook) is an air spawn.
 */
function spawns(spec: MapSpec): void {
  const points: SpawnPoint[] = [];
  for (const z of Object.values(SPAWN_ZONES)) {
    const x = (z.min[0] + z.max[0]) / 2, zz = (z.min[2] + z.max[2]) / 2;
    const onFloor = SUMP_DEEP_LEVELS.some(l => Math.abs(l - z.min[1]) < 0.01);
    const zone = zoneAt(x, zz);
    if (onFloor) {
      points.push({ position: new THREE.Vector3(x, z.min[1] + 0.1, zz), zone, kind: 'ground' });
      spec.gate(zone, x, z.min[1] + 0.1, zz);
    } else {
      points.push({ position: new THREE.Vector3(x, (z.min[1] + z.max[1]) / 2, zz), zone, kind: 'air' });
    }
  }
  spec.spawns = points;
  for (const s of PLAYER_SPAWNS) spec.playerSpawns.push({ position: new THREE.Vector3(s.x, s.y + 0.1, s.z), yaw: s.yaw });
  const pickups: readonly (readonly [number, number, number])[] = [
    [4, LV.floor, 40], [25, LV.floor, -30], [-57, LV.floor, -30],
    [-36, LV.pressFloor, -12], [-92, LV.pressFloor, 26], [-35, LV.pressFloor, 24],
  ];
  for (const [x, y, z] of pickups) spec.pickup(x, y, z);
}

function views(spec: MapSpec): void {
  const eye = 1.62;
  const look = (name: string, x: number, y: number, z: number, lx: number, ly: number, lz: number) =>
    spec.view(name, x, y + eye, z, lx, ly, lz);
  look('landing', -74, 0, 40, -50, 1.6, 40);
  look('flare', -58, 0, 40, -20, 1.8, 40);
  look('spill', -40, 0, 41, -32, 2.6, 39.4);
  look('bay', -12, 0, 41, -15, 1.4, 34);
  look('return', -15, 0, 33.5, 8, 1.4, 33.5);
  look('crew', 8, 0, 39, 14, 1, 44);
  look('corner', 24, 0, 41, 25, 1.6, 20);
  look('bridgeIn', 25, 0, 18, 25, 1.4, -22);
  look('bridgeDeck', 31, 0, 5, 12, 2.5, -4);
  look('boil', 19, 0, 4, 9, -6, 16);
  look('perches', 25, 0, 2, 22, 7.5, 9);
  look('shutter', 25, 0, -8, 25, 2, -22);
  look('lock', 27, 0, -26, 20, 2, -33);
  look('tallowIn', 18, 0, -33, -50, 2.4, -33);
  look('tallowMid', -6, 0, -33, -40, 3.4, -34);
  look('tallowLamps', 2, 0, -33, -30, 9.4, -33);
  look('tallowRow', -10, 0, -34.4, -30, 1.4, -37.2);
  look('tallowEnd', -40, 0, -33, -50, 1.6, -33);
  look('cage', -51.5, 0, -28, -62, 1.4, -38);
  look('cageWindow', -55, 0, -31, -50, 1.6, -22);
  look('pressLock', -57, 0, -25, -57, 1.5, -10);
  look('pressBalcony', -57, 0, -15, -66, 8, 8);
  look('pressFloor', -40, -4, -8, -72, 2, 14);
  look('gallery', -42, 0, -4, -64, 5, 6);
  look('hook', -58, -4, -2, -64, 14, 6);
  look('presses', -64, -4, 2, -66, 2, 26);
  look('bulkhead', -78, -4, 6, -96, -1.5, 6);
  look('goldTunnel', -93, -4, 6, -100, -1.8, 6);
}

export function authorSumpDeep(_k: Kit, spec: MapSpec): void {
  zones(spec);
  spawns(spec);
  views(spec);
}

export {
  SUMP_DEEP_ATMOSPHERE,
  SUMP_DEEP_BOUNDS,
  SUMP_DEEP_HUB,
  SUMP_DEEP_LEVELS,
  SUMP_DEEP_LIGHT_BOUNDS,
  SUMP_DEEP_LIGHT_CELL,
};
export { SUMP_DEEP_BOIL } from './bridge';
export { CAGE_WINDOW, HALL_WINDOW, SUMP_DEEP_TALLOW_LAMPS, type TallowLampFixture } from './tallowLine';
export * from './plan';
