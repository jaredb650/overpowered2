import { postureShape, type PostureShape } from '../../../characters/animation/postures';
import type { CharacterInstance } from '../../../core/contracts';
import { clamp } from '../../../core/math';
import { BOSSES } from './plan';
import type { ProvostActionState } from './bosses/provostMarshal';
import type { Item9State } from './troops/item9';

// Shoulder-relative hand goals in arm lengths. The animator copies the shape and
// solves the elbows, planted feet, gait and the transition to a crawl.
const pose = { ...postureShape('stand') };
function hands(
  char: CharacterInstance,
  lx: number,
  ly: number,
  lz: number,
  rx: number,
  ry: number,
  rz: number,
  rate: number,
  prone = false,
): void {
  pose.hands = 1;
  pose.x = (lx + rx) / 2;
  pose.y = (ly + ry) / 2;
  pose.z = (lz + rz) / 2;
  pose.ax = (lx - rx) / 2;
  pose.ay = (ly - ry) / 2;
  pose.az = (lz - rz) / 2;
  const anim = char.anim as { scriptPosture?(shape: PostureShape, rate: number, prone: boolean): void };
  anim?.scriptPosture?.(pose, rate, prone);
}

export const enum LoanMove {
  Hunt,
  Aim,
  Coil,
  Flight,
  Land,
  Draw,
  Strike,
  Recover,
}

export function poseItem9(char: CharacterInstance, state: Item9State, move: LoanMove): void {
  Object.assign(pose, postureShape('stand'));
  const shield = state.parts.leftArm.state !== 'destroyed';
  const armed = state.parts.rightArm.state !== 'destroyed';
  const crawl = state.parts.legs.state === 'destroyed';
  pose.head = state.parts.head.state === 'destroyed' ? 0.25 : -0.08;
  pose.flare = 0.24;
  pose.drop = 0.025;
  let ly = -0.48,
    lz = 0.53,
    ry = -0.58,
    rz = 0.58;
  if (move === LoanMove.Aim && armed) {
    pose.bend = -0.06;
    pose.roll = -0.085;
    pose.flare = 0.08;
    ry = -0.18;
    rz = 0.985;
    ly = -0.26;
  } else if (move === LoanMove.Coil || move === LoanMove.Land) {
    pose.drop = 0.17;
    pose.bend = 0.48;
    pose.head = -0.42;
    pose.flare = 0.72;
    ly = ry = -0.7;
    lz = rz = move === LoanMove.Land ? 0.44 : -0.38;
  } else if (move === LoanMove.Flight) {
    pose.bend = 0.24;
    pose.flare = 0.56;
    ly = 0.58;
    lz = 0.42;
    ry = -0.38;
    rz = -0.46;
  } else if (move === LoanMove.Draw || move === LoanMove.Strike) {
    const hit = move === LoanMove.Strike;
    pose.roll = (shield ? 1 : -1) * (hit ? -0.28 : 0.25);
    pose.bend = hit ? 0.28 : -0.15;
    pose.flare = hit ? 0.2 : 0.85;
    if (shield) {
      ly = hit ? 0.12 : 0.41;
      lz = hit ? 0.98 : -0.08;
    } else {
      ry = hit ? 0.12 : 0.41;
      rz = hit ? 0.98 : -0.08;
    }
  } else if (move === LoanMove.Recover) {
    pose.bend = 0.29;
    pose.drop = 0.08;
    ly = ry = -0.79;
    lz = rz = 0.28;
  }
  if (state.shieldActive > 0) {
    ly = -0.08;
    lz = 0.72;
  }
  if (!shield) {
    ly = -0.97;
    lz = 0.08;
  }
  if (!armed) {
    ry = -0.97;
    rz = 0.08;
  }
  hands(char, 0.02, ly, lz, -0.04, ry, rz, move === LoanMove.Strike ? 38 : 15, crawl);
}

/** Swing from his right, reverse across the player, lift overhead and drive down.
 * The baton crosses the centreline at each damage tick. The last third is recovery. */
export function poseProvost(char: CharacterInstance, action: ProvostActionState, left: number, coatOff: boolean): void {
  Object.assign(pose, postureShape('stand'));
  pose.flare = 0.4;
  if (action === 'batonTell' || action === 'batonSwing') {
    const interval = BOSSES.provost.baton.seconds / BOSSES.provost.baton.swings;
    const beat = action === 'batonTell' ? -left / interval : (BOSSES.provost.baton.seconds - left) / interval;
    const cross = (t: number) => {
      const u = clamp((beat - t + 0.29) / 0.42);
      return u * u * (3 - 2 * u);
    };
    const a = cross(0),
      b = cross(1),
      c = cross(2),
      rest = cross(2.72);
    const arc = Math.sin(Math.PI * a) + Math.sin(Math.PI * b) + Math.sin(Math.PI * c);
    pose.drop = 0.04 + 0.075 * c - 0.08 * rest;
    pose.bend = -0.14 + 0.26 * a - 0.25 * b + 0.53 * c - 0.36 * rest;
    pose.roll = -0.18 + 0.43 * a - 0.42 * b + 0.22 * c;
    pose.head = -pose.bend * 0.6;
    pose.flare = 0.88;
    hands(
      char,
      -0.18,
      -0.24,
      0.5,
      0.64 - 1.31 * a + 0.68 * b + 0.12 * rest,
      0.44 - 0.46 * a + 0.9 * b - 1.42 * c + 0.11 * rest,
      0.21 + 0.22 * a - 0.26 * b + 0.36 * c + 0.55 * arc,
      34,
    );
  } else if (
    action === 'cuffTell' ||
    action === 'cuffFly' ||
    action === 'cuffReel' ||
    action === 'lineSwingTell' ||
    action === 'lineSwing'
  ) {
    pose.bend = -0.1;
    hands(char, -0.08, action.startsWith('line') ? 0.52 : -0.15, 0.98, 0.23, -0.55, 0.29, 16);
  } else if (action === 'confiscateTell') {
    pose.bend = 0.22;
    pose.roll = -0.22;
    hands(char, -0.34, 0.18, 0.87, 0.48, 0.19, 0.52, 17);
  } else if (action === 'stagger' || action === 'respool') {
    pose.bend = 0.45;
    pose.drop = 0.13;
    pose.head = 0.22;
    hands(char, -0.13, -0.52, 0.34, 0.18, -0.86, 0.24, 11);
  } else {
    pose.bend = coatOff ? 0.15 : 0.03;
    hands(char, -0.1, -0.36, 0.44, 0.29, coatOff ? 0.13 : -0.46, 0.52, 10);
  }
}
