/**
 * The Tallow zombies in the Crucible (owner, 2026-12-04): the Sump's seven regular enemies mixed into the standard waves, each
 * from its own first wave and never before it, and none of the Sump's bosses (or its human clone) anywhere in the roster.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Ctx } from '../core/contracts';
import type { EnemyId } from '../core/gameplay';
import { mulberry32 } from '../core/math';
import { ENEMY_IDS } from '../net/world/wire';
import { WORDS } from '../net/world/pack';
import { ENEMY_GUIDE, ENEMY_NAMES } from '../ui/data';
import { ENEMIES } from './data';
import { DEFAULT_RULES, ROSTER, SWARM_IDS, TALLOW_IDS, rosterFor, sanitizeRules } from './rules';
import { Waves, composeWave } from './waves';

const SEVEN = ['turned_bailiff', 'hound', 'spitter', 'bloater', 'lurker', 'howler', 'butcher'] as const;
const NEVER: readonly EnemyId[] = ['damaged_titan', 'misprint', 'remainder', 'clone_haywire'];
/** The table in docs/notes/enemies.md, "Tallow zombies in the Crucible". */
const FIRST: Record<(typeof SEVEN)[number], number> = { turned_bailiff: 3, hound: 5, spitter: 6, bloater: 8, lurker: 10, howler: 12, butcher: 14 };

function seeded(seed: number): void {
  const next = mulberry32(seed);
  vi.spyOn(Math, 'random').mockImplementation(() => next());
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the Tallow zombies in the Crucible', () => {
  it('are all seven in the roster, on in the standard rules, from the table', () => {
    expect([...TALLOW_IDS].sort()).toEqual([...SEVEN].sort());
    for (const id of SEVEN) {
      expect(SWARM_IDS).toContain(id);
      const row = ROSTER.find(r => r.id === id)!;
      expect(row.from, id).toBe(FIRST[id]);
      expect(DEFAULT_RULES.types[id]).toEqual({ on: true, from: FIRST[id] });
      // Mixed in, not taking over: as common as the specials already there, never the husk's 10.
      expect(row.weight).toBeGreaterThanOrEqual(0.5);
      expect(row.weight).toBeLessThanOrEqual(2.2);
    }
    const froms = SEVEN.map(id => FIRST[id]);
    expect(Math.min(...froms)).toBeGreaterThanOrEqual(3);
    expect(Math.max(...froms)).toBeLessThanOrEqual(15);
  });

  it('never bring a Sump boss or the Haywire Clone, not even as an escort, nor from a stored blob', () => {
    for (const id of NEVER) {
      expect(SWARM_IDS as readonly EnemyId[]).not.toContain(id);
      expect(ROSTER.some(r => r.id === id || r.escort === id)).toBe(false);
    }
    const blob = sanitizeRules({ types: Object.fromEntries(NEVER.map(id => [id, { on: true, from: 1 }])) });
    for (const id of NEVER) expect(id in blob.types).toBe(false);
    for (let seed = 1; seed <= 4; seed++) {
      seeded(seed);
      for (let w = 1; w <= 60; w++) for (const id of composeWave(w).flat()) expect(NEVER).not.toContain(id);
      vi.restoreAllMocks();
    }
  });

  it('come in on their first wave, leading or beside its debut, and never before it', () => {
    for (let seed = 1; seed <= 25; seed++) {
      seeded(seed * 7919);
      for (let w = 1; w <= 20; w++) {
        const squads = composeWave(w);
        const ids = new Set(squads.flat());
        for (const id of SEVEN) {
          if (w < FIRST[id]) expect(ids.has(id), `${id} on wave ${w}, seed ${seed}`).toBe(false);
          // On its own wave its debut squad is in the first two, every time, whatever the dice.
          if (w === FIRST[id]) expect(squads.slice(0, 2).some(s => s[0] === id), `${id} debut, seed ${seed}`).toBe(true);
        }
      }
      vi.restoreAllMocks();
    }
  });

  it('stay in the mix as the waves climb, without taking it over', () => {
    seeded(11);
    let all = 0;
    let tallow = 0;
    const seen = new Set<EnemyId>();
    for (let n = 0; n < 200; n++) {
      for (const id of composeWave(20 + (n % 20)).flat()) {
        all++;
        if ((TALLOW_IDS as readonly EnemyId[]).includes(id)) {
          tallow++;
          seen.add(id);
        }
      }
    }
    expect([...seen].sort()).toEqual([...SEVEN].sort());
    expect(tallow / all).toBeGreaterThan(0.08);
    expect(tallow / all).toBeLessThan(0.3);
  });

  it('can each be turned off or moved, as any type', () => {
    const r = sanitizeRules({ types: { hound: { on: false }, butcher: { from: 2 } } });
    expect(rosterFor(r).some(e => e.id === 'hound')).toBe(false);
    seeded(3);
    expect(composeWave(2, r)[0]![0]).toBe('butcher');
    for (let w = 1; w <= 30; w++) expect(composeWave(w, r).flat()).not.toContain('hound');
  });

  it('are named when they come in, beside the older type that shares their wave', () => {
    const feed: string[] = [];
    const manager = { alive: [], queued: 0, setWave() {}, spawnBoss: () => ({}), spawner: { spawnPack() {} }, tuning: { health: 1, damage: 1 } };
    const ctx = {
      time: { dt: 0.1 }, enemies: manager,
      audio: { music() {}, play() {} }, world: { objects: { setReactorState() {} } }, events: { emit() {} },
      hud: { feed: (text: string) => feed.push(text) },
    };
    const w = new Waves();
    w.init(ctx as unknown as Ctx);
    w.start(DEFAULT_RULES);
    const begin = (n: number) => (w as unknown as { begin(n: number): void }).begin(n);
    seeded(1);
    begin(3);
    expect(feed).toEqual(['NEW THREAT: BOMBER', 'NEW THREAT: TURNED BAILIFF']);
    feed.length = 0;
    begin(5);
    expect(feed).toEqual(['NEW THREAT: SLAG HOUND']);
    feed.length = 0;
    begin(1);
    expect(feed).toEqual(['NEW THREAT: HUSK']);
  });

  it('have their names, their Guide rows and their co-op ids, the older ids unmoved', () => {
    for (const id of SEVEN) {
      expect(ENEMY_NAMES[id]).toBe(ENEMIES[id].name);
      expect(ENEMY_GUIDE.find(g => g.id === id)?.wave).toBe(FIRST[id]);
      expect(ENEMY_IDS).toContain(id);
      expect(WORDS.of(id)).toBeDefined();
    }
    for (const id of NEVER) expect(ENEMY_IDS).not.toContain(id);
    expect(ENEMY_IDS.slice(0, 16)).toEqual(['husk', 'trooper', 'gunner', 'brute', 'stalker', 'riot', 'sniper', 'rocketeer', 'leaper', 'bomber', 'burner', 'warden', 'skitter', 'drone', 'juggernaut', 'titan']);
    // The Guide stays in order of arrival.
    const waves = ENEMY_GUIDE.map(g => g.wave);
    expect(waves).toEqual([...waves].sort((a, b) => a - b));
  });
});
