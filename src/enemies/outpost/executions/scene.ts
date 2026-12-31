/**
 * Executions: what a scene is. The contract between the core (stage A: index.ts, the two-hand layer in
 * weapons/viewmodels/execution.ts) and the scene files (scenes/*.ts), which are pure data plus hooks.
 * docs/proposals/executions-build.md section 4.2; docs/notes/executions.md.
 *
 * Also here, because both sides need them and they are pure: the eases, the key sampling, the table of points on the
 * victim, the framing ranges and the reach limit the scenes are checked against.
 */
import * as THREE from 'three';
import type { CharacterInstance, CorpseHit, Ctx, DamageInfo, DamageType, HeadSplit, SlashKind } from '../../../core/contracts';
import type { GoreRegion } from '../../../characters/rig';
import type { EnemyId, EnemyInstance, WeaponId } from '../../../core/gameplay';
import type { PostureShape } from '../../../characters/animation/postures';
import type { SeizeOptions } from '../../../gore/seize';
import { HumanoidBone as HB } from '../../../characters/rig';
import { clamp } from '../../../core/math';
import { inOut, inQuad, outBack, outQuad } from '../../../weapons/viewmodels/curves';
import type { Model } from '../../../weapons/viewmodels/kit/model';

export const CLAYMORE_IDS = [
  'claymoreCrownfall', 'claymoreUndertow', 'claymoreReaper', 'claymoreSaltire',
  'claymoreBreaker', 'claymoreMillwheel', 'claymoreAnvil', 'claymoreStake',
] as const;

export const FURROW_IDS = [
  'furrowRam', 'furrowSwitchback', 'furrowReap', 'furrowLift', 'furrowCrosscut', 'furrowTriple',
  'furrowTwist', 'furrowPin', 'furrowChop',
] as const;

export const FOURS_IDS = ['foursFace', 'foursStock', 'foursPistol', 'katanaFours', 'claymoreFours', 'furrowFours'] as const;

/** The slow ones on a grounded Elite Troop (scenes/elite.ts): F is held for them. */
export const ELITE_GROUND_IDS = ['eliteSmash', 'elitePress', 'eliteHeadRip', 'eliteSlam'] as const;

export type ExecId = typeof GAFF_IDS[number] | typeof ELITE_GROUND_IDS[number] | 'fingerGun' | 'handshake' | 'pullStart' | 'backhand' | 'airTakedown' | typeof FURROW_IDS[number] | typeof FOURS_IDS[number] | typeof CLAYMORE_IDS[number] | 'pistol' | 'knife' | 'grenade' | 'headRip' | 'floorPistol' | 'floorKnife' | 'stomp'
  // The katana's (docs/proposals/katana-executions.md): offered only with the katana in hand (`weapons`).
  | 'katanaStab' | 'katanaDraw' | 'katanaBehead' | 'katanaSkewer' | 'katanaCuts' | 'katanaRise' | 'katanaDisarm' | 'katanaSpin'
  | 'katanaFace' | 'katanaBash' | 'katanaBisect' | 'katanaYSplit' | 'katanaReversal'
  // Bare hands, three blows (owner, 2026-12-05): after the katana's, so the first seven and the katana's eight keep their places.
  | 'boneSpear' | 'spearHand' | 'faceDent' | 'headChop' | 'whipSnap'
  // Rear knife takedowns: offered from behind with any weapon in hand.
  | 'takedownStab' | 'takedownBack' | 'takedownSlit' | 'takedownBrute';
export type Body = 'stand' | 'kneel' | 'floor' | 'downed' | 'fours' | 'back' | 'air';   // kneel: surrendered/cowering; floor: scripted prone; downed: prone or ragdoll; fours: braced get-up; back: rear takedown
export type V3 = readonly [number, number, number];
export type Ease = 'linear' | 'in' | 'out' | 'inOut' | 'outBack' | 'snap';   // viewmodels/curves.ts

/** The Gaff's: a man reeled in on the hook (enemies/hook.ts), arriving at speed. Never offered on F. */
export const GAFF_IDS = ['gaffHaymaker', 'gaffPiledriver', 'gaffRipcord', 'gaffLeash'] as const;

/** Every execution id, in the registry's order. */
export const EXEC_IDS: readonly ExecId[] = [
  'pistol', 'knife', 'grenade', 'headRip', 'floorPistol', 'floorKnife', 'stomp',
  'katanaStab', 'katanaDraw', 'katanaBehead', 'katanaSkewer', 'katanaCuts', 'katanaRise', 'katanaDisarm', 'katanaSpin',
  'katanaFace', 'katanaBash', 'katanaBisect', 'katanaYSplit', 'katanaReversal',
  'boneSpear', 'spearHand', 'faceDent', 'headChop', 'whipSnap',
  'takedownStab', 'takedownBack', 'takedownSlit', 'takedownBrute',
  ...CLAYMORE_IDS, ...FOURS_IDS, ...FURROW_IDS, 'airTakedown', 'backhand', 'fingerGun', 'handshake', 'pullStart', ...ELITE_GROUND_IDS, ...GAFF_IDS,
];
/** The katana scenes, in the registry's order. */
export const KATANA_IDS: readonly ExecId[] = EXEC_IDS.filter(id => id.startsWith('katana'));
/** The rear knife takedowns, in the registry's order. */
export const TAKEDOWN_IDS: readonly ExecId[] = ['takedownStab', 'takedownBack', 'takedownSlit', 'takedownBrute'];
export const isTakedownId = (id: ExecId | string | null | undefined): boolean =>
  id === 'takedownStab' || id === 'takedownBack' || id === 'takedownSlit' || id === 'takedownBrute';

/** A named point on the victim. The table below maps each to a bone and an offset in shares of body height, so one scene fits
 *  every soldier size. */
export type VictimPoint = 'crown' | 'head' | 'chin' | 'collar' | 'sternum' | 'belly' | 'hips' | 'back'
  | 'shoulderL' | 'shoulderR' | 'forearmL' | 'forearmR' | 'wristL' | 'wristR'
  // The katana's: the chest bone itself; the back and front of the neck; the sides of the belly; midway between his hands.
  | 'core' | 'midChest' | 'nape' | 'throat' | 'flankL' | 'flankR' | 'gun'
  // Back of the knees (`takedownBrute` hamstring slash).
  | 'kneeL' | 'kneeR'
  // The ankles: the foot bones' own origins (the whip snap's grip).
  | 'ankleL' | 'ankleR';

/** `view`: metres in view space (x right, y up, -z ahead), fixed to the screen.
 *  `on`: a point on him plus an offset in his body axes (x his left, y up, z his front), found again every frame. */
export type Anchor = { view: V3 } | { on: VictimPoint; off?: V3 }
  /** `grip`: this hand on the prop's other socket (`gripL`, `pommelL`), every frame, after the prop's own hand is placed and
   *  the scene's frame hook has run. Its key's `palm` and `fingers` are not used (the socket gives the frame). */
  | { grip: PropId; socket: string };

export interface HandKey {
  t: number;              // seconds from the scene's start
  at: Anchor;             // where the middle of the palm goes
  palm: V3;               // the way the palm faces, and
  fingers: V3;            // the way the fingers point (kit/model.ts `grasp`): view axes for `view`, his body axes for `on`
  pose: Float32Array;     // finger curls: poses.ts HANDS.x, or the scene's own from arms.ts `packPose`
  trigger?: number;       // 0..1 index finger pull
  ease?: Ease;            // how the hand gets here from the key before (default 'inOut'; in `smooth` scenes only 'snap')
  hold?: Hold;            // `smooth` scenes: the hand comes to rest here ('dead': arrives moving and stops dead)
}
export type PropId = 'pistol' | 'knife' | 'grenade'        // Ultramag, Shiv, frag: second copies built by A at load
  | 'katana' | 'claymore' | 'sheath' | 'furrow';                      // dedicated execution models
