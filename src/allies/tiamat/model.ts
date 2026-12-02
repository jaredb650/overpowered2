/**
 * Bespoke 3D visual rig for **TIAMAT** — Council Annihilation Engine (`TiamatModel`).
 *
 * The body is the SDF-baked `tiamat` character mesh (`tools/bake/archetypes/tiamat.ts`): a hulking war engine about a head
 * taller than a Juggernaut (head top about 3.5 m), with dome pauldrons, a furnace chest, a pack with twin exhaust stacks
 * and an ammo drum, and **no right forearm**. It is driven by `HumanoidAnimator` (`tiamat` gait style). The heavy gear is
 * built here and rides his skinned bones:
 *   - **105 mm folding howitzer** on a swing arm hinged at the pack's left shoulder (`bones[chest]`). `howitzerDeploy` 0
 *     stands it upright along his back, muzzle to the sky (the mortar position); 1 swings it up and over to lie level
 *     across his left pauldron, where it tracks `howitzerYaw` / `howitzerPitch`.
 *   - **30 mm three-barrel rotary cannon** that *is* his right forearm: its origin is the elbow (`bones[foreArmR]`) and its
 *     bore runs straight down the forearm bone, so it bolts onto the baked coupling cuff with nothing inside it to clip
 *   - **Ammo belt** hanging from the cannon's feed rollers to the drum on the pack, re-hung every frame as a catenary
 *   - **Four-talon power claw** round the hub on the end of his left gauntlet (`bones[handL]`, `clawGripWorld`)
 *   - **Twin ocular beam sockets** (`leftEyeWorld` / `rightEyeWorld`) and rage flare lenses on `bones[head]`
 *   - **Furnace flare**: extra light over the chest grille, the pack vent and both stacks, raised by `exhaustBoost`
 *
 * A lightweight proxy with the same proportions and bone positions stands in for headless unit tests and for the moment
 * before the baked mesh has streamed in.
 *
 * **Animation** is layered (the maths is in `anim.ts`): `HumanoidAnimator` walks him; `applyCombatBoneOverrides` lays one
 * pose per action over that, cross-faded in a set time; `applyAimLayer` then turns his trunk part of the way to the aim
 * point and solves the cannon's bore, or the claw arm, onto it; recoil shake and damage flinch go on last, before the
 * forearm's final solve, so they jolt the arm without moving the line of fire.
 */
import * as THREE from 'three';
import type { CharacterInstance, Ctx, LocomotionInput } from '../../core/contracts';
import { HumanoidBone as H } from '../../characters/rig';
import { clamp } from '../../core/math';
import { ACROSS, ALONG_Z, prism } from '../../frame/models/shared';
import {
  ModelBuilder,
  type ModelMaterials,
} from '../../progression/modelkit';
import { orbitalMaterials } from '../../progression/callins/orbital';
import {
  AIM, AimTracker, aimForearm, blendTimeFor, dirFromYawPitch, Fader, GUN_BORE_LOCAL, GUN_TOP_LOCAL, gunTopFor, makeArmSolve,
  PALM_BEND_BACK, PALM_BEND_OUT, palmPunch, palmShove, quatFromAxes, reachForBend, smooth01, solveGunArm, solveReachArm,
  throwCoil, throwGripAfterRelease, throwGripDuringHold, TIMING, trimTurnLean, wrapPi,
} from './anim';
import { buildTiamatShield, updateTiamatShield, type TiamatShieldRig } from './shield';

const TAU = Math.PI * 2;

/** A box with every edge chamfered: an eight-sided outline across X and Y, extruded along Z with a bevel. */
function chamferBox(w: number, h: number, d: number, c = 0.02): THREE.BufferGeometry {
  const k = Math.min(c, w * 0.3, h * 0.3);
  const b = Math.min(k * 0.6, d * 0.25);
  const x = w / 2 - b, y = h / 2 - b;
  return prism([[-x + k, -y], [x - k, -y], [x, -y + k], [x, y - k], [x - k, y], [-x + k, y], [-x, y - k], [-x, -y + k]], d, b);
}

/** A side profile given as `[z, y]` points, extruded `width` across X. Place it with `rot: ACROSS`. */
function sideProfile(points: readonly (readonly [number, number])[], width: number, bevel: number): THREE.BufferGeometry {
  return prism(points.map(([z, y]) => [-z, y] as const), width, bevel);
}

function circlePath(x: number, y: number, r: number): THREE.Path {
  const path = new THREE.Path();
  path.absarc(x, y, r, 0, TAU, true);
  return path;
}

function extrudeFlat(shape: THREE.Shape, depth: number, bevel: number, curveSegments = 6): THREE.BufferGeometry {
  const core = Math.max(0.004, depth - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: core, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments,
  });
  return geo.translate(0, 0, -core / 2);
}

/** A flat ring facing along Z. */
function ringPlate(outer: number, inner: number, depth: number, bevel = 0.004): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, outer, 0, TAU, false);
  shape.holes.push(circlePath(0, 0, inner));
  return extrudeFlat(shape, depth, bevel, 10);
}

/**
 * A barrel clamp facing along Z: one lobe round each barrel with a notch between lobes, a bore for every barrel, the
 * spindle hole, and a lightening hole between each pair of barrels.
 */
function barrelClamp(depth: number, lobeR: number, boreR: number, vents: boolean): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  for (let i = 0; i < GUN.barrels; i++) {
    const a = barrelAngle(i);
    shape.absarc(Math.cos(a) * GUN.clusterR, Math.sin(a) * GUN.clusterR, lobeR, a - 1.3, a + 1.3, false);
  }
  shape.closePath();
  for (let i = 0; i < GUN.barrels; i++) {
    const a = barrelAngle(i);
    shape.holes.push(circlePath(Math.cos(a) * GUN.clusterR, Math.sin(a) * GUN.clusterR, boreR));
    if (vents) {
      const v = a + Math.PI / GUN.barrels;
      shape.holes.push(circlePath(Math.cos(v) * GUN.clusterR * 0.74, Math.sin(v) * GUN.clusterR * 0.74, 0.011));
    }
  }
  shape.holes.push(circlePath(0, 0, 0.024));
  return extrudeFlat(shape, depth, 0.005, 5);
}

/** A flat plate facing along Z with rectangular windows cut through it. `holes` are `[x, y, halfW, halfH]`. */
function slottedPlate(w: number, h: number, depth: number, holes: readonly (readonly [number, number, number, number])[], corner = 0.012): THREE.BufferGeometry {
  const x = w / 2, y = h / 2, k = Math.min(corner, x * 0.4, y * 0.4);
  const shape = new THREE.Shape([[-x + k, -y], [x - k, -y], [x, -y + k], [x, y - k], [x - k, y], [-x + k, y], [-x, y - k], [-x, -y + k]].map(([px, py]) => new THREE.Vector2(px, py)));
  for (const [hx, hy, hw, hh] of holes) {
    const hole = new THREE.Path();
    hole.moveTo(hx - hw, hy - hh);
    hole.lineTo(hx - hw, hy + hh);
    hole.lineTo(hx + hw, hy + hh);
    hole.lineTo(hx + hw, hy - hh);
    hole.closePath();
    shape.holes.push(hole);
  }
  return extrudeFlat(shape, depth, 0.004, 4);
}

export type TiamatClawAction =
  | 'idle'
  | 'windup'
  | 'sweep'
  | 'grab_hold'
  | 'throw_release'
  | 'jugg_rip_lift'
  | 'jugg_rip_tear'
  | 'roar'
  | 'vulcan_windup'
  | 'vulcan_fire'
  | 'howitzer_aim'
  | 'howitzer_fire'
  | 'howitzer_barrage_windup'
  | 'howitzer_barrage_fire'
  | 'leap_windup'
  | 'leap_air'
  | 'leap_slam'
  | 'palm_charge'
  | 'palm_blast_release'
  | 'taunt_chestbeat'
  | 'taunt_beckon'
  | 'taunt_flex'
  | 'shield_charge_windup'
  | 'shield_charge'
  | 'shield_bash'
  | 'car_pickup'
  | 'car_hold'
  | 'car_throw_release'
  | 'rocket_catch'
  | 'rocket_return'
  | 'jet_swat'
  | 'idle_sit'
  | 'idle_kick'
  | 'idle_clean';

export interface TiamatPoseInput {
  /** Horizontal travel speed in m/s (0 = idle, ~6.8 brisk stride, ~10.8 relentless charge). */
  speed: number;
  /** True while charging aggressively at > 8 m/s. */
  charging: boolean;
  /** Target relative head yaw in radians. */
  headYaw: number;
  /** Target relative head pitch in radians. */
  headPitch: number;
  /** Target relative shoulder-howitzer yaw in radians. */
  howitzerYaw: number;
  /** Target relative shoulder-howitzer elevation in radians. */
  howitzerPitch: number;
  /** Right-arm 30 mm vulcan relative yaw in radians. */
  vulcanYaw: number;
  /** Right-arm 30 mm vulcan elevation in radians. */
  vulcanPitch: number;
  /** Right-arm 30 mm vulcan spin speed (0..1). */
  vulcanSpinRate: number;
  /** Upper-body / full-body combat action or animated taunt mode. */
  clawAction: TiamatClawAction;
  /** Normalized 0..1 progress through the active combat action or taunt. */
  clawPhase: number;
  /** 0 = claws splayed open, 1 = claws clamped tight around a grabbed soldier. */
  clawGrip: number;
  /** 0..1 jaw/rage glow intensity (1 during eye-beam charge/fire or combat roar). */
  jawOpen: number;
  /** 0..1 eye charge/fire flare intensity (spikes during twin red eye-beams). */
  eyeRage: number;
  /** 0..1 brief white-hot damage flash when hit. */
  hitFlash: number;
  /** 0 = inactive, >0..1 = snappy mobile left-arm uncharged red palm ball thrust overlay. */
  palmShotPhase?: number;
  /** 0..1 = growing unstable crimson Lance plasma orb charging in his left palm. */
  palmChargeLevel?: number;
  /**
   * Where the folding howitzer is: 0 (the default) = stowed upright along his back, muzzle to the sky, which is also the
   * mortar position for a vertical barrage; 1 = swung up and over to lie level across his left pauldron for direct fire,
   * where it tracks `howitzerYaw` and `howitzerPitch`. The rig eases between the two in about 0.6 s.
   */
  howitzerDeploy?: number;
  /** False while he is off the ground (a leap): the legs leave their footing and tuck. Default true. */
  grounded?: boolean;
  /** 0..1 a brief jar of the upper body when a shot lands on his armour. */
  damageFlinch?: number;
  /** 0..1 extra flare from the chest furnace, the pack vent and both exhaust stacks (leaps, barrages). */
  exhaustBoost?: number;
  /**
   * World point the aimed attack in hand is going for (the cannon's burst, a palm orb). The trunk and the arm are solved
   * onto it. Without one, an aimed attack points along `headYaw` / `headPitch`.
   */
  aimPoint?: THREE.Vector3 | null;
  /** True from the moment a mobile palm burst is committed until its last orb's follow-through has played. */
  palmAimActive?: boolean;
  /** World direction (unit) the grabbed body will leave the claw in, or has just left in. */
  throwDir?: THREE.Vector3 | null;
  /** 0..1 while he is turning his feet in place to bring a target into the cannon's arc: the planted stance lets go. */
  pivoting?: number;
  /** 0 = siege shield retracted flush as forearm vambrace, 1 = fully telescoped Roman tower shield. */
  shieldDeploy?: number;
  /** 0..1 siege shield heat / wear ratio (shifts thin inset glow from amber to hot warning crimson). */
  shieldHeat?: number;
  /** 0..1 left-arm shield-guard overlay strength while advancing/shooting with shield up. */
  shieldGuard?: number;
  /** 0..1 brief recoil jolt & seam flash when the siege shield blocks incoming bullets or rockets. */
  shieldImpact?: number;
  /** 0..1 low-health / boss phase 2 rage intensity: drives hotter weak spots and brighter red eyes. */
  rageLevel?: number;
  /** True while holding a snatched rocket in the left siege claw before hurling it back. */
  heldRocket?: boolean;
  /** True when turning head and eyes specifically to look at a player talking to him. */
  talkLook?: boolean;
}

const CHASSIS_DARK = '#252b31';
const CHASSIS_MID = '#353e46';
const CHASSIS_OBSIDIAN = '#181d23';
const CHASSIS_IRON = '#20262c';
const PISTON_STEEL = '#737d87';
const WAR_STRIPE_MAIN = '#8e1a12';
const CLAW_TIP_STEEL = '#98a1a9';
const SHELL_BRASS = '#b08a3c';
const BORE_DARK = '#0b0d10';
const VENT_AMBER = '#ffaa30';
const EYE_CORE = '#ff3814';

/**
 * His size and joints. These must match the `tiamat` row of `src/characters/archetypes.ts` (scale 1.94, bulk 1.9,
 * reach 1.12): the proxy rig below stands its bones where `humanoidRig` puts the baked ones.
 */
const TIAMAT_SCALE = 1.94;
const TIAMAT_BULK = 1.9;
const TIAMAT_REACH = 1.12;
/** Bind positions at modelling scale (multiply by `TIAMAT_SCALE`): chest, head, right elbow, left wrist, ankle. */
const CHEST_Y = 1.25;
const HEAD_Y = 1.62;
const ELBOW_X = 0.2 * TIAMAT_BULK + 0.1 * TIAMAT_REACH;
const ELBOW_Y = 1.485 - 0.28 * TIAMAT_REACH;
const WRIST_X = ELBOW_X + 0.08 * TIAMAT_REACH;
const WRIST_Y = ELBOW_Y - 0.25 * TIAMAT_REACH;
const ANKLE_Y = 0.06;

/** A point of the sculpt (modelling scale, from the ground) in metres in the chest bone's space. */
const onChest = (x: number, y: number, z: number): [number, number, number] => [x * TIAMAT_SCALE, (y - CHEST_Y) * TIAMAT_SCALE, z * TIAMAT_SCALE];

/**
 * Where the gear meets the sculpt, in metres in the chest bone's space. These repeat `TIAMAT_MOUNTS` in
 * `tools/bake/archetypes/tiamat.ts`. Re-bake and re-check both if either moves.
 */
const DRUM_PORT = onChest(-0.5, 1.045, -0.27);
const CHEST_FURNACE = { at: onChest(0, 1.3, 0.207 + 0.003), w: 0.104 * TIAMAT_SCALE, h: 0.056 * TIAMAT_SCALE };
const BACK_FURNACE = { at: onChest(0, 1.33, -0.407 - 0.003), w: 0.088 * TIAMAT_SCALE, h: 0.098 * TIAMAT_SCALE };
const STACK = { foot: [0.115, 1.52, -0.31], lip: [0.16, 1.93, -0.36], glow: [0.5, 0.8], r: 0.0475 * TIAMAT_SCALE } as const;

/**
 * The folding howitzer. Its swing arm turns on the pin baked on the pack's left shoulder (`hinge`). The arm is `arm` long
 * and holds a rocker between its ends; the rocker, the turntable on it and the gun keep their own elevation whatever the
 * arm does. Arm angles are measured about the pin from straight up, positive toward his front.
 *   stowed:   arm hanging straight down (`armStow`), gun at `elevStow` — upright along his back, leaning 5 degrees forward
 *   deployed: arm up and forward (`armDeploy`), gun level across the left pauldron, free to traverse and elevate
 * Between the two the arm goes round the back, over the top of the pack.
 * In metres along the bore from the trunnion: the cradle runs back to `breechZ`, the barrel out to `muzzleZ`.
 */
const HOW = {
  hinge: onChest(0.37, 1.56, -0.32),
  arm: 0.1887 * TIAMAT_SCALE,
  armStow: -Math.PI,
  armDeploy: 0.5586,
  /** Stowed elevation, measured from his heading (not his chest): 84 degrees, a shade forward of straight up. */
  elevStow: 1.466,
  /** How far the bore stands off the trunnion axis, toward the top of the gun. */
  trunnionRise: 0.27,
  breechZ: -0.62,
  sleeveZ: 0.2,
  brakeZ0: 1.68,
  muzzleZ: 2.14,
  /** How far the barrel runs back in its cradle at full recoil. */
  recoil: 0.42,
  /** Traverse limits when deployed: little toward his head, wide away from it. */
  yawIn: -0.15,
  yawOut: 1.15,
  pitchDown: -0.26,
  pitchUp: 0.58,
} as const;

/**
 * The rotary cannon, in metres along its bore from the elbow (+Z ahead, +Y up when he levels it, -X outboard).
 * The baked coupling cuff ends at 0.29 m; the locking collar swallows that flange and the receiver starts behind it.
 * Three heavy barrels in a tight triangle.
 */
const GUN = {
  barrels: 3,
  clusterR: 0.094,
  barrelR: 0.066,
  collarZ: 0.295,
  receiverZ0: 0.34,
  receiverZ1: 0.86,
  bearingZ1: 1.0,
  barrelZ0: 0.96,
  barrelZ1: 2.12,
  muzzleZ: 2.15,
  /** Between the two feed rollers under the receiver: where the belt leaves the gun. */
  feed: [0, -0.3, 0.56] as readonly [number, number, number],
} as const;
const barrelAngle = (i: number): number => (i / GUN.barrels) * TAU + Math.PI / 2;

/** The belt: one link every `BELT_PITCH` metres, lying across `BELT_WIDTH`. */
const BELT_PITCH = 0.054;
const BELT_WIDTH = 0.21;
/** Enough links for 2.8 m: the longest reach measured across his poses is 2.3 m (cannon raised and firing). */
const BELT_LINKS = 52;
const BELT_MIN_LEN = 0.9;
/** Slack is paid out up to here; past it the belt simply runs straighter. */
const BELT_MAX_LEN = 2.45;

const _v0 = new THREE.Vector3();
const _v1 = new THREE.Vector3();
const _qOverride = new THREE.Quaternion();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _beltA = new THREE.Vector3();
const _beltB = new THREE.Vector3();
const _beltT = new THREE.Vector3();
const _beltX = new THREE.Vector3();
const _beltY = new THREE.Vector3();
const _beltN = new THREE.Vector3();
const _beltGunX = new THREE.Vector3();
const _beltDrumX = new THREE.Vector3();
const _beltP = new THREE.Vector3();
const _beltM = new THREE.Matrix4();
const _beltInv = new THREE.Matrix4();
const _beltHide = new THREE.Matrix4().makeScale(0, 0, 0);
const _qFlinch = new THREE.Quaternion();
const _qChest = new THREE.Quaternion();
const _qUpper = new THREE.Quaternion();
const _qLayer = new THREE.Quaternion();
const _qRoot = new THREE.Quaternion();
const _qShieldStowed = new THREE.Quaternion();
const _qShieldMount = new THREE.Quaternion();
const _qShieldWorld = new THREE.Quaternion();
const _qShieldTarget = new THREE.Quaternion();
const _vShieldLocal = new THREE.Vector3();
const _shoulder = new THREE.Vector3();
const _elbow = new THREE.Vector3();
const _aimDir = new THREE.Vector3();
const _pivot = new THREE.Vector3();
const _hand = new THREE.Vector3();
const _pole = new THREE.Vector3();
const _fwd = new THREE.Vector3();
const _left = new THREE.Vector3();
const _hint = new THREE.Vector3();
const _armGun = makeArmSolve();
const _armClaw = makeArmSolve();
const _glowInv = new THREE.Matrix4();
const _glowLocalO = new THREE.Vector3();
const _glowLocalD = new THREE.Vector3();
const _glowLocalPt = new THREE.Vector3();
const _glowLocalNorm = new THREE.Vector3();
const _glowHitNorm = new THREE.Vector3();
const X_AXIS = new THREE.Vector3(1, 0, 0);
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const UP = new THREE.Vector3(0, 1, 0);

/** Precomputed chest-bone local bounds for TIAMAT's glowing orange furnace & exhaust stack weakspots. */
const CHEST_FURNACE_BOX = {
  cx: CHEST_FURNACE.at[0], cy: CHEST_FURNACE.at[1], cz: CHEST_FURNACE.at[2],
  hx: CHEST_FURNACE.w + 0.1, hy: CHEST_FURNACE.h + 0.08, hz: 0.24,
} as const;
const BACK_FURNACE_BOX = {
  cx: BACK_FURNACE.at[0], cy: BACK_FURNACE.at[1], cz: BACK_FURNACE.at[2],
  hx: BACK_FURNACE.w + 0.1, hy: BACK_FURNACE.h + 0.08, hz: 0.24,
} as const;
const STACK_GLOW_SPHERES: readonly { x: number; y: number; z: number; r: number }[] = (() => {
  const spheres: { x: number; y: number; z: number; r: number }[] = [];
  for (const side of [-1, 1] as const) {
    const foot = onChest(side * STACK.foot[0], STACK.foot[1], STACK.foot[2]);
    const lip = onChest(side * STACK.lip[0], STACK.lip[1], STACK.lip[2]);
    for (const t of [0.54, 0.78] as const) {
      spheres.push({
        x: foot[0] + (lip[0] - foot[0]) * t,
        y: foot[1] + (lip[1] - foot[1]) * t,
        z: foot[2] + (lip[2] - foot[2]) * t,
        r: 0.19,
      });
    }
  }
  return spheres;
})();
const STACK_GLOW_CENTERS: readonly [number, number, number][] = [-1, 1].map(side => {
  const foot = onChest(side * STACK.foot[0], STACK.foot[1], STACK.foot[2]);
  const lip = onChest(side * STACK.lip[0], STACK.lip[1], STACK.lip[2]);
  const t = (STACK.glow[0] + STACK.glow[1]) * 0.5;
  return [foot[0] + (lip[0] - foot[0]) * t, foot[1] + (lip[1] - foot[1]) * t, foot[2] + (lip[2] - foot[2]) * t] as [number, number, number];
});

function raycastLocalAabb(
  o: THREE.Vector3,
  d: THREE.Vector3,
  cx: number,
  cy: number,
  cz: number,
  hx: number,
  hy: number,
  hz: number,
  maxDist: number,
  outNorm: THREE.Vector3,
): number {
  let tMin = 0.05;
  let tMax = maxDist;
  let nx = 0, ny = 0, nz = 1;

  // X slab
  const minX = cx - hx, maxX = cx + hx;
  if (Math.abs(d.x) < 1e-7) {
    if (o.x < minX || o.x > maxX) return -1;
  } else {
    const inv = 1 / d.x;
    let t1 = (minX - o.x) * inv;
    let t2 = (maxX - o.x) * inv;
    let sn = -1;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; sn = 1; }
    if (t1 > tMin) { tMin = t1; nx = sn; ny = 0; nz = 0; }
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return -1;
  }

  // Y slab
  const minY = cy - hy, maxY = cy + hy;
  if (Math.abs(d.y) < 1e-7) {
    if (o.y < minY || o.y > maxY) return -1;
  } else {
    const inv = 1 / d.y;
    let t1 = (minY - o.y) * inv;
    let t2 = (maxY - o.y) * inv;
    let sn = -1;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; sn = 1; }
    if (t1 > tMin) { tMin = t1; nx = 0; ny = sn; nz = 0; }
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return -1;
  }

  // Z slab
  const minZ = cz - hz, maxZ = cz + hz;
  if (Math.abs(d.z) < 1e-7) {
    if (o.z < minZ || o.z > maxZ) return -1;
  } else {
    const inv = 1 / d.z;
    let t1 = (minZ - o.z) * inv;
    let t2 = (maxZ - o.z) * inv;
    let sn = -1;
    if (t1 > t2) { const tmp = t1; t1 = t2; t2 = tmp; sn = 1; }
    if (t1 > tMin) { tMin = t1; nx = 0; ny = 0; nz = sn; }
    if (t2 < tMax) tMax = t2;
    if (tMin > tMax) return -1;
  }

  outNorm.set(nx, ny, nz);
  return tMin;
}
/** The gun shoulder and the claw shoulder at a stand, in metres from his feet in his own axes: where aim angles are measured from. */
const GUN_PIVOT = new THREE.Vector3(-0.2 * TIAMAT_BULK * TIAMAT_SCALE, 2.72, 0);
const CLAW_PIVOT = new THREE.Vector3(0.2 * TIAMAT_BULK * TIAMAT_SCALE, 2.72, 0);
/** Bones the cross-fade between actions remembers. */
const BLEND_BONES: readonly number[] = [
  H.spine, H.chest, H.head,
  H.upperArmL, H.foreArmL, H.upperArmR, H.foreArmR,
  H.thighL, H.thighR, H.shinL, H.shinR,
];

/** Moves that raise the left arm overhead, or fire the howitzer upright: the howitzer is held stowed through them. */
const HOWITZER_STOWED_FOR: ReadonlySet<TiamatClawAction> = new Set<TiamatClawAction>([
  'grab_hold', 'throw_release', 'jugg_rip_lift', 'jugg_rip_tear', 'taunt_chestbeat', 'taunt_flex',
  'howitzer_barrage_windup', 'howitzer_barrage_fire', 'leap_windup', 'leap_air', 'leap_slam',
  'shield_charge_windup', 'shield_charge', 'shield_bash',
  'car_pickup', 'car_hold', 'car_throw_release',
  'rocket_catch', 'rocket_return', 'jet_swat', 'idle_clean',
]);

const THROW_RELEASE = throwGripDuringHold(new THREE.Vector3(), 1, 0);

const _loco: LocomotionInput = {
  speed: 0,
  moveX: 0,
  moveZ: 0,
  aimYaw: 0,
  aimPitch: 0,
  grounded: true,
};

