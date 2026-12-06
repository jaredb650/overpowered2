/**
 * The katana's moves in first person: rest, the three cuts, the stab, the flurry, the tornado (`spin`), the flying slash
 * (`wave`), the cleave, and the draw. Split from sword.ts with no change in behaviour; the guard and the block reaction are
 * in swordGuard.ts.
 *
 * Each move runs along the direction melee/Melee.ts cuts in, so what the blade does, the crescent it draws and the plane it
 * slices on all agree. The rig's hooks for a move (def.ts `Anim`): `impact` (share of the move before the blow lands),
 * `contact`/`contactKind` (the blade met something; the rig drags `swingP` by `swordDef.drag`), `sink` (blade hidden).
 */
import { clamp, damp } from '../../../core/math';
import { inCubic, inOut, outCubic, outQuad, seg } from '../curves';
import type { Anim } from '../def';
import { blockOverlay, COCK, guardClip } from './swordGuard';

/** Pose of the sword in view space: position, then Euler X, Y, Z. */
export type Pose = readonly [number, number, number, number, number, number];

export const REST: Pose = [0.2, -0.205, -0.43, 0.88, 0.14, -0.72];

/**
 * Each arc: where it starts, the pose at its midpoint, where it ends. The blade has to stay on screen for the whole
 * cut, so the hilt stays near the bottom edge and it is the blade that crosses the view.
 */
const ARCS: Record<'light1' | 'light2' | 'light3', readonly [Pose, Pose, Pose]> = {
  // Down and a little left, from over the right shoulder. Sweep (-0.3, -1).
  light1: [[0.25, 0.04, -0.45, 1.35, -0.25, -0.1], [0.1, -0.1, -0.56, 0.42, 0.2, -0.3], [-0.06, -0.27, -0.48, -0.45, 1.0, -0.5]],
  // Rising to the right, edge leading, picked up where the first cut ended. Sweep (0.8, 0.6).
  light2: [[-0.08, -0.27, -0.48, -0.4, 0.9, 2.2], [0.1, -0.16, -0.56, 0.55, 0.05, 2.2], [0.3, -0.03, -0.46, 0.95, -0.85, 2.2]],
  // Flat, right to left, the widest of the three. The blade leans up so it crosses the screen as a long line. Sweep (-1, 0.06).
  light3: [[0.34, -0.12, -0.42, 0.36, -1.2, -1.57], [0.04, -0.18, -0.58, 0.5, 0, -1.57], [-0.26, -0.18, -0.46, 0.36, 1.2, -1.57]],
};

/** The tornado: one flat sweep that leaves the screen on the left, then the blade comes round again from the right. */
const SPIN: readonly [Pose, Pose, Pose] = [[0.38, -0.12, -0.36, 0.3, -1.45, -1.57], [0.02, -0.18, -0.62, 0.42, 0.1, -1.57], [-0.42, -0.22, -0.38, 0.3, 1.9, -1.57]];
/** The cleave: over the head, then straight down into the floor. */
const CLEAVE_TOP: Pose = [0.12, 0.2, -0.32, 2.0, -0.1, -0.1];
const CLEAVE_END: Pose = [0.1, -0.11, -0.42, -0.6, 0.15, -0.35];
/** The stab: drawn back at the hip, then out from low right, the point crossing the crosshair, so the blade's length shows. */
const STAB: readonly [Pose, Pose, Pose] = [[0.22, -0.25, -0.28, 0.1, 0.22, -0.3], [0.17, -0.21, -0.5, 0.2, 0.3, -0.2], [0.15, -0.2, -0.6, 0.22, 0.34, -0.15]];
/** Cleave and stab land at these shares of their moves, as their rows in KATANA say. */
const CLEAVE_HIT = 0.36;
const WAVE_HIT = 0.12;

/** A cut's named positions: wound up, where the blow lands, where it ends. */
export interface CutPoses {
  readonly load: Pose;
  readonly contact: Pose;
  readonly end: Pose;
}

const cut = (c: readonly [Pose, Pose, Pose]): CutPoses => ({ load: c[0], contact: c[1], end: c[2] });

/**
 * The katana's named positions, for the guard clip and for the execution scenes to start from or return to. Scenes use
 * these; they do not copy the numbers.
 */
export const KATANA_POSES = {
  rest: REST,
  guard: COCK,
  light1: cut(ARCS.light1),
  light2: cut(ARCS.light2),
  light3: cut(ARCS.light3),
  stab: cut(STAB),
  spin: cut(SPIN),
  wave: cut(ARCS.light3),
  cleave: { load: CLEAVE_TOP, contact: CLEAVE_END, end: CLEAVE_END } as CutPoses,
} as const;

/** The sword's pose this frame, and the pose the current move started from. */
const cur = new Float64Array(6);
const from = new Float64Array(6);
const _hold = { move: null as Anim['swing'], p: 0 };

function set(out: Float64Array, a: Pose): void {
  for (let i = 0; i < 6; i++) out[i] = a[i]!;
}

function mix(out: Float64Array, a: ArrayLike<number>, b: ArrayLike<number>, t: number): void {
  for (let i = 0; i < 6; i++) out[i] = a[i]! + (b[i]! - a[i]!) * t;
}

