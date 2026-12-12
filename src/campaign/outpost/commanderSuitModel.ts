/**
 * The Level 1 Commander's exo suit: the "MK-IV BASTION COMMAND EXO", model and animation only.
 *
 * A 2.85 m armoured walker with a glazed cockpit (the Commander sits inside and can be seen through the
 * canopy), a breach shield on a hydraulic left arm, a six-barrel rotary gun under the right arm, a
 * folding six-tube mortar rack across the back and a louvred reactor below it (the rear weak point).
 *
 * Axes: local +Z is forward, +Y up, +X is the suit's LEFT (shield side), -X its right (gun side).
 * Feet stand on y = 0. Nothing here knows about gameplay: the boss controller feeds `update()` a
 * `CommanderSuitAnimState` every frame and reads the anchors back.
 *
 * Heights (feet at 0): cowl top 2.76 m, mortar rack folded 2.85 m, deployed about 3.05 m, shoulders
 * 2.68 m, 1.96 m across the pauldrons (2.08 m across the elbows and the gun's ammunition box). 'dormant' crouches to about 2.2 m, 'sprint_stairs' stays under 2.65 m.
 */
import * as THREE from 'three';
import { clamp, damp, lerp, smoothstep } from '../../core/math';
import { ModelBuilder, ModelMaterials } from '../../progression/modelkit';

// ---- Public types --------------------------------------------------------------------------------------------------

export type CommanderSuitMode =
  | 'dormant'
  | 'boarding'
  | 'powerup'
  | 'idle'
  | 'walk'
  | 'sprint_stairs'
  | 'minigun_fire'
  | 'shield_brace'
  | 'stomp'
  | 'shield_bash'
  | 'mortar_call'
  | 'stagger'
  | 'dying'
  | 'dead';

export type SuitShieldState = 'intact' | 'cracked' | 'sheared';

export interface CommanderSuitAnimState {
  mode: CommanderSuitMode;
  /** Independent upper torso yaw relative to legs (radians). Positive turns the torso to the suit's LEFT (+X). */
  torsoYaw?: number;
  /**
   * Right-arm minigun pitch in radians, measured from the suit root's horizontal plane (torso lean is cancelled out).
   * **Positive aims UP, negative aims DOWN.** Omitted: the gun rests in the mode's own pose.
   */
  aimPitch?: number;
  /** Forward speed in m/s for the walk/sprint stride cycle. Negative walks backward. */
  moveSpeed?: number;
  /** Lateral strafe component (-1..1). Positive steps toward the suit's RIGHT (-X), negative toward its left (+X). */
  strafe?: number;
  /** Normalized progress 0..1 for staged modes: 'boarding' (hatch closing), 'powerup' (rising & deploying), 'shield_bash' (0..0.4 windup, 0.4..0.75 lunge, 0.75..1 recover), 'dying' (0..1 collapse). */
  progress?: number;
  /** Minigun barrel spin speed 0..1. */
  spinRate?: number;
  /** Muzzle flash intensity 0..1 (pulsed when firing). */
  muzzleFlash?: number;
  /** Rear thermal reactor glow / louver opening 0..1. */
  reactorHeat?: number;
  /**
   * Explicit override for mortar rack deployment 0..1 (defaults by mode if omitted). 0 lies flat on the roof, 1 stands at
   * the 55 degree ready angle. Note that an override above 0 in 'sprint_stairs' lifts the suit over its 2.65 m limit.
   */
  mortarRackDeploy?: number;
  /** Brief flash pulse 0..1 on mortar tubes when launching a salvo. */
  mortarFlash?: number;
  /** Brief hit-reaction flinch 0..1. */
  hitFlinch?: number;
}

// ---- Palette -------------------------------------------------------------------------------------------------------

const OLIVE = '#3b4732';
const OLIVE_DARK = '#2a3423';
const STEEL_DARK = '#20252b';
const STEEL = '#38414b';
const STEEL_LIGHT = '#6b7682';
const BRASS = '#c59b38';
const BRASS_DARK = '#8a6922';
const HAZARD = '#d49b24';
const HAZARD_BLACK = '#181a1d';
const RUBBER = '#121416';
const LEATHER = '#2b2019';
const CHARRED = '#0f0d0c';
const AMBER = '#ff9c28';

const C_CRIMSON = new THREE.Color('#ff3824');
const C_AMBER = new THREE.Color('#ff9c28');
const C_CABIN = new THREE.Color('#ff9a42');
const C_REACTOR_COOL = new THREE.Color('#ff5a10');
const C_REACTOR_HOT = new THREE.Color('#ffc468');
const C_GLASS = new THREE.Color('#a9b77c');
const C_GLASS_CRACKED = new THREE.Color('#585c40');

// ---- Rig measurements (metres) -------------------------------------------------------------------------------------

const HIP_X = 0.4;
const THIGH = 0.54;
const SHANK = 0.52;
const META = 0.34;
const ANKLE_H = 0.14;
const STAND_HIP = 1.12;
/** Torso origin above the hip line: `TORSO_Y0 + TORSO_LIFT * lift`. Standing (lift 1) puts it 1.30 m off the ground. */
const TORSO_Y0 = 0.08;
const TORSO_LIFT = 0.1;

const SHOULDER_X = 0.72;
const SHOULDER_Y = 0.98;
const SHOULDER_Z = -0.08;
const UPPER_ARM = 0.52;
const FOREARM = 0.62;
const GUN_DROP = 0.55;

/** Pilot seat, in torso space. Standing, that is (0, 1.38, 0.14) from the suit root. */
const SEAT_X = 0;
const SEAT_Y = 0.08;
const SEAT_Z = 0.14;

const CANOPY_HINGE_Y = 1.21;
const CANOPY_HINGE_Z = 0.12;
const CANOPY_TILT = -0.664;
const CANOPY_SWING = 1.15;

const RACK_HINGE_Y = 1.23;
const RACK_HINGE_Z = -0.56;
/** Rack angle above horizontal at `mortarRackDeploy = 1`, and in 'mortar_call'. */
const RACK_READY = 0.96;
const RACK_FIRE = 1.134;

const REACTOR_Y = 0.56;
const REACTOR_Z = -0.5;
const LOUVERS = 5;

/** Where the shield's middle sits from the wrist joint, in shield space (the mount is off-centre so it can cover the cockpit). */
const SHIELD_OFF_X = -0.22;
const SHIELD_OFF_Y = 0.05;
const SHIELD_OFF_Z = 0.14;

const MORTAR_X = [-0.21, 0, 0.21] as const;
const MORTAR_Y = [0.075, 0.2] as const;
const MORTAR_MUZZLE_Z = 0.44;

// Module-level scratch, so `update()` and the anchor getters allocate nothing.
const _v0 = new THREE.Vector3();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _qA = new THREE.Quaternion();
const _qB = new THREE.Quaternion();
const _qC = new THREE.Quaternion();
const _euler = new THREE.Euler();
const DOWN = new THREE.Vector3(0, -1, 0);
const HALF_PI = Math.PI / 2;

// ---- Geometry helpers ----------------------------------------------------------------------------------------------

function extrude(shape: THREE.Shape, depth: number, bevel: number): THREE.ExtrudeGeometry {
  return new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.004, depth - bevel * 2),
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 1,
  });
}

/** Chamfered armour block: every edge is cut, so nothing reads as a raw box. */
function chamferBox(w: number, h: number, d: number, bevel = 0.02): THREE.BufferGeometry {
  const b = Math.min(bevel, w * 0.3, h * 0.3, d * 0.3);
  const hw = w / 2 - b;
  const hh = h / 2 - b;
  const shape = new THREE.Shape();
  shape.moveTo(-hw, -hh);
  shape.lineTo(hw, -hh);
  shape.lineTo(hw, hh);
  shape.lineTo(-hw, hh);
  shape.closePath();
  const geo = extrude(shape, d, b);
  geo.center();
  return geo;
}

/** Trapezoid plate, `wBot` wide at the bottom and `wTop` at the top, `d` thick along Z. */
function taperedPlate(wBot: number, wTop: number, h: number, d: number, bevel = 0.02): THREE.BufferGeometry {
  const b = Math.min(bevel, Math.min(wBot, wTop) * 0.28, h * 0.28, d * 0.3);
  const shape = new THREE.Shape();
  shape.moveTo(-(wBot / 2 - b), -(h / 2 - b));
  shape.lineTo(wBot / 2 - b, -(h / 2 - b));
  shape.lineTo(wTop / 2 - b, h / 2 - b);
  shape.lineTo(-(wTop / 2 - b), h / 2 - b);
  shape.closePath();
  const geo = extrude(shape, d, b);
  geo.center();
  return geo;
}

function shapeOf(pts: readonly (readonly [number, number])[]): THREE.Shape {
  const shape = new THREE.Shape();
  shape.moveTo(pts[0]![0], pts[0]![1]);
  for (let i = 1; i < pts.length; i++) shape.lineTo(pts[i]![0], pts[i]![1]);
  shape.closePath();
  return shape;
}

/** Any outline in the XY plane, bevelled and centred on z = 0. */
function plate(pts: readonly (readonly [number, number])[], depth: number, bevel = 0.012): THREE.BufferGeometry {
  const geo = extrude(shapeOf(pts), depth, bevel);
  geo.translate(0, 0, -(depth - bevel * 2) / 2);
  return geo;
}

/** A side-view outline given as (z, y) points, extruded `width` across X and centred on x = 0. */
function profileX(pts: readonly (readonly [number, number])[], width: number, bevel = 0.015): THREE.BufferGeometry {
  const geo = extrude(shapeOf(pts), width, bevel);
  geo.translate(0, 0, -(width - bevel * 2) / 2);
  geo.rotateY(-HALF_PI);
  return geo;
}

function box(w: number, h: number, d: number): THREE.BoxGeometry {
  return new THREE.BoxGeometry(w, h, d);
}

function glowMaterial(additive = false): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial(
    additive
      ? { color: 0x000000, toneMapped: false, fog: false, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }
      : { color: 0x000000, toneMapped: false, fog: false },
  );
}

/** The pose every joint is driven from. One instance holds the target, one the smoothed current value. */
interface Pose {
  hipY: number;
  pelvisZ: number;
  pelvisRoll: number;
  lift: number;
  pitch: number;
  roll: number;
  yawAdd: number;
  splay: number;
  meta: number;
  footZL: number;
  footZR: number;
  footYR: number;
  toeR: number;
  hatch: number;
  rack: number;
  louver: number;
  /** Shield wrist target and facing, in torso space. */
  sx: number;
  sy: number;
  sz: number;
  sYaw: number;
  sPitch: number;
  sRoll: number;
  /** Right upper arm swung forward (radians). */
  armR: number;
  /** Gun pitch of the pose itself (positive up) and how far `aimPitch` replaces it. */
  gunPitch: number;
  aimW: number;
  optic: number;
  hot: number;
  cabin: number;
  dash: number;
  strip: number;
  spin: number;
}

const POSE_KEYS: readonly (keyof Pose)[] = [
  'hipY', 'pelvisZ', 'pelvisRoll', 'lift', 'pitch', 'roll', 'yawAdd', 'splay', 'meta', 'footZL', 'footZR', 'footYR', 'toeR',
  'hatch', 'rack', 'louver', 'sx', 'sy', 'sz', 'sYaw', 'sPitch', 'sRoll', 'armR', 'gunPitch', 'aimW',
  'optic', 'hot', 'cabin', 'dash', 'strip', 'spin',
];

/** Standing, shield on guard at the front left, gun cradled, rack up. Every mode starts from this and changes what differs. */
function standPose(p: Pose): void {
  p.hipY = STAND_HIP;
  p.pelvisZ = 0;
  p.pelvisRoll = 0;
  p.lift = 1;
  p.pitch = 0.02;
  p.roll = 0;
  p.yawAdd = 0;
  p.splay = 0.04;
  p.meta = 0.45;
  p.footZL = 0;
  p.footZR = 0;
  p.footYR = 0;
  p.toeR = 0;
  p.hatch = 0;
  p.rack = RACK_READY;
  p.louver = 0.15;
  p.sx = 0.62;
  p.sy = 0.22;
  p.sz = 0.5;
  p.sYaw = 0.3;
  p.sPitch = 0;
  p.sRoll = 0;
  p.armR = 0.1;
  p.gunPitch = -0.1;
  p.aimW = 1;
  p.optic = 1;
  p.hot = 1;
  p.cabin = 0.55;
  p.dash = 1;
  p.strip = 1;
  p.spin = 0;
}

