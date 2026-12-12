import { BAYONET } from '../../bayonetData';
import { bump, hold, inOut, seg } from '../curves';
import type { Anim } from '../def';
import { HANDS } from '../poses';
import { cutPose, cutThrough, type Cut } from './swordCut';

// View-space offsets from the hip pose. Only a cutting stroke turns the edge.
// The two hands travel together, with the blade just to the right of the reticle at rest.
type Pose = readonly [x: number, y: number, z: number, pitch: number];
const READY: Pose = [0.032, -0.123, 0.092, 0.288];
const LOAD: Pose = [0.050, -0.144, 0.151, 0.147];
const JAB: Pose = [-0.055, -0.048, -0.12, 0.116];
const LOW: Pose = [0.032, -0.163, 0.118, 0.109];
const DRIVE: Pose = [-0.056, -0.082, -0.15, 0.147];
const RISE: Pose = [-0.147, -0.020, 0.047, 0.419];
const CHARGE: Pose = [-0.055, -0.066, -0.16, 0.131];
const CHECK: Pose = [-0.023, -0.021, -0.036, 0.393];

// The blade and the katana share local -Z for length and -Y for the cutting
// edge. Set the edge during anticipation, then ride one plane through contact.
const HOOK = cutThrough({
  side: BAYONET.hook.sideDeg, off: 0.255, aim: 1.68, pivot: [-0.26, 0],
  hilt: [[0.42, 0.18], [0.53, 0], [0.44, -0.21]], blade: [23, 0, -27], whip: 1,
});
const CHOP = cutThrough({
  side: 90, off: 0.145, aim: 1.73, pivot: [-0.26, 0],
  hilt: [[0.33, -0.068], [0.56, -0.18], [0.55, -0.24]], blade: [22, -12, -19], whip: 1,
});
const cut = new Float64Array(6);

export const FURROW_HIP = [0.145, -0.125, -0.41] as const;
export const FURROW_ROT = [0.02, 0.075, 0] as const;

function toward(a: Anim, pose: Pose, w: number): void {
  const p = a.gunP, r = a.gunR;
  p.x += (pose[0] - p.x) * w;
  p.y += (pose[1] - p.y) * w;
  p.z += (pose[2] - p.z) * w;
  r.x += (pose[3] - r.x) * w;
}

function stroke(a: Anim, arc: Cut, p: number, hit: number, end: number, release: number): void {
  const angle = p < hit ? arc.from * (1 - seg(p, 0.15, hit) ** 2)
    : arc.to * (1 - (1 - seg(p, hit, end)) ** 2);
  cutPose(cut, arc, angle);
  const swing = hold(p, 0, 0.15, release, 1);
  const pos = a.gunP, rot = a.gunR;
  for (let i = 0; i < 3; i++) {
    pos.setComponent(i, pos.getComponent(i) * (1 - swing) + (cut[i]! - FURROW_HIP[i]!) * swing);
    rot.setComponent(i, rot.getComponent(i) * (1 - swing) + (cut[i + 3]! - FURROW_ROT[i]!) * swing);
  }
}

/** The rig owns the transition and swing clocks. */
export function furrowBlade(a: Anim): void {
  const w = inOut(a.bayonet);
  const p = Math.min(1, a.swingP);
  const b = BAYONET;
  toward(a, READY, w);
  // The glove opens just enough to clear the sling loop during the grip change.
  const slide = inOut(seg(a.bayonet, 0.08, 0.88));
  const loose = bump(slide, 0, 1);
  a.left.base = 'gripLBlade';
  a.left.to('gripL', 1 - slide);
  a.left.nudge.y -= 0.024 * loose;
  a.left.shape(HANDS.open, 0.26 * loose);
  a.gunR.x -= 0.059 * bump(a.bayonet, 0, 1);
  // Preserve the loaded pose at release until the extension takes over.
  const released = a.heavyCharge;
  toward(a, LOAD, w * inOut(Math.max(a.charge, a.swing ? released * (1 - inOut(seg(p, 0.1, 0.22))) : 0)));
  // A body arrests the hands briefly. Finish the push under the contact drag,
  // then wrench free. A miss or hard stop keeps the shorter original motion.
  const buried = a.stabDepth && a.contact >= 0 && a.contactKind !== 'hard';
  const press = buried ? inOut(seg(a.contact, 0, 0.045)) : 0;
  switch (a.swing) {
    case 'stab': {
      const pull = buried ? b.pull.stab[0] : 0.32;
      const out = hold(p, 0, b.stab.impactAt / b.stab.seconds, pull, b.pull.stab[1]);
      toward(a, JAB, out);
      a.gunP.z -= 0.085 * press * out;
      a.gunP.z += (buried ? 0.064 : 0.033) * bump(p, pull + 0.09, 0.96);
      a.gunR.x -= 0.048 * bump(p, pull, 0.9);
      break;
    }
    case 'light2': {
      stroke(a, HOOK, p, b.hook.impactAt / b.hook.seconds, 0.53, 0.58);
      a.parts.bladeSupport!.rotation.z = -a.gunR.z * 0.86;
      const dip = bump(p, 0.58, 1) ** 2;
      a.gunP.y -= 0.07 * dip;
      a.gunR.x -= 0.08 * dip;
      break;
    }
    case 'heavyThrust': {
      const hit = b.drive.impactAt / b.drive.seconds;
      toward(a, LOW, hold(p, 0, 0.16, hit, 0.46));
      const pull = buried ? b.pull.drive[0] : 0.46;
      const out = hold(p, 0.17, hit, pull, b.pull.drive[1]);
      toward(a, DRIVE, out);
      a.gunP.z -= 0.088 * press * out;
      toward(a, RISE, hold(p, pull, 0.73, 0.76, 1));
      break;
    }
    case 'heavy': {
      const end = buried ? b.pull.lunge[0] : b.lunge.seconds / (b.lunge.seconds + b.lunge.hitRecover);
      const out = hold(p, 0, 0.18, end, b.pull.lunge[1]);
      toward(a, CHARGE, out);
      a.gunP.z -= 0.075 * press * out;
      a.gunP.z += 0.076 * bump(p, end, 0.98);
      a.gunR.x -= 0.045 * bump(p, end, 0.96);
      break;
    }
    case 'cleave': {
      const hit = b.floor.impactAt / b.floor.seconds;
      stroke(a, CHOP, p, hit, 0.46, b.pull.floor[0]);
      const depth = 0.06 * press * hold(p, 0.15, hit, b.pull.floor[0], b.pull.floor[1]);
      a.gunP.x += depth * CHOP.d[0];
      a.gunP.y += depth * CHOP.d[1];
      a.gunP.z += depth * CHOP.d[2];
      break;
    }
    case 'parryWhiff':
      toward(a, CHECK, hold(p, 0, 0.17, b.check.live / b.check.seconds, 1));
      if (a.parry >= 0) {
        a.gunP.z += 0.055 * bump(a.parry, 0, 1);
        a.gunR.x -= 0.075 * bump(a.parry, 0, 1);
      }
      break;
  }
}
