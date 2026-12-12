/**
 * The Garrison Commander on foot (`CommanderOfficerModel`): the man behind the War Room glass, and the man in the
 * cockpit window of his suit. Geometry and procedural animation only; nothing here knows about the fight.
 *
 * Built with `ModelBuilder` from bevelled plates, tapered tubes and a lathed cap, one merged mesh for each material on
 * each bone: 24 draw calls for the whole man.
 *
 * Frame: +Z is forward, +X is HIS left, feet at y = 0 when standing. Standing, the top of the cap is 1.82 m.
 * Seated ('seated', 'panic', a seated 'dead', and the end of 'climb'), the root origin is the seat: the top of the seat
 * pan under his hip joints. See `COMMANDER_OFFICER_DIMS` for where his head and hands then are.
 */
import * as THREE from 'three';
import { clamp, damp, lerp, smoothstep, TAU } from '../../core/math';
import { ModelBuilder, ModelMaterials } from '../../progression/modelkit';

export type CommanderOfficerPose =
  | 'idle'
  | 'point'
  | 'walk'
  | 'climb'
  | 'seated'
  | 'eject'
  | 'panic'
  | 'dead';

export interface CommanderOfficerAnimState {
  pose: CommanderOfficerPose;
  /** Walk speed in m/s (drives stride cadence & arm/coat swing when pose === 'walk'). */
  walkSpeed?: number;
  /** Normalized progress 0..1 for 'climb' (0 = standing at boarding step, 1 = seated inside cockpit). */
  climbProgress?: number;
  flightProgress?: number;
  /** Head look yaw/pitch in radians (clamped sensibly). Positive yaw turns to his left (+X), positive pitch looks up. */
  lookYaw?: number;
  lookPitch?: number;
  /** Subtle recoil/jolt impulse (0..1) when seated inside firing/staggered suit. */
  jolt?: number;
}

// ---- Measurements (metres, in `root` space) ----------------------------------------------------------------------

const STAND_HIP_Y = 0.94;
const SEAT_HIP_Y = 0.09;
const SPINE_Y = 0.08;
const NECK_Y = 0.5;
const SHOULDER_X = 0.215;
const SHOULDER_Y = 0.4;
const UPPER_ARM = 0.29;
const FOREARM = 0.255;
const HIP_X = 0.095;
const THIGH = 0.44;
const SHIN = 0.435;
/** Head joint to the middle of the head and cap together. */
const HEAD_CENTER_Y = 0.12;
/** In 'climb', the fraction of the way at which he stops climbing rungs and starts lowering himself into the seat. */
const CLIMB_SIT_AT = 0.55;

/** Where things are, for whoever seats him. Seated values are at rest, with `root` as the seat. */
export const COMMANDER_OFFICER_DIMS = {
  /** Feet to the top of the cap, standing. */
  standHeight: 1.82,
  /** Feet to the hip joints, standing. */
  standHipY: STAND_HIP_Y,
  /** Seat to the hip joints: the underside of his thighs rests on y = 0. */
  seatHipY: SEAT_HIP_Y,
  /** Seated: what `getHeadWorldPos` returns, relative to `root`. */
  seatedHead: [0, 0.79, 0.04] as const,
  /** Seated: his eye line. */
  seatedEyeY: 0.76,
  /** Seated: the top of the cap. */
  seatedCapTopY: 0.97,
  /** Seated: the middle of his left fist on its stick; the right is the same at -x. */
  seatedGrip: [0.175, 0.4, 0.4] as const,
  /** Seated: his knees and his boot soles. */
  seatedKnee: [0.14, 0.02, 0.43] as const,
  seatedSoleY: -0.47,
  /** In 'climb', hips go from `standHipY` to `seatHipY` above `root` between this progress and 1. */
  climbSitAt: CLIMB_SIT_AT,
} as const;

// ---- Palette: the cap is the Commander's, from `enemies/commander/props.ts` ----------------------------------------

const CAP_NAVY = '#1b2230';
const CAP_BAND = '#121722';
const BRASS = '#c59b38';
const BRASS_DARK = '#8f6d22';
const BRASS_BRIGHT = '#e9c66a';
const VISOR = '#0d1016';
const BADGE = '#ffd070';

const COAT = '#2f3a36';
const COAT_DARK = '#232b29';
const COAT_FACING = '#3a4742';
const TROUSER = '#1d2329';
const CRIMSON = '#8c1f1c';
const LEATHER = '#2c1d15';
const LEATHER_EDGE = '#3d2a1e';
const BOOT = '#0c0d10';
const SOLE = '#050506';
const GLOVE = '#16181c';
const GUNMETAL = '#22262c';
const STEEL = '#6f7a86';
const SKIN = '#b88d72';
const SKIN_SHADE = '#97705c';
const SKIN_DARK = '#5c4036';
const HAIR = '#77756f';
const EYE = '#0b0d11';
const RIBBONS = ['#b3261e', '#d8dde2', '#2456b8', '#d9b23a', '#2f8a4a', '#6b3aa0'] as const;
const LED_AMBER = '#ffa21e';

// ---- Sculpted geometry helpers -----------------------------------------------------------------------------------

/** A block with every edge chamfered. */
function chamferBox(w: number, h: number, d: number, bevel = 0.012): THREE.BufferGeometry {
  const b = Math.min(bevel, w * 0.3, h * 0.3, d * 0.3);
  const hw = Math.max(0.001, w / 2 - b);
  const hh = Math.max(0.001, h / 2 - b);
  const shape = new THREE.Shape();
  shape.moveTo(-hw, -hh);
  shape.lineTo(hw, -hh);
  shape.lineTo(hw, hh);
  shape.lineTo(-hw, hh);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.002, d - b * 2),
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments: 1,
  });
  geo.center();
  return geo;
}

/** A chamfered plate, `wBot` wide at the bottom and `wTop` at the top. */
function taperedPlate(wBot: number, wTop: number, h: number, d: number, bevel = 0.012): THREE.BufferGeometry {
  const b = Math.min(bevel, Math.min(wBot, wTop) * 0.3, h * 0.3, d * 0.3);
  const hb = Math.max(0.001, wBot / 2 - b);
  const ht = Math.max(0.001, wTop / 2 - b);
  const hh = Math.max(0.001, h / 2 - b);
  const shape = new THREE.Shape();
  shape.moveTo(-hb, -hh);
  shape.lineTo(hb, -hh);
  shape.lineTo(ht, hh);
  shape.lineTo(-ht, hh);
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: Math.max(0.002, d - b * 2),
    bevelEnabled: true,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments: 1,
  });
  geo.center();
  return geo;
}

/** A side profile drawn as (z, y) pairs and given `width` along x, bevelled. For boots and the nose. */
function sideProfile(points: readonly (readonly [number, number])[], width: number, bevel: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(points[0]![0], points[0]![1]);
  for (let i = 1; i < points.length; i++) shape.lineTo(points[i]![0], points[i]![1]);
  shape.closePath();
  const depth = Math.max(0.002, width - bevel * 2);
  const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1 });
  geo.translate(0, 0, -depth / 2);
  geo.rotateY(-Math.PI / 2);
  return geo;
}

/** A limb: a faceted tube from y = 0 down to -length, flats to the front and sides, a little deeper than it is wide. */
function limb(rTop: number, rBot: number, length: number, deep = 1.08): THREE.BufferGeometry {
  const geo = new THREE.CylinderGeometry(rTop, rBot, length, 8);
  geo.rotateY(Math.PI / 8);
  geo.scale(1, 1, deep);
  geo.translate(0, -length / 2, 0);
  return geo;
}

