/**
 * Neurological posturing, tonic stiffening and clonic seizing for humanoid ragdolls.
 *
 * Shared by both living knockdowns (`Reflex`) and dead ragdolls (`MuscleState`):
 * - Living KOs & concussions: fencing response (asymmetrical tonic neck reflex), decorticate (arms flexed tight
 *   onto chest, legs straight, toes pointed) and decerebrate (arched back, head back, arms/legs rigid straight).
 * - Fatal non-decapitating headshots (`hole`, blunt melee) & partial head stumps (`partial`): brief tonic lock
 *   into decaying rhythmic clonic shudders and grounded distal twitching, then smooth release to limp.
 * - Fatal & paralysing high-spine/neck hits (`spine`): sharp upper-body arch & arm seize while legs stay dead limp.
 * - Electric/shock hits & kills (`shock`): high-frequency tetanic lock with tight curl and strong tremor.
 *
 * Every joint force goes through internal joint targets (`JointMuscle.pose` / `m.drive` / `m.gain`) or equal-and-
 * opposite torque pairs (`c.tau` / `-p.tau`), so seizing never injects net momentum into the body. Hands and feet
 * are merged bones (`ragdoll: 'merge'`) and get direct local wrist/ankle curl and shudder at zero physics cost.
 */
import * as THREE from 'three';
import type { HeadOutcome } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { clamp, lerp, smoothstep } from '../core/math';
import type { Rag, RagPart } from './rag';
import { MAX_BONES, type RigInfo } from './rigInfo';

export type KoPostureKind = 'fencing' | 'decorticate' | 'decerebrate' | 'spine' | 'shock';
export type SeizeKind = KoPostureKind | 'headshot' | 'partial';
export type SeizePhase = 'tonic' | 'clonic' | 'fade' | 'done';

/** Living knockdown posture attached to `KnockdownOptions.posture`. */
export interface KoPosture {
  kind: KoPostureKind;
  /** Which side the extended arm / head turn faces for `fencing` (+1 left, -1 right). */
  side: 1 | -1;
  /** Override hold seconds (tonic phase on a living KO). */
  hold?: number;
  /** 0..1 overall posture intensity (defaults to 1). */
  intensity?: number;
}

/** Dead corpse seize options attached to `RagdollOptions.seize`. */
export interface SeizeOptions {
  kind: SeizeKind;
  /** +1 left, -1 right (used by fencing sub-pose & asymmetry). */
  side?: 1 | -1;
  /** Sub-pose locked during `tonic` for `headshot` / `partial`. Random if omitted. */
  pose?: 'fencing' | 'decorticate' | 'decerebrate';
  /** Skip the initial tonic lock (drop limp, then twitch/seize once grounded). */
  skipTonic?: boolean;
  /** Override tonic hold seconds. */
  tonic?: number;
  /** Override clonic twitch seconds. */
  clonic?: number;
  /** Override fade-to-limp seconds. */
  fade?: number;
  /** 0..1 intensity scale (defaults to 1). */
  intensity?: number;
}

/**
 * Dramatic-first tuning table. All angles are in radians in bind-relative parent axes (+X left, +Y up, +Z forward):
 * - Elbow hinge bends in negative X (`-bend`).
 * - Knee hinge bends in positive X (`+bend`).
 * - Spine/head negative X arches/pitches back; positive X curls forward.
 * - Thigh negative X lifts forward (hip flexion); positive X extends straight/back.
 */
