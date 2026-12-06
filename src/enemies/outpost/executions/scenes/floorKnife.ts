/**
 * Execution `floorKnife` (stage E, reworked v2 — violent & clinical base-of-skull / cervical spine instant kill):
 * On a floored or crawling prone soldier (face down on the floor), the player drops to a knee beside his flank (`DROP = 0.80 m`),
 * clamps the left hand firmly onto the back of his head to pin his face down into the floor, hauls the Shiv WAY up and back
 * into a high urgent wind-up with a brief cocked apex coil, then explodes straight down over 95 ms (`inCubic`) driving the blade
 * hard to the guard into the base of his skull / back of his neck where the spine meets (`knife_flesh` + `bone_crack`, trauma
 * 0.38, sharp blood burst), holds a locked beat with the blade dynamically clipped cleanly at the entry surface, braces the
 * left hand through a 40 ms bone-pop resistance tug, then violently rips the blade 56 cm up and back out of his skull with a
 * sharp Far Cry camera jolt, trauma (0.36), and upward arterial blood burst, and rises back up. 1.25 s.
 *
 * Built on the approved zero-roll plane method (`pistol.ts` / `knife.ts`):
 *   - Every right-hand key and `hooks.frame` vary only pitch in one fixed plunge plane (`pose(pitch, out)`), so the Shiv never
 *     rolls or twists about its blade (`gunRoll` < 1 deg).
 *   - `clipBlade` shortens the Shiv prop's blade vertices and `muzzle` socket directly on its `BufferGeometry` (cached once
 *     per `Model`, zero per-frame allocation, restored cleanly in `begin` and `end`), and keeps tracking the exact base-of-skull
 *     entry point even after `KILL` as his body settles onto the floor so zero blade ever pokes through his neck or into the floor.
 *   - The camera drops `DROP` (0.80 m) by 0.20 s and rises smoothly back to standing eye height (`cam.drop = -DROP`) by the
 *     end (E3).
 */
import * as THREE from 'three';
import { HumanoidBone as HB } from '../../../../characters/rig';
import { packPose } from '../../../../weapons/viewmodels/arms';
import { inCubic, inOut, outCubic, outQuad, seg } from '../../../../weapons/viewmodels/curves';
import type { Model } from '../../../../weapons/viewmodels/kit/model';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import { victimPoint, type ExecScene, type HandKey, type SceneApi, type V3 } from '../scene';

// ---------------------------------------------------------------------------------------------
// Times (seconds from the start)
// ---------------------------------------------------------------------------------------------

/** Player has dropped to a knee; left hand clamps firmly onto the back of his head, pinning his face down. */
export const GRAB = 0.2;
/** Right hand finishes hauling the Shiv high and back into its cocked wind-up. */
export const WINDUP = 0.35;
/** End of the brief 0.035 s coiled apex beat right before the explosive downward drive. */
export const APEX = 0.385;
/** Explosive downward plunge into the base of the skull / back of the neck: the instant kill (`slash`). */
export const KILL = 0.48;
/** End of the brief locked beat with the blade buried cleanly to the guard. */
export const HOLD_END = 0.7;
/** End of the brief 40 ms braced resistance tug right before the blade breaks free from bone. */
export const PULL_TUG = 0.74;
/** Exact instant the blade rips violently clear of the neck/spine (camera jolt + arterial blood burst). */
export const PULL_CLEAR = 0.755;
/** Blade violently whipped 56 cm up and back into high Far Cry follow-through over 90 ms. */
export const PULLOUT = 0.83;
/** Both hands off screen; the player's own gun starts back up. */
export const DRAW = 1.1;
export const LENGTH = 1.25;

/** Metres the eye drops as the player goes to a knee beside him (E3: 0.60..0.90 m by 0.25 s). */
export const DROP = 0.8;
/**
 * Radians his prone body turns so he lies nearly parallel to any rear wall with his head clearly to the left and the base of
 * his skull / back of his neck wide open center-right (mirroring `floorPistol`'s side framing, zero arm crossing).
 */
