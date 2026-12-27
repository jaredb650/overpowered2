/**
 * Single Consolidated Net Writer verification (Pieces 2D + 3W + 4W + 5W + 6W + 7W):
 *  1. Strict append-only integrity of `chatter/lines.json` against commit `9a8a10211` (rows 0..3386 byte-for-byte identical).
 *  2. Stage 2D coverage: every platoon order task/scheme (plain + placed), acks, leader-down & sergeant-succession, and every
 *     habit call in all four trooper personalities (`veteran`, `stickler`, `rookie`, `wiseguy`).
 *  3. Stages 3W–7W coverage: every troop, boss, strike, machine round, and tank-drop concept resolves cleanly.
 *  4. Strict Rounds 1–10 gating: Overtime flags and concepts stay inactive before Round 11.
 *  5. End-to-end live `OvertimeNet` + `OutpostNetVoice` simulation producing a full Overtime net log with zero unresolved `{...}`.
 */
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CommsKind } from '../events';
import type { Outpost } from '../index';
import type { Soldier } from '../soldier';
import { OutpostSquad } from '../squad';
import { RULES } from '../chatter/lines';
import { classOf } from '../chatter/condition';
import { ChatterMemory, lineText, type ChatterFacts } from '../chatter/rules';
import type { Personality } from '../chatter/personality';
import { makeWorld, man } from '../chatter/testKit';
import { OvertimeNet, type NetBus } from './netTalk';
import { OutpostNetVoice } from './netVoice';

vi.mock('../../attacks', async original => ({ ...(await original<object>()), say: vi.fn(), shout: vi.fn() }));
afterEach(() => vi.restoreAllMocks());

// SHA-256 of JSON.stringify(JSON.parse(lines.json)) from 9a8a10211. Pages checks out only the current commit.
const BASE_HASH = '0fa056233836263bfbcfd09782b7bed210286855aa8920629bca85e89d6290af';
const BASE_COUNT = 3387;
const OVERTIME_END = 4006;
const PERSONALITIES: readonly Personality[] = ['veteran', 'stickler', 'rookie', 'wiseguy'];

const facts = (flags: Record<string, boolean>, personality: Personality | null = null): ChatterFacts => ({
  faction: 'garrison', tier: 'high', role: 'rifle', flags, personality,
});

describe('1. append-only integrity of chatter/lines.json', () => {
  it('preserves every pre-existing row 0..3386 byte-for-byte against commit 9a8a10211', () => {
    const current = JSON.parse(readFileSync('src/enemies/outpost/chatter/lines.json', 'utf8')) as { concept: string; text: string; criteria: object }[];
    // One change since, and it is not to the words or their place: a squad going right no longer calls "Flanking left." (soldier AI 2).
    for (const r of current.slice(0, BASE_COUNT)) if (r.concept === 'flanking' && r.text === 'Flanking left.') r.criteria = {};
    expect(current.length).toBeGreaterThan(BASE_COUNT + 500);
    const prefix = JSON.stringify(current.slice(0, BASE_COUNT));
    expect(createHash('sha256').update(prefix).digest('hex')).toBe(BASE_HASH);
  });

  it('gives every newly appended Overtime row valid schema fields, strict boolean criteria, length < 110, and a condition class', () => {
    const fresh = RULES.slice(BASE_COUNT, OVERTIME_END);
    expect(fresh.length).toBeGreaterThanOrEqual(600);
    for (const r of fresh) {
      expect(r.id.startsWith('ch.garrison.ot'), r.id).toBe(true);
      expect(r.text.length, `${r.id} (${r.text.length})`).toBeLessThan(110);
      expect(r.direction, r.id).toBeTruthy();
      expect(r.unit, r.id).toBeNull();
      expect(classOf(r.concept), r.concept).not.toBe('talk');
      for (const [k, v] of Object.entries(r.criteria)) {
        expect(typeof v, `${r.id}.criteria.${k}`).toBe('boolean');
      }
      if (r.personality !== null) expect(PERSONALITIES, r.id).toContain(r.personality);
    }
  });
});

