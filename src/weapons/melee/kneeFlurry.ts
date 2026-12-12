/**
 * Katana "Knee Flurry" move (single player only).
 *
 * Extends the flying-knee slow-motion beat (`kneeBeat.ts`, 1.5 s real time at 0.01x world + player time):
 *  - On flying-knee contact with a man (alive or just killed by the knee), if SP and the player owns `'sword'`,
 *    shows the execution prompt (`Press [F] to execute`, real melee binding) over his torso for the first 0.8 s.
 *  - Pressing F inside that window switches instantly to `'sword'` (no holster/draw animation) and fires the
 *    katana's sheath draw slash (`katanaSheath.ts` / `katanaIaido.ts`) at `FLURRY_SPEED`x real time, aimed
 *    through his torso. It always hits, always kills, and holds him together along the cut plane.
 *  - For the rest of the knee-beat hold, ONLY the katana & hands run at `KneeFlurryTuning.speed`x real time while
 *    the world and player body/camera position stay at 0.01x and mouse look stays live. Each left-click swing
 *    adds another cut plane (up to `KNEE_FLURRY_MAX_CUTS`, respecting `SliceTuning.hardCap` / `maxHalves`).
 *  - When the knee beat ends and time snaps back to 1x, the held body releases along every cut at once with
 *    multi-cut spray on every line, preserving the full flying-knee velocity plus a 4..7 m/s outward push,
 *    3..8 rad/s random tumble, 1..2 m/s upward pop, and ~1 s blood trails on every piece; extra cuts (> 0) also
 *    pop a scaled crimson blood puff + wet burst audio.
 *  - 0.3 s (real time) after release, the player switches back normally to the weapon held before F.
 *  - Off in co-op (`ctx.coop || ctx.time.gate`) or without `'sword'`; aborts cleanly on death/cutscene/holster.
 */
import * as THREE from 'three';
import { ARCHETYPES } from '../../characters/archetypes';
import { HumanoidBone } from '../../characters/rig';
import { CG, type Ctx, type DamageInfo, type FlurrySliceOptions, type PhysicsSystem, type WorldSystem } from '../../core/contracts';
import type { EnemyInstance, WeaponId } from '../../core/gameplay';
import { clamp, lerp } from '../../core/math';
import { KICK_BURST } from '../../fx/recipes/kickBurst';
import { MOVE } from '../../player/tuning';
import type { Combat } from '../Combat';
import { IAI_SWEEP_X, IAI_SWEEP_Y } from './katanaDashSlash';
import { sweepDirection } from './sweep';

/** Default sword/hand playback speed multiplier during Knee Flurry (x real time). */
export const FLURRY_SPEED = 2.0;
/** Minimum lab slider value for `KneeFlurryTuning.speed`. */
export const FLURRY_SPEED_MIN = 0.5;
/** Maximum lab slider value for `KneeFlurryTuning.speed`. */
export const FLURRY_SPEED_MAX = 4.0;
/** Maximum stacked cut planes on the kneed body during Knee Flurry (normal katana keeps SliceTuning.maxStackedCuts = 4). */
export const KNEE_FLURRY_MAX_CUTS = 10;
/** Real-time window from flying-knee contact during which the execute prompt is shown and F triggers Knee Flurry. */
export const KNEE_FLURRY_PROMPT_S = 0.8;
/** Real-time delay after knee-beat release before returning to the pre-flurry weapon. */
export const KNEE_FLURRY_RETURN_DELAY_S = 0.3;
/** Outward push range (m/s) along cut normals added on top of the knee flight velocity at release. */
export const KNEE_FLURRY_PUSH_MIN = 4.0;
export const KNEE_FLURRY_PUSH_MAX = 7.0;
/** Random tumble angular speed range (rad/s) applied to each released piece. */
export const KNEE_FLURRY_TUMBLE_MIN = 3.0;
export const KNEE_FLURRY_TUMBLE_MAX = 8.0;
/** Extra upward pop velocity range (m/s) added to each released piece. */
export const KNEE_FLURRY_POP_MIN = 1.0;
export const KNEE_FLURRY_POP_MAX = 2.0;
/** World-time duration (s) each released piece trails blood through the air. */
export const KNEE_FLURRY_TRAIL_S = 1.0;
/** Release blood puff scale at 1 extra cut (~1.5 m across) and at the cut cap (~2x). */
export const KNEE_FLURRY_PUFF_SCALE_MIN = 1.0;
export const KNEE_FLURRY_PUFF_SCALE_MAX = 2.0;
/** Default horizontal blink distance (m) from the kneed man's chest on F press. */
export const KNEE_FLURRY_BLINK_DIST = 1.7;
/** Minimum lab slider value for `KneeFlurryTuning.blinkDistance` (m). */
export const KNEE_FLURRY_BLINK_DIST_MIN = 1.0;
/** Maximum lab slider value for `KneeFlurryTuning.blinkDistance` (m). */
export const KNEE_FLURRY_BLINK_DIST_MAX = 3.0;
/** Camera eye vertical offset (m) above the target's chest center (chest-to-neck height). */
export const KNEE_FLURRY_BLINK_HEIGHT_OFFSET = 0.12;
/** Real-time duration (s) of the blink streak/afterimage between the old and new spot. */
export const KNEE_FLURRY_BLINK_STREAK_S = 0.12;
/** Small FOV punch (degrees) and duration (s) applied on the Knee Flurry blink (no camera roll). */
export const KNEE_FLURRY_BLINK_FOV_PUNCH = 5.5;
export const KNEE_FLURRY_BLINK_FOV_S = 0.18;
/** Catalog sound ID for the slow-mo-exempt Knee Flurry blink teleport. */
export const KNEE_FLURRY_BLINK_SOUND = 'ninja_teleport' as const;
export {
  KNEE_FLURRY_DROP_STAIN_RATE,
  KNEE_FLURRY_STAIN_CAP,
  KNEE_FLURRY_STAIN_SPACING,
} from '../../fx/flurryStains';

