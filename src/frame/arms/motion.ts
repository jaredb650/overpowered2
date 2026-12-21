import type { ArmSide } from '../loadout';
import { ease, type ArmStrike } from '../strike';
import type { Arm } from './types';

export const stakeStroke = {
  pile: { depth: -6.4, hold: 0.125, pull: 0.52, duration: 0.68 },
  jab: { depth: -0.85, hold: 0.048, pull: 0.18, duration: 0.24 },
} as const;

export const cuts = ['slash', 'return', 'split', 'impale'] as const;

/** Sample the same arm and waist tracks locally and on the remote puppet.
 * The sword crosses on the lunge clock. The stake starts its drive on contact. */
export function armStrike(arm: Arm, side: ArmSide, move: ArmStrike, elapsed: number, duration: number,
  contact = 0, landed = false): void {
  const s = side === 'left' ? -1 : 1;
  const overhead = move === 'split';
  const reverse = move === 'return';
  const cut = overhead || reverse || move === 'slash' || move === 'wave';
  const after = elapsed - contact;
  const swing = contact ? ease((elapsed / contact - 0.38) / 0.62) : 1;
  const settle = 1 - ease((after - 0.08) / (duration - contact - 0.08));
  const wind = 1 - swing;
  const drive = move === 'guard' ? 1 : swing * settle;
  const through = ease(after / 0.09) * (landed ? 0.36 : 1) * settle;
  arm.stance?.(move, wind, drive, through);
  if (cut) {
    const yaw = overhead ? 0.21 * settle : (reverse ? -1 : 1) * (-1.11 * wind + 1.06 * through) + 0.26 * drive;
    const pitch = overhead ? 0.93 * wind - 0.34 * drive - 0.32 * through
      : reverse ? -0.5 * wind + 0.39 * through : 0.18 * wind - 0.23 * through;
    const roll = overhead ? -0.12 : reverse ? -0.93 : 1.18;
    arm.setPose?.(s * yaw, pitch, s * roll * settle, -drive + through * 0.76);
  } else if (move === 'impale') {
    const push = 1 - ease((elapsed - 0.23) / 0.15);
    arm.setPose?.(s * 0.21 * push, -0.13 * push, 0, -1.24 * push);
  } else if (move === 'guard' || move === 'bash') {
    const bash = move === 'bash' ? drive : 0;
    arm.setPose?.(s * (0.55 - 0.29 * bash), 0.08 - 0.19 * bash, 0, 0.35 - 1.24 * bash);
  } else {
    // Hold the ram at the stop before pulling the heavy shaft back under hydraulic pressure.
    const stroke = stakeStroke[move === 'pile' ? 'pile' : 'jab'];
    arm.recoil(stroke.depth * (1 - ease((after - stroke.hold) / stroke.pull)));
    arm.setPose?.(s * 0.2 * drive, -0.12 * drive + 0.19 * through, 0, 0);
  }
}
