/** Heel and sole strikes. Key the bend of the shin as well as the path of the boot. Interpolating just hip
 * and ankle made the knee flip over the line between them or suddenly lock straight at full reach. */
import * as THREE from 'three';
import { timesOf } from '../../melee/kickData';
import { SHIN, THIGH, clamp01, lerp3 } from './solve';
import type { KickAnim, LegPose } from './types';

type Point = readonly [number, number, number];

export const ease = (u: number): number => {
  const t = clamp01(u);
  return t * t * (3 - 2 * t);
};

const back = new THREE.Vector3();
const shin = new THREE.Vector3();
const line = new THREE.Vector3();
const lineEnd = new THREE.Vector3();

/** Write the joint plane from two unit directions. The ordinary leg solve then reproduces this knee
 * (including the rig's slight bend at maximum extension). No allocations or history between samples. */
export function bend(leg: LegPose, ankleToKnee: THREE.Vector3, kneeToHip: THREE.Vector3): void {
  leg.hip.copy(leg.ankle).addScaledVector(ankleToKnee, SHIN).addScaledVector(kneeToHip, THIGH);
  leg.pole.subVectors(ankleToKnee, kneeToHip);
  leg.visible = true;
}

interface Drive {
  /** Boot at the chamber and at full extension. */
  chamber: Point;
  thrust: Point;
  /** Ankle to knee, then knee to hip, at each end of the stroke. */
  folded: Point;
  extended: Point;
  hipIn: Point;
  hipOut: Point;
  toe: Point;
  /** Metres given up to the hit and driven back through it. Seconds until the follow-through peaks. */
  give: number;
  push: number;
  brace: number;
}

const FRONT = {
  folded: [0.31, 0.91, 0.22], extended: [0.13, -0.23, 0.96],
  hipIn: [-0.04, -0.76, 0.65], hipOut: [0.24, -0.64, 0.73],
  toe: [0, 0.82, 0.57],
} as const;

const SIDE = {
  // Fold the right knee across the body, with the boot still outside it.
  folded: [-0.84, 0.52, -0.05], extended: [0.30, -0.21, 0.93],
  hipIn: [0.66, -0.72, 0.22], hipOut: [0.49, -0.64, 0.59],
  toe: [-0.96, 0.22, 0.16],
} as const;

