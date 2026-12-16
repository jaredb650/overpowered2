import { Vector3 } from 'three';
import type { Ctx } from '../core/contracts';

export const KICK_REACH = 7.5;

/** A broad wedge swept by the sole and pressure wave. A hull can overlap the edge,
 * but a centre behind the pilot never qualifies, even at point blank. */
export function inKick(feet: Vector3, forward: Vector3, point: Vector3, radius = 0): boolean {
  const x = point.x - feet.x, z = point.z - feet.z;
  const along = x * forward.x + z * forward.z;
  return along > 1e-6 && Math.abs(point.y - feet.y - 1.8) <= 2.65 + radius
    && x * x + z * z <= (KICK_REACH + radius) ** 2
    && Math.abs(x * forward.z - z * forward.x) <= 1.55 + along * 0.66 + radius;
}

const point = new Vector3(), normal = new Vector3();
/** Travel along the kick axis, starting at boot height. Also used by a remote pilot. */
export function kickBurst(ctx: Ctx, feet: Vector3, yaw: number): void {
  normal.set(-Math.sin(yaw), 0, -Math.cos(yaw));
  point.copy(feet).addScaledVector(normal, 4.1).y += 1.95;
  ctx.fx.ring(point, normal, '#ffd184', 3.2);
  ctx.fx.sparks(point, normal, 26, '#ffbb55');
  ctx.render.lights.flash(point, '#ffad55', 11, 8, 0.085);
  ctx.audio.play('frame_stomp', { position: point, pitch: 1.12, volume: 0.94 });
  point.addScaledVector(normal, 1.7);
  ctx.fx.ring(point, normal, '#ff7733', 5.9);
}
