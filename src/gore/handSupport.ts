/** One free arm of a living, stumbling body. Look for a ledge, reach, then
 * wait for the actual lower arm to take weight before folding over it.
 * The existing arm motors drive the reach. Only Rapier supplies resistance. */
import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { HumanoidBone as H } from '../characters/rig';
import { CG, type BalancePlant, type RayHit } from '../core/contracts';
import { clamp, smoothstep } from '../core/math';
import type { CollapseDrive } from './muscles';
import type { Rag, RagPart } from './rag';
import { HUMAN_HEIGHT } from './rigInfo';

const down = new THREE.Vector3(0, -1, 0);
const left = new THREE.Vector3();
const front = new THREE.Vector3();
const ray = new THREE.Vector3();
const to = new THREE.Vector3();
const local = new THREE.Quaternion();
const hit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), surface: 'concrete', distance: 0, collider: null };

/** A side collision with the front of the box cannot bear any weight. */
let reaction = 0;
function measure(manifold: RAPIER.TempContactManifold, flipped: boolean): void {
  const up = manifold.normal(ray).y * (flipped ? 1 : -1);
  if (up < 0.8) return;
  for (let i = 0; i < manifold.numContacts(); i++) reaction += up * manifold.contactImpulse(i);
}

function able(part: RagPart): boolean {
  const m = part.muscle;
  return !!m && m.role === 'arm' && !m.broken && m.strengthTo >= 0.5 && m.strength >= 0.4;
}

type Loss = 'impact' | 'arm' | 'edge' | 'miss' | 'travel' | 'pose';

export class HandSupport implements BalancePlant {
  side: 1 | -1 = 1;
  readonly point = new THREE.Vector3();
  readonly wrist = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  private readonly start = new THREE.Vector3();
  fore!: RagPart;
  offset!: THREE.Vector3;
  blend = 0;
  load = 0;
  lift = 0;
  phase: 'search' | 'reach' | 'hold' | 'release' | 'done' = 'search';
  loss: Loss | null = null;
  /** Normal impulse from the most recent physics step, N s. */
  impulse = 0;
  private age = 0;
  private probeAt = 0;
  private gap = 0;
  private reach = 0;
  private outgoing = 0;
  private collider: RayHit['collider'] = null;
  readonly grip = new THREE.Quaternion();

