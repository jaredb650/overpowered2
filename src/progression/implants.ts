/**
 * Implants v2 (docs/proposals/implants-v2.md): contractor augmentations split into three families:
 *   (A) Streak Implants (`family: 'streak'`)  — combat-triggered boosts, upgradeable Mk I -> Mk II -> Mk III (2 -> 4 slots)
 *   (B) Hardware (`family: 'hardware'`)       — always-on passive chassis mods + 3 Off-Label units (1 -> 4 slots)
 *   (C) Brain Chips (src/contracts/chips.ts)  — active T-key abilities with play-based recharge (2 -> 4 slots)
 *
 * Nine Galactic Council Makers award 2-piece and 3-piece set bonuses across all three families (synergies.ts).
 * Two core perks (`adrenaline`, `geneva`) remain always-on; `slowmo` is issued free and unfitted as a Streak Implant.
 *
 * Pure data and rules, no three.js, so the shop, menus, lab and tests read it directly.
 * `?implants=0` (dev only) restores the uncapped pre-implant ladder for A/B comparison.
 */
import type { EffectId } from './data';
import type { PerkId } from '../core/gameplay';

const query = typeof location === 'undefined' ? null : new URLSearchParams(location.search);

/** False on `?implants=0`: every perk on the ladder, stacking as it did before implants. */
export const IMPLANTS_ON: boolean = query?.get('implants') !== '0';

/** Legacy v1 class retained for PVP loadout and viewmodel arm queries. */
export type ImplantClass = 'gun' | 'kill' | 'move';

/** The two implant families held by Loadout (Brain Chips live in ChipRack). */
export type ImplantFamily = 'streak' | 'hardware';

/** All three v2 augmentation families. */
export type AugmentFamily = ImplantFamily | 'chip';

/** Where an implant mounts on the contractor body and where the shop studio aims. */
export type BodyRegion = 'leftArm' | 'head' | 'shins' | 'back' | 'chest';

/** Items sharing an exclusiveGroup replace each other when fitted (prevents gun-multiplier lag stacks & dash conflict). */
export type ExclusiveGroup = 'gun' | 'dash';

/** Streak Implant upgrade tier (Mk I base, Mk II / Mk III bought in Procurement). */
export type StreakTier = 1 | 2 | 3;

export type MakerId =
  | 'aetherlift' | 'abattoir' | 'kiln' | 'vernier' | 'compliance'
  | 'rampart' | 'nullform' | 'kinesis' | 'concordat';

export type StreakImplantId =
  | 'bloodthirst' | 'hellfire' | 'berserk' | 'butcher' | 'chainReaction'
  | 'chainStorm' | 'skyfall' | 'overdrive'
  | 'slowmo' | 'interrogator' | 'diveBomber' | 'frenzy' | 'demolitions'
  | 'executioner' | 'deadeye' | 'reputation' | 'rampage' | 'unseen'
  | 'momentum' | 'squadLeader';

export type HardwareImplantId =
  | 'jumpJet' | 'blastBoots' | 'dermalPlating' | 'secondHeart' | 'magBoots'
  | 'longDash' | 'recoilThrusters' | 'hydraulicArm' | 'blastLining' | 'steadyHand'
  | 'kineticPlating' | 'cloakWeave' | 'slideSpikes' | 'voiceBox' | 'fieldMedic' | 'glareShutters'
  // Off-Label high-risk hardware (no Maker affiliation)
  | 'glassJaw' | 'bleeder' | 'heavyFrame';

export type ImplantId = StreakImplantId | HardwareImplantId;

/** Always on, never fitted: cheap, tied to basic combat skills. SLOWMO moved out of CORE into a fittable Streak Implant. */
export const CORE: readonly PerkId[] = ['adrenaline', 'geneva'];

export interface MakerDef {
  id: MakerId;
  name: string;
  archetype: string;
  color: string;
  bonus2: string;
  bonus3: string;
}

export const MAKERS: Readonly<Record<MakerId, MakerDef>> = {
  aetherlift: {
    id: 'aetherlift', name: 'Aetherlift Dynamics', archetype: 'Air', color: '#49d4ff',
    bonus2: '+25% air control & +0.75 s Jump Jet fuel',
    bonus3: 'Zero fall stagger & +25% airborne kill damage',
  },
  abattoir: {
    id: 'abattoir', name: 'Abattoir Works', archetype: 'Butcher', color: '#ff2f55',
    bonus2: '+30% limb sever chance & +15% melee speed',
    bonus3: 'Severing a limb heals +8 HP & extends Abattoir streaks +1.5 s',
  },
  kiln: {
    id: 'kiln', name: 'Kiln Industries', archetype: 'Demolition', color: '#ff7a22',
    bonus2: '+20% player explosion radius',
    bonus3: 'Complete immunity to your own explosions',
  },
  vernier: {
    id: 'vernier', name: 'Vernier Optics', archetype: 'Marksman', color: '#ffd966',
    bonus2: '+20% headshot damage & 0.3 s faster Tag lock',
    bonus3: 'Headshots charge Vernier brain chips 50% faster & Tagged targets take +25% damage',
  },
  compliance: {
    id: 'compliance', name: 'Compliance Acoustics', archetype: 'Terror', color: '#d45cff',
    bonus2: '+30% radius on Dread, Reputation & Voice Box',
    bonus3: 'Panicked or Scrambled enemies take +35% damage from all sources',
  },
  rampart: {
    id: 'rampart', name: 'Rampart Foundry', archetype: 'Juggernaut', color: '#ff4838',
    bonus2: '+30 max armour & +25% Bulwark HP',
    bonus3: '−15% incoming damage from all sources while armour > 0',
  },
  nullform: {
    id: 'nullform', name: 'Nullform Systems', archetype: 'Ghost', color: '#8ad8ff',
    bonus2: 'Cloak Weave engages in 0.4 s & Phase lasts +1 s',
    bonus3: 'First shot from Cloak/Phase/Unseen is suppressed & deals +50% damage',
  },
  kinesis: {
    id: 'kinesis', name: 'Kinesis Corp', archetype: 'Speed', color: '#ffe500',
    bonus2: '+12% movement speed & +20% dash recharge',
    bonus3: 'Kills above 16 m/s refund 35% dash charge',
  },
  concordat: {
    id: 'concordat', name: 'Concordat Relay', archetype: 'Co-op', color: '#4cffb0',
    bonus2: '+35% Sonar & Uplink range; −2 s Sonar cooldown',
    bonus3: 'Teammates within 22 m gain +15% damage & +15% brain chip recharge',
  },
};

