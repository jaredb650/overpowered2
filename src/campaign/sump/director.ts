/**
 * Unified Runtime Director for Campaign Mission 8 — The Sump (`Form 7743-R`).
 *
 * Mirrors `CrossfireDirector` (`src/campaign/crossfire/director.ts`) and coordinates all
 * 4 chained Sump maps (`sump_rim`, `sump_works`, `sump_deep`, `sump_kettle`) through a single
 * lifecycle (`ensureBuilt`, `call`, `update`, `clear`, `reset`):
 *
 *  - Part 1 (`sump_rim`): Friendly TIAMAT sector leash, 45 m Juggernaut #2 rip cue
 *    (`sump:tiamat_rip_done`), Haul Ramp overlook farewell, Slurry Trench boundary guard,
 *    and handoff curtain to `sump_works`.
 *  - Part 2 (`sump_works`): Depth darkness progression, Batch 7712-Ø "The Misprint" 3-winch boss
 *    (`sump:misprint_down`, 8 -> 6 Bailiffs on first tether sling), Section 9 live `{kills}` &
 *    `{limbs}` Vat Gallery stat injection, Drop Shaft Bailiff fall (6 -> 5), and handoff to `sump_deep`.
 *  - Part 3 (`sump_deep`): Flare Line tallow fire spill (5 -> 3, `tallowFireRoar`, firelight pulse),
 *    8-lamp sequential Tallow blackout (`lampBreakerSnap` x8, drop to `'pitch'` + `'flicker_40'`),
 *    Tallow ceiling hoist (3 -> 0), Press Hall Damaged Titan drop (`sump:titan_down`), and handoff
 *    to `sump_kettle`.
 *  - Part 4 (`sump_kettle`): 3-phase Remainder boss (`sump:remainder_intakes_down`,
 *    `sump:remainder_arms_down`, `sump:lid_opened`, `sump:remainder_dead`), Bore airstrikes,
 *    Phase 2 tag-peel interference pulses, Section 19 ORION-0 -> Seraphim visor hijack & 48-city
 *    Brine hologram wall, Section 20 Council carrier slam (`seraphimSeeded = true`,
 *    `uncompliant = false`, `sump:seraphim_hack_done`), Packmule Bore extraction, TIAMAT Rim
 *    flyby wave, and mission completion.
 *
 * 100% safe in headless Node / Vitest environments (guards `window`, `document`, WebGL/scene,
 * `AudioContext`, and optional player/camera references).
 */
import * as THREE from 'three';
import type { Ally } from '../../allies/ally';
import { catchBailiff, type BlackoutHoist } from './blackout';
import { Losses } from './losses';
import type { TiamatAlly } from '../../allies/tiamat/controller';
import type { Ctx } from '../../core/contracts';
import type { KillEvent } from '../../core/gameplay';
import { SumpTargets } from './bosses/targets';
import { KettleFight } from './bosses/remainder/live';
import { LipFilm } from './bosses/lip/film';
import { mountLipBoss } from './bosses/lip/live';
import { mountMisprint } from './bosses/misprint/live';
import { onExtractionRamp, SumpExtraction } from './extraction';
import { mountPressTitan } from './bosses/titan/live';
import type { Enemy } from '../../enemies/Enemy';
import {
  bindTallowKit,
  createBoreLid,
  createCrackedNewsMonitor,
  createLidBrake,
  createMisprintWinch,
  createTallowLamp,
  type BoreLid,
  type LidBrake,
  type MisprintWinch,
  type NewsMonitor,
  type TallowLamp,
} from '../../world/kit/tallowKit';
import {
  CEIL as DEEP_CEIL,
  LV as DEEP_LV,
  PRESS,
  SUMP_DEEP_ANCHORS,
  TALLOW_LAMP_ORDER,
} from '../../world/map/sumpDeep/plan';
import {
  EXFIL_PATH,
  LID,
  SUMP_KETTLE_ANCHORS,
} from '../../world/map/sumpKettle/plan';
import {
  BREACH_VATS,
  HANG as WORKS_HANG,
  LV as WORKS_LV,
  SUMP_WORKS_ANCHORS,
  WINCHES,
} from '../../world/map/sumpWorks/plan';
import { ROADS as RIM_ROADS, SLURRY_TRENCH } from '../../world/map/sumpRim/plan';
import { AiVehicleFleet } from '../../vehicles/drive/aiDriver';
import { floors } from '../doors';
import type { CampaignHud } from '../hud';
import type { MissionRunner } from '../runner';
import type { CarriedTally, MissionResult } from '../events';
import type { RunReport } from '../../ui/runreport';
import {
  MisprintBossController,
  type MisprintControllerOptions,
} from './bosses/misprint/controller';
import {
  createMisprintCableRig,
  MISPRINT_CABLE_ANCHORS,
  type MisprintCableRig,
} from './bosses/misprint/model';
import {
  RemainderBossController,
  type RemainderConfig,
} from './bosses/remainder/controller';
import {
  createRemainderModel,
  type RemainderModel,
} from './bosses/remainder/model';
import {
  advanceSumpPart,
  completeSumpMission,
  createInitialSumpChainState,
  getVatStatsBand,
  loadSumpChain,
  markSeraphimSeeded,
  recordSumpKill,
  recordSumpLimbSever,
  resolveSumpPartIndex,
  setSumpBailiffsAlive,
  startSumpChain,
  SUMP_INITIAL_BAILIFFS,
  transitionToSumpPart,
  type SumpAdvanceTarget,
  type SumpCarrySnapshot,
  type SumpChainState,
  type SumpPartIndex,
  type SumpTransitionOptions,
  type VatStatsBand,
} from './chain';
import {
  DEFAULT_LAMP_SNAP_CADENCE,
  SUMP_DARKNESS_PRESETS,
  SUMP_MAP_DEPTH_BOUNDS,
  SumpDepthDarkController,
  TALLOW_LAMP_IDS,
  type SumpDarknessGrade,
  type SumpDepthDarkOptions,
} from './depthDark';
import {
  DamagedTitanController,
  type DamagedTitanConfig,
} from './enemies/variants';
import {
  MISPRINT_WINCHES,
  SUMP_ANCHORS,
  SUMP_CALLS,
  SUMP_EXTRA_CALLS,
  SUMP_MAPS,
  SUMP_MISSIONS,
  SUMP_POWER,
  SUMP_SECTIONS,
  SUMP_SIGNALS,
  type MisprintWinchKind,
  type SumpMapId,
} from './ids';
import {
  SumpVisorController,
  type SumpVisorControllerOptions,
} from './seraphim/visorHijack';
import { SumpSfx, type SumpSfxOptions } from './sfx';
import {
  enforceSlurryTrenchBoundary,
  SumpTiamatSector,
  TIAMAT_SECTOR_CONFIG,
  tiamatExfilWave,
  vec3FromPlan,
  type SumpTiamatMode,
  type TiamatExfilWaveState,
} from './tiamatSector';

// ---- Canonical Mission & Call Registries ----------------------------------------------------------------------

export const SUMP_MISSION_IDS = new Set<string>(Object.values(SUMP_MISSIONS));

export function isSumpMissionId(id: string): boolean {
  return SUMP_MISSION_IDS.has(id);
}

/**
 * Additional runtime director calls supported alongside `SUMP_CALLS` (`src/campaign/sump/ids.ts`).
 * Covers boss triggers, Vat Gallery stat injection, Bore airstrikes, and TIAMAT ramp/exfil cues.
 */
export { SUMP_EXTRA_CALLS } from './ids';
export type SumpExtraCallName = (typeof SUMP_EXTRA_CALLS)[keyof typeof SUMP_EXTRA_CALLS];

/** Alias accepted by `SumpVisorController.handleDirectorCall` for `SUMP_CALLS.councilRegainControl`. */
const COUNCIL_RECLAIM_ALIAS = 'sump.councilReclaimVisor';

export const ALL_SUMP_DIRECTOR_CALLS = [
  ...Object.values(SUMP_CALLS),
  ...Object.values(SUMP_EXTRA_CALLS),
] as const;

export const VAT_STATS_LINE_IDS = {
  kills: 'mission.sump.works.remainder.vat_stats_kills',
  limbs: 'mission.sump.works.remainder.vat_stats_limbs',
} as const;

/** The spilled main burns until the two behind it are lost and the player is well up the line. */
const SPILL_SECONDS = 28;

/** The radio, the banners and the objectives count on both trucks from Line One to the Lip. */
const TRUCK_HP = 1e6;

const VALID_DARKNESS_GRADES = new Set<string>(Object.keys(SUMP_DARKNESS_PRESETS));

// ---- Public Interfaces ----------------------------------------------------------------------------------------

export interface VatStatsInjection {
  readonly kills: number;
  readonly limbsSevered: number;
  readonly killsBand: VatStatsBand;
  readonly limbsBand: VatStatsBand;
  readonly killsText: string;
  readonly limbsText: string;
}

export interface SumpTransitionRecord {
  readonly call: string;
  readonly targetPart: SumpPartIndex;
  readonly state: SumpChainState;
}

export interface SumpDirectorOptions {
  squad?: readonly Ally[];
  /** Optional live friendly `TiamatAlly` instance for Part 1 (`sump_rim`) & Section 20 exfil wave. */
  tiamat?: TiamatAlly | null;
  /** Optional resolver for Juggernaut #2 when `sump.tiamatLeapRipJugg` triggers. */
  findJuggernaut?: () => Enemy | null;
  /** Optional injected `SumpSfx` instance (primarily for testing / custom mixer wiring). */
  sfx?: SumpSfx;
  /** Optional `SumpSfxOptions` used when constructing the internal `SumpSfx`. */
  sfxOptions?: SumpSfxOptions;
  /** Optional injected `SumpDepthDarkController`. */
  depthDark?: SumpDepthDarkController;
  /** Optional options forwarded to `SumpDepthDarkController`. */
  depthDarkOptions?: SumpDepthDarkOptions;
  /** Optional injected `SumpVisorController`. */
  visor?: SumpVisorController;
  /** Optional options forwarded to `SumpVisorController`. */
  visorOptions?: SumpVisorControllerOptions;
  /** Optional Misprint config override (useful in fast deterministic tests). */
  misprintOptions?: Omit<MisprintControllerOptions, 'hooks'>;
  /** Optional Damaged Titan config override. */
  damagedTitanConfig?: Omit<DamagedTitanConfig, 'onSignal'>;
  /** Optional Remainder boss config override. */
  remainderConfig?: Partial<RemainderConfig>;
  /**
   * Optional override for map-to-map handoff transitions (defaults to `transitionToSumpPart`).
   * Useful in tests that want to intercept navigation while still persisting chain state.
   */
  transitionFn?: (
    nextPart: SumpAdvanceTarget,
    snapshot?: SumpCarrySnapshot,
    options?: SumpTransitionOptions,
  ) => Promise<string>;
  /**
   * Fallback duration (seconds) before emitting `sump:tiamat_rip_done` when
   * `sump.tiamatLeapRipJugg` runs without an attached 3D `TiamatAlly` (default `1.2` s).
   */
  fallbackRipDuration?: number;
}