export const SeizeTuning = {
  /** Nearest dead corpses allowed to actively seize/twitch simultaneously (matches `FireTuning.curls`). */
  maxActive: 8,
  /** Seconds after death a seizing corpse stays protected from over-budget eviction if still active. */
  budgetGrace: 1.5,
  /** Seconds to slerp from entry pose into the locked tonic posture (fast snap without flipping airborne bodies). */
  snapSeconds: 0.11,
  /** Fast snap for electric shock hits. */
  shockSnapSeconds: 0.06,
  /** Extended trunk/leg stiff fall duration (seconds) when a living KO enters posturing. */
  livingPlankSeconds: 0.48,
  /** Multiplier on `lie` duration when a living enemy enters a KO posture so the pose reads before get-up. */
  livingLieMult: 1.4,

  /** Living KO posture roll odds (remainder is plain limp sack drop). */
  koOdds: {
    normal: { fencing: 0.30, decorticate: 0.15, decerebrate: 0.10 }, // 45% limp
    heavy: { fencing: 0.35, decorticate: 0.18, decerebrate: 0.17 },  // 30% limp
  },
  /** Fatal headshot seize odds by outcome (remainder is pure instant limp). */
  headshotOdds: {
    hole: { tonicAndClonic: 0.40, clonicOnly: 0.40 },    // 20% instant limp
    partial: { tonicAndClonic: 0.55, clonicOnly: 0.30 }, // 15% instant limp
    melee: { tonicAndClonic: 0.50, clonicOnly: 0.35 },   // 15% instant limp
    spine: 0.78,
    shock: 0.88,
  },

  /** Default phase durations in seconds [min, max]. */
  durations: {
    livingFencing: [1.55, 2.35] as readonly [number, number],
    livingDecorticate: [1.5, 2.25] as readonly [number, number],
    livingDecerebrate: [1.4, 2.1] as readonly [number, number],
    livingSpine: [1.0, 1.55] as readonly [number, number],
    livingShock: [0.85, 1.25] as readonly [number, number],
    livingFade: 0.42,

    holeTonic: [0.85, 1.40] as readonly [number, number],
    holeClonic: [2.0, 3.3] as readonly [number, number],
    partialTonic: [0.95, 1.55] as readonly [number, number],
    partialClonic: [2.2, 3.5] as readonly [number, number],
    spineTonic: [0.85, 1.35] as readonly [number, number],
    spineClonic: [1.6, 2.5] as readonly [number, number],
    shockTonic: [1.2, 1.9] as readonly [number, number],
    shockClonic: [0.85, 1.35] as readonly [number, number],
    deadFade: 0.52,
  },

  /** Drive strengths and stiffness gains while locked in tonic posture (crisp & stable within solver limits). */
  tonicDrive: {
    arm: 1.0,
    head: 1.0,
    spine: 1.0,
    leg: 1.0,
    gainArm: 6.4,
    gainTrunk: 5.0,
    gainLeg: 4.2,
    /** Full gravity carry on locked tonic arms so supine arms hold straight up in the air with zero sag. */
    armCarry: 1.0,
    headCarry: 0.96,
    /** Hips stay planted on the concrete; flexed knees/shins get light carry so jackknifed legs hold rigidly up. */
    legCarry: 0,
    flexLegCarry: 0.65,
  },

  /** Tight strained tonic tremor (small & rigid on posturing so limbs look locked solid; violent rapid buzz on shock). */
  tremor: {
    rateHz: 11.5,
    shockRateHz: 19.0,
    armAmp: 0.045,
    elbowAmp: 0.06,
    headAmp: 0.055,
    spineAmp: 0.028,
    legAmp: 0.028,
    wristAmp: 0.24,
    ankleAmp: 0.20,
    shockMult: 2.8,
  },

  /** Clonic phase: bold alternating rigid cramp-holds and sudden slack drops (not muddy buzz). */
  clonic: {
    /** Earliest age (s) and max body speed (m/s) before clonic-only corpses begin grounded twitching. */
    landAfter: 0.28,
    landSpeed: 2.0,
    /** Max time waiting to settle before clonic forces itself anyway (e.g. wedged on stairs). */
    maxWait: 1.4,
    /** Contraction frequency (Hz) decaying from strong convulsions to slow, eerie final cramps. */
    freqStart: 4.5,
    freqEnd: 1.1,
    /** High peak drive during each contraction wave so limbs snap stiff and contort, then slump in the valleys. */
    baseArmDrive: 1.0,
    baseLegDrive: 0.78,
    baseHeadDrive: 0.96,
    baseSpineDrive: 0.84,
    /** Stiffness gain during clonic waves (soft enough not to fight clonic torque pulses). */
    gainArm: 3.6,
    gainOther: 2.8,
    /** Pose oscillation amplitude on clonic spikes (radians). */
    elbowJerk: 0.85,
    kneeJerk: 0.58,
    shoulderJerk: 0.55,
    hipJerk: 0.36,
    headJerk: 0.44,
    spineJerk: 0.28,
    wristJerk: 0.75,
    ankleJerk: 0.62,
    /** Distal joint torque pulses (multiple of `JointMuscle.load`), equal-and-opposite per joint. */
    torqueForearm: 1.65,
    torqueUpperArm: 0.95,
    torqueShin: 1.35,
    torqueThigh: 0.55,
    torqueHead: 1.15,
    torqueSpine: 0.42,
    /** Hip rise (m) above resting floor height at which grounded leg/spine torque clamps down (prevents hopping). */
    hipLiftSoft: 0.025,
    hipLiftHard: 0.065,
    /** Minimum burst intensity to fire an optional foley/scrape callback (max `maxFoley` per body). */
    foleyThreshold: 0.5,
    foleyCooldown: 0.38,
    maxFoley: 3,
  },

  /** Anatomical posture definitions (left-side vectors, mirrored by `side` for right). */
  poses: {
    fencing: {
      // Extended side: ram-rod straight vertical arm reaching straight UP into the air (+0.71 m when supine).
      // Negative Z (-0.24) cancels the bind-pose 20 deg outward angle so the arm points straight skyward instead of flopping out.
      extShoulder: [-1.58, 0.00, -0.24] as readonly [number, number, number],
      extElbow: 0.02,
      extWrist: [0.35, 0, 0.24] as readonly [number, number, number],
      extHip: [0.14, 0, 0.04] as readonly [number, number, number],
      extKnee: 0.02,
      // Flexed side: elbow ALSO raised HIGH off the chest (+0.45 m), forearm locked sharply across face/chin (+0.48 m), claw wrist.
      flexShoulder: [-1.48, -0.52, -0.14] as readonly [number, number, number],
      flexElbow: 1.84,
      flexWrist: [-0.68, 0, -1.34] as readonly [number, number, number],
      // Opposite knee jackknifed rigidly up off the floor for unmistakable twisted asymmetry.
      flexHip: [-0.78, 0.10, 0.12] as readonly [number, number, number],
      flexKnee: 1.24,
      spine: [-0.30, 0.22, 0] as readonly [number, number, number],
      head: [-0.28, 0.78, -0.14] as readonly [number, number, number],
      ankle: 0.90,
    },
    decorticate: {
      // Classic praying-mantis / T-rex cortical lock: BOTH elbows thrust straight UP HIGH off chest (~+0.50 m),
      // BOTH forearms & clawed fists locked rigidly hovering above sternum/chin, legs pressed straight together.
      shoulder: [-1.48, -0.32, -0.28] as readonly [number, number, number],
      elbow: 1.95,
      wrist: [-0.82, 0, -1.42] as readonly [number, number, number],
      hip: [0.16, 0, -0.09] as readonly [number, number, number],
      knee: 0.02,
      spine: [-0.34, 0, 0] as readonly [number, number, number],
      head: [-0.54, 0.08, 0.10] as readonly [number, number, number],
      ankle: 1.02,
    },
    decerebrate: {
      // Extreme opisthotonos back arch: spine & head snapped backward inside cone limits, heels pressing down so lower back bows off concrete,
      // BOTH arms locked ram-rod straight hovering HIGH outward off the floor in a stiff V with wrists violently pronated/twisted out.
      shoulder: [-1.25, 0.65, 0.42] as readonly [number, number, number],
      elbow: 0.02,
      wrist: [0.76, 0.62, 1.38] as readonly [number, number, number],
      hip: [0.38, 0, -0.10] as readonly [number, number, number],
      knee: 0.02,
      spine: [-0.64, 0, 0] as readonly [number, number, number],
      head: [-0.80, 0, 0] as readonly [number, number, number],
      ankle: 1.08,
    },
    spine: {
      // Cervical / high-spine hit: upper arms yanked HIGH into rigid splayed claws in the air (+0.42 m), back arched hard,
      // head snapped straight back — while legs stay 100% dead limp (paralysed) collapsed flat on the floor.
      shoulder: [-1.55, 0.15, 0.42] as readonly [number, number, number],
      elbow: 1.32,
      wrist: [-0.68, 0, -1.28] as readonly [number, number, number],
      spine: [-0.60, 0.14, 0.06] as readonly [number, number, number],
      head: [-0.76, 0.22, 0] as readonly [number, number, number],
    },
    shock: {
      // Violent electrocution tetany: both arms shot straight UP toward sky with clenched claws (+0.48 m),
      // arched chest, head thrown way back, BOTH knees jackknifed rigidly UP off the floor (+0.47 m).
      shoulder: [-1.62, -0.42, 0.10] as readonly [number, number, number],
      elbow: 1.42,
      wrist: [-0.75, 0, -1.35] as readonly [number, number, number],
      hip: [-0.90, 0.10, 0.18] as readonly [number, number, number],
      knee: 1.36,
      spine: [-0.56, 0.16, -0.06] as readonly [number, number, number],
      head: [-0.80, 0, 0.14] as readonly [number, number, number],
      ankle: 0.92,
    },
  },
};