const PROMPT_COLOR = '#ff6a3a';
const MIN_CAPTURED_SPEED = 1.5;
const FALLBACK_KNEE_SPEED = 18;
const DRAW_SLASH_KILL_DAMAGE = 9999;
const BLINK_MIN_DIST = 0.72;
const BLINK_FLOOR_CLEARANCE = 0.04;
const BLINK_WALL_MARGIN = 0.12;
const BLINK_ANGLE_STEPS = [0, 30, -30, 60, -60, 90, -90, 120, -120, 150, -150, 180] as const;
const BLINK_FALLBACK_RINGS = [0.8, 0.62, 0.48] as const;
const MACHINES = new Set(ARCHETYPES.filter(a => a.stumps === 'machine').map(a => a.id));

const _down = new THREE.Vector3(0, -1, 0);
const _chestQuat = new THREE.Quaternion();
const _chestUp = new THREE.Vector3();

/** Runtime-tunable Knee Flurry parameters (bound to the Lab cheat panel). */
export const KneeFlurryTuning = {
  speed: FLURRY_SPEED,
  maxCuts: KNEE_FLURRY_MAX_CUTS,
  blinkDistance: KNEE_FLURRY_BLINK_DIST,
};

export interface KneeFlurryBlinkSpot {
  readonly feet: THREE.Vector3;
  readonly eye: THREE.Vector3;
  readonly eyeHeight: number;
  readonly yaw: number;
  readonly pitch: number;
  readonly angleDeg: number;
  readonly dist: number;
}

export interface KneeFlurryBlinkRecord {
  readonly blinked: boolean;
  readonly from: THREE.Vector3;
  readonly to: THREE.Vector3;
  readonly chest: THREE.Vector3;
  readonly angleDeg: number;
  readonly dist: number;
}

/**
 * Finds a safe blink spot in front of `chest` on the approach side (opposite `flightVel` horizontal so the target
 * flies away from the camera on release), facing `chest` at chest-to-neck eye height (`chest.y + heightOffset`).
 *
 * Search order:
 *  1. Same distance `desiredDist`, rotating in 30° steps toward the player's approach side first.
 *  2. If all full-distance spots are blocked, the nearest free spot to the ideal spot (wall pullbacks & closer rings).
 *  3. If no free spot exists, returns `null` (caller plays the flurry in place).
 */
