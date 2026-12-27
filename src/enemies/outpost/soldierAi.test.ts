/** Soldier AI 2 (docs/notes/soldier-ai.md): the owner's rules of 2026-12-27, each held to by a test. */
import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CLIP_HIT, clipSeconds, postureShape, POSTURE_KEYS, type PostureName } from '../../characters/animation/postures';
import { livelySquads } from '../../core/coop';
import { DevFlags } from '../../core/devflags';
import { mulberry32 } from '../../core/math';
import { POSTURES } from '../../net/world/snapshot';
import { RULES } from './chatter/lines';
import { makeWorld, man } from './chatter/testKit';
import { CoverMap, type CoverSpot } from './cover';
import { FRAG, GrenadeResponse } from './danger';
import type { Outpost } from './index';
import { GROUP_ODDS, LastMen, LONE_AFTER_STAND, LONE_ODDS, roll, type GroupEnd, type LoneEnd } from './lastMen';
import { Moments, MOMENTS } from './moments';
import { Dread, FEAR, throughNumb } from './morale';
import { grit, Nerve, NERVE } from './nerve';
import { BadGround, PlayBook } from './plays';
import { Prisoners } from './prisoners';
import { Snags } from './routes';
import { overHim, SCENES, Scenes } from './scenes';
import { OutpostSquad } from './squad';
import type { Soldier } from './soldier';
import { newVault } from './elite/adv/path';
import { Vaults } from './vault';
import { knows, WITS, type Wit } from './wits';

const active = vi.hoisted(() => ({ def: { id: 'outpost', ai: 'outpost' } as { id: string; ai: string }, map: 'killhouse', ranked: true }));
vi.mock('../../contracts/select', async original => ({ ...(await original<object>()), ACTIVE: active }));
vi.mock('../attacks', async original => ({ ...(await original<object>()), say: vi.fn(), shout: vi.fn() }));
afterEach(() => vi.restoreAllMocks());

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/** A squad of `n` men 2 m apart on a flat, empty floor, and an Outpost that has what the small systems ask of it. */
function field(n = 4) {
  const t = makeWorld();
  const { w, o, soldiers, squads, comms } = t;
  const q = new OutpostSquad(1, 'Alpha', o);
  squads.push(q);
  const men = Array.from({ length: n }, (_, i) => man(q, soldiers, i, i * 2));
  const orders: { s: Soldier; to: THREE.Vector3 }[] = [];
  Object.assign(o, {
    w, comms, track: { velocity: V() }, radio: vi.fn(), dread: new Dread(), waves: { wave: 8, phase: 'clearing' }, stealthMode: false, isStealthMode: false, prisoners: 0, hostile: n, crowd: null,
    intel: { at: 0, position: V(), exposed: () => false }, cover: { protectedFrom: () => true, tallFrom: () => true, corner: () => true, pick: () => null, add: vi.fn(), drop: vi.fn() },
    dreadOn: () => 0, rejoin: vi.fn(), reclaimWeapon: vi.fn(), routeTo: () => true, routeToShelter: () => false, hide: vi.fn(), standGround: (_q: unknown, _f: unknown, out: THREE.Vector3) => out.set(0, 0, 0),
    order: vi.fn((s: Soldier, to: THREE.Vector3, spot: CoverSpot | null) => { s.hasOrder = true; s.dest.copy(to); s.spot = spot; orders.push({ s, to: to.clone() }); }),
    collapse: vi.fn((s: Soldier, how: 'flee' | 'surrender') => { s.fate = how; s.surrendered = how === 'surrender'; }), giveUpTogether: vi.fn(), badGround: new BadGround(), selves: 0,
  });
  Object.assign(o, { nerve: new Nerve(o), moments: new Moments(o), scenes: new Scenes(o), lastMen: new LastMen(o) });
  Object.assign(w, { now: 100, director: { clearLine: () => true, spendRay: () => true }, enemies: { outpost: o, knockdown: vi.fn(() => true) } });
  Object.assign(w.ctx, { audio: { play: vi.fn() }, world: { nav: { nearest: (p: THREE.Vector3, _r: number, out: THREE.Vector3) => { out.copy(p); return true; } }, objects: {} } });
  Object.assign(w.ctx.player, { alive: true, position: V(0, 0, -20), eye: V(0, 1.6, -20), forward: V(0, 0, 1) });
  for (const s of men) {
    s.rank = 'regular';
    s.arrivedAt = 0;
    Object.assign(s.e, { hasLos: true, pressure: 0, dist: 20, attacks: [], moveTarget: V(), velocity: V(), burning: 0, burnSurvivor: false, entrance: 'none', behaviourUntil: 0, thinkAt: 0, damageMul: 1,
      char: { anim: { setPosture: vi.fn(), play: vi.fn(), flinch: vi.fn(), reload: vi.fn(), setCarry: vi.fn(), throwArm: vi.fn() } } });
    Object.assign(s.e.def, { speed: 3, turn: 10 });
  }
  vi.spyOn(q, 'grade', 'get').mockReturnValue('regular');
  return { ...t, q, men, orders, o: o as Outpost };
}

