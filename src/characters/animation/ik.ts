/** Two-bone IK. Every limb in the game goes through this, including hands: arm swing is a moving target. */
import * as THREE from 'three';

const m = new THREE.Matrix4();
const x = new THREE.Vector3();
const y = new THREE.Vector3();
const z = new THREE.Vector3();

/** A pole parallel to the limb gives no bend plane. Project a nonparallel axis instead. */
function perpendicular(out: THREE.Vector3, axis: THREE.Vector3): void {
  if (Math.abs(axis.x) < 0.9) out.set(1, 0, 0).addScaledVector(axis, -axis.x);
  else out.set(0, 0, 1).addScaledVector(axis, -axis.z);
}

/** Rotation whose +Y lands on `yImage` and whose +Z lands as close to `zHint` as orthogonality allows. */
export function basisQuat(out: THREE.Quaternion, yImage: THREE.Vector3, zHint: THREE.Vector3): THREE.Quaternion {
  if (yImage.lengthSq() < 1e-16) return out.identity();
  y.copy(yImage).normalize();
  z.copy(zHint).addScaledVector(y, -zHint.dot(y));
  if (z.lengthSq() < 1e-8) perpendicular(z, y);
  z.normalize();
  x.crossVectors(y, z);
  m.makeBasis(x, y, z);
  return out.setFromRotationMatrix(m);
}

const dir = new THREE.Vector3();
const w = new THREE.Vector3();
const elbow = new THREE.Vector3();
const seg = new THREE.Vector3();
const qa = new THREE.Quaternion();
const qb = new THREE.Quaternion();
const qinv = new THREE.Quaternion();
const handAxis = new THREE.Vector3();
const handLocal = new THREE.Quaternion();
const handTwist = new THREE.Quaternion();

export class Limb {
  readonly l1: number;
  readonly l2: number;
  private readonly invRestA = new THREE.Quaternion();
  private readonly invRestB = new THREE.Quaternion();
  /** Character-space rotation of the lower segment after the last solve. */
  readonly lowerQ = new THREE.Quaternion();
  /** Position of the end of the chain after the last solve, in character space. */
  readonly end = new THREE.Vector3();
  readonly joint = new THREE.Vector3();

  constructor(
    readonly a: THREE.Bone,
    readonly b: THREE.Bone,
    readonly c: THREE.Bone,
    /** Direction the middle joint points at rest. Knees forward, elbows back. */
    restPole: THREE.Vector3,
  ) {
    this.l1 = b.position.length();
    this.l2 = c.position.length();
    basisQuat(this.invRestA, seg.copy(b.position).negate(), restPole).invert();
    basisQuat(this.invRestB, seg.copy(c.position).negate(), restPole).invert();
  }

  /** Solve in character space. A positive extension targets a contact beyond the wrist
   * along the forearm. The real wrist and both bone lengths stay on the skeleton. */
  solve(root: THREE.Vector3, parentQ: THREE.Quaternion, target: THREE.Vector3, pole: THREE.Vector3, extension = 0): void {
    const l1 = this.l1, l2 = this.l2 + extension;
    dir.subVectors(target, root);
    let d = dir.length();
    const max = (l1 + l2) * 0.9995;
    const min = Math.abs(l1 - l2) * 1.02 + 1e-4;
    if (d < 1e-6) dir.set(0, -1, 0);
    else dir.divideScalar(d);
    if (d > max) d = max; else if (d < min) d = min;
    const cosA = (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d);
    const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
    w.copy(pole).addScaledVector(dir, -pole.dot(dir));
    if (w.lengthSq() < 1e-8) perpendicular(w, dir);
    w.normalize();
    elbow.copy(root).addScaledVector(dir, l1 * cosA).addScaledVector(w, l1 * sinA);
    this.joint.copy(elbow);
    this.end.copy(root).addScaledVector(dir, d);

    if (extension > 0) this.end.lerp(elbow, extension / l2);

    seg.subVectors(root, elbow);
    basisQuat(qa, seg, w).multiply(this.invRestA);
    seg.subVectors(elbow, this.end);
    basisQuat(qb, seg, w).multiply(this.invRestB);
    this.lowerQ.copy(qb);
    this.a.quaternion.copy(qinv.copy(parentQ).invert()).multiply(qa);
    this.b.quaternion.copy(qinv.copy(qa).invert()).multiply(qb);
  }

  /** Points the end bone at a character-space rotation. Call after solve(). */
  setEnd(q: THREE.Quaternion): void {
    this.c.quaternion.copy(qinv.copy(this.lowerQ).invert()).multiply(q);
  }

