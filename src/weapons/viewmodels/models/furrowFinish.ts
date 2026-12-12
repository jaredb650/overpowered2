/** A second Furrow for paired scenes. Nothing on the equipped model is reparented or reset. */
import * as THREE from 'three';
import type { ModId } from '../../../core/gameplay';
import type { ViewDef } from '../def';
import type { Kit } from '../kit/kit';
import type { Model } from '../kit/model';
import { dressModel } from '../rest';
import { propHard, type PropUniforms } from './sword';
import { BAYONET_BLADE_START, BAYONET_BLADE_END, BORE, furrowDef } from './furrow';

export const BLADE_Y = BORE - 0.028;
export const BUTT = [0, -0.038, 0.329] as const;
const issued = new Set<ModId>(['furrowBayonet']);

export type FurrowProp = ReturnType<typeof executionFurrow>;

export function executionFurrow(kit: Kit, equipped?: ViewDef | null) {
  // The standalone animation tools have no equipped weapon.
  const def = equipped?.id === 'furrow' ? equipped : furrowDef(kit);
  const model = def === equipped ? def.model.cloneForPose(kit) : def.model;
  // Measurement sockets ride the mod, including the extension on the long model.
  model.socket('butt', [...BUTT]);
  model.hand('gripRStock', [0.019, -0.032, 0.032], [0.06, -0.62, 0.8], [0.14, 0.74, 0.658]);
  model.socket('guard', [0, BLADE_Y, BAYONET_BLADE_START], undefined, 'bayonet');
  model.socket('mono', [0, BLADE_Y, BAYONET_BLADE_END + 0.16], undefined, 'bayonet');
  model.socket('tip', [0, BLADE_Y, BAYONET_BLADE_END], undefined, 'bayonet');
  // The view layer draws over the world. Clip only the steel behind the animated contact surface.
  const clip = new THREE.Vector4(0, 0, 0, 1);
  const uniforms: PropUniforms = { uExecClip: { value: clip }, uExecBlood: { value: 0 } };
  const src = kit.mats.hard;
  const steel = propHard(src, uniforms, BAYONET_BLADE_START, BAYONET_BLADE_START - BAYONET_BLADE_END, 'exec-clip-furrow');
  let version = src.version;
  model.parts.bayonet!.traverse(o => {
    if (o instanceof THREE.Mesh && o.material === src) o.material = steel;
  });
  const tip = model.sockets.tip!;
  const point = new THREE.Vector3(), normal = new THREE.Vector3();
  return {
    model, clip, depth: 0, blood: 0,
    get reach() { return -BAYONET_BLADE_END - model.parts.bayonet!.position.z; },
    prepare(mods: ReadonlySet<ModId> = issued) {
      model.resetParts();
      dressModel(model.root, def, mods);
      for (const name of ['strip', 'rounds', 'round']) model.parts[name]!.visible = false;
      this.depth = this.blood = 0;
      clip.set(0, 0, 0, 1);
    },
    update() {
      if (src.version !== version) {
        version = src.version;
        steel.needsUpdate = true;
      }
      uniforms.uExecBlood.value = this.blood;
      if (this.depth <= 0) {
        clip.set(0, 0, 0, 1);
        return;
      }
      tip.updateWorldMatrix(true, false);
      normal.set(0, 0, 1).transformDirection(tip.matrixWorld);
      point.set(0, 0, this.depth).applyMatrix4(tip.matrixWorld);
      clip.set(normal.x, normal.y, normal.z, -normal.dot(point));
    },
  };
}

type Wrist = { position: THREE.Vector3; quaternion: THREE.Quaternion };
const palm = new THREE.Vector3(), axis = new THREE.Vector3();
const angles = new THREE.Euler();

/** Same support-palm pivot as the player hook. Read the moving socket in model space, before the late arm solve. */
export function furrowWrists(m: Model, root: THREE.Vector3, q: THREE.Quaternion, r: Wrist, l: Wrist, reverse = 0, roll = 0): void {
  const rear = m.sockets.gripR!, front = m.sockets.gripLBlade!, pivot = m.parts.bladeSupport!;
  // In the stock reversal the muzzle swings behind the eye. Ease off roll compensation and
  // slide the palm back before the turn, while the forward grip is still in reach.
  pivot.rotation.z = -0.86 * angles.setFromQuaternion(q).z * (1 - reverse) + roll;
  // Let the support hand slide back along the wood on a long extension.
  // Solve the eye-space reach sphere on the model's Z axis, so the palm never leaves the stock.
  pivot.position.z = 0;
  palm.set(0, -0.027, -0.062).applyQuaternion(front.quaternion).add(front.position)
    .applyQuaternion(pivot.quaternion).add(pivot.position).applyQuaternion(q).add(root);
  const along = -palm.dot(axis.set(0, 0, 1).applyQuaternion(q));
  const shift = along - Math.sqrt(Math.max(0, 0.725 ** 2 - palm.lengthSq() + along ** 2));
  pivot.position.z = THREE.MathUtils.lerp(Math.min(0.22, Math.max(0, shift)), 0.22, reverse);
  r.position.copy(rear.position).applyQuaternion(q).add(root);
  r.quaternion.multiplyQuaternions(q, rear.quaternion);
  l.position.copy(front.position).applyQuaternion(pivot.quaternion).add(pivot.position).applyQuaternion(q).add(root);
  l.quaternion.multiplyQuaternions(q, pivot.quaternion).multiply(front.quaternion);
}
