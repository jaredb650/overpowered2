/**
 * Runtime controller for the three new player-usable emplacements (`mortar`, `aa`, `gl`).
 *
 * Encapsulates model construction, articulation (turret yaw, barrel elevation, recoil, wheel spin,
 * mortar shell drop, GL feed-cover + ammo-can reload), firing, HUD state, and arm IK targets so
 * `src/vehicles/emplacement.ts` stays concise and the existing mounted gun (`mg`) remains untouched.
 */
import * as THREE from 'three';
import type { Ctx } from '../../core/contracts';
import { clamp, damp, rand, wrapAngle } from '../../core/math';
import type { Kit } from '../../weapons/viewmodels/kit/kit';
import type { GunnerSeat, SeatPlan } from '../seat';
import type { Heat } from '../emplacement';
import { AA_PIVOT_Y, buildAaModel } from './aaModel';
import { EmplacementArms } from './arms';
import {
  AA_COOL_RATE,
  AA_HEAT_PER_SHOT,
  AA_RPS,
  AA_SHELL_SPEED,
  AA_VENT_RATE,
  collectEnemyAircraft,
  EmplacementOrdnance,
  GL_BELT_SIZE,
  GL_RELOAD_SECONDS,
  GL_RPS,
  MORTAR_CYCLE_SECONDS,
  MORTAR_DROP_DELAY,
  MORTAR_MAX_RANGE,
  MORTAR_MIN_RANGE,
  MortarLandingRing,
  sampleTerrainY,
  solveLeadPoint,
  solveMortarLaunch,
  type AircraftTrack,
} from './ballistics';
import { buildGlModel, GL_PIVOT_Y } from './glModel';
import { buildMortarModel, MORTAR_DEFAULT_ELEV } from './mortarModel';
import { clearMountHud, setMountHud, type EmplacementKind, type EmplacementModelRig, type MountHudState } from './types';

export type ExtendedEmplacementKind = Exclude<EmplacementKind, 'mg'>;

const MAX_LEAD_PIPS = 6;
const MORTAR_PITCH_MIN = -0.38;
const MORTAR_PITCH_MAX = 0.04;
const UP = new THREE.Vector3(0, 1, 0);

const _muzzle = new THREE.Vector3();
const _muzzleDir = new THREE.Vector3();
const _target = new THREE.Vector3();
const _vel = new THREE.Vector3();
const _eye = new THREE.Vector3();
const _casing = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _leadOut = new THREE.Vector3();

/**
 * The manned camera of each mount: eye relative to the gun's pivot along the aim (right, up, back, as `SeatPlan.eye`),
 * and the field of view. The eye orbits the pivot with the aim, so the elevating gun and the hands on it hold still on
 * screen. Each is set so the barrel or tube and both hands sit in the lower third and the rest of the view is open.
 */
export const MOUNT_VIEW: Readonly<Record<ExtendedEmplacementKind, { eye: readonly [number, number, number]; fov: number }>> = {
  // Kneeling behind and left of the tube: the tube rises on the right of the aim point, hands on the wheel and clamp.
  mortar: { eye: [-0.3, 0.45, 0.74], fov: 74 },
  // Seated: eye just over the low cradle so both barrels show, the ring sight round the aim, hands on the two grips.
  aa: { eye: [0, 0.25, 0.94], fov: 72 },
  // Crouched behind the spade grips, looking over the short rear sight down the barrel.
  gl: { eye: [0, 0.27, 1.0], fov: 72 },
};

export interface ExtendedEmplacementMeta {
  readonly label: string;
  readonly prompt: string;
  readonly feedLabel: string;
  readonly maxHp: number;
  readonly pivotY: number;
  readonly standBack: number;
  readonly defaultArc: number;
  readonly heat: { heatPerShot: number; cool: number; vent: number };
}

export const EXTENDED_META: Readonly<Record<ExtendedEmplacementKind, ExtendedEmplacementMeta>> = {
  mortar: {
    label: '81MM MORTAR // INDIRECT',
    prompt: 'MAN MORTAR',
    feedLabel: 'EMPLACED MORTAR',
    maxHp: 220,
    pivotY: 1.05,
    standBack: 0.92,
    defaultArc: Math.PI,
    heat: { heatPerShot: 0, cool: 1, vent: 1 },
  },
  aa: {
    label: 'TWIN 30MM AA // FLAK',
    prompt: 'MAN AA GUN',
    feedLabel: 'EMPLACED AA GUN',
    maxHp: 360,
    pivotY: AA_PIVOT_Y,
    standBack: 0.62,
    defaultArc: Math.PI,
    heat: { heatPerShot: AA_HEAT_PER_SHOT, cool: AA_COOL_RATE, vent: AA_VENT_RATE },
  },
  gl: {
    label: '40MM AUTO GL // BELT-FED',
    prompt: 'MAN GRENADE LAUNCHER',
    feedLabel: 'EMPLACED GL',
    maxHp: 260,
    pivotY: GL_PIVOT_Y,
    standBack: 0.92,
    defaultArc: 1.35,
    heat: { heatPerShot: 0, cool: 1, vent: 1 },
  },
};

