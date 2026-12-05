/**
 * Precomputed room and doorway exit graph for Overtime platoon tactics (section 2.4).
 *
 * Built once during `Outpost.prepareMap()` from `world.zones`, `plan.doors`, `CoverMap.spots`,
 * and `physics` raycasts. Every runtime query (`roomAt`, `zoneNameAt`, `pickOpenExit`, etc.)
 * performs zero raycasts and zero heap allocations so `platoon.think()` stays well under 0.3 ms.
 */
import * as THREE from 'three';
import { CG, type MapZone, type PhysicsSystem, type RayHit, type WorldSystem } from '../../../core/contracts';
import type { CoverMap, CoverSpot } from '../cover';
import type { Door } from '../squad';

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

const DOOR_TOL = 1.4;
const _from = new THREE.Vector3();
const _to = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _tmp = new THREE.Vector3();
const _hit: RayHit = {
  point: new THREE.Vector3(),
  normal: new THREE.Vector3(),
  distance: 0,
  surface: 'concrete',
  collider: null,
};

export interface IndexedDoor {
  readonly index: number;
  readonly door: Door;
}

export interface PrecomputedExit {
  readonly index: number;
  readonly door: Door;
  /** Unit normal pointing OUT of the room through this door. */
  readonly outX: number;
  readonly outZ: number;
  /** Floor point ~4 m outside the exit, snapped to nav. */
  readonly outsidePoint: THREE.Vector3;
  /** Floor point ~11.5 m outside the exit along `out`, snapped to nav (tight cordon / camper L-ambush). */
  readonly ambushPoint: THREE.Vector3;
  /** Floor point ~19.5 m outside the exit along `out`, snapped to nav (deep L-ambush that keeps open exit inviting). */
  readonly deepAmbushPoint: THREE.Vector3;
  /** Floor point ~11 m outside + lateral offset (L-ambush short leg). */
  readonly shortLegPoint: THREE.Vector3;
  /** Pre-filtered cover spots 2.2–13.5 m outside with clear LOS to the doorway, closest first. */
  readonly blockSpots: readonly CoverSpot[];
  /** Pre-filtered cover spots 7.0–15.5 m outside with clear LOS to the doorway, best cordon distance first. */
  readonly ambushSpots: readonly CoverSpot[];
  /** Pre-filtered cover spots 18.2–23.0 m outside with LOS to the exit lane, best deep L-ambush first. */
  readonly deepAmbushSpots: readonly CoverSpot[];
  /** Exact `zone.name` containing `outsidePoint`, or null. */
  readonly outsideZoneName: string | null;
  /** Exact `zone.name` containing `ambushPoint`, or null. */
  readonly ambushZoneName: string | null;
  /** Exact `zone.name` containing `deepAmbushPoint`, or null. */
  readonly deepAmbushZoneName: string | null;
}

export interface PrecomputedRoom {
  readonly id: string;
  readonly name: string;
  readonly bounds: THREE.Box3;
  readonly center: THREE.Vector3;
  readonly isIndoorRoom: boolean;
  readonly exits: readonly PrecomputedExit[];
}

function hasClearLos(physics: PhysicsSystem, from: THREE.Vector3, to: THREE.Vector3, maxDist: number): boolean {
  _dir.subVectors(to, from);
  const d = _dir.length();
  if (d > maxDist) return false;
  if (d < 0.1) return true;
  _dir.multiplyScalar(1 / d);
  return !physics.raycastInto(from, _dir, d - 0.15, CG.World, _hit);
}

/** Deduplicates doors by XZ matching `tools/scripts/tactics/world.ts` while preserving original plan index. */
export function deduplicateDoors(doors: readonly Door[]): IndexedDoor[] {
  const out: IndexedDoor[] = [];
  for (let i = 0; i < doors.length; i++) {
    const d = doors[i]!;
    let dup = false;
    for (let j = 0; j < out.length; j++) {
      const e = out[j]!.door;
      if (Math.hypot(e.x - d.x, e.z - d.z) < 0.6) {
        dup = true;
        break;
      }
    }
    if (!dup) out.push({ index: i, door: d });
  }
  return out;
}

export class RoomGraph {
  rooms: PrecomputedRoom[] = [];
  doors: IndexedDoor[] = [];
  private zones: readonly MapZone[] = [];
  private readonly zoneCenters = new Map<string, THREE.Vector3>();
  private readonly doorByIndex = new Map<number, IndexedDoor>();
  private readonly exitMap = new Map<number, PrecomputedExit>();

