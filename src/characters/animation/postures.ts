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
  | 'scorched' | 'selfShot' | 'braced' | 'scripted'
  | 'ready' | 'guard' | 'kneelFire' | 'blindLeft' | 'blindRight' | 'blindOver' | 'cowerPlead' | 'cowerHuddle' | 'fleeDuck' | 'breather'
  | 'limpLeft' | 'limpRight' | 'limpKneelLeft' | 'limpKneelRight' | 'lung' | 'armLeft' | 'armRight' | 'dazed' | 'tend' | 'fleeHurtLeft' | 'fleeHurtRight'
  | 'floorFire' | 'floorCrawlLeft' | 'floorCrawlRight' | 'floorDying'
  | 'panicRun' | 'panicRunLeft' | 'panicRunRight';

/** Postures of a man too frightened to fight. Nobody fires from one (enemies/outpost/soldier.ts `pose`, weapons.ts). */
export const FEAR_POSTURES: ReadonlySet<PostureName> = new Set<PostureName>(['cower', 'cowerPlead', 'cowerHuddle', 'flee', 'fleeDuck', 'breather', 'fleeHurtLeft', 'fleeHurtRight',
  'panicRun', 'panicRunLeft', 'panicRunRight']);

/** Postures of a man lying on the floor: the animator lays him along it, and nothing that poses a standing man applies. */
export const FLOOR_POSTURES: ReadonlySet<PostureName> = new Set<PostureName>(['downed', 'floorFire', 'floorCrawlLeft', 'floorCrawlRight', 'floorDying']);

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
  /** Standing still, the left foot forward and the right one back by this share of his height: a shooter's stance. */
  stagger: number;
  /** 0..1 hips let down onto the heel under him: the rear one with `brace`, both with `kneel`. */
  sit: number;
  /** 0..1 the gun held in close and upright, off the aim: waiting behind a wall. */
  tuck: number;
  /** 0..1 each hand on his own helmet, wherever his head is. */
  helmL: number;
  helmR: number;
  /** 0..1 both hands braced on his knees. */
  knees: number;
  /** 0..1 the left palm held out flat at whoever is in front of him. */
  palm: number;
  /** 0..1 blind panic in the run: arms thrown about, an uneven stride, looks back over the shoulder, a stumble now and then. */
  panic: number;
  /** 0..1 the gun out of his hands and on the floor beside him, for as long as this lasts. */
  lay: number;
  /** 0..1 the gun forgotten in his right hand, hanging at the end of that arm, and the left hand off it. */
  dangle: number;
  /** 0..1 the gun stuck out at arm's length to (`bx`, `by`), unit-body metres from the chest: fired without looking. */
  blind: number;
  bx: number;
  by: number;
  /** -1..1 a leg he cannot trust (+ his left): a quick, low, dipping step on it and a long one on the other; standing, his weight off it. */
  limp: number;
  /** 0..1 `brace` the other way round: down on the left knee. */
  swap: number;
  /** Radians his trunk is turned to his left under a head and a gun that are not: a one-armed man side on behind his pistol. */
  twist: number;
  /** 0..1 a raised gun held low and tight against his ribs, not up in the shoulder. */
  low: number;
  /** 0..1 not all there: swaying, head down and shaken now and then, a hand going up to it, the gun wandering. */
  woozy: number;
  /** On the floor, 0..1: up on one elbow with his gun hand out, aiming. */
  prop: number;
  /** On the floor, 0..1: rolled over on his side, curled round it, his head down. */
  curl: number;
}
type Shape = PostureShape;

const FLAT: Shape = {
  drop: 0, shift: 0, sway: 0, bend: 0, roll: 0, head: 0, brace: 0, kneel: 0, hands: 0, x: 0, y: 0, z: 0, flare: 0, pump: 0, tremble: 0, leftOnly: 0, droop: 0,
  claw: 0, rightOnly: 0, fours: 0, breath: 0, quake: 0, turn: 0, ax: 0, ay: 0, az: 0,
  stagger: 0, sit: 0, tuck: 0, helmL: 0, helmR: 0, knees: 0, palm: 0, panic: 0, lay: 0, dangle: 0, blind: 0, bx: 0, by: 0,
  limp: 0, swap: 0, twist: 0, low: 0, woozy: 0, prop: 0, curl: 0,
};

