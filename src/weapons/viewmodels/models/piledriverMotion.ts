/** Piledriver action. Sample the rig clocks directly so interruption, low frame rates and shop poses agree. */
import { PILEDRIVER_RELOAD as R } from '../../piledriver';
import { bump, hold, inOut, inQuad, outCubic, outQuad, seg } from '../curves';
import type { Anim } from '../def';
import { HANDS } from '../poses';
import { pullTrigger } from './common';

// One cartridge pitch per station. The last station is just inside the feed mouth.
export const PATH = [
  [0.011, 0.105], [-0.008, 0.105], [-0.027, 0.105], [-0.046, 0.105], [-0.065, 0.105],
  [-0.083, 0.099], [-0.096, 0.085], [-0.099, 0.066], [-0.098, 0.047],
] as const;
export const LINK_NAMES = PATH.map((_, i) => 'link' + i);
export const WINDOW = ['window0', 'window1', 'window2', 'window3', 'window4'] as const;
export const CHARGE_TRAVEL = 0.098;

function belt(a: Anim, feed: number): void {
  const p = a.reload;
  const parts = a.parts;
  const rounds = p >= 0.327 ? Math.min(a.magSize, a.mag + a.reserve) : a.mag;
  const tucked = 7 * hold(p, 0.121, 0.163, 0.519, 0.588);
  const n = PATH.length;
  const inside = rounds - n + Math.floor(tucked);
  for (let i = 0; i < WINDOW.length; i++) {
    const link = parts[WINDOW[i]!]!;
    link.visible = i < inside;
    link.position.y -= 0.003 * bump(feed, 0, 1);
  }
  parts.belt!.visible = rounds > 0;
  // Uncurl over the lip. The span bows behind the hand, then drops onto the tray from the leader back.
  const lift = hold(p, 0.517, 0.553, 0.571, R.lay) + 0.58 * hold(p, 0.114, 0.131, 0.14, 0.16);
  const angle = lift * 1.48;
  const [px, py] = PATH[6];
  const carry = (1 - a.aim) * Math.min(1, a.speed * 0.15) * Math.sin(a.time * 10);
  const hop = bump(a.sinceFire, 0.01, 0.114);
  const swing = 0.004 * carry + 0.005 * hop + 0.006 * bump(a.draw, 0.3, 0.95)
    + 0.006 * bump(p, R.seat, 0.54) + 0.004 * bump(p, R.slam, 0.77);
  for (let i = 0; i < n; i++) {
    // As ammo drops the same physical link shifts one station towards the chamber.
    const link = parts[LINK_NAMES[(n - rounds % n + i) % n]!]!;
    const d = i + tucked + feed;
    link.visible = i < rounds && d <= n - 1;
    if (!link.visible && i !== 0) continue;
    const station = Math.floor(d);
    const from = PATH[station]!;
    const to = PATH[Math.min(n - 1, station + 1)]!;
    const x = from[0] + (to[0] - from[0]) * (d - station);
    const y = from[1] + (to[1] - from[1]) * (d - station);
    const bend = bump(d, 3, 8);
    if (d < 6 && lift > 0) {
      // Bend each span about the next pin. Rotating each case around the same point stretches the links.
      link.position.set(px, py, 0);
      for (let k = 5; k >= station; k--) {
        const turn = angle - 0.16 * k * lift;
        const cos = Math.cos(turn), sin = Math.sin(turn);
        const end = PATH[k + 1]!;
        const start = PATH[k]!;
        const dx = (k === station ? x : start[0]) - end[0];
        const dy = (k === station ? y : start[1]) - end[1];
        link.position.x += dx * cos - dy * sin;
        link.position.y += dx * sin + dy * cos;
      }
    } else link.position.set(x, y, 0);
    link.position.y += bump(d, 0, 6) * (0.012 * bump(p, 0.578, 0.623) + 0.004 * bump(p, 0.625, 0.65));
    link.position.x -= swing * bend;
    link.position.z += 0.003 * hop * bend;
    link.rotation.z = 1.62 * inOut(seg(d, 3.6, 7)) + (angle - 0.16 * d * lift) * (1 - inOut(seg(d, 5, 7)));
    link.rotation.x = bend * (0.04 * hop + 0.035 * carry);
    if (i === 0) parts.leader!.position.copy(link.position);
  }
}

