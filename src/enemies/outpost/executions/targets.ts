/**
 * Who can be executed, and from where (build plan section 1, spec section 2). Pure: every answer comes from plain facts, so
 * each row of the spec's table is a test (targets.test.ts). index.ts gathers the facts from the soldier, his body, gore and
 * the player.
 */
import type { EnemyId } from '../../../core/gameplay';
import type { PlayerMoveState } from '../../../core/contracts';
import { isEliteId } from '../elite/plan';
import { KICK, KICK_DEFAULT_RADIUS, inSpartaKickHitbox } from '../../../weapons/melee/kickData';
import type { Body, ExecState } from './scene';

/** What is true of one man, gathered by index.ts `manFacts`. */
export interface ManFacts {
  alive: boolean;
  id: EnemyId;
  isBoss: boolean;
  machine: boolean;
  /** A mission NPC, or a man already in some other script. */
  scriptedNpc: boolean;
  pinned: boolean;
  carried: boolean;
  burning: boolean;
  /** A Voice Box recruit. */
  nonHostile: boolean;
  headOn: boolean;
  /** Gore has him on the floor after a knockdown (`gore.downed` / `e.downed`): a grounded physics ragdoll target (`stomp`) when compromised. */
  goreDown: boolean;
  /** Grounded recovery, either the physics struggle or its follow-up animation. */
  rising?: boolean;
  /** The get-up animation owns the pose. A grounded physics body is never repositioned. */
  recovery?: 'floor' | 'fours' | 'upright' | null;
  /** Currently airborne in a knockdown/launch (never a standing or grounded finisher target mid-flight). */
  airborne?: boolean;
  /** Remaining health as a fraction of maxHealth (`health / maxHealth`, 0..1). Defaults to 1 when omitted. */
  healthFrac?: number;
  /** Dazed, flashed, concussed, or helmet-rung (e.g. flashbang, Mattock flash/rubber shell, blast concussion, `e.dazed > 0`). */
  dazed?: boolean;
  /** Extra stagger seconds (excluding normal healthy rising get-up lock). */
  stagger?: number;
  /** Has active wounds/injuries (`s.injuries.condition !== 'healthy'` or `s.injuries.count > 0`). */
  injured?: boolean;
  /** Missing at least one severed limb (`e.char.severed.size > 0`). */
  limbLost?: boolean;
  surrendered: boolean;
  fate: 'none' | 'flee' | 'surrender';
  released: boolean;
  cuffed: boolean;
  collared: boolean;
  corner: 'none' | 'cower' | 'taunt' | 'self';
  fake: 'waiting' | 'fumbling' | 'pinned' | null;
  mortal: boolean;
  floored: boolean;
  crawlingProne: boolean;
  morale: 'steady' | 'shaken' | 'panicked' | 'broken';
  /** An attack of his is under way. */
  attacking: boolean;
  /** Already being executed. */
  executing: boolean;
}

/** Never targets, whatever their state (section 7): empty since riot men and Brutes were enabled (owner 2026-12-06). */
export const NEVER: ReadonlySet<EnemyId> = new Set<EnemyId>();

/** Excluded from rear knife takedowns (empty: riot men use standard takedowns; Brutes use `takedownBrute`). */
export const NEVER_TAKEDOWN: ReadonlySet<EnemyId> = new Set<EnemyId>();

/** Maximum health fraction for a physics-downed/rising enemy to count as hurt enough for a stomp finisher. */
export const DOWNED_HURT_HP = 0.60;
/** Minimum extra stagger seconds for a physics-downed/rising enemy to count as compromised for a stomp finisher. */
export const DOWNED_STAGGER_MIN = 0.25;
/** Maximum health fraction for a standing soldier to open for a Doom-style glory kill. */
export const STAND_HURT_HP = 0.40;

/**
 * True when a physics-downed or rising soldier is ALSO hurt, dazed, or compromised — prevents infinite free
 * "Sparta-kick full-HP soldier -> instant stomp" cheese while rewarding damaging/dazing/maiming enemies first.
 */
export function isCompromisedForDowned(m: ManFacts): boolean {
  if (m.healthFrac !== undefined && m.healthFrac <= DOWNED_HURT_HP) return true;
  if (m.burning || m.dazed === true) return true;
  if ((m.stagger ?? 0) > DOWNED_STAGGER_MIN) return true;
  if (m.injured === true || m.mortal || m.limbLost === true || m.crawlingProne || m.floored) return true;
  if (m.morale === 'panicked' || m.morale === 'broken') return true;
  if (m.fate === 'surrender' || m.corner === 'cower') return true;
  return false;
}

/**
 * The state that makes him a target, or null.
 * Checked in order: surrendered, cowering, compromised downed physics ragdoll/rising, scripted floor/crawling,
 * mortal, standing burning/dazed/badly-hurt glory-kill opening, panicked.
 * Healthy crouching shooters and unhurt/non-dazed full-HP Sparta-kicked soldiers are never eligible.
 */
