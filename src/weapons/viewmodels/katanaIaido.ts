/**
 * First-person katana Iaido pose driver: reuses the exact view-space sheath, draw, cut, blood-shake
 * and noto (sheathing) mathematics from `katanaDraw.ts` and `katanaShake.ts` to drive `ExecHands`.
 *
 * While `sheathed`, the weapon also participates in the rig's living motion (breathing, stride bob,
 * look lag, body inertia, sprint/slide/wall tilt, kick dip, `MoveAnim` offsets) and frees either hand
 * for parkour (`MoveAnim`: wall-run left/right, mantle, vault, wall climb/cling, slide brace, slam)
 * and off-hand actions (`Offhand`: grenade, walkie-talkie, laser designator, stim, sonar tap).
 * Whenever one hand leaves the sheath, the other hand grips the middle of the sheath (`carryR` /
 * `carryL`) with the hilt pointing upwards. Zero per-frame allocations.
 */
import * as THREE from 'three';
import { clamp, damp, smoothstep } from '../../core/math';
import type { MovePose } from '../../core/contracts';
import { inOut, seg } from './curves';
import { bladePose, carryBlade, guardFrame, poseKatana, type BladePose } from './katanaKit';
import { REST as SWORD_REST } from './models/swordClip';
import { KATANA } from './models/sword';
import { SAYA } from './models/saya';
import { HANDS } from './poses';
import type { ExecHands } from './execution';
import type { KatanaSheathState } from '../melee/katanaSheath';
import {
  BOOST_SLASH_DURATION, DASH_SLASH_CLEAR_AT, DASH_SLASH_DURATION, DRAW_SLASH_DURATION, DRAW_SLASH_IMPACT,
  FLICK_CAST_AT, SHEATH_CLICK_AT, SHEATH_DURATION, SHEATH_POINT_IN_AT,
} from '../melee/katanaSheath';
import {
  BEAM_GONE, CLEAR, CLEAR_DRAWN, DASH, HIP, HIT, HOME, LAID, LIFT, MOUTH_KEYS, NOTO, PLAIN, POINT_IN, READY, REST, SHING, SHOW, SLANT,
  STOP, THUMB, TIP_ALONG, blendLine, clearLine, contact, copyLine, cutPose, drawnAt, homeDrawn, line,
  notoLine, notoPose, onLine, placeLeftOnMouth, planeAxes, readyLine, restLine, type Line,
} from '../../enemies/outpost/executions/scenes/katanaDraw';
import { END_DIR, END_EDGE, END_GUARD, SHAKE, shakePose } from '../../enemies/outpost/executions/scenes/katanaShake';
import { smoothAt } from '../../enemies/outpost/executions/scene';

export interface KatanaIaidoView {
  state: KatanaSheathState;
  timer: number;
  energy: boolean;
  bloody: boolean;
  sheathFromFlick: boolean;
  /** Subtle bob/breathing phase in seconds, for organic stillness at the hip. */
  bobTime: number;
  /** Current blade blood coverage (0..1) from the weapon BloodCoat or bloody flag. */
  bloodAmount: number;
  /** True while the active `dashSlashing` state is a Jump-Jet Boost Slash. */
  boost?: boolean;
}

/**
 * Snapshot of the rig's living motion, parkour `MoveAnim`, and `Offhand` state for this frame.
 * Populated into a single reused struct by `Rig` so `applyKatanaIaido` allocates nothing per frame.
 */
/** A wrist a move has taken: in the view, with how far the fingers are closed. */
export interface MoveHand {
  readonly p: THREE.Vector3;
  readonly q: THREE.Quaternion;
  curl: number;
}

export interface KatanaMotion {
  dt: number;
  time: number;
  stridePhase: number;
  bobW: number;
  runW: number;
  fastW: number;
  slideW: number;
  wallW: number;
  wallSide: number;
  slamW: number;
  airW: number;
  kickDip: number;
  lookPx: number;
  lookPy: number;
  lookRx: number;
  lookRy: number;
  lookRz: number;
  movePx: number;
  movePy: number;
  movePz: number;
  moveRx: number;
  moveRy: number;
  moveRz: number;
  moveCalm: number;
  handFree: number;
  swapFree: number;
  swapW: number;
  move: MovePose | null;
  /** Where the move wants each wrist, holds in the world already brought into the view. Without them, `move`'s own poses. */
  moveL?: MoveHand;
  moveR?: MoveHand;
  offhandW: number;
  readonly offhandPos: THREE.Vector3;
  readonly offhandQuat: THREE.Quaternion;
  offhandPose: Float32Array;
  offhandTrigger: number;
}

