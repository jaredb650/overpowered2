import * as THREE from 'three';
import type { MuzzleOptions } from '../../core/contracts';
import type { FxCore } from '../core';

/** Shots are emitted before the rig poses, but the view scene renders after recoil.
 * Move just the live flame records with their socket. Sparks and smoke are free to drift. */
export class ViewFlashes {
  private readonly shots = Array.from({ length: 12 }, (_, i) => ({
    tag: i + 1, until: -Infinity, origin: new THREE.Vector3(), left: false, barrel: 0, weapon: '',
  }));
  private next = 0;
  private readonly delta = new THREE.Vector3();

  begin(core: FxCore, opts: MuzzleOptions, x: number, y: number, z: number): void {
    const shot = this.shots[this.next]!;
    this.next = (this.next + 1) % this.shots.length;
    shot.origin.set(x, y, z);
    shot.left = !!opts.left;
    shot.barrel = opts.barrel ?? 0;
    shot.weapon = core.ctx.weapons.current;
    shot.until = core.playerNow + 0.11;
    core.muzzleView!.ring.setAllocTag(shot.tag);
  }

  update(core: FxCore): void {
    const { ctx, muzzleView, playerNow } = core;
    if (!muzzleView || !ctx.viewmodel?.viewMuzzle) return;
    const { ring } = muzzleView;
    const { data, deaths } = ring;
    for (const shot of this.shots) {
      if (playerNow >= shot.until) continue;
      if (shot.weapon !== ctx.weapons.current || ctx.player.parked || !ctx.player.alive) {
        ring.killTag(shot.tag);
        shot.until = -Infinity;
        continue;
      }
      ctx.viewmodel.viewMuzzle(this.delta.copy(shot.origin), shot.left, shot.barrel);
      const delta = this.delta.sub(shot.origin);
      if (delta.lengthSq() === 0) continue;
      shot.origin.add(delta);
      ring.updateTag(shot.tag, (slot, offset) => {
        if (deaths[slot]! <= playerNow) return false;
        data[offset] += delta.x;
        data[offset + 1] += delta.y;
        data[offset + 2] += delta.z;
        return true;
      });
    }
  }

  clear(): void {
    for (const shot of this.shots) shot.until = -Infinity;
  }
}
