/**
 * What a ragdoll has that a bag of hinges does not: tension.
 *
 * Hard limits let a joint move at full speed and stop dead, so nothing that happens to a limb reaches the rest
 * of the body and it reads as weightless. This layer gives every joint a ligament, a resting posture, a reaction
 * to being hit, and for a body that is still dying, the muscles that hold it up.
 *
 * Every torque here is written into RagPart.tau, which Rag already sends to Rapier once per body, so a muscle adds
 * no calls across the WASM boundary. Only a ligament at work adds one, for the linear impulse in RagPart.push. Each
 * torque goes on the child with its reaction on the parent, so a body can reshape itself without spinning itself up.
 * That push is the exception: it has no reaction, so a ligament adds a little momentum of its own. Weightless, it was
 * about 5% more spin than hard limits at worst, and a drift of around 0.1 m/s.
 */
import * as THREE from 'three';
import { slideBody } from '../characters/bodyCollision';
import type { ContactProfile } from '../characters/animation/impact';
import type { FallPose } from '../characters/animation/fall';
import type { CharacterAnimation, CharacterInstance } from '../core/contracts';
import { DevFlags } from '../core/devflags';
import { Gore4 } from '../core/gore4';
import { Recovery } from '../core/recovery';
import { balanceTraits } from './balanceTraits';
import { Stance } from './stance';
import { FootLoad } from './supportLoad';
import { humanChain } from './selfContact';
import type { Legs } from './legs';
import { clamp, lerp, mulberry32, smoothstep } from '../core/math';
import type { JointRole } from '../characters/rig';
import { GRAVITY, OWN_BLAST } from '../physics/Physics';
import type { Rag, RagPart } from './rag';
import type { Reflex, ReflexLift } from './reflex';
import { BetweenTuning, Give, type Condition } from './between';
import { StandTuning, type Stand } from './stand';
import { HUMAN_HEIGHT } from './rigInfo';
import type { DynamicBalancer } from './balancer';
import { HandSupport } from './handSupport';
import { FallTuning, type Tumble } from './falls';
import type { ThroesKind } from './throes';
import { canSeizeRig, SeizeState, type KoPosture, type SeizeOptions } from './seize';
export type { KoPosture, SeizeKind, KoPostureKind, SeizeOptions } from './seize';

/**
 * What a body's wounds leave each limb to work with, 0..1, Euphoria's strength per limb. 1 is whole. A limb's joints are driven
 * at their strength times what they would be (`JointMuscle.strength`), so a weak one holds less, carries less of its own weight
 * and gives at the knee; at 0 it is dead weight on its ligaments. Set by the owner from its wounds (`GoreSystem.setStrength`).
 */
export interface LimbStrength {
  legL: number;
  legR: number;
  armL: number;
  armR: number;
  trunk: number;
  /** Under 1 only for a head that is not all there: concussed or ringing. */
  neck: number;
}

/** How a body goes down when it is not dropped outright. */
export interface CollapseOptions {
  /** The killing bullet arrived while the body was still reacting to the preceding one. */
  burst?: boolean;
  /** Seconds from the first weakness to a limp body. Default `MuscleTuning.collapseSeconds`, at most 5. */
  duration?: number;
  /** What the character was moving at. The legs stumble on with it. */
  velocity?: THREE.Vector3;
  /** Death twitching once it is down, 0..1. */
  twitch?: number;
  /** The shot that did it: where it goes in, and which way it was going. The body staggers on along it. */
  hit?: { bone: number; point: THREE.Vector3; dir: THREE.Vector3; force: number; across?: number };
  /** What its wounds left it. The weaker leg gives first. */
  strength?: LimbStrength;
}

/** Knocked off its feet and alive. Everything here is about how it lands and how long it stays there. */
export interface KnockdownOptions {
  /** Fastest `velocity` may throw the whole body (m/s). Left out, `RagTuning.maxBlastSpeed` (10). */
  maxThrow?: number;
  /** World-space impulses, as on a ragdoll. A blast needs none: `Physics.radialImpulse` finds the body by itself. */
  impulses?: { bone: number; point: THREE.Vector3; impulse: THREE.Vector3; torque?: number }[];
  /** What the character was already moving at. */
  velocity?: THREE.Vector3;
  /** Limbs thrown by the hit. Left out, it is worked out from `impulses`. */
  impact?: { dir: THREE.Vector3; strength: number };
  /** Metres per second put on the upper body, to tip it over its own feet. This is what makes a body fall and not fold. */
  topple?: THREE.Vector3;
  /** Seconds on the floor before it tries to get up. */
  lie?: number;
  /** Seconds the get-up takes. */
  rise?: number;
  /** 0 feels nothing and gets straight up, 1 is badly hurt. */
  hurt?: number;
  /** Pain sensitivity governs balance even when the current injury is minor. */
  painSensitivity?: number;
  /** Where a hand should go. */
  wound?: { bone: number; point: THREE.Vector3 };
  /**
   * Knocked cold by a head hit: a shotgun or a heavy round. The head whips back from `wound.point` along `impact.dir` and
   * hangs slack for a moment, the arms go slack with no brace and no guard, and it goes over like a sack, alive.
   */
  knockout?: boolean;
  /**
   * Optional neurological posture held through the fall and early floor lie (fencing response, decorticate,
   * decerebrate, spinal arch, or shock lock; see `seize.ts`). Ignored when `?seize=0`.
   */
  posture?: KoPosture;
  /**
   * Losing its balance, not knocked off its feet: the body goes onto its muscles on this frame and follows the stumble its
   * animator was just given, with a hold under the hips that fades over `seconds`. It goes over when its weight gets past its
   * feet, or at `seconds` at the latest, and from there this is the same knockdown, the same ragdoll. No `topple`, and
   * `impact` is not used: the animation is doing the flailing. Refused past `GoreTuning.maxStumbles`, on fewer than two
   * feet, and with `?stand=0`: the caller staggers it and knocks it down the old way.
   *
   * With a `budget`, 0..1 (`standBudget`), it may catch itself instead (`stand.ts`): nothing fades on the clock, the hold is
   * as strong as the balance it has left, and it is handed back standing, mid-stride, if it comes to rest on its feet within
   * `seconds`. Refused past `GoreTuning.maxStanding` and on uneven ground as well: the caller's animated stagger stands.
   *
   * With `led` as well (gore overhaul 2, stage 4a; needs a `budget`): its owner goes on running it (thinking, moving,
   * shooting) and says each frame where its animation stands (`GoreSystem.steer`). `seconds` is not read: it stays on its
   * muscles for as long as it is loosened, its strength comes back with time (`DownedBody.strength`), and it is handed back
   * once that is full and it is calm. `told`: a co-op guest's copy, which loses its feet on the host's word alone
   * (`GoreSystem.dropStanding`). `keep`: never handed back for being calm (stage 4b's always-physical bodies;
   * `GoreSystem.keepStanding`). On a body gore already has led: with a `budget` it is a further stagger (the budget is
   * lowered to it), without one it is a fall it will not catch, and with no `stumble` and no `cost` it is knocked off its feet.
   */
  stumble?: { seconds: number; budget?: number; led?: boolean; told?: boolean; keep?: boolean };
  /** For a further hit on a body catching its balance: the share of its health this one took, which its budget pays for. */
  cost?: number;
  /** What its wounds left it. On the first call it is there at once; on a further hit it eases in (`MuscleTuning.strengthRate`). */
  strength?: LimbStrength;
  /** On fire: once it is down it rolls, over and back, for this many seconds (`ReflexTuning.rollEvery`). */
  roll?: number;
  /**
   * With `stumble`: the hit's own reaction, given to the animation the body follows once gore has taken it
   * (`CollapseDrive.react`): the flinch of size `flinch`, and for `hold` seconds a hand to the wound, or for `guard` seconds
   * the arms up. Given to the animator before gore takes the body, the flinch's first step is read as body speed
   * (`measureAnimVelocity`) and throws a hard stagger off its feet; given after, it reaches the body through its joints.
   */
  react?: ContactProfile & { bone: number; dir: THREE.Vector3; point: THREE.Vector3; flinch: number; hold: number; guard: number; delay?: number; burst?: boolean };
}

/** What the owner of a knocked-down character reads each frame. */
export interface DownedBody {
  /** The hips, in the world. */
  readonly center: THREE.Vector3;
  /**
   * Still on its feet, losing its balance or catching it (`KnockdownOptions.stumble`). Its animator is running under it, and
   * must not be flinched at a hit: gore has the root, and a flinch reads the character's yaw from it. The round lands on the
   * body itself.
   */
  readonly standing: boolean;
  /**
   * On its feet with its owner still running it (`KnockdownOptions.stumble.led`): the owner thinks, moves and shoots, tells
   * gore where its animation stands (`GoreSystem.steer`), and does not place the root or run the animator. When this goes
   * false with the body still here, it has lost its feet and is an ordinary knockdown: the body is the truth from there.
   */
  readonly led: boolean;
  /** How strictly the body follows its animation, 0..1: 1 for a body gore does not loosen, 0 off its feet. */
  readonly strength: number;
  /** Metres between the hips and where the animation has them. */
  readonly gap: number;
  /** True once a knocked-down ragdoll has actually landed on the floor (false while falling or thrown mid-air). */
  readonly landed?: boolean;
  /** World floor Y directly beneath the knocked-down ragdoll (from Reflex ground probe). */
  readonly groundY?: number;
}

// Added the way core/gameplay.ts adds to the contracts, so the shared file stays out of this system's changes.
declare module '../core/contracts' {
  interface GameEvents {
    /** Once per active seizure, after the initial impact. */
    'gore:seize': { char: CharacterInstance; position: THREE.Vector3; state: SeizeState };
  }
  interface RagdollOptions {
    /** The hit that caused this, so limbs react too. Left out, it is worked out from `impulses`. */
    impact?: { dir: THREE.Vector3; strength: number };
    /**
     * Death twitching, 0..1. Defaults to 1 for a body with no head, 0 otherwise, except that a limp body with no head is
     * a lethal headshot and takes `GoreTuning.headshotTwitch`, which is 0.
     */
    twitch?: number;
    /** Neurological tonic-clonic seize/twitch curve for fatal non-decapitating/partial headshots, spine or shock kills. */
    seize?: SeizeOptions;
    /**
     * In between, a man killed on his feet or lying hurt: he goes over in a way of his own (`falls.ts`) and his body takes
     * `kind`'s last seconds (`throes.ts`), or none (null). Nothing with `limp` or a `throw`.
     */
    dying?: { kind: ThroesKind | null; bone: number; point: THREE.Vector3 | null; dir: THREE.Vector3 };
    /** False runs this one body on hard limits, for comparison. Defaults to `MuscleTuning.enabled`. */
    muscles?: boolean;
    /** Every muscle gone on this frame: no tone arrives and nothing eases the fall. A lethal headshot. */
    limp?: boolean;
  }
  interface GoreSystem {
    /** The actual posture on a living or dead body, until it is interrupted or the body is released. */
    seizure?(char: CharacterInstance): SeizeState | null;
    /** An execution has hold of a living body on the floor (or lets it go): no blast throws it and it does not get up. */
    holdDown?(char: CharacterInstance, on: boolean): void;
    /**
     * A death with time in it. Takes ownership, like ragdoll, but muscles hold the live animation and fade out:
     * upper body first, then the legs give way. Falls back to a plain ragdoll past `GoreTuning.maxCollapses`.
     */
    collapse(char: CharacterInstance, options?: CollapseOptions): void;
    /**
     * Ragdoll without dying. The character stays the caller's: gore has its bones until it has got its limbs under it,
     * then hands it back on the floor, already getting up, with `root` where it will stand. Read `downed` each frame
     * to see where it is, and when that comes back null the character is yours again. Further calls on a body that is
     * down are further hits. Any death call ends it, and the body goes on falling from where it was. False if the rig
     * cannot get up, or past `GoreTuning.maxKnockdowns`: stagger it instead.
     */
    knockdown(char: CharacterInstance, options?: KnockdownOptions): boolean;
    /** The knocked-down body, or null if gore does not have it. */
    downed(char: CharacterInstance): DownedBody | null;
    /**
     * How gore last gave this character back: in a get-up `clip`, in its `crawl`, or on its feet, having caught its balance
     * (`stand`), which needs no getting up. Null if it never has.
     */
    handedBack(char: CharacterInstance): 'clip' | 'stand' | 'crawl' | null;
    /**
     * What this character's wounds leave each limb, for a body gore has alive (`knockdown`). Call it whenever that changes;
     * it eases in. Nothing for a body gore does not have: pass it with `knockdown` too.
     */
    setStrength(char: CharacterInstance, strength: LimbStrength): void;
    /**
     * Pulls a body gore has down by its chest: `pull` gets the chest's position and velocity and changes the velocity, which
     * the joints pass on to the rest. The prisoner drone's line (enemies/outpost/airlift.ts). Returns the chest's position, or
     * null if gore does not have the body down.
     */
    tug?(char: CharacterInstance, pull: (position: THREE.Vector3, velocity: THREE.Vector3) => void): THREE.Vector3 | null;
    /** Add residual catch travel to the owner's ground step, before wall and ledge checks. */
    stanceTravel?(char: CharacterInstance, dt: number, pushedX: number, pushedZ: number, step: THREE.Vector3): void;
    /**
     * A led body's owner, each frame (`DownedBody.led`): the animation the body follows stands at `at`, facing `yaw`, and
     * `reeling` says the stagger that loosened it is still playing. Nothing for a body gore does not have led.
     */
    steer?(char: CharacterInstance, at: THREE.Vector3, yaw: number, reeling: boolean): void;
    /**
     * Hands a led body back to plain animation now, whatever its strength, with the root where its animation stands: its
     * owner is about to do something a body on its muscles cannot follow (a leap, a freeze, a climb). False if gore does
     * not have it led.
     */
    giveBack?(char: CharacterInstance): boolean;
    /** Takes a led body off its feet now, where it is: a co-op guest's copy, on the host's word that its own has fallen. */
    dropStanding?(char: CharacterInstance): boolean;
    /** Whether a led body stays on its muscles once it is calm (stage 4b's always-physical bodies), or is handed back. */
    keepStanding?(char: CharacterInstance, keep: boolean): void;
    /**
     * A led body's owner, each frame (stage 4b): the strength it rests at, 0..1 (on fire, dazed: its strength comes back
     * to this and sinks to it), and how much it shakes, 0..1. Nothing for a body gore does not have led. With a
     * `condition` the body gets over hits the in-between way (`between.ts`), without one as it does today.
     */
    loosen?(char: CharacterInstance, rest: number, shake: number, condition?: Condition | null): void;
    /**
     * In between, of a body on its way to the floor: the shape its owner says it is in, which has it turn over, give out and
     * rest as a man that hurt does, and how badly hurt it counts as and how many seconds the end of its get-up takes.
     */
    /** In between: when this body loses its feet it goes over in a way of its own (`falls.ts`). Told once it is down or
     * on its muscles; `agony` is how a man his wounds keep on the floor lies there (`throes.ts`). */
    goOver?(char: CharacterInstance, agony: ThroesKind | null): void;
    feel?(char: CharacterInstance, condition: Condition, hurt: number, rise: number): void;
    /**
     * For an owner's own calls on the animator of a led body that read the root (`stumble`, `flinch`): the ragdoll has the
     * root at the hips and unturned, so it is put where the animation stands until `unpresent`. False, and nothing done,
     * for a body gore does not have led.
     */
    present?(char: CharacterInstance): boolean;
    unpresent?(char: CharacterInstance): void;
  }
}

const flag = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('muscles');
const weightFlag = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('weight');
/**
 * `?weight=0` puts back the bodies from before the weight pass, for comparison in motion: feet that stand on their soles, a
 * collapse that holds up a third of its own weight, a lethal headshot that twitches, a head round that a stumbling body
 * staggers on from, and a death that keeps only the stride, not the stagger. Read once, at load. Left on either way: the
 * stagger and topple of a collapse coming in over 0.2 s, and the true seed speed of far bodies.
 */
export const WEIGHT_PASS = weightFlag !== '0';

const massFlag = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('mass');
/**
 * `?mass=0` puts back hits from before they knew the mass of what they hit, for comparison in motion: a round's jolt and a
 * blast's spin the same on a Juggernaut as on a Trooper, a round putting up to 9 m/s on a limb, the living flinch and its
 * springs that rang, and a ragdoll budget that froze the oldest body however fresh or fast. Read once, at load. The
 * animator reads the same flag for its springs (`HumanoidAnimator`), since characters do not import gore.
 */
export const MASS_PASS = massFlag !== '0';

const knockFlag = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('knock');
/**
 * `?knock=0` puts back knockdowns from before they could be run over, for comparison in motion: running into a body only
 * staggers it, a head hit floors it only from a shotgun or a heavy round and goes over like any other knockdown, a hand that
 * braces a fall holds stiff, the arms carry their own weight in a fall, and a thrown body's hands leave its face after 0.2 s
 * whatever it is doing. Read once, at load, by gore and by the damage model and its rules.
 */
export const KNOCK_PASS = knockFlag !== '0';

const standFlag = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('stand');
/**
 * `?stand=0` puts back a fall from before a body lost its balance on its muscles, for comparison in motion: a stagger the
 * animation plays on its springs, then 0.16 to 0.42 s later a knockdown that tips it over with its legs and spine locked.
 * Read once, at load, by gore and by the damage model.
 */
export const STAND_PASS = standFlag !== '0';

const strengthFlag = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('strength');
/**
 * `?strength=0` puts back bodies from before their wounds set their strength (stage 8), for comparison in motion: every limb
 * whole whatever its wounds, no knee held giving under a body on its muscles, no stagger turned toward a weak leg, one hand to a
 * wound and the other on the belly, a lying body writhing both legs, and a man on fire lying still. Read once, at load, by
 * gore and by the damage model.
 */
export const STRENGTH_PASS = strengthFlag !== '0';

