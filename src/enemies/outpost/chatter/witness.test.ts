/**
 * Squad chatter 2, stage 4 (docs/proposals/squad-chatter-2.md, part D): witnessed moments. Grief by how a friend died in place
 * of "Man down", call-ins in place of the one fear line (the nuke cut off once a run), hazard warnings that never wait for the
 * funny-line gap, the sticky bomb on a friend's back, prisoners, and the caps holding in a long fight with all of it going on.
 */
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mulberry32 } from '../../../core/math';
import type { CommsKind } from '../events';
import { OutpostSquad } from '../squad';
import type { Soldier } from '../soldier';
import { RULES } from './lines';
import { FUNNY_GAP, PER_MINUTE, STEP_REACH } from './conversations';
import { HAZARD_GAP } from './witness';
import { kinds, makeWorld, man } from './testKit';

vi.mock('../../attacks', async original => ({ ...(await original<object>()), say: vi.fn(), shout: vi.fn() }));

afterEach(() => vi.restoreAllMocks());

function field(weapon = 'smg') {
  const world = makeWorld();
  const squad = new OutpostSquad(1, 'Alpha', world.o);
  world.squads.push(squad);
  const men: Soldier[] = [];
  for (let i = 0; i < 5; i++) men.push(man(squad, world.soldiers, i, i * 2));
  world.w.player.position.set(0, 0, 20);
  const weapons = { current: weapon, fitted: new Set<string>(), akimbo: false };
  (world.w.ctx as unknown as { weapons: typeof weapons }).weapons = weapons;
  return { ...world, squad, men, weapons };
}

const rowOf = (l: { row?: number }) => RULES[l.row!]!;
const kill = (source: string, gibbed = false, extra: Record<string, unknown> = {}) =>
  ({ gibbed, headshot: false, severedCount: 0, damage: { source, type: 'melee', ...extra } }) as never;

describe('grief by how a friend died', () => {
  it('says how he died in place of "Man down", naming him when he was known', () => {
    const f = field();
    const dead = f.men[1]!;
    dead.e.alive = false;
    // Nobody close enough to be splashed.
    dead.e.position.set(12, 0, 0);
    expect(f.comms.talk.witness.grief(kill('autoclave'), dead, f.men[0]!)).toBe(true);
    const line = f.heard.at(-1)!;
    expect(line.kind).toBe('deathSeen');
    expect(rowOf(line).criteria.boiled).toBe(true);
    expect(rowOf(line).emotion).toBe('grief');
  });

  it('his head off, blown apart, vaporised, harpooned, kicked: each its own lines; a plain round is a plain "Man down"', () => {
    const cases: [string, Record<string, unknown>, boolean, boolean, string][] = [
      ['sword', {}, false, true, 'beheaded'],
      ['rocket', {}, true, false, 'blownApart'],
      ['sword', { vaporize: true }, false, false, 'vaporised'],
      ['gaff', {}, false, false, 'harpooned'],
      ['kick', {}, false, false, 'kicked'],
    ];
    for (const [source, extra, gibbed, headOff, fact] of cases) {
      const f = field();
      const dead = f.men[3]!;
      // Nobody right beside him: the blood and the flying body are their own cases.
      dead.e.position.set(30, 0, 0);
      (dead.e as unknown as { char: unknown }).char = { severed: new Set(headOff ? ['head'] : []) };
      dead.e.alive = false;
      f.men[0]!.e.position.set(20, 0, 0);
      expect(f.comms.talk.witness.grief(kill(source, gibbed, extra), dead, f.men[0]!), fact).toBe(true);
      expect(rowOf(f.heard.at(-1)!).criteria[fact], fact).toBe(true);
    }
    const plain = field();
    plain.men[1]!.e.alive = false;
    expect(plain.comms.talk.witness.grief(kill('smg'), plain.men[1]!, plain.men[0]!)).toBe(false);
  });

  it('the man the kicked body flew past says that, and the man beside a body taken apart has his blood on him', () => {
    const f = field();
    const dead = f.men[2]!;
    dead.e.alive = false;
    // The player at z = 20, the body at the origin, a man just behind it from the player's side.
    dead.e.position.set(0, 0, 0);
    f.men[3]!.e.position.set(0, 0, -2);
    expect(f.comms.talk.witness.grief(kill('kick'), dead, f.men[0]!)).toBe(true);
    expect(rowOf(f.heard.at(-1)!).criteria.flewPast).toBe(true);
    expect(f.heard.at(-1)!.enemy).toBe(f.men[3]!.e);

    const g = field();
    const body = g.men[2]!;
    body.e.alive = false;
    body.e.position.set(10, 0, 10);
    // Beside him on the player's side: not in the body's path, but in its spray.
    g.men[4]!.e.position.set(9, 0, 11);
    expect(g.comms.talk.witness.grief(kill('rocket', true), body, g.men[0]!)).toBe(true);
    expect(rowOf(g.heard.at(-1)!).criteria.bloodOnMe).toBe(true);
  });

  it('is played straight: no grief row is cocky or a joke', () => {
    for (const r of RULES) if (r.concept === 'deathSeen') expect(['grief', 'calm', 'afraid', 'panic', 'urgent'], r.id).toContain(r.emotion);
  });
});

