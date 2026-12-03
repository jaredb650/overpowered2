/**
 * Temporary cavitation: a fast rifle round swells the skin round where it went in for a moment, as the temporary cavity
 * does in ballistic gel, and lets it fall back with a small wobble. Small at 1x (a swell seen in slow motion); the
 * Settings slider takes it to a balloon at 10x (owner, 2026-12-02).
 *
 * The CPU side is here and pure: which rounds do it and how hard, how big a swell that is, and its shape in time. The body
 * keeps a few pulses in spare texels after its bone matrices (`Character.cavitate`), writes each pulse's height from
 * `cavityEnvelope` on the world clock as it is drawn, and the skin shader pushes the skin out along its normal: a bump
 * round the entry, and the part struck ballooning round the round's path so its outline grows from the shooter's own eye
 * (`CAVITY_VERTEX` in characters/anatomy/glsl.ts, mirrored by `cavityPush`). Docs: docs/notes/wounds.md, "Temporary
 * cavitation".
 */
import { DevFlags } from '../core/devflags';

export const CavitationTuning = {
  /**
   * The one number to tune: the Cavitation slider, 1 to 10 (0 off; `?cavitation=<n>` sets it at load). The height goes as
   * `strength ^ curve`, so 1x is small but seen and 10x is extreme without 5x already being most of the way there.
   */
  strength: DevFlags.cavitation,
  /** The slider's curve: 0.82 makes 5x 3.7 times 1x and 10x 6.6 times. */
  curve: 0.82,
  /**
   * Metres the skin stands out at its peak for a plain rifle round (`CAVITY` 1), on a 1.85 m body, at strength 1: the
   * Awl's is 4.5 cm, 17 cm at 5x and 30 cm at 10x (owner, 2026-12-02: 1x small but seen in slow motion, 5x the outline
   * plainly widening round the hit, 10x the Awl's trunk a yoga ball). It was 1 cm, pushed only along the skin straight at
   * the shooter, and even 10x read as "quite subtle" in play.
   */
  height: 0.022,
  /**
   * Metres: the swell's width (the 1/e radius of its bell) for a plain rifle round (`CAVITY` 1); it grows as `k^1.5`, so the
   * Awl (1.6) is 0.10 m. Real rifle cavities are grapefruit to watermelon sized (owner, 2026-12-02): the visible swell is
   * about 12 cm across for a rifle, 25 to 30 cm for the Awl.
   */
  radius: 0.05,
  /** Smallest 1/e radius (metres) any round gets, so pistol and SMG rounds stay a few cm wide, not nothing. */
  minRadius: 0.015,
  /**
   * Seconds of world time from the hit to the peak. The whole swell is slower than a real one (a few ms in gel) on purpose:
   * at 25 ms to the peak and 30 ms to fall it was over before the muzzle flash, the hit marker and the blood burst cleared,
   * and nobody saw it in play even at 5x (owner's playtest, 2026-12-02).
   */
  rise: 0.04,
  /** Seconds over which the collapse and wobble die away (time constant). */
  decay: 0.12,
  /** Seconds a wobble takes: the skin falls back past rest once, then rises a little once more. */
  period: 0.42,
  /** Seconds of world time after which the pulse is gone and its slot free. */
  life: 0.5,
  /**
   * How far round the round's path the part struck balloons: its girth (`cavityGirth`) is this times the radius of the
   * struck bone's hit capsule, or the bump's width if that is wider. The balloon pushes most at girth / sqrt(2) from the
   * path and fades out past two girths, so 2.2 moves the whole outline of a trunk seen along the path.
   */
  girth: 2.2,
  /**
   * The balloon's peak push (metres, straight away from the path) as a share of the swell's height. At 1 the edge of a
   * trunk hit square on moves out about 0.8 of the height on each side: the Awl's 3.7 cm at 1x, 14 cm at 5x, 22 cm at 10x
   * (held by `foldCap`); the Harrow's 1.8, 7 and 12 cm.
   */
  balloon: 1,
  /** Most the balloon may push, in girths: past about 0.96 the skin folds over itself where the push falls away (less, with the bump and the fade on it). */
  foldCap: 0.75,
  /** In girths squared: the balloon fades out from half this to this, and is nothing past it (2 girths). */
  girthCut: 4,
  /**
   * Metres (on a 1.85 m body) over which the swell fades out round the base of the neck on a body shot, so the head keeps
   * still under its helmet. A fade in space, not by skin weight: held by its bones' weights, the shoulders beside a still
   * neck stood up in two thin fins at 10x.
   */
  headFade: 0.12,
  /** The bump at the entry (along the skin's normal, toward the shooter) as a share of the height. */
  bump: 0.5,
  /** Most the bump may stand out, in widths: much over 1 and it reads as a spike. */
  bumpCap: 0.6,
  /** Most the bump tilts the skin's normal for the light (the length added to a unit normal, 0.6 is about 30 degrees). */
  maxTilt: 0.6,
  /**
   * A head a cavitating round bursts (gore/index.ts `burstHead`): it stays on for this many seconds of world time (slow
   * motion stretches it), ballooning, and bursts at the swell's peak (`rise`). Everything else of the kill (score, hit
   * marker, sounds) is on the hit frame; only the burst waits. With the 25 ms hit-stop that is about 65 ms at full speed.
   */
  headBeat: 0.04,
  /** The head's balloon push as a share of the round's swell height: the Awl at 1x grows the head about 1.45 times. */
  headSwell: 1.1,
  /** The head's balloon girth, in head hit radii: 2 swells the whole skull nearly evenly. */
  headGirth: 2,
  /** How far the head's swell reaches along the round's path, in head hit radii: through the whole skull. */
  headReach: 2.5,
  /** Metres: a head swell pushing less than this at its peak is not worth the wait, and the head bursts at once. */
  headMin: 0.01,
  /** Metres the head's swell fades in over round the base of the neck (on a 1.85 m body), so the shoulders stay. */
  neckFade: 0.08,
  /** Metres along the round's path, into the body, over which skin swells: the far side of a limb or a trunk too. */
  reach: 0.3,
  /** How much of the entry's swell the far side (exit) gets. */
  exitShare: 0.5,
};

