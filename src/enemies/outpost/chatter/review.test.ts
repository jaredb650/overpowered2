/**
 * Squad chatter 2, the review of stages 1 to 6: each case is a fault the review found, played out. A recycled soldier never
 * speaks for a dead man, a thrown frag is always called, a queued warning keeps its hazard, a rescue moves on through its
 * stages, a blast is put down to the grenade that made it, "Where is he?" points at the player that was seen, a guest's stim and
 * slam are seen by the host's men, jokes are for men who are Fine, the lines-a-minute cap holds line by line, the sticky bomb's
 * warning and punchline follow that charge, a prisoner talks once on every screen, a nickname needs a report, a death is told
 * only by a man who saw it, waiting feats are looked for at the scans' pace, nothing is kept for a squad that is gone, and a
 * heavy gun's spin-up is heard.
 */
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CommsKind, CommsLine } from '../events';
import { Outpost } from '../index';
import { OutpostSquad } from '../squad';
import type { Soldier } from '../soldier';
import { soldierAttacks } from '../weapons';
import { Prisoners } from '../prisoners';
import { RULES } from './lines';
import { ALLOW, BIT, classOf } from './condition';
import { PER_MINUTE } from './conversations';
import { SPEAK_RATE } from './rules';
import { DOING } from '../../../net/pose';
import { kinds, makeWorld, man, squadOf } from './testKit';

vi.mock('../../attacks', async original => ({
  ...(await original<object>()),
  say: vi.fn(),
  shout: vi.fn(),
  muzzleOf: (e: { center: THREE.Vector3 }, out: THREE.Vector3) => out.copy(e.center),
}));

afterEach(() => vi.restoreAllMocks());

const rowOf = (l: { row?: number }) => RULES[l.row!]!;

let fresh = 5000;
/** The pool hands this soldier to a new man: a new body, alive, with a new uid. */
function recycle(s: Soldier): void {
  const e = s.e as unknown as { uid: number; alive: boolean; health: number };
  e.uid = fresh++;
  e.alive = true;
  e.health = 100;
}

/** A squad of five facing the player 20 m off, all with him in view. */
function field() {
  const world = makeWorld();
  const squad = new OutpostSquad(1, 'Alpha', world.o);
  world.squads.push(squad);
  const men: Soldier[] = [];
  for (let i = 0; i < 5; i++) men.push(man(squad, world.soldiers, i, i * 2));
  world.w.player.position.set(0, 0, 20);
  const weapons = { current: 'smg', fitted: new Set<string>(), akimbo: false };
  (world.w.ctx as unknown as { weapons: typeof weapons }).weapons = weapons;
  return { ...world, squad, men, weapons };
}

describe('1. a recycled soldier never speaks for the man who had him', () => {
  it('a man gone from the roster is nobody in his conversation, even once the pool gives his soldier to a new man', () => {
    const { w, heard, rescuer: a, escort: b, comms, run } = squadOf();
    const c = comms.talk.open('revenge', a, b)!;
    c.nextAt = 1;
    c.step('b', 'revengeAnswer', { about: 'a' });
    b.e.alive = false;
    b.e.health = 0;
    comms.talk.detached(b);
    recycle(b);
    run(6, w.now);
    expect(heard.filter(l => l.enemy === b.e)).toEqual([]);
  });

  it('even without the detach, a role cast with one body does not answer with the next', () => {
    const { w, heard, rescuer: a, escort: b, comms, run } = squadOf();
    const c = comms.talk.open('revenge', a, b)!;
    c.nextAt = 1;
    c.step('b', 'revengeAnswer', { about: 'a' });
    recycle(b);
    run(6, w.now);
    expect(kinds(heard)).not.toContain('revengeAnswer');
  });

  it('the nuke\'s cut-off cuts that call, never the next thing said with the same body', () => {
    const f = field();
    f.squad.radioman = f.men[2]!;
    const cuts: unknown[] = [];
    f.events.on('comms:cut', c => cuts.push(c));
    f.events.emit('callin:used', { id: 'nuke', position: new THREE.Vector3() } as never);
    const call = f.heard.find(l => l.kind === 'callinRadio')!;
    expect(call).toBeTruthy();
    // He is hit just before the cut was due: his scream cuts his own call (a real cut), and the timer set for the call must not
    // cut the scream.
    const due = call.text.length * SPEAK_RATE * 0.68;
    f.run(due - 0.15, f.w.now);
    expect(f.comms.say('hit', f.men[2]!)).toBeGreaterThan(0);
    const before = cuts.length;
    f.run(3, f.w.now);
    expect(cuts.length).toBe(before);
  });
});