export const VICTIM_YAW = -1.48;

// ---------------------------------------------------------------------------------------------
// The Shiv in the hand (weapons/viewmodels/models/knife.ts; verified in floorKnife.test.ts)
// ---------------------------------------------------------------------------------------------

export const GRIP = { contact: [0.0135, -0.002, 0.004], side: [0, 0, 1], fingers: [-0.32, -0.95, 0] } as const;
/** Front face of the guard and blade tip in knife space (metres, along -Z). */
export const GUARD_Z = -0.062;
export const TIP_Z = -0.238;
export const BLADE_LEN = GUARD_Z - TIP_Z;
/** Cutoff in knife Z strictly between guard front (-0.0615) and blade start (-0.062). */
const BLADE_CUT_Z = -0.0617;

const gripQ = (() => {
  const z = new THREE.Vector3(-GRIP.fingers[0], -GRIP.fingers[1], -GRIP.fingers[2]).normalize();
  const x = new THREE.Vector3(GRIP.side[0], GRIP.side[1], GRIP.side[2]);
  x.addScaledVector(z, -x.dot(z)).normalize();
  const y = new THREE.Vector3().crossVectors(z, x);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
})();
const PALM_IN_HAND = new THREE.Vector3(0, -0.027, -0.062);
const wristG = new THREE.Vector3(GRIP.contact[0], GRIP.contact[1], GRIP.contact[2]).sub(PALM_IN_HAND.clone().applyQuaternion(gripQ));
const palmG = new THREE.Vector3(0, -1, 0).applyQuaternion(gripQ);
const fingersG = new THREE.Vector3(0, 0, -1).applyQuaternion(gripQ);
const gripInv = gripQ.clone().invert();
export const GUARD_IN_WRIST = new THREE.Vector3(0, 0, GUARD_Z).sub(wristG).applyQuaternion(gripInv);
export const TIP_IN_WRIST = new THREE.Vector3(0, 0, TIP_Z).sub(wristG).applyQuaternion(gripInv);
export const BLADE_IN_WRIST = new THREE.Vector3(0, 0, -1).applyQuaternion(gripInv);

const deg = (d: number): number => (d * Math.PI) / 180;
/**
 * Fixed plunge plane for the Shiv: angled inward (`YAW_IN`), lightly canted (`CANT`) and held with the clip-point blade flank
 * turned toward the lens (`SIDE`) so both the blade silhouette and the fist round the stippled grip read cleanly while the right
 * wrist stays relaxed. Every key and the hook vary only `pitch` about the perpendicular X axis, so twist about the blade is 0.
 */
const YAW_IN = deg(14);
const CANT = deg(-8);
const SIDE = deg(-80);
const _base = new THREE.Quaternion()
  .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), YAW_IN))
  .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), CANT));
const _side = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), SIDE);
const _e = new THREE.Euler();
const _r = new THREE.Quaternion();

/** Knife orientation in view space at `pitch` radians in its fixed plunge plane (zero twist about the blade). */
export function pose(pitch: number, out: THREE.Quaternion): THREE.Quaternion {
  return out.copy(_base).multiply(_r.setFromEuler(_e.set(pitch, 0, 0))).multiply(_side);
}

const v3 = (v: THREE.Vector3): V3 => [v.x, v.y, v.z];

/** Right-hand key holding the Shiv in a solid hammer fist at `pitch` radians, palm at `at` (view space, metres). */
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
// Right hand: Shiv rises -> high urgent wind-up + cocked apex -> explosive plunge -> buried hold -> violent rip-out -> off
// ---------------------------------------------------------------------------------------------

const PITCH_LOW = deg(-18);
const PITCH_READY = deg(-32);
const PITCH_WIND = deg(-40);
const PITCH_STAB = deg(-38);
const PITCH_OUT = deg(-34);

const LOW_R: V3 = [0.24, -0.76, -0.34];
const READY_R: V3 = [0.16, -0.16, -0.38];
const WIND_R: V3 = [0.14, 0.28, -0.32];
const STAB_R: V3 = [0.06, -0.14, -0.52];
const PULL_R: V3 = [0.16, 0.28, -0.3];

