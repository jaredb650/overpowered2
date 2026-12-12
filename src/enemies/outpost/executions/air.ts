import * as THREE from 'three';
import { HumanoidBone as B, type RigDef } from '../../../characters/rig';
import type { CharacterInstance } from '../../../core/contracts';
import { clamp, smoothstep, wrapAngle } from '../../../core/math';
import { GLIDE_AIR } from './scene';

/** Time from taking over the last metre of the player's real dive. */
export const CATCH = 0.125;
export const IMPACT = 0.405;
export const RELEASE = 0.56;
export const RISE = 0.67;
export const END = 1.02;

/** The shoulders keep accelerating right up to the floor. */
function fall(t: number): number {
  const u = clamp((t - CATCH) / (IMPACT - CATCH));
  return u * (0.58 + 0.42 * u);
}

const floorY = (rig: RigDef): number => rig.bones[B.chest]!.hit!.radius + 0.018;
const hipHeight = (rig: RigDef, p: number): number =>
  floorY(rig) + (rig.bones[B.hips]!.offset[1] - floorY(rig)) * (1 - p) * (1 - 0.45 * p);

/** Feet finish over the target as the torso hits. Knees take the rest of the compression. */
function landingHeight(start: number, t: number): number {
  const atCatch = Math.min(start, 0.63);
  if (t < CATCH) return start + (atCatch - start) * t / CATCH;
  return atCatch * (1 - fall(t));
}

export function landingPoint(from: THREE.Vector3, spot: THREE.Vector3, t: number, out: THREE.Vector3): THREE.Vector3 {
  out.lerpVectors(from, spot, smoothstep(0, GLIDE_AIR, t));
  out.y = spot.y + landingHeight(from.y - spot.y, t);
  return out;
}

/** Keep the eye an arm's length above the moving shoulder. The hip drops first, then
 * the torso rolls down around it. The last few centimetres are taken by the camera keys. */
export function landingEye(start: number, rig: RigDef, t: number): number {
  const p = fall(t);
  const scale = rig.height / 1.85;
  const angle = Math.PI * 0.5 * p;
  const shoulder = hipHeight(rig, p) + 0.51 * scale * Math.cos(angle)
    + rig.bones[B.chest]!.hit!.radius * Math.sin(angle);
  const riding = shoulder + 0.525;
  if (t < CATCH) return start + (riding - start) * t / CATCH;
  return riding + (1.62 - riding) * smoothstep(RISE - 0.06, END, t);
}

export function landingPitch(start: number, tilt: number, t: number): number {
  const down = start + (-1.29 - start) * smoothstep(0, CATCH, t);
  return (down + 0.23 * fall(t) + tilt) * (1 - smoothstep(RISE, END, t));
}

/** From the top of the shoulders to the pin, bring the eye forward with the player. */
export function lean(t: number): number {
  return smoothstep(0, CATCH, t) * (1 - fall(t));
}

const sides = [1, -1] as const;
const alongChest = new THREE.Vector3();
const halfPi = Math.PI / 2;

/** Take the actual pose as the grab starts. The attacker never spins to face the victim.
 * A man facing the attack lands on his back. One looking away goes face down. */
export class AirFall {
  readonly front: boolean;
  private readonly turnBy: number;
  private readonly start: THREE.Vector3;
  private readonly rotations: THREE.Quaternion[];

  constructor(private readonly char: CharacterInstance, heading: number, yaw: number) {
    this.front = Math.cos(yaw - heading) >= 0;
    const delta = wrapAngle(heading + (this.front ? 0 : Math.PI) - yaw);
    // Keep some of an oblique approach as he rolls off balance.
    this.turnBy = 0.85 * delta;
    this.start = char.bones[B.hips]!.position.clone();
    this.rotations = char.bones.map(b => b.quaternion.clone());
  }

