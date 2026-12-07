/**
 * How smoothly a kick moves on screen, frame by frame (owner, 2026-12-06: the flying knee "looks like stop motion"). Plays a
 * move's `anim` at a frame rate, as `legs.ts` does every rendered frame, solves the knees with `kneeOf`, and measures how far
 * each shown knee and ankle moves on the 1440x900 picture from one frame to the next, in % of the picture's height (9 px).
 * A point counts on a frame pair when it is in the picture (or just past its edge) on either frame. No mesh, no rig.
 */
import * as THREE from 'three';
import type { KickMove } from '../../../core/gameplay';
import { timesOf } from '../../melee/kickData';
import { KICK_DEFS } from './index';
import { PIC_X, PIC_Y } from './metrics';
import { kneeOf } from './solve';
import type { KickFrame, KickOut, LegPose } from './types';

/**
 * One frame pair: when (the later frame, s), the biggest move of a counted point (% of the picture's height), and whether
 * any point counted (nothing on the picture is not a still frame: there is nothing to see stop).
 */
export interface FrameStep {
  readonly t: number;
  readonly step: number;
  readonly seen: boolean;
}

/** A frame with less than this move (% of the height, 0.45 px) is still. */
export const STILL = 0.05;

const newPose = (): LegPose => ({
  hip: new THREE.Vector3(), ankle: new THREE.Vector3(), pole: new THREE.Vector3(0, 1, 0), toe: new THREE.Vector3(0, 0, -1), visible: false,
});

/** Picture position in % (x of the width, y of the height), or null when behind the eye or far off the picture. */
function spot(p: THREE.Vector3, out: { x: number; y: number }): boolean {
  const d = -p.z;
  if (d < 0.05) return false;
  out.x = 50 + (50 * p.x) / (PIC_X * d);
  out.y = 50 - (50 * p.y) / (PIC_Y * d);
  // Just past the edge counts (a leg leaving the picture is seen leaving); far beyond does not.
  return out.x > -15 && out.x < 115 && out.y > -15 && out.y < 115;
}

const inside = (s: { x: number; y: number }): boolean => s.x >= 0 && s.x <= 100 && s.y >= 0 && s.y <= 100;

/**
 * The move's frame-to-frame steps at `fps`, with the hit landing at `hitAt` seconds (null: a miss). Each step is the biggest
 * of the shown knees' and ankles' moves on the picture, in % of its height (x is scaled to height pixels: 1440/900).
 */
export function frameSteps(move: KickMove, fps: number, hitAt: number | null): FrameStep[] {
  const def = KICK_DEFS[move];
  const T = timesOf(move);
  const n = Math.floor(T.duration * fps);
  const out: KickOut = { L: newPose(), R: newPose(), dip: 0 };
  const f: KickFrame = { t: 0, u: 0, duration: T.duration, hitT: -1, time: 0, variant: 0, aim: 0 };
  const prev = [[{ x: 0, y: 0, ok: false }, { x: 0, y: 0, ok: false }], [{ x: 0, y: 0, ok: false }, { x: 0, y: 0, ok: false }]];
  const k = new THREE.Vector3();
  const s = { x: 0, y: 0 };
  const steps: FrameStep[] = [];
  for (let i = 0; i <= n; i++) {
    const t = Math.min(T.duration, i / fps);
    f.t = t;
    f.u = t / T.duration;
    f.time = t;
    f.hitT = hitAt !== null && t >= hitAt ? t - hitAt : -1;
    def.anim(f, out);
    let step = 0;
    let seen = false;
    for (let l = 0; l < 2; l++) {
      const leg = l === 0 ? out.L : out.R;
      for (let j = 0; j < 2; j++) {
        const pr = prev[l]![j]!;
        const p = j === 0 ? kneeOf(leg.hip, leg.ankle, leg.pole, k) : leg.ankle;
        const ok = leg.visible && spot(p, s);
        if (i > 0 && ok && pr.ok && (inside(s) || inside(pr))) {
          step = Math.max(step, Math.hypot((s.x - pr.x) * 1.6, s.y - pr.y));
          seen = true;
        }
        pr.x = s.x;
        pr.y = s.y;
        pr.ok = ok;
      }
    }
    if (i > 0) steps.push({ t, step, seen });
  }
  return steps;
}

/**
 * The biggest step outside `skip` (a window of time, s, left out: the strike's own frames), and the biggest
 * still-beside-a-jump anywhere (a shown, still frame next to one that moves more than `jump`).
 */
export function smoothness(
  steps: readonly FrameStep[], jump = 5, skip: readonly [number, number] = [Infinity, -Infinity],
): { maxStep: number; maxAt: number; stillNextToJump: number } {
  let maxStep = 0;
  let maxAt = 0;
  let stillNextToJump = 0;
  for (let i = 0; i < steps.length; i++) {
    const a = steps[i]!;
    if (a.step > maxStep && !(a.t > skip[0] && a.t < skip[1])) {
      maxStep = a.step;
      maxAt = a.t;
    }
    if (!a.seen || a.step >= STILL) continue;
    for (const b of [steps[i - 1], steps[i + 1]]) if (b && b.step > jump) stillNextToJump = Math.max(stillNextToJump, b.step);
  }
  return { maxStep, maxAt, stillNextToJump };
}