export const MuscleTuning = {
  /** ?muscles=0 turns the whole layer off, for comparison: hard limits, instant ragdolls, no reactions. */
  get enabled(): boolean {
    return flag !== '0' && DevFlags.muscles;
  },

  /** Radians inside a limit where the ligament starts to take up. Never more than `limitZoneShare` of the range. */
  limitZone: 0.45,
  /** Shoulders take up from about shoulder height, or arms fly overhead and stay there. */
  shoulderZone: 1.05,
  limitZoneShare: 0.55,
  /** Damping and spring at the limit, as rates. Damping leads so that energy is lost, not stored and given back. */
  limitDamping: 40,
  limitSpring: 60,
  /** How far past the limit, in zone widths, resistance keeps growing. */
  limitOverdrive: 3,
  /** Fastest a ligament may push a joint back out, in rad/s. */
  limitPushSpeed: 3,
  /** Ligaments spring back only after this long. A running stride starts deep in them and must not be yanked. */
  limitRise: 0.25,
  /** Seconds quiet between which ligaments let go, so a limb wedged by the floor stays wedged. */
  limitLetGoStart: 0.25,
  limitLetGoEnd: 0.5,
  /**
   * Body speed in m/s between which ligaments start to spring back. Below it they can only take energy out, so a
   * body must come to rest: pushed against the floor by a spring, a light leg bounces for as long as it is allowed.
   */
  limitElasticLow: 0.35,
  limitElasticHigh: 1.2,
  /** Twist stops being meaningful as swing nears a half turn, so its limit fades out between these. */
  twistFadeStart: 1.2,
  twistFadeEnd: 2.2,
  /** Rapier's own hinge stop sits this far past the rig limit: at the straight end, and at the folded end. */
  hardMarginStraight: 0.14,
  hardMarginFolded: 0.5,
  /** Leave room to unfold on the floor. A permanently tight stop can prop the body up on its heels. */
  kneeMarginFolded: 0.5,
  /** Fade the extra resistance out as the torso settles, so a standing drop can fold off its heels (m/s). */
  passiveFrom: 1,
  passiveFull: 3,
  /** Use the rig stops in a fast fall. Open them again once the limbs slow, in m/s. */
  braceSpeed: 4,
  releaseSpeed: 2,

  /** Speed of the pull toward the resting pose, in rad/s of natural frequency. */
  neutralRate: 3.4,
  /** Extra relative damping (1/s) across a free joint while it has resting tone, even far from a limit. */
  neutralDamping: 80,
  /** Relative spin in rad/s. Allow slow folding under gravity, brake a fast swing. */
  dampingFrom: 5,
  dampingFull: 14,
  /** Multiplier on both the spring and brake near the limit at full passive tone. */
  limitGain: 3,
  /** The pull as a share of the limb's own weight on the joint. Under 1 is what stops it lifting anything. */
  neutralCap: 0.3,
  /** Seconds for tone to arrive after death, to hold, and to drain away. */
  toneRise: 0.2,
  toneHold: 1.7,
  toneFade: 1.3,
  /** Rate at which joints with no body of their own, like ankles, ease to rest. Visual only. */
  mergedRate: 4,
  /** Each body's overall slump, its per-joint spread, and an offset in radians, so that no two corpses match. */
  slumpMin: 0.78,
  slumpMax: 1.15,
  jointSpread: 0.2,
  jointOffset: 0.12,
  strengthMin: 0.7,
  strengthMax: 1.3,

  /** Spin added to an arm and a leg by an impact of strength 1, in rad/s. */
  armSpin: 13,
  legSpin: 11,
  headSpin: 4,
  /** How far apart limbs land, as a multiple of the spin, and how far off-axis they go, as a share of it. */
  spinMin: 0.55,
  spinMax: 1.35,
  spinOffAxis: 0.3,
  /** Forearms and shins lag the joint above them by this share of its spin, so the limb bends as it goes. */
  lagMin: 0.08,
  lagMax: 0.35,
  /** Spin on a loose limb, which has no body to be thrown from. */
  limbSpin: 9,
  /** Change in body speed, in m/s, that counts as full strength, and the curve that keeps bullets small. */
  impactFull: 4,
  impactCurve: 1.5,
  /** Per-body radial blast strength that counts as full strength. */
  blastFull: 113,
  /** How far a blast is shared out by mass, not equally between bodies, 0..1. */
  blastEvenness: 0.9,
  /** A hit on a body already lying there moves less than one that catches it on its feet. */
  corpseImpact: 0.5,

  /** How long a collapse takes when the caller does not say. */
  collapseSeconds: 1.7,
  /** Fade of each role across the collapse, from start to end, as shares of its duration. */
  headFade: [0.02, 0.32],
  armFade: [0.1, 0.5],
  spineFade: [0.25, 0.65],
  legFade: [0.45, 1],
  /** The hand under the hips: it lets go before the legs do, so for a moment they carry real weight. */
  supportFade: [0.3, 0.8],
  /** Below this much support the body counts as falling, not standing. */
  standingSupport: 0.05,
  /** One leg gives out this much sooner, as a share of the duration. */
  weakLegLead: 0.14,
  /** Rate a change in a limb's strength eases in at, 1/s. Nothing a wound does may land in one frame. */
  strengthRate: 5,
  /** How far a full-strength joint sags under the limb's own weight, in radians. */
  driveDroop: 0.1,
  driveDamping: 1.1,
  /** Share of a full correction each joint may make per step. Several joints act on each body at once, so they
   *  must not each try to do it all. */
  driveRelax: 0.9,
  /** Legs carry the body above them, not just themselves, by this share of its weight. */
  standShare: 0.6,
  /**
   * Share of the trunk's weight a collapse drops while its muscles still work, 0..1. At 1 a dying body held up a third of
   * its own weight and was lowered at a steady 0.6 to 0.8 m/s. At 0 the spine's muscles hold the chest up and hand its
   * weight down to the hips, where the hold and the legs carry it, so it sinks under its full weight from the first frame.
   * Left on the chest itself, that weight pitched it over the hold and turned the hips up to 1.1 rad off the animation's.
   * Arms and head still carry their own. 1 with `?weight=0`.
   */
  trunkCut: WEIGHT_PASS ? 0 : 1,
  /** Natural frequency and damping ratio of the hold on the hips. */
  hipRate: 11,
  hipDamping: 1,
  /** Point in the collapse where the feet stumble, how fast, and over how many seconds that speed comes in. */
  stumbleAt: 0.42,
  stumbleSpeed: 1.3,
  stumbleSeconds: 0.2,
  /** Above this speed, in m/s, a body staggers on the way it was going. Below it, anywhere. */
  stumbleOnward: 0.4,
  /** Spread on the stagger and the topple, so that no two go down alike. */
  fallSpreadMin: 0.7,
  fallSpreadMax: 1.25,
  /** Drift dies away at this rate, in 1/s, with nothing left to steer it. */
  driftDecay: 2.2,
  /**
   * Point where the torso tips the way it staggered, how hard, in m/s at full gravity (times `Rag.throwScale`), and over how
   * many seconds. Folded straight down, a body sits. Given in one frame, it was a hit.
   */
  toppleAt: 0.72,
  toppleSpeed: 1.6,
  toppleSeconds: 0.2,
  /** A hit during a collapse brings the end this much closer: time runs this many times faster from then on. */
  dropPace: 4,
  /** Hit strength between which a collapse starts to give up. Below it a bullet jolts the body, and it goes on dying. */
  dropFrom: 0.15,
  dropFull: 0.7,

  /**
   * A living body losing its balance (`KnockdownOptions.stumble`): the fade of each role, as a collapse's, in shares of the
   * stumble's seconds. The hold under the hips starts to go at once and carries the trunk's weight while it lasts, so the
   * weight comes onto the legs as it goes, before they give.
   */
  standFade: {
    support: [0, 0.7], leg: [0.35, 1], spine: [0.5, 1], arm: [0.7, 1], head: [0.7, 1],
  } as Readonly<Record<'support' | 'leg' | 'spine' | 'arm' | 'head', readonly [number, number]>>,
  /**
   * When it has lost it. Its weight is heading for a point on the floor, the capture point: where its centre of mass is, plus
   * its speed times the time a body that tall takes to tip, sqrt(height / gravity). A step reaches `stepReach` metres (times
   * the rig's size) from between the feet, and `balanceLost` steps away is out of reach.
   */
  stepReach: 0.55,
  balanceLost: 1.6,
  /** Or the chest is this far off upright, in radians. */
  tiltLost: 0.8,
  /** Or the hips are this many metres from where the animation has them: it is no longer the body that is stumbling. */
  hipGapLost: 0.3,
  /** Or its centre of mass is under this share of its standing height over its feet: its legs have gone. */
  sunkLost: 0.5,

  /** How hard the animation under a dying body flinches at a hit. Rounds all lean it the same way, and they add up fast. */
  collapseFlinch: 0.55,
  /** A second round inside this many seconds catches the body mid-reaction. */
  burstGap: 0.16,
  /** Keep some control of the shoulders, then let them fall with the hips. */
  burstRelease: 0.32,
  burstFlinch: 1.35,
  burstStiffness: 6,
  burstPulse: 0.055,
  /** Share of a hit on a dying body that its feet carry, and how many times its real speed it gets. */
  carryShare: 0.75,
  carryGain: 0.7,
  /** Force in newton-seconds that jolts a living or dying body as hard as one can be, and the curve under it. */
  joltFull: 70,
  joltCurve: 0.6,
  /**
   * A jolt is a target spin per joint, sized from the joint's own inertia, so without this the same round turned a
   * Juggernaut's long arm as fast as a Trooper's and moved its hand nearly three times as far. It is times
   * `min(1.3, (HUMAN_MASS / mass) ** joltMassExp)`: 0.64 on a Brute, 0.30 on a Juggernaut, 1 on anything man-sized.
   * 0 with `?mass=0`.
   */
  joltMassExp: MASS_PASS ? 0.75 : 0,
  /** The same for the spin a blast gives the limbs (`kick` in `throwFromBlast`), at `min(1.3, (HUMAN_MASS / mass) ** this)`. */
  blastMassExp: MASS_PASS ? 1 : 0,
  /** Spin a jolt gives the struck limb, the joints up the chain from it, and the rest of the body, in rad/s. */
  joltSpin: 11,
  joltChain: 4.5,
  joltSpread: 5,
  /** Chance a joint up the chain kicks back the way the shot came. All one way, a stream of rounds just bends a body in half. */
  joltRebound: 0.4,
  /** Seconds the pulse lasts. A real flinch is over in the time it takes to see it. */
  joltLenMin: 0.07,
  joltLenMax: 0.15,
  /**
   * Share of a jolt left once the body has let go, and once its tone has gone as well. Flat on the floor the same torque
   * walks a body along it: at full strength an SMG moved one 5 m in 3 s.
   */
  joltLimp: 0.35,
  joltSpent: 0.15,

  /** Seconds that twitching lasts after the body goes limp. */
  twitchSeconds: 4.5,
  /** Nerves firing in mid-air read as a body still trying, so a twitch waits this long, then for the body to slow to this speed in m/s. */
  twitchAfter: 0.3,
  twitchLanded: 1.5,
  /** Seconds between bursts while fresh. The gaps stretch as twitching fades. */
  twitchGapMin: 0.28,
  twitchGapMax: 0.95,
  twitchLenMin: 0.1,
  twitchLenMax: 0.28,
  /**
   * Peak torque of a fresh burst as a share of the limb's weight on the joint, and how much of it is left at the end.
   * A limb lying on the floor does not stir below 1, so twitching fades by getting rarer and shorter, not weaker.
   */
  twitchTorque: 1.55,
  twitchFade: 0.65,
  /** Share of its length a burst still has at the very end. */
  twitchShorten: 0.6,
  /** Chance that a burst fires two limbs at once. */
  twitchPairChance: 0.35,
  /** Chance that a burst is instead an agonal spasm: the whole body straining against its resting pose. */
  spasmChance: 0.2,
  spasmLenMin: 0.45,
  spasmLenMax: 0.85,
  spasmTorque: 1.3,
  /** Spasms stop once twitching has this share of its life left. */
  spasmUntil: 0.4,
};

/** Scales an impulse in newton-seconds to the 0..1 strength of a rotational impact. */
export function impactStrength(force: number, mass: number): number {
  const t = MuscleTuning;
  return clamp((force * DevFlags.force) / mass / t.impactFull) ** t.impactCurve;
}

/** Scratch result of splitSwing. Swing axis is in the parent's frame. */
export const swingTwist = { angle: 0, twist: 0, x: 0, y: 0, z: 0, hasSwing: false };

const _tw = new THREE.Quaternion();
const _sw = new THREE.Quaternion();

/** Splits a relative rotation into twist about `axis` and the swing that remains. */
export function splitSwing(q: THREE.Quaternion, axis: THREE.Vector3): void {
  const out = swingTwist;
  const dot = q.x * axis.x + q.y * axis.y + q.z * axis.z;
  const tw = _tw.set(axis.x * dot, axis.y * dot, axis.z * dot, q.w);
  const tl = Math.hypot(tw.x, tw.y, tw.z, tw.w);
  if (tl < 1e-6) tw.identity();
  else tw.set(tw.x / tl, tw.y / tl, tw.z / tl, tw.w / tl);
  let twist = 2 * Math.atan2(dot, q.w);
  if (twist > Math.PI) twist -= Math.PI * 2;
  else if (twist < -Math.PI) twist += Math.PI * 2;
  out.twist = twist;
  const swing = _sw.copy(tw).conjugate().premultiply(q);
  const sign = swing.w < 0 ? -1 : 1;
  const sl = Math.hypot(swing.x, swing.y, swing.z);
  out.angle = 2 * Math.atan2(sl, Math.abs(swing.w));
  out.hasSwing = sl > 1e-5;
  if (out.hasSwing) {
    out.x = (swing.x * sign) / sl;
    out.y = (swing.y * sign) / sl;
    out.z = (swing.z * sign) / sl;
  }
}

/** Swing reach of a ball joint in the direction it is heading. Hips and shoulders do not reach equally all ways. */
export function swingReach(part: RagPart, ax: number, az: number): number {
  const s = part.shape;
  if (!s) return part.cone;
  const horizSq = ax * ax + az * az;
  if (horizSq <= 1e-6) return part.cone;
  const inv = 1 / Math.sqrt(horizSq);
  const nx = ax * inv;
  const nz = az * inv;
  // Elliptical blend between the reach in each direction this swing is heading.
  const cx = nx > 0 ? s.back : s.forward;
  const cz = nz * s.side > 0 ? s.out : s.in;
  return 1 / Math.sqrt((nx * nx) / (cx * cx) + (nz * nz) / (cz * cz) + 1e-6);
}

/** Per-joint muscle data. The root part carries one too: only `drive` and `role` mean anything there. */
export class JointMuscle {
  role: JointRole | null = null;
  /** Inertia of what this joint swings, in series with the rest of the chain. Rebuilt whenever the chain changes. */
  inertia = 1;
  /** Worst gravity torque the joint sees from what hangs off it, in newton-meters. */
  load = 1;
  /** `load`, plus the share of the body above that a standing leg must carry. */
  stand = 1;
  hasRelax = false;
  readonly relax = new THREE.Quaternion();
  relaxAngle = 0;
  /** This body's strength at this joint. */
  pull = 1;
  /** Hinge range in the same sense as hingeAngle. */
  lo = 0;
  hi = 0;
  readonly hingeAxis = new THREE.Vector3(1, 0, 0);
  /** Live animation target, relative to the parent. */
  readonly pose = new THREE.Quaternion();
  /**
   * How fast the animation turns this joint, rad/s about the parent's axes (stage 4b, the wobble fix): from the pose it
   * had last frame. A body on its feet on its muscles is damped toward this, not toward stillness, so it moves with its
   * animation instead of trailing it.
   */
  readonly poseW = new THREE.Vector3();
  readonly posePrev = new THREE.Quaternion();
  /**
   * Led and on its feet (stage 4b, the wobble fix): how much of this part is held where the animation has it in the
   * world (`MuscleState.holdParts`), 0..1, from its strength. The joint drive does the rest (`1 - firm` of it).
   */
  firm = 0;
  /** How much of the joint is still under the body's control, 0..1. */
  drive = 0;
  /** Stiffness over what it takes to hold this limb up, for a limb taking more than its own weight. */
  gain = 1;
  /** Snapped: no ligament, no tone, and no drive. Whatever hangs off it swings free. */
  broken = false;
  /**
   * What the body's wounds leave this joint, 0..1, and what it is easing to. It multiplies the drive wherever one is written,
   * so the stiffness, the weight the muscle carries and the lift under a body fighting up all go with it.
   */
  strength = 1;
  strengthTo = 1;
  /** Which of `LimbStrength` this joint answers to. Null on the root. */
  limb: keyof LimbStrength | null = null;
  /**
   * Loosened by a round where it struck, 0..1 (stage 4b, `MuscleState.slacken`): on a body on its feet on its muscles the
   * drive is this much weaker, and it comes back over `StandTuning.limbSlackSeconds`.
   */
  slack = 0;
  /** In-between (`between.ts`): how loose the hits on this part have left it, and how loose it is altogether this frame. */
  give: Give | null = null;
  loose = 0;
}

/** A volley in one simulation tick is a single impact. */
export const inBulletBurst = (gap: number): boolean => gap > 0 && gap <= MuscleTuning.burstGap;

/** A body that is still trying to stand. Runs the animator against a ghost root and hands joints their targets. */
export class CollapseDrive {
  footLoad?: FootLoad;
  stance?: Stance;
  time = 0;
  private bulletAt = -Infinity;
  private burstAt = -Infinity;
  brace = 0;
  shoulder = 0;

  pace = 1;
  stumbled = false;
  toppled = false;
  /** How much the hips are still held, 0..1. */
  support = 1;
  /** The most they may be held: what a living body's balance had left when its stumble became its death (`dieOnFeet`). */
  cap = 1;
  readonly ghost = new THREE.Vector3();
  readonly drift = new THREE.Vector3();
  readonly facing = new THREE.Quaternion();
  readonly hipsLocal = new THREE.Vector3();
  readonly hipsAt = new THREE.Vector3();
  /** Catching itself: how fast the animation is moving the hips, bob and sway and all. Otherwise the hold follows `drift`. */
  readonly hipsV = new THREE.Vector3();
  readonly hipsRot = new THREE.Quaternion();
  /** How fast the animation turns the hips, rad/s in the world (stage 4b, the wobble fix), and its turn last frame. */
  readonly hipsW = new THREE.Vector3();
  readonly hipsRotWas = new THREE.Quaternion();
  /**
   * Led (stage 4b, the wobble fix): where the animation has each part (by `Rag.parts` index), in the world: its centre of
   * mass, its turn, and how fast both are going. Read once a frame (`readAim`); `aimed` once there is a frame before.
   */
  readonly aimAt: THREE.Vector3[] = [];
  readonly aimRot: THREE.Quaternion[] = [];
  readonly aimV: THREE.Vector3[] = [];
  readonly aimW: THREE.Vector3[] = [];
  /** Last floor offset added to each part in `readAim`, so stair snaps don't inject vertical velocity spikes into `aimV`. */
  readonly aimFloor: number[] = [];
  aimed = false;
  /** True when `steer` jumped beyond `LEAD_JUMP`, so `handStanding()` snaps cleanly instead of interpolating across the map. */
  teleported = false;
  /** True when `sampleCollapse()` ran this frame. */
  sampledThisFrame = false;
  /** Bone by bone, the animation's world turn and place, for `readAim`. */
  boneRot: THREE.Quaternion[] = [];
  bonePos: THREE.Vector3[] = [];
  /**
   * How firmly the whole body is held where the animation has it (`MuscleState.holdParts`), 0..1, eased: it falls at
   * `StandTuning.firmFall` a second and rises at `firmRise`, so nothing (a hit, a fall, death) changes it in a frame.
   */
  firm = 0;
  readonly local: THREE.Quaternion[];
  /** Which way the body staggers, chosen when it does. */
  readonly away = new THREE.Vector3();
  /** Seconds of the stagger and the topple still to come in, and how hard each is for this body. */
  stumbleLeft = 0;
  toppleLeft = 0;
  stumbleSpread = 1;
  toppleSpread = 1;
  weakLeg = 1;
  /** Ordinary upright deaths only. The drive owns this until the body is limp. */
  fall?: FallPose;
  /** The leg that was shot goes first. Zero if it does not matter. */
  shotLeg = 0;
  /**
   * Not dying: a living body that has lost its balance and is failing to catch it (`KnockdownOptions.stumble`). Its fades are
   * `MuscleTuning.standFade`, it has no death stagger and no topple of its own, and it ends in the body's `Reflex`, not limp.
   */
  alive = false;
  /** Alive and able to catch itself: what it has left to do it with (`stand.ts`). Null on a stumble that can only end in a fall. */
  stand: Stand | null = null;
  /** One attempt per stagger, owned by the living balance drive. */
  handSupport?: HandSupport;
  /** In between (`legs.ts`): the real steps, once a hit has given him his own legs. Null is today's body. */
  legs: Legs | null = null;
  /** Closed-loop Euphoria/RDR2 dynamic balancer (`balancer.ts`), replacing open-loop ghost animation playback. */
  balancer: DynamicBalancer | null = null;
  /** Catching itself: where the animation has each foot and the chest (`MuscleState.readPins`), how fast it moves them, and whether each foot is in the air. */
  readonly pinAt: THREE.Vector3[] = [];
  readonly pinV: THREE.Vector3[] = [];
  readonly swing: boolean[] = [];
  readonly swingFrom: THREE.Vector3[] = [];
  pinned = false;
  /** Led (`Stand.led`): where its owner has the enemy this frame, and whether it has said so since the last look. */
  readonly leadAt = new THREE.Vector3();
  leadYaw = 0;
  steered = false;
  /**
   * Led: how far the body was off its animation a frame ago, for the hand-back (`Gore.handStanding`,
   * `CharacterAnimation.resume`): each bone's rotation in its parent over the animation's, the hips' place in the root less
   * the animation's, and the seconds that frame took. With what it is off by now, that is how fast the difference is moving.
   */
  off: THREE.Quaternion[] | null = null;
  readonly offHips = new THREE.Vector3();
  offDt = 0;
  /**
   * Led, feet on the real floor (stage 4b): metres the floor under each foot is above (or below) the floor the animation
   * walks on, which is its owner's (`ghost.y`), as gore's raycasts last found it (`floorTo`), and eased (`floor`). The
   * animation's foot targets are raised by `floor`, so on a stair or a slope each foot stands on what is under it.
   */
  readonly floor: number[] = [];
  readonly floorTo: number[] = [];
  /** Each foot's height last frame as the animation had it, before `floor`. */
  readonly footY: number[] = [];
  /** Where gore last cast for the floor under each foot: x, z and the owner's floor, three numbers a foot. */
  readonly floorRay = new Float64Array(12).fill(NaN);
  /** Seconds to the next shake (`Stand.shake`). */
  tremble = 0;
  /** Per-instance saved root transform for `present()`/`unpresent()` so nested calls on different bodies never clobber each other. */
  private readonly heldAt = new THREE.Vector3();
  private readonly heldQ = new THREE.Quaternion();

  /** Reads the pose and the root, so build this before the Rag takes them over. */
  constructor(
    readonly anim: CharacterAnimation,
    readonly root: THREE.Object3D,
    readonly bones: readonly THREE.Bone[],
    /** Seconds it lasts. A living body's stumble that turns into its death takes the death's (`MuscleState.dieOnFeet`). */
    public duration: number,
    velocity: THREE.Vector3 | null | undefined,
  ) {
    this.ghost.copy(root.position);
    this.facing.copy(root.quaternion);
    if (velocity) this.drift.set(velocity.x, 0, velocity.z);
    this.hipsLocal.copy(bones[0]!.position);
    this.local = bones.map(b => b.quaternion.clone());
  }

  /** After the kill, measure gaps on the collapse clock. Once the feet go, finish the last reaction. */
  bullet(continued = inBulletBurst(this.time - this.bulletAt)): boolean {
    if (this.stumbled || this.time === this.bulletAt) return false;
    this.bulletAt = this.time;
    if (continued) this.burstAt = this.time;
    return continued;
  }

  updateBrace(): void {
    const t = MuscleTuning;
    const release = smoothstep(t.burstGap, t.burstRelease, this.time - this.burstAt);
    this.brace = this.support * (1 - release) * (1 - smoothstep(t.stumbleAt, t.toppleAt, this.time / this.duration));
  }

  /** Only host-owned, led bipeds can move their AI anchor through ground navigation. */
  trackStance(): void {
    this.stance = new Stance(balanceTraits(this.root));
  }

  /** A hit, in m/s on the whole body, taken by the feet. */
  carry(dir: THREE.Vector3, speed: number): void {
    this.legs?.hit(dir.x * speed, dir.z * speed);
    if (this.stance) {
      this.stance.hit(dir, speed);
      return;
    }
    const gain = speed * MuscleTuning.carryShare * MuscleTuning.carryGain;
    this.drift.x += dir.x * gain;
    this.drift.z += dir.z * gain;
  }

