import { BAYONET } from '../../bayonetData';
import { bump, hold, inOut, outQuad, seg } from '../curves';
import type { Anim } from '../def';
import { HANDS } from '../poses';
import { cutReach, cutThrough, leverPose, type Cut } from './swordCut';
import { carryPose } from './swordMotion';

// View-space offsets from the hip pose. Only a cutting stroke turns the edge.
// The two hands travel together, with the blade just to the right of the reticle at rest.
type Pose = readonly [x: number, y: number, z: number, pitch: number];
const READY: Pose = [0.032, -0.123, 0.092, 0.288];
const LOAD: Pose = [0.082, -0.169, 0.158, 0.105];
const JAB: Pose = [-0.055, -0.048, -0.12, 0.116];
const HIGH: Pose = [-0.105, -0.055, 0.12, 0.23];
const RETURN_JAB: Pose = [-0.055, 0.014, -0.143, 0.064];
const LOW: Pose = [0.102, -0.195, 0.159, 0.056];
const DRIVE: Pose = [-0.056, -0.082, -0.15, 0.147];
const RISE: Pose = [-0.147, -0.020, 0.047, 0.419];
const CHARGE: Pose = [-0.055, -0.066, -0.16, 0.131];
const CHECK: Pose = [-0.023, -0.021, -0.036, 0.393];

// The blade and the katana share local -Z for length and -Y for the cutting
// edge. Set the edge during anticipation, then ride one plane through contact.
function hook(left: boolean, heavy: boolean): Cut {
  // Reflect the plane and its offset together so both grips stay below the eye.
  return cutThrough({
    side: left ? 180 - BAYONET.hook.sideDeg : BAYONET.hook.sideDeg,
    off: left ? -0.255 : 0.255, aim: 1.68, pivot: [-0.26, 0],
    hilt: [[0.34, 0.216], [0.53, 0], [0.45, heavy ? -0.245 : -0.224]],
    blade: [32, 0, heavy ? -49 : -39],
  });
}
const RIGHT = hook(false, false), LEFT = hook(true, false);
const HEAVY_RIGHT = hook(false, true), HEAVY_LEFT = hook(true, true);
const CHOP = cutThrough({
  side: 90, off: 0.145, aim: 1.73, pivot: [-0.26, 0],
  hilt: [[0.30, 0.008], [0.56, -0.18], [0.55, -0.24]], blade: [29, -12, -25],
});
const cut = new Float64Array(6);
const base = new Float64Array(6);

export const FURROW_HIP = [0.145, -0.125, -0.41] as const;
export const FURROW_ROT = [0.02, 0.075, 0] as const;

function toward(a: Anim, pose: Pose, w: number, turn = w): void {
  const p = a.gunP, r = a.gunR;
  p.x += (pose[0] - p.x) * w;
  p.y += (pose[1] - p.y) * w;
  p.z += (pose[2] - p.z) * w;
  r.x += (pose[3] - r.x) * turn;
}

// Carry speed across the contact frame. A smoothstep here would already have
// stopped the hands before the rig applies contact drag.
function extension(p: number, start: number, hit: number, pull: number, free: number): number {
  const t = seg(p, start, hit);
  return t * t * (1.65 - 0.65 * t) * (1 - inOut(seg(p, pull, free)));
}

// The rear grip starts the withdrawal before the nose lifts. On a miss the
// remaining momentum carries the whole model past contact, then dies away.
function thrust(a: Anim, pose: Pose, p: number, start: number, hit: number, pull: number, free: number): number {
  const reach = extension(p, start, hit, pull, free);
  const pitch = extension(p, start, hit, pull + 0.055, Math.min(1, free + 0.07));
  toward(a, pose, reach, pitch * (0.58 + 0.42 * pitch));
  return reach;
}

function follow(p: number, hit: number, end: number): number {
  const t = seg(p, hit, end);
  // Peak at one third, then take twice as long to settle.
  return 6.75 * t * (1 - t) ** 2;
}

