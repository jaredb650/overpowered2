/**
 * Every ARBITRATION map, built without a screen (docs/proposals/pvp.md section 8.2). The server runs the very map code the
 * browser runs, on a `HeadlessKit` (src/world/kit/nullKit.ts) that makes each collider and draws nothing, so a wall is in
 * the same place for the hit check as it is on the player's screen.
 *
 * All 15 maps are listed here by their own author functions and stages: the six built for PVP and the nine older ones laid
 * out for it. Nothing here goes through src/world/map/maps.ts (the browser's list, which pulls in the page's contract and
 * does not hold the six new maps yet).
 *
 *   const map = await loadPvpMap('sandglass');
 *   map.physics.castRay(origin, dir, 100);   map.layout.spawnsA;   map.bounds;
 *   map.dispose();
 */
import { HeadlessPhysics, authorHeadlessMap, createHeadlessKit, createHeadlessMapSpec, type HeadlessMapSource } from '../src/world/kit/nullKit';
import { PVP_MAP_IDS, PVP_MAP_LAYOUTS } from '../src/pvp/mapLayouts';
import type { PvpMapLayout } from '../src/pvp/types';
import { WALL } from '../src/world/structures';
import type { MapSpec } from '../src/world/map/spec';
// The six maps built for ARBITRATION.
import { ABATTOIR_BOUNDS, ABATTOIR_STAGES, authorAbattoir } from '../src/world/map/abattoir';
import { authorFaultline, FAULTLINE_BOUNDS, FAULTLINE_STAGES } from '../src/world/map/faultline';
import { authorFrontline, FRONTLINE_BOUNDS, FRONTLINE_STAGES } from '../src/world/map/frontline';
import { authorSandglass, SANDGLASS_BOUNDS, SANDGLASS_STAGES } from '../src/world/map/sandglass';
import { authorSkylinePvp, SKYLINE_PVP_BOUNDS, SKYLINE_PVP_KILL_Y, SKYLINE_PVP_STAGES } from '../src/world/map/skyline_pvp';
import { authorSpindle, SPINDLE_BOUNDS, SPINDLE_KILL_Y, SPINDLE_STAGES } from '../src/world/map/spindle';
// The nine older maps laid out for it.
import { authorBadlands, BADLANDS_BOUNDS, BADLANDS_STAGES } from '../src/world/map/badlands';
import { authorBank, BANK_BOUNDS, BANK_STAGES } from '../src/world/map/bank';
import { BANK_KILL_Y } from '../src/world/map/bank/plan';
import { authorMap, MAP_STAGES } from '../src/world/map/crucible';
import { authorDogfight, DOGFIGHT_BOUNDS, DOGFIGHT_STAGES } from '../src/world/map/dogfight';
import { authorEndlessWar, ENDLESS_WAR_BOUNDS, ENDLESS_WAR_STAGES } from '../src/world/map/endlessWar';
import { authorHoldfast, HOLDFAST_BOUNDS, HOLDFAST_STAGES } from '../src/world/map/holdfast';
import { authorKillHouse, KILLHOUSE_EXTENT, KILLHOUSE_STAGES } from '../src/world/map/killhouse';
import { authorOffice, OFFICE_BOUNDS, OFFICE_STAGES } from '../src/world/map/office';
import { authorRooftop, ROOFTOP_BOUNDS, ROOFTOP_STAGES } from '../src/world/map/rooftop';
import { ROOFTOP_KILL_Y } from '../src/world/map/rooftop/plan';

/** A map's playable box, metres. Below `y0` is the kill plane. */
export interface MapBounds { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number }

export interface LoadedPvpMap {
  mapId: string;
  layout: PvpMapLayout;
  physics: HeadlessPhysics;
  bounds: MapBounds;
  /** A player below this height has fallen out of the map and dies: the bottom of the box, or the map's own line above it. */
  killY: number;
  /** Every static collider in the world: the kit's, and the walls added from the map's structures. */
  colliderCount: number;
  /** Colliders the kit made: the number the browser reports for the same map. */
  kitColliders: number;
  /** Milliseconds the build took. */
  buildMs: number;
  /** Frees the physics world. The map must not be used after it. */
  dispose(): void;
}

interface MapEntry { source: HeadlessMapSource; bounds: MapBounds; killY?: number }

const box = (b: { x0: number; y0: number; z0: number; x1: number; y1: number; z1: number }): MapBounds =>
  ({ x0: b.x0, y0: b.y0, z0: b.z0, x1: b.x1, y1: b.y1, z1: b.z1 });
const flat = (b: { x0: number; z0: number; x1: number; z1: number }, y0: number, y1: number): MapBounds =>
  ({ x0: b.x0, y0, z0: b.z0, x1: b.x1, y1, z1: b.z1 });
const source = (stages: HeadlessMapSource['stages'], author: (k: never, spec: MapSpec) => void): HeadlessMapSource =>
  ({ stages, author: author as HeadlessMapSource['author'] });

const E = KILLHOUSE_EXTENT;

