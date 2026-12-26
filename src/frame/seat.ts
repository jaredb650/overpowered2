/**
 * The Distraint Frame: a persistent heavy-armoured Bureau walker (`4000 HP` standard) that stays on the map until destroyed.
 *
 *   Lifecycle     `deploy(feet, yaw)` parks a fresh Frame in the world; `board(feet, yaw)` deploys and climbs
 *                 straight in; `E` launches the pilot out of the back (leaving it parked with preserved health and position)
 *                 and `E` beside a parked Frame climbs back in. At 0 HP it explodes, ejecting the pilot safely.
 *   Movement      WASD walk, free mouse look, tap T to track a contact, Space jump-jets /
 *                 flight / hover, crouch in mid-air stomps (or Spider leg sweep), Shift charges / jet-mode / run,
 *                 walking tramples (or Treads crush) anyone hugging the chassis.
 *   Weapons       LMB left arm (tap `1` cycles left arm rounds/mode), RMB right arm (tap `2` cycles right arm
 *                 rounds/mode), `R` manual reload only (never cycles ammo), `G` / `V` / `B` shoulder slots 1–3
 *                 (`3` / `4` / `5` cycle shoulder rounds), `Q` smoke/flares + close concussive pulse, `F` during a boost
 *                 to kick forward or hold to chain the gauntlets, wheel zooms.
 */
import * as THREE from 'three';
import { CG, type Ctx, type LoopHandle, type PlayerDamage, type RayHit } from '../core/contracts';
import type { MissileTarget } from '../core/gameplay';
import { clamp, lerp, rand, TAU, wrapAngle } from '../core/math';
import { Ac130Rounds, ROUND_KINDS } from '../progression/callins/ac130Rounds';
import { GroundRing } from '../progression/callins/ground';
import type { MechKind } from '../progression/callins/link';
import { TELL_EVERY, type Aircraft } from '../progression/callins/shared';
import { CALLINS } from '../progression/data';
import type { ModelMaterials } from '../progression/modelkit';
import { Gun } from '../vehicles/guns';
import { GunnerSeat, type SeatRig } from '../vehicles/seat';
import { VehicleVision } from '../vehicles/vision';
import { ArmRack } from './arms';
import { FRAME_PLACES, STANDARD_CHASSIS_PLACES, StandIn } from './cockpit';
import { FrameCockpitSensor } from './cockpitSensor';
import { Walker, type WalkerIntent } from './controller';
import { FRAME, framePlan, type FrameArmWeapon } from './data';
import { BLACK_SECONDS, CIRCUITS, DISPLAY_SECONDS, equipment, IGNITION_SECONDS, ONLINE } from './ignition';
import {
  armPart, armsOf, DEFAULT_FRAME_LOADOUT, defaultLoadout, frameStats, kitIds, normalizeLoadout, paintOf, shouldersOf,
  type ArmKind, type ArmSide, type FrameLoadout, type FrameStats,
} from './loadout';
import { Boarding, HatchDrive } from './hatch';
import { FrameLaunch } from './launch';
import { ArmorDamage } from './armorDamage';
import { FrameWreckage } from './wreckage';
import { resolvePalette } from './models/palette';
import { routeOpenSeatHit } from './openSeat';
import { FrameMelee, type MeleeEvent } from './melee';
import { KICK_BLAST, kickBurst } from './kick';
import { antiFrameDamage, FrameBalance, pilotImpact } from './duel';
import { FrameThreats } from './threats';
import { FrameParts } from './parts';
import type { Sight } from './arms/types';
import {
  backhand, boostKick, crush, directionalBlow, FrameGuns, legSweep, repulsorPulse, ROUND_NAMES, shove, stomp, trample, treadCrush,
  type Arm, type ArmMount,
} from './weapons';

/**
 * Co-op: how the Frame is told to the other screens, which draw a stand-in of it (puppet.ts `FramePuppet`).
 * `pose` is `MechPose` a few times a second (with `MECH_PARKED` when standing empty), and null when destroyed or cleared.
 */
export interface FrameNet {
  pose(values: number[] | null): void;
  news(kind: MechKind, values?: number[]): void;
}

/**
 * The `flags` bitmask of a `MechPose`: continuous arm fire, jets/flight/jet-mode/hover/treads, or parked empty on the field.
 * After the 13 numbers of the pose come the loadout's `kitIds` (loadout.ts), so the others draw the parts it really wears.
 */
export const MECH_FIRING = 1;
export const MECH_JETS = 2;
export const MECH_PARKED = 4;
export const MECH_FIRING_RIGHT = 8;
export const MECH_FLYING = 16;
export const MECH_JET_MODE = 32;
export const MECH_TREADS = 64;
export const MECH_HOVER = 128;
export const MECH_AIRBORNE = 256;
export const MECH_CHARGING = 512;
export const MECH_STOMP = 1024;
export const MECH_REDLINE = 2048;
export const MECH_CLOSING = 4096;
export const MECH_KNEEL = 8192;

const UP = new THREE.Vector3(0, 1, 0);
const DOWN = new THREE.Vector3(0, -1, 0);
/** The parked body's eye over its feet, so it rides with its head in the cockpit. */
const BODY_EYE = 1.6;
const GUN_REACH = 60;
const INTERACT_GUARD = 0.25;
const RISE_SECONDS = 2.4;
const FRAME_COLOR = CALLINS.frame.color;
/** Seconds for Old Mother's 25 m emergency canopy eject arc. */
const EJECT_SECONDS = 1.65;
/** Third-person over-the-shoulder shooter camera defaults (pulled well back overlooking the active shoulder). */
const CAM_3P_BASE = 12.9;
const CAM_3P_ZOOM = 9.2;
const CAM_3P_ACTION = 17.5;
const CAM_3P_SIDE = 4.2;
const CAM_3P_SIDE_ZOOM = 3.25;
const CAM_3P_LIFT = 2.25;
const CAM_3P_LIFT_ZOOM = 1.35;
/** Pile-Driver angled slam ground-target solver constants. */
const SLAM_GROUND_NORMAL = 0.45;
const SLAM_MAX_RANGE = 58;
const SLAM_MAX_HORIZ = 42;
const SLAM_MAX_HOLD_SECONDS = 2.4;
const SLAM_ARC_SEGMENTS = 18;

interface KneelState {
  feet: THREE.Vector3;
  yaw: number;
  done: () => void;
  unprompt: (() => void) | null;
  unmark: (() => void) | null;
}

interface EjectState {
  from: THREE.Vector3;
  to: THREE.Vector3;
  t: number;
  done: () => void;
  slowed: boolean;
}

const _pivot = new THREE.Vector3();
const _to = new THREE.Vector3();
const _at = new THREE.Vector3();
const _v = new THREE.Vector3();
const _right = new THREE.Vector3();
const _cand = new THREE.Vector3();
const _origin = new THREE.Vector3();
const _hit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };
const _slamProbe = new THREE.Vector3();
const _slamHit: RayHit = { point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0, surface: 'concrete', collider: null };

function isTextInputTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}

/**
 * Resolves the Pile-Driver angled slam target on walkable ground along `(origin, aim)`,
 * clamped to `maxHoriz` m horizontally from `feet`. Aiming at a steep wall or open sky
 * smoothly projects down onto reachable ground below so the painted ring stays responsive.
 */
export function solveSlamMarker(
  physics: Ctx['physics'],
  origin: THREE.Vector3,
  aim: THREE.Vector3,
  feet: THREE.Vector3,
  out: THREE.Vector3,
  maxRange = SLAM_MAX_RANGE,
  maxHoriz = SLAM_MAX_HORIZ,
): boolean {
  let found = false;
  if (physics.raycastInto(origin, aim, maxRange, CG.World, _slamHit)) {
    if (_slamHit.normal.y >= SLAM_GROUND_NORMAL) {
      out.copy(_slamHit.point);
      found = true;
    } else {
      _slamProbe.copy(_slamHit.point).addScaledVector(_slamHit.normal, 1.0);
      if (physics.raycastInto(_slamProbe, DOWN, 120, CG.World, _slamHit)) {
        out.copy(_slamHit.point);
      } else {
        out.copy(_slamProbe);
      }
      found = true;
    }
  } else {
    const hLen = Math.hypot(aim.x, aim.z);
    if (hLen > 0.08) {
      const dist = maxHoriz * 0.65;
      _slamProbe.set(feet.x + (aim.x / hLen) * dist, feet.y + 12, feet.z + (aim.z / hLen) * dist);
    } else {
      _slamProbe.set(feet.x, feet.y + 0.5, feet.z);
    }
    if (physics.raycastInto(_slamProbe, DOWN, 140, CG.World, _slamHit)) {
      out.copy(_slamHit.point);
      found = true;
    } else {
      _slamProbe.set(feet.x, feet.y + 0.5, feet.z);
      if (physics.raycastInto(_slamProbe, DOWN, 120, CG.World, _slamHit)) {
        out.copy(_slamHit.point);
        found = true;
      }
    }
  }
  if (!found) return false;

  // Clamp horizontal reach from feet so the dive stays punchy and re-snap onto terrain at the edge.
  let dx = out.x - feet.x;
  let dz = out.z - feet.z;
  const horiz = Math.hypot(dx, dz);
  if (horiz > maxHoriz) {
    const scale = maxHoriz / horiz;
    dx *= scale;
    dz *= scale;
    _slamProbe.set(feet.x + dx, Math.max(feet.y, out.y) + 14, feet.z + dz);
    if (physics.raycastInto(_slamProbe, DOWN, 140, CG.World, _slamHit)) {
      out.copy(_slamHit.point);
    } else {
      out.set(feet.x + dx, Math.min(out.y, feet.y), feet.z + dz);
    }
  }

  // Never paint a landing spot significantly above the mech's current altitude (drop down beneath instead).
  if (out.y > feet.y + 1.5) {
    _slamProbe.set(feet.x + dx * 0.45, feet.y + 0.5, feet.z + dz * 0.45);
    if (physics.raycastInto(_slamProbe, DOWN, 120, CG.World, _slamHit)) {
      out.copy(_slamHit.point);
    } else {
      _slamProbe.set(feet.x, feet.y + 0.5, feet.z);
      if (physics.raycastInto(_slamProbe, DOWN, 120, CG.World, _slamHit)) out.copy(_slamHit.point);
      else out.set(feet.x, feet.y - 1, feet.z);
    }
  }
  return true;
}

export class Frame {
  readonly walker: Walker;
  readonly guns: FrameGuns;
  readonly parts = new FrameParts();
  /** True while a live Frame stands in the world (either parked or piloted). */
  deployed = false;
  /** True while Old Mother is breaching the hull prior to canopy eject. */
  breach = false;
  private readonly body: StandIn;
  readonly hatch: HatchDrive;
  private readonly climb: Boarding;
  private readonly launch = new FrameLaunch();
  private rideSeconds = Infinity;
  private readonly armor: ArmorDamage;
  private readonly wreckage: FrameWreckage;
  private readonly sensor = new FrameCockpitSensor();
  /** The arm guns, built per side and kind as the loadout wants them (arms.ts). */
  private readonly rack: ArmRack;
  /** The loadout this Frame is built from (loadout.ts), and what its parts add up to. */
  private kitNow: FrameLoadout = defaultLoadout();
  private stats: FrameStats = frameStats(this.kitNow);
  private seat: GunnerSeat | null = null;
  private readonly frame = new THREE.Quaternion();
  /** The eye, as posed this frame. */
  private readonly eye = new THREE.Vector3();
  private readonly intent: WalkerIntent = { moveX: 0, moveZ: 0, viewYaw: 0, jet: false, stomp: false, charge: false, chargeHeld: false, viewPitch: 0, slamAiming: false };
  /** The hull sinking on its legs, metres (negative is down), and how fast: a critically damped spring back to 0. */
  private dip = 0;
  private dipV = 0;
  private readonly melee = new FrameMelee();
  private readonly contact = new THREE.Vector3();
  private flameIn = 0;
  private scrapeIn = 0;
  private brakeReady = false;
  private smokeFxIn = 0;
  private interactGuard = 0;
  /** Nearby mission interactions (e.g. an upgrade installation) take priority over exit. */
  interactionReserved?: () => boolean;
  private trampleClock = 0;
  private readonly trampleTimes = new Map<number, number>();
  private wasStomping = false;
  // Reach past the capsule skin, so the walker can fold a truck that stopped its forward sweep.
  private readonly footprint: import('../vehicles/drive/impact').Footprint = {
    halfWidth: FRAME.body.radius + 0.12, halfLength: FRAME.body.radius + 0.12,
  };
  private readonly struck = new Set<number>();
  private coreLoop: LoopHandle | null = null;
  private jetLoop: LoopHandle | null = null;
  private servo: LoopHandle | null = null;
  private servoQuiet = 0;
  private readonly intercept = (damage: PlayerDamage): boolean => this.hit(damage);
  private unmark: (() => void) | null = null;
  private unprompt: (() => void) | null = null;
  private readonly markerPos = new THREE.Vector3();
  private readonly promptPos = new THREE.Vector3();
  private rise = 1;
  private ignitionTime = IGNITION_SECONDS;
  private sapperLeft = -1;
  private sapperBeepIn = 0;
  private sapperSide: -1 | 1 = 1;
  private kneelState: KneelState | null = null;
  private ejectState: EjectState | null = null;
  private collapsedPose: { feet: THREE.Vector3; yaw: number } | null = null;
  private aircraftAdapter: Aircraft | null = null;
  /** Third-person over-the-shoulder chase camera (`X` / `F5`) and right/left shoulder swap (`Z` / `H`). */
  private _thirdPerson = false;
  private readonly threats = new FrameThreats();
  /** Active over-the-shoulder camera side: `+1` = right shoulder (default), `-1` = left shoulder. */
  private _shoulderSide: 1 | -1 = 1;
  readonly balance = new FrameBalance(0.56, 1.8);
  private dodge = 0;
  private scanIn = 0;
  private opponent: MissileTarget | null = null;
  private focus: MissileTarget | null = null;
  private focusMiss = 0;
  private camClearance = Infinity;
  private camLift = CAM_3P_LIFT;
  private camDist3P = CAM_3P_BASE;
  private camSide3P = CAM_3P_SIDE;
  /** Reusable mech-plane 3P weapon sight so hitscan & projectile rays start beside the chassis along the exact crosshair line. */
  private readonly gunSight3P: Sight = {
    view: { position: new THREE.Vector3(), yaw: 0, pitch: 0, roll: 0, shake: 1 },
    aim: new THREE.Vector3(0, 0, -1),
    point: new THREE.Vector3(),
    range: 0,
  };
  private keyBound = false;
  private readonly onViewKey = (e: KeyboardEvent): void => {
    if (!this.occupied || e.repeat || isTextInputTarget(e.target)) return;
    if (e.code === 'F5') {
      e.preventDefault();
      this.toggleThirdPerson();
    }
  };
  /** Mid-air Pile-Driver angled slam target painter state and 3D ground ring + dive arc visuals. */
  private _slamAiming = false;
  private _slamValid = false;
  private _slamHoldTime = 0;
  private _slamClock = 0;
  private readonly _slamTarget = new THREE.Vector3();
  private readonly slamRing: GroundRing | null;
  private readonly slamLine: THREE.Line | null;
  private readonly slamLinePos: Float32Array | null;
  private readonly slamLineMat: THREE.LineBasicMaterial | null;
  /** Co-op: set while there are other players to tell (callins/manager.ts). */
  net: FrameNet | null = null;
  private tellIn = 0;
  private told = false;

