/**
 * Execution `knife` (stage C1, docs/proposals/executions-build.md 6 "Stage C1: knife" and 8.3): the left hand takes his
 * collar and pulls him in, the right hand holds the Shiv low in a hammer grip (blade up out of the thumb side), winds up,
 * thrusts up under his ribs (the blade drawn only as long as the gap from guard to chest, so it reads as going in), jerks
 * upward a second time, pulls the blade out, and the left hand opens flat to shove him back. 1.45 s, for a man on his feet
 * or on his knees (stand, kneel, cower, panic). docs/notes/executions.md, "Stage C1: knife".
 *
 * Built on the pistol's pattern (`scenes/pistol.ts`):
 *
 *   The knife hand is keyed in view space (`view` keys) from the Shiv's own `gripR` socket (`GRIP`, `GUARD`, `TIP`, checked
 *   against the real model in `knife.test.ts`). Every key and the frame hook share one fixed base frame (`_base`) and one
 *   side roll (`_side`) and vary only pitch about the blade's perpendicular axis (`pose(pitch)`), so the blade never rolls
 *   or twists (`gunRoll` < 1 deg).
 *
 *   `hooks.frame` aligns the blade ray straight through his lower sternum on every frame from wind-up through pull-out,
 *   sets the guard distance along the blade for the thrust, second jerk and withdrawal, and clips the Shiv prop's own blade
 *   vertices (and `muzzle` socket) to the exact gap from guard to chest surface — zero blade drawn past his body, on any
 *   soldier height or step. At the shove (`KILL`) it drives the opened left palm 15 cm straight forward from his collar.
 */
import * as THREE from 'three';
import { packPose } from '../../../../weapons/viewmodels/arms';
import { inOut, inQuad, outQuad, seg } from '../../../../weapons/viewmodels/curves';
import { palmOf, wristFrame } from '../../../../weapons/viewmodels/execution';
import type { Model } from '../../../../weapons/viewmodels/kit/model';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import { victimPoint, type ExecScene, type HandKey, type SceneApi, type V3 } from '../scene';

// ---------------------------------------------------------------------------------------------
// Times (seconds from the start)
// ---------------------------------------------------------------------------------------------

/** Left hand shuts on his collar; right hand shows the Shiv low right. */
export const GRAB = 0.2;
/** Right hand drops 6 cm to wind up; he is pulled in by here. */
export const WINDUP = 0.3;
/** Thrust up under the ribs; blade shortens into his chest; he goes up 3 cm on his toes. */
export const THRUST = 0.38;
/** Second upward jerk of 4 cm. */
export const JERK = 0.55;
/** Blade pulled out down and back, back to full length. */
export const PULLOUT = 0.95;
/** Left hand opens flat and shoves him 15 cm forward: the kill and throw. */
export const KILL = 1.05;
/** Both hands off screen by here; the player's gun starts back up. */
export const DRAW = 1.3;
export const LENGTH = 1.45;

/** Metres he is pulled toward the player by the collar. */
export const YANK = 0.1;
/** Metres his root rises at the thrust (up on his toes) and at the second jerk (+4 cm). */
export const LIFT_THRUST = 0.03;
export const LIFT_JERK = 0.07;
/** Metres the opened left palm drives forward at the shove. */
export const SHOVE_DIST = 0.15;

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
/** Guard front, blade tip, and blade axis (-Z) seen from the wrist: what the frame hook uses for exact chest contact. */
export const GUARD_IN_WRIST = new THREE.Vector3(0, 0, GUARD_Z).sub(wristG).applyQuaternion(gripInv);
export const TIP_IN_WRIST = new THREE.Vector3(0, 0, TIP_Z).sub(wristG).applyQuaternion(gripInv);
export const BLADE_IN_WRIST = new THREE.Vector3(0, 0, -1).applyQuaternion(gripInv);

