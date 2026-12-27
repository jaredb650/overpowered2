import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../../../core/math';
import { ADAPTATIONS, FINAL_WAVE, TRICKS, type AdaptationId, type TrickId } from '../../commander/adaptations';
import { plansFor } from '../../commander/director';
import { waveScale } from '../../data';
import { fireRules, MIN_SQUAD } from '../doctrine';
import { cornerWeights, type CornerFacts } from '../flight';
import { RANKS } from '../rank';
import { buildSquad, composeOvertimeRound, keptOf, squadSizes, wayQuota } from './compose';
import { approachFrom, LAND_CLEAR, marksFor, pickMark } from './marks';
import {
  AFTER_ROUND_10, ITEM9_CHANCE, MARK_RULES, nextItem9Chance, OT_MAX_ALIVE, overtimeRound, RETIRED, statWave, WAYS, type Way,
} from './plan';
import { RETIRED_JOBS, retireCommander } from './retire';
import { SKY_LIMITS, SkySlots } from './sky';
import { item9Roll, registerTroop, troopSeats, TroopLedger, unregisterTroop } from './troops';
import type { Commander } from '../../commander';
import type { Outpost } from '../index';
import type { Enemy } from '../../Enemy';
import { seatsOf } from './compose';

const ROUNDS = [11, 12, 13, 14, 15, 17, 18, 20, 24, 25, 26, 30, 34, 40];
const ALL_HAVE = new Set<AdaptationId>(ADAPTATIONS.map(a => a.id));
const ALL_TRICKS = new Set<TrickId>(TRICKS.map(t => t.id));

