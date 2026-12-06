/**
 * The parkour family (plan 8.1, job `parkour`): the wall kick (from a run, a climb or a cling), the dash kick, the vault
 * kick and the ledge kick.
 *
 * Wall-run kick (`variant` 0, owner override): spring off the wall and throw an open-side straight side kick to full
 * `reachOf` distance, hold dead at impact, then sweep the extended leg across the screen and downward in a diagonal
 * chopping roundhouse off the far bottom corner (`wallKickL` = left leg, wall on right; `wallKickR` = exact mirror).
 * Wall-run spring-off (`variant` 1) and climb/cling (`variant` 2, 3) follow plan tables 7.15 and 7.16.
 * `dashKick`, `vaultKick` and `ledgeKick` follow tables 7.17 to 7.19.
 */
import * as THREE from 'three';
import type { KickMove } from '../../../core/gameplay';
import { WALL_KICK, timesOf } from '../../melee/kickData';
import { clamp01, mix, setLeg } from './solve';
import type { Cue, KickAnim, KickDef, KickDefs, KickFrame, KickOut } from './types';

export type ParkourMove = 'wallKickL' | 'wallKickR' | 'dashKick' | 'vaultKick' | 'ledgeKick';

/** Every parkour move obeys the nine laws (`laws.test.ts`). */
export const DONE: KickMove[] = ['wallKickL', 'wallKickR', 'dashKick', 'vaultKick', 'ledgeKick'];

type V3 = readonly [number, number, number];

const _h = new THREE.Vector3();
const _a = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _toe = new THREE.Vector3();
const _h2 = new THREE.Vector3();
const _a2 = new THREE.Vector3();
const _pole2 = new THREE.Vector3();
const _toe2 = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _e1 = new THREE.Vector3();
const _e2 = new THREE.Vector3();

const smooth = (t: number): number => {
  const c = clamp01(t);
  return c * c * (3 - 2 * c);
};

const easeOut3 = (t: number): number => {
  const c = clamp01(t);
  return 1 - (1 - c) * (1 - c) * (1 - c);
};

const setV = (v: THREE.Vector3, p: V3, sx = 1): THREE.Vector3 => v.set(p[0] * sx, p[1], p[2]);

const lerpV = (a: V3, b: V3, t: number, out: THREE.Vector3, sx = 1): THREE.Vector3 =>
  out.set(mix(a[0], b[0], t) * sx, mix(a[1], b[1], t), mix(a[2], b[2], t));

const quadV = (a: V3, b: V3, c: V3, t: number, out: THREE.Vector3, sx = 1): THREE.Vector3 => {
  const u = 1 - t;
  const bx = 2 * b[0] - 0.5 * (a[0] + c[0]);
  const by = 2 * b[1] - 0.5 * (a[1] + c[1]);
  const bz = 2 * b[2] - 0.5 * (a[2] + c[2]);
  return out.set(
    (u * u * a[0] + 2 * u * t * bx + t * t * c[0]) * sx,
    u * u * a[1] + 2 * u * t * by + t * t * c[1],
    u * u * a[2] + 2 * u * t * bz + t * t * c[2],
  );
};

/** Standard right-leg rest pose (mirror `x` by `sx = -1` for the left leg). */
const REST_HIP: V3 = [0.15, -0.46, 0.14];
const REST_ANKLE: V3 = [0.22, -0.90, 0.10];
const REST_POLE: V3 = [0.20, 0.70, -0.68];
const TOE_FWD: V3 = [0, 0.42, -0.90];
const TOE_UP: V3 = [0, 0.70, -0.70];

// ---------------------------------------------------------------------------------------------------------------------
// 1. Wall kick (`wallKickL` / `wallKickR`): run with target (0), run spring-off (1), climb/cling (2, 3)
// ---------------------------------------------------------------------------------------------------------------------

/** Written for `wallKickR` (wall on left, open side on right, RIGHT leg strikes). Multiply all `x` by `side` (-1 for L). */
const WALL = {
  // Variant 0: open-side straight side kick into downward-chopping roundhouse sweep across the screen.
  hipCh: [0.16, -0.34, -0.04] as V3,
  hipOut: [0.16, -0.34, -0.26] as V3,
  hipChop: [0.02, -0.44, -0.14] as V3,
  ankleCh: [0.40, -0.38, -0.22] as V3,
  ankleOut: [0.12, -0.02, -1.08] as V3,
  /** Far corner off the opposite edge and below the bottom edge (x = -0.94 at z = -0.58 is well past |x|=0.52, |y|=0.32). */
  ankleChopEnd: [-0.94, -0.74, -0.58] as V3,
  ankleReturnMid: [-0.30, -0.98, -0.16] as V3,
  poleCh: [0.12, 0.62, -0.78] as V3,
  poleOut: [0.80, 0.42, 0.42] as V3,
  poleChop: [-0.20, 0.70, -0.68] as V3,
  /** Right-leg BLADE (toes pointing left, outer edge & sole driving straight along the side kick). */
  toeBlade: [-0.94, 0.08, 0.32] as V3,
  /** Chopping roundhouse foot turning over the top as the extended leg sweeps across and down. */
  toeChop: [-0.62, -0.55, -0.56] as V3,

  // Variant 1: wall-run spring-off (no target — owner likes this as the plan specifies: wall foot pushes, open knee chambers).
  v1HipCh: [0.16, -0.40, -0.08] as V3,
  v1AnkleCh: [0.24, -0.56, -0.36] as V3,
  v1PoleCh: [0.35, 0.50, -0.79] as V3,
  v1WallHip: [-0.22, -0.46, -0.04] as V3,
  v1WallPlant: [-0.50, -0.44, -0.42] as V3,
  v1WallLoad: [-0.50, -0.49, -0.38] as V3,
  v1WallPush: [-0.62, -0.74, 0.02] as V3,
  v1WallPole: [-0.60, 0.55, -0.58] as V3,
  v1WallToe: [-0.20, 0.50, -0.80] as V3,

  // Variants 2 & 3: climb / cling two-foot push off the wall, then (variant 2) delayed side kick once the view turns.
  climbHip: [0.16, -0.42, -0.08] as V3,
  climbAnkleCh: [0.16, -0.58, -0.36] as V3,
  climbAnklePush: [0.22, -0.92, -0.04] as V3,
  climbPole: [0.10, 0.55, -0.83] as V3,
  climbKickChHip: [0.18, -0.38, -0.06] as V3,
  climbKickChAnkle: [0.32, -0.52, -0.32] as V3,
  climbKickOut: [0.04, -0.12, -1.06] as V3,
};