const deg = (d: number): number => (d * Math.PI) / 180;
/**
 * Fixed knife orientation frame: angled inward toward his centre chest (`YAW_IN`), canted slightly (`CANT`) and held with
 * its blade flank turned toward the lens (`SIDE`), so the clip-point profile and curled fingers round the stippled grip both
 * read at a glance while the right wrist stays relaxed (< 22 deg). Every key and the hook vary only `pitch` about the
 * perpendicular X axis, so twist about the blade (`gunRoll`) is zero.
 */
const YAW_IN = deg(25);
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
// The right hand: the Shiv (low ready -> wind-up -> thrust -> second jerk -> pull-out -> off)
// ---------------------------------------------------------------------------------------------

const PITCH_LOW = deg(22);
const PITCH_READY = deg(34);
const PITCH_WIND = deg(28);
const PITCH_STAB = deg(44);

const LOW_R: V3 = [0.24, -0.68, -0.34];
const READY_R: V3 = [0.14, -0.22, -0.33];
const WIND_R: V3 = [0.16, -0.30, -0.29];
const STAB_R: V3 = [0.05, -0.13, -0.34];
const JERK_R: V3 = [0.04, -0.09, -0.36];

const right: readonly HandKey[] = [
  knifeKey(0, LOW_R, PITCH_LOW),
  knifeKey(0.08, [0.19, -0.44, -0.33], deg(28), 'out'),
  knifeKey(GRAB, READY_R, PITCH_READY, 'out'),
  knifeKey(WINDUP, WIND_R, PITCH_WIND, 'inOut'),
  knifeKey(THRUST, STAB_R, PITCH_STAB, 'in'),
  knifeKey(0.5, STAB_R, PITCH_STAB),
  knifeKey(JERK, JERK_R, PITCH_STAB, 'out'),
  knifeKey(0.85, JERK_R, PITCH_STAB),
  knifeKey(PULLOUT, READY_R, PITCH_READY, 'inOut'),
  knifeKey(1.12, [0.19, -0.42, -0.33], deg(28), 'in'),
  knifeKey(DRAW - 0.02, LOW_R, PITCH_LOW, 'in'),
];

// ---------------------------------------------------------------------------------------------
// The left hand: collar grab -> flat palm -> 15 cm forward shove at the kill -> off
// ---------------------------------------------------------------------------------------------

/** Flat palm for the shove: fingers open and very slightly curled so the hand reads solid, not splayed. */
const PALM_SHOVE = packPose({
  thumb: [0.25, 0.05, 0.1, 0.08],
  index: [0.1, 0.14, 0.08, 0.02],
  middle: [0.12, 0.16, 0.1, 0],
  ring: [0.14, 0.18, 0.1, -0.02],
  pinky: [0.16, 0.2, 0.12, -0.04],
});

const OUT_L: V3 = [-0.26, -0.78, -0.34];
/** On his collar at his right side (player's left), keeping the centre chest clear for the blade. */
const COLLAR = { on: 'collar', off: [-0.085, 0.06, 0.05] } as const;
const SHUT = { palm: [0.15, 0, -1], fingers: [0.2, 0.75, -0.62] } as const;
const OPEN_ON = { palm: [0.1, -0.08, -1], fingers: [0.15, 0.85, -0.5] } as const;
const SHOVE_VIEW_DIR = { palm: [0.12, -0.08, -0.98], fingers: [0.15, 0.85, -0.5] } as const;

const left: readonly HandKey[] = [
  { t: 0, at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3], pose: HANDS.relaxed },
  { t: 0.08, at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3], pose: HANDS.open },
  { t: GRAB, at: COLLAR, ...SHUT, pose: HANDS.foregrip, ease: 'out' },
  { t: 0.9, at: COLLAR, ...SHUT, pose: HANDS.foregrip },
  // Opens flat on his upper chest/collar right as the blade clears, ready to shove.
  { t: 0.97, at: COLLAR, ...OPEN_ON, pose: PALM_SHOVE, ease: 'out' },
  // Shove 15 cm forward at the kill (the frame hook anchors this exact 15 cm travel from his collar's pre-kill spot).
  { t: KILL, at: { view: [-0.08, -0.04, -0.52] }, ...SHOVE_VIEW_DIR, pose: PALM_SHOVE, ease: 'out' },
  { t: KILL + 0.08, at: { view: [-0.08, -0.04, -0.52] }, ...SHOVE_VIEW_DIR, pose: PALM_SHOVE },
  { t: DRAW - 0.02, at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3], pose: HANDS.relaxed, ease: 'in' },
];

