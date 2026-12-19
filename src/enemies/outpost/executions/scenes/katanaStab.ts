/**
 * Execution `katanaStab`, the stab and twist (docs/proposals/katana-executions.md section 7.1): the quick finisher when
 * the player taps F on a downed ragdoll (`downed`) or floored soldier (`floor`) while holding the katana.
 *
 * Reverse grip with the left palm flat on the pommel (`reversePommel`):
 *   0.18..0.31  Both hands rise over his chest (`core`), player rises slightly to load.
 *   0.31..0.36  Hold still at the top, blade upright over his chest.
 *   0.36..0.44  Drive straight down through his chest into the floor (`thrust: true`), blade clipped at his skin (`H`).
 *   0.44        Kill (`slash` to `chest`, no slice), bloodied blade, impact dip and shake.
 *   0.44..0.61  Settle into the planted blade.
 *   0.61..0.75  Turn the guard a quarter turn at fixed depth.
 *   0.75..0.87  The brace comes off before the pull.
 *   0.87..1.02  Retract straight up. Only after the tip clears can the flick start.
 *
 * One world-space track owns the blade from the lift through clearance.
 * The return to view space happens only once, on the free side of the pull.
 */
import * as THREE from 'three';
import { HumanoidBone as HB } from '../../../../characters/rig';
import type { DamageInfo } from '../../../../core/contracts';
import { inOut, inQuad, seg } from '../../../../weapons/viewmodels/curves';
import { POMMEL_PALM } from '../../../../weapons/viewmodels/katanaKit';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import {
  type Cue, type ExecScene, type HandKey, type SceneApi, type V3,
} from '../scene';
import { OUT_L, OUT_R, shakeCue, swingCues } from './katanaShake';

// ---------------------------------------------------------------------------------------------
// Times (seconds from the tap)
// ---------------------------------------------------------------------------------------------

/** The katana is shown in reverse pommel grip and begins rising over his chest. */
export const SHOW = 0.18;
/** Top of the wind-up: upright over his chest, held dead still until `PLUNGE`. */
export const WIND = 0.31;
/** Plunge starts: straight down through his chest into the floor. */
export const PLUNGE = 0.36;
/** Tip enters his chest surface (`H`). */
export const ENTER = 0.41;
/** Exact contact moment: tip crosses his `core` bone (`metrics().muzzleGap`, matches V6 contact still 0.42). */
export const CONTACT = 0.42;
/** One frame before kill: wound mark while he is still alive. */
export const MARK = 0.43;
/** Kill frame: blade buried to the floor, dead stop. */
export const KILL = 0.44;
/** Twist begins: 90 degrees clockwise in place. */
export const TWIST_FROM = 0.61;
/** Blood spray and arterial bleed wound fire mid-twist. */
export const SPRAY = 0.69;
/** Twist completes: still upright, still buried. */
export const TWIST_TO = 0.75;
/** Rip sound during pull-out. */
export const RIP = 0.87;
/** Tip clears his chest surface (`H`): blade unclipped, blood burst and drips. */
export const CLEAR = 0.99;
/** Left palm leaves the pommel and withdraws under the screen. */
export const LEFT_OFF = 0.775;
/** Pull-out ends: upright over his chest, ready for the short flick. */
export const PULL_END = 1.02;
/** Short flick begins (slightly after `PULL_END` so the 60 fps snap reads <= 0.08 s). */
export const FLICK_FROM = 1.085;
/** Flick whoosh sound. */
export const FLICK_WHOOSH = 1.14;
/** Flick stops dead, casts 1.0 m blood line, cleans blade. */
export const FLICK_TO = 1.195;
/** Brief dead-stop beat after the flick before lowering out of shot. */
export const LOWER_FROM = 1.225;
/** Katana hidden below the bottom of the screen. */
export const HIDE = 1.34;
/** Player's weapon begins drawing back up. */
export const DRAW = 1.36;
/** Player is free (0.5 s grace). */
export const LENGTH = 1.51;