  setHand(q: THREE.Quaternion): void {
    handLocal.copy(qinv.copy(this.lowerQ).invert()).multiply(q);
    handAxis.copy(this.c.position).normalize();
    const along = handLocal.x * handAxis.x + handLocal.y * handAxis.y + handLocal.z * handAxis.z;
    handTwist.set(handAxis.x * along, handAxis.y * along, handAxis.z * along, handLocal.w).normalize();
    this.b.quaternion.multiply(handTwist);
    this.lowerQ.multiply(handTwist);
    this.setEnd(q);
  }

  relaxEnd(): void {
    this.c.quaternion.identity();
  }
}

/** Keep a free wrist outside a rounded vest in chest space, including the
 * path between poses. Hands going behind the back pass around the sides. */
export function clearTorso(target: THREE.Vector3, pole: THREE.Vector3, shoulder: THREE.Vector3,
  chest: THREE.Vector3, rotation: THREE.Quaternion, scale: number, pinned = false): void {
  const side = Math.sign(shoulder.x);
  const shoulderX = Math.abs(shoulder.x);
  const p = seg.subVectors(target, chest).applyQuaternion(qinv.copy(rotation).invert());
  const width = shoulderX + 0.065 * scale;
  const depth = 0.17 * scale + 0.25 * shoulderX;
  const x = side * p.x / width, z = p.z / depth;
  const y = Math.max(0, p.y - 0.18 * scale, -0.2 * scale - p.y) / (0.17 * scale);
  const inside = 1 - x * x - y * y - z * z;
  if (!pinned && inside > 0) {
    // Push towards the front for a cross-body reach, outwards near the flank.
    // Blend the direction continuously so crossing the corner cannot pop.
    const out = THREE.MathUtils.smoothstep(x - z, -0.2, 0.8);
    const dot = x * out + z * (1 - out);
    const lenSq = out * out + (1 - out) * (1 - out);
    const push = (Math.sqrt(dot * dot + lenSq * inside) - dot) / lenSq;
    p.x += side * width * out * push;
    p.z += depth * (1 - out) * push;
    target.copy(p).applyQuaternion(rotation).add(chest);
  }
  // A hand can clear the opposite shoulder while its forearm cuts through
  // the sternum. Bring the elbow forward as the wrist crosses the vest.
  const cross = THREE.MathUtils.smoothstep(0.85 - x, 0, 0.5) * THREE.MathUtils.smoothstep(z, 0, 0.5);
  if (cross > 0) pole.lerp(dir.set(side, -0.45, 0.75).applyQuaternion(rotation), cross);
}

/** A two-handed hold targets the palm, not the wrist. Shared by gait and keyed moves. */
export class SupportGrip {
  private readonly rest = new THREE.Quaternion();
  length = 0;

  bind(socketPos: THREE.Vector3, socketRot: THREE.Quaternion): void {
    // Mirror the baked right palm for the left. Socket up gives us the thumb.
    this.length = socketPos.length();
    seg.copy(socketPos);
    seg.x *= -1;
    dir.set(0, 1, 0).applyQuaternion(socketRot);
    dir.x *= -1;
    basisQuat(this.rest, seg, dir).invert();
  }

  contact(out: THREE.Vector3, arm: Limb, shoulder: THREE.Vector3, grip: THREE.Vector3,
    position: THREE.Vector3, rotation: THREE.Quaternion, scale: number): void {
    out.copy(grip).applyQuaternion(rotation).add(position);
    // Slide back on a long handguard until the elbow can bend. Intersect the
    // prop axis with the reach sphere, staying forward of the other hand.
    const reach = (arm.l1 + arm.l2 + this.length) * 0.935;
    seg.subVectors(out, shoulder);
    const excess = seg.lengthSq() - reach * reach;
    if (excess <= 0) return;
    dir.set(0, 0, 1).applyQuaternion(rotation);
    const along = seg.dot(dir);
    const slide = along - Math.sqrt(Math.max(0, along * along - excess));
    out.addScaledVector(dir, -Math.max(0, Math.min(slide, grip.z - 0.115 * scale)));
  }

  orient(arm: Limb, rotation: THREE.Quaternion, weight: number): void {
    seg.subVectors(arm.end, arm.joint);
    dir.set(0, 1, 0).applyQuaternion(rotation);
    basisQuat(qa, seg, dir).multiply(this.rest);
    if (weight < 1) qa.slerp(arm.lowerQ, 1 - weight);
    arm.setHand(qa);
  }
}
