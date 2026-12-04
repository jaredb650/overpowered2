/**
 * Pure coordinate & layout specification for "The Sandbox" (`map: 'proving_ground'`).
 *
 * Drawing frame: origin at ground north-west corner, +x east (0..1100 m), +y south (0..1180 m).
 * World frame: origin centred at drawing (550, 590) -> world (0, 0), so ground spans
 * x in [-550, +550], z in [-590, +590], with +250 m jet airspace on every side.
 *
 * Every position needed by later phases (10 terminal kiosks, 7 teleport pads, 8 survival gates,
 * 8 enemy-vehicle driving spawns, Mock Town lot, 4 air-defence pads, 3 jet parking spots,
 * 4 helipads, shooting-range screen / booths / hex gun pads / rails / emplacement pads) is
 * exported here as typed, named constants.
 */
import * as THREE from 'three';
import type { Rect, Rgb, Vec2, Vec3 } from '../faultline/parts';

/** Drawing coordinates of the world origin (0, 0, 0). */
export const PROVING_ORIGIN: readonly [number, number] = [550, 590];

/** Convert drawing X (0..1100 east) to world X (-550..+550). */
export const wx = (dx: number): number => dx - PROVING_ORIGIN[0];
/** Convert drawing Y (0..1180 south) to world Z (-590..+590). */
export const wz = (dy: number): number => dy - PROVING_ORIGIN[1];
/** Convert drawing (dx, dy) + optional elevation y to world [x, y, z]. */
export const wpt = (dx: number, dy: number, y = 0): Vec3 => [wx(dx), y, wz(dy)];
/** Convert drawing rectangle (x0..x1, y0..y1) to world Rect. */
export const wrect = (x0: number, y0: number, x1: number, y1: number): Rect => ({
  x0: wx(x0),
  z0: wz(y0),
  x1: wx(x1),
  z1: wz(y1),
});

export const PROVING_GROUND_W = 1100;
export const PROVING_GROUND_D = 1180;
export const PROVING_GROUND_RECT: Rect = wrect(0, 0, PROVING_GROUND_W, PROVING_GROUND_D);

/** Full playable airspace (+250 m past the ground on every side, y -16..+320 m). */
export const PROVING_BOUNDS = new THREE.Box3(
  new THREE.Vector3(wx(-250), -16, wz(-250)),
  new THREE.Vector3(wx(PROVING_GROUND_W + 250), 320, wz(PROVING_GROUND_D + 250)),
);

/** Walkable ground NavGraph bounds covering all 1100 x 1180 m of ground. */
export const PROVING_NAV_BOUNDS = new THREE.Box3(
  new THREE.Vector3(wx(0), -14, wz(0)),
  new THREE.Vector3(wx(PROVING_GROUND_W), 60, wz(PROVING_GROUND_D)),
);

/** LightVolume & static shadow coverage (1100 / 5.9 = 187, 72 / 5.9 = 13, 1180 / 5.9 = 200 <= [200, 48, 200]). */
export const PROVING_LIGHT_BOUNDS = new THREE.Box3(
  new THREE.Vector3(wx(0), -8, wz(0)),
  new THREE.Vector3(wx(PROVING_GROUND_W), 64, wz(PROVING_GROUND_D)),
);
export const PROVING_LIGHT_CELL = 5.9;
export const PROVING_MINIMAP_EXTENT = 600;
export const PROVING_ATMOSPHERE = 'night' as const;
/** Crisp night visibility so 150 m+ neon signs and the 400 m shooting range stay legible. */
export const PROVING_FOG_DENSITY = 0.0019;
/** 2 m nav cell trims steady-state nav memory from ~300 MB (1 m) down to ~74 MB across 1.3M m^2. */
export const PROVING_NAV_CELL = 2;

export const PROVING_LEVELS: readonly number[] = [-7.5, -3.8, 0, 0.8, 2.0, 2.2, 4.8, 6.0, 7.4, 10.0, 12.0, 12.6, 14.0, 18.0, 24.0];

