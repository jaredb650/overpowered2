/**
 * Procedural WebAudio SFX synthesizer for Campaign Mission 8 — The Sump (`Form 7743-R`).
 *
 * Zero external MP3/WAV dependencies: every cue is synthesized live from WebAudio oscillators,
 * deterministic noise buffers, biquad filters, waveshapers, and gain envelopes, routed through a
 * single master gain node. Safely no-ops in headless / Node environments where `AudioContext` is
 * unavailable or closed.
 */
import { clamp, mulberry32 } from '../../core/math';
import {
  SUMP_ANCHORS,
  SUMP_NEW_BOSSES,
  SUMP_NEW_ENEMIES,
  SUMP_SECTIONS,
  SUMP_SPEAKERS,
  type SumpNewBossId,
  type SumpNewEnemyId,
  type SumpSectionId,
  type SumpSpeakerId,
} from './ids';

/** Minimum positive value for `exponentialRampToValueAtTime` to prevent WebAudio RangeErrors. */
const EXP_FLOOR = 0.0001;
const MIN_FREQ_HZ = 20;
const DEFAULT_MASTER_VOLUME = 0.85;
const MAX_GAIN = 2;

export type SumpSfxCategory = 'darkness' | 'enemy' | 'boss' | 'seraphim';

export interface SumpSfxCueDef {
  readonly id: SumpSfxCueId;
  readonly category: SumpSfxCategory;
  readonly durationSec: number;
  readonly defaultGain: number;
  readonly description: string;
  readonly section?: SumpSectionId;
  readonly enemy?: SumpNewEnemyId;
  readonly boss?: SumpNewBossId;
  readonly speaker?: SumpSpeakerId;
}

/**
 * Pure declarative registry of all 30 procedural Sump SFX cues.
 * Keys match the corresponding method names on `SumpSfx`.
 */
export const SUMP_SFX_CUES = {
  // 1. Darkness & Tallow Works
  lampBreakerSnap: {
    id: 'lampBreakerSnap',
    category: 'darkness',
    section: SUMP_SECTIONS.tallowBlackout,
    durationSec: 0.88,
    defaultGain: 0.78,
    description: 'Heavy mechanical breaker clack followed by dying sodium ballast hum',
  },
  helmetLampToggle: {
    id: 'helmetLampToggle',
    category: 'darkness',
    section: SUMP_SECTIONS.tallowBlackout,
    durationSec: 0.28,
    defaultGain: 0.62,
    description: 'Crisp tactical helmet switch click with faint electrical hum',
  },
  vatGlassShatter: {
    id: 'vatGlassShatter',
    category: 'darkness',
    section: SUMP_SECTIONS.vatBreach,
    durationSec: 0.82,
    defaultGain: 0.85,
    description: 'High-density clone-vat glass crash followed by wet viscous tallow splash',
  },
  tallowFireRoar: {
    id: 'tallowFireRoar',
    category: 'darkness',
    section: SUMP_SECTIONS.flareLine,
    durationSec: 1.45,
    defaultGain: 0.82,
    description: 'Low pressurized gas ignition burst with sustained grease-fire crackle',
  },

  // 2. New Zombie Enemies
  spitterGlobLaunch: {
    id: 'spitterGlobLaunch',
    category: 'enemy',
    enemy: SUMP_NEW_ENEMIES.spitter,
    durationSec: 0.28,
    defaultGain: 0.7,
    description: 'Pressurized acidic bile launch from a Spitter throat sac',
  },
  spitterSacBurst: {
    id: 'spitterSacBurst',
    category: 'enemy',
    enemy: SUMP_NEW_ENEMIES.spitter,
    durationSec: 0.92,
    defaultGain: 0.84,
    description: 'Wet pressurized sac rupture followed by corrosive acid hiss',
  },
  houndSnarl: {
    id: 'houndSnarl',
    category: 'enemy',
    enemy: SUMP_NEW_ENEMIES.hound,
    durationSec: 0.46,
    defaultGain: 0.74,
    description: 'Ragged guttural Sump Hound predator snarl',
  },
  houndLungeBite: {
    id: 'houndLungeBite',
    category: 'enemy',
    enemy: SUMP_NEW_ENEMIES.hound,
    durationSec: 0.26,
    defaultGain: 0.8,
    description: 'Fast lunge air snap into a bone-crunching jaw bite',
  },
  butcherChainRattle: {
    id: 'butcherChainRattle',
    category: 'enemy',
    enemy: SUMP_NEW_ENEMIES.butcher,
    durationSec: 0.52,
    defaultGain: 0.68,
    description: 'Heavy abattoir steel chain links rattling during windup',
  },
  butcherHookThrow: {
    id: 'butcherHookThrow',
    category: 'enemy',
    enemy: SUMP_NEW_ENEMIES.butcher,
    durationSec: 0.42,
    defaultGain: 0.78,
    description: 'Spinning iron meat-hook launch with Doppler chain whip',
  },
  butcherBladeSpark: {
    id: 'butcherBladeSpark',
    category: 'enemy',
    enemy: SUMP_NEW_ENEMIES.butcher,
    durationSec: 0.42,
    defaultGain: 0.76,
    description: 'High-velocity metallic ricochet spark off a Butcher cleaver flat',
  },
  butcherArmSever: {
    id: 'butcherArmSever',
    category: 'enemy',
    enemy: SUMP_NEW_ENEMIES.butcher,
    durationSec: 0.58,
    defaultGain: 0.86,
    description: 'Visceral cleaver-arm sever with heavy iron blade clatter',
  },
  bloaterCystPop: {
    id: 'bloaterCystPop',
    category: 'enemy',
    enemy: SUMP_NEW_ENEMIES.bloater,
    durationSec: 0.48,
    defaultGain: 0.78,
    description: 'Wet membrane tear releasing a skittering hatchling chirp',
  },
  bloaterCystCook: {
    id: 'bloaterCystCook',
    category: 'enemy',
    enemy: SUMP_NEW_ENEMIES.bloater,
    durationSec: 0.76,
    defaultGain: 0.72,
    description: 'Charred grease sizzle as thermal damage cooks Bloater cysts',
  },
  howlerFeedbackShriek: {
    id: 'howlerFeedbackShriek',
    category: 'enemy',
    enemy: SUMP_NEW_ENEMIES.howler,
    durationSec: 0.96,
    defaultGain: 0.82,
    description: 'PA horn distortion sweep locking into a resonant feedback spike',
  },
  howlerSpeakerPop: {
    id: 'howlerSpeakerPop',
    category: 'enemy',
    enemy: SUMP_NEW_ENEMIES.howler,
    durationSec: 0.58,
    defaultGain: 0.8,
    description: 'Blown megaphone diaphragm pop with shattered speaker crackle',
  },
  lurkerWetDrop: {
    id: 'lurkerWetDrop',
    category: 'enemy',
    enemy: SUMP_NEW_ENEMIES.lurker,
    durationSec: 0.44,
    defaultGain: 0.74,
    description: 'Suction release from ceiling perch into a heavy wet flesh slap',
  },
  lurkerTendrilSnap: {
    id: 'lurkerTendrilSnap',
    category: 'enemy',
    enemy: SUMP_NEW_ENEMIES.lurker,
    durationSec: 0.24,
    defaultGain: 0.78,
    description: 'Whip-fast fibrous tendril lash and elastic snap',
  },

  // 3. Bosses & Seraphim
  misprintWinchShutter: {
    id: 'misprintWinchShutter',
    category: 'boss',
    boss: SUMP_NEW_BOSSES.misprint,
    section: SUMP_SECTIONS.vatBreach,
    durationSec: 0.55,
    defaultGain: 0.8,
    description: 'Armored winch shutter cycling open or slamming shut',
  },
  misprintCableSnap: {
    id: 'misprintCableSnap',
    category: 'boss',
    boss: SUMP_NEW_BOSSES.misprint,
    section: SUMP_SECTIONS.vatBreach,
    durationSec: 0.58,
    defaultGain: 0.88,
    description: 'High-tension steel winch cable parting with metallic whip recoil',
  },
  misprintRegrowWet: {
    id: 'misprintRegrowWet',
    category: 'boss',
    boss: SUMP_NEW_BOSSES.misprint,
    section: SUMP_SECTIONS.vatBreach,
    durationSec: 0.85,
    defaultGain: 0.76,
    description: 'Rapid pulsing biomass regeneration and wet tendon knit',
  },
  remainderIntakeSuction: {
    id: 'remainderIntakeSuction',
    category: 'boss',
    boss: SUMP_NEW_BOSSES.remainder,
    section: SUMP_SECTIONS.remainderBoss,
    durationSec: 1.12,
    defaultGain: 0.82,
    description: 'Massive kiln intake vacuum draw pulling debris inward',
  },
  remainderBomberChoke: {
    id: 'remainderBomberChoke',
    category: 'boss',
    boss: SUMP_NEW_BOSSES.remainder,
    section: SUMP_SECTIONS.remainderBoss,
    durationSec: 1.42,
    defaultGain: 0.92,
    description: 'Swelling sub-bass throat bulge culminating in hydraulic detonation',
  },
  remainderArmSlam: {
    id: 'remainderArmSlam',
    category: 'boss',
    boss: SUMP_NEW_BOSSES.remainder,
    section: SUMP_SECTIONS.remainderBoss,
    durationSec: 0.65,
    defaultGain: 0.9,
    description: 'Colossal mechanical arm slam with shockwave and steel ring',
  },
  remainderArmSever: {
    id: 'remainderArmSever',
    category: 'boss',
    boss: SUMP_NEW_BOSSES.remainder,
    section: SUMP_SECTIONS.remainderBoss,
    durationSec: 0.72,
    defaultGain: 0.9,
    description: 'Hydraulic arm shear screech with pressurized blowout',
  },
  remainderLidBrakeBlow: {
    id: 'remainderLidBrakeBlow',
    category: 'boss',
    boss: SUMP_NEW_BOSSES.remainder,
    section: SUMP_SECTIONS.remainderBoss,
    durationSec: 0.94,
    defaultGain: 0.88,
    description: 'Bore-lid brake shear bolt blast and pneumatic vent',
  },
  remainderLidOpen: {
    id: 'remainderLidOpen',
    category: 'boss',
    boss: SUMP_NEW_BOSSES.remainder,
    section: SUMP_SECTIONS.remainderBoss,
    durationSec: 2.15,
    defaultGain: 0.9,
    description: 'Massive steel bore-lid groan opening to distant night wind rush',
  },
  boreAirstrikeImpact: {
    id: 'boreAirstrikeImpact',
    category: 'boss',
    boss: SUMP_NEW_BOSSES.remainder,
    section: SUMP_SECTIONS.remainderBoss,
    durationSec: 1.65,
    defaultGain: 0.95,
    description: 'Incoming ordnance whistle down the bore shaft into cataclysmic detonation',
  },
  seraphimUnfoldChord: {
    id: 'seraphimUnfoldChord',
    category: 'seraphim',
    speaker: SUMP_SPEAKERS.angel,
    section: SUMP_SECTIONS.seraphimHack,
    durationSec: 2.35,
    defaultGain: 0.78,
    description: 'Ethereal shimmering golden harmonic chord during Seraphim reveal',
  },
  councilCarrierSlam: {
    id: 'councilCarrierSlam',
    category: 'seraphim',
    speaker: SUMP_SPEAKERS.council,
    section: SUMP_SECTIONS.seraphimHack,
    durationSec: 0.64,
    defaultGain: 0.84,
    description: 'Harsh digital packet-crush static followed by Bureau telemetry beep',
  },
} as const satisfies Record<string, Omit<SumpSfxCueDef, 'id'> & { readonly id: string }>;