describe('composing an Overtime round', () => {
  it('brings exactly the table\'s men, in squads of three up to the round\'s biggest', () => {
    for (const n of ROUNDS) {
      for (let seed = 1; seed <= 20; seed++) {
        const r = overtimeRound(n);
        const w = composeOvertimeRound(r, { roll: mulberry32(seed), have: ALL_HAVE, tricks: ALL_TRICKS });
        let men = 0;
        for (const s of w.squads) {
          men += s.members.length;
          expect(s.members.length, `round ${n} seed ${seed}`).toBeLessThanOrEqual(r.biggestSquad);
          if (!s.plan) expect(s.members.length).toBeGreaterThanOrEqual(MIN_SQUAD);
          expect(WAYS).toContain(s.way);
          expect(r.shares[s.way], `round ${n}: ${s.way} is not a way in this round`).toBeGreaterThan(0);
        }
        expect(men).toBe(r.men);
        expect(w.men).toBe(r.men);
      }
    }
  });

  it('sizes always sum to the men and stay in the band', () => {
    for (let men = 3; men <= 120; men++) {
      for (const big of [6, 7, 8, 9, 10]) {
        const sizes = squadSizes(men, big, mulberry32(men * 31 + big));
        expect(sizes.reduce((a, b) => a + b, 0)).toBe(men);
        for (const s of sizes) expect(s).toBeLessThanOrEqual(big);
        if (men >= MIN_SQUAD) for (const s of sizes) expect(s).toBeGreaterThanOrEqual(MIN_SQUAD);
      }
    }
  });

  it('builds sections of 7 to 10 from the templates, with a rifle up front and at most two of a heavy', () => {
    for (let seed = 1; seed <= 200; seed++) {
      const roll = mulberry32(seed);
      const size = 7 + (seed % 4);
      const s = buildSquad(size, 25, roll);
      expect(s).toHaveLength(size);
      for (const heavy of ['brute', 'rocketeer', 'riot'] as const) expect(s.filter(m => m === heavy).length).toBeLessThanOrEqual(2);
      expect(s.filter(m => m === 'warden').length).toBeLessThanOrEqual(1);
      expect(s).not.toContain('burner');
    }
  });

  it('splits squads by the table\'s shares within one squad', () => {
    for (const n of ROUNDS) {
      const r = overtimeRound(n);
      for (let squads = 1; squads <= 16; squads++) {
        const q = wayQuota(squads, r.shares);
        expect(q.gate + q.rope + q.parachute).toBe(squads);
        for (const w of WAYS) expect(Math.abs(q[w] - (squads * r.shares[w]) / 100)).toBeLessThan(1);
      }
    }
  });

  it('keeps the ways within 10 points of the table over 20 seeded rounds', () => {
    for (const n of [11, 13, 15, 25, 30]) {
      const r = overtimeRound(n);
      const got: Record<Way, number> = { gate: 0, rope: 0, parachute: 0 };
      let total = 0;
      for (let seed = 1; seed <= 20; seed++) {
        for (const s of composeOvertimeRound(r, { roll: mulberry32(seed) }).squads) {
          got[s.way]++;
          total++;
        }
      }
      for (const w of WAYS) expect(Math.abs((100 * got[w]) / total - r.shares[w]), `round ${n} ${w}`).toBeLessThanOrEqual(10);
    }
  });

  it('opens round 14 on ropes', () => {
    for (let seed = 1; seed <= 10; seed++) expect(composeOvertimeRound(overtimeRound(14), { roll: mulberry32(seed) }).squads[0]!.way).toBe('rope');
  });

  it('keeps only what his men learned: no retired team, kept teams by gate, shotgun pairs and no burner', () => {
    for (const n of [11, 20, 30]) {
      const w = composeOvertimeRound(overtimeRound(n), { roll: mulberry32(n), have: ALL_HAVE, tricks: ALL_TRICKS });
      for (const s of w.squads) {
        expect(s.members).not.toContain('burner');
        if (!s.plan) continue;
        expect(s.way).toBe('gate');
        for (const job of s.plan.jobs) expect(RETIRED_JOBS.has(job), job).toBe(false);
      }
      expect(w.squads.some(s => s.plan?.jobs[0] === 'manpads')).toBe(true);
      // Shotgun pairs: the kept `shotguns` answer swaps up to two rifles (never the first seat) for shotguns in every regular squad.
      const plain = composeOvertimeRound(overtimeRound(n), { roll: mulberry32(n), have: new Set([...ALL_HAVE].filter(a => a !== 'shotguns')), tricks: ALL_TRICKS });
      expect(plain.squads.length).toBe(w.squads.length);
      for (let i = 0; i < w.squads.length; i++) {
        const before = plain.squads[i]!.members;
        if (plain.squads[i]!.plan) continue;
        const count = (xs: readonly string[]): number => xs.filter(m => m === 'gunner').length;
        expect(count(w.squads[i]!.members)).toBe(count(before) + Math.min(2, Math.max(0, before.filter(m => m === 'trooper').length - (before.length >= 5 ? 3 : 2))));
      }
    }
  });

  it('every unit job a retired answer or trick would field is on the retired list', () => {
    const retiredHave = new Set<AdaptationId>(ADAPTATIONS.map(a => a.id).filter(id => AFTER_ROUND_10[id] === 'retire'));
    const retiredTricks = new Set<TrickId>(TRICKS.map(t => t.id).filter(id => AFTER_ROUND_10[id] === 'retire'));
    const keptJobs = new Set(plansFor(12, keptOf(ALL_HAVE), keptOf(ALL_TRICKS)).flatMap(p => p.jobs));
    for (const p of plansFor(12, retiredHave, retiredTricks)) for (const job of p.jobs) if (!keptJobs.has(job)) expect(RETIRED_JOBS.has(job), job).toBe(true);
    expect(RETIRED).toContain('playDead');
    expect(RETIRED).toContain('falseSurrender');
    expect(RETIRED).toHaveLength(21);
  });
});

