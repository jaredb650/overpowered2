/**
 * How a soldier holds his body when he is not simply standing: down behind cover, leaning out, hands in the air, on his
 * knees, curled up, hauling a casualty. A posture is a handful of numbers that bend the normal pose, so gait, flinches and
 * the wound reactions all keep running on top of it. Every number eases toward its target, so a change never pops.
 *
 * Distances are shares of body height, so one table fits a Trooper and a Brute. Angles are radians. +X is the body's left,
 * +Z its front, and hand offsets are in arm lengths from the shoulder, in chest axes, with X mirrored for the right hand.
 */
import * as THREE from 'three';

export type PostureName =
  | 'stand' | 'crouch' | 'cover' | 'peek' | 'leanLeft' | 'leanRight' | 'handsUp' | 'kneel' | 'cower' | 'flee' | 'drag' | 'revive' | 'downed'
  | 'hunched' | 'pistol' | 'holster' | 'cuffed' | 'bound' | 'fumble' | 'temple' | 'burning' | 'seared' | 'searedKneel'
  | 'scorched' | 'selfShot' | 'braced' | 'scripted';

/** The numbers of a posture: what `Postures.script` takes, so a scripted scene (enemies/outpost/executions) carries its own. */
export interface PostureShape {
  /** Hips lowered. */
  drop: number;
  /** Hips moved forward, and to the left. */
  shift: number;
  sway: number;
  /** Forward bend of the spine, roll to the right, and the head's own pitch. */
  bend: number;
  roll: number;
  head: number;
  /** 0..1 lead foot out in front and trail knee down: how a rifleman kneels. */
  brace: number;
  /** 0..1 both knees on the floor. */
  kneel: number;
  /** How far the hands leave what they were doing, and where they go. */
  hands: number;
  x: number;
  y: number;
  z: number;
  /** Elbows out rather than down. */
  flare: number;
  /** Hands working: chest compressions, or shaking with fear. */
  pump: number;
  tremble: number;
  /** 1 leaves the right hand out of `hands`. */
  leftOnly: number;
  /** 1 leaves the left hand out of `hands`: an arm held straight out by someone else (an execution's arm rip). */
  rightOnly: number;
  /** Radians the gun's muzzle hangs down from the aim: he has stopped holding it on anything. */
  droop: number;
  /**
   * 0..1 hands clawing and beating at his own body: each hand goes from place to place on him (his chest, his belly, the
   * other arm, his face) on its own clock, raking down hard and snapping back, the two out of step.
   */
  claw: number;
  /**
   * 0..1 down on his hands and knees: both palms planted flat on the floor under his shoulders and held there (the arms
   * take his weight; the trunk breathes and shakes over them), and the neck carried on along the back, level with the
   * floor, instead of lifted to keep the eyes up. The animator does the planting (`HumanoidAnimator`, `plant`).
   */
  fours: number;
  /** Hard breathing: 1 is a man out of breath, his back and shoulders heaving about twice a second; more is panic. */
  breath: number;
  /** Shaking in the trunk itself (hips, back, shoulders, head), not only the hands: 1 is a hard shiver of fear. */
  quake: number;
  /** Radians his head is turned to his left (negative: his right), on top of where he looks. */
  turn: number;
  /**
   * The two hands apart: with `hands`, his left hand's target is moved by (`ax`, `ay`, `az`) from the shared one and his
   * right hand's by the opposite, in the same units (shares of his arm's length; x out to that hand's own side, y up,
   * z ahead of him). One arm out straight and one bent up: a posture two mirrored hands cannot make.
   */
  ax: number;
  ay: number;
  az: number;
}
type Shape = PostureShape;

const FLAT: Shape = {
  drop: 0, shift: 0, sway: 0, bend: 0, roll: 0, head: 0, brace: 0, kneel: 0, hands: 0, x: 0, y: 0, z: 0, flare: 0, pump: 0, tremble: 0, leftOnly: 0, droop: 0,
  claw: 0, rightOnly: 0, fours: 0, breath: 0, quake: 0, turn: 0, ax: 0, ay: 0, az: 0,
};

