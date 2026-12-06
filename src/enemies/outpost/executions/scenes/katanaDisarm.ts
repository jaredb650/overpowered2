/**
 * Execution `katanaDisarm`, disarm and cut (docs/proposals/katana-executions.md section 7.7).
 *
 * He is panicked and still holding his rifle, shaking. One-handed throughout (`grip: 'one'`, `TURN = { R: false }`).
 *
 *   1. WIND-UP 1     (0.18 to 0.38)  sword goes across to the left, flat facing him, edge up; still 0.33 to 0.38
 *   2. THE BAT       (0.38 to 0.45)  flat-side backhand left to right; flat meets his rifle (`gun`) at 0.42, spinning it away
 *   3. TURN / WIND 2 (0.45 to 0.60)  follow-through up and right with a quarter turn (edge now leads); still 0.55 to 0.60
 *   4. THROAT CUT    (0.60 to 0.67)  fast level forehand right to left; tip crosses his `throat` at 0.63 (only last ~10 cm)
 *   5. THE WATCH     (0.67 to 1.08)  blade stopped dead on the left; both hands clutch his throat as blood pumps in 3 beats
 *                                    (0.63, 0.83, 1.03); knees sink; kill at 1.05 (folds backward, head stays on)
 *   6. THE SHAKE     (1.08 to 1.73)  katanaShake.ts, given the stop's pose
 *
 * How it is made:
 * - Both cuts live in body-anchored horizontal planes (`readFrame` -> `viewFrame`), so contacts at his `gun` (0.42) and
 *   his `throat` (0.63) stay exact across Trooper, Warden, Sniper, and a 0.3 m step.
 * - Cut 1 keeps the edge strictly up (`edge = U`), so the flat face (`U x dir`) leads the swing with near-zero roll.
 * - Between Cut 1 and Cut 2 (0.45 to 0.555, in `turns`), the blade turns a quarter turn about its length so the edge
 *   leads Cut 2 in the horizontal plane through his throat.
 * - Right hand grip stays plain (`{ R: false }`, `gripR`) for the entire scene and the blood shake: never flips mid-move.
 * - Energy blade: sparks and plasma sound on the bat and throat cut, cauterized burn mark and spark/ember beats from
 *   `api.throatSpray`, no blood or lensBlood, body burns away on kill, scorch line on shake.
 */
import * as THREE from 'three';
import { HumanoidBone as HB } from '../../../../characters/rig';
import { inOut, outQuad, seg } from '../../../../weapons/viewmodels/curves';
import { bladePose, guardFrame, type BladePose } from '../../../../weapons/viewmodels/katanaKit';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import {
  victimPoint, type Cue, type ExecScene, type HandKey, type KatanaTurn, type SceneApi, type V3,
} from '../scene';
import {
  OUT_L, OUT_R, shakeCue, shakeCues, swingCues, shakeDrawAt, shakeFrame, shakeHide, shakeLength, shakeRightOut, shakeTurn,
  type ShakeHold,
} from './katanaShake';

// ---------------------------------------------------------------------------------------------
// Times (seconds from the tap)
// ---------------------------------------------------------------------------------------------

