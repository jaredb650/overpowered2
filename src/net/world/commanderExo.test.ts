/** The Commander's exosuit in co-op: the host's word drives the copy, a guest's hits go to the host, and nonsense is refused. */
import * as THREE from 'three';
import { describe, expect, it, vi } from 'vitest';
import { cleanExo, CommanderExoNet, type CommanderExoEvent } from './commanderExo';
import type { CommanderExoState } from '../../campaign/outpost/commanderBoss';

const state = (over: Partial<CommanderExoState> = {}): CommanderExoState => ({
  p: [1, 0, 2], leg: 0.5, torso: 0.6, phase: 1, hp: 4000, max: 6000, shield: 700, shieldState: 'intact', attack: 'minigun_burst', clock: 0.4, stagger: 0, recovery: 0, heat: 0.3, aim: [5, 0, 5], move: 2, strafe: 0, dying: false, ...over,
});

function side(hosting: boolean) {
  const sent: CommanderExoEvent[] = [];
  const handlers = new Map<string, (value: never, from: string, now: number) => void>();
  const on = (t: string, f: never) => { handlers.set(t, f); };
  const exo = { stage: hosting ? 'rooftop_p1' : 'hidden', alive: true, snapshot: () => state(), update: vi.fn(), mirror: vi.fn(), shellComing: vi.fn(), hitFrom: vi.fn(), hide: vi.fn(), forward: null as null | ((h: object) => void), onShell: null as null | ((at: THREE.Vector3, s: number, m: number) => void) };
  const person = { exo: hosting ? exo : null as typeof exo | null, dead: false, pilot: -1, prepare: vi.fn(() => { person.exo = exo; }) };
  const w = {
    hosting, ready: true, router: { host: on, guest: on }, ctx: { time: { dt: 0.016 }, coop: hosting ? undefined : { hosting: false, world: {} }, characters: {} }, manager: { outpost: { commander: { person } } },
    send: (e: CommanderExoEvent) => sent.push(e), sender: () => ({}), life: () => ({ down: false }),
  };
  const net = new CommanderExoNet(w as never, { enemy: () => undefined });
  return { net, sent, exo, person, hear: (e: CommanderExoEvent, now = 0) => handlers.get(e.t)!(e as never, 'guest', now) };
}

describe('the exosuit on every screen', () => {
  it('the host says where he is ten times a second, passes on his shells, and says when he is gone', () => {
    const h = side(true);
    h.net.update(0);
    h.net.update(50);
    h.net.update(120);
    expect(h.sent.filter(e => e.t === 'exo')).toHaveLength(2);
    h.exo.onShell!(new THREE.Vector3(3, 0, 4), 2, 5);
    expect(h.sent.at(-1)).toEqual({ t: 'exoshell', at: [3, 0, 4], in: 2, mark: 5 });
    h.person.dead = true;
    h.net.update(300);
    expect(h.sent.at(-1)).toEqual({ t: 'exogone' });
    h.net.update(600);
    expect(h.sent.filter(e => e.t === 'exogone')).toHaveLength(1);
  });

  it('a guest builds the copy on the first word, and its hits go to the host', () => {
    const g = side(false);
    g.hear({ t: 'exo', s: state(), pilot: 0 });
    expect(g.person.prepare).toHaveBeenCalled();
    expect(g.exo.mirror).toHaveBeenCalledWith(state());
    g.exo.forward!({ zone: 'reactor', amount: 40, point: new THREE.Vector3(1, 2, 3), heavy: false, explosive: false });
    expect(g.sent).toEqual([{ t: 'exohit', zone: 'reactor', dmg: 40, p: [1, 2, 3], heavy: false, blast: false }]);
    const h = side(true);
    h.hear(g.sent[0]!);
    expect(h.exo.hitFrom).toHaveBeenCalledWith(expect.objectContaining({ zone: 'reactor', amount: 40 }));
  });

  it('refuses a state that is not one, a hit on nothing, and a flood', () => {
    expect(cleanExo(state())).not.toBeNull();
    for (const bad of [null, {}, state({ hp: NaN }), state({ phase: 4 as never }), state({ attack: 'dance' as never }), state({ p: ['a'] as never })]) expect(cleanExo(bad)).toBeNull();
    const h = side(true);
    h.hear({ t: 'exohit', zone: 'hat' as never, dmg: 10, p: [0, 0, 0], heavy: false, blast: false });
    h.hear({ t: 'exohit', zone: 'torso', dmg: Infinity, p: [0, 0, 0], heavy: false, blast: false });
    expect(h.exo.hitFrom).not.toHaveBeenCalled();
    for (let i = 0; i < 100; i++) h.hear({ t: 'exohit', zone: 'torso', dmg: 9999, p: [0, 0, 0], heavy: false, blast: false }, 10);
    expect(h.exo.hitFrom).toHaveBeenCalledTimes(40);
    expect(h.exo.hitFrom.mock.calls[0]![0].amount).toBe(400);
  });
});