const SHAPES: Record<PostureName, Shape> = {
  stand: FLAT,
  crouch: { ...FLAT, drop: 0.16, bend: 0.28, brace: 0.7 },
  // Low enough to sit behind waist-high cover: the top of the head ends up under 1.15 m. Sat on the rear heel with his back
  // nearly straight and his eyes up, the gun held in close: waiting, not hiding.
  cover: { ...FLAT, drop: 0.28, shift: -0.08, bend: 0.3, head: -0.04, brace: 1, sit: 1, tuck: 1 },
  peek: { ...FLAT, drop: 0.1, bend: 0.12, brace: 0.45 },
  leanLeft: { ...FLAT, drop: 0.07, sway: 0.035, bend: 0.08, roll: -0.36, brace: 0.3 },
  leanRight: { ...FLAT, drop: 0.07, sway: -0.035, bend: 0.08, roll: 0.36, brace: 0.3 },
  handsUp: { ...FLAT, drop: 0.01, bend: -0.04, hands: 1, x: 0.34, y: 0.86, z: 0.16, flare: 1, tremble: 0.5 },
  kneel: { ...FLAT, drop: 0.25, shift: 0.01, bend: 0.08, head: 0.24, kneel: 1, hands: 1, x: 0.32, y: 0.78, z: 0.2, flare: 1, tremble: 1 },
  // Curled into a ball on his knees: hips on his heels, chest on his thighs, both arms over the helmet. What moves in it, in
  // `cowerPlead` and in `floorDying` is slow and the animator's (`stepDread`): `quake` and `tremble` made a seizure of fear.
  cower: { ...FLAT, drop: 0.3, shift: -0.125, bend: 1.02, head: 0.3, kneel: 1, sit: 1, helmL: 1, helmR: 1, lay: 1 },
  // Run by fear: pitched ahead of his own feet, arms anywhere.
  flee: { ...FLAT, drop: 0.015, bend: 0.36, head: -0.12, panic: 1, lay: 1, breath: 0.6 },
  drag: { ...FLAT, drop: 0.14, shift: -0.05, bend: 0.72, head: -0.42, hands: 1, x: -0.04, y: -0.32, z: 0.88 },
  revive: { ...FLAT, drop: 0.26, bend: 0.5, head: 0.22, kneel: 1, hands: 1, x: -0.25, y: -0.53, z: 0.69, pump: 1 },
  // Its own object: a posture of exactly FLAT counts as being finished with, and this one is not.
  downed: { ...FLAT },
  // Folded over a hole in the belly with his head up at whoever did it. Hips back, because that is what takes the pull off
  // it; the gun low and tight, the elbow clamped down on it.
  hunched: { ...FLAT, drop: 0.055, shift: -0.035, bend: 0.7, roll: 0.1, head: -0.46, stagger: 0.06, low: 1, breath: 0.7 },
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
  // A shooter on his feet: squared up, feet apart and staggered, knees soft, weight forward. `guard` is the same with the
  // muzzle down: he is in it, but has nobody to aim at.
  ready: { ...FLAT, drop: 0.022, bend: 0.05, stagger: 0.085 },
  guard: { ...FLAT, drop: 0.016, bend: 0.02, stagger: 0.07, droop: 0.72 },
  // Down on the rear knee, front foot flat, back straight, leaning into the gun.
  kneelFire: { ...FLAT, drop: 0.28, shift: 0.012, bend: 0.1, brace: 1 },
  // Panicked and shooting round a wall without looking: low behind it, face turned away, the gun out at arm's length.
  blindLeft: { ...FLAT, drop: 0.2, shift: -0.05, sway: -0.03, bend: 0.36, roll: -0.1, head: 0.3, turn: -1.05, brace: 0.8, helmL: 0, blind: 1, bx: 0.36, by: 0.2 },
  blindRight: { ...FLAT, drop: 0.2, shift: -0.05, sway: 0.03, bend: 0.36, roll: 0.1, head: 0.3, turn: 1.05, brace: 0.8, helmL: 1, blind: 1, bx: -0.5, by: 0.2 },
  blindOver: { ...FLAT, drop: 0.28, shift: -0.05, bend: 0.34, head: 0.42, turn: 0.7, brace: 1, sit: 0.6, helmL: 1, blind: 1, bx: -0.2, by: 0.56 },
  // Shrinking back on one knee, one palm out at whoever is coming, his face turned away behind the other arm.
  cowerPlead: { ...FLAT, drop: 0.28, shift: -0.09, sway: -0.02, bend: 0.24, roll: 0.24, head: 0.3, turn: -0.85, brace: 1, sit: 1, hands: 1, x: -0.12, y: 0.32, z: 0.56, ax: 0.16, ay: -0.14, az: 0.3, flare: 0.7, palm: 1,
    lay: 1 },
  // Squatting on his heels, knees up to his chest, the arms wrapped over the top of him.
  cowerHuddle: { ...FLAT, drop: 0.33, shift: -0.07, bend: 0.8, roll: 0.05, head: 0.2, turn: 0.2, helmL: 1, helmR: 1, lay: 1, tremble: 1.2, breath: 1.7, quake: 1.4 },
  // Rounds close to him as he runs: bent right down, both hands over the helmet.
  fleeDuck: { ...FLAT, drop: 0.07, bend: 0.66, head: 0.1, panic: 0.6, helmL: 1, helmR: 1, lay: 1, breath: 0.6 },
  // Out of breath in flight: bent double, hands on his knees, looking back the way he came.
  breather: { ...FLAT, drop: 0.055, shift: -0.05, bend: 0.98, head: -0.5, turn: 0.8, knees: 1, lay: 1, breath: 3, quake: 0.3 },
  // Wounded and still fighting: the gun stays up and his eyes stay on you, and one thing is plainly wrong with him.
  limpLeft: { ...FLAT, drop: 0.03, bend: 0.12, limp: 1 },
  limpRight: { ...FLAT, drop: 0.03, bend: 0.12, limp: -1 },
  // Stopped, he lets the bad leg fold under him and shoots from that knee, bent over it.
  limpKneelLeft: { ...FLAT, drop: 0.28, bend: 0.2, roll: -0.1, brace: 1, swap: 1, sit: 0.35, limp: 1 },
  limpKneelRight: { ...FLAT, drop: 0.28, bend: 0.2, roll: 0.1, brace: 1, sit: 0.35, limp: -1 },
  // A round through the chest: sagging over it, the whole of him going up and down for air he does not get.
  lung: { ...FLAT, drop: 0.045, shift: -0.01, bend: 0.32, roll: 0.09, head: 0.04, stagger: 0.05, low: 0.7, breath: 3.4 },
  // The gun arm good and the other useless: side on behind the pistol, the dead arm held in against his belly or hanging.
  armLeft: { ...FLAT, drop: 0.035, bend: 0.1, roll: -0.06, twist: 0.5, stagger: -0.07, hands: 1, x: -0.34, y: -0.5, z: 0.36, leftOnly: 1 },
  // The gun arm useless: the pistol out in the left hand at the end of that arm.
  armRight: { ...FLAT, drop: 0.035, bend: 0.1, roll: 0.06, twist: -0.5, stagger: 0.085, hands: 1, x: 0.42, y: 0.12, z: 0.76, leftOnly: 1 },
  // Rung like a bell: on his feet, just.
  dazed: { ...FLAT, drop: 0.05, bend: 0.1, stagger: -0.02, woozy: 1 },
  // Seeing to himself: down on one knee, the gun on the floor beside him, his head down over his own hands at work.
  tend: { ...FLAT, drop: 0.28, shift: -0.08, bend: 0.5, head: 0.52, brace: 1, sit: 0.7, hands: 1, x: -0.16, y: -0.62, z: 0.42, flare: 0.3, pump: 0.45, lay: 1, breath: 0.8 },
  // Hurt and running: bent over the wound, one leg failing him, no pace and no form.
  fleeHurtLeft: { ...FLAT, drop: 0.05, bend: 0.52, roll: -0.08, head: -0.08, panic: 0.45, lay: 1, breath: 1.4, quake: 0.4, limp: 0.85 },
  fleeHurtRight: { ...FLAT, drop: 0.05, bend: 0.52, roll: 0.08, head: -0.08, panic: 0.45, lay: 1, breath: 1.4, quake: 0.4, limp: -0.85 },
  // On the floor (FLOOR_POSTURES): shooting from it, dragging a dead leg along it, and going out on it.
  floorFire: { ...FLAT, prop: 1 },
  floorCrawlLeft: { ...FLAT, limp: 1 },
  floorCrawlRight: { ...FLAT, limp: -1 },
  floorDying: { ...FLAT, curl: 1 },
  // Running for a wall with his nerve gone and the gun still in his hand: bent low, head pulled in under the other arm.
  panicRun: { ...FLAT, drop: 0.055, bend: 0.56, head: 0.04, panic: 0.8, helmL: 1, dangle: 1, breath: 1, quake: 0.4 },
  // The same with a wound: that hand goes to it, and a leg fails him (`limp`).
  panicRunLeft: { ...FLAT, drop: 0.06, bend: 0.6, roll: -0.08, head: -0.02, panic: 0.55, dangle: 1, breath: 1.5, quake: 0.5, limp: 0.85 },
  panicRunRight: { ...FLAT, drop: 0.06, bend: 0.6, roll: 0.08, head: -0.02, panic: 0.55, dangle: 1, breath: 1.5, quake: 0.5, limp: -0.85 },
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
/** Body heights the hips go down from a kneel onto the heel (`sit`): one knee down, and both. */
const SIT_ONE = 0.075;
const SIT_BOTH = 0.115;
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

/**
 * From one floor posture to another a man shifts his whole weight on hurt arms, slower the worse the posture says he is: at
 * `EASE` a man giving up his crawl dropped his head 30 cm in 0.15 s, as if let go.
 */
const FLOOR_EASE: Partial<Record<PostureName, number>> = { floorFire: 5, floorCrawlLeft: 2.5, floorCrawlRight: 2.5, floorDying: 1.2 };

export class Postures {
  /** `kneeDrop`: maximum drop from this body's resting stance to both knees on the floor. `seed`: his own, so two men are never in step. */
  constructor(private readonly kneeDrop = 0.25, private readonly seed = 0) {}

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
  /** His nerve went with this change: he starts back from it before he goes down or runs. */
  private starts = false;
  /** False for anyone just standing, which on the swarm's contract is everyone, so they pay nothing for any of this. */
  private active = false;

  /** Crawl's prone plan fits a man lying on the floor, so `downed` asks for it rather than repeating it. */
  get prone(): boolean {
    return FLOOR_POSTURES.has(this.name) || (this.name === 'scripted' && this.scriptProne);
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
    const n = this.now;
    return (1 - n.hands) * (1 - n.fours) * (1 - Math.max(n.helmL, n.knees, n.dangle));
  }

  /** This frame's numbers, for the animator to read. */
  get live(): Readonly<PostureShape> {
    return this.now;
  }

  /** What he is doing, by name. */
  get called(): PostureName {
    return this.name;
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

  /** 0..1 the start a man gives as his nerve goes: back and up, gone in a third of a second. */
  get recoil(): number {
    return this.starts && this.since < 0.34 ? Math.sin((this.since / 0.34) * Math.PI) : 0;
  }

  /** Seconds into the `selfShot` timeline (selfShot.ts), or -1 in any other posture. */
  get selfClock(): number {
    return this.name === 'selfShot' ? this.since : -1;
  }

  set(name: PostureName): void {
    if (name !== this.name) {
      this.since = 0;
      this.starts = FEAR_POSTURES.has(name) && !FEAR_POSTURES.has(this.name);
      this.rate = this.prone ? FLOOR_EASE[name] ?? EASE : EASE;
      // He starts to pant or shake on a beat of his own. Not in a script: a scene is timed to its clock.
      if (SHAPES[name].breath && this.now.breath < 0.01) this.clock += this.seed;
    }
    this.name = name;
    this.target = SHAPES[name];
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
    this.starts = false;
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
        if (target.kneel) value = this.kneeDrop + target.sit * SIT_BOTH;
        else if (target.brace === 1) value = this.kneeDrop + 0.035 + target.sit * SIT_ONE;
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
    if (n.brace > 0.01) {
      const lead = 0.15 - 0.03 * n.sit, trail = -0.17 + 0.026 * fit + 0.05 * n.sit;
      ankle.z += n.brace * still * height * (trail + (lead - trail) * (side > 0 ? 1 - n.swap : n.swap));
    }
    // Off the bad leg: its toe only just on the floor, out ahead of him.
    const spare = Math.max(0, side * n.limp) * still * (1 - n.brace);
    if (spare > 0.01) {
      ankle.x += side * 0.03 * height * spare;
      ankle.z += 0.13 * height * spare;
    }
    if (n.kneel > 0.01) {
      const k = n.kneel * still;
      ankle.x += (side * 0.06 * height - ankle.x) * k;
      ankle.z += (-(0.24 - 0.036 * fit - 0.05 * n.sit) * height - ankle.z) * k;
    }
  }

  /** Extra toe pitch: kneeling, the foot lies on its laces behind him. */
  toe(side: 1 | -1, moving: number): number {
    const n = this.now;
    return (1 - moving) * (n.kneel * 1.1 + n.brace * 0.8 * (side < 0 ? 1 - n.swap : n.swap) + Math.max(0, side * n.limp) * (1 - n.brace) * 0.5);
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
