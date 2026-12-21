/**
 * Depth Darkness Grades, Helmet Lamp & Sequential Tallow Lamp Blackout for Campaign Mission 8 —
 * The Sump (`Form 7743-R`).
 *
 * Implements:
 * - 4 calibrated darkness grades (`surface` | `dim` | `deep` | `pitch`) with smooth interpolation
 *   across scene ambient, fog, light-volume floor, and exposure multipliers (`sump.setDarkness`).
 * - Per-map vertical depth bounds (`SUMP_MAP_DEPTH_BOUNDS`) for the 4 chained Sump maps.
 * - Player Helmet Lamp (`THREE.SpotLight` + target + optional `DynamicLightPool` volumetric fill)
 *   with auto-engage in `deep`/`pitch`, manual toggle, and Section 14 (`tallow_blackout`)
 *   damaged 40% flicker mode (`flicker_40`).
 * - 8-lamp sequential blackout (`triggerLampSnapOff` / `sump.lampSnapOff`) walking down
 *   `tallow_lamp_1..8` at configurable cadence (default 0.55 s) and dropping darkness to `'pitch'`
 *   when lamp 8 dies.
 * - Temporary Kiln / burning-tallow firelight pulses (`pulseFireLight`) that cut cleanly through
 *   `'pitch'` darkness via both `DynamicLights` and a scene `THREE.PointLight`.
 */
import * as THREE from 'three';
import type { DynamicLights } from '../../core/contracts';
import { SUMP_ANCHORS, SUMP_MAPS, type SumpMapId } from './ids';

export type SumpDarknessGrade = 'surface' | 'dim' | 'deep' | 'pitch';
export type HelmetLampMode = 'off' | 'normal' | 'flicker_40';
export type LampSnapOrder = 'forward' | 'reverse';

export interface SumpDarknessPreset {
  readonly grade: SumpDarknessGrade;
  /** Multiplier applied to scene ambient lights and `opAmbientFloor` (1.0 -> 0.02 in pitch black). */
  readonly ambientScale: number;
  /** Scene exposure multiplier (1.0 on surface -> 0.55 in pitch black). */
  readonly exposureScale: number;
  /** Linear `THREE.Fog` near distance in metres. */
  readonly fogNear: number;
  /** Linear `THREE.Fog` far distance / volumetric fog `maxDistance` in metres. */
  readonly fogFar: number;
  /** Exponential / volumetric fog density. */
  readonly fogDensity: number;
  /** Fog colour hex for Three.js `scene.fog`. */
  readonly fogColor: number;
  /** Whether the helmet lamp automatically engages when entering this grade. */
  readonly helmetLampDefault: boolean;
  /** Nominal helmet lamp intensity (candela / Three.js SpotLight intensity) in this grade. */
  readonly helmetLampIntensity: number;
  /** Helmet lamp throw distance in metres. */
  readonly helmetLampRange: number;
  /** Helmet lamp cone half-angle in radians. */
  readonly helmetLampAngle: number;
}

export const SUMP_DARKNESS_PRESETS: Readonly<Record<SumpDarknessGrade, SumpDarknessPreset>> = {
  surface: {
    grade: 'surface',
    ambientScale: 1.0,
    exposureScale: 1.0,
    fogNear: 24,
    fogFar: 220,
    fogDensity: 0.007,
    fogColor: 0x0f1620,
    helmetLampDefault: false,
    helmetLampIntensity: 18,
    helmetLampRange: 28,
    helmetLampAngle: Math.PI / 6,
  },
  dim: {
    grade: 'dim',
    ambientScale: 0.55,
    exposureScale: 0.88,
    fogNear: 12,
    fogFar: 110,
    fogDensity: 0.015,
    fogColor: 0x12110e,
    helmetLampDefault: false,
    helmetLampIntensity: 28,
    helmetLampRange: 30,
    helmetLampAngle: Math.PI / 6.5,
  },
  deep: {
    grade: 'deep',
    ambientScale: 0.16,
    exposureScale: 0.72,
    fogNear: 4,
    fogFar: 46,
    fogDensity: 0.032,
    fogColor: 0x07080a,
    helmetLampDefault: true,
    helmetLampIntensity: 65,
    helmetLampRange: 34,
    helmetLampAngle: Math.PI / 7,
  },
  pitch: {
    grade: 'pitch',
    ambientScale: 0.02,
    exposureScale: 0.55,
    fogNear: 1.5,
    fogFar: 18,
    fogDensity: 0.068,
    fogColor: 0x020203,
    helmetLampDefault: true,
    helmetLampIntensity: 105,
    helmetLampRange: 26,
    helmetLampAngle: Math.PI / 8,
  },
} as const;

