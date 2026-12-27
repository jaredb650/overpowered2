/**
 * Marks, zones, doors, routes, and cutscenes for Mission 5 ("Desert Raid" — Surplus).
 *
 * Every coordinate derives directly from `src/world/map/desert/plan.ts` so map builders,
 * convoy splines, setpieces, and all 8 mission beats share one spatial contract.
 */
import {
  APPROACH_POSTS,
  CARGO_PLANE,
  DESERT_Z,
  HIGH_TERRACES,
  MAIN_GATE,
  NEEDLE_ARCH,
  PUMP_YARD,
  SALT_CAVE,
  WALL_TOWERS,
} from '../../world/map/desert/plan';
import { groundY } from '../../world/map/desert/land';
import { ROPES } from '../desert/perches';
import { ROOF_GUN, STREET_GUN } from '../desert/warrenGuns';
import type { Cutscene, DoorDef, Mark, Zone } from '../types';

/** A point this far above the sand. */
const over = (x: number, up: number, z: number): [number, number, number] => [x, groundY(x, z) + up, z];

export const MARKS: Readonly<Record<string, Mark>> = {
  // ---- 8 Section Checkpoints ----
  approachStart: { at: over(0, 0.05, DESERT_Z.approachStart), yaw: 0 },
  wallGate: { at: [0, 0, DESERT_Z.convoyLoop], yaw: 0 },
  warrenStart: { at: [0, 0, DESERT_Z.warrenSouth + 2], yaw: 0 },
  pumpEntry: { at: [0, 0, DESERT_Z.pumpSouth + 2], yaw: 0 },
  terracesStart: {
    at: [HIGH_TERRACES.sewerExitTop[0], HIGH_TERRACES.sewerExitTop[1], HIGH_TERRACES.sewerExitTop[2]],
    yaw: 0,
  },
  caveStart: {
    at: [SALT_CAVE.southMouth[0], SALT_CAVE.southMouth[1], SALT_CAVE.southMouth[2]],
    yaw: 0,
  },
  planeEntry: { at: [0, 0, DESERT_Z.planeForecourt], yaw: 0 },
  exfilPickup: {
    at: [CARGO_PLANE.forecourtExfilPos[0], CARGO_PLANE.forecourtExfilPos[1], CARGO_PLANE.forecourtExfilPos[2]],
    // Facing the breach the trucks come in by.
    yaw: -1.35,
  },

  // ---- Objectives, Landmarks & Optional Minigun ----
  needleArch: { at: over(NEEDLE_ARCH.x, 18.5, NEEDLE_ARCH.z), yaw: 0 },
  mainGateObj: { at: [MAIN_GATE.x, 3.2, MAIN_GATE.z], yaw: 0 },
  warrenMinigun: { at: [ROOF_GUN.pos[0], ROOF_GUN.pos[1] + 1.4, ROOF_GUN.pos[2]], yaw: ROOF_GUN.yaw },
  streetGun: { at: [STREET_GUN.pos[0], 1.6, STREET_GUN.pos[2]], yaw: STREET_GUN.yaw },
  waterTowerObj: { at: [PUMP_YARD.towerBase[0], 4, PUMP_YARD.towerBase[2]], yaw: 0 },
  sewerGrate: { at: [PUMP_YARD.sewerDropPos[0], PUMP_YARD.sewerDropPos[1], PUMP_YARD.sewerDropPos[2]], yaw: 0 },
  sewerExit: { at: [PUMP_YARD.sewerExitTop[0], PUMP_YARD.sewerExitTop[1], PUMP_YARD.sewerExitTop[2]], yaw: 0 },
  caveMouthObj: {
    at: [HIGH_TERRACES.caveEntrancePos[0], 2.5, HIGH_TERRACES.caveEntrancePos[2]],
    yaw: 0,
  },
  quistTail: { at: [CARGO_PLANE.quistCornerPos[0], CARGO_PLANE.quistCornerPos[1], CARGO_PLANE.quistCornerPos[2]], yaw: Math.PI },

  // ---- Section 1: Approach 4 Manned Lookout Posts ----
  lookoutPost1: { at: [APPROACH_POSTS[0]!.x, 0, APPROACH_POSTS[0]!.z], yaw: APPROACH_POSTS[0]!.yaw },
  lookoutPost2: { at: [APPROACH_POSTS[1]!.x, 0, APPROACH_POSTS[1]!.z], yaw: APPROACH_POSTS[1]!.yaw },
  lookoutPost3: { at: [APPROACH_POSTS[2]!.x, 0, APPROACH_POSTS[2]!.z], yaw: APPROACH_POSTS[2]!.yaw },
  lookoutPost4: { at: [APPROACH_POSTS[3]!.x, 0, APPROACH_POSTS[3]!.z], yaw: APPROACH_POSTS[3]!.yaw },

  // ---- Section 2: Elevated Wall Battlements (y = 3.6) & Watchtowers ----
  wallWestTop: { at: [-34, 3.6, DESERT_Z.wallWalkway], yaw: Math.PI },
  wallCenterTop: { at: [0, 3.6, DESERT_Z.wallWalkway], yaw: Math.PI },
  wallEastTop: { at: [34, 3.6, DESERT_Z.wallWalkway], yaw: Math.PI },
  wallTowersWest: { at: [WALL_TOWERS[1]!.x, 3.6, WALL_TOWERS[1]!.z - 1.5], yaw: Math.PI },
  wallTowersEast: { at: [WALL_TOWERS[4]!.x, 3.6, WALL_TOWERS[4]!.z - 1.5], yaw: Math.PI },

  // Everybody on foot arrives where the player cannot see him do it, from wherever the player is when he is ordered
  // (tools/scripts/desert-hidden.mjs finds the spots, desert-play.mjs checks them).

  // ---- Section 3: Warren ----
  warrenSouthPost: { at: [-22.5, 0, 39.5], yaw: Math.PI, or: [[-25, 0, 30], [-37, 0, 38], [-34, 0, 20]] },
  warrenWestRoof: { at: [-22, 3.6, 11.5], yaw: Math.PI },
  warrenEastAlley: { at: [21.5, 0, 22.5], yaw: Math.PI, or: [[24, 0, 39.5], [39.5, 0, 30.5], [28, 0, 17]] },
  warrenGunCrew: { at: [18.6, 0, 21.8], yaw: Math.PI },
  warrenBountyWest: { at: [-34, 0, 2], yaw: Math.PI * 0.75, or: [[-50, 0, -4], [-54, 0, 15], [-36, 0, -4]] },
  warrenBountyEast: { at: [28.5, 0, -9.5], yaw: -Math.PI * 0.75, or: [[29, 0, 0], [40, 0, 14.5], [52, 0, -8]] },
  warrenBountyNorth: { at: [-3.5, 0, -10.5], yaw: Math.PI, or: [[-24, 0, -11], [18.5, 0, -12.5], [-34, 0, -20]] },
  // The water carrier's truck: in from the east side, through the wall of the shack at (22, 4), and out into the avenue.
  warrenTruck0: { at: [55, 0, 1.5], yaw: Math.PI / 2 },
  warrenTruck1: { at: [36, 0, 3.6] },
  warrenTruck2: { at: [20, 0, 4] },
  warrenTruck3: { at: [7, 0, 5] },
  warrenTruck4: { at: [1, 0, 8.5] },

  // ---- Section 4: Pump Yard & Storm Sewer ----
  pumpWest: { at: [-28, 0, -33], yaw: Math.PI, or: [[-44, 0, -27], [-44, 0, -51], [-41, 0, -15]] },
  pumpEast: { at: [25.5, 0, -43], yaw: Math.PI, or: [[39.5, 0, -44], [40, 0, -22], [27.5, 0, -48.5]] },
  // Under the tank, where it will land.
  pumpTowerGuard: { at: [0, 0, -50], yaw: Math.PI },
  sewerSump: { at: [1.6, PUMP_YARD.sewerFloorY, -35.4], yaw: Math.PI },
  sewerGallery: { at: [-4, PUMP_YARD.sewerFloorY, -54], yaw: Math.PI },
  sewerExitGuard: { at: [0, PUMP_YARD.sewerFloorY, -72], yaw: Math.PI },

  // ---- Section 5: High Terraces (y = 0 / 3.6 / 7.2) ----
  perchWest: { at: [HIGH_TERRACES.towers[0]![0], 3.6, HIGH_TERRACES.towers[0]![2]], yaw: Math.PI },
  perchEast: { at: [HIGH_TERRACES.towers[1]![0], 3.6, HIGH_TERRACES.towers[1]![2]], yaw: Math.PI },
  perchNorthWest: { at: [HIGH_TERRACES.towers[4]![0], 7.2, HIGH_TERRACES.towers[4]![2]], yaw: Math.PI },
  perchNorthEast: { at: [HIGH_TERRACES.towers[5]![0], 7.2, HIGH_TERRACES.towers[5]![2]], yaw: Math.PI },
  terraceCourtyard: { at: [-21, 0, -100.2], yaw: Math.PI, or: [[-32, 0, -99.5], [21.5, 0, -100.2]] },
  terraceCourtEast: { at: [33.5, 0, -95.5], yaw: Math.PI, or: [[-34, 0, -92.5], [24, 0, -98.4]] },
  terraceTentsMid: { at: [31, HIGH_TERRACES.tier2Y, -120], yaw: Math.PI, or: [[-34, HIGH_TERRACES.tier2Y, -124], [34, HIGH_TERRACES.tier2Y, -132]] },
  terraceCliff: { at: [ROPES[0]!.from[0], ROPES[0]!.from[1], ROPES[0]!.from[2]], yaw: Math.PI / 2 },
  terraceUpperGuard: { at: [24.5, HIGH_TERRACES.tier3Y, -143], yaw: Math.PI, or: [[-23.5, HIGH_TERRACES.tier3Y, -144], [34, HIGH_TERRACES.tier2Y, -133]] },

  // ---- Section 6: Salt Cave (floor y = -2.5) ----
  caveMouthWest: { at: [-10.2, SALT_CAVE.floorY, -160.6], yaw: Math.PI, or: [[-10.2, SALT_CAVE.floorY, -169.5], [-10, SALT_CAVE.floorY, -179]] },
  caveMouthEast: { at: [10.2, SALT_CAVE.floorY, -160.6], yaw: Math.PI, or: [[10.2, SALT_CAVE.floorY, -169.5], [10, SALT_CAVE.floorY, -179.5]] },
  caveChamberMain: { at: [-10.8, SALT_CAVE.floorY, -180], yaw: Math.PI, or: [[8.5, SALT_CAVE.floorY, -192], [-9.6, SALT_CAVE.floorY, -191.5], [0, 0, -204.5]] },
  caveChamberEast: { at: [9.4, SALT_CAVE.floorY, -191.5], yaw: Math.PI, or: [[-9.6, SALT_CAVE.floorY, -191.5], [2, 0, -204.5]] },
  caveExitAmbush: { at: [8.5, SALT_CAVE.floorY, -189.5], yaw: Math.PI, or: [[-10.8, SALT_CAVE.floorY, -193], [-10.8, SALT_CAVE.floorY, -181], [2, 0, -204], [-9.5, SALT_CAVE.floorY, -158.5]] },

  // ---- Section 7: Crashed Cargo Plane (Plane Canyon z = -208 -> -266) ----
  planeForecourtGuard: { at: [-8.5, 0, -224], yaw: Math.PI, or: [[-8.5, 0, -238], [-8.5, 0, -256]] },
  planeForecourtEast: { at: [8.5, 0, -224], yaw: Math.PI, or: [[8.5, 0, -240], [8.5, 0, -256]] },
  planeBay1: { at: [CARGO_PLANE.centerX, CARGO_PLANE.floorY, CARGO_PLANE.rampZ - 8], yaw: Math.PI },
  planeBay2: { at: [CARGO_PLANE.centerX, CARGO_PLANE.floorY, CARGO_PLANE.door1Z - 7], yaw: Math.PI },
  planeTailGuard: { at: [CARGO_PLANE.centerX, CARGO_PLANE.floorY, CARGO_PLANE.door2Z - 4], yaw: Math.PI },

  // ---- Section 8: Exfil Escort Stragglers ----
  exfilStragglers: { at: [12, 0, DESERT_Z.planeForecourt - 4], yaw: -Math.PI * 0.65 },

  // ---- Ammo & Medkit Drops ----
  warrenDropAmmo: { at: [-5.6, 0, 42], yaw: 0 },
  warrenDropHealth: { at: [-9, 0, 26], yaw: 0 },
  warrenRoofAmmo: { at: [-15.2, 3.6, 23], yaw: 0 },
  warrenNorthHealth: { at: [5, 0, -7], yaw: 0 },
  pumpDropAmmo: { at: [-10, 0, -20], yaw: 0 },
  pumpDropHealth: { at: [12, 0, -22], yaw: 0 },
  sewerDropHealth: { at: [-5.6, PUMP_YARD.sewerFloorY, -49.5], yaw: 0 },
  sewerDropAmmo: { at: [-2, PUMP_YARD.sewerFloorY, -62], yaw: 0 },
  terracesDropAmmo: { at: [-10, 0, -86], yaw: 0 },
  terracesDropHealth: { at: [10, 0, -88], yaw: 0 },
  terracesUpperAmmo: { at: [-8, HIGH_TERRACES.tier2Y, -122], yaw: 0 },
  caveDropAmmo: { at: [-6, 0, -150], yaw: 0 },
  caveDropHealth: { at: [4.6, 0, -147], yaw: 0 },
  caveMidHealth: { at: [-7.5, SALT_CAVE.floorY, -171.5], yaw: 0 },
  caveMidAmmo: { at: [7.6, SALT_CAVE.floorY, -170.5], yaw: 0 },
  planeDropAmmo: { at: [-8, 0, DESERT_Z.planeForecourt + 2], yaw: 0 },
  planeDropHealth: { at: [8, 0, DESERT_Z.planeForecourt + 2], yaw: 0 },
  planeBayAmmo: { at: [2.2, CARGO_PLANE.floorY, -231], yaw: 0 },
  planeBayHealth: { at: [-2.2, CARGO_PLANE.floorY, -245.5], yaw: 0 },

  // ---- Hidden Easter Egg Weapon Caches (no HUD beacons — reward off-path exploration) ----
  // 1. Piledriver .50 BMG: secluded far-east corner of the outer wall battlement walkway past East Side Gate (stairs at x = 70)
  secretPiledriver: { at: [72.5, 3.6, 58.8], yaw: Math.PI },
  // 2. Billhook (Flechette + Reflex): tucked inside far-west Warren shack (warren.shack.5)
  secretBillhook: { at: [-44, 0, 2], yaw: 0 },
  // 3. Flail MG42 Spec (Heavy Barrel, AP, Stock, EOTech Holo, Laser, 200rd Box, Lightened Bolt): behind NW Pump Yard water cistern
  secretFlail: { at: [-44, 0, -51], yaw: Math.PI * 0.5 },
  // 4. RGL Grenade Launcher: hidden behind Watchtower 0 in the shadowed SW canyon alcove right after emerging from the storm sewer
  secretRgl: { at: [-35, 0, -96], yaw: 0 },
};

