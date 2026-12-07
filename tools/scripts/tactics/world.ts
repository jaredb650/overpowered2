/**
 * Map geometry, room/exit queries, thin-cover probing, and per-bot map waypoints
 * for Kill House and The Office.
 */
import * as THREE from 'three';
import { CG, type MapZone, type PhysicsSystem, type RayHit } from '../../../src/core/contracts';
import type { CoverMap, CoverSpot } from '../../../src/enemies/outpost/cover';
import type { Door } from '../../../src/enemies/outpost/squad';
import { PENETRATION } from '../../../src/weapons/data';
import { wallExit } from '../../../src/weapons/penetration';
import type { World } from '../../../src/world/World';
import type { BenchMap, BotName } from './types';

/** Effective concrete-equivalent thickness (metres) below which cover is considered "thin" (drywall, glass, plywood, dividers). */
export const THIN_COVER_MAX_COST = 0.65;
/** Maximum reach from a cover spot to its sheltering wall when probing cover thickness. */
const COVER_PROBE_REACH = 3.2;

const _from = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _exit = new THREE.Vector3();
const _hit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };

export interface RoomInfo {
  id: string;
  name: string;
  bounds: THREE.Box3;
  /** True when the zone is an enclosed/bounded room (not the whole outer yard/plaza/street). */
  isIndoorRoom: boolean;
}

export interface ExitDoor {
  index: number;
  door: Door;
  /** Unit normal pointing OUT of the room through this door. */
  outX: number;
  outZ: number;
}

export interface BotMapProfile {
  spawn: readonly [number, number, number];
  stations: readonly (readonly [number, number, number])[];
}

const OUTDOOR_ZONES = new Set([
  'ring-yard',
  'ring-plaza',
  'ring-street',
  'ring-alley',
  'ring-east',
  'ring-lane',
  'ring-roof',
  'ring-carparkroof',
]);

/**
 * Deduplicated list of doors on the map plan (Office pushes both ground and 2nd-floor doors at matching XZ).
 * We preserve the original plan index on each unique `(x, z)` entry.
 */
export function uniqueDoors(doors: readonly Door[]): { index: number; door: Door }[] {
  const out: { index: number; door: Door }[] = [];
  for (let i = 0; i < doors.length; i++) {
    const d = doors[i]!;
    if (out.some(e => Math.hypot(e.door.x - d.x, e.door.z - d.z) < 0.6)) continue;
    out.push({ index: i, door: d });
  }
  return out;
}

/**
 * Returns the most specific zone containing `pos` (zones in both Kill House and Office are ordered smallest-first).
 */
export function roomAt(world: World, pos: THREE.Vector3): RoomInfo | null {
  for (const z of world.zones) {
    if (z.bounds.containsPoint(pos)) {
      return {
        id: z.id,
        name: z.name,
        bounds: z.bounds,
        isIndoorRoom: !OUTDOOR_ZONES.has(z.id),
      };
    }
  }
  return null;
}

/**
 * Finds all exit doors belonging to `room` (doors lying on or within 1.4 m of the room's XZ boundary box).
 * Returns doors sorted deterministically by index, each with an outward unit vector `(outX, outZ)`.
 */
export function roomExits(room: RoomInfo, doors: readonly { index: number; door: Door }[]): ExitDoor[] {
  const b = room.bounds;
  const cx = (b.min.x + b.max.x) * 0.5;
  const cz = (b.min.z + b.max.z) * 0.5;
  const tol = 1.4;
  const exits: ExitDoor[] = [];

  for (const entry of doors) {
    const d = entry.door;
    const inX = d.x >= b.min.x - tol && d.x <= b.max.x + tol;
    const inZ = d.z >= b.min.z - tol && d.z <= b.max.z + tol;
    if (!inX || !inZ) continue;

    // Must lie near one of the four perimeter edges of the room box, not strictly deep inside.
    const nearMinX = Math.abs(d.x - b.min.x) <= tol;
    const nearMaxX = Math.abs(d.x - b.max.x) <= tol;
    const nearMinZ = Math.abs(d.z - b.min.z) <= tol;
    const nearMaxZ = Math.abs(d.z - b.max.z) <= tol;
    if (!nearMinX && !nearMaxX && !nearMinZ && !nearMaxZ) continue;

    // Orient travel direction `(d.dx, d.dz)` outward from room center.
    const toDoorX = d.x - cx;
    const toDoorZ = d.z - cz;
    const sign = toDoorX * d.dx + toDoorZ * d.dz >= 0 ? 1 : -1;
    exits.push({
      index: entry.index,
      door: d,
      outX: d.dx * sign,
      outZ: d.dz * sign,
    });
  }
  return exits;
}

