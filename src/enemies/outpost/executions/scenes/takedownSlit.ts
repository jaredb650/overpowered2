/**
 * Rear knife takedown B — "throat slit" (1.40 s, `back` body):
 *   - 0.00–0.18: Player glides 0.45 m behind him, 0.18 m to his left (`side: -0.18`), gun goes down, right hand draws
 *     the Shiv low in forward grip (`gripR`, blade out thumb side, cutting edge facing back into his throat).
 *   - 0.15–0.30: Left hand reaches over his left shoulder and around his head, clamping onto his forehead / helmet brow
 *     with spread fingers and yanking his head back ~30° so his chin rises and his throat stretches exposed.
 *   - 0.30–0.48: Right hand swings cleanly around the right side of his neck (well clear of helmet & jaw) and places the
 *     level blade under his jaw with the cutting edge pressed against the far (his left) side of his throat; brief coil.
 *   - 0.48–0.62: One hard horizontal draw cut across the entire throat from his left to his right, wrist leading and
 *     following through ~15 cm past his right side. Fatal kill at 0.56 (`TAKEDOWN` reward, silenced, `cutLine`, and
 *     3-pulse arterial `throatSpray` forward & downward away from camera).
 *   - 0.62–1.00: Left hand keeps his head while right hand drops low; he chokes, clutches his throat (squeezing spray
 *     between fingers), knees buckle, lowered down and to player's left while camera follows down 0.15 m.
 *   - 1.00–1.40: Ragdoll handoff at 1.00 (no throw, slumps sideways to player's left while spray pumps briefly), left hand
 *     releases, knife stowed, player's gun back up by 1.40 (`drawAt: 1.24`).
 *
 * Fixed-plane draw cut (`pose(yaw, out)`): every right-hand key and `hooks.frame` share one fixed plane (`_base`) and
 * side roll (`_side`) and vary only `yaw` about the perpendicular Y axis, so twist about the blade (`gunRoll`) stays < 1°.
 */
import * as THREE from 'three';
import { packPose } from '../../../../weapons/viewmodels/arms';
import { inOut, inQuad, outQuad, seg } from '../../../../weapons/viewmodels/curves';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import { victimPoint, type ExecScene, type HandKey, type SceneApi, type V3 } from '../scene';

// ---------------------------------------------------------------------------------------------
// Times (seconds from the start)
// ---------------------------------------------------------------------------------------------

/** Left hand begins reaching over his left shoulder. */
export const REACH_L = 0.15;
/** Player glide settles behind his left shoulder (`GLIDE_TAKEDOWN`). */
export const GLIDE = 0.18;
/** Left palm locks onto his forehead / helmet brow and yanks his head back ~30°. */
export const GRAB = 0.30;
/** Right hand swings clear around the right side of his neck at throat height. */
export const AROUND = 0.37;
/** Blade slides level under his jaw, edge touching the far (his left) side of his throat. */
export const PLACE = 0.43;
/** End of the coiled wind-up beat: the hard horizontal draw cut launches here. */
export const WINDUP = 0.48;
/** Fatal throat slit confirmation (`killAt`): reward + silence + `throatSpray` while he stays animated. */
export const KILL = 0.56;
/** Draw cut finishes ~15 cm past his right side; right hand begins dropping away low. */
export const SLIT_END = 0.62;
/** Ragdoll handoff (`ragdollAt`): knees buckled & lowered left, slumps sideways into ragdoll (no fling). */
export const RAGDOLL = 1.00;
/** Both hands off screen and knife stowed; player's weapon starts back up. */
export const DRAW = 1.24;
export const LENGTH = 1.40;

// ---------------------------------------------------------------------------------------------
// The Shiv in the hand (models/knife.ts: default forward grip `gripR`, guard and tip;
// takedownSlit.test.ts holds these to the real model)
// ---------------------------------------------------------------------------------------------

export const GRIP = { contact: [0.0135, -0.002, 0.004], side: [0, 0, 1], fingers: [-0.32, -0.95, 0] } as const;
/** Front face of the guard and blade tip in knife local space (metres, along -Z). */
export const GUARD_Z = -0.062;
export const TIP_Z = -0.238;
export const BLADE_LEN = GUARD_Z - TIP_Z;

/** `gripR` socket frame in Shiv space (same construction as `Model.hand`). */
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

