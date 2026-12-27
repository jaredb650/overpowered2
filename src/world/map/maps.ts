/** Every playable map and how to pick one. Add a map by adding a loader row: World never needs to know which one it runs. */
import * as THREE from 'three';
import type { Mat } from '../kit/geo';
import type { Kit } from '../kit/kit';
import type { NavBuildOptions } from '../nav';
import type { MapStage } from './crucible';
import type { MapSpec } from './spec';
import type { Ctx, FireWindSpec, MapZone } from '../../core/contracts';
import type { SceneLook } from '../../render/look';
import type { Atmosphere } from '../../render/Sky';
import { isOfficeDay } from '../../contracts/officeTime';
import { ACTIVE } from '../../contracts/select';
import { importRetry } from '../../core/chunkRetry';

export type MapId = 'crucible' | 'killhouse' | 'outpost' | 'fort' | 'holdfast' | 'office' | 'range' | 'annex' | 'rooftop' | 'chancery' | 'bank' | 'desert' | 'badlands' | 'dogfight' | 'airbase' | 'strait' | 'halcyon' | 'endless_war' | 'openmind' | 'sump_rim' | 'sump_works' | 'sump_deep' | 'sump_kettle' | 'proving_ground'
  // ARBITRATION (PVP).
  | 'sandglass' | 'abattoir' | 'spindle' | 'skyline_pvp' | 'faultline' | 'frontline';

export interface MapDef {
  id: MapId;
  /** Playable bounds, the kill plane under the map and the fall-back containment. */
  bounds: THREE.Box3;
  /** Optional aircraft envelope beyond the ground arena. */
  flightBounds?: THREE.Box3;
  /** Optional tighter bounds for the 1 m NavGraph bake (defaults to `bounds`). Great for huge air/sea maps. */
  navBounds?: THREE.Box3;
  /** Light volume and static moon shadow coverage. */
  lightBounds: THREE.Box3;
  /** Light volume cell in meters. Undefined takes the renderer's default. */
  lightCell?: number;
  ambientFloor?: readonly [number, number, number];
  /** Half width of the square the minimap charts. */
  minimapExtent: number;
  /** Any spot every walkable node must be able to reach. */
  navHub: THREE.Vector3;
  nav?: NavBuildOptions;
  stages: readonly MapStage[];
  author(k: Kit, spec: MapSpec): void;
  readyLabel: string;
  /** Optional atmosphere preset ('night' default, 'dawn' desert sunrise, 'overcast' storm front, 'day' clear city daylight). */
  atmosphere?: Atmosphere;
  /** Where the preset's sun or moon stands, as a direction toward it. Leave out for the preset's own. */
  sun?: readonly [number, number, number];
  /** Times the preset's sun and sky light. Default 1. */
  sunGain?: number;
  /** Optional exponential fog density override applied after setAtmosphere. */
  fogDensity?: number;
  /** Optional light and air of the map's own, over the preset. */
  look?: SceneLook;
  /** Optional atmospheric wind & dryness profile for systemic world fire. */
  wind?: FireWindSpec;
  /** Optional looks this map brings itself, by name, each built when first drawn. They come before the shared ones. */
  materials?(ctx: Ctx): Partial<Record<Mat, () => THREE.Material>>;
  zoneOverride?(position: THREE.Vector3, zones: readonly MapZone[]): MapZone | null;
}

const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) =>
  new THREE.Box3(new THREE.Vector3(x0, y0, z0), new THREE.Vector3(x1, y1, z1));

type Span = { readonly x0: number; readonly y0: number; readonly z0: number; readonly x1: number; readonly y1: number; readonly z1: number };
const span = (b: Span): THREE.Box3 => box(b.x0, b.y0, b.z0, b.x1, b.y1, b.z1);
/** Half the width of the square that holds a map, for the minimap. */
const halfSquare = (b: Span): number => Math.max(Math.abs(b.x0), Math.abs(b.x1), Math.abs(b.z0), Math.abs(b.z1));
const sumpHalfSquare = (b: { x0: number; z0: number; x1: number; z1: number }): number =>
  Math.ceil(Math.max(Math.abs(b.x0), Math.abs(b.x1), Math.abs(b.z0), Math.abs(b.z1)));

/**
 * Dynamic per-map loaders so the production bundle only downloads and parses the active map
 * instead of all 30 maps on every boot.
 */
