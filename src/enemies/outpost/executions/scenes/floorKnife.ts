/**
 * Execution `floorKnife` (stage E, docs/proposals/executions-build.md 6 "Stage E: floor" and 8.5):
 * On a floored or crawling prone soldier (face down on the floor), the player drops to a knee beside his chest, pins his
 * upper back with a flat left hand, raises the Shiv in the right fist, plunges it straight down between his shoulder blades
 * (the kill at the stab, `slash`, with the blade dynamically clipped to the exact gap from guard to back surface — zero blade
 * poking through), holds briefly, pulls the blade cleanly back out, and rises back up. 1.30 s.
 *
 * Built on the approved `pistol.ts` / `exec-c-knife:knife.ts` method:
 *   - Every right-hand key and `hooks.frame` vary only pitch in one fixed plane (`pose(pitch, out)`), so the Shiv never
 *     rolls or twists about its blade (`gunRoll` < 1 deg).
 *   - `clipBlade` shortens the Shiv prop's blade vertices and `muzzle` socket directly on its `BufferGeometry` (cached once
 *     per `Model`, zero per-frame allocation, restored cleanly in `begin` and `end`), and keeps tracking his back even after
 *     `KILL` as his body settles onto the floor so zero blade ever pokes through him.
 *   - The camera drops `DROP` (0.80 m) by 0.20 s and rises smoothly back to standing eye height (`cam.drop = -DROP`) by the
 *     end (E3).
 */
import * as THREE from 'three';
import { packPose } from '../../../../weapons/viewmodels/arms';
import { inOut, inQuad, outQuad, seg } from '../../../../weapons/viewmodels/curves';
import type { Model } from '../../../../weapons/viewmodels/kit/model';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import { victimPoint, type ExecScene, type HandKey, type SceneApi, type V3 } from '../scene';

// ---------------------------------------------------------------------------------------------
// Times (seconds from the start)
// ---------------------------------------------------------------------------------------------

/** Player has dropped to a knee; left hand pins his upper back; right hand brings the Shiv up. */
export const GRAB = 0.22;
/** Right hand cocks the Shiv up over his shoulder blades. */
export const WINDUP = 0.4;
/** The downward stab between his shoulder blades: the kill (`slash`). */
export const KILL = 0.54;
/** Start of pull-out after holding the blade buried briefly. */
export const HOLD_END = 0.78;
/** Blade pulled cleanly back out to full length. */
export const PULLOUT = 0.96;
/** Both hands off screen; the player's own gun starts back up. */
export const DRAW = 1.15;
export const LENGTH = 1.3;

/** Metres the eye drops as the player goes to a knee beside his chest (E3: 0.60..0.90 m by 0.25 s). */
export const DROP = 0.8;
/**
 * Radians his prone body turns so his head lies upper-left-away and his upper back between his shoulder blades faces directly
 * toward the player's right-hand downward stab (while keeping his whole body parallel to any rear wall).
 */
export const VICTIM_YAW = -1.75;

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
 * turned toward the lens (`SIDE`) so both the blade profile and the fist round the stippled grip read cleanly while the right
 * wrist stays relaxed. Every key and the hook vary only `pitch` about the perpendicular X axis, so twist about the blade is 0.
 */
const YAW_IN = deg(20);
const CANT = deg(-14);
const SIDE = deg(-70);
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
// Right hand: Shiv rises -> winds up over his back -> plunges down -> holds -> pulls out -> off
// ---------------------------------------------------------------------------------------------

const PITCH_LOW = deg(-2);
const PITCH_WIND = deg(-10);
const PITCH_STAB = deg(-16);

const LOW_R: V3 = [0.24, -0.76, -0.34];
const READY_R: V3 = [0.16, -0.1, -0.34];
const WIND_R: V3 = [0.18, 0.04, -0.31];
const STAB_R: V3 = [0.06, -0.14, -0.45];

const right: readonly HandKey[] = [
  knifeKey(0, LOW_R, PITCH_LOW),
  knifeKey(0.1, [0.2, -0.44, -0.34], deg(-6), 'out'),
  knifeKey(GRAB, READY_R, PITCH_WIND, 'out'),
  knifeKey(WINDUP, WIND_R, PITCH_WIND, 'inOut'),
  knifeKey(KILL, STAB_R, PITCH_STAB, 'in'),
  knifeKey(HOLD_END, STAB_R, PITCH_STAB),
  knifeKey(PULLOUT, READY_R, PITCH_WIND, 'inOut'),
  knifeKey(PULLOUT + 0.09, [0.2, -0.44, -0.34], deg(-6), 'in'),
  knifeKey(DRAW - 0.02, LOW_R, PITCH_LOW, 'in'),
];

