/**
 * What the men call the player's gear (docs/proposals/squad-chatter-2.md, part C). Soldiers describe what they see in plain words,
 * never the catalogue's names: each weapon is a "subject" (a sword, a howitzer, a harpoon gun), and each subject is a fact the
 * rows in lines.json ask for (`criteria: { sword: true }`). Brain chips, hardware and feats are subjects too, raised by events
 * (chatter/notice.ts). A kill's damage tells how a man died (`deathFlags`, part D).
 *
 * Pure: no three.js, no world. Tests feed it ids.
 */
import type { KillEvent, ModId, WeaponId } from '../../../core/gameplay';
import { ASSIST_SOURCES } from '../../../progression/data';

/** Everything a man may notice. Each is a fact name in lines.json. */
export type Subject =
  // The gear in his hands.
  | 'sword' | 'energyBlade' | 'akimbo' | 'howitzer' | 'ironStorm' | 'mountedGun' | 'autocannon' | 'beltFed' | 'autoclave' | 'harpoon'
  | 'stakegun' | 'flamer' | 'beam' | 'homing' | 'sticky' | 'satchel' | 'shovel' | 'crowbar' | 'cosh' | 'knife' | 'smartPistol'
  | 'bigMag' | 'shield'
  // Thermite in the flamethrower's fuel: said only after the flamethrower, as a correction (as the sword's glow is).
  | 'thermite'
  // What the gear does.
  | 'parry' | 'suppressed' | 'grenadeKick'
  // Brain chips and hardware.
  | 'decoy' | 'bulwark' | 'cloak' | 'blink' | 'focus' | 'kata' | 'dread' | 'scramble' | 'turncoat' | 'jets'
  // Movement and melee.
  | 'wallRun' | 'slide' | 'kickFly' | 'ledge' | 'slam' | 'ninja';

/** Seen in his hands (as opposed to raised by an event). */
export const KIT_SUBJECTS: ReadonlySet<Subject> = new Set<Subject>([
  'sword', 'energyBlade', 'thermite', 'akimbo', 'howitzer', 'ironStorm', 'mountedGun', 'autocannon', 'beltFed', 'autoclave', 'harpoon', 'stakegun',
  'flamer', 'beam', 'homing', 'sticky', 'satchel', 'shovel', 'crowbar', 'cosh', 'knife', 'smartPistol', 'bigMag', 'shield',
]);

/** The weapon's own subject: what he is "the one with". Null for the plain guns nobody remarks on. */
const MAIN: Partial<Record<WeaponId, Subject>> = {
  sword: 'sword', knife: 'knife', crowbar: 'crowbar', shovel: 'shovel', baton: 'cosh',
  howitzer: 'howitzer', metalstorm: 'ironStorm', buzzsaw: 'mountedGun', piledriver: 'mountedGun', autocannon: 'autocannon',
  flail: 'beltFed', autoclave: 'autoclave', gaff: 'harpoon', stakegun: 'stakegun', kiln: 'flamer', lance: 'beam', quiver: 'homing',
  satchel: 'satchel', autoraffica: 'smartPistol', thresher: 'bigMag',
};

const AKIMBO: ReadonlySet<string> = new Set(['smg', 'rivet', 'ultramag', 'judge', 'autoraffica']);
const SHIELDED: ReadonlySet<string> = new Set(['rivet', 'ultramag', 'judge', 'autoraffica']);

/** What a man looking at him sees in his hands, as up to three subjects, the weapon's own first. Fills `out`; returns the count. */
export function kitOf(weapon: WeaponId, has: (mod: ModId) => boolean, akimbo: boolean, out: Subject[]): number {
  let n = 0;
  const main = MAIN[weapon];
  // Two of anything is the thing he is: "the one with two guns".
  if (akimbo && AKIMBO.has(weapon)) out[n++] = 'akimbo';
  else if (SHIELDED.has(weapon) && has(`${weapon}Shield` as ModId)) out[n++] = 'shield';
  if (main) out[n++] = main;
  if (weapon === 'sword' && has('swordEnergy')) out[n++] = 'energyBlade';
  if (weapon === 'mgl' && has('mglSticky')) out[n++] = 'sticky';
  if (weapon === 'kiln' && has('kilnThermite')) out[n++] = 'thermite';
  if ((weapon === 'flail' && has('flailBox')) || (weapon === 'piledriver' && has('piledriverBox'))) out[n++] = 'bigMag';
  return n;
}

/** The subject a kill's source counts towards ("That's six with the shovel"), or null. */
export function subjectOfSource(source: string): Subject | null {
  if (source === 'sword_wave' || source === 'sword_deflect' || source === 'sword_ricochet' || source === 'sword_parry') return 'sword';
  if (source === 'howitzer_cluster') return 'howitzer';
  if (source.startsWith('satchel_')) return 'satchel';
  return MAIN[source as WeaponId] ?? null;
}