export const MAKER_ORDER: readonly MakerId[] = [
  'aetherlift', 'abattoir', 'kiln', 'vernier', 'compliance',
  'rampart', 'nullform', 'kinesis', 'concordat',
];

export interface ImplantDef {
  id: ImplantId;
  name: string;
  label: string;
  color: string;
  family: ImplantFamily;
  /** Legacy class for PVP / viewmodel left-arm queries. */
  class: ImplantClass;
  region: BodyRegion;
  /** Council supplier for Maker Sets, or null for Off-Label gear. */
  maker: MakerId | null;
  /** High-risk uncertified hardware: big upside, real downside, no Maker Set points. */
  offLabel?: boolean;
  /** Downside text for Off-Label hardware cards. */
  costNote?: string;
  /** Fitting replaces any already-fitted implant sharing this group. */
  exclusiveGroup?: ExclusiveGroup;
  /** Credits. 0: issued. */
  price: number;
  /** The Crucible wave that has to be cleared before it is sold. 0: from the start. */
  wave: number;
  /** The part worn on the contractor body. */
  part: string;
  /** What starts it (or "Always on" for Hardware). */
  trigger: string;
  does: string;
  lore: string;
}

export const FAMILY_NAMES: Readonly<Record<ImplantFamily, string>> = {
  streak: 'Streak',
  hardware: 'Hardware',
};

export const REGION_NAMES: Readonly<Record<BodyRegion, string>> = {
  leftArm: 'left arm',
  head: 'head',
  shins: 'legs',
  back: 'back',
  chest: 'chest',
};

/** Legacy v1 class names & regions retained for PVP loadout screen and older callers. */
export const CLASS_NAMES: Readonly<Record<ImplantClass, string>> = { gun: 'Gun', kill: 'Kill', move: 'Move' };
export const CLASS_REGION: Readonly<Record<ImplantClass, string>> = { gun: 'left arm', kill: 'head', move: 'legs' };

interface StreakArgs {
  id: StreakImplantId;
  name: string;
  label: string;
  color: string;
  cls: ImplantClass;
  region: BodyRegion;
  maker: MakerId;
  exclusiveGroup?: ExclusiveGroup;
  price: number;
  wave: number;
  part: string;
  trigger: string;
  does: string;
  lore: string;
}

const streak = (a: StreakArgs): ImplantDef => ({
  id: a.id, name: a.name, label: a.label, color: a.color, family: 'streak', class: a.cls, region: a.region,
  maker: a.maker, exclusiveGroup: a.exclusiveGroup, price: a.price, wave: a.wave,
  part: a.part, trigger: a.trigger, does: a.does, lore: a.lore,
});

interface HardwareArgs {
  id: HardwareImplantId;
  name: string;
  label: string;
  color: string;
  cls: ImplantClass;
  region: BodyRegion;
  maker: MakerId | null;
  offLabel?: boolean;
  costNote?: string;
  exclusiveGroup?: ExclusiveGroup;
  price: number;
  wave: number;
  part: string;
  does: string;
  lore: string;
}

const hardware = (a: HardwareArgs): ImplantDef => ({
  id: a.id, name: a.name, label: a.label, color: a.color, family: 'hardware', class: a.cls, region: a.region,
  maker: a.maker, offLabel: a.offLabel, costNote: a.costNote, exclusiveGroup: a.exclusiveGroup,
  price: a.price, wave: a.wave, part: a.part, trigger: 'Always on', does: a.does, lore: a.lore,
});

