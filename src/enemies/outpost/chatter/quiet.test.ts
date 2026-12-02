/**
 * Squad chatter 2, stage 5 (docs/proposals/squad-chatter-2.md, parts D and E): small talk while nothing is happening, cut short
 * by a kill with the survivor's reaction; the stealth ladder; a body found; Holdfast never saying Council rows; personality as
 * behaviour (who gets which part, bravado, the voices job's mapping).
 */
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CommsKind } from '../events';
import { OutpostSquad } from '../squad';
import type { Soldier } from '../soldier';
import { RULES } from './lines';
import { ChatterMemory, rowsFor, score, type Tier } from './rules';
import { conceptOpen } from './condition';
import { QUIET_FOR, SCRIPTS, STALE_BODY } from './quiet';
import { BRAVADO_BY, CAST, PERSONALITIES, PROVISIONAL, mapPersonalities, type Personality } from './personality';
import { kinds, makeWorld, man } from './testKit';
import { snapDead } from '../comms';

vi.mock('../../attacks', async original => ({ ...(await original<object>()), say: vi.fn(), shout: vi.fn() }));

afterEach(() => vi.restoreAllMocks());

const TIERS: readonly Tier[] = ['high', 'medium', 'low', 'desperate'];
const rowOf = (l: { row?: number }) => RULES[l.row!]!;

/** Two squads of three standing about, nobody seeing the player; the first two men of Alpha next to each other. */
function yard() {
  const world = makeWorld();
  const alpha = new OutpostSquad(1, 'Alpha', world.o);
  const bravo = new OutpostSquad(2, 'Bravo', world.o);
  world.squads.push(alpha, bravo);
  const men: Soldier[] = [];
  for (let i = 0; i < 3; i++) men.push(man(alpha, world.soldiers, i, i * 2));
  for (let i = 0; i < 3; i++) men.push(man(bravo, world.soldiers, 10 + i, 60 + i * 2));
  alpha.radioman = men[2]!;
  bravo.radioman = men[5]!;
  return { ...world, alpha, bravo, men };
}