/** Kills that are a blade's: the run of these makes "reclassify the threat". */
export const BLADE_SOURCES: ReadonlySet<string> = new Set(['sword', 'sword_wave', 'sword_deflect', 'sword_ricochet', 'sword_parry', 'knife']);
/**
 * Kick sources (src/weapons/melee/Kick.ts): a basic and a back kick are both 'kick'; the stomp is 'stomp'. The hop's plant
 * (`kickHop`) is not a kick to them, nor a body thrown into a wall or a man (`wallSplat`, `bodyBowl`).
 */
export const KICK_SOURCES: ReadonlySet<string> = new Set([
  'kick', 'diveKick', 'sideKick', 'flyingKnee', 'slideTackle', 'legSweep', 'roundhouse', 'tornado', 'wallKick',
  'kickDash', 'kickVault', 'kickLedge', 'kickBoost', 'kickKnee', 'kickSide', 'kickAxe', 'kickSpin', 'kneeSolo', 'kickLift',
]);
const BLUNT_SOURCES: ReadonlySet<string> = new Set(['shovel', 'crowbar', 'baton']);

/** The nickname fact for a subject: "Sword guy, left side!" (`nickSword` in lines.json). Only the gear a man is named by. */
export const NICK: Partial<Record<Subject, string>> = {
  sword: 'nickSword', energyBlade: 'nickSword', howitzer: 'nickHowitzer', ironStorm: 'nickBarrels', mountedGun: 'nickBigGun',
  flamer: 'nickFlamer', thermite: 'nickFlamer', harpoon: 'nickHarpoon', shovel: 'nickShovel', akimbo: 'nickTwoGuns', beam: 'nickBeam', shield: 'nickShield',
  knife: 'nickKnife', autoclave: 'nickDish', autocannon: 'nickCannon',
};
/** Every nickname fact, to clear before a line. */
export const NICK_FLAGS: readonly string[] = [...new Set(Object.values(NICK))];

/** How a man died, as facts for the grief rows (part D), or null for a death nothing special was seen in. */
export interface DeathFacts {
  beheaded: boolean;
  blownApart: boolean;
  vaporised: boolean;
  boiled: boolean;
  harpooned: boolean;
  pinned: boolean;
  kicked: boolean;
  stomped: boolean;
  blunt: boolean;
  /** Cut in two (a sword's slice). */
  halved: boolean;
  /** Burned to death (a fire kill, or he died alight). */
  burned: boolean;
  /** Cut or stabbed with a blade, nothing coming off (a beheading or a halving is its own). */
  bladed: boolean;
  /** Set by the witness, not here: a second man of the squad cut down by the blade within seconds ("What is he, a ninja?"). */
  ninja: boolean;
}
export const DEATH_FLAGS: readonly (keyof DeathFacts)[] = [
  'beheaded', 'blownApart', 'vaporised', 'boiled', 'harpooned', 'pinned', 'kicked', 'stomped', 'blunt', 'halved', 'burned', 'bladed', 'ninja',
];

/**
 * Fills `out` from the kill and returns whether any of it is worth a grief line of its own. A call-in's kill is the call-in's
 * (its own lines); a plain round is a plain "Man down". `headOff` is whether his head came off (enemy.char.severed).
 */
export function deathFlags(k: Pick<KillEvent, 'gibbed' | 'damage'> & { sliced?: boolean; enemy?: { burning?: number } }, headOff: boolean, out: DeathFacts): boolean {
  const source = k.damage?.source ?? '';
  for (const f of DEATH_FLAGS) out[f] = false;
  if (ASSIST_SOURCES.test(source) || source.startsWith('ally_') || source.startsWith('frame')) return false;
  const vaporize = (k.damage as { vaporize?: boolean } | undefined)?.vaporize === true;
  if (vaporize) out.vaporised = true;
  else if (source === 'autoclave') out.boiled = true;
  else if (source === 'gaff') out.harpooned = true;
  else if (source === 'stakegun') out.pinned = true;
  else if (source === 'stomp' || source === 'execute_stomp') out.stomped = true;
  else if (KICK_SOURCES.has(source) || source === 'execute_grenade') out.kicked = true;
  else if (headOff) out.beheaded = true;
  else if (k.sliced === true) out.halved = true;
  else if (k.gibbed) out.blownApart = true;
  else if (k.damage?.type === 'fire' || (k.enemy?.burning ?? 0) > 0) out.burned = true;
  else if (BLADE_SOURCES.has(source)) out.bladed = true;
  else if (BLUNT_SOURCES.has(source)) out.blunt = true;
  else return false;
  return true;
}

/** Call-in ids (gameplay.ts CallInId) that have lines of their own, by fact name. Black Sun reads as the orbital strike. */
export const CALLIN_FACT: Readonly<Record<string, string>> = {
  airstrike: 'airstrike', warthog: 'warthog', doorGunner: 'chopper', attackChopper: 'chopper', sentry: 'sentry', orbital: 'orbital',
  blackSun: 'orbital', ac130: 'ac130', frame: 'frame', nuke: 'nuke', tiamat: 'tiamat',
};

/** Words for counts, for {count}. */
const WORDS = ['none', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
export const countWord = (n: number): string => WORDS[n] ?? String(n);
