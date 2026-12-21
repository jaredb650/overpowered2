/**
 * ARBITRATION (PVP) loadouts: what a player may spawn with, the five presets, and where they are kept
 * (docs/proposals/pvp.md section 3).
 *
 * Everything that reaches the game from outside (a guest's LOADOUT_SET on the wire, a saved loadout in localStorage) goes
 * through `validateLoadout`, which never throws: it returns a loadout that is legal and the list of what it had to change.
 * The server runs the same function, so a client cannot spawn with anything the rules below refuse.
 *
 * The owner's rules, which this file is the one place for:
 *   - Mods are unlimited. A starter gun takes every mod that fits it at once. The only thing refused is a second mod in a
 *     slot that holds one (`ModDef.slot`, src/weapons/mods.ts): a red dot and an ACOG, AP and HP rounds. The first one named
 *     stays. There is no count, no budget, no cap.
 *   - No slow motion. The Focus brain chip is refused and Sonar is given in its place.
 *   - The Flail is a rifle here, picked in the loadout, never found on the map.
 *
 * Pure: no three.js, no DOM beyond localStorage, which may be missing (Node, a private window).
 */
import type { ModId, WeaponId } from '../core/gameplay';
import { ALL_SINGLE_SLOTS, defaultLoadout as defaultFrame, normalizeLoadout as normalizeFrame, type FrameLoadout } from '../frame/loadout';
import { IMPLANTS, type ImplantClass } from '../progression/implants';
import { WEAPONS } from '../weapons/data';
import { MODS, modsClash } from '../weapons/mods';
import { PVP_BRAIN_CHIPS, PVP_STREAKS, isPvpImplant } from './balance';
import type {
  PvpBrainChipId, PvpImplantId, PvpLoadout, PvpMeleeId, PvpPistolId, PvpRifleId, PvpShotgunId, PvpStarterWeaponId, PvpStreakId, PvpStreakTier,
} from './types';

// ---------------------------------------------------------------------------------------------
// What may be picked
// ---------------------------------------------------------------------------------------------

/** Key 1. The Flail is a starter rifle (owner's decision), not a pickup. */
export const PVP_RIFLES = ['smg', 'gimlet', 'harrow', 'shear', 'bodkin', 'flail'] as const satisfies readonly PvpRifleId[];
/** Key 2. */
export const PVP_SHOTGUNS = ['shotgun', 'thresher', 'deuce', 'billhook'] as const satisfies readonly PvpShotgunId[];
/** Key 3. */
export const PVP_PISTOLS = ['rivet', 'judge', 'ultramag', 'autoraffica', 'tacker', 'sprig'] as const satisfies readonly PvpPistolId[];
export const PVP_STARTER_WEAPONS: readonly PvpStarterWeaponId[] = [...PVP_RIFLES, ...PVP_SHOTGUNS, ...PVP_PISTOLS];
/** Key 4 draws the preferred weapon, then cycles the whole family, including the four optional campaign weapons. */
export const PVP_ISSUED_MELEE = 'sword' as const satisfies WeaponId;
export const PVP_MELEE: readonly PvpMeleeId[] = ['sword', 'fists', 'greatsword', 'knife', 'baton', 'crowbar', 'shovel'];
export const isPvpMelee = (id: unknown): id is PvpMeleeId => (PVP_MELEE as readonly unknown[]).includes(id);

export function drawMelee(current: WeaponId, preferred: PvpMeleeId): PvpMeleeId {
  return isPvpMelee(current) ? PVP_MELEE[(PVP_MELEE.indexOf(current) + 1) % PVP_MELEE.length]! : preferred;
}

export const PVP_MAX_IMPLANTS = 2;
export const PVP_MAX_PRESETS = 5;
export const PVP_NAME_MAX = 24;
export const PVP_DEFAULT_BRAIN_CHIP: PvpBrainChipId = 'sonar';

/** A loadout's streaks are one of each rung, in this order. */
export const PVP_STREAK_TIERS: readonly PvpStreakTier[] = ['low', 'mid', 'high'];
export const PVP_DEFAULT_STREAKS: Readonly<Record<PvpStreakTier, PvpStreakId>> = { low: 'recon_drone', mid: 'airstrike', high: 'orbital_lance' };