// ---------------------------------------------------------------------------------------------
// Geometry & framing constants
// ---------------------------------------------------------------------------------------------

/** Framing distance from the floor projection of `core` (metres) and standing crouch drop. */
export const DIST = 0.45;
export const DROP = 0.25;

/** Katana guard-to-tip chord length (models/sword.ts; katanaStab.test.ts holds this to the real model). */
export const TIP_ALONG = 0.8687;

/** Guard height above `H = api.topOf('core')` at wind-up start, top of wind-up, buried kill, and pull-out top (metres). */
export const START_H = 0.50;
export const TOP_H = 1.00;
export const BURIED_H = 0.26;
// Match the visible tip to the clearance cue on the same eased trajectory.
export const PULL_H = BURIED_H + (TIP_ALONG - BURIED_H) / inOut(seg(CLEAR, RIP, PULL_END));

/**
 * Starting edge azimuth clockwise from `fwd` (away from player), degrees.
 * In `gripRrev` the right fist's long axis points along the back of the blade (+Y), so facing the edge straight away
 * (`0 deg`) points the wrist straight back at the player (~179 deg bend). At `85 deg` (away and right), both wrists sit
 * comfortably under 25 deg from wind-up through the 90 deg clockwise twist (ending at `175 deg`), pull-out, and flick.
 */
export const EDGE0_DEG = 85;
const EDGE0_RAD = THREE.MathUtils.degToRad(EDGE0_DEG);

/** Twist angle: 90 degrees clockwise seen from above (radians). */
export const TWIST_RAD = Math.PI / 2;

/** Short flick swing angle off upright, out to the player's right (radians), and view-space guard shift (metres). */
export const FLICK_ANGLE = THREE.MathUtils.degToRad(40);
export const FLICK_RIGHT = 0.22;
const flickShift = (u: number) => FLICK_RIGHT * u * (1.32 - 0.32 * u);

/** Energy blade spark colour. */
const SPARK = 0x8fe6ff;

const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);
const VIEW_RIGHT = new THREE.Vector3(1, 0, 0);

// ---------------------------------------------------------------------------------------------
// Pure blade pose maths (world space, relative to live chest top `H` and player-facing frame)
// ---------------------------------------------------------------------------------------------

export interface StabPose {
  readonly guard: THREE.Vector3;
  readonly dir: THREE.Vector3;
  readonly edge: THREE.Vector3;
  /** Clip distance from guard along blade (metres), or null to draw whole. */
  clip: number | null;
}

export function stabPose(): StabPose {
  return { guard: new THREE.Vector3(), dir: new THREE.Vector3(), edge: new THREE.Vector3(), clip: null };
}

/**
 * Strictly monotone C1 plunge height from `y0` at `PLUNGE` through `y1` (exact tip-at-core) at `CONTACT` to `y2` at
 * `KILL`: accelerates smoothly from rest (`f'(0) = 0`) up to `sa`, then drives at constant full plunge speed through
 * `CONTACT` to `KILL` so linear contact interpolation across `CONTACT` has zero curvature sag.
 */
export function plungeY(t: number, y0: number, y1: number, y2: number): number {
  const s = seg(t, PLUNGE, KILL);
  if (s <= 0) return y0;
  if (s >= 1) return y2;
  const sc = (CONTACT - PLUNGE) / (KILL - PLUNGE);
  const v = (y2 - y1) / (1 - sc); // negative slope in s
  const r = (y0 - y2) / Math.max(1e-4, y1 - y2);
  const sa = THREE.MathUtils.clamp(Math.max(0.58, 1 - 0.85 * r * (1 - sc)), 0.15, sc - 0.04);
  const ya = y2 - v * (1 - sa);
  if (s >= sa || y0 - ya <= 1e-4) return y1 + v * (s - sc);
  const dy = y0 - ya;
  const p = Math.max(1.2, (-v * sa) / dy);
  return y0 - dy * ((s / sa) ** p);
}

const _e0 = new THREE.Vector3();
const _e1 = new THREE.Vector3();
const _qSwing = new THREE.Quaternion();

