/**
 * Where the Range terminal (kiosk #5, docs/notes/proving-ground.md, "Range") puts things: a lane and a marked distance to a spot on
 * the ground, a squad's formation, a rail target's run back and forth inside its lane, and the caps on what the terminal places.
 * Pure maths over `SHOOTING_RANGE_SPEC`, no three.js, so the tests read it as the game does.
 */
import { SHOOTING_RANGE_SPEC } from '../../world/map/proving/plan';

const S = SHOOTING_RANGE_SPEC;

/** The marked distances, metres from the firing line (the painted red line at drawing x 540): 10, 25, 50, 100, 150, 200, 300, 400. */
export const RANGE_DISTANCES: readonly number[] = S.distances.map(d => d.metres);

/** Lanes 1 to 6, north to south. Booths on 1, 3 and 5; raised hex gun pads on 2, 4 and 6. */
export const LANES: readonly number[] = S.lanes.map(l => l.lane);
export const GUN_PAD_LANES: readonly number[] = S.lanes.filter(l => l.gunPadAt).map(l => l.lane);
export const BOOTH_LANES: readonly number[] = S.lanes.filter(l => l.boothAt).map(l => l.lane);

/**
 * An enemy's yaw facing the firing line (west, -X). The enemies' yaw is `atan2(dx, dz)` of the way they face (lab/spawn.ts `place`).
 */
export const FACE_FIRING_LINE = -Math.PI / 2;
/** A player emplacement's yaw looking downrange (east, +X): its yaw is a camera's, 0 looking down -Z (vehicles/emplacement.ts). */
export const GUN_YAW_DOWNRANGE = -Math.PI / 2;

/** What the terminal may have out at once. Past a cap the oldest of that kind goes first. */
export const RANGE_CAPS = {
  /** Stand-still dummies, all lanes together. */
  dummies: 24,
  /** Rail targets on each of the two rails (6 in all). */
  railTargetsPerRail: 3,
  /** Squad soldiers, all squads together: two full squads of 8. */
  squadSoldiers: 16,
  /** Player guns: one on each hex pad (lanes 2, 4, 6). */
  guns: 3,
  /** Enemy fortifications: one on each emplacement pad (150 m, 300 m). */
  forts: 2,
} as const;

/** The most enemies the terminal can have standing at once: dummies, rail riders and squads (the site's limit is 72). */
export const RANGE_ENEMY_MOST = RANGE_CAPS.dummies + RANGE_CAPS.railTargetsPerRail * 2 + RANGE_CAPS.squadSoldiers;

/** Squads: 4 to 8 men, this far apart. */
export const SQUAD_MIN = 4;
export const SQUAD_MAX = 8;
export const FORMATION_GAP = 2.6;
export type Formation = 'line' | 'wedge' | 'column';

/** Rail target speeds, metres a second: a walk and a run. */
export const RAIL_SPEEDS = { slow: 2.5, fast: 6 } as const;
export type RailSpeed = keyof typeof RAIL_SPEEDS;
/** A rail target turns this far inside its lane's lines, so it never crosses into the next lane. */
export const RAIL_LANE_MARGIN = 3;

/** Dummies at one lane and distance stand side by side this far apart. */
export const DUMMY_STEP = 1.6;
/** Nothing is stood closer than this to the backstop berm's foot. */
const BACKSTOP_CLEAR = 4;

export interface LaneDef {
  readonly lane: number;
  readonly z0: number;
  readonly z1: number;
  readonly centerZ: number;
}

export function laneDef(lane: number): LaneDef {
  const l = S.lanes.find(x => x.lane === lane);
  if (!l) throw new Error(`no lane ${lane}`);
  return l;
}

/** World X of a distance downrange (metres from the firing line). */
export function distanceX(metres: number): number {
  return S.firingLineX + metres;
}

/** The farthest X anything may stand at: in front of the backstop berm. */
export const FARTHEST_X = S.backstopBerm.rect.x0 - BACKSTOP_CLEAR;

/** A spot on the ground of `lane` at `metres`: X downrange, Z the lane's centre. Writes `out` and returns it. */
export function laneSpot<T extends { x: number; z: number }>(lane: number, metres: number, out: T): T {
  out.x = Math.min(distanceX(metres), FARTHEST_X);
  out.z = laneDef(lane).centerZ;
  return out;
}

/**
 * The side offset (across the lane, metres from its centre) of the next dummy at one lane and distance: 0, +1.6, -1.6, +3.2, ...
 * skipping any taken (within half a step). `taken` lists the side offsets of the dummies already there.
 */
export function dummySlot(taken: readonly number[], step = DUMMY_STEP, most = 13): number {
  for (let i = 0; i < most; i++) {
    const k = Math.ceil(i / 2);
    const off = k === 0 ? 0 : (i % 2 === 1 ? 1 : -1) * k * step;
    if (!taken.some(t => Math.abs(t - off) < step / 2)) return off;
  }
  return 0;
}