/**
 * Anything that slows time, by the ids the rest of the game knows it by. None of them is an implant today (SLOWMO is a core
 * perk, Time Warp a capsule, Focus a brain chip); naming them here means one that becomes fittable later is refused in PVP
 * with no further change.
 */
export const PVP_SLOWMO_IDS: readonly string[] = ['slowmo', 'timeWarp', 'focus'];

/**
 * How many raw entries of a mod list are read. Not a cap on mods: a gun has far fewer than this that fit it, and every one
 * of them is accepted. It only bounds the work a hostile list on the wire can cause.
 */
const MOD_SCAN_LIMIT = 512;

export const isPvpRifle = (id: unknown): id is PvpRifleId => (PVP_RIFLES as readonly unknown[]).includes(id);
export const isPvpShotgun = (id: unknown): id is PvpShotgunId => (PVP_SHOTGUNS as readonly unknown[]).includes(id);
export const isPvpPistol = (id: unknown): id is PvpPistolId => (PVP_PISTOLS as readonly unknown[]).includes(id);
export const isPvpBrainChip = (id: unknown): id is PvpBrainChipId => typeof id === 'string' && Object.hasOwn(PVP_BRAIN_CHIPS, id);
export const isPvpStreak = (id: unknown): id is PvpStreakId => typeof id === 'string' && Object.hasOwn(PVP_STREAKS, id);
/** Never true for a starter: the pickup list and the starter pools share nothing. */
export const isPvpStarter = (id: unknown): id is PvpStarterWeaponId => (PVP_STARTER_WEAPONS as readonly unknown[]).includes(id);

const isMod = (id: unknown): id is ModId => typeof id === 'string' && Object.hasOwn(MODS, id);
const isWeapon = (id: unknown): id is WeaponId => typeof id === 'string' && Object.hasOwn(WEAPONS, id);
const show = (v: unknown): string => (typeof v === 'string' ? `'${v.slice(0, 40)}'` : typeof v);

// ---------------------------------------------------------------------------------------------
// Mods: unlimited, same-slot exclusion only
// ---------------------------------------------------------------------------------------------

export interface ModCheck {
  /** The mods that stay, in the order they were named. */
  mods: ModId[];
  issues: string[];
}

/** Every mod made for this gun, in the table's order. */
/** Mods PvP never offers: the SPRIG's Auto Sear (a meme upgrade with a cone; docs/proposals/sprig.md) stays out of PvP. */
export const PVP_BANNED_MODS: ReadonlySet<ModId> = new Set<ModId>(['sprigSear']);

export function modsFor(weaponId: WeaponId): ModId[] {
  return (Object.keys(MODS) as ModId[]).filter(m => MODS[m].weapon === weaponId && !PVP_BANNED_MODS.has(m));
}

/**
 * The mods of `modIds` this gun can wear together. Any number: there is no cap and no budget. A mod is dropped only if it
 * does not exist, was made for another gun, is named twice, or shares a slot with one already kept (the first named wins).
 * The same list always gives the same answer.
 */