function setLine(out: Line, p: readonly [number, number, number], d: readonly [number, number, number], edge: readonly [number, number, number]): Line {
  out.p.set(p[0], p[1], p[2]);
  out.d.set(d[0], d[1], d[2]).normalize();
  out.e.set(edge[0], edge[1], edge[2]);
  out.e.addScaledVector(out.d, -out.d.dot(out.e)).normalize();
  return out;
}

function mirrorLineX(src: Line): Line {
  const out = line();
  out.p.set(-src.p.x, src.p.y, src.p.z);
  out.d.set(-src.d.x, src.d.y, src.d.z).normalize();
  out.e.set(-src.e.x, src.e.y, src.e.z);
  out.e.addScaledVector(out.d, -out.d.dot(out.e)).normalize();
  return out;
}

/**
 * Right-hand upright mid-sheath carry (`sheath.carryR` at w = SAYA.carry = 0.30 m):
 * right fist grips the middle of the sheath on the lower-right (cleanly above the bottom HUD),
 * hilt pointing upwards and slightly forward/inward with comfortable top headroom so the tsuba,
 * red kurikata cord, and wrapped hilt frame the right side while leaving the centre and left half
 * wide open for wall-runs, ledges, vaults, and off-hand gear.
 * Spine (`-edge`) faces forward-inward so the right wrist stays straight along the forearm.
 */
export const CARRY_R: Line = setLine(line(), [0.25, 0.08, -0.63], [-0.15, -0.87, 0.47], [0.76, -0.22, 0.61]);
/** Exact X-mirror for the left hand (`sheath.carryL`) during right-side wall-runs and wall-clings. */
export const CARRY_L: Line = mirrorLineX(CARRY_R);

/**
 * One-handed upright carry for the energy blade (no sheath: unlit emitter hilt held on `gripR` / `gripLtop`
 * with the emitter pointing upwards and slightly forward, edge facing forward-inward for straight wrists).
 */
export const ENERGY_CARRY_R: Line = setLine(line(), [0.22, -0.06, -0.46], [-0.14, 0.96, -0.24], [-0.74, 0.28, -0.61]);
export const ENERGY_CARRY_L: Line = mirrorLineX(ENERGY_CARRY_R);

const SLANT_RAD = (SLANT * Math.PI) / 180;
const _contact = planeAxes(
  contact(),
  new THREE.Vector3(Math.sin(SLANT_RAD), -Math.cos(SLANT_RAD), 0),
  new THREE.Vector3(0, 0, 1),
);
// Gameplay uses a narrower camera than the execution. Keep the extended arm inside
// its reach so the top of the sleeve stays beyond the right or bottom edge.
_contact.P.set(0, -0.14, -1.09);

const _line = line();
const _targetLine = line();
const _cl = line();
const _homeLine = line();
const _pose = bladePose();
const _laid = bladePose();
const _fromPose = bladePose();
const _lineQ = new THREE.Quaternion();
const _motionQ = new THREE.Quaternion();
const _dp = new THREE.Vector3();
const _dr = new THREE.Vector3();
const _pivot = new THREE.Vector3();
const _rp = new THREE.Vector3();
const _rq = new THREE.Quaternion();
const _lp = new THREE.Vector3();
const _lq = new THREE.Quaternion();
const _tp = new THREE.Vector3();
const _tq = new THREE.Quaternion();
const _gunEuler = new THREE.Euler(0, 0, 0, 'XYZ');
const _handEuler = new THREE.Euler(0, 0, 0, 'YXZ');

const _shakeEnd: BladePose = {
  guard: END_GUARD.clone(),
  dir: END_DIR.clone().normalize(),
  edge: END_EDGE.clone().normalize(),
};
const keyV = (k: { v: number }): number => k.v;