/** Horizontal unit vector at azimuth `az` clockwise from `fwd` (seen from above). */
function horizDir(fwd: THREE.Vector3, right: THREE.Vector3, az: number, out: THREE.Vector3): THREE.Vector3 {
  const c = Math.cos(az), s = Math.sin(az);
  return out.set(fwd.x * c + right.x * s, 0, fwd.z * c + right.z * s).normalize();
}

/**
 * Computes the world-space blade guard, direction, edge and clip distance at time `t` (`SHOW`..`PULL_END`, and pure
 * world-space fallback past `PULL_END` for unit tests).
 * - `H`: top surface of his chest (`api.topOf('core')`), world space.
 * - `coreY`: world Y of his `core` bone center (`api.point('core')`).
 * - `fwd`: horizontal unit vector from the player toward his chest (away from player).
 * - `right`: horizontal unit vector to the player's right (`fwd x UP`).
 *
 * Pure and allocation-free.
 */
export function computeStabPose(
  out: StabPose, t: number, H: THREE.Vector3, coreY: number, fwd: THREE.Vector3, right: THREE.Vector3,
): StabPose {
  out.clip = null;
  horizDir(fwd, right, EDGE0_RAD, _e0);

  if (t < WIND) {
    // 0.18..0.31: Rise smoothly from low-front-right into upright over his chest with zero blade roll.
    const u = inOut(seg(t, SHOW, WIND));
    const h = START_H + (TOP_H - START_H) * u;
    // Lift close to the chest first. The hands travel forward as the point lines up.
    const backOff = (0.16 + 0.13 * u) * (1 - u);
    const rightOff = 0.10 * (1 - u);
    out.guard.set(
      H.x - fwd.x * backOff + right.x * rightOff,
      H.y + h,
      H.z - fwd.z * backOff + right.z * rightOff,
    );
    // Pure swing about `right` (no twist about `dir`): tilted 20 deg back toward the player at 0.18 (clear of his chest), vertical by `WIND`.
    const tilt = -THREE.MathUtils.degToRad(20) * (1 - u) * (1 + 0.4 * u);
    _qSwing.setFromAxisAngle(right, tilt);
    out.dir.copy(DOWN).applyQuaternion(_qSwing).normalize();
    out.edge.copy(_e0).applyQuaternion(_qSwing).normalize();
    return out;
  }

  if (t < PLUNGE) {
    // 0.31..0.36: Hold dead still at top of wind-up, upright over his chest.
    out.guard.set(H.x, H.y + TOP_H, H.z);
    out.dir.copy(DOWN);
    out.edge.copy(_e0);
    return out;
  }

  if (t < KILL) {
    // 0.36..0.44: Straight downward plunge through `core` into the floor.
    const y0 = H.y + TOP_H;
    const y2 = H.y + BURIED_H;
    const y1 = THREE.MathUtils.clamp(coreY + TIP_ALONG, y2 + 0.04, y0 - 0.12);
    const gy = plungeY(t, y0, y1, y2);
    out.guard.set(H.x, gy, H.z);
    out.dir.copy(DOWN);
    out.edge.copy(_e0);
    const above = gy - H.y;
    if (above < TIP_ALONG) out.clip = Math.max(0.05, above);
    return out;
  }

  if (t < PULL_END) {
    // Settle before turning. Rotation and translation have disjoint windows.
    const settle = seg(t, KILL, TWIST_FROM);
    const press = 0.12 * settle * (1 - settle) ** 2;
    const turn = inOut(seg(t, TWIST_FROM, TWIST_TO));
    const pull = inOut(seg(t, RIP, PULL_END));
    const above = BURIED_H - press + (PULL_H - BURIED_H) * pull;
    out.guard.set(H.x, H.y + above, H.z);
    out.dir.copy(DOWN);
    horizDir(fwd, right, EDGE0_RAD + TWIST_RAD * turn, out.edge);
    if (t < CLEAR) out.clip = above;
    return out;
  }
  horizDir(fwd, right, EDGE0_RAD + TWIST_RAD, _e1);
  if (t < LOWER_FROM) {
    // Short right-hand wrist flick out to the right (40 deg off upright, pure swing -> zero roll).
    const u = inQuad(seg(t, FLICK_FROM, FLICK_TO));
    const a = FLICK_ANGLE * u;
    const shift = flickShift(u);
    out.guard.set(
      H.x + right.x * shift,
      H.y + PULL_H - 0.06 * u,
      H.z + right.z * shift,
    );
    _qSwing.setFromAxisAngle(fwd, a);
    out.dir.copy(DOWN).applyQuaternion(_qSwing).normalize();
    out.edge.copy(_e1).applyQuaternion(_qSwing).normalize();
    return out;
  }

  // Lower right hand cleanly down and back toward the right hip (off the bottom of the screen, inside REACH).
  const u = inQuad(seg(t, LOWER_FROM, HIDE));
  _qSwing.setFromAxisAngle(fwd, FLICK_ANGLE);
  out.guard.set(
    H.x + right.x * FLICK_RIGHT - fwd.x * (0.34 * u),
    H.y + PULL_H - 0.06 - 0.56 * u,
    H.z + right.z * FLICK_RIGHT - fwd.z * (0.34 * u),
  );
  out.dir.copy(DOWN).applyQuaternion(_qSwing).normalize();
  out.edge.copy(_e1).applyQuaternion(_qSwing).normalize();
  return out;
}