/** Compact co-op wire encoding for `KoPosture` (fits in a single integer slot of the `down` move). */
export function encodeKoPosture(p: KoPosture | undefined): number {
  if (!p) return 0;
  if (p.kind === 'fencing') return p.side >= 0 ? 1 : 2;
  if (p.kind === 'decorticate') return 3;
  if (p.kind === 'decerebrate') return 4;
  if (p.kind === 'spine') return 5;
  return 6; // shock
}

export function decodeKoPosture(code: number): KoPosture | undefined {
  switch (code) {
    case 1: return { kind: 'fencing', side: 1 };
    case 2: return { kind: 'fencing', side: -1 };
    case 3: return { kind: 'decorticate', side: 1 };
    case 4: return { kind: 'decerebrate', side: 1 };
    case 5: return { kind: 'spine', side: 1 };
    case 6: return { kind: 'shock', side: 1 };
    default: return undefined;
  }
}

/** True for humanoid-shaped rigs that have upper arms & thighs to posture (excludes drones & skitters). */
export function canSeizeRig(info: RigInfo): boolean {
  let hasArm = false;
  let hasSpine = false;
  for (let i = 0; i < info.count; i++) {
    const role = info.rig.bones[i]!.joint?.role;
    if (role === 'arm') hasArm = true;
    else if (role === 'spine') hasSpine = true;
    if (hasArm && hasSpine) return true;
  }
  return false;
}

/**
 * Picks which side the fencing response extends (+1 left, -1 right): the side the head is snapped toward
 * along `hitDir`, falling back to `tieRoll` on dead-center front/back strikes.
 */
export function fencingSideFromHit(yaw: number, hitDir: THREE.Vector3 | null | undefined, tieRoll: number): 1 | -1 {
  if (hitDir) {
    // Character faces (+sin(yaw), 0, +cos(yaw)); local +X (left) is (+cos(yaw), 0, -sin(yaw)).
    const lat = hitDir.x * Math.cos(yaw) - hitDir.z * Math.sin(yaw);
    if (Math.abs(lat) > 0.18) return lat > 0 ? 1 : -1;
  }
  return tieRoll < 0.5 ? 1 : -1;
}

/** Deterministic living KO posture roll given `roll` in [0, 1). Returns null for plain limp drop. */
export function rollKoPosture(roll: number, side: 1 | -1, severity: 'normal' | 'heavy' = 'normal'): KoPosture | null {
  if (!DevFlags.seize) return null;
  const o = SeizeTuning.koOdds[severity];
  if (roll < o.fencing) return { kind: 'fencing', side };
  if (roll < o.fencing + o.decorticate) return { kind: 'decorticate', side };
  if (roll < o.fencing + o.decorticate + o.decerebrate) return { kind: 'decerebrate', side };
  return null;
}

/** Rolls fatal headshot post-mortem seize options. Returns null for pure instant limp. */
export function rollHeadshotSeize(
  outcome: HeadOutcome,
  isMelee: boolean,
  rng: () => number,
  side: 1 | -1 = rng() < 0.5 ? 1 : -1,
): SeizeOptions | null {
  if (!DevFlags.seize) return null;
  if (outcome === 'burst' || outcome === 'off') return null;
  const r = rng();
  const o = isMelee
    ? SeizeTuning.headshotOdds.melee
    : outcome === 'partial'
      ? SeizeTuning.headshotOdds.partial
      : SeizeTuning.headshotOdds.hole;
  const kind: SeizeKind = outcome === 'partial' ? 'partial' : 'headshot';
  if (r < o.tonicAndClonic) return { kind, side, skipTonic: false, intensity: outcome === 'partial' ? 1 : lerp(0.85, 1, rng()) };
  if (r < o.tonicAndClonic + o.clonicOnly) return { kind, side, skipTonic: true, intensity: outcome === 'partial' ? 0.95 : lerp(0.78, 1, rng()) };
  return null;
}

/** Rolls fatal spinal-column hit seize (upper body arches/locks, legs go instantly limp). */
export function rollSpineSeize(rng: () => number): SeizeOptions | null {
  if (!DevFlags.seize) return null;
  if (rng() >= SeizeTuning.headshotOdds.spine) return null;
  return { kind: 'spine', side: rng() < 0.5 ? 1 : -1, skipTonic: false, intensity: lerp(0.88, 1, rng()) };
}

/** Rolls fatal electric/shock hit seize (high-frequency tetanic contraction). */
export function rollShockSeize(rng: () => number): SeizeOptions | null {
  if (!DevFlags.seize) return null;
  if (rng() >= SeizeTuning.headshotOdds.shock) return null;
  return { kind: 'shock', side: rng() < 0.5 ? 1 : -1, skipTonic: false, intensity: lerp(0.92, 1, rng()) };
}

type TonicPoseId = 'fencing' | 'decorticate' | 'decerebrate' | 'spine' | 'shock';

const _axis = new THREE.Vector3();
const _v = new THREE.Vector3();
const _qFrom = new THREE.Quaternion();
const _qTarget = new THREE.Quaternion();
const _front = new THREE.Vector3();
const _qPr = new THREE.Quaternion();
const _qCr = new THREE.Quaternion();
const _id = new THREE.Quaternion();

function setRotVec(x: number, y: number, z: number, out: THREE.Quaternion, maxAngle = Infinity): THREE.Quaternion {
  const rawAngle = Math.hypot(x, y, z);
  if (rawAngle < 1e-6) return out.identity();
  const angle = rawAngle > maxAngle ? maxAngle : rawAngle;
  return out.setFromAxisAngle(_v.set(x / rawAngle, y / rawAngle, z / rawAngle), angle);
}

/** Inverse inertia of a body about a world axis, from its principal moments (zero allocation, no circular import). */
function partInvInertia(part: RagPart, axis: THREE.Vector3): number {
  _qPr.copy(part.q).multiply(part.frame).conjugate();
  _v.copy(axis).applyQuaternion(_qPr);
  return _v.x * _v.x * part.invI.x + _v.y * _v.y * part.invI.y + _v.z * _v.z * part.invI.z;
}

/** 0 when supine/upright, ramping smoothly to 1 when the torso faces downward into the floor. */
function proneFactor(rag: Rag): number {
  const bones = rag.source.rig.bones;
  let torso: RagPart | undefined = rag.parts[0];
  for (let i = 0; i < rag.parts.length; i++) {
    const part = rag.parts[i]!;
    if (bones[part.bone]?.name === 'chest') {
      torso = part;
      break;
    }
  }
  if (!torso) return 0;
  _front.set(0, 0, 1).applyQuaternion(torso.q);
  return smoothstep(0.15, 0.55, -_front.y);
}

/**
 * Active posture & seize controller for one ragdoll (living KO or dead corpse).
 * Allocates fixed small typed arrays per active seize; zero allocations inside `sample` / `step`.
 */
