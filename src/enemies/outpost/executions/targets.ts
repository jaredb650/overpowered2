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
  /** Gore has him on the floor after a knockdown (`gore.downed` / `e.downed`): a grounded physics ragdoll target (`stomp`). */
  goreDown: boolean;
  /** Mid-rise getting back up off the floor (`e.rising > 0` or `gore.rising(char)`): grounded `downed` target. */
  rising?: boolean;
  /** Collapsed low near the floor (`headY - e.position.y < 1.0`): grounded `downed` target. */
  collapsed?: boolean;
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

/**
 * The state that makes him a target, or null.
 * Checked in order: surrendered, cowering, downed physics ragdoll/rising, scripted floor/crawling, collapsed, mortal, panicked.
 */
export function execState(m: ManFacts): ExecState | null {
  if (!m.alive || m.isBoss || m.machine || m.scriptedNpc || m.pinned || m.carried || m.burning || m.nonHostile) return null;
  if (NEVER.has(m.id) || !m.headOn || m.cuffed || m.collared || m.released || m.executing) return null;
  // A fake surrenderer with the pin out is a live grenade, not a prisoner. Fumbling for it, he can still be taken.
  if (m.fake === 'pinned') return null;
  if (m.surrendered && m.fate === 'surrender') return 'surrendered';
  if (m.corner === 'cower') return 'cower';
  // A physics ragdoll or rising man stays in `downed` (never snapped back into scripted posture).
  if (m.goreDown || m.rising) return 'downed';
  if (m.floored || m.crawlingProne) return 'floor';
  if (m.collapsed) return 'downed';
  if (m.mortal) return 'mortal';
  if ((m.morale === 'panicked' || m.morale === 'broken') && !m.attacking) return 'panic';
  return null;
}

export const BODY_OF: Readonly<Record<ExecState, Body>> = {
  surrendered: 'kneel',
  cower: 'kneel',
  mortal: 'stand',
  panic: 'stand',
  floor: 'floor',
  downed: 'downed',
};

/** Reach (section 1, spec section 2): flat metres feet to feet; panicked men only at arm's length. */
export const REACH_FLAT = 2.4;
export const REACH_PANIC = 1.6;
/** Tight 3D look-at cone around player.forward (~34.9 degrees half-angle): you must be looking directly at the target. */
export const REACH_COS = 0.82;
/** Most height between the player's feet and his. */
export const REACH_RISE = 0.6;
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