function wallKickAnim(side: -1 | 1): KickAnim {
  const T = timesOf(side < 0 ? 'wallKickL' : 'wallKickR');
  return (f: KickFrame, out: KickOut): void => {
    const strikeLeg = side < 0 ? out.L : out.R;
    const wallLeg = side < 0 ? out.R : out.L;
    const t = f.t;
    const dur = f.duration || T.duration;

    // Variant 1: wall-run spring-off (no target). Wall foot plants & pushes; open knee chambers and drops cleanly.
    if (f.variant === 1) {
      // Open-side knee chambers to 0.06, holds to 0.14, drops to REST by 0.26.
      if (t < 0.06) {
        const k = easeOut3(t / 0.06);
        lerpV(REST_HIP, WALL.v1HipCh, k, _h, side);
        lerpV(REST_ANKLE, WALL.v1AnkleCh, k, _a, side);
        lerpV(REST_POLE, WALL.v1PoleCh, k, _pole, side);
        lerpV(TOE_FWD, WALL.toeBlade, k, _toe, side);
      } else if (t < 0.14) {
        setV(_h, WALL.v1HipCh, side);
        setV(_a, WALL.v1AnkleCh, side);
        setV(_pole, WALL.v1PoleCh, side);
        setV(_toe, WALL.toeBlade, side);
      } else {
        const k = smooth((t - 0.14) / 0.14);
        lerpV(WALL.v1HipCh, REST_HIP, k, _h, side);
        lerpV(WALL.v1AnkleCh, REST_ANKLE, k, _a, side);
        lerpV(WALL.v1PoleCh, REST_POLE, k, _pole, side);
        lerpV(WALL.toeBlade, TOE_FWD, k, _toe, side);
      }
      setLeg(strikeLeg, _h, _a, _pole, _toe);

      // Wall-side foot planted on wall, loads 0.05 m deeper, snaps straight at 0.07..0.12 out of picture.
      if (t < 0.14) {
        setV(_h2, WALL.v1WallHip, side);
        setV(_pole2, WALL.v1WallPole, side);
        setV(_toe2, WALL.v1WallToe, side);
        if (t < 0.06) {
          lerpV(WALL.v1WallPlant, WALL.v1WallLoad, smooth(t / 0.06), _a2, side);
        } else if (t < 0.07) {
          setV(_a2, WALL.v1WallLoad, side);
        } else {
          const k = easeOut3((t - 0.07) / 0.05);
          lerpV(WALL.v1WallLoad, WALL.v1WallPush, k, _a2, side);
        }
        setLeg(wallLeg, _h2, _a2, _pole2, _toe2);
      } else {
        wallLeg.visible = false;
      }

      out.dip = t < 0.03 ? clamp01(t / 0.03) : t < 0.11 ? 1 : 1 - smooth((t - 0.11) / 0.09);
      return;
    }

    // Variants 2 & 3: climb or cling. Both legs bend on the wall and snap straight; nothing extends before 0.13!
    if (f.variant === 2 || f.variant === 3) {
      if (t < 0.095) {
        // Both legs chamber deep against the wall (0..0.06), hold (0.06..0.07), push off (0.07..0.09).
        const chK = t < 0.06 ? easeOut3(t / 0.06) : 1;
        const pushK = t > 0.07 ? easeOut3((t - 0.07) / 0.025) : 0;
        for (const s of [-1, 1] as const) {
          const leg = s < 0 ? out.L : out.R;
          if (t < 0.07) {
            lerpV(REST_HIP, WALL.climbHip, chK, _h, s);
            lerpV(REST_ANKLE, WALL.climbAnkleCh, chK, _a, s);
          } else {
            lerpV(WALL.climbHip, REST_HIP, pushK, _h, s);
            lerpV(WALL.climbAnkleCh, WALL.climbAnklePush, pushK, _a, s);
          }
          setV(_pole, WALL.climbPole, s);
          setV(_toe, TOE_FWD, s);
          setLeg(leg, _h, _a, _pole, _toe);
        }
        out.dip = t < 0.03 ? clamp01(t / 0.03) : 1;
        return;
      }

      if (f.variant === 3) {
        // Nobody to kick: both legs tuck and drop to REST by 0.26, gun back by 0.22.
        const k = smooth((t - 0.095) / 0.165);
        for (const s of [-1, 1] as const) {
          const leg = s < 0 ? out.L : out.R;
          lerpV(WALL.climbHip, REST_HIP, k, _h, s);
          lerpV(WALL.climbAnklePush, REST_ANKLE, k, _a, s);
          setV(_pole, REST_POLE, s);
          setV(_toe, TOE_FWD, s);
          setLeg(leg, _h, _a, _pole, _toe);
        }
        out.dip = t < 0.12 ? 1 : 1 - smooth((t - 0.12) / 0.10);
        return;
      }

      // Variant 2: climb/cling with target. Other leg hidden; kicking leg chambers by 0.13 and extends 0.13..0.16!
      wallLeg.visible = false;
      const aimY = f.aim;
      if (f.hitT >= 0) {
        const ht = f.hitT;
        const outX = WALL.climbKickOut[0] * side;
        const outY = WALL.climbKickOut[1] + aimY;
        const outZ = WALL.climbKickOut[2];
        const chX = WALL.climbKickChAnkle[0] * side;
        const chY = WALL.climbKickChAnkle[1];
        const chZ = WALL.climbKickChAnkle[2];
        _dir.set(outX - chX, outY - chY, outZ - chZ).normalize();
        if (ht < 0.04) {
          const load = 0.08 * easeOut3(ht / 0.025);
          setV(_h, WALL.hipOut, side);
          _a.set(outX - _dir.x * load, outY - _dir.y * load, outZ - _dir.z * load);
          setV(_pole, WALL.poleOut, side);
          setV(_toe, WALL.toeBlade, side);
        } else if (ht < 0.10) {
          const k = smooth((ht - 0.04) / 0.06);
          lerpV(WALL.hipOut, WALL.climbKickChHip, k, _h, side);
          _a.set(mix(outX - _dir.x * 0.08, chX, k), mix(outY - _dir.y * 0.08, chY, k), mix(outZ - _dir.z * 0.08, chZ, k));
          lerpV(WALL.poleOut, WALL.poleCh, k, _pole, side);
          lerpV(WALL.toeBlade, TOE_UP, k, _toe, side);
        } else {
          const k = smooth((ht - 0.10) / 0.12);
          lerpV(WALL.climbKickChHip, REST_HIP, k, _h, side);
          lerpV(WALL.climbKickChAnkle, REST_ANKLE, k, _a, side);
          lerpV(WALL.poleCh, REST_POLE, k, _pole, side);
          lerpV(TOE_UP, TOE_FWD, k, _toe, side);
        }
        setLeg(strikeLeg, _h, _a, _pole, _toe);
        out.dip = ht < 0.12 ? 1 : 1 - smooth((ht - 0.12) / 0.12);
        return;
      }

      if (t < 0.13) {
        const k = smooth((t - 0.095) / 0.035);
        lerpV(REST_HIP, WALL.climbKickChHip, k, _h, side);
        lerpV(WALL.climbAnklePush, WALL.climbKickChAnkle, k, _a, side);
        lerpV(WALL.climbPole, WALL.poleCh, k, _pole, side);
        lerpV(TOE_FWD, WALL.toeBlade, k, _toe, side);
      } else if (t < 0.16) {
        const p = clamp01((t - 0.13) / 0.03);
        const k = p * p;
        lerpV(WALL.climbKickChHip, WALL.hipOut, k, _h, side);
        _a.set(
          mix(WALL.climbKickChAnkle[0], WALL.climbKickOut[0], k) * side,
          mix(WALL.climbKickChAnkle[1], WALL.climbKickOut[1] + aimY, k),
          mix(WALL.climbKickChAnkle[2], WALL.climbKickOut[2], k),
        );
        lerpV(WALL.poleCh, WALL.poleOut, k, _pole, side);
        setV(_toe, WALL.toeBlade, side);
      } else if (t < 0.40) {
        setV(_h, WALL.hipOut, side);
        _a.set(WALL.climbKickOut[0] * side, WALL.climbKickOut[1] + aimY, WALL.climbKickOut[2]);
        setV(_pole, WALL.poleOut, side);
        setV(_toe, WALL.toeBlade, side);
      } else if (t < 0.45) {
        const k = smooth((t - 0.40) / 0.05);
        lerpV(WALL.hipOut, WALL.climbKickChHip, k, _h, side);
        _a.set(
          mix(WALL.climbKickOut[0], WALL.climbKickChAnkle[0], k) * side,
          mix(WALL.climbKickOut[1] + aimY, WALL.climbKickChAnkle[1], k),
          mix(WALL.climbKickOut[2], WALL.climbKickChAnkle[2], k),
        );
        lerpV(WALL.poleOut, WALL.poleCh, k, _pole, side);
        lerpV(WALL.toeBlade, TOE_UP, k, _toe, side);
      } else {
        const k = smooth((t - 0.45) / Math.max(0.03, dur - 0.45));
        lerpV(WALL.climbKickChHip, REST_HIP, k, _h, side);
        lerpV(WALL.climbKickChAnkle, REST_ANKLE, k, _a, side);
        lerpV(WALL.poleCh, REST_POLE, k, _pole, side);
        lerpV(TOE_UP, TOE_FWD, k, _toe, side);
      }
      setLeg(strikeLeg, _h, _a, _pole, _toe);
      out.dip = t < 0.40 ? 1 : 1 - smooth((t - 0.40) / Math.max(0.05, dur - 0.40));
      return;
    }

    // Variant 0 (default): wall-run kick with a target — owner's side kick into downward-chopping roundhouse sweep!
    // Wall-side leg stays hidden so nothing ever points at the wall.
    wallLeg.visible = false;

    const aimY = f.aim < 0 ? f.aim * 0.65 : f.aim;
    const chX = WALL.ankleCh[0] * side;
    const chY = WALL.ankleCh[1];
    const chZ = WALL.ankleCh[2];
    const outX = WALL.ankleOut[0] * side;
    const outY = WALL.ankleOut[1] + aimY;
    const outZ = WALL.ankleOut[2];
    const endX = WALL.ankleChopEnd[0] * side;
    const endY = WALL.ankleChopEnd[1] + aimY * 0.35;
    const endZ = WALL.ankleChopEnd[2];

    // Basis vectors of the exact chamber -> impact -> chopEnd plane (guarantees zero off-plane error!).
    _e2.set(outX - chX, outY - chY, outZ - chZ);
    _e1.set(endX - outX, endY - outY, endZ - outZ);
    _dir.copy(_e2).normalize();

    const tChDone = 0.044;
    const tHoldEnd = 0.062;
    const tImpact = 0.089;

    // Helper: write the downward-chopping roundhouse sweep (0..1) and off-screen recovery.
    const writeChopAndRecover = (chopT: number, loadAmt: number, recDur: number): void => {
      const chopDur = 0.140;
      if (chopT < chopDur) {
        const s = clamp01(chopT / chopDur);
        const se = smooth(s);
        // Carry seamlessly from any impact load back to full extension and bow forward through the man in the plane!
        const bow = 0.22 * Math.sin(se * Math.PI) - loadAmt * (1 - se) / Math.max(0.01, _e2.length());
        _a.set(
          outX + _e1.x * se + _e2.x * bow,
          outY + _e1.y * se + _e2.y * bow,
          outZ + _e1.z * se + _e2.z * bow,
        );
        lerpV(WALL.hipOut, WALL.hipChop, se, _h, side);
        lerpV(WALL.poleOut, WALL.poleChop, se, _pole, side);
        lerpV(WALL.toeBlade, WALL.toeChop, se, _toe, side);
        out.dip = 1;
      } else {
        // Leg is already completely off the far bottom-side corner; glide below the screen to REST.
        const r = smooth((chopT - chopDur) / Math.max(0.06, recDur));
        lerpV(WALL.hipChop, REST_HIP, r, _h, side);
        quadV(WALL.ankleChopEnd, WALL.ankleReturnMid, REST_ANKLE, r, _a, side);
        if (r < 0.5) _a.y += aimY * 0.35 * (1 - r * 2);
        lerpV(WALL.poleChop, REST_POLE, r, _pole, side);
        lerpV(WALL.toeChop, TOE_FWD, r, _toe, side);
        // Bring the gun back once the leg has exited off-screen.
        out.dip = 1 - smooth((chopT - chopDur) / Math.min(0.11, recDur));
      }
    };

    if (t < tChDone) {
      // 0.00 to chamberEnd: launch off wall, open knee up & across, thigh level, shin folded, foot blade-on.
      const k = easeOut3(t / tChDone);
      lerpV(REST_HIP, WALL.hipCh, k, _h, side);
      lerpV(REST_ANKLE, WALL.ankleCh, k, _a, side);
      lerpV(REST_POLE, WALL.poleCh, k, _pole, side);
      lerpV(TOE_FWD, WALL.toeBlade, k, _toe, side);
      out.dip = clamp01(t / 0.022);
    } else if (t < tHoldEnd) {
      // Chamber hold (~0.018 s).
      setV(_h, WALL.hipCh, side);
      _a.set(chX, chY, chZ);
      setV(_pole, WALL.poleCh, side);
      setV(_toe, WALL.toeBlade, side);
      out.dip = 1;
    } else if (t < tImpact) {
      // Straight side kick extension (accelerating, slow then fast) to full reach at impactAt.
      const p = clamp01((t - tHoldEnd) / (tImpact - tHoldEnd));
      const k = Math.pow(p, 2.0);
      lerpV(WALL.hipCh, WALL.hipOut, k, _h, side);
      _a.set(mix(chX, outX, k), mix(chY, outY, k), mix(chZ, outZ, k));
      lerpV(WALL.poleCh, WALL.poleOut, easeOut3(p), _pole, side);
      setV(_toe, WALL.toeBlade, side);
      out.dip = 1;
    } else if (f.hitT >= 0) {
      // Hit landed: hold dead at full reach with subtle impact load (0.048 s), then diagonal downward chop!
      const ht = f.hitT;
      const holdDur = 0.048;
      const loadMax = 0.062;
      const hitStart = t - ht;
      if (ht < holdDur) {
        const load = loadMax * easeOut3(ht / 0.024);
        setV(_h, WALL.hipOut, side);
        _a.set(outX - _dir.x * load, outY - _dir.y * load, outZ - _dir.z * load);
        setV(_pole, WALL.poleOut, side);
        setV(_toe, WALL.toeBlade, side);
        out.dip = 1;
      } else {
        writeChopAndRecover(ht - holdDur, loadMax, dur - (hitStart + holdDur + 0.140));
      }
    } else {
      // No hit yet: hold extended side kick locked at full reach (zero load on miss!) until 0.22 s, then chop through.
      const missHoldEnd = 0.22;
      if (t < missHoldEnd) {
        setV(_h, WALL.hipOut, side);
        _a.set(outX, outY, outZ);
        setV(_pole, WALL.poleOut, side);
        setV(_toe, WALL.toeBlade, side);
        out.dip = 1;
      } else {
        writeChopAndRecover(t - missHoldEnd, 0, dur - (missHoldEnd + 0.140));
      }
    }
    setLeg(strikeLeg, _h, _a, _pole, _toe);
  };
}