export function validateWeaponMods(weaponId: unknown, modIds: unknown): ModCheck {
  const mods: ModId[] = [];
  const issues: string[] = [];
  if (!isWeapon(weaponId)) return { mods, issues: [`Unknown weapon ${show(weaponId)}: its mods were removed.`] };
  if (modIds === undefined || modIds === null) return { mods, issues };
  if (!Array.isArray(modIds)) return { mods, issues: [`${WEAPONS[weaponId].name}: the mod list was not a list.`] };
  const gun = WEAPONS[weaponId].name;
  const seen = new Set<ModId>();
  if (modIds.length > MOD_SCAN_LIMIT) issues.push(`${gun}: only the first ${MOD_SCAN_LIMIT} entries of the mod list were read.`);
  for (const raw of modIds.slice(0, MOD_SCAN_LIMIT) as unknown[]) {
    if (!isMod(raw)) {
      issues.push(`${gun}: ${show(raw)} is not a mod.`);
      continue;
    }
    if (PVP_BANNED_MODS.has(raw)) {
      issues.push(`${gun}: ${MODS[raw].name} (${raw}) is not allowed in PvP.`);
      continue;
    }
    const mod = MODS[raw];
    if (mod.weapon !== weaponId) {
      issues.push(`${gun}: ${mod.name} (${raw}) fits the ${WEAPONS[mod.weapon].name}, not this gun.`);
      continue;
    }
    if (seen.has(raw)) {
      issues.push(`${gun}: ${mod.name} (${raw}) was listed twice.`);
      continue;
    }
    const holder = mods.find(m => modsClash(m, raw));
    if (holder) {
      issues.push(MODS[holder].slot === mod.slot
        ? `${gun}: ${mod.name} (${raw}) and ${MODS[holder].name} (${holder}) share the ${mod.slot} slot. ${MODS[holder].name} stays.`
        : `${gun}: ${mod.name} (${raw}) and ${MODS[holder].name} (${holder}) cannot be fitted together. ${MODS[holder].name} stays.`);
      continue;
    }
    seen.add(raw);
    mods.push(raw);
  }
  return { mods, issues };
}

/** The first mod named that clashes with `mod` on this list (its slot, or one it shuts: `modsClash`), or null. For a picker's "replaces" line. */
export function modConflict(fitted: readonly ModId[], mod: ModId): ModId | null {
  return fitted.find(m => modsClash(m, mod)) ?? null;
}

// ---------------------------------------------------------------------------------------------
// Implants, brain chip, streaks
// ---------------------------------------------------------------------------------------------

export interface ImplantCheck {
  implants: [PvpImplantId?, PvpImplantId?];
  issues: string[];
}

/** At most two implants, one a class (gun, kill, move). Anything that slows time is refused. The first named of a class stays. */
export function validateImplants(implantIds: unknown): ImplantCheck {
  const kept: PvpImplantId[] = [];
  const issues: string[] = [];
  if (implantIds === undefined || implantIds === null) return { implants: [], issues };
  if (!Array.isArray(implantIds)) return { implants: [], issues: ['The implant list was not a list.'] };
  const classes = new Set<ImplantClass>();
  for (const raw of implantIds.slice(0, 32) as unknown[]) {
    if (raw === undefined || raw === null) continue;
    if (typeof raw === 'string' && PVP_SLOWMO_IDS.includes(raw)) {
      issues.push(`${show(raw)} slows time, and nothing slows time in PVP.`);
      continue;
    }
    if (typeof raw !== 'string' || !isPvpImplant(raw)) {
      issues.push(`${show(raw)} is not an implant.`);
      continue;
    }
    if (kept.includes(raw)) {
      issues.push(`Implant ${raw} was listed twice.`);
      continue;
    }
    const cls = IMPLANTS[raw].class;
    if (classes.has(cls)) {
      issues.push(`Implant ${raw} is a second ${cls} implant: one of each class.`);
      continue;
    }
    if (kept.length >= PVP_MAX_IMPLANTS) {
      issues.push(`Implant ${raw} is over the limit of ${PVP_MAX_IMPLANTS}.`);
      continue;
    }
    classes.add(cls);
    kept.push(raw);
  }
  return { implants: kept as [PvpImplantId?, PvpImplantId?], issues };
}

export interface BrainChipCheck {
  brainChip: PvpBrainChipId;
  issues: string[];
}

/** Sonar, Thermal, Gun Kata or Signal Jammer. Focus is slow motion: it is refused, and Sonar is fitted in its place. */
export function validateBrainChip(chip: unknown): BrainChipCheck {
  if (isPvpBrainChip(chip)) return { brainChip: chip, issues: [] };
  if (chip === 'focus') {
    return { brainChip: PVP_DEFAULT_BRAIN_CHIP, issues: ['The Focus brain chip slows time, and nothing slows time in PVP. The Sonar brain chip was fitted instead.'] };
  }
  if (chip === undefined || chip === null) return { brainChip: PVP_DEFAULT_BRAIN_CHIP, issues: [] };
  return { brainChip: PVP_DEFAULT_BRAIN_CHIP, issues: [`${show(chip)} is not a PVP brain chip. The Sonar brain chip was fitted instead.`] };
}

