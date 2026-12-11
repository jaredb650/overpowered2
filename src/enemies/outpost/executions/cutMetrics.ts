/**
 * The katana's numbers (katana plan section 9.2), worked out from its history in a scene: one row a drawn frame while the
 * katana prop is shown, written by the core (`Executions.measure`), read here once, when the metrics are asked for. Pure,
 * so the rules are tests.
 *
 * A row is HIST_STRIDE numbers: the time, the point (`tip`), the cutting part (`mono`, 20 cm back from the point), the way
 * the edge faces, a flat face's normal, and the way the blade points (guard to point), all world space; then the point
 * again in the player's own frame (`body`: the eye's, where the arms live), so a turn of the whole body is not blade motion.
 *
 * Which frame each number reads: the blade's own moves (the wind-up's distance and stillness, the arc's seconds, the stop)
 * are timed in the player's frame, because the spin cut turns the player 6.58 rad round a blade held still in the hands,
 * which in the world reads as a fast blade. What the blade does to him (the lead, the metres the point swept, the plane)
 * stays in the world.
 *
 *   edgeLead  worst degrees, over every cut window, between what should lead and the way the cutting part moves: the edge
 *             for a cut, a flat face (either side) for a `flat` cut, the point (the blade's line, guard to point) for a
 *             `thrust`; frames where it moves under MOVING m/s are left out (no direction to lead). `leads[]`: per cut
 *   windup    per cut: metres the point moved away from where this cut ends, added up from the end of the cut before (or
 *             the first row) to the cut's start; and seconds it stood still (under STILL m/s) just before the cut (both in
 *             the player's frame)
 *   cutTip    per cut: seconds of the arc (the run of frames over FAST m/s in the player's frame round its fastest frame,
 *             inside the window give or take 0.03 s; to the frame, so an arc that straddles a frame at each end reads up
 *             to one frame long) and metres the point travelled in the world in the frames that overlap the window
 *   stop      per cut: seconds from the window's end to the point under STOPPED m/s, and seconds it then stayed under it
 *             (in the player's frame)
 *   planeErr  at a slice: degrees between the slice plane and the plane the blade swept in its cut (the last cut that
 *             starts by the slice), and cm from the slice plane to the cutting part where it passed nearest his point
 */
import type { CutWindow } from './scene';

/** Numbers a row holds: t, tip xyz, mono xyz, edge xyz, flat xyz, dir xyz (world), then tip xyz in the player's frame. */
export const HIST_STRIDE = 19;
const T = 0, TIP = 1, MONO = 4, EDGE = 7, FLAT = 10, DIR = 13, BODY = 16;

/** Speeds, m/s: under STILL is standing still at the top of a wind-up; under STOPPED is stopped after a cut. */
export const STILL = 0.3;
export const STOPPED = 0.2;
/** Over FAST is the arc of a cut; under MOVING the cutting part has no direction worth measuring the edge against. */
export const FAST = 1.0;
export const MOVING = 0.5;

export interface CutNumbers {
  edgeLead: number;
  /** Per cut: its own worst lead angle (NaN where nothing moved). */
  leads: number[];
  windup: { dist: number; still: number }[];
  cutTip: { secs: number; metres: number }[];
  stop: { secs: number; still: number }[];
  planeErr: { deg: number; cm: number } | null;
}

const at = (h: Float64Array, i: number, k: number): number => h[i * HIST_STRIDE + k]!;
const time = (h: Float64Array, i: number): number => at(h, i, T);
function dist(h: Float64Array, i: number, j: number, k: number): number {
  return Math.hypot(at(h, i, k) - at(h, j, k), at(h, i, k + 1) - at(h, j, k + 1), at(h, i, k + 2) - at(h, j, k + 2));
}
/** Speed of part `k` (TIP, MONO or BODY) between row i-1 and row i; 0 for the first row. */
function speed(h: Float64Array, i: number, k = TIP): number {
  if (i <= 0) return 0;
  const dt = time(h, i) - time(h, i - 1);
  return dt > 1e-6 ? dist(h, i, i - 1, k) / dt : 0;
}
/** The last row at or before `t` (0 if none). */
function rowAt(h: Float64Array, n: number, t: number): number {
  let r = 0;
  for (let i = 0; i < n; i++) if (time(h, i) <= t + 1e-6) r = i;
  return r;
}
const deg = (rad: number): number => (rad * 180) / Math.PI;