describe('men stay men', () => {
  it('a man at round 30 has round 10\'s health, damage and speed scale', () => {
    for (const n of [11, 20, 30, 60]) expect(waveScale(statWave(n))).toEqual(waveScale(FINAL_WAVE));
  });

  it('aim goes by rank, never by round, and the fire rules stop growing at 11', () => {
    // Rank is the only thing aim reads (rank.ts); a veteran at 30 is a veteran at 10.
    for (const r of Object.values(RANKS)) expect(r.aim).toBeGreaterThan(0);
    expect(fireRules(30)).toEqual(fireRules(11));
    expect(fireRules(11).limit).toBe(fireRules(FINAL_WAVE).limit);
  });

  it('trains every squad veteran or better by round 30', () => {
    const r = overtimeRound(30).ranks;
    expect(r[0] + r[1]).toBe(0);
  });
});

describe('Item 9', () => {
  it('is never rolled on a machine or boss round, and grows with pity on ordinary rounds', () => {
    for (const n of [14, 17, 18, 20, 24, 30]) expect(overtimeRound(n).item9Chance).toBe(0);
    expect(overtimeRound(15).item9Chance).toBe(ITEM9_CHANCE);
    expect(nextItem9Chance(ITEM9_CHANCE, false)).toBeCloseTo(0.4);
    expect(nextItem9Chance(0.6, false)).toBeCloseTo(0.6);
    expect(nextItem9Chance(0.5, true)).toBe(ITEM9_CHANCE);
    let rolled = 0;
    for (let seed = 1; seed <= 400; seed++) if (composeOvertimeRound(overtimeRound(15), { roll: mulberry32(seed), item9Chance: 0.3 }).item9) rolled++;
    expect(rolled / 400).toBeGreaterThan(0.22);
    expect(rolled / 400).toBeLessThan(0.38);
    for (let seed = 1; seed <= 50; seed++) expect(composeOvertimeRound(overtimeRound(15), { roll: mulberry32(seed), item9Chance: 0 }).item9).toBe(false);
  });
});

describe('a cornered man\'s own fake surrender', () => {
  it('stays on the table in Overtime once surrender is back on', () => {
    const f: CornerFacts = {
      morale: 4, rank: 'regular', gives: RANKS.regular.gives, canSurrender: true, armed: true, grenade: true, pistol: true, wounded: 0.2,
      bravado: false, executed: 0, freed: 0, timeout: false, selfMissed: 0, selves: 0,
    };
    expect(cornerWeights(f).fake).toBeGreaterThan(0);
  });
});