describe('2. a live grenade never leaves a hand in silence', () => {
  function thrower() {
    const world = makeWorld();
    const squad = new OutpostSquad(1, 'Alpha', world.o);
    world.squads.push(squad);
    const s = man(squad, world.soldiers, 0, 0);
    const mate = man(squad, world.soldiers, 1, 3);
    const spawned: { explosion?: { throwTag?: number } }[] = [];
    Object.assign(world.o, { comms: world.comms, flashbang: () => {}, track: { velocity: new THREE.Vector3() } });
    Object.assign(world.w.ctx, { combat: { spawnProjectile: (p: never) => spawned.push(p) }, audio: { play: () => {} } });
    Object.assign(world.w, { telegraphs: { zone: () => {} } });
    Object.assign(s.e, { char: { anim: { play: () => {} } }, damageMul: 1 });
    s.e.center.set(0, 1.5, 0);
    s.grenades = 1;
    s.throwAt.set(0, 0, 15);
    s.throwKind = 'frag';
    const grenade = soldierAttacks('trooper').find(a => a.name === 'grenade')!;
    return { ...world, s, mate, grenade, spawned };
  }

  it('a dazed man who throws calls it: a plain "Frag out!", once', () => {
    const t = thrower();
    t.s.injuries.concussedUntil = 10;
    t.grenade.begin(t.s.e, t.w);
    t.w.now = 0.6;
    t.grenade.fire(t.s.e, t.w, 0);
    t.run(4, t.w.now);
    expect(t.heard.filter(l => l.enemy === t.s.e).map(l => l.kind)).toEqual(['frag']);
    expect(t.spawned).toHaveLength(1);
    expect(t.spawned[0]!.explosion?.throwTag).toBeGreaterThan(0);
  });

  it('a call lost at the pin (his squad\'s turn) is said at the release, and said once', () => {
    const t = thrower();
    // His mate has the squad's turn with a line nothing cuts.
    expect(t.comms.say('frag', t.mate)).toBeGreaterThan(0);
    t.heard.length = 0;
    t.w.now = 0.1;
    t.grenade.begin(t.s.e, t.w);
    expect(kinds(t.heard)).toEqual([]);
    t.w.now = 0.7;
    t.grenade.fire(t.s.e, t.w, 0);
    t.run(6, t.w.now);
    expect(t.heard.filter(l => l.enemy === t.s.e).map(l => l.kind)).toEqual(['frag']);
  });

  it('a call said at the pin is not said again at the release', () => {
    const t = thrower();
    t.grenade.begin(t.s.e, t.w);
    t.w.now = 0.6;
    t.grenade.fire(t.s.e, t.w, 0);
    expect(kinds(t.heard)).toEqual(['frag']);
  });
});

describe('3. a warning queued for its turn keeps the hazard it was about', () => {
  it('the facts object reused for the next warning does not change the one waiting', () => {
    const { w, heard, comms, rescuer: a, escort: b, run } = squadOf();
    // b has the squad's turn with a critical line: a's warning waits behind it.
    expect(comms.say('frag', b)).toBeGreaterThan(0);
    const flags: Record<string, boolean> = { napalm: true };
    expect(comms.say('hazardWarn', a, null, { flags })).toBe(-1);
    delete flags.napalm;
    flags.phosphorus = true;
    run(6, w.now);
    const warn = heard.find(l => l.kind === 'hazardWarn')!;
    expect(warn).toBeTruthy();
    expect(rowOf(warn).criteria.napalm).toBe(true);
  });
});

describe('4. a rescue moves on through its stages, and a death ends it', () => {
  it('the drag starting while "I\'m going for him!" is still being said takes over', () => {
    const { w, heard, rescuer, patient, comms, run } = squadOf();
    expect(comms.talk.rescue('go', rescuer, patient)).toBe(true);
    w.now = 0.5;
    expect(comms.talk.rescue('drag', rescuer, patient)).toBe(true);
    run(10, w.now);
    expect(kinds(heard)).toContain('dragStart');
  });

  it('the rescuer killed mid-drag: the man on the floor says so', () => {
    const { w, heard, rescuer, patient, comms, run } = squadOf();
    rescuer.patient = patient;
    patient.rescuer = rescuer;
    expect(comms.talk.rescue('drag', rescuer, patient)).toBe(true);
    w.now = 0.3;
    rescuer.e.alive = false;
    rescuer.e.health = 0;
    comms.talk.detached(rescuer);
    run(8, w.now);
    expect(kinds(heard)).toContain('rescuerKilled');
  });
});

