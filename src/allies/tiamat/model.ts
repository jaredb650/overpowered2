/**
 * Bespoke 3D visual rig for **TIAMAT** — Council Annihilation Engine (`TiamatModel`).
 *
 * Uses the full 22,000-triangle SDF-baked `tiamat` character mesh (`tools/bake/archetypes/tiamat.ts`) with
 * realistic Juggernaut-class heroic proportions (~3.26 m tall, muscular bio-chimera limbs, weathered Council
 * armor plates, small intimidating horned helmet hunkered deep inside an iron gorget between towering spiked
 * pauldrons) driven by `HumanoidAnimator` (`tiamat` heavy gait style), plus live articulated heavy weapons
 * mounted directly onto his skinned bones:
 *   - Left-shoulder **105 mm Siege Howitzer** (`HOWITZER_ARM`) on `bones[chest]` (outboard of left pauldron)
 *   - Right-forearm **30 mm 3-Barrel Rotary Vulcan** (`VULCAN30_ARM`) on `bones[foreArmR]`
 *   - Left-hand **Articulated 3-Talon Siege Grab Claw** on `bones[handL]` (`clawGripWorld` anchor)
 *   - **Twin Ocular Beam Sockets** (`leftEyeWorld` / `rightEyeWorld`) + rage flare lenses on `bones[head]`
 *
 * Keeps a lightweight fallback proxy rig with identical Juggernaut proportions for synchronous headless unit tests
 * or the brief millisecond window before the baked mesh finishes streaming.
 */
import * as THREE from 'three';
import type { CharacterInstance, Ctx, LocomotionInput } from '../../core/contracts';
import { HumanoidBone as H } from '../../characters/rig';
import { clamp } from '../../core/math';
import type { GunSpec } from '../../vehicles/guns';
import { HOWITZER_ARM } from '../../frame/models/howitzer105';
import { VULCAN30_ARM } from '../../frame/models/vulcan30';
import {
  ModelBuilder,
  type ModelMaterials,
} from '../../progression/modelkit';
import { orbitalMaterials } from '../../progression/callins/orbital';

function chamferBox(w: number, h: number, d: number, _bevel = 0.02): THREE.BufferGeometry {
  return new THREE.BoxGeometry(w, h, d);
}

function buildGunSpec(spec: GunSpec, materials: ModelMaterials): { root: THREE.Group; moving: THREE.Group } {
  const root = new THREE.Group();
  const bodyB = new ModelBuilder();
  spec.build(bodyB);
  root.add(materials.group(bodyB, materials.nearby));
  const moving = new THREE.Group();
  if (spec.moving) {
    const movB = new ModelBuilder();
    spec.moving(movB);
    moving.add(materials.group(movB, materials.nearby));
  }
  root.add(moving);
  return { root, moving };
}

export type TiamatClawAction =
  | 'idle'
  | 'windup'
  | 'sweep'
  | 'grab_hold'
  | 'throw_release'
  | 'roar'
  | 'vulcan_windup'
  | 'vulcan_fire'
  | 'howitzer_aim'
  | 'howitzer_fire'
  | 'palm_charge'
  | 'palm_blast_release'
  | 'taunt_chestbeat'
  | 'taunt_beckon'
  | 'taunt_flex';

export interface TiamatPoseInput {
  /** Horizontal travel speed in m/s (0 = idle, ~6.8 brisk stride, ~10.8 relentless charge). */
  speed: number;
  /** True while charging aggressively at > 8 m/s. */
  charging: boolean;
  /** Target relative head yaw in radians. */
  headYaw: number;
  /** Target relative head pitch in radians. */
  headPitch: number;
  /** Target relative shoulder-howitzer yaw in radians. */
  howitzerYaw: number;
  /** Target relative shoulder-howitzer elevation in radians. */
  howitzerPitch: number;
  /** Right-arm 30 mm vulcan relative yaw in radians. */
  vulcanYaw: number;
  /** Right-arm 30 mm vulcan elevation in radians. */
  vulcanPitch: number;
  /** Right-arm 30 mm vulcan spin speed (0..1). */
  vulcanSpinRate: number;
  /** Upper-body / full-body combat action or animated taunt mode. */
  clawAction: TiamatClawAction;
  /** Normalized 0..1 progress through the active combat action or taunt. */
  clawPhase: number;
  /** 0 = claws splayed open, 1 = claws clamped tight around a grabbed soldier. */
  clawGrip: number;
  /** 0..1 jaw/rage glow intensity (1 during eye-beam charge/fire or combat roar). */
  jawOpen: number;
  /** 0..1 eye charge/fire flare intensity (spikes during twin red eye-beams). */
  eyeRage: number;
  /** 0..1 brief white-hot damage flash when hit. */
  hitFlash: number;
  /** 0 = inactive, >0..1 = snappy mobile left-arm uncharged red palm ball thrust overlay. */
  palmShotPhase?: number;
  /** 0..1 = growing unstable crimson Lance plasma orb charging in his left palm. */
  palmChargeLevel?: number;
}

const CHASSIS_DARK = '#2c353b';
const CHASSIS_MID = '#424e56';
const PISTON_STEEL = '#9ca7b0';
const WAR_STRIPE_MAIN = '#b42018';
const CLAW_TIP_STEEL = '#c8d2da';
const EYE_CORE = '#ff3814';

/** Exact Juggernaut-scale unit multiplier (`archetypes.ts` `tiamat` = 1.76). */
const TIAMAT_SCALE = 1.76;

const _v0 = new THREE.Vector3();
const _v1 = new THREE.Vector3();
const _qOverride = new THREE.Quaternion();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');

const _loco: LocomotionInput = {
  speed: 0,
  moveX: 0,
  moveZ: 0,
  aimYaw: 0,
  aimPitch: 0,
  grounded: true,
};

interface MovingParts {
  barrels?: THREE.Object3D;
  slide?: THREE.Object3D;
  slideRest?: THREE.Vector3;
}

export class TiamatModel {
  readonly root = new THREE.Group();

  // ---- Active Baked Character (real game) + Lightweight Fallback Proxy (headless tests / preload) -------------
  private char: CharacterInstance | null = null;
  private loadingChar = false;
  private disposed = false;
  private readonly fallbackRoot = new THREE.Group();
  private readonly fallbackHead = new THREE.Group();
  private readonly fallbackChest = new THREE.Group();
  private readonly fallbackForeArmR = new THREE.Group();
  private readonly fallbackHandL = new THREE.Group();

  // ---- Mounted Heavy Weapons & Eye-Beam Anchors (reparented onto real Character bones when loaded!) -----------
  private readonly howitzerMount = new THREE.Group();
  private readonly howitzerYawPivot = new THREE.Group();
  private readonly howitzerPitchPivot = new THREE.Group();
  private readonly howitzerMuzzleAnchor = new THREE.Object3D();
  private readonly howitzerMoving: MovingParts;

  private readonly vulcanMount = new THREE.Group();
  private readonly vulcanMuzzleAnchor = new THREE.Object3D();
  private readonly vulcanMoving: MovingParts;

  private readonly clawMount = new THREE.Group();
  private readonly clawFingers: THREE.Group[] = [];
  private readonly clawGripAnchor = new THREE.Object3D();
  private readonly leftPalmAnchor = new THREE.Object3D();
  private readonly palmOrbMat: THREE.ShaderMaterial;
  private readonly palmOrbGeo: THREE.IcosahedronGeometry;
  private readonly palmChargeOrb: THREE.Mesh;
  private readonly palmChargeHalo: THREE.Mesh;