// ---------------------------------------------------------------------------------------------
// Blade shortening on the Shiv prop (no named `blade` part in models/knife.ts; cached once per Model,
// zero per-frame allocation, restored cleanly in begin and end)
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

/** Shortens the Shiv's blade so nothing extends past `cutZ` (in knife local Z, clamped to `[TIP_Z, GUARD_Z]`), and updates `muzzle`. */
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
// The frame hook: exact chest entry, dynamic blade shortening, and the 15 cm shove
// ---------------------------------------------------------------------------------------------

/** Entry point under his ribs: from the `sternum` point in his chest bone's axes (metres). */
export const STAB_OFF: V3 = [0, -0.025, 0.005];
/** Target blade elevation in the world (radians up from level), capped on screen so the wrist stays relaxed on kneel. */
export const ELEV = deg(28);
const PITCH_MIN = deg(22);
const PITCH_MAX = deg(58);

/** Guard-to-chest distance along the blade (metres) through wind-up, thrust, second jerk and pull-out. */
export const GAP_READY = 0.21;
export const GAP_WIND = 0.26;
export const GAP_THRUST = 0.055;
export const GAP_JERK = 0.025;
export const GAP_OUT = 0.21;

export function guardGap(t: number): number {
  if (t <= GRAB) return GAP_READY;
  if (t <= WINDUP) return GAP_READY + (GAP_WIND - GAP_READY) * inOut(seg(t, GRAB, WINDUP));
  if (t <= THRUST) return GAP_WIND + (GAP_THRUST - GAP_WIND) * inQuad(seg(t, WINDUP, THRUST));
  if (t <= 0.5) return GAP_THRUST;
  if (t <= JERK) return GAP_THRUST + (GAP_JERK - GAP_THRUST) * outQuad(seg(t, 0.5, JERK));
  if (t <= 0.85) return GAP_JERK;
  if (t <= PULLOUT) return GAP_JERK + (GAP_OUT - GAP_JERK) * inOut(seg(t, 0.85, PULLOUT));
  return GAP_OUT;
}

/** How much of the right hand is owned by the hook at `t`: eases in before wind-up, full through pull-out, then gives back. */
export const held = (t: number): number => inOut(seg(t, 0.22, WINDUP)) * (1 - inOut(seg(t, PULLOUT + 0.02, PULLOUT + 0.14)));

