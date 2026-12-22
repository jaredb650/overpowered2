/**
 * Final Boss Controller: The Remainder (`SUMP_NEW_BOSSES.remainder`) for
 * Campaign Mission 8 — The Sump (`Form 7743-R`), Section 18 (`remainder_boss`).
 *
 * Pure TypeScript + Three.js 3-phase colossal boss state machine matching
 * `docs/notes/sump-models.md` §5.2, `src/world/map/sumpKettle/plan.ts`, and
 * `docs/campaign/sump-script.md` Section 18:
 *
 *   Phase 1 — Receiving (`receiving`):
 *     3 open feed Intakes (`intake_1..3`, weakspot `maw`), corpse suction &
 *     eating (`intake_swallow`), 12 tallow scab armor plates (`plates: 0..12`),
 *     Kiln burn/gib feeding denial, and Bomber tank choke counterplay
 *     (`intake_choke` -> 2.6 s swell + blow stripping plates & dealing 65% HP).
 *     Destroying all 3 Intakes emits `SUMP_SIGNALS.remainderIntakesDown`.
 *
 *   Phase 2 — Arrears (`arrears`):
 *     Two 18 m, 12-segment Corpse-Rope Arms (`L`, `R`, weakspot `armSegment`),
 *     attack cycle (`arm_sweep_low`, `arm_slam` with 0.7 s vulnerability window,
 *     `arm_rake`, `arm_grab_corpse` -> `arm_fling`), per-segment damage tracking
 *     severing at the highest-damaged segment (`arm_sever`), and golden Seraphim
 *     visor glitch pulses (`level: 1 | 2`, `SUMP_CALLS.visorInterferencePulse`).
 *     Finishing Phase 2 emits `SUMP_SIGNALS.remainderArmsDown`.
 *
 *   Phase 3 — Open the Lid (`open_lid`):
 *     Surviving arm (or regenerated brace tendril) braces the 30 m Bore Lid shut
 *     (`arm_brace_lid` -> `arm_brace_hold`) while crown flaps open (`core_expose`)
 *     revealing the Seraphim-gold Core (`weakspot: core`). Destroying both Lid
 *     Brake Housings (`lid_brake_1`, `lid_brake_2`, weakspot `brake`) plays
 *     `brake_destroyed` -> `lid_half` -> `lid_open` (4.0 s) + `lid_lost`, emits
 *     `SUMP_SIGNALS.lidOpened`, and unlocks LEDGER's 3 Bore airstrikes.
 *     3 airstrikes (or heavy Core fire + strikes after Lid open) step Core
 *     `caged` -> `cracked_1` -> `cracked_2` -> `burst`, play `death_slough`
 *     (6.0 s, leaving the dark steel column standing for `seraphim_hack`), and
 *     emit `SUMP_SIGNALS.remainderDead`.
 */
import * as THREE from 'three';
import {
  SUMP_ANCHORS,
  SUMP_CALLS,
  SUMP_NEW_BOSSES,
  SUMP_SIGNALS,
  SUMP_WEAKSPOTS,
  type SumpCallName,
  type SumpSignalName,
} from '../../ids';
import {
  HANG,
  LID,
  POTS,
  REMAINDER,
  SUMP_KETTLE_ANCHORS,
  TERRACE,
  onBearing,
} from '../../../../world/map/sumpKettle/plan';

// ---- Canonical Move Vocabulary & Timings (docs/notes/sump-models.md §5.2) ----------------------------------------

export type RemainderMove =
  | 'idle_breathe'
  | 'wake'
  | 'intake_gape'
  | 'intake_draw'
  | 'intake_swallow'
  | 'intake_choke'
  | 'intake_break'
  | 'plate_grow'
  | 'plate_shed'
  | 'roar_chorus'
  | 'arm_emerge'
  | 'arm_idle'
  | 'arm_sweep_low'
  | 'arm_slam'
  | 'arm_rake'
  | 'arm_grab_corpse'
  | 'arm_feed'
  | 'arm_fling'
  | 'arm_flinch'
  | 'arm_sever'
  | 'arm_die'
  | 'arm_brace_lid'
  | 'arm_brace_hold'
  | 'core_expose'
  | 'core_flinch'
  | 'airstrike_hit'
  | 'lid_lost'
  | 'death_slough';

export type LidMove =
  | 'lid_closed'
  | 'lid_shudder'
  | 'brake_strain'
  | 'brake_destroyed'
  | 'lid_half'
  | 'lid_open';

export interface MoveTimingSpec {
  readonly duration: number; // 0 = looping move
  readonly loop: boolean;
  readonly marks: Readonly<Record<string, number>>;
}

/** Shared timing table matching `docs/notes/sump-models.md` §5.2 (`REMAINDER_TIMING`). */
export const REMAINDER_TIMING: Readonly<Record<RemainderMove, MoveTimingSpec>> = {
  idle_breathe: { duration: 0, loop: true, marks: {} },
  wake: { duration: 4.0, loop: false, marks: { first_gape: 3.0 } },
  intake_gape: { duration: 1.0, loop: false, marks: { open: 0.8 } },
  intake_draw: { duration: 0, loop: true, marks: {} },
  intake_swallow: { duration: 1.2, loop: false, marks: { eaten: 0.5, shut: 1.2 } },
  intake_choke: { duration: 2.6, loop: false, marks: { blow: 2.0 } },
  intake_break: { duration: 1.5, loop: false, marks: { broken: 1.0 } },
  plate_grow: { duration: 1.2, loop: false, marks: { set: 1.0 } },
  plate_shed: { duration: 0.6, loop: false, marks: {} },
  roar_chorus: { duration: 2.5, loop: false, marks: {} },
  arm_emerge: { duration: 3.0, loop: false, marks: { free: 2.4 } },
  arm_idle: { duration: 0, loop: true, marks: {} },
  arm_sweep_low: { duration: 2.4, loop: false, marks: { sweep_start: 1.0, sweep_end: 1.9 } },
  arm_slam: { duration: 2.0, loop: false, marks: { impact: 1.3 } },
  arm_rake: { duration: 1.8, loop: false, marks: { hit: 0.9 } },
  arm_grab_corpse: { duration: 1.6, loop: false, marks: { grab: 1.0 } },
  arm_feed: { duration: 1.4, loop: false, marks: { drop: 0.9 } },
  arm_fling: { duration: 1.2, loop: false, marks: { release: 0.6 } },
  arm_flinch: { duration: 0.5, loop: false, marks: {} },
  arm_sever: { duration: 1.2, loop: false, marks: { cut: 0.2 } },
  arm_die: { duration: 2.5, loop: false, marks: { slack: 1.5 } },
  arm_brace_lid: { duration: 3.0, loop: false, marks: { braced: 2.5 } },
  arm_brace_hold: { duration: 0, loop: true, marks: {} },
  core_expose: { duration: 2.5, loop: false, marks: { open: 2.0 } },
  core_flinch: { duration: 0.4, loop: false, marks: {} },
  airstrike_hit: { duration: 2.0, loop: false, marks: { impact: 0.2 } },
  lid_lost: { duration: 2.2, loop: false, marks: { falls: 0.6 } },
  death_slough: { duration: 6.0, loop: false, marks: { core_dark: 1.5, still: 5.5 } },
};

export const LID_TIMING: Readonly<Record<LidMove, MoveTimingSpec>> = {
  lid_closed: { duration: 0, loop: true, marks: {} },
  lid_shudder: { duration: 0.5, loop: false, marks: {} },
  brake_strain: { duration: 0, loop: true, marks: {} },
  brake_destroyed: { duration: 1.0, loop: false, marks: {} },
  lid_half: { duration: 1.5, loop: false, marks: {} },
  lid_open: { duration: 4.0, loop: false, marks: { open: 3.2 } },
};

// ---- Public Types & Damage States --------------------------------------------------------------------------------

export type RemainderPhase = 'dormant' | 'receiving' | 'arrears' | 'open_lid' | 'dead';
export type RemainderModelPhase = 'receiving' | 'arrears' | 'open_lid' | 'dead';

export type IntakeIndex = 0 | 1 | 2;
export type IntakeState = 'shut' | 'gaping' | 'chewing' | 'choked' | 'broken';

export type ArmSide = 'L' | 'R';
export type ArmCutState = `cut_${1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11}`;
export type ArmVisualState = 'folded' | 'whole' | ArmCutState | 'dead';
export type ArmActionKind =
  | 'folded'
  | 'arm_emerge'
  | 'arm_idle'
  | 'arm_sweep_low'
  | 'arm_slam'
  | 'arm_rake'
  | 'arm_grab_corpse'
  | 'arm_feed'
  | 'arm_fling'
  | 'arm_flinch'
  | 'arm_sever'
  | 'arm_die'
  | 'arm_brace_lid'
  | 'arm_brace_hold'
  | 'lid_lost';

export type CrownState = 'closed' | 'open';
export type CoreState = 'caged' | 'cracked_1' | 'cracked_2' | 'burst';
export type LidState = 'closed' | 'half' | 'opening' | 'open';
export type BrakeIndex = 0 | 1;
export type BrakeState = 'locked' | 'active' | 'destroyed';
export type VisorGlitchLevel = 0 | 1 | 2;
export type WeakspotKey = (typeof SUMP_WEAKSPOTS)[keyof typeof SUMP_WEAKSPOTS];

export interface RemainderMovePayload {
  readonly move: RemainderMove;
  readonly intakeIndex?: IntakeIndex;
  readonly plateIndex?: number;
  readonly side?: ArmSide;
  readonly segment?: number;
  readonly strikeNumber?: 1 | 2 | 3;
  readonly target?: THREE.Vector3;
}

export interface RemainderMarkEvent {
  readonly channel: string;
  readonly move: RemainderMove | LidMove;
  readonly mark: string;
  readonly elapsed: number;
  readonly side?: ArmSide;
  readonly intakeIndex?: IntakeIndex;
  readonly brakeIndex?: BrakeIndex;
  readonly strikeNumber?: 1 | 2 | 3;
}

export interface RemainderCorpseRecord {
  readonly id: string;
  readonly position: THREE.Vector3;
  readonly isBomber: boolean;
  bomberTankIntact: boolean;
  burned: boolean;
  gibbed: boolean;
  consumed: boolean;
  heldByArm: ArmSide | null;
}

export interface RegisterCorpseInput {
  readonly id: string;
  readonly position: THREE.Vector3 | readonly [number, number, number];
  readonly isBomber?: boolean;
  readonly bomberTankIntact?: boolean;
}

export interface IntakeDamageResult {
  readonly hit: boolean;
  readonly appliedDamage: number;
  readonly blocked: boolean;
  readonly reason?: 'not_receiving' | 'intake_shut' | 'intake_broken' | 'intake_chewing';
  readonly remainingHealth: number;
  readonly damageReduction: number;
  readonly brokeIntake: boolean;
}

export interface ArmDamageResult {
  readonly hit: boolean;
  readonly appliedDamage: number;
  readonly blocked: boolean;
  readonly reason?: 'arm_inactive' | 'arm_dead' | 'segment_detached';
  readonly remainingHealth: number;
  readonly vulnerabilityBonus: boolean;
  readonly severed: boolean;
  readonly severedAtSegment: number | null;
  readonly droppedSegments: readonly number[];
  readonly armDied: boolean;
}

export interface BrakeDamageResult {
  readonly hit: boolean;
  readonly appliedDamage: number;
  readonly blocked: boolean;
  readonly reason?: 'brake_locked' | 'brake_destroyed';
  readonly remainingHealth: number;
  readonly destroyed: boolean;
  readonly lidOpenedStarted: boolean;
}

export interface CoreDamageResult {
  readonly hit: boolean;
  readonly appliedDamage: number;
  readonly blocked: boolean;
  readonly reason?: 'crown_closed' | 'dead';
  readonly remainingHealth: number;
  readonly coreState: CoreState;
  readonly bursted: boolean;
}

