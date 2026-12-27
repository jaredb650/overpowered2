/**
 * Squad chatter 2, the review of stages 5 and 6: each case is a fault that review found, played out. A recycled soldier never
 * answers a briefing, a ladder or an Office remark for the man who had him; a briefing waits for the air and never runs into a
 * fight or another wave; a ladder stops at the alarm; small talk cut short only once it started, the leader too; a guest's
 * screen cuts a line of a man it killed itself; small talk stops mid-word for a shot, a guest's loud shot too; the briefing's
 * facts are the last wave's own; a row is heard only when shown or played, and a once-ever gag is not shown twice on a profile;
 * heard rows reach storage; the Office names the room of the player it sees and spends it only once said; jokes in the stage 5
 * rows are for Fine men; a cornered man's bravado taunts are his.
 */
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CommsLine } from '../events';
import { Outpost } from '../index';
import { OutpostSquad } from '../squad';
import type { Soldier } from '../soldier';
import { standOff } from '../flight';
import { ChatterMemory, score, type ChatterFacts } from './rules';
import { RULES } from './lines';
import { ALLOW, BIT } from './condition';
import { VOICES } from './voices';
import { HeardRows, presentable, presented, type HeardStorage } from './heard';
import type { Convo } from './conversations';
import { Chatter } from '../../../net/world/chatter';
import { makeWorld, man } from './testKit';

const active = vi.hoisted(() => ({ def: { id: 'outpost' } as { id: string }, map: 'killhouse', ranked: true }));
vi.mock('../../../contracts/select', async original => ({ ...(await original<object>()), ACTIVE: active }));
vi.mock('../../attacks', async original => ({ ...(await original<object>()), say: vi.fn(), shout: vi.fn() }));
vi.mock('./radio', async original => ({ ...(await original<object>()), radioLoss: vi.fn() }));
vi.mock('./outcomes', async original => ({ ...(await original<object>()), revenge: vi.fn() }));

afterEach(() => {
  vi.restoreAllMocks();
  active.map = 'killhouse';
});

const rowOf = (l: { row?: number }) => RULES[l.row!]!;
const idOf = (id: string) => RULES.findIndex(r => r.id === id);

let fresh = 9000;
/** The pool hands this soldier to a new man (a reinforcement takes the dead man's slot): a new body, alive, a new uid. */
function recycle(s: Soldier): void {
  const e = s.e as unknown as { uid: number; alive: boolean; health: number };
  e.uid = fresh++;
  e.alive = true;
  e.health = 100;
}

/** The running conversations (the engine's pool). */
const pool = (w: ReturnType<typeof makeWorld>): Convo[] => (w.comms.talk as unknown as { pool: Convo[] }).pool;
const running = (w: ReturnType<typeof makeWorld>, id: string): Convo | undefined => pool(w).find(c => c.live && c.id === id);

/** Runs until `when` is true (or `max` s), a frame at a time. */
function until(w: ReturnType<typeof makeWorld>, when: () => boolean, max = 20): void {
  const end = w.w.now + max;
  while (!when() && w.w.now < end) {
    w.w.now += 0.05;
    w.comms.update();
  }
}

/** Every line with the time it was said. */
function timed(w: ReturnType<typeof makeWorld>): { at: number; line: CommsLine }[] {
  const out: { at: number; line: CommsLine }[] = [];
  w.events.on('comms:line', l => out.push({ at: w.w.now, line: { ...l } }));
  return out;
}

/** The squad's turn held by a long line until `end`: nothing cuts it, or (`tactical`) only a critical call. */
function hold(w: ReturnType<typeof makeWorld>, q: OutpostSquad, by: Soldier, end: number, tactical = false): void {
  (w.comms as unknown as { talks: Map<unknown, unknown> }).talks.set(q, {
    s: by, from: w.w.now, until: end, priority: tactical ? 'tactical' : 'critical', interruptible: tactical, text: 'x'.repeat(400), pain: false, radio: false, light: false,
  });
}

