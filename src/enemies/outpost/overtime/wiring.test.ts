/**
 * The Overtime rows in the game (piece 1D, part 2): appended after chatter-fire's rows and nowhere else, every concept classed,
 * the General's rows said in his voice by row index, the troopers' through Comms, round 11's briefing, the quiet asides, and the
 * orders driver handed to Theatre. Rows from tools/voice/overtime-rows.py.
 */
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OutpostSquad } from '../squad';
import type { Soldier } from '../soldier';
import type { Outpost } from '../index';
import { RULES } from '../chatter/lines';
import { classOf } from '../chatter/condition';
import { personalityOf } from '../chatter/personality';
import { VOICE_INDEX } from '../chatter/voices';
import { makeWorld, man } from '../chatter/testKit';
import { OutpostNetVoice } from './netVoice';
import { RadioOrders, type TheatreOrders } from '../../commander/orders';
import type { Commander } from '../../commander';

const active = vi.hoisted(() => ({ def: { id: 'outpost' } as { id: string }, map: 'killhouse', ranked: true }));
vi.mock('../../../contracts/select', async original => ({ ...(await original<object>()), ACTIVE: active }));
vi.mock('../../attacks', async original => ({ ...(await original<object>()), say: vi.fn(), shout: vi.fn() }));

afterEach(() => vi.restoreAllMocks());

/** Chatter-fire's last row; the Overtime rows start straight after it. */
const FIRST = 3198;
const STAGED = JSON.parse(readFileSync('tools/voice/overtime-rows.json', 'utf8')) as { id: string; text: string; direction: string }[];

describe('the Overtime rows in the table', () => {
  it('are appended after chatter-fire\'s last row, all together, exactly as staged, each with a direction', () => {
    expect(RULES[FIRST - 1]!.id).toBe('ch.garrison.waveBriefAnswer.plainVet.1');
    expect(RULES.slice(FIRST, FIRST + STAGED.length).map(r => r.id)).toEqual(STAGED.map(r => r.id));
    expect(RULES.slice(0, FIRST).some(r => r.id.startsWith('ch.garrison.ot'))).toBe(false);
    for (const r of RULES.slice(FIRST)) expect(r.direction, r.id).toBeTruthy();
  });

  it('class every concept, so a man says only what his body allows', () => {
    const stage1dConcepts = new Set(RULES.slice(FIRST, FIRST + STAGED.length).map(r => r.concept));
    expect(stage1dConcepts.size).toBe(30);
    const concepts = new Set(RULES.slice(FIRST).map(r => r.concept));
    expect(concepts.size).toBeGreaterThanOrEqual(59);
    for (const c of concepts) expect(classOf(c), c).not.toBe('talk');
    expect(classOf('otTroopDown')).toBe('grief');
    expect(classOf('otFear')).toBe('fear');
    expect(classOf('otOrderAck')).toBe('order');
    expect(classOf('otPlatoonOrder')).toBe('order');
    expect(classOf('otHabitCall')).toBe('callout');
  });

  it('give the General\'s rows his voice only, and every trooper row a personality or all four', () => {
    const stage1dGeneral = RULES.slice(FIRST, FIRST + STAGED.length).filter(r => r.voice === 'gwhit');
    expect(stage1dGeneral.length).toBe(21);
    const general = RULES.slice(FIRST).filter(r => r.voice === 'gwhit');
    expect(general.length).toBeGreaterThanOrEqual(21);
    for (const r of general) expect([r.personality, r.radio], r.id).toEqual([null, true]);
  });
});

/** A world with one squad of four men, one of each personality, and an Outpost that answers the net's questions. */
function world(flags: Record<string, boolean> = {}) {
  const w = makeWorld();
  const o = w.o as unknown as { comms: unknown; w: unknown; lastSquadId: number; overtimeNet: { flags(): Record<string, boolean> } };
  o.comms = w.comms;
  o.w = w.w;
  o.lastSquadId = 0;
  o.overtimeNet = { flags: () => flags };
  const q = new OutpostSquad(1, 'Bravo', w.o);
  q.size = 4;
  w.squads.push(q);
  const men: Soldier[] = [];
  for (let i = 0; i < 4; i++) men.push(man(q, w.soldiers, i, 40 + i * 2));
  q.radioman = men[0]!;
  q.leader = men[1]!;
  return { ...w, q, men };
}

