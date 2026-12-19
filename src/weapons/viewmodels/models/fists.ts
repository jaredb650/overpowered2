import type { SwordLoad, SwordMove } from '../../../core/gameplay';
import type { Kit } from '../kit/kit';
import { Model } from '../kit/model';
import { packPose } from '../arms';
import { inOut, seg } from '../curves';
import type { Anim, ViewDef } from '../def';

// Wrist targets in view space. The lead glove sits slightly farther out. Curl the fingertips all the way
// into the empty palm, with the thumb across the first two fingers.
const CLOSED = packPose({
  thumb: [1.15, 0.37, 0.89, 0.32], index: [1.42, 1.68, 1.03, 0.02], middle: [1.47, 1.68, 1.09, 0],
  ring: [1.49, 1.65, 1.04, 0], pinky: [1.51, 1.6, 1.01, -0.025],
});

type Pose = readonly [number, number, number, number, number, number];
// Start wide and close. A straight aimed down the view axis otherwise shrinks in place.
const LEAD: Pose = [-0.224, -0.137, -0.318, 0.89, -0.23, 1.18];
const REAR: Pose = [0.211, -0.144, -0.283, 0.97, 0.25, -1.22];
const GUARD_L: Pose = [-0.098, -0.092, -0.277, 1.23, -0.14, 1.46];
const GUARD_R: Pose = [0.098, -0.094, -0.267, 1.23, 0.14, -1.46];

type Offset = readonly [number, number, number];

interface Stroke {
  left: boolean;
  load: Pose;
  contact: Pose;
  /** Bow at mid-stroke, travel beyond the target, and the elbow-led way home. */
  arc: Offset;
  through: Pose;
  lift: number;
  returnArc: Offset;
}

function hook(side: -1 | 1): Stroke {
  return {
    left: side < 0, lift: 0.52, load: [side * 0.392, -0.063, -0.369, 0.42, side * 0.82, -side * 1.38],
    contact: [side * 0.081, 0.005, -0.628, 0.038, side * 1.34, -side * 1.48],
    arc: [side * 0.098, 0.059, -0.073], through: [-side * 0.49, 0.034, 0.148, 0.075, side * 0.39, side * 0.34],
    returnArc: [side * 0.041, -0.123, -0.005],
  };
}

const STROKES = {
  light1: { left: true, lift: 0.13, load: LEAD, contact: [-0.009, -0.018, -0.811, 0.28, -0.39, 0.09],
    arc: [-0.069, 0.033, 0.068], through: [0.068, 0.019, -0.086, 0, -0.05, -0.1], returnArc: [-0.023, -0.091, 0.025] },
  light2: { left: false, lift: 0.16, load: REAR, contact: [-0.014, -0.025, -0.824, 0.25, 0.43, -0.06],
    arc: [0.086, 0.057, 0.066], through: [-0.092, -0.012, -0.086, 0, 0.09, 0.1], returnArc: [0.046, -0.086, 0.028] },
  heavyUp: { left: false, lift: 0.33, load: [0.285, -0.113, -0.271, 0.82, 0.35, -1.15],
    contact: [-0.032, -0.007, -0.883, 0.25, 0.47, 0.11], arc: [0.09, 0.056, 0.021],
    through: [-0.414, 0.037, 0.309, -0.03, 0.68, 0.22], returnArc: [0.052, -0.114, 0.006] },
  heavyLeft: hook(-1), heavyRight: hook(1),
  // Rise outside the guard, then cut down through centre. Keep the forearm nearly level at
  // contact so the nearer elbow doesn't project above the knuckles.
  heavyOverhead: { left: false, lift: 0.21, load: [0.268, 0.032, -0.341, 0.88, 0.48, -0.83],
    contact: [0.035, 0.004, -0.79, 0.035, 0.56, 0.08], arc: [0.048, 0.139, -0.037],
    through: [-0.174, -0.127, 0.105, -0.065, 0.22, 0.12], returnArc: [0.059, -0.034, -0.018] },
  heavyThrust: { left: false, lift: 0.17, load: [0.294, -0.198, -0.346, 0.66, 0.28, -1.59],
    contact: [0.019, -0.057, -0.605, 1.14, 0.35, -2.46], arc: [-0.026, -0.055, -0.046],
    through: [-0.374, 0.211, 0.115, -0.25, 0.69, 0.32], returnArc: [0.056, 0.045, 0.014] },
} as const satisfies Partial<Record<SwordMove, Stroke>>;

