import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, statSync } from 'node:fs';
import type { EliteKey } from '../events';
import { conceptOpen } from './condition';
import { ELITE_VOICE_SUFFIXES, eliteConcept, eliteLineRows, type EliteVoiceSuffix } from './elite';
import { RULES } from './lines';
import { airtime } from './rules';
import { ALL_VOICE_COUNT, VOICED, VOICES, VOICE_INDEX, clipFor } from './voices';

/** Every key the faction speaks by (the brief's list), in the order its rows were appended. */
const KEYS: readonly EliteKey[] = [
  'spot', 'order', 'formationHold', 'fanOut', 'gapFire', 'flank', 'cutOff', 'shieldDown', 'comradeDown', 'rescueGo', 'rescueHopeless',
  'rescueUp', 'painSelf', 'burnSelf', 'burnBreach', 'burnScream', 'extinguish', 'mercyShot', 'rallyRegular', 'deserterWarn',
  'deserterComply', 'deserterShot', 'vipEscort', 'lastAlive', 'questioned', 'killPlayer', 'reload', 'grenadeOut', 'grenadeIn',
  'adaptFire', 'adaptFlash', 'adaptExplosive', 'adaptSniper', 'adaptMelee', 'adaptVertical', 'adaptCamp', 'adaptAir', 'adaptShield',
  'advisorKick', 'advisorDive', 'advisorSmoke', 'advisorLast', 'advisorTeamWiped',
  'preach', 'preacherDown', 'directorLock', 'directorMark', 'directorDown', 'gunSetup', 'gunSet', 'eyeLock', 'eyeFlush',
  'eyeDown', 'twinsLink', 'twinFrenzy', 'twinSpent',
];
/** The specialists' own calls (elite/specialists.ts): one voice each, and the few lines it was given. */
const SPECIALIST: Partial<Record<EliteKey, readonly [EliteVoiceSuffix, number]>> = {
  preach: ['el1', 4], preacherDown: ['el2', 2], directorLock: ['el2', 2], directorMark: ['el2', 2], directorDown: ['el1', 2],
  gunSetup: ['el3', 2], gunSet: ['el3', 2], eyeLock: ['el3', 3], eyeFlush: ['el3', 2], eyeDown: ['el1', 2], twinsLink: ['el2', 3],
  twinFrenzy: ['el2', 3], twinSpent: ['el2', 1],
};
const NOT_ADVISORS: ReadonlySet<EliteKey> = new Set<EliteKey>(['deserterWarn', 'deserterComply', 'deserterShot', 'rallyRegular', 'vipEscort', 'lastAlive', 'questioned', 'advisorTeamWiped']);
const ADVISORS_ONLY: ReadonlySet<EliteKey> = new Set<EliteKey>(['advisorKick', 'advisorDive', 'advisorSmoke', 'advisorLast']);
const says = (key: EliteKey, voice: EliteVoiceSuffix): boolean => (voice === 'el4' ? !NOT_ADVISORS.has(key) : !ADVISORS_ONLY.has(key));
/** The first Elite row: everything before it is what co-op already sends by index. */
const FIRST = 4022;
/** What one says off his feet in the body slam (tools/voice/elite-grabbed.py) came later: at the end of the table, a line shared by the voices. */
const GRABBED = RULES.map((r, i) => ({ r, i })).filter(({ r }) => r.concept === 'elGrabbed');
const ELITE = RULES.map((r, i) => ({ r, i })).filter(({ r }) => r.faction === 'elite' && r.concept !== 'elGrabbed');
const manifest = new Set((JSON.parse(readFileSync('public/audio/chatter/manifest.json', 'utf8')) as { clips: string[] }).clips);

