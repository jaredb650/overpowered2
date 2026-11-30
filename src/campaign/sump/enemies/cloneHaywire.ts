/**
 * Haywire Clone AI (`clone_haywire`) for Campaign Mission 8 — The Sump (`Form 7743-R`).
 *
 * Design contract (`docs/notes/sump-models.md` §3.5):
 * - Badly printed Contractor clone (1.85 m, proportions 1, 1.04, 1) with twin crimson goggles
 *   (left lens flickers) and batch stencil `7712-XXX`.
 * - Armed with an erratic burst SMG (`burstFire`: 3-round hip bursts with upward recoil climb)
 *   and switches to a desperate rebar melee rush (`rebarLunge`) when its magazine empties or
 *   when the player closes within melee-rush range.
 * - Supports `dormant` mode for Section 17 (`throat_descent`): motionless leaning pose
 *   (`dormantStand`, `gogglesLevel = 0.2`) until provoked by taking damage or by the player
 *   entering a very tight trigger radius.
 * - Emits throttled cracked Bureau voice-bark hooks using `SUMP_VOICES.cloneHaywire` (`sump_clone`).
 */
import { SUMP_NEW_ENEMIES, SUMP_SPEAKERS, SUMP_VOICES } from '../ids';
import { SUMP_RIG_LIMITS } from './sumpStyles';