// ---- Helpers --------------------------------------------------------------------------------------------------

function resolveMapId(missionId: string): SumpMapId {
  switch (missionId) {
    case SUMP_MISSIONS.works:
      return SUMP_MAPS.works;
    case SUMP_MISSIONS.deep:
      return SUMP_MAPS.deep;
    case SUMP_MISSIONS.kettle:
      return SUMP_MAPS.kettle;
    case SUMP_MISSIONS.rim:
    default:
      return SUMP_MAPS.rim;
  }
}

function parseDarknessGrade(arg?: string): SumpDarknessGrade | null {
  if (!arg) return null;
  const trimmed = arg.trim().toLowerCase();
  return VALID_DARKNESS_GRADES.has(trimmed) ? (trimmed as SumpDarknessGrade) : null;
}

function parseLampCount(arg?: string): number {
  if (!arg || arg.trim().length === 0) return TALLOW_LAMP_IDS.length;
  const trimmed = arg.trim();
  if (/^\d+$/.test(trimmed)) {
    return Math.max(1, Math.min(TALLOW_LAMP_IDS.length, Number.parseInt(trimmed, 10)));
  }
  const parts = trimmed.split(',').map(s => s.trim()).filter(Boolean);
  return Math.max(1, Math.min(TALLOW_LAMP_IDS.length, parts.length || TALLOW_LAMP_IDS.length));
}

function parseVisorPulseLevel(arg: string | undefined, pulseCount: number): 1 | 2 {
  if (arg) {
    const trimmed = arg.trim().toLowerCase();
    if (trimmed === '2' || trimmed === 'level=2' || trimmed === 'high') return 2;
    if (trimmed === '1' || trimmed === 'level=1' || trimmed === 'low') return 1;
  }
  return pulseCount >= 2 ? 2 : 1;
}

/** Seconds the key is held. */
const SKIP_HOLD = 0.8;

function interpolateVatTemplate(template: string, kills: number, limbs: number): string {
  return template
    .replace(/`?\{kills\}`?/g, String(kills))
    .replace(/`?\{limbs\}`?/g, String(limbs));
}

function extractAudioContextFromCtx(ctx: Ctx): AudioContext | null {
  const audio = (ctx as unknown as { audio?: { context?: AudioContext | null; ctx?: AudioContext | null } }).audio;
  if (!audio) return null;
  if (audio.context && typeof audio.context.createGain === 'function') return audio.context;
  if (audio.ctx && typeof audio.ctx.createGain === 'function') return audio.ctx;
  return null;
}

// ---- Unified Sump Runtime Director ----------------------------------------------------------------------------

export class SumpDirector {
  readonly depthDark: SumpDepthDarkController;
  readonly sfx: SumpSfx;
  readonly visor: SumpVisorController;

  private readonly options: SumpDirectorOptions;
  private readonly transitionFn: NonNullable<SumpDirectorOptions['transitionFn']>;
  private readonly fallbackRipDuration: number;

  private built = false;
  private _tiamatSector: SumpTiamatSector | null = null;
  private _tiamatMode: SumpTiamatMode = 'idle';
  private _liveAutoTiamat = false;
  private _rimJuggRipCompleted = false;
  private _fallbackLeapTimer: number | null = null;
  private _exfilWaveState: TiamatExfilWaveState | null = null;

  private _misprint: MisprintBossController | null = null;
  private _damagedTitan: DamagedTitanController | null = null;
  private _remainder: RemainderBossController | null = null;
  private _liveMisprintEnemy: Enemy | null = null;
  private targets: SumpTargets | null = null;
  private fight: KettleFight | null = null;
  private titanRig: ReturnType<typeof mountPressTitan> | null = null;
  private boarded = false;
  private extraction: SumpExtraction | null = null;
  private lipRig: ReturnType<typeof mountLipBoss> | null = null;
  private lipDuelist: Enemy | null = null;
  private readonly lipFilm: LipFilm;
  private misprintRig: ReturnType<typeof mountMisprint> | null = null;

  private hoist: BlackoutHoist | null = null;
  private readonly losses: Losses;
  private section = '';
  private mustering = false;
  private skipHeld = 0;
  private spill: { at: THREE.Vector3; age: number; burst: number } | null = null;
  private _visorPulseCount = 0;
  private _hologramWallMesh: THREE.Mesh | null = null;
  private _lastVatStats: VatStatsInjection | null = null;
  private readonly _vatLineTemplates = new Map<string, string>();

  // Interactive 3D Tallow Kit set pieces (mounted when ctx.render.scene is present)
  private _misprintWinches: Partial<Record<MisprintWinchKind, MisprintWinch>> = {};
  private _misprintBodyPivot: THREE.Group | null = null;
  private _misprintCableRig: MisprintCableRig | null = null;
  private readonly _winchShutterLevel: Record<MisprintWinchKind, number> = { feed: 0, repair: 0, tether: 0 };
  private _tallowLamps: TallowLamp[] = [];
  private _cageMonitor: NewsMonitor | null = null;
  private _boreLid: BoreLid | null = null;
  private _lidBrakes: LidBrake[] = [];
  private _remainderModel: RemainderModel | null = null;
  private readonly brokenGlass: THREE.Object3D[] = [];
  private _lidOpenProgress = 0;
  private _lidShudderTime = 0;
  private _rimFleet: AiVehicleFleet | null = null;

  // Packmule Bore extraction descent state (Part 4 Section 20)
  private _packmuleExtractActive = false;
  private _packmuleProgress = 0;
  private readonly _packmulePosition = new THREE.Vector3(
    EXFIL_PATH[0]![0],
    EXFIL_PATH[0]![1],
    EXFIL_PATH[0]![2],
  );

  // Chain & telemetry tracking
  private _bailiffsAlive: number = SUMP_INITIAL_BAILIFFS;
  /** What the maps above this one add to the mission's bill (campaign/runtime.ts). */
  carried: CarriedTally | null = null;
  private _lastTransition: SumpTransitionRecord | null = null;
  private _lastCompletedState: SumpChainState | null = null;
  private readonly _eventUnsubs: Array<() => void> = [];

  // Reusable scratch vectors for zero-allocation update()
  private readonly _lampOrigin = new THREE.Vector3();
  private readonly _lampForward = new THREE.Vector3(0, 0, -1);
  private readonly _playerPos = new THREE.Vector3();
  /** What the trench guard moves; `holdFromTrench` carries it over to the body. */
  private readonly _slurryActor = { position: new THREE.Vector3(), velocity: new THREE.Vector3() };
  /** Where the player last stood short of the kerb: the way back out of the trench. The berm fills the bank for part of its length. */
  private readonly _slurryBank = new THREE.Vector3(NaN);

  constructor(
    private readonly ctx: Ctx,
    private readonly runner: MissionRunner,
    readonly ui?: CampaignHud,
    private readonly isCutscenePlaying: () => boolean = () => false,
    options: SumpDirectorOptions = {},
  ) {
    this.options = options;
    this.lipFilm = new LipFilm(ctx, {
      sector: () => this._tiamatSector,
      borer: () => (this.lipRig && this.lipDuelist ? { enemy: this.lipDuelist, rig: this.lipRig } : null),
      squad: () => this.options.squad ?? [],
      signal: name => this.runner.signal(name),
      speaking: () => this.runner.host.isSpeaking?.() ?? false,
    });
    this.transitionFn = options.transitionFn ?? transitionToSumpPart;
    this.fallbackRipDuration = Math.max(0.05, options.fallbackRipDuration ?? 1.2);

    // 1. Procedural WebAudio SFX synthesizer (safe no-op when headless)
    this.sfx = options.sfx ?? new SumpSfx({
      context: options.sfxOptions?.context ?? extractAudioContextFromCtx(ctx),
      ...options.sfxOptions,
    });

    this.losses = new Losses(ctx, options.squad ?? [], signal => runner.signal(signal), this.sfx);

    // 2. Depth darkness & helmet lamp controller
    const mapId = resolveMapId(runner.mission.id);
    const defaultGrade = SUMP_MAP_DEPTH_BOUNDS[mapId].defaultGrade;
    const scene = ctx?.render?.scene;
    const dynamicLights = ctx?.render?.lights;
    this.depthDark = options.depthDark ?? new SumpDepthDarkController({
      scene,
      dynamicLights,
      initialGrade: defaultGrade,
      onExposureChange: scale => ctx.render?.setSceneExposure?.(scale),
      onAmbientChange: scale => ctx.render?.setBakedLightScale?.(Math.pow(scale, 0.52)),
      ...options.depthDarkOptions,
    });

    // 3. Seraphim visor interference & Section 19 hijack controller
    const userVisorCallbacks = options.visorOptions?.callbacks;
    this.visor = options.visor ?? new SumpVisorController({
      ...options.visorOptions,
      callbacks: {
        ...userVisorCallbacks,
        onFreezeHusks: () => {
          userVisorCallbacks?.onFreezeHusks?.();
        },
        onSignal: (signal) => {
          this.runner.signal(signal);
          userVisorCallbacks?.onSignal?.(signal);
        },
        onReclaim: (summary) => {
          userVisorCallbacks?.onReclaim?.(summary);
        },
        onSpeakerChange: (speaker, voiceId) => {
          userVisorCallbacks?.onSpeakerChange?.(speaker, voiceId);
        },
      },
    });

    // 4. Optional pre-injected TIAMAT ally
    if (options.tiamat) {
      this._tiamatSector = new SumpTiamatSector(options.tiamat);
    }
  }

  // ---- Public Read-Only Accessors -----------------------------------------------------------------------------

  get tiamatSector(): SumpTiamatSector | null {
    return this._tiamatSector;
  }

  get tiamatMode(): SumpTiamatMode {
    return this._tiamatSector ? this._tiamatSector.currentMode : this._tiamatMode;
  }

  get misprint(): MisprintBossController | null {
    return this._misprint;
  }

  get damagedTitan(): DamagedTitanController | null {
    return this._damagedTitan;
  }

  get remainder(): RemainderBossController | null {
    return this._remainder;
  }

