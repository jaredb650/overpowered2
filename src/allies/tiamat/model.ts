/**
 * Bespoke 3D visual rig for **TIAMAT** — Council Annihilation Engine (`TiamatModel`).
 *
 * The body is the SDF-baked `tiamat` character mesh (`tools/bake/archetypes/tiamat.ts`): a Council Warlord chassis about a
 * head taller than a Juggernaut (head top about 3.5 m), with canted war-pauldrons, a high crested collar, a furnace pack
 * with an ammo drum, and **no right forearm**. It is driven by `HumanoidAnimator` (`tiamat` gait style). The heavy gear
 * is built here and rides his skinned bones:
 *   - **105 mm Siege Howitzer** (`HOWITZER_ARM`) on the left pauldron's gun deck, on `bones[chest]`
 *   - **30 mm six-barrel rotary cannon** that *is* his right forearm: its origin is the elbow (`bones[foreArmR]`) and its
 *     bore runs straight down the forearm bone, so it bolts onto the baked coupling cuff with nothing inside it to clip
 *   - **Ammo belt** hanging from the cannon's feed rollers to the drum on the pack, re-hung every frame as a catenary
 *   - **Three-talon siege claw** round the hub on the end of his left gauntlet (`bones[handL]`, `clawGripWorld`)
 *   - **Twin ocular beam sockets** (`leftEyeWorld` / `rightEyeWorld`) and rage flare lenses on `bones[head]`
 *
 * A lightweight proxy with the same proportions and bone positions stands in for headless unit tests and for the moment
 * before the baked mesh has streamed in.
 */
import * as THREE from 'three';
import type { CharacterInstance, Ctx, LocomotionInput } from '../../core/contracts';
import { HumanoidBone as H } from '../../characters/rig';
import { clamp } from '../../core/math';
import type { GunSpec } from '../../vehicles/guns';
import { HOWITZER_ARM } from '../../frame/models/howitzer105';
import { ACROSS, ALONG_Z, prism } from '../../frame/models/shared';
import {
  ModelBuilder,
  type ModelMaterials,
} from '../../progression/modelkit';
import { orbitalMaterials } from '../../progression/callins/orbital';

const TAU = Math.PI * 2;

/** A box with every edge chamfered: an eight-sided outline across X and Y, extruded along Z with a bevel. */
function chamferBox(w: number, h: number, d: number, c = 0.02): THREE.BufferGeometry {
  const k = Math.min(c, w * 0.3, h * 0.3);
  const b = Math.min(k * 0.6, d * 0.25);
  const x = w / 2 - b, y = h / 2 - b;
  return prism([[-x + k, -y], [x - k, -y], [x, -y + k], [x, y - k], [x - k, y], [-x + k, y], [-x, y - k], [-x, -y + k]], d, b);
}

/** A side profile given as `[z, y]` points, extruded `width` across X. Place it with `rot: ACROSS`. */
function sideProfile(points: readonly (readonly [number, number])[], width: number, bevel: number): THREE.BufferGeometry {
  return prism(points.map(([z, y]) => [-z, y] as const), width, bevel);
}

function circlePath(x: number, y: number, r: number): THREE.Path {
  const path = new THREE.Path();
  path.absarc(x, y, r, 0, TAU, true);
  return path;
}

function extrudeFlat(shape: THREE.Shape, depth: number, bevel: number, curveSegments = 6): THREE.BufferGeometry {
  const core = Math.max(0.004, depth - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: core, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments,
  });
  return geo.translate(0, 0, -core / 2);
}

/** A flat ring facing along Z. */
function ringPlate(outer: number, inner: number, depth: number, bevel = 0.004): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.absarc(0, 0, outer, 0, TAU, false);
  shape.holes.push(circlePath(0, 0, inner));
  return extrudeFlat(shape, depth, bevel, 10);
}

/**
 * A barrel clamp facing along Z: one lobe round each barrel with a notch between lobes, a bore for every barrel, the
 * spindle hole, and a lightening hole between each pair of barrels.
 */
function barrelClamp(depth: number, lobeR: number, boreR: number, vents: boolean): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  for (let i = 0; i < GUN.barrels; i++) {
    const a = barrelAngle(i);
    shape.absarc(Math.cos(a) * GUN.clusterR, Math.sin(a) * GUN.clusterR, lobeR, a - 1.25, a + 1.25, false);
  }
  shape.closePath();
  for (let i = 0; i < GUN.barrels; i++) {
    const a = barrelAngle(i);
    shape.holes.push(circlePath(Math.cos(a) * GUN.clusterR, Math.sin(a) * GUN.clusterR, boreR));
    if (vents) {
      const v = a + Math.PI / GUN.barrels;
      shape.holes.push(circlePath(Math.cos(v) * GUN.clusterR * 0.62, Math.sin(v) * GUN.clusterR * 0.62, 0.011));
    }
  }
  shape.holes.push(circlePath(0, 0, 0.03));
  return extrudeFlat(shape, depth, 0.005, 5);
}

