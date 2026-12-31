/**
 * Execution `pistol` (stage B, docs/proposals/executions-build.md 8.2): the left hand shuts on his collar and yanks him in,
 * the right brings the Ultramag up from low right to under his jaw, and the shot goes up through his skull. 1.25 s, both for
 * a man on his feet and one on his knees. docs/notes/executions.md, "Stage B: the pistol".
 *
 * How it is made, for the scenes that copy it:
 *
 *   The gun hand is keyed on the screen (`view` keys), not on him. A prop rides its hand rigidly, so the hand that puts a
 *   muzzle on a point of him is found from the gun: the palm is where the gun's grip is when its muzzle is there. `gunKey`
 *   does that sum from the grip socket's numbers (GRIP, MUZZLE: the Ultramag's own, checked against the model in the test).
 *
 *   The keys alone cannot hold a muzzle to 1.5 cm on a head that trembles, on a tall man, a short one and one a step up, and
 *   one set of keys serves a man on his feet and one on his knees, seen from different heights. So `hooks.frame` finishes the
 *   hand: from the contact to just after the kill it turns the gun so the barrel is `ELEV` up in the world (pitch only), finds
 *   his jaw this frame and moves the wrist so the muzzle is `GAP` short of it along the barrel, then adds the kick. The keys
 *   say how the gun is held and roughly where; the hook makes the contact exact.
 *
 *   The gun never rolls: every key, and the hook's own turn, is the same gun turned about its own side-to-side axis only
 *   (`pose(pitch)`), so it rises and tips up. Keys are close together in angle (under 25 degrees), because the core blends
 *   key directions in a straight line, and a wide blend would lean the gun a little on the way.
 *
 *   He is 0.4 m from the lens and the Ultramag is 0.37 m from palm to muzzle, so a gun under his chin has its hand at the
 *   height of his belly, below the picture. The camera therefore rises over him and dips as the gun comes up (`camera` keys),
 *   which puts his chin in the upper middle of the screen and the hand on the grip in the lower part of it.
 */
import * as THREE from 'three';
import { inOut, outQuad, seg } from '../../../../weapons/viewmodels/curves';
import type { Model } from '../../../../weapons/viewmodels/kit/model';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import { victimPoint, type ExecScene, type HandKey, type SceneApi, type V3 } from '../scene';
import { kick } from './pistolMotion';

export { kick };

// ---------------------------------------------------------------------------------------------
// Times (seconds from the start)
// ---------------------------------------------------------------------------------------------

/** The left hand shuts on his collar; the yank runs from here to `YANKED`. */
export const GRAB = 0.2;
const YANKED = 0.3;
/** The gun starts up from low right, and its muzzle is under his jaw. */
const RISE = 0.3;
export const CONTACT = 0.55;
/** The shot and the kill. */
export const KILL = 0.7;
/** The left hand lets go of him. */
export const LET_GO = 0.85;
const DRAW = 1.1;
const LENGTH = 1.25;
/** Metres he is yanked toward the player. */
export const YANK = 0.12;

// ---------------------------------------------------------------------------------------------
// The Ultramag in the hand (weapons/viewmodels/models/ultramag.ts: its `gripR` socket and its muzzle, in the model's own
// space, metres; pistol.test.ts holds these to the model)
// ---------------------------------------------------------------------------------------------

export const GRIP = { contact: [0.0216, -0.063, 0.0693], side: [0, -0.96, 0.27], fingers: [-0.3, -0.25, -0.92] } as const;
export const MUZZLE: V3 = [0, 0.04275, -0.3051];
/** The slide's travel, and the fire cycle's times after the shot (the gun's own clip): back, hang, home. */
const SLIDE_TRAVEL = 0.074 * 0.9;
const BACK_END = 0.036;
const HOME_START = 0.125;
const HOME_END = 0.215;

/** The grip socket's frame in the gun (as `Model.hand` builds it): the wrist's turn, and where the wrist sits. */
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
/** The way the palm faces and the fingers point, in the gun's space. */
const palmG = new THREE.Vector3(0, -1, 0).applyQuaternion(gripQ);
const fingersG = new THREE.Vector3(0, 0, -1).applyQuaternion(gripQ);
/** The muzzle and the barrel's line seen from the wrist: what the frame hook needs to put the muzzle on him. */
export const MUZZLE_IN_WRIST = new THREE.Vector3(MUZZLE[0], MUZZLE[1], MUZZLE[2]).sub(wristG).applyQuaternion(gripQ.clone().invert());
export const BARREL_IN_WRIST = new THREE.Vector3(0, 0, -1).applyQuaternion(gripQ.clone().invert());