export interface Vec3Like {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export type CloneState =
  | 'dormant'
  | 'waking'
  | 'glitch_freeze'
  | 'engage_smg'
  | 'burst_fire'
  | 'rebar_rush'
  | 'rebar_lunge'
  | 'dead';

export type CloneWeapon = 'smg' | 'rebar';

export type CloneAnimPose =
  | 'dormantStand'
  | 'wake'
  | 'glitchFreeze'
  | 'twitchSprint'
  | 'burstFire'
  | 'rebarLunge'
  | 'deathStumble';

export type CloneBarkCategory = 'wake' | 'spot' | 'burst' | 'rush' | 'pain' | 'death';

export interface CloneVoiceBarkEvent {
  readonly voiceId: typeof SUMP_VOICES.cloneHaywire;
  readonly speakerId: typeof SUMP_SPEAKERS.cloneHaywire;
  readonly enemyId: typeof SUMP_NEW_ENEMIES.cloneHaywire;
  readonly category: CloneBarkCategory;
  readonly batchTag: string;
  readonly lineKey: string;
  readonly position: Vec3Like;
  readonly time: number;
}

export interface CloneBurstShotEvent {
  readonly shotIndex: number;
  readonly shotsInBurst: number;
  readonly damage: number;
  /** Upward muzzle-climb pitch offset in radians as the burst walks upward. */
  readonly recoilPitchRad: number;
  /** Lateral erratic hip-fire spread in radians. */
  readonly spreadYawRad: number;
  readonly ammoRemaining: number;
  readonly position: Vec3Like;
  readonly targetPosition: Vec3Like;
}

export interface CloneRebarHitEvent {
  readonly damage: number;
  readonly reach: number;
  readonly knockback: number;
  readonly position: Vec3Like;
  readonly targetPosition: Vec3Like;
}

export interface CloneHaywireConfig {
  /** Starting mode; `true` for Section 17 (`throat_descent`) motionless clones. */
  readonly dormant?: boolean;
  /** Batch stencil digits `0..999` (formatted as `7712-XXX`). */
  readonly batchNumber?: number;
  /** Initial position in world metres. */
  readonly position?: Vec3Like;
  readonly maxHp?: number;
  /** Tight provocation distance in metres while `dormant` (default 2.8 m). */
  readonly dormantWakeRadius?: number;
  /** Duration of `wake` animation out of dormant pose (s, §3.5: 0.4 s). */
  readonly wakeDuration?: number;
  /** Duration of `glitchFreeze` when first sighting player (s, §3.5: 0.3–0.6 s). */
  readonly glitchFreezeDuration?: number;
  /** SMG magazine capacity before desperation rebar rush (default 12 = 4 three-round bursts). */
  readonly magSize?: number;
  /** Rounds fired per erratic SMG burst (default 3). */
  readonly burstShots?: number;
  /** Seconds between shots within a 3-round burst (default 0.14 s). */
  readonly burstShotGap?: number;
  /** Total burst animation duration (s, §3.5: 0.8 s). */
  readonly burstDuration?: number;
  /** Cooldown between SMG bursts (s, default 1.5 s). */
  readonly burstCooldown?: number;
  /** Damage per SMG round (default 4). */
  readonly smgDamage?: number;
  /** Maximum SMG engagement distance (m, default 26 m). */
  readonly smgRange?: number;
  /** Distance below which the clone abandons SMG bursts for a rebar rush (m, default 5.0 m). */
  readonly meleeRushRange?: number;
  /** Rebar melee lunge reach (m, default 2.3 m). */
  readonly rebarReach?: number;
  /** Rebar lunge animation length (s, §3.5: 1.0 s, hit at 0.6 s). */
  readonly rebarLungeDuration?: number;
  readonly rebarHitTime?: number;
  readonly rebarDamage?: number;
  readonly rebarCooldown?: number;
  /** Sprint speed when rushing with rebar (m/s, default 6.2). */
  readonly rushSpeed?: number;
  /** Base erratic combat strafe/advance speed (m/s, default 4.4). */
  readonly combatSpeed?: number;
  /** Minimum seconds between voice barks for this clone (default 5.0 s). */
  readonly barkCooldown?: number;
  /** Optional shared/squad bark throttle checker returning whether a bark is permitted now. */
  readonly canEmitSharedBark?: (timeSec: number) => boolean;
  /** Optional deterministic RNG `[0, 1)` for tests. */
  readonly rng?: () => number;
  readonly onVoiceBark?: (event: CloneVoiceBarkEvent) => void;
  readonly onFireBurstShot?: (event: CloneBurstShotEvent) => void;
  readonly onRebarHit?: (event: CloneRebarHitEvent) => void;
  readonly onStateChange?: (prev: CloneState, next: CloneState) => void;
}

export interface CloneStepInput {
  readonly playerPosition: Vec3Like;
  readonly hasLineOfSight?: boolean;
  readonly position?: Vec3Like;
}

export interface CloneStepOutput {
  readonly enemyId: typeof SUMP_NEW_ENEMIES.cloneHaywire;
  readonly state: CloneState;
  readonly pose: CloneAnimPose;
  readonly weapon: CloneWeapon;
  readonly ammo: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly alive: boolean;
  readonly dormant: boolean;
  /** Goggle emissive intensity (`0.2` dormant, `1.0` active, `0` dead). */
  readonly gogglesLevel: number;
  /** Left crimson lens flicker multiplier (`0..1`). */
  readonly leftLensFlicker: number;
  /** Constant right head roll in radians (`0.3` rad per §3.5). */
  readonly headRollRad: number;
  /** True during the brief 2-frame hold inside `twitchSprint` every 0.4 s. */
  readonly twitchHoldFrame: boolean;
  readonly desiredVelocity: { readonly x: number; readonly y: number; readonly z: number };
}

export const CLONE_HAYWIRE_DEFAULTS = {
  enemyId: SUMP_NEW_ENEMIES.cloneHaywire,
  voiceId: SUMP_VOICES.cloneHaywire,
  speakerId: SUMP_SPEAKERS.cloneHaywire,
  maxHp: 95,
  dormantWakeRadius: 2.8,
  wakeDuration: 0.4,
  glitchFreezeDuration: 0.45,
  magSize: 12,
  burstShots: 3,
  burstShotGap: 0.14,
  burstDuration: 0.8,
  burstCooldown: 1.5,
  smgDamage: 4,
  smgRange: 26,
  meleeRushRange: 5.0,
  rebarReach: 2.3,
  rebarLungeDuration: 1.0,
  rebarHitTime: 0.6,
  rebarDamage: 16,
  rebarCooldown: 1.15,
  rushSpeed: 6.2,
  combatSpeed: 4.4,
  barkCooldown: 5.0,
  twitchCycleSec: 0.4,
  twitchFreezeSec: 0.035,
  dormantGogglesLevel: 0.2,
  activeGogglesLevel: 1.0,
  headRollRad: SUMP_RIG_LIMITS.cloneHeadRollRight,
} as const;

const CLONE_BARK_LINES: Readonly<Record<CloneBarkCategory, readonly string[]>> = {
  wake: ['clone_wake_batch_online', 'clone_wake_form_mismatch'],
  spot: ['clone_spot_contractor_duplicate', 'clone_spot_return_to_vat'],
  burst: ['clone_burst_suppressing', 'clone_burst_recalibrate'],
  rush: ['clone_rush_mag_dry', 'clone_rush_manual_compliance'],
  pain: ['clone_pain_print_error', 'clone_pain_seam_tear'],
  death: ['clone_death_batch_void'],
};

function horizontalDist(a: Vec3Like, b: Vec3Like): number {
  return Math.hypot(b.x - a.x, b.z - a.z);
}

function dist3(a: Vec3Like, b: Vec3Like): number {
  return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
}

function formatBatchTag(num: number): string {
  const clamped = ((Math.floor(num) % 1000) + 1000) % 1000;
  return `7712-${String(clamped).padStart(3, '0')}`;
}

export class HaywireCloneAI {
  readonly enemyId = SUMP_NEW_ENEMIES.cloneHaywire;
  readonly voiceId = SUMP_VOICES.cloneHaywire;
  readonly speakerId = SUMP_SPEAKERS.cloneHaywire;
  readonly batchTag: string;