export interface SharedEmplacementRig {
  readonly kit: Kit;
  readonly ordnance: EmplacementOrdnance;
  readonly arms: EmplacementArms;
  readonly landingRing: MortarLandingRing;
}

export class EmplacementController {
  readonly rig: EmplacementModelRig;
  readonly meta: ExtendedEmplacementMeta;

  // Live mortar state
  mortarRangeM = 120;
  mortarTofS = 5.34;
  readonly mortarTarget = new THREE.Vector3();
  private readonly mortarLaunchVel = new THREE.Vector3();
  private mortarElevRad = MORTAR_DEFAULT_ELEV;
  private mortarCycleLeft = 0;
  private mortarDropActive = false;
  private mortarDropTime = 0;
  private mortarDropClinked = false;
  private mortarWheelAngle = 0;
  private mortarRecoil = 0;

  // Live AA state
  private aaBarrelIdx = 0;
  private aaRecoilL = 0;
  private aaRecoilR = 0;
  private aaRoundIn = 0;
  private aaFired = 0;
  private readonly airTracks: AircraftTrack[] = Array.from({ length: 12 }, () => ({
    pos: new THREE.Vector3(),
    vel: new THREE.Vector3(),
    radius: 6,
  }));
  private readonly leadPool: [number, number, number][] = Array.from({ length: MAX_LEAD_PIPS }, () => [0, 0, 0]);
  private readonly leadPips: [number, number, number][] = [];

  // Live GL state
  glAmmo = GL_BELT_SIZE;
  glReloading = false;
  glReloadTime = 0;
  private glRoundIn = 0;
  private glRecoil = 0;
  private glBeltJitter = 0;
  private glReloadStage = 0;

  // Shared HUD bridge (zero allocation per frame)
  readonly hudState: MountHudState;
  private readonly hudWeapon = { name: '', ammo: 0, max: 1, reload: -1, selected: true };
  private readonly ammoCanRest = new THREE.Vector3();
  private readonly beltRest = new THREE.Vector3();
  private readonly barrelLRestZ: number;
  private readonly barrelRRestZ: number;
  private readonly recoilRestY: number;
  private readonly recoilRestZ: number;

  /** Optional inspection override so sandbox contact sheets can pose the hands even outside a seat. */
  inspectHands = false;
  /** Sandbox only: show the mortar's landing ring with nobody on the gun (the studio's outside shots). */
  inspectRing = false;

  constructor(
    private readonly ctx: Ctx,
    private readonly shared: SharedEmplacementRig,
    readonly kind: ExtendedEmplacementKind,
    private readonly basePos: THREE.Vector3,
    private readonly baseYaw: number,
  ) {
    this.meta = EXTENDED_META[kind];
    this.rig = kind === 'mortar'
      ? buildMortarModel(shared.kit)
      : kind === 'aa'
        ? buildAaModel(shared.kit)
        : buildGlModel(shared.kit);

    this.rig.root.position.copy(basePos);
    this.rig.base.rotation.y = baseYaw;
    this.rig.turret.rotation.y = baseYaw;
    ctx.render.scene.add(this.rig.root);

    this.barrelLRestZ = this.rig.parts.barrelL?.position.z ?? -0.32;
    this.barrelRRestZ = this.rig.parts.barrelR?.position.z ?? -0.32;
    this.recoilRestY = this.rig.parts.recoil?.position.y ?? 0;
    this.recoilRestZ = this.rig.parts.recoil?.position.z ?? -0.32;
    if (this.rig.parts.ammoCan) this.ammoCanRest.copy(this.rig.parts.ammoCan.position);
    if (this.rig.parts.belt) this.beltRest.copy(this.rig.parts.belt.position);

    this.hudState = {
      kind,
      hideHeat: kind !== 'aa',
      mortarRangeM: kind === 'mortar' ? this.mortarRangeM : NaN,
      mortarTofS: kind === 'mortar' ? this.mortarTofS : NaN,
      leadPips: this.leadPips,
    };

    this.hudWeapon.name = kind === 'mortar' ? '81MM HE MORTAR' : kind === 'gl' ? '40MM AUTO GL' : '30MM TWIN AA';
    this.hudWeapon.max = kind === 'gl' ? GL_BELT_SIZE : 1;
    this.hudWeapon.ammo = kind === 'gl' ? GL_BELT_SIZE : 1;

    this.applyPose(baseYaw, kind === 'mortar' ? -0.24 : 0);
  }

