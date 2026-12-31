/**
 * The one owner of the camera. Runs after gameplay each frame and composes:
 *   FOV       = base + speed curve + punches, blended to the zoom override
 *   position  = player.eye + head bob + landing dip
 *   rotation  = look + spring kick + 50 ms shake + wall and slide roll
 *
 * Mouse look goes straight through: player.yaw and player.pitch are the frame's raw motion, and nothing here smooths
 * them. Every term added on top decays to exactly 0, so a level view is level. Normal running has no roll at all.
 *
 * Shake and kicks run on real time so a hit-stop freeze still jolts. Bob and speed FOV follow player time.
 */
import * as THREE from 'three';
import { sampleTrack, trackEnd, type Track } from '../core/track';
import type { CameraRig, Ctx, SeatView } from '../core/contracts';
import { clamp, damp, lerp, rand, smoothstep, TAU } from '../core/math';
import { adsZoomFov, focusArms } from '../weapons/adsZoom';
import { ANIM } from './moveAnim';
import { settle, springStep, type SpringState } from './moveMath';
import { FEEDBACK, VIEW } from './tuning';

const MAX_PUNCHES = 8;
/** A lift reaches its height in this share of its time, then eases back over the rest. */
const LIFT_IN = 0.25;
/** A lift's share of its height at `k` (0 to 1) of its time: 0, eased up to 1 at `LIFT_IN`, eased back to 0 at the end. */
export const liftShape = (k: number): number => (k < LIFT_IN ? smoothstep(0, LIFT_IN, k) : 1 - smoothstep(LIFT_IN, 1, k));
/** Fastest two thirds of the way through, at rest at both ends. */
const snap = (t: number): number => t * t * t * (4 - 3 * t);

/** Mirror the snap on the way in so the spin peaks in speed early and eases into the chamber.
 * Only the overshoot unwinds on the strike. */
export function spinYaw(yaw: number, elapsed: number, peakAt: number, duration: number): number {
  if (peakAt === duration) return yaw * smoothstep(0, duration, elapsed);
  if (elapsed <= peakAt) return yaw * (1 - snap(1 - clamp(elapsed / peakAt)));
  const t = clamp((elapsed - peakAt) / (duration - peakAt));
  return lerp(yaw, Math.sign(yaw) * TAU, snap(t));
}
/** Seconds a path cut short by another takes to let the view go. */
const PATH_LET_GO = 0.14;
const DEG = Math.PI / 180;
const UP = new THREE.Vector3();
const FORWARD = new THREE.Vector3();
const LISTENER = new THREE.Vector3();

interface Punch {
  degrees: number;
  left: number;
  duration: number;
}

export class CameraRigSystem implements CameraRig {
  fov = VIEW.baseFov;

  private baseFov = VIEW.baseFov;
  private speedFov = 0;
  /** Player preference. Does not affect aiming, damage, recoil or vehicle cameras. */
  movementMotion = 1;
  private movePunches = Array.from({ length: 4 }, () => ({ degrees: 0, left: 0, duration: 1 }));
  private zoomFov: number | null = null;
  private zoomBlend = 0;
  private lastZoomFov = VIEW.baseFov;
  /** Aim down sights, as the weapon blends it: see `setAim`. */
  private aimFov = 1;
  private aimLook = 1;
  private aimFocus = 1;
  private punches: Punch[] = Array.from({ length: MAX_PUNCHES }, () => ({ degrees: 0, left: 0, duration: 1 }));
  /** Height moves (`lift`), summed: each `degrees` holds its metres. */
  private lifts: Punch[] = Array.from({ length: MAX_PUNCHES }, () => ({ degrees: 0, left: 0, duration: 1 }));
  /** The summed height of the lifts this frame, metres. */
  private liftY = 0;
  /** Additive, view-only turns on the player clock. */
  private turns = Array.from({ length: 4 }, () => ({ pitch: 0, yaw: 0, left: 0, duration: 1, spin: false, peakAt: 1 }));
  /** A move's own path for the view (`path`), and what the one before it left, let go over `PATH_LET_GO`. */
  private track: Track | null = null;
  private trackT = 0;
  private trackSide: 1 | -1 = 1;
  private readonly trackV = new Float64Array(4);
  private readonly trackLeft = new Float64Array(4);
  private trackLeftT = 1;
  private turnP = 0;
  private turnY = 0;

  private trauma = 0;
  private shakeHold = 0;
  private shakeP = 0;
  private shakeR = 0;
  private shakeY = 0;