const LOAD: Record<SwordLoad, Stroke> = {
  up: STROKES.heavyUp, overhead: STROKES.heavyOverhead, left: STROKES.heavyLeft,
  right: STROKES.heavyRight, thrust: STROKES.heavyThrust,
};

/** Keep the last pose per glove. Releasing a short hold, covering during recovery or buffering a jab
 * can all interrupt a clip before it reaches its last pose. Start the next motion right there. */
function boxing(model: Model): (a: Anim) => void {
  const makeGlove = (left: boolean, rest: Pose, guard: Pose) => ({
    left, rest, guard, wrist: (left ? model.sockets.gripL : model.sockets.gripR)!,
    pose: [...rest], start: [...rest], align: 0, lift: 0, startAlign: 0, startLift: 0,
  });
  const gloves = [makeGlove(true, LEAD, GUARD_L), makeGlove(false, REAR, GUARD_R)];
  let previous: SwordMove | null = null;
  let previousLoad: SwordLoad | null = null;
  let lastU = 0;
  let settle = 1;
  return a => {
    const u = a.swingP;
    const changed = previous !== a.swing || previousLoad !== a.load || u < lastU;
    previous = a.swing;
    previousLoad = a.load;
    lastU = u;
    settle = changed ? a.dt : settle + a.dt;
    const loading = a.swing === 'load' && a.load !== null;
    const stroke: Stroke | undefined = loading ? LOAD[a.load!] : a.swing && Object.hasOwn(STROKES, a.swing)
      ? STROKES[a.swing as keyof typeof STROKES] : undefined;
    const punching = stroke && !loading;
    const guard = a.swing === 'windup' && a.charge > 0;
    const block = a.parry < 0 ? 0 : Math.sin(Math.PI * a.parry);
    const ready = inOut(loading ? seg(u, 0, 0.09) : a.swing ? seg(u, 0, 0.76) : seg(settle, 0, 0.12));

    // Shoulder starts the throw, wrist accelerates late, knuckles turn over last.
    const impact = Math.max(0.01, a.impact);
    const t = seg(u, 0, impact);
    const quick = stroke === STROKES.light1 || stroke === STROKES.light2;
    const overhead = stroke === STROKES.heavyOverhead;
    const speed = quick ? 1.18 : 1.42; // slope of drive at contact
    const drive = t * t * (1 + (2 - speed) * (1 - t));
    const turn = inOut(seg(t, overhead ? 0.43 : 0.27, 1));
    const arc = 4 * drive * (1 - drive);
    const after = seg(u, a.impact, 1);
    const recover = inOut(seg(after, quick ? 0.29 : 0.41, 0.92));
    const back = 4 * recover * (1 - recover);
    const overshoot = inOut(seg(after, 0.72, 0.9)) * (1 - inOut(seg(after, 0.9, 1)));

    // Keep the path up to the actual collision, even for a late hit. Flesh checks
    // the elbow before the shoulder resumes its turn. Plate kicks the wrist back.
    const hit = a.contact >= 0;
    const hard = hit && a.contactKind === 'hard';
    const recoverySeconds = Math.max(0.001, a.swingSeconds * (1 - a.impact));
    const free = hit ? Math.max(0, after - a.contact / recoverySeconds) : after;
    const give = hit ? Math.sin(Math.PI * seg(a.contact, 0, hard ? 0.064 : 0.094)) : 0;
    const carry = hard || quick ? 0 : Math.max(0, after - free - 0.065);
    const span = quick ? 0.29 : 0.39;
    const travel = seg(free + carry, 0, span);
    const follow = (inOut(travel) - (hard ? 0.09 * give : 0)) * (1 - recover);
    // Continue the incoming tangent of the bowed stroke, fading it as the glove
    // sweeps across. Convert from units of windup to units of follow-through.
    const coast = seg(free, 0, span);
    const momentum = coast * (1 - coast) ** 3 * speed * span * (1 - impact) / impact * (1 - recover);
    const cover = inOut(t);
    const releaseCover = inOut(seg(after, quick ? 0.26 : 0.45, 0.94));
    const tuck = cover * (1 - releaseCover);
    const roll = quick ? 0 : inOut(seg(hard ? free : after, 0, 0.34)) * (1 - releaseCover);
    const extend = inOut(seg(t, 0.14, 0.82)) * (1 - recover);
    const shoulder = inOut(seg(t, 0, 0.67)) * (1 - inOut(seg(after, quick ? 0.18 : 0.29, 0.83)));

    for (const glove of gloves) {
      const { left, wrist, rest, pose, start } = glove;
      if (changed) {
        glove.startAlign = glove.align;
        glove.startLift = glove.lift;
      }
      const striking = stroke?.left === left;
      const arm = left ? a.left : a.right;
      const fade = 1 - (punching ? cover : ready);
      glove.align = glove.startAlign * fade;
      glove.lift = glove.startLift * fade;
      const target = striking ? (loading ? stroke.load : stroke.contact) : stroke || guard ? glove.guard : rest;
      const pull = !punching ? 0 : striking ? recover : releaseCover;
      for (let i = 0; i < 6; i++) {
        if (changed) start[i] = pose[i]!;
        const reach = !punching ? ready : !striking ? cover : i < 3 ? drive : turn;
        const v = start[i]! + (target[i]! - start[i]!) * reach;
        pose[i] = v + (rest[i]! - v) * pull;
        if (striking && punching) pose[i] = pose[i]! + follow * stroke.through[i]!;
      }
      if (striking && punching) {
        for (let i = 0; i < 3; i++) {
          const tangent = stroke.contact[i]! - start[i]! - 4 * stroke.arc[i]!;
          pose[i] = pose[i]! + momentum * tangent + arc * stroke.arc[i]! + back * stroke.returnArc[i]!;
        }
        pose[2] = pose[2]! + give * (hard ? 0.131 : 0.068) * (1 - recover);
        // The wrist dips and comes a little too close before settling into guard.
        const dip = overshoot * (quick ? 0.012 : 0.019);
        pose[1] = pose[1]! - dip;
        pose[2] = pose[2]! + dip;
        pose[3] = pose[3]! + 0.19 * back - 3 * dip;
        glove.align += (overhead ? 1 : 0.88) * extend;
        glove.lift += stroke.lift * shoulder;
      } else if (punching && overhead) {
        // Keep the lead hand by the cheek as the rear shoulder comes through.
        pose[0] = pose[0]! - 0.055 * tuck - 0.012 * roll;
        pose[1] = pose[1]! - 0.012 * tuck;
      } else if (punching) {
        // The opposite shoulder rolls back with the turn. Keep the glove at the cheek through the counter window.
        pose[0] = pose[0]! + (left ? -1 : 1) * (0.097 * tuck + 0.093 * roll);
        pose[1] = pose[1]! - 0.024 * tuck;
        pose[2] = pose[2]! + 0.021 * tuck + 0.014 * roll;
      }
      arm.alignForearm = glove.align;
      arm.shoulderLift = glove.lift;
      wrist.position.set(pose[0]! + (left ? -0.039 : 0.039) * block, pose[1]! - 0.035 * block, pose[2]! + 0.057 * block);
      wrist.rotation.set(pose[3]!, pose[4]!, pose[5]!, 'YXZ');
    }
  };
}

export function fistsDef(kit: Kit): ViewDef {
  const model = new Model(kit.mesher(), kit.mats, { ao: false });
  model.socket('gripR', [0, 0, 0]);
  model.socket('gripL', [0, 0, 0]);
  model.socket('muzzle', [0, -0.06, -0.6]);
  return {
    id: 'fists', model, pos: [0, 0, 0], rot: [0, 0, 0],
    recoil: { back: 0, lift: 0, pitch: 0, yaw: 0, roll: 0, omega: 40, zeta: 0.7 },
    left: { socket: 'gripL', pose: CLOSED }, right: { socket: 'gripR', pose: CLOSED },
    animate: boxing(model),
  };
}
