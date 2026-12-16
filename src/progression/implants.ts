/**
 * Implants v2 (docs/proposals/implants-v2.md): contractor augmentations split into three families:
 *   (A) Streak Implants (`family: 'streak'`)  — combat-triggered boosts, upgradeable Mk I -> Mk II -> Mk III (2 -> 4 slots)
 *   (B) Hardware (`family: 'hardware'`)       — passive chassis mods and Off-Label units (1 -> 4 slots)
 *   (C) Brain Chips (src/contracts/chips.ts)  — active T-key abilities with play-based recharge (2 -> 4 slots)
 *
 * Nine Galactic Council Makers award 2-piece and 3-piece set bonuses across all three families (synergies.ts).
 * Two core perks (`adrenaline`, `geneva`) remain always-on; `slowmo` is issued free and unfitted as a Streak Implant.
 *
 * Pure data and rules, no three.js, so the shop, menus, lab and tests read it directly.
 * `?implants=0` (dev only) restores the uncapped pre-implant ladder for A/B comparison.
 */
import type { EffectId } from './data';
import type { PerkId, WeaponModifiers } from '../core/gameplay';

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
  | 'momentum' | 'squadLeader' | 'coldFront' | 'switchback' | 'repoMan' | 'liveWire';

export type HardwareImplantId =
  | 'jumpJet' | 'blastBoots' | 'dermalPlating' | 'secondHeart' | 'magBoots'
  | 'longDash' | 'recoilThrusters' | 'hydraulicArm' | 'blastLining' | 'steadyHand'
  | 'kineticPlating' | 'cloakWeave' | 'slideSpikes' | 'voiceBox' | 'fieldMedic' | 'glareShutters'
  | 'dashLoader' | 'springHeels' | 'salvageCoil' | 'bountyLens'
  // Off-Label high-risk hardware (no Maker affiliation)
  | 'glassJaw' | 'bleeder' | 'heavyFrame' | 'bloodDrive';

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
    bonus2: '+30% sever damage & +15% melee speed',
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
    bonus2: 'Cloak Weave engages in 0.4 s & Phase lasts +1.5 s',
    bonus3: 'Ambush hits from Cloak, Phase or Unseen deal +50% damage',
  },
  kinesis: {
    id: 'kinesis', name: 'Kinesis Corp', archetype: 'Speed', color: '#ffe500',
    bonus2: '+12% movement speed & +20% dash recharge',
    bonus3: 'Kills above 16 m/s refund 35% dash charge',
  },
  concordat: {
    id: 'concordat', name: 'Concordat Relay', archetype: 'Co-op', color: '#4cffb0',
    bonus2: '+35% Sonar & Uplink range; −2 s Sonar cooldown',
    bonus3: 'Within 22 m of a teammate, gain +15% damage and 15% brain chip charge per kill',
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
  /** The base duration and Mk-scaled card text. A passive has no timer. */
  seconds: number;
  output?: (scale: number) => string;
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
  seconds: number;
  output: (scale: number) => string;
  lore: string;
}

const streak = (a: StreakArgs): ImplantDef => ({
  id: a.id, name: a.name, label: a.label, color: a.color, family: 'streak', class: a.cls, region: a.region,
  maker: a.maker, exclusiveGroup: a.exclusiveGroup, price: a.price, wave: a.wave,
  part: a.part, trigger: a.trigger, seconds: a.seconds, output: a.output, lore: a.lore,
  does: `${a.output(1)} ${a.seconds} s.`,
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
  price: a.price, wave: a.wave, part: a.part, trigger: 'Always on', seconds: 0, does: a.does, lore: a.lore,
});

const rounded = (x: number) => Math.round(x * 100) / 100;

export function implantDescription(id: ImplantId, tier: StreakTier = 1): string {
  const d = IMPLANTS[id];
  if (!d.output || tier === 1) return d.does;
  return `${d.output(tierEffectScale(tier))} ${d.seconds * tierDurationScale(tier)} s.`;
}

