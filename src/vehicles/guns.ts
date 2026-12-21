/**
 * The two guns the player actually sees: the 20 mm rotary cannon on its door pintle (the spec is still called `M134`, which
 * is what it was before the door gun's rework) and the Harrow's chin cannon.
 *
 * Both are ordinary world objects and not viewmodels. A gun on an aircraft has to be there for someone watching from the
 * ground too, and in the world scene the muzzle needs no correction for a second camera: a tracer leaves it exactly.
 * Barrels run along -Z, so a gun takes the same yaw and pitch as the camera behind it.
 */
import * as THREE from 'three';
import { doorGunBody, doorGunDrum } from './doorGunModel';
import { dampAngle, damp } from '../core/math';
import type { FramePalette } from '../frame/models/palette';
import { createFrameBuilder } from '../frame/models/palette';
import type { Point } from '../progression/callins/airframe';
import { ModelBuilder, type ModelMaterials } from '../progression/modelkit';

export interface GunExtra {
  readonly group: THREE.Group;
  /** Live visual state update (e.g. sword blade extension 0..1, shield barrier alpha 0..1, mode 0/1). */
  setActive?(amount: number, mode?: number): void;
}

export interface GunSpec {
  name: string;
  /** What stays put on the mount. */
  build(b: ModelBuilder): void;
  /** What moves when it fires: a Gatling's barrel cluster, or a cannon's barrel on its slide. */
  moving(b: ModelBuilder): void;
  /** Optional articulated/translucent attachment (energy sword blade, shield wall, glowing coils). */
  extra?(materials: ModelMaterials, palette: FramePalette): GunExtra;
  /** In the gun's own space. */
  muzzle: Point;
  /** Barrels this far behind the aim, as a rate: the weight the gun has when it is swung. */
  follow: number;
  /** How fast a slide runs back out after it recoils. */
  return: number;
  scale?: number;
}

const contactForward = new THREE.Vector3(), contactAim = new THREE.Vector3();
const contactRotation = new THREE.Quaternion();
const contactEuler = new THREE.Euler(0, 0, 0, 'YXZ');

export class Gun {
  private readonly contact = new THREE.Vector3();
  private readonly axis = new THREE.Vector3();
  private planted = 0;

  plant(at: THREE.Vector3, weight: number, axis: THREE.Vector3): void {
    this.axis.copy(axis);
    this.contact.copy(at);
    this.planted = weight;
  }

  /** The shoulder moved with the waist after aiming. Keep the ram on the original puncture
   * through the hard stop and release it as the return cylinders draw the pole back. */
  alignStroke(): void {
    if (!this.planted) return;
    const v = contactAim.subVectors(this.contact, this.root.position);
    if (v.lengthSq() > 0.1 && this.bore(contactForward).dot(v) > 0 && this.axis.lengthSq() > 0.99) {
      // Let the elbow compensate for the torso lean. Project the bearing onto the impact
      // line, accounting for the off-centre bore and the mirrored arm. Bound the reach
      // of the joint if the pilot steers hard while the stake is being withdrawn.
      const offset = contactForward.set(-this.axis.z, 0, this.axis.x).normalize()
        .multiplyScalar(this.spec.muzzle[0] * this.root.scale.x);
      v.addScaledVector(this.axis, -v.dot(this.axis)).sub(offset).clampLength(0, 0.85);
      this.root.position.addScaledVector(v, this.planted);
      v.subVectors(this.contact, this.root.position).sub(offset).addScaledVector(this.axis, 1.4);
      contactEuler.set(Math.atan2(v.y, Math.hypot(v.x, v.z)), Math.atan2(-v.x, -v.z), 0);
      this.root.quaternion.slerp(contactRotation.setFromEuler(contactEuler), this.planted);
    }
    this.planted = 0;
  }

  /** The pivot. Parent to the scene only, like `Airframe.root`. */
  readonly root = new THREE.Group();
  private readonly moving: THREE.Group;
  private readonly extra: GunExtra | null = null;
  private yaw = 0;
  private pitch = 0;
  private slide = 0;
  private poseYaw = 0;
  private posePitch = 0;
  private poseRoll = 0;
  private poseExtend = 0;
  private trackMult = 1;

  /** `mirror`: the model flipped left to right, for an arm on the other side from the one it was drawn for (the Frame's loadout). */
  constructor(materials: ModelMaterials, scene: THREE.Scene, private readonly spec: GunSpec, mirror = false, palette?: FramePalette) {
    const fixed = palette ? createFrameBuilder(palette) : new ModelBuilder();
    spec.build(fixed);
    const moving = palette ? createFrameBuilder(palette) : new ModelBuilder();
    spec.moving(moving);
    this.moving = materials.group(moving, materials.nearby);
    this.root.name = spec.name;
    this.root.rotation.order = 'YXZ';
    this.root.scale.setScalar(spec.scale ?? 1);
    if (mirror) this.root.scale.x = -this.root.scale.x;
    this.root.add(materials.group(fixed, materials.nearby), this.moving);
    if (spec.extra && palette) {
      this.extra = spec.extra(materials, palette);
      this.moving.add(this.extra.group);
    } else if (spec.extra) {
      this.extra = spec.extra(materials, {
        id: 'bureau', name: 'Bureau Standard', primary: '#15181d', secondary: '#2b313a', plate: '#47505c',
        steel: '#6b7582', iron: '#1e2228', dark: '#0b0d10', accent: '#a5894b', glow: '#ff2a1a',
        secondaryGlow: '#ffaa30', thruster: '#ff8828', thrusterCore: '#fff0b8',
      });
      this.moving.add(this.extra.group);
    }
    this.root.visible = false;
    scene.add(this.root);
  }