const SHAPES: Record<PostureName, Shape> = {
  stand: FLAT,
  crouch: { ...FLAT, drop: 0.16, bend: 0.28, brace: 0.7 },
  // Low enough to sit behind waist-high cover: the top of the head ends up under 1.15 m.
  cover: { ...FLAT, drop: 0.28, shift: -0.02, bend: 0.62, head: -0.18, brace: 1 },
  peek: { ...FLAT, drop: 0.09, bend: 0.14, brace: 0.45 },
  leanLeft: { ...FLAT, drop: 0.07, sway: 0.05, bend: 0.1, roll: -0.32, brace: 0.3 },
  leanRight: { ...FLAT, drop: 0.07, sway: -0.05, bend: 0.1, roll: 0.32, brace: 0.3 },
  handsUp: { ...FLAT, drop: 0.01, bend: -0.04, hands: 1, x: 0.34, y: 0.86, z: 0.16, flare: 1, tremble: 0.5 },
  kneel: { ...FLAT, drop: 0.25, shift: 0.01, bend: 0.08, head: 0.24, kneel: 1, hands: 1, x: 0.32, y: 0.78, z: 0.2, flare: 1, tremble: 1 },
  cower: { ...FLAT, drop: 0.3, shift: -0.03, bend: 0.85, head: 0.5, brace: 1, hands: 1, x: -0.12, y: 0.62, z: 0.34, flare: 0.8, tremble: 0.7 },
  flee: { ...FLAT, bend: 0.22, head: -0.1 },
  drag: { ...FLAT, drop: 0.14, shift: -0.05, bend: 0.72, head: -0.42, hands: 1, x: -0.04, y: -0.32, z: 0.88 },
  revive: { ...FLAT, drop: 0.26, bend: 0.5, head: 0.22, kneel: 1, hands: 1, x: -0.25, y: -0.53, z: 0.69, pump: 1 },
  // Its own object: a posture of exactly FLAT counts as being finished with, and this one is not.
  downed: { ...FLAT },
  // Folded over a hole in the belly. Hips back and low, because that is what takes the pull off it.
  hunched: { ...FLAT, drop: 0.09, shift: -0.03, bend: 0.82, head: -0.5, brace: 0.3 },
  // One arm out in front with a pistol at the end of it, with the other hand gone and hanging.
  pistol: { ...FLAT, drop: 0.03, bend: 0.1, roll: -0.08, hands: 1, x: 0.04, y: 0.1, z: 0.84, leftOnly: 1 },
  // Left hand reaching down to the hip holster before drawing a sidearm.
  holster: { ...FLAT, drop: 0.03, bend: 0.12, head: 0.16, roll: -0.08, hands: 1, x: 0.18, y: -0.72, z: 0.16, flare: 0.4, leftOnly: 1 },
  // A prisoner in cuffs: on his knees, wrists together behind his back, head down. `bound` is the same on his feet, walked or lifted.
  cuffed: { ...FLAT, drop: 0.25, shift: 0.01, bend: 0.14, head: 0.34, kneel: 1, hands: 1, x: -0.26, y: -0.8, z: -0.36, tremble: 0.2 },
  bound: { ...FLAT, bend: 0.06, head: 0.2, hands: 1, x: -0.26, y: -0.8, z: -0.36 },
  // A kneeling prisoner whose hands have gone to his vest, working at something: the fake surrender's tell.
  fumble: { ...FLAT, drop: 0.25, shift: 0.01, bend: 0.2, head: 0.3, kneel: 1, hands: 1, x: -0.12, y: -0.36, z: 0.34, flare: 0.3, pump: 0.6, tremble: 1 },
  // On his feet, head bowed slightly, the pistol in his left hand raised tight against his left temple.
  temple: { ...FLAT, drop: 0.04, bend: 0.12, head: 0.24, roll: 0.08, hands: 1, x: 0.02, y: 0.46, z: 0.06, flare: 1, tremble: 0.75, leftOnly: 1 },
  // On fire (gore overhaul 2, stage 3b): hunched over, arms drawn in with the hands up before his face, shaking and
  // beating at himself. It carries into the fall of a man burnt through, and the fall into the corpse's boxer's curl.
  burning: { ...FLAT, drop: 0.05, bend: 0.5, head: 0.12, hands: 1, x: -0.16, y: 0.06, z: 0.3, flare: 0.35, pump: 0.35, tremble: 3.5, droop: 1.1 },
  // Caught by white phosphorus (gore overhaul 2, stage 3c; enemies/phosphorus.ts): stopped dead, bent over himself, head
  // down at what is burning on him, beating and clawing at his body, the gun hanging forgotten. Then on his knees, still
  // clawing, bent further, before he goes down.
  seared: { ...FLAT, drop: 0.04, bend: 0.38, head: 0.38, roll: 0.06, hands: 1, x: -0.1, y: -0.3, z: 0.26, flare: 0.55, pump: 0.6, tremble: 2.2, droop: 1.4, claw: 1 },
  searedKneel: { ...FLAT, drop: 0.25, shift: 0.02, bend: 0.62, head: 0.45, kneel: 1, hands: 1, x: -0.1, y: -0.24, z: 0.28, flare: 0.5, pump: 0.8, tremble: 2.8, droop: 1.5, claw: 1 },
  // Rolled his fire out and lived (enemies/slowBurn.ts): stooped over his burns, knees soft, head down, the arms held in
  // off the raw skin with the hands up and open before his chest, shaking. No gun in them.
  scorched: { ...FLAT, drop: 0.07, shift: 0.01, bend: 0.42, roll: 0.05, head: 0.32, hands: 1, x: -0.06, y: -0.12, z: 0.36, flare: 0.5, pump: 0.05, tremble: 1.6, droop: 1.4 },
  // A cornered man's end (enemies/outpost/flight.ts `self`): knees soft and shoulders in, the left hand a shaking fist before his
  // belly. The right hand, the pistol in it and his head are the animator's, from the timeline in selfShot.ts.
  selfShot: { ...FLAT, drop: 0.04, bend: 0.16, hands: 1, x: -0.02, y: -0.36, z: 0.3, flare: 0.25, tremble: 1.5, leftOnly: 1 },
  // Down on his hands and knees (shoved down, or crawled to a stop): knees under the hips, the back bent forward to about
  // level, shoulders over the hands, palms flat on the floor and the arms nearly straight under his weight, the neck level
  // and the head hanging a little. Breathing hard and shaking. `drop` and `bend` are set so the shoulders sit an arm's
  // length over the floor on every body, which `braced.test.ts` holds.
  braced: { ...FLAT, drop: 0.215, bend: 0.76, head: 0.3, kneel: 1, fours: 1, breath: 1, quake: 1, tremble: 0.6 },
  // Whatever a script last asked for (`Postures.script`): this row is only its name's place in the table.
  scripted: { ...FLAT },
};