/** Galactic Council cold-blue proving ground palette (DESIGN.md section 3). */
export const PROVING_PALETTE = {
  soilBase: [0.22, 0.25, 0.30] as Rgb,
  soilDark: [0.16, 0.19, 0.24] as Rgb,
  soilOuter: [0.14, 0.17, 0.22] as Rgb,
  concretePlaza: [0.46, 0.50, 0.56] as Rgb,
  concreteApron: [0.42, 0.46, 0.52] as Rgb,
  concretePad: [0.52, 0.56, 0.62] as Rgb,
  concreteDark: [0.30, 0.34, 0.40] as Rgb,
  asphalt: [0.20, 0.23, 0.27] as Rgb,
  asphaltRunway: [0.24, 0.27, 0.31] as Rgb,
  bermEarth: [0.28, 0.30, 0.34] as Rgb,
  bermSand: [0.36, 0.35, 0.33] as Rgb,
  steelTrim: [0.34, 0.39, 0.46] as Rgb,
  paintWhite: [0.90, 0.93, 0.97] as Rgb,
  paintYellow: [0.94, 0.78, 0.24] as Rgb,
  paintRed: [0.88, 0.26, 0.24] as Rgb,
  paintGreen: [0.26, 0.84, 0.48] as Rgb,
  paintPurple: [0.72, 0.42, 0.96] as Rgb,
  paintCyan: [0.30, 0.88, 0.98] as Rgb,
  floodCool: 0x9ecaff,
  floodCyan: 0x4ae8ff,
  floodWarm: 0xffb45c,
  floodGreen: 0x4dff98,
  floodPurple: 0xc26eff,
  floodRed: 0xff4b4b,
} as const;

export const AREA_COLORS = {
  hub: '#38f2ff',
  bombing: '#ffb85c',
  airfield: '#66b8ff',
  helipad: '#66b8ff',
  bunker: '#8ad4ff',
  driving: '#3dff8a',
  parkour: '#c46cff',
  range: '#ff4848',
} as const;

// ---------------------------------------------------------------------------
// Player Spawn & Hub Quad
// ---------------------------------------------------------------------------

/** Hub spawn at drawing (520, 708), facing north (yaw = 0 looks along -Z). */
export const PROVING_PLAYER_SPAWN: Vec3 = wpt(520, 708, 0);
export const PROVING_PLAYER_YAW = 0;

/** Parked Nomad Quad beside player spawn at drawing (544, 708), facing north (vehicle yaw Math.PI = -Z). */
export const PROVING_QUAD_SPAWN: Vec3 = wpt(544, 708, 0);
export const PROVING_QUAD_YAW = Math.PI;

/** Nav hub anchor at Hub plaza spawn. */
export const PROVING_HUB_PT: Vec3 = [PROVING_PLAYER_SPAWN[0], 0, PROVING_PLAYER_SPAWN[2]];
export const PROVING_HUB = new THREE.Vector3(PROVING_HUB_PT[0], PROVING_HUB_PT[1], PROVING_HUB_PT[2]);

// ---------------------------------------------------------------------------
// 8 Disjoint Map Zones
// ---------------------------------------------------------------------------

export interface ProvingZoneDef {
  readonly id: string;
  readonly name: string;
  readonly rect: Rect;
  readonly y0: number;
  readonly y1: number;
  /** Representative walkable test point inside this zone for nav reachability checks. */
  readonly probe: Vec3;
}

