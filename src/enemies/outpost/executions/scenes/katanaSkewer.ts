/**
 * Execution `katanaSkewer`, skewer and lift (docs/proposals/katana-executions.md section 7.4).
 *
 * Run him through the belly, dip under him, lift him 0.28 m off his feet on the blade, hold him aloft for a beat, coil
 * left, then rip the blade sideways out through his left flank (screen right) so he drops in one piece with his belly torn
 * open. Ends with the shared blood shake (scenes/katanaShake.ts). 1.95 s, for `stand`, katana only.
 *
 * The blade lies flat for the whole scene until the blood shake (edge to screen right / his left) and never rolls.
 * Four parts in the order they play:
 *
 *   1. WIND-UP & THRUST  (0.18 to 0.42)  pull back to the right hip, hold, drive straight along the blade into `belly`
 *   2. DIP, LIFT & HOLD  (0.42 to 0.92)  sink under him, lift him 0.28 m off his feet through `belly`, sag and hold
 *   3. COIL & SLASH OUT  (0.92 to 1.30)  shift left, rip sideways out through `flankL` in one plane, stop dead
 *   4. THE SHAKE         (1.30 to 1.95)  katanaShake.ts, given the stop's pose
 */
import * as THREE from 'three';
import { inOut, inQuad, outQuad, seg } from '../../../../weapons/viewmodels/curves';
import { bladePose, type BladePose } from '../../../../weapons/viewmodels/katanaKit';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import {
  victimPoint, type Cue, type ExecScene, type HandKey, type KatanaTurn, type SceneApi, type V3,
} from '../scene';
import {
  OUT_L, OUT_R, shakeCue, shakeCues, shakeDrawAt, shakeFrame, shakeHide, shakeLeft, shakeLength, shakeRightOut, shakeTurn,
  type ShakeHold,
} from './katanaShake';

// ---------------------------------------------------------------------------------------------
// Times (seconds from the tap)
// ---------------------------------------------------------------------------------------------

/** The katana is shown low and forward, before pulling back into the right-hip wind-up. */
export const SHOW = 0.18;
/** Top of the wind-up: pulled back to the right hip, point 10 cm short of his belly. Still until `THRUST`. */
export const WIND = 0.285;
/** The thrust begins. */
export const THRUST = 0.34;
/** Point enters his belly skin: blood/sparks, fold, push-back, blade clip starts. */
export const IN = 0.38;
/** Thrust ends, deep through his belly. */
export const THRUST_END = 0.42;
/** Dip under him ends; heavy lift begins. */
export const LIFT_START = 0.52;
/** Heavy lift ends: he is 0.28 m off his feet on the blade. */
export const LIFT_END = 0.78;
/** Held aloft ends; coil left begins. */
export const COIL_START = 0.92;
/** Coil ends; sideways slash out begins. */
export const SLASH_START = 1.00;
/** Blade tears out through his left flank: tearOpen + kill (no slice, one piece). */
export const KILL = 1.04;
/** Blade clipping turns off unconditionally after clearing his flank. */
export const UNCLIP = 1.06;
/** Slash out ends: stopped dead out to the right. */
export const SLASH_END = 1.08;
/** Afterimage ribbon switches off. */
export const TRAIL_OFF = 1.12;
/** World-locked stop ends (matches core LOOK_HOLD = 0.15 after KILL); blade rides with look back to level. */
export const HELD = KILL + 0.15;
/** Blood shake starts (`S = 1.30`). */
export const SHAKE_AT = 1.30;
export const DRAW = shakeDrawAt(SHAKE_AT);
export const LENGTH = shakeLength(SHAKE_AT);

// ---------------------------------------------------------------------------------------------
// Katana & body constants (verified in katanaSkewer.test.ts)
// ---------------------------------------------------------------------------------------------

/** Cutting part (`mono`) and point (`tip`) distances from the guard along the blade (metres). */
export const MONO_ALONG = 0.668;
export const TIP_ALONG = 0.8687;
/** Point gap in front of his belly skin at the wind-up (metres). */
export const WIND_GAP = 0.10;
/** Stand framing distance, metres feet-to-feet (inside FRAMING_RANGE_BLADE [0.5, 1.5]). */
export const STAND_DIST = 1.24;
/** Victim lift height on the blade (metres). */
export const LIFT_HEIGHT = 0.28;
/** Victim push-back on thrust (metres, negative pull). */
export const THRUST_PULL = -0.08;

/**
 * Locked grip turns for the flat blade (edge to screen right).
 * Both right and left turned (`gripRturn`, `gripLturn`) keep both wrists straight across thrust, lift, hold, and slash-out.
 */
