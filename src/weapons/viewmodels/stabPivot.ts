import * as THREE from 'three';

const ray = new THREE.Vector3();
const turn = new THREE.Quaternion();

/** Lever the grip around the exposed end of a buried blade. The rig rebuilds the pose each frame. */
export class StabPivot {
  private readonly contact = new THREE.Vector3();
  private readonly initial = new THREE.Vector3();

  begin(point: THREE.Vector3, camera: THREE.Camera): void {
    // Track the original world point so the victim's hit reaction doesn't count as player movement.
    this.contact.copy(point);
    this.initial.copy(point).applyMatrix4(camera.matrixWorldInverse).normalize();
  }

  /** Returns lateral drift of the sightline so the rig can allow for the player's reach. */
  apply(gun: THREE.Object3D, camera: THREE.Camera, cut: number, weight: number): number {
    ray.copy(this.contact).applyMatrix4(camera.matrixWorldInverse);
    if (ray.z >= -0.05 || weight <= 0) return 0;
    ray.normalize().sub(this.initial);
    const drift = Math.hypot(ray.x, ray.y);
    if (drift < 1e-5) return 0;
    // As the wound drifts left, the grip stays to its right. Limit the lever to nine degrees.
    ray.set(ray.y / drift, -ray.x / drift, 0);
    turn.setFromAxisAngle(ray, Math.min(drift * 1.4, Math.PI / 20) * weight);
    const pivot = ray.set(0, 0, cut).applyQuaternion(gun.quaternion).add(gun.position);
    gun.quaternion.premultiply(turn);
    gun.position.sub(pivot).applyQuaternion(turn).add(pivot);
    return drift;
  }
}