export class SeizeState {
  readonly kind: SeizeKind;
  readonly poseId: TonicPoseId;
  readonly side: 1 | -1;
  readonly living: boolean;
  readonly intensity: number;
  readonly skipTonic: boolean;
  readonly legsParalysed: boolean;

  phase: SeizePhase;
  age = 0;
  phaseTime = 0;

  private readonly tonicLen: number;
  private readonly clonicLen: number;
  private fadeLen: number;
  private readonly snapLen: number;
  private readonly seed: number;
  private readonly from = new Float32Array(MAX_BONES * 4);
  private readonly fadeDrive = new Float32Array(MAX_BONES);
  private readonly fadeGain = new Float32Array(MAX_BONES);
  private readonly fadeGrav = new Float32Array(MAX_BONES);
  private captured = false;
  private fadeCaptured = false;
  /** Rate-limited prone blend (0..1, -1 until first sample) so rolling over eases arms smoothly instead of snapping. */
  private proneBlend = -1;

  /** Grounded floor detection for dead clonic-only twitches and hip-lift clamping. */
  private grounded = false;
  private floorHipsY = Infinity;
  private clonicPhase = 0;
  /** Current normalized clonic spike 0..1 computed in `sample`, consumed by `step` and foley trigger. */
  private clonicWave = 0;
  /** Signed direction mask per burst so limbs twitch in varied directions instead of monotonic drift. */
  private burstFlip = 1;
  private prevWaveLow = true;
  private foleyLeft: number;
  private foleyCd = 0;
  /** One-shot flag consumed by `Gore` to emit a subtle grounded boot/gear scrape sound. */
  foleyPending = false;
  voiceCued = false;
  /** Fade start multiplier when cancelled mid-seize. */
  private cancelStart = 1;
  private cancelled = false;
  /** Per-part phase offset seeded once for organic asymmetry between left/right/upper/lower limbs. */
  private readonly jitterSeed: number;

  constructor(
    options: SeizeOptions,
    living: boolean,
    rng: () => number,
  ) {
    const t = SeizeTuning;
    const d = t.durations;
    this.kind = options.kind;
    this.living = living;
    this.side = options.side ?? (rng() < 0.5 ? 1 : -1);
    this.intensity = clamp(options.intensity ?? 1, 0.15, 1.3);
    this.skipTonic = !living && options.skipTonic === true;
    this.legsParalysed = options.kind === 'spine';
    this.seed = rng() * 100;
    this.jitterSeed = rng() * Math.PI * 2;
    this.foleyLeft = living ? 0 : t.clonic.maxFoley;

    if (options.kind === 'headshot' || options.kind === 'partial') {
      if (options.pose) {
        this.poseId = options.pose;
      } else {
        const p = rng();
        // Partial headshots lean slightly more toward decerebrate arch & decorticate curl.
        if (options.kind === 'partial') {
          this.poseId = p < 0.36 ? 'fencing' : p < 0.68 ? 'decorticate' : 'decerebrate';
        } else {
          this.poseId = p < 0.44 ? 'fencing' : p < 0.76 ? 'decorticate' : 'decerebrate';
        }
      }
    } else {
      this.poseId = options.kind;
    }

    if (living) {
      const range =
        options.kind === 'fencing' ? d.livingFencing
        : options.kind === 'decorticate' ? d.livingDecorticate
        : options.kind === 'decerebrate' ? d.livingDecerebrate
        : options.kind === 'spine' ? d.livingSpine
        : d.livingShock;
      this.tonicLen = options.tonic ?? lerp(range[0], range[1], rng());
      // Brief tapering tremor on living harsh hits before full fade.
      this.clonicLen = options.clonic ?? (options.kind === 'shock' ? 0.25 : 0);
      this.fadeLen = options.fade ?? d.livingFade;
    } else {
      if (this.skipTonic) {
        this.tonicLen = 0;
      } else {
        const range =
          options.kind === 'partial' ? d.partialTonic
          : options.kind === 'spine' ? d.spineTonic
          : options.kind === 'shock' ? d.shockTonic
          : d.holeTonic;
        this.tonicLen = options.tonic ?? lerp(range[0], range[1], rng());
      }
      const cRange =
        options.kind === 'partial' ? d.partialClonic
        : options.kind === 'spine' ? d.spineClonic
        : options.kind === 'shock' ? d.shockClonic
        : d.holeClonic;
      this.clonicLen = options.clonic ?? lerp(cRange[0], cRange[1], rng());
      this.fadeLen = options.fade ?? d.deadFade;
    }

    this.snapLen = options.kind === 'shock' ? t.shockSnapSeconds : t.snapSeconds;
    this.phase = this.skipTonic ? 'clonic' : 'tonic';
  }

  get active(): boolean {
    return this.phase !== 'done';
  }

  /** True while actively forcing posture/jerks (blocks sleep and defers burning boxer curl). */
  get driving(): boolean {
    if (this.phase === 'done') return false;
    if (this.phase === 'clonic' && this.skipTonic && !this.grounded) return false;
    return true;
  }

  /** Remaining blend share of this seize in 0..1 (used by `Reflex` during fade back into normal lying). */
  get weight(): number {
    if (this.phase === 'done') return 0;
    if (this.phase === 'tonic') return 1;
    if (this.phase === 'clonic') return this.grounded || !this.skipTonic ? clamp(1 - this.phaseTime / Math.max(this.clonicLen, 0.01)) : 0;
    return this.cancelStart * (1 - smoothstep(0, Math.max(this.fadeLen, 0.01), this.phaseTime));
  }

  /** Smoothly releases the seize into limp (e.g. evicted by active seize cap or interrupted on a living body). */
  cancel(fadeSeconds = 0.22): void {
    if (this.phase === 'done' || this.cancelled) return;
    this.cancelled = true;
    this.cancelStart = Math.max(0.05, this.weight);
    this.phase = 'fade';
    this.phaseTime = 0;
    this.fadeLen = Math.max(0.05, fadeSeconds);
    this.fadeCaptured = false;
    this.clonicWave = 0;
  }

  /** Instant hard stop (e.g. `goLimp()` on skull burst or double-tap headshot). Resets drives, gravity & merged bones. */
  abort(rag: Rag): void {
    this.phase = 'done';
    this.clonicWave = 0;
    this.foleyPending = false;
    this.releaseJoints(rag);
    this.resetMergedBones(rag);
  }

  /** Re-capture baseline joint angles if the chain was rebuilt (e.g. a limb was severed mid-seize). */
  rebind(): void {
    this.captured = false;
    this.fadeCaptured = false;
  }

  private captureFrom(rag: Rag): void {
    for (const c of rag.parts) {
      if (!c.parent) continue;
      _qPr.copy(c.parent.q).conjugate().multiply(c.q);
      _qPr.toArray(this.from, c.bone * 4);
    }
    this.captured = true;
  }

