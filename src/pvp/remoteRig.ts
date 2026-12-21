/** Procedural skeleton for the instanced PvP armour. Targets and poles are in metres in the unrotated player's frame.
 * Solve once into scratch, then write the world matrices directly into the team's instance buffers. */
import * as THREE from 'three';
import { Limb } from '../characters/animation/ik';
import type { RemotePvpPlayer, PvpWeaponShape } from './hitboxes';
import type { RemoteMotion } from './remoteMotion';

const { lerp, smoothstep } = THREE.MathUtils;
type Part = 'pelvis' | 'torso' | 'chest' | 'helmet' | 'visor' | 'pad' | 'stripe' | 'limbUpper' | 'limbLower' | 'glove' | 'boot' | 'joint';
type Parts = Record<Part, THREE.InstancedMesh>;
const world = new THREE.Matrix4(), local = new THREE.Matrix4(), matrix = new THREE.Matrix4();
const identity = new THREE.Quaternion(), twist = new THREE.Quaternion(), chest = new THREE.Quaternion();
const orientation = new THREE.Quaternion(), rotation = new THREE.Euler(0, 0, 0, 'YXZ');
const hips = new THREE.Vector3(), shoulder = new THREE.Vector3(), right = new THREE.Vector3(), left = new THREE.Vector3();
const origin = new THREE.Vector3(), target = new THREE.Vector3(), pole = new THREE.Vector3(), delta = new THREE.Vector3();
const grip = new THREE.Vector3(), offhand = new THREE.Vector3(), weaponQ = new THREE.Quaternion();
const scale = new THREE.Vector3(), unit = new THREE.Vector3(1, 1, 1);
const fallbackSupport = new THREE.Vector3();

function chain(length: number, lower: number): Limb {
  const a = new THREE.Bone(), b = new THREE.Bone(), c = new THREE.Bone();
  b.position.y = -length;
  c.position.y = -lower;
  return new Limb(a, b, c, new THREE.Vector3(0, 0, 1));
}

const leg = chain(0.44, 0.43), arm = chain(0.31, 0.28);
const PALM = 0.067;
const reach = (arm.l1 + arm.l2 + PALM) * 0.998;

function write(mesh: THREE.InstancedMesh, i: number, pos: THREE.Vector3, q: THREE.Quaternion, s = unit): void {
  mesh.setMatrixAt(i, matrix.multiplyMatrices(world, local.compose(pos, q, s)));
}

function solve(m: Parts, i: number, limb: Limb, start: THREE.Vector3, end: THREE.Vector3, bend: THREE.Vector3): void {
  const hand = limb === arm;
  limb.solve(start, identity, end, bend, hand ? PALM : 0);
  const radius = hand ? 0.91 : 1.23;
  write(m.limbUpper, i, start, limb.a.quaternion, scale.set(radius, limb.l1, radius));
  write(m.limbLower, i, limb.joint, limb.lowerQ, scale.set(radius, limb.l2, radius));
  write(m.joint, i, limb.joint, identity, scale.setScalar(radius));
}

/** Alternate a linear planted step with a bent-knee recovery. The trailing heel lifts first, then the toes clear. */
function feet(m: Parts, body: number, a: RemoteMotion): void {
  const airborne = a.air * (1 - Math.abs(a.wall));
  const strafe = a.lateral * a.gait;
  const lead = a.variant % 2 ? -1 : 1;
  for (let i = 0; i < 2; i++) {
    const side = i ? 1 : -1;
    const phase = (a.phase / (2 * Math.PI) + i * 0.5) % 1;
    const contact = 0.5 - 0.17 * a.gait;
    const swing = Math.max(0, (phase - contact) / (1 - contact));
    const step = (swing ? -Math.cos(swing * Math.PI) : 1 - 2 * phase / contact) * a.gait;
    const lift = Math.sin(swing * Math.PI) * a.gait;
    const planted = side * (0.17 + 0.065 * a.crouch + 0.04 * a.guard);
    const advance = side === lead ? 0.16 * a.drive : -0.08 * a.load;
    const x = planted + step * a.lateral * 0.18 + side * Math.abs(strafe) * 0.055;
    const y = 0.096 + lift * (0.205 - 0.11 * a.crouch) + Math.abs(a.wall) * 0.09;
    const z = side * (0.075 + 0.07 * a.guard) - step * a.forward * (0.36 - a.crouch * 0.14) - advance;
    origin.set(0.118 * side, -0.02, 0).applyQuaternion(twist).add(hips);
    target.set(x, y, z);
    // Tuck the leading knee on ascent, extend for the landing. A wall run keeps cycling against the wall.
    const tuck = 0.55 + 0.4 * a.rise;
    target.lerp(delta.set(side * 0.19, 0.14 + tuck * (i ? 0.18 : 0.36), (i ? 0.32 : -0.24) * tuck), airborne);
    target.lerp(delta.set(side * 0.2, i ? 0.115 : 0.14, i ? -0.46 : -0.83), a.slide);
    let toe = -0.65 * lift + 0.18 * Math.max(step * a.forward, 0) - airborne * (i ? 0.7 : 0.28) + a.slide * (i ? 0.18 : 0.94);
    if (i) {
      target.lerp(delta.set(0.145, hips.y - 0.19, -0.26), a.chamber);
      target.lerp(delta.set(0.065, hips.y + 0.18, -0.91), a.kick);
      toe = lerp(toe, 0.2, a.chamber) + 1.15 * a.kick;
    }
    pole.set(side * (0.21 + a.crouch * 0.6) + 0.35 * strafe, 0.35 + a.slide + (i ? a.chamber : 0), -1);
    solve(m, body * 4 + i, leg, origin, target, pole);
    orientation.setFromEuler(rotation.set(toe, -side * 0.15 - 0.3 * strafe + 0.28 * a.kick, 0));
    write(m.boot, body * 2 + i, leg.end, orientation);
  }
}