// Retime the execution for the three gameplay clocks. Pass through the contact key
// at speed, then brake into the recovery. Only the time after the cut stretches on boost.
const DRAW = [
  { t: 0, v: THUMB }, { t: 0.021, v: DASH }, { t: 0.079, v: CLEAR },
  { t: DRAW_SLASH_IMPACT, v: HIT }, { t: 0.155, v: STOP },
];
const DASH_DRAW = [
  { t: 0, v: THUMB }, { t: 0.009, v: DASH }, { t: DASH_SLASH_CLEAR_AT, v: CLEAR },
  { t: 0.082, v: HIT }, { t: 0.142, v: STOP },
];
const SHEATHE = [
  { t: 0, v: LIFT }, { t: 0.12, v: LAID }, { t: SHEATH_POINT_IN_AT, v: POINT_IN }, { t: SHEATH_CLICK_AT, v: HOME },
];

const _drawn = bladePose();
const _entryLine = line();
const _clear = clearLine(line(), _contact);
const _clearPose = onLine(bladePose(), _clear, CLEAR_DRAWN);
const _scale = new THREE.Vector3();
const _tilt = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), KATANA.chordTilt);
let previous: KatanaSheathState = 'drawn';
let previousTimer = 0;
// null means the point is clear. Store the distance along the curve, not the
// straight-line distance from guard to mouth, so a reversal has no one-frame slip.
let extension: number | null = 0;
let entryDrawn: number | null = 0;
let beam = 0;
let entryBeam = 0;
const _entryL = new THREE.Vector3(), _entryLQ = new THREE.Quaternion();
const _entryR = new THREE.Vector3(), _entryRQ = new THREE.Quaternion();
const _fingersL = new Float32Array(HANDS.hilt.length);
const _fingersR = new Float32Array(HANDS.hilt.length);
let transferL = false, transferR = false;

/** The live guard socket includes the rig's look lag, breathing and body motion. */
function drawnPose(guard?: THREE.Object3D): void {
  if (guard) {
    guard.matrixWorld.decompose(_drawn.guard, _tq, _scale);
  } else {
    const [x, y, z, rx, ry, rz] = SWORD_REST;
    _tq.setFromEuler(_gunEuler.set(rx, ry, rz));
    _drawn.guard.set(0, 0, KATANA.guardZ).applyQuaternion(_tq).add(_tp.set(x, y, z));
    _tq.multiply(_tilt);
  }
  _drawn.dir.set(0, 0, -1).applyQuaternion(_tq);
  _drawn.edge.set(0, -1, 0).applyQuaternion(_tq);
}

/** Hand off between the mouth and the rear grip, loosening the fingers in transit.
 * The empty sheath stays at the hip when the hand comes back to the sword. */
function regrip(hands: ExecHands, weight: number, releasing = false): void {
  if (weight <= 0) return;
  guardFrame(_line.d, _line.e, _lineQ);
  hands.placePropDirect('sheath', 'line', _line.p, _lineQ);
  if (!releasing) hands.gripTarget('katana', 'gripL', _lp, _lq);
  const arc = 4 * weight * (1 - weight);
  hands.L.position.lerp(releasing ? _entryL : _lp, weight);
  hands.L.position.y -= 0.055 * arc;
  hands.L.quaternion.slerp(releasing ? _entryLQ : _lq, weight);
  lerpPoseInPlace(hands.L.pose, HANDS.relaxed, 0.72 * arc);
}

function startIaido(hands: ExecHands, v: KatanaIaidoView): void {
  if (v.state === 'drawing' || v.state === 'dashSlashing') {
    // A click can interrupt a flick, reverse a partial sheath or turn an in-progress
    // draw into a dash. Preserve the current extension and both frames on that tick.
    transferL = transferR = false;
    if (previous === 'drawn') {
      copyLine(_entryLine, HIP);
      entryDrawn = 0;
      entryBeam = 0;
    } else {
      entryDrawn = extension;
      entryBeam = beam;
      hands.propSocketWorld('sheath', 'line', _entryLine.p, _tq);
      _entryLine.d.set(0, 0, -1).applyQuaternion(_tq);
      _entryLine.e.set(0, -1, 0).applyQuaternion(_tq);
      hands.propSocketWorld('katana', 'guard', _fromPose.guard, _tq);
      _fromPose.dir.set(0, 0, -1).applyQuaternion(_tq);
      _fromPose.edge.set(0, -1, 0).applyQuaternion(_tq);
      // A hand can be on a wall, holding gear or carrying the middle of the
      // sheath. Only a detached hand needs to travel back to its socket.
      _entryL.copy(hands.L.position);
      _entryLQ.copy(hands.L.quaternion);
      _fingersL.set(hands.L.pose);
      _entryR.copy(hands.R.position);
      _entryRQ.copy(hands.R.quaternion);
      _fingersR.set(hands.R.pose);
      hands.propSocketWorld('sheath', 'mouth', _lp, _lq);
      hands.propSocketWorld('katana', 'gripR', _rp, _rq);
      transferL = _lp.distanceToSquared(_entryL) > 1e-6 || _lq.angleTo(_entryLQ) > 0.01;
      transferR = _rp.distanceToSquared(_entryR) > 1e-6 || _rq.angleTo(_entryRQ) > 0.01;
    }
  } else if (v.state === 'flicking' || v.state === 'sheathing') {
    const start = v.state === 'sheathing' && v.sheathFromFlick ? _shakeEnd : _drawn;
    _fromPose.guard.copy(start.guard);
    _fromPose.dir.copy(start.dir);
    _fromPose.edge.copy(start.edge);
    // Release from the rear grip as it was on entry. Following the rising
    // hilt with the empty hand would drag it back across the picture.
    poseKatana(hands, start.guard, start.dir, start.edge, 'one', PLAIN);
    hands.gripTarget('katana', 'gripL', _entryL, _entryLQ);
  }
  previous = v.state;
}