describe('smarter from round 3 on, never tougher', () => {
  const at = (wave: number, grade: 'conscript' | 'regular' | 'veteran') => {
    const f = field();
    f.o.waves.wave = wave;
    vi.spyOn(f.q, 'grade', 'get').mockReturnValue(grade);
    return (Object.keys(WITS) as Wit[]).filter(k => knows(f.q, k));
  };

  it('knows nothing special in the first two rounds, a little more each round after, and never less', () => {
    expect(at(1, 'veteran')).toEqual([]);
    expect(at(2, 'veteran')).toEqual([]);
    let last = 0;
    for (let r = 3; r <= 10; r++) {
      const n = at(r, 'veteran').length;
      expect(n, `round ${r}`).toBeGreaterThanOrEqual(last);
      last = n;
    }
    expect(at(3, 'veteran').length).toBeGreaterThan(0);
    expect(last).toBe(Object.keys(WITS).length);
  });

  it('leaves conscripts conscripts, whatever the round', () => {
    expect(at(10, 'conscript').length).toBeLessThan(at(10, 'regular').length + 1);
    expect(at(10, 'conscript')).not.toContain('siege');
    expect(at(10, 'conscript')).not.toContain('pincer');
  });
});

describe('what cost them a man is not tried again', () => {
  it('crosses it off on that ground, for that fight, and passes it on', () => {
    const b = new PlayBook();
    b.begin('breach', 0, 0);
    b.loss();
    expect(b.end(true, 10)).toBe('cost');
    expect(b.crossedOff('breach', 3, 3, 30)).toBe(true);
    expect(b.crossedOff('flank', 3, 3, 30)).toBe(false);
    expect(b.crossedOff('breach', 40, 0, 30)).toBe(false);
    expect(b.crossedOff('breach', 3, 3, 10 + 76)).toBe(false);
    const next = new PlayBook();
    next.learnFrom(b);
    expect(next.crossedOff('breach', 3, 3, 30)).toBe(true);
  });

  it('never crosses off holding, searching or pulling back', () => {
    const b = new PlayBook();
    b.begin('firefight', 0, 0);
    b.loss();
    expect(b.end(false, 5)).toBe('stalled');
    expect(b.price('firefight', 0, 0, 6)).toBe(1);
  });

  it('keeps everybody off a spot two men have died on, for a while', () => {
    const g = new BadGround();
    expect(g.note(5, 0, 5, 1)).toBe(false);
    expect(g.at(5, 5, 2)).toBe(false);
    expect(g.note(6, 0, 5, 3)).toBe(true);
    expect(g.at(5.5, 5, 4)).toBe(true);
    expect(g.at(12, 5, 4)).toBe(false);
    expect(g.at(5.5, 5, 50)).toBe(false);
  });
});

describe('fear', () => {
  it('hits a man who has just seen three die less than the first did', () => {
    expect(throughNumb(0)).toBe(1);
    expect(throughNumb(FEAR.allyDown * 3)).toBeLessThan(0.8);
    expect(throughNumb(1000)).toBeGreaterThan(0);
  });

  it('weighs least on men who have only just arrived, and less on men with friends and a leader by them', () => {
    const fresh = grit({ here: 3, leaderNear: true, company: 3, steadied: false });
    const alone = grit({ here: 90, leaderNear: false, company: 0, steadied: false });
    expect(fresh).toBeGreaterThan(0.6);
    expect(alone).toBe(0);
    expect(grit({ here: 90, leaderNear: true, company: 2, steadied: false })).toBeGreaterThan(alone);
    expect(grit({ here: 90, leaderNear: false, company: 0, steadied: true })).toBeGreaterThan(0.3);
    expect(grit({ here: 0, leaderNear: true, company: 9, steadied: true })).toBeLessThanOrEqual(0.75);
  });
});

