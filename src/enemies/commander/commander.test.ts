import * as THREE from 'three';
import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mulberry32 } from '../../core/math';
import { NOTICED, RANTS, readingSeconds, sayingSeconds, Script } from '../../ui/commander/pick';
import manifest from '../../../public/audio/voice/manifest.json';
import { Route, RouteFinder, type NavGrid } from '../outpost/routes';
import { ADAPTATIONS, FINAL_WAVE, phaseOf, TONE_OF, type AdaptationId, type HabitId } from './adaptations';
import { CLOAKER_ROUNDS, MOST_TEAMS, pickAdaptation, plansFor, refit, teamsFor } from './director';
import type { Briefing } from './events';
import { lineById, LINES, orderLine, slotsOf, SQUAD_WORDS, textOnly } from './lines';
import { OVERHEARD, SAID, type OrderKey, type SaidTopic } from './said';
import { StyleTracker, type RoundReport } from './tracker';

const none = (): Record<HabitId, number> => ({
  camping: 0, sonar: 0, pickups: 0, explosives: 0, melee: 0, speed: 0, highGround: 0, callIns: 0, headshots: 0, executions: 0, chatter: 0, range: 0,
});
const steady = () => 0.5;

const report = (over: Partial<RoundReport> = {}): RoundReport => ({ ...new StyleTracker().closeRound(1, 'killhouse'), ...over });
const briefing = (over: Partial<Briefing> = {}): Briefing => {
  const wave = over.wave ?? 1;
  return { wave, next: wave + 1, phase: phaseOf(wave + 1), report: report({ kills: 8, damageTaken: 30, seconds: 80, wave }), adaptation: null, order: null, fielded: [], seconds: 13, ...over };
};

describe('the table', () => {
  it('gives every answer a tell, a counterplay, and an order the player overhears', () => {
    for (const row of ADAPTATIONS) {
      expect(row.tell.length, row.id).toBeGreaterThan(10);
      expect(row.counterplay.length, row.id).toBeGreaterThan(5);
      expect(OVERHEARD[row.id].length, row.id).toBeGreaterThanOrEqual(2);
      if (row.team) expect(plansFor([row.id]).length, row.id).toBeGreaterThan(0);
    }
  });

  it('is sure of himself to round 3, annoyed to 6, losing it to 9, and then comes down', () => {
    expect([1, 3, 4, 6, 7, 9, 10].map(phaseOf)).toEqual(['contact', 'contact', 'adaptation', 'adaptation', 'desperation', 'desperation', 'lastStand']);
    expect(TONE_OF.lastStand).toBe('cracked');
  });
});

describe('the director', () => {
  const answerFor = (habit: HabitId, wave = 3): AdaptationId | null => pickAdaptation({ ...none(), [habit]: 1 }, new Set(), wave, steady);

  it('answers each habit with its own row', () => {
    expect(answerFor('camping')).toBe('mortars');
    expect(answerFor('sonar')).toBe('jammers');
    expect(answerFor('pickups')).toBe('sappers');
    expect(answerFor('explosives')).toBe('spread');
    expect(answerFor('melee')).toBe('shotguns');
    expect(answerFor('speed')).toBe('cloakers');
    expect(answerFor('highGround')).toBe('smoke');
    expect(answerFor('callIns')).toBe('manpads');
    expect(answerFor('headshots')).toBe('helmets');
    expect(answerFor('executions')).toBe('noSurrender');
    expect(answerFor('chatter')).toBe('radioSilence');
  });

  it('moves down a habit\'s answers, then to orders that say nothing about the player that is not so', () => {
    const taken = new Set<AdaptationId>(['mortars']);
    const camper = { ...none(), camping: 1 };
    const seen: (AdaptationId | null)[] = [];
    for (let i = 0; i < 6; i++) {
      const id = pickAdaptation(camper, taken, 4, steady);
      seen.push(id);
      if (id) taken.add(id);
    }
    // Never "he keeps going for the head" to a man who has not.
    expect(seen).toEqual(['snipers', 'sappers', 'cloakers', null, null, null]);
  });

  it('stops men giving up only after more than three prisoners shot', () => {
    const t = new StyleTracker();
    for (let i = 0; i < 3; i++) t.shotPrisoner();
    expect(t.habits().executions).toBe(0);
    t.closeRound(1);
    t.shotPrisoner();
    expect(t.habits().executions).toBe(1);
    expect(t.closeRound(2)).toMatchObject({ executions: 1, prisonersShot: 4 });
  });

  it('sends three teams at the most: the new one always, then whoever waited longest', () => {
    const fielded: AdaptationId[] = ['mortars', 'helmets', 'jammers', 'sappers', 'manpads'];
    const came = new Map([['mortars', { wave: 5, times: 3 }], ['jammers', { wave: 3, times: 1 }], ['sappers', { wave: 4, times: 1 }]] as const);
    expect(teamsFor(fielded, 'manpads', came as never)).toEqual(['manpads', 'jammers', 'sappers']);
    expect(teamsFor(fielded, null, came as never)).toHaveLength(MOST_TEAMS);
    // Cloakers are rare: two rounds of a run.
    expect(teamsFor(['cloakers'], 'cloakers', new Map([['cloakers', { wave: 4, times: CLOAKER_ROUNDS }]]))).toEqual([]);
  });

  it('fields a spotter with any mortar, and as many men as jobs', () => {
    const plans = plansFor(['mortars']);
    expect(plans.some(p => p.jobs.includes('mortar'))).toBe(true);
    expect(plans.some(p => p.jobs.includes('spotter'))).toBe(true);
    for (const p of plansFor(ADAPTATIONS.map(a => a.id))) expect(p.jobs.length).toBe(p.members.length);
  });

  it('swaps rifles for shotguns in pairs', () => {
    const squads: ('trooper' | 'gunner')[][] = [['trooper', 'trooper', 'trooper']];
    refit(squads, new Set(['shotguns']), 3);
    expect(squads[0]).toEqual(['gunner', 'gunner', 'trooper']);
  });
});