export function resolveKneeFlurryBlinkSpot(
  physics: Pick<PhysicsSystem, 'raycast' | 'overlapCapsule'> | undefined,
  world: Pick<WorldSystem, 'nav'> | undefined,
  chest: Readonly<THREE.Vector3>,
  flightVel: Readonly<THREE.Vector3>,
  playerPos: Readonly<THREE.Vector3>,
  desiredDist = KneeFlurryTuning.blinkDistance,
  heightOffset = KNEE_FLURRY_BLINK_HEIGHT_OFFSET,
): KneeFlurryBlinkSpot | null {
  const dist = clamp(desiredDist, KNEE_FLURRY_BLINK_DIST_MIN, KNEE_FLURRY_BLINK_DIST_MAX);
  // Ideal player direction from chest is opposite horizontal flight velocity so target launches away from camera.
  let bx = -flightVel.x;
  let bz = -flightVel.z;
  let bLen = Math.hypot(bx, bz);
  if (bLen < 0.25) {
    bx = playerPos.x - chest.x;
    bz = playerPos.z - chest.z;
    bLen = Math.hypot(bx, bz);
  }
  if (bLen < 1e-4) {
    bx = 0;
    bz = 1;
  } else {
    bx /= bLen;
    bz /= bLen;
  }

  // Rotate in 30° steps toward the lateral side the player approached from first.
  const rightX = -bz;
  const rightZ = bx;
  const lat = (playerPos.x - chest.x) * rightX + (playerPos.z - chest.z) * rightZ;
  const side = lat >= 0 ? 1 : -1;

  const targetEyeY = chest.y + heightOffset;
  const desiredFeetY = targetEyeY - MOVE.eyeStand;
  const capsuleHalfH = MOVE.standHeight * 0.5 - MOVE.radius;
  const hasOverlap = typeof physics?.overlapCapsule === 'function';
  const hasRay = typeof physics?.raycast === 'function';

  const probeOrigin = new THREE.Vector3();
  const rayDir = new THREE.Vector3();
  const candCenter = new THREE.Vector3();
  const idealFeet = new THREE.Vector3(chest.x + bx * dist, desiredFeetY, chest.z + bz * dist);

  const testSpot = (dx: number, dz: number, r: number, angleDeg: number): KneeFlurryBlinkSpot | null => {
    const cx = chest.x + dx * r;
    const cz = chest.z + dz * r;
    let floorY: number | null = null;
    if (hasRay) {
      probeOrigin.set(cx, chest.y + 0.5, cz);
      const hit = physics!.raycast(probeOrigin, _down, 4.0, CG.World);
      if (hit) floorY = hit.point.y;
    }
    if (floorY === null) {
      const gh = world?.nav?.groundHeight?.(cx, chest.y + 0.5, cz);
      if (gh !== undefined && Number.isFinite(gh) && gh <= chest.y + 0.5) floorY = gh;
    }

    const feetY = floorY !== null ? Math.max(desiredFeetY, floorY + BLINK_FLOOR_CLEARANCE) : desiredFeetY;
    const eyeHeight = clamp(targetEyeY - feetY, MOVE.eyeCrouch, MOVE.eyeStand);
    const eyeY = feetY + eyeHeight;

    // Line-of-sight check from chest to candidate eye so we never blink to the far side of a wall.
    if (hasRay) {
      rayDir.set(cx - chest.x, eyeY - chest.y, cz - chest.z);
      const losDist = rayDir.length();
      if (losDist > 0.1) {
        rayDir.multiplyScalar(1 / losDist);
        const losHit = physics!.raycast(chest as THREE.Vector3, rayDir, losDist, CG.World);
        if (losHit && losHit.distance < losDist - 0.08) return null;
      }
    }

    // Capsule clearance check: player body must never end up inside world geometry.
    if (hasOverlap) {
      candCenter.set(cx, feetY + MOVE.standHeight * 0.5, cz);
      if (physics!.overlapCapsule(candCenter, MOVE.radius, capsuleHalfH, CG.World)) return null;
    }

    // Aim straight from the blinked eye to the target's chest.
    const lookX = chest.x - cx;
    const lookY = chest.y - eyeY;
    const lookZ = chest.z - cz;
    const horiz = Math.hypot(lookX, lookZ);
    const yaw = Math.atan2(-lookX, -lookZ);
    const pitch = clamp(Math.atan2(lookY, Math.max(horiz, 1e-4)), -MOVE.pitchLimit, MOVE.pitchLimit);

    return {
      feet: new THREE.Vector3(cx, feetY, cz),
      eye: new THREE.Vector3(cx, eyeY, cz),
      eyeHeight,
      yaw,
      pitch,
      angleDeg,
      dist: r,
    };
  };

  // Tier 1: same distance around him in 30° steps, rotating toward the approach side first.
  for (let i = 0; i < BLINK_ANGLE_STEPS.length; i++) {
    const rawDeg = BLINK_ANGLE_STEPS[i]!;
    const deg = rawDeg === 0 || rawDeg === 180 ? rawDeg : rawDeg * side;
    const rad = (deg * Math.PI) / 180;
    const ca = Math.cos(rad);
    const sa = Math.sin(rad);
    const dx = bx * ca - bz * sa;
    const dz = bx * sa + bz * ca;
    const spot = testSpot(dx, dz, dist, deg);
    if (spot) return spot;
  }

  // Tier 2: every full-distance spot was blocked — take the nearest free spot to the ideal spot.
  let best: KneeFlurryBlinkSpot | null = null;
  let bestDistSq = Infinity;
  const consider = (spot: KneeFlurryBlinkSpot | null) => {
    if (!spot) return;
    const dSq = spot.feet.distanceToSquared(idealFeet);
    if (dSq < bestDistSq) {
      bestDistSq = dSq;
      best = spot;
    }
  };

  for (let i = 0; i < BLINK_ANGLE_STEPS.length; i++) {
    const rawDeg = BLINK_ANGLE_STEPS[i]!;
    const deg = rawDeg === 0 || rawDeg === 180 ? rawDeg : rawDeg * side;
    const rad = (deg * Math.PI) / 180;
    const ca = Math.cos(rad);
    const sa = Math.sin(rad);
    const dx = bx * ca - bz * sa;
    const dz = bx * sa + bz * ca;

    if (hasRay) {
      rayDir.set(dx, 0, dz);
      const wall = physics!.raycast(chest as THREE.Vector3, rayDir, dist, CG.World);
      if (wall) {
        const pull = wall.distance - MOVE.radius - BLINK_WALL_MARGIN;
        if (pull >= BLINK_MIN_DIST) consider(testSpot(dx, dz, pull, deg));
      }
    }
    for (let ri = 0; ri < BLINK_FALLBACK_RINGS.length; ri++) {
      const r = Math.max(BLINK_MIN_DIST, dist * BLINK_FALLBACK_RINGS[ri]!);
      consider(testSpot(dx, dz, r, deg));
    }
  }

  return best;
}