  /** Led: the owner's word on where the animation stands (`GoreSystem.steer`), taken up at the next `sampleCollapse`. */
  steer(at: THREE.Vector3, yaw: number, reeling: boolean): void {
    this.leadAt.copy(at);
    this.leadYaw = yaw;
    this.steered = true;
    // An always-physical actor can reel again without a new Stand or a direct hit.
    if (reeling && !this.stand?.reeling && this.handSupport?.phase === 'done') this.handSupport = undefined;
    this.stand?.reel(reeling);
  }

  /**
   * Puts the root where the animation stands, until `unpresent`: an owner's calls on the animator of a body gore has on its
   * feet (`stumble`, `flinch`) read the root's place and yaw, which the ragdoll has at the hips and unturned. No matrix is
   * touched, so the bones' world places stay the body's.
   */
  present(): void {
    const root = this.root;
    this.heldAt.copy(root.position);
    this.heldQ.copy(root.quaternion);
    root.position.copy(this.ghost);
    root.quaternion.copy(this.facing);
  }

  /** After `present`: the root back where the ragdoll has it. */
  unpresent(): void {
    this.root.position.copy(this.heldAt);
    this.root.quaternion.copy(this.heldQ);
  }

  /** Only the root heading and position are read by a hit. Leave the visible skeleton intact. */
  flinch(bone: number, dir: THREE.Vector3, magnitude: number, point?: THREE.Vector3): void {
    this.present();
    try {
      this.anim.flinch(bone, dir, magnitude, point);
    } finally {
      this.unpresent();
    }
  }

  react(r: NonNullable<KnockdownOptions['react']>): void {
    // Locate the wound on the bone the ray actually struck, before presenting the animation's root. The limb can
    // be well away from its target. No need to swap the entire skeleton and update both matrix trees for every pellet.
    const traits = this.stance?.traits;
    if (r.guard > 0) this.anim.guard?.(r.guard * (traits?.defense ?? 1));
    else if (r.hold > 0) this.anim.holdWound?.(r.bone, r.point, r.hold * (traits?.pain ?? 1), r.delay);
    // A led body braces through the legs instead of playing a second flinch.
    // Preserve some of the heavy round's extra impulse for that target.
    const size = Math.min(r.flinch, traits && !StandTuning.animFlinch ? 1.36 : StandTuning.flinchMost);
    if (size <= 0) return;
    const flinch = this.stand?.led ? size * StandTuning.animFlinch : size;
    if (flinch > 0) {
      this.flinch(r.bone, r.dir, flinch, r.point);
    } else if (this.anim.braceImpact) {
      this.present();
      try {
        this.anim.braceImpact(r.bone, r.dir, size, r.point, r, this.stance?.speed);
      } finally {
        this.unpresent();
      }
    }
  }
}

const _rel = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _e = new THREE.Vector3();
const _w = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _inv = new THREE.Quaternion();
const _r = new THREE.Quaternion();
const _rInv = new THREE.Quaternion();
const _u = new THREE.Vector3();
const _eLoc = new THREE.Vector3();
const _relLoc = new THREE.Vector3();
const _d = new THREE.Vector3();
const _lever = new THREE.Vector3();
const _swing = new THREE.Vector3();
const _vec = { x: 0, y: 0, z: 0 };
/** Each foot's height as its animation has it this frame, before the floor under it (`CollapseDrive.floor`). */
const _raw: number[] = [];

/** Upward force in newtons one part of a body fighting up asks of the lift, for `mass` kilograms of it. */
function liftForce(part: RagPart, y: number, target: number, l: ReflexLift, mass: number): number {
  part.body.linvel(part.v);
  return clamp(l.force * clamp((target - y) / l.band) - l.damping * mass * part.v.y, 0, l.force);
}

/** In between: the share of the hips' own rate the hold on them has left at this looseness. */
const hipsLoose = (level: number): number => (BetweenTuning.hipRate / MuscleTuning.hipRate) ** level;

/** Metres in a frame past which a led body's owner has not walked it there but put it there (`CollapseDrive.steer`). */
const LEAD_JUMP = 1.5;
/** Rate a led body's drift follows how fast its owner is moving it, 1/s. */
const LEAD_RATE = 10;
/** Enough for a spasm to reach every joint of a person. */
const MAX_BURST = 12;
/** Pulses running at once. An SMG lands a round every 0.1 s, and each one sets off about three. Sized for faster fire than that. */
const MAX_JOLTS = 12;
const WEIGHT = -GRAVITY;

let nextSeed = 1;
const _weak = { strength: 1, side: 0 };

/** Inverse inertia of a body about a world axis, from its principal moments. */
export function invInertia(part: RagPart, axis: THREE.Vector3): number {
  _inv.copy(part.q).multiply(part.frame).conjugate();
  _d.copy(axis).applyQuaternion(_inv);
  return _d.x * _d.x * part.invI.x + _d.y * _d.y * part.invI.y + _d.z * _d.z * part.invI.z;
}

/**
 * A ligament reaching full stretch: damping and stiffness that grow together the deeper it goes.
 *
 * Sized from the two bodies either side of the joint, never from all the limb hanging off it: four solver iterations
 * cannot pass a torque down a chain within one step, so anything larger overshoots and pumps energy in. The child
 * turns about the joint it hangs from, taking a linear impulse with the torque, because most of the momentum in a
 * swinging limb is its centre of mass travelling. That is a refinement: it takes a quarter off how far an arm runs
 * past its reach, and a pure torque here is stable and settles the same.
 */
function resist(
  c: RagPart, p: RagPart, axis: THREE.Vector3, sign: number, speed: number, depth: number, zone: number, dt: number, weight: number, hold: number, elastic: number, passiveTone: number,
): void {
  const t = MuscleTuning;
  const s = Math.min(depth / zone, t.limitOverdrive);
  const gain = 1 + (t.limitGain - 1) * passiveTone;
  const damping = t.limitDamping * s * s * gain;
  const spring = t.limitSpring * s * s * s * gain;
  const implicit = 1 / (1 + damping * dt + spring * dt * dt);
  const closing = speed * sign;
  // Implicit, so it stays stable however stiff it gets. Opening is damped too, which is what kills the rebound.
  // `hold` keeps a pose that began past the limit from being yanked back, but motion further out is always braked.
  const push = Math.min(spring * depth * dt * implicit, t.limitPushSpeed) * hold * elastic;
  const change = (push + damping * closing * dt * implicit * (closing > 0 ? 1 : hold)) * weight * sign;

  const lever = _lever.copy(c.com).applyQuaternion(c.q);
  const swing = _swing.crossVectors(axis, lever);
  const spinInertia = 1 / invInertia(c, axis);
  const pinned = spinInertia + c.mass * swing.lengthSq();
  const lambda = -change / (1 / pinned + invInertia(p, axis));
  const turn = lambda / pinned;
  c.tau.addScaledVector(axis, turn * spinInertia);
  c.push.addScaledVector(swing, turn * c.mass);
  p.tau.addScaledVector(axis, -lambda);
}

/** The rotation vector that takes `from` to `to`, both in the same frame. Written into `out`. */
function rotationBetween(from: THREE.Quaternion, to: THREE.Quaternion, out: THREE.Vector3): THREE.Vector3 {
  const e = _q2.copy(from).conjugate().premultiply(to);
  const sign = e.w < 0 ? -1 : 1;
  const s = Math.hypot(e.x, e.y, e.z);
  const k = s > 1e-6 ? (2 * Math.atan2(s, Math.abs(e.w)) * sign) / s : 2 * sign;
  return out.set(e.x * k, e.y * k, e.z * k);
}

/**
 * Why a living body's stumble ended. By itself: its momentum carried its weight past its feet, it leaned too far, its hips
 * left the animation's, its legs went from under it, its time was up, or it was told to stay on the floor (`prone`). Catching
 * itself, it can also have `spent` what it had: its budget or its steps. From outside: it lost a limb, a blast threw it, or it
 * died on the way.
 */
export type BalanceLost = 'momentum' | 'tilt' | 'hips' | 'sunk' | 'clock' | 'prone' | 'spent' | 'limb' | 'thrown' | 'dead';

/** A living body's balance while it stumbles. See `MuscleTuning.balanceLost`. */
export interface Balance {
  /** Distance from between the feet to where its weight is heading, in steps (`MuscleTuning.stepReach`). */
  err: number;
  /** The chest off upright, in radians. */
  tilt: number;
  /** Metres between the hips and where the animation has them. */
  gap: number;
  /** Height of the centre of mass over the lower foot, as a share of standing. */
  height: number;
  /** What ended the stumble, or null while it lasts, and how far through its time that was. */
  lost: BalanceLost | null;
  at: number;
  /** The centre of mass's velocity at the last reading. */
  readonly speed: THREE.Vector3;
}

/** One short pulse across one joint. */
class Jolt {
  part: RagPart | null = null;
  readonly axis = new THREE.Vector3();
  /** Peak angular impulse per second. */
  size = 0;
  left = 0;
  length = 1;
}

/** Muscle state of one Rag. */
export class MuscleState {
  /** Seconds since the body let go of itself. Infinite on a corpse that was shot awake: it has no tone left. */
  limp = 0;
  /** Strength of death twitching, 0 once it is over. */
  twitch = 0;
  /** It has come to rest once, so it may twitch. Twitching throws it about too, and that must not stop it. */
  private onFloor = false;
  /** His last seconds are over (`throes.ts`): no tone draws him up. */
  private finished = false;
  /** The last frame's step (`sampleCollapse`), for what eases over time where no step is passed. */
  private frameDt = 0;
  collapse: CollapseDrive | null = null;
  /** Alive and off its feet. See `reflex.ts`. */
  reflex: Reflex | null = null;
  /** Dead neurological tonic-clonic seize/twitch state. See `seize.ts`. */
  seize: SeizeState | null = null;
  private readonly jolts = Array.from({ length: MAX_JOLTS }, () => new Jolt());
  private joltAt = 0;
  /** Seconds until the last pulse ends. */
  private jolting = 0;
  private readonly rng: () => number;
  private readonly slump: number;
  totalMass = 1;
  private meanMass = 1;
  /** Inertia of the whole chain about its root, for holding the hips. */
  bodyInertia = 1;
  /** The shins, and where each one's lower end is in its own frame: what a body stands on, for reading its balance. */
  private readonly feet: { part: RagPart; at: THREE.Vector3 }[] = [];
  /** The chest and its centre of mass: with the hips, what says which way the trunk leans. Null with no chest. */
  private chest: { part: RagPart; at: THREE.Vector3 } | null = null;
  /** Height of the centre of mass over the feet, standing as the rig is bound. */
  private standCom = 1;
  /** The last reading of a living body's balance while it stumbles, and what ended the stumble. For tests and probes. */
  readonly balance: Balance = { err: 0, tilt: 0, gap: 0, height: 1, lost: null, at: 0, speed: new THREE.Vector3() };
  private readonly merged: { bone: number; rest: THREE.Quaternion }[] = [];
  private burstLeft = 0;
  private burstLength = 0;
  private burstWait = 0;
  private burstTorque = 0;
  private burstCount = 0;
  private readonly burstParts: (RagPart | null)[] = new Array<RagPart | null>(MAX_BURST).fill(null);
  private readonly burstAxes = Array.from({ length: MAX_BURST }, () => new THREE.Vector3());
  /** 0..1, how much resting tone is left. */
  private tone = 0;
  /** 0..1, how far ligaments have taken hold since the chain was built. */
  private hold = 0;
  /** 0..1, falling to nothing as a quiet body lets go of its limits. */
  private ligament = 1;
  /** 0..1, how much ligaments may push back as well as brake. */
  private elastic = 1;
  /** Some joint's strength is still on its way to what the wounds left it. */
  private easing = false;
  /** Cached `world.gravity.y === 0` refreshed once per step/advance to avoid repeated WASM gravity reads. */
  private cachedWeightless = false;

  constructor(private readonly rag: Rag) {
    this.rng = mulberry32(nextSeed++ * 2654435761);
    this.slump = lerp(MuscleTuning.slumpMin, MuscleTuning.slumpMax, this.rng());
  }

  /** Refreshes cached gravity sign from Rapier world (called in `bind`, `preStep`, and `advance`). */
  syncGravity(): void {
    this.cachedWeightless = this.rag.physics.world.gravity.y === 0;
  }

  /** Each body has its own stream, so runs repeat. */
  random(): number {
    return this.rng();
  }

  /**
   * A blast moves a body as one mass. Equal impulses would give a forearm ten times the speed of the hips and fling
   * every limb straight back, leaving nothing for `kick` to do. The chain's total stays what it was.
   */
  blastShare(part: RagPart): number {
    return lerp(1, part.mass / this.meanMass, MuscleTuning.blastEvenness);
  }

  /** Extra resistance belongs to a free torso. Detached limbs and driven poses (including fire) keep their own motion. */
  get passiveTone(): number {
    const chest = this.chest?.part;
    if (!chest?.parent || chest.muscle!.drive > 0) return 0;
    if (this.rag.slack || this.reflex || this.collapse || this.seizing) return 0;
    // Include the incoming speed so contact still gets the full brake on the frame it stops the body.
    return this.tone * smoothstep(MuscleTuning.passiveFrom, MuscleTuning.passiveFull, this.rag.thudSpeed);
  }

  /** True while a dead corpse is actively holding a tonic lock or running clonic shudders. */
  get seizing(): boolean {
    return this.seize !== null && this.seize.driving;
  }

  /** True while the body must not count as settled. */
  get busy(): boolean {
    return this.collapse !== null || this.reflex !== null || this.seize !== null || this.twitch > 0 || this.jolting > 0 || this.weightless;
  }

  /** True while muscles are moving the body themselves, so a sleeping one has to wake for them. */
  get driving(): boolean {
    return this.collapse !== null || this.reflex !== null || this.seizing || this.burstLeft > 0 || this.jolting > 0 || this.weightless;
  }

  /**
   * How much a body on its feet on its muscles moves with its animation's speed (`JointMuscle.poseW`, `CollapseDrive.hipsW`),
   * 0..1: its strength, led and alive (stage 4b, the wobble fix); 0 otherwise, which is the drive of before.
   */
  private get follow(): number {
    const drive = this.collapse;
    if (!drive || !drive.alive || drive.balancer || !drive.stand?.led) return 0;
    return clamp(drive.support) * StandTuning.follow;
  }

  /** How much of a joint's reaction the hold on the hips takes, which is none once nothing is holding them. */
  private get support(): number {
    if (!this.collapse) return 0;
    // Once both feet leave the ground under DynamicBalancer there is no ground reaction on the pelvis,
    // so every joint obeys pure Newton's 3rd law (`back = 1`) in mid-air.
    if (this.collapse.balancer && this.collapse.balancer.groundedCount === 0) return 0;
    return this.collapse.support;
  }

  /** Nothing presses a weightless body to rest, so stillness there says nothing about being finished. */
  private get weightless(): boolean {
    return this.cachedWeightless;
  }

  /** True until the hips are let go: its feet are being walked, and a footfall is not a body landing. */
  get standing(): boolean {
    return this.collapse !== null && this.collapse.support > MuscleTuning.standingSupport;
  }

  /** Gives every part its joint data and works out what each joint carries. Call when the chain changes. */
  bind(): void {
    this.syncGravity();
    const { rag } = this;
    const { parts, info } = rag;
    const defs = rag.source.rig.bones;
    const t = MuscleTuning;
    this.burstLeft = 0;
    this.burstCount = 0;
    this.burstParts.fill(null);
    this.jolting = 0;
    for (const j of this.jolts) {
      j.left = 0;
      j.part = null;
    }
    const bal = this.collapse?.balancer;
    if (bal?.hasRemovedParts()) {
      const drive = this.collapse!;
      if (drive.alive) {
        this.balance.speed.copy(bal.comVel);
        this.fallOver(drive, 'limb');
      } else {
        this.endCollapse();
      }
    }
    this.reflex?.bind();
    this.seize?.rebind();
    // The chain changed (a limb cut): its parts are numbered anew, so the animation's places and pins are read afresh.
    if (this.collapse) {
      this.collapse.pinned = false;
      this.collapse.aimed = false;
      this.collapse.floor.length = 0;
      this.collapse.floorTo.length = 0;
      this.collapse.footY.length = 0;
      this.collapse.aimFloor.length = 0;
      this.collapse.swing.length = 0;
      this.collapse.footLoad = undefined;
      this.collapse.floorRay.fill(NaN);
    }

    let total = 0;
    let legs = 0;
    let legMass = 0;
    for (const part of parts) {
      total += part.mass;
      const m = (part.muscle ??= this.makeJoint(part));
      m.firm = 0;
      part.body.setGravityScale(rag.gravity, false);
      if (m.role === 'leg') {
        legMass += part.mass;
        if (!part.hinge) legs++;
      }
    }
    this.totalMass = total;
    const above = total - legMass;
    this.meanMass = total / parts.length;
    for (const part of parts) part.body.userData = OWN_BLAST;
    // Sized for the weight that acts, so holding, standing, the resting pull and a twitch all match the tempo dial.
    const weight = WEIGHT * rag.gravity;

    const bind = info.bind;
    let rootInertia = 0;
    const r = parts[0]!;
    const ox = bind[r.bone * 3]!;
    const oy = bind[r.bone * 3 + 1]!;
    const oz = bind[r.bone * 3 + 2]!;
    for (const part of parts) {
      _a.set(bind[part.bone * 3]! - ox, bind[part.bone * 3 + 1]! - oy, bind[part.bone * 3 + 2]! - oz).add(part.com);
      rootInertia += part.mass * _a.lengthSq() + bodyInertia(part);
    }
    this.bodyInertia = Math.max(rootInertia, 1e-3);

    for (const c of parts) {
      if (!c.parent) continue;
      const m = c.muscle!;
      const jx = bind[c.bone * 3]!;
      const jy = bind[c.bone * 3 + 1]!;
      const jz = bind[c.bone * 3 + 2]!;
      let massBelow = 0;
      let inertiaBelow = 0;
      let inertiaAbove = 0;
      _b.set(0, 0, 0);
      for (const k of parts) {
        _a.set(bind[k.bone * 3]! - jx, bind[k.bone * 3 + 1]! - jy, bind[k.bone * 3 + 2]! - jz).add(k.com);
        const about = k.mass * _a.lengthSq() + bodyInertia(k);
        if (isBelow(k, c)) {
          massBelow += k.mass;
          inertiaBelow += about;
          _b.addScaledVector(_a, k.mass);
        } else {
          inertiaAbove += about;
        }
      }
      m.inertia = (inertiaBelow * inertiaAbove) / Math.max(inertiaBelow + inertiaAbove, 1e-6);
      m.load = Math.max(_b.length() * weight, 1e-3);
      m.stand = m.load;
      if (m.role === 'leg' && legs > 0) {
        // A leg's lever on the weight above it is short, because a standing leg is nearly straight.
        m.stand += t.standShare * (above / legs) * weight * (_b.length() / Math.max(massBelow, 1e-3));
      }
    }

    this.merged.length = 0;
    for (let i = 0; i < info.count; i++) {
      const relax = defs[i]!.relax;
      if (!relax || defs[i]!.ragdoll !== 'merge' || rag.mask[i] !== 1) continue;
      this.merged.push({ bone: i, rest: fromRotationVector(relax, new THREE.Quaternion()) });
    }

    // What it stands on: the leaf bone below each shin (foot on humanoids, paw on hounds), or its capsule tip if severed.
    this.feet.length = 0;
    let com = 0;
    let low = Infinity;
    for (const part of parts) {
      com += part.mass * (bind[part.bone * 3 + 1]! + part.com.y);
      if (!part.hinge || part.muscle!.role !== 'leg') continue;
      const at = new THREE.Vector3();
      const o = part.bone * 3;
      let foot: number | undefined;
      for (let next = info.children[part.bone]![0]; next !== undefined && rag.mask[next] === 1; next = info.children[next]![0]) {
        foot = next;
      }
      if (foot !== undefined) at.set(bind[foot * 3]! - bind[o]!, bind[foot * 3 + 1]! - bind[o + 1]!, bind[foot * 3 + 2]! - bind[o + 2]!);
      else {
        const to = defs[part.bone]!.hit?.to;
        if (to) at.set(to[0], to[1], to[2]);
      }
      this.feet.push({ part, at });
      low = Math.min(low, bind[o + 1]! + at.y);
    }
    this.standCom = this.feet.length > 0 ? Math.max(com / total - low, 0.1) : 1;
    const trunk = this.firstJoint();
    this.chest = trunk ? { part: trunk, at: trunk.com } : null;
  }

  /**
   * What the body's wounds leave each limb (`LimbStrength`). It eases in at `MuscleTuning.strengthRate`, or with `now` is there
   * on this frame: a body taken over with its wounds already on it.
   */
  strengthen(s: LimbStrength, now = false): void {
    for (const part of this.rag.parts) {
      const m = part.muscle;
      if (!m?.limb) continue;
      m.strengthTo = clamp(s[m.limb]);
      if (now) m.strength = m.strengthTo;
      else if (m.strength !== m.strengthTo) this.easing = true;
    }
  }

