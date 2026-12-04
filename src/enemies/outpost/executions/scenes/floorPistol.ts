/**
 * Execution `floorPistol` (stage E, docs/proposals/executions-build.md 6 "Stage E: floor" and 8.5):
 * On a floored or crawling prone soldier (face down on the floor), the player drops to a knee beside his chest, pins his back
 * flat with the left hand, brings the Ultramag in the right hand to his skull (held over on its side so its flank, red grip
 * and gloved hand face the camera, never rolling), and fires one round into his skull. 1.25 s.
 *
 * Follows the approved `scenes/pistol.ts` method:
 *   - The gun hand is keyed in view space from the Ultramag's real `gripR` and `muzzle` sockets (`GRIP`, `MUZZLE`).
 *   - Every key and `hooks.frame` vary only barrel pitch about one fixed perpendicular axis (`pose(pitch, out, flip)`), so
 *     the gun never twists about its barrel (`gunRoll` < 1 deg).
 *   - `hooks.frame` places the muzzle exactly `GAP` (3.0 cm) short of his skull surface along the barrel, drives the slide,
 *     weight, hammer and trigger on the shot, and adds barrel-plane recoil.
 *   - The victim turns sideways over the glide (`yaw = VICTIM_YAW`) so the player kneels beside his flank rather than over
 *     his face, keeping camera clearance > 0.35 m and parallel to any rear wall (`wall=1`).
 *   - The camera drops `DROP` (0.80 m) by 0.20 s and rises back to standing height (`cam.drop = -DROP`) by the end (E3).
 */
import * as THREE from 'three';
import { packPose } from '../../../../weapons/viewmodels/arms';
import { inOut, outQuad, seg } from '../../../../weapons/viewmodels/curves';
import type { Model } from '../../../../weapons/viewmodels/kit/model';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import { victimPoint, type ExecScene, type HandKey, type SceneApi, type V3 } from '../scene';

// ---------------------------------------------------------------------------------------------
// Times (seconds from the start)
// ---------------------------------------------------------------------------------------------

/** Player has dropped to a knee; left hand pins his back flat. */
export const GRAB = 0.22;
/** The Ultramag starts up from low right toward his skull. */
export const RISE = 0.28;
/** Muzzle settles 3.0 cm off his skull; finger takes up the trigger. */
export const CONTACT = 0.54;
/** The shot and the kill. */
export const KILL = 0.7;
/** The left hand lifts off his back. */
export const LET_GO = 0.85;
/** Both hands off screen; the player's own gun starts back up. */
export const DRAW = 1.1;
export const LENGTH = 1.25;

/** Metres the eye drops as the player goes to a knee beside his chest (E3: 0.60..0.90 m by 0.25 s). */
export const DROP = 0.82;
/** Radians his prone body turns from facing the player so the player kneels beside his right flank (head to the right). */
export const VICTIM_YAW = 1.88;

// ---------------------------------------------------------------------------------------------
// The Ultramag in the hand (weapons/viewmodels/models/ultramag.ts; verified in floorPistol.test.ts)
// ---------------------------------------------------------------------------------------------

export const GRIP = { contact: [0.0216, -0.063, 0.0693], side: [0, -0.96, 0.27], fingers: [-0.3, -0.25, -0.92] } as const;
export const MUZZLE: V3 = [0, 0.04275, -0.3051];
const SLIDE_TRAVEL = 0.074 * 0.9;
const BACK_END = 0.04;
const HOME_START = 0.13;
const HOME_END = 0.245;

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
export const MUZZLE_IN_WRIST = new THREE.Vector3(MUZZLE[0], MUZZLE[1], MUZZLE[2]).sub(wristG).applyQuaternion(gripInv);
export const BARREL_IN_WRIST = new THREE.Vector3(0, 0, -1).applyQuaternion(gripInv);