  private releaseJoints(rag: Rag): void {
    if (this.living) return; // `Reflex.setStrengths` owns living drives/gravity once fade finishes.
    const g = rag.gravity;
    for (const c of rag.parts) {
      const m = c.muscle;
      if (m) {
        m.drive = 0;
        m.gain = 1;
      }
      c.body.setGravityScale(g, false);
    }
  }

  /** Resets merged hand/foot bones back to identity so finished/aborted seizes don't leave permanent claw/toe lock. */
  private resetMergedBones(rag: Rag): void {
    const bones = rag.source.rig.bones;
    const src = rag.source.bones;
    for (let i = 0; i < bones.length; i++) {
      const name = bones[i]!.name;
      if (name.startsWith('hand') || name.startsWith('foot')) {
        src[i]?.quaternion.identity();
      }
    }
  }

  private updateProne(rag: Rag, dt: number): number {
    const target = proneFactor(rag);
    if (this.proneBlend < 0) {
      this.proneBlend = target;
    } else {
      const maxDelta = 4 * dt;
      this.proneBlend += clamp(target - this.proneBlend, -maxDelta, maxDelta);
    }
    return this.proneBlend;
  }

  /** Once per frame (after `Rag.measure`), advances phase timers and writes joint targets & merged extremity poses. */
  sample(rag: Rag, dt: number): void {
    if (this.phase === 'done' || dt <= 0) return;
    const t = SeizeTuning;
    this.age += dt;
    if (this.foleyCd > 0) this.foleyCd = Math.max(0, this.foleyCd - dt);

    const hips = rag.parts[0];
    if (hips && !this.living) {
      hips.body.translation(_v);
      const speed = rag.speed;
      const airborne = speed > t.clonic.landSpeed * rag.throwScale * 1.5 && Math.abs(hips.v.y) > 1.5 * rag.throwScale;
      if (airborne) {
        this.grounded = false;
        this.floorHipsY = Infinity;
      } else {
        const landedNow =
          (rag.age >= t.clonic.landAfter && speed < t.clonic.landSpeed * rag.throwScale)
          || this.age >= t.clonic.maxWait;
        if (landedNow) {
          this.grounded = true;
          if (!Number.isFinite(this.floorHipsY) || _v.y < this.floorHipsY) {
            this.floorHipsY = _v.y;
          } else if (speed < 0.25 * rag.throwScale && _v.y > this.floorHipsY + t.clonic.hipLiftHard * 1.5) {
            // Body settled on higher terrain (e.g. stairs/crate): adapt floor baseline slowly upward.
            this.floorHipsY = lerp(this.floorHipsY, _v.y, 1 - Math.exp(-1.2 * dt));
          }
        }
      }
    }

    if (!this.captured && (this.phase !== 'clonic' || this.grounded || !this.skipTonic)) {
      this.captureFrom(rag);
    }

    // Advance phase machine.
    if (this.phase === 'tonic') {
      this.phaseTime += dt;
      if (this.phaseTime >= this.tonicLen) {
        this.phaseTime = 0;
        this.phase = this.clonicLen > 0 ? 'clonic' : 'fade';
        if (this.phase === 'fade') this.fadeCaptured = false;
      }
    } else if (this.phase === 'clonic') {
      if (this.skipTonic && !this.grounded) {
        // Waiting to hit the floor as a limp sack before twitching starts.
        this.clonicWave = 0;
        return;
      }
      this.phaseTime += dt;
      if (this.phaseTime >= this.clonicLen) {
        this.phaseTime = 0;
        this.clonicWave = 0;
        this.phase = 'fade';
        this.fadeCaptured = false;
      }
    } else if (this.phase === 'fade') {
      this.phaseTime += dt;
      if (this.phaseTime >= this.fadeLen) {
        this.phase = 'done';
        this.clonicWave = 0;
        this.releaseJoints(rag);
        this.resetMergedBones(rag);
        return;
      }
    }

    if (this.phase === 'tonic') {
      this.applyTonic(rag, dt);
    } else if (this.phase === 'clonic') {
      this.applyClonic(rag, dt);
    } else {
      this.applyFade(rag);
    }

    // Keep sleeping dead chains awake while actively seizing.
    if (!this.living && this.driving) {
      for (const c of rag.parts) if (c.body.isSleeping()) c.body.wakeUp();
    }
  }

  private applyTonic(rag: Rag, dt: number): void {
    const t = SeizeTuning;
    const td = t.tonicDrive;
    const tr = t.tremor;
    const isShock = this.poseId === 'shock';
    const rate = (isShock ? tr.shockRateHz : tr.rateHz) * Math.PI * 2;
    const trScale = this.intensity * (isShock ? tr.shockMult : 1);
    const snap = smoothstep(0, this.snapLen, this.phaseTime);
    const bones = rag.source.rig.bones;
    const g = rag.gravity;
    const prone = this.updateProne(rag, dt);

    for (const c of rag.parts) {
      const m = c.muscle;
      if (!c.parent || !m || m.broken || m.role === null) continue;
      if (this.legsParalysed && m.role === 'leg') {
        m.drive = 0;
        m.gain = 1;
        c.body.setGravityScale(g, false);
        continue;
      }
      const name = bones[c.bone]!.name;
      const side: 1 | -1 = name.endsWith('R') ? -1 : 1;
      const ph = this.age * rate + this.seed + c.bone * 1.73;
      // Dual-frequency oscillation reads as biological clonus/tremor instead of mechanical sine buzz.
      const osc = Math.sin(ph) * 0.68 + Math.sin(ph * 1.63 + this.jitterSeed) * 0.32;
      const hasTarget = this.writePoseTarget(name, side, m, _qTarget, osc * trScale, prone, 0);
      if (!hasTarget) continue;

      _qFrom.fromArray(this.from, c.bone * 4);
      m.pose.slerpQuaternions(_qFrom, _qTarget, snap);

      const woundScale = this.living ? m.strength : 1;
      const baseDrive =
        m.role === 'arm' ? td.arm
        : m.role === 'head' ? td.head
        : m.role === 'spine' ? td.spine
        : td.leg;
      const wantDrive = clamp(baseDrive * this.intensity * lerp(0.45, 1, snap) * woundScale);
      m.drive = wantDrive;
      m.gain =
        m.role === 'arm' ? td.gainArm
        : m.role === 'leg' ? td.gainLeg
        : td.gainTrunk;

      const isFlexLeg =
        m.role === 'leg' && (this.poseId === 'shock' || (this.poseId === 'fencing' && side !== this.side));
      const carry =
        m.role === 'arm' ? td.armCarry
        : m.role === 'head' ? td.headCarry
        : isFlexLeg ? td.flexLegCarry
        : td.legCarry;
      if (m.role === 'arm' || m.role === 'head' || m.role === 'leg') {
        c.body.setGravityScale(g * (1 - carry * wantDrive), false);
      }
    }

    this.applyMergedBones(rag, dt, 1, trScale, rate, false);
  }