describe('troop slots', () => {
  it('seats nobody until a troop is built, so every seat is an ordinary man', () => {
    const ledger = new TroopLedger();
    ledger.begin(overtimeRound(20));
    const w = composeOvertimeRound(overtimeRound(20), { roll: mulberry32(3), seat: s => ledger.seat(s) });
    expect(w.squads.every(s => s.troop === null)).toBe(true);
  });

  it('seats a built troop under its caps: one a squad, its per-round and alive caps, the elite cap', () => {
    registerTroop({ id: 'moraleOfficer', enlist: () => {} });
    registerTroop({ id: 'optic', enlist: () => {} });
    registerTroop({ id: 'linkedPair', enlist: () => {} });
    try {
      const ledger = new TroopLedger();
      const r = overtimeRound(16);
      ledger.begin(r);
      const w = composeOvertimeRound(r, { roll: mulberry32(9), seat: s => ledger.seat(s) });
      const seated = w.squads.map(s => s.troop).filter(Boolean);
      expect(seated.filter(t => t === 'moraleOfficer').length).toBeLessThanOrEqual(1);
      expect(seated.filter(t => t === 'optic').length).toBeLessThanOrEqual(1);
      // Optic and the pair are elites: at most 2 units before round 20.
      expect(seated.filter(t => t === 'optic' || t === 'linkedPair').length).toBeLessThanOrEqual(r.eliteCap);
      expect(seated.length).toBeGreaterThan(0);
      // The seat is a rifle, never the leader's first seat.
      expect(troopSeats(['trooper', 'trooper', 'gunner', 'trooper'], 2)).toEqual([3, 1]);
    } finally {
      unregisterTroop('moraleOfficer');
      unregisterTroop('optic');
      unregisterTroop('linkedPair');
    }
  });

  it('leaves the medic a seat beside the lead and the troop in every squad of three or more', () => {
    const ids = ['flameTrooper', 'airLiaison', 'weaponsTeam', 'moraleOfficer', 'optic', 'linkedPair'] as const;
    for (const id of ids) registerTroop({ id, enlist: () => {} });
    try {
      let seated = 0;
      for (let k = 0; k < 400; k++) {
        const r = overtimeRound(11 + (k % 20)), ledger = new TroopLedger();
        ledger.begin(r);
        const w = composeOvertimeRound(r, { roll: mulberry32(k + 1), have: new Set(k % 2 ? ['shotguns' as const] : []), seat: s => ledger.seat(s) });
        expect(w.men).toBe(w.squads.reduce((n, s) => n + s.members.length, 0));
        for (const s of w.squads) {
          if (s.troop) seated++;
          if (s.plan || s.members.length < 3) continue;
          const free = s.members.filter((m, i) => i > 0 && m === 'trooper' && (s.seats[i] === 'member' || s.seats[i] === 'radio')).length;
          expect(free, `${s.members.join(' ')} | ${s.seats.join(' ')}`).toBeGreaterThan(0);
        }
      }
      expect(seated).toBeGreaterThan(400);
    } finally {
      for (const id of ids) unregisterTroop(id);
    }
  });
});

describe('the marks (1C\'s, read from the map plans)', () => {
  it('has the finish line\'s counts on both maps, each mark under the ceiling', () => {
    for (const map of ['killhouse', 'office'] as const) {
      const m = marksFor(map)!;
      expect(m.hover.length).toBeGreaterThanOrEqual(MARK_RULES.minHover);
      expect(m.drop.length).toBeGreaterThanOrEqual(MARK_RULES.minDrop);
      expect(m.approaches.length).toBeGreaterThanOrEqual(MARK_RULES.minApproaches);
      for (const h of m.hover) expect(h.y + h.hover).toBeLessThan(m.ceiling);
    }
    expect(marksFor('range')).toBeNull();
  });

  it('never lands a squad on top of a player, and rests a used mark', () => {
    const m = marksFor('killhouse')!;
    const at = { x: m.drop[0]!.x, z: m.drop[0]!.z };
    const near = (k: { x: number; z: number }): number => Math.hypot(k.x - at.x, k.z - at.z);
    for (let seed = 1; seed <= 30; seed++) {
      const pick = pickMark(m.drop, near, new Map(), 0, mulberry32(seed))!;
      expect(near(pick)).toBeGreaterThanOrEqual(LAND_CLEAR);
    }
    const used = new Map(m.hover.slice(1).map(h => [h.id, 0] as const));
    const counts = new Map<string, number>();
    for (let seed = 1; seed <= 40; seed++) {
      const p = pickMark(m.hover, () => 30, used, 5, mulberry32(seed))!;
      counts.set(p.id, (counts.get(p.id) ?? 0) + 1);
    }
    expect(counts.get(m.hover[0]!.id)).toBe(40);
  });

  it('brings aircraft in along their heading, from behind it', () => {
    const p = approachFrom({ id: 'from-s', yaw: 0, altitude: 28 }, 0, 0, 100);
    // Yaw 0 travels down -Z, so it came from +Z.
    expect(p.z).toBeCloseTo(100);
    expect(p.y).toBe(28);
  });
});

describe('caps', () => {
  it('no round asks for more at once than the 48 bodies allow', () => {
    for (let n = 11; n <= 60; n++) expect(overtimeRound(n).atOnce).toBeLessThan(OT_MAX_ALIVE);
  });
});

