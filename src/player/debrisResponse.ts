import type * as THREE from 'three';
import type { Ctx } from '../core/contracts';
import { clamp } from '../core/math';
import { FEEDBACK, MOVE } from './tuning';

/** Applied to each machine's own scraps, using either the local player or the pose being drawn. */
export function scatterStep(ctx: Ctx, at: THREE.Vector3, speed: number, sliding: boolean): void {
  const radius = sliding ? 0.92 : 0.72;
  const kick = sliding ? Math.min(9, speed * 0.46) : clamp(speed / MOVE.runSpeed, 0.3, 1.2) * 4.8;
  ctx.world?.objects?.scatterLoose?.(at, radius, kick);
}

export function scatterLanding(ctx: Ctx, at: THREE.Vector3, impact: number): void {
  if (impact <= FEEDBACK.landDust) return;
  const k = clamp(impact / FEEDBACK.landLoudAt, 0.2, 1);
  ctx.world?.objects?.scatterLoose?.(at, 0.7 + k, 3 + 5 * k);
}
