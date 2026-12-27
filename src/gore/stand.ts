/**
 * Catching balance: a living body on its muscles and on its feet after a hard hit it might recover from.
 *
 * It runs on the drive a body losing its balance runs on (`CollapseDrive.alive`, `KnockdownOptions.stumble`), but nothing
 * here fades on a clock. The hold under the hips and the pins on the feet are as strong as the balance the body has left:
 * a budget the hit set, which every footfall and every further hit spends, and how far its weight is heading from its feet.
 * While they hold, the feet follow the animator's catch steps and the body follows the feet. When they go, it goes over, on
 * the same ragdoll (`MuscleState.fallOver`). If it comes to rest on its feet first, gore hands it back to the animation
 * mid-stride. `?stand=0` switches all of it off.
 */
import { clamp, lerp, smoothstep } from '../core/math';
import { DevFlags } from '../core/devflags';
import { BetweenTuning, type Between } from './between';
import type { LimbStrength } from './muscles';

export const StandTuning = {
  /** A step reaches this far from between the feet, in metres times the rig's size. */
  stepReach: 0.55,
  /** Capture point error, in steps, where the hold starts to go, and where the body has lost it. */
  balanceFrom: 0.6,
  giveUp: 1.6,
  /** Budget a footfall costs, and a hit, per share of the body's health it took. */
  perStep: 0.06,
  hitCost: 0.5,
  /** Footfalls it may take to catch itself, and seconds. Past either it has not caught itself, and goes over. */
  maxSteps: 5,
  maxSeconds: 2.5,
  /** Chest this far off where its animation has it, in radians, or hips this many metres from theirs: it goes over. */
  abortTilt: 0.8,
  knockOut: 0.3,
  /** With this little hold left there is nothing holding it up. */
  spent: 0.1,
  /** A frame longer than this, in seconds, is a hitch: where the body is against its animation is not read on it. */
  slowFrame: 0.034,
  /** Caught: slower than this and turning slower than this for `stableHold` seconds, at least `minStand` after the hit. */
  stableSpeed: 0.45,
  stableSpin: 0.6,
  stableHold: 0.2,
  minStand: 0.35,
  /** And with its weight this well over its feet (1 is over them), and its hips this close to the animation's, in metres. */
  stableBalance: 0.8,
  stableGap: 0.1,
  /** Seconds the animation takes to blend out of the pose it is handed back in. */
  standBlend: 0.25,
  /**
   * The most flinch the animation it follows is given at the hit that put it here (`KnockdownOptions.react`): a rifle
   * round's (`FLINCH_FLOOR.mid` in damage.ts). A heavier round's is in its stagger already, and the full 1.5 to 1.7 on top
   * of the hardest stagger took a sixth to a quarter of them off their feet (gore.md, "On its feet").
   */
  flinchMost: 1.05,
  /**
   * The whiplash at impact: arms, spine and head restart this weak at a hit that changes the body's speed by `pinYieldFull`,
   * in proportion for less, and come back to `holdDrive` over `rampSeconds`.
   */
  startDrive: 0.25,
  holdDrive: 0.85,
  rampSeconds: 0.2,
  legDrive: 0.85,
  /** A hit that changes the body's speed by this much, in m/s, starts to unpin the hips sideways; by this much, wholly. */
  pinYieldFrom: 0.3,
  pinYieldFull: 1.0,
  /** Seconds the hold takes to come back. */
  pinRegain: 0.35,
  /** Share of that the pins on the feet give way by, sideways. */
  footYield: 1,
  /**
   * Led (stage 4b, the wobble fix): the share of the animation's own speed each joint and the hips are damped toward, at
   * full strength (it goes with the strength). 0 is the drive of before, damped toward stillness: at full strength a fresh
   * body's hips turned up to 42 degrees behind its animation's at a run, and its hands trailed up to 0.85 m.
   */
  follow: 1,
  /**
   * Led and on its feet (stage 4b, the wobble fix): each part is held where the animation has it in the world
   * (`MuscleState.holdParts`), a critically damped spring at `holdRate` rad/s (`holdDamping`), as much as `hold` at full
   * strength. It goes from nothing at `firmFrom` of its strength (and of each joint's drive) to all of it at full, smoothly,
   * so a hit's whiplash, a round's slack, a wound and fire loosen it and nothing changes in a frame.
   */
  hold: 1,
  holdRate: 30,
  holdDamping: 1.3,
  firmFrom: 0.5,
  /** How fast the whole body's hold may fall and rise, a second (`CollapseDrive.firm`): death lets it go over 0.2 s. */
  firmFall: 5,
  firmRise: 3,
  /** How fast one part's hold comes back after a hit loosened it, a second (`JointMuscle.firm`). */
  partRise: 2,
  /** The pins on the feet, held firm (stage 4b, the wobble fix): `footRate` goes up to this as the shin is `firm`. */
  footRateFirm: 45,
  /** Rate the hold follows the balance it has, 1/s. */
  supportRate: 8,
  /**
   * How much of the hold's height stays whatever the balance: 1, the hips are held up in full until the hold goes, and only
   * sideways does it weaken. At 0 the hips of a body with 0.8 of its hold sank 0.05 m, and with its legs bent to match, a
   * swinging foot came 0.05 m short of its lift and dragged.
   */
  lift: 1,
  /**
   * The pins on the feet: natural frequency in rad/s and damping ratio of the pull on each ankle toward where the animation
   * has it, at the speed the animation moves it. Without them the physical foot covers about half of a catch step (0.27 of
   * 0.59 m, 0.38 of 0.94): the joint drive trails its target by five frames, and a catch step lasts eight.
   */
  footRate: 30,
  footDamping: 1,
  /**
   * The pin on the chest, as a share of the hold on the hips. The hold alone cannot turn the trunk: a body whose feet braked
   * a 2.5 m/s reel went on over them, its chest 0.75 rad behind its animation's after half a second.
   */
  chestHold: 1,
  /** A foot target faster than `swingSpeed` m/s or `liftHeight` metres over the other is in the air; slower than `plantSpeed` and down after that, it has landed. */
  swingSpeed: 1,
  plantSpeed: 0.3,
  liftHeight: 0.02,
  /** A footfall counts as a step if the foot came down this far from where it went up, in metres times the rig's size. */
  stepLength: 0.15,
  /** Metres the ground may differ under the two feet, or under the body as it goes. More is stairs or a ledge. */
  uneven: 0.15,
  /**
   * Led by its owner (gore overhaul 2, stage 4a; `KnockdownOptions.stumble.led`): the enemy goes on thinking, moving and
   * shooting while its body is on its muscles, and the animation the body follows stands where the AI has it
   * (`Gore.steer`). Its strength is `Stand.support`, and nothing here runs on a clock.
   *
   * The 0.3 m rule: the AI's place is the truth while the hips are within `knockOut` (0.3 m) of the animation's. Past that
   * the strength drains, at `gapDrain` a second once they are `gapFull` away, so the body is let go over about a third of
   * a second and not on a frame; `gapLost` away it is gone at once. When the strength is `spent` the body is the truth: it
   * falls where it is, as a knockdown.
   */
  gapFull: 0.45,
  gapLost: 0.6,
  gapDrain: 3,
  /** Strength comes back at `regain` a second, once the stagger is over and `regainAfter` seconds have gone by with no hit. */
  regain: 0.6,
  regainAfter: 0.35,
  /**
   * What the strength lets the AI do (`aimFrom`, `moveFrom`, `moveFull`): under `aimFrom` no aimed fire, under `moveFrom` no
   * moving on purpose, and from there to `moveFull` it walks at a growing share of its speed.
   */
  aimFrom: 0.5,
  moveFrom: 0.3,
  moveFull: 0.6,
  /**
   * Handed back to plain animation: strength back to `calmStrength`, hips within `stableGap` of the animation's, the line
   * from hips to chest within `calmTilt` radians of it and the body moving within `calmSpeed` m/s of it, for `stableHold`.
   */
  calmStrength: 0.97,
  calmTilt: 0.2,
  calmSpeed: 0.6,
  /** Seconds the animation takes to blend out of the pose a led body is handed back in: it never stopped walking. */
  ledBlend: 0.3,
  /**
   * A co-op guest's copy (`stumble.told`): only the host's word takes it off its feet, so its strength never goes under this
   * by itself, and it never loses its footing to its own physics.
   */
  toldFloor: 0.4,
  /** How loose the upper body hangs with no strength left, as a share of `holdDrive`: what is left of it sways. */
  ledSlack: 0.55,
  /**
   * Always on its muscles (stage 4b, `?alwayson=0` for 4a). A resting strength under 1 (`Stand.rest`: on fire, dazed) is
   * where the strength comes back to, and a strength over it sinks to it at `restSink` a second.
   */
  restSink: 1.2,
  /**
   * Share of a hit's flinch the animation a body on its muscles follows is given (`CollapseDrive.react`). 0 with stage 4b:
   * the round lands on the real body, which loosens where it was struck (`limbSlack`), and no spring in the animation adds
   * a second, made-up flinch on top. 1 is stage 4a's.
   */
  get animFlinch(): number {
    return DevFlags.alwaysOn ? 0 : 1;
  },
  /**
   * A round on a body on its muscles loosens the part it struck (stage 4b): that joint's drive drops by `limbSlack` (and its
   * parent's by half that) plus `limbSlackPerDv` for each m/s the hit gave the body, at most `limbSlackMost`, and comes back
   * over `limbSlackSeconds`. An arm shot hangs and swings for a moment; a chest shot folds the trunk a little.
   */
  get limbSlack(): number {
    return DevFlags.alwaysOn ? 0.35 : 0;
  },
  limbSlackPerDv: 0.6,
  limbSlackMost: 0.8,
  limbSlackSeconds: 0.45,
  /**
   * Shaking (`Stand.shake`, a burning man): pulses across random joints of the arms, spine and head, `trembleRate` a second
   * at full shake, each turning its joint at up to `trembleSpin` rad/s.
   */
  trembleRate: 14,
  trembleSpin: 7,
  /**
   * Feet on the real floor (stage 4b, gore's `floorFeet`): rate, 1/s, a planted foot's target eases onto a new floor under
   * it (a foot in the air takes it at once), and the most the floor under a foot may differ from its owner's, in metres:
   * past `floorStep` it is a ledge, not a stair.
   */
  floorRate: 14,
  floorStep: 0.45,
  /**
   * The edge of a blast on a body on its muscles for good (stage 4b, gore's `throwFromBlast`): per share of a full throw
   * (`MuscleTuning.blastFull`) it costs `blastCost` of its strength and unpins it as a hit changing its speed by `blastDv`
   * m/s would; it is pushed by `blastPush` of the throw. With nothing left it is thrown, as any stumbling body.
   */
  blastCost: 1.5,
  blastDv: 2,
  blastPush: 0.35,
};