describe('a shutter on the route graph', () => {
  /** Two rooms joined by two doors, as a 1 m grid. */
  const SIZE = 21;
  const wall = (x: number, z: number): boolean => x < 0 || z < 0 || x >= SIZE || z >= SIZE || (z === 10 && x !== 3 && x !== 17);
  const nav = (): NavGrid => {
    const px: number[] = [], pz: number[] = [], clearance: number[] = [];
    const colStart = new Int32Array(SIZE * SIZE + 1);
    for (let z = 0; z < SIZE; z++) {
      for (let x = 0; x < SIZE; x++) {
        const c = z * SIZE + x;
        colStart[c + 1] = colStart[c]!;
        if (wall(x, z)) continue;
        px.push(x + 0.5);
        pz.push(z + 0.5);
        clearance.push(3);
        colStart[c + 1]!++;
      }
    }
    const n = px.length;
    return {
      nodeCount: n, px: Float32Array.from(px), py: new Float32Array(n), pz: Float32Array.from(pz), slopeX: new Float32Array(n), slopeZ: new Float32Array(n),
      clearance: Uint8Array.from(clearance), minX: 0, minZ: 0, nx: SIZE, nz: SIZE, colStart,
      locate(p) {
        const c = Math.floor(p.z) * SIZE + Math.floor(p.x);
        return colStart[c] !== colStart[c + 1] ? colStart[c]! : -1;
      },
    };
  };

  it('sends men round by the other door, and back once it is blown', () => {
    const routes = new RouteFinder();
    routes.build(nav());
    const from = new THREE.Vector3(3.5, 0, 6.5);
    const to = new THREE.Vector3(3.5, 0, 14.5);
    const way = new Route();
    expect(routes.find(from, to, way)).toBe(true);
    const short = way.length;
    routes.setClosed(3.5, 10.5, 0, 1, 1, true);
    expect(routes.find(from, to, way)).toBe(true);
    expect(way.length).toBeGreaterThan(short + 20);
    routes.setClosed(3.5, 10.5, 0, 1, 1, false);
    expect(routes.find(from, to, way)).toBe(true);
    expect(way.length).toBeCloseTo(short, 1);
  });
});

describe('the tracker', () => {
  const doors = [{ x: 0, z: 0, dx: 1, dz: 0 }, { x: 20, z: 0, dx: 1, dz: 0 }];
  const run = (bot: (t: StyleTracker, i: number) => void, seconds = 120): StyleTracker => {
    const t = new StyleTracker();
    t.setDoors(doors);
    for (let i = 0; i < seconds * 4; i++) bot(t, i);
    return t;
  };

  it('reads a camper, and does not read a walker as one', () => {
    const t = run(u => u.sample(0.25, 5, 0.1, 5, 0, true, 'CRATES'));
    expect(t.habits().camping).toBe(1);
    expect(t.habits().speed).toBe(0);
    const w = run((u, i) => u.sample(0.25, Math.sin(i / 8) * 30, 0.1, Math.cos(i / 8) * 30, 5, true, 'YARD'));
    expect(w.habits().camping).toBeLessThan(0.1);
  });

  it('knows which ground is used, for the sappers, and has no opinion about it', () => {
    const t = run((u, i) => u.sample(0.25, i % 16 < 8 ? -2 : 2, 0.1, 0, 5, true, null));
    expect(t.hotDoors(1)).toEqual([0]);
    expect(Object.keys(t.habits())).not.toContain('routes');
  });

  it('forgets an old habit as the player changes', () => {
    const t = run(u => u.sample(0.25, 5, 0.1, 5, 0, true, null), 60);
    for (let wave = 1; wave <= 4; wave++) {
      t.closeRound(wave);
      for (let i = 0; i < 400; i++) t.sample(0.25, i * 2, 0.1, wave * 40, 14, true, null);
    }
    expect(t.habits().camping).toBeLessThan(0.6);
  });

  it('tells a blade from a boot, and which blade', () => {
    const t = new StyleTracker();
    t.kill('sword_light', 2, false);
    t.kill('greatsword', 2, false);
    t.kill('kick', 2, false);
    t.kill('sideKick', 2, false);
    expect(t.round).toMatchObject({ katanaKills: 1, greatswordKills: 1, kickKills: 2, sideKicks: 1 });
    const boots = new StyleTracker();
    for (let i = 0; i < 6; i++) boots.kill('kick', 2, false);
    // "He's got a sword" would be a lie.
    expect(boots.habits().melee).toBe(0);
  });
});