/**
 * Computes the release blood puff scale for `totalCuts` (1 = draw slash only -> `0`, no puff;
 * 2 = 1 extra cut -> `1.0x`; `maxCuts` = cap -> `2.0x`).
 */
export function kneeFlurryPuffScale(totalCuts: number, maxCuts = KneeFlurryTuning.maxCuts): number {
  const extraCuts = totalCuts - 1;
  if (extraCuts <= 0) return 0;
  const maxExtra = Math.max(1, maxCuts - 1);
  const t = maxExtra > 1 ? clamp((extraCuts - 1) / (maxExtra - 1), 0, 1) : 1;
  return lerp(KNEE_FLURRY_PUFF_SCALE_MIN, KNEE_FLURRY_PUFF_SCALE_MAX, t);
}

export type KneeFlurryPhase = 'idle' | 'prompt' | 'active' | 'returning';

export class KneeFlurry {
  private _phase: KneeFlurryPhase = 'idle';
  private promptElapsed = 0;
  private returnLeft = 0;
  private _target: EnemyInstance | null = null;
  private _heldHandle: unknown | null = null;
  private _returnWeapon: WeaponId | null = null;
  private _lastBlink: KneeFlurryBlinkRecord | null = null;
  private kneeImpactFxTag = 0;
  private drawCutDone = false;
  private drawEnergy = false;
  private drawMachine = false;

  private unprompt: (() => void) | null = null;
  private promptKey = '';
  private promptText = '';
  private readonly promptPos = new THREE.Vector3();
  private readonly targetPos = new THREE.Vector3();
  private readonly capturedVel = new THREE.Vector3();
  private readonly vTo = new THREE.Vector3();
  private readonly vNeg = new THREE.Vector3();
  private readonly vPush = new THREE.Vector3();
  private readonly vSample = new THREE.Vector3();
  private readonly vPuffDir = new THREE.Vector3();

  constructor(private readonly ctx: Ctx) {}

  get phase(): KneeFlurryPhase {
    return this._phase;
  }

  /** True while F has been pressed and the katana/hands run at `KneeFlurryTuning.speed`x real time. */
  get active(): boolean {
    return this._phase === 'active';
  }

  /** True while the execute prompt is open and waiting for F. */
  get prompting(): boolean {
    return this._phase === 'prompt';
  }

  /** Active held slice handle owned by this Knee Flurry, if the draw slash has landed. */
  get heldHandle(): unknown | null {
    return this._heldHandle;
  }

  /** Weapon to switch back to 0.3 s after release, if different from `'sword'`. */
  get returnWeapon(): WeaponId | null {
    return this._returnWeapon;
  }

  /** Target enemy struck by the flying knee. */
  get targetEnemy(): EnemyInstance | null {
    return this._target;
  }

  /** Number of cut planes currently stacked on the kneed body (0 before draw slash). */
  get cutsCount(): number {
    if (!this._heldHandle) return 0;
    return this.ctx.gore.heldSliceCuts?.(this._heldHandle) ?? 0;
  }

  /** Captured flying-knee flight velocity to carry onto every piece on release. */
  get capturedVelocity(): Readonly<THREE.Vector3> {
    return this.capturedVel;
  }