/** The budget a hit of this strength, 0..1, leaves a body to catch itself with. */
export function standBudget(strength: number): number {
  return lerp(0.9, 0.55, clamp(strength));
}

/**
 * What a body's wounds and nature do to that budget (stage 8): half of it rests on the weaker leg, a head that is not all
 * there (`LimbStrength.neck` under 1, concussed or ringing) has 0.7 of it, and one that feels nothing (`felt` false: under
 * `ReflexTuning.painFrom`, the undead) 1.3 times it.
 */
export function strengthBudget(s: LimbStrength, felt: boolean): number {
  return (0.5 + 0.5 * clamp(Math.min(s.legL, s.legR))) * (s.neck < 1 ? 0.7 : 1) * (felt ? 1 : 1.3);
}

/** One body's fight for its balance. */
export class Stand {
  /** Footfalls so far. */
  steps = 0;
  /** How much the hips and feet are held, 0..1. */
  support = 1;
  /** Share of the hold on the hips the last hits took, sideways and in turning. */
  yielded = 0;
  /** Seconds since the last hit, and how loose it left the upper body, 0..1. */
  since = 0;
  loose = 1;
  /** Seconds it has been still. */
  still = 0;
  /** It has caught itself, and gore hands it back. */
  caught = false;
  /** Its owner is still running it (`StandTuning.gapFull`): its strength comes back, and no clock ends it. */
  led = false;
  /** Led: the stagger that put it here, or a later one, is still playing. Catch steps cost, and nothing comes back yet. */
  reeling = true;
  /** Led, on a co-op guest: it falls on the host's word alone (`StandTuning.toldFloor`). */
  told = false;
  /** Led: seconds it has been calm (`StandTuning.calmStrength`). */
  calm = 0;
  /** Led: it stays on its muscles when it is calm (stage 4b's always-physical bodies; `GoreSystem.keepStanding`). */
  keep = false;
  /**
   * Led: the strength it rests at, 0..1 (stage 4b; `GoreSystem.loosen`): 1 for a body nothing ails; lower on fire or dazed.
   * Its strength comes back to this and no further, and sinks to it if it is over.
   */
  rest = 1;
  /** Led: how much it shakes, 0..1 (a burning man): pulses across the joints of its arms, spine and head (`StandTuning.trembleRate`). */
  shake = 0;
  /** Led, with `DevFlags.recovery` on 'between': how it lets go of its animation and comes back to it. Null is today's body. */
  between: Between | null = null;

