/**
 * Squad chatter 2, stage 5 (docs/proposals/squad-chatter-2.md, part D, "arrivals, maps"): the wave briefing from what really
 * happened last wave, the final round of Endless Humans, and the Office's rooms only on the Office map.
 */
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OutpostSquad } from '../squad';
import type { Soldier } from '../soldier';
import { RULES } from './lines';
import { Arrivals, officeRoom } from './arrivals';
import { makeWorld, man } from './testKit';

const active = vi.hoisted(() => ({ def: { id: 'outpost' } as { id: string; noCommander?: boolean }, map: 'killhouse', ranked: true }));
vi.mock('../../../contracts/select', async original => ({ ...(await original<object>()), ACTIVE: active }));
vi.mock('../../attacks', async original => ({ ...(await original<object>()), say: vi.fn(), shout: vi.fn() }));

afterEach(() => {
  vi.restoreAllMocks();
  active.def.id = 'outpost';
  active.map = 'killhouse';
});

const rowOf = (l: { row?: number }) => RULES[l.row!]!;

/** A world whose squads come through the wire, one serial each. */
function wire() {
  const world = makeWorld();
  let serial = 0;
  const o = world.o as unknown as { lastSquadId: number };
  o.lastSquadId = 0;
  const arrive = (name: string, n = 4): { q: OutpostSquad; men: Soldier[] } => {
    const q = new OutpostSquad(++serial, name, world.o);
    q.size = n;
    world.squads.push(q);
    o.lastSquadId = serial;
    const men: Soldier[] = [];
    for (let i = 0; i < n; i++) men.push(man(q, world.soldiers, serial * 10 + i, 40 + i * 2));
    q.radioman = men[0]!;
    q.leader = men[1]!;
    return { q, men };
  };
  const wave = (n: number) => world.events.emit('wave:start', { wave: n, total: 4, boss: false });
  const briefing = () => world.heard.filter(l => l.kind.startsWith('waveBrief'));
  return { ...world, arrive, wave, briefing };
}

describe('the wave briefing', () => {
  it('wave 1: "Command says one man." -> a question -> an answer, on the net, from the first squad in', () => {
    const f = wire();
    f.wave(1);
    const { men } = f.arrive('Alpha');
    f.run(15);
    const lines = f.briefing();
    expect(lines.map(l => l.kind).slice(0, 3)).toEqual(['waveBrief', 'waveBriefAsk', 'waveBriefAnswer']);
    expect(rowOf(lines[0]!).criteria.first).toBe(true);
    expect(rowOf(lines[1]!).criteria.first).toBe(true);
    for (const l of lines) expect(rowOf(l).radio).toBe(true);
    expect(lines[0]!.enemy).toBe(men[0]!.e);
    expect(lines[0]!.text).toContain('Alpha');
    expect(f.comms.talk.arrivals.stats.briefings).toBe(1);
  });

  it('a later wave says what the last one really cost: the men lost, in words, and the call-in he used', () => {
    const f = wire();
    f.wave(1);
    const first = f.arrive('Alpha', 6);
    f.run(12);
    // Five of them die to him, and he calls in an airstrike.
    for (const m of first.men.slice(0, 5)) {
      m.e.alive = false;
      m.e.health = 0;
      f.events.emit('enemy:killed', { enemy: m.e, damage: { source: 'smg' } } as never);
    }
    f.events.emit('callin:used', { id: 'airstrike', position: new THREE.Vector3() } as never);
    f.squads.length = 0;
    f.wave(2);
    f.arrive('Bravo');
    const from = f.briefing().length;
    f.run(20, f.w.now);
    const lines = f.briefing().slice(from);
    expect(rowOf(lines[0]!).criteria.lostFew).toBe(true);
    const counted = lines.filter(l => /\{count\}/.test(rowOf(l).text));
    for (const l of counted) expect(l.text.toLowerCase()).toContain('five');
    const more = lines.find(l => l.kind === 'waveBriefMore');
    expect(more).toBeTruthy();
    expect(rowOf(more!).criteria.airstrike).toBe(true);
    expect(f.comms.talk.arrivals.last.lost).toBe(5);
  });

  it('the final round of Endless Humans has its own lines ("Nobody after us"), only on round 10, only there', () => {
    expect(Arrivals.isFinal(10)).toBe(true);
    expect(Arrivals.isFinal(9)).toBe(false);
    const f = wire();
    f.wave(10);
    f.arrive('Kilo');
    f.run(15);
    const lines = f.briefing();
    expect(rowOf(lines[0]!).criteria.final).toBe(true);
    expect(lines.filter(l => rowOf(l).criteria.final).length).toBeGreaterThanOrEqual(2);
    expect(f.comms.talk.arrivals.stats.finals).toBe(1);

    const nine = wire();
    nine.wave(9);
    nine.arrive('Juliet');
    nine.run(15);
    expect(nine.briefing().some(l => rowOf(l).criteria.final)).toBe(false);

    // Rooftop's waves never end: its tenth is just another wave.
    active.def.id = 'rooftop';
    expect(Arrivals.isFinal(10)).toBe(false);
    const roof = wire();
    roof.wave(10);
    roof.arrive('Kilo');
    roof.run(15);
    expect(roof.briefing().length).toBeGreaterThan(0);
    expect(roof.briefing().some(l => rowOf(l).criteria.final)).toBe(false);
  });
});

describe('the Office', () => {
  it('knows its rooms by their signs, by floor', () => {
    expect(officeRoom(-9, 0, 3)).toBe('records');
    expect(officeRoom(-9, 4.6, 3)).toBe('meeting');
    expect(officeRoom(20, 0, 0)).toBe('cubicles');
    expect(officeRoom(0, 0, -4)).toBeNull();
    expect(officeRoom(200, 0, 0)).toBeNull();
  });

  it('a man who sees him in Records says so and a squadmate answers for the room, only on the Office map', () => {
    active.map = 'office';
    const f = wire();
    const { men } = f.arrive('Alpha');
    men[0]!.sees = true;
    // In the lobby, 20 m off, with his squad round him.
    for (let i = 0; i < men.length; i++) men[i]!.e.position.set(8 + i * 2, 0, 10);
    f.w.player.position.set(-9, 0, 3);
    f.run(6);
    const spot = f.heard.find(l => l.kind === 'officeSpot');
    expect(spot).toBeTruthy();
    expect(rowOf(spot!).criteria.records).toBe(true);
    const reply = f.heard.find(l => l.kind === 'officeReply');
    expect(reply).toBeTruthy();
    expect(rowOf(reply!).criteria.records).toBe(true);
    // Once a room a match.
    f.w.player.position.set(20, 0, 0);
    f.run(2, f.w.now);
    f.w.player.position.set(-9, 0, 3);
    f.run(60, f.w.now);
    expect(f.heard.filter(l => l.kind === 'officeSpot' && rowOf(l).criteria.records)).toHaveLength(1);

    active.map = 'killhouse';
    const k = wire();
    const kh = k.arrive('Alpha');
    kh.men[0]!.sees = true;
    for (let i = 0; i < kh.men.length; i++) kh.men[i]!.e.position.set(8 + i * 2, 0, 10);
    k.w.player.position.set(-9, 0, 3);
    k.run(10);
    expect(k.heard.some(l => l.kind === 'officeSpot' || l.kind === 'officeReply')).toBe(false);
  });
});