export const IMPLANTS: Readonly<Record<ImplantId, ImplantDef>> = {
  // ── Streak Implants (v1 kept, 8) ───────────────────────────────────────────
  bloodthirst: streak({
    id: 'bloodthirst', name: 'Blood Thirst', label: 'BLOOD THIRST', color: '#ff1a3a',
    cls: 'gun', region: 'leftArm', maker: 'abattoir', exclusiveGroup: 'gun',
    price: 0, wave: 0, part: 'Haemal Feed forearm',
    trigger: '4 kills in 5 s',
    seconds: 10, output: k => `${rounded(1 + k)}x damage, bottomless magazines, double shotgun pellets and a full reload.`,
    lore: 'Two glass lines of something red run from the wrist to the elbow. The Council describes it as a hydration system and asks that you do not.',
  }),
  hellfire: streak({
    id: 'hellfire', name: 'Hellfire', label: 'HELLFIRE', color: '#ff6600',
    cls: 'gun', region: 'leftArm', maker: 'kiln', exclusiveGroup: 'gun',
    price: 1600, wave: 4, part: 'Kiln forearm with heat vents',
    trigger: '7 kills in 10 s',
    seconds: IMPLANTS_ON ? 7 : 5, output: k => `Bullets explode within ${rounded(2 * k)} m. Rockets blast ${rounded(1 + 1.5 * k)}x wider and kill outright.`,
    lore: "A furnace for the forearm, vented down both sides. Keep it away from paperwork, other contractors and the Council's soft furnishings.",
  }),
  berserk: streak({
    id: 'berserk', name: 'Berserk', label: 'BERSERK!', color: '#ff3018',
    cls: 'gun', region: 'leftArm', maker: 'rampart', exclusiveGroup: 'gun',
    price: 2400, wave: 6, part: 'Rampart heavy forearm',
    trigger: 'Combo 15, then every 15 more',
    seconds: 10, output: k => `Invulnerability, dual SMGs, ${rounded(1 + k)}x damage, ${rounded(1 + 0.5 * k)}x fire rate, ${rounded(1 + 0.4 * k)}x speed and bottomless magazines.`,
    lore: 'A slab of armour where the forearm used to be, and a shoulder to carry it. While it runs you cannot die, which Legal has asked us to call a feature.',
  }),
  butcher: streak({
    id: 'butcher', name: 'Butcher', label: 'BUTCHER', color: '#ff2f55',
    cls: 'kill', region: 'head', maker: 'abattoir',
    price: 600, wave: 1, part: 'Cleaver slit visor',
    trigger: 'Sever limbs from 4 different enemies in 6 s',
    seconds: 8, output: k => `Every hit severs a limb. The first sever on each victim heals ${Math.round(6 * k)} HP.`,
    lore: 'One narrow slot, one bright line across it. It shows the joints. What you do with that is a matter for your own conscience and our indemnity.',
  }),
  chainReaction: streak({
    id: 'chainReaction', name: 'Chain Reaction', label: 'CHAIN REACTION', color: '#ffb000',
    cls: 'kill', region: 'head', maker: 'kiln',
    price: 1200, wave: 3, part: 'Cascade lens visor',
    trigger: '4 kills from one explosion',
    seconds: 6, output: k => `Every corpse explodes for ${rounded(150 * k)} damage within 7 m.`,
    lore: 'Five amber lenses that count the dead in a row. It sets them off, too. The Council regrets any inconvenience to the deceased.',
  }),
  chainStorm: streak({
    id: 'chainStorm', name: 'Chain Storm', label: 'CHAIN STORM', color: '#8a7dff',
    cls: 'kill', region: 'head', maker: 'kinesis',
    price: 2800, wave: 10, part: 'Tempest crown visor',
    trigger: 'Combo 30, then every 30 more',
    seconds: 12, output: k => `Every kill throws three lightning arcs for ${rounded(80 * k)} damage each, up to 3 hops.`,
    lore: 'Two coils at the temples and a visor that hums. The lightning goes where it likes. You are insured, provided you are standing somewhere else.',
  }),
  skyfall: streak({
    id: 'skyfall', name: 'Skyfall', label: 'SKYFALL', color: '#49b6ff',
    cls: 'move', region: 'shins', maker: 'aetherlift',
    price: 800, wave: 2, part: 'Skyfall calf thrusters',
    trigger: '3 airborne kills in 6 s, at least 0.35 s into each flight',
    seconds: 8, output: k => `Unlimited air dashes. A ground slam detonates for ${rounded(220 * k)} damage within 7–16 m.`,
    lore: 'A thruster on the outside of each calf. Unlimited air, then a landing the ground files a complaint about.',
  }),
  overdrive: streak({
    id: 'overdrive', name: 'Overdrive', label: 'OVERDRIVE', color: '#ffe500',
    cls: 'move', region: 'shins', maker: 'kinesis',
    price: 1000, wave: 3, part: 'Overdrive sprinter blades',
    trigger: '3 kills in 10 s above 18 m/s',
    seconds: 10, output: k => `Damage climbs with your speed, up to ${rounded(1 + 2 * k)}x.`,
    lore: "Carbon blades behind both calves and a drive at each knee. The faster you run, the harder you hit, which is also the Council's growth strategy.",
  }),

  // ── Streak Implants (v2 new, 12) ───────────────────────────────────────────
  slowmo: streak({
    id: 'slowmo', name: 'SLOWMO', label: 'SLOWMO', color: '#00ffff',
    cls: 'kill', region: 'head', maker: 'vernier',
    price: 0, wave: 0, part: 'Vernier chronometer monocle',
    trigger: '3 headshots in 3 s',
    seconds: 5, output: k => `World at quarter speed. You move at full speed${k > 1 ? ` and deal ${k}x damage` : ''}. Co-op shares the slowdown.`,
    lore: 'Moved out of standard issue by popular request. Fit it when you want time to crawl; leave it in the drawer when you have places to be.',
  }),
  interrogator: streak({
    id: 'interrogator', name: 'Interrogator', label: 'INTERROGATOR', color: '#c48bff',
    cls: 'kill', region: 'head', maker: 'compliance',
    price: 750, wave: 1, part: 'Compliance polygraph ear-rig',
    trigger: 'Question or capture a prisoner',
    seconds: 4, output: k => `Restore your lowest reserve (+${rounded(35 * k)}% ammo, ${Math.round(45 * k)} armour or ${Math.round(40 * k)} HP) and draw in pickups.`,
    lore: 'Extracts not just grid references, but whichever consumable your department is presently short of.',
  }),
  diveBomber: streak({
    id: 'diveBomber', name: 'Dive Bomber', label: 'DIVE BOMBER', color: '#58e2ff',
    cls: 'move', region: 'back', maker: 'aetherlift',
    price: 950, wave: 2, part: 'Aetherlift intake cowling',
    trigger: '2 airborne kills in 5 s',
    seconds: 8, output: k => `Airborne kills refill ${rounded(45 * k)}% Jump Jet fuel and one dash.`,
    lore: 'Rewards firing from above with enough propellant to avoid coming back down.',
  }),
  frenzy: streak({
    id: 'frenzy', name: 'Frenzy', label: 'FRENZY', color: '#ff3868',
    cls: 'gun', region: 'leftArm', maker: 'abattoir',
    price: 1100, wave: 3, part: 'Abattoir tendon servo',
    trigger: '5 melee kills in 8 s',
    seconds: 6, output: k => `Melee kills always heal ${Math.round(12 * k)} HP. The streak adds ${rounded(35 * k)}% swing speed, longer lunges and ${rounded(40 * k)}% melee damage.`,
    lore: 'Closes the gap between blade work and first aid. At five in a row the arm stops waiting for permission.',
  }),
  demolitions: streak({
    id: 'demolitions', name: 'Demolitions', label: 'DEMOLITIONS', color: '#ff962e',
    cls: 'kill', region: 'chest', maker: 'kiln',
    price: 1050, wave: 3, part: 'Kiln bandolier auto-loader',
    trigger: '3 explosive kills in 8 s',
    seconds: 10, output: k => `Explosive kills restore a grenade. Blast damage rises by ${rounded(20 * k)}%.`,
    lore: 'Recycles shrapnel receipts directly into fresh grenades. Procurement calls it a circular economy.',
  }),
  executioner: streak({
    id: 'executioner', name: 'Executioner', label: 'EXECUTIONER', color: '#ffe066',
    cls: 'kill', region: 'head', maker: 'vernier',
    price: 1150, wave: 3, part: 'Vernier target-handoff prism',
    trigger: 'Kill a Tagged enemy or perform an execution',
    seconds: 5, output: k => `Transfer the Tag to the nearest new target within 24 m. Tags keep passing during cooldown. +${rounded(15 * k)}% fire rate.`,
    lore: 'The moment one file is closed, the cursor advances automatically to the next closest name.',
  }),
  deadeye: streak({
    id: 'deadeye', name: 'Deadeye', label: 'DEADEYE', color: '#78fff0',
    cls: 'kill', region: 'head', maker: 'vernier',
    price: 1350, wave: 4, part: 'Vernier boresight lens',
    trigger: '3 headshots in a row',
    seconds: 10, output: k => `Your next round pierces armour and up to 12 more targets in a 90 m line for ${rounded(1.6 * k)}x damage.`,
    lore: 'Three clean headshots earn one round that declines to stop at the first ribcage it meets.',
  }),
  reputation: streak({
    id: 'reputation', name: 'Reputation', label: 'REPUTATION', color: '#e050ff',
    cls: 'kill', region: 'head', maker: 'compliance',
    price: 900, wave: 2, part: 'Compliance broadcast horn',
    trigger: '2 brutal kills (sever, gib, slice, execution) in 6 s',
    seconds: 10, output: k => `Brutal kills spread panic within 18 m and daze nearby infantry for ${k} s.`,
    lore: 'Ensures the witnesses draw the correct administrative conclusion from what just happened to their sergeant.',
  }),
  rampage: streak({
    id: 'rampage', name: 'Rampage', label: 'RAMPAGE', color: '#ff4428',
    cls: 'gun', region: 'chest', maker: 'rampart',
    price: 1250, wave: 4, part: 'Rampart pain-shunt harness',
    trigger: 'Take 35+ damage in 4 s or drop below 55% HP',
    seconds: 10, output: k => `Damage rises as health falls, from ${rounded(1 + 0.15 * k)}x at 80% HP to ${rounded(1 + k)}x at 20% HP.`,
    lore: 'Converts personal injury directly into muzzle energy. HR asks that you not read the calibration chart.',
  }),
  unseen: streak({
    id: 'unseen', name: 'Unseen', label: 'UNSEEN', color: '#7cc8ff',
    cls: 'move', region: 'head', maker: 'nullform',
    price: 1200, wave: 4, part: 'Nullform occlusion cowl',
    trigger: 'Kill unseen by a soldier or while cloaked, Phased or Ghosted',
    seconds: 5, output: k => `Stealth kills restore ${rounded(40 * k)}% of the magazine and give ${rounded(1.5 * k)} s more Phase or Cloak Weave. +${rounded(25 * k)}% speed.`,
    lore: 'Penalises targets for failing to notice you by returning your ammunition and extending your invisibility.',
  }),
  momentum: streak({
    id: 'momentum', name: 'Momentum', label: 'MOMENTUM', color: '#ffd933',
    cls: 'move', region: 'shins', maker: 'kinesis',
    price: 1100, wave: 3, part: 'Kinesis inertia gyros',
    trigger: '2 kills in 7 s above 15 m/s',
    seconds: 10, output: k => `Keep speed through slides and landings. Fast kills restore ${k} dash charge, starting with the trigger.`,
    lore: 'Suspends friction for ten seconds. Where you end up is between you and the far wall.',
  }),
  squadLeader: streak({
    id: 'squadLeader', name: 'Squad Leader', label: 'SQUAD LEADER', color: '#4cffb0',
    cls: 'kill', region: 'back', maker: 'concordat',
    price: 1300, wave: 4, part: 'Concordat command mast',
    trigger: '3 team kills in 5 s (solo: 3 rapid kills in 4 s)',
    seconds: 10, output: k => `Kills recharge all fitted brain chips for you and teammates within 20 m by ${rounded(15 * k)}% (${rounded(20 * k)}% solo).`,
    lore: 'Turns coordinated fire into shared neural bandwidth. The Council counts this as a team-building exercise.',
  }),

  coldFront: streak({
    id: 'coldFront', name: 'Cold Front', label: 'COLD FRONT', color: '#80edff',
    cls: 'move', region: 'back', maker: 'nullform',
    price: 1150, wave: 3, part: 'Nullform cryogenic vents',
    trigger: '2 kills within 7 m in 5 s',
    seconds: 8, output: k => `Freeze enemies within 6 m for ${rounded(2 * k)} s on activation and every dash. Bosses resist.`,
    lore: 'A surplus cryogenic pack from Records. Anything within arm’s reach is filed under pending.',
  }),
  switchback: streak({
    id: 'switchback', name: 'Switchback', label: 'SWITCHBACK', color: '#bcff69',
    cls: 'gun', region: 'leftArm', maker: 'vernier',
    price: 1000, wave: 2, part: 'Vernier twin-feed coupler',
    trigger: 'Kill with two different weapons in 6 s',
    seconds: 9, output: k => `Bullets shock and bounce twice. Load ${rounded(50 * k)}% of the magazine free on activation and every swap.`,
    lore: 'Procurement found a way to count both hands as separate departments. Both get an ammunition budget.',
  }),
  repoMan: streak({
    id: 'repoMan', name: 'Repo Man', label: 'REPO MAN', color: '#ffad64',
    cls: 'kill', region: 'chest', maker: 'rampart',
    price: 950, wave: 2, part: 'Rampart reclamation press',
    trigger: '2 kills without armour in 6 s',
    seconds: 8, output: k => `Rebuild ${Math.round(30 * k)} armour immediately. Pull in pickups from 45 m and gain ${Math.round(20 * k)} armour per kill.`,
    lore: 'Your plates are leased. In the event of total loss, the nearest available assets are repossessed.',
  }),
  liveWire: streak({
    id: 'liveWire', name: 'Live Wire', label: 'LIVE WIRE', color: '#ab96ff',
    cls: 'move', region: 'shins', maker: 'kinesis',
    price: 1450, wave: 4, part: 'Kinesis induction rails',
    trigger: '2 kills in 7 s while sliding, wall running or within 1.5 s of a dash',
    seconds: 8, output: k => `Zap up to 3 targets within 16 m for ${rounded(80 * k)} damage each. Dashes repeat the discharge once per second.`,
    lore: 'The rails recover static from the floor. Insulated footwear is compulsory for everyone else.',
  }),

  // ── Hardware ─────────────────────────────────────────────────────────────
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
    does: 'Wall run 2.5x longer and 20% faster. Jump off a wall to recover a dash.',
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
    does: 'Aimed headshot kills refund 20% of the magazine. Double focus hold to 7 s and cut cooldown by 25%.',
    lore: 'Gyro-stabilised wrist dampers. Double the time to hold your breath; the Council does not bill for oxygen.',
  }),
  glareShutters: hardware({
    id: 'glareShutters', name: 'Glare Shutters', label: 'GLARE SHUTTERS', color: '#bfefff',
    cls: 'kill', region: 'head', maker: 'vernier',
    price: 550, wave: 1, part: 'Vernier photochromic eyelids',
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
    does: 'Slide into enemies for 65–115 damage and knockdown. Each impact refreshes your jump, slide boost and a dash.',
    lore: 'Tungsten shin spurs deployed on slide. Turns every low approach into an orthopaedic referral.',
  }),
  voiceBox: hardware({
    id: 'voiceBox', name: 'Voice Box', label: 'VOICE BOX', color: '#e066ff',
    cls: 'kill', region: 'head', maker: 'compliance',
    price: 1350, wave: 4, part: 'Compliance authority vocoder',
    does: 'Question a surrendered soldier to recruit them for 18 s. Up to 3 recruits follow you and fight.',
    lore: "Synthesises senior management's exact tone of voice. Surrendered staff promptly pick their rifles back up and shoot the other side.",
  }),
  fieldMedic: hardware({
    id: 'fieldMedic', name: 'Field Medic', label: 'FIELD MEDIC', color: '#4cffb0',
    cls: 'move', region: 'back', maker: 'concordat',
    price: 1200, wave: 3, part: 'Concordat trauma pack',
    does: 'Stims take 0.5 s and repair 20 armour even at full health. Revive teammates 3x faster with 75 armour.',
    lore: 'Trauma injector pack calibrated for team continuity. Gets colleagues upright before payroll notices they were horizontal.',
  }),

  dashLoader: hardware({
    id: 'dashLoader', name: 'Dash Loader', label: 'DASH LOADER', color: '#ffdc58',
    cls: 'gun', region: 'leftArm', maker: 'kinesis',
    price: 850, wave: 1, part: 'Kinesis inertia feeder',
    does: 'Dash to load 40% of the current magazine from reserves, interrupting a reload. Free during Switchback.',
    lore: 'A spring in the wrist works the feed on sudden acceleration. Do not shake hands with the safety officer.',
  }),
  springHeels: hardware({
    id: 'springHeels', name: 'Spring Heels', label: 'SPRING HEELS', color: '#65ffda',
    cls: 'move', region: 'shins', maker: 'aetherlift',
    price: 800, wave: 1, part: 'Aetherlift compression springs',
    does: 'Jump out of a slide for an extra 6 m/s of lift. Double jumps and wall jumps get 4 m/s more lift.',
    lore: 'The loading dock’s lift mechanism, cut down to ankle height. The upper floors have been warned.',
  }),
  salvageCoil: hardware({
    id: 'salvageCoil', name: 'Salvage Coil', label: 'SALVAGE COIL', color: '#53f1aa',
    cls: 'kill', region: 'back', maker: 'concordat',
    price: 950, wave: 2, part: 'Concordat recovery spool',
    does: 'Every fifth personal kill drops ammo. Draw loose drops from 15 m. Each pickup recharges all fitted brain chips by 10%.',
    lore: 'Sorts battlefield litter into two bins. The first is your backpack. The second is your nervous system.',
  }),
  bountyLens: hardware({
    id: 'bountyLens', name: 'Bounty Lens', label: 'BOUNTY LENS', color: '#ffca60',
    cls: 'kill', region: 'head', maker: 'vernier',
    price: 1250, wave: 3, part: 'Vernier claims scanner',
    does: 'Automatically Tag a target that survives a bullet hit, once every 4 s. Shares the mark and enables the 50% bounty.',
    lore: 'The lens opens a claim on anyone still standing after the first round. Settlement is usually prompt.',
  }),

  // ── Off-Label Hardware ────────────────────────────────────────────────────
  glassJaw: hardware({
    id: 'glassJaw', name: 'Glass Jaw', label: 'GLASS JAW', color: '#ffb700',
    cls: 'kill', region: 'head', maker: null, offLabel: true,
    costNote: '0.5x max health (100 -> 50 HP cap)',
    price: 1600, wave: 4, part: 'Unshielded neural overdrive',
    does: 'Double weapon damage up to the 6x cap. Max health drops to 50 HP.',
    lore: "OFF-LABEL. Removes all pain limiters and half the skull's structural margin. Twice the output, half the contractor.",
  }),
  bleeder: hardware({
    id: 'bleeder', name: 'Bleeder', label: 'BLEEDER', color: '#ff3344',
    cls: 'gun', region: 'leftArm', maker: null, offLabel: true,
    costNote: 'Constant −4 HP/s drain during combat (stops at 1 HP)',
    price: 1500, wave: 4, part: 'Open-loop adrenaline shunt',
    does: 'Move 15% faster and heal 22 HP per kill. Lose 4 HP/s during waves, down to 1 HP.',
    lore: 'OFF-LABEL. An open-loop adrenaline shunt that empties you onto the floor unless you keep refilling it from other people.',
  }),
  heavyFrame: hardware({
    id: 'heavyFrame', name: 'Heavy Frame', label: 'HEAVY FRAME', color: '#d49a48',
    cls: 'move', region: 'chest', maker: null, offLabel: true, exclusiveGroup: 'dash',
    costNote: 'Dash completely disabled; −12% base run speed',
    price: 1800, wave: 5, part: 'Forty-kilo welded ballast rig',
    does: 'Take 40% less damage and 85% less knockback. Lose dash and 12% run speed.',
    lore: 'OFF-LABEL. Welds forty kilos of ballast straight onto your pelvis. Nothing moves you, including you.',
  }),
  bloodDrive: hardware({
    id: 'bloodDrive', name: 'Blood Drive', label: 'BLOOD DRIVE', color: '#ff4778',
    cls: 'move', region: 'back', maker: null, offLabel: true, exclusiveGroup: 'dash',
    costNote: 'Each emergency dash costs 12 HP and bypasses armour.',
    price: 1500, wave: 4, part: 'Unlicensed circulatory turbine',
    does: 'When short of a full dash, spend 12 HP to dash and keep partial charge. Shuts off at 12 HP or less.',
    lore: 'OFF-LABEL. The turbine can draw from a second, much warmer tank. Payroll considers this a voluntary contribution.',
  }),
};