/** A faceted ball for a joint. */
function ball(r: number): THREE.BufferGeometry {
  return new THREE.IcosahedronGeometry(r, 1);
}

/** The flared crown of the cap: lathed, then tipped back so the front stands tall and the back hangs low. */
function capCrown(): THREE.BufferGeometry {
  const profile = [
    new THREE.Vector2(0.1, -0.05),
    new THREE.Vector2(0.106, -0.034),
    new THREE.Vector2(0.15, 0.03),
    new THREE.Vector2(0.146, 0.043),
    new THREE.Vector2(0.09, 0.052),
    new THREE.Vector2(0, 0.054),
  ];
  const geo = new THREE.LatheGeometry(profile, 14);
  geo.rotateX(-0.2);
  return geo;
}

// ---- Joints: one number each, blended toward the pose every frame -------------------------------------------------

const HIP_Y = 0;
const HIP_Z = 1;
const BODY_RX = 2;
const BODY_RY = 3;
const BODY_RZ = 4;
const SPINE_RX = 5;
const SPINE_RY = 6;
const SPINE_RZ = 7;
const HEAD_RX = 8;
const HEAD_RY = 9;
const HEAD_RZ = 10;
/** An arm is five in a row: shoulder x, y, z, elbow, wrist. */
const ARM_L = 11;
const ARM_R = 16;
/** A leg is four in a row: hip x, hip z, knee, ankle. */
const LEG_L = 21;
const LEG_R = 25;
const FLAP_FL = 29;
const FLAP_FR = 30;
const FLAP_BL = 31;
const FLAP_BR = 32;
const LED = 33;
/** How much of a skirt's length shows: he sits on the back of his coat, and the front rides up his thighs. */
const FLAP_F_LEN = 34;
const FLAP_B_LEN = 35;
const JOINTS = 36;

type Arm = readonly [rx: number, ry: number, rz: number, elbow: number, wrist: number];

// Arm poses are written for the left arm and mirrored for the right. Shoulder x: negative lifts the arm forward.
const ARM_HANG: Arm = [0.17, -0.25, 0.13, -0.37, 0];
const ARM_BEHIND_BACK: Arm = [-0.07, -2.0, -0.26, -1.23, -0.25];
const ARM_ON_BELT: Arm = [0.86, -0.54, 0.75, -1.75, -0.3];
const ARM_POINT: Arm = [-1.5, 0.1, -0.06, -0.06, 0];
const ARM_ON_STICK: Arm = [-0.32, -0.34, 0.27, -1.68, 0.25];
const ARM_ON_RAIL: Arm = [-1.37, -0.6, 0.77, -1.57, 0.3];
const ARM_LIMP: Arm = [-0.42, -0.1, 0.1, -0.22, 0.2];
const ARM_FLUNG_AHEAD: Arm = [-2.5, 0.2, 0.5, -0.5, 0.2];
const ARM_FALLEN_BESIDE: Arm = [0.1, 0.3, 0.42, -0.4, 0.1];

function setArm(a: Float32Array, at: number, pose: Arm): void {
  const m = at === ARM_L ? 1 : -1;
  a[at] = pose[0];
  a[at + 1] = pose[1] * m;
  a[at + 2] = pose[2] * m;
  a[at + 3] = pose[3];
  a[at + 4] = pose[4];
}

/** Standing to attention, arms at his sides. Every pose starts from this. */
function rest(a: Float32Array): void {
  a.fill(0);
  a[HIP_Y] = STAND_HIP_Y;
  setArm(a, ARM_L, ARM_HANG);
  setArm(a, ARM_R, ARM_HANG);
  a[LEG_L + 1] = 0.045;
  a[LEG_R + 1] = -0.045;
  a[FLAP_FL] = a[FLAP_FR] = -0.06;
  a[FLAP_BL] = a[FLAP_BR] = 0.07;
  a[LED] = 1;
  a[FLAP_F_LEN] = a[FLAP_B_LEN] = 1;
}

/** The coat skirts hang, but a thigh pushes its flap out of the way. */
function flapsFollowLegs(a: Float32Array, trail: number): void {
  a[FLAP_FL] = Math.min(-0.06, a[LEG_L]! * 0.82);
  a[FLAP_FR] = Math.min(-0.06, a[LEG_R]! * 0.82);
  a[FLAP_BL] = Math.max(0.07, a[LEG_L]! * 0.8) + trail;
  a[FLAP_BR] = Math.max(0.07, a[LEG_R]! * 0.8) + trail;
}

function seatedPose(a: Float32Array): void {
  rest(a);
  a[HIP_Y] = SEAT_HIP_Y;
  a[SPINE_RX] = 0.05;
  setArm(a, ARM_L, ARM_ON_STICK);
  setArm(a, ARM_R, ARM_ON_STICK);
  a[LEG_L] = a[LEG_R] = -1.42;
  a[LEG_L + 1] = 0.1;
  a[LEG_R + 1] = -0.1;
  a[LEG_L + 2] = a[LEG_R + 2] = 1.3;
  a[LEG_L + 3] = a[LEG_R + 3] = 0.12;
  a[FLAP_FL] = a[FLAP_FR] = -1.4;
  a[FLAP_BL] = a[FLAP_BR] = 0.04;
  a[FLAP_F_LEN] = 0.68;
  a[FLAP_B_LEN] = 0.2;
}

/** Up the boarding rungs: knees high in turn, hands on the cockpit rails. `u` is 0..1 over the rungs. */
function climbRungs(a: Float32Array, u: number): void {
  rest(a);
  const w = smoothstep(0, 0.2, u);
  const q = u * TAU * 1.5;
  const liftL = Math.max(0, Math.sin(q));
  const liftR = Math.max(0, -Math.sin(q));
  for (let i = 0; i < 5; i++) {
    const m = i === 1 || i === 2 ? -1 : 1;
    a[ARM_L + i] = lerp(a[ARM_L + i]!, ARM_ON_RAIL[i]!, w);
    a[ARM_R + i] = lerp(a[ARM_R + i]!, ARM_ON_RAIL[i]! * m, w);
  }
  // The arm opposite the lifting knee hauls: the elbow closes and the shoulder comes down.
  a[ARM_L] += 0.28 * liftR * w;
  a[ARM_L + 3] -= 0.3 * liftR * w;
  a[ARM_R] += 0.28 * liftL * w;
  a[ARM_R + 3] -= 0.3 * liftL * w;
  a[LEG_L] = w * (-0.22 - 1.0 * liftL);
  a[LEG_L + 2] = w * (0.38 + 1.2 * liftL);
  a[LEG_L + 3] = 0.22 * liftL * w;
  a[LEG_R] = w * (-0.22 - 1.0 * liftR);
  a[LEG_R + 2] = w * (0.38 + 1.2 * liftR);
  a[LEG_R + 3] = 0.22 * liftR * w;
  a[HIP_Y] = STAND_HIP_Y + w * (0.035 * Math.abs(Math.sin(q)) - 0.02);
  a[BODY_RX] = 0.1 * w;
  a[BODY_RZ] = 0.035 * Math.sin(q) * w;
  a[SPINE_RX] = 0.06 * w;
  a[HEAD_RX] = -0.24 * w;
  flapsFollowLegs(a, 0.06 * w);
}