export function execState(m: ManFacts): ExecState | null {
  if (!m.alive || m.isBoss || m.machine || m.scriptedNpc || m.pinned || m.carried || m.nonHostile) return null;
  if (NEVER.has(m.id) || !m.headOn || m.cuffed || m.collared || m.released || m.executing || m.airborne) return null;
  // A fake surrenderer with the pin out is a live grenade, not a prisoner. Fumbling for it, he can still be taken.
  if (m.fake === 'pinned') return null;
  // An Elite on the floor is finished there, whatever his nerve is doing: he is not on his knees yet.
  if (isEliteId(m.id) && (m.goreDown || m.rising) && isCompromisedForDowned(m)) return m.recovery === 'fours' ? 'fours' : 'downed';
  // Include soldiers whose fate just flipped to `'surrender'` before `surrender.enter()` runs `onSurrender()`.
  if (m.fate === 'surrender') return 'surrendered';
  if (m.corner === 'cower') return 'cower';
  // A recovery only changes the pose pool. The same knockdown eligibility gate applies throughout.
  if (m.goreDown || m.rising || m.recovery) {
    if (!isCompromisedForDowned(m)) return null;
    if (m.goreDown) return 'downed';
    if (m.recovery === 'fours') return 'fours';
    if (m.recovery === 'upright') return m.mortal ? 'mortal' : 'hurt';
    return 'downed';
  }
  if (m.floored || m.crawlingProne) return 'floor';
  if (m.mortal) return 'mortal';
  // Fire alone opens a standing finisher, even before the first damage tick.
  if (m.burning || m.dazed === true || (m.healthFrac !== undefined && m.healthFrac <= STAND_HURT_HP)) return 'hurt';
  if ((m.morale === 'panicked' || m.morale === 'broken') && !m.attacking) return 'panic';
  return null;
}

export const BODY_OF: Readonly<Record<ExecState, Body>> = {
  surrendered: 'kneel',
  cower: 'kneel',
  mortal: 'stand',
  hurt: 'stand',
  panic: 'stand',
  floor: 'floor',
  downed: 'downed',
  fours: 'fours',
  takedown: 'back',
};

/** Base Sparta kick forward reach from player eye (plus target kick body radius); shared with `Kick.ts`. */
export const REACH_FLAT = KICK.reach;
export const REACH_PANIC = KICK.reach;
/** Prisoner `[E]` interaction prompt reach (m), shared with `prisoners.ts` so `· [F] Execute` covers the full capture prompt. */
export const PRISONER_REACH = 3.1;
/** 3D look-at cone around player.forward (~44 degrees half-angle) used by rear stealth takedowns. */
export const REACH_COS = 0.72;
/** Most vertical offset between player eye and target contact point (matches `KICK.verticalReach`). */
export const REACH_RISE = KICK.verticalReach;

/** Rear knife takedown thresholds: back cone (>= 125 deg from victim forward), range, height, and fleeing prediction. */
export const TAKEDOWN_ANGLE_DEG = 125;
export const TAKEDOWN_BACK_COS = Math.cos((TAKEDOWN_ANGLE_DEG * Math.PI) / 180);
export const TAKEDOWN_REACH = 2.0;
export const TAKEDOWN_REACH_FLEE = 2.4;
export const TAKEDOWN_RISE = 0.5;
export const TAKEDOWN_PREDICT = 0.15;
/** Above max soldier walk speed (~2.60 m/s for gunner) and below min jog speed (3.2 m/s), cleanly distinguishing running/fleeing from walking. */
export const TAKEDOWN_RUN_SPEED = 2.7;

/**
 * True when a standing soldier can be taken down from behind: any eligible fighting, patrolling, unaware, retreating,
 * fleeing, or standing execution-eligible (`mortal`/`hurt`/`panic`) soldier. Excludes bosses, machines, scripted NPCs,
 * voice-box recruits, pinned/carried/headless/airborne/executing/cuffed/collared/released,
 * pinned fake-surrenderers, and non-standing states (surrendered/cowering/floor/downed/rising).
 */
export function canTakedown(m: ManFacts): boolean {
  if (!m.alive || m.isBoss || m.machine || m.scriptedNpc || m.pinned || m.carried || m.nonHostile) return false;
  if (NEVER.has(m.id) || NEVER_TAKEDOWN.has(m.id) || !m.headOn || m.cuffed || m.collared || m.released || m.executing || m.airborne) return false;
  if (m.fake === 'pinned') return false;
  if (m.fate === 'surrender' || m.corner === 'cower') return false;
  if (m.goreDown || m.rising || m.recovery || m.floored || m.crawlingProne) return false;
  return true;
}

/**
 * True when the player is behind the victim's facing cone (`>= 125°` between body forward `(sin(yaw), cos(yaw))`
 * and the horizontal vector from victim to player `(dxToPlayer, dzToPlayer)`).
 */
export function isTakedownRear(victimYaw: number, dxToPlayer: number, dzToPlayer: number): boolean {
  const len = Math.hypot(dxToPlayer, dzToPlayer);
  if (len < 1e-4) return false;
  const fx = Math.sin(victimYaw);
  const fz = Math.cos(victimYaw);
  const dot = (fx * dxToPlayer + fz * dzToPlayer) / len;
  return dot <= TAKEDOWN_BACK_COS + 1e-6;
}

