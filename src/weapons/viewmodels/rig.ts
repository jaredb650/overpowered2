/**
 * The first-person rig. WeaponSystem drives it through ViewmodelRig and it never changes game state.
 *
 * Each frame on player time: read the player's motion, step the springs, compose the gun's view-space pose from its
 * layers, let the weapon's clip move parts and queue hand targets, then solve both arms against the result.
 */
import * as THREE from 'three';
import { BAYONET } from '../bayonetData';
import { isBlunt } from '../mattock';
import { clamp, damp, lerp, mulberry32, smoothstep, wrapAngle } from '../../core/math';
import { DevFlags } from '../../core/devflags';
import { Gore4 } from '../../core/gore4';
import { Gore5 } from '../../core/gore5';
import { Gore6 } from '../../core/gore6';
import { GearResponse } from './gearResponse';
import { GearDeflect } from './gearDeflect';
import { GearResidue } from './gearResidue';
import { bakeSkids } from './gearSkid';
import { bakeCover } from './gearSurface';
import { enqueueIdle } from '../../core/idleBudget';
import { CG, type Ctx, type DamageInfo, type MovePose, type RayHit } from '../../core/contracts';
import type { CallInId, DamageResult, EnemyInstance, KickMove, KillEvent, ModId, PerkId, PowerupId, ReloadMeta, SwordLoad, SwordMove, ViewmodelRig, WeaponId } from '../../core/gameplay';
import { Arm } from './arms';
import { inQuad, outBack, outCubic } from './curves';
import { Anim, HandCtl, ironsUp, movedSight, type BladeContact, type ModLook, type Tuple3, type ViewDef } from './def';
import { Kit } from './kit/kit';
import { VmMaterials } from './kit/materials';
import { BloodCoat, clearByte, closeness, killBlood, reachByte, VmBloodTuning } from './blood';
import type { Model } from './kit/model';
import { buildDef, buildOffhand, VIEW_DEF_IDS, type OffhandSet } from './models';
import { LamBeams, ROCKET_LAM_RANGE, type LaserCast } from './lam';
import { ROCKET_LASER } from '../laser';
import { claymoreFlipCues } from '../melee/claymoreFlip';
import { Legs } from './legs';
import { Offhand, leftGunAway } from './offhand';
import { ExecHands } from './execution';
import { applyKatanaIaido, resetKatanaIaido, type KatanaIaidoView, type KatanaMotion, type MoveHand } from './katanaIaido';
import { BodyView } from './bodyView';
import { restScreens } from './rest';
import { HANDS } from './poses';
import { Spring, Spring3 } from './spring';
import { StabPivot } from './stabPivot';

/**
 * Shoulders sit well under the frustum and out to the sides, not where a body would put them. The arms are shorter
 * than the reach most poses ask for, and a true shoulder would slide the whole limb up past the eye as a huge sleeve.
 * From down here an arm always enters from a bottom corner of the screen.
 */
export const SHOULDER_R = new THREE.Vector3(0.42, -0.62, -0.02);
export const SHOULDER_L = new THREE.Vector3(-0.44, -0.62, -0.02);
const armOrigin = new THREE.Vector3();
const forearmLine = new THREE.Vector3();

/** Arm.solve takes a weighted elbow-to-wrist direction. Follow the final wrist rotation,
 * including view sway, so the elbow can rise level with the fist on a hook. */
function forearmTarget(q: THREE.Quaternion, weight: number): THREE.Vector3 | null {
  return weight > 0 ? forearmLine.set(0, 0, -weight).applyQuaternion(q) : null;
}

/**
 * As the hilt rises overhead, let the elbows come out to the sides. With the low anchors the forearms
 * would cross the sight line even with both fists above the screen. Follow the actual hilt height so
 * a direction change or early release brings the arms down with the sword.
 */
export function bladeShoulder(base: THREE.Vector3, height: number, out: THREE.Vector3): THREE.Vector3 {
  if (height <= 0.035) return base;
  const lift = THREE.MathUtils.smoothstep(height, 0.035, 0.325);
  return out.set(Math.sign(base.x) * 0.52, 0.34, 0.04).lerp(base, 1 - lift);
}

function shoulderTarget(base: THREE.Vector3, bladeHeight: number, lift: number): THREE.Vector3 {
  if (lift <= 0) return bladeShoulder(base, bladeHeight, armOrigin);
  armOrigin.copy(base).y += lift;
  return armOrigin;
}

const POLE_R = new THREE.Vector3(0.75, -0.7, 0.1);
const POLE_L = new THREE.Vector3(-0.55, -0.85, 0.1);

/** Bring-up offset at the bottom of a draw. */
const DRAW_Y = -0.34;
const DRAW_Z = 0.08;
const DRAW_PITCH = -1.0;
const DRAW_ROLL = 0.35;

/**
 * The view scene has no shadow receivers: PCF on a quarter of the screen would cost more than it shows. Instead the eye
 * itself samples the sky: a few rays toward the moon each second decide how much of the moon reaches the gun.
 */
const MOON_RAY_INTERVAL = 1 / 20;
const MOON_REACH = 240;
const MOON_FLOOR = 0.03;
/** Ray origins around the eye, so the gun fades through a doorway instead of switching. */
const MOON_PROBES: readonly (readonly [number, number, number])[] = [[0, 0, 0], [0.5, 0.1, -0.4], [-0.5, 0.1, -0.4], [0, 0.35, 0.3]];
/**
 * A dim light fixed to the view, so a dark gun keeps its shape in the darkest corridor. It stays on in the moon too: the
 * moon is often in front of the player, and then it lights only the faces of the gun that nobody can see.
 */
const FILL_MOONLIT = 1.0;
const FILL_DARK = 1.5;

/** Call-ins and the device that goes with them; progression's targeting state drives this. */
const DEVICE: Record<CallInId, 'walkie' | 'designator'> = {
  airstrike: 'walkie', warthog: 'walkie', doorGunner: 'walkie', attackChopper: 'walkie', orbital: 'designator', ac130: 'walkie', blackSun: 'designator', nuke: 'designator',
  sentry: 'designator', frame: 'walkie',
};

const _p = new THREE.Vector3();
/**
 * The weapon light's beam: a 23 degree half-cone with a soft edge, out to 30 m. Falling off as 1/d, not 1/d^2: at 1/d^2 enough to
 * light a dark room 10 m off burnt out a desk 1.5 m off in a lit one (tools/scripts/light-live.mjs).
 */
const TORCH_BEAM = { color: 0xfff1dc, candela: 140, decay: 1, range: 30, cone: 0.4, soft: 0.6 } as const;
const _smart = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
/** Socket names of a gun's barrels after the first, which is `muzzle`. */
const BARRELS: readonly string[] = ['muzzle', 'muzzle1', 'muzzle2', 'muzzle3', 'muzzle4', 'muzzle5'];
/** Aim past which a magnified optic's `inner` part is hidden (ModLook.inner). */
const INNER_AT = 0.85;
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();
const _pos = new THREE.Vector3();
const _rot = new THREE.Vector3();
const _eu = new THREE.Euler(0, 0, 0, 'YXZ');
const _gunEuler = new THREE.Euler();
const _moonFrom = new THREE.Vector3();
const _c = new THREE.Vector3();
const _qc = new THREE.Quaternion();
const _one = new THREE.Vector3(1, 1, 1);
const _bd = new THREE.Vector3();
const _be = new THREE.Vector3();
const _bq = new THREE.Quaternion();
const _bm = new THREE.Matrix4();
const _bi = new THREE.Matrix4();
/** The hand bone of an `Arm` (arms.ts `B.hand`): what a glove's blood is measured against. */
const HAND_BONE = 3;

/**
 * Writes `aBlood` for a weapon, measured with its parts at rest, so a slide or a magazine keeps its share of the blood
 * wherever a clip carries it. `x`: a vertex's place along the weapon (blood.ts `reachByte`), mod parts counted, shown or not.
 * `y`: 0 near any point the gun is aimed by (its own sights and every sight mod's), so blood never lands on a sight.
 */
function bakeReach(def: ViewDef, hard: THREE.Material): void {
  const model = def.model;
  model.resetParts();
  model.root.updateMatrixWorld(true);
  _bi.copy(model.root.matrixWorld).invert();
  const sights: Tuple3[] = [];
  const note = (p: Tuple3 | null | undefined) => { if (p) sights.push(p); };
  note(def.sight); note(def.rear); note(def.scopeEye); note(def.launcherSight?.sight);
  for (const look of Object.values(def.mods ?? {})) { note(look.sight); note(look.rear); }
  const meshes: THREE.Mesh[] = [];
  model.root.traverse(o => {
    const mesh = o as THREE.Mesh;
    if (mesh.isMesh && mesh.material === hard) meshes.push(mesh);
  });
  let back = -Infinity;
  let front = Infinity;
  const at: Float32Array[] = [];
  for (const mesh of meshes) {
    const pos = mesh.geometry.getAttribute('position');
    const arr = pos.array as ArrayLike<number>;
    const count = pos.count;
    _bm.multiplyMatrices(_bi, mesh.matrixWorld);
    const e = _bm.elements;
    const m0 = e[0]!, m1 = e[1]!, m2 = e[2]!;
    const m4 = e[4]!, m5 = e[5]!, m6 = e[6]!;
    const m8 = e[8]!, m9 = e[9]!, m10 = e[10]!;
    const m12 = e[12]!, m13 = e[13]!, m14 = e[14]!;
    const p = new Float32Array(count * 3);
    for (let i = 0, k = 0; i < count; i++, k += 3) {
      const vx = arr[k]!, vy = arr[k + 1]!, vz = arr[k + 2]!;
      const x = m0 * vx + m4 * vy + m8 * vz + m12;
      const y = m1 * vx + m5 * vy + m9 * vz + m13;
      const z = m2 * vx + m6 * vy + m10 * vz + m14;
      p[k] = x; p[k + 1] = y; p[k + 2] = z;
      if (z > back) back = z;
      if (z < front) front = z;
    }
    at.push(p);
  }
  const sightCount = sights.length;
  for (let k = 0; k < meshes.length; k++) {
    const mesh = meshes[k]!;
    const p = at[k]!;
    const n = p.length / 3;
    const reach = new Uint8Array(n * 2);
    for (let i = 0, j = 0, r = 0; i < n; i++, j += 3, r += 2) {
      const x = p[j]!, y = p[j + 1]!, z = p[j + 2]!;
      let near2 = Infinity;
      for (let si = 0; si < sightCount; si++) {
        const s = sights[si]!;
        const dx = x - s[0], dy = y - s[1], dz = z - s[2];
        const d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < near2) near2 = d2;
      }
      reach[r] = reachByte(z, back, front);
      reach[r + 1] = clearByte(Math.sqrt(near2));
    }
    mesh.geometry.setAttribute('aBlood', new THREE.BufferAttribute(reach, 2, true));
    if (Gore5.firstPerson && (mesh.parent === model.root || (Gore6.firstPerson && mesh.parent?.name === 'steel'))) {
      bakeSkids(mesh.geometry, false);
    } else if (Gore6.firstPerson) bakeCover(mesh.geometry, false);
  }
}
const _mInv = new THREE.Matrix4();
const _mHand = new THREE.Matrix4();
const _moonHit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };

/** Eye relief when a ViewDef gives a sight and no `relief`. */
const RELIEF = 0.2;
/** Radians a Gun Kata shot snaps a gun toward its man, at most: past it the tracer does the pointing. */
const KATA_SNAP = 0.55;
/** An akimbo reload: both guns go down off the screen over this share of it, stay down, and come back up over the last. */
const AK_DROP = 0.2;
/** The share of breathing, bob, look lag and body inertia a gun keeps when fully aimed. */
const ADS_SWAY = 0.2;

/** The share of a move's weapon pose that a working gun keeps. */
const MOVE_CALM = 0.2;

/**
 * The left hand's grip on a weapon in the hand-off is the right hand's, mirrored across the gun's centre plane. These nudge
 * it, in the gun's frame, on a weapon where the mirror lands the palm on something.
 */
const LEFT_GRIP: Partial<Record<string, readonly [number, number, number]>> = {};

/** Soft limit: linear near zero, flattening toward `limit`. */
const soft = (v: number, limit: number) => limit * Math.tanh(v / limit);

const VIEW_DEF_ID_SET = new Set<string>(VIEW_DEF_IDS);

export class Rig implements ViewmodelRig {
  private ctx!: Ctx;
  private kit!: Kit;
  readonly root = new THREE.Group();
  /** Main gun pivot. */
  private readonly gun = new THREE.Group();
  /** Left gun pivot, for akimbo. */
  private readonly gunL = new THREE.Group();
  private armR!: Arm;
  private armL!: Arm;
  /** Written by `resolveHand`. */
  private held = 0;
  private readonly defCache: Record<string, ViewDef> = {};
  private readonly readyDefs = new Set<string>();
  private defs: Record<string, ViewDef> = {};
  private idleWarmStarted = false;
  private idleWarmCursor = 0;
  private def: ViewDef | null = null;
  /**
   * A blade's drag after a contact (`contact`): the move's own clock runs on (`swingClock`, what ends it), and `a.swingP`
   * trails it by `swingLag`, which grows at `dragShare` speed for `dragLeft` seconds and then shrinks to nothing by the end.
   */
  private swingClock = 0;
  private swingLag = 0;
  private dragLeft = 0;
  private dragShare = 1;
  private defLeft: ViewDef | null = null;
  private offhand!: Offhand;
  /** Executions' two-hand layer (execution.ts): owns both arms, gun down, while a scene runs. */
  execHands!: ExecHands;
  mats!: VmMaterials;
  private readonly anchors: Record<string, THREE.Object3D> = {};

  readonly a = new Anim();
  readonly a2 = new Anim();

