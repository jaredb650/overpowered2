/**
 * Mission 8 (The Sump) Seraphim Visor Interference & Section 19 Full Hijack Controller.
 *
 * Handles:
 *  1. Section 18 Phase 2 Subtle Tag-Peel (`triggerTagPeel(level: 1 | 2)`):
 *     Momentarily replaces Bureau euphemistic target tags (`HOSTILE BIOMASS`,
 *     `DEFECTIVE UNIT`, etc.) with raw golden Seraphim truth tags (`HOLDFAST CIVILIAN`,
 *     `CLONE 7712-419`, `BATCH 7712-388`) and subtle gold scanline flicker.
 *  2. Section 19 Full Visor Hijack State Machine (`seraphim_hack`):
 *       `idle`
 *        -> `orion_intro`       (`startHijack` / `sump.seraphimHijackStart`):
 *             freezes remaining husks, gold vignette, speaks FIRST as `orion` (`orion_ai`)
 *        -> `unfolding`         (`shiftToSeraphimVoice` / `sump.seraphimShiftVoice`):
 *             2 s 18-frame cyan -> gold wing unfold, switches permanently to `angel` (`seraphim`)
 *        -> `showing_48_cities` (`show48Cities` / `sump.seraphimShow48Cities`):
 *             projects 48-city Brine hologram on Kettle wall cylinder + 512×256 visor inset
 *        -> `council_reclaim`   (`reclaimVisor` / `sump.councilRegainControl`):
 *             harsh red/grey Bureau carrier override snaps back, dismisses entire event as
 *             "telemetry packet corruption", clears gold tint, leaves hairline golden crack,
 *             sets `seraphimSeeded = true` while keeping `uncompliant = false`.
 *
 * 100% safe in headless Node/Vitest (DOM overlay and `localStorage` strictly guarded).
 */
import {
  SUMP_CALLS,
  SUMP_SERAPHIM_SEEDED_KEY,
  SUMP_SIGNALS,
  SUMP_SPEAKERS,
  SUMP_VOICES,
  type SumpSignalName,
  type SumpSpeakerId,
} from '../ids';
import {
  Brine48Hologram,
  HOLOGRAM_INSET_HEIGHT,
  HOLOGRAM_INSET_WIDTH,
  type Brine48HologramOptions,
} from './hologram48';
import {
  SERAPHIM_UNFOLD_DURATION,
  SERAPHIM_UNFOLD_FRAMES,
  SeraphimPortraitRenderer,
  type SeraphimTone,
} from './portrait';

export type VisorHijackState =
  | 'idle'
  | 'orion_intro'
  | 'unfolding'
  | 'showing_48_cities'
  | 'council_reclaim';

export type TagPeelLevel = 0 | 1 | 2;

export const VISOR_PALETTE = {
  seraphimGold: '#ffe6a0',
  seraphimCrack: '#ffcf5a',
  bureauRed: '#ff2a22',
  bureauGrey: '#8f98a2',
} as const;

export const BUREAU_CARRIER_DISMISSAL =
  'TELEMETRY LINK RESTORED — SUBTERRANEAN VAT RADIATION INDUCED TELEMETRY PACKET CORRUPTION. DISREGARD UNVERIFIED HALLUCINATIONS.';

export const CLONE_TRUTH_TAGS: readonly string[] = [
  'CLONE 7712-419',
  'BATCH 7712-388',
  'CLONE 7712-104',
  'BATCH 7712-612',
  'CLONE 7712-277',
] as const;

