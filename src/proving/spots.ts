/**
 * Where the Sandbox's vehicle terminals put what they spawn (docs/notes/proving-ground.md, "Vehicle terminals"): the Motor Pool's
 * five garage bays and the track beside it, the runway's takeoff line then the apron, and the four helipads. A spot with a vehicle
 * on it is skipped; with every spot taken the first one is used, stepped sideways until it is clear. Plain maths, for the tests.
 */
import type { DriveVehicleId, VehicleCategory } from '../vehicles/drive/types';
import { AIRFIELD_SPEC, DRIVING_COURSE_SPEC, HELIPAD_SPEC, wpt } from '../world/map/proving/plan';

export type VehicleBay = 'motor_pool' | 'hangar' | 'helipad';

/** A spawn spot. `yaw` is a vehicle's (0 faces +Z, `Math.atan2(forward.x, forward.z)`), not the player's. */
export interface Spot {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly yaw: number;
}

const spot = (dx: number, dy: number, yaw: number): Spot => {
  const [x, y, z] = wpt(dx, dy, 0);
  return { x, y, z, yaw };
};

const M = DRIVING_COURSE_SPEC.motorPool;
/** The garage's five bays (south.ts `buildMotorPoolGarage`: 1.4 m walls, bays split evenly), facing out of its open west side. */
const BAYS: Spot[] = Array.from({ length: 5 }, (_, i) => {
  const span = (M.z1 - M.z0 - 2.8) / 5;
  return { x: (M.x0 + M.x1) / 2, y: 0, z: M.z0 + 1.4 + (i + 0.5) * span, yaw: -Math.PI / 2 };
});

export const BAY_SPOTS: Readonly<Record<VehicleBay, readonly Spot[]>> = {
  // Then the oval's east straight beside the garage, facing north up it.
  motor_pool: [...BAYS, spot(323, 664, Math.PI), spot(323, 690, Math.PI), spot(323, 716, Math.PI)],
  hangar: [
    // The takeoff line, east down the runway; then the apron's three jet spots.
    { x: AIRFIELD_SPEC.runway.takeoffSpawn[0], y: 0, z: AIRFIELD_SPEC.runway.takeoffSpawn[2], yaw: AIRFIELD_SPEC.runway.takeoffYaw },
    spot(185, 492, AIRFIELD_SPEC.runway.takeoffYaw),
    spot(245, 492, AIRFIELD_SPEC.runway.takeoffYaw),
    ...AIRFIELD_SPEC.jetSpots.map(s => ({ x: s.at[0], y: 0, z: s.at[2], yaw: s.yaw })),
  ],
  helipad: HELIPAD_SPEC.pads.map(p => ({ x: p.at[0], y: 0, z: p.at[2], yaw: p.yaw })),
};

/** Metres from a spot's centre that must be clear of other vehicles. */
export const BAY_CLEARANCE: Readonly<Record<VehicleBay, number>> = { motor_pool: 7, hangar: 20, helipad: 13 };

/** Live player-spawned vehicles from the terminals, at most. The oldest goes first (drive/manager.ts `spawnCapped`). */
export const TERMINAL_VEHICLE_CAP = 12;

export function bayFor(category: VehicleCategory): VehicleBay {
  return category === 'jet' ? 'hangar' : category === 'helicopter' ? 'helipad' : 'motor_pool';
}

/** Every vehicle `bay` spawns, in the data's order. */
export function vehiclesFor(bay: VehicleBay, all: Readonly<Record<DriveVehicleId, { readonly category: VehicleCategory }>>): DriveVehicleId[] {
  return (Object.keys(all) as DriveVehicleId[]).filter(id => bayFor(all[id].category) === bay);
}

/**
 * The first spot of `spots` with nothing in `taken` within `clearance`. With every one taken, the first spot stepped sideways
 * (across its heading) by a clearance at a time, either side, up to 8 steps; failing that the first spot itself.
 */
export function pickSpot(spots: readonly Spot[], clearance: number, taken: readonly { readonly x: number; readonly z: number }[]): Spot {
  const free = (x: number, z: number): boolean => taken.every(t => Math.hypot(t.x - x, t.z - z) >= clearance);
  for (const s of spots) if (free(s.x, s.z)) return s;
  const first = spots[0]!;
  const ax = Math.cos(first.yaw);
  const az = -Math.sin(first.yaw);
  for (let k = 1; k <= 8; k++) {
    for (const side of [1, -1]) {
      const x = first.x + ax * clearance * k * side;
      const z = first.z + az * clearance * k * side;
      if (free(x, z)) return { x, y: first.y, z, yaw: first.yaw };
    }
  }
  return first;
}

/** Metres from an enemy-vehicle spot's centre that must be clear of any vehicle before the Opposition page uses it. */
export const ENEMY_SPOT_CLEARANCE = 10;

/**
 * The Opposition page's spot for an enemy vehicle: a random one of `spots` with nothing in `taken` within `clearance`, or -1
 * when every spot is taken (the page then refuses rather than stack two on one spot). `roll` is a number in [0, 1).
 */
export function pickFreeSpot(
  spots: readonly { readonly at: readonly [number, number, number] | readonly number[] }[],
  clearance: number,
  taken: readonly { readonly x: number; readonly z: number }[],
  roll: number,
): number {
  let free = 0;
  for (let i = 0; i < spots.length; i++) if (clear(spots[i]!.at, clearance, taken)) free++;
  if (free === 0) return -1;
  let k = Math.min(free - 1, Math.floor(roll * free));
  for (let i = 0; i < spots.length; i++) {
    if (!clear(spots[i]!.at, clearance, taken)) continue;
    if (k-- === 0) return i;
  }
  return -1;
}

function clear(at: readonly number[], clearance: number, taken: readonly { readonly x: number; readonly z: number }[]): boolean {
  for (const t of taken) if (Math.hypot(t.x - at[0]!, t.z - at[2]!) < clearance) return false;
  return true;
}