export type SumpSfxCueId = keyof typeof SUMP_SFX_CUES;

export const SUMP_SFX_CUE_IDS: readonly SumpSfxCueId[] = Object.keys(SUMP_SFX_CUES) as SumpSfxCueId[];

export interface SumpSfxPlayOptions {
  /** Gain multiplier (0..2, defaults to 1). */
  volume?: number;
  /** Pitch multiplier (0.25..4, defaults to 1). */
  pitch?: number;
  /** Offset in seconds from `ac.currentTime` (>= 0, defaults to 0). */
  delay?: number;
  /** Stereo pan (-1..1, optional; ignored if `createStereoPanner` is unavailable). */
  pan?: number;
  /** Lamp index (0..7) when dispatching `lampBreakerSnap` via `play()`. */
  lampIndex?: number;
  /** Power state when dispatching `helmetLampToggle` via `play()`. */
  on?: boolean;
  /** Shutter state when dispatching `misprintWinchShutter` via `play()`. */
  open?: boolean;
}

export interface SumpSfxOptions {
  /** Explicit `AudioContext` (pass `null` to stay silent until `attach()` is called). */
  context?: AudioContext | null;
  /** Optional output `AudioNode` (e.g., mixer bus). Defaults to `context.destination`. */
  destination?: AudioNode | null;
  /** Lazy context provider (useful when an engine creates its `AudioContext` asynchronously). */
  getContext?: () => AudioContext | null;
  /** Lazy destination provider paired with `getContext`. */
  getDestination?: () => AudioNode | null;
  /** Initial master volume (0..2, defaults to 0.85). */
  masterVolume?: number;
  /** Initial muted flag (defaults to `false`). */
  muted?: boolean;
}

type NoiseKind = 'white' | 'pink' | 'brown' | 'crackle';
type DriveKind = 'soft' | 'hard' | 'fold';

interface NoiseBank {
  readonly white: AudioBuffer;
  readonly pink: AudioBuffer;
  readonly brown: AudioBuffer;
  readonly crackle: AudioBuffer;
}

interface CueFrame {
  readonly ac: AudioContext;
  readonly out: GainNode;
  readonly t0: number;
  readonly pitch: number;
  readonly sr: number;
  readonly nyquist: number;
}

const DRIVE_CURVES = new Map<DriveKind, Float32Array<ArrayBuffer>>();

function getDriveCurve(kind: DriveKind): Float32Array<ArrayBuffer> {
  let curve = DRIVE_CURVES.get(kind);
  if (curve) return curve;
  curve = new Float32Array(1025);
  const amount = kind === 'hard' ? 14 : kind === 'fold' ? 5.5 : 3.2;
  for (let i = 0; i < curve.length; i++) {
    const x = (i / (curve.length - 1)) * 2 - 1;
    const d = x * amount;
    if (kind === 'soft') {
      curve[i] = Math.tanh(d) / Math.tanh(amount);
    } else if (kind === 'hard') {
      curve[i] = clamp(d, -1, 1);
    } else {
      curve[i] = Math.sin(d * Math.PI * 0.5);
    }
  }
  DRIVE_CURVES.set(kind, curve);
  return curve;
}

function fillNoiseChannel(data: Float32Array, kind: NoiseKind): void {
  const seed = kind === 'white' ? 0x51a7 : kind === 'pink' ? 0x92b3 : kind === 'brown' ? 0x44d1 : 0x77e9;
  const rnd = mulberry32(seed);
  if (kind === 'white') {
    for (let i = 0; i < data.length; i++) data[i] = rnd() * 2 - 1;
    return;
  }
  if (kind === 'pink') {
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < data.length; i++) {
      const w = rnd() * 2 - 1;
      b0 = 0.99765 * b0 + w * 0.099046;
      b1 = 0.963 * b1 + w * 0.2965164;
      b2 = 0.57 * b2 + w * 1.0526913;
      data[i] = clamp((b0 + b1 + b2 + w * 0.1848) * 0.2, -1, 1);
    }
    return;
  }
  if (kind === 'brown') {
    let acc = 0;
    for (let i = 0; i < data.length; i++) {
      acc = (acc + 0.025 * (rnd() * 2 - 1)) / 1.025;
      data[i] = clamp(acc * 3.4, -1, 1);
    }
    return;
  }
  // Sparse impulsive crackle (grease fire, glass debris, acid sizzle, blown speaker)
  let decay = 0;
  for (let i = 0; i < data.length; i++) {
    const r = rnd();
    if (r < 0.0085) {
      decay = (rnd() * 2 - 1) * (0.45 + 0.55 * rnd());
    } else {
      decay *= 0.86;
    }
    data[i] = clamp(decay + (rnd() * 2 - 1) * 0.06, -1, 1);
  }
}

function buildNoiseBank(ac: AudioContext): NoiseBank {
  const sr = Number.isFinite(ac.sampleRate) && ac.sampleRate > 0 ? ac.sampleRate : 44100;
  const make = (kind: NoiseKind, seconds: number): AudioBuffer => {
    const len = Math.max(64, Math.floor(sr * seconds));
    const buf = ac.createBuffer(1, len, sr);
    const ch = buf.getChannelData(0);
    fillNoiseChannel(ch, kind);
    return buf;
  };
  return {
    white: make('white', 1.8),
    pink: make('pink', 2.4),
    brown: make('brown', 2.4),
    crackle: make('crackle', 2.0),
  };
}

/**
 * Procedural WebAudio synthesizer for all Campaign Mission 8 (`Form 7743-R`) SFX cues.
 */
export class SumpSfx {
  private ac: AudioContext | null = null;
  private destination: AudioNode | null = null;
  private masterGain: GainNode | null = null;
  private noise: NoiseBank | null = null;
  private ownsContext = false;
  private readonly explicitNull: boolean;
  private readonly getContext?: () => AudioContext | null;
  private readonly getDestination?: () => AudioNode | null;
  private _volume: number;
  private _muted: boolean;
  private disposed = false;

  constructor(options: SumpSfxOptions = {}) {
    this._volume = clamp(options.masterVolume ?? DEFAULT_MASTER_VOLUME, 0, MAX_GAIN);
    this._muted = options.muted ?? false;
    this.explicitNull = options.context === null;
    this.getContext = options.getContext;
    this.getDestination = options.getDestination;
    if (options.context) {
      this.attach(options.context, options.destination ?? null);
    }
  }

  /** Whether an open `AudioContext` is currently bound or lazily resolvable. */
  get available(): boolean {
    if (this.disposed) return false;
    const ac = this.resolveContext();
    return ac !== null && ac.state !== 'closed';
  }

  get context(): AudioContext | null {
    return this.ac;
  }

  get master(): GainNode | null {
    return this.masterGain;
  }

  get volume(): number {
    return this._volume;
  }

  get muted(): boolean {
    return this._muted;
  }

  setVolume(volume: number): void {
    if (!Number.isFinite(volume)) return;
    this._volume = clamp(volume, 0, MAX_GAIN);
    this.syncMasterGain();
  }

  setMuted(muted: boolean): void {
    this._muted = muted;
    this.syncMasterGain();
  }