function buildGunSpec(spec: GunSpec, materials: ModelMaterials, metal: THREE.Material): { root: THREE.Group; moving: THREE.Group } {
  const root = new THREE.Group();
  const bodyB = new ModelBuilder();
  spec.build(bodyB);
  root.add(materials.group(bodyB, metal));
  const moving = new THREE.Group();
  if (spec.moving) {
    const movB = new ModelBuilder();
    spec.moving(movB);
    moving.add(materials.group(movB, metal));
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
  | 'jugg_rip_lift'
  | 'jugg_rip_tear'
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
const CHASSIS_OBSIDIAN = '#181d23';
const CHASSIS_IRON = '#20262c';
const PISTON_STEEL = '#8a95a0';
const WAR_STRIPE_MAIN = '#b42018';
const CLAW_TIP_STEEL = '#b9c3cc';
const SHELL_BRASS = '#b08a3c';
const BORE_DARK = '#0b0d10';
const VENT_AMBER = '#ffaa30';
const EYE_CORE = '#ff3814';

/**
 * His size and joints. These must match the `tiamat` row of `src/characters/archetypes.ts` (scale 1.94, bulk 1.52,
 * reach 1.12): the proxy rig below stands its bones where `humanoidRig` puts the baked ones.
 */
const TIAMAT_SCALE = 1.94;
/** Bind positions at modelling scale (multiply by `TIAMAT_SCALE`): chest, head, right elbow, left wrist. */
const CHEST_Y = 1.25;
const HEAD_Y = 1.62;
const ELBOW_X = 0.416;
const ELBOW_Y = 1.1714;
const WRIST_X = 0.5056;
const WRIST_Y = 0.8914;

/**
 * Where the gear meets the sculpt, in metres in the chest bone's space. From `TIAMAT_MOUNTS` in
 * `tools/bake/archetypes/tiamat.ts`: `(point - [0, CHEST_Y, 0]) * TIAMAT_SCALE`. Re-bake and re-check both if either moves.
 */
const HOWITZER_DECK: readonly [number, number, number] = [0.44 * TIAMAT_SCALE, (1.64 - CHEST_Y) * TIAMAT_SCALE, -0.05 * TIAMAT_SCALE];
const DRUM_PORT: readonly [number, number, number] = [-0.375 * TIAMAT_SCALE, (1.04 - CHEST_Y) * TIAMAT_SCALE, -0.215 * TIAMAT_SCALE];

/**
 * The rotary cannon, in metres along its bore from the elbow (+Z ahead, +Y up when he levels it, -X outboard).
 * The baked coupling cuff ends at 0.29 m; the locking collar swallows that flange and the receiver starts behind it.
 */
const GUN = {
  barrels: 6,
  clusterR: 0.086,
  barrelR: 0.029,
  collarZ: 0.295,
  receiverZ0: 0.34,
  receiverZ1: 0.8,
  bearingZ1: 0.94,
  shroudZ0: 0.955,
  shroudZ1: 1.39,
  barrelZ0: 0.92,
  barrelZ1: 2.03,
  cageZ0: 1.9,
  muzzleZ: 2.08,
  /** Between the two feed rollers under the receiver: where the belt leaves the gun. */
  feed: [0, -0.275, 0.52] as readonly [number, number, number],
} as const;
const barrelAngle = (i: number): number => (i / GUN.barrels) * TAU + Math.PI / GUN.barrels;

/** The belt: one link every `BELT_PITCH` metres, lying across `BELT_WIDTH`. */
const BELT_PITCH = 0.054;
const BELT_WIDTH = 0.21;
/** Enough links for 2.8 m: the longest reach measured across his poses is 2.3 m (cannon raised and firing). */
const BELT_LINKS = 52;
const BELT_MIN_LEN = 0.9;
/** Slack is paid out up to here; past it the belt simply runs straighter. */
const BELT_MAX_LEN = 2.45;

const _v0 = new THREE.Vector3();
const _v1 = new THREE.Vector3();
const _qOverride = new THREE.Quaternion();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _beltA = new THREE.Vector3();
const _beltB = new THREE.Vector3();
const _beltT = new THREE.Vector3();
const _beltX = new THREE.Vector3();
const _beltY = new THREE.Vector3();
const _beltN = new THREE.Vector3();
const _beltGunX = new THREE.Vector3();
const _beltDrumX = new THREE.Vector3();
const _beltP = new THREE.Vector3();
const _beltM = new THREE.Matrix4();
const _beltInv = new THREE.Matrix4();
const _beltHide = new THREE.Matrix4().makeScale(0, 0, 0);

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

const smooth01 = (t: number): number => {
  const c = t < 0 ? 0 : t > 1 ? 1 : t;
  return c * c * (3 - 2 * c);
};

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

  /**
   * The metal every piece of gear is drawn in. The shared `solid` metal is the one that sits right beside the baked body
   * (the brightened `nearby` one made the guns look pasted on); this is that metal with a trace of its own light, so the
   * darkest plates still show their edges in an unlit corner.
   */
  private readonly gearMat: THREE.MeshStandardMaterial;

  private readonly vulcanMount = new THREE.Group();
  private readonly vulcanMuzzleAnchor = new THREE.Object3D();
  private readonly vulcanMoving: MovingParts;
  private vulcanRecoil = 0;

  // ---- Ammo belt: cannon feed rollers (on `vulcanMount`) to the drum port (on the chest bone) ------------------
  private readonly beltGunAnchor = new THREE.Object3D();
  private readonly beltDrumAnchor = new THREE.Object3D();
  private readonly beltGeo: THREE.BufferGeometry;
  private readonly beltMesh: THREE.InstancedMesh;
  /** Horizontal heading from the gun to the drum, kept from the last frame it was well defined. */
  private readonly beltDir = new THREE.Vector3(0, 0, -1);
  /** A weight on a spring that trails the belt's middle, so the loop swings when he turns or swings the arm. */
  private readonly beltSway = new THREE.Vector3();
  private readonly beltSwayVel = new THREE.Vector3();
  private beltLen = 0;
  private beltFeed = 0;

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
    this.gearMat = materials.ctx.render.materials.patch(
      new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, metalness: 0.68, roughness: 0.44, emissive: '#0d1116' }),
    );

    // 1. Build the proxy with his proportions (3.5 m to the top of the helmet, small head)
    this.buildFallbackProxy(materials);
    this.root.add(this.fallbackRoot);

    // 2. Build live mounted heavy weapon rigs + ammo belt + eye sockets + left-palm crimson Lance charge orb
    this.howitzerMoving = this.buildShoulderHowitzer(materials);
    this.vulcanMoving = this.buildRightVulcan(materials);
    this.buildLeftSiegeClaw(materials);
    this.beltGeo = buildBeltLink();
    this.beltMesh = new THREE.InstancedMesh(this.beltGeo, this.gearMat, BELT_LINKS);
    this.beltMesh.name = 'tiamat-ammo-belt';
    this.beltMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    // The links are placed in the root's space every frame and range over two metres: no bounds worth testing.
    this.beltMesh.frustumCulled = false;
    for (let i = 0; i < BELT_LINKS; i++) this.beltMesh.setMatrixAt(i, _beltHide);
    this.root.add(this.beltMesh);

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
    const flareGeo = new THREE.SphereGeometry(0.046, 10, 8);
    this.eyeFlareL = new THREE.Mesh(flareGeo, this.eyeFlareMat);
    this.eyeFlareR = new THREE.Mesh(flareGeo, this.eyeFlareMat);
    this.eyeAnchorL.add(this.eyeFlareL);
    this.eyeAnchorR.add(this.eyeFlareR);

    // Attach to fallback bones initially (reparented cleanly to real baked `Character` bones once ready!)
    this.attachGearToBones(this.fallbackChest, this.fallbackHead, this.fallbackForeArmR, this.fallbackHandL);

    // 3. Kick off loading the real SDF-baked `tiamat` Character mesh when running in-game
    this.ensureBakedCharacter();
  }

  /** Attaches the baked `tiamat` mesh + PBR atlas synchronously if preloaded, else loads and swaps in. */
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
      // position & yaw). Setting `treadmill = true` tells `HumanoidAnimator` to drive full walk & run leg
      // strides directly from `_loco.speed` / `_loco.moveZ` and fire `onFootstep` on real foot plants!
      const anim = this.char.anim as unknown as {
        treadmill?: boolean;
        onFootstep?: ((x: number, y: number, z: number, strength: number) => void) | null;
      };
      anim.treadmill = true;
      anim.onFootstep = () => {
        this.footstepNow = true;
        this.footstepSide = this.footstepSide > 0 ? -1 : 1;
      };

      // Reparent the shoulder howitzer, the arm cannon, the belt's drum port, the siege claw and the twin eye anchors
      // onto the live skinned bones of the baked TIAMAT skeleton.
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
    // The 105 mm howitzer's turret stands on the ring baked into the left pauldron's gun deck.
    this.howitzerMount.position.set(HOWITZER_DECK[0], HOWITZER_DECK[1], HOWITZER_DECK[2]);
    this.howitzerMount.rotation.set(0, 0, 0);
    chestBone.add(this.howitzerMount);

    // The belt's far end: the feed throat on the ammo drum, on the right rear of the pack.
    this.beltDrumAnchor.position.set(DRUM_PORT[0], DRUM_PORT[1], DRUM_PORT[2]);
    chestBone.add(this.beltDrumAnchor);

    // The rotary cannon IS the right forearm. Its origin is the elbow joint and its bore (+Z) runs straight down the
    // forearm bone (-Y), the same line the baked coupling cuff is turned on, so there is nothing under it to clip. With
    // the arm levelled, the cannon's +Y is up: cowl on top, feed rollers and belt underneath.
    this.vulcanMount.position.set(0, 0, 0);
    this.vulcanMount.rotation.set(Math.PI * 0.5, 0, 0);
    foreArmRBone.add(this.vulcanMount);

    // The siege claw's hub sits on the ringed socket at the end of his left gauntlet: 0.42 m down the forearm's line
    // from the wrist, turned so its own -Y runs along that line.
    this.clawMount.position.set(0.127, -0.396, 0.028);
    this.clawMount.rotation.set(-0.068, 0, 0.31);
    handLBone.add(this.clawMount);

    // Twin ocular red-beam sockets locked directly inside his sculpted visor slits on the head bone
    headBone.add(this.eyeAnchorL);
    headBone.add(this.eyeAnchorR);
  }

  /** Lightweight proxy with his proportions, used only in headless tests or before the mesh streams in. */
  private buildFallbackProxy(materials: ModelMaterials): void {
    const s = TIAMAT_SCALE;
    const b = new ModelBuilder();
    // Broad chest over a narrow waist, long legs, small human-sized helmet: 3.5 m to the top of the head.
    b.solid(chamferBox(1.1, 0.86, 0.62, 0.14), CHASSIS_DARK, { at: [0, 1.36 * s, 0] });
    b.solid(chamferBox(0.6, 0.5, 0.42, 0.08), CHASSIS_MID, { at: [0, 1.05 * s, 0] });
    for (const side of [-1, 1] as const) {
      b.cyl(0.19, 0.13, 0.9 * s, 10, CHASSIS_DARK, { at: [side * 0.3, 0.46 * s, 0] });
      b.cyl(0.17, 0.14, 0.34 * s, 10, CHASSIS_MID, { at: [side * 0.7, 1.32 * s, 0], rot: [0, 0, side * 0.34] });
    }
    // Small human-sized head (~0.36 m wide)
    b.solid(chamferBox(0.36, 0.4, 0.38, 0.07), CHASSIS_DARK, { at: [0, 1.71 * s, 0.04] });
    this.fallbackRoot.add(materials.group(b, materials.nearby));

    // The proxy's bone pivots stand where `humanoidRig('tiamat')` puts the baked ones.
    this.fallbackChest.position.set(0, CHEST_Y * s, 0);
    this.fallbackHead.position.set(0, HEAD_Y * s, 0.02 * s);
    this.fallbackForeArmR.position.set(-ELBOW_X * s, ELBOW_Y * s, 0);
    this.fallbackHandL.position.set(WRIST_X * s, WRIST_Y * s, 0.02 * s);
    this.fallbackRoot.add(this.fallbackChest, this.fallbackHead, this.fallbackForeArmR, this.fallbackHandL);
  }

  private buildShoulderHowitzer(materials: ModelMaterials): MovingParts {
    // Turret race on the pauldron's baked deck ring.
    const baseB = new ModelBuilder();
    baseB.cyl(0.165, 0.185, 0.06, 16, CHASSIS_IRON, { at: [0, 0.03, 0] });
    baseB.cyl(0.14, 0.14, 0.024, 16, PISTON_STEEL, { at: [0, 0.07, 0] });
    this.howitzerMount.add(materials.group(baseB, this.gearMat));

    this.howitzerYawPivot.position.set(0, 0.08, 0);
    this.howitzerMount.add(this.howitzerYawPivot);

    // Trunnion yoke: a bed plate and two cheeks the cannon elevates between.
    const yokeB = new ModelBuilder();
    yokeB.solid(chamferBox(0.38, 0.06, 0.32, 0.02), CHASSIS_DARK, { at: [0, 0.03, 0] });
    const cheek: [number, number][] = [[-0.14, 0], [0.14, 0], [0.11, 0.2], [0.03, 0.27], [-0.05, 0.27], [-0.12, 0.2]];
    for (const side of [-1, 1] as const) {
      yokeB.solid(sideProfile(cheek, 0.04, 0.01), CHASSIS_MID, { at: [side * 0.178, 0.04, 0.01], rot: ACROSS });
      yokeB.cyl(0.05, 0.05, 0.03, 10, PISTON_STEEL, { at: [side * 0.204, 0.2, 0.03], rot: [0, 0, Math.PI / 2] });
    }
    yokeB.solid(sideProfile([[-0.08, 0.05], [0.08, 0.05], [0.06, 0.15], [-0.07, 0.15]], 0.012, 0.004), WAR_STRIPE_MAIN, {
      at: [0.202, 0.04, 0.01],
      rot: ACROSS,
    });
    this.howitzerYawPivot.add(materials.group(yokeB, this.gearMat));

    this.howitzerPitchPivot.position.set(0, 0.2, 0.03);
    this.howitzerYawPivot.add(this.howitzerPitchPivot);

    // The real 105 mm howitzer model at 0.28: its receiver sits between the cheeks.
    const built = buildGunSpec(HOWITZER_ARM, materials, this.gearMat);
    const cannonWrap = new THREE.Group();
    cannonWrap.scale.setScalar(0.28);
    cannonWrap.rotation.y = Math.PI; // Frame weapons point -Z; character faces +Z
    cannonWrap.position.set(0, 0, -0.06);
    cannonWrap.add(built.root);
    this.howitzerPitchPivot.add(cannonWrap);

    // The muzzle brake's mouth: 3.96 model units ahead at 0.28, less the wrap's 0.06 set-back.
    this.howitzerMuzzleAnchor.position.set(0, 0.011, 1.07);
    this.howitzerPitchPivot.add(this.howitzerMuzzleAnchor);

    return {
      slide: built.moving,
      slideRest: built.moving.position.clone(),
    };
  }

  /**
   * The 30 mm six-barrel rotary cannon that replaces his right forearm. Built in the mount's own space: origin on the
   * elbow, +Z down the bore. Returns the barrel cluster, which spins about Z and slides back on recoil.
   */
  private buildRightVulcan(materials: ModelMaterials): MovingParts {
    const b = new ModelBuilder();

    // Locking collar that swallows the baked cuff's flange, with six lugs and a crimson witness ring.
    b.cyl(0.228, 0.228, 0.09, 16, CHASSIS_IRON, { at: [0, 0, GUN.collarZ], rot: ALONG_Z });
    b.cyl(0.234, 0.234, 0.02, 16, WAR_STRIPE_MAIN, { at: [0, 0, GUN.collarZ + 0.012], rot: ALONG_Z });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * TAU;
      b.solid(chamferBox(0.06, 0.034, 0.07, 0.01), PISTON_STEEL, {
        at: [Math.cos(a) * 0.236, Math.sin(a) * 0.236, GUN.collarZ - 0.008],
        rot: [0, 0, a - Math.PI / 2],
      });
    }

    // Heavy breech housing: an eight-sided section down the bore, necked to the collar behind and the bearing ahead.
    const recvLen = GUN.receiverZ1 - GUN.receiverZ0;
    const recvMid = (GUN.receiverZ0 + GUN.receiverZ1) / 2;
    b.cyl(0.2, 0.222, 0.06, 8, CHASSIS_DARK, { at: [0, 0, GUN.receiverZ0 + 0.005], rot: [Math.PI / 2, Math.PI / 8, 0] });
    b.solid(chamferBox(0.4, 0.36, recvLen, 0.085), CHASSIS_OBSIDIAN, { at: [0, 0, recvMid] });

    // Sloped top cowl with heat louvers and two thin amber vent slits.
    b.solid(sideProfile([[0.37, 0.165], [0.82, 0.165], [0.73, 0.238], [0.43, 0.238], [0.37, 0.2]], 0.27, 0.02), CHASSIS_MID, { rot: ACROSS });
    for (let i = 0; i < 4; i++) {
      b.solid(chamferBox(0.2, 0.016, 0.034, 0.004), CHASSIS_IRON, { at: [0, 0.243, 0.465 + i * 0.075] });
    }
    for (let i = 0; i < 2; i++) {
      b.glow(new THREE.BoxGeometry(0.15, 0.006, 0.012), VENT_AMBER, 3.0, { at: [0, 0.2405, 0.5025 + i * 0.15] });
    }

    // Inboard cheek armour with the crimson war-stripe; outboard, the rotor drive motor on its saddle.
    const cheek: [number, number][] = [[0.38, -0.1], [0.76, -0.1], [0.8, -0.02], [0.75, 0.1], [0.41, 0.1], [0.38, 0.04]];
    b.solid(sideProfile(cheek, 0.035, 0.01), CHASSIS_MID, { at: [0.2, 0, 0], rot: ACROSS });
    b.solid(sideProfile([[0.47, -0.035], [0.7, -0.035], [0.72, 0.035], [0.49, 0.035]], 0.014, 0.004), WAR_STRIPE_MAIN, { at: [0.221, 0, 0], rot: ACROSS });
    b.solid(sideProfile(cheek, 0.03, 0.008), CHASSIS_DARK, { at: [-0.198, 0, 0], rot: ACROSS });
    b.cyl(0.082, 0.082, 0.3, 12, CHASSIS_IRON, { at: [-0.265, 0.02, 0.57], rot: ALONG_Z });
    b.cyl(0.062, 0.07, 0.06, 12, PISTON_STEEL, { at: [-0.265, 0.02, 0.75], rot: ALONG_Z });
    b.cyl(0.086, 0.086, 0.028, 12, SHELL_BRASS, { at: [-0.265, 0.02, 0.5], rot: ALONG_Z });
    b.cyl(0.05, 0.05, 0.05, 10, BORE_DARK, { at: [-0.265, 0.02, 0.395], rot: ALONG_Z });

    // Feed throat under the breech: a hood with two guide rollers. The belt leaves between them (`GUN.feed`).
    b.solid(sideProfile([[0.4, -0.15], [0.66, -0.15], [0.63, -0.25], [0.6, -0.31], [0.44, -0.31], [0.41, -0.25]], 0.27, 0.014), CHASSIS_MID, { rot: ACROSS });
    b.solid(sideProfile([[0.445, -0.26], [0.595, -0.26], [0.585, -0.325], [0.455, -0.325]], 0.225, 0.006), BORE_DARK, { rot: ACROSS });
    for (const z of [0.44, 0.6]) {
      b.cyl(0.034, 0.034, 0.3, 10, PISTON_STEEL, { at: [0, -0.305, z], rot: [0, 0, Math.PI / 2] });
      for (const x of [-0.152, 0.152]) b.cyl(0.046, 0.046, 0.022, 10, CHASSIS_IRON, { at: [x, -0.305, z], rot: [0, 0, Math.PI / 2] });
    }
    b.solid(sideProfile([[0.43, -0.2], [0.62, -0.2], [0.61, -0.225], [0.44, -0.225]], 0.274, 0.004), WAR_STRIPE_MAIN, { rot: ACROSS });

    // Front bearing: a stepped steel collar the barrel cluster turns in.
    b.cyl(0.158, 0.19, 0.1, 16, PISTON_STEEL, { at: [0, 0, GUN.receiverZ1 + 0.045], rot: ALONG_Z });
    b.cyl(0.14, 0.158, 0.05, 16, CHASSIS_IRON, { at: [0, 0, GUN.bearingZ1 - 0.03], rot: ALONG_Z });

    // Ventilated cooling shroud: three rings and eight slats, open between, the barrels turning inside.
    const shroudLen = GUN.shroudZ1 - GUN.shroudZ0;
    const shroudMid = (GUN.shroudZ0 + GUN.shroudZ1) / 2;
    b.solid(ringPlate(0.15, 0.122, 0.055), CHASSIS_MID, { at: [0, 0, GUN.shroudZ0 + 0.02] });
    b.solid(ringPlate(0.155, 0.146, 0.018, 0.003), WAR_STRIPE_MAIN, { at: [0, 0, GUN.shroudZ0 + 0.02] });
    b.solid(ringPlate(0.146, 0.126, 0.026), CHASSIS_DARK, { at: [0, 0, shroudMid] });
    b.solid(ringPlate(0.15, 0.122, 0.05), CHASSIS_MID, { at: [0, 0, GUN.shroudZ1 - 0.025] });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * TAU + Math.PI / 8;
      b.solid(chamferBox(0.04, 0.013, shroudLen - 0.04, 0.004), CHASSIS_DARK, {
        at: [Math.cos(a) * 0.138, Math.sin(a) * 0.138, shroudMid],
        rot: [0, 0, a - Math.PI / 2],
      });
    }
    // Stiffening spine from the cowl out along the top of the shroud, and twin recoil recuperators beneath it.
    b.solid(sideProfile([[0.8, 0.15], [0.97, 0.15], [1.37, 0.146], [1.37, 0.172], [0.95, 0.205], [0.8, 0.205]], 0.06, 0.01), CHASSIS_IRON, { rot: ACROSS });
    for (const x of [-0.105, 0.105]) {
      b.cyl(0.034, 0.034, 0.44, 10, CHASSIS_IRON, { at: [x, -0.172, 1.0], rot: ALONG_Z });
      b.cyl(0.02, 0.02, 0.2, 8, PISTON_STEEL, { at: [x, -0.172, 1.3], rot: ALONG_Z });
      b.cyl(0.038, 0.038, 0.024, 10, SHELL_BRASS, { at: [x, -0.172, 1.21], rot: ALONG_Z });
    }
    this.vulcanMount.add(materials.group(b, this.gearMat));

    // ---- The barrel cluster: spins about the bore and slides back on recoil -------------------------------------
    const m = new ModelBuilder();
    const barrelLen = GUN.barrelZ1 - GUN.barrelZ0;
    const barrelMid = (GUN.barrelZ0 + GUN.barrelZ1) / 2;
    m.cyl(0.026, 0.03, barrelLen, 8, CHASSIS_IRON, { at: [0, 0, barrelMid], rot: ALONG_Z });
    for (let i = 0; i < GUN.barrels; i++) {
      const a = barrelAngle(i);
      const x = Math.cos(a) * GUN.clusterR, y = Math.sin(a) * GUN.clusterR;
      m.cyl(0.036, 0.038, 0.17, 10, CHASSIS_DARK, { at: [x, y, GUN.barrelZ0 + 0.1], rot: ALONG_Z });
      m.cyl(0.0395, 0.0395, 0.022, 10, SHELL_BRASS, { at: [x, y, GUN.barrelZ0 + 0.2], rot: ALONG_Z });
      m.cyl(GUN.barrelR - 0.003, GUN.barrelR, barrelLen, 10, PISTON_STEEL, { at: [x, y, barrelMid], rot: ALONG_Z });
      m.cyl(0.035, 0.033, 0.06, 10, CHASSIS_IRON, { at: [x, y, GUN.barrelZ1 - 0.02], rot: ALONG_Z });
      m.cyl(0.017, 0.017, 0.03, 8, BORE_DARK, { at: [x, y, GUN.barrelZ1 + 0.002], rot: ALONG_Z });
    }
    // Rotor drive plate seated in the bearing mouth.
    m.solid(ringPlate(0.132, 0.03, 0.04), CHASSIS_DARK, { at: [0, 0, GUN.bearingZ1 + 0.01] });
    // Reinforced barrel clamps: one at the shroud's mouth, one mid-run, one under the flash cage.
    for (const z of [GUN.shroudZ1 + 0.06, 1.67, GUN.cageZ0]) {
      m.solid(barrelClamp(0.04, 0.045, GUN.barrelR + 0.002, true), CHASSIS_MID, { at: [0, 0, z] });
      m.solid(barrelClamp(0.014, 0.049, GUN.barrelR + 0.001, false), CHASSIS_IRON, { at: [0, 0, z + 0.027] });
    }
    // Muzzle flash cage: six bars between a rear ring and a bright machined mouth ring.
    const cageLen = GUN.muzzleZ - GUN.cageZ0;
    m.solid(ringPlate(0.14, 0.112, 0.036), CHASSIS_DARK, { at: [0, 0, GUN.cageZ0 + 0.045] });
    m.solid(ringPlate(0.14, 0.114, 0.034), CHASSIS_MID, { at: [0, 0, GUN.muzzleZ - 0.017] });
    m.solid(ringPlate(0.142, 0.132, 0.012, 0.003), PISTON_STEEL, { at: [0, 0, GUN.muzzleZ - 0.004] });
    for (let i = 0; i < GUN.barrels; i++) {
      const a = (i / GUN.barrels) * TAU;
      m.solid(chamferBox(0.026, 0.016, cageLen - 0.03, 0.005), CHASSIS_IRON, {
        at: [Math.cos(a) * 0.127, Math.sin(a) * 0.127, GUN.cageZ0 + cageLen / 2 + 0.01],
        rot: [0, 0, a - Math.PI / 2],
      });
    }
    m.cyl(0.03, 0.022, 0.05, 6, CHASSIS_DARK, { at: [0, 0, GUN.barrelZ1 + 0.01], rot: ALONG_Z });

    const barrels = materials.group(m, this.gearMat);
    this.vulcanMount.add(barrels);

    // The muzzle is the mouth of the flash cage, on the bore.
    this.vulcanMuzzleAnchor.position.set(0, 0, GUN.muzzleZ);
    this.vulcanMount.add(this.vulcanMuzzleAnchor);
    this.beltGunAnchor.position.set(GUN.feed[0], GUN.feed[1], GUN.feed[2]);
    this.vulcanMount.add(this.beltGunAnchor);

    return { barrels };
  }

  private buildLeftSiegeClaw(materials: ModelMaterials): void {
    // Hub: a ring round the gauntlet's baked socket that the three talons hinge on. -Y runs out of the fist.
    const hubB = new ModelBuilder();
    hubB.cyl(0.176, 0.19, 0.07, 12, CHASSIS_DARK, { at: [0, 0.0, 0] });
    hubB.cyl(0.196, 0.196, 0.018, 12, WAR_STRIPE_MAIN, { at: [0, 0.01, 0] });
    hubB.cyl(0.15, 0.165, 0.035, 12, CHASSIS_IRON, { at: [0, -0.05, 0] });
    this.clawMount.add(materials.group(hubB, this.gearMat));

    // One talon, drawn from the side: `z` out from the hub's axis, `y` down its length. A hooked sickle half a metre
    // long behind an armoured knuckle. Rotating a finger about X closes its tip toward the axis.
    const talon: [number, number][] = [
      [-0.05, 0.035], [0.055, 0.035], [0.088, -0.06], [0.094, -0.19], [0.066, -0.32], [0.005, -0.42], [-0.08, -0.485],
      [-0.03, -0.385], [0.008, -0.29], [0.02, -0.18], [0.008, -0.075], [-0.05, -0.02],
    ];
    const knuckle: [number, number][] = [[-0.045, 0.05], [0.07, 0.05], [0.108, -0.04], [0.104, -0.15], [0.06, -0.17], [0.03, -0.06], [-0.045, -0.01]];
    const angles = [Math.PI / 2, Math.PI / 2 + TAU / 3, Math.PI / 2 + (2 * TAU) / 3];
    for (let i = 0; i < 3; i++) {
      const a = angles[i]!;
      const fingerPivot = new THREE.Group();
      fingerPivot.position.set(Math.cos(a) * 0.15, -0.035, Math.sin(a) * 0.15);
      fingerPivot.rotation.y = -a + Math.PI / 2;

      const fB = new ModelBuilder();
      fB.solid(sideProfile(talon, 0.05, 0.016), CLAW_TIP_STEEL, { rot: ACROSS });
      fB.solid(sideProfile(knuckle, 0.082, 0.014), CHASSIS_MID, { rot: ACROSS });
      fB.solid(sideProfile([[0.085, -0.03], [0.112, -0.045], [0.108, -0.13], [0.085, -0.14]], 0.03, 0.006), WAR_STRIPE_MAIN, { rot: ACROSS });
      fB.cyl(0.03, 0.03, 0.1, 10, PISTON_STEEL, { at: [0, 0.0, 0.0], rot: [0, 0, Math.PI / 2] });
      fingerPivot.add(materials.group(fB, this.gearMat));
      this.clawMount.add(fingerPivot);
      this.clawFingers.push(fingerPivot);
    }

    // World anchor inside the three talons, where a grabbed soldier is clutched
    this.clawGripAnchor.position.set(0, -0.3, 0);
    this.clawMount.add(this.clawGripAnchor);

    // Emitter just ahead of the hub's lens, cradled by the talons, for crimson Lance energy balls
    this.leftPalmAnchor.position.set(0, -0.2, 0.05);
    this.clawMount.add(this.leftPalmAnchor);
  }

  /** Kicks the 105 mm shoulder howitzer recoil slide backward on fire. */
  kickHowitzer(amount = 1): void {
    this.howitzerRecoil = Math.min(1.2, this.howitzerRecoil + amount);
  }

  /** Brief recoil pulse on the right-arm 30 mm cannon: the barrel cluster slides back in its bearing. */
  kickVulcan(amount = 0.12): void {
    this.vulcanRecoil = Math.min(0.05, this.vulcanRecoil + amount * 0.09);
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
      const restY = WRIST_Y * TIAMAT_SCALE;
      const liftY = input.clawAction === 'grab_hold'
        ? restY + 1.3
        : palmActive
          ? restY + 0.7
          : restY;
      const pushZ = input.clawAction === 'grab_hold'
        ? 0.65
        : palmActive
          ? 0.78
          : 0.02 * TIAMAT_SCALE;
      this.fallbackHandL.position.set(WRIST_X * TIAMAT_SCALE, liftY, pushZ);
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

    // 3. Right-arm 30 mm rotary cannon: barrel spin about the bore, and the cluster running back out after recoil
    if (this.vulcanRecoil > 0) this.vulcanRecoil = Math.max(0, this.vulcanRecoil - dt * 0.45);
    if (input.vulcanSpinRate > 0.01) this.vulcanAngle += dt * (4 + input.vulcanSpinRate * 36);
    if (this.vulcanMoving.barrels) {
      this.vulcanMoving.barrels.position.z = -this.vulcanRecoil;
      this.vulcanMoving.barrels.rotation.z = this.vulcanAngle;
    }

    // 4. Articulated 3-talon left siege claw grip: splayed open at rest, hooked shut round whatever it holds
    const gripAngle = -0.24 + clamp(input.clawGrip, 0, 1) * 0.6;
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

    // 7. Re-hang the ammo belt between the cannon and the drum, now that every bone is where it will be drawn
    this.updateBelt(dt, input.vulcanSpinRate);
  }

  /**
   * Hangs the belt as a catenary from the cannon's feed rollers to the drum's feed throat, both read in world space after
   * the bones have moved, so it follows the arm through every aim, swing and stride. The drum pays out and takes up
   * slack: the belt is a little longer than the reach between the two ports, never taut and never dragging. Links sit a
   * fixed pitch apart from the gun end, and creep toward the gun while the barrels turn.
   */
  private updateBelt(dt: number, spin: number): void {
    const mesh = this.beltMesh;
    this.beltGunAnchor.getWorldPosition(_beltA);
    this.beltDrumAnchor.getWorldPosition(_beltB);

    // Horizontal run and rise from the gun to the drum. With one port straight over the other, keep the last heading.
    const dx = _beltB.x - _beltA.x, dz = _beltB.z - _beltA.z;
    const rise = _beltB.y - _beltA.y;
    let run = Math.hypot(dx, dz);
    if (run > 0.03) this.beltDir.set(dx / run, 0, dz / run);
    else run = 0.03;
    const dir = this.beltDir;
    const chord = Math.hypot(run, rise);

    const want = clamp(chord * 1.16 + 0.2, BELT_MIN_LEN, BELT_MAX_LEN);
    this.beltLen = this.beltLen > 0 ? this.beltLen + (want - this.beltLen) * (1 - Math.exp(-9 * dt)) : want;
    const len = Math.max(this.beltLen, chord * 1.012 + 0.01);
    this.beltLen = len;

    // Catenary y = a cosh((x - x0) / a): solve sinh(u) / u = sqrt(len^2 - rise^2) / run for u = run / 2a by Newton,
    // from a start to the right of the root so it only ever walks down onto it.
    const k = Math.sqrt(len * len - rise * rise) / run;
    let u = k < 3 ? Math.sqrt(6 * Math.max(k - 1, 1e-6)) : Math.log(2 * k) + Math.log(Math.log(2 * k));
    for (let i = 0; i < 6; i++) {
      const slope = Math.cosh(u) - k;
      if (slope < 1e-6) break;
      u -= (Math.sinh(u) - k * u) / slope;
    }
    const a = run / (2 * Math.max(u, 1e-4));
    const x0 = run / 2 - a * Math.atanh(clamp(rise / len, -0.999, 0.999));
    const sh0 = Math.sinh(-x0 / a);
    const ch0 = Math.sqrt(1 + sh0 * sh0);

    // The loop's middle trails on a spring, so it swings out when he turns and settles after.
    const step = Math.min(dt, 0.05);
    _beltP.addVectors(_beltA, _beltB).multiplyScalar(0.5);
    if (this.beltSway.distanceToSquared(_beltP) > 1.2 * 1.2 || step <= 0) {
      this.beltSway.copy(_beltP);
      this.beltSwayVel.set(0, 0, 0);
    } else {
      this.beltSwayVel.x += ((_beltP.x - this.beltSway.x) * 70 - this.beltSwayVel.x * 10) * step;
      this.beltSwayVel.y += ((_beltP.y - this.beltSway.y) * 70 - this.beltSwayVel.y * 10) * step;
      this.beltSwayVel.z += ((_beltP.z - this.beltSway.z) * 70 - this.beltSwayVel.z * 10) * step;
      this.beltSway.addScaledVector(this.beltSwayVel, step);
    }
    let swayX = this.beltSway.x - _beltP.x, swayY = this.beltSway.y - _beltP.y, swayZ = this.beltSway.z - _beltP.z;
    const swayLen = Math.hypot(swayX, swayY, swayZ);
    if (swayLen > 0.22) {
      const f = 0.22 / swayLen;
      swayX *= f; swayY *= f; swayZ *= f;
    }

    // Cartridges lie across the hanging plane, as a belt hangs. Near each port they turn to lie across that port's slot.
    _beltN.set(-dir.z, 0, dir.x);
    _beltGunX.setFromMatrixColumn(this.vulcanMount.matrixWorld, 0).normalize();
    if (_beltGunX.dot(_beltN) < 0) _beltGunX.negate();
    const drumParent = this.beltDrumAnchor.parent;
    if (drumParent) _beltDrumX.setFromMatrixColumn(drumParent.matrixWorld, 0).normalize();
    else _beltDrumX.copy(_beltN);
    if (_beltDrumX.dot(_beltN) < 0) _beltDrumX.negate();

    if (spin > 0.01) this.beltFeed = (this.beltFeed + dt * spin * 1.5) % BELT_PITCH;
    _beltInv.copy(this.root.matrixWorld).invert();

    for (let i = 0; i < BELT_LINKS; i++) {
      const s = (i + 0.5) * BELT_PITCH - this.beltFeed;
      if (s < 0 || s > len) {
        mesh.setMatrixAt(i, _beltHide);
        continue;
      }
      const q = s / a + sh0;
      const ch = Math.sqrt(1 + q * q);
      const x = x0 + a * Math.asinh(q);
      const y = a * (ch - ch0);
      const bow = Math.sin((s / len) * Math.PI);
      _beltP.set(_beltA.x + dir.x * x + swayX * bow, _beltA.y + y + swayY * bow, _beltA.z + dir.z * x + swayZ * bow);
      _beltT.set(dir.x / ch, q / ch, dir.z / ch);

      const nearGun = 1 - smooth01(s / 0.3);
      const nearDrum = 1 - smooth01((len - s) / 0.3);
      _beltX.copy(_beltN)
        .addScaledVector(_beltGunX, nearGun).addScaledVector(_beltN, -nearGun)
        .addScaledVector(_beltDrumX, nearDrum).addScaledVector(_beltN, -nearDrum);
      _beltX.addScaledVector(_beltT, -_beltX.dot(_beltT));
      if (_beltX.lengthSq() < 1e-4) _beltX.copy(_beltN).addScaledVector(_beltT, -_beltN.dot(_beltT));
      _beltX.normalize();
      _beltY.crossVectors(_beltT, _beltX);

      _beltM.makeBasis(_beltX, _beltY, _beltT).setPosition(_beltP).premultiply(_beltInv);
      mesh.setMatrixAt(i, _beltM);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  private isContinuousPhasePair(from: TiamatClawAction, to: TiamatClawAction): boolean {
    return (from === 'windup' && to === 'sweep')
      || (from === 'vulcan_windup' && to === 'vulcan_fire')
      || (from === 'howitzer_aim' && to === 'howitzer_fire')
      || (from === 'palm_charge' && to === 'palm_blast_release')
      || (from === 'grab_hold' && to === 'throw_release')
      || (from === 'jugg_rip_lift' && to === 'jugg_rip_tear');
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
        _qOverride.setFromEuler(_euler.set(-0.92, 0, 0));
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
          _qOverride.setFromEuler(_euler.set(-0.9, 0, 0));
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
          _qOverride.setFromEuler(_euler.set(-1.0, 0, 0));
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
    } else if (input.clawAction === 'jugg_rip_lift') {
      // Plant wide power stance, seize the Juggernaut with BOTH arms, and heave him sky-high overhead!
      rightArmHandled = true;
      const hoist = p * p * (3 - 2 * p);
      if (spine) {
        _qOverride.setFromEuler(_euler.set(0.18 - hoist * 0.30, 0, 0));
        spine.quaternion.slerp(_qOverride, 0.88);
      }
      if (chest) {
        _qOverride.setFromEuler(_euler.set(0.22 - hoist * 0.38, 0, 0));
        chest.quaternion.slerp(_qOverride, 0.92);
      }
      if (upperL && foreL) {
        _qOverride.setFromEuler(_euler.set(-1.15 - hoist * 1.65, 0.14 - hoist * 0.10, 0.24 + hoist * 0.16));
        upperL.quaternion.slerp(_qOverride, 0.95);
        _qOverride.setFromEuler(_euler.set(-0.62 + hoist * 0.34, 0, 0));
        foreL.quaternion.slerp(_qOverride, 0.95);
      }
      if (upperR && foreR) {
        _qOverride.setFromEuler(_euler.set(-1.10 - hoist * 1.60, -0.14 + hoist * 0.10, -0.24 - hoist * 0.16));
        upperR.quaternion.slerp(_qOverride, 0.95);
        _qOverride.setFromEuler(_euler.set(-0.75 + hoist * 0.42, 0, 0));
        foreR.quaternion.slerp(_qOverride, 0.95);
      }
      if (thighL && thighR && shinL && shinR) {
        const brace = 0.22 - hoist * 0.08;
        _qOverride.setFromEuler(_euler.set(-brace, 0, 0.14));
        thighL.quaternion.slerp(_qOverride, 0.85);
        _qOverride.setFromEuler(_euler.set(-brace, 0, -0.14));
        thighR.quaternion.slerp(_qOverride, 0.85);
        _qOverride.setFromEuler(_euler.set(brace * 1.4, 0, 0));
        shinL.quaternion.slerp(_qOverride, 0.85);
        shinR.quaternion.slerp(_qOverride, 0.85);
      }
    } else if (input.clawAction === 'jugg_rip_tear') {
      // Phase 0..0.32: trembling high-overhead strain; Phase 0.32..1.0: violent outward two-arm rip apart & roar!
      rightArmHandled = true;
      const strain = p < 0.32 ? p / 0.32 : 1;
      const rip = p < 0.32 ? 0 : 1 - Math.pow(1 - clamp((p - 0.32) / 0.34, 0, 1), 3);
      const settle = p > 0.76 ? clamp((p - 0.76) / 0.24, 0, 1) : 0;
      const tremble = p < 0.32 ? Math.sin(this.animTime * 68) * 0.055 * strain : 0;
      if (spine) {
        _qOverride.setFromEuler(_euler.set((-0.12 - rip * 0.14) * (1 - settle * 0.5), 0, 0));
        spine.quaternion.slerp(_qOverride, 0.9);
      }
      if (chest) {
        _qOverride.setFromEuler(_euler.set((-0.16 - rip * 0.18) * (1 - settle * 0.5), 0, 0));
        chest.quaternion.slerp(_qOverride, 0.94);
      }
      if (upperL && foreL) {
        const pitchL = -2.80 + rip * 1.38 + settle * 0.55;
        const rollL = 0.40 + strain * 0.24 + rip * 0.72 + tremble;
        _qOverride.setFromEuler(_euler.set(pitchL, -rip * 0.24, rollL));
        upperL.quaternion.slerp(_qOverride, 0.96);
        _qOverride.setFromEuler(_euler.set(-0.28 - rip * 0.16, 0, 0));
        foreL.quaternion.slerp(_qOverride, 0.96);
      }
      if (upperR && foreR) {
        const pitchR = -2.70 + rip * 1.32 + settle * 0.65;
        const rollR = -0.40 - strain * 0.24 - rip * 0.72 - tremble;
        _qOverride.setFromEuler(_euler.set(pitchR, rip * 0.24, rollR));
        upperR.quaternion.slerp(_qOverride, 0.96);
        _qOverride.setFromEuler(_euler.set(-0.33 - rip * 0.18 - settle * 0.4, 0, 0));
        foreR.quaternion.slerp(_qOverride, 0.96);
      }
      if (thighL && thighR && shinL && shinR) {
        const brace = (0.14 + rip * 0.12) * (1 - settle * 0.5);
        _qOverride.setFromEuler(_euler.set(-brace, 0, 0.16));
        thighL.quaternion.slerp(_qOverride, 0.85);
        _qOverride.setFromEuler(_euler.set(-brace, 0, -0.16));
        thighR.quaternion.slerp(_qOverride, 0.85);
        _qOverride.setFromEuler(_euler.set(brace * 1.4, 0, 0));
        shinL.quaternion.slerp(_qOverride, 0.85);
        shinR.quaternion.slerp(_qOverride, 0.85);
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
        // Heavy-gunner low-ready carry: upper arm slightly back, elbow bent forward so cannon angles menacingly ahead.
        // The cannon is two metres from elbow to muzzle, so the elbow is bent well up and held there firmly: at a full
        // charge the arm's swing must not dip the flash cage into the ground.
        _qOverride.setFromEuler(_euler.set(-0.22, -0.05, -0.14));
        upperR.quaternion.slerp(_qOverride, 0.84);
        _qOverride.setFromEuler(_euler.set(-1.14, 0, 0));
        foreR.quaternion.slerp(_qOverride, 0.9);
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
    this.root.remove(this.beltMesh);
    this.beltMesh.dispose();
    this.beltGeo.dispose();
    this.gearMat.dispose();
  }
}

/**
 * One link of the belt, built round its own origin: +Z along the belt, X across it (the cartridge's axis, nose to +X), Y
 * through its thickness. A ribbed chute hoop, the two spine tabs that join it to the next hoop, and inside it a 30 mm
 * round in its link.
 */
function buildBeltLink(): THREE.BufferGeometry {
  const b = new ModelBuilder();
  const w = BELT_WIDTH, t = 0.078, rib = 0.028;
  // Chute hoop: two flat bars and two side cheeks.
  for (const y of [-1, 1]) b.solid(chamferBox(w, 0.012, rib, 0.004), CHASSIS_MID, { at: [0, y * (t / 2), 0] });
  for (const x of [-1, 1]) b.solid(chamferBox(0.014, t + 0.012, rib, 0.004), CHASSIS_DARK, { at: [x * (w / 2 - 0.007), 0, 0] });
  // Spine tabs: they bridge the gap to the next hoop, so the chute reads as one flexing run.
  for (const x of [-1, 1]) b.box(0.007, 0.03, BELT_PITCH, CHASSIS_IRON, { at: [x * (w / 2 - 0.012), 0, 0] });
  // The round: brass case, rim, steel projectile with a dark nose band, and the link clip over the case.
  const across: readonly [number, number, number] = [0, 0, Math.PI / 2];
  b.cyl(0.0195, 0.0195, 0.108, 8, SHELL_BRASS, { at: [-0.026, 0, 0], rot: across });
  b.cyl(0.0225, 0.0225, 0.008, 8, '#8a6a2c', { at: [-0.082, 0, 0], rot: across });
  b.cyl(0.0185, 0.007, 0.056, 8, PISTON_STEEL, { at: [0.056, 0, 0], rot: across });
  b.cyl(0.0195, 0.0195, 0.007, 8, WAR_STRIPE_MAIN, { at: [0.03, 0, 0], rot: across });
  b.solid(chamferBox(0.06, 0.01, 0.046, 0.003), CHASSIS_IRON, { at: [-0.03, 0.021, 0] });
  const geo = b.solidGeometry();
  if (!geo) throw new Error('tiamat: empty belt link');
  return geo;
}