describe('small talk', () => {
  it('two men with nothing happening chat in a script, three or four lines, cast by personality', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.05);
    const f = yard();
    f.run(40);
    const said = kinds(f.heard);
    expect(said[0]).toBe('smallTalk');
    expect(said).toContain('smallTalkReply');
    expect(said).toContain('smallTalkMore');
    // Every line of it from one script, and only from men who are Fine and steady.
    const first = rowOf(f.heard[0]!);
    const fact = Object.keys(first.criteria)[0]!;
    expect(SCRIPTS.some(s => s.fact === fact)).toBe(true);
    for (const l of f.heard.filter(h => h.kind.startsWith('smallTalk'))) expect(rowOf(l).criteria[fact], rowOf(l).id).toBe(true);
    expect(f.comms.talk.quiet.stats.smallTalks).toBe(1);
    // Rare: no second one inside its gap, and the squad never chats twice.
    f.run(60, f.w.now);
    expect(f.comms.talk.quiet.stats.smallTalks).toBeLessThanOrEqual(2);
    expect(f.heard.filter(h => h.kind === 'smallTalk')).toHaveLength(f.comms.talk.quiet.stats.smallTalks);
  });

  it('never plays in a fight: not while anyone sees him, not after a shot, a hit or a contact call', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.05);
    const seen = yard();
    seen.men[4]!.sees = true;
    seen.run(60);
    expect(kinds(seen.heard)).not.toContain('smallTalk');

    const shot = yard();
    shot.run(5);
    shot.events.emit('enemy:hit', { enemy: shot.men[3]!.e, damage: { source: 'smg' }, result: { killed: false, dealt: 5, severed: [] } } as never);
    shot.run(QUIET_FOR - 5, shot.w.now);
    expect(kinds(shot.heard)).not.toContain('smallTalk');

    // A squad that has had him in sight this match is not unaware any more.
    const known = yard();
    known.alpha.seenAt = 1;
    known.bravo.seenAt = 1;
    known.run(60);
    expect(kinds(known.heard)).not.toContain('smallTalk');

    // Started, then a man calls a reload: the chat ends there.
    const cut = yard();
    cut.run(QUIET_FOR + 10);
    expect(kinds(cut.heard)).toContain('smallTalk');
    const before = cut.heard.length;
    cut.comms.say('reloading', cut.men[1]!);
    cut.run(20, cut.w.now);
    expect(kinds(cut.heard.slice(before)).filter(k => k.startsWith('smallTalk'))).toEqual([]);
  });

  it('cut short by a kill: the dead man stops mid-word, and his friend reacts in place of "Man down"', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.05);
    const f = yard();
    const cuts: { enemy: unknown; at: number }[] = [];
    f.events.on('comms:cut', c => cuts.push(c));
    // Run until the opening line is in the air.
    for (let t = 0; t < 30 && !f.heard.some(h => h.kind === 'smallTalk'); t += 0.05) {
      f.w.now = t;
      f.comms.update();
    }
    const opener = f.heard.find(h => h.kind === 'smallTalk')!;
    const speaker = f.men.find(m => m.e === opener.enemy)!;
    const friend = f.men.find(m => m !== speaker && f.heard.some(h => h.kind === 'smallTalkReply' && h.enemy === m.e)) ?? null;
    f.w.now += 0.4;
    speaker.e.alive = false;
    speaker.e.health = 0;
    f.events.emit('enemy:killed', { enemy: speaker.e, damage: { source: 'smg' } } as never);
    expect(cuts.some(c => c.enemy === speaker.e)).toBe(true);
    // squad.ts onLoss asks this before grief and "Man down".
    expect(f.comms.talk.quiet.cutShort(speaker)).toBe(true);
    const reaction = f.heard[f.heard.length - 1]!;
    expect(reaction.kind).toBe('smallTalkCut');
    expect(reaction.enemy).not.toBe(speaker.e);
    if (friend) expect(reaction.enemy).toBe(friend.e);
    expect(rowOf(reaction).priority).toBe('critical');
    // And the chat is over.
    f.run(10, f.w.now);
    expect(kinds(f.heard).filter(k => k === 'smallTalkMore' || k === 'smallTalkEnd').length).toBeLessThanOrEqual(1);
    // The squad's loss path asks for it first, before the leader's line and before grief (review56.test.ts plays it out).
    const squadSrc = readFileSync('src/enemies/outpost/squad.ts', 'utf8');
    expect(squadSrc).toMatch(/const cut = o\.comms\.talk\?\.quiet\.cutShort\(dead\)/);
    expect(squadSrc).toMatch(/!cut && !o\.comms\.talk\?\.witness\.grief/);
  });

  it('has a line for every step of every script, said only by a man who is Fine', () => {
    const m = new ChatterMemory();
    for (const s of SCRIPTS) {
      const steps: CommsKind[] = ['smallTalk', 'smallTalkReply', 'smallTalkMore', 'smallTalkEnd'];
      for (let i = 0; i < s.lines; i++) {
        const k = steps[i]!;
        const row = m.pick(k, { faction: 'garrison', tier: 'high', role: 'rifle', flags: { [s.fact]: true }, cond: 'fine' }, 0, () => 0.99);
        expect(row, `${s.fact} ${k}`).toBeGreaterThanOrEqual(0);
        expect(RULES[row]!.criteria[s.fact], `${s.fact} ${k}`).toBe(true);
      }
    }
    for (const k of ['smallTalk', 'smallTalkReply', 'smallTalkMore', 'smallTalkEnd'] as CommsKind[]) {
      expect(conceptOpen(k, 'fine')).toBe(true);
      for (const c of ['hurt', 'dazed', 'down', 'broken', 'armless'] as const) expect(conceptOpen(k, c), `${k} ${c}`).toBe(false);
    }
  });
});