// ---------------------------------------------------------------------------------------------
// Hooks (zero per-frame allocation)
// ---------------------------------------------------------------------------------------------

const _H = new THREE.Vector3();
const _core = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _pose = stabPose();
const _tip = new THREE.Vector3();
const _sprayDir = new THREE.Vector3();
const _dripVel = new THREE.Vector3();
const _leftOffP = new THREE.Vector3();
const _leftOffQ = new THREE.Quaternion();
const _leftOutP = new THREE.Vector3();
const _leftOutQ = new THREE.Quaternion();
// View-space pose captured at `PULL_END` so the flick and lower ride with the levelling look with zero blade roll.
const _pullG = new THREE.Vector3();
const _pullD = new THREE.Vector3();
const _pullE = new THREE.Vector3();
const _flickAxis = new THREE.Vector3();
const _viewG = new THREE.Vector3();
const _viewD = new THREE.Vector3();
const _viewE = new THREE.Vector3();

let frameFrozen = false;
let hasLeftOff = false;
let pullCaptured = false;

/** Captures the horizontal player-to-chest frame (`_fwd`, `_right`) from the current camera pose. */
function captureHorizontalFrame(api: SceneApi, lock: boolean): void {
  const cam = api.ctx.render.camera;
  _fwd.set(0, 0, -1).applyQuaternion(cam.quaternion).setY(0);
  if (_fwd.lengthSq() < 1e-6) _fwd.set(_H.x - cam.position.x, 0, _H.z - cam.position.z);
  if (_fwd.lengthSq() < 1e-6) _fwd.set(0, 0, -1);
  _fwd.normalize();
  _right.crossVectors(_fwd, UP).normalize();
  if (lock) frameFrozen = true;
}

/** Updates `_H` and `_core` live from the victim's chest bone. */
function readChest(api: SceneApi): void {
  api.topOf('core', _H);
  api.point('core', _core);
}

/** Transforms a world pose into view space (same transform as `api.katana.poseOn`). */
function worldToViewPose(
  api: SceneApi, g: THREE.Vector3, d: THREE.Vector3, e: THREE.Vector3,
  og: THREE.Vector3, od: THREE.Vector3, oe: THREE.Vector3,
): void {
  api.toView(g, og);
  const { camera, viewCamera } = api.ctx.render;
  od.copy(d).transformDirection(camera.matrixWorldInverse).transformDirection(viewCamera.matrixWorld).normalize();
  oe.copy(e).transformDirection(camera.matrixWorldInverse).transformDirection(viewCamera.matrixWorld).normalize();
}