  /** Blend out of the running animation once. Re-solve from the same captured pose
   * every frame so the impact pose is identical at 30, 60 and 144 Hz. */
  pose(t: number): void {
    const { bones, rig, root } = this.char;
    const p = fall(t);
    const s = rig.height / 1.85;
    const side = this.front ? -1 : 1;
    const arc = Math.sin(Math.PI * p);
    const yaw = this.turnBy * smoothstep(0, 0.85, p);
    const tilt = side * halfPi * p;
    const hips = bones[B.hips]!;
    const seat = hipHeight(rig, p);
    const forward = -side * 0.155 * s * Math.sin(halfPi * p);
    hips.position.set(Math.sin(yaw) * forward, seat, Math.cos(yaw) * forward);
    const hipAngle = tilt - side * 0.2 * arc;
    hips.rotation.set(hipAngle, yaw, 0, 'YXZ');
    bones[B.spine]!.rotation.set(side * 0.16 * arc, 0, 0);
    bones[B.chest]!.rotation.set(side * 0.18 * arc, 0.14 * arc, 0.08 * arc);
    bones[B.neck]!.rotation.set((this.front ? 0.13 : -0.19) * arc, 0, 0);
    const tuck = this.front ? 0.31 : -0.12;
    bones[B.head]!.rotation.set(-0.23 * (1 - p) + tuck * p, 0.47 * p, -0.14 * arc);

    // The knees fold, the heels slide out and the arms spread as the weight comes down.
    // Solve the legs in the sagittal plane from each hip to its heel, with the ankle above the floor.
    const y = seat - 0.05 * s * Math.cos(hipAngle);
    const thigh = -rig.bones[B.shinR]!.offset[1];
    const shin = -rig.bones[B.footR]!.offset[1];
    const dy = Math.max(0, y - 0.095 * s);
    for (const flip of sides) {
      const arm = flip > 0 ? B.upperArmL : B.upperArmR;
      const leg = flip > 0 ? B.thighL : B.thighR;
      // The caught shoulder trails. The free arm reaches out to brace, then folds.
      const free = flip === -side;
      const reach = free ? smoothstep(0, 0.75, p) : smoothstep(0.18, 1, p);
      const spread = 0.14 + (free ? 0.83 : 0.19) * reach;
      const elbow = this.front ? (free ? 0.66 : 1.05) : (free ? 0.34 : 0.18);
      bones[arm]!.rotation.set(-0.42 * (1 - p) + 0.18 * p, flip * 0.38 * reach, flip * spread, 'ZXY');
      bones[arm + 1]!.rotation.set(-1.24 * (1 - reach) - elbow * reach, 0, 0);
      bones[arm + 2]!.rotation.set(0.19 * p, 0, 0);

      const distance = Math.min(thigh + shin, Math.hypot(dy, (0.835 + 0.02 * flip) * s * p));
      const bend = Math.acos(clamp((distance * distance - thigh * thigh - shin * shin) / (2 * thigh * shin), -1, 1));
      let knee = side * Math.acos(clamp(dy / distance)) - Math.atan2(shin * Math.sin(bend), thigh + shin * Math.cos(bend));
      if (!this.front) knee = Math.max(knee, Math.acos(clamp((y - 0.09 * s) / thigh)));
      bones[leg]!.rotation.set(knee - hipAngle, 0, flip * (0.08 + 0.14 * p));
      bones[leg + 1]!.rotation.set(bend, 0, 0);
      bones[leg + 2]!.rotation.set(-0.26 * p, 0, 0);
    }
    const blend = smoothstep(0, CATCH, t);
    // Hold the original grip through contact. Only the empty arms can spread.
    const arms = smoothstep(CATCH, CATCH + 0.095, t);
    if (arms < 1) {
      hips.position.lerp(this.start, 1 - blend);
      for (let i = 0; i <= B.footR; i++) {
        const weight = i >= B.upperArmL && i <= B.handR ? arms : blend;
        bones[i]!.quaternion.slerp(this.rotations[i]!, 1 - weight);
      }
    }
    root.updateMatrixWorld(true);
  }

  /** Follow the upper torso through the turn and through ragdoll handoff. */
  contact(pin: boolean, out: THREE.Vector3): THREE.Vector3 {
    const { rig, bones } = this.char;
    const s = rig.height / 1.85;
    const side = this.front ? 1 : -1;
    const chest = bones[B.chest]!;
    chest.updateWorldMatrix(true, false);
    const width = rig.bones[B.upperArmL]!.offset[0];
    const radius = rig.bones[B.chest]!.hit!.radius;
    if (pin) {
      const oblique = Math.abs(Math.sin(this.turnBy));
      out.set(-side * width * (0.76 - 0.22 * oblique), (0.24 - 0.045 * oblique) * s, side * radius * (0.66 + 0.10 * oblique));
      // The palm rests on the top of the shoulder before flattening against the vest.
      alongChest.set(0, 1, 0).transformDirection(chest.matrixWorld);
      return out.applyMatrix4(chest.matrixWorld).addScaledVector(alongChest, 0.04 * Math.max(0, alongChest.y));
    }
    return out.set(side * 0.062 * s, 0.165 * s, side * (radius + 0.01)).applyMatrix4(chest.matrixWorld);
  }
}