/** The katana is shown, under the screen. */
export const SHOW = 0.18;
/** Top of wind-up 1: blade across on the left, flat facing him, edge up. Still from here to `CUT1`. */
export const WIND1 = 0.33;
/** Cut 1 (the bat) starts. */
export const CUT1 = 0.38;
/** The flat meets his rifle (`gun`): sparks, clang, rifle flung sideways. */
export const BAT = 0.42;
/** Cut 1 ends: follow-through begins. */
export const END1 = 0.45;
/** Top of wind-up 2 (after follow-through and quarter turn): right and up, edge leading. Still to `CUT2`. */
export const WIND2 = 0.55;
/** Cut 2 (the throat cut) starts. */
export const CUT2 = 0.6;
/** The blade's tip passes through his `throat` point (exact). Spray beat 1, hands to throat. */
export const THROAT = 0.63;
/** Cut 2 ends: stopped dead out to the left. */
export const END2 = 0.67;
/** Afterimage ribbon off. */
export const TRAIL_OFF = 0.75;
/** Kill: he folds backward off his knees (head stays on). */
export const KILL = 1.05;
/** The blood shake starts. */
export const SHAKE_AT = 1.08;
export const DRAW = shakeDrawAt(SHAKE_AT);
export const LENGTH = shakeLength(SHAKE_AT);
/** Quarter-turn window (flat -> edge) between the bat and wind-up 2, left out of `bladeRoll`. */
export const TURN_WINDOW = { from: END1, to: WIND2 + 0.005 } as const;

// ---------------------------------------------------------------------------------------------
// The katana (weapons/viewmodels/models/sword.ts; katanaDisarm.test.ts holds these to the model)
// ---------------------------------------------------------------------------------------------

/** Cutting part (`mono`) from the guard: metres along the blade and toward the edge. */
export const MONO_ALONG = 0.668;
export const MONO_EDGE = 0.0131;
/** Tip (`tip`) from the guard, along the blade (`-Z` of the guard socket). */
export const TIP_ALONG = 0.8687;
/** One-handed plain grip locked for the whole scene and passed to the shake. */
export const TURN: KatanaTurn = { R: false };
export const HOLD: ShakeHold = { R: false };

// ---------------------------------------------------------------------------------------------
// Plane keys (a: metres right along his left; b: metres forward toward him; th: angle from right)
// ---------------------------------------------------------------------------------------------

const rad = (d: number): number => (d * Math.PI) / 180;

export interface PlaneKey { a: number; b: number; th: number }

export const TUNE = {
  /** Off-screen entry: low right-centre, lifting smoothly to wind-up 1 (above the shoulder so the wrist stays straight). */
  entry: { a: 0.14, b: 0.34, th: rad(75), drop: -0.32 },
  /** Cut 1 (the bat): pivot-arc radius and angles (`wind1 -> bat -> end1`). Analytic flat lead is 0 deg on a pivot arc. */
  batR: 0.18,
  wind1Th: rad(158),
  batTh: rad(96),
  end1Th: rad(68),
  /** Cut 2 (the throat cut): pivot-arc radius and angles (`wind2 -> throat -> end2`). Analytic edge lead is 0 deg. */
  throatR: 0.17,
  wind2Th: rad(14),
  throatTh: rad(90),
  end2Th: rad(126),
  /** Angular speed (rad/s) through `THROAT` across `[THROAT - 0.008, THROAT + 0.012]` so 60 fps interpolation hits exact. */
  throatRate: rad(980),
} as const;

/** Downward tilt (radians) of the bat's plane from the player's hands down to his drooping rifle (`gun`). */
export const BAT_TILT = rad(16);

/** Safe forward bounds for each cut's pivot centre `b_c` in view space (keeps right hand well inside `REACH = 0.69`). */
const PIVOT_B_MIN = 0.10;
const PIVOT_B_MAX = 0.55;

// ---------------------------------------------------------------------------------------------
// The live body frame (read from him each frame, turned into view space)
// ---------------------------------------------------------------------------------------------

/**
 * His live reference points and axes in view space:
 * `G` his gun point (frozen at `WIND1`), `T` his throat point (frozen at `WIND2`),
 * `R` screen right (his left), `U` up, `F` toward player (his front).
 */
export interface DisarmFrame {
  readonly G: THREE.Vector3;
  readonly T: THREE.Vector3;
  readonly R: THREE.Vector3;
  readonly U: THREE.Vector3;
  readonly F: THREE.Vector3;
}
export function disarmFrame(): DisarmFrame {
  return {
    G: new THREE.Vector3(), T: new THREE.Vector3(),
    R: new THREE.Vector3(), U: new THREE.Vector3(), F: new THREE.Vector3(),
  };
}

