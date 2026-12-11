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
import type { CoverSpot } from './cover';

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
    Object.assign(s.e, { hasLos: true, pressure: 0, behaviour: hold, moveTarget: point(0, 0),
      char: { anim: { setPosture: vi.fn(), reload: vi.fn(), setCarry: vi.fn() } } });
    Object.assign(s.e.def, { turn: 10, eyeHeight: 1.7, speed: 3 });
  }
  return { ...t, q, a, b, c };
}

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
      ctx: w.ctx, stats: { broken: 0 }, unstand: vi.fn(), show: vi.fn(), shatter: vi.fn(),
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
    Object.assign(o, { routes: { find: () => true }, lostTheTrail: stop,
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
    c.attention.coverUntil = a.reloadUntil = w.now + 2;
    comms.say('reloading', a);
    c.mag = 0;
    run(3);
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
