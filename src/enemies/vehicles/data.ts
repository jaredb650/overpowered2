/**
 * Every number the enemy vehicles are tuned by, in metres, seconds and hit points. Models follow airframe.ts: nose along +Z, up +Y,
 * so the left side is +X. docs/notes/vehicles.md has why each is what it is.
 */
import type { VehicleKind } from '../../campaign/types';
import type { SurfaceKind } from '../../core/contracts';
import type { EnemyId } from '../../core/gameplay';

export type Point = readonly [number, number, number];

export type PartId = 'engine' | 'cab' | 'bed' | 'hull' | 'trackLeft' | 'trackRight' | 'turret' | 'cockpit' | 'body' | 'tail' | 'rotor';

export interface PartDef {
  id: PartId;
  /** Middle of the box, in model space. */
  at: Point;
  half: Point;
  /** Multiplies whatever lands here. */
  scale: number;
  /** Hit points of its own. It breaks at 0, and hits go on counting against the whole vehicle. 0 means it cannot break. */
  pool: number;
  /** Turns with the turret. */
  turns?: boolean;
}

export interface DriveDef {
  /** m/s. */
  top: number;
  accel: number;
  brake: number;
  /** Metres between axles: how tight it can turn at speed. 0 steers on its tracks. */
  wheelbase: number;
  /** Largest wheel angle, or radians per second for tracks. */
  steer: number;
  /** How fast the wheels follow the driver. */
  steerRate: number;
  /** Metres ahead on the route it looks. */
  lookahead: number;
  /** Radians of pitch and roll per m/s². This, and the spring, is the weight. */
  dive: number;
  lean: number;
  /** Spring rate and damping on the chassis, as per second. A heavy thing is slow and barely bounces. */
  spring: number;
  damping: number;
}

export interface MountDef {
  /** Damage of one round. */
  damage: number;
  /** Rounds per second. */
  rate: number;
  /** Rounds in a burst, and seconds between bursts. */
  burst: readonly [number, number];
  rest: readonly [number, number];
  /** Radians of scatter when a burst opens and when it has settled. */
  spreadOpen: number;
  spreadSettled: number;
  /** Rounds it takes to settle. */
  settle: number;
  range: number;
  /** Radians per second the gun swings. */
  slew: number;
  /** Seconds of watching before the first round, so the barrel coming round is the warning. */
  acquire: number;
}

export interface CannonDef {
  damage: number;
  radius: number;
  speed: number;
  /** Seconds it holds still on the mark with the laser up. The player's chance to move. */
  lay: number;
  reload: number;
  range: number;
  /** Radians per second the turret turns, and the gun lifts. */
  traverse: number;
  elevate: number;
  /** Share of the player's motion it leads by. */
  lead: number;
}

export interface WreckDef {
  /** Height of a fallen fuselage's centre above the surface. Other hulls pivot at their wheels. */
  belly?: number;
  /** The blast when it goes. Player caught in it takes the barrel's rules. */
  blastRadius: number;
  blastDamage: number;
  blastScale: number;
  /** Seconds it stays alight, and the reach of the flames past its sides. */
  burnSeconds: number;
  burnReach: number;
  /** Seconds after the blast at which it cooks off again. */
  cookOffs: readonly number[];
  /** Metres per second it leaves the ground. */
  hop: number;
}

export type WeakId = 'roof' | 'ring' | 'vents' | 'pilot' | 'tailRotor';

/**
 * A weak point: where a round lands, not a collider of its own. Either a box the landing point falls in (model space, or
 * turret space when `about` is set) or a whole part. A hit there takes at least a share of the vehicle's full health.
 */
export interface WeakZone {
  id: WeakId;
  at?: Point;
  half?: Point;
  part?: PartId;
  /** The turret's pivot (`TURRET_RING` in models.ts): the box turns with the turret about it. */
  about?: Point;
  /** Least share of full health one hit takes: a shaped charge's direct hit (rocket, shell), and an anti-armour round (Sabot, AUGER). */
  charge: number;
  sabot: number;
}