export const ZONES: Readonly<Record<string, Zone>> = {
  warrenMid: { min: [-68, -2, DESERT_Z.warrenNorth + 12], max: [68, 14, DESERT_Z.warrenMid + 4] },
  pumpApproach: { min: [-58, -2, DESERT_Z.pumpSouth - 6], max: [58, 16, DESERT_Z.warrenNorth + 12] },
  pumpTrigger: { min: [-48, -2, DESERT_Z.pumpNorthGate + 4], max: [48, 16, DESERT_Z.sewerDrop] },
  sewer: {
    min: [-24, PUMP_YARD.sewerFloorY - 2.5, DESERT_Z.sewerExit - 3],
    max: [20, PUMP_YARD.sewerFloorY + 4.2, DESERT_Z.sewerDrop + 6],
  },
  /** The sewer's last stretch: near enough the ladder for the towers up top to be manned before he puts his head out. */
  sewerNorth: { min: [-6, PUMP_YARD.sewerFloorY - 1, DESERT_Z.sewerExit - 6], max: [14, PUMP_YARD.sewerFloorY + 3.6, -63] },
  terracesEntry: { min: [-36, -1.0, DESERT_Z.terracesSouth - 14], max: [36, 14, DESERT_Z.sewerExit + 2] },
  terraceMidZone: { min: [-54, -2, DESERT_Z.terracesNorth + 14], max: [54, 18, DESERT_Z.terracesMid + 8] },
  caveEntry: { min: [-26, -5, DESERT_Z.caveSouth - 8], max: [26, 14, DESERT_Z.terracesNorth] },
  caveMidZone: { min: [-30, SALT_CAVE.floorY - 2, DESERT_Z.caveNorth + 14], max: [30, 8, DESERT_Z.caveMid + 8] },
  /** The cave's last third, with the daylight in sight and the plane not. */
  caveNorthZone: { min: [-13, SALT_CAVE.floorY - 1, DESERT_Z.caveNorth + 1], max: [13, 6, -181] },
  planeForecourtZone: { min: [-36, -2, DESERT_Z.planeRamp - 2], max: [36, 14, DESERT_Z.caveNorth + 2] },
  planeMid: {
    min: [-CARGO_PLANE.hullHalfW - 1.5, CARGO_PLANE.floorY - 1, CARGO_PLANE.door2Z + 0.5],
    max: [CARGO_PLANE.hullHalfW + 1.5, CARGO_PLANE.floorY + CARGO_PLANE.hullHeight + 1, CARGO_PLANE.door1Z - 0.5],
  },
};

