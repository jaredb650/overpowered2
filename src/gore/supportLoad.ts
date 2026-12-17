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
let exclude: Rag | undefined;
let base: RAPIER.Collider | undefined;
let best = 0;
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
  const group = other.collisionGroups() >>> 16;
  if (!(group & CG.World) && !(exclude && group & CG.Ragdoll && exclude.contactBone(other) < 0)) return;
  if (other.isSensor()) return;
  const before = impulse;
  world!.contactPair(sensor!, other, readFace);
  if (exclude && impulse - before > best) {
    base = other;
    best = impulse - before;
  }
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

  base?: RAPIER.Collider;

  read(rag: Rag, bone: number, weight: number, piles = false): number {
    this.force = 0;
    this.base = undefined;
    const shape = rag.contactShape(bone);
    if (!shape || rag.physics.stepped === false) return 0;
    impulse = x = y = z = best = 0;
    exclude = piles ? rag : undefined;
    world = rag.physics.world;
    sensor = shape;
    world.contactPairsWith(shape, readPair);
    this.base = base;
    exclude = base = sensor = world = undefined;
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
  readonly knee = new SurfaceLoad();
  readonly sole = new SurfaceLoad();
  arm = 0;
  leg = 0;
  armShare = 0;
  legShare = 0;

  constructor(readonly side: 1 | -1) {}

  readArm(rag: Rag, weight: number, piles = false): void {
    this.arm =
      this.palm.read(rag, this.side > 0 ? H.handL : H.handR, weight, piles) +
      this.forearm.read(rag, this.side > 0 ? H.foreArmL : H.foreArmR, weight, piles);
  }

  sample(rag: Rag, weight: number, dt: number): void {
    this.readArm(rag, weight, true);
    this.leg =
      this.knee.read(rag, this.side > 0 ? H.shinL : H.shinR, weight, true) +
      this.sole.read(rag, this.side > 0 ? H.footL : H.footR, weight, true);
    this.armShare = damp(this.armShare, smoothstep(0.005, 0.19, this.arm), 20, dt);
    this.legShare = damp(this.legShare, smoothstep(0.008, 0.25, this.leg), 20, dt);
  }
}

export class GroundLoad {
  readonly L = new SideLoad(1);
  readonly R = new SideLoad(-1);
  private readonly core = new SurfaceLoad();
  private readonly limbs = [
    this.L.palm,
    this.L.forearm,
    this.R.palm,
    this.R.forearm,
    this.L.knee,
    this.L.sole,
    this.R.knee,
    this.R.sole,
  ];
  private readonly other = [H.hips, H.chest, H.spine, H.thighL, H.thighR, H.upperArmL, H.upperArmR];
  base?: RAPIER.Collider;
  confidence = 0;
  unloaded = 0;
  left = 0.5;
  drive = 0;

  at(side: number): SideLoad {
    return side > 0 ? this.L : this.R;
  }

  readArms(rag: Rag, weight: number): void {
    this.L.readArm(rag, weight);
    this.R.readArm(rag, weight);
  }

  /** Only while trying to rise. Other bodies can be braced against in a pile.
   * The nearest limb of this very chain never counts as external support. */
  sample(rag: Rag, dt: number): void {
    if (rag.physics.stepped === false) return;
    const weight = stepWeight(rag);
    const { L, R } = this;
    L.sample(rag, weight, dt);
    R.sample(rag, weight, dt);
    const limbs = L.arm + R.arm + L.leg + R.leg;
    let total = limbs;
    this.base = undefined;
    let peak = 0;
    for (const patch of this.limbs) {
      if (patch.force > peak) {
        peak = patch.force;
        this.base = patch.base;
      }
    }
    // A body on its back can sit up on its pelvis before the first palm
    // finds purchase. Only search beyond the limbs when they carry little.
    if (limbs < 0.08)
      for (const bone of this.other) {
        const f = this.core.read(rag, bone, weight, true);
        total += f;
        if (f > peak) {
          peak = f;
          this.base = this.core.base;
        }
        if (total >= 0.08) break;
      }
    this.unloaded = this.base ? 0 : this.unloaded + dt;
    // Motors already carry much of the limb weight at full extension.
    // Unloading a planted knee during the push is expected. Only a loss of
    // all support should remove the entire lift.
    this.confidence = damp(this.confidence, this.base ? 1 : 0, this.base ? 34 : 12, dt);
    this.drive = this.base ? this.confidence * (0.88 + 0.12 * smoothstep(0, 0.002, limbs)) : 0;
    this.left = clamp(0.5 + 0.5 * (L.armShare - R.armShare));
  }

  /** Lying on the back often puts the point of the elbow on the floor
   * while the wrist is still up. The distal end of the upper arm can take
   * that contact. Exclude the shoulder and the middle of the sleeve. */
  elbow(rag: Rag, side: number): boolean {
    const upper = side > 0 ? H.upperArmL : H.upperArmR;
    const fore = side > 0 ? H.foreArmL : H.foreArmR;
    if (!rag.mask[fore] || this.core.read(rag, upper, stepWeight(rag), true) < 0.008) return false;
    const range = rag.source.rig.height * 0.073;
    return temp.set(this.core.x, this.core.y, this.core.z).distanceToSquared(rag.partFor(fore).p) < range * range;
  }

  /** Lead with the capable leg. The opposite arm stays planted longer in
   * both authored get-ups. A genuinely even choice keeps the seeded variation. */
  lead(armL: number, armR: number, legL: number, legR: number, fallback: number): number {
    const { L, R } = this;
    const post = (armR - armL) * 1.3 + R.armShare * armR - L.armShare * armL;
    const step = (legL - legR) * 1.5 + 0.52 * (L.legShare * legL - R.legShare * legR);
    const bias = post + step;
    return Math.abs(bias) < 0.14 ? fallback : Math.sign(bias);
  }
}
