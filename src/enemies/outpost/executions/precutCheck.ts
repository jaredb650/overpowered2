/**
 * The precut check for the scene tests (no browser): how far a scene's man has moved by the kill since its precut, as gore
 * measures it (`poseMoved`, metres). Gore takes the precut only within `KatanaSlice.poseSlack` (2 cm); past it the kill
 * frame cuts him afresh and the precut was wasted. He is played on a stand-in Trooper rig through the animator with the
 * scene's own posture keys (his tremble, bend, head and hands), at 60 frames a second.
 */
import * as THREE from 'three';
import { HumanoidAnimator } from '../../../characters/animation/HumanoidAnimator';
import { postureShape, type PostureShape } from '../../../characters/animation/postures';
import { archetypeById, rigFor } from '../../../characters/archetypes';
import type { CharacterInstance } from '../../../core/contracts';
import type { EnemyId } from '../../../core/gameplay';
import { poseMoved } from '../../../gore/sliced';
import type { ExecScene } from './scene';

/** Metres he moved between `precutAt` and `killAt`, the scene's posture keys played from a settled `body` posture. */
export function precutDrift(scene: ExecScene, body: 'stand' | 'kneel', precutAt: number, killAt: number, type: EnemyId = 'trooper'): number {
  const def = archetypeById(type);
  const rig = rigFor(def);
  const root = new THREE.Group();
  new THREE.Scene().add(root);
  const bones = rig.bones.map(() => new THREE.Bone());
  rig.bones.forEach((b, i) => {
    bones[i]!.position.set(...b.offset);
    (b.parent >= 0 ? bones[b.parent]! : root).add(bones[i]!);
  });
  const severed = new Set<never>();
  const anim = new HumanoidAnimator(bones, rig, def, root, severed, () => false);
  const char = { archetype: type, rig, root, bones, severed, anim } as unknown as CharacterInstance;

  const dt = 1 / 60;
  const base = postureShape(body);
  const shape: PostureShape = { ...base };
  anim.scriptPosture(shape, 100, false);
  for (let i = 0; i < 30; i++) anim.update(dt, 0);

  let key = -1;
  let pose: Float32Array | null = null;
  for (let step = 0; step * dt <= killAt + 1e-6; step++) {
    const t = step * dt;
    let next = -1;
    for (let j = 0; j < scene.victim.length; j++) if (scene.victim[j]!.t <= t) next = j;
    if (next !== key) {
      key = next;
      Object.assign(shape, base);
      if (key >= 0) Object.assign(shape, scene.victim[key]!.shape);
      anim.scriptPosture(shape, key >= 0 ? scene.victim[key]!.rate : undefined, false);
    }
    anim.update(dt, 0);
    root.updateMatrixWorld(true);
    if (pose === null && t >= precutAt - 1e-6) {
      pose = new Float32Array(bones.length * 16);
      for (let b = 0; b < bones.length; b++) bones[b]!.matrixWorld.toArray(pose, b * 16);
    }
  }
  return pose ? poseMoved(char, pose) : Infinity;
}