describe('5. a blast is put down to the grenade that made it', () => {
  it('two frags at once at the same spot: the death is the second thrower\'s, said once for two dead', () => {
    const roll = vi.spyOn(Math, 'random').mockReturnValue(0.9);
    const { w, events, heard, comms, run, rescuer: first, escort: second, patient: v1, extra } = squadOf();
    v1.downed = false;
    const v2 = extra[0]!;
    const spot = v1.e.position.clone();
    comms.talk.thrown(first, spot, 1, false);
    const tag = comms.talk.thrown(second, spot, 1, false);
    roll.mockRestore();
    w.now = 1;
    for (const v of [v1, v2]) {
      v.e.alive = false;
      events.emit('enemy:killed', { enemy: v.e, damage: { source: 'frag', type: 'explosive', throwTag: tag } } as never);
    }
    run(10, 1);
    expect(kinds(heard).filter(k => k === 'fragKilled')).toHaveLength(1);
    expect(heard.find(l => l.kind === 'fragKilledReply')?.enemy).toBe(second.e);
  });

  it('a kill by a frag nobody tagged is not put down to anyone', () => {
    const { w, events, heard, comms, run, rescuer: thrower, patient: victim } = squadOf();
    victim.downed = false;
    comms.talk.thrown(thrower, victim.e.position.clone(), 1, false);
    w.now = 1;
    victim.e.alive = false;
    events.emit('enemy:killed', { enemy: victim.e, damage: { source: 'frag', type: 'explosive' } } as never);
    run(8, 1);
    expect(kinds(heard)).not.toContain('fragKilled');
  });
});

describe('6. "Where is he?" is answered about the player who was seen', () => {
  it('a guest seen by another squad: the bearing and the height are the guest\'s, read when the answer is due', () => {
    const world = makeWorld();
    const alpha = new OutpostSquad(1, 'Alpha', world.o);
    const bravo = new OutpostSquad(2, 'Bravo', world.o);
    world.squads.push(alpha, bravo);
    const asker = man(alpha, world.soldiers, 0, 0);
    man(alpha, world.soldiers, 1, 2);
    const seer = man(bravo, world.soldiers, 2, 60);
    seer.sees = true;
    bravo.radioman = seer;
    const host = { position: new THREE.Vector3(0, 0, -80), alive: true };
    const guest = { position: new THREE.Vector3(80, 9, 0), alive: true };
    (seer.e as unknown as { quarry: unknown }).quarry = guest;
    const sense = world.w.player.position;
    sense.copy(host.position);
    Object.assign(world.o, {
      crowd: { players: () => [{ player: host }, { player: guest }] },
      focus: (p: { position: THREE.Vector3 } | null) => sense.copy((p ?? host).position),
    });
    alpha.knownAt = 0;
    alpha.seenAt = -10;
    world.w.now = 1;
    world.comms.update();
    world.run(8, 1.05);
    const answer = world.heard.find(l => l.kind === 'hereHeIs')!;
    expect(answer).toBeTruthy();
    expect(answer.slots?.cardinal).toBe('east');
    expect(rowOf(answer).criteria.roof || rowOf(answer).criteria.above).toBe(true);
    // Back on the host's own player once it is said.
    expect(sense.equals(host.position)).toBe(true);
    void asker;
  });
});