/**
 * How hard each round swells the skin, by weapon id (`DamageInfo.source`): 1 is a plain rifle round. Rifles and the
 * sniper rifles, the Awl biggest; pistol and SMG rounds a trace; anything not listed none at all (shotgun pellets, melee,
 * blasts, fire, stakes, cannon shells, the Lance).
 */
export const CAVITY: Readonly<Record<string, number>> = {
  // Rifles on key 1.
  harrow: 1,
  shear: 0.9,
  flail: 0.85,
  gimlet: 0.8,
  bodkin: 0.35,
  // Snipers on key 4: the Awl's is the biggest swell in the game.
  awl: 1.6,
  sabot: 1.3,
  // Key 8's machine guns.
  piledriver: 1.3,
  metalstorm: 0.6,
  // Pistol and SMG rounds: barely there.
  ultramag: 0.4,
  judge: 0.35,
  smg: 0.2,
  rivet: 0.2,
  autoraffica: 0.15,
};

/** How hard this hit swells the skin, 0 for none. Only bullets do; `CavitationTuning.strength` is not in it. */
export function cavityOf(type: string, source: string): number {
  if (type !== 'bullet') return 0;
  return CAVITY[source] ?? 0;
}

/** A swell's peak height and width in metres, for a round of `k` on a body of `size` (its height over 1.85 m, to the 0.7). */
export function cavitySize(k: number, size: number, out: { height: number; radius: number }): { height: number; radius: number } {
  const t = CavitationTuning;
  const k15 = k * Math.sqrt(k);
  out.height = t.strength > 0 ? t.height * k15 * t.strength ** t.curve * size : 0;
  out.radius = Math.max(t.minRadius, t.radius * k15) * size;
  return out;
}

/**
 * What keeps still while a body swells (`CharacterInstance.cavitate`): on a body shot the head (its helmet is rigid), on
 * a head swell the body below the neck; 'none' on a rig that is not a man's, or a limb.
 */
export type CavityHold = 'head' | 'body' | 'none';

/** What a head burst's swell is, in metres (`headBurstSwell`). */
export interface HeadSwell {
  /** The swell's height at its peak (the balloon's push). */
  height: number;
  /** The bump's width (its 1/e radius). */
  width: number;
  /** The balloon's girth. */
  girth: number;
  /** How far along the round's path it reaches. */
  reach: number;
}

/**
 * The swell a round of cavity `k` gives a head it bursts, on a body of `size` (as `cavitySize`) whose head's hit radius is
 * `headRadius` (metres, the rig's own size): null when the slider is off or it would push under `headMin`, and then the
 * head bursts at once as it always did.
 */
