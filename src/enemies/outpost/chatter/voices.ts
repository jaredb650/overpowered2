/**
 * The squad comms voices (docs/design/squad-comms.md; squad chatter 2). Four soldier voices: the owner's ElevenLabs Trooper 2 and
 * Trooper 3 (`t2` Veteran, `t3` Stickler) and two Breeze TTS 2 voices (`t4` Rookie, `t5` Wiseguy; personalities.json). Each man is
 * dealt one when he joins his first squad and keeps it for life: every line he says, radio, pain, grief or cut-off, is in it.
 *
 * A clip is `<row id>[~<slot values>].<voice>.<ext>` under `audio/chatter/`, listed in `manifest.json` there. Slot values are the
 * row's blanks in key order, spaces taken out, joined by '-': `ch.garrison.manDown.buddy.1~Patch.t2.mp3`. Only the values the voice
 * pass rendered exist (`VOICED_SLOTS`, slots.json); for the blanks it rendered one value of (`STAND_IN`: `{to}`, `{range}`), the take
 * with that value stands in.
 * A line with no take stays text. No three.js here, and nothing talks to ElevenLabs.
 */
import { RULES } from './lines';
import slotData from './slots.json';

/**
 * File suffixes for recorded chatter takes.
 * Indices 0..3 (`t2` to `t5`) are ground garrison troopers (`VOICE_COUNT = 4`).
 * Indices 4..13 are dedicated pilot, ace mini-boss, tank commander, and air-assault crew voices (see `docs/notes/voices.md`);
 * 14 and 15 are Overtime's General Whitcombe and Item 9; 16..19 (`el1` to `el4`) are the Elite Troops, each of whose rows in
 * lines.json is one voice's own. New voices go on the end: co-op sends the index.
 */
export const VOICES = [
  't2',     // 0:  trooper1 (Garrison Trooper 1)
  't3',     // 1:  trooper2 (Garrison Trooper 2)
  't4',     // 2:  trooper3 (Breeze, the Rookie)
  't5',     // 3:  trooper4 (Breeze, the Wiseguy)
  'pmace',  // 4:  pilot_manic_ace (RESERVED: enemy F-22 Raptor Ace mini-boss only)
  'psace',  // 5:  pilot_surgical_ace (RESERVED: enemy F-22 Raptor Ace mini-boss only)
  'patc',   // 6:  pilot_serious_atc (Allied wingman lead, Hornet, Spectre AC-130)
  'pvet',   // 7:  pilot_airline_vet (B-1 Lancer bomber, Warthog, Hornet, Fast-Rope Transport)
  'pcow',   // 8:  pilot_gunship_cowboy (Warthog CAS, Harrier, Attack Chopper, Gunner Strike)
  'prook',  // 9:  pilot_academy_rookie (Allied wingman 2, Harrier, Hornet)
  'tsgt',   // 10: tank_ironclad_sgt (Enemy Tank Commander)
  'tbrawl', // 11: tank_metal_brawler (Enemy Tank Commander)
  'thull',  // 12: tank_hulldown_perf (Enemy Tank Commander)
  'tchief', // 13: transport_crew_chief (Fast-Rope Transport, Door Gunner & Attack Chopper Crew)
  'gwhit',  // 14: overtime_whitcombe (Endless Humans Overtime: General Whitcombe on the troopers' net)
  'i9',     // 15: overtime_item9 (Endless Humans Overtime: Item 9, the conversion unit)
  'el1',    // 16: elite_preacher (Elite Troops: squad leaders, riflemen, rocketeers)
  'el2',    // 17: elite_assault (Elite Troops: shotgun, SMG, LMG, marksman, medic)
  'el3',    // 18: elite_heavy (Elite Troops: minigun, shield, flamer)
  'el4',    // 19: elite_advisor (Elite Troops: the Advisors)
] as const;

export type VoiceSuffix = (typeof VOICES)[number];

