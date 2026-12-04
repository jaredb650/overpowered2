/**
 * World-space tactical hands for manned emplacements.
 *
 * Reuses the game's first-person `Arm` skinned meshes (`src/weapons/viewmodels/arms.ts`) and `HANDS` finger
 * poses (`src/weapons/viewmodels/poses.ts`) so the player's own gloved hands visibly grip the mortar wheel/tube,
 * AA dual grips, and GL spade grips/ammo can from both manned first-person and close-up inspection views.
 *
 * One pair of arms is shared across all emplacements (at most one is manned at a time) = 2 draw calls total.
 *
 * The arms are only ever seen from the gunner's own eye, so they are placed like the weapon viewmodel's: the shoulders
 * sit in camera space, well under the frustum and out to the sides. The grips of a mount are further away than an arm
 * reaches: the arm is solved to a stand-in shoulder within reach on the line to the real one, then its upper arm is
 * turned and stretched back to the real shoulder, deep under the view. So the capped end of the sleeve never shows,
 * and the arms enter from the bottom corners however far the grips are.
 */
import * as THREE from 'three';
import { Arm, FORE_LEN, UPPER_LEN } from '../../weapons/viewmodels/arms';
import type { Kit } from '../../weapons/viewmodels/kit/kit';
import { HANDS } from '../../weapons/viewmodels/poses';
import type { EmplacementHandPose } from './types';

const _wristL = new THREE.Vector3();
const _wristR = new THREE.Vector3();
const _quatL = new THREE.Quaternion();
const _quatR = new THREE.Quaternion();
const _shL = new THREE.Vector3();
const _shR = new THREE.Vector3();
const _poleL = new THREE.Vector3();
const _poleR = new THREE.Vector3();
const _aim = new THREE.Vector3();
const _right = new THREE.Vector3();
const _camUp = new THREE.Vector3();

/** Shoulders in camera space (right, up, back), deeper and further back than the viewmodel's: the grips here are far. */
const SHOULDER_X = 0.4;
const SHOULDER_DOWN = 0.95;
const SHOULDER_BACK = 0.12;
/** Elbow bend direction in camera space (right, up, back), as the viewmodel's: out and down. */
const POLE_X = 0.7;
const POLE_DOWN = 0.75;
const POLE_BACK = 0.1;
const _blendPos = new THREE.Vector3();
const _blendQuat = new THREE.Quaternion();
const _reachL = new THREE.Vector3();
const _reachR = new THREE.Vector3();
const _d1 = new THREE.Vector3();
const _d2 = new THREE.Vector3();
const _turn = new THREE.Quaternion();
/** Under `Arm.solve`'s own reach (0.985 of the limb), so the solver never slides the stand-in shoulder itself. */
const REACH = (UPPER_LEN + FORE_LEN) * 0.97;

export interface ArmTargets {
  /** World-space gunner eye (the manned camera's position). */
  eye: THREE.Vector3;
  /** Camera yaw (0 = -Z). */
  yaw: number;
  /** Camera pitch (up positive). The shoulders follow the view, as the viewmodel's do. */
  pitch: number;
  /** Primary socket for left hand. */
  leftSocket: THREE.Object3D;
  /** Primary socket for right hand. */
  rightSocket: THREE.Object3D;
  /** Optional secondary left-hand socket blended by `leftAltBlend` (0..1), e.g. GL ammo can during reload. */
  leftAltSocket?: THREE.Object3D;
  leftAltBlend?: number;
  /** Optional secondary right-hand socket blended by `rightAltBlend` (0..1), e.g. mortar shell drop. */
  rightAltSocket?: THREE.Object3D;
  rightAltBlend?: number;
  leftPose: EmplacementHandPose;
  rightPose: EmplacementHandPose;
}

export class EmplacementArms {
  readonly root = new THREE.Group();
  private readonly armL: Arm | null = null;
  private readonly armR: Arm | null = null;
  private lastPoseL: EmplacementHandPose | null = null;
  private lastPoseR: EmplacementHandPose | null = null;

  constructor(kit: Kit, scene: THREE.Scene) {
    this.root.name = 'emplacement-arms';
    this.root.visible = false;
    // Arm(-1) allocates a small wrist screen canvas; skip in headless Node tests where `document` is absent.
    if (typeof document !== 'undefined') {
      this.armR = new Arm(kit, 1);
      this.armL = new Arm(kit, -1);
      this.armR.mesh.frustumCulled = false;
      this.armL.mesh.frustumCulled = false;
      this.paintWristScreen();
      this.root.add(this.armR.mesh, this.armL.mesh);
    }
    scene.add(this.root);
  }

  private paintWristScreen(): void {
    const scr = this.armL?.screen;
    if (!scr) return;
    const { g, canvas, texture } = scr;
    g.fillStyle = '#06141a';
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.strokeStyle = '#39e0ff';
    g.lineWidth = 4;
    g.strokeRect(8, 8, canvas.width - 16, canvas.height - 16);
    g.fillStyle = '#39e0ff';
    g.font = 'bold 26px monospace';
    g.fillText('MOUNT', 26, 52);
    g.fillStyle = '#ffae3a';
    g.font = 'bold 22px monospace';
    g.fillText('LINK OK', 24, 92);
    texture.needsUpdate = true;
  }