  private readonly maxHp: number;
  private readonly dormantWakeRadius: number;
  private readonly wakeDuration: number;
  private readonly glitchFreezeDuration: number;
  private readonly magSize: number;
  private readonly burstShots: number;
  private readonly burstShotGap: number;
  private readonly burstDuration: number;
  private readonly burstCooldown: number;
  private readonly smgDamage: number;
  private readonly smgRange: number;
  private readonly meleeRushRange: number;
  private readonly rebarReach: number;
  private readonly rebarLungeDuration: number;
  private readonly rebarHitTime: number;
  private readonly rebarDamage: number;
  private readonly rebarCooldown: number;
  private readonly rushSpeed: number;
  private readonly combatSpeed: number;
  private readonly barkCooldown: number;
  private readonly canEmitSharedBark?: (timeSec: number) => boolean;
  private readonly rng: () => number;
  private readonly onVoiceBark?: (event: CloneVoiceBarkEvent) => void;
  private readonly onFireBurstShot?: (event: CloneBurstShotEvent) => void;
  private readonly onRebarHit?: (event: CloneRebarHitEvent) => void;
  private readonly onStateChange?: (prev: CloneState, next: CloneState) => void;

  private _state: CloneState;
  private _weapon: CloneWeapon = 'smg';
  private _hp: number;
  private _ammo: number;
  private _position: { x: number; y: number; z: number };
  private _time = 0;
  private _stateTimer = 0;
  private _burstCooldownTimer = 0;
  private _rebarCooldownTimer = 0;
  private _shotsFiredThisBurst = 0;
  private _rebarHitDelivered = false;
  private _seenPlayer = false;
  private _lastBarkTime = -Infinity;
  private _barkCounter = 0;
  private _strafeSign = 1;

  constructor(config: CloneHaywireConfig = {}) {
    this.rng = config.rng ?? Math.random;
    this.batchTag = formatBatchTag(config.batchNumber ?? Math.floor(this.rng() * 1000));
    this.maxHp = config.maxHp ?? CLONE_HAYWIRE_DEFAULTS.maxHp;
    this._hp = this.maxHp;
    this.dormantWakeRadius = config.dormantWakeRadius ?? CLONE_HAYWIRE_DEFAULTS.dormantWakeRadius;
    this.wakeDuration = config.wakeDuration ?? CLONE_HAYWIRE_DEFAULTS.wakeDuration;
    this.glitchFreezeDuration = config.glitchFreezeDuration ?? CLONE_HAYWIRE_DEFAULTS.glitchFreezeDuration;
    this.magSize = config.magSize ?? CLONE_HAYWIRE_DEFAULTS.magSize;
    this._ammo = this.magSize;
    this.burstShots = config.burstShots ?? CLONE_HAYWIRE_DEFAULTS.burstShots;
    this.burstShotGap = config.burstShotGap ?? CLONE_HAYWIRE_DEFAULTS.burstShotGap;
    this.burstDuration = config.burstDuration ?? CLONE_HAYWIRE_DEFAULTS.burstDuration;
    this.burstCooldown = config.burstCooldown ?? CLONE_HAYWIRE_DEFAULTS.burstCooldown;
    this.smgDamage = config.smgDamage ?? CLONE_HAYWIRE_DEFAULTS.smgDamage;
    this.smgRange = config.smgRange ?? CLONE_HAYWIRE_DEFAULTS.smgRange;
    this.meleeRushRange = config.meleeRushRange ?? CLONE_HAYWIRE_DEFAULTS.meleeRushRange;
    this.rebarReach = config.rebarReach ?? CLONE_HAYWIRE_DEFAULTS.rebarReach;
    this.rebarLungeDuration = config.rebarLungeDuration ?? CLONE_HAYWIRE_DEFAULTS.rebarLungeDuration;
    this.rebarHitTime = config.rebarHitTime ?? CLONE_HAYWIRE_DEFAULTS.rebarHitTime;
    this.rebarDamage = config.rebarDamage ?? CLONE_HAYWIRE_DEFAULTS.rebarDamage;
    this.rebarCooldown = config.rebarCooldown ?? CLONE_HAYWIRE_DEFAULTS.rebarCooldown;
    this.rushSpeed = config.rushSpeed ?? CLONE_HAYWIRE_DEFAULTS.rushSpeed;
    this.combatSpeed = config.combatSpeed ?? CLONE_HAYWIRE_DEFAULTS.combatSpeed;
    this.barkCooldown = config.barkCooldown ?? CLONE_HAYWIRE_DEFAULTS.barkCooldown;
    this.canEmitSharedBark = config.canEmitSharedBark;
    this.onVoiceBark = config.onVoiceBark;
    this.onFireBurstShot = config.onFireBurstShot;
    this.onRebarHit = config.onRebarHit;
    this.onStateChange = config.onStateChange;

    const p = config.position ?? { x: 0, y: 0, z: 0 };
    this._position = { x: p.x, y: p.y, z: p.z };
    this._state = config.dormant ? 'dormant' : 'engage_smg';
    if (this._ammo <= 0) {
      this._weapon = 'rebar';
      if (!config.dormant) this._state = 'rebar_rush';
    }
  }