export interface BoreAirstrikeResult {
  readonly accepted: boolean;
  readonly reason?: 'wrong_phase' | 'lid_not_open' | 'strike_in_progress' | 'already_max_strikes';
  readonly strikeNumber: 1 | 2 | 3 | null;
}

export interface ArmSeverEvent {
  readonly side: ArmSide;
  readonly cutSegment: number;
  readonly remainingSegments: number;
  readonly droppedSegments: readonly number[];
  readonly cutWorldPos: THREE.Vector3;
  readonly tailWorldPositions: readonly THREE.Vector3[];
  readonly settleSeconds: number;
}

export interface RemainderHitTarget {
  readonly id: string;
  readonly kind: 'maw' | 'plate' | 'armSegment' | 'core' | 'brake';
  readonly weakspotKey: WeakspotKey | null;
  readonly position: THREE.Vector3;
  readonly radius: number;
  readonly vulnerable: boolean;
  readonly intakeIndex?: IntakeIndex;
  readonly plateIndex?: number;
  readonly side?: ArmSide;
  readonly segmentIndex?: number;
  readonly brakeIndex?: BrakeIndex;
}

export interface IntakeRuntimeView {
  readonly index: IntakeIndex;
  readonly anchorId: string;
  readonly socketName: string;
  readonly bearing: number;
  readonly state: IntakeState;
  readonly health: number;
  readonly maxHealth: number;
  readonly mawPosition: THREE.Vector3;
  readonly anchorPosition: THREE.Vector3;
  readonly activeMove: RemainderMove | null;
  readonly gapeGlow: number;
}

export interface ArmRuntimeView {
  readonly side: ArmSide;
  readonly visualState: ArmVisualState;
  readonly action: ArmActionKind;
  readonly health: number;
  readonly maxHealth: number;
  readonly activeSegments: number;
  readonly segmentDamage: readonly number[];
  readonly severCount: number;
  readonly severHistory: readonly number[];
  readonly slamVulnerableLeft: number;
  readonly reachMeters: number;
  readonly isBracingLid: boolean;
  readonly regeneratedTendril: boolean;
}

export interface BrakeRuntimeView {
  readonly index: BrakeIndex;
  readonly anchorId: string;
  readonly state: BrakeState;
  readonly health: number;
  readonly maxHealth: number;
  readonly position: THREE.Vector3;
}

export interface RemainderModelState {
  readonly bossId: typeof SUMP_NEW_BOSSES.remainder;
  readonly phase: RemainderModelPhase;
  readonly plates: number;
  readonly plateMask: readonly boolean[];
  readonly intakes: readonly [IntakeState, IntakeState, IntakeState];
  readonly arms: Readonly<Record<ArmSide, ArmVisualState>>;
  readonly crown: CrownState;
  readonly core: CoreState;
  readonly lid: LidState;
  readonly brakes: readonly [BrakeState, BrakeState];
  readonly coreLit: boolean;
  readonly moonlightActive: boolean;
  readonly biomassSloughed: boolean;
  readonly steelColumnStanding: boolean;
  readonly breatheRate: number;
}

export interface RemainderHudState {
  readonly bossId: typeof SUMP_NEW_BOSSES.remainder;
  readonly label: string;
  readonly phase: RemainderPhase;
  readonly active: boolean;
  readonly overallProgress: number; // 0..1 remaining boss bar
  readonly intakesBroken: number;
  readonly intakesTotal: 3;
  readonly scabPlates: number;
  readonly maxScabPlates: 12;
  readonly intakeDamageReduction: number;
  readonly arms: Readonly<Record<ArmSide, { readonly state: ArmVisualState; readonly cutHealth: number; readonly health: number; readonly maxHealth: number; readonly activeSegments: number }>>;
  readonly visorGlitchLevel: VisorGlitchLevel;
  readonly crown: CrownState;
  readonly core: CoreState;
  readonly coreHealth: number;
  readonly coreMaxHealth: number;
  readonly lid: LidState;
  readonly brakesDestroyed: number;
  readonly brakesTotal: 2;
  readonly boreAirstrikeUnlocked: boolean;
  readonly airstrikesLanded: number;
  readonly airstrikesRequired: 3;
  readonly moonlightActive: boolean;
}

/** Optional external Fable animation/model sink (`src/enemies/remainder/anim.ts`, `lid.ts`). */
export interface RemainderAnimSink {
  play(move: RemainderMove, opts?: Omit<RemainderMovePayload, 'move'>): number;
  playLid?(move: LidMove, opts?: { brakeIndex?: BrakeIndex }): number;
  syncState?(state: RemainderModelState): void;
  armJoint?(side: ArmSide, joint: number, out: THREE.Vector3): THREE.Vector3;
}

export interface RemainderCallbacks {
  onPhaseChange?: (phase: RemainderPhase, prev: RemainderPhase) => void;
  onSignal?: (signal: SumpSignalName) => void;
  onDirectorCall?: (call: SumpCallName, payload?: Record<string, unknown>) => void;
  onMove?: (payload: RemainderMovePayload) => void;
  onLidMove?: (move: LidMove, brakeIndex?: BrakeIndex) => void;
  onMark?: (event: RemainderMarkEvent) => void;
  onAudio?: (cue: string, pos?: THREE.Vector3) => void;
  onVfx?: (effect: string, pos: THREE.Vector3, extra?: Record<string, unknown>) => void;
  onVisorGlitch?: (level: 1 | 2) => void;
  onIntakeSwallow?: (intakeIndex: IntakeIndex, corpseId: string | null, healed: number, newPlateCount: number) => void;
  onBomberChokeStart?: (intakeIndex: IntakeIndex, pos: THREE.Vector3) => void;
  onBomberChokeBlow?: (intakeIndex: IntakeIndex, pos: THREE.Vector3, damage: number, platesStripped: number) => void;
  onIntakeBroken?: (intakeIndex: IntakeIndex, brokenCount: number, pos: THREE.Vector3) => void;
  onPlateChange?: (plateIndex: number, grown: boolean, totalPlates: number) => void;
  onArmSever?: (event: ArmSeverEvent) => void;
  onArmDie?: (side: ArmSide) => void;
  onArmSweepActive?: (side: ArmSide, sweepAngleRad: number, arcRad: number, reachMeters: number) => void;
  onArmSlamImpact?: (side: ArmSide, target: THREE.Vector3, vulnSeconds: number) => void;
  onArmRakeHit?: (side: ArmSide, target: THREE.Vector3) => void;
  onCorpseFlung?: (side: ArmSide, origin: THREE.Vector3, target: THREE.Vector3, corpseId: string | null) => void;
  onBrakeDestroyed?: (brakeIndex: BrakeIndex, remaining: number, pos: THREE.Vector3) => void;
  onLidOpened?: (pos: THREE.Vector3) => void;
  onBoreAirstrikeStart?: (strikeNumber: 1 | 2 | 3, target: THREE.Vector3) => void;
  onBoreAirstrikeImpact?: (strikeNumber: 1 | 2 | 3, target: THREE.Vector3, coreState: CoreState, coreHealth: number) => void;
  onDeathSloughComplete?: (columnPos: THREE.Vector3) => void;
}

export interface RemainderConfig {
  readonly label: string;
  readonly columnPosition: readonly [number, number, number];
  readonly corePosition: readonly [number, number, number];
  readonly coreRadius: number;
  readonly mawRadius: number;
  readonly mawHeight: number;
  readonly mawRadialOffset: number;
  readonly brakeRadius: number;
  // Phase 1
  readonly intakeMaxHealth: number;
  readonly intakeShutDuration: number;
  readonly intakeDrawDuration: number;
  readonly maxSimultaneousOpenIntakes: number;
  readonly suctionRadius: number;
  readonly suctionSpeed: number;
  readonly swallowRadius: number;
  readonly corpseHealAmount: number;
  readonly maxScabPlates: 12;
  readonly plateMaxHealth: number;
  readonly plateDrPerPlate: number;
  readonly maxPlateDr: number;
  readonly bomberChokeDamageFrac: number;
  readonly bomberChokePlatesStripped: number;
  // Phase 2
  readonly armSegments: 12;
  readonly armSegmentLength: number;
  readonly armRootY: number;
  readonly armRootRadialOffset: number;
  readonly armFloorMaxReach: number;
  readonly armMaxHealth: number;
  readonly armSeverDamageThreshold: number;
  readonly armAttackCooldown: number;
  readonly armSlamVulnerabilityWindow: number;
  readonly armSlamVulnerabilityMult: number;
  readonly armSweepArcDeg: number;
  readonly armSweepJumpHeight: number;
  readonly armTailSettleSeconds: number;
  readonly phase3SurvivingArmHpFrac: number;
  // Phase 3
  readonly brakeMaxHealth: number;
  readonly coreMaxHealth: number;
  readonly coreMinHpBeforeLidOpenFrac: number;
  readonly airstrikesRequired: 3;
  readonly lidShudderInterval: number;
}

export const REMAINDER_CONFIG: RemainderConfig = {
  label: 'THE REMAINDER',
  columnPosition: [0, 0, 0],
  corePosition: REMAINDER.core, // [0, HANG.core (21), 0]
  coreRadius: 1.45,
  mawRadius: 1.6,
  mawHeight: 1.9,
  mawRadialOffset: 7.6,
  brakeRadius: 0.7,
  // Phase 1
  intakeMaxHealth: 1200,
  intakeShutDuration: 3.0,
  intakeDrawDuration: 6.5,
  maxSimultaneousOpenIntakes: 2,
  suctionRadius: 16.0,
  suctionSpeed: 5.5,
  swallowRadius: 2.4,
  corpseHealAmount: 240,
  maxScabPlates: 12,
  plateMaxHealth: 160,
  plateDrPerPlate: 0.05,
  maxPlateDr: 0.6,
  bomberChokeDamageFrac: 0.65,
  bomberChokePlatesStripped: 3,
  // Phase 2
  armSegments: 12,
  armSegmentLength: 1.5,
  armRootY: 14.0,
  armRootRadialOffset: 3.4,
  armFloorMaxReach: 15.0,
  armMaxHealth: 2400,
  armSeverDamageThreshold: 1000,
  armAttackCooldown: 2.6,
  armSlamVulnerabilityWindow: 0.7,
  armSlamVulnerabilityMult: 1.5,
  armSweepArcDeg: 120,
  armSweepJumpHeight: 1.8,
  armTailSettleSeconds: 6.0,
  phase3SurvivingArmHpFrac: 0.35,
  // Phase 3
  brakeMaxHealth: 650,
  coreMaxHealth: 3000,
  coreMinHpBeforeLidOpenFrac: 0.15,
  airstrikesRequired: 3,
  lidShudderInterval: 4.5,
};

export interface RemainderUpdateInput {
  readonly dt: number;
  readonly playerPos?: THREE.Vector3;
}

// ---- Internal Track Runner ---------------------------------------------------------------------------------------

interface ActiveTrack<M extends string> {
  move: M;
  elapsed: number;
  duration: number;
  loop: boolean;
  marks: Readonly<Record<string, number>>;
  firedMarks: Set<string>;
}

function startTrack<M extends string>(move: M, spec: MoveTimingSpec): ActiveTrack<M> {
  return {
    move,
    elapsed: 0,
    duration: spec.duration,
    loop: spec.loop,
    marks: spec.marks,
    firedMarks: new Set<string>(),
  };
}

function advanceTrack<M extends string>(
  track: ActiveTrack<M>,
  dt: number,
  onMark: (mark: string, elapsed: number) => void,
): boolean {
  const prev = track.elapsed;
  const next = prev + dt;
  track.elapsed = next;

  // Fire any marks crossed in chronological order (handles large dt safely).
  const crossed: [string, number][] = [];
  for (const [name, at] of Object.entries(track.marks)) {
    if (!track.firedMarks.has(name) && at <= next + 1e-6) {
      crossed.push([name, at]);
    }
  }
  crossed.sort((a, b) => a[1] - b[1]);
  for (const [name, at] of crossed) {
    track.firedMarks.add(name);
    onMark(name, at);
  }

  if (!track.loop && track.duration > 0 && next >= track.duration - 1e-6) {
    return true;
  }
  return false;
}