const _Gw = new THREE.Vector3();
const _Tw = new THREE.Vector3();
const _Rw = new THREE.Vector3();
const _Uw = new THREE.Vector3();
const _Fw = new THREE.Vector3();
const _sw = new THREE.Vector3();
const _t = new THREE.Vector3();
let frameRead = false;
let gunFrozen = false;
let throatFrozen = false;

const RIGHT_DIR: V3 = [1, 0, 0];
const UP_DIR: V3 = [0, 1, 0];
const FRONT_DIR: V3 = [0, 0, 1];

function readWorldFrame(api: SceneApi, t: number): void {
  if (!gunFrozen) {
    victimPoint(api.char, 'gun', undefined, _Gw);
    // Keep the bat height sensible even on a rest-pose stand-in whose hands hang at his hips:
    // on a real rifle-holding man, `gun` sits near lower sternum.
    victimPoint(api.char, 'sternum', undefined, _sw);
    if (_Gw.y < _sw.y - 0.35) {
      _Gw.y = _sw.y - 0.16;
      _Gw.addScaledVector(api.bodyDir(FRONT_DIR, _t).normalize(), 0.22);
    }
    // Freeze at the top of wind-up 1 so trembling hands cannot shift the bat plane during the hold or cut.
    if (t >= WIND1) gunFrozen = true;
  }
  if (!throatFrozen) {
    victimPoint(api.char, 'throat', undefined, _Tw);
    // Freeze at the top of wind-up 2 so his throat point stays rock-solid through the hold and cut.
    if (t >= WIND2) throatFrozen = true;
  }
  if (api.enemy.alive) {
    api.bodyDir(RIGHT_DIR, _Rw).normalize();
    api.bodyDir(UP_DIR, _Uw).normalize();
    api.bodyDir(FRONT_DIR, _Fw).normalize();
  }
  frameRead = true;
}

function dirToView(api: SceneApi, originW: THREE.Vector3, dW: THREE.Vector3, originV: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  return api.toView(_t.copy(originW).add(dW), out).sub(originV).normalize();
}

function viewFrame(api: SceneApi, f: DisarmFrame): DisarmFrame {
  api.toView(_Gw, f.G);
  api.toView(_Tw, f.T);
  dirToView(api, _Tw, _Rw, f.T, f.R);
  dirToView(api, _Tw, _Uw, f.T, f.U);
  dirToView(api, _Tw, _Fw, f.T, f.F);
  return f;
}

// ---------------------------------------------------------------------------------------------
// Plane math (orthonormal right-handed basis: e1 = R (right), e2 = forward in plane, n = plane normal)
// ---------------------------------------------------------------------------------------------

const _e1 = new THREE.Vector3();
const _e2 = new THREE.Vector3();
const _n = new THREE.Vector3();
const _O = new THREE.Vector3();

/** Sets up a plane through `anchor`, tilted `tilt` radians downward away from the player about `f.R`. */
function setPlane(f: DisarmFrame, anchor: THREE.Vector3, tilt = 0): void {
  const c = Math.cos(tilt), s = Math.sin(tilt);
  _e1.copy(f.R);
  // Forward in plane = (-F)*cos(tilt) - U*sin(tilt); normal = U*cos(tilt) - F*sin(tilt).
  _e2.copy(f.F).multiplyScalar(-c).addScaledVector(f.U, -s);
  _n.copy(f.U).multiplyScalar(c).addScaledVector(f.F, -s);
  // Foot of the eye on the plane through `anchor`.
  _O.copy(_n).multiplyScalar(_n.dot(anchor));
}

const aOf = (p: THREE.Vector3): number => (p.x - _O.x) * _e1.x + (p.y - _O.y) * _e1.y + (p.z - _O.z) * _e1.z;
const bOf = (p: THREE.Vector3): number => (p.x - _O.x) * _e2.x + (p.y - _O.y) * _e2.y + (p.z - _O.z) * _e2.z;