/** Guard front, blade tip, and blade axis (-Z) seen from the wrist: used by `hooks.frame` for exact throat tracking. */
export const GUARD_IN_WRIST = new THREE.Vector3(0, 0, GUARD_Z).sub(wristG).applyQuaternion(gripInv);
export const TIP_IN_WRIST = new THREE.Vector3(0, 0, TIP_Z).sub(wristG).applyQuaternion(gripInv);
export const BLADE_IN_WRIST = new THREE.Vector3(0, 0, -1).applyQuaternion(gripInv);

const deg = (d: number): number => (d * Math.PI) / 180;

/**
 * Fixed horizontal draw-cut plane: slight downward tilt (`PLANE_TILT`) keeps the blade level under his tilted-back jaw,
 * and fixed side roll (`SIDE_ROLL`) turns the cutting edge (`-Y_knife`) backward into his throat (`+Z_view`) while
 * keeping right wrist bend comfortably under 30°. Every key and hook vary only `yaw` about the perpendicular Y axis,
 * so twist about the blade (`gunRoll`) stays near 0°.
 */
const PLANE_TILT = deg(-4);
const SIDE_ROLL = deg(-130);
const _base = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), PLANE_TILT);
const _side = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), SIDE_ROLL);
const _ry = new THREE.Quaternion();
const _yAxis = new THREE.Vector3(0, 1, 0);

/** Knife orientation in view space at `yaw` radians around the fixed draw-cut plane (zero twist about the blade). */
export function pose(yaw: number, out: THREE.Quaternion): THREE.Quaternion {
  return out.copy(_base).multiply(_ry.setFromAxisAngle(_yAxis, yaw)).multiply(_side);
}

const v3 = (v: THREE.Vector3): V3 => [v.x, v.y, v.z];