  private kickP: SpringState = { x: 0, v: 0 };
  private kickY: SpringState = { x: 0, v: 0 };
  private kickR: SpringState = { x: 0, v: 0 };
  private dip: SpringState = { x: 0, v: 0 };

  private bobAmount = 0;
  private roll = 0;
  private wallRoll = 0;
  private unsub: (() => void)[] = [];
  private seat: SeatView | null = null;

  constructor(private readonly ctx: Ctx) {}

  init(): void {
    const { events } = this.ctx;
    this.unsub.push(
      // Rolled out of, a landing has no thud in it: the roll takes it, and only the start of it is felt.
      events.on('player:landed', e => { if (!e.slam) this.onLanded(e.roll ? Math.min(e.impact, 9) * 0.5 : e.impact); }),
      events.on('player:roll', e => this.movePunch(VIEW.rollPunch * clamp(e.impact / 18, 0.6, 1.3), e.seconds)),
      events.on('player:slam', e => {
        const k = clamp(e.impact / FEEDBACK.slamFullAt, 0.3, 1);
        this.addTrauma((0.24 + 0.22 * k) * this.movementMotion);
        this.dip.v -= 1.5 + 2.5 * k;
        this.movePunch(VIEW.slamPunch + VIEW.slamPunchHard * k, 0.28);
        if (e.big) {
          // The thump of a body hitting the floor with its whole weight.
          this.addTrauma(0.68 * this.movementMotion);
          this.dip.v -= 2.5;
        }
      }),
      events.on('player:dropkill', e => {
        // An air assassination: the thump of landing on a man, harder for the slam that drives him into the floor.
        const slam = e.kind === 'slam';
        this.addTrauma((slam ? 0.6 : 0.42) * this.movementMotion);
        this.dip.v -= slam ? 3.2 : 2.2;
        this.movePunch(VIEW.slamPunch * (slam ? 1.6 : 1.1), 0.26);
      }),
      events.on('player:dashed', () => this.movePunch(VIEW.dashPunch, 0.22)),
      events.on('player:jumped', e => {
        // A little push up through the knees, so leaving the ground has weight too.
        this.dip.v += VIEW.jumpLift;
        if (e.wall || e.spring || e.bounce || e.double) this.movePunch(e.bounce ? 2.8 : e.double ? 1 : 1.8, 0.24);
      }),
      // With the body layer on, a climb is told by roll, the hand and the settle at the top. The old pitch kick moved the
      // crosshair off the shot for the whole climb, so it only comes back with `?moveanim=0`.
      events.on('player:mantle', e => { if (!ANIM.enabled) this.kick((0.03 + e.height * 0.012) * this.movementMotion, 0, 0); }),
      events.on('player:slide', e => { if (e.active) this.movePunch(VIEW.slidePunch, 0.3); }),
      events.on('player:damaged', e => this.addTrauma(clamp(e.amount / 60, 0.15, 0.7))),
    );
  }

  private movePunch(degrees: number, duration: number): void {
    let slot = this.movePunches[0]!;
    for (const p of this.movePunches) if (p.left < slot.left) slot = p;
    slot.degrees = degrees;
    slot.left = slot.duration = duration;
  }

  addTrauma(amount: number): void {
    const felt = amount * (this.seat?.shake ?? 1);
    // Max, not sum: repeated SMG shots stay small, and a small shake never cancels a big one.
    if (felt <= this.trauma) return;
    this.trauma = Math.min(1, felt);
    // A new peak snaps on the very next frame, which is the point of the original's two-frame shake.
    this.shakeHold = 0;
  }

  kick(pitch: number, yaw: number, roll = 0): void {
    this.kickP.x += pitch;
    this.kickY.x += yaw;
    this.kickR.x += roll;
  }

  fovPunch(degrees: number, seconds: number): void {
    let slot = this.punches[0]!;
    for (const p of this.punches) {
      if (p.left <= 0) {
        slot = p;
        break;
      }
      if (p.left < slot.left) slot = p;
    }
    slot.degrees = degrees;
    slot.left = seconds;
    slot.duration = seconds;
  }

  /** Immediately zeroes camera roll (slide, wall-run, kick roll, shake roll) for clean blink framing. */
  clearRoll(): void {
    this.roll = 0;
    this.wallRoll = 0;
    this.kickR.x = 0;
    this.kickR.v = 0;
    this.shakeR = 0;
  }

  lift(metres: number, seconds: number): void {
    let slot = this.lifts[0]!;
    for (const p of this.lifts) {
      if (p.left <= 0) {
        slot = p;
        break;
      }
      if (p.left < slot.left) slot = p;
    }
    slot.degrees = metres;
    slot.left = Math.max(1e-3, seconds);
    slot.duration = slot.left;
  }

