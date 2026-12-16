import * as THREE from 'three';
import { clamp, mulberry32, smoothstep } from '../../core/math';
import { VmBloodTuning as T } from './blood';
import type { Patcher } from './kit/materials';
import { Kind } from './kit/mesher';
import { findSkid, SKID_FACES } from './gearSkid';

// One finite drop at each chosen pocket. Its tip and either a bridge or a skid share one draw.
const CAP = 20;
const uuidRandom = mulberry32(0x4bead59);
const POCKET_SAMPLES = 480;
const Y = new THREE.Vector3(0, 1, 0);
const normal = new THREE.Vector3(), point = new THREE.Vector3(), dir = new THREE.Vector3();
const velocity = new THREE.Vector3(), change = new THREE.Vector3(), tip = new THREE.Vector3();
const neck = new THREE.Vector3(), middle = new THREE.Vector3();
const along = new THREE.Vector3(), across = new THREE.Vector3();
const matrix = new THREE.Matrix4(), rotation = new THREE.Quaternion(), scale = new THREE.Vector3();
const shade = new THREE.Color();

class Pocket {
  frame: THREE.Object3D | null = null;
  owner: THREE.Object3D | null = null;
  hand = false;
  readonly local = new THREE.Vector3();
  readonly normal = new THREE.Vector3();
  readonly last = new THREE.Vector3();
  readonly speed = new THREE.Vector3();
  readonly origin = new THREE.Vector3();
  readonly flight = new THREE.Vector3();
  readonly skid = new THREE.Vector3();
  /** Start of a coarse return. Ordinary beads have no incoming geometry. */
  cast = Infinity;
  width = 0;
  born = 0;
  /** Infinity while held, a time in flight, -Infinity if the flight was interrupted. */
  release = Infinity;
  tear = 0;
  load = 0;
  hold = 0;
  tracking = false;
  washed = Infinity;
}

/** Real mesh vertices, in the view rig's own coordinates. Flight ends in this pass, with no world collision or decals. */
export class GearResidue {
  readonly mesh: THREE.InstancedMesh;
  private readonly slots = Array.from({ length: CAP }, () => new Pocket());
  private readonly random = mulberry32(0x4fe124);
  private next = 0;
  private previousOwner?: THREE.Object3D;

  constructor(materials: Patcher) {
    // THREE generates UUIDs via Math.random. Isolate these synchronous constructors, including
    // instanced geometry, before calling the renderer or adding anything to the scene.
    const previous = Math.random;
    try {
      Math.random = uuidRandom;
      const material = new THREE.MeshStandardMaterial({ name: 'vm-wet-residue', roughness: 0.2, emissive: 0x390005 });
      this.mesh = new THREE.InstancedMesh(new THREE.SphereGeometry(1, 8, 6), material, CAP * 2);
      this.mesh.setColorAt(0, shade);
    } finally { Math.random = previous; }
    this.mesh.material = materials.patch(this.mesh.material as THREE.MeshStandardMaterial);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    this.mesh.count = 0;
  }

  clear(owner?: THREE.Object3D, washAt?: number): void {
    for (const s of this.slots) {
      if (owner && s.owner !== owner) continue;
      const airborne = s.cast === Infinity ? s.release !== Infinity : washAt !== undefined && washAt < s.born;
      if (washAt === undefined || airborne) s.frame = null;
      else if (s.washed === Infinity) {
        s.washed = washAt;
        if (s.release !== Infinity) s.release = -Infinity;
      }
    }
    if (!owner && washAt === undefined) {
      this.mesh.visible = false;
      this.mesh.count = 0;
    }
  }

  private occupied(frame: THREE.Object3D): boolean {
    for (const s of this.slots) {
      if (s.frame === frame && s.release === Infinity && s.washed === Infinity && point.distanceToSquared(s.local) < 0.014 ** 2) return true;
    }
    return false;
  }

