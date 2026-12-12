/** Local open-seat driver. All limb targets are relative to the saddle, +Z forward. */
import * as THREE from 'three';
import type { CharacterLibraryImpl } from '../../characters/CharacterLibrary';
import type { Character } from '../../characters/Character';
import { Limb } from '../../characters/animation/ik';
import { HumanoidBone as H } from '../../characters/rig';
import type { Ctx } from '../../core/contracts';
import { clamp, damp, dampAngle } from '../../core/math';
import type { RiderRig } from './riders';

const v = new THREE.Vector3(), pole = new THREE.Vector3(), target = new THREE.Vector3();
const q = new THREE.Quaternion(), chest = new THREE.Quaternion(), chestPos = new THREE.Vector3();
const euler = new THREE.Euler(0, 0, 0, 'YXZ');

export class ContractorRider {
  private body?: Character;
  private limbs?: { arm: Limb; leg: Limb; side: number }[];
  private readonly grip = new THREE.Quaternion();
  private readonly off: () => void;
  private gone = false;
  private turn = 0;
  private kick = 0;
  private draw = 0;

  constructor(private readonly ctx: Ctx, private readonly socket: RiderRig, private readonly quad: boolean) {
    this.off = ctx.events.on('weapon:fired', () => { this.kick = 1; });
    const lib = ctx.characters as CharacterLibraryImpl;
    if (typeof lib?.prop === 'function') void this.load(lib).catch(err => console.warn('Using the lightweight vehicle rider', err));
  }

  private async load(lib: CharacterLibraryImpl): Promise<void> {
    await Promise.all([lib.load(['contractor']), lib.prop('pistol')]);
    if (this.gone) return;
    const body = this.body = lib.spawn('contractor') as Character;
    lib.arm(body, [{ model: 'pistol', socket: 'handR' }], 'pistol');
    const b = body.bones;
    this.limbs = [1, -1].map(side => ({
      side,
      arm: new Limb(b[side > 0 ? H.upperArmL : H.upperArmR]!, b[side > 0 ? H.foreArmL : H.foreArmR]!,
        b[side > 0 ? H.handL : H.handR]!, new THREE.Vector3(side * 0.3, 0, -1)),
      leg: new Limb(b[side > 0 ? H.thighL : H.thighR]!, b[side > 0 ? H.shinL : H.shinR]!,
        b[side > 0 ? H.footL : H.footR]!, new THREE.Vector3(0, 0, 1)),
    }));
    const gun = body.muzzle?.parent;
    if (gun) this.grip.copy(gun.quaternion).invert();
    body.root.position.copy(this.socket.root.position);
    body.root.visible = false;
    this.socket.root.parent!.add(body.root);
  }

  get muzzle(): THREE.Object3D | null {
    return this.body?.root.visible ? this.body.muzzle : null;
  }

  update(dt: number, shown: boolean, armed: boolean, yaw: number, pitch: number, steer: number, speed: number): void {
    this.kick = damp(this.kick, 0, 16, dt);
    const body = this.body;
    if (!body || !this.limbs) return;
    body.root.visible = shown;
    if (!shown) return;
    this.socket.root.visible = false;
    const { input, weapons } = this.ctx;
    const aiming = armed && (input.isDown('aim') || input.isDown('fire') || this.kick > 0.05);
    this.draw = damp(this.draw, aiming ? 1 : 0, aiming ? 23 : 8, dt);
    if (armed && input.isDown('fire')) this.draw = 1;
    const reload = armed && weapons.reloading ? Math.sin(Math.PI * weapons.reloadProgress) : 0;
    const lift = this.draw * (1 - reload);
    this.turn = dampAngle(this.turn, clamp(yaw, -1.55, 1.55) * (0.35 + 0.65 * lift), 13, dt);
    const b = body.bones;
    const hips = b[H.hips]!, spine = b[H.spine]!, torso = b[H.chest]!;
    hips.position.set(0, 0.12, 0.015);
    hips.rotation.set(-0.08, 0, 0);
    const tuck = 0.22 + 0.13 * speed - lift * 0.08;
    spine.rotation.set(tuck, this.turn * 0.28, steer * 0.20, 'YXZ');
    torso.rotation.set(tuck * 0.7, this.turn * 0.38, steer * 0.16, 'YXZ');
    chestPos.copy(spine.position).applyQuaternion(hips.quaternion).add(hips.position);
    chest.copy(hips.quaternion).multiply(spine.quaternion);
    chestPos.add(v.copy(torso.position).applyQuaternion(chest));
    chest.multiply(torso.quaternion);
    b[H.neck]!.rotation.set(-tuck * 0.7, this.turn * 0.18, -steer * 0.14);
    b[H.head]!.rotation.set(-tuck * 0.55 - pitch * 0.7 + reload * 0.24, this.turn * 0.16, 0);
    if (body.muzzle?.parent) body.muzzle.parent.visible = armed;
    for (const { arm, leg, side } of this.limbs) {
      v.copy(leg.a.position).applyQuaternion(hips.quaternion).add(hips.position);
      target.set(side * (this.quad ? 0.37 : 0.26), -0.46, 0.09);
      leg.solve(v, hips.quaternion, target, pole.set(side * 0.49, 0.12, 1));
      leg.setEnd(q.setFromEuler(euler.set(0.14, side * 0.16, 0)));
      v.copy(arm.a.position).applyQuaternion(chest).add(chestPos);
      if (side < 0 && armed) {
        const angle = -0.86 * (1 - lift) + pitch * lift + this.kick * 0.23 + reload * 1.12;
        q.setFromEuler(euler.set(-angle, yaw * lift - 0.23 * (1 - lift), -reload * 0.78));
        target.set(0, -0.05, 0.39 + lift * 0.16 - this.kick * 0.07 - reload * 0.18).applyQuaternion(q).add(v);
        target.x -= 0.1 * (1 - lift);
        arm.solve(v, chest, target, pole.set(-0.64, -1, -0.3));
        arm.setHand(q.multiply(this.grip));
      } else {
        target.set(side * (this.quad ? 0.36 : 0.32), this.quad ? 0.25 : 0.20, this.quad ? 0.60 : 0.62);
        arm.solve(v, chest, target, pole.set(side, -0.68, -0.45), 0.095);
        arm.relaxEnd();
      }
    }
  }

  dispose(): void {
    this.gone = true;
    this.off?.();
    if (this.body) {
      this.body.root.removeFromParent();
      (this.ctx.characters as CharacterLibraryImpl).arm(this.body, [], 'unarmed');
      this.body.release();
    }
  }
}