  // Timers.
  private drawLeft = 0;
  private drawSeconds = 1;
  private holsterW = 0;
  private holsterRate = 0;
  private holstered = false;
  private scoped = false;
  private scopeW = 0;
  /** Aim down sights, eased, as the weapon system sets it. */
  private aimW = 0;
  private aimingLauncher = false;
  private akimbo = false;
  private akimboW = 0;
  /** 0 to 1: how far down both guns are in an akimbo reload. */
  private akDrop = 0;
  /** 0 to 1: how far down the akimbo left gun is while the left hand does the off hand's work (offhand.ts `leftGunAway`). */
  private leftAway = 0;
  private reloadLeft = 0;

  // Springs.
  private readonly recoilP = new Spring3(50, 0.6);
  private readonly recoilR = new Spring3(50, 0.6);
  private readonly recoilLP = new Spring3(50, 0.6);
  private readonly recoilLR = new Spring3(50, 0.6);
  /** Mouse-look lag. */
  private readonly lookR = new Spring3(15, 0.62);
  private readonly lookP = new Spring3(13, 0.6);
  /** Body inertia: strafing, jumping, landing. */
  private readonly moveP = new Spring3(11, 0.5);
  private readonly moveR = new Spring3(10, 0.55);
  /** Settles the gun when a draw ends. */
  private readonly settle = new Spring(26, 0.42);

  // Motion samples.
  private lastYaw = 0;
  private lastPitch = 0;
  private bobW = 0;
  private runW = 0;
  private fastW = 0;
  private slideW = 0;
  private wallW = 0;
  private wallSide = 0;
  private slamW = 0;
  private airW = 0;
  /** The player's body layer for this frame, or null where the player is a stand-in. See src/player/moveAnim.ts. */
  private move: MovePose | null = null;
  /** How much of a move's weapon pose shows. It drops while the gun is working, so a shot is never fired from a dipped gun. */
  private moveCalm = 1;
  /** How free the left hand is to leave the weapon for a ledge or a wall. */
  private handFree = 1;
  private readonly moveHand = new HandCtl();
  /** How free the gun is to pass to the left hand: a reload, a swing, a draw, akimbo or a device in the hand take it back. */
  private swapFree = 1;
  /** How far the gun is in the left hand this frame, and the sign that mirrors a side-to-side term with it: 1 to -1. */
  private swapW = 0;
  private gunSide = 1;
  private readonly swapHand = new HandCtl();
  private readonly wallHand = new HandCtl();
  /** The body's holds in the world, as the arms' camera sees them, and the wrists a move wants this frame. */
  private readonly bodyView = new BodyView();
  private readonly onL: MoveHand = { p: new THREE.Vector3(), q: new THREE.Quaternion(), curl: 0 };
  private readonly onR: MoveHand = { p: new THREE.Vector3(), q: new THREE.Quaternion(), curl: 0 };
  private legs!: Legs;
  /** Each gun's rotation as composed this frame, which `settleMuzzle` needs to take a move back out of it. */
  private readonly gunRot = new THREE.Vector3();
  private readonly gunLRot = new THREE.Vector3();
  /** Where the eye and look were on this frame's rig update; muzzle() uses them to correct a stale camera. */
  private readonly eyeAtUpdate = new THREE.Vector3();
  private yawAtUpdate = 0;
  private pitchAtUpdate = 0;

  // Light on the gun.
  private viewMoon: THREE.DirectionalLight | null = null;
  private moonIntensity = 0;
  private readonly moonDir = new THREE.Vector3();
  private readonly fill = new THREE.DirectionalLight(0xc6d0e2, FILL_DARK);
  private moonVis = 1;
  private moonOpen = 1;
  private moonTarget = 1;
  private moonProbe = 0;
  private moonProbesLeft = MOON_PROBES.length;
  private moonClock = 0;
  private readonly moonLastEye = new THREE.Vector3(Infinity, Infinity, Infinity);
  private lookCacheVer = -1;
  private readonly lookCache = new Map<ViewDef, { sight?: ModLook; muzzle?: ModLook; flip?: ModLook; laser?: ModLook; spinScale?: ModLook; sightAt?: Tuple3 }>();
  /**
   * The weapon light's beam (weapons/mods.ts LIGHT_GUNS): one spotlight made at boot and kept in the world, dark while no fitted
   * light is in hand. Adding or taking away a light recompiles every lit shader; a dark one costs a skipped branch (patch.ts).
   */
  private readonly torch = new THREE.SpotLight(TORCH_BEAM.color, 0, TORCH_BEAM.range, TORCH_BEAM.cone, TORCH_BEAM.soft, TORCH_BEAM.decay);
  /** A fitted laser module's beams and dot (lam.ts), and the one ray a frame it costs: down the camera's centre, walls then men. */
  private readonly lam = new LamBeams();
  /** 0 = crosshair-locked laser; 1 = bore-following laser during reloads, draws, holsters, and off-axis gun animations. */
  private lamFree = 0;
  private readonly lamCast: LaserCast = (from, dir, max, out) => {
    const wall = this.ctx.physics.raycastInto(from, dir, max, CG.World, out) === true;
    const man = this.ctx.enemies?.raycast(from, dir, wall ? out.distance : max);
    if (!man) return wall;
    out.point.copy(man.point);
    out.normal.copy(man.normal);
    out.distance = man.distance;
    return true;
  };

  // Perk looks.
  private perkHeat = 0;
  private perkHeatOn = false;
  private rage = 0;
  private rageOn = false;
  private frost = 0;
  private frostLeft = 0;

  // Blood on the weapon and the hands (blood.ts): a coat per gun, kept while it is put away, and one per glove.
  private readonly coats = new Map<string, BloodCoat>();
  private readonly handCoats: readonly [BloodCoat, BloodCoat] = [new BloodCoat(), new BloodCoat()];
  /** Player time since the rig was made: what the blood dries by. */
  private bloodClock = 0;
  private readonly response = Gore4.firstPerson ? new GearResponse() : undefined;
  private gear?: GearResidue;
  readonly gearDeflect = Gore6.deflect ? new GearDeflect() : undefined;
  private nextSpray = 0;
  private readonly sprayRandom = mulberry32(0xb10d);
  /** Active katana Iaido pose view when sheathed/drawing/dash-slashing/flicking/sheathing. */
  private iaidoView: KatanaIaidoView | null = null;
  // Interrupting the flick hands the blade straight to a normal attack.
  private flickReturn = 0;
  private readonly flickRoot = new THREE.Vector3();
  private readonly flickQ = new THREE.Quaternion();
  private readonly flickLeft = new THREE.Vector3();
  private readonly flickLeftQ = new THREE.Quaternion();
  /** Reused snapshot of rig motion, MoveAnim and Offhand passed into `applyKatanaIaido` (zero per-frame allocations). */
  private readonly iaidoMotion: KatanaMotion = {
    dt: 0, time: 0, stridePhase: 0, bobW: 0, runW: 0, fastW: 0, slideW: 0, wallW: 0, wallSide: 0, slamW: 0, airW: 0,
    kickDip: 0, lookPx: 0, lookPy: 0, lookRx: 0, lookRy: 0, lookRz: 0, movePx: 0, movePy: 0, movePz: 0, moveRx: 0,
    moveRy: 0, moveRz: 0, moveCalm: 1, handFree: 1, swapFree: 1, swapW: 0, move: null, offhandW: 0,
    offhandPos: new THREE.Vector3(), offhandQuat: new THREE.Quaternion(), offhandPose: HANDS.relaxed, offhandTrigger: 0,
  };
  /** Accelerated clock for katana ExecHands during Knee Flurry (realDt * FLURRY_SPEED). */
  private flurryClock = 0;

  private lastMag = -1;
  private lastReserve = -1;
  private lastMagLeft = -1;
  private lastBucket = -1;
  /** The fit (`Weapons.fittedVersion`) and the studio's screen drawings (`restScreens`) the side screen was last drawn at. */
  private lastFit = -1;
  private lastRest = -1;
  private lastWrist = '';
  private wristClock = 0;
  private lastGrenades = -1;
  private unsub: (() => void)[] = [];

  async init(ctx: Ctx): Promise<void> {
    this.ctx = ctx;
    const { render } = ctx;
    this.mats = new VmMaterials(render.materials);
    const kit = new Kit(this.mats);
    this.kit = kit;
    this.root.name = 'viewmodels';
    this.root.add(this.gun, this.gunL);

    this.defs = new Proxy(this.defCache, {
      get: (target, prop, receiver) => {
        if (typeof prop === 'string' && VIEW_DEF_ID_SET.has(prop)) {
          return this.ensureDef(prop);
        }
        return Reflect.get(target, prop, receiver);
      },
      has: (target, prop) => (typeof prop === 'string' && VIEW_DEF_ID_SET.has(prop)) || Reflect.has(target, prop),
      ownKeys: () => [...VIEW_DEF_IDS],
      getOwnPropertyDescriptor: (target, prop) => {
        if (typeof prop === 'string' && VIEW_DEF_ID_SET.has(prop)) {
          return { enumerable: true, configurable: true, writable: true, value: target[prop] ?? this.ensureDef(prop) };
        }
        return Reflect.getOwnPropertyDescriptor(target, prop);
      },
    });
    this.ensureDef('smg');

    this.armR = new Arm(kit, 1);
    this.armL = new Arm(kit, -1);
    if (Gore5.firstPerson) {
      bakeSkids(this.armR.mesh.geometry, true);
      bakeSkids(this.armL.mesh.geometry, true);
    }
    this.root.add(this.armR.mesh, this.armL.mesh);
    this.execHands = new ExecHands(kit, this.armR, this.armL, SHOULDER_R, SHOULDER_L, POLE_R, POLE_L, () => this.def);
    this.root.add(this.execHands.root);

    this.anchor('pouchL', [-0.3, -0.62, -0.1], [0.4, 0.2, Math.PI]);
    this.anchor('pouchR', [0.34, -0.62, -0.1], [0.4, -0.2, -Math.PI / 2]);
    this.anchor('chestL', [-0.2, -0.3, -0.25], [0.9, 0.4, Math.PI * 0.75]);

    const off: OffhandSet = buildOffhand(kit);
    this.offhand = new Offhand(off);
    this.root.add(this.offhand.root);
    this.legs = new Legs(kit);
    this.root.add(this.legs.root);
    this.moveHand.base = 'move';

    render.viewScene.add(this.root);
    render.scene?.add(this.torch, this.torch.target, this.lam.mesh);
    render.viewScene.add(this.lam.overlay);
    this.lam.viewCamera = render.viewCamera;
    this.lam.cast = this.lamCast;

    // Over the left shoulder, so the top and the camera-side bevels of every gun catch it.
    this.fill.position.set(-0.55, 0.85, 0.6);
    render.viewScene.add(this.fill);
    const moon = (render as unknown as { moon?: THREE.DirectionalLight }).moon;
    if (moon) {
      this.moonDir.copy(moon.position).normalize();
      this.viewMoon = render.viewScene.children.find(o => (o as THREE.DirectionalLight).isDirectionalLight && o !== this.fill) as THREE.DirectionalLight ?? null;
      this.moonIntensity = this.viewMoon?.intensity ?? 0;
    }

    const on = ctx.events.on.bind(ctx.events);
    this.unsub.push(
      on('player:jumped', e => this.onJump(e.double)),
      on('player:landed', e => this.onLand(e.impact)),
      on('player:dashed', () => this.onDash()),
      on('player:slam', e => {
        this.onLand(Math.min(e.impact, 40) + 14);
        // The landing can animate a drawn katana without interrupting a cut, guard or draw.
        if (this.def?.id === 'sword' && !this.iaidoView && !this.a.swing) {
          this.swing('groundSlam', e.big ? 0.60 : 0.44, 0.14);
        }
      }),
      on('perk:start', e => this.onPerk(e.id, true)),
      on('perk:end', e => this.onPerk(e.id, false)),
      on('player:damaged', e => this.onHurt(e.amount)),
      on('callin:used', () => this.offhand.confirm()),
      on('sonar:tap', () => this.offhand.tap()),
      on('thermal:tap', () => this.offhand.tap()),
      on('stim:inject', () => this.offhand.inject()),
      on('enemy:killed', e => this.onKill(e)),
      on('enemy:hit', e => this.onStrike(e.enemy, e.damage, e.result)),
      on('run:start', () => this.cleanBlood()),
      on('game:state', e => {
        if (e.to !== 'boot' && e.to !== 'playing') this.startIdleWarm();
      }),
    );
    this.reset();
  }

  private ensureDef(id: string): ViewDef | undefined {
    const existing = this.defCache[id];
    if (existing && this.readyDefs.has(id)) return existing;
    const def = buildDef(this.kit, id, this.defCache);
    if (!def) return undefined;
    // Finalize every newly populated entry (e.g. smgDefs creates both smg and smgLeft together).
    // Keep inactive weapons detached from gun/gunL so updateMatrixWorld() never traverses hidden rigs.
    for (const key of Object.keys(this.defCache)) {
      if (this.readyDefs.has(key)) continue;
      const entry = this.defCache[key]!;
      entry.model.root.visible = false;
      bakeReach(entry, this.mats.hard);
      this.readyDefs.add(key);
    }
    return def;
  }

  warm(id: WeaponId): void {
    // Prepare both hands that equip() will request. The models stay detached until drawn.
    this.ensureDef(id);
    if (VIEW_DEF_ID_SET.has(`${id}Left`)) this.ensureDef(`${id}Left`);
  }

  private startIdleWarm(): void {
    if (this.ctx.campaign?.warmup) return;
    if (this.idleWarmStarted || this.idleWarmCursor >= VIEW_DEF_IDS.length) return;
    if (this.ctx.game?.state === 'playing') return;
    this.idleWarmStarted = true;
    const step = () => {
      // Procedural weapon meshing + vertex AO baking can take 40–120 ms per gun; never run it during active combat.
      if (this.ctx.game?.state === 'playing') {
        this.idleWarmStarted = false;
        return;
      }
      while (this.idleWarmCursor < VIEW_DEF_IDS.length) {
        const id = VIEW_DEF_IDS[this.idleWarmCursor++]!;
        if (!this.readyDefs.has(id)) {
          this.ensureDef(id);
          break;
        }
      }
      if (this.idleWarmCursor < VIEW_DEF_IDS.length) enqueueIdle(step);
      else this.idleWarmStarted = false;
    };
    enqueueIdle(step);
  }