  /** Binds (or re-binds) the synthesizer to an `AudioContext` and optional destination bus. */
  attach(ac: AudioContext, destination?: AudioNode | null): void {
    if (this.disposed || ac.state === 'closed') return;
    if (this.ac === ac && this.masterGain && (!destination || destination === this.destination)) {
      return;
    }
    this.disconnectMaster();
    this.ac = ac;
    this.destination = destination ?? ac.destination;
    this.ownsContext = false;
    const gain = ac.createGain();
    gain.gain.value = this._muted ? 0 : this._volume;
    gain.connect(this.destination);
    this.masterGain = gain;
    this.noise = null;
  }

  /** Disconnects the master gain node without closing an externally owned `AudioContext`. */
  detach(): void {
    this.disconnectMaster();
    this.ac = null;
    this.destination = null;
    this.noise = null;
    this.ownsContext = false;
  }

  /** Releases all nodes; closes the `AudioContext` only if `SumpSfx` created it itself. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const owned = this.ownsContext ? this.ac : null;
    this.detach();
    if (owned && owned.state !== 'closed' && typeof owned.close === 'function') {
      void owned.close().catch(() => {});
    }
  }

  /** Dynamic dispatch by cue ID from `SUMP_SFX_CUES`. */
  play(cueId: SumpSfxCueId, opts?: SumpSfxPlayOptions): boolean {
    switch (cueId) {
      case 'lampBreakerSnap': return this.lampBreakerSnap(opts?.lampIndex ?? 0, opts);
      case 'helmetLampToggle': return this.helmetLampToggle(opts?.on ?? true, opts);
      case 'vatGlassShatter': return this.vatGlassShatter(opts);
      case 'tallowFireRoar': return this.tallowFireRoar(opts);
      case 'spitterGlobLaunch': return this.spitterGlobLaunch(opts);
      case 'spitterSacBurst': return this.spitterSacBurst(opts);
      case 'houndSnarl': return this.houndSnarl(opts);
      case 'houndLungeBite': return this.houndLungeBite(opts);
      case 'butcherChainRattle': return this.butcherChainRattle(opts);
      case 'butcherHookThrow': return this.butcherHookThrow(opts);
      case 'butcherBladeSpark': return this.butcherBladeSpark(opts);
      case 'butcherArmSever': return this.butcherArmSever(opts);
      case 'bloaterCystPop': return this.bloaterCystPop(opts);
      case 'bloaterCystCook': return this.bloaterCystCook(opts);
      case 'howlerFeedbackShriek': return this.howlerFeedbackShriek(opts);
      case 'howlerSpeakerPop': return this.howlerSpeakerPop(opts);
      case 'lurkerWetDrop': return this.lurkerWetDrop(opts);
      case 'lurkerTendrilSnap': return this.lurkerTendrilSnap(opts);
      case 'misprintWinchShutter': return this.misprintWinchShutter(opts?.open ?? true, opts);
      case 'misprintCableSnap': return this.misprintCableSnap(opts);
      case 'misprintRegrowWet': return this.misprintRegrowWet(opts);
      case 'remainderIntakeSuction': return this.remainderIntakeSuction(opts);
      case 'remainderBomberChoke': return this.remainderBomberChoke(opts);
      case 'remainderArmSlam': return this.remainderArmSlam(opts);
      case 'remainderArmSever': return this.remainderArmSever(opts);
      case 'remainderLidBrakeBlow': return this.remainderLidBrakeBlow(opts);
      case 'remainderLidOpen': return this.remainderLidOpen(opts);
      case 'boreAirstrikeImpact': return this.boreAirstrikeImpact(opts);
      case 'seraphimUnfoldChord': return this.seraphimUnfoldChord(opts);
      case 'councilCarrierSlam': return this.councilCarrierSlam(opts);
    }
  }

  // =========================================================================
  // 1. Darkness & Tallow Works
  // =========================================================================

  /** Heavy mechanical breaker clack + sodium ballast buzz dying down (used 8x in `tallow_blackout`). */
  lampBreakerSnap(lampIndex = 0, opts?: SumpSfxPlayOptions): boolean {
    const f = this.begin('lampBreakerSnap', opts);
    if (!f) return false;
    const lampCount = SUMP_ANCHORS.deep.tallowLamps.length;
    const idx = clamp(Math.floor(Number.isFinite(lampIndex) ? lampIndex : 0), 0, lampCount - 1);
    // Subtle pitch drop down the 8-lamp sequence; final lamp (#7) hits heavier.
    const stepScale = 1 - idx * 0.032;
    const isFinal = idx === lampCount - 1;
    const heavy = isFinal ? 1.18 : 1;

    // Mechanical breaker clack transient
    this.noiseBurst(f, 'white', 0, 0.034, 0.72 * heavy, {
      filter: 'bandpass',
      freqStart: 1650 * stepScale,
      freqEnd: 820 * stepScale,
      q: 1.9,
      attack: 0.002,
    });
    // Double mechanical latch snap
    this.tone(f, 'triangle', 0, 0.032, 440 * stepScale, 190 * stepScale, 0.42 * heavy, { attack: 0.0015 });
    this.tone(f, 'square', 0.028, 0.036, 310 * stepScale, 125 * stepScale, 0.28 * heavy, {
      attack: 0.0015,
      filter: 'lowpass',
      filterFreq: 1400,
    });
    // Steel junction-box thump
    this.tone(f, 'sine', 0, 0.095, 148 * stepScale, 46, 0.62 * heavy, { attack: 0.002 });

    // Sodium ballast buzz (120 Hz + 240 Hz mains harmonics) sagging down and flickering out
    const buzzDur = isFinal ? 0.84 : 0.7;
    const baseHz = 120 * (0.97 + (idx % 3) * 0.025);
    this.tone(f, 'sawtooth', 0.02, buzzDur, baseHz, baseHz * 0.44, 0.26, {
      attack: 0.015,
      filter: 'bandpass',
      filterFreq: 380 * stepScale,
      filterEnd: 115,
      q: 2.6,
    });
    this.tone(f, 'square', 0.025, buzzDur * 0.85, baseHz * 2, baseHz * 0.82, 0.14, {
      attack: 0.01,
      filter: 'bandpass',
      filterFreq: 680 * stepScale,
      filterEnd: 170,
      q: 3.1,
    });
    // Dying filament sputter crackle
    this.noiseBurst(f, 'crackle', 0.06, buzzDur * 0.75, 0.24, {
      filter: 'bandpass',
      freqStart: 2200,
      freqEnd: 750,
      q: 2.0,
      attack: 0.01,
    });
    return true;
  }

  /** Crisp tactical helmet switch click + faint electrical hum. */
  helmetLampToggle(on: boolean, opts?: SumpSfxPlayOptions): boolean {
    const f = this.begin('helmetLampToggle', opts);
    if (!f) return false;

    // Crisp tactical switch click + detent
    this.noiseBurst(f, 'white', 0, 0.018, 0.52, {
      filter: 'highpass',
      freqStart: on ? 3000 : 2400,
      q: 1.2,
      attack: 0.001,
    });
    this.tone(f, 'triangle', 0, 0.024, on ? 1950 : 1380, on ? 780 : 490, 0.44, { attack: 0.001 });
    this.tone(f, 'square', 0.018, 0.02, on ? 1280 : 880, on ? 620 : 390, 0.22, {
      attack: 0.001,
      filter: 'bandpass',
      filterFreq: 1800,
      q: 2.2,
    });

    // Faint electrical hum (warm-up on / capacitor drop off)
    if (on) {
      this.tone(f, 'sine', 0.022, 0.24, 175, 240, 0.09, { attack: 0.03 });
      this.tone(f, 'triangle', 0.025, 0.22, 60, 60, 0.06, {
        attack: 0.03,
        filter: 'lowpass',
        filterFreq: 220,
      });
    } else {
      this.tone(f, 'sine', 0.016, 0.14, 235, 72, 0.08, { attack: 0.008 });
    }
    return true;
  }

  /** High-density glass crash + wet tallow splash. */
  vatGlassShatter(opts?: SumpSfxPlayOptions): boolean {
    const f = this.begin('vatGlassShatter', opts);
    if (!f) return false;

    // Immediate reinforced-glass impact crack
    this.noiseBurst(f, 'white', 0, 0.22, 0.72, {
      filter: 'highpass',
      freqStart: 1500,
      freqEnd: 2800,
      q: 0.9,
      attack: 0.002,
    });
    // Six staggered inharmonic glass shard rings
    const shards: readonly [offset: number, hz: number, dur: number, amp: number][] = [
      [0.0, 3180, 0.18, 0.24],
      [0.018, 4620, 0.15, 0.2],
      [0.042, 2540, 0.22, 0.18],
      [0.075, 5890, 0.14, 0.16],
      [0.12, 3910, 0.19, 0.14],
      [0.19, 6420, 0.13, 0.11],
    ];
    for (const [off, hz, dur, amp] of shards) {
      this.tone(f, 'sine', off, dur, hz, hz * 0.94, amp, { attack: 0.0015 });
    }
    // Cascading shard scatter
    this.noiseBurst(f, 'crackle', 0.04, 0.56, 0.45, {
      filter: 'highpass',
      freqStart: 3200,
      q: 1.1,
      attack: 0.015,
    });

    // Heavy wet tallow liquid splash
    this.noiseBurst(f, 'pink', 0.045, 0.68, 0.64, {
      filter: 'bandpass',
      freqStart: 960,
      freqEnd: 290,
      q: 2.2,
      attack: 0.02,
    });
    this.tone(f, 'sine', 0.05, 0.26, 162, 66, 0.52, { attack: 0.01 });
    this.noiseBurst(f, 'pink', 0.24, 0.34, 0.32, {
      filter: 'bandpass',
      freqStart: 640,
      freqEnd: 220,
      q: 2.8,
      attack: 0.025,
    });
    return true;
  }

