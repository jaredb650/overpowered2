/**
 * Which armour a katana's killing cut goes through (owner, 2026-12-06): a plate or helmet the blade's plane passes through
 * breaks, the same break a round gives it (damage.ts `shootOff`); one it misses stays on him as it was.
 *
 * Each piece is its mesh's box (its geometry's bounds, in the mesh's own frame) where the mesh sits now (`matrixWorld`). The
 * plane crosses a piece when the box straddles it, with `inset` of each half-size trimmed off first, so a plane that only
 * grazes the rim of a plate leaves it.
 *
 * Only what the cut takes counts (`cutRoute.ts`): when the plane slices the body, everything it crosses; when it only beheads
 * or takes limbs off, only pieces on the head or on the limbs that come off. A level swipe at the neck that clips the top of
 * a shoulder plate leaves the shoulder whole, and so its plate.
 *
 * Pure: no state, nothing allocated, tested in Node (`armourCut.test.ts`).
 */
import * as THREE from 'three';
import type { RigDef } from '../characters/rig';
import type { CutRoute } from './cutRoute';

export const ARMOUR_CUT = {
  /** Share of each of the box's half-sizes trimmed off before the test: a plane inside that rim only grazes the piece. */
  inset: 0.15,
  /** Most pieces one body can wear: the answer is a bit mask. */
  max: 31,
} as const;

export interface ArmourPiece {
  /** The bone it is on (`RigDef.bones` index). */
  readonly bone: number;
  /** The mesh's world matrix as it stands. */
  readonly matrixWorld: THREE.Matrix4;
  /** The mesh's geometry bounds, in its own frame. */
  readonly box: THREE.Box3;
}

const _c = new THREE.Vector3();
const _h = new THREE.Vector3();
const _n = new THREE.Vector3();
const _ax = new THREE.Vector3();
const _ay = new THREE.Vector3();
const _az = new THREE.Vector3();

/** Whether the plane through `point` with unit normal `n` cuts the box `box` placed by `m`, trimmed by `inset`. */
export function boxCrossed(box: THREE.Box3, m: THREE.Matrix4, point: THREE.Vector3, n: THREE.Vector3, inset: number): boolean {
  if (box.isEmpty()) return false;
  box.getCenter(_c).applyMatrix4(m);
  box.getSize(_h).multiplyScalar(0.5 * (1 - inset));
  // The box's axes in the world, with the mesh's scale on them.
  m.extractBasis(_ax, _ay, _az);
  const reach = Math.abs(n.dot(_ax)) * _h.x + Math.abs(n.dot(_ay)) * _h.y + Math.abs(n.dot(_az)) * _h.z;
  const off = (_c.x - point.x) * n.x + (_c.y - point.y) * n.y + (_c.z - point.z) * n.z;
  return Math.abs(off) < reach;
}

/** Whether `bone`, or a bone it hangs from, is in a region the route takes off. */
function taken(rig: RigDef, bone: number, route: CutRoute): boolean {
  for (let b = bone; b >= 0; b = rig.bones[b]!.parent) {
    const region = rig.bones[b]!.region;
    if (route.decap && region === 'head') return true;
    if (route.amputations.includes(region)) return true;
  }
  return false;
}

/**
 * The pieces (`pieces[i]`, null for one not on him) the cut by the plane through `point` with normal `normal` (any length)
 * goes through, given the cut's `route`, as a bit mask: bit i for `pieces[i]`.
 */
export function armourCut(
  rig: RigDef, pieces: readonly (ArmourPiece | null)[], point: THREE.Vector3, normal: THREE.Vector3, route: CutRoute,
  inset: number = ARMOUR_CUT.inset,
): number {
  if (normal.lengthSq() < 1e-12) return 0;
  _n.copy(normal).normalize();
  let mask = 0;
  const count = Math.min(pieces.length, ARMOUR_CUT.max);
  for (let i = 0; i < count; i++) {
    const piece = pieces[i];
    if (!piece) continue;
    if (!route.slice && !taken(rig, piece.bone, route)) continue;
    if (boxCrossed(piece.box, piece.matrixWorld, point, _n, inset)) mask |= 1 << i;
  }
  return mask;
}

/**
 * Co-op: the host's cut plates (`mask` over its own list, `bones` the bone of each set bit, lowest bit first) as a mask over
 * a guest's copy of the same man, whose list may differ (a guest's copy of a soldier wears only his helmet:
 * net/world/replicas.ts). A plate at the same place on the same bone is taken as it is; otherwise the first plate still on
 * (`on`) on that bone that is not already taken. A plate the guest's copy does not wear is skipped.
 */
