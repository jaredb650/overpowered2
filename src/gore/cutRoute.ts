/**
 * Where a katana's killing cut goes (owner, 2026-12-06): a cut across the neck takes the head off whole, a cut over a
 * joint takes the limb off there, as a gun's cut does, and only what is left over is the anime slice along the plane.
 *
 * Given a humanoid body's bones as they stand and the cut's plane (a point on it and its normal), `routeCut` says:
 *
 * - **decap**: the plane crosses the line of the trunk (hips, spine, chest, neck, head) inside the neck band, from
 *   `neckBelow` under the neck's joint to `neckAbove` over it. A level swipe that also clips the tops of the shoulders is
 *   still the neck: no shoulder comes off with a beheading.
 * - **amputations**: each limb the plane crosses within `joint` metres of one of its joints (shoulder, elbow, wrist, hip,
 *   knee, ankle) comes off at that joint, the nearest to the body if two are near. The waist is not one of them.
 * - **slice**: something is left for the plane to cut: the trunk below the neck band, the head above it, or a limb crossed
 *   far from every joint, in a part of it that is not coming off anyway. A plane that crosses nothing at all is a slice
 *   too (the slice moves such a plane onto the body).
 *
 * Distances are along the bone from where the plane crosses it to the joint, in metres on a 1.85 m body (scaled by the
 * rig's height). Pure: no state, nothing allocated past the output, tested in Node (`cutRoute.test.ts`).
 */
import * as THREE from 'three';
import { HumanoidBone as H, type GoreRegion, type RigDef } from '../characters/rig';

export const CUT_ROUTE = {
  /** The neck band: metres under the neck's joint (the collar) and over it (to just under the jaw) that count as the neck. */
  neckBelow: 0.06,
  neckAbove: 0.08,
  /** Metres from a limb joint, along the bone, within which a cut over it takes the limb off at that joint. */
  joint: 0.08,
} as const;

export interface CutRoute {
  /** The head comes off whole at the neck. */
  decap: boolean;
  /** Limbs that come off by the normal cut, by the region the cut is made at. */
  amputations: GoreRegion[];
  /** The plane still cuts the rest of the body (today's slice). */
  slice: boolean;
}

export const newCutRoute = (): CutRoute => ({ decap: false, amputations: [], slice: false });

interface Posed { readonly matrixWorld: THREE.Matrix4 }

/** The four limbs: the bone they hang from, their bones out to the end, and the end's tip in the end bone's frame. */
const LIMBS = [
  { anchor: H.chest, bones: [H.upperArmL, H.foreArmL, H.handL] },
  { anchor: H.chest, bones: [H.upperArmR, H.foreArmR, H.handR] },
  { anchor: H.hips, bones: [H.thighL, H.shinL, H.footL] },
  { anchor: H.hips, bones: [H.thighR, H.shinR, H.footR] },
] as const;
const SHOULDERS: readonly number[] = [H.upperArmL, H.upperArmR];
const TRUNK = [H.hips, H.spine, H.chest, H.neck, H.head] as const;

/** A rig `routeCut` reads: the humanoid's 17 bones in their places. Anything else keeps the plain slice. */
export function routesCuts(rig: RigDef): boolean {
  const b = rig.bones;
  return b.length === 17 && b[H.neck]?.name === 'neck' && b[H.head]?.name === 'head' && b[H.footR]?.name === 'footR';
}

const _chain: THREE.Vector3[] = Array.from({ length: 6 }, () => new THREE.Vector3());
const _c = new THREE.Vector3();
const _n = new THREE.Vector3();

/** The tip of an end bone (head, hand, foot): the far end of its hit capsule, out by its radius for the head. */
function tipOf(rig: RigDef, bones: readonly Posed[], bone: number, out: THREE.Vector3): THREE.Vector3 {
  const hit = rig.bones[bone]!.hit;
  if (!hit) return out.setFromMatrixPosition(bones[bone]!.matrixWorld);
  const up = bone === H.head ? hit.radius : 0;
  return out.set(hit.to[0], hit.to[1] + up, hit.to[2]).applyMatrix4(bones[bone]!.matrixWorld);
}

/** Signed distance of a point from the plane. */
const side = (p: THREE.Vector3, point: THREE.Vector3, n: THREE.Vector3): number =>
  (p.x - point.x) * n.x + (p.y - point.y) * n.y + (p.z - point.z) * n.z;

/**
 * Where the plane crosses the segment a to b, in `out`, as the share of the way from a; -1 when it does not. A segment
 * lying in the plane does not cross it.
 */