/** Rigid in that hand at its grip socket; `socket` picks which (`gripR`, or `gripRrev` for the katana's reverse grip). */
export interface PropKey { t: number; prop: PropId; hand: 'L' | 'R'; show: boolean; socket?: string }
/** How the katana is held (section 6.2 of the katana plan). */
export type KatanaGrip = 'two' | 'one' | 'reverse' | 'reversePommel';
/** Which way round each hand holds the hilt (katanaKit.ts `KatanaTurn`); a hand left out is picked. */
/** `R` may be a number 0..1: the right hand part way through sliding from `gripR` to `gripRturn` (a smooth regrip). */
export type KatanaTurn = { R?: boolean | number; L?: boolean; Rway?: 1 | -1; overhead?: boolean };

export interface Framing {
  dist: number;
  aim: VictimPoint;
  drop: number;
  /** Optional lateral offset in metres along player's right (victim's right when behind him, i.e. -X in victim body axes). */
  side?: number;
}  // feet-to-feet metres; the camera looks at `aim`; `drop`: metres the eye is lowered (a lean, a knee)
/** Offsets from the framing. `free` 0..1: how much of "aim at him" is let go. At 1 the look keeps the direction it had when
 *  it was let go and no longer follows him (the player may move under it); back at 0 it turns to him again, the short way. */
export interface CamKey {
  t: number; yaw?: number; pitch?: number; drop?: number; free?: number; ease?: Ease; hold?: Hold;
  /**
   * 0..1: how much of the eye's height is taken from him. At 1 the eye is at the height of the framing's aim point (his head
   * when it aims there), whatever his size and whether he stands or kneels, and `drop` is measured down from there (a
   * negative drop is above it): the camera looks straight at him, never down on him. At 0 (the default) the eye is the
   * player's own, less the framing's drop, as every scene before. After the kill it is where his aim point last was alive.
   */
  level?: number;
  /**
   * 0..1: how much of the framing's `drop` is given back: the player straightens up to their own height. For a scene
   * that stands a kneeling man on his feet (the face dent's collar haul): the kneel framing leans the player down to him,
   * and at 1 the eye is back at the player's own, so one set of keys frames a man who stood from the start and one hauled
   * up. At 0 (the default) the framing's drop holds for the whole scene, as every scene before.
   */
  rise?: number;
}
/** The player's body moving in a scene: metres forward (toward him at the start) and right of the stand spot. */
export interface StepKey { t: number; fwd: number; right: number; ease?: Ease; hold?: Hold }
/**
 * A key a `smooth` scene's track stops at (ExecScene.smooth). `true`: the track comes to rest at this key and leaves it from
 * rest (a still beat between two such keys with the same values). `'dead'`: it arrives at the speed it had and stops dead
 * there (the end of a dash, the stop after a cut), and leaves from rest. Every other key is passed through without stopping.
 */
export type Hold = boolean | 'dead';

/** A plane through a point on him, in his body axes (x his left, y up, z his front). `normal` is of length 1. */
export interface SlicePlane { at: VictimPoint; off?: V3; normal: V3 }

export interface VictimKey {
  t: number;
  shape: Partial<PostureShape>;   // the numbers of postures.ts `Shape`, laid over his body's base shape
                                  // (stand: flat; kneel: the `kneel` row; floor: `downed`)
  rate?: number;                  // ease rate (9 as everywhere; 22 for a jolt)
  pull?: number; lift?: number;   // metres his root is moved toward the player / up
  yaw?: number;                   // radians his root is turned from facing the player
  hold?: Hold;                    // `smooth` scenes: his root (pull, lift, yaw) comes to rest here
}

export type Cue =
  /** Sound at the sternum by default. A cutAt cue plays dry and stops before other cues at that scene time. */
  /** `plate`: heard only while he still wears armour there (`plate`) or only once it is off him (`bare`). */
  | { t: number; sound: string; at?: VictimPoint | 'player'; volume?: number; pitch?: number; cutAt?: number; on?: { plate?: 'head' | 'chest'; bare?: 'head' | 'chest' } }
  | { t: number; shake: number } | { t: number; kick: readonly [number, number] } | { t: number; fov: readonly [number, number] }
  | { t: number; blood: VictimPoint; amount: number; dir?: V3 }                       // fx only
  | {
      t: number;
      mark: VictimPoint;
      severity: number;
      type: DamageType;
      /** Optional exact entry anchor (victim point + bone-axis offset) instead of `mark`. */
      entry?: { at: VictimPoint; off?: V3 };
      /** Optional explicit bone index for the wound (e.g. `HB.neck` or `HB.head`). */
      bone?: number;
      /** Optional inward blade direction in victim body axes. */
      dir?: V3;
      stab?: Omit<NonNullable<DamageInfo['stab']>, 'edge'> & {
        /** Blade edge and optional outward spurt direction in victim body axes. */
        edge?: V3;
        spurt?: V3;
        /** Scene time when the tip clears this wound. Re-sample the same anchor without dealing another hit. */
        withdrawAt?: number;
      };
    }                                                                                 // gore.wound: a mark, never a hit
  | { t: number; say: 'victim' | 'witness' | 'grabbed' }                              // executions/voice.ts
  | { t: number; call: string };                                                      // hooks.cue(api, name)

export interface KillSpec {
  type: DamageType; region: GoreRegion; at: VictimPoint;
  dir: V3;                // his body axes
  force: number;          // newton-seconds, as every DamageInfo
  over: number;           // damage = his health + over
  gib?: boolean;
  /** Launch velocity in m/s. Optional angular velocity in rad/s about the hips, in the victim's frame. */
  fling?: { speed: number; dir: V3; up: number; spin?: V3 };
  /** The kill cuts him in two on this plane (`DamageInfo.slicePlaneNormal` and the point). */
  slice?: SlicePlane;
  /** Up to 3 more planes (the thousand cuts), and seconds hung together, m/s apart, m/s along the cut (piece E3). */
  more?: readonly SlicePlane[];
  hold?: number;
  part?: number;
  slide?: number;
  /**
   * The banana peel (gore/peel.ts): the cut stops at its low end (`at` on him; default his trunk's line at the kill point's
   * height) and he comes apart as his hips and legs and two tops that fold out from it, up to `angle` radians, turned out
   * at `spin` rad/s. Not with `more`. `reveal`: the cut torn open (turned lip, ribs, organs, guts, a fountain).
   */
  hinge?: true | { at?: VictimPoint; angle?: number; spin?: number };
  reveal?: boolean;
  /**
   * With `slice`: cut but held whole where he stood (gore/cleave.ts) until the scene opens him and lets him go
   * (`katanaBisect`). Work it out ahead with `api.precut(planes, { cleave: true })`.
   */
  cleave?: boolean;
  /**
   * With `more`: the pieces held as the katana multi-slash holds them (`DamageInfo.sliceOpts.spray`): a seam on every line,
   * the lines spraying `step` s apart from `lead` s before they part at `hold`, highest first, with the slice spray's hiss;
   * `lines` are drawn and spray but are not cut. Precut it with `api.precut(planes, { spray: true })`.
   */
  spray?: { lead?: number; step?: number; lines?: readonly SlicePlane[] };
  /**
   * He drops at once as a ragdoll seizing this way (`DamageInfo.deathSeize`, gore/seize.ts), never dying on his feet: the
   * katana disarm's cut throat.
   */
  seize?: SeizeOptions;
  /**
   * Guarantee a head burst. Shots use the damage model. Blunt scenes mount their own stump.
   * Neither case rolls a head-injury seizure.
   */
  headBurst?: boolean;
}

