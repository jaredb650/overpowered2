/**
 * Squad chatter 2, stage 3 (docs/proposals/squad-chatter-2.md, part C): noticing the player's gear and tricks. Sight and sound
 * gate it, a first sighting is said once a match, switches, returns and counts build on what the side knows, nicknames follow,
 * the sword's glow is a correction to the sword, and the answers are cast by personality.
 */
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CommsKind } from '../events';
import { OutpostSquad } from '../squad';
import type { Soldier } from '../soldier';
import { RULES } from './lines';
import { ChatterMemory } from './rules';
import { FUNNY_GAP, STEP_REACH } from './conversations';
import { COUNTS, NICK_CHANCE, NOTICE_RANGE } from './notice';
import { countWord, deathFlags, kitOf, subjectOfSource, type DeathFacts, type Subject } from './kit';
import { PERSONALITIES } from './personality';
import { kinds, makeWorld, man } from './testKit';

vi.mock('../../attacks', async original => ({ ...(await original<object>()), say: vi.fn(), shout: vi.fn() }));

afterEach(() => vi.restoreAllMocks());

/** A squad of five facing the player, all with him in view, 20 m off, holding `weapon`. */
function field(weapon: string, mods: string[] = [], akimbo = false) {
  const world = makeWorld();
  const squad = new OutpostSquad(1, 'Alpha', world.o);
  world.squads.push(squad);
  const men: Soldier[] = [];
  for (let i = 0; i < 5; i++) men.push(man(squad, world.soldiers, i, i * 2));
  for (const m of men) m.sees = true;
  world.w.player.position.set(0, 0, 20);
  const weapons = { current: weapon, fitted: new Set(mods), akimbo };
  (world.w.ctx as unknown as { weapons: typeof weapons }).weapons = weapons;
  return { ...world, squad, men, weapons };
}

const rowOf = (l: { row?: number }) => RULES[l.row!]!;
const subjectOf = (l: { row?: number }) => Object.keys(rowOf(l).criteria).find(k => rowOf(l).criteria[k]) ?? '';

describe('the gear, in plain words', () => {
  it('reads a kit as subjects, the weapon first, and a kill source as the gear it counts towards', () => {
    const out: Subject[] = [];
    expect(kitOf('sword', m => m === 'swordEnergy', false, out)).toBe(2);
    expect(out.slice(0, 2)).toEqual(['sword', 'energyBlade']);
    expect(kitOf('judge', () => false, true, out)).toBe(1);
    expect(out[0]).toBe('akimbo');
    expect(kitOf('rivet', m => m === 'rivetShield', false, out)).toBe(1);
    expect(out[0]).toBe('shield');
    expect(kitOf('smg', () => false, false, out)).toBe(0);
    expect(subjectOfSource('sword_wave')).toBe('sword');
    expect(subjectOfSource('baton')).toBe('cosh');
    expect(subjectOfSource('metalstorm')).toBe('ironStorm');
    expect(countWord(6)).toBe('six');
  });

  it('never names a weapon by its catalogue name', () => {
    const catalogue = /\b(howitzer 105|105mm|iron storm|trommel|piledriver|bellows|autoclave|gaff|kiln|lance|quiver|rgl|spade|prybar|cosh|shiv|autoraffica|thresher|flail|satchel|autocannon|stakegun|metalstorm|buzzsaw)\b/i;
    const fresh = RULES.slice(RULES.findIndex(r => r.concept === 'notice'));
    for (const r of fresh) expect(r.text, r.id).not.toMatch(catalogue);
  });
});