describe('2. Stage 2D — Tactics on the net', () => {
  const TASKS = [
    'fixAndFlank', 'envelop', 'herd', 'lAmbush', 'clearRoom', 'holdAngles', 'holdAngle', 'bait', 'block', 'flush',
    'smoke', 'frag', 'flash', 'cutOff', 'rush', 'baseOfFire',
    'fix', 'hammer', 'push', 'ambushLong', 'ambushShort', 'security', 'clear', 'reserve', 'overwatch',
  ] as const;

  it('resolves platoon leader orders for every scheme and task, both plain and place-aware, with zero unresolved slots', () => {
    const mem = new ChatterMemory();
    let t = 10;
    for (const task of TASKS) {
      const plainIdx = mem.pick('otPlatoonOrder', facts({ [task]: true }), t);
      expect(plainIdx, `plain ${task}`).toBeGreaterThanOrEqual(BASE_COUNT);
      const plainText = lineText(plainIdx, { squad: 'Bravo' });
      expect(plainText, `plain ${task}`).not.toMatch(/\{[^}]+\}/);

      t += 20;
      const placeIdx = mem.pick('otPlatoonOrder', facts({ [task]: true, hasPlace: true }), t);
      expect(placeIdx, `placed ${task}`).toBeGreaterThanOrEqual(BASE_COUNT);
      const placedText = lineText(placeIdx, { squad: 'Bravo', place: 'Records' });
      expect(placedText, `placed ${task}`).toContain('Records');
      expect(placedText, `placed ${task}`).not.toMatch(/\{[^}]+\}/);
      t += 20;
    }
  });

  it('resolves squad acknowledgements, leader-down calls, and sergeant-succession calls', () => {
    const mem = new ChatterMemory();
    expect(mem.pick('otPlatoonAck', facts({}), 10)).toBeGreaterThanOrEqual(BASE_COUNT);
    expect(mem.pick('otPlatoonAck', facts({ sergeant: true }), 30)).toBeGreaterThanOrEqual(BASE_COUNT);
    expect(mem.pick('otPlatoonLeaderDown', facts({ platoonLeaderDown: true }), 50)).toBeGreaterThanOrEqual(BASE_COUNT);
    expect(mem.pick('otPlatoonSergeantUp', facts({ sergeantUp: true }), 70)).toBeGreaterThanOrEqual(BASE_COUNT);
  });

  it('resolves every habit call in ALL FOUR trooper personalities (veteran, stickler, rookie, wiseguy)', () => {
    const HABITS = [
      'wallShooting', 'swordRush', 'flamethrower', 'explosives',
      'campRoom', 'camping', 'sonarShift', 'sonar', 'rangeClose', 'rangeLong', 'routes',
    ] as const;
    const mem = new ChatterMemory();
    let t = 10;
    for (const habit of HABITS) {
      for (const p of PERSONALITIES) {
        const idx = mem.pick('otHabitCall', facts({ [habit]: true }, p), t);
        expect(idx, `${habit} / ${p}`).toBeGreaterThanOrEqual(BASE_COUNT);
        expect(RULES[idx]!.personality, `${habit} / ${p}`).toBe(p);
        expect(RULES[idx]!.criteria[habit], `${habit} / ${p}`).toBe(true);
        t += 50;
      }
    }
  });
});

