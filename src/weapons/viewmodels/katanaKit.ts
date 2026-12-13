/**
 * The katana in an execution scene's hands, as maths on the hand layer (execution.ts). A scene says where the guard is, where
 * the blade points and which way its edge faces (view space, plan section 6.2); this puts the right hand there, the prop
 * with it, and the left hand where the grip wants it. docs/notes/viewmodels.md, "The execution katana".
 *
 * - `poseKatana`: the katana by its guard, in one of four grips.
 * - `bladeArc`: the guard and the blade part way round a cut in one plane, so a 100 degree cut is one call a frame.
 * - `sheathLine`: the guard and the blade for a katana `drawn` metres out of its sheath, along the sheath's own curve.
 *
 * No allocation per call: scratch objects are module-level.
 */
import * as THREE from 'three';
import { packPose } from './arms';
import type { ExecHands } from './execution';
import { HANDS } from './poses';
import { KATANA } from './models/sword';

export type KatanaGrip = 'two' | 'one' | 'reverse' | 'reversePommel';

/** A left palm laid flat on the pommel, the fingers folded down over its far side, the thumb along it. */
export const POMMEL_PALM = packPose({
  thumb: [0.35, 0.25, 0.3, 0.2], index: [0.7, 0.85, 0.45, 0.05], middle: [0.75, 0.9, 0.5, 0], ring: [0.8, 0.92, 0.52, -0.03], pinky: [0.85, 0.95, 0.55, -0.07],
});

const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();

/**
 * The guard socket's frame for a blade pointing along `dir` with its edge toward `edge` (view space): -Z is `dir`, -Y the
 * part of `edge` square to it. An edge along the blade gives no frame; the last one stands.
 */
export function guardFrame(dir: THREE.Vector3, edge: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
  _z.copy(dir).normalize().negate();
  _y.copy(edge).addScaledVector(_z, -edge.dot(_z));
  if (_y.lengthSq() < 1e-12) return out;
  _y.normalize().negate();
  _x.crossVectors(_y, _z);
  _m.makeBasis(_x, _y, _z);
  return out.setFromRotationMatrix(_m);
}

/**
 * Which way each hand holds the hilt: `false` on `gripR`/`gripL`, `true` on `gripRturn`/`gripLturn` (the same hand turned
 * half a turn about the hilt's line, the fingers wrapping toward the other side of the blade). Left out: `poseKatana` picks.
 */
export interface KatanaTurn {
  /** Mirror the two wrists across the hilt for an overhead cut. */
  overhead?: boolean;
  /**
   * The right hand: `false`/`true` as above, or a number 0..1 for a hand part way through sliding round the hilt from
   * `gripR` (0) to `gripRturn` (1) (`ExecHands.slideGrip`): a regrip over several frames, the blade where it is posed.
   */
  R?: boolean | number;
  L?: boolean;
  /** Which way round a sliding right hand goes (1 or -1; `slideGrip`'s `way`). */
  Rway?: 1 | -1;
}

/**
 * Puts the right hand so the katana's guard is at `guard`, the blade points along `dir` (guard to point) and the edge faces
 * `edge`, all view space. `two`: both hands on the hilt, the left 15 cm behind the right. `one`: the right only; the left is
 * the scene's. `reverse`: the right fist turned over, the blade leaving its little-finger side; the left is the scene's.
 * `reversePommel`: as `reverse`, the left palm flat on the pommel. Hands on the hilt close (`HANDS.hilt`) and are shown;
 * the katana is hung from the right hand's grip socket for that grip (`gripR`, `gripRturn`, `gripRrev`).
 *
 * In `one` and `two` each hand takes the hilt whichever way round bends its wrist less: both are tried (the arm solved from
 * each, `ExecHands.trialBend`) and the straighter kept. `gripR` holds an edge-down blade badly (the wrist bent 150 degrees
 * and more), so does `gripL` an edge-up one; their turned twins hold them at 20 to 30 degrees. The katana is placed by its
 * guard either way, so the left hand's pick does not depend on the right's. The pick can change from one frame to the next
 * as a blade swings past side-on, and then the hand turns half a turn about the hilt at once: a scene that wants one hold
 * for a whole move fixes it in `turn`.
 */
