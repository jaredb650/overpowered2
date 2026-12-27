import * as THREE from 'three';
import { CG, type CharacterInstance, type PhysicsSystem } from '../../core/contracts';
import { HumanoidBone as B, type BoneDef } from '../rig';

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

/** Radians per second a lying man's leg takes to go to the wall's other side. Rolling over with his feet at one, it did so in a frame. */
const LEG_TURN = 5;
const turns = new WeakMap<CharacterInstance, THREE.Quaternion[]>();
function turnsOf(char: CharacterInstance): THREE.Quaternion[] {
  let t = turns.get(char);
  if (!t) turns.set(char, t = Array.from({ length: 6 }, () => new THREE.Quaternion()));
  return t;
}

/** Animated bones have no colliders. Keep the torso on the root's side of nearby surfaces, then
 * bend each arm and leg along the wall, shoulder to hand and hip to toe, without scaling bones. */
export function constrainPose(physics: PhysicsSystem, char: CharacterInstance, extended: boolean, dt = 1 / 60): void {
  // Only a man lying down: a monster getting up, or pinned, keeps the legs it had.
  const lying = char.anim.prone === true;
  if (!lying) turns.delete(char);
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
    // Level for a body lower than the sphere is wide: swept down it met the floor before the wall, and lost the wall.
    reach.y = Math.max(0, reach.y);
    if (reach.lengthSq() < 1e-6) continue;
    const hit = physics.sweepCapsule(origin, r, 0, reach, CG.World, false);
    if (!hit || hit.normal.y > 0.6) continue;
    const push = -reach.dot(hit.normal) * (1 - hit.fraction);
    if (push <= 0) continue;
    tangent.copy(hit.normal).applyQuaternion(rotation.copy(root.quaternion).invert());
    hips.position.addScaledVector(tangent, push + 0.005);
    hips.updateWorldMatrix(false, true);
  }
  const eased = lying ? turnsOf(char) : null;
  for (const i of limbs) {
    const def = rig.bones[i]!;
    if (!def.hit || char.severed.has(def.region)) continue;
    const bone = bones[i]!;
    const blocked = alongWall(physics, char, i, bone, def.hit);
    const was = i >= B.thighL ? eased?.[i - B.thighL] : undefined;
    if (was) {
      if (!blocked) rotation.identity();
      rotation.copy(was.rotateTowards(rotation, LEG_TURN * dt));
    } else if (!blocked) continue;
    const end = was && i !== B.footL && i !== B.footR ? bones[i + 1] : undefined;
    const low = end ? feet.y + Math.max(0, Math.min(end.matrixWorld.elements[13]! - feet.y, def.hit.radius)) : 0;
    bone.quaternion.premultiply(rotation);
    bone.updateWorldMatrix(false, true);
    if (end) swingUp(bone, end, low);
  }
}

/** Turns `joint` until `end`, the next one down the limb, is no lower than `floor`. World matrices in and out. */
export function swingUp(joint: THREE.Bone, end: THREE.Bone, floor: number): void {
  if (end.matrixWorld.elements[13]! >= floor) return;
  origin.setFromMatrixPosition(joint.matrixWorld);
  reach.setFromMatrixPosition(end.matrixWorld).sub(origin);
  const length = reach.length(), flat = Math.hypot(reach.x, reach.z);
  if (flat < 1e-4) return;
  const y = Math.max(-1, Math.min(1, (floor - origin.y) / length));
  const out = Math.sqrt(1 - y * y) / flat;
  tangent.set(reach.x * out, y, reach.z * out);
  parent.setFromRotationMatrix(joint.parent!.matrixWorld).invert();
  joint.quaternion.premultiply(rotation.setFromUnitVectors(reach.divideScalar(length).applyQuaternion(parent), tangent.applyQuaternion(parent)));
  joint.updateMatrixWorld(true);
}

/** Leaves in `rotation` the turn, in its parent's frame, that lays a limb along the wall it runs into. False if it meets none. */
function alongWall(physics: PhysicsSystem, char: CharacterInstance, i: number, bone: THREE.Bone, shape: NonNullable<BoneDef['hit']>): boolean {
  const { root } = char;
  const feet = root.position;
  origin.setFromMatrixPosition(bone.matrixWorld);
  reach.fromArray(shape.to).applyMatrix4(bone.matrixWorld).sub(origin);
  const length = reach.length();
  if (length < 1e-4) return false;
  const hit = physics.sweepCapsule(origin, shape.radius, 0, reach, CG.World, false);
  if (!hit || (hit.normal.y > 0.65 && hit.point.y <= feet.y + 0.05)) return false;
  const n = hit.normal;
  const into = reach.dot(n);
  if (into >= 0) return false;
  // Keep the available part of the normal component. Put the rest of the length along the surface.
  const normal = Math.min(0, into * hit.fraction + 0.006);
  tangent.copy(reach).addScaledVector(n, -into);
  if (tangent.lengthSq() < 1e-6) {
    if (Math.abs(n.y) < 0.9) tangent.set(0, -1, 0);
    else tangent.set(0, 0, 1);
    tangent.projectOnPlane(n);
  }
  tangent.setLength(Math.sqrt(Math.max(0, length * length - normal * normal)));
  // Down a wall only as far as the floor, and the rest of the way along its foot: a man lying with a leg at a wall had
  // it turned straight down through the floor. Square on to it, the limb goes to its own side.
  const room = Math.max(0, origin.y - feet.y - shape.radius);
  const level = Math.hypot(n.x, n.z);
  if (tangent.y < -room && level > 0.5) {
    const run = Math.sqrt(tangent.lengthSq() - room * room);
    const outward = (char.rig.bones[i]!.region.endsWith('L') ? 1 : -1) * (n.z * Math.cos(root.rotation.y) + n.x * Math.sin(root.rotation.y));
    const way = tangent.x * n.z - tangent.z * n.x + 0.2 * length * outward >= 0 ? 1 : -1;
    tangent.set(way * run * n.z / level, -room, -way * run * n.x / level);
  }
  tangent.addScaledVector(n, normal);
  parent.setFromRotationMatrix(bone.parent!.matrixWorld).invert();
  rotation.setFromUnitVectors(reach.normalize().applyQuaternion(parent), tangent.normalize().applyQuaternion(parent));
  return true;
}