/** Canonical mapping from Bureau euphemistic HUD target tags to raw Seraphim truth tags. */
export const SERAPHIM_TAG_PEEL_MAP: Readonly<Record<string, string>> = {
  'HOSTILE BIOMASS': 'HOLDFAST CIVILIAN',
  'BIOMASS': 'HOLDFAST CIVILIAN',
  'HUSK': 'HOLDFAST CIVILIAN',
  'UNAUTHORIZED INVENTORY': 'HOLDFAST CIVILIAN · 7742-F',
  'DEFECTIVE UNIT': 'CLONE 7712-419',
  'DEFECTIVE PRINT': 'BATCH 7712-388',
  'CLONE_HAYWIRE': 'CLONE 7712-419',
  'HAYWIRE CLONE': 'BATCH 7712-388',
  'COMPROMISED ASSET': '14TH RECOVERIES · KIA',
  'TURNED_BAILIFF': '14TH RECOVERIES · MILLER',
  'PRIMARY OBSTRUCTION': 'HOLDFAST + BATCH 7712',
  'REMAINDER': 'HOLDFAST + BATCH 7712',
};

export interface ResolvedTargetLabel {
  readonly label: string;
  readonly originalLabel: string;
  readonly peeled: boolean;
  readonly color: string;
}

export interface VisorReclaimSummary {
  readonly seraphimSeeded: true;
  readonly uncompliant: false;
  readonly dismissalMessage: string;
}

export interface SumpVisorCallbacks {
  onFreezeHusks?: () => void;
  onStateChange?: (next: VisorHijackState, prev: VisorHijackState) => void;
  onSpeakerChange?: (speaker: SumpSpeakerId, voiceId: string) => void;
  onSignal?: (signal: SumpSignalName) => void;
  onReclaim?: (summary: VisorReclaimSummary) => void;
}

export interface SumpVisorControllerOptions {
  callbacks?: SumpVisorCallbacks;
  hologram?: Brine48Hologram;
  hologramOptions?: Brine48HologramOptions;
  portrait?: SeraphimPortraitRenderer;
  /** Persist `op2_seraphim_seeded` to `localStorage` on reclaim when available. Default `true`. */
  persistSeededFlag?: boolean;
}

export interface VisorOverlaySnapshot {
  readonly state: VisorHijackState;
  readonly speaker: SumpSpeakerId;
  readonly voiceId: string;
  readonly husksFrozen: boolean;
  readonly tagPeelLevel: TagPeelLevel;
  readonly tagPeelActive: boolean;
  readonly goldVignette: number;
  readonly goldScanlineAlpha: number;
  readonly unfoldProgress: number;
  readonly unfoldFrame: number;
  readonly hologramVisible: boolean;
  readonly reclaimFlash: number;
  readonly carrierDismissalMessage: string | null;
  readonly visorCrackVisible: boolean;
  readonly seraphimSeeded: boolean;
  readonly uncompliant: false;
}

const TAG_PEEL_DURATION_S: Readonly<Record<1 | 2, number>> = {
  1: 3.2,
  2: 4.5,
};

const TAG_PEEL_SCANLINE_ALPHA: Readonly<Record<1 | 2, number>> = {
  1: 0.35,
  2: 0.65,
};

const RECLAIM_FLASH_DURATION_S = 1.6;

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Pure helper mapping a Bureau target label (e.g. `'HOSTILE BIOMASS'`, `'DEFECTIVE UNIT'`)
 * to its raw Seraphim truth tag (`'HOLDFAST CIVILIAN'`, `'CLONE 7712-419'`, `'BATCH 7712-388'`).
 */
export function mapBureauLabelToSeraphimTruth(bureauLabel: string, entityIndex?: number): string {
  const key = bureauLabel.trim().toUpperCase();

  // Rotate defective/clone units across canonical Batch 7712 numbers when an entity index is provided.
  if (
    entityIndex !== undefined &&
    (key === 'DEFECTIVE UNIT' || key === 'DEFECTIVE PRINT' || key === 'CLONE_HAYWIRE' || key === 'HAYWIRE CLONE')
  ) {
    const idx = Math.abs(Math.floor(entityIndex)) % CLONE_TRUTH_TAGS.length;
    return CLONE_TRUTH_TAGS[idx]!;
  }

  const exact = SERAPHIM_TAG_PEEL_MAP[key];
  if (exact) return exact;

  if (key.includes('CLONE') || key.includes('DEFECT') || key.includes('PRINT')) {
    const idx = entityIndex !== undefined ? Math.abs(Math.floor(entityIndex)) % CLONE_TRUTH_TAGS.length : 0;
    return CLONE_TRUTH_TAGS[idx]!;
  }
  if (key.includes('BIOMASS') || key.includes('HUSK') || key.includes('INVENTORY')) {
    return 'HOLDFAST CIVILIAN';
  }
  if (key.includes('BAILIFF') || key.includes('ASSET')) {
    return '14TH RECOVERIES · KIA';
  }
  return 'HOLDFAST CIVILIAN';
}