/**
 * A formation's spots for `n` men, as offsets from the leader: `dx` downrange (away from the firing line), `dz` across.
 * Line: abreast across the lane. Column: one behind another downrange. Wedge: the leader nearest, the rest in pairs behind
 * him, one each side, the point toward the firing line.
 */
export function formationOffsets(kind: Formation, n: number, gap = FORMATION_GAP): { dx: number; dz: number }[] {
  const out: { dx: number; dz: number }[] = [];
  for (let i = 0; i < n; i++) {
    if (kind === 'line') out.push({ dx: 0, dz: (i - (n - 1) / 2) * gap });
    else if (kind === 'column') out.push({ dx: i * gap, dz: 0 });
    else {
      const rank = Math.ceil(i / 2);
      const side = i === 0 ? 0 : i % 2 === 1 ? -1 : 1;
      out.push({ dx: rank * gap, dz: side * rank * gap });
    }
  }
  return out;
}

/**
 * Where a squad's men stand: the formation's leader on `lane`'s centre at `metres`, every man pulled back together if the deepest
 * would stand in the backstop. Returns world `{ x, z }` per man.
 */
export function squadSpots(lane: number, metres: number, kind: Formation, n: number, gap = FORMATION_GAP): { x: number; z: number }[] {
  const offs = formationOffsets(kind, n, gap);
  const lead = laneSpot(lane, metres, { x: 0, z: 0 });
  let deepest = 0;
  for (const o of offs) deepest = Math.max(deepest, o.dx);
  const x0 = Math.min(lead.x, FARTHEST_X - deepest);
  return offs.map(o => ({ x: x0 + o.dx, z: lead.z + o.dz }));
}

// --- Rails ------------------------------------------------------------------------------------------------------

export interface RailRun {
  /** Which rail: 0 is 75 m, 1 is 250 m. */
  readonly rail: number;
  readonly metres: number;
  /** World X of the rail. */
  readonly x: number;
  /** The run's two ends, world Z. */
  readonly z0: number;
  readonly z1: number;
}

export const RAILS = S.targetRails;

/** A rail target's run: its rail inside `lane`, kept `RAIL_LANE_MARGIN` inside the lane's lines and the rail's own ends. */
export function railRun(rail: number, lane: number): RailRun {
  const r = RAILS[rail];
  if (!r) throw new Error(`no rail ${rail}`);
  const l = laneDef(lane);
  const lo = Math.min(r.z0, r.z1);
  const hi = Math.max(r.z0, r.z1);
  return {
    rail,
    metres: r.metres,
    x: r.x,
    z0: Math.max(l.z0 + RAIL_LANE_MARGIN, lo + RAIL_LANE_MARGIN),
    z1: Math.min(l.z1 - RAIL_LANE_MARGIN, hi - RAIL_LANE_MARGIN),
  };
}

/** Back and forth along `[0, length]`: where something that has gone `travelled` metres stands. */
export function pingPong(travelled: number, length: number): number {
  if (length <= 0) return 0;
  const m = ((travelled % (2 * length)) + 2 * length) % (2 * length);
  return m <= length ? m : 2 * length - m;
}

/** A rail target's Z `seconds` after it started at `run.z0`, at `speed` m/s. */
export function railZ(run: RailRun, speed: number, seconds: number): number {
  return run.z0 + pingPong(speed * Math.max(0, seconds), run.z1 - run.z0);
}

/** How many of the oldest must go so that `adding` more fit under `cap` with `count` already out. */
export function evictions(count: number, adding: number, cap: number): number {
  return Math.max(0, count + adding - cap);
}

// --- The two emplacement pads and the three hex gun pads --------------------------------------------------------

export const FORT_PADS = S.emplacementPads;

/** The metres a fortification pad stands downrange of the firing line (150 m, 300 m). */
export function fortPadMetres(i: number): number {
  const p = FORT_PADS[i];
  if (!p) throw new Error(`no pad ${i}`);
  return Math.round(p.at[0] - S.firingLineX);
}

/** Top of a hex gun pad's turret ring (parts.ts `hexGunPad`: deck 0.55 m, ring 0.06 m on top). */
export const GUN_PAD_TOP = 0.61;

export function gunPadAt(lane: number): readonly [number, number, number] {
  const l = S.lanes.find(x => x.lane === lane);
  if (!l?.gunPadAt) throw new Error(`lane ${lane} has no gun pad`);
  return l.gunPadAt;
}

/** The shooting range's ground, for which hits the readout counts. */
export const RANGE_AREA = S.area;

export function inRangeArea(x: number, z: number): boolean {
  const a = RANGE_AREA;
  return x >= Math.min(a.x0, a.x1) && x <= Math.max(a.x0, a.x1) && z >= Math.min(a.z0, a.z1) && z <= Math.max(a.z0, a.z1);
}
