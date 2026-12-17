import { Vector3 } from 'three';
import type { Ctx } from '../core/contracts';

export const KICK_REACH = 16;
export const KICK_BLAST = KICK_REACH / 2;
export const KICK_MAX_SPEED = 56;

/** The heel and pressure wave sweep the entire forward half-disc. A hull can overlap the edge,
 * but a centre behind the pilot never qualifies, even at point blank. */
export function inKick(feet: Vector3, forward: Vector3, point: Vector3, radius = 0): boolean {
  const x = point.x - feet.x, z = point.z - feet.z;
  return x * forward.x + z * forward.z > 1e-6 && Math.abs(point.y - feet.y - 2) <= 4.5 + radius
    && x * x + z * z <= (KICK_REACH + radius) ** 2;
}

const point = new Vector3(), normal = new Vector3(), right = new Vector3(), up = new Vector3(0, 1, 0);
/** The heel paints a right-to-left crescent. The pressure wave carries on past the boot. */
export function kickBurst(ctx: Ctx, feet: Vector3, yaw: number): void {
  normal.set(-Math.sin(yaw), 0, -Math.cos(yaw));
  right.set(Math.cos(yaw), 0, -Math.sin(yaw));
  point.copy(feet).y += 3.35;
  ctx.fx.slash(point, up, right, Math.PI, 6.3, 'boost');
  point.addScaledVector(normal, 5.9);
  ctx.fx.ring(point, normal, '#ffd184', 3.8);
  ctx.fx.sparks(point, normal, 26, '#ffbb55');
  ctx.render.lights.flash(point, '#ffad55', 11, 8, 0.085);
  ctx.audio.play('frame_blade', { position: point, pitch: 0.76, volume: 0.86 });
  point.addScaledVector(normal, 4.8);
  ctx.fx.ring(point, normal, '#77e8ff', 8.2);
}