/**
 * The wall kick's chop camera (owner, 2026-12-05): the view follows the downward chop, about 18.6 degrees of yaw with the
 * sweep (0.325 rad in all) and about 5.7 down (0.10 rad). Most of it is one held turn (`camTurn`, CameraRig.turn: 0.08 down
 * and 0.26 with the sweep, fullest about 0.1 s after the chop starts, eased back over `turnFor`), on top of a small snap.
 */
export const WALL_CAM = { chopAt: 0.145, turnPitch: 0.08, turnYaw: 0.26, turnFor: 0.42, snapPitch: 0.02, snapYaw: 0.05 } as const;
/** Law 8's caps for the wall kick's own camera (`WALL_CAM`); every other move keeps 0.08 pitch and 0.18 yaw. */
export const WALL_CAPS = { camPitch: 0.14, camYaw: 0.34 } as const;

/**
 * Wall kick camera & sound cues. Mirrored by `side` (-1 = wallKickL, +1 = wallKickR).
 * Launch rolls ~6 deg away from wall (+0.105 rad for L, -0.105 for R) and lifts slightly (`camY: [0.06, 0.16]`);
 * the chop pitches down and turns with the diagonal sweep (`WALL_CAM`, under its own law 8 caps `WALL_CAPS`).
 */
function wallCues(side: -1 | 1): Cue[] {
  const s = -side; // +1 for wallKickL (roll left away from right wall), -1 for wallKickR (roll right away from left wall)
  const C = WALL_CAM;
  return [
    { at: 0, sound: ['kick_swing', 1.08, 0.96, 0.04], cam: [0.012, 0, 0.105 * s], camY: [0.06, 0.16] },
    { at: 0.065, sound: ['wall_kick', 0.9, 1.0], cam: [0.004, 0.015 * s, 0.030 * s], fov: [4.5, 0.18] },
    { at: 'hit', sound: ['kick_hit', 1.1, 0.96], cam: [0.010, 0, -0.015 * s], fov: [4.2, 0.16], shake: WALL_KICK.shake },
    { at: C.chopAt, cam: [-C.snapPitch, -C.snapYaw * s, -0.045 * s], camTurn: [-C.turnPitch, -C.turnYaw * s, C.turnFor] },
  ];
}