// ---------------------------------------------------------------------------------------------
// Left hand: flat palm pinning his upper-left back/shoulder, clear of the centre stab spot
// ---------------------------------------------------------------------------------------------

const PALM_FLAT = packPose({
  thumb: [0.24, 0.06, 0.1, 0.08],
  index: [0.1, 0.14, 0.08, 0.02],
  middle: [0.12, 0.16, 0.1, 0],
  ring: [0.14, 0.18, 0.1, -0.02],
  pinky: [0.16, 0.2, 0.12, -0.04],
});

const OUT_L: V3 = [-0.26, -0.8, -0.34];
/** On his upper back near his left shoulder/neck (chest bone axes: +Y toward shoulders/head -> left on screen at yaw -1.75). */
export const PIN_OFF: V3 = [-0.04, 0.1, -0.01];
const PIN_AT = { on: 'back', off: PIN_OFF } as const;
/** Body-space palm & fingers for a flat left hand pinning his arched upper back when turned by VICTIM_YAW (-1.75 rad). */
const PIN_DIR = { palm: [0.02, -0.78, 0.62], fingers: [-0.98, -0.15, 0.06] } as const;
const L_OFF_POS = new THREE.Vector3(-0.18, -0.32, -0.42);
const L_OFF_PALM: V3 = [0.08, -0.78, -0.62];
const L_OFF_FINGERS: V3 = [0.15, 0.05, -0.98];
const L_OFF_Q = (() => {
  const z = new THREE.Vector3(-L_OFF_FINGERS[0], -L_OFF_FINGERS[1], -L_OFF_FINGERS[2]).normalize();
  const x = new THREE.Vector3().crossVectors(new THREE.Vector3(...L_OFF_PALM), new THREE.Vector3(...L_OFF_FINGERS));
  x.addScaledVector(z, -x.dot(z)).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, new THREE.Vector3().crossVectors(z, x), z));
})();

