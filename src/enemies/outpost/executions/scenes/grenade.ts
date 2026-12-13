/**
 * Execution `grenade` (stage C2, docs/proposals/executions-build.md 6 & 8, docs/proposals/executions.md 6.5):
 * the left hand grabs his vest strap while the right brings up a frag; the left pulls the ring, the right jams the
 * live grenade into the front of his vest while he claws at it, both hands drop away, and a front Sparta kick sends
 * him alive along the clear lane toward his friends. The player is free at 1.10 s while the scene's tail runs to
 * 2.05 s, where the frag detonates at his chest (radius 7 m, damage 190, never hurting the player) and gibs him.
 *
 * Follows pistol.ts: the right hand's grenade keys are built from `buildGrenade`'s real `hold` socket (`HOLD`, checked
 * against the model in grenade.test.ts) using a single pitch axis over a fixed 3/4 yaw so the grenade never rolls or
 * twists about its -Z axis (`metrics().gunRoll` ~ 0). `hooks.frame` seats the grenade cleanly on his live `sternum`
 * across stand, kneel, cower, panic, all archetypes, and stairs.
 */
import * as THREE from 'three';
import { HumanoidBone as HB } from '../../../../characters/rig';
import type { EnemyInstance } from '../../../../core/gameplay';
import { rigInfo } from '../../../../gore/rigInfo';
import { inOut, outQuad, seg } from '../../../../weapons/viewmodels/curves';
import type { Model } from '../../../../weapons/viewmodels/kit/model';
import { HANDS } from '../../../../weapons/viewmodels/poses';
import { victimPoint, type ExecScene, type HandKey, type SceneApi, type V3 } from '../scene';

// ---------------------------------------------------------------------------------------------
// Times (seconds from the start)
// ---------------------------------------------------------------------------------------------

/** Left hand takes his vest strap and right hand brings the frag into view. */
export const GRAB = 0.2;
/** Left hand pulls the ring out of the fuze. */
export const PIN = 0.45;
const PIN_OUT = 0.51;
/** Right hand jams the frag into the front of his vest; he claws at it. */
export const STUFF = 0.55;
/** Both hands off him and dropped out of view, before the kick. */
export const AWAY = 0.7;
/** Front Sparta kick wind-up and boot impact. */
export const KICK_START = 0.75;
export const KICK_HIT = 0.8;
const DRAW = 0.95;
const LENGTH = 1.1;
/** The frag goes off at his chest in the scene's tail. */
export const BLAST = 2.05;
const TAIL = 1.05;

/**
 * Kick launch speeds (m/s) along `api.lane` and upward, and blast tuning.
 * World gravity is 19 m/s^2 (~2x real gravity, gore/rag.ts), so 13.5 horiz / 4.8 up yields the spec's
 * 7 to 11 m flat-ground landing distance (G3) for both standing and kneeling victims.
 */
export const KICK_SPEED = 13.5;
export const KICK_UP = 4.8;
export const BLAST_RADIUS = 7;
export const BLAST_DAMAGE = 190;

// ---------------------------------------------------------------------------------------------
// The frag in the right hand (weapons/viewmodels/models/devices.ts `buildGrenade`: `hold` socket
// and moving parts `pin` and `spoon`, verified against the real model in grenade.test.ts)
// ---------------------------------------------------------------------------------------------

export const HOLD = {
  contact: [0.018, -0.012, 0.008],
  side: [0.1, -0.96, 0.25],
  fingers: [-0.55, -0.1, -0.85],
} as const;
/** Pin pivot and pull ring centre in grenade space (devices.ts:48-55). */
export const PIN_PIVOT: V3 = [-0.0105, 0.0435, 0];
export const RING_CENTER: V3 = [-0.0325, 0.0435, 0];