export interface VehicleDef {
  kind: VehicleKind;
  name: string;
  /** True: bullets stop here, and only blasts and shells count. */
  armoured: boolean;
  health: number;
  score: number;
  /** Half its width and length on the ground, and the height of the roof, for anything that has to walk round it. */
  halfWidth: number;
  halfLength: number;
  roof: number;
  surface: SurfaceKind;
  parts: readonly PartDef[];
  wreck: WreckDef;
  /** Hits from a moving one: damage at top speed, and the throw in m/s. */
  ram: { damage: number; throw: number };
  /** Men it brings along when an order names none. They are extras: they hold nothing up. */
  crew: readonly EnemyId[];
  /** Weak points, first match wins. */
  weak?: readonly WeakZone[];
}

export interface GroundDef extends VehicleDef {
  drive: DriveDef;
  /** Where men leave it, in model space. Past the tail they go off the back, and anywhere else out of the nearer side. */
  exits: readonly Point[];
  /** Where the mounted gunner's feet go, relative to the gun's pivot. */
  rider?: Point;
  mount: MountDef;
  cannon?: CannonDef;
}

export const HUMVEE: GroundDef = {
  kind: 'humvee', name: 'SCOUT CAR', armoured: false, health: 520, score: 400,
  halfWidth: 1.15, halfLength: 2.55, roof: 2, surface: 'metal',
  parts: [
    { id: 'engine', at: [0, 1.05, 1.65], half: [1.05, 0.45, 0.85], scale: 1.5, pool: 0 },
    { id: 'cab', at: [0, 1.4, 0.15], half: [1.1, 0.6, 0.72], scale: 0.7, pool: 0 },
    { id: 'bed', at: [0, 1.15, -1.5], half: [1.15, 0.52, 1.02], scale: 0.7, pool: 0 },
  ],
  wreck: { blastRadius: 6.5, blastDamage: 110, blastScale: 1.3, burnSeconds: 22, burnReach: 1.3, cookOffs: [2.4], hop: 5.5 },
  ram: { damage: 35, throw: 9 },
  crew: [],
  drive: {
    top: 13, accel: 3.6, brake: 6.5, wheelbase: 3, steer: 0.55, steerRate: 5, lookahead: 7,
    dive: 0.011, lean: 0.017, spring: 34, damping: 7.5,
  },
  exits: [[1.7, 0, 0.5], [-1.7, 0, 0.5], [1.7, 0, -0.9], [-1.7, 0, -0.9]],
  rider: [0, -1.34, -0.42],
  mount: {
    damage: 6, rate: 8, burst: [6, 11], rest: [1.3, 2.4], spreadOpen: 0.05, spreadSettled: 0.017, settle: 6, range: 75, slew: 1.8, acquire: 0.9,
  },
};

export const TRUCK: GroundDef = {
  kind: 'truck', name: 'TROOP TRUCK', armoured: false, health: 680, score: 500,
  halfWidth: 1.32, halfLength: 4.05, roof: 3.3, surface: 'metal',
  parts: [
    { id: 'engine', at: [0, 1.35, 3.25], half: [1.05, 0.6, 0.8], scale: 1.5, pool: 0 },
    { id: 'cab', at: [0, 1.75, 1.8], half: [1.25, 0.95, 0.7], scale: 0.7, pool: 0 },
    { id: 'bed', at: [0, 1.95, -1.5], half: [1.32, 1.3, 2.55], scale: 0.55, pool: 0 },
  ],
  wreck: { blastRadius: 7.5, blastDamage: 120, blastScale: 1.5, burnSeconds: 28, burnReach: 1.5, cookOffs: [2, 4.5], hop: 4 },
  ram: { damage: 50, throw: 11 },
  crew: [],
  drive: {
    top: 11, accel: 2.4, brake: 4.6, wheelbase: 4.6, steer: 0.5, steerRate: 3.6, lookahead: 9,
    dive: 0.016, lean: 0.022, spring: 22, damping: 5,
  },
  exits: [[0.7, 1.15, -4.2], [-0.7, 1.15, -4.2], [0, 1.15, -4.3], [1.7, 0, 1.8], [-1.7, 0, 1.8]],
  rider: [0, -1.34, -0.42],
  mount: {
    damage: 6, rate: 8, burst: [7, 12], rest: [1.2, 2.2], spreadOpen: 0.055, spreadSettled: 0.02, settle: 7, range: 75, slew: 1.5, acquire: 1,
  },
};

