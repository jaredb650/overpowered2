import { describe, expect, it } from 'vitest';
import type { EnemyId } from '../../core/gameplay';
import { mulberry32 } from '../../core/math';
import { composeOutpostWave } from '../../enemies/outpost/doctrine';
import { DEFAULT_RULES, ROSTER, SWARM_IDS, TALLOW_IDS, bossesFor } from '../../enemies/rules';
import { composeWave } from '../../enemies/waves';
import { PROVING_SURVIVAL_GATES } from '../../world/map/proving/plan';
import {
  ASSAULT_VEHICLE_CAP, BROKEN_BOSSES, CRUCIBLE_BOSSES, FAMILIES, FAMILY_OF, FAR_GATES, HUMANS_LAST_WAVE, LIMITS, assaultInfantry,
  assaultVehicles, bossRushBosses, cleanRules, crewFor, crucibleRulesFor, everyIdIn, gateChoices, humansWave, lastWave, presetRules,
  PRESETS, type WaveControlRules,
} from './rules';

/** `fn` on Math.random seeded with `seed`. */
function seeded<T>(seed: number, fn: () => T): T {
  const real = Math.random;
  Math.random = mulberry32(seed);
  try {
    return fn();
  } finally {
    Math.random = real;
  }
}

const off = (r: WaveControlRules, ...fams: (typeof FAMILIES)[number][]): WaveControlRules => {
  const out = { ...r, families: { ...r.families } };
  for (const f of fams) out.families[f] = false;
  return cleanRules(out);
};

describe('Wave Control presets', () => {
  it('Crucible rules play the Crucible list itself: same squads and bosses as the standard game, Tallow zombies included', () => {
    const r = crucibleRulesFor(presetRules('crucible'));
    for (const id of SWARM_IDS) expect(r.types[id]).toEqual(DEFAULT_RULES.types[id]);
    expect(r.juggernaut).toEqual(DEFAULT_RULES.juggernaut);
    expect(r.titan).toEqual(DEFAULT_RULES.titan);
    for (const id of TALLOW_IDS) expect(r.types[id].on).toBe(true);
    // The same wave on the same random numbers is the same wave.
    for (const wave of [1, 3, 8, 15, 30]) {
      expect(seeded(wave, () => composeWave(wave, r))).toEqual(seeded(wave, () => composeWave(wave, DEFAULT_RULES, ROSTER)));
      expect(bossesFor(wave, r)).toEqual(bossesFor(wave, DEFAULT_RULES));
    }
  });

  it('start each preset from the chosen wave, Endless Humans only from 1 to 10', () => {
    expect(presetRules('crucible', 17).startWave).toBe(17);
    expect(crucibleRulesFor(presetRules('crucible', 17)).startWave).toBe(17);
    expect(presetRules('crucible', 99).startWave).toBe(LIMITS.startWave.max);
    expect(presetRules('humans', 3).startWave).toBe(3);
    expect(presetRules('humans', 14).startWave).toBe(HUMANS_LAST_WAVE);
    expect(presetRules('crucible', 0).startWave).toBe(1);
    expect(lastWave('humans')).toBe(10);
    expect(lastWave('crucible')).toBe(Infinity);
  });

  it("Endless Humans plays contract outpost's own squads", () => {
    const r = presetRules('humans');
    for (const wave of [1, 3, 10]) {
      const a = humansWave(r, wave, mulberry32(wave));
      const b = composeOutpostWave(wave, mulberry32(wave));
      expect(a).toEqual(b);
      for (const id of a.flat()) expect(FAMILY_OF[id as keyof typeof FAMILY_OF]).toBe('soldiers');
    }
  });

  it('Vehicle Assault rolls out technicals and trucks from wave 1, tanks from wave 3, never past the director limit, with crews', () => {
    expect(assaultVehicles(1)).toEqual(expect.arrayContaining(['humvee', 'truck']));
    expect(assaultVehicles(1)).not.toContain('tank');
    expect(assaultVehicles(3)).toContain('tank');
    for (let w = 1; w <= 50; w++) expect(assaultVehicles(w).length).toBeLessThanOrEqual(ASSAULT_VEHICLE_CAP);
    const r = presetRules('vehicles');
    expect(crewFor(r, 'truck').length).toBe(6);
    expect(crewFor(r, 'tank')).toEqual([]);
    expect(assaultInfantry(r, 3, mulberry32(3)).flat().length).toBeGreaterThan(0);
    // Soldiers off: the vehicles roll empty and nobody walks behind them.
    const noMen = off(r, 'soldiers');
    expect(crewFor(noMen, 'truck')).toEqual([]);
    expect(assaultInfantry(noMen, 3, mulberry32(3))).toEqual([]);
  });

  it('Boss Rush brings only the Crucible bosses: Juggernauts on odd waves, the Titan alone on even ones', () => {
    expect(bossRushBosses(1)).toEqual(['juggernaut']);
    expect(bossRushBosses(2)).toEqual(['titan']);
    expect(bossRushBosses(9)).toEqual(['juggernaut', 'juggernaut', 'juggernaut']);
    expect(bossRushBosses(99).length).toBeLessThanOrEqual(4);
    for (let w = 1; w <= 60; w++) for (const id of bossRushBosses(w)) expect(CRUCIBLE_BOSSES).toContain(id);
  });

  it('no preset ever sends a Sump boss, on any wave', () => {
    for (const p of PRESETS) {
      const r = presetRules(p);
      const ids = everyIdIn(r, 60, mulberry32(7));
      for (const bad of BROKEN_BOSSES) expect(ids.has(bad)).toBe(false);
      const cr = crucibleRulesFor(r);
      for (let w = 1; w <= 60; w++) for (const id of bossesFor(w, cr)) expect(BROKEN_BOSSES).not.toContain(id);
    }
    // Nor is one in any family, so no switch can bring it.
    for (const bad of BROKEN_BOSSES) expect(bad in FAMILY_OF).toBe(false);
  });
});

