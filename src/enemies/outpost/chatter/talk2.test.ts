/**
 * "Talking to each other 2" (2026-12-04): the exchanges a fight is made of, written and voiced (rows 2579 on), the third turns,
 * and the rule that an answer is never in the voice of the line it answers. docs/notes/chatter.md, "Talking to each other 2".
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OutpostSquad } from '../squad';
import { CHAIN, answersOf } from '../comms';
import type { CommsKind, CommsLine } from '../events';
import { RULES } from './lines';
import { kinds, makeWorld, man, squadOf } from './testKit';
import { conceptMask, CONDITIONS, BIT, ALLOW } from './condition';

vi.mock('../../attacks', async original => ({ ...(await original<object>()), say: vi.fn(), shout: vi.fn() }));
afterEach(() => vi.restoreAllMocks());

function squad(n = 4, spacing = 3, id = 1) {
  const world = makeWorld();
  const alpha = new OutpostSquad(id, 'Alpha', world.o);
  world.squads.push(alpha);
  const men = Array.from({ length: n }, (_, i) => man(alpha, world.soldiers, i, i * spacing));
  return { ...world, alpha, men };
}

/** No line answers the one before it in the same voice. */
function noSameVoice(lines: CommsLine[]): void {
  for (let i = 1; i < lines.length; i++) expect(lines[i]!.voice, `${lines[i - 1]!.text} / ${lines[i]!.text}`).not.toBe(lines[i - 1]!.voice);
}

const TIERS = ['high', 'medium', 'low', 'desperate'] as const;
/** The first row of talking to each other 2 (after the cornered man's twelve `selfEnd` rows). */
const NEW_FROM = RULES.findIndex(r => r.id === 'ch.garrison.checkIn.pro.1');

describe('the new rows', () => {
  it('every answer and third turn has a shared row in every tier, and the new rows are appended, never inserted', () => {
    const kindsUsed = new Set<CommsKind>();
    for (const call of Object.keys(CHAIN) as CommsKind[]) for (const a of answersOf(call)) {
      kindsUsed.add(a.kind);
      if (a.then) kindsUsed.add(a.then);
    }
    kindsUsed.add('fixAck');
    for (const k of kindsUsed) {
      const shared = RULES.filter(r => r.concept === k && r.faction === 'garrison' && r.personality === null);
      for (const t of TIERS) expect(shared.some(r => r.morale_tier.includes(t)), `${k} ${t}`).toBe(true);
    }
    // The rows before them are the ones co-op already sends by index: the new ones come after them, none before.
    expect(NEW_FROM).toBe(2579);
    expect(RULES[NEW_FROM - 1]!.id).toBe('ch.garrison.selfEnd.wise.3');
    expect(RULES.slice(NEW_FROM).length).toBeGreaterThanOrEqual(200);
    expect(new Set(RULES.map(r => r.id)).size).toBe(RULES.length);
  });

  it('no new line repeats another, none is longer than ten words, and every one has a delivery note', () => {
    const before = new Set(RULES.slice(0, NEW_FROM).map(r => r.text.toLowerCase()));
    const mine = new Set<string>();
    // Up to the Overtime rows, which keep the approved script's own lengths (tools/voice/overtime-rows.py).
    const ot = RULES.findIndex(r => r.id.startsWith('ch.garrison.ot'));
    for (const r of RULES.slice(NEW_FROM, ot < 0 ? undefined : ot)) {
      const t = r.text.toLowerCase();
      expect(before.has(t), r.id).toBe(false);
      expect(mine.has(t), r.id).toBe(false);
      mine.add(t);
      expect(r.text.split(/\s+/).length, r.id).toBeLessThanOrEqual(10);
      expect(r.direction, r.id).toBeTruthy();
      // The only blank is the squad's callsign ({squad}: eight clips a voice), never a place, a name or a clock.
      for (const m of r.text.matchAll(/\{(\w+)\}/g)) expect(m[1], r.id).toBe('squad');
    }
  });

  it('a joke is only said by a man who is Fine, and nothing cocky by a hurt or dazed man', () => {
    // The Elite Troops' rows are not the garrison's: they talk big in any state (chatter/condition.ts, elite.test.ts).
    for (let i = NEW_FROM; i < RULES.length; i++) {
      const r = RULES[i]!;
      if (r.faction === 'elite') continue;
      const mask = ALLOW[i]!;
      if (r.joke === true || (r.personality === 'wiseguy' && r.joke !== false)) expect(mask, r.id).toBe(BIT.fine);
      // The last men of a wave defy him with a hole in them (outpost/lastMen.ts).
      if (r.emotion === 'cocky' || (r.emotion === 'defiant' && !r.concept.startsWith('last'))) expect(mask & (BIT.hurt | BIT.dazed | BIT.down | BIT.dying), r.id).toBe(0);
    }
    // The answers a frightened man gives are his to give: a man who has broken can say them.
    for (const k of ['waitUp', 'keepUp', 'refuseBack', 'steadyReply'] as CommsKind[]) expect(conceptMask(k) & BIT.broken).toBeTruthy();
    // His last words: a dying man may say them (they come only as his answer to the man beside him: CHAIN.dying).
    for (const r of RULES.filter(x => x.concept === 'dyingLast')) expect(ALLOW[RULES.indexOf(r)]! & BIT.dying).toBeTruthy();
    expect(CONDITIONS.length).toBeGreaterThan(0);
  });
});