/** Move the weapon as a rigid unit into the overlap of the two reach spheres. Neither hand slides along a grip. */
function constrain(hand: THREE.Vector3, socket: THREE.Vector3, paired: boolean): void {
  delta.subVectors(hand, socket);
  if (delta.lengthSq() <= reach * reach) return;
  delta.multiplyScalar(reach / delta.length() - 1);
  if (paired) {
    grip.add(delta);
    offhand.add(delta);
  } else hand.add(delta);
}

function gun(a: RemoteMotion, shape: PvpWeaponShape, pitch: number, bob: number, support: THREE.Vector3 | null): void {
  const pistol = shape === 'pistol', heavy = shape === 'heavy';
  const ads = a.ads * (1 - a.draw);
  const reload = a.reload, t = a.reloadProgress;
  const draw = smoothstep(a.draw, 0, 1);
  const recoil = a.recoil * (shape === 'shotgun' || heavy ? 1.3 : pistol ? 1.05 : 0.72);
  const low = 0.36 * draw + 0.11 * a.chamber + 0.04 * a.landing;
  // Pitch about the shoulder line, so aiming steeply cannot lift the stock clear of the body.
  weaponQ.setFromEuler(rotation.set(pitch, 0, 0));
  grip.set(
    lerp(0.145, 0.067, ads) + 0.1 * draw + 0.055 * a.chamber - 0.04 * reload,
    lerp(heavy ? -0.21 : -0.155, 0.07, ads) - low + bob * (1 - ads) + recoil * 0.018,
    -(pistol ? 0.425 + ads * 0.095 : 0.31 + 0.025 * ads) + 0.07 * reload + 0.055 * recoil + 0.105 * draw,
  ).applyQuaternion(weaponQ).add(shoulder);
  weaponQ.setFromEuler(rotation.set(pitch + recoil * (pistol ? 0.17 : 0.077) + 0.33 * reload - 0.89 * draw - a.chamber * 0.24,
    0.31 * reload - 0.16 * draw, 0));
  offhand.copy(support ?? (pistol ? fallbackSupport.set(-0.068, -0.017, 0.015) : fallbackSupport.set(-0.047, 0.028, -0.245)))
    .applyQuaternion(weaponQ).add(grip);
  // Release the fore-end, pull down to the belt, seat the reload, then catch the weapon on the way back up.
  if (reload > 0.001) {
    const release = a.shell ? 1 : smoothstep(t, 0.02, 0.15) * (1 - smoothstep(t, 0.76, 0.97));
    const belt = smoothstep(t, 0.18, 0.39) * (1 - smoothstep(t, 0.43, 0.67));
    const seat = smoothstep(t, 0.63, 0.69) * (1 - smoothstep(t, 0.69, 0.76));
    target.set(-0.06, -0.11 + 0.06 * seat, pistol ? 0 : -0.145).applyQuaternion(weaponQ).add(grip);
    target.lerp(delta.set(-0.255, 0.018, -0.18).add(hips), a.shell ? 0.48 * belt : belt);
    offhand.lerp(target, reload * release);
  }
}

