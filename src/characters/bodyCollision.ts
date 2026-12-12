import * as THREE from 'three';
import { CG, type PhysicsSystem, type RayHit } from '../core/contracts';

const center = new THREE.Vector3();
const motion = new THREE.Vector3();
const remaining = new THREE.Vector3();
const down = new THREE.Vector3(0, -1, 0);
const floor: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };
const skin = 0.012;

/** Feet are the animation origin. Leave stair clearance while walking, but sweep down to the soles in flight. */
export function sweepBody(physics: PhysicsSystem, feet: THREE.Vector3, height: number, delta: THREE.Vector3, step = 0) {
  if (!physics?.sweepCapsule || delta.lengthSq() < 1e-12) return null;
  const half = (height - step) * 0.5;
  const radius = Math.min(height * 0.17, half);
  center.set(feet.x, feet.y + step + half, feet.z);
  return physics.sweepCapsule(center, radius, half - radius, delta, CG.World, false);
}

/** Vertical room above the head at the intended landing spot, including indoor drop entrances. */
export function clearRise(physics: PhysicsSystem, feet: THREE.Vector3, height: number, rise: number): number {
  const radius = height * 0.17;
  center.set(feet.x, feet.y + height - radius, feet.z);
  const hit = physics?.sweepCapsule?.(center, radius, 0, motion.set(0, rise, 0), CG.World, false);
  return hit ? Math.max(0, rise * hit.fraction - skin) : rise;
}

/** Move up to contact, then slide the remainder along the surface. Sweep that too, for inside corners. */
export function slideBody(physics: PhysicsSystem, feet: THREE.Vector3, height: number, delta: THREE.Vector3, step: number): boolean {
  const hit = sweepBody(physics, feet, height, delta, step);
  if (!hit) return false;
  const fraction = Math.max(0, hit.fraction - skin / delta.length());
  remaining.copy(delta).multiplyScalar(1 - fraction);
  delta.multiplyScalar(fraction);
  const n = hit.normal;
  const horizontal = n.x * n.x + n.z * n.z;
  if (horizontal < 1e-5) return true;
  const into = (remaining.x * n.x + remaining.z * n.z) / horizontal;
  remaining.x -= n.x * into;
  remaining.z -= n.z * into;
  const next = sweepBody(physics, motion.addVectors(feet, delta), height, remaining, step);
  delta.addScaledVector(remaining, next ? Math.max(0, next.fraction - skin / remaining.length()) : 1);
  return true;
}

/** Pick a reachable place for the clip to finish, before releasing the physical body. A ray from the
 * hips prevents even a clear destination across a thin partition from being considered. */
export function placeRecovery(physics: PhysicsSystem, hips: THREE.Vector3, height: number, out: THREE.Vector3): boolean {
  if (!physics?.overlapCapsule || !physics.raycastInto) return true;
  const dx = out.x - hips.x, dz = out.z - hips.z;
  const radius = height * 0.17;
  const half = (height - 0.06) / 2;
  for (let i = 0; i < 20; i++) {
    // Try the keyed position, then back toward the hips. Against a wall or under a desk,
    // look for clear space on this side, within the span of the fallen body.
    const angle = (i % 8) * Math.PI / 4;
    const reach = i < 12 ? 0.38 : 0.8;
    const x = hips.x + (i < 4 ? dx * (1 - i / 3) : Math.cos(angle) * reach);
    const z = hips.z + (i < 4 ? dz * (1 - i / 3) : Math.sin(angle) * reach);
    motion.set(x - hips.x, 0, z - hips.z);
    if (motion.lengthSq() > 1e-6 && physics.sweepCapsule(hips, 0.05, 0, motion, CG.World)) continue;
    center.set(x, hips.y + 0.05, z);
    if (!physics.raycastInto(center, down, height * 0.8, CG.World, floor) || floor.normal.y < 0.55 || floor.distance <= 0) continue;
    const y = floor.point.y;
    center.y = y + half + 0.06;
    if (physics.overlapCapsule(center, radius, half - radius, CG.World)) continue;
    out.set(x, y, z);
    return true;
  }
  return false;
}