const deg = (d: number): number => (d * Math.PI) / 180;
/**
 * Fixed plane for the Ultramag: angled left toward his skull (`YAW_IN`), slightly canted (`CANT`), and held over on its side
 * (`SIDE`) so its wide slide flank, red grip and gloved hand face the camera from the first frame to the last. Every key and
 * the hook vary only pitch about the perpendicular X axis, so twist about the barrel (`gunRoll`) is zero.
 */
const YAW_IN = deg(34);
const CANT = deg(8);
const SIDE = deg(58);
const _base = new THREE.Quaternion()
  .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), YAW_IN))
  .multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), CANT));
const _side = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), SIDE);
const _e = new THREE.Euler();
const _r = new THREE.Quaternion();

/** Gun orientation in view space at `pitch` radians up in its fixed plane, plus recoil `flip` about the gun's own X axis. */
export function pose(pitch: number, out: THREE.Quaternion, flip = 0): THREE.Quaternion {
  out.copy(_base).multiply(_r.setFromEuler(_e.set(pitch, 0, 0))).multiply(_side);
  return flip === 0 ? out : out.multiply(_r.setFromEuler(_e.set(flip, 0, 0)));
}

const v3 = (v: THREE.Vector3): V3 => [v.x, v.y, v.z];

/** Right-hand key holding the Ultramag at `pitch` radians; `at` is palm (or muzzle when `o.muzzle` is set), view space. */
export function gunKey(t: number, at: V3, pitch: number, o: { muzzle?: boolean; trigger?: number; ease?: HandKey['ease'] } = {}): HandKey {
  const q = pose(pitch, new THREE.Quaternion());
  const p = new THREE.Vector3(at[0], at[1], at[2]);
  if (o.muzzle) p.add(new THREE.Vector3(GRIP.contact[0] - MUZZLE[0], GRIP.contact[1] - MUZZLE[1], GRIP.contact[2] - MUZZLE[2]).applyQuaternion(q));
  return {
    t,
    at: { view: v3(p) },
    palm: v3(palmG.clone().applyQuaternion(q)),
    fingers: v3(fingersG.clone().applyQuaternion(q)),
    pose: HANDS.grip,
    trigger: o.trigger ?? 0,
    ease: o.ease ?? 'linear',
  };
}

// ---------------------------------------------------------------------------------------------
// Right hand: Ultramag up from low right -> muzzle 3.0 cm off his skull -> shot -> down and out
// ---------------------------------------------------------------------------------------------

const PITCH_LOW = deg(10);
const PITCH_AIM = deg(22);
const LOW: V3 = [0.24, -0.78, -0.34];
const AIM_VIEW: V3 = [0.01, 0.02, -0.56];

function rise(n: number): HandKey[] {
  const aim = gunKey(CONTACT, AIM_VIEW, PITCH_AIM, { muzzle: true });
  const to = (aim.at as { view: V3 }).view;
  const keys: HandKey[] = [];
  for (let i = 1; i <= n; i++) {
    const u = outQuad(i / n);
    const at: V3 = [LOW[0] + (to[0] - LOW[0]) * u, LOW[1] + (to[1] - LOW[1]) * u, LOW[2] + (to[2] - LOW[2]) * u];
    keys.push(gunKey(RISE + ((CONTACT - RISE) * i) / n, at, PITCH_LOW + (PITCH_AIM - PITCH_LOW) * u, { trigger: 0.25 * u }));
  }
  return keys;
}

const aimPalm = (gunKey(CONTACT, AIM_VIEW, PITCH_AIM, { muzzle: true }).at as { view: V3 }).view;

const right: readonly HandKey[] = [
  gunKey(0, LOW, PITCH_LOW),
  gunKey(RISE, LOW, PITCH_LOW),
  ...rise(4),
  gunKey(KILL, AIM_VIEW, PITCH_AIM, { muzzle: true, trigger: 1, ease: 'in' }),
  gunKey(KILL + 0.12, AIM_VIEW, PITCH_AIM, { muzzle: true, trigger: 1 }),
  gunKey(KILL + 0.22, [aimPalm[0], aimPalm[1] - 0.06, aimPalm[2] + 0.02], PITCH_AIM - deg(6), { ease: 'inOut' }),
  gunKey(DRAW - 0.02, LOW, PITCH_LOW, { ease: 'in' }),
];