describe('the stealth ladder and a body found', () => {
  function stealthy() {
    const f = yard();
    const agents = new Map<number, { state: string }>();
    for (const m of f.men) {
      agents.set(m.e.uid, { state: 'unaware' });
      // Stealth mode's guards keep silent until the alarm; these lines are said anyway.
      m.silent = true;
    }
    Object.assign(f.o, { isStealthMode: true, stealth: { lockdown: false, getAgent: (uid: number) => agents.get(uid) } });
    f.alpha.leader = f.men[0]!;
    return { ...f, agents };
  }

  it('"Did you hear that?" -> "Probably nothing." -> "Check the north side.", from silent guards', () => {
    const f = stealthy();
    const ear = f.men[1]!;
    f.agents.get(ear.e.uid)!.state = 'suspicious';
    f.comms.talk.quiet.stealthChanged(f.o, ear.e.uid, 'suspicious', 'unaware', 'sound', new THREE.Vector3(0, 0, -40));
    f.run(10, f.w.now);
    const said = kinds(f.heard);
    expect(said.slice(0, 3)).toEqual(['heardThat', 'heardReply', 'checkIt']);
    expect(rowOf(f.heard[0]!).criteria.sound ?? true).toBe(true);
    expect(f.heard[2]!.text.toLowerCase()).toContain('north');
    // The search runs out: "Nothing. Back to the route." (sometimes).
    vi.spyOn(Math, 'random').mockReturnValue(0.1);
    f.comms.talk.quiet.stealthChanged(f.o, ear.e.uid, 'unaware', 'suspicious', null, new THREE.Vector3());
    f.run(3, f.w.now);
    expect(kinds(f.heard)).toContain('allClear');
  });

  it('a guard who finds a body names him, and says he has been there a while when he has', () => {
    const f = stealthy();
    const dead = f.men[4]!;
    dead.known = true;
    const snap = snapDead(dead);
    f.w.now = 100;
    f.comms.talk.quiet.bodyFound(f.o, f.men[3]!.e.uid, snap, 100 - STALE_BODY - 5);
    const line = f.heard[f.heard.length - 1]!;
    expect(line.kind).toBe('bodyFound');
    expect(rowOf(line).criteria.stale).toBe(true);
    f.w.now = 200;
    f.comms.talk.quiet.bodyFound(f.o, f.men[5]!.e.uid, null, 199);
    const fresh = f.heard[f.heard.length - 1]!;
    expect(fresh.kind).toBe('bodyFound');
    expect(rowOf(fresh).criteria.stale).toBeFalsy();
  });

  it('wires the stealth director to the chatter without taking the mission\'s own hook', () => {
    const src = readFileSync('src/enemies/outpost/stealth.ts', 'utf8');
    expect(src).toMatch(/this\.onGuardStateChange\?\.\(agent, prev\);\s+this\.onChatter\?\.\(agent, prev, cause\);/);
    expect(src).toMatch(/this\.onCorpseFound\?\.\(a, corpse\.tag, corpse\.at\);\s+this\.alertGuard/);
  });
});

describe('Holdfast has no Council', () => {
  it('skips every Council row, and still has something for every tier wherever a Council row was', () => {
    const council = RULES.filter(r => r.council);
    expect(council.length).toBeGreaterThan(40);
    for (const r of council) {
      expect(score(r, { faction: 'holdfast', tier: r.morale_tier[0]!, role: 'rifle', flags: { ...r.criteria }, personality: (r.personality ?? null) as Personality | null })).toBe(-1);
      expect(score(r, { faction: 'garrison', tier: r.morale_tier[0]!, role: 'rifle', flags: { ...r.criteria }, personality: (r.personality ?? null) as Personality | null })).toBeGreaterThan(0);
    }
    const concepts = new Set(council.map(r => r.concept));
    for (const k of concepts) {
      for (const tier of TIERS) {
        const garrison = rowsFor(k, 'garrison').some(i => RULES[i]!.morale_tier.includes(tier));
        if (!garrison) continue;
        const row = new ChatterMemory().pick(k, { faction: 'holdfast', tier, role: 'rifle', flags: {}, cond: 'fine' }, 0, () => 0.99);
        expect(row, `${k} ${tier}`).toBeGreaterThanOrEqual(0);
        expect(RULES[row]!.council, `${k} ${tier}`).toBeFalsy();
      }
    }
    // Small talk on the militia's side: only the scripts that are not Council talk.
    const open = SCRIPTS.filter(s => rowsFor('smallTalk', 'holdfast').some(i => RULES[i]!.criteria[s.fact] && !RULES[i]!.council));
    expect(open.length).toBeGreaterThanOrEqual(3);
  });
});