  /** Sets the aim at once, as when the player first takes the seat. */
  snap(yaw: number, pitch: number): void {
    this.yaw = yaw;
    this.pitch = pitch;
  }

  /** Multiplier on `spec.follow` tracking speed (e.g. V-Crest Duelist head = 1.15). */
  setTrackMult(mult: number): void {
    this.trackMult = Math.max(0.25, mult);
  }

  /** Temporary additive swing / guard / thrust pose offset applied around the gun pivot. */
  setPoseOffset(yaw: number, pitch: number, roll: number, extendZ = 0): void {
    this.poseYaw = yaw;
    this.posePitch = pitch;
    this.poseRoll = roll;
    this.poseExtend = extendZ;
    // Arm plugins run after point(). Display this frame's guard, thrust or cut immediately.
    this.applyPose();
  }

  private applyPose(): void {
    this.root.rotation.set(this.pitch + this.posePitch, this.yaw + this.poseYaw, this.poseRoll);
    this.moving.position.z = this.slide + this.poseExtend;
  }

  /** Updates optional dynamic attachment state (blade ignition, shield barrier, ammo glow). */
  setActive(amount: number, mode = 0): void {
    this.extra?.setActive?.(amount, mode);
  }

  /** Call once a frame. The gun swings after the aim, and the slide runs back out. */
  point(pivot: THREE.Vector3, yaw: number, pitch: number, dt: number): void {
    const { root, spec } = this;
    const rate = spec.follow * this.trackMult;
    this.yaw = dampAngle(this.yaw, yaw, rate, dt);
    this.pitch = damp(this.pitch, pitch, rate, dt);
    this.slide = damp(this.slide, 0, spec.return, dt);
    root.visible = true;
    root.position.copy(pivot);
    this.applyPose();
  }

  /** Radians to turn the moving part about the bore. */
  turn(radians: number): void {
    this.moving.rotation.z += radians;
  }

  recoil(metres: number): void {
    this.slide = metres;
  }

  /** In world space, valid from the last `point`. */
  muzzle(out: THREE.Vector3): THREE.Vector3 {
    const m = this.spec.muzzle;
    return out.set(m[0], m[1], m[2]).multiply(this.root.scale).applyQuaternion(this.root.quaternion).add(this.root.position);
  }

  /** Which way it is pointing. */
  bore(out: THREE.Vector3): THREE.Vector3 {
    return out.set(0, 0, -1).applyQuaternion(this.root.quaternion);
  }

  hide(): void {
    this.root.visible = false;
  }

  dispose(): void {
    this.root.removeFromParent();
    this.root.traverse(obj => {
      const m = obj as THREE.Mesh;
      if (m.geometry) m.geometry.dispose();
    });
  }
}

const IRON = '#3a4148';
const GUNMETAL = '#4d565f';
const WORN = '#6a747d';
const ALONG_Z: readonly [number, number, number] = [Math.PI / 2, 0, 0];

export const M134: GunSpec = {
  name: 'm134',
  build: doorGunBody,
  moving: doorGunDrum,
  muzzle: [0, 0, -1],
  follow: 26,
  return: 30,
};

function cannonBody(b: ModelBuilder): void {
  b.box(0.62, 0.34, 0.62, IRON, { at: [0, 0, 0.1] });
  b.box(0.3, 0.26, 1.15, GUNMETAL, { at: [0, 0.02, -0.28] });
  b.cyl(0.11, 0.11, 0.5, 10, IRON, { at: [0, 0.02, -0.92], rot: ALONG_Z });
  // The belt runs up over the shoulder into the hull.
  for (let i = 0; i < 5; i++) b.box(0.2, 0.04, 0.16, i % 2 ? WORN : GUNMETAL, { at: [0.26, 0.1 + i * 0.1, 0.28 + i * 0.08], rot: [0.7, 0, 0.1] });
}

function cannonBarrel(b: ModelBuilder): void {
  b.cyl(0.058, 0.058, 1.7, 10, IRON, { at: [0, 0.02, -1.8], rot: ALONG_Z });
  b.cyl(0.09, 0.09, 0.2, 10, GUNMETAL, { at: [0, 0.02, -2.62], rot: ALONG_Z });
  b.box(0.2, 0.05, 0.1, IRON, { at: [0, 0.02, -2.68] });
}

export const CHIN_CANNON: GunSpec = {
  name: 'chin-cannon',
  build: cannonBody,
  moving: cannonBarrel,
  muzzle: [0, 0.02, -2.75],
  follow: 16,
  return: 16,
  scale: 1.15,
};
