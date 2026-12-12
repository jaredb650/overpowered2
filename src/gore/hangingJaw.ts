import * as THREE from 'three';
import type { FaceFit } from '../core/contracts';
import { hingedJawGeometry, jawJoint } from './faceParts';
import { Soup, tissue, tube } from './stumps/kit';

const V = THREE.Vector3;
const clamp = THREE.MathUtils.clamp;
const anchor = new V(), speed = new V(), load = new V(), end = new V(), free = new V();
const rotation = new THREE.Quaternion(), euler = new THREE.Euler();
const tick = 1 / 120;

export interface JawPose { pitch: number; roll: number }

export function jawSupport(out: THREE.Vector3, fit: FaceFit, side: number): THREE.Vector3 {
  const s = fit.scale;
  return out.set(side * 0.054 * s, fit.mouthY + 0.044 * s, fit.mouthZ - 0.078 * s);
}

/** The joint is pulled forward on a fan of fibres from just under the cheek.
 * All strands converge at the rotating origin of the branch. */
function hinge(fit: FaceFit, side: number, pivot: THREE.Vector3): THREE.BufferGeometry {
  const soup = new Soup(), s = fit.scale;
  const root = jawSupport(new V(), fit, side);
  for (let i = -2; i <= 2; i++) {
    const start = root.clone().add(new V(0, i * 0.006 * s, i * 0.004 * s));
    const path = Array.from({ length: 7 }, (_, k) => {
      const p = start.clone().lerp(pivot, k / 6);
      const bow = s * Math.sin(k * Math.PI / 6);
      p.x += side * bow * (0.006 + 0.002 * i);
      p.y -= bow * (0.004 + 0.001 * i * i);
      return p;
    });
    tube(soup, path, (_, t) => s * (i === 0 ? 0.01 : i === 2 ? 0.0018 : 0.004) * (1 - 0.53 * Math.sin(Math.PI * t)),
      (_, o) => (i === 2 ? tissue.cord(o) : tissue.muscle(o)).blood(0.37), { sides: 6 });
  }
  const g = soup.geometry();
  g.setAttribute('aRest', g.getAttribute('position').clone());
  return g;
}

/** One ascending branch stays on the head. The other can swing across the
 * neck as the head rolls. Keep the mesh origin at the joint at every pose. */
export class HangingJaw {
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
  private readonly ligament: THREE.Mesh;
  private readonly previous = new V();
  private readonly velocity = new V();
  private readonly chin: THREE.Vector3;
  private readonly loose: THREE.Vector3;
  private pitch: number;
  private roll: number;
  private opening: number;
  private swing: number;
  private carry = 0;

  constructor(readonly side: number, fit: FaceFit, teeth: number, private readonly pull: number,
    mat: THREE.Material, parent: THREE.Group, pose?: JawPose) {
    const s = fit.scale;
    this.mesh = new THREE.Mesh(hingedJawGeometry(side, teeth), mat);
    this.mesh.name = 'wound:hinged-jaw';
    this.mesh.position.set(side * 0.044 * s, fit.mouthY + (0.009 - 0.009 * pull) * s, fit.mouthZ - 0.007 * s);
    this.mesh.scale.setScalar(s);
    this.ligament = new THREE.Mesh(hinge(fit, side, this.mesh.position), mat);
    this.ligament.name = 'wound:jaw-hinge';
    parent.add(this.mesh, this.ligament);
    this.previous.copy(this.mesh.position).applyMatrix4(parent.matrixWorld);
    this.chin = new V(0, -0.031, 0.044).sub(jawJoint(side)).multiplyScalar(s);
    this.loose = jawJoint(-side).sub(jawJoint(side)).multiplyScalar(s);
    this.pitch = pose?.pitch ?? -0.06;
    this.roll = pose?.roll ?? 0.12;
    this.opening = pose ? 0 : 3 + 4 * pull;
    this.swing = pose ? 0 : 7 + 5 * pull;
    this.draw();
  }

  snapshot(): JawPose {
    return { pitch: this.pitch, roll: this.roll };
  }

  private draw(): void {
    // Turn the loose end forward rather than letting it cross through the neck.
    this.mesh.quaternion.setFromEuler(euler.set(this.pitch, this.side * (-0.36 + 0.20 * this.pull), this.side * this.roll, 'YXZ'));
  }

  update(matrix: THREE.Matrix4, dt: number, floor: number): void {
    if (dt <= 0) return;
    anchor.copy(this.mesh.position).applyMatrix4(matrix);
    speed.subVectors(anchor, this.previous);
    if (dt > 0.15 || speed.lengthSq() > 0.16) {
      speed.setScalar(0);
      this.velocity.setScalar(0);
      this.swing = this.opening = 0;
    }
    speed.divideScalar(dt);
    this.previous.copy(anchor);
    rotation.setFromRotationMatrix(matrix);
    load.subVectors(this.velocity, speed).divideScalar(dt).clampLength(0, 36);
    load.y -= 9.81;
    this.velocity.copy(speed);
    load.applyQuaternion(rotation.invert());
    rotation.invert();
    this.carry += Math.min(dt, 0.066);
    while (this.carry >= tick) {
      this.carry -= tick;
      // Torque from local gravity and head acceleration on the two lever arms.
      const pitchTorque = -Math.cos(this.pitch) * load.y - Math.sin(this.pitch) * load.z;
      const rollTorque = -Math.cos(this.roll) * load.y + this.side * Math.sin(this.roll) * load.x;
      this.opening += (pitchTorque * 2.9 - 81 * (this.pitch + 0.52 + 0.08 * this.pull) - this.opening * 6) * tick;
      this.swing += (rollTorque * 7.6 - 53 * (this.roll - 0.16 - 0.26 * this.pull) - this.swing * 6.8) * tick;
      this.pitch += clamp(this.opening, -13, 13) * tick;
      this.roll += clamp(this.swing, -14, 14) * tick;
      if (this.pitch < -0.62 || this.pitch > 0.23) this.opening *= -0.23;
      if (this.roll < 0.07 || this.roll > 1.35) this.swing *= -0.24;
      this.pitch = clamp(this.pitch, -0.62, 0.23);
      this.roll = clamp(this.roll, 0.07, 1.35);
      this.draw();
      if (anchor.y - floor < 0.16) {
        end.copy(this.chin).applyQuaternion(this.mesh.quaternion).applyQuaternion(rotation);
        free.copy(this.loose).applyQuaternion(this.mesh.quaternion).applyQuaternion(rotation);
        const depth = floor + 0.008 - anchor.y - Math.min(end.y, free.y);
        if (depth > 0) {
          this.swing *= 0.45;
          this.opening *= 0.45;
          this.roll = clamp(this.roll + load.y * depth * 0.46, 0.07, 1.35);
          this.pitch = clamp(this.pitch + load.y * depth * 0.32, -0.62, 0.23);
          this.draw();
        }
      }
    }
  }

  /** Return the moving geometry's original local origin for the loose chunk. */
  release(position: THREE.Vector3, orientation: THREE.Quaternion, velocity: THREE.Vector3): void {
    this.mesh.updateWorldMatrix(true, false);
    position.copy(jawJoint(this.side)).negate().applyMatrix4(this.mesh.matrixWorld);
    this.mesh.getWorldQuaternion(orientation);
    velocity.add(end.copy(this.velocity).clampLength(0, 3));
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.ligament.removeFromParent();
    this.ligament.geometry.dispose();
  }
}