export const TURN: KatanaTurn = { R: true, L: true };
export const HOLD: ShakeHold = { R: true, L: true };
const TURN_RIGHT: KatanaTurn = { R: true };

/** Left hand joins the hilt before the wind-up settles. */
export const LEFT_FROM = 0.18;
export const LEFT_ON = 0.25;

// ---------------------------------------------------------------------------------------------
// Live victim frame (world -> view space, frozen at KILL)
// ---------------------------------------------------------------------------------------------

export interface SkewerFrame {
  /** His live `belly` point in view space (front skin of his belly). */
  readonly B: THREE.Vector3;
  /** His spine centre at belly height in view space (for elliptical-cylinder skin clipping). */
  readonly S: THREE.Vector3;
  /** His body axes in view space: front (`F`), his left / screen right (`L`), up (`U`). */
  readonly F: THREE.Vector3;
  readonly L: THREE.Vector3;
  readonly U: THREE.Vector3;
  /** Height scale (`char.rig.height / 1.85`). */
  scale: number;
}
export function skewerFrame(): SkewerFrame {
  return {
    B: new THREE.Vector3(), S: new THREE.Vector3(),
    F: new THREE.Vector3(), L: new THREE.Vector3(), U: new THREE.Vector3(),
    scale: 1,
  };
}

const _Bw = new THREE.Vector3();
const _Sw = new THREE.Vector3();
const _Fw = new THREE.Vector3();
const _Lw = new THREE.Vector3();
const _Uw = new THREE.Vector3(0, 1, 0);
const _tmp = new THREE.Vector3();
let frameRead = false;
let bodyScale = 1;

const FRONT_DIR: V3 = [0, 0, 1];
const LEFT_DIR: V3 = [1, 0, 0];
/** Offset from `belly` back to the spine centre (belly is +0.13 m forward of HB.spine at scale 1). */
const SPINE_BACK: V3 = [0, 0, -0.13];

function readBody(api: SceneApi): void {
  bodyScale = api.char.rig.height / 1.85;
  victimPoint(api.char, 'belly', undefined, _Bw);
  victimPoint(api.char, 'belly', [SPINE_BACK[0], SPINE_BACK[1], SPINE_BACK[2] * bodyScale], _Sw);
  api.bodyDir(FRONT_DIR, _Fw).normalize();
  api.bodyDir(LEFT_DIR, _Lw).normalize();
  frameRead = true;
}

function dirToView(api: SceneApi, d: THREE.Vector3, origin: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  return api.toView(_tmp.copy(_Bw).add(d), out).sub(origin).normalize();
}

function viewFrame(api: SceneApi, f: SkewerFrame): SkewerFrame {
  api.toView(_Bw, f.B);
  api.toView(_Sw, f.S);
  dirToView(api, _Fw, f.B, f.F);
  dirToView(api, _Lw, f.B, f.L);
  dirToView(api, _Uw, f.B, f.U);
  f.scale = bodyScale;
  return f;
}

// ---------------------------------------------------------------------------------------------
// Blade pose computation (zero-roll by construction)
// ---------------------------------------------------------------------------------------------

const rad = (d: number): number => (d * Math.PI) / 180;

/**
 * View-space guard & thrust parameters.
 * - Wind-up guard is pulled back to the right hip; distance from `guard` to `B` equals `TIP_ALONG + WIND_GAP`.
 * - Thrust drives `thrustTravel` straight along the blade's own line into `B`; exponent `THRUST_EXP` makes `tip === B` at `IN` (0.38).
 * - Dip/lift/hold keep the guard in the right-hip thrust plane (near-zero roll, wrists <= 25 deg held) while aiming through `B`.
 * - Coil & slash-out sweep in one plane (`_slashDir0`, `_slashEdge0`), moving >= 0.36 m sideways and <= 0.08 m toward the player.
 */
export const PARAMS = {
  /** Guard lateral & vertical offset from belly at wind-up (in view space). */
  windX: 0.24,
  windY: 0.04,
  /** Distance the guard drives forward along the thrust line during 0.34..0.42 (metres). */
  thrustTravel: 0.40,
  /** Guard drop and lateral shift during the 0.42..0.52 dip (metres). */
  dipDrop: 0.06,
  dipLeft: 0.0,
  /** Guard rise and slight pull-back during the 0.52..0.78 heavy lift (metres): keeps hands low so belly & blade stay clear. */
  liftRise: 0.17,
  liftBack: 0.05,
  /** Small sag under his weight at 0.78..0.82 (metres). */
  sagDrop: 0.02,
  /** Left shift during the 0.92..1.00 coil (metres). */
  coilLeft: 0.06,
  /** Sideways rip right during 1.00..1.08 slash-out in view space (plus camera yaw right -> ~0.39 m world sideways). */
  slashRight: 0.28,
  slashDrop: 0.0,
  /** Forward/back adjustment during slash-out (positive = toward player, stays <= 0.06 m). */
  slashBack: 0.04,
  /** Blade sweep angle in the slash plane (radians): from coil angle to final angle out to the right. */
  slashSweep: rad(46),
} as const;