/** The quadratic through all three poses, so the middle one is a pose the blade actually reaches. */
function arc(out: Float64Array, c: readonly [Pose, Pose, Pose], t: number): void {
  const u = 1 - t;
  for (let i = 0; i < 6; i++) {
    const mid = 2 * c[1][i]! - (c[0][i]! + c[2][i]!) / 2;
    out[i] = u * u * c[0][i]! + 2 * u * t * mid + t * t * c[2][i]!;
  }
}

/** Puts the sword at rest: when the model is built. */
export function resetClip(): void {
  set(cur, REST);
}

/** The whole katana clip for one frame: the move, the block reaction over it, the blade's heat, the draw. */
export function clip(a: Anim): void {
  const move = a.swing;
  // A new move starts from wherever the blade is, so a chain flows instead of popping back to guard.
  if (move !== _hold.move || a.swingP < _hold.p) {
    from.set(cur);
    _hold.move = move;
  }
  _hold.p = a.swingP;
  const p = a.swingP;
  // Past 1 the move is recovering, over the rig's recover time.
  const back = move && move !== 'windup' && p > 1 ? clamp((p - 1) / (a.recover / a.swingSeconds)) : 0;
  let heat = 0;

  if (move === 'light1' || move === 'light2' || move === 'light3') {
    // Fastest at the start: the hit lands on the frame of the click, so the blade cannot be seen winding up.
    arc(cur, ARCS[move], outQuad(Math.min(p, 1)));
    if (p < 0.14) mix(cur, from, cur, inOut(p / 0.14));
    if (back > 0) mix(cur, cur, REST, inOut(back));
  } else if (move === 'windup') {
    guardClip(a, cur, from, REST);
  } else if (move === 'stab') {
    arc(cur, STAB, outQuad(clamp(p * 2.4)));
    if (p < 0.1) mix(cur, from, cur, inOut(p / 0.1));
    if (back > 0) mix(cur, cur, REST, inOut(back));
  } else if (move === 'flurry') {
    // Six stabs, each a little off the last one's line. The last stays out.
    const n = 6;
    const j = Math.min(n - 1, Math.floor(p * n));
    const f = j === n - 1 ? Math.min(1, (p * n - j) / 0.4) : (p * n) % 1;
    const k = f < 0.4 ? outQuad(f / 0.4) : 1 - inOut((f - 0.4) / 0.6);
    mix(cur, STAB[0], STAB[2], k);
    cur[0] = cur[0]! + Math.sin(j * 12.9898) * 0.05;
    cur[1] = cur[1]! + Math.sin(j * 78.233) * 0.035;
    if (p < 0.06) mix(cur, from, cur, inOut(p / 0.06));
    if (back > 0) mix(cur, cur, REST, inOut(back));
  } else if (move === 'spin') {
    if (p < 0.5) arc(cur, SPIN, inOut(p / 0.5));
    else arc(cur, SPIN, Math.min(0.5, ((p - 0.5) / 0.35) * 0.5));
    if (p < 0.08) mix(cur, from, cur, outCubic(p / 0.08));
    heat = 0.5 * (1 - seg(p, 0.5, 1));
    if (back > 0) mix(cur, cur, REST, inOut(back));
  } else if (move === 'wave') {
    // A short gather while the blade fills with light, then the flat cut that throws it.
    if (p < WAVE_HIT) mix(cur, from, ARCS.light3[0], outCubic(p / WAVE_HIT));
    else arc(cur, ARCS.light3, outQuad(seg(p, WAVE_HIT, 1)));
    heat = p < WAVE_HIT ? p / WAVE_HIT : 1 - seg(p, WAVE_HIT, 0.7);
    if (back > 0) mix(cur, cur, REST, inOut(back));
  } else if (move === 'cleave') {
    // Up over the head, down to land exactly on the blow, then the blade stays driven into the floor.
    if (p < 0.22) mix(cur, from, CLEAVE_TOP, outCubic(p / 0.22));
    else mix(cur, CLEAVE_TOP, CLEAVE_END, inCubic(seg(p, 0.22, CLEAVE_HIT)));
    const shudder = p > CLEAVE_HIT ? (1 - seg(p, CLEAVE_HIT, 1)) * 0.012 : 0;
    cur[1] = cur[1]! + Math.sin(a.time * 90) * shudder;
    cur[3] = cur[3]! + Math.sin(a.time * 77) * shudder;
    heat = seg(p, 0.05, CLEAVE_HIT);
    if (back > 0) mix(cur, cur, REST, inOut(back));
  } else {
    set(cur, REST);
  }

  blockOverlay(a, cur);

  a.bladeHeat = Math.max(heat, damp(a.bladeHeat, 0, 2.6, a.dt));

  if (a.draw < 1) {
    // Out of the scabbard: the blade rolls over into guard.
    const k = 1 - outCubic(a.draw);
    cur[5] = cur[5]! - k * 1.6;
    cur[0] = cur[0]! + k * 0.09;
  }

  a.gunP.x += cur[0]! - REST[0];
  a.gunP.y += cur[1]! - REST[1];
  a.gunP.z += cur[2]! - REST[2];
  a.gunR.x += cur[3]! - REST[3];
  a.gunR.y += cur[4]! - REST[4];
  a.gunR.z += cur[5]! - REST[5];
}