/** What decides which scenes a man allows and how likely each is (pick.ts). */
export type ExecState = 'surrendered' | 'cower' | 'mortal' | 'hurt' | 'panic' | 'floor' | 'downed' | 'fours' | 'takedown';
export interface PickFacts {
  /** Player bearing relative to the standing target before searching for a clear spot. */
  readonly approachAngle?: number;
  readonly body: Body;
  readonly state: ExecState;
  /** His head is on and whole: a pistol under the chin needs one. */
  readonly headWhole: boolean;
  /** Arms still on: `armR` is the arm at the player's right hand (his left), `armL` the other. */
  readonly armR: boolean;
  readonly armL: boolean;
  /** place.ts found a clear kick lane for him (the grenade). */
  readonly lane: boolean;
  /** What the player has in hand. */
  readonly weapon: WeaponId;
  readonly type: EnemyId;
  /** The katana's energy blade (`swordEnergy`) is fitted. Optional only so the older scenes' test facts still build; the
   *  core always sets it. */
  readonly energy?: boolean;
  /** He still holds his long gun (the disarm needs one to knock away). Optional as `energy`; the core always sets it. */
  readonly armed?: boolean;
  /** A fitted Furrow takes its own pool in either stance. */
  readonly bayonet?: boolean;
  /** He lies face down and the player is behind him, at his feet end. Optional as `energy`; the core always sets it. */
  readonly behind?: boolean;
  /** Both his legs are whole, hip to foot. Optional as `energy`; the core always sets it. */
  readonly legs?: boolean;
  /** An Elite Troop: on the floor he only allows the `grip` scenes. */
  readonly elite?: boolean;
  /** He came in on the Gaff's hook: only the `haul` scenes, and nobody else gets them. */
  readonly hauled?: boolean;
  /** The hook is in his chest or belly, where a scene can get hold of it. */
  readonly hookInTrunk?: boolean;
  /** Tacker uses its two-hand pose with the stock upgrade. */
  readonly tackerStock?: boolean;
}

/** A window of a scene where the blade cuts, for the measurements (`metrics()`: edgeLead, windup, cutTip, stop, planeErr). */
export interface CutWindow {
  from: number;
  to: number;
  /** Flat side first on purpose (the bat on the rifle). */
  flat?: boolean;
  /** A return cut with the opposite edge of the double-edged Claymore (+Y in model space). */
  backEdge?: boolean;
  /** Point first: a thrust (the stab's plunge, the skewer's run-through). The point, not the edge, must lead: the travel
   *  within 15 degrees of the blade's line, guard to point (`metrics().edgeLead` measures that here). */
  thrust?: boolean;
  /** Metres the point must travel, where less than 1.0 (a thrust, a tip cut). */
  tip?: number;
  /** Starts from the end of the cut before: no wind-up is measured. */
  noWind?: boolean;
  /** Runs straight into the next move: no stop is measured. */
  noStop?: boolean;
}

export interface ExecScene {
  readonly approach?: import('./approach').Approach;
  id: ExecId;
  /** Resolve timing and animation together once the placement is committed. Takes keep the same id and framing. */
  selectTake?(ctx: Ctx, spot: THREE.Vector3): ExecScene;
  /** Vertical jump from the stand spot, landing on killAt. */
  hop?: { takeoff: number; height: number };
  /** Paired player and get-up tracks, sampled in the victim's local frame. */
  fours?: import('./fours/actor').Take;
  placeholder?: boolean;
  bodies: readonly Body[];
  length: number;         // seconds the player is held, at most 1.6 (2.1 with `blade`)
  fov?: number;           // degrees, both cameras, for the scene (default 70; 60 to 80)
  killAt: number;         // one kill, at this time (or fatal moment when `ragdollAt` is later)
  /**
   * Optional time >= killAt when the ragdoll handoff (`kill()`) fires so the victim can stay held up until dropped. It may
   * be after `length`, in the scene's `tail`: the player is free and he is still the scene's, alive on his posture keys,
   * `doomed` (a wave does not wait on him), until the handoff kills him (the katana disarm's man on his knees).
   */
  ragdollAt?: number;
  /** Keep looking at the contact until the prop is clear, then ease the view back to level. */
  levelOutAt?: number;
  drawAt: number;         // the gun starts back up (length - 0.15)
  framing: Partial<Record<Body, Framing>>;
  allowed?(f: PickFacts): boolean;     // head whole, the arm still on, a clear kick lane
  weight?(f: PickFacts): number;       // spec section 4
  camera: readonly CamKey[]; left: readonly HandKey[]; right: readonly HandKey[];
  props: readonly PropKey[]; victim: readonly VictimKey[]; cues: readonly Cue[];
  kill: KillSpec | null;               // null: the scene kills in a hook (the grenade's blast)
  /** Optional (stage A addition): the moment and place the scene's prop meets him, for `metrics().muzzleGap` (cm from the
   *  prop's `socket`, default 'muzzle', to the point on him at `t`). The pistol's muzzle under his jaw, the knife's tip. */
  contact?: { t: number; at: VictimPoint; off?: V3; prop?: PropId; socket?: string };
  tail?: number;                       // seconds `hooks.frame` keeps running after the player is free (the grenade's fuse)
  /** Offered only with one of these in hand, and then only such scenes are drawn from (pick.ts). */
  weapons?: readonly WeaponId[];
  /** The wider distances of FRAMING_RANGE_BLADE and up to MAX_LENGTH_BLADE. */
  blade?: boolean;
  /** A bare-hand scene of several blows, or with a long aftermath (the head chop): up to MAX_LENGTH_LONG. */
  long?: boolean;
  /**
   * The scene has a downed man's ragdoll in its hands (`GoreSystem.grapple`) and moves him itself, off the floor and back: he is
   * made a ragdoll if he is not one yet, and is never let go of for being lifted. For Elites on the floor; F is held to start it.
   * Up to MAX_LENGTH_GRIP.
   */
  grip?: boolean;
  /** Which way his crown points in a `grip` scene, degrees right of the way the player looks: the player goes round to that side. */
  crown?: number;
  /** The look stays on him after the kill too, until `levelOutAt`: it is worth seeing. */
  aimAfter?: boolean;
  /**
   * He arrives on the Gaff's hook: the player stays where they are, and he covers the last metres to his spot in the scene's
   * first moments at the speed the reel had him at (his root eases out over the glide, never from rest).
   */
  haul?: boolean;
  /** Carry the player down onto the target from a real dive. Framing distance is the camera lean. */
  air?: boolean;
  /** Rear knife takedown: player glides behind victim without turning or sliding him; uses GLIDE_TAKEDOWN and stealth rules. */
  takedown?: boolean;
  /**
   * Played from behind a man lying face down: the player is put at his feet end (`framing.dist` back from where he lies, for
   * a 1.85 m man; more for a taller one), and his body keeps its place and heading. Offer it with `allowed: f => f.behind`.
   * Uses FRAMING_RANGE_BEHIND.
   */
  behind?: boolean;
  /**
   * Straight lines that must be clear of the world for the scene to be placed, in the player's frame at the stand spot (x
   * right, y up from its floor, z ahead): the room a swing needs.
   */
  room?: readonly { from: V3; to: V3 }[];
  /**
   * The look let go (`CamKey.free`) goes level, straight ahead from the stand spot, instead of holding the direction it had:
   * the camera keys then say where to look, whatever his size or where his body is.
   */
  freeLevel?: boolean;
  /** The player's body moves along these keys; every key must be free (place.ts) or the scene is not offered. */
  steps?: readonly StepKey[];
  /**
   * The keyed tracks (hands, camera, steps, his root) pass through their keys without stopping: one smooth curve through
   * all of a track's keys (`smoothAt`), its speed carried through each key, never past a key's value, instead of an eased
   * segment from key to key that stops at every one. A key with `hold` still stops; a key's `ease` is not used, but 'snap'.
   * Off by default: every scene without it plays exactly as before.
   */
  smooth?: boolean;
  /**
   * Seconds the look trails the framing's aim point by (a low-pass on it, 0.05 to 0.1): his shaking and the jolt of a blow
   * do not shake the camera, and a big move of his is followed with a soft start and a settle. Left out: followed exactly,
   * frame by frame, as every scene before.
   */
  follow?: number;
  /** A man lying where he fell: the player stands beside this point; his body is left where it is. */
  ground?: { anchor: VictimPoint };
  /** His gun is not dropped at the start (`api.dropGun` throws it later). */
  keepsGun?: boolean;
  /**
   * The scene starts with the sheathed sword already in the hands: the arms' camera goes to the scene's field of view with
   * the glide instead of snapping once the gun is down, and he hides what is behind him from the tap.
   */
  sheathed?: boolean;
  /** His root's backward `pull` is held to the room behind him at the start: a wall there shortens it (place.ts). */
  roomBehind?: boolean;
  /** When the blade cuts, for the measurements. */
  cuts?: readonly CutWindow[];
  /** Windows where the table asks the blade to turn about its own length (the stab's twist): `bladeRoll` leaves them out,
   *  `bladeTurn` measures them. */
  turns?: readonly { from: number; to: number }[];
  /** The scene's clock stops here for as long as `hooks.wait` says so: a man being turned over first, however long that takes. */
  waitAt?: number;
  hooks?: {
    begin?(api: SceneApi): void;
    wait?(api: SceneApi): boolean;
    /** After his animation and before the hands are placed: a scene that lays his bones itself, so a grip is on him as drawn. */
    pose?(api: SceneApi, t: number): void;
    frame?(api: SceneApi, t: number, dt: number): void;   // after the tracks are sampled, before the arms are solved
    cue?(api: SceneApi, name: string): void;
    killed?(api: SceneApi): void;
    /** Runs inside `Executions.abort()` BEFORE the fallback kill & ragdoll handoff (e.g. restore bone twists before corpse creation). */
    abort?(api: SceneApi): void;
    end?(api: SceneApi, aborted: boolean): void;
  };
}

