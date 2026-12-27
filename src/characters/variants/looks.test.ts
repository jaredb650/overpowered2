import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { archetypeById } from '../archetypes';
import { modelsOf, rankLook, VARIANT_IDS, VARIANTS } from './looks';

const DIR = 'public/assets/characters';
const manifest = JSON.parse(readFileSync(`${DIR}/manifest.json`, 'utf8')) as { models: Record<string, { file: string }> };
const ROLLS = [0, 0.2, 0.5, 0.7, 0.99];

describe('the regular troops\' subtypes', () => {
  it('has every model baked, with both atlases beside it', () => {
    const all = new Set(VARIANT_IDS.flatMap(id => [
      ...modelsOf(id),
      ...(['conscript', 'regular', 'veteran'] as const).flatMap(rank => [true, false].flatMap(h => ROLLS.flatMap(roll => {
        const l = rankLook(id, rank, h, roll);
        return [l.body, l.head, ...l.extra.map(w => w.model)].filter((m): m is string => !!m);
      }))),
    ]));
    const missing = [...all].filter(m => !manifest.models[m] || !['.bin', '.a.png', '.n.png'].every(x => existsSync(`${DIR}/${m}${x}`)));
    expect(missing).toEqual([]);
  });

  it('stands on a body of its own family', () => {
    for (const id of VARIANT_IDS) expect(() => archetypeById(VARIANTS[id].body)).not.toThrow();
    // Each family keeps its one colour, whichever body is under the kit.
    for (const [light, full] of [['trooperLight', 'trooper'], ['gunnerLight', 'gunner']] as const) expect(archetypeById(light).accent).toEqual(archetypeById(full).accent);
  });

  it('never puts a beret on a conscript, or on a veteran who has his helmet', () => {
    for (const id of VARIANT_IDS) for (const roll of ROLLS) {
      expect(rankLook(id, 'conscript', false, roll).head).not.toBe('vetBeret');
      expect(rankLook(id, 'veteran', true, roll).head).not.toBe('vetBeret');
      expect(rankLook(id, 'regular', false, roll).head).not.toBe('vetBeret');
    }
    expect(rankLook('rifleman', 'veteran', false, 0).head).toBe('vetBeret');
  });

  it('gives a bare-headed conscript the field cap or nothing, and less plate', () => {
    const heads = new Set(ROLLS.map(r => rankLook('rifleman', 'conscript', false, r).head));
    expect(heads).toEqual(new Set(['patrolCap', null]));
    expect(rankLook('rifleman', 'conscript', true, 0).body).toBe('trooperLight');
    expect(rankLook('rifleman', 'veteran', true, 0).body).toBe('trooper');
  });

  it('hangs a veteran\'s pouches only where his kit leaves room', () => {
    for (const id of VARIANT_IDS) {
      const extra = rankLook(id, 'veteran', true, 0).extra;
      for (const w of extra) expect(VARIANTS[id].worn.some(o => o.bone === w.bone)).toBe(false);
    }
  });
});
