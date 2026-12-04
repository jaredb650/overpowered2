import { describe, expect, it } from 'vitest';
import { FINAL_WAVE, ADAPTATIONS, TRICKS } from '../../commander/adaptations';
import { MAX_ALIVE } from '../../waves';
import { MAX_HOSTILE, MAX_SQUAD, waveStrength } from '../doctrine';
import {
  AFTER_ROUND_10, CALL_INS_ON_SALE, FIRST_OT_ROUND, ITEM9_CHANCE, ITEM9_FROM, OT_MAX_ALIVE, OT_MAX_MEN, RETIRED, ROSTER, ROUND_10,
  STRIKES, TROOPS, TROOP_IDS, overtimeRound, rosterEntry, sheetOf, statWave, stepAt, type MiniBoss, type StrikeKind,
  type TroopId, type Way,
} from './plan';

// Section 2.3's table (docs/proposals/endless-humans-overtime.md), rounds 11-30 as written, then 31-40 from "Round 31 and
// beyond". Ways: G gates, R ropes, P parachutes. Strike spacing marked * is the plan's own number (2.3 or 2.4); the rest are
// the straight line between them (header call 6).
type Sky = { kinds: number; every: number | null; dg: boolean; support: boolean };
type Row = [round: number, men: number, atOnce: number, squad: number, ways: string, sky: Sky, boss: Partial<MiniBoss> | null, troops: TroopId[]];
const none: Sky = { kinds: 0, every: null, dg: false, support: false };
const s = (kinds: number, every: number, dg = true, support = false): Sky => ({ kinds, every, dg, support });
const H = (n: number): Partial<MiniBoss> => ({ kind: 'helicopter', helicopters: n, jets: 0, tanks: 0 });
const J = (n: number): Partial<MiniBoss> => ({ kind: 'jets', helicopters: 0, jets: n, tanks: 0 });
const T = (n: number): Partial<MiniBoss> => ({ kind: 'tank', helicopters: 0, jets: 0, tanks: n });

const TABLE: Row[] = [
  [11, 30, 22, 7, 'GR', none, null, ['moraleOfficer']],
  [12, 34, 22, 7, 'GRP', s(1, 40, false), null, ['airLiaison', 'optic']], // * 40 s at round 12 (2.4)
  [13, 38, 22, 7, 'GRP', s(1, 38), null, ['flameTrooper']],
  [14, 25, 26, 8, 'GRP', none, H(1), []],
  [15, 46, 26, 8, 'GRP', s(2, 34), null, ['weaponsTeam']],
  [16, 50, 26, 8, 'GRP', s(3, 32), null, ['linkedPair']], // Item 9 is a chance per wave now (R1)
  [17, 32, 26, 8, 'GRP', none, J(2), []],
  [18, 58, 26, 8, 'GRP', s(4, 28), null, []],
  [19, 62, 26, 8, 'GRP', s(4, 26), null, ['heavySuit']],
  [20, 40, 30, 9, 'GRP', none, T(1), []],
  [21, 70, 30, 9, 'GRP', s(4, 22), null, []], // *
  [22, 74, 30, 9, 'GRP', s(4, 21, true, true), null, ['beltTroopers']],
  [23, 47, 30, 9, 'GRP', none, H(2), []],
  [24, 82, 30, 9, 'GRP', s(4, 19), null, []],
  [25, 86, 30, 9, 'GRP', s(4, 18, true, true), null, []], // *
  [26, 54, 34, 10, 'GRP', none, J(3), []],
  [27, 94, 34, 10, 'GRP', s(4, 16.4), null, []],
  [28, 98, 34, 10, 'GRP', s(4, 15.6, true, true), null, []],
  [29, 61, 34, 10, 'GRP', none, { kind: 'combined', tanks: 1, helicopters: 1, jets: 2 }, []],
  [30, 106, 34, 10, 'GRP', s(4, 14), null, []], // *
  [31, 110, 34, 10, 'GRP', s(4, 14, true, true), null, []],
  [32, 68, 34, 10, 'GRP', none, H(2), []],
  [33, 118, 34, 10, 'GRP', s(4, 14), null, []],
  [34, 120, 34, 10, 'GRP', s(4, 14, true, true), null, []],
  [35, 72, 34, 10, 'GRP', none, J(3), []],
  [36, 120, 34, 10, 'GRP', s(4, 14), null, []],
  [37, 120, 34, 10, 'GRP', s(4, 14, true, true), null, []],
  [38, 72, 34, 10, 'GRP', none, T(2), []],
  [39, 120, 34, 10, 'GRP', s(4, 14), null, []],
  [40, 120, 34, 10, 'GRP', s(4, 14, true, true), null, []],
];

