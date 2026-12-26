/**
 * Aircraft that come down on a map whose building stands on a frame (docs/notes/world.md, "Aircraft that come down"): what a hull
 * meets on its way, felt for in the physics world, because the floors there come and go. On every other map `framed` is false and
 * nothing of this runs.
 */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { CG, type Ctx, type RayHit } from '../core/contracts';

/** The solid map, past the invisible walls round it. */
const SOLID = CG.World | CG.Air;
const DOWN = new THREE.Vector3(0, -1, 0);
const _way = new THREE.Vector3();

type Mine = (collider: RAPIER.Collider) => boolean;

/** Whether the map's building can lose its floors and walls. */
export const framed = (ctx: Ctx): boolean => ctx.world?.objects?.framed === true;

/** Height of the first solid thing below `at`, or NaN over nothing. `mine`: the hull's own colliders. */
export function solidBelow(ctx: Ctx, at: THREE.Vector3, mine?: Mine): number {
  const hit = ctx.physics.raycast(at, DOWN, 120, SOLID, mine && (c => !mine(c)));
  return hit ? hit.point.y : NaN;
}

/** The first solid thing from `from` along `step` and `reach` metres on. */
export function solidAhead(ctx: Ctx, from: THREE.Vector3, step: THREE.Vector3, reach: number, mine?: Mine): RayHit | null {
  const far = step.length();
  return far > 1e-4 ? ctx.physics.raycast(from, _way.copy(step).divideScalar(far), far + reach, SOLID, mine && (c => !mine(c))) : null;
}

/** Height over a roof at which only a tower or the houses round the map still stand, and the directions looked in. */
const OVER_ROOFS = 14, WAYS = 24;

/** Moves `at` to the nearest place with nothing tall within `reach` metres of it. It stays where it is when there is none. */
export function roomAt(ctx: Ctx, at: THREE.Vector3, reach: number): THREE.Vector3 {
  const from = new THREE.Vector3(), way = new THREE.Vector3();
  for (let out = 0; out <= 32; out += 4) for (let i = 0; i < (out ? WAYS : 1); i++) {
    const a = (i / WAYS) * Math.PI * 2;
    from.set(at.x + Math.cos(a) * out, OVER_ROOFS, at.z + Math.sin(a) * out);
    let clear = true;
    for (let j = 0; clear && j < WAYS; j++) {
      const b = (j / WAYS) * Math.PI * 2;
      clear = !ctx.physics.raycast(from, way.set(Math.cos(b), 0, Math.sin(b)), reach, SOLID);
    }
    if (clear) return at.set(from.x, at.y, from.z);
  }
  return at;
}