  /**
   * The rest model's main hard surface or a glove's rigid hand vertices. The bone bind transform for the hand
   * is identity. Finger joints, fabric, hot parts, sight clearances and the wrist screen are ineligible.
   */
  deposit(owner: THREE.Object3D, from: THREE.Vector3, amount: number, at: number, hand?: THREE.Object3D, cast?: number): void {
    if (amount < 0.12 || !owner.visible) return;
    const mesh = (hand ? owner : owner.children.find(o => (o as THREE.Mesh).geometry?.hasAttribute('aBlood'))) as THREE.Mesh | undefined;
    if (!mesh) return;
    const frame = hand ?? mesh;
    const { position, normal: norm, aBlood, aAlb, aSurf, aKind, skinIndex, skinWeight } = mesh.geometry.attributes;
    const pose = frame.matrixWorld;
    dir.copy(from).normalize();
    // Trade at most one bead per surface for a piece that skids. Three corners per
    // triangle come out of the same vertex budget, including when no face fits.
    const samples = cast !== undefined && amount >= 0.2 ? SKID_FACES : 0;
    const count = Math.min(position!.count, POCKET_SAMPLES - samples * 3);
    if (!count) return;
    // A fresh hit can supply more than one pocket, but each is charged only once.
    const limit = hand ? 1 : amount > 0.55 ? 4 : 3;
    let picks = limit;
    if (cast !== undefined && samples) {
      const hit = findSkid(mesh.geometry, pose, dir, amount, this.random());
      if (hit) {
        point.copy(hit.start);
        if (!this.occupied(frame)) {
          const s = this.pocket(frame, owner, !!hand, amount, Math.max(at, cast + 0.05), hit.ao);
          s.cast = cast;
          s.local.copy(hit.start);
          s.normal.copy(hit.normal);
          s.skid.copy(hit.delta);
          s.width = hit.width;
          normal.copy(s.normal).transformDirection(pose);
          s.origin.copy(s.local).applyMatrix4(pose).addScaledVector(dir, 0.3).addScaledVector(normal, 0.045);
          picks--;
        }
      }
    }
    const stride = position!.count / count;
    const start = this.random() * stride;
    for (let k = 0; k < picks; k++) {
      let best = -1, score = -Infinity;
      for (let n = k; n < count; n += picks) {
        const i = Math.floor(n * stride + start);
        if (aBlood!.getY(i) < 0.995 || aBlood!.getX(i) < 0.055 || aSurf!.getW(i) > 0.4 || aKind!.getX(i) === Kind.fabric) continue;
        if (hand && (skinIndex!.getX(i) !== 3 || skinWeight!.getX(i) < 0.999)) continue;
        const ao = aAlb!.getW(i);
        if (ao < 0.18 || ao > 0.94) continue;
        point.fromBufferAttribute(position!, i).applyMatrix4(pose);
        if (point.z > -0.12 || Math.abs(point.y) > -point.z * 0.55 || Math.abs(point.x) > -point.z * 0.92) continue;
        normal.fromBufferAttribute(norm!, i).transformDirection(pose);
        const visible = -normal.dot(point) / point.length();
        if (visible < 0.1) continue;
        const rank = visible * 0.57 + normal.dot(dir) * 0.44 + normal.y * 0.29
          + (1 - Math.abs(ao - 0.63) * 2) * 0.38 + this.random() * 0.52;
        if (rank <= score) continue;
        point.fromBufferAttribute(position!, i);
        if (this.occupied(frame)) continue;
        score = rank;
        best = i;
      }
      if (best < 0) continue;
      const s = this.pocket(frame, owner, !!hand, amount, at, aAlb!.getW(best));
      // The coarse piece took the bulk of this return. Keep its companion beads small.
      if (picks < limit) s.load *= 0.62;
      s.local.fromBufferAttribute(position!, best);
      s.normal.fromBufferAttribute(norm!, best);
    }
  }

