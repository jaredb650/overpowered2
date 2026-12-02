import { Vector3 } from 'three';
import { DevFlags } from '../core/devflags';
import type { CharacterInstance, DamageInfo } from '../core/contracts';
import type { GoreRegion } from '../characters/rig';

const point = new Vector3();
const JOINT_END = 0.25;

export const isLimbRound = (d: DamageInfo): boolean =>
  !d.vaporize && (d.type === 'bullet' || d.type === 'pellet');

/** A single charge that reaches the cut threshold can tear the segment again, but its own pellets count as one hit. */
export function limbCut(
  char: CharacterInstance, bone: number, d: DamageInfo, hit: number, pool: number, frame: number,
): GoreRegion | 'strip' | null {
  const def = char.rig.bones[bone]!;
  const distal = def.distalJoint === undefined ? undefined : char.rig.bones[def.distalJoint];
  if (!DevFlags.limbRules || !distal || !isLimbRound(d)) return def.region;

  const stripped = char.strippedLimbs?.get(bone);
  if (stripped !== undefined && (hit < pool || (d.type === 'pellet' && stripped === frame))) return null;

  const [x, y, z] = distal.offset;
  // A hit capsule reaches past either joint. Project onto the bone's own axis in its posed local frame.
  char.bones[bone]!.worldToLocal(point.copy(d.point));
  const along = (point.x * x + point.y * y + point.z * z) / (x * x + y * y + z * z);
  const distalGone = char.severed.has(distal.region);
  if (stripped !== undefined) return along > 0.5 && !distalGone ? distal.region : def.region;
  if (along <= JOINT_END) return def.region;
  if (along >= 1 - JOINT_END && !distalGone) return distal.region;
  return 'strip';
}