  private anchor(name: string, pos: readonly [number, number, number], rot: readonly [number, number, number]): void {
    const o = new THREE.Object3D();
    o.position.set(pos[0], pos[1], pos[2]);
    o.rotation.set(rot[0], rot[1], rot[2]);
    this.root.add(o);
    this.anchors[name] = o;
    o.updateMatrixWorld(true);
  }

  reset(): void {
    this.response?.reset();
    if (Gore6.firstPerson) this.gear?.clear();
    this.nextSpray = 0;
    this.recoilP.reset();
    this.recoilR.reset();
    this.recoilLP.reset();
    this.recoilLR.reset();
    this.lookP.reset();
    this.lookR.reset();
    this.moveP.reset();
    this.moveR.reset();
    this.settle.reset();
    this.a.reload = -1;
    this.a.reloadShells = 0;
    this.a.reloadFromEmpty = false;
    this.a.sinceFire = 99;
    this.a.sinceCycle = 99;
    this.a.heat = 0;
    this.a.charge = 0;
    this.a.bayonet = 0;
    this.a.spinRate = 0;
    this.a.swing = null;
    this.a.load = null;
    this.a.heavyCharge = 0;
    this.a2.sinceFire = 99;
    this.a2.heat = 0;
    this.holstered = false;
    this.holsterW = 0;
    this.holsterRate = 0;
    this.scoped = false;
    this.scopeW = 0;
    this.aimW = 0;
    this.akimbo = false;
    this.akimboW = 0;
    this.leftAway = 0;
    this.lamFree = 0;
    this.lam.free = 0;
    this.perkHeat = 0;
    this.perkHeatOn = false;
    this.rage = 0;
    this.rageOn = false;
    this.frost = 0;
    this.frostLeft = 0;
    this.lastMag = -1;
    this.lastReserve = -1;
    this.lastBucket = -1;
    this.lastGrenades = -1;
    this.moonLastEye.set(Infinity, Infinity, Infinity);
    this.moonProbesLeft = MOON_PROBES.length;
    this.lookCacheVer = -1;
    this.lookCache.clear();
    this.offhand.reset();
    this.legs.cancelKick();
    this.setKatanaIaido(null);
    this.flickReturn = 0;
    resetKatanaIaido();
    this.lastYaw = this.ctx.player.yaw;
    this.lastPitch = this.ctx.player.pitch;
  }

  // --- ViewmodelRig ------------------------------------------------------------------------------

  equip(id: WeaponId, seconds: number): void {
    const def = this.defs[id];
    if (!def) return;
    if (id !== 'sword') this.setKatanaIaido(null);
    this.flickReturn = 0;
    const same = this.def === def;
    if (!same) this.response?.reset();
    if (!same) resetKatanaIaido();
    if (this.def && !same) {
      this.def.model.root.visible = false;
      this.gun.remove(this.def.model.root);
    }
    // A new gun's twin comes up from below with its draw: after a quick melee's blade too, which has none and takes the hand.
    if (!same) this.akimboW = 0;
    this.def = def;
    if (def.model.root.parent !== this.gun) this.gun.add(def.model.root);
    // The gun's akimbo twin (models/index.ts `leftOf`), if it has one: shown while akimbo is on.
    if (this.defLeft && !same) {
      this.defLeft.model.root.visible = false;
      this.gunL.remove(this.defLeft.model.root);
    }
    this.defLeft = this.defs[`${id}Left`] ?? null;
    if (this.defLeft) {
      if (this.defLeft.model.root.parent !== this.gunL) this.gunL.add(this.defLeft.model.root);
      this.recoilLP.tune(this.defLeft.recoil.omega, this.defLeft.recoil.zeta);
      this.recoilLR.tune(this.defLeft.recoil.omega, this.defLeft.recoil.zeta);
    }
    def.model.root.visible = true;
    const a = this.a;
    a.bayonet = 0;
    a.parts = def.model.parts;
    a.model = def.model;
    a.reload = -1;
    a.reloadShells = 0;
    a.reloadFromEmpty = false;
    a.sinceCycle = 99;
    a.swing = null;
    a.load = null;
    a.parry = -1;
    a.bladeHeat = 0;
    a.heavyCharge = 0;
    a.contact = -1;
    this.setStabBody(null);
    this.setSink(0);
    this.swingLag = 0;
    this.dragLeft = 0;
    a.spinRate = 0;
    this.holstered = false;
    this.holsterRate = 0;
    this.holsterW = 0;
    this.recoilP.tune(def.recoil.omega, def.recoil.zeta);
    this.recoilR.tune(def.recoil.omega, def.recoil.zeta);
    this.lastMag = -1;
    this.lastReserve = -1;
    this.lastMagLeft = -1;
    this.lastBucket = -1;
    if (seconds <= 0.03) {
      this.drawLeft = 0;
      a.draw = 1;
      return;
    }
    this.drawLeft = this.drawSeconds = seconds;
    a.draw = 0;
    a.sinceDraw = 0;
  }

  holster(seconds: number): void {
    this.setKatanaIaido(null);
    this.holstered = true;
    this.holsterRate = 1 / Math.max(seconds, 0.02);
    // 0: put away at once (a scene that starts from the sheathed katana has no drawn blade to lower).
    if (seconds <= 0) this.holsterW = 1;
    this.a.reload = -1;
    this.a.reloadShells = 0;
    this.a.reloadFromEmpty = false;
    this.a.swing = null;
    this.a.load = null;
    this.a.heavyCharge = 0;
    this.legs.cancelKick();
  }

  fire(strength = 1, left = false): void {
    const def = left ? this.defLeft : this.def;
    if (!def) return;
    const a = left ? this.a2 : this.a;
    a.sinceFire = 0;
    // A shot brings the gun out of a move's pose at once, not over the next few frames: see `settleMuzzle`.
    this.moveCalm = Math.min(this.moveCalm, MOVE_CALM);
    a.shots++;
    a.strength = strength;
    a.heat = Math.min(1, a.heat + (def.heatPerShot ?? 0) * strength);
    const r = def.recoil;
    // A compensator's ports (ModLook.flip) hold the muzzle down.
    const flip = this.look(def, 'flip')?.flip ?? 1;
    const p = left ? this.recoilLP : this.recoilP;
    const o = left ? this.recoilLR : this.recoilR;
    const jitter = 0.86 + Math.random() * 0.28;
    const side = (Math.random() - 0.5) * 2;
    // Peak on frame one: most of the travel lands immediately, and the spring only has to bring it home.
    const snap = 0.72;
    const launch = r.omega * 0.9;
    p.z.x += r.back * strength * jitter * snap;
    p.z.v += r.back * strength * jitter * launch;
    p.y.x += r.lift * strength * snap;
    p.y.v += r.lift * strength * launch;
    p.x.x += side * r.back * 0.08 * strength;
    o.x.x += r.pitch * flip * strength * jitter * snap;
    o.x.v += r.pitch * flip * strength * jitter * launch;
    o.y.v += side * r.yaw * strength * launch;
    o.z.v += (Math.random() - 0.5) * 2 * r.roll * strength * launch;
  }

  cycle(): void {
    this.a.sinceCycle = 0;
  }

  reload(seconds: number, meta?: ReloadMeta): void {
    this.a.reload = 0;
    this.a.reloadSeconds = Math.max(seconds, 0.05);
    this.a.reloadShells = meta?.shells ?? 0;
    this.a.reloadFromEmpty = meta?.fromEmpty ?? false;
    this.a.reloadStart = meta?.startFrac ?? 0;
    this.a.reloadStep = meta?.stepFrac ?? 0;
    this.reloadLeft = this.a.reloadSeconds;
  }

  cancelReload(fadeSeconds?: number): void {
    if (fadeSeconds && fadeSeconds > 0 && this.a.reload >= 0 && this.a.reloadShells > 0) {
      const tailStart = clamp(this.a.reloadStart + this.a.reloadShells * this.a.reloadStep, 0, 0.95);
      const span = Math.max(0.05, 1 - tailStart);
      this.a.reloadSeconds = fadeSeconds / span;
      this.reloadLeft = fadeSeconds;
      this.a.reload = tailStart;
      return;
    }
    this.a.reload = -1;
    this.a.reloadShells = 0;
    this.a.reloadFromEmpty = false;
    this.reloadLeft = 0;
  }

  /** Plays a sword move over `seconds`. `impact`: the share of the move before its blow lands (`Anim.impact`), 0 on the click. `charge`: 0..1 heavy release charge. */
  swing(move: SwordMove, seconds: number, impact = 0, charge = 0): void {
    const a = this.a;
    if (move === 'block') {
      if (a.swing === 'claymoreFlip') a.swing = null;
      // A parry lands on top of the guard, so it plays as an overlay and the held pose survives it.
      a.parry = 0;
      a.parrySeconds = Math.max(seconds, 0.05);
      return;
    }
    a.swing = move;
    a.load = null;
    a.swingP = 0;
    a.swingSeconds = Math.max(seconds, 0.05);
    a.impact = clamp(impact);
    a.heavyCharge = clamp(charge);
    a.contact = -1;
    this.swingClock = 0;
    this.swingLag = 0;
    this.dragLeft = 0;
  }

  /** Holds the katana in the load stance of a heavy (`dir`), or lets go of it (`null`: back to rest). */
  load(dir: SwordLoad | null): void {
    const a = this.a;
    if (dir === null) {
      if (a.swing === 'load') a.swing = null;
      a.load = null;
      a.heavyCharge = 0;
      return;
    }
    if (a.swing === 'load' && a.load === dir) return;
    a.swing = 'load';
    a.load = dir;
    a.heavyCharge = 0;
    a.swingSeconds = 1;
    a.swingP = 0;
    a.impact = 0;
    a.contact = -1;
    this.swingClock = 0;
    this.swingLag = 0;
    this.dragLeft = 0;
  }

  /**
   * The blade met something in this move: `a.contact` counts from now, and the move drags for the weapon's `drag` numbers
   * (none set: no drag), then catches up so it ends on time. Animation only: no time is slowed anywhere.
   */
  contact(kind: BladeContact): void {
    const a = this.a;
    const already = a.contact >= 0;
    if (!already) a.contact = 0;
    a.contactKind = kind;
    if (already) return;
    if (a.swing && a.swing !== 'windup' && a.swing !== 'load' && !this.execHands?.owns) {
      this.response?.strike(this.bloodClock, kind);
    }
    const drag = this.def?.drag?.[kind];
    if (!drag || !a.swing || a.swing === 'windup' || a.swing === 'load' || this.swingClock >= 1) return;
    this.dragShare = clamp(drag[0]);
    this.dragLeft = Math.max(0, drag[1]) / 1000;
  }

  /** A guard deflected a shot at the cut point (`x`, `y`, `z` in view space, metres). Plays the block reaction as `swing('block')` does. */
  deflect(x: number, y: number, z: number, parry: boolean): void {
    const d = this.a.deflect;
    d.n++;
    d.x = x;
    d.y = y;
    d.z = z;
    d.parry = parry;
    this.swing('block', 0.16);
  }

  private stabBody: THREE.Object3D | null = null;
  private stabDepthScale = 1;

  private stabAnchor: THREE.Object3D | null = null;
  private readonly stabEntry = new THREE.Vector3();
  private readonly stabPivot = new StabPivot();

  setStabBody(body: THREE.Object3D | null, depthScale = 1, entry?: THREE.Vector3, bone?: THREE.Object3D): void {
    // A flurry can enter the same body in a new place without changing the depth pass.
    if (body && entry) {
      this.stabAnchor = bone ?? body;
      this.stabAnchor.worldToLocal(this.stabEntry.copy(entry));
      this.stabPivot.begin(entry, this.ctx.render.camera);
    } else if (!body || body !== this.stabBody) {
      // Updating only the bayonet's mask depth must preserve the original pivot.
      this.stabAnchor = null;
    }
    const render = this.ctx.render;
    if (!render.setStabOccluder || (body === this.stabBody && depthScale === this.stabDepthScale)) return;
    if (body && body !== this.stabBody) render.warmViewOccluder?.(body);
    this.stabBody = body;
    this.stabDepthScale = depthScale;
    this.a.stabDepth = body !== null;
    render.setStabOccluder(body, depthScale);
  }

  setSink(metres: number): void {
    this.a.sink = Math.max(0, metres);
  }

  kick(move: KickMove, seconds: number, variant?: number): void {
    this.a.swing = null;
    this.a.load = null;
    this.a.heavyCharge = 0;
    this.legs.kick(move, seconds, variant);
  }

  kickHit(strength: number): void {
    this.legs.hit(strength);
  }

  kickAim(metres: number): void {
    this.legs.setAim(metres);
  }

  cancelKick(): void {
    this.legs.cancelKick();
  }

  poseExecLeg(side: 'L' | 'R', hip: THREE.Vector3, sole: THREE.Vector3, pole: THREE.Vector3, toe: THREE.Vector3, out?: { hip: THREE.Vector3; knee: THREE.Vector3; ankle: THREE.Vector3; sole: THREE.Vector3 }, soleUp?: THREE.Vector3, squash?: number): void {
    this.legs.poseExecLeg(side, hip, sole, pole, toe, out, soleUp, squash);
  }

  poseExecKnee(kneecapView: THREE.Vector3, outKneecapView?: THREE.Vector3, drive?: number, straight?: boolean): void {
    this.legs.poseExecKnee(kneecapView, outKneecapView, drive, straight);
  }

  clearExecLeg(): void {
    this.legs.clearExecLeg();
  }

  setCharge(amount: number): void {
    this.a.charge = clamp(amount);
  }

  setAkimbo(on: boolean): void {
    this.akimbo = on;
  }

  kataSnap(left: boolean, yaw: number): void {
    // Straight onto the recoil spring's yaw: the gun is there this frame and the spring brings it home in a tenth of a second.
    const r = left ? this.recoilLR : this.recoilR;
    r.y.x = clamp(yaw, -KATA_SNAP, KATA_SNAP);
    r.y.v = 0;
  }