  get bossHud(): import('../../ui/state').OvertimeBossHud | null {
    const m = this._misprint;
    if (m && !m.isDyingOrDead) {
      const pips = MISPRINT_WINCHES.map(id => {
        const w = m.getWinch(id);
        return { id, label: id.toUpperCase(), health: w.hp, maxHealth: w.maxHp, broken: w.state === 'destroyed',
          stage: w.state === 'open' ? Math.ceil(w.openRemaining) + 's' : undefined };
      });
      return { id: 'misprint', name: 'The Misprint', health: m.hp, maxHealth: m.maxHp, pips };
    }
    const b = this._remainder;
    if (!b) return null;
    const h = b.getHudState();
    if (!h.active) return null;
    const part = (label: string, { health, maxHealth }: { health: number; maxHealth: number }) =>
      ({ id: label, label, health, maxHealth, broken: health <= 0 });
    const pips = h.phase === 'receiving'
      ? ([0, 1, 2] as const).map(i => part('INTAKE ' + (i + 1), b.getIntakeView(i)))
      : h.phase === 'arrears'
        ? (['L', 'R'] as const).map(side => part(side + ' ARM', { health: h.arms[side].cutHealth, maxHealth: b.config.armSeverDamageThreshold }))
        : ([0, 1] as const).map(i => part('BRAKE ' + (i + 1), b.getBrakeView(i)))
          .concat(part('CORE', { health: h.coreHealth, maxHealth: h.coreMaxHealth }));
    return { id: h.bossId, name: h.label, health: h.overallProgress, maxHealth: 1, pips };
  }

  get lastVatStats(): VatStatsInjection | null {
    return this._lastVatStats;
  }

  get packmuleExtractActive(): boolean {
    return this._packmuleExtractActive;
  }

  get packmulePosition(): THREE.Vector3 {
    return this._packmulePosition;
  }

  get exfilWaveState(): TiamatExfilWaveState | null {
    return this._exfilWaveState;
  }

  get bailiffsAlive(): number {
    return this._bailiffsAlive;
  }

  /** This map's end is a way down, not the mission's end. */
  get carriesOn(): boolean {
    return this._lastTransition !== null;
  }

  get lastTransition(): SumpTransitionRecord | null {
    return this._lastTransition;
  }

  get lastCompletedState(): SumpChainState | null {
    return this._lastCompletedState;
  }

  get misprintWinches(): Readonly<Partial<Record<MisprintWinchKind, MisprintWinch>>> {
    return this._misprintWinches;
  }

  get misprintCableRig(): MisprintCableRig | null {
    return this._misprintCableRig;
  }

  get tallowLamps(): readonly TallowLamp[] {
    return this._tallowLamps;
  }

  get cageMonitor(): NewsMonitor | null {
    return this._cageMonitor;
  }

  get boreLid(): BoreLid | null {
    return this._boreLid;
  }

  get lidBrakes(): readonly LidBrake[] {
    return this._lidBrakes;
  }

  get remainderModel(): RemainderModel | null {
    return this._remainderModel;
  }

  get rimFleet(): AiVehicleFleet | null {
    return this._rimFleet;
  }

  // ---- Host / Gameplay Integration Helpers --------------------------------------------------------------------

  /** Attaches a live friendly `TiamatAlly` instance for Part 1 (`sump_rim`) or Section 20 exfil wave. */
  attachTiamat(tiamat: TiamatAlly): SumpTiamatSector {
    this._tiamatSector = new SumpTiamatSector(tiamat);
    return this._tiamatSector;
  }

  /** Records live kills into `op2.sump.chain` (read by Section 9 `vat_gallery`). */
  recordKill(count = 1): SumpChainState {
    return recordSumpKill(count);
  }

  /** Records live severed limbs into `op2.sump.chain` (read by Section 9 `vat_gallery`). */
  recordLimbSever(count = 1): SumpChainState {
    return recordSumpLimbSever(count);
  }

  /** Formats any string containing `{kills}` or `{limbs}` using the live `op2.sump.chain` ledger. */
  formatVatStats(template: string): string {
    const chain = loadSumpChain();
    return interpolateVatTemplate(template, chain?.kills ?? 0, chain?.limbsSevered ?? 0);
  }

  // ---- Lifecycle (`CrossfireDirector` Mirror) -----------------------------------------------------------------

  ensureBuilt(): void {
    if (this.built) return;
    this.built = true;

    const mapId = resolveMapId(this.runner.mission.id);
    const partIndex = resolveSumpPartIndex(mapId);

    // Ensure chain continuity exists (preserving carried kills/limbs/bailiffs across parts)
    const existing = loadSumpChain();
    if (!existing || !existing.active || existing.partIndex !== partIndex || partIndex === 0) {
      const started = startSumpChain({ partIndex });
      this._bailiffsAlive = started.bailiffsAlive;
    } else {
      this._bailiffsAlive = existing.bailiffsAlive;
    }
    const { sheet, elapsed, deaths } = loadSumpChain() ?? createInitialSumpChainState();
    this.carried = { title: 'The Sump', ...sheet, seconds: elapsed, deaths };

    // Only the Rim needs a combat ally. Extraction poses a separate model above the Bore.
    if (!this._tiamatSector && mapId === SUMP_MAPS.rim) {
      const liveTiamat = this.resolveLiveTiamat();
      if (liveTiamat) {
        this._tiamatSector = new SumpTiamatSector(liveTiamat);
        this._liveAutoTiamat = true;
      }
    }

    // Apply map baseline darkness grade immediately on entry
    this.depthDark.setDarkness(SUMP_MAP_DEPTH_BOUNDS[mapId].defaultGrade, true);

    // Mount interactive Tallow Kit 3D set pieces (winches, sodium lamps, monitor, Bore lid & brakes)
    this.mountMapSetPieces(mapId);

    // Cache original Vat Gallery templates so repeated `vatStatsInject` calls stay pure
    for (const line of this.runner.mission.lines) {
      if (line.id === VAT_STATS_LINE_IDS.kills || line.id === VAT_STATS_LINE_IDS.limbs) {
        if (!this._vatLineTemplates.has(line.id)) {
          this._vatLineTemplates.set(line.id, line.text);
        }
      }
    }

    // Mount visor overlay safely (no-op in headless Node)
    this.visor.mountOverlay();

    // Subscribe to live kill / sever events on ctx.events when present
    this.bindChainEvents();

    // Expose director on `window.__op2.sump` (mirrors `op2.crossfire = this`)
    if (typeof window !== 'undefined') {
      const op2 = (window as unknown as { __op2?: Record<string, unknown> }).__op2;
      if (op2) op2.sump = this;
    }
  }

  /**
   * Dispatches any `sump.*` call from a Sump mission script (all 18 `SUMP_CALLS` +
   * all 7 `SUMP_EXTRA_CALLS` + `sump.councilReclaimVisor` alias).
   * Returns `true` if handled, `false` otherwise.
   */
  call(name: string, arg?: string): boolean {
    this.ensureBuilt();

    switch (name) {
      // ---- Chain Handoffs & Completion ----------------------------------------------------------
      case SUMP_CALLS.handoffToWorks:
        return this.handleHandoff(SUMP_CALLS.handoffToWorks);
      case SUMP_CALLS.handoffToDeep:
        return this.handleHandoff(SUMP_CALLS.handoffToDeep);
      case SUMP_CALLS.handoffToKettle:
        return this.handleHandoff(SUMP_CALLS.handoffToKettle);
      case SUMP_CALLS.completeMission:
        return this.handleCompleteMission();

      // ---- Part 1: Surface War & Friendly TIAMAT ------------------------------------------------
      case SUMP_CALLS.tiamatHoldEastRim:
        return this.handleTiamatHoldEastRim(arg);
      case SUMP_CALLS.tiamatLeapRipJugg:
        return this.handleTiamatLeapRipJugg();
      case SUMP_CALLS.tiamatReturnEastRim:
        if (arg && arg.toLowerCase().includes('tiamatrampoverlook')) {
          return this.handleTiamatRampFarewell();
        }
        return this.handleTiamatHoldEastRim(arg);
      case SUMP_EXTRA_CALLS.lipDuel:
        return this.handleLipDuel();
      case SUMP_EXTRA_CALLS.tiamatRampFarewell:
        return this.handleTiamatRampFarewell();
      case SUMP_EXTRA_CALLS.tiamatExfilWave:
        return this.handleTiamatExfilWave();

      // ---- Part 2: Darkness, Misprint Boss, Vat Gallery & Drop Shaft ----------------------------
      case SUMP_CALLS.setDarkness:
        return this.handleSetDarkness(arg);
      case SUMP_EXTRA_CALLS.misprintStart:
        return this.handleMisprintStart();
      case SUMP_EXTRA_CALLS.bailiffStage:
        return this.handleBailiffStage(arg);
      case SUMP_EXTRA_CALLS.breachGlass:
        return this.handleBreachGlass(Number(arg));
      case SUMP_EXTRA_CALLS.muster:
        this.mustering = true;
        return true;
      case SUMP_EXTRA_CALLS.vatStatsInject:
        return this.handleVatStatsInject();
      case SUMP_CALLS.bailiffDropAbyss:
        return this.handleBailiffDropAbyss();

      // ---- Part 3: Flare Line, Tallow Blackout & Damaged Titan ----------------------------------
      case SUMP_CALLS.flareFireSpill:
        return this.handleFlareFireSpill(arg);
      case SUMP_CALLS.lampSnapOff:
        return this.handleLampSnapOff(arg);
      case SUMP_CALLS.bailiffHoistHooks:
        return this.handleBailiffHoistHooks();
      case SUMP_EXTRA_CALLS.damagedTitanDrop:
        return this.handleDamagedTitanDrop();

      // ---- Part 4: Remainder Boss, Bore Airstrikes, Seraphim Hijack & Extraction ----------------
      case SUMP_EXTRA_CALLS.remainderWake:
        return this.handleRemainderWake();
      case SUMP_EXTRA_CALLS.boreAirstrike:
        return this.handleBoreAirstrike();
      case SUMP_CALLS.visorInterferencePulse:
        return this.handleVisorInterferencePulse(arg);
      case SUMP_CALLS.seraphimHijackStart:
        return this.handleSeraphimHijackStart();
      case SUMP_CALLS.seraphimShiftVoice:
        return this.handleSeraphimShiftVoice();
      case SUMP_CALLS.seraphimShow48Cities:
        return this.handleSeraphimShow48Cities();
      case SUMP_CALLS.councilRegainControl:
      case COUNCIL_RECLAIM_ALIAS:
        return this.handleCouncilRegainControl();
      case SUMP_CALLS.borePackmuleExtract:
        return this.handleBorePackmuleExtract();

      default:
        console.warn(`[sump] unhandled call "${name}" (arg=${arg ?? ''})`);
        return false;
    }
  }