  private pocket(frame: THREE.Object3D, owner: THREE.Object3D, hand: boolean, amount: number, at: number, ao: number): Pocket {
    const s = this.slots[this.next++ % CAP]!;
    s.frame = frame;
    s.owner = owner;
    s.hand = hand;
    s.cast = s.washed = s.release = Infinity;
    s.born = at + this.random() * 0.025;
    s.tear = 0;
    s.load = clamp((0.4 + amount * 0.72) * (0.78 + this.random() * 0.38));
    s.hold = (1 - ao) * 0.32 + this.random() * 0.22;
    s.tracking = false;
    return s;
  }

  update(now: number, dt: number, owner: THREE.Object3D, visible: boolean): void {
    this.mesh.count = 0;
    const swapped = owner !== this.previousOwner;
    this.previousOwner = owner;
    for (const s of this.slots) {
      if (!s.frame) continue;
      const wash = smoothstep(0, T.rinse, now - s.washed);
      const age = now - s.born;
      const wet = 1 - smoothstep(T.dryFrom, T.dryTo, age);
      const skid = s.cast !== Infinity;
      if (!wet || wash >= 1 || (!skid && now - s.release > 0.32)) { s.frame = null; continue; }
      if (!visible || !s.owner!.visible || (!s.hand && s.owner !== owner) || (!skid && age < 0)) {
        s.tracking = false;
        if (skid && age < 0) s.frame = null;
        else if (s.release !== Infinity) {
          if (skid) s.release = -Infinity; // Keep only the surface mark.
          else s.frame = null;
        }
        continue;
      }
      if (s.hand) s.frame.updateWorldMatrix(true, false);
      normal.copy(s.normal).transformDirection(s.frame.matrixWorld);
      point.copy(s.local).applyMatrix4(s.frame.matrixWorld);
      const radius = skid ? 0.0076 * s.load * wet * (1 - wash) : 0.0059 * s.load * wet * smoothstep(0, 0.063, age) * (1 - wash);
      if (radius < 0.00035 || point.z > -0.09) { s.tracking = false; continue; }
      if (skid && age < 0) {
        // Show only the last part of the return. Follow the moving catch point, leaving
        // the source fixed in view space. A lower frame rate may skip straight to the skid.
        const duration = s.born - s.cast;
        const u = clamp((now - s.cast) / duration);
        tip.lerpVectors(s.origin, point, u).addScaledVector(normal, radius * 0.46 * u);
        tip.y += 4.905 * duration * duration * u * (1 - u);
        if (tip.z < -0.09 && u > 0) {
          velocity.subVectors(point, s.origin).normalize();
          this.lobe(tip, velocity, radius * 0.74, radius * 2.5, wet);
        }
        continue;
      }
      // Measure the gear's velocity at the fixed point. The piece moving along
      // the gear cannot shake itself off as it slows.
      let travel = 0;
      if (skid) {
        along.copy(s.skid).transformDirection(s.frame.matrixWorld);
        travel = s.skid.length() * (1 - (1 - clamp(age / (0.082 + 0.06 * s.load))) ** 3);
      }
      if (s.release === Infinity) {
        if (!swapped && s.tracking && dt > 0 && dt < 0.09 && point.distanceToSquared(s.last) < 0.16 ** 2) {
          velocity.subVectors(point, s.last).multiplyScalar(1 / dt);
          // Compare to the preceding travel, so a constant velocity doesn't continually throw off drops.
          change.subVectors(s.speed, velocity);
          const strain = change.length();
          if (s.washed === Infinity && age > 0.105 && wet > 0.3 && strain * wet > 0.13 + s.hold) {
            s.release = now;
            s.origin.copy(point).addScaledVector(normal, radius * 0.62);
            if (skid) s.origin.addScaledVector(along, travel);
            s.flight.copy(s.speed).multiplyScalar(0.65).addScaledVector(change, 0.46)
              .addScaledVector(normal, 0.33 + s.load * 0.2).clampLength(0, 1.75);
          }
          s.speed.lerp(velocity, 1 - Math.exp(-27 * dt));
        } else if (dt > 0) s.speed.setScalar(0);
        s.last.copy(point);
        s.tracking = true;
      }
      if (skid) {
        // The dragged film stays on the face while its leading mass goes free.
        middle.copy(point).addScaledVector(along, travel * 0.5);
        this.patch(middle, Math.min(s.width, radius * 0.68), travel * 0.5, radius * 0.22, wet * 0.64);
        if (s.release === Infinity) {
          const press = 1 - smoothstep(0, 0.046, age);
          const recoil = smoothstep(0.014, 0.046, age) * (1 - smoothstep(0.046, 0.094, age));
          tip.copy(point).addScaledVector(along, travel).addScaledVector(normal, radius * (0.34 + recoil * 0.3));
          this.patch(tip, radius * (0.78 + 0.38 * press), radius * (1.42 + 0.36 * press),
            radius * (0.64 - 0.28 * press + 0.24 * recoil), wet);
          continue;
        }
        if (now - s.release >= 0.32) continue;
      }
      if (s.release === Infinity) {
        tip.copy(point).addScaledVector(normal, radius * 0.17);
        tip.y -= radius * 0.46 * smoothstep(0, 0.34, age);
        this.lobe(tip, normal, radius, radius * 0.78, wet);
      } else {
        const t = now - s.release;
        tip.copy(s.origin).addScaledVector(s.flight, t);
        tip.y -= 4.905 * t * t;
        if (tip.z > -0.09) {
          if (skid) s.release = -Infinity;
          else s.frame = null;
          continue;
        }
        velocity.copy(s.flight);
        velocity.y -= 9.81 * t;
        if (!skid) {
          const d = neck.subVectors(tip, point).length();
          // A hand returning along the same arc cannot rejoin a bridge once it has broken.
          s.tear = Math.max(s.tear, smoothstep(0.012, 0.052, d), smoothstep(0.02, 0.056, t));
          if (s.tear < 1) {
            middle.lerpVectors(point, tip, 0.5);
            this.lobe(middle, neck.normalize(), radius * 0.68 * (1 - s.tear), d * 0.57, wet);
          }
        }
        const stretch = 1 + Math.min(1.1, velocity.length() * 0.58);
        const size = radius * (1 - smoothstep(0.17, 0.32, t));
        this.lobe(tip, velocity.normalize(), size / Math.sqrt(stretch), size * stretch, skid ? wet * 0.7 : wet);
      }
    }
    this.mesh.visible = this.mesh.count > 0;
    if (this.mesh.visible) {
      this.mesh.instanceMatrix.needsUpdate = true;
      this.mesh.instanceColor!.needsUpdate = true;
    }
  }

  /** A thin ellipsoid aligned to the triangle plane, in the existing two instances per slot. */
  private patch(p: THREE.Vector3, width: number, length: number, height: number, wet: number): void {
    if (length < 0.00026) return;
    const i = this.mesh.count++;
    matrix.makeBasis(across.crossVectors(along, normal), along, normal).scale(scale.set(width, length, height)).setPosition(p);
    this.mesh.setMatrixAt(i, matrix);
    this.mesh.setColorAt(i, shade.setRGB(0.07 + wet * 0.22, 0.003, 0.008));
  }

  private lobe(p: THREE.Vector3, axis: THREE.Vector3, r: number, length: number, wet: number): void {
    if (r < 0.00026 || length < 0.00026) return;
    const i = this.mesh.count++;
    matrix.compose(p, rotation.setFromUnitVectors(Y, axis), scale.set(r, length, r * 0.86));
    this.mesh.setMatrixAt(i, matrix);
    this.mesh.setColorAt(i, shade.setRGB(0.09 + wet * 0.31, 0.003, 0.007));
  }
}