// ---- Internal Entities -------------------------------------------------------------------------------------------

interface IntakeInternal {
  readonly index: IntakeIndex;
  readonly anchorId: string;
  readonly socketName: string;
  readonly bearing: number;
  readonly mawPosition: THREE.Vector3;
  readonly anchorPosition: THREE.Vector3;
  state: IntakeState;
  health: number;
  maxHealth: number;
  cycleTimer: number;
  track: ActiveTrack<RemainderMove> | null;
  pendingCorpseId: string | null;
}

interface PlateInternal {
  readonly index: number;
  grown: boolean;
  health: number;
  readonly position: THREE.Vector3;
}

interface ArmInternal {
  readonly side: ArmSide;
  readonly baseBearing: number; // 270 (west / left facing south) or 90 (east / right)
  visualState: ArmVisualState;
  action: ArmActionKind;
  health: number;
  maxHealth: number;
  activeSegments: number;
  segmentDamage: number[];
  poolSinceLastSever: number;
  severCount: number;
  severHistory: number[];
  attackCooldown: number;
  slamVulnerableLeft: number;
  attackTarget: THREE.Vector3;
  sweepCenterBearingRad: number;
  sweepActive: boolean;
  heldCorpseId: string | null;
  isBracingLid: boolean;
  regeneratedTendril: boolean;
  track: ActiveTrack<RemainderMove> | null;
  nextCycleIndex: number;
}

interface BrakeInternal {
  readonly index: BrakeIndex;
  readonly anchorId: string;
  state: BrakeState;
  health: number;
  maxHealth: number;
  readonly position: THREE.Vector3;
  track: ActiveTrack<LidMove> | null;
}

// ---- Helpers -----------------------------------------------------------------------------------------------------

const DEG = Math.PI / 180;
const INTAKE_ANCHOR_IDS: readonly [string, string, string] = [
  SUMP_ANCHORS.kettle.intake1,
  SUMP_ANCHORS.kettle.intake2,
  SUMP_ANCHORS.kettle.intake3,
];
const BRAKE_ANCHOR_IDS: readonly [string, string] = [
  SUMP_ANCHORS.kettle.lidBrake1,
  SUMP_ANCHORS.kettle.lidBrake2,
];