/** Ease-in exponent so `u(0.5) = WIND_GAP / thrustTravel`: tip meets his belly skin at exactly t = IN (0.38). */
export const THRUST_EXP = Math.log(WIND_GAP / PARAMS.thrustTravel) / Math.log(0.5);

/** Fixed reference vectors captured at phase boundaries so transitions are seamless and roll-free. */
const _thrustDir = new THREE.Vector3();
const _thrustEdge = new THREE.Vector3();
const _windGuard = new THREE.Vector3();
const _thrustEndGuard = new THREE.Vector3();
const _slashOrigin = new THREE.Vector3();
const _slashDir0 = new THREE.Vector3();
const _slashEdge0 = new THREE.Vector3();
const _slashNormal = new THREE.Vector3();
const _slashGuard0 = new THREE.Vector3();
const _snapOrigin = new THREE.Vector3();
const _snapDir0 = new THREE.Vector3();
const _snapEdge0 = new THREE.Vector3();
const _snapNormal = new THREE.Vector3();
const _stopPose = bladePose();
const _stopEye = bladePose();

let slashSnapped = false;
let stopped = false;

/** Computes the wind-up thrust line in view space from the live belly `f.B`: flat, edge strictly to screen right. */
function computeThrustLine(f: SkewerFrame, guardWind: THREE.Vector3, dir: THREE.Vector3, edge: THREE.Vector3): void {
  const reach = TIP_ALONG + WIND_GAP;
  const dx = -PARAMS.windX;
  const dy = PARAMS.windY;
  const dz = -Math.sqrt(Math.max(0.04, reach * reach - dx * dx - dy * dy));
  dir.set(dx, dy, dz).normalize();
  guardWind.copy(f.B).addScaledVector(dir, -reach);
  // Edge faces right of the screen (`+X`), orthogonalized against `dir` (blade lies flat, 7.4 deg natural wrist cant).
  edge.set(1, 0.13, 0).addScaledVector(dir, -(dir.x + 0.13 * dir.y)).normalize();
}

/**
 * Pure blade pose from `SHOW` to `SLASH_END` (view space), driven from the live victim frame `f`.
 * Pass `snap` (captured at `SLASH_START` by `hooks.frame`) so the slash-out does not drift left in view space as the
 * camera pans right with the cut.
 */
export interface SlashSnap {
  readonly origin: THREE.Vector3;
  readonly dir0: THREE.Vector3;
  readonly edge0: THREE.Vector3;
  readonly normal: THREE.Vector3;
  a0: number;
}