const KINDS: readonly StrikeKind[] = ['shelling', 'strafe', 'rocket', 'bombs'];
const WAY_LETTER: Record<Way, string> = { gate: 'G', rope: 'R', parachute: 'P' };

describe('overtimeRound: section 2.3, row by row', () => {
  it.each(TABLE)('round %i', (round, men, atOnce, squad, ways, sky, boss, troops) => {
    const r = overtimeRound(round);
    expect(r.round).toBe(round);
    expect(r.men).toBe(men);
    expect(r.atOnce).toBe(atOnce);
    expect(r.biggestSquad).toBe(squad);
    expect(r.ways.map(w => WAY_LETTER[w]).join('')).toBe(ways);
    expect(r.sky.strikes).toEqual(KINDS.slice(0, sky.kinds));
    expect(r.sky.strikeEvery).toBe(sky.every);
    expect(r.sky.doorGunner).toBe(sky.dg);
    expect(r.sky.supportHelicopter).toBe(sky.support);
    if (boss) expect(r.miniBoss).toEqual(boss);
    else expect(r.miniBoss).toBeNull();
    expect(r.clockOutAfter).toBe(boss !== null);
    expect(r.newTroops).toEqual(troops);
  });

  it('covers exactly 11 to 40', () => {
    expect(TABLE.map(t => t[0])).toEqual(Array.from({ length: 30 }, (_, i) => i + 11));
  });

  it('starts right after the Commander and rejects his rounds', () => {
    expect(FIRST_OT_ROUND).toBe(FINAL_WAVE + 1);
    expect(() => overtimeRound(10)).toThrow(RangeError);
    expect(() => overtimeRound(11.5)).toThrow(RangeError);
    expect(() => overtimeRound(Number.NaN)).toThrow(RangeError);
  });

  it("round 10's base matches the game", () => {
    expect(ROUND_10.men).toBe(waveStrength(FINAL_WAVE));
    expect(ROUND_10.atOnce).toBe(MAX_HOSTILE);
    expect(ROUND_10.biggestSquad).toBe(MAX_SQUAD);
  });
});