export const IMPLANTS: Readonly<Record<ImplantId, ImplantDef>> = {
  // ── Streak Implants (v1 kept, 8) ───────────────────────────────────────────
  bloodthirst: streak({
    id: 'bloodthirst', name: 'Blood Thirst', label: 'BLOOD THIRST', color: '#ff1a3a',
    cls: 'gun', region: 'leftArm', maker: 'abattoir', exclusiveGroup: 'gun',
    price: 0, wave: 0, part: 'Haemal Feed forearm',
    trigger: '4 kills in 5 s',
    does: '2x damage, bottomless magazine, 2x shotgun pellets, magazines refilled. 10 s.',
    lore: 'Two glass lines of something red run from the wrist to the elbow. The Council describes it as a hydration system and asks that you do not.',
  }),
  hellfire: streak({
    id: 'hellfire', name: 'Hellfire', label: 'HELLFIRE', color: '#ff6600',
    cls: 'gun', region: 'leftArm', maker: 'kiln', exclusiveGroup: 'gun',
    price: 1600, wave: 4, part: 'Kiln forearm with heat vents',
    trigger: '10 kills in 10 s',
    does: 'Every bullet explodes; rockets blast 2.5x wider and kill outright. 5 s.',
    lore: "A furnace for the forearm, vented down both sides. Keep it away from paperwork, other contractors and the Council's soft furnishings.",
  }),
  berserk: streak({
    id: 'berserk', name: 'Berserk', label: 'BERSERK!', color: '#ff3018',
    cls: 'gun', region: 'leftArm', maker: 'rampart', exclusiveGroup: 'gun',
    price: 2400, wave: 6, part: 'Rampart heavy forearm',
    trigger: 'Combo 15, then every 15 more',
    does: 'You cannot die. Dual SMGs, 2x damage, 1.5x fire rate, 1.4x speed, bottomless. 10 s.',
    lore: 'A slab of armour where the forearm used to be, and a shoulder to carry it. While it runs you cannot die, which Legal has asked us to call a feature.',
  }),
  butcher: streak({
    id: 'butcher', name: 'Butcher', label: 'BUTCHER', color: '#ff2f55',
    cls: 'kill', region: 'head', maker: 'abattoir',
    price: 600, wave: 1, part: 'Cleaver slit visor',
    trigger: 'Limbs off 5 different enemies in 4 s',
    does: 'Every hit severs a limb. 8 s.',
    lore: 'One narrow slot, one bright line across it. It shows the joints. What you do with that is a matter for your own conscience and our indemnity.',
  }),
  chainReaction: streak({
    id: 'chainReaction', name: 'Chain Reaction', label: 'CHAIN REACTION', color: '#ffb000',
    cls: 'kill', region: 'head', maker: 'kiln',
    price: 1200, wave: 3, part: 'Cascade lens visor',
    trigger: '4 kills from one explosion',
    does: 'Every corpse explodes (7 m, 150 dmg). 6 s.',
    lore: 'Five amber lenses that count the dead in a row. It sets them off, too. The Council regrets any inconvenience to the deceased.',
  }),
  chainStorm: streak({
    id: 'chainStorm', name: 'Chain Storm', label: 'CHAIN STORM', color: '#8a7dff',
    cls: 'kill', region: 'head', maker: 'kinesis',
    price: 2800, wave: 10, part: 'Tempest crown visor',
    trigger: 'Combo 30, then every 30 more',
    does: 'Every kill throws three lightning arcs (80 dmg, 3 hops). 12 s.',
    lore: 'Two coils at the temples and a visor that hums. The lightning goes where it likes. You are insured, provided you are standing somewhere else.',
  }),
  skyfall: streak({
    id: 'skyfall', name: 'Skyfall', label: 'SKYFALL', color: '#49b6ff',
    cls: 'move', region: 'shins', maker: 'aetherlift',
    price: 800, wave: 2, part: 'Skyfall calf thrusters',
    trigger: '4 kills in 6 s while off the ground',
    does: 'Unlimited air dash; a ground slam detonates (7–16 m, 220 dmg). 8 s.',
    lore: 'A thruster on the outside of each calf. Unlimited air, then a landing the ground files a complaint about.',
  }),
  overdrive: streak({
    id: 'overdrive', name: 'Overdrive', label: 'OVERDRIVE', color: '#ffe500',
    cls: 'move', region: 'shins', maker: 'kinesis',
    price: 1000, wave: 3, part: 'Overdrive sprinter blades',
    trigger: '5 kills in 10 s above 18 m/s',
    does: "Damage climbs with your speed, to 3x. 10 s.",
    lore: "Carbon blades behind both calves and a drive at each knee. The faster you run, the harder you hit, which is also the Council's growth strategy.",
  }),

  // ── Streak Implants (v2 new, 12) ───────────────────────────────────────────
  slowmo: streak({
    id: 'slowmo', name: 'SLOWMO', label: 'SLOWMO', color: '#00ffff',
    cls: 'kill', region: 'head', maker: 'vernier',
    price: 0, wave: 0, part: 'Vernier chronometer monocle',
    trigger: '3 headshots in 3 s',
    does: 'World at 0.25x speed while you move at full speed. 5 s. Co-op shares the slow-mo across the team.',
    lore: 'Moved out of standard issue by popular request. Fit it when you want time to crawl; leave it in the drawer when you have places to be.',
  }),
  interrogator: streak({
    id: 'interrogator', name: 'Interrogator', label: 'INTERROGATOR', color: '#c48bff',
    cls: 'kill', region: 'head', maker: 'compliance',
    price: 750, wave: 1, part: 'Compliance polygraph ear-rig',
    trigger: 'Question or capture a prisoner',
    does: 'Grants a burst of whichever reserve you are lowest on: +35% ammo, +45 armour, or +40 HP.',
    lore: 'Extracts not just grid references, but whichever consumable your department is presently short of.',
  }),
  diveBomber: streak({
    id: 'diveBomber', name: 'Dive Bomber', label: 'DIVE BOMBER', color: '#58e2ff',
    cls: 'move', region: 'back', maker: 'aetherlift',
    price: 950, wave: 2, part: 'Aetherlift intake cowling',
    trigger: '2 airborne kills in 5 s',
    does: 'Every airborne kill refills 45% Jump Jet fuel and +1 air dash charge immediately. 8 s.',
    lore: 'Rewards firing from above with enough propellant to avoid coming back down.',
  }),
  frenzy: streak({
    id: 'frenzy', name: 'Frenzy', label: 'FRENZY', color: '#ff3868',
    cls: 'gun', region: 'leftArm', maker: 'abattoir',
    price: 1100, wave: 3, part: 'Abattoir tendon servo',
    trigger: 'Melee kills heal +12 HP; 5 in 8 s triggers burst',
    does: 'Every melee kill heals +12 HP; 5-kill chain grants +35% swing speed, lunge boost, and +40% melee damage. 6 s.',
    lore: 'Closes the gap between blade work and first aid. At five in a row the arm stops waiting for permission.',
  }),
  demolitions: streak({
    id: 'demolitions', name: 'Demolitions', label: 'DEMOLITIONS', color: '#ff962e',
    cls: 'kill', region: 'chest', maker: 'kiln',
    price: 1050, wave: 3, part: 'Kiln bandolier auto-loader',
    trigger: '3 explosive kills in 8 s',
    does: 'Explosive kills restore +1 grenade and deal +20% blast damage. 10 s.',
    lore: 'Recycles shrapnel receipts directly into fresh grenades. Procurement calls it a circular economy.',
  }),
  executioner: streak({
    id: 'executioner', name: 'Executioner', label: 'EXECUTIONER', color: '#ffe066',
    cls: 'kill', region: 'head', maker: 'vernier',
    price: 1150, wave: 3, part: 'Vernier target-handoff prism',
    trigger: 'Kill a Tagged enemy',
    does: 'Immediately transfers the Tag to the nearest untagged enemy within 24 m and grants +15% fire rate. 5 s.',
    lore: 'The moment one file is closed, the cursor advances automatically to the next closest name.',
  }),
  deadeye: streak({
    id: 'deadeye', name: 'Deadeye', label: 'DEADEYE', color: '#78fff0',
    cls: 'kill', region: 'head', maker: 'vernier',
    price: 1350, wave: 4, part: 'Vernier boresight lens',
    trigger: '3 headshots in a row',
    does: 'Arms 1 Deadeye round (10 s): next bullet pierces every body in a line, ignores armour, deals 1.6x damage.',
    lore: 'Three clean headshots earn one round that declines to stop at the first ribcage it meets.',
  }),
  reputation: streak({
    id: 'reputation', name: 'Reputation', label: 'REPUTATION', color: '#e050ff',
    cls: 'kill', region: 'head', maker: 'compliance',
    price: 900, wave: 2, part: 'Compliance broadcast horn',
    trigger: '2 brutal kills (sever, gib, slice, execution) in 6 s',
    does: 'Brutal kills deal 2.2x morale shock to witnesses within 18 m, doubling surrender/flee chance. 10 s.',
    lore: 'Ensures the witnesses draw the correct administrative conclusion from what just happened to their sergeant.',
  }),
  rampage: streak({
    id: 'rampage', name: 'Rampage', label: 'RAMPAGE', color: '#ff4428',
    cls: 'gun', region: 'chest', maker: 'rampart',
    price: 1250, wave: 4, part: 'Rampart pain-shunt harness',
    trigger: 'Take 35+ damage in 4 s or drop below 55% HP',
    does: 'Outgoing damage scales up as health falls, from 1.15x at 80% HP to 2.0x at 20% HP. 10 s.',
    lore: 'Converts personal injury directly into muzzle energy. HR asks that you not read the calibration chart.',
  }),
  unseen: streak({
    id: 'unseen', name: 'Unseen', label: 'UNSEEN', color: '#7cc8ff',
    cls: 'move', region: 'head', maker: 'nullform',
    price: 1200, wave: 4, part: 'Nullform occlusion cowl',
    trigger: 'Kill an enemy who never spotted you',
    does: 'Extends active Cloak/Phase by +1.5 s, refills +40% current magazine, and grants +25% move speed. 5 s.',
    lore: 'Penalises targets for failing to notice you by returning your ammunition and extending your invisibility.',
  }),
  momentum: streak({
    id: 'momentum', name: 'Momentum', label: 'MOMENTUM', color: '#ffd933',
    cls: 'move', region: 'shins', maker: 'kinesis',
    price: 1100, wave: 3, part: 'Kinesis inertia gyros',
    trigger: '3 kills in 7 s above 15 m/s',
    does: 'Zero speed loss on landing and slides preserve your peak exit speed. 10 s.',
    lore: 'Suspends friction for ten seconds. Where you end up is between you and the far wall.',
  }),
  squadLeader: streak({
    id: 'squadLeader', name: 'Squad Leader', label: 'SQUAD LEADER', color: '#4cffb0',
    cls: 'kill', region: 'back', maker: 'concordat',
    price: 1300, wave: 4, part: 'Concordat command mast',
    trigger: '3 team kills in 5 s (solo: 3 rapid kills in 4 s)',
    does: 'Every nearby kill charges every teammate’s active Brain Chip by +15% (+20% solo). 10 s.',
    lore: 'Turns coordinated fire into shared neural bandwidth. The Council counts this as a team-building exercise.',
  }),

  // ── Hardware (Passive Always-On, 16) ───────────────────────────────────────
  jumpJet: hardware({
    id: 'jumpJet', name: 'Jump Jet', label: 'JUMP JET', color: '#3dffc8',
    cls: 'move', region: 'back', maker: 'aetherlift',
    price: 1800, wave: 6, part: 'Jump Jet back pack',
    does: 'Jump again in the air, or hold it, to fly: up, a hover, across. 3 s of fuel, replacing double jump.',
    lore: "Two fuel cells on your back and a nozzle under each. The Council's position is that the stairs are still available.",
  }),
  blastBoots: hardware({
    id: 'blastBoots', name: 'Blast Boots', label: 'BLAST BOOTS', color: '#ff8a2b',
    cls: 'move', region: 'shins', maker: 'kiln',
    price: 1300, wave: 3, part: 'Kiln shaped-vent greaves',
    does: 'Slams & falls >3.5 m emit a 6–13 m shockwave (95–210 dmg, knockdown). 0 rocket-jump self-damage. Dashing past enemies knocks them flat. Decoys explode on death.',
    lore: 'Reinforced soles with shaped discharge vents. The floor has lodged three separate complaints.',
  }),
  dermalPlating: hardware({
    id: 'dermalPlating', name: 'Dermal Plating', label: 'DERMAL PLATING', color: '#8ab4d4',
    cls: 'move', region: 'chest', maker: 'rampart',
    price: 1100, wave: 2, part: 'Sub-dermal ceramic plates',
    does: 'Max armour +50 (200 -> 250). Armour absorbs 78% of damage (was 66.7%) and takes 20% less wear.',
    lore: 'Sub-dermal ceramic tiles, riveted politely beneath the uniform. Expect to set off every archway between here and retirement.',
  }),
  secondHeart: hardware({
    id: 'secondHeart', name: 'Second Heart', label: 'SECOND HEART', color: '#ff4c6a',
    cls: 'move', region: 'chest', maker: 'rampart',
    price: 2400, wave: 8, part: 'Escrow cardiac defibrillator',
    does: 'Once per wave: lethal damage stops at 1 HP, grants 1.5 s invulnerability, restores 60 HP, and fires an 8 m knockback pulse.',
    lore: 'A redundant cardiac pump held in escrow. Activates once per billing cycle; further fatalities are on your own time.',
  }),
  magBoots: hardware({
    id: 'magBoots', name: 'Mag Boots', label: 'MAG BOOTS', color: '#ffe04d',
    cls: 'move', region: 'shins', maker: 'kinesis',
    price: 900, wave: 2, part: 'Kinesis electromagnetic treads',
    does: 'Wall run gravity-free hold 2.5x (2.25 s), max wall run 2.5x (4.5 s), wall run speed +20% (18 m/s).',
    lore: 'Electromagnetic treads that treat vertical surfaces as merely uncooperative floors.',
  }),
  longDash: hardware({
    id: 'longDash', name: 'Surge Thruster', label: 'SURGE THRUSTER', color: '#ffeb3b',
    cls: 'move', region: 'back', maker: 'kinesis', exclusiveGroup: 'dash',
    price: 1500, wave: 4, part: 'Kinesis vector-burn pack',
    does: 'Replaces 2 quick dashes with a held, steerable long dash on Shift (0.75 s at 22 m/s, exits at 16 m/s). Still no sprint.',
    lore: 'Replaces two brief impulses with one sustained, steerable argument with momentum. Still not a sprint; the Council does not recognise running.',
  }),
  recoilThrusters: hardware({
    id: 'recoilThrusters', name: 'Recoil Thrusters', label: 'RECOIL THRUSTERS', color: '#49d4ff',
    cls: 'gun', region: 'leftArm', maker: 'aetherlift',
    price: 1000, wave: 2, part: 'Aetherlift vector compensator',
    does: 'Firing while airborne thrusts you backward proportional to weapon recoil/pellets (shotguns launch you up to 11.5 m/s).',
    lore: 'Channels muzzle energy straight back into your frame. Aim at the floor to revise your altitude.',
  }),
  hydraulicArm: hardware({
    id: 'hydraulicArm', name: 'Hydraulic Arm', label: 'HYDRAULIC ARM', color: '#ff5252',
    cls: 'gun', region: 'leftArm', maker: 'abattoir',
    price: 1400, wave: 4, part: 'Abattoir piston forearm',
    does: 'Melee hits fling enemies 2.4x further (+18 m/s). Melee near a severed limb grabs and hurls it at 34 m/s for 140 damage + knockdown.',
    lore: 'Industrial servo-actuators for the left arm. Rated for heavy lifting, structural demolition, and returning limbs to their colleagues.',
  }),
  blastLining: hardware({
    id: 'blastLining', name: 'Blast Lining', label: 'BLAST LINING', color: '#ff9238',
    cls: 'move', region: 'chest', maker: 'kiln',
    price: 1200, wave: 3, part: 'Kiln blast-baffle vest',
    does: 'Your own explosions deal 65% less self-damage and launch you 1.6x further for massive rocket/satchel jumps.',
    lore: 'Blast-baffled vest lining. Converts self-inflicted negligence into rapid lateral travel.',
  }),
  steadyHand: hardware({
    id: 'steadyHand', name: 'Steady Hand', label: 'STEADY HAND', color: '#ffe380',
    cls: 'gun', region: 'leftArm', maker: 'vernier',
    price: 850, wave: 1, part: 'Vernier gyro wrist-damper',
    does: 'Doubles ADS focus-zoom breath hold from 3.5 s to 7.0 s and cuts breath cooldown by 25%.',
    lore: 'Gyro-stabilised wrist dampers. Double the time to hold your breath; the Council does not bill for oxygen.',
  }),
  glareShutters: hardware({
    id: 'glareShutters', name: 'Glare Shutters', label: 'GLARE SHUTTERS', color: '#bfefff',
    cls: 'kill', region: 'head', maker: 'vernier',
    price: 900, wave: 2, part: 'Vernier photochromic eyelids',
    does: 'Flashbangs blind you 60% less and for half as long. Does nothing for the noise.',
    lore: 'Photochromic eyelids that shut before you have formed an opinion about the light. Rated for flashbangs, arc welding and the annual review.',
  }),
  kineticPlating: hardware({
    id: 'kineticPlating', name: 'Kinetic Plating', label: 'KINETIC PLATING', color: '#ff6e40',
    cls: 'move', region: 'chest', maker: 'rampart',
    price: 1600, wave: 5, part: 'Rampart piezo-capacitor chest',
    does: 'Damage taken charges a capacitor (1.25/dmg). At 100, unleashes a 9 m / 180 dmg radial shockwave that knocks enemies flat.',
    lore: 'Stores every complaint filed against your torso and issues a single, forceful refund.',
  }),
  cloakWeave: hardware({
    id: 'cloakWeave', name: 'Cloak Weave', label: 'CLOAK WEAVE', color: '#9ed8ff',
    cls: 'move', region: 'chest', maker: 'nullform',
    price: 1500, wave: 5, part: 'Nullform active-baffle mantle',
    does: 'Standing still or crouching for 0.8 s drops enemy visual detection radius by 85% (breaks 1.5 s on firing).',
    lore: 'Active-baffle fabric that edits you out of the room whenever you stop moving. Moving remains your own responsibility.',
  }),
  slideSpikes: hardware({
    id: 'slideSpikes', name: 'Slide Spikes', label: 'SLIDE SPIKES', color: '#ffd040',
    cls: 'move', region: 'shins', maker: 'kinesis',
    price: 950, wave: 2, part: 'Kinesis tungsten shin spurs',
    does: 'Sliding into enemies within 1.35 m deals 65–115 damage (scales with speed) and knocks them flat.',
    lore: 'Tungsten shin spurs deployed on slide. Turns every low approach into an orthopaedic referral.',
  }),
  voiceBox: hardware({
    id: 'voiceBox', name: 'Voice Box', label: 'VOICE BOX', color: '#e066ff',
    cls: 'kill', region: 'head', maker: 'compliance',
    price: 1350, wave: 4, part: 'Compliance authority vocoder',
    does: 'Surrendered human enemies within 14 m can be commandeered to follow and fight for you for 18 s (max 3 recruits).',
    lore: "Synthesises senior management's exact tone of voice. Surrendered staff promptly pick their rifles back up and shoot the other side.",
  }),
  fieldMedic: hardware({
    id: 'fieldMedic', name: 'Field Medic', label: 'FIELD MEDIC', color: '#4cffb0',
    cls: 'move', region: 'back', maker: 'concordat',
    price: 1200, wave: 3, part: 'Concordat trauma pack',
    does: 'Co-op: revive downed teammates 3x faster and grant them +75 armour. Solo: stim injection takes 0.5 s and adds +20 armour.',
    lore: 'Trauma injector pack calibrated for team continuity. Gets colleagues upright before payroll notices they were horizontal.',
  }),

  // ── Off-Label Hardware (High Risk / High Reward, 3) ────────────────────────
  glassJaw: hardware({
    id: 'glassJaw', name: 'Glass Jaw', label: 'GLASS JAW', color: '#ffb700',
    cls: 'kill', region: 'head', maker: null, offLabel: true,
    costNote: '0.5x max health (100 -> 50 HP cap)',
    price: 1600, wave: 4, part: 'Unshielded neural overdrive',
    does: '2.0x outgoing weapon damage (respects 6x global cap). COST: half max health (50 HP cap).',
    lore: "OFF-LABEL. Removes all pain limiters and half the skull's structural margin. Twice the output, half the contractor.",
  }),
  bleeder: hardware({
    id: 'bleeder', name: 'Bleeder', label: 'BLEEDER', color: '#ff3344',
    cls: 'gun', region: 'leftArm', maker: null, offLabel: true,
    costNote: 'Constant −4 HP/s drain during combat (stops at 1 HP)',
    price: 1500, wave: 4, part: 'Open-loop adrenaline shunt',
    does: 'Every kill restores +22 HP and grants +15% move speed. COST: constant −4 HP/s bleed during waves.',
    lore: 'OFF-LABEL. An open-loop adrenaline shunt that empties you onto the floor unless you keep refilling it from other people.',
  }),
  heavyFrame: hardware({
    id: 'heavyFrame', name: 'Heavy Frame', label: 'HEAVY FRAME', color: '#d49a48',
    cls: 'move', region: 'chest', maker: null, offLabel: true, exclusiveGroup: 'dash',
    costNote: 'Dash completely disabled; −12% base run speed',
    price: 1800, wave: 5, part: 'Forty-kilo welded ballast rig',
    does: '40% less incoming damage and 85% less knockback. COST: dash disabled, −12% run speed.',
    lore: 'OFF-LABEL. Welds forty kilos of ballast straight onto your pelvis. Nothing moves you, including you.',
  }),
};