/** What a hook may use. Nothing else in the game is reached from a scene file. */
export interface SceneApi {
  readonly approach?: import('./approach').Approach;
  readonly ctx: Ctx; readonly enemy: EnemyInstance; readonly char: CharacterInstance; readonly body: Body;
  /** Where the player stands for the scene, and the way they face there. */
  readonly stand?: { readonly spot: THREE.Vector3; readonly yaw: number };
  point(p: VictimPoint, out: THREE.Vector3): THREE.Vector3;             // world
  toView(world: THREE.Vector3, out: THREE.Vector3): THREE.Vector3;      // world to view space (the inverse of rig.toWorld)
  hand(side: 'L' | 'R'): { position: THREE.Vector3; quaternion: THREE.Quaternion; relief?: number; anchorSleeve?: boolean; shoulderOffset?: THREE.Vector3; forearm?: THREE.Vector3 };  // this frame's target, view space: writable
  prop(id: PropId): Model;                                              // its parts and sockets (slide, muzzle, blade)
  killNow(spec?: KillSpec): void;                                       // the one kill, through the damage model
  explode(at: THREE.Vector3, radius: number, damage: number): void;     // source execute_<id>, never hurts the player
  readonly lane: THREE.Vector3 | null;                                  // the clear kick direction, if place.ts found one
  readonly limb: CorpseHit | null;                                      // the piece the scene's last `sever` made (headRip)
  sever(region: GoreRegion): void; holdLimb(viewPoint: THREE.Vector3 | null, velocity?: THREE.Vector3): void;
  /** Optional (stage A addition): give the reward now rather than at the kill (the grenade's, at the kick). Once a scene. */
  reward?(): void;
  /** Optional: cut whatever the victim is saying right now (e.g. neck snap before decapitation). */
  silence?(): void;
  /** Optional: his head cut half off, still on by the side of his neck toward `intact` (his body axes), hanging there. */
  halfSever?(intact: V3): void;
  /**
   * Optional: his head built to split in a Y from the throat up (gore/ysplit.ts), as he is now; the scene mounts it and
   * opens it. Null where it cannot be (a machine, a head already gone). Seared with the energy blade.
   */
  headSplit?(): HeadSplit | null;

  // The katana's (piece E1). Each is a no-op while the engine piece it reaches (E2 the hands, E3 the gore) is missing.
  /** The energy blade is fitted. */
  readonly energy: boolean;
  readonly katana: KatanaApi;
  /** The point on his drawn surface straight above the point's bone (a lying man's chest top), world. */
  topOf(p: VictimPoint, out: THREE.Vector3): THREE.Vector3;
  /** His body axes (from his root's yaw) to the world. */
  bodyDir(d: V3, out: THREE.Vector3): THREE.Vector3;
  /** A crescent flash on him (`fx.slash`): centred on the plane's point, in the plane, from `start` (his body axes). */
  crescent(plane: SlicePlane, start: V3, arc: number, radius: number, kind: SlashKind): void;
  /** A thin cut line where the plane meets his skin (a glowing seam with the energy blade). He is not hurt. E3. */
  cutLine(plane: SlicePlane): void;
  /**
   * The cut worked out ahead, while he is still drawn whole. E3. For a peel, pass the kill's `hinge` and `reveal` too (the
   * same as its `KillSpec`), and only the kill's own plane.
   */
  precut(planes: readonly SlicePlane[], peel?: { hinge?: KillSpec['hinge']; reveal?: boolean; spray?: boolean; cleave?: boolean }): void;
  /** A long opening from one point to another, guts out, the body in one piece. E3. */
  tear(from: VictimPoint, to: VictimPoint): void;
  /**
   * A wide pulsing fan from the front of his neck along `dir` (his body axes). E3. `pulse`: no fan, a heartbeat instead (one
   * or two jets and the rope on each beat, weakening) and the blood pouring down his front: a man left bleeding out.
   */
  throatSpray(dir: V3, opts?: { pulse?: boolean }): void;
  /** The blood shake's line: from the blade's point, the way it was moving on the last frame, laid on the floor. E3. */
  flick(length: number): void;
  /** His gun leaves his hands, thrown along `dir` (his body axes) at `speed` m/s. */
  dropGun(dir: V3, speed: number): void;
  /** Immediately bursts every armour plate or worn helmet the world-space blade line `from -> to` crosses, now. */
  burstPlatesAlong?(from: THREE.Vector3, to: THREE.Vector3, dir?: THREE.Vector3): number;
  /** Bursts any armour plate still worn on him that the stab ray through `point` along `dir` (world) crosses. */
  burstStabPlates?(point: THREE.Vector3, dir: THREE.Vector3): number;
}

/** The katana in the scene's hands (piece E2's hand layer, through the core). */
export interface KatanaApi {
  /**
   * The right hand placed so the guard is at `guard`, the blade along `dir`, the edge facing `edge`: view space. In `one`
   * and `two` each hand takes the hilt whichever way round keeps its wrist straight (katanaKit.ts `poseKatana`); `turn`
   * fixes that for a hand (true: turned half a turn about the hilt, `gripRturn`/`gripLturn`) so it cannot flip mid-move.
   */
  pose(guard: THREE.Vector3, dir: THREE.Vector3, edge: THREE.Vector3, grip: KatanaGrip, turn?: KatanaTurn): void;
  /** The same, from world space (a stab placed on a body lying anywhere). */
  poseOn(at: THREE.Vector3, dir: THREE.Vector3, edge: THREE.Vector3, grip: KatanaGrip, turn?: KatanaTurn): void;
  /** Read a moving socket into a view-space wrist target. */
  flightGrip(socket: string, position: THREE.Vector3, rotation: THREE.Quaternion): void;
  /** Free flight in view space. Pass null to return the prop to the grip. */
  flight(guard: THREE.Vector3 | null, rotation?: THREE.Quaternion): void;
  /** The blade drawn only this far from the guard; null draws it whole. */
  clip(metres: number | null): void;
  /** The afterimage ribbon. `life`: seconds a point of it lasts (left out: 0.18 for steel, 0.24 for the energy blade). */
  trail(on: boolean, life?: number): void;
  /** 0..1 blood on the blade; 0 clears it. */
  blood(amount: number): void;
  /** The energy blade's length 0..1. */
  beam(amount: number): void;
  /** The point, world. */
  tip(out: THREE.Vector3): THREE.Vector3;
}

// ---------------------------------------------------------------------------------------------
// Limits every scene is checked against (build plan section 6)
// ---------------------------------------------------------------------------------------------