interface MovingParts {
  barrels?: THREE.Object3D;
  slide?: THREE.Object3D;
  slideRest?: THREE.Vector3;
}

export class TiamatModel {
  readonly root = new THREE.Group();

  // ---- Active Baked Character (real game) + Lightweight Fallback Proxy (headless tests / preload) -------------
  private char: CharacterInstance | null = null;
  private loadingChar = false;
  private disposed = false;
  private readonly fallbackRoot = new THREE.Group();
  private readonly fallbackHead = new THREE.Group();
  private readonly fallbackChest = new THREE.Group();
  private readonly fallbackForeArmR = new THREE.Group();
  private readonly fallbackHandL = new THREE.Group();

  // ---- Mounted Heavy Weapons & Eye-Beam Anchors (reparented onto real Character bones when loaded!) -----------
  private readonly howitzerMount = new THREE.Group();
  /** Turns on the hinge pin: carries the swing arm. */
  private readonly howitzerArmPivot = new THREE.Group();
  /** On the arm's end, turned back against the arm so the turntable above it stays upright. */
  private readonly howitzerKnuckle = new THREE.Group();
  private readonly howitzerYawPivot = new THREE.Group();
  private readonly howitzerPitchPivot = new THREE.Group();
  private readonly howitzerMuzzleAnchor = new THREE.Object3D();
  private readonly howitzerMoving: MovingParts;

  /**
   * The metal every piece of gear is drawn in. The shared `solid` metal is the one that sits right beside the baked body
   * (the brightened `nearby` one made the guns look pasted on); this is that metal with a trace of its own light, so the
   * darkest plates still show their edges in an unlit corner.
   */
  private readonly gearMat: THREE.MeshStandardMaterial;

  private readonly vulcanMount = new THREE.Group();
  private readonly vulcanMuzzleAnchor = new THREE.Object3D();
  private readonly vulcanMoving: MovingParts;
  private vulcanRecoil = 0;

  // ---- Ammo belt: cannon feed rollers (on `vulcanMount`) to the drum port (on the chest bone) ------------------
  private readonly beltGunAnchor = new THREE.Object3D();
  private readonly beltDrumAnchor = new THREE.Object3D();
  private readonly beltGeo: THREE.BufferGeometry;
  private readonly beltMesh: THREE.InstancedMesh;
  /** Horizontal heading from the gun to the drum, kept from the last frame it was well defined. */
  private readonly beltDir = new THREE.Vector3(0, 0, -1);
  /** A weight on a spring that trails the belt's middle, so the loop swings when he turns or swings the arm. */
  private readonly beltSway = new THREE.Vector3();
  private readonly beltSwayVel = new THREE.Vector3();
  private beltLen = 0;
  private beltFeed = 0;

  private readonly clawMount = new THREE.Group();
  private readonly clawFingers: THREE.Group[] = [];
  /** The second joint of each talon: the hooked blade, hinged on the armoured knuckle. */
  private readonly clawTips: THREE.Group[] = [];
  private readonly clawGripAnchor = new THREE.Object3D();
  private readonly heldRocketGroup = new THREE.Group();
  private readonly heldRocketPlume: THREE.Mesh;
  private readonly heldRocketPlumeMat: THREE.MeshBasicMaterial;
  private readonly leftPalmAnchor = new THREE.Object3D();
  private readonly shieldMount = new THREE.Group();
  private readonly shieldRig: TiamatShieldRig;
  private shieldDeployLevel = 0;
  private readonly palmOrbMat: THREE.ShaderMaterial;
  private readonly palmOrbGeo: THREE.IcosahedronGeometry;
  private readonly palmChargeOrb: THREE.Mesh;
  private readonly palmChargeHalo: THREE.Mesh;

  private readonly eyeAnchorL = new THREE.Object3D();
  private readonly eyeAnchorR = new THREE.Object3D();
  private readonly eyeFlareMat: THREE.MeshBasicMaterial;
  private readonly eyeFlareL: THREE.Mesh;
  private readonly eyeFlareR: THREE.Mesh;

  /** Extra light over the chest grille, the pack vent and both stacks. Dark until `exhaustBoost` raises it. */
  private readonly furnaceMat: THREE.MeshBasicMaterial;
  private readonly furnaceGroup = new THREE.Group();
  private furnaceLevel = 0;

  // ---- Dynamic Animation State --------------------------------------------------------------------------------
  private stridePhase = 0;
  private lastStepHalf = 0;
  private vulcanAngle = 0;
  private howitzerRecoil = 0;
  private howitzerYawCurr = 0;
  private howitzerPitchCurr = 0;
  /** 0 stowed upright on his back, 1 level over the left shoulder. Eased toward `howitzerDeploy`. */
  private howitzerDeployCurr = 0;
  private flinchCurr = 0;
  private flinchSide = 1;
  /** Seconds since a footfall was last reported, for the watchdog in `update`. */
  private sinceStep = 0;
  /** True on a frame where a pose has bent the legs by hand, so the feet must be put back on the ground. */
  private legsPosed = false;
  private lastAction: TiamatClawAction = 'idle';
  private animTime = 0;
  private actionBlendLeft = 0;
  private actionBlendTime = 0.14;
  private readonly prevActionQ = new Map<number, THREE.Quaternion>();
  /** Last frame's pose of `BLEND_BONES` as the walk and the action left it, before the aim layer. */
  private readonly actionQ: THREE.Quaternion[] = BLEND_BONES.map(() => new THREE.Quaternion());

  // ---- Aim layer (see `anim.ts`) ---------------------------------------------------------------------------------
  /**
   * Stands in for the animator's root. It carries his real heading (the character itself sits unturned inside `root`), so
   * the animator knows when he turns: planted feet hold their ground and step round instead of swivelling with him.
   */
  private readonly gaitFrame = new THREE.Object3D();
  private lastYaw = 0;
  private readonly gunAim = new AimTracker(AIM.gunOmega, AIM.gunZeta, AIM.gunRate, AIM.gunAccel);
  private readonly clawAim = new AimTracker(AIM.clawOmega, AIM.clawZeta, AIM.clawRate, AIM.clawAccel);
  private readonly gunFade = new Fader();
  private readonly palmFade = new Fader();
  private readonly blastFade = new Fader();
  private readonly throwFade = new Fader();
  /** The points the cannon's bore and the claw's axis are laid through this frame (world): the aim, as tracked. */
  private readonly gunAimPoint = new THREE.Vector3();
  private readonly clawAimPoint = new THREE.Vector3();
  /** 0..1 jolt from the cannon's last rounds and from the last palm orb, dying away. */
  private gunKick = 0;
  private palmKick = 0;
  private lookYaw = 0;
  private lookPitch = 0;
  private readonly throwDirKept = new THREE.Vector3(0, 0, 1);
  /** Where the grip is in the throw's own frame right now, and how far the trunk is wound, kept through the fade-out. */
  private readonly throwGrip = new THREE.Vector3(1, 0.2, 0.1);
  private throwCoilNow = 0;
  /** 0 cradled .. 1 thrust out: the charged blast's shove. */
  private blastShove = 0;
  /** True when the pose being faded from had the legs posed by hand. */
  private blendLegs = false;
  /** The claw arm measured off the mounted gear: elbow from shoulder, and palm and grip from elbow, in bone space. */
  private readonly clawUpperVec = new THREE.Vector3(0.3, -0.9, 0);
  private readonly palmTip = new THREE.Vector3(0.3, -1, 0.07);
  private readonly gripTip = new THREE.Vector3(0.3, -1, 0.07);
  /** The claw's axis (the way a palm orb leaves) in the hand bone's space. */
  private readonly clawLine = new THREE.Vector3(0.3, -0.95, 0.07).normalize();

  /** Fires true on the frame a heavy footfall lands so the controller can emit dust & footsteps. */
  footstepNow = false;
  /** World side sign of the foot that just landed (+1 left, -1 right). */
  footstepSide = 1;