  turn(pitch: number, yaw: number, seconds: number, yawMode?: 'spin', peakAt = seconds): void {
    let slot = this.turns[0]!;
    for (const p of this.turns) {
      if (p.left <= 0) {
        slot = p;
        break;
      }
      if (p.left < slot.left) slot = p;
    }
    slot.pitch = pitch;
    slot.yaw = yaw;
    slot.spin = yawMode === 'spin';
    slot.left = Math.max(1e-3, seconds);
    slot.duration = slot.left;
    slot.peakAt = slot.spin ? clamp(peakAt, 1e-3, slot.duration) : slot.duration;
  }

  path(track: Track, mirror: 1 | -1 = 1): void {
    this.trackLeft.set(this.trackV);
    // The short way back from part of a full turn.
    this.trackLeft[1] = Math.atan2(Math.sin(this.trackV[1]!), Math.cos(this.trackV[1]!));
    this.trackLeftT = 0;
    this.track = track;
    this.trackSide = mirror;
    this.trackT = 0;
  }

  private stepPath(dt: number): void {
    const v = this.trackV;
    if (this.track) {
      this.trackT += dt;
      if (this.trackT >= trackEnd(this.track)) this.track = null;
      else {
        sampleTrack(this.track, this.trackT, v);
        v[1]! *= this.trackSide;
        v[2]! *= this.trackSide;
      }
    }
    if (!this.track) v.fill(0);
    if (this.trackLeftT < PATH_LET_GO) {
      this.trackLeftT += dt;
      const k = 1 - smoothstep(0, PATH_LET_GO, this.trackLeftT);
      for (let i = 0; i < 4; i++) v[i]! += this.trackLeft[i]! * k;
    }
  }

  /** A spin finishes at the original bearing. Remove its offset on that frame. */
  private stepTurns(dt: number): void {
    let p = 0;
    let y = 0;
    for (const t of this.turns) {
      if (t.left <= 0) continue;
      t.left = Math.max(0, t.left - dt);
      if (t.left === 0) continue;
      const elapsed = t.duration - t.left;
      const k = liftShape(elapsed / t.peakAt);
      p += t.pitch * k;
      y += t.spin ? spinYaw(t.yaw, elapsed, t.peakAt, t.duration) : t.yaw * k;
    }
    this.turnP = p;
    this.turnY = y;
  }

  /** The lifts' summed height now (each there in its first quarter, eased back over the rest), and their clocks run. */
  private stepLifts(dt: number): number {
    let y = 0;
    for (const p of this.lifts) {
      if (p.left <= 0) continue;
      p.left = Math.max(0, p.left - dt);
      const k = 1 - p.left / p.duration;
      y += p.degrees * liftShape(k);
    }
    return y;
  }

  setZoom(fov: number | null): void {
    this.zoomFov = fov;
    if (fov !== null) this.lastZoomFov = fov;
  }

  setAim(fovScale: number, lookScale: number, focus = 1): void {
    this.aimFov = fovScale;
    this.aimLook = lookScale;
    this.aimFocus = focus;
  }

  setBaseFov(degrees: number): void {
    this.baseFov = degrees;
  }

  setSeat(view: SeatView | null): void {
    this.seat = view;
  }

  syncSeat(): void {
    if (!this.seat) return;
    this.placeOnSeat(this.seat);
    this.ctx.render.camera.updateMatrixWorld();
  }

  private placeOnSeat(seat: SeatView): void {
    const cam = this.ctx.render.camera;
    cam.rotation.order = 'YXZ';
    cam.position.copy(seat.position);
    cam.rotation.set(seat.pitch + this.kickP.x + this.shakeP, seat.yaw + this.kickY.x + this.shakeY, seat.roll + this.kickR.x + this.shakeR);
  }

  private onLanded(impact: number): void {
    const k = Math.min(impact, VIEW.dipMaxImpact);
    this.dip.v -= k * VIEW.dipPerImpact;
    this.kickP.x -= Math.min(Math.max(0, impact - 10) * VIEW.landNod, VIEW.landNodMax) * this.movementMotion;
    if (impact > VIEW.landShakeFrom) this.addTrauma(clamp((impact - VIEW.landShakeFrom) / 40, 0.1, 0.45) * this.movementMotion);
  }