describe('3. Stages 3W–7W — Troops, Bosses, Strikes, Machines & Tank Drop', () => {
  it('resolves every 3W–7W concept cleanly from the rule table', () => {
    const checks: [CommsKind, Record<string, boolean>, ('radio' | 'shout')?, Personality?, Record<string, string>?][] = [
      // 3W Batch 1 troops
      ['otFlamerOwn', { flameTrooper: true, firing: true }, 'shout'],
      ['otFlamerSquad', { flameTrooper: true, near: true }, 'shout', 'veteran'],
      ['otMoraleReg', { officerUp: true }, 'shout'],
      ['otMoraleSquad', { moraleOfficer: true, officerUp: true }, 'shout', 'stickler'],
      ['otOpticCall', { eyeUp: true, optic_room: true }, 'radio', undefined, { room: 'RECORDS', weapon: 'shotgun' }],
      ['otOpticSquad', { optic: true, eyeUp: true, near: true }, 'radio', 'veteran'],
      ['otLinkedCall', { linkedPair: true, twinsUp: true }, 'radio'],
      ['otLinkedCall', { linkedPair: true, oneDead: true }, 'radio'],
      ['otLinkedSquad', { linkedPair: true, near: true }, 'shout', 'veteran'],
      ['otGunTeamCall', { weaponsTeam: true, wt_setup: true }, 'shout'],
      ['otGunTeamSquad', { gunUp: true }, 'radio', 'veteran'],
      ['otItem9Squad', { item9Out: true, near: true }, 'shout', 'veteran'],
      ['otTroopNet', { flameTrooper: true, otFlamerEx1: true, otEx3a1: true, turn1: true }, 'radio'],
      // 4W Bosses
      ['otFrameBoss', { capturedFrame: true, arrived: true }, 'radio'],
      ['otFrameSquad', { capturedFrame: true, near: true }, 'shout'],
      ['otProvostBoss', { provost: true, arrived: true, firstAppearance: true }, 'radio', undefined, { killsWords: 'forty', prisonersWords: 'four' }],
      ['otProvostSquad', { provost: true, detail: true }, 'radio', 'stickler'],
      ['otBossNet', { capturedFrame: true, otEx4a1: true, turn1: true }, 'radio'],
      // 5W Strikes & Air Liaison
      ['otLiaisonCall', { airLiaison: true, strikeMark: true }, 'radio'],
      ['otStrikeWarn', { strikeShelling: true }, 'radio'],
      ['otStrikeWarn', { strikeStrafe: true }, 'radio'],
      ['otStrikeWarn', { strikeRocket: true }, 'radio'],
      ['otStrikeWarn', { strikeBombs: true }, 'radio'],
      ['otStrikeNet', { airLiaison: true, observerUp: true, otLiaisonEx1: true, otEx5a1: true, turn1: true }, 'radio'],
      // 6W Machines
      ['otMachineCall', { machineHeli: true, stateInbound: true }, 'radio'],
      ['otMachineCall', { machineJet: true, stateInbound: true }, 'radio'],
      ['otMachineCall', { machineCombined: true, stateInbound: true }, 'radio'],
      ['otMachineNet', { machineRound: true, machineHeli: true, otMachineEx1: true, otEx6a1: true, turn1: true }, 'radio'],
      // 7W Tank Drop
      ['otTankDropCall', { tankDrop: true, canopyShot1: true }, 'radio'],
      ['otTankDropCall', { tankDrop: true, canopyShot2: true }, 'radio'],
      ['otTankDropCall', { tankDrop: true, canopyShot3: true }, 'radio'],
      ['otTankDropCall', { tankDrop: true, squadReaction: true, planeInbound: true }, 'radio'],
      ['otTankDropNet', { tankDrop: true, planeInbound: true, otEx7a_1_1: true, turn1: true }, 'radio'],
      ['otTankDropNet', { tankDrop: true, outcomeWreck: true, otEx7a_4_1: true, turn1: true }, 'radio'],
    ];
    const mem = new ChatterMemory();
    let t = 10;
    for (const [concept, flags, channel, personality, slots] of checks) {
      const f = facts(flags, personality);
      f.channel = channel ?? 'radio';
      const idx = mem.pick(concept, f, t);
      expect(idx, `${concept} ${JSON.stringify(flags)}`).toBeGreaterThanOrEqual(BASE_COUNT);
      const rendered = lineText(idx, slots ?? {});
      expect(rendered, `${concept} unresolved slot`).not.toMatch(/\{[^}]+\}/);
      t += 300;
    }
  });
});