export const MAP_LOADERS: Record<MapId, () => Promise<MapDef>> = {
  async crucible() {
    const { authorMap, MAP_STAGES, LEVEL, RING } = await importRetry(() => import('./crucible'));
    return {
      id: 'crucible',
      bounds: box(-172, -18, -172, 172, 110, 172),
      lightBounds: box(-RING.half - 24, -18, -RING.half - 24, RING.half + 24, 72, RING.half + 24),
      minimapExtent: 172,
      navHub: new THREE.Vector3(30, -8, 0),
      stages: MAP_STAGES,
      author: authorMap,
      readyLabel: 'Lighting the reactor',
      // The deck curves through the zone rectangles at the corners, so test it by distance from its centre line.
      zoneOverride(p, zones) {
        if (p.y <= LEVEL.ring - 3) return null;
        const cc = RING.half - RING.corner;
        const dx = Math.abs(p.x) - cc, dz = Math.abs(p.z) - cc;
        const d = dx > 0 && dz > 0 ? Math.hypot(dx, dz) : Math.max(dx, dz);
        return Math.abs(d - RING.corner) < RING.width / 2 + 1 ? zones[zones.length - 1] ?? null : null;
      },
    };
  },

  async killhouse() {
    const [{ authorKillHouse, KILLHOUSE_EXTENT, KILLHOUSE_STAGES }, { KH }] = await Promise.all([
      importRetry(() => import('./killhouse')),
      importRetry(() => import('./killhouse/plan')),
    ]);
    const E = KILLHOUSE_EXTENT;
    return {
      id: 'killhouse',
      bounds: box(-E, -4, -E, E, 40, E),
      lightBounds: box(-E - 2, -2, -E - 2, E + 2, 24, E + 2),
      lightCell: 1,
      minimapExtent: E,
      navHub: new THREE.Vector3(0, 0, 7),
      // A wall top or a block of cover is no floor here. A player up on one seeds the flow field at the nearest real floor,
      // which is where the enemies should gather anyway.
      nav: { mutual: true, levels: [0, KH.deck] },
      stages: KILLHOUSE_STAGES,
      author: authorKillHouse,
      readyLabel: 'Lighting the floods',
      wind: { dirX: 1, dirZ: 0, speed: 0.4, gust: 0.2, dryness: 0.75, wetness: 0.05 },
    };
  },

  async outpost() {
    const { authorOutpost, OUTPOST_EXTENT, OUTPOST_STAGES } = await importRetry(() => import('./outpost'));
    const O = OUTPOST_EXTENT;
    return {
      id: 'outpost',
      bounds: box(-O, -14, -O, O, 70, O),
      // The volume caps at 200 cells a side, so a site this wide cannot have the Kill House's 1 m cell.
      lightBounds: box(-O + 4, -13, -O + 4, O - 4, 34, O - 4),
      lightCell: 1.2,
      minimapExtent: O,
      navHub: new THREE.Vector3(0, 0, 50),
      // Every flat height a man can stand on. Tops of cover, roofs and the wreck's deck are no floor, so a player up on one seeds the field
      // at the nearest real floor, and nobody tries to path to them.
      nav: { mutual: true, levels: [-12, -6, -5, -3, 0, 5, 9, 10, 14] },
      stages: OUTPOST_STAGES,
      author: authorOutpost,
      readyLabel: 'Lighting the wire',
      wind: { dirX: 0.6, dirZ: 0.8, speed: 4.2, gust: 1.8, dryness: 0.85, wetness: 0.35 },
    };
  },

  async fort() {
    const [{ authorFort, FORT_EXTENT, FORT_STAGES }, { LEVEL: FORT_LEVEL }] = await Promise.all([
      importRetry(() => import('./fort')),
      importRetry(() => import('./fort/plan')),
    ]);
    const F = FORT_EXTENT;
    return {
      id: 'fort',
      bounds: box(-F, -4, -F, F, 40, F),
      // The volume caps at 200 cells a side: 240 m at 1.2 m is 200.
      lightBounds: box(-F, -2, -F, F, 20, F),
      lightCell: 1.2,
      minimapExtent: F,
      navHub: new THREE.Vector3(1, 0, 1),
      // The field, the catwalks, the gun pads and the bastion tops. Roofs, sandbags and cover tops are no floor.
      nav: { mutual: true, levels: Object.values(FORT_LEVEL) },
      stages: FORT_STAGES,
      author: authorFort,
      readyLabel: 'Manning the walls',
      wind: { dirX: -0.7, dirZ: 0.71, speed: 4.5, gust: 2.0, dryness: 0.88, wetness: 0.32 },
    };
  },

  async holdfast() {
    const [{ authorHoldfast, HOLDFAST_BOUNDS, HOLDFAST_HUB, HOLDFAST_STAGES }, { LEVEL: HOLDFAST_LEVEL }] = await Promise.all([
      importRetry(() => import('./holdfast')),
      importRetry(() => import('./holdfast/plan')),
    ]);
    const H = HOLDFAST_BOUNDS;
    return {
      id: 'holdfast',
      atmosphere: 'harbour',
      ambientFloor: [0.112, 0.147, 0.20],
      bounds: box(H.x0, -10, H.z0, H.x1, 60, H.z1),
      // The volume caps at 200 cells a side: 360 m at 1.8 m is 200, so the salt is lit out to the horizon.
      lightBounds: box(-180, -8, -180, 180, 28, 180),
      lightCell: 1.8,
      minimapExtent: Math.max(-H.x0, H.x1, -H.z0, H.z1),
      navHub: HOLDFAST_HUB,
      // The salt, the dock's floor, the firing steps, gun pads, flat roofs, the harbour walk, the quay crane's deck and the east stacks' top.
      // Container tops elsewhere are no floor: nobody walks the parkour route.
      nav: { mutual: true, levels: Object.values(HOLDFAST_LEVEL) },
      stages: HOLDFAST_STAGES,
      author: authorHoldfast,
      readyLabel: 'Hanging out the washing',
      wind: { dirX: 0.85, dirZ: 0.52, speed: 5.0, gust: 2.2, dryness: 0.55, wetness: 0.3 },
    };
  },

  async office() {
    const [{ authorOffice, OFFICE_BOUNDS, OFFICE_HUB, OFFICE_STAGES }, { NAV_LEVELS: OFFICE_LEVELS, TOWER: OFFICE_TOWER }, { officeLook }, { officePrint }, { hoardingPaper }] = await Promise.all([
      importRetry(() => import('./office')),
      importRetry(() => import('./office/plan')),
      importRetry(() => import('./office/look')),
      importRetry(() => import('./office/signs/art')), importRetry(() => import('./office/hoarding')),
    ]);
    const OF = OFFICE_BOUNDS, day = isOfficeDay();
    return {
      id: 'office',
      bounds: box(OF.x0, -4, OF.z0, OF.x1, 84, OF.z1),
      // 148 m at 1 m is under the volume's 200 cells. Up to the tower's roof is 64 of them, all there are.
      lightBounds: box(OF.x0, -2, OF.z0, OF.x1, OFFICE_TOWER.top + 4.8, OF.z1),
      lightCell: 1,
      minimapExtent: Math.max(-OF.x0, OF.x1, -OF.z0, OF.z1),
      atmosphere: day ? 'day' : 'night',
      // High, because it lights only people and the gun here: a man in navy must stand out in a dark car park. `look.surfaceFloor` is the walls'.
      ambientFloor: day ? [2.9, 3.2, 3.8] : [2.8, 3.1, 3.7],
      look: officeLook(day),
      materials: ctx => ({ ...officePrint(ctx), hoarding: () => hoardingPaper(ctx) }),
      navHub: OFFICE_HUB,
      // The ground, the first floor, the roofs, the tower's floors and the turns of its stairs. Desks, planters, cover, the canopy and the scaffold are no floor.
      nav: { mutual: true, levels: OFFICE_LEVELS },
      stages: OFFICE_STAGES,
      author: authorOffice,
      readyLabel: 'Filing the paperwork',
      wind: { dirX: 1, dirZ: 0, speed: 0.3, gust: 0.2, dryness: 0.75, wetness: 0.02 },
    };
  },

  async range() {
    const { authorRange, RANGE, RANGE_STAGES } = await importRetry(() => import('../../lab/range'));
    return {
      id: 'range',
      bounds: box(-RANGE.halfX - 2, -4, -RANGE.halfZ - 2, RANGE.halfX + 2, 34, RANGE.halfZ + 2),
      lightBounds: box(-RANGE.halfX - 1, -1, -RANGE.halfZ - 1, RANGE.halfX + 1, 14, RANGE.halfZ + 1),
      minimapExtent: RANGE.halfX + 2,
      navHub: new THREE.Vector3(0, 0, 8),
      stages: RANGE_STAGES,
      author: authorRange,
      readyLabel: 'Switching on the lights',
    };
  },

  async annex() {
    const { ANNEX_BOUNDS, ANNEX_HUB, ANNEX_STAGES, authorAnnex } = await importRetry(() => import('./annex'));
    const AN = ANNEX_BOUNDS;
    return {
      id: 'annex',
      bounds: box(AN.x0, -10, AN.z0, AN.x1, 150, AN.z1),
      atmosphere: 'harbour',
      ambientFloor: [0.14, 0.18, 0.245],
      fogDensity: 0.0048,
      lightBounds: box(AN.x0, -6, AN.z0, AN.x1, 54, AN.z1),
      lightCell: 2.4,
      minimapExtent: Math.max(-AN.z0, AN.z1) / 2 + 20,
      navHub: ANNEX_HUB,
      // The Yard is the only floor anyone walks on their own: the rest of the subjects are held where they stand.
      nav: { mutual: true, levels: [0] },
      stages: ANNEX_STAGES,
      author: authorAnnex,
      readyLabel: 'Printing your contractor',
    };
  },

  async rooftop() {
    const {
      authorRooftop, ROOFTOP_BOUNDS, ROOFTOP_HUB, ROOFTOP_LEVELS,
      ROOFTOP_LIGHT_BOUNDS, ROOFTOP_LIGHT_CELL, ROOFTOP_STAGES,
    } = await importRetry(() => import('./rooftop'));
    const RT = ROOFTOP_BOUNDS;
    const RTL = ROOFTOP_LIGHT_BOUNDS;
    return {
      id: 'rooftop',
      bounds: box(RT.x0, RT.y0, RT.z0, RT.x1, RT.y1, RT.z1),
      // 168 m at 1.2 m is 140 <= 200; 40 m tall at 1.2 m is 34 <= 48.
      lightBounds: box(RTL.x0, RTL.y0, RTL.z0, RTL.x1, RTL.y1, RTL.z1),
      lightCell: ROOFTOP_LIGHT_CELL,
      minimapExtent: Math.max(-RT.x0, RT.x1, -RT.z0, RT.z1),
      navHub: ROOFTOP_HUB,
      nav: { mutual: true, levels: ROOFTOP_LEVELS },
      stages: ROOFTOP_STAGES,
      author: authorRooftop,
      readyLabel: 'Clearing the skyline',
      wind: { dirX: -0.6, dirZ: 0.8, speed: 6.5, gust: 3.0, dryness: 0.65, wetness: 0.36 },
    };
  },

  async chancery() {
    const {
      authorChancery, CHANCERY_BOUNDS, CHANCERY_HUB, CHANCERY_LEVELS,
      CHANCERY_LIGHT_BOUNDS, CHANCERY_LIGHT_CELL, CHANCERY_STAGES,
    } = await importRetry(() => import('./chancery'));
    const CH = CHANCERY_BOUNDS;
    const CHL = CHANCERY_LIGHT_BOUNDS;
    return {
      id: 'chancery',
      bounds: box(CH.x0, CH.y0, CH.z0, CH.x1, CH.y1, CH.z1),
      lightBounds: box(CHL.x0, CHL.y0, CHL.z0, CHL.x1, CHL.y1, CHL.z1),
      lightCell: CHANCERY_LIGHT_CELL,
      minimapExtent: Math.max(-CH.x0, CH.x1, -CH.z0, CH.z1),
      navHub: CHANCERY_HUB,
      nav: { mutual: true, levels: [...CHANCERY_LEVELS] },
      stages: CHANCERY_STAGES,
      author: authorChancery,
      readyLabel: 'Dimming the chandeliers',
      wind: { dirX: 0.4, dirZ: 0.91, speed: 1.2, gust: 0.5, dryness: 0.75, wetness: 0.08 },
    };
  },

  async bank() {
    const {
      authorBank, BANK_BOUNDS, BANK_HUB, BANK_LEVELS,
      BANK_LIGHT_BOUNDS, BANK_LIGHT_CELL, BANK_STAGES,
    } = await importRetry(() => import('./bank'));
    const BK = BANK_BOUNDS;
    const BKL = BANK_LIGHT_BOUNDS;
    return {
      id: 'bank',
      bounds: box(BK.x0, BK.y0, BK.z0, BK.x1, BK.y1, BK.z1),
      lightBounds: box(BKL.x0, BKL.y0, BKL.z0, BKL.x1, BKL.y1, BKL.z1),
      lightCell: BANK_LIGHT_CELL,
      minimapExtent: 68,
      navHub: BANK_HUB,
      nav: { mutual: true, levels: [...BANK_LEVELS] },
      stages: BANK_STAGES,
      author: authorBank,
      readyLabel: 'Polishing the bullion',
      wind: { dirX: 1, dirZ: 0, speed: 0.2, gust: 0.1, dryness: 0.75, wetness: 0.02 },
    };
  },

  async desert() {
    const {
      authorDesert, DESERT_BOUNDS, DESERT_HUB, DESERT_LEVELS,
      DESERT_LIGHT_BOUNDS, DESERT_LIGHT_CELL, DESERT_STAGES,
    } = await importRetry(() => import('./desert'));
    const DR = DESERT_BOUNDS;
    const DRL = DESERT_LIGHT_BOUNDS;
    return {
      id: 'desert',
      bounds: box(DR.x0, DR.y0, DR.z0, DR.x1, DR.y1, DR.z1),
      lightBounds: box(DRL.x0, DRL.y0, DRL.z0, DRL.x1, DRL.y1, DRL.z1),
      lightCell: DESERT_LIGHT_CELL,
      minimapExtent: 220,
      navHub: DESERT_HUB,
      nav: { mutual: true, levels: [...DESERT_LEVELS] },
      stages: DESERT_STAGES,
      author: authorDesert,
      readyLabel: 'Raising the dust',
      atmosphere: 'canyon',
      // Low over the right shoulder on the way in: it rakes the wall, the houses and the cliffs the player walks toward.
      sun: [0.74, 0.4, 0.38],
      sunGain: 1.35,
      fogDensity: 0.0026,
      // Barren desert sand does not carry runaway grass wildfires (dryness 0.35); fuel spills & wooden shacks still burn with desert breeze.
      wind: { dirX: 0.92, dirZ: -0.39, speed: 5.5, gust: 2.5, dryness: 0.35, wetness: 0 },
    };
  },

  async badlands() {
    const {
      authorBadlands, BADLANDS_BOUNDS, BADLANDS_FLIGHT_BOUNDS, BADLANDS_HUB, BADLANDS_LEVELS,
      BADLANDS_LIGHT_BOUNDS, BADLANDS_LIGHT_CELL, BADLANDS_STAGES,
    } = await importRetry(() => import('./badlands'));
    const BD = BADLANDS_BOUNDS;
    const BDL = BADLANDS_LIGHT_BOUNDS;
    return {
      id: 'badlands',
      bounds: box(BD.x0, BD.y0, BD.z0, BD.x1, BD.y1, BD.z1),
      flightBounds: span(BADLANDS_FLIGHT_BOUNDS),
      fogDensity: 0.00245,
      lightBounds: box(BDL.x0, BDL.y0, BDL.z0, BDL.x1, BDL.y1, BDL.z1),
      lightCell: BADLANDS_LIGHT_CELL,
      minimapExtent: 176,
      navHub: BADLANDS_HUB,
      nav: { mutual: true, levels: [...BADLANDS_LEVELS] },
      stages: BADLANDS_STAGES,
      author: authorBadlands,
      readyLabel: 'Opening the Badlands',
      atmosphere: 'canyon',
      wind: { dirX: 0.78, dirZ: 0.62, speed: 5.8, gust: 2.6, dryness: 0.35, wetness: 0 },
    };
  },

  async dogfight() {
    const {
      authorDogfight, DOGFIGHT_BOUNDS, DOGFIGHT_HUB, DOGFIGHT_LEVELS,
      DOGFIGHT_LIGHT_BOUNDS, DOGFIGHT_LIGHT_CELL, DOGFIGHT_NAV_BOUNDS, DOGFIGHT_STAGES,
    } = await importRetry(() => import('./dogfight'));
    const DF = DOGFIGHT_BOUNDS;
    const DFN = DOGFIGHT_NAV_BOUNDS;
    const DFL = DOGFIGHT_LIGHT_BOUNDS;
    return {
      id: 'dogfight',
      bounds: box(DF.x0, DF.y0, DF.z0, DF.x1, DF.y1, DF.z1),
      navBounds: box(DFN.x0, DFN.y0, DFN.z0, DFN.x1, DFN.y1, DFN.z1),
      lightBounds: box(DFL.x0, DFL.y0, DFL.z0, DFL.x1, DFL.y1, DFL.z1),
      lightCell: DOGFIGHT_LIGHT_CELL,
      minimapExtent: 280,
      navHub: DOGFIGHT_HUB,
      nav: { mutual: true, levels: [...DOGFIGHT_LEVELS] },
      stages: DOGFIGHT_STAGES,
      author: authorDogfight,
      readyLabel: 'Launching combat air patrol',
      atmosphere: 'dawn',
    };
  },

  async airbase() {
    const {
      authorAirbase, AIRBASE_BOUNDS, AIRBASE_HUB, AIRBASE_LEVELS,
      AIRBASE_LIGHT_BOUNDS, AIRBASE_LIGHT_CELL, AIRBASE_NAV_BOUNDS, AIRBASE_STAGES,
    } = await importRetry(() => import('./airbase'));
    const AB = AIRBASE_BOUNDS;
    const ABN = AIRBASE_NAV_BOUNDS;
    const ABL = AIRBASE_LIGHT_BOUNDS;
    return {
      id: 'airbase',
      bounds: box(AB.x0, AB.y0, AB.z0, AB.x1, AB.y1, AB.z1),
      navBounds: box(ABN.x0, ABN.y0, ABN.z0, ABN.x1, ABN.y1, ABN.z1),
      lightBounds: box(ABL.x0, ABL.y0, ABL.z0, ABL.x1, ABL.y1, ABL.z1),
      lightCell: AIRBASE_LIGHT_CELL,
      minimapExtent: 168,
      navHub: AIRBASE_HUB,
      nav: { mutual: true, levels: [...AIRBASE_LEVELS] },
      stages: AIRBASE_STAGES,
      author: authorAirbase,
      readyLabel: 'Spoofing Northern IFF',
      atmosphere: 'dawn',
      wind: { dirX: 0.85, dirZ: -0.52, speed: 5.5, gust: 2.4, dryness: 0.45, wetness: 0.1 },
    };
  },

  async strait() {
    const {
      authorStrait, STRAIT_BOUNDS, STRAIT_HUB, STRAIT_LEVELS,
      STRAIT_LIGHT_BOUNDS, STRAIT_LIGHT_CELL, STRAIT_NAV_BOUNDS, STRAIT_STAGES,
    } = await importRetry(() => import('./strait'));
    const ST = STRAIT_BOUNDS;
    const STN = STRAIT_NAV_BOUNDS;
    const STL = STRAIT_LIGHT_BOUNDS;
    return {
      id: 'strait',
      bounds: box(ST.x0, ST.y0, ST.z0, ST.x1, ST.y1, ST.z1),
      navBounds: box(STN.x0, STN.y0, STN.z0, STN.x1, STN.y1, STN.z1),
      lightBounds: box(STL.x0, STL.y0, STL.z0, STL.x1, STL.y1, STL.z1),
      lightCell: STRAIT_LIGHT_CELL,
      minimapExtent: 640,
      navHub: STRAIT_HUB,
      nav: { mutual: true, levels: [...STRAIT_LEVELS] },
      stages: STRAIT_STAGES,
      author: authorStrait,
      readyLabel: 'Forming up on the Lancer',
      atmosphere: 'dawn',
    };
  },

  async halcyon() {
    const {
      authorHalcyon, HALCYON_BOUNDS, HALCYON_HUB, HALCYON_LEVELS,
      HALCYON_LIGHT_BOUNDS, HALCYON_LIGHT_CELL, HALCYON_NAV_BOUNDS, HALCYON_STAGES,
    } = await importRetry(() => import('./halcyon'));
    const HL = HALCYON_BOUNDS;
    const HLN = HALCYON_NAV_BOUNDS;
    const HLL = HALCYON_LIGHT_BOUNDS;
    return {
      id: 'halcyon',
      bounds: box(HL.x0, HL.y0, HL.z0, HL.x1, HL.y1, HL.z1),
      navBounds: box(HLN.x0, HLN.y0, HLN.z0, HLN.x1, HLN.y1, HLN.z1),
      lightBounds: box(HLL.x0, HLL.y0, HLL.z0, HLL.x1, HLL.y1, HLL.z1),
      lightCell: HALCYON_LIGHT_CELL,
      minimapExtent: 180,
      navHub: HALCYON_HUB,
      nav: { mutual: true, levels: [...HALCYON_LEVELS] },
      stages: HALCYON_STAGES,
      author: authorHalcyon,
      readyLabel: 'Arming Fortress Halcyon defenses',
      atmosphere: 'dawn',
    };
  },

  async endless_war() {
    const {
      authorEndlessWar, ENDLESS_WAR_ATMOSPHERE, ENDLESS_WAR_BOUNDS, ENDLESS_WAR_HUB, ENDLESS_WAR_LEVELS,
      ENDLESS_WAR_LIGHT_BOUNDS, ENDLESS_WAR_LIGHT_CELL, ENDLESS_WAR_NAV_BOUNDS, ENDLESS_WAR_STAGES,
    } = await importRetry(() => import('./endlessWar'));
    const EW = ENDLESS_WAR_BOUNDS;
    const EWN = ENDLESS_WAR_NAV_BOUNDS;
    const EWL = ENDLESS_WAR_LIGHT_BOUNDS;
    return {
      id: 'endless_war',
      bounds: box(EW.x0, EW.y0, EW.z0, EW.x1, EW.y1, EW.z1),
      navBounds: box(EWN.x0, EWN.y0, EWN.z0, EWN.x1, EWN.y1, EWN.z1),
      lightBounds: box(EWL.x0, EWL.y0, EWL.z0, EWL.x1, EWL.y1, EWL.z1),
      lightCell: ENDLESS_WAR_LIGHT_CELL,
      minimapExtent: 360,
      navHub: ENDLESS_WAR_HUB,
      nav: { mutual: true, levels: [...ENDLESS_WAR_LEVELS] },
      stages: ENDLESS_WAR_STAGES,
      author: authorEndlessWar,
      readyLabel: 'Opening the Endless War front',
      atmosphere: ENDLESS_WAR_ATMOSPHERE,
      wind: { dirX: 0.5, dirZ: 0.86, speed: 5.0, gust: 2.5, dryness: 0.72, wetness: 0.5 },
    };
  },

  async openmind() {
    const {
      authorOpenmind, OPENMIND_BOUNDS, OPENMIND_HUB, OPENMIND_LEVELS,
      OPENMIND_LIGHT_BOUNDS, OPENMIND_LIGHT_CELL, OPENMIND_STAGES,
    } = await importRetry(() => import('./openmind'));
    const OM = OPENMIND_BOUNDS;
    const OML = OPENMIND_LIGHT_BOUNDS;
    return {
      id: 'openmind',
      bounds: box(OM.x0, OM.y0, OM.z0, OM.x1, OM.y1, OM.z1),
      lightBounds: box(OML.x0, OML.y0, OML.z0, OML.x1, OML.y1, OML.z1),
      lightCell: OPENMIND_LIGHT_CELL,
      minimapExtent: 180,
      navHub: OPENMIND_HUB,
      nav: { mutual: true, levels: [...OPENMIND_LEVELS] },
      stages: OPENMIND_STAGES,
      author: authorOpenmind,
      readyLabel: 'Serving Form 7742-A on OpenMind HQ',
      atmosphere: 'dawn',
    };
  },

  async sump_rim() {
    const {
      authorSumpRim, SUMP_RIM_ATMOSPHERE, SUMP_RIM_BOUNDS, SUMP_RIM_HUB, SUMP_RIM_LEVELS,
      SUMP_RIM_LIGHT_BOUNDS, SUMP_RIM_LIGHT_CELL, SUMP_RIM_STAGES,
    } = await importRetry(() => import('./sumpRim'));
    return {
      id: 'sump_rim',
      bounds: span(SUMP_RIM_BOUNDS),
      lightBounds: span(SUMP_RIM_LIGHT_BOUNDS),
      lightCell: SUMP_RIM_LIGHT_CELL,
      minimapExtent: sumpHalfSquare(SUMP_RIM_BOUNDS),
      navHub: SUMP_RIM_HUB,
      nav: { mutual: true, levels: [...SUMP_RIM_LEVELS] },
      stages: SUMP_RIM_STAGES,
      author: authorSumpRim,
      readyLabel: 'Serving Form 7743-R on Tallow Rim',
      atmosphere: SUMP_RIM_ATMOSPHERE,
      wind: { dirX: -0.6, dirZ: -0.8, speed: 5.2, gust: 2.6, dryness: 0.55, wetness: 0.4 },
    };
  },

  async sump_works() {
    const {
      authorSumpWorks, SUMP_WORKS_ATMOSPHERE, SUMP_WORKS_BOUNDS, SUMP_WORKS_HUB, SUMP_WORKS_LEVELS,
      SUMP_WORKS_LIGHT_BOUNDS, SUMP_WORKS_LIGHT_CELL, SUMP_WORKS_STAGES,
    } = await importRetry(() => import('./sumpWorks'));
    return {
      id: 'sump_works',
      bounds: span(SUMP_WORKS_BOUNDS),
      lightBounds: span(SUMP_WORKS_LIGHT_BOUNDS),
      lightCell: SUMP_WORKS_LIGHT_CELL,
      minimapExtent: sumpHalfSquare(SUMP_WORKS_BOUNDS),
      navHub: SUMP_WORKS_HUB,
      nav: { mutual: true, levels: [...SUMP_WORKS_LEVELS] },
      stages: SUMP_WORKS_STAGES,
      author: authorSumpWorks,
      readyLabel: 'Cycling Tallow Rendering Works',
      atmosphere: SUMP_WORKS_ATMOSPHERE,
      wind: { dirX: -0.4, dirZ: -0.92, speed: 0.4, gust: 0.2, dryness: 0.5, wetness: 0.3 },
    };
  },

  async sump_deep() {
    const {
      authorSumpDeep, SUMP_DEEP_ATMOSPHERE, SUMP_DEEP_BOUNDS, SUMP_DEEP_HUB, SUMP_DEEP_LEVELS,
      SUMP_DEEP_LIGHT_BOUNDS, SUMP_DEEP_LIGHT_CELL, SUMP_DEEP_STAGES,
    } = await importRetry(() => import('./sumpDeep'));
    return {
      id: 'sump_deep',
      bounds: span(SUMP_DEEP_BOUNDS),
      lightBounds: span(SUMP_DEEP_LIGHT_BOUNDS),
      lightCell: SUMP_DEEP_LIGHT_CELL,
      minimapExtent: sumpHalfSquare(SUMP_DEEP_BOUNDS),
      navHub: SUMP_DEEP_HUB,
      nav: { mutual: true, levels: [...SUMP_DEEP_LEVELS] },
      stages: SUMP_DEEP_STAGES,
      author: authorSumpDeep,
      readyLabel: 'Pressurising the Deep Lines',
      atmosphere: SUMP_DEEP_ATMOSPHERE,
      wind: { dirX: 1, dirZ: 0, speed: 0.3, gust: 0.2, dryness: 0.9, wetness: 0.05 },
    };
  },

  async sump_kettle() {
    const {
      authorSumpKettle, SUMP_KETTLE_ATMOSPHERE, SUMP_KETTLE_BOUNDS, SUMP_KETTLE_HUB, SUMP_KETTLE_LEVELS,
      SUMP_KETTLE_LIGHT_BOUNDS, SUMP_KETTLE_LIGHT_CELL, SUMP_KETTLE_STAGES,
    } = await importRetry(() => import('./sumpKettle'));
    return {
      id: 'sump_kettle',
      bounds: span(SUMP_KETTLE_BOUNDS),
      lightBounds: span(SUMP_KETTLE_LIGHT_BOUNDS),
      lightCell: SUMP_KETTLE_LIGHT_CELL,
      minimapExtent: sumpHalfSquare(SUMP_KETTLE_BOUNDS),
      navHub: SUMP_KETTLE_HUB,
      // No mutual: chute spawns on the Terrace Ring drop down to the Kettle floor and never climb back up.
      nav: { levels: [...SUMP_KETTLE_LEVELS] },
      stages: SUMP_KETTLE_STAGES,
      author: authorSumpKettle,
      readyLabel: 'Opening the Kettle',
      atmosphere: SUMP_KETTLE_ATMOSPHERE,
      wind: { dirX: 0, dirZ: 1, speed: 0.4, gust: 0.2, dryness: 0.55, wetness: 0.25 },
    };
  },

  // ---------------------------------------------------------------------------------------------
  // ARBITRATION (PVP) maps. Their pads, spawns and objectives are in src/pvp/mapLayouts.ts; these rows are the ground.
  // ---------------------------------------------------------------------------------------------

  async sandglass() {
    const {
      authorSandglass, SANDGLASS_ATMOSPHERE, SANDGLASS_BOUNDS, SANDGLASS_HUB, SANDGLASS_LEVELS,
      SANDGLASS_LIGHT_BOUNDS, SANDGLASS_LIGHT_CELL, SANDGLASS_STAGES,
    } = await importRetry(() => import('./sandglass'));
    return {
      id: 'sandglass',
      bounds: span(SANDGLASS_BOUNDS),
      lightBounds: span(SANDGLASS_LIGHT_BOUNDS),
      lightCell: SANDGLASS_LIGHT_CELL,
      minimapExtent: halfSquare(SANDGLASS_BOUNDS),
      navHub: SANDGLASS_HUB,
      nav: { mutual: true, levels: [...SANDGLASS_LEVELS] },
      stages: SANDGLASS_STAGES,
      author: authorSandglass,
      readyLabel: 'Convening Docket 2',
      atmosphere: SANDGLASS_ATMOSPHERE,
    };
  },

  async abattoir() {
    const {
      authorAbattoir, ABATTOIR_ATMOSPHERE, ABATTOIR_BOUNDS, ABATTOIR_HUB, ABATTOIR_LEVELS,
      ABATTOIR_LIGHT_BOUNDS, ABATTOIR_LIGHT_CELL, ABATTOIR_STAGES,
    } = await importRetry(() => import('./abattoir'));
    return {
      id: 'abattoir',
      bounds: span(ABATTOIR_BOUNDS),
      lightBounds: span(ABATTOIR_LIGHT_BOUNDS),
      lightCell: ABATTOIR_LIGHT_CELL,
      minimapExtent: halfSquare(ABATTOIR_BOUNDS),
      navHub: ABATTOIR_HUB,
      nav: { mutual: true, levels: [...ABATTOIR_LEVELS] },
      stages: ABATTOIR_STAGES,
      author: authorAbattoir,
      readyLabel: 'Chilling the Abattoir',
      atmosphere: ABATTOIR_ATMOSPHERE,
    };
  },

  async spindle() {
    const {
      authorSpindle, SPINDLE_ATMOSPHERE, SPINDLE_BOUNDS, SPINDLE_HUB, SPINDLE_LEVELS,
      SPINDLE_LIGHT_BOUNDS, SPINDLE_LIGHT_CELL, SPINDLE_STAGES,
    } = await importRetry(() => import('./spindle'));
    return {
      id: 'spindle',
      bounds: span(SPINDLE_BOUNDS),
      lightBounds: span(SPINDLE_LIGHT_BOUNDS),
      lightCell: SPINDLE_LIGHT_CELL,
      minimapExtent: halfSquare(SPINDLE_BOUNDS),
      navHub: SPINDLE_HUB,
      nav: { mutual: true, levels: [...SPINDLE_LEVELS] },
      stages: SPINDLE_STAGES,
      author: authorSpindle,
      readyLabel: 'Spinning up the Spindle',
      atmosphere: SPINDLE_ATMOSPHERE,
    };
  },

  async skyline_pvp() {
    const {
      authorSkylinePvp, SKYLINE_PVP_ATMOSPHERE, SKYLINE_PVP_BOUNDS, SKYLINE_PVP_HUB, SKYLINE_PVP_LEVELS,
      SKYLINE_PVP_LIGHT_BOUNDS, SKYLINE_PVP_LIGHT_CELL, SKYLINE_PVP_STAGES,
    } = await importRetry(() => import('./skyline_pvp'));
    return {
      id: 'skyline_pvp',
      bounds: span(SKYLINE_PVP_BOUNDS),
      lightBounds: span(SKYLINE_PVP_LIGHT_BOUNDS),
      lightCell: SKYLINE_PVP_LIGHT_CELL,
      minimapExtent: halfSquare(SKYLINE_PVP_BOUNDS),
      navHub: SKYLINE_PVP_HUB,
      nav: { mutual: true, levels: [...SKYLINE_PVP_LEVELS] },
      stages: SKYLINE_PVP_STAGES,
      author: authorSkylinePvp,
      readyLabel: 'Lighting the Tithe Towers',
      atmosphere: SKYLINE_PVP_ATMOSPHERE,
    };
  },

  async faultline() {
    const {
      authorFaultline, FAULTLINE_ATMOSPHERE, FAULTLINE_BOUNDS, FAULTLINE_HUB, FAULTLINE_LEVELS,
      FAULTLINE_LIGHT_BOUNDS, FAULTLINE_LIGHT_CELL, FAULTLINE_NAV_BOUNDS, FAULTLINE_STAGES,
    } = await importRetry(() => import('./faultline'));
    return {
      id: 'faultline',
      bounds: span(FAULTLINE_BOUNDS),
      navBounds: span(FAULTLINE_NAV_BOUNDS),
      lightBounds: span(FAULTLINE_LIGHT_BOUNDS),
      lightCell: FAULTLINE_LIGHT_CELL,
      minimapExtent: halfSquare(FAULTLINE_BOUNDS),
      navHub: FAULTLINE_HUB,
      nav: { mutual: true, levels: [...FAULTLINE_LEVELS] },
      stages: FAULTLINE_STAGES,
      author: authorFaultline,
      readyLabel: 'Surveying the Faultline',
      atmosphere: FAULTLINE_ATMOSPHERE,
    };
  },

  async frontline() {
    const {
      authorFrontline, FRONTLINE_ATMOSPHERE, FRONTLINE_BOUNDS, FRONTLINE_HUB, FRONTLINE_LEVELS,
      FRONTLINE_LIGHT_BOUNDS, FRONTLINE_LIGHT_CELL, FRONTLINE_NAV_BOUNDS, FRONTLINE_STAGES,
    } = await importRetry(() => import('./frontline'));
    return {
      id: 'frontline',
      bounds: span(FRONTLINE_BOUNDS),
      navBounds: span(FRONTLINE_NAV_BOUNDS),
      lightBounds: span(FRONTLINE_LIGHT_BOUNDS),
      lightCell: FRONTLINE_LIGHT_CELL,
      minimapExtent: halfSquare(FRONTLINE_BOUNDS),
      navHub: FRONTLINE_HUB,
      nav: { mutual: true, levels: [...FRONTLINE_LEVELS] },
      stages: FRONTLINE_STAGES,
      author: authorFrontline,
      readyLabel: 'Opening the Frontline',
      atmosphere: FRONTLINE_ATMOSPHERE,
    };
  },

  async proving_ground() {
    const {
      authorProvingGround, PROVING_ATMOSPHERE, PROVING_BOUNDS, PROVING_FOG_DENSITY, PROVING_HUB,
      PROVING_LIGHT_BOUNDS, PROVING_LIGHT_CELL, PROVING_MINIMAP_EXTENT, PROVING_NAV_BOUNDS,
      PROVING_NAV_CELL, PROVING_STAGES,
    } = await importRetry(() => import('./proving'));
    return {
      id: 'proving_ground',
      bounds: PROVING_BOUNDS,
      navBounds: PROVING_NAV_BOUNDS,
      lightBounds: PROVING_LIGHT_BOUNDS,
      lightCell: PROVING_LIGHT_CELL,
      minimapExtent: PROVING_MINIMAP_EXTENT,
      navHub: PROVING_HUB,
      nav: { mutual: true, cell: PROVING_NAV_CELL },
      stages: PROVING_STAGES,
      author: authorProvingGround,
      readyLabel: 'Opening The Sandbox',
      atmosphere: PROVING_ATMOSPHERE,
      fogDensity: PROVING_FOG_DENSITY,
    };
  },
};

/** Loads a single map definition dynamically. */
export async function loadMap(id: MapId = ACTIVE.map): Promise<MapDef> {
  return MAP_LOADERS[id]();
}

/** The map of the page's contract, or whatever `?map=` names. contracts/select.ts has the rules. */
export function selectMap(): Promise<MapDef> {
  return loadMap(ACTIVE.map);
}