/** Squads come through the wire, one serial each (as arrivals.test.ts). */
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
    for (let i = 0; i < n; i++) men.push(man(q, world.soldiers, serial * 100 + i, 40 + i * 2));
    q.radioman = men[0]!;
    q.leader = men[1]!;
    return { q, men };
  };
  const wave = (n: number) => world.events.emit('wave:start', { wave: n, total: 4, boss: false });
  const clear = (n: number) => world.events.emit('wave:clear', { wave: n, bonus: 0 });
  const kill = (m: Soldier) => {
    m.e.alive = false;
    m.e.health = 0;
    world.events.emit('enemy:killed', { enemy: m.e, damage: { source: 'smg' } } as never);
  };
  const briefing = () => world.heard.filter(l => l.kind.startsWith('waveBrief'));
  return { ...world, arrive, wave, clear, kill, briefing };
}

/** Two squads of three standing about, nobody seeing the player (as quiet.test.ts). */
function yard() {
  const world = makeWorld();
  const alpha = new OutpostSquad(1, 'Alpha', world.o);
  const bravo = new OutpostSquad(2, 'Bravo', world.o);
  world.squads.push(alpha, bravo);
  const men: Soldier[] = [];
  for (let i = 0; i < 3; i++) men.push(man(alpha, world.soldiers, i, i * 2));
  for (let i = 0; i < 3; i++) men.push(man(bravo, world.soldiers, 10 + i, 60 + i * 2));
  alpha.radioman = men[2]!;
  bravo.radioman = men[5]!;
  return { ...world, alpha, bravo, men };
}

/** A yard with small talk running in Alpha, its opener in the air. */
function chatting() {
  vi.spyOn(Math, 'random').mockReturnValue(0.05);
  const f = yard();
  until(f, () => f.heard.some(h => h.kind === 'smallTalk'), 40);
  const c = running(f, 'smallTalk')!;
  expect(c).toBeTruthy();
  return { ...f, c };
}

class Box implements HeardStorage {
  readonly data = new Map<string, string>();
  writes = 0;
  fail = false;
  getItem(k: string): string | null {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string): void {
    if (this.fail) throw new Error('QuotaExceededError');
    this.writes++;
    this.data.set(k, v);
  }
}

// -------------------------------------------------------------------------------------------------------------------------------

describe('1. a recycled soldier never answers for the man who had him (already held by the previous fixes)', () => {
  it('a briefing\'s respondent whose soldier went to a reinforcement does not answer', () => {
    const f = wire();
    f.wave(1);
    f.arrive('Alpha');
    until(f, () => f.heard.some(l => l.kind === 'waveBrief'));
    const c = running(f, 'brief')!;
    const b = c.b!;
    expect(b).toBeTruthy();
    recycle(b);
    f.run(15, f.w.now);
    expect(f.heard.filter(l => l.enemy === b.e && l.kind.startsWith('waveBrief'))).toEqual([]);
  });

  it('a ladder\'s answer and an Office reply are not said by the new man either', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.05);
    const f = yard();
    const s = f.men[0]!;
    f.comms.talk.quiet.noise(f.o, s, f.w.now);
    const c = running(f, 'ladder')!;
    // His answer went out at once; the order is still to come, from the leader.
    const lead = c.c!;
    expect(lead).toBeTruthy();
    recycle(lead);
    const from = f.heard.length;
    f.run(8, f.w.now);
    expect(f.heard.slice(from).filter(l => l.enemy === lead.e)).toEqual([]);

    active.map = 'office';
    const o = wire();
    const { men } = o.arrive('Alpha');
    men[0]!.sees = true;
    for (let i = 0; i < men.length; i++) men[i]!.e.position.set(8 + i * 2, 0, 10);
    o.w.player.position.set(-9, 0, 3);
    until(o, () => o.heard.some(l => l.kind === 'officeSpot'), 6);
    const ob = running(o, 'office')!.b!;
    expect(ob).toBeTruthy();
    recycle(ob);
    o.run(6, o.w.now);
    expect(o.heard.filter(l => l.enemy === ob.e && l.kind === 'officeReply')).toEqual([]);
  });

  it('killing the man the pool gave a chatting soldier to is not "cut short"', () => {
    const f = chatting();
    const a = f.c.a!;
    recycle(a);
    expect(f.comms.talk.quiet.cutShort(a)).toBe(false);
    expect(f.heard.some(l => l.kind === 'smallTalkCut')).toBe(false);
  });
});

