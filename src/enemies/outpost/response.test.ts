import { afterEach, describe, expect, it, vi } from 'vitest';
import * as THREE from 'three';
import { Breakables } from '../../world/breakables';
import { listenForWorldSounds } from './acoustics';
import { Outpost } from './index';
import { SOLDIER_BEHAVIOURS, coverPartner } from './behaviours';
import { hear, sense } from './perception';
import { AIRBORNE, CAMPING, HEAVY_ARMOR, RUNNING } from './planner';
import { OutpostSquad } from './squad';
import { kinds, makeWorld, man } from './chatter/testKit';
import { CoverMap, type CoverSpot, type SpotReading } from './cover';
import { GrenadeResponse } from './danger';
import { Prisoners } from './prisoners';
import { moraleState } from './morale';

vi.mock('../attacks', async original => ({ ...(await original<object>()), shout: vi.fn() }));
afterEach(() => vi.restoreAllMocks());

const hold = SOLDIER_BEHAVIOURS.find(b => b.name === 'hold')!;
const move = SOLDIER_BEHAVIOURS.find(b => b.name === 'move')!;
const point = (x: number, z: number) => new THREE.Vector3(x, 1, z);

function field() {
  const t = makeWorld();
  const { w, o, soldiers, squads, comms } = t;
  const q = new OutpostSquad(1, 'Alpha', o);
  squads.push(q);
  const a = man(q, soldiers, 0, 0), b = man(q, soldiers, 1, 2), c = man(q, soldiers, 2, 4);
  Object.assign(o, { w, comms, track: { velocity: new THREE.Vector3() }, radio: vi.fn(), scare: vi.fn() });
  Object.assign(w, { now: 10, director: { clearLine: () => true } });
  Object.assign(w.ctx, { audio: { play: vi.fn() } });
  Object.assign(w.player, { chest: point(0, 10), alive: true });
  w.player.position.set(0, 0, 10);
  for (const s of soldiers) {
    s.mag = 10;
    s.reserve = 2;
    Object.assign(s.e, { hasLos: true, pressure: 0, behaviour: hold, moveTarget: point(0, 0), entrance: 'none', attackReadyAt: 0,
      char: { anim: { setPosture: vi.fn(), reload: vi.fn(), setCarry: vi.fn() } } });
    Object.assign(s.e.def, { turn: 10, eyeHeight: 1.7, speed: 3 });
  }
  return { ...t, q, a, b, c };
}

function cover(x: number): CoverSpot {
  return { id: 1, position: new THREE.Vector3(x, 0, 0), claimedBy: 0, low: 1, tall: 1, thin: 0, thick: 1,
    leanLeft: new THREE.Vector3(x - 1, 0, 0), leanRight: new THREE.Vector3(x + 1, 0, 0) };
}

