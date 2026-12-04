/**
 * The melee key near an execution target (build plan section 1, spec section 3): a tap kicks, a hold executes.
 *
 *   released under TAP       the kick or stomp, on the release
 *   released TAP..EXECUTE    nothing; the ring drains (a half-hold that kicked a kneeling man would make him run)
 *   held to EXECUTE          the execution starts
 *   target lost mid-hold     the hold ends silently, no kick
 *
 * Pure, so the timing is a test. `weapons/Weapons.ts` runs it each frame of a hold; with no target in focus the press kicks
 * at once, as it always has.
 */
export const TAP = 0.2;
export const EXECUTE = 0.45;
/** The ring shows from here, so a quick tap never flashes it. */
export const RING_FROM = 0.12;

export type HoldOutcome = 'hold' | 'kick' | 'execute' | 'drop';

/** What a hold of `held` seconds comes to this frame. `down`: the key is still down. `offered`: the target is still there. */
export function holdStep(held: number, down: boolean, offered: boolean): HoldOutcome {
  if (!offered) return 'drop';
  if (down) return held >= EXECUTE ? 'execute' : 'hold';
  return held < TAP ? 'kick' : 'drop';
}

/** The ring's fill for `held` seconds: (held - 0.12) / 0.33, nothing under 0.12. */
export function ringFill(held: number): number {
  if (held < RING_FROM) return 0;
  return Math.min(1, (held - RING_FROM) / (EXECUTE - RING_FROM));
}