export interface SumpMapDepthBounds {
  readonly bottomY: number;
  readonly fellOutY: number;
  readonly defaultGrade: SumpDarknessGrade;
}

/** Per-map vertical floor / abyss kill-plane bounds for the 4 chained Sump maps. */
export const SUMP_MAP_DEPTH_BOUNDS: Readonly<Record<SumpMapId, SumpMapDepthBounds>> = {
  [SUMP_MAPS.rim]: { bottomY: -22, fellOutY: -36, defaultGrade: 'surface' },
  [SUMP_MAPS.works]: { bottomY: -40, fellOutY: -56, defaultGrade: 'dim' },
  [SUMP_MAPS.deep]: { bottomY: -24, fellOutY: -40, defaultGrade: 'deep' },
  [SUMP_MAPS.kettle]: { bottomY: -18, fellOutY: -34, defaultGrade: 'dim' },
} as const;

export const TALLOW_LAMP_IDS = SUMP_ANCHORS.deep.tallowLamps;
export const DEFAULT_LAMP_SNAP_CADENCE = 0.55;
export const DEFAULT_TRANSITION_SECONDS = 1.2;
export const KILN_FIRE_COLOR = 0xff7b29;
export const HELMET_LAMP_COLOR = 0xdceaff;
const MAX_FIRE_PULSES = 16;

export interface SumpFogTarget {
  density: number;
  maxDistance: number;
  bakedGain?: number;
  moonGain?: number;
}

export interface SumpDepthDarkOptions {
  /** Optional Three.js Scene to attach Helmet Lamp + Kiln firelight and drive `scene.fog`. */
  scene?: THREE.Scene;
  /** Optional `DynamicLights` / `DynamicLightPool` for volumetric beam fill, lamp fixtures, and fire flashes. */
  dynamicLights?: DynamicLights;
  /** Optional volumetric `FogSettings` (from `Renderer.fog`). */
  fogSettings?: SumpFogTarget;
  /** Optional `EngineUniforms.opAmbientFloor` vector scaled down in deep/pitch grades. */
  ambientFloor?: THREE.Vector3;
  /** Optional ambient/hemisphere lights whose base intensities scale with `ambientScale`. */
  ambientLights?: readonly (THREE.AmbientLight | THREE.HemisphereLight)[];
  /** Optional callback invoked whenever effective exposure multiplier updates. */
  onExposureChange?: (exposureScale: number) => void;
  /** Optional callback invoked whenever interpolated `ambientScale` updates. */
  onAmbientChange?: (ambientScale: number) => void;
  /** Initial darkness grade (defaults to `'surface'`). */
  initialGrade?: SumpDarknessGrade;
  /** Smooth transition time in seconds between darkness grades (defaults to `1.2`). */
  transitionSeconds?: number;
  /** Default interval between sequential lamp snap-offs in seconds (defaults to `0.55`). */
  lampSnapCadence?: number;
}

export type LampSnapCallback = (lampIndex: number, lampId: string, remainingLamps: number) => void;

export interface LampSnapOffOptions {
  /** Number of lamps in the sequence (defaults to 8 for `tallow_lamp_1..8`). */
  lampCount?: number;
  /** Seconds between each lamp snapping off (defaults to `0.55`). */
  cadenceSeconds?: number;
  /** `'forward'` snaps `0..N-1` (`tallow_lamp_1..8`), `'reverse'` snaps `N-1..0`. Defaults to `'forward'`. */
  order?: LampSnapOrder;
  /** Invoked each time a lamp snaps off (for visual fixture toggle + breaker clack SFX). */
  onLampOff?: LampSnapCallback;
  /** Invoked once the final lamp dies and darkness drops to `'pitch'`. */
  onComplete?: () => void;
  /** Optional `DynamicLightPool` fixture IDs indexed `0..N-1` to auto-disable as each lamp dies. */
  fixtureIds?: readonly (number | null | undefined)[];
  /** Snap the first lamp immediately on trigger (`true`, default) or after one cadence (`false`). */
  immediateFirst?: boolean;
  /** Optional helmet lamp mode to apply when blackout finishes (e.g. `'flicker_40'`). */
  completeHelmetMode?: HelmetLampMode;
  /** Whether the final drop to `'pitch'` snaps instantly (`false` = brisk fade). */
  instantPitch?: boolean;
}