/** Backwards-compat constant for Jump Jet callers. */
export const JUMP_JET = { label: IMPLANTS.jumpJet.label, color: IMPLANTS.jumpJet.color } as const;

export const STREAK_ORDER: readonly StreakImplantId[] = [
  'bloodthirst', 'slowmo', 'butcher', 'interrogator', 'skyfall', 'reputation', 'diveBomber',
  'overdrive', 'demolitions', 'frenzy', 'momentum', 'executioner', 'chainReaction',
  'unseen', 'rampage', 'deadeye', 'hellfire', 'squadLeader', 'berserk', 'chainStorm',
];

export const HARDWARE_ORDER: readonly HardwareImplantId[] = [
  'steadyHand', 'glareShutters', 'magBoots', 'slideSpikes', 'recoilThrusters', 'dermalPlating',
  'blastLining', 'fieldMedic', 'blastBoots', 'voiceBox', 'hydraulicArm',
  'longDash', 'cloakWeave', 'kineticPlating', 'jumpJet', 'secondHeart',
  'glassJaw', 'bleeder', 'heavyFrame',
];

export const IMPLANT_ORDER: readonly ImplantId[] = [...STREAK_ORDER, ...HARDWARE_ORDER];

export const STREAK_START_SLOTS = 2;
export const HARDWARE_START_SLOTS = 1;

