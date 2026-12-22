import * as THREE from 'three';
import type { Ally } from '../../allies/ally';
import { HumanoidBone as B } from '../../characters/rig';
import type { CharacterInstance, Ctx } from '../../core/contracts';
import { HANG, MEAT_RAIL } from '../../world/map/sumpDeep/plan';
import { lightUp } from './losses';

const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);

/** The hook takes over the outgoing squad member's pose before the roster releases his AI body. */
export function catchBailiff(ctx: Ctx, man?: Ally): BlackoutHoist | null {
  if (!man?.alive || !ctx.allies) return null;
  const actor = ctx.allies.body(man.type);
  const source = man.body.char;
  actor.root.position.copy(source.root.position);
  actor.root.quaternion.copy(source.root.quaternion);
  actor.bones.forEach((bone, i) => {
    if (source.bones[i]) bone.quaternion.copy(source.bones[i]!.quaternion);
  });
  return new BlackoutHoist(ctx, actor);
}

export class BlackoutHoist {
  private readonly wire = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 1, 7),
    new THREE.MeshStandardMaterial({ color: 0x88929c, metalness: 0.58, roughness: 0.32 }));
  private readonly rail = new THREE.Vector3();
  private readonly start = new THREE.Vector3();
  private readonly snag = new THREE.Vector3();
  private readonly dir = new THREE.Vector3();
  private readonly yaw: number;
  private age = 0;
  private glowAt = 0;

  constructor(private readonly ctx: Ctx, private readonly actor: CharacterInstance) {
    this.start.copy(actor.root.position);
    this.yaw = actor.root.rotation.y;
    this.rail.set(this.start.x, HANG.meatRail, this.start.z < -33 ? MEAT_RAIL.northZ : MEAT_RAIL.southZ);
    ctx.render.scene.add(actor.root, this.wire);
    actor.bones[B.chest]!.getWorldPosition(this.snag);
    ctx.render.lights.flash(this.snag, 0x91deff, 165, 11, 0.52);
    ctx.fx.sparks(this.snag, UP, 18, 0xb8dcff);
    ctx.camera.addTrauma(0.28);
    this.update(0);
  }

  update(dt: number): void {
    if (this.age > 12) return;
    const previous = this.age;
    const t = this.age += dt;
    const { root, bones: b } = this.actor;
    const lift = THREE.MathUtils.smoothstep(t, 0.12, 1.05);
    const kick = Math.exp(-1.8 * Math.max(0, t - 0.84)) * Math.sin(17 * t);
    const swing = Math.sin((t - 1) * 3.4) * Math.exp(-0.39 * Math.max(0, t - 1)) * lift;
    root.position.lerpVectors(this.start, this.rail, lift);
    root.position.x += 0.64 * swing;
    root.position.y += lift * (-2.36 + 0.25 * Math.abs(swing));
    root.rotation.set(0.26 * lift, this.yaw + 0.5 * lift + swing, 0.38 * swing);
    const struggle = Math.min(1, t * 6);
    const bend = (index: number, x: number, z = 0) => {
      const r = b[index]!.rotation;
      r.set(THREE.MathUtils.lerp(r.x, x, struggle), r.y * (1 - struggle), THREE.MathUtils.lerp(r.z, z, struggle));
    };
    bend(B.head, 0.78 * lift - 0.48 * kick);
    bend(B.thighL, -0.22 - 0.75 * kick);
    bend(B.thighR, -0.31 + 0.75 * kick);
    bend(B.shinR, 0.48 + 0.36 * kick);
    bend(B.shinL, 0.34 - 0.32 * kick);
    bend(B.upperArmL, -0.28, 0.15 + 1.8 * Math.abs(kick));
    bend(B.upperArmR, -0.22, -0.2 - 1.35 * Math.abs(kick));
    bend(B.foreArmL, -0.24 - 0.7 * Math.abs(kick));
    bend(B.foreArmR, -0.13 - Math.abs(kick));
    b[B.chest]!.getWorldPosition(this.snag);
    this.wire.position.lerpVectors(this.rail, this.snag, 0.5);
    this.wire.scale.y = this.dir.subVectors(this.rail, this.snag).length();
    this.wire.quaternion.setFromUnitVectors(UP, this.dir.normalize());
    // His beacon still burns up there, and gives out as he does.
    if (t > this.glowAt && t < 7) {
      this.glowAt = t + (t < 4 ? 0.1 : 0.1 + 0.5 * Math.random());
      lightUp(this.ctx, this.snag, 0x58cfff, 120, 10, 0.3);
    }
    if (previous < 0.63 && t >= 0.63) {
      this.ctx.fx.bloodJet(this.snag, DOWN, 1.2);
      this.ctx.render.lights.flash(this.snag, 0xff4a24, 185, 12, 1.3);
      this.actor.setBloodiness(0.62);
    }
    if (previous < 1 && t >= 1) {
      this.ctx.audio.play('titan_step', { position: this.rail, pitch: 1.5 });
      this.ctx.fx.sparks(this.rail, DOWN, 44, 0xffb448);
    }
  }

  dispose(): void {
    this.wire.removeFromParent();
    this.wire.geometry.dispose();
    this.wire.material.dispose();
    this.ctx.allies?.props.strip(this.actor);
    this.actor.release();
  }
}
