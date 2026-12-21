import { CircleGeometry, LatheGeometry, Vector2 } from 'three';
import type { ModelBuilder } from '../../progression/modelkit';
import { ALONG_Z, DARK } from './shared';

/** Turn a hollow muzzle along -Z. Keep the barrel behind frontZ + depth so the recess stays open. */
export function bore(
  b: ModelBuilder, x: number, y: number, frontZ: number,
  outerRadius: number, innerRadius: number, depth: number, metal: string, segments = 24,
): void {
  const cut = Math.min((outerRadius - innerRadius) * 0.24, depth * 0.24);
  const seat = depth * 0.98;
  const placement = { at: [x, y, frontZ] as const, rot: ALONG_Z };
  // From the inner bevel across the face and back down the outside of the sleeve.
  b.solid(new LatheGeometry([
    new Vector2(innerRadius, cut),
    new Vector2(innerRadius + cut, 0),
    new Vector2(outerRadius - cut, 0),
    new Vector2(outerRadius, cut),
    new Vector2(outerRadius, depth),
    new Vector2(innerRadius, depth),
  ], segments), metal, placement);
  b.solid(new LatheGeometry([
    new Vector2(innerRadius, seat), new Vector2(innerRadius, cut),
  ], segments), DARK, placement);
  b.solid(new CircleGeometry(innerRadius, segments, Math.PI / 2), DARK, {
    at: [x, y, frontZ + seat], rot: [Math.PI, 0, 0],
  });
}