/** Every number of section 9.2 the history can give (the grip, the roll and the flick are measured live by the core). */
export function cutMetrics(
  h: Float64Array, n: number, cuts: readonly CutWindow[],
  slice?: { at: number; point: readonly [number, number, number]; normal: readonly [number, number, number] } | null,
): CutNumbers {
  const out: CutNumbers = { edgeLead: NaN, leads: [], windup: [], cutTip: [], stop: [], planeErr: null };
  if (n < 2) {
    for (let c = 0; c < cuts.length; c++) {
      out.leads.push(NaN);
      out.windup.push({ dist: NaN, still: NaN });
      out.cutTip.push({ secs: NaN, metres: NaN });
      out.stop.push({ secs: NaN, still: NaN });
    }
    return out;
  }
  let worstLead = NaN;
  for (let c = 0; c < cuts.length; c++) {
    const cut = cuts[c]!;
    // The edge leads (the flat for `flat`, the point for `thrust`): each frame inside the window that moves.
    let lead = NaN;
    for (let i = 1; i < n; i++) {
      // Every frame whose motion overlaps the window (the last one may straddle its end).
      if (time(h, i) <= cut.from + 1e-6 || time(h, i - 1) >= cut.to - 1e-6) continue;
      const t = time(h, i);
      const v = speed(h, i, MONO);
      if (v < MOVING) continue;
      const dt = t - time(h, i - 1);
      const vx = (at(h, i, MONO) - at(h, i - 1, MONO)) / dt / v;
      const vy = (at(h, i, MONO + 1) - at(h, i - 1, MONO + 1)) / dt / v;
      const vz = (at(h, i, MONO + 2) - at(h, i - 1, MONO + 2)) / dt / v;
      // What should lead, averaged over the two rows the motion spans.
      const k = cut.thrust ? DIR : cut.flat ? FLAT : EDGE;
      let fx = at(h, i, k) + at(h, i - 1, k), fy = at(h, i, k + 1) + at(h, i - 1, k + 1), fz = at(h, i, k + 2) + at(h, i - 1, k + 2);
      const fl = Math.hypot(fx, fy, fz) || 1;
      fx /= fl; fy /= fl; fz /= fl;
      let dot = fx * vx + fy * vy + fz * vz;
      if (cut.flat) dot = Math.abs(dot);
      else if (cut.backEdge) dot = -dot;
      const a = deg(Math.acos(Math.max(-1, Math.min(1, dot))));
      if (!(a <= worstLead)) worstLead = a;
      if (!(a <= lead)) lead = a;
    }
    out.leads.push(lead);
    // The wind-up: away from where this cut ends, from the end of the cut before.
    if (cut.noWind) out.windup.push({ dist: NaN, still: NaN });
    else {
      // Where the cut ends: the first row at or after its end (the blade at rest there after a dead stop).
      let end = n - 1;
      for (let i = 0; i < n; i++) if (time(h, i) >= cut.to - 1e-6) { end = i; break; }
      const from = c > 0 ? cuts[c - 1]!.to : -Infinity;
      let away = 0;
      let prevD = NaN;
      for (let i = 0; i < n; i++) {
        const t = time(h, i);
        if (t < from - 1e-6) continue;
        if (t > cut.from + 1e-6) break;
        const d = dist(h, i, end, BODY);
        if (d > prevD) away += d - prevD;
        prevD = d;
      }
      // Still at the top: back from the cut's start, past at most 0.05 s of moving frames, then the run of still ones.
      const start = rowAt(h, n, cut.from);
      let i = start;
      while (i > 0 && time(h, start) - time(h, i) < 0.05 && speed(h, i, BODY) >= STILL) i--;
      let still = 0;
      while (i > 0 && speed(h, i, BODY) < STILL && time(h, i - 1) >= from - 1e-6) {
        still += time(h, i) - time(h, i - 1);
        i--;
      }
      out.windup.push({ dist: away, still });
    }
    // The arc: the run of fast frames round the fastest one in the window, and the point's path in the window.
    {
      let best = -1, bestV = 0, metres = 0;
      for (let i = 1; i < n; i++) {
        if (time(h, i) <= cut.from + 1e-6 || time(h, i - 1) >= cut.to - 1e-6) continue;
        metres += dist(h, i, i - 1, TIP);
        const v = speed(h, i, BODY);
        if (v > bestV) { bestV = v; best = i; }
      }
      let secs = NaN;
      if (best > 0 && bestV > FAST) {
        let a = best, b = best;
        while (a > 1 && speed(h, a - 1, BODY) > FAST && time(h, a - 1) > cut.from - 0.03) a--;
        while (b < n - 1 && speed(h, b + 1, BODY) > FAST && time(h, b + 1) < cut.to + 0.03) b++;
        secs = time(h, b) - time(h, a - 1);
      }
      out.cutTip.push({ secs, metres });
    }
    // The stop after it.
    if (cut.noStop) out.stop.push({ secs: NaN, still: NaN });
    else {
      let i = 1;
      while (i < n && time(h, i) < cut.to + 1e-6) i++;
      while (i < n && speed(h, i, BODY) >= STOPPED) i++;
      if (i >= n) out.stop.push({ secs: NaN, still: 0 });
      else {
        const secs = Math.max(0, time(h, i - 1) - cut.to);
        let still = 0;
        let j = i;
        while (j + 1 < n && speed(h, j + 1, BODY) < STOPPED) {
          still += time(h, j + 1) - time(h, j);
          j++;
        }
        out.stop.push({ secs, still });
      }
    }
  }
  out.edgeLead = worstLead;
  // The slice against the cut that made it.
  if (slice && Number.isFinite(slice.at)) {
    let cut: CutWindow | null = null;
    for (const c of cuts) if (c.from <= slice.at + 1e-6) cut = c;
    if (cut) {
      const [px, py, pz] = slice.point;
      const [sx, sy, sz] = slice.normal;
      // The swept plane: the blade's direction crossed with the cutting part's motion, frame by frame, on one side.
      let nx = 0, ny = 0, nz = 0;
      let near = Infinity, nearCm = NaN;
      for (let i = 1; i < n; i++) {
        const t = time(h, i);
        if (t < cut.from - 1e-6 || t > cut.to + 1e-6) continue;
        const mx = at(h, i, MONO), my = at(h, i, MONO + 1), mz = at(h, i, MONO + 2);
        const d = Math.hypot(mx - px, my - py, mz - pz);
        if (d < near) {
          near = d;
          nearCm = Math.abs((mx - px) * sx + (my - py) * sy + (mz - pz) * sz) * 100;
        }
        const vx = mx - at(h, i - 1, MONO), vy = my - at(h, i - 1, MONO + 1), vz = mz - at(h, i - 1, MONO + 2);
        const dx = at(h, i, DIR), dy = at(h, i, DIR + 1), dz = at(h, i, DIR + 2);
        let cx = dy * vz - dz * vy, cy = dz * vx - dx * vz, cz = dx * vy - dy * vx;
        if (cx * nx + cy * ny + cz * nz < 0) { cx = -cx; cy = -cy; cz = -cz; }
        nx += cx; ny += cy; nz += cz;
      }
      const nl = Math.hypot(nx, ny, nz);
      const angle = nl > 1e-9 ? deg(Math.acos(Math.min(1, Math.abs((nx * sx + ny * sy + nz * sz) / nl)))) : NaN;
      out.planeErr = { deg: angle, cm: nearCm };
    }
  }
  return out;
}