function placeFlat(out: BladePose, k: PlaneKey, extraUp = 0): BladePose {
  const c = Math.cos(k.th), s = Math.sin(k.th);
  out.guard.copy(_O).addScaledVector(_e1, k.a).addScaledVector(_e2, k.b).addScaledVector(_n, extraUp);
  out.dir.copy(_e1).multiplyScalar(c).addScaledVector(_e2, s).normalize();
  // Edge strictly along plane normal (up): wide flat face (`_n x dir`) leads the left-to-right swing.
  out.edge.copy(_n);
  return out;
}

function placeEdge(out: BladePose, k: PlaneKey): BladePose {
  const c = Math.cos(k.th), s = Math.sin(k.th);
  out.guard.copy(_O).addScaledVector(_e1, k.a).addScaledVector(_e2, k.b);
  out.dir.copy(_e1).multiplyScalar(c).addScaledVector(_e2, s).normalize();
  // Leading edge for right-to-left swing (angle increasing in e1..e2).
  out.edge.copy(_e1).multiplyScalar(-s).addScaledVector(_e2, c).normalize();
  return out;
}

// ---------------------------------------------------------------------------------------------
// Smooth monotone 3-point curve (start from rest -> exact contact -> end moving fast, stop dead)
// ---------------------------------------------------------------------------------------------

const SOFT = 1.5;

export function through3(t: number, t0: number, t1: number, t2: number, v0: number, v1: number, v2: number): number {
  if (t <= t0) return v0;
  if (t >= t2) return v2;
  const h0 = t1 - t0, h1 = t2 - t1;
  const d0 = (v1 - v0) / h0, d1 = (v2 - v1) / h1;
  const m1 = d0 * d1 > 0 ? (2 * d0 * d1) / (d0 + d1) : 0;
  if (t < t1) return hermite(((t - t0) / h0) ** SOFT, h0, v0, v1, 0, m1 / SOFT);
  return hermite((t - t1) / h1, h1, v1, v2, m1, d1);
}

/**
 * C1 smooth curve for Cut 2: eases in from rest on `[t0, t1 - 0.008]`, runs at constant angular speed `rate` across
 * `[t1 - 0.008, t1 + 0.012]` through `(t1, v1)` (so 60 fps frame-straddle interpolation lands within 1 cm), then finishes
 * smoothly into the dead stop at `t2`.
 */
export function cut2Smooth(t: number, t0: number, t1: number, t2: number, v0: number, v1: number, v2: number, rate: number): number {
  if (t <= t0) return v0;
  if (t >= t2) return v2;
  const ta = t1 - 0.008, tb = t1 + 0.012;
  const va = v1 - rate * (t1 - ta), vb = v1 + rate * (tb - t1);
  if (t <= ta) return hermite((t - t0) / (ta - t0), ta - t0, v0, va, 0, rate);
  if (t <= tb) return v1 + rate * (t - t1);
  const h2 = t2 - tb, d2 = (v2 - vb) / h2;
  return hermite((t - tb) / h2, h2, vb, v2, rate, Math.max(rate, 2 * d2 - rate));
}

function hermite(u: number, h: number, p0: number, p1: number, m0: number, m1: number): number {
  const u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * p0 + (u3 - 2 * u2 + u) * h * m0 + (-2 * u3 + 3 * u2) * p1 + (u3 - u2) * h * m1;
}

// ---------------------------------------------------------------------------------------------
// The four blade phases before the shake (pivot-arc geometry: zero radial drift, 0 deg lead)
// ---------------------------------------------------------------------------------------------

const _k: PlaneKey = { a: 0, b: 0, th: 0 };
const _piv = { a: 0, b: 0 };
const _pa = bladePose();
const _pb = bladePose();
const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();

