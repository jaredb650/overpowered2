/**
 * The regular troops' subtypes and what each one wears (docs/notes/troop-variants.md). Pure data: no three.js.
 *
 * Colour is the family and one big shape is the subtype. `body` is the archetype underneath, `gun` and `head` are baked props on
 * its sockets, `worn` are pieces on a bone. Rank is a separate, quiet layer over any of them (`rankLook`).
 */
import type { ArchetypeDef } from '../archetypes';
import { HumanoidBone as B } from '../rig';

export type VariantFamily = 'trooper' | 'gunner' | 'brute' | 'rocketeer' | 'sniper';
export type VariantId =
  | 'rifleman' | 'heavyRifleman' | 'machineGunner' | 'lightGrenadier' | 'runner'
  | 'pump' | 'doubleBarrel' | 'slugGunner' | 'drumGunner'
  | 'minigunner' | 'gunShieldBrute' | 'cannonBrute'
  | 'rocketMan' | 'heavyGrenadier' | 'smokeMan' | 'flasher'
  | 'combatMedic' | 'ultraGrenadier' | 'ultraCannon'
  | 'sniperSpotter' | 'deadeye' | 'heavySniper';

export interface Worn { readonly model: string; readonly bone: number }

export interface VariantLook {
  readonly name: string;
  readonly family: VariantFamily;
  readonly body: string;
  readonly gun: string;
  readonly head: string | null;
  readonly stance: ArchetypeDef['stance'];
  readonly worn: readonly Worn[];
  /** Rides on the gun and not on a bone: the Gun-Shield Brute's wall. */
  readonly onGun?: string;
  /** Carries this on the `back` socket. */
  readonly back?: string;
}

const on = (bone: number, model: string): Worn => ({ bone, model });

const HEAVY: readonly Worn[] = [
  on(B.chest, 'heavyChest'),
  on(B.upperArmL, 'heavyShoulderL'), on(B.upperArmR, 'heavyShoulderR'),
  on(B.foreArmL, 'heavyForearmL'), on(B.foreArmR, 'heavyForearmR'),
  on(B.thighL, 'heavyThighL'), on(B.thighR, 'heavyThighR'),
  on(B.shinL, 'heavyShinL'), on(B.shinR, 'heavyShinR'),
];

const BOMB: readonly Worn[] = [
  on(B.chest, 'bombPlate'), on(B.upperArmL, 'bombShoulderL'), on(B.upperArmR, 'bombShoulderR'), on(B.thighL, 'bombThighL'), on(B.thighR, 'bombThighR'),
];

const SPOTTER: readonly Worn[] = [
  on(B.chest, 'spotterChest'), on(B.chest, 'spotterPack'),
  on(B.upperArmL, 'spotterShoulderL'), on(B.upperArmR, 'spotterShoulderR'),
  on(B.thighL, 'spotterThighL'), on(B.thighR, 'spotterThighR'),
  on(B.shinL, 'spotterShinL'), on(B.shinR, 'spotterShinR'),
];

export const VARIANTS: Record<VariantId, VariantLook> = {
  rifleman: { name: 'Trooper', family: 'trooper', body: 'trooper', gun: 'troopRifle', head: 'trooperHelmet', stance: 'rifle', worn: [] },
  heavyRifleman: { name: 'Heavy Rifleman', family: 'trooper', body: 'trooperLight', gun: 'heavyRifle', head: 'heavyHelmet', stance: 'rifle', worn: HEAVY },
  machineGunner: { name: 'Machine Gunner', family: 'trooper', body: 'trooper', gun: 'troopBelt', head: 'coveredHelmet', stance: 'rifle', worn: [on(B.chest, 'beltsWorn'), on(B.hips, 'beltBox')] },
  lightGrenadier: { name: 'Light Grenadier', family: 'trooper', body: 'trooper', gun: 'troopRifleGl', head: 'plainHelmet', stance: 'rifle', worn: [on(B.chest, 'shellBelt')] },
  runner: { name: 'Runner', family: 'trooper', body: 'trooperLight', gun: 'smg', head: 'runnerGoggles', stance: 'rifle', worn: [] },

  pump: { name: 'Shotgunner', family: 'gunner', body: 'gunner', gun: 'shotgun', head: 'gunnerHelmet', stance: 'rifle', worn: [] },
  doubleBarrel: { name: 'Double-Barrel', family: 'gunner', body: 'gunnerLight', gun: 'doubleBarrel', head: 'facePlate', stance: 'rifle', worn: [] },
  slugGunner: { name: 'Slug Gunner', family: 'gunner', body: 'gunner', gun: 'slugGun', head: 'gunnerHelmet', stance: 'rifle', worn: [on(B.chest, 'apronChest'), on(B.hips, 'apronHips')] },
  drumGunner: {
    name: 'Drum Gunner', family: 'gunner', body: 'gunner', gun: 'drumGun', head: 'drumHelmet', stance: 'rifle',
    worn: [on(B.chest, 'drumChest'), on(B.upperArmL, 'drumShoulderL'), on(B.upperArmR, 'drumShoulderR')],
  },

  minigunner: { name: 'Brute', family: 'brute', body: 'brute', gun: 'minigun', head: null, stance: 'heavy', worn: [] },
  gunShieldBrute: { name: 'Gun-Shield Brute', family: 'brute', body: 'brute', gun: 'minigun', head: null, stance: 'heavy', worn: [], onGun: 'gunShield' },
  cannonBrute: { name: 'Cannon Brute', family: 'brute', body: 'brute', gun: 'bruteCannon', head: null, stance: 'heavy', worn: [on(B.chest, 'shellRack')] },

  rocketMan: { name: 'Rocketeer', family: 'rocketeer', body: 'rocketeer', gun: 'launcher', head: 'rocketeerHelmet', stance: 'shoulder', worn: [], back: 'rocketPack' },
  heavyGrenadier: { name: 'Heavy Grenadier', family: 'rocketeer', body: 'rocketeer', gun: 'drumLauncher', head: 'blastHelmet', stance: 'rifle', worn: [on(B.chest, 'shellBeltHeavy'), on(B.chest, 'shellCross')] },
  smokeMan: { name: 'Smoke Man', family: 'rocketeer', body: 'rocketeer', gun: 'smokeLauncher', head: 'smokeHood', stance: 'rifle', worn: [on(B.chest, 'smokeRack')] },
  flasher: { name: 'Flasher', family: 'rocketeer', body: 'rocketeer', gun: 'flashGun', head: 'flashHelmet', stance: 'rifle', worn: [on(B.chest, 'flashRig')] },

  combatMedic: {
    name: 'Combat Medic', family: 'trooper', body: 'trooper', gun: 'smg', head: 'medicHelmet', stance: 'rifle',
    worn: [on(B.chest, 'medicPack'), on(B.upperArmL, 'medicArm'), on(B.hips, 'medicHips')],
  },
  // One man with either of two guns. His suit is his body; the plates over it are his armour.
  ultraGrenadier: { name: 'Ultra Heavy Grenadier', family: 'rocketeer', body: 'bombSuit', gun: 'drumLauncher', head: null, stance: 'rifle', worn: BOMB },
  ultraCannon: { name: 'Ultra Heavy Grenadier', family: 'rocketeer', body: 'bombSuit', gun: 'bruteCannon', head: null, stance: 'heavy', worn: BOMB },
  // The sniper's colours, not the troopers': olive drab with a violet eye. One big shape: the periscope and its tripod on his back.
  sniperSpotter: { name: 'Spotter', family: 'trooper', body: 'spotterBody', gun: 'spotterRifle', head: 'spotterHelmet', stance: 'rifle', worn: SPOTTER },
  // The two snipers of the round modes. The rag suit is the missions' and the Crucible's (owner: "the ghillie look is meh").
  deadeye: { name: 'Deadeye', family: 'sniper', body: 'deadeyeBody', gun: 'deadeyeRifle', head: null, stance: 'rifle', worn: [] },
  heavySniper: {
    name: 'Heavy Sniper', family: 'sniper', body: 'heavySniperBody', gun: 'bigRifle', head: 'cyclopsHelmet', stance: 'rifle',
    worn: [on(B.chest, 'bigRounds'), on(B.chest, 'recoilPlate'), on(B.upperArmR, 'recoilShoulder')],
  },
};

