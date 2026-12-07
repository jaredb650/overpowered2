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
import type { Ctx, DamageInfo, FlurrySliceOptions } from '../../core/contracts';
import type { EnemyInstance, WeaponId } from '../../core/gameplay';
import { clamp, lerp } from '../../core/math';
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

const PROMPT_COLOR = '#ff6a3a';
const MIN_CAPTURED_SPEED = 1.5;
const FALLBACK_KNEE_SPEED = 18;
const DRAW_SLASH_KILL_DAMAGE = 9999;
const MACHINES = new Set(ARCHETYPES.filter(a => a.stumps === 'machine').map(a => a.id));

/** Runtime-tunable Knee Flurry parameters (bound to the Lab cheat panel). */
export const KneeFlurryTuning = {
  speed: FLURRY_SPEED,
  maxCuts: KNEE_FLURRY_MAX_CUTS,
};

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
  onKneeContact(enemy: EnemyInstance, strikeDir: THREE.Vector3, thrownSpeed: number, ownsSword: boolean): boolean {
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
   * Returns `true` when triggered (caller should instantly equip `'sword'` and fire `startKneeFlurryDraw`).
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

    // Re-sample live ragdoll velocity right before slicing so pre-F speed is exact.
    if (c.gore.velocityOf?.(this._target.char, this.vSample) && this.vSample.lengthSq() >= MIN_CAPTURED_SPEED * MIN_CAPTURED_SPEED) {
      this.capturedVel.copy(this.vSample);
    }

    this.clearPrompt();
    this._returnWeapon = currentWeapon !== 'sword' ? currentWeapon : null;
    this._phase = 'active';
    this.drawCutDone = false;
    this._heldHandle = null;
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
    if (!c.gore.centerOf?.(e.char, this.targetPos)) {
      this.targetPos.copy(e.center);
    }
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
      this.promptElapsed = 0;
      return;
    }
    if (this._phase === 'active') {
      const totalCuts = this.cutsCount;
      this.releaseHeldTarget();
      this.fireReleasePuff(totalCuts);
      this._target = null;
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
    this.drawCutDone = false;
    this.drawEnergy = false;
    this.drawMachine = false;
    this.capturedVel.set(0, 0, 0);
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

    // Core ~1.5 m across at 1x scaling up to ~3 m at 2x: arterial tendril crown + radial mist + droplet spray.
    c.fx.bloodPuff?.(at, this.vPuffDir, 1.0, scale, 'headburst');
    c.fx.bloodMist?.(at, 1.2 * scale, 'headburst');
    c.fx.bloodSpray?.(at, this.vPuffDir, clamp(0.45 + 0.55 * (scale - 1), 0.45, 1), true);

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
    if (!this.ctx.gore.centerOf?.(e.char, this.promptPos)) {
      this.promptPos.copy(e.center);
    }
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