/** Permanently blacklisted chatter voice suffixes — never re-add or ship clips for these voices. */
export const BLACKLISTED_VOICES: ReadonlySet<string> = new Set([
  'tsmug',  // tank_smug_tactician
  'tunion', // transport_union_driver
  'tsurf',  // transport_hotdrop_surfer
  'ttruck', // transport_convoy_trucker
]);

/** Ground squad trooper voice count (indices 0..3: t2 to t5). */
export const VOICE_COUNT = 4;

/** Total chatter voice count including pilots, tank commanders, and transport crews. */
export const ALL_VOICE_COUNT = VOICES.length;

/** Named index lookup into `VOICES`. */
export const VOICE_INDEX: Readonly<Record<VoiceSuffix, number>> = {
  t2: 0,
  t3: 1,
  t4: 2,
  t5: 3,
  pmace: 4,
  psace: 5,
  patc: 6,
  pvet: 7,
  pcow: 8,
  prook: 9,
  tsgt: 10,
  tbrawl: 11,
  thull: 12,
  tchief: 13,
  gwhit: 14,
  i9: 15,
  el1: 16,
  el2: 17,
  el3: 18,
  el4: 19,
};

/**
 * What the voice pass renders for each blank (`slots.json`, which the generator reads too). {dead} and {buddy} are nicknames, the
 * names buddies use. A row may narrow or widen a blank with its own `values` (lines.json); only the clips on disk count in the end.
 */
export const VOICED_SLOTS: Readonly<Record<string, readonly string[]>> = slotData.values;

/**
 * Blanks the pass rendered with one value that stands in for any other ({to}, {range}: the line means the same). Every other blank
 * needs its exact value: "three" never plays the "one" clip, and a place never another place's; without it the line is text.
 */
export const STAND_IN: ReadonlySet<string> = new Set(slotData.standIn);

/** The clips that exist, and their file type. Filled once from the manifest; empty means text only. */
export const VOICED = { clips: new Set<string>(), ext: 'mp3' };

const SLOT = /\{(\w+)\}/g;

/** The clip name for a row with its blanks filled, without the voice: `id` or `id~v1-v2`. */
export function clipKey(row: number, slots: Readonly<Record<string, string>>): string {
  const r = RULES[row]!;
  const keys = [...new Set([...r.text.matchAll(SLOT)].map(m => m[1]!))].sort();
  if (keys.length === 0) return r.id;
  return `${r.id}~${keys.map(k => (slots[k] ?? '').replace(/\s+/g, '')).join('-')}`;
}

/**
 * The file for this line in this voice, or null if there is none. Tries the words as said, then with the stand-in blanks ({to},
 * {range}) swapped for the one value the pass rendered.
 */
export function clipFor(row: number, slots: Readonly<Record<string, string>>, voice: number): string | null {
  // Named pilots and officers keep the same voice on the host and guests, regardless of the radio operator.
  const role = RULES[row]?.concept;
  const v = role === 'otFrameBoss' ? 'rook' : role === 'otProvostBoss' ? 'prov' : VOICES[voice];
  if (!v || !RULES[row]) return null;
  const exact = `${clipKey(row, slots)}.${v}`;
  if (VOICED.clips.has(exact)) return exact;
  let lean: Record<string, string> | null = null;
  for (const k of STAND_IN) {
    const said = slots[k];
    const one = VOICED_SLOTS[k]?.[0];
    if (said === undefined || one === undefined || said === one) continue;
    lean ??= { ...slots };
    lean[k] = one;
  }
  if (!lean) return null;
  const near = `${clipKey(row, lean)}.${v}`;
  return VOICED.clips.has(near) ? near : null;
}

/** The file for a relayed clip key (without voice suffix), or null if none was rendered. */
export function relayClip(key: string | null | undefined, voice: number): string | null {
  const v = key === 'ot.provost.death' ? 'prov'
    : key === 'ot.provost.intro' || key === 'ot.provost.replacement' ? 'gwhit' : VOICES[voice];
  if (!key || !v) return null;
  const exact = `${key}.${v}`;
  return VOICED.clips.has(exact) ? exact : null;
}
