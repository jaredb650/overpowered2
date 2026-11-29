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
  /** Left siege-claw action animation mode. */
  clawAction: 'idle' | 'windup' | 'sweep' | 'slam' | 'grab_hold' | 'throw_release' | 'roar';
  /** Normalized 0..1 progress through the active claw/roar action. */
  clawPhase: number;
  /** 0 = claws splayed open, 1 = claws clamped tight around a grabbed soldier. */
  clawGrip: number;
  /** 0..1 jaw/rage glow intensity (1 during eye-beam charge/fire or combat roar). */
  jawOpen: number;
  /** 0..1 eye charge/fire flare intensity (spikes during twin red eye-beams). */
  eyeRage: number;
  /** 0..1 brief white-hot damage flash when hit. */
  hitFlash: number;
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
  private lastAction: TiamatPoseInput['clawAction'] = 'idle';

  /** Fires true on the frame a heavy footfall lands so the controller can emit dust & stomps. */
  footstepNow = false;
  /** World side sign of the foot that just landed (+1 left, -1 right). */
  footstepSide = 1;

  constructor(materials: ModelMaterials, private readonly ctx?: Ctx) {
    this.root.name = 'tiamat-ally';

    // 1. Build fallback proxy with exact Juggernaut-class proportions (3.26 m tall, small head)
    this.buildFallbackProxy(materials);
    this.root.add(this.fallbackRoot);

    // 2. Build live mounted heavy weapon rigs + eye sockets
    this.howitzerMoving = this.buildShoulderHowitzer(materials);
    this.vulcanMoving = this.buildRightVulcan(materials);
    this.buildLeftSiegeClaw(materials);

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

  /** Advances TIAMAT's skinned Juggernaut locomotion, combat bone overrides, weapon recoil, and eye flare. */
  update(dt: number, input: TiamatPoseInput): void {
    this.footstepNow = false;
    const speed = Math.max(0, input.speed);
    const moving = speed > 0.25;

    // Footstep cadence aligned with Juggernaut heavy stride
    if (moving) {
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
      _loco.speed = speed;
      _loco.moveX = 0;
      _loco.moveZ = moving ? 1 : 0;
      _loco.aimYaw = clamp(input.headYaw, -0.75, 0.75);
      _loco.aimPitch = clamp(input.headPitch, -0.45, 0.45);
      _loco.grounded = true;

      // Trigger one-shot built-in animator actions on major transitions
      if (input.clawAction !== this.lastAction) {
        if (input.clawAction === 'roar') this.char.anim.play('roar', 0.9);
        else if (input.clawAction === 'sweep' || input.clawAction === 'slam') this.char.anim.play('attackHeavy', 1.25);
        else if (input.clawAction === 'throw_release') this.char.anim.play('throw', 1.2);
      }

      this.char.anim.setLocomotion(_loco);
      this.char.anim.update(dt, 0);

      // Layer custom expressive upper-body bone overrides on top of HumanoidAnimator for:
      //  - Left siege claw grab/hoist/throw/sweep
      //  - Right-arm 30 mm vulcan aiming
      //  - Twin Red Eye-Beam predatory glare stance
      this.applyCombatBoneOverrides(input);

      if (input.hitFlash > 0.05) {
        (this.char as unknown as { hitFlash?: (n: number) => void }).hitFlash?.(input.hitFlash * 0.45);
      }
    } else {
      // Headless / pre-stream fallback arm poses so weapon & grab anchors behave identically
      this.fallbackForeArmR.rotation.set(-Math.PI * 0.5 - clamp(input.vulcanPitch, -0.45, 0.55), 0, 0);
      const liftY = input.clawAction === 'grab_hold' ? 0.96 * TIAMAT_SCALE + 1.15 : 0.96 * TIAMAT_SCALE;
      this.fallbackHandL.position.set(0.86 * TIAMAT_SCALE * 0.55, liftY, input.clawAction === 'grab_hold' ? 0.65 : 0.08 * TIAMAT_SCALE);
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

    this.root.updateMatrixWorld(true);
  }

  private applyCombatBoneOverrides(input: TiamatPoseInput): void {
    const bones = this.char?.bones;
    if (!bones) return;
    const chest = bones[H.chest];
    const head = bones[H.head];
    const upperL = bones[H.upperArmL];
    const foreL = bones[H.foreArmL];
    const upperR = bones[H.upperArmR];
    const foreR = bones[H.foreArmR];

    // Right arm carries the 30 mm rotary vulcan in a menacing low-ready combat bend when idle,
    // snapping cleanly horizontal onto target when spinning/firing!
    if (upperR && foreR) {
      const firing = input.vulcanSpinRate > 0.05;
      const vPitch = clamp(input.vulcanPitch, -0.45, 0.55);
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

    // Left siege claw dramatic boss gestures (grab/hoist, throw, crowd sweep, vehicle uppercut, eye-beam roar)
    if (upperL && foreL) {
      const p = clamp(input.clawPhase, 0, 1);
      switch (input.clawAction) {
        case 'grab_hold': {
          // Hoist grabbed soldier menacingly up & forward in his left siege claw!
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
          _qOverride.setFromEuler(_euler.set(-2.3 + whip * 1.95, -0.32 * whip, 0.22));
          upperL.quaternion.slerp(_qOverride, 0.95);
          _qOverride.setFromEuler(_euler.set(-0.65 * (1 - whip), 0, 0));
          foreL.quaternion.slerp(_qOverride, 0.95);
          break;
        }
        case 'windup': {
          // Pull massive siege claw back and low for a devastating crowd sweep / vehicle uppercut
          _qOverride.setFromEuler(_euler.set(-0.25, -0.65 * p, 0.75 * p));
          upperL.quaternion.slerp(_qOverride, 0.92);
          _qOverride.setFromEuler(_euler.set(-0.7 * p, 0, 0));
          foreL.quaternion.slerp(_qOverride, 0.92);
          break;
        }
        case 'sweep': {
          // Huge 200-degree horizontal clothesline & uppercut launch!
          const arc = Math.sin(p * Math.PI);
          _qOverride.setFromEuler(_euler.set(-1.25 - arc * 0.4, -0.65 + p * 1.85, 0.65 - p * 0.45));
          upperL.quaternion.slerp(_qOverride, 0.96);
          _qOverride.setFromEuler(_euler.set(-0.25, 0, 0));
          foreL.quaternion.slerp(_qOverride, 0.96);
          break;
        }
        case 'slam': {
          const drop = clamp((p - 0.18) / 0.82);
          _qOverride.setFromEuler(_euler.set(-2.35 + drop * 2.15, 0.12, 0.18));
          upperL.quaternion.slerp(_qOverride, 0.96);
          _qOverride.setFromEuler(_euler.set(-0.35 * (1 - drop), 0, 0));
          foreL.quaternion.slerp(_qOverride, 0.96);
          break;
        }
        case 'roar': {
          // Spread arms wide & thrust chest out during twin red eye-beams!
          _qOverride.setFromEuler(_euler.set(-0.55, -0.35, 0.62));
          upperL.quaternion.slerp(_qOverride, 0.78);
          _qOverride.setFromEuler(_euler.set(-0.75, 0, 0));
          foreL.quaternion.slerp(_qOverride, 0.78);
          break;
        }
        default:
          break;
      }
    }

    // Lock head stare onto eye-beam target during ocular incineration
    if (head && input.eyeRage > 0.15) {
      _qOverride.setFromEuler(_euler.set(clamp(-input.headPitch, -0.45, 0.45), clamp(input.headYaw, -0.75, 0.75), 0));
      head.quaternion.slerp(_qOverride, clamp(input.eyeRage, 0, 0.92));
    }
    if (chest && input.clawAction === 'roar') {
      _qOverride.setFromEuler(_euler.set(-0.12, 0, 0));
      chest.quaternion.slerp(_qOverride, 0.45);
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
  }
}
