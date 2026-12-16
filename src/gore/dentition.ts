import * as THREE from 'three';
import { FacePart } from '../characters/anatomy/build';
import { GAPE, TEETH } from '../characters/anatomy/teeth';
import type { CharacterInstance, FaceFit } from '../core/contracts';

const delta = new THREE.Vector3();
const centre = new THREE.Vector3();
const c = Math.cos(GAPE), sn = Math.sin(GAPE);

/** Test the actual arch, including the hinged lower row. The middle of the mark
 * removes crowns. Its fringe chips them or breaks an already damaged crown. */
export function strikeTeeth(char: CharacterInstance, fit: FaceFit, start: THREE.Vector3, direction: THREE.Vector3,
  radius: number, reach: number): number {
  const s = fit.scale, gone = char.organsGone ?? 0;
  const old = char.missingTeeth ?? 0, cracked = char.chippedTeeth ?? 0;
  let missing = 0, chips = 0;
  const core = Math.min(0.017 * s, 0.45 * radius + 0.001 * s);
  for (const tooth of TEETH) {
    const bit = 1 << tooth.id;
    if ((old & bit) || (tooth.lower && (gone & (1 << FacePart.jaw)))) continue;
    centre.set(tooth.x * s, fit.mouthY + tooth.y * s, fit.mouthZ + tooth.z * s);
    if (tooth.lower && (gone & (1 << FacePart.gape))) {
      const y = (tooth.y - 0.05) * s, z = (tooth.z + 0.092) * s;
      centre.y += (c - 1) * y - sn * z;
      centre.z += sn * y + (c - 1) * z;
    }
    delta.subVectors(centre, start);
    const along = delta.dot(direction);
    if (along < -0.004 * s || along > reach) continue;
    delta.addScaledVector(direction, -along);
    delta.y = Math.sign(delta.y) * Math.max(0, Math.abs(delta.y) - 0.0038 * s);
    const distance = delta.length();
    if (distance > core + 0.0058 * s) continue;
    if (distance <= core || (cracked & bit)) missing |= bit;
    else chips |= bit;
  }
  if (missing || chips) char.damageTeeth?.(missing, chips);
  return missing | chips;
}
