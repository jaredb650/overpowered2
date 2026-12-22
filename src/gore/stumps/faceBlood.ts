import * as THREE from 'three';
import type { FxSystem } from '../../core/contracts';
import { stumpMaterial, stumpMaterialInfo } from './material';

const at = new THREE.Vector3();
const velocity = new THREE.Vector3();

/** One clock per wound. Both shells use the head joint as their origin, so the cheek's runs
 * stay in the same place across the swap. The knee scene opens both wounds at once. */
export class FaceBlood {
  readonly ages = new THREE.Vector2(0, -1);
  private mask: THREE.Mesh | null = null;
  private nextDrop = 0.39;
  private drops = 0;

  mount(mask: THREE.Mesh): void {
    const base = stumpMaterialInfo(Array.isArray(mask.material) ? mask.material[0]! : mask.material);
    if (!base || base.charred) return;
    this.mask = mask;
    // The stock material and geometry are shared with other soldiers and the dangling eyes.
    const wet = stumpMaterial(base, base.patch, this.ages);
    mask.material = wet;
    mask.addEventListener('removed', () => wet.dispose());
  }

  advance(fx: FxSystem, cheek: number, crush: number): void {
    this.ages.set(cheek, crush);
    const mask = this.mask;
    if (!mask?.parent || cheek < this.nextDrop) return;
    // Beads fall from the bottom of the respirator, then from both sides of the broken jaw.
    const left = crush < 0.35 || this.drops % 2 === 0;
    this.drops++;
    this.nextDrop += this.drops % 2 ? 0.12 : 0.18;
    at.set(left ? 0.031 : -0.038, -0.014, crush < 0 ? 0.113 : 0.084);
    mask.localToWorld(at);
    velocity.set(left ? 0.11 : -0.08, -0.46, 0.26).transformDirection(mask.matrixWorld).multiplyScalar(0.48);
    fx.bloodDrip?.(at, velocity, left ? 1.22 : 0.94, true);
  }
}
