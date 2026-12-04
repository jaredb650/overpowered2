/**
 * World-space tactical hands for manned emplacements.
 *
 * Reuses the game's first-person `Arm` skinned meshes (`src/weapons/viewmodels/arms.ts`) and `HANDS` finger
 * poses (`src/weapons/viewmodels/poses.ts`) so the player's own gloved hands visibly grip the mortar wheel/tube,
 * AA dual grips, and GL spade grips/ammo can from both manned first-person and close-up inspection views.
 *
 * One pair of arms is shared across all emplacements (at most one is manned at a time) = 2 draw calls total.
 */
import * as THREE from 'three';
import { Arm } from '../../weapons/viewmodels/arms';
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
const _fwd = new THREE.Vector3();
const _right = new THREE.Vector3();
const _blendPos = new THREE.Vector3();
const _blendQuat = new THREE.Quaternion();

export interface ArmTargets {
  /** World-space gunner eye/head anchor used to place realistic shoulders behind the controls. */
  eye: THREE.Vector3;
  /** Gunner facing yaw (0 = -Z). */
  yaw: number;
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
  /** Shoulder drop below eye (default 0.24 m). */
  shoulderDrop?: number;
  /** Shoulder offset backward behind eye (default 0.04 m). */
  shoulderBack?: number;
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
    _fwd.set(-sy, 0, -cy);
    _right.set(cy, 0, -sy);

    const drop = t.shoulderDrop ?? 0.24;
    const back = t.shoulderBack ?? 0.04;
    const halfShoulder = 0.22;

    _shL.copy(t.eye).addScaledVector(_right, -halfShoulder).addScaledVector(_fwd, -back);
    _shL.y -= drop;
    _shR.copy(t.eye).addScaledVector(_right, halfShoulder).addScaledVector(_fwd, -back);
    _shR.y -= drop;

    _poleL.set(-_right.x * 0.65 - _fwd.x * 0.2, -0.75, -_right.z * 0.65 - _fwd.z * 0.2).normalize();
    _poleR.set(_right.x * 0.65 - _fwd.x * 0.2, -0.75, _right.z * 0.65 - _fwd.z * 0.2).normalize();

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

    this.armL.solve(_wristL, _quatL, _shL, _poleL, lb > 0.2 ? 0.15 : 0.6);
    this.armR.solve(_wristR, _quatR, _shR, _poleR, rb > 0.2 ? 0.15 : 0.6);
    this.armL.mesh.updateMatrixWorld(true);
    this.armR.mesh.updateMatrixWorld(true);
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