/** In a fixed order: a co-op guest is told a place in this list. Append, never insert. */
export const VARIANT_IDS = Object.keys(VARIANTS) as VariantId[];

export type RankLook = 'conscript' | 'regular' | 'veteran';

/**
 * What a man's rank changes, and it is meant to be easy to miss. A conscript is short of plate and wears the field cap or nothing.
 * A veteran has pouches over whatever armour he has, and the beret only on a bare head. Everyone else is as issued.
 * `roll` is 0..1. Only troopers wear caps and berets: the other families' heads are how they are told apart.
 * `lead`: the squad's team lead (an ordinary trooper, always). His is the one rank meant to be seen: the crested helmet, or bare
 * headed the officer's cap.
 */
export function rankLook(id: VariantId, rank: RankLook, helmeted: boolean, roll: number, lead = false): { head: string | null; extra: readonly Worn[]; body: string } {
  const v = VARIANTS[id];
  const plain = id === 'rifleman';
  // Two or three shells among the ordinary troopers, so a squad is not one man four times.
  const shell = plain ? (roll < 0.5 ? 'trooperHelmet' : roll < 0.78 ? 'plainHelmet' : 'coveredHelmet') : v.head;
  // A medic is a medic, whatever his rank: nothing goes over his marks.
  if (id === 'combatMedic' || id === 'sniperSpotter' || v.family === 'sniper') return { body: v.body, head: v.head, extra: [] };
  if (plain && lead) return { body: v.body, head: helmeted ? 'leadHelmet' : 'leadCap', extra: rank === 'veteran' ? [on(B.chest, 'vetChest'), on(B.hips, 'vetHips')] : [] };
  if (rank === 'conscript' && plain) return { body: 'trooperLight', head: helmeted ? shell : roll < 0.6 ? 'patrolCap' : null, extra: [] };
  if (rank === 'veteran' && v.family === 'trooper' && id !== 'runner') {
    const extra = [on(B.hips, 'vetHips')];
    // The chest is free only where the subtype hangs nothing on it.
    if (!v.worn.some(w => w.bone === B.chest)) extra.unshift(on(B.chest, 'vetChest'));
    return { body: v.body, head: helmeted ? shell : 'vetBeret', extra: id === 'machineGunner' ? [] : extra };
  }
  if (rank === 'veteran' && (id === 'pump' || id === 'drumGunner')) return { body: v.body, head: v.head, extra: [on(B.hips, 'vetHipsGunner')] };
  return { body: v.body, head: plain && !helmeted ? null : shell, extra: [] };
}

/** Every model a rank can put on a man, beyond the subtypes' own (`rankLook`). */
export const RANK_MODELS: readonly string[] = ['leadCap', 'leadHelmet', 'trooperLight', 'patrolCap', 'vetBeret', 'plainHelmet', 'coveredHelmet', 'vetChest', 'vetHips', 'vetHipsGunner'];

/** Every baked model a look needs, body first. */
export function modelsOf(id: VariantId): string[] {
  const v = VARIANTS[id];
  return [v.body, v.gun, v.head, v.onGun, v.back, ...v.worn.map(w => w.model)].filter((m): m is string => !!m);
}