  hide(): void {
    this.root.visible = false;
  }

  /** Solves both arms directly to the emplacement's live control sockets in world space. */
  update(t: ArmTargets): void {
    if (!this.armL || !this.armR) return;
    this.root.visible = true;

    const sy = Math.sin(t.yaw);
    const cy = Math.cos(t.yaw);
    const sp = Math.sin(t.pitch);
    const cp = Math.cos(t.pitch);
    _aim.set(-sy * cp, sp, -cy * cp);
    _right.set(cy, 0, -sy);
    _camUp.crossVectors(_right, _aim);

    // Camera space -> world: x along `_right`, y along `_camUp`, back along `-_aim`.
    _shL.copy(t.eye).addScaledVector(_right, -SHOULDER_X).addScaledVector(_camUp, -SHOULDER_DOWN).addScaledVector(_aim, -SHOULDER_BACK);
    _shR.copy(t.eye).addScaledVector(_right, SHOULDER_X).addScaledVector(_camUp, -SHOULDER_DOWN).addScaledVector(_aim, -SHOULDER_BACK);
    _poleL.set(0, 0, 0).addScaledVector(_right, -POLE_X).addScaledVector(_camUp, -POLE_DOWN).addScaledVector(_aim, -POLE_BACK).normalize();
    _poleR.set(0, 0, 0).addScaledVector(_right, POLE_X).addScaledVector(_camUp, -POLE_DOWN).addScaledVector(_aim, -POLE_BACK).normalize();

    t.leftSocket.getWorldPosition(_wristL);
    t.leftSocket.getWorldQuaternion(_quatL);
    const lb = t.leftAltBlend ?? 0;
    if (t.leftAltSocket && lb > 0.001) {
      t.leftAltSocket.getWorldPosition(_blendPos);
      t.leftAltSocket.getWorldQuaternion(_blendQuat);
      _wristL.lerp(_blendPos, lb);
      _quatL.slerp(_blendQuat, lb);
    }

    t.rightSocket.getWorldPosition(_wristR);
    t.rightSocket.getWorldQuaternion(_quatR);
    const rb = t.rightAltBlend ?? 0;
    if (t.rightAltSocket && rb > 0.001) {
      t.rightAltSocket.getWorldPosition(_blendPos);
      t.rightAltSocket.getWorldQuaternion(_blendQuat);
      _wristR.lerp(_blendPos, rb);
      _quatR.slerp(_blendQuat, rb);
    }

    if (this.lastPoseL !== t.leftPose) {
      this.armL.pose.set(HANDS[t.leftPose]);
      this.armL.applyPose();
      this.lastPoseL = t.leftPose;
    }
    if (this.lastPoseR !== t.rightPose) {
      this.armR.pose.set(HANDS[t.rightPose]);
      this.armR.applyPose();
      this.lastPoseR = t.rightPose;
    }

    this.solveLong(this.armL, _wristL, _quatL, _shL, _poleL, lb > 0.2 ? 0.15 : 0.6, _reachL);
    this.solveLong(this.armR, _wristR, _quatR, _shR, _poleR, rb > 0.2 ? 0.15 : 0.6, _reachR);
    this.armL.mesh.updateMatrixWorld(true);
    this.armR.mesh.updateMatrixWorld(true);
  }

  /** Two-bone IK to a far shoulder: solve to a stand-in in reach, then stretch the upper arm back to `shoulder`. */
  private solveLong(
    arm: Arm,
    wrist: THREE.Vector3,
    wristQ: THREE.Quaternion,
    shoulder: THREE.Vector3,
    pole: THREE.Vector3,
    relief: number,
    near: THREE.Vector3,
  ): void {
    const upper = arm.bones[0]!;
    upper.scale.set(1, 1, 1);
    const d = wrist.distanceTo(shoulder);
    if (d <= REACH) {
      arm.solve(wrist, wristQ, shoulder, pole, relief);
      return;
    }
    near.copy(shoulder).sub(wrist).multiplyScalar(REACH / d).add(wrist);
    arm.solve(wrist, wristQ, near, pole, relief);
    // The upper bone sits at the elbow with its +Z back up the limb: turn it onto the real shoulder and stretch it there.
    _d1.subVectors(near, upper.position).normalize();
    _d2.subVectors(shoulder, upper.position);
    const len = _d2.length();
    _d2.multiplyScalar(1 / len);
    _turn.setFromUnitVectors(_d1, _d2);
    upper.quaternion.premultiply(_turn);
    upper.scale.z = Math.max(1, len / UPPER_LEN);
  }

  dispose(): void {
    this.root.removeFromParent();
    this.armL?.screen?.texture.dispose();
    this.root.traverse(o => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.geometry) m.geometry.dispose();
    });
  }
}
