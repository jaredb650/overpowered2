/**
 * The katana's cut solver: a cut is an arc in a plane, swung from a pivot at the chest, with both arms and the blade as one
 * lever. Nothing here is keyed by hand as angles. A cut is described by where its pivot is, which way the lever points when
 * the blow lands, and which way the hands are travelling at that moment; the solver gives the sword's pose for any angle of
 * the lever:
 *
 *   hilt   = pivot + reach * lever(angle)            the hands ride the arc at arm's reach, so they cross the screen
 *   blade  = lever turned by the wrists, in the plane  trailing the hands before contact, whipped past them after
 *   edge   = normal x blade                          in the plane, square to the blade, on the side it is swung toward
 *
 * The blade never leaves the plane and never turns about its own length inside a cut, because the only rotation there is
 * is about the plane's normal; so its flat can never lead. Time does not appear here: swordClip.ts drives the angle (load,
 * speed up into contact, brake, hold) and this file turns it into a pose. `cutThrough` builds a cut whose plane goes out
 * through the target, which is how the katana's three cuts are made.
 *
 * View space: x right, y up, -z ahead, metres, the eye at the origin. The sword's model has its blade along -Z, its edge
 * on -Y and its origin at the middle of the hilt (sword.ts).
 */

export type Vec3 = readonly [number, number, number];

/** One cut, as authored. Angles in radians; the lever's angle is 0 when the blow lands, negative before, positive after. */
export interface CutArc {
  /** The point the lever swings about: the chest, between the shoulders, or the shoulder a one-sided cut starts from. */
  readonly pivot: Vec3;
  /** The way the lever (pivot to hilt) points when the blow lands. */
  readonly lever: Vec3;
  /** The way the hands are travelling when the blow lands. Made square to `lever`; the two span the cutting plane. */
  readonly sweep: Vec3;
  /** The lever's angle wound up (the load), and at the far end of the follow-through. */
  readonly from: number;
  readonly to: number;
  /** Pivot to hilt, metres, at the load, at contact and at the end: arms bent, thrown out, drawn in. */
  readonly reach: readonly [number, number, number];
  /** The blade's angle ahead of the lever at the same three: negative while it trails the hands, positive once it whips past. */
  readonly wrist: readonly [number, number, number];
  /**
   * How late the wrists let go, 1 or more. 1: they unwind evenly through the strike. Higher: they hold the blade back at
   * first and whip it through at contact. Unset: 1.4.
   */
  readonly whip?: number;
}

/** A cut ready to pose: `CutArc` with its plane worked out. */
export interface Cut extends CutArc {
  /** Unit lever at contact, unit direction of travel at contact, and the plane's normal (lever x travel). */
  readonly d: Vec3;
  readonly e: Vec3;
  readonly n: Vec3;
  /**
   * The wrists' curve before contact (`whip`), and the first slope of their step after it, matched to the rate they came
   * in at so the blade's turn has no jolt at contact (held inside -1..3, where the step neither doubles back far nor
   * overshoots).
   */
  readonly whipIn: number;
  readonly whipOut: number;
}

function unit(x: number, y: number, z: number): [number, number, number] {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
}

/** Works out a cut's plane. Done once, when the clip's module loads. */
export function solveCut(arc: CutArc): Cut {
  const d = unit(arc.lever[0], arc.lever[1], arc.lever[2]);
  const k = arc.sweep[0] * d[0] + arc.sweep[1] * d[1] + arc.sweep[2] * d[2];
  const e = unit(arc.sweep[0] - d[0] * k, arc.sweep[1] - d[1] * k, arc.sweep[2] - d[2] * k);
  const n: Vec3 = [d[1] * e[2] - d[2] * e[1], d[2] * e[0] - d[0] * e[2], d[0] * e[1] - d[1] * e[0]];
  const whipIn = Math.max(1, arc.whip ?? 1.4);
  // The wrists' rate at contact, coming in; the curve going out starts at the same rate (as a slope of its own 0..1 step).
  const rate = (whipIn * (arc.wrist[1] - arc.wrist[0])) / -arc.from;
  const rest = arc.wrist[2] - arc.wrist[1];
  const whipOut = Math.abs(rest) > 1e-4 ? Math.max(-1, Math.min(3, (rate * arc.to) / rest)) : 0;
  return { ...arc, d, e, n, whipIn, whipOut };
}