  setScoped(on: boolean): void {
    this.scoped = on;
  }

  setAim(weight: number, launcher = this.ctx.weapons.launcherUp === true): void {
    this.aimingLauncher = launcher;
    this.aimW = clamp(weight);
  }

  cancelGrenade(): void {
    this.offhand.cancelGrenade();
    this.lastGrenades = this.ctx.weapons.grenades;
  }

  private muzzleSocket(left: boolean, barrel: number): THREE.Object3D | undefined {
    const isLeft = left && this.akimboW > 0.01;
    const def = isLeft ? this.defLeft : this.def;
    const sockets = def?.model.sockets;
    const can = def ? this.look(def, 'muzzle')?.muzzle : undefined;
    return (barrel > 0 ? (can ? sockets?.[`${can}${barrel}`] : undefined) ?? sockets?.[BARRELS[barrel] ?? ''] : undefined)
      ?? (can ? sockets?.[can] : undefined)
      ?? sockets?.muzzle;
  }

  viewMuzzle(out: THREE.Vector3, left = false, barrel = 0): THREE.Vector3 {
    const s = this.muzzleSocket(left, barrel);
    return s ? out.setFromMatrixPosition(s.matrixWorld) : out;
  }

  muzzle(out: THREE.Vector3, left = false, barrel = 0): THREE.Vector3 {
    const s = this.muzzleSocket(left, barrel);
    if (!s) return out;
    _a.setFromMatrixPosition(s.matrixWorld);
    this.settleMuzzle(_a, left && this.akimboW > 0.01);
    return this.toWorld(_a, out);
  }

  /**
   * The weapon system reads the muzzle before it tells the rig about the shot, so the first round of a burst would
   * leave from wherever a climb or a hard landing had put the gun. While the gun carries more of a move than a working
   * gun keeps, the muzzle is answered from where `fire` is about to put it: the flash and the gun agree on that frame.
   */
  private settleMuzzle(point: THREE.Vector3, left: boolean): void {
    const mv = this.move;
    const k = this.moveCalm - MOVE_CALM;
    if (!mv || k < 0.01) return;
    const gun = left ? this.gunL : this.gun;
    const rot = left ? this.gunLRot : this.gunRot;
    const side = left ? -1 : this.gunSide;
    gun.worldToLocal(point);
    _gunEuler.set(rot.x - mv.gunPitch * k, rot.y - side * mv.gunYaw * k, rot.z - side * mv.gunRoll * k);
    point.multiply(gun.scale).applyQuaternion(_q.setFromEuler(_gunEuler));
    point.x += gun.position.x - side * mv.gunX * k;
    point.y += gun.position.y - mv.gunY * k;
    point.z += gun.position.z - mv.gunZ * k;
    this.root.localToWorld(point);
  }

  ejectPort(out: THREE.Vector3): THREE.Vector3 {
    const s = this.def?.model.sockets.eject;
    if (!s) return out;
    return this.toWorld(_a.setFromMatrixPosition(s.matrixWorld), out);
  }

  /**
   * Maps a viewmodel point to the world point that lands on the same pixel. The two cameras share an eye and a
   * depth axis, so only the x and y scale differs, by the ratio of the FOV tangents.
   *
   * WeaponSystem asks for this before CameraRig has run, so the camera is a frame stale. At 45 m/s that is most of a
   * meter, so the position and look come from the player, which has already moved, and the camera only supplies what
   * it adds on top: bob, kick, shake and roll.
   */
  private toWorld(viewPoint: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    const { camera, viewCamera } = this.ctx.render;
    _b.copy(viewPoint).applyMatrix4(viewCamera.matrixWorldInverse);
    const k = Math.tan((camera.fov * Math.PI) / 360) / Math.tan((viewCamera.fov * Math.PI) / 360);
    _b.x *= k;
    _b.y *= k;
    const p = this.ctx.player;
    _eu.set(
      p.pitch + camera.rotation.x - this.pitchAtUpdate,
      p.yaw + wrapAngle(camera.rotation.y - this.yawAtUpdate),
      camera.rotation.z,
    );
    _b.applyQuaternion(_q.setFromEuler(_eu));
    return out.copy(_b).add(p.eye).add(camera.position).sub(this.eyeAtUpdate);
  }

  /**
   * The inverse of `toWorld`, from the cameras as they stand (call it late, in render `beforeDraw`, where they are final):
   * a world point to the view-space point drawn on the same pixel at the same depth. Exact at any pair of FOVs.
   */
  toView(world: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    const { camera, viewCamera } = this.ctx.render;
    out.copy(world).applyMatrix4(camera.matrixWorldInverse);
    const k = Math.tan((camera.fov * Math.PI) / 360) / Math.tan((viewCamera.fov * Math.PI) / 360);
    out.x /= k;
    out.y /= k;
    return out.applyMatrix4(viewCamera.matrixWorld);
  }

  // --- Events ------------------------------------------------------------------------------------

  private onJump(double: boolean): void {
    this.moveP.y.v -= double ? 0.5 : 0.75;
    this.moveR.x.v -= double ? 0.8 : 1.3;
  }

  private onLand(impact: number): void {
    const k = clamp(impact / 30, 0.08, 1.2);
    this.moveP.y.v -= 2.2 * k;
    this.moveP.z.v += 0.5 * k;
    this.moveR.x.v -= 6.5 * k;
  }

  private onDash(): void {
    this.moveP.z.v += 1.4;
    this.moveR.x.v += 2.5;
  }

  private onHurt(amount: number): void {
    const k = clamp(amount / 40, 0.1, 1);
    this.moveR.x.v += (Math.random() - 0.5) * 4 * k;
    this.moveR.z.v += (Math.random() - 0.5) * 6 * k;
  }

  private onPerk(id: PerkId | PowerupId, on: boolean): void {
    if (id === 'hellfire') this.perkHeatOn = on;
    else if (id === 'berserk') this.rageOn = on;
    else if (id === 'frostNova' && on) this.frostLeft = 7;
  }

  // --- Frame -------------------------------------------------------------------------------------

  // --- Blood on the weapon and the hands -----------------------------------------------------------

  /** A blow of the blade in the hands: the weapon named by the damage is the one held. */
  private byBlade(d: DamageInfo): boolean {
    return (d.type === 'melee' || d.type === 'slash') && this.def !== null && d.source.startsWith(this.def.id);
  }

  private onKill(e: KillEvent): void {
    if (e.enemy.machine || (DevFlags.closeSpatter && isBlunt(e.damage.load))) return;
    const d = e.damage;
    const from = e.enemy.center;
    const amount = killBlood(d.type, e.gibbed, e.headshot, e.sliced, d.vaporize === true) * closeness(from.distanceTo(this.ctx.player.eye));
    const close = d.source === this.def?.id && (d.type === 'bullet' || d.type === 'pellet');
    this.spatter(from, amount, this.byBlade(d), Math.random, 0, close);
  }

  private onStrike(enemy: EnemyInstance, d: DamageInfo, result: DamageResult): void {
    if (enemy.machine || !(result.dealt > 0) || isBlunt(d.load)) return;
    if (this.byBlade(d)) {
      this.spatter(d.point, VmBloodTuning.blow * closeness(d.point.distanceTo(this.ctx.player.eye)), true);
      return;
    }
    // A close surviving hit leaves a lighter coat than the dedicated kill event.
    // Limit one per volley and keep presentation randomness off the combat stream.
    if (!DevFlags.closeSpatter || !DevFlags.vmBlood || this.execHands?.owns || this.bloodClock < this.nextSpray
      || (d.type !== 'bullet' && d.type !== 'pellet') || d.source !== this.def?.id
      || result.blocked || result.killed || result.killSoon || result.doomed || d.vaporize
      || d.surface?.part !== -1 || this.ctx.coop?.world?.notMine()) return;
    const distance = d.point.distanceTo(this.ctx.player.eye);
    const amount = (1 - smoothstep(0.85, 3.1, distance)) * (d.type === 'pellet' ? 0.24 : clamp(result.dealt * 0.004, 0.08, 0.24));
    if (amount <= 0.004) return;
    this.nextSpray = this.bloodClock + 0.12;
    const spread = DevFlags.returnSpray ? 0.051 + distance * 0.018 : 0;
    // The field has a threshold. A light coat was often below the first
    // visible drop even at arm's length. Keep the distance cutoff intact.
    const returned = spread > 0 ? Math.min(0.57, Math.sqrt(amount) * 1.25) : amount;
    this.spatter(d.point, returned, false, this.sprayRandom, spread, true);
  }

  /**
   * Blood thrown at the player from `from`, a world position: `amount` 0 to 1 of it lands on the weapon in the hands, and a
   * share on the gloves. `blade`: the weapon was in the body, so it is covered more evenly along its length.
   */
  spatter(from: THREE.Vector3, amount: number, blade = false, random = Math.random, spread = 0, check = false): void {
    if (!DevFlags.vmBlood || !(amount > 0.004)) return;
    const render = this.ctx.render;
    _bd.copy(from).sub(this.ctx.player.eye);
    if (_bd.lengthSq() < 1e-6) _bd.set(0, 0, -1);
    else _bd.normalize().transformDirection(render.camera.matrixWorldInverse).transformDirection(render.viewCamera.matrixWorld);
    if (check && this.response && !this.execHands?.owns && !this.ctx.coop?.world?.notMine()) {
      this.response.spray(this.bloodClock, _bd, amount, spread);
    }
    // A fatal return has an instant coat. Only the coarse pieces need flight time in that case.
    const smear = Gore6.firstPerson && blade && render.qualityLevel !== 0 && !render.dynamicResolution?.starved;
    const returning = Gore5.firstPerson && (check || smear) && DevFlags.closeSpatter && DevFlags.returnSpray
      && from.distanceToSquared(this.ctx.player.eye) < 3.1 ** 2;
    this.spatterView(_bd, amount, blade, random, spread, returning);
    if (returning && check && amount >= 0.12 && this.gear && !this.execHands?.owns && !this.ctx.coop?.world?.notMine()) {
      this.response?.landed(this.bloodClock, this.gear.arrival);
    }
  }

  /** The same, from a direction in the view's own space (-Z ahead, +X right). */
  spatterView(dir: THREE.Vector3, amount: number, blade = false, random = Math.random, spread = 0, returning = false): void {
    if (!DevFlags.vmBlood || !(amount > 0.004)) return;
    const T = VmBloodTuning;
    const now = this.bloodClock;
    // Blood falls, so what faces up takes more of it than what faces down.
    _bd.copy(dir).normalize();
    _bd.y += T.rain;
    _bd.normalize();
    const def = this.def;
    let gear: GearResidue | undefined;
    if (this.response && amount >= 0.12 && !this.execHands?.owns && !this.ctx.coop?.world?.notMine()) {
      if (!this.gear) {
        this.gear = new GearResidue(this.ctx.render.materials, this.ctx);
        this.root.add(this.gear.mesh);
        if (this.gear.film) this.root.add(this.gear.film.mesh);
      }
      gear = this.gear;
      if (returning && def) gear.prepare(def.model.root, this.armR, this.armL);
    }
    // In a katana execution the blade in the hands is the scene's own (ExecHands' prop, with its own blood, shaken clean at
    // the end); the player's sword is put away under it and comes back as it went. During Iaido draw/dash slash, blood STILL
    // lands on the player's sword BloodCoat so the blade stays bloody afterward.
    if (def && !(def.id === 'sword' && this.execHands?.owns && !this.execHands.iaidoActive)) {
      let coat = this.coats.get(def.id);
      if (!coat) this.coats.set(def.id, coat = new BloodCoat());
      def.model.root.getWorldQuaternion(_bq).invert();
      _be.copy(_bd).applyQuaternion(_bq);
      if (blade) {
        // The blade went through him: wet on every side, and drawn out along its own length (-Z), so that is the way
        // the blood runs on it, leaning toward wherever the body was.
        _be.multiplyScalar(0.3);
        _be.z -= 1;
        _be.normalize();
      }
      gear?.deposit(def.model.root, _bd, amount, now + spread * 0.65, undefined, returning ? now : undefined);
      coat.add(_be.x, _be.y, _be.z, amount, now, blade ? T.evenShareMelee : T.evenShare, random, blade ? 1 : 0, spread);
    }
    const share = amount * (blade ? T.handsMelee : T.hands);
    const arms = [this.armR, this.armL];
    for (let i = 0; i < 2; i++) {
      // A glove's blood is kept in the hand's own frame: it stays where it landed however the fingers move after.
      arms[i]!.bones[HAND_BONE]!.getWorldQuaternion(_bq).invert();
      _be.copy(_bd).applyQuaternion(_bq);
      // The support hand is forward. The trigger hand is sheltered and
      // receives the last few droplets after the other two surfaces.
      const load = spread > 0 ? amount * (i === 1 ? 0.88 : 0.58) : share;
      const flight = spread > 0 ? spread + (i === 1 ? 0.012 : 0.032) : 0;
      gear?.deposit(arms[i]!.mesh, _bd, load, now + flight * 0.65, arms[i]!.bones[HAND_BONE], returning ? now : undefined);
      this.handCoats[i]!.add(_be.x, _be.y, _be.z, load, now, T.evenShare, random, 0, flight);
    }
  }

  /** Current blood coverage (0..1) on a weapon's BloodCoat. */
  weaponBlood(id: WeaponId): number {
    const coat = this.coats.get(id);
    return coat ? coat.most(this.bloodClock) : 0;
  }

  /** Clears a weapon's BloodCoat (used by the katana blood flick). */
  clearWeaponBlood(id: WeaponId): void {
    this.coats.get(id)?.clear();
    const model = this.defCache[id]?.model;
    if (model) this.gear?.clear(model.root);
  }

