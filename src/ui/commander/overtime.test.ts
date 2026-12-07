/** Endless Humans Overtime, piece 1A: the handover, the form's two answers, the rate, the pay and the endings (overtime.ts). */
import { describe, expect, it, vi } from 'vitest';
import { CALL_INS_ON_SALE } from '../../enemies/outpost/overtime/plan';
import { FINAL_WAVE } from '../../enemies/commander/adaptations';
import { Commander } from '../../enemies/commander';
import { EventBus } from '../../core/events';
import type { GameEvents } from '../../core/contracts';
import type { WavePhase } from '../../core/gameplay';
import { killPayIn, lockWave, wavePayIn } from '../../contracts/shop/data';
import { chipOffers, implantOffers, modOffers, supplyOffers, weaponOffers, type ShopView } from '../../contracts/shop/rules';
import { STARTING_WEAPONS } from '../../weapons/data';
import {
  acceptedPages, acceptOvertime, clockedOutPages, clockOut, deathEnding, diedPages, handoverPages, isOvertimeRound, offersOvertime, OVERTIME_TEXT,
  overtimeBanner, overtimeEndedBand, overtimeEndedLine, overtimeRate, THEATRE, type OvertimeLoop,
} from './overtime';

const party = (phase: WavePhase = 'intermission', nextWaveIn = 41, withLoop = true) => {
  const events = new EventBus<GameEvents>();
  const seen: { type: string; payload: unknown }[] = [];
  for (const type of ['overtime:choice', 'overtime:ended', 'overtime:offered'] as const) events.on(type, p => seen.push({ type, payload: p }));
  const enterOvertime = vi.fn();
  const waves: OvertimeLoop = withLoop ? { phase, nextWaveIn, enterOvertime } : { phase, nextWaveIn };
  return { host: { events, waves }, seen, enterOvertime, waves };
};

describe('who is offered Overtime', () => {
  it('is Endless Humans alone: never a mission, never co-op yet, never another contract', () => {
    expect(offersOvertime('outpost', null, false)).toBe(true);
    expect(offersOvertime('outpost', 'campaign', false)).toBe(false);
    expect(offersOvertime('outpost', null, true)).toBe(false);
    for (const other of ['crucible', 'rooftop', 'badlands', 'endless_war', 'defense', 'campaign'] as const) {
      expect(offersOvertime(other, null, false), other).toBe(false);
    }
  });
});

describe('the handover', () => {
  it('is Theatre Command in two pages and then the Council\'s objection, in the script\'s words', () => {
    const pages = handoverPages();
    expect(pages.map(p => p.speaker)).toEqual(['theatre', 'theatre', 'council']);
    expect(pages.flatMap(p => p.parts.map(x => x.text))).toEqual([...OVERTIME_TEXT.handover, ...OVERTIME_TEXT.objection]);
    expect(pages[0]!.parts[0]!.text).toBe('This is Theatre Command. The Outpost\'s commander is dead. From now on, you deal with me.');
    expect(THEATRE).toEqual({ name: 'Gen. Whitcombe', tag: 'Theatre Command' });
  });

  it('keeps every spoken line under 110 characters, Theatre\'s with its recording, the Council\'s as text, and never names him', () => {
    const pages = [...handoverPages(), ...acceptedPages(), ...clockedOutPages(), ...diedPages()];
    const all = pages.flatMap(p => p.parts);
    expect(all.length).toBe(12);
    for (const p of pages) {
      for (const part of p.parts) {
        expect(part.text.length, part.text).toBeLessThan(110);
        // The Council's Overtime lines wait for a Council recording session; Theatre's are recorded under their own ids.
        expect(part.clip, part.id).toBe(p.speaker === 'theatre' ? part.id : null);
        expect(part.text).not.toMatch(/Whitcombe/);
      }
    }
    expect(new Set(all.map(p => p.id)).size).toBe(all.length);
  });

  it('offers accept or clock out, and says Overtime ends only in death', () => {
    const f = OVERTIME_TEXT.form;
    expect([f.accept, f.clockOut]).toEqual(['Accept overtime', 'Clock out']);
    expect(f.body.join(' ')).toContain('ends only on the death of the contractor');
  });
});

describe('the answers', () => {
  it('accept: one choice, Overtime entered once, and a 60 s break', () => {
    const { host, seen, enterOvertime, waves } = party('intermission', 41);
    acceptOvertime(host, null);
    expect(seen).toEqual([{ type: 'overtime:choice', payload: { answer: 'accept', by: null } }]);
    expect(enterOvertime).toHaveBeenCalledTimes(1);
    expect(waves.nextWaveIn).toBe(60);
  });

  it('accept before round 10 is clear leaves the break to the clear, and works without the wave piece', () => {
    const early = party('clearing', 0);
    acceptOvertime(early.host, null);
    expect(early.waves.nextWaveIn).toBe(0);
    expect(early.enterOvertime).toHaveBeenCalledTimes(1);
    const bare = party('intermission', 12, false);
    expect(() => acceptOvertime(bare.host, 'KESTREL')).not.toThrow();
    expect(bare.waves.nextWaveIn).toBe(60);
    expect(bare.seen[0]!.payload).toEqual({ answer: 'accept', by: 'KESTREL' });
  });

  it('clock out: the win, the waves untouched, and no Overtime ending (Overtime only ends in death)', () => {
    const { host, seen, enterOvertime, waves } = party('intermission', 41);
    clockOut(host, null);
    expect(seen).toEqual([{ type: 'overtime:choice', payload: { answer: 'clockOut', by: null } }]);
    expect(enterOvertime).not.toHaveBeenCalled();
    expect(waves.nextWaveIn).toBe(41);
  });
});