  build(world: WorldSystem, rawDoors: readonly Door[], cover: CoverMap, physics: PhysicsSystem): void {
    this.zones = world.zones;
    this.doors = deduplicateDoors(rawDoors);
    this.rooms = [];
    this.zoneCenters.clear();
    this.doorByIndex.clear();
    this.exitMap.clear();

    for (let i = 0; i < this.doors.length; i++) {
      const entry = this.doors[i]!;
      this.doorByIndex.set(entry.index, entry);
    }

    for (let i = 0; i < this.zones.length; i++) {
      const z = this.zones[i]!;
      const center = z.bounds.getCenter(new THREE.Vector3());
      this.zoneCenters.set(z.name.toLowerCase(), center);
      this.zoneCenters.set(z.id.toLowerCase(), center);
    }

    const spots = cover.spots;
    const nav = world.nav;

    for (let i = 0; i < this.zones.length; i++) {
      const z = this.zones[i]!;
      const b = z.bounds;
      const center = b.getCenter(new THREE.Vector3());
      const isIndoor = !OUTDOOR_ZONES.has(z.id);
      const exits: PrecomputedExit[] = [];

      if (isIndoor) {
        const floorY = Math.max(0, b.min.y + 0.1);
        for (let di = 0; di < this.doors.length; di++) {
          const entry = this.doors[di]!;
          const d = entry.door;
          if (d.x < b.min.x - DOOR_TOL || d.x > b.max.x + DOOR_TOL) continue;
          if (d.z < b.min.z - DOOR_TOL || d.z > b.max.z + DOOR_TOL) continue;
          const nearEdge =
            Math.abs(d.x - b.min.x) <= DOOR_TOL ||
            Math.abs(d.x - b.max.x) <= DOOR_TOL ||
            Math.abs(d.z - b.min.z) <= DOOR_TOL ||
            Math.abs(d.z - b.max.z) <= DOOR_TOL;
          if (!nearEdge) continue;

          const sign = (d.x - center.x) * d.dx + (d.z - center.z) * d.dz >= 0 ? 1 : -1;
          const outX = d.dx * sign;
          const outZ = d.dz * sign;

          const outsidePoint = new THREE.Vector3(d.x + outX * 2.6, floorY, d.z + outZ * 2.6);
          _to.set(d.x, floorY + 1.25, d.z);
          const tryDists = [2.0, 2.6, 3.4, 4.4];
          let foundOut = false;
          const insidePadded = (pt: THREE.Vector3, pad: number): boolean =>
            pt.x >= b.min.x - pad &&
            pt.x <= b.max.x + pad &&
            pt.z >= b.min.z - pad &&
            pt.z <= b.max.z + pad &&
            pt.y >= b.min.y - 0.5 &&
            pt.y <= b.max.y + 0.5;
          for (let ti = 0; ti < tryDists.length; ti++) {
            const td = tryDists[ti]!;
            _tmp.set(d.x + outX * td, floorY, d.z + outZ * td);
            if (!nav.nearest(_tmp, 2.5, _tmp)) continue;
            if (insidePadded(_tmp, 0.72)) continue;
            const dDoor = Math.hypot(_tmp.x - d.x, _tmp.z - d.z);
            const oDot = (_tmp.x - d.x) * outX + (_tmp.z - d.z) * outZ;
            _from.set(_tmp.x, _tmp.y + 1.4, _tmp.z);
            if (dDoor <= 2.95 || (oDot >= 0.35 && hasClearLos(physics, _from, _to, 16.5))) {
              outsidePoint.copy(_tmp);
              foundOut = true;
              break;
            }
          }
          if (!foundOut && nav.nearest(outsidePoint, 5, _tmp) && !insidePadded(_tmp, 0.72)) outsidePoint.copy(_tmp);

          const ambushPoint = new THREE.Vector3(d.x + outX * 11.0, floorY, d.z + outZ * 11.0);
          if (nav.nearest(ambushPoint, 7, _tmp) && !insidePadded(_tmp, 0.72)) ambushPoint.copy(_tmp);

          const deepAmbushPoint = new THREE.Vector3(d.x + outX * 19.2, floorY, d.z + outZ * 19.2);
          if (nav.nearest(deepAmbushPoint, 7, _tmp) && !insidePadded(_tmp, 0.72)) deepAmbushPoint.copy(_tmp);

          // Short leg sits perpendicular to the exit axis so the L-ambush catches anyone running straight out.
          const shortLegPoint = new THREE.Vector3(
            d.x + outX * 10.5 - outZ * 6.0,
            floorY,
            d.z + outZ * 10.5 + outX * 6.0,
          );
          if (nav.nearest(shortLegPoint, 7, _tmp) && !insidePadded(_tmp, 0.72)) shortLegPoint.copy(_tmp);

          const laneX = d.x + outX * 6.0;
          const laneZ = d.z + outZ * 6.0;
          const blockCandidates: { spot: CoverSpot; dist: number }[] = [];
          const ambushCandidates: { spot: CoverSpot; score: number }[] = [];
          const deepCandidates: { spot: CoverSpot; score: number }[] = [];

          for (let si = 0; si < spots.length; si++) {
            const sp = spots[si]!;
            if (Math.abs(sp.position.y - floorY) > 2.2) continue;
            const dx = sp.position.x - d.x;
            const dz = sp.position.z - d.z;
            const dist = Math.hypot(dx, dz);
            if (dist < 1.5 || dist > 21.5) continue;
            const outsideDot = dx * outX + dz * outZ;
            // Must sit strictly outside the room box (>= 0.68 m margin) so blockers/ambushers never drift across threshold.
            if (insidePadded(sp.position, 0.68)) continue;
            if (outsideDot < 0.3 && dist > 2.95) continue;

            _from.set(sp.position.x, sp.position.y + 1.4, sp.position.z);

            if (dist <= 15.5) {
              if ((outsideDot >= 0.3 && hasClearLos(physics, _from, _to, 16.5)) || dist <= 2.95) {
                blockCandidates.push({ spot: sp, dist });
                if (dist >= 4.5 && outsideDot >= 0.3) {
                  ambushCandidates.push({ spot: sp, score: Math.abs(dist - 10.5) });
                }
              } else if (dist >= 6.5) {
                // Off-axis L-ambush pocket: hidden from the doorway itself, but owns the kill-zone 4.5-6.5 m outside!
                _tmp.set(d.x + outX * 4.5, floorY + 1.25, d.z + outZ * 4.5);
                let laneClear = hasClearLos(physics, _from, _tmp, 20.0);
                if (!laneClear) {
                  _tmp.set(laneX, floorY + 1.25, laneZ);
                  laneClear = hasClearLos(physics, _from, _tmp, 20.0);
                }
                if (laneClear) {
                  deepCandidates.push({ spot: sp, score: Math.abs(dist - 11.5) });
                }
              }
            } else if (dist >= 18.2 && dist <= 21.5) {
              // Deep L-ambush spots sit beyond 18 m from the door so the exit looks clear from inside,
              // while keeping clear fire on the exit lane 4.5-6 m outside the door (within 22 m of door).
              _tmp.set(d.x + outX * 4.5, floorY + 1.25, d.z + outZ * 4.5);
              let laneClear = hasClearLos(physics, _from, _tmp, 21.0);
              if (!laneClear) {
                _tmp.set(laneX, floorY + 1.25, laneZ);
                laneClear = hasClearLos(physics, _from, _tmp, 21.0);
              }
              if (laneClear) {
                deepCandidates.push({ spot: sp, score: Math.abs(dist - 19.2) + 2.0 });
              }
            }
          }

          blockCandidates.sort((a, b2) => a.dist - b2.dist);
          ambushCandidates.sort((a, b2) => a.score - b2.score);
          deepCandidates.sort((a, b2) => a.score - b2.score);

          const blockSpots = blockCandidates.map(c => c.spot);
          const ambushSpots = ambushCandidates.length > 0 ? ambushCandidates.map(c => c.spot) : blockSpots;
          const deepAmbushSpots = deepCandidates.map(c => c.spot);
          if (ambushSpots.length > 0) ambushPoint.copy(ambushSpots[0]!.position);
          if (deepAmbushSpots.length > 0) deepAmbushPoint.copy(deepAmbushSpots[0]!.position);

          const preExit: PrecomputedExit = {
            index: entry.index,
            door: d,
            outX,
            outZ,
            outsidePoint,
            ambushPoint,
            deepAmbushPoint,
            shortLegPoint,
            blockSpots,
            ambushSpots,
            deepAmbushSpots,
            outsideZoneName: this.zoneNameAt(outsidePoint),
            ambushZoneName: this.zoneNameAt(ambushPoint),
            deepAmbushZoneName: this.zoneNameAt(deepAmbushPoint),
          };
          exits.push(preExit);
          if (!this.exitMap.has(entry.index)) this.exitMap.set(entry.index, preExit);
        }
      }

      this.rooms.push({
        id: z.id,
        name: z.name,
        bounds: b,
        center,
        isIndoorRoom: isIndoor,
        exits,
      });
    }
  }

