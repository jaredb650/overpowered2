import { describe, expect, it } from 'vitest';
import { placeholder } from './placeholder';
import { allowedScenes, bodyOffered, pickScene } from './pick';
import type { ExecId, ExecScene, PickFacts } from './scene';

const real = (id: ExecId, o: Partial<ExecScene> = {}): ExecScene => ({ ...placeholder(id), placeholder: false, ...o });
const facts = (o: Partial<PickFacts> = {}): PickFacts => ({
  body: 'stand', state: 'mortal', headWhole: true, armR: true, armL: true, lane: true, weapon: 'smg', type: 'trooper', ...o,
});

describe('which execution (spec section 4)', () => {
  it('a body is offered only when some scene lists it: the floor placeholders list none', () => {
    const all = (['pistol', 'knife', 'grenade', 'headRip', 'floorPistol', 'floorKnife'] as const).map(placeholder);
    expect(bodyOffered(all, 'stand')).toBe(true);
    expect(bodyOffered(all, 'kneel')).toBe(true);
    expect(bodyOffered(all, 'floor')).toBe(false);
  });
  it('placeholders weigh 0 once any real scene is allowed', () => {
    const list = [placeholder('knife'), real('pistol'), placeholder('headRip')];
    for (let i = 0; i < 50; i++) expect(pickScene(list, facts(), [], null, i / 50)!.id).toBe('pistol');
  });
  it('a scene\'s own condition rules it out (head whole for the pistol)', () => {
    const list = [real('pistol', { allowed: f => f.headWhole }), real('knife')];
    expect(allowedScenes(list, facts({ headWhole: false })).map(s => s.id)).toEqual(['knife']);
  });
  it('a pistol in hand makes the pistol three times as likely', () => {
    const list = [real('pistol'), real('knife')];
    let pistol = 0;
    const n = 4000;
    for (let i = 0; i < n; i++) if (pickScene(list, facts({ weapon: 'ultramag' }), [], null, (i + 0.5) / n)!.id === 'pistol') pistol++;
    expect(pistol / n).toBeCloseTo(0.75, 2);
  });
  it('never the same one three times running, over 1,000 seeded picks', () => {
    const list = [real('pistol'), real('knife'), real('grenade'), real('headRip')];
    const recent: ExecId[] = [];
    const seq: ExecId[] = [];
    for (let i = 0; i < 1000; i++) {
      const s = pickScene(list, facts({ weapon: 'ultramag' }), recent)!;
      seq.push(s.id);
      recent.push(s.id);
      if (recent.length > 2) recent.shift();
    }
    for (let i = 2; i < seq.length; i++) expect(seq[i] === seq[i - 1] && seq[i] === seq[i - 2]).toBe(false);
  });
  it('the lab can force a kind, when it is allowed', () => {
    const list = [real('pistol'), placeholder('headRip')];
    expect(pickScene(list, facts(), [], 'headRip')!.id).toBe('headRip');
    expect(pickScene(list, facts(), [], 'knife')!.id).toBe('pistol');
  });
});