export interface SlotWare {
  price: number;
  wave: number;
  lore: string;
}

/** Streak Implant slots: 1 & 2 open at start; 3 & 4 bought. */
export const STREAK_SLOT_WARES: readonly SlotWare[] = [
  { price: 0, wave: 0, lore: 'Issued. Standard streak bus slot.' },
  { price: 0, wave: 0, lore: 'Issued. Second streak bus slot, opened under Implants v2 Directive.' },
  { price: 1400, wave: 4, lore: 'Third streak bus slot. Lets a contractor run three combat triggers at once without filing a variance.' },
  { price: 2600, wave: 10, lore: 'Fourth and final streak bus slot. Beyond four the Council classifies your nervous system as industrial plant.' },
];

/** Hardware slots: 1 open at start; 2, 3 & 4 bought. */
export const HARDWARE_SLOT_WARES: readonly SlotWare[] = [
  { price: 0, wave: 0, lore: 'Issued. One passive chassis mount included in every contractor indenture.' },
  { price: 1200, wave: 3, lore: 'Second chassis hardpoint. Bolted straight into the sternum for your convenience.' },
  { price: 2200, wave: 8, lore: 'Third chassis hardpoint. Voided warranties now outnumber intact vertebrae.' },
  { price: 3400, wave: 14, lore: 'Fourth and final chassis hardpoint. Any further metalwork requires a forklift licence.' },
];

