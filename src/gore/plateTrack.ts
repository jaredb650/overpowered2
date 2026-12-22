import * as THREE from 'three';
import type { RigDef } from '../characters/rig';
import type { CapsuleHit, CharacterInstance, CorpsePlate, DamageInfo } from '../core/contracts';
import { nextCapsuleHit } from './raycast';
import { raySkin } from './surface';
import type { WoundPlanner } from './wounds';

const start = new THREE.Vector3();
const ray = new THREE.Raycaster();
const contacts: THREE.Intersection[] = [];

/** A metal impact is plate-local. Find the first triangle of the posed body on the same
 * line, respecting severed pieces, empty space under an overhang and the world stop. */
export function underPlate(
  mesh: THREE.SkinnedMesh, rig: RigDef, skip: Uint8Array | null, d: DamageInfo,
): CapsuleHit | null {
  if (!mesh?.isSkinnedMesh) return null;
  const inset = 0.02;
  const limit = Math.min(0.34 * rig.height / 1.85, d.trackLimit ?? Infinity);
  if (limit <= 0) return null;
  start.copy(d.point).addScaledVector(d.dir, -inset);
  const hit = nextCapsuleHit();
  if (!raySkin(mesh, rig, skip, start, d.dir, limit + inset, hit)) return null;
  hit.distance = Math.max(0, hit.distance - inset);
  return hit;
}

export function onSkin(d: DamageInfo, hit: CapsuleHit): DamageInfo {
  return {
    ...d, point: hit.point, bone: hit.bone, region: hit.region, surface: hit.surface,
    trackLimit: d.trackLimit === undefined ? undefined : Math.max(0, d.trackLimit - hit.distance),
  };
}

/** A through round may also cross a carrier between an arm and the chest, or the back
 * plate beyond the exit. Test drawn metal in both directions (some shells face out only).
 * Never charge the victim twice, nor drill the entry piece a second time. */
export function crossPlates(
  char: CharacterInstance, plates: readonly CorpsePlate[] | undefined, entry: number | undefined,
  d: DamageInfo, wounds: Pick<WoundPlanner, 'exitPlaced' | 'exitPoint'>,
): void {
  if (!plates?.length || !wounds.exitPlaced || d.vaporize || (d.type !== 'bullet' && d.type !== 'pellet')) return;
  if (!(d.pierces || d.armorPiercing || d.load === 'ap' || d.load === 'api' || d.load === 'flechette' ||
      d.armour === 'heavy' || (entry !== undefined && entry >= 0))) return;
  const length = Math.min(d.trackLimit ?? Infinity,
    start.subVectors(wounds.exitPoint, d.point).dot(d.dir) + 0.3 * char.rig.height / 1.85);
  if (length <= 0) return;
  ray.far = length;
  for (const plate of plates) {
    if (plate.part === entry || !plate.pierce || plate.hp <= 0 || !plate.mesh.visible ||
        plate.mesh.parent !== char.bones[plate.bone]) continue;
    ray.set(d.point, d.dir);
    plate.mesh.raycast(ray, contacts);
    if (!contacts.length) {
      ray.ray.origin.addScaledVector(d.dir, length);
      ray.ray.direction.negate();
      plate.mesh.raycast(ray, contacts);
    }
    if (contacts.length) {
      const point = contacts[0]!.point;
      contacts.length = 0;
      plate.pierce(point, d);
    }
  }
}