  /** Drives katana Iaido (sheathed / draw / dash-slash / flick / noto) through ExecHands; null hands back to the sword rig. */
  setKatanaIaido(view: KatanaIaidoView | null): void {
    if (view !== null && this.def && this.def.id !== 'sword') return;
    if (!view && this.iaidoView) {
      if (this.execHands?.iaidoActive && this.iaidoView.state === 'flicking') {
        const root = this.execHands.prop('katana').root;
        this.flickRoot.copy(root.position);
        this.flickQ.copy(root.quaternion);
        this.flickLeft.copy(this.execHands.L.position);
        this.flickLeftQ.copy(this.execHands.L.quaternion);
        this.flickReturn = 1;
      }
      resetKatanaIaido();
    }
    if (view) this.flickReturn = 0;
    this.iaidoView = view;
    this.execHands?.ownIaido(view !== null);
  }

  /** A new run clears immediately. A dip rinses even holstered gear on the same clock. */
  cleanBlood(mode?: 'wash'): void {
    const start = mode === 'wash' ? this.bloodClock : undefined;
    this.gear?.clear(undefined, start);
    for (const coat of this.coats.values()) coat.clear(start);
    for (const coat of this.handCoats) coat.clear(start);
  }

  /** Hands the shader this frame's blood: the coat of the gun that is out, and each glove's. */
  private updateBlood(dt: number): void {
    this.bloodClock += dt;
    const b = this.mats.blood;
    const world = this.ctx.world?.objects;
    const wetness = Math.max(world?.water?.wetness ?? 0, world?.wet?.wetness ?? 0);
    b.gun.uWater.value = b.handR.uWater.value = b.handL.uWater.value = typeof wetness === 'number' ? wetness : 0;
    const now = this.bloodClock;
    const on = DevFlags.vmBlood;
    const coat = this.def ? this.coats.get(this.def.id) : undefined;
    b.gun.uBloodOn.value = on && coat ? coat.write(now, b.gun.uBloodA.value, b.gun.uBloodB.value, b.gun.uWash.value) : 0;
    b.handR.uBloodOn.value = on ? this.handCoats[0].write(now, b.handR.uBloodA.value, b.handR.uBloodB.value, b.handR.uWash.value) : 0;
    b.handL.uBloodOn.value = on ? this.handCoats[1].write(now, b.handL.uBloodA.value, b.handL.uBloodB.value, b.handL.uWash.value) : 0;
  }

  update(): void {
    this.root.visible = !this.ctx.progression?.driveables?.active?.thirdPersonPistol;
    const def = this.def;
    if (!def) return;
    const playerDt = this.ctx.time.playerDt;
    const flurryDt = def.id === 'sword' ? this.ctx.weapons.kneeFlurryDt : undefined;
    const dt = flurryDt ?? playerDt;
    if (flurryDt !== undefined) this.flurryClock += flurryDt;
    else this.flurryClock = this.ctx.time.playerElapsed;
    const a = this.a;
    a.dt = dt;
    a.time += dt;
    this.sampleMotion(dt);
    this.placeMoveHands();
    this.stepTimers(dt);
    this.stepSprings(dt);
    // Akimbo has no reload clip: the hands stay on the grips and both guns drop off the screen and come back (`akDrop`).
    const akReload = this.akimbo && this.defLeft ? a.reload : -1;
    this.akDrop = akReload >= 0 ? smoothstep(0, AK_DROP, akReload) * (1 - smoothstep(1 - AK_DROP, 1, akReload)) : 0;
    if (akReload >= 0) a.reload = -1;

    a.gunP.set(0, 0, 0);
    a.gunR.set(0, 0, 0);
    def.model.resetParts();
    a.right.begin(def.right);
    a.left.begin(def.left);
    a.mods = this.ctx.weapons.fitted ?? null;
    this.readAmmo(def);
    a.alt = this.ctx.weapons.launcherUp === true;
    a.altMag = a.alt ? this.ctx.weapons.ammo().mag : -1;
    const hook = def.id === 'gaff' && this.ctx.weapons.gaffHook === true ? 1 : 0;
    a.hook = a.draw < 1 ? hook : a.hook + clamp(hook - a.hook, -dt * 4.2, dt * 4.2);
    if (def.id === 'furrow') {
      const up = this.ctx.weapons.bayonetUp;
      if (up || a.bayonet > 0) {
        a.bayonet = clamp(a.bayonet + (up ? dt : -dt) / BAYONET.readyTime);
        if (!up && a.bayonet === 0) a.swing = null;
      }
    }
    a.frenzy = this.ctx.weapons.searLevel ?? 0;
    a.plant = this.ctx.weapons.iedPlant ?? 0;
    a.phone = this.ctx.weapons.iedPhone ?? 0;
    a.aim = this.aimW;
    this.readSmart(a, dt);
    def.animate(a);
    this.dressMods(def);
    this.composeGun(def, a);
    if (this.flickReturn > 0) {
      // Clear the blend before the earliest contact, even on a sped-up swing.
      const time = a.swing && a.impact > 0 ? Math.min(0.042, a.impact * a.swingSeconds * 0.75) : 0.042;
      this.flickReturn = Math.max(0, this.flickReturn - dt / time);
      const w = smoothstep(0, 1, this.flickReturn);
      this.gun.position.lerp(this.flickRoot, w);
      this.gun.quaternion.slerp(this.flickQ, w);
    }
    // Place the exposed end at the wound, then turn around it before solving the wrists.
    const cut = a.bladeCut(def.bladeTip);
    if (this.stabAnchor && cut !== null) {
      const entry = this.toView(_a.copy(this.stabEntry).applyMatrix4(this.stabAnchor.matrixWorld), _a);
      const edge = _b.set(0, 0, cut).applyQuaternion(this.gun.quaternion).add(this.gun.position);
      if (entry.z < -0.05) {
        const weight = smoothstep(0, 0.12, a.sink);
        const drift = this.stabPivot.apply(this.gun, this.ctx.render.camera, cut, weight);
        // Follow a sidestep farther than a target flinch. Cap the reach on a whip turn.
        const reach = (a.swing === 'heavyThrust' ? 0.21 : 0.105) + Math.min(0.48, drift * -edge.z);
        const shift = entry.multiplyScalar(edge.z / entry.z).sub(edge).clampLength(0, reach);
        this.gun.position.addScaledVector(shift, weight);
      }
    }
    this.gun.updateMatrixWorld(true);

    let akimboOn = false;
    const dl = this.defLeft;
    if (dl) {
      this.akimboW = damp(this.akimboW, this.akimbo ? 1 : 0, 16, dt);
      // A grenade, a call-in device, the visor tap, a stim: the left hand leaves its gun, so the gun goes down out of shot first.
      this.leftAway = leftGunAway(this.leftAway, this.offhand.leftWeight, dt);
      akimboOn = this.akimboW > 0.02;
      dl.model.root.visible = akimboOn;
      if (akimboOn) {
        const b = this.a2;
        b.dt = dt;
        b.time = a.time;
        b.mag = a.mag;
        b.magSize = a.magSize;
        b.sinceFire += dt;
        b.heat = Math.max(0, b.heat - dt * 0.3);
        b.parts = dl.model.parts;
        b.model = dl.model;
        // Its clip dresses by the fitted mods too: the compensator's lower flip.
        b.mods = a.mods;
        b.reload = -1;
        b.draw = 1;
        if (b.mag !== this.lastMagLeft) {
          this.lastMagLeft = b.mag;
          dl.readout?.(b);
        }
        b.gunP.set(0, 0, 0);
        b.gunR.set(0, 0, 0);
        dl.model.resetParts();
        b.right.begin(null);
        b.left.begin(dl.left);
        this.readSmart(b, dt, this.ctx.weapons.smartAimLeft);
        dl.animate(b);
        // A pistol's clip pulls the right hand's trigger; this gun's is the left's.
        if (!dl.right) b.left.trigger = Math.max(b.left.trigger, b.right.trigger);
        this.dressMods(dl);
        this.composeLeftGun(dl, b);
        this.gunL.updateMatrixWorld(true);
      }
    }

    this.offhand.update(dt);
    this.solveArms(def, dl, akimboOn, dt);
    if (this.execHands?.iaidoActive && this.iaidoView && def.id === 'sword' && !this.holstered) {
      applyKatanaIaido(this.execHands, this.iaidoView, this.fillKatanaMotion(dt), def.model.sockets.guard);
      this.execHands.solve(flurryDt !== undefined ? this.flurryClock : this.ctx.time.playerElapsed);
    }
    if (akReload >= 0) a.reload = akReload;
    this.legs.update((this.gun.visible || this.execHands?.iaidoActive) ? this.move : null, this.ctx.player.pitch, playerDt, this.bodyView);
    this.updateLooks(dt);
    this.updateBlood(dt);
    if (this.response) {
      // Never disturb scripted arms or a sight picture. Stop tracking before a pose discontinuity.
      const shown = this.root.visible && this.gun.visible && !this.execHands.owns && this.aimW < 0.12 && !this.stabBody;
      this.gearDeflect?.pose(this.ctx.time.frame, shown ? def.model.root : undefined, this.armR, this.armL);
      this.gear?.update(this.bloodClock, dt, def.model.root, DevFlags.vmBlood && shown);
      if (shown) this.response.track(this.gun.position, dt);
      else this.response.reset();
    }
    this.updateMoon(dt);
    this.updateWrist(dt);
    this.updateLight(def);
    this.updateLam(def, 0, a.draw);
    this.updateLam(dl && akimboOn ? dl : null, 1, this.akimboW);
    this.lam.aim = this.aimW;
    const restX = def.rot[0] * (1 - this.aimW);
    const restY = def.rot[1] * (1 - this.aimW);
    const offAxis = Math.hypot(this.gunRot.x - restX, this.gunRot.y - restY) > 0.16;
    const freeTarget = a.reload >= 0 || a.draw < 0.98 || this.holsterW > 0.01 || a.swing !== null || this.legs.kicking || this.akDrop > 0.01 || offAxis ? 1 : 0;
    this.lamFree = damp(this.lamFree, freeTarget, freeTarget > this.lamFree ? 28 : 16, dt);
    this.lam.free = this.lamFree;
  }

  /** Populates the reused `iaidoMotion` snapshot for `applyKatanaIaido` with zero per-frame allocations. */
  private fillKatanaMotion(dt: number): KatanaMotion {
    const m = this.iaidoMotion;
    const off = this.offhand;
    m.dt = dt;
    m.time = this.a.time;
    m.stridePhase = this.ctx.player.stridePhase;
    m.bobW = this.bobW;
    m.runW = this.runW;
    m.fastW = this.fastW;
    m.slideW = this.slideW;
    m.wallW = this.wallW;
    m.wallSide = this.wallSide;
    m.slamW = this.slamW;
    m.airW = this.airW;
    m.kickDip = this.legs.kickDip;
    m.lookPx = this.lookP.x.x;
    m.lookPy = this.lookP.y.x;
    m.lookRx = this.lookR.x.x;
    m.lookRy = this.lookR.y.x;
    m.lookRz = this.lookR.z.x;
    m.movePx = this.moveP.x.x;
    m.movePy = this.moveP.y.x;
    m.movePz = this.moveP.z.x;
    m.moveRx = this.moveR.x.x;
    m.moveRy = this.moveR.y.x;
    m.moveRz = this.moveR.z.x;
    m.moveCalm = this.moveCalm;
    m.handFree = this.handFree;
    m.swapFree = this.swapFree;
    m.swapW = this.swapW;
    m.move = this.move;
    m.moveL = this.onL;
    m.moveR = this.onR;
    m.offhandW = off.leftWeight;
    if (off.leftWeight > 0.001) {
      off.hand.matrixWorld.decompose(m.offhandPos, m.offhandQuat, _s);
      m.offhandPose = off.ctl.pose;
      m.offhandTrigger = off.ctl.trigger;
    } else {
      m.offhandTrigger = 0;
    }
    return m;
  }

  /** Slot `slot`'s laser: its fitted module's emitter while its gun shows, at `strength` (400 m for the Rocket's guided laser). */
  private updateLam(def: ViewDef | null, slot: number, strength: number): void {
    if (def && def.id === 'rocket' && slot === 0 && this.holsterW < 1 && ROCKET_LASER.on) {
      const siege = this.ctx.weapons.fitted?.has('rocketSiege') === true;
      // Its reload lifts the muzzle while the last rocket is still being steered: the beam goes out until the gun points at the dot.
      const socket = (siege ? this.a.reload >= 0 ? undefined : def.model.sockets.lamSiege : def.model.sockets.lam) ?? null;
      this.lam.set(0, socket, strength, ROCKET_LAM_RANGE);
      return;
    }
    const look = def && this.holsterW < 1 ? this.look(def, 'laser') : undefined;
    const id = look?.laser;
    let s: THREE.Object3D | null | undefined = id ? def!.model.sockets[id] : undefined;
    const socket = s ?? null;
    // Every part over it shown: the module is fitted and its gun is in shot.
    for (; s; s = s.parent) if (!s.visible) break;
    this.lam.set(slot, s ? null : socket, strength, look?.laserRange);
  }

  /** From the muzzle to the point 20 m down the line of sight, while the gun in hand has its light fitted. */
  private updateLight(def: ViewDef): void {
    const t = this.torch;
    t.intensity = this.holsterW < 1 && this.ctx.weapons.fitted?.has(`${def.id}Light` as ModId) ? TORCH_BEAM.candela : 0;
    if (t.intensity === 0) return;
    this.muzzle(t.position);
    // muzzle() leaves the look in _q.
    t.target.position.set(0, 0, -20).applyQuaternion(_q).add(this.ctx.player.eye);
    t.updateMatrixWorld();
    t.target.updateMatrixWorld();
  }