/** Duration of the smooth hip raise from under the screen when equipping the katana. */
const EQUIP_RAISE_SECS = 0.14;

/** Damped 0..1 weight for right-hand upright mid-sheath carry while the left hand is busy. */
let carryR = 0;

/** Clears internal transition weights (called on rig reset or weapon equip). */
export function resetKatanaIaido(): void {
  carryR = 0;
  previous = 'drawn';
  previousTimer = 0;
}

function blendPoseInto(dst: Float32Array, a: Float32Array, b: Float32Array, w: number): void {
  const inv = 1 - w;
  for (let i = 0; i < dst.length; i++) dst[i] = a[i]! * inv + b[i]! * w;
}

function lerpPoseInPlace(dst: Float32Array, target: Float32Array, w: number): void {
  if (w <= 0) return;
  const inv = 1 - w;
  for (let i = 0; i < dst.length; i++) dst[i] = dst[i]! * inv + target[i]! * w;
}

/**
 * Computes living rig motion offsets (`_dp`, `_dr`) matching `Rig.composeGun` so the sheathed katana
 * breathes, bobs with footsteps, leans with sprint/slide/wall-run/slam, reacts to look lag and body
 * inertia, follows `MoveAnim.gun*`, and clears out of frame for kicks.
 */
function computeSheathMotion(m: KatanaMotion, carry: number, swapW: number, raiseU: number): void {
  const t = m.time;
  const idle = 1 - m.bobW;
  const side = 1 - 2 * swapW;
  // Two-handed hip Iaido stays slightly steadier than a floating gun; one-handed upright carry moves freely.
  const amp = (0.65 + 0.35 * carry) * raiseU;
  const p = _dp.set(0, 0, 0);
  const r = _dr.set(0, 0, 0);

  // Breathing.
  p.y += Math.sin(t * 1.35) * 0.0022 * idle * amp;
  p.x += Math.sin(t * 0.82 + 1) * 0.0012 * idle * amp;
  r.x += Math.sin(t * 1.35 + 0.6) * 0.0032 * idle * amp;
  r.z += Math.sin(t * 0.61) * 0.0026 * idle * amp;

  // Footstep stride bob.
  const phase = m.stridePhase * Math.PI;
  const bob = m.bobW * amp;
  p.x += Math.cos(phase) * 0.0062 * bob;
  p.y += Math.cos(phase * 2) * 0.0039 * bob;
  r.z += Math.cos(phase - 0.24) * 0.012 * bob;
  r.x -= Math.cos(phase * 2 - 0.36) * 0.004 * bob;

  // Run / fast sprint.
  const run = m.runW * amp;
  p.x += run * 0.006 * side;
  p.y -= run * 0.012;
  p.z += run * 0.01;
  r.x -= run * 0.045;
  r.y += run * 0.07 * side;
  r.z -= run * 0.06 * side;

  const fast = m.fastW * amp;
  p.x += fast * 0.014 * side;
  p.y -= fast * 0.016;
  p.z += fast * 0.022;
  r.x -= fast * 0.11;
  r.y += fast * 0.1 * side;
  r.z -= fast * 0.1 * side;

  // Slide cant.
  const slide = m.slideW * amp;
  p.x -= slide * 0.012 * side;
  p.y += slide * 0.01;
  p.z += slide * 0.006;
  r.z += slide * 0.16 * side;
  r.x += slide * 0.035;

  // Hand-off arc when passing across to left hand for right-side wall-run / cling.
  if (swapW > 0) {
    const arc = Math.sin(Math.PI * swapW) * raiseU;
    p.y -= 0.028 * arc;
    p.z += 0.018 * arc;
    r.x -= 0.14 * arc;
  }

  // Wall-run lean away from the wall.
  const wall = m.wallW * m.wallSide * amp;
  p.x -= wall * 0.014;
  r.z -= wall * 0.14;
  r.y += wall * 0.025;

  // Slam & air float.
  p.y += m.slamW * 0.045 * amp + m.airW * 0.006 * amp;
  r.x += m.slamW * 0.22 * amp;

  // Parkour body layer (`MoveAnim.gun*`).
  const mv = m.move;
  if (mv) {
    const c = m.moveCalm * raiseU;
    p.x += mv.gunX * c * side;
    p.y += mv.gunY * c;
    p.z += mv.gunZ * c;
    r.x += mv.gunPitch * c;
    r.y += mv.gunYaw * c * side;
    r.z += mv.gunRoll * c * side;
  }

  // Sparta kick / head stomp dip.
  const kd = m.kickDip;
  if (kd > 0) {
    const e = kd * kd * (3 - 2 * kd);
    p.x += 0.085 * e * side;
    p.y -= 0.145 * e;
    p.z += 0.068 * e;
    r.x -= 0.38 * e;
    r.y -= 0.22 * e * side;
    r.z -= 0.36 * e * side;
  }

  // Look lag & body inertia.
  p.x += (m.lookPx + m.movePx) * amp;
  p.y += (m.lookPy + m.movePy) * amp;
  p.z += m.movePz * amp;
  r.x += (m.lookRx + m.moveRx) * amp;
  r.y += (m.lookRy + m.moveRy) * amp;
  r.z += (m.lookRz + m.moveRz) * amp;
}