describe('2. briefings wait for the air and stop for a fight; a ladder stops at the alarm', () => {
  it('a squad that walks in with him in its sights fights first: no briefing while it sees him', () => {
    const f = wire();
    f.wave(1);
    const { men } = f.arrive('Alpha');
    men[2]!.sees = true;
    f.run(8, f.w.now);
    expect(f.briefing()).toEqual([]);
    // Out of sight again inside the briefing's wait: it is said then.
    men[2]!.sees = false;
    f.run(10, f.w.now);
    expect(f.briefing().map(l => l.kind)[0]).toBe('waveBrief');
  });

  it('a briefing stops when the squad makes contact, and when the next wave begins', () => {
    const f = wire();
    f.wave(1);
    const { men } = f.arrive('Alpha');
    until(f, () => f.heard.some(l => l.kind === 'waveBrief'));
    men[3]!.sees = true;
    f.run(15, f.w.now);
    expect(f.briefing().map(l => l.kind)).toEqual(['waveBrief']);

    const g = wire();
    g.wave(1);
    g.arrive('Alpha');
    until(g, () => g.heard.some(l => l.kind === 'waveBrief'));
    g.wave(2);
    g.run(15, g.w.now);
    expect(g.briefing().filter(l => rowOf(l).criteria.first).map(l => l.kind)).toEqual(['waveBrief']);
  });

  it('the briefing\'s opening report waits for the shared radio net like any call (the answers follow it)', () => {
    const f = wire();
    const lines = timed(f);
    // An air or vehicle call holds the net for the next few seconds.
    f.comms.noteRadio(3);
    f.wave(1);
    f.arrive('Alpha');
    f.run(20, f.w.now);
    const brief = lines.find(l => l.line.kind === 'waveBrief');
    expect(brief).toBeTruthy();
    expect(brief!.at).toBeGreaterThanOrEqual(4.4 - 1e-6);
    // The answer still comes straight after it.
    const ask = lines.find(l => l.line.kind === 'waveBriefAsk');
    expect(ask).toBeTruthy();
  });

  it('a stealth guard gone from suspicious to alert does not finish "Probably nothing."', () => {
    const f = yard();
    const agents = new Map<number, { state: string }>();
    for (const m of f.men) agents.set(m.e.uid, { state: 'unaware' });
    Object.assign(f.o, { isStealthMode: true, stealth: { lockdown: false, getAgent: (uid: number) => agents.get(uid) } });
    const s = f.men[0]!;
    agents.get(s.e.uid)!.state = 'suspicious';
    f.comms.talk.quiet.stealthChanged(f.o, s.e.uid, 'suspicious', 'unaware', 'sound', new THREE.Vector3(0, 0, 30));
    expect(f.heard.map(l => l.kind)).toEqual(['heardThat']);
    // He sees him properly: the alarm is up before the answer is due.
    agents.get(s.e.uid)!.state = 'alert';
    f.run(10, f.w.now);
    expect(f.heard.map(l => l.kind)).toEqual(['heardThat']);

    // Without the alarm, the ladder runs on as before.
    const g = yard();
    const calm = new Map<number, { state: string }>();
    for (const m of g.men) calm.set(m.e.uid, { state: 'unaware' });
    Object.assign(g.o, { isStealthMode: true, stealth: { lockdown: false, getAgent: (uid: number) => calm.get(uid) } });
    g.comms.talk.quiet.stealthChanged(g.o, g.men[0]!.e.uid, 'suspicious', 'unaware', 'sound', new THREE.Vector3(0, 0, 30));
    g.run(10, g.w.now);
    expect(g.heard.map(l => l.kind)).toContain('heardReply');
  });
});