export const PROVING_ZONES: readonly ProvingZoneDef[] = [
  {
    id: 'bombing_range',
    name: 'BOMBING RANGE',
    rect: wrect(40, 40, 1060, 400),
    y0: -8,
    y1: 220,
    probe: wpt(550, 224, 0),
  },
  {
    id: 'airfield',
    name: 'AIRFIELD',
    rect: wrect(40, 434, 605, 608),
    y0: -8,
    y1: 220,
    probe: wpt(272, 540, 0),
  },
  {
    id: 'helipad',
    name: 'HELIPAD',
    rect: wrect(622, 434, 820, 592),
    y0: -8,
    y1: 220,
    probe: wpt(721, 515, 0),
  },
  {
    id: 'observation_bunker',
    name: 'OBSERVATION BUNKER',
    rect: wrect(852, 434, 1060, 522),
    y0: -8,
    y1: 80,
    probe: wpt(932, 463, 0),
  },
  {
    id: 'hub',
    name: 'THE SANDBOX HUB',
    rect: wrect(430, 615, 710, 810),
    y0: -8,
    y1: 120,
    probe: wpt(520, 708, 0),
  },
  {
    id: 'driving_course',
    name: 'DRIVING COURSE',
    rect: wrect(30, 615, 400, 1167),
    y0: -12,
    y1: 120,
    probe: wpt(200, 1046, 0),
  },
  {
    id: 'parkour',
    name: 'PARKOUR',
    rect: wrect(740, 615, 1075, 810),
    y0: -8,
    y1: 120,
    probe: wpt(790, 714, 0),
  },
  {
    id: 'shooting_range',
    name: 'SHOOTING RANGE',
    rect: wrect(430, 840, 1075, 1170),
    y0: -8,
    y1: 120,
    probe: wpt(520, 960, 0),
  },
] as const;

// ---------------------------------------------------------------------------
// Ground Cutouts (recessed gap-jump ditch and 42 m smooth driving bowl)
// ---------------------------------------------------------------------------

export const DRIVING_DITCH_RECT: Rect = wrect(124, 810, 192, 854);
export const DRIVING_BOWL_CENTER: Vec2 = [wx(270), wz(842)];
export const DRIVING_BOWL_RADIUS = 42;
export const DRIVING_BOWL_RECT: Rect = {
  x0: DRIVING_BOWL_CENTER[0] - DRIVING_BOWL_RADIUS,
  z0: DRIVING_BOWL_CENTER[1] - DRIVING_BOWL_RADIUS,
  x1: DRIVING_BOWL_CENTER[0] + DRIVING_BOWL_RADIUS,
  z1: DRIVING_BOWL_CENTER[1] + DRIVING_BOWL_RADIUS,
};

export const PROVING_GROUND_HOLES: readonly Rect[] = [DRIVING_DITCH_RECT, DRIVING_BOWL_RECT];

// ---------------------------------------------------------------------------
// 10 Terminal Kiosks (unwired props, exported for phase 2/3 wiring)
// ---------------------------------------------------------------------------

export type ProvingTerminalId =
  | 'shop'
  | 'air_support'
  | 'wave_control'
  | 'settings'
  | 'range'
  | 'motor_pool'
  | 'hangar'
  | 'helipad'
  | 'bombing_range'
  | 'parkour';

export interface ProvingTerminalDef {
  readonly id: ProvingTerminalId;
  readonly index: number;
  readonly title: string;
  readonly area: string;
  readonly color: string;
  readonly at: Vec3;
  /** Facing yaw in radians (local +Z is the screen front a player stands in front of). */
  readonly yaw: number;
}

export const PROVING_TERMINALS: Readonly<Record<ProvingTerminalId, ProvingTerminalDef>> = {
  shop: {
    id: 'shop',
    index: 1,
    title: 'SHOP',
    area: 'hub',
    color: AREA_COLORS.hub,
    at: wpt(465, 750, 0),
    yaw: Math.PI, // faces north toward Hub spawn
  },
  air_support: {
    id: 'air_support',
    index: 2,
    title: 'AIR SUPPORT',
    area: 'hub',
    color: AREA_COLORS.hub,
    at: wpt(532, 750, 0),
    yaw: Math.PI,
  },
  wave_control: {
    id: 'wave_control',
    index: 3,
    title: 'WAVE CONTROL',
    area: 'hub',
    color: AREA_COLORS.hub,
    at: wpt(602, 750, 0),
    yaw: Math.PI,
  },
  settings: {
    id: 'settings',
    index: 4,
    title: 'SETTINGS',
    area: 'hub',
    color: AREA_COLORS.hub,
    at: wpt(670, 750, 0),
    yaw: Math.PI,
  },
  range: {
    id: 'range',
    index: 5,
    title: 'RANGE',
    area: 'shooting_range',
    color: AREA_COLORS.range,
    at: wpt(455, 868, 0),
    yaw: Math.PI / 2, // faces east toward range road / teleport pad
  },
  motor_pool: {
    id: 'motor_pool',
    index: 6,
    title: 'MOTOR POOL',
    area: 'driving_course',
    color: AREA_COLORS.driving,
    at: wpt(369, 748, 0),
    yaw: 0, // faces south toward open driving apron
  },
  hangar: {
    id: 'hangar',
    index: 7,
    title: 'HANGAR',
    area: 'airfield',
    color: AREA_COLORS.airfield,
    at: wpt(214, 601, 0),
    yaw: Math.PI, // faces north toward hangar & jet apron
  },
  helipad: {
    id: 'helipad',
    index: 8,
    title: 'HELIPAD',
    area: 'helipad',
    color: AREA_COLORS.helipad,
    at: wpt(721, 528, 0),
    yaw: 0, // faces south toward helipad teleport pad
  },
  bombing_range: {
    id: 'bombing_range',
    index: 9,
    title: 'BOMBING RANGE',
    area: 'observation_bunker',
    color: AREA_COLORS.bombing,
    at: wpt(1024, 463, 0),
    yaw: Math.PI, // faces north out over the bombing range
  },
  parkour: {
    id: 'parkour',
    index: 10,
    title: 'PARKOUR',
    area: 'parkour',
    color: AREA_COLORS.parkour,
    at: wpt(772, 768, 0),
    yaw: -Math.PI / 2, // faces west toward hub road
  },
};

