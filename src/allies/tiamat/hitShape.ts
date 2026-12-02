/**
 * Where a straight shot meets TIAMAT, the same on every screen: the controller's player-weapon hook and a guest's copy of
 * him (puppet.ts) both ask this, and the host asks it again of a guest's claimed shot (net/world/tiamat.ts).
 *
 *  1. His four glowing weak spots (chest furnace grille, rear vent, twin exhaust stacks), unless his raised tower shield
 *     covers the front arc the shot comes from: the model's own posed shapes (`raycastGlowWeakspot`).
 *  2. Otherwise his armour: the helmet sphere and the torso-and-legs cylinder (wider behind a raised shield). Bullets
 *     bounce off it for no damage.
 */
import type * as THREE from 'three';
import type { TiamatModel } from './model';
import { isIncomingBlockedByShield } from './shield';

export interface ChassisHit {
  distance: number;
  weakspot: boolean;
}

/** Writes the hit into `out`, `point` and `normal` and returns true, or returns false for a miss. Allocates nothing. */
export function raycastTiamatChassis(
  model: Pick<TiamatModel, 'raycastGlowWeakspot'>,
  position: THREE.Vector3,
  yaw: number,
  shieldActive: boolean,
  shieldHalfArc: number,
  origin: THREE.Vector3,
  dir: THREE.Vector3,
  maxDist: number,
  point: THREE.Vector3,
  normal: THREE.Vector3,
  out: ChassisHit,
): boolean {
  const shieldCoversFront = shieldActive && isIncomingBlockedByShield(position, yaw, origin, shieldHalfArc);

  if (!shieldCoversFront) {
    const glowDist = model.raycastGlowWeakspot(origin, dir, maxDist, point, normal);
    if (glowDist >= 0.05 && glowDist < maxDist) {
      out.distance = glowDist;
      out.weakspot = true;
      return true;
    }
  }

  let bestDist = maxDist;
  let hit = false;

  // Armoured helmet sphere (centred ~3.22 m above his feet, r = 0.54 m).
  const hx = position.x, hy = position.y + 3.22, hz = position.z;
  const headR = 0.54;
  const ox = origin.x - hx, oy = origin.y - hy, oz = origin.z - hz;
  const hb = ox * dir.x + oy * dir.y + oz * dir.z;
  const hc = ox * ox + oy * oy + oz * oz - headR * headR;
  const hDisc = hb * hb - hc;
  if (hDisc >= 0) {
    const tHead = -hb - Math.sqrt(hDisc);
    if (tHead >= 0.05 && tHead < bestDist) {
      bestDist = tHead;
      hit = true;
      point.copy(origin).addScaledVector(dir, tHead);
      normal.set(point.x - hx, point.y - hy, point.z - hz).normalize();
    }
  }

  // Armoured torso and legs cylinder (r = 1.18 m, wider behind a raised shield; y = [0.05, 3.05]).
  const bodyR = shieldCoversFront ? 1.38 : 1.18;
  const minY = position.y + 0.05;
  const maxY = position.y + 3.05;
  const rx = origin.x - position.x;
  const rz = origin.z - position.z;
  const a = dir.x * dir.x + dir.z * dir.z;
  if (a > 1e-6) {
    const b = rx * dir.x + rz * dir.z;
    const c = rx * rx + rz * rz - bodyR * bodyR;
    const disc = b * b - a * c;
    if (disc >= 0) {
      const sqrtD = Math.sqrt(disc);
      let t = (-b - sqrtD) / a;
      if (t < 0.05) t = (-b + sqrtD) / a;
      if (t >= 0.05 && t < bestDist) {
        const hitY = origin.y + dir.y * t;
        if (hitY >= minY && hitY <= maxY) {
          bestDist = t;
          hit = true;
          point.copy(origin).addScaledVector(dir, t);
          normal.set(point.x - position.x, 0, point.z - position.z).normalize();
        }
      }
    }
  }

  if (!hit) return false;
  out.distance = bestDist;
  out.weakspot = false;
  return true;
}