  constructor(public budget: number) {}

  /** A hit that changed the body's speed by `dv` m/s and took `cost` of its health. */
  hit(dv: number, cost: number): void {
    const t = StandTuning;
    const b = this.between;
    if (b) {
      b.hit(dv, cost);
      dv *= b.temper.brittle;
      cost *= b.temper.brittle;
    }
    // What unpins it takes that share of what it has left as well: a hit that moves the whole body off its hold is one it
    // does not catch, however healthy it is. Left to the body alone, the same 150 N·s felled it or not on which joints
    // the round happened to jolt.
    const gives = smoothstep(t.pinYieldFrom, t.pinYieldFull, dv);
    this.budget = Math.max(0, (this.budget - t.hitCost * cost) * (1 - gives));
    this.yielded = Math.max(this.yielded, gives);
    // As loose as the hit was hard, on top of what the last one left: a round a Brute hardly feels must not slacken it.
    this.loose = Math.max(this.loose * (1 - clamp(this.since / t.rampSeconds)), clamp(dv / t.pinYieldFull));
    this.since = 0;
    this.still = 0;
  }

  /** Further load in the same collision. Charge only the increment of
   * the original yield curve, without replaying a hit or restarting the
   * impact clock. A new hit can still spend what's left at any time. */
  bear(previous: number, total: number): void {
    const t = StandTuning;
    const before = smoothstep(t.pinYieldFrom, t.pinYieldFull, previous);
    const after = smoothstep(t.pinYieldFrom, t.pinYieldFull, total);
    if (after <= before) return;
    this.budget *= (1 - after) / (1 - before);
    this.yielded = Math.max(this.yielded, after);
    this.still = this.calm = 0;
  }