/** The `hold` socket frame in the grenade (as `Model.hand` builds it): wrist turn and wrist position. */
const gripQ = (() => {
  const z = new THREE.Vector3(-HOLD.fingers[0], -HOLD.fingers[1], -HOLD.fingers[2]).normalize();
  const x = new THREE.Vector3(HOLD.side[0], HOLD.side[1], HOLD.side[2]);
  x.addScaledVector(z, -x.dot(z)).normalize();
  const y = new THREE.Vector3().crossVectors(z, x);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
})();
/** Palm centre in hand space (kit/model.ts `hand`). */
const PALM_IN_HAND = new THREE.Vector3(0, -0.027, -0.062);
const wristG = new THREE.Vector3(HOLD.contact[0], HOLD.contact[1], HOLD.contact[2]).sub(PALM_IN_HAND.clone().applyQuaternion(gripQ));
/** Palm and finger directions in grenade space. */
const palmG = new THREE.Vector3(0, -1, 0).applyQuaternion(gripQ);
const fingersG = new THREE.Vector3(0, 0, -1).applyQuaternion(gripQ);
/** Grenade centre seen from the wrist: used by `hooks.frame` to press the grenade onto his vest. */
export const ORIGIN_IN_WRIST = wristG.clone().negate().applyQuaternion(gripQ.clone().invert());

const deg = (d: number): number => (d * Math.PI) / 180;
/**
 * Fixed 3/4 yaw about +Y so the steel pull ring (-X) angles forward toward the camera on the left and the
 * pineapple grooves, yellow fuze band and steel spoon read at a glance. Every key turns only in pitch about
 * the grenade's local X axis over this constant yaw, so twist about the grenade's -Z axis is identically zero.
 */
export const YAW = deg(22);
const _yaw = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), YAW);
const _e = new THREE.Euler();
const _r = new THREE.Quaternion();

/** Grenade orientation in view space: constant `YAW`, then pitch about its own X axis (zero roll about -Z). */
export function grenadePose(pitch: number, out: THREE.Quaternion): THREE.Quaternion {
  return out.copy(_yaw).multiply(_r.setFromEuler(_e.set(pitch, 0, 0)));
}

const v3 = (v: THREE.Vector3): V3 => [v.x, v.y, v.z];

/**
 * Right-hand key holding the grenade with its centre at `at` (view space, metres) and pitch `pitch` radians.
 * Computes the palm position and hand axes from `HOLD` so the fingers wrap the pineapple body cleanly.
 */
export function grenadeKey(
  t: number,
  at: V3,
  pitch: number,
  o: { pose?: Float32Array; ease?: HandKey['ease'] } = {},
): HandKey {
  const q = grenadePose(pitch, new THREE.Quaternion());
  const p = new THREE.Vector3(HOLD.contact[0], HOLD.contact[1], HOLD.contact[2]).applyQuaternion(q);
  p.x += at[0];
  p.y += at[1];
  p.z += at[2];
  return {
    t,
    at: { view: v3(p) },
    palm: v3(palmG.clone().applyQuaternion(q)),
    fingers: v3(fingersG.clone().applyQuaternion(q)),
    pose: o.pose ?? HANDS.ball,
    ease: o.ease ?? 'inOut',
  };
}

// ---------------------------------------------------------------------------------------------
// Right hand: frag up, steady for the pin pull, jammed into his vest, then gone before the kick
// ---------------------------------------------------------------------------------------------

const PITCH_LOW = deg(16);
const PITCH_SHOW = deg(10);
const PITCH_MID = deg(-2);
const PITCH_STUFF = deg(-14);

const LOW_R: V3 = [0.22, -0.78, -0.38];
const RISE_R: V3 = [0.14, -0.17, -0.35];
const SHOW_AT: V3 = [0.085, -0.04, -0.34];
const STUFF_VIEW: V3 = [0.005, -0.04, -0.44];
const RELEASE_R: V3 = [0.14, -0.22, -0.34];

const right: readonly HandKey[] = [
  grenadeKey(0, LOW_R, PITCH_LOW, { pose: HANDS.ball, ease: 'linear' }),
  grenadeKey(0.08, LOW_R, PITCH_LOW, { pose: HANDS.ball, ease: 'linear' }),
  grenadeKey(GRAB, RISE_R, PITCH_SHOW, { pose: HANDS.ball, ease: 'out' }),
  grenadeKey(0.32, SHOW_AT, PITCH_SHOW, { pose: HANDS.ball, ease: 'inOut' }),
  grenadeKey(PIN + 0.02, SHOW_AT, PITCH_SHOW, { pose: HANDS.ball, ease: 'linear' }),
  // Mid-pitch step keeps neighbouring keys <= 12 deg apart so linear direction blends add zero roll.
  grenadeKey(0.51, [0.045, -0.042, -0.39], PITCH_MID, { pose: HANDS.ball, ease: 'in' }),
  grenadeKey(STUFF, STUFF_VIEW, PITCH_STUFF, { pose: HANDS.ball, ease: 'out' }),
  grenadeKey(STUFF + 0.03, STUFF_VIEW, PITCH_STUFF, { pose: HANDS.ball, ease: 'linear' }),
  grenadeKey(0.63, RELEASE_R, PITCH_MID, { pose: HANDS.open, ease: 'out' }),
  grenadeKey(AWAY, LOW_R, PITCH_LOW, { pose: HANDS.relaxed, ease: 'in' }),
];