/** Radians the gun leans to the left on the screen, the same in every key: the hand sits right of the muzzle. */
const CANT = 0.12;
/**
 * Radians the gun is held over on its side, about its own barrel, the same in every key: its top to the player's left, its
 * grip and the hand to the right. Held upright, the player looks down onto the top of the slide and the hand is behind the
 * gun: a thin stick. On its side the slide's flank, the grip and the fingers round it face the lens. It is how the gun is
 * held from the first frame to the last, so nothing rolls on the way.
 */
const SIDE = (70 * Math.PI) / 180;
const _e = new THREE.Euler();
const _r = new THREE.Quaternion();
const _lean = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), CANT);
const _side = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), SIDE);
/**
 * The gun's turn in view space with its barrel `pitch` radians up from straight ahead, and `flip` radians of kick about the
 * gun's own side-to-side axis (the muzzle toward its sights). Only these two angles ever change, and both turn the barrel
 * without turning the gun about it.
 */
function pose(pitch: number, out: THREE.Quaternion, flip = 0): THREE.Quaternion {
  out.copy(_lean).multiply(_r.setFromEuler(_e.set(pitch, 0, 0))).multiply(_side);
  return flip === 0 ? out : out.multiply(_r.setFromEuler(_e.set(flip, 0, 0)));
}

const v3 = (v: THREE.Vector3): V3 => [v.x, v.y, v.z];

/**
 * A right-hand key holding the gun with its barrel `pitch` radians up. `at` is where the palm goes, or with `muzzle` set,
 * where the muzzle goes (view space, metres): the palm is then found from the gun.
 */
export function gunKey(t: number, at: V3, pitch: number, o: { muzzle?: boolean; trigger?: number; ease?: HandKey['ease'] } = {}): HandKey {
  const q = pose(pitch, new THREE.Quaternion());
  const p = new THREE.Vector3(at[0], at[1], at[2]);
  if (o.muzzle) p.add(new THREE.Vector3(GRIP.contact[0] - MUZZLE[0], GRIP.contact[1] - MUZZLE[1], GRIP.contact[2] - MUZZLE[2]).applyQuaternion(q));
  return {
    t, at: { view: v3(p) }, palm: v3(palmG.clone().applyQuaternion(q)), fingers: v3(fingersG.clone().applyQuaternion(q)),
    pose: HANDS.grip, trigger: o.trigger ?? 0, ease: o.ease ?? 'linear',
  };
}

// ---------------------------------------------------------------------------------------------
// The right hand: the gun
// ---------------------------------------------------------------------------------------------

const deg = (d: number): number => (d * Math.PI) / 180;
/**
 * Barrel pitch, radians up from straight ahead on the screen: held low out of shot, and under his jaw as the keys have it
 * (a man on his feet; the frame hook turns it to `ELEV` in the world for whoever he is).
 */
const PITCH_LOW = deg(70);
const PITCH_JAW = deg(96);
/** Where the palm waits low right, out of shot, and where the muzzle is meant to end up (the frame hook finds his jaw). */
const LOW: V3 = [0.2, -0.86, -0.42];
const JAW_VIEW: V3 = [0.005, 0.1, -0.42];

/** The rise: `n` keys from the low hold to the jaw, the elbow leading out before the palm comes in. */
function rise(n: number): HandKey[] {
  const jaw = gunKey(CONTACT, JAW_VIEW, PITCH_JAW, { muzzle: true });
  const to = (jaw.at as { view: V3 }).view;
  const keys: HandKey[] = [];
  for (let i = 1; i <= n; i++) {
    const u = inOut(i / n);
    const at: V3 = [LOW[0] + (to[0] - LOW[0]) * u + 0.16 * u * (1 - u), LOW[1] + (to[1] - LOW[1]) * u, LOW[2] + (to[2] - LOW[2]) * u];
    keys.push(gunKey(RISE + ((CONTACT - RISE) * i) / n, at, PITCH_LOW + (PITCH_JAW - PITCH_LOW) * u, { trigger: 0.25 * u }));
  }
  return keys;
}