/** Solves a pivot `(a, b)` in the active plane so a point `along` metres down the blade meets `anchor` at `contactTh`. */
function solvePivot(anchor: THREE.Vector3, along: number, r: number, contactTh: number): void {
  const R = r + along;
  _piv.a = aOf(anchor) - R * Math.cos(contactTh);
  _piv.b = Math.min(PIVOT_B_MAX, Math.max(PIVOT_B_MIN, bOf(anchor) - R * Math.sin(contactTh)));
}

function arcKey(th: number, r: number, out: PlaneKey): PlaneKey {
  out.th = th;
  out.a = _piv.a + r * Math.cos(th);
  out.b = _piv.b + r * Math.sin(th);
  return out;
}

/** Pure blade pose at `t` (from `SHOW` to `END2` and after), in view space, into `out`. */
export function disarmPose(out: BladePose, t: number, f: DisarmFrame): BladePose {
  // 1. WIND-UP 1 (0.18..0.38): across to the left, flat facing him, edge up; still 0.33..0.38.
  if (t < CUT1) {
    setPlane(f, f.G, BAT_TILT);
    solvePivot(f.G, MONO_ALONG, TUNE.batR, TUNE.batTh);
    arcKey(TUNE.wind1Th, TUNE.batR, _k);
    const u = inOut(seg(t, SHOW, WIND1));
    _k.a = TUNE.entry.a + (_k.a - TUNE.entry.a) * u;
    _k.b = TUNE.entry.b + (_k.b - TUNE.entry.b) * u;
    _k.th = TUNE.entry.th + (_k.th - TUNE.entry.th) * u;
    const drop = TUNE.entry.drop * (1 - outQuad(seg(t, SHOW, WIND1)));
    return placeFlat(out, _k, drop - MONO_EDGE);
  }

  // 2. THE BAT (0.38..0.45): flat-side backhand left to right on exact pivot arc through `gun` at 0.42.
  if (t <= END1) {
    setPlane(f, f.G, BAT_TILT);
    solvePivot(f.G, MONO_ALONG, TUNE.batR, TUNE.batTh);
    const th = through3(t, CUT1, BAT, END1, TUNE.wind1Th, TUNE.batTh, TUNE.end1Th);
    return placeFlat(out, arcKey(th, TUNE.batR, _k), -MONO_EDGE);
  }

  // 3. FOLLOW-THROUGH, QUARTER TURN & WIND-UP 2 (0.45..0.60): keep the 16 ms straddle frame flat, then lift & turn; still 0.55..0.60.
  if (t < CUT2) {
    const u = inOut(seg(t, END1 + 0.018, WIND2));
    setPlane(f, f.G, BAT_TILT);
    solvePivot(f.G, MONO_ALONG, TUNE.batR, TUNE.batTh);
    placeFlat(_pa, arcKey(TUNE.end1Th, TUNE.batR, _k), -MONO_EDGE);
    if (u <= 0) {
      out.guard.copy(_pa.guard);
      out.dir.copy(_pa.dir);
      out.edge.copy(_pa.edge);
      return out;
    }
    setPlane(f, f.T, 0);
    solvePivot(f.T, TIP_ALONG, TUNE.throatR, TUNE.throatTh);
    placeEdge(_pb, arcKey(TUNE.wind2Th, TUNE.throatR, _k));
    out.guard.lerpVectors(_pa.guard, _pb.guard, u);
    guardFrame(_pa.dir, _pa.edge, _qa);
    guardFrame(_pb.dir, _pb.edge, _qb);
    _qa.slerp(_qb, u);
    out.dir.set(0, 0, -1).applyQuaternion(_qa);
    out.edge.set(0, -1, 0).applyQuaternion(_qa);
    return out;
  }

  // 4. THE THROAT CUT (0.60..0.67): fast level forehand right to left on exact pivot arc; tip exact on `throat` at 0.63.
  setPlane(f, f.T, 0);
  solvePivot(f.T, TIP_ALONG, TUNE.throatR, TUNE.throatTh);
  const tc = Math.min(t, END2);
  const th = cut2Smooth(tc, CUT2, THROAT, END2, TUNE.wind2Th, TUNE.throatTh, TUNE.end2Th, TUNE.throatRate);
  return placeEdge(out, arcKey(th, TUNE.throatR, _k));
}