/**
 * True when a soldier is running or fleeing away from the player (`fate === 'flee'` or horizontal speed >= `TAKEDOWN_RUN_SPEED`
 * with positive horizontal velocity component along the player-to-victim vector `(dxToVictim, dzToVictim)`).
 */
export function isMovingAwayFast(
  fate: ManFacts['fate'],
  vx: number,
  vz: number,
  dxToVictim: number,
  dzToVictim: number,
): boolean {
  const awayDot = vx * dxToVictim + vz * dzToVictim;
  if (awayDot <= 0) return false;
  if (fate === 'flee') return true;
  return Math.hypot(vx, vz) >= TAKEDOWN_RUN_SPEED;
}

/**
 * Checks whether a standing back-facing soldier is in rear takedown range, cone, height, and aim.
 * `dx, dy, dz` are `victim - player` (feet); `vx, vz` are the victim's horizontal velocity; `pvx, pvz` are the player's
 * horizontal velocity (optional, default 0). When the soldier is running or fleeing away, reach expands to 2.4 m and
 * velocity prediction (`TAKEDOWN_PREDICT = 0.15 s`) is evaluated alongside current position for reach and cone.
 */
export function inTakedownReach(
  victimYaw: number,
  fate: ManFacts['fate'],
  dx: number,
  dy: number,
  dz: number,
  cos: number,
  vx = 0,
  vz = 0,
  pvx = 0,
  pvz = 0,
  predCos?: number,
): boolean {
  if (Math.abs(dy) > TAKEDOWN_RISE) return false;
  const fleeingAway = isMovingAwayFast(fate, vx, vz, dx, dz);
  const maxDist = fleeingAway ? TAKEDOWN_REACH_FLEE : TAKEDOWN_REACH;
  const flatNow = Math.hypot(dx, dz);
  const rearNow = isTakedownRear(victimYaw, -dx, -dz);
  const okNow = flatNow <= maxDist && rearNow && cos >= REACH_COS;
  if (okNow) return true;
  if (!fleeingAway) return false;
  // Predict 0.15 s ahead using horizontal velocity so chasing a fleeing/running soldier leads him reliably.
  const pdx = dx + (vx - pvx) * TAKEDOWN_PREDICT;
  const pdz = dz + (vz - pvz) * TAKEDOWN_PREDICT;
  const flatPred = Math.hypot(pdx, pdz);
  if (flatPred > maxDist) return false;
  if (!isTakedownRear(victimYaw, -pdx, -pdz)) return false;
  return (predCos ?? cos) >= REACH_COS;
}

/**
 * In reach of the player: for normal executions, matches the basic Sparta kick hitbox so any executable target that
 * pressing `F` would kick is prompted and executed instead (`dx, dy, dz` from `player.eye` to the kick contact point,
 * `flatDot` horizontal dot with flat view forward, `radius` from `kickBodyRadius`). Surrendered prisoners also cover
 * the full `PRISONER_REACH` (3.1 m) so the `[E]` prompt never appears without `· [F] Execute`. For `takedown`, keeps
 * the tighter rear takedown reach/height/3D cone. Line of sight is the caller's (a ray).
 */
export function inReach(
  state: ExecState,
  dx: number,
  dy: number,
  dz: number,
  flatDot: number,
  radius: number = KICK_DEFAULT_RADIUS,
): boolean {
  if (state === 'takedown') {
    return Math.hypot(dx, dz) <= TAKEDOWN_REACH && Math.abs(dy) <= TAKEDOWN_RISE && flatDot >= REACH_COS;
  }
  return inSpartaKickHitbox(dx, dy, dz, flatDot, radius, state === 'surrendered' ? PRISONER_REACH : 0);
}

/** What is true of the player, gathered by index.ts. */
export interface PlayerFacts {
  alive: boolean;
  state: PlayerMoveState;
  parked: boolean;
  /** A co-op world (host or guest, any number of players), a PvP match, or the dev switch off. */
  blocked: boolean;
}

/**
 * The player may start one: alive, on the ground and standing (not crouched, sliding, dashing, mantling, vaulting,
 * climbing or clinging, all of which are other `state`s), not parked (a seat, the Frame, a cutscene, a scene), and single player.
 * A cooked grenade is the weapon system's to refuse (it never asks while one is in the hand).
 */
export function playerMay(p: PlayerFacts): boolean {
  return p.alive && p.state === 'ground' && !p.parked && !p.blocked;
}

/**
 * Rear stealth takedowns may also start while crouched (e.g. sneaking behind a guard in Quiet Title without tripping
 * standing touch-detection). Still refuses airborne, sliding, dashing, wallrunning, mantling, parked, or co-op states.
 */
export function playerMayTakedown(p: PlayerFacts): boolean {
  return p.alive && (p.state === 'ground' || p.state === 'crouch') && !p.parked && !p.blocked;
}
