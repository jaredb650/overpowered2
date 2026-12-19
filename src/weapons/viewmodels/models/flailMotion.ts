/** The Flail's part and hand poses. Everything is sampled from the rig clocks, including interrupted reloads. */
import type { Anim } from '../def';
import { bump, hold, inOut, inQuad, outCubic, seg } from '../curves';
import { HANDS } from '../poses';
import { pullTrigger } from './common';

// Equal-length steps around the lip and down into the common mouth of both boxes, in model XY.
export const BELT_PATH = [
  [0.012, 0.0715], [-0.001, 0.0715], [-0.014, 0.0715], [-0.027, 0.0715],
  [-0.04, 0.069], [-0.05, 0.061], [-0.056, 0.0495], [-0.057, 0.0365],
  [-0.054, 0.024], [-0.048, 0.0125], [-0.043, 0.0005],
] as const;
export const LINK_NAMES = BELT_PATH.map((_, i) => 'link' + i);
export const WINDOW_LINKS = ['window0', 'window1', 'window2', 'window3'] as const;
export const CHARGE_TRAVEL = 0.108;

function belt(a: Anim, feed: number): void {
  const p = a.reload;
  const parts = a.parts;
  // The inventory changes at reload completion. The incoming box already shows what it will contain.
  const count = p >= 0.33 ? Math.min(a.magSize, a.mag + a.reserve) : a.mag;
  const level = Math.max(0.001, count / Math.max(a.magSize, 1));
  parts.countStd!.scale.y = parts.countExt!.scale.y = level;
  parts.belt!.visible = parts.box!.visible && count > 0;
  const loose = hold(p, 0.128, 0.166, 0.514, 0.576);
  const tucked = loose * 8;
  const offset = tucked + feed;
  // The window shows the next four links after the exposed run, including any tucked back during a swap.
  const inBox = count - BELT_PATH.length + Math.floor(tucked);
  parts.windowBelt!.visible = inBox > 0;
  parts.windowBelt!.position.y += 0.002 * bump(feed, 0, 1);
  for (let i = 0; i < WINDOW_LINKS.length; i++) parts[WINDOW_LINKS[i]!]!.visible = i < inBox;
  // Unfold the upper run as an arc around the shoulder. Its length stays fixed even high above the tray.
  const lift = hold(p, 0.521, 0.55, 0.554, 0.6) + hold(p, 0.121, 0.138, 0.143, 0.163) * 0.4;
  const angle = 1.24 * lift;
  const sin = Math.sin(angle), cos = Math.cos(angle);
  const jolt = bump(a.sinceFire, 0, 0.095);
  const carry = (1 - a.aim) * Math.min(1, a.speed * 0.16) * Math.sin(a.time * 10);
  const bow = 0.005 * jolt + 0.003 * carry + 0.006 * bump(a.draw, 0.38, 1)
    + 0.004 * bump(p, 0.6, 0.665) + 0.005 * bump(p, 0.69, 0.76);
  // Index the pool by remaining rounds. A marked link crosses the bend over successive shots,
  // even if rendering skips the entire in-between phase of the animation.
  const [px, py] = BELT_PATH[6];
  const n = LINK_NAMES.length;
  const head = (n - count % n) % n;
  for (let i = 0; i < n; i++) {
    const link = parts[LINK_NAMES[(head + i) % n]!]!;
    const d = i + offset;
    link.visible = i < count && d <= BELT_PATH.length - 1;
    if (!link.visible && i !== 0) continue;
    const t = Math.floor(d);
    const from = BELT_PATH[t]!;
    const to = BELT_PATH[Math.min(t + 1, BELT_PATH.length - 1)]!;
    const swing = bump(d, 3, 10);
    const x = from[0] + (to[0] - from[0]) * (d - t);
    const y = from[1] + (to[1] - from[1]) * (d - t);
    if (d < 6) link.position.set(px + (x - px) * cos - (y - py) * sin, py + (x - px) * sin + (y - py) * cos, 0);
    else link.position.set(x, y, 0);
    link.position.x -= swing * bow;
    link.position.z += swing * jolt * 0.002;
    link.rotation.z = angle * (1 - inOut(seg(d, 5, 7))) + 1.7 * inOut(seg(d, 3, 6.5)) + 0.26 * inOut(seg(d, 7, 9));
    link.rotation.x = swing * (0.055 * jolt + 0.03 * carry) + lift * seg(6 - d, 0, 5) * 0.08;
    if (i === 0) parts.leader!.position.copy(link.position);
  }
}