/**
 * Checks whether a cover spot provides only THIN cover against `threatPos`.
 *
 * Wired for Stage 2B compatibility: if Stage 2B exposes `cover.isThin(spot, threat)` or
 * `spot.thin` bitmask, we honor it directly; otherwise we probe the real Rapier collider along
 * the bearing to `threatPos` using `wallExit` and `PENETRATION.surface`.
 */
export function isSpotThinCover(
  physics: PhysicsSystem,
  cover: CoverMap,
  spot: CoverSpot,
  threatPos: THREE.Vector3,
): boolean {
  // Optional Stage 2B hook on CoverMap
  const cExt = cover as unknown as {
    isThin?: (s: CoverSpot, threat: THREE.Vector3) => boolean;
    thickness?: (s: CoverSpot, threat: THREE.Vector3) => 'thin' | 'thick' | 'none';
  };
  if (typeof cExt.isThin === 'function') return cExt.isThin(spot, threatPos);
  if (typeof cExt.thickness === 'function') return cExt.thickness(spot, threatPos) === 'thin';

  // Optional Stage 2B bitmask hook on CoverSpot (`thin` bearing bitmask parallel to `low`)
  const sExt = spot as unknown as { thin?: number; thick?: number };
  if (typeof sExt.thin === 'number') {
    const a = Math.atan2(threatPos.x - spot.position.x, threatPos.z - spot.position.z);
    const sectorAngle = (Math.PI * 2) / 12;
    const sec = ((Math.round(a / sectorAngle) % 12) + 12) % 12;
    return (sExt.thin & (1 << sec)) !== 0;
  }

  // Fallback: probe real physics geometry toward threat from crouch, low-cover, and standing heights.
  _dir.set(threatPos.x - spot.position.x, 0, threatPos.z - spot.position.z);
  const flat = _dir.length();
  if (flat < 0.05) return false;
  _dir.multiplyScalar(1 / flat);
  const reach = Math.min(COVER_PROBE_REACH, flat);

  for (const h of [0.85, 0.55, 1.4]) {
    _from.set(spot.position.x, spot.position.y + h, spot.position.z);
    if (!physics.raycastInto(_from, _dir, reach, CG.World, _hit)) continue;
    const factor = PENETRATION.surface[_hit.surface] ?? 1;
    if (!Number.isFinite(factor)) return false;
    const thickness = wallExit(physics, _hit.point, _dir, (THIN_COVER_MAX_COST + 0.05) / factor, _exit);
    if (thickness < 0) return false;
    return thickness * factor <= THIN_COVER_MAX_COST;
  }
  return false;
}

export interface WallShotProbe {
  /** True if the ray from `origin` to `target` hits thin cover and penetrates cleanly to `target`. */
  canPenetrate: boolean;
  /** True if the first blocker was thin cover (`cost <= THIN_COVER_MAX_COST`). */
  isThin: boolean;
  /** World point where the round enters the cover. */
  entryDist: number;
  /** Effective concrete-equivalent penetration cost (m). */
  cost: number;
}

/**
 * Tests whether a penetrating round fired from `origin` toward `target` passes through a single
 * thin wall/cover piece and reaches `target` unobstructed on the far side.
 */