export interface StreakCheck {
  streaks: [PvpStreakId, PvpStreakId, PvpStreakId];
  issues: string[];
}

/** Three streaks, one of each rung, returned as [low, mid, high]. The first named of a rung stays; an empty rung gets its default. */
export function validateStreaks(streakIds: unknown): StreakCheck {
  const issues: string[] = [];
  const picked: Partial<Record<PvpStreakTier, PvpStreakId>> = {};
  if (streakIds !== undefined && streakIds !== null && !Array.isArray(streakIds)) issues.push('The streak list was not a list.');
  for (const raw of (Array.isArray(streakIds) ? streakIds.slice(0, 32) : []) as unknown[]) {
    if (!isPvpStreak(raw)) {
      issues.push(`${show(raw)} is not a streak.`);
      continue;
    }
    const tier = PVP_STREAKS[raw].tier;
    if (picked[tier] === raw) issues.push(`Streak ${raw} was listed twice.`);
    else if (picked[tier]) issues.push(`Streak ${raw} is a second ${tier} streak: one of each rung. ${picked[tier]} stays.`);
    else picked[tier] = raw;
  }
  if (Array.isArray(streakIds)) {
    for (const tier of PVP_STREAK_TIERS) if (!picked[tier]) issues.push(`No ${tier} streak was picked: ${PVP_DEFAULT_STREAKS[tier]} was fitted.`);
  }
  return {
    streaks: [picked.low ?? PVP_DEFAULT_STREAKS.low, picked.mid ?? PVP_DEFAULT_STREAKS.mid, picked.high ?? PVP_DEFAULT_STREAKS.high],
    issues,
  };
}

// ---------------------------------------------------------------------------------------------
// The whole loadout
// ---------------------------------------------------------------------------------------------

export interface LoadoutCheck {
  loadout: PvpLoadout;
  /** One plain sentence for everything that was changed. Empty: the loadout was legal as given. */
  issues: string[];
}

/** A name a scoreboard can show: one line, no control characters, at most `PVP_NAME_MAX` long. */
function cleanName(raw: unknown, fallback: string): string {
  if (typeof raw !== 'string') return fallback;
  const name = raw.replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, PVP_NAME_MAX).trim();
  return name || fallback;
}

function pick<T extends string>(raw: unknown, ok: (id: unknown) => id is T, fallback: T, what: string, issues: string[]): T {
  if (ok(raw)) return raw;
  if (raw !== undefined && raw !== null) issues.push(`${show(raw)} is not a PVP ${what}: the ${WEAPONS[fallback as WeaponId].name} was issued.`);
  return fallback;
}

/** Did making the Frame buildable change anything the player asked for? `raw` is whatever arrived. */
function frameChanged(built: FrameLoadout, raw: unknown): boolean {
  if (!raw || typeof raw !== 'object') return true;
  const r = raw as Partial<Record<keyof FrameLoadout, unknown>>;
  if (ALL_SINGLE_SLOTS.some(slot => r[slot] !== built[slot])) return true;
  if (!Array.isArray(r.shoulders) || r.shoulders.length !== built.shoulders.length) return true;
  if (built.shoulders.some((part, i) => part !== (r.shoulders as unknown[])[i])) return true;
  return JSON.stringify(built.customPaint ?? null) !== JSON.stringify(r.customPaint ?? null);
}

/** The loadout a player has before choosing anything: the first preset. */
export function defaultPvpLoadout(): PvpLoadout {
  return clonePvpLoadout(PVP_PRESETS[0]!);
}

export function clonePvpLoadout(l: PvpLoadout): PvpLoadout {
  return {
    ...l,
    rifleMods: [...l.rifleMods], shotgunMods: [...l.shotgunMods], pistolMods: [...l.pistolMods],
    implants: [...l.implants] as [PvpImplantId?, PvpImplantId?],
    streaks: [...l.streaks] as [PvpStreakId, PvpStreakId, PvpStreakId],
    frameLoadout: { ...l.frameLoadout, shoulders: [...l.frameLoadout.shoulders], ...(l.frameLoadout.customPaint ? { customPaint: { ...l.frameLoadout.customPaint } } : {}) },
  };
}

