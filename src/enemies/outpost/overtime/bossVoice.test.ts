import { readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RULES } from '../chatter/lines';
import { clipFor, relayClip, VOICED, VOICE_INDEX } from '../chatter/voices';

describe('Overtime voice playback', () => {
  it('resolves the named actors for both local and replicated boss calls', () => {
    const path = 'public/audio/chatter';
    const { clips } = JSON.parse(readFileSync(`${path}/manifest.json`, 'utf8')) as { clips: string[] };
    const previous = VOICED.clips;
    VOICED.clips = new Set(clips);
    try {
      const expectClip = (key: string, actor: string) => {
        const clip = `${key}.${actor}`;
        expect(VOICED.clips.has(clip), key).toBe(true);
        expect(statSync(`${path}/${clip}.mp3`).size).toBeGreaterThan(512);
        return clip;
      };
      for (const [role, actor, count] of [
        ['otFrameBoss', 'rook', 30],
        ['otProvostBoss', 'prov', 16],
      ] as const) {
        let found = 0;
        RULES.forEach((rule, index) => {
          if (rule.concept !== role || !rule.voiced) return;
          const clip = expectClip(rule.id, actor);
          expect(clipFor(index, {}, VOICE_INDEX.t2)).toBe(clip);
          expect(clipFor(index, {}, 0)).toBe(clip);
          found++;
        });
        expect(found).toBe(count);
      }
      for (const [key, actor] of [
        ['ot.provost.intro', 'gwhit'],
        ['ot.provost.replacement', 'gwhit'],
        ['ot.provost.death', 'prov'],
        ['ot.item9.charge.2', 'i9'],
        ['ot.item9.leap.3', 'i9'],
        ['ot.item9.coreOpen.1', 'i9'],
      ] as const) {
        expect(relayClip(key, actor === 'i9' ? VOICE_INDEX.i9 : 0)).toBe(expectClip(key, actor));
      }
    } finally {
      VOICED.clips = previous;
    }
  });
});