  /** Low pressurized gas burst + sustained grease-fire crackle. */
  tallowFireRoar(opts?: SumpSfxPlayOptions): boolean {
    const f = this.begin('tallowFireRoar', opts);
    if (!f) return false;

    // Low pressurized gas ignition punch
    this.tone(f, 'sine', 0, 0.38, 96, 36, 0.68, { attack: 0.012 });
    this.noiseBurst(f, 'brown', 0, 1.32, 0.76, {
      filter: 'lowpass',
      freqStart: 220,
      freqMid: 960,
      freqMidAt: 0.16,
      freqEnd: 280,
      q: 1.1,
      attack: 0.04,
    });
    // Mid-band roaring flame body
    this.noiseBurst(f, 'pink', 0.03, 1.35, 0.46, {
      filter: 'bandpass',
      freqStart: 420,
      freqMid: 780,
      freqMidAt: 0.22,
      freqEnd: 360,
      q: 1.2,
      attack: 0.06,
    });
    // Sustained hot grease-fire crackle
    this.noiseBurst(f, 'crackle', 0.08, 1.32, 0.54, {
      filter: 'bandpass',
      freqStart: 2900,
      freqEnd: 2100,
      q: 1.5,
      attack: 0.05,
    });
    return true;
  }

  // =========================================================================
  // 2. New Zombie Enemies
  // =========================================================================

  /** Spitter pressurized glob launch. */
  spitterGlobLaunch(opts?: SumpSfxPlayOptions): boolean {
    const f = this.begin('spitterGlobLaunch', opts);
    if (!f) return false;

    this.tone(f, 'triangle', 0, 0.23, 210, 520, 0.44, {
      attack: 0.012,
      freqEnd2: 175,
      freqMidAt: 0.08,
      filter: 'bandpass',
      filterFreq: 860,
      q: 2.4,
    });
    this.tone(f, 'sine', 0, 0.1, 330, 128, 0.38, { attack: 0.006 });
    this.noiseBurst(f, 'pink', 0.015, 0.22, 0.54, {
      filter: 'bandpass',
      freqStart: 720,
      freqMid: 2150,
      freqMidAt: 0.075,
      freqEnd: 880,
      q: 3.1,
      attack: 0.012,
    });
    return true;
  }

  /** Spitter sac rupture: wet pressurized pop + acid hiss. */
  spitterSacBurst(opts?: SumpSfxPlayOptions): boolean {
    const f = this.begin('spitterSacBurst', opts);
    if (!f) return false;

    // Wet pressurized pop
    this.tone(f, 'sine', 0, 0.15, 118, 420, 0.68, {
      attack: 0.004,
      freqEnd2: 64,
      freqMidAt: 0.028,
    });
    this.noiseBurst(f, 'pink', 0, 0.19, 0.62, {
      filter: 'bandpass',
      freqStart: 880,
      freqEnd: 310,
      q: 2.3,
      attack: 0.004,
    });
    // Corrosive acid hiss + sizzle
    this.noiseBurst(f, 'white', 0.035, 0.84, 0.44, {
      filter: 'bandpass',
      freqStart: 5800,
      freqEnd: 2350,
      q: 1.5,
      attack: 0.02,
    });
    this.noiseBurst(f, 'crackle', 0.05, 0.82, 0.48, {
      filter: 'highpass',
      freqStart: 2700,
      q: 1.2,
      attack: 0.02,
    });
    return true;
  }

  /** Sump Hound ragged predator snarl. */
  houndSnarl(opts?: SumpSfxPlayOptions): boolean {
    const f = this.begin('houndSnarl', opts);
    if (!f) return false;

    this.fmTone(f, {
      offset: 0,
      duration: 0.44,
      carrierType: 'sawtooth',
      carrierStart: 122,
      carrierEnd: 94,
      modFreq: 34,
      modDepth: 42,
      gain: 0.56,
      attack: 0.035,
      filter: 'bandpass',
      filterStart: 560,
      filterEnd: 980,
      q: 3.2,
      drive: 'soft',
    });
    this.noiseBurst(f, 'pink', 0.02, 0.39, 0.42, {
      filter: 'bandpass',
      freqStart: 1150,
      freqEnd: 780,
      q: 2.6,
      attack: 0.03,
    });
    return true;
  }

  /** Sump Hound lunge whoosh into bone-crunching bite. */
  houndLungeBite(opts?: SumpSfxPlayOptions): boolean {
    const f = this.begin('houndLungeBite', opts);
    if (!f) return false;

    // Lunge air rush
    this.noiseBurst(f, 'pink', 0, 0.11, 0.42, {
      filter: 'bandpass',
      freqStart: 420,
      freqEnd: 1650,
      q: 2.0,
      attack: 0.015,
    });
    // Jaw snap + bone crunch
    this.noiseBurst(f, 'white', 0.082, 0.042, 0.72, {
      filter: 'highpass',
      freqStart: 1850,
      q: 1.4,
      attack: 0.002,
    });
    this.tone(f, 'square', 0.082, 0.048, 690, 185, 0.44, {
      attack: 0.002,
      filter: 'lowpass',
      filterFreq: 2100,
    });
    this.tone(f, 'sine', 0.085, 0.11, 168, 54, 0.62, { attack: 0.003 });
    return true;
  }

  /** Butcher steel chain links rattling. */
  butcherChainRattle(opts?: SumpSfxPlayOptions): boolean {
    const f = this.begin('butcherChainRattle', opts);
    if (!f) return false;

    const links: readonly [offset: number, hz: number, dur: number, amp: number][] = [
      [0.0, 2140, 0.055, 0.34],
      [0.068, 3260, 0.048, 0.3],
      [0.145, 1890, 0.062, 0.36],
      [0.23, 3940, 0.05, 0.28],
      [0.32, 2680, 0.075, 0.32],
    ];
    for (const [off, hz, dur, amp] of links) {
      this.tone(f, 'triangle', off, dur, hz, hz * 0.91, amp, {
        attack: 0.002,
        filter: 'bandpass',
        filterFreq: hz * 1.15,
        q: 4.2,
      });
      this.noiseBurst(f, 'white', off, dur * 0.75, amp * 0.75, {
        filter: 'bandpass',
        freqStart: 3500,
        freqEnd: 2600,
        q: 4.5,
        attack: 0.002,
      });
    }
    return true;
  }

  /** Butcher spinning hook throw + trailing chain whip. */
  butcherHookThrow(opts?: SumpSfxPlayOptions): boolean {
    const f = this.begin('butcherHookThrow', opts);
    if (!f) return false;

    // Doppler chain whip swoosh
    this.noiseBurst(f, 'pink', 0, 0.36, 0.64, {
      filter: 'bandpass',
      freqStart: 340,
      freqMid: 1920,
      freqMidAt: 0.14,
      freqEnd: 460,
      q: 2.5,
      attack: 0.02,
    });
    // Metallic iron whir
    this.tone(f, 'sawtooth', 0.01, 0.32, 260, 560, 0.34, {
      attack: 0.025,
      freqEnd2: 215,
      freqMidAt: 0.14,
      filter: 'bandpass',
      filterFreq: 1200,
      q: 3.0,
    });
    // Trailing link snaps
    this.tone(f, 'triangle', 0.06, 0.045, 2940, 2240, 0.26, { attack: 0.002 });
    this.tone(f, 'triangle', 0.16, 0.05, 3420, 2650, 0.22, { attack: 0.002 });
    this.tone(f, 'triangle', 0.26, 0.06, 2580, 1980, 0.2, { attack: 0.002 });
    return true;
  }

  /** Metallic ricochet spark off a Butcher cleaver flat. */
  butcherBladeSpark(opts?: SumpSfxPlayOptions): boolean {
    const f = this.begin('butcherBladeSpark', opts);
    if (!f) return false;

    // Razor transient impact
    this.noiseBurst(f, 'white', 0, 0.028, 0.65, {
      filter: 'highpass',
      freqStart: 3300,
      q: 1.5,
      attack: 0.001,
    });
    // High-Q screaming ricochet glides
    this.tone(f, 'sine', 0, 0.36, 4280, 1620, 0.44, { attack: 0.0015 });
    this.tone(f, 'triangle', 0.004, 0.32, 5940, 2340, 0.32, {
      attack: 0.0015,
      drive: 'fold',
      filter: 'bandpass',
      filterFreq: 3600,
      filterEnd: 1700,
      q: 4.5,
    });
    // Electric spark sizzle tail
    this.noiseBurst(f, 'crackle', 0.02, 0.19, 0.42, {
      filter: 'highpass',
      freqStart: 4400,
      q: 1.2,
      attack: 0.005,
    });
    return true;
  }