describe('squad initiative', () => {
  it('cancels stale search orders on contact without giving away sight or overriding an emergency', () => {
    const { a, b, c, o, q, w } = field();
    Object.assign(o, { squadPlanning: true, order: Outpost.prototype.order });
    q.drill = 'search';
    q.thinkAt = w.now + 1;
    const next = cover(20);
    o.order(a, point(18, 0), cover(18), 1, 0);
    o.order(b, next.position, next, 1, 0.4);
    o.order(c, point(5, 3), null, 2, 0, 2, 1.35);
    a.sees = true;
    b.nextPeekAt = w.now + 4;
    q.report(a, w.player.chest, true);
    expect(q.thinkAt).toBeLessThan(w.now + 0.2);
    expect(a.hasOrder || b.hasOrder).toBe(false);
    expect(a.spot).toBeNull();
    expect(next.claimedBy).toBe(0);
    expect(a.attention.coverUntil).toBeGreaterThan(w.now);
    expect(b.sees).toBe(false);
    expect(b.nextPeekAt).toBeLessThan(w.now + 0.5);
    expect(c.hasOrder).toBe(true);
  });

  it('aims for the first way out its men can beat him to, then abandons it on a witnessed reversal', () => {
    const { a, b, c, q, w, o } = field();
    Object.assign(o, { doors: [{ x: 20, z: 0 }, { x: 28, z: 0 }], doorTaken: () => false, squadPlanning: true,
      cover: { pick: () => null }, routes: { find: () => true }, order: Outpost.prototype.order });
    Object.assign(w.ctx, { world: { nav: { nearest: () => true } } });
    a.team = c.team = 0;
    b.team = 1;
    b.sees = true;
    o.track.velocity.x = 10;
    q.report(a, point(0, 0), true);
    const squad = q as unknown as { enter(id: string, now: number): void; stepCutOff(now: number): number };
    const opening = vi.spyOn(q, 'opening');
    squad.enter('cutOff', w.now);
    expect(b.dest.x).toBe(20);
    expect(squad.stepCutOff(w.now)).toBe(0);
    w.now += 1;
    o.track.velocity.x = -10;
    q.report(a, point(3, 0), true);
    expect(squad.stepCutOff(w.now)).toBe(2);
    expect(b.hasOrder).toBe(false);
    expect(opening).not.toHaveBeenCalled();
  });

  it.each(['cancelled', 'released', 'timed out'])('only follows a confirmed throw with a rush (%s)', outcome => {
    const { a, b, c, q, w } = field();
    a.grenades = b.grenades = 1;
    c.grenades = 0;
    a.task = 'move';
    b.e.position.z = -1;
    q.report(a, point(0, 10), true);
    const squad = q as unknown as { enter(id: string, now: number): void; stepThrow(now: number): number; leaveDrill(): void };
    const opening = vi.spyOn(q, 'opening');
    squad.enter('frag', w.now);
    expect(b.throwKind).toBe('frag');
    expect(squad.stepThrow(w.now)).toBe(0);
    if (outcome === 'released') b.grenades--;
    if (outcome !== 'timed out') b.throwKind = null;
    expect(squad.stepThrow(w.now + 3)).toBe(outcome === 'released' ? 1 : 2);
    squad.leaveDrill();
    expect(b.throwKind).toBeNull();
    expect(opening).toHaveBeenCalledTimes(outcome === 'released' ? 1 : 0);
  });

  it('tries the other edge of cover after a hit and checks that the new edge is clear', () => {
    const { a, q, o, w } = field();
    const raycastInto = vi.fn((from: THREE.Vector3) => from.x === 0);
    Object.assign(o, { cover: new CoverMap({ raycastInto } as unknown as typeof w.ctx.physics), fireFrom: Outpost.prototype.fireFrom });
    a.spot = cover(0);
    a.sees = true;
    q.seenAt = w.now;
    a.stage = 'hide';
    a.hitAt = w.now - 1;
    a.fireSide = -1;
    hold.think!(a.e, w);
    expect(a.fireSide).toBe(1);
    expect(a.e.moveTarget.x).toBe(1);
    a.stage = 'hide';
    a.fireSide = -1;
    raycastInto.mockImplementation(from => from.x >= 0);
    hold.think!(a.e, w);
    expect(a.fireSide).toBe(-1);
  });

  it('moves from exposed cover only for a reachable replacement with shelter and a shot', () => {
    const { a, q, o, w } = field();
    const old = cover(0), better = cover(5);
    a.spot = old;
    old.claimedBy = a.e.uid;
    q.seenAt = w.now;
    const pick = vi.fn((_query: unknown, reading: SpotReading) => {
      Object.assign(reading, { hidden: true, canShoot: true, side: 1 });
      return better;
    });
    const find = vi.fn(() => false);
    Object.assign(o, { order: Outpost.prototype.order, fireFrom: Outpost.prototype.fireFrom,
      routes: { find }, cover: { protectedFrom: () => false, pick } });
    const squad = q as unknown as { fixFiringLines(now: number): void };
    squad.fixFiringLines(w.now);
    expect(pick.mock.calls[0]![0]).toMatchObject({ exclude: old, needShot: true, needShelter: true });
    expect(a.spot).toBe(old);
    find.mockReturnValue(true);
    w.now += 1.5;
    q.seenAt = w.now;
    squad.fixFiringLines(w.now);
    expect(a.spot).toBe(better);
    expect(old.claimedBy).toBe(0);
    expect(a.fireSide).toBe(1);
  });

  it('leaves cover that has just been shot to pieces at once, in Overtime too, and stays if some of it still stands', () => {
    const { a, q, o, w } = field();
    const old = cover(0), better = cover(5);
    a.spot = old;
    old.claimedBy = a.e.uid;
    q.seenAt = w.now;
    a.checkCoverAt = w.now + 9;
    const pick = vi.fn((_query: unknown, reading: SpotReading) => { Object.assign(reading, { hidden: true, canShoot: true, side: 1 }); return better; });
    let stands = true;
    Object.assign(o, { order: Outpost.prototype.order, fireFrom: Outpost.prototype.fireFrom, routes: { find: () => true }, cover: { protectedFrom: () => stands, pick } });
    const squad = q as unknown as { fixFiringLines(now: number): void };
    q.coverBroke(new THREE.Vector3(30, 0, 0));
    squad.fixFiringLines(w.now);
    expect(pick).not.toHaveBeenCalled();
    q.coverBroke(new THREE.Vector3(0.8, 0.7, 0.8));
    squad.fixFiringLines(w.now);
    expect(a.spot).toBe(old);
    stands = false;
    q.coverBroke(new THREE.Vector3(0.8, 0.7, 0.8));
    squad.fixFiringLines(w.now);
    expect(pick.mock.calls[0]![0]).toMatchObject({ exclude: old, needShelter: true });
    expect(a.spot).toBe(better);
  });

  it('uses a protected lull to reload a nearly empty magazine while a partner covers', () => {
    const { a, b, q, o, w } = field();
    Object.assign(o, { cover: { protectedFrom: () => true, tallFrom: () => 0, corner: () => null } });
    a.spot = cover(0);
    a.buddy = b;
    a.stage = 'hide';
    a.nextPeekAt = w.now + 5;
    a.mag = 2;
    a.reserve = 1;
    q.seenAt = w.now;
    hold.think!(a.e, w);
    expect(a.reloadUntil).toBe(0);
    a.reserve = 2;
    hold.think!(a.e, w);
    expect(a.reloadUntil).toBeGreaterThan(w.now);
    expect(b.attention.coverUntil).toBe(a.reloadUntil);
  });

  it('notices a frag, avoids hazards and keeps the escape order when the squad replans', () => {
    const { a, b, c, w, o } = field();
    const danger = new GrenadeResponse();
    const frag = new THREE.Vector3(0, 0.1, -5);
    const clearLine = vi.fn(() => true);
    Object.assign(w.director, { spendRay: () => true, clearLine });
    const hazardAt = vi.fn(() => false);
    Object.assign(w.ctx, { world: { nav: { nearest: () => true }, objects: { hazardAt } },
      combat: { listPlayerGrenades: (out: object[]) => {
        Object.assign(out[0]!, { position: frag, speed: 1, fuse: 2 });
        return 1;
      } } });
    Object.assign(o, { order: Outpost.prototype.order });
    b.silent = true;
    c.fate = 'surrender';
    danger.update(o);
    expect(a.hasOrder).toBe(false);
    w.now += 0.2;
    frag.z = 3.5;
    clearLine.mockReturnValueOnce(false);
    danger.update(o);
    expect(a.hasOrder).toBe(false);
    expect(a.e.attackReadyAt).toBe(0);
    w.now += 0.2;
    hazardAt.mockReturnValueOnce(true);
    danger.update(o);
    expect(a.dest.z).toBeLessThan(0);
    expect(a.e.attackReadyAt).toBeGreaterThan(w.now);
    expect(hazardAt).toHaveBeenCalledTimes(2);
    expect(b.hasOrder || c.hasOrder).toBe(false);
    o.order(a, point(0, 3), null, 1, 0);
    expect(a.dest.z).toBeLessThan(0);
  });
});