// ---------------------------------------------------------------------------------------------
// Left hand: flat palm pinning his back down (he lies face down / prone)
// ---------------------------------------------------------------------------------------------

/** Flat palm pressing his back down: fingers together and gently curved so the glove reads solid, never stiff or splayed. */
const PALM_FLAT = packPose({
  thumb: [0.24, 0.06, 0.1, 0.08],
  index: [0.1, 0.14, 0.08, 0.02],
  middle: [0.12, 0.16, 0.1, 0],
  ring: [0.14, 0.18, 0.1, -0.02],
  pinky: [0.16, 0.2, 0.12, -0.04],
});

const OUT_L: V3 = [-0.26, -0.8, -0.34];
/** On his upper back surface (chest bone axes: -Z is out of his back). */
export const BACK_OFF: V3 = [0, -0.01, -0.03];
const BACK = { on: 'back', off: BACK_OFF } as const;
/** Body-space palm & fingers for a flat left hand pinning his arched prone back when turned by VICTIM_YAW (+1.88 rad). */
const PIN = { palm: [0.06, -0.82, 0.57], fingers: [0.92, 0.06, 0.39] } as const;
const L_OFF_POS = new THREE.Vector3(-0.18, -0.32, -0.42);
const L_OFF_PALM: V3 = [0.08, -0.78, -0.62];
const L_OFF_FINGERS: V3 = [0.18, 0.05, -0.98];
const L_OFF_Q = (() => {
  const z = new THREE.Vector3(-L_OFF_FINGERS[0], -L_OFF_FINGERS[1], -L_OFF_FINGERS[2]).normalize();
  const x = new THREE.Vector3().crossVectors(new THREE.Vector3(...L_OFF_PALM), new THREE.Vector3(...L_OFF_FINGERS));
  x.addScaledVector(z, -x.dot(z)).normalize();
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, new THREE.Vector3().crossVectors(z, x), z));
})();

const left: readonly HandKey[] = [
  { t: 0, at: { view: OUT_L }, palm: [0.2, -0.94, -0.26], fingers: [0.15, -0.2, -0.96], pose: HANDS.relaxed },
  { t: 0.08, at: { view: OUT_L }, palm: [0.2, -0.94, -0.26], fingers: [0.15, -0.2, -0.96], pose: HANDS.open },
  { t: 0.15, at: { view: [-0.2, -0.36, -0.44] }, palm: [0.05, -0.8, -0.6], fingers: [0.2, 0.05, -0.98], pose: HANDS.open, ease: 'out' },
  { t: GRAB, at: BACK, ...PIN, pose: PALM_FLAT, ease: 'out' },
  { t: LET_GO, at: BACK, ...PIN, pose: PALM_FLAT },
  { t: LET_GO + 0.09, at: { view: v3(L_OFF_POS) }, palm: L_OFF_PALM, fingers: L_OFF_FINGERS, pose: HANDS.open, ease: 'out' },
  { t: DRAW - 0.02, at: { view: OUT_L }, palm: [0.2, -0.94, -0.26], fingers: [0.15, -0.2, -0.96], pose: HANDS.relaxed, ease: 'in' },
];

// ---------------------------------------------------------------------------------------------
// Frame hook: muzzle 3.0 cm off his skull along the barrel, recoil, and Ultramag moving parts
// ---------------------------------------------------------------------------------------------