/** The 15 maps: how each is built and the box it is played in (the older maps' boxes are the ones maps.ts gives them). */
const MAPS: Readonly<Record<string, MapEntry>> = {
  sandglass: { source: source(SANDGLASS_STAGES, authorSandglass), bounds: box(SANDGLASS_BOUNDS) },
  abattoir: { source: source(ABATTOIR_STAGES, authorAbattoir), bounds: box(ABATTOIR_BOUNDS) },
  spindle: { source: source(SPINDLE_STAGES, authorSpindle), bounds: box(SPINDLE_BOUNDS), killY: SPINDLE_KILL_Y },
  skyline_pvp: { source: source(SKYLINE_PVP_STAGES, authorSkylinePvp), bounds: box(SKYLINE_PVP_BOUNDS), killY: SKYLINE_PVP_KILL_Y },
  faultline: { source: source(FAULTLINE_STAGES, authorFaultline), bounds: box(FAULTLINE_BOUNDS) },
  frontline: { source: source(FRONTLINE_STAGES, authorFrontline), bounds: box(FRONTLINE_BOUNDS) },
  killhouse: { source: source(KILLHOUSE_STAGES, authorKillHouse), bounds: { x0: -E, y0: -4, z0: -E, x1: E, y1: 40, z1: E } },
  office: { source: source(OFFICE_STAGES, authorOffice), bounds: flat(OFFICE_BOUNDS, -4, 40) },
  bank: { source: source(BANK_STAGES, authorBank), bounds: box(BANK_BOUNDS), killY: BANK_KILL_Y },
  rooftop: { source: source(ROOFTOP_STAGES, authorRooftop), bounds: box(ROOFTOP_BOUNDS), killY: ROOFTOP_KILL_Y },
  crucible: { source: source(MAP_STAGES, authorMap), bounds: { x0: -172, y0: -18, z0: -172, x1: 172, y1: 110, z1: 172 } },
  badlands: { source: source(BADLANDS_STAGES, authorBadlands), bounds: box(BADLANDS_BOUNDS) },
  endless_war: { source: source(ENDLESS_WAR_STAGES, authorEndlessWar), bounds: box(ENDLESS_WAR_BOUNDS) },
  holdfast: { source: source(HOLDFAST_STAGES, authorHoldfast), bounds: flat(HOLDFAST_BOUNDS, -10, 60) },
  dogfight: { source: source(DOGFIGHT_STAGES, authorDogfight), bounds: box(DOGFIGHT_BOUNDS) },
};

/** Every map this server can load. The same list, in the same order, as `PVP_MAP_IDS`. */
export const LOADABLE_MAP_IDS: readonly string[] = PVP_MAP_IDS.filter(id => id in MAPS);

export const isLoadableMap = (mapId: string): boolean => Object.hasOwn(MAPS, mapId) && Object.hasOwn(PVP_MAP_LAYOUTS, mapId);

/** A map's playable box without building it: the layout's own where it carries one, else the map's. */
export function pvpMapBounds(mapId: string): MapBounds | null {
  const entry = MAPS[mapId];
  if (!entry) return null;
  const own = (PVP_MAP_LAYOUTS[mapId] as { bounds?: MapBounds } | undefined)?.bounds;
  return own ? box(own) : { ...entry.bounds };
}

/**
 * The walls of `spec.structures`, which the browser's `World` adds after the map authors have run
 * (src/world/structures.ts) and the kit therefore never sees. Each is one fixed box.
 *
 * Gates are left out, every one: a lift gate opens for whoever walks up to it, and the others are the breach points of an
 * assault (Holdfast's Main Gate and West Gate are its first two sectors), which this server does not yet blow open. A
 * gateway that stands open can be fought through; one that never opens would end the match at the wall. Shacks and
 * stalls are hollow and are left out too, so nobody is shut out of one.
 */
function addStructures(physics: HeadlessPhysics, spec: MapSpec): number {
  let made = 0;
  for (const s of spec.structures) {
    if (s.kind !== 'wall') continue;
    const height = s.style?.height ?? WALL.height;
    const thick = s.style?.thick ?? WALL.thick;
    // The kit's yaw: 0 runs along +X, turning about +Y.
    const half = s.yaw / 2;
    physics.addStaticBox(
      s.x, s.y + height / 2, s.z, s.length / 2, height / 2, thick / 2, { x: 0, y: Math.sin(half), z: 0, w: Math.cos(half) }, 'concrete',
    );
    made++;
  }
  return made;
}

/**
 * Builds one of the 15 maps into a fresh physics world. Throws for an id that is not a PVP map.
 * About 10 to 70 ms a map. The caller owns the result and must `dispose()` it.
 */
export async function loadPvpMap(mapId: string): Promise<LoadedPvpMap> {
  const entry = MAPS[mapId];
  const layout = PVP_MAP_LAYOUTS[mapId];
  if (!entry || !layout) throw new RangeError(`loadPvpMap: '${mapId}' is not a PVP map (${LOADABLE_MAP_IDS.join(', ')})`);
  const started = performance.now();
  const physics = await HeadlessPhysics.create();
  try {
    const bounds = pvpMapBounds(mapId)!;
    const kit = createHeadlessKit(physics);
    const spec = createHeadlessMapSpec(bounds);
    const report = authorHeadlessMap(kit, spec, entry.source);
    if (addStructures(physics, spec) > 0) physics.flushQueries();
    let disposed = false;
    return {
      mapId, layout, physics, bounds,
      killY: Math.max(bounds.y0, entry.killY ?? bounds.y0),
      colliderCount: physics.colliderCount(),
      kitColliders: report.colliders,
      buildMs: performance.now() - started,
      dispose() {
        if (disposed) return;
        disposed = true;
        physics.dispose();
      },
    };
  } catch (err) {
    physics.dispose();
    throw err;
  }
}