  get state(): CloneState {
    return this._state;
  }

  get weapon(): CloneWeapon {
    return this._weapon;
  }

  get hp(): number {
    return this._hp;
  }

  get ammo(): number {
    return this._ammo;
  }

  get alive(): boolean {
    return this._state !== 'dead';
  }

  get isDormant(): boolean {
    return this._state === 'dormant';
  }

  get position(): Vec3Like {
    return this._position;
  }

  /** Explicitly provokes a dormant clone (e.g. from taking damage or proximity trigger). */
  provoke(): boolean {
    if (this._state !== 'dormant') return false;
    this.transition('waking');
    this.tryBark('wake');
    return true;
  }

  /** Applies incoming damage; immediately provokes a dormant clone if it survives. */
  applyDamage(amount: number): { hp: number; killed: boolean; provoked: boolean } {
    if (this._state === 'dead' || amount <= 0) {
      return { hp: this._hp, killed: false, provoked: false };
    }
    const wasDormant = this._state === 'dormant';
    this._hp = Math.max(0, this._hp - amount);
    if (this._hp <= 0) {
      this.transition('dead');
      this.tryBark('death', true);
      return { hp: 0, killed: true, provoked: wasDormant };
    }
    const provoked = wasDormant ? this.provoke() : false;
    if (!provoked) this.tryBark('pain');
    return { hp: this._hp, killed: false, provoked };
  }

  /** Triggers a voice bark if per-clone (and optional shared) cooldown permits. */
  tryBark(category: CloneBarkCategory, bypassCooldown = false): boolean {
    if (this._state === 'dormant') return false;
    if (!bypassCooldown && this._time - this._lastBarkTime < this.barkCooldown) return false;
    if (!bypassCooldown && this.canEmitSharedBark && !this.canEmitSharedBark(this._time)) return false;

    const lines = CLONE_BARK_LINES[category];
    const lineKey = lines[this._barkCounter % lines.length]!;
    this._barkCounter++;
    this._lastBarkTime = this._time;

    this.onVoiceBark?.({
      voiceId: this.voiceId,
      speakerId: this.speakerId,
      enemyId: this.enemyId,
      category,
      batchTag: this.batchTag,
      lineKey,
      position: { ...this._position },
      time: this._time,
    });
    return true;
  }