describe('resolve', () => {
  it('keeps the margin between being shaken, panicking and breaking as dread rises', () => {
    for (const dread of [0, 50, 100]) {
      const lift = 0.3 * dread;
      expect(moraleState(33 + lift, dread)).toBe('shaken');
      expect(moraleState(11 + lift, dread)).toBe('panicked');
      expect(moraleState(10 + lift, dread)).toBe('broken');
    }
  });

  it('postpones a marginal surrender while a friend fights, then reconsiders when support stops', () => {
    const { a, b, o, q, w } = field();
    const prisoners = new Prisoners(w, o);
    Object.assign(o, { hostile: 3, peakHostile: 3, collapse: vi.fn(), giveUp: vi.fn(), doctrine: { surrender: true } });
    q.strength = 6;
    a.state = 'shaken';
    a.mag = a.reserve = 0;
    a.e.health = 20;
    b.firedAt = w.now;
    expect(prisoners.signs(a)).toBe(a.rankDef.signs);
    vi.spyOn(Math, 'random').mockReturnValue(0.1);
    prisoners.judge(a, w.now);
    expect(o.giveUp).not.toHaveBeenCalled();
    a.firedAt = w.now + 3;
    prisoners.judge(a, w.now + 3);
    expect(o.giveUp).toHaveBeenCalledExactlyOnceWith(a);
    a.refused = true;
    expect(prisoners.fateOf(a, w.now + 5)).toBe('flee');
  });
});

