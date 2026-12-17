/**
 * Rapier switches contacts on a joint for the entire pair of bodies. A chest owns the neck as
 * well, and its broad world capsule covers both shoulder pivots. Keep the joint mobile by
 * excluding just those shared surfaces from the solver. All ordinary collision groups stay
 * intact so queries, cover, the crowd and the switch out of living() behave as before.
 */
import { HumanoidBone as H, type RigDef } from '../characters/rig';
import { groups } from '../physics/Physics';

export function humanChain(rig: RigDef): boolean {
  return rig.bones[H.upperArmL]?.name === 'upperArmL' && rig.bones[H.footR]?.name === 'footR';
}

export function shoulder(bone: number): boolean {
  return bone === H.upperArmL || bone === H.upperArmR;
}

/** These meet even if the last animated frame starts with a tucked chin or folded arms. */
export function protectedPair(a: number, b: number): boolean {
  const lo = Math.min(a, b),
    hi = Math.max(a, b);
  return lo <= H.head && hi >= H.head && hi <= H.handR;
}

const NORMAL = 1;
const ARM = 2;
const HEAD = 4;
const CHEST = 8;
const ORDINARY = groups(NORMAL, 0xffff);

/** The same upper arm still meets another body's *outer* chest. Equal-width tags mean
 * each distinct tag has at least one bit outside the other. There are 220 before reuse.
 * A reused tag still gets the inner shoulder contact. No world group bits are reserved. */
const tags: number[] = [];
for (let i = 4; i < 16; i++)
  for (let j = 4; j < i; j++)
    for (let k = 4; k < j; k++) {
      tags.push((1 << i) | (1 << j) | (1 << k));
    }

export function socketGroups(bone: number, uid: number): number {
  const tag = tags[uid % tags.length]!;
  if (shoulder(bone)) return groups(ARM | tag, 0xffff);
  // Forearms and gloves also touch the corners of the vest. The ordinary
  // bit keeps the chest's broad capsule active for them as well.
  if (bone >= H.foreArmL && bone <= H.handR) return groups(NORMAL | ARM, 0xffff);
  if (bone === H.head) return groups(HEAD | tag, 0xffff);
  if (bone === H.neck) return groups(NORMAL, ~(HEAD | tag));
  if (bone === H.chest) return groups(CHEST, ~(ARM | tag));
  return ORDINARY;
}

/** The rounded vest catches the sleeves and hands where the world capsule curves away. */
export const RIB_GROUPS = groups(NORMAL, ARM);
export const CHIN_GROUPS = groups(NORMAL, CHEST);