  private updateMoon(dt: number): void {
    if (!this.viewMoon) return;
    this.moonClock -= dt;
    if (this.moonClock <= 0) {
      this.moonClock = MOON_RAY_INTERVAL;
      const eye = this.ctx.player.eye;
      if (eye.distanceToSquared(this.moonLastEye) >= 0.05 * 0.05) {
        this.moonLastEye.copy(eye);
        this.moonProbesLeft = MOON_PROBES.length;
      }
      if (this.moonProbesLeft > 0) {
        this.moonProbesLeft--;
        const o = MOON_PROBES[this.moonProbe]!;
        this.moonProbe = (this.moonProbe + 1) % MOON_PROBES.length;
        _moonFrom.copy(eye);
        _moonFrom.x += o[0];
        _moonFrom.y += o[1];
        _moonFrom.z += o[2];
        const blocked = this.ctx.physics.raycastInto(_moonFrom, this.moonDir, MOON_REACH, CG.World, _moonHit);
        this.moonTarget = blocked ? 0 : 1;
        this.moonOpen = damp(this.moonOpen, this.moonTarget, 1 / (MOON_RAY_INTERVAL * MOON_PROBES.length), MOON_RAY_INTERVAL);
      } else if (Math.abs(this.moonOpen - this.moonTarget) >= 0.002) {
        this.moonOpen = damp(this.moonOpen, this.moonTarget, 1 / (MOON_RAY_INTERVAL * MOON_PROBES.length), MOON_RAY_INTERVAL);
      }
    }
    this.moonVis = damp(this.moonVis, this.moonOpen, 9, dt);
    this.viewMoon.intensity = this.moonIntensity * lerp(MOON_FLOOR, 1, this.moonVis);
    this.fill.intensity = lerp(FILL_DARK, FILL_MOONLIT, this.moonVis);
  }

  private sampleMotion(dt: number): void {
    const p = this.ctx.player;
    const yaw = p.yaw;
    const pitch = p.pitch;
    this.eyeAtUpdate.copy(p.eye);
    this.yawAtUpdate = yaw;
    this.pitchAtUpdate = pitch;

    const a = this.a;
    const v = p.velocity;
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const vr = v.x * cy - v.z * sy;
    const vf = -v.x * sy - v.z * cy;
    const speed = Math.hypot(v.x, v.z);
    a.speed = speed;

    const slideOn = p.sliding ? 1 : 0;
    const wallOn = p.wallRunning ? 1 : 0;
    const moved = a.sinceFire > 0.45 && a.reload < 0 && a.swing === null ? 1 : 0;
    this.slideW = damp(this.slideW, slideOn, 12, dt);
    this.wallW = damp(this.wallW, wallOn, 10, dt);
    this.airW = damp(this.airW, p.grounded ? 0 : 1, 7, dt);
    // Running is the default state here, so the gun only drops a little until the player is genuinely flying.
    this.runW = damp(this.runW, smoothstep(9, 16, speed) * (p.grounded ? 1 : 0.4) * moved, 8, dt);
    this.fastW = damp(this.fastW, smoothstep(22, 42, speed) * moved, 5, dt);
    this.bobW = damp(this.bobW, p.grounded || p.wallRunning ? smoothstep(0.6, 7, speed) : 0, 10, dt);
    if (p.wallSide !== 0) this.wallSide = p.wallSide;
    this.slamW = damp(this.slamW, p.state === 'slam' ? 1 : 0, 14, dt);
    // A stand-in player answers every read with a proxy, so the layer is only trusted when it holds numbers.
    const pose = p.moveAnim;
    this.move = pose && typeof pose.handW === 'number' ? pose : null;
    const iaidoBusy = this.execHands?.iaidoActive === true && this.iaidoView !== null && this.iaidoView.state !== 'sheathed';
    const working = a.sinceFire < 0.35 || a.reload >= 0 || a.swing !== null || a.draw < 1 || iaidoBusy;
    this.moveCalm = damp(this.moveCalm, working ? MOVE_CALM : 1, working ? 30 : 9, dt);
    const busy = a.reload >= 0 || a.swing !== null || this.akimbo || a.draw < 1 || iaidoBusy;
    this.handFree = damp(this.handFree, busy ? 0 : 1, 16, dt);
    // A blow is struck from the right hand, so a swing or Iaido draw takes the weapon back at once and the hand-off rides its wind-up.
    this.swapFree = damp(this.swapFree, busy || this.offhand.leftWeight > 0.001 ? 0 : 1, a.swing !== null || iaidoBusy ? 40 : 16, dt);
    this.swapW = this.move ? this.move.swap * this.swapFree : 0;
    if (this.swapW < 1e-3) this.swapW = 0;
    this.gunSide = 1 - 2 * this.swapW;

    if (dt > 0) {
      const yawRate = soft(wrapAngle(yaw - this.lastYaw) / dt, 9);
      const pitchRate = soft((pitch - this.lastPitch) / dt, 7);
      // Look lag: the gun trails the camera, and rolls into the turn.
      this.lookR.step(dt, -pitchRate * 0.0105, -yawRate * 0.0125, yawRate * 0.012);
      this.lookP.step(dt, yawRate * 0.0034, -pitchRate * 0.0026, 0);
      // Body inertia, with soft limits because speed has no cap in this game.
      this.moveP.step(dt, -soft(vr, 34) * 0.00095, soft(-v.y, 40) * 0.00055, soft(vf, 40) * 0.0006);
      this.moveR.step(dt, 0, -soft(vr, 34) * 0.0016, -soft(vr, 34) * 0.0052);
    }
    this.lastYaw = yaw;
    this.lastPitch = pitch;
  }

  /**
   * Where the move under way wants each wrist, in the view. On a wall, a lip or a pole that is the real place in the world the
   * hand is on (`bodyView.ts`), so looking about leaves the hand where it is. Everything else is a pose on the screen.
   */
  private placeMoveHands(): void {
    const mv = this.move;
    if (!mv) return;
    const holds = mv.holds;
    this.bodyView.frame(this.ctx, mv.tumble ?? 0, mv.tumbleRoll ?? 0);
    const { onL: l, onR: r } = this;
    const right = mv.handSide > 0;
    l.p.set(mv.handX, mv.handY, mv.handZ);
    l.q.setFromEuler(_eu.set(mv.handPitch, mv.handYaw, mv.handRoll));
    l.curl = r.curl = mv.handCurl ?? 0;
    const pull = right ? undefined : mv.pullHand;
    if (pull) {
      r.p.set(pull.x, pull.y, pull.z);
      r.q.setFromEuler(_eu.set(pull.pitch, pull.yaw, 0));
      r.curl = pull.curl;
    } else {
      r.p.set(-mv.handX, mv.handY, mv.handZ);
      r.q.setFromEuler(_eu.set(mv.handPitch, -mv.handYaw, -mv.handRoll));
    }
    const w = holds ? mv.holdW ?? 0 : 0;
    if (!holds || w <= 0) return;
    if (holds.handL.on) {
      this.bodyView.hand(holds.handL, -1, _p, _q);
      l.p.lerp(_p, w);
      l.q.slerp(_q, w);
      l.curl += (holds.handL.curl - l.curl) * w;
    }
    if (holds.handR.on) {
      this.bodyView.hand(holds.handR, 1, _p, _q);
      r.p.lerp(_p, w);
      r.q.slerp(_q, w);
      r.curl += (holds.handR.curl - r.curl) * w;
    }
  }

  private stepTimers(dt: number): void {
    const a = this.a;
    a.sinceFire += dt;
    if (a.sinceCycle >= 0) a.sinceCycle += dt;
    a.sinceDraw += dt;
    a.heat = Math.max(0, a.heat - dt * (a.sinceFire > 0.25 ? 0.28 : 0.05));

    if (this.drawLeft > 0) {
      this.drawLeft -= dt;
      a.draw = clamp(1 - this.drawLeft / this.drawSeconds);
      a.sinceDraw = 0;
      if (this.drawLeft <= 0) {
        a.draw = 1;
        this.settle.v -= 2.2;
      }
    }
    if (a.reload >= 0) {
      this.reloadLeft -= dt;
      a.reload = clamp(1 - this.reloadLeft / a.reloadSeconds);
      if (this.reloadLeft <= 0 || (!this.ctx.weapons.reloading && a.reload > 0.02)) {
        a.reload = -1;
        a.reloadShells = 0;
        a.reloadFromEmpty = false;
      }
    }
    if (a.swing) {
      // The move's own clock always runs at speed, so drag never makes a move end late.
      const step = dt / a.swingSeconds;
      const was = this.swingClock;
      this.swingClock += step;
      if (this.swingClock >= 1) {
        this.dragLeft = 0;
        this.swingLag = 0;
      } else if (this.dragLeft > 0) {
        const t = Math.min(dt, this.dragLeft);
        this.dragLeft -= t;
        this.swingLag += (t / a.swingSeconds) * (1 - this.dragShare);
      } else if (this.swingLag > 0) {
        this.swingLag = was < 1 && this.swingClock < 1 ? this.swingLag * (1 - this.swingClock) / (1 - was) : 0;
      }
      a.swingP = this.swingClock - this.swingLag;
      if (a.swing === 'claymoreFlip') {
        claymoreFlipCues(this.ctx, was, a.swingP);
        a.flipBlood = this.weaponBlood('greatsword');
        if (a.swingP >= 1) a.swing = null;
      }
      if (a.contact >= 0) a.contact += dt;
      if (a.swing !== 'windup' && a.swing !== 'load' && this.swingClock >= 1 + a.recover / a.swingSeconds) a.swing = null;
    }
    if (a.parry >= 0) {
      a.parry += dt / a.parrySeconds;
      if (a.parry >= 1) a.parry = -1;
    }
    if (this.holstered) this.holsterW = Math.min(1, this.holsterW + dt * this.holsterRate);

    const def = this.def;
    if (def?.spinMax) {
      const scale = this.look(def, 'spinScale')?.spinScale ?? 1;
      const target = a.charge * def.spinMax * scale;
      a.spinRate = damp(a.spinRate, target, target > a.spinRate ? 7 * scale : 2.4, dt);
      a.spin += a.spinRate * dt;
    }
    this.scopeW = damp(this.scopeW, this.scoped ? 1 : 0, 18, dt);
  }

  private stepSprings(dt: number): void {
    this.recoilP.step(dt);
    this.recoilR.step(dt);
    this.recoilLP.step(dt);
    this.recoilLR.step(dt);
    this.settle.step(dt);
  }

  private readAmmo(def: ViewDef): void {
    const a = this.a;
    const am = this.ctx.weapons.ammo(def.id as WeaponId);
    a.mag = am.mag;
    a.magSize = am.magSize;
    a.reserve = am.reserve;
    const bucket = Math.round(a.charge * 20);
    // Drawn again on a new fit too, and after the shop's studio drew a dressed clone on the screen this gun shares with it.
    const fit = (this.ctx.weapons as { fittedVersion?: number }).fittedVersion ?? 0;
    const rest = restScreens();
    if (a.mag !== this.lastMag || a.reserve !== this.lastReserve || bucket !== this.lastBucket || fit !== this.lastFit || rest !== this.lastRest) {
      this.lastMag = a.mag;
      this.lastReserve = a.reserve;
      this.lastBucket = bucket;
      this.lastFit = fit;
      this.lastRest = rest;
      def.readout?.(a);
    }
  }