function persistSeraphimSeeded(): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(SUMP_SERAPHIM_SEEDED_KEY, '1');
  } catch {
    // Ignore storage quota or sandbox restrictions.
  }
}

interface MountedDomOverlay {
  readonly root: HTMLDivElement;
  readonly vignette: HTMLDivElement;
  readonly scanlines: HTMLDivElement;
  readonly reclaimBanner: HTMLDivElement;
  readonly crackLine: HTMLDivElement;
  readonly insetWrap: HTMLDivElement;
}

/**
 * Coordinates Phase 2 tag-peel visor glitches and the full Section 19 ORION-0 -> Seraphim
 * visor hijack sequence, 48-city Brine hologram projection, and Council carrier reclaim.
 */
export class SumpVisorController {
  readonly hologram: Brine48Hologram;
  readonly portrait: SeraphimPortraitRenderer;

  private readonly callbacks: SumpVisorCallbacks;
  private readonly persistSeededFlag: boolean;

  private _state: VisorHijackState = 'idle';
  private _speaker: SumpSpeakerId = SUMP_SPEAKERS.council;
  private _voiceId: string = SUMP_VOICES.council;
  private _husksFrozen = false;

  // Phase 2 subtle tag-peel state.
  private _tagPeelLevel: TagPeelLevel = 0;
  private _tagPeelRemaining = 0;
  private _tagPeelDuration = 0;

  // Visual overlay scalars.
  private _goldVignette = 0;
  private _goldScanlineAlpha = 0;
  private _unfoldProgress = 0;
  private _reclaimFlash = 0;
  private _carrierDismissalMessage: string | null = null;
  private _visorCrackVisible = false;

  // Canon persistence flags: Seraphim seeds itself silently; player stays compliant (`uncompliant = false`).
  private _seraphimSeeded = false;
  readonly uncompliant = false as const;

  private _talking = false;
  private _clock = 0;
  private domOverlay: MountedDomOverlay | null = null;

  constructor(opts?: SumpVisorControllerOptions) {
    this.callbacks = opts?.callbacks ?? {};
    this.persistSeededFlag = opts?.persistSeededFlag ?? true;
    this.hologram = opts?.hologram ?? new Brine48Hologram(opts?.hologramOptions);
    this.portrait =
      opts?.portrait ??
      new SeraphimPortraitRenderer({
        initialUnfoldProgress: 0,
      });
  }

  get state(): VisorHijackState {
    return this._state;
  }

  get activeSpeaker(): SumpSpeakerId {
    return this._speaker;
  }

  get activeVoiceId(): string {
    return this._voiceId;
  }

  get husksFrozen(): boolean {
    return this._husksFrozen;
  }

  get tagPeelLevel(): TagPeelLevel {
    return this._tagPeelLevel;
  }

  get tagPeelActive(): boolean {
    return (
      this._tagPeelLevel > 0 ||
      this._state === 'orion_intro' ||
      this._state === 'unfolding' ||
      this._state === 'showing_48_cities'
    );
  }

  get goldVignette(): number {
    return this._goldVignette;
  }

  get goldScanlineAlpha(): number {
    return this._goldScanlineAlpha;
  }

  get unfoldProgress(): number {
    return this._unfoldProgress;
  }

  get unfoldFrame(): number {
    return Math.round(this._unfoldProgress * SERAPHIM_UNFOLD_FRAMES);
  }

  get reclaimFlash(): number {
    return this._reclaimFlash;
  }

  get carrierDismissalMessage(): string | null {
    return this._carrierDismissalMessage;
  }

