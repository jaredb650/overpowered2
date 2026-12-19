/**
 * The Furrow's bayonet (docs/proposals/furrow-rifle.md section 4): pure constants, read by the model (viewmodels/models/furrow.ts)
 * and the logic (weapons/bayonet.ts). Seconds, metres, radians, damage and push as the rest of the game counts them.
 */
import { HOLD_THRESHOLD } from './melee/data';

export const BAYONET = {
  switchHold: 0.3,
  readyTime: 0.22,
  chainGrace: 0.46,
  buffer: 0.18,
  /** Maximum view-space depth of the struck body's centre while the blade is in. */
  embedDepth: 1.36,
  /** Minimum steel hidden at full drive. The depth mask can hide more on a close target. */
  sink: 0.21,
  /** Shares of each clip where a successful thrust starts to withdraw and comes free. */
  pull: { stab: [0.56, 0.80], stab2: [0.55, 0.78], drive: [0.55, 0.74], lunge: [0.74, 0.96], floor: [0.58, 0.82] },
  check: { seconds: 0.36, live: 0.15, counter: 0.85, load: 0.09 },
  /** Seconds to full power. The sword tap threshold starts a heavy. */
  armAt: 0.35,
  /** Seconds held before a tap becomes a heavy attack. */
  heavyAt: HOLD_THRESHOLD,
  stab:  { seconds: 0.34, impactAt: 0.06, liveEnd: 0.14, reach: 2.1, cone: 0.30, width: 0.25,
           damage: 150, force: 120, hitStop: 0.05, killStop: 0.08, shake: 0.30 },
  stab2: { seconds: 0.29, impactAt: 0.075, liveEnd: 0.14, reach: 2.2, cone: 0.34, width: 0.25,
           damage: 175, force: 65, hitStop: 0.04, killStop: 0.06, shake: 0.32 },
  hook: { seconds: 0.38, impactAt: 0.12, liveEnd: 0.19, reach: 2.05, cone: 1.95, width: 0.28, targets: 3, sideDeg: 14,
          damage: 130, force: 165, hitStop: 0.045, killStop: 0.065, shake: 0.26 },
  heavyHook: { seconds: 0.5, impactAt: 0.14, liveEnd: 0.22, reach: 2.4, cone: 2.35, width: 0.34,
               minDamage: 208, damage: 320, force: 290, hitStop: 0.065, killStop: 0.085, shake: 0.46 },
  drive: { seconds: 0.48, impactAt: 0.15, liveEnd: 0.23, reach: 2.6, cone: 0.43, width: 0.28,
           damage: 340, force: 320, hitStop: 0.07, killStop: 0.095, shake: 0.42 },
  /** A tap on a man on the floor: the stomp's kill, done with the blade. */
  floor: { seconds: 0.42, impactAt: 0.14, damage: 1000, force: 150 },
  lunge: { clip: 0.48, minSpeedShare: 0.6, speed: 24, lockSpeed: 28, seconds: 0.22, lockRange: 7, lockCone: 0.9, stop: 1.2, keep: 12.5,
           reach: 2.3, cone: 0.35, width: 0.30, damage: 600, force: 300, liveAfter: 0.06,
           hitRecover: 0.20, missRecover: 0.30, hitStop: 0.09, shake: 0.5, fov: 7 },
  carry: { ahead: 0.22, slip: 1.5, throwSpeed: 6, pinWall: 1.2 },
  /** Extra reach with the long barrel fitted. */
  longReach: 0.16,
} as const;
