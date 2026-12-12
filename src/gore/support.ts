import * as THREE from 'three';
import { CG, type PhysicsSystem, type RayHit } from '../core/contracts';

const down = new THREE.Vector3(0, -1, 0);
const hit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };

/** Includes the fixed capsules of a corpse heap. Flying bodies must not hold a piece up. */
export function supported(physics: PhysicsSystem, p: THREE.Vector3, reach: number): boolean {
  return physics.raycastInto(p, down, reach, CG.World | CG.Ragdoll, hit, physics.R.QueryFilterFlags.EXCLUDE_DYNAMIC);
}