const jawPalm = (gunKey(CONTACT, JAW_VIEW, PITCH_JAW, { muzzle: true }).at as { view: V3 }).view;

const right: readonly HandKey[] = [
  gunKey(0, LOW, PITCH_LOW),
  gunKey(RISE, LOW, PITCH_LOW),
  ...rise(6),
  // Held under his jaw, the finger taking up the trigger. The kick is the frame hook's (it knows where the barrel points).
  gunKey(KILL, JAW_VIEW, PITCH_JAW, { muzzle: true, trigger: 1, ease: 'in' }),
  gunKey(KILL + 0.12, [jawPalm[0] + 0.018, jawPalm[1] - 0.028, jawPalm[2] + 0.018], PITCH_JAW, { trigger: 1 }),
  gunKey(KILL + 0.22, [jawPalm[0], jawPalm[1] - 0.1, jawPalm[2] + 0.02], PITCH_JAW - deg(8), { ease: 'inOut' }),
  // Down and out, low right, as it came.
  gunKey(DRAW - 0.02, LOW, PITCH_LOW, { ease: 'in' }),
];

// ---------------------------------------------------------------------------------------------
// The left hand: his collar
// ---------------------------------------------------------------------------------------------

const OUT_L: V3 = [-0.26, -0.8, -0.34];
/** On his collar at his right side (the player's left), so the gun has the middle: a little in front of the plate. */
const COLLAR = { on: 'collar', off: [-0.085, 0.07, 0.05] } as const;
const SHUT = { palm: [0.15, 0, -1], fingers: [0.2, 0.75, -0.62] } as const;

const left: readonly HandKey[] = [
  { t: 0, at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3], pose: HANDS.relaxed },
  { t: 0.08, at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3], pose: HANDS.open },
  { t: GRAB, at: COLLAR, ...SHUT, pose: HANDS.foregrip, ease: 'out' },
  { t: LET_GO, at: COLLAR, ...SHUT, pose: HANDS.foregrip },
  // Opens, and off him.
  { t: LET_GO + 0.08, at: { view: [-0.16, -0.2, -0.36] }, palm: [0.25, -0.2, -0.95], fingers: [0.2, 0.85, -0.5], pose: HANDS.open, ease: 'out' },
  { t: DRAW - 0.02, at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3], pose: HANDS.relaxed, ease: 'in' },
];

// ---------------------------------------------------------------------------------------------
// The frame hook: the muzzle on his jaw, and the gun's moving parts
// ---------------------------------------------------------------------------------------------

/** Under his jaw: from the `chin` point, in his head's axes (metres). The muzzle stops `GAP` short of it. */
export const JAW: V3 = [0, -0.04, -0.03];
export const GAP = 0.022;
/** The barrel's line in the world: radians up from level, pointing from his chin back through his skull. */
export const ELEV = deg(55);
/** The kick: radians the muzzle flips up and metres the gun comes back, at its top 30 ms after the shot. */
const KICK = deg(13);
const KICK_BACK = 0.052;
/** The hook holds the gun from the contact to here after the kill, then gives it back to the keys over `GIVE` seconds. */
const HELD = 0.1;
const GIVE = 0.14;
const _jaw = new THREE.Vector3();
const _muz = new THREE.Vector3();
const _bar = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _forearm = new THREE.Vector3();
const _aim = new THREE.Quaternion();
/** What the hook last added to the wrist (view space), kept through the kick and let go of after it. */
const _fix = new THREE.Vector3();
/** The prop's parts at rest, read when the scene begins. */
const rest = { slide: 0, weight: 0, hammer: 0, trigger: 0 };

/** The Ultramag's moving parts; none where the two-hand layer is a stand-in (tests without a viewmodel). */
const partsOf = (api: SceneApi): Model['parts'] | undefined => (api.prop('pistol') as Model | undefined)?.parts;

function begin(api: SceneApi): void {
  const parts = partsOf(api);
  rest.slide = parts?.slide?.position.z ?? 0;
  rest.weight = parts?.weight?.position.z ?? 0;
  rest.hammer = parts?.hammer?.rotation.x ?? 0;
  rest.trigger = parts?.trigger?.rotation.x ?? 0;
  _fix.set(0, 0, 0);
}

