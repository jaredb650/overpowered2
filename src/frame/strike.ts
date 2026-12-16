import { Quaternion, Vector3, type Group } from 'three';
import { clamp } from '../core/math';
import type { ArmSide } from './loadout';

export type ArmStrike = 'slash' | 'return' | 'split' | 'wave' | 'impale' | 'jab' | 'pile' | 'guard' | 'bash';
export const ease = (x: number) => { const t = clamp(x); return t * t * (3 - 2 * t); };
const inverse = new Quaternion(), local = new Vector3();

/** One performance shared by the waist bearing, suspension, shoulders and booster pack.
 * Local distances are metres. Positive forward is down the sight (-Z), positive pitch leans back. */
export class StrikePose {
  right = 0;
  forward = 0;
  height = 0;
  twist = 0;
  pitch = 0;
  bank = 0;
  hips = 0;
  brace = 0;
  spread = 0;
  knee = 0;
  boot = 0;
  thrust = 0;
  private weight = 0;
  private armSide = 0;

  clear(): void {
    this.right = this.forward = this.height = this.twist = this.pitch = this.bank = 0;
    this.hips = this.brace = this.spread = this.knee = this.boot = this.thrust = this.weight = this.armSide = 0;
  }

  /** A braced shield can stay up during a cut. Pick one lead for the waist, never add two full lunges. */
  weapon(side: ArmSide, move: ArmStrike, load: number, strike: number, follow = 0): void {
    const weight = move === 'guard' ? 0.2 : load + strike * 2;
    if (weight <= this.weight) return;
    this.clear();
    this.weight = weight;
    const s = this.armSide = side === 'left' ? -1 : 1;
    const cut = move === 'slash' || move === 'return' || move === 'wave';
    const strength = move === 'jab' ? 0.62 : move === 'guard' ? 0.32 : move === 'pile' || move === 'wave' ? 1.18 : 1;
    const swing = move === 'return' ? -s : s;
    const drive = strike * strength, cock = load * strength;
    this.twist = cut ? swing * (-0.54 * cock + 0.38 * drive + 0.38 * follow)
      : s * (-0.26 * cock + 0.36 * drive + 0.09 * follow);
    this.hips = this.twist * 0.44;
    this.bank = swing * (0.15 * cock - 0.16 * drive);
    this.pitch = (move === 'split' ? 0.36 : 0.09) * cock - (move === 'split' ? 0.52 : 0.29) * drive;
    this.height = (move === 'split' ? 0.28 : -0.21) * cock - (move === 'split' ? 0.63 : 0.33) * drive;
    this.forward = 0.57 * drive - 0.28 * cock + 0.16 * follow;
    this.right = s * (0.26 * cock - 0.2 * drive);
    this.brace = -s * (0.49 * cock + 0.76 * drive);
    this.spread = 0.22 * cock + 0.33 * drive;
    this.thrust = (move === 'guard' ? 0 : drive) * (cut ? 0.58 : 0.95);
  }

  punch(side: number, hammer: boolean, cock: number, drive: number, through: number, plant: number): void {
    this.clear();
    const hook = side < 0;
    this.twist = hammer ? 0 : side * (-0.52 * cock + (hook ? 0.46 : 0.38) * drive + (hook ? 0.37 : 0.13) * through);
    this.hips = this.twist * 0.43;
    this.bank = hammer ? 0 : side * (0.19 * cock - 0.22 * drive);
    this.pitch = hammer ? 0.32 * cock - 0.55 * drive - 0.14 * through : 0.12 * cock - (hook ? 0.18 : 0.32) * drive;
    this.height = hammer ? 0.31 * cock - 0.66 * drive - 0.12 * through : -0.31 * cock - 0.21 * drive;
    this.forward = (hammer ? 0.38 : 0.52) * drive - 0.25 * cock + 0.14 * through;
    this.right = hammer ? 0 : side * (0.37 * cock - 0.34 * drive);
    this.brace = hammer ? 0 : -side * 0.72 * plant;
    this.spread = (hammer ? 0.48 : 0.25) * plant;
    this.thrust = (hammer ? 0.95 : 0.61) * drive;
  }

  kick(knee: number, boot: number, recoil: number, catchWeight: number): void {
    this.clear();
    this.knee = knee;
    this.boot = boot;
    this.thrust = boot;
    this.hips = -0.17 * knee + 0.32 * boot;
    this.twist = 0.41 * knee - 0.48 * boot;
    this.pitch = -0.29 * knee + 0.46 * boot + 0.13 * recoil - 0.24 * catchWeight;
    this.bank = 0.24 * knee + 0.19 * boot - 0.11 * catchWeight;
    this.forward = -0.27 * knee + 0.67 * boot - 0.24 * recoil + 0.16 * catchWeight;
    this.right = -0.4 * knee - 0.17 * boot;
    this.height = -0.46 * knee - 0.09 * boot - 0.46 * catchWeight;
    this.brace = 0.54 * (knee + boot) + 0.32 * catchWeight;
    this.spread = 0.28 * (knee + boot + catchWeight);
  }

  /** Re-anchor both arm pivots after twisting the torso. The gun tracker never sees this transform. */
  apply(torso: Group, left: Group, right: Group, yaw: number, inside = false): void {
    if (!this.weight && !this.spread && !this.twist && !this.height) return;
    inverse.copy(torso.quaternion).invert();
    left.position.sub(torso.position).applyQuaternion(inverse);
    right.position.sub(torso.position).applyQuaternion(inverse);
    torso.rotation.y += this.twist;
    torso.rotation.x += this.pitch;
    torso.rotation.z += this.bank;
    local.set(this.right, this.height, -this.forward).applyAxisAngle(up, yaw);
    torso.position.add(local);
    left.position.applyQuaternion(torso.quaternion).add(torso.position);
    right.position.applyQuaternion(torso.quaternion).add(torso.position);
    if (this.armSide) {
      // The free shoulder opens behind the blade, then comes back to guard.
      const other = this.armSide < 0 ? right : left;
      if (inside) {
        const lead = this.armSide < 0 ? left : right;
        lead.position.y += this.spread * 1.85;
        lead.rotation.x += this.thrust * 0.14;
      }
      other.rotation.y += this.armSide * this.spread * 0.94;
      other.rotation.x += 0.24 * this.pitch;
    }
  }
}
const up = new Vector3(0, 1, 0);