// ---------------------------------------------------------------------------------------------
// Left hand: vest strap at 0.20, pull ring at 0.45, yank clear, gone by 0.70
// ---------------------------------------------------------------------------------------------

const OUT_L: V3 = [-0.26, -0.78, -0.34];
/** His vest strap on his right collarbone (player's left), clear of his face and leaving the centre for the frag. */
const VEST_STRAP = { on: 'collar', off: [-0.09, 0.02, 0.045] } as const;
const STRAP_GRIP = { palm: [0.18, -0.05, -0.98], fingers: [0.22, 0.72, -0.66] } as const;

/** Exact view-space position of the grenade's pull ring during the pin pull. */
const RING_VIEW = (() => {
  const q = grenadePose(PITCH_SHOW, new THREE.Quaternion());
  return new THREE.Vector3(RING_CENTER[0], RING_CENTER[1], RING_CENTER[2]).applyQuaternion(q).add(new THREE.Vector3(...SHOW_AT));
})();
/** Left hand pinch framing: fingertips hook the outer left edge of the ring without covering the pineapple body. */
const PINCH_FINGERS = new THREE.Vector3(0.86, 0.12, -0.49).normalize();
const PINCH_PALM = new THREE.Vector3(0.24, -0.58, -0.78).normalize();
const PINCH_AT: V3 = v3(RING_VIEW.clone().addScaledVector(PINCH_FINGERS, -0.088).add(new THREE.Vector3(-0.015, 0.008, 0.01)));
const PINCH_YANKED: V3 = [PINCH_AT[0] - 0.14, PINCH_AT[1] + 0.015, PINCH_AT[2] + 0.03];

const left: readonly HandKey[] = [
  { t: 0, at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3], pose: HANDS.relaxed },
  { t: 0.08, at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3], pose: HANDS.open },
  { t: GRAB, at: VEST_STRAP, ...STRAP_GRIP, pose: HANDS.foregrip, ease: 'out' },
  { t: 0.34, at: VEST_STRAP, ...STRAP_GRIP, pose: HANDS.foregrip },
  // Off the vest strap onto the pull ring.
  { t: 0.42, at: { view: PINCH_AT }, palm: v3(PINCH_PALM), fingers: v3(PINCH_FINGERS), pose: HANDS.pinch, ease: 'inOut' },
  { t: PIN, at: { view: PINCH_AT }, palm: v3(PINCH_PALM), fingers: v3(PINCH_FINGERS), pose: HANDS.pinch, ease: 'linear' },
  // Ring yanked cleanly left.
  { t: PIN_OUT, at: { view: PINCH_YANKED }, palm: v3(PINCH_PALM), fingers: v3(PINCH_FINGERS), pose: HANDS.pinch, ease: 'out' },
  // Hand opens and drops out of shot before the kick.
  { t: 0.61, at: { view: [-0.22, -0.36, -0.34] }, palm: [0.25, -0.2, -0.95], fingers: [0.2, 0.85, -0.5], pose: HANDS.open, ease: 'out' },
  { t: AWAY, at: { view: OUT_L }, palm: [0.3, 0.2, -0.9], fingers: [0.2, 0.9, -0.3], pose: HANDS.relaxed, ease: 'in' },
];

// ---------------------------------------------------------------------------------------------
// Chest contact, world stuck-grenade prop pool, and per-run tail state
// ---------------------------------------------------------------------------------------------