// ---------------------------------------------------------------------------------------------
// The hooks
// ---------------------------------------------------------------------------------------------

const _f = disarmFrame();
const _pose = bladePose();
const _stopPose = bladePose();
let stopped = false;

function begin(api: SceneApi): void {
  frameRead = false;
  gunFrozen = false;
  throatFrozen = false;
  stopped = false;
  api.katana.clip(null);
  api.katana.trail(false);
}

function frame(api: SceneApi, t: number): void {
  if (t < SHOW) return;
  readWorldFrame(api, t);
  if (!frameRead) return;
  // 6. THE SHAKE has the blade from `SHAKE_AT`.
  if (stopped && shakeFrame(api, t, SHAKE_AT, _stopPose, HOLD)) return;
  viewFrame(api, _f);
  if (!stopped) {
    disarmPose(_pose, Math.min(t, END2), _f);
    if (t >= END2) {
      _stopPose.guard.copy(_pose.guard);
      _stopPose.dir.copy(_pose.dir);
      _stopPose.edge.copy(_pose.edge);
      stopped = true;
    }
    api.katana.pose(_pose.guard, _pose.dir, _pose.edge, 'one', TURN);
    return;
  }
  // 5. THE WATCH (0.67..1.08): blade stopped dead on the left in view space (zero roll, zero drift).
  api.katana.pose(_stopPose.guard, _stopPose.dir, _stopPose.edge, 'one', TURN);
}

const SPARK_STEEL = 0xfff2cc;
const SPARK_ENERGY = 0x8fe6ff;
const CALL = {
  bat: 'disarm:bat',
  trailOn: 'disarm:trailOn',
  throat: 'disarm:throat',
  trailOff: 'disarm:trailOff',
} as const;
/** Every sound this file's call cues can play, for the contract test (each a catalog id). */
export const CALL_SOUNDS: readonly string[] = ['katana_deflect_block', 'katana_flesh_hit', 'katana_throat', 'katana_energy_sear'];
/** Rifle throw direction (his body axes: right of screen, slightly up, slightly behind him). */
export const GUN_DIR: V3 = [1, 0.3, -0.2];
export const GUN_SPEED = 6;
/** Throat spray direction (his body axes: left of screen, slightly up, toward player). */
export const SPRAY_DIR: V3 = [-0.8, 0.2, 0.4];
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();

function cue(api: SceneApi, name: string): void {
  if (shakeCue(api, name)) return;
  const { ctx, energy } = api;
  switch (name) {
    case CALL.bat:
      api.point('gun', _c);
      api.bodyDir([1, 0.3, 0], _d).normalize();
      api.dropGun(GUN_DIR, GUN_SPEED);
      if (energy) {
        ctx.fx.sparks(_c, _d, 22, SPARK_ENERGY);
        ctx.fx.embers(_c, 6, 0.18);
        ctx.render.lights?.flash(_c, SPARK_ENERGY, 3, 2.5, 0.14);
      } else {
        ctx.fx.sparks(_c, _d, 10, SPARK_STEEL);
      }
      // The flat of the blade on the rifle: steel on steel, the katana's block clang (its armour hit carries a body's thump).
      ctx.audio.play('katana_deflect_block', { position: _c });
      break;
    case CALL.trailOn:
      api.katana.trail(true);
      break;
    case CALL.throat:
      api.point('throat', _c);
      api.bodyDir(SPRAY_DIR, _d).normalize();
      // `throatSpray` honours `energy` automatically: 3 blood beats + arterial rope on steel;
      // 3 spark/ember beats + burn mark (zero blood) on energy blade.
      api.throatSpray(SPRAY_DIR);
      if (energy) {
        ctx.audio.play('katana_energy_sear', { position: _c });
      } else {
        ctx.gore.wound(api.char, {
          amount: 0, type: 'slash', point: _c.clone(), dir: _d.clone().negate(),
          force: 0, source: 'execute_katanaDisarm', region: 'chest', bone: HB.neck,
        }, 1.0);
        ctx.gore.clutchWound?.(api.char, HB.neck, HB.handL, HB.foreArmL);
        ctx.fx.lensBlood(0.25);
        api.katana.blood(1);
        // The tip opens his throat (he dies of it at KILL): the katana in flesh, then the spray and the choke.
        ctx.audio.play('katana_flesh_hit', { position: _c });
        ctx.audio.play('katana_throat', { position: _c });
      }
      break;
    case CALL.trailOff:
      api.katana.trail(false);
      break;
  }
}

