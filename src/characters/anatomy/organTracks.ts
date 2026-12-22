import { Matrix4, Vector3, type Object3D } from 'three';
import type { WoundHit } from '../../core/contracts';
import { HumanoidBone as B } from '../rig';
import { MAX_DAMAGE_CELLS } from './damageMemory';

// The upper organs and cage are rigid on the chest. The lower organs use
// addOrgans' spine/chest blend, quantised to the two actual skin bytes.
const chest = new Matrix4(), belly = new Matrix4(), bind = new Matrix4();
const end = new Vector3(), v = new Vector3();
export const TRACK_STRIDE = 13;

/** Two bind-space segments plus one radius per projectile. Never reconstruct
 * travel from the surface normal, a merged wound or the actor's later pose. */
export class OrganTracks {
  data: Float32Array;
  used: number;

  constructor(saved?: Float32Array) {
    this.used = saved?.length ?? 0;
    this.data = saved?.length ? saved.slice() : new Float32Array(4 * TRACK_STRIDE);
  }

  save(): Float32Array { return this.data.slice(0, this.used); }

  add(hit: WoundHit, bones: readonly Object3D[], positions: readonly Vector3[]): void {
    const depth = hit.boreDepth!, radius = hit.boreRadius!;
    if (!(depth > 0 && radius > 0 && hit.dir.lengthSq() > 1e-8)) return;
    const upper = bones[B.chest]!, lower = bones[B.spine]!;
    upper.updateWorldMatrix(true, false);
    chest.multiplyMatrices(upper.matrixWorld, bind.makeTranslation(v.copy(positions[B.chest]!).negate()));
    belly.multiplyMatrices(lower.matrixWorld, bind.makeTranslation(v.copy(positions[B.spine]!).negate()));
    for (let k = 0; k < 16; k++) belly.elements[k] = (179 * belly.elements[k] + 77 * chest.elements[k]) / 255;
    belly.elements[15] = 1;
    chest.invert();
    belly.invert();
    end.copy(hit.dir).setLength(depth).add(hit.point);
    const i = this.used;
    if (i === this.data.length) {
      const grown = new Float32Array(i + Math.min(i, TRACK_STRIDE * (MAX_DAMAGE_CELLS + 1) - i));
      grown.set(this.data);
      this.data = grown;
    }
    const d = this.data;
    v.copy(hit.point).applyMatrix4(chest).toArray(d, i);
    v.copy(end).applyMatrix4(chest).toArray(d, i + 3);
    v.copy(hit.point).applyMatrix4(belly).toArray(d, i + 6);
    v.copy(end).applyMatrix4(belly).toArray(d, i + 9);
    d[i + 12] = radius;
    // Keep coincident passes idempotent even under automatic fire. At
    // capacity prefer a wider new channel over the narrowest old one.
    let least = i;
    for (let j = 0; j < i; j += TRACK_STRIDE) {
      if (d[j + 12] < d[least + 12]) least = j;
      let k = 0;
      while (k < 12 && Math.abs(d[j + k] - d[i + k]) < 0.0001) k++;
      if (k === 12) {
        d[j + 12] = Math.max(d[j + 12], d[i + 12]);
        return;
      }
    }
    if (i < TRACK_STRIDE * MAX_DAMAGE_CELLS) this.used += TRACK_STRIDE;
    else if (least !== i) d.copyWithin(least, i, i + TRACK_STRIDE);
  }
}
