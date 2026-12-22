/**
 * Hadrek Quist in the back of the middle truck: the same man the player cuffed, in his own gear, sitting on the tailgate with his legs
 * over the edge and his hands tied, facing the town. He is a body with no brain, like a figure in a film.
 */
import * as THREE from 'three';
import type { MoveClip, MoveKey } from '../../characters/animation/moveClip';
import type { CharacterInstance, Ctx, LocomotionInput } from '../../core/contracts';
import type { EnemyInstance } from '../../core/gameplay';
import { stripQuistGear, styleQuistNpc } from './saltbloods';

/** The tailgate, in the truck's own space (right, up, back). */
export const PRISONER_SEAT = [0.72, 1.4, 2.3] as const;
/** His hips over his own root when he sits. */
const SIT = 0.5;
const STILL: LocomotionInput = { speed: 0, moveX: 0, moveZ: 0, aimYaw: 0, aimPitch: 0, grounded: true };

type V3 = MoveKey['hips'];
const sit = (t: number, lean: number, head: V3, swing: number): MoveKey => ({
  t, hips: [0, SIT + 0.1, 0], rot: [-0.08, 0, 0], spine: [0.24 + lean, 0, 0], head,
  fl: { p: [0.15, 0.1 + swing, 0.42 + swing * 0.6], pitch: 0.25 }, fr: { p: [-0.13, 0.08 - swing, 0.4 - swing * 0.6], pitch: 0.3 },
  hl: { p: [0.045, -0.36, 0.27] }, hr: { p: [-0.045, -0.36, 0.27] }, aim: 0, off: 0, look: 0,
});
/** Breathing, his head coming up to look and going down again. */
const SEATED: MoveClip = {
  name: 'quistTailgate', fadeIn: 0.05, fadeOut: 0.2, loop: true,
  keys: [
    sit(0, 0, [0.06, 0, 0], 0), sit(2.2, 0.03, [-0.02, 0.1, 0], 0.012), sit(4.6, 0, [0.02, -0.06, 0], -0.01),
    sit(6.8, 0.05, [0.3, 0.02, 0], 0.008), sit(8.8, 0.02, [0.16, 0, 0], -0.006), sit(10.5, 0, [0.06, 0, 0], 0),
  ],
};

export class Prisoner {
  private body: CharacterInstance | null = null;

  constructor(private readonly ctx: Ctx) {}

  get aboard(): boolean {
    return this.body !== null;
  }

  /** Sits him on this truck. False if there are no bodies to be had (a test). */
  board(truck: THREE.Object3D): boolean {
    if (this.body) return true;
    const body = this.ctx.characters?.spawn?.('trooper');
    if (!body?.root || !(body.bones?.length > 0)) return false;
    this.body = body;
    styleQuistNpc({ char: body, position: truck.position } as unknown as EnemyInstance, this.ctx).setCuffed(true);
    const [x, y, z] = PRISONER_SEAT;
    body.root.position.set(x, y - SIT, z);
    body.root.rotation.set(0, 0, 0);
    truck.add(body.root);
    body.anim.setLocomotion(STILL);
    (body.anim as unknown as { playMove?(clip: MoveClip): void }).playMove?.(SEATED);
    return true;
  }

  update(dt: number): void {
    this.body?.anim.update(dt, 0);
  }

  leave(): void {
    const { body } = this;
    if (!body) return;
    this.body = null;
    stripQuistGear({ char: body } as unknown as EnemyInstance);
    body.root.removeFromParent();
    body.release();
  }
}