  update(): void {
    const { render, time, player, audio } = this.ctx;
    const dt = time.playerDt;
    const real = time.realDt;
    if (time.paused) return;

    this.updateFov(dt, real);
    this.updateShake(real);
    springStep(this.kickP, VIEW.kickOmega, VIEW.kickZeta, real);
    springStep(this.kickY, VIEW.kickOmega, VIEW.kickZeta, real);
    springStep(this.kickR, VIEW.kickOmega, VIEW.kickZeta, real);
    springStep(this.dip, VIEW.dipOmega, VIEW.dipZeta, dt);
    this.stepPath(dt);
    this.liftY = this.stepLifts(dt) + this.trackV[3]!;
    this.stepTurns(dt);

    const yaw = player.yaw;
    const sinY = Math.sin(yaw);
    const cosY = Math.cos(yaw);
    const v = player.velocity;
    let rollTarget = 0;
    if (!player.alive) rollTarget = VIEW.deathRoll * DEG;
    else if (player.sliding) {
      // Sideways speed in the view's frame leans a slide.
      const lateral = v.x * cosY - v.z * sinY;
      rollTarget = -clamp(lateral / VIEW.slideRollRef, -1, 1) * VIEW.slideRoll * DEG;
    }
    this.roll = settle(damp(this.roll, rollTarget, VIEW.rollRate, dt), rollTarget);
    // Feet go to the wall and the head tips away from it, so the wall rolls under the player, as in Titanfall.
    // It starts on the way to the wall, so the run is felt coming.
    const soon = typeof player.wallSoon === 'number' ? player.wallSoon * VIEW.wallSoonRoll : 0;
    const wallTarget = (player.wallSide || soon) * VIEW.wallRoll * DEG;
    this.wallRoll = settle(damp(this.wallRoll, wallTarget, VIEW.wallRollRate, dt), wallTarget);

    const onFoot = player.grounded && !player.sliding;
    const speed = player.speed;
    const bobTarget = onFoot || player.wallRunning ? smoothstep(1, VIEW.bobInSpeed, speed) : 0;
    this.bobAmount = damp(this.bobAmount, bobTarget, VIEW.bobRate, dt);
    const phase = player.stridePhase * Math.PI;
    // Lowest on the foot plant, where stridePhase is whole, with the sharp bottom a footfall has.
    const motion = this.movementMotion;
    const bobY = -(Math.cos(phase) ** 4) * VIEW.bobHeight * this.bobAmount * motion;
    const bobX = Math.cos(phase) * VIEW.bobSide * this.bobAmount * motion;

    const cam = render.camera;
    cam.rotation.order = 'YXZ';
    const seat = this.seat;
    if (seat) {
      this.placeOnSeat(seat);
    } else {
      cam.position.copy(player.eye);
      cam.position.x += cosY * bobX;
      cam.position.z -= sinY * bobX;
      cam.position.y += bobY + this.dip.x * motion + this.liftY;
      // The body layer: roll and small offsets only. It has no pitch or yaw to give, so the crosshair stays on the shot.
      const pose = player.moveAnim;
      let bodyRoll = 0;
      let tumble = 0;
      let tumbleRoll = 0;
      // Sandboxes stand a proxy in for the player, and a proxy answers every read with another proxy.
      if (pose && typeof pose.camRoll === 'number') {
        cam.position.x += cosY * pose.camX * motion;
        cam.position.z -= sinY * pose.camX * motion;
        cam.position.y += pose.camY * motion;
        bodyRoll = pose.camRoll;
        // A landing roll. Right over is right over: it cannot be done by halves, so turned down low it is only the nod of it.
        if (typeof pose.tumble === 'number' && (pose.tumble !== 0 || pose.tumbleRoll !== 0)) {
          if (motion >= 0.5) {
            tumble = pose.tumble;
            tumbleRoll = pose.tumbleRoll ?? 0;
          } else tumble = -0.3 * motion * Math.sin(Math.min(Math.PI, Math.abs(pose.tumble) / 2));
        }
      }
      cam.rotation.set(
        player.pitch + this.kickP.x + this.turnP + this.trackV[0]! + this.shakeP + tumble,
        yaw + this.kickY.x + this.turnY + this.trackV[1]! + this.shakeY,
        this.roll * (player.alive ? motion : 1) + (this.wallRoll + bodyRoll) * motion + this.kickR.x + this.shakeR + this.trackV[2]! + tumbleRoll,
      );
    }
    if (Math.abs(this.fov - cam.fov) > 0.01) {
      cam.fov = this.fov;
      cam.updateProjectionMatrix();
    }
    cam.updateMatrixWorld();

    const view = render.viewCamera;
    view.rotation.order = 'YXZ';
    view.rotation.set(this.shakeP * VIEW.shakeView, this.shakeY * VIEW.shakeView, this.shakeR * VIEW.shakeView);
    view.position.set(this.shakeY * VIEW.shakeViewOffset * 8, this.shakeP * VIEW.shakeViewOffset * 8, 0);
    view.updateMatrixWorld();

    FORWARD.set(0, 0, -1).applyQuaternion(cam.quaternion);
    UP.set(0, 1, 0).applyQuaternion(cam.quaternion);
    LISTENER.copy(cam.position);
    audio.setListener(LISTENER, FORWARD, UP);
  }