  get built(): boolean {
    return this.rooms.length > 0;
  }

  /** Returns the most specific precomputed room/zone containing `pos` (zero alloc). */
  roomAt(pos: THREE.Vector3): PrecomputedRoom | null {
    for (let i = 0; i < this.rooms.length; i++) {
      const r = this.rooms[i]!;
      if (r.bounds.containsPoint(pos)) return r;
    }
    return null;
  }

  /** Returns exact `zone.name` containing `pos` (smallest-first, matching `findZoneByPlace`). */
  zoneNameAt(pos: THREE.Vector3): string | null {
    for (let i = 0; i < this.zones.length; i++) {
      const z = this.zones[i]!;
      if (z.bounds.containsPoint(pos)) return z.name;
    }
    return null;
  }

  /** Cached center of a zone by name or id (O(1), zero alloc). */
  zoneCenterByName(place: string): THREE.Vector3 | null {
    return this.zoneCenters.get(place.trim().toLowerCase()) ?? null;
  }

  /** Looks up an indexed door by its plan index (O(1), zero alloc). */
  doorAtIndex(index: number): IndexedDoor | null {
    return this.doorByIndex.get(index) ?? null;
  }

  /** Looks up a room's precomputed exit by room id and door plan index (zero alloc). */
  exitFor(roomId: string | null, exitIndex: number): PrecomputedExit | null {
    if (exitIndex < 0) return null;
    if (roomId !== null) {
      for (let i = 0; i < this.rooms.length; i++) {
        const r = this.rooms[i]!;
        if (r.id !== roomId) continue;
        for (let j = 0; j < r.exits.length; j++) {
          const ex = r.exits[j]!;
          if (ex.index === exitIndex) return ex;
        }
        break;
      }
    }
    return this.exitMap.get(exitIndex) ?? null;
  }