export function poseKatana(
  hands: ExecHands, guard: THREE.Vector3, dir: THREE.Vector3, edge: THREE.Vector3, grip: KatanaGrip, turn?: KatanaTurn,
  prop: 'katana' | 'claymore' = 'katana',
): void {
  const reverse = grip === 'reverse' || grip === 'reversePommel';
  guardFrame(dir, edge, _q);
  hands.R.shown = true;
  hands.R.pose.set(HANDS.hilt);
  if (reverse) {
    hangRight(hands, guard, 'gripRrev', prop);
  } else if (turn?.overhead && prop === 'katana') {
    hangRight(hands, guard, 'gripRchop', prop);
  } else if (typeof turn?.R === 'number') {
    // Sliding round the hilt from one grip to the other: the fingers ease open half way and close again, no knuckle flip.
    hands.setProp(prop, 'R', hands.propShown(prop));
    hands.slideGrip(prop, 'gripR', 'gripRturn', turn.R, turn.Rway ?? 1);
    hands.placeProp(prop, 'guard', guard, _q);
    const open = 0.45 * Math.sin(Math.PI * Math.min(1, Math.max(0, turn.R)));
    const pose = hands.R.pose;
    for (let i = 0; i < pose.length; i++) pose[i] = HANDS.hilt[i]! * (1 - open) + HANDS.relaxed[i]! * open;
  } else if (turn?.R !== undefined) {
    hangRight(hands, guard, turn.R ? 'gripRturn' : 'gripR', prop);
  } else {
    hangRight(hands, guard, 'gripR', prop);
    const plain = hands.trialBend('R');
    hangRight(hands, guard, 'gripRturn', prop);
    if (hands.trialBend('R') >= plain) hangRight(hands, guard, 'gripR', prop);
  }
  if (grip === 'two' || grip === 'reversePommel') {
    hands.L.shown = true;
    hands.L.pose.set(grip === 'two' ? HANDS.hilt : POMMEL_PALM);
  }
  if (grip === 'reversePommel') {
    hands.gripTarget(prop, 'pommelL', hands.L.position, hands.L.quaternion);
  } else if (grip === 'two') {
    if (turn?.overhead && prop === 'katana') {
      hands.gripTarget(prop, 'gripLchop', hands.L.position, hands.L.quaternion);
    } else if (turn?.L !== undefined) {
      hands.gripTarget(prop, turn.L ? 'gripLturn' : 'gripL', hands.L.position, hands.L.quaternion);
    } else {
      hands.gripTarget(prop, 'gripL', hands.L.position, hands.L.quaternion);
      const plain = hands.trialBend('L');
      hands.gripTarget(prop, 'gripLturn', hands.L.position, hands.L.quaternion);
      if (hands.trialBend('L') >= plain) hands.gripTarget(prop, 'gripL', hands.L.position, hands.L.quaternion);
    }
  }
}

/** The blade hung from the right hand's `socket` and the hand moved so its guard is at `guard`, turned `_q`. */
function hangRight(hands: ExecHands, guard: THREE.Vector3, socket: string, prop: 'katana' | 'claymore'): void {
  hands.setProp(prop, 'R', hands.propShown(prop), socket);
  hands.placeProp(prop, 'guard', guard, _q);
}

/** Where `bladeArc` writes: the guard, the blade's direction and its edge, view space. */
export interface BladePose {
  readonly guard: THREE.Vector3;
  readonly dir: THREE.Vector3;
  readonly edge: THREE.Vector3;
}

export function bladePose(): BladePose {
  return { guard: new THREE.Vector3(), dir: new THREE.Vector3(), edge: new THREE.Vector3() };
}

const _turn = new THREE.Quaternion();

/** Free travel in view space. The guard follows a bow with the given midpoint
 * offsets in metres. The wrists finish their turn after the hands lead out.
 * Give this an eased weight and use the scene's own solver during contact. */