  constructor(private readonly ctx: Ctx, materials: ModelMaterials, private readonly rig: SeatRig, private readonly onBoard: () => void) {
    const { scene } = ctx.render;
    this.walker = new Walker(ctx.physics, ctx.world.bounds?.min?.y ?? -Infinity);
    this.body = new StandIn(materials, scene);
    this.hatch = new HatchDrive(ctx, this.body);
    this.climb = new Boarding(ctx);
    const cancel = () => this.cancelClimb();
    ctx.events.on('campaign:complete', cancel);
    ctx.events.on('run:end', cancel);
    ctx.events.on('player:died', cancel);
    this.armor = new ArmorDamage(ctx);
    this.wreckage = new FrameWreckage(ctx, materials);
    // The standard Frame's guns and Foreclosure's howitzer now; any other only when a loadout first wears it.
    this.rack = new ArmRack(materials, scene, [['left', 'rotary'], ['right', 'cannon40'], ['right', 'howitzer105']]);
    // Each arm is whichever gun its side carries now.
    const arm = (side: ArmSide): Arm => ({
      pivot: out => out.copy(this.armGun(side).root.position),
      plant: (at, weight, axis) => this.armGun(side).plant(at, weight, axis),
      brakeLunge: () => this.walker.brakeLunge(),
      muzzle: out => this.armGun(side).muzzle(out),
      bore: out => this.armGun(side).bore(out),
      turn: radians => this.armGun(side).turn(radians),
      recoil: metres => this.armGun(side).recoil(metres),
      stance: (move, load, strike, follow) => this.melee.stance.weapon(side, move, load, strike, follow),
      setPose: (yaw, pitch, roll, forward) => this.armGun(side).setPoseOffset(yaw, pitch, roll, forward),
      setActive: (v, mode) => this.armGun(side).setActive(v, mode),
    });
    const shoulderMount = (slot: number, out: THREE.Vector3): THREE.Vector3 => {
      const p = this.body.places.shoulders[slot] ?? this.body.places.shoulders[0];
      return this.body.place([p[0], p[1], p[2] - 0.7], out);
    };
    this.guns = new FrameGuns(
      ctx,
      new Ac130Rounds(ctx, materials, 'frame'),
      arm('left'),
      arm('right'),
      out => {
        const p = this.body.places.shoulders[0];
        return this.body.place([p[0], p[1], p[2] - 0.7], out);
      },
      shoulderMount,
    );
    this.guns.onShell = (round, from, aim, seconds, side) =>
      this.net?.news('shell', [ROUND_KINDS.indexOf(round), from.x, from.y, from.z, aim.x, aim.y, aim.z, seconds, side === 'left' ? 0 : 1]);
    this.guns.onMissile = (from, velocity) => this.net?.news('missile', [from.x, from.y, from.z, velocity.x, velocity.y, velocity.z]);
    this.guns.onNews = (kind, values) => this.net?.news(kind, values);

    const hasScene = Boolean(scene && typeof scene.add === 'function');
    if (hasScene) {
      this.slamRing = new GroundRing(ctx);
      const pts = new Float32Array((SLAM_ARC_SEGMENTS + 1) * 3);
      const geom = new THREE.BufferGeometry();
      geom.setAttribute('position', new THREE.BufferAttribute(pts, 3));
      const mat = new THREE.LineBasicMaterial({
        color: 0xff7830,
        transparent: true,
        opacity: 0.85,
        depthWrite: false,
      });
      const line = new THREE.Line(geom, mat);
      line.frustumCulled = false;
      line.renderOrder = 21;
      line.visible = false;
      scene.add(line);
      this.slamLine = line;
      this.slamLinePos = pts;
      this.slamLineMat = mat;
    } else {
      this.slamRing = null;
      this.slamLine = null;
      this.slamLinePos = null;
      this.slamLineMat = null;
    }
  }

  /** Maximum hull hit points for the active loadout (`4000` for standard legs + standard cockpit). */
  get maxHealth(): number {
    return this.parts.maxHp;
  }

  /** What the right arm carries now. */
  get armWeapon(): ArmKind {
    return this.guns.right.kind;
  }

  /** The loadout this Frame is built from now (Foreclosure's howitzer included). */
  get loadout(): FrameLoadout {
    return this.kitNow;
  }

  /** True when piloting in third-person chase camera (`X` / `F5`). */
  get thirdPerson(): boolean {
    return this._thirdPerson;
  }

  /** Active third-person camera shoulder: `+1` = right shoulder (default), `-1` = left shoulder. */
  get shoulderSide(): 1 | -1 {
    return this._shoulderSide;
  }

  /** Switches between first-person cockpit (`false`) and third-person over-the-shoulder view (`true`). */
  setThirdPerson(on: boolean): void {
    if (this._thirdPerson === on) return;
    this._thirdPerson = on;
    this.camClearance = Infinity;
    if (on) {
      this.camDist3P = CAM_3P_BASE;
      this.camSide3P = this._shoulderSide * CAM_3P_SIDE;
    }
    if (this.occupied) {
      this.ctx.audio.play('frame_latch', { pitch: on ? 1.05 : 0.96, volume: 0.45 });
      this.pose(0);
      if (this.seat) {
        if (on) this.applyThirdPersonCamera(0, this.seat);
        else this.seat.view.position.copy(this.eye);
        this.ctx.camera.syncSeat();
        this.panel(this.seat);
      }
    }
  }

  /** Toggles between 1P cockpit and 3P over-the-shoulder camera. */
  toggleThirdPerson(): void {
    this.setThirdPerson(!this._thirdPerson);
  }

  /** Sets the active third-person over-the-shoulder side (`+1` right, `-1` left) with smooth camera glide. */
  setShoulderSide(side: 1 | -1): void {
    if (this._shoulderSide === side) return;
    this._shoulderSide = side;
    if (this.occupied && this._thirdPerson) {
      this.ctx.audio.play('frame_latch', { pitch: side > 0 ? 1.08 : 0.94, volume: 0.55 });
      if (this.seat) this.panel(this.seat);
    }
  }

  /** Swaps the third-person camera between right (`+1`) and left (`-1`) shoulder (`Z` / `H`). */
  toggleShoulder(): void {
    this.setShoulderSide(this._shoulderSide === 1 ? -1 : 1);
  }

  /** True while holding `C`/`Ctrl` mid-air with Pile-Driver legs to paint an angled slam target. */
  get striking(): boolean { return this.melee.active; }

  get slamAiming(): boolean {
    return this._slamAiming;
  }

  /** Last painted world-space Pile-Driver landing point. */
  get slamTarget(): Readonly<THREE.Vector3> {
    return this._slamTarget;
  }

  private mount(side: ArmSide): ArmMount {
    return side === 'left' ? this.guns.left : this.guns.right;
  }

  private armGun(side: ArmSide): Gun {
    return this.rack.gun(side, this.mount(side).kind);
  }

  private get leftGun(): Gun {
    return this.armGun('left');
  }

  private get rightGun(): Gun {
    return this.armGun('right');
  }

  /** The two arm guns where they hang, every other one hidden. */
  private armPlaces(): readonly (readonly [Gun, readonly [number, number, number]])[] {
    const left = this.leftGun, right = this.rightGun;
    this.rack.only(left, right);
    return [[left, this.body.places.leftArm], [right, this.body.places.rightArm]];
  }

  /** Builds it from `loadout`: arms, shoulders, expansion, paint palette, visual chassis, armour pools, and gait/drive plug-ins. */
  private fit(loadout: FrameLoadout): void {
    this.kitNow = normalizeLoadout(loadout);
    this.stats = frameStats(this.kitNow);
    if (this.stats.gait !== 'heavy') this.clearSlamAim();
    const arms = armsOf(this.kitNow);
    this.rack.setPalette(resolvePalette(paintOf(this.kitNow), this.kitNow.customPaint));
    this.guns.fitArms(arms.left, arms.right);
    this.guns.fitShoulders(shouldersOf(this.kitNow));
    this.guns.fitExpansion(this.stats.expansion);
    this.body.setLoadout(this.kitNow);
    this.parts.configure({
      hullScale: this.stats.hullScale,
      legArmor: this.stats.legArmor,
      canopyScale: this.stats.canopyScale,
      crackDamageMult: this.stats.crackDamageMult,
    });
    this.walker.fuelScale = this.stats.fuelScale;
    this.walker.fuelRegenScale = this.stats.fuelRegenScale;
    this.walker.setMovement(this.stats.gait, this.stats.drive);
    this.leftGun.setTrackMult(this.stats.armTrackMult);
    this.rightGun.setTrackMult(this.stats.armTrackMult);
    this.rack.only(this.leftGun, this.rightGun);
    if (this.seat) {
      this.seat.weapons.length = 0;
      this.seat.weapons.push(...this.guns.rows);
    }
  }

  /**
   * A call-in's Frame on its way down shows the loadout it will land with (callins/frameDrop.ts). Never while someone is in it;
   * `deploy` builds it for real.
   */
  wear(loadout: FrameLoadout): void {
    if (this.occupied) return;
    this.fit(loadout);
  }

  /**
   * Permanently installs a modular right-arm ordnance package (`cannon40` or `howitzer105`): swaps the 3D right-arm
   * cannon mesh, updates HUD and ammo clocks, and plays heavy hydraulic install audio + callout unless `quiet`.
   */
  installWeapon(weapon: FrameArmWeapon, quiet = false): void {
    this.kitNow = { ...this.kitNow, rightArm: armPart('right', weapon) };
    this.guns.installArmWeapon(weapon);
    this.rightGun.setTrackMult(this.stats.armTrackMult);
    this.rack.only(this.leftGun, this.rightGun);
    if (this.occupied && this.seat) {
      this.aim(this.rightGun, this.body.places.rightArm, this.seat, 0);
      this.panel(this.seat);
    } else if (this.deployed) {
      this.poseParked();
    }
    if (!quiet) {
      const { audio, hud, camera } = this.ctx;
      audio.play('frame_land', { pitch: 0.96, volume: 0.8 });
      audio.play('frame_vent', { pitch: 0.92, volume: 0.85 });
      audio.play('frame_latch', { pitch: 0.92, volume: 0.9 });
      hud.callout?.(weapon === 'howitzer105' ? '105MM HOWITZER INSTALLED' : '40MM AUTOCANNON INSTALLED');
      camera?.addTrauma?.(0.35);
    }
  }

  /** Remaining hull hit points (`0..maxHealth`), backed by `parts`. */
  get health(): number {
    return this.parts.hp;
  }

  /** Co-op: this frame's pose for the other screens, `TELL_EVERY` seconds apart. */
  private say(dt: number, seat: GunnerSeat): void {
    this.tellIn -= dt;
    if (this.tellIn > 0) return;
    this.tellIn = Math.max(0, this.tellIn + TELL_EVERY);
    this.told = true;
    const w = this.walker;
    const walk = w.grounded ? clamp(w.speed / FRAME.walk.forward) : 0;
    const sway = FRAME.feel.sway * this.sway;
    const { input } = this.ctx;
    const leftFiring = this.guns.left.spinning && (this.guns.left.kind !== 'rotary' || input.isDown('fire'));
    const rightFiring = this.guns.right.spinning && (this.guns.right.kind !== 'rotary' || input.isDown('aim'));
    const flags = (leftFiring ? MECH_FIRING : 0)
      | (rightFiring ? MECH_FIRING_RIGHT : 0)
      | (w.jetting && !w.grounded ? MECH_JETS : 0)
      | (w.flying ? MECH_FLYING : 0)
      | (w.jetMode ? MECH_JET_MODE : 0)
      | (!w.grounded ? MECH_AIRBORNE : 0)
      | (w.charging > 0 ? MECH_CHARGING : 0)
      | (w.stomping ? MECH_STOMP : 0)
      | (w.redlineBuff > 0 ? MECH_REDLINE : 0)
      | (this.stats.gait === 'treads' ? MECH_TREADS : 0)
      | (w.hovering || w.aeroHovering ? MECH_HOVER : 0);
    if (seat.range > 6) _to.copy(seat.point);
    else _to.copy(seat.aim).multiplyScalar(GUN_REACH).add(seat.view.position);
    this.net!.pose([w.feet.x, w.feet.y, w.feet.z, w.legYaw, w.viewYaw, w.stride, walk, this.dip, sway, _to.x, _to.y, _to.z,
      flags, ...kitIds(this.kitNow)]);
  }

  private sayParked(dt: number): void {
    if (!this.net) return;
    this.tellIn -= dt;
    if (this.tellIn > 0) return;
    const w = this.walker;
    this.tellIn = !this.climb.active && w.grounded && w.speed === 0 ? 0.5 : TELL_EVERY;
    this.told = true;
    const flags = MECH_PARKED | (this.kneelState ? MECH_KNEEL : 0)
      | (this.climb.active && !this.hatch.open ? MECH_CLOSING : 0) | (this.stats.gait === 'treads' ? MECH_TREADS : 0);
    _to.set(-Math.sin(w.viewYaw), -0.35, -Math.cos(w.viewYaw)).multiplyScalar(20).add(this.eye);
    this.net.pose([w.feet.x, w.feet.y, w.feet.z, w.legYaw, w.viewYaw, w.stride, 0, 0, 0, _to.x, _to.y, _to.z, flags, ...kitIds(this.kitNow)]);
  }

  /** The player is currently seated inside it. */
  get occupied(): boolean {
    return this.seat !== null && this.seat.stage !== 'left';
  }

  /** Standing empty on the map, waiting for the player to walk up and board with E. */
  get parked(): boolean {
    return this.deployed && !this.occupied;
  }

  /** True while a sapper explosive is ticking on one of the Frame's legs. */
  get hasSapper(): boolean {
    return this.sapperLeft >= 0;
  }