/** The longest a player is held. */
export const MAX_LENGTH = 1.6;
/** The longest a katana (`blade`) scene holds the player (owner, 2026-12-05). */
export const MAX_LENGTH_BLADE = 2.1;
/** The longest a `long` scene holds the player (owner, 2026-12-05: up to 2.4 s if its three blows need it). */
export const MAX_LENGTH_LONG = 2.4;
/** The longest a `grip` scene holds the player (owner, 2026-12-27: these may be slow, Elites are small bosses). */
export const MAX_LENGTH_GRIP = 7;
/** The longest a scene may run: its own limit. */
export const maxLength = (s: Pick<ExecScene, 'blade' | 'long' | 'grip'>): number => (s.grip ? MAX_LENGTH_GRIP : s.long ? MAX_LENGTH_LONG : s.blade ? MAX_LENGTH_BLADE : MAX_LENGTH);
/** Default field of view of a scene, and the range a scene may pick in. */
export const SCENE_FOV = 70;
export const FOV_RANGE: readonly [number, number] = [60, 80];
/** Framing ranges by body: feet-to-feet distance and eye drop, metres. */
export const FRAMING_RANGE: Record<Body, { dist: readonly [number, number]; drop: readonly [number, number] }> = {
  stand: { dist: [0.5, 0.62], drop: [0, 0.1] },
  kneel: { dist: [0.45, 0.55], drop: [0, 0.4] },
  floor: { dist: [0.45, 0.65], drop: [0, 0.9] },
  fours: { dist: [0.85, 1.65], drop: [0, 0.65] },
  downed: { dist: [0.45, 0.65], drop: [0, 0.25] },
  air: { dist: [0, 0.3], drop: [0, 0.35] },
  back: { dist: [0.35, 0.9], drop: [0, 0.25] },
};
/** The katana's wider distances (a blade reaches further than a fist or a muzzle); the drops as above. */
export const FRAMING_RANGE_BLADE: Record<Body, { dist: readonly [number, number]; drop: readonly [number, number] }> = {
  stand: { dist: [0.5, 1.5], drop: FRAMING_RANGE.stand.drop },
  kneel: { dist: [0.45, 1.3], drop: FRAMING_RANGE.kneel.drop },
  floor: { dist: [0.45, 0.9], drop: FRAMING_RANGE.floor.drop },
  fours: FRAMING_RANGE.fours,
  downed: { dist: [0.45, 0.9], drop: FRAMING_RANGE.downed.drop },
  air: FRAMING_RANGE.air,
  back: { dist: [0.35, 0.9], drop: FRAMING_RANGE.back.drop },
};
/** A `behind` scene stands back at his feet: his position is near his chest, and his legs lie more than a metre behind it. */
export const FRAMING_RANGE_BEHIND: { dist: readonly [number, number]; drop: readonly [number, number] } = { dist: [1.2, 1.9], drop: [0, 0.95] };
/** A `grip` scene kneels over him. */
export const FRAMING_RANGE_GRIP: { dist: readonly [number, number]; drop: readonly [number, number] } = { dist: [0.2, 0.75], drop: [0, 1] };
/** Most extra slice planes a kill may carry. */
export const MAX_MORE = 3;
/**
 * The furthest a palm may be keyed from the eye (metres) while its hand is in the lower half of the screen, before the
 * sleeve's cut upper end slides onto the screen (`Arm.solve` slides the shoulder toward a far target). Measured over the
 * whole lower half of the screen at the widest scene field of view, 80 degrees (weapons/viewmodels/execution.test.ts: 0.76 m to
 * the palm less the 6.7 cm from palm to wrist; at 70 degrees it is 0.77, at 60 0.85); docs/notes/executions.md "Reach". The
 * scene contract test holds every keyed spot on the screen to it, and `metrics().armEndSeen` checks every frame live.
 */
export const REACH = 0.69;
/** The glide into place, and the hold on his root before the kill so the ragdoll starts from a still body. */
export const GLIDE = 0.2;
/** Time to close the last horizontal gap above the victim while falling. */
export const GLIDE_AIR = 0.07;
/** Snappier glide for rear takedowns: closes 2 m cleanly before the grab lands. */
export const GLIDE_TAKEDOWN = 0.18;
export const ROOT_STILL = 0.1;

// ---------------------------------------------------------------------------------------------
// Eases and keys
// ---------------------------------------------------------------------------------------------

export function ease(kind: Ease | undefined, t: number): number {
  const u = clamp(t);
  switch (kind ?? 'inOut') {
    case 'linear': return u;
    case 'in': return inQuad(u);
    case 'out': return outQuad(u);
    case 'outBack': return outBack(u);
    case 'snap': return u < 1 ? 0 : 1;
    default: return inOut(u);
  }
}

/** The span of keys `t` falls in, and how far through it (eased by the later key): written into `out`. */
export interface Span { a: number; b: number; u: number }
export function span(keys: readonly { t: number; ease?: Ease }[], t: number, out: Span): Span {
  const n = keys.length;
  if (n === 0) { out.a = out.b = -1; out.u = 0; return out; }
  if (t <= keys[0]!.t) { out.a = out.b = 0; out.u = 0; return out; }
  for (let i = 1; i < n; i++) {
    const k = keys[i]!;
    if (t < k.t) {
      const p = keys[i - 1]!;
      out.a = i - 1;
      out.b = i;
      out.u = ease(k.ease, (t - p.t) / Math.max(1e-6, k.t - p.t));
      return out;
    }
  }
  out.a = out.b = n - 1;
  out.u = 0;
  return out;
}

/** The camera's offsets from the framing at `t`: yaw, pitch, drop (radians, radians, metres). */
export function sampleCamera(keys: readonly CamKey[], t: number, out: THREE.Vector3, s: Span = _span): THREE.Vector3 {
  span(keys, t, s);
  if (s.a < 0) return out.set(0, 0, 0);
  const a = keys[s.a]!, b = keys[s.b]!;
  const u = s.u;
  return out.set(
    (a.yaw ?? 0) + ((b.yaw ?? 0) - (a.yaw ?? 0)) * u,
    (a.pitch ?? 0) + ((b.pitch ?? 0) - (a.pitch ?? 0)) * u,
    (a.drop ?? 0) + ((b.drop ?? 0) - (a.drop ?? 0)) * u,
  );
}
const _span: Span = { a: -1, b: -1, u: 0 };

/** How much of "aim at him" is let go at `t` (0..1): 0 before the first key and with no keys that set it. */
export function sampleFree(keys: readonly CamKey[], t: number, s: Span = _span): number {
  span(keys, t, s);
  if (s.a < 0) return 0;
  const a = keys[s.a]!.free ?? 0, b = keys[s.b]!.free ?? 0;
  return clamp(a + (b - a) * s.u);
}

/**
 * The player's step at `t`, into `out`: x metres forward, z metres right of the stand spot, eased in from the spot to the
 * first key; y the floor under it, from `ys` (the floor under each key) and `y0` (the spot's), when given.
 */
export function sampleSteps(
  keys: readonly StepKey[] | undefined, t: number, out: THREE.Vector3, ys?: readonly number[], y0 = 0, s: Span = _span,
): THREE.Vector3 {
  if (!keys || keys.length === 0) return out.set(0, y0, 0);
  const f = keys[0]!;
  if (t <= f.t) {
    // Eased in from the stand spot to the first key, as his own first posture key is.
    const w = f.t > 0 ? ease(f.ease, t / f.t) : 1;
    return out.set(f.fwd * w, y0 + ((ys?.[0] ?? y0) - y0) * w, f.right * w);
  }
  span(keys, t, s);
  const a = keys[s.a]!, b = keys[s.b]!;
  const ya = ys?.[s.a] ?? y0, yb = ys?.[s.b] ?? y0;
  return out.set(a.fwd + (b.fwd - a.fwd) * s.u, ya + (yb - ya) * s.u, a.right + (b.right - a.right) * s.u);
}

// ---------------------------------------------------------------------------------------------
// The smooth mode (ExecScene.smooth): one curve through all of a track's keys
// ---------------------------------------------------------------------------------------------

/** A key of any track, as the smooth mode reads it. */
export interface TimedKey { t: number; ease?: Ease; hold?: Hold }

/** The index of the key that starts the segment `t` is in: -1 before the first key, the last key's at and after it. */
export function segmentAt(keys: readonly TimedKey[], t: number): number {
  for (let i = keys.length - 1; i >= 0; i--) if (t >= keys[i]!.t) return i;
  return -1;
}

/**
 * The speed a channel has at key `i` (value per second), leaving it (`out`) or arriving (`!out`), from its neighbours'
 * values (`prev`, `v`, `next`; NaN where there is none): the time-weighted mean of the two slopes either side, so the curve
 * passes through the key moving; 0 where the channel turns back or stands still on either side, at the first and last keys
 * and at a `hold`; a `'dead'` hold arrives at the slope it came in on and leaves from rest.
 */
