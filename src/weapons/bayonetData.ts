/**
 * The Furrow's bayonet (docs/proposals/furrow-rifle.md section 4): pure constants, read by the model (viewmodels/models/furrow.ts)
 * and the logic (weapons/bayonet.ts). Seconds, metres, radians, damage and push as the rest of the game counts them.
 */
export const BAYONET = {
  /** Seconds of F held at which the charge is armed. Let go sooner and it is a stab. */
  armAt: 0.35,
  /** The ring fills from here to armAt, so a tap never flashes it. */
  ringFrom: 0.12,
  stab:  { seconds: 0.34, impactAt: 0.06, liveEnd: 0.14, cooldown: 0.08, reach: 2.1, cone: 0.30, width: 0.25,
           damage: 150, force: 120, hitStop: 0.05, killStop: 0.08, shake: 0.30 },
  /** A tap on a man on the floor: the stomp's kill, done with the blade. */
  floor: { seconds: 0.42, impactAt: 0.14, damage: 1000, force: 150 },
  lunge: { speed: 24, lockSpeed: 28, seconds: 0.22, lockRange: 7, lockCone: 0.9, stop: 1.2, keep: 12.5,
           reach: 2.3, cone: 0.35, width: 0.30, damage: 600, force: 300, liveAfter: 0.06,
           hitRecover: 0.20, missRecover: 0.30, hitStop: 0.09, shake: 0.5, fov: 7 },
  carry: { seconds: 0.35, ahead: 0.55, throwSpeed: 6, pinWall: 1.2 },
  /** Extra reach of both with the long barrel fitted. */
  longReach: 0.16,
} as const;
