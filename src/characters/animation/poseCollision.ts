import * as THREE from 'three';
import { CG, type CharacterInstance, type PhysicsSystem } from '../../core/contracts';
import { HumanoidBone as B } from '../rig';

const origin = new THREE.Vector3();
const reach = new THREE.Vector3();
const tangent = new THREE.Vector3();
const rotation = new THREE.Quaternion();
const parent = new THREE.Quaternion();
const trunk = [B.hips, B.chest, B.head];
const limbs = [
  B.upperArmL, B.foreArmL, B.handL, B.upperArmR, B.foreArmR, B.handR,
  B.thighL, B.shinL, B.footL, B.thighR, B.shinR, B.footR,
];

/** Animated bones have no colliders. Keep the torso on the root's side of nearby surfaces, then
 * bend each arm and leg along the wall, shoulder to hand and hip to toe, without scaling bones. */
export function constrainPose(physics: PhysicsSystem, char: CharacterInstance, extended: boolean): void {
  if (!physics?.sweepCapsule || !physics.overlapCapsule) return;
  const { root, bones, rig } = char;
  if (rig?.bones?.[B.footR]?.name !== 'footR') return;
  const feet = root.position;
  const h = rig.height;
  origin.set(feet.x, feet.y + h * 0.55, feet.z);
  // A single empty-space check skips all the bone work for an ordinary upright pose.
  if (!extended && !physics.overlapCapsule(origin, h * 0.53, 0, CG.World)) return;
  root.updateWorldMatrix(true, false);
  const hips = bones[B.hips]!;
  hips.updateWorldMatrix(false, true);
  for (const i of trunk) {
    const def = rig.bones[i]!;
    if (!def.hit || char.severed.has(def.region)) continue;
    const r = def.hit.radius + (i === B.head ? 0 : h * 0.04);
    reach.fromArray(def.hit.to).lerp(tangent.fromArray(def.hit.from), 0.5).applyMatrix4(bones[i]!.matrixWorld);
    origin.set(feet.x, Math.max(feet.y + r + 0.02, Math.min(feet.y + h - r, reach.y)), feet.z);
    reach.sub(origin);
    if (reach.lengthSq() < 1e-6) continue;
    const hit = physics.sweepCapsule(origin, r, 0, reach, CG.World, false);
    if (!hit || hit.normal.y > 0.6) continue;
    const push = -reach.dot(hit.normal) * (1 - hit.fraction);
    if (push <= 0) continue;
    tangent.copy(hit.normal).applyQuaternion(rotation.copy(root.quaternion).invert());
    hips.position.addScaledVector(tangent, push + 0.005);
    hips.updateWorldMatrix(false, true);
  }
  for (const i of limbs) {
    const def = rig.bones[i]!;
    if (!def.hit || char.severed.has(def.region)) continue;
    const bone = bones[i]!;
    origin.setFromMatrixPosition(bone.matrixWorld);
    reach.fromArray(def.hit.to).applyMatrix4(bone.matrixWorld).sub(origin);
    const length = reach.length();
    if (length < 1e-4) continue;
    const hit = physics.sweepCapsule(origin, def.hit.radius, 0, reach, CG.World, false);
    if (!hit || (hit.normal.y > 0.65 && hit.point.y <= feet.y + 0.05)) continue;
    const n = hit.normal;
    const into = reach.dot(n);
    if (into >= 0) continue;
    // Keep the available part of the normal component. Put the rest of the length along the surface.
    const normal = Math.min(0, into * hit.fraction + 0.006);
    tangent.copy(reach).addScaledVector(n, -into);
    if (tangent.lengthSq() < 1e-6) {
      if (Math.abs(n.y) < 0.9) tangent.set(0, -1, 0);
      else tangent.set(0, 0, 1);
      tangent.projectOnPlane(n);
    }
    tangent.setLength(Math.sqrt(Math.max(0, length * length - normal * normal))).addScaledVector(n, normal);
    parent.setFromRotationMatrix(bone.parent!.matrixWorld).invert();
    rotation.setFromUnitVectors(reach.normalize().applyQuaternion(parent), tangent.normalize().applyQuaternion(parent));
    bone.quaternion.premultiply(rotation);
    bone.updateWorldMatrix(false, true);
  }
}