/** Where the grenade centre seats on his vest (`sternum` in his body axes, metres). */
export const VEST_OFF: V3 = [0, -0.015, 0.034];
/** Where the `hold` socket sits relative to `sternum` when the grenade is pressed at `VEST_OFF` (for `metrics().muzzleGap`). */
export const VEST_HOLD_OFF: V3 = (() => {
  const q = grenadePose(PITCH_STUFF, new THREE.Quaternion());
  const w = wristG.clone().applyQuaternion(q);
  return [VEST_OFF[0] + w.x, VEST_OFF[1] + w.y, VEST_OFF[2] + w.z] as const;
})();

/** Reference rig height for sternum bone-local offset (`scene.ts` H = 1.85). */
const REF_H = 1.85;

interface RunState {
  kicked: boolean;
  unfiltered: boolean;
  blasted: boolean;
  stuck: boolean;
  charLost: boolean;
  hadParent: boolean;
  hasLastPos: boolean;
  lastPos: THREE.Vector3;
  chestProp: THREE.Group | null;
}

/** Per-enemy state so overlapping grenade tails never collide (docs/notes/executions.md). */
const runs = new Map<EnemyInstance, RunState>();
const statePool: RunState[] = [];
const propPool: THREE.Group[] = [];
let propMats: { body: THREE.MeshStandardMaterial; steel: THREE.MeshStandardMaterial; yellow: THREE.MeshStandardMaterial } | null = null;

function acquireState(e: EnemyInstance): RunState {
  let st = runs.get(e);
  if (st) return st;
  st = statePool.pop() ?? {
    kicked: false,
    unfiltered: false,
    blasted: false,
    stuck: false,
    charLost: false,
    hadParent: false,
    hasLastPos: false,
    lastPos: new THREE.Vector3(),
    chestProp: null,
  };
  st.kicked = false;
  st.unfiltered = false;
  st.blasted = false;
  st.stuck = false;
  st.charLost = false;
  st.hadParent = false;
  st.hasLastPos = false;
  st.lastPos.set(0, 0, 0);
  st.chestProp = null;
  runs.set(e, st);
  return st;
}

/**
 * False once `api.char` has been released (e.g. victim gibbed in mid-air before the 2.05 s blast) or recycled to a
 * newly spawned reinforcement. Detaches the stuck chest prop immediately so a reinforcement never inherits it.
 */
function charStillHis(api: SceneApi, st: RunState): boolean {
  if (st.charLost) return false;
  const live = (api.char as { live?: boolean }).live;
  if (live === false || (st.hadParent && !api.char.root.parent)) {
    st.charLost = true;
    detachChestGrenade(st);
    return false;
  }
  if (!api.enemy.alive) {
    const alive = api.ctx.enemies?.alive;
    if (alive) {
      for (let i = 0; i < alive.length; i++) {
        const e = alive[i]!;
        if (e !== api.enemy && e.alive && (e as { char?: unknown }).char === api.char) {
          st.charLost = true;
          detachChestGrenade(st);
          return false;
        }
      }
    }
  }
  return true;
}

function makeChestGrenade(): THREE.Group {
  if (!propMats) {
    propMats = {
      body: new THREE.MeshStandardMaterial({ color: 0x4a5a3c, roughness: 0.58, metalness: 0.15 }),
      steel: new THREE.MeshStandardMaterial({ color: 0x3b3f44, roughness: 0.45, metalness: 0.7 }),
      yellow: new THREE.MeshStandardMaterial({ color: 0xd9b226, roughness: 0.45, metalness: 0.2 }),
    };
  }
  const g = new THREE.Group();
  g.name = 'execStuckGrenade';
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.034, 10, 8), propMats.body);
  body.scale.set(1, 1.22, 1);
  const fuze = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.013, 0.02, 8), propMats.steel);
  fuze.position.y = 0.043;
  const band = new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.0045, 8), propMats.yellow);
  band.position.y = 0.037;
  g.add(body, fuze, band);
  return g;
}

function attachChestGrenade(api: SceneApi, st: RunState): void {
  if (st.stuck) return;
  st.stuck = true;
  const chest = api.char.bones[HB.chest];
  if (!chest) return;
  const prop = propPool.pop() ?? makeChestGrenade();
  const h = api.char.rig.height;
  // Matches VICTIM_POINTS.sternum + VEST_OFF in chest-bone space.
  prop.position.set(VEST_OFF[0], (0.13 / REF_H) * h + VEST_OFF[1], (0.14 / REF_H) * h + VEST_OFF[2]);
  prop.rotation.set(0.25, 0.3, 0);
  prop.visible = true;
  chest.add(prop);
  st.chestProp = prop;
}