export const PROVING_TERMINAL_LIST: readonly ProvingTerminalDef[] = Object.values(PROVING_TERMINALS);

// ---------------------------------------------------------------------------
// 7 Teleport Pads (unwired props, exported for phase 2 wiring)
// ---------------------------------------------------------------------------

export type ProvingTeleportId =
  | 'hub'
  | 'shooting_range'
  | 'motor_pool'
  | 'airfield'
  | 'helipad'
  | 'observation_bunker'
  | 'parkour';

export interface ProvingTeleportPadDef {
  readonly id: ProvingTeleportId;
  readonly label: string;
  readonly area: string;
  readonly at: Vec3;
}

export const PROVING_TELEPORT_PADS: Readonly<Record<ProvingTeleportId, ProvingTeleportPadDef>> = {
  hub: { id: 'hub', label: 'HUB', area: 'hub', at: wpt(458, 707, 0) },
  shooting_range: { id: 'shooting_range', label: 'SHOOTING RANGE', area: 'shooting_range', at: wpt(522, 868, 0) },
  motor_pool: { id: 'motor_pool', label: 'MOTOR POOL', area: 'driving_course', at: wpt(369, 786, 0) },
  airfield: { id: 'airfield', label: 'AIRFIELD', area: 'airfield', at: wpt(256, 601, 0) },
  helipad: { id: 'helipad', label: 'HELIPAD', area: 'helipad', at: wpt(721, 578, 0) },
  observation_bunker: { id: 'observation_bunker', label: 'BUNKER', area: 'observation_bunker', at: wpt(1040, 502, 0) },
  parkour: { id: 'parkour', label: 'PARKOUR', area: 'parkour', at: wpt(772, 740, 0) },
};

export const PROVING_TELEPORT_PAD_LIST: readonly ProvingTeleportPadDef[] = Object.values(PROVING_TELEPORT_PADS);

// ---------------------------------------------------------------------------
// 8 Survival Gates at the Ground Edge (exported as Wave Control spawn points)
// ---------------------------------------------------------------------------

export interface ProvingSurvivalGateDef {
  readonly id: string;
  readonly side: 'N' | 'S' | 'W' | 'E';
  /** Exact gate centre on the ground perimeter. */
  readonly edge: Vec3;
  /** Nav-safe wave enemy spawn point inset 6 m inside the ground boundary. */
  readonly spawn: Vec3;
  /** Gate arch facing yaw (local +Z points inward onto the map). */
  readonly yaw: number;
  readonly zone: string;
}