const _chest = new THREE.Vector3();
const _guard = new THREE.Vector3();
const _blade = new THREE.Vector3();
const _fwd = new THREE.Vector3();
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
  if (alive) api.toView(victimPoint(api.char, 'sternum', STAB_OFF, _chest), _chest);

  if (w > 0) {
    const { camera, viewCamera } = api.ctx.render;
    const lookY = _fwd.set(0, 0, -1).applyQuaternion(camera.quaternion).y;
    const camPitch = Math.asin(Math.max(-1, Math.min(1, lookY)));
    const pitch = Math.max(PITCH_MIN, Math.min(PITCH_MAX, ELEV - camPitch));
    pose(pitch, _aim).premultiply(viewCamera.quaternion).multiply(gripQ);
    r.quaternion.slerp(_aim, w);
    if (alive) {
      const gap = guardGap(t);
      _guard.copy(GUARD_IN_WRIST).applyQuaternion(r.quaternion).add(r.position);
      _blade.copy(BLADE_IN_WRIST).applyQuaternion(r.quaternion);
      _fix.copy(_chest).addScaledVector(_blade, -gap).sub(_guard);
      r.position.addScaledVector(_fix, w);
    } else {
      r.position.addScaledVector(_fix, w);
    }
  }

  // Shorten the blade to the exact gap from the guard to his chest surface whenever the blade meets him.
  if (alive && t >= WINDUP && t <= PULLOUT + 0.04) {
    _guard.copy(GUARD_IN_WRIST).applyQuaternion(r.quaternion).add(r.position);
    _blade.copy(BLADE_IN_WRIST).applyQuaternion(r.quaternion);
    _fwd.subVectors(_chest, _guard);
    const dist = _fwd.dot(_blade);
    clipBlade(prop, GUARD_Z - Math.max(0.004, Math.min(BLADE_LEN, dist)));
  } else {
    restoreBlade(prop);
  }

  // Left hand shove: record the opened palm's exact spot on his collar just before the shove, then drive 15 cm straight
  // forward at KILL and hold briefly before handing back to the exit key.
  const l = api.hand('L');
  if (alive && t >= 0.9 && t <= 0.97) {
    palmOf(l.position, l.quaternion, _shoveFrom);
    hasShove = true;
  } else if (hasShove && t > 0.97 && t < DRAW - 0.04) {
    const pushW = 1 - inOut(seg(t, KILL + 0.08, KILL + 0.2));
    if (pushW > 0) {
      const u = outQuad(seg(t, 0.97, KILL));
      _shoveTo.copy(_shoveFrom);
      _shoveTo.z -= SHOVE_DIST * u;
      // Keep inside REACH (0.69 m) so the left sleeve end never enters view on any body or stair.
      const len = _shoveTo.length();
      if (len > 0.66) _shoveTo.multiplyScalar(0.66 / len);
      palmOf(l.position, l.quaternion, _shoveP);
      _shoveP.lerp(_shoveTo, pushW);
      _shovePalm.set(SHOVE_VIEW_DIR.palm[0], SHOVE_VIEW_DIR.palm[1], SHOVE_VIEW_DIR.palm[2]);
      _shoveFing.set(SHOVE_VIEW_DIR.fingers[0], SHOVE_VIEW_DIR.fingers[1], SHOVE_VIEW_DIR.fingers[2]);
      if (pushW >= 0.999) {
        wristFrame(_shoveP, _shovePalm, _shoveFing, l.position, l.quaternion);
      } else {
        // Blend smoothly back toward the exit key's wrist position.
        _fwd.copy(PALM_IN_HAND).applyQuaternion(l.quaternion);
        l.position.copy(_shoveP).sub(_fwd);
      }
    }
  }
}

// ---------------------------------------------------------------------------------------------
// The scene
// ---------------------------------------------------------------------------------------------

/** Same approved posture as pistol.ts: hands up beside his head with elbows back (`flare: 0`), never chicken-wing elbows. */
const HANDS_UP = { hands: 1, x: 0.12, y: 0.42, z: 0.04, flare: 0 } as const;
/** Impaled reaction: hands drop low toward his ribs/hips (`y < 0`, `flare: 0`) so elbows tuck naturally back, never flared out. */
const HANDS_IMPALED = { hands: 1, x: 0.08, y: -0.45, z: 0.14, flare: 0 } as const;

