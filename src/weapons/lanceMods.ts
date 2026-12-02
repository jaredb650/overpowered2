/**
 * The Lance's nine mods: every number in one place so `weapons/mods.ts`, `lance.ts`, `Projectiles.ts`,
 * `lanceImplosion.ts`, `lanceArcStorm.ts`, `lanceNova.ts`, `watch.ts` and the tests all read the same tuning.
 *
 * Slots:
 * - `sight`: `lanceScope` (4x scope, RMB ADS + Shift focus zoom, zero sway; ADS tightens Prism fan)
 * - `capacitor`: `lanceOvercharge` (stage-3 orbital-class beam & overcharged giant ball with thermal vent lockout)
 *   vs `lanceQuickCap` (0.8 s charge on both beam and giant ball, -1 rail wall)
 * - `barrel`: `lancePrism` (3-beam deterministic fan on full beams + 3-orb fan on full giant balls; tightens on Scope ADS)
 * - `mag`: `lanceStorage` (stores a full charge for 6 s while moving or switching beam/ball mode; click in matching mode to fire)
 * - `trigger`: `lanceRapid` (~2x plasma ball fire rate + trimmed post-shot recovery; stacks with all ball & beam mods)
 * - `ball`: `lanceSticky` (sticks via Hold to bodies/limbs/vehicles/walls, pops after 1 s; works on giant balls + Sticky Combo)
 *   vs `lanceArc` (zaps nearby enemies in flight; works on giant balls + Arc Lightning Storm Combo)
 *   vs `lanceImplosion` (gravity vortex pulls enemies & ragdolls inward then pops; works on giant balls + Super-Singularity Combo)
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

/** Which ball payload variant detonated in a Beam × Plasma Ball midair combo. */
export type LanceComboVariant = 'plain' | 'sticky' | 'arc' | 'implosion';