/** How much of the hand is the hook's at `t`: eased in over the rise, all of it from the contact, given back after the kick. */
export const held = (t: number): number => inOut(seg(t, RISE + 0.115, CONTACT)) * (1 - inOut(seg(t, KILL + HELD, KILL + HELD + GIVE)));

function frame(api: SceneApi, t: number): void {
  const h = api.hand('R');
  const w = held(t);
  const s = t - KILL;
  if (w > 0) {
    const { camera, viewCamera } = api.ctx.render;
    const up = kick(s);
    // The barrel `ELEV` up in the world, straight away from the lens: on the screen that is this much pitch, whatever the
    // camera's own. Only the pitch is the hook's, so the gun still never rolls.
    const look = _fwd.set(0, 0, -1).applyQuaternion(camera.quaternion).y;
    pose((api.approach?.pitch ?? ELEV) - Math.asin(Math.max(-1, Math.min(1, look))), _aim, KICK * up).premultiply(viewCamera.quaternion).multiply(gripQ);
    h.quaternion.slerp(_aim, w);
    if (s < 0 && api.enemy.alive) {
      // The muzzle onto his jaw: `GAP` short of it along the barrel.
      api.toView(victimPoint(api.char, api.approach?.strike?.on ?? 'chin', api.approach?.strike?.off ?? JAW, _jaw), _jaw);
      _muz.copy(MUZZLE_IN_WRIST).applyQuaternion(h.quaternion).add(h.position);
      _bar.copy(BARREL_IN_WRIST).applyQuaternion(h.quaternion);
      _fix.copy(_jaw).addScaledVector(_bar, -GAP).sub(_muz);
      h.position.addScaledVector(_fix, w);
    } else {
      // He is gone: the hand stays where it was, and the gun comes back along its barrel with the kick.
      _bar.copy(BARREL_IN_WRIST).applyQuaternion(h.quaternion);
      h.position.addScaledVector(_fix, w).addScaledVector(_bar, -KICK_BACK * up * w);
    }
  }
  // Carry part of the recoil in the elbow, especially when the shoulder
  // below the muzzle is high enough to turn the wrist back on itself.
  h.forearm = _forearm.set(0, 0, -0.45 * w).applyQuaternion(h.quaternion);
  // The slide runs back, hangs and goes home; the hammer and the counterweight with it; the trigger held.
  const parts = partsOf(api);
  if (!parts) return;
  const back = s > 0 ? outQuad(seg(s, 0.004, BACK_END)) * (1 - seg(s, HOME_START, HOME_END) ** 1.8) : 0;
  if (parts.slide) parts.slide.position.z = rest.slide + back * SLIDE_TRAVEL;
  if (parts.weight) parts.weight.position.z = rest.weight - back * 0.026 * 0.9;
  if (parts.hammer) parts.hammer.rotation.x = rest.hammer + back * 0.42;
  if (parts.trigger) parts.trigger.rotation.x = rest.trigger - (s > -0.03 && s < 0.14 ? 0.36 : 0);
}

const _at = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _vel = new THREE.Vector3();

/** The `shot` cue: the flash, its light and the case, at his jaw where the muzzle is (world). */
function cue(api: SceneApi, name: string): void {
  if (name !== 'shot') return;
  const { ctx } = api;
  victimPoint(api.char, api.approach?.strike?.on ?? 'chin', api.approach?.strike?.off ?? JAW, _at);
  victimPoint(api.char, 'crown', undefined, _dir).sub(_at).normalize();
  ctx.fx.muzzleFlash(_at, _dir, 'revolver');
  ctx.render.lights.flash(_at, 0xffb060, 9, 5, 0.07);
  // The case, out to the player's right.
  const yaw = ctx.player.yaw;
  _vel.set(Math.cos(yaw) * 2.2, 1.6, -Math.sin(yaw) * 2.2);
  _at.y -= 0.12;
  ctx.fx.shellCasing(_at, _vel, 'pistol');
}

// ---------------------------------------------------------------------------------------------
// The scene
// ---------------------------------------------------------------------------------------------