export const TANK: GroundDef = {
  kind: 'tank', name: 'MAIN BATTLE TANK', armoured: true, health: 1000, score: 1500,
  halfWidth: 1.85, halfLength: 4.1, roof: 3.05, surface: 'armor',
  parts: [
    { id: 'hull', at: [0, 1.3, 0.8], half: [1.2, 0.68, 3.1], scale: 1, pool: 0 },
    { id: 'engine', at: [0, 1.32, -3.05], half: [1.2, 0.64, 0.95], scale: 1.7, pool: 420 },
    { id: 'trackLeft', at: [1.56, 0.78, 0], half: [0.34, 0.74, 4.05], scale: 0.8, pool: 190 },
    { id: 'trackRight', at: [-1.56, 0.78, 0], half: [0.34, 0.74, 4.05], scale: 0.8, pool: 190 },
    { id: 'turret', at: [0, 2.45, -0.15], half: [1.32, 0.56, 2.05], scale: 1, pool: 460, turns: true },
  ],
  // The roof hatch is almost never hit, and one rocket in it ends the tank. The ring is the thin band under the turret's
  // overhang, and any hit there locks the main gun. The vents are the engine deck. Rockets: 1, 2, 2. Sabot: 2, 4, 8.
  weak: [
    { id: 'roof', at: [0, 3.0, -0.35], half: [0.5, 0.08, 0.55], about: [0, 1.98, -0.15], charge: 1, sabot: 0.5 },
    { id: 'ring', at: [0, 1.95, -0.15], half: [1.45, 0.09, 2.15], charge: 0.5, sabot: 0.25 },
    { id: 'vents', part: 'engine', charge: 0.5, sabot: 0.125 },
  ],
  wreck: { blastRadius: 9, blastDamage: 140, blastScale: 2.1, burnSeconds: 45, burnReach: 1.8, cookOffs: [1.4, 2.6, 4.2, 7], hop: 1.2 },
  ram: { damage: 80, throw: 13 },
  crew: ['trooper', 'trooper', 'trooper'],
  drive: {
    top: 7.5, accel: 1.5, brake: 3.2, wheelbase: 0, steer: 0.62, steerRate: 2.2, lookahead: 8,
    dive: 0.016, lean: 0.006, spring: 15, damping: 4.4,
  },
  exits: [[0.7, 3, -0.6], [-0.7, 3, -0.6], [0, 3, -1.4]],
  mount: {
    damage: 7, rate: 9, burst: [8, 13], rest: [1.6, 3], spreadOpen: 0.05, spreadSettled: 0.02, settle: 8, range: 60, slew: 1.1, acquire: 0.8,
  },
  cannon: { damage: 60, radius: 6, speed: 95, lay: 1.15, reload: 5.2, range: 130, traverse: 0.62, elevate: 0.5, lead: 0.55 },
};

export interface ChopperDef extends VehicleDef {
  /** The plan handed to the Autopilot. */
  pilot: {
    standoff: number; altitude: number; clearance: number; cruise: number; dash: number; response: number; climb: number;
    turn: number; lean: number; maxRoll: number; maxPitch: number; reverse: readonly [number, number]; limit: number;
  };
  /** Stays this far under a friendly aircraft, because a gunner's seat cannot look up. */
  underFriendly: number;
  /** Seconds it presses the attack and seconds it swings wide to come in again. */
  press: readonly [number, number];
  breakOff: readonly [number, number];
  /** Metres either side of the player the first round lands, walking in at this speed. */
  walkFrom: number;
  walkRate: number;
  gun: MountDef;
  rockets: {
    damage: number; radius: number; speed: number; salvo: number; gap: number; every: readonly [number, number]; spread: number;
    /** Metres over the mark at which it stops firing: rockets go flat. */
    range: number;
  };
  /** Seat seconds a friendly aircraft loses to one burst that lands. */
  seatHit: number;
  /** m/s² it falls and radians per second² it spins, by what was shot off. */
  spinRate: number;
  spinFall: number;
  dropFall: number;
  diveFall: number;
}