function melee(a: RemoteMotion, pitch: number, bob: number, support: THREE.Vector3 | null): void {
  const { load, drive, follow, guard, variant, action, weapon } = a;
  const side = variant % 2 ? 1 : -1;
  const thrust = action === 'lunge' || ((weapon === 'knife' || weapon === 'baton') && action === 'heavy');
  const heavy = action === 'heavy' && !thrust;
  const chop = heavy || variant % 3 === 0;
  const two = weapon === 'sword' || weapon === 'greatsword' || weapon === 'shovel';
  const arc = thrust ? 0 : side * (load - follow);
  const draw = smoothstep(a.draw, 0, 1);
  const angle = lerp(0.95, 0.32, guard) * (1 - drive) + (chop ? 0.85 : 0.22) * load
    - (chop ? 1.04 : 0.86) * follow - 1.55 * draw;
  const yaw = lerp(-0.29, 1.35, guard) * (1 - drive) - arc * (chop ? 0.8 : 1.37) + 0.13 * drive;
  weaponQ.setFromEuler(rotation.set(angle + pitch, yaw, 0));
  grip.set(
    (two ? 0.105 : 0.24) * (1 - drive) + 0.21 * arc + (two ? 0.13 : 0.035) * guard,
    -0.13 + 0.22 * guard + (heavy ? 0.47 : chop ? 0.28 : 0.1) * load + 0.135 * drive - 0.125 * follow + bob - draw * 0.29 - 0.1 * a.chamber,
    -0.355 + (two ? 0.055 : 0.145) * load - (thrust ? 0.32 : 0.213) * drive + 0.13 * draw,
  ).applyAxisAngle(X, pitch).add(shoulder);
  if (support || two) offhand.copy(support ?? fallbackSupport.set(-0.035, 0, 0.138)).applyQuaternion(weaponQ).add(grip);
  else offhand.set(-0.215 - 0.16 * drive, 0.021 + guard * 0.115 - drive * 0.12, -0.37 + drive * 0.23).add(shoulder);
}

const X = new THREE.Vector3(1, 0, 0);
function fists(a: RemoteMotion, pitch: number, bob: number): void {
  const hook = a.action === 'heavy', cross = a.variant % 2 === 0;
  const high = hook && a.variant % 3 === 0;
  const { drive, follow, guard, load } = a;
  for (let i = 0; i < 2; i++) {
    const side = i ? 1 : -1;
    const hand = i ? grip : offhand;
    hand.set(side * (0.183 - guard * 0.078), (i ? 0.055 : 0.012) + guard * 0.09 + bob - 0.29 * a.draw,
      (i ? -0.275 : -0.355) + 0.055 * guard);
    if (!!i === cross) {
      hand.x += side * ((hook ? 0.237 : 0.074) * load - 0.138 * drive - (hook ? 0.265 : 0.047) * follow);
      hand.y += (high ? -0.32 : -0.066) * load + (high ? 0.21 : 0.075) * drive + (high ? 0.15 : -0.045) * follow;
      hand.z += 0.095 * load - (hook ? 0.315 : 0.455) * drive - 0.045 * follow;
    } else {
      hand.y += 0.076 * drive;
      hand.z += 0.075 * drive;
    }
    hand.applyAxisAngle(X, pitch).add(shoulder);
  }
  weaponQ.identity();
}

