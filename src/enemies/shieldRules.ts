/**
 * Riot shield rules: one table of every WeaponId and every named tuning constant.
 *
 * Design invariant:
 * - Shields never break by accident, and stopped damage NEVER spends the enemy's left arm limb pool or reduces health.
 * - Strain is short-memory and drains back to 0 quickly so spaced-out fire never cracks a shield.
 * - Breaking a shield is always a deliberate choice: kick/Bellows/3 quick katana swings to crack stance open, flank/feet,
 *   switch to a pierce/strain/shatter weapon, bounce a grenade under/behind it, or impale with the Gaff.
 */
import type { GoreRegion } from '../characters/rig';
import type { DamageInfo } from '../core/contracts';
import type { WeaponId } from '../core/gameplay';

/**
 * Compact tag carried on DamageInfo (and whitelisted on co-op HitClaim) when a weapon's active mod, fire mode,
 * charge state, or direct-hit vs splash status changes how it meets a riot shield.
 */
export type ShieldMode =
  /** Awl .50 Cal conversion: always pierces shields even if paired with non-AP ammo. */
  | 'awl50'
  /** Shotgun slug (billhookSlug: 2-shot strain, breaking slug stopped; mattockSlug: 1-hit shatter + pass-through). */
  | 'slug'
  /** Mattock Flechette + Pound of Flesh choke: shatters shield in 1 hit (stopped by shield). */
  | 'poundFlechette'
  /** Deuce with Quad barrels firing all 4 barrels at once: shatters shield in 1 hit (stopped by shield). */
  | 'quadBlast'
  /** Iron Storm (metalstorm) in fast volley modes (3.6K / 60K / 1M RPM; absent on 600 RPM). */
  | 'msFast'
  /** Lance tap rail or tap plasma ball (less than full charge: NOTHING on shields, even though tap rail sets armorPiercing). */
  | 'lanceTap'
  /** Lance full-charge sustained beam or giant plasma ball: vaporizes shield in 1 hit and passes through. */
  | 'lanceFull'
  /** Direct projectile impact from rocket / quiver / howitzer / mgl / satchel / 40mm / 20mm (never set on splash!). */
  | 'directBlast'
  /** The Harrow's 9 mm and 5.56 conversions. Nothing to a shield, as its own round is; the gore reads them (`woundSource`, gore/calibre.ts). */
  | 'cal9mm' | 'cal556';

export const SHIELD_MODES: ReadonlySet<ShieldMode> = new Set<ShieldMode>([
  'awl50', 'slug', 'poundFlechette', 'quadBlast', 'msFast', 'lanceTap', 'lanceFull', 'directBlast',
  'cal9mm', 'cal556',
]);

// ---------------------------------------------------------------------------------------------
// Named tuning constants (every shield number lives here)
// ---------------------------------------------------------------------------------------------