/** Legacy export aliased to STREAK_SLOT_WARES for older callers. */
export const SLOT_WARES: readonly SlotWare[] = STREAK_SLOT_WARES;

export const CORE_COPY = 'Standard issue, always on: Adrenaline (3 sword kills), Geneva Suggestion (executions). SLOWMO is issued in your locker — fit it if you want it.';

/** Owned at the start of every run (Blood Thirst fitted; SLOWMO owned unfitted). */
export const DEFAULT_OWNED: readonly ImplantId[] = ['bloodthirst', 'slowmo'];
/** Fitted at the start of every run. */
export const DEFAULT_FITTED: readonly ImplantId[] = ['bloodthirst'];

/** Streak Implant Mk II / Mk III upgrade pricing, wave locks, and stat scaling. */
export function upgradePrice(id: ImplantId, toTier: 2 | 3): number {
  const base = IMPLANTS[id].price;
  if (toTier === 2) return base === 0 ? 600 : Math.max(500, Math.round((base * 0.75) / 50) * 50);
  return base === 0 ? 1100 : Math.max(900, Math.round((base * 1.25) / 50) * 50);
}

export function upgradeWave(id: ImplantId, toTier: 2 | 3): number {
  const base = IMPLANTS[id].wave;
  return toTier === 2 ? Math.min(16, base + 3) : Math.min(18, base + 6);
}