export const DRIVES = {
  /**
   * The straight kicks (owner, 2026-12-31: the Sparta and the dive kick "look stubby compared to the other kicks"). They
   * stopped at 1.04 to 1.08 m, so the thigh never left the bottom edge and only a shin and a boot showed. They go out as
   * far as the side kicks now, the knee two thirds down the picture and the thigh in it.
   */
  kick: {
    ...FRONT, chamber: [0.10, -0.46, -0.70], thrust: [0.02, -0.13, -1.38],
    folded: [0.36, 0.86, 0.32], extended: [0.15, -0.25, 0.955], hipOut: [0.34, -0.60, 0.72],
    toe: [0.10, 0.86, 0.49],
    give: 0.060, push: 0.105, brace: 0.078,
  },
  backKick: {
    ...FRONT, chamber: [0.10, -0.48, -0.66], thrust: [0.03, -0.24, -1.32],
    folded: [0.40, 0.89, 0.21], extended: [0.25, -0.22, 0.94], hipOut: [0.36, -0.58, 0.73],
    give: 0.063, push: 0.135, brace: 0.070,
  },
  dashKick: {
    ...FRONT, chamber: [0.09, -0.46, -0.70], thrust: [0, -0.10, -1.40],
    folded: [0.41, 0.88, 0.24], extended: [0.17, -0.25, 0.955], hipOut: [0.42, -0.58, 0.70],
    toe: [-0.12, 0.88, 0.46],
    give: 0.067, push: 0.105, brace: 0.072,
  },
  boostKick: {
    ...FRONT, chamber: [0.07, -0.50, -0.72], thrust: [0, -0.12, -1.46],
    toe: [-0.14, 0.88, 0.45], extended: [0.14, -0.25, 0.96], hipOut: [0.32, -0.60, 0.73],
    give: 0.087, push: 0.12, brace: 0.080,
  },
  ledgeKick: {
    ...FRONT, chamber: [0.14, -0.50, -0.62], thrust: [0.02, -0.07, -1.34],
    extended: [0.15, -0.26, 0.955], hipOut: [0.34, -0.60, 0.72],
    give: 0.058, push: 0.085, brace: 0.064,
  },
  spinningBackKick: {
    // Fold across the centre line with the knee inside the heel. Drive back to the crosshair.
    chamber: [-0.145, -0.135, -0.83], thrust: [0.015, -0.055, -1.57],
    folded: [-0.43, -0.018, 0.90], extended: [0.18, -0.34, 0.90],
    hipIn: [0.94, -0.32, 0.085], hipOut: [0.54, -0.48, 0.69],
    toe: [-0.95, -0.09, -0.10], give: 0.078, push: 0.13, brace: 0.083,
  },
  groundSideKick: {
    ...SIDE, chamber: [0.09, -0.385, -0.68], thrust: [0, -0.16, -1.24],
    extended: [0.26, -0.18, 0.95],
    give: 0.057, push: 0.069, brace: 0.065,
  },
  flyingSideKick: {
    ...SIDE, chamber: [0.045, -0.34, -0.70], thrust: [0.04, -0.09, -1.30],
    give: 0.085, push: 0.126, brace: 0.090,
  },
  vaultKick: {
    ...FRONT, chamber: [0.145, -0.29, -0.74], thrust: [0.17, -0.17, -1.42],
    folded: [0.78, 0.47, -0.36], hipIn: [-0.46, -0.80, 0.38],
    extended: [0.17, -0.14, 0.97], hipOut: [0.30, -0.56, 0.77], toe: [0.08, 0.97, 0.22],
    give: 0.077, push: 0.105, brace: 0.070,
  },
  diveKick: {
    ...FRONT, chamber: [0.15, -0.44, -0.72], thrust: [0.13, -0.12, -1.42],
    folded: [0.40, 0.90, 0.16], extended: [0.17, -0.25, 0.95], hipOut: [0.34, -0.58, 0.74],
    toe: [0.14, 0.92, 0.36],
    give: 0.080, push: 0.125, brace: 0.085,
  },
} as const satisfies Record<string, Drive>;

/**
 * The straight kicks' own marks for law 6 (and a longer reach's for law 3): the leg stays out in him about 0.08 s and is drawn
 * back over the next 0.13, as the side kicks' is, where the plan's snap was gone in 0.14 (owner, 2026-12-31: consistent kicks).
 */
export const HELD_OUT = { holdMax: 0.05, extendMax: 0.05, path: 0.55, peakSpeed: 14, recoilWithin: 0.23 } as const;

type Move = keyof typeof DRIVES;
const SPIN_TOE_IN: Point = [-0.88, 0.24, -0.43];
const COIL = { loadEnd: 0.140, coilBack: 0.025 } as const;
export const SIDE_TIMES = { ...timesOf('flyingSideKick'), ...COIL };
export const GROUND_SIDE_TIMES = { ...timesOf('groundSideKick'), ...COIL };

/** A knee rises under the other thigh, then swings back as the heel drives out. */
function trail(leg: LegPose, rise: number, drive: number): void {
  leg.ankle.set(-0.22 - 0.10 * drive, -0.98 + 0.36 * rise - 0.11 * drive, -0.29 + 0.12 * drive);
  shin.set(-0.07 - 0.25 * drive, 0.83, -0.52).normalize();
  back.set(0.12, -0.7, 0.70).normalize();
  leg.toe.set(0.10, -0.42, -0.90);
  bend(leg, shin, back);
  leg.visible = rise > 0;
}

/** Leg positions are authored for the right side. The left boot of a two-footed strike trails the
 * leading one on the way up, meets it at impact, then folds away first to open the view on landing. */
