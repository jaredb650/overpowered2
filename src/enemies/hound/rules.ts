import type { Enemy } from '../Enemy';

export type HoundCounter = 'houndJawRip' | 'houndSlam';
export type HoundFinisher = 'houndStomp' | 'houndWrench';
export type HoundExecution = HoundCounter | HoundFinisher;

/**
 * Seconds into the pounce's windup that the counter opens: it crouches, then the prompt comes up with half the windup and
 * the whole flight still to go. The bite closes it (`attackStage` 2), 0.34 to 0.38 s after it leaves the ground.
 */
export const POUNCE_OPENS = 0.12;

const whole = (e: Enemy): boolean => e.id === 'hound' && e.alive && !e.scriptedNpc && !e.nonHostile && !e.damageFilter && !e.carried && !e.pinned &&
  e.rising <= 0 && e.entrance === 'none' && e.frozen <= 0 && e.dying <= 0 && !e.char.severed.has('head');

/** Coming at the player's face right now, bite still to land. Health does not matter: this one is earned by timing. */
export function counterable(e: Enemy): boolean {
  if (!whole(e) || e.downed || e.stagger > 0) return false;
  if (e.attack?.name === 'maul') return e.attackPhase === 'windup';
  if (e.attack?.name !== 'pounce') return false;
  return e.attackPhase === 'windup' ? e.attackClock >= POUNCE_OPENS : e.attackPhase === 'active' && e.attackStage === 1;
}

/** Knocked flat and alive, and done falling. Any health. */
export function floored(e: Enemy, down: { standing: boolean; led: boolean; landed?: boolean } | null): boolean {
  return whole(e) && e.downed && !!down && down.landed === true && !down.standing && !down.led;
}

/** Another one than last time whenever another can play. */
export function choose<K extends HoundExecution>(can: readonly K[], last: HoundExecution | null, roll: number): K | null {
  const fresh = can.filter(k => k !== last);
  const from = fresh.length ? fresh : can;
  return from[Math.min(from.length - 1, Math.floor(roll * from.length))] ?? null;
}