  seatPlan(arc: number): SeatPlan {
    if (this.kind === 'mortar') {
      return {
        label: this.meta.label,
        tone: 'mount',
        seconds: Infinity,
        fov: MOUNT_VIEW.mortar.fov,
        zoomFov: 44,
        aimZooms: true,
        arcCenter: 0,
        arcHalf: arc,
        pitchMin: MORTAR_PITCH_MIN,
        pitchMax: MORTAR_PITCH_MAX,
        lock: 0,
        roll: 0,
        eye: [...MOUNT_VIEW.mortar.eye],
        reach: 400,
        grade: null,
        enemyColor: '#ff7a30',
        grace: 0,
        shake: 0.4,
        exposed: true,
      };
    }
    if (this.kind === 'aa') {
      return {
        label: this.meta.label,
        tone: 'mount',
        seconds: Infinity,
        fov: MOUNT_VIEW.aa.fov,
        zoomFov: 38,
        aimZooms: true,
        arcCenter: 0,
        arcHalf: arc,
        pitchMin: -0.22,
        pitchMax: 1.32,
        lock: 0,
        roll: 0,
        eye: [...MOUNT_VIEW.aa.eye],
        reach: 800,
        grade: null,
        enemyColor: '#ff7a30',
        grace: 0,
        shake: 0.5,
        exposed: true,
      };
    }
    return {
      label: this.meta.label,
      tone: 'mount',
      seconds: Infinity,
      fov: MOUNT_VIEW.gl.fov,
      zoomFov: 42,
      aimZooms: true,
      arcCenter: 0,
      arcHalf: arc,
      pitchMin: -0.26,
      pitchMax: 0.62,
      lock: 0,
      roll: 0,
      eye: [...MOUNT_VIEW.gl.eye],
      reach: 300,
      grade: null,
      enemyColor: '#ff7a30',
      grace: 0,
      shake: 0.45,
      exposed: true,
    };
  }

  onMan(seat: GunnerSeat): void {
    setMountHud(seat, this.hudState);
    if (this.kind === 'mortar') {
      seat.hintText = 'MOUSE TURN / RANGE (40–350 M) // LMB FIRE // RMB ZOOM // E LEAVE';
      seat.weapons.length = 0;
      seat.weapons.push(this.hudWeapon);
    } else if (this.kind === 'aa') {
      seat.hintText = 'LMB FIRE (6 RPS) // AIM AT GREEN LEAD MARKER // RMB ZOOM // E LEAVE';
      seat.weapons.length = 0;
    } else {
      seat.hintText = 'LMB FIRE (5 RPS) // R RELOAD (48-RD BELT) // RMB ZOOM // E LEAVE';
      seat.weapons.length = 0;
      seat.weapons.push(this.hudWeapon);
    }
  }

  onLeave(seat: GunnerSeat | null): void {
    if (seat) clearMountHud(seat);
    if (this.kind === 'mortar') this.shared.landingRing.hide();
    if (!this.inspectHands) this.shared.arms.hide();
  }

  hideHands(): void {
    this.shared.arms.hide();
  }

  setDestroyed(destroyed: boolean): void {
    this.rig.base.visible = !destroyed;
    this.rig.turret.visible = !destroyed;
    this.rig.wreck.visible = destroyed;
    if (destroyed) {
      if (this.kind === 'mortar') this.shared.landingRing.hide();
      this.shared.arms.hide();
    }
  }

  reset(yaw: number): void {
    this.setDestroyed(false);
    this.mortarRangeM = 120;
    this.mortarCycleLeft = 0;
    this.mortarDropActive = false;
    this.mortarDropTime = 0;
    this.mortarRecoil = 0;
    this.aaBarrelIdx = 0;
    this.aaRecoilL = 0;
    this.aaRecoilR = 0;
    this.aaRoundIn = 0;
    this.aaFired = 0;
    this.glAmmo = GL_BELT_SIZE;
    this.glReloading = false;
    this.glReloadTime = 0;
    this.glRoundIn = 0;
    this.glRecoil = 0;
    this.glReloadStage = 0;
    if (this.rig.parts.shell) this.rig.parts.shell.visible = false;
    if (this.rig.parts.feedCover) this.rig.parts.feedCover.rotation.x = 0;
    if (this.rig.parts.ammoCan) {
      this.rig.parts.ammoCan.position.copy(this.ammoCanRest);
      this.rig.parts.ammoCan.rotation.set(0, 0, 0);
      this.rig.parts.ammoCan.visible = true;
    }
    if (this.rig.parts.belt) {
      this.rig.parts.belt.position.copy(this.beltRest);
      this.rig.parts.belt.visible = true;
    }
    this.applyPose(yaw, this.kind === 'mortar' ? -0.24 : 0);
  }