describe('noticing needs sight or an unmistakable sound', () => {
  it('a man who cannot see him, or sees him from too far, says nothing about the sword', () => {
    const blind = field('sword');
    for (const m of blind.men) m.sees = false;
    blind.run(5);
    expect(kinds(blind.heard)).not.toContain('notice');

    const far = field('sword');
    far.w.player.position.set(0, 0, NOTICE_RANGE + 15);
    far.run(5);
    expect(kinds(far.heard)).not.toContain('notice');
  });

  it('a man who sees him with a sword says so, the squad asks and answers, and the side knows it for the match', () => {
    const { heard, run, comms } = field('sword');
    run(12);
    const said = kinds(heard);
    expect(said[0]).toBe('notice');
    expect(rowOf(heard[0]!).criteria.sword).toBe(true);
    expect(said).toContain('noticeAsk');
    expect(said).toContain('noticeAnswer');
    expect(comms.talk.notice.knows('sword')).toBe(true);
    // Never again this match.
    heard.length = 0;
    run(120, 12.05);
    expect(kinds(heard).filter(k => k === 'notice')).toHaveLength(0);
  });

  it('a sighting its squad was too busy to say is not known yet: the next chance says it', () => {
    const f = field('sword');
    const say = f.comms.say.bind(f.comms);
    // The squad's turn is taken for the first 12 s: every report is refused.
    vi.spyOn(f.comms, 'say').mockImplementation((kind, ...rest) => (kind === 'notice' && f.w.now < 12 ? -1 : say(kind, ...rest)));
    f.run(11);
    expect(kinds(f.heard)).not.toContain('notice');
    expect(f.comms.talk.notice.knows('sword')).toBe(false);
    f.run(FUNNY_GAP + 10, f.w.now);
    expect(rowOf(f.heard.find(l => l.kind === 'notice')!).criteria.sword).toBe(true);
    expect(f.comms.talk.notice.knows('sword')).toBe(true);
    // No nickname before the sighting was said.
    const first = f.heard.findIndex(l => l.kind === 'notice');
    expect(f.heard.slice(0, first).some(l => rowOf(l).criteria.nickSword)).toBe(false);
  });

  it('hears the howitzer from out of sight, and says what it was', () => {
    const { heard, run, men, events, w } = field('smg');
    for (const m of men) m.sees = false;
    events.emit('weapon:fired', { weapon: 'howitzer', origin: new THREE.Vector3(0, 1, 90), dir: new THREE.Vector3(0, 0, -1) } as never);
    run(6, w.now);
    const first = heard.find(l => l.kind === 'notice')!;
    expect(first).toBeTruthy();
    expect(rowOf(first).criteria).toMatchObject({ howitzer: true, heard: true });
  });
});

describe('the match memory: switches, returns, counts and nicknames', () => {
  it('a new weapon after a known one opens with the switch; coming back to the old one is "back on"', () => {
    const f = field('shovel');
    f.run(12);
    expect(f.comms.talk.notice.knows('shovel')).toBe(true);
    // Something new: "He's switched to a howitzer!" (after the light-line gap).
    f.weapons.current = 'howitzer';
    f.heard.length = 0;
    f.run(FUNNY_GAP + 15, f.w.now);
    const sw = f.heard.find(l => l.kind === 'gearSwitch')!;
    expect(sw).toBeTruthy();
    expect(rowOf(sw).criteria.howitzer).toBe(true);
    // Back to the shovel: "And the shovel's back." -> "Course he is."
    f.weapons.current = 'shovel';
    f.heard.length = 0;
    f.run(FUNNY_GAP + 10, f.w.now);
    expect(kinds(f.heard)).toContain('gearBack');
    expect(rowOf(f.heard.find(l => l.kind === 'gearBack')!).criteria.shovel).toBe(true);
  });

  it('counts kills with one weapon aloud at the set marks, by a man near the body', () => {
    const f = field('shovel');
    f.run(12);
    f.heard.length = 0;
    const squad2 = new OutpostSquad(2, 'Bravo', f.o);
    f.squads.push(squad2);
    for (let k = 1; k <= COUNTS[0]!; k++) {
      const victim = man(squad2, f.soldiers, 10 + k, 3 + k);
      man(squad2, f.soldiers, 20 + k, 4 + k);
      f.w.now += FUNNY_GAP + 1;
      victim.e.alive = false;
      f.events.emit('enemy:killed', { enemy: victim.e, damage: { source: 'shovel', type: 'melee' }, headshot: false, gibbed: false } as never);
      // Long enough for the second kill's "Nobody laughs at the shovel again." and its answer (the shovel's arc).
      f.run(8, f.w.now);
    }
    const count = f.heard.find(l => l.kind === 'gearCount')!;
    expect(count).toBeTruthy();
    expect(count.text).toContain(countWord(COUNTS[0]!));
    expect(f.comms.talk.notice.kills.get('shovel')).toBe(COUNTS[0]);
  });

  it('calls him by his gear once they know it ("Sword guy!"), and not before', () => {
    const f = field('sword');
    const roll = vi.spyOn(Math, 'random').mockReturnValue(NICK_CHANCE / 2);
    // Before they know: a plain contact.
    f.comms.say('contact', f.men[4]!);
    expect(rowOf(f.heard.at(-1)!).criteria.nickSword).toBeUndefined();
    roll.mockRestore();
    f.run(12);
    vi.spyOn(Math, 'random').mockReturnValue(NICK_CHANCE / 2);
    f.w.now += 60;
    f.comms.say('contact', f.men[4]!);
    const line = f.heard.at(-1)!;
    expect(line.kind).toBe('contact');
    expect(rowOf(line).criteria.nickSword).toBe(true);
  });

  it('the glowing sword is a correction to the sword: said after it, never first', () => {
    const f = field('sword', ['swordEnergy']);
    f.run(12);
    const firsts = f.heard.filter(l => l.kind === 'notice');
    expect(rowOf(firsts[0]!).criteria.sword).toBe(true);
    expect(f.comms.talk.notice.knows('energyBlade')).toBe(false);
    f.run(FUNNY_GAP + 10, f.w.now);
    const glow = f.heard.filter(l => l.kind === 'notice')[1]!;
    expect(glow).toBeTruthy();
    expect(rowOf(glow).criteria.energyBlade).toBe(true);
    expect(f.comms.talk.notice.knows('energyBlade')).toBe(true);
  });
});