export function skewerPose(out: BladePose, t: number, f: SkewerFrame, snap?: SlashSnap): BladePose {
  computeThrustLine(f, _windGuard, _thrustDir, _thrustEdge);

  if (t <= THRUST_END) {
    // 1. Entry -> Wind-up (0.18..0.285): pull back >= 0.36 m into the right hip; hold still 0.285..0.34.
    if (t < THRUST) {
      const u = t <= WIND ? outQuad(seg(t, SHOW, WIND)) : 1;
      out.dir.copy(_thrustDir);
      out.edge.copy(_thrustEdge);
      out.guard.copy(_windGuard)
        .addScaledVector(_thrustDir, 0.40 * (1 - u))
        .addScaledVector(_thrustEdge, 0.06 * (1 - u))
        .addScaledVector(f.U, -0.04 * (1 - u));
      return out;
    }
    // 2. Thrust (0.34..0.42): straight along `_thrustDir` into his belly, ease `in`; tip reaches `f.B` at exactly 0.38.
    const u = seg(t, THRUST, THRUST_END) ** THRUST_EXP;
    out.dir.copy(_thrustDir);
    out.edge.copy(_thrustEdge);
    out.guard.copy(_windGuard).addScaledVector(_thrustDir, PARAMS.thrustTravel * u);
    return out;
  }

  _thrustEndGuard.copy(_windGuard).addScaledVector(_thrustDir, PARAMS.thrustTravel);

  if (t <= COIL_START) {
    // 3. Dip (0.42..0.52), Heavy Lift (0.52..0.78), Held Aloft with sag (0.78..0.92).
    // Guard moves cleanly in front of the player while blade ALWAYS points straight through his live `belly` (`f.B`).
    out.guard.copy(_thrustEndGuard);
    if (t < LIFT_START) {
      const u = inOut(seg(t, THRUST_END, LIFT_START));
      out.guard.x -= PARAMS.dipLeft * u;
      out.guard.y -= PARAMS.dipDrop * u;
    } else if (t < LIFT_END) {
      const u = inOut(seg(t, LIFT_START, LIFT_END));
      out.guard.x -= PARAMS.dipLeft;
      out.guard.y += -PARAMS.dipDrop + PARAMS.liftRise * u;
      out.guard.z += PARAMS.liftBack * u;
    } else {
      const sag = inOut(seg(t, LIFT_END, LIFT_END + 0.05));
      out.guard.x -= PARAMS.dipLeft;
      out.guard.y += -PARAMS.dipDrop + PARAMS.liftRise - PARAMS.sagDrop * sag;
      out.guard.z += PARAMS.liftBack;
    }
    out.dir.subVectors(f.B, out.guard).normalize();
    out.edge.copy(_thrustEdge).addScaledVector(out.dir, -_thrustEdge.dot(out.dir)).normalize();
    return out;
  }

  // Reference pose at t = COIL_START (0.92) in current view space.
  _slashGuard0.copy(_thrustEndGuard);
  _slashGuard0.x -= PARAMS.dipLeft;
  _slashGuard0.y += -PARAMS.dipDrop + PARAMS.liftRise - PARAMS.sagDrop;
  _slashGuard0.z += PARAMS.liftBack;
  _slashDir0.subVectors(f.B, _slashGuard0).normalize();
  _slashEdge0.copy(_thrustEdge).addScaledVector(_slashDir0, -_thrustEdge.dot(_slashDir0)).normalize();
  _slashNormal.crossVectors(_slashEdge0, _slashDir0).normalize();

  if (t < SLASH_START) {
    // 4. Coil (0.92..1.00): guard shifts left (`-edge`), blade pivots slightly while STILL passing through `f.B`.
    const u = inOut(seg(t, COIL_START, SLASH_START));
    out.guard.copy(_slashGuard0).addScaledVector(_slashEdge0, -PARAMS.coilLeft * u);
    _tmp.subVectors(f.B, out.guard);
    const coilAngle = Math.atan2(_tmp.dot(_slashEdge0), _tmp.dot(_slashDir0));
    const ca = Math.cos(coilAngle), sa = Math.sin(coilAngle);
    out.dir.copy(_slashDir0).multiplyScalar(ca).addScaledVector(_slashEdge0, sa).normalize();
    out.edge.copy(_slashEdge0).multiplyScalar(ca).addScaledVector(_slashDir0, -sa).normalize();
    return out;
  }

  // 5. Slash out (1.00..1.08): rip sideways to screen right through his left flank in ONE plane, edge leading.
  const u = inQuad(seg(t, SLASH_START, SLASH_END));
  const origin = snap ? snap.origin : _slashOrigin.copy(_slashGuard0).addScaledVector(_slashEdge0, -PARAMS.coilLeft);
  const d0 = snap ? snap.dir0 : _slashDir0;
  const e0 = snap ? snap.edge0 : _slashEdge0;
  const n0 = snap ? snap.normal : _slashNormal;
  let a0: number;
  if (snap) {
    a0 = snap.a0;
  } else {
    _tmp.subVectors(f.B, origin);
    a0 = Math.atan2(_tmp.dot(e0), _tmp.dot(d0));
  }
  const a = a0 + PARAMS.slashSweep * u;
  const ca = Math.cos(a), sa = Math.sin(a);
  out.dir.copy(d0).multiplyScalar(ca).addScaledVector(e0, sa).normalize();
  out.edge.copy(e0).multiplyScalar(ca).addScaledVector(d0, -sa).normalize();
  out.guard.copy(origin)
    .addScaledVector(e0, PARAMS.slashRight * u)
    .addScaledVector(d0, -PARAMS.slashBack * u)
    .addScaledVector(n0, -PARAMS.slashDrop * u);
  return out;
}

// ---------------------------------------------------------------------------------------------
// Elliptical-cylinder skin clipping (0.38..1.06): never draw blade in front of his belly
// ---------------------------------------------------------------------------------------------

