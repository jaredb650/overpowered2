/**
 * The Elite Troops' lines (Endless Humans Overtime): which rows of lines.json a voice has for a key. Every Elite row is one
 * line in one voice (its `voice` field), id `ch.elite.<key>.<voice>.<n>`, so an Elite only ever says his own voice's words.
 * The script and the generator are tools/voice/elite-lines.json and elite-voice.py (docs/notes/voices.md, "Elite Troops").
 *
 *   el1  the Preacher   squad leaders, riflemen, rocketeers
 *   el2  Assault        shotgun, SMG, LMG, marksman, medic
 *   el3  Heavy          minigun, shield, flamer
 *   el4  Advisor        the Advisors: no deserter, rally, VIP or surrender keys; advisorKick, Dive, Smoke and Last are theirs
 *                       alone, and advisorTeamWiped is what the other three say when a whole Advisor team is dead
 *
 * Who is which voice is the unit's to say (elite/). No three.js here.
 */
import type { EliteConcept, EliteKey } from '../events';
import { RULES } from './lines';

export type EliteVoiceSuffix = 'el1' | 'el2' | 'el3' | 'el4';
export const ELITE_VOICE_SUFFIXES: readonly EliteVoiceSuffix[] = ['el1', 'el2', 'el3', 'el4'];

/** The concept a key's rows carry in lines.json. */
export const eliteConcept = (key: EliteKey): EliteConcept => `el${key[0]!.toUpperCase()}${key.slice(1)}` as EliteConcept;

const NONE: readonly number[] = [];
/** `<key>.<voice>` to its rows, in table order. */
const INDEX = new Map<string, number[]>();
RULES.forEach((r, i) => {
  if (r.faction !== 'elite' || !r.voice) return;
  const id = `${r.id.split('.')[2]}.${r.voice}`;
  let list = INDEX.get(id);
  if (!list) INDEX.set(id, list = []);
  list.push(i);
});

/** The rows this voice has for this key; empty when he never says it (an Advisor and a deserter). */
export const eliteLineRows = (key: EliteKey, voice: string): readonly number[] => INDEX.get(`${key}.${voice}`) ?? NONE;