  private composeGun(def: ViewDef, a: Anim): void {
    const t = a.time;
    const idle = 1 - this.bobW;
    const p = _pos.set(def.pos[0], def.pos[1], def.pos[2]);
    const r = _rot.set(def.rot[0], def.rot[1], def.rot[2]);

    // Aim down sights: the sight comes onto the eye line, square to the view. x goes in before the hand-off's mirror, which
    // multiplies it by the gun's side, so the sight is centred from either hand. Sway falls to `ADS_SWAY` of itself.
    // A fitted optic (the Harrow's red dot) brings its own sight picture.
    const fit = this.look(def, 'sight');
    const sight = (fit ? this.sightAt(def, fit) : undefined) ?? def.sight;
    const aim = sight ? this.aimW : 0;
    if (sight && aim > 0) {
      // Iron sights: pitch so the rear lines up with the front, then put the front on the eye line.
      const rear = fit?.rear !== undefined ? fit.rear : def.rear;
      const pitch = rear ? Math.atan2(rear[1] - sight[1], rear[2] - sight[2]) : 0;
      const c = Math.cos(pitch);
      const s = Math.sin(pitch);
      const y = sight[1] * c - sight[2] * s;
      const z = sight[1] * s + sight[2] * c;
      p.x = lerp(p.x, -sight[0] * this.gunSide, aim);
      p.y = lerp(p.y, -y, aim);
      p.z = lerp(p.z, -(fit?.relief ?? def.relief ?? RELIEF) - z, aim);
      r.set(lerp(r.x, pitch, aim), r.y * (1 - aim), r.z * (1 - aim));
    }
    const sway = 1 - (1 - ADS_SWAY) * aim;

    // Akimbo pushes the main gun out to make room.
    const ak = this.akimboW;
    p.x += ak * 0.045;
    p.y -= ak * 0.015;
    r.y -= ak * 0.1;

    // Breathing: the slowest layer, gone once the player moves.
    const breath = idle * sway;
    p.y += Math.sin(t * 1.35) * 0.0013 * breath;
    p.x += Math.sin(t * 0.82 + 1) * 0.0008 * breath;
    r.x += Math.sin(t * 1.35 + 0.6) * 0.0028 * breath;
    r.z += Math.sin(t * 0.61) * 0.0022 * breath;

    // Synced to the footfalls CameraRig bobs to: side sway once per stride pair, drop on every footfall.
    const phase = this.ctx.player.stridePhase * Math.PI;
    const bob = this.bobW * sway;
    p.x += Math.cos(phase) * 0.0062 * bob;
    if (def.id === 'sword' || def.id === 'greatsword') {
      // The same soft footfalls as the sheathed carry. The point trails the hands.
      p.y += Math.cos(phase * 2) * 0.0039 * bob;
      r.z += Math.cos(phase - 0.24) * 0.012 * bob;
      r.x -= Math.cos(phase * 2 - 0.36) * 0.004 * bob;
    } else {
      p.y += (0.0039 - Math.abs(Math.sin(phase)) * 0.0078) * bob;
      r.z += Math.cos(phase) * 0.012 * bob;
      r.x += (Math.abs(Math.sin(phase)) - 0.5) * 0.008 * bob;
    }

    // Pose layers.
    const run = this.runW;
    p.x += run * 0.006;
    p.y -= run * 0.014;
    p.z += run * 0.012;
    r.x -= run * 0.05;
    r.y += run * 0.09;
    r.z -= run * 0.07;

    const fast = this.fastW;
    p.x += fast * 0.018;
    p.y -= fast * 0.02;
    p.z += fast * 0.03;
    r.x -= fast * 0.14;
    r.y += fast * 0.14;
    r.z -= fast * 0.13;

    const slide = this.slideW;
    p.x -= slide * 0.014;
    p.y += slide * 0.012;
    p.z += slide * 0.008;
    r.z += slide * 0.2;
    r.x += slide * 0.04;

    // The hand-off: the gun goes over to the left hand as its mirror image in place, but it is the same model, so the eye
    // sees its other side. It dips under the view on the way across. Every side-to-side term after this one is mirrored by
    // `m`; the motion springs, which answer the body and not the hand, are not.
    const sw = this.swapW;
    const m = this.gunSide;
    if (sw > 0) {
      p.x *= m;
      r.y *= m;
      r.z *= m;
      const arc = Math.sin(Math.PI * sw);
      p.y -= 0.03 * arc;
      p.z += 0.02 * arc;
      r.x -= 0.18 * arc;
    }

    const wall = this.wallW * this.wallSide * sway;
    p.x -= wall * 0.016;
    r.z -= wall * 0.17;
    r.y += wall * 0.03;

    // Slam: gun thrown up and forward as the player drives down.
    p.y += this.slamW * 0.05;
    r.x += this.slamW * 0.25;

    // Air: a slight float as the arms lose their ground reference.
    p.y += this.airW * 0.006;

    // The body layer: what a mantle, a vault, a hard landing and the rest do to the weapon.
    const mv = this.move;
    if (mv) {
      const c = Math.max(this.moveCalm, mv.pullHand?.weight ?? 0);
      p.x += mv.gunX * c * m;
      p.y += mv.gunY * c;
      p.z += mv.gunZ * c;
      r.x += mv.gunPitch * c;
      r.y += mv.gunYaw * c * m;
      r.z += mv.gunRoll * c * m;
    }

    // Sparta kick / head stomp: whip the held weapon sharply down and aside so the boot owns the center of the view.
    const kd = this.legs.kickDip;
    if (kd > 0) {
      const e = kd * kd * (3 - 2 * kd);
      p.x += 0.085 * e * m;
      p.y -= 0.145 * e;
      p.z += 0.068 * e;
      r.x -= 0.38 * e;
      r.y -= 0.22 * e * m;
      r.z -= 0.36 * e * m;
    }

    p.x += (this.lookP.x.x + this.moveP.x.x) * sway;
    p.y += (this.lookP.y.x + this.moveP.y.x) * sway;
    p.z += this.moveP.z.x * sway;
    // In bayonet guard the long end trails a turn around the grip. Use the
    // existing damped look springs so the motion survives a sudden reversal.
    // Give that extra travel back before contact and leave rifle aim alone.
    let lookWeight = 1;
    if (def.id === 'furrow' && a.bayonet > 0) {
      const free = a.swing ? 1 - smoothstep(0, 0.15, a.swingP) + smoothstep(0.72, 1, a.swingP) : 1;
      lookWeight += 0.72 * free * a.bayonet * (1 - aim);
    }
    r.x += (this.lookR.x.x * lookWeight + this.moveR.x.x) * sway;
    r.y += (this.lookR.y.x * lookWeight + this.moveR.y.x) * sway;
    r.z += (this.lookR.z.x + this.moveR.z.x) * sway;

    // Recoil and clip motion.
    p.x += this.recoilP.x.x + a.gunP.x * m;
    p.y += this.recoilP.y.x + a.gunP.y;
    p.z += this.recoilP.z.x + a.gunP.z + this.settle.x * 0.008;
    r.x += this.recoilR.x.x + a.gunR.x + this.settle.x * 0.02;
    r.y += this.recoilR.y.x + a.gunR.y * m;
    r.z += this.recoilR.z.x + a.gunR.z * m;

    // Draw and holster share one curve.
    const raise = a.draw < 1 ? 1 - outBack(a.draw, 1.2) : 0;
    const lower = inQuad(this.holsterW);
    const k = Math.max(raise, lower, this.akDrop);
    p.y += k * DRAW_Y;
    p.z += k * DRAW_Z;
    r.x += k * DRAW_PITCH;
    r.z += k * DRAW_ROLL * m;

    // Scope: the gun comes up to the eye just before the overlay takes over. A gun with a `scopeEye` (the autocannon's sight,
    // off its left flank) brings that onto the eye line; one without brings its middle in.
    const sc = this.scopeW;
    const eye = def.scopeEye;
    p.x -= sc * (eye ? def.pos[0] + eye[0] : def.pos[0] * 0.9) * m;
    p.y += sc * (eye ? -(def.pos[1] + eye[1]) : 0.05);
    r.y -= sc * def.rot[1] * m;

    this.gun.position.copy(p);
    this.gunRot.copy(r);
    _gunEuler.set(r.x, r.y, r.z);
    this.gun.quaternion.setFromEuler(_gunEuler);
    // A katana in its sheath has no loose blade, even while an execution still has the arms at its end (the iaido layer
    // cannot take them yet, and the drawn sword would rise into view for those frames).
    const sheathed = def.id === 'sword' && this.iaidoView?.state === 'sheathed';
    this.gun.visible = this.holsterW < 1 && this.scopeW < 0.9 && !this.execHands?.iaidoActive && !sheathed;
  }

  private composeLeftGun(def: ViewDef, b: Anim): void {
    const rise = 1 - outCubic(this.akimboW);
    const p = _pos.set(def.pos[0], def.pos[1], def.pos[2]);
    const r = _rot.set(def.rot[0], def.rot[1], def.rot[2]);
    p.x += this.lookP.x.x + this.moveP.x.x * 0.8 + this.recoilLP.x.x + b.gunP.x;
    p.y += this.lookP.y.x + this.moveP.y.x * 0.8 + this.recoilLP.y.x + b.gunP.y - rise * 0.3;
    p.z += this.moveP.z.x + this.recoilLP.z.x + b.gunP.z;
    r.x += this.lookR.x.x + this.moveR.x.x + this.recoilLR.x.x + b.gunR.x - rise * 0.8;
    r.y += this.lookR.y.x + this.moveR.y.x + this.recoilLR.y.x + b.gunR.y;
    r.z += this.lookR.z.x + this.moveR.z.x + this.recoilLR.z.x + b.gunR.z;
    // An akimbo reload takes it down with the right one, as a holster does, mirrored; so does the left hand's own work.
    const drop = Math.max(this.akDrop, this.leftAway);
    p.y += drop * DRAW_Y;
    p.z += drop * DRAW_Z;
    r.x += drop * DRAW_PITCH;
    r.z -= drop * DRAW_ROLL;
    const phase = this.ctx.player.stridePhase * Math.PI;
    p.x -= Math.cos(phase) * 0.0062 * this.bobW;
    p.y -= Math.abs(Math.cos(phase)) * 0.0078 * this.bobW;
    // The same run, sprint and slide layers as the main gun, mirrored, or Berserk's speed leaves the left gun standing still.
    const run = this.runW;
    const fast = this.fastW;
    const slide = this.slideW;
    p.x -= run * 0.006 + fast * 0.018 - slide * 0.014;
    p.y -= run * 0.014 + fast * 0.02 - slide * 0.012;
    p.z += run * 0.012 + fast * 0.03 + slide * 0.008;
    r.x -= run * 0.05 + fast * 0.14 - slide * 0.04;
    r.y -= run * 0.09 + fast * 0.14;
    r.z += run * 0.07 + fast * 0.13 + slide * 0.2;
    // The body layer, mirrored.
    const mv = this.move;
    if (mv) {
      const c = this.moveCalm;
      p.x -= mv.gunX * c;
      p.y += mv.gunY * c;
      p.z += mv.gunZ * c;
      r.x += mv.gunPitch * c;
      r.y -= mv.gunYaw * c;
      r.z -= mv.gunRoll * c;
    }
    const kd = this.legs.kickDip;
    if (kd > 0) {
      const e = kd * kd * (3 - 2 * kd);
      p.x -= 0.085 * e;
      p.y -= 0.145 * e;
      p.z += 0.068 * e;
      r.x -= 0.38 * e;
      r.y += 0.22 * e;
      r.z += 0.36 * e;
    }
    this.gunL.position.copy(p);
    this.gunLRot.copy(r);
    _gunEuler.set(r.x, r.y, r.z);
    this.gunL.quaternion.setFromEuler(_gunEuler);
    this.gunL.visible = this.gun.visible && drop < 0.995;
  }

  /** Finds a socket on the model, or a view-space anchor on the rig. */
  socket(model: Model, name: string): THREE.Object3D | null {
    return model.sockets[name] ?? this.anchors[name] ?? this.offhand.sockets[name] ?? null;
  }

  /** Sets `held`: the share of the result that is the hand's own grip socket, against a clip's reach for a magazine. */
  private resolveHand(h: HandCtl, model: Model, outP: THREE.Vector3, outQ: THREE.Quaternion): boolean {
    this.held = 0;
    if (!h.base) return false;
    const base = this.socket(model, h.base);
    if (!base) return false;
    base.updateWorldMatrix(true, false);
    base.matrixWorld.decompose(outP, outQ, _s);
    this.held = 1;
    for (let i = 0; i < h.steps; i++) {
      const s = this.socket(model, h.names[i]!);
      if (!s) continue;
      s.updateWorldMatrix(true, false);
      s.matrixWorld.decompose(_p, _q, _s);
      const w = h.weights[i]!;
      outP.lerp(_p, w);
      outQ.slerp(_q, w);
      this.held += ((h.names[i] === h.base ? 1 : 0) - this.held) * w;
    }
    outP.add(h.nudge);
    return true;
  }

  private solveArms(def: ViewDef, defLeft: ViewDef | null, akimbo: boolean, dt: number): void {
    // An execution owns both arms and solves them itself, late (execution.ts).
    if (this.execHands.owns) return;
    const a = this.a;
    const shown = this.gun.visible;
    const check = this.aimW < 0.12 && !this.stabBody && a.reload < 0 ? this.response : undefined;
    const off = this.offhand;
    const bladeHeight = (def.id === 'sword' || def.id === 'greatsword') && (a.swing === 'load' || a.swing === 'heavyOverhead')
      ? this.gun.position.y : 0;
    // The long punches and Claymore arcs can bring the solver's sliding shoulder into view.
    const anchorSleeve = def.id === 'greatsword' || def.id === 'fists';
    const rightOk = shown && this.resolveHand(a.right, def.model, _a, _qa);
    const heldR = this.held;
    const mv = this.move;
    // In the hand-off the left hand takes the right hand's grip, mirrored across the gun, while the right goes to the wall.
    const sw = rightOk ? this.swapW : 0;
    if (sw > 0) this.mirrorGrip(def.id, _a, _qa, _c, _qc);
    this.armR.mesh.visible = rightOk;
    if (rightOk) {
      let hand = a.right;
      const pull = mv?.handSide === -1 ? mv.pullHand : undefined;
      const ww = (mv && mv.handSide > 0 ? mv.handW : pull?.weight ?? 0) * this.swapFree;
      if (mv && ww > 0.001) {
        _a.lerp(this.onR.p, ww);
        _qa.slerp(this.onR.q, ww);
        const out = this.wallHand.pose;
        const open = (pull ? 1 : mv.handOpen) * ww;
        const curl = this.onR.curl;
        for (let i = 0; i < out.length; i++) {
          const finger = HANDS.open[i]! + (HANDS.foregrip[i]! - HANDS.open[i]!) * curl;
          out[i] = hand.pose[i]! + (finger - hand.pose[i]!) * open;
        }
        this.wallHand.fingerRate = 22;
        hand = this.wallHand;
      }
      this.fingers(this.armR, hand, dt);
      this.armR.applyPose();
      const grip = heldR * (1 - ww);
      const shoulder = shoulderTarget(SHOULDER_R, bladeHeight, grip * a.right.shoulderLift);
      this.armR.solve(_a, _qa, shoulder, POLE_R, grip, forearmTarget(_qa, grip * a.right.alignForearm), anchorSleeve,
        check?.bend(this.bloodClock + dt, 1, grip));
    }

    let leftOk = shown && this.resolveHand(a.left, def.model, _b, _qb);
    if (leftOk && this.flickReturn > 0) {
      const w = smoothstep(0, 1, this.flickReturn);
      _b.lerp(this.flickLeft, w);
      _qb.slerp(this.flickLeftQ, w);
    }
    // Both ends of the Furrow's grip change are supports. Keep the elbow smooth
    // across the switch, then straighten the sleeve as the hand extends.
    const bladeGrip = def.id === 'furrow' && a.left.base === 'gripLBlade';
    let heldL = bladeGrip ? 1 - 0.58 * smoothstep(0, 0.16, -a.gunP.z) : this.held;
    let hand = a.left;
    const gw = smoothstep(0.15, 0.6, sw);
    if (gw > 0) {
      // A one-handed weapon has no left hand to start from: it comes up from below.
      if (!leftOk) {
        this.anchors.pouchL!.matrixWorld.decompose(_b, _qb, _s);
        leftOk = true;
      }
      _b.lerp(_c, gw);
      _qb.slerp(_qc, gw);
      heldL += (heldR - heldL) * gw;
      const out = this.swapHand.pose;
      for (let i = 0; i < out.length; i++) out[i] = hand.pose[i]! + (a.right.pose[i]! - hand.pose[i]!) * gw;
      this.swapHand.trigger = a.right.trigger * gw;
      hand = this.swapHand;
    }
    if (akimbo && defLeft) {
      const k = this.akimboW;
      if (this.resolveHand(this.a2.left, defLeft.model, _p, _q)) {
        if (!leftOk) { _b.copy(_p); _qb.copy(_q); leftOk = true; }
        _b.lerp(_p, k);
        _qb.slerp(_q, k);
        heldL += (this.held - heldL) * k;
        hand = this.a2.left;
      }
    }
    // The off-hand device takes the left hand from the gun.
    const ow = off.leftWeight;
    if (ow > 0.001) {
      off.hand.matrixWorld.decompose(_p, _q, _s);
      if (!leftOk) { _b.copy(_p); _qb.copy(_q); leftOk = true; }
      _b.lerp(_p, ow);
      _qb.slerp(_q, ow);
      hand = off.ctl;
    }
    // A move takes the hand last and gives way to everything above: a ledge, the top of cover, a wall, the floor.
    const mw = mv && shown && mv.handSide < 0 ? mv.handW * this.handFree * (1 - ow) : 0;
    if (mv && mw > 0.001) {
      if (!leftOk) {
        // One-handed carry has no support socket. Reach up from the belt.
        this.anchors.pouchL!.matrixWorld.decompose(_b, _qb, _s);
        leftOk = true;
        heldL = 0;
      }
      _b.lerp(this.onL.p, mw);
      _qb.slerp(this.onL.q, mw);
      const open = mv.handOpen * mw;
      const out = this.moveHand.pose;
      for (let i = 0; i < out.length; i++) {
        const finger = HANDS.open[i]! + (HANDS.foregrip[i]! - HANDS.open[i]!) * this.onL.curl;
        out[i] = hand.pose[i]! + (finger - hand.pose[i]!) * open;
      }
      this.moveHand.fingerRate = 22;
      hand = this.moveHand;
    }
    this.armL.mesh.visible = leftOk;
    if (leftOk) {
      this.fingers(this.armL, hand, dt);
      this.armL.applyPose();
      const grip = heldL * (1 - ow) * (1 - mw);
      const shoulder = shoulderTarget(SHOULDER_L, bladeHeight, grip * a.left.shoulderLift);
      this.armL.solve(_b, _qb, shoulder, POLE_L, grip, forearmTarget(_qb, grip * a.left.alignForearm), anchorSleeve || bladeGrip,
        check?.bend(this.bloodClock + dt, -1, grip));
    }
  }