// ---------------------------------------------------------------------------------------------------------------------
// 2. Dash kick (`dashKick`, Table 7.17): high lunging front kick, heel first, held through the lunge
// ---------------------------------------------------------------------------------------------------------------------

const DASH = {
  hipCh: [0.14, -0.36, -0.04] as V3,
  hipOut: [0.12, -0.44, -0.06] as V3,
  ankleCh: [0.11, -0.40, -0.40] as V3,
  ankleOut: [0.00, -0.06, -1.06] as V3,
  poleCh: [0.12, 0.72, -0.68] as V3,
  poleOut: [0.16, 0.12, 0.98] as V3,
  /** Toes pulled up and slightly back toward the shin so the heel leads along the upward-forward thrust line. */
  toeHeel: [0.0, 0.92, 0.39] as V3,
};

const dashKickAnim: KickAnim = (f, out) => {
  out.L.visible = false;
  const t = f.t;
  const dur = f.duration || 0.34;
  const aimY = f.aim;
  const ch = DASH.ankleCh;
  const outX = DASH.ankleOut[0];
  const outY = DASH.ankleOut[1] + aimY;
  const outZ = DASH.ankleOut[2];
  _dir.set(outX - ch[0], outY - ch[1], outZ - ch[2]).normalize();

  const tChDone = 0.038;
  const tHoldEnd = 0.054;
  const tImpact = 0.079;

  if (t < tChDone) {
    const k = easeOut3(t / tChDone);
    lerpV(REST_HIP, DASH.hipCh, k, _h);
    lerpV(REST_ANKLE, ch, k, _a);
    lerpV(REST_POLE, DASH.poleCh, k, _pole);
    lerpV(TOE_FWD, TOE_UP, k, _toe);
    out.dip = clamp01(t / 0.020);
  } else if (t < tHoldEnd) {
    setV(_h, DASH.hipCh);
    setV(_a, ch);
    setV(_pole, DASH.poleCh);
    setV(_toe, TOE_UP);
    out.dip = 1;
  } else if (t < tImpact) {
    const p = clamp01((t - tHoldEnd) / (tImpact - tHoldEnd));
    const k = Math.pow(p, 1.8);
    lerpV(DASH.hipCh, DASH.hipOut, k, _h);
    _a.set(mix(ch[0], outX, k), mix(ch[1], outY, k), mix(ch[2], outZ, k));
    lerpV(DASH.poleCh, DASH.poleOut, easeOut3(p), _pole);
    lerpV(TOE_UP, DASH.toeHeel, k, _toe);
    out.dip = 1;
  } else if (f.hitT >= 0) {
    const ht = f.hitT;
    const loadMax = 0.070;
    if (ht < 0.035) {
      const load = loadMax * easeOut3(ht / 0.022);
      setV(_h, DASH.hipOut);
      _a.set(outX - _dir.x * load, outY - _dir.y * load, outZ - _dir.z * load);
      setV(_pole, DASH.poleOut);
      setV(_toe, DASH.toeHeel);
      out.dip = 1;
    } else if (ht < 0.11) {
      const k = smooth((ht - 0.035) / 0.075);
      lerpV(DASH.hipOut, DASH.hipCh, k, _h);
      _a.set(
        mix(outX - _dir.x * loadMax, ch[0], k),
        mix(outY - _dir.y * loadMax, ch[1], k),
        mix(outZ - _dir.z * loadMax, ch[2], k),
      );
      setV(_pole, DASH.poleCh);
      lerpV(DASH.toeHeel, TOE_UP, k, _toe);
      out.dip = 1;
    } else {
      const k = smooth((ht - 0.11) / 0.10);
      lerpV(DASH.hipCh, REST_HIP, k, _h);
      lerpV(ch, REST_ANKLE, k, _a);
      lerpV(DASH.poleCh, REST_POLE, k, _pole);
      lerpV(TOE_UP, TOE_FWD, k, _toe);
      out.dip = 1 - smooth((ht - 0.13) / 0.08);
    }
  } else if (t < 0.22) {
    // Flight: locked out while the lunge carries the body 4 m. Subtle lateral shudder after the load check window.
    const sh = t > 0.12 ? Math.sin(f.time * 85) * 0.004 : 0;
    setV(_h, DASH.hipOut);
    _a.set(outX + sh, outY, outZ);
    setV(_pole, DASH.poleOut);
    setV(_toe, DASH.toeHeel);
    out.dip = 1;
  } else if (t < 0.28) {
    const k = smooth((t - 0.22) / 0.06);
    lerpV(DASH.hipOut, DASH.hipCh, k, _h);
    _a.set(mix(outX, ch[0], k), mix(outY, ch[1], k), mix(outZ, ch[2], k));
    setV(_pole, DASH.poleCh);
    lerpV(DASH.toeHeel, TOE_UP, k, _toe);
    out.dip = 1;
  } else {
    const k = smooth((t - 0.28) / Math.max(0.04, dur - 0.28));
    lerpV(DASH.hipCh, REST_HIP, k, _h);
    lerpV(ch, REST_ANKLE, k, _a);
    lerpV(DASH.poleCh, REST_POLE, k, _pole);
    lerpV(TOE_UP, TOE_FWD, k, _toe);
    out.dip = 1 - smooth((t - 0.29) / Math.max(0.04, dur - 0.29));
  }
  setLeg(out.R, _h, _a, _pole, _toe);
};