describe('attention and memory', () => {
  it('looks at a glimpse before reporting and loses live sight immediately, retaining confidence', () => {
    const { a, q, w } = field();
    sense(a, w, 0.15);
    expect(a.attention.cue).toBe('glimpse');
    expect(q.knownAt).toBeLessThan(0);
    sense(a, w, 1);
    expect(a.sees).toBe(true);
    a.e.hasLos = false;
    w.player.chest.set(42, 2, 40);
    w.now += 0.12;
    sense(a, w, 0.12);
    expect(a.sees).toBe(false);
    expect(a.notice).toBeGreaterThan(0.8);
    expect(q.threat).toEqual(point(0, 10));
    a.e.hasLos = true;
    a.blind = true;
    sense(a, w, 3);
    expect(a.sees).toBe(false);
  });

  it('turns to a sound without acquiring the player or tracking its source', () => {
    const { a, w } = field();
    const sound = point(-12, 2);
    hear(a, w, sound, 12, new THREE.Vector3());
    sound.set(100, 0, 0);
    expect(a.attention.point.x).toBeLessThan(-9);
    a.e.face = 'lock';
    hold.frame!(a.e, w, 0.2);
    expect(a.e.yaw).toBeLessThan(-0.6);
    expect(a.sees).toBe(false);
    a.silent = true;
    expect(a.attention.turnTo(a, w.now)).toBe(false);
  });

  it('hears a window break once, then braces for a nearby blast without gaining sight', () => {
    const { a, c, w, o, events } = field();
    c.e.position.set(30, 0, 0);
    Object.assign(o, { reportSound: Outpost.prototype.reportSound, noise: Outpost.prototype.noise });
    listenForWorldSounds(o);
    const heard = vi.spyOn(o, 'reportSound');
    const glass = Object.assign(Object.create(Breakables.prototype), {
      ctx: w.ctx, stats: { broken: 0 }, unstand: vi.fn(), show: vi.fn(), shatter: vi.fn(), dryUp: vi.fn(), fires: { forget: vi.fn() },
    });
    const at = point(-6, 2);
    for (const p of [at, point(-6, 3)]) {
      glass.breakProp({ kind: 'pane', p, def: { cy: 0 }, s: { y: 1 }, q: new THREE.Quaternion() }, 'slam');
    }
    expect(heard).toHaveBeenCalledOnce();
    expect(a.attention.cue).toBe('sound');
    expect(c.attention.cue).toBe('none');
    events.emit('world:explosion', { position: at, radius: 7, damage: 110, kind: 'barrel', source: 'barrel' });
    expect(a.attention.startledAt).toBe(w.now);
    expect(c.attention.startledAt).toBeLessThan(0);
    expect(c.attention.cue).toBe('sound');
    expect(a.sees || c.sees).toBe(false);
  });

  it('uses a real rear sighting to alert a teammate facing away, without giving them sight', () => {
    const { a, b, q, heard, w } = field();
    b.e.yaw = Math.PI;
    q.report(a, w.player.chest, true);
    expect(kinds(heard)).toEqual(['behindUs']);
    expect(b.attention.cue).toBe('rear');
    expect(b.sees).toBe(false);
    b.attention.step(b, w.now, 0.1);
    expect(b.attention.brace).toBeGreaterThan(0.5);
    b.clear();
    expect(b.attention.brace).toBe(0);
    expect(b.attention.cue).toBe('none');
  });

  it('keeps course, pace and equipment from the sighting until a newer clue supersedes it', () => {
    const { a, q, w, o } = field();
    Object.assign(o, { pinnedByAnother: () => false, captives: {}, stillFor: 0 });
    Object.assign(o.track, { speed: 12 });
    o.track.velocity.set(12, 0, 0);
    q.report(a, w.player.chest, true);
    o.track.velocity.set(0, 0, 12);
    Object.assign(o.track, { speed: 0 });
    Object.assign(o, { stillFor: 90 });
    Object.assign(w.player, { airborne: true, heavyArmor: true });
    const facts = () => (q as unknown as { readFacts(now: number): number }).readFacts(w.now + 1);
    const mask = RUNNING | CAMPING | AIRBORNE | HEAVY_ARMOR;
    expect(facts() & mask).toBe(RUNNING);
    expect(q.trail.x).toBe(12);
    q.adopt(point(-2, -4), w.now + 0.1);
    expect(facts() & mask).toBe(0);
  });

  it('fans out once at a fresh trail while someone stays behind to watch', () => {
    const { a, q, w, o } = field();
    const sent: THREE.Vector3[] = [];
    const stop = vi.fn();
    Object.assign(o, { routes: { find: () => true }, lostTheTrail: stop, nextRoom: () => null,
      order: (_s: unknown, p: THREE.Vector3) => sent.push(p.clone()) });
    Object.assign(w.ctx, { world: { nav: { nearest: () => true } } });
    o.track.velocity.set(0, 0, 4);
    q.report(a, point(2, 2), true);
    const search = (q as unknown as { stepSearch(now: number): void });
    w.now += 4;
    search.stepSearch(w.now);
    expect(sent).toHaveLength(2);
    expect(sent[0]!.x).toBeGreaterThan(2);
    expect(sent[1]!.x).toBeLessThan(2);
    w.now += 5;
    search.stepSearch(w.now);
    expect(sent).toHaveLength(2);
    expect(stop).toHaveBeenCalledOnce();
  });

  it('never echoes a delayed report over newer knowledge', () => {
    const { o, w, q, squads } = field();
    const other = new OutpostSquad(2, 'Bravo', o);
    squads.push(other);
    Object.assign(o, { radioAt: -1, radioPosition: point(0, 0), radioOrigin: point(0, 0), intel: { report: vi.fn(), at: -99 },
      hasLiveRadio: () => true, squadOrigin: () => false });
    Outpost.prototype.radio.call(o, point(0, 10), true, q);
    other.adopt(point(3, 4), w.now + 0.5);
    q.adopt(point(8, 9), w.now + 0.7);
    (Outpost.prototype as unknown as { updateRadio(now: number): void }).updateRadio.call(o, w.now + 1.3);
    expect(other.threat).toEqual(point(3, 4));
    expect(q.threat).toEqual(point(8, 9));
  });
});