  get visorCrackVisible(): boolean {
    return this._visorCrackVisible;
  }

  get seraphimSeeded(): boolean {
    return this._seraphimSeeded;
  }

  setTalking(talking: boolean): void {
    this._talking = talking;
  }

  setPortraitTone(tone: SeraphimTone): void {
    this.portrait.setTone(tone);
  }

  getSnapshot(): VisorOverlaySnapshot {
    return {
      state: this._state,
      speaker: this._speaker,
      voiceId: this._voiceId,
      husksFrozen: this._husksFrozen,
      tagPeelLevel: this._tagPeelLevel,
      tagPeelActive: this.tagPeelActive,
      goldVignette: this._goldVignette,
      goldScanlineAlpha: this._goldScanlineAlpha,
      unfoldProgress: this._unfoldProgress,
      unfoldFrame: this.unfoldFrame,
      hologramVisible: this._state === 'showing_48_cities' && this.hologram.isActive,
      reclaimFlash: this._reclaimFlash,
      carrierDismissalMessage: this._carrierDismissalMessage,
      visorCrackVisible: this._visorCrackVisible,
      seraphimSeeded: this._seraphimSeeded,
      uncompliant: this.uncompliant,
    };
  }

  /**
   * Section 18 Phase 2 (`remainder_boss` — Arrears): momentary tag-peel interference pulse.
   * Replaces Bureau target labels with raw golden Seraphim truth tags plus gold scanline flicker.
   */
  triggerTagPeel(level: 1 | 2): void {
    this._tagPeelLevel = level;
    this._tagPeelDuration = TAG_PEEL_DURATION_S[level];
    this._tagPeelRemaining = this._tagPeelDuration;
    this._goldScanlineAlpha = Math.max(this._goldScanlineAlpha, TAG_PEEL_SCANLINE_ALPHA[level]);
    if (this._state === 'idle') {
      this._goldVignette = Math.max(this._goldVignette, level === 2 ? 0.28 : 0.14);
    }
    this.syncOverlayDom();
  }

  /**
   * Resolves an enemy HUD target label, peeling back Bureau euphemisms into golden Seraphim
   * truth tags whenever Phase 2 tag-peel or Section 19 hijack is active.
   */
  resolveTargetLabel(bureauLabel: string, entityIndex?: number): ResolvedTargetLabel {
    if (!this.tagPeelActive) {
      return {
        label: bureauLabel,
        originalLabel: bureauLabel,
        peeled: false,
        color: VISOR_PALETTE.bureauRed,
      };
    }
    return {
      label: mapBureauLabelToSeraphimTruth(bureauLabel, entityIndex),
      originalLabel: bureauLabel,
      peeled: true,
      color: VISOR_PALETTE.seraphimGold,
    };
  }

  /**
   * Section 19 Step 1 (`sump.seraphimHijackStart`):
   * Freezes remaining husks, applies gold vignette, and opens with ORION-0 (`orion` / `orion_ai`).
   */
  startHijack(): void {
    const prev = this._state;
    this._state = 'orion_intro';
    this._husksFrozen = true;
    this._goldVignette = 0.65;
    this._goldScanlineAlpha = 0.32;
    this._unfoldProgress = 0;
    this._reclaimFlash = 0;
    this._carrierDismissalMessage = null;
    this.portrait.setUnfoldProgress(0);

    this.setActiveVoice(SUMP_SPEAKERS.orion, SUMP_VOICES.orion);
    this.callbacks.onFreezeHusks?.();
    this.notifyStateChange(prev);
    this.syncOverlayDom();
  }

  /**
   * Section 19 Step 2 (`sump.seraphimShiftVoice`):
   * Begins the 2 s (18-frame) cyan ORION-0 -> 6-winged golden Seraphim unfold and
   * switches permanently to speaker `angel` / voice `seraphim`.
   */
  shiftToSeraphimVoice(): void {
    const prev = this._state;
    this._state = 'unfolding';
    this._husksFrozen = true;
    this._goldVignette = 0.85;
    this._goldScanlineAlpha = 0.24;
    this._unfoldProgress = 0;

    this.portrait.startUnfold();
    this.setActiveVoice(SUMP_SPEAKERS.angel, SUMP_VOICES.seraphim);
    this.notifyStateChange(prev);
    this.syncOverlayDom();
  }