describe('3. small talk cut short: once it started, and for a leader too', () => {
  it('a chatting squad leader killed: his friend reacts ("Hale? ...Hale!") in place of "Leader down", and the command still passes', () => {
    const f = chatting();
    const dead = f.c.a!;
    const friend = f.c.b!;
    Object.assign(f.o, { w: f.w, comms: f.comms, scare: () => {}, shock: () => {}, cover: { pick: () => null }, squadShattered: () => {} });
    f.alpha.leader = dead;
    dead.e.alive = false;
    dead.e.health = 0;
    const kill = { enemy: dead.e, damage: { source: 'smg' }, gibbed: false, headshot: false, severedCount: 0 } as never;
    f.events.emit('enemy:killed', kill);
    // The squad's own path: he leaves, the next man leads, and the loss is taken.
    f.alpha.leave(dead);
    expect(f.alpha.leader).toBeTruthy();
    f.alpha.onLoss(kill, true);
    const after = f.heard.slice(-1)[0]!;
    expect(after.kind).toBe('smallTalkCut');
    expect(after.enemy).toBe(friend.e);
    expect(f.heard.some(l => l.kind === 'leaderDown')).toBe(false);
    // The new leader takes command all the same.
    expect((f.alpha as unknown as { stunnedUntil: number }).stunnedUntil).toBeGreaterThan(f.w.now);
    // A regular squad is without orders for some seconds before he does (squad.ts `LEADERLESS_SECONDS`).
    f.run(9, f.w.now);
    expect(f.heard.some(l => l.kind === 'takingCommand')).toBe(true);
  });

  it('a man killed while the opener is still waiting its squad\'s turn was not "just talking"', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.05);
    const f = yard();
    // A "Heard something" holds Alpha's turn (a critical reaction would cut it); the chat opens behind it.
    hold(f, f.alpha, f.men[2]!, f.w.now + 30, true);
    const quiet = f.comms.talk.quiet as unknown as { start(q: OutpostSquad, now: number): boolean };
    expect(quiet.start(f.alpha, f.w.now)).toBe(true);
    const c = running(f, 'smallTalk')!;
    expect(c.said).toBe(0);
    const b = c.b!;
    f.w.now += 0.5;
    b.e.alive = false;
    b.e.health = 0;
    f.events.emit('enemy:killed', { enemy: b.e, damage: { source: 'smg' } } as never);
    expect(f.comms.talk.quiet.cutShort(b)).toBe(false);
    expect(f.heard.some(l => l.kind === 'smallTalkCut')).toBe(false);
  });
});

describe('4. a guest cuts the line of a man it killed itself', () => {
  it('the host\'s cut reaches the kept body when the guest\'s own predicted kill took him off the drawn ones', () => {
    const makeGuest = () => {
      const world = makeWorld();
      const handlers: Record<string, (v: unknown) => void> = {};
      const body = { uid: 77, center: new THREE.Vector3() };
      const replicas = { enemy: () => undefined, body: (uid: number) => (uid === 77 ? body : undefined) };
      const ctx = world.w.ctx;
      new Chatter({ hosting: false, ctx, router: { guest: (t: string, run: (v: unknown) => void) => (handlers[t] = run) }, listen: () => {}, send: () => {} } as never, replicas as never);
      const cuts: { enemy: unknown; at: number }[] = [];
      ctx.events.on('comms:cut', c => cuts.push(c));
      return { handlers, body, cuts };
    };
    const g = makeGuest();
    g.handlers.chatcut!({ t: 'chatcut', uid: 77, at: 6 });
    expect(g.cuts).toEqual([{ enemy: g.body, at: 6, radio: false }]);
    // A uid nobody has: nothing.
    g.handlers.chatcut!({ t: 'chatcut', uid: 78, at: 6 });
    expect(g.cuts).toHaveLength(1);
  });
});

describe('5. small talk stops mid-word for a shot, a guest\'s loud shot too', () => {
  it('an unsuppressed shot cuts the line in the air, not only the lines to come', () => {
    const f = chatting();
    const speaker = f.men.find(m => m.e === f.heard.filter(l => l.kind.startsWith('smallTalk')).slice(-1)[0]!.enemy)!;
    const cuts: { enemy: unknown }[] = [];
    f.events.on('comms:cut', c => cuts.push(c));
    f.w.now += 0.3;
    f.events.emit('weapon:fired', { weapon: 'smg', origin: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, 1), suppressed: false } as never);
    expect(cuts.map(c => c.enemy)).toContain(speaker.e);
    expect(running(f, 'smallTalk')).toBeUndefined();
  });

  it('a suppressed shot does neither', () => {
    const f = chatting();
    const cuts: unknown[] = [];
    f.events.on('comms:cut', c => cuts.push(c));
    f.w.now += 0.3;
    f.events.emit('weapon:fired', { weapon: 'smg', origin: new THREE.Vector3(), dir: new THREE.Vector3(0, 0, 1), suppressed: true } as never);
    expect(cuts).toEqual([]);
    expect(running(f, 'smallTalk')).toBeTruthy();
  });

  it('a guest\'s loud shots told to the host end it there too; all suppressed, they do not', () => {
    const told = (left: number) => {
      const f = chatting();
      const host = { noise: () => {}, comms: f.comms, commanderDisabled: true };
      const cuts: unknown[] = [];
      f.events.on('comms:cut', c => cuts.push(c));
      f.w.now += 0.3;
      Outpost.prototype.told.call(host as never, { player: {} } as never, { kind: 'shots', n: 4, what: 'smg', at: new THREE.Vector3(2, 0, 3), left });
      return { live: !!running(f, 'smallTalk'), cuts: cuts.length };
    };
    expect(told(1)).toEqual({ live: false, cuts: 1 });
    expect(told(0.25).live).toBe(false);
    expect(told(0)).toEqual({ live: true, cuts: 0 });
  });
});

