/** Short, inextensible chains hanging from a moving head. Positions stay in world space
 * through animation and ragdoll handoff. The mesh is written back in head space. */
import * as THREE from 'three';
import { eyeGeometry, LINKS, ROOTS, SIDES, strandGeometry } from './faceParts';

const V = THREE.Vector3;
const motion = new V(), delta = new V(), anchor = new V(), forward = new V();
const side = new V(), up = new V(), tangent = new V(), local = new V(), end = new V();
const inverse = new THREE.Matrix4();
const front = new V(0, 0, 1);
const passes = 5;
/** Where his skull is for an eye that swings round it: its middle over the head joint, and its half sizes (unit head). */
const SKULL = new V(0, 0.092, -0.004), HALF = new V(0.092, 0.118, 0.104);

export class FaceStrand {
  readonly mesh: THREE.Mesh;
  readonly eye?: THREE.Mesh;
  private readonly p = Array.from({ length: LINKS + 1 }, () => new V());
  private readonly last = this.p.map(() => new V());
  private readonly length: number;
  private readonly step: number;
  /** An eye that swings (`swing`): how far its stalk is drawn out, 1 its own length. */
  stretch = 1;
  private readonly localPoints = Array.from({ length: ROOTS + LINKS + 1 }, () => new V());
  private carry = 0;
  private still = 0;
  private readonly prevForward = new V();

  constructor(readonly base: THREE.Vector3, readonly scale: number, readonly tongue: boolean,
    material: THREE.Material, parent: THREE.Object3D, private readonly clearance: number, rootZ: number, private readonly bias: number,
    /** Metres of stalk on an eye that may go all the way round his head, instead of hanging in front of his face. */
    private readonly swing = 0) {
    this.step = swing ? 1 / 240 : 1 / 120;
    for (let i = 0; i < ROOTS; i++) {
      this.localPoints[i]!.copy(base).z = THREE.MathUtils.lerp(rootZ, base.z, i / ROOTS);
    }
    this.length = swing ? swing * scale / LINKS : (tongue ? 0.032 + 0.006 * Math.abs(bias) : 0.059 + 0.009 * bias) * scale / LINKS;
    this.mesh = new THREE.Mesh(strandGeometry(tongue), material);
    this.mesh.name = tongue ? 'wound:tongue' : 'wound:nerve';
    this.mesh.frustumCulled = false;
    parent.add(this.mesh);
    if (!tongue) {
      this.eye = new THREE.Mesh(eyeGeometry(), material);
      this.eye.name = 'wound:eye';
      // The one that swings is a little larger than life: it has half a second to be seen in.
      this.eye.scale.setScalar(swing ? scale * 1.35 : scale);
      parent.add(this.eye);
    }
    this.reset(parent.matrixWorld);
    this.draw(parent.matrixWorld);
  }

  private reset(matrix: THREE.Matrix4): void {
    forward.set(0, 0, 1).transformDirection(matrix);
    this.prevForward.copy(forward);
    for (let i = 0; i <= LINKS; i++) {
      const t = i / LINKS;
      const pos = this.p[i]!.copy(this.base);
      pos.x += this.bias * t * 0.016 * this.scale;
      pos.y -= t * t * (this.tongue ? 0.011 : 0.024) * this.scale;
      pos.z += i * this.length * 0.86;
      pos.applyMatrix4(matrix);
      this.last[i]!.copy(pos).addScaledVector(forward, -0.002 * t * this.scale);
    }
    this.still = 0;
  }

  /** The loose end, world. */
  tip(out: THREE.Vector3): THREE.Vector3 { return out.copy(this.p[LINKS]!); }