  /**
   * Section 19 Step 3 (`sump.seraphimShow48Cities`):
   * Completes the wing unfold if still in flight and projects the 48-city Brine hologram
   * across the Kettle wall cylinder (`4096 × 512`) and visor HUD inset (`512 × 256`).
   */
  show48Cities(): void {
    const prev = this._state;
    this._state = 'showing_48_cities';
    this._husksFrozen = true;
    this._goldVignette = 0.85;
    this._goldScanlineAlpha = 0.2;
    this._unfoldProgress = 1;
    this.portrait.setUnfoldProgress(1);

    if (this._speaker !== SUMP_SPEAKERS.angel || this._voiceId !== SUMP_VOICES.seraphim) {
      this.setActiveVoice(SUMP_SPEAKERS.angel, SUMP_VOICES.seraphim);
    }

    this.hologram.start();
    const mesh = this.hologram.wallTexture ? this.hologram.createWallMesh() : null;
    if (mesh) mesh.visible = true;

    this.notifyStateChange(prev);
    this.syncOverlayDom();
  }

  /**
   * Section 20 Step 1 (`sump.councilRegainControl`):
   * Harsh red/grey Bureau carrier override snaps visor back, dismisses entire event as
   * "telemetry packet corruption", clears gold tint, leaves hairline golden crack,
   * and sets `seraphimSeeded = true` while keeping `uncompliant = false`.
   */
  reclaimVisor(): VisorReclaimSummary {
    const prev = this._state;
    this._state = 'council_reclaim';
    this._husksFrozen = false;
    this._tagPeelLevel = 0;
    this._tagPeelRemaining = 0;
    this._goldVignette = 0;
    this._goldScanlineAlpha = 0;
    this._reclaimFlash = 1.0;
    this._carrierDismissalMessage = BUREAU_CARRIER_DISMISSAL;
    this._visorCrackVisible = true;
    this._seraphimSeeded = true;

    this.hologram.stop();
    this.setActiveVoice(SUMP_SPEAKERS.council, SUMP_VOICES.council);

    if (this.persistSeededFlag) {
      persistSeraphimSeeded();
    }

    const summary: VisorReclaimSummary = {
      seraphimSeeded: true,
      uncompliant: this.uncompliant,
      dismissalMessage: BUREAU_CARRIER_DISMISSAL,
    };

    this.callbacks.onSignal?.(SUMP_SIGNALS.seraphimHackDone);
    this.callbacks.onReclaim?.(summary);
    this.notifyStateChange(prev);
    this.syncOverlayDom();
    return summary;
  }

  /**
   * Routes canonical `SUMP_CALLS.*` director calls straight into controller actions.
   * Returns `true` if handled.
   */
  handleDirectorCall(callName: string, payload?: { level?: 1 | 2 }): boolean {
    switch (callName) {
      case SUMP_CALLS.visorInterferencePulse:
        this.triggerTagPeel(payload?.level ?? 1);
        return true;
      case SUMP_CALLS.seraphimHijackStart:
        this.startHijack();
        return true;
      case SUMP_CALLS.seraphimShiftVoice:
        this.shiftToSeraphimVoice();
        return true;
      case SUMP_CALLS.seraphimShow48Cities:
        this.show48Cities();
        return true;
      case SUMP_CALLS.councilRegainControl:
      case 'sump.councilReclaimVisor':
        this.reclaimVisor();
        return true;
      default:
        return false;
    }
  }