function cross(a: THREE.Vector3, b: THREE.Vector3, point: THREE.Vector3, n: THREE.Vector3, out: THREE.Vector3): number {
  const da = side(a, point, n);
  const db = side(b, point, n);
  if ((da > 0) === (db > 0) || da === db) return -1;
  const t = da / (da - db);
  out.copy(a).lerp(b, t);
  return t;
}

/**
 * The route of a cut by the plane through `point` with normal `normal` (any length) on a humanoid body whose bones are
 * posed as `bones` (`matrixWorld` current), `severed` its parts already off. Writes and returns `out`.
 */
export function routeCut(
  rig: RigDef, bones: readonly Posed[], point: THREE.Vector3, normal: THREE.Vector3, severed: ReadonlySet<GoreRegion>,
  out: CutRoute = newCutRoute(), tune: { neckBelow: number; neckAbove: number; joint: number } = CUT_ROUTE,
): CutRoute {
  out.decap = false;
  out.amputations.length = 0;
  out.slice = false;
  const normalN = _n.copy(normal);
  if (normalN.lengthSq() < 1e-12) {
    out.slice = true;
    return out;
  }
  normalN.normalize();
  const scale = rig.height / 1.85;
  const below = tune.neckBelow * scale;
  const above = tune.neckAbove * scale;
  const margin = tune.joint * scale;
  let crossed = false;

  // The trunk: hips to the top of the head, one line. Where the plane crosses it, measured along it from the neck's joint.
  const headOn = !severed.has('head');
  const count = headOn ? TRUNK.length + 1 : TRUNK.length - 1;
  for (let i = 0; i < count; i++) {
    if (i < TRUNK.length) _chain[i]!.setFromMatrixPosition(bones[TRUNK[i]!]!.matrixWorld);
    else tipOf(rig, bones, H.head, _chain[i]!);
  }
  // Along-the-line position of the neck's joint (index 3).
  let neckAt = 0;
  for (let i = 1; i <= 3; i++) neckAt += _chain[i]!.distanceTo(_chain[i - 1]!);
  let along = 0;
  for (let i = 0; i + 1 < count; i++) {
    const a = _chain[i]!, b = _chain[i + 1]!;
    const length = a.distanceTo(b);
    const t = cross(a, b, point, normalN, _c);
    if (t >= 0) {
      crossed = true;
      const s = along + t * length - neckAt;
      if (headOn && s >= -below && s <= above) out.decap = true;
      else out.slice = true;
    }
    along += length;
  }

  // The limbs: anchor (inside the trunk), then each joint, then the tip.
  for (const limb of LIMBS) {
    const joints = limb.bones;
    if (severed.has(rig.bones[joints[0]]!.region)) continue;
    _chain[0]!.setFromMatrixPosition(bones[limb.anchor]!.matrixWorld);
    let parts = 1;
    for (let k = 0; k < joints.length; k++) {
      // A part already off ends the limb at its joint.
      if (k > 0 && severed.has(rig.bones[joints[k]!]!.region)) break;
      _chain[parts++]!.setFromMatrixPosition(bones[joints[k]!]!.matrixWorld);
      if (k === joints.length - 1) tipOf(rig, bones, joints[k]!, _chain[parts++]!);
    }
    // The nearest-to-the-body joint a crossing is near (chain index 1..3), and where a crossing far from them lies.
    let cut = 99;
    let freeAt = 99;
    for (let s = 0; s + 1 < parts; s++) {
      const t = cross(_chain[s]!, _chain[s + 1]!, point, normalN, _c);
      if (t < 0) continue;
      crossed = true;
      let best = -1;
      let bestD = margin;
      for (let j = s; j <= s + 1; j++) {
        if (j < 1 || j > joints.length) continue;
        const bone = joints[j - 1]!;
        if (!rig.bones[bone]!.severable) continue;
        const d = _c.distanceTo(_chain[j]!);
        if (d <= bestD) {
          bestD = d;
          best = j;
        }
      }
      // A beheading takes no shoulder with it: a level swipe clipping the top of the shoulder is the neck's.
      if (out.decap && (best === 1 || (best < 0 && s === 0)) && SHOULDERS.includes(joints[0])) continue;
      if (best > 0) cut = Math.min(cut, best);
      // Crossed inside the trunk (collarbone to shoulder, pelvis to hip), away from the joint: the trunk is cut.
      else if (s === 0) out.slice = true;
      else freeAt = Math.min(freeAt, s);
    }
    if (cut < 99) out.amputations.push(rig.bones[joints[cut - 1]!]!.region);
    // A crossing far from the joints on what stays on the body is the plane's to cut. Segment s runs from chain s to s+1, so
    // it comes off with a cut at joint `cut` when s >= cut.
    if (freeAt < cut) out.slice = true;
  }
  if (!crossed) out.slice = true;
  return out;
}