/**
 * The snap of a flick: seconds of the last run of frames where the point moved over `fast` m/s, ending at most 0.1 s
 * before the last row. NaN with no such run.
 */
export function fastRun(h: Float64Array, n: number, fast = 2): number {
  if (n < 2) return NaN;
  let i = n - 1;
  const last = time(h, i);
  while (i > 0 && speed(h, i) <= fast && last - time(h, i) <= 0.1) i--;
  if (i <= 0 || speed(h, i) <= fast) return NaN;
  let secs = 0;
  while (i > 0 && speed(h, i) > fast) {
    secs += time(h, i) - time(h, i - 1);
    i--;
  }
  return secs;
}

/** Writes one row (tests and the core). `body`: the point in the player's own frame (default: `tip`, a player who never moves). */
export function writeRow(
  h: Float64Array, i: number, t: number,
  tip: { x: number; y: number; z: number }, mono: { x: number; y: number; z: number },
  edge: { x: number; y: number; z: number }, flat: { x: number; y: number; z: number }, dir: { x: number; y: number; z: number },
  body: { x: number; y: number; z: number } = tip,
): void {
  const o = i * HIST_STRIDE;
  h[o + T] = t;
  h[o + TIP] = tip.x; h[o + TIP + 1] = tip.y; h[o + TIP + 2] = tip.z;
  h[o + MONO] = mono.x; h[o + MONO + 1] = mono.y; h[o + MONO + 2] = mono.z;
  h[o + EDGE] = edge.x; h[o + EDGE + 1] = edge.y; h[o + EDGE + 2] = edge.z;
  h[o + FLAT] = flat.x; h[o + FLAT + 1] = flat.y; h[o + FLAT + 2] = flat.z;
  h[o + DIR] = dir.x; h[o + DIR + 1] = dir.y; h[o + DIR + 2] = dir.z;
  h[o + BODY] = body.x; h[o + BODY + 1] = body.y; h[o + BODY + 2] = body.z;
}

/** The point of row i, into `out`. */
export function tipOf(h: Float64Array, i: number, out: { x: number; y: number; z: number }): void {
  out.x = at(h, i, TIP);
  out.y = at(h, i, TIP + 1);
  out.z = at(h, i, TIP + 2);
}