  /** Visceral Butcher cleaver-arm sever + iron blade clatter. */
  butcherArmSever(opts?: SumpSfxPlayOptions): boolean {
    const f = this.begin('butcherArmSever', opts);
    if (!f) return false;

    // Bone + joint snap
    this.noiseBurst(f, 'white', 0, 0.07, 0.66, {
      filter: 'bandpass',
      freqStart: 2200,
      freqEnd: 950,
      q: 1.8,
      attack: 0.002,
    });
    this.tone(f, 'square', 0, 0.08, 430, 108, 0.42, {
      attack: 0.002,
      filter: 'lowpass',
      filterFreq: 1500,
    });
    // Wet arterial tear
    this.noiseBurst(f, 'pink', 0.025, 0.34, 0.56, {
      filter: 'bandpass',
      freqStart: 620,
      freqMid: 1420,
      freqMidAt: 0.09,
      freqEnd: 260,
      q: 2.2,
      attack: 0.01,
    });
    // Heavy iron cleaver dropping to concrete
    this.tone(f, 'sine', 0.16, 0.24, 118, 42, 0.62, { attack: 0.004 });
    this.tone(f, 'triangle', 0.165, 0.36, 910, 860, 0.32, { attack: 0.002, drive: 'fold' });
    this.tone(f, 'sine', 0.17, 0.38, 1385, 1340, 0.24, { attack: 0.002 });
    return true;
  }

  /** Bloater cyst rupture: wet membrane tear + Skitter skittering chirp. */
  bloaterCystPop(opts?: SumpSfxPlayOptions): boolean {
    const f = this.begin('bloaterCystPop', opts);
    if (!f) return false;

    // Wet membrane pop + tear
    this.tone(f, 'sine', 0, 0.16, 152, 520, 0.58, {
      attack: 0.004,
      freqEnd2: 88,
      freqMidAt: 0.032,
    });
    this.noiseBurst(f, 'pink', 0.01, 0.26, 0.56, {
      filter: 'bandpass',
      freqStart: 540,
      freqMid: 1320,
      freqMidAt: 0.08,
      freqEnd: 380,
      q: 2.9,
      attack: 0.008,
    });

    // Skitter skittering hatchling chirps (3 rapid insectoid bursts)
    const chirps: readonly [offset: number, startHz: number, endHz: number, dur: number][] = [
      [0.11, 2100, 3450, 0.075],
      [0.2, 2650, 1750, 0.07],
      [0.285, 1950, 3200, 0.09],
    ];
    for (const [off, sHz, eHz, dur] of chirps) {
      this.fmTone(f, {
        offset: off,
        duration: dur,
        carrierType: 'sawtooth',
        carrierStart: sHz,
        carrierEnd: eHz,
        modFreq: 78,
        modDepth: 260,
        gain: 0.34,
        attack: 0.006,
        filter: 'bandpass',
        filterStart: 2700,
        filterEnd: 2300,
        q: 3.8,
      });
    }
    return true;
  }

  /** Bloater cysts cooking under thermal fire: charred sizzle. */
  bloaterCystCook(opts?: SumpSfxPlayOptions): boolean {
    const f = this.begin('bloaterCystCook', opts);
    if (!f) return false;

    this.noiseBurst(f, 'crackle', 0, 0.72, 0.62, {
      filter: 'highpass',
      freqStart: 2450,
      q: 1.2,
      attack: 0.025,
    });
    this.noiseBurst(f, 'white', 0.015, 0.68, 0.42, {
      filter: 'bandpass',
      freqStart: 3900,
      freqEnd: 2150,
      q: 1.8,
      attack: 0.03,
    });
    // Low viscous boil undertone
    this.tone(f, 'sine', 0.04, 0.44, 130, 175, 0.16, {
      attack: 0.05,
      freqEnd2: 96,
      freqMidAt: 0.2,
    });
    return true;
  }

  /** Howler PA horn distortion sweep + resonant feedback spike. */
  howlerFeedbackShriek(opts?: SumpSfxPlayOptions): boolean {
    const f = this.begin('howlerFeedbackShriek', opts);
    if (!f) return false;

    // Distorted PA horn sweep
    this.tone(f, 'sawtooth', 0, 0.88, 480, 1880, 0.44, {
      attack: 0.045,
      freqEnd2: 1320,
      freqMidAt: 0.42,
      filter: 'bandpass',
      filterFreq: 1480,
      filterEnd: 1750,
      q: 5.5,
      drive: 'hard',
    });
    this.tone(f, 'square', 0.02, 0.8, 245, 920, 0.24, {
      attack: 0.04,
      filter: 'bandpass',
      filterFreq: 1200,
      q: 4.5,
      drive: 'hard',
    });
    // Piercing resonant feedback spike locking in
    this.tone(f, 'sine', 0.12, 0.8, 2860, 2940, 0.36, { attack: 0.09 });
    this.tone(f, 'sine', 0.15, 0.72, 5720, 5880, 0.14, { attack: 0.1 });
    // Megaphone static bed
    this.noiseBurst(f, 'white', 0.02, 0.82, 0.26, {
      filter: 'bandpass',
      freqStart: 1900,
      freqEnd: 2800,
      q: 3.5,
      attack: 0.04,
      drive: 'hard',
    });
    return true;
  }

  /** Howler shattered megaphone crackle + diaphragm blowout. */
  howlerSpeakerPop(opts?: SumpSfxPlayOptions): boolean {
    const f = this.begin('howlerSpeakerPop', opts);
    if (!f) return false;

    // Diaphragm blowout thump + arc pop
    this.tone(f, 'sine', 0, 0.12, 185, 38, 0.68, { attack: 0.002 });
    this.noiseBurst(f, 'white', 0, 0.04, 0.64, {
      filter: 'bandpass',
      freqStart: 2200,
      freqEnd: 900,
      q: 1.5,
      attack: 0.001,
      drive: 'hard',
    });
    // Dying feedback carrier drop
    this.tone(f, 'sawtooth', 0.02, 0.34, 1020, 210, 0.24, {
      attack: 0.005,
      filter: 'bandpass',
      filterFreq: 1550,
      filterEnd: 420,
      q: 3.4,
      drive: 'hard',
    });
    // Stuttering shattered megaphone crackle
    this.noiseBurst(f, 'crackle', 0.04, 0.5, 0.56, {
      filter: 'bandpass',
      freqStart: 1700,
      freqEnd: 1100,
      q: 3.0,
      attack: 0.008,
      drive: 'hard',
    });
    return true;
  }

  /** Lurker wet drop from ceiling perch. */
  lurkerWetDrop(opts?: SumpSfxPlayOptions): boolean {
    const f = this.begin('lurkerWetDrop', opts);
    if (!f) return false;

    // Ceiling suction detachment
    this.tone(f, 'sine', 0, 0.085, 390, 145, 0.34, { attack: 0.006 });
    this.noiseBurst(f, 'pink', 0.02, 0.16, 0.32, {
      filter: 'bandpass',
      freqStart: 920,
      freqEnd: 340,
      q: 2.2,
      attack: 0.01,
    });
    // Heavy wet flesh landing slap
    this.tone(f, 'sine', 0.15, 0.22, 128, 44, 0.66, { attack: 0.004 });
    this.noiseBurst(f, 'pink', 0.15, 0.26, 0.58, {
      filter: 'bandpass',
      freqStart: 700,
      freqEnd: 230,
      q: 2.1,
      attack: 0.005,
    });
    return true;
  }

  /** Lurker whip-fast fibrous tendril snap. */
  lurkerTendrilSnap(opts?: SumpSfxPlayOptions): boolean {
    const f = this.begin('lurkerTendrilSnap', opts);
    if (!f) return false;

    // Air-slice whip crack
    this.noiseBurst(f, 'white', 0, 0.09, 0.64, {
      filter: 'bandpass',
      freqStart: 620,
      freqEnd: 4300,
      q: 2.0,
      attack: 0.022,
    });
    // Elastic fibrous cord twang
    this.tone(f, 'triangle', 0.045, 0.18, 540, 185, 0.52, {
      attack: 0.003,
      freqEnd2: 295,
      freqMidAt: 0.075,
    });
    // Sharp snap tip transient
    this.noiseBurst(f, 'white', 0.062, 0.028, 0.58, {
      filter: 'highpass',
      freqStart: 2600,
      q: 1.2,
      attack: 0.001,
    });
    return true;
  }

  // =========================================================================
  // 3. Bosses & Seraphim
  // =========================================================================

  /** The Misprint winch armored shutter opening (`open = true`) or slamming shut (`open = false`). */
  misprintWinchShutter(open: boolean, opts?: SumpSfxPlayOptions): boolean {
    const f = this.begin('misprintWinchShutter', opts);
    if (!f) return false;

    if (open) {
      // Latch release clank
      this.tone(f, 'triangle', 0, 0.055, 640, 290, 0.42, { attack: 0.002 });
      this.noiseBurst(f, 'white', 0, 0.04, 0.48, {
        filter: 'bandpass',
        freqStart: 1900,
        freqEnd: 900,
        q: 2.0,
        attack: 0.002,
      });
      // Rising winch motor + armored slide
      this.tone(f, 'sawtooth', 0.035, 0.43, 86, 168, 0.36, {
        attack: 0.03,
        filter: 'bandpass',
        filterFreq: 380,
        filterEnd: 920,
        q: 2.4,
      });
      this.noiseBurst(f, 'pink', 0.035, 0.42, 0.44, {
        filter: 'bandpass',
        freqStart: 420,
        freqEnd: 1150,
        q: 2.2,
        attack: 0.03,
      });
      // Steel stop clunk
      this.tone(f, 'sine', 0.44, 0.1, 118, 46, 0.52, { attack: 0.003 });
    } else {
      // Descending armored shutter grind
      this.tone(f, 'sawtooth', 0, 0.35, 162, 74, 0.38, {
        attack: 0.02,
        filter: 'bandpass',
        filterFreq: 860,
        filterEnd: 280,
        q: 2.5,
      });
      this.noiseBurst(f, 'pink', 0, 0.34, 0.46, {
        filter: 'bandpass',
        freqStart: 980,
        freqEnd: 320,
        q: 2.0,
        attack: 0.02,
      });
      // Heavy armored lock slam
      this.tone(f, 'sine', 0.33, 0.18, 122, 36, 0.72, { attack: 0.002 });
      this.tone(f, 'triangle', 0.335, 0.14, 520, 210, 0.44, { attack: 0.002, drive: 'soft' });
    }
    return true;
  }