export const CHOPPER: ChopperDef = {
  kind: 'chopper', name: 'ATTACK HELICOPTER', armoured: true, health: 620, score: 2000,
  halfWidth: 1.5, halfLength: 5.9, roof: 3.1, surface: 'armor',
  parts: [
    // Match the tapered nose and raised engine deck in GUNSHIP_AIRFRAME.
    { id: 'cockpit', at: [0, 0.05, 3.35], half: [0.87, 1.05, 0.85], scale: 1.6, pool: 0 },
    { id: 'cockpit', at: [0, -0.24, 4.7], half: [0.61, 0.72, 0.5], scale: 1.6, pool: 0 },
    { id: 'cockpit', at: [0, -0.55, 5.45], half: [0.35, 0.34, 0.25], scale: 1.6, pool: 0 },
    { id: 'body', at: [0, 0.15, 0.85], half: [1.08, 1.15, 1.7], scale: 1, pool: 0 },
    { id: 'body', at: [0, 0.52, -1.35], half: [0.75, 0.87, 0.5], scale: 1, pool: 0 },
    { id: 'body', at: [0, 1.55, 0], half: [1.26, 0.4, 1.7], scale: 1, pool: 0 },
    // Separate the stub wings and pods so shots can pass between the pods.
    ...[-1, 1].flatMap((s): PartDef[] => [
      { id: 'body', at: [s * 2.2, -0.27, 0.77], half: [1.18, 0.2, 0.69], scale: 1, pool: 0 },
      { id: 'body', at: [s * 1.76, -0.74, 1.08], half: [0.27, 0.28, 0.88], scale: 1, pool: 0 },
      { id: 'body', at: [s * 2.92, -0.9, 1.08], half: [0.27, 0.28, 0.88], scale: 1, pool: 0 },
    ]),
    { id: 'tail', at: [0, 0.95, -2.5], half: [0.4, 0.55, 0.8], scale: 1, pool: 200 },
    { id: 'tail', at: [0, 1.18, -5.1], half: [0.24, 0.32, 1.8], scale: 1, pool: 200 },
    { id: 'tail', at: [0, 1.26, -5.6], half: [1.4, 0.05, 0.35], scale: 1, pool: 200 },
    { id: 'tail', at: [0.07, 2.16, -7.05], half: [0.26, 1.04, 0.65], scale: 1, pool: 200 },
    // Only the hub and mast are solid. The spinning blades sweep through open air.
    { id: 'rotor', at: [0, 2.25, 0.3], half: [0.4, 0.32, 0.4], scale: 1, pool: 420 },
  ],
  // The glass over the pilot, and the tail rotor at the very end of the boom: a dart or a rocket in the first kills the
  // pilot, in the second takes the tail (its pool is 200, a third of 620 is more).
  weak: [
    { id: 'pilot', at: [0, 0.35, 4.6], half: [0.65, 0.42, 1.1], charge: 1, sabot: 1 },
    { id: 'tailRotor', at: [0.07, 1.95, -7.1], half: [0.35, 0.85, 0.6], charge: 0.34, sabot: 0.34 },
  ],
  wreck: { belly: 1.1, blastRadius: 8.5, blastDamage: 130, blastScale: 1.9, burnSeconds: 34, burnReach: 1.6, cookOffs: [1.5, 3.4], hop: 0 },
  ram: { damage: 0, throw: 0 },
  crew: ['trooper'],
  pilot: {
    standoff: 42, altitude: 24, clearance: 12, cruise: 10, dash: 40, response: 1.05, climb: 0.8, turn: 1.7,
    lean: 0.02, maxRoll: 0.5, maxPitch: 0.3, reverse: [9, 16], limit: 104,
  },
  underFriendly: 16,
  press: [9, 13],
  breakOff: [5, 7],
  walkFrom: 13,
  walkRate: 11,
  gun: {
    damage: 7, rate: 11, burst: [14, 22], rest: [2.4, 3.6], spreadOpen: 0.03, spreadSettled: 0.012, settle: 10, range: 90, slew: 1.5, acquire: 1.2,
  },
  rockets: { damage: 42, radius: 5.5, speed: 62, salvo: 4, gap: 0.22, every: [7, 10], spread: 0.022, range: 95 },
  seatHit: 1.2,
  spinRate: 3.2,
  spinFall: 3,
  dropFall: 13,
  diveFall: 7,
};

export interface TransportDef extends VehicleDef {
  /** Flight speeds in m/s for ingress and egress. */
  approachSpeed: number;
  egressSpeed: number;
  /** Downward rappel speed along the fast-rope in m/s. */
  rappelSpeed: number;
  /** Seconds between consecutive SWAT troopers dropping onto the rope. */
  dropInterval: number;
  /** Fall physics when shot down. */
  spinRate: number;
  fallAccel: number;
}