describe('fix pass (Fable review)', () => {
  it('never lands two arrivals on one mark: a busy mark is a hard no, whatever its score', () => {
    const m = marksFor('killhouse')!;
    const busy = new Set(m.hover.slice(0, m.hover.length - 1).map(h => h.id));
    for (let seed = 1; seed <= 40; seed++) {
      const p = pickMark(m.hover, () => 30, new Map(), 0, mulberry32(seed), busy);
      expect(p!.id).toBe(m.hover[m.hover.length - 1]!.id);
    }
    expect(pickMark(m.hover, () => 30, new Map(), 0, mulberry32(1), new Set(m.hover.map(h => h.id)))).toBeNull();
  });

  it('rolls Item 9 only once he is built, keeps the pity still until then, and never while one is out', () => {
    // Not built: no roll, no pity, never coming.
    for (let seed = 1; seed <= 50; seed++) expect(item9Roll(0.3, 0.5, false, 0, mulberry32(seed))).toEqual({ chance: 0, comes: false, next: 0.5 });
    // Built, one already out: never two.
    for (let seed = 1; seed <= 50; seed++) expect(item9Roll(0.3, 0.6, true, 1, mulberry32(seed)).comes).toBe(false);
    // Machine and boss rounds (base 0): nothing.
    expect(item9Roll(0, 0.6, true, 0, () => 0).comes).toBe(false);
    // Built and clear: the running chance, with pity growing and resetting.
    expect(item9Roll(0.3, 0.4, true, 0, () => 0.99)).toEqual({ chance: 0.4, comes: false, next: 0.5 });
    expect(item9Roll(0.3, 0.4, true, 0, () => 0.1)).toEqual({ chance: 0.4, comes: true, next: 0.3 });
  });

  it('records Item 9 in the ledger when he arrives, so his alive cap holds', () => {
    const ledger = new TroopLedger();
    ledger.begin(overtimeRound(15));
    const body = { alive: true, uid: 77 } as unknown as Enemy;
    expect(ledger.alive('item9')).toBe(0);
    ledger.loose('item9', body);
    expect(ledger.alive('item9')).toBe(1);
    expect(ledger.troopOf(body)).toBe('item9');
    (body as { alive: boolean }).alive = false;
    expect(ledger.alive('item9')).toBe(0);
  });

  it('counts every aircraft up in one shared sky, by kind and in all', () => {
    const sky = new SkySlots();
    let a = true, b = true;
    sky.add('transport', () => a);
    expect(sky.room('transport')).toBe(true);
    sky.add('transport', () => b);
    expect(sky.count('transport')).toBe(2);
    expect(sky.room('transport')).toBe(false);
    // Another piece's machines fill the whole sky: no drop plane either.
    for (let i = 0; i < SKY_LIMITS.total - 2; i++) sky.add('helicopter', () => true);
    expect(sky.room('dropPlane')).toBe(false);
    a = false;
    expect(sky.count('transport')).toBe(1);
    expect(sky.room('dropPlane')).toBe(true);
    b = false;
    sky.reset();
    expect(sky.count()).toBe(0);
  });

  it('seats every squad: a leader first, a radio man on the first other rifle, a troop in its own seats', () => {
    expect(seatsOf({ members: ['trooper', 'gunner', 'trooper', 'brute', 'trooper'], troop: null })).toEqual(['leader', 'member', 'radio', 'member', 'member']);
    expect(seatsOf({ members: ['trooper', 'trooper', 'gunner', 'trooper'], troop: 'moraleOfficer' })).toEqual(['leader', 'radio', 'member', 'troop']);
    for (const s of composeOvertimeRound(overtimeRound(20), { roll: mulberry32(4) }).squads) {
      expect(s.seats).toHaveLength(s.members.length);
      expect(s.seats[0]).toBe('leader');
    }
  });

  it('keeps each way within one squad of its share in every round, not only over many', () => {
    for (const n of [11, 12, 13, 14, 15, 16, 19, 21, 25, 27, 30, 33, 40]) {
      const r = overtimeRound(n);
      for (let seed = 1; seed <= 10; seed++) {
        const w = composeOvertimeRound(r, { roll: mulberry32(seed) });
        const total = w.squads.length;
        for (const way of WAYS) {
          const got = w.squads.filter(s => s.way === way).length;
          expect(Math.abs(got - (total * r.shares[way]) / 100), `round ${n} seed ${seed} ${way}`).toBeLessThan(1);
        }
        if (r.firstWay) expect(w.squads[0]!.way).toBe(r.firstWay);
      }
    }
  });
});

