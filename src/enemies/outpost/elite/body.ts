/**
 * The moving parts of an Elite's body, on `Enemy.eliteBody`: the minigun's barrels, the shield's wings, and where the gun is
 * held. It lives on the body, not the soldier, because a co-op guest's copy and a Lab body have no AI but show the same.
 *
 * `EliteRig` is the contract with whatever dresses the body (dress.ts): hand over the parts that move, and this moves them.
 */
import * as THREE from 'three';
import { CG, type Ctx, type LoopHandle } from '../../../core/contracts';
import type { Enemy } from '../../Enemy';
import { ELITE_SHIELD, type EliteId } from './plan';
import { wayWidth } from './shield';

export interface EliteRig {
  /** The minigun's barrels: turned about their own local Z. */
  spinner: THREE.Object3D | null;
  /**
   * The shield's two wings, each pivoting on its hinge about its own local Y: the one on the character's left (+X) first. A
   * wing lies flat (rotation 0) in line with the middle; `ELITE_SHIELD.cant` rakes it back, and folding swings it further.
   */
  wings: readonly [THREE.Object3D, THREE.Object3D] | null;
}

export interface EliteBody {
  id: EliteId;
  rig: EliteRig;
  /** Shield wings: 0 out, 1 folded; where they are going; and when the walls are next looked at. */
  fold: number;
  foldWant: number;
  foldAt: number;
  /** Barrels: speed 0..1, what it is heading for, and the angle turned. */
  spin: number;
  spinWant: number;
  turned: number;
  /** While set, the arms hold the line of `Enemy.aimDir` (a gun that swings slowly) instead of snapping to the player. */
  holdAim: boolean;
  /** The barrels' hum. */
  hum: LoopHandle | null;
  /**
   * A motion of the whole body over the animation, run by EnemyManager every frame after the animator has posed the bones
   * (survivalStunts.ts: the roll). Null for none.
   */
  stunt: ((e: Enemy, dt: number, ctx: Ctx) => void) | null;
  /** When the stunt began, `ctx.time.elapsed`. */
  stuntAt: number;
  /**
   * On a survival job that poses him (roll, drag, screen, spray, and the rest: survivalCore.ts): his legs are the animation's,
   * so the always-on muscles leave him be. Crouched and backing up, they tripped him. Hits still knock him down.
   */
  scripted: boolean;
}

export const eliteBody = (id: EliteId, rig: EliteRig): EliteBody => ({
  id, rig, fold: 0, foldWant: 0, foldAt: 0, spin: 0, spinWant: 0, turned: 0, holdAim: false, hum: null, stunt: null, stuntAt: 0,
  scripted: false,
});

/**
 * Barrel speed at full, radians a second, and how fast they wind up and run down, per second. Over about 30 rad/s a six
 * barrel cluster at 60 frames a second looks to turn backwards.
 */
const SPIN_RADS = 26;
const SPIN_UP = 1.1;
const SPIN_DOWN = 0.8;
/** Radians a folded wing is swung back (shield.ts folds the hit surface the same way). */
const FOLDED = Math.PI * 0.53;
const LOOK_EVERY = 0.2;

const _from = new THREE.Vector3();
const _dir = new THREE.Vector3();

export function wingAngle(fold: number): number {
  return ELITE_SHIELD.cant + (FOLDED - ELITE_SHIELD.cant) * fold;
}

/** Every frame the body is animated: barrels turn, wings follow the walls. No allocation. */
export function tickEliteBody(e: Enemy, dt: number, ctx: Ctx): void {
  const body = e.eliteBody;
  if (!body) return;
  const { rig } = body;
  if (rig.spinner) {
    body.spin += Math.max(-SPIN_DOWN * dt, Math.min(SPIN_UP * dt, body.spinWant - body.spin));
    if (body.spin > 0) {
      body.turned = (body.turned + body.spin * SPIN_RADS * dt) % (Math.PI * 2);
      rig.spinner.rotation.z = body.turned;
    }
    body.hum?.setPosition(e.center);
  }
  if (!rig.wings) return;
  const now = ctx.time.elapsed;
  if (now >= body.foldAt) {
    body.foldAt = now + LOOK_EVERY;
    const physics = ctx.physics;
    if (physics?.raycast) {
      const width = wayWidth(e.position, e.yaw, (x, y, z, dx, dz, reach) => {
        const hit = physics.raycast(_from.set(x, y, z), _dir.set(dx, 0, dz), reach, CG.World);
        return hit ? hit.distance : reach;
      });
      body.foldWant = width < ELITE_SHIELD.foldUnder ? 1 : 0;
    }
  }
  const step = dt / ELITE_SHIELD.foldSeconds;
  body.fold += Math.max(-step, Math.min(step, body.foldWant - body.fold));
  const angle = wingAngle(body.fold);
  rig.wings[0].rotation.y = angle;
  rig.wings[1].rotation.y = -angle;
}

/** Stops its sounds: the body left the field, or its attack ended. */
export function quietEliteBody(body: EliteBody | null): void {
  if (!body) return;
  body.hum?.stop(0.15);
  body.hum = null;
  body.spinWant = 0;
  body.holdAim = false;
  body.stunt = null;
}