export const tierDurationScale = (tier: StreakTier): number => (tier === 3 ? 1.5 : tier === 2 ? 1.25 : 1);
export const tierRearm = (tier: StreakTier): number => (tier === 3 ? 20 : tier === 2 ? 25 : CAPS.rearm);
export const tierEffectScale = (tier: StreakTier): number => (tier === 3 ? 1.3 : tier === 2 ? 1.15 : 1);

/**
 * What a one-off multiplier (next-shot, melee, blast) is worth on top of the player's damage modifier `base`, kept
 * under the 6x damage cap: the product never passes `CAPS.damage`, and never drops below `base` itself.
 */
export function extraDamage(base: number, mult: number): number {
  if (!(mult > 1)) return base;
  return Math.min(base * mult, Math.max(base, CAPS.damage));
}

/** Global caps on stacking & blasts per frame (docs/proposals/implants-v2.md section 9). None apply on `?implants=0`. */
export const CAPS = {
  /** All damage effects multiplied together. */
  damage: 6,
  /** All fire-rate effects multiplied, Berserk's akimbo SMG counted as 2x. */
  fireRate: 2,
  pellets: 2,
  /** Exploding-bullet blasts per frame (shared by Hellfire and Strafing Run). */
  blastsPerFrame: 6,
  /** Default Mk I seconds after a streak implant ends before it can start again. */
  rearm: 30,
  /** Max Cook Off explosions per cast (staggered across frames). */
  cookOffBlasts: 12,
  /** Max simultaneously tagged enemies tracked in ring buffer. */
  maxTagged: 32,
  /** Max simultaneously scrambled enemies. */
  maxScrambled: 8,
  /** Max active Voice Box recruits. */
  maxRecruits: 3,
} as const;

export const isImplant = (id: EffectId | string): id is ImplantId => Object.hasOwn(IMPLANTS, id);
export const isStreakImplant = (id: string): id is StreakImplantId => isImplant(id) && IMPLANTS[id].family === 'streak';
export const isHardwareImplant = (id: string): id is HardwareImplantId => isImplant(id) && IMPLANTS[id].family === 'hardware';
export const isCore = (id: EffectId | string): boolean => (CORE as readonly string[]).includes(id);

/** Migrates any persisted v1 implant id to v2 (all 9 v1 IDs remain valid; Jump Jet maps cleanly into hardware). */
export const migrateImplantId = (id: string): ImplantId | null => (isImplant(id) ? id : null);

/**
 * What the run in play has fitted, for the HUD and helpers without a direct Loadout reference.
 */
export const FITTED_NOW = new Set<ImplantId>();

/** The combo ladder's rungs that are implants: the HUD shows them only when fitted. */
export const LADDER_IMPLANTS: Readonly<Record<string, ImplantId>> = { Berserk: 'berserk', 'Chain Storm': 'chainStorm' };

/** Is this rung of the HUD's ladder on offer? Every rung but an implant not fitted. */
export const rungShown = (name: string): boolean => {
  const id = LADDER_IMPLANTS[name];
  return !IMPLANTS_ON || id === undefined || FITTED_NOW.has(id);
};

/**
 * What a run has bought, fitted, and upgraded across the Streak and Hardware families.
 * Purchases last for one run; `reset()` restores the defaults.
 */
export class Loadout {
  readonly owned = new Set<ImplantId>();
  readonly fitted = new Set<ImplantId>();
  readonly tiers = new Map<ImplantId, StreakTier>();
  streakSlots = STREAK_START_SLOTS;
  hardwareSlots = HARDWARE_START_SLOTS;
  private readonly listeners: (() => void)[] = [];

  constructor() {
    this.reset();
  }

  /** Backwards-compat alias for `streakSlots`. */
  get slots(): number {
    return this.streakSlots;
  }

  set slots(n: number) {
    this.streakSlots = Math.max(STREAK_START_SLOTS, Math.min(STREAK_SLOT_WARES.length, n));
  }

  onChange(fn: () => void): void {
    this.listeners.push(fn);
  }

  private changed(): void {
    FITTED_NOW.clear();
    for (const id of this.fitted) FITTED_NOW.add(id);
    for (const fn of this.listeners) fn();
  }