  private applyClonic(rag: Rag, dt: number): void {
    const t = SeizeTuning;
    const cl = t.clonic;
    const u = clamp(this.phaseTime / Math.max(this.clonicLen, 0.01));
    const life = 1 - u;
    const isShock = this.poseId === 'shock';
    const freq = isShock
      ? lerp(t.tremor.shockRateHz * 0.65, 3.8, u)
      : lerp(cl.freqStart, cl.freqEnd, u * u * 0.75 + u * 0.25);

    this.clonicPhase += dt * freq * Math.PI * 2;
    // Bold cramp-hold wave with clear slack valleys: limbs lock stiff into contortion, drop briefly, then seize again.
    const raw = Math.sin(this.clonicPhase);
    const gate = clamp((raw + 0.2 - u * 0.5) / Math.max(0.28, 1.2 - u * 0.5));
    const spike = Math.pow(gate, 1.35);
    if (spike < 0.05) {
      if (!this.prevWaveLow) {
        this.prevWaveLow = true;
        this.burstFlip = -this.burstFlip;
      }
    } else if (this.prevWaveLow) {
      this.prevWaveLow = false;
      if (!this.living && this.grounded && this.foleyLeft > 0 && this.foleyCd <= 0 && life * this.intensity >= cl.foleyThreshold) {
        this.foleyPending = true;
        this.foleyLeft--;
        this.foleyCd = cl.foleyCooldown;
      }
    }

    // Keep late isolated cramps strong enough to clearly lift a forearm/head/knee before final death slump.
    const env = lerp(0.42, 1, Math.pow(life, 0.55)) * this.intensity;
    this.clonicWave = spike * env;

    const bones = rag.source.rig.bones;
    const g = rag.gravity;
    const prone = this.updateProne(rag, dt);
    const armHoldCarry = lerp(0.55, 0.94, spike) * lerp(0.45, 1, life);

    for (const c of rag.parts) {
      const m = c.muscle;
      if (!c.parent || !m || m.broken || m.role === null) continue;
      if (this.legsParalysed && m.role === 'leg') {
        m.drive = 0;
        m.gain = 1;
        c.body.setGravityScale(g, false);
        continue;
      }
      const name = bones[c.bone]!.name;
      const side: 1 | -1 = name.endsWith('R') ? -1 : 1;
      const asym = Math.sin(this.clonicPhase + c.bone * 0.55 + this.jitterSeed);
      const localSpike = clamp(spike * (0.78 + 0.22 * asym)) * env;
      // Align pose jerk direction with `step()`'s per-bone torque sign so PD spring and torque bursts cooperate.
      const limbSign = ((c.bone & 1) === 0 ? 1 : -1) * this.burstFlip;
      const jerkAmt = localSpike * limbSign;

      if (this.skipTonic) {
        // Clonic-only (dropped limp first): contract hard out of the landed pose toward the contorted seize pose.
        _qFrom.fromArray(this.from, c.bone * 4);
        this.writePoseTarget(name, side, m, _qTarget, 0, prone, jerkAmt);
        m.pose.slerpQuaternions(_qFrom, _qTarget, clamp(localSpike * 0.9));
      } else {
        this.writePoseTarget(name, side, m, _qTarget, 0, prone, jerkAmt);
        m.pose.copy(_qTarget);
      }

      const base =
        m.role === 'arm' ? cl.baseArmDrive
        : m.role === 'head' ? cl.baseHeadDrive
        : m.role === 'spine' ? cl.baseSpineDrive
        : cl.baseLegDrive;
      // High contrast between stiff cramp peak and loose valley so it reads as violent contractions, not gentle buzz.
      const valley = this.skipTonic ? 0 : 0.14 * life;
      const driveMul = clamp(valley + localSpike * (1.05 - valley), 0, 1);
      const wantDrive = clamp(base * driveMul * this.intensity * (this.living ? m.strength : 1), 0, 1);
      m.drive = wantDrive;
      // Keep clonic PD gain moderate and slightly softer right at peak torque bursts so PD doesn't fight `step()`.
      const peakGain = m.role === 'arm' ? cl.gainArm : cl.gainOther;
      m.gain = lerp(1.2, peakGain, localSpike * (1 - 0.35 * spike));

      const isFlexLeg =
        m.role === 'leg' && (this.poseId === 'shock' || (this.poseId === 'fencing' && side !== this.side));
      const carry =
        m.role === 'arm' || m.role === 'head' ? armHoldCarry
        : isFlexLeg ? 0.35 * localSpike
        : 0;
      if (m.role === 'arm' || m.role === 'head' || m.role === 'leg') {
        c.body.setGravityScale(g * (1 - carry * wantDrive), false);
      }
    }

    this.applyMergedBones(rag, dt, clamp(life * 0.45 + spike * 0.75), (0.35 + spike * 1.1) * env, freq * Math.PI * 2, true);
  }

  private applyFade(rag: Rag): void {
    const fadeU = 1 - smoothstep(0, Math.max(this.fadeLen, 0.01), this.phaseTime);
    const g = rag.gravity;
    const bones = rag.source.rig.bones;
    const src = rag.source.bones;

    if (!this.fadeCaptured) {
      for (const c of rag.parts) {
        const m = c.muscle;
        if (!c.parent || !m || m.role === null) continue;
        this.fadeDrive[c.bone] = m.drive;
        this.fadeGain[c.bone] = m.gain;
        this.fadeGrav[c.bone] = c.body.gravityScale();
      }
      for (let i = 0; i < bones.length; i++) {
        const name = bones[i]!.name;
        if (name.startsWith('hand') || name.startsWith('foot')) {
          const bone = src[i];
          if (bone) bone.quaternion.toArray(this.from, i * 4);
        }
      }
      this.fadeCaptured = true;
    }

    for (const c of rag.parts) {
      const m = c.muscle;
      if (!c.parent || !m || m.broken || m.role === null) continue;
      if (this.legsParalysed && m.role === 'leg') {
        m.drive = 0;
        m.gain = 1;
        c.body.setGravityScale(g, false);
        continue;
      }
      // Framerate-independent interpolation directly from fade-start snapshots (zero per-frame compounding or 0g->0.65g snap).
      m.drive = this.fadeDrive[c.bone]! * fadeU;
      m.gain = lerp(1, this.fadeGain[c.bone]!, fadeU);
      if (!this.living && (m.role === 'arm' || m.role === 'head' || m.role === 'leg')) {
        c.body.setGravityScale(lerp(g, this.fadeGrav[c.bone]!, fadeU), false);
      }
    }
    // Relax wrists/ankles smoothly and framerate-independently back to exact identity by fade end.
    for (let i = 0; i < bones.length; i++) {
      const name = bones[i]!.name;
      if (name.startsWith('hand') || name.startsWith('foot')) {
        const bone = src[i];
        if (bone) {
          _qFrom.fromArray(this.from, i * 4);
          bone.quaternion.slerpQuaternions(_id, _qFrom, fadeU);
        }
      }
    }
  }