  /** The Misprint high-tension winch cable snapping. */
  misprintCableSnap(opts?: SumpSfxPlayOptions): boolean {
    const f = this.begin('misprintCableSnap', opts);
    if (!f) return false;

    // Gunshot-like steel snap transient
    this.noiseBurst(f, 'white', 0, 0.07, 0.78, {
      filter: 'highpass',
      freqStart: 1200,
      q: 1.1,
      attack: 0.001,
    });
    // Violent downward steel-whip twang
    this.tone(f, 'sawtooth', 0.005, 0.48, 1460, 185, 0.52, {
      attack: 0.002,
      filter: 'bandpass',
      filterFreq: 1850,
      filterEnd: 420,
      q: 3.4,
      drive: 'fold',
    });
    this.tone(f, 'triangle', 0.01, 0.42, 2880, 760, 0.34, { attack: 0.002 });
    // Heavy winch recoil thud
    this.tone(f, 'sine', 0.015, 0.24, 126, 38, 0.66, { attack: 0.004 });
    return true;
  }

  /** The Misprint rapid wet biomass regrowth. */
  misprintRegrowWet(opts?: SumpSfxPlayOptions): boolean {
    const f = this.begin('misprintRegrowWet', opts);
    if (!f) return false;

    // Pulsing organic growth swell
    this.fmTone(f, {
      offset: 0,
      duration: 0.8,
      carrierType: 'triangle',
      carrierStart: 82,
      carrierEnd: 185,
      modFreq: 9.5,
      modDepth: 22,
      gain: 0.48,
      attack: 0.12,
      filter: 'lowpass',
      filterStart: 320,
      filterEnd: 880,
      q: 1.8,
    });
    // Visceral wet churn
    this.noiseBurst(f, 'pink', 0.02, 0.78, 0.54, {
      filter: 'bandpass',
      freqStart: 250,
      freqMid: 1180,
      freqMidAt: 0.42,
      freqEnd: 460,
      q: 2.8,
      attack: 0.1,
    });
    // Staggered tendon-knit squelches
    this.tone(f, 'sine', 0.18, 0.12, 260, 440, 0.24, { attack: 0.01 });
    this.tone(f, 'sine', 0.42, 0.14, 210, 380, 0.26, { attack: 0.01 });
    return true;
  }

  /** The Remainder kiln intake vacuum suction draw. */
  remainderIntakeSuction(opts?: SumpSfxPlayOptions): boolean {
    const f = this.begin('remainderIntakeSuction', opts);
    if (!f) return false;

    // Deep brown-noise kiln vacuum vortex
    this.noiseBurst(f, 'brown', 0, 1.08, 0.76, {
      filter: 'lowpass',
      freqStart: 150,
      freqMid: 820,
      freqMidAt: 0.62,
      freqEnd: 320,
      q: 1.4,
      attack: 0.18,
    });
    // Hollow turbine/throat intake whistle
    this.noiseBurst(f, 'pink', 0.06, 0.98, 0.44, {
      filter: 'bandpass',
      freqStart: 260,
      freqMid: 860,
      freqMidAt: 0.66,
      freqEnd: 420,
      q: 4.5,
      attack: 0.2,
    });
    // Sub-bass vacuum throb
    this.tone(f, 'sine', 0, 1.05, 48, 86, 0.56, {
      attack: 0.22,
      freqEnd2: 52,
      freqMidAt: 0.68,
    });
    return true;
  }

  /** The Remainder bomber-choke: swelling sub-bass throat bulge + hydraulic detonation. */
  remainderBomberChoke(opts?: SumpSfxPlayOptions): boolean {
    const f = this.begin('remainderBomberChoke', opts);
    if (!f) return false;

    // Phase 1 (0..0.52s): Swelling sub-bass throat bulge
    this.tone(f, 'sine', 0, 0.54, 42, 122, 0.72, { attack: 0.42 });
    this.tone(f, 'triangle', 0.04, 0.5, 84, 228, 0.36, {
      attack: 0.38,
      filter: 'lowpass',
      filterFreq: 380,
      filterEnd: 740,
    });
    this.noiseBurst(f, 'brown', 0.02, 0.5, 0.46, {
      filter: 'bandpass',
      freqStart: 170,
      freqEnd: 460,
      q: 3.0,
      attack: 0.34,
    });

    // Phase 2 (0.52s..1.40s): Hydraulic detonation
    this.tone(f, 'sine', 0.52, 0.58, 138, 28, 0.88, { attack: 0.005 });
    this.noiseBurst(f, 'brown', 0.52, 0.86, 0.82, {
      filter: 'lowpass',
      freqStart: 1900,
      freqEnd: 150,
      q: 1.2,
      attack: 0.008,
      drive: 'soft',
    });
    // Pressurized hydraulic steam blowout
    this.noiseBurst(f, 'white', 0.55, 0.56, 0.42, {
      filter: 'highpass',
      freqStart: 2250,
      q: 1.3,
      attack: 0.015,
    });
    return true;
  }

  /** The Remainder colossal arm slam impact. */
  remainderArmSlam(opts?: SumpSfxPlayOptions): boolean {
    const f = this.begin('remainderArmSlam', opts);
    if (!f) return false;

    // Sub-bass shockwave
    this.tone(f, 'sine', 0, 0.5, 112, 26, 0.88, { attack: 0.004 });
    // Industrial impact crunch
    this.noiseBurst(f, 'brown', 0, 0.46, 0.78, {
      filter: 'lowpass',
      freqStart: 1450,
      freqEnd: 210,
      q: 1.1,
      attack: 0.005,
    });
    this.noiseBurst(f, 'pink', 0, 0.24, 0.52, {
      filter: 'bandpass',
      freqStart: 950,
      freqEnd: 320,
      q: 1.6,
      attack: 0.003,
    });
    // Steel superstructure overtone ring
    this.tone(f, 'triangle', 0.005, 0.56, 315, 298, 0.26, { attack: 0.003 });
    this.tone(f, 'sine', 0.008, 0.52, 478, 462, 0.18, { attack: 0.003 });
    return true;
  }

  /** The Remainder hydraulic arm sever. */
  remainderArmSever(opts?: SumpSfxPlayOptions): boolean {
    const f = this.begin('remainderArmSever', opts);
    if (!f) return false;

    // Metal shear screech
    this.tone(f, 'sawtooth', 0, 0.36, 940, 255, 0.52, {
      attack: 0.006,
      filter: 'bandpass',
      filterFreq: 1350,
      filterEnd: 460,
      q: 3.4,
      drive: 'hard',
    });
    // Structural break sub thud
    this.tone(f, 'sine', 0.01, 0.4, 134, 34, 0.82, { attack: 0.004 });
    // Hydraulic pressure blowout hiss
    this.noiseBurst(f, 'white', 0.04, 0.58, 0.48, {
      filter: 'bandpass',
      freqStart: 2600,
      freqEnd: 920,
      q: 1.6,
      attack: 0.015,
    });
    // Debris cascade
    this.noiseBurst(f, 'crackle', 0.12, 0.54, 0.46, {
      filter: 'bandpass',
      freqStart: 1900,
      freqEnd: 850,
      q: 1.4,
      attack: 0.02,
    });
    return true;
  }

  /** The Remainder bore-lid brake housing blowout. */
  remainderLidBrakeBlow(opts?: SumpSfxPlayOptions): boolean {
    const f = this.begin('remainderLidBrakeBlow', opts);
    if (!f) return false;

    // Shear-bolt blast
    this.tone(f, 'sine', 0, 0.26, 152, 38, 0.78, { attack: 0.003 });
    this.noiseBurst(f, 'white', 0, 0.1, 0.72, {
      filter: 'bandpass',
      freqStart: 1650,
      freqEnd: 650,
      q: 1.3,
      attack: 0.002,
    });
    // High-pressure pneumatic vent
    this.noiseBurst(f, 'pink', 0.03, 0.88, 0.56, {
      filter: 'bandpass',
      freqStart: 3600,
      freqEnd: 1080,
      q: 1.7,
      attack: 0.015,
    });
    // Cast-iron brake housing ring
    this.tone(f, 'sine', 0.01, 0.64, 742, 725, 0.28, { attack: 0.002 });
    this.tone(f, 'triangle', 0.014, 0.58, 1188, 1160, 0.2, { attack: 0.002 });
    return true;
  }