describe('looking after each other', () => {
  const panicked = (s: Soldier) => { s.state = 'panicked'; s.panickedAt = 0; s.morale = 5; s.baseMorale = 80; };
  const run = (f: ReturnType<typeof field>, seconds: number) => {
    for (let t = 0; t < seconds; t += 0.1) {
      f.w.now += 0.1;
      f.o.nerve.update(f.w.now);
      for (const s of f.men) f.o.nerve.tend(s.e, s, 0.1, () => true);
      f.comms.update();
    }
  };

  it('sends a steady friend to a man who has curled up, and he comes round', () => {
    const f = field();
    const n = f.o.nerve;
    n.random = () => 0;
    panicked(f.men[1]!);
    f.men[1]!.e.position.set(0.8, 0, 0);
    run(f, 0.5);
    expect(n.stats.hands).toBe(1);
    expect(n.active[0]!.to).toBe(f.men[1]);
    run(f, 6);
    expect(n.stats.cameRound).toBe(1);
    expect(f.men[1]!.state).not.toBe('panicked');
    expect(f.men[1]!.steadiedUntil).toBeGreaterThan(f.w.now);
  });

  it('gives up on him after a few tries, and never with the player on top of them', () => {
    const f = field();
    const s = f.men[1]!;
    panicked(s);
    s.steadyTries = NERVE.tries;
    run(f, 1);
    expect(f.o.nerve.stats.hands).toBe(0);
    s.steadyTries = 0;
    for (const m of f.men) m.e.dist = NERVE.danger - 1;
    run(f, 1);
    expect(f.o.nerve.stats.hands).toBe(0);
  });

  it('shouts at a man on his knees in the open, and he may get up', () => {
    const f = field();
    const s = f.men[1]!;
    Object.assign(s, { fate: 'surrender', surrendered: true, surrenderedAt: 0, state: 'broken' });
    f.o.prisoners = 1;
    f.o.nerve.random = () => 0;
    run(f, 0.5);
    expect(f.o.nerve.stats.shouts).toBe(1);
    expect(f.heard.some(l => l.kind === 'giveUpStop')).toBe(true);
    run(f, 2.5);
    expect(f.o.nerve.stats.turned).toBe(1);
    expect(s.surrendered).toBe(false);
    expect(f.o.prisoners).toBe(0);
  });

  it('pulls him out of sight before the talking-to, if he is standing where the player sees him', () => {
    const f = field();
    const n = f.o.nerve;
    let shelters = 0;
    Object.assign(f.o, { routeToShelter: () => { shelters++; return true; } });
    n.random = () => 0;
    panicked(f.men[1]!);
    f.men[1]!.e.position.set(0.8, 0, 0);
    run(f, 0.6);
    expect(shelters).toBe(1);
    expect(n.stats.hauled).toBe(1);
    run(f, 6);
    expect(n.stats.cameRound).toBe(1);
  });

  it('shouts at a man on his knees even with the player beside him, but nobody walks up', () => {
    const f = field();
    const s = f.men[1]!;
    Object.assign(s, { fate: 'surrender', surrendered: true, surrenderedAt: 0, state: 'broken' });
    s.e.dist = 2;
    f.o.nerve.random = () => 0.99;
    run(f, 3);
    expect(f.o.nerve.stats.shouts).toBe(1);
    expect(f.o.nerve.stats.turned).toBe(0);
    expect(f.o.nerve.stats.hands).toBe(0);
  });

  it('leaves the shouting at a squad that gave up together to another squad', () => {
    const f = field();
    const s = f.men[1]!;
    Object.assign(s, { fate: 'surrender', surrendered: true, surrenderedAt: 0, state: 'broken', together: true });
    run(f, 1);
    expect(f.o.nerve.stats.shouts).toBe(0);
    s.squad = Object.assign(Object.create(Object.getPrototypeOf(s.squad)), s.squad);
    run(f, 1);
    expect(f.o.nerve.stats.shouts).toBe(1);
  });

  it('never touches a man you have by the collar, or one an Elite is dealing with', () => {
    const f = field();
    const s = f.men[1]!;
    panicked(s);
    s.collared = true;
    run(f, 1);
    expect(f.o.nerve.stats.hands).toBe(0);
    s.collared = false;
    Object.assign(f.o, { elite: { holdsToAccount: () => true } });
    run(f, 1);
    expect(f.o.nerve.stats.hands).toBe(0);
  });

  it('lifts everybody near when a man is brought back', () => {
    const f = field();
    for (const s of f.men) { s.morale = 30; s.baseMorale = 80; }
    f.o.nerve.healed(f.men[1]!, f.men[2]!);
    for (const s of f.men) expect(s.morale).toBeGreaterThanOrEqual(30 + NERVE.healed.own);
  });
});