export class CommanderOfficerModel {
  readonly root = new THREE.Group();
  readonly highlightMeshes: THREE.Object3D[] = [];

  private readonly hips = new THREE.Group();
  private readonly spine = new THREE.Group();
  private readonly head = new THREE.Group();
  private readonly shoulderL = new THREE.Group();
  private readonly shoulderR = new THREE.Group();
  private readonly elbowL = new THREE.Group();
  private readonly elbowR = new THREE.Group();
  private readonly wristL = new THREE.Group();
  private readonly wristR = new THREE.Group();
  private readonly legL = new THREE.Group();
  private readonly legR = new THREE.Group();
  private readonly kneeL = new THREE.Group();
  private readonly kneeR = new THREE.Group();
  private readonly ankleL = new THREE.Group();
  private readonly ankleR = new THREE.Group();
  private readonly flapFL = new THREE.Group();
  private readonly flapFR = new THREE.Group();
  private readonly flapBL = new THREE.Group();
  private readonly flapBR = new THREE.Group();

  /** Wool and skin: matt. */
  private readonly cloth: THREE.MeshStandardMaterial;
  /** Polished leather, brass and the visor. */
  private readonly gloss: THREE.MeshStandardMaterial;
  private readonly ledMat: THREE.MeshBasicMaterial;
  private readonly ledColor = new THREE.Color(LED_AMBER).multiplyScalar(4.5);

  private readonly cur = new Float32Array(JOINTS);
  private readonly tgt = new Float32Array(JOINTS);
  private readonly tmp = new Float32Array(JOINTS);
  private started = false;
  private t = 0;
  private stride = 0;
  private jolt = 0;
  /** Whether he was last in the seat, which is what 'dead' needs to know: slumped at the sticks, or down on the floor. */
  private inSeat = false;