  /** Directly sets mortar range in metres (clamped to 40..350 m) and recomputes landing target. */
  setMortarRange(meters: number, yaw: number): void {
    this.mortarRangeM = clamp(meters, MORTAR_MIN_RANGE, MORTAR_MAX_RANGE);
    this.solveMortar(yaw);
  }

  /** Converts current `mortarRangeM` back to the equivalent `seat.pitch` angle. */
  mortarPitchForRange(): number {
    const u = clamp((this.mortarRangeM - MORTAR_MIN_RANGE) / (MORTAR_MAX_RANGE - MORTAR_MIN_RANGE), 0, 1);
    return MORTAR_PITCH_MIN + u * (MORTAR_PITCH_MAX - MORTAR_PITCH_MIN);
  }

  /**
   * The manned camera's position for a yaw and pitch, exactly as `GunnerSeat` places it (the eye orbits the pivot along
   * the aim). Used for the arms under sandbox inspection, and by the studio page so its first-person views are the game's.
   */
  eyeFor(yaw: number, pitch: number, out: THREE.Vector3): THREE.Vector3 {
    const e = MOUNT_VIEW[this.kind].eye;
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    const sy = Math.sin(yaw);
    const cy = Math.cos(yaw);
    // aim = (-sy cp, sp, -cy cp), right = (cy, 0, -sy), up = right x aim = (sy sp, cp, cy sp).
    out.set(
      this.basePos.x + cy * e[0] + sy * sp * e[1] + sy * cp * e[2],
      this.basePos.y + this.meta.pivotY + cp * e[1] - sp * e[2],
      this.basePos.z - sy * e[0] + cy * sp * e[1] + cy * cp * e[2],
    );
    return out;
  }

  private solveMortar(yaw: number): void {
    const r = this.mortarRangeM;
    const tx = this.basePos.x - Math.sin(yaw) * r;
    const tz = this.basePos.z - Math.cos(yaw) * r;
    const ty = sampleTerrainY(this.ctx, tx, tz, this.basePos.y, this.basePos.y);
    this.mortarTarget.set(tx, ty, tz);

    this.rig.root.updateMatrixWorld(true);
    const muzzleSock = this.rig.sockets.muzzle;
    if (muzzleSock) muzzleSock.getWorldPosition(_muzzle);
    else _muzzle.set(this.basePos.x, this.basePos.y + 1.15, this.basePos.z);

    const sol = solveMortarLaunch(_muzzle, this.mortarTarget, r, this.mortarLaunchVel);
    this.mortarTofS = sol.tof;
    this.mortarElevRad = sol.elevationRad;
    this.hudState.mortarRangeM = r;
    this.hudState.mortarTofS = sol.tof;
  }

  /** Applies live turret yaw and elevation pitch to the model rig. */
  applyPose(yaw: number, pitch: number): void {
    this.rig.turret.rotation.y = yaw;
    if (this.kind === 'mortar') {
      // Tube points along +Y at rot.x = 0; tilting forward toward -Z by (PI/2 - elevRad).
      this.rig.elevation.rotation.x = -(Math.PI / 2 - clamp(this.mortarElevRad, 0.72, 1.40));
    } else {
      // AA and GL point along -Z at rot.x = 0; positive rot.x pitches nose UP!
      this.rig.elevation.rotation.x = pitch;
    }
  }

  /**
   * Advances articulation, firing, reloads, HUD telemetry, landing ring, and world-space player hands.
   * Returns `true` if actively firing this frame.
   */
  update(
    dt: number,
    yaw: number,
    pitch: number,
    firing: boolean,
    target: THREE.Vector3 | null,
    seat: GunnerSeat | null,
    heat: Heat,
  ): boolean {
    if (this.kind === 'mortar') {
      return this.updateMortar(dt, yaw, pitch, firing, seat);
    }
    if (this.kind === 'aa') {
      return this.updateAa(dt, yaw, pitch, firing, target, seat, heat);
    }
    return this.updateGl(dt, yaw, pitch, firing, target, seat);
  }

  // ---- Mortar update ----------------------------------------------------------------------------

