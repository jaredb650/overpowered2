/**
 * The blood shake every katana execution ends with (docs/proposals/katana-executions.md section 7.0): one hand carries the
 * sword up and across to the left, stops, snaps it down and to the right in 0.067 s, stops dead, and lowers it out of the
 * bottom of the screen. The blood leaves the blade as a line of drops on the floor; the energy blade throws sparks, lays a
 * scorch line and its beam snaps off.
 *
 * A scene gives it the time it starts (`S`), the pose the blade stopped in and how the hilt was held then, and gets back
 * what to do each frame and its cues. How a scene uses it (scenes/katanaRise.ts is the worked example):
 *
 *   cues:   [...its own, ...shakeCues(S)]                 kept in time order
 *   props:  [{ t: 0.18, prop: 'katana', hand: 'R', show: true }, shakeHide(S)]
 *   right:  [...its own, shakeRightOut(S)]                the right hand's last key, off screen
 *   left:   [...its own, ...shakeLeft(S, turned)]         a two-handed scene: on the hilt until S, then open and gone
 *   turns:  [...its own, shakeTurn(S)]                    the blade turns over on the way to the flick's wind-up
 *   drawAt: shakeDrawAt(S), length: shakeLength(S)
 *   hooks.frame:  if (shakeFrame(api, t, S, stopPose, HOLD)) return;     `stopPose`: where the scene's last cut stopped
 *   hooks.cue:    if (shakeCue(api, name)) return;
 *
 * `HOLD` (`ShakeHold`) is which way round each hand had the hilt when the last cut stopped, the same the scene locked in
 * its own `api.katana.pose(..., turn)`: the shake keeps the right hand that way to the end (a hand never turns over on the
 * hilt mid-move), and takes the left hand off the hilt from where it was.
 *
 * The scene has made the blade bloody on its kill frame (`api.katana.blood(1)`); the shake cleans it.
 *
 * **A flat of the blade leads the flick, not the edge as the plan's table has it; which flat depends on the right hand.**
 * The arms' shoulders sit 0.62 m under the eye, so a hand above them holds the hilt with a straight wrist only while the
 * edge faces one way for each way round it has the hilt. Through this flick (up on the left, down to the right) neither
 * way round can keep the edge leading: at the wind-up it bends the wrist 87 degrees turned on the hilt (`gripRturn`) and
 * 170 the plain way (`gripR`). With the blade rolled a quarter turn (`ROLL`) the wrist stays under 31 degrees the whole
 * way: the edge toward the player's left for a plain right hand (after an edge-up cut, the rising split), toward the right
 * for a turned one (after an edge-down cut). At 0.067 s nobody can see which side leads.
 * **Two start values of the table are changed for every scene:** the wind-up is steeper (65 degrees above level, not 45: the
 * wrist again), and the blade ends across the bottom of the screen, not pointing away from the eye (`END_DIR`).
 * docs/notes/executions.md, "The blood shake".
 */
import * as THREE from 'three';
import { inOut, inQuad, seg } from '../../../../weapons/viewmodels/curves';
import { bladeArc, bladePose, carryBlade, type BladePose } from '../../../../weapons/viewmodels/katanaKit';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import type { Cue, HandKey, KatanaTurn, PropKey, SceneApi, V3, VictimPoint } from '../scene';

// ---------------------------------------------------------------------------------------------
// Times, in seconds after the shake starts (S)
// ---------------------------------------------------------------------------------------------

export const SHAKE = {
  /** The sword is carried to the wind-up by here. A two-handed scene's left hand has let go and is nearly gone. */
  wind: 0.08,
  /** Still until here (0.02 s), then the snap. */
  snap: 0.10,
  /** Seconds the snap takes: four frames at 60 a second, so it reads 0.067 s when `S` falls on a frame. */
  snapSecs: 4 / 60,
  /** The whoosh. */
  whoosh: 0.15,
  /** The line of drops is cast, the camera kicks, the blade is clean. */
  cast: 0.17,
  /** One last drop falls from the point. */
  drip: 0.22,
  /** The wrist settles here, then the sword is lowered. The energy blade's beam snaps off here. */
  lower: 0.27,
  /** The sword is out of the bottom of the screen and the prop is hidden. */
  hide: 0.42,
  /** The player's own katana starts back up. */
  draw: 0.50,
  /** The player is free. */
  length: 0.65,
  /** A two-handed scene's left hand is off the screen by here. */
  leftOut: 0.10,
  /** Metres of drops laid on the floor. */
  line: 1.2,
} as const;