  /** The weakest leg's strength, and its side (1 is left), or 0 with both whole. */
  weakestLeg(): { strength: number; side: number } {
    const out = _weak;
    out.strength = 1;
    out.side = 0;
    for (const part of this.rag.parts) {
      const m = part.muscle!;
      if (m.role !== 'leg' || m.strength >= out.strength) continue;
      out.strength = m.strength;
      out.side = m.limb === 'legL' ? 1 : -1;
    }
    return out;
  }

  private easeStrength(dt: number): void {
    const k = 1 - Math.exp(-MuscleTuning.strengthRate * dt);
    let left = false;
    for (const part of this.rag.parts) {
      const m = part.muscle;
      if (!m || m.strength === m.strengthTo) continue;
      m.strength += (m.strengthTo - m.strength) * k;
      if (Math.abs(m.strengthTo - m.strength) < 1e-3) m.strength = m.strengthTo;
      else left = true;
    }
    this.easing = left;
  }

  /**
   * Rolls the whole body over about its trunk at `spin` rad/s, as one piece: a body on fire throwing its weight over. Called each
   * frame it pushes, it tops the trunk's roll up to `spin`, never down. Momentum, like `tip`, put on every part as the turn of a
   * rigid body rolling on the floor at `groundY`, so each part gets its share by its own mass and inertia, and the side it lies
   * on does not slide: turned about the trunk's own line, the floor stopped it dead in two frames. One kick a roll was not
   * enough either: the arm on the floor stops it. Signed: the sign is which way. `legs`: how much of it legs that are drawn up
   * take, which would swing over him.
   */
  roll(spin: number, groundY: number, legs = 1): void {
    const parts = this.rag.parts;
    const hips = parts[0]!;
    const chest = this.firstJoint();
    if (!chest) return;
    hips.body.translation(hips.p);
    chest.body.translation(chest.p);
    _axis.copy(chest.p).sub(hips.p).setY(0);
    if (_axis.lengthSq() < 1e-6) return;
    _axis.normalize();
    hips.body.angvel(hips.w);
    chest.body.angvel(chest.w);
    const now = (hips.w.dot(_axis) + chest.w.dot(_axis)) * 0.5;
    const add = spin > 0 ? Math.max(0, spin - now) : Math.min(0, spin - now);
    if (add === 0) return;
    _axis.multiplyScalar(add);
    _b.copy(chest.p).add(hips.p).multiplyScalar(0.5);
    _b.y = groundY;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]!;
      const body = part.body;
      body.translation(part.p);
      body.rotation(part.q);
      body.linvel(part.v);
      _a.copy(part.com).applyQuaternion(part.q).add(part.p).sub(_b);
      _a.y = clamp(_a.y, 0, 0.45);
      const share = part.muscle!.role === 'leg' ? legs : 1;
      _d.crossVectors(_axis, _a).multiplyScalar(share).add(part.v);
      body.setLinvel(_d, true);
      body.angvel(part.w);
      _vec.x = part.w.x + _axis.x * share;
      _vec.y = part.w.y + _axis.y * share;
      _vec.z = part.w.z + _axis.z * share;
      body.setAngvel(_vec, true);
    }
    this.rag.pushed = true;
    this.rag.invalidateVelocity();
  }

  /** The chain's gravity changed by `k`: a body killed in the air has landed. What each joint carries changes with it. */
  reweigh(k: number): void {
    for (const part of this.rag.parts) {
      const m = part.muscle;
      if (!m) continue;
      m.load *= k;
      m.stand *= k;
    }
  }

  private makeJoint(part: RagPart): JointMuscle {
    const { rng } = this;
    const t = MuscleTuning;
    const m = new JointMuscle();
    const def = this.rag.source.rig.bones[part.bone]!;
    const joint = def.joint;
    m.role = joint?.role ?? null;
    const left = this.rag.info.bind[part.bone * 3]! >= 0;
    m.limb = !part.parent ? null : m.role === 'leg' ? (left ? 'legL' : 'legR') : m.role === 'arm' ? (left ? 'armL' : 'armR') : m.role === 'head' ? 'neck' : 'trunk';
    m.pull = lerp(t.strengthMin, t.strengthMax, rng());
    if (part.hinge) {
      const ax = joint?.axis ?? [1, 0, 0];
      m.hingeAxis.set(ax[0], ax[1], ax[2]);
      // Rig limits are stated child-to-parent, hingeAngle reads parent-to-child.
      m.lo = -(joint?.max ?? 0);
      m.hi = -(joint?.min ?? 0);
    }
    const relax = def.relax;
    if (relax) {
      m.hasRelax = true;
      const spread = this.slump * lerp(1 - t.jointSpread, 1 + t.jointSpread, rng());
      if (part.hinge) {
        const angle = (relax[0] * m.hingeAxis.x + relax[1] * m.hingeAxis.y + relax[2] * m.hingeAxis.z) * spread;
        m.relaxAngle = clamp(angle + lerp(-t.jointOffset, t.jointOffset, rng()), m.lo, m.hi);
        m.relax.setFromAxisAngle(m.hingeAxis, m.relaxAngle);
      } else {
        _a.set(
          relax[0] * spread + lerp(-t.jointOffset, t.jointOffset, rng()),
          relax[1] * spread + lerp(-t.jointOffset, t.jointOffset, rng()),
          relax[2] * spread + lerp(-t.jointOffset, t.jointOffset, rng()),
        );
        fromRotationVector([_a.x, _a.y, _a.z], m.relax);
      }
    }
    return m;
  }

  /** Runs before every physics sub-step, after Rag has read rotations and spins into its parts. */
  step(dt: number): void {
    const { rag } = this;
    const parts = rag.parts;
    const { ligament } = this;
    // A fall of his own, or his last seconds, not the curl every resting body has.
    const tone = this.tone * (this.reflex?.throes || (this.reflex?.agony && this.reflex.phase === 'lying') || (this.reflex?.tumble && this.reflex.phase === 'fall') ? FallTuning.tone : 1);
    const drive = this.collapse;
    const seizing = this.seize !== null || this.reflex?.seize != null;
    for (let i = 0; i < parts.length; i++) {
      const c = parts[i]!;
      const p = c.parent;
      if (!p) continue;
      const m = c.muscle!;
      if (m.broken || c.fixed) continue;
      const q = _q.copy(p.q).conjugate().multiply(c.q);
      const rel = _rel.copy(c.w).sub(p.w);
      // Held where the animation has it (`firm`), it needs no tone, no ligament and less of its joint drive; held in full,
      // none of them, and nothing here is worked out.
      if (m.firm >= 1) continue;
      const free = (1 - m.drive) * (1 - m.firm);
      if (c.hinge) this.hinge(c, p, m, q, rel, ligament * free, tone * free, dt);
      else {
        // Never turn off ball-joint soft limits completely during seizure so joints cannot dislocate past cone/twist limits.
        const lig = seizing ? Math.max(ligament * 0.45, ligament * free) : ligament * free;
        this.ball(c, p, m, q, rel, lig, tone * free, dt);
      }
    }
    if (drive?.aimed && drive.firm > 0 && !drive.balancer && !drive.teleported) this.holdParts(drive, dt);
    if (this.seize) this.seize.step(rag, dt);
    else if (this.reflex?.seize) this.reflex.seize.step(rag, dt);
    if (this.twitch > 0) this.stepTwitch(dt);
    if (this.jolting > 0) this.stepJolts(dt);
    if (drive) {
      if (drive.balancer) {
        drive.balancer.stepForces(drive, dt);
      } else if (!drive.teleported) {
        this.holdHips(drive, dt);
        if (drive.stand) this.pinBody(drive, drive.stand, dt);
      }
    } else if (this.reflex) {
      if (this.reflex.lift.force > 0) this.lift(this.reflex.lift, dt);
      if (this.reflex.tumble && this.reflex.phase === 'fall') this.guideFall(this.reflex, this.reflex.tumble, dt);
      this.reflex.guideHands(dt);
    }
  }

  /**
   * Led and on its feet (stage 4b, the wobble fix): every part but the hips (the hold has them) is pulled toward where the
   * animation has it in the world, its centre of mass and its turn, at the speed the animation moves it, each by its own
   * mass and inertia, as far as it is `firm`. The targets all come from one pose, so they agree with the joints and the
   * parts do not fight each other through them: the joint drive alone, solved part by part, set the left arm of a Trooper
   * standing still chattering at 5 rad/s against an animation turning it at 1. A critically damped spring at
   * `StandTuning.holdRate`: what a hit or a blast gives the body is real and comes back over about its period, which is
   * the weight it carries. Pins with no reaction, as the hold on the hips and the feet are.
   */
  private holdParts(drive: CollapseDrive, dt: number): void {
    const parts = this.rag.parts;
    let w = StandTuning.holdRate;
    let z = StandTuning.holdDamping;
    const held = dt / (1 + 2 * z * w * dt + w * w * dt * dt);
    let scale = held;
    for (let i = 1; i < parts.length; i++) {
      const c = parts[i]!;
      const m = c.muscle!;
      const firm = m.firm;
      if (firm <= 0 || m.broken || !c.parent) continue;
      c.body.translation(c.p);
      c.body.linvel(c.v);
      // Its centre of mass, and where the animation has it.
      _d.copy(c.com).applyQuaternion(c.q).add(c.p);
      const at = drive.aimAt[i]!;
      const v = drive.aimV[i]!;
      if (m.loose > 0) {
        w = StandTuning.holdRate * (BetweenTuning.rate / StandTuning.holdRate) ** m.loose;
        z = lerp(StandTuning.holdDamping, BetweenTuning.damping, m.loose);
        scale = dt / (1 + 2 * z * w * dt + w * w * dt * dt);
      } else {
        w = StandTuning.holdRate;
        z = StandTuning.holdDamping;
        scale = held;
      }
      _vec.x = (w * w * (at.x - _d.x) - 2 * z * w * (c.v.x - v.x)) * scale * firm * c.mass;
      _vec.y = (w * w * (at.y - _d.y) - 2 * z * w * (c.v.y - v.y)) * scale * firm * c.mass;
      _vec.z = (w * w * (at.z - _d.z) - 2 * z * w * (c.v.z - v.z)) * scale * firm * c.mass;
      c.body.applyImpulse(_vec, true);
      // Its turn: multiply wanted Δω by the true world-space inertia tensor I_c = R * diag(1/invI) * R^T.
      const e = rotationBetween(c.q, drive.aimRot[i]!, _e);
      const aw = drive.aimW[i]!;
      _w.set(w * w * e.x - 2 * z * w * (c.w.x - aw.x), w * w * e.y - 2 * z * w * (c.w.y - aw.y), w * w * e.z - 2 * z * w * (c.w.z - aw.z)).multiplyScalar(scale * firm);
      if (_w.lengthSq() < 1e-14) continue;
      _r.copy(c.q).multiply(c.frame);
      _rInv.copy(_r).conjugate();
      _a.copy(_w).applyQuaternion(_rInv);
      _a.x = c.invI.x > 1e-8 ? _a.x / c.invI.x : 0;
      _a.y = c.invI.y > 1e-8 ? _a.y / c.invI.y : 0;
      _a.z = c.invI.z > 1e-8 ? _a.z / c.invI.z : 0;
      _a.applyQuaternion(_r);
      c.tau.add(_a);
    }
  }

  /**
   * Called with the share of the chain's weight the lift carried, every sub-step it carries any. For tests: it must never
   * be more than `ReflexTuning.assistMax`.
   */
  static onLift: ((share: number) => void) | null = null;

  /**
   * The lift under a body fighting its way up (`Reflex.lift`): vertical impulses at the hips and the chest toward the heights
   * of the frame it pushes for, full `band` metres below them and nothing at them, damped, and never more than `force`
   * between them. An explicit impulse with a cap, like the hold on the hips, and never a joint torque.
   */
  private lift(l: ReflexLift, dt: number): void {
    // The supporting surface may be removed between the last sample and this substep.
    if (l.base && (!l.base.isValid() || !l.base.isEnabled() || l.base.isSensor())) return;
    const hips = this.rag.parts[0]!;
    const chest = l.chest !== hips ? l.chest : null;
    const half = this.totalMass * 0.5;
    hips.body.translation(hips.p);
    const up = liftForce(hips, hips.p.y, l.hipsY, l, half);
    let top = 0;
    if (chest) {
      chest.body.translation(chest.p);
      _d.copy(l.chestAt).applyQuaternion(chest.q).add(chest.p);
      top = liftForce(chest, _d.y, l.chestY, l, half);
      if (l.across) _d.add(_a.set(l.across, 0, 0).applyQuaternion(chest.q));
    }
    const sum = up + top;
    if (sum <= 0) return;
    const k = (sum > l.force ? l.force / sum : 1) * dt;
    _vec.x = _vec.z = 0;
    _vec.y = up * k;
    if (_vec.y > 0) hips.body.applyImpulse(_vec, true);
    _vec.y = top * k;
    if (chest && _vec.y > 0) chest.body.applyImpulseAtPoint(_vec, _d, true);
    MuscleState.onLift?.((sum * k) / dt / (this.totalMass * WEIGHT * this.rag.gravity));
  }

  /**
   * A man going over his own way (`falls.ts`): what his legs would still carry of him, on everything over them alike so that no
   * joint feels it, never pulling him down; the turn of his trunk as one piece about his hips; and his travel. All of it soft,
   * and gone by the time he is down. Pins with no reaction, as the hold on the hips is.
   */
  private guideFall(reflex: Reflex, t: Tumble, dt: number): void {
    const w = t.weight * reflex.footing;
    if (w <= 0 || t.done) return;
    const s = FallTuning;
    const { rag } = this;
    const parts = rag.parts;
    const hips = parts[0]!;
    const chest = this.chest?.part ?? hips;
    const scale = rag.throwScale;
    const g = WEIGHT * rag.gravity;
    hips.body.translation(hips.p);
    hips.body.linvel(hips.v);
    const want = reflex.groundY + t.hips * reflex.stood;
    const up = clamp(s.hipRate * s.hipRate * (want - hips.p.y) - 2 * s.hipRate * (hips.v.y - t.sink * reflex.stood) + g, 0, s.liftMost * g) * w * dt;
    const go = (1 - Math.exp(-s.goRate * dt)) * w;
    const gx = (t.way.x * t.go * scale - (hips.v.x + chest.v.x) * 0.5) * go;
    const gz = (t.way.z * t.go * scale - (hips.v.z + chest.v.z) * 0.5) * go;
    // Critically damped toward where the trunk should be turned, at the speed the fall turns it.
    const e = rotationBetween(hips.q, t.aim, _e);
    t.behind = e.length();
    _w.set(hips.w.x + chest.w.x, hips.w.y + chest.w.y, hips.w.z + chest.w.z).multiplyScalar(-0.5).add(t.spin).multiplyScalar(2 * s.turnRate).addScaledVector(e, s.turnRate * s.turnRate);
    _w.clampLength(0, s.turnMost).multiplyScalar(w * dt);
    _b.copy(hips.p);
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]!;
      const leg = part.muscle!.role === 'leg';
      const role = part.muscle!.role;
      const share = leg ? t.legs : 1;
      // An arm comes along on its joint: turned with the trunk, what holds the trunk against its weight lifts it instead.
      const turn = role === 'arm' ? s.armTurn : share;
      const body = part.body;
      body.translation(part.p);
      body.linvel(part.v);
      _a.copy(part.com).applyQuaternion(part.q).add(part.p).sub(_b);
      _d.crossVectors(_w, _a).multiplyScalar(turn).add(part.v);
      _d.x += gx * share;
      _d.z += gz * share;
      // Head over heels his legs are over him, and have nothing to stand on either.
      if (!leg || t.legs >= 1) _d.y += up;
      body.setLinvel(_d, true);
      _vec.x = part.w.x + _w.x * turn;
      _vec.y = part.w.y + _w.y * turn;
      _vec.z = part.w.z + _w.z * turn;
      body.setAngvel(_vec, true);
      part.w.set(_vec.x, _vec.y, _vec.z);
    }
    rag.pushed = true;
  }

  private hinge(c: RagPart, p: RagPart, m: JointMuscle, q: THREE.Quaternion, rel: THREE.Vector3, ligament: number, tone: number, dt: number): void {
    const t = MuscleTuning;
    const h = m.hingeAxis;
    const mid = 0.5 * (m.lo + m.hi);
    let angle = 2 * Math.atan2(q.x * h.x + q.y * h.y + q.z * h.z, q.w);
    if (angle > Math.PI) angle -= Math.PI * 2;
    else if (angle < -Math.PI) angle += Math.PI * 2;
    let dAngle = angle - mid;
    if (dAngle > Math.PI) dAngle -= Math.PI * 2;
    else if (dAngle < -Math.PI) dAngle += Math.PI * 2;
    angle = mid + dAngle;
    const axis = _axis.copy(h).applyQuaternion(p.q);
    const speed = rel.dot(axis);
    if (ligament > 0) {
      const zone = Math.min(t.limitZone, (m.hi - m.lo) * t.limitZoneShare);
      if (angle < m.lo + zone) resist(c, p, axis, -1, speed, m.lo + zone - angle, zone, dt, ligament, this.hold, this.elastic, this.passiveTone);
      else if (angle > m.hi - zone) resist(c, p, axis, 1, speed, angle - m.hi + zone, zone, dt, ligament, this.hold, this.elastic, this.passiveTone);
    }
    if (tone > 0 && m.hasRelax) {
      const k = t.neutralRate * t.neutralRate * m.inertia * m.pull;
      const cap = t.neutralCap * m.load * m.pull;
      const impulse = clamp(k * (m.relaxAngle - angle), -cap, cap) * tone * dt;
      c.tau.addScaledVector(axis, impulse);
      p.tau.addScaledVector(axis, -impulse);
    }
    if (m.drive > 0) {
      const pose = m.pose;
      let target = 2 * Math.atan2(pose.x * h.x + pose.y * h.y + pose.z * h.z, pose.w);
      if (target > Math.PI) target -= Math.PI * 2;
      else if (target < -Math.PI) target += Math.PI * 2;
      let dTarget = target - mid;
      if (dTarget > Math.PI) dTarget -= Math.PI * 2;
      else if (dTarget < -Math.PI) dTarget += Math.PI * 2;
      target = mid + dTarget;
      const k = this.stiffness(m);
      const d = 2 * t.driveDamping * Math.sqrt(k * m.inertia);
      const back = 1 - this.support;
      const free = invInertia(c, axis) + back * invInertia(p, axis);
      const want = this.follow > 0 ? this.follow * m.poseW.dot(h) : 0;
      const impulse = ((1 - m.firm) * t.driveRelax * (k * (target - angle) - d * (speed - want)) * dt) / (1 + (d * dt + k * dt * dt) * free);
      c.tau.addScaledVector(axis, impulse);
      p.tau.addScaledVector(axis, -impulse * back);
    }
  }

  private ball(c: RagPart, p: RagPart, m: JointMuscle, q: THREE.Quaternion, rel: THREE.Vector3, ligament: number, tone: number, dt: number): void {
    const t = MuscleTuning;
    if (ligament > 0) {
      splitSwing(q, c.axis);
      const st = swingTwist;
      const angle = st.angle;
      const twist = st.twist;
      if (st.hasSwing) {
        const reach = swingReach(c, st.x, st.z);
        const zone = Math.min(m.role === 'arm' ? t.shoulderZone : t.limitZone, reach * t.limitZoneShare);
        const depth = angle - reach + zone;
        if (depth > 0) {
          const axis = _axis.set(st.x, st.y, st.z).applyQuaternion(p.q);
          resist(c, p, axis, 1, rel.dot(axis), depth, zone, dt, ligament, this.hold, this.elastic, this.passiveTone);
        }
      }
      const weight = 1 - smoothstep(t.twistFadeStart, t.twistFadeEnd, angle);
      const zone = Math.min(t.limitZone, c.twist * t.limitZoneShare);
      const depth = Math.abs(twist) - c.twist + zone;
      if (depth > 0 && weight > 0) {
        // q = swing * twist, so twist acts about c.axis in the child's frame (world axis = c.q * c.axis).
        const axis = _axis.copy(c.axis).applyQuaternion(c.q);
        const sign = twist < 0 ? -1 : 1;
        resist(c, p, axis, sign, rel.dot(axis), depth, zone, dt, ligament * weight, this.hold, this.elastic, this.passiveTone);
      }
    }
    if (tone > 0 && m.hasRelax) {
      const e = rotationBetween(q, m.relax, _e);
      const angle = e.length();
      if (angle > 1e-4) {
        const k = t.neutralRate * t.neutralRate * m.inertia * m.pull;
        const size = Math.min(k * angle, t.neutralCap * m.load * m.pull) * tone * dt;
        const axis = e.multiplyScalar(1 / angle).applyQuaternion(p.q);
        c.tau.addScaledVector(axis, size);
        p.tau.addScaledVector(axis, -size);
      }
    }
    if (m.drive > 0) {
      const e = rotationBetween(q, m.pose, _e).applyQuaternion(p.q);
      // A burst can turn the hips out from under the chest. Resist that turn in world space while
      // the legs give way. Only the spine answers, with no upward force or change to the fall clock.
      const drive = this.collapse;
      const brace = m.role === 'spine' && drive ? drive.brace : 0;
      if (drive && brace > 0) e.lerp(rotationBetween(c.q, _r.copy(drive.hipsRot).multiply(m.pose), _a), brace);
      const k = this.stiffness(m) * (1 + t.burstStiffness * brace);
      const d = 2 * t.driveDamping * Math.sqrt(k * m.inertia);
      // While the hips are held the hold takes the reaction, so every body answers to one controller. As support
      // fades the reaction lands on the parent, and what is left are true joint torques carrying real weight.
      const back = 1 - this.support;
      // Led, damped toward how fast the animation turns the joint (`poseW`), as the hold is toward how fast it moves the hips.
      if (this.follow > 0) {
        _w.copy(m.poseW).applyQuaternion(p.q).multiplyScalar(this.follow);
        _relLoc.copy(rel).sub(_w);
      } else {
        _relLoc.copy(rel);
      }
      if (brace > 0) _relLoc.lerp(c.w, brace);
      // Solve implicitly in c's principal inertia frame R = c.q * c.frame so thin twist axes never blow up.
      _r.copy(c.q).multiply(c.frame);
      _rInv.copy(_r).conjugate();
      _eLoc.copy(e).applyQuaternion(_rInv);
      _relLoc.applyQuaternion(_rInv);
      const num = (1 - m.firm) * t.driveRelax * dt;
      const gain = d * dt + k * dt * dt;
      let fx = c.invI.x;
      let fy = c.invI.y;
      let fz = c.invI.z;
      if (back > 0) {
        fx += back * invInertia(p, _u.set(1, 0, 0).applyQuaternion(_r));
        fy += back * invInertia(p, _u.set(0, 1, 0).applyQuaternion(_r));
        fz += back * invInertia(p, _u.set(0, 0, 1).applyQuaternion(_r));
      }
      _a.set(
        (k * _eLoc.x - d * _relLoc.x) * (num / (1 + gain * fx)),
        (k * _eLoc.y - d * _relLoc.y) * (num / (1 + gain * fy)),
        (k * _eLoc.z - d * _relLoc.z) * (num / (1 + gain * fz)),
      ).applyQuaternion(_r);
      c.tau.x += _a.x;
      c.tau.y += _a.y;
      c.tau.z += _a.z;
      p.tau.x -= _a.x * back;
      p.tau.y -= _a.y * back;
      p.tau.z -= _a.z * back;
    }
  }

  private stiffness(m: JointMuscle): number {
    return (m.drive * m.gain * m.stand) / MuscleTuning.driveDroop;
  }

  /** Once a frame. Tone and ligaments change slowly, and jointless bones have no physics to keep up with. */
  advance(dt: number, bones: readonly THREE.Bone[]): void {
    this.syncGravity();
    const t = MuscleTuning;
    const { rag } = this;
    if (this.easing) this.easeStrength(dt);
    this.hold = Math.min(1, rag.age / t.limitRise);
    this.ligament = 1 - smoothstep(t.limitLetGoStart, t.limitLetGoEnd, rag.quiet);
    this.elastic = smoothstep(t.limitElasticLow, t.limitElasticHigh, rag.speed);
    if (this.collapse || (this.reflex?.dying === -1 && !this.reflex.throes)) return;
    if (this.reflex?.throes) return;
    if (!this.weightless || this.limp < t.toneHold) this.limp += dt;
    const fade = smoothstep(0, t.toneRise, this.limp) * (1 - smoothstep(t.toneHold, t.toneHold + t.toneFade, this.limp));
    this.tone = rag.slack ? 0 : fade;
    if (fade <= 0 || this.seizing) return;
    const k = 1 - Math.exp(-t.mergedRate * fade * dt);
    for (let i = 0; i < this.merged.length; i++) {
      const j = this.merged[i]!;
      bones[j.bone]!.quaternion.slerp(j.rest, k);
    }
  }

  /** A corpse shot awake moves, but it has no tone left to settle with. */
  spend(): void {
    this.limp = Infinity;
    this.tone = 0;
    this.twitch = 0;
    this.seize?.abort(this.rag);
    this.seize = null;
    // A fresh chain: wherever the corpse lay is where it starts, even past a limit.
    this.hold = 0;
    this.ligament = 1;
  }

  /** The chain has left the world. */
  stop(): void {
    this.unhold();
    this.collapse = null;
    this.reflex = null;
    this.twitch = 0;
    this.seize = null;
    this.jolting = 0;
    for (const j of this.jolts) j.left = 0;
  }

  // -------------------------------------------------------------------------------------------
  // Rotational impact
  // -------------------------------------------------------------------------------------------

  /**
   * Throws the limbs as well as the torso. `dir` is the way the hit pushes. A blast in front of a body sends its
   * arms back with the blast and its legs forward, because the feet were resisting while the torso moved.
   */
  kick(dir: THREE.Vector3, hit: number): void {
    if (hit <= 0 || !Number.isFinite(hit + dir.x + dir.y + dir.z)) return;
    const { rag, rng } = this;
    const t = MuscleTuning;
    const parts = rag.parts;
    // A frozen corpse has given up its bodies, and a blast can still reach it.
    if (parts.length === 0) return;
    // Slower under less gravity, by the same share as a throw, so the limbs land as far apart.
    const strength = hit * rag.throwScale;
    rag.pushed = true;
    rag.invalidateVelocity();
    const first = parts[0]!;
    first.body.rotation(first.q);
    // Up along the body, not the world: a hit from above still throws the limbs of someone lying down.
    const up = _b.set(0, 1, 0).applyQuaternion(first.q);
    const axis = _axis.crossVectors(dir, up);
    if (axis.lengthSq() < 0.02) axis.set(rng() - 0.5, 0, rng() - 0.5).cross(up);
    axis.normalize();
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]!;
      const role = part.muscle!.role;
      if (!part.parent) {
        // A loose limb has no torso to be thrown from, so it simply tumbles.
        if (rag.build.chainRoot !== 0) {
          _a.set(rng() - 0.5, rng() - 0.5, rng() - 0.5).normalize().multiplyScalar(t.limbSpin * strength * lerp(t.spinMin, t.spinMax, rng()));
          part.body.translation(part.p);
          this.spinLimb(part, _a, part.p);
        }
        continue;
      }
      // Hinges and fixed stand-in joints ride along with the joint above them.
      if (role === null || role === 'spine' || part.hinge || part.fixed) continue;
      const side = role === 'leg' ? -1 : 1;
      const spin = (role === 'arm' ? t.armSpin : role === 'leg' ? t.legSpin : t.headSpin) * strength * side * lerp(t.spinMin, t.spinMax, rng());
      const off = Math.abs(spin) * t.spinOffAxis;
      _a.copy(axis).multiplyScalar(spin);
      _a.x += (rng() - 0.5) * 2 * off;
      _a.y += (rng() - 0.5) * 2 * off;
      _a.z += (rng() - 0.5) * 2 * off;
      part.body.translation(part.p);
      this.spinLimb(part, _a, part.p);
    }
  }

  /**
   * Turns a limb about `pivot` as one piece. Spun alone, its top half would leave the rest behind: the elbow whips
   * round at twice the speed, hits its stop and drags the arm back the way it came. Each body also takes the speed
   * its centre of mass needs, because pure torque would turn it about that centre and the joint would fight it.
   */
  private spinLimb(top: RagPart, w: THREE.Vector3, pivot: THREE.Vector3): void {
    const { rag, rng } = this;
    const t = MuscleTuning;
    const wMag = w.length();
    if (wMag <= 1e-6) return;
    _u.copy(w).divideScalar(wMag);
    const px = pivot.x;
    const py = pivot.y;
    const pz = pivot.z;
    const parts = rag.parts;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]!;
      if (!isBelow(part, top)) continue;
      // The far end lags a little, which bends the joint between. It never snaps it straight.
      const share = part === top ? 1 : 1 - lerp(t.lagMin, t.lagMax, rng());
      part.body.translation(part.p);
      part.body.rotation(part.q);
      _e.copy(part.com).applyQuaternion(part.q).add(part.p);
      _e.x -= px;
      _e.y -= py;
      _e.z -= pz;
      _e.crossVectors(w, _e);
      _vec.x = _e.x * part.mass * share;
      _vec.y = _e.y * part.mass * share;
      _vec.z = _e.z * part.mass * share;
      part.body.applyImpulse(_vec, true);
      const inertia = share / Math.max(invInertia(part, _u), 1e-4);
      _vec.x = w.x * inertia;
      _vec.y = w.y * inertia;
      _vec.z = w.z * inertia;
      part.body.applyTorqueImpulse(_vec, true);
    }
  }

  // -------------------------------------------------------------------------------------------
  // Collapse
  // -------------------------------------------------------------------------------------------

  /** True if this chain has legs to stand on. Anything else just drops. */
  canStand(): boolean {
    for (const part of this.rag.parts) if (part.muscle!.role === 'leg') return true;
    return false;
  }

  startCollapse(drive: CollapseDrive): void {
    drive.weakLeg = drive.shotLeg || (this.rng() < 0.5 ? 1 : -1);
    this.collapse = drive;
    this.limp = 0;
    this.tone = 1;
    if (drive.alive) {
      const b = this.balance;
      b.err = b.tilt = b.gap = b.at = 0;
      b.height = 1;
      b.lost = null;
      b.speed.copy(drive.drift);
    }
    if (drive.balancer) {
      drive.support = drive.stand ? drive.stand.support : drive.cap;
      drive.balancer.update(drive, 0);
    } else {
      const firstAim = !drive.aimed;
      this.updateSupportAndFirm(drive, firstAim);
      this.readPose(drive, 0);
      this.applyStrengths(drive, firstAim);
    }
  }

  /** Forward an impact to the active DynamicBalancer for localized muscle shock, knee buckle, gut curl, and wound clutch. */
  onBalancerHit(bone: number, point: THREE.Vector3, dir: THREE.Vector3, dv: number, region?: string): void {
    const drive = this.collapse;
    const bal = drive?.balancer;
    if (!drive || !bal) return;
    bal.onHit(bone, point, dir, dv, region);
    if (bal.age === 0 || (!drive.alive && bal.dyingAge === 0)) bal.reupdate(drive);
  }

  /**
   * A living body on its feet on its muscles has been killed (the gore update's R4): the drive it stood on becomes a death's,
   * over `seconds`. Nothing is built and nothing zeroed: the same chain, the same joint targets from the same animator. The
   * hold under its hips is never stronger than its balance had left it (`CollapseDrive.cap`), so nothing grips harder for
   * dying, and its clock starts half way to where a death's hold begins to go: the head is already going, the arms next, and
   * it has most of `seconds` on its feet. Mapped to where a death's hold is as weak as the hold it had, a body with three
   * quarters of its balance was on the floor 0.35 s after the kill, which is a drop. False for a body not on its feet.
   */
  dieOnFeet(seconds: number): boolean {
    const drive = this.collapse;
    if (!drive?.alive) return false;
    const held = clamp(drive.support);
    drive.handSupport?.offFeet();
    drive.alive = false;
    drive.stand = null;
    drive.stance = undefined;
    drive.pinned = false;
    drive.aimed = false;
    drive.firm = 0;
    drive.floor.fill(0);
    drive.floorTo.fill(0);
    drive.aimFloor.length = 0;
    this.unhold();
    drive.pace = 1;
    drive.duration = seconds;
    drive.cap = held;
    drive.time = seconds * MuscleTuning.supportFade[0] * 0.5;
    // It was waiting to take a living body's fall. There is none now.
    this.reflex = null;
    if (drive.balancer) {
      drive.support = Math.min(drive.cap, fade(MuscleTuning.supportFade, drive.time / drive.duration, 0));
      drive.balancer.update(drive, 0);
    } else {
      this.sampleStrengths(drive);
    }
    return true;
  }

  /**
   * A body catching its balance takes a hit it will not catch (a fall, on a led body): its stand becomes a stumble that can
   * only end on the floor, over `seconds`, on the same chain. The hold is never stronger than its balance had left it.
   * False for a body that was not catching its balance.
   */
  failStand(seconds: number): boolean {
    const drive = this.collapse;
    if (!drive?.alive || !drive.stand) return false;
    drive.cap = clamp(drive.support, 0.3, 1);
    drive.handSupport?.offFeet();
    drive.stand = null;
    drive.stance = undefined;
    drive.pinned = false;
    drive.aimed = false;
    drive.firm = 0;
    drive.floor.fill(0);
    drive.floorTo.fill(0);
    drive.aimFloor.length = 0;
    this.unhold();
    drive.time = 0;
    drive.duration = seconds;
    this.sampleStrengths(drive);
    return true;
  }

  /** Something hit a body that was going down anyway. It stops trying. */
  dropNow(): void {
    if (this.collapse) this.collapse.pace = MuscleTuning.dropPace;
  }

  /**
   * The same for a hit of this strength, 0..1. Bullets must not end a collapse, or a body under fire goes down faster the
   * more it is shot, and there is nothing left to see. They jolt it, and it goes on dying at the rate it was.
   */
  struck(strength: number): void {
    const t = MuscleTuning;
    const c = this.collapse;
    if (c) c.pace = Math.max(c.pace, lerp(1, t.dropPace, smoothstep(t.dropFrom, t.dropFull, strength)));
  }

  /** Alive, and from now on working out its own pose. */
  startReflex(reflex: Reflex): void {
    this.reflex = reflex;
    this.limp = 0;
    this.tone = 1;
  }

  /** Runs once a frame, after Rag.measure. */
  sampleReflex(dt: number): void {
    const r = this.reflex;
    if (!r) return;
    // A living body still on its feet follows its stumble, and the Reflex waits until it loses them.
    const drive = this.collapse;
    if (drive) {
      if (!drive.alive || dt <= 0) return;
      const lost = this.readBalance(drive, dt);
      if (!lost) return;
      this.fallOver(drive, lost);
    }
    const spent = r.throes !== null;
    r.sample(dt);
    if (spent) this.finished = true;
    if (r.dying !== 0) return;
    this.letGo();
    // Already at full tone: it must not dip and rise again as the drive lets go. After his last seconds there is none.
    this.limp = this.finished ? MuscleTuning.toneHold + MuscleTuning.toneFade : MuscleTuning.toneRise;
  }

  /**
   * Where a stumbling body's weight is heading against where its feet are, read once a frame from what `Rag.drive` and
   * `Rag.measure` have just read. Returns what has cost it its feet, or null while it is still on them.
   */
  private readBalance(drive: CollapseDrive, dt: number): BalanceLost | null {
    const t = MuscleTuning;
    const s = StandTuning;
    const stand = drive.stand;
    const { rag, balance, feet } = this;
    const parts = rag.parts;
    const balancer = drive.balancer;
    if (balancer) {
      balance.speed.copy(balancer.comVel);
      if (!stand && drive.time >= drive.duration) return 'clock';
      if (drive.anim.prone) return 'prone';
      if (balancer.legs.length === 0) return 'sunk';
      const scale = balancer.scale;
      const h = Math.max(balancer.com.y - balancer.groundY, 0.05);
      // True physical capture-point error relative to physical feet midpoint, normalized by stride reach.
      const cpErr = Math.hypot(balancer.capturePoint.x - balancer.feetMid.x, balancer.capturePoint.z - balancer.feetMid.z);
      balance.err = cpErr / ((stand ? s.stepReach : t.stepReach) * scale);
      balance.height = h / this.standCom;
      const chest = balancer.spine ?? parts[0]!;
      _a.set(0, 1, 0).applyQuaternion(chest.q);
      balance.tilt = Math.acos(clamp(_a.y, -1, 1));
      balance.gap = Math.hypot(parts[0]!.p.x - balancer.feetMid.x, parts[0]!.p.z - balancer.feetMid.z);
      if (!stand || dt <= s.slowFrame) {
        // Plunged off a ledge or knocked airborne downward.
        if (balancer.groundedCount === 0 && balancer.comVel.y < -1.8) return 'sunk';
        // Give the first catch step (or a fresh mid-stance impact) a reaction launch window before declaring momentum unrecoverable.
        const launchWindow = stand ? 0.08 : 0.22;
        const inGrace = drive.time < launchWindow || balancer.hitGrace > 0;
        const momentumLimit = (stand ? s.giveUp : t.balanceLost * 0.86) * (inGrace ? 1.65 : 1);
        if (drive.time > 0.02 && balance.err > momentumLimit) return 'momentum';
        if (!inGrace && balance.tilt > (stand ? s.abortTilt : t.tiltLost)) return 'tilt';
        if (balance.height < t.sunkLost) return 'sunk';
      }
      if (!stand) return null;
      if (stand.support < s.spent || stand.steps > s.maxSteps) return 'spent';
      const still = Math.hypot(balance.speed.x, balance.speed.z) < s.stableSpeed
        && chest.w.length() < s.stableSpin
        && stand.balance(balance.err) > s.stableBalance
        && balance.tilt < 0.38
        && balancer.groundedCount >= 2
        && balancer.swingLeg < 0;
      stand.still = still ? stand.still + dt : 0;
      const late = drive.time >= drive.duration;
      if (late && !still) return 'clock';
      if (late || (stand.still >= s.stableHold && drive.time > s.minStand)) stand.caught = true;
      return null;
    }

    let x = 0;
    let y = 0;
    let z = 0;
    let vx = 0;
    let vy = 0;
    let vz = 0;
    let mass = 0;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]!;
      _a.copy(part.com).applyQuaternion(part.q).add(part.p);
      x += _a.x * part.mass;
      y += _a.y * part.mass;
      z += _a.z * part.mass;
      vx += part.v.x * part.mass;
      vy += part.v.y * part.mass;
      vz += part.v.z * part.mass;
      mass += part.mass;
    }
    x /= mass;
    y /= mass;
    z /= mass;
    balance.speed.set(vx / mass, vy / mass, vz / mass);
    // One catching itself may be at rest when its time is up, which is read below.
    if (!stand && drive.time >= drive.duration) return 'clock';
    // Told to stay on the floor while it stumbled (a wound, `setPosture`): the animation under it is lying down.
    if (drive.anim.prone) return 'prone';
    if (feet.length === 0) return 'sunk';
    let fx = 0;
    let fz = 0;
    let low = Infinity;
    for (let i = 0; i < feet.length; i++) {
      const f = feet[i]!;
      _a.copy(f.at).applyQuaternion(f.part.q).add(f.part.p);
      fx += _a.x;
      fz += _a.z;
      low = Math.min(low, _a.y);
    }
    fx /= feet.length;
    fz /= feet.length;
    const scale = rag.source.rig.height / HUMAN_HEIGHT;
    const h = Math.max(y - low, 0.05);
    // The time a body this tall takes to tip, under the gravity it falls at. The catch steps carry it at the drift for as long
    // as the legs taking them work, so what they cannot catch is the speed it has over that share of it. Read against the
    // feet alone, a body reeling at 4 m/s had lost it on its first frame, before a single step; with the whole drift taken
    // off, it never lost it to momentum at all, only by leaning over.
    let legs = 0;
    let legL = 1, legR = 1;
    let n = 0;
    for (let i = 0; i < parts.length; i++) {
      const m = parts[i]!.muscle!;
      if (m.role !== 'leg') continue;
      legs += m.drive;
      if (m.limb === 'legL') legL = Math.min(legL, m.strength);
      else legR = Math.min(legR, m.strength);
      n++;
    }
    // Led, the drift is where its owner is walking it, which the pins carry in full: only what it has on top of that is
    // momentum to catch.
    const led = stand?.led === true;
    const told = led && stand!.told;
    const carried = led ? 1 : n > 0 ? legs / n : 0;
    const tip = Math.sqrt(h / (WEIGHT * rag.gravity));
    const ox = (balance.speed.x - drive.drift.x * carried) * tip;
    const oz = (balance.speed.z - drive.drift.z * carried) * tip;
    // The line between the ankles is still the basis for projecting the
    // capture point. Move the support under it toward the loaded sole only
    // while correcting a hit. Keep the regular gait and guests untouched.
    const adjusting = drive.anim.adjustingFooting;
    const lead = drive.anim.catchingStep;
    const responding = drive.stance && (drive.stance.active || stand?.reeling) && dt <= s.slowFrame;
    let load: FootLoad | undefined;
    if (Recovery.feet && feet.length === 2 && !told && !drive.teleported && dt <= s.slowFrame &&
        (responding || adjusting || lead || stand?.reeling) && humanChain(rag.source.rig)) {
      load = drive.footLoad ??= new FootLoad();
      load.sample(rag, fx, fz, dt);
      if (lead) {
        const l = load.L.force > 0.008, r = load.R.force > 0.008;
        drive.anim.stepLoaded?.(lead > 0 ? l : r, lead > 0 ? r : l);
      }
    } else drive.footLoad = undefined;
    if (responding && drive.stance && feet.length === 2 && !drive.teleported) {
      const dx = x + ox - fx, dz = z + oz - fz;
      const left = load ? lerp(0.5, load.left, load.confidence) : 0.5;
      if (drive.stance.active) {
        const palm = drive.handSupport;
        const bearing = palm?.phase === 'hold' ? Math.min(1, palm.pressure * 5) : 0;
        drive.stance.measure(dx, dz, left, load?.confidence ?? 1, legL, legR, bearing, dt);
      }
      // Solver sample N informs the next animation update. No extra physics pass.
      drive.anim.predictBalance?.(dx, dz, balance.speed.x - drive.drift.x, balance.speed.z - drive.drift.z, left, dt);
    }
    if (feet.length === 2 && adjusting) {
      const side = feet[1]!.part.muscle!.limb === 'legL' ? 2 : -2;
      const dx = (_a.x - fx) * side, dz = (_a.z - fz) * side;
      const span = Math.max(dx * dx + dz * dz, 0.01 * scale * scale);
      const share = clamp(0.5 + ((x + ox - fx) * dx + (z + oz - fz) * dz) / span);
      drive.anim.weightOnLeft?.(share, (x + ox - fx - (load?.dx ?? 0)) / rag.info.rig.height,
        (z + oz - fz - (load?.dz ?? 0)) / rag.info.rig.height, load?.left, load?.confidence);
    }
    if (load) {
      fx += load.dx;
      fz += load.dz;
    }
    balance.err = Math.hypot(x + ox - fx, z + oz - fz) / ((stand ? s.stepReach : t.stepReach) * scale);
    balance.height = h / this.standCom;
    // Off the chest its stumble asks for, not off upright: a hard stumble leans the animated chest 0.7 to 0.86 rad by itself in
    // its first fifth of a second, and read off upright that ended it before its first step.
    const chest = this.firstJoint() ?? parts[0]!;
    // The animation's chest in the world: down the chain from the hips, joint target by joint target.
    _q.identity();
    for (let p: RagPart | null = chest; p?.parent; p = p.parent) _q.premultiply(p.muscle!.pose);
    _q.premultiply(drive.hipsRot);
    _a.set(0, 1, 0).applyQuaternion(_q);
    balance.tilt = Math.acos(clamp(_b.set(0, 1, 0).applyQuaternion(chest.q).dot(_a), -1, 1));
    // Catching itself, its upper body is loose from the hit on purpose, and a round turns the chest about its own joint by more
    // than `abortTilt` for a few frames without the body leaning at all. So its lean is the line from its hips to the middle
    // of its chest, against the animation's.
    if (stand && this.chest && drive.pinned) {
      _a.copy(drive.pinAt[feet.length]!).sub(drive.hipsAt);
      _b.copy(this.chest.at).applyQuaternion(chest.q).add(chest.p).sub(parts[0]!.p);
      balance.tilt = _a.angleTo(_b);
    }
    balance.gap = parts[0]!.p.distanceTo(drive.hipsAt);
    const own = drive.legs?.carrying ? drive.legs.walk : null;
    if (own) {
      // On his own legs he goes over when they cannot reach or cannot hold him, and for nothing else but being torn off them.
      balance.err = Math.hypot(own.offX, own.offZ) / (s.stepReach * scale);
      if (own.lost && !told) return own.lost;
    }
    // Catching itself, not on a frame that ran long: the animation has moved on by all of it and physics by four steps at
    // most, and a body that might have caught itself would be read as left behind. Six at once all went over on one hitch.
    if (!stand || dt <= s.slowFrame) {
      // A co-op guest's led copy loses its feet on the host's word alone (`Stand.told`), unless its legs have gone.
      if (!told) {
        // Led and out of any stagger (stage 4b), its weight off its feet is its animation's (a lunge, a stop at a run, a
        // shove from the crowd it walks in) and the hold and pins carry it: what fells it is its hips or chest leaving the
        // animation's, below, or its strength spent.
        if (balance.err > (stand ? s.giveUp : t.balanceLost) && !own && !(led && !stand!.reeling && DevFlags.alwaysOn)) return 'momentum';
        if (balance.tilt > (stand ? s.abortTilt * stand.roam : t.tiltLost)) return 'tilt';
        // Led, the hips leaving the animation's drain its strength first (`Stand.advance`, the 0.3 m rule).
        if (balance.gap > (led ? s.gapLost * stand!.roam : stand ? s.knockOut : t.hipGapLost) * scale) return 'hips';
      }
      // Led and where its animation has it, a low body is the animation's own crouch (a Husk's lunge), not its legs gone.
      if (balance.height < t.sunkLost && !(led && DevFlags.alwaysOn && balance.gap < s.knockOut * (stand?.roam ?? 1) * scale)) return 'sunk';
    }
    if (!stand) return null;
    if (stand.support < s.spent && !told && !own) return 'spent';
    // Caught: at rest, over its feet and where its animation is, for long enough that it is not just the top of a sway.
    // Led, at rest is against where its owner is walking it.
    const over = Math.hypot(balance.speed.x - (led ? drive.drift.x : 0), balance.speed.z - (led ? drive.drift.z : 0)) < s.stableSpeed
      && stand.balance(balance.err) > s.stableBalance && balance.gap < s.stableGap * scale;
    if (led) {
      // No clock: it is on its muscles for as long as it is loosened. Reeling, it may still run out of catch steps.
      if (stand.reeling) {
        stand.calm = 0;
        return stand.steps > s.maxSteps && !over && !told && !own ? 'spent' : null;
      }
      const calm = stand.support >= s.calmStrength && stand.since >= s.regainAfter && balance.gap < s.stableGap * scale && balance.tilt < s.calmTilt
        && Math.hypot(balance.speed.x - drive.drift.x, balance.speed.z - drive.drift.z) < s.calmSpeed && (stand.between?.level ?? 0) < 0.04;
      stand.calm = calm ? stand.calm + dt : 0;
      // Strength back to full and calm: handed back to plain animation, mid-stride (`Gore.handStanding`).
      if (stand.calm >= s.stableHold && !stand.keep) stand.caught = true;
      return null;
    }
    if (stand.steps > s.maxSteps) {
      // Out of steps. Still going, it has not caught itself. Already over its feet and slow, that last footfall was the
      // animation settling it after the catch: on the Test Range a hard stagger stood balanced 15 frames, its chest still
      // turning with its arms, and went over from a standstill when the settling foot came down (gore.md, "On its feet").
      if (!over) return 'spent';
      stand.caught = true;
      return null;
    }
    const still = over && chest.w.length() < s.stableSpin;
    stand.still = still ? stand.still + dt : 0;
    const late = drive.time >= drive.duration;
    if (late && !still) return 'clock';
    if (late || (stand.still >= s.stableHold && drive.time > s.minStand)) stand.caught = true;
    return null;
  }

  /**
   * A living body's stumble ends: its feet are no longer under it. The `Reflex` takes the same chain on from where it is, every
   * muscle at the strength the stumble left it, and falls the way its weight was going. Nothing is zeroed and nothing is
   * built: there is no switch to see.
   */
  private fallOver(drive: CollapseDrive, lost: BalanceLost, tell = true): void {
    drive.handSupport?.offFeet();
    const parts = this.rag.parts;
    const g = this.rag.gravity;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]!;
      const m = part.muscle!;
      m.gain = 1;
      if (!part.parent || !tell || !this.reflex) m.drive = 0;
      // Restore full gravity on every part (including arms and head) so nothing stays weightless if no Reflex overwrites it.
      part.body.setGravityScale(g, false);
    }
    this.unhold();
    this.collapse = null;
    this.balance.lost = lost;
    this.balance.at = drive.time / drive.duration;
    if (tell) this.reflex?.offFeet(this.balance.speed, lost === 'thrown');
  }

  /**
   * A body on its feet on its muscles is knocked off them by a hit (a led body, `Gore.strikeLed`): what held it goes now, and
   * the caller gives it the `Reflex` of a fresh knockdown, so the one that was waiting is told nothing. False for a body that
   * was not on its feet.
   */
  endStand(why: BalanceLost): boolean {
    const drive = this.collapse;
    if (!drive?.alive) return false;
    this.fallOver(drive, why, false);
    return true;
  }

  /**
   * Takes a stumbling body off its feet now, whatever its balance: it has lost a limb, a blast has thrown it, or it has died
   * on the way, which carries on from where the body is. False, and nothing done, for a body that is not stumbling.
   */
  loseFooting(why: BalanceLost): boolean {
    const drive = this.collapse;
    if (!drive?.alive) return false;
    this.fallOver(drive, why);
    return true;
  }

  /**
   * Every muscle gone on this frame, whatever the body was doing: a collapse ends where it stands, and nothing twitches.
   * `letGo` is the same for a body that was down and alive.
   */
  giveUp(): void {
    if (this.collapse) this.endCollapse();
    this.twitch = 0;
    if (this.seize) {
      this.seize.abort(this.rag);
      this.seize = null;
    }
  }

  /** A body down and alive stops being one. What it was doing with its limbs ends here. */
  letGo(): void {
    if (!this.reflex) return;
    this.reflex = null;
    const g = this.rag.gravity;
    for (const part of this.rag.parts) {
      part.muscle!.drive = 0;
      part.muscle!.gain = 1;
      part.body.setGravityScale(g, true);
    }
  }

  /**
   * Tips the upper body by this speed, in m/s. Internal to nothing: this is momentum, and it is meant to be. Slower under
   * less gravity, by `Rag.throwScale`, so it goes over as far.
   */
  tip(speed: THREE.Vector3): void {
    const parts = this.rag.parts;
    const k = this.rag.throwScale;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]!;
      const role = part.muscle!.role;
      if (role === 'leg' || !part.parent) continue;
      _vec.x = speed.x * k * part.mass;
      _vec.y = speed.y * k * part.mass;
      _vec.z = speed.z * k * part.mass;
      part.body.applyImpulse(_vec, true);
    }
    this.rag.pushed = true;
  }

  // -------------------------------------------------------------------------------------------
  // Jolts
  // -------------------------------------------------------------------------------------------

  /**
   * A round going into a body with something still alive in it. All of this is torque across joints, each with its
   * reaction on the parent, so it moves the limbs against each other and cannot move the body as a whole. That is what
   * lets twenty rounds a second make it dance without throwing it across the room.
   */
  jolt(bone: number, point: THREE.Vector3, dir: THREE.Vector3, strength: number, burst = false): void {
    if (this.reflex?.throes && this.reflex.throes.time > 0) this.reflex.throes.hit(strength);
    const { rag, rng } = this;
    const t = MuscleTuning;
    const parts = rag.parts;
    // Spent, or on a limb with nothing above it, there is no joint for this to work across.
    if (parts.length < 2 || strength <= 0 || !Number.isFinite(strength + dir.x + dir.y + dir.z + point.x + point.y + point.z)) return;
    const size = strength * (this.collapse || this.reflex ? 1 : this.tone > 0 ? t.joltLimp : t.joltSpent);
    let part: RagPart | null = rag.partFor(bone);
    part.body.translation(part.p);
    // The struck limb turns about its joint, away from the shot.
    _lever.copy(point).sub(part.p);
    if (burst && this.collapse && part.muscle?.role === 'spine') {
      // A short pulse turns and drops the struck shoulder. The arm trails it. Near the sternum
      // alternate shoulders so straight-on fire still reads along the player's sightline.
      part.body.rotation(part.q);
      _a.set(1, 0, 0).applyQuaternion(part.q);
      const across = _a.dot(_lever);
      const side = Math.abs(across) > 0.045 * rag.info.rig.height ? Math.sign(across) : -(this.collapse.shoulder || this.collapse.weakLeg);
      this.collapse.shoulder = side;
      _b.copy(dir);
      _b.y -= 0.7;
      _axis.crossVectors(_a.multiplyScalar(side), _b);
      const spin = t.joltSpin * size * (this.collapse.alive ? 0.55 : 1);
      this.addJolt(part, _axis, spin * 1.8, t.burstPulse);
      for (const arm of parts) {
        if (arm.parent !== part || arm.muscle?.role !== 'arm' || rag.info.bind[arm.bone * 3]! * side <= 0) continue;
        arm.body.rotation(arm.q);
        _axis.copy(arm.com).applyQuaternion(arm.q).cross(dir);
        this.addJolt(arm, _axis, spin * 2);
      }
      return;
    }
    _axis.crossVectors(_lever, dir);
    if (_axis.lengthSq() < 1e-6) _axis.set(rng() - 0.5, rng() - 0.5, rng() - 0.5);
    _axis.normalize();
    if (part.parent) this.addJolt(part, _axis, t.joltSpin * size);
    // And it travels up the chain, so a shot in the arm is felt in the shoulder and a shot in the belly doubles the body.
    for (let up = part.parent ?? this.firstJoint(); up?.parent; up = up.parent) {
      this.addJolt(up, _axis, t.joltChain * size * (rng() < t.joltRebound ? -1 : 1));
    }
    // The rest of the body flinches with it, and which part does is what keeps it from looking like a machine.
    for (let i = 0; i < 2; i++) {
      part = parts[Math.floor(rng() * parts.length)]!;
      if (!part.parent) continue;
      _a.set(rng() - 0.5, rng() - 0.5, rng() - 0.5).normalize();
      this.addJolt(part, _a, t.joltSpread * size);
    }
  }

  private firstJoint(): RagPart | null {
    const parts = this.rag.parts;
    for (let i = 0; i < parts.length; i++) if (parts[i]!.muscle!.role === 'spine') return parts[i]!;
    return null;
  }

  /**
   * One pulse across the joint above `bone`, about `axis` (world, unit), toward `spin` rad/s, and nothing else: no chain and no
   * flinch elsewhere. A round in the face snaps the head back on its neck, where `jolt` would whip the chest back harder than
   * the head, which then lags it and reads as a nod. Sized from the joint's own inertia like every jolt, so it cannot overshoot.
   */
  whip(bone: number, axis: THREE.Vector3, spin: number): void {
    const part = this.rag.partFor(bone);
    if (!part.parent || !(spin > 0) || !Number.isFinite(axis.x + axis.y + axis.z)) return;
    this.addJolt(part, axis, spin);
  }

  private addJolt(part: RagPart, axis: THREE.Vector3, spin: number, seconds?: number): void {
    const m = part.muscle;
    if (part.fixed || !m || m.broken || !part.parent) return;
    if (!Number.isFinite(spin) || Math.abs(spin) <= 1e-6) return;
    part.body.rotation(part.q);
    part.parent.body.rotation(part.parent.q);
    _u.copy(axis);
    if (part.hinge) {
      // Project onto the world hinge axis so hinges don't receive futile off-axis torque.
      _eLoc.copy(m.hingeAxis).applyQuaternion(part.parent.q);
      const proj = _u.dot(_eLoc);
      if (Math.abs(proj) < 1e-3) return;
      _u.copy(_eLoc);
      spin *= proj;
    } else {
      const lenSq = _u.lengthSq();
      if (lenSq < 1e-8) return;
      _u.divideScalar(Math.sqrt(lenSq));
    }
    if (spin < 0) {
      _u.negate();
      spin = -spin;
    }
    const t = MuscleTuning;
    const dirRatio = clamp(1 / Math.max(invInertia(part, _u) * bodyInertia(part), 1e-4), 0.05, 1);
    const sizeI = m.inertia * dirRatio;
    // Merge and clamp simultaneous jolts on the same part (e.g. shotgun pellets) so torque cannot compound unboundedly.
    for (let i = 0; i < MAX_JOLTS; i++) {
      const prev = this.jolts[i]!;
      if (prev.part === part && prev.left > 0 && prev.length - prev.left < 0.02) {
        const addSize = (sizeI * spin * 2) / prev.length;
        const maxSize = (sizeI * t.joltSpin * 2.5 * 2) / prev.length;
        _eLoc.copy(prev.axis).multiplyScalar(prev.size).addScaledVector(_u, addSize);
        const mag = _eLoc.length();
        if (mag > 1e-6) {
          prev.axis.copy(_eLoc).divideScalar(mag);
          prev.size = Math.min(mag, maxSize);
        } else {
          prev.size = 0;
        }
        this.jolting = Math.max(this.jolting, prev.left);
        return;
      }
    }
    const j = this.jolts[this.joltAt = (this.joltAt + 1) % MAX_JOLTS]!;
    j.part = part;
    j.axis.copy(_u);
    j.length = j.left = seconds ?? lerp(t.joltLenMin, t.joltLenMax, this.rng());
    // A sine squared carries half its peak over its length, and the joint's own inertia sizes it, so it cannot overshoot.
    j.size = (sizeI * spin * 2) / j.length;
    this.jolting = Math.max(this.jolting, j.length);
  }

  private stepJolts(dt: number): void {
    this.jolting -= dt;
    for (let i = 0; i < MAX_JOLTS; i++) {
      const j = this.jolts[i]!;
      if (j.left <= 0) continue;
      j.left -= dt;
      const c = j.part!;
      const p = c.parent;
      const m = c.muscle;
      if (!p || c.fixed || !m || m.broken) continue;
      const wave = Math.sin(Math.PI * clamp(1 - j.left / j.length));
      const impulse = j.size * wave * wave * dt * (1 - m.firm);
      c.tau.addScaledVector(j.axis, impulse);
      p.tau.addScaledVector(j.axis, -impulse);
    }
  }

  /** Runs once a frame, before Rag.drive. Moves the ghost, runs the animator, reads the joint targets. */
  sampleCollapse(dt: number): void {
    const drive = this.collapse;
    // Animators divide by the step, and a paused game has none.
    if (!drive || dt <= 0) return;
    drive.sampledThisFrame = true;
    drive.teleported = false;
    this.frameDt = dt;
    const t = MuscleTuning;
    drive.time += dt * drive.pace;
    const u = drive.time / drive.duration;

    if (drive.balancer) {
      if (!drive.alive) {
        if (u >= 1) {
          this.endCollapse();
          return;
        }
        drive.support = Math.min(drive.cap, fade(t.supportFade, u, 0));
      } else {
        drive.stand?.advance(dt, this.balance.err);
        drive.support = drive.stand ? drive.stand.support : Math.min(drive.cap, fade(t.standFade.support, u, 0));
      }
      drive.balancer.update(drive, dt);
      return;
    }

    // A living body's stumble ends in its Reflex, once the frame has been measured (`sampleReflex`), and until then it goes
    // on following the stumble its animator was given: no death stagger, and no topple but its own weight.
    if (!drive.alive) {
      if (u >= 1) {
        this.endCollapse();
        return;
      }
      if (!drive.stumbled && u >= t.stumbleAt) this.stumble(drive);
      if (!drive.toppled && u >= t.toppleAt) this.topple(drive);
      // On the collapse's own clock, so one a hit has hurried still gets all of both before it ends.
      this.easeFall(drive, dt * drive.pace);
    }
    drive.stance?.advance(dt);
    drive.stand?.advance(dt, this.balance.err, this.balance.gap / (this.rag.source.rig.height / HUMAN_HEIGHT));
    const led = drive.stand?.led === true;
    // Where the animation stood for the pose the bones still hold, before the ghost moves on.
    const ghostWas = _b.copy(drive.ghost);
    const facingWas = _q2.copy(drive.facing);
    if (drive.steered && led) {
      // Led: the animation stands where its owner has the enemy, and the drift is how fast that is going.
      drive.steered = false;
      _a.copy(drive.leadAt).sub(drive.ghost);
      if (_a.lengthSq() > LEAD_JUMP * LEAD_JUMP) {
        // Its owner put it somewhere else outright (a rescue through a spawn point): nothing to follow there. Handed back.
        drive.drift.set(0, 0, 0);
        drive.pinned = false;
        drive.aimed = false;
        drive.teleported = true;
        drive.ghost.copy(drive.leadAt);
        drive.facing.set(0, Math.sin(drive.leadYaw / 2), 0, Math.cos(drive.leadYaw / 2));
        drive.stand!.caught = true;
        return;
      } else {
        // Eased: its owner changes speed in a frame (a stagger's reel, a shove), and the pins take a few frames to bring
        // the body with it. Read at once, that moment was momentum it could not catch, and it went over for it.
        const k = 1 - Math.exp(-LEAD_RATE * dt);
        drive.drift.x += (_a.x / dt - drive.drift.x) * k;
        drive.drift.z += (_a.z / dt - drive.drift.z) * k;
      }
      drive.ghost.copy(drive.leadAt);
      drive.facing.set(0, Math.sin(drive.leadYaw / 2), 0, Math.cos(drive.leadYaw / 2));
    } else {
      _a.copy(drive.drift).multiplyScalar(dt);
      // A collapsing body's animation can still pull it sideways. Sweep only
      // while actively taking weight, so it stops pushing its feet into walls.
      if (drive.alive || (drive.fall && u < 0.72 && drive.drift.lengthSq() > 0.04)) {
        slideBody(this.rag.physics, drive.ghost, this.rag.source.rig.height, _a, 0.35);
      }
      drive.ghost.add(_a);
      drive.drift.multiplyScalar(Math.exp(-t.driftDecay * dt));
    }

    const { root, bones, local } = drive;
    if (led) this.readOff(drive, facingWas, ghostWas, dt);
    drive.legs?.restore();
    root.position.copy(drive.ghost);
    root.quaternion.copy(drive.facing);
    // Rag.drive wrote physics into these. An animator that does not touch a bone must leave its target alone.
    for (let i = 0; i < local.length; i++) bones[i]!.quaternion.copy(local[i]!);
    bones[0]!.position.copy(drive.hipsLocal);
    // Alive, a weak leg gives at the knee and the hips drop and roll toward it, in the animation it follows: the pins and the
    // hold then take it there, foot planted. Held as long as it is weak; the animator eases it in and out.
    if (drive.alive) {
      const weak = this.weakestLeg();
      const b = drive.stand?.between;
      const give = Math.max(1 - weak.strength, b?.knee ?? 0);
      if (weak.side !== 0) drive.anim.buckleLeg?.(weak.side, give);
      else if (b && give > 0.02) drive.anim.buckleLeg?.(b.side, give);
    }
    // In between, his hands on the world are his legs' to see to (`brace.ts`).
    if (Gore4.balance && drive.stand && !drive.legs && drive.anim.canPlantHand && (drive.stand.reeling || drive.handSupport)) {
      const stand = drive.stand;
      if (stand.reeling && (!drive.handSupport || (drive.handSupport.phase === 'done' && stand.since <= dt + 1e-6))) {
        drive.handSupport = new HandSupport();
      }
      // A loaded palm keeps priority through the release. Let a wound hand
      // reach for support on a hard stagger, then resume the remaining hold.
      const reaching = drive.handSupport?.phase === 'reach' || drive.handSupport?.phase === 'hold';
      drive.anim.needsSupport = !!drive.stance && (reaching || (stand.reeling &&
        (this.balance.err > 0.45 || stand.support < 0.72 || drive.drift.lengthSq() > 2.25)));
      try {
        if (drive.handSupport?.phase !== 'done') drive.anim.balancePlant = drive.handSupport?.sample(this.rag, drive, dt) ?? null;
        drive.anim.update(dt, 0);
      } finally {
        drive.anim.needsSupport = false;
        drive.anim.balancePlant = null;
      }
    } else drive.anim.update(dt, 0);
    for (let i = 0; i < local.length; i++) local[i]!.copy(bones[i]!.quaternion);
    drive.hipsLocal.copy(bones[0]!.position);
    root.quaternion.identity();
    drive.legs?.pose(dt);

    if (drive.stand) this.loosen(drive, drive.stand, dt);
    const firstAim = !drive.aimed;
    this.updateSupportAndFirm(drive, firstAim);
    this.readPose(drive, dt);
    this.applyStrengths(drive, firstAim);
  }

  /**
   * Stage 4b: what a round loosened comes back (`JointMuscle.slack`), and a body that shakes (`Stand.shake`, on fire) gets a
   * pulse across a random joint of its arms, spine or head now and then. Pulses are torque across a joint, so they shake
   * the body against itself and cannot push it over.
   */
  private loosen(drive: CollapseDrive, stand: Stand, dt: number): void {
    const t = StandTuning;
    const parts = this.rag.parts;
    const back = dt / t.limbSlackSeconds;
    for (let i = 0; i < parts.length; i++) {
      const m = parts[i]!.muscle!;
      if (m.slack > 0) m.slack = Math.max(0, m.slack - back * Math.max(m.slack, 0.25));
      if (stand.between) m.give?.advance(dt, stand.between.partSeconds, 0);
    }
    if (stand.shake <= 0 || parts.length < 3) return;
    drive.tremble -= dt;
    if (drive.tremble > 0) return;
    const rng = this.rng;
    drive.tremble = (0.5 + rng()) / (t.trembleRate * clamp(stand.shake, 0.2, 1));
    for (let tries = 0; tries < 4; tries++) {
      const part = parts[1 + Math.floor(rng() * (parts.length - 1))]!;
      const m = part.muscle!;
      if (!part.parent || m.role === 'leg' || m.broken) continue;
      if (part.hinge) {
        part.parent.body.rotation(part.parent.q);
        _a.copy(m.hingeAxis).applyQuaternion(part.parent.q);
        if (rng() < 0.5) _a.negate();
      } else {
        _a.set(rng() - 0.5, rng() - 0.5, rng() - 0.5);
        if (_a.lengthSq() < 1e-4) continue;
        _a.normalize();
      }
      this.addJolt(part, _a, t.trembleSpin * clamp(stand.shake) * (0.5 + 0.5 * rng()));
      return;
    }
  }

  /**
   * A round on a body on its feet on its muscles (stage 4b): the joint it struck loosens by `amount`, 0..1, and the one above
   * it by half that, both coming back over `StandTuning.limbSlackSeconds`. Never the legs, which carry it.
   */
  slacken(bone: number, amount: number, dv = 0): void {
    if (!(amount > 0) || this.rag.parts.length < 2) return;
    let part: RagPart | null = this.rag.partFor(bone);
    const give = this.collapse?.stand?.between ? BetweenTuning.struck + BetweenTuning.struckPerDv * dv : 0;
    // A belly hit belongs to the pelvis, which has no parent joint. Yield at the waist above it.
    if (!part.parent && this.rag.source.rig.bones[bone]?.region === 'abdomen') part = this.firstJoint();
    for (let k = 0; k < 2 && part?.parent; k++, part = part.parent) {
      const m = part.muscle!;
      if (m.role === 'leg') {
        if (k === 0) this.collapse?.legs?.struck(bone, dv);
        continue;
      }
      if (give) (m.give ??= new Give()).hit(give * (k === 0 ? 1 : BetweenTuning.parent));
      else m.slack = Math.max(m.slack, clamp(amount * (k === 0 ? 1 : 0.5)));
    }
  }

  /** How many feet the body is pinned by when it catches its balance (`readPins`): `CollapseDrive.floor` has one each. */
  get footCount(): number {
    return this.feet.length;
  }

  /**
   * Led: how far the body is off its animation, read before the animator writes the next pose: the bones still hold what
   * the ragdoll left on them last frame, and `local` the pose the animation had then (`CollapseDrive.off`).
   */
  private readOff(drive: CollapseDrive, facing: THREE.Quaternion, ghost: THREE.Vector3, dt: number): void {
    const { bones, local } = drive;
    const off = (drive.off ??= bones.map(() => new THREE.Quaternion()));
    // The ragdoll has the root at the hips and unturned, so the hips bone holds the body's turn in the world.
    off[0]!.copy(facing).conjugate().multiply(bones[0]!.quaternion).multiply(_q.copy(local[0]!).conjugate());
    for (let i = 1; i < local.length; i++) off[i]!.copy(bones[i]!.quaternion).multiply(_q.copy(local[i]!).conjugate());
    const hips = this.rag.parts[0]!.p;
    drive.offHips.copy(hips).sub(ghost).applyQuaternion(_q.copy(facing).conjugate()).sub(drive.hipsLocal);
    drive.offDt = dt;
  }

  private stumble(drive: CollapseDrive): void {
    const { rng } = this;
    drive.stumbled = true;
    // Onward if it was moving, along the shot if it was shot, somewhere random if neither. The animator takes real steps to keep up.
    const speed = Math.hypot(drive.drift.x, drive.drift.z);
    if (speed > MuscleTuning.stumbleOnward) drive.away.set(drive.drift.x / speed, 0, drive.drift.z / speed);
    else if (drive.away.lengthSq() < 1e-6) {
      const a = rng() * Math.PI * 2;
      drive.away.set(Math.cos(a), 0, Math.sin(a));
    }
    drive.stumbleSpread = this.spread();
    if (drive.fall) {
      // Guide the existing step toward the giving side. Keep the strength
      // roll and the body's momentum. Running bodies favour their heading.
      _a.set(1, 0, 0).applyQuaternion(drive.facing);
      drive.away.addScaledVector(_a, drive.fall.side * (0.42 / (1 + speed))).normalize();
      drive.stumbleSpread *= 1 - drive.fall.sink * 3;
    }
    drive.stumbleLeft = MuscleTuning.stumbleSeconds;
  }

  private spread(): number {
    return lerp(MuscleTuning.fallSpreadMin, MuscleTuning.fallSpreadMax, this.rng());
  }

  private topple(drive: CollapseDrive): void {
    drive.toppled = true;
    drive.toppleSpread = this.spread();
    drive.toppleLeft = MuscleTuning.toppleSeconds;
  }

  /**
   * The stagger and the topple come in over a moment, never in one frame: nothing a hit does to a body that is still
   * following its animation may land at once. `dt` is collapse time, so a collapse a hit has hurried four times over takes
   * them in 0.05 s, three frames. One ended outright, by a round in the head, keeps what it had of them.
   */
  private easeFall(drive: CollapseDrive, dt: number): void {
    const t = MuscleTuning;
    if (drive.stumbleLeft > 0) {
      const k = Math.min(dt, drive.stumbleLeft) / t.stumbleSeconds;
      drive.stumbleLeft -= dt;
      drive.drift.addScaledVector(drive.away, t.stumbleSpeed * drive.stumbleSpread * k);
    }
    if (drive.toppleLeft > 0) {
      const k = Math.min(dt, drive.toppleLeft) / t.toppleSeconds;
      drive.toppleLeft -= dt;
      // Whatever sits on the spine goes over, and takes the rest with it. Slower under less gravity, as far.
      const parts = this.rag.parts;
      const speed = t.toppleSpeed * this.rag.throwScale;
      for (let i = 0; i < parts.length; i++) {
        const part = parts[i]!;
        if (part.muscle!.role !== 'spine') continue;
        const push = part.mass * speed * drive.toppleSpread * k;
        _vec.x = drive.away.x * push;
        _vec.y = 0;
        _vec.z = drive.away.z * push;
        part.body.applyImpulse(_vec, true);
      }
    }
  }

  private sampleStrengths(drive: CollapseDrive): void {
    const firstAim = !drive.aimed;
    this.updateSupportAndFirm(drive, firstAim);
    this.applyStrengths(drive, firstAim);
  }

  /**
   * Computes `drive.support` and eases `drive.firm` before `readPose` runs, so `readPose` knows on frame 0 whether to
   * populate `aimAt`/`aimRot`/`aimV`/`aimW` (`drive.firm > 0`).
   */
  private updateSupportAndFirm(drive: CollapseDrive, firstAim: boolean): void {
    const t = MuscleTuning;
    const u = drive.time / drive.duration;
    // A living body losing its balance fades on its own table: the hold first, then the legs, and the arms and head last.
    const stand = drive.alive ? t.standFade : null;
    // One that may catch itself fades on nothing: its hold is the balance it has left, and its upper body is loose from the hit.
    const catching = drive.stand;
    drive.support = catching ? catching.support : Math.min(drive.cap, fade(stand ? stand.support : t.supportFade, u, 0));
    if (!drive.alive) drive.updateBrace();
    // Led and on its feet (stage 4b, the wobble fix): each part held where the animation has it as firmly as its drive is
    // full (a round's slack, a hit's whiplash, a wound take it down) and the body's strength is (`firmFrom` to 1). All of it
    // goes with the strength, so nothing changes in a frame.
    const firmOn = drive.alive && drive.stand?.led === true && !drive.balancer && DevFlags.alwaysOn;
    const s = StandTuning;
    const b = firmOn ? drive.stand!.between : null;
    const want = b ? lerp(1, BetweenTuning.firm, b.level) : firmOn ? smoothstep(s.firmFrom, 1, clamp(drive.support)) * (1 - (drive.stance?.loosen ?? 0)) : 0;
    // Taken onto its muscles: held from the first frame, where it is its animation. After that, eased either way.
    if (firstAim) drive.firm = want;
    else if (want < drive.firm) drive.firm = Math.max(want, drive.firm - s.firmFall * this.frameDt);
    else drive.firm = Math.min(want, drive.firm + s.firmRise * this.frameDt);
  }

  /**
   * Computes per-part `m.drive` and `m.firm` BEFORE writing gravity scales, and runs after `readPose` so `drive.swing`
   * and `m.firm` are both current for this frame.
   */
  private applyStrengths(drive: CollapseDrive, firstAim: boolean): void {
    const t = MuscleTuning;
    const s = StandTuning;
    const u = drive.time / drive.duration;
    const stand = drive.alive ? t.standFade : null;
    const catching = drive.stand;
    const whole = drive.balancer ? 0 : drive.firm;
    const between = whole > 0 && drive.stand ? drive.stand.between : null;
    const parts = this.rag.parts;
    const g = this.rag.gravity;
    let root: RagPart | null = null;
    let carried = 0;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]!;
      const m = part.muscle!;
      if (!part.parent) {
        m.drive = drive.support;
        m.firm = 0;
        m.loose = 0;
        root = part;
        continue;
      }
      if (m.role === 'leg') {
        const side = this.rag.info.bind[part.bone * 3]! >= 0 ? 1 : -1;
        // Catching itself, not by strength: a weak leg is the knee it gives at (`buckleLeg`), which a weak drive would not follow.
        const lead = side === drive.weakLeg ? t.weakLegLead + (drive.fall?.sink ?? 0) : 0;
        m.drive = catching ? s.legDrive : m.strength * fade(stand ? stand.leg : t.legFade, u, lead);
      } else if (catching) {
        m.drive = m.strength * catching.upper * (1 - m.slack);
      } else if (stand) {
        m.drive = m.strength * fade(m.role === 'head' ? stand.head : m.role === 'arm' ? stand.arm : stand.spine, u, 0);
      } else {
        m.drive = m.strength * fade(m.role === 'head' ? t.headFade : m.role === 'arm' ? t.armFade : t.spineFade, u, 0);
      }
      if (between) {
        const leg = m.role === 'leg';
        // What he throws out to catch himself with is his own again.
        const own = drive.legs ? (leg ? drive.legs.on : m.role === 'arm' ? 0.6 * drive.legs.flung : 0) : 0;
        const loose = m.loose = between.part(m.give, m.strength, leg) * (1 - own);
        if (!leg) m.drive = m.strength * lerp(s.holdDrive, BetweenTuning.drive, loose);
        m.firm = lerp(1, BetweenTuning.firm, loose);
        part.body.setGravityScale(g * (leg ? 1 : lerp((1 - m.drive) * (1 - m.firm), BetweenTuning.weight, loose)), false);
        if (m.role === 'spine') carried += part.mass * m.drive;
        continue;
      }
      m.loose = 0;
      if (whole <= 0) {
        m.firm = 0;
      } else {
        const full = m.role === 'leg' ? s.legDrive : s.holdDrive;
        // A part loosened (a round's slack, a hit's whiplash) lets go at once and comes back at `partRise` a second, so what
        // the hit did to it plays out on the real body before it is held again.
        const to = whole * smoothstep(s.firmFrom, 1, clamp(m.drive / full)) * s.hold;
        m.firm = to < m.firm || firstAim ? to : Math.min(to, m.firm + s.partRise * this.frameDt);
      }
      // A muscle that still works carries its own weight, which the solver then does not have to fight for it. Not the
      // legs, whose feet need their weight on the floor for friction. The spine's muscles hand theirs down to the hips.
      part.body.setGravityScale(g * (m.role === 'leg' ? 1 : (1 - m.drive) * (1 - m.firm)), false);
      if (m.role === 'spine') carried += part.mass * m.drive;
    }
    // The hips take the trunk's weight, and the hold and the legs under them carry it: the body goes down under its whole
    // weight, with nothing bending the chest over.
    // On its feet and alive, the hold carries the trunk's weight while it lasts, so the legs take catch steps instead of
    // carrying a body that sinks onto them: handed to the hips as a dying body's is, it sank 0.1 m in the first 0.15 s, the
    // swinging foot dragged on the floor, and a leg it then landed on stopped the hips' fall by up to 1.3 m/s in a frame.
    // Catching itself, a leg whose foot is in the air carries its own weight like any working muscle: with the weight on
    // it, the swinging foot dragged along the floor through its step.
    if (catching) {
      for (let i = 0; i < this.feet.length; i++) {
        if (!drive.swing[i]) continue;
        for (let p: RagPart | null = this.feet[i]!.part; p?.parent; p = p.parent) p.body.setGravityScale(g * (1 - p.muscle!.drive) * (1 - p.muscle!.firm), false);
      }
    }
    const cut = drive.alive ? 1 : t.trunkCut;
    const held = catching ? this.verticalSupport(drive) : root?.muscle!.drive ?? 0;
    if (root) root.body.setGravityScale(g * (1 - cut * held + ((1 - cut) * carried) / root.mass), false);
  }

  /** Reads joint targets out of the bones the animator just wrote. */
  private readPose(drive: CollapseDrive, dt: number): void {
    const parts = this.rag.parts;
    const defs = this.rag.source.rig.bones;
    const local = drive.local;
    const vDt = Math.max(dt, 1 / 120);
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]!;
      const parent = part.parent;
      if (!parent) continue;
      const m = part.muscle!;
      const pose = m.pose;
      m.posePrev.copy(pose);
      pose.identity();
      for (let b = part.bone; b !== parent.bone; b = defs[b]!.parent) pose.premultiply(local[b]!);
      // How fast the animation turns it, about the parent's axes; nothing on the first frame, which has no last pose.
      if (drive.pinned && dt > 0) {
        rotationBetween(m.posePrev, pose, m.poseW).divideScalar(vDt);
        if (m.poseW.lengthSq() > 400) m.poseW.setLength(20);
      } else m.poseW.set(0, 0, 0);
    }
    _a.copy(drive.hipsAt);
    drive.hipsAt.copy(drive.hipsLocal).applyQuaternion(drive.facing).add(drive.ghost);
    drive.hipsRotWas.copy(drive.hipsRot);
    drive.hipsRot.copy(drive.facing).multiply(local[0]!);
    if (drive.pinned && dt > 0) {
      rotationBetween(drive.hipsRotWas, drive.hipsRot, drive.hipsW).divideScalar(vDt);
      if (drive.hipsW.lengthSq() > 324) drive.hipsW.setLength(18);
    } else drive.hipsW.set(0, 0, 0);
    if (drive.stand && drive.pinned && dt > 0) {
      drive.hipsV.copy(drive.hipsAt).sub(_a).divideScalar(vDt);
      if (drive.hipsV.lengthSq() > 144) drive.hipsV.setLength(12);
    } else drive.hipsV.set(drive.drift.x, 0, drive.drift.z);
    if (drive.stand) this.readPins(drive, drive.stand, dt);
    if (drive.stand?.led || drive.firm > 0) this.readAim(drive, dt);
  }

  /**
   * Led (stage 4b, the wobble fix): where the animation has each part in the world, and how fast it moves it there
   * (`CollapseDrive.aimAt` and the rest), for `holdParts`. Each shin stands on the floor under its foot, as its pin does.
   */
  private readAim(drive: CollapseDrive, dt: number): void {
    const defs = this.rag.source.rig.bones;
    const bind = this.rag.info.bind;
    const parts = this.rag.parts;
    const local = drive.local;
    const n = local.length;
    const rot = drive.boneRot;
    const pos = drive.bonePos;
    while (rot.length < n) rot.push(new THREE.Quaternion());
    while (pos.length < n) pos.push(new THREE.Vector3());
    // Down the bones from the hips, as the animator posed them (`animPoint`), in the chain's own order, parents first.
    const order = this.rag.boneOrder;
    const root = parts[0]!.bone;
    rot[root]!.copy(drive.hipsRot);
    pos[root]!.copy(drive.hipsAt);
    for (let k = 0; k < order.length; k++) {
      const b = order[k]!;
      const up = defs[b]!.parent;
      if (b === root || up < 0) continue;
      const o = b * 3;
      const q = up * 3;
      pos[b]!.set(bind[o]! - bind[q]!, bind[o + 1]! - bind[q + 1]!, bind[o + 2]! - bind[q + 2]!).applyQuaternion(rot[up]!).add(pos[up]!);
      rot[b]!.copy(rot[up]!).multiply(local[b]!);
    }
    const first = !drive.aimed || !(dt > 0);
    const vDt = Math.max(dt, 1 / 120);
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]!;
      const at = (drive.aimAt[i] ??= new THREE.Vector3());
      const r = (drive.aimRot[i] ??= new THREE.Quaternion());
      const v = (drive.aimV[i] ??= new THREE.Vector3());
      const w = (drive.aimW[i] ??= new THREE.Vector3());
      _b.copy(part.com).applyQuaternion(rot[part.bone]!).add(pos[part.bone]!);
      const fl = part.muscle!.role === 'leg' ? this.floorUnder(drive, part) : 0;
      _b.y += fl;
      _q.copy(rot[part.bone]!);
      if (first) {
        // No frame before: it goes at the speed it has.
        part.body.linvel(v);
        part.body.angvel(w);
      } else {
        const floorDelta = fl - (drive.aimFloor[i] ?? fl);
        v.copy(_b).sub(at);
        v.y -= floorDelta;
        v.divideScalar(vDt);
        if (v.lengthSq() > 144) v.setLength(12);
        rotationBetween(r, _q, w).divideScalar(vDt);
        if (w.lengthSq() > 400) w.setLength(20);
      }
      drive.aimFloor[i] = fl;
      at.copy(_b);
      r.copy(_q);
    }
    drive.aimed = true;
  }

  /** How far the floor under the foot of this shin part is raised (`CollapseDrive.floor`). Only shins, not thighs, so hip joints aren't pulled off the pelvis. */
  private floorUnder(drive: CollapseDrive, part: RagPart): number {
    for (let i = 0; i < this.feet.length; i++) {
      if (this.feet[i]!.part === part) return drive.floor[i] ?? 0;
    }
    return 0;
  }

  /** Where the animation has a point of a bone, in the world: down the bones from the hips, as the animator last posed them. */
  private animPoint(drive: CollapseDrive, bone: number, at: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    const defs = this.rag.source.rig.bones;
    const bind = this.rag.info.bind;
    const root = this.rag.parts[0]!.bone;
    out.copy(at);
    for (let b = bone; b !== root; b = defs[b]!.parent) {
      const o = b * 3;
      const q = defs[b]!.parent * 3;
      out.applyQuaternion(drive.local[b]!);
      out.x += bind[o]! - bind[q]!;
      out.y += bind[o + 1]! - bind[q + 1]!;
      out.z += bind[o + 2]! - bind[q + 2]!;
    }
    return out.applyQuaternion(drive.hipsRot).add(drive.hipsAt);
  }

  /**
   * Where the animation has each ankle and the chest, and how fast it is moving them: what a body catching its balance is
   * pinned to (`pinBody`). A foot that was swinging and has stopped is a footfall.
   */
  private readPins(drive: CollapseDrive, stand: Stand, dt: number): void {
    const s = StandTuning;
    const { feet, chest } = this;
    const n = feet.length + (chest ? 1 : 0);
    // The floor is where the lower foot is: uneven ground is refused. Led with feet on the real floor (stage 4b), each
    // foot's target is raised onto the floor under it (`CollapseDrive.floor`), and in the air or not is read on the
    // animation's own height over its floor, so a foot on the step above is not a foot in the air.
    let low = Infinity;
    const ease = 1 - Math.exp(-s.floorRate * dt);
    const vDt = Math.max(dt, 1 / 120);
    for (let i = 0; i < n; i++) {
      const pin = i < feet.length ? feet[i]! : chest!;
      const at = (drive.pinAt[i] ??= new THREE.Vector3());
      const v = (drive.pinV[i] ??= new THREE.Vector3());
      this.animPoint(drive, pin.part.bone, pin.at, _a);
      let floorDelta = 0;
      if (i < feet.length) {
        _raw[i] = _a.y;
        const to = drive.floorTo[i] ?? 0;
        const was = drive.floor[i] ?? 0;
        // Eased onto a new floor, but at once while the foot is in the air: it lands where the step is.
        drive.floor[i] = drive.swing[i] || !drive.pinned ? to : was + (to - was) * ease;
        floorDelta = drive.floor[i]! - was;
        _a.y += drive.floor[i]!;
      }
      if (drive.pinned && dt > 0) {
        v.copy(_a).sub(at);
        v.y -= floorDelta;
        v.divideScalar(vDt);
        if (v.lengthSq() > 144) v.setLength(12);
      } else if (i >= feet.length) v.set(drive.drift.x, 0, drive.drift.z);
      else if (drive.stand?.led && DevFlags.alwaysOn) this.pointSpeed(pin.part, pin.at, v);
      else v.set(0, 0, 0);
      at.copy(_a);
      if (i < feet.length) low = Math.min(low, _raw[i]!);
    }
    const legs = drive.legs;
    if (legs && legs.on > 0.5) {
      // His own steps say which foot is in the air, and cost him nothing but what they do to his legs.
      for (let i = 0; i < feet.length; i++) {
        drive.footY[i] = _raw[i]!;
        drive.swing[i] = legs.walk.feet[feet[i]!.part.muscle!.limb === 'legL' ? 0 : 1].air;
      }
      drive.pinned = true;
      return;
    }
    for (let i = 0; i < feet.length; i++) {
      // In the air from the moment the animation lifts it, which is some frames before it swings.
      // Its speed less what the floor under it did, which is not the foot lifting.
      const was = drive.footY[i] ?? _raw[i]!;
      const speed = drive.pinned && dt > 0 ? Math.hypot(drive.pinV[i]!.x, drive.pinV[i]!.z, (_raw[i]! - was) / vDt) : drive.pinV[i]!.length();
      drive.footY[i] = _raw[i]!;
      const from = (drive.swingFrom[i] ??= new THREE.Vector3());
      if (speed > s.swingSpeed || _raw[i]! > low + s.liftHeight) {
        if (!drive.swing[i]) from.copy(drive.pinAt[i]!);
        drive.swing[i] = true;
      } else if (drive.swing[i] && speed < s.plantSpeed) {
        drive.swing[i] = false;
        // A catch step, not a foot shuffled back under a body that has already stopped.
        if (from.distanceTo(drive.pinAt[i]!) > s.stepLength * (this.rag.source.rig.height / HUMAN_HEIGHT)) stand.footfall();
      }
    }
    drive.pinned = true;
  }

  /**
   * How fast a point of a part is going now, in the world. Taken onto its muscles (stage 4b), a foot's pin has no last frame
   * to read the animation's speed from, and the body starts at the animation's own speed (`measureAnimVelocity`): pinned
   * to a standing target instead, a foot in mid-stride at a run stalled on the frame it was taken (0.19 m against its
   * stride's 0.10).
   */
  private pointSpeed(part: RagPart, at: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    part.body.linvel(part.v);
    part.body.angvel(part.w);
    part.body.rotation(part.q);
    _lever.copy(at).sub(part.com).applyQuaternion(part.q);
    return out.copy(part.w).cross(_lever).add(part.v);
  }

  /** Use the same support for gravity compensation and the height spring. */
  private verticalSupport(drive: CollapseDrive): number {
    return lerp(drive.support, 1, StandTuning.lift * (1 - (drive.stance?.compression ?? 0)));
  }

  /** The body is too tall to balance on torque alone. Something has to keep the hips where the animation has them. */
  private holdHips(drive: CollapseDrive, dt: number): void {
    const t = MuscleTuning;
    // On his own legs what holds his hips up is them (`Footwork.sink`), and where they go is his balance's word.
    const own = drive.legs?.on ?? 0;
    const a = Math.max(drive.support, own);
    if (a <= 0) return;
    const hips = this.rag.parts[0]!;
    hips.body.translation(hips.p);
    hips.body.linvel(hips.v);
    const w = t.hipRate;
    const k = this.totalMass * w * w * a;
    const d = this.totalMass * 2 * t.hipDamping * w * a;
    // Sized for the whole body but applied to one small piece of it, so the hips' own mass bounds the gain.
    const scale = dt / (1 + (d * dt + k * dt * dt) / hips.mass);
    // A hit hard enough unpins it sideways and in turning for a moment (`Stand.yielded`), never in height: heavy, not hard to move.
    const between = drive.stand?.between;
    const pinned = between ? 1 : 1 - (drive.stand?.yielded ?? 0);
    const to = drive.hipsV;
    // In between, a softer spring sideways and in turning does that instead, and he sways on it.
    const soft = between ? lerp(hipsLoose(between.level), 1, own) : 1;
    const ease = between ? lerp(1, BetweenTuning.hipDamping / t.hipDamping, between.level) * soft : 1;
    const ks = k * soft * soft;
    const ds = d * ease;
    const side = between ? dt / (1 + (ds * dt + ks * dt * dt) / hips.mass) : scale;
    _vec.x = (ks * (drive.hipsAt.x - hips.p.x) - ds * (hips.v.x - to.x)) * side * pinned;
    _vec.y = (k * (drive.hipsAt.y - hips.p.y) - d * (hips.v.y - to.y)) * scale;
    _vec.z = (ks * (drive.hipsAt.z - hips.p.z) - ds * (hips.v.z - to.z)) * side * pinned;
    // Less support lets the hips sink as the loaded leg yields.
    if (drive.stand && a < 1) {
      const lift = this.verticalSupport(drive);
      _vec.y *= (lift / a) * (1 + (d * dt + k * dt * dt) / hips.mass) / (1 + ((d * dt + k * dt * dt) * lift) / (a * hips.mass));
    }
    hips.body.applyImpulse(_vec, true);

    const e = rotationBetween(hips.q, drive.hipsRot, _e);
    if (e.lengthSq() < 1e-10 && hips.w.lengthSq() < 1e-10 && drive.hipsW.lengthSq() < 1e-10) return;
    const ki = this.bodyInertia * w * w * a * soft * soft;
    const di = this.bodyInertia * 2 * t.hipDamping * w * a * ease;
    const f = this.follow;
    const mult = pinned * t.driveRelax * dt;
    // Solve in hips' principal inertia frame so off-axis damping uses each principal axis's true inertia.
    _r.copy(hips.q).multiply(hips.frame);
    _rInv.copy(_r).conjugate();
    _eLoc.copy(e).applyQuaternion(_rInv);
    _relLoc.set(hips.w.x - f * drive.hipsW.x, hips.w.y - f * drive.hipsW.y, hips.w.z - f * drive.hipsW.z).applyQuaternion(_rInv);
    const kd = di * dt + ki * dt * dt;
    _a.set(
      ((ki * _eLoc.x - di * _relLoc.x) * mult) / (1 + kd * hips.invI.x),
      ((ki * _eLoc.y - di * _relLoc.y) * mult) / (1 + kd * hips.invI.y),
      ((ki * _eLoc.z - di * _relLoc.z) * mult) / (1 + kd * hips.invI.z),
    );
    _a.applyQuaternion(_r);
    hips.tau.add(_a);
  }

  /**
   * The joint drive alone cannot take a catch step: it trails its target by about five frames, and the step is over in eight.
   * And nothing but the hold turns the hips, which the hips' own inertia bounds, so a trunk whose feet brake under it goes
   * on over them. So each ankle and the chest are pulled to where the animation has them, at the speed the animation moves
   * them, as hard as the hips are held: pins, like the hold, with no reaction. A planted foot is pinned where it was planted,
   * so it does not skate either. A hit hard enough unpins the chest sideways with the hips, never the feet.
   */
  private pinBody(drive: CollapseDrive, stand: Stand, dt: number): void {
    const a = Math.max(drive.support, drive.legs?.on ?? 0);
    if (a <= 0 || !drive.pinned) return;
    const s = StandTuning;
    const { feet, chest } = this;
    const between = stand.between;
    for (let i = 0; i < feet.length; i++) {
      const part = feet[i]!.part;
      // A leg pulled by its ankle answers with about a third of its mass, as a rod swung by its end does. Sized for the shin
      // alone the pin closed a quarter of the gap a frame, and the foot trailed its step by four.
      const leg = (part.mass + (part.parent?.mass ?? 0)) / 3;
      const rate = s.footRate + (s.footRateFirm - s.footRate) * part.muscle!.firm;
      const grip = between ? Math.max(a, BetweenTuning.feet) : a;
      this.pull(part, feet[i]!.at, drive.pinAt[i]!, drive.pinV[i]!, leg, rate, s.footDamping, leg, grip, between ? grip : a * (1 - stand.yielded * s.footYield), dt);
    }
    if (chest) {
      const rate = between ? MuscleTuning.hipRate * hipsLoose(between.level) : MuscleTuning.hipRate;
      const damping = between ? lerp(MuscleTuning.hipDamping, BetweenTuning.hipDamping, between.level) : MuscleTuning.hipDamping;
      this.pull(chest.part, chest.at, drive.pinAt[feet.length]!, drive.pinV[feet.length]!, this.totalMass * s.chestHold, rate, damping, chest.part.mass, a, between ? a : a * (1 - stand.yielded), dt);
    }
    const plant = drive.handSupport;
    if (plant && stand.since > 0 && plant.spring > 0) {
      const mass = plant.fore.mass * 0.62;
      const weight = a * plant.fore.muscle!.strength * (1 - stand.yielded) * plant.spring;
      this.pull(plant.fore, plant.offset, plant.wrist, plant.velocity, mass, 68, 1, mass, weight, weight, dt);
    }
  }

  /**
   * One pin: a spring on `mass` kilograms at `rate` rad/s, pulling the point `at` of a part to `to` moving at `tv`. `bound` is
   * the mass that point answers with, which limits the gain as the hips' own mass does the hold's. `up` and `side` are how
   * much of it there is, upward and sideways, and it is in proportion to them: inside the gain, the bound hid them, and a
   * pin at a quarter strength still pulled two thirds as hard.
   */
  private pull(part: RagPart, at: THREE.Vector3, to: THREE.Vector3, tv: THREE.Vector3, mass: number, rate: number, damping: number, bound: number, up: number, side: number, dt: number): void {
    part.body.translation(part.p);
    part.body.linvel(part.v);
    // The point from the part's centre of mass, and where it is in world space.
    _lever.copy(at).sub(part.com).applyQuaternion(part.q);
    _a.copy(at).applyQuaternion(part.q).add(part.p);
    // True per-axis inverse effective point mass: 1/m + (r x e_j)^T I^-1 (r x e_j).
    // Computed before `_d` because `invInertia()` uses `_d` as scratch.
    const invM = 1 / Math.max(part.mass, 1e-4);
    const invBound = 1 / Math.max(bound, 1e-4);
    let invEffX = invM;
    const tSqX = _lever.y * _lever.y + _lever.z * _lever.z;
    if (tSqX > 1e-10) {
      const invT = 1 / Math.sqrt(tSqX);
      _u.set(0, _lever.z * invT, -_lever.y * invT);
      invEffX += invInertia(part, _u) * tSqX;
    }
    let invEffY = invM;
    const tSqY = _lever.x * _lever.x + _lever.z * _lever.z;
    if (tSqY > 1e-10) {
      const invT = 1 / Math.sqrt(tSqY);
      _u.set(-_lever.z * invT, 0, _lever.x * invT);
      invEffY += invInertia(part, _u) * tSqY;
    }
    let invEffZ = invM;
    const tSqZ = _lever.x * _lever.x + _lever.y * _lever.y;
    if (tSqZ > 1e-10) {
      const invT = 1 / Math.sqrt(tSqZ);
      _u.set(_lever.y * invT, -_lever.x * invT, 0);
      invEffZ += invInertia(part, _u) * tSqZ;
    }
    // Account for torque impulses already queued in `part.tau` (e.g. holdParts) so pinBody doesn't double-damp.
    _w.copy(part.w);
    if (part.tau.lengthSq() > 1e-10) {
      _r.copy(part.q).multiply(part.frame);
      _rInv.copy(_r).conjugate();
      _eLoc.copy(part.tau).applyQuaternion(_rInv);
      _eLoc.x *= part.invI.x;
      _eLoc.y *= part.invI.y;
      _eLoc.z *= part.invI.z;
      _eLoc.applyQuaternion(_r);
      _w.add(_eLoc);
    }
    _d.copy(_w).cross(_lever).add(part.v);
    const k = mass * rate * rate;
    const d = mass * 2 * damping * rate;
    const kd = d * dt + k * dt * dt;
    // A knee-hinged shin answers with `bound` (its hinged effective mass), not a free-floating rod's unconstrained CoM spin;
    // blend free-body rotational compliance only when it exceeds a gentle safety margin for extreme light/long levers.
    const capX = Math.max(invBound, invM, invEffX * 0.25);
    const capY = Math.max(invBound, invM, invEffY * 0.25);
    const capZ = Math.max(invBound, invM, invEffZ * 0.25);
    const scaleX = dt / (1 + kd * capX);
    const scaleY = dt / (1 + kd * capY);
    const scaleZ = dt / (1 + kd * capZ);
    _vec.x = (k * (to.x - _a.x) - d * (_d.x - tv.x)) * scaleX * side;
    _vec.y = (k * (to.y - _a.y) - d * (_d.y - tv.y)) * scaleY * up;
    _vec.z = (k * (to.z - _a.z) - d * (_d.z - tv.z)) * scaleZ * side;
    const maxImp = Math.max(part.mass, 1) * 10;
    const impSq = _vec.x * _vec.x + _vec.y * _vec.y + _vec.z * _vec.z;
    if (impSq > maxImp * maxImp) {
      const clampScale = maxImp / Math.sqrt(impSq);
      _vec.x *= clampScale;
      _vec.y *= clampScale;
      _vec.z *= clampScale;
    }
    part.body.applyImpulseAtPoint(_vec, _a, true);
  }

  /**
   * The hold on the animation (stage 4b, `JointMuscle.firm`) goes with the drive that set it. Only a running drive eases it
   * (`sampleStrengths`), so every way a drive ends lets go of it here: a joint left `firm` 1 skips its ligaments, tone and
   * drive for good (`step`), and a corpse with none folds its legs up through its trunk (the owner's "abstract pile").
   */
  private unhold(): void {
    for (const part of this.rag.parts) if (part.muscle) part.muscle.firm = part.muscle.loose = 0;
  }

  private endCollapse(): void {
    const parts = this.rag.parts;
    const g = this.rag.gravity;
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i]!;
      const m = part.muscle;
      if (m) {
        m.drive = 0;
        m.gain = 1;
      }
      part.body.setGravityScale(g, true);
    }
    this.unhold();
    this.collapse = null;
    // Already at full tone: it must not dip and rise again as the drive lets go.
    this.limp = MuscleTuning.toneRise;
  }

  // -------------------------------------------------------------------------------------------
  // Neurological seizing & twitching
  // -------------------------------------------------------------------------------------------

  /** Starts a post-mortem tonic-clonic seize/twitch curve on a dead humanoid ragdoll. */
  startSeize(options: SeizeOptions): boolean {
    if (!DevFlags.seize || !canSeizeRig(this.rag.info)) return false;
    this.seize?.abort(this.rag);
    this.twitch = 0;
    this.seize = new SeizeState(options, false, this.rng);
    return true;
  }

  /** Once per frame (after `Rag.measure`), advances dead-corpse seize posture & merged-bone shudder. */
  sampleSeize(dt: number): void {
    const s = this.seize;
    if (!s || this.collapse || this.reflex) return;
    s.sample(this.rag, dt);
    if (!s.active) this.seize = null;
  }

  /** Starts the twitching of a body that died too fast for its nerves to find out. */
  startTwitch(strength: number): void {
    this.twitch = clamp(strength);
    this.burstLeft = 0;
    this.burstWait = lerp(0.1, MuscleTuning.twitchGapMin, this.rng());
  }

  private stepTwitch(dt: number): void {
    const t = MuscleTuning;
    const life = 1 - this.limp / t.twitchSeconds;
    if (life <= 0) {
      this.twitch = 0;
      return;
    }
    if (this.collapse || !this.landed()) return;
    if (this.burstLeft <= 0) {
      this.burstWait -= dt;
      if (this.burstWait <= 0) this.startBurst(life);
      return;
    }
    this.burstLeft -= dt;
    const u = 1 - this.burstLeft / this.burstLength;
    // Sine-squared ends at zero torque and zero slope, which is what separates a spasm from jitter.
    const wave = Math.sin(Math.PI * clamp(u));
    const size = this.burstTorque * this.twitch * lerp(t.twitchFade, 1, life) * wave * wave * dt;
    for (let i = 0; i < this.burstCount; i++) {
      const c = this.burstParts[i]!;
      const m = c.muscle;
      if (c.fixed || !m || m.broken) continue;
      const p = c.parent!;
      const axis = _axis.copy(this.burstAxes[i]!).applyQuaternion(p.q);
      const impulse = size * m.load;
      c.tau.addScaledVector(axis, impulse);
      p.tau.addScaledVector(axis, -impulse);
    }
    if (this.burstLeft <= 0) this.burstWait = lerp(t.twitchGapMin, t.twitchGapMax, this.rng()) / Math.max(life, 0.6);
  }

  private landed(): boolean {
    const t = MuscleTuning;
    this.onFloor ||= this.rag.age >= t.twitchAfter && this.rag.speed < t.twitchLanded;
    return this.onFloor;
  }

  private startBurst(life: number): void {
    const { rng } = this;
    const t = MuscleTuning;
    const parts = this.rag.parts;
    this.burstCount = 0;
    if (life > t.spasmUntil && rng() < t.spasmChance) {
      this.burstTorque = t.spasmTorque;
      this.burstLength = lerp(t.spasmLenMin, t.spasmLenMax, rng()) * lerp(t.twitchShorten, 1, life);
      // The whole body strains the wrong way: back arching, limbs straightening against the resting pose.
      for (let i = 0; i < parts.length && this.burstCount < MAX_BURST; i++) {
        const part = parts[i]!;
        const m = part.muscle!;
        if (!part.parent || part.fixed || m.broken || !m.hasRelax) continue;
        const axis = this.burstAxes[this.burstCount]!;
        if (part.hinge) axis.copy(m.hingeAxis).multiplyScalar(m.relaxAngle > 0 ? -1 : 1);
        else axis.set(-m.relax.x, -m.relax.y, -m.relax.z).normalize();
        this.burstParts[this.burstCount++] = part;
      }
    } else {
      this.burstTorque = t.twitchTorque;
      this.burstLength = lerp(t.twitchLenMin, t.twitchLenMax, rng()) * lerp(t.twitchShorten, 1, life);
      const want = rng() < t.twitchPairChance ? 2 : 1;
      for (let tries = 0; tries < 8 && this.burstCount < want; tries++) {
        const part = parts[Math.floor(rng() * parts.length)]!;
        const m = part.muscle!;
        if (!part.parent || part.fixed || m.broken || (m.role !== 'arm' && m.role !== 'leg')) continue;
        if (this.burstCount > 0 && this.burstParts[0] === part) continue;
        const axis = this.burstAxes[this.burstCount]!;
        const sign = rng() < 0.5 ? -1 : 1;
        if (part.hinge) axis.copy(m.hingeAxis).multiplyScalar(sign);
        else axis.set(sign, 0, (rng() - 0.5) * 0.8).normalize();
        this.burstParts[this.burstCount++] = part;
      }
    }
    this.burstLeft = this.burstCount > 0 ? this.burstLength : 0;
    if (this.burstCount === 0) this.burstWait = t.twitchGapMin;
  }
}

/** Strength left at `u` through a collapse, for a fade given as shares of its duration. */
function fade(window: readonly number[], u: number, lead: number): number {
  return 1 - smoothstep(window[0]! - lead, window[1]! - lead, u);
}

function fromRotationVector(v: readonly [number, number, number], out: THREE.Quaternion): THREE.Quaternion {
  const angle = Math.hypot(v[0], v[1], v[2]);
  if (angle < 1e-6) return out.identity();
  return out.setFromAxisAngle(_e.set(v[0] / angle, v[1] / angle, v[2] / angle), angle);
}

/** Mean moment of inertia of one body about its own centre of mass. */
function bodyInertia(part: RagPart): number {
  return 3 / Math.max(part.invI.x + part.invI.y + part.invI.z, 1e-6);
}

function isBelow(part: RagPart, joint: RagPart): boolean {
  for (let a: RagPart | null = part; a; a = a.parent) if (a === joint) return true;
  return false;
}