export function matchPlates(mask: number, bones: readonly number[], guestBones: readonly number[], on: number): number {
  let out = 0;
  let k = 0;
  for (let i = 0; i < ARMOUR_CUT.max && k < bones.length; i++) {
    if ((mask & 1 << i) === 0) continue;
    const bone = bones[k++]!;
    if (guestBones[i] === bone && (on & 1 << i) !== 0 && (out & 1 << i) === 0) {
      out |= 1 << i;
      continue;
    }
    for (let j = 0; j < guestBones.length && j < ARMOUR_CUT.max; j++) {
      if (guestBones[j] !== bone || (on & 1 << j) === 0 || (out & 1 << j) !== 0) continue;
      out |= 1 << j;
      break;
    }
  }
  return out;
}

const _invM = new THREE.Matrix4();
const _lo = new THREE.Vector3();
const _lp = new THREE.Vector3();
const _ld = new THREE.Vector3();

/**
 * Whether the stab line `point + t * dir` (for `t` in `[minT, maxT]`, world metres, `dir` unit length) pierces the
 * oriented box `box` placed by `m`, with `inset` trimmed off each half-size (keeping at least 2 mm thickness so flat
 * chest plates remain hittable). Zero allocations.
 */
export function boxStabbed(
  box: THREE.Box3,
  m: THREE.Matrix4,
  point: THREE.Vector3,
  dir: THREE.Vector3,
  inset: number = ARMOUR_CUT.inset,
  minT = -0.15,
  maxT = 0.65,
): boolean {
  if (box.isEmpty()) return false;
  if (m.determinant() === 0) return false;
  _invM.copy(m).invert();
  _lo.copy(point).applyMatrix4(_invM);
  _lp.copy(point).add(dir).applyMatrix4(_invM);
  _ld.subVectors(_lp, _lo);

  const cx = (box.min.x + box.max.x) * 0.5;
  const cy = (box.min.y + box.max.y) * 0.5;
  const cz = (box.min.z + box.max.z) * 0.5;
  const hx = Math.max(0.002, (box.max.x - box.min.x) * 0.5 * (1 - inset));
  const hy = Math.max(0.002, (box.max.y - box.min.y) * 0.5 * (1 - inset));
  const hz = Math.max(0.002, (box.max.z - box.min.z) * 0.5 * (1 - inset));

  let tMin = minT;
  let tMax = maxT;
  // X slab
  if (Math.abs(_ld.x) < 1e-8) {
    if (_lo.x < cx - hx || _lo.x > cx + hx) return false;
  } else {
    let t1 = (cx - hx - _lo.x) / _ld.x;
    let t2 = (cx + hx - _lo.x) / _ld.x;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return false;
  }
  // Y slab
  if (Math.abs(_ld.y) < 1e-8) {
    if (_lo.y < cy - hy || _lo.y > cy + hy) return false;
  } else {
    let t1 = (cy - hy - _lo.y) / _ld.y;
    let t2 = (cy + hy - _lo.y) / _ld.y;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return false;
  }
  // Z slab
  if (Math.abs(_ld.z) < 1e-8) {
    if (_lo.z < cz - hz || _lo.z > cz + hz) return false;
  } else {
    let t1 = (cz - hz - _lo.z) / _ld.z;
    let t2 = (cz + hz - _lo.z) / _ld.z;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; }
    if (t1 > tMin) tMin = t1;
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return false;
  }
  return tMax >= minT && tMin <= maxT;
}

/**
 * The armour pieces (`pieces[i]`, null for one not on him) that a stab along `(point, dir)` passes through, as a bit
 * mask (bit i for `pieces[i]`). Used by `katanaStab` to burst any chest/back plate the blade plunges through.
 */
export function armourStab(
  pieces: readonly (ArmourPiece | null)[],
  point: THREE.Vector3,
  dir: THREE.Vector3,
  inset: number = ARMOUR_CUT.inset,
  minT = -0.15,
  maxT = 0.65,
): number {
  if (dir.lengthSq() < 1e-12) return 0;
  _n.copy(dir).normalize();
  let mask = 0;
  const count = Math.min(pieces.length, ARMOUR_CUT.max);
  for (let i = 0; i < count; i++) {
    const piece = pieces[i];
    if (!piece) continue;
    if (boxStabbed(piece.box, piece.matrixWorld, point, _n, inset, minT, maxT)) mask |= 1 << i;
  }
  return mask;
}