function begin(api: SceneApi): void {
  frameFrozen = false;
  hasLeftOff = false;
  pullCaptured = false;
  api.katana.clip(null);
  api.katana.trail(false);
}

function frame(api: SceneApi, t: number): void {
  if (t < SHOW || t >= HIDE) {
    if (t >= HIDE) api.katana.clip(null);
    return;
  }
  // Track his live chest point during the raise (0.18..0.31) so a settling ragdoll or pulled floor soldier is aimed at
  // accurately, then lock `_H` from `WIND` (0.31) onward so top-of-wind-up hold (`windup.still`) and the vertical plunge
  // (`edgeLead`) are never jittered by `floor` tremble.
  if (!frameFrozen || t < WIND) {
    readChest(api);
  }
  // Keep `_fwd/_right` synced to the camera during the last 20 ms of the yaw glide (0.18..0.20) so the vertical blade
  // does not accumulate yaw-glide twist in view space; lock once the glide finishes at 0.20.
  if (!frameFrozen) {
    captureHorizontalFrame(api, t >= 0.20);
  }

  if (t < PULL_END) {
    computeStabPose(_pose, t, _H, _core.y, _fwd, _right);
    api.katana.clip(_pose.clip);

    if (t < LEFT_OFF) {
      api.katana.poseOn(_pose.guard, _pose.dir, _pose.edge, 'reversePommel');
      // Snapshot the left wrist's view-space frame continuously so its release at `LEFT_OFF` blends seamlessly.
      const l = api.hand('L');
      _leftOffP.copy(l.position);
      _leftOffQ.copy(l.quaternion);
      hasLeftOff = true;
    } else {
      api.katana.poseOn(_pose.guard, _pose.dir, _pose.edge, 'reverse');
      if (hasLeftOff) {
        const l = api.hand('L');
        _leftOutP.copy(l.position);
        _leftOutQ.copy(l.quaternion);
        const u = inOut(seg(t, LEFT_OFF, RIP + 0.045));
        l.position.lerpVectors(_leftOffP, _leftOutP, u);
        l.position.x -= 0.118 * Math.sin(Math.PI * u);
        l.quaternion.slerpQuaternions(_leftOffQ, _leftOutQ, u);
      }
    }
    return;
  }

  // Only the free flick and lower ride with the levelling look.
  api.katana.clip(null);
  if (!pullCaptured) {
    computeStabPose(_pose, PULL_END, _H, _core.y, _fwd, _right);
    worldToViewPose(api, _pose.guard, _pose.dir, _pose.edge, _pullG, _pullD, _pullE);
    // Axis strictly perpendicular to `_pullD` and `+X` so swinging `_pullD` toward `+X` has zero twist about `_pullD`.
    _flickAxis.crossVectors(_pullD, VIEW_RIGHT);
    if (_flickAxis.lengthSq() < 1e-6) _flickAxis.set(0, 0, -1);
    _flickAxis.normalize();
    pullCaptured = true;
  }
  if (t < LOWER_FROM) {
    const u = inQuad(seg(t, FLICK_FROM, FLICK_TO));
    const a = FLICK_ANGLE * u;
    _viewG.set(_pullG.x + flickShift(u), _pullG.y - 0.04 * u, Math.min(-0.34, _pullG.z) - 0.06 * u);
    _qSwing.setFromAxisAngle(_flickAxis, a);
    _viewD.copy(_pullD).applyQuaternion(_qSwing).normalize();
    _viewE.copy(_pullE).applyQuaternion(_qSwing).normalize();
  } else {
    const u = inQuad(seg(t, LOWER_FROM, HIDE));
    _qSwing.setFromAxisAngle(_flickAxis, FLICK_ANGLE);
    const baseZ = Math.min(-0.34, _pullG.z) - 0.06;
    _viewG.set(_pullG.x + FLICK_RIGHT + 0.04 * u, _pullG.y - 0.04 - 0.54 * u, baseZ);
    _viewD.copy(_pullD).applyQuaternion(_qSwing).normalize();
    _viewE.copy(_pullE).applyQuaternion(_qSwing).normalize();
  }
  api.katana.pose(_viewG, _viewD, _viewE, 'reverse');
}