/** Parked: knees folded, shield stood on the floor beside the left leg, gun hanging, canopy up. */
function crouchPose(p: Pose): void {
  standPose(p);
  p.hipY = 0.55;
  p.pelvisZ = -0.16;
  p.lift = 0;
  p.pitch = 0.06;
  p.meta = 1.05;
  p.footZL = 0.14;
  p.footZR = 0.14;
  p.hatch = 1;
  p.rack = 0;
  p.louver = 0.08;
  p.sx = 0.74;
  p.sy = 0.18;
  p.sz = 0.3;
  p.sYaw = 1.15;
  p.armR = 0.04;
  p.gunPitch = -0.6;
  p.aimW = 0;
  p.optic = 0.14;
  p.hot = 0;
  p.cabin = 1;
  p.dash = 0.3;
  p.strip = 0.25;
}

function newPose(): Pose {
  const p = {} as Pose;
  standPose(p);
  return p;
}

function mixPose(out: Pose, a: Pose, b: Pose, t: number, keys: readonly (keyof Pose)[]): void {
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i]!;
    out[k] = lerp(a[k], b[k], t);
  }
}

const SHIELD_KEYS: readonly (keyof Pose)[] = ['sx', 'sy', 'sz', 'sYaw', 'sPitch', 'sRoll'];

interface Leg {
  splay: THREE.Group;
  thigh: THREE.Group;
  shank: THREE.Group;
  meta: THREE.Group;
  foot: THREE.Group;
}

// ---- The suit ------------------------------------------------------------------------------------------------------

export class CommanderSuitModel {
  readonly root = new THREE.Group();
  /** Mount point inside the cockpit seat for CommanderOfficerModel in 'seated' pose: origin on the seat cushion, facing +Z. */
  readonly pilotMount = new THREE.Group();
  readonly highlightMeshes: THREE.Object3D[] = [];

  private readonly hipFrame = new THREE.Group();
  private readonly torso = new THREE.Group();
  private readonly legL: Leg;
  private readonly legR: Leg;

  private readonly canopy = new THREE.Group();
  private readonly crackOverlay = new THREE.Group();
  private readonly scorchOverlay = new THREE.Group();
  private readonly torsoSparks = new THREE.Group();
  private readonly joyL = new THREE.Group();
  private readonly joyR = new THREE.Group();

  private readonly armL = new THREE.Group();
  private readonly forearmL = new THREE.Group();
  private readonly boomOuter = new THREE.Group();
  private readonly boomStub = new THREE.Group();
  private readonly stubSparks = new THREE.Group();
  private readonly shieldPivot = new THREE.Group();
  private readonly shieldBody = new THREE.Group();
  private readonly shieldDamage = new THREE.Group();
  private readonly shieldSparks = new THREE.Group();

  private readonly armR = new THREE.Group();
  private readonly gun = new THREE.Group();
  private readonly barrels = new THREE.Group();
  private readonly flash = new THREE.Group();

  private readonly rack = new THREE.Group();
  private readonly rackPod = new THREE.Group();
  private readonly reactorCore = new THREE.Group();
  private readonly louvers: THREE.Group[] = [];

  private readonly armorMat: THREE.MeshStandardMaterial;
  private readonly glassMat: THREE.MeshStandardMaterial;
  private readonly crackMat: THREE.MeshBasicMaterial;
  private readonly opticMat = glowMaterial();
  private readonly stripMat = glowMaterial();
  private readonly dashMat = glowMaterial();
  private readonly cabinMat = glowMaterial();
  private readonly reactorMat = glowMaterial();
  private readonly mortarMat = glowMaterial();
  private readonly flashMat = glowMaterial(true);
  private readonly mortarGlow: THREE.Mesh;

  // Lights under a toggled group change Three's light count and recompile the whole scene.
  // The boss already requests a pooled flash on each shot. Only the two steady lights follow the suit.
  private readonly cabinLight: number | undefined;
  private readonly reactorLight: number | undefined;

  private readonly geometries: THREE.BufferGeometry[] = [];

  private readonly tgt = newPose();
  private readonly cur = newPose();
  private readonly poseA = newPose();
  private readonly poseB = newPose();
  private started = false;
  private time = 0;
  private shieldState: SuitShieldState = 'intact';
  private damageStage: 0 | 1 | 2 = 0;

  private stridePhase = 0;
  private strideAmp = 0;
  private lastStep = 0;
  private stepIndex = 0;
  private bounce = 0;
  private bounceVel = 0;
  private spinAngle = 0;
  private spinSpeed = 0;
  private heat = 0;

