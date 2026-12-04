/**
 * "They don't feel like they're communicating" (owner's playtest, 2026-12-03): the common calls of a fight are answered by
 * another man in another voice, the answer gets its squad's turn before any new one-off bark, it is said within earshot of the
 * call, and Command's fix is acknowledged. docs/notes/chatter.md, "Talking to each other".
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OutpostSquad } from '../squad';
import { ANSWER_RANGE, CHAIN, answersOf } from '../comms';
import type { CommsKind } from '../events';
import { RULES } from './lines';
import { kinds, makeWorld, man } from './testKit';

vi.mock('../../attacks', async original => ({ ...(await original<object>()), say: vi.fn(), shout: vi.fn() }));
afterEach(() => vi.restoreAllMocks());

function squad(n = 4, spacing = 3) {
  const world = makeWorld();
  const alpha = new OutpostSquad(1, 'Alpha', world.o);
  world.squads.push(alpha);
  const men = Array.from({ length: n }, (_, i) => man(alpha, world.soldiers, i, i * spacing));
  return { ...world, alpha, men };
}

describe('the common calls are answered', () => {
  it('every answer is a pool of existing rows, voiced, and never the call itself', () => {
    for (const call of Object.keys(CHAIN) as CommsKind[]) {
      for (const a of answersOf(call)) {
        expect(a.kind).not.toBe(call);
        expect(RULES.some(r => r.concept === a.kind && r.faction === 'garrison')).toBe(true);
        if (a.then) expect(RULES.some(r => r.concept === a.then && r.faction === 'garrison')).toBe(true);
        expect(a.chance).toBeGreaterThan(0);
      }
    }
  });

  it('"Reloading!" brings "Covering!" from another man in another voice, even right after another squad covered', () => {
    const t = squad();
    const bravo = new OutpostSquad(2, 'Bravo', t.o);
    t.squads.push(bravo);
    const far = man(bravo, t.soldiers, 9, 60);
    expect(t.comms.say('covering', far)).toBeGreaterThan(0);
    t.run(3);
    t.heard.length = 0;
    expect(t.comms.say('reloading', t.men[0]!)).toBeGreaterThan(0);
    t.run(4, t.w.now);
    expect(kinds(t.heard).slice(0, 2)).toEqual(['reloading', 'covering']);
    expect(t.heard[1]!.enemy).not.toBe(t.men[0]!.e);
    expect(t.heard[1]!.voice).not.toBe(t.heard[0]!.voice);
  });

  it('a man down is answered by another man (a Veteran preferred, his own row where he has one)', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.1);
    const t = squad();
    const vet = t.men.find(m => m.voice === 0)!;
    const dead = t.men.find(m => m !== vet && m !== t.men[0])!;
    expect(t.comms.say('manDown', t.men[0]!, dead)).toBeGreaterThan(0);
    t.run(9, t.w.now);
    // ...and the man who called it acknowledges ("Yeah. Okay."): the third turn, in his own voice again.
    expect(kinds(t.heard)).toEqual(['manDown', 'deathSeenReply', 'griefAck']);
    expect(t.heard[1]!.enemy).not.toBe(t.men[0]!.e);
    expect(t.heard[1]!.voice).not.toBe(t.heard[0]!.voice);
    expect(t.heard[2]!.enemy).toBe(t.men[0]!.e);
  });

  it('a panicking man is told to hold by his leader', () => {
    // Past the frightened man's "Wait for me!" and the steadying word (CHAIN.panic), on the leader's "Hold!".
    vi.spyOn(Math, 'random').mockReturnValue(0.6);
    const t = squad();
    const lead = t.alpha.leader!;
    const scared = t.men.find(m => m !== lead)!;
    scared.state = 'panicked';
    expect(t.comms.say('panic', scared)).toBeGreaterThan(0);
    t.run(5, t.w.now);
    expect(kinds(t.heard)).toEqual(['panic', 'hold']);
    expect(t.heard[1]!.enemy).toBe(lead.e);
  });
});

describe('the answer gets the turn', () => {
  it('a squadmate\'s ordinary call waits behind the answer, and is said after it if still fresh', () => {
    const t = squad();
    expect(t.comms.say('reloading', t.men[0]!)).toBeGreaterThan(0);
    // Half a second in, while "Reloading!" is still in the air, another man wants to call that he is set.
    t.run(0.5, t.w.now);
    t.comms.say('set', t.men[2]!);
    t.run(6, t.w.now);
    const k = kinds(t.heard);
    expect(k.slice(0, 2)).toEqual(['reloading', 'covering']);
    if (k.includes('set')) expect(k.indexOf('set')).toBeGreaterThan(k.indexOf('covering'));
  });

  it('a critical call still cuts in', () => {
    const t = squad();
    const until = t.comms.say('reloading', t.men[0]!);
    t.run(until - t.w.now + 0.05, t.w.now);
    expect(t.comms.say('frag', t.men[3]!)).toBeGreaterThan(0);
  });

  it('a joke or small talk never holds the turn: work goes first', () => {
    const t = squad();
    const c = t.comms.talk.open('reloadAgain', t.men[0]!, t.men[1]!)!;
    expect(c).toBeTruthy();
    c.nextAt = t.w.now + 1;
    c.step('b', 'reloadAgain', { about: 'a' });
    t.run(0.2, t.w.now);
    expect(t.comms.say('set', t.men[2]!)).toBeGreaterThan(0);
  });

  it('an answer whose man has spoken since is not said (two men throwing do not "copy" each other)', () => {
    const t = squad(2);
    const [a, b] = t.men;
    expect(t.comms.say('frag', a!)).toBeGreaterThan(0);
    t.w.now += 0.05;
    // His answer is queued; before it is due he throws his own.
    expect(t.comms.say('frag', b!, null, { force: true })).toBeGreaterThan(0);
    t.run(6, t.w.now);
    expect(t.heard.filter(l => l.enemy === b!.e).map(l => l.kind)).toEqual(['frag']);
  });
});

describe('the man chosen cannot answer', () => {
  it('another man beside the caller who has not spoken since answers instead', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.1);
    const t = squad(5);
    const caller = t.men[0]!;
    const dead = t.men[4]!;
    // The one left free: the farthest man who is not the Veteran (never the first choice).
    const free = t.men[3]!.voice === 0 ? t.men[2]! : t.men[3]!;
    expect(t.comms.say('manDown', caller, dead)).toBeGreaterThan(0);
    // Everyone else has just spoken (a grunt, a call of his own) before the answer is due.
    t.w.now += 0.05;
    for (const m of t.men) if (m !== caller && m !== free) m.spokeAt = t.w.now;
    t.run(6, t.w.now);
    expect(kinds(t.heard).slice(0, 2)).toEqual(['manDown', 'deathSeenReply']);
    expect(t.heard[1]!.enemy).toBe(free.e);
  });
});

describe('within earshot', () => {
  it('nobody further than ANSWER_RANGE answers; a man of another squad beside him does', () => {
    const t = squad(2, ANSWER_RANGE + 15);
    expect(t.comms.say('reloading', t.men[0]!)).toBeGreaterThan(0);
    t.run(4, t.w.now);
    expect(kinds(t.heard)).toEqual(['reloading']);
    const bravo = new OutpostSquad(2, 'Bravo', t.o);
    t.squads.push(bravo);
    const near = man(bravo, t.soldiers, 7, 4);
    t.w.now += 10;
    t.heard.length = 0;
    expect(t.comms.say('reloading', t.men[0]!)).toBeGreaterThan(0);
    t.run(4, t.w.now);
    expect(kinds(t.heard).slice(0, 2)).toEqual(['reloading', 'covering']);
    expect(t.heard[1]!.enemy).toBe(near.e);
  });
});

describe('"Contact!" -> "Where?" -> the answer', () => {
  it('a squadmate who cannot see him asks, and the spotter answers from the asker\'s view', () => {
    // Past the contact's own chance of silence (NOTHING 0.15), inside SPOTTED.
    vi.spyOn(Math, 'random').mockReturnValue(0.3);
    const t = squad(3);
    const spotter = t.men[0]!;
    spotter.sees = true;
    t.w.player.position.set(0, 0, 30);
    const ev: string[] = [];
    t.comms.trace = (what, id, why) => ev.push(`${t.w.now.toFixed(2)} ${what} ${id} ${why}`);
    const said = t.comms.say('contact', spotter);
    expect(said, t.comms.refusal).toBeGreaterThan(0);
    t.run(10, t.w.now);
    expect(kinds(t.heard).slice(0, 3), ev.join('\n')).toEqual(['contact', 'whereIsHe', 'hereHeIs']);
    expect(t.heard[1]!.enemy).not.toBe(spotter.e);
    expect(t.heard[2]!.enemy).toBe(spotter.e);
  });
});

describe('Command\'s fix', () => {
  it('is acknowledged on the net by the leader nearest the player with his callsign, never in Command\'s own voice', () => {
    const t = squad(3);
    t.w.player.position.set(0, 0, 10);
    const lead = t.alpha.leader!;
    if (lead.voice === 0) lead.voice = 1;
    expect(t.comms.say('fix', null)).toBeGreaterThan(0);
    t.run(6, t.w.now);
    expect(kinds(t.heard)).toEqual(['fix', 'fixAck']);
    expect(t.heard[1]!.enemy).toBe(lead.e);
    expect(t.heard[1]!.voice).not.toBe(0);
    expect(RULES[t.heard[1]!.row!]!.radio).toBe(true);
    // A shared row names his squad ("Alpha copies. Moving."); his personality's own row does not.
    if (RULES[t.heard[1]!.row!]!.personality === null) expect(t.heard[1]!.text).toContain('Alpha');
  });
});