describe('hazards', () => {
  it('warns of napalm at once, whatever the funny-line gap and the line gap; the remark after it waits for the gap', () => {
    const f = field();
    // A light conversation just closed the funny gap, and a line was just said.
    f.comms.talk.open('notice', f.men[0]!, f.men[1]!);
    f.comms.say('moving', f.men[4]!);
    const patches = [{ live: true, cosmetic: false, position: new THREE.Vector3(2, 0, 0), radius: 1.5 }];
    (f.w.ctx as unknown as { combat: unknown }).combat = { flames: { patches } };
    f.run(1.2);
    const warn = f.heard.find(l => l.kind === 'hazardWarn')!;
    expect(warn).toBeTruthy();
    expect(rowOf(warn).criteria.napalm).toBe(true);
    expect(kinds(f.heard)).not.toContain('hazardJoke');
    // Not again inside its gap.
    const n = f.heard.filter(l => l.kind === 'hazardWarn').length;
    f.run(HAZARD_GAP - 3, f.w.now);
    expect(f.heard.filter(l => l.kind === 'hazardWarn')).toHaveLength(n);
  });

  it('a sticky bomb on a friend: "Something\'s stuck on your back." -> "What?" -> the blast -> "...That was a bomb."', () => {
    const roll = vi.spyOn(Math, 'random').mockReturnValue(0.1);
    const f = field();
    const stuck = f.men[1]!;
    // An exploding bolt in him, going off at 6 s.
    (stuck.e as unknown as { bolted: number }).bolted = 6;
    f.run(4);
    expect(kinds(f.heard)).toEqual(expect.arrayContaining(['stuckOnYou', 'stuckWhat']));
    expect(kinds(f.heard)).not.toContain('stuckAfter');
    roll.mockRestore();
    f.run(1.9, f.w.now);
    expect(kinds(f.heard)).not.toContain('stuckAfter');
    f.w.now = 6;
    stuck.e.alive = false;
    stuck.e.health = 0;
    f.events.emit('enemy:killed', { enemy: stuck.e, damage: { source: 'bolt', type: 'explosive' } } as never);
    f.run(4, f.w.now);
    expect(kinds(f.heard)).toContain('stuckAfter');
  });
});

describe('call-ins', () => {
  it('an airstrike gets its own lines near where it lands, and the generic fear line is left out', () => {
    const f = field();
    f.events.emit('callin:used', { id: 'airstrike', position: new THREE.Vector3(4, 0, 4) } as never);
    expect(f.comms.talk.witness.covered('airstrike')).toBe(true);
    f.run(10);
    const seen = f.heard.find(l => l.kind === 'callinSeen')!;
    expect(rowOf(seen).criteria.airstrike).toBe(true);
    expect(kinds(f.heard)).toContain('callinAsk');
  });

  it('the nuke is one radio call, cut off in static, once a run', () => {
    const f = field();
    f.squad.radioman = f.men[2]!;
    const cuts: unknown[] = [];
    f.events.on('comms:cut', c => cuts.push(c));
    f.events.emit('callin:used', { id: 'nuke', position: new THREE.Vector3(0, 0, -200) } as never);
    f.run(6);
    const call = f.heard.filter(l => l.kind === 'callinRadio');
    expect(call).toHaveLength(1);
    expect(rowOf(call[0]!).criteria.nuke).toBe(true);
    expect(cuts.length).toBeGreaterThan(0);
    f.events.emit('callin:used', { id: 'nuke', position: new THREE.Vector3(0, 0, -200) } as never);
    f.run(6, f.w.now);
    expect(f.heard.filter(l => l.kind === 'callinRadio')).toHaveLength(1);
  });
});

