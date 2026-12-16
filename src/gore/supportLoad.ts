/** Loads sampled after the solver. No casts, extra collision shapes or contact event queue.
 * Rapier's contact impulses belong to the *last substep*, even on a 30 Hz display. */
import type RAPIER from '@dimforge/rapier3d-compat';
import { Vector3 } from 'three';
import { HumanoidBone as H } from '../characters/rig';
import { CG } from '../core/contracts';
import { clamp, damp, smoothstep } from '../core/math';
import { GRAVITY } from '../physics/Physics';
import type { Rag } from './rag';

// Rapier visits these synchronously. Share scratch without retaining a collider after sampling.
const temp = new Vector3();
let sensor: RAPIER.Collider | undefined;
let world: RAPIER.World | undefined;
let impulse = 0,
  x = 0,
  y = 0,
  z = 0;
function readFace(manifold: RAPIER.TempContactManifold, flipped: boolean): void {
  const n = manifold.numSolverContacts();
  if (!n) return;
  manifold.normal(temp);
  const up = temp.y * (flipped ? 1 : -1);
  if (up < 0.5) return;
  let force = 0;
  for (let i = 0; i < manifold.numContacts(); i++) force += manifold.contactImpulse(i) * up;
  if (!(force > 0)) return;
  // Average each pressure patch. One broad sole can straddle two separate steps.
  const w = force / n;
  for (let i = 0; i < n; i++) {
    if (!manifold.solverContactPoint(i, temp)) continue;
    x += w * temp.x;
    y += w * temp.y;
    z += w * temp.z;
    impulse += w;
  }
}
function readPair(other: RAPIER.Collider): void {
  if (!((other.collisionGroups() >>> 16) & CG.World) || other.isSensor()) return;
  world!.contactPair(sensor!, other, readFace);
}

export function stepWeight(rag: Rag): number {
  const w = rag.physics.world;
  return Math.max(1e-5, rag.mass * rag.gravity * -(w.gravity?.y ?? GRAVITY) * w.timestep);
}

/** Upward world reaction as a fraction of body weight. Side walls, another limb and
 * a hand hovering above the ground cannot produce support. */
export class SurfaceLoad {
  force = 0;
  x = 0;
  y = 0;
  z = 0;

  read(rag: Rag, bone: number, weight: number): number {
    this.force = 0;
    const shape = rag.contactShape(bone);
    if (!shape || rag.physics.stepped === false) return 0;
    impulse = x = y = z = 0;
    world = rag.physics.world;
    sensor = shape;
    world.contactPairsWith(shape, readPair);
    sensor = world = undefined;
    if (!(impulse > 1e-6)) return 0;
    this.x = x / impulse;
    this.y = y / impulse;
    this.z = z / impulse;
    this.force = Math.min(3, impulse / weight);
    return this.force;
  }
}

/** Only used during a hit or a recovery step. The animator supports most of a standing
 * body's weight, so even a small sole reaction is meaningful. A missing sample is never
 * interpreted as permission to lift the trailing foot. */
export class FootLoad {
  readonly L = new SurfaceLoad();
  readonly R = new SurfaceLoad();
  left = 0.5;
  confidence = 0;
  dx = 0;
  dz = 0;

  sample(rag: Rag, mx: number, mz: number, dt: number): void {
    const weight = stepWeight(rag);
    const l = this.L.read(rag, H.footL, weight);
    const r = this.R.read(rag, H.footR, weight);
    const total = l + r;
    const strength = smoothstep(0.008, 0.075, total);
    this.confidence = damp(this.confidence, strength, 58, dt);
    if (strength === 0) {
      this.dx = damp(this.dx, 0, 38, dt);
      this.dz = damp(this.dz, 0, 38, dt);
      return;
    }
    const share = l / total;
    this.left = share;
    const x = (this.L.x * l + this.R.x * r) / total - mx;
    const z = (this.L.z * l + this.R.z * r) / total - mz;
    // The other leg is already reaching for its next plant. A single toe catching
    // a curb should move the balance target only part of a stride.
    const gain = 0.78 * strength * clamp((rag.source.rig.height * 0.105) / Math.max(1e-5, Math.hypot(x, z)));
    this.dx = damp(this.dx, x * gain, 31, dt);
    this.dz = damp(this.dz, z * gain, 31, dt);
  }
}

/** One side can touch a ledge while the opposite hand is still over open air. */
export class SideLoad {
  readonly palm = new SurfaceLoad();
  readonly forearm = new SurfaceLoad();
  arm = 0;

  constructor(readonly side: 1 | -1) {}

  readArm(rag: Rag, weight: number): void {
    this.arm =
      this.palm.read(rag, this.side > 0 ? H.handL : H.handR, weight) +
      this.forearm.read(rag, this.side > 0 ? H.foreArmL : H.foreArmR, weight);
  }
}

export class GroundLoad {
  readonly L = new SideLoad(1);
  readonly R = new SideLoad(-1);

  at(side: number): SideLoad {
    return side > 0 ? this.L : this.R;
  }

  readArms(rag: Rag, weight: number): void {
    this.L.readArm(rag, weight);
    this.R.readArm(rag, weight);
  }
}
