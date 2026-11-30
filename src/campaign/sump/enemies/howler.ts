/**
 * Static Howler AI (`howler`) for Campaign Mission 8 — The Sump (`Form 7743-R`).
 *
 * Design contract (`docs/notes/sump-models.md` §3.6):
 * - Starved humanoid with flared open ribs and a cracked Bureau PA horn bolted where the jaw was.
 * - Perches on catwalks / flanks and channels `shriekCone` (1.1 s telegraph + 1.8 s shriek):
 *   - Emits `onVisorFuzz(intensity, duration)` for player visor static.
 *   - Buffs nearby enemies' speed and aggression within `enrageRadius = 18 m`.
 * - **`speaker` weakspot (`SUMP_WEAKSPOTS.howlerSpeaker`):** the PA horn IS its head
 *   (socket `speaker` on `head` at `(0, -0.02, 0.16)`, radius `0.20 m`; shortcut `GoreRegion = 'head'`).
 *   Popping it interrupts the shriek immediately with a feedback shockwave stun to nearby
 *   enemies AND an instant headshot kill!
 */
import { HumanoidBone, type GoreRegion } from '../../../characters/rig';
import { SUMP_NEW_ENEMIES, SUMP_WEAKSPOTS } from '../ids';
import { SHRIEK_CHANNEL_DURATION, SHRIEK_TELEGRAPH_DURATION } from './sumpStyles';

export interface HowlerVec3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export type HowlerState =
  | 'perched'
  | 'telegraph'
  | 'shrieking'
  | 'interrupted'
  | 'silenced'
  | 'dead';

export type HowlerAnimPose =
  | 'idle'
  | 'shriekWindup'
  | 'shriekCone'
  | 'shriekCut'
  | 'silenced'
  | 'attackMelee'
  | 'deathStumble';

export interface NearbyEnemySample {
  readonly id: string;
  readonly position: HowlerVec3;
  readonly alive?: boolean;
}

export interface HowlerEnrageBuff {
  readonly enemyIds: readonly string[];
  readonly speedMul: number;
  readonly aggressionMul: number;
  readonly duration: number;
  readonly origin: HowlerVec3;
  readonly radius: number;
}

export interface HowlerFeedbackShockwave {
  readonly origin: HowlerVec3;
  readonly radius: number;
  readonly stunDuration: number;
  readonly stunnedEnemyIds: readonly string[];
  readonly interruptedShriek: boolean;
  readonly weakspot: typeof SUMP_WEAKSPOTS.howlerSpeaker;
}

export interface HowlerHitInput {
  readonly damage: number;
  /** Weakspot key from `SUMP_WEAKSPOTS` (e.g. `SUMP_WEAKSPOTS.howlerSpeaker`). */
  readonly weakspot?: string;
  /** Gore region shortcut (`'head'` hits the PA horn weakspot from any side). */
  readonly region?: GoreRegion;
  /** Optional world-space hit point tested against the 0.20 m `speaker` socket sphere. */
  readonly hitPoint?: HowlerVec3;
  /** Optional world-space `speaker` socket center override; defaults to `position + head offset`. */
  readonly speakerWorldPos?: HowlerVec3;
  /** Nearby enemies at hit time, used to compute stunned targets if the PA horn bursts. */
  readonly nearbyEnemies?: readonly NearbyEnemySample[];
}

export interface HowlerHitResult {
  readonly hitSpeaker: boolean;
  readonly speakerPopped: boolean;
  readonly interruptedShriek: boolean;
  readonly instantHeadshotKill: boolean;
  readonly feedbackShockwave: HowlerFeedbackShockwave | null;
  readonly hp: number;
  readonly alive: boolean;
}