export const TRANSPORT: TransportDef = {
  kind: 'transport', name: 'SWAT TRANSPORT', armoured: false, health: 620, score: 900,
  halfWidth: 1.5, halfLength: 6.2, roof: 3.1, surface: 'metal',
  parts: [
    { id: 'cockpit', at: [0, 0.2, 3.8], half: [1.1, 0.9, 1.4], scale: 1.5, pool: 0 },
    { id: 'body', at: [0, 0.1, 0.2], half: [1.4, 1.15, 2.3], scale: 1, pool: 0 },
    { id: 'tail', at: [0, 0.9, -5.8], half: [0.5, 0.75, 3.4], scale: 1.1, pool: 220 },
    { id: 'rotor', at: [0, 2.5, 0.3], half: [4.2, 0.3, 4.2], scale: 1.1, pool: 300 },
  ],
  weak: [
    { id: 'pilot', at: [0, 0.35, 3.8], half: [0.95, 0.55, 1.1], charge: 1, sabot: 0.7 },
    { id: 'tailRotor', at: [0, 2.55, -9.8], half: [0.65, 0.85, 0.65], charge: 0.5, sabot: 0.5 },
  ],
  wreck: { belly: 1.2, blastRadius: 8.5, blastDamage: 120, blastScale: 1.8, burnSeconds: 26, burnReach: 1.5, cookOffs: [1.8], hop: 0 },
  ram: { damage: 0, throw: 0 },
  crew: [],
  approachSpeed: 28,
  egressSpeed: 34,
  rappelSpeed: 6.5,
  dropInterval: 0.7,
  spinRate: 3.4,
  fallAccel: 11,
};

export interface DoorGunnerDef extends VehicleDef {
  /** Orbit parameters around the rooftop fight (left-hand circle keeps open +X door aimed inward). */
  orbit: {
    radius: number;
    altitude: number;
    clearance: number;
    rate: number;
    bank: number;
    cruise: number;
    approachSpeed: number;
  };
  /** Side-mounted M134 rotary minigun tuning. */
  gun: MountDef;
  spinRate: number;
  fallAccel: number;
}

export const DOOR_GUNNER: DoorGunnerDef = {
  kind: 'doorGunner', name: 'DOOR GUNNER', armoured: false, health: 750, score: 1400,
  halfWidth: 1.5, halfLength: 6.2, roof: 3.1, surface: 'metal',
  parts: [
    { id: 'cockpit', at: [0, 0.2, 3.8], half: [1.1, 0.9, 1.4], scale: 1.5, pool: 0 },
    { id: 'body', at: [0, 0.1, 0.2], half: [1.4, 1.15, 2.3], scale: 1, pool: 0 },
    { id: 'tail', at: [0, 0.9, -5.8], half: [0.5, 0.75, 3.4], scale: 1.1, pool: 260 },
    { id: 'rotor', at: [0, 2.5, 0.3], half: [4.2, 0.3, 4.2], scale: 1.1, pool: 360 },
  ],
  weak: [
    { id: 'pilot', at: [0, 0.35, 3.8], half: [0.95, 0.55, 1.1], charge: 1, sabot: 0.65 },
    { id: 'tailRotor', at: [0, 2.55, -9.8], half: [0.65, 0.85, 0.65], charge: 0.45, sabot: 0.45 },
  ],
  wreck: { belly: 1.2, blastRadius: 8.5, blastDamage: 130, blastScale: 1.8, burnSeconds: 30, burnReach: 1.6, cookOffs: [1.5, 3.2], hop: 0 },
  ram: { damage: 0, throw: 0 },
  crew: [],
  orbit: {
    radius: 36,
    altitude: 16,
    clearance: 10,
    rate: -0.32,
    bank: 0.26,
    cruise: 12,
    approachSpeed: 30,
  },
  gun: {
    damage: 5, rate: 16, burst: [18, 30], rest: [1.8, 2.8], spreadOpen: 0.045, spreadSettled: 0.02, settle: 10, range: 95, slew: 2.2, acquire: 0.85,
  },
  spinRate: 3.4,
  fallAccel: 11,
};

export const VEHICLES: Readonly<Record<VehicleKind, VehicleDef>> = {
  humvee: HUMVEE, truck: TRUCK, tank: TANK, chopper: CHOPPER, transport: TRANSPORT, doorGunner: DOOR_GUNNER,
};