export const shakeDrawAt = (S: number): number => S + SHAKE.draw;
export const shakeLength = (S: number): number => S + SHAKE.length;

// ---------------------------------------------------------------------------------------------
// The poses (view space: x right, y up, -z ahead, metres from the eye)
// ---------------------------------------------------------------------------------------------

/** Off screen below, where the hands come from and go back to. */
export const OUT_R: V3 = [0.24, -0.5, -0.3];
export const OUT_L: V3 = [-0.24, -0.5, -0.3];

const rad = (d: number): number => (d * Math.PI) / 180;
/** The wind-up: the guard a little left of the middle of the screen, the blade up and left, leaning away. */
export const WIND_GUARD = new THREE.Vector3(-0.06, 0.02, -0.4);
/** 65 degrees above level, 40 degrees away from the player (the plan's start values were 45 and 20: see the header). */
export const WIND_DIR = new THREE.Vector3(-Math.cos(rad(65)) * Math.cos(rad(40)), Math.sin(rad(65)), -Math.cos(rad(65)) * Math.sin(rad(40)));
/** Where the snap stops: the hand low on the right, the blade pointing forward and down across the bottom of the screen. */
export const END_GUARD = new THREE.Vector3(0.24, -0.2, -0.4);
/**
 * 22 degrees below level, 15 degrees LEFT of straight ahead. The plan's start values (35 below, 30 right) point the blade
 * straight away from the eye: all that shows is the end of the hilt, and nobody can see that the blade is clean. Turned
 * across the view the whole blade lies along the bottom of the screen.
 */
export const END_DIR = new THREE.Vector3(-Math.cos(rad(22)) * Math.sin(rad(15)), -Math.sin(rad(22)), -Math.cos(rad(22)) * Math.cos(rad(15)));
/** Where the guard is when the prop is hidden: far enough under the bottom of the screen that the point is under it too. */
export const LOW_GUARD = new THREE.Vector3(OUT_R[0], OUT_R[1] - 0.14, OUT_R[2]);
/**
 * Radians the blade is turned about its own length from "the edge leads": a quarter turn, so a flat leads (see the header).
 * One way for a right hand the plain way round on the hilt, the other way for one turned on it.
 */
export const ROLL = rad(90);

/** How the scene held the hilt when its last cut stopped (what it locked in `api.katana.pose(..., turn)`). */
export interface ShakeHold {
  /** The right hand turned half a turn about the hilt (`gripRturn`): after an edge-down cut. Left out: the plain way. */
  R?: boolean;
  /** The left hand was on the hilt too, and whether turned (`gripLturn`). Left out: a one-handed scene. */
  L?: boolean;
}

/** The plane of the snap, and the angles in it that `bladeArc` takes (its angle 0 is the plane's normal crossed with up). */
const SNAP_NORMAL = new THREE.Vector3().crossVectors(WIND_DIR, END_DIR).normalize();
const [SNAP_A0, SNAP_A1] = (() => {
  const e1 = new THREE.Vector3(0, 1, 0).cross(SNAP_NORMAL).normalize();
  const e2 = new THREE.Vector3().crossVectors(SNAP_NORMAL, e1);
  const a0 = Math.atan2(WIND_DIR.dot(e2), WIND_DIR.dot(e1));
  let a1 = Math.atan2(END_DIR.dot(e2), END_DIR.dot(e1));
  if (a1 < a0) a1 += Math.PI * 2;
  return [a0, a1];
})();
/** Radians the blade whips through. */
export const SNAP_ARC = SNAP_A1 - SNAP_A0;

const _pivot = new THREE.Vector3();

/**
 * Part way through the snap (`u` 0..1): the guard leading on a shallow arc, the blade round its arc, a flat leading: the
 * edge toward the left for a right hand the plain way round on the hilt, toward the right for one `turned` on it.
 */
