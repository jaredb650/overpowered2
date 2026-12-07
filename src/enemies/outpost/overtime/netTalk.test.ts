/**
 * The Overtime trooper rows' triggers (netTalk.ts), driven by synthetic events through a stand-in voice that picks from the staged
 * rows (tools/voice/overtime-rows.json) by concept and criteria, as the rule table will once they are appended. So every trigger is
 * shown to find a real row of the approved script.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EventBus } from '../../../core/events';
import type { GameEvents } from '../../../core/contracts';
import { OvertimeNet, type NetVoice, type OtConcept, type Said, type Who } from './netTalk';

interface StagedRow {
  id: string;
  concept: string;
  criteria: Record<string, boolean>;
  personality: string | null;
  text: string;
  voice?: string;
  follow?: string;
  values?: Record<string, string[]>;
}
const ROWS = JSON.parse(readFileSync('tools/voice/overtime-rows.json', 'utf8')) as StagedRow[];

const setup = (roll = () => 0) => {
  const events = new EventBus<GameEvents>();
  const heard: { concept: string; id: string; text: string; who: string; general: boolean }[] = [];
  const pick = (concept: string, flags: Record<string, boolean>, general: boolean): StagedRow | null => {
    const fits = ROWS.filter(r => r.concept === concept && !!r.voice === general && Object.keys(r.criteria).every(k => flags[k]));
    // The most specific, as rules.ts scores them.
    fits.sort((a, b) => Object.keys(b.criteria).length - Object.keys(a.criteria).length);
    return fits[0] ?? null;
  };
  let nextMan = 100;
  const voice: NetVoice = {
    trooper(concept: OtConcept, who: Who, flags): Said | null {
      const r = pick(concept, flags, false);
      if (!r) return null;
      const speaker = 'id' in who ? who.id : nextMan++;
      heard.push({ concept, id: r.id, text: r.text, who: JSON.stringify(who), general: false });
      return { speaker, criteria: r.criteria, follow: r.follow, seconds: 0.9 + 0.06 * r.text.length };
    },
    theatre(concept: OtConcept, flags, slots) {
      const r = pick(concept, flags, true);
      if (!r) return -1;
      heard.push({ concept, id: r.id, text: r.text.replace('{squad}', slots?.squad ?? '{squad}'), who: 'Theatre', general: true });
      return 0.9 + 0.06 * r.text.length;
    },
    body: id => (id >= 0 ? { x: id, y: 0, z: 0 } : null),
    roll,
  };
  const net = new OvertimeNet(events, voice);
  const run = (s: number) => { for (let t = 0; t < s; t += 0.1) net.update(0.1); };
  return { events, net, heard, run };
};

describe('the Overtime net', () => {
  it('has a survivor speak on the net while Theatre takes over, and maybe a hush', () => {
    const { events, heard, run } = setup();
    events.emit('commander:fulfilled', {} as never);
    run(20);
    expect(heard.map(h => h.concept)).toEqual(['otHandover', 'otHandoverHush']);
    expect(heard[1]!.text).toBe("Quiet. He's listening.");
  });

  it('gives each authorised troop its order on the net the first time it arrives, and the troop answers (both men of a team)', () => {
    for (const [troop, answers] of [['moraleOfficer', 1], ['optic', 1], ['airLiaison', 1], ['flameTrooper', 1], ['weaponsTeam', 2], ['linkedPair', 2]] as const) {
      const { events, heard, run } = setup();
      events.emit('overtime:troop', { troop, id: 1, state: 'arrived' });
      events.emit('overtime:troop', { troop, id: 2, state: 'arrived' });
      run(15);
      events.emit('overtime:troop', { troop, id: 3, state: 'arrived' });
      run(15);
      expect(heard[0]!.general, troop).toBe(true);
      expect(heard[0]!.id).toBe(`ch.garrison.otAuthOrder.gen.${troop}.1`);
      expect(heard.slice(1).map(h => h.concept), troop).toEqual(answers === 2 ? ['otAuthReply', 'otAuthReply2'] : ['otAuthReply']);
      expect(heard[1]!.who).toBe(JSON.stringify({ id: 1 }));
      if (answers === 2) expect(heard[2]!.who).toBe(JSON.stringify({ id: 2 }));
    }
    const { heard } = setup();
    expect(heard.length).toBe(0);
  });

  it('asks a troop\'s answer again a second later when its man cannot speak yet (his squad is talking), never more than four times', () => {
    const { events, heard, run, net } = setup();
    const voice = (net as unknown as { voice: NetVoice }).voice;
    const trooper = voice.trooper.bind(voice);
    let refusals = 2;
    voice.trooper = (c, w, f, s) => (c === 'otAuthReply' && refusals-- > 0 ? null : trooper(c, w, f, s));
    events.emit('overtime:troop', { troop: 'optic', id: 1, state: 'arrived' });
    run(20);
    expect(heard.map(h => h.concept)).toEqual(['otAuthOrder', 'otAuthReply']);
    expect(refusals).toBe(-1);
  });

  it('says his order to a squad with its callsign, and the squad answers when it moves', () => {
    const { net, heard } = setup();
    for (const drill of ['flank', 'frag', 'flash', 'cutOff', 'rush', 'baseOfFire'] as const) expect(net.order('Bravo', drill)).toBeGreaterThan(0);
    net.obeyed(7);
    expect(heard.slice(0, 6).every(h => h.general && h.text.startsWith('Bravo, '))).toBe(true);
    expect(heard[6]!.concept).toBe('otOrderAck');
    expect(net.flags().theatreHeard).toBeUndefined(); // no round yet: nothing for the briefing
  });

  it('has at most one exchange with Theatre a round, and every one of the eight finds its rows', () => {
    for (let n = 0; n < 8; n++) {
      const rolls = [0.1, 0.5, n / 8 + 0.01];
      let i = 0;
      const { events, heard, run } = setup(() => rolls[Math.min(i++, rolls.length - 1)]!);
      events.emit('overtime:round', { round: 14, miniBoss: null, boss: null });
      run(120);
      const concepts = heard.map(h => h.concept);
      const want = n < 4 ? ['otNetAsk', 'otNetReply'] : n === 4 ? ['otNetCall', 'otNetAnswer', 'otNetClose'] : n === 7 ? ['otNetCall'] : ['otNetCall', 'otNetAnswer'];
      expect(concepts, `exchange ${n + 1}`).toEqual(want);
    }
  });

  it('gives the briefing and the quiet moments their facts: one take a run, the General heard, the late rounds', () => {
    const { events, net } = setup(() => 0.6);
    events.emit('overtime:round', { round: 11, miniBoss: null, boss: null });
    expect(net.flags()).toEqual({ overtime: true, otTake3: true });
    net.order('Alpha', 'flank');
    events.emit('overtime:round', { round: 13, miniBoss: null, boss: null });
    expect(net.flags()).toEqual({ overtime: true, otTake3: true, overtimeLate: true });
    net.order('Alpha', 'flank');
    expect(net.flags().theatreHeard).toBe(true);
    for (const f of ['otTake1', 'otTake2', 'otTake3', 'otTake4']) {
      for (const c of ['otBrief', 'otBriefAsk', 'otBriefAnswer']) expect(ROWS.filter(r => r.concept === c && r.criteria[f]).length, `${c} ${f}`).toBe(1);
    }
  });

  it('talks about each troop near it, when it dies or is taken, and answers a question with its own answer', () => {
    const { events, heard, run, net } = setup();
    events.emit('overtime:troop', { troop: 'moraleOfficer', id: 5, state: 'arrived' });
    events.emit('overtime:fact', { fact: 'officerUp', on: true });
    run(80);
    expect(heard.some(h => h.concept === 'otTroopNear' && h.id.includes('moraleOfficer'))).toBe(true);
    heard.length = 0;
    events.emit('overtime:troop', { troop: 'moraleOfficer', id: 5, state: 'dead' });
    events.emit('overtime:fact', { fact: 'officerUp', on: false });
    run(70);
    expect(heard.map(h => h.concept)).toEqual(['otTroopDown']);
    expect(heard[0]!.text).toMatch(/Officer's down|deceased|thank God|Megaphone/);

    heard.length = 0;
    events.emit('overtime:troop', { troop: 'moraleOfficer', id: 6, state: 'arrived' });
    events.emit('overtime:troop', { troop: 'moraleOfficer', id: 6, state: 'captured' });
    run(10);
    expect(heard.map(h => h.text)).toEqual(["They've taken the Morale Officer.", 'Good. Let them listen to him.']);

    heard.length = 0;
    events.emit('overtime:troop', { troop: 'weaponsTeam', id: 8, state: 'arrived' });
    run(15);
    heard.length = 0;
    events.emit('overtime:fact', { fact: 'gunUp', on: true });
    events.emit('overtime:fact', { fact: 'playerHasGun', on: true });
    net.burst({ x: 0, y: 0, z: 0 });
    run(10);
    expect(heard.map(h => h.concept)).toEqual(['otTroopNear', 'otTroopTaken', 'otTroopBurst']);

    heard.length = 0;
    events.emit('overtime:disconnect', { id: 9, clean: true });
    events.emit('overtime:disconnect', { id: 10, clean: false });
    expect(heard.map(h => h.id)).toEqual([expect.stringMatching(/linkedPair/), expect.stringMatching(/linkedPair/)]);
    expect(heard[0]!.text).not.toBe(heard[1]!.text);
  });
});

describe('the staged rows', () => {
  it('are the script\'s, under 110 characters, unique, and the General\'s never joke', () => {
    expect(ROWS.length).toBe(189);
    expect(new Set(ROWS.map(r => r.id)).size).toBe(ROWS.length);
    for (const r of ROWS) {
      expect(r.text.length, r.id).toBeLessThan(110);
      expect(r.id.startsWith('ch.garrison.ot'), r.id).toBe(true);
      if (r.voice) expect(r.personality, r.id).toBeNull();
      // The only blank is {squad}, which slots.json renders for all eight callsigns.
      expect([...r.text.matchAll(/\{(\w+)\}/g)].every(m => m[1] === 'squad'), r.id).toBe(true);
    }
    // Every follow-up has its answer.
    for (const r of ROWS.filter(x => x.follow)) expect(ROWS.some(a => a.criteria[r.follow!]), r.id).toBe(true);
    // Each personality has its own say in every troop's talk.
    for (const p of ['veteran', 'stickler', 'rookie', 'wiseguy']) expect(ROWS.filter(r => r.personality === p).length, p).toBeGreaterThan(25);
    expect(ROWS.filter(r => r.voice === 'gwhit').length).toBe(21);
  });
});