export function carryBlade(
  out: BladePose, a: BladePose, b: BladePose, u: number, lift: number, depth: number, lag: number,
): BladePose {
  const arc = 4 * u * (1 - u);
  out.guard.lerpVectors(a.guard, b.guard, u);
  out.guard.y += lift * arc;
  out.guard.z += depth * arc;
  guardFrame(a.dir, a.edge, _q);
  guardFrame(b.dir, b.edge, _turn);
  _q.slerp(_turn, u - lag * arc);
  out.dir.set(0, 0, -1).applyQuaternion(_q);
  out.edge.set(0, -1, 0).applyQuaternion(_q);
  return out;
}

/**
 * Part way round a cut: the blade swings in the plane through `pivot` square to `normal`, `u` 0..1 of the way from angle
 * `a0` to `a1` (radians, right-handed about `normal`; angle 0 is the plane's own "right" — `normal` crossed with view up,
 * or with view forward if `normal` is vertical). The guard is `radius` metres out from the pivot, the blade points straight
 * on out from it, and the edge leads: it faces the way the blade moves. Ease `u` as the cut wants.
 */
export function bladeArc(out: BladePose, pivot: THREE.Vector3, normal: THREE.Vector3, radius: number, a0: number, a1: number, u: number): BladePose {
  _z.copy(normal).normalize();
  // The plane's own axes: e1 at angle 0, e2 at 90 degrees, so e1 x e2 = normal.
  _x.set(0, 1, 0).cross(_z);
  if (_x.lengthSq() < 1e-8) _x.set(0, 0, -1).cross(_z);
  _x.normalize();
  _y.crossVectors(_z, _x);
  const a = a0 + (a1 - a0) * u;
  const c = Math.cos(a);
  const s = Math.sin(a);
  out.dir.copy(_x).multiplyScalar(c).addScaledVector(_y, s);
  out.guard.copy(pivot).addScaledVector(out.dir, radius);
  // Moving with growing angle is along normal x dir; a cut the other way leads with the other side.
  const sign = a1 >= a0 ? 1 : -1;
  out.edge.copy(_x).multiplyScalar(-s * sign).addScaledVector(_y, c * sign);
  return out;
}

const _lq = new THREE.Quaternion();
const _one = new THREE.Vector3(1, 1, 1);
const _L = new THREE.Matrix4();
const _R = new THREE.Matrix4();
const _T = new THREE.Matrix4();
const _s = new THREE.Vector3();
/** The katana's guard socket in its model space (sword.ts `buildSword`), and its inverse. */
const GUARD_IN_MODEL = new THREE.Matrix4().compose(
  new THREE.Vector3(0, 0, KATANA.guardZ), new THREE.Quaternion().setFromEuler(new THREE.Euler(KATANA.chordTilt, 0, 0)), new THREE.Vector3(1, 1, 1));
const GUARD_INV = GUARD_IN_MODEL.clone().invert();

/**
 * The katana's guard, direction and edge (view space) for its blade `drawn` metres out of the sheath, given the sheath's
 * `line` socket frame (`hands.gripTarget('sheath', 'line', ...)`). 0 is seated to the guard. The blade slides along the
 * circle the sheath and the blade both bow along (`KATANA.bow`), so no part of it passes through the sheath's wall; past
 * the blade's length it is clear of the mouth.
 */
export function sheathLine(out: BladePose, lineP: THREE.Vector3, lineQ: THREE.Quaternion, drawn: number): BladePose {
  // In the katana's model space the blade's centre line is a circle about (0, bow, rootZ). Drawing it out turns the katana
  // about that centre, the base sliding toward the hilt (+Z).
  const R = KATANA.bow;
  const phi = -drawn / R;
  _T.makeTranslation(0, R, KATANA.rootZ);
  _R.makeRotationX(phi);
  _R.premultiply(_T);
  _T.makeTranslation(0, -R, -KATANA.rootZ);
  _R.multiply(_T);
  // Seated: model = line x inverse(guard). Drawn: model = line x inverse(guard) x turn. Guard = model x guard.
  _L.compose(lineP, lineQ, _one).multiply(GUARD_INV).multiply(_R).multiply(GUARD_IN_MODEL);
  _L.decompose(out.guard, _lq, _s);
  out.dir.set(0, 0, -1).applyQuaternion(_lq);
  out.edge.set(0, -1, 0).applyQuaternion(_lq);
  return out;
}
