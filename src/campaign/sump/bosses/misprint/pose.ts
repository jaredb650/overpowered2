import * as THREE from 'three';
import { MisprintBone as B } from '../../../../characters/rig';
import type { CharacterInstance } from '../../../../core/contracts';
import type { MisprintBossController } from './controller';

const ease = THREE.MathUtils.smoothstep;

/** Campaign runs after EnemyManager's gait. Keep its planted steps on the approach,
 * then key the weight transfer, shoulders and the five extra bones to the hit clock.
 * Angles are absolute so the pose also holds on frozen frames and during death. */
export function poseMisprint(char: CharacterInstance, boss: MisprintBossController, clock: number): void {
  const b = char.bones;
  const t = boss.moveTime;
  const move = boss.currentMove;
  const pulse = (start: number, peak: number, hold: number, end: number) =>
    ease(t, start, peak) * (1 - ease(t, hold, end));
  const breath = Math.sin(clock * 3.7);
  const running = move === 'run_lope';
  const walking = running || move === 'walk' || move === 'unslung_walk';
  const step = walking ? Math.sin(clock * (running ? 11 : 8.5)) : 0;
  const low = boss.unslung ? 1 : 0;
  let sink = 0.04 + low * 0.34, pitch = 0.16 + low * 0.58 + breath * 0.035;
  let roll = 0.08 + step * 0.075, twist = step * 0.14, nod = -0.08;
  let left = -0.48 + step * 0.38, right = -0.12 - step * 0.54;
  let spread = 0.04, curl = -0.52, sweep = 0;
  let echo = 0.18 * Math.sin(clock * 5.2), claw = 0.16 * Math.sin(clock * 8);
  let trail = 0, kneel = 0;
  switch (move) {
    case 'unslung_walk':
    case 'unslung_idle':
      pitch += 0.24 + 0.02 * step;
      sink += 0.11 - 0.02 * step;
      roll += 0.07;
      right = -0.24 - 0.38 * step;
      left = -0.68 + 0.4 * step;
      break;
    case 'drop_in': {
      const slack = 1 - ease(t, 2.32, 2.82);
      const land = pulse(2.06, 2.26, 2.35, 2.9);
      pitch += slack * 0.29 + land * 0.49;
      sink += land * 0.46;
      nod += slack * 0.65 - pulse(2.36, 2.66, 2.72, 3) * 0.38;
      left += slack * 0.7;
      trail = slack * (1 - ease(t, 1.8, 2.2)) * 0.36;
      break;
    }
    case 'fist_drag_swing': {
      // The hip opens first. The long hand trails, then crosses the body.
      const load = pulse(0, 0.39, 0.44, 0.69);
      const whip = pulse(0.48, 0.7, 0.78, 1.3);
      sink += load * 0.19 + whip * (0.32 - low * 0.23);
      pitch += 0.34 * whip;
      twist += -0.95 * load + 1.06 * pulse(0.42, 0.74, 0.81, 1.28);
      right += 0.97 * load - 1.27 * whip;
      sweep = -0.45 * load + 0.48 * whip;
      roll += 0.23 * whip - 0.3 * load;
      left -= 0.66 * load;
      break;
    }
    case 'overhead_double': {
      const lift = pulse(0, 0.55, 0.68, 0.91);
      const strike = pulse(0.66, 0.9, 1.14, 1.58);
      pitch += -(0.47 + low * 0.44) * lift + (0.94 - low * 0.5) * strike;
      sink += (0.53 - low * 0.32) * strike;
      right -= 2.63 * lift + (1.18 - low * 0.56) * strike;
      left -= 2.28 * lift + (0.88 - low * 0.35) * strike;
      echo -= 1.05 * pulse(0.32, 0.82, 0.99, 1.15);
      echo += 1.17 * pulse(0.97, 1.15, 1.23, 1.6);
      break;
    }
    case 'echo_grab':
    case 'throw_held': {
      const grab = move === 'echo_grab';
      const reach = grab ? pulse(0.2, 0.5, 0.64, 1) : pulse(0.17, 0.4, 0.45, 0.9);
      const clutch = grab ? (boss.holdingTarget ? ease(t, 0.5, 0.9) : 0) : 1 - ease(t, 0.25, 0.42);
      twist -= 0.36 * reach;
      pitch += 0.53 * reach - 0.37 * clutch;
      echo += 1.14 * reach + 0.72 * clutch;
      claw -= 1.5 * clutch;
      left += 0.9 * reach;
      break;
    }
    case 'goggle_flare': {
      const brace = pulse(0, 0.39, 0.54, 0.8);
      pitch += 0.36 * brace;
      nod -= 0.48 * brace;
      sink += 0.24 * brace;
      spread += 0.35 * brace;
      break;
    }
    case 'feed_call': {
      const call = pulse(0, 0.86, 1.23, 2);
      left -= 2.05 * call;
      right -= 2.32 * call;
      nod -= 0.65 * call;
      spread += 0.35 * call;
      break;
    }
    case 'repair_stitch':
    case 'regrow_arm_l': case 'regrow_arm_r': case 'regrow_leg_l': case 'regrow_leg_r': case 'regrow_echo': {
      kneel = move === 'repair_stitch' ? pulse(0, 0.6, 1.95, 2.4) : pulse(0, 0.27, 1, 1.4);
      twist += (0.25 + 0.08 * Math.sin(39 * t)) * kneel;
      nod += 0.48 * kneel;
      curl -= 1.26 * kneel;
      break;
    }
    case 'sling_windup':
    case 'sling_fly':
    case 'sling_land': {
      const pull = move === 'sling_fly' ? 1 : move === 'sling_land' ? 1 - ease(t, 0, 0.14) : ease(t, 0, 0.88);
      const land = move === 'sling_land' ? pulse(0, 0.15, 0.26, 0.8) : 0;
      trail = pull;
      pitch += pull * 0.86 + land * 0.88;
      sink += land * 0.53;
      nod -= pull * 0.54;
      right += 0.61 * pull - 0.88 * land;
      left += 0.95 * pull - 0.62 * land;
      spread += 0.39 * pull;
      break;
    }
    case 'stagger_heavy': {
      const recoil = pulse(0, 0.13, 0.19, 1.1);
      pitch -= 0.66 * recoil;
      roll += Math.sin(t * 9) * 0.32 * recoil;
      spread += 0.53 * recoil;
      break;
    }
    case 'collapse':
    case 'haul_up':
    case 'winch_cut_feed':
    case 'winch_cut_repair':
    case 'winch_cut_tether': {
      const cut = move.startsWith('winch_cut');
      const slack = move === 'collapse' ? ease(t, 0, 0.97) : 1 - ease(t, cut ? 0.06 : 0.1, cut ? 1.26 : 1.5);
      kneel = slack;
      pitch += (0.76 - low * 0.45) * slack;
      nod += slack * 0.38;
      left -= slack * 0.26;
      right -= slack * 0.67;
      if (cut) {
        const tear = pulse(0, 0.19, 0.3, 1.3);
        roll += (move === 'winch_cut_feed' ? 0.52 : -0.44) * tear;
        pitch -= 0.74 * tear;
        if (move === 'winch_cut_feed') { left -= tear; curl -= 1.65 * tear; }
      }
      break;
    }
    case 'death_unregister': {
      const arch = pulse(0, 1.14, 1.57, 1.93);
      const rip = ease(t, 1.61, 1.86);
      const fold = ease(t, 1.9, 2.94);
      kneel = ease(t, 0.18, 0.95);
      pitch = 0.64 - arch * 1.07 + fold * 0.54;
      twist = -arch * 0.46 + rip * 0.38;
      roll = 0.13 * arch - rip * 0.32;
      nod = -0.49 * arch + fold * 0.39;
      left -= arch * 1.18;
      right -= arch * 0.52 + fold * 0.85;
      spread += arch * 0.67;
      echo = -arch + rip * 1.32;
      break;
    }
  }

  const hips = b[B.hips]!;
  const height = char.rig.bones[B.hips]!.offset[1];
  if (!walking || low) {
    const bend = Math.min(1, sink + kneel * (0.59 - sink));
    hips.position.set(0, height * (1 - bend * 0.77), 0);
    hips.rotation.set(0, 0, 0);
    const knee = Math.acos(1 - bend * 0.84);
    for (const side of [1, -1]) {
      const stride = side * step * 0.45;
      b[side > 0 ? B.thighL : B.thighR]!.rotation.set(-knee + stride + trail * 0.79, 0, side * (0.09 + bend * 0.24));
      b[side > 0 ? B.shinL : B.shinR]!.rotation.set(knee * 2 + trail * 0.41, 0, 0);
      b[side > 0 ? B.footL : B.footR]!.rotation.set(-knee - stride + trail * 0.43, 0, 0);
    }
  }
  b[B.spine]!.rotation.set(pitch * 0.62, twist * 0.55, roll * 0.58);
  b[B.chest]!.rotation.set(pitch * 0.38, twist * 0.45, roll * 0.42);
  b[B.neck]!.rotation.set(nod - pitch * 0.39, -twist * 0.55, -roll * 0.51);
  b[B.head]!.rotation.set(nod * 0.35 - pitch * 0.26, -twist * 0.36, 0);
  b[B.upperArmL]!.rotation.set(left - 0.41 * low, 0, spread, 'YXZ');
  b[B.upperArmR]!.rotation.set(right - 0.62 * low, sweep, -spread, 'YXZ');
  b[B.foreArmL]!.rotation.set(curl, -0.15, 0);
  b[B.foreArmR]!.rotation.set(curl * 0.58, 0.11, 0);
  // The fallback rig has no extra head or arm.
  b[B.echoNeck]?.rotation.set(-pitch * 0.44, 0.32 * breath, -0.14 - 0.14 * boss.damageStage);
  b[B.echoHead]?.rotation.set(0.17 * breath + boss.damageStage * 0.12, -0.46, -0.12);
  b[B.echoUpperArm]?.rotation.set(0, -echo, -0.54 - boss.damageStage * 0.18, 'YXZ');
  b[B.echoForeArm]?.rotation.set(-0.88 + claw, -0.23, -0.4);
  char.root.updateMatrixWorld(true);
}