describe('the end of a wave', () => {
  const share = <T extends string>(odds: Record<T, number>, k: T) => odds[k] / (Object.values(odds) as number[]).reduce((a, b) => a + b, 0);

  it('is a stand or a charge more than half the time, and a hunt about one time in five', () => {
    const r = mulberry32(5);
    const seen: Record<string, number> = {};
    const N = 20000;
    for (let i = 0; i < N; i++) {
      const group: GroupEnd = roll(GROUP_ODDS, r());
      let end: string = group;
      if (group !== 'giveUp') {
        const lone: LoneEnd = roll(group === 'stand' ? LONE_AFTER_STAND : LONE_ODDS, r());
        end = group === 'stand' ? 'fought' : lone;
      }
      seen[end] = (seen[end] ?? 0) + 1 / N;
    }
    const fought = (seen.fought ?? 0) + (seen.charge ?? 0);
    expect(fought).toBeGreaterThan(0.5);
    expect(seen.run ?? 0).toBeLessThan(0.1);
    // Alone from the start: a charge first, then his last words, then a runaway about one time in five.
    expect(share(LONE_ODDS, 'charge')).toBeGreaterThanOrEqual(share(LONE_ODDS, 'radio'));
    expect(share(LONE_ODDS, 'run')).toBeLessThanOrEqual(0.25);
    expect(share(LONE_AFTER_STAND, 'run')).toBe(0);
  });

  it('pulls the last three together, and none of them breaks again', () => {
    const f = field(3);
    const bravo = new OutpostSquad(2, 'Bravo', f.o);
    f.squads.push(bravo);
    f.q.leave(f.men[2]!);
    bravo.join(f.men[2]!);
    f.o.lastMen.make('stand', f.men);
    for (const s of f.men) {
      expect(s.lastMan && s.holdout).toBe(true);
      expect(s.squad).toBe(f.men[0]!.squad);
      expect(s.state).toBe('steady');
    }
    expect(f.men[0]!.squad.standing).toBe(true);
    expect(f.heard.some(l => l.kind === 'lastGroup')).toBe(true);
  });

  it('has the last one charge, or call in and end it, on the roll', () => {
    const a = field(1);
    a.o.lastMen.end('charge', a.men[0]!);
    expect(a.men[0]!.charging).toBe(true);
    const b = field(1);
    b.o.lastMen.end('radio', b.men[0]!);
    expect(b.men[0]!.lastWords).toBe(true);
    expect(b.men[0]!.corner).toBe('self');
    expect(b.heard.some(l => l.kind === 'lastRadio')).toBe(true);
    // He finishes what he is saying first.
    expect(b.men[0]!.cornerAt).toBeGreaterThan(b.w.now + 3);
  });

  it('is left alone while anything but whole soldiers is still out there', () => {
    const f = field(3);
    const l = f.o.lastMen;
    Object.assign(f.o, { hostile: 6 });
    l.update(f.w.now);
    Object.assign(f.o, { hostile: 3 });
    f.men[0]!.elite = {} as never;
    f.w.now += 1;
    l.update(f.w.now);
    expect(l.group).toBeNull();
    f.men[0]!.elite = null as never;
    f.w.now += 1;
    l.update(f.w.now);
    expect(l.group).not.toBeNull();
  });
});

describe('nobody sits out the end of a wave', () => {
  it('lets a man the Commander posted off his post when he is one of the last', () => {
    const f = field(2);
    const drop = vi.fn();
    Object.assign(f.o, { hostile: 6, commander: { units: { drop } } });
    f.q.directed = true;
    const tick = (seconds: number) => { for (let t = 0; t < seconds; t += 0.4) f.o.lastMen.update(f.w.now += 0.4); };
    tick(1);
    Object.assign(f.o, { hostile: 2 });
    tick(6);
    expect(f.q.directed).toBe(true);
    expect(f.o.lastMen.group).toBeNull();
    tick(10);
    expect(drop).toHaveBeenCalledTimes(2);
    expect(f.q.directed).toBe(false);
    expect(f.o.lastMen.group).not.toBeNull();
  });

  it('turns a stand nobody comes to into one rush, all of them at once', () => {
    const f = field(3);
    f.o.lastMen.random = () => 0;
    const tick = (seconds: number) => { for (let t = 0; t < seconds; t += 0.4) f.o.lastMen.update(f.w.now += 0.4); };
    Object.assign(f.o, { hostile: 6 });
    tick(1);
    Object.assign(f.o, { hostile: 3 });
    tick(2);
    expect(f.o.lastMen.group).toBe('stand');
    for (const s of f.men) s.e.hasLos = false;
    tick(20);
    expect(f.men.some(s => s.charging)).toBe(false);
    tick(25);
    expect(f.men.every(s => s.charging)).toBe(true);
  });

  it('goes round a place somebody has walked against twice, for a while', () => {
    const g = new Snags();
    expect(g.current(1)).toBeNull();
    g.note(5, 5, 1);
    expect(g.current(2)!.exposed(5.4, 5)).toBe(true);
    expect(g.current(2)!.exposed(7, 5)).toBe(false);
    expect(g.current(200)).toBeNull();
  });
});