  private readonly eyeAnchorL = new THREE.Object3D();
  private readonly eyeAnchorR = new THREE.Object3D();
  private readonly eyeFlareMat: THREE.MeshBasicMaterial;
  private readonly eyeFlareL: THREE.Mesh;
  private readonly eyeFlareR: THREE.Mesh;

  // ---- Dynamic Animation State --------------------------------------------------------------------------------
  private stridePhase = 0;
  private lastStepHalf = 0;
  private vulcanAngle = 0;
  private howitzerRecoil = 0;
  private howitzerYawCurr = 0;
  private howitzerPitchCurr = 0;
  private lastAction: TiamatClawAction = 'idle';
  private animTime = 0;
  private actionBlendLeft = 0;
  private readonly prevActionQ = new Map<number, THREE.Quaternion>();

  /** Fires true on the frame a heavy footfall lands so the controller can emit dust & footsteps. */
  footstepNow = false;
  /** World side sign of the foot that just landed (+1 left, -1 right). */
  footstepSide = 1;

  constructor(materials: ModelMaterials, private readonly ctx?: Ctx) {
    this.root.name = 'tiamat-ally';

    // 1. Build fallback proxy with exact Juggernaut-class proportions (3.26 m tall, small head)
    this.buildFallbackProxy(materials);
    this.root.add(this.fallbackRoot);

    // 2. Build live mounted heavy weapon rigs + eye sockets + left-palm crimson Lance charge orb
    this.howitzerMoving = this.buildShoulderHowitzer(materials);
    this.vulcanMoving = this.buildRightVulcan(materials);
    this.buildLeftSiegeClaw(materials);

    // Left-palm crimson Lance energy charge orb (reuses Lance/Orbital plasma turbulence shader tinted blazing red)
    this.palmOrbMat = orbitalMaterials().column;
    this.palmOrbMat.uniforms.uRim!.value = new THREE.Color('#ff2210').multiplyScalar(3.4);
    this.palmOrbMat.uniforms.uCore!.value = new THREE.Color('#fff2e4').multiplyScalar(6.4);
    this.palmOrbGeo = new THREE.IcosahedronGeometry(1, 3);
    this.palmChargeOrb = new THREE.Mesh(this.palmOrbGeo, this.palmOrbMat);
    this.palmChargeHalo = new THREE.Mesh(this.palmOrbGeo, this.palmOrbMat);
    this.palmChargeOrb.visible = false;
    this.palmChargeHalo.visible = false;
    this.palmChargeOrb.frustumCulled = false;
    this.palmChargeHalo.frustumCulled = false;
    this.leftPalmAnchor.add(this.palmChargeOrb, this.palmChargeHalo);

    // Twin eye-beam sockets & dynamic charge flare orbs (exact coordinates matching `tools/bake/archetypes/tiamat.ts`)
    this.eyeAnchorL.position.set(0.034 * TIAMAT_SCALE, 0.090 * TIAMAT_SCALE, 0.104 * TIAMAT_SCALE);
    this.eyeAnchorR.position.set(-0.034 * TIAMAT_SCALE, 0.090 * TIAMAT_SCALE, 0.104 * TIAMAT_SCALE);
    this.eyeFlareMat = new THREE.MeshBasicMaterial({
      color: new THREE.Color(EYE_CORE),
      transparent: true,
      opacity: 0.0,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const flareGeo = new THREE.SphereGeometry(0.042, 10, 8);
    this.eyeFlareL = new THREE.Mesh(flareGeo, this.eyeFlareMat);
    this.eyeFlareR = new THREE.Mesh(flareGeo, this.eyeFlareMat);
    this.eyeAnchorL.add(this.eyeFlareL);
    this.eyeAnchorR.add(this.eyeFlareR);

    // Attach to fallback bones initially (reparented cleanly to real baked `Character` bones once ready!)
    this.attachGearToBones(this.fallbackChest, this.fallbackHead, this.fallbackForeArmR, this.fallbackHandL);

    // 3. Kick off loading the real 22k-tri SDF-baked `tiamat` Character mesh when running in-game
    this.ensureBakedCharacter();
  }

  /** Attaches the baked `tiamat` 22k-tri mesh + PBR atlas synchronously if preloaded, else loads and swaps in. */
  ensureBakedCharacter(): void {
    const lib = this.ctx?.characters;
    if (!lib || this.char || this.loadingChar || this.disposed) return;

    const mountSpawned = (spawned: CharacterInstance): void => {
      this.char = spawned;
      this.char.root.position.set(0, 0, 0);
      this.char.root.rotation.set(0, 0, 0);
      this.char.setLod?.(0);
      this.char.setShadowActive?.(true);
      this.root.add(this.char.root);
      this.fallbackRoot.visible = false;

      // CRITICAL: `this.char.root` stays at local (0,0,0) inside `this.root` (which carries TIAMAT's world
      // position & yaw). Setting `treadmill = true` tells `HumanoidAnimator` to drive full Juggernaut walk &
      // run leg strides directly from `_loco.speed` / `_loco.moveZ` and fire `onFootstep` on real foot plants!
      const anim = this.char.anim as unknown as {
        treadmill?: boolean;
        onFootstep?: ((x: number, y: number, z: number, strength: number) => void) | null;
      };
      anim.treadmill = true;
      anim.onFootstep = () => {
        this.footstepNow = true;
        this.footstepSide = this.footstepSide > 0 ? -1 : 1;
      };

      // Reparent shoulder 105 mm howitzer, right-arm 30 mm vulcan, left siege claw, and twin eye anchors
      // directly onto the live skinned bones of the 22k-tri baked TIAMAT skeleton!
      this.attachGearToBones(
        this.char.bones[H.chest]!,
        this.char.bones[H.head]!,
        this.char.bones[H.foreArmR]!,
        this.char.bones[H.handL]!,
      );
      this.root.updateMatrixWorld(true);
    };

    // Fast path: if CallInManager already preloaded 'tiamat', spawn synchronously on Frame 0 (zero proxy flash!)
    try {
      const immediate = lib.spawn('tiamat');
      if (immediate) {
        mountSpawned(immediate);
        return;
      }
    } catch {
      // Not loaded yet — fall through to async load below.
    }

    this.loadingChar = true;
    void lib
      .load(['tiamat'])
      .then(() => {
        if (this.disposed || this.char) return;
        mountSpawned(lib.spawn('tiamat'));
      })
      .catch(err => {
        console.warn('[tiamat] Failed to load baked tiamat character; keeping proxy rig', err);
      })
      .finally(() => {
        this.loadingChar = false;
      });
  }

  private attachGearToBones(
    chestBone: THREE.Object3D,
    headBone: THREE.Object3D,
    foreArmRBone: THREE.Object3D,
    handLBone: THREE.Object3D,
  ): void {
    // Left-shoulder 105 mm howitzer turret mounted on a compact armored dorsal pylon over left pauldron
    // (chest bone is at y = 1.25 * 1.76 = 2.20 m; left shoulder sits at x = +0.57, y = +0.41)
    this.howitzerMount.position.set(0.68, 0.56, -0.14);
    this.howitzerMount.rotation.set(0, 0, 0);
    chestBone.add(this.howitzerMount);

    // Right-forearm 30 mm 3-barrel vulcan clamped tightly along outer-front of TIAMAT's muscular right forearm
    this.vulcanMount.position.set(-0.10, -0.30, 0.14);
    this.vulcanMount.rotation.set(Math.PI * 0.5, 0, -0.16);
    foreArmRBone.add(this.vulcanMount);

    // Left-hand articulated 3-talon forged-steel siege claw fitted snugly onto his heavy left gauntlet
    this.clawMount.position.set(0.03, -0.16, 0.03);
    this.clawMount.rotation.set(0, 0, 0.18);
    handLBone.add(this.clawMount);

    // Twin ocular red-beam sockets locked directly inside his sculpted visor slits on the head bone
    headBone.add(this.eyeAnchorL);
    headBone.add(this.eyeAnchorR);
  }

  /** Lightweight Juggernaut-proportioned fallback proxy used only in headless tests or before mesh streams in. */
  private buildFallbackProxy(materials: ModelMaterials): void {
    const s = TIAMAT_SCALE;
    const b = new ModelBuilder();
    // Realistic Juggernaut-ratio proxy: 3.26 m tall, broad hunched torso, athletic legs, small human-sized helmet
    b.solid(chamferBox(0.96, 0.88, 0.64, 0.06), CHASSIS_DARK, { at: [0, 1.32 * s, 0] });
    b.solid(chamferBox(0.58, 0.42, 0.44, 0.04), CHASSIS_MID, { at: [0, 1.0 * s, 0] });
    for (const side of [-1, 1] as const) {
      b.cyl(0.18, 0.14, 0.85 * s, 10, CHASSIS_DARK, { at: [side * 0.28, 0.45 * s, 0] });
      b.cyl(0.16, 0.13, 0.52 * s, 10, CHASSIS_MID, { at: [side * 0.66, 1.24 * s, 0.02], rot: [0, 0, side * 0.24] });
    }
    // Small human-sized head (~0.33 m wide)
    b.solid(chamferBox(0.32, 0.36, 0.34, 0.04), CHASSIS_DARK, { at: [0, 1.71 * s, 0.04] });
    this.fallbackRoot.add(materials.group(b, materials.nearby));

    // Align fallback bone pivots with exact scaled `humanoidRig('tiamat')` positions
    this.fallbackChest.position.set(0, 1.25 * s, 0);
    this.fallbackHead.position.set(0, 1.62 * s, 0.02 * s);
    this.fallbackForeArmR.position.set(-0.76 * s * 0.55, 1.18 * s, 0.04 * s);
    this.fallbackHandL.position.set(0.86 * s * 0.55, 0.96 * s, 0.08 * s);
    this.fallbackRoot.add(this.fallbackChest, this.fallbackHead, this.fallbackForeArmR, this.fallbackHandL);
  }

  private buildShoulderHowitzer(materials: ModelMaterials): MovingParts {
    // Sleek armored mounting bracket & rotary turret ring
    const pylonB = new ModelBuilder();
    pylonB.solid(chamferBox(0.24, 0.30, 0.28, 0.03), CHASSIS_DARK, { at: [-0.08, -0.10, 0] });
    pylonB.cyl(0.13, 0.15, 0.12, 12, PISTON_STEEL, { at: [0, 0.06, 0] });
    this.howitzerMount.add(materials.group(pylonB, materials.nearby));

    this.howitzerYawPivot.position.set(0, 0.11, 0);
    this.howitzerMount.add(this.howitzerYawPivot);

    const yokeB = new ModelBuilder();
    yokeB.solid(chamferBox(0.22, 0.24, 0.34, 0.03), CHASSIS_MID, { at: [0, 0.10, -0.02] });
    yokeB.solid(chamferBox(0.05, 0.20, 0.26, 0.015), WAR_STRIPE_MAIN, { at: [0.12, 0.12, 0.0] });
    this.howitzerYawPivot.add(materials.group(yokeB, materials.nearby));

    this.howitzerPitchPivot.position.set(0, 0.16, 0.04);
    this.howitzerYawPivot.add(this.howitzerPitchPivot);

    // Real 105 mm Howitzer model scaled proportionally to TIAMAT's 3.26 m Juggernaut frame (0.28x)
    const built = buildGunSpec(HOWITZER_ARM, materials);
    const cannonWrap = new THREE.Group();
    cannonWrap.scale.setScalar(0.28);
    cannonWrap.rotation.y = Math.PI; // Frame weapons point -Z; character faces +Z
    cannonWrap.position.set(0, 0, -0.06);
    cannonWrap.add(built.root);
    this.howitzerPitchPivot.add(cannonWrap);

    this.howitzerMuzzleAnchor.position.set(0, 0, 1.38);
    this.howitzerPitchPivot.add(this.howitzerMuzzleAnchor);

    return {
      slide: built.moving,
      slideRest: built.moving.position.clone(),
    };
  }

  private buildRightVulcan(materials: ModelMaterials): MovingParts {
    // Compact armored recoil saddle clamping the 30 mm rotary cannon onto TIAMAT's right forearm
    const clampB = new ModelBuilder();
    clampB.solid(chamferBox(0.24, 0.22, 0.38, 0.03), CHASSIS_DARK, { at: [0, 0.04, -0.04] });
    clampB.solid(chamferBox(0.05, 0.16, 0.28, 0.015), WAR_STRIPE_MAIN, { at: [-0.12, 0.04, -0.04] });
    clampB.cyl(0.035, 0.035, 0.34, 8, PISTON_STEEL, { at: [0.11, 0.04, 0.02], rot: [Math.PI / 2, 0, 0] });
    this.vulcanMount.add(materials.group(clampB, materials.nearby));

    // Real 30 mm 3-barrel GAU-19 Vulcan scaled proportionally to TIAMAT's muscular forearm (0.31x)
    const built = buildGunSpec(VULCAN30_ARM, materials);
    const gunWrap = new THREE.Group();
    gunWrap.scale.setScalar(0.31);
    gunWrap.rotation.y = Math.PI;
    gunWrap.position.set(0, -0.04, 0.06);
    gunWrap.add(built.root);
    this.vulcanMount.add(gunWrap);

    this.vulcanMuzzleAnchor.position.set(0, -0.04, 1.08);
    this.vulcanMount.add(this.vulcanMuzzleAnchor);

    return { barrels: built.moving };
  }

  private buildLeftSiegeClaw(materials: ModelMaterials): void {
    // Sleek, realistic hydraulic 3-talon siege gauntlet fitted cleanly onto TIAMAT's heavy left fist
    const cuffB = new ModelBuilder();
    cuffB.solid(chamferBox(0.24, 0.16, 0.24, 0.03), CHASSIS_DARK, { at: [0, 0.02, 0] });
    cuffB.solid(chamferBox(0.05, 0.14, 0.18, 0.015), WAR_STRIPE_MAIN, { at: [0.12, 0.02, 0] });
    cuffB.cyl(0.03, 0.03, 0.18, 8, PISTON_STEEL, { at: [0, 0.02, 0.12], rot: [0, 0, Math.PI / 2] });
    this.clawMount.add(materials.group(cuffB, materials.nearby));

    const fingerAngles = [0, (Math.PI * 2) / 3, (Math.PI * 4) / 3];
    for (let i = 0; i < 3; i++) {
      const a = fingerAngles[i]!;
      const fingerPivot = new THREE.Group();
      fingerPivot.position.set(Math.cos(a) * 0.11, -0.06, Math.sin(a) * 0.11);
      fingerPivot.rotation.y = -a + Math.PI / 2;

      const fB = new ModelBuilder();
      fB.solid(chamferBox(0.065, 0.20, 0.072, 0.014), CHASSIS_MID, { at: [0, -0.09, 0.015], rot: [0.22, 0, 0] });
      fB.cyl(0.038, 0.008, 0.22, 4, CLAW_TIP_STEEL, {
        at: [0, -0.25, 0.03],
        rot: [-0.30, Math.PI / 4, 0],
      });
      fingerPivot.add(materials.group(fB, materials.nearby));
      this.clawMount.add(fingerPivot);
      this.clawFingers.push(fingerPivot);
    }

    // World anchor inside the 3-talon grip where grabbed soldiers are clutched
    this.clawGripAnchor.position.set(0, -0.28, 0.06);
    this.clawMount.add(this.clawGripAnchor);

    // Emitter anchor slightly ahead of his open left palm for crimson Lance energy balls
    this.leftPalmAnchor.position.set(0, -0.34, 0.14);
    this.clawMount.add(this.leftPalmAnchor);
  }

  /** Kicks the 105 mm shoulder howitzer recoil slide backward on fire. */
  kickHowitzer(amount = 1): void {
    this.howitzerRecoil = Math.min(1.2, this.howitzerRecoil + amount);
  }

  /** Brief vibration/recoil pulse on the right-arm 30 mm vulcan barrel cluster. */
  kickVulcan(amount = 0.12): void {
    if (this.vulcanMoving.barrels) {
      this.vulcanMoving.barrels.position.z = Math.min(0.14, this.vulcanMoving.barrels.position.z + amount * 0.25);
    }
  }

  /** World-space origin of TIAMAT's left ocular red-beam emitter. */
  leftEyeWorld(out: THREE.Vector3): THREE.Vector3 {
    return this.eyeAnchorL.getWorldPosition(out);
  }

  /** World-space origin of TIAMAT's right ocular red-beam emitter. */
  rightEyeWorld(out: THREE.Vector3): THREE.Vector3 {
    return this.eyeAnchorR.getWorldPosition(out);
  }

  /** World-space muzzle of the left-shoulder 105 mm howitzer. */
  howitzerMuzzle(out: THREE.Vector3): THREE.Vector3 {
    return this.howitzerMuzzleAnchor.getWorldPosition(out);
  }

  /** World-space bore direction (+Z) of the left-shoulder 105 mm howitzer. */
  howitzerBore(out: THREE.Vector3): THREE.Vector3 {
    this.howitzerPitchPivot.getWorldPosition(_v0);
    this.howitzerMuzzleAnchor.getWorldPosition(_v1);
    return out.subVectors(_v1, _v0).normalize();
  }

  /** World-space muzzle of the right-arm 30 mm rotary vulcan. */
  vulcanMuzzle(out: THREE.Vector3): THREE.Vector3 {
    return this.vulcanMuzzleAnchor.getWorldPosition(out);
  }

  /** World-space bore direction (+Z) of the right-arm 30 mm rotary vulcan. */
  vulcanBore(out: THREE.Vector3): THREE.Vector3 {
    this.vulcanMount.getWorldPosition(_v0);
    this.vulcanMuzzleAnchor.getWorldPosition(_v1);
    return out.subVectors(_v1, _v0).normalize();
  }

  /** World-space grip center inside TIAMAT's left siege claw (holds grabbed humanoids). */
  clawGripWorld(out: THREE.Vector3): THREE.Vector3 {
    return this.clawGripAnchor.getWorldPosition(out);
  }

  /** World-space emitter center of TIAMAT's non-minigun left palm (fires crimson Lance energy balls). */
  leftPalmWorld(out: THREE.Vector3): THREE.Vector3 {
    return this.leftPalmAnchor.getWorldPosition(out);
  }

  /** Advances TIAMAT's skinned Juggernaut locomotion, combat bone overrides, weapon recoil, palm plasma orb, and eye flare. */
  update(dt: number, input: TiamatPoseInput): void {
    this.footstepNow = false;
    this.animTime += dt;
    const speed = Math.max(0, input.speed);
    const moving = speed > 0.25;

    // Synthetic footstep cadence only for headless/fallback proxy; when `this.char` is mounted,
    // `HumanoidAnimator.onFootstep` fires `this.footstepNow = true` on real physical foot plants!
    if (!this.char && moving) {
      const freq = 1.65 + clamp(speed / 10.5, 0, 1) * 1.15;
      this.stridePhase += dt * freq * Math.PI * 2;
      const half = Math.floor(this.stridePhase / Math.PI);
      if (half !== this.lastStepHalf) {
        this.lastStepHalf = half;
        this.footstepNow = true;
        this.footstepSide = half % 2 === 0 ? 1 : -1;
      }
    }

    // 1. Advance real baked `Character` + `HumanoidAnimator` when loaded
    if (this.char) {
      if (input.clawAction !== this.lastAction && !this.isContinuousPhasePair(this.lastAction, input.clawAction)) {
        this.captureBlendPose();
        this.actionBlendLeft = 0.14;
      }

      _loco.speed = speed;
      _loco.moveX = 0;
      _loco.moveZ = moving ? 1 : 0;
      _loco.aimYaw = clamp(input.headYaw, -0.75, 0.75);
      _loco.aimPitch = clamp(input.headPitch, -0.45, 0.45);
      _loco.grounded = true;

      // Never trigger generic HumanoidAnimator clips (`attackHeavy` overhead slam, `roar`, `throw`) —
      // our bespoke bone overrides drive every TIAMAT combat animation cleanly without mid-move cancelling!
      this.char.anim.setLocomotion(_loco);
      this.char.anim.update(dt, 0);

      // Layer custom expressive bone overrides on top of HumanoidAnimator for every heavy attack, mobile move, and taunt
      this.applyCombatBoneOverrides(dt, input);

      if (input.hitFlash > 0.05) {
        (this.char as unknown as { hitFlash?: (n: number) => void }).hitFlash?.(input.hitFlash * 0.45);
      }
    } else {
      // Headless / pre-stream fallback arm poses so weapon, palm & grab anchors behave identically
      this.fallbackForeArmR.rotation.set(-Math.PI * 0.5 - clamp(input.vulcanPitch, -0.45, 0.55), 0, 0);
      const palmActive = (input.palmShotPhase ?? 0) > 0.01
        || input.clawAction === 'palm_charge'
        || input.clawAction === 'palm_blast_release';
      const liftY = input.clawAction === 'grab_hold'
        ? 0.96 * TIAMAT_SCALE + 1.15
        : palmActive
          ? 0.96 * TIAMAT_SCALE + 0.55
          : 0.96 * TIAMAT_SCALE;
      const pushZ = input.clawAction === 'grab_hold'
        ? 0.65
        : palmActive
          ? 0.78
          : 0.08 * TIAMAT_SCALE;
      this.fallbackHandL.position.set(0.86 * TIAMAT_SCALE * 0.55, liftY, pushZ);
    }
    this.lastAction = input.clawAction;

    // 2. Independent left-shoulder 105 mm howitzer tracking & barrel recoil
    const trackRate = 1 - Math.exp(-8.5 * dt);
    this.howitzerYawCurr += (clamp(input.howitzerYaw, -1.15, 1.15) - this.howitzerYawCurr) * trackRate;
    this.howitzerPitchCurr += (clamp(input.howitzerPitch, -0.32, 0.58) - this.howitzerPitchCurr) * trackRate;
    this.howitzerYawPivot.rotation.y = this.howitzerYawCurr;
    this.howitzerPitchPivot.rotation.x = -this.howitzerPitchCurr;

    if (this.howitzerRecoil > 0) {
      this.howitzerRecoil = Math.max(0, this.howitzerRecoil - dt * 2.8);
    }
    if (this.howitzerMoving.slide && this.howitzerMoving.slideRest) {
      this.howitzerMoving.slide.position.copy(this.howitzerMoving.slideRest);
      this.howitzerMoving.slide.position.z += this.howitzerRecoil * 0.95;
    }

    // 3. Right-arm 30 mm rotary vulcan barrel spin & recoil return
    if (this.vulcanMoving.barrels && this.vulcanMoving.barrels.position.z > 0.001) {
      this.vulcanMoving.barrels.position.z = Math.max(0, this.vulcanMoving.barrels.position.z - dt * 1.4);
    }
    if (input.vulcanSpinRate > 0.01) {
      this.vulcanAngle += dt * (4 + input.vulcanSpinRate * 36);
      if (this.vulcanMoving.barrels) {
        this.vulcanMoving.barrels.rotation.z = this.vulcanAngle;
      }
    }

    // 4. Articulated 3-talon left siege claw grip
    const gripAngle = 0.08 + clamp(input.clawGrip, 0, 1) * 0.54;
    for (let i = 0; i < this.clawFingers.length; i++) {
      this.clawFingers[i]!.rotation.x = gripAngle;
    }

    // 5. Eye-beam charging & firing flare glow inside both ocular sockets
    const rage = clamp(input.eyeRage, 0, 1);
    const flareScale = 0.4 + rage * 2.1;
    this.eyeFlareL.scale.setScalar(flareScale);
    this.eyeFlareR.scale.setScalar(flareScale);
    this.eyeFlareMat.opacity = rage > 0.02 ? clamp(rage * 0.92, 0, 0.95) : 0;
    this.eyeFlareL.visible = rage > 0.02;
    this.eyeFlareR.visible = rage > 0.02;

    // 6. Left-palm crimson Lance plasma charge orb (grows during palm_charge, flashes during palm_shot)
    const charge = clamp(input.palmChargeLevel ?? 0, 0, 1);
    const quickShot = clamp(input.palmShotPhase ?? 0, 0, 1);
    const quickFlash = quickShot > 0.01 && quickShot < 0.45 ? Math.sin((quickShot / 0.45) * Math.PI) * 0.55 : 0;
    const orbPower = Math.max(charge, quickFlash);
    if (orbPower > 0.02) {
      const pulse = 1 + Math.sin(this.animTime * (16 + charge * 26)) * (0.06 + charge * 0.1);
      const coreR = charge > 0.02 ? (0.14 + charge * 0.64) * pulse : 0.24 * quickFlash;
      this.palmOrbMat.uniforms.uTime!.value = this.animTime * 2.4;
      this.palmOrbMat.uniforms.uPower!.value = 0.45 + orbPower * 0.95;
      this.palmChargeOrb.visible = true;
      this.palmChargeOrb.scale.setScalar(coreR);
      this.palmChargeOrb.rotation.set(this.animTime * 3.2, this.animTime * 4.5, 0);
      this.palmChargeHalo.visible = charge > 0.15;
      this.palmChargeHalo.scale.setScalar(coreR * 1.48);
      this.palmChargeHalo.rotation.set(-this.animTime * 2.1, this.animTime * 2.8, 0);
    } else {
      this.palmChargeOrb.visible = false;
      this.palmChargeHalo.visible = false;
    }

    this.root.updateMatrixWorld(true);
  }

  private isContinuousPhasePair(from: TiamatClawAction, to: TiamatClawAction): boolean {
    return (from === 'windup' && to === 'sweep')
      || (from === 'vulcan_windup' && to === 'vulcan_fire')
      || (from === 'howitzer_aim' && to === 'howitzer_fire')
      || (from === 'palm_charge' && to === 'palm_blast_release')
      || (from === 'grab_hold' && to === 'throw_release');
  }

  private captureBlendPose(): void {
    const bones = this.char?.bones;
    if (!bones) return;
    const tracked = [
      H.spine, H.chest, H.head,
      H.upperArmL, H.foreArmL, H.upperArmR, H.foreArmR,
      H.thighL, H.thighR, H.shinL, H.shinR,
    ];
    for (let i = 0; i < tracked.length; i++) {
      const idx = tracked[i]!;
      const b = bones[idx];
      if (!b) continue;
      let q = this.prevActionQ.get(idx);
      if (!q) {
        q = new THREE.Quaternion();
        this.prevActionQ.set(idx, q);
      }
      q.copy(b.quaternion);
    }
  }

  private applyCombatBoneOverrides(dt: number, input: TiamatPoseInput): void {
    const bones = this.char?.bones;
    if (!bones) return;
    const spine = bones[H.spine];
    const chest = bones[H.chest];
    const head = bones[H.head];
    const upperL = bones[H.upperArmL];
    const foreL = bones[H.foreArmL];
    const upperR = bones[H.upperArmR];
    const foreR = bones[H.foreArmR];
    const thighL = bones[H.thighL];
    const thighR = bones[H.thighR];
    const shinL = bones[H.shinL];
    const shinR = bones[H.shinR];

    const p = clamp(input.clawPhase, 0, 1);
    const vPitch = clamp(input.vulcanPitch, -0.45, 0.55);

    // ---- Right arm (30 mm rotary vulcan) base posture — overridden below by specific full-body moves ----
    let rightArmHandled = false;

    if (input.clawAction === 'vulcan_windup' || input.clawAction === 'vulcan_fire') {
      rightArmHandled = true;
      const isFiring = input.clawAction === 'vulcan_fire';
      const raise = isFiring ? 1 : clamp(p * 1.35, 0, 1);
      const jitter = isFiring ? Math.sin(this.animTime * 55) * 0.045 : Math.sin(this.animTime * 28) * 0.02 * p;

      // Planted wide gunnery stance: slight squat & twist right shoulder forward into the recoil
      if (thighL && thighR && shinL && shinR) {
        _qOverride.setFromEuler(_euler.set(-0.22 * raise, 0, 0.12 * raise));
        thighL.quaternion.slerp(_qOverride, 0.72);
        _qOverride.setFromEuler(_euler.set(-0.14 * raise, 0, -0.14 * raise));
        thighR.quaternion.slerp(_qOverride, 0.72);
        _qOverride.setFromEuler(_euler.set(0.28 * raise, 0, 0));
        shinL.quaternion.slerp(_qOverride, 0.72);
        shinR.quaternion.slerp(_qOverride, 0.72);
      }
      if (chest) {
        _qOverride.setFromEuler(_euler.set(0.14 * raise + jitter * 0.5, -0.22 * raise, 0));
        chest.quaternion.slerp(_qOverride, 0.85);
      }
      if (upperR && foreR) {
        const aimX = -0.22 - raise * (0.98 + vPitch) + jitter;
        _qOverride.setFromEuler(_euler.set(aimX, 0.12 * raise, -0.12));
        upperR.quaternion.slerp(_qOverride, 0.94);
        _qOverride.setFromEuler(_euler.set(-0.88 + raise * 0.56, 0, 0));
        foreR.quaternion.slerp(_qOverride, 0.94);
      }
      if (upperL && foreL) {
        // Left siege claw pulled back & braced out for counterweight
        _qOverride.setFromEuler(_euler.set(-0.25 * raise, -0.32 * raise, 0.48 * raise));
        upperL.quaternion.slerp(_qOverride, 0.82);
        _qOverride.setFromEuler(_euler.set(-0.85 * raise, 0, 0));
        foreL.quaternion.slerp(_qOverride, 0.82);
      }
    } else if (input.clawAction === 'howitzer_aim' || input.clawAction === 'howitzer_fire') {
      rightArmHandled = true;
      const isFire = input.clawAction === 'howitzer_fire';
      const brace = isFire ? 1 - p * 0.45 : clamp(p * 1.4, 0, 1);
      const recoilKick = isFire ? Math.exp(-p * 5.0) * 0.42 : 0;

      // Hunkered artillery crouch: knees bent deep, torso anchored down & angled left so the 105 mm locks on!
      if (thighL && thighR && shinL && shinR) {
        _qOverride.setFromEuler(_euler.set(-0.34 * brace, 0, 0.14 * brace));
        thighL.quaternion.slerp(_qOverride, 0.78);
        _qOverride.setFromEuler(_euler.set(-0.28 * brace, 0, -0.14 * brace));
        thighR.quaternion.slerp(_qOverride, 0.78);
        _qOverride.setFromEuler(_euler.set(0.46 * brace, 0, 0));
        shinL.quaternion.slerp(_qOverride, 0.78);
        shinR.quaternion.slerp(_qOverride, 0.78);
      }
      if (spine) {
        _qOverride.setFromEuler(_euler.set(0.18 * brace - recoilKick * 0.5, 0, 0));
        spine.quaternion.slerp(_qOverride, 0.78);
      }
      if (chest) {
        _qOverride.setFromEuler(_euler.set(0.14 * brace - recoilKick, 0.24 * brace - recoilKick * 0.65, -0.06 * brace));
        chest.quaternion.slerp(_qOverride, 0.86);
      }
      if (upperL && foreL) {
        // Left arm braced downward/outward stabilizing the left-shoulder cannon
        _qOverride.setFromEuler(_euler.set(0.18 * brace - recoilKick * 0.6, -0.25 * brace, 0.52 * brace));
        upperL.quaternion.slerp(_qOverride, 0.86);
        _qOverride.setFromEuler(_euler.set(-0.55 * brace, 0, 0));
        foreL.quaternion.slerp(_qOverride, 0.86);
      }
      if (upperR && foreR) {
        // Right vulcan arm held low as anchor ballast
        _qOverride.setFromEuler(_euler.set(0.15 * brace, -0.15 * brace, -0.35 * brace));
        upperR.quaternion.slerp(_qOverride, 0.82);
        _qOverride.setFromEuler(_euler.set(-0.65, 0, 0));
        foreR.quaternion.slerp(_qOverride, 0.82);
      }
    } else if (input.clawAction === 'palm_charge' || input.clawAction === 'palm_blast_release') {
      rightArmHandled = true;
      const isRelease = input.clawAction === 'palm_blast_release';
      const chargeAmt = isRelease ? 1 : p;
      const tremor = isRelease ? 0 : Math.sin(this.animTime * 44) * 0.04 * chargeAmt;

      // Planted Kamehameha/iron-palm charging stance -> explosive forward palm blast!
      if (thighL && thighR && shinL && shinR) {
        _qOverride.setFromEuler(_euler.set(-0.26, 0, 0.14));
        thighL.quaternion.slerp(_qOverride, 0.76);
        _qOverride.setFromEuler(_euler.set(-0.18, 0, -0.14));
        thighR.quaternion.slerp(_qOverride, 0.76);
        _qOverride.setFromEuler(_euler.set(0.34, 0, 0));
        shinL.quaternion.slerp(_qOverride, 0.76);
        shinR.quaternion.slerp(_qOverride, 0.76);
      }
      if (!isRelease) {
        // Windup: coil torso back left, pull open left palm close to chest cradling the glowing crimson sun!
        if (chest) {
          _qOverride.setFromEuler(_euler.set(-0.08 * chargeAmt, -0.44 * chargeAmt + tremor, -0.06 * chargeAmt));
          chest.quaternion.slerp(_qOverride, 0.88);
        }
        if (upperL && foreL) {
          _qOverride.setFromEuler(_euler.set(-0.55 - 0.55 * chargeAmt + tremor, -0.52 * chargeAmt, 0.58 + 0.18 * chargeAmt));
          upperL.quaternion.slerp(_qOverride, 0.94);
          _qOverride.setFromEuler(_euler.set(-1.05 - 0.32 * chargeAmt, 0.25, 0));
          foreL.quaternion.slerp(_qOverride, 0.94);
        }
        if (upperR && foreR) {
          _qOverride.setFromEuler(_euler.set(0.22 * chargeAmt, -0.25 * chargeAmt, -0.45 * chargeAmt));
          upperR.quaternion.slerp(_qOverride, 0.85);
          _qOverride.setFromEuler(_euler.set(-0.52, 0, 0));
          foreR.quaternion.slerp(_qOverride, 0.85);
        }
      } else {
        // Release: violent forward torso snap + full left-arm palm shove!
        const snap = 1 - Math.pow(1 - Math.min(1, p * 2.6), 3);
        const kick = Math.sin(p * Math.PI) * 0.18;
        if (chest) {
          _qOverride.setFromEuler(_euler.set(0.16 * snap - kick, -0.44 + 0.86 * snap, 0.05 * snap));
          chest.quaternion.slerp(_qOverride, 0.92);
        }
        if (upperL && foreL) {
          _qOverride.setFromEuler(_euler.set(-1.1 - 0.42 * snap - clamp(input.headPitch, -0.4, 0.45), 0.18 * snap, 0.12));
          upperL.quaternion.slerp(_qOverride, 0.96);
          _qOverride.setFromEuler(_euler.set(-0.18 * (1 - snap * 0.7), 0, 0));
          foreL.quaternion.slerp(_qOverride, 0.96);
        }
        if (upperR && foreR) {
          _qOverride.setFromEuler(_euler.set(0.32 * snap, -0.28, -0.42));
          upperR.quaternion.slerp(_qOverride, 0.85);
          _qOverride.setFromEuler(_euler.set(-0.68, 0, 0));
          foreR.quaternion.slerp(_qOverride, 0.85);
        }
      }
    } else if (input.clawAction === 'taunt_chestbeat') {
      rightArmHandled = true;
      // 0..0.58: Two thunderous left-gauntlet chest thumps; 0.58..1.0: Both arms flung wide + skyward war roar!
      const thump1 = p >= 0.08 && p < 0.32 ? Math.sin(((p - 0.08) / 0.24) * Math.PI) : 0;
      const thump2 = p >= 0.34 && p < 0.58 ? Math.sin(((p - 0.34) / 0.24) * Math.PI) : 0;
      const thump = Math.max(thump1, thump2);
      const roar = p >= 0.58 ? Math.sin(clamp((p - 0.58) / 0.42, 0, 1) * Math.PI) : 0;

      if (chest) {
        _qOverride.setFromEuler(_euler.set(-0.16 - roar * 0.24 + thump * 0.08, thump * 0.18, 0));
        chest.quaternion.slerp(_qOverride, 0.88);
      }
      if (head) {
        _qOverride.setFromEuler(_euler.set(-0.14 - roar * 0.48, Math.sin(p * Math.PI * 3) * 0.12, 0));
        head.quaternion.slerp(_qOverride, 0.88);
      }
      if (upperL && foreL) {
        if (p < 0.58) {
          _qOverride.setFromEuler(_euler.set(-0.92 - thump * 0.35, 0.45 + thump * 0.48, 0.35 - thump * 0.28));
          upperL.quaternion.slerp(_qOverride, 0.94);
          _qOverride.setFromEuler(_euler.set(-1.35 - thump * 0.42, 0, 0));
          foreL.quaternion.slerp(_qOverride, 0.94);
        } else {
          _qOverride.setFromEuler(_euler.set(-0.68 - roar * 0.45, -0.45 * roar, 0.78 * roar + 0.25));
          upperL.quaternion.slerp(_qOverride, 0.92);
          _qOverride.setFromEuler(_euler.set(-0.55 + roar * 0.25, 0, 0));
          foreL.quaternion.slerp(_qOverride, 0.92);
        }
      }
      if (upperR && foreR) {
        _qOverride.setFromEuler(_euler.set(-0.35 - roar * 0.65, 0.2 * roar, -0.25 - roar * 0.58));
        upperR.quaternion.slerp(_qOverride, 0.88);
        _qOverride.setFromEuler(_euler.set(-0.75 + roar * 0.32, 0, 0));
        foreR.quaternion.slerp(_qOverride, 0.88);
      }
    } else if (input.clawAction === 'taunt_beckon') {
      rightArmHandled = true;
      // Cocky extended left-arm point + two menacing talon curls ("come get some")
      const extend = Math.sin(clamp(p, 0, 1) * Math.PI);
      const beckon = Math.sin(p * Math.PI * 4) * 0.26 * extend;
      if (chest) {
        _qOverride.setFromEuler(_euler.set(-0.08 * extend, 0.26 * extend, -0.05 * extend));
        chest.quaternion.slerp(_qOverride, 0.85);
      }
      if (head) {
        _qOverride.setFromEuler(_euler.set(-0.06, -0.18 * extend, 0.14 * extend));
        head.quaternion.slerp(_qOverride, 0.82);
      }
      if (upperL && foreL) {
        _qOverride.setFromEuler(_euler.set(-1.38 * extend - 0.15, 0.08, 0.18));
        upperL.quaternion.slerp(_qOverride, 0.94);
        _qOverride.setFromEuler(_euler.set(-0.25 - Math.max(0, beckon) * 1.45, 0, 0));
        foreL.quaternion.slerp(_qOverride, 0.94);
      }
      if (upperR && foreR) {
        // Right vulcan casually canted across hip
        _qOverride.setFromEuler(_euler.set(-0.18, -0.12, -0.28));
        upperR.quaternion.slerp(_qOverride, 0.82);
        _qOverride.setFromEuler(_euler.set(-0.92, 0, 0));
        foreR.quaternion.slerp(_qOverride, 0.82);
      }
    } else if (input.clawAction === 'taunt_flex') {
      rightArmHandled = true;
      // Hulking brute flex: shoulders rolled back, both arms raised menacingly, claw snapping & barrels revving
      const swell = Math.sin(p * Math.PI);
      const shake = Math.sin(this.animTime * 36) * 0.05 * swell;
      if (chest) {
        _qOverride.setFromEuler(_euler.set(-0.22 * swell, Math.sin(p * Math.PI * 2) * 0.16, 0));
        chest.quaternion.slerp(_qOverride, 0.88);
      }
      if (head) {
        _qOverride.setFromEuler(_euler.set(0.14 * swell, -Math.sin(p * Math.PI * 2) * 0.22, 0));
        head.quaternion.slerp(_qOverride, 0.85);
      }
      if (upperL && foreL) {
        _qOverride.setFromEuler(_euler.set(-0.82 * swell - 0.2 + shake, -0.25 * swell, 0.72 * swell + 0.18));
        upperL.quaternion.slerp(_qOverride, 0.92);
        _qOverride.setFromEuler(_euler.set(-1.28 * swell - 0.25, 0, 0));
        foreL.quaternion.slerp(_qOverride, 0.92);
      }
      if (upperR && foreR) {
        _qOverride.setFromEuler(_euler.set(-0.88 * swell - 0.22 + shake, 0.22 * swell, -0.52 * swell - 0.15));
        upperR.quaternion.slerp(_qOverride, 0.92);
        _qOverride.setFromEuler(_euler.set(-0.78, 0, 0));
        foreR.quaternion.slerp(_qOverride, 0.92);
      }
    } else if (input.clawAction === 'windup') {
      // Coil torso hard right and draw the massive right-arm 30 mm minigun wide out to his right at chest height!
      rightArmHandled = true;
      const coil = 1 - Math.pow(1 - p, 2);
      if (spine) {
        _qOverride.setFromEuler(_euler.set(0.06 * coil, -0.28 * coil, 0.04 * coil));
        spine.quaternion.slerp(_qOverride, 0.85);
      }
      if (chest) {
        _qOverride.setFromEuler(_euler.set(0.1 * coil, -0.64 * coil, 0.08 * coil));
        chest.quaternion.slerp(_qOverride, 0.92);
      }
      if (upperR && foreR) {
        _qOverride.setFromEuler(_euler.set(-1.32 * coil - 0.14 * (1 - coil), -1.16 * coil, -0.58 * coil - 0.12 * (1 - coil)));
        upperR.quaternion.slerp(_qOverride, 0.95);
        _qOverride.setFromEuler(_euler.set(-0.88 + 0.48 * coil, 0, 0));
        foreR.quaternion.slerp(_qOverride, 0.95);
      }
      if (upperL && foreL) {
        // Left siege claw braced forward-left to load rotational torque
        _qOverride.setFromEuler(_euler.set(-0.72 * coil, 0.34 * coil, 0.34 * coil));
        upperL.quaternion.slerp(_qOverride, 0.84);
        _qOverride.setFromEuler(_euler.set(-0.78 * coil, 0, 0));
        foreL.quaternion.slerp(_qOverride, 0.84);
      }
    } else if (input.clawAction === 'sweep') {
      // Brutal 160-degree horizontal right-arm 30 mm minigun swipe across his front (running legs stay free!)
      rightArmHandled = true;
      const swing = 1 - Math.pow(1 - clamp(p / 0.56, 0, 1), 3);
      const settle = p > 0.72 ? clamp((p - 0.72) / 0.28, 0, 1) : 0;
      const arc = Math.sin(clamp(p / 0.72, 0, 1) * Math.PI);
      if (spine) {
        _qOverride.setFromEuler(_euler.set(0.08 * arc, (-0.28 + swing * 0.62) * (1 - settle * 0.55), 0));
        spine.quaternion.slerp(_qOverride, 0.86);
      }
      if (chest) {
        _qOverride.setFromEuler(_euler.set(0.16 * arc, (-0.64 + swing * 1.38) * (1 - settle * 0.55), -0.06 * swing * (1 - settle)));
        chest.quaternion.slerp(_qOverride, 0.94);
      }
      if (upperR && foreR) {
        const yawR = (-1.16 + swing * 2.34) * (1 - settle * 0.45);
        const pitchR = -1.36 + settle * 0.68;
        const rollR = (-0.58 + swing * 0.84) * (1 - settle * 0.5);
        _qOverride.setFromEuler(_euler.set(pitchR, yawR, rollR));
        upperR.quaternion.slerp(_qOverride, 0.96);
        _qOverride.setFromEuler(_euler.set(-0.40 + swing * 0.24 - settle * 0.45, 0, 0));
        foreR.quaternion.slerp(_qOverride, 0.96);
      }
      if (upperL && foreL) {
        // Left siege claw counter-swings wide behind for momentum balance
        _qOverride.setFromEuler(_euler.set(-0.72 + swing * 0.96, 0.34 - swing * 0.74, 0.34 + swing * 0.24));
        upperL.quaternion.slerp(_qOverride, 0.84 * (1 - settle * 0.4));
        _qOverride.setFromEuler(_euler.set(-0.78 + swing * 0.36, 0, 0));
        foreL.quaternion.slerp(_qOverride, 0.84 * (1 - settle * 0.4));
      }
    }

    // Standard right-arm vulcan carry when not in a dedicated full-body heavy/taunt/melee stance
    if (!rightArmHandled && upperR && foreR) {
      const firing = input.vulcanSpinRate > 0.05;
      if (firing) {
        _qOverride.setFromEuler(_euler.set(-1.18 - vPitch, 0.05, -0.10));
        upperR.quaternion.slerp(_qOverride, 0.94);
        _qOverride.setFromEuler(_euler.set(-0.34, 0, 0));
        foreR.quaternion.slerp(_qOverride, 0.94);
      } else {
        // Heavy-gunner low-ready carry: upper arm slightly back, elbow bent forward so cannon angles menacingly ahead
        _qOverride.setFromEuler(_euler.set(-0.22, -0.05, -0.14));
        upperR.quaternion.slerp(_qOverride, 0.72);
        _qOverride.setFromEuler(_euler.set(-0.88, 0, 0));
        foreR.quaternion.slerp(_qOverride, 0.78);
      }
    }

    // ---- Left siege claw mobile / eye-beam gestures ----
    if (!rightArmHandled && upperL && foreL) {
      switch (input.clawAction) {
        case 'grab_hold': {
          // Hoist grabbed soldier menacingly up & forward in his left siege claw while striding!
          const lift = Math.min(1, p * 2.2);
          _qOverride.setFromEuler(_euler.set(-1.35 - lift * 0.95, 0.16, 0.28));
          upperL.quaternion.slerp(_qOverride, 0.94);
          _qOverride.setFromEuler(_euler.set(-0.45 - lift * 0.25, 0, 0));
          foreL.quaternion.slerp(_qOverride, 0.94);
          break;
        }
        case 'throw_release': {
          // Explosive forward bowling-ball whip!
          const whip = 1 - Math.pow(1 - p, 2);
          _qOverride.setFromEuler(_euler.set(-2.35 + whip * 2.1, -0.36 * whip, 0.22));
          upperL.quaternion.slerp(_qOverride, 0.96);
          _qOverride.setFromEuler(_euler.set(-0.68 * (1 - whip), 0, 0));
          foreL.quaternion.slerp(_qOverride, 0.96);
          if (chest) {
            _qOverride.setFromEuler(_euler.set(0.16 * whip, 0.38 * whip - 0.18, 0));
            chest.quaternion.slerp(_qOverride, 0.68);
          }
          break;
        }
        case 'roar': {
          // Spread arms wide & plant wide stance during twin red eye-beam charge & vaporization!
          const power = 0.55 + 0.45 * Math.sin(this.animTime * 22) * 0.15;
          _qOverride.setFromEuler(_euler.set(-0.62 * power, -0.38, 0.68));
          upperL.quaternion.slerp(_qOverride, 0.86);
          _qOverride.setFromEuler(_euler.set(-0.72, 0, 0));
          foreL.quaternion.slerp(_qOverride, 0.86);
          if (upperR && foreR) {
            _qOverride.setFromEuler(_euler.set(-0.45, 0.25, -0.58));
            upperR.quaternion.slerp(_qOverride, 0.82);
            _qOverride.setFromEuler(_euler.set(-0.68, 0, 0));
            foreR.quaternion.slerp(_qOverride, 0.82);
          }
          if (thighL && thighR && shinL && shinR) {
            _qOverride.setFromEuler(_euler.set(-0.20, 0, 0.14));
            thighL.quaternion.slerp(_qOverride, 0.68);
            _qOverride.setFromEuler(_euler.set(-0.18, 0, -0.14));
            thighR.quaternion.slerp(_qOverride, 0.68);
            _qOverride.setFromEuler(_euler.set(0.26, 0, 0));
            shinL.quaternion.slerp(_qOverride, 0.68);
            shinR.quaternion.slerp(_qOverride, 0.68);
          }
          break;
        }
        default: {
          // Mobile uncharged crimson palm-shot overlay while running or standing!
          const sp = clamp(input.palmShotPhase ?? 0, 0, 1);
          if (sp > 0.01) {
            const thrust = sp < 0.35
              ? sp / 0.35
              : Math.max(0, 1 - (sp - 0.35) / 0.65);
            const aimP = clamp(input.headPitch, -0.38, 0.45);
            _qOverride.setFromEuler(_euler.set(-1.38 * thrust - aimP * thrust, 0.16 * thrust, 0.14 * thrust));
            upperL.quaternion.slerp(_qOverride, 0.92 * thrust);
            _qOverride.setFromEuler(_euler.set(-0.22 * thrust, 0, 0));
            foreL.quaternion.slerp(_qOverride, 0.9 * thrust);
            if (chest) {
              _qOverride.setFromEuler(_euler.set(0.06 * thrust, 0.22 * thrust, 0));
              chest.quaternion.slerp(_qOverride, 0.45 * thrust);
            }
          }
          break;
        }
      }
    }

    // Lock head stare onto eye-beam target during ocular incineration
    if (head && input.eyeRage > 0.15) {
      _qOverride.setFromEuler(_euler.set(clamp(-input.headPitch, -0.45, 0.45), clamp(input.headYaw, -0.75, 0.75), 0));
      head.quaternion.slerp(_qOverride, clamp(input.eyeRage, 0, 0.92));
    }
    if (chest && input.clawAction === 'roar') {
      _qOverride.setFromEuler(_euler.set(-0.16, 0, 0));
      chest.quaternion.slerp(_qOverride, 0.52);
    }

    // Smoothly blend across discrete action transitions (zero popping on entry or exit!)
    if (this.actionBlendLeft > 0) {
      this.actionBlendLeft = Math.max(0, this.actionBlendLeft - dt);
      const keepPrev = clamp(this.actionBlendLeft / 0.14, 0, 1);
      if (keepPrev > 0.005) {
        for (const [idx, prevQ] of this.prevActionQ) {
          const b = bones[idx];
          if (b) b.quaternion.slerp(prevQ, keepPrev);
        }
      }
    }
  }

  /** Releases the pooled baked `Character` cleanly when TIAMAT is disposed. */
  dispose(): void {
    this.disposed = true;
    if (this.char) {
      this.root.remove(this.char.root);
      (this.char as unknown as { release?: () => void }).release?.();
      this.char = null;
    }
    this.eyeFlareMat.dispose();
    this.palmOrbMat.dispose();
    this.palmOrbGeo.dispose();
  }
}