  reset(): void {
    this.owned.clear();
    this.fitted.clear();
    this.tiers.clear();
    this.streakSlots = STREAK_START_SLOTS;
    this.hardwareSlots = HARDWARE_START_SLOTS;
    for (const id of DEFAULT_OWNED) this.owned.add(id);
    for (const id of DEFAULT_FITTED) {
      this.owned.add(id);
      this.fitted.add(id);
    }
    this.changed();
  }

  /** May progression grant this perk? Core always; an implant only fitted; capsules always. */
  allows(id: EffectId): boolean {
    return !IMPLANTS_ON || !isImplant(id) || this.fitted.has(id);
  }

  /** Whether a Hardware (or Streak) implant is currently fitted. */
  has(id: ImplantId): boolean {
    return this.fitted.has(id);
  }

  /** Fitted implants belonging to `family`. */
  fittedIn(family: ImplantFamily): ImplantId[] {
    const out: ImplantId[] = [];
    for (const id of this.fitted) if (IMPLANTS[id].family === family) out.push(id);
    return out;
  }

  /** Open slot count for `family`. */
  slotsFor(family: ImplantFamily): number {
    return family === 'hardware' ? this.hardwareSlots : this.streakSlots;
  }

  /** Current Mk tier (1, 2, or 3) for a Streak Implant. Hardware always returns 1. */
  tierOf(id: ImplantId): StreakTier {
    return this.tiers.get(id) ?? 1;
  }

  /** Upgrades an owned Streak Implant from Mk I -> II -> III. Returns new tier or null if maxed/not streak. */
  upgrade(id: ImplantId): StreakTier | null {
    if (IMPLANTS[id].family !== 'streak') return null;
    if (!this.owned.has(id)) return null;
    const cur = this.tierOf(id);
    if (cur >= 3) return null;
    const next = (cur + 1) as StreakTier;
    this.tiers.set(id, next);
    this.changed();
    return next;
  }

  /** Sets a streak implant's tier directly (for kit restore or cheats). */
  setTier(id: ImplantId, tier: StreakTier): void {
    if (IMPLANTS[id].family !== 'streak') return;
    if (tier <= 1) this.tiers.delete(id);
    else this.tiers.set(id, tier);
    this.changed();
  }

  /**
   * The fitted implant that fitting `id` would replace because they share an `exclusiveGroup`
   * (`gun`: Blood Thirst / Hellfire / Berserk; `dash`: Surge Thruster / Heavy Frame), or null.
   */
  replaces(id: ImplantId): ImplantId | null {
    const group = IMPLANTS[id].exclusiveGroup;
    if (!group) return null;
    for (const f of this.fitted) {
      if (f !== id && IMPLANTS[f].exclusiveGroup === group) return f;
    }
    return null;
  }

  /** Why `id` cannot be fitted now, or null. Owning it is the shop's question, not this one. */
  whyNotFit(id: ImplantId): string | null {
    if (this.fitted.has(id) || this.replaces(id)) return null;
    const fam = IMPLANTS[id].family;
    return this.fittedIn(fam).length >= this.slotsFor(fam) ? 'No free slot' : null;
  }

  grant(id: ImplantId): void {
    if (this.owned.has(id)) return;
    this.owned.add(id);
    this.changed();
  }

  /**
   * Fits `id`, replacing any exclusive-group peer; or takes it off.
   * False if the implant's family has no free slot. Fitting grants ownership.
   */
  fit(id: ImplantId, on: boolean): boolean {
    if (!on) {
      if (!this.fitted.delete(id)) return true;
      this.changed();
      return true;
    }
    if (this.fitted.has(id)) return true;
    if (this.whyNotFit(id)) return false;
    const out = this.replaces(id);
    if (out) this.fitted.delete(out);
    this.owned.add(id);
    this.fitted.add(id);
    this.changed();
    return true;
  }

  /** Opens the next slot in `family` (defaults to `'streak'` for legacy callers), up to 4. */
  openSlot(family: ImplantFamily = 'streak'): boolean {
    if (family === 'hardware') {
      if (this.hardwareSlots >= HARDWARE_SLOT_WARES.length) return false;
      this.hardwareSlots++;
      this.changed();
      return true;
    }
    if (this.streakSlots >= STREAK_SLOT_WARES.length) return false;
    this.streakSlots++;
    this.changed();
    return true;
  }

  /** Returns the primary fitted implant matching a legacy class (used by viewmodel left-arm display). */
  ofClass(cls: ImplantClass): ImplantId | null {
    // Prefer exclusive 'gun' streaks first for left-arm display, then any matching leftArm/class implant.
    if (cls === 'gun') {
      for (const f of this.fitted) if (IMPLANTS[f].exclusiveGroup === 'gun') return f;
    }
    for (const f of this.fitted) if (IMPLANTS[f].class === cls) return f;
    return null;
  }
}

const WORN_KEY = 'op2.implants.worn';

/** The last loadout a run wore, for the main menu's contractor. Migrates v1 saves cleanly. */
export function lastWorn(): ImplantId[] {
  try {
    const raw = globalThis.localStorage?.getItem(WORN_KEY);
    const ids = raw ? (JSON.parse(raw) as unknown) : null;
    if (!Array.isArray(ids)) return [...DEFAULT_FITTED];
    const out: ImplantId[] = [];
    for (const rawId of ids) {
      if (typeof rawId !== 'string') continue;
      const migrated = migrateImplantId(rawId);
      if (migrated && !out.includes(migrated)) out.push(migrated);
    }
    return out;
  } catch {
    return [...DEFAULT_FITTED];
  }
}

export function saveWorn(ids: Iterable<ImplantId>): void {
  try {
    globalThis.localStorage?.setItem(WORN_KEY, JSON.stringify([...ids]));
  } catch {
    // Storage off: the menu shows the default.
  }
}
