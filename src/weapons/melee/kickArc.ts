/**
 * Where a sweeping kick's boot is, over time (owner playtest 2026-12-05: the leg sweep threw a man while the boot was still in
 * the bottom-left corner). The leg sweep, the roundhouse and the tornado strike each man when the boot reaches him, not
 * everyone in range at `impactAt`.
 *
 * Each move's table is made once, the first time it is asked for, by running the move's own pose function (the one the
 * viewmodel draws, `KICK_DEFS[move].anim`) on the miss path at `RATE` steps a second, from the press to `liveEnd`. Per step:
 * the striking ankle's bearing (radians from the look, + to the right, view space `atan2(x, -z)`) and its flat reach from the
 * eye as a share of its furthest in the live part (0 to 1). The boot counts from `from`: the first step at or after
 * `chamberEnd` where it is out `FROM_SHARE` of its furthest (before that it is the folded chamber, under the body).
 *
 * `Kick.ts` asks, each frame, whether the boot's bearing crossed a man's between the last frame and this one with the
 * reach to touch him (`arcCross`). No allocation after a table is made.
 */
import * as THREE from 'three';
import type { KickMove } from '../../core/gameplay';
import { KICK_DEFS } from '../viewmodels/kicks';
import type { KickFrame, KickOut, LegPose } from '../viewmodels/kicks/types';
import { timesOf } from './kickData';

/** The moves whose boot sweeps an arc and so strike each man on his own moment. */
export const ARC_MOVES: readonly KickMove[] = ['legSweepL', 'legSweepR', 'lightSideL', 'lightSideR', 'roundhouseL', 'roundhouseR', 'tornadoL', 'tornadoR'];

/** Steps a second (one step is about 2 ms, an eighth of a frame at 60 fps). */
export const ARC_RATE = 480;
/** The boot counts once it is out this share of its furthest reach after the chamber. */
export const FROM_SHARE = 0.6;

export interface BootArc {
  readonly move: KickMove;
  /** Seconds from the press the boot starts to count (see the header), and the end of the table (`liveEnd`). */
  readonly from: number;
  readonly to: number;
  /** Per step `i` (time `i / ARC_RATE`): the boot's bearing (rad, + right) and its reach as a share of its furthest. */
  readonly bearing: Float32Array;
  readonly reach: Float32Array;
}

export const isArcMove = (move: KickMove): boolean => ARC_MOVES.includes(move);

const tables = new Map<KickMove, BootArc>();

const leg = (): LegPose => ({
  hip: new THREE.Vector3(), ankle: new THREE.Vector3(), pole: new THREE.Vector3(0, 1, 0), toe: new THREE.Vector3(0, 0, -1),
  visible: false,
});

function build(move: KickMove): BootArc {
  const def = KICK_DEFS[move];
  const T = timesOf(move);
  const n = Math.floor(T.liveEnd * ARC_RATE) + 1;
  const bearing = new Float32Array(n);
  const dist = new Float32Array(n);
  const out: KickOut = { L: leg(), R: leg(), dip: 0 };
  const f: KickFrame = { t: 0, u: 0, duration: T.duration, hitT: -1, time: 0, variant: 0, aim: 0 };
  const strike = def.law.leg;
  for (let i = 0; i < n; i++) {
    f.t = i / ARC_RATE;
    f.u = f.t / T.duration;
    f.time = f.t;
    def.anim(f, out);
    const a = out[strike].ankle;
    bearing[i] = Math.atan2(a.x, -a.z);
    dist[i] = Math.hypot(a.x, a.z);
  }
  const iCh = Math.min(n - 1, Math.ceil(T.chamberEnd * ARC_RATE - 1e-6));
  let far = 1e-6;
  for (let i = iCh; i < n; i++) far = Math.max(far, dist[i]!);
  let iFrom = n - 1;
  for (let i = iCh; i < n; i++) {
    if (dist[i]! >= FROM_SHARE * far) {
      iFrom = i;
      break;
    }
  }
  const reach = new Float32Array(n);
  for (let i = 0; i < n; i++) reach[i] = Math.min(1, dist[i]! / far);
  return { move, from: iFrom / ARC_RATE, to: T.liveEnd, bearing, reach };
}

/** The boot's table for an arc move (made once), or null for a move that is not one. */
export function bootArcOf(move: KickMove): BootArc | null {
  if (!isArcMove(move)) return null;
  let t = tables.get(move);
  if (!t) {
    t = build(move);
    tables.set(move, t);
  }
  return t;
}

/**
 * The first moment in (`t0`, `t1`] (seconds from the press, clamped to the table) when the boot's bearing crosses the man's
 * while its reach share is at least `need`; -1 when it does not. Steps from `from` on only. `bearing` is the man's bearing at
 * `t1`; `bearing0`, his bearing at `t0` (default: the same), is for a man the kicker flies past: his bearing runs from one to
 * the other across the frame, so a boot and a man that pass each other between two frames still meet (the tornado flies you
 * sideways as its boot sweeps the other way round). Consecutive frames passing the last frame's `t1` as the next `t0` cover
 * every step once, so a man is never skipped and never struck before the boot is at him (at most one step, 2 ms, after).
 */
export function arcCross(arc: BootArc, t0: number, t1: number, bearing: number, need: number, bearing0 = bearing): number {
  const last = arc.bearing.length - 1;
  const iFrom = Math.round(arc.from * ARC_RATE);
  const i0 = Math.max(iFrom, Math.min(last, Math.floor(Math.max(t0, arc.from) * ARC_RATE + 1e-6)));
  const i1 = Math.min(last, Math.floor(t1 * ARC_RATE + 1e-6));
  // The man's bearing at step j, on a straight line from `bearing0` at t0 to `bearing` at t1.
  // (Taken the short way round: a man behind you crossing straight back never sweeps through the front.)
  let b0 = bearing0;
  if (b0 - bearing > Math.PI) b0 -= 2 * Math.PI;
  else if (bearing - b0 > Math.PI) b0 += 2 * Math.PI;
  const span = t1 - t0;
  const slope = span > 1e-9 ? (bearing - b0) / span : 0;
  const at = (j: number): number => (span > 1e-9 ? b0 + slope * (j / ARC_RATE - t0) : bearing);
  for (let j = i0 + 1; j <= i1; j++) {
    const a = arc.bearing[j - 1]! - at(j - 1);
    const b = arc.bearing[j]! - at(j);
    if ((a > 0 && b > 0) || (a < 0 && b < 0)) continue;
    if (arc.reach[j]! < need) continue;
    return j / ARC_RATE;
  }
  return -1;
}

/** The first moment the boot crosses `bearing` with reach share `need` or more, from `from` to the table's end; -1 if never. */
export function arcTimeOf(move: KickMove, bearing: number, need = 0): number {
  const arc = bootArcOf(move);
  return arc ? arcCross(arc, arc.from, arc.to, bearing, need) : -1;
}