describe('personalities', () => {
  it('picks the speaker\'s own answer when the step asks for it, for each of the four, and a shared one for a man with none', () => {
    for (const subject of ['sword', 'howitzer', 'energyBlade', 'decoy'] as const) {
      for (const p of PERSONALITIES) {
        const row = new ChatterMemory().pick('noticeAsk', { faction: 'garrison', tier: 'high', role: 'rifle', flags: { [subject]: true }, personality: p, personal: true, channel: 'shout' }, 0, () => 0.5);
        expect(RULES[row]!.personality, `${subject} ${p}`).toBe(p);
        expect(RULES[row]!.criteria[subject], `${subject} ${p}`).toBe(true);
      }
      const shared = new ChatterMemory().pick('noticeAsk', { faction: 'garrison', tier: 'high', role: 'rifle', flags: { [subject]: true }, personality: null, personal: true, channel: 'shout' }, 0, () => 0.5);
      expect(RULES[shared]!.personality).toBeNull();
    }
  });

  it('casts the Veteran\'s own row in a real conversation (t2 is the Veteran)', () => {
    const f = field('howitzer');
    // Everyone but the noticer is the Veteran's voice.
    for (const m of f.men) m.voice = 0;
    f.men[0]!.voice = 1;
    f.run(12);
    const ask = f.heard.find(l => l.kind === 'noticeAsk')!;
    expect(ask).toBeTruthy();
    expect(rowOf(ask).personality).toBe('veteran');
  });
});

describe('events, once a match each', () => {
  it('a kick that sends a man flying is remarked on by a friend, naming him', () => {
    const f = field('smg');
    const victim = f.men[1]!;
    f.events.emit('enemy:hit', { enemy: victim.e, damage: { source: 'roundhouse' }, result: { killed: false, dealt: 10, severed: [] } } as never);
    f.run(10);
    const line = f.heard.find(l => l.kind === 'notice')!;
    expect(line).toBeTruthy();
    expect(subjectOf(line)).toBe('kickFly');
    expect(line.enemy).not.toBe(victim.e);
  });

  it('a decoy is remarked on by a man near it, a few seconds after it goes up', () => {
    const f = field('smg');
    f.events.emit('decoy:deployed', { position: new THREE.Vector3(2, 0, 6), duration: 8, volatile: false } as never);
    f.run(3);
    expect(kinds(f.heard)).not.toContain('notice');
    f.run(6, f.w.now);
    expect(rowOf(f.heard.find(l => l.kind === 'notice')!).criteria.decoy).toBe(true);
  });

  it('a run of blade kills brings the radio request for a new threat category, once', () => {
    const f = field('smg');
    const bravo = new OutpostSquad(2, 'Bravo', f.o);
    f.squads.push(bravo);
    const r1 = man(bravo, f.soldiers, 30, 60);
    man(bravo, f.soldiers, 31, 62);
    f.squad.radioman = f.men[2]!;
    bravo.radioman = r1;
    const extra = new OutpostSquad(3, 'Charlie', f.o);
    f.squads.push(extra);
    for (let k = 0; k < 4; k++) {
      const v = man(extra, f.soldiers, 40 + k, -30 - k);
      v.e.alive = false;
      f.events.emit('enemy:killed', { enemy: v.e, damage: { source: 'sword', type: 'melee' } } as never);
    }
    // The dead leave the net (in the game their bodies leave the roster).
    extra.radioman = null;
    f.run(16);
    const radio = f.heard.filter(l => ['radioNotice', 'radioNoticeReply', 'radioNoticeMore'].includes(l.kind));
    expect(radio.map(l => l.kind)).toEqual(['radioNotice', 'radioNoticeReply', 'radioNoticeMore', 'radioNoticeReply']);
    expect(rowOf(radio[3]!).criteria).toMatchObject({ ninja: true, final: true });
  });
});