  constructor(private readonly materials: ModelMaterials) {
    // Matte paint for the whole suit: the kit's shared metal is too shiny for olive drab.
    this.armorMat = materials.ctx.render.materials.patch(
      new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, metalness: 0.42, roughness: 0.6 }),
    );
    this.glassMat = materials.ctx.render.materials.patch(
      new THREE.MeshStandardMaterial({
        color: C_GLASS.clone(),
        transparent: true,
        opacity: 0.3,
        roughness: 0.12,
        metalness: 0.25,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
    this.crackMat = new THREE.MeshBasicMaterial({ color: '#dfe6d2', transparent: true, opacity: 0.78, side: THREE.DoubleSide, depthWrite: false });

    const { lights } = materials.ctx.render;
    this.cabinLight = lights.addFixture?.({ position: this.root.position, color: 0xff9a42, intensity: 0, radius: 2.6 });
    this.reactorLight = lights.addFixture?.({ position: this.root.position, color: 0xff7a1c, intensity: 0, radius: 7 });

    this.root.add(this.hipFrame);
    this.buildPelvis();
    this.legL = this.buildLeg(1);
    this.legR = this.buildLeg(-1);
    this.torso.rotation.order = 'YXZ';
    this.hipFrame.add(this.torso);
    this.buildHull();
    this.buildCockpit();
    this.buildCanopy();
    this.buildRack();
    this.mortarGlow = this.buildMortarGlow();
    this.buildReactor();
    this.buildGunArm();
    this.buildShieldArm();
    this.buildDamage();

    this.root.traverse(o => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      this.geometries.push(mesh.geometry);
      const m = mesh.material;
      if (m !== this.glassMat && m !== this.crackMat && m !== this.flashMat) this.highlightMeshes.push(o);
    });

    this.setShieldState('intact');
    this.setDamageStage(0);
    this.update(0, { mode: 'dormant' });
  }

  // ---- Construction ------------------------------------------------------------------------------------------------

  private part(b: ModelBuilder): THREE.Group {
    return this.materials.group(b, this.armorMat);
  }

  /** One mesh of every glow part in `b`, on a material this model animates. */
  private lit(b: ModelBuilder, material: THREE.Material): THREE.Mesh {
    return new THREE.Mesh(b.glowGeometry()!, material);
  }

  private buildPelvis(): void {
    const b = new ModelBuilder()
      .solid(chamferBox(0.58, 0.2, 0.44, 0.05), OLIVE_DARK, { at: [0, -0.04, -0.03] })
      .solid(taperedPlate(0.2, 0.34, 0.28, 0.1, 0.03), OLIVE, { at: [0, -0.09, 0.17], rot: [0.2, 0, 0] })
      .solid(taperedPlate(0.3, 0.46, 0.22, 0.09, 0.03), OLIVE, { at: [0, -0.05, -0.27], rot: [-0.2, 0, 0] })
      .solid(box(0.24, 0.02, 0.012), BRASS, { at: [0, -0.02, 0.232], rot: [0.2, 0, 0] })
      // Turntable ring and the waist column the torso rides up and down on.
      .cyl(0.24, 0.28, 0.07, 14, STEEL, { at: [0, 0.085, 0] })
      .cyl(0.15, 0.15, 0.3, 10, STEEL_DARK, { at: [0, 0.2, 0] })
      .cyl(0.105, 0.105, 0.98, 12, STEEL, { rot: [0, 0, HALF_PI] })
      .solid(chamferBox(0.1, 0.14, 0.3, 0.02), STEEL_DARK, { at: [-0.3, -0.14, -0.02] })
      .solid(chamferBox(0.1, 0.14, 0.3, 0.02), STEEL_DARK, { at: [0.3, -0.14, -0.02] });
    this.hipFrame.add(this.part(b));
    const led = new ModelBuilder().glow(box(0.14, 0.02, 0.012), '#ffffff', 1, { at: [0, -0.1, 0.228], rot: [0.2, 0, 0] });
    this.hipFrame.add(this.lit(led, this.opticMat));
  }

  private buildLeg(sx: number): Leg {
    const leg: Leg = { splay: new THREE.Group(), thigh: new THREE.Group(), shank: new THREE.Group(), meta: new THREE.Group(), foot: new THREE.Group() };
    leg.splay.position.set(sx * HIP_X, 0, 0);
    leg.shank.position.set(0, -THIGH, 0);
    leg.meta.position.set(0, -SHANK, 0);
    leg.foot.position.set(0, -META, 0);
    leg.splay.add(leg.thigh);
    leg.thigh.add(leg.shank);
    leg.shank.add(leg.meta);
    leg.meta.add(leg.foot);
    this.hipFrame.add(leg.splay);

    // Thigh: runs forward and down from the hip to the knee, with a guard over the knee.
    const thigh = new ModelBuilder()
      .cyl(0.135, 0.135, 0.2, 12, STEEL, { rot: [0, 0, HALF_PI] })
      .solid(taperedPlate(0.23, 0.3, 0.5, 0.29, 0.04), OLIVE, { at: [0, -0.27, 0.02] })
      .solid(chamferBox(0.05, 0.4, 0.23, 0.015), OLIVE_DARK, { at: [sx * 0.15, -0.25, 0.02] })
      .solid(box(0.012, 0.34, 0.03), BRASS, { at: [sx * 0.178, -0.25, 0.07] })
      .solid(box(0.012, 0.34, 0.012), BRASS_DARK, { at: [sx * 0.178, -0.25, 0.03] })
      .cyl(0.028, 0.028, 0.46, 8, STEEL_LIGHT, { at: [0, -0.27, -0.165] })
      .cyl(0.046, 0.046, 0.22, 8, STEEL, { at: [0, -0.16, -0.165] })
      .solid(chamferBox(0.1, 0.05, 0.1, 0.012), HAZARD, { at: [0, -0.3, -0.165] })
      .solid(chamferBox(0.1, 0.05, 0.1, 0.012), HAZARD_BLACK, { at: [0, -0.355, -0.165] })
      .solid(taperedPlate(0.25, 0.17, 0.24, 0.07, 0.025), OLIVE, { at: [0, -0.52, 0.15], rot: [-0.35, 0, 0] })
      .solid(chamferBox(0.19, 0.05, 0.05, 0.012), OLIVE_DARK, { at: [0, -0.4, 0.165], rot: [-0.35, 0, 0] })
      .glow(box(0.12, 0.014, 0.01), AMBER, 2.2, { at: [0, -0.55, 0.2], rot: [-0.35, 0, 0] });
    leg.thigh.add(this.part(thigh));

    // Shank: the reverse section, running back and down from the knee to the hock. Its own -Z is the top.
    const shank = new ModelBuilder()
      .cyl(0.105, 0.105, 0.25, 12, STEEL, { rot: [0, 0, HALF_PI] })
      .solid(chamferBox(0.18, 0.5, 0.19, 0.03), STEEL_DARK, { at: [0, -0.26, 0] })
      .solid(taperedPlate(0.19, 0.26, 0.38, 0.08, 0.025), OLIVE, { at: [0, -0.23, -0.115] })
      .solid(box(0.03, 0.3, 0.012), BRASS_DARK, { at: [0, -0.23, -0.158] })
      .cyl(0.022, 0.022, 0.44, 6, STEEL_LIGHT, { at: [-0.05, -0.26, 0.1] })
      .cyl(0.022, 0.022, 0.44, 6, STEEL_LIGHT, { at: [0.05, -0.26, 0.1] })
      .solid(chamferBox(0.17, 0.05, 0.06, 0.012), HAZARD, { at: [0, -0.1, 0.1] })
      .solid(chamferBox(0.17, 0.05, 0.06, 0.012), HAZARD_BLACK, { at: [0, -0.155, 0.1] })
      .solid(chamferBox(0.17, 0.05, 0.06, 0.012), HAZARD, { at: [0, -0.21, 0.1] });
    leg.shank.add(this.part(shank));

    // Lower strut from hock to ankle, shin guard on the front.
    const meta = new ModelBuilder()
      .cyl(0.09, 0.09, 0.22, 10, STEEL, { rot: [0, 0, HALF_PI] })
      .solid(chamferBox(0.16, 0.32, 0.16, 0.025), STEEL_DARK, { at: [0, -0.17, 0] })
      .solid(taperedPlate(0.23, 0.17, 0.28, 0.06, 0.02), OLIVE, { at: [0, -0.16, 0.1] })
      .solid(box(0.1, 0.014, 0.012), BRASS, { at: [0, -0.06, 0.132] });
    leg.meta.add(this.part(meta));

    // Stabiliser foot: sole plate, two splayed toes, a heel spur. The sole is ANKLE_H below the ankle.
    const foot = new ModelBuilder()
      .cyl(0.075, 0.075, 0.24, 10, STEEL, { rot: [0, 0, HALF_PI] })
      .solid(profileX([[-0.25, -0.125], [0.3, -0.125], [0.33, -0.09], [0.2, -0.02], [-0.12, -0.02], [-0.27, -0.07]], 0.3, 0.015), OLIVE_DARK)
      .solid(taperedPlate(0.26, 0.18, 0.05, 0.24, 0.015), OLIVE, { at: [0, -0.02, 0.07], rot: [0.28, 0, 0] })
      .solid(chamferBox(0.125, 0.075, 0.24, 0.02), STEEL, { at: [0.09, -0.095, 0.4], rot: [0, 0.16, 0] })
      .solid(chamferBox(0.125, 0.075, 0.24, 0.02), STEEL, { at: [-0.09, -0.095, 0.4], rot: [0, -0.16, 0] })
      .solid(chamferBox(0.135, 0.022, 0.2, 0.008), RUBBER, { at: [0.09, -0.129, 0.4], rot: [0, 0.16, 0] })
      .solid(chamferBox(0.135, 0.022, 0.2, 0.008), RUBBER, { at: [-0.09, -0.129, 0.4], rot: [0, -0.16, 0] })
      .solid(chamferBox(0.17, 0.075, 0.17, 0.02), STEEL, { at: [0, -0.095, -0.31] })
      .solid(chamferBox(0.18, 0.022, 0.14, 0.008), RUBBER, { at: [0, -0.129, -0.31] })
      .solid(box(0.305, 0.03, 0.05), HAZARD, { at: [0, -0.075, -0.19] })
      .solid(box(0.307, 0.03, 0.02), HAZARD_BLACK, { at: [0, -0.075, -0.19] });
    leg.foot.add(this.part(foot));
    return leg;
  }

  /** The armoured shell of the torso: tub, chin, flanks, bulkhead, roof, sensor cowl, shoulders. */
  private buildHull(): void {
    const cheekL: [number, number][] = [[0, -0.09], [0.37, -0.09], [0.37, 0.5], [0, 0.74]];
    const b = new ModelBuilder()
      .cyl(0.27, 0.24, 0.08, 14, STEEL, { at: [0, -0.12, 0] })
      .solid(chamferBox(0.9, 0.12, 0.84, 0.03), OLIVE_DARK, { at: [0, -0.03, -0.02] })
      // Chin: the footwell under the pilot's knees and the dash sill the canopy closes on.
      .solid(profileX([[0.24, -0.09], [0.26, -0.36], [0.54, -0.38], [0.73, -0.12], [0.75, 0.34], [0.69, 0.5], [0.62, 0.46], [0.62, 0.04], [0.38, 0.04]], 0.56, 0.02), OLIVE)
      .solid(taperedPlate(0.3, 0.4, 0.2, 0.03, 0.01), OLIVE_DARK, { at: [0, 0.14, 0.765], rot: [-0.05, 0, 0] })
      .solid(box(0.4, 0.022, 0.012), BRASS, { at: [0, 0.3, 0.772] })
      .solid(box(0.4, 0.01, 0.012), BRASS_DARK, { at: [0, 0.27, 0.772] })
      .solid(chamferBox(0.34, 0.035, 0.05, 0.01), STEEL_LIGHT, { at: [0, -0.2, 0.68], rot: [-0.9, 0, 0] })
      // Front corner plates between the flanks and the chin.
      .solid(plate(cheekL, 0.07, 0.015), OLIVE, { at: [0.455, 0, 0.4], rot: [0, -2.046, 0] })
      .solid(plate(cheekL, 0.07, 0.015), OLIVE, { at: [-0.455, 0, 0.4], rot: [0, -1.0956, 0] })
      // Flanks, with a bolted outer panel and the command stripes.
      .solid(chamferBox(0.12, 0.76, 0.88, 0.035), OLIVE, { at: [0.45, 0.36, -0.03] })
      .solid(chamferBox(0.12, 0.76, 0.88, 0.035), OLIVE, { at: [-0.45, 0.36, -0.03] })
      .solid(chamferBox(0.03, 0.42, 0.56, 0.012), OLIVE_DARK, { at: [0.515, 0.34, -0.06] })
      .solid(chamferBox(0.03, 0.42, 0.56, 0.012), OLIVE_DARK, { at: [-0.515, 0.34, -0.06] })
      .solid(box(0.012, 0.045, 0.6), BRASS, { at: [0.513, 0.63, -0.06] })
      .solid(box(0.012, 0.045, 0.6), BRASS, { at: [-0.513, 0.63, -0.06] })
      .solid(box(0.012, 0.016, 0.6), BRASS_DARK, { at: [0.513, 0.585, -0.06] })
      .solid(box(0.012, 0.016, 0.6), BRASS_DARK, { at: [-0.513, 0.585, -0.06] })
      // Rear bulkhead, roof, the pillars behind the side windows.
      .solid(chamferBox(0.98, 1.26, 0.14, 0.04), OLIVE_DARK, { at: [0, 0.6, -0.41] })
      .solid(chamferBox(0.98, 0.1, 0.72, 0.03), OLIVE, { at: [0, 1.19, -0.23] })
      .solid(chamferBox(0.09, 0.46, 0.14, 0.02), OLIVE, { at: [0.45, 0.94, -0.31] })
      .solid(chamferBox(0.09, 0.46, 0.14, 0.02), OLIVE, { at: [-0.45, 0.94, -0.31] })
      // Sensor cowl over the canopy hinge.
      .solid(profileX([[-0.1, 1.24], [0.1, 1.24], [0.1, 1.36], [0.02, 1.44], [-0.1, 1.44]], 0.5, 0.015), OLIVE)
      .solid(box(0.5, 0.016, 0.1), BRASS, { at: [0, 1.452, -0.04] })
      .solid(chamferBox(0.1, 0.1, 0.16, 0.02), STEEL, { at: [0.31, 1.3, 0.01] })
      .solid(chamferBox(0.1, 0.1, 0.16, 0.02), STEEL, { at: [-0.31, 1.3, 0.01] })
      .solid(chamferBox(0.08, 0.05, 0.1, 0.012), STEEL_DARK, { at: [0.3, RACK_HINGE_Y + 0.01, RACK_HINGE_Z] })
      .solid(chamferBox(0.08, 0.05, 0.1, 0.012), STEEL_DARK, { at: [-0.3, RACK_HINGE_Y + 0.01, RACK_HINGE_Z] })
      // Reactor surround and the two capacitors beside it.
      .solid(chamferBox(0.64, 0.07, 0.12, 0.02), OLIVE, { at: [0, REACTOR_Y + 0.28, -0.52] })
      .solid(chamferBox(0.64, 0.07, 0.12, 0.02), OLIVE, { at: [0, REACTOR_Y - 0.28, -0.52] })
      .solid(chamferBox(0.07, 0.62, 0.12, 0.02), OLIVE, { at: [0.285, REACTOR_Y, -0.52] })
      .solid(chamferBox(0.07, 0.62, 0.12, 0.02), OLIVE, { at: [-0.285, REACTOR_Y, -0.52] })
      .solid(box(0.5, 0.5, 0.02), '#08090a', { at: [0, REACTOR_Y, -0.482] })
      .cyl(0.065, 0.065, 0.44, 10, STEEL, { at: [0.4, REACTOR_Y, -0.52] })
      .cyl(0.065, 0.065, 0.44, 10, STEEL, { at: [-0.4, REACTOR_Y, -0.52] })
      .cyl(0.072, 0.072, 0.04, 10, BRASS_DARK, { at: [0.4, REACTOR_Y + 0.22, -0.52] })
      .cyl(0.072, 0.072, 0.04, 10, BRASS_DARK, { at: [-0.4, REACTOR_Y + 0.22, -0.52] })
      .cyl(0.072, 0.072, 0.04, 10, BRASS_DARK, { at: [0.4, REACTOR_Y - 0.22, -0.52] })
      .cyl(0.072, 0.072, 0.04, 10, BRASS_DARK, { at: [-0.4, REACTOR_Y - 0.22, -0.52] })
      .solid(box(0.12, 0.035, 0.012), HAZARD, { at: [-0.18, REACTOR_Y - 0.28, -0.583] })
      .solid(box(0.12, 0.035, 0.012), HAZARD_BLACK, { at: [-0.06, REACTOR_Y - 0.28, -0.583] })
      .solid(box(0.12, 0.035, 0.012), HAZARD, { at: [0.06, REACTOR_Y - 0.28, -0.583] })
      .solid(box(0.12, 0.035, 0.012), HAZARD_BLACK, { at: [0.18, REACTOR_Y - 0.28, -0.583] });

    for (const sx of [1, -1]) {
      b.solid(chamferBox(0.26, 0.26, 0.34, 0.04), STEEL_DARK, { at: [sx * 0.6, SHOULDER_Y, SHOULDER_Z] })
        .solid(taperedPlate(0.46, 0.34, 0.24, 0.54, 0.04), OLIVE, { at: [sx * 0.76, 1.22, SHOULDER_Z], rot: [0, 0, sx * -0.2] })
        .solid(chamferBox(0.06, 0.3, 0.48, 0.02), OLIVE_DARK, { at: [sx * 0.945, 1.03, SHOULDER_Z], rot: [0, 0, sx * -0.08] })
        .solid(box(0.02, 0.03, 0.5), BRASS, { at: [sx * 0.962, 1.185, SHOULDER_Z], rot: [0, 0, sx * -0.08] })
        .solid(chamferBox(0.2, 0.04, 0.3, 0.012), OLIVE_DARK, { at: [sx * 0.74, 1.345, SHOULDER_Z], rot: [0, 0, sx * -0.2] });
    }
    this.torso.add(this.part(b));

    // Outside optics and status lights, all on one material so the whole suit wakes up together.
    const optics = new ModelBuilder()
      .glow(box(0.36, 0.036, 0.02), '#ffffff', 1, { at: [0, 1.31, 0.118] })
      .glow(box(0.05, 0.05, 0.02), '#ffffff', 1, { at: [0.31, 1.3, 0.095] })
      .glow(box(0.05, 0.05, 0.02), '#ffffff', 1, { at: [-0.31, 1.3, 0.095] })
      .glow(box(0.2, 0.02, 0.012), '#ffffff', 0.8, { at: [0.76, 1.13, 0.2] })
      .glow(box(0.2, 0.02, 0.012), '#ffffff', 0.8, { at: [-0.76, 1.13, 0.2] })
      .glow(box(0.1, 0.02, 0.012), '#ffffff', 0.8, { at: [0, 0.07, 0.772] });
    this.torso.add(this.lit(optics, this.opticMat));
  }

  /** Everything inside the cockpit: seat, consoles, sticks, dash, lamp, side glass, and the pilot mount. */
  private buildCockpit(): void {
    const b = new ModelBuilder()
      .solid(chamferBox(0.46, 0.07, 0.44, 0.02), LEATHER, { at: [SEAT_X, SEAT_Y - 0.035, SEAT_Z - 0.02] })
      .solid(chamferBox(0.44, 0.74, 0.07, 0.02), LEATHER, { at: [0, 0.46, -0.17], rot: [-0.1, 0, 0] })
      .solid(chamferBox(0.07, 0.6, 0.1, 0.02), LEATHER, { at: [0.22, 0.42, -0.13], rot: [-0.1, 0, 0] })
      .solid(chamferBox(0.07, 0.6, 0.1, 0.02), LEATHER, { at: [-0.22, 0.42, -0.13], rot: [-0.1, 0, 0] })
      .solid(chamferBox(0.22, 0.15, 0.06, 0.02), LEATHER, { at: [0, 0.93, -0.22] })
      .solid(box(0.46, 0.012, 0.012), BRASS, { at: [0, SEAT_Y - 0.004, SEAT_Z + 0.2] })
      .solid(chamferBox(0.09, 0.16, 0.5, 0.02), STEEL_DARK, { at: [0.34, 0.2, 0.14] })
      .solid(chamferBox(0.09, 0.16, 0.5, 0.02), STEEL_DARK, { at: [-0.34, 0.2, 0.14] })
      .solid(taperedPlate(0.76, 0.62, 0.2, 0.08, 0.02), STEEL_DARK, { at: [0, 0.5, 0.6], rot: [0.75, 0, 0] })
      .solid(box(0.5, 0.012, 0.012), BRASS_DARK, { at: [0, 0.572, 0.53] });
    this.torso.add(this.part(b));

    const screens = new ModelBuilder()
      .glow(box(0.2, 0.09, 0.006), '#ffb060', 1, { at: [0, 0.01, -0.044] })
      .glow(box(0.13, 0.07, 0.006), '#9be070', 0.8, { at: [0.2, 0, -0.044] })
      .glow(box(0.13, 0.07, 0.006), '#9be070', 0.8, { at: [-0.2, 0, -0.044] })
      .glow(box(0.03, 0.016, 0.006), '#ff4030', 1, { at: [0.08, -0.07, -0.044] })
      .glow(box(0.03, 0.016, 0.006), '#ffd060', 1, { at: [0, -0.07, -0.044] })
      .glow(box(0.03, 0.016, 0.006), '#ffd060', 1, { at: [-0.08, -0.07, -0.044] });
    this.dashMat.vertexColors = true;
    const dash = this.lit(screens, this.dashMat);
    dash.position.set(0, 0.5, 0.6);
    dash.rotation.x = 0.75;
    this.torso.add(dash);

    for (const [sx, joy] of [[1, this.joyL], [-1, this.joyR]] as const) {
      joy.position.set(sx * 0.34, 0.285, 0.34);
      joy.add(this.part(new ModelBuilder()
        .cyl(0.03, 0.042, 0.035, 8, STEEL, { at: [0, 0.015, 0] })
        .cyl(0.013, 0.013, 0.15, 6, STEEL_LIGHT, { at: [0, 0.1, 0] })
        .solid(chamferBox(0.04, 0.085, 0.045, 0.012), RUBBER, { at: [0, 0.2, 0], rot: [0.15, 0, 0] })
        .solid(box(0.012, 0.03, 0.012), BRASS, { at: [0, 0.2, 0.03] })
        .glow(box(0.016, 0.01, 0.016), '#ff3824', 2.4, { at: [0, 0.248, -0.004] })));
      this.torso.add(joy);
    }

    const lamp = new ModelBuilder().glow(box(0.3, 0.014, 0.07), '#ffffff', 1, { at: [0, 1.133, -0.06] });
    this.torso.add(this.lit(lamp, this.cabinMat));

    // Fixed quarter windows, so the Commander shows from the sides as well.
    const side = new THREE.ShapeGeometry(shapeOf([[-0.24, 0.74], [0.47, 0.74], [0.12, 1.14], [-0.24, 1.14]]));
    side.rotateY(-HALF_PI);
    for (const sx of [1, -1]) {
      const pane = new THREE.Mesh(side, this.glassMat);
      pane.position.x = sx * 0.455;
      pane.renderOrder = 2;
      this.torso.add(pane);
    }

    this.pilotMount.position.set(SEAT_X, SEAT_Y, SEAT_Z);
    this.torso.add(this.pilotMount);
  }

  /** The hinged canopy: armoured frame, ribs, the big ballistic pane, and the cracks shown at damage stage 2. */
  private buildCanopy(): void {
    this.canopy.position.set(0, CANOPY_HINGE_Y, CANOPY_HINGE_Z);
    // Canopy space: -Y runs down the slope from the hinge, +Z faces out.
    const b = new ModelBuilder()
      .solid(taperedPlate(0.88, 0.8, 0.15, 0.07, 0.02), OLIVE, { at: [0, -0.07, 0.012] })
      .solid(box(0.6, 0.012, 0.01), BRASS, { at: [0, -0.125, 0.05] })
      .cyl(0.03, 0.03, 0.2, 8, STEEL, { at: [0.25, 0, 0], rot: [0, 0, HALF_PI] })
      .cyl(0.03, 0.03, 0.2, 8, STEEL, { at: [-0.25, 0, 0], rot: [0, 0, HALF_PI] })
      .solid(chamferBox(0.94, 0.09, 0.075, 0.02), OLIVE, { at: [0, -0.835, 0.012] })
      .solid(chamferBox(0.07, 0.74, 0.07, 0.02), OLIVE_DARK, { at: [0.425, -0.47, 0.012], rot: [0, 0, 0.028] })
      .solid(chamferBox(0.07, 0.74, 0.07, 0.02), OLIVE_DARK, { at: [-0.425, -0.47, 0.012], rot: [0, 0, -0.028] })
      .solid(chamferBox(0.028, 0.66, 0.036, 0.008), STEEL, { at: [0.21, -0.47, 0.012] })
      .solid(chamferBox(0.028, 0.66, 0.036, 0.008), STEEL, { at: [-0.21, -0.47, 0.012] })
      .solid(chamferBox(0.8, 0.028, 0.036, 0.008), STEEL, { at: [0, -0.63, 0.012] })
      .solid(chamferBox(0.09, 0.04, 0.03, 0.008), STEEL_LIGHT, { at: [0.3, -0.84, 0.058] })
      .solid(chamferBox(0.09, 0.04, 0.03, 0.008), STEEL_LIGHT, { at: [-0.3, -0.84, 0.058] });
    this.canopy.add(this.part(b));
    const lock = new ModelBuilder().glow(box(0.06, 0.014, 0.01), '#ffffff', 0.9, { at: [0, -0.835, 0.052] });
    this.canopy.add(this.lit(lock, this.opticMat));

    const pane = new THREE.Mesh(new THREE.ShapeGeometry(shapeOf([[-0.4, -0.8], [0.4, -0.8], [0.385, -0.14], [-0.385, -0.14]])), this.glassMat);
    pane.renderOrder = 2;
    this.canopy.add(pane);

    // A struck-glass fracture: rays out of one impact point with two broken rings round it.
    const lines: THREE.BufferGeometry[] = [];
    const strut = (x0: number, y0: number, x1: number, y1: number, w: number): void => {
      const g = new THREE.PlaneGeometry(Math.hypot(x1 - x0, y1 - y0), w).toNonIndexed();
      g.rotateZ(Math.atan2(y1 - y0, x1 - x0));
      g.translate((x0 + x1) / 2, (y0 + y1) / 2, 0);
      lines.push(g);
    };
    const cx = 0.13;
    const cy = -0.4;
    for (let i = 0; i < 9; i++) {
      const a = i * 0.698 + Math.sin(i * 7.3) * 0.2;
      const r1 = 0.1 + (Math.sin(i * 3.1) * 0.5 + 0.5) * 0.08;
      const r2 = r1 + 0.1 + (Math.sin(i * 5.7) * 0.5 + 0.5) * 0.16;
      const kink = a + Math.sin(i * 2.3) * 0.25;
      const mx = cx + Math.cos(a) * r1;
      const my = cy + Math.sin(a) * r1;
      strut(cx, cy, mx, my, 0.007);
      strut(mx, my, clamp(mx + Math.cos(kink) * (r2 - r1), -0.37, 0.38), clamp(my + Math.sin(kink) * (r2 - r1), -0.78, -0.16), 0.005);
      if (i % 2 === 0) {
        const a2 = a + 0.698;
        strut(cx + Math.cos(a) * 0.075, cy + Math.sin(a) * 0.075, cx + Math.cos(a2) * 0.085, cy + Math.sin(a2) * 0.085, 0.004);
      } else {
        const a2 = a + 0.62;
        strut(mx, my, cx + Math.cos(a2) * r1 * 1.05, cy + Math.sin(a2) * r1 * 1.05, 0.004);
      }
    }
    const cracks = new ModelBuilder();
    for (const g of lines) cracks.glow(g, '#ffffff', 1);
    const crackMesh = this.lit(cracks, this.crackMat);
    crackMesh.position.z = 0.004;
    crackMesh.renderOrder = 3;
    this.crackOverlay.add(crackMesh);
    this.canopy.add(this.crackOverlay);
    this.torso.add(this.canopy);
  }

  /** Six mortar tubes (3 x 2) in an armoured pod, hinged at its back edge on the roof. Pod space: +Z along the tubes. */
  private buildRack(): void {
    this.rack.position.set(0, RACK_HINGE_Y, RACK_HINGE_Z);
    const b = new ModelBuilder()
      .cyl(0.034, 0.034, 0.76, 8, STEEL, { rot: [0, 0, HALF_PI] })
      .solid(chamferBox(0.72, 0.29, 0.3, 0.035), OLIVE, { at: [0, 0.145, 0.17] })
      .solid(chamferBox(0.64, 0.03, 0.24, 0.01), OLIVE_DARK, { at: [0, 0.3, 0.17] })
      .solid(chamferBox(0.03, 0.2, 0.36, 0.01), OLIVE_DARK, { at: [0.37, 0.14, 0.2] })
      .solid(chamferBox(0.03, 0.2, 0.36, 0.01), OLIVE_DARK, { at: [-0.37, 0.14, 0.2] })
      .solid(box(0.012, 0.04, 0.3), BRASS, { at: [0.388, 0.2, 0.2] })
      .solid(box(0.012, 0.04, 0.3), BRASS, { at: [-0.388, 0.2, 0.2] })
      .solid(box(0.014, 0.05, 0.07), HAZARD, { at: [0.388, 0.1, 0.1] })
      .solid(box(0.014, 0.05, 0.07), HAZARD_BLACK, { at: [0.388, 0.1, 0.17] })
      .solid(box(0.014, 0.05, 0.07), HAZARD, { at: [0.388, 0.1, 0.24] })
      .solid(box(0.014, 0.05, 0.07), HAZARD, { at: [-0.388, 0.1, 0.1] })
      .solid(box(0.014, 0.05, 0.07), HAZARD_BLACK, { at: [-0.388, 0.1, 0.17] })
      .solid(box(0.014, 0.05, 0.07), HAZARD, { at: [-0.388, 0.1, 0.24] })
      .solid(chamferBox(0.6, 0.2, 0.03, 0.01), STEEL_DARK, { at: [0, 0.14, 0.012] });
    for (const y of MORTAR_Y) {
      for (const x of MORTAR_X) {
        b.cyl(0.078, 0.078, 0.4, 10, STEEL_DARK, { at: [x, y, 0.22], rot: [HALF_PI, 0, 0] })
          .cyl(0.087, 0.087, 0.03, 10, BRASS_DARK, { at: [x, y, 0.405], rot: [HALF_PI, 0, 0] })
          .cyl(0.06, 0.06, 0.012, 10, '#050607', { at: [x, y, 0.418], rot: [HALF_PI, 0, 0] });
      }
    }
    this.rackPod.add(this.part(b));
    this.rack.add(this.rackPod);
    this.torso.add(this.rack);
  }

  private buildMortarGlow(): THREE.Mesh {
    const b = new ModelBuilder();
    for (const y of MORTAR_Y) {
      for (const x of MORTAR_X) b.glow(new THREE.CylinderGeometry(0.056, 0.056, 0.012, 10), '#ffffff', 1, { at: [x, y, 0.426], rot: [HALF_PI, 0, 0] });
    }
    const mesh = this.lit(b, this.mortarMat);
    this.rackPod.add(mesh);
    return mesh;
  }

  /** The glowing core behind the back plate and the five louvres over it. */
  private buildReactor(): void {
    this.reactorCore.position.set(0, REACTOR_Y, REACTOR_Z);
    const core = new ModelBuilder()
      .glow(new THREE.CylinderGeometry(0.15, 0.15, 0.05, 12), '#ffffff', 1, { rot: [HALF_PI, 0, 0] })
      .glow(new THREE.TorusGeometry(0.2, 0.018, 6, 14), '#ffffff', 0.8)
      .glow(box(0.46, 0.018, 0.02), '#ffffff', 0.7, { at: [0, 0.13, 0] })
      .glow(box(0.46, 0.018, 0.02), '#ffffff', 0.7, { at: [0, -0.13, 0] })
      .glow(box(0.018, 0.46, 0.02), '#ffffff', 0.5, { at: [0.2, 0, 0.004] })
      .glow(box(0.018, 0.46, 0.02), '#ffffff', 0.5, { at: [-0.2, 0, 0.004] });
    this.reactorCore.add(this.lit(core, this.reactorMat));
    this.torso.add(this.reactorCore);

    for (let i = 0; i < LOUVERS; i++) {
      const slat = new THREE.Group();
      slat.position.set(0, REACTOR_Y + (i - (LOUVERS - 1) / 2) * 0.094, REACTOR_Z - 0.065);
      slat.add(this.part(new ModelBuilder()
        .solid(chamferBox(0.49, 0.1, 0.022, 0.007), OLIVE_DARK)
        .solid(box(0.4, 0.014, 0.008), STEEL, { at: [0, -0.03, -0.013] })));
      this.louvers.push(slat);
      this.torso.add(slat);
    }
  }

  /** Right arm (-X): upper arm on the shoulder, then the rotary gun slung under the elbow on its own pitch joint. */
  private buildGunArm(): void {
    this.armR.position.set(-SHOULDER_X, SHOULDER_Y, SHOULDER_Z);
    const upper = new ModelBuilder()
      .cyl(0.14, 0.14, 0.22, 12, STEEL, { rot: [0, 0, HALF_PI] })
      .solid(taperedPlate(0.2, 0.26, 0.48, 0.24, 0.04), OLIVE, { at: [0, -0.29, 0] })
      .solid(chamferBox(0.05, 0.36, 0.2, 0.015), OLIVE_DARK, { at: [-0.14, -0.28, 0] })
      .solid(box(0.012, 0.3, 0.03), BRASS, { at: [-0.168, -0.28, 0.05] })
      .cyl(0.028, 0.028, 0.42, 8, STEEL_LIGHT, { at: [0, -0.28, -0.14] })
      .solid(chamferBox(0.09, 0.06, 0.08, 0.012), HAZARD, { at: [0, -0.16, -0.14] })
      .solid(chamferBox(0.09, 0.06, 0.08, 0.012), HAZARD_BLACK, { at: [0, -0.225, -0.14] })
      .solid(chamferBox(0.09, 0.06, 0.08, 0.012), HAZARD, { at: [0, -0.29, -0.14] })
      .cyl(0.11, 0.11, 0.3, 12, STEEL, { at: [0, -GUN_DROP, 0], rot: [0, 0, HALF_PI] });
    this.armR.add(this.part(upper));

    this.gun.position.set(0, -GUN_DROP, 0);
    const AXIS_Y = -0.21;
    const g = new ModelBuilder()
      .solid(chamferBox(0.3, 0.16, 0.26, 0.03), STEEL_DARK, { at: [0, -0.07, 0.02] })
      .solid(chamferBox(0.32, 0.3, 0.5, 0.04), OLIVE_DARK, { at: [0, AXIS_Y, 0.14] })
      .solid(chamferBox(0.03, 0.2, 0.36, 0.01), OLIVE, { at: [0.165, AXIS_Y, 0.14] })
      .cyl(0.12, 0.12, 0.16, 12, STEEL, { at: [0, AXIS_Y, -0.18], rot: [HALF_PI, 0, 0] })
      .cyl(0.09, 0.09, 0.04, 12, BRASS_DARK, { at: [0, AXIS_Y, -0.27], rot: [HALF_PI, 0, 0] })
      // Ammunition box on the outer top corner with the feed chute over the receiver.
      .solid(chamferBox(0.22, 0.24, 0.36, 0.03), OLIVE, { at: [-0.21, -0.03, 0.12] })
      .solid(box(0.224, 0.03, 0.2), BRASS_DARK, { at: [-0.21, 0.03, 0.12] })
      .solid(chamferBox(0.2, 0.04, 0.16, 0.012), STEEL_LIGHT, { at: [-0.08, -0.04, 0.2], rot: [0, 0, 0.12] })
      .solid(box(0.03, 0.03, 0.14), BRASS, { at: [-0.13, -0.022, 0.2], rot: [0, 0, 0.12] })
      .solid(box(0.03, 0.03, 0.14), BRASS, { at: [-0.07, -0.015, 0.2], rot: [0, 0, 0.12] })
      .solid(box(0.03, 0.03, 0.14), BRASS, { at: [-0.01, -0.008, 0.2], rot: [0, 0, 0.12] })
      // Top rail out to the front clamp.
      .solid(chamferBox(0.07, 0.05, 0.56, 0.012), STEEL_DARK, { at: [0, -0.035, 0.66] })
      .solid(chamferBox(0.09, 0.14, 0.04, 0.012), STEEL_DARK, { at: [0, -0.1, 0.92] })
      .glow(box(0.01, 0.02, 0.3), AMBER, 2.2, { at: [0.182, AXIS_Y, 0.14] });
    // Heat shroud: hoops and slats with gaps between, so the barrels show through as they turn.
    for (const z of [0.44, 0.62, 0.8]) g.solid(new THREE.TorusGeometry(0.158, 0.017, 6, 14), STEEL, { at: [0, AXIS_Y, z] });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.39;
      g.solid(box(0.05, 0.012, 0.36), i % 2 ? OLIVE_DARK : STEEL_DARK, { at: [Math.cos(a) * 0.158, AXIS_Y + Math.sin(a) * 0.158, 0.62], rot: [0, 0, a - HALF_PI] });
    }
    this.gun.add(this.part(g));

    this.barrels.position.set(0, AXIS_Y, 0.4);
    const r = new ModelBuilder().cyl(0.03, 0.03, 0.86, 8, STEEL_DARK, { at: [0, 0, 0.43], rot: [HALF_PI, 0, 0] });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const x = Math.cos(a) * 0.092;
      const y = Math.sin(a) * 0.092;
      r.cyl(0.026, 0.026, 0.88, 8, STEEL, { at: [x, y, 0.46], rot: [HALF_PI, 0, 0] })
        .cyl(0.033, 0.033, 0.045, 8, BRASS_DARK, { at: [x, y, 0.89], rot: [HALF_PI, 0, 0] });
    }
    for (const z of [0.1, 0.5, 0.82]) r.cyl(0.128, 0.128, 0.035, 12, STEEL_DARK, { at: [0, 0, z], rot: [HALF_PI, 0, 0] });
    this.barrels.add(this.part(r));
    this.gun.add(this.barrels);

    // Flash: a hot core at the muzzle ring and a spiked cone ahead of it.
    this.flash.position.set(0, AXIS_Y, 1.32);
    const f = new ModelBuilder()
      .glow(new THREE.SphereGeometry(0.085, 8, 6), '#fff2c8', 6, { at: [0, 0, -0.02] })
      .glow(new THREE.ConeGeometry(0.1, 0.46, 8), '#ffb040', 4.5, { at: [0, 0, 0.2], rot: [HALF_PI, 0, 0] })
      .glow(new THREE.ConeGeometry(0.05, 0.62, 6), '#fff0b0', 6, { at: [0, 0, 0.28], rot: [HALF_PI, 0, 0] });
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + 0.6;
      f.glow(new THREE.ConeGeometry(0.035, 0.26, 4), '#ff8a28', 4, { at: [Math.cos(a) * 0.13, Math.sin(a) * 0.13, 0.02], rot: [0, 0, a - HALF_PI] });
    }
    this.flashMat.vertexColors = true;
    this.flashMat.color.setScalar(1);
    this.flash.add(this.lit(f, this.flashMat));
    this.flash.visible = false;
    this.gun.add(this.flash);

    this.armR.add(this.gun);
    this.torso.add(this.armR);
  }

  /** Left arm (+X): upper arm, hydraulic boom, and the breach shield on a wrist joint. Both arm sections run down their own -Y. */
  private buildShieldArm(): void {
    this.armL.position.set(SHOULDER_X, SHOULDER_Y, SHOULDER_Z);
    const upper = new ModelBuilder()
      .cyl(0.14, 0.14, 0.22, 12, STEEL, { rot: [0, 0, HALF_PI] })
      .solid(taperedPlate(0.2, 0.26, 0.46, 0.24, 0.04), OLIVE, { at: [0, -0.27, 0] })
      .solid(chamferBox(0.05, 0.34, 0.2, 0.015), OLIVE_DARK, { at: [0.14, -0.26, 0] })
      .solid(box(0.012, 0.28, 0.03), BRASS, { at: [0.168, -0.26, 0.05] })
      .cyl(0.028, 0.028, 0.4, 8, STEEL_LIGHT, { at: [0, -0.27, -0.14] })
      .cyl(0.12, 0.12, 0.3, 12, STEEL, { at: [0, -UPPER_ARM, 0], rot: [0, 0, HALF_PI] });
    this.armL.add(this.part(upper));

    this.forearmL.position.set(0, -UPPER_ARM, 0);
    const inner = new ModelBuilder()
      .solid(chamferBox(0.17, 0.3, 0.18, 0.03), STEEL_DARK, { at: [0, -0.17, 0] })
      .solid(chamferBox(0.19, 0.05, 0.2, 0.012), HAZARD, { at: [0, -0.07, 0], rot: [0, 0, 0.3] })
      .solid(chamferBox(0.19, 0.05, 0.2, 0.012), HAZARD_BLACK, { at: [0, -0.135, 0], rot: [0, 0, 0.3] })
      .solid(chamferBox(0.19, 0.05, 0.2, 0.012), HAZARD, { at: [0, -0.2, 0], rot: [0, 0, 0.3] })
      .solid(chamferBox(0.19, 0.05, 0.2, 0.012), HAZARD_BLACK, { at: [0, -0.265, 0], rot: [0, 0, 0.3] });
    this.forearmL.add(this.part(inner));

    const outer = new ModelBuilder()
      .cyl(0.048, 0.048, 0.36, 10, STEEL_LIGHT, { at: [0, -0.45, 0] })
      .cyl(0.02, 0.02, 0.5, 6, STEEL_LIGHT, { at: [0.1, -0.35, 0.06] })
      .cyl(0.02, 0.02, 0.5, 6, STEEL_LIGHT, { at: [-0.1, -0.35, 0.06] })
      .solid(chamferBox(0.22, 0.12, 0.2, 0.03), STEEL, { at: [0, -FOREARM + 0.02, 0] });
    this.boomOuter.add(this.part(outer));
    this.forearmL.add(this.boomOuter);

    // What is left when the shield is torn off: a snapped rod, bent struts, hanging hoses, a hot spot.
    const stub = new ModelBuilder()
      .cyl(0.03, 0.048, 0.12, 6, STEEL_LIGHT, { at: [0.015, -0.36, 0], rot: [0, 0, 0.28] })
      .cyl(0.02, 0.02, 0.22, 6, STEEL_LIGHT, { at: [0.13, -0.4, 0.07], rot: [0.5, 0, 0.9] })
      .cyl(0.02, 0.02, 0.16, 6, STEEL_LIGHT, { at: [-0.1, -0.36, 0.09], rot: [-0.7, 0, -0.4] })
      .solid(chamferBox(0.17, 0.09, 0.05, 0.012), CHARRED, { at: [-0.03, -0.35, -0.06], rot: [0.5, 0.3, -0.5] })
      .solid(chamferBox(0.1, 0.12, 0.04, 0.01), CHARRED, { at: [0.07, -0.37, 0.04], rot: [-0.3, 0.8, 0.4] })
      .cyl(0.012, 0.012, 0.2, 5, RUBBER, { at: [-0.06, -0.43, 0.03], rot: [0.2, 0, -0.25] })
      .cyl(0.012, 0.012, 0.15, 5, RUBBER, { at: [0.05, -0.42, -0.04], rot: [-0.3, 0, 0.2] });
    this.boomStub.add(this.part(stub));
    this.stubSparks.add(this.materials.group(new ModelBuilder()
      .glow(new THREE.OctahedronGeometry(0.035, 0), '#ffd27a', 5, { at: [0.02, -0.43, 0] })
      .glow(new THREE.OctahedronGeometry(0.02, 0), '#ff7818', 4, { at: [-0.07, -0.53, 0.03] })
      .glow(box(0.01, 0.07, 0.01), '#ffe6a0', 5, { at: [0.06, -0.47, 0.03], rot: [0.3, 0, 0.7] })));
    this.boomStub.add(this.stubSparks);
    this.forearmL.add(this.boomStub);

    this.shieldPivot.position.set(0, -FOREARM, 0);
    this.shieldBody.position.set(SHIELD_OFF_X, SHIELD_OFF_Y, SHIELD_OFF_Z);
    // Shield space: +Z is the struck face. 1.55 m tall, 0.96 m wide, 0.16 m through.
    const outline: [number, number][] = [[-0.36, -0.59], [0.36, -0.59], [0.465, -0.46], [0.465, 0.44], [0.37, 0.76], [-0.37, 0.76], [-0.465, 0.44], [-0.465, -0.46]];
    const s = new ModelBuilder()
      .solid(plate(outline, 0.08, 0.018), OLIVE_DARK)
      // Sloped blocks over the top and bottom edges.
      .solid(profileX([[0.04, 0.6], [0.1, 0.62], [0.1, 0.69], [0.04, 0.755]], 0.7, 0.01), OLIVE)
      .solid(profileX([[0.04, -0.35], [0.1, -0.39], [0.1, -0.52], [0.04, -0.585]], 0.72, 0.01), OLIVE)
      // Upper plate split round the recessed vision bar.
      .solid(chamferBox(0.84, 0.15, 0.035, 0.012), OLIVE, { at: [0, 0.37, 0.056] })
      .solid(chamferBox(0.13, 0.11, 0.035, 0.012), OLIVE, { at: [0.36, 0.5, 0.056] })
      .solid(chamferBox(0.13, 0.11, 0.035, 0.012), OLIVE, { at: [-0.36, 0.5, 0.056] })
      .solid(box(0.6, 0.085, 0.012), '#07090a', { at: [0, 0.5, 0.044] })
      .solid(box(0.6, 0.012, 0.03), STEEL, { at: [0, 0.548, 0.055] })
      .solid(box(0.6, 0.012, 0.03), STEEL, { at: [0, 0.452, 0.055] })
      .glow(box(0.5, 0.012, 0.008), AMBER, 1.5, { at: [0, 0.5, 0.05] })
      // Command stripe and the two officer's bars.
      .solid(box(0.86, 0.036, 0.012), BRASS, { at: [0, 0.262, 0.046] })
      .solid(box(0.86, 0.012, 0.012), BRASS_DARK, { at: [0, 0.228, 0.046] })
      .solid(box(0.03, 0.13, 0.012), BRASS, { at: [-0.38, -0.3, 0.046] })
      .solid(box(0.03, 0.13, 0.012), BRASS, { at: [-0.33, -0.3, 0.046] })
      // Back: ribs, the mount bracket and a grab bar.
      .solid(chamferBox(0.8, 0.05, 0.04, 0.012), STEEL, { at: [0, 0.3, -0.055] })
      .solid(chamferBox(0.8, 0.05, 0.04, 0.012), STEEL, { at: [0, -0.3, -0.055] })
      .solid(chamferBox(0.24, 0.28, 0.12, 0.025), STEEL_DARK, { at: [-SHIELD_OFF_X, -SHIELD_OFF_Y, -0.08] })
      .cyl(0.018, 0.018, 0.5, 6, STEEL_LIGHT, { at: [-0.2, 0, -0.085] })
      .cyl(0.02, 0.02, 0.84, 6, STEEL, { at: [0, -0.59, 0.01], rot: [0, 0, HALF_PI] });
    // Reactive blocks.
    for (const y of [0.105, -0.115]) {
      for (const x of [-0.275, 0, 0.275]) s.solid(chamferBox(0.25, 0.195, 0.045, 0.014), OLIVE, { at: [x, y, 0.06] });
    }
    // Blast skirt: three flared flaps hung from the bottom hinge.
    for (const x of [-0.25, 0, 0.25]) {
      s.solid(taperedPlate(0.23, 0.24, 0.2, 0.045, 0.014), STEEL_DARK, { at: [x, -0.685, 0.022], rot: [0.14, 0, 0] })
        .solid(box(0.14, 0.02, 0.012), HAZARD, { at: [x, -0.74, 0.056], rot: [0.14, 0, 0] });
    }
    this.shieldBody.add(this.part(s));

    const strips = new ModelBuilder();
    for (const y of [0.24, -0.06, -0.36]) strips.glow(box(0.03, 0.26, 0.016), '#ffffff', 1, { at: [0.44, y, 0.047] });
    this.shieldBody.add(this.lit(strips, this.stripMat));

    // Damage shown from 'cracked': scorches, a split across the face, embers along it.
    const crack: [number, number][] = [[0.3, 0.64], [0.2, 0.4], [0.27, 0.2], [0.06, 0.02], [0.12, -0.2], [-0.12, -0.36], [-0.2, -0.56]];
    const d = new ModelBuilder()
      .solid(plate([[-0.16, -0.1], [0.06, -0.15], [0.19, -0.02], [0.1, 0.13], [-0.1, 0.12]], 0.012, 0.003), CHARRED, { at: [0.14, 0.06, 0.088] })
      .solid(plate([[-0.12, -0.08], [0.1, -0.1], [0.14, 0.04], [0, 0.1], [-0.13, 0.05]], 0.012, 0.003), CHARRED, { at: [-0.2, -0.3, 0.088], rot: [0, 0, 0.5] })
      .solid(plate([[-0.1, -0.07], [0.08, -0.06], [0.11, 0.05], [-0.04, 0.08]], 0.012, 0.003), CHARRED, { at: [0.24, 0.5, 0.079] });
    for (let i = 0; i < crack.length - 1; i++) {
      const [x0, y0] = crack[i]!;
      const [x1, y1] = crack[i + 1]!;
      d.solid(box(Math.hypot(x1 - x0, y1 - y0) + 0.01, 0.016, 0.014), '#050505', { at: [(x0 + x1) / 2, (y0 + y1) / 2, 0.09], rot: [0, 0, Math.atan2(y1 - y0, x1 - x0)] });
      if (i % 2 === 0) d.glow(box(0.05, 0.007, 0.01), '#ff5a1c', 2.6, { at: [(x0 + x1) / 2, (y0 + y1) / 2, 0.099], rot: [0, 0, Math.atan2(y1 - y0, x1 - x0)] });
    }
    this.shieldDamage.add(this.part(d));
    this.shieldSparks.add(this.materials.group(new ModelBuilder()
      .glow(new THREE.OctahedronGeometry(0.03, 0), '#ffd27a', 5, { at: [0.07, 0.02, 0.11] })
      .glow(new THREE.OctahedronGeometry(0.02, 0), '#ff7818', 4, { at: [-0.12, -0.36, 0.11] })
      .glow(box(0.008, 0.07, 0.008), '#ffe6a0', 5, { at: [0.1, -0.03, 0.115], rot: [0, 0, 0.8] })));
    this.shieldDamage.add(this.shieldSparks);
    this.shieldBody.add(this.shieldDamage);

    this.shieldPivot.add(this.shieldBody);
    this.forearmL.add(this.shieldPivot);
    this.armL.add(this.forearmL);
    this.torso.add(this.armL);
  }

  /** Scorch plates and a spitting cable on the hull, shown from damage stage 1. */
  private buildDamage(): void {
    const b = new ModelBuilder()
      .solid(plate([[-0.12, -0.09], [0.1, -0.12], [0.15, 0.03], [0.02, 0.12], [-0.13, 0.06]], 0.012, 0.003), CHARRED, { at: [0.518, 0.42, 0.08], rot: [0, HALF_PI, 0] })
      .solid(plate([[-0.1, -0.08], [0.09, -0.07], [0.12, 0.05], [-0.02, 0.1]], 0.012, 0.003), CHARRED, { at: [-0.14, 0.02, 0.775], rot: [-0.05, 0, 0.4] })
      .solid(plate([[-0.1, -0.06], [0.1, -0.08], [0.13, 0.04], [0, 0.09], [-0.12, 0.04]], 0.012, 0.003), CHARRED, { at: [-0.72, 1.34, 0.02], rot: [-HALF_PI, 0, 0.2] })
      .cyl(0.012, 0.012, 0.16, 5, RUBBER, { at: [-0.5, 0.84, 0.2], rot: [0.5, 0, 0.5] });
    this.scorchOverlay.add(this.part(b));
    this.torsoSparks.add(this.materials.group(new ModelBuilder()
      .glow(new THREE.OctahedronGeometry(0.028, 0), '#ffd27a', 5, { at: [-0.53, 0.78, 0.24] })
      .glow(box(0.008, 0.06, 0.008), '#ffe6a0', 5, { at: [-0.55, 0.74, 0.27], rot: [0.4, 0, 0.6] })));
    this.scorchOverlay.add(this.torsoSparks);
    this.torso.add(this.scorchOverlay);
  }

  // ---- State -------------------------------------------------------------------------------------------------------

  setShieldState(state: SuitShieldState): void {
    this.shieldState = state;
    const sheared = state === 'sheared';
    this.shieldBody.visible = !sheared;
    this.boomOuter.visible = !sheared;
    this.boomStub.visible = sheared;
    this.shieldDamage.visible = state === 'cracked';
  }

  /** 0 clean; 1 scorched hull and stuttering optics; 2 adds a cracked, darkened canopy (the Commander still shows through). */
  setDamageStage(stage: 0 | 1 | 2): void {
    this.damageStage = stage;
    this.scorchOverlay.visible = stage >= 1;
    this.crackOverlay.visible = stage >= 2;
    this.glassMat.color.copy(stage >= 2 ? C_GLASS_CRACKED : C_GLASS);
    this.glassMat.opacity = stage >= 2 ? 0.42 : 0.3;
  }

  /** Counts footsteps: goes up by one each time a foot lands, for the controller's footstep sounds. */
  getStepIndex(): number {
    return this.stepIndex;
  }

  // ---- Animation ---------------------------------------------------------------------------------------------------

  /** Updates all procedural joints, canopy hatch, minigun spin, shield guard/bash/stagger, mortar rack, reactor vents, and lights. Zero per-frame allocations. */
  update(dt: number, state: CommanderSuitAnimState): void {
    const step = clamp(dt, 0, 1 / 20);
    this.time += step;
    const t = this.time;
    const mode = state.mode;
    const p = clamp(state.progress ?? (mode === 'dead' ? 1 : 0));
    const tg = this.tgt;
    let rate = 9;
    let mobile = false;

    standPose(tg);
    switch (mode) {
      case 'dormant':
        crouchPose(tg);
        rate = 6;
        break;
      case 'boarding': {
        crouchPose(tg);
        const shut = smoothstep(0.05, 0.85, p);
        tg.hatch = 1 - shut;
        tg.dash = lerp(0.3, 1, smoothstep(0.3, 1, p));
        tg.cabin = lerp(1, 0.7, shut);
        tg.optic = lerp(0.14, 0.3, smoothstep(0.8, 1, p));
        rate = 14;
        break;
      }
      case 'powerup': {
        crouchPose(this.poseA);
        standPose(this.poseB);
        const rise = smoothstep(0.08, 0.72, p);
        tg.hipY = lerp(0.55, STAND_HIP, rise) + Math.sin(Math.PI * clamp((p - 0.62) / 0.38)) * 0.03;
        tg.pelvisZ = lerp(-0.16, 0, rise);
        tg.meta = lerp(1.05, 0.45, rise);
        tg.footZL = tg.footZR = lerp(0.14, 0, rise);
        tg.lift = smoothstep(0.15, 0.8, p);
        tg.pitch = lerp(0.06, 0.02, rise) - Math.sin(Math.PI * clamp((p - 0.1) / 0.5)) * 0.05;
        mixPose(tg, this.poseA, this.poseB, smoothstep(0.3, 0.85, p), SHIELD_KEYS);
        tg.hatch = 0;
        tg.rack = smoothstep(0.5, 0.64, p) * RACK_READY + Math.sin(Math.PI * clamp((p - 0.64) / 0.14)) * 0.13;
        tg.optic = lerp(0.14, 1, smoothstep(0.05, 0.35, p)) + Math.sin(Math.PI * clamp((p - 0.18) / 0.5)) * 0.9;
        tg.hot = smoothstep(0.1, 0.5, p);
        tg.louver = lerp(0.08, 0.15, rise) + Math.sin(Math.PI * clamp((p - 0.3) / 0.5)) * 0.45;
        tg.gunPitch = lerp(-0.6, -0.1, smoothstep(0.4, 0.9, p));
        tg.armR = lerp(0.04, 0.1, rise);
        tg.aimW = smoothstep(0.85, 1, p);
        tg.cabin = lerp(0.7, 0.55, rise);
        tg.strip = lerp(0.25, 1, smoothstep(0.3, 0.6, p));
        tg.spin = smoothstep(0.75, 1, p) * 0.5;
        rate = 14;
        break;
      }
      case 'idle':
        mobile = true;
        break;
      case 'walk':
        mobile = true;
        tg.pitch = 0.05;
        break;
      case 'sprint_stairs':
        mobile = true;
        tg.hipY = 0.86;
        tg.lift = 0.2;
        tg.pitch = 0.2;
        tg.meta = 0.62;
        tg.rack = 0;
        tg.sx = 0.44;
        tg.sy = 0.36;
        tg.sz = 0.62;
        tg.sYaw = 0.16;
        tg.sPitch = -0.14;
        tg.armR = 0.28;
        tg.gunPitch = -0.28;
        tg.aimW = 0.35;
        rate = 10;
        break;
      case 'minigun_fire':
        mobile = true;
        tg.hipY = 1.03;
        tg.splay = 0.15;
        tg.meta = 0.55;
        tg.pitch = 0.07;
        tg.footZL = 0.1;
        tg.footZR = -0.1;
        tg.armR = 0.3;
        tg.gunPitch = 0;
        tg.sx = 0.84;
        tg.sy = 0.2;
        tg.sz = 0.36;
        tg.sYaw = 0.8;
        tg.spin = 1;
        rate = 12;
        break;
      case 'shield_brace':
        mobile = true;
        tg.hipY = 0.98;
        tg.meta = 0.6;
        tg.pitch = 0.08;
        tg.splay = 0.09;
        tg.sx = 0.24;
        tg.sy = 0.42;
        tg.sz = 0.68;
        tg.sYaw = 0;
        tg.sPitch = -0.05;
        tg.armR = 0.04;
        tg.gunPitch = -0.3;
        tg.aimW = 0.4;
        tg.strip = 1.5;
        rate = 10;
        break;
      case 'shield_bash': {
        // Three stages: pull back and charge, drive forward, skid and recover.
        if (p < 0.4) {
          const w = smoothstep(0, 1, p / 0.4);
          tg.pitch = 0.02 - 0.12 * w;
          tg.pelvisZ = -0.12 * w;
          tg.hipY = STAND_HIP - 0.1 * w;
          tg.meta = 0.45 + 0.15 * w;
          tg.yawAdd = 0.36 * w;
          tg.sx = lerp(0.62, 0.54, w);
          tg.sy = lerp(0.22, 0.38, w);
          tg.sz = lerp(0.5, 0.34, w);
          tg.sYaw = lerp(0.3, 0.1, w);
          tg.strip = 1 + 2.4 * w + Math.sin(t * 40) * 0.4 * w;
          rate = 13;
        } else if (p < 0.75) {
          tg.pitch = 0.3;
          tg.pelvisZ = 0.3;
          tg.hipY = 0.98;
          tg.meta = 0.55;
          tg.yawAdd = -0.26;
          tg.footZL = 0.42;
          tg.footZR = -0.22;
          tg.sx = 0.3;
          tg.sy = 0.44;
          tg.sz = 0.9;
          tg.sYaw = 0;
          tg.sPitch = -0.1;
          tg.strip = 3.2;
          rate = 26;
        } else {
          const w = smoothstep(0, 1, (p - 0.75) / 0.25);
          const skid = (1 - w) * Math.sin(t * 46) * 0.012;
          tg.pitch = lerp(0.22, 0.02, w);
          tg.pelvisZ = lerp(0.2, 0, w) + skid;
          tg.hipY = lerp(0.96, STAND_HIP, w);
          tg.meta = lerp(0.6, 0.45, w);
          tg.yawAdd = lerp(-0.14, 0, w);
          tg.footZL = lerp(0.36, 0, w);
          tg.footZR = lerp(-0.18, 0, w);
          tg.sx = lerp(0.34, 0.62, w);
          tg.sy = lerp(0.4, 0.22, w);
          tg.sz = lerp(0.8, 0.5, w);
          tg.sYaw = lerp(0.05, 0.3, w);
          tg.strip = lerp(2.2, 1, w);
          rate = 10;
        }
        tg.gunPitch = -0.35;
        tg.aimW = 0.2;
        break;
      }
      case 'stomp': {
        const lift = smoothstep(0, 0.55, p) * (1 - smoothstep(0.78, 1, p));
        tg.hipY = STAND_HIP - 0.22 * (1 - lift);
        tg.roll = -0.14 * lift;
        tg.pitch = 0.28 - 0.38 * lift;
        tg.footZR = 0.46 * lift;
        tg.footYR = 0.64 * lift;
        tg.splay = 0.18;
        tg.gunPitch = -0.5;
        tg.louver = 1;
        rate = 25;
        break;
      }
      case 'mortar_call':
        tg.hipY = 1;
        tg.splay = 0.16;
        tg.meta = 0.56;
        tg.pitch = 0.1;
        tg.footZL = 0.08;
        tg.footZR = -0.12;
        tg.rack = RACK_FIRE;
        tg.louver = 1.1;
        tg.sx = 0.48;
        tg.sy = 0.3;
        tg.sz = 0.58;
        tg.sYaw = 0.22;
        tg.gunPitch = -0.3;
        tg.aimW = 0.3;
        break;
      case 'stagger':
        tg.hipY = 1.05;
        tg.pelvisZ = -0.1;
        tg.pitch = -0.25 + Math.sin(t * 7.5) * 0.03;
        tg.roll = Math.sin(t * 9.2) * 0.055;
        tg.yawAdd = 0.12 + Math.sin(t * 5.1) * 0.05;
        tg.footZR = -0.2;
        tg.footZL = 0.06;
        tg.meta = 0.55;
        tg.sx = 1.72;
        tg.sy = 0.84;
        tg.sz = -0.18;
        tg.sYaw = 1.5;
        tg.sRoll = 0.35 + Math.sin(t * 8) * 0.06;
        tg.armR = -0.3;
        tg.gunPitch = 0.55;
        tg.aimW = 0;
        tg.optic = 0.6 + Math.sin(t * 38) * 0.3;
        tg.strip = 0.5;
        tg.louver = 0.5;
        rate = 15;
        break;
      case 'dying':
      case 'dead': {
        const buck = smoothstep(0, 0.2, p) * (1 - smoothstep(0.25, 0.6, p));
        const fall = smoothstep(0.22, 0.8, p);
        const ember = 0.07 + Math.max(0, Math.sin(t * 2.3) * Math.sin(t * 7.1)) * 0.07;
        const stutter = Math.sin(t * 31) * Math.sin(t * 17.3) > 0.1 ? 1 : 0.25;
        tg.pitch = -0.32 * buck + 0.3 * fall;
        tg.roll = 0.1 * fall;
        tg.hipY = lerp(STAND_HIP, 0.7, fall) + buck * 0.03;
        tg.pelvisZ = -0.14 * buck - 0.04 * fall;
        tg.pelvisRoll = 0.07 * fall;
        tg.lift = 1 - 0.7 * fall;
        tg.meta = lerp(0.45, 0.8, fall);
        tg.footZL = 0.2 * fall;
        tg.footZR = -0.42 * fall;
        tg.sx = lerp(0.62, 0.82, fall) + buck * 0.4;
        tg.sy = lerp(0.22, 0.4, fall) + buck * 0.3;
        tg.sz = lerp(0.5, 0.26, fall);
        tg.sYaw = lerp(0.3, 1.05, fall) + buck * 0.5;
        tg.sRoll = 0.28 * fall;
        tg.armR = -0.2 * buck + 0.05 * fall;
        tg.gunPitch = lerp(-0.1, -0.5, fall) + buck * 0.5;
        tg.aimW = 0;
        tg.hatch = smoothstep(0, 0.08, p);
        tg.rack = lerp(RACK_READY, 0.22, fall);
        tg.louver = 0.5;
        tg.optic = lerp(stutter, ember, smoothstep(0.35, 1, p));
        tg.cabin = lerp(0.55 * stutter, ember * 1.6, smoothstep(0.35, 1, p));
        tg.dash = lerp(stutter, ember, smoothstep(0.2, 0.9, p));
        tg.strip = lerp(stutter, 0.1, fall);
        rate = mode === 'dead' ? 8 : 16;
        break;
      }
    }

    if (state.mortarRackDeploy !== undefined) tg.rack = clamp(state.mortarRackDeploy) * RACK_READY;
    if (state.spinRate !== undefined) tg.spin = clamp(state.spinRate);

    // Follow the target. The first frame snaps, so the suit is never seen sliding out of a default pose.
    const c = this.cur;
    if (!this.started) {
      this.started = true;
      for (let i = 0; i < POSE_KEYS.length; i++) c[POSE_KEYS[i]!] = tg[POSE_KEYS[i]!];
    } else {
      for (let i = 0; i < POSE_KEYS.length; i++) {
        const k = POSE_KEYS[i]!;
        c[k] = damp(c[k], tg[k], rate, step);
      }
    }

    // ---- Stride: feet travel back under the body on the ground and lift on the way forward.
    const speedIn = mobile ? state.moveSpeed ?? 0 : 0;
    const speed = Math.abs(speedIn);
    const moving = speed > 0.05;
    const strafe = clamp(state.strafe ?? 0, -1, 1);
    const ampMax = mode === 'sprint_stairs' ? 0.4 : mode === 'walk' ? 0.34 : 0.26;
    this.strideAmp = damp(this.strideAmp, moving ? clamp(0.16 + 0.07 * speed, 0, ampMax) : 0, 8, step);
    const amp = this.strideAmp;
    if (moving) this.stridePhase += (speed * step * Math.PI) / (2 * Math.max(amp, 0.14));
    const ph = this.stridePhase;
    const landed = Math.floor((ph + HALF_PI) / Math.PI);
    if (landed > this.lastStep) {
      this.stepIndex += landed - this.lastStep;
      this.lastStep = landed;
      this.bounceVel -= 0.3 + amp * 1.2;
    }
    // The hydraulic settle after each footfall.
    this.bounceVel += (-260 * this.bounce - 15 * this.bounceVel) * step;
    this.bounce += this.bounceVel * step;
    const sinP = Math.sin(ph);
    const cosP = Math.cos(ph);
    const dir = speedIn < 0 ? -1 : 1;
    const fwd = amp * (1 - 0.45 * Math.abs(strafe)) * dir;
    const side = -strafe * amp * 0.55;
    const liftH = amp * (mode === 'sprint_stairs' ? 0.55 : 0.42);
    const liftL = Math.max(0, cosP) * liftH;
    const liftR = Math.max(0, -cosP) * liftH;
    const ampN = amp / 0.34;

    const flinch = clamp(state.hitFlinch ?? 0);
    const idleBreath = Math.sin(t * 1.3) * 0.006;
    const hipY = c.hipY - Math.abs(sinP) * amp * 0.1 + this.bounce + idleBreath - flinch * 0.03;
    this.hipFrame.position.set(-cosP * 0.035 * ampN, hipY, c.pelvisZ);
    this.hipFrame.rotation.z = c.pelvisRoll;

    this.solveLeg(this.legL, 1, hipY, c.footZL - c.pelvisZ + fwd * sinP, liftL, c.splay + (side * sinP) / hipY, c.meta, liftL > 0 ? (0.14 * liftL) / Math.max(liftH, 0.01) : 0);
    this.solveLeg(this.legR, -1, hipY, c.footZR - c.pelvisZ - fwd * sinP, liftR + c.footYR, c.splay + (side * sinP) / hipY, c.meta, c.toeR + (liftR > 0 ? (0.14 * liftR) / Math.max(liftH, 0.01) : 0));

    // ---- Torso: rides the waist column, counter-sways against the legs, takes the flinch.
    const pitch = c.pitch + this.bounce * 0.9 - flinch * 0.07 + (mode === 'minigun_fire' ? Math.sin(t * 61) * 0.004 * (state.muzzleFlash ?? 0.5) : 0);
    this.torso.position.y = TORSO_Y0 + TORSO_LIFT * c.lift;
    this.torso.rotation.set(pitch, (state.torsoYaw ?? 0) + c.yawAdd - sinP * 0.045 * ampN, c.roll + sinP * 0.03 * ampN + flinch * Math.sin(t * 43) * 0.02);

    // Blow the lid clear as the pilot leaves. Restore it even on a direct checkpoint restart.
    this.canopy.visible = mode !== 'dead' && (mode !== 'dying' || p < 0.1);
    this.canopy.rotation.x = CANOPY_TILT - c.hatch * CANOPY_SWING;

    // Mortar rack: hinge angle, and the pod kicking back down its rails on a launch.
    const mortarFlash = clamp(state.mortarFlash ?? 0);
    this.rack.rotation.x = -c.rack;
    this.rackPod.position.z = -mortarFlash * 0.07;
    const up = clamp(c.rack / RACK_READY);
    const mortarGlow = up * 0.16 + mortarFlash * 7;
    this.mortarGlow.visible = mortarGlow > 0.02;
    this.mortarMat.color.copy(C_REACTOR_HOT).multiplyScalar(mortarGlow);

    // Reactor: the louvres open with heat and the core burns brighter.
    const heatIn = clamp(state.reactorHeat ?? (mode === 'mortar_call' ? 0.85 : 0));
    this.heat = damp(this.heat, heatIn, 6, step);
    const alive = clamp(c.optic * 3);
    const open = clamp(c.louver + this.heat * 0.6, 0, 1.15);
    for (let i = 0; i < this.louvers.length; i++) this.louvers[i]!.rotation.x = -open - Math.sin(t * 3 + i) * 0.015 * this.heat;
    const pulse = 1 + Math.sin(t * (6 + this.heat * 14)) * (0.08 + this.heat * 0.14);
    const core = (0.5 + alive * 1.1 + this.heat * 5.2) * pulse;
    this.reactorMat.color.copy(C_REACTOR_COOL).lerp(C_REACTOR_HOT, this.heat).multiplyScalar(core);
    this.reactorCore.scale.setScalar(1 + this.heat * 0.1 * pulse);
    const lights = this.materials.ctx.render.lights;
    if (this.reactorLight !== undefined) {
      const at = this.worldPoint(this.torso, 0, REACTOR_Y, REACTOR_Z - 0.3, _v0);
      lights.setFixtureIntensity?.(this.reactorLight, (0.3 + this.heat * 6) * open * pulse * alive, at);
    }

    // ---- Right arm and gun. `aimUp` is from the root's horizon: the shoulder and torso lean are taken back out.
    const aimUp = lerp(c.gunPitch, state.aimPitch ?? c.gunPitch, c.aimW);
    const muzzle = clamp(state.muzzleFlash ?? 0);
    const firing = mode === 'minigun_fire' ? 0.4 + muzzle * 0.6 : muzzle;
    const rattle = Math.sin(t * 83) * Math.sin(t * 57);
    this.armR.rotation.set(-c.armR - sinP * 0.05 * ampN + rattle * 0.006 * firing, 0, 0);
    this.gun.rotation.x = -aimUp - this.armR.rotation.x - pitch + rattle * 0.008 * firing;
    this.gun.position.z = -(0.012 + 0.012 * rattle) * firing;
    this.spinSpeed = damp(this.spinSpeed, c.spin * 42, c.spin * 42 > this.spinSpeed ? 5 : 1.6, step);
    this.spinAngle = (this.spinAngle + this.spinSpeed * step) % (Math.PI * 2);
    this.barrels.rotation.z = this.spinAngle;
    this.flash.visible = muzzle > 0.02;
    if (this.flash.visible) {
      const f = muzzle * (0.75 + 0.25 * Math.sin(t * 97));
      this.flash.scale.set(0.6 + f * 0.6, 0.6 + f * 0.6, 0.5 + f * 0.9);
      this.flash.rotation.z = t * 53;
      this.flashMat.opacity = clamp(0.35 + f);
    }

    // ---- Left arm: reach for the wrist target, then turn the shield to face where the pose says.
    const cracked = this.shieldState === 'cracked';
    this.solveShieldArm(
      c.sx,
      c.sy + this.bounce * 0.6 - (cracked ? 0.03 : 0),
      c.sz,
      c.sYaw - sinP * 0.03 * ampN,
      c.sPitch,
      c.sRoll + (cracked ? 0.09 : 0),
    );

    // ---- Lights and colours.
    const fault = this.damageStage >= 1 && Math.sin(t * 23) * Math.sin(t * 13.7) > (this.damageStage >= 2 ? 0.45 : 0.7) ? 0.3 : 1;
    this.opticMat.color.copy(C_AMBER).lerp(C_CRIMSON, clamp(c.hot)).multiplyScalar((0.25 + Math.max(0, c.optic) * 3.6) * fault);
    if (cracked) {
      const flick = Math.sin(t * 29) * Math.sin(t * 11.3) > -0.1 ? 1 : 0.15;
      this.stripMat.color.copy(C_CRIMSON).multiplyScalar(c.strip * 3.2 * flick);
    } else {
      this.stripMat.color.copy(C_AMBER).multiplyScalar(c.strip * 2.6);
    }
    const cabinFault = this.damageStage >= 2 ? (fault < 1 ? 0.45 : 1) : 1;
    this.dashMat.color.setScalar(Math.max(0, c.dash) * 2.4 * cabinFault);
    this.cabinMat.color.copy(C_CABIN).multiplyScalar(0.3 + Math.max(0, c.cabin) * 3 * cabinFault);
    if (this.cabinLight !== undefined) {
      const at = this.worldPoint(this.torso, 0, 0.98, 0.2, _v0);
      lights.setFixtureIntensity?.(this.cabinLight, Math.max(0, c.cabin) * 2.2 * cabinFault, at);
    }

    const spit = Math.sin(t * 37) * Math.sin(t * 21.7);
    if (cracked) {
      this.shieldSparks.visible = spit > 0.25;
      this.shieldSparks.scale.setScalar(0.7 + spit);
    }
    if (this.shieldState === 'sheared') {
      this.stubSparks.visible = spit > -0.1;
      this.stubSparks.scale.setScalar(0.8 + Math.abs(spit) * 0.9);
    }
    if (this.damageStage >= 1) {
      const s2 = Math.sin(t * 33 + 2) * Math.sin(t * 19.1);
      this.torsoSparks.visible = s2 > 0.35;
    }

    // The sticks follow what the suit is doing, so the seated Commander's hands have something to ride.
    this.joyR.rotation.set(-aimUp * 0.5 + rattle * 0.03 * firing, 0, 0);
    this.joyL.rotation.set(amp * sinP * 0.5 + (c.sz - 0.5) * 0.4, 0, -(state.torsoYaw ?? 0) * 0.3 - (c.sx - 0.62) * 0.25);
  }

  /**
   * Places one leg so its sole sits at `footZ` (from the hip, forward positive) and `lift` off the ground.
   * Three sections: thigh forward to the knee, shank back to the hock, lower strut forward to the ankle at angle `meta`.
   */
  private solveLeg(leg: Leg, sx: number, hipY: number, footZ: number, lift: number, splay: number, meta: number, toe: number): void {
    const drop = Math.max(0.12, hipY - ANKLE_H - lift) / Math.cos(splay);
    let tz = footZ - META * Math.sin(meta);
    let ty = -drop + META * Math.cos(meta);
    const raw = Math.hypot(tz, ty);
    const d = clamp(raw, 0.06, THIGH + SHANK - 0.004);
    if (raw > 1e-4 && d !== raw) {
      tz *= d / raw;
      ty *= d / raw;
    }
    const a1 = Math.atan2(tz, -ty) + Math.acos(clamp((THIGH * THIGH + d * d - SHANK * SHANK) / (2 * THIGH * d), -1, 1));
    const kz = THIGH * Math.sin(a1);
    const ky = -THIGH * Math.cos(a1);
    const a2 = Math.atan2(tz - kz, -(ty - ky));
    leg.splay.rotation.z = sx * splay;
    leg.thigh.rotation.x = -a1;
    leg.shank.rotation.x = a1 - a2;
    leg.meta.rotation.x = a2 - meta;
    leg.foot.rotation.set(meta + toe, 0, -sx * splay);
  }

  /** Two-section reach from the left shoulder to a wrist point, elbow kept down and out, then the shield's own facing. Torso space. */
  private solveShieldArm(px: number, py: number, pz: number, yaw: number, pitch: number, roll: number): void {
    _v0.set(px - SHOULDER_X, py - SHOULDER_Y, pz - SHOULDER_Z);
    const raw = Math.max(_v0.length(), 1e-4);
    const d = clamp(raw, 0.22, UPPER_ARM + FOREARM - 0.01);
    _v0.multiplyScalar(1 / raw);
    _v1.set(0.35, -0.85, -0.3);
    _v1.addScaledVector(_v0, -_v1.dot(_v0)).normalize();
    const cosA = clamp((UPPER_ARM * UPPER_ARM + d * d - FOREARM * FOREARM) / (2 * UPPER_ARM * d), -1, 1);
    const sinA = Math.sqrt(1 - cosA * cosA);
    _v2.copy(_v0).multiplyScalar(UPPER_ARM * cosA).addScaledVector(_v1, UPPER_ARM * sinA);
    _v3.copy(_v2).normalize();
    _qA.setFromUnitVectors(DOWN, _v3);
    this.armL.quaternion.copy(_qA);
    _v3.copy(_v0).multiplyScalar(d).sub(_v2).normalize();
    _qB.setFromUnitVectors(DOWN, _v3);
    this.forearmL.quaternion.copy(_qA).invert().multiply(_qB);
    _euler.set(pitch, yaw, roll, 'YXZ');
    _qC.setFromEuler(_euler);
    this.shieldPivot.quaternion.copy(_qB).invert().multiply(_qC);
  }

  // ---- Anchors -----------------------------------------------------------------------------------------------------

  private worldPoint(node: THREE.Object3D, x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 {
    node.updateWorldMatrix(true, false);
    return out.set(x, y, z).applyMatrix4(node.matrixWorld);
  }

  /** The front of the barrel cluster. The gun fires along its own +Z from here. */
  getMuzzleWorldPos(out: THREE.Vector3): THREE.Vector3 {
    return this.worldPoint(this.gun, 0, -0.21, 1.32, out);
  }

  /** Mouth of mortar tube 0..5: 0-2 the bottom row from the suit's right to its left, 3-5 the top row. */
  getMortarWorldPos(tubeIndex: number, out: THREE.Vector3): THREE.Vector3 {
    const i = clamp(Math.floor(tubeIndex), 0, 5);
    return this.worldPoint(this.rackPod, MORTAR_X[i % 3]!, MORTAR_Y[i < 3 ? 0 : 1]!, MORTAR_MUZZLE_Z, out);
  }

  /** Middle of the shield's face, or the end of the torn boom once it is sheared off. */
  getShieldWorldCenter(out: THREE.Vector3): THREE.Vector3 {
    if (this.shieldState === 'sheared') return this.worldPoint(this.forearmL, 0, -0.36, 0, out);
    return this.worldPoint(this.shieldBody, 0, 0, 0.03, out);
  }

  /** Middle of the canopy pane, in front of the Commander's chest and head. */
  getCockpitWorldCenter(out: THREE.Vector3): THREE.Vector3 {
    return this.worldPoint(this.torso, 0, 0.84, 0.36, out);
  }

  /** The reactor on the back: the rear weak point. */
  getReactorWorldCenter(out: THREE.Vector3): THREE.Vector3 {
    return this.worldPoint(this.torso, 0, REACTOR_Y, REACTOR_Z - 0.07, out);
  }

  hide(): void {
    this.root.visible = false;
    const { lights } = this.materials.ctx.render;
    if (this.cabinLight !== undefined) lights.setFixtureIntensity?.(this.cabinLight, 0);
    if (this.reactorLight !== undefined) lights.setFixtureIntensity?.(this.reactorLight, 0);
  }

  dispose(): void {
    this.root.removeFromParent();
    for (const g of this.geometries) g.dispose();
    this.geometries.length = 0;
    this.armorMat.dispose();
    this.glassMat.dispose();
    this.crackMat.dispose();
    this.opticMat.dispose();
    this.stripMat.dispose();
    this.dashMat.dispose();
    this.cabinMat.dispose();
    this.reactorMat.dispose();
    this.mortarMat.dispose();
    this.flashMat.dispose();
    const { lights } = this.materials.ctx.render;
    if (this.cabinLight !== undefined) lights.removeFixture?.(this.cabinLight);
    if (this.reactorLight !== undefined) lights.removeFixture?.(this.reactorLight);
  }
}