describe('prisoners', () => {
  it('a man let go, seen by his friends: "He let him walk." -> "...Can he do that?"', () => {
    const f = field();
    const p = f.men[4]!;
    p.surrendered = true;
    f.events.emit('prisoner:freed', { enemy: p.e } as never);
    f.run(6);
    const seen = f.heard.find(l => l.kind === 'prisonerSeen')!;
    expect(rowOf(seen).criteria.released).toBe(true);
    expect(kinds(f.heard)).toContain('prisonerAsk');
  });

  it('a man shot with his hands up is answered grimly, not with a joke', () => {
    const f = field();
    const p = f.men[4]!;
    p.e.alive = false;
    f.events.emit('enemy:executed', { kill: { enemy: p.e } } as never);
    f.run(6);
    expect(rowOf(f.heard.find(l => l.kind === 'prisonerSeen')!).criteria.executed).toBe(true);
    expect(kinds(f.heard)).toContain('prisonerAnswer');
  });
});

describe('the limits, with everything going on', () => {
  it('a 10-minute fight with a howitzer, a sword, kicks, call-ins and hazards stays under the caps', () => {
    const f = field('howitzer');
    const bravo = new OutpostSquad(2, 'Bravo', f.o);
    f.squads.push(bravo);
    for (let i = 0; i < 5; i++) f.men.push(man(bravo, f.soldiers, 10 + i, 6 + i * 2));
    f.squad.radioman = f.men[2]!;
    bravo.radioman = f.men[7]!;
    for (const m of f.men) m.sees = true;
    const random = mulberry32(11);
    const patches = [{ live: false, cosmetic: false, position: new THREE.Vector3(2, 0, 0), radius: 1.5 }];
    (f.w.ctx as unknown as { combat: unknown }).combat = { flames: { patches } };
    const calls: CommsKind[] = ['contact', 'reloading', 'covering', 'frag', 'flanking', 'moving', 'hit', 'fear', 'helmetHeld'];
    const convo = new Set(Object.keys(STEP_REACH));
    const perMinute = new Array(10).fill(0);
    const convoPerMinute = new Array(10).fill(0);
    let noticing = 0;
    f.events.on('comms:line', l => {
      const minute = Math.min(9, Math.floor(f.w.now / 60));
      perMinute[minute]++;
      if (convo.has(l.kind) && l.kind !== 'rescue') convoPerMinute[minute]++;
      if (['notice', 'noticeAsk', 'noticeAnswer', 'gearSwitch', 'gearBack', 'gearCount', 'callinSeen', 'hazardWarn', 'deathSeen'].includes(l.kind)) noticing++;
    });
    const weapons = ['howitzer', 'sword', 'shovel', 'howitzer', 'metalstorm', 'sword'];
    for (let t = 0; t < 600; t += 0.1) {
      f.w.now = t;
      const r = random();
      if (r < 0.2) {
        const s = f.men[Math.floor(random() * f.men.length)]!;
        if (s.e.alive) f.comms.say(calls[Math.floor(random() * calls.length)]!, s);
      } else if (r < 0.205) f.weapons.current = weapons[Math.floor(random() * weapons.length)]!;
      else if (r < 0.21) f.events.emit('weapon:fired', { weapon: 'howitzer', origin: new THREE.Vector3(0, 1, 20), dir: new THREE.Vector3(0, 0, -1) } as never);
      else if (r < 0.213) f.events.emit('enemy:hit', { enemy: f.men[Math.floor(random() * f.men.length)]!.e, damage: { source: 'roundhouse' }, result: { killed: false, dealt: 5, severed: [] } } as never);
      else if (r < 0.2135) f.events.emit('callin:used', { id: random() < 0.5 ? 'airstrike' : 'ac130', position: new THREE.Vector3(5, 0, 5) } as never);
      else if (r < 0.214) patches[0]!.live = !patches[0]!.live;
      f.comms.update();
    }
    expect(f.heard.length).toBeGreaterThan(200);
    expect(noticing).toBeGreaterThan(5);
    for (const n of perMinute) expect(n).toBeLessThanOrEqual(55);
    for (const n of convoPerMinute) expect(n).toBeLessThanOrEqual(PER_MINUTE);
    // A light conversation never opens inside the funny gap of the one before.
    const light = f.comms.talk.opened.filter(e => e.light);
    expect(light.length).toBeGreaterThan(3);
    for (let i = 1; i < light.length; i++) expect(light[i]!.at - light[i - 1]!.at).toBeGreaterThanOrEqual(FUNNY_GAP - 0.01);
  });
});