  /** The Remainder bore lid opening: massive steel groan + distant night wind rush. */
  remainderLidOpen(opts?: SumpSfxPlayOptions): boolean {
    const f = this.begin('remainderLidOpen', opts);
    if (!f) return false;

    // Massive steel-on-steel structural groan
    this.tone(f, 'sawtooth', 0, 1.56, 54, 76, 0.48, {
      attack: 0.28,
      freqEnd2: 60,
      freqMidAt: 0.85,
      filter: 'bandpass',
      filterFreq: 240,
      filterEnd: 560,
      q: 5.2,
      drive: 'soft',
    });
    this.tone(f, 'sawtooth', 0.04, 1.5, 81, 118, 0.34, {
      attack: 0.32,
      freqEnd2: 92,
      freqMidAt: 0.9,
      filter: 'bandpass',
      filterFreq: 340,
      filterEnd: 680,
      q: 5.5,
    });
    // Sub-bass bearing rumble
    this.tone(f, 'sine', 0, 1.48, 36, 48, 0.62, {
      attack: 0.24,
      freqEnd2: 32,
      freqMidAt: 0.8,
    });

    // Distant night wind rush pouring down the bore shaft
    this.noiseBurst(f, 'pink', 0.32, 1.78, 0.52, {
      filter: 'bandpass',
      freqStart: 280,
      freqMid: 890,
      freqMidAt: 1.05,
      freqEnd: 410,
      q: 2.1,
      attack: 0.48,
    });
    this.noiseBurst(f, 'brown', 0.36, 1.72, 0.44, {
      filter: 'lowpass',
      freqStart: 180,
      freqMid: 420,
      freqMidAt: 1.0,
      freqEnd: 200,
      q: 1.0,
      attack: 0.45,
    });
    // Eerie high shaft draft tone
    this.tone(f, 'sine', 0.55, 1.45, 515, 610, 0.11, {
      attack: 0.42,
      freqEnd2: 468,
      freqMidAt: 0.72,
    });
    return true;
  }

  /** Bore airstrike ordnance impact plunging straight down the open shaft. */
  boreAirstrikeImpact(opts?: SumpSfxPlayOptions): boolean {
    const f = this.begin('boreAirstrikeImpact', opts);
    if (!f) return false;

    // Brief incoming ordnance whistle
    this.tone(f, 'sine', 0, 0.22, 1880, 420, 0.32, { attack: 0.025 });
    // Cataclysmic bore detonation
    this.tone(f, 'sine', 0.2, 0.98, 128, 22, 0.94, { attack: 0.004 });
    this.noiseBurst(f, 'brown', 0.2, 1.38, 0.88, {
      filter: 'lowpass',
      freqStart: 2650,
      freqEnd: 140,
      q: 1.1,
      attack: 0.008,
      drive: 'soft',
    });
    this.noiseBurst(f, 'pink', 0.21, 1.18, 0.62, {
      filter: 'bandpass',
      freqStart: 1400,
      freqEnd: 240,
      q: 1.3,
      attack: 0.01,
    });
    // Falling masonry / debris crackle tail
    this.noiseBurst(f, 'crackle', 0.42, 1.16, 0.44, {
      filter: 'bandpass',
      freqStart: 2400,
      freqEnd: 980,
      q: 1.4,
      attack: 0.06,
    });
    return true;
  }

  /** Seraphim reveal: ethereal shimmering golden harmonic chord. */
  seraphimUnfoldChord(opts?: SumpSfxPlayOptions): boolean {
    const f = this.begin('seraphimUnfoldChord', opts);
    if (!f) return false;

    // Open D-major-9 / Lydian golden chord (D3, D4, A4, E5, F#5, C#6) with gentle chorus detune
    const notes: readonly [hz: number, amp: number, type: OscillatorType, attack: number][] = [
      [146.83, 0.26, 'sine', 0.42],
      [293.66, 0.22, 'triangle', 0.36],
      [440.0, 0.19, 'sine', 0.34],
      [659.25, 0.16, 'sine', 0.4],
      [739.99, 0.15, 'triangle', 0.44],
      [1108.73, 0.11, 'sine', 0.48],
    ];
    for (let i = 0; i < notes.length; i++) {
      const [hz, amp, type, attack] = notes[i]!;
      const detuneRatio = i % 2 === 0 ? 1.0023 : 0.9977;
      this.tone(f, type, 0, 2.25, hz, hz * 1.001, amp, {
        attack,
        filter: 'lowpass',
        filterFreq: 1600,
        filterEnd: 6200,
        q: 0.8,
      });
      this.tone(f, 'sine', 0.03, 2.2, hz * detuneRatio, hz * detuneRatio, amp * 0.55, {
        attack: attack + 0.08,
      });
    }
    // Golden upper-harmonic shimmer (gentle 5.5 Hz FM shimmer on C#7/A6 partial)
    this.fmTone(f, {
      offset: 0.12,
      duration: 2.1,
      carrierType: 'sine',
      carrierStart: 2217.46,
      carrierEnd: 2224.0,
      modFreq: 5.5,
      modDepth: 14,
      gain: 0.1,
      attack: 0.55,
      filter: 'highpass',
      filterStart: 1200,
      filterEnd: 1200,
      q: 0.7,
    });
    return true;
  }

  /** Council override: harsh digital packet-crush static + Bureau telemetry beep. */
  councilCarrierSlam(opts?: SumpSfxPlayOptions): boolean {
    const f = this.begin('councilCarrierSlam', opts);
    if (!f) return false;

    // Slamming carrier drop
    this.tone(f, 'sine', 0, 0.14, 162, 42, 0.62, { attack: 0.002 });

    // Harsh digital packet-crush static slices
    const slices: readonly [offset: number, dur: number, carrierHz: number][] = [
      [0.0, 0.065, 1420],
      [0.08, 0.055, 2180],
      [0.155, 0.075, 1180],
      [0.245, 0.05, 2640],
    ];
    for (const [off, dur, hz] of slices) {
      this.noiseBurst(f, 'white', off, dur, 0.52, {
        filter: 'bandpass',
        freqStart: 2200,
        freqEnd: 1700,
        q: 2.2,
        attack: 0.0015,
        drive: 'hard',
      });
      this.tone(f, 'square', off, dur, hz, hz * 0.88, 0.28, {
        attack: 0.0015,
        filter: 'bandpass',
        filterFreq: 2100,
        q: 2.5,
        drive: 'hard',
      });
    }

    // Cold authoritative Bureau dual-tone telemetry beep
    this.tone(f, 'square', 0.32, 0.1, 1046.5, 1046.5, 0.24, {
      attack: 0.003,
      filter: 'lowpass',
      filterFreq: 3200,
    });
    this.tone(f, 'sine', 0.32, 0.1, 1046.5, 1046.5, 0.28, { attack: 0.003 });

    this.tone(f, 'square', 0.44, 0.16, 1568.0, 1568.0, 0.22, {
      attack: 0.003,
      filter: 'lowpass',
      filterFreq: 3800,
    });
    this.tone(f, 'sine', 0.44, 0.16, 1568.0, 1568.0, 0.28, { attack: 0.003 });
    return true;
  }

  // =========================================================================
  // Internal synthesis & graph helpers
  // =========================================================================

  private resolveContext(): AudioContext | null {
    if (this.disposed) return null;
    if (this.ac && this.ac.state !== 'closed') return this.ac;

    if (this.getContext) {
      const provided = this.getContext();
      if (provided && provided.state !== 'closed') {
        this.attach(provided, this.getDestination?.() ?? null);
        return this.ac;
      }
      return null;
    }

    if (this.explicitNull) return null;

    if (typeof AudioContext === 'undefined') return null;
    try {
      const created = new AudioContext({ latencyHint: 'interactive' });
      this.attach(created, null);
      this.ownsContext = true;
      return this.ac;
    } catch {
      return null;
    }
  }

  private syncMasterGain(): void {
    if (!this.masterGain) return;
    const target = this._muted ? 0 : this._volume;
    const ac = this.ac;
    if (ac && ac.state !== 'closed' && typeof this.masterGain.gain.setValueAtTime === 'function') {
      this.masterGain.gain.setValueAtTime(target, Math.max(0, ac.currentTime));
    } else {
      this.masterGain.gain.value = target;
    }
  }

  private disconnectMaster(): void {
    if (!this.masterGain) return;
    try {
      this.masterGain.disconnect();
    } catch {
      // Already disconnected or torn down
    }
    this.masterGain = null;
  }

  private getNoiseBank(ac: AudioContext): NoiseBank {
    if (!this.noise) {
      this.noise = buildNoiseBank(ac);
    }
    return this.noise;
  }

  private begin(cueId: SumpSfxCueId, opts?: SumpSfxPlayOptions): CueFrame | null {
    if (this.disposed || this._muted || this._volume <= 0) return null;
    const ac = this.resolveContext();
    if (!ac || ac.state === 'closed' || !this.masterGain) return null;

    const def = SUMP_SFX_CUES[cueId];
    const volMul = opts?.volume !== undefined && Number.isFinite(opts.volume)
      ? clamp(opts.volume, 0, MAX_GAIN)
      : 1;
    const cueGainVal = def.defaultGain * volMul;
    if (cueGainVal <= 0) return null;

    const pitch = opts?.pitch !== undefined && Number.isFinite(opts.pitch)
      ? clamp(opts.pitch, 0.25, 4)
      : 1;
    const delay = opts?.delay !== undefined && Number.isFinite(opts.delay)
      ? Math.max(0, opts.delay)
      : 0;

    if (ac.state === 'suspended' && typeof ac.resume === 'function') {
      void Promise.resolve(ac.resume()).catch(() => {});
    }

    const out = ac.createGain();
    out.gain.value = cueGainVal;

    if (
      opts?.pan !== undefined
      && Number.isFinite(opts.pan)
      && typeof ac.createStereoPanner === 'function'
    ) {
      const panner = ac.createStereoPanner();
      panner.pan.value = clamp(opts.pan, -1, 1);
      out.connect(panner);
      panner.connect(this.masterGain);
    } else {
      out.connect(this.masterGain);
    }

    const sr = Number.isFinite(ac.sampleRate) && ac.sampleRate > 0 ? ac.sampleRate : 44100;
    const now = Number.isFinite(ac.currentTime) ? Math.max(0, ac.currentTime) : 0;

    return {
      ac,
      out,
      t0: now + delay,
      pitch,
      sr,
      nyquist: Math.min(20000, sr * 0.45),
    };
  }

