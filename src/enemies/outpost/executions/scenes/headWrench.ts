/** A late additive pose shared by the katana face turn and Corkscrew. The head and neck
 * share one world-space rotation. The contact stays on the line through the face. */
import { Object3D, Quaternion, Vector3 } from 'three';
import { HumanoidBone as HB } from '../../../../characters/rig';
import { victimPoint, type SceneApi, type V3 } from '../scene';

const parent = new Quaternion(), local = new Quaternion(), delta = new Quaternion();
const axis = new Vector3(), before = new Vector3(), after = new Vector3();
const neckShare = 0.45;

function turn(bone: Object3D, rotation: Quaternion): void {
  if (!bone.parent) return;
  bone.parent.getWorldQuaternion(parent);
  local.copy(parent).invert().multiply(rotation).multiply(parent);
  bone.quaternion.premultiply(local);
  bone.updateMatrix();
  bone.updateWorldMatrix(false, true);
}

export class HeadWrench {
  private readonly rest = new Vector3();
  private readonly preNeck = new Quaternion();
  private readonly preHead = new Quaternion();
  private readonly postNeck = new Quaternion();
  private readonly postHead = new Quaternion();
  private applied = false;
  private hasRest = false;

  constructor(private readonly at: 'chin' | 'head', private readonly offset?: V3) {}

  pose(api: SceneApi, line: Vector3, angle: number, look = 0, jolt = 0): void {
    const neck = api.char.bones[HB.neck], head = api.char.bones[HB.head];
    if (!neck || !head || !api.enemy.alive || api.char.severed.has('head')) return;
    if (!this.hasRest) {
      this.rest.copy(head.position);
      this.hasRest = true;
    }
    head.position.copy(this.rest);
    head.updateMatrix();
    // Two draws of one simulation pose must not add the turn twice.
    if (this.applied && Math.abs(neck.quaternion.dot(this.postNeck)) > 0.999999
      && Math.abs(head.quaternion.dot(this.postHead)) > 0.999999) {
      neck.quaternion.copy(this.preNeck);
      head.quaternion.copy(this.preHead);
      neck.updateMatrix();
      head.updateMatrix();
    }
    this.preNeck.copy(neck.quaternion);
    this.preHead.copy(head.quaternion);
    neck.updateWorldMatrix(true, true);

    if (look) {
      axis.set(0, 0, 1).applyQuaternion(head.getWorldQuaternion(delta));
      local.setFromUnitVectors(axis, after.copy(line).negate());
      turn(head, delta.identity().slerp(local, look));
    }
    if (jolt) turn(head, delta.setFromAxisAngle(api.bodyDir([-1, 0, 0], axis), jolt));
    if (angle) {
      victimPoint(api.char, this.at, this.offset, before);
      turn(neck, delta.setFromAxisAngle(line, angle * neckShare));
      turn(head, delta.setFromAxisAngle(line, angle * (1 - neckShare)));
      victimPoint(api.char, this.at, this.offset, after);
      // Correct most of the drift around the neck pivot, leaving a little give under load.
      head.getWorldPosition(axis).addScaledVector(before.sub(after), 0.85);
      head.position.copy(neck.worldToLocal(axis));
      head.updateMatrix();
      head.updateWorldMatrix(false, true);
    }
    this.postNeck.copy(neck.quaternion);
    this.postHead.copy(head.quaternion);
    this.applied = true;
  }

  /** A severed head or ragdoll keeps the last rotation. */
  commit(): void { this.applied = false; }

  restore(api: SceneApi): void {
    if (!this.applied) return;
    this.applied = false;
    const neck = api.char.bones[HB.neck], head = api.char.bones[HB.head];
    if (!neck || !head || api.char.severed.has('head')) return;
    neck.quaternion.copy(this.preNeck);
    head.quaternion.copy(this.preHead);
    head.position.copy(this.rest);
    neck.updateMatrix();
    head.updateMatrix();
    neck.updateWorldMatrix(false, true);
  }

  /** The animated skeleton is pooled. Never leave its head translated. */
  end(api: SceneApi): void {
    const head = api.char.bones[HB.head];
    if (this.hasRest && head) {
      head.position.copy(this.rest);
      head.updateMatrix();
    }
    this.applied = this.hasRest = false;
  }
}