export const SHIELD_TUNING = {
  /** Strain total required to shatter a riot shield. */
  strainThreshold: 100,
  /** Seconds for a full strain bar (100) to drain linearly back to 0 when not taking strain hits. */
  strainDrainSeconds: 1.25,
  /** Strain drained per second (100 / 1.25 = 80 strain/s). Spaced-out shots always drain back to 0. */
  strainDrainRate: 100 / 1.25,
  /** Cosine threshold of frontal shield coverage (sin(yaw)*dir.x + cos(yaw)*dir.z <= -0.35). */
  facingCos: -0.35,
  /** Per-round pierce probability for the Bodkin hyper-velocity flechette rifle (host rolls via game RNG). */
  bodkinPierceChance: 0.20,
  /** Uninterrupted Flail LMG hits on the shield needed to shatter it (explicit flail-only counter). */
  flailShatterHits: 50,
  /** Max gap in seconds between Flail shield hits before the streak resets to 0 (any pause or reload resets it). */
  flailMaxGapSeconds: 0.25,
  /** Consecutive katana swings on the shield within `swordStanceWindowSeconds` that crack stance open like a kick. */
  swordStanceBreakSwings: 3,
  /** Rolling time window in seconds for katana swings to trigger a stance break. */
  swordStanceWindowSeconds: 1.5,
  /** Scale applied to shotgun pellet strain when flechette ammo (3.5x pellets) is loaded so blast strain stays matched. */
  flechettePelletScale: 1 / 3.5,

  /** Per-hit / per-pellet strain values (drain = 80/s, threshold = 100): */
  strain: {
    /** Ultramag heavy pistol (0.36 s interval -> 28.8 drain/gap): 4 quick shots shatter (49 -> 69.2 -> 89.4 -> 109.6); >=0.65 s spacing never breaks. */
    ultramag: 49,
    /** Pump shotgun (0.55 s interval, 6 pellets, 44 drain/gap): 69.6 full close blast -> 2 blasts 95.2 < 100, 3 close blasts shatter; <=3 pellets/blast never breaks. */
    shotgunPellet: 11.6,
    /** Thresher auto shotgun (0.20 s interval, 4 pellets, 16 drain/gap): 48 full close blast -> 3 close blasts shatter. */
    thresherPellet: 12,
    /** Deuce double-barrel (0.30 s interval, 8 pellets/barrel, 24 drain/gap): 49.6/barrel (2 barrels = 99.2 < 100) -> 3 blasts shatter. */
    deucePellet: 6.2,
    /** Billhook semi-auto shotgun (0.26 s interval, 6 pellets, 20.8 drain/gap): 51 full close blast -> 3 close blasts shatter. */
    billhookPellet: 8.5,
    /** Billhook slug (0.26 s interval, 20.8 drain/gap): 2 quick slugs (<=0.60 s apart) shatter (74 -> 127.2 at 0.26 s); breaking slug is STOPPED by the shield. */
    billhookSlug: 74,
    /** Mattock giga pump (0.95 s interval, 40 pellets, 76 drain/gap): 96 full close blast (< 100) -> ~3 close blasts shatter; far blasts never break. */
    mattockPellet: 2.4,
    /** Piledriver HMG (0.12 s interval, 9.6 drain/gap): 4 quick shots shatter (33 -> 56.4 -> 79.8 -> 103.2; 3-5 shots). */
    piledriver: 33,
    /** Trommel rotary minigun (`buzzsaw`, 0.04 s spun up, 3.2 drain/gap): ~12 hits (~0.44 s spun up) shatter. */
    buzzsaw: 12,
    /** Iron Storm (`metalstorm`) in fast modes (3.6K / 60K / 1M RPM): 19 hits = 104.5 (~0.4 s at 3.6K; full 36-round 1M volley shatters in 1 pull). */
    metalstormFast: 5.5,
  },
} as const;

// ---------------------------------------------------------------------------------------------
// Weapon rule table (keyed by every WeaponId in src/core/gameplay.ts)
// ---------------------------------------------------------------------------------------------

export type ShieldRuleClass =
  | 'nothing'         // Stopped, 0 strain, never breaks (even with unlimited ammo)
  | 'bypass'          // Ignores shield (Kiln flamethrower)
  | 'pierce'          // Passes through shield into the man; shield stays intact
  | 'pierceChance'    // Per-round chance to pierce into the man; 0 strain (Bodkin)
  | 'strain'          // Adds short-memory strain; shatters when strain >= threshold
  | 'flail'           // Explicit 50-hit uninterrupted streak counter (Flail LMG)
  | 'shatterDirect'   // Direct explosive impact shatters in 1 hit; splash does NOTHING
  | 'shatter'         // Shatters in 1 hit (stopped by shield)
  | 'shatterThrough'  // Shatters in 1 hit AND passes through into the man (Mattock slug, full-charge Lance)
  | 'stanceBreak'     // Cracks shield stance open like a kick (Bellows / kicks; no arm damage, no strain)
  | 'swordSwing'      // 3 katana swings within 1.5 s crack stance open like a kick (no arm damage, no strain)
  | 'gaffPin';        // Pierces shield, kills him, and pins shield + spear to his chest (no shatter)

export interface ShieldRuleOverride {
  readonly kind: ShieldRuleClass;
  readonly strain?: number;
  readonly chance?: number;
}