  /** Result of the most recent F-press blink (for diagnostics & tests). */
  get lastBlink(): KneeFlurryBlinkRecord | null {
    return this._lastBlink;
  }

  /**
   * Sword/hand step in seconds for this frame while Knee Flurry is active, or `undefined` when inactive.
   * Leaves `ctx.time.playerDt` untouched so player body/camera hang stays at 0.01x.
   */
  swordDt(): number | undefined {
    if (this._phase !== 'active') return undefined;
    if (this.ctx.time.paused) return 0;
    return this.ctx.time.realDt * KneeFlurryTuning.speed;
  }

  /**
   * Called on flying-knee contact with an enemy (right after `kneeBeat.onContact()` succeeds).
   * Shows the execution prompt immediately on this frame when single-player and `'sword'` is owned.
   */
  onKneeContact(
    enemy: EnemyInstance,
    strikeDir: THREE.Vector3,
    thrownSpeed: number,
    ownsSword: boolean,
    impactFxTag = 0,
  ): boolean {
    const c = this.ctx;
    if (this._phase !== 'idle') return false;
    if (c.coop || c.time.gate) return false;
    if (!ownsSword) return false;
    if (c.player.alive === false || c.player.parked === true) return false;
    if (enemy.isBoss) return false;

    this.clearPrompt();
    this._target = enemy;
    this._heldHandle = null;
    this._returnWeapon = null;
    this._lastBlink = null;
    this.kneeImpactFxTag = impactFxTag;
    this.drawCutDone = false;
    this.promptElapsed = 0;
    this.returnLeft = 0;

    // Sample the enemy's live flight velocity from gore; fall back to the knee throw direction/speed.
    this.capturedVel.set(0, 0, 0);
    const hasVel = c.gore.velocityOf?.(enemy.char, this.capturedVel) === true;
    if (!hasVel || this.capturedVel.lengthSq() < MIN_CAPTURED_SPEED * MIN_CAPTURED_SPEED) {
      const spd = thrownSpeed > MIN_CAPTURED_SPEED ? thrownSpeed : FALLBACK_KNEE_SPEED;
      this.capturedVel.copy(strikeDir);
      if (this.capturedVel.lengthSq() < 1e-6) this.capturedVel.copy(c.player.forward);
      this.capturedVel.normalize().multiplyScalar(spd);
    }

    this.updatePromptPos();
    this._phase = 'prompt';
    this.openPrompt();
    return true;
  }

  /**
   * Attempts to trigger Knee Flurry when F (`melee`) is pressed during the prompt window.
   * Despawns only the frozen knee-contact particle cloud so the slashes read clearly, blinks the player to a safe
   * spot in front of the target's chest on the approach side, facing him, and returns `true` (caller should restart
   * the 1.5 s slow-mo beat, equip `'sword'`, and fire `startKneeFlurryDraw`).
   */
  tryTrigger(currentWeapon: WeaponId, ownsSword: boolean): boolean {
    const c = this.ctx;
    if (this._phase !== 'prompt' || !this._target) return false;
    if (this.promptElapsed > KNEE_FLURRY_PROMPT_S) {
      this.expirePrompt();
      return false;
    }
    if (c.coop || c.time.gate || !ownsSword || c.player.alive === false || c.player.parked === true) {
      this.abort();
      return false;
    }

    // Re-sample live ragdoll velocity right before blinking/slicing so pre-F speed is exact.
    if (c.gore.velocityOf?.(this._target.char, this.vSample) && this.vSample.lengthSq() >= MIN_CAPTURED_SPEED * MIN_CAPTURED_SPEED) {
      this.capturedVel.copy(this.vSample);
    }

    // Clear only the frozen knee-contact blood/dust cloud on the same frame as the blink so slashes read cleanly;
    // the flying-knee shock ring stays alive on arrival and fades smoothly over 0.3 s real time, while floor
    // decals/stains and unrelated scene FX remain intact.
    if (this.kneeImpactFxTag > 0) {
      c.fx.despawnImpactCapture?.(this.kneeImpactFxTag);
      c.fx.fadeImpactRings?.(this.kneeImpactFxTag, KICK_BURST.slowRingBlinkFade);
      this.kneeImpactFxTag = 0;
    }

    this.clearPrompt();
    this._returnWeapon = currentWeapon !== 'sword' ? currentWeapon : null;
    this._phase = 'active';
    this.drawCutDone = false;
    this._heldHandle = null;

    this.performBlink(this._target);
    return true;
  }

