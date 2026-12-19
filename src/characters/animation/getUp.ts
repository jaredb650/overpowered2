/**
 * Getting up off the floor, as keys on a body 1.85 m tall. Hips, spine and the four ends of the limbs are keyed and IK
 * does the rest, so one clip fits every humanoid, with any limb missing.
 *
 * Both clips end standing on the character's root, facing +Z. Face down the head lies toward +Z and the body climbs
 * back over its knees. Face up the feet lie toward +Z and it rocks forward over them. So the character's yaw comes from
 * how the body lies, and nothing has to turn on the way up.
 *
 * Every key keeps the hips above the floor, and a planted hand or foot stays on it. Those two are what stop a body
 * standing up through the ground.
 */
import * as THREE from 'three';
import type { ContactProfile } from './impact';

/** `crawl` has no clip: a body with no legs just takes up its crawl from where it lies. */
export type GetUpKind = 'prone' | 'supine' | 'crawl';

// Use the authored pose time, not the remaining AI stagger. A partial recovery can start at 0.24
// and soldiers on their backs rock straight into a seated get-up without bracing on all fours.
export function recoveryPose(kind: GetUpKind | null, u: number): 'floor' | 'fours' | 'upright' | null {
  if (!kind || kind === 'crawl') return null;
  if (kind === 'supine') return u < .56 ? 'floor' : 'upright';
  return u < .16 ? 'floor' : u < .66 ? 'fours' : 'upright';
}

type V3 = readonly [number, number, number];

interface Key {
  t: number;
  hips: V3;
  /** Pelvis pitch and roll. Plus pitch tips the top of the body toward +Z. */
  pitch: number;
  roll: number;
  /** Forward bend of the whole spine, and the head's own pitch on top of it. */
  bend: number;
  head: number;
  /** Ankle targets and foot pitch. The lead leg moves first. */
  lead: V3;
  trail: V3;
  leadToe: number;
  trailToe: number;
  /** Wrist targets, and how far each hand is committed to its target rather than hanging free, 0..1. */
  leadHand: V3;
  trailHand: V3;
  leadGrip: number;
  trailGrip: number;
}

const PRONE: readonly Key[] = [
  {
    t: 0, hips: [0, 0.17, -0.34], pitch: 1.45, roll: 0, bend: -0.1, head: -0.5,
    lead: [0.13, 0.12, -1.22], trail: [-0.13, 0.12, -1.22], leadToe: 1.4, trailToe: 1.4,
    leadHand: [0.3, 0.05, 0.1], trailHand: [-0.3, 0.05, 0.05], leadGrip: 1, trailGrip: 1,
  },
  {
    t: 0.24, hips: [0, 0.34, -0.38], pitch: 1.1, roll: 0.05, bend: -0.05, head: -0.7,
    lead: [0.14, 0.1, -1.18], trail: [-0.13, 0.12, -1.2], leadToe: 1.3, trailToe: 1.4,
    leadHand: [0.3, 0.05, 0.1], trailHand: [-0.3, 0.05, 0.05], leadGrip: 1, trailGrip: 1,
  },
  {
    t: 0.46, hips: [0, 0.53, -0.44], pitch: 1.28, roll: 0.03, bend: 0.05, head: -0.65,
    lead: [0.14, 0.1, -0.86], trail: [-0.13, 0.1, -0.86], leadToe: 1.2, trailToe: 1.2,
    leadHand: [0.3, 0.05, 0.08], trailHand: [-0.3, 0.05, 0.05], leadGrip: 1, trailGrip: 1,
  },
  {
    t: 0.66, hips: [0, 0.54, -0.36], pitch: 0.95, roll: -0.04, bend: 0.32, head: -0.5,
    lead: [0.16, 0.07, -0.08], trail: [-0.13, 0.1, -0.8], leadToe: 0, trailToe: 1.2,
    leadHand: [0.2, 0.52, -0.04], trailHand: [-0.3, 0.05, 0.02], leadGrip: 0.9, trailGrip: 0.7,
  },
  {
    t: 0.84, hips: [0, 0.72, -0.12], pitch: 0.5, roll: -0.02, bend: 0.42, head: -0.3,
    lead: [0.15, 0.06, -0.03], trail: [-0.13, 0.08, -0.34], leadToe: 0, trailToe: 0.55,
    leadHand: [0.2, 0.62, 0], trailHand: [-0.3, 0.05, 0], leadGrip: 0.3, trailGrip: 0,
  },
  {
    t: 1, hips: [0, 0.9, 0], pitch: 0.05, roll: 0, bend: 0.12, head: 0,
    lead: [0.13, 0.06, 0], trail: [-0.13, 0.06, 0], leadToe: 0, trailToe: 0,
    leadHand: [0.2, 0.62, 0], trailHand: [-0.3, 0.05, 0], leadGrip: 0, trailGrip: 0,
  },
];