/** A posture's numbers, for a script that lays its own over one (an execution's victim on his knees starts from `kneel`). */
export const postureShape = (name: PostureName): Readonly<PostureShape> => SHAPES[name];
/** Every number a shape has, for code that copies or blends them. */
export const POSTURE_KEYS: readonly (keyof PostureShape)[] = Object.keys(FLAT) as (keyof PostureShape)[];

const KEYS = Object.keys(FLAT) as (keyof Shape)[];
/** How close to flat counts as flat. */
const SETTLED = 0.002;
const EASE = 9;
const TREMBLE_RATE = 23;
const TREMBLE_SIZE = 0.012;
const PUMP_RATE = 9;
/** Breathing (`breath`): breaths a second times 2 pi (2.1 a second), and radians of back the heave lifts at 1. */
export const BREATH_RATE = 13.2;
export const BREATH_BEND = 0.032;
/** Shaking in the trunk (`quake`): two rates that beat against each other so it never settles into a buzz; radians at 1. */
const QUAKE_RATE_A = 47;
const QUAKE_RATE_B = 29;
export const QUAKE_SIZE = 0.016;
const PUMP_SIZE = 0.09;
/**
 * Clawing (`claw`): the places on himself each hand goes, in arm lengths from its shoulder in chest axes (x toward the
 * body's middle is negative for either hand, as `x` is): his chest, his belly, the other arm's shoulder, his face. A hand
 * moves on every `CLAW_EVERY` seconds, the right half a beat behind the left, and rakes `CLAW_RAKE` down over each.
 */
const CLAW_SPOTS: readonly (readonly [number, number, number])[] = [[-0.18, -0.28, 0.24], [-0.12, -0.6, 0.26], [-0.52, -0.08, 0.2], [-0.26, 0.12, 0.3], [-0.05, -0.42, 0.22]];
const CLAW_EVERY = 0.42;
const CLAW_RAKE = 0.22;

const _at = new THREE.Vector3();

export class Postures {
  /** Maximum drop from this body's resting stance to both knees on the floor. */
  constructor(private readonly kneeDrop = 0.25) {}