  /** Arms a sapper charge on a leg. Stomp or backhand knocks it loose before detonation. */
  attachSapper(seconds = 5, side?: -1 | 1): void {
    if (!this.occupied || this.sapperLeft >= 0) return;
    this.sapperLeft = seconds;
    this.sapperBeepIn = 0;
    this.sapperSide = side ?? (Math.random() < 0.5 ? -1 : 1);
    this.ctx.audio.play('frame_armor', { pitch: 1.08, volume: 0.7 });
    this.ctx.hud.feed('CHARGE ON LEG — STOMP OR BACKHAND', FRAME_COLOR);
  }

  /** Clears an active sapper charge safely (stomp or backhand). */
  clearSapper(): boolean {
    if (this.sapperLeft < 0) return false;
    this.sapperLeft = -1;
    this.ctx.audio.play('frame_armor', { pitch: 0.9, volume: 0.8 });
    this.ctx.hud.feed('SAPPER CHARGE KNOCKED FREE', '#7ee787');
    return true;
  }

  /** Progressive cockpit canopy crack stage (0..3) from hull wear and direct canopy hits (0 when no canopy). */
  get crackStage(): number {
    if (this.stats.canopyScale <= 0) return 0;
    const ratio = this.health / this.maxHealth;
    const hullCracks = ratio <= 0.2 ? 3 : ratio <= 0.45 ? 2 : ratio <= 0.7 ? 1 : 0;
    return Math.max(this.parts.cracks, hullCracks);
  }

  /**
   * Deploy a fresh Frame standing parked at `feet`, facing `yaw`, built from `loadout` (a call-in passes the player's;
   * a mission's beat the standard Frame). Replaces any previously deployed Frame.
   */
  deploy(feet: THREE.Vector3, yaw: number, loadout: Readonly<FrameLoadout> = DEFAULT_FRAME_LOADOUT, direct = false): void {
    this.cancelClimb();
    this.hatch.reset();
    if (this.seat) {
      this.seat.leave(true);
      this.releaseSeat();
    }
    this.clearKneel();
    this.clearParkedUi();
    this.collapsedPose = null;
    this.breach = false;
    this.sapperLeft = -1;
    this.rise = 1;
    this.armor.clear();
    this.guns.reset();
    this.fit(loadout);
    this.balance.reset();
    this.dodge = this.scanIn = 0;
    this.opponent = null;
    this.parts.reset();
    this.walker.speedScale = 1;
    this.walker.place(feet, yaw);
    this.guns.podOnline = this.parts.podOnline && this.stats.shoulders > 0;
    this.deployed = true;
    this.dip = this.dipV = this.flameIn = this.scrapeIn = 0;
    this.brakeReady = false;
    this.melee.reset();
    this.trampleTimes.clear();
    this.interactGuard = 0.15;

    this.poseParked();
    if (direct) return;
    this.hatch.move(true);
    this.showParkedMarker();
    this.tellIn = 0;
    this.sayParked(0);
  }

  /** Deploy a fresh Frame at `feet`, facing `yaw`, and climb straight in. */
  board(feet: THREE.Vector3, yaw: number, seconds = Infinity, playBoot = false, loadout: Readonly<FrameLoadout> = DEFAULT_FRAME_LOADOUT): void {
    this.deploy(feet, yaw, loadout, true);
    this.rise = playBoot ? 0 : 1;
    this.sit(seconds);
    if (playBoot) this.ctx.audio.play('frame_vent', { pitch: 0.92, volume: 0.8 });
  }

  /** Climb into the already-deployed parked Frame, preserving its health, position, and weapon state. */
  enter(seconds = Infinity): void {
    if (!this.deployed || this.occupied || this.health <= 0 || this.climb.active) return;
    this.rideSeconds = seconds;
    this.clearParkedUi();
    this.launch.reset();
    this.climb.begin(this.hatch, this.walker.viewYaw);
    this.tellIn = 0;
  }

  private cancelClimb(): void {
    this.launch.reset();
    if (!this.climb.active) return;
    this.climb.release();
    if (this.deployed) this.hatch.move(true);
    if (this.deployed && !this.kneelState) this.showParkedMarker();
  }

  private sit(seconds: number): void {
    this.hatch.reset();
    this.tellIn = 0;
    const { audio, player } = this.ctx;
    this.clearParkedUi();
    this.ignitionTime = 0;
    this.dip = this.dipV = this.flameIn = this.scrapeIn = 0;
    this.brakeReady = false;
    this.melee.reset();
    this.interactGuard = INTERACT_GUARD;
    const yaw = this.walker.viewYaw;
    const seat = new GunnerSeat(this.ctx, this.rig, { ...framePlan(), seconds });
    seat.fixed(this.walker.feet);
    seat.noWayOut = false;
    seat.weapons.push(...this.guns.rows);
    this.seat = seat;
    seat.board();
    player.interceptor = this.intercept;
    this.pose(0);
    this.rack.only(this.leftGun, this.rightGun);
    this.leftGun.snap(yaw, 0);
    this.rightGun.snap(yaw, 0);
    _to.set(-Math.sin(yaw), 0, -Math.cos(yaw)).multiplyScalar(30).add(this.eye);
    seat.sit(_to, this.eye);
    this.bindViewKey();
    if (this._thirdPerson) {
      this.camDist3P = CAM_3P_BASE;
      this.camSide3P = this._shoulderSide * CAM_3P_SIDE;
      this.applyThirdPersonCamera(0, seat);
      this.ctx.camera.syncSeat();
    }
    this.panel(seat);
    this.onBoard();
    this.ctx.events?.emit?.('vehicle:boarded', {
      id: 'frame',
      mount: 'frame',
      hijacked: false,
      viaGrapple: false,
      position: this.walker.feet.clone(),
    });
    audio.play('frame_boot');
  }

  /**
   * Campaign `mount`: the Frame kneels on `feet`, waiting for the player to press E beside it.
   * Boarding plays the hydraulic rise + cockpit boot diagnostic and fires `done()`.
   */
  kneel(feet: THREE.Vector3, yaw: number, done: () => void): void {
    this.deploy(feet, yaw, DEFAULT_FRAME_LOADOUT, true);
    const f = feet.clone();
    // Holdfast already routes the player to this pad and hands over to the proximity prompt.
    const unmark = this.ctx.campaign?.runner?.mission.id === 'foreclosure' ? null
      : this.ctx.hud.marker(_at.copy(f).setY(f.y + 4.5).clone(), 'DISTRAINT FRAME', FRAME_COLOR);
    this.kneelState = { feet: f, yaw, done, unprompt: null, unmark };
    this.poseKneeling(1);
    this.hatch.move(true);
    this.tellIn = 0;
    this.sayParked(0);
  }

  /**
   * Campaign `mother` -> `deck`: Old Mother's cutter wheel breaches the hull; the canopy blows, the Frame collapses smoking,
   * and the player arcs 25 m through the air onto `target` with a brief slow-mo slam window.
   */
  ejectTo(target: THREE.Vector3, done: () => void): void {
    this.cancelClimb();
    this.hatch.reset();
    const { audio, camera, fx, player, render } = this.ctx;
    const from = this.occupied ? this.eye.clone() : player.position.clone().setY(player.position.y + 2);
    const feet = this.walker.feet.clone();
    const yaw = this.walker.legYaw;
    this.deployed = false;
    this.clearParkedUi();
    if (this.seat) {
      this.seat.leave(true);
      this.releaseSeat();
    }
    this.collapsedPose = { feet, yaw };
    this.body.setPoseState(0, 1, 3, 0, true);
    this.body.pose(feet, yaw, yaw, 0, 0, -0.4, 0, false, this.eye, { parked: true });
    fx.explosion(from, { radius: 4, kind: 'rocket', scale: 1.1 });
    fx.chips(from, 0x8a9aa8, 22);
    audio.play('glass_break', { volume: 1 });
    audio.play('explosion_debris', { volume: 0.9 });
    audio.play('frame_stomp', { pitch: 0.92 });
    camera.addTrauma(0.9);
    render.post.radialBlur(0.65, 0.5);
    player.teleport(from);
    this.ejectState = { from, to: target.clone(), t: 0, done, slowed: false };
    this.ctx.hud.feed('EJECTED — HOLD CROUCH TO SLAM ONTO THE DECK', '#ffc14a');
  }

  /** Adapter handed to `AntiAir` while the Frame is crewed so rocketeers can lock top-attack missiles onto it. */
  asAircraft(): Aircraft {
    if (!this.aircraftAdapter) {
      const self = this;
      this.aircraftAdapter = {
        get position() { return self.eye; },
        get where() { return self.walker.feet; },
        sources: 'frame_',
        hits: 99,
        get flares() { return self.guns.smoke.count; },
        set flares(_v: number) {},
        rounds: 0,
        get flown() { return self.occupied; },
        autoFlares: false,
        get huntable() { return self.occupied; },
        drawsFlares: false,
        hit() {
          self.hit({ amount: 420, type: 'explosive', source: 'aa_top_attack', from: _at.copy(self.eye).setY(self.eye.y + 18) });
          self.ctx.audio.play('rocket_explosion', { volume: 1 });
          self.ctx.camera.addTrauma(0.75);
          return !self.parts.alive;
        },
        shot() { return false; },
        popFlares() { return self.guns.popSmoke(self.walker.feet, self.walker.viewYaw); },
        down() {},
        update() { return !self.occupied; },
        dispose() {},
      };
    }
    return this.aircraftAdapter;
  }

  /** Launch out of the Frame, leaving it parked where you stood with its health preserved. */
  leave(quiet = false): void {
    const seat = this.seat;
    if (!seat) return;
    const { audio, player } = this.ctx;
    seat.leave(quiet);
    this.releaseSeat();
    this.interactGuard = INTERACT_GUARD;
    const w = this.walker;
    if (quiet || !this.launch.fire(this.ctx, w.feet, w.viewYaw, w.grounded ? undefined : w.velocity)) {
      this.findExitSpot(_at);
      player.teleport(_at, w.viewYaw);
    }
    if (this.deployed && this.health > 0) {
      this.poseParked();
      this.showParkedMarker();
      this.tellIn = 0;
      this.sayParked(0);
      if (!quiet) {
        this.hatch.move(true, true);
        audio.play('frame_eject');
      }
    } else {
      this.hideMeshes();
      this.clearNet();
    }
  }

  /** Standing empty on `feet`, facing `yaw`, seen from outside (during drop-pod descent before landing). */
  stand(feet: THREE.Vector3, yaw: number): void {
    if (this.seat) return;
    this.body.setPoseState(0, 0, 0, 0, false);
    this.body.pose(feet, yaw, yaw, 0, 0, 0, 0, false, this.eye, {
      parked: true, treads: this.stats.gait === 'treads', hoverHeight: this.stats.hoverHeight,
    });
    for (const [gun, place] of this.armPlaces()) {
      this.body.place(place, _pivot);
      gun.snap(yaw, -0.35);
      gun.point(_pivot, yaw, -0.35, 0);
    }
  }

  /** An empty Frame gone from the scene (if not deployed and not occupied). */
  hide(): void {
    this.clearKneel();
    this.collapsedPose = null;
    if (!this.seat && !this.deployed) this.hideMeshes();
  }

  /** A new run: out and gone, nothing left on the map or in the air. */
  clear(): void {
    this.cancelClimb();
    this.hatch.reset();
    this.armor.clear();
    this.wreckage.clear();
    this.clearKneel();
    this.clearSlamAim();
    this._thirdPerson = false;
    this._shoulderSide = 1;
    this.camDist3P = CAM_3P_BASE;
    this.camSide3P = CAM_3P_SIDE;
    if (this.ejectState?.slowed) this.ctx.time.popScale('frame_eject');
    this.ejectState = null;
    this.collapsedPose = null;
    this.breach = false;
    this.sapperLeft = -1;
    this.rise = 1;
    this.kitNow = defaultLoadout();
    this.stats = frameStats(this.kitNow);
    this.parts.configure();
    this.parts.reset();
    this.walker.speedScale = 1;
    this.walker.fuelScale = 1;
    this.walker.fuelRegenScale = 1;
    this.walker.setMovement('walker', 'jets');
    this.rack.setPalette(resolvePalette(paintOf(this.kitNow), this.kitNow.customPaint));
    this.body.setLoadout(this.kitNow);
    this.guns.podOnline = true;
    this.deployed = false;
    this.clearParkedUi();
    this.seat?.leave(true);
    this.releaseSeat();
    this.sensor.clear();
    this.hideMeshes();
    this.clearNet();
    this.guns.reset();
    this.trampleTimes.clear();
  }

  private clearKneel(): void {
    if (!this.kneelState) return;
    this.kneelState.unprompt?.();
    this.kneelState.unmark?.();
    this.kneelState = null;
  }

  private poseKneeling(kneel: number): void {
    const ks = this.kneelState;
    if (!ks) return;
    this.body.setPoseState(kneel, 0, 0, 0, false);
    this.body.pose(ks.feet, ks.yaw, ks.yaw, 0, 0, 0, 0, false, this.eye, { parked: true });
    for (const [gun, place] of this.armPlaces()) {
      this.body.place(place, _pivot);
      gun.snap(ks.yaw, -0.45);
      gun.point(_pivot, ks.yaw, -0.45, 0);
    }
  }