  /**
   * Executes the guaranteed draw-slash hit through the kneed man's torso when the sheath draw reaches impact.
   * Works whether the flying knee left him alive or already killed him.
   */
  onDrawSlashImpact(
    combat: Combat,
    energy: boolean,
    planeNormalOut: THREE.Vector3,
    sweepDirOut: THREE.Vector3,
  ): boolean {
    if (this._phase !== 'active' || this.drawCutDone || !this._target) return false;
    this.drawCutDone = true;
    const c = this.ctx;
    const e = this._target;

    // Locate the torso of the kneed man (alive or dead ragdoll).
    this.sampleTargetChest(e, this.targetPos);
    const at = this.targetPos;
    const eye = c.player.eye;

    // Aim the slanted Iaido draw plane directly through his torso from the eye.
    this.vTo.subVectors(at, eye);
    if (this.vTo.lengthSq() < 1e-6) this.vTo.copy(c.player.forward);
    else this.vTo.normalize();
    sweepDirection(this.vTo, IAI_SWEEP_X, IAI_SWEEP_Y, sweepDirOut);
    planeNormalOut.crossVectors(this.vTo, sweepDirOut);
    if (planeNormalOut.lengthSq() < 1e-6) planeNormalOut.set(0, 1, 0);
    else planeNormalOut.normalize();

    this.vNeg.copy(this.vTo).negate();
    this.vPush.copy(sweepDirOut).multiplyScalar(0.65).addScaledVector(this.vTo, 0.35);
    if (this.vPush.lengthSq() < 1e-6) this.vPush.copy(this.vTo);
    else this.vPush.normalize();

    const flurryOpts: FlurrySliceOptions = {
      maxCuts: KneeFlurryTuning.maxCuts,
      carryVelocity: this.capturedVel.clone(),
      pushRange: [KNEE_FLURRY_PUSH_MIN, KNEE_FLURRY_PUSH_MAX],
      tumbleRange: [KNEE_FLURRY_TUMBLE_MIN, KNEE_FLURRY_TUMBLE_MAX],
      popRange: [KNEE_FLURRY_POP_MIN, KNEE_FLURRY_POP_MAX],
      trailSeconds: KNEE_FLURRY_TRAIL_S,
    };
    this.drawEnergy = energy;
    this.drawMachine = MACHINES.has(e.char.archetype);

    const wasAlive = e.alive;
    if (wasAlive) {
      const o = combat.strikeOptions('slash', 'sword');
      o.trick = 'kneeFlurry';
      o.force = 0;
      o.headshotMult = 1;
      o.severMult = 0;
      o.charge = { direct: 100, splash: 1, most: 100 };
      o.killStop = 0;
      o.quiet = true;
      o.vaporize = energy;
      o.slicePlaneNormal = planeNormalOut;
      o.flurrySlice = flurryOpts;
      const killDamage = Math.max(DRAW_SLASH_KILL_DAMAGE, e.health + e.armor + 1000);
      let res = combat.strike(e, at, this.vNeg, this.vPush, undefined, 'chest', killDamage, o);
      // If a frontal shield blocked the strike, cut from behind so the draw slash ALWAYS hits and kills him.
      if (e.alive && res.blocked) {
        const o2 = combat.strikeOptions('slash', 'sword');
        o2.trick = 'kneeFlurry';
        o2.force = 0;
        o2.headshotMult = 1;
        o2.severMult = 0;
        o2.charge = { direct: 100, splash: 1, most: 100 };
        o2.killStop = 0;
        o2.quiet = true;
        o2.vaporize = energy;
        o2.slicePlaneNormal = planeNormalOut;
        o2.flurrySlice = flurryOpts;
        res = combat.strike(e, at, this.vTo, this.vPush, undefined, 'chest', killDamage, o2);
      }
      // Guarantee held slice exists even if a custom test enemy did not route through Gore.slice.
      if (res.killed) {
        this._heldHandle = c.gore.lastHeldSlice?.() ?? null;
      }
    } else {
      // Already killed by the flying knee: slice the live ragdoll directly into a held slice.
      const info: DamageInfo = {
        amount: DRAW_SLASH_KILL_DAMAGE,
        type: 'slash',
        point: at.clone(),
        dir: sweepDirOut.clone(),
        force: 0,
        source: 'sword',
        vaporize: energy || undefined,
        slicePlaneNormal: planeNormalOut.clone(),
        flurrySlice: flurryOpts,
      };
      c.gore.slice(e.char, at, planeNormalOut, info);
      this._heldHandle = c.gore.lastHeldSlice?.() ?? null;
    }

    // Retire the single-body flying-knee tracer slot now that the body has been sliced into pieces.
    c.fx.kneeTrailStop?.(e.char);

    c.hud.hitMarker('kill');
    c.viewmodel.contact?.('kill');
    if (!energy) {
      c.viewmodel.spatter?.(at, 0.75, true);
      c.fx.bloodHit(at, this.vPush, 1.5);
    } else {
      c.fx.sparks(at, this.vPush, 10, 0x9fe0ff);
      c.fx.embers(at, 4, 0.25);
    }
    return true;
  }