describe('7. a guest\'s stim and big slam are seen by the host\'s men', () => {
  it('a stim in a guest\'s pose: "He\'s patching up, push!"', () => {
    const f = field();
    for (const m of f.men) m.sees = true;
    const pose = { move: 'idle', weapon: 'smg', flags: 0 };
    const remote = {
      char: { root: { position: new THREE.Vector3(4, 0, 15) } },
      buffer: { latest: () => ({ pose }) },
      watcher: { held: false, holding: 'smg', has: () => false },
      downed: false,
    };
    Object.assign(f.w.ctx, { coop: { remotes: new Map([['g', remote]]) } });
    f.run(1);
    pose.flags = DOING.stim;
    f.run(2, f.w.now);
    const line = f.heard.find(l => l.kind === 'momentSeen');
    expect(line).toBeTruthy();
    expect(rowOf(line!).criteria.stim).toBe(true);
  });

  it('a guest\'s slam note on the host is remarked on as the host\'s own slam is', () => {
    const f = field();
    const host = { noise: () => {}, comms: f.comms, commanderDisabled: true, seizeOpening: () => {} };
    Outpost.prototype.told.call(host as never, { player: {} } as never, { kind: 'slam', n: 6, what: '', at: new THREE.Vector3(2, 0, 3), left: 1 });
    f.run(5);
    expect(f.comms.talk.notice.knows('slam')).toBe(true);
  });
});

describe('8. jokes are for men who are Fine', () => {
  const fineOnly = (i: number): boolean => (ALLOW[i]! & ~BIT.fine) === 0;

  it('every Wiseguy row (but the few said straight), every row marked a joke and every row of a joke concept', () => {
    RULES.forEach((r, i) => {
      if (r.joke === true) expect(fineOnly(i), r.id).toBe(true);
      if (r.personality === 'wiseguy' && r.joke !== false) expect(fineOnly(i), r.id).toBe(true);
      if (classOf(r.concept) === 'joke') expect(fineOnly(i), r.id).toBe(true);
    });
    // Four from squad chatter 2, his three last words with the pistol at his head (`selfEnd`), five of his answers said
    // straight (talking to each other 2, 2026-12-04), and his execution witness reaction (`execWitness`, stage D).
    const straight = RULES.filter(r => r.personality === 'wiseguy' && r.joke === false).map(r => r.text);
    // And 22 from the flamethrower, the sword's turn, grief by method, grenades and etiquette (2026-12-04): a wiseguy facing fire
    // or watching a man burn is not joking ("They should not be excited to get incinerated to death").
    // And 14 from Overtime's script (tools/voice/overtime-rows.py): under the General, at a death, or about the next round, he is not
    // joking ("...Right. No more jokes on the net. I mean it."). Plus 1 execution witness reaction (`execWitness`).
    // And 29 from Soldier AI 2 (tools/voice/ai2-rows.py): hauling a friend up, giving up, a last stand, a last call. He is not joking.
    expect(straight).toHaveLength(78);
  });

  it('"Sorry. Mostly sorry." and "Does the turret take requests?" are not said hurt; the plain answers still are', () => {
    for (const text of ['Sorry. Mostly sorry.', 'Does the turret take requests?', 'Log that as enemy action.']) {
      const i = RULES.findIndex(r => r.text === text);
      expect(i, text).toBeGreaterThanOrEqual(0);
      expect(fineOnly(i), text).toBe(true);
    }
    const open = (concept: CommsKind, cond: keyof typeof BIT) => RULES.some((r, i) => r.concept === concept && (ALLOW[i]! & BIT[cond]) !== 0);
    expect(open('backBlastReply', 'hurt')).toBe(true);
    expect(open('callinAsk', 'hurt')).toBe(true);
    expect(open('callinAsk', 'broken')).toBe(true);
    expect(open('hazardWarn', 'hurt')).toBe(true);
  });
});

describe('9. the lines-a-minute cap holds line by line', () => {
  it('a long conversation opened with room for two lines says no more than the cap allows', () => {
    const { w, comms, rescuer: lead, extra, escort, run } = squadOf();
    const times = (comms.talk as unknown as { lineTimes: Float64Array }).lineTimes;
    for (let i = 0; i < PER_MINUTE - 2; i++) times[i] = 0;
    (comms.talk as unknown as { lineHead: number }).lineHead = PER_MINUTE - 2;
    const c = comms.talk.open('soundOff', lead, escort)!;
    expect(c).toBeTruthy();
    c.step('a', 'soundOff');
    for (const m of [escort, ...extra]) c.step('b', 'soundUp', { who: m });
    c.step('a', 'soundOffDead', { dead: null, pause: 1 });
    run(40, w.now);
    expect(comms.talk.log.length).toBeLessThanOrEqual(2);
    let inMinute = 0;
    for (let i = 0; i < PER_MINUTE; i++) if (times[i]! > -1) inMinute++;
    expect(inMinute).toBeLessThanOrEqual(PER_MINUTE);
  });
});