describe('getting about', () => {
  it('goes over a desk and comes down on the far side on his feet, with the rest of his way to go', () => {
    const f = field(1);
    const s = f.men[0]!, e = s.e;
    const vaults = new Vaults(f.o);
    Object.assign(f.o, { vaults, routeTo: vi.fn(() => true) });
    Object.assign(f.w.ctx, { fx: { dust: vi.fn() } });
    Object.assign(e, { groundSampleAt: new THREE.Vector2(), lastProgress: V(), push: V(), physical: false, airborne: false });
    s.task = 'move';
    s.dest.set(0, 0, 9);
    const v = newVault();
    v.hand.set(0, 0.9, 0.6);
    v.land.set(0, 0, 1.9);
    v.height = 0.9;
    vaults.start(s, f.w.now, v);
    expect(e.pinned).toBe(true);
    let highest = false;
    for (let t = 0; t < 1 && s.vaulting; t += 1 / 60) { vaults.step(e, s, 1 / 60); highest ||= e.airborne; }
    expect(highest).toBe(true);
    expect(s.vaulting).toBeNull();
    expect(e.position.distanceTo(v.land)).toBeLessThan(0.01);
    expect(e.pinned || e.airborne).toBe(false);
    expect(f.o.routeTo).toHaveBeenCalled();
  });

  it('comes down where he is if he is shot off it', () => {
    const f = field(1);
    const s = f.men[0]!;
    const vaults = new Vaults(f.o);
    Object.assign(s.e, { groundSampleAt: new THREE.Vector2(), lastProgress: V(), push: V() });
    const v = newVault();
    v.land.set(0, 0, 1.9);
    vaults.start(s, f.w.now, v);
    vaults.step(s.e, s, 0.3);
    s.e.stagger = 1;
    vaults.update(f.w.now);
    expect(s.vaulting).toBeNull();
    expect(s.e.pinned).toBe(false);
    expect(vaults.stats.cutShort).toBe(1);
  });
});

describe('what they leave and what they fetch', () => {
  it('sends the nearest free man for a dead man\'s radio, and he has it once he is there', () => {
    const f = field(3);
    const got = vi.fn();
    for (const s of f.men) Object.assign(s, { weapon: 'primary', reloadUntil: 0 });
    expect(f.o.moments.fetchRadio(f.q, V(5, 0, 1), got)).toBe(true);
    const s = f.men.find(m => m.errand)!;
    expect(s).toBe(f.men[2]);
    expect(got).not.toHaveBeenCalled();
    s.e.position.copy(s.errand!.at);
    for (let t = 0; t < 2; t += 0.1) { f.w.now += 0.1; f.o.moments.run(s.e, s, 0.1, () => true); }
    expect(got).toHaveBeenCalledWith(s);
    // Nobody near enough: it stays where it is.
    expect(f.o.moments.fetchRadio(f.q, V(90, 0, 0), got)).toBe(false);
  });

  it('sends a rifleman for a fallen gunner\'s gun, and nobody for a while if he dies for it', () => {
    const f = field(4);
    const g = f.men[0]!;
    const issued: Soldier[] = [];
    const floor = V(1, 0, 1);
    for (const s of f.men) {
      Object.assign(s, { weapon: 'primary', reloadUntil: 0 });
      Object.assign(s.e, { id: 'trooper' });
    }
    f.o.moments.guns = { carries: s => s === g, letGo: () => floor, issue: s => { issued.push(s); } };
    Object.assign(f.o, { offTheFloor: vi.fn() });
    const tick = (seconds: number) => { for (let t = 0; t < seconds; t += 0.5) f.o.moments.update(f.w.now += 0.5); };
    const dies = (s: Soldier) => {
      s.e.alive = false;
      f.q.leave(s);
      f.o.moments.onDead(s, f.w.now);
      f.soldiers.splice(f.soldiers.indexOf(s), 1);
    };
    const going = () => f.soldiers.find(s => s.errand?.kind === 'gun');
    g.role = 'machinegun';
    dies(g);
    tick(3);
    const first = going()!;
    expect(first).toBeTruthy();
    // Shot on the way.
    dies(first);
    tick(6);
    expect(f.o.moments.stats.gunsLost).toBe(1);
    expect(going()).toBeUndefined();
    tick(MOMENTS.gunShun);
    const next = going()!;
    expect(next).toBeTruthy();
    next.e.position.copy(next.errand!.at);
    for (let t = 0; t < 1.5; t += 0.1) { f.w.now += 0.1; f.o.moments.run(next.e, next, 0.1, () => true); }
    expect(issued).toEqual([next]);
    expect(f.o.offTheFloor).toHaveBeenCalledWith(floor);
  });

  const door = (angle: number) => ({ center: V(0, 1.2, 4), normal: V(0, 0, 1), floor: 0, target: angle ? 1 : 0, make: 'wood', leaves: [{ count: 320, whole: true, angle }] });
  const world = (f: ReturnType<typeof field>, d: ReturnType<typeof door>) => {
    const shut = vi.fn((k: typeof d) => { k.target = 0; k.leaves[0]!.angle = 0; });
    Object.assign((f.w.ctx.world as unknown as { objects: object }).objects, { doors: { doors: [d], force: vi.fn(), shut } });
    return shut;
  };

  it('pulls a door to behind a squad on its way out, once they are all through and nobody else is', () => {
    const f = field(2);
    const d = door(1.4);
    const shut = world(f, d);
    f.q.goal = 'survive';
    f.q.threat.set(0, 1, 14);
    // Both on the far side of it from him; the last a couple of metres past.
    f.men[0]!.e.position.set(0, 0, -3);
    f.men[1]!.e.position.set(0, 0, 2);
    f.o.scenes.update(f.w.now += 0.5);
    f.o.scenes.update(f.w.now += 0.5);
    expect(shut).toHaveBeenCalledOnce();
    expect(f.o.scenes.stats.doorsShot).toBe(0);
    const g = field(2);
    const kept = world(g, door(1.4));
    g.q.goal = 'survive';
    g.q.threat.set(0, 1, 14);
    // One of them has not come through yet.
    g.men[0]!.e.position.set(0, 0, 7);
    g.men[1]!.e.position.set(0, 0, 2);
    g.o.scenes.update(g.w.now += 0.5);
    g.o.scenes.update(g.w.now += 0.5);
    expect(kept).not.toHaveBeenCalled();
  });

  it('shoots through a door you shut within their hearing', () => {
    const f = field(2);
    const d = door(1.4);
    world(f, d);
    f.men.forEach(s => s.e.position.set(0, 0, -5));
    f.w.ctx.player.position.set(0, 0, 6);
    f.o.scenes.update(f.w.now += 0.5);
    d.target = 0;
    d.leaves[0]!.angle = 0;
    f.o.scenes.update(f.w.now += 0.5);
    expect(f.o.scenes.stats.doorsShot).toBe(1);
    expect(f.q.firesBlind(f.w.now)).toBe(true);
    expect(f.q.threat.z).toBeGreaterThan(4);
    expect(f.q.firesBlind(f.w.now + SCENES.doorShot + 0.1)).toBe(false);
  });
});