export function probeWallShot(
  physics: PhysicsSystem,
  origin: THREE.Vector3,
  target: THREE.Vector3,
  maxCost = THIN_COVER_MAX_COST,
): WallShotProbe {
  _dir.subVectors(target, origin);
  const dist = _dir.length();
  if (dist < 0.3) return { canPenetrate: false, isThin: false, entryDist: 0, cost: 0 };
  _dir.multiplyScalar(1 / dist);

  if (!physics.raycastInto(origin, _dir, dist - 0.15, CG.World, _hit)) {
    // Direct LOS — not a through-wall shot.
    return { canPenetrate: false, isThin: false, entryDist: dist, cost: 0 };
  }
  const entryDist = _hit.distance;
  const factor = PENETRATION.surface[_hit.surface] ?? 1;
  if (!Number.isFinite(factor)) {
    return { canPenetrate: false, isThin: false, entryDist, cost: Infinity };
  }
  const thickness = wallExit(physics, _hit.point, _dir, (maxCost + 0.05) / factor, _exit);
  if (thickness < 0) {
    return { canPenetrate: false, isThin: false, entryDist, cost: Infinity };
  }
  const cost = thickness * factor;
  const isThin = cost <= maxCost;
  if (!isThin) return { canPenetrate: false, isThin: false, entryDist, cost };

  // Verify the far side from exit point to target is clear of a second wall.
  const remain = dist - entryDist - thickness - 0.2;
  if (remain > 0.15) {
    _from.copy(_exit).addScaledVector(_dir, 0.08);
    if (physics.raycastInto(_from, _dir, remain, CG.World, _hit)) {
      return { canPenetrate: false, isThin: true, entryDist, cost };
    }
  }
  return { canPenetrate: true, isThin: true, entryDist, cost };
}

/** True when `playerEye` has a direct unblocked sightline to `targetPos` within `maxDist`. */
export function hasLineOfSight(
  physics: PhysicsSystem,
  from: THREE.Vector3,
  to: THREE.Vector3,
  maxDist = 60,
): boolean {
  _dir.subVectors(to, from);
  const dist = _dir.length();
  if (dist > maxDist) return false;
  if (dist < 0.1) return true;
  _dir.multiplyScalar(1 / dist);
  return !physics.raycastInto(from, _dir, dist - 0.15, CG.World, _hit);
}

/**
 * Curated per-map spawn and patrol stations for each of the 7 scripted player bots.
 * Every point is snapped to the real nav graph before use via `snapToNav`.
 */