describe('10. the sticky bomb follows that charge', () => {
  it('nobody near to see it at first: he is warned once a friend comes close', () => {
    const roll = vi.spyOn(Math, 'random').mockReturnValue(0.9);
    const f = field();
    const stuck = f.men[1]!;
    for (const m of f.men) if (m !== stuck) m.e.position.x += 40;
    (stuck.e as unknown as { bolted: number }).bolted = 30;
    f.run(3);
    expect(kinds(f.heard)).not.toContain('hazardWarn');
    f.men[0]!.e.position.set(stuck.e.position.x + 3, 0, 0);
    f.run(6, f.w.now);
    roll.mockRestore();
    expect(f.heard.some(l => l.kind === 'hazardWarn' || l.kind === 'stuckOnYou')).toBe(true);
  });

  it('shot dead with the charge still on him: no "...That was a bomb."', () => {
    const roll = vi.spyOn(Math, 'random').mockReturnValue(0.1);
    const f = field();
    const stuck = f.men[1]!;
    (stuck.e as unknown as { bolted: number }).bolted = 8;
    f.run(4);
    expect(kinds(f.heard)).toEqual(expect.arrayContaining(['stuckOnYou', 'stuckWhat']));
    roll.mockRestore();
    f.w.now = 5;
    stuck.e.alive = false;
    stuck.e.health = 0;
    f.events.emit('enemy:killed', { enemy: stuck.e, damage: { source: 'rifle', type: 'bullet' } } as never);
    f.run(10, f.w.now);
    expect(kinds(f.heard)).not.toContain('stuckAfter');
  });
});

describe('11. a prisoner gives them up once, by row, on every screen', () => {
  function interrogation() {
    const world = makeWorld();
    const alpha = new OutpostSquad(1, 'Alpha', world.o);
    const bravo = new OutpostSquad(2, 'Bravo', world.o);
    world.squads.push(alpha, bravo);
    const prisoner = man(alpha, world.soldiers, 0, 0);
    prisoner.surrendered = true;
    const talker = man(alpha, world.soldiers, 1, 2);
    for (let i = 0; i < 3; i++) man(bravo, world.soldiers, 2 + i, 30 + i);
    bravo.leader = bravo.members[0]!;
    Object.assign(world.w.ctx, { hud: { marker: () => ({}) }, world: { zoneAt: () => ({ name: 'Motor Pool' }) } });
    const p = { o: world.o, w: world.w, marks: [], said: [], revealUntil: 0, marksUntil: 0 };
    const tell = (Prisoners.prototype as unknown as { tell(this: typeof p, s: Soldier): void }).tell;
    Object.assign(world.o, { comms: world.comms });
    return { ...world, prisoner, talker, tell: () => tell.call(p, prisoner) };
  }

  it('his squad mid-line: he still says it now, as a row, and not again when the turn comes round', () => {
    const t = interrogation();
    expect(t.comms.say('frag', t.talker)).toBeGreaterThan(0);
    t.heard.length = 0;
    t.tell();
    t.run(8, t.w.now);
    const his = t.heard.filter(l => l.enemy === t.prisoner.e);
    expect(his.map(l => l.kind)).toEqual(['captiveTell']);
    expect(his[0]!.row).toBeGreaterThanOrEqual(0);
    expect(his[0]!.text).toContain('Bravo');
  });

  it('asked again inside the row\'s cooldown: a row again, never words a guest cannot rebuild', () => {
    const t = interrogation();
    t.tell();
    t.w.now = 3;
    t.tell();
    const his = t.heard.filter(l => l.enemy === t.prisoner.e);
    expect(his).toHaveLength(2);
    for (const l of his) expect((l as CommsLine).row).toBeGreaterThanOrEqual(0);
  });
});