  private updateFov(dt: number, real: number): void {
    const { player } = this.ctx;
    // Horizontal speed only: a fall is not speed the player earned, and opening the view would soften the landing.
    const target = VIEW.fovSpeedAdd * smoothstep(VIEW.fovSpeedFrom, VIEW.fovSpeedFull, player.speed);
    this.speedFov = damp(this.speedFov, target, target > this.speedFov ? VIEW.fovRiseRate : VIEW.fovFallRate, dt);

    let punch = 0;
    for (const p of this.punches) {
      if (p.left <= 0) continue;
      p.left -= real;
      if (p.left <= 0) continue;
      const k = p.left / p.duration;
      punch += p.degrees * k * k;
    }

    // Ease into the burst over its first quarter. A dash into a slide should feel
    // like a single acceleration even when the events arrive a frame apart.
    let burst = 0;
    for (const p of this.movePunches) {
      if (p.left <= 0) continue;
      p.left = Math.max(0, p.left - dt);
      burst += p.degrees * liftShape(1 - p.left / p.duration);
    }
    const free = this.baseFov + (this.speedFov + clamp(burst, -6, 4)) * this.movementMotion + punch;
    this.zoomBlend = damp(this.zoomBlend, this.zoomFov === null ? 0 : 1, VIEW.zoomRate, real);
    if (this.zoomFov === null && this.zoomBlend < 0.001) this.zoomBlend = 0;
    const aimed = lerp(free, this.lastZoomFov, this.zoomBlend) * this.aimFov;
    this.fov = adsZoomFov(aimed, this.aimFocus);

    // The same mouse motion should move the same distance on screen at any zoom. Only the scope changes it:
    // speed FOV must not change aim feel while running.
    const zoomed = lerp(this.baseFov, this.lastZoomFov, this.zoomBlend);
    // Aim down sights scales the mouse by the ADS sensitivity setting alone, not by its narrower view.
    player.lookScale = (Math.tan((zoomed * DEG) / 2) / Math.tan((this.baseFov * DEG) / 2)) * this.aimLook;
    // The held-breath zoom slows the mouse as a scope does: by how much narrower it made the view.
    const focused = this.fov === aimed ? 1 : Math.tan((aimed * DEG) / 2) / Math.tan((this.fov * DEG) / 2);
    player.lookScale /= focused;
    // It is the player's eye narrowing, not a lens on the gun: the hands and weapon grow exactly as much as the world.
    focusArms(this.ctx.render.viewCamera, focused);
  }

  private updateShake(real: number): void {
    this.trauma = Math.max(0, this.trauma - VIEW.traumaDecay * real);
    this.shakeHold -= real;
    if (this.shakeHold > 0) return;
    this.shakeHold = VIEW.shakeHold;
    const a = this.trauma * this.trauma;
    this.shakeP = rand(-1, 1) * a * VIEW.shakePitch;
    this.shakeR = rand(-1, 1) * a * VIEW.shakeRoll;
    this.shakeY = rand(-1, 1) * a * VIEW.shakeYaw;
  }

  reset(): void {
    this.seat = null;
    this.trauma = 0;
    this.shakeP = this.shakeR = this.shakeY = 0;
    this.kickP.x = this.kickP.v = this.kickY.x = this.kickY.v = this.kickR.x = this.kickR.v = 0;
    this.dip.x = this.dip.v = 0;
    for (const t of this.turns) t.left = 0;
    this.turnP = this.turnY = 0;
    this.track = null;
    this.trackV.fill(0);
    this.trackLeftT = PATH_LET_GO;
    this.speedFov = 0;
    this.roll = this.wallRoll = 0;
    this.zoomFov = null;
    this.zoomBlend = 0;
    this.aimFov = this.aimLook = this.aimFocus = 1;
    this.bobAmount = 0;
    for (const p of this.punches) p.left = 0;
    for (const p of this.movePunches) p.left = 0;
  }
}