function killed(api: SceneApi): void {
  api.katana.blood(1);
}

function end(api: SceneApi): void {
  api.katana.clip(null);
  api.katana.trail(false);
  frameRead = false;
  gunFrozen = false;
  throatFrozen = false;
  stopped = false;
}

// ---------------------------------------------------------------------------------------------
// The scene
// ---------------------------------------------------------------------------------------------

/** Victim hand postures (`flare: 0` on every key: never scarecrow arms). */
const HANDS_HALF = { hands: 1, x: 0.1, y: 0.34, z: 0.04, flare: 0 } as const;
const HANDS_THROAT = { hands: 1, x: -0.24, y: 0.08, z: 0.22, flare: 0 } as const;

/** Left hand open, low on the left for the one-handed cuts; palm faces right/down, fingers forward-up. */
const LEFT_OPEN = { palm: [0.65, -0.35, -0.65], fingers: [0.25, 0.72, -0.64] } as const;
const WAIT_L = { palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3] } as const;
const WAIT_R = { palm: [-0.3, 0.2, -0.9], fingers: [-0.2, 0.9, -0.3] } as const;

const right: readonly HandKey[] = [
  { t: 0, at: { view: OUT_R }, ...WAIT_R, pose: HANDS.hilt },
  shakeRightOut(SHAKE_AT),
];
const left: readonly HandKey[] = [
  { t: 0, at: { view: OUT_L }, ...WAIT_L, pose: HANDS.open },
  { t: 0.22, at: { view: [-0.28, -0.26, -0.34] }, ...LEFT_OPEN, pose: HANDS.open, ease: 'inOut' },
  { t: SHAKE_AT, at: { view: [-0.28, -0.26, -0.34] }, ...LEFT_OPEN, pose: HANDS.open },
  { t: SHAKE_AT + 0.18, at: { view: OUT_L }, ...WAIT_L, pose: HANDS.open, ease: 'inOut' },
];

const cues: readonly Cue[] = [
  { t: 0.05, say: 'victim' },
  { t: 0.22, sound: 'gear_rustle' },
  // Each swing peaks on its hit: the bat on the rifle at BAT, the tip through his throat at THROAT.
  ...swingCues(BAT, 'katana_swing_light'),
  { t: BAT, shake: 0.25 },
  { t: BAT, kick: [0, -0.03] },
  { t: BAT, call: CALL.bat },
  { t: 0.44, sound: 'vox_pain', volume: 0.6 },
  ...swingCues(THROAT, 'katana_swing_light'),
  { t: CUT2, call: CALL.trailOn },
  { t: THROAT, shake: 0.15 },
  { t: THROAT, kick: [0, 0.03] },
  { t: THROAT, call: CALL.throat },
  { t: 0.66, sound: 'vox_choke' },
  { t: TRAIL_OFF, call: CALL.trailOff },
  { t: 0.85, sound: 'vox_choke', pitch: 0.85 },
  ...shakeCues(SHAKE_AT),
];