  private find(rag: Rag, drive: CollapseDrive, scale: number): boolean {
    left.set(1, 0, 0).applyQuaternion(drive.facing);
    front.set(0, 0, 1).applyQuaternion(drive.facing);
    const speed = Math.hypot(drive.drift.x, drive.drift.z);
    if (speed < 0.62 * scale) return false;
    const across = left.dot(drive.drift) / speed;
    const near = across < -0.08 ? -1 : 1;
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? near : near === 1 ? -1 : 1;
      if (side * across < -0.4 || !drive.anim.canPlantHand?.(side)) continue;
      const upper = rag.partFor(side > 0 ? H.upperArmL : H.upperArmR);
      const fore = rag.partFor(side > 0 ? H.foreArmL : H.foreArmR);
      if (!able(upper) || !able(fore) || fore.parent !== upper) continue;
      const index = side > 0 ? H.handL : H.handR;
      const hand = drive.bones[index]!;
      const shape = rag.info.rig.bones[index]!.hit;
      const capsule = rag.handCollider(index);
      if (!capsule || !shape) continue;
      const length = fore.anchor.length() + hand.position.length();
      // One sample leading the shoulder and one on the flank. Include some
      // of its travel during the reach without ever aiming through a wall.
      for (let j = 0; j < 2; j++) {
        ray.copy(upper.p).addScaledVector(left, side * (j ? 0.32 : 0.1) * scale)
          .addScaledVector(front, (j ? 0.1 : 0.29) * scale)
          .addScaledVector(drive.drift, Math.min(0.095, 0.16 * scale / speed));
        if (!rag.physics.raycastInto(ray, down, length + 0.095 * scale, CG.World, hit) ||
            hit.normal.y < 0.985 || hit.distance < 0.13 * scale || hit.point.y < drive.ghost.y + 0.76 * scale ||
            !hit.collider || hit.collider.isSensor() || hit.collider.parent()?.isFixed() === false) continue;
        const collider = hit.collider;
        this.point.copy(hit.point);
        to.subVectors(this.point, upper.p);
        to.y += 0.06 * scale;
        const d = to.length();
        if (d > length + 0.13 * scale || rag.physics.raycastInto(upper.p, to.divideScalar(d), d, CG.World, hit)) continue;
        this.reach = length;
        this.fore = fore;
        this.offset = hand.position;
        this.start.copy(this.offset).applyQuaternion(fore.q).add(fore.p);
        this.wrist.copy(this.start);
        // Rapier merged the hand into the forearm at takeover. Seat the
        // knuckles on that actual capsule without changing shape or inertia.
        capsule.rotationWrtParent(local);
        ray.set(...shape.to).sub(to.set(...shape.from)).normalize();
        this.grip.setFromUnitVectors(ray, to.set(0, 1, 0).applyQuaternion(local));
        this.side = side;
        this.collider = collider;
        return true;
      }
    }
    return false;
  }

  /** Recheck a sliding target on the same top, including removal of that collider. */
  private present(rag: Rag, scale: number): boolean {
    ray.copy(this.point);
    ray.y += 0.055 * scale;
    return rag.physics.raycastInto(ray, down, 0.07 * scale, CG.World, hit)
      && hit.collider === this.collider && hit.normal.y > 0.98
      && Math.abs(hit.point.y - this.point.y) < 0.012 * scale;
  }

  private release(loss: Loss | null): void {
    this.loss = loss;
    this.collider = null;
    this.outgoing = this.blend;
    this.age = this.impulse = 0;
    this.phase = 'release';
  }

  sample(rag: Rag, drive: CollapseDrive, dt: number): BalancePlant | null {
    const stand = drive.stand!;
    const scale = rag.info.rig.height / HUMAN_HEIGHT;
    this.age += dt;
    if (this.phase === 'search') {
      if (!stand.reeling || this.age > 0.23) this.phase = 'done';
      else if (this.age >= this.probeAt) {
        this.probeAt = this.age + 0.065;
        if (this.find(rag, drive, scale)) {
          this.phase = 'reach';
          this.age = dt;
        }
      }
      if (this.phase !== 'reach') return null;
    }
    if (this.phase === 'done') return null;
    if (!drive.anim.canPlantHand?.(this.side)) {
      this.release('pose');
      this.phase = 'done';
      return null;
    }
    if (this.phase !== 'release') {
      const fore = rag.partFor(this.side > 0 ? H.foreArmL : H.foreArmR);
      const upper = fore.parent;
      this.impulse = 0;
      if (stand.since <= dt + 1e-6 && this.blend > 0) this.release('impact');
      else if (!upper || !able(upper) || !able(fore)) this.release('arm');
      else if (upper.p.distanceTo(this.point) > this.reach + 0.19 * scale) this.release('travel');
      else {
        // Hold briefly, then let the moving shoulder drag the hand along the top.
        if (this.phase === 'hold') {
          const slip = smoothstep(0.03, 0.15, this.age) * Math.min(0.92, 1.25 * scale / Math.max(0.1, drive.drift.length()));
          this.point.addScaledVector(drive.drift, slip * dt);
        }
        if (!this.present(rag, scale)) this.release('edge');
        else {
          reaction = 0;
          if (this.phase === 'hold' || this.age > 0.11) {
            const body = fore.body;
            for (let i = 0, n = body.numColliders(); i < n; i++) rag.physics.world.contactPair(body.collider(i), this.collider!, measure);
          }
          this.impulse = reaction;
          if (this.phase === 'reach') {
            this.blend = smoothstep(0, 0.16, this.age);
            this.lift = 0.18 * scale * (1 - smoothstep(0.135, 0.255, this.age));
            if (this.blend > 0.85 && reaction > 0) {
              this.phase = 'hold';
              this.age = 0;
            } else if (this.age > 0.36) this.release('miss');
          }
          if (this.phase === 'hold') {
            this.blend = 1;
            this.lift = 0;
            this.gap = reaction > 0 ? 0 : this.gap + dt;
            this.load = smoothstep(0, 0.085, this.age) * (1 - smoothstep(0.095, 0.215, this.age));
            if (this.gap > 0.065) this.release('miss');
            else if (this.age >= 0.215 || !stand.reeling) this.release(null);
          }
        }
      }
    }
    if (this.phase === 'release') {
      const t = clamp(this.age / (this.loss ? 0.12 : 0.18));
      this.load = Math.max(0, this.load - dt * 8);
      this.blend = this.outgoing * (1 - smoothstep(0, 1, t));
      this.lift = 0.1 * scale * Math.sin(t * Math.PI);
      if (t >= 1) this.phase = 'done';
    } else {
      // Clear the lip before moving sideways, then press down. Pin the wrist
      // through the existing bounded limb spring, just as for a catch step.
      this.velocity.copy(this.wrist);
      this.wrist.set(this.side * 0.011, 0.064, -0.05).multiplyScalar(scale).applyQuaternion(drive.facing).add(this.point);
      this.wrist.y += this.lift;
      if (this.phase === 'reach') {
        const sideways = smoothstep(0.06, 0.17, this.age);
        this.wrist.x += (this.start.x - this.wrist.x) * (1 - sideways);
        this.wrist.z += (this.start.z - this.wrist.z) * (1 - sideways);
        this.wrist.y += (this.start.y - this.wrist.y) * (1 - smoothstep(0, 0.105, this.age));
      }
      this.velocity.sub(this.wrist).multiplyScalar(-1 / dt).clampLength(0, 5 * scale);
      // Let the spring finish the descent. Driving through the top at full
      // speed separated the elbow and shoulder anchors on a single step.
      this.velocity.y = Math.max(-1.4 * scale, this.velocity.y);
    }
    return this.blend > 0 ? this : null;
  }
}