describe('the Elite Troops\' lines', () => {
  it('are appended after every earlier row, together, so no row the game already sends by index has moved', () => {
    expect(RULES[FIRST - 1]!.id).toBe('ch.garrison.execWitness.wise.1');
    expect(ELITE[0]!.i).toBe(FIRST);
    expect(ELITE.every(({ i }, n) => i === FIRST + n)).toBe(true);
    expect(new Set(RULES.map(r => r.id)).size).toBe(RULES.length);
  });

  it('give every voice at least three lines for every key it can say, and none for a key it cannot', () => {
    for (const key of KEYS) {
      for (const voice of ELITE_VOICE_SUFFIXES) {
        const rows = eliteLineRows(key, voice);
        const own = SPECIALIST[key];
        if (own ? voice !== own[0] : !says(key, voice)) {
          expect(rows, `${key} ${voice}`).toHaveLength(0);
          continue;
        }
        if (own) expect(rows, `${key} ${voice}`).toHaveLength(own[1]);
        else expect(rows.length, `${key} ${voice}`).toBeGreaterThanOrEqual(3);
        for (const i of rows) {
          const r = RULES[i]!;
          expect(r.id.startsWith(`ch.elite.${key}.${voice}.`), r.id).toBe(true);
          expect([r.concept, r.voice, r.faction, r.personality], r.id).toEqual([eliteConcept(key), voice, 'elite', null]);
        }
      }
    }
    expect(ELITE_VOICE_SUFFIXES.reduce((n, v) => n + KEYS.reduce((m, k) => m + eliteLineRows(k, v).length, 0), 0)).toBe(ELITE.length);
  });

  it('have their clip, in their own voice only, listed and on disk, small, and held for as long as it plays', () => {
    let bytes = 0;
    for (const { r } of ELITE) {
      const clip = `${r.id}.${r.voice}`;
      expect(manifest.has(clip), clip).toBe(true);
      const file = `public/audio/chatter/${clip}.mp3`;
      expect(existsSync(file), file).toBe(true);
      const size = statSync(file).size;
      // 32 kbit/s mono: 4 kB a second.
      const seconds = size / 4000;
      expect(seconds, clip).toBeGreaterThan(0.4);
      expect(seconds, clip).toBeLessThan(9);
      expect(Math.abs(r.hold! - 0.1 - seconds), `${clip} hold`).toBeLessThan(0.35);
      expect(r.hold!, clip).toBeGreaterThan(airtime(r.text) * 0.3);
      for (const other of ELITE_VOICE_SUFFIXES) if (other !== r.voice) expect(manifest.has(`${r.id}.${other}`), `${r.id}.${other}`).toBe(false);
      bytes += size;
    }
    expect(bytes).toBeLessThan(8 * 1024 * 1024);
  });

  it('are found by the game: the four voices are on the end of the list, and each row resolves to its own clip', () => {
    expect(VOICES.slice(16)).toEqual(['el1', 'el2', 'el3', 'el4']);
    expect(ALL_VOICE_COUNT).toBe(20);
    expect(ELITE_VOICE_SUFFIXES.map(v => VOICE_INDEX[v])).toEqual([16, 17, 18, 19]);
    const keep = [...VOICED.clips];
    try {
      VOICED.clips.clear();
      for (const c of manifest) VOICED.clips.add(c);
      for (const { r, i } of ELITE) expect(clipFor(i, {}, VOICE_INDEX[r.voice as EliteVoiceSuffix]), r.id).toBe(`${r.id}.${r.voice}`);
    } finally {
      VOICED.clips.clear();
      for (const c of keep) VOICED.clips.add(c);
    }
  });

  it('use no word the owner ruled out, and no ranch talk from the Advisors', () => {
    for (const { r } of ELITE) {
      expect(r.text, r.id).not.toMatch(/\b(brothers?|directorate|heretics?|xenos|emperor)\b/i);
      expect(r.text, r.id).not.toContain('{');
      if (r.voice === 'el4') expect(r.text, r.id).not.toMatch(/\b(partner|pardner|reckon|howdy|saddle|rodeo|cowboy|ranch|y'all|yee\w*|varmint)\b/i);
    }
  });

  it('can be said by the man who has to say them: a prisoner when questioned, and a hurt Elite his defiance', () => {
    expect(conceptOpen(eliteConcept('questioned'), 'captive')).toBe(true);
    for (const key of ['comradeDown', 'killPlayer', 'deserterWarn', 'advisorKick', 'advisorLast', 'advisorTeamWiped'] as const) {
      for (const cond of ['fine', 'hurt', 'armless'] as const) expect(conceptOpen(eliteConcept(key), cond), `${key} ${cond}`).toBe(true);
    }
    // A throat or lung wound still takes his voice.
    for (const key of KEYS) expect(conceptOpen(eliteConcept(key), 'mute'), key).toBe(false);
  });

  it('are cut off in the last word when he is slammed: five a voice, no line shared, at the end of the table, each with its clip', () => {
    expect(GRABBED).toHaveLength(20);
    expect(new Set(GRABBED.map(({ r }) => r.text)).size).toBe(20);
    for (const v of ELITE_VOICE_SUFFIXES) expect(eliteLineRows('grabbed', v), v).toHaveLength(5);
    for (const { r, i } of GRABBED) {
      expect(i).toBeGreaterThan(ELITE.at(-1)!.i);
      expect(r.text, r.id).toMatch(/[a-z]—$/);
      expect(manifest.has(`${r.id}.${r.voice}`), r.id).toBe(true);
      expect(conceptOpen(r.concept, 'down') && conceptOpen(r.concept, 'dying'), r.id).toBe(true);
    }
  });

  it('are said once each: no two rows share their words, and every one has a delivery note', () => {
    const words = ELITE.map(({ r }) => r.text.toLowerCase());
    expect(new Set(words).size).toBe(words.length);
    for (const { r } of ELITE) expect(r.direction, r.id).toBeTruthy();
  });

  it('put the adaptations and the big moment on the radio, heard across the map, and nothing else', () => {
    for (const { r } of ELITE) {
      const key = r.id.split('.')[2]!;
      expect(r.radio, r.id).toBe(key.startsWith('adapt') || key === 'advisorTeamWiped');
    }
  });
});
