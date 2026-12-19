/**
 * Execution `knife` (Far Cry violent rework): the left hand shoots in and clamps onto the side of his jaw/neck to yank him
 * in and tilt his head back, exposing his throat and the underside of his chin; the right hand draws the Shiv way back low-right
 * into a tight coiled wind-up (~31 cm strike travel), then explosively drives the blade straight UP UNDER HIS CHIN into his
 * throat/brainstem (the blade dynamically shortened to the exact gap from guard to under-chin surface so zero blade pokes
 * through his head), locks and wrenches brutally for a beat, then RIPS the Shiv violently back out while the left hand braces
 * him and shoves his limp body back and aside into ragdoll. 1.26 s, for `stand` and `kneel` (covers stand, kneel, cower, panic).
 *
 * Built on the fixed-plane `pose(pitch, out)` pattern (`scenes/pistol.ts`):
 *   - Every right-hand key and `hooks.frame` share one fixed base frame (`_base`) and side roll (`_side`) and vary only
 *     `pitch` about the blade's perpendicular X axis, so twist about the blade (`gunRoll`) stays < 1 deg throughout wind-up,
 *     thrust, wrench, and rip-out.
 *   - `clipBlade` shortens the Shiv's blade vertices and `muzzle` socket directly on its `BufferGeometry` (cached once per
 *     `Model`, zero per-frame allocation, restored cleanly in `begin` and `end`).
 */
import * as THREE from 'three';
import { HumanoidBone as HB } from '../../../../characters/rig';
import { packPose } from '../../../../weapons/viewmodels/arms';
import { inCubic, inOut, inQuad, outQuad, seg } from '../../../../weapons/viewmodels/curves';
import { palmOf, wristFrame } from '../../../../weapons/viewmodels/execution';
import type { Model } from '../../../../weapons/viewmodels/kit/model';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import { victimPoint, type ExecScene, type HandKey, type SceneApi, type V3 } from '../scene';

// ---------------------------------------------------------------------------------------------
// Times (seconds from the start)
// ---------------------------------------------------------------------------------------------

/** Left hand clamps onto his jaw/neck and yanks his head up/back; right hand brings the Shiv up. */
export const GRAB = 0.22;
/** Right hand finishes the big Far Cry pull-back to apex; holds coiled until `WINDUP`. */
export const WINDUP_APEX = 0.35;
/** End of the 0.03 s power coil at apex: the explosive thrust launches here. */
export const WINDUP = 0.38;
/** Explosive upward thrust straight under his chin into throat/brainstem (~0.10 s snap). */
export const THRUST = 0.48;
/** Brutal buried wrench while his dead weight hangs in the left hand's clamp. */
export const WRENCH = 0.59;
/** End of the tense ~0.20 s buried hold; violent rip-out begins here. */
export const HOLD_END = 0.68;
/** Blade violently ripped free (~0.14 s extraction) while the left hand braces him for leverage. */
export const RIPOUT = 0.82;
/** Left hand violently shoves his limp body back and aside into ragdoll right after the blade clears. */
export const KILL = 0.88;
/** Both hands off screen by here; the player's weapon starts back up. */
export const DRAW = 1.1;
export const LENGTH = 1.26;

/** Metres he is yanked toward the player by the jaw/neck grab. */
export const YANK = 0.1;
/** Metres his root lifts on his toes from the explosive upward under-chin drive. */
export const LIFT_THRUST = 0.04;
/** Metres his limp body settles slightly while pinned on the blade before the shove. */
export const LIFT_HOLD = 0.02;
/** Metres the left hand shoves his limp body back (along -Z) at rip-out/ragdoll release. */
export const SHOVE_DIST = 0.18;
/** Sideways shove component (player's left, -X in view space) to throw him aside as the blade rips free. */
export const SHOVE_SIDE = -0.07;

// ---------------------------------------------------------------------------------------------
// The Shiv in the hand (weapons/viewmodels/models/knife.ts: its `gripR` socket, guard and tip;
// knife.test.ts holds these to the real model)
// ---------------------------------------------------------------------------------------------