const CALL = {
  trailOn: 'stab:trailOn',
  enter: 'stab:enter',
  mark: 'stab:mark',
  impact: 'stab:impact',
  trailOff: 'stab:trailOff',
  twist: 'stab:twist',
  spray: 'stab:spray',
  rip: 'stab:rip',
  clear: 'stab:clear',
  whoosh: 'stab:whoosh',
  flick: 'stab:flick',
  off: 'stab:off',
} as const;

/**
 * The twist's sound (owner, 2026-12-06: "a big dismemberment type sound, kind of like the beheading"): the twist's grind with
 * the edge taking flesh, a crack of ribs and the owner's beheading under them as the weight (`katana_twist_full`,
 * audio/catalog.ts), the loudest thing in the scene, on the twist.
 */
export const TWIST_SOUND = 'katana_twist_full';
/** Every sound this file's call cues can play, for the contract test (each a catalog id). */
export const CALL_SOUNDS: readonly string[] = [
  'katana_slice_kill', TWIST_SOUND, 'flesh_slosh', 'blood_spray_short',
  'katana_stab_rip', 'katana_exec_blood_shake', 'katana_energy_swing', 'katana_energy_sear', 'katana_energy_off',
];

function cue(api: SceneApi, name: string): void {
  const { ctx, energy, katana } = api;
  if (!frameFrozen) {
    readChest(api);
    captureHorizontalFrame(api, false);
  }
  // The energy blade's swing over the plunge's (`swingCues`).
  if (shakeCue(api, name)) return;
  switch (name) {
    case CALL.trailOn:
      katana.trail(true);
      break;
    case CALL.trailOff:
      katana.trail(false);
      break;
    case CALL.enter:
      if (!energy) ctx.fx.bloodStab?.(api.topOf('core', _H), DOWN);
      break;
    case CALL.mark:
      readChest(api);
      api.burstStabPlates?.(_H, DOWN);
      if (energy) {
        ctx.fx.sparks(_H, UP, 10, SPARK);
      }
      break;
    case CALL.impact:
      readChest(api);
      if (energy) {
        ctx.fx.sparks(_H, UP, 18, SPARK);
        ctx.fx.embers(_H, 12, 0.5);
        ctx.audio.play('katana_energy_sear', { position: _H });
      } else {
        ctx.fx.bloodHit(_H, UP, 1.6);
        // Leave room in the mix for the louder twist.
        ctx.audio.play('katana_slice_kill', { position: _H, volume: 0.5 });
      }
      break;
    case CALL.twist: {
      api.topOf('core', _tip);
      horizDir(_fwd, _right, EDGE0_RAD + TWIST_RAD, _e1);
      const d: DamageInfo = {
        amount: 0, type: 'slash', point: _tip.clone(), dir: DOWN.clone(), force: 0,
        source: 'execute_katanaStab', region: 'chest', bone: HB.chest,
        vaporize: energy || undefined,
        stab: { blade: 'katana', through: true, edge: _e1.clone() },
      };
      ctx.gore.wound(api.char, d, 1.0);
      if (energy) {
        ctx.fx.sparks(_H, UP, 10, SPARK);
        ctx.audio.play('katana_energy_sear', { position: _H, volume: 0.6 });
      } else {
        // The twist: the big one (the twist's own grind is inside the stack).
        ctx.audio.play(TWIST_SOUND, { position: _H });
      }
      break;
    }
    case CALL.spray:
      if (energy) {
        ctx.fx.sparks(_H, UP, 20, SPARK);
        ctx.fx.embers(_H, 14, 0.6);
        ctx.audio.play('katana_energy_sear', { position: _H, volume: 0.5 });
      } else {
        ctx.fx.bloodJet(_H, UP, 1.6);
        _sprayDir.copy(UP).addScaledVector(_right, 0.45).normalize();
        ctx.fx.bloodHit(_H, _sprayDir, 2.2);
        ctx.gore.bleedWound?.(api.char, HB.chest, _H, 3, { normal: UP, spurtPower: 1.2, duration: 1.5 });
        // The wet layer sits under the twist.
        ctx.audio.play('flesh_slosh', { position: _H, volume: 0.5 });
        ctx.audio.play('blood_spray_short', { position: _H, volume: 0.6 });
      }
      break;
    case CALL.rip:
      if (energy) {
        ctx.audio.play('katana_energy_sear', { position: _H, volume: 0.45 });
      } else {
        // The blade pulled out of him.
        ctx.audio.play('katana_stab_rip', { position: _H });
      }
      break;
    case CALL.clear:
      if (energy) {
        ctx.fx.sparks(_H, UP, 12, SPARK);
        ctx.fx.embers(_H, 8, 0.4);
      } else {
        ctx.fx.bloodStab?.(api.topOf('core', _tip), DOWN);
        ctx.fx.bloodHit(_H, UP, 1.4);
        katana.tip(_tip);
        _dripVel.set(0.08, -0.4, 0.05);
        ctx.fx.bloodDrip?.(_tip, _dripVel, 0.032);
        _dripVel.set(-0.06, -0.55, -0.04);
        ctx.fx.bloodDrip?.(_tip, _dripVel, 0.026);
      }
      break;
    case CALL.whoosh:
      katana.tip(_tip);
      ctx.audio.play(energy ? 'katana_energy_swing' : 'katana_exec_blood_shake', { position: _tip });
      break;
    case CALL.flick:
      api.flick(1.0);
      if (energy) ctx.fx.sparks(katana.tip(_tip), DOWN, 10, SPARK);
      katana.blood(0);
      break;
    case CALL.off:
      if (energy) {
        katana.beam(0);
        ctx.audio.play('katana_energy_off', { position: katana.tip(_tip) });
      }
      break;
  }
}