describe('12. a nickname needs a report; kills count from the start', () => {
  it('a sword in plain view past the give-up time with no report said: known, but never "Sword guy!"', () => {
    const f = field();
    f.weapons.current = 'sword';
    for (const m of f.men) m.sees = true;
    // No room for any conversation all along.
    const times = (f.comms.talk as unknown as { lineTimes: Float64Array }).lineTimes;
    for (let t = 0; t < 50; t += 0.1) {
      times.fill(t);
      f.w.now = t;
      f.comms.update();
    }
    expect(f.comms.talk.notice.knows('sword')).toBe(true);
    const flags: Record<string, boolean> = {};
    for (let i = 0; i < 40; i++) f.comms.talk.notice.nick(f.men[0]!, flags);
    expect(flags.nickSword).not.toBe(true);
  });

  it('kills before the first sighting are in the count said later', () => {
    const f = field();
    for (const m of f.men) m.sees = false;
    const kill = (s: Soldier) => {
      s.e.alive = false;
      f.events.emit('enemy:killed', { enemy: s.e, damage: { source: 'sword', type: 'melee' } } as never);
    };
    kill(f.men[3]!);
    kill(f.men[4]!);
    f.comms.talk.notice.known.add('sword');
    f.w.now = 100;
    kill(f.men[2]!);
    expect(f.comms.talk.notice.kills.get('sword')).toBe(3);
    f.run(10, 100);
    const count = f.heard.find(l => l.kind === 'gearCount');
    expect(count?.text).toMatch(/three/i);
  });
});

describe('13. only a man who saw it says how his friend died', () => {
  it('behind solid cover: the plain "Man down" instead', () => {
    const kill = { gibbed: false, headshot: false, severedCount: 0, damage: { source: 'autoclave', type: 'melee' } } as never;
    const blind = field();
    Object.assign(blind.w, { director: { clearLine: () => false } });
    const dead = blind.men[1]!;
    dead.e.alive = false;
    dead.e.position.set(12, 0, 0);
    expect(blind.comms.talk.witness.grief(kill, dead, blind.men[0]!)).toBe(false);
    const clear = field();
    Object.assign(clear.w, { director: { clearLine: () => true } });
    const d2 = clear.men[1]!;
    d2.e.alive = false;
    d2.e.position.set(12, 0, 0);
    expect(clear.comms.talk.witness.grief(kill, d2, clear.men[0]!)).toBe(true);
  });
});

describe('14. a feat nobody can see yet is looked for at the scans\' pace', () => {
  it('a decoy with no fit witness does not rescan the roster every frame', () => {
    const count = (withDecoy: boolean): number => {
      const f = field();
      for (const m of f.men) m.injuries.mute = true;
      const spy = vi.spyOn(f.comms, 'canSay');
      if (withDecoy) f.events.emit('decoy:deployed', { position: new THREE.Vector3(2, 0, 2) } as never);
      for (let t = 0; t < 10; t += 1 / 60) {
        f.w.now = t;
        f.comms.update();
      }
      const n = spy.mock.calls.length;
      spy.mockRestore();
      return n;
    };
    // 12 s of looking (5 s delay, 12 s window) at 60 frames a second would be thousands of looks at five men.
    expect(count(true) - count(false)).toBeLessThan(150);
  });
});

describe('15. nothing is kept for a squad that is gone, or by a finished conversation', () => {
  it('a wiped squad\'s dead leave the sound-off list; a cleared conversation lets go of its men', () => {
    const { w, events, comms, squads, rescuer, escort, run } = squadOf();
    rescuer.e.alive = false;
    events.emit('enemy:killed', { enemy: rescuer.e, damage: { source: 'rifle', type: 'bullet' } } as never);
    const fallen = (comms.talk as unknown as { fallen: Map<unknown, unknown> }).fallen;
    expect(fallen.size).toBe(1);
    squads.length = 0;
    run(2, w.now);
    expect(fallen.size).toBe(0);

    const { comms: c2, rescuer: a, escort: b, extra } = squadOf();
    const c = c2.talk.open('soundOff', a, b)!;
    c.step('b', 'soundUp', { who: extra[0]! });
    c.clear();
    expect(c.steps[0]!.who).toBeNull();
    void escort;
  });
});

describe('16. a heavy gun spinning up is heard', () => {
  it('the rotary\'s spin-up (sent as `whine`) brings "Hear that spin?" from a man who cannot see him', () => {
    const f = field();
    for (const m of f.men) m.sees = false;
    f.events.emit('weapon:loop', { weapon: 'buzzsaw', kind: 'whine', on: true, at: new THREE.Vector3(0, 0, 30), normal: null } as never);
    f.run(6);
    const line = f.heard.find(l => l.kind === 'notice');
    expect(line).toBeTruthy();
    expect(rowOf(line!).criteria.heard).toBe(true);
  });
});
