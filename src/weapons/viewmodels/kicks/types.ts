/**
 * The shapes every kick animation shares (kicks-and-parkour plan, docs/proposals/kick-parkour.md, 4.2 and 6). A kick is a
 * `KickDef`: a pose function that fills both legs from a `KickFrame`, the camera and sound cues `Kick.ts` plays, and the law
 * spec `metrics.ts` measures it by. Poses are in view space (6.1: x right, y up, -z ahead, metres from the eye) unless
 * `space` is `body`. Nothing in this folder may import a mesh, the `Kit` or the rig: `Kick.ts` and the tests load it.
 */
import type * as THREE from 'three';
import type { KickMove } from '../../../core/gameplay';

/** One leg for one frame (6.2). The knee is worked out from these by `solve.ts` `kneeOf`. */
export interface LegPose {
  hip: THREE.Vector3;
  ankle: THREE.Vector3;
  /** A direction: the knee bends toward it. */
  pole: THREE.Vector3;
  /** A direction: where the toes point. */
  toe: THREE.Vector3;
  visible: boolean;
}

export interface KickFrame {
  /** Seconds since the kick began. */
  t: number;
  /** `t / duration`, 0 to 1. */
  u: number;
  /** The move's length, seconds, as `Kick.ts` started it. */
  duration: number;
  /** Seconds since `kickHit()` was called; -1 before (or with no hit). */
  hitT: number;
  /** A running clock, for shudders. */
  time: number;
  /**
   * The shape of a move that has more than one: the ledge kick's hook (0) or push (1); the wall kick from a run with a
   * target (0), from a run with none (1), from a climb or cling with a target (2), from a climb or cling with none (3).
   */
  variant: number;
  /** How far above (+) or below (-) the usual line the target is at full reach, metres, -0.35 to 0.45; 0 with no target. */
  aim: number;
}

export interface KickOut {
  /** The left leg (the rig's first). */
  L: LegPose;
  /** The right leg. */
  R: LegPose;
  /** 0 (the gun in the hands) to 1 (fully lowered). */
  dip: number;
}

/** Fills both legs and the dip for one frame. Must not allocate. */
export type KickAnim = (f: KickFrame, out: KickOut) => void;

/**
 * A camera, FOV, shake or sound event of a move (6.3). `at` is seconds from the press, or `hit` (the first hit), `kill`
 * (the first kill), `miss` (the live window closing with no hit). `cam` is `[pitch, yaw, roll]` radians (pitch + looks up,
 * yaw + turns left, roll - leans toward the right leg). `camJitter` adds a random amount up to it on each axis.
 * `afterHit` times a `hit` cue from the first hit; `camY` moves the camera up or down a little and back.
 * `fov` is `[degrees, seconds]`. `sound` is `[catalog id, volume, pitch, pitchJitter?]` (no jitter: the catalog's own).
 */
export interface Cue {
  readonly at: number | 'hit' | 'kill' | 'miss';
  /**
   * With `at: 'hit'` only: seconds after the first hit (Kick's own moment of it), played only when the move hits. It plays
   * even if the move has ended by then (the flying knee's camera following the man it launched). Unset or 0: on the hit.
   */
  readonly afterHit?: number;
  readonly cam?: readonly [number, number, number];
  /**
   * The camera's height: `[metres, seconds]`, + rises, - drops. It eases there in the first quarter of `seconds` and back
   * over the rest, on top of the eye (CameraRig.lift); the aim is untouched.
   */
  readonly camY?: readonly [number, number];
  /**
   * A held turn of the view: `[pitch, yaw, seconds]` radians (as `cam`), there in the first quarter of `seconds` and eased
   * back over the rest (CameraRig.turn). For a spin the optional fifth value sets the time of peak yaw
   * in seconds. Any overshoot unwinds to one full turn by the end. Law 8 counts the peak.
   */
  readonly camTurn?: readonly [pitch: number, yaw: number, seconds: number, mode?: 'spin', peakAt?: number];
  readonly camJitter?: readonly [number, number, number];
  readonly fov?: readonly [number, number];
  readonly shake?: number;
  readonly sound?: readonly [string, number, number, number?];
}

