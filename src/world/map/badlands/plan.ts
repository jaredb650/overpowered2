/** Shared by the wave director, vehicle pads, PvP layout and map builder.
 * Only the populated salt flat needs a metre-resolution navigation graph.
 * Aircraft have a separate envelope over the surrounding canyon country. */
export const BADLANDS_BOUNDS = {
  x0: -176,
  x1: 176,
  y0: -8,
  y1: 360,
  z0: -176,
  z1: 176,
} as const;

export const BADLANDS_FLIGHT_BOUNDS = {
  ...BADLANDS_BOUNDS,
  x0: -960, x1: 960, z0: -960, z1: 960,
} as const;

/** LightVolume hard cap is 200 × 48 × 200 cells. At 2.0 m cell size: 176 × 40 × 176. */
export const BADLANDS_LIGHT_BOUNDS = {
  x0: -176,
  x1: 176,
  y0: -6,
  y1: 74,
  z0: -176,
  z1: 176,
} as const;

export const BADLANDS_LIGHT_CELL = 2.0;

/** The salt flat, loading galleries and upper floors of the bunkhouses. */
export const BADLANDS_LEVELS: readonly number[] = [0, 3.6, 7.2];

export const BADLANDS_HUB_PT: readonly [number, number, number] = [0, 0, 0];

/** Player spawns on the south edge of the staging pad facing north toward the parked Distraint Frame. */
export const BADLANDS_PLAYER_SPAWN: readonly [number, number, number] = [0, 0, 10];

/** Parked Distraint Frame staging spot beside player spawn on the concrete staging pad. */
export const BADLANDS_FRAME_PAD: readonly [number, number, number] = [4.5, 0, 1.5];

/** Interactive Motor Pool & Frame Requisition Terminal kiosk on the SW staging pad, immediately visible from spawn. */
export const BADLANDS_TERMINAL: readonly [number, number, number] = [-7.5, 0, 7.5];

/** Concrete staging pad delivery bay for terminal-spawned ground vehicles, hover skiffs, and rotorcraft. */
export const BADLANDS_VEHICLE_PAD: readonly [number, number, number] = [-4.5, 0, -5.5];

/** Clear north desert airstrip threshold for terminal-spawned fixed-wing jets (130+ m clear north takeoff lane). */
export const BADLANDS_AIRCRAFT_PAD: readonly [number, number, number] = [0, 0, -28.0];

/** North-facing heading (`-Z`, straight down the clear central convoy corridor / runway) for DriveableVehicle spawns. */
export const BADLANDS_SPAWN_YAW = Math.PI;

/** 8 cardinal + diagonal radial convoy entry lanes (spawns at r ≈ 158 m, routes onto the r = 56 m ring road). */
export interface ConvoyLane {
  readonly id: string;
  readonly spawn: readonly [number, number];
  /** Waypoints guiding vehicles down the clear radial road onto the inner ring road. */
  readonly route: readonly (readonly [number, number])[];
}

export const BADLANDS_RING_WAYPOINTS: readonly (readonly [number, number])[] = [
  [0, -56],    // 0: N
  [40, -40],   // 1: NE
  [56, 0],     // 2: E
  [40, 40],    // 3: SE
  [0, 56],     // 4: S
  [-40, 40],   // 5: SW
  [-56, 0],    // 6: W
  [-40, -40],  // 7: NW
];

export const BADLANDS_CONVOY_LANES: readonly ConvoyLane[] = [
  { id: 'lane_n',  spawn: [0, -158],    route: [[0, -110],   [0, -56],   [40, -40]] },
  { id: 'lane_ne', spawn: [112, -112],  route: [[78, -78],   [40, -40],  [56, 0]] },
  { id: 'lane_e',  spawn: [158, 0],     route: [[110, 0],    [56, 0],    [40, 40]] },
  { id: 'lane_se', spawn: [112, 112],   route: [[78, 78],    [40, 40],   [0, 56]] },
  { id: 'lane_s',  spawn: [0, 158],     route: [[0, 110],    [0, 56],    [-40, 40]] },
  { id: 'lane_sw', spawn: [-112, 112],  route: [[-78, 78],   [-40, 40],  [-56, 0]] },
  { id: 'lane_w',  spawn: [-158, 0],    route: [[-110, 0],   [-56, 0],   [-40, -40]] },
  { id: 'lane_nw', spawn: [-112, -112], route: [[-78, -78],  [-40, -40], [0, -56]] },
];

/** 4 hero desert landmarks tucked into odd 22.5° wedge sectors (~r = 104 m, >= 38 m from every road center). */
export const BADLANDS_LANDMARKS = {
  fuelDepot: { id: 'badlands.fuelDepot', label: 'FUEL DEPOT', x: 40, z: -96, yaw: 0 },
  sandstoneArch: { id: 'badlands.arch', label: 'SANDSTONE ARCH', x: 96, z: 40, yaw: -Math.PI / 2 },
  wreckedOasis: { id: 'badlands.oasis', label: 'WRECKED OASIS', x: -40, z: 96, yaw: Math.PI },
  saltDerrick: { id: 'badlands.derrick', label: 'SALT DERRICK', x: -96, z: -40, yaw: Math.PI / 2 },
} as const;

export interface Site {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  readonly yaw: number;
}

export type BadlandsLookoutPost = Site;