  private clampFreq(f: CueFrame, hz: number): number {
    return clamp(hz, MIN_FREQ_HZ, f.nyquist);
  }

  private maybeDrive(f: CueFrame, kind?: DriveKind): WaveShaperNode | null {
    if (!kind || typeof f.ac.createWaveShaper !== 'function') return null;
    const shaper = f.ac.createWaveShaper();
    shaper.curve = getDriveCurve(kind);
    shaper.oversample = 'none';
    return shaper;
  }

  /** Schedules a shaped oscillator voice with optional frequency envelope, filter, and waveshaper. */
  private tone(
    f: CueFrame,
    type: OscillatorType,
    offset: number,
    duration: number,
    freqStart: number,
    freqEnd: number,
    peakGain: number,
    cfg: {
      attack?: number;
      freqEnd2?: number;
      freqMidAt?: number;
      filter?: BiquadFilterType;
      filterFreq?: number;
      filterEnd?: number;
      q?: number;
      drive?: DriveKind;
    } = {},
  ): void {
    const start = f.t0 + Math.max(0, offset);
    const dur = Math.max(0.01, duration);
    const end = start + dur;
    const attack = clamp(cfg.attack ?? 0.005, 0.001, dur * 0.85);

    const osc = f.ac.createOscillator();
    osc.type = type;

    const hz0 = this.clampFreq(f, freqStart * f.pitch);
    const hz1 = this.clampFreq(f, freqEnd * f.pitch);
    osc.frequency.setValueAtTime(hz0, start);
    if (cfg.freqEnd2 !== undefined && cfg.freqMidAt !== undefined) {
      const midT = start + clamp(cfg.freqMidAt, 0.005, dur * 0.9);
      const hz2 = this.clampFreq(f, cfg.freqEnd2 * f.pitch);
      osc.frequency.exponentialRampToValueAtTime(hz1, midT);
      osc.frequency.exponentialRampToValueAtTime(hz2, end);
    } else if (Math.abs(hz1 - hz0) > 0.5) {
      osc.frequency.exponentialRampToValueAtTime(hz1, end);
    }

    const env = f.ac.createGain();
    const peak = Math.max(EXP_FLOOR * 2, peakGain);
    env.gain.setValueAtTime(EXP_FLOOR, start);
    env.gain.linearRampToValueAtTime(peak, start + attack);
    env.gain.exponentialRampToValueAtTime(EXP_FLOOR, end);

    let tail: AudioNode = osc;
    const shaper = this.maybeDrive(f, cfg.drive);
    if (shaper) {
      tail.connect(shaper);
      tail = shaper;
    }

    if (cfg.filter) {
      const biq = f.ac.createBiquadFilter();
      biq.type = cfg.filter;
      biq.Q.value = clamp(cfg.q ?? 1.2, 0.1, 30);
      const cut0 = this.clampFreq(f, (cfg.filterFreq ?? 1200) * Math.sqrt(f.pitch));
      biq.frequency.setValueAtTime(cut0, start);
      if (cfg.filterEnd !== undefined) {
        const cut1 = this.clampFreq(f, cfg.filterEnd * Math.sqrt(f.pitch));
        biq.frequency.exponentialRampToValueAtTime(cut1, end);
      }
      tail.connect(biq);
      tail = biq;
    }

    tail.connect(env);
    env.connect(f.out);

    osc.start(start);
    osc.stop(end + 0.01);
  }

  /** Schedules an FM-modulated oscillator voice (growls, chirps, pulsing biomass, golden shimmer). */
  private fmTone(
    f: CueFrame,
    cfg: {
      offset: number;
      duration: number;
      carrierType: OscillatorType;
      carrierStart: number;
      carrierEnd: number;
      modFreq: number;
      modDepth: number;
      gain: number;
      attack?: number;
      filter?: BiquadFilterType;
      filterStart?: number;
      filterEnd?: number;
      q?: number;
      drive?: DriveKind;
    },
  ): void {
    const start = f.t0 + Math.max(0, cfg.offset);
    const dur = Math.max(0.015, cfg.duration);
    const end = start + dur;
    const attack = clamp(cfg.attack ?? 0.01, 0.001, dur * 0.85);

    const carrier = f.ac.createOscillator();
    carrier.type = cfg.carrierType;
    const c0 = this.clampFreq(f, cfg.carrierStart * f.pitch);
    const c1 = this.clampFreq(f, cfg.carrierEnd * f.pitch);
    carrier.frequency.setValueAtTime(c0, start);
    if (Math.abs(c1 - c0) > 0.5) {
      carrier.frequency.exponentialRampToValueAtTime(c1, end);
    }

    const mod = f.ac.createOscillator();
    mod.type = 'sine';
    mod.frequency.setValueAtTime(clamp(cfg.modFreq, 0.1, f.nyquist), start);

    const modGain = f.ac.createGain();
    modGain.gain.setValueAtTime(cfg.modDepth * f.pitch, start);
    mod.connect(modGain);
    modGain.connect(carrier.frequency);

    const env = f.ac.createGain();
    const peak = Math.max(EXP_FLOOR * 2, cfg.gain);
    env.gain.setValueAtTime(EXP_FLOOR, start);
    env.gain.linearRampToValueAtTime(peak, start + attack);
    env.gain.exponentialRampToValueAtTime(EXP_FLOOR, end);

    let tail: AudioNode = carrier;
    const shaper = this.maybeDrive(f, cfg.drive);
    if (shaper) {
      tail.connect(shaper);
      tail = shaper;
    }

    if (cfg.filter) {
      const biq = f.ac.createBiquadFilter();
      biq.type = cfg.filter;
      biq.Q.value = clamp(cfg.q ?? 1.5, 0.1, 30);
      const cut0 = this.clampFreq(f, cfg.filterStart ?? 1000);
      biq.frequency.setValueAtTime(cut0, start);
      if (cfg.filterEnd !== undefined && Math.abs(cfg.filterEnd - cut0) > 1) {
        biq.frequency.exponentialRampToValueAtTime(this.clampFreq(f, cfg.filterEnd), end);
      }
      tail.connect(biq);
      tail = biq;
    }

    tail.connect(env);
    env.connect(f.out);

    carrier.start(start);
    mod.start(start);
    carrier.stop(end + 0.01);
    mod.stop(end + 0.01);
  }

  /** Schedules a filtered procedural noise burst from the cached deterministic noise bank. */
  private noiseBurst(
    f: CueFrame,
    kind: NoiseKind,
    offset: number,
    duration: number,
    peakGain: number,
    cfg: {
      filter?: BiquadFilterType;
      freqStart?: number;
      freqMid?: number;
      freqMidAt?: number;
      freqEnd?: number;
      q?: number;
      attack?: number;
      drive?: DriveKind;
    } = {},
  ): void {
    const start = f.t0 + Math.max(0, offset);
    const dur = Math.max(0.01, duration);
    const end = start + dur;
    const attack = clamp(cfg.attack ?? 0.008, 0.001, dur * 0.85);

    const bank = this.getNoiseBank(f.ac);
    const src = f.ac.createBufferSource();
    src.buffer = bank[kind];
    src.loop = true;

    const env = f.ac.createGain();
    const peak = Math.max(EXP_FLOOR * 2, peakGain);
    env.gain.setValueAtTime(EXP_FLOOR, start);
    env.gain.linearRampToValueAtTime(peak, start + attack);
    env.gain.exponentialRampToValueAtTime(EXP_FLOOR, end);

    let tail: AudioNode = src;
    const shaper = this.maybeDrive(f, cfg.drive);
    if (shaper) {
      tail.connect(shaper);
      tail = shaper;
    }

    if (cfg.filter) {
      const biq = f.ac.createBiquadFilter();
      biq.type = cfg.filter;
      biq.Q.value = clamp(cfg.q ?? 1.2, 0.1, 30);
      const cut0 = this.clampFreq(f, cfg.freqStart ?? 1200);
      biq.frequency.setValueAtTime(cut0, start);
      if (cfg.freqMid !== undefined && cfg.freqMidAt !== undefined) {
        const midT = start + clamp(cfg.freqMidAt, 0.005, dur * 0.9);
        biq.frequency.exponentialRampToValueAtTime(this.clampFreq(f, cfg.freqMid), midT);
        if (cfg.freqEnd !== undefined) {
          biq.frequency.exponentialRampToValueAtTime(this.clampFreq(f, cfg.freqEnd), end);
        }
      } else if (cfg.freqEnd !== undefined && Math.abs(cfg.freqEnd - cut0) > 1) {
        biq.frequency.exponentialRampToValueAtTime(this.clampFreq(f, cfg.freqEnd), end);
      }
      tail.connect(biq);
      tail = biq;
    }

    tail.connect(env);
    env.connect(f.out);

    src.start(start);
    src.stop(end + 0.01);
  }
}