/**
 * Anything at all made into a loadout that may spawn, with every change it took listed. Never throws. A field that is
 * missing takes its default quietly; a field that is present and wrong takes its default and says so.
 */
export function validateLoadout(raw: unknown): LoadoutCheck {
  const issues: string[] = [];
  if (raw === undefined || raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return { loadout: defaultPvpLoadout(), issues: ['The loadout could not be read: the default was issued.'] };
  }
  const r = raw as Partial<Record<keyof PvpLoadout, unknown>>;
  const rifle = pick(r.rifle, isPvpRifle, PVP_RIFLES[0], 'rifle', issues);
  const shotgun = pick(r.shotgun, isPvpShotgun, PVP_SHOTGUNS[0], 'shotgun', issues);
  const pistol = pick(r.pistol, isPvpPistol, PVP_PISTOLS[0], 'pistol', issues);
  // A gun that was replaced had its mods chosen for another gun: they do not carry over.
  const modsOf = (gun: PvpStarterWeaponId, given: unknown, kept: boolean): ModId[] => {
    if (!kept) return [];
    const check = validateWeaponMods(gun, given);
    issues.push(...check.issues);
    return check.mods;
  };
  const implants = validateImplants(r.implants);
  const chip = validateBrainChip(r.brainChip);
  const streaks = validateStreaks(r.streaks);
  issues.push(...implants.issues, ...chip.issues, ...streaks.issues);
  let frameLoadout: FrameLoadout;
  try {
    frameLoadout = normalizeFrame(r.frameLoadout);
    if (r.frameLoadout !== undefined && r.frameLoadout !== null && frameChanged(frameLoadout, r.frameLoadout)) {
      issues.push('The Distraint Frame loadout had parts that do not fit: the default part took each one\'s place.');
    }
  } catch {
    frameLoadout = defaultFrame();
    issues.push('The Distraint Frame loadout could not be read: the default Frame was issued.');
  }
  return {
    loadout: {
      name: cleanName(r.name, 'Loadout'),
      melee: pick(r.melee, isPvpMelee, PVP_ISSUED_MELEE, 'melee', issues),
      rifle, rifleMods: modsOf(rifle, r.rifleMods, rifle === r.rifle),
      shotgun, shotgunMods: modsOf(shotgun, r.shotgunMods, shotgun === r.shotgun),
      pistol, pistolMods: modsOf(pistol, r.pistolMods, pistol === r.pistol),
      implants: implants.implants,
      brainChip: chip.brainChip,
      streaks: streaks.streaks,
      frameLoadout,
    },
    issues,
  };
}

/** Every weapon a loadout puts in the hands, the preferred melee weapon first in its family. */
export function loadoutWeapons(l: PvpLoadout): WeaponId[] {
  return [l.rifle, l.shotgun, l.pistol, l.melee, ...PVP_MELEE.filter(id => id !== l.melee)];
}

/** Every mod a loadout fits, for `Weapons.fitMod` and for the other players' view of the guns. */
export function loadoutMods(l: PvpLoadout): ModId[] {
  return [...l.rifleMods, ...l.shotgunMods, ...l.pistolMods];
}

// ---------------------------------------------------------------------------------------------
// The five presets
// ---------------------------------------------------------------------------------------------

/**
 * Five ready loadouts, each a different rifle and a different way to play, each with every slot of its guns filled: the
 * mod lists are long on purpose, since nothing limits them.
 */