describe('the Commander\'s last break', () => {
  // `intermission` with him dead reads nothing else of the Commander.
  const breakAfter = (wave: number): number => Commander.prototype.intermission.call({ disabled: false, person: { dead: true } } as unknown as Commander, wave, 8);

  it('is the 60 s an accepted Overtime starts with, after round 10 only; Overtime\'s own breaks are the ordinary ones', () => {
    expect(breakAfter(FINAL_WAVE)).toBe(60);
    expect(breakAfter(11)).toBe(8);
    expect(breakAfter(25)).toBe(8);
  });
});

describe('score and pay in Overtime', () => {
  it('scores x1 to round 10, x1.5 in rounds 11-20 and x2 from 21, in Endless Humans only', () => {
    for (let r = 1; r <= 10; r++) expect(overtimeRate('outpost', r)).toBe(1);
    for (let r = 11; r <= 20; r++) expect(overtimeRate('outpost', r)).toBe(1.5);
    for (const r of [21, 30, 99]) expect(overtimeRate('outpost', r)).toBe(2);
    for (const r of [5, 15, 25]) {
      expect(overtimeRate('crucible', r)).toBe(1);
      expect(overtimeRate('rooftop', r)).toBe(1);
    }
    expect(isOvertimeRound('outpost', 10)).toBe(false);
    expect(isOvertimeRound('outpost', 11)).toBe(true);
  });

  it('pays a cleared round 160 x round to 10, then a flat 1,600; a kill 30 in Overtime', () => {
    for (let r = 1; r <= 10; r++) expect(wavePayIn('outpost', r)).toBe(160 * r);
    for (let r = 11; r <= 60; r++) expect(wavePayIn('outpost', r)).toBe(1_600);
    // The modes that share the pay table keep theirs.
    expect(wavePayIn('rooftop', 15)).toBe(2_400);
    expect(wavePayIn('endless_war', 15)).toBe(2_400);
    expect(killPayIn('outpost', false, 10)).toBe(20);
    expect(killPayIn('outpost', true, 10)).toBe(30);
    expect(killPayIn('outpost', false)).toBe(20);
    expect(killPayIn('outpost', false, 12)).toBe(30);
    expect(killPayIn('outpost', true, 12)).toBe(40);
    expect(killPayIn('rooftop', false, 12)).toBe(20);
  });

  it('leaves every shop lock where it was: all on sale by the break after wave 9', () => {
    for (const w of [1, 5, 9, 12, 18, 40]) expect(lockWave('outpost', w)).toBeLessThanOrEqual(FINAL_WAVE - 1);
  });

  it('sells no call-in: no Endless Humans shop row is one, however far into Overtime', () => {
    expect(CALL_INS_ON_SALE).toBe(false);
    const view: ShopView = {
      credits: 1_000_000, inBreak: true, cleared: 30, owned: new Set(STARTING_WEAPONS), mods: new Set(), fitted: new Set(),
      implants: new Set(), implantsFitted: new Set(), slots: 1, chips: new Set(), chipsFitted: [], chipSlots: 1,
    };
    const kinds = new Set([...weaponOffers(view), ...modOffers(view), ...implantOffers(view), ...chipOffers(view), ...supplyOffers(view)].map(o => o.act.kind as string));
    expect(kinds.size).toBeGreaterThan(3);
    for (const kind of kinds) expect(kind).not.toMatch(/call/i);
  });
});

describe('the banner and the end', () => {
  it('reads ROUND n over overtime, the men and the rate, short enough for the band', () => {
    expect(overtimeBanner(11, 30)).toEqual({ title: 'ROUND 11', sub: 'overtime · 30 hostile · ×1.5', boss: false });
    expect(overtimeBanner(21, 70).sub).toBe('overtime · 70 hostile · ×2');
    expect([18, 24, 30].map(r => overtimeBanner(r, 40).boss)).toEqual([true, true, true]);
    expect([17, 19, 23].map(r => overtimeBanner(r, 40).boss)).toEqual([false, false, false]);
  });

  it('ends a death in round 12 as OVERTIME ENDED, round 12, contract fulfilled', () => {
    expect(overtimeEndedBand(12)).toEqual({ title: 'OVERTIME ENDED', sub: 'round 12 · contract fulfilled' });
    expect(overtimeEndedLine(12)).toBe('Contract fulfilled · Overtime ended, round 12');
  });

  it('keeps the win for any death after his, and names an Overtime death\'s round (11 in the break after accepting)', () => {
    // Before his death: an ordinary death, as ever.
    expect(deathEnding(false, false, 'outpost', 7)).toEqual({ contractDone: false, overtimeRound: 0 });
    // After it, the form not yet answered: the win is kept, no Overtime.
    expect(deathEnding(true, false, 'outpost', FINAL_WAVE)).toEqual({ contractDone: true, overtimeRound: 0 });
    // Accepted, dead in the 60 s break: Overtime ended in round 11.
    expect(deathEnding(true, true, 'outpost', FINAL_WAVE)).toEqual({ contractDone: true, overtimeRound: 11 });
    expect(deathEnding(true, true, 'outpost', 12)).toEqual({ contractDone: true, overtimeRound: 12 });
    // A dev jump straight into Overtime.
    expect(deathEnding(false, false, 'outpost', 20)).toEqual({ contractDone: true, overtimeRound: 20 });
    // Never anywhere else.
    expect(deathEnding(false, false, 'crucible', 25)).toEqual({ contractDone: false, overtimeRound: 0 });
  });
});