  update(dt: number): void {
    this.wreckage.update(this.ctx.time.dt ?? dt);
    this.balance.tick(dt);
    this.dodge = Math.max(0, this.dodge - dt);
    if (this.interactGuard > 0) this.interactGuard = Math.max(0, this.interactGuard - dt);
    this.hatch.tick(dt);
    this.launch.follow(this.ctx, dt, this.walker.feet, this.walker.viewYaw);
    if (this.climb.active) {
      const player = this.ctx.player;
      if (!this.kneelState && (!this.walker.grounded || this.walker.speed > 0)) {
        this.walker.coast(dt);
        this.poseParked();
      }
      if (!player.alive || player.parked === false || !this.deployed) this.cancelClimb();
      else if (this.climb.tick(dt, this.hatch)) {
        const mission = this.kneelState;
        this.clearKneel();
        if (mission) this.rise = 0;
        this.sit(this.rideSeconds);
        mission?.done();
      } else this.sayParked(dt);
      return;
    }
    if (this.ejectState) this.updateEject(dt);
    if (this.kneelState) {
      this.updateKneel(dt);
      return;
    }
    const seat = this.seat;
    if (!seat) {
      if (this.collapsedPose) {
        const c = this.collapsedPose;
        this.body.setPoseState(0, 1, 3, 0, true);
        this.body.pose(c.feet, c.yaw, c.yaw, 0, 0, -0.4, 0, false, this.eye, { parked: true });
        return;
      }
      if (this.deployed) this.updateParked(dt);
      return;
    }
    if (seat.stage === 'left') {
      // Death or external eject emptied the seat: release controls and leave mech parked if still intact.
      this.releaseSeat();
      if (this.deployed && this.health > 0) {
        this.poseParked();
        this.hatch.move(true);
        this.showParkedMarker();
        this.tellIn = 0;
        this.sayParked(0);
      } else {
        this.hideMeshes();
        this.clearNet();
      }
      return;
    }
    if (seat.left <= 0) {
      this.leave();
      return;
    }
    // Only scripted mounts lift the chassis and grant the Foreclosure grace period.
    // Every pilot gets the instrument check, including hot re-entry into a damaged machine.
    if (this.rise < 1) this.rise = Math.min(1, this.rise + dt / RISE_SECONDS);
    if (this.ignitionTime < IGNITION_SECONDS) {
      const previous = this.ignitionTime;
      this.ignitionTime = Math.min(IGNITION_SECONDS, previous + dt);
      if (!this._thirdPerson && !this.stats.openSeat && previous < BLACK_SECONDS && this.ignitionTime >= BLACK_SECONDS) {
        this.ctx.audio.play('frame_monitor');
      }
      const from = equipment(previous), to = equipment(this.ignitionTime);
      for (const circuit of CIRCUITS) {
        if (from < circuit.at && to >= circuit.at) {
          if (circuit === CIRCUITS[0]) this.ctx.audio.play('frame_spool');
          this.ctx.audio.play('frame_lock', { pitch: 0.8 + circuit.at * 0.64, volume: 0.49 });
        }
      }
      if (from < ONLINE && to >= ONLINE) {
        this.ctx.audio.play('frame_ready', { volume: 0.72 });
        this.ctx.audio.play('frame_link');
      }
    }
    this.parts.tick(dt);
    this.tickSapper(dt);
    if (!this.seat) return;
    const staggered = this.balance.stagger > 0;
    const { input, player, camera } = this.ctx;
    // E launches the pilot, leaving the mech parked on the map.
    if (!seat.noWayOut && this.interactGuard <= 0 && input.pressed('interact') && !this.interactionReserved?.()) {
      this.leave();
      return;
    }
    if (input.pressed('streak')) this.toggleThirdPerson();
    if (this._thirdPerson && (input.pressed('callinWarthog') || input.pressed('callinChopper'))) this.toggleShoulder();
    const w = this.walker;
    w.speedScale = this.parts.speedScale * this.stats.walk * this.guns.walkSpeedMult * (staggered ? 0.22 : 1);
    w.jumpScale = this.stats.jump;
    w.dashScale = this.stats.dash;
    w.strafeScale = this.stats.strafe;
    w.turnScale = this.stats.turnRate;
    w.fuelScale = this.stats.fuelScale;
    w.fuelRegenScale = this.stats.fuelRegenScale;
    this.guns.podOnline = this.parts.podOnline && this.stats.shoulders > 0;
    const it = this.intent;
    it.moveX = (input.isDown('right') ? 1 : 0) - (input.isDown('left') ? 1 : 0);
    it.moveZ = (input.isDown('forward') ? 1 : 0) - (input.isDown('back') ? 1 : 0);
    const sensitivity = player.sensitivity * player.lookScale;
    if (!staggered) this.trackFocus(dt, seat, sensitivity);
    it.viewYaw = seat.yaw - input.frameLook.x * sensitivity;
    it.jet = input.isDown('jump');
    it.jetPressed = input.pressed('jump');
    it.charge = input.pressed('dash') && !this.melee.kicking;
    it.chargeHeld = input.isDown('dash') && !this.melee.kicking;
    it.viewPitch = clamp(seat.pitch - input.frameLook.y * sensitivity * (player.invertY ? -1 : 1), seat.plan.pitchMin, seat.plan.pitchMax);
    this.updateSlamAimInput(dt, seat, it);
    if (staggered) {
      it.jet = it.jetPressed = it.charge = it.chargeHeld = false;
      it.stomp = false;
    }
    const previous = w.stride;
    const boosting = w.boosting;
    const sliding = this.skating;
    w.update(dt, it);
    const canKick = !w.stomping && (boosting || w.boosting || (w.hovering && it.chargeHeld));
    if (w.said.charged && Math.abs(it.moveX) > 0 && !it.moveZ) this.dodge = 0.17;
    const event = this.melee.step(dt, !staggered && input.pressed('melee'), !staggered && input.isDown('melee'), canKick, it.moveX, it.moveZ);
    if (event === 'kick') w.kickBrake();
    const brake = sliding && !this.skating && w.grounded && !w.said.bumped && !this.melee.kicking;
    const plant = !this.stats.noSway && !sliding && !this.skating && !this.melee.kicking && w.grounded && w.speed > 0.3
      && Math.floor(previous * 2) !== Math.floor(w.stride * 2);
    this.feel(dt, plant, brake);
    this.pose(dt);
    this.jets(dt);
    this.frame.setFromAxisAngle(UP, w.legYaw + Math.PI);
    seat.update(dt, this.frame, this.eye);
    if (this._thirdPerson) {
      this.applyThirdPersonCamera(dt, seat);
    }
    seat.view.roll = this._thirdPerson || seat.zoomed ? 0
      : FRAME.feel.roll * this.sway * (camera.movementMotion ?? 1);
    camera.syncSeat();
    this.updateSlamVisuals(dt, seat);
    this.aimGuns(dt, seat);
    const energyMult = this.stats.energyChargeMult * (w.redlineBuff > 0 ? 1.25 : 1);
    if (staggered) this.guns.idleUpdate(dt);
    else this.guns.update(dt, this._thirdPerson ? this.gunSight3P : seat, {
      recoilMult: this.stats.recoilScale,
      energyMult,
      lockRangeMult: this.stats.lockRangeMult,
      feet: w.feet,
      torsoYaw: w.viewYaw,
      lungeImpulse: (dir, speed, dur) => w.addLungeImpulse(dir, speed, dur ?? 0.25),
      clearSapper: () => this.clearSapper(),
    });
    this.scanIn -= dt;
    if (this.scanIn <= 0 && !this.focus) {
      this.opponent = this.guns.duelContact();
      this.scanIn = 0.1;
    }
    if (this.net) this.say(dt, seat);
    if (input.pressed('weaponLast') || input.pressed('stim')) {
      if (!this.guns.triggerExpansion(w.feet, w.viewYaw, () => this.clearSapper(), () => w.restoreDrive())) {
        this.ctx.audio.play('weapon_dry');
      }
    }
    this.sensor.update(this.ctx, this.stats.sensorRange, w.feet, this.stats.sensorRange > 0 && VehicleVision.enabled && this.rig.enemyVision !== false);
    this.blows(dt, event);
    this.melee.pose(this.body.torso, this.leftGun.root, this.rightGun.root, w.viewYaw, !this._thirdPerson);
    this.leftGun.alignStroke();
    this.rightGun.alignStroke();
    this.body.finishGear(this.melee.stance);
    if (plant) {
      const k = clamp(w.speed / FRAME.walk.forward, 0.4, 1);
      this.body.contacts(w.stride, previous, at => this.ctx.fx.dust(at, UP, k * 1.12));
    }
    if (w.grounded && (this.skating || brake)) this.skidWake(dt, brake);
    this.damageEffects(dt);
    this.panel(seat);
    _at.copy(this.eye);
    _at.y -= BODY_EYE;
    player.carry(_at);
  }

  /** While a mission interaction owns E, a truck rolling into reach cannot
   * hijack the same press or put a second interaction over the pilot prompt. */
  get claimsInteract(): boolean {
    const k = this.kneelState;
    return this.climb.active || !!k?.unprompt || !!this.interactionReserved?.();
  }

  private updateKneel(dt: number): void {
    const ks = this.kneelState;
    if (!ks) return;
    const { hud, input, player } = this.ctx;
    this.sayParked(dt);
    this.poseKneeling(1);
    const near = player.alive
      && Math.hypot(player.position.x - ks.feet.x, player.position.z - ks.feet.z) < FRAME.hull.boardReach
      && Math.abs(player.position.y - ks.feet.y) < 4;
    if (near && !ks.unprompt) {
      ks.unprompt = hud.follow(_at.copy(ks.feet).setY(ks.feet.y + 2.4).clone(), `${input.labelFor?.('interact') ?? 'E'} BOARD DISTRAINT FRAME`, FRAME_COLOR);
    } else if (!near && ks.unprompt) {
      ks.unprompt();
      ks.unprompt = null;
    }
    if (near && input.pressed('interact')) {
      ks.unprompt?.();
      ks.unprompt = null;
      ks.unmark?.();
      ks.unmark = null;
      this.enter();
    }
  }

  private updateEject(dt: number): void {
    const ej = this.ejectState;
    if (!ej) return;
    const realDt = this.ctx.time.realDt || dt;
    ej.t += realDt;
    const u = clamp(ej.t / EJECT_SECONDS, 0, 1);
    // Dramatic 25 m apex arc onto the target deck.
    const apex = Math.max(ej.from.y, ej.to.y) + 25;
    const x = lerp(ej.from.x, ej.to.x, u);
    const z = lerp(ej.from.z, ej.to.z, u);
    const base = lerp(ej.from.y, ej.to.y, u);
    const y = base + 4 * (apex - base) * u * (1 - u);
    _at.set(x, y, z);
    this.ctx.player.teleport(_at);
    // Brief slow-motion peak over Old Mother's deck so the player reads the slam opportunity.
    if (u >= 0.42 && u <= 0.82 && !ej.slowed) {
      ej.slowed = true;
      this.ctx.time.pushScale('frame_eject', 0.35, 0.08, 0.3);
    } else if (u > 0.82 && ej.slowed) {
      ej.slowed = false;
      this.ctx.time.popScale('frame_eject');
    }
    if (u >= 1) {
      if (ej.slowed) this.ctx.time.popScale('frame_eject');
      const done = ej.done;
      this.ejectState = null;
      this.ctx.player.teleport(ej.to);
      this.ctx.audio.play('frame_land', { volume: 0.8 });
      this.ctx.camera.addTrauma(0.55);
      done();
    }
  }

  private tickSapper(dt: number): void {
    if (this.sapperLeft < 0) return;
    this.sapperLeft -= dt;
    this.sapperBeepIn -= dt;
    if (this.sapperBeepIn <= 0) {
      this.sapperBeepIn = lerp(0.1, 0.42, clamp(this.sapperLeft / 5));
      this.ctx.audio.play('frame_lock', { pitch: 1.06, volume: 0.8 });
    }
    if (this.sapperLeft <= 0) {
      this.sapperLeft = -1;
      const w = this.walker;
      _at.set(
        w.feet.x + Math.cos(w.viewYaw) * this.sapperSide * 1.4,
        w.feet.y + 1.2,
        w.feet.z - Math.sin(w.viewYaw) * this.sapperSide * 1.4,
      );
      this.ctx.fx.explosion(_at, { radius: 4, kind: 'rocket', scale: 1.2 });
      this.ctx.audio.play('rocket_explosion', { position: _at, volume: 1 });
      this.hit({ amount: 650, type: 'explosive', source: 'sapper_charge', from: _at });
    }
  }

  /** Parked empty on the map: cool/reload weapons passively, show board prompt when near, E climbs back in. */
  private updateParked(dt: number): void {
    this.hatch.move(true);
    const w = this.walker;
    if (!w.grounded || w.speed > 0) {
      w.coast(dt);
      this.markerPos.copy(w.feet).y += 6.4;
      this.promptPos.copy(w.feet).y += 2.6;
      if (w.grounded) {
        this.crushVehicles(false);
        if (w.speed === 0) this.tellIn = 0;
        if (w.said.landed > 3) {
          this.ctx.audio.play('frame_land', { position: w.feet });
          this.dustRing(w.feet, 2.6, 8, 1.3);
          this.dip = -Math.min(0.65, w.said.landed * 0.025);
        }
      }
    }
    this.dip *= Math.exp(-10 * dt);
    this.guns.idleUpdate(dt);
    this.poseParked();
    this.damageEffects(dt);
    this.sayParked(dt);
    const { hud, input, player } = this.ctx;
    const feet = this.walker.feet;
    const near = player.alive && !this.rig.occupied && !this.interactionReserved?.()
      && Math.hypot(player.position.x - feet.x, player.position.z - feet.z) <= FRAME.hull.boardReach
      && Math.abs(player.position.y - feet.y) < 3.5;
    if (near && !this.unprompt) {
      const pct = Math.ceil((this.health / this.maxHealth) * 100);
      this.promptPos.set(feet.x, feet.y + 2.6, feet.z);
      this.unprompt = hud.follow(this.promptPos, `${input.labelFor?.('interact') ?? 'E'} BOARD DISTRAINT 4 (${pct}%)`, FRAME_COLOR);
    } else if (!near && this.unprompt) {
      this.unprompt();
      this.unprompt = null;
    }
    if (near && this.interactGuard <= 0 && input.pressed('interact')) this.enter();
  }

  private poseParked(): void {
    const w = this.walker;
    this.body.setPoseState(0, 0, this.crackStage, this.parts.limpSide, !this.parts.podOnline);
    this.body.pose(w.feet, w.legYaw, w.viewYaw, 0, 0, this.dip, 0, false, this.eye, {
      parked: true, jets: false, cracks: this.crackStage, treads: this.stats.gait === 'treads',
      hoverHeight: this.stats.hoverHeight,
      expansion: this.guns.expansionVisual,
    });
    for (const [gun, place] of this.armPlaces()) {
      this.body.place(place, _pivot);
      gun.snap(w.viewYaw, -0.35);
      gun.point(_pivot, w.viewYaw, -0.35, 0);
    }
  }

  private showParkedMarker(): void {
    this.unmark?.();
    const feet = this.walker.feet;
    const pct = Math.ceil((this.health / this.maxHealth) * 100);
    this.markerPos.set(feet.x, feet.y + 6.4, feet.z);
    this.unmark = this.ctx.hud.marker(this.markerPos, `DISTRAINT 4 · ${pct}%`, FRAME_COLOR, this.ctx.campaign?.runner?.mission.id === 'foreclosure');
  }

  private clearParkedUi(): void {
    this.unmark?.();
    this.unmark = null;
    this.unprompt?.();
    this.unprompt = null;
  }