export const LANCE_MODS = {
  /**
   * Overcharge Capacitor (`lanceOvercharge`, slot `capacitor`):
   * Hold past full charge (1.0) for `chargeTime` more seconds to lock Stage 3 Overcharge.
   * - Beam mode: fires an orbital-class magenta-white beam (`seconds`, `dps`, `radius`, cost `cost`).
   * - Ball mode: fires an overcharged unstable plasma star (`giantSize`, `giantSpeed`, `giantBlast`, `giantDamage`, cost `giantCost`).
   * Cost: holding past full overcharge for `ventAfter` seconds triggers a thermal vent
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
    /** Ball mode Stage-3 overcharged giant ball: slower, bigger, deadlier, and boosts Beam × Ball combos to overcharged tier. */
    giantCost: 6,
    giantSize: 1.85,
    giantSpeed: 12,
    giantBlast: 13,
    giantDamage: 1300,
  },
  /**
   * Quick Capacitor (`lanceQuickCap`, slot `capacitor`):
   * Cuts full-charge time from 1.3 s to 0.8 s (both Beam and Giant Ball); full rail shots penetrate one fewer wall (1 instead of 2).
   */
  quickCap: {
    chargeTime: 0.8,
    wallsLost: 1,
  },
  /**
   * Prism Splitter (`lancePrism`, slot `barrel`):
   * Full-charge beams (including Overcharge) split into 3 beams in a fixed deterministic fan (±9° hip, ±3.5° scoped ADS with
   * `lanceScope`), each drawn at `widthScale` of a whole beam's width and hurting within half its own drawn core.
   * Full-charge Giant Balls (including Overcharged Giant Balls) split into a 3-orb fan (±7° hip, ±3° scoped ADS) carrying any
   * fitted ball mod (Sticky, Arc, Implosion).
   */
  prism: {
    angles: [-0.15707963, 0, 0.15707963] as readonly [number, number, number],
    scopedAngles: [-0.06108652, 0, 0.06108652] as readonly [number, number, number],
    widthScale: 0.4,
    dip: 0.04,
    scopedDip: 0.015,
    spread: 0.22,
    giantAngles: [-0.12217305, 0, 0.12217305] as readonly [number, number, number],
    scopedGiantAngles: [-0.05235988, 0, 0.05235988] as readonly [number, number, number],
    giantSizeScale: 0.72,
    giantBlastScale: 0.8,
    giantDamageScale: 0.6,
  },
  /**
   * Storage Cell (`lanceStorage`, slot `mag`):
   * Releasing a completed full charge (or Overcharge) banks it in the cell for `holdSeconds` while the player moves freely
   * (dash, slide, wall run, ADS) or switches Beam/Ball mode; the next LMB press in the banked shot's mode fires immediately.
   */
  storage: {
    holdSeconds: 6.0,
  },
  /**
   * Rapid Cycler (`lanceRapid`, slot `trigger`):
   * Plasma ball cadence roughly doubled (0.12 s interval vs 0.24 s stock) and trims Rail/Beam/Giant post-shot recovery (`recoverScale`).
   * Stacks with all ball and beam mods.
   */
  rapid: {
    interval: 0.12,
    recoverScale: 0.72,
  },
  /**
   * Sticky Plasma (`lanceSticky`, slot `ball`):
   * Plasma ball latches onto whatever it hits (body bone, severed limb, vehicle, or wall via `hold.ts`)
   * and pops `fuse` seconds later in a focused plasma blast. Giant balls also latch on (`giantSticky`) and can be beam-detonated.
   */
  sticky: {
    fuse: 1.0,
    radius: 3.4,
    damage: 115,
    scale: 1.05,
    giantFuse: 1.2,
    giantDamageMult: 1.15,
  },
  /**
   * Arc Ball (`lanceArc`, slot `ball`):
   * Flying plasma ball zaps nearby living enemies within `radius` with cyan lightning on its way past.
   * Giant balls emit heavier, wider lightning arcs (`giant*`).
   */
  arc: {
    radius: 5.5,
    tick: 0.08,
    damage: 38,
    maxTargets: 4,
    zapCooldown: 0.14,
    giantRadius: 8.5,
    giantTick: 0.1,
    giantDamage: 65,
    giantMaxTargets: 6,
  },
  /**
   * Implosion Ball (`lanceImplosion`, slot `ball`):
   * On impact opens a compact violet-cyan gravity singularity that pulls enemies and loose ragdolls/gibs
   * cleanly inward for `pullTime` seconds, then collapses and pops them back out. Giant balls open a larger singularity (`giant*`).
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
    giantPullTime: 1.05,
    giantPullRadius: 12.5,
    giantPopRadius: 11.0,
    giantEnemySpeed: 17.0,
    giantBodyWake: -95,
    giantBodyPull: -42,
    giantPopImpulse: 185,
  },
  /**
   * Beam × Plasma Ball special midair combo explosions:
   * Generous hit-test (`hitRadius`, `giantHitMult`), scales with ball charge (tap vs giant vs overgiant) and beam tier
   * (rail vs beam vs overbeam), and branches into four distinct variant behaviours (Plain Nova, Sticky Cluster Shatter,
   * Arc Lightning Storm, Implosion Super-Singularity).
   */
  combo: {
    /** Caps remaining post-shot cooldown after holding R to switch modes so Ball -> Hold R -> Beam combos never drop clicks. */
    modeSwapCooldown: 0.12,
    /** Generous catch radius around a beam line for small fast plasma balls (swept along their frame step). */
    hitRadius: 2.2,
    /** Extra giant-ball catch radius as a multiplier on the giant orb's diameter. */
    giantHitMult: 1.15,
    /** Co-op `boom.scale` threshold indicating an Overcharged combo tier on remote screens. */
    overchargeBoomScale: 3.5,
    tiers: {
      tapRail: { radius: 1.0, damage: 1.0, scale: 2.8, over: false },
      tapBeam: { radius: 1.12, damage: 1.15, scale: 3.0, over: false },
      giantRail: { radius: 1.25, damage: 1.35, scale: 3.2, over: false },
      giantBeam: { radius: 1.35, damage: 1.5, scale: 3.35, over: false },
      overSingle: { radius: 1.4, damage: 1.6, scale: 3.6, over: true },
      overGiant: { radius: 1.52, damage: 1.8, scale: 3.8, over: true },
      overBoth: { radius: 1.65, damage: 2.0, scale: 4.0, over: true },
    },
    sticky: {
      radiusMult: 0.85,
      damageMult: 0.82,
      scatterBase: 6,
      scatterCharged: 8,
      scatterOver: 10,
      scatterSpeed: 22,
      scatterFuseMin: 0.55,
      scatterFuseMax: 0.85,
      scatterRadius: 4.2,
      scatterDamage: 145,
    },
    arc: {
      radiusMult: 0.78,
      damageMult: 0.65,
      stormRadius: 18,
      stormDuration: 2.2,
      stormDurationCharged: 2.7,
      stormDurationOver: 3.2,
      stormTick: 0.12,
      boltDamage: 95,
      chainRange: 8.5,
      chainHops: 2,
      chainMult: 0.55,
      maxTargets: 6,
      maxTargetsCharged: 8,
      maxTargetsOver: 10,
    },
    implosion: {
      pullTime: 1.35,
      pullTimeCharged: 1.55,
      pullTimeOver: 1.75,
      pullRadius: 18,
      popRadiusMult: 1.0,
      popDamageMult: 1.15,
      enemySpeed: 21.0,
      bodyWake: -120,
      bodyPull: -58,
      popImpulse: 240,
      crushTickDmg: 24,
      crushRadius: 3.6,
    },
  },
} as const;

/** Wire code for Lance ball mods on co-op `ProjEvent` (`lm`): 0 plain/sticky (sticky uses `st`), 1 arc, 2 implosion. */
export const LANCE_BALL_WIRE = { none: 0, arc: 1, implosion: 2 } as const;
export type LanceBallWire = 0 | 1 | 2;