const SUPINE: readonly Key[] = [
  {
    t: 0, hips: [0, 0.15, -0.72], pitch: -1.45, roll: 0, bend: 0.05, head: 0.35,
    lead: [0.14, 0.1, 0.18], trail: [-0.14, 0.1, 0.18], leadToe: -1.1, trailToe: -1.1,
    leadHand: [0.36, 0.06, -0.95], trailHand: [-0.36, 0.06, -0.95], leadGrip: 1, trailGrip: 1,
  },
  {
    t: 0.3, hips: [0, 0.15, -0.68], pitch: -0.78, roll: 0, bend: 0.78, head: 0.2,
    lead: [0.13, 0.07, -0.24], trail: [-0.16, 0.09, 0.02], leadToe: 0, trailToe: -0.5,
    leadHand: [0.34, 0.05, -0.96], trailHand: [-0.34, 0.05, -0.96], leadGrip: 1, trailGrip: 1,
  },
  {
    t: 0.52, hips: [0.05, 0.21, -0.56], pitch: -0.22, roll: -0.22, bend: 0.82, head: 0.1,
    lead: [0.14, 0.06, -0.2], trail: [-0.14, 0.07, -0.14], leadToe: 0, trailToe: 0,
    leadHand: [0.22, 0.56, -0.12], trailHand: [-0.4, 0.05, -0.72], leadGrip: 0.8, trailGrip: 1,
  },
  {
    t: 0.72, hips: [0, 0.43, -0.3], pitch: 0.26, roll: -0.05, bend: 0.74, head: -0.2,
    lead: [0.15, 0.06, -0.08], trail: [-0.15, 0.06, -0.12], leadToe: 0, trailToe: 0,
    leadHand: [0.2, 0.6, -0.04], trailHand: [-0.4, 0.05, -0.5], leadGrip: 0.5, trailGrip: 0.3,
  },
  {
    t: 0.86, hips: [0, 0.68, -0.1], pitch: 0.35, roll: 0, bend: 0.5, head: -0.15,
    lead: [0.14, 0.06, -0.02], trail: [-0.14, 0.06, -0.04], leadToe: 0, trailToe: 0,
    leadHand: [0.2, 0.62, 0], trailHand: [-0.3, 0.05, 0], leadGrip: 0, trailGrip: 0,
  },
  {
    t: 1, hips: [0, 0.9, 0], pitch: 0.05, roll: 0, bend: 0.12, head: 0,
    lead: [0.13, 0.06, 0], trail: [-0.13, 0.06, 0], leadToe: 0, trailToe: 0,
    leadHand: [0.2, 0.62, 0], trailHand: [-0.3, 0.05, 0], leadGrip: 0, trailGrip: 0,
  },
];

/** One moment of a get-up, at 1.85 m. Reused, so a clip allocates nothing while it plays. */
export class GetUpPose {
  readonly hips = new THREE.Vector3();
  pitch = 0;
  roll = 0;
  bend = 0;
  head = 0;
  readonly lead = new THREE.Vector3();
  readonly trail = new THREE.Vector3();
  leadToe = 0;
  trailToe = 0;
  readonly leadHand = new THREE.Vector3();
  readonly trailHand = new THREE.Vector3();
  leadGrip = 0;
  trailGrip = 0;
}

const ease = (t: number) => t * t * (3 - 2 * t);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const mixV = (out: THREE.Vector3, a: V3, b: V3, t: number) => out.set(mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t));

/** Writes the clip at `u`, 0..1, into `out`. */
export function sampleGetUp(kind: GetUpKind, u: number, out: GetUpPose): void {
  const keys = kind === 'supine' ? SUPINE : PRONE;
  let i = 1;
  while (i < keys.length - 1 && u > keys[i]!.t) i++;
  const a = keys[i - 1]!;
  const b = keys[i]!;
  const span = b.t - a.t;
  const t = ease(Math.min(1, Math.max(0, (u - a.t) / span)));
  mixV(out.hips, a.hips, b.hips, t);
  out.pitch = mix(a.pitch, b.pitch, t);
  out.roll = mix(a.roll, b.roll, t);
  out.bend = mix(a.bend, b.bend, t);
  out.head = mix(a.head, b.head, t);
  mixV(out.lead, a.lead, b.lead, t);
  mixV(out.trail, a.trail, b.trail, t);
  out.leadToe = mix(a.leadToe, b.leadToe, t);
  out.trailToe = mix(a.trailToe, b.trailToe, t);
  mixV(out.leadHand, a.leadHand, b.leadHand, t);
  mixV(out.trailHand, a.trailHand, b.trailHand, t);
  out.leadGrip = mix(a.leadGrip, b.leadGrip, t);
  out.trailGrip = mix(a.trailGrip, b.trailGrip, t);
}