/** The weapon matrix and chest are returned in world space through the supplied reusable outputs. */
export function poseRemote(p: RemotePvpPlayer, m: Parts, body: number, time: number, shape: PvpWeaponShape,
  support: THREE.Vector3 | null, weapon: THREE.Matrix4, chestWorld: THREE.Matrix4, leftWeapon: THREE.Matrix4 | null = null): void {
  const a = p.motion;
  const { slide, crouch, guard, landing, load, drive, follow, kick } = a;
  const unarmed = !a.weapon || a.weapon === 'fists';
  const blade = shape === 'blade';
  const side = (a.variant % 2 ? 1 : -1) * (unarmed ? -1 : 1);
  const sway = Math.sin(a.phase) * a.gait;
  const stride = Math.cos(a.phase) * a.gait;
  const breath = Math.sin(time * 2.67 + p.slot * 2.3) * (1 - a.gait) * (1 - a.ads);
  const bob = 0.011 * breath + 0.018 * a.gait * Math.sin(2 * a.phase);
  const turn = side * ((unarmed ? 0.59 : 0.35) * drive - 0.32 * load + 0.31 * follow);
  const roll = -0.082 * a.lateral * a.gait + 0.24 * a.wall + 0.079 * kick - 0.055 * side * drive;
  world.makeRotationY(p.yaw).setPosition(p.position);
  hips.set(0.031 * sway - 0.065 * a.chamber, 0.93 - 0.505 * crouch - 0.63 * slide
    - (1 - slide) * (0.039 * stride * stride + 0.105 * landing + 0.045 * guard + 0.045 * load + 0.032 * drive),
    0.025 * crouch + 0.027 * slide - 0.07 * drive + 0.038 * load);
  twist.setFromEuler(rotation.set(0, 0.24 * stride * a.forward - 0.28 * a.lateral * a.gait + turn * 0.52 + kick * 0.44, 0.042 * sway));
  write(m.pelvis, body, hips, twist);
  feet(m, body, a);

  const pitch = THREE.MathUtils.clamp(p.pitch, -1.35, 1.35);
  const lean = -0.055 - 0.51 * crouch + 0.95 * slide - 0.11 * a.gait * a.forward - 0.1 * landing
    + pitch * (1 - slide) * 0.17 + 0.22 * kick - 0.11 * drive + 0.07 * load + a.recoil * 0.033;
  const yaw = (blade ? 0 : -0.22) - 0.107 * stride + turn + 0.2 * kick - 0.13 * a.reload;
  chest.setFromEuler(rotation.set(lean, yaw, roll));
  origin.copy(hips);
  origin.y += 0.02 + 0.005 * breath;
  write(m.torso, body, origin, chest);
  chestWorld.copy(matrix);
  write(m.chest, body, target.set(0, 0.31, -0.145).applyQuaternion(chest).add(origin), chest);
  target.set(0, 0.47, 0).applyQuaternion(chest).add(origin);
  // Turn the head about its centre. Counter the body's twist so the visor still tracks the aim.
  orientation.setFromEuler(rotation.set(pitch * 0.72 - 0.11 * a.reload - 0.08 * guard - 0.12 * slide, 0, roll * 0.54));
  target.y += 0.145;
  target.sub(delta.set(0, 0.145, 0).applyQuaternion(orientation));
  write(m.helmet, body, target, orientation);
  write(m.visor, body, target, orientation);
  shoulder.set(0, 0.41, 0).applyQuaternion(chest).add(origin);
  right.set(0.263, 0, 0).applyQuaternion(chest).add(shoulder);
  left.set(-0.263, 0, 0).applyQuaternion(chest).add(shoulder);

  if (leftWeapon) {
    // Independent wrists keep the idle barrel steady while the other recoils.
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1;
      const hand = i ? grip : offhand;
      const recoil = i ? a.recoil : a.leftRecoil;
      const lower = smoothstep(a.draw, 0, 1) + 0.3 * a.chamber;
      const reload = a.reload;
      hand.set(side * (0.22 + 0.05 * reload + 0.06 * lower), -0.14 + 0.08 * a.ads - 0.3 * lower + bob,
        -0.465 + 0.11 * lower + 0.065 * recoil + 0.14 * reload).applyAxisAngle(X, pitch).add(shoulder);
      constrain(hand, i ? right : left, false);
      weaponQ.setFromEuler(rotation.set(pitch + 0.18 * recoil + 0.53 * reload - 0.87 * lower, side * 0.025, side * 0.63 * reload));
      if (!i) leftWeapon.multiplyMatrices(world, local.compose(hand, weaponQ, unit));
    }
  } else if (unarmed) fists(a, pitch, bob);
  else if (blade) melee(a, pitch, bob, support);
  else gun(a, shape, pitch, bob, support);
  if (!unarmed && !leftWeapon) {
    const paired = !blade || !!support || a.weapon === 'sword' || a.weapon === 'greatsword' || a.weapon === 'shovel';
    constrain(grip, right, paired);
    if (paired) constrain(offhand, left, true);
  }
  weapon.multiplyMatrices(world, local.compose(grip, weaponQ, unit));
  for (let i = 0; i < 2; i++) {
    const sign = i ? 1 : -1;
    const start = i ? right : left;
    const hand = i ? grip : offhand;
    const index = body * 2 + i;
    pole.set(sign * (0.55 + 0.48 * load + 0.23 * guard), -1, 0.48).applyQuaternion(chest);
    solve(m, body * 4 + 2 + i, arm, start, hand, pole);
    // Follow the end of the solved forearm through the wrist into the palm. Free fists can extend to full reach.
    target.subVectors(arm.end, arm.joint).setLength(PALM).add(arm.end);
    write(m.glove, index, target, arm.lowerQ);
    orientation.setFromEuler(rotation.set(0, 0, -0.32 * sign)).premultiply(chest);
    write(m.pad, index, start, orientation);
    write(m.stripe, index, start, orientation);
  }
}