export const PVP_PRESETS: readonly PvpLoadout[] = [
  {
    // In first: a taped, suppressed SMG, four barrels for the doorway, and a compensated hand cannon.
    name: 'Breacher',
    melee: PVP_ISSUED_MELEE,
    rifle: 'smg', rifleMods: ['suppressor', 'smgMag', 'smgTape', 'smgStock', 'smgHp', 'smgLight'],
    shotgun: 'deuce', shotgunMods: ['deuceQuad', 'deuceLong', 'deuceLoader', 'deuceDot', 'deuceFlechette', 'deuceLight', 'deuceLam'],
    pistol: 'ultramag', pistolMods: ['ultramagComp', 'ultramagMag', 'ultramagLam', 'ultramagDot', 'ultramagPlusP', 'ultramagLight', 'ultramagMagwell'],
    implants: ['bloodthirst', 'butcher'],
    brainChip: 'sonar',
    streaks: ['procurement_pod', 'airstrike', 'orbital_lance'],
    frameLoadout: {
      leftArm: 'bunkerL', rightArm: 'shotgunR', shoulders: ['shoulderGatling', 'twinGrenade', 'pointDefence'],
      legs: 'legsWheels', cockpit: 'cockpitOpen', head: 'headCyclops', engine: 'engineAssault', expansion: 'expTerminal', paint: 'paintRust',
    },
  },
  {
    // Unseen and overhead: tungsten darts, slugs, a silenced pistol, a Jump Jet, and the Signal Jammer brain chip.
    name: 'Wraith',
    melee: PVP_ISSUED_MELEE,
    rifle: 'bodkin', rifleMods: ['bodkinMag', 'bodkinAuto', 'bodkinTungsten', 'bodkinLam', 'bodkinMagwell'],
    shotgun: 'billhook', shotgunMods: ['billhookDot', 'billhookLam', 'billhookTube', 'billhookSlug'],
    pistol: 'rivet', pistolMods: ['rivetCan', 'rivetDot', 'rivetLam', 'rivetMag', 'rivetMagwell', 'rivetHp'],
    implants: ['jumpJet', 'chainReaction'],
    brainChip: 'jammer',
    streaks: ['recon_drone', 'warthog', 'ac130'],
    frameLoadout: {
      leftArm: 'swordL', rightArm: 'shieldR', shoulders: ['laserOrbit', 'arcNeedle'],
      legs: 'legsSprinter', cockpit: 'chassisKestrel', head: 'headDuelist', engine: 'engineBlink', expansion: 'expNova', paint: 'paintStealth',
    },
  },
  {
    // The long lane: an ACOG and AP on the Harrow, a choked pump for whoever gets close, and the long-barrelled Judge.
    name: 'Marksman',
    melee: PVP_ISSUED_MELEE,
    rifle: 'harrow', rifleMods: ['harrowAcog', 'harrowAp', 'harrowBrake', 'harrowMag', 'harrowLam', 'harrowMagwell', 'harrowLight'],
    shotgun: 'shotgun', shotgunMods: ['shotgunChoke', 'shotgunBolt', 'shotgunCan', 'shotgunDot', 'shotgunLam', 'shotgunLight'],
    pistol: 'judge', pistolMods: ['judgeLong', 'judgeComp', 'judgeHammer', 'judgeGrip', 'judgePlusP', 'judgeLight'],
    implants: ['hellfire', 'chainStorm'],
    brainChip: 'thermal',
    streaks: ['sentry', 'airstrike', 'orbital_lance'],
    frameLoadout: {
      leftArm: 'plasmaL', rightArm: 'railR', shoulders: ['plasmaMissiles', 'arcNeedle'],
      legs: 'legsAeroQuad', cockpit: 'chassisValkyrie', head: 'headStealth', engine: 'engineRedline', expansion: 'expDome', paint: 'paintArctic',
    },
  },
  {
    // The all-rounder at a run: a short Gimlet with the launcher, dragon's breath, and two machine pistols for Gun Kata.
    name: 'Vanguard',
    melee: PVP_ISSUED_MELEE,
    rifle: 'gimlet', rifleMods: ['gimletHolo', 'gimletCan', 'gimletGl', 'gimletShort', 'gimletPlusP', 'gimletLam', 'gimletLight', 'gimletMagwell'],
    shotgun: 'thresher', shotgunMods: ['thresherDot', 'thresherDragon', 'thresherLam', 'thresherLight'],
    pistol: 'autoraffica', pistolMods: ['autorafficaAkimbo', 'autorafficaMag', 'autorafficaHp', 'autorafficaLight'],
    implants: ['overdrive', 'butcher'],
    brainChip: 'kata',
    streaks: ['recon_drone', 'distraint_drop', 'tactical_nuke'],
    frameLoadout: {
      leftArm: 'rotaryL', rightArm: 'cannonR', shoulders: ['pod6'],
      legs: 'legsStandard', cockpit: 'cockpitStandard', head: 'headStandard', engine: 'engineStandard', expansion: 'expSmoke', paint: 'paintCobalt',
    },
  },
  {
    // Holds the lane: a belt of 200 behind a heavy barrel, a sawed-off, and a pistol fired from behind a riot shield.
    name: 'Armored',
    melee: PVP_ISSUED_MELEE,
    rifle: 'flail', rifleMods: ['flailHolo', 'flailBox', 'flailHeavy', 'flailBolt', 'flailStock', 'flailApi', 'flailLam'],
    shotgun: 'shotgun', shotgunMods: ['shotgunSawedOff', 'shotgunFlechette', 'shotgunBolt', 'shotgunLight'],
    pistol: 'ultramag', pistolMods: ['ultramagShield', 'ultramagCan', 'ultramagAp', 'ultramagMag', 'ultramagLight'],
    implants: ['berserk', 'skyfall'],
    brainChip: 'sonar',
    streaks: ['sentry', 'distraint_drop', 'ac130'],
    frameLoadout: {
      leftArm: 'grenadeL', rightArm: 'flamerR', shoulders: ['twinGrenade', 'mortarRack'],
      legs: 'legsTreads', cockpit: 'chassisBastion', head: 'headBunker', engine: 'engineDiesel', expansion: 'expAegis', paint: 'paintHazard',
    },
  },
];