export const PROVING_SURVIVAL_GATES: readonly ProvingSurvivalGateDef[] = [
  { id: 'gate_n1', side: 'N', edge: wpt(300, 0, 0), spawn: wpt(300, 6, 0), yaw: 0, zone: 'bombing_range' },
  { id: 'gate_n2', side: 'N', edge: wpt(800, 0, 0), spawn: wpt(800, 6, 0), yaw: 0, zone: 'bombing_range' },
  { id: 'gate_w1', side: 'W', edge: wpt(0, 250, 0), spawn: wpt(6, 250, 0), yaw: Math.PI / 2, zone: 'bombing_range' },
  { id: 'gate_w2', side: 'W', edge: wpt(0, 900, 0), spawn: wpt(6, 900, 0), yaw: Math.PI / 2, zone: 'driving_course' },
  { id: 'gate_e1', side: 'E', edge: wpt(1100, 250, 0), spawn: wpt(1094, 250, 0), yaw: -Math.PI / 2, zone: 'bombing_range' },
  { id: 'gate_e2', side: 'E', edge: wpt(1100, 1000, 0), spawn: wpt(1094, 1000, 0), yaw: -Math.PI / 2, zone: 'shooting_range' },
  { id: 'gate_s1', side: 'S', edge: wpt(220, 1180, 0), spawn: wpt(220, 1174, 0), yaw: Math.PI, zone: 'driving_course' },
  { id: 'gate_s2', side: 'S', edge: wpt(760, 1180, 0), spawn: wpt(760, 1174, 0), yaw: Math.PI, zone: 'shooting_range' },
] as const;

// ---------------------------------------------------------------------------
// North Areas: Bombing Range, Airfield, Helipad, Observation Bunker
// ---------------------------------------------------------------------------

export const BOMBING_RANGE_SPEC = {
  area: wrect(40, 40, 1060, 400),
  targetRings: [
    { id: 'west_bullseye', center: [wx(240), wz(230)] as Vec2, radii: [20, 48, 78] as const },
    { id: 'east_bullseye', center: [wx(860), wz(230)] as Vec2, radii: [20, 48, 78] as const },
  ],
  mockTownLot: wrect(414, 136, 696, 312),
  convoyCurve: {
    p0: [wx(50), wz(380)] as Vec2,
    p1: [wx(550), wz(350)] as Vec2,
    p2: [wx(1050), wz(380)] as Vec2,
    width: 12,
  },
  airDefensePads: [
    { id: 'sam', label: 'SAM', at: wpt(104, 104, 0), radius: 14 },
    { id: 'flak', label: 'FLAK', at: wpt(996, 104, 0), radius: 14 },
    { id: 'mortar', label: 'MORTAR', at: wpt(104, 336, 0), radius: 14 },
    { id: 'radar', label: 'RADAR', at: wpt(996, 336, 0), radius: 14 },
  ] as const,
  /** Low earth blast berm along y 404..416 (full bombing range width x 40..1060, open 40 m flanks at x < 40 and x > 1060). */
  blastBerm: {
    x0: wx(40),
    x1: wx(1060),
    z0: wz(404),
    z1: wz(416),
    height: 2.2,
  },
} as const;

export const AIRFIELD_SPEC = {
  runway: {
    rect: wrect(80, 470, 580, 514),
    length: 500,
    width: 44,
    centerX: wx(330),
    centerZ: wz(492),
    /** Default jet takeoff spawn near west threshold facing east (+X, vehicle yaw = +Math.PI / 2). */
    takeoffSpawn: wpt(125, 492, 0),
    takeoffYaw: Math.PI / 2,
  },
  taxiway: wrect(140, 514, 156, 530),
  apron: wrect(90, 528, 342, 586),
  hangar: wrect(98, 534, 196, 580),
  jetSpots: [
    { id: 'jet_spot_1', at: wpt(232, 557, 0), yaw: Math.PI },
    { id: 'jet_spot_2', at: wpt(272, 557, 0), yaw: Math.PI },
    { id: 'jet_spot_3', at: wpt(312, 557, 0), yaw: Math.PI },
  ] as const,
} as const;

export const HELIPAD_SPEC = {
  area: wrect(622, 434, 820, 592),
  radius: 22,
  pads: [
    { id: 'helipad_1', at: wpt(668, 496, 0), yaw: Math.PI },
    { id: 'helipad_2', at: wpt(774, 496, 0), yaw: Math.PI },
    { id: 'helipad_3', at: wpt(668, 560, 0), yaw: Math.PI },
    { id: 'helipad_4', at: wpt(774, 560, 0), yaw: Math.PI },
  ] as const,
} as const;