describe('personality as behaviour', () => {
  it('reads the voices job\'s mapping (nested or flat), and until then pairs t2 Veteran, t3 Stickler, t4 Rookie, t5 Wiseguy', () => {
    expect(PROVISIONAL).toEqual({ t2: 'veteran', t3: 'stickler', t4: 'rookie', t5: 'wiseguy' });
    const real = { _doc: 'x', personalities: { veteran: 't2', stickler: 't3', rookie: 't4', wiseguy: 't5' }, voices: { t2: 'trooper1' } };
    expect(mapPersonalities(real)).toEqual({ t2: 'veteran', t3: 'stickler', t4: 'rookie', t5: 'wiseguy' });
    expect(mapPersonalities({ veteran: 't3', wiseguy: 't2' })).toEqual({ t3: 'veteran', t2: 'wiseguy' });
    expect(mapPersonalities(null)).toBe(PROVISIONAL);
    expect(mapPersonalities({ nonsense: 1 })).toBe(PROVISIONAL);
  });

  it('gives each of the four a fair share of the parts: the Rookie asks, the Veteran answers flatly, the Stickler logs, the Wiseguy undercuts', () => {
    expect(CAST.ask[0]).toBe('rookie');
    expect(CAST.flat[0]).toBe('veteran');
    expect(CAST.log[0]).toBe('stickler');
    expect(CAST.undercut[0]).toBe('wiseguy');
    const uses: Record<string, number> = { ask: 0, flat: 0, log: 0, undercut: 0 };
    for (const file of ['conversations.ts', 'notice.ts', 'witness.ts', 'quiet.ts', 'arrivals.ts']) {
      const src = readFileSync(`src/enemies/outpost/chatter/${file}`, 'utf8');
      for (const m of src.matchAll(/CAST\.(ask|flat|log|undercut)/g)) uses[m[1]!]!++;
    }
    for (const part in uses) expect(uses[part], part).toBeGreaterThanOrEqual(5);
    // And each personality has its own lines in the new conversations.
    for (const p of PERSONALITIES) {
      const own = RULES.filter(r => r.personality === p && ['smallTalkReply', 'smallTalkEnd', 'heardReply', 'waveBriefAsk', 'waveBriefAnswer', 'officeReply', 'smallTalkCut', 'allClear'].includes(r.concept));
      expect(own.length, p).toBeGreaterThanOrEqual(3);
    }
  });

  it('deals bravado mostly to the Wiseguy and the Veteran, a quarter overall; a Rookie\'s bravado is a nervous show-off', () => {
    const mean = PERSONALITIES.reduce((a, p) => a + BRAVADO_BY[p], 0) / PERSONALITIES.length;
    expect(mean).toBeCloseTo(0.25, 2);
    expect(BRAVADO_BY.wiseguy).toBeGreaterThan(BRAVADO_BY.rookie);
    expect(BRAVADO_BY.veteran).toBeGreaterThan(BRAVADO_BY.rookie);
    expect(BRAVADO_BY.stickler).toBeLessThan(0.1);
    const m = new ChatterMemory();
    const row = m.pick('taunt', { faction: 'garrison', tier: 'medium', role: 'rifle', flags: { bravado: true }, personality: 'rookie', personal: true, cond: 'hurt' }, 0, () => 0.5);
    expect(RULES[row]!.personality).toBe('rookie');
    expect(RULES[row]!.criteria.bravado).toBe(true);
    // A man with no rows of his own says the shared ones.
    const plain = m.pick('taunt', { faction: 'garrison', tier: 'medium', role: 'rifle', flags: { bravado: true }, personality: 'stickler', personal: true, cond: 'fine' }, 0, () => 0.5);
    expect(RULES[plain]!.personality).toBeNull();
  });
});

describe('stage 6 tuning', () => {
  it('one panicked man screams a new line at most every 15 s; another man is not held back', () => {
    const f = yard();
    const [a, b] = [f.men[0]!, f.men[3]!];
    a.state = b.state = 'panicked';
    f.w.now = 100;
    expect(f.comms.say('panic', a)).toBeGreaterThan(0);
    f.w.now = 108;
    expect(f.comms.say('panic', a)).toBeLessThan(0);
    expect(f.comms.say('panic', b)).toBeGreaterThan(0);
    f.w.now = 116;
    expect(f.comms.say('panic', a)).toBeGreaterThan(0);
  });
});