export interface StaticHowlerConfig {
  readonly position?: HowlerVec3;
  /** Elevated catwalk/flank perch anchor position; defaults to initial `position`. */
  readonly perchPosition?: HowlerVec3;
  readonly maxHp?: number;
  /** HP pool for the PA horn (`speaker`) weakspot before it bursts (default 35). */
  readonly speakerHp?: number;
  /** Enrage aura radius in metres (default 18 m). */
  readonly enrageRadius?: number;
  /** Speed multiplier granted to nearby enemies while shrieking (default 1.35x). */
  readonly enrageSpeedMul?: number;
  /** Aggression / attack-cadence multiplier granted to nearby enemies (default 1.5x). */
  readonly enrageAggressionMul?: number;
  /** How long the enrage buff lingers after a shriek wave (s, default 2.2 s). */
  readonly enrageDuration?: number;
  /** Telegraph windup duration before shriek starts (s, default 1.1 s). */
  readonly telegraphDuration?: number;
  /** Active shriek channel duration (s, default 1.8 s). */
  readonly shriekDuration?: number;
  /** Interval between shriek wave emissions during channel (s, default 0.5 s). */
  readonly waveInterval?: number;
  /** Cooldown between completed shrieks (s, default 4.2 s). */
  readonly shriekCooldown?: number;
  /** Max shriek range in metres (default 28 m). */
  readonly shriekRange?: number;
  /** Half-angle of the shriek cone in radians (default ~38 deg). */
  readonly shriekConeHalfAngleRad?: number;
  /** Feedback shockwave stun radius when the speaker weakspot pops (m, default 10 m). */
  readonly feedbackStunRadius?: number;
  /** Feedback shockwave stun duration on nearby enemies (s, default 2.4 s). */
  readonly feedbackStunDuration?: number;
  /** Callback for player visor static fuzz when hit by shriek cone. */
  readonly onVisorFuzz?: (intensity: number, duration: number) => void;
  /** Callback invoked when nearby enemies receive speed & aggression enrage buff. */
  readonly onEnrageEnemies?: (buff: HowlerEnrageBuff) => void;
  /** Callback invoked when popping `speaker` strips active enrage / stuns nearby enemies. */
  readonly onFeedbackShockwave?: (event: HowlerFeedbackShockwave) => void;
  readonly onStateChange?: (prev: HowlerState, next: HowlerState) => void;
}

export interface HowlerStepInput {
  readonly playerPosition: HowlerVec3;
  readonly hasLineOfSight?: boolean;
  readonly nearbyEnemies?: readonly NearbyEnemySample[];
  readonly position?: HowlerVec3;
}

export interface HowlerStepOutput {
  readonly enemyId: typeof SUMP_NEW_ENEMIES.howler;
  readonly weakspotKey: typeof SUMP_WEAKSPOTS.howlerSpeaker;
  readonly state: HowlerState;
  readonly pose: HowlerAnimPose;
  /** Elapsed time inside `shriekCone` (`0..2.9 s`) when telegraphing or shrieking, else `0`. */
  readonly shriekAnimTime: number;
  readonly hp: number;
  readonly maxHp: number;
  readonly speakerHp: number;
  readonly speakerIntact: boolean;
  readonly alive: boolean;
  readonly coilLevel: number;
  readonly ribFlare: number;
  /** Current yaw facing in radians (`atan2(dx, dz)`). */
  readonly facingYaw: number;
  /** Enemy IDs currently buffed by this Howler's active shriek aura. */
  readonly enragedEnemyIds: readonly string[];
  readonly desiredVelocity: HowlerVec3;
}

export const HOWLER_SPEAKER_SOCKET = {
  key: SUMP_WEAKSPOTS.howlerSpeaker,
  bone: HumanoidBone.head,
  offset: [0, -0.02, 0.16] as const,
  /** Approximate standing head height on the 1.94 m Howler rig (§2 table: head 1.70 m). */
  standingHeadY: 1.7,
  radius: 0.2,
  shortcutRegion: 'head' as GoreRegion,
} as const;

export const STATIC_HOWLER_DEFAULTS = {
  enemyId: SUMP_NEW_ENEMIES.howler,
  weakspotKey: SUMP_WEAKSPOTS.howlerSpeaker,
  maxHp: 110,
  speakerHp: 35,
  enrageRadius: 18,
  enrageSpeedMul: 1.35,
  enrageAggressionMul: 1.5,
  enrageDuration: 2.2,
  telegraphDuration: SHRIEK_TELEGRAPH_DURATION, // 1.1 s
  shriekDuration: SHRIEK_CHANNEL_DURATION, // 1.8 s
  waveInterval: 0.5,
  shriekCooldown: 4.2,
  shriekRange: 28,
  shriekConeHalfAngleRad: 0.66, // ~38 degrees half-angle
  closeOmniRadius: 6.0,
  shriekCutDuration: 0.5,
  silencedDuration: 0.9,
  feedbackStunRadius: 10.0,
  feedbackStunDuration: 2.4,
  visorFuzzDuration: 0.75,
  flankSpeed: 3.4,
} as const;