const right: readonly HandKey[] = [
  knifeKey(0, LOW_R, PITCH_LOW),
  knifeKey(0.1, [0.2, -0.44, -0.36], deg(-26), 'out'),
  knifeKey(GRAB, READY_R, PITCH_READY, 'out'),
  knifeKey(WINDUP, WIND_R, PITCH_WIND, 'out'),
  knifeKey(APEX, WIND_R, PITCH_WIND),
  knifeKey(KILL, STAB_R, PITCH_STAB, 'in'),
  knifeKey(PULL_TUG, STAB_R, PITCH_STAB),
  knifeKey(PULLOUT, PULL_R, PITCH_OUT, 'out'),
  knifeKey(PULLOUT + 0.04, PULL_R, PITCH_OUT),
  knifeKey(PULLOUT + 0.14, [0.2, -0.38, -0.36], deg(-26), 'in'),
  knifeKey(DRAW - 0.02, LOW_R, PITCH_LOW, 'in'),
];

// ---------------------------------------------------------------------------------------------
// Left hand: firm clamp on the upper-back crown of his head, shoving/pinning his face straight into the floor
// ---------------------------------------------------------------------------------------------

/** Cupped clamping hand gripping the rounded back/crown of his helmet firmly into the floor. */
const HEAD_CLAMP = packPose({
  thumb: [0.36, 0.14, 0.16, 0.12],
  index: [0.28, 0.24, 0.16, 0.08],
  middle: [0.3, 0.26, 0.18, 0.04],
  ring: [0.32, 0.28, 0.2, -0.02],
  pinky: [0.34, 0.3, 0.22, -0.08],
});

const OUT_L: V3 = [-0.26, -0.8, -0.34];
/** Upper-back crown of his helmet (head bone axes: +Y toward crown/left, -Z out the back of the skull), well clear of the neck. */
export const PIN_OFF: V3 = [0.02, 0.105, -0.085];
const PIN_AT = { on: 'head', off: PIN_OFF } as const;
/**
 * Body-space palm & fingers at VICTIM_YAW (-1.48 rad): maps to world palm (-0.040, -0.997, -0.071) pressing straight down into
 * his helmet/floor and fingers (+0.221, +0.060, -0.973) aligned cleanly along the left forearm from bottom-left (< 20 deg wrist).
 */
const PIN_DIR = { palm: [-0.074, -0.997, 0.033], fingers: [-0.949, 0.06, -0.308] } as const;
const L_OFF_POS = new THREE.Vector3(-0.22, -0.28, -0.42);
const L_OFF_PALM: V3 = [0.06, -0.82, -0.57];
const L_OFF_FINGERS: V3 = [0.16, -0.05, -0.98];
const L_OFF_Q = (() => {
  const z = new THREE.Vector3(-L_OFF_FINGERS[0], -L_OFF_FINGERS[1], -L_OFF_FINGERS[2]).normalize();
  const x = new THREE.Vector3().crossVectors(new THREE.Vector3(...L_OFF_PALM), new THREE.Vector3(...L_OFF_FINGERS));
  x.addScaledVector(z, -x.dot(z)).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, new THREE.Vector3().crossVectors(z, x), z));
})();