  update(matrix: THREE.Matrix4, dt: number, floor: number): void {
    anchor.copy(this.base).applyMatrix4(matrix);
    forward.set(0, 0, 1).transformDirection(matrix);
    const moved = anchor.distanceToSquared(this.p[0]!);
    if (moved > 0.16 || dt > 0.16) {
      this.reset(matrix);
      this.draw(matrix);
    }
    if (moved > 1e-9 || forward.distanceToSquared(this.prevForward) > 1e-6) this.still = 0;
    if (this.still > 1.5) return;
    this.still += dt;
    this.prevForward.copy(forward);
    const { step, swing } = this, length = this.length * this.stretch;
    this.carry += Math.min(dt, 0.066);
    const steps = Math.floor(this.carry / step);
    if (!steps) return;
    this.carry -= steps * step;
    if (swing) inverse.copy(matrix).invert();
    for (let k = 0; k < steps; k++) {
      this.p[0]!.lerp(anchor, 1 / (steps - k));
      for (let i = 1; i <= LINKS; i++) {
        const p = this.p[i]!, prev = this.last[i]!;
        motion.subVectors(p, prev).multiplyScalar(this.tongue ? 0.955 : swing ? 0.988 : 0.974).clampLength(0, swing ? 0.07 : 0.026);
        prev.copy(p);
        p.add(motion);
        p.y -= 9.81 * step * step;
      }
      for (let pass = 0; pass < passes; pass++) {
        for (let i = 1; i <= LINKS; i++) {
          const a = this.p[i - 1]!, b = this.p[i]!;
          delta.subVectors(b, a);
          const len = delta.length();
          if (len > 1e-7) {
            delta.multiplyScalar(1 - length / len);
            const w = i === 1 || pass === passes - 1 ? 0 : i === LINKS && this.eye ? 0.75 : 0.5;
            a.addScaledVector(delta, w);
            b.addScaledVector(delta, w - 1);
          }
          // Clear a projecting mask or chin before the strand can hang freely.
          const width = i === LINKS && this.eye ? swing ? 0.018 : 0.013 : this.tongue ? 0.006 : 0.002;
          if (swing) this.clearSkull(b, matrix, i, width);
          else {
            const out = Math.min(i * length * 0.85, this.clearance + width * this.scale);
            const penetration = out - delta.subVectors(b, this.p[0]!).dot(forward);
            if (penetration > 0) b.addScaledVector(forward, penetration);
          }
          b.y = Math.max(b.y, floor + width * this.scale);
          // Finish from the anchor out. A falling body can travel farther than the
          // whole strand in one frame. Even conflicting floor and mask contacts
          // must not leave the tip trailing metres behind the face.
          if (pass === passes - 1) {
            delta.subVectors(b, a).clampLength(0, length * 1.035);
            b.copy(a).add(delta);
          }
        }
      }
    }
    this.draw(matrix);
  }

  /** Out of his skull, the nearest way. The first links are in the socket and lie in it. */
  private clearSkull(p: THREE.Vector3, matrix: THREE.Matrix4, link: number, width: number): void {
    if (link < 3) return;
    local.copy(p).applyMatrix4(inverse).divideScalar(this.scale).sub(SKULL);
    const w = width * Math.min(1, (link - 2) / 3);
    const deep = Math.hypot(local.x / (HALF.x + w), local.y / (HALF.y + w), local.z / (HALF.z + w));
    if (deep >= 1 || deep < 1e-4) return;
    p.copy(local.divideScalar(deep).add(SKULL).multiplyScalar(this.scale).applyMatrix4(matrix));
  }

  private draw(matrix: THREE.Matrix4): void {
    inverse.copy(matrix).invert();
    for (let i = 0; i <= LINKS; i++) this.localPoints[ROOTS + i]!.copy(this.p[i]!).applyMatrix4(inverse);
    if (this.tongue) {
      for (let i = 1; i <= LINKS; i++) this.localPoints[ROOTS + i]!.x += this.bias * this.scale * 0.004 * Math.sin(i * 2.1 / LINKS);
    }
    const g = this.mesh.geometry, pos = g.getAttribute('position'), rest = g.getAttribute('aRest');
    side.set(1, 0, 0);
    for (let i = 0; i < this.localPoints.length; i++) {
      const p = this.localPoints[i]!;
      tangent.subVectors(this.localPoints[Math.min(ROOTS + LINKS, i + 1)]!, this.localPoints[Math.max(0, i - 1)]!).normalize();
      if (Math.abs(tangent.dot(side)) > 0.98) {
        if (Math.abs(tangent.y) < 0.9) side.set(0, 1, 0);
        else side.set(1, 0, 0);
      }
      up.crossVectors(tangent, side).normalize();
      side.crossVectors(up, tangent).normalize();
      for (let j = 0; j < SIDES; j++) {
        const index = i * SIDES + j;
        local.copy(p).addScaledVector(side, rest.getX(index) * this.scale).addScaledVector(up, rest.getZ(index) * this.scale);
        pos.setXYZ(index, local.x, local.y, local.z);
      }
    }
    pos.needsUpdate = true;
    g.computeVertexNormals();
    if (this.eye) {
      this.eye.position.copy(this.localPoints[ROOTS + LINKS]!);
      if (this.swing) {
        // Half the way its stalk points and half the way his face does.
        this.eye.quaternion.setFromUnitVectors(front, end.copy(tangent).multiplyScalar(0.8).add(front).normalize());
        return;
      }
      end.copy(tangent).multiplyScalar(0.48).add(front).normalize();
      end.x -= this.bias * 0.46;
      end.y += this.bias * 0.32 - 0.25;
      this.eye.quaternion.setFromUnitVectors(front, end.normalize());
    }
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.eye?.removeFromParent();
  }
}