/** Half-width (left/right) and half-depth (front/back) of his belly ellipsoid at scale 1, metres. */
const WAIST_RX = 0.16;
const WAIST_RZ = 0.13;

/**
 * Metres of blade from the guard to his belly/flank skin along `pose.dir`, or null when the blade clears his torso.
 * Intersects the blade ray `guard + s * dir` with the horizontal elliptical cylinder around his spine (`f.S`).
 */
export function clipAt(pose: BladePose, f: SkewerFrame): number | null {
  const rx = WAIST_RX * f.scale;
  const rz = WAIST_RZ * f.scale;
  // Ray origin and direction in his spine's (L, F) horizontal coordinates.
  _tmp.subVectors(pose.guard, f.S);
  const ox = _tmp.dot(f.L) / rx;
  const oz = _tmp.dot(f.F) / rz;
  const dx = pose.dir.dot(f.L) / rx;
  const dz = pose.dir.dot(f.F) / rz;
  const A = dx * dx + dz * dz;
  if (A < 1e-9) return null;
  const B = 2 * (ox * dx + oz * dz);
  const C = ox * ox + oz * oz - 1;
  const disc = B * B - 4 * A * C;
  if (disc < 0) return null;
  const sqrtD = Math.sqrt(disc);
  const sEnter = (-B - sqrtD) / (2 * A);
  const sExit = (-B + sqrtD) / (2 * A);
  if (sExit <= 0) return null;
  const s = sEnter > 0 ? sEnter : 0.01;
  return s < TIP_ALONG ? s : null;
}

// ---------------------------------------------------------------------------------------------
// Hooks
// ---------------------------------------------------------------------------------------------

const _f = skewerFrame();
const _pose = bladePose();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _tearA = new THREE.Vector3();
const _tearB = new THREE.Vector3();

const _slashSnap: SlashSnap = {
  origin: _snapOrigin, dir0: _snapDir0, edge0: _snapEdge0, normal: _snapNormal, a0: 0,
};

function captureSlashSnap(f: SkewerFrame): void {
  computeThrustLine(f, _windGuard, _thrustDir, _thrustEdge);
  _thrustEndGuard.copy(_windGuard).addScaledVector(_thrustDir, PARAMS.thrustTravel);
  _slashGuard0.copy(_thrustEndGuard);
  _slashGuard0.x -= PARAMS.dipLeft;
  _slashGuard0.y += -PARAMS.dipDrop + PARAMS.liftRise - PARAMS.sagDrop;
  _slashGuard0.z += PARAMS.liftBack;
  _snapDir0.subVectors(f.B, _slashGuard0).normalize();
  _snapEdge0.copy(_thrustEdge).addScaledVector(_snapDir0, -_thrustEdge.dot(_snapDir0)).normalize();
  _snapNormal.crossVectors(_snapEdge0, _snapDir0).normalize();
  _snapOrigin.copy(_slashGuard0).addScaledVector(_snapEdge0, -PARAMS.coilLeft);
  _tmp.subVectors(f.B, _snapOrigin);
  _slashSnap.a0 = Math.atan2(_tmp.dot(_snapEdge0), _tmp.dot(_snapDir0));
  slashSnapped = true;
}

function setAirborne(api: SceneApi, on: boolean): void {
  (api.enemy as { airborne?: boolean }).airborne = on;
}

function begin(api: SceneApi): void {
  frameRead = false;
  slashSnapped = false;
  stopped = false;
  setAirborne(api, false);
  api.katana.clip(null);
  api.katana.trail(false);
}