  private updateMortar(dt: number, yaw: number, pitch: number, firing: boolean, seat: GunnerSeat | null): boolean {
    if (seat) {
      const u = clamp((pitch - MORTAR_PITCH_MIN) / (MORTAR_PITCH_MAX - MORTAR_PITCH_MIN), 0, 1);
      const nextRange = MORTAR_MIN_RANGE + u * (MORTAR_MAX_RANGE - MORTAR_MIN_RANGE);
      const delta = nextRange - this.mortarRangeM;
      this.mortarWheelAngle += delta * 0.25;
      this.mortarRangeM = nextRange;
    }

    this.solveMortar(yaw);
    this.applyPose(yaw, pitch);

    if (this.rig.parts.wheel) {
      this.rig.parts.wheel.rotation.x = this.mortarWheelAngle;
    }

    // Recoil spring along bore axis (-Y in elevation space, zero camera roll/twist).
    // Slow enough return that the kick reads on screen (about 0.15 s to settle).
    this.mortarRecoil = damp(this.mortarRecoil, 0, 8, dt);
    if (this.rig.parts.recoil) {
      this.rig.parts.recoil.position.y = this.recoilRestY - this.mortarRecoil;
    }

    // Cycle cooldown & visible shell-drop firing sequence.
    if (this.mortarCycleLeft > 0) this.mortarCycleLeft = Math.max(0, this.mortarCycleLeft - dt);

    let firedNow = false;
    if (firing && this.mortarCycleLeft <= 0 && !this.mortarDropActive) {
      this.mortarDropActive = true;
      this.mortarDropTime = 0;
      this.mortarDropClinked = false;
      this.mortarCycleLeft = MORTAR_CYCLE_SECONDS;
    }

    const shellPart = this.rig.parts.shell;
    let rightDropBlend = 0;
    if (this.mortarDropActive) {
      this.mortarDropTime += dt;
      const p = clamp(this.mortarDropTime / MORTAR_DROP_DELAY, 0, 1);
      if (!this.mortarDropClinked && this.mortarDropTime >= 0.04) {
        this.mortarDropClinked = true;
        this.ctx.audio.play('reload_shell_in', { position: seat ? undefined : this.basePos, pitch: 0.72, volume: 0.7 });
      }
      if (shellPart) {
        shellPart.visible = true;
        // Shell drops visibly straight down into the smooth-bore tube!
        shellPart.position.set(0, 1.2 + 0.24 - p * 0.42, 0);
      }
      rightDropBlend = p < 0.45 ? p / 0.45 : Math.max(0, 1 - (p - 0.45) / 0.55);

      if (this.mortarDropTime >= MORTAR_DROP_DELAY) {
        this.mortarDropActive = false;
        if (shellPart) shellPart.visible = false;
        this.launchMortarShell(seat);
        firedNow = true;
      }
    } else if (shellPart) {
      shellPart.visible = false;
    }

    // Update landing ring while manned or under sandbox inspection.
    if (seat || this.inspectHands || this.inspectRing) {
      this.rig.root.updateMatrixWorld(true);
      this.rig.sockets.muzzle!.getWorldPosition(_muzzle);
      this.shared.landingRing.update(this.ctx, _muzzle, this.mortarTarget, this.mortarLaunchVel, this.mortarTofS);
    }
    if (seat) {
      this.hudWeapon.ammo = this.mortarCycleLeft <= 0 ? 1 : 0;
      this.hudWeapon.max = 1;
      this.hudWeapon.reload = this.mortarCycleLeft > 0 ? clamp(1 - this.mortarCycleLeft / MORTAR_CYCLE_SECONDS, 0, 1) : -1;
      seat.status = `RNG ${Math.round(this.mortarRangeM)}M`;
    }

    // Position world-space tactical hands when manned or under sandbox inspection.
    if (seat || this.inspectHands) {
      this.rig.root.updateMatrixWorld(true);
      if (seat) _eye.copy(seat.view.position);
      else this.eyeFor(yaw, pitch, _eye);
      this.shared.arms.update({
        eye: _eye,
        yaw: seat ? seat.view.yaw : yaw,
        pitch: seat ? seat.view.pitch : pitch,
        leftSocket: this.rig.sockets.handL!,
        rightSocket: this.rig.sockets.handR!,
        rightAltSocket: this.rig.sockets.handRDrop,
        rightAltBlend: rightDropBlend,
        leftPose: 'foregrip',
        rightPose: rightDropBlend > 0.25 ? 'cup' : 'foregrip',
      });
    }

    return firedNow || this.mortarDropActive;
  }

  private launchMortarShell(seat: GunnerSeat | null): void {
    const { audio, camera, fx } = this.ctx;
    this.rig.root.updateMatrixWorld(true);
    const muzzleSock = this.rig.sockets.muzzle!;
    muzzleSock.getWorldPosition(_muzzle);
    muzzleSock.getWorldQuaternion(_q);
    _muzzleDir.set(0, 0, -1).applyQuaternion(_q).normalize();

    // Re-solve from exact live muzzle position so impact lands right on the preview ring.
    const sol = solveMortarLaunch(_muzzle, this.mortarTarget, this.mortarRangeM, this.mortarLaunchVel);
    this.mortarTofS = sol.tof;
    this.shared.ordnance.spawnMortar(_muzzle, this.mortarTarget, this.mortarLaunchVel, sol.tof);

    // Mount recoil along bore axis + deep thump + warm muzzle flash + smoke puff!
    this.mortarRecoil = 0.11;
    fx.muzzleFlash?.(_muzzle, _muzzleDir, 'hmg', { source: muzzleSock });
    fx.smoke?.(_muzzle, 0xc8d0d8, 1.35, 1.4);
    audio.play('launcher_thump', { position: seat ? undefined : _muzzle, pitch: 0.74, volume: 0.95 });
    if (seat) {
      // Subtle punch trauma only; never roll or twist the camera!
      camera.addTrauma(0.14);
    }
  }