/** A cut through the target, as authored: see `cutThrough`. Metres and degrees. */
export interface Through {
  /**
   * The side the cut comes from, as a direction on the screen (degrees: 0 right, 90 up, 180 left, 270 down). The cutting
   * plane holds this direction and the line from the body to the target.
   */
  readonly side: number;
  /**
   * How far the plane passes from the eye, metres, at the eye's own depth. Positive puts it a quarter turn clockwise of
   * `side` (below the eye for a cut from the right, down and to the right of it for one from up and to the right). At 0
   * the cut would be seen exactly edge on, as one line through the crosshair, and the blade as a needle.
   */
  readonly off: number;
  /**
   * Metres ahead of the eye at which the plane crosses the line of sight: where the target is cut. The plane runs from
   * `off` beside the eye out to that point on the crosshair. Unset: it never crosses (the plane runs beside the line of
   * sight all the way).
   */
  readonly aim?: number;
  /** The pivot, in the plane: [metres out along the plane toward the target, metres toward `side`]. */
  readonly pivot: readonly [number, number];
  /** The hilt wound up, as the blow lands and at the far end, each [metres out, metres toward `side`]. */
  readonly hilt: readonly [readonly [number, number], readonly [number, number], readonly [number, number]];
  /**
   * Which way the blade points at the same three, degrees from the plane's line to the target toward `side`. Above 0 it
   * has yet to pass that line and its edge faces into the scene (by the sine of this angle); below 0 it has cut through.
   */
  readonly blade: readonly [number, number, number];
  readonly whip?: number;
}

/**
 * A cut whose plane goes out through the target: the plane holds `side` and the line from beside the eye to the point on
 * the line of sight where the target stands, so the blade reaches out from the hands toward the enemy and its edge faces
 * into him until it has passed, instead of standing up and wiping across the screen. Authored by what the hands and the
 * blade do: where the hilt is and which way the blade points wound up, as the blow lands and at the end. The pivot only
 * shapes the path of the hands between those three.
 */
export function cutThrough(t: Through): Cut {
  const r = (t.side * Math.PI) / 180;
  const sx = Math.cos(r);
  const sy = Math.sin(r);
  // The plane's frame: its origin beside the eye, `out` toward the target, `side` across. Both lie in the plane.
  const ox = t.off * sy;
  const oy = -t.off * sx;
  const out = t.aim ? unit(-ox, -oy, -t.aim) : ([0, 0, -1] as const);
  const at = (p: readonly [number, number]): Vec3 => [ox + p[0] * out[0] + p[1] * sx, oy + p[0] * out[1] + p[1] * sy, p[0] * out[2]];
  const lean = (p: readonly [number, number]) => Math.atan2(p[1] - t.pivot[1], p[0] - t.pivot[0]);
  const long = (p: readonly [number, number]) => Math.hypot(p[1] - t.pivot[1], p[0] - t.pivot[0]);
  const a0 = lean(t.hilt[0]);
  const a1 = lean(t.hilt[1]);
  const a2 = lean(t.hilt[2]);
  const rad = Math.PI / 180;
  const c = Math.cos(a1);
  const s = Math.sin(a1);
  return solveCut({
    pivot: at(t.pivot),
    lever: [c * out[0] + s * sx, c * out[1] + s * sy, c * out[2]],
    // The hands travel away from `side`: the lever's angle from the line to the target falls.
    sweep: [s * out[0] - c * sx, s * out[1] - c * sy, s * out[2]],
    from: a1 - a0,
    to: a1 - a2,
    reach: [long(t.hilt[0]), long(t.hilt[1]), long(t.hilt[2])],
    wrist: [a0 - t.blade[0] * rad, a1 - t.blade[1] * rad, a2 - t.blade[2] * rad],
    whip: t.whip,
  });
}

/** The reach (metres) of `cut` with its lever at `angle`: flat at contact, where the arms are thrown furthest. */
export function cutReach(cut: CutArc, angle: number): number {
  const u = angle < 0 ? Math.min(1, angle / cut.from) : Math.min(1, angle / cut.to);
  return cut.reach[1] + (cut.reach[angle < 0 ? 0 : 2] - cut.reach[1]) * u * u;
}