  step(dt: number, input: CloneStepInput): CloneStepOutput {
    if (input.position) {
      this._position.x = input.position.x;
      this._position.y = input.position.y;
      this._position.z = input.position.z;
    }

    const safeDt = Math.max(0, dt);
    this._time += safeDt;
    this._stateTimer += safeDt;
    if (this._burstCooldownTimer > 0) this._burstCooldownTimer = Math.max(0, this._burstCooldownTimer - safeDt);
    if (this._rebarCooldownTimer > 0) this._rebarCooldownTimer = Math.max(0, this._rebarCooldownTimer - safeDt);

    const hasLos = input.hasLineOfSight ?? true;
    const dist = dist3(this._position, input.playerPosition);
    const flatDist = horizontalDist(this._position, input.playerPosition);
    let vx = 0;
    let vz = 0;

    if (this._state === 'dead') {
      return this.buildOutput(0, 0);
    }

    if (this._state === 'dormant') {
      // Section 17 (`throat_descent`): remain motionless until player enters tight trigger.
      if (dist <= this.dormantWakeRadius) {
        this.provoke();
      }
      return this.buildOutput(0, 0);
    }

    if (this._state === 'waking') {
      if (this._stateTimer >= this.wakeDuration) {
        this._seenPlayer = true;
        this.chooseCombatState(flatDist);
      }
      return this.buildOutput(0, 0);
    }

    if (this._state === 'glitch_freeze') {
      if (this._stateTimer >= this.glitchFreezeDuration) {
        this.chooseCombatState(flatDist);
      }
      return this.buildOutput(0, 0);
    }

    // Active non-dormant clone spotting the player for the first time plays `glitchFreeze`.
    if (!this._seenPlayer && hasLos) {
      this._seenPlayer = true;
      this.transition('glitch_freeze');
      this.tryBark('spot');
      return this.buildOutput(0, 0);
    }

    const dx = input.playerPosition.x - this._position.x;
    const dz = input.playerPosition.z - this._position.z;
    const dirX = flatDist > 1e-4 ? dx / flatDist : 0;
    const dirZ = flatDist > 1e-4 ? dz / flatDist : 1;

    switch (this._state) {
      case 'engage_smg': {
        if (this._ammo <= 0 || flatDist <= this.meleeRushRange) {
          this.enterRebarRush();
        } else if (hasLos && flatDist <= this.smgRange && this._burstCooldownTimer <= 0) {
          this.startBurst();
        } else {
          // Erratic advance with jagged lateral weave.
          if (Math.floor(this._time / 1.1) % 2 === 0) this._strafeSign = 1;
          else this._strafeSign = -1;
          const forwardFactor = flatDist > 11 ? 0.85 : 0.25;
          const strafeX = -dirZ * this._strafeSign * 0.55;
          const strafeZ = dirX * this._strafeSign * 0.55;
          vx = (dirX * forwardFactor + strafeX) * this.combatSpeed;
          vz = (dirZ * forwardFactor + strafeZ) * this.combatSpeed;
        }
        break;
      }

      case 'burst_fire': {
        // Fire up to `burstShots` rounds spaced by `burstShotGap`, walking recoil upward.
        const shotsDue = Math.min(
          this.burstShots,
          Math.floor(this._stateTimer / this.burstShotGap) + 1,
        );
        while (this._shotsFiredThisBurst < shotsDue && this._ammo > 0) {
          const shotIdx = this._shotsFiredThisBurst;
          this._shotsFiredThisBurst++;
          this._ammo--;
          const recoilPitchRad = 0.045 * shotIdx + 0.02 * this.rng();
          const spreadYawRad = (this.rng() - 0.5) * 0.14;
          this.onFireBurstShot?.({
            shotIndex: shotIdx,
            shotsInBurst: this.burstShots,
            damage: this.smgDamage,
            recoilPitchRad,
            spreadYawRad,
            ammoRemaining: this._ammo,
            position: { ...this._position },
            targetPosition: { ...input.playerPosition },
          });
        }

        if (this._stateTimer >= this.burstDuration || this._ammo <= 0) {
          this._burstCooldownTimer = this.burstCooldown;
          if (this._ammo <= 0 || flatDist <= this.meleeRushRange) {
            this.enterRebarRush();
          } else {
            this.transition('engage_smg');
          }
        }
        break;
      }

      case 'rebar_rush': {
        this._weapon = 'rebar';
        if (flatDist <= this.rebarReach && this._rebarCooldownTimer <= 0) {
          this.startRebarLunge();
        } else {
          // Desperate erratic sprint directly at player.
          const jitter = Math.sin(this._time * 9.5) * 0.22;
          vx = (dirX - dirZ * jitter) * this.rushSpeed;
          vz = (dirZ + dirX * jitter) * this.rushSpeed;
        }
        break;
      }

      case 'rebar_lunge': {
        this._weapon = 'rebar';
        // Lunges forward through the strike window and overbalances past hit mark.
        if (this._stateTimer < this.rebarHitTime) {
          vx = dirX * this.rushSpeed * 0.65;
          vz = dirZ * this.rushSpeed * 0.65;
        }
        if (!this._rebarHitDelivered && this._stateTimer >= this.rebarHitTime) {
          this._rebarHitDelivered = true;
          if (flatDist <= this.rebarReach + 0.45) {
            this.onRebarHit?.({
              damage: this.rebarDamage,
              reach: this.rebarReach,
              knockback: 6.5,
              position: { ...this._position },
              targetPosition: { ...input.playerPosition },
            });
          }
        }
        if (this._stateTimer >= this.rebarLungeDuration) {
          this._rebarCooldownTimer = this.rebarCooldown;
          if (this._ammo > 0 && flatDist > this.meleeRushRange + 1.5) {
            this._weapon = 'smg';
            this.transition('engage_smg');
          } else {
            this.transition('rebar_rush');
          }
        }
        break;
      }
    }

    // Apply twitchSprint frame-drop stutter while moving in active sprint states.
    const twitchHold = this.isTwitchHoldFrame() && (this._state === 'engage_smg' || this._state === 'rebar_rush');
    if (twitchHold) {
      vx = 0;
      vz = 0;
    } else if (!input.position) {
      // Advance internal position when caller is not injecting external physics coordinates.
      this._position.x += vx * safeDt;
      this._position.z += vz * safeDt;
    }

    return this.buildOutput(vx, vz, twitchHold);
  }

