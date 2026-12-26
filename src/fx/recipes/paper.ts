import * as THREE from 'three';
import { rand } from '../../core/math';
import type { FxCore } from '../core';
import { type PaperKind, PaperTuning } from '../layers/paper';

const at = new THREE.Vector3(), vel = new THREE.Vector3();

/** Sheets from a drawer, a shelf or a ream, or tufts from a cushion. Each lies on the floor under where it comes down. */
export function paper(core: FxCore, position: THREE.Vector3, velocity: THREE.Vector3, count: number, kind: PaperKind, tint?: readonly [number, number, number], spread = 0.6): void {
  if (kind === 'leaf') return leaves(core, position, velocity, count, tint, spread);
  const wide = kind === 'tuft' ? 0.7 : 1.3;
  for (let i = 0; i < Math.min(count, 14); i++) {
    at.set(position.x + rand(-0.08, 0.08), position.y + rand(0, 0.08), position.z + rand(-0.08, 0.08));
    vel.set(velocity.x * rand(0.5, 1.5) + rand(-wide, wide), velocity.y * rand(0.5, 1.3) + rand(0.4, kind === 'tuft' ? 1.4 : 2.6), velocity.z * rand(0.5, 1.5) + rand(-wide, wide));
    // Where the throw carries it, before the drag has it falling straight.
    const x = at.x + vel.x / PaperTuning.drag, z = at.z + vel.z / PaperTuning.drag;
    core.paper.add(core.birth, at, vel, core.floorAt(x, at.y, z), kind);
  }
}

/** Leaves out of a crown, from anywhere within `spread` of the place. One look at the floor for the whole burst. */
function leaves(core: FxCore, position: THREE.Vector3, velocity: THREE.Vector3, count: number, tint: readonly [number, number, number] | undefined, spread: number): void {
  const floor = core.floorAt(position.x, position.y, position.z);
  for (let i = 0; i < Math.min(count, 60); i++) {
    at.set(position.x + rand(-spread, spread), Math.max(floor + 0.05, position.y + rand(-spread, spread)), position.z + rand(-spread, spread));
    vel.set(velocity.x * rand(0.2, 1.4) + rand(-1.6, 1.6), velocity.y * rand(0.2, 1.4) + rand(-0.4, 1.8), velocity.z * rand(0.2, 1.4) + rand(-1.6, 1.6));
    core.paper.add(core.birth, at, vel, floor, 'leaf', tint);
  }
}