function toVec3(v: THREE.Vector3 | readonly [number, number, number]): THREE.Vector3 {
  return v instanceof THREE.Vector3 ? v.clone() : new THREE.Vector3(v[0], v[1], v[2]);
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function wrapAngleRad(a: number): number {
  let r = a % (Math.PI * 2);
  if (r > Math.PI) r -= Math.PI * 2;
  if (r < -Math.PI) r += Math.PI * 2;
  return r;
}

// ---- Main Boss Controller ----------------------------------------------------------------------------------------

export class RemainderBossController {
  readonly bossId = SUMP_NEW_BOSSES.remainder;
  readonly config: RemainderConfig;

  private readonly callbacks: RemainderCallbacks;
  private readonly animSink?: RemainderAnimSink;

  private phase: RemainderPhase = 'dormant';
  private columnTrack: ActiveTrack<RemainderMove> | null = null;
  private lidTrack: ActiveTrack<LidMove> | null = null;
  private crownTrack: ActiveTrack<RemainderMove> | null = null;
  private airstrikeTrack: ActiveTrack<RemainderMove> | null = null;

  private readonly columnPos: THREE.Vector3;
  private readonly corePos: THREE.Vector3;
  private readonly lidPos: THREE.Vector3;

  private readonly intakes: [IntakeInternal, IntakeInternal, IntakeInternal];
  private readonly plates: PlateInternal[];
  private readonly arms: Record<ArmSide, ArmInternal>;
  private readonly brakes: [BrakeInternal, BrakeInternal];
  private readonly corpses = new Map<string, RemainderCorpseRecord>();

  private visorGlitchLevel: VisorGlitchLevel = 0;
  private crownState: CrownState = 'closed';
  private coreState: CoreState = 'caged';
  private coreHealth: number;
  private lidState: LidState = 'closed';
  private boreAirstrikeUnlocked = false;
  private airstrikesLanded = 0;
  private activeAirstrikeNumber: 1 | 2 | 3 | null = null;
  private lidShudderTimer = 0;

  private coreLit = true;
  private moonlightActive = false;
  private biomassSloughed = false;
  private steelColumnStanding = true;
  private deathSloughFinished = false;
  private lastPlayerPos = new THREE.Vector3(0, 0, 26);

  constructor(opts?: {
    config?: Partial<RemainderConfig>;
    callbacks?: RemainderCallbacks;
    animSink?: RemainderAnimSink;
  }) {
    this.config = { ...REMAINDER_CONFIG, ...(opts?.config ?? {}) };
    this.callbacks = opts?.callbacks ?? {};
    this.animSink = opts?.animSink;

    this.columnPos = toVec3(this.config.columnPosition);
    this.corePos = toVec3(this.config.corePosition);
    this.lidPos = new THREE.Vector3(this.columnPos.x, LID.y, this.columnPos.z);
    this.coreHealth = this.config.coreMaxHealth;

    // 3 Intakes 120° apart matching `REMAINDER.intakeBearings` & `SUMP_ANCHORS.kettle.intake1..3`
    this.intakes = ([0, 1, 2] as const).map((index) => {
      const bearing = REMAINDER.intakeBearings[index]!;
      const anchorId = INTAKE_ANCHOR_IDS[index];
      const anchor = SUMP_KETTLE_ANCHORS[anchorId as keyof typeof SUMP_KETTLE_ANCHORS];
      const mawLocal = onBearing(bearing, this.config.mawRadialOffset, this.config.mawHeight);
      return {
        index,
        anchorId,
        socketName: `maw${index + 1}`,
        bearing,
        mawPosition: new THREE.Vector3(
          this.columnPos.x + mawLocal[0],
          this.columnPos.y + mawLocal[1],
          this.columnPos.z + mawLocal[2],
        ),
        anchorPosition: toVec3(anchor.at),
        state: 'shut' as IntakeState,
        health: this.config.intakeMaxHealth,
        maxHealth: this.config.intakeMaxHealth,
        // Staggered shut timers so intake 0 opens first, then 1, then 2
        cycleTimer: index === 0 ? 0.1 : index === 1 ? 2.2 : 4.6,
        track: null,
        pendingCorpseId: null,
      };
    }) as [IntakeInternal, IntakeInternal, IntakeInternal];

    // 12 Scab Plates growing upward along the skirt and lower shaft (0..9 m)
    this.plates = Array.from({ length: this.config.maxScabPlates }, (_, index) => {
      const ring = Math.floor(index / 4); // 3 vertical rings of 4 plates
      const slot = index % 4;
      const bearing = slot * 90 + ring * 45;
      const y = 2.0 + ring * 2.8;
      const r = 5.4 - ring * 0.7;
      const local = onBearing(bearing, r, y);
      return {
        index,
        grown: false,
        health: this.config.plateMaxHealth,
        position: new THREE.Vector3(
          this.columnPos.x + local[0],
          this.columnPos.y + local[1],
          this.columnPos.z + local[2],
        ),
      };
    });

    // Two 12-segment Corpse-Rope Arms rooted on opposite davits at 14 m
    const makeArm = (side: ArmSide): ArmInternal => ({
      side,
      baseBearing: side === 'L' ? 270 : 90,
      visualState: 'folded',
      action: 'folded',
      health: this.config.armMaxHealth,
      maxHealth: this.config.armMaxHealth,
      activeSegments: this.config.armSegments,
      segmentDamage: new Array<number>(this.config.armSegments).fill(0),
      poolSinceLastSever: 0,
      severCount: 0,
      severHistory: [],
      attackCooldown: side === 'L' ? 0.6 : 2.1,
      slamVulnerableLeft: 0,
      attackTarget: new THREE.Vector3(0, 0, 14),
      sweepCenterBearingRad: (side === 'L' ? 210 : 150) * DEG,
      sweepActive: false,
      heldCorpseId: null,
      isBracingLid: false,
      regeneratedTendril: false,
      track: null,
      nextCycleIndex: side === 'L' ? 0 : 1,
    });
    this.arms = { L: makeArm('L'), R: makeArm('R') };

    // Two Lid Brake Housings (`lid_brake_1`, `lid_brake_2`) at y = 24 m on Terrace Ring
    this.brakes = ([0, 1] as const).map((index) => {
      const anchorId = BRAKE_ANCHOR_IDS[index];
      const anchor = SUMP_KETTLE_ANCHORS[anchorId as keyof typeof SUMP_KETTLE_ANCHORS];
      return {
        index,
        anchorId,
        state: 'locked' as BrakeState,
        health: this.config.brakeMaxHealth,
        maxHealth: this.config.brakeMaxHealth,
        position: toVec3(anchor.at),
        track: null,
      };
    }) as [BrakeInternal, BrakeInternal];

    this.playLidMove('lid_closed');
    this.syncSinkState();
  }

  // ---- Lifecycle & Phase Activation ------------------------------------------------------------------------------

  /** Wakes The Remainder when the player enters the Kettle (`bossStart` trigger). */
  wake(opts?: { skipIntro?: boolean }): void {
    if (this.phase !== 'dormant') return;
    this.transitionPhase('receiving');
    if (opts?.skipIntro) {
      this.playColumnMove('idle_breathe');
      this.openIntake(0);
    } else {
      this.playColumnMove('wake');
      this.emitAudio('remainder_wake', this.columnPos);
      this.emitVfx('remainder_wake_pulse', this.columnPos);
    }
    this.syncSinkState();
  }

  /** Plays the choral roar animation for Remainder dialogue lines. */
  playChorusRoar(): void {
    if (this.phase === 'dead') return;
    this.emitMove({ move: 'roar_chorus' });
    this.emitAudio('remainder_roar_chorus', this.columnPos);
  }

  /** Main simulation tick. Safe at any positive `dt` (sub-steps large intervals deterministically). */
  update(input: number | RemainderUpdateInput): void {
    const totalDt = typeof input === 'number' ? input : input.dt;
    if (typeof input !== 'number' && input.playerPos) {
      this.lastPlayerPos.copy(input.playerPos);
    }
    if (totalDt <= 0 || this.phase === 'dormant') return;

    // Sub-step to max 0.1 s slices so physics/suction and chained moves behave identically across frame rates.
    const maxStep = 0.1;
    let remaining = totalDt;
    while (remaining > 1e-6) {
      const step = Math.min(remaining, maxStep);
      remaining -= step;
      this.stepSimulation(step);
    }
  }

  private stepSimulation(dt: number): void {
    this.stepColumnTrack(dt);
    this.stepCrownTrack(dt);
    this.stepLidAndBrakeTracks(dt);
    this.stepAirstrikeTrack(dt);

    if (this.phase === 'receiving') {
      this.stepPhase1Receiving(dt);
    } else if (this.phase === 'arrears') {
      this.stepPhase2Arrears(dt);
    } else if (this.phase === 'open_lid') {
      this.stepPhase3OpenLid(dt);
    }

    this.syncSinkState();
  }

  // ---- Corpse Management & Phase 1 Feeding / Denying / Bomber Choke ----------------------------------------------

  /** Registers a corpse or live Bomber on the Kettle floor so gaping Intakes can suck it in. */
  registerCorpse(input: RegisterCorpseInput): RemainderCorpseRecord {
    const rec: RemainderCorpseRecord = {
      id: input.id,
      position: toVec3(input.position),
      isBomber: Boolean(input.isBomber),
      bomberTankIntact: input.isBomber ? (input.bomberTankIntact ?? true) : false,
      burned: false,
      gibbed: false,
      consumed: false,
      heldByArm: null,
    };
    this.corpses.set(rec.id, rec);
    return rec;
  }

  /** Kiln fire denial: burning a corpse prevents Intakes from pulling or eating it. */
  burnCorpse(corpseId: string): boolean {
    const rec = this.corpses.get(corpseId);
    if (!rec || rec.consumed || rec.burned) return false;
    rec.burned = true;
    rec.bomberTankIntact = false;
    this.emitVfx('corpse_burned', rec.position, { corpseId });
    return true;
  }

  /** Gibbing a corpse denies Intake feeding and removes it from suction/grab pools. */
  gibCorpse(corpseId: string): boolean {
    const rec = this.corpses.get(corpseId);
    if (!rec || rec.consumed || rec.gibbed) return false;
    rec.gibbed = true;
    rec.bomberTankIntact = false;
    this.emitVfx('corpse_gibbed', rec.position, { corpseId });
    return true;
  }

  getCorpse(corpseId: string): Readonly<RemainderCorpseRecord> | undefined {
    return this.corpses.get(corpseId);
  }

  /** Forces an intake open (useful for scripted triggers or deterministic testing). */
  openIntake(intakeIndex: IntakeIndex): boolean {
    if (this.phase !== 'receiving') return false;
    const intake = this.intakes[intakeIndex];
    if (intake.state !== 'shut') return false;
    intake.track = startTrack('intake_gape', REMAINDER_TIMING.intake_gape);
    this.emitMove({ move: 'intake_gape', intakeIndex });
    this.emitAudio('remainder_intake_gape', intake.mawPosition);
    return true;
  }

  /**
   * Feeds a regular corpse into a gaping Intake (`intake_swallow`), healing it and growing a scab plate.
   * Returns false if the intake is not gaping or the corpse was burned/gibbed/consumed.
   */
  feedCorpse(intakeIndex: IntakeIndex, corpseId?: string): boolean {
    if (this.phase !== 'receiving') return false;
    const intake = this.intakes[intakeIndex];
    if (intake.state !== 'gaping') return false;

    if (corpseId !== undefined) {
      const rec = this.corpses.get(corpseId);
      if (rec) {
        if (rec.burned || rec.gibbed || rec.consumed) return false;
        rec.consumed = true;
        rec.heldByArm = null;
      }
    }

    intake.state = 'chewing';
    intake.pendingCorpseId = corpseId ?? null;
    intake.track = startTrack('intake_swallow', REMAINDER_TIMING.intake_swallow);
    this.emitMove({ move: 'intake_swallow', intakeIndex });
    this.emitAudio('remainder_intake_swallow', intake.mawPosition);
    return true;
  }

  /**
   * Bomber Tank Choke Counterplay:
   * Feeds a live or intact Bomber tank into a gaping Intake, triggering `intake_choke` (2.6 s swell + blow at 2.0 s),
   * dealing massive bonus damage (65% maxHP, bypassing scab plates) and stripping scab plates!
   */
  feedBomberTank(intakeIndex: IntakeIndex, bomberId?: string): boolean {
    if (this.phase !== 'receiving') return false;
    const intake = this.intakes[intakeIndex];
    if (intake.state !== 'gaping') return false;

    if (bomberId !== undefined) {
      const rec = this.corpses.get(bomberId);
      if (rec) {
        if (rec.consumed || rec.burned || rec.gibbed || !rec.bomberTankIntact) return false;
        rec.consumed = true;
      }
    }

    intake.state = 'choked';
    intake.pendingCorpseId = bomberId ?? null;
    intake.track = startTrack('intake_choke', REMAINDER_TIMING.intake_choke);
    this.emitMove({ move: 'intake_choke', intakeIndex });
    this.emitAudio('remainder_intake_choke', intake.mawPosition);
    this.emitVfx('intake_choke_swell', intake.mawPosition, { intakeIndex });
    this.callbacks.onBomberChokeStart?.(intakeIndex, intake.mawPosition.clone());
    return true;
  }

  /** Damages an Intake maw (`SUMP_WEAKSPOTS.remainderIntakeMaw`). Only vulnerable while gaping. */
  damageIntake(intakeIndex: IntakeIndex, rawAmount: number, opts?: { bypassPlates?: boolean }): IntakeDamageResult {
    const intake = this.intakes[intakeIndex];
    if (this.phase !== 'receiving') {
      return {
        hit: false,
        appliedDamage: 0,
        blocked: true,
        reason: 'not_receiving',
        remainingHealth: intake.health,
        damageReduction: this.getScabPlateDamageReduction(),
        brokeIntake: false,
      };
    }
    if (intake.state === 'broken') {
      return {
        hit: false,
        appliedDamage: 0,
        blocked: true,
        reason: 'intake_broken',
        remainingHealth: 0,
        damageReduction: this.getScabPlateDamageReduction(),
        brokeIntake: false,
      };
    }
    if (intake.state === 'shut') {
      return {
        hit: true,
        appliedDamage: 0,
        blocked: true,
        reason: 'intake_shut',
        remainingHealth: intake.health,
        damageReduction: this.getScabPlateDamageReduction(),
        brokeIntake: false,
      };
    }
    if (intake.state === 'chewing') {
      return {
        hit: true,
        appliedDamage: 0,
        blocked: true,
        reason: 'intake_chewing',
        remainingHealth: intake.health,
        damageReduction: this.getScabPlateDamageReduction(),
        brokeIntake: false,
      };
    }

    const dr = opts?.bypassPlates ? 0 : this.getScabPlateDamageReduction();
    const applied = Math.max(0, rawAmount * (1 - dr));
    intake.health = Math.max(0, intake.health - applied);
    this.emitVfx('maw_hit', intake.mawPosition, { intakeIndex, applied });

    let brokeIntake = false;
    if (intake.health <= 0) {
      this.breakIntake(intake);
      brokeIntake = true;
    }

    return {
      hit: true,
      appliedDamage: applied,
      blocked: false,
      remainingHealth: intake.health,
      damageReduction: dr,
      brokeIntake,
    };
  }

  /** Directly damages a grown tallow scab plate; shattering it plays `plate_shed` and lowers DR. */
  damageScabPlate(plateIndex: number, amount: number): { hit: boolean; shed: boolean; remainingPlates: number } {
    const plate = this.plates[plateIndex];
    if (!plate || !plate.grown) {
      return { hit: false, shed: false, remainingPlates: this.getScabPlateCount() };
    }
    plate.health = Math.max(0, plate.health - Math.max(0, amount));
    if (plate.health <= 0) {
      this.shedScabPlate(plateIndex);
      return { hit: true, shed: true, remainingPlates: this.getScabPlateCount() };
    }
    return { hit: true, shed: false, remainingPlates: this.getScabPlateCount() };
  }

  getScabPlateCount(): number {
    let count = 0;
    for (const p of this.plates) if (p.grown) count++;
    return count;
  }

  getScabPlateDamageReduction(): number {
    return Math.min(this.config.maxPlateDr, this.getScabPlateCount() * this.config.plateDrPerPlate);
  }

  // ---- Phase 2: Rope-Arm Combat & Per-Segment Severing -----------------------------------------------------------

  /**
   * Damages a specific segment (`0..11`) on arm `L` or `R` (`SUMP_WEAKSPOTS.remainderArmSegment`).
   * Damage pools per arm; crossing `armSeverDamageThreshold` cuts the arm at the highest-damaged
   * attached segment (`arm_sever`), dropping tail segments `seg..prevActive-1` while the stump keeps
   * swinging until `arm_die`.
   */
  damageArmSegment(side: ArmSide, segmentIndex: number, rawAmount: number): ArmDamageResult {
    const arm = this.arms[side];
    if (this.phase !== 'arrears' || arm.visualState === 'folded' || arm.action === 'arm_emerge') {
      return {
        hit: false,
        appliedDamage: 0,
        blocked: true,
        reason: 'arm_inactive',
        remainingHealth: arm.health,
        vulnerabilityBonus: false,
        severed: false,
        severedAtSegment: null,
        droppedSegments: [],
        armDied: false,
      };
    }
    if (arm.visualState === 'dead') {
      return {
        hit: false,
        appliedDamage: 0,
        blocked: true,
        reason: 'arm_dead',
        remainingHealth: 0,
        vulnerabilityBonus: false,
        severed: false,
        severedAtSegment: null,
        droppedSegments: [],
        armDied: false,
      };
    }
    if (segmentIndex < 0 || segmentIndex >= arm.activeSegments) {
      return {
        hit: false,
        appliedDamage: 0,
        blocked: true,
        reason: 'segment_detached',
        remainingHealth: arm.health,
        vulnerabilityBonus: false,
        severed: false,
        severedAtSegment: null,
        droppedSegments: [],
        armDied: false,
      };
    }

    const vulnerabilityBonus = arm.slamVulnerableLeft > 0;
    const mult = vulnerabilityBonus ? this.config.armSlamVulnerabilityMult : 1.0;
    const applied = Math.max(0, rawAmount * mult);

    arm.segmentDamage[segmentIndex] += applied;
    arm.poolSinceLastSever += applied;
    arm.health = Math.max(0, arm.health - applied);

    const segPos = this.computeArmSegmentPosition(arm, segmentIndex);
    this.emitVfx('arm_segment_hit', segPos, { side, segmentIndex, applied, vulnerabilityBonus });

    let severed = false;
    let severedAtSegment: number | null = null;
    let droppedSegments: number[] = [];
    let armDied = false;

    const hitSeverThreshold = arm.poolSinceLastSever >= this.config.armSeverDamageThreshold;
    const killedByHit = arm.health <= 0;

    if ((hitSeverThreshold || killedByHit) && arm.activeSegments > 0) {
      const cutSeg = this.findHighestDamagedSegment(arm);
      // Only sever on kill if not already down to a bare root stump or if sever threshold crossed
      if (hitSeverThreshold || arm.severCount === 0) {
        const severResult = this.executeArmSever(arm, cutSeg);
        severed = true;
        severedAtSegment = severResult.cutSegment;
        droppedSegments = [...severResult.droppedSegments];
      }
    }

    if (arm.health <= 0 || arm.activeSegments <= 0) {
      this.killArm(arm);
      armDied = true;
    } else if (!severed && arm.action === 'arm_idle') {
      this.startArmAction(arm, 'arm_flinch', { segment: segmentIndex });
    }

    this.checkPhase2Completion();

    return {
      hit: true,
      appliedDamage: applied,
      blocked: false,
      remainingHealth: arm.health,
      vulnerabilityBonus,
      severed,
      severedAtSegment,
      droppedSegments,
      armDied,
    };
  }

  /**
   * Tests whether a world point (e.g. player feet) is struck by an active `arm_sweep_low`
   * on the given side, respecting jump-over height (`armSweepJumpHeight`) and cover behind
   * any of the 6 Kettle rendering pots (`POTS`).
   */
  isPointHitBySweep(point: THREE.Vector3, side: ArmSide): boolean {
    const arm = this.arms[side];
    if (!arm.sweepActive || arm.visualState === 'dead') return false;

    // Jumping over the knee-height sweep avoids it.
    if (point.y >= this.config.armSweepJumpHeight) return false;

    const dx = point.x - this.columnPos.x;
    const dz = point.z - this.columnPos.z;
    const dist = Math.hypot(dx, dz);
    const maxReach = this.getArmFloorReach(arm);
    if (dist > maxReach || dist < 3.5) return false;

    // Bearing angle of point from Kettle center (0 = north / -Z, clockwise)
    const bearingRad = Math.atan2(dx, -dz);
    const halfArc = (this.config.armSweepArcDeg * DEG) / 2;
    if (Math.abs(wrapAngleRad(bearingRad - arm.sweepCenterBearingRad)) > halfArc) {
      return false;
    }

    // Check occlusion behind any of the 6 rendering pots (`POTS`).
    if (this.isShelteredByPot(point)) return false;

    return true;
  }

  /** Checks whether a point is standing in the radial cover shadow of any rendering pot. */
  isShelteredByPot(point: THREE.Vector3): boolean {
    const px = point.x - this.columnPos.x;
    const pz = point.z - this.columnPos.z;
    const pDist = Math.hypot(px, pz);
    if (pDist < 1e-4) return false;
    const dirX = px / pDist;
    const dirZ = pz / pDist;

    for (const pot of POTS) {
      if (point.y > pot.height) continue;
      const ox = pot.at[0] - this.columnPos.x;
      const oz = pot.at[2] - this.columnPos.z;
      const potDist = Math.hypot(ox, oz);
      // Player must be at or behind the pot relative to the column
      if (pDist + 0.25 < potDist - pot.radius) continue;
      // Perpendicular distance from the radial ray (column -> point) to the pot center
      const proj = ox * dirX + oz * dirZ;
      if (proj < 0) continue;
      const perpX = ox - dirX * proj;
      const perpZ = oz - dirZ * proj;
      const perpDist = Math.hypot(perpX, perpZ);
      if (perpDist <= pot.radius + 0.55) {
        return true;
      }
    }
    return false;
  }

  // ---- Phase 3: Lid Brakes, Bore Lid & 3 LEDGER Bore Airstrikes --------------------------------------------------

  /** Damages one of the twin Lid Brake Housings (`lid_brake_1`, `lid_brake_2`, weakspot `brake`). */
  damageLidBrake(brakeIndex: BrakeIndex, rawAmount: number): BrakeDamageResult {
    const brake = this.brakes[brakeIndex];
    if (this.phase !== 'open_lid' || brake.state === 'locked') {
      return {
        hit: false,
        appliedDamage: 0,
        blocked: true,
        reason: 'brake_locked',
        remainingHealth: brake.health,
        destroyed: false,
        lidOpenedStarted: false,
      };
    }
    if (brake.state === 'destroyed') {
      return {
        hit: false,
        appliedDamage: 0,
        blocked: true,
        reason: 'brake_destroyed',
        remainingHealth: 0,
        destroyed: false,
        lidOpenedStarted: false,
      };
    }

    const applied = Math.max(0, rawAmount);
    brake.health = Math.max(0, brake.health - applied);
    this.emitVfx('brake_hit', brake.position, { brakeIndex, applied });

    let destroyed = false;
    let lidOpenedStarted = false;

    if (brake.health <= 0) {
      brake.state = 'destroyed';
      brake.track = startTrack('brake_destroyed', LID_TIMING.brake_destroyed);
      this.playLidMove('brake_destroyed', brakeIndex);
      this.emitAudio('remainder_brake_destroyed', brake.position);
      this.emitVfx('brake_explosion', brake.position, { brakeIndex });

      const remaining = this.brakes.filter((b) => b.state !== 'destroyed').length;
      destroyed = true;
      this.callbacks.onBrakeDestroyed?.(brakeIndex, remaining, brake.position.clone());

      if (remaining === 1) {
        this.lidState = 'half';
        this.lidTrack = startTrack('lid_half', LID_TIMING.lid_half);
        this.playLidMove('lid_half');
        this.emitAudio('remainder_lid_half', this.lidPos);
      } else if (remaining === 0) {
        this.lidState = 'opening';
        this.lidTrack = startTrack('lid_open', LID_TIMING.lid_open);
        this.playLidMove('lid_open');
        this.emitAudio('remainder_lid_open', this.lidPos);

        // Bracing arm loses purchase and drops (`lid_lost`, 2.2 s, mark `falls` 0.6 s)
        const bracer = this.getBracingArm();
        if (bracer) {
          this.startArmAction(bracer, 'lid_lost');
        }
        lidOpenedStarted = true;
      }
    }

    return {
      hit: true,
      appliedDamage: applied,
      blocked: false,
      remainingHealth: brake.health,
      destroyed,
      lidOpenedStarted,
    };
  }

  /**
   * Triggers one of LEDGER's 3 Bore airstrikes straight down the open 55 m Bore onto the Core.
   * Requires both Lid Brake Housings destroyed and `lid_open` past its `open` mark (3.2 s).
   */
  triggerBoreAirstrike(): BoreAirstrikeResult {
    if (this.phase !== 'open_lid') {
      return { accepted: false, reason: 'wrong_phase', strikeNumber: null };
    }
    if (!this.boreAirstrikeUnlocked || this.lidState !== 'open') {
      return { accepted: false, reason: 'lid_not_open', strikeNumber: null };
    }
    if (this.airstrikeTrack !== null) {
      return { accepted: false, reason: 'strike_in_progress', strikeNumber: null };
    }
    if (this.airstrikesLanded >= this.config.airstrikesRequired) {
      return { accepted: false, reason: 'already_max_strikes', strikeNumber: null };
    }

    const strikeNumber = (this.airstrikesLanded + 1) as 1 | 2 | 3;
    this.activeAirstrikeNumber = strikeNumber;
    this.airstrikeTrack = startTrack('airstrike_hit', REMAINDER_TIMING.airstrike_hit);
    this.emitMove({ move: 'airstrike_hit', strikeNumber, target: this.corePos.clone() });
    this.emitAudio('ledger_bore_airstrike', this.corePos);
    this.callbacks.onBoreAirstrikeStart?.(strikeNumber, this.corePos.clone());

    return { accepted: true, strikeNumber };
  }

  /**
   * Damages the exposed golden Core (`SUMP_WEAKSPOTS.remainderCore`).
   * Before the Bore Lid opens, heavy fire can chip the Core down to `coreMinHpBeforeLidOpenFrac` (15%),
   * softening it up; once the Lid is open, heavy fire + Bore airstrikes can finish and burst it.
   */
  damageCore(rawAmount: number): CoreDamageResult {
    if (this.phase === 'dead') {
      return {
        hit: false,
        appliedDamage: 0,
        blocked: true,
        reason: 'dead',
        remainingHealth: 0,
        coreState: this.coreState,
        bursted: false,
      };
    }
    if (this.phase !== 'open_lid' || this.crownState !== 'open') {
      return {
        hit: false,
        appliedDamage: 0,
        blocked: true,
        reason: 'crown_closed',
        remainingHealth: this.coreHealth,
        coreState: this.coreState,
        bursted: false,
      };
    }

    const minFloor = this.boreAirstrikeUnlocked
      ? 0
      : this.config.coreMaxHealth * this.config.coreMinHpBeforeLidOpenFrac;
    const prevHealth = this.coreHealth;
    this.coreHealth = Math.max(minFloor, this.coreHealth - Math.max(0, rawAmount));
    const applied = prevHealth - this.coreHealth;

    this.emitMove({ move: 'core_flinch' });
    this.emitVfx('core_hit', this.corePos, { applied });
    this.emitAudio('remainder_core_flinch', this.corePos);

    this.refreshCoreVisualState();
    let bursted = false;
    if (this.coreHealth <= 0 && this.boreAirstrikeUnlocked) {
      this.burstCoreAndDie();
      bursted = true;
    }

    return {
      hit: true,
      appliedDamage: applied,
      blocked: false,
      remainingHealth: this.coreHealth,
      coreState: this.coreState,
      bursted,
    };
  }

  // ---- Queries, Snapshots & Hit Targets --------------------------------------------------------------------------

  getPhase(): RemainderPhase {
    return this.phase;
  }

  getVisorGlitchLevel(): VisorGlitchLevel {
    return this.visorGlitchLevel;
  }

  isBoreAirstrikeUnlocked(): boolean {
    return this.boreAirstrikeUnlocked;
  }

  isDeathSloughComplete(): boolean {
    return this.deathSloughFinished;
  }

  getIntakeView(index: IntakeIndex): IntakeRuntimeView {
    const i = this.intakes[index];
    return {
      index: i.index,
      anchorId: i.anchorId,
      socketName: i.socketName,
      bearing: i.bearing,
      state: i.state,
      health: i.health,
      maxHealth: i.maxHealth,
      mawPosition: i.mawPosition.clone(),
      anchorPosition: i.anchorPosition.clone(),
      activeMove: i.track?.move ?? null,
      gapeGlow: i.state === 'gaping' || i.state === 'choked' ? 1 : 0,
    };
  }

  getArmView(side: ArmSide): ArmRuntimeView {
    const a = this.arms[side];
    return {
      side: a.side,
      visualState: a.visualState,
      action: a.action,
      health: a.health,
      maxHealth: a.maxHealth,
      activeSegments: a.activeSegments,
      segmentDamage: [...a.segmentDamage],
      severCount: a.severCount,
      severHistory: [...a.severHistory],
      slamVulnerableLeft: a.slamVulnerableLeft,
      reachMeters: this.getArmFloorReach(a),
      isBracingLid: a.isBracingLid,
      regeneratedTendril: a.regeneratedTendril,
    };
  }

  getBrakeView(index: BrakeIndex): BrakeRuntimeView {
    const b = this.brakes[index];
    return {
      index: b.index,
      anchorId: b.anchorId,
      state: b.state,
      health: b.health,
      maxHealth: b.maxHealth,
      position: b.position.clone(),
    };
  }

  /** Returns all named weakspots & shootable boss zones for raycast/sphere combat queries. */
  getWeakspotTargets(): RemainderHitTarget[] {
    const targets: RemainderHitTarget[] = [];

    // 3 Intakes (`maw`)
    for (const intake of this.intakes) {
      if (intake.state === 'broken') continue;
      targets.push({
        id: intake.socketName,
        kind: 'maw',
        weakspotKey: SUMP_WEAKSPOTS.remainderIntakeMaw,
        position: intake.mawPosition.clone(),
        radius: this.config.mawRadius,
        vulnerable: this.phase === 'receiving' && intake.state === 'gaping',
        intakeIndex: intake.index,
      });
    }

    // Active Scab Plates (`plate_0..11`)
    for (const plate of this.plates) {
      if (!plate.grown) continue;
      targets.push({
        id: `plate_${plate.index}`,
        kind: 'plate',
        weakspotKey: null,
        position: plate.position.clone(),
        radius: 1.15,
        vulnerable: this.phase === 'receiving',
        plateIndex: plate.index,
      });
    }

    // 24 Arm Segments (`armL_00..11`, `armR_00..11`, weakspot `armSegment`)
    for (const side of ['L', 'R'] as const) {
      const arm = this.arms[side];
      if (arm.visualState === 'folded' || arm.visualState === 'dead') continue;
      for (let seg = 0; seg < arm.activeSegments; seg++) {
        const t = seg / (this.config.armSegments - 1);
        const radius = 0.7 - t * (0.7 - 0.36); // 0.70 m at root down to 0.36 m at tip
        targets.push({
          id: `arm${side}_${String(seg).padStart(2, '0')}`,
          kind: 'armSegment',
          weakspotKey: SUMP_WEAKSPOTS.remainderArmSegment,
          position: this.computeArmSegmentPosition(arm, seg),
          radius,
          vulnerable: this.phase === 'arrears' && arm.action !== 'arm_emerge',
          side,
          segmentIndex: seg,
        });
      }
    }

    // Exposed Core (`core`)
    if (this.phase === 'open_lid' && this.crownState === 'open') {
      targets.push({
        id: 'core',
        kind: 'core',
        weakspotKey: SUMP_WEAKSPOTS.remainderCore,
        position: this.corePos.clone(),
        radius: this.config.coreRadius,
        vulnerable: true,
      });
    }

    // Twin Lid Brake Housings (`lid_brake_1`, `lid_brake_2`, weakspot `brake`)
    for (const brake of this.brakes) {
      if (brake.state === 'destroyed') continue;
      targets.push({
        id: brake.anchorId,
        kind: 'brake',
        weakspotKey: SUMP_WEAKSPOTS.lidBrakeHousing,
        position: brake.position.clone(),
        radius: this.config.brakeRadius,
        vulnerable: this.phase === 'open_lid' && brake.state === 'active',
        brakeIndex: brake.index,
      });
    }

    return targets;
  }

  getModelState(): RemainderModelState {
    const modelPhase: RemainderModelPhase = this.phase === 'dormant' ? 'receiving' : this.phase;
    const breatheRate =
      modelPhase === 'receiving' ? 0.35 : modelPhase === 'arrears' ? 0.65 : modelPhase === 'open_lid' ? 1.0 : 0;
    return {
      bossId: this.bossId,
      phase: modelPhase,
      plates: this.getScabPlateCount(),
      plateMask: this.plates.map((p) => p.grown),
      intakes: [this.intakes[0].state, this.intakes[1].state, this.intakes[2].state],
      arms: { L: this.arms.L.visualState, R: this.arms.R.visualState },
      crown: this.crownState,
      core: this.coreState,
      lid: this.lidState,
      brakes: [this.brakes[0].state, this.brakes[1].state],
      coreLit: this.coreLit,
      moonlightActive: this.moonlightActive,
      biomassSloughed: this.biomassSloughed,
      steelColumnStanding: this.steelColumnStanding,
      breatheRate,
    };
  }

  getHudState(): RemainderHudState {
    const intakesBroken = this.intakes.filter((i) => i.state === 'broken').length;
    const brakesDestroyed = this.brakes.filter((b) => b.state === 'destroyed').length;
    const p1Frac = this.intakes.reduce((sum, i) => sum + i.health, 0) / (3 * this.config.intakeMaxHealth);
    // One sever per side clears this phase. The remaining stump can still attack but is no longer required.
    const cutHealth = (a: ArmInternal) => a.severCount || a.visualState === 'dead' || this.phase === 'open_lid'
      ? 0 : Math.max(0, this.config.armSeverDamageThreshold - a.poolSinceLastSever);
    const left = cutHealth(this.arms.L), right = cutHealth(this.arms.R);
    const p2Frac = (left + right) / (2 * this.config.armSeverDamageThreshold);
    const brakeFrac = this.brakes.reduce((sum, b) => sum + b.health / b.maxHealth, 0) / 2;
    const p3Frac = this.coreHealth / this.config.coreMaxHealth;
    const overallProgress =
      this.phase === 'dead'
        ? 0
        : this.phase === 'dormant'
          ? 1
          : clamp((p1Frac + p2Frac + 0.4 * brakeFrac + 0.6 * p3Frac) / 3, 0, 1);

    return {
      bossId: this.bossId,
      label: this.config.label,
      phase: this.phase,
      active: this.phase !== 'dormant' && this.phase !== 'dead',
      overallProgress,
      intakesBroken,
      intakesTotal: 3,
      scabPlates: this.getScabPlateCount(),
      maxScabPlates: this.config.maxScabPlates,
      intakeDamageReduction: this.getScabPlateDamageReduction(),
      arms: {
        L: {
          state: this.arms.L.visualState,
          cutHealth: left,
          health: this.arms.L.health,
          maxHealth: this.arms.L.maxHealth,
          activeSegments: this.arms.L.activeSegments,
        },
        R: {
          state: this.arms.R.visualState,
          cutHealth: right,
          health: this.arms.R.health,
          maxHealth: this.arms.R.maxHealth,
          activeSegments: this.arms.R.activeSegments,
        },
      },
      visorGlitchLevel: this.visorGlitchLevel,
      crown: this.crownState,
      core: this.coreState,
      coreHealth: this.coreHealth,
      coreMaxHealth: this.config.coreMaxHealth,
      lid: this.lidState,
      brakesDestroyed,
      brakesTotal: 2,
      boreAirstrikeUnlocked: this.boreAirstrikeUnlocked,
      airstrikesLanded: this.airstrikesLanded,
      airstrikesRequired: this.config.airstrikesRequired,
      moonlightActive: this.moonlightActive,
    };
  }

  // ---- Internal Phase 1 Logic ------------------------------------------------------------------------------------

  private stepPhase1Receiving(dt: number): void {
    // Wait until wake's `first_gape` has opened the first intake before cycling the rest.
    const waking = this.columnTrack?.move === 'wake' && !this.columnTrack.firedMarks.has('first_gape');
    if (waking) return;

    let openCount = 0;
    for (const intake of this.intakes) {
      if (intake.state === 'gaping' || intake.track?.move === 'intake_gape') openCount++;
    }

    for (const intake of this.intakes) {
      if (intake.state === 'broken') {
        this.stepIntakeTrack(intake, dt);
        continue;
      }

      if (intake.track) {
        this.stepIntakeTrack(intake, dt);
      }

      if (intake.state === 'shut' && !intake.track) {
        intake.cycleTimer -= dt;
        if (intake.cycleTimer <= 0 && openCount < this.config.maxSimultaneousOpenIntakes) {
          this.openIntake(intake.index);
          openCount++;
        }
      } else if (intake.state === 'gaping') {
        intake.cycleTimer -= dt;
        this.pullCorpsesIntoIntake(intake, dt);
        if (intake.state === 'gaping' && intake.cycleTimer <= 0) {
          // Close if not fed during draw window
          intake.state = 'shut';
          intake.track = null;
          intake.cycleTimer = this.config.intakeShutDuration;
        }
      }
    }
  }

  private stepIntakeTrack(intake: IntakeInternal, dt: number): void {
    const track = intake.track;
    if (!track) return;
    const finished = advanceTrack(track, dt, (mark, elapsed) => {
      this.emitMark({
        channel: `intake_${intake.index + 1}`,
        move: track.move,
        mark,
        elapsed,
        intakeIndex: intake.index,
      });

      if (track.move === 'intake_gape' && mark === 'open') {
        intake.state = 'gaping';
        intake.cycleTimer = this.config.intakeDrawDuration;
      } else if (track.move === 'intake_swallow' && mark === 'eaten') {
        this.applyCorpseSwallowEffects(intake);
      } else if (track.move === 'intake_swallow' && mark === 'shut') {
        if (intake.state !== 'broken') {
          intake.state = 'shut';
          intake.cycleTimer = this.config.intakeShutDuration;
        }
      } else if (track.move === 'intake_choke' && mark === 'blow') {
        this.applyBomberChokeBlow(intake);
      } else if (track.move === 'intake_break' && mark === 'broken') {
        this.emitVfx('intake_broken_burst', intake.mawPosition, { intakeIndex: intake.index });
      }
    });

    if (finished) {
      if (track.move === 'intake_gape') {
        intake.state = 'gaping';
        intake.track = startTrack('intake_draw', REMAINDER_TIMING.intake_draw);
        this.emitMove({ move: 'intake_draw', intakeIndex: intake.index });
      } else if (track.move === 'intake_swallow') {
        if (intake.state !== 'broken') {
          intake.state = 'shut';
          intake.cycleTimer = this.config.intakeShutDuration;
        }
        intake.track = null;
      } else if (track.move === 'intake_choke') {
        if (intake.state !== 'broken') {
          intake.state = 'shut';
          intake.cycleTimer = this.config.intakeShutDuration * 0.7;
        }
        intake.track = null;
      } else if (track.move === 'intake_break') {
        intake.track = null;
      }
    }
  }

  private pullCorpsesIntoIntake(intake: IntakeInternal, dt: number): void {
    for (const corpse of this.corpses.values()) {
      if (corpse.consumed || corpse.burned || corpse.gibbed || corpse.heldByArm !== null) continue;
      const dx = intake.mawPosition.x - corpse.position.x;
      const dz = intake.mawPosition.z - corpse.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist > this.config.suctionRadius) continue;

      if (dist <= this.config.swallowRadius) {
        if (corpse.isBomber && corpse.bomberTankIntact) {
          this.feedBomberTank(intake.index, corpse.id);
        } else {
          this.feedCorpse(intake.index, corpse.id);
        }
        return; // Intake is now chewing or choked
      }

      const stepDist = Math.min(dist, this.config.suctionSpeed * dt);
      corpse.position.x += (dx / dist) * stepDist;
      corpse.position.z += (dz / dist) * stepDist;
    }
  }

  private applyCorpseSwallowEffects(intake: IntakeInternal): void {
    if (intake.state === 'broken') return;
    const before = intake.health;
    intake.health = Math.min(intake.maxHealth, intake.health + this.config.corpseHealAmount);
    const healed = intake.health - before;
    const grownIndex = this.growNextScabPlate();
    const totalPlates = this.getScabPlateCount();
    this.emitVfx('intake_swallow_bulge', intake.mawPosition, { intakeIndex: intake.index, healed, grownIndex });
    this.callbacks.onIntakeSwallow?.(intake.index, intake.pendingCorpseId, healed, totalPlates);
    intake.pendingCorpseId = null;
  }

  private applyBomberChokeBlow(intake: IntakeInternal): void {
    if (intake.state === 'broken') return;
    const chokeDamage = this.config.intakeMaxHealth * this.config.bomberChokeDamageFrac;
    intake.health = Math.max(0, intake.health - chokeDamage);
    const stripped = this.stripScabPlates(this.config.bomberChokePlatesStripped);

    this.emitAudio('remainder_intake_choke_blow', intake.mawPosition);
    this.emitVfx('intake_choke_explosion', intake.mawPosition, {
      intakeIndex: intake.index,
      damage: chokeDamage,
      platesStripped: stripped,
    });
    this.callbacks.onBomberChokeBlow?.(intake.index, intake.mawPosition.clone(), chokeDamage, stripped);
    intake.pendingCorpseId = null;

    if (intake.health <= 0) {
      this.breakIntake(intake);
    }
  }

  private breakIntake(intake: IntakeInternal): void {
    if (intake.state === 'broken') return;
    intake.state = 'broken';
    intake.health = 0;
    intake.track = startTrack('intake_break', REMAINDER_TIMING.intake_break);
    this.emitMove({ move: 'intake_break', intakeIndex: intake.index });
    this.emitAudio('remainder_intake_break', intake.mawPosition);

    const brokenCount = this.intakes.filter((i) => i.state === 'broken').length;
    this.callbacks.onIntakeBroken?.(intake.index, brokenCount, intake.mawPosition.clone());

    if (brokenCount === 3) {
      this.emitSignal(SUMP_SIGNALS.remainderIntakesDown);
      this.enterPhase2Arrears();
    }
  }

  private growNextScabPlate(): number | null {
    const next = this.plates.find((p) => !p.grown);
    if (!next) return null;
    next.grown = true;
    next.health = this.config.plateMaxHealth;
    this.emitMove({ move: 'plate_grow', plateIndex: next.index });
    this.callbacks.onPlateChange?.(next.index, true, this.getScabPlateCount());
    return next.index;
  }

  private shedScabPlate(plateIndex: number): boolean {
    const plate = this.plates[plateIndex];
    if (!plate || !plate.grown) return false;
    plate.grown = false;
    plate.health = 0;
    this.emitMove({ move: 'plate_shed', plateIndex });
    this.emitVfx('plate_shed', plate.position, { plateIndex });
    this.callbacks.onPlateChange?.(plateIndex, false, this.getScabPlateCount());
    return true;
  }

  private stripScabPlates(count: number): number {
    let stripped = 0;
    // Strip from top-most grown plate downward
    for (let i = this.plates.length - 1; i >= 0 && stripped < count; i--) {
      if (this.plates[i]!.grown) {
        this.shedScabPlate(i);
        stripped++;
      }
    }
    return stripped;
  }

  // ---- Internal Phase 2 Logic ------------------------------------------------------------------------------------

  private enterPhase2Arrears(): void {
    this.transitionPhase('arrears');
    this.triggerVisorGlitch(1);

    // Unfurl both 18 m Corpse-Rope Arms
    for (const side of ['L', 'R'] as const) {
      const arm = this.arms[side];
      arm.visualState = 'whole';
      this.startArmAction(arm, 'arm_emerge');
      this.emitAudio('remainder_arm_emerge', this.computeArmSegmentPosition(arm, 0));
    }
  }

  private stepPhase2Arrears(dt: number): void {
    for (const side of ['L', 'R'] as const) {
      const arm = this.arms[side];
      if (arm.slamVulnerableLeft > 0) {
        arm.slamVulnerableLeft = Math.max(0, arm.slamVulnerableLeft - dt);
      }

      if (arm.track) {
        this.stepArmTrack(arm, dt);
      }

      if (arm.visualState === 'dead' || arm.action !== 'arm_idle') continue;

      arm.attackCooldown -= dt;
      if (arm.attackCooldown <= 0) {
        this.chooseNextArmAttack(arm);
      }
    }
  }

  private chooseNextArmAttack(arm: ArmInternal): void {
    const player = this.lastPlayerPos;
    const playerRadial = Math.hypot(player.x - this.columnPos.x, player.z - this.columnPos.z);

    // 1. If player climbed to the Terrace Ring, scrape them off with `arm_rake`.
    if (player.y >= TERRACE.y * 0.5 || (player.y >= 3.5 && playerRadial >= TERRACE.innerR - 4)) {
      arm.attackTarget.copy(player);
      this.startArmAction(arm, 'arm_rake', { target: arm.attackTarget.clone() });
      return;
    }

    // 2. Otherwise cycle cleanly through low sweep, targeted slam, and corpse grab -> fling.
    const cycleSlot = arm.nextCycleIndex % 3;
    arm.nextCycleIndex++;

    if (cycleSlot === 2) {
      const grabbable = this.findGrabbableCorpse(arm);
      if (grabbable) {
        arm.heldCorpseId = grabbable.id;
        grabbable.heldByArm = arm.side;
        arm.attackTarget.copy(grabbable.position);
        this.startArmAction(arm, 'arm_grab_corpse', { target: grabbable.position.clone() });
        return;
      }
    }

    if (cycleSlot === 0) {
      // Aim sweep centered on player's current bearing
      arm.sweepCenterBearingRad = Math.atan2(player.x - this.columnPos.x, -(player.z - this.columnPos.z));
      this.startArmAction(arm, 'arm_sweep_low');
    } else {
      arm.attackTarget.copy(player);
      this.startArmAction(arm, 'arm_slam', { target: arm.attackTarget.clone() });
    }
  }

  private stepArmTrack(arm: ArmInternal, dt: number): void {
    const track = arm.track;
    if (!track) return;

    const finished = advanceTrack(track, dt, (mark, elapsed) => {
      this.emitMark({
        channel: `arm_${arm.side}`,
        move: track.move,
        mark,
        elapsed,
        side: arm.side,
      });

      if (track.move === 'arm_emerge' && mark === 'free') {
        this.emitVfx('arm_uncoiled', this.computeArmSegmentPosition(arm, arm.activeSegments - 1), { side: arm.side });
      } else if (track.move === 'arm_sweep_low' && mark === 'sweep_start') {
        arm.sweepActive = true;
        this.emitAudio('remainder_arm_sweep', this.columnPos);
        this.callbacks.onArmSweepActive?.(
          arm.side,
          arm.sweepCenterBearingRad,
          this.config.armSweepArcDeg * DEG,
          this.getArmFloorReach(arm),
        );
      } else if (track.move === 'arm_sweep_low' && mark === 'sweep_end') {
        arm.sweepActive = false;
      } else if (track.move === 'arm_slam' && mark === 'impact') {
        arm.slamVulnerableLeft = this.config.armSlamVulnerabilityWindow;
        this.emitAudio('remainder_arm_slam_impact', arm.attackTarget);
        this.emitVfx('arm_slam_impact', arm.attackTarget, { side: arm.side });
        this.callbacks.onArmSlamImpact?.(arm.side, arm.attackTarget.clone(), this.config.armSlamVulnerabilityWindow);
      } else if (track.move === 'arm_rake' && mark === 'hit') {
        this.emitAudio('remainder_arm_rake', arm.attackTarget);
        this.emitVfx('arm_rake_sparks', arm.attackTarget, { side: arm.side });
        this.callbacks.onArmRakeHit?.(arm.side, arm.attackTarget.clone());
      } else if (track.move === 'arm_grab_corpse' && mark === 'grab') {
        this.emitAudio('remainder_arm_grab', arm.attackTarget);
      } else if (track.move === 'arm_fling' && mark === 'release') {
        const origin = this.computeArmSegmentPosition(arm, Math.max(0, arm.activeSegments - 1));
        const corpseId = arm.heldCorpseId;
        if (corpseId) {
          const rec = this.corpses.get(corpseId);
          if (rec) {
            rec.consumed = true;
            rec.heldByArm = null;
          }
          arm.heldCorpseId = null;
        }
        this.emitAudio('remainder_arm_fling', origin);
        this.callbacks.onCorpseFlung?.(arm.side, origin, this.lastPlayerPos.clone(), corpseId);
      } else if (track.move === 'arm_sever' && mark === 'cut') {
        this.emitAudio('remainder_arm_sever', this.computeArmSegmentPosition(arm, Math.max(0, arm.activeSegments - 1)));
      } else if (track.move === 'arm_brace_lid' && mark === 'braced') {
        this.playLidMove('lid_shudder');
        this.emitAudio('remainder_lid_brace', this.lidPos);
      } else if (track.move === 'lid_lost' && mark === 'falls') {
        arm.isBracingLid = false;
        arm.visualState = 'dead';
        this.emitVfx('bracing_arm_drop', this.lidPos, { side: arm.side });
      }
    });

    if (finished) {
      arm.sweepActive = false;
      if (track.move === 'arm_grab_corpse' && arm.visualState !== 'dead') {
        // Chain directly into `arm_fling`
        arm.attackTarget.copy(this.lastPlayerPos);
        this.startArmAction(arm, 'arm_fling', { target: arm.attackTarget.clone() });
      } else if (track.move === 'arm_brace_lid') {
        arm.action = 'arm_brace_hold';
        arm.track = startTrack('arm_brace_hold', REMAINDER_TIMING.arm_brace_hold);
        this.emitMove({ move: 'arm_brace_hold', side: arm.side });
      } else if (track.move === 'arm_die' || track.move === 'lid_lost') {
        arm.track = null;
      } else if (arm.visualState !== 'dead') {
        arm.action = 'arm_idle';
        arm.track = startTrack('arm_idle', REMAINDER_TIMING.arm_idle);
        arm.attackCooldown =
          track.move === 'arm_emerge'
            ? arm.side === 'L'
              ? 0.6
              : 2.1
            : this.config.armAttackCooldown;
        this.emitMove({ move: 'arm_idle', side: arm.side });
      }
    }
  }

  private startArmAction(
    arm: ArmInternal,
    move: Exclude<ArmActionKind, 'folded'>,
    extra?: { segment?: number; target?: THREE.Vector3 },
  ): void {
    arm.action = move;
    arm.sweepActive = false;
    arm.track = startTrack(move, REMAINDER_TIMING[move]);
    this.emitMove({
      move,
      side: arm.side,
      ...(extra?.segment !== undefined ? { segment: extra.segment } : {}),
      ...(extra?.target ? { target: extra.target } : {}),
    });
  }

  private findHighestDamagedSegment(arm: ArmInternal): number {
    let bestSeg = Math.max(0, arm.activeSegments - 1);
    let bestDmg = -1;
    for (let i = 0; i < arm.activeSegments; i++) {
      const dmg = arm.segmentDamage[i]!;
      if (dmg > bestDmg) {
        bestDmg = dmg;
        bestSeg = i;
      }
    }
    return bestSeg;
  }

  private executeArmSever(arm: ArmInternal, cutSeg: number): ArmSeverEvent {
    const prevActive = arm.activeSegments;
    const droppedSegments: number[] = [];
    const tailWorldPositions: THREE.Vector3[] = [];
    for (let s = cutSeg; s < prevActive; s++) {
      droppedSegments.push(s);
      tailWorldPositions.push(this.computeArmSegmentPosition(arm, s));
      arm.segmentDamage[s] = 0;
    }

    const cutWorldPos = this.computeArmSegmentPosition(arm, cutSeg);
    arm.activeSegments = cutSeg;
    arm.poolSinceLastSever = 0;
    arm.severCount++;
    arm.severHistory.push(cutSeg);
    arm.sweepActive = false;

    // Release any corpse held by the severed tip
    if (arm.heldCorpseId) {
      const rec = this.corpses.get(arm.heldCorpseId);
      if (rec) rec.heldByArm = null;
      arm.heldCorpseId = null;
    }

    if (arm.activeSegments > 0) {
      const clampedStump = clamp(arm.activeSegments, 1, 11) as 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11;
      arm.visualState = `cut_${clampedStump}`;
      this.startArmAction(arm, 'arm_sever', { segment: cutSeg });
    }

    const event: ArmSeverEvent = {
      side: arm.side,
      cutSegment: cutSeg,
      remainingSegments: arm.activeSegments,
      droppedSegments,
      cutWorldPos,
      tailWorldPositions,
      settleSeconds: this.config.armTailSettleSeconds,
    };

    this.emitVfx('arm_sever_burst', cutWorldPos, { side: arm.side, cutSegment: cutSeg, droppedSegments });
    this.callbacks.onArmSever?.(event);

    // First arm sever spikes golden visor glitch to Level 2
    if (this.visorGlitchLevel < 2) {
      this.triggerVisorGlitch(2);
    }

    return event;
  }

  private killArm(arm: ArmInternal): void {
    if (arm.visualState === 'dead') return;
    arm.visualState = 'dead';
    arm.health = 0;
    arm.sweepActive = false;
    arm.slamVulnerableLeft = 0;
    if (arm.heldCorpseId) {
      const rec = this.corpses.get(arm.heldCorpseId);
      if (rec) rec.heldByArm = null;
      arm.heldCorpseId = null;
    }
    this.startArmAction(arm, 'arm_die');
    this.emitAudio('remainder_arm_die', this.computeArmSegmentPosition(arm, 0));
    this.callbacks.onArmDie?.(arm.side);

    if (this.visorGlitchLevel < 2) {
      this.triggerVisorGlitch(2);
    }
  }

  private checkPhase2Completion(): void {
    if (this.phase !== 'arrears') return;
    const L = this.arms.L;
    const R = this.arms.R;
    const lDead = L.visualState === 'dead';
    const rDead = R.visualState === 'dead';
    const bothDead = lDead && rDead;
    const bothSevered = L.severCount > 0 && R.severCount > 0;
    const oneDeadOtherLow =
      (lDead && (R.health / R.maxHealth <= this.config.phase3SurvivingArmHpFrac || R.severCount > 0)) ||
      (rDead && (L.health / L.maxHealth <= this.config.phase3SurvivingArmHpFrac || L.severCount > 0));

    if (bothDead || bothSevered || oneDeadOtherLow) {
      this.emitSignal(SUMP_SIGNALS.remainderArmsDown);
      this.enterPhase3OpenLid();
    }
  }

  private triggerVisorGlitch(level: 1 | 2): void {
    if (level <= this.visorGlitchLevel) return;
    this.visorGlitchLevel = level;
    this.callbacks.onVisorGlitch?.(level);
    this.callbacks.onDirectorCall?.(SUMP_CALLS.visorInterferencePulse, { level });
  }

  private findGrabbableCorpse(arm: ArmInternal): RemainderCorpseRecord | null {
    const reach = this.getArmFloorReach(arm) + 2.0;
    for (const rec of this.corpses.values()) {
      if (rec.consumed || rec.burned || rec.gibbed || rec.heldByArm !== null) continue;
      const d = Math.hypot(rec.position.x - this.columnPos.x, rec.position.z - this.columnPos.z);
      if (d <= reach) return rec;
    }
    return null;
  }

  private getArmFloorReach(arm: ArmInternal): number {
    if (arm.visualState === 'dead' || arm.activeSegments <= 0) return 0;
    return this.config.armFloorMaxReach * (arm.activeSegments / this.config.armSegments);
  }

  private computeArmSegmentPosition(arm: ArmInternal, segmentIndex: number): THREE.Vector3 {
    if (this.animSink?.armJoint) {
      const a = this.animSink.armJoint(arm.side, segmentIndex, new THREE.Vector3());
      const b = this.animSink.armJoint(arm.side, segmentIndex + 1, new THREE.Vector3());
      return a.add(b).multiplyScalar(0.5).add(this.columnPos);
    }

    const rootLocal = onBearing(arm.baseBearing, this.config.armRootRadialOffset, this.config.armRootY);
    const root = new THREE.Vector3(
      this.columnPos.x + rootLocal[0],
      this.columnPos.y + rootLocal[1],
      this.columnPos.z + rootLocal[2],
    );
    const t = (segmentIndex + 0.5) / this.config.armSegments;

    if (arm.isBracingLid) {
      // Shoots straight up from davit (14 m) to Bore Lid underside (30 m)
      return new THREE.Vector3(
        root.x * (1 - t * 0.4),
        this.config.armRootY + t * (LID.y - this.config.armRootY),
        root.z * (1 - t * 0.4),
      );
    }

    // Sweeping or resting out toward floor radius
    const radialAngle = arm.sweepActive ? arm.sweepCenterBearingRad : arm.baseBearing * DEG;
    const outward = this.config.armFloorMaxReach * t;
    const y = arm.slamVulnerableLeft > 0 && segmentIndex >= arm.activeSegments - 3
      ? 0.5
      : Math.max(0.6, this.config.armRootY * (1 - t * 0.88));
    return new THREE.Vector3(
      this.columnPos.x + Math.sin(radialAngle) * (this.config.armRootRadialOffset + outward * 0.78),
      this.columnPos.y + y,
      this.columnPos.z - Math.cos(radialAngle) * (this.config.armRootRadialOffset + outward * 0.78),
    );
  }

  // ---- Internal Phase 3 Logic ------------------------------------------------------------------------------------

  private enterPhase3OpenLid(): void {
    this.transitionPhase('open_lid');

    // Choose surviving arm (or regenerate a brace tendril if both arms died) to brace the 30 m Bore Lid.
    const L = this.arms.L;
    const R = this.arms.R;
    let bracer: ArmInternal;
    if (L.visualState !== 'dead' && (R.visualState === 'dead' || L.health >= R.health)) {
      bracer = L;
      if (R.visualState !== 'dead') this.killArm(R);
    } else if (R.visualState !== 'dead') {
      bracer = R;
      if (L.visualState !== 'dead') this.killArm(L);
    } else {
      bracer = R;
      bracer.regeneratedTendril = true;
      bracer.visualState = 'whole';
      bracer.activeSegments = this.config.armSegments;
      bracer.health = Math.round(this.config.armMaxHealth * 0.25);
    }

    // If the surviving bracer was severed short in Phase 2, regrow it to full 12 segments so it reaches the 30 m Bore Lid.
    if (bracer.activeSegments < this.config.armSegments) {
      bracer.visualState = 'whole';
      bracer.activeSegments = this.config.armSegments;
    }

    bracer.isBracingLid = true;
    bracer.sweepActive = false;
    bracer.slamVulnerableLeft = 0;
    this.startArmAction(bracer, 'arm_brace_lid');

    // Peel crown flaps back to expose the Seraphim-gold Core
    this.crownTrack = startTrack('core_expose', REMAINDER_TIMING.core_expose);
    this.emitMove({ move: 'core_expose' });
    this.emitAudio('remainder_core_expose', this.corePos);

    // Activate both Lid Brake Housings (`lid_brake_1`, `lid_brake_2`)
    for (const brake of this.brakes) {
      brake.state = 'active';
      this.playLidMove('brake_strain', brake.index);
    }
    this.lidShudderTimer = this.config.lidShudderInterval;
  }

  private stepPhase3OpenLid(dt: number): void {
    for (const side of ['L', 'R'] as const) {
      const arm = this.arms[side];
      if (arm.track) {
        this.stepArmTrack(arm, dt);
      }
    }

    if (this.lidState === 'closed' || this.lidState === 'half') {
      this.lidShudderTimer -= dt;
      if (this.lidShudderTimer <= 0) {
        this.lidShudderTimer = this.config.lidShudderInterval;
        this.playLidMove('lid_shudder');
      }
    }
  }

  private getBracingArm(): ArmInternal | null {
    if (this.arms.L.isBracingLid) return this.arms.L;
    if (this.arms.R.isBracingLid) return this.arms.R;
    return null;
  }

  private refreshCoreVisualState(): void {
    const hpFrac = this.coreHealth / this.config.coreMaxHealth;
    let byHp: CoreState;
    if (this.coreHealth <= 0) byHp = 'burst';
    else if (hpFrac <= 1 / 3 + 1e-4) byHp = 'cracked_2';
    else if (hpFrac <= 2 / 3 + 1e-4) byHp = 'cracked_1';
    else byHp = 'caged';

    const order: readonly CoreState[] = ['caged', 'cracked_1', 'cracked_2', 'burst'];
    const byStrikes = order[Math.min(3, this.airstrikesLanded)]!;
    this.coreState = order[Math.max(order.indexOf(byHp), order.indexOf(byStrikes))]!;
  }

  private burstCoreAndDie(): void {
    if (this.phase === 'dead') return;
    this.coreHealth = 0;
    this.coreState = 'burst';
    this.transitionPhase('dead');

    // Every remaining limb goes slack; start `death_slough` (6.0 s) leaving dark steel column standing
    this.playColumnMove('death_slough');
    this.emitAudio('remainder_death_slough', this.columnPos);
    this.emitVfx('core_burst', this.corePos);
    this.emitSignal(SUMP_SIGNALS.remainderDead);
  }

  // ---- Shared Track Steppers & Event Emitters --------------------------------------------------------------------

  private stepColumnTrack(dt: number): void {
    const track = this.columnTrack;
    if (!track) return;
    const finished = advanceTrack(track, dt, (mark, elapsed) => {
      this.emitMark({ channel: 'column', move: track.move, mark, elapsed });

      if (track.move === 'wake' && mark === 'first_gape') {
        this.openIntake(0);
      } else if (track.move === 'death_slough' && mark === 'core_dark') {
        this.coreLit = false;
        this.emitVfx('core_extinguished', this.corePos);
      } else if (track.move === 'death_slough' && mark === 'still') {
        this.biomassSloughed = true;
        this.steelColumnStanding = true;
        this.emitVfx('biomass_sloughed_still', this.columnPos);
      }
    });

    if (finished) {
      if (track.move === 'wake') {
        this.playColumnMove('idle_breathe');
      } else if (track.move === 'death_slough') {
        this.columnTrack = null;
        this.deathSloughFinished = true;
        this.callbacks.onDeathSloughComplete?.(this.columnPos.clone());
      } else {
        this.columnTrack = null;
      }
    }
  }

  private stepCrownTrack(dt: number): void {
    const track = this.crownTrack;
    if (!track) return;
    const finished = advanceTrack(track, dt, (mark, elapsed) => {
      this.emitMark({ channel: 'crown', move: track.move, mark, elapsed });
      if (track.move === 'core_expose' && mark === 'open') {
        this.crownState = 'open';
        this.emitVfx('core_gold_light_shaft', this.corePos);
      }
    });
    if (finished) {
      this.crownState = 'open';
      this.crownTrack = null;
    }
  }

  private stepLidAndBrakeTracks(dt: number): void {
    for (const brake of this.brakes) {
      if (!brake.track) continue;
      const finished = advanceTrack(brake.track, dt, (mark, elapsed) => {
        this.emitMark({
          channel: `brake_${brake.index + 1}`,
          move: brake.track!.move,
          mark,
          elapsed,
          brakeIndex: brake.index,
        });
      });
      if (finished) brake.track = null;
    }

    const lidTrack = this.lidTrack;
    if (!lidTrack) return;
    const finished = advanceTrack(lidTrack, dt, (mark, elapsed) => {
      this.emitMark({ channel: 'lid', move: lidTrack.move, mark, elapsed });
      if (lidTrack.move === 'lid_open' && mark === 'open') {
        this.lidState = 'open';
        this.moonlightActive = true;
        this.boreAirstrikeUnlocked = true;
        this.emitVfx('bore_moonlight_flood', this.lidPos);
        this.emitAudio('remainder_lid_open_complete', this.lidPos);
        this.callbacks.onLidOpened?.(this.lidPos.clone());
        this.emitSignal(SUMP_SIGNALS.lidOpened);
      }
    });
    if (finished) {
      this.lidTrack = null;
    }
  }

  private stepAirstrikeTrack(dt: number): void {
    const track = this.airstrikeTrack;
    if (!track) return;
    const strikeNum = this.activeAirstrikeNumber!;
    const finished = advanceTrack(track, dt, (mark, elapsed) => {
      this.emitMark({
        channel: 'airstrike',
        move: track.move,
        mark,
        elapsed,
        strikeNumber: strikeNum,
      });

      if (track.move === 'airstrike_hit' && mark === 'impact') {
        this.airstrikesLanded = Math.min(this.config.airstrikesRequired, this.airstrikesLanded + 1);
        const strikeDamage = this.config.coreMaxHealth / this.config.airstrikesRequired;
        this.coreHealth = Math.max(0, this.coreHealth - strikeDamage);
        this.refreshCoreVisualState();

        this.emitAudio('bore_airstrike_impact', this.corePos);
        this.emitVfx('bore_airstrike_blast', this.corePos, {
          strikeNumber: strikeNum,
          coreState: this.coreState,
        });
        this.callbacks.onBoreAirstrikeImpact?.(strikeNum, this.corePos.clone(), this.coreState, this.coreHealth);

        if (this.airstrikesLanded >= this.config.airstrikesRequired || this.coreHealth <= 0) {
          this.burstCoreAndDie();
        }
      }
    });

    if (finished) {
      this.airstrikeTrack = null;
      this.activeAirstrikeNumber = null;
    }
  }

  private transitionPhase(next: RemainderPhase): void {
    const prev = this.phase;
    if (prev === next) return;
    this.phase = next;
    this.callbacks.onPhaseChange?.(next, prev);
  }

  private playColumnMove(move: RemainderMove): void {
    this.columnTrack = startTrack(move, REMAINDER_TIMING[move]);
    this.emitMove({ move });
  }

  private playLidMove(move: LidMove, brakeIndex?: BrakeIndex): void {
    this.animSink?.playLid?.(move, brakeIndex !== undefined ? { brakeIndex } : undefined);
    this.callbacks.onLidMove?.(move, brakeIndex);
  }

  private emitMove(payload: RemainderMovePayload): void {
    const { move, ...rest } = payload;
    this.animSink?.play(move, rest);
    this.callbacks.onMove?.(payload);
  }

  private emitMark(event: RemainderMarkEvent): void {
    this.callbacks.onMark?.(event);
  }

  private emitSignal(signal: SumpSignalName): void {
    this.callbacks.onSignal?.(signal);
  }

  private emitAudio(cue: string, pos?: THREE.Vector3): void {
    this.callbacks.onAudio?.(cue, pos?.clone());
  }

  private emitVfx(effect: string, pos: THREE.Vector3, extra?: Record<string, unknown>): void {
    this.callbacks.onVfx?.(effect, pos.clone(), extra);
  }

  private syncSinkState(): void {
    this.animSink?.syncState?.(this.getModelState());
  }
}

export { HANG, LID, POTS, REMAINDER };
