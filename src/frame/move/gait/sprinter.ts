/**
 * Sprinter Legs gait plug-in: light, snappy reverse-jointed stride with rapid acceleration,
 * crisp braking, elevated air control, and quick leg turning.
 * Pairs with `legsSprinter` stats in `loadout.ts` (walk ×1.30, jet launch ×1.6, stomp ×0.6, leg armour ×0.7).
 */
import { clamp, wrapAngle } from '../../../core/math';
import { FRAME } from '../../data';
import type { WalkerIntent } from '../../controller';
import type { GaitPlugin, MoveState } from './types';
import { walkLegs } from './walker';

const RESPONSE = { accel: 1.55, brake: 1.35, air: 0.86 };
const TURN_RATE_MULT = 1.35;
const TURN_WALK_MULT = 1.5;

export const SPRINTER_GAIT: GaitPlugin = {
  kind: 'sprinter',
  stepHeight: FRAME.body.step,
  minWalkY: FRAME.body.minWalkY,

  turn(s: MoveState, h: number, intent: WalkerIntent): boolean {
    const T = FRAME.turn;
    const off = wrapAngle(intent.viewYaw - s.legYaw);
    if (s.free) {
      s.legYaw = wrapAngle(s.legYaw + off * (1 - Math.exp(-T.free * TURN_RATE_MULT * s.turnScale * h)));
      s.viewYaw = intent.viewYaw;
    } else {
      const over = Math.abs(off) - T.arc;
      const moving = s.grounded && (intent.moveX !== 0 || intent.moveZ !== 0);
      const rate = over > 0
        ? Math.min(over, T.rate * TURN_RATE_MULT * s.turnScale * h)
        : moving ? Math.min(Math.abs(off), T.walking * TURN_WALK_MULT * s.turnScale * h) : 0;
      s.legYaw = wrapAngle(s.legYaw + Math.sign(off) * rate);
      s.viewYaw = wrapAngle(s.legYaw + clamp(wrapAngle(intent.viewYaw - s.legYaw), -T.arc, T.arc));
    }
    return true;
  },

  walk(s: MoveState, h: number, intent: WalkerIntent): boolean {
    return walkLegs(s, h, intent, RESPONSE);
  },
};
