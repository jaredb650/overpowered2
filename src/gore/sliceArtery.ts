import { type Matrix4, Vector3 } from 'three';
import { HumanoidBone as B } from '../characters/rig';
import type { Half } from './sliced';

export interface SliceArtery {
  offset: Vector3;
  axis: Vector3;
  primary: boolean;
  id: number;
}

interface Plane { point: Vector3; normal: Vector3; lineOnly?: boolean }

/** Find the trunk piece on each side that actually contains the crossing. A swing
 * through a hanging arm can leave extra islands with their own cap centres. */
function carrier(pieces: readonly Half[], at: Vector3, n: Vector3, sign: number, scale: number): Half | undefined {
  let best: Half | undefined;
  let score = -Infinity;
  const local = new Vector3();
  const pad = 0.012 * scale;
  for (const h of pieces) {
    if (!h.cutFace || h.dry || h.sear || h.sinking >= 0) continue;
    const { origin, min, max, capCenter } = h.side;
    local.subVectors(at, origin);
    if (sign * local.dot(n) >= 0 || local.x < min.x - pad || local.x > max.x + pad ||
        local.y < min.y - pad || local.y > max.y + pad || local.z < min.z - pad || local.z > max.z + pad) continue;
    const weight = Math.min(max.x - min.x, max.z - min.z, 0.2 * scale) - local.distanceTo(capCenter);
    if (weight > score) { best = h; score = weight; }
  }
  return best;
}

/** Trace the vessel just forward of the column in the actual bent pose. Keep
 * one pair per victim even on a stack. A lengthwise cleave opens it along
 * the split rather than crossing it, so use the thoracic end of that seam. */
export function planArteries(pieces: readonly Half[], planes: readonly Plane[], scale: number,
  bone: (index: number) => Matrix4 | undefined): void {
  if (pieces.length < 2) return;
  const path: Vector3[] = [];
  for (const i of [B.hips, B.spine, B.chest, B.neck]) {
    const m = bone(i);
    if (!m) return;
    path.push(new Vector3(0.009 * scale, 0, -0.024 * scale).applyMatrix4(m));
  }
  path[3]!.lerp(path[2]!, 0.42);
  const front = new Vector3(0, 0, 1).transformDirection(bone(B.chest)!);
  const at = new Vector3();
  for (const plane of planes) {
    if (plane.lineOnly || plane.normal.lengthSq() < 1e-8) continue;
    const n = plane.normal.clone().normalize();
    for (let i = path.length - 1; i > 0; i--) {
      const a = path[i - 1]!, b = path[i]!;
      const da = at.subVectors(a, plane.point).dot(n);
      const db = at.subVectors(b, plane.point).dot(n);
      if (Math.max(Math.abs(da), Math.abs(db)) < 0.019 * scale) {
        at.lerpVectors(a, b, 0.45).addScaledVector(n, -0.55 * da - 0.45 * db);
      } else if (da * db <= 0) at.lerpVectors(a, b, da / (da - db));
      else continue;
      const sign = db >= da ? 1 : -1;
      const upper = carrier(pieces, at, n, sign, scale);
      const lower = carrier(pieces, at, n, -sign, scale);
      if (!upper || !lower) continue;
      // Cant the streams out of the sliding gap so neither vanishes into the
      // opposite face. The shorter return arcs across the top of the pelvis.
      const tangent = front.clone().projectOnPlane(n).normalize();
      const side = new Vector3().crossVectors(n, tangent).multiplyScalar(sign);
      for (const h of [upper, lower]) {
        const primary = h === upper;
        const axis = n.clone().multiplyScalar(primary ? -sign : sign)
          .addScaledVector(tangent, primary ? 0.78 : 0.67).addScaledVector(side, primary ? 0.43 : -0.64).normalize();
        h.artery = { offset: at.clone().sub(h.side.origin), axis, primary, id: 0 };
        h.emitter?.stop();
        h.emitter = null;
      }
      return;
    }
  }
}
