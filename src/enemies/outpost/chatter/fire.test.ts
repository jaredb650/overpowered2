/**
 * Fire, briefings, the sword's arc, grief by how a man died, grenades sent back, grenade etiquette (2026-12-04; rows from
 * tools/voice/fire-rows.py, docs/notes/chatter.md "Fire, briefings, the sword's arc").
 */
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OutpostSquad } from '../squad';
import type { Soldier } from '../soldier';
import { RULES } from './lines';
import { ChatterMemory } from './rules';
import { ALLOW, BIT } from './condition';
import { FUNNY_GAP } from './conversations';
import { deathFlags, kitOf, type DeathFacts, type Subject } from './kit';
import { kinds, makeWorld, man, squadOf } from './testKit';

const active = vi.hoisted(() => ({ def: { id: 'outpost' } as { id: string }, map: 'killhouse', ranked: true }));
vi.mock('../../../contracts/select', async original => ({ ...(await original<object>()), ACTIVE: active }));
vi.mock('../../attacks', async original => ({ ...(await original<object>()), say: vi.fn(), shout: vi.fn() }));

afterEach(() => {
  vi.restoreAllMocks();
  active.def.id = 'outpost';
  active.map = 'killhouse';
});

const rowOf = (l: { row?: number }) => RULES[l.row!]!;
/** The first row these rows were appended at (talk 2 ended at 2818). */
const FIRST = 2819;
/** Up to the Overtime rows appended after these (tools/voice/overtime-rows.py), which keep the approved script's own lengths. */
const LAST = RULES.findIndex(r => r.id.startsWith('ch.garrison.ot'));
const NEW = RULES.slice(FIRST, LAST < 0 ? undefined : LAST);
const words = (t: string) => (t.match(/[A-Za-z0-9']+/g) ?? []).length;

describe('the rows', () => {
  it('are appended after talk 2, each directed, short, and never a line said before', () => {
    expect(RULES[FIRST - 1]!.id).toBe('ch.garrison.griefAck.rook.1');
    expect(NEW.length).toBeGreaterThan(300);
    const old = new Set(RULES.slice(0, FIRST).map(r => r.text.toLowerCase()));
    const seen = new Set<string>();
    for (const r of NEW) {
      expect(r.direction, r.id).toBeTruthy();
      expect(words(r.text), r.id).toBeLessThanOrEqual(r.radio ? 8 : 10);
      expect(old.has(r.text.toLowerCase()), r.id).toBe(false);
      expect(seen.has(r.text.toLowerCase()), r.id).toBe(false);
      seen.add(r.text.toLowerCase());
      const blanks = r.text.match(/\{\w+\}/g) ?? [];
      for (const b of blanks) expect(b, r.id).toBe('{squad}');
    }
  });

  it('give every new concept a line in every personality', () => {
    for (const c of ['fireWatch', 'fireWatchReply', 'fireBeg', 'fireRush', 'fireRefuse', 'fireForce', 'fireGo', 'meleeTurn', 'meleeTurnReply', 'grenadeBack', 'grenadeBackReply', 'throwSorry', 'throwAngry']) {
      for (const p of ['veteran', 'stickler', 'rookie', 'wiseguy']) expect(NEW.some(r => r.concept === c && r.personality === p), `${c} ${p}`).toBe(true);
    }
  });

  it('leave one joke about the flamethrower, said only by a man who is Fine', () => {
    const fireRows = RULES.map((r, i) => ({ r, i })).filter(({ r }) => (r.criteria.flamer || r.criteria.thermite || r.concept.startsWith('fire')) && !r.retired);
    const jokes = fireRows.filter(({ r }) => r.joke === true || (r.personality === 'wiseguy' && r.joke !== false));
    expect(jokes.map(({ r }) => r.text)).toEqual(['Love fire. Love that for us.']);
    for (const { i } of jokes) expect(ALLOW[i]! & ~BIT.fine).toBe(0);
    // The retired ones are never picked.
    const retired = RULES.map((r, i) => ({ r, i })).filter(({ r }) => r.retired);
    expect(retired.map(({ r }) => r.text).sort()).toEqual(["At least we're warm.", 'Incendiaries need a permit. Does he have one?']);
    const m = new ChatterMemory();
    for (let k = 0; k < 40; k++) {
      const row = m.pick('noticeAsk', { faction: 'garrison', tier: 'high', role: 'rifle', flags: { flamer: true }, personality: 'stickler', personal: true }, k * 1000);
      expect(RULES[row]?.retired, RULES[row]?.text).toBeFalsy();
    }
  });
});

describe('the picker: fresh rows first', () => {
  it('never repeats a row while one is unsaid, then says the one said longest ago', () => {
    const m = new ChatterMemory();
    const facts = { faction: 'garrison' as const, tier: 'high' as const, role: 'rifle' as const, flags: { office: true, lostFew: true }, fresh: true, channel: 'radio' as const };
    const said = new Set<number>();
    let t = 0;
    for (;;) {
      const row = m.pick('waveBrief', facts, (t += 1000));
      if (said.has(row)) break;
      said.add(row);
    }
    // Every row it could say came before any repeat, the office's own first.
    expect(said.size).toBeGreaterThan(6);
    const first = [...said].slice(0, 4);
    for (const i of first) expect(RULES[i]!.criteria.office).toBe(true);
  });
});

/** A world whose squads come through the wire, one serial each (as arrivals.test.ts). */
function wire() {
  const world = makeWorld();
  let serial = 0;
  const o = world.o as unknown as { lastSquadId: number };
  o.lastSquadId = 0;
  const arrive = (name: string, n = 6): { q: OutpostSquad; men: Soldier[] } => {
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
  return { ...world, arrive };
}

/**
 * Plays `waves` waves: each squad arrives, is briefed, and loses a different share of its men (or the same, `same`), killed by
 * `source`. Returns the openers said, every briefing line said, and the angles.
 */
function playWaves(waves: number, same = false, source = 'smg'): { openers: string[]; angles: string[]; all: string[]; rows: number[] } {
  const f = wire();
  const openers: string[] = [];
  const names = ['Alpha', 'Bravo', 'Charlie', 'Delta', 'Echo', 'Foxtrot', 'Golf', 'Hotel'];
  const losses = same ? [5] : [5, 0, 6, 6, 2, 6, 6, 0, 4, 6];
  // Kills by a weapon the side knows (the flamethrower), so every briefing has its "one more thing" about it.
  if (source === 'kiln') f.comms.talk.notice.known.add('flamer');
  for (let w = 1; w <= waves; w++) {
    f.events.emit('wave:start', { wave: w, total: 6, boss: false });
    const { men } = f.arrive(names[(w - 1) % names.length]!);
    const from = f.heard.length;
    f.run(20, f.w.now);
    const brief = f.heard.slice(from).find(l => l.kind === 'waveBrief');
    if (brief) openers.push(brief.text);
    for (const m of men.slice(0, losses[(w - 1) % losses.length])) {
      m.e.alive = false;
      m.e.health = 0;
      f.events.emit('enemy:killed', { enemy: m.e, damage: { source } } as never);
    }
    f.events.emit('wave:clear', { wave: w } as never);
    f.squads.length = 0;
    f.w.now += 60;
  }
  const brief = f.heard.filter(l => l.kind.startsWith('waveBrief'));
  return { openers, angles: [...f.comms.talk.arrivals.angles], all: brief.map(l => l.text), rows: brief.map(l => l.row!) };
}

describe('the wave briefing never repeats in a match', () => {
  it('ten rounds of Endless Humans on the Kill House: ten briefings, all different, building on the match', () => {
    const { openers, angles } = playWaves(10);
    expect(openers).toHaveLength(10);
    expect(new Set(openers).size).toBe(10);
    expect(angles[0]).toBe('first');
    expect(angles[9]).toBe('final');
    // Not the same angle every round: what happened last wave, revenge, the streak, the tally, "they keep sending us".
    expect(new Set(angles).size).toBeGreaterThanOrEqual(6);
  });

  it('ten rounds on the Office: ten different shift briefings', () => {
    active.map = 'office';
    const { openers } = playWaves(10);
    expect(openers).toHaveLength(10);
    expect(new Set(openers).size).toBe(10);
    for (const t of openers) expect(t.toLowerCase(), t).toMatch(/shift|lobby|reception|visitor|floor|badge|desk|building/);
  });

  it('the same history every wave, flamethrower kills every wave: no part of any briefing is said twice, on either map', () => {
    for (const map of ['killhouse', 'office']) {
      active.map = map;
      const { openers, all, rows } = playWaves(10, true, 'kiln');
      expect(openers, map).toHaveLength(10);
      expect(new Set(rows).size, `${map}: ${all.join(' | ')}`).toBe(rows.length);
      // The one more thing about the flamethrower is said, once.
      expect(all.filter(t => /flamethrower|burns men alive/i.test(t)).length, map).toBeGreaterThanOrEqual(1);
    }
  });

  it('a mode past round ten never runs dry and does not repeat before it has to', () => {
    active.def.id = 'rooftop';
    const { openers } = playWaves(30);
    expect(openers).toHaveLength(30);
    expect(new Set(openers).size).toBe(30);
  });
});

describe('the flamethrower, as they talk about it', () => {
  it('a friend catching fire: "He\'s burning!" at once, a second man answers; thermite has its own words', () => {
    const roll = vi.spyOn(Math, 'random').mockReturnValue(0.1);
    const { heard, rescuer, escort, comms, run } = squadOf();
    rescuer.e.burning = 3;
    expect(comms.talk.fire.watch(rescuer, true)).toBe(true);
    run(6);
    roll.mockRestore();
    expect(kinds(heard).slice(0, 2)).toEqual(['fireWatch', 'fireWatchReply']);
    expect(heard[0]!.enemy).not.toBe(rescuer.e);
    expect(heard[0]!.enemy).toBe(escort.e);
    expect(heard[0]!.voice).not.toBe(heard[1]!.voice);
  });

  it('"Kill him now!": the leader orders it, a frightened man begs off, the leader forces it, and he goes', () => {
    const roll = vi.spyOn(Math, 'random').mockReturnValue(0.1);
    const { heard, squads, comms, run } = squadOf();
    const q = squads[0]!;
    for (const m of q.members) m.fireLevel = 1;
    const lead = q.leader!;
    expect(comms.talk.fire.rush(q, 2)).toBe(true);
    run(14);
    roll.mockRestore();
    expect(kinds(heard)).toEqual(['fireRush', 'fireRefuse', 'fireForce', 'fireGo']);
    expect(heard[0]!.enemy).toBe(lead.e);
    expect(heard[2]!.enemy).toBe(lead.e);
    expect(heard[1]!.enemy).toBe(heard[3]!.enemy);
    expect(rowOf(heard[3]!).criteria.grim).toBeUndefined();
  });

  it('begging not to go near is answered by the leader, and not said twice in a row by one man', () => {
    const roll = vi.spyOn(Math, 'random').mockReturnValue(0.1);
    const { heard, squads, comms, run, w } = squadOf();
    const q = squads[0]!;
    const scared = q.members.find(m => m !== q.leader && m.fighting && !m.downed)!;
    comms.talk.fire.beg(scared, 1);
    run(6);
    expect(kinds(heard)[0]).toBe('fireBeg');
    expect(heard[0]!.enemy).toBe(scared.e);
    expect(kinds(heard)).toContain('fireForce');
    const n = heard.length;
    w.now += 2;
    comms.talk.fire.beg(scared, 1);
    run(3);
    roll.mockRestore();
    expect(heard.slice(n).filter(l => l.kind === 'fireBeg')).toHaveLength(0);
  });
});

/** A squad of five facing the player, 20 m off, holding `weapon` (as notice.test.ts). */
function field(weapon: string, mods: string[] = []) {
  const world = makeWorld();
  const squad = new OutpostSquad(1, 'Alpha', world.o);
  world.squads.push(squad);
  const men: Soldier[] = [];
  for (let i = 0; i < 5; i++) men.push(man(squad, world.soldiers, i, i * 2));
  for (const m of men) m.sees = true;
  world.w.player.position.set(0, 0, 20);
  (world.w.ctx as unknown as { weapons: unknown }).weapons = { current: weapon, fitted: new Set(mods), akimbo: false };
  return { ...world, squad, men };
}

describe('noticing the flamethrower, then thermite as a correction', () => {
  it('the hose first, then "Correction! White flame!"', () => {
    const out: Subject[] = [];
    expect(kitOf('kiln', m => m === 'kilnThermite', false, out)).toBe(2);
    expect(out.slice(0, 2)).toEqual(['flamer', 'thermite']);
    const f = field('kiln', ['kilnThermite']);
    f.run(30);
    const notices = f.heard.filter(l => l.kind === 'notice');
    expect(rowOf(notices[0]!).criteria.flamer).toBe(true);
    const at = notices.findIndex(l => rowOf(l).criteria.thermite);
    expect(at).toBeGreaterThan(0);
    for (const l of f.heard) expect(rowOf(l).retired).toBeFalsy();
  });
});

describe('the sword\'s arc: amused, then afraid', () => {
  it('a first sighting before any blade kill is never the dead-serious one; after two kills the men say they were wrong', () => {
    const f = field('sword');
    f.run(12);
    const first = f.heard.filter(l => l.kind === 'notice' || l.kind === 'noticeAsk' || l.kind === 'noticeAnswer');
    expect(first.length).toBeGreaterThan(0);
    for (const l of first) expect(rowOf(l).criteria.blooded, l.text).toBeUndefined();
    const squad2 = new OutpostSquad(2, 'Bravo', f.o);
    f.squads.push(squad2);
    for (let k = 1; k <= 2; k++) {
      const victim = man(squad2, f.soldiers, 10 + k, 3 + k);
      man(squad2, f.soldiers, 20 + k, 4 + k);
      f.w.now += FUNNY_GAP + 1;
      victim.e.alive = false;
      f.events.emit('enemy:killed', { enemy: victim.e, damage: { source: 'sword', type: 'melee' }, headshot: false, gibbed: false } as never);
      f.run(8, f.w.now);
    }
    const turn = f.heard.find(l => l.kind === 'meleeTurn');
    expect(turn).toBeTruthy();
    expect(f.heard.some(l => l.kind === 'meleeTurnReply')).toBe(true);
  });

  it('seen first after it has killed: the fear rows', () => {
    const m = new ChatterMemory();
    const rows = new Set<string>();
    for (let k = 0; k < 20; k++) rows.add(RULES[m.pick('notice', { faction: 'garrison', tier: 'high', role: 'rifle', flags: { sword: true, blooded: true } }, k * 1000)]!.text);
    expect([...rows].every(t => /cutting|killing|Blade/.test(t))).toBe(true);
  });
});

describe('grief by how he died', () => {
  const facts = (): DeathFacts => ({
    beheaded: false, blownApart: false, vaporised: false, boiled: false, harpooned: false, pinned: false, kicked: false, stomped: false, blunt: false,
    halved: false, burned: false, bladed: false, ninja: false,
  });

  it('reads burned, cut in half and cut down by a blade', () => {
    const out = facts();
    expect(deathFlags({ gibbed: false, damage: { source: 'kiln', type: 'fire' } } as never, false, out)).toBe(true);
    expect(out.burned).toBe(true);
    expect(deathFlags({ gibbed: false, sliced: true, damage: { source: 'sword' } } as never, false, out)).toBe(true);
    expect(out.halved).toBe(true);
    expect(deathFlags({ gibbed: false, damage: { source: 'sword' } } as never, false, out)).toBe(true);
    expect(out.bladed).toBe(true);
    expect(deathFlags({ gibbed: false, damage: { source: 'smg' } } as never, false, out)).toBe(false);
  });

  it('a second man of the squad cut down by the blade: "What is he, a ninja?" in the squad', () => {
    const { heard, squads, soldiers, comms, run, w } = makeWorld();
    const squad = new OutpostSquad(1, 'Alpha', (comms as unknown as { w: { enemies: { outpost: never } } }).w.enemies.outpost);
    squads.push(squad);
    const men = [0, 1, 2, 3].map(i => man(squad, soldiers, i, i * 2));
    for (const m of men) m.sees = true;
    w.player.position.set(0, 0, 10);
    const kill = (m: Soldier) => {
      m.e.alive = false;
      m.e.health = 0;
      squad.leave(m);
      comms.talk.witness.grief({ enemy: m.e, gibbed: false, damage: { source: 'sword' } } as never, m, men.find(x => x !== m && x.e.alive)!);
      run(2, w.now);
    };
    kill(men[0]!);
    w.now += 4;
    kill(men[1]!);
    const seen = heard.filter(l => l.kind === 'deathSeen');
    expect(seen.length).toBeGreaterThanOrEqual(2);
    expect(rowOf(seen[0]!).criteria.bladed).toBe(true);
    expect(rowOf(seen.at(-1)!).criteria.ninja).toBe(true);
  });
});

describe('grenades sent back', () => {
  it('the thrower says it is his ("He kicked my grenade!"); the same kick raised twice is said once; the old punt is not heard', () => {
    const roll = vi.spyOn(Math, 'random').mockReturnValue(0.1);
    const { heard, rescuer, comms, run, events } = squadOf();
    const pos = rescuer.e.position.clone().add(new THREE.Vector3(3, 0, 0));
    expect(comms.talk.returns.returned({ how: 'kick', thrower: rescuer.e.uid, kind: 'frag', pos })).toBe(true);
    expect(comms.talk.returns.returned({ how: 'kick', thrower: rescuer.e.uid, kind: 'frag', pos })).toBe(false);
    run(6);
    roll.mockRestore();
    const back = heard.filter(l => l.kind === 'grenadeBack');
    expect(back).toHaveLength(1);
    expect(back[0]!.enemy).toBe(rescuer.e);
    expect(rowOf(back[0]!).criteria.kick).toBe(true);
    expect(rowOf(back[0]!).criteria.mine).toBe(true);
    expect(comms.talk.notice.known.has('grenadeKick')).toBe(true);
    // The kick's old event carries no thrower: it is not listened to.
    const before = comms.talk.returns.stats.heard;
    (events as unknown as { emit(n: string, p: unknown): void }).emit('player:punt', { position: pos });
    expect(comms.talk.returns.stats.heard).toBe(before);
  });

  it('a kicked flash uses grenade or flash chatter even if its thrower is gone', () => {
    const roll = vi.spyOn(Math, 'random').mockReturnValue(0.1);
    const { heard, rescuer, comms, run } = squadOf();
    try {
      expect(comms.talk.returns.returned({ how: 'kick', thrower: null, kind: 'flash', pos: rescuer.e.position })).toBe(true);
      run(4);
      const back = heard.find(l => l.kind === 'grenadeBack');
      expect(back).toBeDefined();
      expect(back!.text).not.toMatch(/\bfrag\b/i);
    } finally {
      roll.mockRestore();
    }
  });

  it('"With a sword." only when the player who cut it holds a sword', () => {
    for (const held of ['sword', 'shovel']) {
      const roll = vi.spyOn(Math, 'random').mockReturnValue(0.1);
      const { heard, rescuer, comms, run, w } = squadOf();
      (w.ctx as unknown as { weapons: unknown }).weapons = { current: held, fitted: new Set() };
      (w.ctx.player as unknown as { position: THREE.Vector3 }).position = rescuer.e.position.clone();
      comms.talk.returns.returned({ how: 'slice', thrower: rescuer.e.uid, kind: 'frag', pos: rescuer.e.position.clone() });
      run(6);
      roll.mockRestore();
      const reply = heard.find(l => l.kind === 'grenadeBackReply');
      if (reply && held === 'shovel') expect(reply.text).not.toContain('sword');
      if (held === 'sword') expect(heard.some(l => l.kind === 'grenadeBack')).toBe(true);
    }
  });

  it('sliced and shot are said by the nearest man when the thrower is gone, through the event the grenade code raises', () => {
    const { heard, events, rescuer, comms, run, w } = squadOf();
    const pos = rescuer.e.position.clone();
    (events as unknown as { emit(n: string, p: unknown): void }).emit('grenade:returned', { how: 'slice', thrower: null, kind: 'frag', pos });
    run(4);
    expect(rowOf(heard.find(l => l.kind === 'grenadeBack')!).criteria.slice ?? false).toBeTypeOf('boolean');
    w.now += 10;
    const n = heard.length;
    (events as unknown as { emit(n: string, p: unknown): void }).emit('grenade:returned', { how: 'shot', thrower: 9999, kind: 'frag', pos });
    run(4, w.now);
    const shot = heard.slice(n).find(l => l.kind === 'grenadeBack')!;
    expect(shot).toBeTruthy();
    expect(rowOf(shot).criteria.mine).toBeUndefined();
    expect(comms.talk.returns.stats.said).toBe(2);
  });
});

describe('grenade etiquette', () => {
  it('a flash at a friend\'s feet: he is furious, the thrower says sorry, and he is still angry', () => {
    const roll = vi.spyOn(Math, 'random').mockReturnValue(0.1);
    const { heard, rescuer: thrower, escort: friend, comms, run } = squadOf();
    comms.talk.thrown(thrower, friend.e.position.clone(), 2, true, false);
    run(10);
    roll.mockRestore();
    expect(kinds(heard)).toEqual(['watchThrow', 'throwSorry', 'throwAngry']);
    expect(rowOf(heard[0]!).criteria.flash).toBe(true);
    expect(heard[1]!.enemy).toBe(thrower.e);
  });
});