function reload(a: Anim): void {
  const p = a.reload;
  const parts = a.parts;
  // A quick close leaves room for the cover to rebound.
  const up = outCubic(seg(p, 0.057, 0.132));
  const down = inQuad(seg(p, 0.636, 0.69));
  const stop = bump(p, 0.69, 0.737);
  parts.cover!.rotation.x = -1.17 * up * (1 - down) - 0.04 * bump(p, 0.098, 0.15) - 0.026 * stop;

  // The palm follows the end of the cover but the wrist stays in the forearm's frame.
  parts.latch!.rotation.x = -parts.cover!.rotation.x;
  parts.catch!.position.z -= 0.005 * hold(p, 0.049, 0.061, 0.075, 0.09) + 0.003 * stop;

  const box = parts.box!;
  const out = inOut(seg(p, 0.161, 0.295));
  const incoming = inOut(seg(p, 0.343, 0.49));
  const away = out - incoming;
  const sweep = bump(p, 0.161, 0.29) + bump(p, 0.343, 0.49);
  const seat = bump(p, 0.486, 0.533);
  box.visible = p < 0.295 || p > 0.35;
  box.position.x -= 0.127 * away + 0.041 * sweep;
  box.position.y -= 0.347 * away + 0.013 * bump(p, 0.446, 0.49);
  box.position.z += 0.061 * away;
  box.rotation.x -= 0.22 * away;
  box.rotation.z += 0.13 * sweep;

  // Load the spring, hold against the rear stop, then accelerate into the front stop.
  const rearStop = 0.842, home = 0.897;
  const draw = seg(p, 0.782, rearStop);
  const pull = draw * draw * (2 - draw) * (1 - inQuad(seg(p, 0.879, home)));
  const slam = bump(p, home, 0.925);
  parts.charge!.position.z += CHARGE_TRAVEL * pull;
  parts.slide!.position.z += 0.036 * pull;

  // Lift the left side into view by raising and drawing in the whole gun, with no twist.
  const present = hold(p, 0, 0.114, 0.91, 1);
  const weight = hold(p, 0.17, 0.31, 0.4, 0.49);
  const catchBox = bump(p, 0.4, 0.49);
  a.gunP.x -= 0.033 * present + 0.014 * weight;
  a.gunP.y += 0.033 * present + 0.013 * weight - 0.017 * catchBox + 0.01 * seat - 0.013 * stop;
  a.gunP.z -= 0.031 * present - 0.006 * seat + 0.005 * slam;
  a.gunR.x += 0.015 * present + 0.03 * bump(p, 0.06, 0.17) + 0.046 * weight
    - 0.032 * catchBox + 0.022 * seat - 0.047 * stop - 0.012 * slam;

  const h = a.left;
  const partial = a.mag > 0;
  const holdBox = a.mods?.has('flailBox') ? 'boxHoldExt' : 'boxHold';
  h.fingerRate = 46;
  h.to('coverHold', inOut(seg(p, 0, 0.056)));
  // On a partial reload gather the tail first. Keep the hand on its own box all the way below frame.
  if (partial) h.to('beltHold', inOut(seg(p, 0.084, 0.125)));
  h.to(holdBox, inOut(seg(p, partial ? 0.143 : 0.091, 0.17)));
  h.to('beltHold', inOut(seg(p, 0.487, 0.521)));
  h.to('coverHold', inOut(seg(p, 0.598, 0.642)));
  h.to('gripL', inOut(seg(p, 0.69, 0.749)));
  h.nudge.x -= 0.073 * bump(p, 0, 0.056) + (partial ? 0.034 * bump(p, 0.084, 0.125) : 0.063 * bump(p, 0.091, 0.17))
    + 0.027 * bump(p, 0.487, 0.521) + 0.037 * bump(p, 0.598, 0.642)
    + 0.094 * bump(p, 0.69, 0.749);
  h.nudge.y += 0.033 * bump(p, 0, 0.056) + 0.019 * bump(p, 0.598, 0.642) - 0.033 * bump(p, 0.69, 0.749);
  h.shape(HANDS.relaxed, hold(p, 0, 0.034, 0.705, 0.749));
  h.shape(HANDS.cup, hold(p, 0.027, 0.057, 0.086, 0.12) + hold(p, 0.125, 0.162, 0.484, 0.513));
  if (partial) h.shape(HANDS.pinch, hold(p, 0.092, 0.125, 0.144, 0.165));
  h.shape(HANDS.pinch, hold(p, 0.49, 0.52, 0.592, 0.624));
  h.shape(HANDS.cup, hold(p, 0.603, 0.642, 0.694, 0.732));

  // Once the handle bottoms out the glove stays at the rear, opens and peels away to the right.
  const r = a.right;
  r.fingerRate = 60;
  const reach = bump(p, 0.725, 0.78);
  const release = hold(p, 0.862, 0.894, 0.899, 0.964);
  r.to(p < rearStop ? 'chargeHold' : 'chargeRelease', hold(p, 0.725, 0.78, 0.883, 0.971));
  r.nudge.x += 0.047 * reach + 0.059 * release;
  r.nudge.y += 0.038 * reach + 0.018 * release;
  r.nudge.z += 0.025 * release;
  r.shape(HANDS.relaxed, hold(p, 0.718, 0.747, 0.921, 0.971));
  r.shape(HANDS.crank, hold(p, 0.755, 0.782, 0.859, 0.877));
  r.shape(HANDS.open, 0.65 * hold(p, 0.86, 0.878, 0.893, 0.927));
}

export function animateFlail(a: Anim): void {
  const cycle = a.mods?.has('flailBolt') ? 0.05 : a.mods?.has('flailHeavy') ? 60 / 880 : 0.075;
  const phase = seg(a.sinceFire, 0, cycle);
  pullTrigger(a, 0.08, 0.3);
  const pulse = bump(phase, 0, 0.93);
  const settle = bump(a.sinceFire, 0.018, 0.134);
  a.parts.slide!.position.z += pulse * 0.033;
  a.parts.box!.rotation.x += 0.032 * settle;
  a.parts.box!.rotation.z -= 0.021 * settle;
  // Lag the shared bring-up, then let the front settle into the grip.
  if (a.draw < 1) {
    const drag = 1 - inOut(seg(a.draw, 0.07, 0.72));
    a.gunP.y -= drag * 0.055;
    a.gunP.z += drag * 0.037;
    a.gunR.x += 0.026 * bump(a.draw, 0.64, 1) - drag * 0.22;
    a.parts.box!.rotation.x -= 0.065 * bump(a.draw, 0.2, 0.96);
  }
  if (a.reload >= 0) reload(a);
  belt(a, 1 - inOut(seg(phase, 0.05, 0.86)));
}
