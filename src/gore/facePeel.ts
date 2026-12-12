import * as THREE from 'three';
import { OpenDepth } from '../characters/anatomy/open';
import { HumanoidBone as B } from '../characters/rig';
import type { CharacterInstance, FaceFit } from '../core/contracts';
import { fitFlapRoot, type FlapSite } from './cranial';

const V = THREE.Vector3;
const clamp = THREE.MathUtils.clamp;

export interface FacePeel {
  zone: 'nose' | 'cheek' | 'jaw';
  /** One bridge and a cheek and jaw margin on each side. */
  bit: number;
  centre: THREE.Vector3;
  radius: number;
  side: number;
  phase: number;
}

/** The bridge, cheek and lower arch sit at different depths under each character's
 * covering. Pull the patch back towards the bone, keeping the contact's asymmetry. */
export function facePeel(f: FaceFit, p: THREE.Vector3, r: number): FacePeel | undefined {
  const s = f.scale, x = p.x / s, y = (p.y - f.mouthY) / s, size = r / s;
  if (size < 0.015 || p.z < f.eyeZ - 0.026 * s || Math.abs(x) > 0.10 || y > 0.066 || y < -0.055) return;
  const nose = Math.abs(x) < 0.027 && y > 0.015 && y < 0.062 && p.z > f.eyeZ;
  const jaw = y < -0.009 && (Math.abs(x) > 0.013 || y < -0.023);
  if (!nose && !jaw && (Math.abs(x) < 0.033 || y < -0.009)) return;
  const phase = x * 107 + y * 153 + size * 83 + p.z / s * 47;
  const side = Math.abs(x) < 0.001 ? (Math.sin(phase) > 0 ? 1 : -1) : Math.sign(x);
  const centre = p.clone();
  centre.x = nose ? p.x * 0.69 : side * Math.min(Math.abs(p.x) * 0.84, 0.065 * s);
  centre.y = f.mouthY + (nose ? 0.035 + (y - 0.035) * 0.57 : jaw ? Math.min(y, -0.017) : y) * s;
  centre.z = Math.min(p.z, f.mouthZ + (nose ? 0.03 : 0.018) * s);
  const radius = s * clamp(size * (nose ? 2.16 : jaw ? 2.18 : 1.54) + 0.004 * Math.cos(phase),
    0.033, nose ? 0.074 : jaw ? 0.062 : 0.052);
  const bit = nose ? 1 : (jaw ? 8 : 2) << (side > 0 ? 1 : 0);
  return { zone: nose ? 'nose' : jaw ? 'jaw' : 'cheek', bit, centre, radius, side, phase };
}

/** A shallow strip next to the deeper patch leaves a torn margin. The actual
 * nose cavity, teeth and cheek bones are the existing anatomy under the skin. */
export function peelFace(char: CharacterInstance, fit: FaceFit, tear: FacePeel, canLift: boolean): FlapSite | undefined {
  const { centre, radius, phase, side, zone } = tear;
  const s = fit.scale, m = char.bones[B.head]!.matrixWorld;
  if (!char.openPatch?.(B.head, centre.clone().applyMatrix4(m), radius, OpenDepth.toBone)) return;
  const nose = zone === 'nose';
  const outward = new V(centre.x, 0, centre.z - fit.mouthZ + 0.06 * s).normalize();
  const across = new V(outward.z, 0, -outward.x).multiplyScalar(side);
  const along = nose ? -0.33 : zone === 'jaw' ? 0.34 : -0.62;
  const rim = across.clone().multiplyScalar(nose ? 0.84 : 0.59).setY(along + 0.3 * Math.cos(phase)).normalize();
  if (radius > 0.042 * s) {
    const lip = centre.clone().addScaledVector(rim, -radius * 1.04);
    char.openPatch(B.head, lip.applyMatrix4(m), radius * 0.55, OpenDepth.toMuscle);
  }
  if (!canLift || radius < 0.041 * s || Math.sin(phase * 2) < -0.82) return;
  const root = centre.clone().addScaledVector(rim, radius * 0.96);
  if (!fitFlapRoot(char.mesh, root) || root.distanceTo(centre) < radius * 0.76) return;
  const normal = new V().subVectors(centre, root).projectOnPlane(outward).normalize();
  if (normal.lengthSq() < 0.99) return;
  return { soft: true, root, normal, outward, phase, length: radius * (0.82 + 0.27 * Math.sin(phase)),
    width: radius * (0.31 + 0.09 * Math.cos(phase * 2.1)) };
}