const left: readonly HandKey[] = [
  { t: 0, at: { view: OUT_L }, palm: [0.2, -0.94, -0.26], fingers: [0.15, -0.2, -0.96], pose: HANDS.relaxed },
  { t: 0.07, at: { view: OUT_L }, palm: [0.2, -0.94, -0.26], fingers: [0.15, -0.2, -0.96], pose: HANDS.open },
  { t: 0.13, at: { view: [-0.22, -0.22, -0.44] }, palm: [0.05, -0.8, -0.6], fingers: [0.16, -0.05, -0.98], pose: HANDS.open, ease: 'out' },
  { t: GRAB, at: PIN_AT, ...PIN_DIR, pose: HEAD_CLAMP, ease: 'out' },
  // Stays clamped firmly on his helmet through the resistance tug so the right hand can violently rip the wedged blade free.
  { t: PULL_CLEAR, at: PIN_AT, ...PIN_DIR, pose: HEAD_CLAMP },
  { t: PULL_CLEAR + 0.1, at: { view: v3(L_OFF_POS) }, palm: L_OFF_PALM, fingers: L_OFF_FINGERS, pose: HANDS.open, ease: 'out' },
  { t: DRAW - 0.02, at: { view: OUT_L }, palm: [0.2, -0.94, -0.26], fingers: [0.15, -0.2, -0.96], pose: HANDS.relaxed, ease: 'in' },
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
// Frame hook: high coiled wind-up -> explosive downward plunge into base of skull/neck -> buried hold -> crisp yank
// ---------------------------------------------------------------------------------------------

/** Entry point at the base of the skull / back of the neck where the spine meets (head bone axes, metres from `head` point). */
export const STAB_OFF: V3 = [0.005, -0.105, -0.08];
/** Target blade elevation in world space: cocked steeply overhead at wind-up, driving straight down, whipping back on the rip-out. */
export const ELEV_WIND = deg(-80);
export const ELEV = deg(-84);
export const ELEV_OUT = deg(-66);
const PITCH_MIN = deg(-46);
const PITCH_MAX = deg(4);

/** Guard-to-neck-surface distance along the blade (metres) through ready, high wind-up, apex, buried stab, resistance tug and violent rip-out. */
export const GAP_READY = 0.18;
export const GAP_WIND = 0.42;
export const GAP_APEX = 0.44;
export const GAP_STAB = 0.016;
export const GAP_TUG = 0.04;
export const GAP_OUT = 0.6;

export function guardGap(t: number): number {
  if (t <= GRAB) return GAP_READY;
  if (t <= WINDUP) return GAP_READY + (GAP_WIND - GAP_READY) * outQuad(seg(t, GRAB, WINDUP));
  if (t <= APEX) return GAP_WIND + (GAP_APEX - GAP_WIND) * seg(t, WINDUP, APEX);
  if (t <= KILL) return GAP_APEX + (GAP_STAB - GAP_APEX) * inCubic(seg(t, APEX, KILL));
  if (t <= HOLD_END) return GAP_STAB;
  if (t <= PULL_TUG) {
    const u = seg(t, HOLD_END, PULL_TUG);
    return GAP_STAB + (GAP_TUG - GAP_STAB) * (u * u);
  }
  if (t <= PULLOUT) return GAP_TUG + (GAP_OUT - GAP_TUG) * outCubic(seg(t, PULL_TUG, PULLOUT));
  return GAP_OUT;
}

export function plungeElev(t: number): number {
  if (t <= APEX) return ELEV_WIND;
  if (t <= KILL) return ELEV_WIND + (ELEV - ELEV_WIND) * inCubic(seg(t, APEX, KILL));
  if (t <= PULL_TUG) return ELEV;
  if (t <= PULLOUT) return ELEV + (ELEV_OUT - ELEV) * outCubic(seg(t, PULL_TUG, PULLOUT));
  return ELEV_OUT;
}

export const held = (t: number): number => inOut(seg(t, GRAB, WINDUP)) * (1 - inOut(seg(t, PULLOUT + 0.04, PULLOUT + 0.14)));

const _neck = new THREE.Vector3();
const _guard = new THREE.Vector3();
const _blade = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _aim = new THREE.Quaternion();
const _fix = new THREE.Vector3();
const _pinL = new THREE.Vector3();
const _palmOff = new THREE.Vector3();
const _savedL = new THREE.Quaternion();
let hasSavedL = false;

const modelOf = (api: SceneApi): Model | undefined => api.prop('knife') as Model | undefined;

function begin(api: SceneApi): void {
  restoreBlade(modelOf(api));
  _fix.set(0, 0, 0);
  hasSavedL = false;
}

function end(api: SceneApi): void {
  restoreBlade(modelOf(api));
}

function frame(api: SceneApi, t: number): void {
  // Keep the pinning left hand's orientation smooth after KILL: ragdoll zeroes `root.rotation.y` (`e.yaw` -> 0), which would
  // otherwise twist the `on: 'head'` body-space directions. Stays braced on his helmet until the blade rips clear at PULL_CLEAR.
  const l = api.hand('L');
  if (api.enemy.alive) {
    if (t >= GRAB) {
      _savedL.copy(l.quaternion);
      hasSavedL = true;
    }
  } else if (hasSavedL && t <= PULL_CLEAR + 0.1) {
    const uRel = outQuad(seg(t, PULL_CLEAR, PULL_CLEAR + 0.1));
    api.toView(victimPoint(api.char, 'head', PIN_OFF, _pinL), _pinL);
    l.quaternion.copy(_savedL).slerp(L_OFF_Q, uRel);
    _palmOff.copy(PALM_IN_HAND).applyQuaternion(l.quaternion);
    l.position.lerpVectors(_pinL, L_OFF_POS, uRel).sub(_palmOff);
  }

  const r = api.hand('R');
  const w = held(t);
  const prop = modelOf(api);
  // Track the exact base-of-skull / neck entry surface continuously even after KILL as his ragdoll settles onto the floor so
  // the knife stays cleanly buried in the wound and rips straight out with zero blade ever poking through his neck or floor.
  api.toView(victimPoint(api.char, 'head', STAB_OFF, _neck), _neck);

  if (w > 0) {
    const { camera, viewCamera } = api.ctx.render;
    const lookY = _fwd.set(0, 0, -1).applyQuaternion(camera.quaternion).y;
    const camPitch = Math.asin(Math.max(-1, Math.min(1, lookY)));
    const pitch = Math.max(PITCH_MIN, Math.min(PITCH_MAX, plungeElev(t) - camPitch));
    pose(pitch, _aim).premultiply(viewCamera.quaternion).multiply(gripQ);
    r.quaternion.slerp(_aim, w);
    const gap = guardGap(t);
    _guard.copy(GUARD_IN_WRIST).applyQuaternion(r.quaternion).add(r.position);
    _blade.copy(BLADE_IN_WRIST).applyQuaternion(r.quaternion);
    _fix.copy(_neck).addScaledVector(_blade, -gap).sub(_guard);
    r.position.addScaledVector(_fix, w);
  }

  // K2 blade rule: draw the blade only as long as the gap from the guard to the base-of-skull surface (zero blade past neck/floor).
  if (t >= APEX && t <= PULLOUT + 0.04) {
    _guard.copy(GUARD_IN_WRIST).applyQuaternion(r.quaternion).add(r.position);
    _blade.copy(BLADE_IN_WRIST).applyQuaternion(r.quaternion);
    _fwd.subVectors(_neck, _guard);
    const dist = _fwd.dot(_blade);
    clipBlade(prop, GUARD_Z - Math.max(0.004, Math.min(BLADE_LEN, dist)));
  } else {
    restoreBlade(prop);
  }
}

// ---------------------------------------------------------------------------------------------
// The scene
// ---------------------------------------------------------------------------------------------

const scene: ExecScene = {
  id: 'floorKnife',
  bodies: ['floor'],
  length: LENGTH,
  fov: 80,
  killAt: KILL,
  drawAt: DRAW,
  framing: {
    floor: { dist: 0.58, aim: 'head', drop: DROP },
  },
  // Zero offset at 0.20 s (S2), upward anticipation lift on the high wind-up so the cocked Shiv coils overhead in frame,
  // violent downward camera drive with the plunge at KILL, straining down into the resistance tug then snapping upward with
  // a sharp Far Cry recoil jolt as the blood-wet blade tears 56 cm free, then rising smoothly to standing height (E3).
  camera: [
    { t: 0.2, pitch: 0, drop: 0 },
    { t: WINDUP, pitch: 0.1, drop: 0, ease: 'out' },
    { t: APEX, pitch: 0.11, drop: 0 },
    { t: KILL, pitch: -0.08, drop: 0, ease: 'in' },
    { t: HOLD_END, pitch: -0.12, drop: 0 },
    { t: PULL_TUG, pitch: -0.15, drop: 0, ease: 'in' },
    { t: PULLOUT, pitch: -0.04, drop: 0, ease: 'out' },
    { t: LENGTH - 0.03, pitch: 0, drop: -DROP },
  ],
  left,
  right,
  props: [{ t: 0.01, prop: 'knife', hand: 'R', show: true }],
  victim: [
    // Drops body/head closer to the floor as the left hand clamps the back of his head at GRAB, trembling hard under the pin.
    { t: 0.14, shape: { tremble: 1.4 }, rate: 14, yaw: VICTIM_YAW },
    { t: GRAB, shape: { drop: 0.045, tremble: 2.0 }, rate: 22, yaw: VICTIM_YAW },
    { t: WINDUP, shape: { drop: 0.05, tremble: 2.6 }, rate: 18, yaw: VICTIM_YAW },
  ],
  cues: [
    { t: 0.05, say: 'victim' },
    { t: GRAB, sound: 'gear_rustle', at: 'head' },
    { t: GRAB, shake: 0.08 },
    { t: APEX, sound: 'knife_swing', at: 'head' },
    { t: KILL, sound: 'exec_skull_puncture', at: 'head', volume: 1.0 },
    { t: KILL, sound: 'exec_knife_stab', at: 'head', volume: 0.95 },
    { t: KILL, sound: 'bone_crack', at: 'head', volume: 0.42 },
    { t: KILL, sound: 'exec_stab_grunt', at: 'head', volume: 0.88 },
    { t: KILL, sound: 'vox_choke', at: 'head', volume: 0.22 },
    { t: KILL, blood: 'head', amount: 2.2, dir: [0.3, 0.85, -0.45] },
    {
      t: KILL, mark: 'head', severity: 1.0, type: 'slash',
      entry: { at: 'head', off: STAB_OFF },
      bone: HB.head,
      dir: [0, -0.94, 0.34],
      stab: { blade: 'knife', through: false, snap: true },
    },
    { t: KILL, kick: [-0.075, 0] },
    { t: KILL, shake: 0.38 },
    { t: KILL, fov: [-3.5, 0.18] },
    // Violent Far Cry rip-out: buried blade wrench as it breaks free from bone, then brutal wet rip + bleed gush + whip + heavy arterial burst.
    { t: PULL_TUG, sound: 'exec_knife_twist', at: 'head', pitch: 1.06, volume: 0.85 },
    { t: PULL_TUG, sound: 'bone_crack', at: 'head', pitch: 1.18, volume: 0.45 },
    { t: PULL_CLEAR, sound: 'exec_knife_rip', at: 'head', volume: 1.0 },
    { t: PULL_CLEAR, sound: 'exec_bleed_gush', at: 'head', volume: 0.92 },
    { t: PULL_CLEAR, sound: 'knife_swing', at: 'head', pitch: 1.18, volume: 0.75 },
    { t: PULL_CLEAR, blood: 'head', amount: 3.0, dir: [0.22, 0.94, -0.28] },
    { t: PULL_CLEAR, kick: [0.08, 0.032] },
    { t: PULL_CLEAR, shake: 0.36 },
    { t: PULL_CLEAR, fov: [3.2, 0.14] },
  ],
  // Violent downward drive into the base of his skull / cervical spine: instant lethal paralysis (`slash`, `region: 'chest'` keeps
  // his head intact around the buried blade instead of bursting the skull, applying downward impulse right at the head/neck point).
  kill: {
    type: 'slash',
    region: 'chest',
    at: 'head',
    dir: [0, -0.94, 0.34],
    force: 5.5,
    over: 50,
  },
  contact: { t: KILL + 0.016, at: 'head', off: STAB_OFF, prop: 'knife', socket: 'muzzle' },
  hooks: { begin, frame, end },
};

export default scene;