function frame(api: SceneApi, t: number): void {
  if (t < SHOW) return;
  if (api.enemy.alive) {
    // Unplant his feet once the heavy lift starts so they dangle and kick visibly off the floor (0.28 m+ lift).
    setAirborne(api, t >= LIFT_START);
    readBody(api);
  }
  if (!frameRead) return;
  // 4. THE SHAKE has the blade from `SHAKE_AT`.
  if (stopped && shakeFrame(api, t, SHAKE_AT, _stopPose, HOLD)) return;
  viewFrame(api, _f);
  if (!stopped) {
    if (t >= SLASH_START && !slashSnapped) captureSlashSnap(_f);
    skewerPose(_pose, Math.min(t, SLASH_END), _f, slashSnapped ? _slashSnap : undefined);
    if (t >= SLASH_END) {
      const view = api.ctx?.render?.viewCamera;
      if (view) {
        view.updateMatrixWorld();
        _stopEye.guard.copy(_pose.guard).applyMatrix4(view.matrixWorldInverse);
        _stopEye.dir.copy(_pose.dir).transformDirection(view.matrixWorldInverse).normalize();
        _stopEye.edge.copy(_pose.edge).transformDirection(view.matrixWorldInverse).normalize();
      } else {
        _stopEye.guard.copy(_pose.guard);
        _stopEye.dir.copy(_pose.dir);
        _stopEye.edge.copy(_pose.edge);
      }
      _stopPose.guard.copy(_pose.guard);
      _stopPose.dir.copy(_pose.dir);
      _stopPose.edge.copy(_pose.edge);
      stopped = true;
    }
    // Clip blade at his skin from entry (0.38) until it clears his flank (<= 1.06).
    api.katana.clip(t >= IN && t < UNCLIP ? clipAt(_pose, _f) : null);
    if (t < LEFT_ON) api.katana.pose(_pose.guard, _pose.dir, _pose.edge, 'one', TURN_RIGHT);
    else api.katana.pose(_pose.guard, _pose.dir, _pose.edge, 'two', TURN);
    return;
  }
  // Dead stop held in eye (`viewCamera`) space so kill-impact camera shake never moves the blade in the player's frame.
  const view = api.ctx?.render?.viewCamera;
  if (view) {
    view.updateMatrixWorld();
    _stopPose.guard.copy(_stopEye.guard).applyMatrix4(view.matrixWorld);
    _stopPose.dir.copy(_stopEye.dir).transformDirection(view.matrixWorld).normalize();
    _stopPose.edge.copy(_stopEye.edge).transformDirection(view.matrixWorld).normalize();
  }
  api.katana.clip(null);
  api.katana.pose(_stopPose.guard, _stopPose.dir, _stopPose.edge, 'two', TURN);
}

/** Energy blade spark colour. */
const SPARK = 0x8fe6ff;
const CALL = {
  impale: 'skewer:impale',
  slosh: 'skewer:slosh',
  drip: 'skewer:drip',
  liftBlood: 'skewer:liftBlood',
  trailOn: 'skewer:trailOn',
  tear: 'skewer:tear',
  trailOff: 'skewer:trailOff',
  splat: 'skewer:splat',
} as const;

export const CALL_SOUNDS: readonly string[] = [
  'exec_knife_stab', 'sword_flesh', 'flesh_slosh', 'flesh_tear', 'gib_squelch', 'blood_spill', 'organ_splat', 'lance_plasma',
];

const BACK_SPRAY_DIR: V3 = [0, 0, -1];
const RUN_DOWN_DIR: V3 = [0, -1, 0.3];
const OUT_RIGHT_DIR: V3 = [1, 0.1, 0];
/** Belly-to-flank tear endpoints relative to `belly` and `flankL`, spanning ~0.30 m across his belly to left flank. */
export const TEAR_FROM_OFF: V3 = [-0.07, 0, -0.01];
export const TEAR_TO_OFF: V3 = [0.06, 0, -0.02];