export function headBurstSwell(k: number, size: number, headRadius: number, out: HeadSwell): HeadSwell | null {
  const c = CavitationTuning;
  if (k <= 0 || c.strength <= 0 || headRadius <= 0) return null;
  const s = cavitySize(k, size, _size);
  out.girth = headRadius * c.headGirth;
  out.height = Math.min(s.height * c.headSwell, c.foldCap * out.girth);
  out.width = s.radius;
  out.reach = headRadius * c.headReach;
  return out.height >= c.headMin ? out : null;
}

const _size = { height: 0, radius: 0 };

/** The balloon's girth in metres (see `CavitationTuning.girth`): `capRadius` is the struck bone's hit capsule radius, 0 for none. */
export function cavityGirth(radius: number, capRadius: number): number {
  return Math.max(radius, CavitationTuning.girth * capRadius);
}

type V3 = readonly [number, number, number];

/**
 * Where one pulse moves the skin at bind-space point `p` with normal `nrm`, written to `out` (metres, bind space), as the
 * shader does (`op2Cavity` in characters/anatomy/glsl.ts; keep the two the same). `point`: where the round went in;
 * `path`: its way in, as long as the swell reaches; `height` the pulse's height now; `still` and `fade`: the bind-space
 * height round which it fades, and half that fade: over 0 the head keeps still above it, under 0 the body below it, 0 none.
 * Plate in the skin moves with it.
 */
export function cavityPush(
  p: V3, nrm: V3, point: V3, path: V3, width: number, girth: number, height: number, still = 0, fade = 0,
  out: [number, number, number] = [0, 0, 0],
): [number, number, number] {
  const c = CavitationTuning;
  const smooth = (a: number, b: number, x: number): number => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  const clamp = (x: number, a: number): number => Math.min(a, Math.max(-a, x));
  out[0] = out[1] = out[2] = 0;
  girth = Math.max(girth, width);
  const reach = Math.max(Math.hypot(path[0], path[1], path[2]), 1e-4);
  const ax = path[0] / reach, ay = path[1] / reach, az = path[2] / reach;
  const dx = p[0] - point[0], dy = p[1] - point[1], dz = p[2] - point[2];
  const along = dx * ax + dy * ay + dz * az;
  const ox = dx - ax * along, oy = dy - ay * along, oz = dz - az * along;
  const rr = ox * ox + oy * oy + oz * oz;
  const r2 = rr / (width * width);
  const s2 = rr / (girth * girth);
  if ((r2 > 9 && s2 > c.girthCut) || along > reach) return out;
  const deep = (1 - smooth(reach * 0.75, reach, along)) * (1 + (c.exitShare - 1) * Math.min(1, Math.max(0, along / reach)));
  const moves = fade > 0 ? 1 - smooth(still - fade, still + fade, p[1]) : fade < 0 ? smooth(still + fade, still - fade, p[1]) : 1;
  const h = moves * clamp(height * c.bump, c.bumpCap * width) * smooth(-width, 0, along) * deep * Math.exp(-r2);
  const amp = clamp(height * c.balloon, c.foldCap * girth) * smooth(-girth, 0, along) * deep;
  const k = (amp / (BALLOON_PEAK * girth)) * Math.exp(-s2) * (1 - smooth(c.girthCut * 0.5, c.girthCut, s2)) * moves;
  out[0] = nrm[0] * h + ox * k;
  out[1] = nrm[1] * h + oy * k;
  out[2] = nrm[2] * h + oz * k;
  return out;
}

/** x e^(-x^2/g^2) is greatest at x = g / sqrt(2), where it is this times g. The shader has the same number. */
export const BALLOON_PEAK = Math.SQRT1_2 * Math.exp(-0.5);

/**
 * The swell's height over time, as a share of its peak: 0 before the hit, up to 1 at `rise` (easing into the peak), then
 * a damped fall that dips a little below rest (about a sixth, at about 250 ms) and comes back up a little, and 0 from `life` on. The fall is
 * a damped spring let go at rest from full stretch (the cavity stands still at its widest), so it leaves the peak flat and
 * holds it: over half height for about 100 ms (six frames at 60 fps), most of it after the muzzle flash is gone.
 */
export function cavityEnvelope(t: number): number {
  const c = CavitationTuning;
  if (t <= 0 || t >= c.life) return 0;
  if (t < c.rise) {
    const u = 1 - t / c.rise;
    return 1 - u * u;
  }
  const u = t - c.rise;
  const fadeFrom = c.life * 0.75;
  const fade = t > fadeFrom ? 1 - (t - fadeFrom) / (c.life - fadeFrom) : 1;
  const w = (2 * Math.PI) / c.period;
  return Math.exp(-u / c.decay) * (Math.cos(w * u) + Math.sin(w * u) / (w * c.decay)) * fade;
}