describe('your aim', () => {
  const aimAt = (f: ReturnType<typeof field>, s: Soldier) => {
    const p = f.w.ctx.player as unknown as { eye: THREE.Vector3; forward: THREE.Vector3 };
    p.forward.subVectors(s.e.center, p.eye).normalize();
  };
  const out = (s: Soldier) => Object.assign(s, { task: 'hold', stage: 'peek', exposed: true, spot: {} as CoverSpot });

  it('sends him behind cover, and holding it there does not keep him there', () => {
    const f = field();
    const s = f.men[0]!;
    out(s);
    aimAt(f, s);
    for (let i = 0; i < 20 && f.o.moments.stats.ducks === 0; i++) f.o.moments.update(f.w.now += 0.1);
    expect(f.o.moments.stats.ducks).toBe(1);
    expect(f.o.hide).toHaveBeenCalledWith(s);
    // He is out again in a second and a half at most, sights or no sights, and does not fall for it again at once.
    expect(s.nextPeekAt).toBeLessThanOrEqual(f.w.now + MOMENTS.down[1]);
    out(s);
    const from = f.w.now;
    while (f.w.now < from + MOMENTS.again[0] - 0.5) f.o.moments.update(f.w.now += 0.1);
    expect(f.o.moments.stats.ducks).toBe(1);
  });

  it('brings his mate up as he goes down', () => {
    const f = field();
    const [s, m] = f.men as [Soldier, Soldier];
    out(s);
    Object.assign(m, { task: 'hold', stage: 'hide', spot: {} as CoverSpot, mag: 20, nextPeekAt: f.w.now + 60 });
    aimAt(f, s);
    for (let i = 0; i < 20 && f.o.moments.stats.ducks === 0; i++) f.o.moments.update(f.w.now += 0.1);
    expect(f.o.moments.stats.decoys).toBe(1);
    expect(m.nextPeekAt).toBeLessThan(f.w.now + 0.5);
  });

  it('means nothing to an Elite or to a man at the end of a wave', () => {
    const f = field(1);
    const s = f.men[0]!;
    out(s);
    s.lastMan = true;
    aimAt(f, s);
    for (let i = 0; i < 30; i++) f.o.moments.update(f.w.now += 0.1);
    expect(f.o.moments.stats.ducks).toBe(0);
  });
});