  /** The right hand's target on the gun, reflected across the gun's own centre plane, for the left arm (itself a reflection). */
  private mirrorGrip(id: string, p: THREE.Vector3, q: THREE.Quaternion, outP: THREE.Vector3, outQ: THREE.Quaternion): void {
    _mInv.copy(this.gun.matrixWorld).invert();
    _mHand.compose(p, q, _one).premultiply(_mInv).decompose(outP, outQ, _s);
    outP.x = -outP.x;
    outQ.y = -outQ.y;
    outQ.z = -outQ.z;
    const nudge = LEFT_GRIP[id];
    if (nudge) {
      outP.x += nudge[0];
      outP.y += nudge[1];
      outP.z += nudge[2];
    }
    _mHand.compose(outP, outQ, _s).premultiply(this.gun.matrixWorld).decompose(outP, outQ, _s);
  }

  private fingers(arm: Arm, h: HandCtl, dt: number): void {
    const out = arm.pose;
    const src = h.pose;
    const k = 1 - Math.exp(-h.fingerRate * dt);
    for (let i = 0; i < out.length; i++) out[i] = out[i]! + (src[i]! - out[i]!) * k;
    if (h.trigger > 0) {
      out[4] = out[4]! + h.trigger * 0.16;
      out[5] = out[5]! + h.trigger * 0.3;
    }
  }

  private updateLooks(dt: number): void {
    const u = this.mats.uniforms;
    u.uClock.value = this.a.time;
    this.perkHeat = damp(this.perkHeat, this.perkHeatOn ? 1 : 0, this.perkHeatOn ? 8 : 2, dt);
    u.uPerkHeat.value = this.perkHeat;
    this.rage = damp(this.rage, this.rageOn ? 1 : 0, this.rageOn ? 10 : 3, dt);
    // A heartbeat, not a sine: quick double thump, then rest.
    const beat = (this.a.time * 1.9) % 1;
    const thump = Math.exp(-beat * 9) + 0.7 * Math.exp(-Math.abs(beat - 0.26) * 16);
    u.uBerserk.value = this.rage * (0.32 + thump * 0.85);
    if (this.frostLeft > 0) this.frostLeft -= dt;
    this.frost = damp(this.frost, this.frostLeft > 0 ? 1 : 0, this.frostLeft > 0 ? 7 : 0.9, dt);
    u.uFrost.value = this.frost;
    u.uGunHeat.value = Math.max(this.a.heat, this.a.bladeHeat);
    // The depth pass handles foreground limbs. The viewmodel can be much shorter than gameplay reach,
    // so the buried part must also disappear when the entire enemy is behind the rendered tip.
    u.uSink.value = this.a.bladeCut(this.def?.bladeTip) ?? -1e4;
    this.maskScope();
    this.pollDevices();
  }

  /**
   * Aimed through a magnified optic, the gun's surfaces behind its eyepiece and inside its clear circle are not drawn
   * (VmUniforms.uScope): the circle shows the world at the camera's zoom, the reticle and the eyepiece's dark rim.
   */
  private maskScope(): void {
    const scope = this.mats.uniforms.uScope.value;
    scope.z = 0;
    const def = this.def;
    const eye = def && this.aimW >= INNER_AT ? this.look(def, 'sight')?.eye : undefined;
    const s = eye ? def!.model.sockets[eye.socket] : undefined;
    if (!eye || !s) return;
    const cam = this.ctx.render.viewCamera;
    _a.setFromMatrixPosition(s.matrixWorld).applyMatrix4(cam.matrixWorldInverse);
    const depth = -_a.z;
    if (depth <= 0) return;
    _a.applyMatrix4(cam.projectionMatrix);
    scope.set(_a.x, _a.y, eye.radius / depth / Math.tan((cam.fov * Math.PI) / 360), depth + 0.003);
    this.mats.uniforms.uScopeAspect.value = cam.aspect;
  }

  /** Grenades and call-ins have no rig calls; their public state is enough to drive the off-hand. */
  private pollDevices(): void {
    const { weapons, progression, input } = this.ctx;
    const g = weapons.grenades;
    if (this.lastGrenades >= 0 && g < this.lastGrenades) this.offhand.cook();
    else if (this.offhand.cooking && this.lastGrenades >= 0 && g > this.lastGrenades && !weapons.grenadeCooking) {
      this.offhand.cancelGrenade();
    }
    this.lastGrenades = g;
    if (this.offhand.cooking && !input.isDown('grenade')) this.offhand.release();
    const t = progression.targeting;
    this.offhand.device(t ? DEVICE[t] : null);
  }

  private updateWrist(dt: number): void {
    const s = this.armL.screen;
    if (!s) return;
    this.wristClock -= dt;
    if (this.wristClock > 0) return;
    this.wristClock = 0.1;
    const { player } = this.ctx;
    const hp = Math.ceil(player.health);
    const ar = Math.ceil(player.armor);
    const mx = player.maxHealth;
    const key = `${hp}|${ar}|${Math.round(this.a.speed)}`;
    if (key === this.lastWrist) return;
    this.lastWrist = key;
    const { g, canvas, texture } = s;
    const w = canvas.width;
    const h = canvas.height;
    g.fillStyle = '#0c0606';
    g.fillRect(0, 0, w, h);
    // The Bureau's red; amber when he is low, as a downed ally's beacon turns.
    const low = hp / mx < 0.3;
    const hue = low ? '#ffb030' : '#ff3a2a';
    g.fillStyle = hue;
    g.font = '700 46px "Courier New", monospace';
    g.textBaseline = 'top';
    g.fillText(String(hp).padStart(3, '0'), 8, 6);
    g.font = '700 18px "Courier New", monospace';
    g.fillText('VIT', 112, 12);
    g.fillRect(8, 58, (w - 16) * clamp(hp / mx), 9);
    g.fillStyle = '#9a9ea6';
    g.fillRect(8, 72, (w - 16) * clamp(ar / 100), 5);
    g.font = '700 22px "Courier New", monospace';
    g.fillText(`${String(Math.round(this.a.speed)).padStart(2, '0')} M/S`, 8, 88);
    texture.needsUpdate = true;
  }

  /** The smart aim's state for the clip, eased: on, locked, and the locked head's bearing off the view's centre. */
  /** `v`: the gun's smart aim, the left gun's own with the Autoraffica akimbo. */
  private readSmart(a: Anim, dt: number, v = this.ctx.weapons.smartAim): void {
    const lock = v?.on ? v.lock : null;
    // Aimed down sights the gun holds still on its sights: the smart aim's turn would throw the sight picture off.
    const free = 1 - this.aimW;
    a.smart = damp(a.smart, v?.on ? free : 0, 10, dt);
    a.lock = damp(a.lock, lock ? free : 0, 22, dt);
    if (!lock) return;
    const cam = this.ctx.render.camera;
    _smart.copy(lock).applyMatrix4(cam.matrixWorldInverse);
    const ahead = Math.max(-_smart.z, 0.1);
    a.lockYaw = damp(a.lockYaw, Math.atan2(-_smart.x, ahead), 26, dt);
    a.lockPitch = damp(a.lockPitch, Math.atan2(_smart.y, ahead), 26, dt);
  }

  /** The look of the fitted mod on `def` that sets `key` (`weapons.fitted`): its optic's sight, its can's muzzle. */
  private look(def: ViewDef, key: 'sight' | 'muzzle' | 'flip' | 'laser' | 'spinScale'): ModLook | undefined {
    const mods = def.mods;
    const fitted = this.ctx.weapons.fitted;
    if (!mods || !fitted) return undefined;
    // Mode changes independently of fittedVersion. Never cache the leaf as the rifle optic.
    if (key === 'sight' && def.launcherSight && this.aimingLauncher && fitted.has(def.launcherSight.requires)) {
      return def.launcherSight;
    }
    const ver = (this.ctx.weapons as { fittedVersion?: number }).fittedVersion;
    if (ver === undefined) {
      for (const id in mods) if (fitted.has(id as ModId) && mods[id as ModId]![key] !== undefined) return mods[id as ModId];
      return undefined;
    }
    if (ver !== this.lookCacheVer) {
      this.lookCacheVer = ver;
      this.lookCache.clear();
    }
    let entry = this.lookCache.get(def);
    if (!entry) {
      entry = {};
      for (const id in mods) {
        if (!fitted.has(id as ModId)) continue;
        const m = mods[id as ModId]!;
        if (entry.sight === undefined && m.sight !== undefined) entry.sight = m;
        if (entry.muzzle === undefined && m.muzzle !== undefined) entry.muzzle = m;
        if (entry.flip === undefined && m.flip !== undefined) entry.flip = m;
        if (entry.laser === undefined && m.laser !== undefined) entry.laser = m;
        if (entry.spinScale === undefined && m.spinScale !== undefined) entry.spinScale = m;
      }
      this.lookCache.set(def, entry);
    }
    return entry[key];
  }

  /**
   * Where the fitted sight `fit` aims from. Its own `sight`, moved with its part by every other fitted mod that moves that
   * part (`moves`, `alsoMoves`): the Ultramag's Hyper Mag lifts the reflex sight on to its taller slide, and the dot goes
   * with it, so the eye still comes up behind the dot.
   */
  private sightAt(def: ViewDef, fit: ModLook): Tuple3 | undefined {
    const base = fit.sight;
    if (!base) return undefined;
    const fitted = this.ctx.weapons.fitted;
    const ver = (this.ctx.weapons as { fittedVersion?: number }).fittedVersion;
    const entry = ver === undefined ? undefined : this.lookCache.get(def);
    if (entry?.sight === fit && entry.sightAt) return entry.sightAt;
    const at = movedSight(def, fit, fitted) ?? base;
    if (entry?.sight === fit) entry.sightAt = at;
    return at;
  }

  /** Every mod part shows only while its mod is fitted. After `resetParts`, which shows every part. */
  private dressMods(def: ViewDef): void {
    const mods = def.mods;
    if (!mods) return;
    const fitted = this.ctx.weapons.fitted;
    for (const id in mods) {
      const look = mods[id as ModId]!;
      const part = def.model.parts[look.part];
      const on = fitted?.has(id as ModId) === true;
      if (part) part.visible = on;
      if (look.also) {
        if (typeof look.also === 'string') {
          const also = def.model.parts[look.also];
          if (also) also.visible = on;
        } else {
          for (const name of look.also) {
            const also = def.model.parts[name];
            if (also) also.visible = on;
          }
        }
      }
      // Parts meant only for the shop studio / resting clone (e.g. backpack drum) stay hidden in first-person view.
      if (look.studioOnly) {
        if (typeof look.studioOnly === 'string') {
          const extra = def.model.parts[look.studioOnly];
          if (extra) extra.visible = false;
        } else {
          for (const name of look.studioOnly) {
            const extra = def.model.parts[name];
            if (extra) extra.visible = false;
          }
        }
      }
      if (look.hides && on) {
        if (typeof look.hides === 'string') {
          const own = def.model.parts[look.hides];
          if (own) own.visible = false;
        } else {
          for (const name of look.hides) {
            const own = def.model.parts[name];
            if (own) own.visible = false;
          }
        }
      }
      const moved = look.moves && on ? def.model.parts[look.moves.part] : undefined;
      if (moved) moved.position.z += look.moves!.z;
      if (look.alsoMoves && on) {
        for (const mv of look.alsoMoves) {
          const target = def.model.parts[mv.part];
          if (!target) continue;
          if (mv.x !== undefined) target.position.x += mv.x;
          if (mv.y !== undefined) target.position.y += mv.y;
          if (mv.z !== undefined) target.position.z += mv.z;
        }
      }
      const inner = look.inner ? def.model.parts[look.inner] : undefined;
      if (inner) inner.visible = this.aimW < INNER_AT || this.look(def, 'sight') !== look;
    }
    const irons = def.irons ? def.model.parts[def.irons] : undefined;
    if (irons) irons.visible = ironsUp(def, fitted);
    def.dress?.(def.model.root, fitted);
  }

  get currentDef(): ViewDef | null {
    return this.def;
  }

  get allDefs(): Record<string, ViewDef> {
    return this.defs;
  }
}