  private findExitSpot(out: THREE.Vector3): THREE.Vector3 {
    const { feet, viewYaw, grounded } = this.walker;
    if (!this.launch.findExitSpot(this.ctx, feet, viewYaw, grounded, out)) {
      if (!grounded || !this.ctx.world.nav.nearest(feet, 8, out)) out.copy(feet);
    }
    return out;
  }

  // ---- the body and the view ----------------------------------------------------------------------------------

  private get skating(): boolean {
    return this.walker.assaultBoosting || (this.walker.charging > 0 && this.stats.drive !== 'diesel');
  }

  private get sway(): number {
    const w = this.walker;
    return this.stats.noSway || !w.grounded || this.skating || this.melee.kicking
      ? 0 : Math.sin(w.stride * TAU) * clamp(w.speed / FRAME.walk.forward);
  }

  private get display(): number {
    return this.stats.openSeat ? 1 : Math.min(1, this.ignitionTime / DISPLAY_SECONDS);
  }

  private pose(dt: number): void {
    const w = this.walker;
    const walk = w.grounded ? clamp(w.speed / FRAME.walk.forward) : 0;
    const sway = FRAME.feel.sway * this.sway;
    const kneel = this.rise < 1 ? (1 - this.rise) * 0.8 : 0;
    const diveTilt = w.stomping && w.stompTargeted ? 1 : this._slamAiming ? 0.35 : 0;
    this.body.setPoseState(kneel, 0, this.crackStage, this.parts.limpSide, !this.parts.podOnline);
    this.body.pose(w.feet, w.legYaw, w.viewYaw, w.stride, walk, this.dip, sway, !this._thirdPerson, this.eye, {
      parked: false,
      ignition: equipment(this.ignitionTime),
      display: this.display,
      jets: (w.jetting && !w.grounded) || w.assaultBoosting,
      cracks: this.crackStage,
      flying: w.flying,
      jetMode: w.jetMode,
      airborne: !w.grounded,
      stomping: w.stomping,
      deferGear: dt > 0,
      hover: w.hovering || w.aeroHovering,
      treads: this.stats.gait === 'treads',
      diveTilt,
      charging: w.charging > 0 || w.assaultBoosting,
      redline: w.redlineBuff > 0 ? 1 : 0,
      hoverHeight: this.stats.hoverHeight,
      dashDirX: w.dashDirX,
      dashDirZ: w.dashDirZ,
      speed: w.speed,
      velocity: w.velocity,
      aimPitch: dt > 0 ? this.intent.viewPitch : this.seat?.pitch ?? 0,
      expansion: this.guns.expansionVisual,
      dt,
    });
  }

  /** Pull the view toward one contact before both the walker and seat consume this frame's look.
   * Manual input wins. A flick, lost sight, painting a dive or leaving the seat releases the lock. */
  private trackFocus(dt: number, seat: GunnerSeat, sensitivity: number): void {
    const { input, physics, audio } = this.ctx;
    this.focusMiss = Math.max(0, this.focusMiss - dt);
    const sight = this._thirdPerson ? this.gunSight3P : seat;
    if (input.pressed('sonar')) {
      this.focusMiss = 0;
      if (this.focus) this.focus = null;
      else {
        this.focus = this.guns.acquireFocus(sight, this.stats.lockRangeMult);
        if (!this.focus) this.focusMiss = 0.55;
      }
      audio.play('frame_lock', { pitch: this.focus ? 1.06 : 0.94, volume: 0.55 });
    }
    const contact = this.focus;
    if (!contact) return;
    const look = Math.hypot(input.frameLook.x, input.frameLook.y) * sensitivity;
    _to.subVectors(contact.center, sight.view.position);
    _to.y += contact.aimLift ?? 0;
    const range = _to.length();
    if (!contact.alive || look > 0.16 || this._slamAiming || this.walker.jetMode
        || range < 2 || range > 180 * this.stats.lockRangeMult
        || _to.dot(seat.aim) < range * 0.52
        || (physics.raycastInto(sight.view.position, _v.copy(_to).divideScalar(range),
          Math.max(0, range - (contact.paintRadius ?? 0.6)), CG.World | CG.Barrier, _hit)
          && !(_hit.collider && contact.ownsCollider?.(_hit.collider)))) {
      this.focus = null;
      return;
    }
    // Use the shoulder-plane sight, not the distant chase camera, so orbiting a nearby contact converges.
    const yaw = Math.atan2(-_to.x, -_to.z);
    const pitch = Math.atan2(_to.y, Math.hypot(_to.x, _to.z));
    const pull = (1 - Math.exp(-16 * dt)) * clamp(1 - look / Math.max(0.001, 1.6 * dt));
    seat.yaw += wrapAngle(yaw - seat.yaw) * pull;
    seat.pitch += (pitch - seat.pitch) * pull;
  }

  /**
   * Positions the third-person over-the-shoulder shooter camera well back and slightly elevated over the active
   * shoulder (`+1` right default, `-1` left via `Z`/`H`), pulling cleanly inside walls/ceilings/floors and
   * projecting both `seat.point` and `gunSight3P` from the mech's torso plane along the exact crosshair line so
   * every hitscan round, shell, missile, and Pile-Driver slam lands dead-on the reticle with zero parallax.
   */
  private applyThirdPersonCamera(dt: number, seat: GunnerSeat): void {
    const w = this.walker;
    const { physics } = this.ctx;
    const kick = !seat.zoomed && this.melee.kicking;
    // Follow the sprung hull before checking clearance and projecting the gun sight.
    const motion = this.body.motion;
    const follow = seat.zoomed || kick || w.stompTargeted || this._slamAiming ? 0 : this.ctx.camera.movementMotion ?? 1;
    const targetDist = seat.zoomed
      ? CAM_3P_ZOOM
      : kick ? 13 : w.stompTargeted || this._slamAiming ? CAM_3P_ACTION
        : CAM_3P_BASE + follow * (motion.flight * 1.5 - 1.9 * motion.pitch);
    const targetSide = this._shoulderSide * (seat.zoomed ? CAM_3P_SIDE_ZOOM : kick ? 6 : CAM_3P_SIDE)
      + follow * clamp(motion.bank * 2, -1.05, 1.05);
    const lift = seat.zoomed ? CAM_3P_LIFT_ZOOM : kick ? -0.94 : CAM_3P_LIFT
      - follow * (0.44 * motion.walk + 1.38 * motion.rush + 0.42 * motion.landing);
    this.camLift = dt > 0 ? lerp(this.camLift, lift, 1 - Math.exp(-10 * dt)) : lift;
    if (dt > 0) {
      this.camDist3P = lerp(this.camDist3P, targetDist, 1 - Math.exp(-8 * dt));
      this.camSide3P = lerp(this.camSide3P, targetSide, 1 - Math.exp(-12 * dt));
    } else {
      this.camDist3P = targetDist;
      this.camSide3P = targetSide;
    }

    // Center upper-torso pivot and lateral shoulder offset (with wall clearance check so swapping shoulders never clips).
    const torsoY = w.feet.y + FRAME_PLACES.hips + 2.05 + this.stats.hoverHeight * 0.6 + this.dip * 0.45;
    _right.set(Math.cos(seat.yaw), 0, -Math.sin(seat.yaw));
    _origin.set(w.feet.x, torsoY, w.feet.z);
    let sideOffset = this.camSide3P;
    if (Math.abs(sideOffset) > 0.05) {
      const sign = sideOffset >= 0 ? 1 : -1;
      _v.set(_right.x * sign, 0, _right.z * sign);
      if (physics.raycastInto(_origin, _v, Math.abs(sideOffset) + 0.55, CG.World, _hit)) {
        sideOffset = sign * Math.max(0, _hit.distance - 0.55);
      }
    }
    _origin.set(
      w.feet.x + _right.x * sideOffset,
      torsoY,
      w.feet.z + _right.z * sideOffset,
    );

    _cand.copy(_origin).addScaledVector(seat.aim, -this.camDist3P);
    _cand.y += this.camLift;

    // Wall / ceiling pull-in from shoulder anchor toward desired 3P camera position.
    _v.subVectors(_cand, _origin);
    const desiredLen = _v.length();
    if (desiredLen > 0.05) {
      _v.divideScalar(desiredLen);
      // Retract on contact immediately, then ease out of cover without a camera pop.
      const limit = physics.raycastInto(_origin, _v, desiredLen + 0.5, CG.World, _hit)
        ? Math.max(0, _hit.distance - 0.5) : desiredLen;
      this.camClearance = dt > 0 && this.camClearance < limit
        ? lerp(this.camClearance, limit, 1 - Math.exp(-13 * dt)) : limit;
      _cand.copy(_origin).addScaledVector(_v, this.camClearance);
    }

    // Keep camera comfortably above terrain/floor underneath it.
    _slamProbe.set(_cand.x, _cand.y + 1.4, _cand.z);
    if (physics.raycastInto(_slamProbe, DOWN, 2.5, CG.World, _hit)) {
      const minY = _hit.point.y + 0.7;
      if (_cand.y < minY) _cand.y = minY;
    }

    seat.view.position.copy(_cand);

    // Project along the exact crosshair line to the mech's chest plane so convergence NEVER hits behind the chassis.
    const toTorso = (w.feet.x - _cand.x) * seat.aim.x
      + (torsoY - _cand.y) * seat.aim.y
      + (w.feet.z - _cand.z) * seat.aim.z;
    const skip = Math.max(0, toTorso + 0.6);
    _slamProbe.copy(_cand).addScaledVector(seat.aim, skip);
    if (physics.raycastInto(_slamProbe, seat.aim, 400, CG.World | CG.Enemy | CG.Barrier, _hit)) {
      seat.point.copy(_hit.point);
      seat.range = _cand.distanceTo(_hit.point);
    } else {
      seat.point.copy(_slamProbe).addScaledVector(seat.aim, 400);
      seat.range = skip + 400;
    }

    // Update mech-plane 3P gun sight so hitscan arms keep full range and shoot cleanly past the shoulder onto the reticle.
    this.gunSight3P.view.position.copy(_slamProbe);
    this.gunSight3P.view.yaw = seat.view.yaw;
    this.gunSight3P.view.pitch = seat.view.pitch;
    this.gunSight3P.view.roll = seat.view.roll;
    this.gunSight3P.view.shake = seat.view.shake;
    this.gunSight3P.aim.copy(seat.aim);
    this.gunSight3P.point.copy(seat.point);
    this.gunSight3P.range = _slamProbe.distanceTo(seat.point);
  }

  /**
   * Handles Pile-Driver Legs mid-air slam targeting (`C`/`Ctrl` hold paints a MIRV-style ground marker
   * with hover-brake; releasing launches an angled dive-slam straight into the painted target).
   * Non-Pile-Driver legs keep the standard press-to-stomp path untouched.
   */
  private updateSlamAimInput(dt: number, seat: GunnerSeat, it: WalkerIntent): void {
    const { input, physics, audio } = this.ctx;
    const w = this.walker;
    if (this.stats.gait !== 'heavy') {
      if (this._slamAiming) this.clearSlamAim();
      it.stomp = input.pressed('slide');
      it.slamAiming = false;
      return;
    }

    it.stomp = false;
    const slideHeld = input.isDown('slide');
    const slidePressed = input.pressed('slide');

    if (w.grounded || w.stomping) {
      if (this._slamAiming) {
        this._slamAiming = false;
        this._slamHoldTime = 0;
      }
      it.slamAiming = false;
      return;
    }

    const aimOrigin = this._thirdPerson ? this.gunSight3P.view.position : seat.view.position;
    if (!this._slamAiming && (slideHeld || slidePressed) && w.clearance() >= 0.85) {
      this._slamAiming = true;
      this._slamHoldTime = 0;
      this._slamClock = 0;
      this._slamValid = solveSlamMarker(physics, aimOrigin, seat.aim, w.feet, this._slamTarget);
      audio.play('quiver_arm', { pitch: 0.78, volume: 0.85 });
    }

    if (this._slamAiming) {
      this._slamHoldTime += dt;
      const timedOut = this._slamHoldTime >= SLAM_MAX_HOLD_SECONDS;
      if (!slideHeld || timedOut) {
        if (!this._slamValid) {
          this._slamValid = solveSlamMarker(physics, aimOrigin, seat.aim, w.feet, this._slamTarget);
        }
        this._slamAiming = false;
        this._slamHoldTime = 0;
        it.slamAiming = false;
        if (this._slamValid && w.startTargetedStomp(this._slamTarget)) {
          audio.play('frame_armor', { pitch: 1.08, volume: 0.7 });
        } else {
          this.hideSlamVisuals();
        }
        return;
      }
    }

    it.slamAiming = this._slamAiming;
  }

  /** Renders the MIRV-style depth-projected GroundRing and glowing 3D dive trajectory arc. */
  private updateSlamVisuals(dt: number, seat: GunnerSeat): void {
    const w = this.walker;
    const diving = w.stomping && w.stompTargeted;
    if (!this._slamAiming && !diving) {
      this.hideSlamVisuals();
      return;
    }

    this._slamClock += dt;
    const target = diving ? w.stompTarget : this._slamTarget;
    if (this._slamAiming) {
      const aimOrigin = this._thirdPerson ? this.gunSight3P.view.position : seat.view.position;
      this._slamValid = solveSlamMarker(this.ctx.physics, aimOrigin, seat.aim, w.feet, this._slamTarget);
      if (!this._slamValid) {
        this.hideSlamVisuals();
        return;
      }
    }

    const outerRadius = Math.max(8, FRAME.stomp.radius * this.stats.stomp);
    const innerRadius = 4.6;
    if (this.slamRing) {
      this.slamRing.show(target, outerRadius, innerRadius);
      if (diving) {
        this.slamRing.setColor('#ff2818', 3.4);
        this.slamRing.setOpacity(0.95);
      } else {
        this.slamRing.setColor('#ff6a24', 2.6);
        this.slamRing.setOpacity(0.84 + Math.sin(this._slamClock * 9) * 0.14);
      }
      this.slamRing.tick(this._slamClock);
    }

    if (this.slamLine && this.slamLinePos && this.slamLineMat) {
      const sx = w.feet.x;
      const sy = w.feet.y + 0.6;
      const sz = w.feet.z;
      const ex = target.x;
      const ey = target.y + 0.25;
      const ez = target.z;
      const horiz = Math.hypot(ex - sx, ez - sz);
      const lift = diving ? Math.min(2.2, horiz * 0.06) : Math.min(4.8, horiz * 0.14 + 0.8);
      for (let i = 0; i <= SLAM_ARC_SEGMENTS; i++) {
        const u = i / SLAM_ARC_SEGMENTS;
        const idx = i * 3;
        this.slamLinePos[idx] = lerp(sx, ex, u);
        this.slamLinePos[idx + 1] = lerp(sy, ey, u) + 4 * lift * u * (1 - u);
        this.slamLinePos[idx + 2] = lerp(sz, ez, u);
      }
      const attr = this.slamLine.geometry.getAttribute('position') as THREE.BufferAttribute;
      attr.needsUpdate = true;
      this.slamLineMat.color.setHex(diving ? 0xff3020 : 0xff7830);
      this.slamLineMat.opacity = diving ? 0.95 : 0.78 + Math.sin(this._slamClock * 9) * 0.16;
      this.slamLine.visible = true;
    }
  }