export const GRIP = { contact: [0.0135, -0.002, 0.004], side: [0, 0, 1], fingers: [-0.32, -0.95, 0] } as const;
/** Front face of the guard (where the blade starts) and tip of the blade, in knife space (metres, along -Z). */
export const GUARD_Z = -0.062;
export const TIP_Z = -0.238;
export const BLADE_LEN = GUARD_Z - TIP_Z;
/** Cutoff in knife Z strictly between the guard's front (-0.0615) and the blade's start (-0.062). */
const BLADE_CUT_Z = -0.0617;

/** Grip socket's frame in the Shiv (as `Model.hand` builds it): wrist turn and wrist position in knife space. */
const gripQ = (() => {
  const z = new THREE.Vector3(-GRIP.fingers[0], -GRIP.fingers[1], -GRIP.fingers[2]).normalize();
  const x = new THREE.Vector3(GRIP.side[0], GRIP.side[1], GRIP.side[2]);
  x.addScaledVector(z, -x.dot(z)).normalize();
  const y = new THREE.Vector3().crossVectors(z, x);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
})();
/** Palm centre in hand space (kit/model.ts `hand`). */
const PALM_IN_HAND = new THREE.Vector3(0, -0.027, -0.062);
const wristG = new THREE.Vector3(GRIP.contact[0], GRIP.contact[1], GRIP.contact[2]).sub(PALM_IN_HAND.clone().applyQuaternion(gripQ));
/** Palm normal and finger direction in knife space. */
const palmG = new THREE.Vector3(0, -1, 0).applyQuaternion(gripQ);
const fingersG = new THREE.Vector3(0, 0, -1).applyQuaternion(gripQ);
const gripInv = gripQ.clone().invert();
/** Guard front, blade tip, and blade axis (-Z) seen from the wrist: used by the frame hook for exact chin/throat contact. */
export const GUARD_IN_WRIST = new THREE.Vector3(0, 0, GUARD_Z).sub(wristG).applyQuaternion(gripInv);
export const TIP_IN_WRIST = new THREE.Vector3(0, 0, TIP_Z).sub(wristG).applyQuaternion(gripInv);
export const BLADE_IN_WRIST = new THREE.Vector3(0, 0, -1).applyQuaternion(gripInv);

const deg = (d: number): number => (d * Math.PI) / 180;
/**
 * Fixed knife orientation frame: angled inward toward his centre throat (`YAW_IN`), lightly canted (`CANT`) and held with
 * the clip-point blade flank turned toward the lens (`SIDE`) so both the steel profile and the curled fist read unmistakably
 * while the right wrist stays relaxed. Every key and the hook vary only `pitch` about the perpendicular X axis, so twist
 * about the blade (`gunRoll`) is zero.
 */
const YAW_IN = deg(28);
const CANT = deg(-20);
const SIDE = deg(-65);
const _base = new THREE.Quaternion()
  .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), YAW_IN))
  .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), CANT));
const _side = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), SIDE);
const _e = new THREE.Euler();
const _r = new THREE.Quaternion();

/** Knife orientation in view space at `pitch` radians up in its fixed thrust plane (zero twist about the blade). */
export function pose(pitch: number, out: THREE.Quaternion): THREE.Quaternion {
  return out.copy(_base).multiply(_r.setFromEuler(_e.set(pitch, 0, 0))).multiply(_side);
}

const v3 = (v: THREE.Vector3): V3 => [v.x, v.y, v.z];

/** Right-hand key holding the Shiv at `pitch` radians up, palm at `at` (view space, metres). */
export function knifeKey(t: number, at: V3, pitch: number, ease: HandKey['ease'] = 'linear'): HandKey {
  const q = pose(pitch, new THREE.Quaternion());
  return {
    t,
    at: { view: at },
    palm: v3(palmG.clone().applyQuaternion(q)),
    fingers: v3(fingersG.clone().applyQuaternion(q)),
    pose: HANDS.hilt,
    ease,
  };
}