  // ---- AA Gun update ----------------------------------------------------------------------------

  private updateAa(
    dt: number,
    yaw: number,
    pitch: number,
    firing: boolean,
    target: THREE.Vector3 | null,
    seat: GunnerSeat | null,
    heat: Heat,
  ): boolean {
    this.applyPose(yaw, pitch);

    // Independent left/right barrel recoil recovery (mount recoil only, never camera roll/twist).
    this.aaRecoilL = damp(this.aaRecoilL, 0, 12, dt);
    this.aaRecoilR = damp(this.aaRecoilR, 0, 12, dt);
    if (this.rig.parts.barrelL) this.rig.parts.barrelL.position.z = this.barrelLRestZ + this.aaRecoilL;
    if (this.rig.parts.barrelR) this.rig.parts.barrelR.position.z = this.barrelRRestZ + this.aaRecoilR;

    const want = firing && !heat.overheated;
    if (want) {
      this.aaRoundIn -= dt;
      for (let i = 0; this.aaRoundIn <= 0 && i < 3; i++) {
        this.aaRoundIn += 1 / AA_RPS;
        this.fireAaRound(target, seat);
        if (heat.shot()) {
          this.ctx.audio.play('steam_burst', { position: seat ? undefined : this.basePos, volume: 0.9 });
          break;
        }
      }
      if (this.aaRoundIn < 0) this.aaRoundIn = 0;
    } else {
      this.aaRoundIn = Math.max(0, this.aaRoundIn - dt);
    }
    heat.cool(dt, want);

    // Live AA lead-computing markers for every airborne enemy aircraft!
    this.leadPips.length = 0;
    if (seat) {
      const airCount = collectEnemyAircraft(this.ctx, this.airTracks);
      _muzzle.set(this.basePos.x, this.basePos.y + AA_PIVOT_Y, this.basePos.z);
      for (let i = 0; i < airCount && this.leadPips.length < MAX_LEAD_PIPS; i++) {
        const t = this.airTracks[i]!;
        solveLeadPoint(_muzzle, t.pos, t.vel, AA_SHELL_SPEED, _leadOut);
        const slot = this.leadPool[this.leadPips.length]!;
        slot[0] = _leadOut.x;
        slot[1] = _leadOut.y;
        slot[2] = _leadOut.z;
        this.leadPips.push(slot);
      }
      seat.status = airCount > 0 ? `AIR TRACK ${airCount}` : 'SCANNING';
    }

    if (seat || this.inspectHands) {
      this.rig.root.updateMatrixWorld(true);
      if (seat) _eye.copy(seat.view.position);
      else this.eyeFor(yaw, pitch, _eye);
      this.shared.arms.update({
        eye: _eye,
        yaw: seat ? seat.view.yaw : yaw,
        pitch: seat ? seat.view.pitch : pitch,
        leftSocket: this.rig.sockets.handL!,
        rightSocket: this.rig.sockets.handR!,
        leftPose: 'foregrip',
        rightPose: 'foregrip',
      });
    }

    return want;
  }

  private fireAaRound(target: THREE.Vector3 | null, seat: GunnerSeat | null): void {
    const { audio, camera, fx } = this.ctx;
    this.rig.root.updateMatrixWorld(true);
    const isLeft = this.aaBarrelIdx === 0;
    this.aaBarrelIdx = 1 - this.aaBarrelIdx;
    this.aaFired++;

    const sock = isLeft ? this.rig.sockets.muzzleL! : this.rig.sockets.muzzleR!;
    sock.getWorldPosition(_muzzle);
    sock.getWorldQuaternion(_q);
    _muzzleDir.set(0, 0, -1).applyQuaternion(_q).normalize();

    if (target) {
      _target.subVectors(target, _muzzle);
      if (_target.lengthSq() > 16) _vel.copy(_target).normalize();
      else _vel.copy(_muzzleDir);
    } else {
      _vel.copy(_muzzleDir);
    }

    this.shared.ordnance.spawnAa(_muzzle, _vel);

    // Recoil the firing barrel only!
    if (isLeft) this.aaRecoilL = 0.14;
    else this.aaRecoilR = 0.14;

    fx.muzzleFlash?.(_muzzle, _muzzleDir, 'hmg', { source: sock });
    // Visible tracer streak from the firing barrel out downrange.
    _target.copy(_muzzle).addScaledVector(_vel, 85);
    fx.tracer?.(_muzzle, _target, 'heavy');
    if (this.aaFired % 2 === 0) {
      _casing.set(-_muzzleDir.z * (isLeft ? -1.4 : 1.4), rand(1.1, 2.0), _muzzleDir.x * (isLeft ? -1.4 : 1.4));
      fx.shellCasing?.(this.rig.elevation.getWorldPosition(_leadOut), _casing, 'cannon');
    }

    audio.play('autocannon_blast', {
      position: seat ? undefined : _muzzle,
      pitch: isLeft ? 1.04 : 1.11,
      pitchJitter: 0.02,
      volume: 0.82,
    });
    if (seat) {
      camera.addTrauma(0.035);
    }
  }