/** Right-hand key holding the Shiv at `yaw` radians in its fixed horizontal draw plane, palm at `at` (view space). */
export function knifeKey(t: number, at: V3, yaw: number, ease: HandKey['ease'] = 'linear'): HandKey {
  const q = pose(yaw, new THREE.Quaternion());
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
// Right hand: low draw -> around right side of neck -> under jaw -> wind-up -> hard draw slit
// -> follow-through 15 cm past right side -> drop away low -> stowed before DRAW
// ---------------------------------------------------------------------------------------------

const YAW_LOW = deg(54);
const YAW_READY = deg(56);
const YAW_GRAB = deg(64);
const YAW_AROUND = deg(76);
const YAW_PLACE = deg(92);
const YAW_WIND = deg(95);
const YAW_MID = deg(81);
const YAW_FOLLOW = deg(68);
const YAW_DROP = deg(60);

const LOW_R: V3 = [0.34, -0.56, -0.34];
const READY_R: V3 = [0.34, -0.26, -0.30];
const AROUND_R: V3 = [0.38, 0.00, -0.44];
const PLACE_R: V3 = [0.22, 0.01, -0.50];
const MID_R: V3 = [0.31, -0.02, -0.44];
const FOLLOW_R: V3 = [0.40, -0.06, -0.34];
const DROP_R: V3 = [0.34, -0.34, -0.30];

const right: readonly HandKey[] = [
  knifeKey(0, LOW_R, YAW_LOW),
  knifeKey(0.10, [0.34, -0.48, -0.30], YAW_LOW, 'out'),
  knifeKey(GLIDE, READY_R, YAW_READY, 'out'),
  knifeKey(GRAB, [0.38, -0.14, -0.36], YAW_GRAB, 'inOut'),
  knifeKey(AROUND, AROUND_R, YAW_AROUND, 'out'),
  knifeKey(PLACE, PLACE_R, YAW_PLACE, 'inOut'),
  knifeKey(WINDUP, PLACE_R, YAW_WIND, 'linear'),
  knifeKey(KILL, MID_R, YAW_MID, 'in'),
  knifeKey(SLIT_END, FOLLOW_R, YAW_FOLLOW, 'out'),
  knifeKey(SLIT_END + 0.04, [0.40, -0.10, -0.33], YAW_FOLLOW, 'out'),
  knifeKey(0.78, DROP_R, YAW_DROP, 'inOut'),
  knifeKey(0.96, [0.34, -0.54, -0.30], YAW_LOW, 'in'),
  knifeKey(DRAW - 0.04, LOW_R, YAW_LOW, 'in'),
];

// ---------------------------------------------------------------------------------------------
// Left hand: over left shoulder -> forehead/helmet brow clamp -> pulls head back ~30° -> holds
// through slit and left-downward collapse -> releases at RAGDOLL -> off screen before DRAW
// ---------------------------------------------------------------------------------------------

/** Spread, slightly cupped fingers clamping his forehead / helmet brow from the front. */
const BROW_GRIP = packPose({
  thumb: [0.32, 0.14, 0.18, 0.12],
  index: [0.20, 0.26, 0.18, 0.14],
  middle: [0.22, 0.28, 0.20, 0.04],
  ring: [0.24, 0.30, 0.22, -0.06],
  pinky: [0.28, 0.34, 0.24, -0.16],
});

const OUT_L: V3 = [-0.28, -0.74, -0.32];
/** Front-left forehead / helmet brow anchor in `HB.head` bone axes (skull centre +0.09 Y, +0.015 Z). */
export const BROW_OFF: V3 = [0.048, 0.028, 0.092];
const BROW_ANCHOR = { on: 'head', off: BROW_OFF } as const;
/**
 * Palm faces backward/slightly downward into his tilted-back brow (`-Z_body, -Y_body`); fingers wrap rightward
 * across his forehead (`-X_body, +Z_body`) so thumb sits naturally along the top brow and `wristL` stays < 25 deg.
 */
const BROW_DIR = { palm: [-0.56, -0.36, -0.74], fingers: [-0.70, 0.28, 0.66] } as const;
/** Matching view-space directions for the release right at `RAGDOLL` (so `e.yaw` reset on ragdoll kill never flips wristL). */
const RELEASE_VIEW_DIR = { palm: [0.54, -0.32, 0.78], fingers: [0.66, 0.34, -0.67] } as const;

const left: readonly HandKey[] = [
  { t: 0, at: { view: OUT_L }, palm: [0.35, -0.15, -0.92], fingers: [0.25, 0.85, -0.45], pose: HANDS.relaxed },
  { t: REACH_L, at: { view: [-0.26, -0.48, -0.32] }, palm: [0.35, -0.15, -0.92], fingers: [0.28, 0.82, -0.49], pose: HANDS.open, ease: 'out' },
  // Arcs cleanly over his left shoulder and outside the left side of his helmet before clamping onto his forehead.
  { t: 0.22, at: { view: [-0.16, 0.10, -0.36] }, palm: [0.56, -0.26, 0.79], fingers: [0.68, 0.30, -0.67], pose: HANDS.open, ease: 'inOut' },
  { t: GRAB, at: BROW_ANCHOR, ...BROW_DIR, pose: BROW_GRIP, ease: 'out' },
  // Holds tight on his forehead through placement, slit, choking, and knee buckle right up to ragdoll handoff.
  { t: RAGDOLL - 0.04, at: BROW_ANCHOR, ...BROW_DIR, pose: BROW_GRIP },
  // Peels open off his brow right at RAGDOLL (view key so post-kill e.yaw reset never affects left hand), then drops off by DRAW.
  { t: RAGDOLL, at: { view: [-0.10, 0.04, -0.40] }, ...RELEASE_VIEW_DIR, pose: HANDS.open, ease: 'out' },
  { t: RAGDOLL + 0.10, at: { view: [-0.20, -0.24, -0.34] }, palm: [0.44, -0.22, 0.87], fingers: [0.52, 0.50, -0.69], pose: HANDS.open, ease: 'inOut' },
  { t: DRAW - 0.02, at: { view: OUT_L }, palm: [0.35, -0.15, -0.92], fingers: [0.25, 0.85, -0.45], pose: HANDS.relaxed, ease: 'in' },
];

// ---------------------------------------------------------------------------------------------
// Gore plane & spray directions (in his body axes: +X his left, +Y up, +Z his front away from camera)
// ---------------------------------------------------------------------------------------------

/** Slight tilt matching the horizontal draw plane across his throat (unit length). */
export const CUT_NORMAL: V3 = [0, 1, 0];
/** Forward (+Z, away from camera behind him) and downward (-Y), slightly left (+X) so arterial fan arcs cleanly ahead. */
export const SPRAY_DIR: V3 = [0.1, -0.35, 1.0];

// ---------------------------------------------------------------------------------------------
// Frame hook: exact blade tip & edge tracking around right side of neck, under jaw, and across throat
// ---------------------------------------------------------------------------------------------

/**
 * Tip offset from `throat` in `HB.neck` bone axes at `WINDUP` (`0.48`):
 *   - `+X` = +0.105 m (4.5 cm past the left edge of his 6 cm-radius neck, gleaming clearly past his left cheek)
 *   - `+Y` = +0.016 m (level right under his tilted-up jawline, clear of collar/backpack)
 *   - `+Z` = +0.032 m (cutting edge sits ~1.4 cm behind blade centreline, kissing the front skin of his throat)
 */
export const SLIT_CONTACT_OFF: V3 = [0.105, 0.016, 0.032];

/** Blade yaw in the fixed draw plane at `t` (zero twist about the blade). */
export function bladeYaw(t: number): number {
  if (t <= AROUND) return YAW_AROUND;
  if (t <= PLACE) return YAW_AROUND + (YAW_PLACE - YAW_AROUND) * inOut(seg(t, AROUND, PLACE));
  if (t <= WINDUP) return YAW_PLACE + (YAW_WIND - YAW_PLACE) * seg(t, PLACE, WINDUP);
  if (t <= SLIT_END) {
    const u = seg(t, WINDUP, SLIT_END);
    const s = 0.72 * inOut(u) + 0.28 * inQuad(u);
    return YAW_WIND + (YAW_FOLLOW - YAW_WIND) * s;
  }
  return YAW_FOLLOW;
}

/**
 * Desired blade tip offset from `throat` in `HB.neck` bone axes at `t` (metres):
 *   - `<= AROUND`: wide outside his right neck/cheek (`x = -0.140`, guard well outside right shoulder) and forward (`z = +0.095`)
 *     so the entire blade swings around the right side of his neck with zero helmet/jaw/backpack overlap.
 *   - `AROUND -> PLACE`: slides horizontally in front of his throat under his jaw (`x: -0.140 -> +0.105`, `z: +0.095 -> +0.038`).
 *   - `PLACE -> WINDUP`: presses edge snugly against the far (his left) side of his throat (`z: +0.038 -> +0.032`) with a
 *     small coiled tension load before the draw cut.
 *   - `WINDUP -> SLIT_END`: hard draw cut from his left (`+0.105`) all the way across his throat and >15 cm past his right
 *     side (`x = -0.215`, 15.5 cm past his `-0.06` right neck edge!).
 */
export function tipOffset(t: number, out: THREE.Vector3): THREE.Vector3 {
  if (t <= AROUND) return out.set(-0.140, 0.012, 0.095);
  if (t <= PLACE) {
    const u = inOut(seg(t, AROUND, PLACE));
    return out.set(-0.140 + 0.245 * u, 0.012 + 0.004 * u, 0.095 - 0.057 * u);
  }
  if (t <= WINDUP) {
    const u = seg(t, PLACE, WINDUP);
    return out.set(0.105, 0.016, 0.038 - 0.006 * u);
  }
  if (t <= SLIT_END) {
    const u = seg(t, WINDUP, SLIT_END);
    // Crisp draw curve: accelerates cleanly across the throat and snaps through past his right side.
    const s = 0.72 * inOut(u) + 0.28 * inQuad(u);
    const x = 0.105 + (-0.215 - 0.105) * s;
    const y = 0.016 - 0.020 * s;
    // Hugs the front curve of his neck through mid-cut, then pulls back cleanly as the blade clears his right side.
    const z = 0.032 - 0.006 * Math.sin(s * Math.PI) - 0.044 * s * s;
    return out.set(x, y, z);
  }
  return out.set(-0.215, -0.004, -0.012);
}

/** Weight [0..1] of the throat-tracking hook on the right hand: eases in around the neck, full through slit & follow-through. */
export const held = (t: number): number =>
  inOut(seg(t, GRAB + 0.01, AROUND - 0.01)) * (1 - inOut(seg(t, SLIT_END + 0.02, SLIT_END + 0.14)));

const _off = new THREE.Vector3();
const _target = new THREE.Vector3();
const _tip = new THREE.Vector3();
const _fix = new THREE.Vector3();
const _aim = new THREE.Quaternion();
const _palm = new THREE.Vector3();
const _offArr: [number, number, number] = [0, 0, 0];

function begin(): void {
  _fix.set(0, 0, 0);
}

function frame(api: SceneApi, t: number): void {
  const w = held(t);
  if (w <= 0) return;
  const r = api.hand('R');
  const { viewCamera } = api.ctx.render;
  pose(bladeYaw(t), _aim).premultiply(viewCamera.quaternion).multiply(gripQ);
  r.quaternion.slerp(_aim, w);
  if (api.enemy.alive) {
    tipOffset(t, _off);
    _offArr[0] = _off.x;
    _offArr[1] = _off.y;
    _offArr[2] = _off.z;
    api.toView(victimPoint(api.char, 'throat', _offArr, _target), _target);
    _tip.copy(TIP_IN_WRIST).applyQuaternion(r.quaternion).add(r.position);
    _fix.subVectors(_target, _tip);
    r.position.addScaledVector(_fix, w);
  } else {
    r.position.addScaledVector(_fix, w);
  }
  // Keep palm comfortably inside REACH (0.69 m) on every archetype / stair angle so sleeve end never enters view.
  _palm.copy(PALM_IN_HAND).applyQuaternion(r.quaternion).add(r.position);
  const d = _palm.length();
  if (d > 0.65) {
    const scale = 0.65 / d;
    r.position.addScaledVector(_palm, scale - 1);
  }
}

function cue(api: SceneApi, name: string): void {
  if (name === 'cut') {
    api.cutLine({ at: 'throat', normal: CUT_NORMAL });
  } else if (name === 'spray') {
    api.throatSpray(SPRAY_DIR);
  }
}

// ---------------------------------------------------------------------------------------------
// Victim postures (elbows always tucked down, flare: 0, never scarecrow!)
// ---------------------------------------------------------------------------------------------

/** Startled hands reaching up in front of his chin/brow toward the clamping hand, elbows tucked cleanly below shoulders (`flare: 0`). */
const HANDS_HEAD = { hands: 1, x: -0.18, y: 0.04, z: 0.28, flare: 0 } as const;
/** Hands clutching his slashed throat (within `clutchReach = 0.14 m` so arterial spray squeezes between his fingers!). */
const HANDS_THROAT = { hands: 1, x: -0.24, y: 0.06, z: 0.22, flare: 0 } as const;

// ---------------------------------------------------------------------------------------------
// The scene
// ---------------------------------------------------------------------------------------------

const scene: ExecScene = {
  id: 'takedownSlit',
  smooth: true,
  takedown: true,
  bodies: ['back'],
  length: LENGTH,
  fov: 78,
  killAt: KILL,
  ragdollAt: RAGDOLL,
  drawAt: DRAW,
  framing: {
    // Behind his left shoulder (`side: -0.18` = 18 cm to victim's left), looking cleanly past the left side of his head at his throat.
    back: { dist: 0.45, side: -0.18, aim: 'throat', drop: 0.02 },
  },
  // Backplate clips the camera and exposes the arm stump on Brutes (owner 2026-12-06; also gated in targets.ts `NEVER_TAKEDOWN`).
  allowed: f => f.type !== 'brute',
  // Zero offset at GLIDE (0.18 s) so framingError stays 0 deg; subtle upward tilt as chin lifts, crisp 1 cm jolt at slit,
  // follows down 0.15 m as his knees buckle and he is lowered left (pitch up slightly so head stays centered & sleeve stays off-screen),
  // then eases back to normal by LENGTH.
  camera: [
    { t: GLIDE, yaw: 0, pitch: 0, drop: 0 },
    { t: GRAB, yaw: 0, pitch: 0.04, drop: 0.01, ease: 'out' },
    { t: WINDUP, yaw: 0.035, pitch: 0.056, drop: -0.011 },
    { t: KILL, yaw: -0.024, pitch: 0.02, drop: 0.02, ease: 'in' },
    { t: SLIT_END, yaw: -0.053, pitch: 0.01, drop: 0.03, ease: 'out' },
    { t: 0.94, yaw: 0.035, pitch: 0.06, drop: 0.15, ease: 'inOut' },
    { t: LENGTH - 0.04, yaw: 0, pitch: 0, drop: 0, ease: 'inOut' },
  ],
  left,
  right,
  props: [
    { t: 0.01, prop: 'knife', hand: 'R', show: true },
    { t: DRAW - 0.02, prop: 'knife', hand: 'R', show: false },
  ],
  victim: [
    // Unaware & stationary through glide.
    { t: GLIDE, shape: { bend: 0, head: 0, tremble: 0 }, rate: 10 },
    // Left hand grabs brow and yanks head back hard (~35°, head: -0.72, bend: -0.16), slight right roll (+0.10) opens his left throat to camera.
    { t: 0.22, shape: { ...HANDS_HEAD, bend: -0.09, head: -0.44, roll: 0.06, tremble: 1.4 }, rate: 18 },
    { t: GRAB, shape: { ...HANDS_HEAD, bend: -0.16, head: -0.72, roll: 0.10, tremble: 1.8 }, rate: 22 },
    // Frozen, chin high, throat stretched tight as steel touches under his jaw.
    { t: WINDUP, shape: { ...HANDS_HEAD, bend: -0.16, head: -0.72, roll: 0.10, tremble: 2.0 }, rate: 14 },
    // Jolts on the draw slit; both hands snap to clutch his cut throat.
    { t: KILL - 0.02, shape: { ...HANDS_THROAT, bend: -0.18, head: -0.74, roll: -0.04, tremble: 2.6 }, rate: 24 },
    // Chokes, clutches throat, knees buckle (`drop`, `brace`), lowered down and to player's left (`sway > 0`, `roll < 0`) while left hand holds brow back.
    { t: SLIT_END + 0.02, shape: { ...HANDS_THROAT, drop: 0.14, brace: 0.55, sway: 0.055, roll: -0.22, bend: -0.04, head: -0.34, pump: 0.45, tremble: 2.2 }, rate: 9 },
    // Settled slumped left-leaning pose before `ROOT_STILL` (0.90..1.00) so ragdoll handoff at 1.00 has minimal jump and brow stays close to player.
    { t: 0.86, shape: { ...HANDS_THROAT, drop: 0.16, brace: 0.60, sway: 0.06, roll: -0.26, bend: -0.02, head: -0.30, pump: 0.25, tremble: 1.1 }, rate: 10 },
  ],
  cues: [
    // 0.00–0.18: quiet cloth rustle closing in behind him.
    { t: 0.06, sound: 'ragdoll_rustle', at: 'back', volume: 0.72 },
    // 0.15–0.30: sharp muffled gasp + pulled 3 cm forward feel as forehead is clamped and yanked back.
    { t: 0.22, sound: 'exec_takedown_gasp', at: 'head', volume: 0.92 },
    { t: 0.22, fov: [-2.2, 0.25] },
    // 0.30–0.48: quiet metal touch / blade scrape under his jaw.
    { t: PLACE, sound: 'katana_tap', at: 'throat', volume: 0.55, pitch: 1.15 },
    // 0.48–0.62: wet throat slash + dark arterial cut line + 3-pulse forward/downward throat spray + small 1 cm jolt.
    { t: WINDUP + 0.02, sound: 'exec_takedown_slit', at: 'throat', volume: 1.0 },
    { t: KILL - 0.02, call: 'cut' },
    { t: KILL, call: 'spray' },
    { t: KILL, sound: 'blood_spray_short', at: 'throat', volume: 0.65 },
    { t: KILL, mark: 'collar', severity: 0.75, type: 'slash' },
    { t: KILL, kick: [0.02, -0.015] },
    { t: KILL, shake: 0.16 },
    // 0.62–1.00: choking gurgle and bleed gush while knees buckle and he sinks left.
    { t: 0.66, sound: 'exec_takedown_gurgle', at: 'head', volume: 0.95 },
    { t: 0.72, sound: 'exec_bleed_gush', at: 'throat', volume: 0.80 },
    // 1.00–1.40: soft thud as slumped body settles on the floor.
    { t: 1.18, sound: 'ragdoll_impact_soft', at: 'hips', volume: 0.75 },
  ],
  // Fatal throat slash at ragdollAt (1.00): gentle sideways slump to player's left (+X in his body axes), ZERO throw/fling!
  kill: {
    type: 'slash',
    region: 'chest',
    at: 'throat',
    dir: [0.85, -0.35, 0.25],
    force: 5,
    over: 50,
  },
  contact: { t: WINDUP, at: 'throat', off: SLIT_CONTACT_OFF, prop: 'knife', socket: 'muzzle' },
  hooks: { begin, frame, cue },
};

export default scene;
