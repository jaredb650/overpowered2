/** The man who runs at you with the pin out (desperate.ts): the pin is seen, a clean kill before it is free, and one after it drops what is left. */
import * as THREE from 'three';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Desperate, FUSE, ON_YOU, PIN_AT, planRound } from './desperate';
import type { Outpost } from './index';
import type { Soldier } from './soldier';

vi.mock('./weapons', () => ({ dropGrenade: vi.fn() }));
vi.mock('./soldier', () => ({ pose: vi.fn() }));
const { dropGrenade } = await import('./weapons');
const dropped = dropGrenade as unknown as ReturnType<typeof vi.fn>;

function rig(over: Record<string, unknown> = {}) {
  const e = { position: new THREE.Vector3(12, 0, 0), center: new THREE.Vector3(12, 1, 0), dist: 12, hasLos: true, alive: true, downed: false, burning: 0, maim: { legs: 2, arms: 2 }, maxHealth: 100, damageMul: 1, attacks: ['gun'], char: {} };
  const s = { e, grenades: 1, fighting: true, squad: { directed: false }, def: {}, role: 'rifle', executing: null, injuries: { mute: false }, cancelOrder: vi.fn(), leaveCover: vi.fn(), charging: false, ...over } as unknown as Soldier;
  const explode = vi.fn();
  const said: string[] = [];
  const o = {
    round: 7, isStealthMode: false, soldiers: [], waves: { phase: 'spawning' }, hostile: 5, doctrine: { surrender: true }, soldierOf: () => s, w: { now: 0, player: { position: new THREE.Vector3() }, ctx: { audio: { play: vi.fn() }, combat: { explode } }, telegraphs: { glint: vi.fn() } },
    comms: { silence: vi.fn(), say: (k: string) => said.push(k) }, killOutright: vi.fn(() => { (e as { alive: boolean }).alive = false; }),
  };
  const d = new Desperate(o as unknown as Outpost);
  d.random = () => 0;
  d.update(0);
  const at = (t: number) => { o.w.now = t; d.update(t); };
  return { d, s, e, o, at, explode, said };
}

beforeEach(() => { dropped.mockClear(); vi.spyOn(Math, 'random').mockReturnValue(0); });

describe('the runner', () => {
  it('none before round 4, about one a round after, never more than two', () => {
    for (let n = 1; n < 4; n++) expect(planRound(n, () => 0)).toEqual({ runners: 0, fakes: 0 });
    for (let n = 4; n <= 30; n++) for (const r of [0, 0.4, 0.9]) {
      const p = planRound(n, () => r);
      expect(p.runners).toBeLessThanOrEqual(2);
      if (n >= 6) expect(p.runners).toBeGreaterThanOrEqual(1);
      if (n >= 8) expect(p.fakes).toBe(1);
    }
  });

  it('stops, takes the pin out where it can be seen, and only then screams and runs', () => {
    const { d, s, at, said } = rig();
    expect(d.takes(s)).toBe(true);
    at(PIN_AT - 0.05);
    expect(s.charging).toBe(false);
    expect(said).toEqual([]);
    at(PIN_AT + 0.01);
    expect(s.charging).toBe(true);
    expect(said).toEqual(['lastCharge']);
  });

  it('killed before the pin is out he leaves nothing behind', () => {
    const { d, s, e, at, explode } = rig();
    d.takes(s);
    at(PIN_AT - 0.1);
    (e as { alive: boolean }).alive = false;
    at(PIN_AT + 0.2);
    expect(dropped).not.toHaveBeenCalled();
    expect(explode).not.toHaveBeenCalled();
    expect(d.stats).toMatchObject({ runners: 1, stopped: 1, dropped: 0, went: 0 });
  });

  it('killed after it the grenade drops on what is left of its fuse', () => {
    const { d, s, e, at } = rig();
    d.takes(s);
    at(PIN_AT);
    at(PIN_AT + 2);
    (e as { alive: boolean }).alive = false;
    at(PIN_AT + 2.1);
    expect(dropped).toHaveBeenCalledTimes(1);
    expect(dropped.mock.calls[0]![2]).toBeCloseTo(FUSE - 2.1);
  });

  it('goes off on you, or when his time is up', () => {
    const near = rig();
    near.d.takes(near.s);
    near.at(PIN_AT);
    near.e.dist = ON_YOU - 0.2;
    near.at(PIN_AT + 1);
    expect(near.explode).toHaveBeenCalledTimes(1);
    const late = rig();
    late.d.takes(late.s);
    late.at(PIN_AT);
    late.at(PIN_AT + FUSE - 0.1);
    expect(late.explode).not.toHaveBeenCalled();
    late.at(PIN_AT + FUSE);
    expect(late.explode).toHaveBeenCalledTimes(1);
  });

  it('is one man at a time, with a grenade, two legs and a player in front of him', () => {
    const { d, s } = rig();
    expect(d.takes(s)).toBe(true);
    expect(d.takes({ ...s } as Soldier)).toBe(false);
    for (const over of [{ grenades: 0 }, { role: 'medic' }, { squad: { directed: true } }]) {
      const r = rig(over);
      expect(r.d.takes(r.s), JSON.stringify(over)).toBe(false);
    }
    const blind = rig();
    blind.e.hasLos = false;
    expect(blind.d.takes(blind.s)).toBe(false);
  });
});

describe('the fakes', () => {
  it('are counted out for the round, and need a grenade', () => {
    const { d, s } = rig();
    expect(d.fakes).toBe(1);
    expect(d.fakesIt({ ...s, grenades: 0 } as Soldier, 0)).toBe(false);
    expect(d.fakesIt(s, 0)).toBe(true);
    expect(s.fake).toBe('waiting');
    expect(d.fakesIt(s, 1)).toBe(false);
  });
});