  /** Advances tag-peel timers, 2 s unfold transition, 12 s 48-city cascade, and reclaim flash. */
  update(dt: number, talking = this._talking): void {
    if (!Number.isFinite(dt) || dt <= 0) return;
    this._clock += dt;
    this._talking = talking;

    // 1. Phase 2 subtle tag-peel decay.
    const peelLevel = this._tagPeelLevel;
    if (peelLevel !== 0 && this._state === 'idle') {
      this._tagPeelRemaining = Math.max(0, this._tagPeelRemaining - dt);
      const frac = this._tagPeelDuration > 0 ? this._tagPeelRemaining / this._tagPeelDuration : 0;
      const baseAlpha = TAG_PEEL_SCANLINE_ALPHA[peelLevel];
      // Subtle gold scanline flicker while active.
      const flicker = 0.72 + 0.28 * Math.abs(Math.sin(this._clock * 29));
      this._goldScanlineAlpha = frac > 0 ? baseAlpha * frac * flicker : 0;
      this._goldVignette = frac > 0 ? (peelLevel === 2 ? 0.28 : 0.14) * frac : 0;

      if (this._tagPeelRemaining <= 0) {
        this._tagPeelLevel = 0;
        this._goldScanlineAlpha = 0;
        this._goldVignette = 0;
      }
    }

    // 2. Section 19 2-second (18-frame) cyan -> gold wing unfold.
    if (this._state === 'unfolding') {
      this._unfoldProgress = clamp(this._unfoldProgress + dt / SERAPHIM_UNFOLD_DURATION, 0, 1);
    }

    // 3. Portrait 9 fps animation tick during hijack phases.
    if (
      this._state === 'orion_intro' ||
      this._state === 'unfolding' ||
      this._state === 'showing_48_cities'
    ) {
      this.portrait.update(dt, talking);
    }

    // 4. 48-city Brine hologram 12-second cascade & 1 Hz pulse.
    if (this._state === 'showing_48_cities') {
      this.hologram.update(dt);
    }

    // 5. Bureau carrier reclaim harsh flash decay (gold stays cleared).
    if (this._state === 'council_reclaim' && this._reclaimFlash > 0) {
      this._reclaimFlash = Math.max(0, this._reclaimFlash - dt / RECLAIM_FLASH_DURATION_S);
    }

    this.syncOverlayDom();
  }

  /**
   * Optional DOM overlay mount for browser gameplay. Safely returns `false` in headless Node/Vitest.
   */
  mountOverlay(parent?: HTMLElement | null): boolean {
    if (typeof document === 'undefined') return false;
    if (this.domOverlay) return true;
    const host = parent ?? document.body;
    if (!host) return false;

    const root = document.createElement('div');
    root.dataset.sumpVisor = 'seraphim';
    root.style.cssText =
      'position:fixed;inset:0;pointer-events:none;z-index:45;overflow:hidden;font-family:"JetBrains Mono",monospace;';

    const vignette = document.createElement('div');
    vignette.style.cssText =
      'position:absolute;inset:0;opacity:0;transition:opacity 180ms ease;pointer-events:none;';

    const scanlines = document.createElement('div');
    scanlines.style.cssText =
      'position:absolute;inset:0;opacity:0;pointer-events:none;' +
      'background:repeating-linear-gradient(to bottom,rgba(255,230,160,0.18) 0px,rgba(255,230,160,0.18) 1px,transparent 1px,transparent 4px);';

    const crackLine = document.createElement('div');
    crackLine.style.cssText =
      'position:absolute;top:0;right:18px;width:1px;height:38vh;opacity:0;transform:rotate(6deg);' +
      'background:linear-gradient(to bottom,rgba(255,230,160,0.85),rgba(255,207,90,0.25),transparent);' +
      'box-shadow:0 0 6px rgba(255,230,160,0.55);';

    const reclaimBanner = document.createElement('div');
    reclaimBanner.style.cssText =
      'position:absolute;top:16%;left:50%;transform:translateX(-50%);padding:10px 18px;' +
      'border:1px solid #ff2a22;background:rgba(24,26,30,0.92);color:#ff2a22;' +
      'font-size:12px;letter-spacing:0.1em;text-align:center;display:none;max-width:680px;' +
      'box-shadow:0 0 18px rgba(255,42,34,0.35);';

    const insetWrap = document.createElement('div');
    insetWrap.style.cssText =
      'position:absolute;right:20px;bottom:24px;display:none;padding:4px;' +
      'border:1px solid rgba(255,230,160,0.75);background:rgba(10,8,5,0.86);' +
      'box-shadow:0 0 22px rgba(255,207,90,0.28);';

    if (this.hologram.insetCanvas) {
      this.hologram.insetCanvas.style.cssText =
        `display:block;width:${Math.round(HOLOGRAM_INSET_WIDTH * 0.65)}px;` +
        `height:${Math.round(HOLOGRAM_INSET_HEIGHT * 0.65)}px;`;
      insetWrap.appendChild(this.hologram.insetCanvas);
    }

    root.appendChild(vignette);
    root.appendChild(scanlines);
    root.appendChild(crackLine);
    root.appendChild(reclaimBanner);
    root.appendChild(insetWrap);
    host.appendChild(root);

    this.domOverlay = { root, vignette, scanlines, reclaimBanner, crackLine, insetWrap };
    this.syncOverlayDom();
    return true;
  }