declare module '../../core/contracts' {
  /** Humanoids only, which is how gore and the enemies know whether a body can do any of this. */
  interface CharacterAnimation {
    readonly recoveryPose?: ReturnType<typeof recoveryPose>;
    /** Yield a get-up to a standing execution, keeping the current pose for the blend. */
    cancelGetUp?(): void;
    /**
     * Knocked off balance. The feet take quick steps to catch the body, the arms go out, and a leg hit buckles the knee.
     * `strength` is 0..1. The feet follow the caller's root. Scripted arms keep their keyed pose through the step.
     */
    stumble?(worldDir: THREE.Vector3, strength: number, bone: number, arms?: 'free' | 'scripted'): void;
    /**
     * A weak leg (1 left, -1 right) gives at the knee by `amount`, 0..1, as a shot one does: the hips drop and roll toward it with
     * the foot kept planted. Call it each frame it should hold; it eases in, and once no longer called it fades as a buckle does.
     */
    buckleLeg?(side: number, amount: number): void;
    /** A physical stumble may temporarily reclaim the hand covering a wound. */
    needsSupport?: boolean;
    /** Change the stance after physics has already taken the impulse on the struck limb. */
    braceImpact?(bone: number, dir: THREE.Vector3, magnitude: number, point: THREE.Vector3, profile?: ContactProfile, impactSpeed?: number): void;
    /**
     * A hand goes to a wound and stays until `seconds` run out. This is the hold that section 14.6 of the design asks for.
     * With `delay`, it starts that many seconds on (a flinch first, then the hand), unless a hand is already on a wound.
     */
    holdWound?(bone: number, worldPoint: THREE.Vector3, seconds: number, delay?: number): void;
    /** Candidate hand reaching a wound. Surface contact is checked on the posed body. */
    readonly woundHand?: number;
    /** An ordinary reach returning from the contact, never a scripted pose. */
    readonly leavingWound?: number;
    /**
     * How the body carries itself from now on: `hurt` 0..1 bends it over and lowers it, and it keeps going back to its last
     * wound with a hand; `limp` is a weak leg, -1..1 with + the left, which the hips dip on at each step. Both ease in.
     */
    setHurt?(hurt: number, limp: number): void;
    /**
     * The struck part goes onto physics (the gore update's R3, `sway.ts`): the arm, the head and neck, or the upper body
     * becomes a small powered ragdoll hung on the animated body, loosened by `magnitude` and driven back to the animation
     * over 0.3 to 0.6 s. `swaying` is true while any part is on it; `easeSway` has it give the body back within `seconds`.
     */
    sway?(part: 'armL' | 'armR' | 'head' | 'trunk', worldDir: THREE.Vector3, magnitude: number, bone: number): void;
    readonly swaying?: boolean;
    easeSway?(seconds: number): void;
    /** Hands come up in front of the face. */
    guard?(seconds: number): void;
    /** Swaying and stupid: a hand to the head and no real balance, while the caller keeps it from acting. */
    daze?(seconds: number): void;
    /** Shield arm flung wide open, torso twisted off-balance, and weapon dropped so the chest and head stand exposed. */
    breakShield?(seconds: number): void;
    /**
     * Takes over from the pose on the bones right now, without a pop, and plays the get-up. `seconds` is the whole clip, or
     * from `startU` (0..1, where in the clip the body already is) the rest of it, which then blends in over a shorter match.
     * The root must already be where it will stand. Returns how long it runs, 0 once the body has only to settle.
     */
    getUp?(kind: GetUpKind, seconds: number, hurt: number, startU?: number): number;
    /**
     * Takes over from the pose on the bones right now, without a pop, and carries on with whatever it was doing: a body that
     * caught its balance on its muscles, handed back mid-stride. The pose blends out over `seconds`.
     */
    blendFrom?(seconds: number): void;
    /**
     * The same for a body whose animation never stopped under it (gore's led bodies, stage 4a): the stride, the aim, the
     * action and the stagger it is in all carry on. `local` and `hips` are the pose this animator last wrote (each bone's
     * rotation in its parent, and the hips' place in the root); what the bones hold now differs from it by how far the body
     * is off its animation, and that difference fades over `seconds`. `was` and `wasHips` are the same difference `dt`
     * seconds ago, so it fades from the speed it was changing at as well as from where it is: a real foot lands a few
     * frames after the animation's, and blended out of a still pose, or from the place alone, it stopped dead in a frame.
     */
    resume?(seconds: number, local: readonly THREE.Quaternion[], hips: THREE.Vector3, was?: readonly THREE.Quaternion[] | null, wasHips?: THREE.Vector3, dt?: number): void;
    /** Writes the first frame of a get-up onto the bones, and where its hips sit relative to the root into `hips`. */
    poseGetUpStart?(kind: GetUpKind, hips: THREE.Vector3): void;
    /**
     * The same at any point `u` of the clip, 0..1. `flip` picks the lead side, 1 or -1, and the clip that follows keeps it;
     * left out, it is mirrored at random, as `poseGetUpStart` is.
     */
    poseGetUpAt?(kind: GetUpKind, u: number, hips: THREE.Vector3, flip?: number): void;
    /** The get-up pose keeps the right hand occupied, leaving the left arm to post. */
    readonly rightHandBusy?: boolean;
    /** On the floor to stay. A body handed back to this animator takes up its crawl and does not get up. */
    readonly prone?: boolean;
    /** The crawl gait has settled onto the ground, including pauses between pulls. */
    readonly crawling?: boolean;
  }
}