/** How much of a blast the armour lets count when the blast has no shaped-charge row of its own, such as a grenade or a bomb. */
export const ARMOUR_BLAST_SHARE = 0.4;
/** Most a single blast counts for on armour before that share. Keeps a perk's instakill a number. */
export const ARMOUR_BLAST_MOST = 600;
/** A soft-skin takes blasts at this many times their number: a rocket or a grenade ends one, as the mission promises. */
export const SOFT_BLAST_SCALE = 3.4;
/** Bullets into the cab go through the door. Hits it takes to reach the driver. */
export const DRIVER_HEALTH = 75;
/** At this share of health a soft-skin stops and its crew get out. It burns down from there unless something finishes it. */
export const SOFT_FIRE_AT = 0.28;
/** Seconds from there until the fuel goes. */
export const SOFT_FIRE_SECONDS = 4.5;
/** A round from an aimed autocannon into the cockpit, on top of everything else. One is enough. */
export const COCKPIT_SHELL_SCALE = 5;
/**
 * Per-source damage scaling against armoured vehicles:
 * - Harrow autocannon is 10 rps (0.14)
 * - Frame 40 mm FLAK and Rotary Airburst bounce harmlessly off heavy armour (0)
 * - Frame 40 mm HE barely dents armour (0.18) while AP shreds it (1.9)
 * - Frame 105 mm Howitzer obliterates tanks in 1-2 hits (3.4)
 */
export const SOURCE_SCALE: Readonly<Record<string, number>> = {
  chopper_cannon: 0.14,
  frame_flak: 0,
  frame_40mm: 0.18,
  frame_40mm_ap: 1.9,
  frame_rotary_airburst: 0,
  frame_howitzer: 3.4,
};
/** Per-source scaling against soft-skinned vehicles (airburst mini-flak is anti-infantry, weak vs metal hulls). */
export const SOFT_SOURCE_SCALE: Readonly<Record<string, number>> = {
  frame_rotary_airburst: 0.35,
};
/** Bullets that pierce a chopper's thin skin (tail, rotor, cockpit): Packmule door gun, and a mounted .50 emplacement (~7.5 s steady fire on tail). */
export const SKIN_BULLETS: Readonly<Record<string, number>> = { door_gun: 0.22, emplacement: 0.048, ally_emplacement: 0.048 };
/** The AA sentry's twin 20 mm on armoured aircraft (chopper); never touches armoured ground vehicles (tanks). */
export const SENTRY_ON_AIR = 0.5;
/**
 * The Sabot's dart goes through armour anywhere on it, for a share of its 600: 17 to kill a tank on the hull and 11 to bring
 * an attack helicopter down, 4 for a track (weak points take more via `WeakZone.sabot`).
 */
export const SABOT_ON_ARMOUR = 0.1;
/**
 * The AUGER's 20 mm anti-tank round goes through armour anywhere on it, for a share of its vehicle hit (1000 base, 1600 Tungsten):
 * 5 base (4 Tungsten) to kill a tank on the hull, 2 for a track, 3 (2 Tungsten) on the engine; 4 (2 Tungsten) on an attack
 * helicopter's body, 2 on the cockpit, 1 on the tail, and weak points via `WeakZone.sabot`. Exit spall (`'auger_spall'`) bounces.
 */
export const AUGER_ON_ARMOUR = 0.2;
/** Parts of a chopper that SKIN_BULLETS can reach. */
export const SKIN_PARTS: ReadonlySet<PartId> = new Set<PartId>(['tail', 'rotor', 'cockpit']);
/** Tracks are broken at this share of the top speed: one side gone is a stop, and an engine fire is this. */
export const ENGINE_FIRE_SPEED = 0.45;
export const ENGINE_FIRE_RELOAD = 1.6;
/** Damage a second to the hull while the engine burns. */
export const ENGINE_FIRE_BLEED = 14;

/** Bodies the map can carry. The Outpost needs 11: past it the oldest wreck is cleared. */
export const MAX_WRECKS = 14;
/** Ground vehicles alive at once. Orders past this wait for a space. */
export const MAX_LIVE = 8;
/** Men leave a vehicle this far apart in time. */
export const EXIT_GAP = 0.55;