export const BUNKER_SPEC = {
  area: wrect(852, 434, 1060, 522),
  /** Main hardened concrete viewing bunker (128 x 34 m). */
  main: wrect(868, 446, 996, 480),
  /** Sheltered east operations gallery housing kiosk 9 BOMBING RANGE at (1024, 463). */
  eastWing: wrect(996, 448, 1044, 478),
} as const;

// ---------------------------------------------------------------------------
// South Areas: Hub, Driving Course, Parkour, Berm, Shooting Range
// ---------------------------------------------------------------------------

export const HUB_SPEC = {
  area: wrect(430, 615, 710, 810),
  arcadeRect: wrect(450, 742, 688, 764),
} as const;

export const DRIVING_COURSE_SPEC = {
  area: wrect(30, 615, 400, 1167),
  oval: {
    rect: wrect(52, 696, 332, 1152),
    cornerRadius: 96,
    width: 18,
  },
  /** S, M, L ramps facing north (approach from +Z south, launch toward -Z north). */
  ramps: [
    { id: 'ramp_s', label: 'S', cx: wx(119), cz: wz(753), width: 14, length: 22, height: 3.4 },
    { id: 'ramp_m', label: 'M', cx: wx(169), cz: wz(753), width: 18, length: 30, height: 5.8 },
    { id: 'ramp_l', label: 'L', cx: wx(226), cz: wz(753), width: 24, length: 40, height: 8.6 },
  ] as const,
  gapJump: {
    takeoff: wrect(96, 818, 128, 846),
    takeoffHeight: 8.4,
    ditch: DRIVING_DITCH_RECT,
    ditchDepth: 3.8,
    landing: wrect(188, 818, 220, 846),
    landingHeight: 4.8,
  },
  bowl: {
    center: DRIVING_BOWL_CENTER,
    radius: DRIVING_BOWL_RADIUS,
    depth: 7.5,
    flatRadius: 14,
  },
  crushRow: {
    x0: wx(88),
    x1: wx(110),
    z0: wz(904),
    z1: wz(987),
    hulks: [
      { at: wpt(99, 912, 0), yaw: 0.06 },
      { at: wpt(99, 929, 0), yaw: -0.09 },
      { at: wpt(99, 946, 0), yaw: 0.04 },
      { at: wpt(99, 963, 0), yaw: -0.05 },
      { at: wpt(99, 980, 0), yaw: 0.08 },
    ] as const,
  },
  rollingHills: {
    rect: wrect(150, 900, 310, 960),
    rows: 3,
    amplitude: 2.5,
  },
  openLot: {
    center: [wx(200), wz(1046)] as Vec2,
    rect: wrect(152, 1014, 248, 1074),
  },
  slalom: {
    zNorth: wz(1086),
    zSouth: wz(1102),
    x0: wx(112),
    x1: wx(296),
    count: 12,
  },
  motorPool: wrect(345, 630, 393, 724),
} as const;

/** 8 exported enemy-vehicle spawn spots on open ground in the Driving Course (includes the 3 drawn spots). */
export const PROVING_ENEMY_VEHICLE_SPAWNS: readonly { readonly id: string; readonly at: Vec3; readonly yaw: number }[] = [
  { id: 'ev_open_east', at: wpt(300, 1040, 0), yaw: -Math.PI / 2 },
  { id: 'ev_open_west', at: wpt(96, 1050, 0), yaw: Math.PI / 2 },
  { id: 'ev_north_infield', at: wpt(290, 740, 0), yaw: 0 },
  { id: 'ev_open_center', at: wpt(200, 1046, 0), yaw: 0 },
  { id: 'ev_north_apron', at: wpt(190, 650, 0), yaw: -Math.PI / 2 },
  { id: 'ev_south_straight', at: wpt(192, 1143, 0), yaw: Math.PI / 2 },
  { id: 'ev_west_backstretch', at: wpt(61, 880, 0), yaw: Math.PI },
  { id: 'ev_east_apron', at: wpt(365, 920, 0), yaw: 0 },
] as const;