/** Backwards-compat constant for Jump Jet callers. */
export const JUMP_JET = { label: IMPLANTS.jumpJet.label, color: IMPLANTS.jumpJet.color } as const;

export const STREAK_ORDER: readonly StreakImplantId[] = [
  'bloodthirst', 'slowmo', 'butcher', 'interrogator', 'skyfall', 'reputation', 'diveBomber', 'repoMan', 'switchback',
  'overdrive', 'demolitions', 'frenzy', 'momentum', 'executioner', 'chainReaction', 'coldFront',
  'unseen', 'rampage', 'deadeye', 'hellfire', 'squadLeader', 'liveWire', 'berserk', 'chainStorm',
];

export const HARDWARE_ORDER: readonly HardwareImplantId[] = [
  'steadyHand', 'glareShutters', 'springHeels', 'dashLoader', 'magBoots', 'slideSpikes', 'recoilThrusters', 'dermalPlating',
  'salvageCoil', 'blastLining', 'fieldMedic', 'blastBoots', 'bountyLens', 'voiceBox', 'hydraulicArm',
  'longDash', 'cloakWeave', 'kineticPlating', 'jumpJet', 'secondHeart',
  'glassJaw', 'bleeder', 'bloodDrive', 'heavyFrame',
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

/** Butcher takes priority. Abattoir preserves attacks with zero sever damage. */
export function severPower(m: WeaponModifiers, base: number): number {
  return m.alwaysSever ? 1000 : base * (m.severScale ?? 1);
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
      for (const f of this.fitted) if (IMPLANTS[f].region === 'leftArm') return f;
      return null;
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