  /**
   * Physics sub-step hook: injects crisp, equal-and-opposite clonic torque bursts biased to distal joints.
   * Guarded by hip-rise clamping, `m.firm` scaling, and inertia-based angular-velocity caps.
   */
  step(rag: Rag, dt: number): void {
    if (this.phase !== 'clonic' || this.clonicWave <= 0.01 || dt <= 0) return;
    if (!this.living && this.skipTonic && !this.grounded) return;

    const cl = SeizeTuning.clonic;
    let hipScale = 1;
    const hips = rag.parts[0];
    if (!this.living && this.grounded && hips && Number.isFinite(this.floorHipsY)) {
      hips.body.translation(_v);
      const rise = _v.y - this.floorHipsY;
      if (rise > cl.hipLiftSoft) {
        hipScale = 1 - smoothstep(cl.hipLiftSoft, cl.hipLiftHard, rise);
      }
    }

    const bones = rag.source.rig.bones;
    const wave = this.clonicWave * dt;
    const maxStepDw = Math.min(60 * dt, 2.2);
    const maxRelW = 10;

    for (let i = 0; i < rag.parts.length; i++) {
      const c = rag.parts[i]!;
      const p = c.parent;
      const m = c.muscle;
      if (!p || !m || m.broken || c.fixed || m.role === null) continue;
      if (this.legsParalysed && m.role === 'leg') continue;
      const free = 1 - m.firm;
      if (free <= 0.01) continue;

      const name = bones[c.bone]!.name;
      let mult = 0;
      let groundClamp = 1;
      if (name.startsWith('foreArm')) mult = cl.torqueForearm;
      else if (name.startsWith('upperArm')) mult = cl.torqueUpperArm;
      else if (name.startsWith('shin')) { mult = cl.torqueShin; groundClamp = lerp(0.35, 1, hipScale); }
      else if (name.startsWith('thigh')) { mult = cl.torqueThigh; groundClamp = hipScale; }
      else if (name === 'head') mult = cl.torqueHead;
      else if (name === 'chest' || name === 'spine') { mult = cl.torqueSpine; groundClamp = hipScale; }
      else continue;

      const limbSign = ((c.bone & 1) === 0 ? 1 : -1) * this.burstFlip;
      const osc = Math.sin(this.clonicPhase * 1.15 + c.bone * 2.1 + this.jitterSeed);
      let impulse = mult * groundClamp * free * wave * (0.55 + 0.45 * osc) * limbSign * m.load;
      if (Math.abs(impulse) < 1e-6) continue;

      if (c.hinge) {
        _axis.copy(m.hingeAxis).applyQuaternion(p.q);
      } else {
        const side = name.endsWith('R') ? -1 : 1;
        _axis.set(1, side * 0.25 * osc, side * 0.3).normalize().applyQuaternion(p.q);
      }

      // Cap torque pulse by effective joint inertia and relative angular speed so light limbs never buzz/explode.
      const invI = partInvInertia(c, _axis) + partInvInertia(p, _axis);
      if (invI > 1e-5) {
        const relW = (c.w.x - p.w.x) * _axis.x + (c.w.y - p.w.y) * _axis.y + (c.w.z - p.w.z) * _axis.z;
        const headroom = impulse > 0 ? Math.max(0, maxRelW - relW) : Math.max(0, maxRelW + relW);
        const capDw = Math.min(maxStepDw, headroom);
        const maxImpulse = capDw / invI;
        if (Math.abs(impulse) > maxImpulse) impulse = Math.sign(impulse) * maxImpulse;
      }
      if (Math.abs(impulse) < 1e-6) continue;

      c.tau.addScaledVector(_axis, impulse);
      p.tau.addScaledVector(_axis, -impulse);
    }
  }