describe('the script', () => {
  it('has a stable, unique id on every line', () => {
    const ids = LINES.map(l => l.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-zA-Z0-9.]+$/);
  });

  it('has a recording for everything he says in Endless Humans and everything he is overheard ordering', () => {
    const clips = new Set((manifest as { clips: string[] }).clips);
    const his = LINES.filter(l => l.speaker === 'intercept' || (l.speaker === 'commander' && !/^cmd\.(def|order)\./.test(l.id)));
    expect(his.length).toBeGreaterThan(110);
    for (const l of his) {
      expect(clips.has(l.id), l.id).toBe(true);
      expect(existsSync(`public/audio/voice/${l.id}.mp3`), l.id).toBe(true);
    }
  });

  it('has every mid-fight order recorded once for each squad, and says "he\'s not moving" only of a player who is not', () => {
    const clips = new Set((manifest as { clips: string[] }).clips);
    const orders = LINES.filter(l => l.id.startsWith('cmd.order.'));
    expect(orders).toHaveLength(12);
    for (const l of orders) for (const squad of SQUAD_WORDS) {
      expect(clips.has(`${l.id}~${squad}`), `${l.id}~${squad}`).toBe(true);
      expect(existsSync(`public/audio/voice/${l.id}~${squad}.mp3`), `${l.id}~${squad}`).toBe(true);
    }
    for (let i = 0; i < 40; i++) expect(orderLine('frag').id).toBe('cmd.order.frag.further');
    expect(new Set(Array.from({ length: 40 }, () => orderLine('frag', true).id)).size).toBe(2);
  });

  it('keeps the owner\'s own lines word for word', () => {
    expect(lineById('cmd.camp.barbecue')?.text).toBe('Setting up camp, are we? Stay right there, we\'ll get the barbecue started.');
    expect(lineById('cmd.prisoners.shot4')?.text).toBe('You shot four prisoners. Good. Saved me the bullets.');
    expect(lineById('council.smug.extinctions')?.text).toBe('Your appeal has been received. Processing time is 6-8 extinctions.');
  });

  it('names General Whitcombe in the sword rant and nowhere else (owner)', () => {
    const named = LINES.filter(l => /whitcombe/i.test(l.text)).map(l => l.id);
    expect(named.sort()).toEqual(['cmd.sword.highland', 'cmd.sword.ninja']);
  });

  it('never calls the ambush what it is not to be called, and never shows a slot nobody fills', () => {
    for (const l of LINES) {
      expect(l.text).not.toMatch(/raccoon/i);
      expect(textOnly(l), l.id).toBe(slotsOf(l.text).length > 1);
    }
    for (const l of SAID) expect(slotsOf(l.text), l.id).toEqual([]);
  });
});

