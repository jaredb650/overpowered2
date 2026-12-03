/**
 * Temporary cavitation: a fast rifle round swells the skin round where it went in for a moment, as the temporary cavity
 * does in ballistic gel, and lets it fall back with a small wobble. Kept very small on purpose (owner, 2026-12-02): a
 * slight swell seen up close or in slow motion, never a balloon.
 *
 * The CPU side is here and pure: which rounds do it and how hard, how big a swell that is, and its shape in time. The body
 * keeps a few pulses in spare texels after its bone matrices (`Character.cavitate`), writes each pulse's height from
 * `cavityEnvelope` on the world clock as it is drawn, and the skin shader pushes the skin out along its normal round the
 * round's path (`CAVITY_VERTEX` in characters/anatomy/glsl.ts). Docs: docs/notes/wounds.md, "Temporary cavitation".
 */
import { DevFlags } from '../core/devflags';

export const CavitationTuning = {
  /** The one number to tune: a multiplier on every swell. 1 as tuned, 0 off (`?cavitation=<n>` sets it at load). */
  strength: DevFlags.cavitation,
  /** Metres the skin stands out at its peak for a plain rifle round (`CAVITY` 1), on a 1.85 m body. */
  height: 0.01,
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
  out.height = t.height * k15 * t.strength * size;
  out.radius = Math.max(t.minRadius, t.radius * k15) * size;
  return out;
}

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