// ---------------------------------------------------------------------------------------------
// The right hand: the Shiv (low ready -> big coiled side-right wind-up -> explosive diagonal
// under-chin thrust -> buried wrench -> violent rip-out -> clean drop out of frame)
// ---------------------------------------------------------------------------------------------

const PITCH_LOW = deg(14);
const PITCH_READY = deg(28);
const PITCH_WIND = deg(22);
const PITCH_STAB = deg(36);
const PITCH_WRENCH = deg(41);
const PITCH_RIP = deg(24);

const LOW_R: V3 = [0.28, -0.72, -0.32];
const READY_R: V3 = [0.18, -0.13, -0.32];
const WIND_R: V3 = [0.24, -0.19, -0.23];
const STAB_R: V3 = [0.04, -0.02, -0.40];
const WRENCH_R: V3 = [0.03, 0.0, -0.41];
const RIP_R: V3 = [0.23, -0.18, -0.26];

const right: readonly HandKey[] = [
  knifeKey(0, LOW_R, PITCH_LOW),
  knifeKey(0.09, [0.23, -0.42, -0.32], deg(22), 'out'),
  knifeKey(GRAB, READY_R, PITCH_READY, 'out'),
  knifeKey(WINDUP_APEX, WIND_R, PITCH_WIND, 'inOut'),
  knifeKey(WINDUP, [0.248, -0.196, -0.225], PITCH_WIND, 'linear'),
  knifeKey(THRUST, STAB_R, PITCH_STAB, 'in'),
  knifeKey(WRENCH, WRENCH_R, PITCH_WRENCH, 'inOut'),
  knifeKey(HOLD_END, WRENCH_R, PITCH_WRENCH),
  knifeKey(RIPOUT, RIP_R, PITCH_RIP, 'out'),
  knifeKey(RIPOUT + 0.06, [0.24, -0.24, -0.27], deg(22), 'out'),
  knifeKey(DRAW - 0.11, [0.26, -0.48, -0.30], deg(18), 'in'),
  knifeKey(DRAW - 0.02, LOW_R, PITCH_LOW, 'in'),
];

// ---------------------------------------------------------------------------------------------
// The left hand: aggressive jaw/collar clamp -> exposes throat/chin -> violent shove into ragdoll -> off
// ---------------------------------------------------------------------------------------------

/** Flat open palm for the brutal shove-off at rip-out. */
const PALM_SHOVE = packPose({
  thumb: [0.25, 0.05, 0.1, 0.08],
  index: [0.1, 0.14, 0.08, 0.02],
  middle: [0.12, 0.16, 0.1, 0],
  ring: [0.14, 0.18, 0.1, -0.02],
  pinky: [0.16, 0.2, 0.12, -0.04],
});

const OUT_L: V3 = [-0.26, -0.78, -0.34];
/** Clamped onto his right jaw/neck-collar junction (player's left), keeping his visor/face and centre throat clear. */
export const JAW_GRAB_OFF: V3 = [-0.09, 0.075, 0.035];
const JAW_GRAB = { on: 'collar', off: JAW_GRAB_OFF } as const;
const CLAMP_DIR = { palm: [0.48, -0.05, -0.87], fingers: [0.22, 0.78, -0.58] } as const;
const SHOVE_VIEW_DIR = { palm: [0.14, -0.06, -0.98], fingers: [0.18, 0.84, -0.51] } as const;

const left: readonly HandKey[] = [
  { t: 0, at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3], pose: HANDS.relaxed },
  { t: 0.07, at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3], pose: HANDS.open },
  // Shoots in fast and clamps onto his jaw/neck-collar, bracing him through the thrust, wrench, and violent rip-out.
  { t: GRAB, at: JAW_GRAB, ...CLAMP_DIR, pose: HANDS.foregrip, ease: 'out' },
  { t: RIPOUT, at: JAW_GRAB, ...CLAMP_DIR, pose: HANDS.foregrip },
  // Opens and shoves his limp body violently back and aside into ragdoll at KILL.
  { t: KILL + 0.04, at: { view: [-0.15, -0.02, -0.54] }, ...SHOVE_VIEW_DIR, pose: PALM_SHOVE, ease: 'out' },
  { t: KILL + 0.09, at: { view: [-0.15, -0.02, -0.54] }, ...SHOVE_VIEW_DIR, pose: PALM_SHOVE },
  { t: DRAW - 0.02, at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3], pose: HANDS.relaxed, ease: 'in' },
];