  update(dt: number): void {
    if (!this.built || !Number.isFinite(dt) || dt <= 0) return;

    const playerPos = this.readPlayerPosition();

    // 1. Depth darkness, helmet lamp aim, 8-lamp blackout ticks & Kiln firelight pulses
    if (this.readCameraLampPose(this._lampOrigin, this._lampForward)) {
      this.depthDark.update(dt, this._lampOrigin, this._lampForward);
    } else {
      this.depthDark.update(dt);
    }

    // 2. Part 1 (`sump_rim`): Slurry Trench boundary enforcement, friendly gun trucks & TIAMAT sector
    this.lipRig?.update(dt);
    if (this._liveAutoTiamat) this.lipFilm.update(dt);
    // The gun trucks hold their fire for the Lip's film.
    if (this._rimFleet && !this.lipFilm.running) {
      this._rimFleet.update(dt);
    }
    const playerActor = this.runner.mission.id === SUMP_MISSIONS.rim ? this.getPlayerSlurryActor() : null;
    if (this._tiamatSector) {
      this._tiamatSector.update(
        dt,
        playerActor ?? undefined,
        this._packmuleExtractActive ? this._packmulePosition : undefined,
      );
      this._tiamatMode = this._tiamatSector.currentMode;
    } else {
      // Headless / pre-ally Slurry Trench boundary guard for Part 1
      if (playerActor && !this.isCutscenePlaying()) {
        enforceSlurryTrenchBoundary(playerActor, { side: 'player' });
      }
      // Fallback leap timer when running Part 1 without a live 3D TiamatAlly
      if (this._fallbackLeapTimer !== null) {
        this._fallbackLeapTimer -= dt;
        if (this._fallbackLeapTimer <= 0) {
          this._fallbackLeapTimer = null;
          this._tiamatMode = 'east_hold';
          this.runner.signal(SUMP_SIGNALS.tiamatRipDone);
        }
      }
    }
    if (playerActor) this.holdFromTrench();

    // 3. Part 2 (`sump_works`): Batch 7712-Ø "The Misprint" 3-winch boss simulation
    if (this._misprint && !this._misprint.isDead) {
      this._misprint.update(dt, playerPos ?? undefined);
    }
    this.misprintRig?.update(dt);
    this.syncMisprintWinches(dt);
    if (this._misprint) this.targets?.syncWinches(this._misprint, this._misprintWinches);

    this.enterSection();
    this.holdToSkip(dt);
    this.losses.update(dt);
    this.watchTrucks();
    this.watchMuster();
    this.hoist?.update(dt);
    this.stepSpill(dt);

    // 4. Part 3 (`sump_deep`): Damaged Titan simulation in Press Hall
    if (this.titanRig) this.titanRig.update(dt);
    else if (this._damagedTitan && this._damagedTitan.alive) {
      const target = playerPos ?? { x: PRESS.centre[0], y: PRESS.floorY, z: PRESS.centre[2] + 12 };
      this._damagedTitan.step(dt, {
        playerPosition: { x: target.x, y: target.y, z: target.z },
      });
    }

    // 5. Part 4 (`sump_kettle`): Colossal Remainder boss simulation & 3D presentation
    if (this._remainder && this._remainder.getPhase() !== 'dormant') {
      this._remainder.update({
        dt,
        playerPos: playerPos ?? undefined,
      });
    }
    this._remainderModel?.update(dt, playerPos ?? undefined);
    this.syncKettleLidAndBrakes(dt);
    if (this._remainder && this._remainderModel) {
      this.targets?.syncKettle(this._remainder, this._remainderModel, this._lidBrakes);
      this.fight?.update(dt, this._remainder);
    }

    // 6. Seraphim visor tag-peel, 2 s wing unfold, 48-city hologram cascade & Bureau reclaim flash
    this.visor.update(dt);

    // 7. Packmule Bore extraction descent & standalone TIAMAT exfil wave pose
    if (this._packmuleExtractActive) {
      this.stepPackmuleDescent(dt);
      if (!this.boarded && this._packmuleProgress >= 1 && playerPos && onExtractionRamp(playerPos)) {
        this.boarded = true;
        this.runner.signal(SUMP_SIGNALS.extractionBoarded);
      }
      this.extraction?.update(dt, this._packmulePosition, this._packmuleProgress, this.boarded, this._exfilWaveState);
    }
    if (this._exfilWaveState && !this._tiamatSector && !this.extraction) {
      this._exfilWaveState.update(dt, this._packmuleExtractActive ? this._packmulePosition : undefined);
    }
  }

  /** Clears transient per-attempt encounters without tearing down persistent controller wiring. */
  clear(): void {
    this._fallbackLeapTimer = null;
    this._rimJuggRipCompleted = false;
    this.lipFilm.clear();
    if (this._liveAutoTiamat && this._tiamatSector?.tiamat.deployed) {
      this._tiamatSector.tiamat.dismiss(true);
    }
    if (this._rimFleet) {
      this._rimFleet.dispose();
      this._rimFleet = null;
    }
    this._misprint = null;
    this._damagedTitan = null;
    this._remainder = null;
    this._liveMisprintEnemy = null;
    this.targets?.dispose();
    this.targets = null;
    this.fight?.dispose();
    this.fight = null;
    this.titanRig?.dispose();
    this.titanRig = null;
    this.boarded = false;
    this.extraction?.dispose();
    this.extraction = null;
    this.hoist?.dispose();
    this.hoist = null;
    this.losses.clear();
    this.mustering = false;
    this.skipHeld = 0;
    this.douse();
    this.lipRig?.dispose();
    this.lipRig = null;
    this.lipDuelist = null;
    this.misprintRig?.dispose();
    this.misprintRig = null;
    this._visorPulseCount = 0;
    this._packmuleExtractActive = false;
    this._packmuleProgress = 0;
    this._exfilWaveState = null;
    this._lidOpenProgress = 0;
    this._lidShudderTime = 0;
    this.detachHologramWallMesh();
    this.resetMapSetPieces();
    this.depthDark.reset();
    this.visor.reset();
  }

  /** Full teardown (called on mission exit / restart). */
  reset(): void {
    this.clear();
    this.disposeMapSetPieces();
    this.unbindChainEvents();
    this.depthDark.dispose();
    this.ctx.render?.setSceneExposure?.(1);
    this.ctx.render?.setBakedLightScale?.(1);
    this.visor.dispose();
    this.sfx.dispose();
    this._tiamatSector = this.options.tiamat ? new SumpTiamatSector(this.options.tiamat) : null;
    this._liveAutoTiamat = false;
    this._tiamatMode = 'idle';
    this._lastVatStats = null;
    this._lastTransition = null;
    this._lastCompletedState = null;
    this._bailiffsAlive = SUMP_INITIAL_BAILIFFS;
    this.built = false;
  }

  // ---- Part 1 Handlers (`sump_rim`) ---------------------------------------------------------------------------

  private handleTiamatHoldEastRim(arg?: string): boolean {
    this._fallbackLeapTimer = null;
    if (this.runner.mission.id === SUMP_MISSIONS.rim) {
      this.ensureRimFleet();
      if (arg && arg.includes('tiamat_east_surge_2')) {
        this._rimFleet?.setGateOpen('sally', true);
      }
    }
    if (this._tiamatSector) {
      if (this._liveAutoTiamat) {
        if (!this._rimJuggRipCompleted) {
          // On live Map 1, TIAMAT is NOT on the Rim yet — he drops from orbit when the Juggernauts appear!
          if (this._tiamatSector.tiamat.deployed) {
            this._tiamatSector.tiamat.dismiss(true);
          }
          this._tiamatMode = 'idle';
        } else if (
          this._tiamatSector.currentMode !== 'orbital_drop_rip' &&
          this._tiamatSector.currentMode !== 'watch_standoff'
        ) {
          this._tiamatSector.startWatchStandoff();
          this._tiamatMode = this._tiamatSector.currentMode;
        } else {
          this._tiamatMode = this._tiamatSector.currentMode;
        }
      } else {
        this._tiamatSector.startEastHold({ deployIfNeeded: true });
        this._tiamatMode = this._tiamatSector.currentMode;
      }
    } else {
      this._tiamatMode = 'east_hold';
    }
    return true;
  }

  private handleTiamatLeapRipJugg(): boolean {
    if (this._tiamatSector && this._liveAutoTiamat) {
      this.lipFilm.start();
      this._tiamatMode = this._tiamatSector.currentMode;
    } else if (this._tiamatSector) {
      if (!this._tiamatSector.tiamat.deployed) {
        this._tiamatSector.startEastHold({ deployIfNeeded: true });
      }
      this._tiamatSector.triggerLeapJuggernaut(this.options.findJuggernaut?.() ?? null, {
        onSignal: (signal) => {
          if (signal === SUMP_SIGNALS.tiamatRipDone) {
            this._rimJuggRipCompleted = true;
          }
          this.runner.signal(signal);
        },
      });
      this._tiamatMode = this._tiamatSector.currentMode;
    } else {
      this._tiamatMode = 'leap_juggernaut';
      this._fallbackLeapTimer = this.fallbackRipDuration;
    }
    return true;
  }

  /** The duel at the Lip: whatever came before it, one Juggernaut is in halves and TIAMAT stands by with his fire held. */
  private handleLipDuel(): boolean {
    this._fallbackLeapTimer = null;
    this._rimJuggRipCompleted = true;
    if (this._liveAutoTiamat) this.lipFilm.settle();
    if (this._tiamatSector) this._tiamatMode = this._tiamatSector.currentMode;
    return true;
  }

  private handleTiamatRampFarewell(): boolean {
    this._fallbackLeapTimer = null;
    this.lipFilm.unmute();
    this._rimJuggRipCompleted = true;
    if (this._tiamatSector) {
      if (this._liveAutoTiamat) {
        this._tiamatSector.startWatchStandoff(
          new THREE.Vector3(16, 0, 4),
          new THREE.Vector3(-24, -8, -8),
        );
      } else {
        if (!this._tiamatSector.tiamat.deployed) {
          this._tiamatSector.startEastHold({ deployIfNeeded: true });
        }
        this._tiamatSector.startRampFarewell();
      }
      this._tiamatMode = this._tiamatSector.currentMode;
    } else {
      this._tiamatMode = 'ramp_farewell';
    }
    return true;
  }