export const PARKOUR_SPEC = {
  area: wrect(740, 615, 1075, 810),
  startGate: wpt(778, 714, 0),
  vaultLine: wpt(838, 714, 0),
  slideTunnel: wpt(898, 714, 0),
  wallRunGaps: wpt(958, 714, 0),
  climbTower: wpt(1036, 738, 0),
  bunnyHopStrip: wpt(958, 778, 0),
  jumpJetTower: wpt(898, 778, 0),
  finishGate: wpt(838, 778, 0),
} as const;

export const MID_BERM_SPEC = {
  x0: wx(430),
  x1: wx(1075),
  z0: wz(818),
  z1: wz(830),
  gapX0: wx(470),
  gapX1: wx(500),
  height: 4.6,
} as const;

const LANE_Y0 = 900;
const LANE_Y1 = 1150;
const LANE_W = (LANE_Y1 - LANE_Y0) / 6;

export const SHOOTING_RANGE_SPEC = {
  area: wrect(430, 840, 1075, 1170),
  rangeHouse: wrect(440, 900, 496, 1152),
  /** Big blank wall screen facing east toward the lanes (exported for phase 3 hit-readout canvas). */
  screen: {
    center: wpt(496, 1026, 4.6),
    width: 44,
    height: 6.4,
    facingYaw: Math.PI / 2,
  },
  firingLineX: wx(540),
  lanes: Array.from({ length: 6 }, (_, i) => {
    const dy0 = LANE_Y0 + i * LANE_W;
    const dy1 = dy0 + LANE_W;
    const dcy = (dy0 + dy1) / 2;
    const num = i + 1;
    const isBooth = num === 1 || num === 3 || num === 5;
    return {
      lane: num,
      z0: wz(dy0),
      z1: wz(dy1),
      centerZ: wz(dcy),
      kind: isBooth ? ('booth' as const) : ('gun_pad' as const),
      boothAt: isBooth ? wpt(540, dcy, 0) : null,
      gunPadAt: !isBooth ? wpt(520, dcy, 0) : null,
    };
  }),
  distances: [
    { metres: 10, x: wx(550) },
    { metres: 25, x: wx(565) },
    { metres: 50, x: wx(590) },
    { metres: 100, x: wx(640) },
    { metres: 150, x: wx(690) },
    { metres: 200, x: wx(740) },
    { metres: 300, x: wx(840) },
    { metres: 400, x: wx(940) },
  ] as const,
  targetRails: [
    { id: 'rail_75m', metres: 75, x: wx(615), z0: wz(900), z1: wz(1150) },
    { id: 'rail_250m', metres: 250, x: wx(790), z0: wz(900), z1: wz(1150) },
  ] as const,
  emplacementPads: [
    { id: 'range_emp_150', label: 'EMPLACEMENT 150M', at: wpt(690, 962, 0), radius: 12 },
    { id: 'range_emp_300', label: 'EMPLACEMENT 300M', at: wpt(840, 1087, 0), radius: 12 },
  ] as const,
  backstopBerm: {
    rect: wrect(962, 880, 990, 1165),
    height: 18,
  },
  safetyStrip: wrect(990, 840, 1075, 1170),
} as const;

// ---------------------------------------------------------------------------
// Connecting Roads (6 polylines from the approved drawing)
// ---------------------------------------------------------------------------

export const PROVING_ROADS: readonly { readonly id: string; readonly width: number; readonly pts: readonly Vec2[] }[] = [
  {
    id: 'hub_north_spine',
    width: 14,
    pts: [
      [wx(575), wz(620)],
      [wx(600), wz(598)],
      [wx(600), wz(424)],
      [wx(850), wz(424)],
    ],
  },
  {
    id: 'airfield_link',
    width: 14,
    pts: [
      [wx(600), wz(557)],
      [wx(342), wz(557)],
    ],
  },
  {
    id: 'helipad_link',
    width: 14,
    pts: [
      [wx(600), wz(524)],
      [wx(622), wz(524)],
    ],
  },
  {
    id: 'driving_link',
    width: 14,
    pts: [
      [wx(434), wz(712)],
      [wx(398), wz(700)],
    ],
  },
  {
    id: 'parkour_link',
    width: 14,
    pts: [
      [wx(706), wz(712)],
      [wx(744), wz(704)],
    ],
  },
  {
    id: 'range_link',
    width: 14,
    pts: [
      [wx(485), wz(806)],
      [wx(485), wz(846)],
    ],
  },
] as const;