  private chooseCombatState(flatDist: number): void {
    if (this._ammo <= 0 || flatDist <= this.meleeRushRange) {
      this.enterRebarRush();
    } else {
      this._weapon = 'smg';
      this.transition('engage_smg');
    }
  }

  private startBurst(): void {
    this._weapon = 'smg';
    this._shotsFiredThisBurst = 0;
    this.transition('burst_fire');
    this.tryBark('burst');
  }

  private enterRebarRush(): void {
    this._weapon = 'rebar';
    const wasAlreadyRushing = this._state === 'rebar_rush' || this._state === 'rebar_lunge';
    this.transition('rebar_rush');
    if (!wasAlreadyRushing) this.tryBark('rush');
  }

  private startRebarLunge(): void {
    this._weapon = 'rebar';
    this._rebarHitDelivered = false;
    this.transition('rebar_lunge');
  }

  private transition(next: CloneState): void {
    if (this._state === next) return;
    const prev = this._state;
    this._state = next;
    this._stateTimer = 0;
    this.onStateChange?.(prev, next);
  }

  private isTwitchHoldFrame(): boolean {
    const cycle = this._time % CLONE_HAYWIRE_DEFAULTS.twitchCycleSec;
    return cycle < CLONE_HAYWIRE_DEFAULTS.twitchFreezeSec;
  }

  private currentPose(): CloneAnimPose {
    switch (this._state) {
      case 'dormant': return 'dormantStand';
      case 'waking': return 'wake';
      case 'glitch_freeze': return 'glitchFreeze';
      case 'burst_fire': return 'burstFire';
      case 'rebar_lunge': return 'rebarLunge';
      case 'dead': return 'deathStumble';
      default: return 'twitchSprint';
    }
  }

  private buildOutput(vx: number, vz: number, twitchHoldFrame = false): CloneStepOutput {
    const gogglesLevel =
      this._state === 'dead'
        ? 0
        : this._state === 'dormant'
          ? CLONE_HAYWIRE_DEFAULTS.dormantGogglesLevel
          : CLONE_HAYWIRE_DEFAULTS.activeGogglesLevel;

    // Left lens flickers erratically when active, dim/steady when dormant, off when dead.
    const leftLensFlicker =
      this._state === 'dead'
        ? 0
        : this._state === 'dormant'
          ? 0.2
          : Math.sin(this._time * 27.3) * Math.sin(this._time * 11.1) > -0.35
            ? 1.0
            : 0.15;

    return {
      enemyId: this.enemyId,
      state: this._state,
      pose: this.currentPose(),
      weapon: this._weapon,
      ammo: this._ammo,
      hp: this._hp,
      maxHp: this.maxHp,
      alive: this.alive,
      dormant: this.isDormant,
      gogglesLevel,
      leftLensFlicker,
      headRollRad: this._state === 'glitch_freeze' ? 0 : CLONE_HAYWIRE_DEFAULTS.headRollRad,
      twitchHoldFrame,
      desiredVelocity: { x: vx, y: 0, z: vz },
    };
  }
}
