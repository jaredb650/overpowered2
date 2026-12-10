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
import { bladePose, guardFrame, poseKatana, type BladePose } from './katanaKit';
import { SAYA } from './models/saya';
import { HANDS } from './poses';
import type { ExecHands } from './execution';
import type { KatanaSheathState } from '../melee/katanaSheath';
import {
  BOOST_SLASH_DURATION, DASH_SLASH_DURATION, DRAW_SLASH_DURATION, FLICK_CAST_AT, SHEATH_CLICK_AT, SHEATH_DURATION,
} from '../melee/katanaSheath';
import {
  BEAM_GONE, CLEAR, DASH, HIP, HOME, LAID, LIFT, MOUTH_KEYS, NOTO, PLAIN, POINT_IN, READY, REST, SHING, SHOW, SLANT,
  STOP, THUMB, TIP_ALONG, blendLine, blendPose, contact, copyLine, cutPose, drawLine, drawnAt, homeDrawn, line,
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
_contact.P.set(0, -0.08, -1.35);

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
/** Neutral drawn katana pose in view space (matches the resting right-hand hold entering a flick or clean sheath). */
const _drawnRest: BladePose = (() => {
  const p = bladePose();
  cutPose(p, STOP, _contact);
  return p;
})();

const keyV = (k: { v: number }): number => k.v;

/** Duration of the smooth hip raise from under the screen when equipping the katana. */
const EQUIP_RAISE_SECS = 0.14;

/** Damped 0..1 weight for right-hand upright mid-sheath carry while the left hand is busy. */
let carryR = 0;

/** Clears internal transition weights (called on rig reset or weapon equip). */
export function resetKatanaIaido(): void {
  carryR = 0;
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
  p.y += (0.0039 - Math.abs(Math.sin(phase)) * 0.0078) * bob;
  r.z += Math.cos(phase) * 0.012 * bob;
  r.x += (Math.abs(Math.sin(phase)) - 0.5) * 0.008 * bob;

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
export function applyKatanaIaido(hands: ExecHands, v: KatanaIaidoView, motion?: KatanaMotion | null): void {
  if (hands.execActive) return;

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
      const raiseU = clamp(v.timer / EQUIP_RAISE_SECS, 0, 1);
      readyLine(_line, SHOW + (READY - SHOW) * raiseU);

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
        _tp.set(-mv.handX, mv.handY, mv.handZ);
        _tq.setFromEuler(_handEuler.set(mv.handPitch, -mv.handYaw, -mv.handRoll));
        _rp.lerp(_tp, ww);
        _rq.slerp(_tq, ww);
        lerpPoseInPlace(hands.R.pose, HANDS.open, mv.handOpen * ww);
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
        _tp.set(mv.handX, mv.handY, mv.handZ);
        _tq.setFromEuler(_handEuler.set(mv.handPitch, mv.handYaw, mv.handRoll));
        _lp.lerp(_tp, mw);
        _lq.slerp(_tq, mw);
        lerpPoseInPlace(hands.L.pose, HANDS.open, mv.handOpen * mw);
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
      const endT = isBoost ? 0.64 : isDash ? 0.62 : 0.56;
      const t = THUMB + (endT - THUMB) * clamp(v.timer / dur, 0, 1);
      if (t < CLEAR) {
        drawLine(_line, t, _contact);
        onLine(_pose, _line, drawnAt(t));
      } else {
        restLine(_line, t, _contact);
        cutPose(_pose, Math.min(t, STOP), _contact);
      }
      poseKatana(hands, _pose.guard, _pose.dir, _pose.edge, 'one', PLAIN);
      hands.L.shown = true;
      hands.L.pose.set(HANDS.hilt);
      placeLeftOnMouth(hands.prop('sheath'), hands.L, _line);
      hands.bladeBlood(blood);
      if (v.energy) {
        if (t < SHING) hands.beam(0);
        else if (t < CLEAR) hands.beam(inOut(seg(t, SHING, CLEAR - 0.005)));
        else hands.beam(1);
      } else {
        hands.beam(1);
      }
      const trailOn = t >= CLEAR && t <= (isBoost ? 0.61 : isDash ? 0.58 : STOP + 0.04);
      hands.trail(trailOn, isBoost ? 0.22 : isDash ? 0.14 : 0.08);
      break;
    }

    case 'flicking': {
      shakePose(_pose, v.timer, _drawnRest, false);
      poseKatana(hands, _pose.guard, _pose.dir, _pose.edge, 'one', PLAIN);
      hands.L.shown = !v.energy;
      hands.L.pose.set(HANDS.hilt);
      copyLine(_line, REST);
      placeLeftOnMouth(hands.prop('sheath'), hands.L, _line);
      hands.bladeBlood(v.timer < FLICK_CAST_AT ? blood : 0);
      hands.beam(1);
      hands.trail(v.timer >= SHAKE.snap && v.timer <= SHAKE.snap + SHAKE.snapSecs + 0.025, 0.07);
      break;
    }

    case 'sheathing': {
      const clickU = clamp(v.timer / SHEATH_CLICK_AT, 0, 1);
      const t = LIFT + (HOME - LIFT) * clickU;
      const fromPose = v.sheathFromFlick ? _shakeEnd : _drawnRest;
      _fromPose.guard.copy(fromPose.guard);
      _fromPose.dir.copy(fromPose.dir);
      _fromPose.edge.copy(fromPose.edge);

      if (v.timer <= SHEATH_CLICK_AT) {
        notoLine(_line, t, REST);
        if (t < LAID) {
          copyLine(_cl, NOTO).p.addScaledVector(NOTO.d, smoothAt(MOUTH_KEYS, t, keyV));
          notoPose(_laid, t, _cl, v.energy ? BEAM_GONE : HOME);
          blendPose(_pose, _fromPose, _laid, inOut(seg(t, LIFT, LAID)));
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
      hands.bladeBlood(blood);
      if (v.energy) {
        if (t < POINT_IN) hands.beam(1);
        else hands.beam(clamp(homeDrawn(t, BEAM_GONE) / TIP_ALONG, 0, 1));
      } else {
        hands.beam(1);
      }
      hands.trail(false);
      break;
    }

    case 'drawn':
      break;
  }
}