// ---------------------------------------------------------------------------------------------
// Kept between sessions
// ---------------------------------------------------------------------------------------------

export const PVP_LOADOUT_KEY = 'op2.pvp.loadout.v1';
export const PVP_PRESETS_KEY = 'op2.pvp.presets.v1';

type Store = Pick<Storage, 'getItem' | 'setItem'>;
/** The browser's storage, or null where there is none (Node, the server) or it is blocked. */
const store = (): Store | null => {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
};

/** Saves the loadout the player spawns with. False if it could not be stored: it then lasts until the page closes. */
export function saveLoadout(loadout: PvpLoadout, s: Store | null = store()): boolean {
  try {
    if (!s) return false;
    s.setItem(PVP_LOADOUT_KEY, JSON.stringify(validateLoadout(loadout).loadout));
    return true;
  } catch {
    return false;
  }
}

/** The loadout this browser chose last, made legal, or the default. Missing or broken storage is the default, never an error. */
export function loadLoadout(s: Store | null = store()): PvpLoadout {
  try {
    const raw = s?.getItem(PVP_LOADOUT_KEY);
    return raw ? validateLoadout(JSON.parse(raw)).loadout : defaultPvpLoadout();
  } catch {
    return defaultPvpLoadout();
  }
}

/** Saves the player's presets: the first `PVP_MAX_PRESETS` of them. False if they could not be stored. */
export function savePresets(presets: readonly PvpLoadout[], s: Store | null = store()): boolean {
  try {
    if (!s) return false;
    s.setItem(PVP_PRESETS_KEY, JSON.stringify(presets.slice(0, PVP_MAX_PRESETS).map(p => validateLoadout(p).loadout)));
    return true;
  } catch {
    return false;
  }
}

/** The player's five presets, each made legal. A slot that was never saved, or cannot be read, is the game's own preset. */
export function loadPresets(s: Store | null = store()): PvpLoadout[] {
  let saved: unknown[] = [];
  try {
    const raw = s?.getItem(PVP_PRESETS_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (Array.isArray(parsed)) saved = parsed;
  } catch {
    saved = [];
  }
  return PVP_PRESETS.map((preset, i) => {
    const given = saved[i];
    return given && typeof given === 'object' && !Array.isArray(given) ? validateLoadout(given).loadout : clonePvpLoadout(preset);
  });
}