// Match incoming angular speed at the crossing, then spend the remaining arc
// braking. A short follow-through needs a steeper brake to avoid reversing.
export function furrowTravel(p: number, start: number, hit: number, end: number, from: number, to: number, speed: number): number {
  if (p < hit) {
    const u = seg(p, start, hit);
    return from * (1 - u * u * (3 - speed + (speed - 2) * u));
  }
  const u = seg(p, hit, end);
  const rate = -from / to * speed * (end - hit) / (hit - start);
  // Above slope 3 the cubic would overshoot. Keep its initial speed and
  // zero end speed, but spread the last few degrees across the whole tail.
  if (rate > 3) return to * (1 - (1 - u) ** 3 / (1 + (rate - 3) * u));
  return to * (inOut(u) + rate * u * (1 - u) ** 2);
}

function stroke(a: Anim, arc: Cut, p: number, hit: number, brake: number, end: number, loaded = 0): void {
  // The hands lead in, then brake first. The tip keeps rotating about them.
  // Both angles stay in the same plane so the edge still leads throughout.
  // A held cut is already wound up. Spend its release moving into the arc.
  const start = 0.15 - 0.13 * loaded;
  const hand = furrowTravel(p, start, hit, brake, arc.from, arc.to, 1.18);
  const [load, contact, finish] = arc.wrist;
  const blade = furrowTravel(p, start, hit, end, arc.from + load - contact, arc.to + finish - contact, 1.88);
  leverPose(cut, arc, hand, cutReach(arc, hand), contact + blade - hand);
  const pos = a.gunP, rot = a.gunR;
  if (p < start || p > end) {
    for (let i = 0; i < 3; i++) {
      base[i] = FURROW_HIP[i]! + pos.getComponent(i);
      base[i + 3] = FURROW_ROT[i]! + rot.getComponent(i);
    }
    if (p < start) carryPose(cut, base, cut, loaded + (1 - loaded) * inOut(p / start), 0.018, 0.027, 0.075);
    else carryPose(cut, cut, base, inOut(seg(p, end, 1)), -0.065, 0.059, 0.17);
  }
  pos.set(cut[0]! - FURROW_HIP[0], cut[1]! - FURROW_HIP[1], cut[2]! - FURROW_HIP[2]);
  rot.set(cut[3]! - FURROW_ROT[0], cut[4]! - FURROW_ROT[1], cut[5]! - FURROW_ROT[2]);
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
  // A quick tap needs a visible pickup during the press. Reserve the rest of
  // the draw for a held charge. Carry that pose into the release unchanged.
  const held = Math.max(a.charge, a.swing ? a.heavyCharge : 0);
  const load = 0.62 * inOut(seg(held, 0, 0.24)) + 0.38 * inOut(seg(held, 0.18, 1));
  const left = a.swing === 'light1' || a.swing === 'heavyLeft' || a.load === 'left';
  if (left || a.swing === 'light2' || a.swing === 'heavyRight' || a.load === 'right') {
    const heavy = a.swing === 'heavyLeft' || a.swing === 'heavyRight';
    const arc = heavy ? (left ? HEAVY_LEFT : HEAVY_RIGHT) : (left ? LEFT : RIGHT);
    const timing = heavy ? b.heavyHook : b.hook;
    stroke(a, arc, a.swing === 'load' ? 0 : p, timing.impactAt / timing.seconds,
      heavy ? 0.51 : 0.49, heavy ? 0.68 : 0.62, load);
    a.parts.bladeSupport!.rotation.z = -a.gunR.z * 0.86;
    return;
  }
  toward(a, LOAD, w * load * (a.swing ? 1 - inOut(seg(p, 0.18, 0.32)) : 1));
  // A body arrests the hands briefly. Finish the push under the contact drag,
  // then wrench free. A hard stop kicks back into the hands.
  const buried = a.stabDepth && a.contact >= 0 && a.contactKind !== 'hard';
  const press = buried ? outQuad(seg(a.contact, 0, 0.045)) : 0;
  // A late contact takes over the remaining follow-through without a jump.
  const stop = a.contact >= 0 && a.contactKind === 'hard';
  const coast = stop ? 1 - outQuad(seg(a.contact, 0, 0.024)) : 1 - press;
  const recoil = stop ? follow(a.contact, 0, 0.125) * (1 - inOut(seg(p, 0.85, 1))) : 0;
  switch (a.swing) {
    case 'stab': {
      const pull = buried ? b.pull.stab[0] : 0.32;
      const hit = b.stab.impactAt / b.stab.seconds;
      const out = thrust(a, JAB, p, 0, hit, pull, b.pull.stab[1]);
      const carry = coast * follow(p, hit, 0.45);
      a.gunP.x -= 0.019 * carry;
      a.gunP.z -= 0.085 * press * out + 0.063 * carry - 0.043 * recoil;
      a.gunP.z += (buried ? 0.064 : 0.033) * bump(p, pull + 0.09, 0.96) ** 2;
      a.gunR.x += 0.045 * recoil - 0.046 * bump(p, pull, 0.86) ** 2 + 0.022 * bump(p, 0.83, 1) ** 2;
      break;
    }
    case 'stab2': {
      const hit = b.stab2.impactAt / b.stab2.seconds;
      const pull = buried ? b.pull.stab2[0] : 0.38;
      toward(a, HIGH, hold(p, 0, 0.12, hit, 0.42));
      const out = thrust(a, RETURN_JAB, p, 0.09, hit, pull, b.pull.stab2[1]);
      a.gunP.z -= 0.075 * press * out + 0.053 * coast * follow(p, hit, 0.49) - 0.04 * recoil;
      a.gunP.x -= 0.085 * bump(p, pull, 0.95) ** 2;
      a.gunR.x += 0.04 * recoil + 0.065 * bump(p, pull, 1) ** 2;
      break;
    }
    case 'heavyThrust': {
      const hit = b.drive.impactAt / b.drive.seconds;
      toward(a, LOW, hold(p, 0, 0.14, hit, 0.46), hold(p, 0.025, 0.17, hit, 0.46));
      const pull = buried ? b.pull.drive[0] : 0.46;
      const out = thrust(a, DRIVE, p, 0.17, hit, pull, b.pull.drive[1]);
      const carry = coast * follow(p, hit, 0.55);
      a.gunP.x -= 0.031 * carry;
      a.gunP.y += 0.024 * carry;
      a.gunP.z -= 0.088 * press * out + 0.078 * carry - 0.054 * recoil;
      a.gunR.x += 0.049 * recoil + 0.021 * carry;
      toward(a, RISE, hold(p, pull, 0.715, 0.715, 0.96), hold(p, pull + 0.058, 0.79, 0.79, 1));
      break;
    }
    case 'heavy': {
      const end = buried ? b.pull.lunge[0] : b.lunge.seconds / b.lunge.clip;
      const out = thrust(a, CHARGE, p, 0, 0.16, end, b.pull.lunge[1]);
      // Ease through the initial extension into the travelling pose instead of
      // cutting off all forward speed while the player is still moving.
      a.gunP.z += (0.048 * (1 - outQuad(seg(p, 0.16, 0.23))) - 0.075 * press) * out;
      a.gunP.z += 0.076 * bump(p, end, 0.98) ** 2 + 0.06 * recoil;
      a.gunR.x += 0.063 * recoil - 0.045 * bump(p, end, 0.96) ** 2;
      break;
    }
    case 'cleave': {
      const hit = b.floor.impactAt / b.floor.seconds;
      stroke(a, CHOP, p, hit, 0.42, b.pull.floor[0]);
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