  // ---- Grenade Launcher Mount update ------------------------------------------------------------

  private updateGl(
    dt: number,
    yaw: number,
    pitch: number,
    firing: boolean,
    target: THREE.Vector3 | null,
    seat: GunnerSeat | null,
  ): boolean {
    this.applyPose(yaw, pitch);

    // Recoil recovery along barrel axis (+Z in elevation space, zero camera roll/twist).
    this.glRecoil = damp(this.glRecoil, 0, 12, dt);
    this.glBeltJitter = damp(this.glBeltJitter, 0, 18, dt);
    if (this.rig.parts.recoil) {
      this.rig.parts.recoil.position.z = this.recoilRestZ + this.glRecoil;
    }

    // Manual reload request when belt is partially spent.
    if (seat && !this.glReloading && this.glAmmo < GL_BELT_SIZE && this.ctx.input.pressed('reload')) {
      this.startGlReload(seat);
    }

    // Advance 4.0 s can-swap reload animation (feed cover opens, old can drops, fresh can locks, cover closes).
    let leftCanBlend = 0;
    if (this.glReloading) {
      this.glReloadTime += dt;
      const p = clamp(this.glReloadTime / GL_RELOAD_SECONDS, 0, 1);
      const cover = this.rig.parts.feedCover;
      const can = this.rig.parts.ammoCan;
      const belt = this.rig.parts.belt;

      if (p < 0.18) {
        // Phase 1: open top feed cover + left hand reaches over to ammo can.
        const k = p / 0.18;
        if (cover) cover.rotation.x = k * 1.15;
        leftCanBlend = k;
        if (this.glReloadStage < 1) {
          this.glReloadStage = 1;
          this.ctx.audio.play('reload_bolt', { position: seat ? undefined : this.basePos, pitch: 0.82 });
        }
      } else if (p < 0.48) {
        // Phase 2: detach & lower empty ammo can out of feed bracket; belt clears.
        const k = (p - 0.18) / 0.30;
        if (cover) cover.rotation.x = 1.15;
        if (can) {
          can.position.set(this.ammoCanRest.x - k * 0.12, this.ammoCanRest.y - k * 0.38, this.ammoCanRest.z + k * 0.08);
          can.rotation.set(k * 0.35, 0, k * 0.45);
          can.visible = k < 0.92;
        }
        if (belt) belt.visible = false;
        leftCanBlend = 1;
        if (this.glReloadStage < 2) {
          this.glReloadStage = 2;
          this.ctx.audio.play('reload_mag_out', { position: seat ? undefined : this.basePos, pitch: 0.78 });
        }
      } else if (p < 0.78) {
        // Phase 3: bring fresh 48-round olive ammo can up and lock it into the bracket; belt snaps in.
        const k = (p - 0.48) / 0.30;
        const ease = 1 - (1 - k) * (1 - k);
        if (cover) cover.rotation.x = 1.15;
        if (can) {
          can.visible = true;
          can.position.set(
            this.ammoCanRest.x - (1 - ease) * 0.14,
            this.ammoCanRest.y - (1 - ease) * 0.40,
            this.ammoCanRest.z + (1 - ease) * 0.06,
          );
          can.rotation.set((1 - ease) * 0.28, 0, (1 - ease) * 0.35);
        }
        if (belt) belt.visible = k > 0.72;
        leftCanBlend = 1;
        if (this.glReloadStage < 3 && k > 0.65) {
          this.glReloadStage = 3;
          this.ctx.audio.play('reload_mag_in', { position: seat ? undefined : this.basePos, pitch: 0.80 });
        }
      } else {
        // Phase 4: slam top feed cover shut and return left hand to left spade grip!
        const k = (p - 0.78) / 0.22;
        if (cover) cover.rotation.x = (1 - k) * 1.15;
        if (can) {
          can.visible = true;
          can.position.copy(this.ammoCanRest);
          can.rotation.set(0, 0, 0);
        }
        if (belt) belt.visible = true;
        leftCanBlend = 1 - k;
        if (this.glReloadStage < 4 && k > 0.5) {
          this.glReloadStage = 4;
          this.ctx.audio.play('reload_bolt', { position: seat ? undefined : this.basePos, pitch: 0.86 });
        }
      }

      if (this.glReloadTime >= GL_RELOAD_SECONDS) {
        this.glReloading = false;
        this.glReloadTime = 0;
        this.glReloadStage = 0;
        this.glAmmo = GL_BELT_SIZE;
        if (cover) cover.rotation.x = 0;
        if (can) {
          can.visible = true;
          can.position.copy(this.ammoCanRest);
          can.rotation.set(0, 0, 0);
        }
        if (belt) belt.visible = true;
      }
    } else if (this.rig.parts.belt) {
      this.rig.parts.belt.visible = this.glAmmo > 0;
      this.rig.parts.belt.position.set(
        this.beltRest.x + this.glBeltJitter * 0.018,
        this.beltRest.y + Math.abs(this.glBeltJitter) * 0.012,
        this.beltRest.z,
      );
    }

    // Firing at 5.0 rounds/s while belt has rounds.
    const want = firing && !this.glReloading && this.glAmmo > 0;
    if (want) {
      this.glRoundIn -= dt;
      for (let i = 0; this.glRoundIn <= 0 && i < 2; i++) {
        this.glRoundIn += 1 / GL_RPS;
        this.fireGlRound(target, seat);
        this.glAmmo = Math.max(0, this.glAmmo - 1);
        if (this.glAmmo === 0) {
          this.startGlReload(seat);
          break;
        }
      }
      if (this.glRoundIn < 0) this.glRoundIn = 0;
    } else {
      this.glRoundIn = Math.max(0, this.glRoundIn - dt);
    }

    if (seat) {
      this.hudWeapon.ammo = this.glAmmo;
      this.hudWeapon.max = GL_BELT_SIZE;
      this.hudWeapon.reload = this.glReloading ? clamp(this.glReloadTime / GL_RELOAD_SECONDS, 0, 1) : -1;
      seat.status = this.glReloading ? 'SWAPPING CAN' : `BELT ${this.glAmmo}/${GL_BELT_SIZE}`;
    }

    if (seat || this.inspectHands) {
      this.rig.root.updateMatrixWorld(true);
      if (seat) _eye.copy(seat.view.position);
      else this.eyeFor(yaw, pitch, _eye);
      this.shared.arms.update({
        eye: _eye,
        yaw: seat ? seat.view.yaw : yaw,
        pitch: seat ? seat.view.pitch : pitch,
        leftSocket: this.rig.sockets.handL!,
        rightSocket: this.rig.sockets.handR!,
        leftAltSocket: this.rig.sockets.handLCan,
        leftAltBlend: leftCanBlend,
        leftPose: leftCanBlend > 0.25 ? 'cup' : 'foregrip',
        rightPose: 'foregrip',
      });
    }

    return want;
  }