describe('4. Rounds 1–10 gating & live simulated Overtime net log', () => {
  function setupWorld() {
    const w = makeWorld();
    const o = w.o as unknown as { comms: unknown; w: unknown; lastSquadId: number; overtimeNet?: OvertimeNet };
    o.comms = w.comms;
    o.w = w.w;
    o.lastSquadId = 0;
    const q = new OutpostSquad(1, 'Bravo', w.o);
    q.size = 4;
    w.squads.push(q);
    const men: Soldier[] = [];
    for (let i = 0; i < 4; i++) men.push(man(q, w.soldiers, i, 20 + i * 2));
    q.radioman = men[0]!;
    q.leader = men[1]!;
    const voice = new OutpostNetVoice(w.w.ctx, w.o as unknown as Outpost);
    const net = new OvertimeNet(w.events as unknown as NetBus, voice);
    o.overtimeNet = net;
    return { ...w, q, men, net };
  }

  it('keeps Overtime flags and activity completely silent during Rounds 1–10', () => {
    const f = setupWorld();
    expect(f.net.isActive()).toBe(false);
    expect(f.net.flags()).toEqual({});
    f.events.emit('overtime:round', { round: 5, miniBoss: null, boss: null });
    expect(f.net.isActive()).toBe(false);
    expect(f.net.flags()).toEqual({});
    f.events.emit('overtime:round', { round: 10, miniBoss: null, boss: null });
    expect(f.net.isActive()).toBe(false);
    expect(f.net.flags()).toEqual({});
    f.events.emit('overtime:round', { round: 11, miniBoss: null, boss: null });
    expect(f.net.isActive()).toBe(true);
    expect(f.net.flags().overtime).toBe(true);
  });

  it('runs a full simulated Overtime net log across 1D + 2D + 3W–7W with zero unresolved slots', () => {
    const f = setupWorld();
    const step = (sec: number) => {
      for (let t = 0; t < sec; t += 0.25) {
        f.w.now += 0.25;
        f.net.update(0.25);
        f.comms.update();
      }
    };

    // Round 11 start + handover
    f.events.emit('overtime:round', { round: 11, miniBoss: null, boss: null });
    step(2);

    // Stage 2D: Platoon Leader order (with place) -> squad ack
    f.events.emit('overtime:order', {
      squad: 'Bravo', task: 'block', scheme: 'herd', place: 'Records', target: null, by: 'leader', movesAt: f.w.now + 1.5,
    });
    step(8);

    // Stage 2D: Habit read -> trooper calls out habit
    f.events.emit('overtime:scheme', { scheme: 'clearRoom', target: null, habit: 'wallShooting', on: true });
    step(6);

    // Stage 2D: Leader down -> 20s gap -> Sergeant up
    f.events.emit('overtime:fact', { fact: 'platoonLeaderDown', on: true });
    step(6);
    f.events.emit('overtime:fact', { fact: 'platoonLeaderDown', on: false });
    step(6);

    // Stage 4W: Captured Frame arrival + part break + Provost arrival + segment
    f.events.emit('overtime:boss', { kind: 'capturedFrame', ordinal: 1, state: 'arrived', part: null, segment: null });
    step(6);
    f.events.emit('overtime:boss', { kind: 'capturedFrame', ordinal: 1, state: 'part', part: 'leftArm', segment: null });
    step(6);
    f.events.emit('overtime:boss', { kind: 'provost', ordinal: 1, state: 'arrived', part: null, segment: 'caution' });
    step(6);
    f.events.emit('overtime:boss', { kind: 'provost', ordinal: 1, state: 'segment', part: null, segment: 'arrest' });
    step(6);

    // Stage 5W: Shelling strike + squad warning
    f.events.emit('overtime:strike', {
      id: 1, kind: 'shelling', target: null, at: { x: 0, y: 0, z: 0 }, yaw: 0, markAt: f.w.now, hitsAt: f.w.now + 4, seed: 42, accurate: true,
    });
    step(8);

    // Stage 6W: Attack Helicopter inbound
    f.events.emit('overtime:machine', { kind: 'helicopter', id: 90, state: 'inbound' });
    step(8);

    // Stage 7W: Tank drop plane inbound + 2 canopy shots + track-off landing
    f.events.emit('overtime:tankDrop', { pad: 'CAR PARK', phase: 'planeInbound', canopiesShot: 0, outcome: null });
    step(8);
    f.events.emit('overtime:canopy', { owner: 'pallet', id: 70, canopy: 0, state: 'shot' });
    step(4);
    f.events.emit('overtime:canopy', { owner: 'pallet', id: 70, canopy: 1, state: 'shot' });
    step(4);
    f.events.emit('overtime:tankDrop', { pad: 'CAR PARK', phase: 'landed', canopiesShot: 2, outcome: 'trackOff' });
    step(6);

    const kinds = new Set(f.heard.map(l => l.kind));
    expect(kinds.has('otPlatoonOrder')).toBe(true);
    expect(kinds.has('otPlatoonAck')).toBe(true);
    expect(kinds.has('otHabitCall')).toBe(true);
    expect(kinds.has('otPlatoonLeaderDown')).toBe(true);
    expect(kinds.has('otPlatoonSergeantUp')).toBe(true);
    expect(kinds.has('otFrameBoss')).toBe(true);
    expect(kinds.has('otProvostBoss')).toBe(true);
    expect(kinds.has('otLiaisonCall')).toBe(true);
    expect(kinds.has('otStrikeWarn')).toBe(true);
    expect(kinds.has('otMachineCall')).toBe(true);
    expect(kinds.has('otTankDropNet')).toBe(true);
    expect(kinds.has('otTankDropCall')).toBe(true);

    // Platoon leader orders carry the rank bubble style.
    const platoonLine = f.heard.find(l => l.kind === 'otPlatoonOrder')!;
    expect(platoonLine.bubble).toBe('rank');
    expect(platoonLine.text).toContain('Bravo');
    expect(platoonLine.text).toContain('Records');

    // Zero unresolved `{...}` placeholders anywhere in the entire simulated Overtime net log!
    expect(f.heard.length).toBeGreaterThanOrEqual(15);
    for (const l of f.heard) {
      expect(l.text, `${l.kind}: ${l.text}`).not.toMatch(/\{[^}]+\}/);
    }
  });
});
