import type * as THREE from 'three';
import { ORDER, type FxUniforms, type Rgb } from './shared';
import { SmokeLayer, SmokeMode } from './smoke';

/** Keep sustained exhaust and trails on their own budget so a volley can't evict impact smoke. */
export class PuffLayer extends SmokeLayer {
  constructor(scene: THREE.Scene, uniforms: FxUniforms, atlas: THREE.Texture, cap = 1500) {
    super(scene, uniforms, atlas, cap);
    this.ring.object.name = 'fx.puffs';
    this.ring.object.renderOrder = ORDER.puffs;
  }

  puff(
    x: number, y: number, z: number, vx: number, vy: number, vz: number,
    color: Rgb, alpha: number, birth: number, life: number, size: number, fire = false,
  ): void {
    this.begin(color, alpha * 0.66, birth, life, size * 0.54, size * 1.28, 1.6, 0.44, 0.26,
      fire ? SmokeMode.Energy : SmokeMode.Soot);
    this.add(x, y, z, vx, vy, vz, Math.random() * 1.6 - 0.8);
  }
}