export interface ShieldWeaponRule {
  /** Base behaviour against an active frontal riot shield. */
  readonly kind: ShieldRuleClass;
  /** Strain added per landed hit or pellet when `kind === 'strain'`. */
  readonly strain?: number;
  /** True when `strain` is per-pellet (scaled by `flechettePelletScale` on flechette loads; rubber/flash shells do NOTHING). */
  readonly perPellet?: boolean;
  /** Pierce probability when `kind === 'pierceChance'`. */
  readonly chance?: number;
  /**
   * Per-mode or per-mod overrides (keyed by ShieldMode or future ModId, e.g. a future Judge `.500` conversion).
   * Note: generic armour-piercing ammo (`*Ap`, `d.armorPiercing`) is handled universally unless a weapon overrides it (Bodkin, Lance tap).
   */
  readonly mods?: Readonly<Partial<Record<ShieldMode | string, ShieldRuleOverride>>>;
}

export const SHIELD_WEAPON_RULES: Readonly<Record<WeaponId, ShieldWeaponRule>> = {
  // --- NOTHING (stopped, no strain, ever) ---
  smg: { kind: 'nothing' },
  gimlet: { kind: 'nothing', mods: { directBlast: { kind: 'shatterDirect' } } },
  harrow: { kind: 'nothing' },
  rivet: { kind: 'nothing' },
  shear: { kind: 'nothing' },
  tacker: { kind: 'nothing' },
  sprig: { kind: 'nothing' },
  autoraffica: { kind: 'nothing' },
  awl: { kind: 'nothing', mods: { awl50: { kind: 'pierce' } } },
  furrow: { kind: 'nothing' },
  stakegun: { kind: 'nothing' },
  // Judge: big revolver, but base rounds do NOTHING. Leave `mods` hook ready for a future `.500` conversion.
  judge: { kind: 'nothing', mods: {} },
  knife: { kind: 'nothing' },
  crowbar: { kind: 'nothing' },
  shovel: { kind: 'nothing' },
  fists: { kind: 'nothing' },
  baton: { kind: 'nothing' },

  // --- BYPASS ---
  kiln: { kind: 'bypass' },

  // --- PIERCE (goes through shield into man; shield stays intact) ---
  auger: { kind: 'pierce' },
  // Owner, 2026-12-31: "shredding through armor, destroying shields". One dart, and it goes on into him.
  sabot: { kind: 'shatterThrough' },
  autocannon: { kind: 'pierce' },
  bodkin: {
    kind: 'pierceChance',
    chance: SHIELD_TUNING.bodkinPierceChance,
    mods: { directBlast: { kind: 'shatterDirect' } },
  },

  // --- STRAIN (short-memory burst breaks it; spread-out fire never does) ---
  ultramag: { kind: 'strain', strain: SHIELD_TUNING.strain.ultramag },
  shotgun: { kind: 'strain', strain: SHIELD_TUNING.strain.shotgunPellet, perPellet: true },
  thresher: { kind: 'strain', strain: SHIELD_TUNING.strain.thresherPellet, perPellet: true },
  deuce: {
    kind: 'strain',
    strain: SHIELD_TUNING.strain.deucePellet,
    perPellet: true,
    mods: { quadBlast: { kind: 'shatter' } },
  },
  billhook: {
    kind: 'strain',
    strain: SHIELD_TUNING.strain.billhookPellet,
    perPellet: true,
    mods: { slug: { kind: 'strain', strain: SHIELD_TUNING.strain.billhookSlug } },
  },
  mattock: {
    kind: 'strain',
    strain: SHIELD_TUNING.strain.mattockPellet,
    perPellet: true,
    mods: {
      slug: { kind: 'shatterThrough' },
      poundFlechette: { kind: 'shatter' },
    },
  },
  piledriver: { kind: 'strain', strain: SHIELD_TUNING.strain.piledriver },
  buzzsaw: { kind: 'strain', strain: SHIELD_TUNING.strain.buzzsaw },
  metalstorm: {
    kind: 'nothing',
    mods: {
      msFast: { kind: 'strain', strain: SHIELD_TUNING.strain.metalstormFast },
      directBlast: { kind: 'shatterDirect' },
    },
  },
  flail: { kind: 'flail' },

  // --- SHATTER IN ONE HIT ---
  lance: {
    kind: 'nothing',
    mods: {
      lanceTap: { kind: 'nothing' },
      lanceFull: { kind: 'shatterThrough' },
    },
  },
  rocket: { kind: 'shatterDirect' },
  quiver: { kind: 'shatterDirect' },
  howitzer: { kind: 'shatterDirect' },
  mgl: { kind: 'shatterDirect' },
  satchel: { kind: 'shatterDirect' },

  // --- STANCE BREAK / SPECIAL ---
  autoclave: { kind: 'stanceBreak' },
  sword: { kind: 'swordSwing' },
  greatsword: { kind: 'swordSwing' },
  gaff: { kind: 'gaffPin' },
};