  footfall(): void {
    // Led and out of its stagger, a footfall is a step it means to take: walking costs nothing.
    if (this.led && !this.reeling) return;
    this.steps++;
    this.budget = Math.max(0, this.budget - StandTuning.perStep);
  }

  /**
   * Taken onto its muscles with no hit (stage 4b's always-physical bodies): nothing was loosened, nothing is reeling, and it
   * is held at full strength from the first frame, where it looks as its animation does.
   */
  steady(): void {
    this.loose = 0;
    this.since = StandTuning.regainAfter;
    this.reeling = false;
    this.steps = 0;
  }

  /** Led: its owner says whether it is still staggering. Out of the stagger its catch steps are forgotten. */
  reel(on: boolean): void {
    if (this.reeling && !on) this.steps = 0;
    this.reeling = on;
  }

  /** How well its weight is over its feet, 1 to 0, from the capture point error in steps. */
  balance(err: number): number {
    const t = StandTuning;
    return 1 - clamp((err - t.balanceFrom) / (t.giveUp - t.balanceFrom));
  }

  /**
   * Once a frame, with the last reading of its balance. `gap` is how far the hips are from the animation's, in metres for a
   * man-sized body: only a led body reads it (the 0.3 m rule, `StandTuning.gapFull`).
   */
  advance(dt: number, err: number, gap = 0): void {
    const t = StandTuning;
    this.since += dt;
    this.yielded = Math.max(0, this.yielded - dt / t.pinRegain);
    if (this.led) {
      const roam = this.roam;
      const far = clamp((gap - t.knockOut * roam) / ((t.gapFull - t.knockOut) * roam));
      const rest = clamp(this.rest);
      if (far > 0) this.budget = Math.max(0, this.budget - t.gapDrain * far * dt);
      else if (this.budget > rest) this.budget = Math.max(rest, this.budget - t.restSink * dt);
      else if (!this.reeling && this.since >= t.regainAfter) this.budget = Math.min(rest, this.budget + t.regain * (this.between?.temper.grit ?? 1) * dt);
      if (this.told) this.budget = Math.max(this.budget, t.toldFloor);
    }
    // Led and out of any stagger (stage 4b), its owner carries its weight where it walks it: only the budget holds it back.
    const steady = this.led && !this.reeling && DevFlags.alwaysOn;
    const want = clamp(steady ? this.budget : Math.min(this.budget, this.balance(err)));
    this.support += (want - this.support) * (1 - Math.exp(-t.supportRate * dt));
    this.between?.advance(dt, this.support, this.keep);
  }

  /** How much further than today it may hang off its animation. */
  get roam(): number {
    return this.between ? BetweenTuning.roam : 1;
  }

  /** What arms, spine and head are driven at: loose at the hit, then holding. Led, as slack as its strength is low. */
  get upper(): number {
    const t = StandTuning;
    const hold = this.led ? t.holdDrive * lerp(t.ledSlack, 1, clamp(this.support)) : t.holdDrive;
    return lerp(lerp(hold, t.startDrive, this.loose), hold, clamp(this.since / t.rampSeconds));
  }
}

/** Led (stage 4a): may a body of this strength aim and fire? (`StandTuning.aimFrom`) */
export function mayAim(strength: number): boolean {
  return strength >= StandTuning.aimFrom;
}

/** Led (stage 4a): the share of its speed a body of this strength may move at on purpose, 0..1 (`StandTuning.moveFrom`). */
export function moveShare(strength: number): number {
  const t = StandTuning;
  return clamp((strength - t.moveFrom) / (t.moveFull - t.moveFrom));
}
