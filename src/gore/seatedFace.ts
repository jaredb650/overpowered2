/** The jaw and eyes still seated in the head, before a hanging or loose
 * piece takes over. All loads are head-local. No collision or aim data. */
import * as THREE from 'three';
import { FacePart } from '../characters/anatomy/build';
import { GAPE, type FacePose } from '../characters/anatomy/teeth';
import type { CharacterInstance, FaceFit } from '../core/contracts';

const { clamp, smoothstep } = THREE.MathUtils;
const anchor = new THREE.Vector3(), speed = new THREE.Vector3(), load = new THREE.Vector3();
const inverse = new THREE.Quaternion(), rotation = new THREE.Matrix4();
const jaw = 1 << FacePart.jaw, left = 1 << FacePart.leftEye, right = 1 << FacePart.rightEye;
const all = jaw | left | right;

class Socket extends THREE.Vector2 {
  readonly rate = new THREE.Vector2();

  step(h: number): void {
    this.rate.addScaledVector(this, -900 * h).multiplyScalar(1 - 18 * h);
    this.addScaledVector(this.rate, h).clampLength(0, 0.23);
  }

  rest(): void {
    this.setScalar(0);
    this.rate.setScalar(0);
  }
}

/** The covering in front of the mouth is much deeper on a Trooper
 * than on an uncovered face. Measure distance to the fitted face behind
 * the contact. A second contact adds momentum, even on a stationary body. */
export class SeatedFace implements FacePose {
  readonly left = new Socket();
  readonly right = new Socket();
  jaw = 0;
  private open = 0;
  private rate = 0;
  private give = 0;
  private readonly previous = new THREE.Vector3();
  private readonly velocity = new THREE.Vector3();
  private last = -Infinity;
  private active = 0;
  private touched = -Infinity;
  private written = false;

  // Keep just the susceptibility of each surviving part across a far bake.
  constructor(private readonly fit: FaceFit, readonly response = [0, 0, 0]) {}

  hit(p: THREE.Vector3, dir: THREE.Vector3, radius: number, now: number): void {
    const f = this.fit, s = f.scale;
    const x = p.x / s, y = (p.y - f.mouthY) / s, r = radius / s;
    if (r <= 0 || p.z < f.eyeZ - 0.043 * s || p.z > Math.max(f.brow, f.front) + 0.02 * s) return;
    const strength = clamp(r / 0.024, 0, 1.15);
    const depth = Math.max(0, (f.eyeZ - p.z) / s);
    const distance = Math.hypot(Math.max(0, Math.abs(x) - 0.033), y + 0.012, depth);
    const work = strength * (1 - smoothstep(distance, 0.014, 0.069 + r));
    if (work > 0) {
      // Torque about the line through the two branches. A load up under
      // the teeth can arrest an opening arch or bring it back into contact.
      this.rate += work * (-6.5 * dir.z - 8.0 * dir.y);
      this.give = Math.min(0.11, this.give + 0.095 * work);
      this.response[0] = Math.max(this.response[0]!, work);
      this.touched = now;
    }
    for (let i = 1; i <= 2; i++) {
      const dx = (i === 1 ? f.eyeX : -f.eyeX) / s - x, dy = (f.eyeY - p.y) / s;
      const d = Math.hypot(dx, dy, depth);
      const impulse = strength * (1 - smoothstep(d, 0.018, 0.048 + r));
      if (impulse <= 0) continue;
      const radial = Math.abs(dir.z) / Math.max(0.019, d);
      const eye = i === 1 ? this.left : this.right;
      eye.rate.x += (dir.x + dx * radial) * impulse * 8.6;
      eye.rate.y += (dir.y + dy * radial) * impulse * 8.6;
      this.response[i] = Math.max(this.response[i]!, impulse);
      this.touched = now;
    }
  }

  private rest(char: CharacterInstance): void {
    this.jaw = this.open = this.rate = this.give = this.active = 0;
    this.left.rest();
    this.right.rest();
    if (this.written) char.setFacePose?.();
    this.written = false;
  }

  pause(char: CharacterInstance): void {
    if (this.last === -Infinity && this.touched === -Infinity) return;
    this.last = this.touched = -Infinity;
    this.velocity.setScalar(0);
    this.rest(char);
  }

  update(char: CharacterInstance, matrix: THREE.Matrix4, now: number, dt: number): void {
    const gone = char.organsGone ?? 0;
    if ((gone & all) === all || dt > 0.12 || dt < 0) return this.pause(char);
    if (dt === 0) return;
    const f = this.fit, s = f.scale;
    anchor.set(0, f.mouthY - 0.016 * s, f.mouthZ).applyMatrix4(matrix);
    if (this.active <= 0 && this.touched === -Infinity && this.velocity.lengthSq() < 1e-8 &&
        this.previous.distanceToSquared(anchor) < 1e-9) {
      this.last = now;
      return;
    }
    speed.subVectors(anchor, this.previous);
    this.previous.copy(anchor);
    const reset = now < this.last || now - this.last > 0.12 || speed.lengthSq() > 0.16 * s * s;
    this.last = now;
    if (reset) {
      speed.setScalar(0);
      this.velocity.setScalar(0);
    }
    speed.divideScalar(dt);
    load.subVectors(this.velocity, speed);
    this.velocity.copy(speed);
    // A real edit can land during the very first frame after a jump. Drop
    // stale inertia, never discard a new impulse because its carrier moved.
    const hit = now >= this.touched && now - this.touched < 0.09;
    if (!hit && (reset || this.touched !== -Infinity)) this.rest(char);
    this.touched = -Infinity;
    if (hit || load.lengthSq() > 0.08 ** 2) this.active = 0.9;
    if (this.active <= 0) return;
    this.active -= dt;
    if (this.active < 1e-8) return this.rest(char);
    inverse.setFromRotationMatrix(rotation.extractRotation(matrix)).invert();
    load.applyQuaternion(inverse).divideScalar(s).clampLength(0, 5);
    this.rate = clamp(this.rate - (load.y * 1.55 + load.z * 1.26) * this.response[0]!, -10, 10);
    for (let i = 1; i <= 2; i++) {
      const eye = i === 1 ? this.left : this.right;
      eye.rate.x += load.x * this.response[i]!;
      eye.rate.y += load.y * this.response[i]!;
      eye.rate.clampLength(0, 11);
    }
    const gape = !!(gone & (1 << FacePart.gape));
    const low = gape ? -0.075 : 0, high = gape ? 0.105 : 0.26;
    const n = Math.min(8, Math.ceil(dt * 120)), h = Math.min(dt / n, 1 / 120);
    // The local attachment stretches briefly under load. Recover its rest
    // length more slowly than the initial turn of the rigid dental arch.
    const recover = Math.exp(-4.6 * h);
    for (let i = 0; i < n; i++) {
      this.rate += (216 * (this.give - this.open) - 19 * this.rate) * h;
      this.give *= recover;
      this.open += this.rate * h;
      if (this.open < low || this.open > high) {
        this.open = clamp(this.open, low, high);
        this.rate *= -0.21;
      }
      this.left.step(h);
      this.right.step(h);
    }
    this.jaw = (gone & jaw) || this.open === 0 ? 0 : this.open + (gape ? GAPE : 0);
    if (gone & left) this.left.rest();
    if (gone & right) this.right.rest();
    char.setFacePose?.(this);
    this.written = true;
  }
}