// ---------------------------------------------------------------------------
// 8 Area Neon Signs (exact titles, small-print taglines & area colours)
// ---------------------------------------------------------------------------

export interface ProvingAreaSignDef {
  readonly id: string;
  readonly title: string;
  readonly subtitle?: string;
  readonly color: string;
  readonly x: number;
  readonly z: number;
  readonly bottomY: number;
  readonly width: number;
  readonly height: number;
  readonly yaw: number;
  readonly mount: 'gantry' | 'pylon' | 'wall';
  readonly doubleSided?: boolean;
}

export const PROVING_AREA_SIGNS: readonly ProvingAreaSignDef[] = [
  {
    id: 'sign_hub',
    title: 'THE SANDBOX',
    subtitle: 'Nothing here counts.',
    color: AREA_COLORS.hub,
    x: wx(530),
    z: wz(628),
    bottomY: 16.5,
    width: 38,
    height: 11.8,
    yaw: 0, // faces south (+Z) toward Hub spawn, double-sided for north approach
    mount: 'gantry',
    doubleSided: true,
  },
  {
    id: 'sign_bombing',
    title: 'BOMBING RANGE',
    subtitle: 'Every structure here is pre-condemned.',
    color: AREA_COLORS.bombing,
    x: wx(550),
    z: wz(402),
    bottomY: 12.0,
    width: 30,
    height: 9.4,
    yaw: 0, // faces south toward airfield/hub; double-sided for north flyers
    mount: 'gantry',
    doubleSided: true,
  },
  {
    id: 'sign_airfield',
    title: 'AIRFIELD',
    subtitle: 'Airspace is leased to you.',
    color: AREA_COLORS.airfield,
    x: wx(346),
    z: wz(534),
    bottomY: 11.5,
    width: 28,
    height: 8.8,
    yaw: Math.PI / 2, // faces east toward main north road & hub
    mount: 'gantry',
    doubleSided: true,
  },
  {
    id: 'sign_helipad',
    title: 'HELIPAD',
    color: AREA_COLORS.helipad,
    x: wx(721),
    z: wz(590),
    bottomY: 10.5,
    width: 22,
    height: 6.8,
    yaw: 0, // faces south toward hub
    mount: 'pylon',
    doubleSided: true,
  },
  {
    id: 'sign_driving',
    title: 'DRIVING COURSE',
    subtitle: 'Licences are not checked.',
    color: AREA_COLORS.driving,
    x: wx(406),
    z: wz(762),
    bottomY: 11.0,
    width: 28,
    height: 8.8,
    yaw: Math.PI / 2, // faces east toward hub plaza
    mount: 'gantry',
    doubleSided: true,
  },
  {
    id: 'sign_parkour',
    title: 'PARKOUR',
    subtitle: 'No liability is accepted for ankles.',
    color: AREA_COLORS.parkour,
    x: wx(738),
    z: wz(686),
    bottomY: 11.0,
    width: 28,
    height: 8.8,
    yaw: -Math.PI / 2, // faces west toward hub plaza
    mount: 'gantry',
    doubleSided: true,
  },
  {
    id: 'sign_range',
    title: 'SHOOTING RANGE',
    subtitle: 'Discharge permitted.',
    color: AREA_COLORS.range,
    x: wx(590),
    z: wz(834),
    bottomY: 11.5,
    width: 28,
    height: 8.8,
    yaw: Math.PI, // faces north toward hub plaza
    mount: 'gantry',
    doubleSided: true,
  },
  {
    id: 'sign_bunker',
    title: 'OBSERVATION BUNKER',
    color: AREA_COLORS.bunker,
    x: wx(932),
    z: wz(480.8),
    bottomY: 5.5,
    width: 14,
    height: 4.2,
    yaw: 0, // faces south on bunker fascia
    mount: 'wall',
    doubleSided: false,
  },
] as const;