function detachChestGrenade(st: RunState): void {
  const prop = st.chestProp;
  if (!prop) return;
  st.chestProp = null;
  prop.removeFromParent();
  prop.visible = false;
  if (propPool.length < 6) propPool.push(prop);
}

// ---------------------------------------------------------------------------------------------
// Frame & cue hooks (zero per-frame allocations)
// ---------------------------------------------------------------------------------------------

const _vest = new THREE.Vector3();
const _org = new THREE.Vector3();
const _fix = new THREE.Vector3();
const _aim = new THREE.Quaternion();
const _at = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _imp = new THREE.Vector3();

/** Moving parts at rest for the active viewmodel frag (only one scene owns `execHands` at a time). */
const rest = { pinX: 0, pinY: 0, pinZ: 0, spoonX: 0 };

const partsOf = (api: SceneApi): Model['parts'] | undefined => (api.prop('grenade') as Model | undefined)?.parts;

/** Weight of the hook's vest-seating blend at `t`: ramps in before `STUFF`, full across `STUFF..STUFF+0.03`, gone before release. */
export const stuffWeight = (t: number): number => inOut(seg(t, 0.49, STUFF - 0.005)) * (1 - inOut(seg(t, STUFF + 0.032, 0.63)));

function begin(api: SceneApi): void {
  const st = acquireState(api.enemy);
  detachChestGrenade(st);
  st.kicked = false;
  st.unfiltered = false;
  st.blasted = false;
  st.stuck = false;
  st.charLost = false;
  st.hadParent = Boolean(api.char.root.parent);
  api.point('sternum', st.lastPos);
  st.hasLastPos = true;
  _fix.set(0, 0, 0);
  const parts = partsOf(api);
  rest.pinX = parts?.pin?.position.x ?? PIN_PIVOT[0];
  rest.pinY = parts?.pin?.position.y ?? PIN_PIVOT[1];
  rest.pinZ = parts?.pin?.position.z ?? PIN_PIVOT[2];
  rest.spoonX = parts?.spoon?.rotation.x ?? 0;
  if (parts?.pin) {
    parts.pin.visible = true;
    parts.pin.position.set(rest.pinX, rest.pinY, rest.pinZ);
  }
  if (parts?.spoon) parts.spoon.rotation.x = rest.spoonX;
}

/** Kicks the victim alive into ragdoll along `api.lane` and pays the execution reward at the kick. */
function kickVictim(api: SceneApi, st: RunState): void {
  if (st.kicked) return;
  st.kicked = true;
  // Reward paid at the kick so the player has health/armour before release (docs/notes/executions.md).
  api.reward?.();
  if (!api.enemy.alive) return;
  const { gore } = api.ctx;
  const knocked = gore.knockdown?.(api.char, { lie: 2.5, rise: 2.5, hurt: 1 }) ?? false;
  const enemy = api.enemy as { downed?: boolean; airborne?: boolean; physical?: boolean; yaw?: number };
  if (knocked) {
    enemy.downed = true;
    enemy.airborne = true;
    enemy.physical = false;
  }
  // Honour the sandbox's `fling=0` check (`V5nofling`) when inspecting the pure handoff without throw.
  const flingOn = (api.ctx.enemies as { outpost?: { executions?: { flingOn?: boolean } } } | undefined)?.outpost?.executions?.flingOn !== false;
  if (!flingOn) return;
  if (api.lane && api.lane.lengthSq() > 1e-6) {
    _dir.copy(api.lane).setY(0).normalize();
  } else {
    // Fallback away from the player along his own back (-Z of his facing).
    const yaw = enemy.yaw ?? 0;
    _dir.set(-Math.sin(yaw), 0, -Math.cos(yaw)).normalize();
  }
  const mass = rigInfo(api.char.rig).mass;
  _imp.set(_dir.x * KICK_SPEED * mass, KICK_UP * mass, _dir.z * KICK_SPEED * mass);
  gore.fling?.(api.char, _imp);
}