describe('the exchanges', () => {
  it('"I\'m hit!" -> "You good?" -> "Still in it." in two voices', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.1);
    const t = squad();
    const hit = t.men[3]!;
    expect(t.comms.say('hit', hit)).toBeGreaterThan(0);
    t.run(8, t.w.now);
    expect(kinds(t.heard)).toEqual(['hit', 'checkIn', 'checkInReply']);
    expect(t.heard[1]!.enemy).not.toBe(hit.e);
    expect(t.heard[2]!.enemy).toBe(hit.e);
    noSameVoice(t.heard);
  });

  it('"Plate held!" gets the plate\'s own check and the plate\'s own answer', () => {
    // Past the plate call's own silence (NOTHING 0.3), inside the check's chance.
    vi.spyOn(Math, 'random').mockReturnValue(0.32);
    const t = squad();
    expect(t.comms.say('plateHeld', t.men[3]!)).toBeGreaterThan(0);
    t.run(8, t.w.now);
    expect(kinds(t.heard)).toEqual(['plateHeld', 'checkIn', 'checkInReply']);
    expect(RULES[t.heard[1]!.row!]!.criteria.plate).toBe(true);
    expect(RULES[t.heard[2]!.row!]!.criteria.plate).toBe(true);
  });

  it('a rout: "Run!" -> "Wait for me!" from another frightened man -> "Then keep up!"', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.1);
    const t = squad();
    const runner = t.men[3]!;
    runner.state = 'broken';
    runner.fate = 'flee';
    const scared = t.men[2]!;
    scared.state = 'panicked';
    expect(t.comms.say('flee', runner)).toBeGreaterThan(0);
    t.run(8, t.w.now);
    expect(kinds(t.heard)).toEqual(['flee', 'waitUp', 'keepUp']);
    expect(t.heard[1]!.enemy).toBe(scared.e);
    noSameVoice(t.heard);
  });

  it('a runner with no frightened man beside him is told to get back by the leader, and refuses', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.45);
    const t = squad();
    const runner = t.men[3]!;
    runner.state = 'broken';
    runner.fate = 'flee';
    expect(t.comms.say('flee', runner)).toBeGreaterThan(0);
    t.run(8, t.w.now);
    expect(kinds(t.heard)).toEqual(['flee', 'getBack', 'refuseBack']);
    expect(t.heard[1]!.enemy).toBe(t.alpha.leader!.e);
  });

  it('a panicking man is steadied by the man beside him, not only by the leader, and answers', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.1);
    const t = squad();
    const scared = t.men[3]!;
    scared.state = 'panicked';
    expect(t.comms.say('panic', scared)).toBeGreaterThan(0);
    t.run(8, t.w.now);
    expect(kinds(t.heard)).toEqual(['panic', 'steady', 'steadyReply']);
    expect(t.heard[1]!.enemy).toBe(scared.buddy!.e);
    expect(t.heard[1]!.enemy).not.toBe(t.alpha.leader!.e);
    noSameVoice(t.heard);
  });

  it('"Contact!" when everyone near sees him too: "Eyes on." from a man who sees him', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.3);
    const t = squad(3);
    for (const m of t.men) m.sees = true;
    expect(t.comms.say('contact', t.men[0]!)).toBeGreaterThan(0);
    t.run(6, t.w.now);
    expect(kinds(t.heard)).toEqual(['contact', 'eyesOn']);
    noSameVoice(t.heard);
  });

  it('a dying man is answered by the man beside him, and says his last', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.1);
    const t = squad();
    const dying = t.men[3]!;
    dying.injuries.condition = 'mortal';
    expect(t.comms.say('dying', dying)).toBeGreaterThan(0);
    t.run(10, t.w.now);
    expect(kinds(t.heard)).toEqual(['dying', 'dyingReply', 'dyingLast']);
    expect(t.heard[1]!.enemy).toBe(dying.buddy!.e);
    noSameVoice(t.heard);
  });

  it('a bleeding man is told to press on it, and answers', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.1);
    const t = squad();
    const hurt = t.men[3]!;
    hurt.injuries.limp = 1;
    expect(t.comms.say('artery', hurt)).toBeGreaterThan(0);
    t.run(8, t.w.now);
    expect(kinds(t.heard)).toEqual(['artery', 'pressure', 'pressureReply']);
    noSameVoice(t.heard);
  });

  it('a reload is covered and the man is back up', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.1);
    const t = squad();
    expect(t.comms.say('reloading', t.men[3]!)).toBeGreaterThan(0);
    t.run(8, t.w.now);
    expect(kinds(t.heard)).toEqual(['reloading', 'covering', 'backUp']);
    noSameVoice(t.heard);
  });

  it('the third turn is not said when the man who called has spoken since', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.1);
    const t = squad();
    const caller = t.men[3]!;
    expect(t.comms.say('reloading', caller)).toBeGreaterThan(0);
    // Step until the cover is said; then he speaks (his own grunt, a call of his) before his "Back up." is due.
    for (let i = 0; i < 200 && !t.heard.some(l => l.kind === 'covering'); i++) t.run(0.05, t.w.now + 0.05);
    expect(kinds(t.heard)).toEqual(['reloading', 'covering']);
    caller.spokeAt = t.w.now;
    t.run(6, t.w.now);
    expect(kinds(t.heard)).toEqual(['reloading', 'covering']);
  });
});