/** Positive local Z faces the ring road. The central lane through every hall is driveable. */
export const BADLANDS_HALLS = [
  { id: 'badlands.freight', label: 'RED LINE FREIGHT', x: -44, z: -102, yaw: 0, number: 1 },
  { id: 'badlands.foundry', label: 'EAST FOUNDRY', x: 104, z: -44, yaw: -Math.PI / 2, number: 2 },
  { id: 'badlands.dryDock', label: 'SOUTH MOTOR WORKS', x: 44, z: 102, yaw: Math.PI, number: 3 },
  { id: 'badlands.exchange', label: 'SALT EXCHANGE', x: -104, z: 44, yaw: Math.PI / 2, number: 4 },
] as const;

export const BADLANDS_LOOKOUT_POSTS: readonly BadlandsLookoutPost[] = [
  { id: 'badlands.post.ene', x: 72, z: -35, yaw: -Math.PI / 2 },
  { id: 'badlands.post.sse', x: 35, z: 72, yaw: Math.PI },
  { id: 'badlands.post.wsw', x: -72, z: 35, yaw: Math.PI / 2 },
  { id: 'badlands.post.nnw', x: -35, z: -72, yaw: 0 },
];

/** Approach, lip and rise. The inner four jump the ring, the others cross a convoy road. */
export const BADLANDS_JUMPS = [
  { ax: -27, az: -21, bx: -41, bz: -21, rise: 4.8 },
  { ax: 27, az: 21, bx: 41, bz: 21, rise: 4.8 },
  { ax: 21, az: -27, bx: 21, bz: -41, rise: 4.2 },
  { ax: -21, az: 27, bx: -21, bz: 41, rise: 4.2 },
  { ax: 83, az: -30, bx: 83, bz: -12, rise: 6.6 },
  { ax: -83, az: 30, bx: -83, bz: 12, rise: 6.6 },
  { ax: -32, az: -81, bx: -17, bz: -81, rise: 4.8 },
  { ax: 32, az: 81, bx: 17, bz: 81, rise: 4.8 },
] as const;

/** 8 open fast-rope helicopter hover LZs across the inner & mid basin (clear sky, flat y = 0 floor). */
export interface BadlandsHoverZone {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly hoverY: number;
}

export interface BadlandsDropZone {
  readonly id: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
}

export const BADLANDS_HOVER_ZONES: readonly BadlandsHoverZone[] = [
  { id: 'lz_n',  x: 0,   y: 0, z: -44, hoverY: 16 },
  { id: 'lz_ne', x: 44,  y: 0, z: -44, hoverY: 16 },
  { id: 'lz_e',  x: 48,  y: 0, z: 0,   hoverY: 16 },
  { id: 'lz_se', x: 44,  y: 0, z: 44,  hoverY: 16 },
  { id: 'lz_s',  x: 0,   y: 0, z: 48,  hoverY: 16 },
  { id: 'lz_sw', x: -44, y: 0, z: 44,  hoverY: 16 },
  { id: 'lz_w',  x: -48, y: 0, z: 0,   hoverY: 16 },
  { id: 'lz_nw', x: -44, y: 0, z: -44, hoverY: 16 },
];

/** 8 broad desert paratrooper drop zones for overhead transport jets. */
export const BADLANDS_PARATROOPER_ZONES: readonly BadlandsDropZone[] = [
  { id: 'para_n',  x: 0,   y: 0, z: -74, radius: 14 },
  { id: 'para_ne', x: 64,  y: 0, z: -64, radius: 14 },
  { id: 'para_e',  x: 74,  y: 0, z: 0,   radius: 14 },
  { id: 'para_se', x: 64,  y: 0, z: 64,  radius: 14 },
  { id: 'para_s',  x: 0,   y: 0, z: 74,  radius: 14 },
  { id: 'para_sw', x: -64, y: 0, z: 64,  radius: 14 },
  { id: 'para_w',  x: -74, y: 0, z: 0,   radius: 14 },
  { id: 'para_nw', x: -64, y: 0, z: -64, radius: 14 },
];

/** 4 wide boss drop / chopper orbit patrol pads around the central basin. */
export const BADLANDS_BOSS_ZONES: readonly BadlandsDropZone[] = [
  { id: 'boss_n', x: 0,   y: 0, z: -58, radius: 12 },
  { id: 'boss_e', x: 58,  y: 0, z: 0,   radius: 12 },
  { id: 'boss_s', x: 0,   y: 0, z: 58,  radius: 12 },
  { id: 'boss_w', x: -58, y: 0, z: 0,   radius: 12 },
];

/** High-altitude perimeter sky spawns for attack choppers, door gunners, and air markers. */
export const BADLANDS_SKY_SPAWNS: readonly (readonly [number, number, number])[] = [
  [0, 56, -162],
  [116, 56, -116],
  [162, 56, 0],
  [116, 56, 116],
  [0, 56, 162],
  [-116, 56, 116],
  [-162, 56, 0],
  [-116, 56, -116],
];

/** 20 open pickup / supply-pod landing spots distributed across the staging pad, ring road, and outer sectors. */
export const BADLANDS_PICKUP_SPOTS: readonly (readonly [number, number, number])[] = [
  // Staging pad perimeter
  [-12, 0, 12],
  [12, 0, 12],
  [-12, 0, -12],
  [12, 0, -12],
  // Inner basin ring (r ~ 44..56 m)
  [0, 0, -48],
  [36, 0, -36],
  [48, 0, 0],
  [36, 0, 36],
  [0, 0, 48],
  [-36, 0, 36],
  [-48, 0, 0],
  [-36, 0, -36],
  // Mid-outer avenues (r ~ 92..108 m, cleanly on clear radial lanes)
  [0, 0, -96],
  [70, 0, -70],
  [96, 0, 0],
  [70, 0, 70],
  [0, 0, 96],
  [-70, 0, 70],
  [-96, 0, 0],
  [-70, 0, -70],
];