const scene: ExecScene = {
  id: 'katanaDisarm',
  bodies: ['stand'],
  weapons: ['sword'],
  blade: true,
  keepsGun: true,
  allowed: f => f.armed === true,
  weight: f => (f.state === 'panic' ? 3 : 1),
  length: LENGTH,
  fov: 78,
  killAt: KILL,
  drawAt: DRAW,
  framing: {
    stand: { dist: 1.35, aim: 'collar', drop: 0 },
  },
  camera: [
    { t: 0.2, drop: 0, yaw: 0, pitch: 0 },
    { t: WIND1, yaw: 0.04, ease: 'inOut' },
    { t: END1, yaw: 0.04 },
    { t: WIND2, yaw: -0.04, ease: 'inOut' },
    { t: END2, yaw: -0.04 },
    { t: 0.78, yaw: 0.02, ease: 'inOut' },
    { t: KILL, yaw: 0.02 },
    { t: SHAKE_AT + 0.35, drop: 0, yaw: 0, pitch: 0, ease: 'inOut' },
  ],
  left,
  right,
  props: [{ t: SHOW, prop: 'katana', hand: 'R', show: true, socket: 'gripR' }, shakeHide(SHAKE_AT)],
  victim: [
    // Panicked, still holding his rifle with the muzzle hanging, shaking.
    { t: 0.06, shape: { hands: 0, droop: 0.5, bend: -0.05, head: -0.1, tremble: 2.0, flare: 0 }, rate: 14, pull: 0 },
    { t: BAT - 0.01, shape: { hands: 0, droop: 0.5, bend: -0.05, head: -0.1, tremble: 2.0, flare: 0 }, rate: 14, pull: 0 },
    // Rifle batted away: arms come up empty, twisted right, head back, half step back.
    { t: BAT, shape: { ...HANDS_HALF, roll: -0.12, head: -0.25, bend: -0.06, tremble: 1.0 }, rate: 30, pull: -0.03 },
    // Stumbling back, throat wide open.
    { t: 0.52, shape: { ...HANDS_HALF, roll: -0.1, head: -0.35, bend: -0.06, tremble: 1.0 }, rate: 16, pull: -0.04 },
    { t: THROAT + 0.01, shape: { ...HANDS_HALF, roll: -0.1, head: -0.35, bend: -0.06, tremble: 1.0 }, rate: 16, pull: -0.04 },
    // Throat cut: NOT dead yet — both hands fly inward to clutch his neck, trembling hard.
    { t: THROAT + 0.015, shape: { ...HANDS_THROAT, roll: 0, head: 0.12, bend: 0.16, tremble: 2.5 }, rate: 26, pull: -0.06 },
    // Dying on his feet: knees going (`drop: 0.18`), still for the last 0.10 s before `KILL` (1.05).
    { t: 0.94, shape: { ...HANDS_THROAT, drop: 0.18, roll: 0, head: 0.14, bend: 0.24, tremble: 1.5 }, rate: 10, pull: -0.06 },
  ],
  cues,
  kill: {
    type: 'slash', region: 'chest', at: 'collar', dir: [0, -0.3, -1], force: 8, over: 100,
    fling: { speed: 0.8, dir: [0, 0, -1], up: 0 },
  },
  // The point on his throat at 0.63, for `metrics().muzzleGap` (9.4: within 2 cm).
  contact: { t: THROAT, at: 'throat', prop: 'katana', socket: 'tip' },
  cuts: [
    { from: CUT1, to: END1, flat: true, tip: 0.8, noStop: true },
    { from: CUT2, to: END2, tip: 0.9 },
  ],
  turns: [TURN_WINDOW, shakeTurn(SHAKE_AT)],
  hooks: { begin, frame, cue, killed, end },
};

export default scene;