// ---------------------------------------------------------------------------------------------
// Blade shortening on the Shiv prop (cached once per Model, zero per-frame allocation, restored in begin/end)
// ---------------------------------------------------------------------------------------------

interface BladeCache {
  readonly pos: THREE.BufferAttribute;
  readonly indices: Int32Array;
  readonly origZ: Float32Array;
  lastCutZ: number;
}
const bladeCache = new WeakMap<Model, BladeCache | null>();

function getBladeCache(model: Model | undefined): BladeCache | null {
  if (!model?.root) return null;
  if (bladeCache.has(model)) return bladeCache.get(model)!;
  let mesh: THREE.Mesh | null = null;
  for (const child of model.root.children) {
    if ((child as THREE.Mesh).isMesh) {
      mesh = child as THREE.Mesh;
      break;
    }
  }
  const pos = mesh?.geometry?.getAttribute('position') as THREE.BufferAttribute | undefined;
  if (!pos) {
    bladeCache.set(model, null);
    return null;
  }
  let count = 0;
  for (let i = 0; i < pos.count; i++) if (pos.getZ(i) < BLADE_CUT_Z) count++;
  const indices = new Int32Array(count);
  const origZ = new Float32Array(count);
  let k = 0;
  for (let i = 0; i < pos.count; i++) {
    const z = pos.getZ(i);
    if (z < BLADE_CUT_Z) {
      indices[k] = i;
      origZ[k] = z;
      k++;
    }
  }
  const cache: BladeCache = { pos, indices, origZ, lastCutZ: TIP_Z };
  bladeCache.set(model, cache);
  return cache;
}

/** Shortens the Shiv's blade so nothing extends past `cutZ` (in knife local Z, clamped to `[TIP_Z, GUARD_Z - 0.004]`), and updates `muzzle`. */
export function clipBlade(model: Model | undefined, cutZ: number): void {
  const z = Math.max(TIP_Z, Math.min(GUARD_Z - 0.004, cutZ));
  const muzzle = model?.sockets?.muzzle;
  if (muzzle) muzzle.position.z = z;
  const cache = getBladeCache(model);
  if (!cache || Math.abs(cache.lastCutZ - z) < 1e-6) return;
  const { pos, indices, origZ } = cache;
  for (let i = 0; i < indices.length; i++) {
    const oz = origZ[i]!;
    pos.setZ(indices[i]!, oz < z ? z : oz);
  }
  pos.needsUpdate = true;
  cache.lastCutZ = z;
}

export function restoreBlade(model: Model | undefined): void {
  clipBlade(model, TIP_Z);
}

// ---------------------------------------------------------------------------------------------
// Frame hook: exact under-chin upward vital thrust, buried wrench, violent rip-out, and left shove
// ---------------------------------------------------------------------------------------------

/** Entry point directly under his chin / upper throat in head bone axes (metres from `chin`). */
export const STAB_OFF: V3 = [0, -0.044, -0.028];
/** Target blade elevation in the world (radians up from level): driven diagonally upward under his chin into his brainstem. */
export const ELEV = deg(29);
const PITCH_MIN = deg(18);
const PITCH_MAX = deg(50);

/**
 * Guard-to-chin distance along the blade (metres) through ready, big Far Cry wind-up + apex coil, explosive thrust,
 * buried wrench, and violent rip-out.
 * Strike travel = GAP_WIND - GAP_THRUST = 0.325 - 0.018 = 0.307 m (30.7 cm).
 * Extraction travel = GAP_OUT - GAP_WRENCH = 0.310 - 0.012 = 0.298 m (29.8 cm).
 */