  constructor(private readonly materials: ModelMaterials) {
    const patch = materials.ctx.render.materials;
    this.cloth = patch.patch(
      new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, metalness: 0.04, roughness: 0.86, emissive: '#0b0d10' }),
    );
    this.gloss = patch.patch(
      new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, metalness: 0.38, roughness: 0.42, emissive: '#101216' }),
    );
    this.ledMat = new THREE.MeshBasicMaterial({ color: this.ledColor.clone(), toneMapped: false, fog: false });

    this.buildHipsAndCoatSkirts();
    this.buildLeg(1, this.legL, this.kneeL, this.ankleL);
    this.buildLeg(-1, this.legR, this.kneeR, this.ankleR);
    this.buildTorso();
    this.buildArm(1, this.shoulderL, this.elbowL, this.wristL);
    this.buildArm(-1, this.shoulderR, this.elbowR, this.wristR);
    this.buildHeadAndCap();

    this.root.traverse(o => {
      if ((o as THREE.Mesh).isMesh) this.highlightMeshes.push(o);
    });

    rest(this.cur);
    this.apply(0, 0);
  }

  // ---- Construction ----------------------------------------------------------------------------------------------

  /** Adds a bone's matt and polished meshes: one draw call each, and nothing for an empty builder. */
  private skin(bone: THREE.Group, cloth: ModelBuilder | null, gloss: ModelBuilder | null = null): void {
    if (cloth) bone.add(this.materials.group(cloth, this.cloth));
    if (gloss) bone.add(this.materials.group(gloss, this.gloss));
  }

  private buildHipsAndCoatSkirts(): void {
    this.hips.position.set(0, STAND_HIP_Y, 0);
    this.root.add(this.hips);

    const cloth = new ModelBuilder()
      .solid(chamferBox(0.37, 0.2, 0.21, 0.04), COAT, { at: [0, 0.02, 0] })
      .solid(chamferBox(0.3, 0.13, 0.19, 0.04), TROUSER, { at: [0, -0.075, 0] });
    const gloss = new ModelBuilder()
      // The Sam Browne's waist belt, its buckle and keeper.
      .solid(chamferBox(0.41, 0.05, 0.27, 0.014), LEATHER, { at: [0, 0.092, 0] })
      .solid(chamferBox(0.062, 0.062, 0.02, 0.008), BRASS, { at: [0, 0.092, 0.137] })
      .solid(chamferBox(0.03, 0.03, 0.022, 0.006), BRASS_DARK, { at: [0, 0.092, 0.139] })
      .solid(chamferBox(0.018, 0.056, 0.016, 0.004), LEATHER_EDGE, { at: [0.07, 0.092, 0.136] })
      // The flapped holster on his right hip, pistol butt showing.
      .solid(taperedPlate(0.085, 0.11, 0.2, 0.05, 0.014), LEATHER, { at: [-0.213, -0.035, 0.012], rot: [0.12, Math.PI / 2, 0] })
      .solid(taperedPlate(0.1, 0.115, 0.085, 0.058, 0.014), LEATHER_EDGE, { at: [-0.218, 0.03, 0.006], rot: [0.12, Math.PI / 2, 0] })
      .solid(chamferBox(0.014, 0.014, 0.01, 0.003), BRASS, { at: [-0.25, 0.0, 0.01] })
      .solid(chamferBox(0.03, 0.06, 0.045, 0.01), GUNMETAL, { at: [-0.214, 0.092, -0.035], rot: [-0.3, 0, 0] })
      // Two brass buttons on the half-belt at the back.
      .cyl(0.014, 0.014, 0.012, 8, BRASS, { at: [0.045, 0.04, -0.118], rot: [Math.PI / 2, 0, 0] })
      .cyl(0.014, 0.014, 0.012, 8, BRASS, { at: [-0.045, 0.04, -0.118], rot: [Math.PI / 2, 0, 0] });
    this.skin(this.hips, cloth, gloss);

    // The greatcoat below the belt: four panels, each hinged at the waist. The left front laps over the right.
    const hinge = 0.066;
    const drop = 0.49;
    const front = (s: number, flap: THREE.Group): void => {
      flap.position.set(0, hinge, 0.108);
      const lap = s > 0 ? 0.04 : 0;
      const w = 0.19 + lap;
      const b = new ModelBuilder()
        .solid(taperedPlate(w + 0.03, w, drop, 0.03, 0.01), COAT, { at: [s * (w / 2 - lap) + s * 0.004, -drop / 2, s > 0 ? 0.012 : 0] })
        .solid(taperedPlate(0.15, 0.115, drop, 0.028, 0.01), COAT_DARK, { at: [s * 0.186, -drop / 2, -0.052], rot: [0, Math.PI / 2, 0] });
      if (s > 0) {
        // The lapping edge, and the last two rows of buttons.
        b.solid(chamferBox(0.012, drop - 0.02, 0.008, 0.003), COAT_FACING, { at: [-0.036, -drop / 2, 0.03] });
        for (let i = 0; i < 2; i++) {
          b.cyl(0.015, 0.015, 0.012, 8, BRASS, { at: [0.06, -0.07 - i * 0.085, 0.03], rot: [Math.PI / 2, 0, 0] });
          b.cyl(0.015, 0.015, 0.012, 8, BRASS, { at: [-0.012, -0.07 - i * 0.085, 0.03], rot: [Math.PI / 2, 0, 0] });
        }
      }
      this.skin(flap, b);
      this.hips.add(flap);
    };
    const back = (s: number, flap: THREE.Group): void => {
      flap.position.set(0, hinge, -0.108);
      const b = new ModelBuilder()
        .solid(taperedPlate(0.215, 0.186, drop, 0.03, 0.01), COAT, { at: [s * 0.099, -drop / 2, 0] })
        .solid(taperedPlate(0.15, 0.115, drop, 0.028, 0.01), COAT_DARK, { at: [s * 0.186, -drop / 2, 0.052], rot: [0, Math.PI / 2, 0] })
        // The vent's facing.
        .solid(chamferBox(0.014, drop - 0.03, 0.008, 0.003), COAT_FACING, { at: [s * 0.012, -drop / 2, -0.016] });
      this.skin(flap, b);
      this.hips.add(flap);
    };
    front(1, this.flapFL);
    front(-1, this.flapFR);
    back(1, this.flapBL);
    back(-1, this.flapBR);
  }

  private buildLeg(s: number, hip: THREE.Group, knee: THREE.Group, ankle: THREE.Group): void {
    hip.position.set(s * HIP_X, 0, 0);
    this.hips.add(hip);
    // Riding breeches: full at the thigh, tight into the boot, a crimson stripe down the outside.
    const thigh = new ModelBuilder()
      .solid(limb(0.09, 0.06, THIGH, 1.1), TROUSER)
      .solid(ball(0.078), TROUSER, { at: [0, -0.02, 0] })
      .solid(ball(0.061), TROUSER, { at: [0, -THIGH, 0.004] })
      .solid(chamferBox(0.008, 0.36, 0.026, 0.003), CRIMSON, { at: [s * 0.0715, -0.21, 0], rot: [0, 0, -s * 0.068] });
    this.skin(hip, thigh);

    knee.position.set(0, -THIGH, 0);
    hip.add(knee);
    // The jackboot's shaft: a stiff cuff below the knee, a calf, a narrow ankle.
    const shaft = new ModelBuilder()
      .solid(limb(0.07, 0.066, 0.05, 1.1), BOOT, { at: [0, -0.02, 0] })
      .solid(limb(0.064, 0.058, 0.17, 1.14), BOOT, { at: [0, -0.07, -0.004] })
      .solid(limb(0.058, 0.044, 0.2, 1.08), BOOT, { at: [0, -0.24, -0.002] })
      .solid(chamferBox(0.012, 0.04, 0.01, 0.003), BRASS_DARK, { at: [s * 0.066, -0.045, 0] });
    this.skin(knee, null, shaft);

    ankle.position.set(0, -SHIN, 0);
    knee.add(ankle);
    const sole = -(STAND_HIP_Y - THIGH - SHIN);
    const foot = new ModelBuilder()
      .solid(
        sideProfile([[-0.066, sole + 0.02], [0.176, sole + 0.02], [0.196, sole + 0.036], [0.186, sole + 0.058], [0.07, 0.03], [-0.058, 0.03]], 0.094, 0.01),
        BOOT,
      )
      .solid(chamferBox(0.1, 0.012, 0.272, 0.004), SOLE, { at: [0, sole + 0.006, 0.062] })
      .solid(chamferBox(0.094, 0.02, 0.075, 0.005), SOLE, { at: [0, sole + 0.01, -0.036] })
      .solid(limb(0.047, 0.05, 0.05, 1.08), BOOT, { at: [0, 0.03, -0.002] });
    this.skin(ankle, null, foot);
  }

  private buildTorso(): void {
    this.spine.position.set(0, SPINE_Y, 0);
    this.hips.add(this.spine);

    const cloth = new ModelBuilder()
      // The tunic: narrow at the belt, broad at the shoulder, a chest that stands out.
      .solid(taperedPlate(0.355, 0.42, 0.44, 0.235, 0.045), COAT, { at: [0, 0.225, 0] })
      .solid(taperedPlate(0.3, 0.37, 0.2, 0.09, 0.03), COAT, { at: [0, 0.3, 0.085], rot: [-0.06, 0, 0] })
      .solid(taperedPlate(0.31, 0.38, 0.24, 0.07, 0.03), COAT, { at: [0, 0.27, -0.09], rot: [0.05, 0, 0] })
      .solid(chamferBox(0.47, 0.075, 0.2, 0.03), COAT, { at: [0, 0.402, -0.004] })
      // The double-breasted front panel and the lapels turned back over it.
      .solid(taperedPlate(0.18, 0.2, 0.3, 0.02, 0.008), COAT_FACING, { at: [0.012, 0.165, 0.127] })
      .solid(taperedPlate(0.03, 0.105, 0.17, 0.02, 0.007), COAT_DARK, { at: [0.07, 0.35, 0.133], rot: [-0.08, 0, -0.3] })
      .solid(taperedPlate(0.03, 0.105, 0.17, 0.02, 0.007), COAT_DARK, { at: [-0.07, 0.35, 0.133], rot: [-0.08, 0, 0.3] })
      // The broad coat collar standing behind the neck, the tunic collar with crimson tabs, and the neck.
      .solid(taperedPlate(0.29, 0.21, 0.085, 0.05, 0.016), COAT_DARK, { at: [0, 0.445, -0.072], rot: [0.32, 0, 0] })
      .cyl(0.064, 0.072, 0.052, 8, COAT_DARK, { at: [0, 0.458, 0.004], rot: [0, Math.PI / 8, 0] })
      .solid(chamferBox(0.036, 0.03, 0.012, 0.004), CRIMSON, { at: [0.034, 0.458, 0.066], rot: [0, 0.42, 0] })
      .solid(chamferBox(0.036, 0.03, 0.012, 0.004), CRIMSON, { at: [-0.034, 0.458, 0.066], rot: [0, -0.42, 0] })
      .cyl(0.045, 0.05, 0.08, 8, SKIN_SHADE, { at: [0, 0.49, 0.002], rot: [0, Math.PI / 8, 0] });

    const gloss = new ModelBuilder();
    // Two columns of brass buttons.
    for (let i = 0; i < 3; i++) {
      const y = 0.075 + i * 0.078;
      gloss.cyl(0.015, 0.015, 0.012, 8, BRASS, { at: [0.068, y, 0.139], rot: [Math.PI / 2, 0, 0] });
      gloss.cyl(0.015, 0.015, 0.012, 8, BRASS, { at: [-0.044, y, 0.139], rot: [Math.PI / 2, 0, 0] });
    }
    gloss
      .cyl(0.007, 0.007, 0.008, 6, BRASS_BRIGHT, { at: [0.034, 0.458, 0.074], rot: [Math.PI / 2 - 0.0, 0.42, 0] })
      .cyl(0.007, 0.007, 0.008, 6, BRASS_BRIGHT, { at: [-0.034, 0.458, 0.074], rot: [Math.PI / 2, -0.42, 0] })
      // The Sam Browne cross-strap: right shoulder to left hip, front and back, and over the shoulder.
      .solid(chamferBox(0.036, 0.52, 0.012, 0.004), LEATHER, { at: [0.012, 0.215, 0.149], rot: [0.035, 0, 0.6] })
      .solid(chamferBox(0.036, 0.5, 0.012, 0.004), LEATHER, { at: [0.012, 0.215, -0.128], rot: [-0.03, 0, 0.6] })
      .solid(chamferBox(0.036, 0.014, 0.27, 0.004), LEATHER, { at: [-0.136, 0.444, 0.006], rot: [0, 0, 0.1] })
      .solid(chamferBox(0.044, 0.03, 0.016, 0.005), BRASS, { at: [0.085, 0.108, 0.151], rot: [0, 0, 0.6] });
    // Epaulettes: a brass board, three braided ridges, a rank star and a fringe over the shoulder.
    for (const s of [1, -1] as const) {
      gloss
        .solid(taperedPlate(0.085, 0.07, 0.135, 0.02, 0.007), BRASS, { at: [s * 0.172, 0.451, -0.002], rot: [-Math.PI / 2, 0, s * -(Math.PI / 2 - 0.1)] })
        .solid(chamferBox(0.03, 0.014, 0.1, 0.005), BRASS_BRIGHT, { at: [s * 0.238, 0.447, -0.002], rot: [0, 0, s * -0.1] })
        .cyl(0.012, 0.012, 0.01, 5, BRASS_BRIGHT, { at: [s * 0.118, 0.468, -0.002] });
      for (let i = 0; i < 3; i++) {
        gloss.solid(chamferBox(0.01, 0.01, 0.078, 0.003), BRASS_DARK, { at: [s * (0.15 + i * 0.027), 0.462 - i * 0.0027, -0.002], rot: [0, 0, s * -0.1] });
      }
      for (let i = 0; i < 6; i++) {
        gloss.cyl(0.007, 0.006, 0.04, 5, BRASS, { at: [s * 0.249, 0.424, -0.042 + i * 0.016], rot: [0, 0, s * 0.16] });
      }
    }
    // The ribbon rack on his left breast, two rows of three, and two medals hung under it.
    for (let row = 0; row < 2; row++) {
      for (let i = 0; i < 3; i++) {
        gloss.solid(chamferBox(0.021, 0.013, 0.008, 0.002), RIBBONS[row * 3 + i]!, { at: [0.118 + i * 0.022, 0.285 - row * 0.015, 0.137] });
      }
    }
    gloss
      .solid(chamferBox(0.016, 0.026, 0.006, 0.002), RIBBONS[0], { at: [0.125, 0.243, 0.135] })
      .cyl(0.013, 0.013, 0.006, 8, BRASS_BRIGHT, { at: [0.125, 0.22, 0.136], rot: [Math.PI / 2, 0, 0] })
      .solid(chamferBox(0.016, 0.026, 0.006, 0.002), RIBBONS[2], { at: [0.155, 0.243, 0.134] })
      .solid(new THREE.OctahedronGeometry(0.015, 0), STEEL, { at: [0.155, 0.219, 0.135], scale: [1, 1, 0.35] });
    this.skin(this.spine, cloth, gloss);
  }

  private buildArm(s: number, shoulder: THREE.Group, elbow: THREE.Group, wrist: THREE.Group): void {
    shoulder.position.set(s * SHOULDER_X, SHOULDER_Y, 0);
    this.spine.add(shoulder);
    const upper = new ModelBuilder()
      .solid(ball(0.064), COAT, { at: [s * 0.004, 0, 0] })
      .solid(limb(0.057, 0.047, UPPER_ARM), COAT)
      .solid(ball(0.047), COAT, { at: [0, -UPPER_ARM, 0] });
    this.skin(shoulder, upper);

    elbow.position.set(0, -UPPER_ARM, 0);
    shoulder.add(elbow);
    // The forearm, a deep turned-back cuff, two rings of gold braid and a cuff button.
    const fore = new ModelBuilder()
      .solid(limb(0.046, 0.04, FOREARM), COAT)
      .solid(limb(0.048, 0.046, 0.085, 1.08), COAT_DARK, { at: [0, -0.165, 0] })
      .solid(limb(0.0495, 0.0495, 0.009, 1.08), BRASS, { at: [0, -0.168, 0] })
      .solid(limb(0.0495, 0.0495, 0.009, 1.08), BRASS, { at: [0, -0.186, 0] })
      .cyl(0.008, 0.008, 0.008, 6, BRASS, { at: [s * 0.046, -0.225, 0], rot: [0, 0, Math.PI / 2] });
    this.skin(elbow, fore);

    wrist.position.set(0, -FOREARM, 0);
    elbow.add(wrist);
    // A black leather glove: gauntlet cuff, palm facing his body, fingers curled in, thumb forward.
    const glove = new ModelBuilder()
      .solid(limb(0.047, 0.036, 0.05, 1.05), GLOVE, { at: [0, 0.022, 0] })
      .solid(chamferBox(0.034, 0.076, 0.078, 0.012), GLOVE, { at: [0, -0.06, 0.003] })
      .solid(chamferBox(0.028, 0.05, 0.072, 0.01), GLOVE, { at: [-s * 0.011, -0.115, 0.001], rot: [0, 0, -s * 0.45] })
      .solid(chamferBox(0.026, 0.034, 0.068, 0.009), GLOVE, { at: [-s * 0.034, -0.142, 0.001], rot: [0, 0, -s * 1.15] })
      .solid(chamferBox(0.024, 0.056, 0.026, 0.008), GLOVE, { at: [-s * 0.012, -0.066, 0.05], rot: [-0.5, 0, -s * 0.2] });
    this.skin(wrist, null, glove);
  }

  private buildHeadAndCap(): void {
    this.head.position.set(0, NECK_Y, 0);
    this.head.rotation.order = 'YXZ';
    this.spine.add(this.head);

    const cloth = new ModelBuilder()
      // Skull, a jaw that narrows to a square chin, cheekbones, ears.
      .solid(ball(0.1), SKIN, { at: [0, 0.105, -0.012], scale: [0.9, 1.04, 1.06] })
      .solid(taperedPlate(0.108, 0.158, 0.135, 0.145, 0.03), SKIN, { at: [0, 0.04, 0.018] })
      .solid(chamferBox(0.074, 0.04, 0.05, 0.013), SKIN, { at: [0, -0.014, 0.066] })
      .solid(chamferBox(0.03, 0.03, 0.03, 0.01), SKIN_SHADE, { at: [0.058, 0.07, 0.064], rot: [0, 0.5, 0.2] })
      .solid(chamferBox(0.03, 0.03, 0.03, 0.01), SKIN_SHADE, { at: [-0.058, 0.07, 0.064], rot: [0, -0.5, -0.2] })
      .solid(chamferBox(0.016, 0.05, 0.032, 0.006), SKIN_SHADE, { at: [0.082, 0.085, -0.008], rot: [0, 0.25, 0.08] })
      .solid(chamferBox(0.016, 0.05, 0.032, 0.006), SKIN_SHADE, { at: [-0.082, 0.085, -0.008], rot: [0, -0.25, -0.08] })
      // A heavy brow over deep-set eyes, eyebrows drawn down to the middle.
      .solid(chamferBox(0.15, 0.024, 0.04, 0.008), SKIN, { at: [0, 0.118, 0.082], rot: [0.2, 0, 0] })
      .solid(chamferBox(0.052, 0.013, 0.018, 0.004), HAIR, { at: [0.038, 0.121, 0.1], rot: [0.2, 0, 0.24] })
      .solid(chamferBox(0.052, 0.013, 0.018, 0.004), HAIR, { at: [-0.038, 0.121, 0.1], rot: [0.2, 0, -0.24] })
      .solid(chamferBox(0.036, 0.014, 0.012, 0.003), EYE, { at: [0.037, 0.099, 0.09] })
      .solid(chamferBox(0.036, 0.014, 0.012, 0.003), EYE, { at: [-0.037, 0.099, 0.09] })
      .solid(chamferBox(0.006, 0.006, 0.005, 0.0015), '#8e979f', { at: [-0.033, 0.1, 0.0955] })
      // A blade of a nose, a clipped grey moustache, a thin hard mouth.
      .solid(sideProfile([[0, 0.058], [0.03, 0.006], [0.026, -0.006], [0, -0.008]], 0.03, 0.006), SKIN, { at: [0, 0.062, 0.088] })
      .solid(taperedPlate(0.092, 0.05, 0.024, 0.026, 0.007), HAIR, { at: [0, 0.04, 0.094], rot: [-0.1, 0, 0] })
      .solid(chamferBox(0.05, 0.007, 0.01, 0.002), SKIN_DARK, { at: [0, 0.021, 0.091] })
      // Cropped grey hair showing under the cap, behind the ears.
      .solid(limb(0.097, 0.09, 0.07, 1.1), HAIR, { at: [0, 0.16, -0.03] })
      // The cap: a deep band, a tall front and the flared crown.
      .solid(new THREE.CylinderGeometry(0.106, 0.103, 0.05, 14), CAP_BAND, { at: [0, 0.166, -0.004] })
      .solid(taperedPlate(0.15, 0.17, 0.07, 0.07, 0.02), CAP_NAVY, { at: [0, 0.212, 0.058], rot: [0.26, 0, 0] })
      .solid(capCrown(), CAP_NAVY, { at: [0, 0.232, -0.002] });

    const gloss = new ModelBuilder()
      // The glossy peak, tipped down over his eyes, with a bound edge.
      .solid(new THREE.CylinderGeometry(0.108, 0.112, 0.009, 12, 1, false, -Math.PI / 2, Math.PI), VISOR, {
        at: [0, 0.147, 0.05],
        rot: [0.34, 0, 0],
        scale: [1, 1, 0.84],
      })
      .solid(new THREE.TorusGeometry(0.108, 0.0045, 4, 12, Math.PI), VISOR, { at: [0, 0.143, 0.05], rot: [Math.PI / 2 + 0.34, 0, 0], scale: [1, 0.84, 1] })
      // Gold piping round the top of the band, the chin cord across the front, and its two buttons.
      .solid(new THREE.CylinderGeometry(0.1085, 0.1085, 0.008, 14), BRASS, { at: [0, 0.19, -0.004] })
      .cyl(0.0065, 0.0065, 0.17, 6, BRASS, { at: [0, 0.153, 0.094], rot: [0, 0, Math.PI / 2] })
      .cyl(0.0065, 0.0065, 0.17, 6, BRASS_DARK, { at: [0, 0.164, 0.097], rot: [0, 0, Math.PI / 2] })
      .cyl(0.011, 0.011, 0.01, 8, BRASS_BRIGHT, { at: [0.097, 0.158, 0.04], rot: [0, 0, Math.PI / 2] })
      .cyl(0.011, 0.011, 0.01, 8, BRASS_BRIGHT, { at: [-0.097, 0.158, 0.04], rot: [0, 0, Math.PI / 2] })
      // The crest's brass wreath and wings; the emblem itself glows.
      .solid(taperedPlate(0.036, 0.074, 0.062, 0.01, 0.004), BRASS, { at: [0, 0.212, 0.103], rot: [0.26, 0, 0] })
      .solid(taperedPlate(0.02, 0.05, 0.02, 0.008, 0.003), BRASS_DARK, { at: [0.038, 0.224, 0.1], rot: [0.26, 0, -0.5] })
      .solid(taperedPlate(0.02, 0.05, 0.02, 0.008, 0.003), BRASS_DARK, { at: [-0.038, 0.224, 0.1], rot: [0.26, 0, 0.5] })
      // The tactical monocle over his left eye, its arm, and the earpiece with a stub of a boom.
      .solid(new THREE.CylinderGeometry(0.021, 0.021, 0.008, 8), EYE, { at: [0.039, 0.099, 0.103], rot: [Math.PI / 2, 0, 0] })
      .solid(new THREE.TorusGeometry(0.022, 0.0045, 4, 8), STEEL, { at: [0.039, 0.099, 0.105] })
      .solid(chamferBox(0.007, 0.008, 0.1, 0.002), GUNMETAL, { at: [0.076, 0.101, 0.058], rot: [0, 0.26, 0] })
      .solid(chamferBox(0.022, 0.052, 0.04, 0.007), GUNMETAL, { at: [0.094, 0.087, -0.006] })
      .solid(chamferBox(0.008, 0.008, 0.06, 0.002), GUNMETAL, { at: [0.098, 0.066, 0.02], rot: [0.5, 0.2, 0] });

    // The crest: a small bright diamond and bar on the wreath.
    const glow = new ModelBuilder()
      .glow(new THREE.OctahedronGeometry(0.017, 0), BADGE, 2.2, { at: [0, 0.217, 0.11], rot: [0.26, 0, 0], scale: [1, 1.35, 0.3] })
      .glow(new THREE.BoxGeometry(0.03, 0.006, 0.004), BADGE, 2.2, { at: [0, 0.192, 0.1035], rot: [0.26, 0, 0] });

    this.skin(this.head, cloth, gloss);
    this.head.add(this.materials.group(glow));

    // The earpiece's comm light has its own material: it pulses, flickers in a panic and goes out when he dies.
    const led = new THREE.Mesh(new THREE.OctahedronGeometry(0.0075, 0), this.ledMat);
    led.position.set(0.107, 0.1, -0.002);
    this.head.add(led);
  }

  // ---- Animation -------------------------------------------------------------------------------------------------

  /** Advances procedural limb/head/coat/seated-control-stick animations. Zero per-frame allocations. */
  update(dt: number, state: CommanderOfficerAnimState): void {
    const d = dt > 0 ? Math.min(dt, 0.1) : 0;
    this.t += d;
    const t = this.t;
    const a = this.tgt;
    const pose = state.pose;
    const yaw = clamp(state.lookYaw ?? 0, -1.2, 1.2);
    const pitch = clamp(state.lookPitch ?? 0, -0.6, 0.6);
    let rate = 10;
    let flapRate = 6;
    let breath = Math.sin(t * 1.55);

    switch (pose) {
      case 'idle': {
        rest(a);
        this.inSeat = false;
        setArm(a, ARM_L, ARM_BEHIND_BACK);
        setArm(a, ARM_R, ARM_BEHIND_BACK);
        a[ARM_R + 3] -= 0.1;
        a[SPINE_RX] = -0.045 - breath * 0.012;
        a[BODY_RZ] = Math.sin(t * 0.47) * 0.012;
        a[LEG_L + 1] = 0.085;
        a[LEG_R + 1] = -0.085;
        // A slow scan of the room, and the chin kept up.
        a[HEAD_RY] = yaw + Math.sin(t * 0.36) * 0.2 + Math.sin(t * 0.83 + 1.3) * 0.05;
        a[HEAD_RX] = -pitch - 0.05 + Math.sin(t * 0.52) * 0.02;
        a[FLAP_BL] += Math.sin(t * 0.9) * 0.012;
        a[FLAP_BR] += Math.sin(t * 0.9 + 0.8) * 0.012;
        a[LED] = 0.8 + 0.2 * Math.sin(t * 3.1);
        break;
      }
      case 'point': {
        rest(a);
        this.inSeat = false;
        setArm(a, ARM_L, ARM_ON_BELT);
        setArm(a, ARM_R, ARM_POINT);
        // The arm is held dead level, with the least tremor of emphasis.
        a[ARM_R] += Math.sin(t * 5.2) * 0.012 - pitch * 0.5;
        a[ARM_R + 1] += yaw * 0.5;
        a[SPINE_RX] = 0.05 - breath * 0.008;
        a[SPINE_RY] = 0.14;
        a[BODY_RX] = 0.03;
        a[LEG_L + 1] = 0.1;
        a[LEG_R + 1] = -0.1;
        a[LEG_R] = -0.08;
        a[LEG_L] = 0.06;
        a[HEAD_RY] = yaw - 0.14;
        a[HEAD_RX] = -pitch + 0.06;
        flapsFollowLegs(a, 0);
        a[LED] = 0.8 + 0.2 * Math.sin(t * 3.1);
        rate = 12;
        break;
      }
      case 'walk': {
        rest(a);
        this.inSeat = false;
        const speed = Math.max(0, state.walkSpeed ?? 1.6);
        // A brisk stride covers about 1.5 m in two steps; cadence follows speed, the swing grows with it and tops out.
        this.stride = (this.stride + d * TAU * (speed / 1.5)) % TAU;
        const p = this.stride;
        const amp = clamp(speed / 1.6, 0, 1.25);
        const sin = Math.sin(p);
        const cos = Math.cos(p);
        a[LEG_L] = -0.47 * amp * sin + 0.04;
        a[LEG_R] = 0.47 * amp * sin + 0.04;
        // The knee folds as the leg comes through, and the boot is thrown out straight ahead of the heel strike.
        a[LEG_L + 2] = amp * (0.12 + 1.0 * Math.max(0, cos) ** 1.4);
        a[LEG_R + 2] = amp * (0.12 + 1.0 * Math.max(0, -cos) ** 1.4);
        a[LEG_L + 3] = amp * (0.2 * sin - 0.12 * Math.max(0, cos));
        a[LEG_R + 3] = amp * (-0.2 * sin - 0.12 * Math.max(0, -cos));
        a[HIP_Y] = STAND_HIP_Y - 0.022 * amp + 0.016 * amp * Math.cos(p * 2);
        a[BODY_RX] = 0.045 * amp;
        a[BODY_RY] = -0.07 * amp * sin;
        a[BODY_RZ] = 0.02 * amp * cos;
        a[SPINE_RY] = 0.2 * amp * sin;
        a[SPINE_RX] = -0.03;
        // Arms straight and swung from the shoulder, against the legs.
        a[ARM_L] = 0.1 + 0.52 * amp * sin;
        a[ARM_R] = 0.1 - 0.52 * amp * sin;
        a[ARM_L + 3] = -0.2 - 0.22 * amp * Math.max(0, -sin);
        a[ARM_R + 3] = -0.2 - 0.22 * amp * Math.max(0, sin);
        a[HEAD_RY] = yaw - 0.13 * amp * sin;
        a[HEAD_RX] = -pitch - 0.05;
        flapsFollowLegs(a, 0.1 * amp);
        a[FLAP_BL] += 0.05 * amp * Math.sin(p * 2 + 0.6);
        a[FLAP_BR] += 0.05 * amp * Math.sin(p * 2 + 2.1);
        a[LED] = 0.8 + 0.2 * Math.sin(t * 3.1);
        rate = 22;
        flapRate = 9;
        break;
      }
      case 'climb': {
        const c = clamp(state.climbProgress ?? 0);
        this.inSeat = c >= CLIMB_SIT_AT;
        if (c < CLIMB_SIT_AT) {
          climbRungs(a, c / CLIMB_SIT_AT);
        } else {
          // Off the last rung: knees through the hatch, down onto the seat, hands from the rails to the sticks.
          const v = (c - CLIMB_SIT_AT) / (1 - CLIMB_SIT_AT);
          const k = smoothstep(0, 1, v);
          const arc = Math.sin(v * Math.PI);
          climbRungs(this.tmp, 1);
          seatedPose(a);
          const legs = smoothstep(0, 0.7, v);
          const hands = smoothstep(0.45, 1, v);
          for (let i = 0; i < JOINTS; i++) {
            const w = i >= LEG_L && i < FLAP_FL ? legs : i >= ARM_L && i < LEG_L ? hands : i >= FLAP_FL && i !== LED ? legs : k;
            a[i] = lerp(this.tmp[i]!, a[i]!, w);
          }
          a[BODY_RX] -= 0.2 * arc;
          a[SPINE_RX] += 0.16 * arc;
          a[LEG_L] -= 0.22 * arc;
          a[LEG_R] -= 0.22 * arc;
          a[HEAD_RX] += 0.2 * arc;
        }
        a[HEAD_RY] += yaw * 0.5;
        a[HEAD_RX] -= pitch * 0.5;
        rate = 16;
        flapRate = 12;
        break;
      }
      case 'seated': {
        seatedPose(a);
        this.inSeat = true;
        // Small, unhurried work on the sticks: one eased forward as the other comes back.
        const steer = Math.sin(t * 1.25) * 0.6 + Math.sin(t * 2.9 + 0.7) * 0.4;
        const trim = Math.sin(t * 0.8 + 2.1);
        a[ARM_L] += 0.06 * steer;
        a[ARM_L + 3] += 0.1 * steer;
        a[ARM_R] -= 0.06 * steer;
        a[ARM_R + 3] -= 0.1 * steer;
        a[ARM_L + 4] += 0.1 * trim;
        a[ARM_R + 4] -= 0.1 * trim;
        a[SPINE_RX] += -breath * 0.01;
        a[SPINE_RZ] = 0.015 * steer;
        a[HEAD_RY] = yaw + Math.sin(t * 0.41) * 0.1;
        a[HEAD_RX] = -pitch + 0.02;
        a[LED] = 0.8 + 0.2 * Math.sin(t * 3.1);
        rate = 12;
        flapRate = 12;
        break;
      }
      case 'eject': {
        // Release the sticks, fling the arms wide, then fold over the knees before contact.
        seatedPose(a);
        this.inSeat = false;
        const u = state.flightProgress ?? 0;
        const tuck = smoothstep(0.42, 0.95, u);
        a[SPINE_RX] = lerp(-0.32, 0.59, tuck);
        a[HEAD_RX] = lerp(-0.2, 0.45, tuck);
        a[SPINE_RZ] = 0.17 * Math.sin(Math.PI * u);
        for (const arm of [ARM_L, ARM_R]) {
          const side = arm === ARM_L ? 1 : -1;
          a[arm] = lerp(-0.4, -1.45, tuck);
          a[arm + 2] = side * lerp(1.38, 0.3, tuck);
          a[arm + 3] = lerp(-0.4, -1.98, tuck);
        }
        a[LEG_L] = lerp(-0.54, -1.65, tuck);
        a[LEG_R] = lerp(-1.1, -1.65, tuck);
        a[LEG_L + 2] = a[LEG_R + 2] = lerp(0.85, 2.15, tuck);
        rate = 22;
        break;
      }
      case 'panic': {
        seatedPose(a);
        this.inSeat = true;
        breath = Math.sin(t * 6.5);
        // Both sticks hauled at once, out of time with each other, the whole man thrown about by it.
        const yankL = Math.sin(t * 11.3);
        const yankR = Math.sin(t * 13.7 + 1.1);
        a[ARM_L] += 0.3 * yankL - 0.08;
        a[ARM_L + 3] += 0.42 * yankL;
        a[ARM_L + 2] += 0.14 * Math.sin(t * 7.1);
        a[ARM_R] += 0.3 * yankR - 0.08;
        a[ARM_R + 3] += 0.42 * yankR;
        a[ARM_R + 2] -= 0.14 * Math.sin(t * 8.3 + 0.5);
        a[ARM_L + 4] += 0.3 * yankL;
        a[ARM_R + 4] += 0.3 * yankR;
        a[SPINE_RX] = 0.2 + 0.07 * yankL - breath * 0.02;
        a[SPINE_RZ] = 0.07 * Math.sin(t * 5.3);
        a[SPINE_RY] = 0.09 * Math.sin(t * 6.7 + 0.4);
        a[HIP_Z] = 0.012 * Math.sin(t * 9.1);
        // The head snaps from one thing to the next and holds a moment on each.
        const dart = Math.sin(t * 2.7) + Math.sin(t * 6.1 + 0.9) > 0 ? 1 : -1;
        const dip = Math.sin(t * 3.9 + 2.0) > 0.35 ? 1 : 0;
        a[HEAD_RY] = clamp(yaw + dart * 0.62 + 0.05 * Math.sin(t * 17), -1.3, 1.3);
        a[HEAD_RX] = -pitch + 0.3 * dip - 0.1 + 0.04 * Math.sin(t * 19);
        a[HEAD_RZ] = dart * 0.08;
        a[LEG_L + 2] += 0.12 * Math.max(0, Math.sin(t * 8.9));
        a[LEG_R + 2] += 0.12 * Math.max(0, Math.sin(t * 7.3 + 1.7));
        a[LED] = Math.sin(t * 23) > 0 ? 1.5 : 0.15;
        rate = 20;
        flapRate = 12;
        break;
      }
      case 'dead': {
        if (this.inSeat) {
          // Slumped over the sticks, hands fallen off them between his knees.
          seatedPose(a);
          a[SPINE_RX] = 0.62;
          a[SPINE_RZ] = 0.13;
          a[SPINE_RY] = -0.1;
          a[HEAD_RX] = 0.66;
          a[HEAD_RZ] = 0.2;
          a[HEAD_RY] = 0.16;
          setArm(a, ARM_L, ARM_LIMP);
          setArm(a, ARM_R, ARM_LIMP);
          a[ARM_R] = -0.62;
          a[ARM_R + 3] = -0.1;
          a[LEG_L + 1] = 0.26;
          a[LEG_R + 1] = -0.2;
          a[LEG_L + 2] = 1.12;
        } else {
          // Face down on the floor, one arm thrown out ahead, a knee drawn up.
          rest(a);
          a[HIP_Y] = 0.135;
          a[HIP_Z] = -0.5;
          a[BODY_RX] = 1.5;
          a[BODY_RY] = 0.06;
          a[SPINE_RX] = 0.05;
          a[SPINE_RY] = 0.16;
          a[HEAD_RY] = 0.95;
          a[HEAD_RX] = -0.22;
          setArm(a, ARM_L, ARM_FLUNG_AHEAD);
          setArm(a, ARM_R, ARM_FALLEN_BESIDE);
          a[LEG_L] = 0.04;
          a[LEG_L + 1] = 0.16;
          a[LEG_L + 2] = 0.08;
          a[LEG_L + 3] = 0.75;
          a[LEG_R] = 0.02;
          a[LEG_R + 1] = -0.42;
          a[LEG_R + 2] = 0.2;
          a[LEG_R + 3] = 0.75;
          a[FLAP_FL] = a[FLAP_FR] = -0.02;
          a[FLAP_BL] = 0.1;
          a[FLAP_BR] = 0.16;
        }
        a[LED] = 0.03;
        breath = 0;
        rate = 5.5;
        flapRate = 5;
        break;
      }
    }

    const cur = this.cur;
    if (!this.started) {
      cur.set(a);
      this.started = true;
    } else {
      for (let i = 0; i < JOINTS; i++) {
        // The coat is heavier than he is: it lags, which is what makes it trail and swing.
        cur[i] = damp(cur[i]!, a[i]!, i >= FLAP_FL && i < LED ? flapRate : rate, d);
      }
    }

    const seated = pose === 'seated' || pose === 'panic';
    this.jolt = damp(this.jolt, seated ? clamp(state.jolt ?? 0) : 0, 30, d);
    this.apply(breath, this.jolt);
  }

  /** Writes the blended joints to the rig. A jolt throws him back into the seat, and his head forward after it. */
  private apply(breath: number, jolt: number): void {
    const c = this.cur;
    const shake = jolt > 0.001 ? Math.sin(this.t * 61) * jolt : 0;
    this.hips.position.set(shake * 0.004, c[HIP_Y]! + shake * 0.006, c[HIP_Z]! - 0.028 * jolt);
    this.hips.rotation.set(c[BODY_RX]!, c[BODY_RY]!, c[BODY_RZ]!);
    this.spine.rotation.set(c[SPINE_RX]! - 0.11 * jolt, c[SPINE_RY]!, c[SPINE_RZ]! + shake * 0.02);
    this.spine.scale.set(1, 1, 1 + 0.014 * breath);
    this.head.rotation.set(c[HEAD_RX]! + 0.2 * jolt, c[HEAD_RY]!, c[HEAD_RZ]! - shake * 0.05);

    this.shoulderL.rotation.set(c[ARM_L]! + 0.07 * jolt, c[ARM_L + 1]!, c[ARM_L + 2]! + 0.09 * jolt);
    this.elbowL.rotation.x = c[ARM_L + 3]! - 0.16 * jolt;
    this.wristL.rotation.x = c[ARM_L + 4]!;
    this.shoulderR.rotation.set(c[ARM_R]! + 0.07 * jolt, c[ARM_R + 1]!, c[ARM_R + 2]! - 0.09 * jolt);
    this.elbowR.rotation.x = c[ARM_R + 3]! - 0.16 * jolt;
    this.wristR.rotation.x = c[ARM_R + 4]!;

    this.legL.rotation.set(c[LEG_L]!, 0, c[LEG_L + 1]!);
    this.kneeL.rotation.x = c[LEG_L + 2]!;
    this.ankleL.rotation.x = c[LEG_L + 3]!;
    this.legR.rotation.set(c[LEG_R]!, 0, c[LEG_R + 1]!);
    this.kneeR.rotation.x = c[LEG_R + 2]!;
    this.ankleR.rotation.x = c[LEG_R + 3]!;

    this.flapFL.rotation.x = c[FLAP_FL]!;
    this.flapFR.rotation.x = c[FLAP_FR]!;
    this.flapBL.rotation.x = c[FLAP_BL]!;
    this.flapBR.rotation.x = c[FLAP_BR]!;
    this.flapFL.scale.y = this.flapFR.scale.y = c[FLAP_F_LEN]!;
    this.flapBL.scale.y = this.flapBR.scale.y = c[FLAP_B_LEN]!;

    this.ledMat.color.copy(this.ledColor).multiplyScalar(Math.max(0, c[LED]!));
  }

  /** World-space position of the Commander's head/cap center. */
  getHeadWorldPos(out: THREE.Vector3): THREE.Vector3 {
    this.head.updateWorldMatrix(true, false);
    return out.set(0, HEAD_CENTER_Y, 0).applyMatrix4(this.head.matrixWorld);
  }

  /** Removes from scene if attached and disposes custom geometries/materials created by this model. */
  dispose(): void {
    this.root.removeFromParent();
    for (const o of this.highlightMeshes) (o as THREE.Mesh).geometry.dispose();
    this.highlightMeshes.length = 0;
    this.cloth.dispose();
    this.gloss.dispose();
    this.ledMat.dispose();
  }
}