describe('6. the briefing\'s facts are the last wave\'s own', () => {
  it('a gunship called in the break between waves is not "overhead last wave"', () => {
    const f = wire();
    f.wave(1);
    f.arrive('Alpha');
    f.run(12);
    f.clear(1);
    f.events.emit('callin:used', { id: 'ac130', position: new THREE.Vector3() } as never);
    f.squads.length = 0;
    f.wave(2);
    f.arrive('Bravo');
    f.run(20, f.w.now);
    expect(f.comms.talk.arrivals.last.callins.has('ac130')).toBe(false);
    expect(f.briefing().some(l => rowOf(l).criteria.ac130)).toBe(false);
    // Called during a wave, it is.
    f.events.emit('callin:used', { id: 'ac130', position: new THREE.Vector3() } as never);
    f.clear(2);
    f.wave(3);
    expect(f.comms.talk.arrivals.last.callins.has('ac130')).toBe(true);
  });

  it('the gear named is the gear that killed last wave, not a sword put away waves ago', () => {
    const f = wire();
    const notice = f.comms.talk.notice;
    f.wave(1);
    notice.known.add('sword');
    notice.kills.set('sword', 5);
    f.clear(1);
    f.wave(2);
    expect(f.comms.talk.arrivals.moreFact(f.o)).toBe('sword');
    // Waves 2 and 3 with no sword kills.
    f.clear(2);
    f.wave(3);
    f.clear(3);
    f.wave(4);
    expect(f.comms.talk.arrivals.moreFact(f.o)).not.toBe('sword');
    // A shovel did the killing in wave 4.
    notice.known.add('shovel');
    notice.kills.set('shovel', 3);
    f.clear(4);
    f.wave(5);
    expect(f.comms.talk.arrivals.moreFact(f.o)).toBe('shovel');
  });

  it('"Nobody from last wave answers" only when nobody did: twelve dead with survivors is a count', () => {
    const run = (survivors: number) => {
      const f = wire();
      f.wave(1);
      const { men } = f.arrive('Alpha', 12 + survivors);
      f.run(12);
      for (const m of men.slice(0, 12)) f.kill(m);
      f.clear(1);
      f.squads.length = 0;
      const from = f.briefing().length;
      f.wave(2);
      f.arrive('Bravo');
      f.run(20, f.w.now);
      return { f, first: rowOf(f.briefing()[from]!) };
    };
    const kept = run(2);
    expect(kept.f.comms.talk.arrivals.last.wiped).toBe(false);
    expect(kept.first.criteria.lostMany).toBeUndefined();
    expect(kept.first.criteria.lostFew).toBe(true);
    const wiped = run(0);
    expect(wiped.f.comms.talk.arrivals.last.wiped).toBe(true);
    expect(wiped.first.criteria.lostMany).toBe(true);
  });
});