function snapPose(out: BladePose, u: number, turned: boolean): BladePose {
  const lead = u * (1 - u);
  _pivot.lerpVectors(WIND_GUARD, END_GUARD, u + 0.28 * lead);
  _pivot.z -= 0.105 * lead;
  bladeArc(out, _pivot, SNAP_NORMAL, 0, SNAP_A0, SNAP_A1, u);
  out.edge.applyAxisAngle(out.dir, turned ? -ROLL : ROLL);
  return out;
}
/** The edge at the wind-up and at the stop, for a right hand the plain way round and for one turned on the hilt. */
export const WIND_EDGE = snapPose(bladePose(), 0, false).edge.clone();
export const END_EDGE = snapPose(bladePose(), 1, false).edge.clone();
export const WIND_EDGE_TURNED = snapPose(bladePose(), 0, true).edge.clone();
export const END_EDGE_TURNED = snapPose(bladePose(), 1, true).edge.clone();
const WIND: BladePose = { guard: WIND_GUARD, dir: WIND_DIR, edge: WIND_EDGE };
const WIND_TURNED: BladePose = { ...WIND, edge: WIND_EDGE_TURNED };

/**
 * The blade `s` seconds into the shake, into `out` (view space). `from` is the pose the scene's last cut stopped in;
 * `turned` is whether the right hand is turned on the hilt (`ShakeHold.R`). Pure: the same inputs give the same pose.
 *
 *   0 to 0.08      carried from `from` to the wind-up; the blade turns over on the way (the scene's `turns` window)
 *   0.08 to 0.10   still
 *   0.10 to 0.167  the snap: the guard 0.37 m down and right, the blade through `SNAP_ARC`, speeding up
 *   0.167 to 0.27  the wrist absorbs the snap
 *   0.27 to 0.42   lowered out of the bottom of the screen, with no turn
 */