function dist3(a: HowlerVec3, b: HowlerVec3): number {
  return Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export class StaticHowlerAI {
  readonly enemyId = SUMP_NEW_ENEMIES.howler;
  readonly weakspotKey = SUMP_WEAKSPOTS.howlerSpeaker;
  readonly enrageRadius: number;

  private readonly maxHp: number;
  private readonly enrageSpeedMul: number;
  private readonly enrageAggressionMul: number;
  private readonly enrageDuration: number;
  private readonly telegraphDuration: number;
  private readonly shriekDuration: number;
  private readonly waveInterval: number;
  private readonly shriekCooldown: number;
  private readonly shriekRange: number;
  private readonly shriekConeHalfAngleRad: number;
  private readonly feedbackStunRadius: number;
  private readonly feedbackStunDuration: number;
  private readonly onVisorFuzz?: (intensity: number, duration: number) => void;
  private readonly onEnrageEnemies?: (buff: HowlerEnrageBuff) => void;
  private readonly onFeedbackShockwave?: (event: HowlerFeedbackShockwave) => void;
  private readonly onStateChange?: (prev: HowlerState, next: HowlerState) => void;

  private _state: HowlerState = 'perched';
  private _hp: number;
  private _speakerHp: number;
  private _speakerIntact = true;
  private _killReason: 'none' | 'body' | 'speaker_headshot' = 'none';
  private _position: { x: number; y: number; z: number };
  private _perchPosition: { x: number; y: number; z: number };
  private _facingYaw = 0;
  private _stateTimer = 0;
  private _cooldownTimer = 0;
  private _waveTimer = 0;
  private _enragedEnemyIds: string[] = [];
  private _lastNearbyEnemies: readonly NearbyEnemySample[] = [];

  constructor(config: StaticHowlerConfig = {}) {
    this.maxHp = config.maxHp ?? STATIC_HOWLER_DEFAULTS.maxHp;
    this._hp = this.maxHp;
    this._speakerHp = config.speakerHp ?? STATIC_HOWLER_DEFAULTS.speakerHp;
    this.enrageRadius = config.enrageRadius ?? STATIC_HOWLER_DEFAULTS.enrageRadius;
    this.enrageSpeedMul = config.enrageSpeedMul ?? STATIC_HOWLER_DEFAULTS.enrageSpeedMul;
    this.enrageAggressionMul = config.enrageAggressionMul ?? STATIC_HOWLER_DEFAULTS.enrageAggressionMul;
    this.enrageDuration = config.enrageDuration ?? STATIC_HOWLER_DEFAULTS.enrageDuration;
    this.telegraphDuration = config.telegraphDuration ?? STATIC_HOWLER_DEFAULTS.telegraphDuration;
    this.shriekDuration = config.shriekDuration ?? STATIC_HOWLER_DEFAULTS.shriekDuration;
    this.waveInterval = config.waveInterval ?? STATIC_HOWLER_DEFAULTS.waveInterval;
    this.shriekCooldown = config.shriekCooldown ?? STATIC_HOWLER_DEFAULTS.shriekCooldown;
    this.shriekRange = config.shriekRange ?? STATIC_HOWLER_DEFAULTS.shriekRange;
    this.shriekConeHalfAngleRad = config.shriekConeHalfAngleRad ?? STATIC_HOWLER_DEFAULTS.shriekConeHalfAngleRad;
    this.feedbackStunRadius = config.feedbackStunRadius ?? STATIC_HOWLER_DEFAULTS.feedbackStunRadius;
    this.feedbackStunDuration = config.feedbackStunDuration ?? STATIC_HOWLER_DEFAULTS.feedbackStunDuration;
    this.onVisorFuzz = config.onVisorFuzz;
    this.onEnrageEnemies = config.onEnrageEnemies;
    this.onFeedbackShockwave = config.onFeedbackShockwave;
    this.onStateChange = config.onStateChange;

    const p = config.position ?? { x: 0, y: 0, z: 0 };
    this._position = { x: p.x, y: p.y, z: p.z };
    const perch = config.perchPosition ?? p;
    this._perchPosition = { x: perch.x, y: perch.y, z: perch.z };
  }

  get state(): HowlerState {
    return this._state;
  }

  get hp(): number {
    return this._hp;
  }

  get speakerHp(): number {
    return this._speakerHp;
  }

  get speakerIntact(): boolean {
    return this._speakerIntact;
  }

  get alive(): boolean {
    return this._hp > 0 && this._state !== 'silenced' && this._state !== 'dead';
  }

  get killReason(): 'none' | 'body' | 'speaker_headshot' {
    return this._killReason;
  }

  get isShrieking(): boolean {
    return this._state === 'shrieking';
  }

  get enragedEnemyIds(): readonly string[] {
    return this._enragedEnemyIds;
  }

  get position(): HowlerVec3 {
    return this._position;
  }

  /** Returns the estimated world-space center of the `speaker` weakspot sphere. */
  getSpeakerWorldPosition(): HowlerVec3 {
    const sinY = Math.sin(this._facingYaw);
    const cosY = Math.cos(this._facingYaw);
    const [, oy, oz] = HOWLER_SPEAKER_SOCKET.offset;
    return {
      x: this._position.x + sinY * oz,
      y: this._position.y + HOWLER_SPEAKER_SOCKET.standingHeadY + oy,
      z: this._position.z + cosY * oz,
    };
  }

  /** Non-lethal stagger (e.g. explosive knockback) interrupts telegraph/shriek cleanly. */
  interruptShriek(): boolean {
    if (this._state !== 'telegraph' && this._state !== 'shrieking') return false;
    this._enragedEnemyIds = [];
    this._cooldownTimer = this.shriekCooldown * 0.65;
    this.transition('interrupted');
    return true;
  }

  /**
   * Resolves an incoming hit. Hits to `SUMP_WEAKSPOTS.howlerSpeaker` (`'speaker'`),
   * `GoreRegion = 'head'`, or within the 0.20 m `speaker` sphere damage the PA horn pool;
   * popping it immediately interrupts any active shriek, fires a feedback shockwave stun,
   * and triggers an instant headshot kill.
   */
  applyHit(hit: HowlerHitInput): HowlerHitResult {
    if (!this.alive || hit.damage <= 0) {
      return {
        hitSpeaker: false,
        speakerPopped: false,
        interruptedShriek: false,
        instantHeadshotKill: false,
        feedbackShockwave: null,
        hp: this._hp,
        alive: this.alive,
      };
    }

    const nearby = hit.nearbyEnemies ?? this._lastNearbyEnemies;
    const isSpeakerHit = this.isSpeakerWeakspotHit(hit);
    const wasChanneling = this._state === 'shrieking' || this._state === 'telegraph';

    if (isSpeakerHit && this._speakerIntact) {
      this._speakerHp = Math.max(0, this._speakerHp - hit.damage);
      if (this._speakerHp <= 0) {
        // PA horn bursts: interrupt shriek immediately, emit feedback shockwave stun, instant headshot kill!
        this._speakerIntact = false;
        this._hp = 0;
        this._killReason = 'speaker_headshot';
        this._enragedEnemyIds = [];

        const stunnedIds: string[] = [];
        for (let i = 0; i < nearby.length; i++) {
          const e = nearby[i]!;
          if (e.alive === false) continue;
          if (dist3(this._position, e.position) <= this.feedbackStunRadius) {
            stunnedIds.push(e.id);
          }
        }

        const shockwave: HowlerFeedbackShockwave = {
          origin: { ...this._position },
          radius: this.feedbackStunRadius,
          stunDuration: this.feedbackStunDuration,
          stunnedEnemyIds: stunnedIds,
          interruptedShriek: wasChanneling,
          weakspot: SUMP_WEAKSPOTS.howlerSpeaker,
        };

        this.transition('silenced');
        this.onFeedbackShockwave?.(shockwave);

        return {
          hitSpeaker: true,
          speakerPopped: true,
          interruptedShriek: wasChanneling,
          instantHeadshotKill: true,
          feedbackShockwave: shockwave,
          hp: 0,
          alive: false,
        };
      }
      // Speaker hit but did not pop yet: still applies 2x headshot body damage.
      this._hp = Math.max(0, this._hp - hit.damage * 2);
      if (this._hp <= 0) {
        this._killReason = 'body';
        this._enragedEnemyIds = [];
        this.transition('dead');
      }
      return {
        hitSpeaker: true,
        speakerPopped: false,
        interruptedShriek: false,
        instantHeadshotKill: false,
        feedbackShockwave: null,
        hp: this._hp,
        alive: this.alive,
      };
    }

    // Standard body hit.
    this._hp = Math.max(0, this._hp - hit.damage);
    if (this._hp <= 0) {
      this._killReason = 'body';
      this._enragedEnemyIds = [];
      this.transition('dead');
    }
    return {
      hitSpeaker: false,
      speakerPopped: false,
      interruptedShriek: false,
      instantHeadshotKill: false,
      feedbackShockwave: null,
      hp: this._hp,
      alive: this.alive,
    };
  }

  step(dt: number, input: HowlerStepInput): HowlerStepOutput {
    if (input.position) {
      this._position.x = input.position.x;
      this._position.y = input.position.y;
      this._position.z = input.position.z;
    }

    const safeDt = Math.max(0, dt);
    const nearby = input.nearbyEnemies ?? [];
    this._lastNearbyEnemies = nearby;
    this._stateTimer += safeDt;
    if (this._cooldownTimer > 0) this._cooldownTimer = Math.max(0, this._cooldownTimer - safeDt);

    if (this._state === 'dead') {
      return this.buildOutput(0, 0, 0);
    }

    if (this._state === 'silenced') {
      if (this._stateTimer >= STATIC_HOWLER_DEFAULTS.silencedDuration) {
        this.transition('dead');
      }
      return this.buildOutput(0, 0, 0);
    }

    const dx = input.playerPosition.x - this._position.x;
    const dz = input.playerPosition.z - this._position.z;
    const flatDist = Math.hypot(dx, dz);
    const totalDist = dist3(this._position, input.playerPosition);
    if (flatDist > 1e-4 && this._state !== 'shrieking') {
      // Locks cone direction once shriek launches; tracks during perch & telegraph.
      this._facingYaw = Math.atan2(dx, dz);
    }

    const hasLos = input.hasLineOfSight ?? true;
    let vx = 0;
    let vz = 0;

    switch (this._state) {
      case 'perched': {
        this._enragedEnemyIds = [];
        // Drift back toward assigned catwalk/flank perch if displaced.
        const pdx = this._perchPosition.x - this._position.x;
        const pdz = this._perchPosition.z - this._position.z;
        const pDist = Math.hypot(pdx, pdz);
        if (pDist > 0.35) {
          vx = (pdx / pDist) * STATIC_HOWLER_DEFAULTS.flankSpeed;
          vz = (pdz / pDist) * STATIC_HOWLER_DEFAULTS.flankSpeed;
          if (!input.position) {
            this._position.x += vx * safeDt;
            this._position.z += vz * safeDt;
          }
        }
        // Start telegraph when player is within shriek range and cooldown is ready.
        if (hasLos && totalDist <= this.shriekRange && this._cooldownTimer <= 0) {
          this.transition('telegraph');
        }
        break;
      }

      case 'telegraph': {
        if (this._stateTimer >= this.telegraphDuration) {
          this.transition('shrieking');
          this._waveTimer = 0;
          // Emit immediate opening shriek wave at channel start (`mark: wave`).
          this.emitShriekWave(input.playerPosition, nearby);
        }
        break;
      }

      case 'shrieking': {
        this._waveTimer += safeDt;
        while (this._waveTimer >= this.waveInterval) {
          this._waveTimer -= this.waveInterval;
          this.emitShriekWave(input.playerPosition, nearby);
        }
        if (this._stateTimer >= this.shriekDuration) {
          this._cooldownTimer = this.shriekCooldown;
          this._enragedEnemyIds = [];
          this.transition('perched');
        }
        break;
      }

      case 'interrupted': {
        if (this._stateTimer >= STATIC_HOWLER_DEFAULTS.shriekCutDuration) {
          this.transition('perched');
        }
        break;
      }
    }

    return this.buildOutput(vx, 0, vz);
  }

  private emitShriekWave(playerPos: HowlerVec3, nearbyEnemies: readonly NearbyEnemySample[]): void {
    // 1) Player visor static fuzz if player lies in shriek cone or close proximity.
    const dx = playerPos.x - this._position.x;
    const dy = playerPos.y - this._position.y;
    const dz = playerPos.z - this._position.z;
    const totalDist = Math.hypot(dx, dy, dz);
    if (totalDist <= this.shriekRange) {
      const flatDist = Math.hypot(dx, dz);
      let inCone = totalDist <= STATIC_HOWLER_DEFAULTS.closeOmniRadius;
      let alignment = 1;
      if (!inCone && flatDist > 1e-4) {
        const fwdX = Math.sin(this._facingYaw);
        const fwdZ = Math.cos(this._facingYaw);
        const dot = clamp((dx * fwdX + dz * fwdZ) / flatDist, -1, 1);
        const angle = Math.acos(dot);
        inCone = angle <= this.shriekConeHalfAngleRad;
        alignment = inCone ? 1 - (angle / this.shriekConeHalfAngleRad) * 0.35 : 0;
      }
      if (inCone) {
        const distFactor = clamp(1 - (totalDist / this.shriekRange) * 0.65, 0.35, 1);
        const intensity = clamp(distFactor * alignment, 0.3, 1);
        this.onVisorFuzz?.(intensity, STATIC_HOWLER_DEFAULTS.visorFuzzDuration);
      }
    }

    // 2) Enrage all living nearby enemies within `enrageRadius` (18 m).
    const enraged: string[] = [];
    for (let i = 0; i < nearbyEnemies.length; i++) {
      const e = nearbyEnemies[i]!;
      if (e.alive === false) continue;
      if (dist3(this._position, e.position) <= this.enrageRadius) {
        enraged.push(e.id);
      }
    }
    this._enragedEnemyIds = enraged;
    if (enraged.length > 0) {
      this.onEnrageEnemies?.({
        enemyIds: enraged,
        speedMul: this.enrageSpeedMul,
        aggressionMul: this.enrageAggressionMul,
        duration: this.enrageDuration,
        origin: { ...this._position },
        radius: this.enrageRadius,
      });
    }
  }

  private isSpeakerWeakspotHit(hit: HowlerHitInput): boolean {
    if (hit.weakspot === SUMP_WEAKSPOTS.howlerSpeaker) return true;
    if (hit.region === HOWLER_SPEAKER_SOCKET.shortcutRegion) return true;
    if (hit.hitPoint) {
      const center = hit.speakerWorldPos ?? this.getSpeakerWorldPosition();
      return dist3(hit.hitPoint, center) <= HOWLER_SPEAKER_SOCKET.radius;
    }
    return false;
  }

  private transition(next: HowlerState): void {
    if (this._state === next) return;
    const prev = this._state;
    this._state = next;
    this._stateTimer = 0;
    this.onStateChange?.(prev, next);
  }

  private buildOutput(vx: number, vy: number, vz: number): HowlerStepOutput {
    let pose: HowlerAnimPose = 'idle';
    let shriekAnimTime = 0;
    let coilLevel = 0.1;
    let ribFlare = 0;

    switch (this._state) {
      case 'telegraph':
        pose = 'shriekWindup';
        shriekAnimTime = Math.min(this._stateTimer, this.telegraphDuration);
        coilLevel = clamp(this._stateTimer / this.telegraphDuration, 0.1, 1);
        ribFlare = 0.3 * coilLevel;
        break;
      case 'shrieking':
        pose = 'shriekCone';
        shriekAnimTime = this.telegraphDuration + Math.min(this._stateTimer, this.shriekDuration);
        coilLevel = 1;
        ribFlare = 1;
        break;
      case 'interrupted':
        pose = 'shriekCut';
        coilLevel = 0.15;
        break;
      case 'silenced':
        pose = 'silenced';
        coilLevel = 0;
        break;
      case 'dead':
        pose = 'deathStumble';
        coilLevel = 0;
        break;
      default:
        pose = 'idle';
        coilLevel = this._speakerIntact ? 0.15 : 0;
        break;
    }

    return {
      enemyId: this.enemyId,
      weakspotKey: this.weakspotKey,
      state: this._state,
      pose,
      shriekAnimTime,
      hp: this._hp,
      maxHp: this.maxHp,
      speakerHp: this._speakerHp,
      speakerIntact: this._speakerIntact,
      alive: this.alive,
      coilLevel,
      ribFlare,
      facingYaw: this._facingYaw,
      enragedEnemyIds: [...this._enragedEnemyIds],
      desiredVelocity: { x: vx, y: vy, z: vz },
    };
  }
}