function cue(api: SceneApi, name: string): void {
  if (shakeCue(api, name)) return;
  const { ctx, energy } = api;
  switch (name) {
    case CALL.impale:
      api.point('belly', _c);
      api.bodyDir(BACK_SPRAY_DIR, _d).normalize();
      if (energy) {
        ctx.fx.sparks(_c, _d, 16, SPARK);
        ctx.audio.play('lance_plasma', { position: _c, pitch: 1.25, volume: 0.45 });
      } else {
        ctx.gore.wound(api.char, {
          amount: 0, type: 'slash', point: _c.clone(), dir: _d.clone(), force: 0, source: 'execute_katanaSkewer', region: 'abdomen',
        }, 0.8);
        ctx.fx.bloodHit(_c, _d, 1.2);
        api.point('back', _tmp);
        ctx.fx.bloodSpray?.(_tmp, _d, 0.8);
        api.katana.blood(1);
        ctx.audio.play('exec_knife_stab', { position: _c });
        ctx.audio.play('sword_flesh', { position: _c });
      }
      break;
    case CALL.slosh:
      if (!energy) {
        api.point('belly', _c);
        ctx.audio.play('flesh_slosh', { position: _c });
      }
      break;
    case CALL.drip:
      if (!energy) {
        api.point('belly', _c);
        ctx.fx.bloodDrip?.(_c);
      }
      break;
    case CALL.liftBlood:
      api.point('belly', _c);
      api.bodyDir(RUN_DOWN_DIR, _d).normalize();
      if (energy) {
        ctx.fx.sparks(_c, _d, 12, SPARK);
        ctx.audio.play('lance_plasma', { position: _c, pitch: 1.1, volume: 0.3 });
      } else {
        ctx.fx.bloodHit(_c, _d, 0.8);
        ctx.audio.play('flesh_slosh', { position: _c });
      }
      break;
    case CALL.trailOn:
      api.katana.trail(true);
      break;
    case CALL.trailOff:
      api.katana.trail(false);
      break;
    case CALL.tear: {
      // Tear his belly open from navel to left flank (~0.30 m opening, guts out, one piece).
      const s = api.char.rig.height / 1.85;
      victimPoint(api.char, 'belly', [TEAR_FROM_OFF[0] * s, TEAR_FROM_OFF[1] * s, TEAR_FROM_OFF[2] * s], _tearA);
      victimPoint(api.char, 'flankL', [TEAR_TO_OFF[0] * s, TEAR_TO_OFF[1] * s, TEAR_TO_OFF[2] * s], _tearB);
      if (ctx.gore.tearOpen) {
        _d.subVectors(_tearB, _tearA).normalize();
        ctx.gore.tearOpen(api.char, _tearA.clone(), _tearB.clone(), {
          amount: 0, type: 'slash', point: _tearA.clone(), dir: _d.clone(), force: 20, source: 'execute_katanaSkewer',
          region: 'abdomen', vaporize: energy || undefined,
        });
      } else {
        api.tear('belly', 'flankL');
      }
      api.point('flankL', _c);
      api.bodyDir(OUT_RIGHT_DIR, _d).normalize();
      if (energy) {
        ctx.fx.sparks(_c, _d, 22, SPARK);
        ctx.audio.play('lance_plasma', { position: _c, pitch: 1.4, volume: 0.5 });
      } else {
        ctx.fx.bloodHit(_c, _d, 2.4);
        ctx.fx.bloodJet(_c, _d, 1.8);
        ctx.audio.play('flesh_tear', { position: _c });
        ctx.audio.play('gib_squelch', { position: _c });
        ctx.audio.play('blood_spill', { position: _c });
      }
      break;
    }
    case CALL.splat:
      if (!energy) {
        api.point('belly', _c);
        ctx.audio.play('organ_splat', { position: _c });
      }
      break;
  }
}

function killed(api: SceneApi): void {
  api.katana.blood(1);
}

function end(api: SceneApi): void {
  setAirborne(api, false);
  api.katana.clip(null);
  api.katana.trail(false);
  frameRead = false;
  slashSnapped = false;
  stopped = false;
}

// ---------------------------------------------------------------------------------------------
// The scene
// ---------------------------------------------------------------------------------------------

/** Fists up beside his head, elbows back and down (`flare` 0: never scarecrow arms). */
const HANDS_UP = { hands: 1, x: 0.14, y: 0.44, z: 0.06, flare: 0 } as const;
/** Both hands at his belly, elbows tucked (`flare` 0). */
const HANDS_BELLY = { hands: 1, x: 0.03, y: -0.28, z: 0.28, flare: 0 } as const;

const WAIT_L = { palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3] } as const;
const WAIT_R = { palm: [-0.3, 0.2, -0.9], fingers: [-0.2, 0.9, -0.3] } as const;

const right: readonly HandKey[] = [
  { t: 0, at: { view: OUT_R }, ...WAIT_R, pose: HANDS.hilt },
  shakeRightOut(SHAKE_AT),
];
const left: readonly HandKey[] = [
  { t: 0, at: { view: OUT_L }, ...WAIT_L, pose: HANDS.relaxed },
  { t: LEFT_FROM, at: { view: OUT_L }, ...WAIT_L, pose: HANDS.hilt },
  { t: LEFT_ON, at: { grip: 'katana', socket: TURN.L ? 'gripLturn' : 'gripL' }, ...WAIT_L, pose: HANDS.hilt, ease: 'inOut' },
  ...shakeLeft(SHAKE_AT, TURN.L),
];