  private hideSlamVisuals(): void {
    this.slamRing?.hide();
    if (this.slamLine) this.slamLine.visible = false;
  }

  private clearSlamAim(): void {
    this._slamAiming = false;
    this._slamValid = false;
    this._slamHoldTime = 0;
    this.hideSlamVisuals();
  }

  private bindViewKey(): void {
    if (this.keyBound || typeof window === 'undefined') return;
    window.addEventListener('keydown', this.onViewKey);
    this.keyBound = true;
  }

  private unbindViewKey(): void {
    if (!this.keyBound || typeof window === 'undefined') return;
    window.removeEventListener('keydown', this.onViewKey);
    this.keyBound = false;
  }

  /** Down into the legs by `depth` metres at most, and back up on the spring. */
  private sink(depth: number): void {
    this.dipV -= depth * FRAME.feel.spring * Math.E;
  }

  private crushVehicles(stomp: boolean): void {
    const w = this.walker;
    const footprint = this.footprint;
    footprint.frame = stomp ? 'stomp' : 'step';
    footprint.support = w.support;
    const local = this.ctx.progression?.driveables?.crushUnderTracks(w.feet, w.legYaw, footprint);
    const enemy = this.ctx.enemies.vehicles?.crushUnderTracks?.(w.feet, w.legYaw, footprint);
    if (local === true || enemy === true) {
      // Wake a stationary empty frame for one more ground probe after its support collapses.
      if (!this.occupied && w.speed === 0) w.grounded = false;
      this.ctx.audio.play('frame_crush', { position: w.feet, pitch: stomp ? 0.94 : 1 });
      if (this.occupied) this.ctx.camera.addTrauma(stomp ? 0.38 : 0.18);
    }
  }

  private feel(dt: number, plant: boolean, brake: boolean): void {
    const F = FRAME.feel;
    const w = this.walker;
    const s = w.said;
    const { audio, camera } = this.ctx;
    this.dip = clamp(this.dip - s.shift, -2, 1.5);
    const walking = w.speed > 0 || this.intent.moveX || this.intent.moveZ || s.bumped;
    if (w.grounded && (!this.melee.kicking && walking || s.landed > 0 || s.stomped >= 0)) this.crushVehicles(s.stomped >= 0);
    if (s.steps > 0 && !this.skating && !this.melee.kicking) this.crushStep();
    if (plant) this.footfall();
    // Hysteresis keeps small course corrections quiet. Dump pressure once when a loaded leg locks.
    if (brake || (this.brakeReady && w.speed < 2)) {
      if (w.grounded && !s.bumped && !s.landed && !this.melee.kicking && !this.stats.noSway) {
        this.sink(brake ? 0.21 : 0.085);
        audio.play(brake ? 'frame_vent' : 'frame_latch', { pitch: 0.87, volume: brake ? 0.74 : 0.58 });
      }
      this.brakeReady = false;
    } else if (!w.grounded || this.melee.kicking || s.bumped) this.brakeReady = false;
    else if (w.speed > 4.6) this.brakeReady = true;
    if (s.swept) this.swept();
    if (s.repulsorPulsed) this.repulsorPulsed();
    if (s.stomped >= 0) this.stomped(s.stomped, s.stompMult);
    else if (s.landed > 3) {
      const k = clamp(s.landed / 18);
      this.sink(Math.min(F.landDipMax, s.landed * F.landDip));
      camera.addTrauma(0.15 + 0.45 * k);
      camera.kick(0.02 + 0.03 * k, 0, 0);
      audio.play('frame_land', { pitch: 1.08 - 0.18 * k, volume: 0.6 + 0.4 * k });
      this.dustRing(w.feet, 2.6, 8, 0.8 + k);
    }
    if (w.stomping && !this.wasStomping) {
      audio.play('frame_dive');
      this.ctx.render.post.radialBlur(0.22, 0.26);
    }
    this.wasStomping = w.stomping;
    if (s.lifted) {
      if (!s.charged) audio.play('frame_boost', { pitch: 1.05, volume: 0.75 });
      camera.addTrauma(0.3);
      camera.kick(0.025, 0, 0);
      this.sink(0.35);
      this.dustRing(w.feet, 3, 10, 1.2);
    }
    this.servos(dt);
    // Exact critically damped return. The same landing reaches the same depth at 30 and 144 Hz.
    const decay = Math.exp(-F.spring * dt);
    const travel = (this.dipV + F.spring * this.dip) * dt;
    this.dip = (this.dip + travel) * decay;
    this.dipV = (this.dipV - F.spring * travel) * decay;
  }

  /** Hover Skirt 360° 10 m repulsor shock pulse on stomp press. */
  private repulsorPulsed(): void {
    const { audio, camera, fx, enemies, world } = this.ctx;
    const at = this.walker.feet;
    this.body.triggerPulse();
    this.net?.news('repulsor', [at.x, at.y, at.z]);
    this.clearSapper();
    if (repulsorPulse(enemies, at) > 0) audio.play('frame_breaker', { pitch: 0.89 });
    world.objects?.damageExplosivesInRadius?.(at, 10, 140, 'frame_stomp');
    fx.ring(_v.copy(at).setY(at.y + 0.6), UP, '#55d8ff', 10.5);
    this.dustRing(at, 4.5, 16, 2.0);
    audio.play('frame_vent', { position: at, pitch: 0.92, volume: 1 });
    audio.play('frame_boost', { position: at, pitch: 0.95, volume: 0.85 });
    camera.addTrauma(0.42);
    this.sink(0.24);
  }

  /** Spider Legs 360° 5 m knockdown sweep around the chassis. */
  private swept(): void {
    const { audio, camera, fx, enemies, world } = this.ctx;
    const at = this.walker.feet;
    this.body.triggerSweep();
    this.net?.news('sweep', [at.x, at.y, at.z]);
    this.clearSapper();
    const struck = legSweep(enemies, at);
    world.objects?.damageExplosivesInRadius?.(at, 5, 110, 'frame_stomp');
    fx.ring(_v.copy(at).setY(at.y + 0.8), UP, '#ffaa40', 5.2);
    this.dustRing(at, 3.2, 12, 1.8);
    audio.play('frame_dive', { pitch: 0.93, volume: 0.75 });
    if (struck > 0) audio.play('frame_knuckle', { pitch: 0.94 });
    camera.addTrauma(0.4);
    this.sink(0.28);
  }

  /** Each alternating support takes the weight, including the diagonal pairs on quads. */
  private footfall(): void {
    const w = this.walker;
    const { audio, camera } = this.ctx;
    const k = clamp(w.speed / FRAME.walk.forward, 0.4, 1);
    const side = Math.floor(w.stride * 2) % 2 === 0 ? -1 : 1;
    const felt = k * (camera.movementMotion ?? 1) * (this.seat?.zoomed ? 0.22 : 1);
    this.sink(FRAME.feel.stepDip * k);
    camera.kick(FRAME.feel.stepKick * felt, 0, side * 0.005 * felt);
    camera.addTrauma(FRAME.feel.stepTrauma * felt);
    audio.play('frame_step', { pitch: 0.945 + 0.022 * side, volume: 0.54 + 0.42 * k });
  }

  /** Preserve the original full-stride damage cadence and alternating crush volumes. */
  private crushStep(): void {
    const w = this.walker;
    const { audio, enemies, world } = this.ctx;
    const side = Math.floor(w.stride) % 2 === 0 ? -1 : 1;
    const c = Math.cos(w.legYaw);
    const sn = Math.sin(w.legYaw);
    _at.set(w.feet.x + c * side * 1.05 - sn * 0.4, w.feet.y, w.feet.z - sn * side * 1.05 - c * 0.4);
    if (crush(enemies, _at) > 0) audio.play('gib_squelch', { position: _at });
    world.objects?.damageExplosivesInRadius?.(_at, 2.4, 60, 'frame_stomp');
  }

  /** The big slam, twice the size, from `height`, scaled by leg stomp stats and dive-bomb multiplier. */
  private stomped(height: number, mult = 1): void {
    const S = FRAME.stomp;
    const { audio, camera, fx, physics, render, enemies, world } = this.ctx;
    const at = this.walker.feet;
    const ringScale = this.stats.stomp * mult;
    const powerScale = this.stats.stompPower * mult;
    const k = height >= S.big ? 1 : S.small;
    this.net?.news('stomp', [height]);
    this.clearSapper();
    const struck = stomp(enemies, at, height, ringScale, powerScale);
    const punted = this.ctx.combat.puntEnemyGrenades?.(at, S.radius * k * ringScale, at) ?? 0;
    if (punted > 0) this.ctx.hud.callout?.('GRENADE PUNTED');
    world.objects?.damageExplosivesInRadius?.(at, S.radius * k * ringScale, 160 * k * powerScale, 'frame_stomp');
    const vehicles = enemies.vehicles?.frameBlow?.(at, S.radius * k * ringScale, 240 * k * powerScale, null, 'frame_stomp');
    if (struck || vehicles) audio.play('frame_breaker', { pitch: 0.94 });
    fx.slam(at, 3.2 * k * ringScale);
    this.dustRing(at, 2.4 * k * ringScale, 10, 2.4 * k * ringScale);
    this.dustRing(at, 5.2 * k * ringScale, 16, 3 * k * ringScale);
    fx.chips(at, 0x6f6a63, Math.round(28 * k * ringScale));
    render.decals?.add('crack', at, UP, 11 * k * ringScale, rand(0, Math.PI * 2));
    physics.radialImpulse(_v.copy(at).setY(at.y + 0.5), S.radius * k * ringScale, 90 * k * powerScale);
    audio.play('frame_stomp', { pitch: 1.06 - 0.11 * k, volume: 0.72 + 0.28 * k });
    this.ctx.events?.emit?.('vehicle:ordnance', {
      vehicleId: 'frame',
      kind: 'stomp',
      origin: at.clone(),
      target: at.clone(),
    });
    render.post.radialBlur(0.29 * k, 0.17);
    render.post.chromatic(0.28 * k, 0.19);
    camera.addTrauma(0.55 + 0.45 * k);
    camera.kick(0.05, 0, 0);
    this.sink(FRAME.feel.stompDip * k);
  }