// ---------------------------------------------------------------------------------------------
// Geometry & resolution helpers
// ---------------------------------------------------------------------------------------------

export function shieldBlocksAngleAndRegion(
  yaw: number,
  dirX: number,
  dirY: number,
  dirZ: number,
  region?: GoreRegion,
): boolean {
  const len = Math.hypot(dirX, dirY, dirZ);
  if (len <= 1e-5) return false;
  const facing = (Math.sin(yaw) * dirX + Math.cos(yaw) * dirZ) / len;
  if (facing > SHIELD_TUNING.facingCos) return false;
  if (
    region === 'armR' || region === 'forearmR' || region === 'handR'
    || region?.startsWith('shin') || region?.startsWith('foot')
  ) {
    return false;
  }
  return true;
}

export type ResolvedShieldOutcome =
  | { readonly kind: 'bypass' }
  | { readonly kind: 'nothing' }
  | { readonly kind: 'pierce' }
  | { readonly kind: 'strain'; readonly amount: number }
  | { readonly kind: 'flail' }
  | { readonly kind: 'shatter' }
  | { readonly kind: 'shatterThrough' }
  | { readonly kind: 'stanceBreak'; readonly heavy: boolean }
  | { readonly kind: 'swordSwing' }
  | { readonly kind: 'gaffPin' };

const KICK_SHIELD_SOURCES = new Set([
  'kick', 'diveKick', 'sideKick', 'flyingKnee', 'legSweep', 'roundhouse', 'tornado', 'wallKick', 'backKick', 'groundKnee',
  'kickDash', 'kickVault', 'kickLedge', 'kickBoost', 'kickSide', 'kickAxe', 'kickSpin', 'kneeSolo', 'kickLift',
]);

const HEAVY_KICK_SOURCES = new Set([
  'diveKick', 'sideKick', 'tornado', 'wallKick', 'kickDash', 'kickVault', 'kickBoost', 'kickSpin',
]);

/** Maps a DamageInfo.source string (including melee variants like `sword_stab`) to its WeaponId when present. */
export function weaponIdOfSource(source: string): WeaponId | null {
  if (source in SHIELD_WEAPON_RULES) return source as WeaponId;
  if (source.startsWith('sword_')) return 'sword';
  if (source.startsWith('greatsword_')) return 'greatsword';
  if (source.startsWith('knife_')) return 'knife';
  if (source.startsWith('crowbar_')) return 'crowbar';
  if (source.startsWith('shovel_')) return 'shovel';
  if (source.startsWith('baton_')) return 'baton';
  return null;
}

/**
 * Resolves how a single hit interacts with an active frontal riot shield.
 * `rng` is called ONLY for probabilistic rules (Bodkin 20% pierce); pass `null` on co-op guests so only the host rolls.
 */
