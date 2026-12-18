import type { SwordLoad, SwordMove } from '../../../core/gameplay';
import type { Kit } from '../kit/kit';
import { Model } from '../kit/model';
import { packPose } from '../arms';
import { inOut, outQuad, seg } from '../curves';
import type { Anim, ViewDef } from '../def';

// Wrist targets in view space. The lead glove sits slightly farther out. Curl the fingertips all the way
// into the empty palm, with the thumb across the first two fingers.
const CLOSED = packPose({
  thumb: [1.24, 0.24, 1.08, 0.68], index: [1.42, 1.68, 1.03, 0.02], middle: [1.47, 1.68, 1.09, 0],
  ring: [1.49, 1.65, 1.04, 0], pinky: [1.51, 1.6, 1.01, -0.025],
});

type Pose = readonly [number, number, number, number, number, number];
const LEAD: Pose = [-0.171, -0.154, -0.369, 0.72, -0.22, 1.03];
const REAR: Pose = [0.173, -0.15, -0.331, 0.78, 0.25, -1.08];
const GUARD_L: Pose = [-0.102, -0.121, -0.31, 1.06, -0.19, 1.32];
const GUARD_R: Pose = [0.105, -0.122, -0.29, 1.07, 0.19, -1.32];

type Offset = readonly [number, number, number];

interface Stroke {
  left: boolean;
  load: Pose;
  contact: Pose;
  /** Bow at mid-stroke, then travel past the nominal contact on a miss. */
  arc: Offset;
  through: Offset;
}

const STROKES = {
  light1: { left: true, load: LEAD, contact: [-0.031, -0.049, -0.825, 0.24, -0.24, 0.045],
    arc: [-0.012, 0.011, 0], through: [0.004, 0.004, -0.06] },
  heavyUp: { left: false, load: [0.204, -0.136, -0.309, 0.69, 0.32, -0.91],
    contact: [0.018, -0.045, -0.902, 0.24, 0.34, -0.025], arc: [0.006, 0.018, 0], through: [-0.023, -0.004, -0.084] },
  heavyLeft: { left: true, load: [-0.274, -0.14, -0.348, 0.52, -0.48, 1.15],
    contact: [-0.044, -0.054, -0.644, 0.2, -1.09, 1.34], arc: [-0.113, 0.046, -0.119], through: [0.125, -0.004, 0.012] },
  heavyRight: { left: false, load: [0.27, -0.141, -0.34, 0.52, 0.48, -1.15],
    contact: [0.044, -0.054, -0.644, 0.2, 1.09, -1.34], arc: [0.113, 0.046, -0.119], through: [-0.125, -0.004, 0.012] },
  heavyOverhead: { left: false, load: [0.236, -0.099, -0.311, 0.62, 0.34, -0.65],
    contact: [0.042, -0.016, -0.792, -0.17, 0.41, 0.32], arc: [0.079, 0.173, -0.036], through: [-0.037, -0.11, -0.055] },
  heavyThrust: { left: false, load: [0.182, -0.255, -0.364, 0.36, 0.29, -1.42],
    contact: [0.032, -0.069, -0.614, 0.94, 0.35, -2.42], arc: [-0.034, -0.081, -0.082], through: [-0.009, 0.129, -0.006] },
} as const satisfies Partial<Record<SwordMove, Stroke>>;

const LOAD: Record<SwordLoad, Stroke> = {
  up: STROKES.heavyUp, overhead: STROKES.heavyOverhead, left: STROKES.heavyLeft,
  right: STROKES.heavyRight, thrust: STROKES.heavyThrust,
};

/** Keep the last pose per glove. Releasing a short hold, covering during recovery or buffering a jab
 * can all interrupt a clip before it reaches its last pose. Start the next motion right there. */
function boxing(model: Model): (a: Anim) => void {
  const gloves = [
    { left: true, wrist: model.sockets.gripL!, rest: LEAD, guard: GUARD_L, pose: [...LEAD], start: [...LEAD] },
    { left: false, wrist: model.sockets.gripR!, rest: REAR, guard: GUARD_R, pose: [...REAR], start: [...REAR] },
  ];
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
    const ready = inOut(loading ? seg(u, 0, 0.124) : a.swing ? seg(u, 0, 0.88) : seg(settle, 0, 0.1));

    // Uncoil to full extension at the damage frame. Turn the knuckles over late and pull the other hand to the cheek.
    const t = seg(u, 0, Math.max(0.01, a.impact));
    // Straight punches travel mostly in depth. Start a little slower to counter perspective near the face.
    const straight = stroke === STROKES.light1 || stroke === STROKES.heavyUp;
    const drive = t * t * (1 + (straight ? 0.52 : 0.93) * (1 - t));
    const turn = inOut(seg(t, 0.19, 1));
    const arc = 4 * drive * (1 - drive);
    const after = seg(u, a.impact, 1);
    const recover = inOut(seg(after, 0.12, 0.98));
    const back = 4 * recover * (1 - recover);
    // Let a miss travel through. On contact, take the load in the elbow at the point actually reached.
    const recoverySeconds = Math.max(0.001, a.swingSeconds * (1 - a.impact));
    const free = a.contact < 0 ? after : Math.max(0, after - a.contact / recoverySeconds);
    const give = a.contact < 0 ? 0 : Math.sin(Math.PI * seg(a.contact, 0, 0.075));
    const follow = (outQuad(seg(free, 0, 0.24)) - 0.34 * give) * (1 - recover);
    const cover = inOut(t);
    const releaseCover = inOut(seg(after, 0.38, 1));
    const tuck = cover * (1 - releaseCover);

    for (const glove of gloves) {
      const { left, wrist, rest, pose, start } = glove;
      const striking = stroke?.left === left;
      const target = striking ? (loading ? stroke.load : stroke.contact) : stroke || guard ? glove.guard : rest;
      const pull = !punching ? 0 : striking ? recover : releaseCover;
      for (let i = 0; i < 6; i++) {
        if (changed) start[i] = pose[i]!;
        const reach = !punching ? ready : !striking ? cover : i < 3 ? drive : turn;
        const v = start[i]! + (target[i]! - start[i]!) * reach;
        pose[i] = v + (rest[i]! - v) * pull;
      }
      if (striking && punching) {
        for (let i = 0; i < 3; i++) pose[i] = pose[i]! + arc * stroke.arc[i]! + follow * stroke.through[i]!;
        pose[0] = pose[0]! + (left ? -0.048 : 0.048) * back;
        pose[1] = pose[1]! - 0.04 * back;
      } else if (punching) {
        // The opposite shoulder rolls back with the turn. Keep the glove at the cheek through the counter window.
        pose[0] = pose[0]! + (left ? -0.024 : 0.024) * tuck;
        pose[1] = pose[1]! + 0.018 * tuck;
        pose[2] = pose[2]! + 0.042 * tuck;
      }
      wrist.position.set(pose[0]!, pose[1]!, pose[2]! + 0.038 * block);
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