/** Surface target on the right side/temple of his skull (head bone axes, metres from `head` point). */
export const SKULL: V3 = [-0.09, 0.02, -0.02];
/** Metres from muzzle to skull surface at contact and shot (E4: 2 to 4 cm). */
export const GAP = 0.03;
/** Target barrel elevation in the world: level-into-temple so grip + gloved hand sit cleanly in frame and wrist stays relaxed. */
export const ELEV = deg(2);
const KICK = deg(11);
const KICK_BACK = 0.035;
const KICK_TOP = 0.03;
const HELD = 0.06;
const GIVE = 0.12;

const _skull = new THREE.Vector3();
const _muz = new THREE.Vector3();
const _bar = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _aim = new THREE.Quaternion();
const _fix = new THREE.Vector3();
const _backL = new THREE.Vector3();
const _palmOff = new THREE.Vector3();
const _savedL = new THREE.Quaternion();
let hasSavedL = false;
const rest = { slide: 0, weight: 0, hammer: 0, trigger: 0 };

const partsOf = (api: SceneApi): Model['parts'] | undefined => (api.prop('pistol') as Model | undefined)?.parts;

function begin(api: SceneApi): void {
  const parts = partsOf(api);
  rest.slide = parts?.slide?.position.z ?? 0;
  rest.weight = parts?.weight?.position.z ?? 0;
  rest.hammer = parts?.hammer?.rotation.x ?? 0;
  rest.trigger = parts?.trigger?.rotation.x ?? 0;
  _fix.set(0, 0, 0);
  hasSavedL = false;
}

export const held = (t: number): number => inOut(seg(t, RISE + 0.05, CONTACT)) * (1 - inOut(seg(t, KILL + HELD, KILL + HELD + GIVE)));
export const kick = (s: number): number => (s <= 0 ? 0 : s < KICK_TOP ? outQuad(s / KICK_TOP) : Math.exp(-(s - KICK_TOP) / 0.07));

function frame(api: SceneApi, t: number): void {
  // Keep the pinning left hand's orientation smooth after KILL: ragdoll zeroes `root.rotation.y` (`e.yaw` -> 0), which would
  // otherwise twist the `on: 'back'` body-space directions.
  const l = api.hand('L');
  if (api.enemy.alive) {
    if (t >= GRAB) {
      _savedL.copy(l.quaternion);
      hasSavedL = true;
    }
  } else if (hasSavedL && t <= LET_GO + 0.09) {
    const uRel = outQuad(seg(t, LET_GO, LET_GO + 0.09));
    api.toView(victimPoint(api.char, 'back', BACK_OFF, _backL), _backL);
    l.quaternion.copy(_savedL).slerp(L_OFF_Q, uRel);
    _palmOff.copy(PALM_IN_HAND).applyQuaternion(l.quaternion);
    l.position.lerpVectors(_backL, L_OFF_POS, uRel).sub(_palmOff);
  }

  const h = api.hand('R');
  const w = held(t);
  const s = t - KILL;
  if (w > 0) {
    const { camera, viewCamera } = api.ctx.render;
    const up = kick(s);
    const look = _fwd.set(0, 0, -1).applyQuaternion(camera.quaternion).y;
    pose(ELEV - Math.asin(Math.max(-1, Math.min(1, look))), _aim, KICK * up).premultiply(viewCamera.quaternion).multiply(gripQ);
    h.quaternion.slerp(_aim, w);
    if (s < 0 && api.enemy.alive) {
      api.toView(victimPoint(api.char, 'head', SKULL, _skull), _skull);
      _muz.copy(MUZZLE_IN_WRIST).applyQuaternion(h.quaternion).add(h.position);
      _bar.copy(BARREL_IN_WRIST).applyQuaternion(h.quaternion);
      _fix.copy(_skull).addScaledVector(_bar, -GAP).sub(_muz);
      h.position.addScaledVector(_fix, w);
    } else {
      _bar.copy(BARREL_IN_WRIST).applyQuaternion(h.quaternion);
      h.position.addScaledVector(_fix, w).addScaledVector(_bar, -KICK_BACK * up * w);
    }
  }
  const parts = partsOf(api);
  if (!parts) return;
  const back = s > 0 ? outQuad(seg(s, 0.004, BACK_END)) * (1 - inOut(seg(s, HOME_START, HOME_END))) : 0;
  if (parts.slide) parts.slide.position.z = rest.slide + back * SLIDE_TRAVEL;
  if (parts.weight) parts.weight.position.z = rest.weight - back * 0.026 * 0.9;
  if (parts.hammer) parts.hammer.rotation.x = rest.hammer + back * 0.42;
  if (parts.trigger) parts.trigger.rotation.x = rest.trigger - (s > -0.03 && s < 0.14 ? 0.36 : 0);
}

