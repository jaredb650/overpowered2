import * as THREE from 'three';
import type { Ctx } from '../../core/contracts';

/** A sheared arm keeps the same model and world pose. There are only ever two, including on restart. */
export class IroncladArm {
  readonly mount = new THREE.Group();
  private readonly velocity = new THREE.Vector3();
  private readonly home: THREE.Vector3;
  private falling = false;
  private remaining: number;

  constructor(private readonly side: -1 | 1, private readonly hp: number) {
    this.home = new THREE.Vector3(side * 2.15, 0.65, 0.35);
    this.mount.position.copy(this.home);
    this.remaining = hp;
  }

  get broken(): boolean { return this.remaining === 0; }

  reset(torso: THREE.Group): void {
    if (this.mount.parent !== torso) torso.add(this.mount);
    this.mount.position.copy(this.home);
    this.mount.rotation.set(0, 0, 0);
    this.falling = false;
    this.remaining = this.hp;
  }

  hit(ctx: Ctx, damage: number, yaw: number): boolean {
    if (this.broken) return false;
    this.remaining = Math.max(0, this.remaining - damage);
    if (!this.broken) return false;
    ctx.render.scene.attach(this.mount);
    const at = this.mount.position;
    this.velocity.set(Math.cos(yaw) * this.side * 7, 5, -Math.sin(yaw) * this.side * 7);
    this.falling = true;
    ctx.fx.explosion(at, { radius: 2.8, kind: 'shell', scale: 0.85 });
    ctx.fx.embers(at, 25, 3.4);
    ctx.render.lights.flash(at, 0xff842b, 12, 20, 0.2);
    ctx.audio.play('plate_destroyed', { position: at });
    ctx.hud.floatText(at, this.side === -1 ? 'ROTARY SEVERED' : 'CANNON SEVERED', '#ffdc74');
    return true;
  }

  update(ctx: Ctx, dt: number): void {
    if (!this.falling) return;
    const at = this.mount.position;
    this.velocity.y -= 22 * dt;
    at.addScaledVector(this.velocity, dt);
    // Roll about the barrel. Keep the long end parallel to the salt on touchdown.
    this.mount.rotateZ(this.side * 5.1 * dt);
    if (at.y > 0.48) return;
    at.y = 0.48;
    this.falling = false;
    this.mount.rotation.setFromQuaternion(this.mount.quaternion, 'YXZ');
    this.mount.rotation.x = 0;
    this.mount.rotation.z = this.side * Math.PI * 1.5;
    ctx.fx.dust(at, UP, 1.4);
    ctx.fx.chips(at, 0xc49638, 8);
    ctx.audio.play('metal_clang', { position: at, pitch: 0.68, volume: 0.75 });
  }
}

const UP = new THREE.Vector3(0, 1, 0);