/** Detonates the frag at his chest (radius 7 m, damage 190, source `execute_grenade`, zero player damage). */
function detonate(api: SceneApi, st: RunState): void {
  if (st.blasted) return;
  st.blasted = true;
  detachChestGrenade(st);
  if (charStillHis(api, st)) {
    api.point('sternum', _at);
  } else if (st.hasLastPos) {
    _at.copy(st.lastPos);
  } else {
    _at.copy(api.enemy.position);
    _at.y += 1;
  }
  // Real explosion through Combat, held off the clock by core `api.explode` (no hit-stop, selfDamage 0, playerPush 0).
  api.explode(_at, BLAST_RADIUS, BLAST_DAMAGE);
  // Guarantee he is killed and gibbed outright even on high-armour archetypes (e.g. Warden) or in stand-in tests.
  if (api.enemy.alive) {
    api.killNow({
      type: 'explosive',
      region: 'chest',
      at: 'sternum',
      dir: [0, 0.5, -0.86],
      force: 120,
      over: 100,
      gib: true,
    });
  }
}

function frame(api: SceneApi, t: number): void {
  const st = runs.get(api.enemy) ?? acquireState(api.enemy);

  // Foreground viewmodel work while the player is still in the held portion of the scene.
  if (t <= LENGTH) {
    const w = stuffWeight(t);
    if (w > 0 && api.enemy.alive) {
      const h = api.hand('R');
      const { viewCamera } = api.ctx.render;
      grenadePose(PITCH_STUFF, _aim).premultiply(viewCamera.quaternion).multiply(gripQ);
      h.quaternion.slerp(_aim, w);
      api.toView(victimPoint(api.char, 'sternum', VEST_OFF, _vest), _vest);
      _org.copy(ORIGIN_IN_WRIST).applyQuaternion(h.quaternion).add(h.position);
      _fix.subVectors(_vest, _org);
      h.position.addScaledVector(_fix, w);
    }

    // Moving parts on the viewmodel frag: pull the pin cleanly left at 0.45..0.51, pop the spoon as he releases.
    const parts = partsOf(api);
    if (parts) {
      if (parts.pin) {
        const pull = outQuad(seg(t, PIN, PIN_OUT));
        parts.pin.position.set(rest.pinX - pull * 0.14, rest.pinY + pull * 0.015, rest.pinZ + pull * 0.02);
        parts.pin.visible = t < PIN_OUT + 0.02;
      }
      if (parts.spoon) {
        const pop = outQuad(seg(t, STUFF + 0.015, STUFF + 0.06));
        parts.spoon.rotation.x = rest.spoonX - pop * 0.45;
      }
    }
  } else if (!st.unfiltered) {
    // Player is free and gun is back up: allow shooting the flying victim in mid-air before the blast (G4).
    st.unfiltered = true;
    (api.enemy as { damageFilter?: unknown }).damageFilter = null;
  }

  // Track his live chest position while his character is still his; if gibbed/recycled early, freeze at lastPos.
  if (charStillHis(api, st)) {
    api.point('sternum', st.lastPos);
    st.hasLastPos = true;
    // Hand off from the viewmodel frag to the stuck chest prop once jammed in his vest.
    if (t >= STUFF + 0.03 && !st.stuck && !st.blasted) {
      attachChestGrenade(api, st);
    }
  }

  // Safety net in case a large step lands at/past BLAST without the cue firing first.
  if (t >= BLAST && !st.blasted) {
    detonate(api, st);
  }
}

function killed(api: SceneApi): void {
  const st = runs.get(api.enemy);
  if (!st || st.blasted) return;
  charStillHis(api, st);
}

function cue(api: SceneApi, name: string): void {
  const st = runs.get(api.enemy) ?? acquireState(api.enemy);
  if (name === 'kickStart') {
    api.ctx.viewmodel.kick?.('kick', 0.28);
  } else if (name === 'kickHit') {
    kickVictim(api, st);
  } else if (name === 'blast') {
    detonate(api, st);
  }
}

function end(api: SceneApi, _aborted: boolean): void {
  const st = runs.get(api.enemy);
  if (!st) return;
  detachChestGrenade(st);
  runs.delete(api.enemy);
  if (statePool.length < 8) statePool.push(st);
}

// ---------------------------------------------------------------------------------------------
// The scene
// ---------------------------------------------------------------------------------------------