  private name: PostureName = 'stand';
  private target: Shape = FLAT;
  private readonly now: Shape = { ...FLAT };
  private clock = 0;
  /** How fast the numbers ease to the target: 9 for every posture in the table; a script's jolt asks for more. */
  private rate = EASE;
  /** A scripted shape's own copy, and whether it lies on the floor (`prone`). */
  private readonly scripted: Shape = { ...FLAT };
  private scriptProne = false;
  /** Seconds since the posture last changed. */
  private since = 0;
  /** False for anyone just standing, which on the swarm's contract is everyone, so they pay nothing for any of this. */
  private active = false;

  /** Crawl's prone plan fits a man lying on the floor, so `downed` asks for it rather than repeating it. */
  get prone(): boolean {
    return this.name === 'downed' || (this.name === 'scripted' && this.scriptProne);
  }

  get drop(): number {
    return this.now.drop;
  }

  get shift(): number {
    return this.now.shift;
  }

  get sway(): number {
    return this.now.sway;
  }

  get bend(): number {
    return this.now.bend;
  }

  get roll(): number {
    return this.now.roll;
  }

  get head(): number {
    return this.now.head;
  }

  get scriptedPose(): boolean {
    return this.name === 'scripted';
  }

  get carryWeight(): number {
    return (1 - this.now.hands) * (1 - this.now.fours);
  }

  get droop(): number {
    return this.now.droop;
  }

  get fours(): number {
    return this.now.fours;
  }

  get turn(): number {
    return this.now.turn;
  }

  /**
   * This frame's heave of hard breathing (`breath`), -1..1 times its size: positive is the breath in, when the back
   * rises. Smooth and slow enough to read (2.1 breaths a second), with a little catch at the top of each.
   */
  get heave(): number {
    const b = this.now.breath;
    if (b < 0.001) return 0;
    const ph = this.clock * BREATH_RATE;
    return (Math.sin(ph) + 0.22 * Math.sin(2 * ph + 0.9)) * b;
  }

  /** This frame's shake of the trunk (`quake`) for one of its joints (`k` 0, 1, 2...): radians, at most `QUAKE_SIZE` x quake x 1.6. */
  shiver(k: number): number {
    const q = this.now.quake;
    if (q < 0.001) return 0;
    const c = this.clock;
    return (Math.sin(c * QUAKE_RATE_A + k * 2.3) + 0.6 * Math.sin(c * QUAKE_RATE_B + k * 1.1)) * QUAKE_SIZE * q;
  }

  /** Seconds into the `selfShot` timeline (selfShot.ts), or -1 in any other posture. */
  get selfClock(): number {
    return this.name === 'selfShot' ? this.since : -1;
  }

  set(name: PostureName): void {
    if (name !== this.name) this.since = 0;
    this.name = name;
    this.target = SHAPES[name];
    this.rate = EASE;
    this.active = true;
  }

  /**
   * A shape from a script, eased to at `rate` (9 as every posture; 22 for a jolt). `prone`: he lies on the floor in it. The
   * numbers are copied, so the caller may reuse its object. Any `set` afterwards ends it.
   */
  script(shape: Readonly<PostureShape>, rate = EASE, prone = false): void {
    Object.assign(this.scripted, shape);
    if (this.name !== 'scripted') this.since = 0;
    this.name = 'scripted';
    this.target = this.scripted;
    this.rate = rate;
    this.scriptProne = prone;
    this.active = true;
  }

  reset(): void {
    this.since = 0;
    this.name = 'stand';
    this.rate = EASE;
    this.target = FLAT;
    this.active = false;
    Object.assign(this.now, FLAT);
  }

  step(dt: number): void {
    if (!this.active) return;
    this.clock += dt;
    this.since += dt;
    const k = 1 - Math.exp(-this.rate * dt);
    const { now, target } = this;
    let left = 0;
    for (let i = 0; i < KEYS.length; i++) {
      const key = KEYS[i]!;
      let value = target[key];
      if (key === 'drop' && !this.scriptedPose && !target.fours) {
        if (target.kneel) value = this.kneeDrop;
        else if (target.brace === 1) value = this.kneeDrop + 0.035;
        else if (target.brace) value = Math.min(value, this.kneeDrop);
      }
      now[key] += (value - now[key]) * k;
      left = Math.max(left, Math.abs(now[key]));
    }
    if (target === FLAT && left < SETTLED) this.reset();
  }

