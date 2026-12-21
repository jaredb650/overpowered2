/**
 * Pile-Driver Legs gait plug-in: heavy, planted, methodical siege stride with weighty inertia
 * and deliberate hydraulic hip turning.
 * Pairs with `legsHeavy` stats in `loadout.ts` (walk ×0.75, jet launch ×0.5, stomp ring ×1.5,
 * damage/push ×2.2, leg armour ×1.6, knockback-immune).
 */
import { clamp, wrapAngle } from '../../../core/math';
import { FRAME } from '../../data';
import type { WalkerIntent } from '../../controller';
import type { GaitPlugin, MoveState } from './types';
import { walkLegs } from './walker';

const RESPONSE = { accel: 0.72, brake: 0.85, air: 0.35 };
const TURN_RATE_MULT = 0.85;
const TURN_WALK_MULT = 0.8;

export const HEAVY_GAIT: GaitPlugin = {
  kind: 'heavy',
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
