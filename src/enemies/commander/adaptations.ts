/**
 * What The Commander can do, as data: one row per answer, each with the tell and the counterplay a trap must have, so a test can hold
 * every row to that. The spec is docs/proposals/commander-2.md.
 *
 * Nothing here imports three.js: the lines, the script export and the tests all read it.
 */

/** A thing the player does too much of. */
export type HabitId =
  | 'camping' | 'sonar' | 'pickups' | 'explosives' | 'melee' | 'speed' | 'highGround' | 'callIns' | 'headshots' | 'executions' | 'chatter' | 'range';

export type AdaptationId =
  | 'mortars' | 'snipers' | 'jammers' | 'sappers' | 'spread' | 'shotguns' | 'cloakers' | 'smoke' | 'manpads' | 'radioJammer' | 'helmets' | 'noSurrender' | 'radioSilence';

export interface AdaptationDef {
  id: AdaptationId;
  habit: HabitId;
  /** First wave this answer can be fielded on. */
  from: number;
  /** It is men with a job, who come in a squad of their own. He sends no more than three such squads a round (director.ts). */
  team: boolean;
  /** What the player can see or hear before it hurts. */
  tell: string;
  /** What the player can do about it. */
  counterplay: string;
}

/** In the order they are preferred on a tie. Answers to the same habit follow each other. */
export const ADAPTATIONS: readonly AdaptationDef[] = [
  { id: 'mortars', habit: 'camping', from: 2, team: true, tell: 'A spotter\'s red line, or a man near you throwing red smoke. Then shells', counterplay: 'Get out of the red. Kill the spotter and the tube is blind; kill the thrower and nothing comes' },
  { id: 'snipers', habit: 'camping', from: 2, team: true, tell: 'Smoke on your corner, then a laser and a glint from a perch', counterplay: 'Break the line. Sonar shows the perch. Hunt him' },
  { id: 'jammers', habit: 'sonar', from: 2, team: true, tell: 'A man with a whip antenna and a box. The brain chip reads JAMMED, and a ping lights him through any wall', counterplay: 'Kill him or break the box, and sonar comes back at once' },
  { id: 'sappers', habit: 'pickups', from: 2, team: true, tell: 'Three men with packs, one kneeling at his work. Every trap blinks and ticks', counterplay: 'Kill them early and nothing is set. Shoot a trap from a distance and it pays' },
  { id: 'spread', habit: 'explosives', from: 2, team: false, tell: 'Men stand well apart and no longer stack on doors', counterplay: 'One blast takes one man now. Change weapon, or hunt them singly' },
  { id: 'shotguns', habit: 'melee', from: 2, team: false, tell: 'Pairs of shotguns, a flamer later, and riflemen who back away as you close', counterplay: 'Stop chasing. Shoot from range' },
  { id: 'cloakers', habit: 'speed', from: 3, team: true, tell: 'A bend in the air. On the radar while he walks, off it while he waits', counterplay: 'Slow down. Shoot the shimmer: one hit and the cloak drops' },
  { id: 'smoke', habit: 'highGround', from: 2, team: true, tell: 'A canister rattles along the catwalk, then a grey wall. A sniper laser finds the deck', counterplay: 'Get off the high ground. Sonar sees through smoke' },
  { id: 'manpads', habit: 'callIns', from: 2, team: true, tell: 'A man with a long tube. AA LOCK shows when a call-in goes up, three seconds before the launch', counterplay: 'Kill him before you call it. A dead team cannot fire' },
  { id: 'radioJammer', habit: 'callIns', from: 3, team: true, tell: 'A man with a mast on his pack. Call-ins read UPLINK JAMMED and wait', counterplay: 'Kill the operator: everything waiting goes at once' },
  { id: 'helmets', habit: 'headshots', from: 2, team: false, tell: 'A visor and a thicker helmet you can see', counterplay: 'Three head hits strip one, or aim for the body' },
  { id: 'noSurrender', habit: 'executions', from: 2, team: false, tell: 'Broken men run. Nobody kneels', counterplay: 'None needed. You earned this one' },
  { id: 'radioSilence', habit: 'chatter', from: 2, team: false, tell: 'The radio goes dead', counterplay: 'Use your ears and your sonar instead' },
];

export type Phase = 'contact' | 'adaptation' | 'desperation' | 'lastStand';
/** The Commander's voice follows the phase. */
export type Tone = 'smug' | 'irritated' | 'rattled' | 'cracked';

export const TONE_OF: Record<Phase, Tone> = { contact: 'smug', adaptation: 'irritated', desperation: 'rattled', lastStand: 'cracked' };

/** The wave the Commander comes down himself. A run that gets here is at its end. */
export const FINAL_WAVE = 10;

/** The arc, in waves: sure of himself to 3, annoyed to 6, losing it to 9, then down here himself. */
export function phaseOf(wave: number): Phase {
  if (wave <= 3) return 'contact';
  if (wave <= 6) return 'adaptation';
  if (wave < FINAL_WAVE) return 'desperation';
  return 'lastStand';
}

export const adaptationDef = (id: AdaptationId): AdaptationDef => ADAPTATIONS.find(a => a.id === id)!;
