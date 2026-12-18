/**
 * Which kicks land hard enough for the impact burst (owner, 2026-12-06: "damn, this guy got hit really hard";
 * fx/recipes/kickBurst.ts draws it). The flying knee, spinning back kick, dive kick, boost kick, flying side kick, dash kick and
 * the vault kick always; any other kick whose throw is over `BURST_ABOVE` m/s (enemies/damage.ts `kickThrowSpeed`: the slide
 * tackle at speed). The dive, side, tornado and wall kicks reach 18 at full speed and no more, so a tornado or a wall kick never
 * has one. The burst is sized by the throw speed, and in co-op every screen draws it (`melee:fx` kind `kickBurst`).
 */
import type { KickMove } from '../../core/gameplay';

/** The moves that always burst on a man. */
export const BURST_MOVES: ReadonlySet<KickMove> = new Set<KickMove>([
  'flyingKnee', 'spinningBackKick', 'diveKick', 'boostKick', 'flyingSideKick', 'dashKick', 'vaultKick',
]);
/** Any other kick bursts when it throws a man faster than this (m/s). */
export const BURST_ABOVE = 18;

/** True when this kick, throwing a man at `throwSpeed` m/s, gets the impact burst. */
export function kickBursts(move: KickMove, throwSpeed: number): boolean {
  return BURST_MOVES.has(move) || throwSpeed > BURST_ABOVE + 0.05;
}