export interface SumpDepthDarkSnapshot {
  readonly targetGrade: SumpDarknessGrade;
  readonly ambientScale: number;
  readonly exposureScale: number;
  readonly effectiveExposureScale: number;
  readonly fogNear: number;
  readonly fogFar: number;
  readonly fogDensity: number;
  readonly helmetLampMode: HelmetLampMode;
  readonly helmetLampBaseIntensity: number;
  readonly helmetLampIntensity: number;
  readonly helmetLampRange: number;
  readonly helmetLampAngle: number;
  readonly blackoutActive: boolean;
  readonly blackoutCompleted: boolean;
  readonly lampsSnappedOff: number;
  readonly activeFireLightIntensity: number;
  readonly activeFireLightCount: number;
}

interface ActiveFirePulse {
  position: THREE.Vector3;
  peakIntensity: number;
  radius: number;
  remaining: number;
  duration: number;
  phase: number;
}

/**
 * Deterministic Section 14 (`tallow_blackout`) damaged-helmet-lamp flicker envelope.
 * Centered around ~40% of normal lamp output with realistic brownout dips and micro-flutter.
 */
export function computeFlicker40Factor(timeSec: number): number {
  if (!Number.isFinite(timeSec)) return 0.4;
  const wave =
    0.40
    + 0.055 * Math.sin(timeSec * 19.3)
    + 0.045 * Math.sin(timeSec * 47.7 + 1.1)
    + 0.030 * Math.cos(timeSec * 83.1 + 2.4);
  const stutter = Math.sin(timeSec * 4.8) * Math.sin(timeSec * 13.7);
  const dip = stutter > 0.82 ? 0.24 : stutter < -0.88 ? 0.36 : 1.0;
  return Math.max(0.06, Math.min(0.52, wave * dip));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function smoothstep01(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * (3 - 2 * c);
}

const _tmpDir = new THREE.Vector3();
const _tmpBeamPos = new THREE.Vector3();
const _tmpColor = new THREE.Color();

export class SumpDepthDarkController {
  readonly helmetLamp: THREE.SpotLight;
  readonly helmetLampTarget: THREE.Object3D;
  readonly fireLight: THREE.PointLight;

  private readonly scene: THREE.Scene | null;
  private readonly dynamicLights: DynamicLights | null;
  private readonly fogSettings: SumpFogTarget | null;
  private readonly ambientFloor: THREE.Vector3 | null;
  private readonly baseAmbientFloor: THREE.Vector3;
  private readonly ambientLights: readonly { light: THREE.AmbientLight | THREE.HemisphereLight; baseIntensity: number }[];
  private readonly onExposureChange: ((exposureScale: number) => void) | null;
  private readonly onAmbientChange: ((ambientScale: number) => void) | null;
  private readonly transitionSeconds: number;
  private readonly defaultLampSnapCadence: number;
  private readonly initialGrade: SumpDarknessGrade;

  // Darkness interpolation state
  private targetGrade: SumpDarknessGrade;
  private fromAmbient: number;
  private fromExposure: number;
  private fromFogNear: number;
  private fromFogFar: number;
  private fromFogDensity: number;
  private fromFogColor = new THREE.Color();
  private fromLampIntensity: number;
  private fromLampRange: number;
  private fromLampAngle: number;
  private blendT = 1;
  private blendDuration: number;

  // Current interpolated values
  private curAmbient: number;
  private curExposure: number;
  private curFogNear: number;
  private curFogFar: number;
  private curFogDensity: number;
  private curFogColor = new THREE.Color();
  private curLampBaseIntensity: number;
  private curLampRange: number;
  private curLampAngle: number;

  // Helmet lamp state
  private helmetLampMode: HelmetLampMode;
  private manualLampOverride = false;
  private flickerTime = 0;
  private curLampEffectiveIntensity = 0;

  // 8-lamp sequential blackout state (`tallow_lamp_1..8`)
  private blackoutActive = false;
  private blackoutCompleted = false;
  private blackoutLampCount: number = TALLOW_LAMP_IDS.length;
  private blackoutSnapped = 0;
  private blackoutCadence = DEFAULT_LAMP_SNAP_CADENCE;
  private blackoutAccum = 0;
  private blackoutOrder: LampSnapOrder = 'forward';
  private blackoutOnLampOff: LampSnapCallback | null = null;
  private blackoutOnComplete: (() => void) | null = null;
  private blackoutFixtureIds: readonly (number | null | undefined)[] | null = null;
  private blackoutCompleteHelmetMode: HelmetLampMode | null = null;
  private blackoutInstantPitch = false;

  // Temporary Kiln / tallow firelight pulses
  private readonly firePulses: ActiveFirePulse[] = [];
  private fireClock = 0;
  private curFireIntensity = 0;
  private curEffectiveExposure: number;

  constructor(options: SumpDepthDarkOptions = {}) {
    this.scene = options.scene ?? null;
    this.dynamicLights = options.dynamicLights ?? null;
    this.fogSettings = options.fogSettings ?? null;
    this.ambientFloor = options.ambientFloor ?? null;
    this.baseAmbientFloor = options.ambientFloor
      ? options.ambientFloor.clone()
      : new THREE.Vector3(0.05, 0.065, 0.09);
    this.ambientLights = (options.ambientLights ?? []).map(light => ({
      light,
      baseIntensity: light.intensity,
    }));
    this.onExposureChange = options.onExposureChange ?? null;
    this.onAmbientChange = options.onAmbientChange ?? null;
    this.transitionSeconds = Math.max(0, options.transitionSeconds ?? DEFAULT_TRANSITION_SECONDS);
    this.defaultLampSnapCadence = Math.max(0.05, options.lampSnapCadence ?? DEFAULT_LAMP_SNAP_CADENCE);
    this.initialGrade = options.initialGrade ?? 'surface';

    const preset = SUMP_DARKNESS_PRESETS[this.initialGrade];
    this.targetGrade = this.initialGrade;
    this.blendDuration = this.transitionSeconds;

    this.curAmbient = this.fromAmbient = preset.ambientScale;
    this.curExposure = this.fromExposure = preset.exposureScale;
    this.curEffectiveExposure = preset.exposureScale;
    this.curFogNear = this.fromFogNear = preset.fogNear;
    this.curFogFar = this.fromFogFar = preset.fogFar;
    this.curFogDensity = this.fromFogDensity = preset.fogDensity;
    this.curFogColor.setHex(preset.fogColor);
    this.fromFogColor.setHex(preset.fogColor);
    this.curLampBaseIntensity = this.fromLampIntensity = preset.helmetLampIntensity;
    this.curLampRange = this.fromLampRange = preset.helmetLampRange;
    this.curLampAngle = this.fromLampAngle = preset.helmetLampAngle;

    this.helmetLampMode = preset.helmetLampDefault ? 'normal' : 'off';

    // Real Three.js SpotLight for the player's helmet lamp
    this.helmetLamp = new THREE.SpotLight(
      HELMET_LAMP_COLOR,
      0,
      preset.helmetLampRange,
      preset.helmetLampAngle,
      0.42,
      1.6,
    );
    this.helmetLamp.name = 'sump-helmet-lamp';
    this.helmetLamp.visible = false;
    this.helmetLampTarget = this.helmetLamp.target;
    this.helmetLampTarget.name = 'sump-helmet-lamp-target';
    this.helmetLampTarget.position.set(0, 0, -10);

    // Warm dynamic point light for Kiln / burning-tallow firelight boosts
    this.fireLight = new THREE.PointLight(KILN_FIRE_COLOR, 0, 16, 1.8);
    this.fireLight.name = 'sump-kiln-firelight';
    this.fireLight.visible = false;

    if (this.scene) {
      this.scene.add(this.helmetLamp);
      this.scene.add(this.helmetLampTarget);
      this.scene.add(this.fireLight);
    }

    this.applyHelmetLampIntensity();
    this.applySceneOutputs();
  }

  /**
   * Transition scene darkness to `grade` (`sump.setDarkness`).
   * Auto-engages helmet lamp in `'deep'`/`'pitch'` unless manually overridden or in `'flicker_40'`.
   */
  setDarkness(grade: SumpDarknessGrade, instant = false): void {
    const preset = SUMP_DARKNESS_PRESETS[grade];
    this.targetGrade = grade;

    // Auto-engage in deep/pitch; preserve damaged `flicker_40` if already active!
    if (!this.manualLampOverride && this.helmetLampMode !== 'flicker_40') {
      this.helmetLampMode = preset.helmetLampDefault ? 'normal' : 'off';
    }

    if (instant || this.transitionSeconds <= 0) {
      this.blendT = 1;
      this.curAmbient = this.fromAmbient = preset.ambientScale;
      this.curExposure = this.fromExposure = preset.exposureScale;
      this.curFogNear = this.fromFogNear = preset.fogNear;
      this.curFogFar = this.fromFogFar = preset.fogFar;
      this.curFogDensity = this.fromFogDensity = preset.fogDensity;
      this.curFogColor.setHex(preset.fogColor);
      this.fromFogColor.setHex(preset.fogColor);
      this.curLampBaseIntensity = this.fromLampIntensity = preset.helmetLampIntensity;
      this.curLampRange = this.fromLampRange = preset.helmetLampRange;
      this.curLampAngle = this.fromLampAngle = preset.helmetLampAngle;
      this.applyHelmetLampIntensity();
      this.applySceneOutputs();
      return;
    }

    // Snapshot current interpolated state as the new blend origin.
    this.fromAmbient = this.curAmbient;
    this.fromExposure = this.curExposure;
    this.fromFogNear = this.curFogNear;
    this.fromFogFar = this.curFogFar;
    this.fromFogDensity = this.curFogDensity;
    this.fromFogColor.copy(this.curFogColor);
    this.fromLampIntensity = this.curLampBaseIntensity;
    this.fromLampRange = this.curLampRange;
    this.fromLampAngle = this.curLampAngle;
    this.blendDuration = this.transitionSeconds;
    this.blendT = 0;

    this.applyHelmetLampIntensity();
  }

  /** Explicitly set helmet lamp mode (`'off'`, `'normal'`, or Section 14 `'flicker_40'`). */
  setHelmetLampMode(mode: HelmetLampMode, markManualOverride = true): void {
    this.helmetLampMode = mode;
    if (markManualOverride) {
      this.manualLampOverride = mode !== 'flicker_40';
    }
    this.applyHelmetLampIntensity();
  }

  /** Player manual toggle between `'off'` and `'normal'` (clears `'flicker_40'` only to `'off'`). */
  toggleHelmetLamp(): HelmetLampMode {
    const next: HelmetLampMode = this.helmetLampMode === 'off' ? 'normal' : 'off';
    this.setHelmetLampMode(next, true);
    return next;
  }

  /** Re-enable automatic helmet lamp engagement on darkness grade changes. */
  clearManualLampOverride(): void {
    this.manualLampOverride = false;
  }

  /** Position and aim the player's Helmet Lamp (`THREE.SpotLight` + target). */
  updateHelmetLampPose(origin: THREE.Vector3, forward: THREE.Vector3): void {
    this.helmetLamp.position.copy(origin);
    _tmpDir.copy(forward);
    if (_tmpDir.lengthSq() < 1e-6) {
      _tmpDir.set(0, 0, -1);
    } else {
      _tmpDir.normalize();
    }
    this.helmetLampTarget.position
      .copy(origin)
      .addScaledVector(_tmpDir, Math.max(4, this.curLampRange));
    this.helmetLamp.updateMatrixWorld();
    this.helmetLampTarget.updateMatrixWorld();
  }

  /**
   * Trigger the 8-lamp sequential blackout (`sump.lampSnapOff`) for `tallow_lamp_1..8`.
   * Snaps lamps off one-by-one walking toward the player at `cadenceSeconds` (default `0.55` s),
   * invoking `onLampOff(lampIndex, lampId, remaining)` on every snap and automatically dropping
   * darkness to `'pitch'` when the final lamp dies.
   */
  triggerLampSnapOff(options?: LampSnapOffOptions): void;
  triggerLampSnapOff(onLampOff: LampSnapCallback, cadenceSeconds?: number): void;
  triggerLampSnapOff(
    optionsOrCallback?: LampSnapOffOptions | LampSnapCallback,
    cadenceSecondsArg?: number,
  ): void {
    const opts: LampSnapOffOptions =
      typeof optionsOrCallback === 'function'
        ? { onLampOff: optionsOrCallback, cadenceSeconds: cadenceSecondsArg }
        : (optionsOrCallback ?? {});

    const lampCount = Math.max(1, Math.floor(opts.lampCount ?? TALLOW_LAMP_IDS.length));
    const cadence = Math.max(0.01, opts.cadenceSeconds ?? this.defaultLampSnapCadence);

    this.blackoutActive = true;
    this.blackoutCompleted = false;
    this.blackoutLampCount = lampCount;
    this.blackoutSnapped = 0;
    this.blackoutCadence = cadence;
    this.blackoutAccum = 0;
    this.blackoutOrder = opts.order ?? 'forward';
    this.blackoutOnLampOff = opts.onLampOff ?? null;
    this.blackoutOnComplete = opts.onComplete ?? null;
    this.blackoutFixtureIds = opts.fixtureIds ?? null;
    this.blackoutCompleteHelmetMode = opts.completeHelmetMode ?? null;
    this.blackoutInstantPitch = Boolean(opts.instantPitch);

    if (opts.immediateFirst !== false) {
      this.snapNextLamp();
    }
  }

  /** Cancel an in-progress lamp snap-off sequence without changing current darkness. */
  cancelLampSnapOff(): void {
    this.blackoutActive = false;
    this.blackoutAccum = 0;
  }

  /**
   * Inject a temporary Kiln / burning-tallow firelight boost so flames cut cleanly through
   * `'pitch'` darkness. Immediately pushes to `DynamicLights.flash()` when wired and drives the
   * controller's warm `fireLight` point light + subtle pitch-dark exposure lift.
   */
  pulseFireLight(
    pos: THREE.Vector3,
    intensity = 65,
    duration = 0.65,
    radius = 16,
  ): void {
    if (!Number.isFinite(intensity) || intensity <= 0) return;
    if (!Number.isFinite(duration) || duration <= 0) return;
    const safeRadius = Number.isFinite(radius) && radius > 0 ? radius : 16;

    if (this.firePulses.length >= MAX_FIRE_PULSES) {
      // Drop the weakest remaining pulse so fresh Kiln bursts always register.
      let weakestIdx = 0;
      let weakestVal = Infinity;
      for (let i = 0; i < this.firePulses.length; i++) {
        const p = this.firePulses[i]!;
        const v = p.peakIntensity * (p.remaining / p.duration);
        if (v < weakestVal) {
          weakestVal = v;
          weakestIdx = i;
        }
      }
      this.firePulses.splice(weakestIdx, 1);
    }

    this.firePulses.push({
      position: pos.clone(),
      peakIntensity: intensity,
      radius: safeRadius,
      remaining: duration,
      duration,
      phase: this.fireClock * 17.3 + this.firePulses.length * 1.9,
    });

    this.dynamicLights?.flash(pos, KILN_FIRE_COLOR, intensity, safeRadius, duration);
    this.recomputeFireLight();
    this.applySceneOutputs();
  }

  /**
   * Step darkness interpolation, helmet lamp flicker, sequential blackout timers, and active Kiln
   * firelight pulses. Optionally pass player camera `origin` and `forward` to aim the Helmet Lamp
   * and emit volumetric beam fill into `DynamicLightPool`.
   */
  update(dt: number, origin?: THREE.Vector3, forward?: THREE.Vector3): void {
    if (!Number.isFinite(dt) || dt <= 0) return;

    this.flickerTime += dt;
    this.fireClock += dt;

    // 1. Advance sequential tallow lamp blackout (`tallow_lamp_1..8`)
    if (this.blackoutActive) {
      this.blackoutAccum += dt;
      while (this.blackoutActive && this.blackoutAccum >= this.blackoutCadence) {
        this.blackoutAccum -= this.blackoutCadence;
        this.snapNextLamp();
      }
    }

    // 2. Smoothly interpolate darkness parameters toward target preset
    if (this.blendT < 1) {
      this.blendT = Math.min(1, this.blendT + dt / Math.max(1e-4, this.blendDuration));
      const s = smoothstep01(this.blendT);
      const target = SUMP_DARKNESS_PRESETS[this.targetGrade];
      this.curAmbient = lerp(this.fromAmbient, target.ambientScale, s);
      this.curExposure = lerp(this.fromExposure, target.exposureScale, s);
      this.curFogNear = lerp(this.fromFogNear, target.fogNear, s);
      this.curFogFar = lerp(this.fromFogFar, target.fogFar, s);
      this.curFogDensity = lerp(this.fromFogDensity, target.fogDensity, s);
      _tmpColor.setHex(target.fogColor);
      this.curFogColor.copy(this.fromFogColor).lerp(_tmpColor, s);
      this.curLampBaseIntensity = lerp(this.fromLampIntensity, target.helmetLampIntensity, s);
      this.curLampRange = lerp(this.fromLampRange, target.helmetLampRange, s);
      this.curLampAngle = lerp(this.fromLampAngle, target.helmetLampAngle, s);
    }

    // 3. Decay temporary Kiln / tallow firelight pulses
    for (let i = this.firePulses.length - 1; i >= 0; i--) {
      const p = this.firePulses[i]!;
      p.remaining -= dt;
      if (p.remaining <= 0) {
        this.firePulses.splice(i, 1);
      }
    }
    this.recomputeFireLight();

    // 4. Update Helmet Lamp intensity & pose
    this.applyHelmetLampIntensity();
    if (origin && forward) {
      this.updateHelmetLampPose(origin, forward);
      // Emit subtle forward beam bounce into DynamicLightPool so volumetric fog lights up in the cone.
      if (this.dynamicLights && this.curLampEffectiveIntensity > 0.5) {
        _tmpDir.copy(forward);
        if (_tmpDir.lengthSq() > 1e-6) {
          _tmpDir.normalize();
          _tmpBeamPos.copy(origin).addScaledVector(_tmpDir, 3.5);
          this.dynamicLights.flash(
            _tmpBeamPos,
            HELMET_LAMP_COLOR,
            this.curLampEffectiveIntensity * 0.45,
            Math.max(6, this.curLampRange * 0.45),
            Math.max(dt * 1.5, 0.04),
          );
        }
      }
    }

    // 5. Push updated ambient/fog/exposure multipliers to wired scene & renderer targets
    this.applySceneOutputs();
  }

  /** Readonly diagnostic/gameplay snapshot of current darkness, lamp, blackout, and firelight state. */
  getState(): SumpDepthDarkSnapshot {
    return {
      targetGrade: this.targetGrade,
      ambientScale: this.curAmbient,
      exposureScale: this.curExposure,
      effectiveExposureScale: this.curEffectiveExposure,
      fogNear: this.curFogNear,
      fogFar: this.curFogFar,
      fogDensity: this.curFogDensity,
      helmetLampMode: this.helmetLampMode,
      helmetLampBaseIntensity: this.curLampBaseIntensity,
      helmetLampIntensity: this.curLampEffectiveIntensity,
      helmetLampRange: this.curLampRange,
      helmetLampAngle: this.curLampAngle,
      blackoutActive: this.blackoutActive,
      blackoutCompleted: this.blackoutCompleted,
      lampsSnappedOff: this.blackoutSnapped,
      activeFireLightIntensity: this.curFireIntensity,
      activeFireLightCount: this.firePulses.length,
    };
  }

  /** Reset controller back to its initial grade, clearing blackout timers and firelight pulses. */
  reset(): void {
    this.blackoutActive = false;
    this.blackoutCompleted = false;
    this.blackoutSnapped = 0;
    this.blackoutAccum = 0;
    this.firePulses.length = 0;
    this.curFireIntensity = 0;
    this.flickerTime = 0;
    this.fireClock = 0;
    this.manualLampOverride = false;
    this.helmetLampMode = SUMP_DARKNESS_PRESETS[this.initialGrade].helmetLampDefault ? 'normal' : 'off';
    this.setDarkness(this.initialGrade, true);
    this.recomputeFireLight();
    this.applySceneOutputs();
  }

  /** Detach lights from the scene and clear transient state. */
  dispose(): void {
    this.blackoutActive = false;
    this.firePulses.length = 0;
    this.helmetLamp.intensity = 0;
    this.helmetLamp.visible = false;
    this.fireLight.intensity = 0;
    this.fireLight.visible = false;
    if (this.scene) {
      this.scene.remove(this.helmetLamp);
      this.scene.remove(this.helmetLampTarget);
      this.scene.remove(this.fireLight);
    }
  }

  private snapNextLamp(): void {
    const step = this.blackoutSnapped;
    const lampIndex =
      this.blackoutOrder === 'reverse'
        ? this.blackoutLampCount - 1 - step
        : step;
    const lampId = TALLOW_LAMP_IDS[lampIndex] ?? `tallow_lamp_${lampIndex + 1}`;
    this.blackoutSnapped++;
    const remaining = Math.max(0, this.blackoutLampCount - this.blackoutSnapped);

    // Automatically turn off the matching DynamicLightPool fixture if provided.
    const fixtureId = this.blackoutFixtureIds?.[lampIndex];
    if (typeof fixtureId === 'number' && this.dynamicLights?.setFixtureEnabled) {
      this.dynamicLights.setFixtureEnabled(fixtureId, false);
    }

    this.blackoutOnLampOff?.(lampIndex, lampId, remaining);

    if (this.blackoutSnapped >= this.blackoutLampCount) {
      this.blackoutActive = false;
      this.blackoutCompleted = true;
      if (this.blackoutCompleteHelmetMode !== null) {
        this.setHelmetLampMode(this.blackoutCompleteHelmetMode, false);
      }
      this.setDarkness('pitch', this.blackoutInstantPitch);
      this.blackoutOnComplete?.();
    }
  }

  private applyHelmetLampIntensity(): void {
    let intensity = 0;
    if (this.helmetLampMode === 'normal') {
      intensity = this.curLampBaseIntensity;
    } else if (this.helmetLampMode === 'flicker_40') {
      intensity = this.curLampBaseIntensity * computeFlicker40Factor(this.flickerTime);
    }
    this.curLampEffectiveIntensity = intensity;
    this.helmetLamp.intensity = intensity;
    this.helmetLamp.distance = this.curLampRange;
    this.helmetLamp.angle = this.curLampAngle;
    this.helmetLamp.visible = intensity > 0.01;
  }

  private recomputeFireLight(): void {
    if (this.firePulses.length === 0) {
      this.curFireIntensity = 0;
      this.fireLight.intensity = 0;
      this.fireLight.visible = false;
      this.curEffectiveExposure = this.curExposure;
      return;
    }

    let totalIntensity = 0;
    let strongest: ActiveFirePulse | null = null;
    let strongestVal = -1;

    for (const p of this.firePulses) {
      const ratio = Math.max(0, p.remaining) / p.duration;
      // Warm organic flame flicker atop smooth quadratic decay
      const flameFlutter = 0.88 + 0.12 * Math.sin(this.fireClock * 26 + p.phase);
      const val = p.peakIntensity * ratio * ratio * flameFlutter;
      totalIntensity += val;
      if (val > strongestVal) {
        strongestVal = val;
        strongest = p;
      }
    }

    this.curFireIntensity = totalIntensity;
    if (strongest && totalIntensity > 0.05) {
      this.fireLight.position.copy(strongest.position);
      this.fireLight.intensity = Math.min(totalIntensity, 240);
      this.fireLight.distance = strongest.radius;
      this.fireLight.visible = true;
      this.fireLight.updateMatrixWorld();
    } else {
      this.fireLight.intensity = 0;
      this.fireLight.visible = false;
    }

    // Subtle exposure lift in dark grades so burning tallow/Kiln flames cut cleanly through pitch black.
    const fireBoostNorm = Math.min(1, totalIntensity / 80);
    const darknessRoom = Math.max(0, 1 - this.curExposure);
    this.curEffectiveExposure = Math.min(1.05, this.curExposure + darknessRoom * 0.42 * fireBoostNorm);
  }

  private applySceneOutputs(): void {
    if (this.scene?.fog) {
      if (this.scene.fog instanceof THREE.Fog) {
        this.scene.fog.near = this.curFogNear;
        this.scene.fog.far = this.curFogFar;
        this.scene.fog.color.copy(this.curFogColor);
      } else if (this.scene.fog instanceof THREE.FogExp2) {
        this.scene.fog.density = this.curFogDensity;
        this.scene.fog.color.copy(this.curFogColor);
      }
    }

    if (this.fogSettings) {
      this.fogSettings.density = this.curFogDensity;
      this.fogSettings.maxDistance = this.curFogFar;
    }

    if (this.ambientFloor) {
      this.ambientFloor.copy(this.baseAmbientFloor).multiplyScalar(this.curAmbient);
    }

    for (const entry of this.ambientLights) {
      entry.light.intensity = entry.baseIntensity * this.curAmbient;
    }

    this.onAmbientChange?.(this.curAmbient);
    this.onExposureChange?.(this.curEffectiveExposure);
  }
}