describe('retireCommander', () => {
  /** The parts of the Commander and the Outpost the retirement touches, standing in, with a record of what was cleared. */
  function fake(fielded: readonly (AdaptationId | TrickId)[]) {
    const cleared: string[] = [];
    const have = new Set<string>(fielded.filter(id => ADAPTATIONS.some(a => a.id === id)));
    const tricks = new Set<string>(fielded.filter(id => TRICKS.some(t => t.id === id)));
    const units = { list: [] as { kind: string; s: object }[], drop(s: object) { this.list = this.list.filter(u => u.s !== s); }, setPlans(p: unknown[]) { cleared.push(`plans:${p.length}`); } };
    for (const kind of ['spotter', 'mortar', 'manpads', 'hider', 'possum', 'feign', 'sniper']) units.list.push({ kind, s: { kind } });
    const part = (name: string) => ({ reset: () => cleared.push(name), clear: () => cleared.push(name) });
    const orders = { ...part('orders'), nextAt: 0 };
    const c = {
      have, tricks, units, orders, devices: part('devices'), traps: part('traps'), barricades: part('barricades'), mortars: part('mortars'), jam: part('jam'),
      has: (id: string) => have.has(id), holds: (id: string) => have.has(id), hasTrick: (id: string) => tricks.has(id),
    };
    const o = { doctrine: { radioSilence: fielded.includes('radioSilence'), surrender: !(fielded.includes('noSurrender') || fielded.includes('falseSurrender')) } };
    return { c, o, cleared, orders, units };
  }

  it('retires the 21, keeps the 9, clears everything he laid and stops his orders', () => {
    const all = [...ADAPTATIONS.map(a => a.id), ...TRICKS.map(t => t.id)].filter(id => id !== 'noSurrender');
    const { c, o, cleared, orders, units } = fake(all);
    const out = retireCommander(c as unknown as Commander, o as unknown as Outpost);
    expect(out).toHaveLength(21);
    for (const id of RETIRED) {
      expect(c.has(id), id).toBe(false);
      expect(c.hasTrick(id), id).toBe(false);
    }
    for (const id of ['snipers', 'hiders', 'crossfire', 'smoke', 'spread', 'shotguns', 'manpads', 'helmets'] as const) expect(c.has(id), id).toBe(true);
    for (const part of ['devices', 'traps', 'barricades', 'mortars', 'jam', 'orders']) expect(cleared, part).toContain(part);
    expect(orders.nextAt).toBe(Infinity);
    expect(units.list.map(u => u.kind).sort()).toEqual(['hider', 'manpads', 'sniper']);
    expect(o.doctrine.radioSilence).toBe(false);
    // His ordered false surrender is gone, so surrender is back on.
    expect(o.doctrine.surrender).toBe(true);
  });

  it('leaves surrender off when he had turned it off for good (noSurrender stays)', () => {
    const { c, o } = fake(['noSurrender', 'falseSurrender', 'mines']);
    retireCommander(c as unknown as Commander, o as unknown as Outpost);
    expect(c.has('noSurrender')).toBe(true);
    expect(c.has('falseSurrender')).toBe(false);
    expect(o.doctrine.surrender).toBe(false);
  });
});
