/**
 * Verification suite for Campaign Mission 8 — The Sump (`Form 7743-R`) dialogue table
 * (`src/campaign/sump/lines.ts`) and all 4 chained mission scripts (`rim.ts`, `works.ts`,
 * `deep.ts`, `kettle.ts`).
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Mission, Script, Step, Trigger } from '../../types';
import { validateMission } from '../../validate';
import {
  SUMP_CALLS,
  SUMP_CONTRACTS,
  SUMP_MAPS,
  SUMP_MISSIONS,
  SUMP_NEW_BOSSES,
  SUMP_NEW_ENEMIES,
  SUMP_SECTIONS,
  SUMP_SECTIONS_BY_MAP,
  SUMP_EXTRA_CALLS,
  SUMP_SIGNALS,
  SUMP_SPEAKERS,
  SUMP_VARIANTS,
  SUMP_VOICES,
} from '../ids';
import {
  SUMP_LINES,
  SUMP_LINES_BY_ID,
  SUMP_LINES_BY_MAP,
  SUMP_REDEPLOY_LINES_BY_MAP,
  SUMP_VOICE_SPEAKERS,
  sanitizeSumpTtsText,
} from '../lines';
import {
  SUMP_MISSIONS_BY_CONTRACT,
  SUMP_MISSIONS_BY_ID,
  SUMP_MISSION_DEFS,
  sumpDeepMission,
  sumpKettleMission,
  sumpRimMission,
  sumpWorksMission,
} from './index';

function collectSteps(mission: Mission): Step[] {
  const out: Step[] = [];
  const push = (script?: Script): void => {
    for (const step of script ?? []) out.push(step);
  };
  for (const beat of mission.beats) {
    push(beat.start);
    for (const cue of beat.cues ?? []) push(cue.run);
  }
  return out;
}

function collectSignalsFromTrigger(trigger: Trigger, out: Set<string>): void {
  if ('signal' in trigger) out.add(trigger.signal);
  if ('all' in trigger) for (const t of trigger.all) collectSignalsFromTrigger(t, out);
  if ('any' in trigger) for (const t of trigger.any) collectSignalsFromTrigger(t, out);
  if ('not' in trigger) collectSignalsFromTrigger(trigger.not, out);
}

function collectSignals(mission: Mission): Set<string> {
  const out = new Set<string>();
  for (const beat of mission.beats) {
    if (beat.until) collectSignalsFromTrigger(beat.until, out);
    for (const cue of beat.cues ?? []) collectSignalsFromTrigger(cue.when, out);
  }
  for (const s of collectSteps(mission)) {
    if (s.do === 'signal') out.add(s.name);
    if (s.do === 'until') collectSignalsFromTrigger(s.when, out);
    if (s.do !== 'say') continue;
    for (const sig of typeof s.unless === 'string' ? [s.unless] : s.unless ?? []) out.add(sig);
    if (typeof s.about === 'object' && !Array.isArray(s.about)) collectSignalsFromTrigger(s.about as Trigger, out);
  }
  return out;
}

describe('The Sump (Form 7743-R) — Dialogue Table (128 lines)', () => {
  it('contains all 128 spoken lines with zero duplicate IDs and exact per-map counts', () => {
    expect(SUMP_LINES).toHaveLength(128);

    const uniqueIds = new Set(SUMP_LINES.map(l => l.id));
    expect(uniqueIds.size).toBe(128);
    expect(Object.keys(SUMP_LINES_BY_ID)).toHaveLength(128);

    expect(SUMP_LINES_BY_MAP[SUMP_MAPS.rim]).toHaveLength(32);
    expect(SUMP_LINES_BY_MAP[SUMP_MAPS.works]).toHaveLength(34);
    expect(SUMP_LINES_BY_MAP[SUMP_MAPS.deep]).toHaveLength(29);
    expect(SUMP_LINES_BY_MAP[SUMP_MAPS.kettle]).toHaveLength(33);

    const totalRedeploy = Object.values(SUMP_REDEPLOY_LINES_BY_MAP).reduce((acc, list) => acc + list.length, 0);
    expect(totalRedeploy).toBe(12);
  });

  it('maps every voiceId consistently to its canonical speaker in SUMP_VOICE_SPEAKERS', () => {
    const validVoices = new Set<string>(Object.values(SUMP_VOICES));
    const validSpeakers = new Set<string>(Object.values(SUMP_SPEAKERS));

    expect(Object.keys(SUMP_VOICE_SPEAKERS).sort()).toEqual([...validVoices].sort());

    for (const entry of SUMP_LINES) {
      expect(validVoices.has(entry.voiceId), `invalid voiceId on ${entry.id}`).toBe(true);
      expect(validSpeakers.has(entry.speaker), `invalid speaker on ${entry.id}`).toBe(true);
      expect(SUMP_VOICE_SPEAKERS[entry.voiceId], `voice/speaker mismatch on ${entry.id}`).toBe(entry.speaker);
      expect(SUMP_LINES_BY_ID[entry.id]).toBe(entry);
    }
  });

  it('sanitizes ttsText cleanly so Breeze TTS 2 never reads stage directions or slot braces aloud', () => {
    const forbiddenStagePatterns = [
      /\*/,
      /`/,
      /\{[^}]*\}/,
      /burst of static/i,
      /final beacon/i,
      /hollow wet collapse/i,
      /cuts dead/i,
    ];

    for (const entry of SUMP_LINES) {
      expect(entry.text.trim().length, `empty text on ${entry.id}`).toBeGreaterThan(0);
      expect(entry.ttsText.trim().length, `empty ttsText on ${entry.id}`).toBeGreaterThan(0);
      for (const re of forbiddenStagePatterns) {
        expect(entry.ttsText, `stage/markup leak in ttsText for ${entry.id}: ${entry.ttsText}`).not.toMatch(re);
      }
    }

    // Valid Breeze TTS 2 inline vocal tag `(laugh)` is preserved
    expect(SUMP_LINES_BY_ID['mission.sump.rim.tiamat.ramp_farewell']?.ttsText).toContain('(laugh)');

    // Live stat placeholders are preserved in HUD display `text` and spoken safely in `ttsText`
    expect(SUMP_LINES_BY_ID['mission.sump.works.remainder.vat_stats_kills']?.text).toContain('{kills}');
    expect(SUMP_LINES_BY_ID['mission.sump.works.remainder.vat_stats_limbs']?.text).toContain('{limbs}');
    expect(sanitizeSumpTtsText('THEY ONLY MOVE WHEN— *(burst of static; final beacon goes dark)*')).toBe(
      'THEY ONLY MOVE WHEN—',
    );
  });
});

describe('The Sump — recordings that no longer match', () => {
  const clips = new Set<string>(JSON.parse(readFileSync('public/audio/voice/manifest.json', 'utf8')).clips);
  /** Recorded to an older script. They came back once by accident: the words on screen were right and the voice said something else. */
  const SUBTITLE_ONLY = ['radio.line_welcome', 'tiamat.flyin_debut', 'tiamat.line_east_brag', 'tiamat.spoil_wreck_flip'].map(id => 'mission.sump.rim.' + id);

  it('keeps the subtitle-only lines of the Rim out of the voice manifest', () => {
    for (const id of SUBTITLE_ONLY) {
      expect(SUMP_LINES_BY_ID[id], id).toBeDefined();
      expect(clips.has(id), id).toBe(false);
    }
  });

  it('has a recording for every other line, and none for a line that was cut', () => {
    expect(SUMP_LINES.map(l => l.id).filter(id => !clips.has(id)).sort()).toEqual([...SUBTITLE_ONLY].sort());
    expect([...clips].filter(id => id.startsWith('mission.sump.') && !SUMP_LINES_BY_ID[id])).toEqual([]);
  });
});

describe('The Sump (Form 7743-R) — All 4 Mission Definitions', () => {
  it('validates all 4 MissionDef objects with zero validateMission() errors', () => {
    expect(SUMP_MISSION_DEFS).toHaveLength(4);
    expect(SUMP_MISSIONS_BY_ID[SUMP_MISSIONS.rim]).toBe(sumpRimMission);
    expect(SUMP_MISSIONS_BY_ID[SUMP_MISSIONS.works]).toBe(sumpWorksMission);
    expect(SUMP_MISSIONS_BY_ID[SUMP_MISSIONS.deep]).toBe(sumpDeepMission);
    expect(SUMP_MISSIONS_BY_ID[SUMP_MISSIONS.kettle]).toBe(sumpKettleMission);
    expect(SUMP_MISSIONS_BY_CONTRACT[SUMP_CONTRACTS.rim]).toBe(sumpRimMission);
    expect(SUMP_MISSIONS_BY_CONTRACT[SUMP_CONTRACTS.works]).toBe(sumpWorksMission);
    expect(SUMP_MISSIONS_BY_CONTRACT[SUMP_CONTRACTS.deep]).toBe(sumpDeepMission);
    expect(SUMP_MISSIONS_BY_CONTRACT[SUMP_CONTRACTS.kettle]).toBe(sumpKettleMission);

    for (const mission of SUMP_MISSION_DEFS) {
      expect(validateMission(mission), `validation errors in ${mission.id}`).toEqual([]);
    }
  });

  it('covers all 21 section IDs from SUMP_SECTIONS in canonical order across the 4 missions', () => {
    expect(sumpRimMission.beats.map(b => b.id)).toEqual(SUMP_SECTIONS_BY_MAP[SUMP_MAPS.rim]);
    expect(sumpWorksMission.beats.map(b => b.id)).toEqual(SUMP_SECTIONS_BY_MAP[SUMP_MAPS.works]);
    expect(sumpDeepMission.beats.map(b => b.id)).toEqual(SUMP_SECTIONS_BY_MAP[SUMP_MAPS.deep]);
    expect(sumpKettleMission.beats.map(b => b.id)).toEqual(SUMP_SECTIONS_BY_MAP[SUMP_MAPS.kettle]);

    const coveredSections = SUMP_MISSION_DEFS.flatMap(m => m.beats.map(b => b.id));
    expect(coveredSections).toHaveLength(21);
    expect(new Set(coveredSections)).toEqual(new Set(Object.values(SUMP_SECTIONS)));
  });

  it('resolves every say line in SUMP_LINES_BY_ID and covers all 128 spoken lines across the 4 missions', () => {
    const spokenInBeats = new Set<string>();
    const usedRedeploy = new Set<string>();

    const missionToMap = new Map<Mission, string>([
      [sumpRimMission, SUMP_MAPS.rim],
      [sumpWorksMission, SUMP_MAPS.works],
      [sumpDeepMission, SUMP_MAPS.deep],
      [sumpKettleMission, SUMP_MAPS.kettle],
    ]);

    for (const mission of SUMP_MISSION_DEFS) {
      const expectedMap = missionToMap.get(mission);
      for (const redeployId of [...mission.redeployLines, ...mission.beats.flatMap(b => b.redeployLines ?? [])]) {
        const entry = SUMP_LINES_BY_ID[redeployId];
        expect(entry, `missing redeploy line ${redeployId}`).toBeDefined();
        expect(entry!.map).toBe(expectedMap);
        usedRedeploy.add(redeployId);
      }
      for (const step of collectSteps(mission)) {
        if (step.do === 'say') {
          const entry = SUMP_LINES_BY_ID[step.line];
          expect(entry, `unresolved say line ${step.line} in ${mission.id}`).toBeDefined();
          expect(entry!.map, `cross-map line ${step.line} in ${mission.id}`).toBe(expectedMap);
          spokenInBeats.add(step.line);
        }
      }
    }

    expect(spokenInBeats.size).toBe(116);
    expect(usedRedeploy.size).toBe(12);
    expect(new Set([...spokenInBeats, ...usedRedeploy]).size).toBe(128);
  });

  it('covers the mission signals and leaves the airstrikes to the boss controller', () => {
    const knownCalls = new Set<string>(Object.values(SUMP_CALLS));
    for (const extra of ['lipDuel', 'remainderWake', 'vatStatsInject', 'bailiffStage', 'breachGlass', 'muster'] as const) knownCalls.add(SUMP_EXTRA_CALLS[extra]);
    const knownSignals = new Set<string>(Object.values(SUMP_SIGNALS));
    const usedCalls = new Set<string>();
    const usedSignals = new Set<string>();

    for (const mission of SUMP_MISSION_DEFS) {
      for (const step of collectSteps(mission)) {
        if (step.do === 'call' && step.name.startsWith('sump.')) {
          expect(knownCalls.has(step.name), `unknown sump call ${step.name} in ${mission.id}`).toBe(true);
          usedCalls.add(step.name);
        }
      }
      for (const sig of collectSignals(mission)) {
        if (sig.startsWith('sump:')) {
          expect(knownSignals.has(sig), `unknown sump signal ${sig} in ${mission.id}`).toBe(true);
          usedSignals.add(sig);
        }
      }
    }

    const kettle = collectSteps(sumpKettleMission);
    expect(kettle.filter(s => s.do === 'call' && s.name === SUMP_EXTRA_CALLS.remainderWake)).toHaveLength(1);
    expect(kettle.some(s => s.do === 'squad' && s.men.includes(SUMP_NEW_BOSSES.remainder))).toBe(false);
    expect(usedCalls).toEqual(knownCalls);
    expect(usedSignals).toEqual(knownSignals);
  });

  it('enforces all canon & encounter locks across Parts 1–4', () => {
    // Part 1 (sump_rim): friendly TIAMAT calls only, zero hostile TIAMAT spawns/bosses
    const rimSteps = collectSteps(sumpRimMission);
    const rimCallNames = rimSteps.filter(s => s.do === 'call').map(s => (s.do === 'call' ? s.name : ''));
    expect(rimCallNames).toContain(SUMP_CALLS.tiamatHoldEastRim);
    expect(rimCallNames).toContain(SUMP_CALLS.tiamatLeapRipJugg);
    expect(rimCallNames).toContain(SUMP_CALLS.tiamatReturnEastRim);
    expect(rimCallNames).toContain(SUMP_CALLS.handoffToWorks);
    expect(rimSteps.some(s => s.do === 'boss')).toBe(false);

    // Part 2 (sump_works): The Misprint (NO Commander Reissued), 0 enemies in vat_gallery,
    // 3 perched Bile Spitters in drop_shaft (NO Hive Snipers)
    const worksReceiving = sumpWorksMission.beats.find(b => b.id === SUMP_SECTIONS.receivingHall)!;
    const misprintSquad = (worksReceiving.start ?? []).find(
      s => s.do === 'squad' && (s.men as readonly string[]).includes(SUMP_NEW_BOSSES.misprint),
    );
    expect(misprintSquad).toBeDefined();
    expect((worksReceiving.start ?? []).some(s => s.do === 'boss')).toBe(false);

    const vatGallery = sumpWorksMission.beats.find(b => b.id === SUMP_SECTIONS.vatGallery)!;
    expect((vatGallery.start ?? []).some(s => s.do === 'squad')).toBe(false);

    const dropShaft = sumpWorksMission.beats.find(b => b.id === SUMP_SECTIONS.dropShaft)!;
    const dropSquads = (dropShaft.start ?? []).filter(s => s.do === 'squad');
    const dropEnemies = dropSquads.flatMap(s => (s.do === 'squad' ? (s.men as readonly string[]) : []));
    expect(dropEnemies.filter(e => e === SUMP_NEW_ENEMIES.spitter)).toHaveLength(3);
    expect(dropEnemies).not.toContain('sniper');

    // Part 3 (sump_deep): fire spill, pitch-black blackout, solo Cage, Damaged Titan
    const deepSteps = collectSteps(sumpDeepMission);
    expect(deepSteps.some(s => s.do === 'call' && s.name === SUMP_CALLS.flareFireSpill)).toBe(true);
    expect(deepSteps.some(s => s.do === 'call' && s.name === SUMP_CALLS.lampSnapOff)).toBe(true);
    expect(deepSteps.some(s => s.do === 'call' && s.name === SUMP_CALLS.setDarkness && s.arg === 'pitch')).toBe(true);
    expect(deepSteps.some(s => s.do === 'call' && s.name === SUMP_CALLS.bailiffHoistHooks)).toBe(true);
    const pressHall = sumpDeepMission.beats.find(b => b.id === SUMP_SECTIONS.pressHall)!;
    expect(
      (pressHall.start ?? []).some(
        s => s.do === 'squad' && (s.men as readonly string[]).includes(SUMP_VARIANTS.damagedTitan),
      ),
    ).toBe(true);

    // Part 4 (sump_kettle): ORION-0 speaks BEFORE sump.seraphimShiftVoice, Angel speaks AFTER
    const hackBeat = sumpKettleMission.beats.find(b => b.id === SUMP_SECTIONS.seraphimHack)!;
    const hackSteps = hackBeat.start ?? [];
    const shiftIdx = hackSteps.findIndex(s => s.do === 'call' && s.name === SUMP_CALLS.seraphimShiftVoice);
    const citiesIdx = hackSteps.findIndex(s => s.do === 'call' && s.name === SUMP_CALLS.seraphimShow48Cities);
    expect(shiftIdx).toBeGreaterThan(0);
    expect(citiesIdx).toBeGreaterThan(shiftIdx);

    const orionIndices = hackSteps
      .map((s, idx) => (s.do === 'say' && SUMP_LINES_BY_ID[s.line]?.speaker === SUMP_SPEAKERS.orion ? idx : -1))
      .filter(idx => idx >= 0);
    const angelIndices = hackSteps
      .map((s, idx) => (s.do === 'say' && SUMP_LINES_BY_ID[s.line]?.speaker === SUMP_SPEAKERS.angel ? idx : -1))
      .filter(idx => idx >= 0);
    expect(orionIndices).toHaveLength(3);
    expect(angelIndices).toHaveLength(6);
    expect(Math.max(...orionIndices)).toBeLessThan(shiftIdx);
    expect(Math.min(...angelIndices)).toBeGreaterThan(shiftIdx);
  });
});
