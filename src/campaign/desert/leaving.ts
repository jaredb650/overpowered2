/**
 * Clearing up behind the player, without anybody vanishing in front of him. When a section is left, the men still on their feet in it are
 * no longer wanted; a mission's `sweep` takes them off at once, which the player sees if he looks back. These go one at a time, each only
 * when nobody can see him, and until then he fights on.
 */
import * as THREE from 'three';
import { CG, type Ctx } from '../../core/contracts';
import type { Enemy } from '../../enemies/Enemy';
import type { MissionRunner } from '../runner';

const EVERY = 0.35;
/** Behind the player and this far off, he goes without a look: a turn of the head would not find him in time. */
const BEHIND = 16;
/** Never nearer than this, seen or not: he would be heard, and missed. */
const NEAR = 7;

interface Bodies {
  bodies(tag: string, out: Enemy[]): Enemy[];
  callOff(tag: string): void;
  crowd?(): readonly { x: number; y: number; z: number }[] | undefined;
}

const _eye = new THREE.Vector3();
const _dir = new THREE.Vector3();

export class Leaving {
  private readonly tags = new Set<string>();
  private readonly list: Enemy[] = [];
  private in = 0;

  constructor(private readonly ctx: Ctx, private readonly runner: MissionRunner) {}

  get waiting(): number { return this.tags.size; }

  leave(tags: readonly string[]): void {
    const host = this.runner.host as unknown as Partial<Bodies>;
    if (!host.bodies || !host.callOff) {
      for (const t of tags) this.runner.host.sweep(t);
      return;
    }
    for (const t of tags) {
      host.callOff(t);
      if (this.runner.left(t) > 0) this.tags.add(t);
    }
  }

  private seen(e: Enemy): boolean {
    const { player, physics } = this.ctx;
    const crowd = (this.runner.host as unknown as Partial<Bodies>).crowd?.();
    const from = (x: number, y: number, z: number): boolean => {
      _eye.set(x, y, z);
      _dir.subVectors(e.center, _eye);
      const d = _dir.length();
      if (d < NEAR) return true;
      return !physics.raycast(_eye, _dir.divideScalar(d), d - 0.6, CG.World);
    };
    // In co-op every pair of eyes counts, and none of them has a known heading.
    if (crowd) return crowd.some(p => from(p.x, p.y + 1.6, p.z));
    const { eye, forward } = player;
    const dx = e.center.x - eye.x, dz = e.center.z - eye.z, d = Math.hypot(dx, dz);
    if (d > BEHIND && (dx * forward.x + dz * forward.z) / d < -0.2) return false;
    return from(eye.x, eye.y, eye.z);
  }

  update(dt: number): void {
    if (this.tags.size === 0) return;
    this.in -= dt;
    if (this.in > 0) return;
    this.in = EVERY;
    const host = this.runner.host as unknown as Bodies;
    const manager = this.ctx.enemies as unknown as { withdraw(e: Enemy): void };
    for (const tag of this.tags) {
      const men = host.bodies(tag, this.list);
      if (men.length === 0 && this.runner.left(tag) === 0) {
        this.tags.delete(tag);
        continue;
      }
      for (const e of men) {
        if (e.carried || e.downed || this.seen(e)) continue;
        this.ctx.events.emit('enemy:escaped', { enemy: e });
        manager.withdraw(e);
        // One a look. Two going at once behind a pillar is a trick the player can catch.
        break;
      }
    }
  }

  clear(): void {
    this.tags.clear();
    this.list.length = 0;
    this.in = 0;
  }
}