const cues: readonly Cue[] = [
  { t: 0.05, say: 'victim' },
  { t: 0.22, sound: 'gear_rustle' },
  { t: THRUST, sound: 'katana_stab' },
  { t: IN, kick: [-0.03, 0] },
  { t: IN, shake: 0.20 },
  { t: IN, fov: [-3, 0.2] },
  { t: IN, call: CALL.impale },
  { t: 0.40, sound: 'vox_choke' },
  { t: 0.44, sound: 'gear_rustle' },
  { t: 0.44, call: CALL.drip },
  { t: 0.46, call: CALL.slosh },
  { t: 0.52, call: CALL.drip },
  { t: 0.60, shake: 0.12 },
  { t: 0.60, sound: 'vox_choke', pitch: 0.9 },
  { t: 0.60, call: CALL.liftBlood },
  { t: 0.60, call: CALL.drip },
  { t: 0.68, call: CALL.drip },
  { t: 0.76, call: CALL.drip },
  { t: 0.84, call: CALL.drip },
  { t: COIL_START, sound: 'gear_rustle' },
  { t: COIL_START, call: CALL.drip },
  { t: SLASH_START, sound: 'sword_swing', pitch: 0.75 },
  { t: SLASH_START, call: CALL.trailOn },
  { t: KILL, kick: [0, -0.05] },
  { t: KILL, shake: 0.45 },
  { t: KILL, fov: [4, 0.18] },
  { t: KILL, call: CALL.tear },
  { t: TRAIL_OFF, call: CALL.trailOff },
  { t: 1.22, call: CALL.splat },
  ...shakeCues(SHAKE_AT),
];

const scene: ExecScene = {
  id: 'katanaSkewer',
  bodies: ['stand'],
  weapons: ['sword'],
  blade: true,
  length: LENGTH,
  fov: 78,
  killAt: KILL,
  drawAt: DRAW,
  framing: {
    stand: { dist: STAND_DIST, aim: 'sternum', drop: 0 },
  },
  camera: [
    { t: 0.20, drop: 0, yaw: 0, pitch: 0 },
    { t: WIND, drop: 0.04, yaw: -0.04, pitch: 0, ease: 'inOut' },
    { t: THRUST, drop: 0.04, yaw: -0.04, pitch: 0 },
    { t: THRUST_END, drop: 0.04, yaw: 0, pitch: 0, ease: 'in' },
    { t: LIFT_START, drop: 0.08, yaw: 0, pitch: 0, ease: 'inOut' },
    { t: LIFT_END, drop: -0.04, yaw: 0, pitch: 0.12, ease: 'inOut' },
    { t: COIL_START, drop: -0.04, yaw: 0, pitch: 0.12 },
    { t: SLASH_START, drop: -0.04, yaw: 0.10, pitch: 0.12, ease: 'inOut' },
    { t: SLASH_END, drop: -0.04, yaw: -0.12, pitch: 0.12, ease: 'in' },
    { t: HELD, drop: -0.04, yaw: -0.12, pitch: 0.12 },
    { t: SHAKE_AT, drop: 0, yaw: 0, pitch: 0, ease: 'inOut' },
  ],
  left,
  right,
  props: [{ t: SHOW, prop: 'katana', hand: 'R', show: true, socket: TURN.R ? 'gripRturn' : 'gripR' }, shakeHide(SHAKE_AT)],
  victim: [
    { t: 0.06, shape: { ...HANDS_UP, bend: -0.04, head: -0.14, tremble: 1.8 }, rate: 16 },
    { t: THRUST, shape: { ...HANDS_UP, bend: -0.04, head: -0.14, tremble: 1.8 }, rate: 16, pull: 0, lift: 0 },
    { t: IN, shape: { ...HANDS_BELLY, bend: 0.30, head: 0.20, tremble: 0.8 }, rate: 24, pull: THRUST_PULL, lift: 0 },
    { t: LIFT_START, shape: { ...HANDS_BELLY, bend: 0.30, head: 0.20, tremble: 1.2 }, rate: 12, pull: THRUST_PULL, lift: 0 },
    { t: LIFT_END, shape: { ...HANDS_BELLY, bend: 0.30, head: 0.40, claw: 0.6, tremble: 2.2 }, rate: 14, pull: THRUST_PULL, lift: LIFT_HEIGHT },
    { t: 0.86, shape: { ...HANDS_BELLY, bend: 0.30, head: 0.45, tremble: 0.8 }, rate: 10, pull: THRUST_PULL, lift: LIFT_HEIGHT },
  ],
  cues,
  kill: {
    type: 'slash', region: 'abdomen', at: 'belly', dir: [1, -0.1, 0], force: 15, over: 100,
    fling: { speed: 1.4, dir: [1, 0, -0.3], up: 0.3 },
  },
  // Point meets his belly skin on entry (`IN = 0.38`) for `metrics().muzzleGap`.
  contact: { t: IN, at: 'belly', prop: 'katana', socket: 'tip' },
  cuts: [
    { from: THRUST, to: THRUST_END, thrust: true, tip: 0.28, noStop: true },
    { from: SLASH_START, to: SLASH_END, tip: 0.6, noWind: true },
  ],
  turns: [shakeTurn(SHAKE_AT)],
  hooks: { begin, frame, cue, killed, end },
};

export default scene;