describe('the rules behind the table', () => {
  it('ways in: shares by band, sum 100, a way in the list always has a share', () => {
    const want: [number, number, number, number][] = [
      [11, 60, 40, 0], [12, 40, 30, 30], [13, 40, 30, 30], [14, 40, 30, 30], [15, 30, 35, 35], [24, 30, 35, 35],
      [25, 20, 40, 40], [30, 20, 40, 40], [60, 20, 40, 40],
    ];
    for (const [n, g, rp, p] of want) expect(overtimeRound(n).shares).toEqual({ gate: g, rope: rp, parachute: p });
    for (let n = 11; n <= 80; n++) {
      const r = overtimeRound(n);
      expect(r.shares.gate + r.shares.rope + r.shares.parachute).toBe(100);
      for (const w of ['gate', 'rope', 'parachute'] as const) expect(r.ways.includes(w)).toBe(r.shares[w] > 0);
    }
    expect(overtimeRound(14).firstWay).toBe('rope');
    for (let n = 11; n <= 40; n++) if (n !== 14) expect(overtimeRound(n).firstWay).toBeNull();
  });

  it('strikes: overlap and the 3 s gap from round 24; none on mini-boss rounds; spacing never rises', () => {
    for (let n = 11; n <= 60; n++) {
      const r = overtimeRound(n);
      expect(r.sky.minMarkGap).toBe(n < 24 ? 3 : 0);
      expect(r.sky.overlap).toBe(n >= 24 && !r.miniBoss);
      if (r.miniBoss) expect(r.sky.strikes).toEqual([]);
    }
    let last = Infinity;
    for (let n = 12; n <= 60; n++) {
      const e = overtimeRound(n).sky.strikeEvery;
      if (e === null) continue;
      expect(e).toBeLessThanOrEqual(last);
      expect(e).toBeGreaterThanOrEqual(14);
      last = e;
    }
  });

  it('caps: 120 men from round 34, 48 alive, at once and squads hold, mini-bosses at their caps', () => {
    expect(OT_MAX_ALIVE).toBe(MAX_ALIVE);
    for (let n = 11; n <= 300; n++) {
      const r = overtimeRound(n);
      expect(r.men).toBeLessThanOrEqual(OT_MAX_MEN);
      expect(r.maxAlive).toBe(48);
      expect(r.atOnce).toBeLessThanOrEqual(34);
      expect(r.atOnce).toBeLessThan(r.maxAlive);
      expect(r.biggestSquad).toBeLessThanOrEqual(10);
      if (!r.miniBoss) expect(r.men).toBe(Math.min(120, 26 + 4 * (n - 10)));
      else {
        expect(r.men).toBe(Math.round(0.6 * Math.min(120, 26 + 4 * (n - 10))));
        expect(r.miniBoss.helicopters).toBeLessThanOrEqual(2);
        expect(r.miniBoss.jets).toBeLessThanOrEqual(3);
        expect(r.miniBoss.tanks).toBeLessThanOrEqual(2);
      }
    }
    expect(overtimeRound(33).men).toBe(118);
    expect(overtimeRound(34).men).toBe(120);
    // The cycle past the table: helicopter, jets, tank, combined, each one more up to the caps.
    expect(overtimeRound(41).miniBoss).toEqual({ kind: 'combined', helicopters: 2, jets: 2, tanks: 1 });
    expect(overtimeRound(53).miniBoss).toEqual({ kind: 'combined', helicopters: 2, jets: 3, tanks: 1 });
    expect(overtimeRound(65).miniBoss).toEqual({ kind: 'combined', helicopters: 2, jets: 3, tanks: 2 });
    expect(overtimeRound(77).miniBoss).toEqual({ kind: 'combined', helicopters: 2, jets: 3, tanks: 2 });
  });

  it('men stay men: stats hold at round 10', () => {
    expect(statWave(9)).toBe(9);
    expect(statWave(10)).toBe(10);
    expect(statWave(30)).toBe(10);
    expect(statWave(500)).toBe(10);
  });

  it('mood, score, pay, training', () => {
    const mood = (n: number) => overtimeRound(n).mood;
    expect([11, 13, 14, 19, 20, 29, 30, 99].map(mood)).toEqual(['measured', 'measured', 'stern', 'stern', 'lavish', 'lavish', 'unbounded', 'unbounded']);
    expect(overtimeRound(20).scoreRate).toBe(1.5);
    expect(overtimeRound(21).scoreRate).toBe(2);
    expect(overtimeRound(11).clearScore).toBe(500 + 150 * 11);
    expect(overtimeRound(14).clearScore).toBe(500 + 150 * 14 + 400);
    for (let n = 11; n <= 60; n++) {
      const r = overtimeRound(n);
      expect(r.clearCredits).toBe(1600);
      expect(r.killCredits).toBe(30);
      expect(r.ranks[0] + r.ranks[1] + r.ranks[2] + r.ranks[3]).toBeCloseTo(1, 9);
      expect(r.ranks[0]).toBe(0);
      if (n >= 30) expect(r.ranks[1]).toBe(0);
    }
    expect(overtimeRound(30).ranks).toEqual([0, 0, 0.575, 0.425]);
  });

  it('revisions: no call-ins on sale, no boss yet, Item 9 a chance per wave', () => {
    expect(CALL_INS_ON_SALE).toBe(false);
    for (let n = 11; n <= 60; n++) {
      const r = overtimeRound(n);
      expect(r.callInsOnSale).toBe(false);
      expect(r.boss).toBeNull();
      expect(r.item9Chance).toBe(n >= ITEM9_FROM ? ITEM9_CHANCE : 0);
      expect(r.newTroops).not.toContain('item9');
      expect(r.authorise).not.toContainEqual({ kind: 'troop', troop: 'item9' });
    }
    expect(ITEM9_CHANCE).toBeGreaterThan(0);
    expect(ITEM9_CHANCE).toBeLessThanOrEqual(1);
    const nine = overtimeRound(40).troops.find(t => t.troop === 'item9')!;
    expect(nine).toMatchObject({ alive: 1, perRound: 1 });
    expect(overtimeRound(ITEM9_FROM - 1).troops.some(t => t.troop === 'item9')).toBe(false);
  });

  it('authorisations: each new thing once, in the round it first appears', () => {
    const seen = new Set<string>();
    for (let n = 11; n <= 60; n++) for (const a of overtimeRound(n).authorise) {
      const key = JSON.stringify(a);
      expect(seen.has(key)).toBe(false);
      seen.add(key);
    }
    expect(overtimeRound(11).authorise).toEqual([{ kind: 'way', way: 'rope' }, { kind: 'troop', troop: 'moraleOfficer' }]);
    expect(overtimeRound(12).authorise).toEqual([
      { kind: 'way', way: 'parachute' }, { kind: 'strike', strike: 'shelling' },
      { kind: 'troop', troop: 'airLiaison' }, { kind: 'troop', troop: 'optic' },
    ]);
    expect(overtimeRound(13).authorise).toContainEqual({ kind: 'doorGunner' });
    expect(overtimeRound(14).authorise).toEqual([{ kind: 'miniBoss', boss: 'helicopter' }]);
    expect(overtimeRound(29).authorise).toEqual([{ kind: 'miniBoss', boss: 'combined' }]);
    for (const k of KINDS) expect(overtimeRound(STRIKES[k].from).authorise).toContainEqual({ kind: 'strike', strike: k });
  });
});

