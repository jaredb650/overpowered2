import type { Vector3 } from 'three';
import type { Finish, ImpactSurface, RayHit } from '../core/contracts';

interface WallFinish {
  axis: 'x' | 'z';
  center: number;
  half: number;
  padding: number;
  from: number;
  to: number;
  bottom: number;
  top: number;
  positive: ImpactSurface;
  negative: ImpactSurface;
}

/** Some walls enclose their trim in the physics box. Only the two broad faces are inset. */
export const wallFinishes = new WeakMap<NonNullable<RayHit['collider']>, WallFinish>();

/** Whole colliders with a finish of their own (a parked car). */
export const colliderFinishes = new WeakMap<NonNullable<RayHit['collider']>, Finish>();

/** Intersect the shot with the visible face, leaving the physics point and penetration budget intact. */
export function wallContact(
  collider: RayHit['collider'], point: Vector3, normal: Vector3, dir: Vector3, out: Vector3,
): ImpactSurface | undefined {
  out.copy(point);
  const wall = collider && wallFinishes.get(collider);
  if (!wall) return;
  const { axis, center, half, padding } = wall;
  const side = Math.sign(normal[axis]);
  // An end cap, or a penetration probe that emerged from another solid.
  if (Math.abs(normal[axis]) < 0.99 || Math.abs(point[axis] - center - side * (half + padding)) > 0.002) return;
  // A grazing ray can cross a door opening before reaching the paint. Keep
  // such a hit at the edge it struck instead of marking a distant wall.
  if (Math.abs(dir[axis]) > 0.0001) {
    out.addScaledVector(dir, -side * padding / dir[axis]);
    const u = axis === 'x' ? out.z : out.x;
    if (u < wall.from || u > wall.to || out.y < wall.bottom || out.y > wall.top) out.copy(point);
  }
  out[axis] = center + side * half;
  return side > 0 ? wall.positive : wall.negative;
}