function keySpeed(keys: readonly TimedKey[], i: number, prev: number, v: number, next: number, out: boolean): number {
  const k = keys[i]!;
  const hasPrev = i > 0 && !Number.isNaN(prev), hasNext = i < keys.length - 1 && !Number.isNaN(next);
  const h0 = hasPrev ? k.t - keys[i - 1]!.t : 0, h1 = hasNext ? keys[i + 1]!.t - k.t : 0;
  const d0 = hasPrev && h0 > 1e-9 ? (v - prev) / h0 : 0;
  const d1 = hasNext && h1 > 1e-9 ? (next - v) / h1 : 0;
  if (k.hold === true) return 0;
  if (k.hold === 'dead') return out ? 0 : d0;
  if (!hasPrev || !hasNext || d0 * d1 <= 0) return 0;
  // Held to three times the gentler slope either side (Fritsch and Carlson): neither segment it joins can then go past a
  // key's value, and both share this one speed, so there is no kink at the key.
  const m = (d0 * h1 + d1 * h0) / (h0 + h1);
  const lim = 3 * Math.min(Math.abs(d0), Math.abs(d1));
  return Math.abs(m) > lim ? Math.sign(m) * lim : m;
}

/**
 * One segment of a smooth track, from key `a` to key `a + 1`, at `t`: a cubic through the two values (`va`, `vb`) leaving and
 * arriving at the keys' speeds (`keySpeed`, from `vPrev` and `vNext`, the values either side; each key's speed is shared by
 * the two segments it joins and small enough that neither overshoots). A segment whose end key `snap`s keeps the first
 * value until then.
 */
export function smoothSegment(keys: readonly TimedKey[], a: number, t: number, vPrev: number, va: number, vb: number, vNext: number): number {
  const b = a + 1;
  const ta = keys[a]!.t, h = keys[b]!.t - ta;
  if (keys[b]!.ease === 'snap' || h <= 1e-9) return t < keys[b]!.t ? va : vb;
  const d = (vb - va) / h;
  let ma = keySpeed(keys, a, vPrev, va, vb, true);
  let mb = keySpeed(keys, b, va, vb, vNext, false);
  // A flat segment stays flat; a speed the wrong way (a neighbour's value given out of turn) is none.
  if (Math.abs(d) < 1e-12) ma = mb = 0;
  else {
    if (ma / d < 0) ma = 0;
    if (mb / d < 0) mb = 0;
  }
  const u = Math.min(1, Math.max(0, (t - ta) / h)), u2 = u * u, u3 = u2 * u;
  return (2 * u3 - 3 * u2 + 1) * va + (u3 - 2 * u2 + u) * h * ma + (-2 * u3 + 3 * u2) * vb + (u3 - u2) * h * mb;
}

/** A channel of a smooth track at `t` (`get` reads it off a key): the first key's value before it, the last's after it. */
export function smoothAt<K extends TimedKey>(keys: readonly K[], t: number, get: (k: K) => number): number {
  const n = keys.length;
  if (n === 0) return 0;
  const a = segmentAt(keys, t);
  if (a < 0) return get(keys[0]!);
  if (a >= n - 1) return get(keys[n - 1]!);
  return smoothSegment(keys, a, t, a > 0 ? get(keys[a - 1]!) : NaN, get(keys[a]!), get(keys[a + 1]!), a + 2 < n ? get(keys[a + 2]!) : NaN);
}

const camYaw = (k: CamKey): number => k.yaw ?? 0;
const camPitch = (k: CamKey): number => k.pitch ?? 0;
const camDrop = (k: CamKey): number => k.drop ?? 0;
const camFree = (k: CamKey): number => k.free ?? 0;
const camLevel = (k: CamKey): number => k.level ?? 0;
const camRise = (k: CamKey): number => k.rise ?? 0;

/** `sampleCamera` for a smooth scene. */
export function sampleCameraSmooth(keys: readonly CamKey[], t: number, out: THREE.Vector3): THREE.Vector3 {
  if (keys.length === 0) return out.set(0, 0, 0);
  return out.set(smoothAt(keys, t, camYaw), smoothAt(keys, t, camPitch), smoothAt(keys, t, camDrop));
}
/** `sampleFree` for a smooth scene. */
export const sampleFreeSmooth = (keys: readonly CamKey[], t: number): number => clamp(smoothAt(keys, t, camFree));

/** The camera's offsets and its let-go share for a scene, in its own mode. */
export function cameraAt(scene: { camera: readonly CamKey[]; smooth?: boolean }, t: number, out: THREE.Vector3): THREE.Vector3 {
  return scene.smooth ? sampleCameraSmooth(scene.camera, t, out) : sampleCamera(scene.camera, t, out);
}
export function freeAt(scene: { camera: readonly CamKey[]; smooth?: boolean }, t: number, s?: Span): number {
  return scene.smooth ? sampleFreeSmooth(scene.camera, t) : sampleFree(scene.camera, t, s);
}

/** How much of the eye's height is his (`CamKey.level`) at `t`, 0..1, in the scene's own mode. */
export function levelAt(scene: { camera: readonly CamKey[]; smooth?: boolean }, t: number, s: Span = _span): number {
  if (scene.smooth) return clamp(smoothAt(scene.camera, t, camLevel));
  span(scene.camera, t, s);
  if (s.a < 0) return 0;
  const a = scene.camera[s.a]!.level ?? 0, b = scene.camera[s.b]!.level ?? 0;
  return clamp(a + (b - a) * s.u);
}

/** How much of the framing's drop is given back (`CamKey.rise`) at `t`, 0..1, in the scene's own mode. */
export function riseAt(scene: { camera: readonly CamKey[]; smooth?: boolean }, t: number, s: Span = _span): number {
  if (scene.smooth) return clamp(smoothAt(scene.camera, t, camRise));
  span(scene.camera, t, s);
  if (s.a < 0) return 0;
  const a = scene.camera[s.a]!.rise ?? 0, b = scene.camera[s.b]!.rise ?? 0;
  return clamp(a + (b - a) * s.u);
}

/**
 * Where a smooth scene's steps are at `t` (after the first key): the leg (`leg`, as `legAt` numbers them: leg j ends at key
 * j) and how far along it (`frac`), from one smooth curve of the distance travelled along the legs, so the player stays on
 * the straight legs placement tested, passes each key without stopping and stops at a `hold`.
 */
export function stepLegSmooth(keys: readonly StepKey[], t: number, out: { leg: number; frac: number }): void {
  const n = keys.length;
  const a = segmentAt(keys, t);
  if (a >= n - 1) {
    out.leg = n - 1;
    out.frac = 1;
    return;
  }
  const da = travelTo(keys, a), db = da + Math.hypot(keys[a + 1]!.fwd - keys[a]!.fwd, keys[a + 1]!.right - keys[a]!.right);
  const prev = a > 0 ? travelTo(keys, a - 1) : NaN;
  const next = a + 2 < n ? db + Math.hypot(keys[a + 2]!.fwd - keys[a + 1]!.fwd, keys[a + 2]!.right - keys[a + 1]!.right) : NaN;
  const d = smoothSegment(keys, a, t, prev, da, db, next);
  out.leg = a + 1;
  out.frac = db - da > 1e-9 ? Math.min(1, Math.max(0, (d - da) / (db - da))) : 1;
}

/** Metres along the legs from the first key to key `i` (worked out as needed: no arrays). */
function travelTo(keys: readonly StepKey[], i: number): number {
  let d = 0;
  for (let j = 1; j <= i; j++) d += Math.hypot(keys[j]!.fwd - keys[j - 1]!.fwd, keys[j]!.right - keys[j - 1]!.right);
  return d;
}

const _leg = { leg: 0, frac: 0 };
/** `sampleSteps` for a smooth scene: eased in from the spot to the first key as before, then `stepLegSmooth`. */
export function sampleStepsSmooth(
  keys: readonly StepKey[] | undefined, t: number, out: THREE.Vector3, ys?: readonly number[], y0 = 0,
): THREE.Vector3 {
  if (!keys || keys.length === 0 || t <= keys[0]!.t) return sampleSteps(keys, t, out, ys, y0);
  stepLegSmooth(keys, t, _leg);
  const b = keys[_leg.leg]!, a = keys[Math.max(0, _leg.leg - 1)]!;
  const u = _leg.frac;
  const ya = ys?.[Math.max(0, _leg.leg - 1)] ?? y0, yb = ys?.[_leg.leg] ?? y0;
  return out.set(a.fwd + (b.fwd - a.fwd) * u, ya + (yb - ya) * u, a.right + (b.right - a.right) * u);
}