describe('troops and rationing', () => {
  it('the roster is section 3: 25 troops, numbered in order, ids unique', () => {
    expect(ROSTER.map(t => t.n)).toEqual(Array.from({ length: 25 }, (_, i) => i + 1));
    expect(new Set(TROOP_IDS).size).toBe(25);
    expect(ROSTER.filter(t => t.batch === 1).map(t => t.id).sort()).toEqual(
      ['flameTrooper', 'item9', 'linkedPair', 'moraleOfficer', 'optic', 'weaponsTeam'],
    );
  });

  it('batch 2 may come from round 18; batch 4 needs the owner', () => {
    for (const t of ROSTER.filter(x => x.batch === 2)) expect(t.debut ?? t.earliest).toBe(t.id === 'heavySuit' ? 19 : 18);
    expect(overtimeRound(17).scheduled).not.toContain('paymaster');
    expect(overtimeRound(18).scheduled).toContain('paymaster');
    for (const t of ROSTER) expect(t.needsOwnerGo).toBe(t.batch === 4);
    expect(rosterEntry('grenadier').earliest).toBeNull();
    expect(overtimeRound(60).scheduled).not.toContain('grenadier');
  });

  it('a Heavy Suit every round from 27', () => {
    expect(overtimeRound(26).everyRound).toEqual([]);
    expect(overtimeRound(27).everyRound).toEqual(['heavySuit']);
    expect(overtimeRound(40).everyRound).toEqual(['heavySuit']);
  });

  it('sheets: the first six and the Air Liaison, each matching its roster row', () => {
    expect(Object.keys(TROOPS).sort()).toEqual(['airLiaison', 'flameTrooper', 'item9', 'linkedPair', 'moraleOfficer', 'optic', 'weaponsTeam']);
    for (const [id, t] of Object.entries(TROOPS)) {
      expect(t.id).toBe(id);
      const e = rosterEntry(t.id);
      expect(t.from).toBe(e.debut ?? e.earliest);
      expect(t.from).toBeGreaterThanOrEqual(FIRST_OT_ROUND);
      expect(t.slowMoOnDeath).toBe(false);
      expect(t.ration.perSquad).toBeLessThanOrEqual(1);
      expect(stepAt(t.ration.alive, t.from)).toBeGreaterThan(0);
      expect(stepAt(t.ration.alive, t.from - 1)).toBe(0);
      expect(t.talk.concept.startsWith('ot.')).toBe(true);
    }
    expect(sheetOf('grenadier')).toBeUndefined();
    expect(TROOPS.flameTrooper.facts).toContain('ourFlamer');
    expect(TROOPS.moraleOfficer.capture.pays).toBe(900);
    expect(TROOPS.item9.capture.allowed).toBe(false);
    expect(TROOPS.item9.ration.perSquad).toBe(0);
    expect(TROOPS.weaponsTeam.men).toBe(2);
    expect(TROOPS.linkedPair.men).toBe(2);
  });

  it('rationing: one new troop a squad, elite caps, the plan\'s alive counts', () => {
    const cap = (n: number) => overtimeRound(n).eliteCap;
    expect([11, 19, 20, 29, 30, 80].map(cap)).toEqual([2, 2, 4, 4, 6, 6]);
    const open = (n: number, id: TroopId) => overtimeRound(n).troops.find(t => t.troop === id);
    expect(overtimeRound(11).troopsPerSquad).toBe(1);
    expect(open(12, 'flameTrooper')).toBeUndefined();
    expect(open(13, 'flameTrooper')!.alive).toBe(2);
    expect(open(20, 'flameTrooper')!.alive).toBe(3);
    expect(open(12, 'airLiaison')).toMatchObject({ alive: 1, perRound: 1 });
    expect(open(20, 'airLiaison')).toMatchObject({ alive: 2, perRound: 2 });
    expect(open(15, 'weaponsTeam')).toMatchObject({ alive: 1, perRound: 1 });
    expect(TROOPS.weaponsTeam.numbers.gunsOnMap).toBe(3);
    expect(open(11, 'moraleOfficer')!.alive).toBe(1);
    // Elites never outnumber the cap on their own counts.
    for (let n = 11; n <= 60; n++) {
      const r = overtimeRound(n);
      const elites = r.troops.filter(t => sheetOf(t.troop)!.cls === 'elite').reduce((a, t) => a + t.alive, 0);
      expect(elites).toBeLessThanOrEqual(r.eliteCap);
    }
  });
});

describe("the Commander's things after round 10", () => {
  it('sorts every answer and trick, and retires the devices the plan names', () => {
    const all = [...ADAPTATIONS.map(a => a.id), ...TRICKS.map(t => t.id)].sort();
    expect(Object.keys(AFTER_ROUND_10).sort()).toEqual(all);
    for (const id of ['mortars', 'jammers', 'decoys', 'mines', 'tripwires', 'claymores', 'snares', 'riggedPickups', 'riggedCasualties', 'riggedCorpses', 'barricades', 'falseChatter'] as const) {
      expect(RETIRED).toContain(id);
    }
    for (const id of ['spread', 'shotguns', 'helmets', 'noSurrender', 'manpads'] as const) expect(AFTER_ROUND_10[id]).toBe('keep');
  });
});