function killed(api: SceneApi): void {
  api.katana.blood(1);
}

function end(api: SceneApi): void {
  api.katana.clip(null);
  api.katana.trail(false);
  frameFrozen = false;
  hasLeftOff = false;
  pullCaptured = false;
}

// ---------------------------------------------------------------------------------------------
// The scene
// ---------------------------------------------------------------------------------------------

const WAIT_L = { palm: [0.3, 0.2, -0.9] as V3, fingers: [0.2, 0.9, -0.3] as V3 };
const WAIT_R = { palm: [-0.3, 0.2, -0.9] as V3, fingers: [-0.2, 0.9, -0.3] as V3 };

const right: readonly HandKey[] = [
  { t: 0, at: { view: OUT_R }, ...WAIT_R, pose: HANDS.hilt },
  { t: DRAW, at: { view: OUT_R }, ...WAIT_R, pose: HANDS.hilt },
];

const left: readonly HandKey[] = [
  { t: 0, at: { view: OUT_L }, ...WAIT_L, pose: HANDS.relaxed },
  { t: SHOW, at: { grip: 'katana', socket: 'pommelL' }, ...WAIT_L, pose: POMMEL_PALM, ease: 'snap' },
  { t: LEFT_OFF - 0.001, at: { grip: 'katana', socket: 'pommelL' }, ...WAIT_L, pose: POMMEL_PALM },
  { t: LEFT_OFF, at: { view: OUT_L }, ...WAIT_L, pose: POMMEL_PALM, ease: 'snap' },
  { t: LEFT_OFF + 0.06, at: { view: OUT_L }, ...WAIT_L, pose: HANDS.open },
  { t: DRAW, at: { view: OUT_L }, ...WAIT_L, pose: HANDS.open },
];