describe('Wave Control custom rules', () => {
  it('cap the alive count at the map limit of 72, on a grid of 4, past the Crucible menu limit of 48', () => {
    const r = cleanRules({ ...presetRules('crucible'), cap: 72 });
    expect(r.cap).toBe(72);
    expect(crucibleRulesFor(r).maxAlive).toBe(72);
    expect(cleanRules({ ...r, cap: 500 }).cap).toBe(72);
    expect(cleanRules({ ...r, cap: 1 }).cap).toBe(LIMITS.cap.min);
    expect(cleanRules({ ...r, cap: 30 }).cap).toBe(32);
  });

  it('take a 0 to 60 s break, used after boss waves too', () => {
    expect(crucibleRulesFor(cleanRules({ ...presetRules('crucible'), breakSeconds: 0 })).breakSeconds).toBe(0);
    const r = crucibleRulesFor(cleanRules({ ...presetRules('crucible'), breakSeconds: 60 }));
    expect(r.breakSeconds).toBe(60);
    expect(r.bossBreakSeconds).toBe(60);
    expect(cleanRules({ ...presetRules('crucible'), breakSeconds: 99 }).breakSeconds).toBe(60);
  });

  it('switch families off: their types leave the Crucible list, bosses off removes Juggernaut and Titan', () => {
    const r = crucibleRulesFor(off(presetRules('crucible'), 'tallow', 'bosses'));
    for (const id of TALLOW_IDS) expect(r.types[id].on).toBe(false);
    expect(r.types.husk.on).toBe(true);
    for (let w = 1; w <= 40; w++) expect(bossesFor(w, r)).toEqual([]);
    for (const wave of [3, 10, 20]) for (const id of composeWave(wave, r).flat()) expect((TALLOW_IDS as readonly EnemyId[]).includes(id)).toBe(false);
    // Only soldiers: a wave of soldiers, starting with wave 1.
    const men = crucibleRulesFor(off(presetRules('crucible'), 'zombies', 'drones', 'tallow'));
    for (const id of composeWave(1, men).flat()) expect(FAMILY_OF[id as keyof typeof FAMILY_OF]).toBe('soldiers');
    expect(composeWave(1, men).flat().length).toBeGreaterThan(0);
  });

  it('keep at least one family besides bosses on', () => {
    const r = off(presetRules('crucible'), 'zombies', 'soldiers', 'drones', 'tallow');
    expect(r.families.zombies).toBe(true);
    expect(off(presetRules('humans'), 'zombies', 'soldiers', 'drones', 'tallow').families.soldiers).toBe(true);
  });

  it('a start wave late in the list still has enemies from its first wave', () => {
    const r = crucibleRulesFor(cleanRules({ ...presetRules('crucible', 1), families: { zombies: false, soldiers: false, drones: true, tallow: false, bosses: false } }));
    expect(r.types.drone.on).toBe(true);
    expect(r.types.drone.from).toBe(1);
    expect(composeWave(1, r).flat().length).toBeGreaterThan(0);
  });
});

describe('Wave Control gates', () => {
  const gates = PROVING_SURVIVAL_GATES.map(g => ({ x: g.spawn[0], z: g.spawn[2] }));
  const out: number[] = [];
  const scratch: number[] = [];

  it('all: every one of the 8', () => {
    expect(gateChoices('all', gates, 0, 0, out, scratch)).toBe(8);
    expect([...out].sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it('far: the 4 farthest from the player, whichever corner they stand in', () => {
    // At the west gate of the driving course, the two west and two south-west gates are near; the far ones are east and north.
    const w2 = gates[3]!;
    expect(gateChoices('far', gates, w2.x, w2.z, out, scratch)).toBe(FAR_GATES);
    const far = out.slice();
    const d = (i: number) => Math.hypot(gates[i]!.x - w2.x, gates[i]!.z - w2.z);
    const others = [0, 1, 2, 3, 4, 5, 6, 7].filter(i => !far.includes(i));
    for (const f of far) for (const o of others) expect(d(f)).toBeGreaterThanOrEqual(d(o));
    expect(far).not.toContain(3);
  });
});