/**
 * Drives `ExecHands` for the active Iaido state (`sheathed`, `drawing`, `dashSlashing`, `flicking`, `sheathing`).
 * Does nothing if an execution scene currently owns `ExecHands` (`hands.execActive`).
 */
export function applyKatanaIaido(hands: ExecHands, v: KatanaIaidoView, motion?: KatanaMotion | null, guard?: THREE.Object3D): void {
  if (hands.execActive) return;

  if (v.state !== 'sheathed') drawnPose(guard);
  if (v.state !== previous || v.timer < previousTimer) startIaido(hands, v);
  previousTimer = v.timer;
  hands.setKatana({ energy: v.energy });
  hands.setProp('katana', 'R', true, 'gripR');
  hands.setProp('sheath', 'L', !v.energy, 'mouth');
  hands.clipBlade(null);

  const blood = v.energy ? 0 : (v.bloody ? Math.max(0.85, v.bloodAmount) : 0);

  if (v.state !== 'sheathed') {
    carryR = 0;
    hands.clearDirect();
    hands.R.relief = undefined;
    hands.L.relief = undefined;
    hands.R.trigger = 0;
    hands.L.trigger = 0;
  }

  switch (v.state) {
    case 'sheathed': {
      extension = 0;
      beam = 0;
      const raiseU = clamp(v.timer / EQUIP_RAISE_SECS, 0, 1);
      readyLine(_line, SHOW + (READY - SHOW) * inOut(raiseU));
      const lift = Math.sin(Math.PI * inOut(raiseU));
      _line.p.x -= 0.038 * lift;
      _line.p.z += 0.032 * lift;

      if (!motion) {
        // Standalone / legacy caller without rig motion: keep the original hip stance.
        hands.clearDirect();
        hands.R.relief = undefined;
        hands.L.relief = undefined;
        hands.R.trigger = 0;
        hands.L.trigger = 0;
        if (raiseU >= 1) {
          _line.p.y += Math.sin(v.bobTime * 1.8) * 0.004;
          _line.p.x += Math.cos(v.bobTime * 0.9) * 0.002;
        }
        onLine(_pose, _line, 0);
        poseKatana(hands, _pose.guard, _pose.dir, _pose.edge, 'one', PLAIN);
        hands.L.shown = true;
        hands.L.pose.set(HANDS.hilt);
        placeLeftOnMouth(hands.prop('sheath'), hands.L, _line);
        hands.bladeBlood(blood);
        hands.beam(v.energy ? 0 : 1);
        hands.trail(false);
        break;
      }

      const mv = motion.move;
      const ow = clamp(motion.offhandW, 0, 1);
      const sw = clamp(motion.swapW, 0, 1);
      const mw = mv && mv.handSide < 0 ? mv.handW * motion.handFree * (1 - ow) : 0;
      const ww = mv && mv.handSide > 0 ? mv.handW * motion.swapFree : 0;

      // Whenever the left hand leaves for a wall, ledge, vault, climb, floor, or off-hand device,
      // lift the sheathed katana upright into the right-hand mid-sheath carry pose.
      const leftBusy = ow > 0.01 || mw > 0.01;
      const wantCarryR = leftBusy && sw < 0.05 ? 1 : 0;
      if (motion.dt > 0) {
        carryR = damp(carryR, wantCarryR, wantCarryR > carryR ? 22 : 11, motion.dt);
        if (wantCarryR === 0 && carryR < 1e-3) carryR = 0;
      } else {
        carryR = wantCarryR;
      }

      // Blend the base line from HIP -> CARRY_R (right hand upright) -> CARRY_L (left hand upright for right-wall).
      const carryRGoal = v.energy ? ENERGY_CARRY_R : CARRY_R;
      const carryLGoal = v.energy ? ENERGY_CARRY_L : CARRY_L;
      const rWeight = carryR * raiseU;
      const lWeight = sw * raiseU;
      const totalCarry = clamp(Math.max(rWeight, lWeight), 0, 1);

      if (rWeight > 1e-4) {
        blendLine(_targetLine, _line, carryRGoal, rWeight);
        copyLine(_line, _targetLine);
      }
      if (lWeight > 1e-4) {
        blendLine(_targetLine, _line, carryLGoal, lWeight);
        copyLine(_line, _targetLine);
      }

      // Apply living rig motion around the holding pivot so rotational sway never stretches the arm.
      guardFrame(_line.d, _line.e, _lineQ);
      computeSheathMotion(motion, totalCarry, lWeight, raiseU);
      const pivotAlong = v.energy ? 0 : SAYA.carry * totalCarry;
      _pivot.copy(_line.p).addScaledVector(_line.d, pivotAlong);
      _motionQ.setFromEuler(_gunEuler.set(_dr.x, _dr.y, _dr.z));
      _line.p.sub(_pivot).applyQuaternion(_motionQ).add(_pivot).add(_dp);
      _lineQ.premultiply(_motionQ);

      // Lock both sheath and seated katana directly to `_line` (zero drift during hand slides/hand-offs).
      hands.placePropDirect('sheath', 'line', _line.p, _lineQ);
      hands.placePropDirect('katana', 'guard', _line.p, _lineQ);

      // --- Right hand: katana gripR <-> sheath carryR <-> right-wall MoveAnim pose.
      hands.propSocketWorld('katana', 'gripR', _rp, _rq);
      hands.R.pose.set(HANDS.hilt);
      if (!v.energy && rWeight > 1e-4) {
        const regripR = smoothstep(0.05, 0.72, rWeight);
        hands.propSocketWorld('sheath', 'carryR', _tp, _tq);
        _rp.lerp(_tp, regripR);
        _rq.slerp(_tq, regripR);
        const easeOpen = 0.35 * Math.sin(Math.PI * regripR);
        blendPoseInto(hands.R.pose, HANDS.hilt, HANDS.relaxed, easeOpen);
      }
      if (mv && ww > 0.001) {
        if (motion.moveR) {
          _tp.copy(motion.moveR.p);
          _tq.copy(motion.moveR.q);
        } else {
          _tp.set(-mv.handX, mv.handY, mv.handZ);
          _tq.setFromEuler(_handEuler.set(mv.handPitch, -mv.handYaw, -mv.handRoll));
        }
        _rp.lerp(_tp, ww);
        _rq.slerp(_tq, ww);
        lerpPoseInPlace(hands.R.pose, HANDS.open, mv.handOpen * ww);
        lerpPoseInPlace(hands.R.pose, HANDS.foregrip, (motion.moveR?.curl ?? mv.handCurl ?? 0) * ww);
      }
      hands.R.position.copy(_rp);
      hands.R.quaternion.copy(_rq);
      hands.R.shown = true;
      hands.R.trigger = 0;
      hands.R.relief = 1 - ww;

      // --- Left hand: sheath mouth <-> sheath carryL (or energy gripLtop) <-> offhand <-> left-side MoveAnim pose.
      hands.propSocketWorld('sheath', 'mouth', _lp, _lq);
      hands.L.pose.set(HANDS.hilt);
      if (lWeight > 1e-4) {
        // Complete the regrip onto `carryL` before `MoveAnim` pulls the right hand to the right wall (swapT >= 0.5).
        const regripL = smoothstep(0.02, 0.48, lWeight);
        if (v.energy) hands.propSocketWorld('katana', 'gripLtop', _tp, _tq);
        else hands.propSocketWorld('sheath', 'carryL', _tp, _tq);
        _lp.lerp(_tp, regripL);
        _lq.slerp(_tq, regripL);
        const easeOpen = 0.35 * Math.sin(Math.PI * regripL);
        blendPoseInto(hands.L.pose, HANDS.hilt, HANDS.relaxed, easeOpen);
      }
      if (ow > 0.001) {
        _lp.lerp(motion.offhandPos, ow);
        _lq.slerp(motion.offhandQuat, ow);
        lerpPoseInPlace(hands.L.pose, motion.offhandPose, ow);
        hands.L.trigger = motion.offhandTrigger * ow;
      } else {
        hands.L.trigger = 0;
      }
      if (mv && mw > 0.001) {
        if (motion.moveL) {
          _tp.copy(motion.moveL.p);
          _tq.copy(motion.moveL.q);
        } else {
          _tp.set(mv.handX, mv.handY, mv.handZ);
          _tq.setFromEuler(_handEuler.set(mv.handPitch, mv.handYaw, mv.handRoll));
        }
        _lp.lerp(_tp, mw);
        _lq.slerp(_tq, mw);
        lerpPoseInPlace(hands.L.pose, HANDS.open, mv.handOpen * mw);
        lerpPoseInPlace(hands.L.pose, HANDS.foregrip, (motion.moveL?.curl ?? mv.handCurl ?? 0) * mw);
      }
      hands.L.position.copy(_lp);
      hands.L.quaternion.copy(_lq);
      hands.L.shown = true;
      hands.L.relief = (1 - ow) * (1 - mw);

      hands.bladeBlood(blood);
      hands.beam(v.energy ? 0 : 1);
      hands.trail(false);
      break;
    }

    case 'drawing':
    case 'dashSlashing': {
      const isDash = v.state === 'dashSlashing';
      const isBoost = isDash && v.boost === true;
      const dur = isBoost ? BOOST_SLASH_DURATION : isDash ? DASH_SLASH_DURATION : DRAW_SLASH_DURATION;
      const keys = isDash ? DASH_DRAW : DRAW;
      const t = smoothAt(keys, v.timer, keyV);
      const clearAt = keys[2]!.t;
      const stopAt = keys[4]!.t;
      const recover = inOut(seg(v.timer, stopAt, dur));
      if (t < CLEAR) {
        const u = inOut(seg(v.timer, 0, clearAt));
        blendLine(_line, _entryLine, _clear, u);
        if (entryDrawn === null) {
          extension = null;
          carryBlade(_pose, _fromPose, _clearPose, u, -0.045, 0, 0.09);
        } else {
          extension = entryDrawn + (CLEAR_DRAWN - entryDrawn) * drawnAt(t) / CLEAR_DRAWN;
          onLine(_pose, _line, extension);
          // Guide the fist through a low, forward arc. Translate the sheath with it,
          // keeping the steel seated on its exact curve until the point is free.
          onLine(_laid, _entryLine, entryDrawn);
          _dp.lerpVectors(_laid.guard, _clearPose.guard, u).sub(_pose.guard);
          _dp.x += 0.38 * u * (1 - u);
          _dp.y -= 0.33 * u * (1 - u);
          _dp.z -= 0.57 * u * (1 - u);
          _line.p.add(_dp);
          _pose.guard.add(_dp);
        }
      } else {
        extension = null;
        restLine(_line, CLEAR + (0.62 - CLEAR) * seg(v.timer, clearAt, stopAt + 0.04), _contact);
        cutPose(_pose, t, _contact);
        if (recover > 0) {
          const arc = recover * (1 - recover);
          carryBlade(_pose, _pose, _drawn, recover, 0, 0.03, 0.105);
          _pose.guard.x += (isBoost ? 0.26 : isDash ? 0.21 : 0.14) * arc;
        }
      }
      poseKatana(hands, _pose.guard, _pose.dir, _pose.edge, 'one', PLAIN);
      hands.L.shown = true;
      hands.L.pose.set(HANDS.hilt);
      placeLeftOnMouth(hands.prop('sheath'), hands.L, _line);
      if ((transferL || transferR) && v.timer < clearAt) {
        const w = 1 - inOut(seg(v.timer, 0, clearAt * 0.85));
        if (transferL) {
          guardFrame(_line.d, _line.e, _lineQ);
          hands.placePropDirect('sheath', 'line', _line.p, _lineQ);
          hands.L.position.lerp(_entryL, w);
          hands.L.quaternion.slerp(_entryLQ, w);
          lerpPoseInPlace(hands.L.pose, _fingersL, w);
        }
        if (transferR) {
          guardFrame(_pose.dir, _pose.edge, _lineQ);
          hands.placePropDirect('katana', 'guard', _pose.guard, _lineQ);
          hands.R.position.lerp(_entryR, w);
          hands.R.quaternion.slerp(_entryRQ, w);
          lerpPoseInPlace(hands.R.pose, _fingersR, w);
        }
      }
      regrip(hands, inOut(seg(v.timer, stopAt + 0.022, dur - 0.008)));
      hands.bladeBlood(blood);
      beam = entryBeam + (1 - entryBeam) * inOut(seg(t, SHING, CLEAR - 0.005));
      hands.beam(v.energy ? beam : 1);
      hands.trail(t >= CLEAR && v.timer <= stopAt + 0.012, isBoost ? 0.22 : isDash ? 0.14 : 0.08);
      break;
    }

    case 'flicking': {
      extension = null;
      beam = 1;
      shakePose(_pose, v.timer, _fromPose, false);
      poseKatana(hands, _pose.guard, _pose.dir, _pose.edge, 'one', PLAIN);
      hands.L.shown = !v.energy;
      hands.L.pose.set(HANDS.hilt);
      copyLine(_line, REST);
      placeLeftOnMouth(hands.prop('sheath'), hands.L, _line);
      regrip(hands, 1 - inOut(seg(v.timer, 0, SHAKE.wind)), true);
      hands.bladeBlood(v.timer < FLICK_CAST_AT ? blood : 0);
      hands.beam(1);
      hands.trail(v.timer >= SHAKE.snap && v.timer <= SHAKE.snap + SHAKE.snapSecs + 0.025, 0.07);
      break;
    }

    case 'sheathing': {
      const t = smoothAt(SHEATHE, v.timer, keyV);
      if (v.timer <= SHEATH_CLICK_AT) {
        notoLine(_line, t, REST);
        if (t < LAID) {
          copyLine(_cl, NOTO).p.addScaledVector(NOTO.d, smoothAt(MOUTH_KEYS, t, keyV));
          notoPose(_laid, t, _cl, v.energy ? BEAM_GONE : HOME);
          const u = inOut(seg(t, LIFT, LAID));
          carryBlade(_pose, _fromPose, _laid, u, 0.035, -0.03, 0.07);
        } else {
          notoPose(_pose, t, _line, v.energy ? BEAM_GONE : HOME);
        }
      } else {
        // Settle the seated sheath cleanly from `notoLine(HOME)` back to `HIP` so `sheathed` has zero pop.
        notoLine(_homeLine, HOME, REST);
        const settleU = inOut(seg(v.timer, SHEATH_CLICK_AT, SHEATH_DURATION));
        blendLine(_line, _homeLine, HIP, settleU);
        onLine(_pose, _line, 0);
      }

      poseKatana(hands, _pose.guard, _pose.dir, _pose.edge, 'one', PLAIN);
      hands.L.shown = true;
      hands.L.pose.set(HANDS.hilt);
      placeLeftOnMouth(hands.prop('sheath'), hands.L, _line);
      if (!v.sheathFromFlick) regrip(hands, 1 - inOut(seg(v.timer, 0, 0.09)), true);
      hands.bladeBlood(blood);
      extension = t < POINT_IN ? null : homeDrawn(t, v.energy ? BEAM_GONE : HOME);
      beam = extension === null ? 1 : clamp(extension / TIP_ALONG, 0, 1);
      hands.beam(v.energy ? beam : 1);
      hands.trail(false);
      break;
    }

    case 'drawn':
      break;
  }
}