  private writePoseTarget(
    name: string,
    side: 1 | -1,
    m: NonNullable<RagPart['muscle']>,
    out: THREE.Quaternion,
    tremor: number,
    prone = 0,
    clonicJerk = 0,
  ): boolean {
    const tr = SeizeTuning.tremor;
    const cl = SeizeTuning.clonic;
    const poses = SeizeTuning.poses;
    const useProne = prone > 0.01;
    // Joint cone ceilings (chest cone 0.7 -> 0.68, head cone 0.9 -> 0.85) so tremor/jerks stay inside rig limits.
    const spineMax = 0.68;
    const headMax = 0.85;
    const armOff = tremor * tr.armAmp + clonicJerk * cl.shoulderJerk * 0.45;
    const elbowOff = tremor * tr.elbowAmp + clonicJerk * cl.elbowJerk * 0.55;
    const legOff = tremor * tr.legAmp + clonicJerk * cl.hipJerk * 0.45;
    const kneeOff = tremor * tr.legAmp + clonicJerk * cl.kneeJerk * 0.55;
    const spineOff = tremor * tr.spineAmp + clonicJerk * cl.spineJerk * 0.4;
    const headOff = tremor * tr.headAmp + clonicJerk * cl.headJerk * 0.45;

    if (this.poseId === 'fencing') {
      const f = poses.fencing;
      const isExt = side === this.side;
      if (name.startsWith('upperArm')) {
        const s = isExt ? f.extShoulder : f.flexShoulder;
        const sx = useProne ? lerp(s[0], isExt ? 0.68 : 0.46, prone) : s[0];
        const sy = useProne ? lerp(s[1], isExt ? 0.25 : -0.22, prone) : s[1];
        const sz = useProne ? lerp(s[2], isExt ? 1.18 : 0.96, prone) : s[2];
        setRotVec(sx + armOff, side * sy, side * (sz + armOff * 0.6), out);
        return true;
      }
      if (name.startsWith('foreArm')) {
        const bend = (isExt ? f.extElbow : f.flexElbow) + elbowOff;
        out.setFromAxisAngle(m.hingeAxis, clamp(-bend, m.lo, m.hi));
        return true;
      }
      if (name.startsWith('thigh')) {
        const h = isExt ? f.extHip : f.flexHip;
        const hx = useProne && !isExt ? lerp(h[0], 0.3, prone) : h[0];
        setRotVec(hx + legOff, side * h[1], side * h[2], out);
        return true;
      }
      if (name.startsWith('shin')) {
        const bend = (isExt ? f.extKnee : f.flexKnee) + kneeOff;
        out.setFromAxisAngle(m.hingeAxis, clamp(bend, m.lo, m.hi));
        return true;
      }
      if (name === 'chest' || name === 'spine') {
        const sx = useProne ? lerp(f.spine[0], -0.64, prone) : f.spine[0];
        setRotVec(sx + spineOff, this.side * f.spine[1], this.side * f.spine[2], out, spineMax);
        return true;
      }
      if (name === 'head') {
        const hx = useProne ? lerp(f.head[0], -0.80, prone) : f.head[0];
        setRotVec(hx + headOff, this.side * f.head[1] + headOff * 0.7, this.side * f.head[2], out, headMax);
        return true;
      }
      return false;
    }

    if (this.poseId === 'spine') {
      const sp = poses.spine;
      if (name.startsWith('upperArm')) {
        const sx = useProne ? lerp(sp.shoulder[0], 0.56, prone) : sp.shoulder[0];
        const sy = useProne ? lerp(sp.shoulder[1], 0.22, prone) : sp.shoulder[1];
        const sz = useProne ? lerp(sp.shoulder[2], 1.12, prone) : sp.shoulder[2];
        setRotVec(sx + armOff, side * sy, side * (sz + armOff * 0.6), out);
        return true;
      }
      if (name.startsWith('foreArm')) {
        out.setFromAxisAngle(m.hingeAxis, clamp(-(sp.elbow + elbowOff), m.lo, m.hi));
        return true;
      }
      if (name === 'chest' || name === 'spine') {
        const sx = useProne ? lerp(sp.spine[0], -0.64, prone) : sp.spine[0];
        setRotVec(sx + spineOff, this.side * sp.spine[1], this.side * sp.spine[2], out, spineMax);
        return true;
      }
      if (name === 'head') {
        const hx = useProne ? lerp(sp.head[0], -0.80, prone) : sp.head[0];
        setRotVec(hx + headOff, this.side * sp.head[1] + headOff * 0.5, this.side * sp.head[2], out, headMax);
        return true;
      }
      return false;
    }

    const p = this.poseId === 'decorticate'
      ? poses.decorticate
      : this.poseId === 'decerebrate'
        ? poses.decerebrate
        : poses.shock;

    if (name.startsWith('upperArm')) {
      const isStraight = this.poseId === 'decerebrate';
      const sx = useProne ? lerp(p.shoulder[0], isStraight ? 0.68 : 0.48, prone) : p.shoulder[0];
      const sy = useProne ? lerp(p.shoulder[1], isStraight ? 0.35 : -0.22, prone) : p.shoulder[1];
      const sz = useProne ? lerp(p.shoulder[2], isStraight ? 1.18 : 0.98, prone) : p.shoulder[2];
      setRotVec(sx + armOff, side * sy, side * (sz + armOff * 0.5), out);
      return true;
    }
    if (name.startsWith('foreArm')) {
      out.setFromAxisAngle(m.hingeAxis, clamp(-(p.elbow + elbowOff), m.lo, m.hi));
      return true;
    }
    if (name.startsWith('thigh')) {
      const hx = useProne && p.hip[0] < 0 ? lerp(p.hip[0], 0.32, prone) : p.hip[0];
      setRotVec(hx + legOff, side * p.hip[1], side * p.hip[2], out);
      return true;
    }
    if (name.startsWith('shin')) {
      out.setFromAxisAngle(m.hingeAxis, clamp(p.knee + kneeOff, m.lo, m.hi));
      return true;
    }
    if (name === 'chest' || name === 'spine') {
      const sx = useProne ? lerp(p.spine[0], -0.64, prone) : p.spine[0];
      setRotVec(sx + spineOff, this.side * p.spine[1], this.side * p.spine[2] + spineOff * 0.4, out, spineMax);
      return true;
    }
    if (name === 'head') {
      const hx = useProne ? lerp(p.head[0], -0.80, prone) : p.head[0];
      setRotVec(hx + headOff, this.side * p.head[1] + headOff * 0.8, this.side * p.head[2], out, headMax);
      return true;
    }
    return false;
  }

  /** Direct local rotation on merged `handL/R` and `footL/R` bones (zero Rapier cost, huge close-up readability). */
  private applyMergedBones(rag: Rag, dt: number, poseShare: number, tremorScale: number, rateRad: number, isClonic: boolean): void {
    const bones = rag.source.rig.bones;
    const src = rag.source.bones;
    const tr = SeizeTuning.tremor;
    const cl = SeizeTuning.clonic;
    const poses = SeizeTuning.poses;
    const k = 1 - Math.exp(-18 * dt);
    const wristAmp = isClonic ? cl.wristJerk * 0.5 : tr.wristAmp;
    const ankleAmp = isClonic ? cl.ankleJerk * 0.5 : tr.ankleAmp;

    for (let i = 0; i < bones.length; i++) {
      const def = bones[i]!;
      const name = def.name;
      const isHand = name.startsWith('hand');
      const isFoot = !isHand && name.startsWith('foot');
      if (!isHand && !isFoot) continue;
      if (isFoot && this.legsParalysed) continue;
      const bone = src[i];
      if (!bone) continue;
      const side: 1 | -1 = name.endsWith('R') ? -1 : 1;
      const ph = this.age * rateRad * 1.12 + this.seed + i * 2.3;
      const osc = Math.sin(ph) * 0.65 + Math.cos(ph * 1.47 + this.jitterSeed) * 0.35;

      if (isHand) {
        let wx = 0, wy = 0, wz = 0;
        if (!this.skipTonic) {
          const w =
            this.poseId === 'fencing'
              ? (side === this.side ? poses.fencing.extWrist : poses.fencing.flexWrist)
              : this.poseId === 'decorticate' ? poses.decorticate.wrist
              : this.poseId === 'decerebrate' ? poses.decerebrate.wrist
              : this.poseId === 'spine' ? poses.spine.wrist
              : poses.shock.wrist;
          wx = w[0] * poseShare;
          wy = side * w[1] * poseShare;
          wz = side * w[2] * poseShare;
        }
        const j = osc * wristAmp * tremorScale;
        setRotVec(wx + j * 0.7, wy, wz - side * Math.abs(j), _qCr);
        bone.quaternion.slerp(_qCr, k);
      } else {
        let ax = 0;
        if (!this.skipTonic) {
          ax = (
            this.poseId === 'fencing' ? poses.fencing.ankle
            : this.poseId === 'decorticate' ? poses.decorticate.ankle
            : this.poseId === 'decerebrate' ? poses.decerebrate.ankle
            : poses.shock.ankle
          ) * poseShare;
        }
        const j = osc * ankleAmp * tremorScale;
        setRotVec(ax + j, 0, side * j * 0.35, _qCr);
        bone.quaternion.slerp(_qCr, k);
      }
    }
  }
}