// Time, right/up/back in mm, pitch in radians. Carry velocity through the intermediate poses.
// The firing hand supports the gun throughout. The left hand and box move relative to that support.
type Key = readonly [number, number, number, number, number];
const CARRY: readonly Key[] = [
  [0, 0, 0, 0, 0],
  [0.035, -15, -14, 12, -0.065], // break the foregrip
  [R.latch, -40, 0, 3, -0.021],
  [0.104, -65, 34, -46, 0.094],
  [0.151, -55, 22, -54, 0.022],
  [R.detach, -40, 33, -33, 0.04],
  [0.228, -56, 20, -22, -0.026],
  [0.291, -33, 58, -61, 0.123], // the weight comes off the hanger
  [0.372, -11, 39, -74, 0.064],
  [0.43, -37, 12, -46, -0.055],
  [R.seat, -55, 31, -31, 0.021],
  [0.496, -39, 38, -39, 0.067],
  [0.533, -49, 17, -42, -0.016],
  [0.574, -66, 5, -67, -0.064], // dip under the belt
  [R.lay, -57, 13, -64, -0.03],
  [0.664, -40, 38, -37, 0.054],
  [R.slam, -51, 14, -25, -0.025],
  [0.72, -47, -5, -32, -0.107], // heel of the hand drives the lid down
  [0.759, -30, 32, -56, 0.036],
  [0.786, -23, 27, -66, 0.022],
  [R.rear, -48, 39, -23, 0.079],
  [0.857, -55, 43, -16, 0.064],
  [R.home, -49, 26, -46, -0.012],
  [0.913, -34, 12, -60, -0.074],
  [0.962, 3, -12, -14, -0.046],
  [0.984, 4, 4, 3, 0.012],
  [1, 0, 0, 0, 0],
];
const BOX: readonly Key[] = [
  [R.detach, 0, 0, 0, 0],
  [0.224, -72, 4, 16, -0.041],
  [0.263, -162, -92, 62, -0.24],
  [0.307, -218, -346, 45, -0.28],
  [0.346, -171, -350, -24, 0.24],
  [0.409, -102, -60, -38, 0.18],
  [0.446, -68, -6, -9, 0.044],
  [0.466, -43, -4, -4, 0.017],
  [R.seat, 0, 0, 0, 0],
];

// Cubic Hermite with time-weighted tangents. Stops at each end, never stores state between frames.
function travel(keys: readonly Key[], p: number, pos: Anim['gunP'], rot: { x: number }): void {
  if (p <= keys[0]![0] || p >= keys[keys.length - 1]![0]) return;
  let i = 0;
  while (keys[i + 1]![0] < p) i++;
  const prev = keys[i - 1], a = keys[i]!, b = keys[i + 1]!, next = keys[i + 2];
  const span = b[0] - a[0];
  const t = (p - a[0]) / span;
  const w = inOut(t);
  const u = prev ? t * (1 - t) ** 2 * span / (b[0] - prev[0]) : 0;
  const v = next ? t * t * (t - 1) * span / (next[0] - a[0]) : 0;
  for (let axis = 1; axis <= 4; axis++) {
    const value = a[axis]! * (1 - w) + b[axis]! * w
      + u * (b[axis]! - (prev ?? a)[axis]!) + v * ((next ?? b)[axis]! - a[axis]!);
    if (axis === 4) rot.x += value;
    else pos.setComponent(axis - 1, pos.getComponent(axis - 1) + value * 0.001);
  }
}