  private handleTiamatExfilWave(): boolean {
    if (this.runner.mission.id === SUMP_MISSIONS.kettle) {
      this._exfilWaveState = tiamatExfilWave({ position: new THREE.Vector3(26, 85, -7), baseYaw: Math.PI / 2 });
      this._tiamatMode = 'exfil_wave';
    } else if (this._tiamatSector) {
      this._exfilWaveState = this._tiamatSector.startExfilWave({
        position: vec3FromPlan(TIAMAT_SECTOR_CONFIG.rampOverlook),
        baseYaw: TIAMAT_SECTOR_CONFIG.rampOverlookYaw,
      });
      this._tiamatMode = this._tiamatSector.currentMode;
    } else {
      this._exfilWaveState = tiamatExfilWave({
        position: vec3FromPlan(TIAMAT_SECTOR_CONFIG.rampOverlook),
        baseYaw: TIAMAT_SECTOR_CONFIG.rampOverlookYaw,
      });
      this._tiamatMode = 'exfil_wave';
    }
    return true;
  }

  // ---- Part 2 Handlers (`sump_works`) -------------------------------------------------------------------------

  private handleSetDarkness(arg?: string): boolean {
    const grade = parseDarknessGrade(arg);
    if (!grade) {
      console.warn(`[sump] setDarkness called with invalid grade "${arg ?? ''}"`);
      return false;
    }
    this.depthDark.setDarkness(grade, false);
    return true;
  }

  private handleMisprintStart(): boolean {
    if (!this._misprint) {
      if (this.ctx.physics?.world && this.ctx.world?.objects) this.targets = new SumpTargets(this.ctx, false);
      const rig = this._misprintCableRig;
      this._misprint = new MisprintBossController({
        anim: rig ?? undefined,
        ...this.options.misprintOptions,
        hooks: {
          onShutterOpen: (kind) => {
            this.ui?.hint('Look up  /  Shoot the ' + kind.toUpperCase() + ' drum', 3);
            this.sfx.misprintWinchShutter(true);
          },
          onShutterClose: () => {
            this.sfx.misprintWinchShutter(false);
          },
          onWinchAnim: (kind, move) => {
            rig?.hooks.onWinchAnim?.(kind, move);
          },
          onWinchMark: (kind, move, mark) => {
            rig?.hooks.onWinchMark?.(kind, move, mark);
          },
          onWinchDestroyed: (kind, remaining) => {
            rig?.hooks.onWinchDestroyed?.(kind, remaining);
            this.sfx.misprintCableSnap();
            if (remaining === 2) this.runner.signal(SUMP_SIGNALS.firstWinchDown);
            if (remaining === 1) this.runner.signal(SUMP_SIGNALS.secondWinchDown);
            if (!remaining) this.runner.signal(SUMP_SIGNALS.lastWinchDown);
            if (kind === 'repair') this.runner.signal(SUMP_SIGNALS.repairWinchDown);
            if (!remaining) this.ui?.hint('Cables cut  /  Finish the Misprint', 3);
            const p = this._misprintWinches[kind]?.weakspot.getWorldPosition(new THREE.Vector3());
            if (p) {
              this.ctx.fx?.sparks(p, new THREE.Vector3(0, -1, 0), 52, 0xffba44);
              this.ctx.render.lights?.flash(p, 0xffb348, 90, 13, 0.35);
              if (remaining === 1) this.losses.cable(p, 1.6);
            }
          },
          onRestoreLimb: () => {
            this.sfx.misprintRegrowWet();
            this.runner.signal(SUMP_SIGNALS.limbRestored);
          },
          onFirstTetherSling: (event) => {
            this.updateBailiffs(event.remainingBailiffs);
          },
          onSignal: (signal) => {
            this.runner.signal(signal);
          },
        },
      });
    }
    this.losses.sendToRail();
    this._misprint.startEncounter();
    return true;
  }

  private handleVatStatsInject(): boolean {
    const chain = loadSumpChain();
    const kills = chain?.kills ?? 0;
    const limbsSevered = chain?.limbsSevered ?? 0;
    const killsBand = getVatStatsBand(kills);
    const limbsBand = getVatStatsBand(limbsSevered);

    let killsText = `So many fresh bodies... ${kills} you sent down our chutes tonight.`;
    let limbsText = `${limbsSevered} severed pieces left on the concrete above us. Every bone comes down the drain eventually. Come deeper.`;

    for (const line of this.runner.mission.lines) {
      if (line.id === VAT_STATS_LINE_IDS.kills) {
        const template = this._vatLineTemplates.get(line.id) ?? line.text;
        this._vatLineTemplates.set(line.id, template);
        killsText = interpolateVatTemplate(template, kills, limbsSevered);
        (line as { text: string }).text = killsText;
      } else if (line.id === VAT_STATS_LINE_IDS.limbs) {
        const template = this._vatLineTemplates.get(line.id) ?? line.text;
        this._vatLineTemplates.set(line.id, template);
        limbsText = interpolateVatTemplate(template, kills, limbsSevered);
        (line as { text: string }).text = limbsText;
      }
    }

    this._lastVatStats = {
      kills,
      limbsSevered,
      killsBand,
      limbsBand,
      killsText,
      limbsText,
    };
    return true;
  }

  private handleBailiffDropAbyss(): boolean {
    // Drop Shaft Leaper pulls 6th Bailiff over the stair rail into the abyss (6 -> 5)
    this.updateBailiffs(5);
    this.losses.stair();
    return true;
  }

  // ---- Part 3 Handlers (`sump_deep`) --------------------------------------------------------------------------

  private handleFlareFireSpill(arg?: string): boolean {
    // Ruptured tallow main cuts off 2 Bailiffs behind the roaring fire wall (5 -> 3)
    this.updateBailiffs(3);
    this.sfx.tallowFireRoar();

    const firePos = this.resolveFlareSpillPosition(arg);
    this.depthDark.pulseFireLight(firePos, 72, 4.5, 22);
    if (this.ctx.fx) {
      this.spill = { at: firePos.clone(), age: 0, burst: 0 };
      this.closeAcrossFire(true);
    }
    this.losses.fire(firePos);
    return true;
  }

  private stepSpill(dt: number): void {
    const spill = this.spill;
    if (!spill) return;
    spill.age += dt;
    if (spill.age > SPILL_SECONDS) return this.douse();
    const p = this.ctx.player;
    if (Math.abs(p.position.x - spill.at.x) < 1 && p.position.y < 2 && spill.age > spill.burst * 0.08) {
      p.takeDamage({ amount: 3, from: spill.at, type: 'hazard', source: 'fire' });
    }
    if (spill.age < spill.burst * 0.08) return;
    const at = spill.at.clone();
    const heat = Math.min(1, (SPILL_SECONDS - spill.age) / 4);
    const up = new THREE.Vector3(0, 1, 0);
    for (let j = -3; j <= 3; j++) {
      at.z = spill.at.z + j;
      at.y = 0.25 + 0.18 * Math.sin(j + spill.age * 7);
      this.ctx.fx.flame(at, up, heat * 2);
      this.ctx.fx.flameLick?.(at, heat * (1.5 + Math.sin(spill.age * 4 - j) * 0.6), heat);
    }
    if (spill.burst++ % 4 === 0) {
      at.z = spill.at.z;
      this.ctx.fx.smoke(at, 0x41251a, 2.4 * heat, 1.4);
      this.ctx.fx.sparks(at, up, 16, 0xff8b23);
    }
  }

  private douse(): void {
    if (!this.spill) return;
    this.closeAcrossFire(false);
    this.spill = null;
  }

  /** The squad's routes stop at the flames, so a follower shut out behind them is brought round (keepUp.ts), not walked through. */
  private closeAcrossFire(shut: boolean): void {
    for (const r of floors(this.ctx)) r.setClosed(this.spill!.at.x, this.spill!.at.z, 1, 0, 14, shut, DEEP_LV.floor);
  }

  private handleBailiffStage(arg?: string): boolean {
    const { losses } = this;
    this.enterSection();
    switch (arg) {
      case 'trench': losses.holdTrench(); break;
      case 'join': losses.stand(); break;
      case 'stair': losses.sendToStair(); break;
      case 'rear': losses.sendToRear(); break;
      case 'line': losses.sendDownLine(); break;
      case 'snuff': losses.snuff(); break;
      case 'stand': losses.lastStand(); break;
      case 'last': losses.takeLast(); break;
      default: return false;
    }
    return true;
  }

  /** A vat bursts outward over its own clones: the pane goes, the shards and the tallow come out of the front. */
  private handleBreachGlass(index: number): boolean {
    const vat = BREACH_VATS[index];
    if (!vat) return false;
    this.sfx.vatGlassShatter();
    const pane = this.ctx.render?.scene?.getObjectByName?.('sump.breachGlass.' + index);
    if (pane) {
      pane.visible = false;
      this.brokenGlass.push(pane);
    }
    if (!this.ctx.fx) return true;
    const out = new THREE.Vector3(vat.at[0] - vat.centre[0], 0, vat.at[2] - vat.centre[2]).normalize();
    const face = Math.atan2(out.x, out.z);
    const up = new THREE.Vector3(0, 1, 0);
    const half = new THREE.Vector3(1.3, 1.7, 0.04);
    for (const turn of [-0.75, 0, 0.75]) {
      const dir = new THREE.Vector3(Math.sin(face + turn), 0, Math.cos(face + turn));
      const at = new THREE.Vector3(...vat.centre).addScaledVector(dir, vat.radius).setY(vat.centre[1] + 2.1);
      this.ctx.fx.glassBreak?.(at, new THREE.Quaternion().setFromAxisAngle(up, face + turn), half, at);
      this.ctx.fx.smoke(at, 0xb9b48c, 2.2, 1.6);
      this.ctx.audio.play('glass_break', { position: at });
      if (!turn) this.ctx.render.lights.flash(at, 0xd8f0c0, 140, 14, 0.5);
    }
    this.ctx.camera.addTrauma(0.2);
    return true;
  }

  /** Before a section posts anyone, so that it cannot undo its own orders a frame later. */
  private enterSection(): void {
    if (this.section !== (this.section = this.runner.beat?.id ?? '')) this.losses.stand();
  }

  /** The hijack plays with the player free to walk, so a tap of the films' skip key would end it by accident: this one is held. */
  private holdToSkip(dt: number): void {
    const held = this.section === SUMP_SECTIONS.seraphimHack && this.ctx.input?.isDown?.('interact');
    const was = this.skipHeld;
    this.skipHeld = held ? was + dt : 0;
    if (was < SKIP_HOLD && this.skipHeld >= SKIP_HOLD) this.runner.signal(SUMP_SIGNALS.hackSkipped);
  }

  /** What the radio says of the gun trucks waits for the trucks. */
  private watchTrucks(): void {
    if (!this._rimFleet || this.section !== SUMP_SECTIONS.spoil) return;
    const two = this._rimFleet.getById('rim_guntruck_2');
    const drain = RIM_ROADS.tally2.stops[3].at;
    if (two && !this.runner.heardSignal(SUMP_SIGNALS.truckAtDrain) && Math.hypot(two.position.x - drain[0], two.position.z - drain[2]) < 9) this.runner.signal(SUMP_SIGNALS.truckAtDrain);
  }