export function resolveShieldHit(d: DamageInfo, rng: (() => number) | null): ResolvedShieldOutcome {
  // 1. Kicks and Bellows punt always crack shield stance open (no arm damage, no strain, no shatter).
  if (KICK_SHIELD_SOURCES.has(d.source)) {
    return { kind: 'stanceBreak', heavy: HEAVY_KICK_SOURCES.has(d.source) };
  }
  if (d.source === 'autoclave') {
    return { kind: 'stanceBreak', heavy: true };
  }

  // 2. Full-charge Lance beam / giant ball vaporizes the shield even though beam ticks use DamageType 'fire'.
  if (d.shieldMode === 'lanceFull') {
    return { kind: 'shatterThrough' };
  }
  // Tap Lance rail / ball: explicitly NOTHING, even though tap rail sets `armorPiercing: true`.
  if (d.shieldMode === 'lanceTap') {
    return { kind: 'nothing' };
  }

  // 3. Kiln flamethrower / plain fire bypasses the shield as before.
  if (d.source === 'kiln' || (d.type === 'fire' && d.source !== 'lance')) {
    return { kind: 'bypass' };
  }

  // 4. Gaff harpoon: pierces through shield, kills him, pins shield + spear to his chest (no shatter).
  if (d.source === 'gaff') {
    return { kind: 'gaffPin' };
  }

  // 5. Direct-hit explosive (rocket, quiver, howitzer, mgl, satchel, 40mm, 20mm, tandem precursor) shatters in 1 hit.
  //    Splash explosions (anything with `d.reach !== undefined` or without `directBlast`) NEVER shatter or strain shields!
  if (d.shieldMode === 'directBlast' && d.reach === undefined) {
    return { kind: 'shatterThrough' };
  }
  // Legacy tandem precursor path (explicit armorPiercing explosive without reach): direct hit shatters.
  if (d.armorPiercing && d.type === 'explosive' && d.reach === undefined) {
    return { kind: 'shatterThrough' };
  }
  // Any area / splash explosion (nukes, airstrikes, grenades, rocket splash, barrel blasts, etc.) is STOPPED cleanly.
  if (d.type === 'explosive' || d.reach !== undefined) {
    return { kind: 'nothing' };
  }

  const wid = weaponIdOfSource(d.source);
  const rule = wid ? SHIELD_WEAPON_RULES[wid] : null;
  const modOverride = d.shieldMode && rule?.mods ? rule.mods[d.shieldMode] : undefined;

  // 6. Bodkin flechette rifle: MUST be checked before generic `d.armorPiercing` because base Bodkin sets `armorPiercing: true`.
  //    No strain; 20% per-round chance to pierce into the man (rolled on host only).
  if (wid === 'bodkin' && !modOverride) {
    if (rng && rng() < (rule?.chance ?? SHIELD_TUNING.bodkinPierceChance)) return { kind: 'pierce' };
    return { kind: 'nothing' };
  }

  // The Sabot's dart is armour-piercing too, and does more than pass: read before the general rule.
  if (wid === 'sabot') return { kind: 'shatterThrough' };

  // 7. Generic armour-piercing rounds (`*Ap`, `*Api`, `d.armorPiercing`, Awl .50, Sabot, Auger, Autocannon):
  //    pierce shield into man; shield stays intact.
  if (d.armorPiercing || d.load === 'ap' || d.load === 'api' || modOverride?.kind === 'pierce' || rule?.kind === 'pierce') {
    return { kind: 'pierce' };
  }

  if (!rule) return { kind: 'nothing' };

  const activeKind = modOverride?.kind ?? rule.kind;
  switch (activeKind) {
    case 'bypass':
      return { kind: 'bypass' };
    case 'nothing':
    case 'shatterDirect':
      return { kind: 'nothing' };
    case 'pierceChance':
      if (rng && rng() < (modOverride?.chance ?? rule.chance ?? 0)) return { kind: 'pierce' };
      return { kind: 'nothing' };
    case 'shatter':
      return { kind: 'shatter' };
    case 'shatterThrough':
      return { kind: 'shatterThrough' };
    case 'flail':
      return { kind: 'flail' };
    case 'stanceBreak':
      return { kind: 'stanceBreak', heavy: true };
    case 'swordSwing':
      return { kind: 'swordSwing' };
    case 'gaffPin':
      return { kind: 'gaffPin' };
    case 'strain': {
      // Non-lethal shotgun loads (Mattock rubber bullets & flash shells) do NOTHING on shields.
      if (d.load === 'rubber' || d.load === 'flash') return { kind: 'nothing' };
      let amount = modOverride?.strain ?? rule.strain ?? 0;
      if (!modOverride && rule.perPellet && d.load === 'flechette') {
        amount *= SHIELD_TUNING.flechettePelletScale;
      }
      return amount > 0 ? { kind: 'strain', amount } : { kind: 'nothing' };
    }
  }
}