function reload(a: Anim): void {
  const p = a.reload;
  const parts = a.parts;
  travel(CARRY, p, a.gunP, a.gunR);
  const box = parts.box!;
  travel(BOX, p, box.position, box.rotation);
  box.visible = p < 0.304 || p > 0.35;

  // Pop the latch, catch the lid briefly at the top, then drive it through the last half of its arc.
  const raise = outQuad(seg(p, R.latch, 0.119));
  const close = seg(p, 0.652, R.slam);
  const up = raise * (1 - close * close * (0.7 + 0.3 * close));
  const stop = bump(p, R.slam, 0.728);
  parts.cover!.rotation.x = -1.24 * up - 0.095 * bump(p, 0.091, 0.139) + 0.055 * bump(p, 0.139, 0.184)
    - 0.072 * bump(p, 0.621, 0.656) - 0.045 * stop;
  parts.catch!.position.z -= 0.006 * hold(p, 0.046, R.latch, 0.073, 0.092) + 0.003 * stop;
  parts.latch!.rotation.x = -parts.cover!.rotation.x;

  // Take up the slack before the sharp pull. The glove continues rearward as the spring takes over.
  const wind = seg(p, 0.768, R.rear);
  const pull = (0.11 * wind + 0.89 * inQuad(wind)) * (1 - inQuad(seg(p, 0.862, R.home)));
  parts.charge!.position.z += CHARGE_TRAVEL * pull;
  parts.bolt!.position.z += 0.082 * pull;
  const h = a.left;
  const partial = a.mag > 0;
  const boxStart = partial ? 0.149 : 0.094;
  const onBox = a.mods?.has('piledriverBox') ? 'boxHoldExt' : 'boxHold';
  h.fingerRate = 46;
  h.to('coverHold', inOut(seg(p, 0.002, R.latch)));
  if (partial) h.to('beltHold', inOut(seg(p, 0.081, 0.119)));
  h.to(onBox, inOut(seg(p, boxStart, R.detach)));
  h.to('beltHold', outQuad(seg(p, R.seat, 0.519)));
  h.to('coverHold', inOut(seg(p, R.lay, 0.648)));
  h.to(p < R.rear ? 'chargeHold' : 'chargeRelease', inOut(seg(p, R.slam, 0.764)));
  h.to('gripL', inOut(seg(p, 0.868, 0.98)));

  // Sweep around the box on both crossings. The lid and the belt each get a separate fingertip release.
  const reach = bump(p, 0, R.latch);
  const gather = partial ? bump(p, 0.081, 0.119) : 0;
  const drop = bump(p, boxStart, R.detach);
  const pluck = bump(p, R.seat, 0.519);
  const palm = bump(p, R.lay, 0.648);
  const catchHandle = bump(p, R.slam, 0.764);
  const peel = hold(p, R.rear, 0.889, 0.905, 0.977);
  h.nudge.x -= 0.121 * reach + 0.051 * gather + 0.071 * drop + 0.049 * pluck
    + 0.048 * palm + 0.083 * catchHandle + 0.137 * peel;
  h.nudge.y += 0.015 * reach + 0.023 * gather + 0.026 * drop + 0.018 * pluck
    + 0.042 * palm - 0.043 * catchHandle - 0.102 * bump(p, 0.865, 0.98);
  h.nudge.z += 0.066 * reach + 0.038 * drop + 0.022 * gather - 0.038 * palm + 0.036 * catchHandle
    + 0.036 * bump(p, R.rear, 0.901) - 0.058 * bump(p, 0.901, 0.98);
  h.shape(HANDS.relaxed, hold(p, 0, 0.025, 0.927, 0.984));
  h.shape(HANDS.open, 0.7 * reach + 0.62 * drop + 0.65 * palm);
  h.shape(HANDS.cup, hold(p, 0.031, R.latch, 0.082, 0.115) + hold(p, boxStart, R.detach, R.seat, 0.509));
  if (partial) h.shape(HANDS.pinch, hold(p, 0.09, 0.119, 0.148, 0.172));
  h.shape(HANDS.pinch, hold(p, 0.49, 0.519, R.lay, 0.626));
  h.shape(HANDS.knifeHand, hold(p, R.lay, 0.645, R.slam, 0.741));
  h.shape(HANDS.crank, hold(p, 0.732, 0.764, 0.842, 0.867));
  h.shape(HANDS.open, 0.85 * peel);
}

export function animatePiledriver(a: Anim): void {
  const parts = a.parts;
  const t = a.sinceFire;
  const kick = outCubic(seg(t, 0, 0.026)) * (1 - inOut(seg(t, 0.029, 0.08)));
  const stroke = outCubic(seg(t, 0, 0.05)) * (1 - inQuad(seg(t, 0.054, 0.108)));
  const feed = 1 - inOut(seg(t, 0.033, 0.092));
  parts.barrel!.position.z += 0.022 * kick;
  parts.bolt!.position.z += 0.082 * stroke;
  parts.pawl!.position.x -= 0.019 * (1 - feed) * (1 - inOut(seg(t, 0.092, 0.12)));
  parts.box!.rotation.x += 0.028 * bump(t, 0.013, 0.12);
  a.gunP.z -= 0.004 * bump(t, 0.108, 0.15);
  pullTrigger(a, 0.09, 0.3);
  a.glow('sight', 1);
  if (a.draw < 1) {
    const drag = 1 - inOut(seg(a.draw, 0.065, 0.79));
    a.gunP.y -= 0.063 * drag;
    a.gunP.z += 0.041 * drag;
    a.gunR.x += 0.029 * bump(a.draw, 0.69, 1) - 0.285 * drag;
    parts.box!.rotation.x -= 0.069 * bump(a.draw, 0.23, 0.98);
  }
  if (a.reload >= 0) reload(a);
  belt(a, feed);
}