  /** Called when the flying-knee slow-mo beat releases naturally and snaps time back to 1x. */
  onBeatRelease(): void {
    if (this._phase === 'idle') return;
    if (this._phase === 'prompt') {
      this.clearPrompt();
      this._phase = 'idle';
      this._target = null;
      this.kneeImpactFxTag = 0;
      this.promptElapsed = 0;
      return;
    }
    if (this._phase === 'active') {
      const totalCuts = this.cutsCount;
      this.releaseHeldTarget();
      this.fireReleasePuff(totalCuts);
      this._target = null;
      this.kneeImpactFxTag = 0;
      if (this._returnWeapon !== null) {
        this._phase = 'returning';
        this.returnLeft = KNEE_FLURRY_RETURN_DELAY_S;
      } else {
        this._phase = 'idle';
      }
    }
  }

  /**
   * Advances prompt window and post-release weapon return on real wall time (`ctx.time.realDt`).
   * Call every frame from `Weapons` even while holstered/dead so aborts stay clean.
   */
  update(realDt: number, switchBack?: (id: WeaponId) => void): void {
    if (this._phase === 'idle') return;
    const c = this.ctx;
    if (c.coop || c.time.gate || c.player.alive === false || c.player.parked === true) {
      this.abort(switchBack);
      return;
    }
    if (c.time.paused) return;

    if (this._phase === 'prompt') {
      this.promptElapsed += realDt;
      if (this.promptElapsed > KNEE_FLURRY_PROMPT_S) {
        this.expirePrompt();
      } else {
        this.updatePromptPos();
      }
      return;
    }

    if (this._phase === 'returning') {
      this.returnLeft -= realDt;
      if (this.returnLeft <= 0) {
        const back = this._returnWeapon;
        this._returnWeapon = null;
        this._phase = 'idle';
        this.returnLeft = 0;
        if (back) switchBack?.(back);
      }
    }
  }

  /** Aborts cleanly (death, cutscene, holster, co-op, state leave, or reset): releases held slice and restores weapon. */
  abort(switchBack?: (id: WeaponId) => void): void {
    this.clearPrompt();
    this.releaseHeldTarget();
    const shouldReturn = (this._phase === 'active' || this._phase === 'returning') ? this._returnWeapon : null;
    this._phase = 'idle';
    this.promptElapsed = 0;
    this.returnLeft = 0;
    this._target = null;
    this._returnWeapon = null;
    this.kneeImpactFxTag = 0;
    this.drawCutDone = false;
    this.drawEnergy = false;
    this.drawMachine = false;
    if (shouldReturn && this.ctx.player.alive !== false) {
      switchBack?.(shouldReturn);
    }
  }

  /** Full reset between runs/tests (does not trigger weapon switch). */
  reset(): void {
    this.clearPrompt();
    this.releaseHeldTarget();
    this._phase = 'idle';
    this.promptElapsed = 0;
    this.returnLeft = 0;
    this._target = null;
    this._returnWeapon = null;
    this._lastBlink = null;
    this.kneeImpactFxTag = 0;
    this.drawCutDone = false;
    this.drawEnergy = false;
    this.drawMachine = false;
    this.capturedVel.set(0, 0, 0);
  }

  /**
   * Samples the target's anatomical chest center (alive or ragdolled humanoid `chest` bone + 0.10 m along bone up),
   * falling back to `gore.centerOf` or `enemy.center` when no humanoid skeleton is present.
   */
  private sampleTargetChest(e: EnemyInstance, out: THREE.Vector3): THREE.Vector3 {
    const bones = e.char?.bones;
    const chestBone = bones && e.char.rig?.bones?.[HumanoidBone.chest]?.name === 'chest'
      ? bones[HumanoidBone.chest]
      : undefined;
    if (chestBone) {
      e.char.root?.updateMatrixWorld?.(true);
      chestBone.getWorldPosition(out);
      chestBone.getWorldQuaternion(_chestQuat);
      _chestUp.set(0, 0.1, 0).applyQuaternion(_chestQuat);
      out.add(_chestUp);
      return out;
    }
    if (!this.ctx.gore.centerOf?.(e.char, out)) {
      out.copy(e.center);
    }
    return out;
  }