const dashCues: Cue[] = [
  { at: 0, sound: ['kick_swing', 1.15, 0.9], cam: [0.010, 0, 0] },
  { at: 0.06, cam: [-0.020, 0, -0.015], fov: [4.2, 0.25] },
  { at: 'hit', sound: ['kick_hit', 1.15, 0.9], cam: [0.048, 0, 0.030], fov: [4.6, 0.16], shake: 0.50 },
];

// ---------------------------------------------------------------------------------------------------------------------
// 3. Vault kick (`vaultKick`, Table 7.18): both feet over cover together, soles first, never dipping below y = -0.30 near
// ---------------------------------------------------------------------------------------------------------------------

const VAULT = {
  hipLCh: [-0.10, -0.44, -0.14] as V3,
  hipRCh: [0.12, -0.44, -0.14] as V3,
  hipLOut: [-0.04, -0.44, -0.22] as V3,
  hipROut: [0.16, -0.44, -0.22] as V3,
  ankleLCh: [-0.04, -0.29, -0.55] as V3,
  ankleRCh: [0.16, -0.29, -0.55] as V3,
  ankleLOut: [-0.02, -0.15, -1.12] as V3,
  ankleROut: [0.18, -0.17, -1.12] as V3,
  poleLCh: [-0.10, 0.96, -0.26] as V3,
  poleRCh: [0.10, 0.96, -0.26] as V3,
  poleLOut: [-0.05, 0.85, 0.52] as V3,
  poleROut: [0.18, 0.85, 0.52] as V3,
  /** Soles facing forward and slightly down (~10 deg down) over the cover edge. */
  toeSole: [0.0, 0.98, 0.18] as V3,
  restHipL: [-0.15, -0.46, 0.14] as V3,
  restAnkleL: [-0.22, -0.90, 0.10] as V3,
  restPoleL: [-0.20, 0.70, -0.68] as V3,
};