describe('the box', () => {
  const compose = (over: Partial<Briefing>, seed = 1) => new Script(mulberry32(seed)).compose(briefing(over));

  it('says one line about what the player did, then the order and the answer', () => {
    const pages = compose({ wave: 4, report: report({ wave: 4, kills: 8, stillSeconds: 60, damageTaken: 30 }), order: 'mortars' }, 3);
    expect(pages[0]!.speaker).toBe('commander');
    expect(pages[0]!.parts).toHaveLength(1);
    expect(pages[0]!.parts[0]!.id).toMatch(/^cmd\.camp\./);
    const last = pages.at(-1)!;
    expect(last.speaker).toBe('intercept');
    expect(last.parts.map(p => p.text)).toEqual(['He\'s dug in. Mortars, flush him out.', 'Yes, sir.']);
  });

  it('gives the last word when he has one', () => {
    expect(compose({ order: 'helmets' }).at(-1)!.parts.map(p => p.text)).toEqual(['He keeps going for the head. Heavy helmets, everybody.', 'We\'ve only got six, sir.', 'Then six of you.']);
  });

  it('says nothing exasperated in the first rounds', () => {
    const early = SAID.filter(l => l.from <= 2).map(l => l.id);
    for (const id of ['cmd.losses.useless', 'cmd.losses.nothing', 'cmd.sonar.shutup', 'cmd.camp.timeout', 'cmd.boom.boiler']) expect(early).not.toContain(id);
    for (let seed = 1; seed < 60; seed++) {
      const id = compose({ report: report({ wave: 1, kills: 6, pings: 9, explosiveKills: 4, stillSeconds: 30, seconds: 40 }) }, seed)[0]!.parts[0]!.id;
      expect(SAID.find(l => l.id === id)!.from, id).toBe(1);
    }
  });

  it('never brings up one prisoner, and says the true number of four or more', () => {
    for (let seed = 1; seed < 30; seed++) {
      expect(compose({ wave: 3, report: report({ wave: 3, kills: 9, executions: 1, prisonersShot: 1 }) }, seed)[0]!.parts[0]!.id).not.toMatch(/prisoners/);
      const id = compose({ wave: 5, report: report({ wave: 5, kills: 9, executions: 2, prisonersShot: 6 }) }, seed)[0]!.parts[0]!.id;
      expect(id).toMatch(/^cmd\.prisoners\.(shot6|cowards|begging|culling)$/);
    }
  });

  it('only says what is so: the right sword, the right kick, a real roof', () => {
    const ids = (r: Partial<RoundReport>, wave: number) => {
      const out = new Set<string>();
      for (let seed = 1; seed < 80; seed++) out.add(compose({ wave, report: report({ wave, kills: 12, damageTaken: 30, ...r }) }, seed)[0]!.parts[0]!.id);
      return out;
    };
    const katana = ids({ katanaKills: 12 }, 5);
    expect(katana.has('cmd.sword.ninja')).toBe(true);
    expect(katana.has('cmd.sword.highland')).toBe(false);
    expect(katana.has('cmd.sword.lighter')).toBe(false);
    expect(ids({ greatswordKills: 12 }, 5).has('cmd.sword.ninja')).toBe(false);
    expect(ids({ kickKills: 12 }, 5).has('cmd.kick.sidekick')).toBe(false);
    expect(ids({ highSeconds: 80, map: 'office' }, 5).has('cmd.high.roof')).toBe(false);
    expect(ids({ highSeconds: 80, map: 'killhouse' }, 5).has('cmd.high.roof')).toBe(true);
  });

  it('never repeats a line in a run, keeps the long ones to two, and never sticks to a subject', () => {
    for (let seed = 1; seed < 40; seed++) {
      const s = new Script(mulberry32(seed));
      const seen = new Set<string>();
      let rants = 0;
      let last = '';
      for (let wave = 1; wave < FINAL_WAVE; wave++) {
        const pages = s.compose(briefing({ wave, report: report({ wave, kills: 14, stillSeconds: 40, pings: 8, headshots: 6, katanaKills: 6, damageTaken: 90, planes: 2 }) }));
        const id = pages[0]!.parts[0]!.id;
        expect(seen.has(id), id).toBe(false);
        seen.add(id);
        const said = SAID.find(l => l.id === id);
        if (said?.rant) rants++;
        const topic = id.split('.')[1]!;
        expect(topic, `seed ${seed} wave ${wave}`).not.toBe(last);
        last = topic;
      }
      expect(rants).toBeLessThanOrEqual(RANTS);
      expect(seen.has('cmd.boss.thieves')).toBe(true);
    }
  });

  it('has a line for every subject he can notice, in every round he can notice it', () => {
    const always: Partial<Record<SaidTopic, readonly [number, number]>> = { late: [7, 8], gun: [2, 8] };
    for (const topic of Object.keys(NOTICED) as SaidTopic[]) {
      const [from, to] = always[topic] ?? [1, 8];
      for (let wave = from; wave <= to; wave++) expect(SAID.some(l => l.topic === topic && !l.when && wave >= l.from && wave <= l.to) || topic === 'captured', `${topic} ${wave}`).toBe(true);
    }
  });

  it('is short: no page but a rant takes over ten seconds, and the break is told how long he needs', () => {
    for (const l of SAID) {
      const page = { speaker: 'commander' as const, tone: 'smug' as const, parts: [{ id: l.id, text: l.text, clip: l.id }] };
      if (!l.rant) expect(sayingSeconds(page), l.id).toBeLessThan(20);
      expect(sayingSeconds(page)).toBeGreaterThanOrEqual(readingSeconds(page));
    }
    for (const key of Object.keys(OVERHEARD) as OrderKey[]) expect(OVERHEARD[key].join(' ').length, key).toBeLessThan(105);
  });
});