describe('a full air', () => {
  it('thirty lines in thirty seconds across the map: a new call goes unanswered', () => {
    const t = squad(5);
    for (let i = 0; i < 30; i++) {
      expect(t.comms.say('obey', t.men[i % 4]!, null, { force: true })).toBeGreaterThan(0);
      t.w.now += 0.9;
    }
    t.w.now += 1.5;
    t.heard.length = 0;
    expect(t.comms.say('reloading', t.men[4]!)).toBeGreaterThan(0);
    t.run(5, t.w.now);
    expect(kinds(t.heard)).toEqual(['reloading']);
    // Half a minute later the air has room again.
    t.w.now += 32;
    t.heard.length = 0;
    expect(t.comms.say('reloading', t.men[4]!)).toBeGreaterThan(0);
    t.run(5, t.w.now);
    expect(kinds(t.heard).slice(0, 2)).toEqual(['reloading', 'covering']);
  });
});

describe('never the same voice', () => {
  it('a call whose only man near has the caller\'s voice is not answered', () => {
    const t = squad(2);
    t.men[1]!.voice = t.men[0]!.voice;
    expect(t.comms.say('reloading', t.men[0]!)).toBeGreaterThan(0);
    t.run(5, t.w.now);
    expect(kinds(t.heard)).toEqual(['reloading']);
  });

  it('a man in another voice answers before a nearer man in the caller\'s', () => {
    const t = squad(3);
    t.men[1]!.voice = t.men[0]!.voice;
    expect(t.comms.say('reloading', t.men[0]!)).toBeGreaterThan(0);
    t.run(5, t.w.now);
    expect(kinds(t.heard).slice(0, 2)).toEqual(['reloading', 'covering']);
    expect(t.heard[1]!.enemy).toBe(t.men[2]!.e);
  });

  it('a rescuer and the wounded man in one voice: the wounded man\'s reply is left out, the escort still answers', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.1);
    const t = squadOf();
    t.patient.voice = t.rescuer.voice;
    if (t.escort.voice === t.rescuer.voice) t.escort.voice = (t.rescuer.voice + 1) % 4;
    const ev: string[] = [];
    t.comms.trace = (what, id, why) => ev.push(`${what} ${id} ${why}`);
    expect(t.comms.talk.rescue('go', t.rescuer, t.patient, t.escort)).toBe(true);
    t.run(12, t.w.now);
    const k = kinds(t.heard);
    expect(k[0]).toBe('rescue');
    expect(k).not.toContain('rescueReply');
    expect(k).not.toContain('rescueBait');
    expect(k, ev.join('\n')).toContain('escortGo');
    expect(ev.some(e => e.startsWith('skip rescueGo sameVoice'))).toBe(true);
    noSameVoice(t.heard);
  });

  it('a man joining a squad that lost one gets the voice nobody in it has', () => {
    for (let id = 1; id <= 8; id++) {
      for (let gone = 0; gone < 4; gone++) {
        const t = squad(4, 3, id);
        t.alpha.leave(t.men[gone]!);
        man(t.alpha, t.soldiers, 9, 20);
        expect(new Set(t.alpha.members.map(m => m.voice)).size, `squad ${id}, man ${gone} gone`).toBe(4);
      }
    }
  });

  it('a fresh squad of four has four voices, whatever its id', () => {
    for (let id = 1; id <= 8; id++) {
      const t = squad(4, 3, id);
      expect(new Set(t.men.map(m => m.voice)).size).toBe(4);
    }
  });
});