  private watchMuster(): void {
    if (!this.mustering) return;
    const { position } = this.ctx.player;
    for (const a of this.options.squad ?? []) {
      if (a.body.position.distanceTo(position) > 16 || Math.abs(a.body.position.y - position.y) > 3) return;
    }
    this.mustering = false;
    this.runner.signal(SUMP_SIGNALS.squadIn);
  }

  private handleLampSnapOff(arg?: string): boolean {
    this.losses.sendDownLine();
    const lampCount = parseLampCount(arg);
    this.runner.signal(SUMP_POWER.breakers);
    this.depthDark.triggerLampSnapOff({
      lampCount,
      // Lamp eight is the first: the radio counts them down.
      order: 'reverse',
      cadenceSeconds: DEFAULT_LAMP_SNAP_CADENCE,
      completeHelmetMode: 'flicker_40',
      onLampOff: (lampIndex) => {
        this._tallowLamps[lampIndex]?.setLit(false);
        this.sfx.lampBreakerSnap(lampIndex);
      },
      onComplete: () => {
        this.runner.signal(SUMP_POWER.lightsOut);
        this.depthDark.setDarkness('pitch', false);
        this.depthDark.setHelmetLampMode('flicker_40', false);
      },
    });
    return true;
  }

  private handleBailiffHoistHooks(): boolean {
    // Tallow Blackout ceiling hooks wipe out the final 3 Bailiffs (3 -> 0)
    this.hoist?.dispose();
    const man = this.losses.hooked();
    this.hoist = catchBailiff(this.ctx, man);
    if (man) this.ctx.allies?.lose(man);
    this.updateBailiffs(0);
    this.sfx.lurkerWetDrop();
    return true;
  }

  private handleDamagedTitanDrop(): boolean {
    if (!this._damagedTitan) {
      this._damagedTitan = new DamagedTitanController({
        groundPosition: { x: PRESS.centre[0], y: PRESS.floorY, z: PRESS.centre[2] },
        ...this.options.damagedTitanConfig,
        onSignal: (signal) => {
          this.runner.signal(signal);
        },
        onLightUpdate: (light) => {
          if (light.reactorIntensity > 0) {
            this.depthDark.pulseFireLight(
              new THREE.Vector3(light.reactorPosition.x, light.reactorPosition.y, light.reactorPosition.z),
              light.reactorIntensity * 1.4,
              0.2,
              Math.max(12, light.reactorRange),
            );
          }
        },
      });
    }
    this._damagedTitan.releaseFromHook();
    return true;
  }

  // ---- Part 4 Handlers (`sump_kettle`) ------------------------------------------------------------------------

  private handleRemainderWake(): boolean {
    if (!this._remainder) {
      if (this.ctx.physics?.world && this.ctx.world?.objects) {
        this.targets = new SumpTargets(this.ctx, true, label => this.visor.resolveTargetLabel(label).label);
        this.fight = new KettleFight(this.ctx, this.sfx, this.ui);
      }
      const live = this.fight?.callbacks;
      this._remainder = new RemainderBossController({
        config: { armSweepJumpHeight: 0.9, ...this.options.remainderConfig },
        animSink: this._remainderModel ?? undefined,
        callbacks: {
          ...live,
          onIntakeBroken: (_, count) => {
            if (count === 1) this.runner.signal(SUMP_SIGNALS.firstIntakeDown);
          },
          onArmSweepActive: side => {
            if (this._remainder?.isPointHitBySweep(this.ctx.player.position, side)) this.fight?.sweep();
          },
          onBoreAirstrikeImpact: (n, p, state, hp) => {
            if (n === 1) this.runner.signal(SUMP_SIGNALS.firstStrike);
            if (live) live.onBoreAirstrikeImpact?.(n, p, state, hp);
            else this.sfx.boreAirstrikeImpact();
          },
          onSignal: (signal) => {
            this.runner.signal(signal);
          },
          onDirectorCall: (callName) => {
            if (callName === SUMP_CALLS.visorInterferencePulse) {
              // Handled directly via `onVisorGlitch` to preserve exact level 1 / 2
              return;
            }
            this.call(callName);
          },
          onVisorGlitch: (level) => {
            this._visorPulseCount = Math.max(this._visorPulseCount, level);
            this.visor.triggerTagPeel(level);
          },
          onBomberChokeStart: () => {
            this.sfx.remainderBomberChoke();
          },
          onArmSlamImpact: live?.onArmSlamImpact ?? (() => this.sfx.remainderArmSlam()),
          onArmSever: () => {
            this.runner.signal(SUMP_SIGNALS.firstArmDown);
            this.sfx.remainderArmSever();
          },
          onBrakeDestroyed: () => {
            this.sfx.remainderLidBrakeBlow();
          },
          onLidOpened: () => {
            this.sfx.remainderLidOpen();
          },
          onAudio: (cue) => {
            if (cue === 'remainder_intake_gape' || cue === 'remainder_intake_swallow') {
              this.sfx.remainderIntakeSuction();
            }
          },
        },
      });
    }
    this._remainder.wake();
    return true;
  }

  private handleBoreAirstrike(): boolean {
    if (this._remainder) {
      this._remainder.triggerBoreAirstrike();
    }
    return true;
  }

  private handleVisorInterferencePulse(arg?: string): boolean {
    this._visorPulseCount += 1;
    const level = parseVisorPulseLevel(arg, this._visorPulseCount);
    this.visor.triggerTagPeel(level);
    return true;
  }

  private handleSeraphimHijackStart(): boolean {
    this.restoreAftermath();
    this.visor.startHijack();
    return true;
  }

  private handleSeraphimShiftVoice(): boolean {
    this.visor.shiftToSeraphimVoice();
    this.sfx.seraphimUnfoldChord();
    return true;
  }

  private handleSeraphimShow48Cities(): boolean {
    this.visor.show48Cities();
    this.attachHologramWallMesh();
    return true;
  }

  /** Late checkpoints start after the fight, without running a second boss simulation. */
  private restoreAftermath(): void {
    if (this._remainder) return;
    this._remainderModel?.setPhase('dead');
    this._remainderModel?.setSloughed(true);
    this._remainderModel?.setCoreLit(false);
    this._boreLid?.setOpen(1);
    for (const brake of this._lidBrakes) brake.setDestroyed(true);
  }

  private handleCouncilRegainControl(): boolean {
    this.restoreAftermath();
    this.sfx.councilCarrierSlam();
    this.visor.reclaimVisor();
    this.detachHologramWallMesh();
    // Ensure chain + persistent localStorage both record `seraphimSeeded: true, uncompliant: false`
    markSeraphimSeeded();
    return true;
  }

  private handleBorePackmuleExtract(): boolean {
    this.extraction ??= new SumpExtraction(this.ctx);
    this._packmuleExtractActive = true;
    this._packmuleProgress = 0;
    const start = EXFIL_PATH[0]!;
    this._packmulePosition.set(start[0], start[1], start[2]);

    // Begin TIAMAT Rim flyby wave state so he is visible waving atop the East Rim as the Packmule climbs out
    if (!this._exfilWaveState) {
      this.handleTiamatExfilWave();
    }
    return true;
  }

  // ---- Handoffs & Completion ----------------------------------------------------------------------------------

  private handleHandoff(
    callName:
      | typeof SUMP_CALLS.handoffToWorks
      | typeof SUMP_CALLS.handoffToDeep
      | typeof SUMP_CALLS.handoffToKettle,
  ): boolean {
    const targetPart = resolveSumpPartIndex(callName);
    const snapshot = this.buildCarrySnapshot();

    // Persist immediately via transitionFn (which calls `advanceSumpPart` synchronously before any curtain wait).
    // If a custom test transitionFn does not call `advanceSumpPart`, guarantee persistence here too.
    const promise = this.transitionFn(callName, snapshot);
    void promise.catch((err) => {
      console.warn(`[sump] handoff "${callName}" transition warning:`, err);
    });

    const after = loadSumpChain();
    const persisted = after && after.partIndex === targetPart
      ? after
      : advanceSumpPart(callName, snapshot);

    this._lastTransition = {
      call: callName,
      targetPart,
      state: persisted,
    };
    return true;
  }

  private handleCompleteMission(): boolean {
    this._lastCompletedState = completeSumpMission();
    return true;
  }

  // ---- Internal Utilities -------------------------------------------------------------------------------------

  private updateBailiffs(nextCount: number): void {
    const state = setSumpBailiffsAlive(nextCount);
    this._bailiffsAlive = state.bailiffsAlive;
  }

  private buildCarrySnapshot(): SumpCarrySnapshot {
    const player = this.ctx?.player as
      | {
          health?: number;
          armor?: number;
          weapons?: {
            ids?: readonly string[];
            activeIndex?: number;
            ammoByWeapon?: Readonly<Record<string, number>>;
          };
        }
      | undefined;

    const snapshot: SumpCarrySnapshot = {
      bailiffsAlive: this._bailiffsAlive,
      elapsedDelta: Number.isFinite(this.runner.elapsed) ? this.runner.elapsed : undefined,
      deathsDelta: Number.isFinite(this.runner.deaths) ? this.runner.deaths : undefined,
    };
    const { progression } = this.ctx;
    if (progression) {
      const { hud, campaign } = this.ctx as unknown as { hud?: { report?: RunReport }; campaign?: { tally?(): MissionResult } };
      snapshot.sheet = {
        score: progression.score, kills: progression.kills, headshots: progression.headshots, vehicles: campaign?.tally?.().vehicles ?? 0,
        ...(hud?.report?.carry() ?? { counts: {}, tools: {} }),
      };
    }

    if (typeof player?.health === 'number' && Number.isFinite(player.health)) {
      snapshot.health = player.health;
    }
    if (typeof player?.armor === 'number' && Number.isFinite(player.armor)) {
      snapshot.armor = player.armor;
    }
    if (player?.weapons?.ids) {
      snapshot.weaponIds = player.weapons.ids;
    }
    if (typeof player?.weapons?.activeIndex === 'number') {
      snapshot.activeWeaponIndex = player.weapons.activeIndex;
    }
    if (player?.weapons?.ammoByWeapon) {
      snapshot.ammoByWeapon = player.weapons.ammoByWeapon;
    }

    const weapons = this.ctx.weapons;
    if (weapons?.owned) {
      const owned = [...weapons.owned];
      snapshot.weaponIds = owned;
      snapshot.activeWeaponIndex = Math.max(0, owned.indexOf(weapons.current));
      snapshot.ammoByWeapon = Object.fromEntries(owned.map(id => {
        const { mag, reserve } = weapons.ammo(id);
        return [id, mag + reserve];
      }));
    }
    return snapshot;
  }