  unmountOverlay(): void {
    if (!this.domOverlay) return;
    this.domOverlay.root.remove();
    this.domOverlay = null;
  }

  /** A checkpoint can be retried in the middle of the override. Keep the mounted overlay and GPU resources. */
  reset(): void {
    this._state = 'idle';
    this._speaker = SUMP_SPEAKERS.council;
    this._voiceId = SUMP_VOICES.council;
    this._husksFrozen = this._visorCrackVisible = this._talking = false;
    this._goldVignette = this._goldScanlineAlpha = this._reclaimFlash = this._unfoldProgress = 0;
    this._tagPeelLevel = this._tagPeelRemaining = this._tagPeelDuration = 0;
    this._carrierDismissalMessage = null;
    this.portrait.setUnfoldProgress(0);
    this.hologram.stop();
    this.hologram.reset();
    this.syncOverlayDom();
  }

  dispose(): void {
    this.unmountOverlay();
    this.hologram.dispose();
  }

  private setActiveVoice(speaker: SumpSpeakerId, voiceId: string): void {
    this._speaker = speaker;
    this._voiceId = voiceId;
    this.callbacks.onSpeakerChange?.(speaker, voiceId);
  }

  private notifyStateChange(prev: VisorHijackState): void {
    if (prev !== this._state) {
      this.callbacks.onStateChange?.(this._state, prev);
    }
  }

  private syncOverlayDom(): void {
    const dom = this.domOverlay;
    if (!dom) return;

    if (this._state === 'council_reclaim' && this._reclaimFlash > 0.01) {
      dom.vignette.style.background =
        'radial-gradient(circle at center, rgba(143,152,162,0.18) 30%, rgba(255,42,34,0.52) 100%)';
      dom.vignette.style.opacity = String(clamp(this._reclaimFlash, 0, 1));
    } else if (this._goldVignette > 0.01) {
      dom.vignette.style.background =
        'radial-gradient(circle at center, rgba(255,252,240,0.04) 42%, rgba(255,207,90,0.42) 100%)';
      dom.vignette.style.opacity = String(clamp(this._goldVignette, 0, 1));
    } else {
      dom.vignette.style.opacity = '0';
    }

    dom.scanlines.style.opacity = String(clamp(this._goldScanlineAlpha, 0, 1));
    dom.crackLine.style.opacity = this._visorCrackVisible ? '0.68' : '0';

    const showBanner = this._state === 'council_reclaim' && this._reclaimFlash > 0.05;
    dom.reclaimBanner.style.display = showBanner ? 'block' : 'none';
    if (showBanner && this._carrierDismissalMessage) {
      dom.reclaimBanner.textContent = this._carrierDismissalMessage;
    }

    const showInset = this._state === 'showing_48_cities' && this.hologram.isActive;
    dom.insetWrap.style.display = showInset ? 'block' : 'none';
  }
}
