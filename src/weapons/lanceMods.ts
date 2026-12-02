/**
 * The Lance's nine mods: every number in one place so `weapons/mods.ts`, `lance.ts`, `Projectiles.ts`,
 * `lanceImplosion.ts`, `watch.ts` and the tests all read the same tuning.
 *
 * Slots:
 * - `sight`: `lanceScope` (4x scope, RMB ADS + Shift focus zoom, zero sway)
 * - `capacitor`: `lanceOvercharge` (stage-3 orbital-class beam with thermal vent lockout) vs `lanceQuickCap` (0.8 s charge, -1 rail wall)
 * - `barrel`: `lancePrism` (3-beam deterministic narrow fan on full-charge beams)
 * - `mag`: `lanceStorage` (stores a full charge for 6 s while dashing, sliding, or wall-running; click to fire)
 * - `trigger`: `lanceRapid` (~2x plasma ball fire rate; stacks with all ball mods)
 * - `ball`: `lanceSticky` (sticks via Hold to bodies/limbs/vehicles/walls, pops after 1 s) vs `lanceArc` (zaps nearby enemies in flight)
 *   vs `lanceImplosion` (gravity vortex pulls enemies and loose ragdolls inward, then pops)
 */

/** What is fitted to a Lance (`WeaponDef.lance`). Unset is the gun as issued. */
export interface LanceFit {
  scope?: boolean;
  capacitor?: 'overcharge' | 'quick';
  prism?: boolean;
  storage?: boolean;
  rapid?: boolean;
  ball?: 'sticky' | 'arc' | 'implosion';
}

export const LANCE_MODS = {
  /**
   * Overcharge Capacitor (`lanceOvercharge`, slot `capacitor`):
   * Hold past full charge (1.0) in beam mode for `chargeTime` more seconds to lock Stage 3 Overcharge.
   * Fires an orbital-class magenta-white beam that lasts `seconds`, strikes across `radius`, and vaporizes
   * everything in line. Cost: holding past full overcharge for `ventAfter` seconds triggers a thermal vent
   * that dumps the charge without firing and locks the gun for `ventLock` seconds.
   */
  overcharge: {
    chargeTime: 1.0,
    warnAt: 0.75,
    ventAfter: 1.4,
    ventLock: 1.8,
    cost: 8,
    seconds: 3.0,
    dps: 5200,
    /** The least it hurts from the line; it hurts within half its drawn core, 2.5 m as it leaves the gun (lance.ts `beamHurtRadius`). */
    radius: 0.9,
    widthScale: 1.95,
    trauma: 0.82,
    push: 6.5,
    recover: 0.55,
  },
  /**
   * Quick Capacitor (`lanceQuickCap`, slot `capacitor`):
   * Cuts full-charge time from 1.3 s to 0.8 s; full rail shots penetrate one fewer wall (1 instead of 2).
   */
  quickCap: {
    chargeTime: 0.8,
    wallsLost: 1,
  },
  /**
   * Prism Splitter (`lancePrism`, slot `barrel`):
   * Full-charge beams (including Overcharge) split into 3 beams in a fixed deterministic fan (±9°, 3.2 m apart at 20 m),
   * each drawn at `widthScale` of a whole beam's width (core, glow, shell and bloom alike) and hurting within half its own
   * drawn core (`beamHurtRadius` in lance.ts). The side beams also dip `dip` radians (2.3°: 0.8 m lower at 20 m, the floor
   * about 40 m out from a standing player), because three beams level with the eye lie on one line on the firer's own
   * screen; dipped, the fan opens there too. The side beams are drawn leaving the gun `spread` metres to either side of the
   * muzzle (drawn only: they hurt along the eye's lines). Was ±4.5° at 0.78, level, until 2026-12-02: the three read as one fat beam.
   */
  prism: {
    angles: [-0.15707963, 0, 0.15707963] as readonly [number, number, number],
    widthScale: 0.4,
    dip: 0.04,
    spread: 0.22,
  },
  /**
   * Storage Cell (`lanceStorage`, slot `mag`):
   * Releasing a completed full charge banks it in the cell for `holdSeconds` while the player moves freely
   * (dash, slide, wall run, ADS); the next LMB press fires the full-charge shot immediately.
   */
  storage: {
    holdSeconds: 6.0,
  },
  /**
   * Rapid Cycler (`lanceRapid`, slot `trigger`):
   * Plasma ball cadence roughly doubled (0.12 s interval vs 0.24 s stock). Stacks with all ball mods.
   */
  rapid: {
    interval: 0.12,
  },
  /**
   * Sticky Plasma (`lanceSticky`, slot `ball`):
   * Plasma ball latches onto whatever it hits (body bone, severed limb, vehicle, or wall via `hold.ts`)
   * and pops `fuse` seconds later in a focused plasma blast.
   */
  sticky: {
    fuse: 1.0,
    radius: 3.4,
    damage: 115,
    scale: 1.05,
  },
  /**
   * Arc Ball (`lanceArc`, slot `ball`):
   * Flying plasma ball zaps nearby living enemies within `radius` with cyan lightning on its way past.
   */
  arc: {
    radius: 5.5,
    tick: 0.08,
    damage: 38,
    maxTargets: 4,
    zapCooldown: 0.14,
  },
  /**
   * Implosion Ball (`lanceImplosion`, slot `ball`):
   * On impact opens a compact violet-cyan gravity singularity that pulls enemies and loose ragdolls/gibs
   * cleanly inward for `pullTime` seconds, then collapses and pops them back out.
   */
  implosion: {
    pullTime: 0.85,
    pullRadius: 9.0,
    enemySpeed: 13.5,
    bodyWake: -65,
    bodyPull: -28,
    bodyTick: 0.05,
    popRadius: 6.5,
    popDamage: 185,
    popImpulse: 135,
    lift: 0.8,
  },
} as const;

/** Wire code for Lance ball mods on co-op `ProjEvent` (`lm`): 0 plain/sticky (sticky uses `st`), 1 arc, 2 implosion. */
export const LANCE_BALL_WIRE = { none: 0, arc: 1, implosion: 2 } as const;
export type LanceBallWire = 0 | 1 | 2;
