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
// High guard with a little daylight between the gloves for the sight line.
const LEAD: Pose = [-0.166, -0.105, -0.337, 1.01, -0.23, 1.18];
const REAR: Pose = [0.151, -0.108, -0.298, 1.09, 0.25, -1.22];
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
  /** Fraction of the post-impact interval before the wrist starts back. */
  retract: number;
  returnArc: Offset;
}

function hook(side: -1 | 1): Stroke {
  return {
    left: side < 0, lift: 0.52, retract: 0.21, load: [side * 0.212, -0.148, -0.308, 0.45, side * 0.82, -side * 1.38],
    contact: [side * 0.081, 0.005, -0.628, 0.038, side * 1.34, -side * 1.48],
    arc: [side * 0.098, 0.073, -0.073], through: [-side * 0.272, 0.023, 0.079, 0.075, side * 0.39, side * 0.34],
    returnArc: [side * 0.029, -0.041, -0.005],
  };
}

const STROKES = {
  light1: { left: true, lift: 0.13, retract: 0.12, load: LEAD, contact: [-0.009, -0.018, -0.811, 0.28, -0.39, 0.09],
    arc: [-0.031, 0.005, 0.052], through: [0.068, 0.019, -0.086, 0, -0.05, -0.1], returnArc: [-0.008, -0.022, 0.025] },
  heavyUp: { left: false, lift: 0.33, retract: 0.30, load: [0.19, -0.162, -0.277, 0.58, 0.54, -1.15],
    contact: [-0.032, -0.007, -0.883, 0.25, 0.47, 0.11], arc: [0.046, 0.024, -0.034],
    through: [-0.125, 0.019, 0.036, -0.03, 0.24, 0.22], returnArc: [0.014, -0.032, 0.006] },
  heavyLeft: hook(-1), heavyRight: hook(1),
  // Rise outside the guard, then cut down through centre. Keep the forearm nearly level at
  // contact so the nearer elbow doesn't project above the knuckles.
  heavyOverhead: { left: false, lift: 0.21, retract: 0.32, load: [0.201, -0.06, -0.296, 1.04, 0.48, -0.83],
    contact: [0.035, 0.004, -0.79, 0.035, 0.56, 0.08], arc: [0.065, 0.164, -0.037],
    through: [-0.174, -0.127, 0.105, -0.065, 0.22, 0.12], returnArc: [0.032, -0.024, -0.018] },
  heavyThrust: { left: false, lift: 0.17, retract: 0.27, load: [0.19, -0.177, -0.289, 0.48, 0.28, -1.59],
    contact: [0.019, -0.057, -0.605, 1.14, 0.35, -2.46], arc: [-0.026, -0.055, -0.046],
    through: [-0.125, 0.181, 0.052, -0.25, 0.38, 0.32], returnArc: [0.032, 0.027, 0.014] },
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
    const ready = inOut(loading ? seg(u, 0, 0.095) : a.swing ? seg(u, 0, 0.76) : seg(settle, 0, 0.12));

    // Shoulder starts the throw, wrist accelerates late, knuckles turn over last.
    const impact = Math.max(0.01, a.impact);
    const t = seg(u, 0, impact);
    const quick = stroke === STROKES.light1;
    const overhead = stroke === STROKES.heavyOverhead;
    const speed = quick ? 1.18 : overhead ? 1.6 : 1.85; // slope of drive at contact
    const drive = t * t * (1 + (2 - speed) * (1 - t));
    const turn = inOut(seg(t, overhead ? 0.4 : 0.09, 1));
    const arc = 4 * drive * (1 - drive);
    const after = seg(u, a.impact, 1);
    const recover = inOut(seg(after, stroke?.retract ?? 0, 1));
    const back = 4 * recover * (1 - recover);
    const side = stroke?.left ? -1 : 1;

    // Keep the path up to the actual collision, even for a late hit. Flesh checks
    // the elbow before the shoulder resumes its turn. Plate kicks the wrist back.
    const hit = a.contact >= 0;
    const hard = hit && a.contactKind === 'hard';
    const recoverySeconds = Math.max(0.001, a.swingSeconds * (1 - a.impact));
    const free = hit ? Math.max(0, after - a.contact / recoverySeconds) : after;
    // Let the elbow fold quickly, then drive the knuckles back into the target.
    const give = hit ? inOut(seg(a.contact, 0, 0.028)) * (1 - inOut(seg(a.contact, 0.028, hard ? 0.085 : 0.076))) : 0;
    const press = hit && !hard && !quick ? inOut(seg(a.contact, 0.028, 0.083)) : 0;
    const carry = hard || quick ? 0 : Math.max(0, after - free - 0.065);
    const span = quick ? 0.29 : 0.39;
    const travel = seg(free + carry, 0, span);
    const follow = inOut(travel) - (hard ? 0.09 * give : 0);
    // Continue the incoming tangent of the bowed stroke, fading it as the glove
    // sweeps across. Convert from units of windup to units of follow-through.
    const coast = seg(free, 0, span);
    const momentum = coast * (1 - coast) ** 3 * speed * span * (1 - impact) / impact;
    const cover = inOut(t);
    const releaseCover = inOut(seg(after, quick ? 0.27 : 0.36, 0.96));
    const tuck = cover * (1 - releaseCover);
    const roll = inOut(seg(t, 0.06, 0.77)) * (1 + 0.35 * follow * (1 - recover)) * (1 - releaseCover);
    const extend = inOut(seg(t, 0.14, 0.82)) * (1 - inOut(seg(after, quick ? 0.09 : 0.18, 0.87)));
    const shoulder = inOut(seg(t, 0, quick ? 0.67 : 0.51)) * (1 - inOut(seg(after, quick ? 0.05 : 0.13, 0.78)));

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
      const pull = punching && !striking ? releaseCover : 0;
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
          pose[i] = pose[i]! + momentum * tangent + arc * stroke.arc[i]!;
        }
        pose[2] = pose[2]! + give * (hard ? 0.14 : quick ? 0.068 : 0.104) - 0.046 * press;
        // Blend x/z and y/z in the camera plane. Linear camera-space travel
        // would squeeze most of the visible return into the last few frames.
        if (recover > 0) {
          const weight = recover * pose[2]!;
          const pullBack = weight / (weight + (1 - recover) * rest[2]);
          for (let i = 0; i < 6; i++) {
            pose[i] = pose[i]! + (rest[i]! - pose[i]!) * (i < 3 ? pullBack : recover);
            if (i < 3) pose[i] = pose[i]! + back * stroke.returnArc[i]!;
          }
          pose[3] = pose[3]! + 0.19 * back;
        }
        glove.align += (overhead ? 1 : 0.88) * extend * (1 - 0.22 * give);
        glove.lift += stroke.lift * shoulder;
      } else if (loading && !striking) {
        // Reach out with the opposite shoulder as the punching side winds back.
        pose[2] = pose[2]! - 0.082 * ready;
        pose[1] = pose[1]! + 0.019 * ready;
        glove.lift += 0.12 * ready;
      } else if (punching) {
        // Turn the covering forearm in and draw the glove back against the cheek.
        pose[0] = pose[0]! - side * (0.044 * tuck + 0.018 * roll);
        pose[1] = pose[1]! + 0.012 * roll;
        pose[2] = pose[2]! + 0.011 * tuck;
        pose[5] = pose[5]! + side * 0.22 * roll;
        glove.lift += 0.055 * roll;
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