/** The blade's angle ahead of the lever (radians) with the lever at `angle`. */
export function cutWrist(cut: Cut, angle: number): number {
  if (angle < 0) {
    const u = Math.min(1, angle / cut.from);
    return cut.wrist[1] + (cut.wrist[0] - cut.wrist[1]) * (1 - (1 - u) ** cut.whipIn);
  }
  // After contact: one smooth step from the wrists' angle at contact to their angle at the end, starting at the rate they
  // came in at and arriving still. Held back until the blow, the blade is let go here and whips through what it met.
  const u = Math.min(1, angle / cut.to);
  const u2 = u * u;
  return cut.wrist[1] + (cut.wrist[2] - cut.wrist[1]) * (cut.whipOut * (u2 * u - 2 * u2 + u) + 3 * u2 - 2 * u2 * u);
}

/**
 * Writes the sword's pose (position, then Euler X, Y, Z, as swordClip's `Pose`) for `cut` with its lever at `angle`.
 * Angles past `from` and `to` carry on round the same arc with the reach and the wrists as they were at that end: a
 * wind-up pulled back further, a follow-through that overshoots.
 */
export function cutPose(out: Float64Array, cut: Cut, angle: number): void {
  leverPose(out, cut, angle, cutReach(cut, angle), cutWrist(cut, angle));
}

/** The same with the reach and the wrist angle given: for a move that carries the lever all the way round (the tornado). */
export function leverPose(out: Float64Array, cut: Cut, angle: number, reach: number, wrist: number): void {
  const { d, e, n, pivot } = cut;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  out[0] = pivot[0] + reach * (d[0] * c + e[0] * s);
  out[1] = pivot[1] + reach * (d[1] * c + e[1] * s);
  out[2] = pivot[2] + reach * (d[2] * c + e[2] * s);
  // The blade: the lever turned on by the wrists, still in the plane. Its edge: square to it in the plane, facing the travel.
  const turn = angle + wrist;
  const cb = Math.cos(turn);
  const sb = Math.sin(turn);
  frameToEuler(out, d[0] * cb + e[0] * sb, d[1] * cb + e[1] * sb, d[2] * cb + e[2] * sb, e[0] * cb - d[0] * sb, e[1] * cb - d[1] * sb, e[2] * cb - d[2] * sb, n[0]);
}

/**
 * Euler X, Y, Z (three's 'XYZ' order) into `out[3..5]` for a sword whose blade points along (bx, by, bz) with its edge
 * facing (ex, ey, ez); `nx` is the x of edge-cross-blade's opposite, the plane's normal. The model's axes in view space are
 * X = -normal, Y = -edge, Z = -blade.
 */
function frameToEuler(out: Float64Array, bx: number, by: number, bz: number, ex: number, ey: number, ez: number, nx: number): void {
  const m13 = -bx;
  out[4] = Math.asin(Math.max(-1, Math.min(1, m13)));
  if (Math.abs(m13) < 0.9999999) {
    out[3] = Math.atan2(by, -bz);
    out[5] = Math.atan2(ex, -nx);
  } else {
    out[3] = Math.atan2(-ez, -ey);
    out[5] = 0;
  }
}

/**
 * A thrust's pose: the blade lies on the line from `hilt` to `aim` (view space, metres), its edge down and its flat level,
 * turned about that line by `roll` (0: edge straight down). Used for the stab and the flurry, where the blade travels along
 * its own length and there is no cutting plane.
 */
export function thrustPose(out: Float64Array, hx: number, hy: number, hz: number, ax: number, ay: number, az: number): void {
  let bx = ax - hx;
  let by = ay - hy;
  let bz = az - hz;
  const l = Math.hypot(bx, by, bz) || 1;
  bx /= l; by /= l; bz /= l;
  // Edge: straight down, made square to the blade. The normal is blade x edge's opposite: X = Y x Z = edge x blade.
  const k = -by;
  let ex = -bx * k;
  let ey = -1 - by * k;
  let ez = -bz * k;
  const le = Math.hypot(ex, ey, ez) || 1;
  ex /= le; ey /= le; ez /= le;
  // Model X = edge x blade; the "normal" the Euler maths wants is its opposite.
  const xx = ey * bz - ez * by;
  out[0] = hx;
  out[1] = hy;
  out[2] = hz;
  frameToEuler(out, bx, by, bz, ex, ey, ez, -xx);
}