/** What kind of strike a move is, for the laws (5.2). A `step` is held only to laws 6, 8 and 9; a `stomp` to none. */
export type LawKind = 'thrust' | 'swing' | 'knee' | 'stomp' | 'step';

/**
 * The part that strikes (5.1, law 4). `sole`, `heel` and `blade` are measured by the sole's normal (in each the sole faces
 * the target).
 * Measure `instep` by the top of the foot and `knee` by the thigh's line through the knee.
 */
export type StrikeFace = 'sole' | 'heel' | 'blade' | 'instep' | 'knee';

/** How `metrics.ts` reads a move. Its line (a thrust) or plane (a swing) is the one the ankle actually takes. */
export interface LawSpec {
  readonly kind: LawKind;
  /** The striking leg. A two-footed move names the one it is measured by. */
  readonly leg: 'L' | 'R';
  readonly face: StrikeFace;
  /**
   * Law 8's cap on the summed camera pitch of this move's cues, radians, when the move needs more than `LAW_LIMITS.camPitch`
   * (0.08). The owner's flying knee (dip, drive up, then follow the man up after the hit) has its own.
   */
  readonly camPitch?: number;
  /**
   * Law 8's cap on the summed camera yaw of this move's cues, radians, when the move needs more than `LAW_LIMITS.camYaw`
   * (0.18). The owner's leg sweep (the view swings about 25 degrees with the boot) has its own.
   */
  readonly camYaw?: number;
  /**
   * Made by hand against its films (the keyed kicks, `keyed.ts`, and the grounded knee): held to laws 5 (on the picture), 6, 8 and 9 and to `keyed.test.ts`, not to the
   * strokes' marks (fold, hold, extension, lead, load, line), which describe a leg driven down one straight stroke.
   */
  readonly keyed?: boolean;
  /** Law 1 is read on this leg when the chamber the player sees is not the striking leg's; default `leg`. */
  readonly chamberLeg?: 'L' | 'R';
  /**
   * A slow move's own marks for laws 2, 3 and 6, when the plan's (`LAW_LIMITS`) are for a snap. The owner's slowed flying knee
   * (2026-12-06) floats its right knee below the picture while the left one shows, then drives it up through the picture over
   * 112 ms, speeding up, so it can be seen: a longer hold, a longer and shorter, slower drive, and a later recoil.
   */
  readonly slow?: {
    /** Law 2's longest hold (s), for `LAW_LIMITS.holdMax`. */
    readonly holdMax: number;
    /** Law 3's longest extension (s), for `LAW_LIMITS.extendMax`. */
    readonly extendMax: number;
    /** Law 3's shortest path (m), for `LAW_LIMITS.pathThrust`. */
    readonly path: number;
    /** Law 3's least peak speed (m/s), for `LAW_LIMITS.peakSpeed`. */
    readonly peakSpeed: number;
    /** Law 6's recoil window after the hit (s), for `LAW_LIMITS.recoilWithin`. */
    readonly recoilWithin: number;
  };
}

/**
 * The view with the body behind a kick: `[seconds, pitch, yaw, roll, height]`, degrees (pitch + up, yaw + left, roll + leans left)
 * and centimetres, joined by one smooth curve from rest to rest (`CameraRig.path`). A yaw may end on a whole turn.
 */
export type CamKey = readonly [t: number, pitch: number, yaw: number, roll: number, height: number];

export interface KickDef {
  /** The view's own path through the move. Its cues may still jolt it on the hit. */
  readonly cam?: readonly CamKey[];
  readonly anim: KickAnim;
  /** `view`: posed in view space. `body`: the same axes turned against the look's pitch (the slide's frame). */
  readonly space: 'view' | 'body';
  readonly cues: readonly Cue[];
  readonly law: LawSpec;
}

/** A family file's moves. */
export type KickDefs<M extends KickMove> = Readonly<Record<M, KickDef>>;