const left: readonly HandKey[] = [
  { t: 0, at: { view: OUT_L }, palm: [0.2, -0.94, -0.26], fingers: [0.15, -0.2, -0.96], pose: HANDS.relaxed },
  { t: 0.08, at: { view: OUT_L }, palm: [0.2, -0.94, -0.26], fingers: [0.15, -0.2, -0.96], pose: HANDS.open },
  { t: 0.15, at: { view: [-0.2, -0.36, -0.44] }, palm: [0.05, -0.8, -0.6], fingers: [0.15, 0.05, -0.98], pose: HANDS.open, ease: 'out' },
  { t: GRAB, at: PIN_AT, ...PIN_DIR, pose: PALM_FLAT, ease: 'out' },
  { t: HOLD_END, at: PIN_AT, ...PIN_DIR, pose: PALM_FLAT },
  { t: HOLD_END + 0.1, at: { view: v3(L_OFF_POS) }, palm: L_OFF_PALM, fingers: L_OFF_FINGERS, pose: HANDS.open, ease: 'out' },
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
// Frame hook: exact downward stab between his shoulder blades, blade clipping, clean pull-out
// ---------------------------------------------------------------------------------------------

/** Entry point between his shoulder blades (chest bone axes, metres from `back` point). */
export const STAB_OFF: V3 = [-0.01, -0.03, -0.01];
/** Target blade elevation in the world: plunged steeply down into his upper back. */
export const ELEV = deg(-48);
const PITCH_MIN = deg(-22);
const PITCH_MAX = deg(5);

/** Guard-to-back distance along the blade (metres) through ready, wind-up, stab, hold and pull-out. */
export const GAP_READY = 0.23;
export const GAP_WIND = 0.28;
export const GAP_STAB = 0.045;
export const GAP_OUT = 0.24;

export function guardGap(t: number): number {
  if (t <= GRAB) return GAP_READY;
  if (t <= WINDUP) return GAP_READY + (GAP_WIND - GAP_READY) * inOut(seg(t, GRAB, WINDUP));
  if (t <= KILL) return GAP_WIND + (GAP_STAB - GAP_WIND) * inQuad(seg(t, WINDUP, KILL));
  if (t <= HOLD_END) return GAP_STAB;
  if (t <= PULLOUT) return GAP_STAB + (GAP_OUT - GAP_STAB) * outQuad(seg(t, HOLD_END, PULLOUT));
  return GAP_OUT;
}

export const held = (t: number): number => inOut(seg(t, GRAB, WINDUP)) * (1 - inOut(seg(t, PULLOUT, PULLOUT + 0.12)));

const _back = new THREE.Vector3();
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
  // otherwise twist the `on: 'back'` body-space directions.
  const l = api.hand('L');
  if (api.enemy.alive) {
    if (t >= GRAB) {
      _savedL.copy(l.quaternion);
      hasSavedL = true;
    }
  } else if (hasSavedL && t <= HOLD_END + 0.1) {
    const uRel = outQuad(seg(t, HOLD_END, HOLD_END + 0.1));
    api.toView(victimPoint(api.char, 'back', PIN_OFF, _pinL), _pinL);
    l.quaternion.copy(_savedL).slerp(L_OFF_Q, uRel);
    _palmOff.copy(PALM_IN_HAND).applyQuaternion(l.quaternion);
    l.position.lerpVectors(_pinL, L_OFF_POS, uRel).sub(_palmOff);
  }

  const r = api.hand('R');
  const w = held(t);
  const prop = modelOf(api);
  // Track his back continuously even after KILL as his ragdoll settles onto the floor so the knife stays cleanly seated in
  // the wound and pulls straight out without any blade poking through him.
  api.toView(victimPoint(api.char, 'back', STAB_OFF, _back), _back);

  if (w > 0) {
    const { camera, viewCamera } = api.ctx.render;
    const lookY = _fwd.set(0, 0, -1).applyQuaternion(camera.quaternion).y;
    const camPitch = Math.asin(Math.max(-1, Math.min(1, lookY)));
    const pitch = Math.max(PITCH_MIN, Math.min(PITCH_MAX, ELEV - camPitch));
    pose(pitch, _aim).premultiply(viewCamera.quaternion).multiply(gripQ);
    r.quaternion.slerp(_aim, w);
    const gap = guardGap(t);
    _guard.copy(GUARD_IN_WRIST).applyQuaternion(r.quaternion).add(r.position);
    _blade.copy(BLADE_IN_WRIST).applyQuaternion(r.quaternion);
    _fix.copy(_back).addScaledVector(_blade, -gap).sub(_guard);
    r.position.addScaledVector(_fix, w);
  }

  // K2 blade rule: draw the blade only as long as the gap from the guard to his back surface (zero blade past his body).
  if (t >= WINDUP && t <= PULLOUT + 0.04) {
    _guard.copy(GUARD_IN_WRIST).applyQuaternion(r.quaternion).add(r.position);
    _blade.copy(BLADE_IN_WRIST).applyQuaternion(r.quaternion);
    _fwd.subVectors(_back, _guard);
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
    floor: { dist: 0.58, aim: 'back', drop: DROP },
  },
  // Zero offset at 0.20 s (S2), slight upward lift during wind-up/stab so his head stays inside the top of the frame while
  // his shoulder blades sit dead-centre, then rise smoothly back to standing eye height (`drop: -DROP`) by the end (E3).
  camera: [
    { t: 0.2, pitch: 0, drop: 0 },
    { t: WINDUP, pitch: 0.06, drop: 0 },
    { t: PULLOUT - 0.06, pitch: 0.06, drop: 0 },
    { t: LENGTH - 0.03, pitch: 0, drop: -DROP },
  ],
  left,
  right,
  props: [{ t: 0.01, prop: 'knife', hand: 'R', show: true }],
  victim: [
    { t: 0.2, shape: { tremble: 1.6 }, rate: 14, yaw: VICTIM_YAW },
    { t: WINDUP, shape: { tremble: 2.2 }, rate: 18, yaw: VICTIM_YAW },
  ],
  cues: [
    { t: 0.05, say: 'victim' },
    { t: GRAB, sound: 'gear_rustle', at: 'back' },
    { t: WINDUP, sound: 'knife_swing', at: 'back' },
    { t: KILL, sound: 'knife_flesh', at: 'back' },
    { t: KILL, sound: 'vox_choke', at: 'head' },
    { t: KILL, blood: 'back', amount: 1.5, dir: [-0.45, 0.65, -0.5] },
    { t: KILL, mark: 'back', severity: 0.9, type: 'slash' },
    { t: KILL, kick: [-0.04, 0] },
    { t: KILL, shake: 0.22 },
    { t: PULLOUT, sound: 'flesh_slosh', at: 'back' },
    { t: PULLOUT, blood: 'back', amount: 1.4, dir: [-0.3, 0.7, -0.45] },
  ],
  // Slash down between his shoulder blades: the kill is at the stab, no throw so he settles flat on the floor.
  kill: {
    type: 'slash',
    region: 'chest',
    at: 'back',
    dir: [0, -0.85, 0.52],
    force: 8,
    over: 50,
  },
  contact: { t: KILL + 0.016, at: 'back', off: STAB_OFF, prop: 'knife', socket: 'muzzle' },
  hooks: { begin, frame, end },
};

export default scene;