  private resolveFlareSpillPosition(arg?: string): THREE.Vector3 {
    if (arg) {
      const mark = this.runner.mission.marks[arg.trim()];
      if (mark) {
        return new THREE.Vector3(mark.at[0], mark.at[1], mark.at[2]);
      }
    }
    const anchor = SUMP_DEEP_ANCHORS[SUMP_ANCHORS.deep.flareFireSpill];
    return new THREE.Vector3(anchor.at[0], anchor.at[1] + 1.2, anchor.at[2]);
  }

  private readPlayerPosition(): THREE.Vector3 | null {
    const p = this.ctx?.player as
      | { position?: { x: number; y: number; z: number } }
      | undefined;
    if (p?.position && Number.isFinite(p.position.x)) {
      this._playerPos.set(p.position.x, p.position.y, p.position.z);
      return this._playerPos;
    }
    if (this.runner?.feet && Number.isFinite(this.runner.feet.x)) {
      this._playerPos.set(this.runner.feet.x, this.runner.feet.y, this.runner.feet.z);
      return this._playerPos;
    }
    return null;
  }

  /** Null while a ride, a film or a death has the body. */
  private getPlayerSlurryActor(): { position: THREE.Vector3; velocity: THREE.Vector3 } | null {
    const p = this.ctx?.player;
    if (!p?.position || p.parked || p.alive === false) return null;
    this._slurryActor.position.copy(p.position);
    this._slurryActor.velocity.copy(p.velocity);
    if (p.grounded && p.position.x < SLURRY_TRENCH.x0 - 0.8) this._slurryBank.copy(p.position);
    return this._slurryActor;
  }

  /** `player.position` only mirrors the body, so what the guard decided goes through `teleport`: out of the trench at rest, or stopped at its middle. */
  private holdFromTrench(): void {
    const { player } = this.ctx, { position } = this._slurryActor;
    if (position.equals(player.position)) return;
    const rescued = position.y !== player.position.y;
    if (rescued && !Number.isNaN(this._slurryBank.x)) position.copy(this._slurryBank);
    // Stopped in the air he keeps his fall, or holding the key would hang him there.
    (player as { teleport(p: THREE.Vector3, yaw?: number, keepMotion?: boolean): void }).teleport(position, undefined, !rescued);
  }

  private readCameraLampPose(originOut: THREE.Vector3, forwardOut: THREE.Vector3): boolean {
    const cam = this.ctx?.render?.camera;
    if (cam && cam.position && typeof cam.getWorldDirection === 'function') {
      originOut.copy(cam.position);
      cam.getWorldDirection(forwardOut);
      return true;
    }
    const pos = this.readPlayerPosition();
    if (pos) {
      originOut.set(pos.x, pos.y + 1.65, pos.z);
      forwardOut.set(0, 0, -1);
      return true;
    }
    return false;
  }

  private attachHologramWallMesh(): void {
    const scene = this.ctx?.render?.scene;
    if (!scene || typeof scene.add !== 'function') return;
    if (!this._hologramWallMesh) {
      const mesh = this.visor.hologram.createWallMesh();
      const ring = SUMP_KETTLE_ANCHORS[SUMP_ANCHORS.kettle.hologramRing];
      mesh.position.set(ring.at[0], ring.at[1], ring.at[2]);
      mesh.visible = true;
      scene.add(mesh);
      this._hologramWallMesh = mesh;
    } else {
      this._hologramWallMesh.visible = true;
    }
  }

  private detachHologramWallMesh(): void {
    if (!this._hologramWallMesh) return;
    this._hologramWallMesh.visible = false;
    this._hologramWallMesh.parent?.remove(this._hologramWallMesh);
    this._hologramWallMesh = null;
  }

  private stepPackmuleDescent(dt: number): void {
    const descentSeconds = 8.0;
    this._packmuleProgress = Math.min(1, this._packmuleProgress + dt / descentSeconds);
    const segCount = EXFIL_PATH.length - 1;
    if (segCount <= 0) return;

    const scaled = this._packmuleProgress * segCount;
    const idx = Math.min(segCount - 1, Math.floor(scaled));
    const t = scaled - idx;
    const a = EXFIL_PATH[idx]!;
    const b = EXFIL_PATH[idx + 1]!;
    this._packmulePosition.set(
      a[0] + (b[0] - a[0]) * t,
      a[1] + (b[1] - a[1]) * t,
      a[2] + (b[2] - a[2]) * t,
    );
  }

  private resolveLiveTiamat(): TiamatAlly | null {
    const prog = this.ctx?.progression as
      | { callInsManager?: { tiamat?: TiamatAlly } }
      | undefined;
    return prog?.callInsManager?.tiamat ?? null;
  }

  private bindChainEvents(): void {
    this.unbindChainEvents();
    const events = this.ctx?.events as
      | { on?: (event: string, fn: (payload?: unknown) => void) => () => void }
      | undefined;
    if (!events || typeof events.on !== 'function') return;

    const offSpawn = events.on('enemy:spawned', (payload) => {
      const enemy = (payload as { enemy?: Enemy } | undefined)?.enemy;
      if (!enemy) return;
      const beat = this.runner.beat?.id;
      if (enemy.id === 'juggernaut' && (beat === SUMP_SECTIONS.lipJuggernaut || beat === SUMP_SECTIONS.lipDuel)) {
        if (!this.lipRig) {
          enemy.displayName = 'The Borer';
          this.lipDuelist = enemy;
          this.lipRig = mountLipBoss(this.ctx, enemy);
        }
        if (beat === SUMP_SECTIONS.lipJuggernaut) this.lipFilm.guard(enemy);
      } else if (enemy.id === 'damaged_titan') {
        enemy.groundY = PRESS.floorY;
        this.handleDamagedTitanDrop();
        this.titanRig = mountPressTitan(this.ctx, enemy, this._damagedTitan!);
      } else if (enemy.id === 'misprint') {
        this._liveMisprintEnemy = enemy;
        this.handleMisprintStart();
        this.misprintRig = mountMisprint(this.ctx, enemy, this._misprint!);
      }
    });
    // A body that drops under the last screen must not start a new chain after the mission has closed its own.
    const offKill = events.on('enemy:killed', payload => {
      if (!this._lastCompletedState) recordSumpKill(1);
      const kill = payload as KillEvent;
      if (kill?.enemy === this._liveMisprintEnemy) this._liveMisprintEnemy = null;
      if (kill?.enemy?.id === 'damaged_titan') this.runner.signal(SUMP_SIGNALS.titanDown);
      if (this._remainder && kill?.enemy) this.fight?.feed(this._remainder, kill);
    });
    const offSever = events.on('enemy:severed', () => {
      if (!this._lastCompletedState) recordSumpLimbSever(1);
    });
    this._eventUnsubs.push(offSpawn, offKill, offSever);
  }

  private unbindChainEvents(): void {
    while (this._eventUnsubs.length > 0) {
      const off = this._eventUnsubs.pop();
      try {
        off?.();
      } catch {
        // Ignore teardown errors on mocked event buses
      }
    }
  }

  // ---- Map 1 Friendly Gun Trucks (`AiVehicleFleet`) -----------------------------------------------------------

  private ensureRimFleet(): void {
    if (this._rimFleet) return;
    if (!this.ctx?.render?.scene || !this.ctx?.world || !this.ctx?.enemies) return;
    const fleet = new AiVehicleFleet(this.ctx);
    const t1Stops = RIM_ROADS.tally1.stops.map(s => s.at);
    const t2Stops = RIM_ROADS.tally2.stops.map(s => s.at);

    const truck1 = fleet.spawnGround({
      id: 'rim_guntruck_1',
      kind: 'jackal',
      laneId: 'sally',
      spawn: t1Stops[0]!,
      waypoints: t1Stops,
      gateWaypointIndex: 0,
      gateWaypoints: { 0: 'sally', 4: 'berm' },
      hpOverride: TRUCK_HP,
      speedScale: 0.55,
      label: 'TALLY 1',
    });
    truck1.combatHold = true;

    const truck2 = fleet.spawnGround({
      id: 'rim_guntruck_2',
      kind: 'jackal',
      laneId: 'sally',
      spawn: t2Stops[0]!,
      waypoints: t2Stops,
      gateWaypointIndex: 0,
      gateWaypoints: { 0: 'sally', 4: 'berm' },
      hpOverride: TRUCK_HP,
      speedScale: 0.55,
      label: 'TALLY 2',
    });
    truck2.combatHold = true;

    this._rimFleet = fleet;
  }

  // ---- Interactive Tallow Kit 3D Set Pieces -------------------------------------------------------------------