  /**
   * Blinks the player to a safe spot in front of `e`'s chest on the approach side, facing him at chest-to-neck height,
   * firing the real-time blink streak, slow-mo-exempt whoosh, and small FOV punch with zero camera roll.
   * If no safe spot exists, leaves the player where they are and plays the flurry in place.
   */
  private performBlink(e: EnemyInstance): void {
    const c = this.ctx;
    const oldEye = c.player.eye.clone();
    this.sampleTargetChest(e, this.targetPos);
    const spot = resolveKneeFlurryBlinkSpot(
      c.physics,
      c.world,
      this.targetPos,
      this.capturedVel,
      c.player.position,
      KneeFlurryTuning.blinkDistance,
      KNEE_FLURRY_BLINK_HEIGHT_OFFSET,
    );
    if (!spot) {
      this._lastBlink = {
        blinked: false,
        from: oldEye,
        to: oldEye.clone(),
        chest: this.targetPos.clone(),
        angleDeg: 0,
        dist: 0,
      };
      return;
    }

    if (typeof c.player.blinkPose === 'function') {
      c.player.blinkPose(spot.feet, spot.yaw, spot.pitch, spot.eyeHeight);
    } else {
      c.player.teleport?.(spot.feet, spot.yaw);
      c.player.position.copy(spot.feet);
      c.player.yaw = spot.yaw;
      c.player.pitch = spot.pitch;
      c.player.eye.copy(spot.eye);
      const cp = Math.cos(spot.pitch);
      c.player.forward.set(-Math.sin(spot.yaw) * cp, Math.sin(spot.pitch), -Math.cos(spot.yaw) * cp);
    }

    c.camera.clearRoll?.();
    c.camera.fovPunch?.(KNEE_FLURRY_BLINK_FOV_PUNCH, KNEE_FLURRY_BLINK_FOV_S);
    c.fx.blinkStreak?.(oldEye, spot.eye, KNEE_FLURRY_BLINK_STREAK_S);
    c.audio.play(KNEE_FLURRY_BLINK_SOUND, { unaffectedByTime: true, pitch: 1, pitchJitter: 0 });

    this._lastBlink = {
      blinked: true,
      from: oldEye,
      to: spot.eye.clone(),
      chest: this.targetPos.clone(),
      angleDeg: spot.angleDeg,
      dist: spot.dist,
    };
  }

  /**
   * Fires one big crimson blood mist + droplet burst at the kneed man's centre at release when at least one
   * extra cut was stacked past the draw slash (`totalCuts > 1`), scaling from 1x (~1.5 m across) up to 2x at cap.
   */
  private fireReleasePuff(totalCuts: number): void {
    if (this.drawEnergy || this.drawMachine) return;
    const scale = kneeFlurryPuffScale(totalCuts, KneeFlurryTuning.maxCuts);
    if (scale <= 0) return;

    const c = this.ctx;
    const at = this.targetPos;
    this.vPuffDir.copy(this.capturedVel);
    if (this.vPuffDir.lengthSq() > 1e-6) this.vPuffDir.normalize();
    else this.vPuffDir.copy(c.player.forward);

    // Dense hanging crimson cloud (~1.5 m across at 1x scaling up to ~3 m at 2x) + 1-in-4 staining droplets.
    c.fx.flurryReleasePuff?.(at, this.vPuffDir, scale);

    // Wet gore burst sound at release (time has already snapped back to 1x).
    c.audio.play('torso_gib', {
      position: at,
      volume: clamp(0.75 + 0.35 * (scale - 1), 0.75, 1.1),
      pitchJitter: 0.06,
    });
    c.audio.play('blood_splash', {
      position: at,
      volume: 0.85,
      pitchJitter: 0.08,
      delay: 0.04,
    });
  }

  private expirePrompt(): void {
    this.clearPrompt();
    this._phase = 'idle';
    this._target = null;
    this.kneeImpactFxTag = 0;
    this.promptElapsed = 0;
  }

  private releaseHeldTarget(): void {
    if (this._heldHandle !== null) {
      this.ctx.gore.releaseHeldSlice?.(this._heldHandle);
      this._heldHandle = null;
    }
  }

  private updatePromptPos(): void {
    const e = this._target;
    if (!e) return;
    this.sampleTargetChest(e, this.promptPos);
    this.promptPos.y += 0.35;
  }

  private openPrompt(): void {
    const key = this.ctx.input.labelFor?.('melee') ?? 'F';
    if (key !== this.promptKey) {
      this.promptKey = key;
      this.promptText = `Press [${key}] to execute`;
    }
    this.unprompt = this.ctx.hud.follow?.(this.promptPos, this.promptText, PROMPT_COLOR) ?? null;
  }

  private clearPrompt(): void {
    this.unprompt?.();
    this.unprompt = null;
  }
}
