/**
 * Who can be executed, and from where (build plan section 1, spec section 2). Pure: every answer comes from plain facts, so
 * each row of the spec's table is a test (targets.test.ts). index.ts gathers the facts from the soldier, his body, gore and
 * the player.
 */
import type { EnemyId } from '../../../core/gameplay';
import type { PlayerMoveState } from '../../../core/contracts';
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
  /** Mid-rise getting back up off the floor (`e.rising > 0` or `gore.rising(char)`): grounded `downed` target when compromised. */
  rising?: boolean;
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

/** Never targets, whatever their state (section 7): riot men with or without the shield (owner), Brutes not in this build. */
export const NEVER: ReadonlySet<EnemyId> = new Set<EnemyId>(['riot', 'brute']);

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
  if (m.dazed === true) return true;
  if ((m.stagger ?? 0) > DOWNED_STAGGER_MIN) return true;
  if (m.injured === true || m.mortal || m.limbLost === true || m.crawlingProne || m.floored) return true;
  if (m.morale === 'panicked' || m.morale === 'broken') return true;
  if ((m.surrendered && m.fate === 'surrender') || m.corner === 'cower') return true;
  return false;
}

/**
 * The state that makes him a target, or null.
 * Checked in order: surrendered, cowering, compromised downed physics ragdoll/rising, scripted floor/crawling,
 * mortal, standing dazed/badly-hurt glory-kill opening, panicked.
 * Healthy crouching shooters and unhurt/non-dazed full-HP Sparta-kicked soldiers are never eligible.
 */
export function execState(m: ManFacts): ExecState | null {
  if (!m.alive || m.isBoss || m.machine || m.scriptedNpc || m.pinned || m.carried || m.burning || m.nonHostile) return null;
  if (NEVER.has(m.id) || !m.headOn || m.cuffed || m.collared || m.released || m.executing || m.airborne) return null;
  // A fake surrenderer with the pin out is a live grenade, not a prisoner. Fumbling for it, he can still be taken.
  if (m.fake === 'pinned') return null;
  if (m.surrendered && m.fate === 'surrender') return 'surrendered';
  if (m.corner === 'cower') return 'cower';
  // A physics ragdoll or rising man stays in `downed` (never snapped into scripted posture),
  // and MUST be hurt, dazed, or compromised — never a 100%-HP unhurt Sparta-kick freebie.
  if (m.goreDown || m.rising) return isCompromisedForDowned(m) ? 'downed' : null;
  if (m.floored || m.crawlingProne) return 'floor';
  if (m.mortal) return 'mortal';
  // Standing Doom-style glory-kill openings during gunplay: dazed/flashed/concussed OR badly hurt (<= 40% HP).
  if (m.dazed === true || (m.healthFrac !== undefined && m.healthFrac <= STAND_HURT_HP)) return 'hurt';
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
};

/** Reach (section 1, spec section 2): flat metres feet to feet; panicked men at closer range. */
export const REACH_FLAT = 2.8;
export const REACH_PANIC = 2.2;
/** 3D look-at cone around player.forward (~44 degrees half-angle): forgiving when aiming at the target, rejects underfoot foes when looking level/up. */
export const REACH_COS = 0.72;
/** Most height between the player's feet and his. */
export const REACH_RISE = 0.85;
/** For low grounded targets (`floor`/`downed` well below eye level), player must look downward (`forward.y <= -0.10`), never level or up. */
export const GROUND_MAX_FORWARD_Y = -0.10;
/** Aim point below player eye by more than this counts as low on the floor. */
const GROUND_LOW_REL_Y = -0.75;

/**
 * In reach of the player: `dx, dz` flat from the player's feet to his (or head for grounded targets), `dy` his feet over the
 * player's, `cos` of the 3D angle between the look and the line from the eye to his body/head. When `forwardY` and `aimRelY`
 * are passed, low grounded targets (`floor` / `downed`) also require pitching downward (`forwardY <= GROUND_MAX_FORWARD_Y`).
 * The line of sight is the caller's (a ray).
 */
export function inReach(
  state: ExecState,
  dx: number,
  dy: number,
  dz: number,
  cos: number,
  forwardY?: number,
  aimRelY?: number,
): boolean {
  const flat = Math.hypot(dx, dz);
  if (flat > (state === 'panic' ? REACH_PANIC : REACH_FLAT) || Math.abs(dy) > REACH_RISE || cos < REACH_COS) return false;
  if ((state === 'floor' || state === 'downed') && forwardY !== undefined && aimRelY !== undefined) {
    if (aimRelY < GROUND_LOW_REL_Y && forwardY > GROUND_MAX_FORWARD_Y) return false;
  }
  return true;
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