export const GAP_READY = 0.22;
export const GAP_APEX = 0.315;
export const GAP_WIND = 0.325;
export const GAP_THRUST = 0.018;
export const GAP_WRENCH = 0.012;
export const GAP_OUT = 0.31;
// Invert guardGap's outQuad at the frame the tip clears the throat.
export const CLEAR = HOLD_END + (RIPOUT - HOLD_END) * (1 - Math.sqrt((GAP_OUT - BLADE_LEN) / (GAP_OUT - GAP_WRENCH)));

/** Aggressive accelerating thrust curve (blends `inQuad` and `inCubic`) so the strike explodes into the throat. */
const thrustEase = (u: number): number => 0.4 * inQuad(u) + 0.6 * inCubic(u);

export function guardGap(t: number): number {
  if (t <= GRAB) return GAP_READY;
  if (t <= WINDUP_APEX) return GAP_READY + (GAP_APEX - GAP_READY) * inOut(seg(t, GRAB, WINDUP_APEX));
  // Tight 0.03 s coil at apex: pulls an extra 1 cm back so the viewer feels the power loading before release.
  if (t <= WINDUP) return GAP_APEX + (GAP_WIND - GAP_APEX) * seg(t, WINDUP_APEX, WINDUP);
  // Explosive 0.10 s diagonal upward plunge under the chin.
  if (t <= THRUST) return GAP_WIND + (GAP_THRUST - GAP_WIND) * thrustEase(seg(t, WINDUP, THRUST));
  // Brief hard lock, then brutal deeper wrench.
  if (t <= THRUST + 0.04) return GAP_THRUST;
  if (t <= WRENCH) return GAP_THRUST + (GAP_WRENCH - GAP_THRUST) * inOut(seg(t, THRUST + 0.04, WRENCH));
  if (t <= HOLD_END) return GAP_WRENCH;
  // Violent 0.12 s Far Cry rip-out.
  if (t <= RIPOUT) return GAP_WRENCH + (GAP_OUT - GAP_WRENCH) * outQuad(seg(t, HOLD_END, RIPOUT));
  return GAP_OUT;
}

/** Fixed-plane pitch accent (radians, zero roll about the blade) adding coil, wrench, and rip-out whip. */
export function pitchOffset(t: number): number {
  if (t <= GRAB) return 0;
  if (t <= WINDUP_APEX) return -deg(7) * inOut(seg(t, GRAB, WINDUP_APEX));
  if (t <= WINDUP) return -deg(7) - deg(2) * seg(t, WINDUP_APEX, WINDUP);
  if (t <= THRUST) return -deg(9) * (1 - thrustEase(seg(t, WINDUP, THRUST)));
  if (t <= THRUST + 0.04) return 0;
  if (t <= WRENCH) return deg(4) * inOut(seg(t, THRUST + 0.04, WRENCH));
  if (t <= HOLD_END) return deg(4);
  if (t <= RIPOUT) return deg(4) - deg(12) * outQuad(seg(t, HOLD_END, RIPOUT));
  return -deg(8);
}

/** How much of the right hand is owned by the hook at `t`: eases in at grab, full through rip-out, then hands off to exit. */
export const held = (t: number): number => inOut(seg(t, GRAB - 0.02, WINDUP_APEX - 0.04)) * (1 - inOut(seg(t, RIPOUT + 0.04, RIPOUT + 0.16)));

const _target = new THREE.Vector3();
const _guard = new THREE.Vector3();
const _blade = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _forearm = new THREE.Vector3();
const _aim = new THREE.Quaternion();
const _fix = new THREE.Vector3();
const _shoveFrom = new THREE.Vector3();
const _shoveTo = new THREE.Vector3();
const _shoveP = new THREE.Vector3();
const _shovePalm = new THREE.Vector3();
const _shoveFing = new THREE.Vector3();
let hasShove = false;

const modelOf = (api: SceneApi): Model | undefined => api.prop('knife') as Model | undefined;