/** The player's step for a scene, in its own mode. */
export function stepsAt(scene: { steps?: readonly StepKey[]; smooth?: boolean }, t: number, out: THREE.Vector3, ys?: readonly number[], y0 = 0, s?: Span): THREE.Vector3 {
  return scene.smooth ? sampleStepsSmooth(scene.steps, t, out, ys, y0) : sampleSteps(scene.steps, t, out, ys, y0, s);
}

/** The player's flat forward and right at a yaw (the player's convention: forward is -Z at 0), into `fwd` and `right`. */
export function playerAxes(yaw: number, fwd: THREE.Vector3, right: THREE.Vector3): void {
  fwd.set(-Math.sin(yaw), 0, -Math.cos(yaw));
  right.set(Math.cos(yaw), 0, -Math.sin(yaw));
}

// ---------------------------------------------------------------------------------------------
// Points on him
// ---------------------------------------------------------------------------------------------

/** A point: a bone (or the middle of two), plus an offset in shares of his height, in that bone's axes (x his left, y up, z his front). */
interface PointDef { bone: number; to?: number; off: V3 }
const H = 1.85;
/**
 * Measured on the humanoid rig (characters/rig.ts, 1.85 m at scale 1): head bone at 1.62 m with the skull's centre 9 cm
 * over it, chest bone at 1.25 m with its front 0.14 m ahead, neck at 1.53 m.
 */
export const VICTIM_POINTS: Readonly<Record<VictimPoint, PointDef>> = {
  crown: { bone: HB.head, off: [0, 0.2 / H, 0.015 / H] },
  head: { bone: HB.head, off: [0, 0.09 / H, 0.015 / H] },
  chin: { bone: HB.head, off: [0, 0.005 / H, 0.09 / H] },
  collar: { bone: HB.chest, off: [0, 0.24 / H, 0.12 / H] },
  sternum: { bone: HB.chest, off: [0, 0.13 / H, 0.14 / H] },
  belly: { bone: HB.spine, off: [0, 0.06 / H, 0.13 / H] },
  hips: { bone: HB.hips, off: [0, 0, 0] },
  back: { bone: HB.chest, off: [0, 0.13 / H, -0.14 / H] },
  shoulderL: { bone: HB.upperArmL, off: [0, 0, 0] },
  shoulderR: { bone: HB.upperArmR, off: [0, 0, 0] },
  forearmL: { bone: HB.foreArmL, to: HB.handL, off: [0, 0, 0] },
  forearmR: { bone: HB.foreArmR, to: HB.handR, off: [0, 0, 0] },
  wristL: { bone: HB.handL, off: [0, 0, 0] },
  wristR: { bone: HB.handR, off: [0, 0, 0] },
  // The katana's. The neck bone is at 1.53 m, about 11 cm across; the belly's sides 15 cm out from the spine.
  core: { bone: HB.chest, off: [0, 0, 0] },
  midChest: { bone: HB.chest, off: [0, 0.10 / H, 0] },
  nape: { bone: HB.neck, off: [0, 0.04 / H, -0.06 / H] },
  throat: { bone: HB.neck, off: [0, 0.02 / H, 0.06 / H] },
  flankL: { bone: HB.spine, off: [0.15 / H, 0.06 / H, 0.02 / H] },
  flankR: { bone: HB.spine, off: [-0.15 / H, 0.06 / H, 0.02 / H] },
  gun: { bone: HB.handL, to: HB.handR, off: [0, 0, 0] },
  // Back of the knees (`takedownBrute` hamstring slash).
  kneeL: { bone: HB.shinL, off: [0, 0, -0.06 / H] },
  kneeR: { bone: HB.shinR, off: [0, 0, -0.06 / H] },
  ankleL: { bone: HB.footL, off: [0, 0, 0] },
  ankleR: { bone: HB.footR, off: [0, 0, 0] },
};

/**
 * His body round each bone, as an ellipsoid of half-sizes in shares of his height (x across, y along the bone, z front to
 * back), for `topOf`: the point on his drawn surface straight above a bone wherever he lies. Start values for a 1.85 m
 * Trooper (chest 34 by 24 cm, belly 30 by 22, hips 34 by 24, neck 12, head 20 by 22), not measured off the baked mesh: the
 * stab's builder checks the top of a lying man's chest in its stills and tunes them here through the main agent.
 */
const BODY_HALF: Readonly<Partial<Record<number, V3>>> = {
  [HB.chest]: [0.17 / H, 0.2 / H, 0.12 / H],
  [HB.spine]: [0.15 / H, 0.16 / H, 0.11 / H],
  [HB.hips]: [0.17 / H, 0.12 / H, 0.12 / H],
  [HB.neck]: [0.06 / H, 0.08 / H, 0.06 / H],
  [HB.head]: [0.1 / H, 0.12 / H, 0.11 / H],
};
const LIMB_HALF: V3 = [0.05 / H, 0.12 / H, 0.05 / H];

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _o = new THREE.Vector3();

/**
 * World position of a point on him, plus `off` (his body axes, metres), written to `out`. The offsets ride the bone, so a
 * collar stays on the collar as he bends. Reads the bones' world matrices as they stand (call after his pose is applied).
 */
export function victimPoint(char: CharacterInstance, p: VictimPoint, off: V3 | undefined, out: THREE.Vector3): THREE.Vector3 {
  const def = VICTIM_POINTS[p];
  const bones = char.bones;
  const bone = bones[def.bone];
  if (!bone) return out.copy(char.root.position);
  bone.updateWorldMatrix(true, false);
  _m.copy(bone.matrixWorld).decompose(_p, _q, _s);
  out.copy(_p);
  if (def.to !== undefined) {
    const b = bones[def.to];
    if (b) out.lerp(_o.setFromMatrixPosition(b.matrixWorld), 0.5);
  }
  const h = char.rig.height;
  _o.set(def.off[0] * h, def.off[1] * h, def.off[2] * h);
  if (off) _o.x += off[0], _o.y += off[1], _o.z += off[2];
  return out.add(_o.applyQuaternion(_q));
}

const _ro = new THREE.Vector3();
const _rd = new THREE.Vector3();
const _qi = new THREE.Quaternion();
/**
 * The point on his drawn surface straight above `p`'s bone, world, into `out`: a ray up from the point (its offset included)
 * leaves the ellipsoid of the bone's body (BODY_HALF) where it comes out. A point already outside it is its own top.
 */
export function topOf(char: CharacterInstance, p: VictimPoint, out: THREE.Vector3): THREE.Vector3 {
  victimPoint(char, p, undefined, out);
  const def = VICTIM_POINTS[p];
  const bone = char.bones[def.bone];
  if (!bone) return out;
  // `victimPoint` left the bone's world frame in _p, _q, _s.
  const half = BODY_HALF[def.bone] ?? LIMB_HALF;
  const h = char.rig.height;
  const ax = half[0] * h, ay = half[1] * h, az = half[2] * h;
  _qi.copy(_q).invert();
  _ro.subVectors(out, _p).applyQuaternion(_qi);
  _rd.set(0, 1, 0).applyQuaternion(_qi);
  // |(o + t d) / a|^2 = 1, in the ellipsoid's own scaled axes.
  const ox = _ro.x / ax, oy = _ro.y / ay, oz = _ro.z / az;
  const dx = _rd.x / ax, dy = _rd.y / ay, dz = _rd.z / az;
  const A = dx * dx + dy * dy + dz * dz;
  const B = 2 * (ox * dx + oy * dy + oz * dz);
  const C = ox * ox + oy * oy + oz * oz - 1;
  const disc = B * B - 4 * A * C;
  if (disc < 0 || A < 1e-12) return out;
  const t = (-B + Math.sqrt(disc)) / (2 * A);
  if (t > 0) out.y += t;
  return out;
}