/** Solid sliding blast bulkheads inside the crashed Cargo Plane hull. */
export const DOORS: Readonly<Record<string, DoorDef>> = {
  'plane.door1': {
    at: [CARGO_PLANE.centerX, CARGO_PLANE.floorY, CARGO_PLANE.door1Z],
    yaw: 0,
    width: CARGO_PLANE.hullHalfW * 2 - 0.4,
    height: CARGO_PLANE.hullHeight - 0.6,
    kind: 'split',
    seconds: 0.7,
    start: 1,
    look: 'steelDark',
  },
  'plane.door2': {
    at: [CARGO_PLANE.centerX, CARGO_PLANE.floorY, CARGO_PLANE.door2Z],
    yaw: 0,
    width: CARGO_PLANE.hullHalfW * 2 - 0.4,
    height: CARGO_PLANE.hullHeight - 0.6,
    kind: 'split',
    seconds: 0.7,
    start: 1,
    look: 'steelDark',
  },
};

export const ROUTES: Readonly<Record<string, readonly string[]>> = {
  warrenTruck: ['warrenTruck1', 'warrenTruck2', 'warrenTruck3', 'warrenTruck4'],
};

/**
 * The column coming up to its start line, the road through the Needle's Eye with Surplus at the end of it, and the man at the far end.
 * It is as long as most of TIAMAT's first line. Cameras stand on the sand they are over, and none goes under the arch.
 */
export const CUTSCENES: Readonly<Record<string, Cutscene>> = {
  opening: {
    shots: [
      {
        from: over(-7.5, 1.5, 397),
        to: over(-10, 2.2, 391),
        lookFrom: over(1, 1.6, 424),
        lookTo: over(0, 2, 402),
        seconds: 3.6,
        fov: 52,
        fadeIn: 0.7,
        caption: 'SURPLUS // DAWN RAID',
      },
      {
        from: over(30, 14, 412),
        to: over(16, 21, 372),
        lookFrom: over(NEEDLE_ARCH.x, 6, DESERT_Z.needle),
        lookTo: [0, 5, DESERT_Z.wallLine],
        seconds: 3.6,
        fov: 50,
        caption: 'THE NEEDLE\'S EYE // ONE ROAD IN',
      },
      {
        from: over(36, 19, 134),
        to: over(18, 15, 112),
        lookFrom: [0, 9, DESERT_Z.planeRamp],
        lookTo: [0, 5, DESERT_Z.warrenMid],
        seconds: 3.4,
        fov: 50,
        fadeOut: 0.35,
        caption: 'TARGET: HADREK QUIST — THE SALT KING',
      },
    ],
  },
};