  private mountMapSetPieces(mapId: SumpMapId): void {
    const scene = this.ctx?.render?.scene;
    if (!scene || typeof scene.add !== 'function') return;

    if (this.ctx?.render?.materials) {
      bindTallowKit(this.ctx);
    }

    if (mapId === SUMP_MAPS.rim) {
      this.ensureRimFleet();
      return;
    }

    if (mapId === SUMP_MAPS.works) {
      for (const kind of MISPRINT_WINCHES) {
        if (this._misprintWinches[kind]) continue;
        const spec = WINCHES[kind];
        const anchor = SUMP_WORKS_ANCHORS[spec.anchor];
        const winch = createMisprintWinch(kind);
        winch.group.position.set(anchor.at[0], WORKS_HANG.craneRail, anchor.at[2]);
        // tallowKit pieces face +Z; Sump plan FACE yaws face -Z at yaw = 0.
        winch.group.rotation.y = anchor.yaw + Math.PI;
        winch.setShutterOpen(0);
        winch.setCoreGlow(0.35);
        winch.setLamp(0.4);
        scene.add(winch.group);
        this._misprintWinches[kind] = winch;
        this._winchShutterLevel[kind] = 0;
      }
      if (!this._misprintCableRig) {
        const winches = MISPRINT_WINCHES
          .map((kind) => this._misprintWinches[kind])
          .filter((w): w is MisprintWinch => Boolean(w));
        if (winches.length > 0) {
          const hang = SUMP_WORKS_ANCHORS[SUMP_ANCHORS.works.misprintSpawn];
          const pivot = new THREE.Group();
          pivot.name = 'misprint:body-pivot';
          pivot.position.set(hang.at[0], WORKS_HANG.misprint, hang.at[2]);
          pivot.rotation.y = hang.yaw + Math.PI;

          // Approximate standing heights (m) of neck/spine/chest on the 2.44 m Misprint rig.
          const baseY: Record<MisprintWinchKind, number> = { feed: 1.88, repair: 1.34, tether: 1.60 };
          const upAxis = new THREE.Vector3(0, 1, 0);
          const outDir = new THREE.Vector3();
          const makeAnchor = (kind: MisprintWinchKind): THREE.Object3D => {
            const fb = MISPRINT_CABLE_ANCHORS[kind];
            const node = new THREE.Object3D();
            node.name = `misprint:anchor:${kind}`;
            node.position.set(fb.pos[0], baseY[kind] + fb.pos[1], fb.pos[2]);
            outDir.set(fb.out[0], fb.out[1], fb.out[2]).normalize();
            node.quaternion.setFromUnitVectors(upAxis, outDir);
            pivot.add(node);
            return node;
          };
          const anchors: Record<MisprintWinchKind, THREE.Object3D> = {
            feed: makeAnchor('feed'),
            repair: makeAnchor('repair'),
            tether: makeAnchor('tether'),
          };
          scene.add(pivot);
          pivot.updateMatrixWorld(true);
          for (const w of winches) w.group.updateMatrixWorld(true);

          const rig = createMisprintCableRig({
            winches,
            anchors,
            floorY: WORKS_LV.floor,
            driveWinches: true,
          });
          scene.add(rig.group);
          this._misprintBodyPivot = pivot;
          this._misprintCableRig = rig;
        }
      }
    } else if (mapId === SUMP_MAPS.deep) {
      if (this._tallowLamps.length === 0) {
        const lights = this.ctx?.render?.lights;
        for (const id of TALLOW_LAMP_ORDER) {
          const anchor = SUMP_DEEP_ANCHORS[id];
          const lamp = createTallowLamp();
          lamp.group.position.set(anchor.at[0], DEEP_CEIL.line, anchor.at[2]);
          scene.add(lamp.group);
          lamp.group.updateMatrixWorld(true);
          if (lights) lamp.attachLight(lights);
          this._tallowLamps.push(lamp);
        }
      }
      if (!this._cageMonitor) {
        const anchor = SUMP_DEEP_ANCHORS[SUMP_ANCHORS.deep.cageMonitor];
        const monitor = createCrackedNewsMonitor();
        monitor.group.position.set(anchor.at[0] + 0.5, DEEP_LV.floor, anchor.at[2]);
        monitor.group.rotation.y = anchor.yaw + Math.PI;
        scene.add(monitor.group);
        this._cageMonitor = monitor;
      }
    } else if (mapId === SUMP_MAPS.kettle) {
      if (!this._boreLid) {
        const lidAnchor = SUMP_KETTLE_ANCHORS[SUMP_ANCHORS.kettle.boreLid];
        const lid = createBoreLid();
        lid.group.position.set(lidAnchor.at[0], LID.y, lidAnchor.at[2]);
        lid.setOpen(0);
        scene.add(lid.group);
        this._boreLid = lid;
      }
      if (this._lidBrakes.length === 0) {
        const brakeAnchors = [
          { anchor: SUMP_KETTLE_ANCHORS[SUMP_ANCHORS.kettle.lidBrake1], label: 'BRAKE 1' },
          { anchor: SUMP_KETTLE_ANCHORS[SUMP_ANCHORS.kettle.lidBrake2], label: 'BRAKE 2' },
        ] as const;
        for (const { anchor, label } of brakeAnchors) {
          const brake = createLidBrake({ label });
          brake.group.position.set(anchor.at[0], anchor.at[1], anchor.at[2]);
          brake.group.rotation.y = anchor.yaw + Math.PI;
          brake.setStrain(0.2);
          scene.add(brake.group);
          this._lidBrakes.push(brake);
        }
      }
      if (!this._remainderModel) {
        const colAnchor = SUMP_KETTLE_ANCHORS[SUMP_ANCHORS.kettle.remainderColumn];
        const model = createRemainderModel();
        model.group.position.set(colAnchor.at[0], colAnchor.at[1], colAnchor.at[2]);
        scene.add(model.group);
        this._remainderModel = model;
      }
    }
  }

  private syncMisprintWinches(dt: number): void {
    if (!this._misprint) return;
    for (const kind of MISPRINT_WINCHES) {
      const prop = this._misprintWinches[kind];
      if (!prop) continue;
      const snap = this._misprint.getWinch(kind);
      prop.group.position.set(snap.carriagePosition.x, WORKS_HANG.craneRail, snap.carriagePosition.z);
      prop.group.updateMatrixWorld(true);

      // When MisprintCableRig is mounted with driveWinches:true it drives drums, lamps, shutters, and hookBlock.
      if (this._misprintCableRig) continue;

      const destroyed = snap.state === 'destroyed';
      prop.setDestroyed(destroyed);
      if (destroyed) {
        this._winchShutterLevel[kind] = 0;
        continue;
      }

      const targetOpen = snap.state === 'open' ? 1 : 0;
      const prev = this._winchShutterLevel[kind];
      const next = prev + (targetOpen - prev) * Math.min(1, dt * 7);
      this._winchShutterLevel[kind] = next;
      prop.setShutterOpen(next);

      const strained = snap.animMove === 'winch_strain' || snap.state === 'open';
      prop.setCoreGlow(snap.state === 'open' ? 1.35 : strained ? 0.95 : 0.35);
      prop.setLamp(snap.state === 'open' ? 1.0 : 0.45);
      if (snap.animMove === 'winch_reel_in' || snap.animMove === 'winch_pay_out' || snap.animMove === 'winch_strain') {
        const dir = snap.animMove === 'winch_pay_out' ? -1 : 1;
        prop.drum.rotation.x += dt * 3.2 * dir;
      }
    }

    if (this._misprintBodyPivot) {
      if (this._liveMisprintEnemy?.alive) {
        this._misprintBodyPivot.position.copy(this._liveMisprintEnemy.position);
      } else {
        this._misprintBodyPivot.position.copy(this._misprint.position);
      }
      this._misprintBodyPivot.rotation.y = this._misprint.yaw;
      this._misprintBodyPivot.updateMatrixWorld(true);
    }
    if (this._misprintCableRig) {
      this._misprintCableRig.sync(this._misprint);
      this._misprintCableRig.update(dt);
    }
  }

  private syncKettleLidAndBrakes(dt: number): void {
    if (!this._boreLid && this._lidBrakes.length === 0) return;
    const state = this._remainder?.getModelState();
    if (!state) return;

    // Sync the two Lid Brake Housings (`lid_brake_1`, `lid_brake_2`)
    for (let i = 0; i < this._lidBrakes.length; i++) {
      const brake = this._lidBrakes[i]!;
      const bState = state.brakes[i];
      if (!bState) continue;
      const destroyed = bState === 'destroyed';
      brake.setDestroyed(destroyed);
      if (!destroyed) {
        brake.setStrain(bState === 'active' ? 0.9 : 0.25);
      } else if (state.lid === 'opening' || state.lid === 'half') {
        brake.disc.rotation.z += dt * 5.0;
      }
    }

    // Sync the 18 m twin-leaf Bore Lid (`closed` -> `half` -> `opening` -> `open`)
    if (this._boreLid) {
      const targetOpen = state.lid === 'open' || state.lid === 'opening'
        ? 1
        : state.lid === 'half'
          ? 1 / 3
          : 0;
      if (targetOpen > this._lidOpenProgress) {
        // Matches `lid_open` 4.0 s sweep duration in `docs/notes/sump-models.md` §5.2
        this._lidOpenProgress = Math.min(targetOpen, this._lidOpenProgress + dt / 4.0);
      } else {
        this._lidOpenProgress = targetOpen;
      }
      this._boreLid.setOpen(this._lidOpenProgress);
      if (state.lid === 'closed' && state.phase === 'open_lid') {
        this._lidShudderTime += dt;
        this._boreLid.setShudder(Math.sin(this._lidShudderTime * 11) * 0.45);
      } else {
        this._boreLid.setShudder(0);
      }
    }
  }

  private resetMapSetPieces(): void {
    for (const kind of MISPRINT_WINCHES) {
      const winch = this._misprintWinches[kind];
      if (!winch) continue;
      const anchor = SUMP_WORKS_ANCHORS[WINCHES[kind].anchor];
      winch.group.position.set(anchor.at[0], WORKS_HANG.craneRail, anchor.at[2]);
      winch.setDestroyed(false);
      winch.setShutterOpen(0);
      winch.setCoreGlow(0.35);
      winch.setLamp(0.4);
      this._winchShutterLevel[kind] = 0;
    }
    if (this._misprintBodyPivot) {
      const hang = SUMP_WORKS_ANCHORS[SUMP_ANCHORS.works.misprintSpawn];
      this._misprintBodyPivot.position.set(hang.at[0], WORKS_HANG.misprint, hang.at[2]);
      this._misprintBodyPivot.updateMatrixWorld(true);
    }
    this._misprintCableRig?.reset();
    for (const pane of this.brokenGlass) pane.visible = true;
    this.brokenGlass.length = 0;
    for (const lamp of this._tallowLamps) {
      lamp.setLit(true);
    }
    if (this._boreLid) {
      this._boreLid.setOpen(0);
      this._boreLid.setShudder(0);
    }
    for (const brake of this._lidBrakes) {
      brake.setDestroyed(false);
      brake.setStrain(0.2);
    }
    this._remainderModel?.reset();
  }

  private disposeMapSetPieces(): void {
    if (this._misprintCableRig) {
      this._misprintCableRig.dispose();
      this._misprintCableRig = null;
    }
    if (this._misprintBodyPivot) {
      this._misprintBodyPivot.parent?.remove(this._misprintBodyPivot);
      this._misprintBodyPivot = null;
    }

    for (const kind of MISPRINT_WINCHES) {
      const winch = this._misprintWinches[kind];
      if (!winch) continue;
      winch.group.parent?.remove(winch.group);
      winch.dispose();
    }
    this._misprintWinches = {};

    for (const lamp of this._tallowLamps) {
      lamp.group.parent?.remove(lamp.group);
      lamp.dispose();
    }
    this._tallowLamps = [];

    if (this._cageMonitor) {
      this._cageMonitor.group.parent?.remove(this._cageMonitor.group);
      this._cageMonitor.dispose();
      this._cageMonitor = null;
    }

    if (this._boreLid) {
      this._boreLid.group.parent?.remove(this._boreLid.group);
      this._boreLid.dispose();
      this._boreLid = null;
    }

    for (const brake of this._lidBrakes) {
      brake.group.parent?.remove(brake.group);
      brake.dispose();
    }
    this._lidBrakes = [];

    if (this._remainderModel) {
      this._remainderModel.group.parent?.remove(this._remainderModel.group);
      this._remainderModel.dispose();
      this._remainderModel = null;
    }
  }
}