  /** Finds the nearest exit of `room` to `pos`, optionally within `maxDist`. */
  nearestExitOf(room: PrecomputedRoom, pos: THREE.Vector3, maxDist = Infinity): PrecomputedExit | null {
    let best: PrecomputedExit | null = null;
    let bestD = maxDist;
    for (let i = 0; i < room.exits.length; i++) {
      const ex = room.exits[i]!;
      const d = Math.hypot(ex.door.x - pos.x, ex.door.z - pos.z);
      if (d < bestD) {
        bestD = d;
        best = ex;
      }
    }
    return best;
  }

  /**
   * Picks which exit of a multi-exit room to leave open for herding into an L-ambush.
   * Prefers: boss/herd target direction if set, favourite exit if player uses it, otherwise
   * an exit with rich ambush cover spots outside.
   */
  pickOpenExit(
    room: PrecomputedRoom,
    playerPos: THREE.Vector3,
    favouriteExit: number | null,
    herdToward: THREE.Vector3 | null,
    ambushSquadPos: THREE.Vector3 | null,
  ): PrecomputedExit | null {
    const exits = room.exits;
    if (exits.length === 0) return null;
    if (exits.length === 1) return exits[0]!;

    let best: PrecomputedExit = exits[0]!;
    let bestScore = -Infinity;

    for (let i = 0; i < exits.length; i++) {
      const ex = exits[i]!;
      let score = Math.min(ex.ambushSpots.length, 6) * 2.2 + Math.min(ex.blockSpots.length, 4) * 0.5;
      if (favouriteExit !== null && ex.index === favouriteExit) {
        score += 9;
      }
      if (herdToward) {
        const dx = herdToward.x - playerPos.x;
        const dz = herdToward.z - playerPos.z;
        const len = Math.hypot(dx, dz) || 1;
        score += ((dx / len) * ex.outX + (dz / len) * ex.outZ) * 14;
      }
      if (ambushSquadPos) {
        const dAmbush = Math.hypot(ex.ambushPoint.x - ambushSquadPos.x, ex.ambushPoint.z - ambushSquadPos.z);
        score -= dAmbush * 0.22;
      }
      if (score > bestScore) {
        bestScore = score;
        best = ex;
      }
    }
    return best;
  }

  /** Finds the best doorway ahead of a moving player outdoors for a proactive L-ambush. */
  doorAheadOf(pos: THREE.Vector3, vx: number, vz: number, maxRange = 34): IndexedDoor | null {
    const speed = Math.hypot(vx, vz);
    let best: IndexedDoor | null = null;
    let bestScore = -Infinity;
    for (let i = 0; i < this.doors.length; i++) {
      const entry = this.doors[i]!;
      const dx = entry.door.x - pos.x;
      const dz = entry.door.z - pos.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 6 || dist > maxRange) continue;
      let score = -dist * 0.4;
      if (speed > 1.5) {
        const dot = (dx * vx + dz * vz) / (dist * speed);
        score += dot * 16;
      }
      if (score > bestScore) {
        bestScore = score;
        best = entry;
      }
    }
    return best;
  }
}