const scene: ExecScene = {
  id: 'knife',
  bodies: ['stand', 'kneel'],
  length: LENGTH,
  fov: 80,
  killAt: KILL,
  drawAt: DRAW,
  framing: {
    stand: { dist: 0.62, aim: 'collar', drop: 0 },
    // Leaning over a kneeling man: 0.32 keeps a kneeling Sniper comfortably outside the 0.30 m camera clearance.
    kneel: { dist: 0.55, aim: 'collar', drop: 0.32 },
  },
  // Slight upward lift during the thrust/jerk keeps his whole face and helmet inside the top of the frame while holding the
  // blade entry inside the middle half (y 225..675), returning to 0 as the core levels the look after the kill.
  camera: [
    { t: GRAB, pitch: 0, drop: 0 },
    { t: THRUST, pitch: 0.05, drop: 0 },
    { t: KILL + 0.1, pitch: 0.05, drop: 0 },
    { t: LENGTH - 0.05, pitch: 0, drop: 0 },
  ],
  left,
  right,
  props: [{ t: 0.01, prop: 'knife', hand: 'R', show: true }],
  victim: [
    // Sees it coming: hands up beside his head, trembling.
    { t: 0.1, shape: { ...HANDS_UP, bend: -0.04, head: -0.1, tremble: 1.5 }, rate: 14, pull: 0, lift: 0 },
    // Collar taken; yanked 0.10 m toward the player by WINDUP.
    { t: GRAB, shape: { ...HANDS_UP, bend: -0.06, head: -0.18, tremble: 2 }, rate: 22, pull: 0, lift: 0 },
    { t: WINDUP, shape: { ...HANDS_UP, bend: -0.06, head: -0.18, tremble: 2 }, rate: 22, pull: YANK, lift: 0 },
    // Thrust up under the ribs: up 3 cm on his toes, arched back, head tilted back, hands dropping toward his ribs.
    { t: THRUST, shape: { ...HANDS_IMPALED, bend: -0.15, head: -0.3, tremble: 2.5 }, rate: 22, pull: YANK, lift: LIFT_THRUST },
    { t: 0.5, shape: { ...HANDS_IMPALED, bend: -0.15, head: -0.3, tremble: 2.5 }, rate: 22, pull: YANK, lift: LIFT_THRUST },
    // Second jerk upward: +4 cm (0.07 m total), head snapped back further.
    { t: JERK, shape: { ...HANDS_IMPALED, bend: -0.18, head: -0.35, tremble: 2.8 }, rate: 22, pull: YANK, lift: LIFT_JERK },
    { t: 0.72, shape: { ...HANDS_IMPALED, bend: -0.15, head: -0.3, tremble: 2.5 }, rate: 16, pull: YANK, lift: LIFT_THRUST },
    { t: 0.85, shape: { ...HANDS_IMPALED, bend: -0.12, head: -0.25, tremble: 2.2 }, rate: 16, pull: YANK, lift: LIFT_THRUST },
    // Blade pulled out by 0.95: drops back to his feet and eases back to his spot; root stays still for ROOT_STILL (0.10 s).
    { t: PULLOUT, shape: { ...HANDS_IMPALED, bend: -0.06, head: -0.15, tremble: 1.4 }, rate: 18, pull: 0, lift: 0 },
  ],
  cues: [
    { t: 0.05, say: 'victim' },
    { t: GRAB, sound: 'gear_rustle', at: 'collar' },
    { t: WINDUP, sound: 'knife_swing', at: 'sternum' },
    { t: THRUST, sound: 'knife_flesh', at: 'sternum' },
    { t: THRUST, sound: 'vox_choke', at: 'head' },
    { t: THRUST, blood: 'sternum', amount: 1.3, dir: [0.55, 0.25, 0.6] },
    { t: THRUST, mark: 'sternum', severity: 0.65, type: 'slash' },
    { t: THRUST, fov: [-3, 0.25] },
    { t: THRUST, kick: [-0.03, 0] },
    { t: JERK, sound: 'flesh_slosh', at: 'sternum' },
    { t: JERK, blood: 'sternum', amount: 0.9, dir: [-0.5, 0.2, 0.6] },
    { t: JERK, mark: 'sternum', severity: 1.0, type: 'slash' },
    { t: JERK, shake: 0.14 },
    { t: PULLOUT, sound: 'flesh_slosh', at: 'sternum' },
    { t: PULLOUT, blood: 'sternum', amount: 1.6, dir: [0.45, -0.1, 0.7] },
    { t: KILL, shake: 0.18 },
    { t: KILL, kick: [0.02, 0] },
  ],
  // Slash to the chest, shoved back and slightly up so both standing and kneeling bodies come to rest 1.0-2.5 m off (K4, K5).
  kill: {
    type: 'slash',
    region: 'chest',
    at: 'sternum',
    dir: [0, 0.25, -1],
    force: 15,
    over: 40,
    fling: { speed: 3.6, dir: [0, 0, -1], up: 1.3 },
  },
  contact: { t: THRUST + 0.02, at: 'sternum', off: STAB_OFF, prop: 'knife', socket: 'muzzle' },
  hooks: { begin, frame, end },
};

export default scene;
