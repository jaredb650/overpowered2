/**
 * The katana's stab run into a body (owner, 2026-12-05: "an actual thrust: you're stabbing through them and you pull your
 * blade out of them"). Melee hides most of the blade inside the body it met (Rig.setSink), and at the pull-out blood comes
 * out of the wound along the blade's line with a wet tear, and the blade comes back bloodier.
 *
 * Every time here is a share of the stab move, so the clip's own timing (models/swordClip.ts: the thrust out, held, ripped
 * back) can be matched by changing three numbers in this one place. The flurry's last stab and the cleave in the floor keep
 * Melee's SINK.
 */
import { clamp } from '../../core/math';

export const STAB_SINK = {
  /**
   * Metres of the 0.86 m blade hidden in a body the stab hit, and one it killed: most of it, the guard and a hand's width of
   * steel left in view.
   */
  hit: 0.6,
  kill: 0.7,
  /** Share of the move the blade takes to go all the way in, from the frame it meets the body: fast, slowing as it buries. */
  enter: 0.08,
  /** Share of the move up to which it stays in (the plan's "held out", 110 to 190 ms of 260). */
  hold: 0.73,
  /** Share of the move by which it is all the way out: ripped back, quick (190 to 234 ms of 260). */
  withdraw: 0.9,
  /** The pull-out. Blood out of the wound back along the blade (fx.bloodJet intensity), on a hit and on a kill. */
  spurt: { hit: 0.75, kill: 1.15 },
  /** Its sound: a wet blade drawn out of a body (the takedown knife's, catalog `exec_knife_rip`), and how loud. */
  sound: 'exec_knife_rip',
  volume: { hit: 0.55, kill: 0.75 },
  /** Blood the blade comes out with (Rig.spatter, blade): on top of what every blow of a blade leaves. */
  blade: { hit: 0.3, kill: 0.55 },
} as const;

/**
 * Metres of blade hidden `share` of the way through a stab that met a body `depth` metres deep at share `at`: in over
 * `enter`, held to `hold`, out by `withdraw`. A body met late still takes the blade all the way in before it comes out.
 */
export function stabSinkDepth(depth: number, at: number, share: number): number {
  if (depth <= 0 || share < at) return 0;
  const S = STAB_SINK;
  const going = S.enter > 0 ? clamp((share - at) / S.enter, 0, 1) : 1;
  const hold = Math.max(S.hold, at + S.enter);
  const end = Math.max(S.withdraw, hold);
  const left = share <= hold ? 1 : end > hold ? clamp(1 - (share - hold) / (end - hold), 0, 1) : 0;
  // In fast and slowing (out-quad); out slow to start, then yanked, then settling (smoothstep).
  return depth * (1 - (1 - going) * (1 - going)) * (left * left * (3 - 2 * left));
}

/** The share of the move at which the blade starts out of a body it met at share `at`: where the pull-out's blood goes. */
export function stabPullAt(at: number): number {
  return Math.max(STAB_SINK.hold, at + STAB_SINK.enter);
}