/**
 * His hands up beside his head, shaking: the same for a man on his feet and one on his knees. In arm lengths from each
 * shoulder: a little out, well up, hardly forward, and `flare` 0. The elbow goes where the animator's own elbow hint
 * (back, a little out and down) points across the line from shoulder to hand. A hand in front of the shoulder leaves only
 * the "out" of that hint, and `flare` adds more: the upper arms then stick straight out sideways with the fists at the
 * ends, a scarecrow (the first version: x 0.27, y 0.24, z 0.15, flare 0.9). A hand over the shoulder puts the elbow back
 * and down behind it. A posture has no number for "elbows down in front", so hands held up before the chest cannot be had.
 */
const HANDS_UP = { hands: 1, x: 0.09, y: 0.26, z: 0.12, flare: 0 } as const;
/**
 * The camera as the gun comes up: the player rises over him by `LOOM` metres and the look dips by `DIP` radians under his
 * chin. With the eye level with his chin the hand on the grip is 52 degrees under it and off the bottom of the screen; from
 * over him it is 41, and the dip brings both into the picture.
 */
const LOOM = 0.14;
const DIP = -0.37;

const scene: ExecScene = {
  id: 'pistol',
  bodies: ['stand', 'kneel'],
  smooth: true,
  follow: 0.05,
  length: LENGTH,
  fov: 80,
  killAt: KILL,
  drawAt: DRAW,
  framing: {
    stand: { dist: 0.62, aim: 'chin', drop: 0 },
    // On his knees the player leans in over him; the look is at the middle of his head, which keeps his helmet in the picture.
    // 0.36 and not the full 0.40: at 0.40 a kneeling Sniper's head came 1 mm inside the 0.30 m the camera keeps from him.
    kneel: { dist: 0.55, aim: 'head', drop: 0.36 },
  },
  // A pistol under the chin needs a head.
  allowed: f => f.headWhole,
  // The camera rises and dips as the gun comes up, so the hand on the grip is in the picture, and comes back as the core
  // eases the look level after the kill (it stops following him once he is a body).
  camera: [
    { t: 0.2, pitch: 0, drop: 0 },
    { t: 0.5, pitch: DIP, drop: -LOOM },
    { t: KILL + 0.15, pitch: DIP, drop: -LOOM },
    { t: LENGTH - 0.05, pitch: 0, drop: 0 },
  ],
  left,
  right,
  props: [{ t: 0.01, prop: 'pistol', hand: 'R', show: true }],
  victim: [
    // He sees it coming: hands up, head back from the hand at his collar.
    { t: 0.1, shape: { ...HANDS_UP, bend: -0.04, head: -0.15, tremble: 1.5 }, rate: 14 },
    // Grabbed, and yanked in by the collar.
    { t: GRAB, shape: { ...HANDS_UP, bend: -0.08, head: -0.3, tremble: 2 }, rate: 22, pull: 0 },
    { t: YANKED, shape: { ...HANDS_UP, bend: -0.08, head: -0.3, tremble: 2 }, rate: 22, pull: YANK },
    // The muzzle forces his chin up.
    { t: CONTACT - 0.07, shape: { ...HANDS_UP, y: 0.16, z: 0.18, bend: -0.12, head: -0.5, tremble: 0.75 }, rate: 22, pull: YANK },
  ],
  cues: [
    { t: 0.05, say: 'victim' },
    { t: GRAB, sound: 'gear_rustle', at: 'collar' },
    { t: RISE, sound: 'weapon_draw', at: 'sternum' },
    { t: CONTACT, sound: 'vox_pain', at: 'head', pitch: 1.15, volume: 0.7 },
    { t: KILL, sound: 'ultramag_shot', at: 'player' },
    { t: KILL, kick: [-0.05, 0] },
    { t: KILL, shake: 0.3 },
    { t: KILL, call: 'shot' },
  ],
  // Up through the skull: force the scripted burst even on a low-health target.
  kill: { type: 'bullet', headBurst: true, region: 'head', at: 'head', dir: [0, 0.78, -0.62], force: 25, over: 60 },
  contact: { t: CONTACT + 0.01, at: 'chin', off: JAW, prop: 'pistol', socket: 'muzzle' },
  hooks: { begin, frame, cue },
};

export default scene;