const vaultKickAnim: KickAnim = (f, out) => {
  const t = f.t;
  const dur = f.duration || 0.40;
  const aimY = f.aim;
  // Nominal vault ends at dur - 0.20; miss flight holds until vault end + 0.12 (= dur - 0.08, capped inside dur).
  const missEnd = Math.min(dur - 0.09, Math.max(0.26, dur - 0.08));

  const tChDone = 0.032;
  const tHoldEnd = 0.054;
  const tImpact = 0.079;

  for (let i = 0; i < 2; i++) {
    const isR = i === 1;
    const leg = isR ? out.R : out.L;
    const rHip = isR ? REST_HIP : VAULT.restHipL;
    const rAnk = isR ? REST_ANKLE : VAULT.restAnkleL;
    const rPol = isR ? REST_POLE : VAULT.restPoleL;
    const hCh = isR ? VAULT.hipRCh : VAULT.hipLCh;
    const hOut = isR ? VAULT.hipROut : VAULT.hipLOut;
    const aCh = isR ? VAULT.ankleRCh : VAULT.ankleLCh;
    const aOut = isR ? VAULT.ankleROut : VAULT.ankleLOut;
    const pCh = isR ? VAULT.poleRCh : VAULT.poleLCh;
    const pOut = isR ? VAULT.poleROut : VAULT.poleLOut;
    const outX = aOut[0];
    const outY = aOut[1] + aimY;
    const outZ = aOut[2];
    _dir.set(outX - aCh[0], outY - aCh[1], outZ - aCh[2]).normalize();

    if (t < tChDone) {
      const k = smooth(t / tChDone);
      lerpV(rHip, hCh, k, _h);
      lerpV(rAnk, aCh, k, _a);
      lerpV(rPol, pCh, k, _pole);
      lerpV(TOE_FWD, TOE_UP, k, _toe);
    } else if (t < tHoldEnd) {
      setV(_h, hCh);
      setV(_a, aCh);
      setV(_pole, pCh);
      setV(_toe, TOE_UP);
    } else if (t < tImpact) {
      const p = clamp01((t - tHoldEnd) / (tImpact - tHoldEnd));
      const k = Math.pow(p, 1.8);
      lerpV(hCh, hOut, k, _h);
      _a.set(mix(aCh[0], outX, k), mix(aCh[1], outY, k), mix(aCh[2], outZ, k));
      lerpV(pCh, pOut, easeOut3(p), _pole);
      lerpV(TOE_UP, VAULT.toeSole, k, _toe);
    } else if (f.hitT >= 0) {
      const ht = f.hitT;
      const loadMax = 0.070;
      if (ht < 0.035) {
        const load = loadMax * easeOut3(ht / 0.022);
        setV(_h, hOut);
        _a.set(outX - _dir.x * load, outY - _dir.y * load, outZ - _dir.z * load);
        setV(_pole, pOut);
        setV(_toe, VAULT.toeSole);
      } else if (ht < 0.105) {
        const k = smooth((ht - 0.035) / 0.070);
        lerpV(hOut, hCh, k, _h);
        _a.set(
          mix(outX - _dir.x * loadMax, aCh[0], k),
          mix(outY - _dir.y * loadMax, aCh[1], k),
          mix(outZ - _dir.z * loadMax, aCh[2], k),
        );
        lerpV(pOut, pCh, k, _pole);
        lerpV(VAULT.toeSole, TOE_UP, k, _toe);
      } else {
        const k = smooth((ht - 0.105) / 0.115);
        lerpV(hCh, rHip, k, _h);
        lerpV(aCh, rAnk, k, _a);
        lerpV(pCh, rPol, k, _pole);
        lerpV(TOE_UP, TOE_FWD, k, _toe);
      }
    } else if (t < missEnd) {
      setV(_h, hOut);
      _a.set(outX, outY, outZ);
      setV(_pole, pOut);
      setV(_toe, VAULT.toeSole);
    } else {
      const k = smooth((t - missEnd) / Math.max(0.06, dur - missEnd));
      if (k < 0.45) {
        const c = k / 0.45;
        lerpV(hOut, hCh, c, _h);
        _a.set(mix(outX, aCh[0], c), mix(outY, aCh[1], c), mix(outZ, aCh[2], c));
        lerpV(pOut, pCh, c, _pole);
        lerpV(VAULT.toeSole, TOE_UP, c, _toe);
      } else {
        const d = (k - 0.45) / 0.55;
        lerpV(hCh, rHip, d, _h);
        lerpV(aCh, rAnk, d, _a);
        lerpV(pCh, rPol, d, _pole);
        lerpV(TOE_UP, TOE_FWD, d, _toe);
      }
    }
    setLeg(leg, _h, _a, _pole, _toe);
  }

  if (t < 0.010) out.dip = clamp01(t / 0.010);
  else if (f.hitT >= 0) out.dip = f.hitT < 0.15 ? 1 : 1 - smooth((f.hitT - 0.15) / 0.10);
  else out.dip = t < missEnd + 0.04 ? 1 : 1 - smooth((t - (missEnd + 0.04)) / Math.max(0.05, dur - (missEnd + 0.04)));
};

const vaultCues: Cue[] = [
  { at: 0, sound: ['kick_swing', 1.1, 0.9], cam: [0.008, 0, -0.015] },
  { at: 0.06, cam: [-0.026, 0, -0.030], fov: [4.8, 0.20] },
  { at: 'hit', sound: ['kick_hit', 1.15, 0.85], cam: [0.044, 0, 0.030], fov: [4.0, 0.16], shake: 0.50 },
  { at: 'hit', sound: ['stomp_impact', 0.4, 1.0] },
];

// ---------------------------------------------------------------------------------------------------------------------
// 4. Ledge kick (`ledgeKick`, Table 7.19): variant 0 = low horizontal ankle hook (swing); variant 1 = high front push
// ---------------------------------------------------------------------------------------------------------------------

const LEDGE = {
  // Variant 0: low horizontal hook at y = -0.36, sweeping right-to-left behind his ankles and ripping back toward player.
  hipCh: [0.20, -0.46, -0.08] as V3,
  hipOut: [0.16, -0.46, -0.10] as V3,
  hipPull: [0.10, -0.48, -0.04] as V3,
  ankleCh: [0.44, -0.36, -0.30] as V3,
  /** Wide outer swing point in the y = -0.36 plane so the hook sweeps around his ankles from the right. */
  ankleWide: [0.47, -0.36, -0.71] as V3,
  ankleImp: [0.05, -0.36, -0.94] as V3,
  anklePull: [-0.46, -0.36, -0.56] as V3,
  ankleDropMid: [-0.15, -0.78, -0.24] as V3,
  poleCh: [0.35, 0.65, -0.67] as V3,
  poleOut: [0.38, 0.72, 0.58] as V3,
  polePull: [-0.25, 0.60, -0.76] as V3,
  /** Pointed foot angled outward-forward so the back of the heel/calf leads right-to-left along the hook. */
  toeHook: [0.36, -0.06, -0.93] as V3,
  toePull: [-0.20, -0.15, -0.97] as V3,

  // Variant 1: front push kick from the lip (aimed 0.08 m higher: OUT y = -0.02).
  pushHipCh: [0.14, -0.36, -0.08] as V3,
  pushHipOut: [0.12, -0.40, -0.06] as V3,
  pushAnkleCh: [0.10, -0.40, -0.36] as V3,
  pushAnkleOut: [0.02, -0.02, -1.04] as V3,
  pushPoleCh: [0.10, 0.62, -0.78] as V3,
  pushPoleOut: [0.18, 0.96, 0.18] as V3,
  pushToeSole: [0.0, 0.92, 0.39] as V3,
};