/** Hands up beside his head, elbows back (`flare: 0`, no scarecrow; same fix as pistol.ts). */
const HANDS_UP = { hands: 1, x: 0.18, y: 0.42, z: 0.27, flare: 0.94 } as const;
/** Clawing frantically at the grenade jammed into the front of his vest, looking down at his chest. */
const CLAW_VEST = {
  bend: 0.2,
  head: 0.38,
  hands: 1,
  // Shoulder-relative, in arm lengths. Keep the palms outside the carrier.
  // The generic burning claw track alternates between the face and the belly.
  x: -0.19,
  y: -0.18,
  z: 0.415,
  ay: 0.055,
  flare: 1,
  pump: 0.22,
  tremble: 1.1,
} as const;

const scene: ExecScene = {
  id: 'grenade',
  smooth: true,
  bodies: ['stand', 'kneel'],
  length: LENGTH,
  fov: 80,
  killAt: BLAST,
  drawAt: DRAW,
  tail: TAIL,
  framing: {
    stand: { dist: 0.62, aim: 'collar', drop: 0 },
    kneel: { dist: 0.55, aim: 'collar', drop: 0.34 },
  },
  // Needs a 6 m clear kick lane (place.ts `kickLane`).
  allowed: f => f.lane,
  camera: [
    { t: 0.2, pitch: 0, drop: 0 },
    { t: 0.45, pitch: -0.05, drop: 0.02 },
    { t: 0.56, pitch: -0.084, drop: 0.045 },
    { t: 0.706, pitch: -0.026, yaw: -0.033, drop: 0.062 },
    { t: KICK_HIT + 0.035, yaw: 0.032, pitch: 0.04, drop: -0.032 },
    { t: LENGTH - 0.05, pitch: 0, drop: 0 },
  ],
  left,
  right,
  props: [
    { t: 0.01, prop: 'grenade', hand: 'R', show: true },
    { t: STUFF + 0.035, prop: 'grenade', hand: 'R', show: false },
  ],
  victim: [
    { t: 0.1, shape: { ...HANDS_UP, bend: -0.03, head: -0.1, tremble: 1.4 }, rate: 14 },
    { t: GRAB, shape: { ...HANDS_UP, bend: -0.05, head: -0.15, tremble: 1.8 }, rate: 22, pull: 0.04 },
    { t: PIN, shape: { ...HANDS_UP, bend: 0.04, head: 0.2, tremble: 2.2 }, rate: 18, pull: 0.04 },
    // Sweep out first, then close around the prop after the player's hand clears.
    { t: PIN_OUT, shape: { ...HANDS_UP, y: 0.16, z: 0.46, x: 0.12 }, rate: 24, pull: 0.035 },
    { t: STUFF, shape: { ...CLAW_VEST, x: 0.055, y: -0.08, z: 0.52 }, rate: 26, pull: 0.02 },
    { t: STUFF + 0.105, shape: CLAW_VEST, rate: 28, pull: 0.02 },
    { t: KICK_HIT, shape: { ...CLAW_VEST, ay: -0.015, y: -0.205, z: 0.43 }, rate: 24 },
  ],
  cues: [
    { t: 0.05, say: 'victim' },
    { t: GRAB, sound: 'gear_rustle', at: 'collar' },
    { t: PIN, sound: 'grenade_pin', at: 'player', volume: 1.7, pitch: 0.91 },
    { t: PIN_OUT, sound: 'fire_select', at: 'player', volume: 1.25, pitch: 1.18 },
    { t: STUFF, sound: 'gear_rustle', at: 'sternum' },
    { t: KICK_START, sound: 'kick_swing', at: 'sternum' },
    { t: KICK_START, call: 'kickStart' },
    { t: KICK_HIT, sound: 'kick_hit', at: 'sternum' },
    { t: KICK_HIT, sound: 'vox_scream', at: 'head', pitch: 1.05, volume: 0.9 },
    { t: KICK_HIT, shake: 0.35 },
    { t: KICK_HIT, kick: [-0.05, 0] },
    { t: KICK_HIT, call: 'kickHit' },
    { t: BLAST, call: 'blast' },
  ],
  kill: null,
  contact: { t: STUFF + 0.01, at: 'sternum', off: VEST_HOLD_OFF, prop: 'grenade', socket: 'hold' },
  hooks: { begin, frame, cue, killed, end },
};

export default scene;
