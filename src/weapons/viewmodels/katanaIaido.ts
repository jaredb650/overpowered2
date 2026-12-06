/**
 * First-person katana Iaido pose driver: reuses the exact view-space sheath, draw, cut, blood-shake
 * and noto (sheathing) mathematics from `katanaDraw.ts` and `katanaShake.ts` to drive `ExecHands`.
 *
 * No new animation clips are authored here — every motion comes straight from the existing execution
 * scenes factored into reusable functions. Zero per-frame allocations.
 */
import * as THREE from 'three';
import { clamp } from '../../core/math';
import { inOut, seg } from './curves';
import { bladePose, poseKatana, type BladePose } from './katanaKit';
import { HANDS } from './poses';
import type { ExecHands } from './execution';
import type { KatanaSheathState } from '../melee/katanaSheath';
import {
  DASH_SLASH_DURATION, DRAW_SLASH_DURATION, FLICK_CAST_AT, SHEATH_CLICK_AT, SHEATH_DURATION,
} from '../melee/katanaSheath';
import {
  BEAM_GONE, CLEAR, DASH, HIP, HOME, LAID, LIFT, MOUTH_KEYS, NOTO, PLAIN, POINT_IN, READY, REST, SHING, SHOW, SLANT,
  STOP, THUMB, TIP_ALONG, blendLine, blendPose, contact, copyLine, cutPose, drawLine, drawnAt, homeDrawn, line,
  notoLine, notoPose, onLine, placeLeftOnMouth, planeAxes, readyLine, restLine,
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
}

const SLANT_RAD = (SLANT * Math.PI) / 180;
const _contact = planeAxes(
  contact(),
  new THREE.Vector3(Math.sin(SLANT_RAD), -Math.cos(SLANT_RAD), 0),
  new THREE.Vector3(0, 0, 1),
);
_contact.P.set(0, -0.08, -1.35);

const _line = line();
const _cl = line();
const _homeLine = line();
const _pose = bladePose();
const _laid = bladePose();
const _fromPose = bladePose();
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

/**
 * Drives `ExecHands` for the active Iaido state (`sheathed`, `drawing`, `dashSlashing`, `flicking`, `sheathing`).
 * Does nothing if an execution scene currently owns `ExecHands` (`hands.execActive`).
 */
export function applyKatanaIaido(hands: ExecHands, v: KatanaIaidoView): void {
  if (hands.execActive) return;

  hands.setKatana({ energy: v.energy });
  hands.setProp('katana', 'R', true, 'gripR');
  hands.setProp('sheath', 'L', !v.energy, 'mouth');
  hands.clipBlade(null);

  const blood = v.energy ? 0 : (v.bloody ? Math.max(0.85, v.bloodAmount) : 0);

  switch (v.state) {
    case 'sheathed': {
      const raiseU = clamp(v.timer / EQUIP_RAISE_SECS, 0, 1);
      readyLine(_line, SHOW + (READY - SHOW) * raiseU);
      // Gentle living breath at the hip once raised.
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

    case 'drawing':
    case 'dashSlashing': {
      const dur = v.state === 'dashSlashing' ? DASH_SLASH_DURATION : DRAW_SLASH_DURATION;
      const endT = v.state === 'dashSlashing' ? 0.62 : 0.56;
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
      const trailOn = t >= CLEAR && t <= (v.state === 'dashSlashing' ? 0.58 : STOP + 0.04);
      hands.trail(trailOn, v.state === 'dashSlashing' ? 0.14 : 0.08);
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