describe('scenes', () => {
  it('puts two men on one corner without standing them in each other', () => {
    const f = field(2);
    const [a, b] = f.men as [Soldier, Soldier];
    a.corner2 = b;
    b.corner2 = a;
    b.cornerBack = true;
    for (const s of f.men) s.aim.set(0, 1, 30);
    const wait = V(0, 0, 0), edge = V(0.5, 0, 0);
    const mine = wait.clone(), his = wait.clone();
    overHim(a, mine, edge.clone(), false);
    overHim(b, his, edge.clone(), false);
    expect(mine.distanceTo(wait)).toBe(0);
    expect(his.distanceTo(wait)).toBeCloseTo(SCENES.pairBack);
    const low = edge.clone(), high = edge.clone();
    overHim(a, wait.clone(), low, true);
    overHim(b, wait.clone(), high, true);
    expect(low.distanceTo(high)).toBeGreaterThan(0.5);
    // The one behind is further from what they are shooting at.
    expect(high.z).toBeLessThan(low.z);
  });

  it('stops anybody kneeling for a while after you shoot a man on his knees in front of his friends', () => {
    const f = field();
    const captives = new Prisoners(f.w, f.o);
    const odds = () => (captives as unknown as { willingness(s: Soldier): number }).willingness(f.men[0]!);
    const was = odds();
    f.o.scenes.onSurrenderedKilled({ ...f.men[3]!.e, center: V(6, 1, 0), position: V(6, 0, 0) } as never);
    expect(f.o.scenes.merciless).toBe(true);
    expect(odds()).toBeLessThan(was * 0.5);
    f.w.now += SCENES.noMercy + 1;
    expect(f.o.scenes.merciless).toBe(false);
  });

  it('follows the blood of a badly hurt player, a little behind him, and none once he is patched up', () => {
    const f = field();
    const p = f.w.ctx.player as unknown as { health: number; maxHealth: number; position: THREE.Vector3 };
    f.q.report(f.men[0]!, V(0, 1, -6), true);
    p.health = 20;
    const adopt = vi.spyOn(f.q, 'adopt');
    for (let i = 0; i < 40; i++) {
      p.position.set(0, 0, -6 - i * 0.6);
      f.o.scenes.update(f.w.now += 0.2);
    }
    expect(adopt).toHaveBeenCalled();
    const z = adopt.mock.calls.at(-1)![0].z;
    expect(z).toBeGreaterThan(p.position.z + 1);
    adopt.mockClear();
    p.health = 100;
    f.w.now += SCENES.bloodFor + 1;
    f.o.scenes.update(f.w.now += 0.5);
    f.o.scenes.update(f.w.now += 0.5);
    expect(adopt).not.toHaveBeenCalled();
  });
});

describe('a grenade at their feet', () => {
  function live(fuse: number, over: Partial<Soldier> = {}) {
    const f = field(4);
    const frag = { position: V(0.6, 0.1, 0), fuse, speed: 0 };
    const combat = {
      listPlayerGrenades: (out: { position: THREE.Vector3; fuse: number; speed: number }[]) => { out[0]!.position.copy(frag.position); out[0]!.fuse = frag.fuse; out[0]!.speed = 0; return 1; },
      takePlayerGrenade: vi.fn(() => frag.fuse), spawnProjectile: vi.fn(), explode: vi.fn(),
    };
    Object.assign(f.w.ctx, { combat });
    Object.assign((f.w.ctx.world as unknown as { objects: object }).objects, { hazardAt: () => false });
    const s = f.men[0]!;
    Object.assign(s, over);
    f.men.forEach((m, i) => { m.e.position.set(i * 1.2, 0, 0); m.e.center.set(i * 1.2, 1, 0); });
    return { ...f, s, combat, danger: new GrenadeResponse() };
  }

  it('goes back where it came from, from a veteran with time to spare, and never from a regular', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.4);
    const v = live(2, { rank: 'veteran' });
    v.o.w.player.position.set(0, 0, -14);
    v.danger.update(v.o);
    expect(v.danger.stats.back).toBe(1);
    expect(v.combat.spawnProjectile).toHaveBeenCalledOnce();
    const shot = v.combat.spawnProjectile.mock.calls[0]![0] as { team: string; fuse: number };
    expect(shot.team).toBe('enemy');
    // It gets there before it goes off.
    expect(shot.fuse).toBeGreaterThan(0.9);
    const r = live(2);
    r.danger.update(r.o);
    expect(r.danger.stats.back).toBe(0);
    expect(r.danger.stats.runs).toBeGreaterThan(0);
  });

  it('has them throw themselves flat when there is no time to run', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.4);
    const f = live(0.6);
    f.danger.update(f.o);
    expect(f.danger.stats.dives).toBeGreaterThan(0);
    expect(f.w.enemies.knockdown).toHaveBeenCalled();
  });

  it('once in a long while is fallen on, by somebody with friends round him, and it is still your grenade', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.05);
    const f = live(1, { rank: 'veteran' });
    f.danger.update(f.o);
    expect(f.danger.stats.bodies).toBe(1);
    f.run(3, f.w.now);
    expect(f.combat.explode).toHaveBeenCalledOnce();
    expect(f.combat.explode.mock.calls[0]![1]).toMatchObject({ team: 'player', source: 'grenade', radius: FRAG.body.radius });
    // Not twice in a row.
    f.w.now += 20;
    f.danger.update(f.o);
    expect(f.danger.stats.bodies).toBe(1);
  });
});