describe('every noticing and witness step has a line', () => {
  it('lists every step concept of notice.ts, witness.ts, quiet.ts and arrivals.ts in STEP_REACH', () => {
    const used = new Set<string>();
    for (const file of ['notice.ts', 'witness.ts', 'quiet.ts', 'arrivals.ts']) {
      const src = readFileSync(`src/enemies/outpost/chatter/${file}`, 'utf8');
      for (const m of src.matchAll(/\.step\('[abc]', '(\w+)'/g)) used.add(m[1]!);
      for (const m of src.matchAll(/\? '(\w+)' : '(\w+)'[,)]/g)) used.add(m[1]!).add(m[2]!);
      // Small talk's steps are a list (quiet.ts STEP_KINDS).
      for (const m of src.matchAll(/STEP_KINDS = \[([^\]]+)\]/g)) for (const k of m[1]!.matchAll(/'(\w+)'/g)) used.add(k[1]!);
    }
    // A step's speaker ('a' : 'b') is not a concept.
    for (const role of ['a', 'b', 'c']) used.delete(role);
    // Overtime's steps always carry their facts (a take, a troop): their lines are proven in overtime/wiring.test.ts.
    for (const k of [...used]) if (k.startsWith('ot')) used.delete(k);
    expect(used.size).toBeGreaterThan(25);
    for (const k of used) expect(STEP_REACH[k as CommsKind], `${k} has no STEP_REACH entry`).toBeTruthy();
  });
});

describe('how a man died', () => {
  it('reads the kill: vaporised, boiled, harpooned, pinned, kicked, stomped, beheaded, blown apart, blunt; a plain round is nothing', () => {
    const out = {} as DeathFacts;
    const k = (source: string, extra: Record<string, unknown> = {}, gibbed = false) => ({ gibbed, damage: { source, ...extra } as never });
    expect(deathFlags(k('sword', { vaporize: true }), false, out) && out.vaporised).toBe(true);
    expect(deathFlags(k('autoclave'), false, out) && out.boiled).toBe(true);
    expect(deathFlags(k('gaff'), false, out) && out.harpooned).toBe(true);
    expect(deathFlags(k('stakegun'), false, out) && out.pinned).toBe(true);
    expect(deathFlags(k('tornado'), false, out) && out.kicked).toBe(true);
    expect(deathFlags(k('stomp'), true, out) && out.stomped).toBe(true);
    expect(deathFlags(k('sword'), true, out) && out.beheaded).toBe(true);
    expect(deathFlags(k('rocket', {}, true), false, out) && out.blownApart).toBe(true);
    expect(deathFlags(k('shovel'), false, out) && out.blunt).toBe(true);
    expect(deathFlags(k('execute_grenade', {}, true), false, out) && out.kicked).toBe(true);
    expect(deathFlags(k('execute_headRip'), true, out) && out.beheaded).toBe(true);
    expect(deathFlags(k('execute_headRip'), false, out)).toBe(false);
    expect(out.beheaded).toBe(false);
    expect(deathFlags(k('smg'), false, out)).toBe(false);
    expect(deathFlags(k('airstrike', {}, true), false, out)).toBe(false);
  });
});