describe('the Overtime net in the game', () => {
  it('says the General\'s order on the net in his voice, by row index, and a trooper\'s row through Comms', () => {
    const f = world();
    const voice = new OutpostNetVoice(f.w.ctx, f.o as unknown as Outpost);
    expect(voice.theatre('otOrder', { flank: true }, { squad: 'Bravo' })).toBeGreaterThan(0);
    const order = f.heard[f.heard.length - 1]!;
    expect([order.voice, order.radio, RULES[order.row!]!.id, order.text]).toEqual([
      VOICE_INDEX.gwhit, true, 'ch.garrison.otOrder.gen.flank.1', "Bravo, he's watching the front. Go round. Quietly.",
    ]);
    expect(order.slots).toEqual({ squad: 'Bravo' });
    f.w.now += 10;
    // The Morale Officer's death is broken men's words: steady men have none.
    expect(voice.trooper('otTroopDown', { near: { x: 40, y: 1, z: 0 }, radius: 25 }, { moraleOfficer: true, troopDead: true })).toBeNull();
    const said = voice.trooper('otTroopDown', { near: { x: 40, y: 1, z: 0 }, radius: 25 }, { flameTrooper: true, troopDead: true });
    expect(said).not.toBeNull();
    const line = f.heard[f.heard.length - 1]!;
    expect(line.kind).toBe('otTroopDown');
    expect(RULES[line.row!]!.criteria).toEqual({ flameTrooper: true, troopDead: true });
    // A personality row goes only to a man of that personality.
    const p = RULES[line.row!]!.personality;
    if (p) expect(personalityOf(f.men.find(m => m.e.uid === said!.speaker)!.voice)).toBe(p);
  });

  it('has a question answered by a man whose personality has the answer (the row\'s follow)', () => {
    const f = world();
    const voice = new OutpostNetVoice(f.w.ctx, f.o as unknown as Outpost);
    const rookie = f.men.find(m => personalityOf(m.voice) === 'rookie')!;
    const said = voice.trooper('otTroopRumour', { id: rookie.e.uid }, { optic: true, rumour: true });
    expect(said?.follow).toBe(RULES.find(r => r.id === 'ch.garrison.otTroopRumour.optic.rook.1')!.follow);
    f.w.now += 10;
    const ans = voice.trooper('otTroopRumourAnswer', { any: true, not: rookie.e.uid }, { [said!.follow!]: true });
    expect(f.heard[f.heard.length - 1]!.text).toBe('One wall. Stand behind two.');
    expect(personalityOf(f.men.find(m => m.e.uid === ans!.speaker)!.voice)).toBe('stickler');
  });

  it('briefs round 11 with the handover heard from below: report, the Rookie\'s question, the answer, one more thing', () => {
    const f = world({ overtime: true });
    f.events.emit('wave:start', { wave: 11, total: 20, boss: false });
    f.run(30, f.w.now);
    const said = f.heard.filter(l => l.kind.startsWith('otBrief'));
    expect(said.map(l => l.kind)).toEqual(['otBrief', 'otBriefAsk', 'otBriefAnswer', 'otBriefMore']);
    // The question and the answer belong to the opener's take.
    const take = Object.keys(RULES[said[0]!.row!]!.criteria).find(k => k.startsWith('otTake'))!;
    expect(RULES[said[1]!.row!]!.criteria[take]).toBe(true);
    expect(RULES[said[2]!.row!]!.criteria[take]).toBe(true);
    expect(f.comms.talk.arrivals.angles).toContain('overtime');
  });

  it('hands the radio orders to Theatre: his words on the net, and the squad answers when it moves', () => {
    const calls: string[] = [];
    const theatre: TheatreOrders = { order: (q, d) => { calls.push(`${q} ${d}`); return 2; }, obeyed: uid => { calls.push(`obeyed ${uid}`); } };
    const f = world();
    const barks: unknown[] = [];
    f.events.on('commander:bark', b => barks.push(b));
    const q = f.q as OutpostSquad & { obey: (d: string) => boolean; lastDrill: string; lastDrillAt: number };
    q.obey = () => true;
    Object.defineProperty(q, 'inContact', { get: () => true });
    const c = {
      w: f.w, o: { ...f.o, squads: [q], captives: { held: false }, stillFor: 0, track: { speed: 0 }, hostile: 10, doctrine: { radioSilence: false }, quarryOf: () => null },
      focus: () => {},
    } as unknown as Commander;
    const orders = new RadioOrders(c);
    orders.reset();
    orders.handOver(theatre);
    f.w.now = 100;
    orders.update(f.w.now + 9);
    expect(calls.length).toBe(1);
    expect(calls[0]).toMatch(/^Bravo /);
    expect(barks.length).toBe(0);
    q.lastDrill = calls[0]!.split(' ')[1]! as never;
    q.lastDrillAt = f.w.now + 10;
    orders.update(f.w.now + 10);
    expect(calls[1]).toBe(`obeyed ${q.leader!.e.uid}`);
  });
});