describe('what a man by himself says', () => {
  it('never gives orders to an empty corridor, and has words of his own', () => {
    const f = field(3);
    for (const s of f.men.slice(1)) s.e.position.set(500, 0, 0);
    // Still a squad, on the far side of the map.
    f.men[1]!.e.alive = f.men[2]!.e.alive = false;
    f.q.leave(f.men[1]!);
    f.q.leave(f.men[2]!);
    f.soldiers.length = 1;
    for (const k of ['regroup', 'flanking', 'pullBack', 'holdHere'] as const) expect(f.comms.say(k, f.men[0]!, null, { force: true }), k).toBe(-1);
    expect(RULES.some(r => r.criteria.alone === true && r.concept === 'reloading')).toBe(true);
    for (let i = 0; i < 12; i++) {
      f.w.now += 50;
      if (f.comms.say('reloading', f.men[0]!) > 0) expect(RULES[f.heard.at(-1)!.row!]!.criteria.alone).toBe(true);
    }
  });
});

describe('behind a wall', () => {
  /** One wall, 4 m wide and as high as you like, facing the threat down +z, its right hand end at x = 2. */
  const wall = { raycastInto: (from: THREE.Vector3, dir: THREE.Vector3, far: number, _g: number, hit: { distance: number; normal: THREE.Vector3 }) => {
    if (Math.abs(dir.z) < 1e-3) return false;
    const t = (1 - from.z) / dir.z;
    const x = from.x + dir.x * t;
    if (t < 0 || t > far || x < -2 || x > 2) return false;
    hit.distance = t;
    hit.normal.set(0, 0, -Math.sign(dir.z));
    return true;
  } };
  const spot = (x: number, right: boolean): CoverSpot => ({ id: 1, position: V(x, 0, 0), claimedBy: 0, low: 0xffff, tall: 0xffff, thin: 0, thick: 0xffff, leanLeft: null, leanRight: right ? V(x + 1.2, 0, 0) : null });
  const map = () => new CoverMap(wall as never);
  const threat = V(0, 1, 30);

  it('stands at its end, close in, and fires from the edge of it', () => {
    const wait = V(), edge = V();
    expect(map().corner(spot(1.5, true), threat, 1, wait, edge)).toBe(true);
    expect(edge.x).toBeGreaterThan(wait.x);
    expect(1 - wait.z).toBeLessThan(0.6);
    expect(wait.x).toBeLessThan(2);
  });

  it('stands against the middle of one with no end in reach, and does not squat at its foot', () => {
    const at = V();
    expect(map().corner(spot(-0.5, false), threat, 1, V(), V())).toBe(false);
    expect(map().against(spot(-0.5, false), threat, at)).toBe(true);
    expect(1 - at.z).toBeCloseTo(0.44, 1);
    expect(at.x).toBeCloseTo(-0.5, 1);
  });
});

describe('gestures', () => {
  const NEW: PostureName[] = ['wallLeft', 'wallRight', 'wallLeanLeft', 'wallLeanRight', 'wallLowLeft', 'wallLowRight', 'wallBlindLeft', 'wallBlindRight', 'slap', 'slapped', 'shake', 'shaken', 'haulUp', 'hauledUp', 'steadyHand',
    'nod', 'beckon', 'haul', 'hauled', 'shove', 'shoved', 'refuse', 'handGo', 'handStop', 'radio', 'flipTable', 'pickUp', 'kneelBy', 'stackUp', 'barge', 'charge', 'propped', 'tapOut', 'capUp'];

  it('cross to a friend\'s screen by name, every one', () => {
    for (const p of NEW) expect(POSTURES, p).toContain(p);
    expect(new Set(POSTURES).size).toBe(POSTURES.length);
  });

  it('have whole numbers for every part of the body, and land their blow before they end', () => {
    for (const p of NEW) for (const k of POSTURE_KEYS) expect(Number.isFinite(postureShape(p)[k]), `${p} ${k}`).toBe(true);
    for (const k in CLIP_HIT) expect(clipSeconds(k as PostureName), k).toBeGreaterThan(CLIP_HIT[k as keyof typeof CLIP_HIT]);
    // The slap and the slapped are one moment.
    expect(Math.abs(clipSeconds('slap') - clipSeconds('slapped'))).toBeLessThan(0.6);
  });
});

describe('with other players', () => {
  it('has all of it in co-op too, unless the host asks for it to be left out', () => {
    const coop = { coop: {} } as unknown as Parameters<typeof livelySquads>[0];
    expect(livelySquads(coop)).toBe(true);
    DevFlags.squadsInCoop = false;
    try {
      expect(livelySquads(coop)).toBe(false);
      expect(livelySquads({ coop: undefined } as unknown as Parameters<typeof livelySquads>[0])).toBe(true);
    } finally {
      DevFlags.squadsInCoop = true;
    }
  });
});