  private dustRing(at: THREE.Vector3, radius: number, count: number, scale: number): void {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      _v.set(at.x + Math.cos(a) * radius, at.y, at.z + Math.sin(a) * radius);
      this.ctx.fx.dust(_v, UP, scale);
    }
  }

  /** Smoke & sparks leaking from the dorsal reactor when hull integrity drops below 35%. */
  private damageEffects(dt: number): void {
    const ratio = this.health / this.maxHealth;
    if (ratio > 0.35) return;
    this.smokeFxIn -= dt;
    if (this.smokeFxIn > 0) return;
    this.smokeFxIn = ratio <= 0.2 ? 0.14 : 0.28;
    const { fx } = this.ctx;
    this.body.place(this.body.places.jets, _at);
    _at.y += 0.6;
    fx.smoke(_at, 0x2a2d32, ratio <= 0.2 ? 1.8 : 1.1, 1.5);
    if (ratio <= 0.2) fx.sparks(_at, UP, 6, '#ffaa30');
  }

  /** The burn while the jets are lit: a roar in the cockpit, a rumble in the eye, fire and smoke under the back. */
  private jets(dt: number): void {
    const w = this.walker;
    const { audio, camera, fx } = this.ctx;
    const load = clamp(w.speed / 24);
    const pull = clamp(w.speed / FRAME.walk.forward);
    // Hear the reactor spool at walking speeds, with room above it for the boost.
    if (!this.coreLoop?.alive) this.coreLoop = audio.startLoop('frame_core_loop', { fadeIn: 0.42, volume: 0.22 });
    this.coreLoop?.setPitch(0.91 + pull * 0.13 + load * 0.13, 0.15);
    this.coreLoop?.setVolume(0.22 + pull * 0.18 + load * 0.14, 0.13);
    const lit = (w.jetting && !w.grounded) || this.skating;
    if (lit) {
      if (!this.jetLoop?.alive) this.jetLoop = audio.startLoop('frame_thrust_loop', { fadeIn: 0.12, pitch: 0.96, volume: 0.56 });
      this.jetLoop?.setPitch(0.96 + 0.085 * load + clamp(w.velocity.y / 500, -0.025, 0.025), 0.18);
      this.jetLoop?.setVolume(0.56 + 0.38 * load, 0.13);
      this.flameIn -= dt;
      if (this.flameIn <= 0) {
        this.flameIn = 0.05;
        camera.addTrauma((this.skating ? 0.1 : 0.06) * (camera.movementMotion ?? 1));
        if (this.skating) {
          // Short nozzle puffs leave a fine tail, even when crossing the camera at full thrust.
          _v.set(-w.velocity.x, -6, -w.velocity.z).normalize();
          for (const nozzle of this.body.places.jetNozzles ?? STANDARD_CHASSIS_PLACES.jetNozzles!) {
            fx.jet?.(this.body.place(nozzle, _at), _v, 2);
          }
        } else {
          this.body.place(this.body.places.jets, _at);
          fx.flame(_at, DOWN, 1.4);
          fx.smoke(_at.setY(_at.y - 1.5), 0x9a9690, 1.6, 1.2);
        }
      }
    } else if (this.jetLoop) {
      if (!w.stomping) audio.play('frame_coast', { volume: 0.36 + load * 0.53 });
      this.jetLoop.stop(0.25);
      this.jetLoop = null;
    }
  }

  /** Throw grit from pad positions, even when the pilot looks across the slide. */
  private skidWake(dt: number, brake: boolean): void {
    const w = this.walker;
    this.scrapeIn -= dt;
    if (this.scrapeIn > 0 && !w.said.charged && !brake) return;
    this.scrapeIn = 0.085;
    const { fx } = this.ctx;
    const blast = w.said.charged || brake;
    if (w.said.charged) this.dustRing(w.feet, 1.95, 7, 1.3);
    if (!this.body.hasPads) {
      fx.dust(w.feet, UP, blast ? 1.6 : 0.78);
      return;
    }
    _v.set(-w.chargeDir.x, 0.34, -w.chargeDir.z).normalize();
    this.body.eachPad(at => {
      fx.dust(at, UP, blast ? 1.25 : 0.58);
      fx.sparks(at, _v, blast ? 5 : 2, '#ffb54f');
    });
  }

  /** Turn whine plus the lift stroke between footfalls. */
  private servos(dt: number): void {
    const turned = this.walker.said.turned;
    const { audio } = this.ctx;
    const w = this.walker;
    const lift = !w.grounded || this.stats.noSway || this.skating || this.melee.kicking
      ? 0 : clamp(w.speed / FRAME.walk.forward) * (0.2 + 0.32 * Math.abs(Math.sin(TAU * w.stride)));
    const effort = Math.max(lift, clamp(turned / Math.max(dt, 1e-3) / FRAME.turn.rate));
    if (effort > 0.045) {
      if (!this.servo?.alive) this.servo = audio.startLoop('frame_servo_loop', { fadeIn: 0.08, volume: 0.28 });
      this.servo.setPitch(0.94 + effort * 0.12, 0.09);
      this.servo.setVolume(0.19 + 0.47 * effort, 0.06);
      this.servoQuiet = 0.12;
    } else if (this.servo) {
      this.servoQuiet -= dt;
      if (this.servoQuiet > 0) return;
      this.servo.stop(0.1);
      this.servo = null;
    }
  }

  // ---- the arms -----------------------------------------------------------------------------------------------

  private aimGuns(dt: number, seat: GunnerSeat): void {
    this.rack.only(this.leftGun, this.rightGun);
    this.aim(this.leftGun, this.body.places.leftArm, seat, dt);
    this.aim(this.rightGun, this.body.places.rightArm, seat, dt);
  }

  private aim(gun: Gun, place: readonly [number, number, number], seat: GunnerSeat, dt: number): void {
    this.body.place(place, _pivot);
    if (this.walker.armsLockedForward) {
      gun.point(_pivot, this.walker.viewYaw, seat.pitch, dt);
      return;
    }
    if (seat.range > 6) _to.subVectors(seat.point, _pivot);
    else _to.copy(seat.aim).multiplyScalar(GUN_REACH).add(seat.view.position).sub(_pivot);
    const yaw = Math.atan2(-_to.x, -_to.z);
    const pitch = Math.atan2(_to.y, Math.hypot(_to.x, _to.z));
    gun.point(_pivot, yaw, pitch, dt);
  }

  // ---- the blows ----------------------------------------------------------------------------------------------

  private blows(dt: number, event: MeleeEvent): void {
    const w = this.walker;
    const s = w.said;
    const { audio, camera, fx, enemies, render, world } = this.ctx;
    this.trampleClock += dt;
    if (!this.melee.kicking && w.grounded && w.speed > 1.5) {
      const crushed = this.stats.crushOnDrive
        ? treadCrush(enemies, w.feet, this.trampleTimes, this.trampleClock)
        : trample(enemies, w.feet, this.trampleTimes, this.trampleClock);
      if (crushed > 0) {
        audio.play('gib_squelch', { position: w.feet, volume: 0.7 });
        camera.addTrauma(0.12);
      }
    }
    if (s.charged) {
      this.struck.clear();
      audio.play('frame_boost', { pitch: w.jetMode ? 0.94 : 1.02 });
      if (!this.seat?.zoomed && !this.melee.kicking) {
        const motion = camera.movementMotion ?? 1;
        render.post.radialBlur(0.2 * motion, 0.16);
        camera.fovPunch((this._thirdPerson ? 4 : 6) * motion, 0.42);
      }
      camera.addTrauma(0.16);
    }
    if (!this.melee.kicking && (w.charging > 0 || w.assaultBoosting)) {
      const speed = w.speed;
      if (speed > 1) {
        _v.set(w.velocity.x / speed, 0, w.velocity.z / speed);
        _at.copy(w.feet).addScaledVector(_v, FRAME.body.radius + 0.6);
        _at.y += 1;
        const shoved = shove(enemies, _at, _v, this.struck, w.feet);
        if (shoved > 0) {
          audio.play('bone_crack');
          camera.addTrauma(0.25);
        }
        world.objects?.damageExplosivesInRadius?.(_at, FRAME.body.radius + 1.5, 180, 'frame_charge');
        const hit = enemies.vehicles?.frameCharge?.(_at, _v);
        if (hit || shoved) audio.play(hit ? 'frame_breaker' : 'frame_knuckle', { pitch: 0.96 });
        if (hit === 'tank') {
          w.stopCharge(0.8);
          audio.play('frame_crush', { pitch: 0.93 });
          fx.chips(_at, 0xffa040, 24);
          camera.addTrauma(0.8);
          camera.kick(0.06, 0, 0);
          this.sink(0.3);
        } else if (hit === 'soft') {
          fx.chips(_at, 0xffa040, 18);
          camera.addTrauma(0.5);
          this.sink(0.18);
        }
      }
    }
    if (s.bumped > 0) {
      _at.copy(w.feet).addScaledVector(_v.copy(w.chargeDir), FRAME.body.radius);
      _at.y += 2;
      world.objects?.damageExplosivesInRadius?.(_at, 3.2, 220, 'frame_charge');
      audio.play('frame_land', { pitch: 0.94 });
      fx.chips(_at, 0x8a8580, 16);
      fx.dust(_at, _v.negate(), 2);
      camera.addTrauma(0.7);
      camera.kick(0.05, 0, 0);
      this.sink(0.25);
    }
    if (event === 'start') {
      this.net?.news('swing', [this.melee.index]);
      audio.play('frame_latch', { pitch: this.melee.heavy ? 0.91 : 1.02, volume: 0.52 });
    } else if (event === 'kick') {
      this.net?.news('boostKick', [w.feet.x, w.feet.y, w.feet.z, w.viewYaw]);
      audio.play('frame_dive', { pitch: 1.14, volume: 0.78 });
      if (!this.seat?.zoomed) camera.fovPunch(4, 0.21);
    } else if (event === 'kickImpact') {
      this.clearSapper();
      const kicked = boostKick(enemies, w.feet, w.viewYaw);
      _v.set(-Math.sin(w.viewYaw), 0, -Math.cos(w.viewYaw));
      const vHit = (enemies.vehicles?.frameKick?.(w.feet, _v) ?? 0)
        + (this.ctx.progression.driveables?.frameKick?.(w.feet, _v) ?? 0);
      _at.copy(w.feet).addScaledVector(_v, KICK_BLAST).y += 2;
      world.objects?.damageExplosivesInRadius?.(_at, KICK_BLAST, 280, 'frame_charge');
      kickBurst(this.ctx, w.feet, w.viewYaw);
      this.melee.landed = kicked > 0 || vHit > 0;
      if (this.melee.landed) {
        this.ctx.time.hitStop(0.062);
        this.ctx.hud.hitMarker('body');
        audio.play('frame_roundhouse');
        camera.addTrauma(0.38);
        camera.kick(0.026, 0, -0.016);
        this.sink(0.19);
      } else {
        w.addLungeImpulse(_v, 9, 0.125);
      }
      this.ctx.hud.callout?.('BOOST KICK');
    } else if (event === 'impact') {
      const { heavy, side, special } = this.melee;
      this.clearSapper();
      _at.copy(w.feet).y += 2.2;
      _v.set(-Math.sin(w.viewYaw), 0, -Math.cos(w.viewYaw));
      _right.set(Math.cos(w.viewYaw) * side, 0, -Math.sin(w.viewYaw) * side);
      const ahead = _at.clone().addScaledVector(_v, 3.2);
      const n = special ? directionalBlow(enemies, w.feet, w.viewYaw, special, side, this.contact, ahead, _v)
        : backhand(enemies, w.feet, w.viewYaw, side, heavy, this.contact);
      const radius = special ? special.reach / 2 : FRAME.backhand.reach;
      const punted = this.ctx.combat.puntEnemyGrenades?.(ahead, special ? radius : radius + 1.5, w.feet, 40) ?? 0;
      if (punted > 0) {
        audio.play('frame_armor', { pitch: 1.08, volume: 0.9 });
        this.ctx.hud.callout?.('GRENADE PUNTED');
      }
      world.objects?.damageExplosivesInRadius?.(ahead, radius, 110, 'frame_backhand');
      const vHit = special ? 0 : enemies.vehicles?.frameBlow?.(ahead, radius, heavy ? 240 : 160, _v, 'frame_backhand') ?? 0;
      this.melee.trail(this.ctx, _at, w.viewYaw);
      const recoil = this.stats.recoilScale;
      if (n > 0 || vHit > 0) {
        this.melee.landed = true;
        const point = n > 0 ? this.contact : ahead;
        this.ctx.hud.hitMarker('body');
        this.ctx.time.hitStop(heavy ? 0.068 : 0.038);
        audio.play(heavy || vHit ? 'frame_breaker' : 'frame_knuckle', { pitch: heavy ? 0.88 : side < 0 ? 1.05 : 0.97 });
        fx.sparks(point, special ? _v : _right, heavy ? 28 : 14, '#ffcc66');
        render.lights.flash(point, '#ffad55', heavy ? 12 : 7, 9, 0.09);
        if (heavy) {
          fx.slam(point, 1.65);
          fx.ring(point, UP, '#ffad55', 5.4);
        }
        this.sink(heavy ? 0.21 : 0.09);
        camera.addTrauma((heavy ? 0.46 : 0.25) * recoil);
        if (special?.kind === 'spin') camera.kick(0.015 * recoil, -0.044 * side * recoil, -0.029 * side * recoil);
        else if (special) camera.kick(0.061 * recoil, 0, 0.012 * recoil);
        else camera.kick((heavy ? 0.034 : 0.014) * recoil, heavy ? 0 : 0.021 * side * recoil, -0.014 * side * recoil);
      }
    }
  }

  // ---- the panel and hull integrity ---------------------------------------------------------------------------

  private panel(seat: GunnerSeat): void {
    const w = this.walker;
    const { rotary } = this.guns;
    this.guns.label();
    seat.heat = this.guns.heat || rotary.heat.value;
    seat.overheated = rotary.heat.overheated;
    seat.spin = rotary.spin;
    seat.legs = wrapAngle(w.legYaw - w.viewYaw);
    seat.hull = clamp(this.health / this.maxHealth);
    seat.hullText = `${Math.ceil(this.health)} / ${this.maxHealth}`;
    const snap = this.parts.snapshot(equipment(this.ignitionTime), this.breach, this.sapperLeft >= 0);
    snap.display = this.display;
    snap.spill = this.body.windshield.spill;
    snap.external = this._thirdPerson;
    this.threats.gather(this.ctx, this.eye);
    snap.threats = this.threats;
    snap.loaded = this.guns.loaded;
    // Range starts at the shot plane, independent of how far the chase camera pulls back.
    if (this._thirdPerson) snap.shotRange = this.gunSight3P.range;
    snap.gait = this.stats.gait;
    snap.cracks = this.crackStage;
    seat.frameHud = snap;
    seat.marks = this.guns.marks;
    seat.altitude = w.grounded ? 0 : w.clearance();
    const key = (a: Parameters<Ctx['input']['labelFor']>[0]) => this.ctx.input.labelFor(a);
    const drive = this.stats.drive;
    const action = drive === 'hover' ? '' : drive === 'diesel' ? 'RUN' : drive === 'afterburner' ? 'JET MODE'
      : drive === 'assault' ? 'ASSAULT' : drive === 'flight' ? 'BLAST' : drive === 'blink' ? 'BLINK' : 'BOOST';
    const jumpHint = this.stats.jump <= 0 && (drive === 'jets' || drive === 'blink' || drive === 'overcharge' || drive === 'redline')
      ? 'TRACKS' : `${key('jump')} ${w.driveHudLabel}`;
    const dashHint = action ? ` // ${key('dash')} ${action}` : '';
    const refill = w.chargeIn > 0 ? ` +${(Math.ceil(w.chargeIn * 10) / 10).toFixed(1)}s` : '';
    snap.speed = Math.round(w.speed);
    const m = this.body.motion;
    const motion = (this.ctx.camera.movementMotion ?? 1) * (seat.zoomed ? 0.2 : 1);
    snap.cabBank = m.bank * motion;
    snap.cabHeave = clamp(m.lift + this.dip * 0.65 + m.pitch * 0.28, -1, 0.6) * motion;
    snap.reserve = w.maxFuel > 0 ? clamp(w.fuel / w.maxFuel) : 0;
    snap.drive = w.driveHudLabel;
    snap.boosting = w.charging > 0 || w.jetMode || w.assaultBoosting || w.redlineBuff > 0;
    snap.boost = drive === 'diesel' ? `RUN ${w.charges}s`
      : drive === 'flight' ? `BLAST ×${Math.floor(w.fuel)}`
      : drive === 'hover' ? (w.hovering ? 'HOVER' : 'READY')
      : w.maxCharges === 0 ? `${Math.round(snap.reserve * 100)}%`
      : w.redlineBuff > 0 ? `SURGE ${w.redlineBuff.toFixed(1)}s`
      : `${w.charges}/${w.maxCharges}${refill}`;
    const opponent = this.focus ?? this.opponent;
    if (opponent?.alive) snap.duel = opponent.duel?.();
    snap.strain = this.balance.strain;
    snap.stagger = this.balance.open;
    snap.focus = this.focus ? `LOCK  ${Math.round(this.focus.center.distanceTo(w.feet))} M`
      : this.focusMiss > 0 ? 'NO CONTACT' : '';
    const tag = (m: ArmMount): string => {
      switch (m.kind) {
        case 'rotary': return m.rotary.mode === 'airburst' ? 'ROTARY AIRBURST' : 'ROTARY 20MM AP';
        case 'cannon40': return `40MM ${ROUND_NAMES[m.cannon.round]}`;
        case 'howitzer105': return '105MM HOWITZER';
        case 'vulcan30': return '30MM ROTARY';
        case 'beam': return 'RED BEAM';
        case 'cluster': return 'BOMBLET CANNON';
        case 'shotgun': return 'MECH SHOTGUN';
        case 'grenade': return '60MM GRENADE';
        case 'sword': return 'PLASMA SWORD';
        case 'bunker': return 'STAKE BLASTER';
        case 'shield': return 'ENERGY SHIELD';
        case 'flamer': return 'INCINERATOR';
        case 'plasma': return 'PLASMA RIFLE';
        case 'rail': return 'RAIL RIFLE';
      }
    };
    const sideTag = this._shoulderSide > 0 ? 'R' : 'L';
    const viewBadge = this._thirdPerson ? ` · 3P-${sideTag}` : '';
    const slamTag = this._slamAiming && this._slamValid
      ? `SLAM LOCKED ${Math.round(w.feet.distanceTo(this._slamTarget))}M`
      : w.stomping && w.stompTargeted
        ? 'PILE-DRIVER DIVE'
        : '';
    const combo = this.melee.kicking || this.melee.special ? this.melee.label
      : this.melee.active ? `${this.melee.index + 1}/3 ${this.melee.label}` : '';
    snap.action = slamTag && combo ? `${slamTag} · ${combo}` : slamTag || combo;
    seat.status = `${tag(this.guns.left)} · ${tag(this.guns.right)}${viewBadge}${snap.action ? ' · ' + snap.action : ''}`;
    const out = seat.noWayOut ? '' : ` // ${key('interact')} EXIT`;
    const slamHint = this.stats.gait === 'heavy'
      ? `HOLD ${key('slide')} AIM SLAM`
      : this.stats.gait === 'spider' ? `${key('slide')} SWEEP`
      : this.stats.gait === 'hover' ? `${key('slide')} PULSE`
      : this.stats.crushOnDrive ? 'DRIVE CRUSH'
      : `${key('slide')} STOMP`;
    const shoulderHint = this._thirdPerson ? ` // ${key('callinWarthog')} SHOULDER (${sideTag})` : '';
    const meleeKey = key('melee');
    const meleeHint = w.boosting || (w.hovering && this.intent.chargeHeld) ? `${meleeKey} BOOST KICK`
      : `${meleeKey} HOLD COMBO // ${key('left')}/${key('right')}+${meleeKey} BACKFIST // ${key('back')}+${meleeKey} UPPERCUT`;
    seat.hintText = `${jumpHint} // ${slamHint}${dashHint} // ${key('sonar')} ${this.focus ? 'UNLOCK' : 'LOCK'} // ${meleeHint} // ${key('streak')} VIEW (${this._thirdPerson ? '3P' : '1P'})${shoulderHint} // ${key('reload')} RELOAD // WHEEL ZOOM${out}`;
  }

  /**
   * Every hit while piloted routes through the Frame's active shields, Core Expansions, armoured hull, and locational
   * parts (`parts.ts`): Open Frame seat hits pass through directly to the pilot (`openSeat.ts`), Energy Shield blocks
   * frontal attacks (and reflects rockets on Perfect Guard), Assault Boost cuts frontal damage by 30%, Aegis/Dome/Fuse
   * expansions absorb or prevent lethal hits, Rotor Engine airborne hits take ×1.25, and rear reactor hits deal ×2.5.
   */
  private hit(damage: PlayerDamage): boolean {
    if (!this.deployed || this.health <= 0) return false;
    // Foreclosure keeps the assault live through boarding. Absorb hits until the pilot has control.
    if (this.rise < 1 && this.ctx.campaign?.runner?.mission.id === 'foreclosure') return true;
    if (routeOpenSeatHit(damage, this.walker.feet, this.walker.viewYaw, this.stats.openSeat)) {
      return false;
    }
    const { audio, camera, fx, hud, render } = this.ctx;
    const w = this.walker;

    // Compute frontal alignment of incoming attack for Energy Shield & Assault Boost DR.
    let localAhead = 1;
    if (damage.from) {
      const dx = damage.from.x - w.feet.x;
      const dz = damage.from.z - w.feet.z;
      const horiz = Math.hypot(dx, dz) || 1;
      const fxDir = -Math.sin(w.viewYaw);
      const fzDir = -Math.cos(w.viewYaw);
      localAhead = (dx * fxDir + dz * fzDir) / horiz;
    }

    const source = damage.source ?? '';
    let amount = antiFrameDamage(source, damage.amount);
    // A lateral ignition can graze one incoming round. A rush straight into the muzzle cannot.
    if (this.dodge > 0 && w.boosting && damage.type !== 'crush' && damage.type !== 'melee' && damage.from && pilotImpact(source, amount) > 0) {
      _v.subVectors(damage.from, w.feet).setY(0).normalize();
      if (w.speed > 5 && Math.abs(_v.dot(w.velocity)) < w.speed * 0.6) {
        this.dodge = 0;
        this.balance.strain = Math.max(0, this.balance.strain - 0.36);
        fx.sparks(_at.copy(w.feet).addScaledVector(_v, 1.7).setY(w.feet.y + 3.4), _v, 14, '#94eeff');
        audio.play('frame_armor', { pitch: 1.25 });
        hud.callout?.('GLANCING HIT');
        amount *= 0.18;
      }
    }
    if (this.balance.stagger > 0 && pilotImpact(source, amount) > 0) amount *= 1.4;
    if (!w.grounded && this.stats.airborneDamageMult !== 1) {
      amount *= this.stats.airborneDamageMult;
    }

    // Active Energy Shield arm: frontal damage reduction + Perfect Guard reflection.
    const shield = this.guns.activeShield();
    if (shield && localAhead > 0.15) {
      amount *= 1 - clamp(shield.reduction, 0, 0.98);
      _at.copy(w.feet).setY(w.feet.y + 3.0);
      _v.set(-Math.sin(w.viewYaw), 0, -Math.cos(w.viewYaw));
      _at.addScaledVector(_v, 2.2);
      fx.sparks(_at, _v, shield.perfect ? 18 : 8, shield.perfect ? '#99f6ff' : '#44ccff');
      audio.play('frame_armor', { pitch: shield.perfect ? 1.1 : 1, volume: shield.perfect ? 0.9 : 0.55 });
      if (shield.perfect && damage.type === 'explosive' && damage.from) {
        _to.subVectors(damage.from, _at).normalize().multiplyScalar(58);
        this.ctx.combat.spawnProjectile({
          origin: _at.clone(),
          velocity: _to.clone(),
          damage: Math.max(240, damage.amount),
          team: 'player',
          source: 'frame_shield_reflect',
          kind: 'rocket',
          gravity: 0,
          explosion: { radius: 5.5, damage: Math.max(240, damage.amount), kind: 'rocket', selfDamage: 0, playerPush: 0 },
        });
        fx.ring(_at, _v, '#99f6ff', 3.4);
        hud.callout?.('PERFECT GUARD — REFLECTED');
      }
    }

    // Assault Boost Drive: 30% frontal damage reduction while boosting forward.
    if (w.assaultBoosting && localAhead > 0.2) {
      amount *= 0.7;
    }

    // Core Expansion interception (Aegis Barrier, Bunker Dome, Last-Stand Fuse).
    const preExpansion = amount;
    amount = this.guns.absorbExpansionDamage(amount, this.health, damage.from, w.feet, w.viewYaw, () => this.clearSapper());
    if (amount <= 0) {
      camera.addTrauma(0.06);
      if (this.seat) this.panel(this.seat);
      return true;
    }

    const effective = amount === damage.amount ? damage : { ...damage, amount };
    const prevCracks = this.crackStage;
    const res = this.parts.hit(effective, w.feet, w.viewYaw);

    // Last-Stand Fuse survival clamp: if active or just triggered, never let hull HP drop below 1.
    if (this.guns.expansion.visual.terminalActive && this.parts.hp <= 0 && amount < preExpansion) {
      this.parts.hp = 1;
      res.killed = false;
    }

    if (res.blocked) {
      audio.play('frame_armor', { pitch: rand(1.02, 1.1), volume: 0.24 });
      camera.addTrauma(0.015);
      return true;
    }
    // Small arms glance off. Heavy hits and accumulated chip damage scar the actual exterior,
    // even if the pilot was looking through the canopy at the time.
    if (!res.killed && (res.broke || res.dealt >= 100
        || Math.floor((this.parts.hp + res.dealt) / 150) !== Math.floor(this.parts.hp / 150))) {
      const leg = res.part === 'leftLeg' || res.part === 'rightLeg';
      _at.copy(w.feet).y += leg ? 1.65 : res.part === 'pod' ? 4.9 : 3.65;
      if (leg || res.part === 'pod') {
        const offset = res.part === 'leftLeg' ? -1 : 1;
        _at.x += offset * Math.cos(w.viewYaw);
        _at.z -= offset * Math.sin(w.viewYaw);
      }
      if (damage.from) _v.subVectors(_at, damage.from).setY(0);
      else _v.set(Math.sin(w.viewYaw), 0, Math.cos(w.viewYaw));
      this.armor.hit(leg ? this.body.legs : this.body.hull, _at, clamp(res.dealt / 260, 0.32, 0.9), _v);
    }
    const force = pilotImpact(source, amount);
    if (!res.killed && this.balance.hit(force)) {
      this.focus = null;
      this.melee.reset();
      this.guns.silence();
      this.clearSlamAim();
      w.releaseControls();
      if (damage.from && this.stats.gait !== 'heavy') {
        _v.subVectors(w.feet, damage.from).setY(0);
        w.addLungeImpulse(_v, 11, 0.19);
      }
      this.sink(0.37);
      camera.kick(0.04, 0, localAhead < 0 ? -0.03 : 0.03);
      audio.play('frame_breaker', { pitch: 0.78 });
      hud.callout?.('STAGGERED');
    }
    if (res.cracked) {
      audio.play('glass_break', { pitch: 1.15, volume: 0.7 });
      camera.kick(0.02, rand(-0.015, 0.015), 0);
      hud.feed('CANOPY GLASS FRACTURED', '#ff7a30');
    }
    if (res.part === 'reactor') {
      audio.play('plate_destroyed', { pitch: 0.75, volume: 0.9 });
      audio.play('veh_hit_heavy', { pitch: rand(0.9, 1.04), volume: 0.9 });
      camera.addTrauma(0.45);
      render.post.chromatic(0.24, 0.16);
      hud.feed('REAR REACTOR HIT', FRAME_COLOR);
    } else if (res.dealt >= 40 || damage.type === 'explosive' || damage.type === 'crush') {
      audio.play('veh_hit_heavy', { pitch: rand(0.9, 1.06), volume: 0.92 });
      camera.addTrauma(clamp(res.dealt / 180, 0.12, 0.42));
      render.post.chromatic(0.22, 0.14);
    } else {
      audio.play('frame_armor', { pitch: rand(0.92, 1.08), volume: 0.72 });
      camera.addTrauma(0.035);
    }
    if (res.broke === 'leftLeg' || res.broke === 'rightLeg') {
      audio.play('frame_crush', { pitch: 0.91, volume: 0.9 });
      audio.play('explosion_debris', { volume: 0.65 });
      camera.addTrauma(0.65);
      hud.feed(res.broke === 'leftLeg' ? 'LEFT LEG CRIPPLED' : 'RIGHT LEG CRIPPLED', FRAME_COLOR);
    } else if (res.broke === 'pod') {
      audio.play('plate_destroyed', { pitch: 0.65, volume: 0.9 });
      camera.addTrauma(0.5);
      hud.feed('SHOULDER POD DESTROYED', FRAME_COLOR);
    }
    if (this.crackStage > prevCracks) {
      audio.play('concrete_crumble', { pitch: 1.4, volume: 0.75 });
      this.body.setCracks(this.crackStage);
    }
    this.walker.speedScale = this.parts.speedScale * this.stats.walk * this.guns.walkSpeedMult;
    this.guns.podOnline = this.parts.podOnline && this.stats.shoulders > 0;
    if (this.seat) this.panel(this.seat);
    if (res.killed || this.health <= 0) this.destroy();
    return true;
  }

  /** Hull failure: dramatic blast hurting surrounding enemies, safe emergency eject if piloted, and the Frame is gone. */
  destroy(): void {
    if (!this.deployed && !this.occupied) return;
    const { audio, camera, combat, fx, hud, player } = this.ctx;
    const H = FRAME.hull;
    const wasOccupied = this.occupied;
    this.deployed = false;
    this.cancelClimb();
    this.clearKneel();
    this.hatch.reset();
    this.parts.hp = 0;
    this.clearParkedUi();

    this.wreckage.suit(this.body, this.leftGun.root, this.rightGun.root, this.walker.feet, this.walker.viewYaw);
    if (this.told) this.net?.news('wreck');
    _at.copy(this.walker.feet);
    _at.y += 2.6;
    combat.explode(_at, {
      kind: 'rocket', source: 'frame_stomp', radius: H.explodeRadius, damage: H.explodeDamage,
      shake: 0.9, team: 'player', selfDamage: 0, playerPush: 0, worldObject: true,
    });
    fx.explosion(_at, { kind: 'rocket', radius: H.explodeRadius, scale: 2.2 });
    fx.ring(this.walker.feet, UP, '#ff5020', H.explodeRadius * 1.4);
    fx.sparks(_at, UP, 32, '#ffaa40');
    audio.play('veh_destroyed', wasOccupied ? { volume: 1 } : { position: _at, volume: 1 });
    audio.play('explosion_debris', { position: _at, volume: 1 });
    audio.play('frame_crush', { position: _at, pitch: 0.91 });
    camera.addTrauma(0.9);
    hud.feed(wasOccupied ? 'DISTRAINT 4 DESTROYED // EMERGENCY EJECT' : 'DISTRAINT 4 DESTROYED', '#ff4a3a');

    if (this.seat) {
      this.seat.plan.grace = H.exitGrace;
      this.seat.leave(false);
    }
    this.releaseSeat();
    this.hideMeshes();
    this.clearNet();
    if (wasOccupied) {
      this.findExitSpot(_at);
      _at.y += 1.4;
      player.teleport(_at, this.walker.viewYaw);
    }
  }

  /** Releases seat ownership and active audio loops without hiding a still-deployed parked mech. */
  private releaseSeat(): void {
    this.seat = null;
    this.walker.releaseControls(true);
    this.focus = this.opponent = null;
    this.scanIn = this.dodge = 0;
    this.focusMiss = 0;
    this.camClearance = Infinity;
    this.threats.clear();
    this.unbindViewKey();
    this.clearSlamAim();
    if (this.ctx.player.interceptor === this.intercept) this.ctx.player.interceptor = null;
    this.guns.silence();
    for (const [gun] of this.armPlaces()) {
      gun.setPoseOffset(0, 0, 0);
      gun.setActive(0);
    }
    this.sensor.clear();
    this.coreLoop?.stop(0.23);
    this.coreLoop = null;
    this.jetLoop?.stop(0.2);
    this.jetLoop = null;
    this.servo?.stop(0.1);
    this.servo = null;
  }

  private hideMeshes(): void {
    this.body.hide();
    this.rack.hideAll();
  }

  private clearNet(): void {
    if (this.told) this.net?.pose(null);
    this.told = false;
    this.tellIn = 0;
  }
}