/** True when `t` is inside one of these windows (a scene's `turns`), ends included. */
export function inWindows(w: readonly { from: number; to: number }[] | undefined, t: number): boolean {
  if (!w) return false;
  for (const x of w) if (t >= x.from && t <= x.to) return true;
  return false;
}

/** A direction in his body axes (from his root's yaw only) turned into the world, written to `out`. */
export function bodyDir(yaw: number, d: V3, out: THREE.Vector3): THREE.Vector3 {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  // Root rotation about +Y by `yaw`: local +Z (his front) goes to (sin, 0, cos), local +X (his left) to (cos, 0, -sin).
  return out.set(d[0] * c + d[2] * s, d[1], -d[0] * s + d[2] * c);
}

// ---------------------------------------------------------------------------------------------
// The contract check (A18), for the registry test and the dev panel
// ---------------------------------------------------------------------------------------------

/** Problems with a scene against the contract, in plain words; empty when it is fine. `sounds` is the catalog's id set. */
export function checkScene(s: ExecScene, sounds: ReadonlySet<string>): string[] {
  const out: string[] = [];
  const ordered = (name: string, keys: readonly { t: number }[]) => {
    for (let i = 1; i < keys.length; i++) if (keys[i]!.t < keys[i - 1]!.t) out.push(`${s.id}: ${name} keys out of time order at ${i}`);
    for (const k of keys) if (k.t < 0 || k.t > s.length + (s.tail ?? 0) + 1e-6) out.push(`${s.id}: ${name} key at ${k.t} outside the scene`);
  };
  ordered('camera', s.camera);
  ordered('left', s.left);
  ordered('right', s.right);
  ordered('props', s.props);
  ordered('victim', s.victim);
  ordered('cues', s.cues);
  if (s.steps) ordered('steps', s.steps);
  const max = maxLength(s);
  if (!(s.length > 0 && s.length <= max + 1e-6)) out.push(`${s.id}: length ${s.length} not in (0, ${max}]`);
  // The katana's fields.
  for (const c of s.cuts ?? []) {
    if (c.thrust && c.flat) out.push(`${s.id}: cut ${c.from}..${c.to} is both a thrust and flat`);
    if (!(c.from < c.to)) out.push(`${s.id}: cut ${c.from}..${c.to} ends before it starts`);
    if (c.from < 0 || c.to > s.length + 1e-6) out.push(`${s.id}: cut ${c.from}..${c.to} outside the scene`);
  }
  for (let i = 1; i < (s.cuts?.length ?? 0); i++) if (s.cuts![i]!.from < s.cuts![i - 1]!.from) out.push(`${s.id}: cuts out of time order at ${i}`);
  for (const w of s.turns ?? []) if (!(w.from < w.to) || w.from < 0 || w.to > s.length + 1e-6) out.push(`${s.id}: turn ${w.from}..${w.to} not inside the scene`);
  const planes = (k: KillSpec | null) => {
    if (!k) return;
    const all = k.slice ? [k.slice, ...(k.more ?? [])] : (k.more ?? []);
    if (k.more && !k.slice) out.push(`${s.id}: more planes with no slice`);
    if ((k.more?.length ?? 0) > MAX_MORE) out.push(`${s.id}: ${k.more!.length} more planes, at most ${MAX_MORE}`);
    for (const pl of all) {
      const n = Math.hypot(pl.normal[0], pl.normal[1], pl.normal[2]);
      if (Math.abs(n - 1) > 1e-3) out.push(`${s.id}: slice normal [${pl.normal.join(', ')}] is ${n.toFixed(3)} long, not 1`);
    }
  };
  planes(s.kill);
  if (s.ground && !s.bodies.every(b => b === 'floor' || b === 'downed' || (s.grip && b === 'fours'))) out.push(`${s.id}: ground on a body that is not lying down`);
  if (s.behind && !s.bodies.every(b => b === 'floor')) out.push(`${s.id}: behind on a body that is not lying face down`);
  if (!(s.drawAt < s.length)) out.push(`${s.id}: drawAt ${s.drawAt} not before length ${s.length}`);
  if (!(s.killAt >= 0 && s.killAt <= s.length + (s.tail ?? 0))) out.push(`${s.id}: killAt ${s.killAt} outside the scene`);
  if (s.ragdollAt !== undefined) {
    if (s.ragdollAt < s.killAt - 1e-6) out.push(`${s.id}: ragdollAt ${s.ragdollAt} before killAt ${s.killAt}`);
    // Inside the scene, or in its tail (the player free, the man still the scene's until the handoff kills him).
    if (s.ragdollAt > s.length + (s.tail ?? 0) + 1e-6) out.push(`${s.id}: ragdollAt ${s.ragdollAt} outside the scene and its tail`);
  }
  // One kill the scene can reach: its own `kill` at `killAt`, or, with `kill: null`, a hook that can deal it (`frame` or
  // `cue`, through `api.killNow` or `api.explode`) and a time in the scene or its tail to deal it in. `killed` runs after a
  // kill and deals none.
  if (!s.kill) {
    const end = s.length + (s.tail ?? 0);
    if (!s.hooks?.frame && !s.hooks?.cue) out.push(`${s.id}: kill is null and no frame or cue hook can deal it`);
    if (!(s.killAt <= end)) out.push(`${s.id}: kill is null and killAt ${s.killAt} is past the scene and its tail (${end})`);
    if (s.hooks?.cue && !s.hooks.frame && !s.cues.some(c => 'call' in c)) out.push(`${s.id}: kill is null, only a cue hook, and no call cue to run it`);
  } else if (s.killAt > s.length) out.push(`${s.id}: killAt ${s.killAt} after the player is free (length ${s.length}) with its own kill`);
  // The pistol is the right hand's, always (owner).
  for (const k of s.props) if (k.prop === 'pistol' && k.hand !== 'R') out.push(`${s.id}: the pistol in the left hand at ${k.t}`);
  const fov = s.fov ?? SCENE_FOV;
  if (fov < FOV_RANGE[0] || fov > FOV_RANGE[1]) out.push(`${s.id}: fov ${fov} outside ${FOV_RANGE.join('..')}`);
  for (const b of s.bodies) {
    const f = s.framing[b];
    if (!f) { out.push(`${s.id}: body ${b} has no framing`); continue; }
    const r = s.grip ? FRAMING_RANGE_GRIP : s.behind ? FRAMING_RANGE_BEHIND : (s.blade ? FRAMING_RANGE_BLADE : FRAMING_RANGE)[b];
    if (f.dist < r.dist[0] - 1e-6 || f.dist > r.dist[1] + 1e-6) out.push(`${s.id}: ${b} dist ${f.dist} outside ${r.dist.join('..')}`);
    if (f.drop < r.drop[0] - 1e-6 || f.drop > r.drop[1] + 1e-6) out.push(`${s.id}: ${b} drop ${f.drop} outside ${r.drop.join('..')}`);
  }
  for (const c of s.cues) if ('sound' in c) {
    if (!sounds.has(c.sound)) out.push(`${s.id}: sound ${c.sound} is not a catalog id`);
    if (c.cutAt !== undefined && !(c.cutAt > c.t && c.cutAt <= s.length)) out.push(`${s.id}: invalid cutAt for ${c.sound}`);
  }
  // Both hands gone by the draw: their last key at or before drawAt is low out of view.
  for (const [name, keys] of [['left', s.left], ['right', s.right]] as const) {
    if (keys.length === 0) continue;
    const last = keys[keys.length - 1]!;
    if (last.t > s.drawAt + 1e-6 || !('view' in last.at) || last.at.view[1] > -0.4) out.push(`${s.id}: ${name} hand not off the screen by drawAt`);
  }
  for (const [name, keys] of [['left', s.left], ['right', s.right]] as const) {
    for (const k of keys) {
      if (!('view' in k.at)) continue;
      const [x, y, z] = k.at.view;
      // A keyed view spot further than REACH is only allowed off the bottom of the screen (on the way out).
      if (Math.hypot(x, y, z) > REACH + 1e-6 && y > -0.4) out.push(`${s.id}: ${name} key at ${k.t} is ${Math.hypot(x, y, z).toFixed(2)} m out, past REACH`);
    }
  }
  return out;
}