describe('7, 10, 11. a row is heard where it is presented', () => {
  it('Comms no longer spends a row on its way out: only the screen that shows or plays it does', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.99);
    const f = yard();
    const box = new Box();
    const heard = new HeardRows(box);
    (f.comms as unknown as { memory: ChatterMemory }).memory = new ChatterMemory(heard);
    expect(f.comms.say('contact', f.men[0]!)).toBeGreaterThan(0);
    expect(heard.size).toBe(0);
    // The HUD presents it: then it is heard.
    presented(f.heard[0]!.row, heard);
    expect(heard.size).toBe(1);
  });

  it('a once-ever gag this profile has heard is not presented again (a co-op guest whose host never heard it); other rows are', () => {
    const box = new Box();
    const heard = new HeardRows(box);
    const ever = RULES.findIndex(r => r.once === 'ever');
    const plain = RULES.findIndex(r => r.once === undefined);
    expect(presentable(ever, heard)).toBe(true);
    presented(ever, heard);
    presented(plain, heard);
    expect(presentable(ever, heard)).toBe(false);
    expect(presentable(plain, heard)).toBe(true);
    expect(presentable(-1, heard)).toBe(true);
    // Without storage, everything is presented.
    expect(presentable(ever, null)).toBe(true);
  });

  it('a row heard inside the write window is written once it passes, and on the page going away; a failed write stays pending', () => {
    const box = new Box();
    const h = new HeardRows(box);
    h.hear(3);
    h.update(0.1);
    expect(box.writes).toBe(1);
    h.hear(4);
    h.update(1);
    expect(box.writes).toBe(1);
    h.update(5);
    expect(box.writes).toBe(2);
    expect(box.data.get('op2.chatter.heard.v1')!.split('\n')).toHaveLength(2);

    // The page goes away inside the window: written there and then.
    const listeners = new Map<string, () => void>();
    const page = { addEventListener: (t: string, run: () => void) => listeners.set(t, run) };
    const doc = { visibilityState: 'visible' };
    const p = new HeardRows(box);
    p.watchPage(page, doc);
    p.hear(5);
    p.update(0.1);
    p.hear(6);
    const before = box.writes;
    listeners.get('pagehide')!();
    expect(box.writes).toBe(before + 1);
    p.hear(7);
    doc.visibilityState = 'hidden';
    listeners.get('visibilitychange')!();
    expect(box.writes).toBe(before + 2);

    // Storage full: still pending, written on the next try.
    const flaky = new Box();
    const q = new HeardRows(flaky);
    flaky.fail = true;
    q.hear(8);
    q.flush(0, true);
    expect(q.pending).toBe(true);
    flaky.fail = false;
    q.update(6);
    expect(q.pending).toBe(false);
    expect(flaky.data.get('op2.chatter.heard.v1')).toBe(RULES[8]!.id);
  });
});

describe('8. the Office names the room of the player that is seen, and spends it only once said', () => {
  function office() {
    active.map = 'office';
    const f = wire();
    const { q, men } = f.arrive('Alpha');
    for (let i = 0; i < men.length; i++) men[i]!.e.position.set(8 + i * 2, 0, 10);
    return { ...f, q, men };
  }

  it('a guard watching a guest in Records calls Records, wherever the host is', () => {
    const f = office();
    // The host in the cubicles, nobody looking at him; the guest in Records, in this man's sights.
    f.w.player.position.set(20, 0, 0);
    const guest = { position: new THREE.Vector3(-9, 0, 3) };
    f.men[0]!.sees = true;
    (f.men[0]!.e as unknown as { quarry: unknown }).quarry = guest;
    f.run(6);
    const spot = f.heard.find(l => l.kind === 'officeSpot')!;
    expect(spot).toBeTruthy();
    expect(rowOf(spot).criteria.records).toBe(true);
    expect(f.heard.some(l => rowOf(l).criteria.cubicles)).toBe(false);
  });

  it('an opener that never got out spends nothing: the room is said when it can be', () => {
    const f = office();
    f.w.player.position.set(-9, 0, 3);
    f.men[0]!.sees = true;
    hold(f, f.q, f.men[3]!, 5);
    f.run(4.5);
    expect(f.heard.some(l => l.kind === 'officeSpot')).toBe(false);
    expect(f.comms.talk.arrivals.stats.office).toBe(0);
    // Once the funny-line gap the try opened has passed, the room is said after all.
    f.run(30, f.w.now);
    const spot = f.heard.find(l => l.kind === 'officeSpot');
    expect(spot).toBeTruthy();
    expect(rowOf(spot!).criteria.records).toBe(true);
    expect(f.comms.talk.arrivals.stats.office).toBe(1);
  });

  it('he left the room before the opener could be said: it is not said', () => {
    const f = office();
    f.w.player.position.set(-9, 0, 3);
    f.men[0]!.sees = true;
    hold(f, f.q, f.men[3]!, 2);
    f.run(1);
    // Out into the corridor.
    f.w.player.position.set(0, 0, -4);
    f.run(6, f.w.now);
    expect(f.heard.some(l => l.kind === 'officeSpot' && rowOf(l).criteria.records)).toBe(false);
    expect(f.comms.talk.arrivals.stats.office).toBe(0);
  });
});