export const MAP_PROFILES: Record<BenchMap, Record<BotName, BotMapProfile>> = {
  killhouse: {
    camp: {
      // Room 2 LANES corner with clear doorway fields of fire and enclosed room exits.
      spawn: [-8, 0.1, -22],
      stations: [[-8, 0.1, -22]],
    },
    run: {
      // Cycles cleanly through rooms, halls, ring corridor, and court.
      spawn: [0, 0.1, -19],
      stations: [
        [0, 0.1, -19],
        [19.5, 0.1, -19.5],
        [19.5, 0.1, 0],
        [19.5, 0.1, 19.5],
        [0, 0.1, 19],
        [-19.5, 0.1, 19.5],
        [-19.5, 0.1, 0],
        [-19.5, 0.1, -19.5],
        [6.6, 0.1, 3],
        [-6.6, 0.1, -3],
      ],
    },
    strafe: {
      // Holds active multi-door combat rooms & court, repositioning between fights.
      spawn: [6.6, 0.1, 3],
      stations: [
        [6.6, 0.1, 3],
        [0, 0.1, -19],
        [19.5, 0.1, 0],
        [0, 0.1, 19],
        [-19.5, 0.1, 0],
      ],
    },
    sword: {
      spawn: [6.6, 0.1, 3],
      stations: [
        [0, 0.1, -19],
        [19.5, 0.1, 0],
        [0, 0.1, 19],
        [-19.5, 0.1, 0],
        [6.6, 0.1, 3],
      ],
    },
    flamer: {
      spawn: [0, 0.1, -19],
      stations: [
        [0, 0.1, -19],
        [11.7, 0.1, -11.7],
        [19.5, 0.1, 0],
        [0, 0.1, 19],
        [-11.7, 0.1, 11.7],
        [-19.5, 0.1, 0],
      ],
    },
    wallshoot: {
      // Room 2 (LANES) & Room 6 (PLYWOOD) have freestanding plywood cover flats.
      spawn: [2, 0.1, -19],
      stations: [
        [2, 0.1, -19],
        [-6, 0.1, -19],
        [0, 0.1, 19],
        [6, 0.1, 19],
        [11.7, 0.1, -11.7],
        [-11.7, 0.1, 11.7],
      ],
    },
    snipe: {
      // Long sightlines along the outer yard and elevated catwalk deck.
      spawn: [-30, 0.1, -14],
      stations: [
        [-30, 0.1, -14],
        [30, 0.1, -14],
        [30, 0.1, 14],
        [-30, 0.1, 14],
        [-14.5, 4.6, -14.5],
      ],
    },
  },
  office: {
    camp: {
      // Ground-floor Lobby / Records corner with multiple doorways into the room.
      spawn: [-9, 0.1, 3],
      stations: [[-9, 0.1, 3]],
    },
    run: {
      // Loops across ground-floor rooms, corridor, lobby, cubicles, break room, and plaza.
      spawn: [4, 0.1, 6],
      stations: [
        [4, 0.1, 6],
        [21, 0.1, 8],
        [21, 0.1, -8],
        [4, 0.1, -4],
        [-9, 0.1, -4],
        [-21, 0.1, 4],
        [-9, 0.1, 3],
        [-9, 0.1, 13],
        [4, 0.1, 24],
      ],
    },
    strafe: {
      // Holds Lobby / Cubicles / Break Room multi-door rooms.
      spawn: [4, 0.1, 8],
      stations: [
        [4, 0.1, 8],
        [21, 0.1, 4],
        [-21, 0.1, 6],
        [4, 0.1, 26],
        [-9, 0.1, 3],
      ],
    },
    sword: {
      spawn: [5, 0.1, 10],
      stations: [
        [5, 0.1, 10],
        [21, 0.1, 0],
        [-9, 0.1, -4],
        [-21, 0.1, 6],
        [5, 0.1, 28],
      ],
    },
    flamer: {
      spawn: [4, 0.1, 6],
      stations: [
        [4, 0.1, 6],
        [-9, 0.1, 3],
        [-9, 0.1, -4],
        [21, 0.1, 6],
        [-21, 0.1, 6],
      ],
    },
    wallshoot: {
      // Cubicles & Corridor & Lobby: drywall partitions (0.3 m) and glass panes.
      spawn: [21, 0.1, 4],
      stations: [
        [21, 0.1, 4],
        [21, 0.1, -8],
        [4, 0.1, -4],
        [-9, 0.1, -4],
        [4, 0.1, 6],
        [-9, 0.1, 3],
      ],
    },
    snipe: {
      // Long outdoor sightlines across the plaza, street, and alley.
      spawn: [5, 0.1, 36],
      stations: [
        [5, 0.1, 36],
        [-22, 0.1, 34],
        [28, 0.1, 34],
        [0, 0.1, -28],
        [-42, 0.1, 4],
      ],
    },
  },
};

/** Snaps a target coordinate to the nearest walkable nav node (fallback to original if none within `radius`). */
export function snapToNav(world: World, pt: readonly [number, number, number], out = new THREE.Vector3(), radius = 6): THREE.Vector3 {
  out.set(pt[0], pt[1], pt[2]);
  const snapped = new THREE.Vector3();
  if (world.nav.nearest(out, radius, snapped)) {
    out.copy(snapped);
    out.y += 0.08;
  }
  return out;
}

/** Finds a map zone by id or case-insensitive name substring (for radio place-name resolution). */
export function findZoneByPlace(zones: readonly MapZone[], place: string): MapZone | null {
  const needle = place.trim().toLowerCase();
  if (!needle) return null;
  for (const z of zones) {
    if (z.id.toLowerCase() === needle || z.name.toLowerCase() === needle) return z;
  }
  for (const z of zones) {
    if (z.name.toLowerCase().includes(needle) || z.id.toLowerCase().includes(needle)) return z;
  }
  return null;
}