const cues: readonly Cue[] = [
  { t: 0.03, say: 'victim' },
  { t: SHOW, sound: 'gear_rustle', at: 'core', volume: 0.6 },
  { t: 0.26, sound: 'vox_pain', at: 'core', volume: 0.6 },
  { t: PLUNGE, call: CALL.trailOn },
  // The plunge's thrust peaks as the tip goes into his chest at ENTER.
  ...swingCues(ENTER, 'katana_stab', { at: 'core' }),
  { t: ENTER, call: CALL.enter },
  { t: MARK, call: CALL.mark },
  { t: KILL, shake: 0.28 },
  { t: KILL, kick: [-0.022, 0] },
  { t: KILL, sound: 'vox_choke', at: 'core' },
  { t: KILL, call: CALL.impact },
  { t: 0.46, call: CALL.trailOff },
  { t: TWIST_FROM, call: CALL.twist },
  { t: SPRAY, shake: 0.14 },
  { t: SPRAY, call: CALL.spray },
  { t: TWIST_TO, shake: 0.07 },
  { t: RIP, call: CALL.rip },
  { t: CLEAR, call: CALL.clear },
  { t: FLICK_WHOOSH, call: CALL.whoosh },
  { t: FLICK_TO, call: CALL.flick },
  { t: LOWER_FROM, call: CALL.off },
];

const scene: ExecScene = {
  id: 'katanaStab',
  bodies: ['downed', 'floor'],
  weapons: ['sword'],
  blade: true,
  ground: { anchor: 'core' },
  length: LENGTH,
  fov: 76,
  killAt: KILL,
  levelOutAt: PULL_END,
  drawAt: DRAW,
  framing: {
    downed: { dist: DIST, aim: 'core', drop: DROP },
    floor: { dist: DIST, aim: 'core', drop: DROP },
  },
  // Zero offset at end of glide (0.20 s, ease inOut so framingError stays < 0.1 deg). Rises to load, drives down with
  // body weight onto the stab so both hands stay well inside REACH (no sleeve end on screen), leans into
  // the bury and twist, rises smoothly with the pull-out, and settles to standing height before release.
  camera: [
    { t: 0.20, drop: 0, pitch: 0 },
    { t: WIND, drop: -0.02, pitch: 0.08, ease: 'inOut' },
    { t: PLUNGE, drop: -0.02, pitch: 0.08 },
    // Driven down onto the stab and stopped dead by it (a `smooth` scene: the other keys are passed through).
    { t: KILL, drop: 0.22, pitch: 0.246, hold: 'dead' },
    { t: TWIST_FROM, drop: 0.231, pitch: 0.232, hold: true },
    { t: TWIST_TO, drop: 0.231, pitch: 0.232, hold: true },
    { t: RIP, drop: 0.231, pitch: 0.232, hold: true },
    { t: PULL_END, drop: 0.043, pitch: 0.305 },
    { t: FLICK_TO, drop: -0.069, pitch: 0.189 },
    { t: LENGTH - 0.02, drop: -DROP, pitch: 0, ease: 'inOut' },
  ],
  left,
  right,
  props: [
    { t: SHOW, prop: 'katana', hand: 'R', show: true, socket: 'gripRrev' },
    { t: HIDE, prop: 'katana', hand: 'R', show: false },
  ],
  // Applied only on scripted `floor` targets; `downed` ragdolls keep their live physics pose untouched.
  victim: [
    { t: 0.12, shape: { tremble: 1.6, flare: 0 }, rate: 16, pull: 0.08 },
  ],
  cues,
  kill: { type: 'slash', region: 'chest', at: 'core', dir: [0, -1, 0], force: 3, over: 100 },
  contact: { t: CONTACT, at: 'core', prop: 'katana', socket: 'tip' },
  cuts: [{ from: PLUNGE, to: KILL, thrust: true, tip: 0.40 }],
  // The pommel slides under the left palm during the turn and releases before the lift.
  turns: [{ from: TWIST_FROM, to: LEFT_OFF }],
  // The keyed tracks pass through their keys (scene.ts `smoothAt`): the rise out of the pull-out flows into standing.
  smooth: true,
  hooks: { begin, frame, cue, killed, end },
};

export default scene;