export function driveAnim(move: Move): KickAnim {
  const T = timesOf(move);
  const P: Drive = DRIVES[move];
  const flying = move === 'flyingSideKick';
  const spin = move === 'spinningBackKick';
  const side = flying || spin || move === 'groundSideKick';
  const vault = move === 'vaultKick';
  const pair = vault || move === 'diveKick';
  const liftBy = spin ? 0.205 : side ? COIL.loadEnd : vault ? 0.041 : T.chamberEnd - 0.009;
  const release = T.chamberEnd + (spin ? 0.004 : side ? 0 : 0.005);
  const seatEarly = move === 'dashKick' || pair;
  const seat = T.impactAt - (seatEarly ? 0.001 : 0);
  const dipBy = side ? 0.080 : vault ? 0.034 : Math.min(0.055, T.chamberEnd * 0.69);

  return (f, out) => {
    const t = f.t;
    const hit = f.hitT >= 0;
    // The hit callback can precede the leg update by one rendered frame. Never skip the contact pose.
    const contact = hit ? Math.max(T.impactAt, t - f.hitT) : T.impactAt;
    const elapsed = Math.max(0, t - contact);
    const live = vault ? f.duration - 0.08 : Math.min(T.liveEnd, f.duration - 0.075);
    const remaining = Math.max(0.001, f.duration - contact);
    const brace = Math.min(P.brace, remaining * 0.32);
    const retract = hit ? contact + brace : live;
    const foldBy = retract + Math.min((f.duration - retract) * (side ? 2 / 3 : 0.60),
      side ? (flying ? 0.15 : 0.133) : 0.215 - brace);
    const coil = side ? clamp01((t - liftBy) / (T.chamberEnd - liftBy)) : 1;
    // Let the deeper pullback settle into a visible chamber before the back kick fires.
    const wind = spin ? (1 - ease(coil)) ** 2 : 1 - (0.6 * ease(coil) + 0.4 * coil);
    // The shorter drives seat the sole just before the impact tick.
    const attack = clamp01((t - release) / (seat - release));
    // The boot accelerates through contact. The joint starts opening ahead of the heel.
    const stroke = attack ** (side ? 1.93 : vault ? 2.05 : 1.86);
    const compression = ease(elapsed / (brace * 0.42));
    const follow = ease((elapsed / brace - 0.42) / 0.58);
    const coast = hit ? contact - T.impactAt : elapsed;
    const carry = move === 'boostKick' ? 0 : 0.004 * (1 - (1 - clamp01(coast / 0.04)) ** 2);
    const load = carry + (hit ? P.push * follow - P.give * compression : 0);
    // A world-space height offset looks much larger through the fixed 58 degree leg camera.
    const aim = f.aim * (side ? 0.50 : 0.62);
    line.set(P.thrust[0] - P.chamber[0], P.thrust[1] + aim - P.chamber[1], P.thrust[2] - P.chamber[2]);
    const reach = line.length();
    line.divideScalar(reach);

    for (let i = 0; i < (pair ? 2 : 1); i++) {
      const leg = i ? out.L : out.R;
      const lag = i ? 0.006 : 0;
      const u = clamp01((t - lag) / (liftBy - lag));
      const rise = 1 - (1 - u) ** (side ? 1.45 : 1.82);
      const foldDuration = Math.max(0.001, foldBy - retract - lag);
      const foldTime = clamp01((t - retract) / foldDuration);
      const fold = ease(foldTime) * 0.55 + foldTime * 0.45;
      const overlap = Math.min(foldDuration, side ? 0.032 : vault ? 0.062 : 0.072);
      const fall = ease((t - foldBy + overlap + lag) / (f.duration - foldBy + overlap));
      const extension = stroke * (1 - fold);
      const travel = (stroke * reach + load) * (1 - fold);
      const drop = 1 - rise + fall;
      leg.ankle.fromArray(P.chamber).addScaledVector(line, travel);
      // A small outward arc clears the other leg. Start just below the frame so the knee doesn't
      // have to travel from behind the eye to the middle of the screen in one or two frames.
      leg.ankle.x += (side ? 0.15 : 0.035) * drop + 0.018 * Math.sin(Math.PI * drop);
      leg.ankle.y -= (vault ? 0.41 : 0.255) * drop + 0.6 * COIL.coilBack * wind;
      if (side) leg.ankle.y -= 0.035 * fall;
      leg.ankle.z += 0.025 * drop - 0.8 * COIL.coilBack * wind;
      const unfold = vault ? ease((t - T.chamberEnd + 0.003) / (seat - T.chamberEnd))
        : 1 - (1 - stroke) ** 2.12;
      // Retrace the inward chamber. Normalizing the shin speeds up the middle of its
      // arc, so slow the blend there to keep the knee moving evenly across the screen.
      const open = side
        ? (1 - (1 - stroke) ** 1.42) * (1 - foldTime - 0.05 * Math.sin(2 * Math.PI * foldTime))
        : unfold * (1 - fold ** 1.35);
      lerp3(P.folded, P.extended, open, shin);
      shin.y -= aim * 0.64 * open;
      shin.normalize();
      lerp3(P.hipIn, P.hipOut, open, back).normalize();
      const flex = side ? drop : 1 - ease(attack * 1.4) * (1 - fold);
      if (spin) {
        // Bring the folded knee in from screen right. Finish the pivot before the heel drives straight ahead.
        const pivot = 1 - ease(t / liftBy);
        leg.ankle.x += 0.91 * pivot + 0.035 * wind;
        // Sweep the heel wide, then pull it back toward the chest as the turn slows.
        leg.ankle.z -= 0.13 * (1 - pivot) * wind;
        // The folded boot points into the view. Drop it clear before the hands come back.
        leg.ankle.y += 0.065 * Math.sin(Math.PI * pivot) - 0.055 * wind - 0.255 * fall;
        // Unwind the boot with the shin as the knee opens, then refold it on the same plane.
        lerp3(SPIN_TOE_IN, P.toe, open, leg.toe);
      } else {
        leg.toe.fromArray(P.toe);
        leg.toe.z -= (side ? 0.88 : 1.14) * flex;
        leg.toe.x *= 1 - 0.65 * drop;
      }
      if (i) {
        leg.ankle.x = -leg.ankle.x + (vault ? 0.065 : 0);
        leg.ankle.y += (vault ? 0.02 : -0.03) * extension;
        leg.ankle.z += 0.035 * extension;
        shin.x *= -1;
        back.x *= -1;
        leg.toe.x *= -1;
      }
      // With little room to recover (a whiff or a very late hit), the extended legs swing
      // down for landing instead of racing through a second high chamber in two frames.
      if (!side && (remaining < 0.18 || !hit)) {
        const land = ease((t - retract) / (f.duration - retract));
        const weight = hit ? 1 - ease((remaining - 0.105) / 0.075) : 1;
        const sign = i ? -1 : 1;
        if (t >= retract) {
          leg.ankle.lerp(lineEnd.set(
            sign * (P.thrust[0] + 0.12 * land) + (i && vault ? 0.065 : 0),
            P.thrust[1] + aim + (i ? (vault ? 0.02 : -0.03) : 0) - (0.93 + aim) * land,
            P.thrust[2] + (i ? 0.035 : 0) + 0.31 * land,
          ).addScaledVector(line, load * (1 - land)), weight);
          shin.lerp(lineEnd.set(sign * P.extended[0], P.extended[1] - aim * 0.64 + 0.48 * land, P.extended[2]).normalize(), weight).normalize();
          back.lerp(lineEnd.set(sign * P.hipOut[0], P.hipOut[1] - 0.35 * land, P.hipOut[2]).normalize(), weight).normalize();
          leg.toe.z = P.toe[2] - 1.14 * (flex + (land - flex) * weight);
        }
      }
      bend(leg, shin, back);
    }
    if (flying || move === 'boostKick') {
      const tuck = ease(t / liftBy) * (1 - ease((t - retract) / (f.duration - retract)));
      trail(out.L, tuck, ease((t - release) / 0.10) * tuck);
    } else if (!pair) out.L.visible = false;
    const returnAt = foldBy - (side ? 0.012 : 0.018);
    out.dip = ease(t / dipBy) * (1 - ease((t - returnAt) / (f.duration - returnAt)));
  };
}
