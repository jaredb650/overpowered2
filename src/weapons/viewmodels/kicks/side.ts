/**
 * The two side kicks, on the ground and in the air: the knee folds across the body, loads, and the blade of the foot is driven
 * straight out and stays in him. These are the poses from before 2026-12-31, put back pose for pose because the owner found the
 * keyed ones that replaced them for a day "just flicking out".
 */
import * as THREE from 'three';
import { FLYING_SIDE_KICK, GROUND_SIDE_KICK, timesOf } from '../../melee/kickData';
import { bend, ease, trail } from './drive';
import { clamp01, lerp3 } from './solve';
import type { KickAnim } from './types';

const SIDE = {
  // Fold the right knee across the body, with the boot still outside it.
  folded: [-0.84, 0.52, -0.05], extended: [0.30, -0.21, 0.93],
  hipIn: [0.66, -0.72, 0.22], hipOut: [0.49, -0.64, 0.59],
  toe: [-0.96, 0.22, 0.16],
} as const;

export const SIDES = {
  groundSideKick: {
    ...SIDE, chamber: [0.09, -0.385, -0.68], thrust: [0, -0.16, -1.24],
    extended: [0.26, -0.18, 0.95],
    give: 0.057, push: 0.069, brace: 0.065, foldFor: 0.133,
  },
  flyingSideKick: {
    ...SIDE, chamber: [0.045, -0.34, -0.70], thrust: [0.04, -0.09, -1.30],
    give: 0.085, push: 0.126, brace: 0.090, foldFor: 0.15,
  },
} as const;

/** The coil: the knee is up by `loadEnd`, then draws back this far before it fires. */
const COIL = { loadEnd: 0.140, coilBack: 0.025 } as const;
export const SIDE_TIMES = { ...timesOf('flyingSideKick'), ...COIL };
export const GROUND_SIDE_TIMES = { ...timesOf('groundSideKick'), ...COIL };
/** Their own marks for laws 2, 3 and 6: a longer coil, and the leg stays out in him. */
export const SIDE_SLOW = { holdMax: 0.12, extendMax: 0.06, path: 0.55, peakSpeed: 14, recoilWithin: 0.23 } as const;

const back = new THREE.Vector3();
const shin = new THREE.Vector3();
const line = new THREE.Vector3();

export function sideAnim(move: keyof typeof SIDES): KickAnim {
  const T = move === 'flyingSideKick' ? FLYING_SIDE_KICK : GROUND_SIDE_KICK;
  const P = SIDES[move];
  return (f, out) => {
    const t = f.t;
    const hit = f.hitT >= 0;
    // The hit callback can precede the leg update by one rendered frame. Never skip the contact pose.
    const contact = hit ? Math.max(T.impactAt, t - f.hitT) : T.impactAt;
    const elapsed = Math.max(0, t - contact);
    const live = Math.min(T.liveEnd, f.duration - 0.075);
    const brace = Math.min(P.brace, Math.max(0.001, f.duration - contact) * 0.32);
    const retract = hit ? contact + brace : live;
    const foldBy = retract + Math.min((f.duration - retract) * (2 / 3), P.foldFor);
    const coil = clamp01((t - COIL.loadEnd) / (T.chamberEnd - COIL.loadEnd));
    const wind = 1 - (0.6 * ease(coil) + 0.4 * coil);
    const attack = clamp01((t - T.chamberEnd) / (T.impactAt - T.chamberEnd));
    // The boot accelerates through contact. The joint starts opening ahead of the heel.
    const stroke = attack ** 1.93;
    const compression = ease(elapsed / (brace * 0.42));
    const follow = ease((elapsed / brace - 0.42) / 0.58);
    const coast = hit ? contact - T.impactAt : elapsed;
    const carry = 0.004 * (1 - (1 - clamp01(coast / 0.04)) ** 2);
    const load = carry + (hit ? P.push * follow - P.give * compression : 0);
    // A world-space height offset looks much larger through the fixed 58 degree leg camera.
    const aim = f.aim * 0.50;
    line.set(P.thrust[0] - P.chamber[0], P.thrust[1] + aim - P.chamber[1], P.thrust[2] - P.chamber[2]);
    const reach = line.length();
    line.divideScalar(reach);

    const leg = out.R;
    const rise = 1 - (1 - clamp01(t / COIL.loadEnd)) ** 1.45;
    const foldDuration = Math.max(0.001, foldBy - retract);
    const foldTime = clamp01((t - retract) / foldDuration);
    const fold = ease(foldTime) * 0.55 + foldTime * 0.45;
    const overlap = Math.min(foldDuration, 0.032);
    const fall = ease((t - foldBy + overlap) / (f.duration - foldBy + overlap));
    const drop = 1 - rise + fall;
    leg.ankle.fromArray(P.chamber).addScaledVector(line, (stroke * reach + load) * (1 - fold));
    // A small outward arc clears the other leg. Start just below the frame so the knee doesn't
    // have to travel from behind the eye to the middle of the screen in one or two frames.
    leg.ankle.x += 0.15 * drop + 0.018 * Math.sin(Math.PI * drop);
    leg.ankle.y -= 0.255 * drop + 0.6 * COIL.coilBack * wind + 0.035 * fall;
    leg.ankle.z += 0.025 * drop - 0.8 * COIL.coilBack * wind;
    // Retrace the inward chamber. Normalizing the shin speeds up the middle of its
    // arc, so slow the blend there to keep the knee moving evenly across the screen.
    const open = (1 - (1 - stroke) ** 1.42) * (1 - foldTime - 0.05 * Math.sin(2 * Math.PI * foldTime));
    lerp3(P.folded, P.extended, open, shin);
    shin.y -= aim * 0.64 * open;
    shin.normalize();
    lerp3(P.hipIn, P.hipOut, open, back).normalize();
    leg.toe.fromArray(P.toe);
    leg.toe.z -= 0.88 * drop;
    leg.toe.x *= 1 - 0.65 * drop;
    bend(leg, shin, back);

    if (move === 'flyingSideKick') {
      const tuck = ease(t / COIL.loadEnd) * (1 - ease((t - retract) / (f.duration - retract)));
      trail(out.L, tuck, ease((t - T.chamberEnd) / 0.10) * tuck);
    } else out.L.visible = false;
    const returnAt = foldBy - 0.012;
    out.dip = ease(t / 0.080) * (1 - ease((t - returnAt) / (f.duration - returnAt)));
  };
}
