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
import { HELD_OUT, bend, driveAnim, ease as smooth } from './drive';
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


// ---------------------------------------------------------------------------------------------------------------------
// 1. Wall kick (`wallKickL` / `wallKickR`): run with target (0), run spring-off (1), climb/cling (2, 3)
// ---------------------------------------------------------------------------------------------------------------------

/** Written for `wallKickR` (wall on left, open side on right, RIGHT leg strikes). Multiply all `x` by `side` (-1 for L). */
const WALL = {
  // Variant 0: open-side straight side kick into downward-chopping roundhouse sweep across the screen.
  shinIn: [0.01, 0.99, 0.12] as V3,
  shinOut: [0.16, -0.32, 0.93] as V3,
  shinChop: [0.66, -0.16, 0.73] as V3,
  thighIn: [-0.23, -0.97, 0.07] as V3,
  thighOut: [0.10, -0.78, 0.62] as V3,
  thighChop: [0.84, -0.52, 0.26] as V3,
  hipOut: [0.16, -0.34, -0.26] as V3,
  ankleCh: [0.20, -0.50, -0.56] as V3,
  ankleOut: [0.08, -0.02, -1.36] as V3,
  /** Far corner off the opposite edge and below the bottom edge (x = -0.94 at z = -0.58 is well past |x|=0.52, |y|=0.32). */
  ankleChopEnd: [-0.94, -0.74, -0.58] as V3,
  poleCh: [0.12, 0.62, -0.78] as V3,
  poleOut: [0.80, 0.42, 0.42] as V3,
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
      // Bring the loaded knee up from the bottom edge, then let it settle as the wall foot leaves.
      const lift = smooth(t / 0.078) * (1 - smooth((t - 0.12) / 0.16));
      setV(_h, WALL.v1HipCh, side).y -= 0.32 * (1 - lift);
      setV(_a, WALL.v1AnkleCh, side).y -= 0.32 * (1 - lift);
      setV(_pole, WALL.v1PoleCh, side);
      lerpV(TOE_FWD, WALL.toeBlade, lift, _toe, side);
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

    // Both feet gather against the wall. On a targeted turn, keep the striking knee
    // tucked instead of dropping it and re-chambering it in two frames.
    if (f.variant === 2 || f.variant === 3) {
      const attack = f.variant === 2;
      const gather = smooth(t / 0.065);
      const push = smooth((t - 0.065) / 0.070);
      const turn = smooth((t - 0.065) / 0.065);
      const reachAt = 0.16;
      const contact = f.hitT < 0 ? T.liveEnd : Math.max(reachAt, t - f.hitT);
      const recovery = Math.min(contact + (f.hitT < 0 ? 0 : 0.052), dur - 0.095);
      const land = smooth((t - recovery) / (dur - recovery));
      for (let i = 0; i < 2; i++) {
        const s = i ? -side : side;
        const leg = i ? wallLeg : strikeLeg;
        if (i || !attack) {
          lerpV(WALL.climbHip, REST_HIP, push, _h, s);
          lerpV(WALL.climbAnkleCh, WALL.climbAnklePush, push, _a, s);
          setV(_pole, WALL.climbPole, s);
          setV(_toe, TOE_FWD, s);
        } else {
          // The player faces out at 130 ms. Only then drive the heel across.
          const drive = clamp01((t - 0.13) / (reachAt - 0.13)) ** 1.48;
          const give = f.hitT < 0 ? 0 : smooth((t - contact) / 0.027);
          const stroke = drive - 0.073 * give;
          lerpV(WALL.climbHip, WALL.climbKickChHip, turn, _h, s);
          _h.lerp(setV(_dir, WALL.hipOut, s), drive);
          lerpV(WALL.climbAnkleCh, WALL.climbKickChAnkle, turn, _a, s);
          setV(_dir, WALL.climbKickOut, s).y += f.aim * 0.65;
          _a.lerp(_dir, stroke);
          lerpV(WALL.climbPole, WALL.poleCh, turn, _pole, s);
          _pole.lerp(setV(_dir, WALL.poleOut, s), drive);
          lerpV(TOE_FWD, WALL.toeBlade, turn * (1 - land), _toe, s);
          _a.y -= (0.87 + f.aim * 0.65) * land;
          _a.z += 0.31 * land;
          _h.y -= 0.52 * land;
        }
        _a.y -= 0.32 * (1 - gather);
        _h.y -= 0.32 * (1 - gather);
        setLeg(leg, _h, _a, _pole, _toe);
        if (i || !attack) leg.visible = push < 1;
      }
      out.dip = smooth(t / 0.045) * (1 - (attack ? land : smooth((t - 0.12) / 0.10)));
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

    // First drive straight off the wall, then turn the blade down and sweep it
    // through the opposite corner. Both paths lie in the same plane.
    _e2.set(outX - chX, outY - chY, outZ - chZ);
    _e1.set(endX - outX, endY - outY, endZ - outZ);
    _dir.copy(_e2).normalize();
    const lower = 0.26 * (1 - clamp01(t / 0.044)) ** 1.58;
    const thrust = clamp01((t - 0.062) / 0.027) ** 1.76;
    // The heel follows the knee. Open the joint ahead of the accelerating boot.
    const open = 1 - (1 - thrust) ** 2.1;
    // A target may enter well after the chop begins. Don't restart the straight kick.
    const contact = f.hitT < 0 ? Infinity : Math.max(T.impactAt, t - f.hitT);
    const chop = Math.min(0.22, contact + 0.048);
    const load = 0.062 * smooth((Math.min(t, chop) - contact) / 0.024);
    const swing = clamp01((t - chop) / 0.14);
    const turn = 0.38 * smooth(swing) + 0.62 * swing;
    const bow = 0.22 * Math.sin(turn * Math.PI);
    const fall = smooth((t - chop - 0.14) / Math.max(0.05, dur - chop - 0.14));
    strikeLeg.ankle.set(chX, chY - lower, chZ)
      .addScaledVector(_e2, thrust + bow)
      .addScaledVector(_dir, -load * (1 - turn))
      .addScaledVector(_e1, turn);
    // Once the leg has cleared the edge, lower it before bringing it back across.
    strikeLeg.ankle.y -= 0.25 * fall;
    strikeLeg.ankle.x *= 1 - 0.72 * fall;
    strikeLeg.ankle.z += 0.52 * fall;
    lerpV(WALL.shinIn, WALL.shinOut, open, _pole, side);
    _pole.lerp(setV(_dir, WALL.shinChop, side), turn).normalize();
    lerpV(WALL.thighIn, WALL.thighOut, thrust ** 2, _h, side);
    _h.lerp(setV(_dir, WALL.thighChop, side), turn).normalize();
    lerpV(WALL.toeBlade, WALL.toeChop, turn, strikeLeg.toe, side);
    bend(strikeLeg, _pole, _h);
    out.dip = smooth(t / 0.036) * (1 - fall);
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

const dashCues: Cue[] = [
  { at: 0, sound: ['kick_swing', 1.15, 0.9], cam: [0.010, 0, 0] },
  { at: timesOf('dashKick').chamberEnd, cam: [-0.020, 0, -0.015], fov: [4.2, 0.25] },
  { at: 'hit', sound: ['kick_hit', 1.15, 0.9], cam: [0.048, 0, 0.030], fov: [4.6, 0.16], shake: 0.50 },
];

// ---------------------------------------------------------------------------------------------------------------------
// 3. Vault kick (`vaultKick`, Table 7.18): both feet over cover together, soles first, never dipping below y = -0.30 near
// ---------------------------------------------------------------------------------------------------------------------

const vaultCues: Cue[] = [
  { at: 0, sound: ['kick_swing', 1.1, 0.9], cam: [0.008, 0, -0.015] },
  { at: timesOf('vaultKick').chamberEnd, cam: [-0.026, 0, -0.030], fov: [4.8, 0.20] },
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
};

const ledgePush = driveAnim('ledgeKick');
const ledgeKickAnim: KickAnim = (f, out) => {
  out.L.visible = false;
  const t = f.t;
  const dur = f.duration || 0.42;

  if (f.variant === 1) return ledgePush(f, out);

  // Variant 0: the hook — level plane at y = -0.36, sweeps right-to-left behind his ankles and pulls him off the lip.
  const T = timesOf('ledgeKick');
  const tChDone = T.chamberEnd - 0.015;
  const tHoldEnd = T.chamberEnd + 0.003;
  const tImpact = T.impactAt - 0.001;

  // Tangent of the hook quadratic arc at impact (t = 1 of quadV(ankleCh, ankleWide, ankleImp)):
  _dir.set(
    LEDGE.ankleCh[0] + 3 * LEDGE.ankleImp[0] - 4 * LEDGE.ankleWide[0],
    0,
    LEDGE.ankleCh[2] + 3 * LEDGE.ankleImp[2] - 4 * LEDGE.ankleWide[2],
  ).normalize();

  if (t < tHoldEnd) {
    const lower = 0.26 * (1 - clamp01(t / tChDone)) ** 1.55;
    setV(_h, LEDGE.hipCh).y -= lower;
    setV(_a, LEDGE.ankleCh).y -= lower;
    setV(_pole, LEDGE.poleCh);
    setV(_toe, LEDGE.toeHook);
    out.dip = smooth(t / 0.034);
  } else if (t < tImpact) {
    // Accelerating right-to-left hook arc in the level y = -0.36 plane.
    const p = clamp01((t - tHoldEnd) / (tImpact - tHoldEnd));
    const k = Math.pow(p, 1.45);
    lerpV(LEDGE.hipCh, LEDGE.hipOut, k, _h);
    quadV(LEDGE.ankleCh, LEDGE.ankleWide, LEDGE.ankleImp, k, _a);
    lerpV(LEDGE.poleCh, LEDGE.poleOut, easeOut3(p), _pole);
    setV(_toe, LEDGE.toeHook);
    out.dip = 1;
  } else {
    // Hook around the ankle, catch briefly wherever contact occurred, then rip
    // back along the remaining arc. On a miss the foot keeps moving throughout.
    const sweepEnd = T.liveEnd;
    const contact = f.hitT < 0 ? sweepEnd : Math.max(tImpact, t - f.hitT);
    const caught = contact < sweepEnd;
    const at = caught ? smooth((contact - tImpact) / (sweepEnd - tImpact)) : 0;
    const pull = caught ? contact + 0.032 * (1 - at) : tImpact;
    const end = caught ? pull + 0.110 * (1 - at) : sweepEnd;
    if (t < end) {
      const k = mix(at, 1, smooth((t - pull) / (end - pull)));
      const load = caught ? 0.058 * smooth((t - contact) / 0.024) * (1 - k) : 0;
      lerpV(LEDGE.hipOut, LEDGE.hipPull, k, _h);
      lerpV(LEDGE.ankleImp, LEDGE.anklePull, k, _a).addScaledVector(_dir, -load);
      _a.x -= 0.08 * Math.sin(k * Math.PI);
      _a.z -= 0.10 * Math.sin(k * Math.PI);
      lerpV(LEDGE.poleOut, LEDGE.polePull, k, _pole);
      lerpV(LEDGE.toeHook, LEDGE.toePull, k, _toe);
      out.dip = 1;
    } else {
      const k = smooth((t - end) / (dur - end));
      lerpV(LEDGE.hipPull, REST_HIP, k, _h);
      quadV(LEDGE.anklePull, LEDGE.ankleDropMid, REST_ANKLE, k, _a);
      lerpV(LEDGE.polePull, REST_POLE, k, _pole);
      lerpV(LEDGE.toePull, TOE_FWD, k, _toe);
      out.dip = 1 - smooth((t - end - 0.04) / 0.11);
    }
  }
  setLeg(out.R, _h, _a, _pole, _toe);
};

const ledgeCues: Cue[] = [
  { at: 0, sound: ['kick_swing', 1.0, 1.1], cam: [0.012, -0.020, 0.020] },
  { at: timesOf('ledgeKick').chamberEnd + 0.01, cam: [-0.020, 0.050, -0.050], fov: [3.5, 0.18] },
  { at: 'hit', sound: ['kick_hit', 1.0, 1.0], cam: [0.030, 0.025, 0], fov: [3.5, 0.16], shake: 0.40 },
];

const def = (anim: KickAnim, cues: readonly Cue[], law: KickDef['law']): KickDef => ({ anim, space: 'view', cues, law });

export const DEFS: KickDefs<ParkourMove> = {
  wallKickL: def(wallKickAnim(-1), wallCues(-1), { kind: 'swing', leg: 'L', face: 'blade', ...WALL_CAPS }),
  wallKickR: def(wallKickAnim(1), wallCues(1), { kind: 'swing', leg: 'R', face: 'blade', ...WALL_CAPS }),
  dashKick: def(driveAnim('dashKick'), dashCues, { kind: 'thrust', leg: 'R', face: 'heel', slow: HELD_OUT }),
  vaultKick: def(driveAnim('vaultKick'), vaultCues, { kind: 'thrust', leg: 'R', face: 'sole', slow: HELD_OUT }),
  ledgeKick: def(ledgeKickAnim, ledgeCues, { kind: 'swing', leg: 'R', face: 'heel' }),
};