function begin(api: SceneApi): void {
  restoreBlade(modelOf(api));
  _fix.set(0, 0, 0);
  _shoveFrom.set(0, 0, 0);
  hasShove = false;
}

function end(api: SceneApi): void {
  restoreBlade(modelOf(api));
  hasShove = false;
}

function frame(api: SceneApi, t: number): void {
  const r = api.hand('R');
  const w = held(t);
  const prop = modelOf(api);
  const alive = api.enemy.alive;
  if (alive) api.toView(victimPoint(api.char, api.approach?.strike?.on ?? 'chin', api.approach?.strike?.off ?? STAB_OFF, _target), _target);

  if (w > 0) {
    const { camera, viewCamera } = api.ctx.render;
    const lookY = _fwd.set(0, 0, -1).applyQuaternion(camera.quaternion).y;
    const camPitch = Math.asin(Math.max(-1, Math.min(1, lookY)));
    const pitch = Math.max(PITCH_MIN, Math.min(PITCH_MAX, (api.approach?.pitch ?? ELEV) - camPitch)) + pitchOffset(t);
    pose(pitch, _aim).premultiply(viewCamera.quaternion).multiply(gripQ);
    r.quaternion.slerp(_aim, w);
    if (alive) {
      const gap = guardGap(t);
      _guard.copy(GUARD_IN_WRIST).applyQuaternion(r.quaternion).add(r.position);
      _blade.copy(BLADE_IN_WRIST).applyQuaternion(r.quaternion);
      _fix.copy(_target).addScaledVector(_blade, -gap).sub(_guard);
      r.position.addScaledVector(_fix, w);
    } else {
      r.position.addScaledVector(_fix, w);
    }
  }

  // Dynamic blade shortening: never draw any blade past his under-chin entry surface from wind-up through rip-out.
  r.forearm = _forearm.set(0, 0, -0.19 * w).applyQuaternion(r.quaternion);
  if (alive && t >= WINDUP && t <= RIPOUT + 0.02) {
    _guard.copy(GUARD_IN_WRIST).applyQuaternion(r.quaternion).add(r.position);
    _blade.copy(BLADE_IN_WRIST).applyQuaternion(r.quaternion);
    _fwd.subVectors(_target, _guard);
    const dist = _fwd.dot(_blade);
    clipBlade(prop, GUARD_Z - Math.max(0.004, Math.min(BLADE_LEN, dist)));
  } else {
    restoreBlade(prop);
  }

  // Left hand shove: capture exact clamped jaw/collar spot through RIPOUT (bracing him as the blade rips free), then
  // violently shove his limp body back and aside into ragdoll across KILL so contactErrL stays 0 cm.
  const l = api.hand('L');
  if (alive && t >= RIPOUT - 0.05 && t <= RIPOUT) {
    palmOf(l.position, l.quaternion, _shoveFrom);
    hasShove = true;
  } else if (hasShove && t > RIPOUT && t < DRAW - 0.04) {
    const pushW = 1 - inOut(seg(t, KILL + 0.08, KILL + 0.18));
    if (pushW > 0) {
      const u = outQuad(seg(t, RIPOUT, KILL + 0.04));
      _shoveTo.copy(_shoveFrom);
      _shoveTo.z -= SHOVE_DIST * u;
      _shoveTo.x += SHOVE_SIDE * u;
      // Keep inside REACH (0.69 m) so the left sleeve end never enters view on any body or stair.
      const len = _shoveTo.length();
      if (len > 0.65) _shoveTo.multiplyScalar(0.65 / len);
      palmOf(l.position, l.quaternion, _shoveP);
      _shoveP.lerp(_shoveTo, pushW);
      _shovePalm.set(SHOVE_VIEW_DIR.palm[0], SHOVE_VIEW_DIR.palm[1], SHOVE_VIEW_DIR.palm[2]);
      _shoveFing.set(SHOVE_VIEW_DIR.fingers[0], SHOVE_VIEW_DIR.fingers[1], SHOVE_VIEW_DIR.fingers[2]);
      if (pushW >= 0.999) {
        wristFrame(_shoveP, _shovePalm, _shoveFing, l.position, l.quaternion);
      } else {
        _fwd.copy(PALM_IN_HAND).applyQuaternion(l.quaternion);
        l.position.copy(_shoveP).sub(_fwd);
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------
// The scene
// ---------------------------------------------------------------------------------------------

/** Struggling/panicked posture: hands up beside his head with elbows back (`flare: 0`), never chicken-wing elbows. */
const HANDS_UP = { hands: 1, x: 0.14, y: 0.44, z: 0.06, flare: 0 } as const;
/** Instant fatality reaction: hands drop slack and low (`y < 0`, `flare: 0`) as his body goes limp on the blade. */
const HANDS_LIMP = { hands: 1, x: 0.08, y: -0.52, z: 0.1, flare: 0 } as const;

const scene: ExecScene = {
  id: 'knife',
  smooth: true,
  bodies: ['stand', 'kneel'],
  length: LENGTH,
  fov: 80,
  killAt: KILL,
  drawAt: DRAW,
  framing: {
    stand: { dist: 0.60, aim: 'collar', drop: 0 },
    // Leaning over a kneeling man: 0.32 keeps a kneeling Sniper comfortably outside the 0.30 m camera clearance.
    kneel: { dist: 0.55, aim: 'collar', drop: 0.32 },
  },
  // Zero offset at GLIDE (0.20 s) so framingError stays < 1 deg; dips slightly and turns into the wind-up coil so both the
  // full fist + blade and his exposed throat read unmistakably, snaps up on the under-chin thrust, then whips on rip-out.
  camera: [
    { t: 0.2, pitch: 0, yaw: 0, drop: 0 },
    { t: WINDUP, pitch: -0.065, yaw: -0.035, drop: 0.02, ease: 'inOut' },
    { t: THRUST, hold: 'dead', pitch: 0.08, yaw: 0.025, drop: -0.02, ease: 'in' },
    { t: WRENCH, pitch: 0.096, yaw: 0.04, drop: -0.035 },
    { t: HOLD_END, pitch: 0.066, yaw: 0.015, drop: -0.014 },
    { t: RIPOUT, pitch: -0.045, yaw: -0.035, drop: 0.01, ease: 'out' },
    { t: LENGTH - 0.05, pitch: 0, yaw: 0, drop: 0, ease: 'inOut' },
  ],
  left,
  right,
  props: [{ t: 0.01, prop: 'knife', hand: 'R', show: true }],
  victim: [
    // Panicked struggle as the left hand lunges in.
    { t: 0.08, shape: { ...HANDS_UP, bend: -0.04, head: -0.14, tremble: 1.8 }, rate: 16, pull: 0, lift: 0 },
    // Jaw/neck-collar clamped: yanked in and head tilted sharply up/back/sideways to expose his throat and under-chin.
    { t: GRAB, shape: { ...HANDS_UP, bend: -0.08, head: -0.34, roll: 0.1, tremble: 2.2 }, rate: 22, pull: 0, lift: 0 },
    { t: WINDUP_APEX, shape: { ...HANDS_UP, bend: -0.1, head: -0.38, roll: 0.12, tremble: 2.4 }, rate: 22, pull: YANK, lift: 0 },
    // Explosive under-chin thrust: jolted up 4 cm on his toes, head snapped far back, hands drop instantly limp.
    { t: THRUST, shape: { ...HANDS_LIMP, bend: -0.16, head: -0.52, roll: 0.14, tremble: 1.8 }, rate: 24, pull: YANK, lift: LIFT_THRUST },
    // Wrench & dead weight: settles to LIFT_HOLD and stays completely still through ROOT_STILL (0.10 s) before KILL handoff.
    { t: WRENCH, shape: { ...HANDS_LIMP, bend: -0.12, head: -0.46, roll: 0.12, tremble: 0.4 }, rate: 18, pull: YANK, lift: LIFT_HOLD },
    { t: RIPOUT, shape: { ...HANDS_LIMP, bend: -0.08, head: -0.4, roll: 0.08, tremble: 0.15 }, rate: 14, pull: YANK, lift: LIFT_HOLD },
  ],
  cues: [
    { t: 0.05, say: 'victim' },
    { t: GRAB, sound: 'gear_rustle', at: 'collar' },
    { t: WINDUP, sound: 'knife_swing', at: 'chin' },
    // Explosive vital under-chin penetration: layered stab + bone crack + crisp arterial blood bursts aimed sideways/away
    // (-Z in victim body frame = away from the player lens). Uses `mark: 'collar'` (chest region) rather than `mark: 'chin'`
    // (head region) so the 20 cm slash gash sits cleanly on his throat/collar without stretching a head-gash ribbon into lens.
    { t: THRUST, sound: 'exec_knife_stab', at: 'chin', volume: 1.0 },
    { t: THRUST, sound: 'bone_crack', at: 'chin', volume: 0.45, pitch: 1.15 },
    { t: THRUST, sound: 'exec_stab_grunt', at: 'head', volume: 0.92 },
    { t: THRUST, sound: 'blood_spray_short', at: 'chin', volume: 0.55 },
    { t: THRUST, sound: 'vox_choke', at: 'head', volume: 0.25 },
    { t: THRUST, blood: 'chin', amount: 1.4, dir: [-0.82, 0.38, -0.42] },
    { t: THRUST, blood: 'collar', amount: 1.1, dir: [0.82, 0.25, -0.45] },
    {
      t: THRUST, mark: 'collar', severity: 0.9, type: 'slash',
      entry: { at: 'chin', off: STAB_OFF },
      bone: HB.neck,
      dir: [0, 0.48, -0.88],
      stab: { blade: 'knife', through: false, snap: true, edge: [1, 0, 0], spurt: [0.94, 0.06, 0.42], withdrawAt: CLEAR },
    },
    { t: THRUST, fov: [-4.5, 0.2] },
    { t: THRUST, kick: [-0.065, 0.015] },
    { t: THRUST, shake: 0.38 },
    // Buried wrench beat.
    { t: WRENCH, sound: 'exec_knife_twist', at: 'chin', volume: 0.95 },
    { t: WRENCH, blood: 'chin', amount: 0.85, dir: [-0.75, 0.12, -0.55] },
    { t: WRENCH, shake: 0.14 },
    // Violent Far Cry rip-out: brutal knife rip + arterial bleed gush + spray + sharp kick + secondary blood eruption.
    { t: HOLD_END + 0.02, sound: 'exec_knife_rip', at: 'chin', volume: 1.0 },
    { t: HOLD_END + 0.02, sound: 'exec_bleed_gush', at: 'chin', volume: 0.88 },
    { t: HOLD_END + 0.02, sound: 'blood_spray_short', at: 'chin', volume: 0.62 },
    { t: HOLD_END + 0.02, blood: 'chin', amount: 1.5, dir: [0.78, 0.1, -0.55] },
    { t: HOLD_END + 0.02, blood: 'collar', amount: 1.05, dir: [-0.72, 0.22, -0.55] },
    { t: HOLD_END + 0.02, kick: [0.055, -0.02] },
    { t: HOLD_END + 0.02, shake: 0.26 },
    // Shove-off into ragdoll.
    { t: KILL, sound: 'flesh_slosh', at: 'collar' },
    { t: KILL, kick: [0.03, 0] },
    { t: KILL, shake: 0.18 },
  ],
  // Fatal throat/neck slash (region 'chest' leaves skull intact rather than shotgun-bursting it); shoved back & slightly aside.
  kill: {
    type: 'slash',
    region: 'chest',
    at: 'collar',
    dir: [-0.18, 0.2, -1],
    force: 16,
    over: 50,
    fling: { speed: 3.6, dir: [-0.16, 0, -1], up: 1.85 },
  },
  contact: { t: THRUST + 0.016, at: 'chin', off: STAB_OFF, prop: 'knife', socket: 'muzzle' },
  hooks: { begin, frame, end },
};

export default scene;