  private startGlReload(_seat: GunnerSeat | null): void {
    this.glReloading = true;
    this.glReloadTime = 0;
    this.glReloadStage = 0;
    this.glRoundIn = 0;
  }

  private fireGlRound(target: THREE.Vector3 | null, seat: GunnerSeat | null): void {
    const { audio, camera, fx } = this.ctx;
    this.rig.root.updateMatrixWorld(true);
    const sock = this.rig.sockets.muzzle!;
    sock.getWorldPosition(_muzzle);
    sock.getWorldQuaternion(_q);
    _muzzleDir.set(0, 0, -1).applyQuaternion(_q).normalize();

    if (target) {
      _target.subVectors(target, _muzzle);
      if (_target.lengthSq() > 16) _vel.copy(_target).normalize();
      else _vel.copy(_muzzleDir);
    } else {
      _vel.copy(_muzzleDir);
    }

    this.shared.ordnance.spawnGl(_muzzle, _vel);
    this.glRecoil = 0.085;
    this.glBeltJitter = 1.0;

    fx.muzzleFlash?.(_muzzle, _muzzleDir, 'hmg', { source: sock });
    fx.smoke?.(_muzzle, 0xb8c2cc, 0.55, 0.5);
    _casing.set(-_muzzleDir.z * 0.8, rand(-0.6, 0.2), _muzzleDir.x * 0.8);
    fx.shellCasing?.(this.rig.elevation.getWorldPosition(_leadOut), _casing, 'cannon');

    audio.play('mgl_shot', {
      position: seat ? undefined : _muzzle,
      pitch: 1.04,
      pitchJitter: 0.04,
      volume: 0.88,
    });
    if (seat) {
      camera.addTrauma(0.045);
    }
  }

  dispose(): void {
    this.rig.root.removeFromParent();
    this.rig.dispose();
  }
}

export { UP };