const _at = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _vel = new THREE.Vector3();

/** The `shot` cue: flash, light and ejected pistol casing at his skull where the muzzle sits (world). */
function cue(api: SceneApi, name: string): void {
  if (name !== 'shot') return;
  const { ctx } = api;
  victimPoint(api.char, 'head', SKULL, _at);
  victimPoint(api.char, 'head', undefined, _dir).sub(_at);
  if (_dir.lengthSq() < 1e-6) _dir.set(0, -1, 0);
  else _dir.normalize();
  ctx.fx.muzzleFlash(_at, _dir, 'revolver');
  ctx.render.lights.flash(_at, 0xffb060, 9, 5, 0.07);
  const yaw = ctx.player.yaw;
  _vel.set(Math.cos(yaw) * 2.2, 1.5, -Math.sin(yaw) * 2.2);
  ctx.fx.shellCasing(_at, _vel, 'pistol');
}

// ---------------------------------------------------------------------------------------------
// The scene
// ---------------------------------------------------------------------------------------------

const DIP = -0.12;

const scene: ExecScene = {
  id: 'floorPistol',
  bodies: ['floor'],
  length: LENGTH,
  fov: 80,
  killAt: KILL,
  drawAt: DRAW,
  framing: {
    floor: { dist: 0.6, aim: 'head', drop: DROP },
  },
  allowed: f => f.headWhole,
  // Zero offset at 0.20 s (S2), gentle dip during aim so skull + Ultramag + left hand all read cleanly, then smoothly rise
  // back to standing eye height (`drop: -DROP`) and level pitch by the end (E3).
  camera: [
    { t: 0.2, pitch: 0, drop: 0 },
    { t: 0.48, pitch: DIP, drop: 0 },
    { t: KILL + 0.15, pitch: DIP, drop: 0 },
    { t: LENGTH - 0.03, pitch: 0, drop: -DROP },
  ],
  left,
  right,
  props: [{ t: 0.01, prop: 'pistol', hand: 'R', show: true }],
  victim: [
    { t: 0.2, shape: { tremble: 1.6 }, rate: 14, yaw: VICTIM_YAW },
    { t: 0.5, shape: { tremble: 2.2 }, rate: 18, yaw: VICTIM_YAW },
  ],
  cues: [
    { t: 0.05, say: 'victim' },
    { t: GRAB, sound: 'gear_rustle', at: 'back' },
    { t: RISE, sound: 'weapon_draw', at: 'back' },
    { t: CONTACT, sound: 'vox_pain', at: 'head', pitch: 1.12, volume: 0.7 },
    { t: KILL, sound: 'ultramag_shot', at: 'head' },
    { t: KILL, kick: [-0.05, 0] },
    { t: KILL, shake: 0.3 },
    { t: KILL, call: 'shot' },
  ],
  // Downward bullet into his skull, health + 60 so the head bursts cleanly on the floor.
  kill: { type: 'bullet', region: 'head', at: 'head', dir: [0.3, -0.82, 0.48], force: 25, over: 60 },
  contact: { t: CONTACT + 0.01, at: 'head', off: SKULL, prop: 'pistol', socket: 'muzzle' },
  hooks: { begin, frame, cue },
};

export default scene;