  constructor(materials: ModelMaterials, private readonly ctx?: Ctx) {
    this.root.name = 'tiamat-ally';
    this.gearMat = materials.ctx.render.materials.patch(
      new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, metalness: 0.68, roughness: 0.44, emissive: '#0d1116' }),
    );

    // 1. Build the proxy with his proportions (3.5 m to the top of the helmet, small head)
    this.buildFallbackProxy(materials);
    this.root.add(this.fallbackRoot);

    // 2. Build live mounted heavy weapon rigs + ammo belt + eye sockets + left-palm crimson Lance charge orb
    this.howitzerMoving = this.buildShoulderHowitzer(materials);
    this.vulcanMoving = this.buildRightVulcan(materials);
    this.buildLeftSiegeClaw(materials);
    this.shieldRig = buildTiamatShield(materials, this.gearMat);
    this.shieldMount.name = 'tiamat_shield_mount';
    this.shieldMount.add(this.shieldRig.root);
    this.furnaceMat = new THREE.MeshBasicMaterial({
      color: 0x000000, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, fog: false,
      side: THREE.DoubleSide,
    });
    this.buildFurnaceFlare();
    this.beltGeo = buildBeltLink();
    this.beltMesh = new THREE.InstancedMesh(this.beltGeo, this.gearMat, BELT_LINKS);
    this.beltMesh.name = 'tiamat-ammo-belt';
    this.beltMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // The links are placed in the root's space every frame and range over two metres: no bounds worth testing.
    this.beltMesh.frustumCulled = false;
    for (let i = 0; i < BELT_LINKS; i++) this.beltMesh.setMatrixAt(i, _beltHide);
    this.root.add(this.beltMesh);

    // Left-palm crimson Lance energy charge orb (reuses Lance/Orbital plasma turbulence shader tinted blazing red)
    this.palmOrbMat = orbitalMaterials().column;
    this.palmOrbMat.uniforms.uRim!.value = new THREE.Color('#ff2210').multiplyScalar(3.4);
    this.palmOrbMat.uniforms.uCore!.value = new THREE.Color('#fff2e4').multiplyScalar(6.4);
    this.palmOrbGeo = new THREE.IcosahedronGeometry(1, 3);
    this.palmChargeOrb = new THREE.Mesh(this.palmOrbGeo, this.palmOrbMat);
    this.palmChargeHalo = new THREE.Mesh(this.palmOrbGeo, this.palmOrbMat);
    this.palmChargeOrb.visible = false;
    this.palmChargeHalo.visible = false;
    this.palmChargeOrb.frustumCulled = false;
    this.palmChargeHalo.frustumCulled = false;
    this.leftPalmAnchor.add(this.palmChargeOrb, this.palmChargeHalo);

    // Twin eye-beam sockets & dynamic charge flare orbs (exact coordinates matching `tools/bake/archetypes/tiamat.ts`)
    this.eyeAnchorL.position.set(0.034 * TIAMAT_SCALE, 0.090 * TIAMAT_SCALE, 0.104 * TIAMAT_SCALE);
    this.eyeAnchorR.position.set(-0.034 * TIAMAT_SCALE, 0.090 * TIAMAT_SCALE, 0.104 * TIAMAT_SCALE);
    this.eyeFlareMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(EYE_CORE),
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const flareGeo = new THREE.SphereGeometry(0.046, 10, 8);
    this.eyeFlareL = new THREE.Mesh(flareGeo, this.eyeFlareMat);
    this.eyeFlareR = new THREE.Mesh(flareGeo, this.eyeFlareMat);
    this.eyeAnchorL.add(this.eyeFlareL);
    this.eyeAnchorR.add(this.eyeFlareR);

    // Visible snatched rocket prop clutched inside his siege claw (sized to read clearly in his massive talons)
    this.heldRocketGroup.name = 'tiamat_held_rocket';
    const rB = new ModelBuilder();
    // Main warhead fuselage along +Z (nose forward out of the claw)
    rB.cyl(0.088, 0.088, 0.92, 12, '#4c573c', { at: [0, 0, 0], rot: [Math.PI / 2, 0, 0] });
    rB.cyl(0.095, 0.095, 0.14, 12, '#b02418', { at: [0, 0, 0.30], rot: [Math.PI / 2, 0, 0] });
    rB.cyl(0.008, 0.088, 0.34, 12, '#7d8790', { at: [0, 0, 0.62], rot: [Math.PI / 2, 0, 0] });
    rB.cyl(0.072, 0.052, 0.14, 10, '#252b31', { at: [0, 0, -0.52], rot: [Math.PI / 2, 0, 0] });
    // 4 cruciform tail stabilizer fins
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      rB.box(0.016, 0.18, 0.24, '#353e46', {
        at: [Math.cos(a) * 0.125, Math.sin(a) * 0.125, -0.34],
        rot: [0, 0, a + Math.PI / 2],
      });
    }
    this.heldRocketGroup.add(materials.group(rB, this.gearMat));
    this.heldRocketPlumeMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color('#ffaa38'),
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    const plumeGeo = new THREE.ConeGeometry(0.085, 0.52, 10);
    plumeGeo.rotateX(-Math.PI / 2);
    plumeGeo.translate(0, 0, -0.82);
    this.heldRocketPlume = new THREE.Mesh(plumeGeo, this.heldRocketPlumeMat);
    this.heldRocketGroup.add(this.heldRocketPlume);
    this.heldRocketGroup.visible = false;
    this.clawGripAnchor.add(this.heldRocketGroup);

    // Attach to fallback bones initially (reparented cleanly to real baked `Character` bones once ready!)
    this.attachGearToBones(this.fallbackChest, this.fallbackHead, this.fallbackForeArmR, this.fallbackHandL, this.fallbackHandL);

    // 3. Kick off loading the real SDF-baked `tiamat` Character mesh when running in-game
    this.ensureBakedCharacter();
  }

  /** Attaches the baked `tiamat` mesh + PBR atlas synchronously if preloaded, else loads and swaps in. */
  ensureBakedCharacter(): void {
    const lib = this.ctx?.characters;
    if (!lib || this.char || this.loadingChar || this.disposed) return;

    const mountSpawned = (spawned: CharacterInstance): void => {
      this.char = spawned;
      this.char.root.position.set(0, 0, 0);
      this.char.root.rotation.set(0, 0, 0);
      this.char.setLod?.(0);
      this.char.setShadowActive?.(true);
      this.root.add(this.char.root);
      this.fallbackRoot.visible = false;

      // CRITICAL: `this.char.root` stays at local (0,0,0) inside `this.root` (which carries TIAMAT's world
      // position & yaw). Setting `treadmill = true` tells `HumanoidAnimator` to drive full walk & run leg
      // strides directly from `_loco.speed` / `_loco.moveZ` and fire `onFootstep` on real foot plants!
      const anim = this.char.anim as unknown as {
        treadmill?: boolean;
        groundAt?: unknown;
        onFootstep?: ((x: number, y: number, z: number, strength: number) => void) | null;
      };
      anim.treadmill = true;
      // On a treadmill the animator's own frame wanders off from the model, so a ground sampler would be asked about
      // places he is not standing. With none, every foot plants at the root's height.
      anim.groundAt = null;
      anim.onFootstep = () => this.reportFootstep();
      // The animator reads its root only for a position and a heading. Hand it one that turns as he does.
      this.gaitFrame.rotation.y = this.root.rotation.y;
      this.lastYaw = this.root.rotation.y;
      (anim as unknown as { root: THREE.Object3D }).root = this.gaitFrame;
      (anim as unknown as { resetFeet?: () => void }).resetFeet?.();

      // Reparent the shoulder howitzer, the arm cannon, the belt's drum port, the siege claw, the telescoping
      // tower shield, and the twin eye anchors onto the live skinned bones of the baked TIAMAT skeleton.
      this.attachGearToBones(
        this.char.bones[H.chest]!,
        this.char.bones[H.head]!,
        this.char.bones[H.foreArmR]!,
        this.char.bones[H.handL]!,
        this.char.bones[H.foreArmL]!,
      );
      // The claw arm's lengths, for the reach solve: the palm and the grip both lie on the forearm's line.
      const handL = this.char.bones[H.handL]!;
      this.clawUpperVec.copy(this.char.bones[H.foreArmL]!.position);
      this.palmTip.copy(this.leftPalmAnchor.position).applyQuaternion(this.clawMount.quaternion).add(this.clawMount.position).add(handL.position);
      this.gripTip.copy(this.clawGripAnchor.position).applyQuaternion(this.clawMount.quaternion).add(this.clawMount.position).add(handL.position);
      this.root.updateMatrixWorld(true);
    };

    // Fast path: if CallInManager already preloaded 'tiamat', spawn synchronously on Frame 0 (zero proxy flash!)
    try {
      const immediate = lib.spawn('tiamat');
      if (immediate) {
        mountSpawned(immediate);
        return;
      }
    } catch {
      // Not loaded yet — fall through to async load below.
    }

    this.loadingChar = true;
    void lib
      .load(['tiamat'])
      .then(() => {
        if (this.disposed || this.char) return;
        mountSpawned(lib.spawn('tiamat'));
      })
      .catch(err => {
        console.warn('[tiamat] Failed to load baked tiamat character; keeping proxy rig', err);
      })
      .finally(() => {
        this.loadingChar = false;
      });
  }

  private attachGearToBones(
    chestBone: THREE.Object3D,
    headBone: THREE.Object3D,
    foreArmRBone: THREE.Object3D,
    handLBone: THREE.Object3D,
    foreArmLBone: THREE.Object3D,
  ): void {
    // The 105 mm howitzer's swing arm turns on the pin through the lugs baked on the pack's left shoulder.
    this.howitzerMount.position.set(HOW.hinge[0], HOW.hinge[1], HOW.hinge[2]);
    this.howitzerMount.rotation.set(0, 0, 0);
    chestBone.add(this.howitzerMount);

    // Furnace flare over the chest grille, the pack vent and the stacks.
    chestBone.add(this.furnaceGroup);

    // The belt's far end: the feed throat on the ammo drum, on the right rear of the pack.
    this.beltDrumAnchor.position.set(DRUM_PORT[0], DRUM_PORT[1], DRUM_PORT[2]);
    chestBone.add(this.beltDrumAnchor);

    // The rotary cannon IS the right forearm. Its origin is the elbow joint and its bore (+Z) runs straight down the
    // forearm bone (-Y), the same line the baked coupling cuff is turned on, so there is nothing under it to clip. With
    // the arm levelled, the cannon's +Y is up: cowl on top, feed rollers and belt underneath.
    this.vulcanMount.position.set(0, 0, 0);
    this.vulcanMount.rotation.set(Math.PI * 0.5, 0, 0);
    foreArmRBone.add(this.vulcanMount);

    // The siege claw's hub sits on the ringed socket at the end of his left gauntlet: 0.42 m down the forearm's line
    // from the wrist, turned so its own -Y runs along that line.
    this.clawMount.position.set(0.127, -0.396, 0.028);
    this.clawMount.rotation.set(-0.068, 0, 0.31);
    handLBone.add(this.clawMount);
    this.clawLine.set(0, -1, 0).applyQuaternion(this.clawMount.quaternion).normalize();

    // The telescoping Roman tower shield rides the outside of the left forearm bone (`foreArmL`), aligned along
    // the forearm axis with +Y running toward the wrist and +Z facing the back/outer forearm so raising the arm
    // across his chest squares the tall curved scutum straight forward across his weakspots.
    this.shieldMount.position.set(0.14, -0.44, -0.02);
    this.shieldMount.rotation.set(Math.PI + 0.068, 0, -0.31);
    foreArmLBone.add(this.shieldMount);

    // Twin ocular red-beam sockets locked directly inside his sculpted visor slits on the head bone
    headBone.add(this.eyeAnchorL);
    headBone.add(this.eyeAnchorR);
  }

  /** Lightweight proxy with his proportions, used only in headless tests or before the mesh streams in. */
  private buildFallbackProxy(materials: ModelMaterials): void {
    const s = TIAMAT_SCALE;
    const b = new ModelBuilder();
    // Barrel chest, thick legs set wide, small human-sized helmet: 3.5 m to the top of the head.
    b.solid(chamferBox(1.3, 0.92, 0.86, 0.16), CHASSIS_DARK, { at: [0, 1.38 * s, 0] });
    b.solid(chamferBox(1.16, 0.5, 0.72, 0.1), CHASSIS_MID, { at: [0, 1.04 * s, 0] });
    for (const side of [-1, 1] as const) {
      b.cyl(0.27, 0.3, 0.92 * s, 10, CHASSIS_DARK, { at: [side * 0.1 * TIAMAT_BULK * s, 0.46 * s, 0] });
      b.cyl(0.22, 0.2, 0.34 * s, 10, CHASSIS_MID, { at: [side * 0.44 * s, 1.32 * s, 0], rot: [0, 0, side * 0.34] });
      b.solid(new THREE.SphereGeometry(0.44, 10, 8), CHASSIS_OBSIDIAN, { at: [side * 0.2 * TIAMAT_BULK * s, 1.5 * s, 0] });
    }
    // Small human-sized head (~0.36 m wide)
    b.solid(chamferBox(0.36, 0.4, 0.38, 0.07), CHASSIS_DARK, { at: [0, 1.71 * s, 0.04] });
    this.fallbackRoot.add(materials.group(b, materials.nearby));

    // The proxy's bone pivots stand where `humanoidRig('tiamat')` puts the baked ones.
    this.fallbackChest.position.set(0, CHEST_Y * s, 0);
    this.fallbackHead.position.set(0, HEAD_Y * s, 0.02 * s);
    this.fallbackForeArmR.position.set(-ELBOW_X * s, ELBOW_Y * s, 0);
    this.fallbackHandL.position.set(WRIST_X * s, WRIST_Y * s, 0.02 * s);
    this.fallbackRoot.add(this.fallbackChest, this.fallbackHead, this.fallbackForeArmR, this.fallbackHandL);
  }

  /**
   * The folding 105 mm howitzer. From the hinge on the pack's left shoulder: a forked swing arm, a rocker held by its
   * trunnion pins between the fork's ends (elevation), a turntable on the rocker (traverse), and the gun on the
   * turntable. The gun rides above the trunnion axis, so with the muzzle to the sky it stands behind the fork and its
   * breech swings down past the arm with nothing in the way. Returns the barrel, which runs back in the cradle on recoil.
   */
  private buildShoulderHowitzer(materials: ModelMaterials): MovingParts {
    const across: readonly [number, number, number] = [0, 0, Math.PI / 2];
    const L = HOW.arm;

    // Swing arm, built standing straight up from the pin: a hub on the pin and two waisted cheeks to the trunnion.
    const armB = new ModelBuilder();
    armB.cyl(0.062, 0.062, 0.196, 12, CHASSIS_IRON, { rot: across });
    const cheek: [number, number][] = [
      [-0.072, 0], [-0.046, -0.062], [0.046, -0.062], [0.072, 0], [0.05, L * 0.5], [0.066, L],
      [0.04, L + 0.06], [-0.04, L + 0.06], [-0.066, L], [-0.05, L * 0.5],
    ];
    for (const side of [-1, 1] as const) {
      armB.solid(sideProfile(cheek, 0.034, 0.008), CHASSIS_MID, { at: [side * 0.08, 0, 0], rot: ACROSS });
      armB.cyl(0.04, 0.04, 0.02, 10, PISTON_STEEL, { at: [side * 0.106, L, 0], rot: across });
      armB.cyl(0.03, 0.03, 0.016, 8, PISTON_STEEL, { at: [side * 0.104, 0, 0], rot: across });
    }
    armB.solid(chamferBox(0.13, 0.07, 0.05, 0.012), CHASSIS_DARK, { at: [0, L * 0.44, -0.012] });
    armB.solid(sideProfile([[-0.03, L * 0.22], [0.03, L * 0.22], [0.024, L * 0.72], [-0.024, L * 0.72]], 0.01, 0.003), WAR_STRIPE_MAIN, { at: [0.1, 0, 0], rot: ACROSS });
    this.howitzerArmPivot.add(materials.group(armB, this.gearMat));
    this.howitzerMount.add(this.howitzerArmPivot);

    this.howitzerKnuckle.position.set(0, L, 0);
    this.howitzerArmPivot.add(this.howitzerKnuckle);
    this.howitzerKnuckle.add(this.howitzerPitchPivot);

    // Rocker: the block the trunnion pins pass through, and the turntable's lower race on top of it.
    const rockB = new ModelBuilder();
    rockB.cyl(0.034, 0.034, 0.2, 10, PISTON_STEEL, { rot: across });
    rockB.solid(chamferBox(0.108, 0.17, 0.17, 0.034), CHASSIS_DARK, { at: [0, 0.03, 0] });
    rockB.cyl(0.13, 0.11, 0.03, 16, CHASSIS_IRON, { at: [0, HOW.trunnionRise - 0.155, 0] });
    this.howitzerPitchPivot.add(materials.group(rockB, this.gearMat));

    this.howitzerYawPivot.position.set(0, HOW.trunnionRise, 0);
    this.howitzerPitchPivot.add(this.howitzerYawPivot);

    // ---- Cradle and breech (fixed to the turntable). Bore along +Z at y = 0. ------------------------------------
    const g = new ModelBuilder();
    g.cyl(0.122, 0.122, 0.03, 16, PISTON_STEEL, { at: [0, -0.125, 0] });
    const cradleLen = HOW.sleeveZ + 0.02 - (HOW.breechZ + 0.12);
    const cradleMid = (HOW.sleeveZ + 0.02 + HOW.breechZ + 0.12) / 2;
    g.solid(chamferBox(0.32, 0.25, cradleLen, 0.07), CHASSIS_OBSIDIAN, { at: [0, 0.005, cradleMid] });
    // Sloped armour hood over the cradle, and a keel under it.
    g.solid(sideProfile([[-0.46, 0.1], [0.2, 0.1], [0.12, 0.178], [-0.38, 0.178], [-0.46, 0.14]], 0.25, 0.016), CHASSIS_MID, { rot: ACROSS });
    g.solid(sideProfile([[-0.4, -0.112], [0.14, -0.112], [0.1, -0.152], [-0.36, -0.152]], 0.19, 0.01), CHASSIS_IRON, { rot: ACROSS });
    // Cheek plates with the war-stripe, and a thin amber status line set into the inboard one.
    const cheekPlate: [number, number][] = [[-0.44, -0.085], [0.17, -0.085], [0.2, -0.02], [0.17, 0.085], [-0.44, 0.085], [-0.47, 0.0]];
    for (const side of [-1, 1] as const) {
      g.solid(sideProfile(cheekPlate, 0.03, 0.008), CHASSIS_DARK, { at: [side * 0.165, 0, 0], rot: ACROSS });
      g.solid(sideProfile([[-0.34, -0.05], [-0.14, -0.05], [-0.08, 0.05], [-0.28, 0.05]], 0.012, 0.004), WAR_STRIPE_MAIN, { at: [side * 0.184, 0, 0], rot: ACROSS });
      g.solid(sideProfile([[-0.06, -0.05], [0.06, -0.05], [0.12, 0.05], [0.0, 0.05]], 0.012, 0.004), WAR_STRIPE_MAIN, { at: [side * 0.184, 0, 0], rot: ACROSS });
      for (const z of [-0.4, 0.13]) g.cyl(0.016, 0.016, 0.02, 6, PISTON_STEEL, { at: [side * 0.186, 0.055, z], rot: across });
    }
    g.glow(new THREE.BoxGeometry(0.006, 0.012, 0.22), VENT_AMBER, 3.0, { at: [-0.1815, -0.062, -0.14] });
    // Breech block, breech ring, and the operating lever on the outboard side.
    g.solid(chamferBox(0.27, 0.28, 0.17, 0.06), CHASSIS_IRON, { at: [0, 0, HOW.breechZ + 0.085] });
    g.cyl(0.105, 0.115, 0.04, 14, CHASSIS_DARK, { at: [0, 0, HOW.breechZ - 0.01], rot: ALONG_Z });
    g.solid(ringPlate(0.088, 0.066, 0.012, 0.003), PISTON_STEEL, { at: [0, 0, HOW.breechZ - 0.032] });
    g.cyl(0.062, 0.062, 0.02, 12, BORE_DARK, { at: [0, 0, HOW.breechZ - 0.034], rot: ALONG_Z });
    g.solid(chamferBox(0.03, 0.05, 0.2, 0.01), PISTON_STEEL, { at: [0.158, 0.09, HOW.breechZ + 0.12], rot: [0.3, 0, 0] });
    g.cyl(0.022, 0.022, 0.07, 8, SHELL_BRASS, { at: [0.158, 0.125, HOW.breechZ + 0.03], rot: across });
    // Twin recoil recuperators over the barrel: cylinders, bright rods, brass glands.
    for (const side of [-1, 1] as const) {
      g.cyl(0.046, 0.046, 0.7, 10, CHASSIS_IRON, { at: [side * 0.07, 0.165, 0.12], rot: ALONG_Z });
      g.cyl(0.05, 0.05, 0.03, 10, SHELL_BRASS, { at: [side * 0.07, 0.165, 0.46], rot: ALONG_Z });
      g.cyl(0.024, 0.024, 0.34, 8, PISTON_STEEL, { at: [side * 0.07, 0.165, 0.63], rot: ALONG_Z });
      g.cyl(0.05, 0.05, 0.04, 10, CHASSIS_DARK, { at: [side * 0.07, 0.165, -0.24], rot: ALONG_Z });
    }
    // Mantlet collar where the barrel leaves the cradle.
    g.solid(ringPlate(0.17, 0.112, 0.06, 0.008), CHASSIS_MID, { at: [0, 0, HOW.sleeveZ + 0.03] });
    g.solid(ringPlate(0.176, 0.16, 0.02, 0.004), WAR_STRIPE_MAIN, { at: [0, 0, HOW.sleeveZ + 0.03] });
    this.howitzerYawPivot.add(materials.group(g, this.gearMat));

    // ---- The barrel: runs back along the bore on recoil ----------------------------------------------------------
    const m = new ModelBuilder();
    const tube = (r0: number, r1: number, z0: number, z1: number, color: string, seg = 14): void => {
      m.cyl(r1, r0, z1 - z0, seg, color, { at: [0, 0, (z0 + z1) / 2], rot: ALONG_Z });
    };
    tube(0.108, 0.1, HOW.sleeveZ - 0.5, 0.62, CHASSIS_DARK);
    tube(0.114, 0.114, 0.56, 0.62, CHASSIS_IRON);
    tube(0.078, 0.066, 0.62, HOW.brakeZ0 + 0.02, CHASSIS_MID);
    // Bore evacuator with a brass band at each end, and a stepped collar ahead of it.
    tube(0.1, 0.1, 0.98, 1.26, CHASSIS_DARK);
    tube(0.104, 0.104, 0.965, 0.99, SHELL_BRASS);
    tube(0.104, 0.104, 1.25, 1.275, SHELL_BRASS);
    tube(0.084, 0.078, 1.44, 1.52, CHASSIS_IRON);
    tube(0.082, 0.082, 0.76, 0.8, PISTON_STEEL);
    // Rectangular perforated muzzle brake: two side walls with four ports each, slotted top and bottom, a ring plate at
    // each end and three baffles inside, so daylight shows through every port.
    const bz0 = HOW.brakeZ0, bz1 = HOW.muzzleZ;
    const bLen = bz1 - bz0, bMid = (bz0 + bz1) / 2;
    const bw = 0.3, bh = 0.22;
    const ports: [number, number, number, number][] = [];
    for (let i = 0; i < 4; i++) ports.push([-bLen / 2 + 0.07 + i * ((bLen - 0.14) / 3), 0, 0.034, 0.068]);
    for (const side of [-1, 1] as const) {
      m.solid(slottedPlate(bLen, bh, 0.034, ports, 0.02), CHASSIS_OBSIDIAN, { at: [side * (bw / 2 - 0.017), 0, bMid], rot: ACROSS });
      m.solid(slottedPlate(bw, bLen, 0.03, [[0, -0.1, 0.085, 0.03], [0, 0.03, 0.085, 0.03], [0, 0.15, 0.085, 0.024]], 0.02), CHASSIS_DARK, {
        at: [0, side * (bh / 2 - 0.015), bMid], rot: [Math.PI / 2, 0, 0],
      });
    }
    const endPlate = (z: number, hole: number, depth: number, color: string): void => {
      const shape = new THREE.Shape([[-bw / 2, -bh / 2 + 0.02], [-bw / 2 + 0.02, -bh / 2], [bw / 2 - 0.02, -bh / 2], [bw / 2, -bh / 2 + 0.02], [bw / 2, bh / 2 - 0.02], [bw / 2 - 0.02, bh / 2], [-bw / 2 + 0.02, bh / 2], [-bw / 2, bh / 2 - 0.02]].map(([x, y]) => new THREE.Vector2(x, y)));
      shape.holes.push(circlePath(0, 0, hole));
      m.solid(extrudeFlat(shape, depth, 0.005, 10), color, { at: [0, 0, z] });
    };
    endPlate(bz0 + 0.018, 0.064, 0.036, CHASSIS_IRON);
    endPlate(bz1 - 0.02, 0.064, 0.04, CHASSIS_MID);
    for (let i = 0; i < 3; i++) endPlate(bz0 + 0.07 + (i + 0.5) * ((bLen - 0.14) / 3), 0.064, 0.02, CHASSIS_IRON);
    m.solid(ringPlate(0.082, 0.064, 0.014, 0.003), PISTON_STEEL, { at: [0, 0, bz1 - 0.004] });
    m.cyl(0.058, 0.058, 0.03, 12, BORE_DARK, { at: [0, 0, bz0 + 0.03], rot: ALONG_Z });
    m.solid(chamferBox(bw + 0.02, 0.03, 0.05, 0.008), WAR_STRIPE_MAIN, { at: [0, bh / 2 + 0.002, bz0 + 0.05] });
    const slide = materials.group(m, this.gearMat);
    this.howitzerYawPivot.add(slide);

    // The muzzle is the mouth of the brake, on the bore.
    this.howitzerMuzzleAnchor.position.set(0, 0, HOW.muzzleZ);
    this.howitzerYawPivot.add(this.howitzerMuzzleAnchor);

    this.applyHowitzerFold(0, 0, 0);
    return { slide, slideRest: slide.position.clone() };
  }

  /**
   * Sets the howitzer's joints for a fold amount (0 stowed, 1 deployed) and an aim. The arm swings back and up over the
   * shoulder; the gun stays upright for the first part of the swing and comes level over the rest. Traverse only opens
   * up as it nears the shoulder. `yaw` and `pitch` are measured from his heading, so `lean` and `twist` (how far the chest
   * is pitched forward and turned left of it) are taken back out: the gun holds its line while the body under it moves.
   */
  private applyHowitzerFold(deploy: number, yaw: number, pitch: number, lean = 0, twist = 0): void {
    const armAngle = HOW.armStow + (HOW.armDeploy - HOW.armStow) * smooth01(deploy);
    const level = smooth01((deploy - 0.22) / 0.78);
    const lo = 1.2 + (HOW.pitchDown - 1.2) * level;
    const hi = 1.95 + (HOW.pitchUp + 0.2 - 1.95) * level;
    const elevation = clamp(HOW.elevStow + (pitch - HOW.elevStow) * level + lean, lo, hi);
    this.howitzerArmPivot.rotation.x = armAngle;
    this.howitzerKnuckle.rotation.x = -armAngle;
    this.howitzerPitchPivot.rotation.x = -elevation;
    this.howitzerYawPivot.rotation.y = clamp(yaw - twist, HOW.yawIn, HOW.yawOut) * smooth01((deploy - 0.7) / 0.3);
  }

  /**
   * The 30 mm three-barrel rotary cannon that replaces his right forearm. Built in the mount's own space: origin on the
   * elbow, +Z down the bore. Returns the barrel cluster, which spins about Z and slides back on recoil.
   */
  private buildRightVulcan(materials: ModelMaterials): MovingParts {
    const b = new ModelBuilder();

    // Locking collar that swallows the baked cuff's flange, with six lugs and a crimson witness ring.
    b.cyl(0.228, 0.228, 0.09, 16, CHASSIS_IRON, { at: [0, 0, GUN.collarZ], rot: ALONG_Z });
    b.cyl(0.234, 0.234, 0.02, 16, WAR_STRIPE_MAIN, { at: [0, 0, GUN.collarZ + 0.012], rot: ALONG_Z });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      b.solid(chamferBox(0.06, 0.034, 0.07, 0.01), PISTON_STEEL, {
        at: [Math.cos(a) * 0.236, Math.sin(a) * 0.236, GUN.collarZ - 0.008],
        rot: [0, 0, a - Math.PI / 2],
      });
    }

    // Heavy breech housing: an eight-sided section down the bore, necked to the collar behind, with five armour ribs
    // standing proud of it all the way round.
    const recvLen = GUN.receiverZ1 - GUN.receiverZ0;
    const recvMid = (GUN.receiverZ0 + GUN.receiverZ1) / 2;
    b.cyl(0.2, 0.222, 0.06, 8, CHASSIS_DARK, { at: [0, 0, GUN.receiverZ0 + 0.005], rot: [Math.PI / 2, Math.PI / 8, 0] });
    b.solid(chamferBox(0.42, 0.38, recvLen, 0.095), CHASSIS_OBSIDIAN, { at: [0, 0, recvMid] });
    for (let i = 0; i < 5; i++) {
      b.solid(chamferBox(0.46, 0.42, 0.04, 0.105), i % 2 ? CHASSIS_DARK : CHASSIS_MID, { at: [0, 0, GUN.receiverZ0 + 0.07 + i * ((recvLen - 0.14) / 4)] });
    }

    // Sloped top cowl with two thin amber vent slits.
    b.solid(sideProfile([[0.4, 0.19], [0.82, 0.19], [0.74, 0.262], [0.46, 0.262], [0.4, 0.224]], 0.25, 0.02), CHASSIS_MID, { rot: ACROSS });
    for (let i = 0; i < 2; i++) {
      b.glow(new THREE.BoxGeometry(0.15, 0.006, 0.012), VENT_AMBER, 3.0, { at: [0, 0.2645, 0.53 + i * 0.14] });
    }

    // Inboard cheek armour with the crimson war-stripe; outboard, the rotor drive motor on its saddle.
    const cheek: [number, number][] = [[0.4, -0.11], [0.78, -0.11], [0.83, -0.02], [0.78, 0.11], [0.43, 0.11], [0.4, 0.04]];
    b.solid(sideProfile(cheek, 0.035, 0.01), CHASSIS_MID, { at: [0.232, 0, 0], rot: ACROSS });
    b.solid(sideProfile([[0.49, -0.04], [0.72, -0.04], [0.75, 0.04], [0.52, 0.04]], 0.014, 0.004), WAR_STRIPE_MAIN, { at: [0.253, 0, 0], rot: ACROSS });
    b.solid(sideProfile(cheek, 0.03, 0.008), CHASSIS_DARK, { at: [-0.23, 0, 0], rot: ACROSS });
    b.cyl(0.082, 0.082, 0.3, 12, CHASSIS_IRON, { at: [-0.295, 0.02, 0.6], rot: ALONG_Z });
    b.cyl(0.062, 0.07, 0.06, 12, PISTON_STEEL, { at: [-0.295, 0.02, 0.78], rot: ALONG_Z });
    b.cyl(0.086, 0.086, 0.028, 12, SHELL_BRASS, { at: [-0.295, 0.02, 0.53], rot: ALONG_Z });
    b.cyl(0.05, 0.05, 0.05, 10, BORE_DARK, { at: [-0.295, 0.02, 0.425], rot: ALONG_Z });

    // Feed throat under the breech: a hood with two guide rollers. The belt leaves between them (`GUN.feed`).
    b.solid(sideProfile([[0.44, -0.17], [0.7, -0.17], [0.67, -0.275], [0.64, -0.335], [0.48, -0.335], [0.45, -0.275]], 0.27, 0.014), CHASSIS_MID, { rot: ACROSS });
    b.solid(sideProfile([[0.485, -0.285], [0.635, -0.285], [0.625, -0.35], [0.495, -0.35]], 0.225, 0.006), BORE_DARK, { rot: ACROSS });
    for (const z of [0.48, 0.64]) {
      b.cyl(0.034, 0.034, 0.3, 10, PISTON_STEEL, { at: [0, -0.33, z], rot: [0, 0, Math.PI / 2] });
      for (const x of [-0.152, 0.152]) b.cyl(0.046, 0.046, 0.022, 10, CHASSIS_IRON, { at: [x, -0.33, z], rot: [0, 0, Math.PI / 2] });
    }
    b.solid(sideProfile([[0.47, -0.225], [0.66, -0.225], [0.65, -0.25], [0.48, -0.25]], 0.274, 0.004), WAR_STRIPE_MAIN, { rot: ACROSS });

    // Front bearing: a stepped steel collar the barrel cluster turns in.
    b.cyl(0.196, 0.215, 0.1, 16, CHASSIS_MID, { at: [0, 0, GUN.receiverZ1 + 0.045], rot: ALONG_Z });
    b.cyl(0.18, 0.196, 0.05, 16, CHASSIS_IRON, { at: [0, 0, GUN.bearingZ1 - 0.03], rot: ALONG_Z });
    this.vulcanMount.add(materials.group(b, this.gearMat));

    // ---- The barrel cluster: three heavy barrels in a triangle. Spins about the bore, slides back on recoil -------
    const m = new ModelBuilder();
    const barrelLen = GUN.barrelZ1 - GUN.barrelZ0;
    const barrelMid = (GUN.barrelZ0 + GUN.barrelZ1) / 2;
    m.cyl(0.022, 0.024, barrelLen - 0.1, 8, CHASSIS_IRON, { at: [0, 0, barrelMid - 0.05], rot: ALONG_Z });
    for (let i = 0; i < GUN.barrels; i++) {
      const a = barrelAngle(i);
      const x = Math.cos(a) * GUN.clusterR, y = Math.sin(a) * GUN.clusterR;
      // Chamber sleeve, brass band, the long barrel, a reinforce band, and a flash hider with a dark bore.
      m.cyl(0.076, 0.078, 0.2, 12, CHASSIS_DARK, { at: [x, y, GUN.barrelZ0 + 0.11], rot: ALONG_Z });
      m.cyl(0.0795, 0.0795, 0.024, 12, SHELL_BRASS, { at: [x, y, GUN.barrelZ0 + 0.22], rot: ALONG_Z });
      m.cyl(GUN.barrelR - 0.004, GUN.barrelR, barrelLen, 12, CHASSIS_MID, { at: [x, y, barrelMid], rot: ALONG_Z });
      m.cyl(GUN.barrelR + 0.004, GUN.barrelR + 0.004, 0.05, 12, PISTON_STEEL, { at: [x, y, GUN.barrelZ0 + 0.52], rot: ALONG_Z });
      m.cyl(0.076, 0.072, 0.1, 12, CHASSIS_IRON, { at: [x, y, GUN.barrelZ1 - 0.035], rot: ALONG_Z });
      m.cyl(0.077, 0.077, 0.016, 12, PISTON_STEEL, { at: [x, y, GUN.barrelZ1 + 0.012], rot: ALONG_Z });
      m.cyl(0.04, 0.04, 0.03, 10, BORE_DARK, { at: [x, y, GUN.barrelZ1 + 0.014], rot: ALONG_Z });
    }
    // Rotor drive plate seated in the bearing mouth.
    m.solid(ringPlate(0.17, 0.024, 0.04), CHASSIS_DARK, { at: [0, 0, GUN.bearingZ1 + 0.01] });
    // Three barrel clamps: a thick lobed plate with a bright keeper ring on its front face.
    for (const z of [1.34, 1.68, 1.98]) {
      m.solid(barrelClamp(0.06, 0.092, GUN.barrelR + 0.001, true), CHASSIS_OBSIDIAN, { at: [0, 0, z] });
      m.solid(barrelClamp(0.016, 0.098, GUN.barrelR + 0.0005, false), z > 1.9 ? WAR_STRIPE_MAIN : CHASSIS_MID, { at: [0, 0, z + 0.036] });
    }

    const barrels = materials.group(m, this.gearMat);
    this.vulcanMount.add(barrels);

    // The muzzle is just ahead of the three flash hiders, on the bore.
    this.vulcanMuzzleAnchor.position.set(0, 0, GUN.muzzleZ);
    this.vulcanMount.add(this.vulcanMuzzleAnchor);
    this.beltGunAnchor.position.set(GUN.feed[0], GUN.feed[1], GUN.feed[2]);
    this.vulcanMount.add(this.beltGunAnchor);

    return { barrels };
  }

  /**
   * The four-talon power claw. A hub round the gauntlet's baked socket; on it four talons in an X, each of two joints:
   * an armoured knuckle hinged on the hub and a hooked blade hinged on the knuckle. -Y runs out of the fist.
   */
  private buildLeftSiegeClaw(materials: ModelMaterials): void {
    const hubB = new ModelBuilder();
    hubB.cyl(0.19, 0.205, 0.08, 12, CHASSIS_DARK, { at: [0, 0.0, 0] });
    hubB.cyl(0.211, 0.211, 0.02, 12, WAR_STRIPE_MAIN, { at: [0, 0.012, 0] });
    hubB.cyl(0.16, 0.178, 0.04, 12, CHASSIS_IRON, { at: [0, -0.056, 0] });
    hubB.cyl(0.085, 0.1, 0.03, 10, PISTON_STEEL, { at: [0, -0.088, 0] });
    hubB.glow(new THREE.CylinderGeometry(0.06, 0.06, 0.008, 10), EYE_CORE, 2.2, { at: [0, -0.105, 0] });
    this.clawMount.add(materials.group(hubB, this.gearMat));

    // Drawn from the side: `z` out from the hub's axis, `y` down the talon's length. Rotating a joint about X closes
    // its tip toward the axis.
    const knuckle: [number, number][] = [
      [-0.05, 0.055], [0.075, 0.055], [0.118, -0.03], [0.124, -0.16], [0.1, -0.245], [0.03, -0.245], [0.012, -0.12], [-0.05, -0.02],
    ];
    const guard: [number, number][] = [[0.07, 0.03], [0.135, -0.03], [0.142, -0.15], [0.112, -0.2], [0.09, -0.05]];
    // The blade's origin is its hinge. A long sickle: thick spine outside, hollow-ground inside, hooked at the tip.
    const bladeProfile: [number, number][] = [
      [-0.04, 0.03], [0.045, 0.03], [0.062, -0.06], [0.05, -0.2], [0.004, -0.32], [-0.085, -0.41], [-0.19, -0.45],
      [-0.115, -0.38], [-0.062, -0.29], [-0.034, -0.18], [-0.03, -0.07],
    ];
    const HINGE2: readonly [number, number, number] = [0, -0.22, 0.062];
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + (i * TAU) / 4;
      const fingerPivot = new THREE.Group();
      fingerPivot.position.set(Math.cos(a) * 0.165, -0.04, Math.sin(a) * 0.165);
      fingerPivot.rotation.y = -a + Math.PI / 2;

      const fB = new ModelBuilder();
      fB.solid(sideProfile(knuckle, 0.092, 0.016), CHASSIS_MID, { rot: ACROSS });
      fB.solid(sideProfile(guard, 0.06, 0.01), CHASSIS_OBSIDIAN, { rot: ACROSS });
      fB.solid(sideProfile([[0.118, -0.05], [0.148, -0.062], [0.146, -0.13], [0.118, -0.14]], 0.03, 0.006), WAR_STRIPE_MAIN, { rot: ACROSS });
      fB.cyl(0.034, 0.034, 0.12, 10, PISTON_STEEL, { rot: [0, 0, Math.PI / 2] });
      fB.cyl(0.03, 0.03, 0.112, 10, PISTON_STEEL, { at: HINGE2, rot: [0, 0, Math.PI / 2] });
      fingerPivot.add(materials.group(fB, this.gearMat));

      const tipPivot = new THREE.Group();
      tipPivot.position.set(HINGE2[0], HINGE2[1], HINGE2[2]);
      const tB = new ModelBuilder();
      tB.solid(sideProfile(bladeProfile, 0.05, 0.018), CLAW_TIP_STEEL, { rot: ACROSS });
      tB.solid(sideProfile([[-0.03, 0.02], [0.05, 0.02], [0.066, -0.06], [0.056, -0.15], [0.02, -0.15], [-0.02, -0.06]], 0.066, 0.012), CHASSIS_DARK, { rot: ACROSS });
      tipPivot.add(materials.group(tB, this.gearMat));
      fingerPivot.add(tipPivot);

      this.clawMount.add(fingerPivot);
      this.clawFingers.push(fingerPivot);
      this.clawTips.push(tipPivot);
    }
    this.applyClawGrip(0);

    // World anchor inside the four talons, where a grabbed soldier is clutched
    this.clawGripAnchor.position.set(0, -0.36, 0);
    this.clawMount.add(this.clawGripAnchor);

    // Emitter just ahead of the hub's lens, cradled by the talons, for crimson Lance energy balls
    this.leftPalmAnchor.position.set(0, -0.24, 0);
    this.clawMount.add(this.leftPalmAnchor);
  }

  /** Talons splayed open at 0, hooked shut round whatever they hold at 1: both joints of every talon close together. */
  private applyClawGrip(grip: number): void {
    const g = clamp(grip, 0, 1);
    for (let i = 0; i < this.clawFingers.length; i++) {
      this.clawFingers[i]!.rotation.x = -0.34 + g * 0.5;
      this.clawTips[i]!.rotation.x = -0.1 + g * 0.46;
    }
  }

  /**
   * Light laid over the baked furnace glow: a sheet behind the chest grille's slats, one behind the pack vent's, and a
   * sleeve round each stack's caged core. Additive and black at rest; `exhaustBoost` brings it up.
   */
  private buildFurnaceFlare(): void {
    const add = (geo: THREE.BufferGeometry, at: readonly [number, number, number]): THREE.Mesh => {
      const mesh = new THREE.Mesh(geo, this.furnaceMat);
      mesh.position.set(at[0], at[1], at[2]);
      mesh.frustumCulled = false;
      this.furnaceGroup.add(mesh);
      return mesh;
    };
    add(new THREE.PlaneGeometry(CHEST_FURNACE.w * 2, CHEST_FURNACE.h * 2), CHEST_FURNACE.at);
    add(new THREE.PlaneGeometry(BACK_FURNACE.w * 2, BACK_FURNACE.h * 2), BACK_FURNACE.at);
    for (const side of [-1, 1] as const) {
      const foot = new THREE.Vector3(...onChest(side * STACK.foot[0], STACK.foot[1], STACK.foot[2]));
      const lip = new THREE.Vector3(...onChest(side * STACK.lip[0], STACK.lip[1], STACK.lip[2]));
      const len = foot.distanceTo(lip);
      const mid = foot.clone().lerp(lip, (STACK.glow[0] + STACK.glow[1]) / 2);
      const sleeve = add(new THREE.CylinderGeometry(STACK.r, STACK.r, len * (STACK.glow[1] - STACK.glow[0]), 10, 1, true), [mid.x, mid.y, mid.z]);
      sleeve.quaternion.setFromUnitVectors(_v0.set(0, 1, 0), _v1.subVectors(lip, foot).normalize());
    }
    this.furnaceGroup.visible = false;
  }

  /**
   * Raycasts against TIAMAT's live orange-glowing weakspots (front chest furnace grille, rear backpack furnace vent,
   * and twin angled glowing exhaust stacks) in chest-bone space so hits track his animations accurately.
   * Returns hit distance (`>= 0`) and writes world `outPoint` / `outNormal`, or `-1` on a miss.
   */
  raycastGlowWeakspot(
    origin: THREE.Vector3,
    dir: THREE.Vector3,
    maxDist: number,
    outPoint: THREE.Vector3,
    outNormal: THREE.Vector3,
  ): number {
    this.furnaceGroup.updateWorldMatrix(true, false);
    _glowInv.copy(this.furnaceGroup.matrixWorld).invert();
    _glowLocalO.copy(origin).applyMatrix4(_glowInv);
    _glowLocalD.copy(dir).transformDirection(_glowInv);

    let bestT = maxDist;
    let hit = false;

    // 1. Front chest furnace grille (only hittable from front/flank hemisphere so back shots don't pass through)
    if (_glowLocalD.z < 0.25) {
      const t = raycastLocalAabb(
        _glowLocalO, _glowLocalD,
        CHEST_FURNACE_BOX.cx, CHEST_FURNACE_BOX.cy, CHEST_FURNACE_BOX.cz,
        CHEST_FURNACE_BOX.hx, CHEST_FURNACE_BOX.hy, CHEST_FURNACE_BOX.hz,
        bestT, _glowHitNorm,
      );
      if (t >= 0.05 && t < bestT) {
        bestT = t;
        hit = true;
        _glowLocalNorm.copy(_glowHitNorm);
      }
    }

    // 2. Rear backpack furnace vent (only hittable from rear/flank hemisphere)
    if (_glowLocalD.z > -0.25) {
      const t = raycastLocalAabb(
        _glowLocalO, _glowLocalD,
        BACK_FURNACE_BOX.cx, BACK_FURNACE_BOX.cy, BACK_FURNACE_BOX.cz,
        BACK_FURNACE_BOX.hx, BACK_FURNACE_BOX.hy, BACK_FURNACE_BOX.hz,
        bestT, _glowHitNorm,
      );
      if (t >= 0.05 && t < bestT) {
        bestT = t;
        hit = true;
        _glowLocalNorm.copy(_glowHitNorm);
      }
    }

    // 3. Twin angled glowing exhaust stacks above the shoulders (hittable from any angle)
    for (let i = 0; i < STACK_GLOW_SPHERES.length; i++) {
      const s = STACK_GLOW_SPHERES[i]!;
      const ox = _glowLocalO.x - s.x;
      const oy = _glowLocalO.y - s.y;
      const oz = _glowLocalO.z - s.z;
      const b = ox * _glowLocalD.x + oy * _glowLocalD.y + oz * _glowLocalD.z;
      const c = ox * ox + oy * oy + oz * oz - s.r * s.r;
      const disc = b * b - c;
      if (disc < 0) continue;
      let t = -b - Math.sqrt(disc);
      if (t < 0.05) t = -b + Math.sqrt(disc);
      if (t >= 0.05 && t < bestT) {
        bestT = t;
        hit = true;
        _glowLocalNorm.set(
          _glowLocalO.x + _glowLocalD.x * t - s.x,
          _glowLocalO.y + _glowLocalD.y * t - s.y,
          _glowLocalO.z + _glowLocalD.z * t - s.z,
        ).normalize();
      }
    }

    if (!hit) return -1;
    _glowLocalPt.copy(_glowLocalO).addScaledVector(_glowLocalD, bestT);
    outPoint.copy(_glowLocalPt).applyMatrix4(this.furnaceGroup.matrixWorld);
    outNormal.copy(_glowLocalNorm).transformDirection(this.furnaceGroup.matrixWorld).normalize();
    return origin.distanceTo(outPoint);
  }

  /** World center of one of TIAMAT's four glowing orange weakspots (0=chest furnace, 1=back vent, 2=right stack, 3=left stack). */
  glowWeakspotWorldCenter(index: 0 | 1 | 2 | 3, out: THREE.Vector3): THREE.Vector3 {
    this.furnaceGroup.updateWorldMatrix(true, false);
    const local = index === 0
      ? CHEST_FURNACE.at
      : index === 1
        ? BACK_FURNACE.at
        : STACK_GLOW_CENTERS[index - 2]!;
    return out.set(local[0], local[1], local[2]).applyMatrix4(this.furnaceGroup.matrixWorld);
  }

  /**
   * Kicks the 105 mm howitzer's barrel back along its bore on fire. The barrel is a child of the gun, so it runs back
   * down whichever way the gun points: toward his back when deployed, toward the ground in the upright mortar position.
   */
  kickHowitzer(amount = 1): void {
    this.howitzerRecoil = Math.min(1.2, this.howitzerRecoil + amount);
  }

  /** The same as `kickHowitzer`. */
  kickHowitzerRecoil(amount = 1): void {
    this.kickHowitzer(amount);
  }

  /** 0 = howitzer stowed upright on his back, 1 = level over the left shoulder; in between while it swings. */
  get howitzerDeployed(): number {
    return this.howitzerDeployCurr;
  }

  private reportFootstep(): void {
    this.footstepNow = true;
    this.footstepSide = this.footstepSide > 0 ? -1 : 1;
    this.sinceStep = 0;
  }

  /** Brief recoil pulse on the right-arm 30 mm cannon: the barrel cluster slides back in its bearing. */
  kickVulcan(amount = 0.12): void {
    this.vulcanRecoil = Math.min(0.05, this.vulcanRecoil + amount * 0.09);
    this.gunKick = Math.min(1, this.gunKick + amount * 5.5);
  }

  /** A palm orb has just left: the claw arm takes the kick. */
  kickPalm(amount = 1): void {
    this.palmKick = Math.min(1, this.palmKick + amount);
  }

  /**
   * How far the cannon's bore is off the line from its muzzle to `target`, in radians, as he stands right now. The
   * controller holds fire while this is more than a few degrees: rounds leave along the bore, wherever it points.
   */
  vulcanAimError(target: THREE.Vector3): number {
    this.vulcanBore(_aimDir);
    this.vulcanMuzzle(_v0);
    _v1.subVectors(target, _v0);
    if (_v1.lengthSq() < 1e-6) return 0;
    return _aimDir.angleTo(_v1.normalize());
  }

  /** World direction a palm orb leaves in: out of the claw's hub, along the forearm. */
  palmAxis(out: THREE.Vector3): THREE.Vector3 {
    this.clawMount.getWorldPosition(_v0);
    this.leftPalmAnchor.getWorldPosition(_v1);
    return out.subVectors(_v1, _v0).normalize();
  }

  /**
   * Where the claw's grip will be at the moment of a throw along the level direction (`dirX`, `dirZ`), so the throw can
   * be planned from where the body will really leave.
   */
  throwReleasePoint(out: THREE.Vector3, dirX: number, dirZ: number): THREE.Vector3 {
    const len = Math.hypot(dirX, dirZ) || 1;
    const fx = dirX / len, fz = dirZ / len;
    // Squared up to the throw, as he will be by then: forward (fx, fz), his left (fz, -fx).
    const along = THROW_RELEASE.x, side = CLAW_PIVOT.x + THROW_RELEASE.z;
    out.copy(this.root.position);
    out.x += fx * along + fz * side;
    out.z += fz * along - fx * side;
    out.y += CLAW_PIVOT.y + THROW_RELEASE.y;
    return out;
  }

  /** World-space origin of TIAMAT's left ocular red-beam emitter. */
  leftEyeWorld(out: THREE.Vector3): THREE.Vector3 {
    return this.eyeAnchorL.getWorldPosition(out);
  }

  /** World-space origin of TIAMAT's right ocular red-beam emitter. */
  rightEyeWorld(out: THREE.Vector3): THREE.Vector3 {
    return this.eyeAnchorR.getWorldPosition(out);
  }

  /** World-space muzzle of the 105 mm howitzer, wherever it is folded to. */
  howitzerMuzzle(out: THREE.Vector3): THREE.Vector3 {
    return this.howitzerMuzzleAnchor.getWorldPosition(out);
  }

  /** World-space bore direction of the 105 mm howitzer: skyward while stowed, forward once deployed. */
  howitzerBore(out: THREE.Vector3): THREE.Vector3 {
    this.howitzerYawPivot.getWorldPosition(_v0);
    this.howitzerMuzzleAnchor.getWorldPosition(_v1);
    return out.subVectors(_v1, _v0).normalize();
  }

  /** World-space muzzle of the right-arm 30 mm rotary vulcan. */
  vulcanMuzzle(out: THREE.Vector3): THREE.Vector3 {
    return this.vulcanMuzzleAnchor.getWorldPosition(out);
  }

  /** World-space bore direction (+Z) of the right-arm 30 mm rotary vulcan. */
  vulcanBore(out: THREE.Vector3): THREE.Vector3 {
    this.vulcanMount.getWorldPosition(_v0);
    this.vulcanMuzzleAnchor.getWorldPosition(_v1);
    return out.subVectors(_v1, _v0).normalize();
  }

  /** World-space grip center inside TIAMAT's left siege claw (holds grabbed humanoids). */
  clawGripWorld(out: THREE.Vector3): THREE.Vector3 {
    return this.clawGripAnchor.getWorldPosition(out);
  }

  /** World-space emitter center of TIAMAT's non-minigun left palm (fires crimson Lance energy balls). */
  leftPalmWorld(out: THREE.Vector3): THREE.Vector3 {
    return this.leftPalmAnchor.getWorldPosition(out);
  }

  /** World-space center of TIAMAT's telescoping Roman tower shield outer face (for deflect sparks & audio). */
  shieldFaceWorld(out: THREE.Vector3): THREE.Vector3 {
    return this.shieldRig.faceAnchor.getWorldPosition(out);
  }

  /**
   * Computes realistic overhead grip position & orientation for a lifted car, truck, tank, or wreck.
   * During `car_pickup`, smoothly raises the hull from ground contact up to his raised hands;
   * during `car_hold` and `car_throw_release`, locks the chassis squarely between his left siege claw
   * and right forearm cradle overhead so the grip reads cleanly from every angle.
   */
  carCarryPose(
    outPos: THREE.Vector3,
    outQuat: THREE.Quaternion,
    halfHeight: number,
    action: TiamatClawAction,
    phase: number,
  ): void {
    const yaw = this.root.rotation.y;
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    this.clawGripAnchor.getWorldPosition(_v0);
    // Approximate right-hand cradle point mirrored across TIAMAT's sagittal plane from the left claw
    this.vulcanMount.getWorldPosition(_v1);
    const p = clamp(phase, 0, 1);

    if (action === 'car_pickup') {
      // Smooth heave from low front grab (ground level) up onto his raised hands overhead
      const lift = smooth01((p - 0.18) / 0.82);
      const lowX = this.root.position.x + sinY * 2.45;
      const lowZ = this.root.position.z + cosY * 2.45;
      const lowY = this.root.position.y + 0.08;
      const hiX = this.root.position.x + sinY * 0.36;
      const hiZ = this.root.position.z + cosY * 0.36;
      const hiY = this.root.position.y + 3.42;
      outPos.set(
        lowX + (hiX - lowX) * lift,
        lowY + (hiY - lowY) * lift,
        lowZ + (hiZ - lowZ) * lift,
      );
      _euler.set(0.04 * (1 - lift), yaw + Math.PI * 0.5, 0.06 * Math.sin(lift * Math.PI), 'YXZ');
      outQuat.setFromEuler(_euler);
      return;
    }

    if (action === 'car_throw_release') {
      // Coil back overhead (p < 0.24) then whip forward into the launch release
      const coil = p < 0.24 ? smooth01(p / 0.24) : 1 - smooth01((p - 0.24) / 0.35);
      const forward = p < 0.24 ? 0.26 - 0.45 * coil : 0.26 + 1.45 * smooth01((p - 0.24) / 0.22);
      const yLift = 3.46 + 0.28 * coil - 0.22 * Math.max(0, p - 0.24);
      outPos.set(
        this.root.position.x + sinY * forward,
        this.root.position.y + yLift,
        this.root.position.z + cosY * forward,
      );
      _euler.set(-0.22 * coil + 0.24 * Math.max(0, p - 0.24), yaw + Math.PI * 0.5, 0, 'YXZ');
      outQuat.setFromEuler(_euler);
      return;
    }

    // Default `car_hold`: solidly cradled overhead directly on BOTH left siege claw and right arm (zero floating gap!)
    const midX = (_v0.x + _v1.x) * 0.5;
    const midZ = (_v0.z + _v1.z) * 0.5;
    const contactY = Math.min(_v0.y, _v1.y);
    const carryY = clamp(contactY - 0.08, this.root.position.y + 3.30, this.root.position.y + 3.56);
    outPos.set(
      midX * 0.55 + (this.root.position.x + sinY * 0.32) * 0.45,
      carryY,
      midZ * 0.55 + (this.root.position.z + cosY * 0.32) * 0.45,
    );
    void halfHeight;
    _euler.set(0.0, yaw + Math.PI * 0.5, 0.03 * Math.sin(this.animTime * 4.5), 'YXZ');
    outQuat.setFromEuler(_euler);
  }

  /** Advances TIAMAT's skinned Juggernaut locomotion, combat bone overrides, weapon recoil, palm plasma orb, and eye flare. */
  update(dt: number, input: TiamatPoseInput): void {
    this.footstepNow = false;
    this.animTime += dt;
    const speed = Math.max(0, input.speed);
    const moving = speed > 0.25;
    const grounded = input.grounded !== false;

    // Synthetic footstep cadence only for headless/fallback proxy; when `this.char` is mounted,
    // `HumanoidAnimator.onFootstep` fires `this.footstepNow = true` on real physical foot plants!
    if (!this.char && moving && grounded) {
      const freq = 1.65 + clamp(speed / 10.5, 0, 1) * 1.15;
      this.stridePhase += dt * freq * Math.PI * 2;
      const half = Math.floor(this.stridePhase / Math.PI);
      if (half !== this.lastStepHalf) {
        this.lastStepHalf = half;
        this.footstepNow = true;
        this.footstepSide = half % 2 === 0 ? 1 : -1;
        this.sinceStep = 0;
      }
    }

    // The aim layer's own clocks: which aimed attack is on, how far each is faded in, and where each arm is tracking.
    this.stepAimState(dt, input);

    // 1. Advance real baked `Character` + `HumanoidAnimator` when loaded
    if (this.char) {
      if (input.clawAction !== this.lastAction && !this.isContinuousPhasePair(this.lastAction, input.clawAction)) {
        this.captureBlendPose();
        this.actionBlendTime = blendTimeFor(input.clawAction, this.lastAction);
        this.actionBlendLeft = this.actionBlendTime;
      }

      // His heading, for the animator's feet. A jump (a deploy somewhere new) starts the feet afresh.
      const yawNow = this.root.rotation.y;
      if (Math.abs(wrapPi(yawNow - this.lastYaw)) > 1.2) {
        this.gaitFrame.rotation.y = yawNow;
        (this.char.anim as unknown as { resetFeet?: () => void }).resetFeet?.();
      }
      this.gaitFrame.rotation.y = yawNow;
      this.lastYaw = yawNow;

      // The head turns to a new target in a fifth of a second, not in one frame.
      const look = dt > 0 ? 1 - Math.exp(-11 * dt) : 1;
      this.lookYaw += (clamp(input.headYaw, -0.95, 0.95) - this.lookYaw) * look;
      this.lookPitch += (clamp(input.headPitch, -0.55, 0.55) - this.lookPitch) * look;

      _loco.speed = speed;
      _loco.moveX = 0;
      _loco.moveZ = moving ? 1 : 0;
      _loco.aimYaw = this.lookYaw;
      _loco.aimPitch = this.lookPitch;
      _loco.grounded = grounded;

      // Never trigger generic HumanoidAnimator clips (`attackHeavy` overhead slam, `roar`, `throw`) —
      // our bespoke bone overrides drive every TIAMAT combat animation cleanly without mid-move cancelling!
      this.char.anim.setLocomotion(_loco);
      this.char.anim.update(dt, 0);
      // The animator has just leant him into his turn as it would a man. Keep the bank of the hips, square the trunk on
      // them (`TURN_LEAN`). Only on a frame it posed: with no time passed the bones still hold last frame's trim.
      const turnLean = (this.char.anim as unknown as { leanSide?: number }).leanSide;
      if (dt > 0 && turnLean) trimTurnLean(turnLean, this.char.bones[H.spine]!.quaternion, this.char.bones[H.chest]!.quaternion);

      // Footstep watchdog. The animator reports each plant; if a stride ever passes with none (a foot held by a pose, a
      // re-homed gait), one is reported here, so a walking or running TIAMAT is never silent.
      if (speed > 0.35 && grounded) {
        this.sinceStep += dt;
        const stride = clamp(2.0 / Math.max(speed, 1.2), 0.3, 1.1);
        if (!this.footstepNow && this.sinceStep > stride * 1.6) this.reportFootstep();
      } else {
        this.sinceStep = 0;
      }

      // Layer 2: one pose per action over the walk, cross-faded from whatever he was doing.
      this.legsPosed = false;
      this.applyCombatBoneOverrides(dt, input);
      this.applyActionCrossfade(dt);
      this.rememberActionPose();
      if (this.legsPosed && grounded) this.plantFeet();

      // Layers 3 and 4: trunk and arms onto the aim point, with recoil and flinch under the forearm's last solve.
      this.applyAimLayer(dt, input);

      // Layer 5: explicit head & eye tracking toward current attack target or talking player (`radio.talkLookPoint()`).
      const headB = this.char.bones[H.head];
      if (
        headB &&
        input.clawAction !== 'taunt_chestbeat' &&
        input.clawAction !== 'taunt_flex' &&
        input.clawAction !== 'idle_clean'
      ) {
        const hipsB0 = this.char.bones[H.hips];
        const spineB0 = this.char.bones[H.spine];
        const chestB0 = this.char.bones[H.chest];
        let bodyTwist = 0;
        let bodyPitch = 0;
        if (hipsB0 && spineB0 && chestB0) {
          _qOverride.copy(hipsB0.quaternion).multiply(spineB0.quaternion).multiply(chestB0.quaternion);
          _v0.set(0, 0, 1).applyQuaternion(_qOverride);
          bodyTwist = Math.atan2(_v0.x, _v0.z);
          bodyPitch = Math.atan2(_v0.y, Math.hypot(_v0.x, _v0.z));
        }
        const localYaw = clamp(this.lookYaw - bodyTwist, -0.88, 0.88);
        const localPitch = clamp(-this.lookPitch + bodyPitch, -0.52, 0.52);
        const headWeight = input.eyeRage > 0.15 ? 0.96 : (input.talkLook ? 0.92 : 0.82);
        _qOverride.setFromEuler(_euler.set(localPitch, localYaw, 0, 'YXZ'));
        headB.quaternion.slerp(_qOverride, headWeight);
      }

      if (input.hitFlash > 0.05) {
        (this.char as unknown as { hitFlash?: (n: number) => void }).hitFlash?.(input.hitFlash * 0.45);
      }
    } else {
      const look = dt > 0 ? 1 - Math.exp(-11 * dt) : 1;
      this.lookYaw += (clamp(input.headYaw, -0.95, 0.95) - this.lookYaw) * look;
      this.lookPitch += (clamp(input.headPitch, -0.55, 0.55) - this.lookPitch) * look;
      this.fallbackHead.rotation.set(clamp(-this.lookPitch, -0.52, 0.52), clamp(this.lookYaw, -0.88, 0.88), 0, 'YXZ');
      this.poseFallback(input);
    }
    this.lastAction = input.clawAction;

    // 2. The folding howitzer: ease the fold toward what is asked, track the aim, run the barrel back out after recoil
    // It stays on his back through any move that takes the left arm up past the shoulder, whatever is asked: the arm
    // would go through a gun lying over that shoulder.
    const wantDeploy = HOWITZER_STOWED_FOR.has(input.clawAction) ? 0 : clamp(input.howitzerDeploy ?? 0, 0, 1);
    const foldStep = dt * 1.7;
    this.howitzerDeployCurr += clamp(wantDeploy - this.howitzerDeployCurr, -foldStep, foldStep);
    const trackRate = 1 - Math.exp(-8.5 * dt);
    this.howitzerYawCurr += (clamp(input.howitzerYaw, HOW.yawIn, HOW.yawOut) - this.howitzerYawCurr) * trackRate;
    this.howitzerPitchCurr += (clamp(input.howitzerPitch, HOW.pitchDown, HOW.pitchUp) - this.howitzerPitchCurr) * trackRate;
    // How far the chest is pitched and turned off his heading right now (hips, spine and chest in turn).
    let lean = 0, twist = 0;
    const trunk = this.char?.bones;
    const hipsB = trunk?.[H.hips], spineB = trunk?.[H.spine], chestB = trunk?.[H.chest];
    if (hipsB && spineB && chestB) {
      _qOverride.copy(hipsB.quaternion).multiply(spineB.quaternion).multiply(chestB.quaternion);
      _v0.set(0, 0, 1).applyQuaternion(_qOverride);
      lean = Math.atan2(-_v0.y, Math.hypot(_v0.x, _v0.z));
      twist = Math.atan2(_v0.x, _v0.z);
    }
    this.applyHowitzerFold(this.howitzerDeployCurr, this.howitzerYawCurr, this.howitzerPitchCurr, lean, twist);

    if (this.howitzerRecoil > 0) {
      this.howitzerRecoil = Math.max(0, this.howitzerRecoil - dt * 2.8);
    }
    if (this.howitzerMoving.slide && this.howitzerMoving.slideRest) {
      this.howitzerMoving.slide.position.copy(this.howitzerMoving.slideRest);
      this.howitzerMoving.slide.position.z -= Math.min(1, this.howitzerRecoil) * HOW.recoil;
    }

    // 3. Right-arm 30 mm rotary cannon: barrel spin about the bore, and the cluster running back out after recoil
    if (this.vulcanRecoil > 0) this.vulcanRecoil = Math.max(0, this.vulcanRecoil - dt * 0.45);
    if (input.vulcanSpinRate > 0.01) this.vulcanAngle += dt * (4 + input.vulcanSpinRate * 36);
    if (this.vulcanMoving.barrels) {
      this.vulcanMoving.barrels.position.z = -this.vulcanRecoil;
      this.vulcanMoving.barrels.rotation.z = this.vulcanAngle;
    }

    // 4. Articulated four-talon power claw: splayed open at rest, hooked shut round whatever it holds
    this.applyClawGrip(input.clawGrip);

    // 4b. Caught rocket held in his siege claw (with live flickering thruster plume)
    const holdingRocket = input.heldRocket === true;
    this.heldRocketGroup.visible = holdingRocket;
    if (holdingRocket) {
      const pFlicker = 0.8 + 0.25 * Math.sin(this.animTime * 48);
      this.heldRocketPlume.scale.set(1, 1, pFlicker);
      this.heldRocketPlumeMat.opacity = 0.72 + 0.22 * Math.sin(this.animTime * 37);
    }

    // 5. Eye-beam & rage flare glow inside both ocular sockets (hotter, brighter crimson during low-HP rage!)
    const rageLevel = clamp(input.rageLevel ?? 0, 0, 1);
    const ragePulse = rageLevel > 0.01 ? 0.90 + 0.10 * Math.sin(this.animTime * 19) : 1;
    const baseEye = input.talkLook ? 0.24 : 0.16;
    const effectiveEye = clamp(Math.max(input.eyeRage, rageLevel * 0.90 * ragePulse, baseEye), 0, 1);
    // Keep rage eyes crisp inside the ocular sockets; reserve large bloom spheres for active eye-beam charge!
    const flareScale = 0.24 + input.eyeRage * 2.15 + rageLevel * 0.10 * ragePulse + (input.talkLook ? 0.04 : 0);
    this.eyeFlareL.scale.setScalar(flareScale);
    this.eyeFlareR.scale.setScalar(flareScale);
    this.eyeFlareMat.color.setRGB(
      1.35 + rageLevel * 1.45 + input.eyeRage * 1.05,
      0.04 + input.eyeRage * 0.14,
      0.01,
    );
    this.eyeFlareMat.opacity = effectiveEye > 0.02 ? clamp(effectiveEye * 0.94, 0, 0.98) : 0;
    this.eyeFlareL.visible = effectiveEye > 0.02;
    this.eyeFlareR.visible = effectiveEye > 0.02;

    // 6. Left-palm crimson Lance plasma charge orb (grows during palm_charge, flashes during palm_shot)
    const charge = clamp(input.palmChargeLevel ?? 0, 0, 1);
    const quickShot = clamp(input.palmShotPhase ?? 0, 0, 1);
    const quickFlash = quickShot > 0.01 && quickShot < 0.45 ? Math.sin((quickShot / 0.45) * Math.PI) * 0.55 : 0;
    const orbPower = Math.max(charge, quickFlash);
    if (orbPower > 0.02) {
      const pulse = 1 + Math.sin(this.animTime * (16 + charge * 26)) * (0.06 + charge * 0.1);
      const coreR = charge > 0.02 ? (0.14 + charge * 0.64) * pulse : 0.24 * quickFlash;
      this.palmOrbMat.uniforms.uTime!.value = this.animTime * 2.4;
      this.palmOrbMat.uniforms.uPower!.value = 0.45 + orbPower * 0.95;
      this.palmChargeOrb.visible = true;
      this.palmChargeOrb.scale.setScalar(coreR);
      this.palmChargeOrb.rotation.set(this.animTime * 3.2, this.animTime * 4.5, 0);
      this.palmChargeHalo.visible = charge > 0.15;
      this.palmChargeHalo.scale.setScalar(coreR * 1.48);
      this.palmChargeHalo.rotation.set(-this.animTime * 2.1, this.animTime * 2.8, 0);
    } else {
      this.palmChargeOrb.visible = false;
      this.palmChargeHalo.visible = false;
    }

    // 7. Furnace & weak-spot flare: black at rest, raised by `exhaustBoost`, and blazing molten hot in Rage!
    const boost = clamp(Math.max(input.exhaustBoost ?? 0, rageLevel * 0.92), 0, 1);
    this.furnaceLevel += (boost - this.furnaceLevel) * (1 - Math.exp(-(boost > this.furnaceLevel ? 14 : 5) * dt));
    if (this.furnaceLevel > 0.01) {
      const flicker = 0.86 + 0.14 * Math.sin(this.animTime * (47 + rageLevel * 22)) * Math.sin(this.animTime * 13.3);
      this.furnaceGroup.visible = true;
      const rCol = 2.6 + rageLevel * 1.45;
      const gCol = 0.95 + rageLevel * 0.55;
      const bCol = 0.22 + rageLevel * 0.18;
      this.furnaceMat.color.setRGB(rCol, gCol, bCol).multiplyScalar(this.furnaceLevel * flicker);
    } else {
      this.furnaceGroup.visible = false;
    }

    // 7b. Telescoping Roman tower shield (scutum) on the left forearm
    const wantShield = clamp(input.shieldDeploy ?? 0, 0, 1);
    const shieldRate = wantShield > this.shieldDeployLevel ? 4.4 : 3.6;
    if (dt > 0) {
      const delta = clamp(wantShield - this.shieldDeployLevel, -shieldRate * dt, shieldRate * dt);
      this.shieldDeployLevel = clamp(this.shieldDeployLevel + delta, 0, 1);
    } else {
      this.shieldDeployLevel = wantShield;
    }

    // Update bone world matrices before computing the hydraulic swivel into upright Roman tower-shield posture!
    this.root.updateMatrixWorld(true);

    const deployEase = smooth01(this.shieldDeployLevel);
    _qShieldStowed.setFromEuler(_euler.set(0, 0.85, 0));
    if (deployEase > 0.001) {
      // Swivel from flush forearm vambrace (deploy = 0) into a dead-upright vertical Roman tower shield
      // squared across his glowing chest furnace & left shoulder (deploy = 1), regardless of forearm bend!
      this.shieldMount.getWorldQuaternion(_qShieldMount);
      const charging = input.clawAction === 'shield_charge_windup' || input.clawAction === 'shield_charge';
      const bashing = input.clawAction === 'shield_bash';
      const bashPunch = bashing
        ? (input.clawPhase < 0.28 ? smooth01(input.clawPhase / 0.28) : 1 - smooth01((input.clawPhase - 0.28) / 0.72) * 0.6)
        : 0;
      const chargePitch = charging ? 0.14 : (bashing ? 0.18 * bashPunch : 0.02);
      const impactPitch = clamp(input.shieldImpact ?? 0, 0, 1) * -0.05;
      _qShieldWorld.setFromEuler(_euler.set(chargePitch + impactPitch, this.root.rotation.y - 0.08, 0, 'YXZ'));
      _qShieldTarget.copy(_qShieldMount).invert().multiply(_qShieldWorld);
      this.shieldRig.root.quaternion.copy(_qShieldStowed).slerp(_qShieldTarget, deployEase);

      // Stand-off position in TIAMAT root space: squarely in front of his left forearm & glowing belly furnace
      // (bottom ramming teeth near shin height, top brow notch just below his glowing red eyes!)
      const crouchDrop = input.clawAction === 'shield_charge_windup' ? 0.28 : (input.clawAction === 'shield_charge' ? 0.16 : 0);
      const forwardPush = 1.24 + (charging ? 0.22 : 0) + bashPunch * 0.56;
      _vShieldLocal.set(0.24, 1.66 - crouchDrop, forwardPush);
      this.root.localToWorld(_vShieldLocal);
      this.shieldMount.worldToLocal(_vShieldLocal);
      this.shieldRig.root.position.set(
        0.10 + (_vShieldLocal.x - 0.10) * deployEase,
        _vShieldLocal.y * deployEase,
        _vShieldLocal.z * deployEase,
      );
    } else {
      this.shieldRig.root.quaternion.copy(_qShieldStowed);
      this.shieldRig.root.position.set(0.10, 0, 0);
    }

    updateTiamatShield(
      this.shieldRig,
      this.shieldDeployLevel,
      clamp(input.shieldHeat ?? 0, 0, 1),
      clamp(input.shieldImpact ?? 0, 0, 1),
      this.animTime,
    );

    this.root.updateMatrixWorld(true);

    // 8. Re-hang the ammo belt between the cannon and the drum, now that every bone is where it will be drawn
    this.updateBelt(dt, input.vulcanSpinRate);
  }

  /**
   * Hangs the belt as a catenary from the cannon's feed rollers to the drum's feed throat, both read in world space after
   * the bones have moved, so it follows the arm through every aim, swing and stride. The drum pays out and takes up
   * slack: the belt is a little longer than the reach between the two ports, never taut and never dragging. Links sit a
   * fixed pitch apart from the gun end, and creep toward the gun while the barrels turn.
   */
  private updateBelt(dt: number, spin: number): void {
    const mesh = this.beltMesh;
    this.beltGunAnchor.getWorldPosition(_beltA);
    this.beltDrumAnchor.getWorldPosition(_beltB);

    // Horizontal run and rise from the gun to the drum. With one port straight over the other, keep the last heading.
    const dx = _beltB.x - _beltA.x, dz = _beltB.z - _beltA.z;
    const rise = _beltB.y - _beltA.y;
    let run = Math.hypot(dx, dz);
    if (run > 0.03) this.beltDir.set(dx / run, 0, dz / run);
    else run = 0.03;
    const dir = this.beltDir;
    const chord = Math.hypot(run, rise);

    const want = clamp(chord * 1.16 + 0.2, BELT_MIN_LEN, BELT_MAX_LEN);
    this.beltLen = this.beltLen > 0 ? this.beltLen + (want - this.beltLen) * (1 - Math.exp(-9 * dt)) : want;
    const len = Math.max(this.beltLen, chord * 1.012 + 0.01);
    this.beltLen = len;

    // Catenary y = a cosh((x - x0) / a): solve sinh(u) / u = sqrt(len^2 - rise^2) / run for u = run / 2a by Newton,
    // from a start to the right of the root so it only ever walks down onto it.
    const k = Math.sqrt(len * len - rise * rise) / run;
    let u = k < 3 ? Math.sqrt(6 * Math.max(k - 1, 1e-6)) : Math.log(2 * k) + Math.log(Math.log(2 * k));
    for (let i = 0; i < 6; i++) {
      const slope = Math.cosh(u) - k;
      if (slope < 1e-6) break;
      u -= (Math.sinh(u) - k * u) / slope;
    }
    const a = run / (2 * Math.max(u, 1e-4));
    const x0 = run / 2 - a * Math.atanh(clamp(rise / len, -0.999, 0.999));
    const sh0 = Math.sinh(-x0 / a);
    const ch0 = Math.sqrt(1 + sh0 * sh0);

    // The loop's middle trails on a spring, so it swings out when he turns and settles after.
    const step = Math.min(dt, 0.05);
    _beltP.addVectors(_beltA, _beltB).multiplyScalar(0.5);
    if (this.beltSway.distanceToSquared(_beltP) > 1.2 * 1.2 || step <= 0) {
      this.beltSway.copy(_beltP);
      this.beltSwayVel.set(0, 0, 0);
    } else {
      this.beltSwayVel.x += ((_beltP.x - this.beltSway.x) * 70 - this.beltSwayVel.x * 10) * step;
      this.beltSwayVel.y += ((_beltP.y - this.beltSway.y) * 70 - this.beltSwayVel.y * 10) * step;
      this.beltSwayVel.z += ((_beltP.z - this.beltSway.z) * 70 - this.beltSwayVel.z * 10) * step;
      this.beltSway.addScaledVector(this.beltSwayVel, step);
    }
    let swayX = this.beltSway.x - _beltP.x, swayY = this.beltSway.y - _beltP.y, swayZ = this.beltSway.z - _beltP.z;
    const swayLen = Math.hypot(swayX, swayY, swayZ);
    if (swayLen > 0.22) {
      const f = 0.22 / swayLen;
      swayX *= f; swayY *= f; swayZ *= f;
    }

    // Cartridges lie across the hanging plane, as a belt hangs. Near each port they turn to lie across that port's slot.
    _beltN.set(-dir.z, 0, dir.x);
    _beltGunX.setFromMatrixColumn(this.vulcanMount.matrixWorld, 0).normalize();
    if (_beltGunX.dot(_beltN) < 0) _beltGunX.negate();
    const drumParent = this.beltDrumAnchor.parent;
    if (drumParent) _beltDrumX.setFromMatrixColumn(drumParent.matrixWorld, 0).normalize();
    else _beltDrumX.copy(_beltN);
    if (_beltDrumX.dot(_beltN) < 0) _beltDrumX.negate();

    if (spin > 0.01) this.beltFeed = (this.beltFeed + dt * spin * 1.5) % BELT_PITCH;
    _beltInv.copy(this.root.matrixWorld).invert();

    for (let i = 0; i < BELT_LINKS; i++) {
      const s = (i + 0.5) * BELT_PITCH - this.beltFeed;
      if (s < 0 || s > len) {
        mesh.setMatrixAt(i, _beltHide);
        continue;
      }
      const q = s / a + sh0;
      const ch = Math.sqrt(1 + q * q);
      const x = x0 + a * Math.asinh(q);
      const y = a * (ch - ch0);
      const bow = Math.sin((s / len) * Math.PI);
      _beltP.set(_beltA.x + dir.x * x + swayX * bow, _beltA.y + y + swayY * bow, _beltA.z + dir.z * x + swayZ * bow);
      _beltT.set(dir.x / ch, q / ch, dir.z / ch);

      const nearGun = 1 - smooth01(s / 0.3);
      const nearDrum = 1 - smooth01((len - s) / 0.3);
      _beltX.copy(_beltN)
        .addScaledVector(_beltGunX, nearGun).addScaledVector(_beltN, -nearGun)
        .addScaledVector(_beltDrumX, nearDrum).addScaledVector(_beltN, -nearDrum);
      _beltX.addScaledVector(_beltT, -_beltX.dot(_beltT));
      if (_beltX.lengthSq() < 1e-4) _beltX.copy(_beltN).addScaledVector(_beltT, -_beltN.dot(_beltT));
      _beltX.normalize();
      _beltY.crossVectors(_beltT, _beltX);

      _beltM.makeBasis(_beltX, _beltY, _beltT).setPosition(_beltP).premultiply(_beltInv);
      mesh.setMatrixAt(i, _beltM);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  /** Current smoothed relative head look yaw (rad). */
  get headLookYaw(): number {
    return this.lookYaw;
  }

  /** Current smoothed relative head look pitch (rad). */
  get headLookPitch(): number {
    return this.lookPitch;
  }

  private isContinuousPhasePair(from: TiamatClawAction, to: TiamatClawAction): boolean {
    return (from === 'windup' && to === 'sweep')
      || (from === 'vulcan_windup' && to === 'vulcan_fire')
      || (from === 'howitzer_aim' && to === 'howitzer_fire')
      || (from === 'howitzer_barrage_windup' && to === 'howitzer_barrage_fire')
      || (from === 'leap_windup' && to === 'leap_air')
      || (from === 'leap_windup' && to === 'jet_swat')
      || (from === 'leap_air' && to === 'jet_swat')
      || (from === 'jet_swat' && to === 'leap_slam')
      || (from === 'leap_air' && to === 'leap_slam')
      || (from === 'palm_charge' && to === 'palm_blast_release')
      || (from === 'grab_hold' && to === 'throw_release')
      || (from === 'jugg_rip_lift' && to === 'jugg_rip_tear')
      || (from === 'shield_charge_windup' && to === 'shield_charge')
      || (from === 'shield_charge' && to === 'shield_bash')
      || (from === 'car_pickup' && to === 'car_hold')
      || (from === 'car_hold' && to === 'car_throw_release')
      || (from === 'rocket_catch' && to === 'rocket_return');
  }

  private captureBlendPose(): void {
    const bones = this.char?.bones;
    if (!bones) return;
    // The pose to fade from is last frame's as it stood under the aim layer (`rememberActionPose`): that layer fades
    // itself, and a pose that already carried its lean and recoil would have them laid on twice.
    for (let i = 0; i < BLEND_BONES.length; i++) {
      const idx = BLEND_BONES[i]!;
      if (!bones[idx]) continue;
      let q = this.prevActionQ.get(idx);
      if (!q) {
        q = new THREE.Quaternion();
        this.prevActionQ.set(idx, q);
      }
      q.copy(this.actionQ[i]!);
    }
    this.blendLegs = this.legsPosed;
  }

  /** Keeps this frame's pose as layers 1 and 2 left it, for the next cross-fade to start from. */
  private rememberActionPose(): void {
    const bones = this.char?.bones;
    if (!bones) return;
    for (let i = 0; i < BLEND_BONES.length; i++) {
      const b = bones[BLEND_BONES[i]!];
      if (b) this.actionQ[i]!.copy(b.quaternion);
    }
  }

  /**
   * Cross-fade between actions: for `actionBlendTime` seconds after an action changes, every remembered bone is eased
   * from the pose he was in. Legs that neither pose touches are left to the animator, so a stride is never held up.
   */
  private applyActionCrossfade(dt: number): void {
    if (this.actionBlendLeft <= 0) return;
    const bones = this.char?.bones;
    if (!bones) return;
    this.actionBlendLeft = Math.max(0, this.actionBlendLeft - dt);
    const keepPrev = smooth01(this.actionBlendLeft / Math.max(0.01, this.actionBlendTime));
    if (keepPrev <= 0.004) return;
    // Legs let go of a stance fast (he may be off at a run the next moment, and held legs drag their feet); legs that
    // neither pose touches are not held at all.
    const legs = this.blendLegs || this.legsPosed;
    const since = this.actionBlendTime - this.actionBlendLeft;
    const keepLegs = legs ? Math.min(keepPrev, smooth01(1 - since / 0.12)) : 0;
    for (const [idx, prevQ] of this.prevActionQ) {
      const keep = idx >= H.thighL ? keepLegs : keepPrev;
      if (keep <= 0.004) continue;
      const b = bones[idx];
      if (b) b.quaternion.slerp(prevQ, keep);
    }
  }

  /**
   * Advances the aim layer's own state: which aimed attack is on, how far each has faded in, and where the cannon and the
   * claw are tracking. Runs for the proxy too, so the muzzle and the palm behave the same in a headless test.
   */
  private stepAimState(dt: number, input: TiamatPoseInput): void {
    const act = input.clawAction;
    const gunOn = act === 'vulcan_windup' || act === 'vulcan_fire';
    const blastOn = act === 'palm_charge' || act === 'palm_blast_release';
    const throwOn = act === 'grab_hold' || act === 'throw_release';
    const palmOn = !blastOn && !throwOn && (input.palmAimActive ?? (input.palmShotPhase ?? 0) > 0.01);
    const gunWas = this.gunFade.value;
    const clawWas = Math.max(this.palmFade.value, this.blastFade.value);
    this.gunFade.step(dt, gunOn, 0.42, 0.6);
    this.palmFade.step(dt, palmOn, TIMING.palmRaise * 0.85, 0.3);
    this.blastFade.step(dt, blastOn, 0.3, 0.34);
    this.throwFade.step(dt, throwOn, 0.12, 0.3);
    this.gunKick *= Math.exp(-13 * dt);
    this.palmKick *= Math.exp(-8 * dt);

    const yaw = this.root.rotation.y;
    const pos = this.root.position;
    _qRoot.setFromAxisAngle(Y_AXIS, yaw);
    const aim = input.aimPoint ?? null;

    // The cannon. Starting, it swings up from where the carry points it; done, it swings back ahead of him as it lowers.
    if (gunOn || this.gunFade.value > 0) {
      _pivot.copy(GUN_PIVOT).applyQuaternion(_qRoot).add(pos);
      let wantYaw = yaw + input.vulcanYaw, wantPitch = input.vulcanPitch, dist = 40;
      if (!gunOn) {
        wantYaw = yaw;
        wantPitch = -0.05;
      } else if (aim) {
        _aimDir.subVectors(aim, _pivot);
        dist = Math.max(4, _aimDir.length());
        wantYaw = Math.atan2(_aimDir.x, _aimDir.z);
        wantPitch = Math.atan2(_aimDir.y, Math.hypot(_aimDir.x, _aimDir.z));
      }
      if (gunWas <= 0) this.gunAim.reset(yaw - 0.08, -0.42);
      this.gunAim.step(dt, wantYaw, wantPitch, yaw, AIM.gunYawRight, AIM.gunYawLeft, AIM.gunPitchDown, AIM.gunPitchUp);
      dirFromYawPitch(_aimDir, this.gunAim.yaw, this.gunAim.pitch);
      this.gunAimPoint.copy(_pivot).addScaledVector(_aimDir, dist);
    }

    // The claw. It is raised straight onto its aim, then tracks.
    if (palmOn || blastOn || clawWas > 0) {
      _pivot.copy(CLAW_PIVOT).applyQuaternion(_qRoot).add(pos);
      let wantYaw = yaw + input.headYaw, wantPitch = input.headPitch, dist = 40;
      if (aim) {
        _aimDir.subVectors(aim, _pivot);
        dist = Math.max(4, _aimDir.length());
        wantYaw = Math.atan2(_aimDir.x, _aimDir.z);
        wantPitch = Math.atan2(_aimDir.y, Math.hypot(_aimDir.x, _aimDir.z));
      } else if (!palmOn && !blastOn) {
        wantYaw = this.clawAim.yaw;
        wantPitch = this.clawAim.pitch;
      }
      if (clawWas <= 0) {
        this.clawAim.reset(
          yaw + clamp(wrapPi(wantYaw - yaw), AIM.clawYawRight, AIM.clawYawLeft),
          clamp(wantPitch, AIM.clawPitchDown, AIM.clawPitchUp),
        );
      }
      this.clawAim.step(dt, wantYaw, wantPitch, yaw, AIM.clawYawRight, AIM.clawYawLeft, AIM.clawPitchDown, AIM.clawPitchUp);
      dirFromYawPitch(_aimDir, this.clawAim.yaw, this.clawAim.pitch);
      this.clawAimPoint.copy(_pivot).addScaledVector(_aimDir, dist);
    }

    // The throw: its direction, and where in its arc the claw is, are kept for the fade-out after it.
    if (throwOn) {
      if (input.throwDir && input.throwDir.lengthSq() > 0.25) this.throwDirKept.copy(input.throwDir).normalize();
      else if (this.throwFade.value <= dt / 0.12 + 1e-6) this.throwDirKept.set(Math.sin(yaw), 0.18, Math.cos(yaw)).normalize();
      const p = clamp(input.clawPhase, 0, 1);
      const elev = Math.asin(clamp(this.throwDirKept.y, -0.5, 0.8));
      if (act === 'grab_hold') throwGripDuringHold(this.throwGrip, p, elev);
      else throwGripAfterRelease(this.throwGrip, p, elev);
      this.throwCoilNow = throwCoil(act as 'grab_hold' | 'throw_release', p);
    } else if (this.throwFade.value > 0) {
      this.throwCoilNow *= Math.exp(-9 * dt);
    }

    // The charged blast: how far the shove has gone, kept while it fades.
    if (act === 'palm_charge') this.blastShove = 0;
    else if (act === 'palm_blast_release') this.blastShove = palmShove(clamp(input.clawPhase, 0, 1));
    else if (this.blastFade.value <= 0) this.blastShove = 0;
  }

  /**
   * Layers 3 and 4. Turns the trunk part of the way toward whatever is being aimed at, jolts it with recoil and damage,
   * then solves the gun arm so the cannon's bore passes through the tracked aim point, and the claw arm for a palm
   * shot, the charged blast or the throw. Each is blended in by its own weight; at full weight the cannon and the palm
   * are exact, whatever the trunk and the legs are doing under them.
   */
  private applyAimLayer(dt: number, input: TiamatPoseInput): void {
    const bones = this.char?.bones;
    if (!bones) return;
    const hips = bones[H.hips], spine = bones[H.spine], chest = bones[H.chest], head = bones[H.head];
    const upperR = bones[H.upperArmR], foreR = bones[H.foreArmR];
    const upperL = bones[H.upperArmL], foreL = bones[H.foreArmL], handL = bones[H.handL];
    const wGun = this.gunFade.eased, wPalm = this.palmFade.eased, wBlast = this.blastFade.eased, wThrow = this.throwFade.eased;
    const yaw = this.root.rotation.y;
    const act = input.clawAction;
    const p = clamp(input.clawPhase, 0, 1);
    const sum = wGun + wPalm + wBlast + wThrow;

    // ---- Trunk ---------------------------------------------------------------------------------------------------
    if (sum > 0.001 && hips && spine && chest) {
      let turn = 0, lean = 0, shift = 0;
      if (wGun > 0) {
        // Bladed a little, right shoulder back, and leaning into the gun; back as it elevates.
        const rel = wrapPi(this.gunAim.yaw - yaw);
        turn += wGun * (clamp(rel * AIM.trunkYawShare, -AIM.trunkYawMax, AIM.trunkYawMax) - 0.08);
        lean += wGun * (0.1 - clamp(this.gunAim.pitch * AIM.trunkPitchShare, -AIM.trunkPitchMax, AIM.trunkPitchMax));
      }
      if (wPalm > 0) {
        // Left shoulder driven forward behind the palm: more with each thrust.
        const rel = wrapPi(this.clawAim.yaw - yaw);
        const out = palmPunch(clamp(input.palmShotPhase ?? 0, 0, 1));
        turn += wPalm * (clamp(rel * 0.5, -0.5, 0.5) - 0.12 - 0.12 * out);
        lean += wPalm * (0.05 + 0.05 * out - clamp(this.clawAim.pitch * 0.22, -0.2, 0.2));
      }
      if (wBlast > 0) {
        // Coiled away from the target while it charges, then thrown through the shove and held.
        const rel = wrapPi(this.clawAim.yaw - yaw);
        const coil = act === 'palm_charge' ? smooth01(p * 1.25) : 1;
        const s = this.blastShove;
        const settle = act === 'palm_blast_release' ? smooth01((p - 0.5) / 0.5) : 1;
        const tremor = act === 'palm_charge' ? Math.sin(this.animTime * 44) * 0.018 * coil : 0;
        turn += wBlast * (clamp(rel * 0.5, -0.45, 0.45) + 0.46 * coil * (1 - s) - 0.34 * s * (1 - 0.55 * settle) + tremor);
        lean += wBlast * (-0.07 * coil * (1 - s) + 0.2 * s * (1 - 0.6 * settle) - 0.1 * this.palmKick
          - clamp(this.clawAim.pitch * 0.2, -0.18, 0.18));
        shift += wBlast * (-0.1 * coil * (1 - s) + 0.16 * s * (1 - 0.6 * settle));
      }
      if (wThrow > 0) {
        // Wound back with the left shoulder behind, then driven through the release.
        const rel = wrapPi(Math.atan2(this.throwDirKept.x, this.throwDirKept.z) - yaw);
        const coil = this.throwCoilNow;
        turn += wThrow * (clamp(rel * 0.75, -0.75, 0.75) - 0.58 * coil);
        lean += wThrow * (coil < 0 ? 0.2 * coil : 0.26 * coil);
        shift += wThrow * 0.15 * coil;
      }
      const w = Math.min(1, sum);
      turn /= sum;
      lean /= sum;
      shift /= sum;

      // Where the chest is turned to now, measured off his heading, and the difference made up over spine and chest.
      _qChest.copy(hips.quaternion).multiply(spine.quaternion).multiply(chest.quaternion);
      _v0.set(0, 0, 1).applyQuaternion(_qChest);
      const delta = (turn - Math.atan2(_v0.x, _v0.z)) * w;
      spine.quaternion.premultiply(_qLayer.setFromAxisAngle(Y_AXIS, delta * 0.42));
      chest.quaternion.premultiply(_qLayer.setFromAxisAngle(Y_AXIS, delta * 0.58));
      spine.quaternion.multiply(_qLayer.setFromAxisAngle(X_AXIS, lean * w * 0.45));
      chest.quaternion.multiply(_qLayer.setFromAxisAngle(X_AXIS, lean * w * 0.55));
      // The head keeps its own line: most of the trunk's turn and lean is taken back out of it.
      if (head) {
        head.quaternion.premultiply(_qLayer.setFromAxisAngle(Y_AXIS, -delta * 0.7));
        head.quaternion.multiply(_qLayer.setFromAxisAngle(X_AXIS, -lean * w * 0.7));
      }
      // The cannon is two metres of barrel carried low: an arm that is not aiming it is tipped back by as much as the
      // trunk leans, so a lunge never drives the flash cage into the ground.
      if (upperR && lean > 0 && wGun < 1) {
        upperR.quaternion.premultiply(_qLayer.setFromAxisAngle(X_AXIS, -lean * w * (1 - wGun)));
      }
      // Weight onto the back foot or the front one.
      hips.position.z += shift * w;
      hips.position.y -= Math.abs(shift) * w * 0.35;
    }

    // ---- Recoil and flinch: they jolt the trunk and the shoulders; the arms are solved after, so the aim holds -------
    this.applyDamageFlinch(dt, input.damageFlinch ?? 0);
    const kick = this.gunKick * wGun;
    if (kick > 0.01 && spine && chest) {
      const buzz = Math.sin(this.animTime * 61);
      spine.quaternion.multiply(_qLayer.setFromEuler(_euler.set(-0.012 * kick, -0.012 * kick, 0)));
      chest.quaternion.multiply(_qLayer.setFromEuler(_euler.set(-0.02 * kick + buzz * 0.006 * kick, -0.032 * kick, 0.01 * kick * buzz)));
    }

    // ---- Gun arm: the bore through the tracked aim point ------------------------------------------------------------
    if (wGun > 0.001 && chest && upperR && foreR) {
      chest.getWorldQuaternion(_qChest);
      upperR.getWorldPosition(_shoulder);
      // The elbow is bent to hold the gun at chest height, more as it elevates; each round drives it back a little.
      const pitch = this.gunAim.pitch;
      const spinUp = act === 'vulcan_windup' ? Math.sin(this.animTime * 28) * 0.012 * p : 0;
      const bend = 0.62 + 0.24 * Math.max(0, pitch) - 0.12 * Math.max(0, -pitch) + 0.085 * kick + spinUp;
      solveGunArm(_armGun, _qChest, _shoulder, foreR.position, this.gunAimPoint, bend, -0.1 - 0.02 * kick);
      upperR.quaternion.slerp(_armGun.upper, wGun);
      foreR.quaternion.slerp(_armGun.fore, wGun);
    }

    // ---- Claw arm --------------------------------------------------------------------------------------------------
    if ((wPalm > 0.001 || wBlast > 0.001 || wThrow > 0.001) && chest && upperL && foreL) {
      chest.getWorldQuaternion(_qChest);
      upperL.getWorldPosition(_shoulder);
      const l1 = this.clawUpperVec.length(), l2 = this.palmTip.length();

      if (wThrow > 0.001) {
        // The grip follows the throw's path, laid out along the way the body will fly.
        const d = this.throwDirKept;
        const len = Math.hypot(d.x, d.z) || 1;
        _fwd.set(d.x / len, 0, d.z / len);
        _left.set(_fwd.z, 0, -_fwd.x);
        const g = this.throwGrip;
        // The path hangs off where his shoulder stands when he is squared up to the throw, not off the shoulder bone:
        // the trunk's own wind and drive would otherwise bend the claw's line away from the way the body is to go.
        _hand.copy(this.root.position).addScaledVector(_left, CLAW_PIVOT.x).addScaledVector(UP, CLAW_PIVOT.y)
          .addScaledVector(_fwd, g.x).addScaledVector(UP, g.y).addScaledVector(_left, g.z);
        _pole.copy(_left).multiplyScalar(0.9).addScaledVector(UP, -0.5).addScaledVector(_fwd, -0.4);
        solveReachArm(_armClaw, _qChest, _shoulder, this.clawUpperVec, this.gripTip, _hand, _pole, 0.99);
        upperL.quaternion.slerp(_armClaw.upper, wThrow);
        foreL.quaternion.slerp(_armClaw.fore, wThrow);
        if (handL) handL.quaternion.slerp(_qLayer.identity(), wThrow);
      }

      if (wBlast > 0.001) {
        // Cradle: the hub drawn in beside the ribs, elbow back, the orb held in front of it. Shove: straight down the
        // line to the target, the forearm laid on that line as it straightens.
        _aimDir.subVectors(this.clawAimPoint, _shoulder).normalize();
        const len = Math.hypot(_aimDir.x, _aimDir.z) || 1;
        _fwd.set(_aimDir.x / len, 0, _aimDir.z / len);
        _left.set(_fwd.z, 0, -_fwd.x);
        const s = this.blastShove;
        const tremor = act === 'palm_charge' ? Math.sin(this.animTime * 44) * 0.02 * p : 0;
        const draw = act === 'palm_charge' ? smooth01(p * 1.4) : 1;
        // In to the cradle from a half-raised guard, so the charge reads as a draw back.
        _hand.copy(_shoulder)
          .addScaledVector(_fwd, 0.62 - 0.5 * draw + tremor)
          .addScaledVector(_left, 0.1 + 0.1 * draw)
          .addScaledVector(UP, -0.5 - 0.22 * draw + tremor);
        _v1.copy(_shoulder).addScaledVector(_aimDir, reachForBend(l1, l2, PALM_BEND_OUT + 0.45 * this.palmKick));
        _hand.lerp(_v1, s);
        _pole.copy(_fwd).multiplyScalar(-1).addScaledVector(_left, 0.55).addScaledVector(UP, -0.3);
        _v1.copy(_left).multiplyScalar(0.75).addScaledVector(UP, -0.65);
        _pole.lerp(_v1, s);
        solveReachArm(_armClaw, _qChest, _shoulder, this.clawUpperVec, this.palmTip, _hand, _pole, 0.9995);
        if (s > 0.001) {
          _qUpper.copy(_qChest).multiply(_armClaw.upper);
          _hint.copy(X_AXIS).applyQuaternion(_qLayer.copy(_qUpper).multiply(_armClaw.fore));
          aimForearm(_qLayer, _qUpper, _armClaw.elbow, this.clawAimPoint, this.clawLine, X_AXIS, _hint);
          _armClaw.fore.slerp(_qLayer, smooth01(s));
        }
        upperL.quaternion.slerp(_armClaw.upper, wBlast);
        foreL.quaternion.slerp(_armClaw.fore, wBlast);
        if (handL) handL.quaternion.slerp(_qLayer.identity(), wBlast);
      }

      if (wPalm > 0.001) {
        // Arm straight out at the target. Between orbs the elbow snaps back and drives out again; the forearm, and so
        // the palm, stays on the line to the target throughout.
        _aimDir.subVectors(this.clawAimPoint, _shoulder).normalize();
        const len = Math.hypot(_aimDir.x, _aimDir.z) || 1;
        _left.set(_aimDir.z / len, 0, -_aimDir.x / len);
        const out = palmPunch(clamp(input.palmShotPhase ?? 0, 0, 1));
        const bend = PALM_BEND_BACK + (PALM_BEND_OUT - PALM_BEND_BACK) * out;
        _hand.copy(_shoulder).addScaledVector(_aimDir, reachForBend(l1, l2, bend));
        _pole.copy(_left).multiplyScalar(0.75).addScaledVector(UP, -0.65);
        solveReachArm(_armClaw, _qChest, _shoulder, this.clawUpperVec, this.palmTip, _hand, _pole, 0.9995);
        _qUpper.copy(_qChest).multiply(_armClaw.upper);
        _hint.copy(X_AXIS).applyQuaternion(_qLayer.copy(_qUpper).multiply(_armClaw.fore));
        aimForearm(_qLayer, _qUpper, _armClaw.elbow, this.clawAimPoint, this.clawLine, X_AXIS, _hint);
        upperL.quaternion.slerp(_armClaw.upper, wPalm);
        foreL.quaternion.slerp(_qLayer, wPalm);
        if (handL) handL.quaternion.slerp(_qLayer.identity(), wPalm);
      }
    }
  }

  /**
   * The proxy (headless tests, and the moment before the baked mesh arrives): one pivot for the cannon at the elbow
   * and one for the claw at the wrist. Both aim exactly as the real arms do, so the muzzle, the bore and the palm give
   * the controller the same answers.
   */
  private poseFallback(input: TiamatPoseInput): void {
    const yaw = this.root.rotation.y;
    _qRoot.setFromAxisAngle(Y_AXIS, yaw);
    const fore = this.fallbackForeArmR;
    fore.rotation.set(-Math.PI * 0.5 - clamp(input.vulcanPitch, -0.45, 0.55), 0, 0);
    const wGun = this.gunFade.eased;
    if (wGun > 0.001) {
      _elbow.copy(fore.position).applyQuaternion(_qRoot).add(this.root.position);
      _aimDir.subVectors(this.gunAimPoint, _elbow).normalize();
      quatFromAxes(_qLayer, GUN_BORE_LOCAL, GUN_TOP_LOCAL, _aimDir, gunTopFor(_hint, _aimDir, 0));
      fore.quaternion.slerp(_qUpper.copy(_qRoot).invert().multiply(_qLayer), wGun);
    }

    const hand = this.fallbackHandL;
    const palmActive = this.palmFade.value > 0 || input.clawAction === 'palm_charge' || input.clawAction === 'palm_blast_release';
    const restY = WRIST_Y * TIAMAT_SCALE;
    const liftY = input.clawAction === 'grab_hold'
      ? restY + 1.3
      : palmActive
        ? restY + 0.7
        : restY;
    const pushZ = input.clawAction === 'grab_hold'
      ? 0.65
      : palmActive
        ? 0.78
        : 0.02 * TIAMAT_SCALE;
    hand.position.set(WRIST_X * TIAMAT_SCALE, liftY, pushZ);
    hand.quaternion.identity();
    const wClaw = Math.max(this.palmFade.eased, input.clawAction === 'palm_blast_release' ? this.blastFade.eased : 0);
    if (wClaw > 0.001) {
      _elbow.copy(hand.position).applyQuaternion(_qRoot).add(this.root.position);
      _aimDir.subVectors(this.clawAimPoint, _elbow).normalize();
      _hint.copy(X_AXIS).applyQuaternion(_qRoot);
      quatFromAxes(_qLayer, this.clawLine, X_AXIS, _aimDir, _hint);
      hand.quaternion.slerp(_qUpper.copy(_qRoot).invert().multiply(_qLayer), wClaw);
    }
  }

  /**
   * A pose that bends the knees by hand lifts the feet, because the hips stay where the animator stood them. This lowers
   * the hips until the lower ankle is back at standing height, so a crouch is a crouch and not a hover.
   */
  private plantFeet(): void {
    const bones = this.char?.bones;
    if (!bones) return;
    const hips = bones[H.hips], footL = bones[H.footL], footR = bones[H.footR];
    if (!hips || !footL || !footR) return;
    this.root.updateWorldMatrix(true, false);
    hips.parent?.updateWorldMatrix(true, false);
    hips.updateMatrixWorld(true);
    const ground = this.root.getWorldPosition(_v0).y + ANKLE_Y * TIAMAT_SCALE;
    const low = Math.min(footL.getWorldPosition(_v1).y, footR.getWorldPosition(_v1).y);
    hips.position.y -= clamp(low - ground, -0.2, 1.4);
  }

  /** A shot on his armour: the chest and head jar back and to one side, and settle. It does not move his feet or his aim. */
  private applyDamageFlinch(dt: number, flinch: number): void {
    const f = clamp(flinch, 0, 1);
    if (f > this.flinchCurr + 0.2) this.flinchSide = Math.sin(this.animTime * 91.7) >= 0 ? 1 : -1;
    this.flinchCurr = f > this.flinchCurr ? f : this.flinchCurr + (f - this.flinchCurr) * (1 - Math.exp(-12 * dt));
    if (this.flinchCurr < 0.01) return;
    const bones = this.char?.bones;
    const chest = bones?.[H.chest], head = bones?.[H.head], spine = bones?.[H.spine];
    const k = this.flinchCurr;
    if (spine) spine.quaternion.multiply(_qFlinch.setFromEuler(_euler.set(-0.05 * k, 0, 0)));
    if (chest) chest.quaternion.multiply(_qFlinch.setFromEuler(_euler.set(-0.1 * k, this.flinchSide * 0.12 * k, this.flinchSide * 0.05 * k)));
    if (head) head.quaternion.multiply(_qFlinch.setFromEuler(_euler.set(0.12 * k, -this.flinchSide * 0.08 * k, 0)));
  }

  private applyCombatBoneOverrides(dt: number, input: TiamatPoseInput): void {
    const bones = this.char?.bones;
    if (!bones) return;
    const spine = bones[H.spine];
    const chest = bones[H.chest];
    const head = bones[H.head];
    const upperL = bones[H.upperArmL];
    const foreL = bones[H.foreArmL];
    const upperR = bones[H.upperArmR];
    const foreR = bones[H.foreArmR];
    const thighL = bones[H.thighL];
    const thighR = bones[H.thighR];
    const shinL = bones[H.shinL];
    const shinR = bones[H.shinR];

    const p = clamp(input.clawPhase, 0, 1);

    // ---- Right arm (30 mm rotary vulcan) base posture — overridden below by specific full-body moves ----
    let rightArmHandled = false;

    if (input.clawAction === 'vulcan_windup' || input.clawAction === 'vulcan_fire') {
      // The legs and the bracing claw are posed here. The trunk and the gun arm belong to the aim layer, which turns
      // them onto the target; under it the gun arm is in its carry.
      const isFiring = input.clawAction === 'vulcan_fire';
      const raise = isFiring ? 1 : clamp(p * 1.35, 0, 1);
      // While he turns his feet to bring a target into the arc, the stance lets go and the animator steps him round.
      const hold = 0.72 * (1 - 0.9 * clamp(input.pivoting ?? 0, 0, 1));

      // Planted wide gunnery stance: a slight squat
      if (thighL && thighR && shinL && shinR) {
        this.legsPosed = true;
        _qOverride.setFromEuler(_euler.set(-0.22 * raise, 0, 0.12 * raise));
        thighL.quaternion.slerp(_qOverride, hold);
        _qOverride.setFromEuler(_euler.set(-0.14 * raise, 0, -0.14 * raise));
        thighR.quaternion.slerp(_qOverride, hold);
        _qOverride.setFromEuler(_euler.set(0.28 * raise, 0, 0));
        shinL.quaternion.slerp(_qOverride, hold);
        shinR.quaternion.slerp(_qOverride, hold);
      }
      if (upperL && foreL) {
        // Left siege claw pulled back & braced out for counterweight
        _qOverride.setFromEuler(_euler.set(-0.25 * raise, -0.32 * raise, 0.48 * raise));
        upperL.quaternion.slerp(_qOverride, 0.82);
        _qOverride.setFromEuler(_euler.set(-0.85 * raise, 0, 0));
        foreL.quaternion.slerp(_qOverride, 0.82);
      }
    } else if (input.clawAction === 'howitzer_aim' || input.clawAction === 'howitzer_fire') {
      rightArmHandled = true;
      const isFire = input.clawAction === 'howitzer_fire';
      const brace = isFire ? 1 - p * 0.45 : clamp(p * 1.4, 0, 1);
      const recoilKick = isFire ? Math.exp(-p * 5.0) * 0.42 : 0;

      // Hunkered artillery crouch: knees bent deep, torso anchored down & angled left so the 105 mm locks on!
      if (thighL && thighR && shinL && shinR) {
        this.legsPosed = true;
        _qOverride.setFromEuler(_euler.set(-0.34 * brace, 0, 0.14 * brace));
        thighL.quaternion.slerp(_qOverride, 0.78);
        _qOverride.setFromEuler(_euler.set(-0.28 * brace, 0, -0.14 * brace));
        thighR.quaternion.slerp(_qOverride, 0.78);
        _qOverride.setFromEuler(_euler.set(0.46 * brace, 0, 0));
        shinL.quaternion.slerp(_qOverride, 0.78);
        shinR.quaternion.slerp(_qOverride, 0.78);
      }
      if (spine) {
        _qOverride.setFromEuler(_euler.set(0.18 * brace - recoilKick * 0.5, 0, 0));
        spine.quaternion.slerp(_qOverride, 0.78);
      }
      if (chest) {
        _qOverride.setFromEuler(_euler.set(0.14 * brace - recoilKick, 0.24 * brace - recoilKick * 0.65, -0.06 * brace));
        chest.quaternion.slerp(_qOverride, 0.86);
      }
      if (upperL && foreL) {
        // Left arm braced downward/outward stabilizing the left-shoulder cannon
        _qOverride.setFromEuler(_euler.set(0.18 * brace - recoilKick * 0.6, -0.25 * brace, 0.52 * brace));
        upperL.quaternion.slerp(_qOverride, 0.86);
        _qOverride.setFromEuler(_euler.set(-0.55 * brace, 0, 0));
        foreL.quaternion.slerp(_qOverride, 0.86);
      }
      if (upperR && foreR) {
        // Right vulcan arm held low as anchor ballast
        _qOverride.setFromEuler(_euler.set(0.15 * brace, -0.15 * brace, -0.35 * brace));
        upperR.quaternion.slerp(_qOverride, 0.82);
        _qOverride.setFromEuler(_euler.set(-0.92, 0, 0));
        foreR.quaternion.slerp(_qOverride, 0.82);
      }
    } else if (input.clawAction === 'howitzer_barrage_windup' || input.clawAction === 'howitzer_barrage_fire') {
      // Vertical barrage: the howitzer stays upright on his back, so he plants wide, sets his chest a little back under
      // it and holds both arms low. Each shell drives him down into his knees.
      rightArmHandled = true;
      const isFire = input.clawAction === 'howitzer_barrage_fire';
      const brace = isFire ? 1 : smooth01(p * 1.5);
      const kick = isFire ? Math.max(clamp(this.howitzerRecoil, 0, 1), Math.exp(-p * 9)) : 0;
      const shudder = isFire ? Math.sin(this.animTime * 52) * 0.012 * kick : 0;
      if (thighL && thighR && shinL && shinR) {
        this.legsPosed = true;
        _qOverride.setFromEuler(_euler.set((-0.42 - 0.24 * kick) * brace, 0, 0.22 * brace));
        thighL.quaternion.slerp(_qOverride, 0.86);
        _qOverride.setFromEuler(_euler.set((-0.36 - 0.24 * kick) * brace, 0, -0.22 * brace));
        thighR.quaternion.slerp(_qOverride, 0.86);
        _qOverride.setFromEuler(_euler.set((0.64 + 0.4 * kick) * brace, 0, 0));
        shinL.quaternion.slerp(_qOverride, 0.86);
        shinR.quaternion.slerp(_qOverride, 0.86);
      }
      if (spine) {
        _qOverride.setFromEuler(_euler.set((-0.05 + 0.1 * kick) * brace + shudder, 0, 0));
        spine.quaternion.slerp(_qOverride, 0.84);
      }
      if (chest) {
        _qOverride.setFromEuler(_euler.set((-0.11 + 0.13 * kick) * brace + shudder, 0, 0));
        chest.quaternion.slerp(_qOverride, 0.88);
      }
      if (head) {
        _qOverride.setFromEuler(_euler.set((-0.22 + 0.2 * kick) * brace, 0, 0));
        head.quaternion.slerp(_qOverride, 0.7 * brace);
      }
      if (upperL && foreL) {
        _qOverride.setFromEuler(_euler.set((0.12 - 0.1 * kick) * brace, -0.2 * brace, (0.44 + 0.1 * kick) * brace));
        upperL.quaternion.slerp(_qOverride, 0.86);
        _qOverride.setFromEuler(_euler.set((-0.5 - 0.2 * kick) * brace, 0, 0));
        foreL.quaternion.slerp(_qOverride, 0.86);
      }
      if (upperR && foreR) {
        _qOverride.setFromEuler(_euler.set(0.14 * brace, -0.1 * brace, (-0.36 - 0.08 * kick) * brace));
        upperR.quaternion.slerp(_qOverride, 0.84);
        _qOverride.setFromEuler(_euler.set(-1.14 - 0.12 * kick, 0, 0));
        foreR.quaternion.slerp(_qOverride, 0.9);
      }
    } else if (input.clawAction === 'leap_windup') {
      // Coil: knees bent deep, torso over them, the claw drawn back and the cannon tucked up level across the thigh.
      rightArmHandled = true;
      const coil = smooth01(p * 1.25);
      const strain = Math.sin(this.animTime * 38) * 0.012 * coil;
      if (thighL && thighR && shinL && shinR) {
        this.legsPosed = true;
        _qOverride.setFromEuler(_euler.set(-0.98 * coil, 0, 0.17 * coil));
        thighL.quaternion.slerp(_qOverride, 0.92);
        _qOverride.setFromEuler(_euler.set(-0.9 * coil, 0, -0.17 * coil));
        thighR.quaternion.slerp(_qOverride, 0.92);
        _qOverride.setFromEuler(_euler.set(1.56 * coil, 0, 0));
        shinL.quaternion.slerp(_qOverride, 0.92);
        shinR.quaternion.slerp(_qOverride, 0.92);
      }
      if (spine) {
        _qOverride.setFromEuler(_euler.set(0.26 * coil + strain, 0, 0));
        spine.quaternion.slerp(_qOverride, 0.9);
      }
      if (chest) {
        _qOverride.setFromEuler(_euler.set(0.3 * coil + strain, 0.1 * coil, 0));
        chest.quaternion.slerp(_qOverride, 0.92);
      }
      if (head) {
        _qOverride.setFromEuler(_euler.set(-0.4 * coil, 0, 0));
        head.quaternion.slerp(_qOverride, 0.85 * coil);
      }
      if (upperL && foreL) {
        _qOverride.setFromEuler(_euler.set(0.5 * coil, -0.1 * coil, 0.34 * coil));
        upperL.quaternion.slerp(_qOverride, 0.92);
        _qOverride.setFromEuler(_euler.set(-0.95 * coil - 0.2, 0, 0));
        foreL.quaternion.slerp(_qOverride, 0.92);
      }
      if (upperR && foreR) {
        _qOverride.setFromEuler(_euler.set(-0.22 + 0.5 * coil, -0.05, -0.14 - 0.2 * coil));
        upperR.quaternion.slerp(_qOverride, 0.92);
        _qOverride.setFromEuler(_euler.set(-1.14 - 1.0 * coil, 0, 0));
        foreR.quaternion.slerp(_qOverride, 0.94);
      }
    } else if (input.clawAction === 'leap_air') {
      // In the air: one knee driven up and the other leg trailing, the claw cocked high overhead, the cannon swept back
      // for balance. He goes up chest-first and comes over the top leaning into the blow.
      rightArmHandled = true;
      const over = smooth01(p);
      if (thighL && thighR && shinL && shinR) {
        _qOverride.setFromEuler(_euler.set(-1.15 + 0.25 * over, 0, 0.14));
        thighL.quaternion.slerp(_qOverride, 0.86);
        _qOverride.setFromEuler(_euler.set(0.3 - 0.65 * over, 0, -0.16));
        thighR.quaternion.slerp(_qOverride, 0.86);
        _qOverride.setFromEuler(_euler.set(1.6 - 0.3 * over, 0, 0));
        shinL.quaternion.slerp(_qOverride, 0.86);
        _qOverride.setFromEuler(_euler.set(1.25 - 0.2 * over, 0, 0));
        shinR.quaternion.slerp(_qOverride, 0.86);
      }
      if (spine) {
        _qOverride.setFromEuler(_euler.set(-0.16 + 0.34 * over, 0.08, 0));
        spine.quaternion.slerp(_qOverride, 0.9);
      }
      if (chest) {
        _qOverride.setFromEuler(_euler.set(-0.2 + 0.4 * over, 0.26 - 0.16 * over, 0.05));
        chest.quaternion.slerp(_qOverride, 0.92);
      }
      if (head) {
        _qOverride.setFromEuler(_euler.set(0.1 + 0.25 * over, 0, 0));
        head.quaternion.slerp(_qOverride, 0.8);
      }
      if (upperL && foreL) {
        _qOverride.setFromEuler(_euler.set(-2.5 - 0.4 * over, 0.1, 0.3));
        upperL.quaternion.slerp(_qOverride, 0.95);
        _qOverride.setFromEuler(_euler.set(-0.75 + 0.35 * over, 0, 0));
        foreL.quaternion.slerp(_qOverride, 0.95);
      }
      if (upperR && foreR) {
        _qOverride.setFromEuler(_euler.set(1.05 - 0.2 * over, -0.1, -0.34));
        upperR.quaternion.slerp(_qOverride, 0.94);
        _qOverride.setFromEuler(_euler.set(-0.12 - 0.2 * over, 0, 0));
        foreR.quaternion.slerp(_qOverride, 0.94);
      }
    } else if (input.clawAction === 'leap_slam') {
      // Ground-pound: the first sixth drives the torso down and the claw into the ground ahead of him, legs planted
      // wide; he holds there through the shock, then stands back up out of it.
      rightArmHandled = true;
      const slam = 1 - Math.pow(1 - clamp(p / 0.16, 0, 1), 3);
      const rise = smooth01((p - 0.5) / 0.5);
      const low = slam * (1 - rise);
      const shock = p > 0.14 && p < 0.5 ? Math.sin(this.animTime * 60) * 0.02 * (1 - (p - 0.14) / 0.36) : 0;
      if (thighL && thighR && shinL && shinR) {
        this.legsPosed = true;
        _qOverride.setFromEuler(_euler.set(-0.12 - 0.92 * low, 0, 0.08 + 0.22 * low));
        thighL.quaternion.slerp(_qOverride, 0.9);
        _qOverride.setFromEuler(_euler.set(-0.1 - 0.72 * low, 0, -0.08 - 0.24 * low));
        thighR.quaternion.slerp(_qOverride, 0.9);
        _qOverride.setFromEuler(_euler.set(0.2 + 1.32 * low, 0, 0));
        shinL.quaternion.slerp(_qOverride, 0.9);
        _qOverride.setFromEuler(_euler.set(0.18 + 1.12 * low, 0, 0));
        shinR.quaternion.slerp(_qOverride, 0.9);
      }
      if (spine) {
        _qOverride.setFromEuler(_euler.set(0.36 * low + shock, -0.1 * low, 0));
        spine.quaternion.slerp(_qOverride, 0.9);
      }
      if (chest) {
        _qOverride.setFromEuler(_euler.set(0.42 * low + shock, -0.3 * low, -0.08 * low));
        chest.quaternion.slerp(_qOverride, 0.94);
      }
      if (head) {
        _qOverride.setFromEuler(_euler.set(-0.3 * low + 0.2 * (1 - slam), 0.1 * low, 0));
        head.quaternion.slerp(_qOverride, 0.8);
      }
      if (upperL && foreL) {
        // From overhead straight down into the ground in front of him, then back to his side as he rises.
        const pitchL = (-2.9 + 1.7 * slam) * (1 - rise) + -0.25 * rise;
        _qOverride.setFromEuler(_euler.set(pitchL, 0.1 * (1 - rise), 0.3 - 0.14 * low));
        upperL.quaternion.slerp(_qOverride, 0.96);
        _qOverride.setFromEuler(_euler.set((-0.4 + 0.3 * slam) * (1 - rise) - 0.5 * rise, 0, 0));
        foreL.quaternion.slerp(_qOverride, 0.96);
      }
      if (upperR && foreR) {
        // The cannon comes round level and out to his right, clear of the ground.
        _qOverride.setFromEuler(_euler.set((0.6 - 0.4 * slam) * (1 - rise) - 0.22 * rise, -0.1, -0.3 - 0.3 * low));
        upperR.quaternion.slerp(_qOverride, 0.94);
        _qOverride.setFromEuler(_euler.set((-0.72 - 1.58 * slam) * (1 - rise) - 1.14 * rise, 0, 0));
        foreR.quaternion.slerp(_qOverride, 0.95);
      }
    } else if (input.clawAction === 'palm_charge' || input.clawAction === 'palm_blast_release') {
      // The stance and the cannon arm (held low as ballast) are posed here. The trunk's coil and the claw arm's draw
      // and shove belong to the aim layer.
      rightArmHandled = true;
      const isRelease = input.clawAction === 'palm_blast_release';
      const chargeAmt = isRelease ? 1 : smooth01(p * 1.6);
      const drive = isRelease ? palmShove(p) : 0;

      // Planted stance: left foot back as he draws, weight driven onto the front leg as he shoves
      if (thighL && thighR && shinL && shinR) {
        this.legsPosed = true;
        _qOverride.setFromEuler(_euler.set(-0.26 - 0.1 * drive, 0, 0.14));
        thighL.quaternion.slerp(_qOverride, 0.76 * chargeAmt);
        _qOverride.setFromEuler(_euler.set(-0.18 - 0.16 * drive, 0, -0.14));
        thighR.quaternion.slerp(_qOverride, 0.76 * chargeAmt);
        _qOverride.setFromEuler(_euler.set(0.34 + 0.1 * drive, 0, 0));
        shinL.quaternion.slerp(_qOverride, 0.76 * chargeAmt);
        _qOverride.setFromEuler(_euler.set(0.34 + 0.2 * drive, 0, 0));
        shinR.quaternion.slerp(_qOverride, 0.76 * chargeAmt);
      }
      if (upperR && foreR) {
        _qOverride.setFromEuler(_euler.set(0.22 * chargeAmt + 0.1 * drive, -0.25 * chargeAmt, -0.45 * chargeAmt));
        upperR.quaternion.slerp(_qOverride, 0.85);
        _qOverride.setFromEuler(_euler.set(-0.9 - 0.1 * drive, 0, 0));
        foreR.quaternion.slerp(_qOverride, 0.85);
      }
    } else if (input.clawAction === 'taunt_chestbeat') {
      rightArmHandled = true;
      // 0..0.58: Two thunderous left-gauntlet chest thumps; 0.58..1.0: Both arms flung wide + skyward war roar!
      const thump1 = p >= 0.08 && p < 0.32 ? Math.sin(((p - 0.08) / 0.24) * Math.PI) : 0;
      const thump2 = p >= 0.34 && p < 0.58 ? Math.sin(((p - 0.34) / 0.24) * Math.PI) : 0;
      const thump = Math.max(thump1, thump2);
      const roar = p >= 0.58 ? Math.sin(clamp((p - 0.58) / 0.42, 0, 1) * Math.PI) : 0;

      if (chest) {
        _qOverride.setFromEuler(_euler.set(-0.16 - roar * 0.24 + thump * 0.08, thump * 0.18, 0));
        chest.quaternion.slerp(_qOverride, 0.88);
      }
      if (head) {
        _qOverride.setFromEuler(_euler.set(-0.14 - roar * 0.48, Math.sin(p * Math.PI * 3) * 0.12, 0));
        head.quaternion.slerp(_qOverride, 0.88);
      }
      if (upperL && foreL) {
        if (p < 0.58) {
          _qOverride.setFromEuler(_euler.set(-0.92 - thump * 0.35, 0.45 + thump * 0.48, 0.35 - thump * 0.28));
          upperL.quaternion.slerp(_qOverride, 0.94);
          _qOverride.setFromEuler(_euler.set(-1.35 - thump * 0.42, 0, 0));
          foreL.quaternion.slerp(_qOverride, 0.94);
        } else {
          _qOverride.setFromEuler(_euler.set(-0.68 - roar * 0.45, -0.45 * roar, 0.78 * roar + 0.25));
          upperL.quaternion.slerp(_qOverride, 0.92);
          _qOverride.setFromEuler(_euler.set(-0.55 + roar * 0.25, 0, 0));
          foreL.quaternion.slerp(_qOverride, 0.92);
        }
      }
      if (upperR && foreR) {
        _qOverride.setFromEuler(_euler.set(-0.35 - roar * 0.65, 0.2 * roar, -0.25 - roar * 0.58));
        upperR.quaternion.slerp(_qOverride, 0.88);
        _qOverride.setFromEuler(_euler.set(-0.75 + roar * 0.32, 0, 0));
        foreR.quaternion.slerp(_qOverride, 0.88);
      }
    } else if (input.clawAction === 'taunt_beckon') {
      rightArmHandled = true;
      // Cocky extended left-arm point + two menacing talon curls ("come get some")
      const extend = Math.sin(clamp(p, 0, 1) * Math.PI);
      const beckon = Math.sin(p * Math.PI * 4) * 0.26 * extend;
      if (chest) {
        _qOverride.setFromEuler(_euler.set(-0.08 * extend, 0.26 * extend, -0.05 * extend));
        chest.quaternion.slerp(_qOverride, 0.85);
      }
      if (head) {
        _qOverride.setFromEuler(_euler.set(-0.06, -0.18 * extend, 0.14 * extend));
        head.quaternion.slerp(_qOverride, 0.82);
      }
      if (upperL && foreL) {
        _qOverride.setFromEuler(_euler.set(-1.38 * extend - 0.15, 0.08, 0.18));
        upperL.quaternion.slerp(_qOverride, 0.94);
        _qOverride.setFromEuler(_euler.set(-0.25 - Math.max(0, beckon) * 1.45, 0, 0));
        foreL.quaternion.slerp(_qOverride, 0.94);
      }
      if (upperR && foreR) {
        // Right vulcan casually canted across hip
        _qOverride.setFromEuler(_euler.set(-0.18, -0.12, -0.28));
        upperR.quaternion.slerp(_qOverride, 0.82);
        _qOverride.setFromEuler(_euler.set(-0.92, 0, 0));
        foreR.quaternion.slerp(_qOverride, 0.82);
      }
    } else if (input.clawAction === 'taunt_flex') {
      rightArmHandled = true;
      // Hulking brute flex: shoulders rolled back, both arms raised menacingly, claw snapping & barrels revving
      const swell = Math.sin(p * Math.PI);
      const shake = Math.sin(this.animTime * 36) * 0.05 * swell;
      if (chest) {
        _qOverride.setFromEuler(_euler.set(-0.22 * swell, Math.sin(p * Math.PI * 2) * 0.16, 0));
        chest.quaternion.slerp(_qOverride, 0.88);
      }
      if (head) {
        _qOverride.setFromEuler(_euler.set(0.14 * swell, -Math.sin(p * Math.PI * 2) * 0.22, 0));
        head.quaternion.slerp(_qOverride, 0.85);
      }
      if (upperL && foreL) {
        _qOverride.setFromEuler(_euler.set(-0.82 * swell - 0.2 + shake, -0.25 * swell, 0.72 * swell + 0.18));
        upperL.quaternion.slerp(_qOverride, 0.92);
        _qOverride.setFromEuler(_euler.set(-1.28 * swell - 0.25, 0, 0));
        foreL.quaternion.slerp(_qOverride, 0.92);
      }
      if (upperR && foreR) {
        _qOverride.setFromEuler(_euler.set(-0.88 * swell - 0.22 + shake, 0.22 * swell, -0.52 * swell - 0.15));
        upperR.quaternion.slerp(_qOverride, 0.92);
        _qOverride.setFromEuler(_euler.set(-0.78, 0, 0));
        foreR.quaternion.slerp(_qOverride, 0.92);
      }
    } else if (input.clawAction === 'windup') {
      // Coil torso hard right and draw the massive right-arm 30 mm minigun wide out to his right at chest height!
      rightArmHandled = true;
      const coil = 1 - Math.pow(1 - p, 2);
      if (spine) {
        _qOverride.setFromEuler(_euler.set(0.06 * coil, -0.28 * coil, 0.04 * coil));
        spine.quaternion.slerp(_qOverride, 0.85);
      }
      if (chest) {
        _qOverride.setFromEuler(_euler.set(0.1 * coil, -0.64 * coil, 0.08 * coil));
        chest.quaternion.slerp(_qOverride, 0.92);
      }
      if (upperR && foreR) {
        _qOverride.setFromEuler(_euler.set(-1.32 * coil - 0.14 * (1 - coil), -1.16 * coil, -0.58 * coil - 0.12 * (1 - coil)));
        upperR.quaternion.slerp(_qOverride, 0.95);
        _qOverride.setFromEuler(_euler.set(-0.88 + 0.48 * coil, 0, 0));
        foreR.quaternion.slerp(_qOverride, 0.95);
      }
      if (upperL && foreL) {
        // Left siege claw braced forward-left to load rotational torque
        _qOverride.setFromEuler(_euler.set(-0.72 * coil, 0.34 * coil, 0.34 * coil));
        upperL.quaternion.slerp(_qOverride, 0.84);
        _qOverride.setFromEuler(_euler.set(-0.78 * coil, 0, 0));
        foreL.quaternion.slerp(_qOverride, 0.84);
      }
    } else if (input.clawAction === 'sweep') {
      // Brutal 160-degree horizontal right-arm 30 mm minigun swipe across his front (running legs stay free!)
      rightArmHandled = true;
      const swing = 1 - Math.pow(1 - clamp(p / 0.56, 0, 1), 3);
      const settle = p > 0.72 ? clamp((p - 0.72) / 0.28, 0, 1) : 0;
      const arc = Math.sin(clamp(p / 0.72, 0, 1) * Math.PI);
      if (spine) {
        _qOverride.setFromEuler(_euler.set(0.08 * arc, (-0.28 + swing * 0.62) * (1 - settle * 0.55), 0));
        spine.quaternion.slerp(_qOverride, 0.86);
      }
      if (chest) {
        _qOverride.setFromEuler(_euler.set(0.16 * arc, (-0.64 + swing * 1.38) * (1 - settle * 0.55), -0.06 * swing * (1 - settle)));
        chest.quaternion.slerp(_qOverride, 0.94);
      }
      if (upperR && foreR) {
        const yawR = (-1.16 + swing * 2.34) * (1 - settle * 0.45);
        const pitchR = -1.36 + settle * 0.68;
        const rollR = (-0.58 + swing * 0.84) * (1 - settle * 0.5);
        _qOverride.setFromEuler(_euler.set(pitchR, yawR, rollR));
        upperR.quaternion.slerp(_qOverride, 0.96);
        _qOverride.setFromEuler(_euler.set(-0.40 + swing * 0.24 - settle * 0.45, 0, 0));
        foreR.quaternion.slerp(_qOverride, 0.96);
      }
      if (upperL && foreL) {
        // Left siege claw counter-swings wide behind for momentum balance
        _qOverride.setFromEuler(_euler.set(-0.72 + swing * 0.96, 0.34 - swing * 0.74, 0.34 + swing * 0.24));
        upperL.quaternion.slerp(_qOverride, 0.84 * (1 - settle * 0.4));
        _qOverride.setFromEuler(_euler.set(-0.78 + swing * 0.36, 0, 0));
        foreL.quaternion.slerp(_qOverride, 0.84 * (1 - settle * 0.4));
      }
    } else if (input.clawAction === 'jugg_rip_lift') {
      // Plant wide power stance, seize the Juggernaut with BOTH arms, and heave him sky-high overhead!
      rightArmHandled = true;
      const hoist = p * p * (3 - 2 * p);
      if (spine) {
        _qOverride.setFromEuler(_euler.set(0.18 - hoist * 0.30, 0, 0));
        spine.quaternion.slerp(_qOverride, 0.88);
      }
      if (chest) {
        _qOverride.setFromEuler(_euler.set(0.22 - hoist * 0.38, 0, 0));
        chest.quaternion.slerp(_qOverride, 0.92);
      }
      if (upperL && foreL) {
        _qOverride.setFromEuler(_euler.set(-1.15 - hoist * 1.65, 0.14 - hoist * 0.10, 0.24 + hoist * 0.16));
        upperL.quaternion.slerp(_qOverride, 0.95);
        _qOverride.setFromEuler(_euler.set(-0.62 + hoist * 0.34, 0, 0));
        foreL.quaternion.slerp(_qOverride, 0.95);
      }
      if (upperR && foreR) {
        _qOverride.setFromEuler(_euler.set(-1.10 - hoist * 1.60, -0.14 + hoist * 0.10, -0.24 - hoist * 0.16));
        upperR.quaternion.slerp(_qOverride, 0.95);
        _qOverride.setFromEuler(_euler.set(-0.75 + hoist * 0.42, 0, 0));
        foreR.quaternion.slerp(_qOverride, 0.95);
      }
      if (thighL && thighR && shinL && shinR) {
        this.legsPosed = true;
        const brace = 0.22 - hoist * 0.08;
        _qOverride.setFromEuler(_euler.set(-brace, 0, 0.14));
        thighL.quaternion.slerp(_qOverride, 0.85);
        _qOverride.setFromEuler(_euler.set(-brace, 0, -0.14));
        thighR.quaternion.slerp(_qOverride, 0.85);
        _qOverride.setFromEuler(_euler.set(brace * 1.4, 0, 0));
        shinL.quaternion.slerp(_qOverride, 0.85);
        shinR.quaternion.slerp(_qOverride, 0.85);
      }
    } else if (input.clawAction === 'jugg_rip_tear') {
      // Phase 0..0.32: trembling high-overhead strain; Phase 0.32..1.0: violent outward two-arm rip apart & roar!
      rightArmHandled = true;
      const strain = p < 0.32 ? p / 0.32 : 1;
      const rip = p < 0.32 ? 0 : 1 - Math.pow(1 - clamp((p - 0.32) / 0.34, 0, 1), 3);
      const settle = p > 0.76 ? clamp((p - 0.76) / 0.24, 0, 1) : 0;
      const tremble = p < 0.32 ? Math.sin(this.animTime * 68) * 0.055 * strain : 0;
      if (spine) {
        _qOverride.setFromEuler(_euler.set((-0.12 - rip * 0.14) * (1 - settle * 0.5), 0, 0));
        spine.quaternion.slerp(_qOverride, 0.9);
      }
      if (chest) {
        _qOverride.setFromEuler(_euler.set((-0.16 - rip * 0.18) * (1 - settle * 0.5), 0, 0));
        chest.quaternion.slerp(_qOverride, 0.94);
      }
      if (upperL && foreL) {
        const pitchL = -2.80 + rip * 1.38 + settle * 0.55;
        const rollL = 0.40 + strain * 0.24 + rip * 0.72 + tremble;
        _qOverride.setFromEuler(_euler.set(pitchL, -rip * 0.24, rollL));
        upperL.quaternion.slerp(_qOverride, 0.96);
        _qOverride.setFromEuler(_euler.set(-0.28 - rip * 0.16, 0, 0));
        foreL.quaternion.slerp(_qOverride, 0.96);
      }
      if (upperR && foreR) {
        const pitchR = -2.70 + rip * 1.32 + settle * 0.65;
        const rollR = -0.40 - strain * 0.24 - rip * 0.72 - tremble;
        _qOverride.setFromEuler(_euler.set(pitchR, rip * 0.24, rollR));
        upperR.quaternion.slerp(_qOverride, 0.96);
        _qOverride.setFromEuler(_euler.set(-0.33 - rip * 0.18 - settle * 0.4, 0, 0));
        foreR.quaternion.slerp(_qOverride, 0.96);
      }
      if (thighL && thighR && shinL && shinR) {
        this.legsPosed = true;
        const brace = (0.14 + rip * 0.12) * (1 - settle * 0.5);
        _qOverride.setFromEuler(_euler.set(-brace, 0, 0.16));
        thighL.quaternion.slerp(_qOverride, 0.85);
        _qOverride.setFromEuler(_euler.set(-brace, 0, -0.16));
        thighR.quaternion.slerp(_qOverride, 0.85);
        _qOverride.setFromEuler(_euler.set(brace * 1.4, 0, 0));
        shinL.quaternion.slerp(_qOverride, 0.85);
        shinR.quaternion.slerp(_qOverride, 0.85);
      }
    } else if (input.clawAction === 'shield_charge_windup') {
      // Hunkered battering-ram wind-up: deep knee crouch, torso pitched forward, left shoulder & Roman tower
      // shield squared dead-ahead like a siege ram, right vulcan tucked back for balance.
      rightArmHandled = true;
      const coil = smooth01(p * 1.25);
      const tremor = Math.sin(this.animTime * 42) * 0.015 * coil;
      if (thighL && thighR && shinL && shinR) {
        this.legsPosed = true;
        _qOverride.setFromEuler(_euler.set(-0.62 * coil, 0, 0.16 * coil));
        thighL.quaternion.slerp(_qOverride, 0.88);
        _qOverride.setFromEuler(_euler.set(-0.42 * coil, 0, -0.18 * coil));
        thighR.quaternion.slerp(_qOverride, 0.88);
        _qOverride.setFromEuler(_euler.set(0.92 * coil, 0, 0));
        shinL.quaternion.slerp(_qOverride, 0.88);
        _qOverride.setFromEuler(_euler.set(0.76 * coil, 0, 0));
        shinR.quaternion.slerp(_qOverride, 0.88);
      }
      if (spine) {
        _qOverride.setFromEuler(_euler.set(0.26 * coil + tremor, -0.18 * coil, 0));
        spine.quaternion.slerp(_qOverride, 0.9);
      }
      if (chest) {
        _qOverride.setFromEuler(_euler.set(0.24 * coil + tremor, -0.22 * coil, 0.06 * coil));
        chest.quaternion.slerp(_qOverride, 0.92);
      }
      if (head) {
        _qOverride.setFromEuler(_euler.set(-0.34 * coil, 0.24 * coil, 0));
        head.quaternion.slerp(_qOverride, 0.86);
      }
      if (upperL && foreL) {
        // Left arm squared across chest: tall curved scutum locked forward as a battering wall
        _qOverride.setFromEuler(_euler.set(-0.98 * coil, 0.34 * coil, -0.44 * coil));
        upperL.quaternion.slerp(_qOverride, 0.94);
        _qOverride.setFromEuler(_euler.set(-1.86 * coil, 0.08 * coil, 0.42 * coil));
        foreL.quaternion.slerp(_qOverride, 0.94);
      }
      if (upperR && foreR) {
        _qOverride.setFromEuler(_euler.set(0.45 * coil, -0.15, -0.38 * coil));
        upperR.quaternion.slerp(_qOverride, 0.88);
        _qOverride.setFromEuler(_euler.set(-1.25, 0, 0));
        foreR.quaternion.slerp(_qOverride, 0.9);
      }
    } else if (input.clawAction === 'shield_charge') {
      // Bull-rush charge: legs keep thundering forward via HumanoidAnimator while upper torso leans low
      // behind the massive forward-locked Roman tower shield!
      rightArmHandled = true;
      const bob = Math.sin(this.animTime * 18) * 0.035;
      if (spine) {
        _qOverride.setFromEuler(_euler.set(0.30 + bob, -0.20, 0));
        spine.quaternion.slerp(_qOverride, 0.88);
      }
      if (chest) {
        _qOverride.setFromEuler(_euler.set(0.24 + bob, -0.26, 0.08));
        chest.quaternion.slerp(_qOverride, 0.92);
      }
      if (head) {
        _qOverride.setFromEuler(_euler.set(-0.38, 0.28, 0));
        head.quaternion.slerp(_qOverride, 0.88);
      }
      if (upperL && foreL) {
        _qOverride.setFromEuler(_euler.set(-1.02, 0.36, -0.46));
        upperL.quaternion.slerp(_qOverride, 0.95);
        _qOverride.setFromEuler(_euler.set(-1.84, 0.08, 0.44));
        foreL.quaternion.slerp(_qOverride, 0.95);
      }
      if (upperR && foreR) {
        _qOverride.setFromEuler(_euler.set(0.55, -0.18, -0.42));
        upperR.quaternion.slerp(_qOverride, 0.88);
        _qOverride.setFromEuler(_euler.set(-1.18, 0, 0));
        foreR.quaternion.slerp(_qOverride, 0.9);
      }
    } else if (input.clawAction === 'shield_bash') {
      // Explosive Roman shield-bash impact: punches the scutum hard forward and slightly outward across the target!
      rightArmHandled = true;
      const punch = p < 0.26 ? smooth01(p / 0.26) : 1 - smooth01((p - 0.26) / 0.74) * 0.55;
      if (thighL && thighR && shinL && shinR) {
        this.legsPosed = true;
        _qOverride.setFromEuler(_euler.set(-0.46 * punch, 0, 0.18 * punch));
        thighL.quaternion.slerp(_qOverride, 0.84);
        _qOverride.setFromEuler(_euler.set(-0.22 * punch, 0, -0.18 * punch));
        thighR.quaternion.slerp(_qOverride, 0.84);
        _qOverride.setFromEuler(_euler.set(0.58 * punch, 0, 0));
        shinL.quaternion.slerp(_qOverride, 0.84);
        _qOverride.setFromEuler(_euler.set(0.38 * punch, 0, 0));
        shinR.quaternion.slerp(_qOverride, 0.84);
      }
      if (spine) {
        _qOverride.setFromEuler(_euler.set(0.28 * punch, 0.22 * punch, 0));
        spine.quaternion.slerp(_qOverride, 0.9);
      }
      if (chest) {
        _qOverride.setFromEuler(_euler.set(0.22 * punch, 0.34 * punch, -0.06 * punch));
        chest.quaternion.slerp(_qOverride, 0.92);
      }
      if (upperL && foreL) {
        // Drive left shoulder & forearm forcefully forward into the bash
        _qOverride.setFromEuler(_euler.set(-1.38 * punch - 0.35 * (1 - punch), 0.12, -0.22 * punch));
        upperL.quaternion.slerp(_qOverride, 0.95);
        _qOverride.setFromEuler(_euler.set(-1.42 * punch - 1.65 * (1 - punch), 0.05, 0.26));
        foreL.quaternion.slerp(_qOverride, 0.95);
      }
      if (upperR && foreR) {
        _qOverride.setFromEuler(_euler.set(0.62 * punch, -0.22, -0.46));
        upperR.quaternion.slerp(_qOverride, 0.88);
        _qOverride.setFromEuler(_euler.set(-1.05, 0, 0));
        foreR.quaternion.slerp(_qOverride, 0.9);
      }
    } else if (input.clawAction === 'car_pickup') {
      // Athletic two-arm heave: deep squat grabbing the chassis at p=0..0.25, then hoisting overhead to p=1!
      rightArmHandled = true;
      const heave = smooth01((p - 0.18) / 0.82);
      const squat = 1 - heave * 0.78;
      if (thighL && thighR && shinL && shinR) {
        this.legsPosed = true;
        _qOverride.setFromEuler(_euler.set(-0.82 * squat - 0.18 * heave, 0, 0.22));
        thighL.quaternion.slerp(_qOverride, 0.9);
        _qOverride.setFromEuler(_euler.set(-0.78 * squat - 0.18 * heave, 0, -0.22));
        thighR.quaternion.slerp(_qOverride, 0.9);
        _qOverride.setFromEuler(_euler.set(1.25 * squat + 0.24 * heave, 0, 0));
        shinL.quaternion.slerp(_qOverride, 0.9);
        shinR.quaternion.slerp(_qOverride, 0.9);
      }
      if (spine) {
        _qOverride.setFromEuler(_euler.set(0.42 * squat - 0.08 * heave, 0, 0));
        spine.quaternion.slerp(_qOverride, 0.9);
      }
      if (chest) {
        _qOverride.setFromEuler(_euler.set(0.45 * squat - 0.14 * heave, 0, 0));
        chest.quaternion.slerp(_qOverride, 0.92);
      }
      if (head) {
        _qOverride.setFromEuler(_euler.set(-0.28 * heave, 0, 0));
        head.quaternion.slerp(_qOverride, 0.8);
      }
      if (upperL && foreL) {
        const armX = -0.95 * (1 - heave) + -2.55 * heave;
        _qOverride.setFromEuler(_euler.set(armX, 0.12, 0.28));
        upperL.quaternion.slerp(_qOverride, 0.94);
        _qOverride.setFromEuler(_euler.set(-0.55 * (1 - heave) - 0.42 * heave, 0, 0));
        foreL.quaternion.slerp(_qOverride, 0.94);
      }
      if (upperR && foreR) {
        const armX = -0.92 * (1 - heave) + -2.45 * heave;
        _qOverride.setFromEuler(_euler.set(armX, -0.12, -0.28));
        upperR.quaternion.slerp(_qOverride, 0.94);
        _qOverride.setFromEuler(_euler.set(-0.58 * (1 - heave) - 0.45 * heave, 0, 0));
        foreR.quaternion.slerp(_qOverride, 0.94);
      }
    } else if (input.clawAction === 'car_hold') {
      // Holding a car/truck/tank overhead while tracking & leading the helicopter in the sky!
      rightArmHandled = true;
      const sway = Math.sin(this.animTime * 4.5) * 0.025;
      if (thighL && thighR && shinL && shinR) {
        this.legsPosed = true;
        _qOverride.setFromEuler(_euler.set(-0.22, 0, 0.22));
        thighL.quaternion.slerp(_qOverride, 0.86);
        _qOverride.setFromEuler(_euler.set(-0.22, 0, -0.22));
        thighR.quaternion.slerp(_qOverride, 0.86);
        _qOverride.setFromEuler(_euler.set(0.32, 0, 0));
        shinL.quaternion.slerp(_qOverride, 0.86);
        shinR.quaternion.slerp(_qOverride, 0.86);
      }
      if (spine) {
        _qOverride.setFromEuler(_euler.set(-0.08, 0, sway));
        spine.quaternion.slerp(_qOverride, 0.9);
      }
      if (chest) {
        _qOverride.setFromEuler(_euler.set(-0.14, 0, sway));
        chest.quaternion.slerp(_qOverride, 0.92);
      }
      if (head) {
        _qOverride.setFromEuler(_euler.set(clamp(-input.headPitch, -0.58, 0.15), clamp(input.headYaw, -0.45, 0.45), 0));
        head.quaternion.slerp(_qOverride, 0.85);
      }
      if (upperL && foreL) {
        _qOverride.setFromEuler(_euler.set(-2.58, 0.14, 0.26));
        upperL.quaternion.slerp(_qOverride, 0.95);
        _qOverride.setFromEuler(_euler.set(-0.42, 0, 0));
        foreL.quaternion.slerp(_qOverride, 0.95);
      }
      if (upperR && foreR) {
        _qOverride.setFromEuler(_euler.set(-2.12, -0.18, -0.26));
        upperR.quaternion.slerp(_qOverride, 0.95);
        _qOverride.setFromEuler(_euler.set(-0.92, 0, 0));
        foreR.quaternion.slerp(_qOverride, 0.95);
      }
    } else if (input.clawAction === 'car_throw_release') {
      // Explosive two-arm overhead hurl: coils back (p < 0.24), then whips arms down-and-forward launching the vehicle!
      rightArmHandled = true;
      const coil = p < 0.24 ? smooth01(p / 0.24) : 0;
      const whip = p >= 0.24 ? smooth01((p - 0.24) / 0.32) : 0;
      const settle = p > 0.56 ? smooth01((p - 0.56) / 0.44) : 0;
      if (thighL && thighR && shinL && shinR) {
        this.legsPosed = true;
        _qOverride.setFromEuler(_euler.set(-0.24 - 0.22 * whip, 0, 0.20));
        thighL.quaternion.slerp(_qOverride, 0.86);
        _qOverride.setFromEuler(_euler.set(-0.24 + 0.12 * whip, 0, -0.20));
        thighR.quaternion.slerp(_qOverride, 0.86);
        _qOverride.setFromEuler(_euler.set(0.36 + 0.22 * whip, 0, 0));
        shinL.quaternion.slerp(_qOverride, 0.86);
        shinR.quaternion.slerp(_qOverride, 0.86);
      }
      if (spine) {
        _qOverride.setFromEuler(_euler.set(-0.18 * coil + 0.26 * whip * (1 - settle * 0.4), 0, 0));
        spine.quaternion.slerp(_qOverride, 0.92);
      }
      if (chest) {
        _qOverride.setFromEuler(_euler.set(-0.28 * coil + 0.34 * whip * (1 - settle * 0.4), 0, 0));
        chest.quaternion.slerp(_qOverride, 0.94);
      }
      if (upperL && foreL) {
        const armX = p < 0.24 ? -2.58 - 0.32 * coil : -2.90 + 1.85 * whip * (1 - settle * 0.18);
        _qOverride.setFromEuler(_euler.set(armX, 0.10, 0.24));
        upperL.quaternion.slerp(_qOverride, 0.95);
        _qOverride.setFromEuler(_euler.set(-0.38 * (1 - whip * 0.45), 0, 0));
        foreL.quaternion.slerp(_qOverride, 0.95);
      }
      if (upperR && foreR) {
        const armX = p < 0.24 ? -2.48 - 0.30 * coil : -2.78 + 1.75 * whip * (1 - settle * 0.18);
        _qOverride.setFromEuler(_euler.set(armX, -0.10, -0.24));
        upperR.quaternion.slerp(_qOverride, 0.95);
        _qOverride.setFromEuler(_euler.set(-0.42 * (1 - whip * 0.45), 0, 0));
        foreR.quaternion.slerp(_qOverride, 0.95);
      }
    } else if (input.clawAction === 'rocket_catch') {
      // Snatches an incoming rocket right out of mid-air with his siege claw and holds it up for a beat!
      const snap = smooth01(Math.min(1, p / 0.28));
      const recoil = p < 0.35 ? Math.sin((p / 0.35) * Math.PI) * 0.16 : 0;
      if (thighL && thighR && shinL && shinR) {
        this.legsPosed = true;
        _qOverride.setFromEuler(_euler.set(-0.24 - recoil * 0.4, 0, 0.14));
        thighL.quaternion.slerp(_qOverride, 0.8);
        _qOverride.setFromEuler(_euler.set(-0.18, 0, -0.14));
        thighR.quaternion.slerp(_qOverride, 0.8);
        _qOverride.setFromEuler(_euler.set(0.32 + recoil * 0.5, 0, 0));
        shinL.quaternion.slerp(_qOverride, 0.8);
        shinR.quaternion.slerp(_qOverride, 0.8);
      }
      if (spine) {
        _qOverride.setFromEuler(_euler.set(-0.08 - recoil, 0.18 * snap, 0));
        spine.quaternion.slerp(_qOverride, 0.86);
      }
      if (chest) {
        _qOverride.setFromEuler(_euler.set(-0.12 - recoil, 0.26 * snap, -0.05 * snap));
        chest.quaternion.slerp(_qOverride, 0.9);
      }
      if (upperL && foreL) {
        // Left siege claw reaches out chest-high and clamps down on the rocket, then pulls it in slightly to inspect
        const holdPull = p > 0.35 ? smooth01((p - 0.35) / 0.65) : 0;
        _qOverride.setFromEuler(_euler.set(-1.32 + holdPull * 0.22, -0.18 + holdPull * 0.22, 0.26));
        upperL.quaternion.slerp(_qOverride, 0.95);
        _qOverride.setFromEuler(_euler.set(-0.36 - holdPull * 0.58, 0, 0));
        foreL.quaternion.slerp(_qOverride, 0.95);
      }
    } else if (input.clawAction === 'rocket_return') {
      // Winds left siege claw back behind shoulder (p < 0.34), then whips forward hurling the caught rocket back!
      const wind = p < 0.34 ? smooth01(p / 0.34) : 0;
      const whip = p >= 0.34 ? smooth01((p - 0.34) / 0.34) : 0;
      const follow = p > 0.68 ? smooth01((p - 0.68) / 0.32) : 0;
      if (thighL && thighR && shinL && shinR) {
        this.legsPosed = true;
        _qOverride.setFromEuler(_euler.set(-0.22 - 0.20 * whip, 0, 0.18));
        thighL.quaternion.slerp(_qOverride, 0.84);
        _qOverride.setFromEuler(_euler.set(-0.26 + 0.16 * whip, 0, -0.18));
        thighR.quaternion.slerp(_qOverride, 0.84);
        _qOverride.setFromEuler(_euler.set(0.32 + 0.18 * whip, 0, 0));
        shinL.quaternion.slerp(_qOverride, 0.84);
        shinR.quaternion.slerp(_qOverride, 0.84);
      }
      if (spine) {
        const yawTwist = p < 0.34 ? 0.34 * wind : 0.34 - 0.82 * whip * (1 - follow * 0.35);
        _qOverride.setFromEuler(_euler.set(-0.12 * wind + 0.22 * whip, yawTwist, 0));
        spine.quaternion.slerp(_qOverride, 0.9);
      }
      if (chest) {
        const yawTwist = p < 0.34 ? 0.44 * wind : 0.44 - 0.96 * whip * (1 - follow * 0.35);
        _qOverride.setFromEuler(_euler.set(-0.16 * wind + 0.28 * whip, yawTwist, 0));
        chest.quaternion.slerp(_qOverride, 0.92);
      }
      if (upperL && foreL) {
        const armX = p < 0.34 ? -1.42 - 1.15 * wind : -2.57 + 2.05 * whip * (1 - follow * 0.2);
        const armY = p < 0.34 ? -0.34 * wind : -0.34 + 0.82 * whip;
        _qOverride.setFromEuler(_euler.set(armX, armY, 0.38 - 0.28 * whip));
        upperL.quaternion.slerp(_qOverride, 0.96);
        _qOverride.setFromEuler(_euler.set(p < 0.34 ? -0.95 * wind : -0.95 * (1 - whip * 0.72), 0, 0));
        foreL.quaternion.slerp(_qOverride, 0.96);
      }
    } else if (input.clawAction === 'jet_swat') {
      // Airborne colossal claw-swipe at leap apex to rip a low-flying jet out of the sky!
      rightArmHandled = true;
      const slash = smooth01(Math.min(1, p / 0.55));
      if (thighL && thighR && shinL && shinR) {
        _qOverride.setFromEuler(_euler.set(-0.78, 0, 0.16));
        thighL.quaternion.slerp(_qOverride, 0.9);
        _qOverride.setFromEuler(_euler.set(-0.56, 0, -0.16));
        thighR.quaternion.slerp(_qOverride, 0.9);
        _qOverride.setFromEuler(_euler.set(1.12, 0, 0));
        shinL.quaternion.slerp(_qOverride, 0.9);
        _qOverride.setFromEuler(_euler.set(0.92, 0, 0));
        shinR.quaternion.slerp(_qOverride, 0.9);
      }
      if (spine) {
        _qOverride.setFromEuler(_euler.set(-0.18 + 0.28 * slash, 0.42 - 0.95 * slash, 0));
        spine.quaternion.slerp(_qOverride, 0.92);
      }
      if (chest) {
        _qOverride.setFromEuler(_euler.set(-0.24 + 0.34 * slash, 0.55 - 1.20 * slash, -0.14 + 0.28 * slash));
        chest.quaternion.slerp(_qOverride, 0.94);
      }
      if (upperL && foreL) {
        // Sweeps left siege claw from high-wide overhead diagonally across the flight path!
        _qOverride.setFromEuler(_euler.set(-2.65 + 1.48 * slash, -0.62 + 1.45 * slash, 0.78 - 0.98 * slash));
        upperL.quaternion.slerp(_qOverride, 0.98);
        _qOverride.setFromEuler(_euler.set(-0.24 - 0.18 * (1 - slash), 0, 0));
        foreL.quaternion.slerp(_qOverride, 0.98);
      }
      if (upperR && foreR) {
        _qOverride.setFromEuler(_euler.set(-0.52, -0.25, -0.58));
        upperR.quaternion.slerp(_qOverride, 0.88);
        _qOverride.setFromEuler(_euler.set(-1.12, 0, 0));
        foreR.quaternion.slerp(_qOverride, 0.9);
      }
    } else if (input.clawAction === 'idle_sit') {
      // Between waves: sits heavily on a nearby wreck or the ground, forearms draped over knees, minigun rested across his lap!
      rightArmHandled = true;
      const sitIn = p < 0.12 ? smooth01(p / 0.12) : (p > 0.88 ? 1 - smooth01((p - 0.88) / 0.12) : 1);
      const breathe = Math.sin(this.animTime * 1.9) * 0.03 * sitIn;
      if (thighL && thighR && shinL && shinR) {
        this.legsPosed = true;
        _qOverride.setFromEuler(_euler.set(-1.54 * sitIn, 0, 0.34 * sitIn));
        thighL.quaternion.slerp(_qOverride, 0.96);
        _qOverride.setFromEuler(_euler.set(-1.50 * sitIn, 0, -0.34 * sitIn));
        thighR.quaternion.slerp(_qOverride, 0.96);
        _qOverride.setFromEuler(_euler.set(1.56 * sitIn, 0, 0));
        shinL.quaternion.slerp(_qOverride, 0.96);
        _qOverride.setFromEuler(_euler.set(1.52 * sitIn, 0, 0));
        shinR.quaternion.slerp(_qOverride, 0.96);
      }
      if (spine) {
        _qOverride.setFromEuler(_euler.set(0.28 * sitIn + breathe, 0, 0));
        spine.quaternion.slerp(_qOverride, 0.92);
      }
      if (chest) {
        _qOverride.setFromEuler(_euler.set(0.22 * sitIn + breathe, 0.08 * Math.sin(this.animTime * 0.7) * sitIn, 0));
        chest.quaternion.slerp(_qOverride, 0.92);
      }
      if (upperL && foreL) {
        // Left siege claw draped lazily over left knee
        _qOverride.setFromEuler(_euler.set(-0.78 * sitIn, 0.18 * sitIn, 0.22 * sitIn));
        upperL.quaternion.slerp(_qOverride, 0.92);
        _qOverride.setFromEuler(_euler.set(-0.88 * sitIn, 0, 0));
        foreL.quaternion.slerp(_qOverride, 0.92);
      }
      if (upperR && foreR) {
        // Heavy rotary cannon laid diagonally across his right knee/lap
        _qOverride.setFromEuler(_euler.set(-0.58 * sitIn, -0.22 * sitIn, -0.26 * sitIn));
        upperR.quaternion.slerp(_qOverride, 0.92);
        _qOverride.setFromEuler(_euler.set(-1.26 * sitIn, 0, 0));
        foreR.quaternion.slerp(_qOverride, 0.92);
      }
    } else if (input.clawAction === 'idle_kick') {
      // Between waves: chambers his massive armored right boot back and punts a nearby corpse flying!
      const back = p < 0.34 ? smooth01(p / 0.34) : 0;
      const punt = p >= 0.34 && p < 0.66 ? smooth01((p - 0.34) / 0.24) : (p >= 0.66 ? 1 - smooth01((p - 0.66) / 0.34) : 0);
      if (thighL && thighR && shinL && shinR) {
        // Left leg stays planted; right leg swings back then boots powerfully forward
        _qOverride.setFromEuler(_euler.set(-0.14, 0, 0.08));
        thighL.quaternion.slerp(_qOverride, 0.85);
        _qOverride.setFromEuler(_euler.set(0.18, 0, 0));
        shinL.quaternion.slerp(_qOverride, 0.85);

        const rThighX = p < 0.34 ? 0.62 * back : 0.62 * (1 - punt) - 1.05 * punt;
        const rShinX = p < 0.34 ? 0.88 * back : 0.88 * (1 - punt) + 0.14 * punt;
        _qOverride.setFromEuler(_euler.set(rThighX, 0, -0.10));
        thighR.quaternion.slerp(_qOverride, 0.96);
        _qOverride.setFromEuler(_euler.set(rShinX, 0, 0));
        shinR.quaternion.slerp(_qOverride, 0.96);
      }
      if (spine) {
        _qOverride.setFromEuler(_euler.set(0.10 * back - 0.14 * punt, -0.16 * back + 0.26 * punt, 0.08 * punt));
        spine.quaternion.slerp(_qOverride, 0.88);
      }
      if (chest) {
        _qOverride.setFromEuler(_euler.set(0.08 * back - 0.12 * punt, -0.22 * back + 0.32 * punt, 0.06 * punt));
        chest.quaternion.slerp(_qOverride, 0.9);
      }
      if (upperL && foreL) {
        // Counter-balance swing of the left arm
        _qOverride.setFromEuler(_euler.set(-0.32 + 0.45 * punt, 0, 0.34));
        upperL.quaternion.slerp(_qOverride, 0.88);
        _qOverride.setFromEuler(_euler.set(-0.62, 0, 0));
        foreL.quaternion.slerp(_qOverride, 0.88);
      }
    } else if (input.clawAction === 'idle_clean') {
      // Between waves: lifts his siege claw up in front of his visor and scrapes/flexes gore off the talons!
      const raise = p < 0.16 ? smooth01(p / 0.16) : (p > 0.84 ? 1 - smooth01((p - 0.84) / 0.16) : 1);
      const inspectCycle = Math.sin(this.animTime * 5.2) * raise;
      const pickCycle = Math.sin(this.animTime * 9.5) * raise;
      if (spine) {
        _qOverride.setFromEuler(_euler.set(0.06 * raise, -0.12 * raise, 0));
        spine.quaternion.slerp(_qOverride, 0.82);
      }
      if (chest) {
        _qOverride.setFromEuler(_euler.set(0.08 * raise, -0.16 * raise, 0.04 * inspectCycle));
        chest.quaternion.slerp(_qOverride, 0.85);
      }
      if (head) {
        // Tilts helmet down and slightly left to inspect his talons closely
        _qOverride.setFromEuler(_euler.set(0.32 * raise, 0.30 * raise + 0.06 * inspectCycle, -0.12 * raise));
        head.quaternion.slerp(_qOverride, 0.92);
      }
      if (upperL && foreL) {
        _qOverride.setFromEuler(_euler.set(-1.18 * raise, 0.34 * raise, -0.18 * raise + 0.08 * inspectCycle));
        upperL.quaternion.slerp(_qOverride, 0.94);
        _qOverride.setFromEuler(_euler.set(-1.42 * raise + 0.10 * pickCycle, 0.25 * inspectCycle, 0.16 * raise));
        foreL.quaternion.slerp(_qOverride, 0.94);
      }
    }

    // Standard right-arm vulcan carry when not in a dedicated full-body heavy/taunt/melee stance
    if (!rightArmHandled && upperR && foreR) {
      // Heavy-gunner low-ready carry: upper arm slightly back, elbow bent forward so cannon angles menacingly ahead.
      // The cannon is two metres from elbow to muzzle, so the elbow is bent well up and held there firmly: at a full
      // charge the arm's swing must not dip the flash cage into the ground. To fire, the aim layer raises it from here.
      _qOverride.setFromEuler(_euler.set(-0.22, -0.05, -0.14));
      upperR.quaternion.slerp(_qOverride, 0.84);
      _qOverride.setFromEuler(_euler.set(-1.14, 0, 0));
      foreR.quaternion.slerp(_qOverride, 0.9);
    }

    // ---- Eye-beam stance. (The grab, the throw and the palm shots are the aim layer's: `applyAimLayer`.) ----
    if (!rightArmHandled && upperL && foreL) {
      switch (input.clawAction) {
        case 'roar': {
          // Spread arms wide & plant wide stance during twin red eye-beam charge & vaporization!
          const power = 0.55 + 0.45 * Math.sin(this.animTime * 22) * 0.15;
          _qOverride.setFromEuler(_euler.set(-0.62 * power, -0.38, 0.68));
          upperL.quaternion.slerp(_qOverride, 0.86);
          _qOverride.setFromEuler(_euler.set(-0.72, 0, 0));
          foreL.quaternion.slerp(_qOverride, 0.86);
          if (upperR && foreR) {
            _qOverride.setFromEuler(_euler.set(-0.45, 0.25, -0.58));
            upperR.quaternion.slerp(_qOverride, 0.82);
            _qOverride.setFromEuler(_euler.set(-0.68, 0, 0));
            foreR.quaternion.slerp(_qOverride, 0.82);
          }
          if (thighL && thighR && shinL && shinR) {
            this.legsPosed = true;
            _qOverride.setFromEuler(_euler.set(-0.20, 0, 0.14));
            thighL.quaternion.slerp(_qOverride, 0.68);
            _qOverride.setFromEuler(_euler.set(-0.18, 0, -0.14));
            thighR.quaternion.slerp(_qOverride, 0.68);
            _qOverride.setFromEuler(_euler.set(0.26, 0, 0));
            shinL.quaternion.slerp(_qOverride, 0.68);
            shinR.quaternion.slerp(_qOverride, 0.68);
          }
          break;
        }
        default:
          break;
      }
    }

    // ---- Left-arm Roman tower shield guard overlay (while advancing or firing right-arm vulcan with shield raised) ----
    const guardW = clamp(input.shieldGuard ?? 0, 0, 1);
    const guardAllowed =
      guardW > 0.01 &&
      input.clawAction !== 'shield_charge_windup' &&
      input.clawAction !== 'shield_charge' &&
      input.clawAction !== 'shield_bash' &&
      input.clawAction !== 'car_pickup' &&
      input.clawAction !== 'car_hold' &&
      input.clawAction !== 'car_throw_release' &&
      input.clawAction !== 'rocket_catch' &&
      input.clawAction !== 'rocket_return' &&
      input.clawAction !== 'jet_swat' &&
      input.clawAction !== 'idle_sit' &&
      input.clawAction !== 'idle_kick' &&
      input.clawAction !== 'idle_clean' &&
      input.clawAction !== 'leap_windup' &&
      input.clawAction !== 'leap_air' &&
      input.clawAction !== 'leap_slam' &&
      input.clawAction !== 'jugg_rip_lift' &&
      input.clawAction !== 'jugg_rip_tear';
    if (guardAllowed && upperL && foreL) {
      const impactJolt = clamp(input.shieldImpact ?? 0, 0, 1);
      // Raises left forearm vertically right across the glowing chest furnace while leaving right vulcan free to fire!
      _qOverride.setFromEuler(_euler.set(-0.96 + impactJolt * 0.08, 0.34, -0.44));
      upperL.quaternion.slerp(_qOverride, 0.92 * guardW);
      _qOverride.setFromEuler(_euler.set(-1.86 + impactJolt * 0.10, 0.06, 0.42));
      foreL.quaternion.slerp(_qOverride, 0.94 * guardW);
    }

    // Lock head stare onto eye-beam target during ocular incineration
    if (head && input.eyeRage > 0.15) {
      _qOverride.setFromEuler(_euler.set(clamp(-input.headPitch, -0.45, 0.45), clamp(input.headYaw, -0.75, 0.75), 0));
      head.quaternion.slerp(_qOverride, clamp(input.eyeRage, 0, 0.92));
    }
    if (chest && input.clawAction === 'roar') {
      _qOverride.setFromEuler(_euler.set(-0.16, 0, 0));
      chest.quaternion.slerp(_qOverride, 0.52);
    }
  }

  /** Releases the pooled baked `Character` cleanly when TIAMAT is disposed. */
  dispose(): void {
    this.disposed = true;
    if (this.char) {
      this.root.remove(this.char.root);
      (this.char as unknown as { release?: () => void }).release?.();
      this.char = null;
    }
    this.eyeFlareMat.dispose();
    this.furnaceMat.dispose();
    this.furnaceGroup.traverse(o => (o as THREE.Mesh).geometry?.dispose());
    this.heldRocketPlumeMat.dispose();
    this.heldRocketPlume.geometry.dispose();
    this.palmOrbMat.dispose();
    this.palmOrbGeo.dispose();
    this.shieldRig.dispose();
    this.root.remove(this.beltMesh);
    this.beltMesh.dispose();
    this.beltGeo.dispose();
    this.gearMat.dispose();
  }
}

/**
 * One link of the belt, built round its own origin: +Z along the belt, X across it (the cartridge's axis, nose to +X), Y
 * through its thickness. A ribbed chute hoop, the two spine tabs that join it to the next hoop, and inside it a 30 mm
 * round in its link.
 */
function buildBeltLink(): THREE.BufferGeometry {
  const b = new ModelBuilder();
  const w = BELT_WIDTH, t = 0.078, rib = 0.028;
  // Chute hoop: two flat bars and two side cheeks.
  for (const y of [-1, 1]) b.solid(chamferBox(w, 0.012, rib, 0.004), CHASSIS_MID, { at: [0, y * (t / 2), 0] });
  for (const x of [-1, 1]) b.solid(chamferBox(0.014, t + 0.012, rib, 0.004), CHASSIS_DARK, { at: [x * (w / 2 - 0.007), 0, 0] });
  // Spine tabs: they bridge the gap to the next hoop, so the chute reads as one flexing run.
  for (const x of [-1, 1]) b.box(0.007, 0.03, BELT_PITCH, CHASSIS_IRON, { at: [x * (w / 2 - 0.012), 0, 0] });
  // The round: brass case, rim, steel projectile with a dark nose band, and the link clip over the case.
  const across: readonly [number, number, number] = [0, 0, Math.PI / 2];
  b.cyl(0.0195, 0.0195, 0.108, 8, SHELL_BRASS, { at: [-0.026, 0, 0], rot: across });
  b.cyl(0.0225, 0.0225, 0.008, 8, '#8a6a2c', { at: [-0.082, 0, 0], rot: across });
  b.cyl(0.0185, 0.007, 0.056, 8, PISTON_STEEL, { at: [0.056, 0, 0], rot: across });
  b.cyl(0.0195, 0.0195, 0.007, 8, WAR_STRIPE_MAIN, { at: [0.03, 0, 0], rot: across });
  b.solid(chamferBox(0.06, 0.01, 0.046, 0.003), CHASSIS_IRON, { at: [-0.03, 0.021, 0] });
  const geo = b.solidGeometry();
  if (!geo) throw new Error('tiamat: empty belt link');
  return geo;
}