const ledgeKickAnim: KickAnim = (f, out) => {
  out.L.visible = false;
  const t = f.t;
  const dur = f.duration || 0.42;

  // Variant 1: front push kick from the lip (he stands 1.4 to 2.6 m in).
  if (f.variant === 1) {
    const ch = LEDGE.pushAnkleCh;
    const outX = LEDGE.pushAnkleOut[0];
    const outY = LEDGE.pushAnkleOut[1] + f.aim;
    const outZ = LEDGE.pushAnkleOut[2];
    _dir.set(outX - ch[0], outY - ch[1], outZ - ch[2]).normalize();
    const tChDone = 0.044;
    const tHoldEnd = 0.062;
    const tImpact = 0.089;

    if (t < tChDone) {
      const k = easeOut3(t / tChDone);
      lerpV(REST_HIP, LEDGE.pushHipCh, k, _h);
      lerpV(REST_ANKLE, ch, k, _a);
      lerpV(REST_POLE, LEDGE.pushPoleCh, k, _pole);
      lerpV(TOE_FWD, TOE_UP, k, _toe);
      out.dip = clamp01(t / 0.025);
    } else if (t < tHoldEnd) {
      setV(_h, LEDGE.pushHipCh);
      setV(_a, ch);
      setV(_pole, LEDGE.pushPoleCh);
      setV(_toe, TOE_UP);
      out.dip = 1;
    } else if (t < tImpact) {
      const p = clamp01((t - tHoldEnd) / (tImpact - tHoldEnd));
      const k = Math.pow(p, 1.8);
      lerpV(LEDGE.pushHipCh, LEDGE.pushHipOut, k, _h);
      _a.set(mix(ch[0], outX, k), mix(ch[1], outY, k), mix(ch[2], outZ, k));
      lerpV(LEDGE.pushPoleCh, LEDGE.pushPoleOut, k, _pole);
      lerpV(TOE_UP, LEDGE.pushToeSole, k, _toe);
      out.dip = 1;
    } else if (f.hitT >= 0) {
      const ht = f.hitT;
      const loadMax = 0.065;
      if (ht < 0.035) {
        const load = loadMax * easeOut3(ht / 0.022);
        setV(_h, LEDGE.pushHipOut);
        _a.set(outX - _dir.x * load, outY - _dir.y * load, outZ - _dir.z * load);
        setV(_pole, LEDGE.pushPoleOut);
        setV(_toe, LEDGE.pushToeSole);
        out.dip = 1;
      } else if (ht < 0.11) {
        const k = smooth((ht - 0.035) / 0.075);
        lerpV(LEDGE.pushHipOut, LEDGE.pushHipCh, k, _h);
        _a.set(
          mix(outX - _dir.x * loadMax, ch[0], k),
          mix(outY - _dir.y * loadMax, ch[1], k),
          mix(outZ - _dir.z * loadMax, ch[2], k),
        );
        lerpV(LEDGE.pushPoleOut, LEDGE.pushPoleCh, k, _pole);
        lerpV(LEDGE.pushToeSole, TOE_UP, k, _toe);
        out.dip = 1;
      } else {
        const k = smooth((ht - 0.11) / 0.12);
        lerpV(LEDGE.pushHipCh, REST_HIP, k, _h);
        lerpV(ch, REST_ANKLE, k, _a);
        lerpV(LEDGE.pushPoleCh, REST_POLE, k, _pole);
        lerpV(TOE_UP, TOE_FWD, k, _toe);
        out.dip = 1 - smooth((ht - 0.14) / 0.10);
      }
    } else if (t < 0.21) {
      setV(_h, LEDGE.pushHipOut);
      _a.set(outX, outY, outZ);
      setV(_pole, LEDGE.pushPoleOut);
      setV(_toe, LEDGE.pushToeSole);
      out.dip = 1;
    } else if (t < 0.30) {
      const k = smooth((t - 0.21) / 0.09);
      lerpV(LEDGE.pushHipOut, LEDGE.pushHipCh, k, _h);
      _a.set(mix(outX, ch[0], k), mix(outY, ch[1], k), mix(outZ, ch[2], k));
      lerpV(LEDGE.pushPoleOut, LEDGE.pushPoleCh, k, _pole);
      lerpV(LEDGE.pushToeSole, TOE_UP, k, _toe);
      out.dip = 1;
    } else {
      const k = smooth((t - 0.30) / Math.max(0.06, dur - 0.30));
      lerpV(LEDGE.pushHipCh, REST_HIP, k, _h);
      lerpV(ch, REST_ANKLE, k, _a);
      lerpV(LEDGE.pushPoleCh, REST_POLE, k, _pole);
      lerpV(TOE_UP, TOE_FWD, k, _toe);
      out.dip = 1 - smooth((t - 0.30) / Math.max(0.06, dur - 0.30));
    }
    setLeg(out.R, _h, _a, _pole, _toe);
    return;
  }

  // Variant 0: the hook — level plane at y = -0.36, sweeps right-to-left behind his ankles and pulls him off the lip.
  const tChDone = 0.045;
  const tHoldEnd = 0.063;
  const tImpact = 0.089;

  // Tangent of the hook quadratic arc at impact (t = 1 of quadV(ankleCh, ankleWide, ankleImp)):
  _dir.set(
    LEDGE.ankleCh[0] + 3 * LEDGE.ankleImp[0] - 4 * LEDGE.ankleWide[0],
    0,
    LEDGE.ankleCh[2] + 3 * LEDGE.ankleImp[2] - 4 * LEDGE.ankleWide[2],
  ).normalize();

  if (t < tChDone) {
    const k = easeOut3(t / tChDone);
    lerpV(REST_HIP, LEDGE.hipCh, k, _h);
    lerpV(REST_ANKLE, LEDGE.ankleCh, k, _a);
    lerpV(REST_POLE, LEDGE.poleCh, k, _pole);
    lerpV(TOE_FWD, LEDGE.toeHook, k, _toe);
    out.dip = clamp01(t / 0.022);
  } else if (t < tHoldEnd) {
    setV(_h, LEDGE.hipCh);
    setV(_a, LEDGE.ankleCh);
    setV(_pole, LEDGE.poleCh);
    setV(_toe, LEDGE.toeHook);
    out.dip = 1;
  } else if (t < tImpact) {
    // Accelerating right-to-left hook arc in the level y = -0.36 plane.
    const p = clamp01((t - tHoldEnd) / (tImpact - tHoldEnd));
    const k = Math.pow(p, 1.45);
    lerpV(LEDGE.hipCh, LEDGE.hipOut, k, _h);
    quadV(LEDGE.ankleCh, LEDGE.ankleWide, LEDGE.ankleImp, k, _a);
    lerpV(LEDGE.poleCh, LEDGE.poleOut, easeOut3(p), _pole);
    setV(_toe, LEDGE.toeHook);
    out.dip = 1;
  } else if (f.hitT >= 0) {
    const ht = f.hitT;
    const loadMax = 0.058;
    const loadDur = 0.032;
    const pullDur = 0.110;
    if (ht < loadDur) {
      // Catch behind his ankles: short resistance load along -strike in the level y = -0.36 plane.
      const load = loadMax * easeOut3(ht / 0.022);
      setV(_h, LEDGE.hipOut);
      _a.set(LEDGE.ankleImp[0] - _dir.x * load, LEDGE.ankleImp[1], LEDGE.ankleImp[2] - _dir.z * load);
      setV(_pole, LEDGE.poleOut);
      setV(_toe, LEDGE.toeHook);
      out.dip = 1;
    } else if (ht < loadDur + pullDur) {
      // Rip/pull back toward the player and to the left in the y = -0.36 plane: he comes off the ledge with it.
      const k = smooth((ht - loadDur) / pullDur);
      lerpV(LEDGE.hipOut, LEDGE.hipPull, k, _h);
      const sx = LEDGE.ankleImp[0] - _dir.x * loadMax;
      const sz = LEDGE.ankleImp[2] - _dir.z * loadMax;
      _a.set(
        mix(sx, LEDGE.anklePull[0], k) - 0.08 * Math.sin(k * Math.PI),
        LEDGE.ankleImp[1],
        mix(sz, LEDGE.anklePull[2], k) - 0.10 * Math.sin(k * Math.PI),
      );
      lerpV(LEDGE.poleOut, LEDGE.polePull, k, _pole);
      lerpV(LEDGE.toeHook, LEDGE.toePull, k, _toe);
      out.dip = 1;
    } else {
      // Drop back below the lip to REST, finishing softly.
      const k = smooth((ht - (loadDur + pullDur)) / Math.max(0.10, dur - (tImpact + loadDur + pullDur)));
      lerpV(LEDGE.hipPull, REST_HIP, k, _h);
      quadV(LEDGE.anklePull, LEDGE.ankleDropMid, REST_ANKLE, k, _a);
      lerpV(LEDGE.polePull, REST_POLE, k, _pole);
      lerpV(LEDGE.toePull, TOE_FWD, k, _toe);
      out.dip = 1 - smooth((ht - (loadDur + pullDur + 0.04)) / 0.10);
    }
  } else {
    // Miss: smooth sweep through with zero load, then drop below the lip.
    const sweepEnd = 0.21;
    if (t < sweepEnd) {
      const k = smooth((t - tImpact) / (sweepEnd - tImpact));
      lerpV(LEDGE.hipOut, LEDGE.hipPull, k, _h);
      _a.set(
        mix(LEDGE.ankleImp[0], LEDGE.anklePull[0], k) - 0.08 * Math.sin(k * Math.PI),
        LEDGE.ankleImp[1],
        mix(LEDGE.ankleImp[2], LEDGE.anklePull[2], k) - 0.10 * Math.sin(k * Math.PI),
      );
      lerpV(LEDGE.poleOut, LEDGE.polePull, k, _pole);
      lerpV(LEDGE.toeHook, LEDGE.toePull, k, _toe);
      out.dip = 1;
    } else {
      const k = smooth((t - sweepEnd) / Math.max(0.08, dur - sweepEnd));
      lerpV(LEDGE.hipPull, REST_HIP, k, _h);
      quadV(LEDGE.anklePull, LEDGE.ankleDropMid, REST_ANKLE, k, _a);
      lerpV(LEDGE.polePull, REST_POLE, k, _pole);
      lerpV(LEDGE.toePull, TOE_FWD, k, _toe);
      out.dip = 1 - smooth((t - (sweepEnd + 0.05)) / 0.10);
    }
  }
  setLeg(out.R, _h, _a, _pole, _toe);
};