  /** Moves an ankle, in body space. Standing feet only: a man walking crouched keeps his stride. */
  foot(side: 1 | -1, height: number, moving: number, ankle: THREE.Vector3): void {
    const n = this.now;
    const still = 1 - moving;
    // Roll onto the toe as the shin folds back. Pitching about a fixed ankle
    // drives the front half of the boot through the floor.
    const fit = this.scriptedPose ? 0 : 1 - n.fours;
    const pitch = this.toe(side, moving) * fit;
    if (pitch > 0) ankle.y += height * (0.087 * Math.sin(pitch) - 0.027 * (1 - Math.cos(pitch)));
    if (n.brace > 0.01) ankle.z += n.brace * still * height * (side > 0 ? 0.15 : -0.17 + 0.026 * fit);
    if (n.kneel > 0.01) {
      const k = n.kneel * still;
      ankle.x += (side * 0.06 * height - ankle.x) * k;
      ankle.z += (-(0.24 - 0.036 * fit) * height - ankle.z) * k;
    }
  }

  /** Extra toe pitch: kneeling, the foot lies on its laces behind him. */
  toe(side: 1 | -1, moving: number): number {
    const n = this.now;
    return (1 - moving) * (n.kneel * 1.1 + (side < 0 ? n.brace * 0.8 : 0));
  }

  /** Moves a wrist target, in body space. */
  hand(side: 1 | -1, arm: number, chest: THREE.Quaternion, shoulder: THREE.Vector3, target: THREE.Vector3, pole: THREE.Vector3): void {
    const n = this.now;
    const weight = Math.max(0, n.hands - (side < 0 ? n.leftOnly : n.rightOnly));
    if (weight < 0.001) return;
    // A planted hand does not shake on the floor; its arm shakes over it (the trunk's `quake`, the animator's plant).
    const shake = Math.sin(this.clock * TREMBLE_RATE + side) * TREMBLE_SIZE * n.tremble * (1 - n.fours);
    const pump = Math.abs(Math.sin(this.clock * PUMP_RATE + (n.claw > 0.01 ? side * 1.3 : 0))) * PUMP_SIZE * n.pump;
    // His left hand (side > 0) is moved by the hands' own split, his right by the opposite.
    let x = n.x + side * n.ax, y = n.y + side * n.ay, z = n.z + side * n.az;
    if (n.claw > 0.01) {
      // Clawing: from one place on himself to the next, raking down over each and snapping back to the next.
      const beat = this.clock / CLAW_EVERY + (side < 0 ? 0.5 : 0);
      const step = Math.floor(beat);
      const u = beat - step;
      const len = CLAW_SPOTS.length;
      const off = side < 0 ? 2 : 0;
      const from = CLAW_SPOTS[(((step - 1) * 3 + off) % len + len) % len]!;
      const to = CLAW_SPOTS[((step * 3 + off) % len + len) % len]!;
      // A quarter of the beat to get there from where the last rake ended, the rest raking down.
      const g = Math.min(1, u * 4);
      const m = g * g * (3 - 2 * g);
      const rake = u < 0.25 ? 0 : (u - 0.25) / 0.75;
      const fromY = from[1] - CLAW_RAKE;
      x += (from[0] + (to[0] - from[0]) * m - x) * n.claw;
      y += (fromY + (to[1] - fromY) * m - CLAW_RAKE * rake - y) * n.claw;
      // Pressing in as it rakes.
      z += (from[2] + (to[2] - from[2]) * m - 0.05 * Math.sin(rake * Math.PI) - z) * n.claw;
    }
    _at.set(side * x + shake, y + shake - pump, z).multiplyScalar(arm).applyQuaternion(chest).add(shoulder);
    target.lerp(_at, weight);
    // A straight lift from the hip to the head folds the wrist into the shoulder.
    // Swing forward during the lift, leaving both endpoints where they were authored.
    if (!this.scriptedPose && y > 0 && weight < 1) {
      const arc = 1.25 * weight * (1 - weight) * THREE.MathUtils.smoothstep(y, 0, 0.2);
      target.addScaledVector(_at.set(0, 0, 1).applyQuaternion(chest), arm * arc);
    }
    // Elbows out to the sides, or they fold through the chest.
    _at.set(side, 0.1 * n.flare, -0.2);
    if (!this.scriptedPose) _at.applyQuaternion(chest);
    pole.lerp(_at, weight * n.flare);
  }
}