describe('what they say and what they do', () => {
  it('uses the last observed direction and pace even if a new sound comes from somewhere else', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.3);
    const { a, w, q, comms, heard } = field();
    q.report(a, w.player.chest, true);
    w.now += 5;
    q.adopt(point(-20, 0), w.now);
    w.player.position.set(0, 0, -16);
    w.player.speed = 12;
    w.player.velocity.set(0, 0, -12);
    comms.say('lost', a);
    const lost = heard.find(l => l.kind === 'lost');
    expect(lost).toBeDefined();
    expect(lost!.why).not.toMatch(/\b(behind|fast|fleeing)\b/);
  });

  it('recasts a sight confirmation when the chosen man loses sight', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.3);
    const { a, b, c, comms, run, heard } = field();
    a.sees = b.sees = c.sees = true;
    comms.say('contact', a);
    b.sees = false;
    run(5);
    expect(heard.find(l => l.kind === 'eyesOn')?.enemy).toBe(c.e);
  });

  it('answers a question about a vanished contact without giving away the new bearing', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.3);
    const { a, w, comms, run, heard } = field();
    a.sees = true;
    comms.say('contact', a);
    a.sees = false;
    w.player.position.set(-80, 0, 70);
    run(8);
    expect(kinds(heard).slice(0, 3)).toEqual(['contact', 'whereIsHe', 'lost']);
  });

  it('chooses the teammate providing cover and finds a replacement if they run dry before speaking', () => {
    const { a, b, c, w, comms, run, heard } = field();
    a.buddy = b;
    // Long enough for any of the ways he may say it: the answer waits for the end of the call.
    c.attention.coverUntil = a.reloadUntil = w.now + 3.4;
    comms.say('reloading', a);
    c.mag = 0;
    run(3.5);
    expect(heard.find(l => l.kind === 'covering')?.enemy).toBe(b.e);
    expect(b.attention.coverUntil).toBe(a.reloadUntil);
  });

  it('drops a reply when its caller is recycled and releases the turn', () => {
    const { a, b, w, comms, heard } = field();
    const until = comms.say('reloading', a);
    a.e.uid++;
    w.now = until + 0.2;
    comms.update();
    expect(kinds(heard)).toEqual(['reloading']);
    expect(comms.say('obey', b)).toBeGreaterThan(0);
  });

  it('looks at a nearby speaker, nods during speech and stops on interruption', () => {
    const { a, b, comms, w } = field();
    comms.say('reloading', a);
    expect(b.attention.cue).toBe('voice');
    a.attention.step(a, w.now + 0.14, 0.14);
    expect(a.attention.pitch).toBeGreaterThan(0.08);
    comms.silence(a.e);
    expect(a.attention.speakingUntil).toBe(0);
  });

  it('borrows a spare once, plays a timed reload and frees a buddy to cover', () => {
    const { a, b, c, q, w, o } = field();
    a.mag = a.reserve = 0;
    c.mag = 0;
    q.seenAt = w.now;
    Outpost.prototype.runDry.call(o, a);
    expect([a.reserve, b.reserve]).toEqual([1, 1]);
    expect(coverPartner(a)).toBe(b);
    hold.think!(a.e, w);
    expect((a.e.char.anim as unknown as { reload: unknown }).reload).toHaveBeenCalledWith(a.def.reload);
    expect(b.attention.coverUntil).toBe(a.reloadUntil);
    w.now += a.def.reload;
    move.think!(a.e, w);
    expect([a.mag, a.reserve, a.reloadUntil]).toEqual([a.def.mag, 0, 0]);
  });

  it('keeps old cover through a staggered order and releases both claims on cancellation', () => {
    const { a, o } = field();
    const old = { claimedBy: a.e.uid } as CoverSpot;
    const next = { claimedBy: 0 } as CoverSpot;
    a.spot = old;
    Outpost.prototype.order.call(o, a, point(3, 5), next, 1, 0.6);
    expect(a.spot).toBe(old);
    expect(next.claimedBy).toBe(a.e.uid);
    a.cancelOrder();
    a.leaveCover();
    expect([old.claimedBy, next.claimedBy]).toEqual([0, 0]);
  });

  it('does not report arrival after a failed route or repeatedly after a successful one', () => {
    const { a, q, w, comms } = field();
    const say = vi.spyOn(comms, 'say');
    q.seenAt = w.now;
    a.task = 'move';
    a.dest.set(32, 0, 0);
    move.frame!(a.e, w, 0.05);
    expect(say).not.toHaveBeenCalled();
    a.task = 'move';
    a.dest.copy(a.e.position);
    move.frame!(a.e, w, 0.05);
    move.frame!(a.e, w, 0.05);
    expect(say).toHaveBeenCalledExactlyOnceWith('set', a);
  });

  it('recovers from a sprint over time instead of flickering between speeds', () => {
    const { a, w } = field();
    a.task = 'move';
    a.urgency = 2;
    a.sprintLeft = 0.02;
    a.route.count = 1;
    a.route.z[0] = 12;
    a.progressAt = 30;
    move.frame!(a.e, w, 0.05);
    for (let i = 0; i < 30; i++) {
      move.frame!(a.e, w, 0.05);
      expect(a.e.pace).toBe(1);
    }
    hold.frame!(a.e, w, 4);
    expect(a.sprintSpent).toBe(false);
  });
});