describe('9. the jokes among the stage 5 rows are for a man who is Fine', () => {
  const JOKES = [
    'ch.garrison.heardReply.vet.1', 'ch.garrison.heardReply.rook.2', 'ch.garrison.heardReply.stick.1', 'ch.garrison.allClear.stick.1',
    'ch.garrison.allClear.rook.1', 'ch.garrison.waveBriefAsk.first.stick.1', 'ch.garrison.waveBriefAnswer.lostFew.stick.1',
    'ch.garrison.waveBriefAnswer.lostMany.stick.1', 'ch.garrison.waveBriefAnswer.final.stick.1', 'ch.garrison.waveBriefMore.mountedGun.1',
    'ch.garrison.waveBriefMore.sword.1', 'ch.garrison.waveBriefMore.shovel.1', 'ch.garrison.waveBriefMore.nuke.1',
    'ch.garrison.waveBriefMore.orbital.1', 'ch.garrison.waveBriefMore.chopper.1', 'ch.garrison.waveBriefMore.frame.1',
    'ch.garrison.waveBriefMore.tiamat.1', 'ch.garrison.waveBriefMore.coop.1', 'ch.garrison.waveBriefMore.prisoners.stick.1',
    'ch.garrison.officeSpot.breakRoom.2',
  ];

  it('the rats, the logged nothing, the forms and the deadpan briefing asides are Fine only; their texts are untouched', () => {
    for (const id of JOKES) {
      const i = idOf(id);
      expect(i, id).toBeGreaterThanOrEqual(0);
      expect(RULES[i]!.joke, id).toBe(true);
      expect(ALLOW[i], id).toBe(BIT.fine);
    }
    expect(RULES[idOf('ch.garrison.heardReply.vet.1')]!.text).toBe('Rats. Place is full of rats.');
  });

  it('a wounded Veteran answers the ladder straight; a one-armed Stickler answers the briefing straight', () => {
    const facts = (concept: string, personality: ChatterFacts['personality'], cond: ChatterFacts['cond'], flags: Record<string, boolean> = {}): number[] => {
      const f: ChatterFacts = { faction: 'garrison', tier: 'high', role: 'rifle', flags, personality, personal: true, cond };
      return RULES.map((r, i) => (r.concept === concept && score(r, f) >= 0 ? i : -1)).filter(i => i >= 0);
    };
    const vet = facts('heardReply', 'veteran', 'hurt');
    expect(vet.map(i => RULES[i]!.text)).not.toContain('Rats. Place is full of rats.');
    expect(vet.length).toBeGreaterThan(0);
    const stick = facts('waveBriefAnswer', 'stickler', 'armless', { lostFew: true });
    expect(stick.map(i => RULES[i]!.text)).not.toContain('{count}. Command wants that in writing.');
    expect(stick.some(i => RULES[i]!.criteria.lostFew)).toBe(true);
    // A Fine Stickler still has his joke.
    expect(facts('waveBriefAnswer', 'stickler', 'fine', { lostFew: true }).map(i => RULES[i]!.text)).toContain('{count}. Command wants that in writing.');
  });
});

describe('12. a cornered man\'s bravado taunts are his', () => {
  it('a cornered (broken) Veteran in a stand-off says his own bravado taunt; his ordinary taunts stay shut', () => {
    for (const r of RULES) {
      const i = RULES.indexOf(r);
      if (r.concept === 'taunt' && r.criteria.bravado) expect(ALLOW[i]! & BIT.broken, r.id).not.toBe(0);
      else if (r.concept === 'taunt') expect(ALLOW[i]! & BIT.broken, r.id).toBe(0);
    }
    const f = yard();
    const s = f.men[0]!;
    // The Veteran's voice.
    s.voice = VOICES.indexOf('t2');
    s.state = 'broken';
    s.corner = 'taunt';
    s.watchedAt = 0;
    Object.assign(s.e, { hasLos: true, dist: 10 });
    Object.assign(f.o, { comms: f.comms });
    expect(standOff(f.o, s, 0)).toBe(true);
    const taunt = f.heard.find(l => l.kind === 'taunt');
    expect(taunt).toBeTruthy();
    expect(rowOf(taunt!).criteria.bravado).toBe(true);
    expect(rowOf(taunt!).personality).toBe('veteran');
    // No bravado asked for: a broken man taunts nothing.
    f.w.now = 30;
    expect(f.comms.say('taunt', s)).toBe(-1);
  });
});