export function shakePose(out: BladePose, s: number, from: BladePose, turned = false): BladePose {
  if (s <= 0) {
    out.guard.copy(from.guard);
    out.dir.copy(from.dir);
    out.edge.copy(from.edge);
    return out;
  }
  if (s < SHAKE.wind) {
    const u = inOut(s / SHAKE.wind);
    // Lift the fist first and draw the elbow in as the blade changes sides.
    return carryBlade(out, from, turned ? WIND_TURNED : WIND, u, 0.0155, 0.0275, 0.08);
  }
  if (s < SHAKE.snap) return snapPose(out, 0, turned);
  if (s < SHAKE.snap + SHAKE.snapSecs) return snapPose(out, inQuad((s - SHAKE.snap) / SHAKE.snapSecs), turned);
  snapPose(out, 1, turned);
  // Absorb the last few centimetres on the same diagonal, then settle.
  // Leave the cutting edge and the direction of the cast alone.
  const uCatch = seg(s, SHAKE.snap + SHAKE.snapSecs, SHAKE.lower);
  const give = 6.75 * uCatch * (1 - uCatch) ** 2;
  out.guard.x += 0.021 * give;
  out.guard.y -= 0.029 * give;
  if (s > SHAKE.lower) {
    const u = inOut(seg(s, SHAKE.lower, SHAKE.hide));
    out.guard.lerp(LOW_GUARD, u);
    out.guard.x += 0.12 * u * (1 - u);
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// What a scene adds to its own tracks
// ---------------------------------------------------------------------------------------------

/** Names of the shake's call cues (`hooks.cue` gets them; hand them to `shakeCue`). */
export const SHAKE_CALL = {
  whoosh: 'shake:whoosh', cast: 'shake:cast', drip: 'shake:drip', off: 'shake:off', energySwing: 'katana:energySwing',
} as const;
/** Every sound the shake (and `swingCues`' energy call) can play, for the contract test (each a catalog id). */
export const SHAKE_SOUNDS: readonly string[] = [
  'gear_rustle', 'katana_exec_blood_shake', 'katana_energy_swing', 'blood_drip', 'katana_energy_off',
];

/**
 * Seconds from the start of each katana swing stack to its loudest moment, as Melee.ts `SOUND_PEAK` has them for the game's
 * own swings: a scene starts the swing this long before the blade lands, so the swing peaks on the hit.
 */
export const SWING_PEAK = {
  katana_swing_light: 0.09, katana_swing_heavy: 0.095, katana_stab: 0.03, katana_cleave: 0.05, katana_tornado: 0.09,
} as const;
export type SwingId = keyof typeof SWING_PEAK;

/**
 * A katana swing (the game's own swing stacks) timed to peak on the hit at `hit`, and the energy blade's own swing on top of
 * it when the blade is the energy one (`SHAKE_CALL.energySwing`, played by `shakeCue`), as Melee plays an energy swing.
 * Two cues at one time; put them in the scene's list in time order.
 */
export function swingCues(hit: number, id: SwingId, opts: { at?: VictimPoint; volume?: number } = {}): Cue[] {
  const t = +(hit - SWING_PEAK[id]).toFixed(3);
  return [{ t, sound: id, ...opts }, { t, call: SHAKE_CALL.energySwing }];
}

/** The shake's cues, in time order, to be merged into the scene's own (keep the whole list in time order). */
export function shakeCues(S: number): Cue[] {
  return [
    { t: S, sound: 'gear_rustle', volume: 0.3 },
    { t: S + SHAKE.whoosh, call: SHAKE_CALL.whoosh },
    { t: S + SHAKE.cast, kick: [0.008, 0.006] },
    { t: S + SHAKE.cast, shake: 0.04 },
    { t: S + SHAKE.cast, call: SHAKE_CALL.cast },
    { t: S + SHAKE.drip, call: SHAKE_CALL.drip },
    { t: S + SHAKE.lower, call: SHAKE_CALL.off },
  ];
}

/** The prop key that hides the katana once it is under the screen. */
export const shakeHide = (S: number): PropKey => ({ t: S + SHAKE.hide, prop: 'katana', hand: 'R', show: false });

/** The right hand's last key: off the screen below, where the katana left it. */
export const shakeRightOut = (S: number): HandKey => ({
  t: S + SHAKE.hide, at: { view: OUT_R }, palm: [-0.3, 0.2, -0.9], fingers: [-0.2, 0.9, -0.3], pose: HANDS.hilt,
});

/**
 * A two-handed scene's left hand at the shake, to end its left keys with: on the hilt until `S` (`turned`: on `gripLturn`,
 * as the scene held it), then open and under the screen by `S + 0.10`. The first key keeps the core holding the hand on
 * the hilt right up to `S` (and `gripErrL` measured until then); from `S` the keys only wait under the screen and
 * `shakeFrame` takes the hand off the hilt from where it was, so it does not ride the blade as it turns over.
 */
export function shakeLeft(S: number, turned = false): HandKey[] {
  const wait = { at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3] } as const;
  return [
    { t: S - 0.001, at: { grip: 'katana', socket: turned ? 'gripLturn' : 'gripL' }, palm: wait.palm, fingers: wait.fingers, pose: HANDS.hilt },
    // `snap`: nothing of this key until its time, so no frame falls between the hilt and the wait.
    { t: S, ...wait, pose: HANDS.hilt, ease: 'snap' },
    { t: S + 0.05, ...wait, pose: HANDS.open },
    { t: S + SHAKE.leftOut, ...wait, pose: HANDS.open },
  ];
}

/** The window the blade turns over in, for the scene's `turns` (the measurements leave it out of `bladeRoll`). */
export const shakeTurn = (S: number): { from: number; to: number } => ({ from: S, to: S + SHAKE.wind + 0.005 });

// ---------------------------------------------------------------------------------------------
// The hooks
// ---------------------------------------------------------------------------------------------

const _pose = bladePose();
const _tip = new THREE.Vector3();
const _down = new THREE.Vector3(0, -1, 0);
/** The energy blade's sparks. */
const SPARK = 0x8fe6ff;

/** The two ways a right hand can be locked on the hilt. */
const PLAIN: KatanaTurn = { R: false };
const TURNED: KatanaTurn = { R: true };
const _lp = new THREE.Vector3();
const _lq = new THREE.Quaternion();
const _lm = new THREE.Matrix4();
const _rm = new THREE.Matrix4();
const _ls = new THREE.Vector3();
const _one = new THREE.Vector3(1, 1, 1);

/**
 * The left wrist as it was on the hilt in the pose the scene stopped in, into `_lp` and `_lq`: the right hand is put there
 * (its own way round), and the left grip's socket is read from the right one's through the katana's own sockets. False
 * when the hand layer has no katana (a stand-in).
 */
function leftOnHilt(api: SceneApi, from: BladePose, hold: ShakeHold): boolean {
  const model = api.prop('katana') as ReturnType<SceneApi['prop']> | undefined;
  const right = model?.sockets?.[hold.R ? 'gripRturn' : 'gripR'];
  const left = model?.sockets?.[hold.L ? 'gripLturn' : 'gripL'];
  if (!right || !left) return false;
  api.katana.pose(from.guard, from.dir, from.edge, 'one', hold.R ? TURNED : PLAIN);
  const r = api.hand('R');
  right.updateMatrix();
  left.updateMatrix();
  // Left wrist = right wrist x inverse(right socket in the katana) x left socket in the katana.
  _lm.compose(r.position, r.quaternion, _one).multiply(_rm.copy(right.matrix).invert()).multiply(left.matrix);
  _lm.decompose(_lp, _lq, _ls);
  return true;
}

/**
 * From `hooks.frame`: holds the katana in the shake's pose from `S` until the prop is hidden. Returns true while the
 * shake has the blade (the scene's own posing is skipped), false before `S`. `hold` is how the scene held the hilt when
 * its last cut stopped: the right hand stays that way round to the end, and a left hand that was on the hilt opens and
 * leaves it over the first 0.10 s from where it was (the scene's left keys from `S` are `shakeLeft`'s).
 */
export function shakeFrame(api: SceneApi, t: number, S: number, from: BladePose, hold: ShakeHold = {}): boolean {
  if (t < S) return false;
  if (t >= S + SHAKE.hide) return true;
  const s = t - S;
  const turned = hold.R === true;
  // The left hand: how much of it is still on the hilt, and where that was.
  const on = hold.L === undefined ? 0 : 1 - inOut(seg(s, 0, SHAKE.leftOut));
  const left = on > 0 && leftOnHilt(api, from, hold);
  shakePose(_pose, s, from, turned);
  api.katana.pose(_pose.guard, _pose.dir, _pose.edge, 'one', turned ? TURNED : PLAIN);
  if (left) {
    const l = api.hand('L');
    l.position.lerp(_lp, on);
    l.quaternion.slerp(_lq, on);
  }
  return true;
}

/** From `hooks.cue`: plays the shake's own call cues. Returns true if the name was one of them. */
export function shakeCue(api: SceneApi, name: string): boolean {
  const { ctx, katana, energy } = api;
  switch (name) {
    case SHAKE_CALL.whoosh:
      katana.tip(_tip);
      // Steel: the katana's own blood flick. Energy: nothing wet in it, the energy blade's swing.
      ctx.audio.play(energy ? 'katana_energy_swing' : 'katana_exec_blood_shake', { position: _tip });
      return true;
    case SHAKE_CALL.energySwing:
      if (energy) ctx.audio.play('katana_energy_swing');
      return true;
    case SHAKE_CALL.cast:
      // From the point, the way it was moving: drops on the floor, or a scorch line that fades in 2 s.
      api.flick(SHAKE.line);
      if (energy) ctx.fx.sparks(katana.tip(_tip), _down, 10, SPARK);
      katana.blood(0);
      return true;
    case SHAKE_CALL.drip:
      if (!energy) {
        katana.tip(_tip);
        ctx.fx.bloodHit(_tip, _down, 0.2);
        ctx.audio.play('blood_drip', { position: _tip, volume: 0.5 });
      }
      return true;
    case SHAKE_CALL.off:
      // The energy blade has no sheath to go back to: the beam snaps off before the hilt is lowered.
      if (energy) {
        katana.beam(0);
        ctx.audio.play('katana_energy_off', { position: katana.tip(_tip) });
      }
      return true;
    default:
      return false;
  }
}