const ledgeCues: Cue[] = [
  { at: 0, sound: ['kick_swing', 1.0, 1.1], cam: [0.012, -0.020, 0.020] },
  { at: 0.07, cam: [-0.020, 0.050, -0.050], fov: [3.5, 0.18] },
  { at: 'hit', sound: ['kick_hit', 1.0, 1.0], cam: [0.030, 0.025, 0], fov: [3.5, 0.16], shake: 0.40 },
];

const def = (anim: KickAnim, cues: readonly Cue[], law: KickDef['law']): KickDef => ({ anim, space: 'view', cues, law });

export const DEFS: KickDefs<ParkourMove> = {
  wallKickL: def(wallKickAnim(-1), wallCues(-1), { kind: 'swing', leg: 'L', face: 'blade', ...WALL_CAPS }),
  wallKickR: def(wallKickAnim(1), wallCues(1), { kind: 'swing', leg: 'R', face: 'blade', ...WALL_CAPS }),
  dashKick: def(dashKickAnim, dashCues, { kind: 'thrust', leg: 'R', face: 'heel' }),
  vaultKick: def(vaultKickAnim, vaultCues, { kind: 'thrust', leg: 'R', face: 'sole' }),
  ledgeKick: def(ledgeKickAnim, ledgeCues, { kind: 'swing', leg: 'R', face: 'heel' }),
};
